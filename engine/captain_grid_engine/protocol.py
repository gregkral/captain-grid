"""The engine as a process the extension talks to: JSON-RPC 2.0 over stdio.

Newline-delimited, one message per line, one process per comparison, logs on
stderr (ADR-0018). The wire format is off-the-shelf because the future MCP
server is itself JSON-RPC, so wrapping this process is a relay rather than a
translation, and that costs one constant field per message.

**This layer holds no comparison logic.** It parses parameters, calls the
engine's own API — ``read_table``, ``propose_key``, ``compare``, and a
``Comparison``'s ``window``, ``locate``, ``seek``, ``tally``, ``match`` and ``map``
— and shapes what comes back. Every question about what a difference *is* is answered a layer
down, and tested there; what only this layer can be wrong about is framing, ids,
the error envelope and the handshake.

``initialize`` comes before any file is named, because a missing package and an
unreadable file are different failures and detecting both while opening a
500,000-row workbook conflates them (ADR-0018).

Two things are load-bearing and easy to undo by accident:

- **Nothing but protocol JSON is ever written to stdout.** Anything a human
  would want to read goes to stderr, which the extension surfaces in an output
  channel rather than parsing.
- **A window is spliced in already serialised.** polars wrote it columnar in
  Rust; parsing it into Python objects only to re-encode it would be the per-row
  interpreter work ADR-0011 bans from this path.

**A recomputation runs beside the questions, not in front of them.** ``open``
and ``profile`` are handed to one worker thread in the order they arrive, and
``serve`` goes on reading stdin while they run: a ``window``, a ``seek`` or a
``map`` is answered at once from the comparison that is live, so the grid keeps
scrolling while the user waits for an apply (ADR-0013), and a ``cancel`` is
heard while the request it names is still running. polars releases the GIL
inside its collect, so the two genuinely overlap. A question asked before any
comparison is live has nothing to be answered from, and waits in the worker's
queue behind the ``open`` that will give it one.

**A stats pass has a worker of its own.** A column's [[column stats]] can take
seconds, and polars cannot be stopped mid-pass, so on the one worker a filter
asked after it would wait for the whole count. ``viewer/stats`` and a
comparison's ``stats`` are handed to a second thread instead, and a filter
answers beside it: both only read what is open, and the rows a filter matched
are held under the view's or the comparison's own lock. A stats request asked
while an ``open``, a ``profile``, an ``exchange`` or a ``viewer/open`` still
runs — the first, or a refresh, or another sheet — waits behind it on the first
worker, which is what gives it the source it is about. On 10M rows,
with a 3.8s stats pass over a text column of 10M different values and the
filter a search term asked 0.2s into it, the median of ten: 66ms alone, 73ms
beside the pass, and 3659ms when both shared one worker.

**A save has a worker of its own**, for the reason a stats pass does: a
write can take seconds, and a filter or a count asked while it runs is
answered beside it. ``save`` and ``viewer/save`` go there.

**A count of the [[selection figures]] has a worker of its own** too, for the
same reason: the figures of a whole column are a pass over every row the lens
shows. ``figures`` and ``viewer/figures`` go there, so a stats pass or a filter
asked while one counts is not queued behind it. A new selection cancels the
count it replaces, which is skipped while it still waits in the queue.

**Cancellation is between phases, not within one** (ADR-0018). ``cancel`` is a
notification naming a request id; it marks that request, and the next phase
boundary unwinds it with ``cancelled``. The align-and-diff is one ``collect``
that Python cannot interrupt, so a cancel lands at the end of the phase it
arrives in — and the last boundary is the swap itself, taken under the same lock
the cancel is, so a request either answers ``cancelled`` with the previous
alignment still live or answers its result having replaced it, and never both.
A comparison that is still *opening* is cancelled by the host killing this
process instead (ADR-0028), because there is nothing yet to keep live.
"""

import json
import math
import os
import queue
import sys
import threading
from collections.abc import Callable, Mapping
from dataclasses import asdict, replace
from importlib import metadata
from pathlib import Path
from typing import Any, Literal

from captain_grid_engine.columns import LEFT, SIDE_WORDS, AlignedColumn
from captain_grid_engine.compare import compare
from captain_grid_engine.copying import Span
from captain_grid_engine.errors import (
    CANCELLED,
    CODES,
    ENVIRONMENT,
    INTERNAL,
    SHEET_NOT_FOUND,
    UNREADABLE_FILE,
    UNSUPPORTED_FORMAT,
    EngineError,
)
from captain_grid_engine.filtering import OPERATORS, And, Condition, Node, Not, Or, Term
from captain_grid_engine.fingerprint import fingerprint
from captain_grid_engine.longest import Longest
from captain_grid_engine.memory import engine_peak, with_children
from captain_grid_engine.profile import (
    CHOSEN,
    DEFAULT_EPSILON,
    IGNORED,
    KEY,
    NO_HEADER_ROW,
    PROPOSED,
    RULE_NAMES,
    Profile,
    Rules,
    Source,
    roles,
)
from captain_grid_engine.proposal import propose_key
from captain_grid_engine.reader import Table, read_table, read_typed
from captain_grid_engine.result import (
    ASCENDING,
    DIFFERENCES,
    STATUSES,
    Comparison,
    Filtered,
    Lens,
    Sorted,
    Summary,
    Window,
)
from captain_grid_engine.saving import EXCEL_ROWS, Saving, write
from captain_grid_engine.viewer import View, ViewColumn, ViewWindow

VERSION = "2.0"
"""The JSON-RPC version every message carries."""

PROTOCOL = "0.34"
"""This protocol's own version — a versioned contract with two implementations.

The handshake is where a mismatch between them is caught, which is most of why
the handshake exists at all (ADR-0018). ``0.2`` is the one that added ``profile``
and ``cancel``, the last two methods ADR-0011 names; ``0.3`` added each side's
[[source]] to the profile, and ``files`` to what ``open`` and ``profile`` answer;
``0.4`` added the [[viewer]]'s two methods; ``0.5`` a sort on its window,
and ``viewer/locate``; ``0.6`` a [[filter]] beside the sort, and ``viewer/filter``;
``0.7`` column conditions in the filter; ``0.8`` ``viewer/polars``, the filter as code;
``0.9`` ``viewer/stats``, one column's [[column stats]]; ``0.10`` a float's
``not_finite`` beside its range, which became its finite values'; ``0.11`` each side's
[[column type]] on a comparison's columns; ``0.12`` no ``numeric`` on any column, since
each pane aligns by its own side's type; ``0.13`` a side with no file, which ``open``
takes as null; ``0.14`` ``tally``, where the [[difference cursor]] stands among the
differences; ``0.15`` ``unsplit`` on what reading a file found, a csv no delimiter split;
``0.16`` any text as a delimiter, which the reader refuses, marked ``refused``, unless it
is one ASCII character other than the quote and a line end; ``0.17`` any text as an
encoding, which the reader refuses, marked ``refused``, unless Python has a text codec of
that name; ``0.18`` a viewer's filter as ``filter_tree`` in its lens, a name not the
[[column filter]]'s; ``0.19`` the same tree in a comparison's lens, each file asked it
whole (ADR-0062), and ``filter``, its run; ``0.20`` ``left_out`` in that run's answer, the
conditions each file could not be asked; ``0.21`` ``left_matched`` and ``right_matched``
on a filtered window's entries, whether the filter lets each side's row through; ``0.22``
``holding`` in a filter run's answer, the columns its terms matched a cell in; ``0.23``
``header_row`` in each side's [[source]] and in what reading a file found (ADR-0064); ``0.24``
``exchange``, the held pair compared in the other direction (ADR-0067); ``0.25`` a
lens's ``statuses`` in place of ``differences_only``, a marker's ``collapsed_statuses``,
and no summary count in a lens's ``filter``; ``0.26`` ``headed`` on what reading a file
found, whether *Read as* can set its header row, a parquet's too (ADR-0078); ``0.27``
``"none"`` as a ``header_row``, a file with no header row, whose every row is data (ADR-0084);
``0.28`` ``stats``, one side's [[column stats]] in a comparison; ``0.29`` [[save as]]:
``contents`` and ``viewer/contents``, what a save would hold, and ``save`` and
``viewer/save``, which write it, a comparison's [[difference file]] as ``"diff"``; ``0.30``
the [[engine memory]]: ``sampling``, which turns it on and off, ``sample``, which asks
for one report, and ``memory``, its report, with its peak (ADR-0098); ``0.31``
``decimals`` in [[column stats]], what a mean and a float sum are written at (ADR-0103);
``0.32`` a number column's ``min`` and ``max`` in [[column stats]], in the form its sum has;
``0.33`` ``match`` and ``viewer/match``, the next cell with a [[filter match]] (ADR-0113);
``0.34`` a lens's ``stops``, the kinds the [[difference cursor]] stops at (ADR-0108).
Still below one: publishing 1.0 over a surface that has not yet held still
would spend the number that tells a front end the two ends agree.
"""

PROGRESS = "progress"
"""The notification a request's phases are sent in."""

MEMORY = "memory"
"""The notification the [[engine memory]] is sent in: ``bytes``, the memory now, and
``peak``, the most since the engine started."""

CANCEL = "cancel"
"""A notification the engine hears: stop the request whose ``id`` it names."""

SAMPLING = "sampling"
"""A notification the engine hears: send the [[engine memory]] while ``on`` is true."""

SAMPLE = "sample"
"""A notification the engine hears: send the [[engine memory]] once, now, without
turning sampling on. The host asks it of the tabs not in front, for their total."""

INTERVAL = 2.0
"""The seconds between two samples of the engine memory while sampling is on."""

CHANGE = 0.01
"""How much the engine memory changes, as a fraction of the value last sent, before a
sample is sent again. An idle engine sends almost nothing."""

PHASES = ("reading-left", "reading-right", "aligning", "indexing")
"""What ``open`` is doing, in the order it does it. ``profile`` runs the last two,
and a reading phase before them for a side whose [[source]] it changed.

A viewer opening has one phase of its own, ``VIEWER_PHASE``.

A phase and never a percentage: calamine decodes a sheet in one opaque call with
no row-level callback, so a fraction across the read would be invented, and four
honest phase changes read better than a bar that is lying (ADR-0018).
"""

VIEWER_PHASE = "reading"
"""What ``viewer/open`` is doing while it reads its one source."""

SAVING = "saving"
"""What ``save`` and ``viewer/save`` are doing: writing, with the ``rows`` written so far
and their ``fraction`` of the rows the save holds. A fraction is honest here, as the
engine counts each batch it writes."""

PARSE_ERROR, INVALID_REQUEST, METHOD_NOT_FOUND, INVALID_PARAMS = -32700, -32600, -32601, -32602
"""JSON-RPC's own codes, for the ways a message can be wrong rather than a comparison."""

NUMBERS = {
    UNREADABLE_FILE: -32003,
    UNSUPPORTED_FORMAT: -32004,
    SHEET_NOT_FOUND: -32005,
    CANCELLED: -32006,
    ENVIRONMENT: -32007,
    INTERNAL: -32603,
}
"""The numeric code each domain code travels under.

The numeric code carries the transport and the domain code carries the meaning:
``-32603`` tells a user nothing and a front end nothing actionable, so the
domain code rides in ``data`` where a front end can branch on it (ADR-0018).
``internal`` takes JSON-RPC's own Internal error, because that is what it is.
``-32001`` and ``-32002`` were ``interpreter`` and ``missing_package``, retired
with the user's own Python (ADR-0034), and are left unused rather than reissued.
"""

if set(NUMBERS) != set(CODES):  # pragma: no cover - the closed set is closed
    raise ImportError("every domain error code travels under a numeric code")


def serve() -> int:
    """Read messages on stdin until it closes, answering each on stdout.

    A session emits through a callback rather than through a stream, so this is
    the only place either pipe is named and a test needs neither. Six threads
    write — this one, each worker's and the sampler's — so a line is written
    whole under a lock.

    Stdin closing is the host going away, and what is still queued is finished
    rather than dropped: a pipeline that writes its requests and closes the pipe
    is owed an answer to each.
    """
    written = threading.Lock()

    def emit(line: str) -> None:
        with written:
            sys.stdout.write(line + "\n")
            sys.stdout.flush()

    worker = _Worker("captain-grid-recompute")
    counting = _Worker("captain-grid-stats")
    saving = _Worker("captain-grid-save")
    figuring = _Worker("captain-grid-figures")
    session = Session(emit, worker.submit, counting.submit, saving.submit, figuring.submit)
    for line in sys.stdin:
        session.handle(line)
    worker.finish()
    counting.finish()
    saving.finish()
    figuring.finish()
    return 0


class _Worker:
    """One thread that runs recomputations in the order they were asked for.

    One rather than one per request, because two alignments of the same pair
    racing each other buy nothing: the later one is the one the user wants, and
    the earlier one is cancelled by id rather than outrun. Stats passes get a
    second one, so that a count never holds up a filter.
    """

    def __init__(self, name: str) -> None:
        self._jobs: queue.Queue[Callable[[], None] | None] = queue.Queue()
        self._thread = threading.Thread(target=self._run, name=name, daemon=True)
        self._thread.start()

    def submit(self, job: Callable[[], None]) -> None:
        self._jobs.put(job)

    def finish(self) -> None:
        self._jobs.put(None)
        self._thread.join()

    def _run(self) -> None:
        while (job := self._jobs.get()) is not None:
            job()


class _Sampler:
    """The thread that sends the [[engine memory]] while sampling is on (ADR-0098).

    A thread of its own, because the engine answers one request at a time and a
    long collect is when the number is most useful: polars releases the GIL in it,
    so the sample is read while it runs. It takes no request's lock. It starts at
    the first ``turn(True)``, so a session that never samples has no thread.

    The sample and its send are under the sampler's own lock, which ``turn`` takes
    too: once sampling is off, no sample is sent.

    The peak is the highest sample, or the OS's own high-water mark where it is
    higher.
    """

    def __init__(
        self,
        emit: Callable[[str], None],
        measure: Callable[[], int | None],
        peak: Callable[[], int | None],
        interval: float,
    ) -> None:
        self._emit = emit
        self._measure = measure
        self._peak = peak
        self._interval = interval
        self._highest = 0
        self._woken = threading.Condition()
        self._on = False
        self._sent: int | None = None
        """The value last sent; ``None`` until the first sample after sampling is turned on."""
        self._thread: threading.Thread | None = None

    def turn(self, on: bool) -> None:
        """Sample while ``on``. Turned on, the first sample is sent whatever its value; told
        what it already does, it does nothing, so no sample comes early."""
        with self._woken:
            if on == self._on:
                return
            self._sent = None
            self._on = on
            if on and self._thread is None:
                self._thread = threading.Thread(
                    target=self._run, name="captain-grid-memory", daemon=True
                )
                self._thread.start()
            self._woken.notify()

    def once(self) -> None:
        """Send one sample now, whatever its value and whether sampling is on or off."""
        with self._woken:
            self._sample(forced=True)

    def _run(self) -> None:
        with self._woken:
            while True:
                while not self._on:
                    self._woken.wait()
                self._sample()
                self._woken.wait(self._interval)

    def _sample(self, *, forced: bool = False) -> None:
        now = self._measure()
        if now is None:
            return
        self._highest = max(self._highest, now)
        if not forced and self._sent is not None and abs(now - self._sent) <= self._sent * CHANGE:
            return
        self._sent = now
        peak = max(self._highest, self._peak() or 0)
        self._emit(
            json.dumps(
                {"jsonrpc": VERSION, "method": MEMORY, "params": {"bytes": now, "peak": peak}}
            )
        )


def _own_memory() -> int | None:
    """The engine's [[engine memory]] now: its own, and its workbook child's while one runs."""
    return with_children()


def _own_peak() -> int | None:
    """The engine's own [[engine memory]] at its peak, as the OS keeps it."""
    return engine_peak(os.getpid())


class _Cancellable:
    """One recomputation's flag: set by a ``cancel``, read at each phase boundary."""

    def __init__(self) -> None:
        self.cancelled = False


class Session:
    """One comparison's worth of protocol state: the handshake, and what is open.

    Emitting through a callback rather than writing to a stream is what lets a
    progress notification leave in the middle of the request it is about, and
    what lets a test hold the whole conversation as a list.
    """

    def __init__(
        self,
        emit: Callable[[str], None],
        recompute: Callable[[Callable[[], None]], None] | None = None,
        stats: Callable[[Callable[[], None]], None] | None = None,
        saves: Callable[[Callable[[], None]], None] | None = None,
        figures: Callable[[Callable[[], None]], None] | None = None,
        *,
        measure: Callable[[], int | None] | None = None,
        peak: Callable[[], int | None] | None = None,
        interval: float = INTERVAL,
    ) -> None:
        """``recompute`` is where ``open`` and ``profile`` run, ``stats`` where a
        stats pass does, ``saves`` where a save does, and ``figures`` where a
        count of the [[selection figures]] does; each inline when it is not
        given. ``measure`` gives the [[engine memory]], every ``interval``
        seconds while sampling is on, and ``peak`` the OS's high-water mark of
        it: the engine's own when it is not given."""
        self._emit = emit
        self._sampler = _Sampler(emit, measure or _own_memory, peak or _own_peak, interval)
        self._recompute = recompute or (lambda job: job())
        self._stats = stats or (lambda job: job())
        self._saves = saves or (lambda job: job())
        self._figuring = figures or (lambda job: job())
        self._initialized = False
        self._comparison: Comparison | None = None
        """The live comparison. A failed or cancelled recomputation leaves the previous one live."""
        self._read: _Read | None = None
        """The two tables the live comparison was made from, which ``profile`` compares again."""
        self._view: View | None = None
        """The source a [[viewer]] has open. A process is a comparison or a viewer, never both."""
        self._running: dict[object, _Cancellable] = {}
        """Every recomputation asked for and not yet answered, by request id."""
        self._opening: set[object] = set()
        """The requests that open something, not yet answered: a stats request waits behind them."""
        self._swap = threading.Lock()
        """Held by a cancel and by the swap, so a request cannot be both cancelled and adopted."""

    def handle(self, line: str) -> None:
        """One raw line in, and whatever it deserves out."""
        if not line.strip():
            return
        try:
            message = json.loads(line)
        except json.JSONDecodeError as broken:
            return self._fail(None, PARSE_ERROR, f"the line is not JSON: {broken}")
        if not isinstance(message, dict):
            return self._fail(None, INVALID_REQUEST, "a request is an object")
        identifier, method = message.get("id"), message.get("method")
        if identifier is None:
            # A notification is answered with nothing, which is the whole of
            # what JSON-RPC says about one — including one that is not
            # well-formed, since there is no id to address a complaint to.
            if method == CANCEL:
                self._cancel(message.get("params"))
            elif method == SAMPLING:
                self._sampling(message.get("params"))
            elif method == SAMPLE:
                self._sampler.once()
            return
        if not isinstance(method, str):
            return self._fail(identifier, INVALID_REQUEST, "a request names a method")
        params = message.get("params") or {}
        if not isinstance(params, dict):
            return self._fail(identifier, INVALID_PARAMS, "params is an object")
        self._answer(identifier, method, params)

    def _answer(self, identifier: object, method: str, params: Mapping[str, Any]) -> None:
        handler = _METHODS.get(method)
        if handler is None:
            return self._fail(identifier, METHOD_NOT_FOUND, f"no method {method!r}")
        if method != _INITIALIZE and not self._initialized:
            return self._fail(identifier, INVALID_REQUEST, "initialize comes before any file")
        if method in _RECOMPUTATIONS:
            if identifier in self._running:
                # A cancel is addressed by id, so a second recomputation under
                # one still running would leave it meaning either of them.
                return self._fail(identifier, INVALID_REQUEST, "that id is still running")
            flag = _Cancellable()
            self._running[identifier] = flag
            if method in _OPENS:
                self._opening.add(identifier)
            # A stats pass, a save or the figures asked while a source is being
            # read are about that source.
            live = self._view is not None or self._comparison is not None
            aside = live and not self._opening
            run = self._recompute
            if aside and method in _COUNTS:
                run = self._stats
            elif aside and method in _SAVES:
                run = self._saves
            elif aside and method in _FIGURES:
                run = self._figuring
            return run(lambda: self._settle(identifier, method, params, flag))
        if self._comparison is None and self._view is None and self._running:
            # Nothing live to answer from, and an ``open`` on its way that will
            # give it something: behind that rather than refused before it.
            return self._recompute(lambda: self._respond(identifier, method, params))
        self._respond(identifier, method, params)

    def _settle(
        self, identifier: object, method: str, params: Mapping[str, Any], flag: _Cancellable
    ) -> None:
        """One recomputation, run where ``recompute`` put it, and then forgotten."""
        try:
            self._respond(identifier, method, params)
        finally:
            self._running.pop(identifier, None)
            if method in _OPENS:
                self._opening.discard(identifier)

    def _respond(self, identifier: object, method: str, params: Mapping[str, Any]) -> None:
        handler = _METHODS[method]
        try:
            result = handler(self, identifier, params)
        except _BadParams as wrong:
            return self._fail(identifier, INVALID_PARAMS, str(wrong))
        except _NotOpen as closed:
            return self._fail(identifier, INVALID_REQUEST, str(closed))
        except EngineError as failure:
            return self._fail(
                identifier,
                NUMBERS[failure.code],
                failure.message,
                {"code": failure.code, **failure.data, **_fingerprint_of(failure)},
            )
        except Exception as unexpected:
            # A traceback out of here would end the session and take the
            # protocol with it. The sentence goes to the log, and the caller
            # gets the one code that says the engine is at fault.
            print(f"captain-grid-engine: {method}: {unexpected!r}", file=sys.stderr)
            return self._fail(
                identifier,
                NUMBERS[INTERNAL],
                str(unexpected) or repr(unexpected),
                {"code": INTERNAL},
            )
        self._emit(_response(identifier, result))

    # The methods

    def _initialize(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """What the caller is talking to, before it names a file.

        The versions are the resolved ones rather than the ones we ask for: the
        environment is the user's own (ADR-0011), so what is installed in it is
        the only answer worth returning.
        """
        self._initialized = True
        return {"protocol": PROTOCOL, **_versions()}

    def _cancel(self, params: Any) -> None:
        """Mark the request a ``cancel`` names. Its next phase boundary does the rest."""
        if not isinstance(params, dict):
            return
        with self._swap:
            flag = self._running.get(params.get("id"))
            if flag is not None:
                flag.cancelled = True

    def _sampling(self, params: Any) -> None:
        """Turn the sampling of the engine memory on or off, as ``on`` says."""
        if isinstance(params, dict) and isinstance(on := params.get("on"), bool):
            self._sampler.turn(on)

    def _open(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """Two paths and a profile in; the column layout, the key, the summary out.

        Each file's longest values are found as it is read, so the cost lands in
        that file's reading phase, and once per file rather than once per
        ``open``: a new profile reads the same files and scans neither again.

        Kilobytes whatever the file size, because the rows stay here (ADR-0011).

        And ``note``, which is null on nearly every pair: it is set where the
        engine had to align two files less carefully than it wanted to, and it
        is on the ``open`` reply rather than in a log because ADR-0010 has the
        engine degrade *explicitly* — a front end that never receives it has
        nothing to put in the UI.
        """
        left_path = _string_or_null(params, "left")
        right_path = _string_or_null(params, "right")
        given = params.get("profile") or {}
        profile = _profile(given)
        self._boundary(identifier, PHASES[0])
        left = None if left_path is None else read_table(left_path, profile.left)
        self._boundary(identifier, PHASES[1])
        right = None if right_path is None else read_table(right_path, profile.right)
        read = _Read.of(left, right, profile.left, profile.right)
        return self._compare(identifier, read, profile, _unconfigured(given))

    def _profile(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """A profile the user applied, compared over the two tables already read.

        Answers what ``open`` answers, because what the view does with it is the
        same: the whole tab changes to a new alignment. Neither file is read
        again — a file that moved on disk is re-read when the user presses for it
        (ADR-0024), and an apply is not that press — and the tables are scans of
        the [[normalised parquet]] the last read made, so nothing is converted.

        Except a side whose [[source]] the profile changes: the table held for it
        is of the old sheet, or of the file split at the old delimiter, so that
        side is read again under the new one, in its own reading phase, and the
        other side is left as it is (ADR-0032). A key the engine proposed was proposed for
        the old sheet, so it is proposed afresh; one a person chose stands.
        """
        given = params.get("profile") or {}
        profile = _profile(given)
        held = self._read
        if held is None:
            raise _NotOpen("open a comparison before applying a profile to it")
        left, right = held.left, held.right
        if profile.left != held.left_source and left.source is not None:
            self._boundary(identifier, PHASES[0])
            left = read_table(left.source, profile.left)
        if profile.right != held.right_source and right.source is not None:
            self._boundary(identifier, PHASES[1])
            right = read_table(right.source, profile.right)
        # A side with no file is made again from the other, whose sheet may have changed.
        read = _Read.of(
            None if held.absent == "left" else left,
            None if held.absent == "right" else right,
            profile.left,
            profile.right,
            held,
        )
        propose = _unconfigured(given)
        if (read.left is not held.left or read.right is not held.right) and profile.key_proposed:
            unkeyed = {name: role for name, role in profile.column_roles.items() if role != KEY}
            profile = replace(profile, column_roles=unkeyed, key_origin=CHOSEN)
            propose = True
        return self._compare(identifier, read, profile, propose)

    def _exchange(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """The two tables held, compared again in the other direction (ADR-0067).

        Answers what ``open`` answers, because the result is the one opening the
        pair in that order gives: the new left table is the spine, and every
        count is of the new direction. No file is read again, not even one that
        changed on disk. Each side's [[source]] goes with its table, and the roles
        stay as they are, a proposed key too: the columns are the same.
        """
        held, live = self._read, self._comparison
        if held is None or live is None:
            raise _NotOpen("open a comparison before exchanging its sides")
        profile = replace(live.profile, left=live.profile.right, right=live.profile.left)
        return self._compare(identifier, held.exchanged(), profile, propose=False)

    def _compare(self, identifier: object, read: _Read, profile: Profile, propose: bool) -> Any:
        """Align, count, and adopt the result — unless it was cancelled on the way.

        ``propose`` is whether a key may be proposed at all. Detection never runs
        over a profile a human has touched (ADR-0013), keys or not.
        """
        self._boundary(identifier, PHASES[2])
        if propose:
            profile = propose_key(read.left, read.right, profile)
        comparison = compare(read.left, read.right, profile)
        self._boundary(identifier, PHASES[3])
        summary = comparison.summary
        with self._swap:
            self._check(identifier)
            self._comparison = comparison
            self._read = read
            # Forgotten under the lock, so a cancel that arrives after this
            # cannot mark a request that has already been adopted.
            self._running.pop(identifier, None)
        return {
            "columns": [_column(column, read) for column in comparison.columns],
            "key": {
                "columns": comparison.profile.key_columns,
                "origin": _origin(comparison.profile),
            },
            "summary": _summary(summary),
            "note": comparison.note,
            "profile": _applied(comparison.profile),
            "dropped": _adrift(comparison.adrift),
            "files": {
                "left": asdict(read.left.described),
                "right": asdict(read.right.described),
            },
        }

    def _window(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """A screenful of aligned rows, every cell already the string to display."""
        try:
            window = self._live().window(
                _integer(params, "start"), _integer(params, "count"), _lens(params)
            )
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        return _window(window)

    def _copy(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """The cells a [[grid selection]] holds, as the text a spreadsheet pastes."""
        try:
            text = self._live().copy(
                _lens(params),
                _spans(params),
                _opened(params),
                _keys(params),
                _sides(params),
                _boolean(params, "header"),
            )
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        return {"text": text}

    def _figures(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """The [[selection figures]] of each side asked, of the cells its copy takes.

        Asked with a copy's parameters, less the header. No cell values come back.
        Run and cancelled as ``viewer/figures`` is.
        """
        comparison = self._live()
        lens, spans, opened = _lens(params), _spans(params), _opened(params)
        keys, sides = _keys(params), _sides(params)
        self._check(identifier)
        try:
            counted = comparison.figures(lens, spans, opened, keys, sides)
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        self._check(identifier)
        return {
            "figures": {SIDE_WORDS[side]: figures.to_dict() for side, figures in counted.items()}
        }

    def _locate(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """Where a row of the full alignment sits in what a lens shows.

        What the whole-file toggle asks: the row the user is looking at is the
        same row either side of the toggle and its position is not, so a front
        end that does not ask this turns a toggle into a jump (ADR-0012).
        """
        try:
            found = self._live().locate(_integer(params, "alignment_index"), _lens(params))
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        return {"position": found}

    def _map(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """Where the differences are over the whole alignment, in bands (ADR-0025).

        No lens, deliberately: the map's job is the shape of the file, and a map
        of the filtered view would report that the differences are everywhere.
        So it speaks in alignment indices and a click on it comes back through
        ``locate`` into whatever the caller is currently showing.
        """
        try:
            drawn = self._live().map(_integer(params, "buckets"))
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        return {
            "buckets": drawn.buckets,
            "rows": drawn.rows,
            "changed": drawn.changed,
            "added": drawn.added,
            "removed": drawn.removed,
            "first": drawn.first,
            "last": drawn.last,
        }

    def _seek(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """Where the next difference is, in the coordinates the caller is working in."""
        try:
            found = self._live().seek(
                _integer(params, "position"), _string(params, "direction"), _lens(params)
            )
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        return {"position": found}

    def _tally(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """How many differences sit before a position, and how many the lens shows."""
        try:
            before, total = self._live().tally(_integer(params, "position"), _lens(params))
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        return {"before": before, "of": total}

    def _match(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """The next or previous cell with a [[filter match]], from a cell (ADR-0113).

        ``position`` in the lens's coordinates; ``side``, ``"left"`` or ``"right"``,
        and ``slot``, the cell's column key, or both null for the edge of the
        row (so the row's own matches count); ``direction`` ``"next"`` or
        ``"previous"``; and ``shown``, the keys of the column slots the grid draws,
        in screen order. Across a row the left pane's cells come first, then the
        right's. Out: ``stop``, ``{position, side, slot}`` or null at the end, and
        ``more``, whether one more stop follows.
        """
        comparison = self._live()
        slot = _string_or_null(params, "slot")
        side = params.get("side")
        if slot is None and side is None:
            side = SIDE_WORDS[LEFT]
        if side not in _WIRE_SIDES:
            raise _BadParams('side is "left" or "right", or null with a null slot')
        try:
            found, more = comparison.match(
                _integer(params, "position"),
                _WIRE_SIDES[side],
                slot,
                _string(params, "direction"),
                _shown(params),
                _lens(params),
            )
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        if found is None:
            return {"stop": None, "more": more}
        stop = {
            "position": found.position,
            "side": SIDE_WORDS[found.cell.side],
            "slot": found.cell.key,
        }
        return {"stop": stop, "more": more}

    def _filter(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """A comparison's [[filter]] run: what its lens shows, worked out and held (ADR-0062).

        The pass over both files a filter costs, on the worker, so the windows of
        the lens the grid is still showing are answered beside it, as a viewer's
        filter is. A cancel is seen once the pass is done and answers
        ``cancelled``; nothing is adopted, since every window carries its own
        lens. What comes back is ``left_out``: each file's conditions it could
        not be asked, as the tree carried them, for the bar to say; and
        ``holding``: the column slots in which its terms matched a cell among
        the rows let through, which the tab shows if they are quiet. No count
        comes back: a comparison's rows are pairs, and a number of them answers
        nothing the user asked.
        """
        comparison = self._live()
        lens = _lens(params)
        self._check(identifier)
        try:
            left_out = comparison.prepare(lens)
            tree = lens.filter_tree
            holding = () if tree is None else comparison.holding(tree)
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        self._check(identifier)
        return {
            "left_out": {
                "left": [_wired(each) for each in left_out.left],
                "right": [_wired(each) for each in left_out.right],
            },
            "holding": list(holding),
        }

    def _view_open(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """A path and how to read it in; its columns at their [[column type]]s and row count out.

        The [[viewer]]'s ``open``. Reading is its one phase, and the longest
        values are found inside it, so what the tab opens on is already fitted
        (ADR-0029). Kilobytes whatever the file's size: the rows stay here.

        ``source`` is the [[source]] to read under — a sheet, a delimiter, an
        encoding — and ``file`` says what was detected beside what was used.
        Asked again on the same process it reads the file again, which is what
        a refresh and another sheet both are; a read that fails leaves the
        source that was open answering windows (ADR-0024).
        """
        path = _string(params, "path")
        given = _source(params, "source", prefix="")
        self._boundary(identifier, VIEWER_PHASE)
        view = View(read_typed(path, given))
        columns = view.columns
        rows = view.rows
        with self._swap:
            self._check(identifier)
            self._view = view
            self._running.pop(identifier, None)
        return {
            "columns": [_view_column(column) for column in columns],
            "rows": rows,
            "file": asdict(view.described),
        }

    def _view_window(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """A screenful of the source's rows in the lens's sort, each value its text or ``null``."""
        view = self._viewed()
        start, count = _integer(params, "start"), _integer(params, "count")
        try:
            window = view.window(start, count, *_viewer_lens(params))
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        return _viewed_window(window)

    def _view_filter(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """A [[filter]] run: the rows its lens lets through, worked out and held; their count out.

        The one pass over the source a filter costs, on the worker, so the
        windows of the lens the grid is still showing are answered beside it
        and the user can go on scrolling (ADR-0040). The windows asked under the
        new lens afterwards find its rows already worked out. A cancel is seen
        once the pass is done — polars cannot be stopped mid-scan — and answers
        ``cancelled``, which is all a viewer needs: nothing here is adopted,
        since every window carries its own lens.
        """
        view = self._viewed()
        sort, tree = _viewer_lens(params)
        self._check(identifier)
        try:
            rows = view.total(sort, tree)
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        self._check(identifier)
        return {"rows": rows}

    def _view_polars(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """The lens's [[filter]] as the polars code that runs it, for Copy as Python."""
        view = self._viewed()
        _, tree = _viewer_lens(params)
        try:
            return {"code": view.polars(tree)}
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong

    def _view_copy(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """The cells a [[grid selection]] holds in a viewer, as the text a spreadsheet pastes."""
        view = self._viewed()
        sort, tree = _viewer_lens(params)
        try:
            text = view.copy(_spans(params), _keys(params), _boolean(params, "header"), sort, tree)
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        return {"text": text}

    def _view_figures(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """The [[selection figures]] of the cells a viewer's copy of the same selection takes.

        A pass over every row the selection holds, on a worker of its own, as a
        stats pass is. A cancel that arrives while the count waits in its queue
        skips it; one that arrives during the count is seen once it is done, and
        the view drops an answer for a selection it has left anyway.
        """
        view = self._viewed()
        sort, tree = _viewer_lens(params)
        spans, keys = _spans(params), _keys(params)
        self._check(identifier)
        try:
            figures = view.figures(spans, keys, sort, tree)
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        self._check(identifier)
        return {"figures": figures.to_dict()}

    def _view_stats(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """One column's [[column stats]] over the rows the lens's [[filter]] lets through.

        A pass over the whole column, on a worker of its own, so the grid goes
        on scrolling while it counts and a filter's run is not queued behind it.
        Asked only when the user asks, one column at a time. A cancel that
        arrives while the pass waits in its queue skips it; one that arrives
        during the pass is seen once it is done, and the view drops an answer
        for a lens it has moved off anyway.
        """
        view = self._viewed()
        column = _string(params, "column")
        _, tree = _viewer_lens(params)
        self._check(identifier)
        try:
            stats = view.stats(column, tree)
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        self._check(identifier)
        return stats.to_dict()

    def _comparison_stats(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """One side's [[column stats]] in a comparison: one file's side of the Columns page.

        ``viewer/stats`` with a ``side``, ``"left"`` or ``"right"``, and the same
        answer: that file's column over that file's rows the lens's [[filter]]
        lets through, the filter asked of the file whole (ADR-0062). The rest of
        the lens — the [[status switch]]es, a pressed count, the sort — chooses
        aligned rows and is not asked. Run and cancelled as ``viewer/stats`` is.
        """
        comparison = self._live()
        column = _string(params, "column")
        side = params.get("side")
        if side not in _WIRE_SIDES:
            raise _BadParams('side is "left" or "right"')
        tree = _lens(params).filter_tree
        self._check(identifier)
        try:
            stats = comparison.stats(column, _WIRE_SIDES[side], tree)
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        self._check(identifier)
        return stats.to_dict()

    def _view_contents(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """What a [[save as]] of the viewer's lens would hold: its rows, columns and new names."""
        view = self._viewed()
        sort, tree = _viewer_lens(params)
        try:
            return {
                "choices": {"shown": _contents(view.saving(_keys(params), sort, tree))},
                "excel_rows": EXCEL_ROWS,
            }
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong

    def _view_save(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """[[Save as]] in a viewer: the rows the lens shows, by ``columns``, written to ``path``."""
        view = self._viewed()
        if params.get("what") != "shown":
            raise _BadParams('a viewer saves what is "shown"')
        sort, tree = _viewer_lens(params)
        keys = _keys(params)
        return self._write(identifier, params, lambda: view.saving(keys, sort, tree))

    def _contents(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """What a [[save as]] of each file of the comparison would hold; the rows of each
        status the lens shows; and, for each [[status switch]] that is off, the rows it
        alone keeps out, which the panel says."""
        comparison = self._live()
        lens, opened, keys = _lens(params), _opened(params), _keys(params)
        try:
            shown = comparison.shown_statuses(lens, opened)
            every = comparison.shown_statuses(replace(lens, statuses=frozenset(STATUSES)), opened)
            return {
                "choices": {
                    _DIFFERENCE: _contents(
                        comparison.difference(lens, opened, keys, _files(params, comparison))
                    ),
                    **{
                        word: _contents(comparison.saving(lens, opened, keys, side))
                        for side, word in SIDE_WORDS.items()
                    },
                },
                "statuses": shown,
                "excel_rows": EXCEL_ROWS,
                "switched_off": {
                    status: every[status] - shown[status]
                    for status in STATUSES
                    if status not in lens.statuses
                },
            }
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong

    def _save(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """[[Save as]] in a comparison, written to ``path``: the [[difference file]] of both
        files' shown rows, or one file's rows its [[pane]] shows."""
        comparison = self._live()
        what = params.get("what")
        lens, opened, keys = _lens(params), _opened(params), _keys(params)
        if what == _DIFFERENCE:
            files = _files(params, comparison)
            return self._write(
                identifier, params, lambda: comparison.difference(lens, opened, keys, files)
            )
        if what not in _WIRE_SIDES:
            raise _BadParams(f'a comparison saves "{_DIFFERENCE}", "left" or "right"')
        side = _WIRE_SIDES[what]
        return self._write(identifier, params, lambda: comparison.saving(lens, opened, keys, side))

    def _write(
        self, identifier: object, params: Mapping[str, Any], plan: Callable[[], Saving]
    ) -> Any:
        """Write what ``plan`` gives to ``path`` as ``format``; the rows written out.

        Each batch written is a ``saving`` progress notification with the rows
        written so far. A cancel stops the write at the next batch, and the file
        is deleted before it reaches ``path`` (``saving.write``). ``write`` refuses
        a format there is not.
        """
        format, path = _string(params, "format"), _string(params, "path")
        self._check(identifier)
        flag = self._running.get(identifier)
        try:
            made = plan()

            def report(rows: int) -> None:
                self._progress(
                    identifier, SAVING, rows=rows, fraction=rows / made.rows if made.rows else 1.0
                )

            rows = write(made, format, path, lambda: flag is not None and flag.cancelled, report)
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        return {"rows": rows}

    def _view_locate(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """Where one of the source's rows sits in the lens's sort: what keeps the user's place."""
        view = self._viewed()
        row = _integer(params, "row")
        try:
            return {"position": view.locate(row, *_viewer_lens(params))}
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong

    def _view_match(self, identifier: object, params: Mapping[str, Any]) -> Any:
        """The next or previous cell with a [[filter match]], from a cell (ADR-0113).

        ``position`` in the lens's coordinates, ``slot`` the cell's column key, or
        null for the edge of the row (so the row's own matches count),
        ``direction`` ``"next"`` or ``"previous"``, and ``shown`` the keys of the
        columns the grid draws, in screen order. Out: ``stop``, ``{position,
        slot}`` or null at the end, and ``more``, whether one more stop follows.
        """
        view = self._viewed()
        sort, tree = _viewer_lens(params)
        try:
            found, more = view.match(
                _integer(params, "position"),
                _string_or_null(params, "slot"),
                _string(params, "direction"),
                _shown(params),
                sort,
                tree,
            )
        except ValueError as wrong:
            raise _BadParams(str(wrong)) from wrong
        if found is None:
            return {"stop": None, "more": more}
        return {"stop": {"position": found.position, "slot": found.cell.key}, "more": more}

    # Answering

    def _viewed(self) -> View:
        if self._view is None:
            raise _NotOpen("open a viewer before asking for its rows")
        return self._view

    def _live(self) -> Comparison:
        if self._comparison is None:
            raise _NotOpen("open a comparison before asking about one")
        return self._comparison

    def _boundary(self, identifier: object, phase: str) -> None:
        """A phase begins: unwind here if the request was cancelled, and say so if not."""
        self._check(identifier)
        self._progress(identifier, phase)

    def _check(self, identifier: object) -> None:
        flag = self._running.get(identifier)
        if flag is not None and flag.cancelled:
            raise EngineError(CANCELLED, "The comparison was canceled before it finished.")

    def _progress(self, identifier: object, phase: str, **told: float) -> None:
        self._emit(
            json.dumps(
                {
                    "jsonrpc": VERSION,
                    "method": PROGRESS,
                    "params": {"id": identifier, "phase": phase, **told},
                }
            )
        )

    def _fail(
        self, identifier: object, code: int, message: str, data: Mapping[str, Any] | None = None
    ) -> None:
        error: dict[str, Any] = {"code": code, "message": message}
        if data is not None:
            error["data"] = dict(data)
        self._emit(json.dumps({"jsonrpc": VERSION, "id": identifier, "error": error}))


_INITIALIZE = "initialize"
"""The one method a session answers before it has been initialized."""

_METHODS: dict[str, Callable[[Session, object, Mapping[str, Any]], Any]] = {
    _INITIALIZE: Session._initialize,
    "open": Session._open,
    "window": Session._window,
    "copy": Session._copy,
    "figures": Session._figures,
    "locate": Session._locate,
    "seek": Session._seek,
    "tally": Session._tally,
    "match": Session._match,
    "map": Session._map,
    "filter": Session._filter,
    "stats": Session._comparison_stats,
    "profile": Session._profile,
    "exchange": Session._exchange,
    "contents": Session._contents,
    "save": Session._save,
    "viewer/open": Session._view_open,
    "viewer/window": Session._view_window,
    "viewer/locate": Session._view_locate,
    "viewer/match": Session._view_match,
    "viewer/filter": Session._view_filter,
    "viewer/polars": Session._view_polars,
    "viewer/copy": Session._view_copy,
    "viewer/figures": Session._view_figures,
    "viewer/stats": Session._view_stats,
    "viewer/contents": Session._view_contents,
    "viewer/save": Session._view_save,
}
"""Every method there is.

They share one signature so that dispatch is a lookup rather than a cascade,
which is why a handler that wants neither the request id nor the params still
takes both.
"""


_VIEWER_OPEN = "viewer/open"

_OPENS = frozenset({"open", "profile", "exchange", _VIEWER_OPEN})
"""The methods that put something new in place to answer from, which a stats pass waits behind."""

_COUNTS = frozenset({"stats", "viewer/stats"})
"""The [[column stats]] passes, which run on a worker of their own."""

_SAVES = frozenset({"save", "viewer/save"})
"""The [[save as]] writes, which run on a worker of their own."""

_FIGURES = frozenset({"figures", "viewer/figures"})
"""The counts of the [[selection figures]], which run on a worker of their own."""

_RECOMPUTATIONS = _OPENS | {"filter", "viewer/filter"} | _COUNTS | _SAVES | _FIGURES
"""The methods that make a new alignment: run on a worker, and cancellable (ADR-0018).

``window``, ``seek``, ``tally``, ``match``, ``locate`` and ``map`` are not among them — they finish
faster than a cancellation could arrive, and they are what is answered while one
of these runs. ``viewer/match`` is not either: its rows were found by the filter's run.
``viewer/open`` is among them for the same reason ``open`` is: a
``viewer/window`` asked while it runs waits behind it rather than being refused.
``filter`` and ``viewer/filter`` are among them because it is a pass over the whole source, and
the grid goes on scrolling the rows it was showing while the pass runs (a
comparison's asks each of its files), and
``viewer/stats`` and ``stats`` for the same reason — on a worker of their own, so that a filter
is not queued behind a count.
``viewer/polars`` is not: it reads the source's schema and nothing else.
``save`` and ``viewer/save`` are among them because a write is a pass over every row it
holds, on a worker of their own; ``contents`` is not, since it counts what a lens
already holds. ``figures`` and ``viewer/figures`` are among them because a whole
column's figures are a pass over every row the lens shows, on a worker of their own.
"""


_Side = Literal["left", "right"]


class _Read:
    """Two tables as the last good read left them, with each file's longest values,
    and the [[source]] each was read under.

    ``absent`` is the side with no file, where one has none: a file deleted in
    its change, or added in it. That side is the other's columns with no rows,
    so every row of the other is removed, or added, and no column is.
    """

    def __init__(
        self,
        left: Table,
        right: Table,
        left_longest: Longest,
        right_longest: Longest,
        left_source: Source,
        right_source: Source,
        absent: _Side | None = None,
    ):
        self.left = left
        self.right = right
        self.left_longest = left_longest
        self.right_longest = right_longest
        self.left_source = left_source
        self.right_source = right_source
        self.absent = absent

    @classmethod
    def of(
        cls,
        left: Table | None,
        right: Table | None,
        left_source: Source,
        right_source: Source,
        held: _Read | None = None,
    ) -> _Read:
        """The pair ``left`` and ``right`` make, nothing standing in for a side that is ``None``.

        Each side's longest values are ``held``'s where its table is the one
        ``held`` has, so a profile that re-reads neither file scans neither.
        """
        absent: _Side | None = None
        if left is None:
            if right is None:
                raise _BadParams("at least one of left and right names a file")
            absent, left = "left", right.without_rows()
        elif right is None:
            absent, right = "right", left.without_rows()

        def longest(table: Table, was: Table | None, found: Longest | None) -> Longest:
            return found if found is not None and table is was else table.longest

        return cls(
            left,
            right,
            longest(left, held.left if held else None, held.left_longest if held else None),
            longest(right, held.right if held else None, held.right_longest if held else None),
            left_source,
            right_source,
            absent,
        )

    def exchanged(self) -> _Read:
        """The same two tables, each on the other side."""
        absent: _Side | None = None
        if self.absent == "left":
            absent = "right"
        elif self.absent == "right":
            absent = "left"
        return _Read(
            self.right,
            self.left,
            self.right_longest,
            self.left_longest,
            self.right_source,
            self.left_source,
            absent,
        )


class _BadParams(ValueError):
    """Params this method cannot use — JSON-RPC's invalid params, not a domain failure."""


class _NotOpen(Exception):
    """A question about a comparison, asked of a session that has none open."""


_PLACEHOLDER = "\u0000window\u0000"
"""Where already-serialised JSON is spliced into a response.

A NUL never survives ``json.dumps`` unescaped, so this cannot collide with
anything the payload itself contains.
"""


def _response(identifier: object, result: Any) -> str:
    """One result as its line, splicing in any JSON polars has already written."""
    written = result.pop(_PLACEHOLDER, None) if isinstance(result, dict) else None
    line = json.dumps({"jsonrpc": VERSION, "id": identifier, "result": result})
    return line if written is None else line.replace(json.dumps(_PLACEHOLDER), written, 1)


def _window(window: Window) -> dict[str, Any]:
    """A window with its rows still exactly as polars wrote them.

    ``entries`` holds the placeholder and ``_response`` puts the real JSON
    there. The extension host relays that string and never parses it — cloning a
    parsed object across ``postMessage`` measured 28 times the cost of the
    string it came from (ADR-0011).
    """
    return {
        "start": window.start,
        "total": window.total,
        "lens": {
            "statuses": [status for status in STATUSES if status in window.lens.statuses],
            "stops": [status for status in STATUSES if status in window.lens.stops],
            "context": window.lens.context,
            "sort": [
                {"column": wanted.column, "direction": wanted.direction}
                for wanted in window.lens.sort
            ],
            "filter": [
                {"column": wanted.column, "kind": wanted.kind} for wanted in window.lens.filter
            ],
        },
        "entries": _PLACEHOLDER,
        _PLACEHOLDER: window.to_json(),
    }


def _viewed_window(window: ViewWindow) -> dict[str, Any]:
    """A viewer's window with its rows exactly as polars wrote them, as a comparison's is."""
    return {
        "start": window.start,
        "total": window.total,
        "entries": _PLACEHOLDER,
        _PLACEHOLDER: window.to_json(),
    }


def _view_column(column: ViewColumn) -> dict[str, Any]:
    """One of a viewer's columns: its key, name and [[column type]], and its longest values.

    And why it could not be read, where it could not (ADR-0042).
    """
    return {
        "key": column.key,
        "name": column.name,
        "type": column.type,
        "longest": list(column.longest),
        "unreadable": column.unreadable,
    }


def _column(column: AlignedColumn, read: _Read) -> dict[str, Any]:
    """One aligned column, under the key every window's cells are prefixed with.

    With each side's longest values, which the view measures to open the column
    at the width they need (ADR-0029). A few kilobytes whatever the file's
    height, because each value is cut and there are a handful per column. A side
    that does not have the column has none.

    And each side's [[column type]], which that pane's header shows and its
    values align by, as a [[viewer]]'s do (ADR-0044): how the column is drawn,
    since cells still compare by [[inferred type]] (ADR-0006). A side without
    the column has none.

    And why each side's column could not be read, where it could not: such a
    column was not compared (ADR-0042), and its header says so.
    """
    left, right = read.left_longest, read.right_longest
    return {
        "key": column.key,
        "name": column.name,
        "left_name": column.left_name,
        "right_name": column.right_name,
        "left_index": column.left_index,
        "right_index": column.right_index,
        "status": column.status,
        "ignored": column.ignored,
        "left_longest": [] if column.left_index is None else list(left[column.left_index].values),
        "right_longest": []
        if column.right_index is None
        else list(right[column.right_index].values),
        "left_type": _type(read.left, column.left_index),
        "right_type": _type(read.right, column.right_index),
        "left_unreadable": column.left_unreadable,
        "right_unreadable": column.right_unreadable,
    }


def _type(table: Table, index: int | None) -> str | None:
    """The [[column type]] of ``table``'s column at ``index``; none where it has no such column."""
    return None if index is None or table.types is None else table.types[index]


def _summary(summary: Summary) -> dict[str, Any]:
    """The whole comparison counted, reported whatever a lens hides (ADR-0012)."""
    return {
        "unchanged": summary.unchanged,
        "changed": summary.changed,
        "added": summary.added,
        "removed": summary.removed,
        "rows": summary.rows,
        "added_columns": summary.added_columns,
        "removed_columns": summary.removed_columns,
        "unreadable_columns": summary.unreadable_columns,
        "column_differences": {
            key: {"changed": count.changed, "minor": count.minor}
            for key, count in summary.column_differences.items()
        },
    }


def _profile(given: Any) -> Profile:
    """A profile as the wire carries it: two lists of column names, and the numbers.

    ``origin`` says whose the key is. ``chosen`` is a profile a person has
    touched, so no key is proposed over it even where it names none — removing
    every key is a choice (ADR-0013). ``proposed`` keeps a proposed key marked as
    one. Absent is a pair nobody has configured, and the engine proposes.
    """
    if not isinstance(given, dict):
        raise _BadParams("profile is an object")
    origin = given.get("origin")
    if origin not in (None, PROPOSED, CHOSEN):
        raise _BadParams("profile.origin is proposed or chosen")
    rules = given.get("rules") or {}
    if not isinstance(rules, dict):
        raise _BadParams("profile.rules is an object")
    unknown = set(rules) - set(RULE_NAMES)
    if unknown:
        raise _BadParams(f"no such rule: {', '.join(sorted(unknown))}")
    return Profile(
        column_roles=roles(key=_names(given, "key"), ignored=_names(given, "ignored")),
        rules=Rules(**{name: bool(value) for name, value in rules.items()}),
        epsilon=_epsilon(given.get("epsilon")),
        order_spine=str(given.get("spine") or "left"),
        key_origin=PROPOSED if origin == PROPOSED else CHOSEN,
        left=_source(given, "left"),
        right=_source(given, "right"),
    )


def _source(given: Mapping[str, Any], side: str, prefix: str = "profile.") -> Source:
    """How one side is read, as the wire says it: a sheet, a delimiter, an encoding, or null each,
    and a [[header row]], 0 where it is absent or null, or ``"none"`` (ADR-0084).

    ``prefix`` is where the wire holds it, which is what a refusal names: a
    comparison's sides are in its profile, and a viewer's one source is a
    parameter of its own.

    A delimiter and an encoding are any text, and the reader refuses one it
    does not read in its own words (``reader._refused_delimiter``,
    ``reader._refused_encoding``), as it does for the command line.
    """
    stated = given.get(side)
    if stated is None:
        return Source()
    if not isinstance(stated, dict):
        raise _BadParams(f"{prefix}{side} is an object")
    unknown = set(stated) - {"sheet", "delimiter", "encoding", "header_row"}
    if unknown:
        raise _BadParams(f"{prefix}{side} has no {', '.join(sorted(unknown))}")
    sheet, delimiter, encoding = (stated.get(name) for name in ("sheet", "delimiter", "encoding"))
    if sheet is not None and not isinstance(sheet, str):
        raise _BadParams(f"{prefix}{side}.sheet is a sheet name")
    if delimiter is not None and not isinstance(delimiter, str):
        raise _BadParams(f"{prefix}{side}.delimiter is text")
    if encoding is not None and not isinstance(encoding, str):
        raise _BadParams(f"{prefix}{side}.encoding is text")
    header_row = stated.get("header_row")
    if header_row not in (None, NO_HEADER_ROW) and (
        isinstance(header_row, bool) or not isinstance(header_row, int)
    ):
        raise _BadParams(f"{prefix}{side}.header_row is a row number or {NO_HEADER_ROW!r}")
    return Source(
        sheet=sheet,
        delimiter=delimiter,
        encoding=encoding,
        header_row=0 if header_row is None else header_row,
    )


def _unconfigured(given: Mapping[str, Any]) -> bool:
    """Whether a profile says nothing about whose it is: a pair nobody has configured."""
    return given.get("origin") is None


def _origin(profile: Profile) -> str:
    """Whose the key is, as the wire says it."""
    return PROPOSED if profile.key_proposed else CHOSEN


def _adrift(adrift: Mapping[str, str]) -> dict[str, Any]:
    """The roles the layout could not place, in the two lists a profile is read as.

    The same shape as the roles in ``_applied``, because what is done with them
    is to put them back: a front end that remembers a profile writes these
    beside the settled roles, so a key is not lost to a file that grew a second
    column of the same name. Never a column of this layout, by construction.
    """
    return {
        "key": [key for key, role in adrift.items() if role == KEY],
        "ignored": [key for key, role in adrift.items() if role == IGNORED],
    }


def _applied(profile: Profile) -> dict[str, Any]:
    """The profile a comparison was made under, in the shape the wire takes one.

    What a front end stages its edits against and sends back when they are
    applied, so it goes out exactly as ``_profile`` reads it in.
    """
    return {
        "key": profile.key_columns,
        "ignored": profile.ignored_columns,
        "rules": {name: getattr(profile.rules, name) for name in RULE_NAMES},
        "epsilon": profile.epsilon,
        "spine": profile.order_spine,
        "origin": _origin(profile),
        "left": asdict(profile.left),
        "right": asdict(profile.right),
    }


def _lens(params: Mapping[str, Any]) -> Lens:
    """The lens a window or a seek is asked through; the differences by default (ADR-0012)."""
    given = params.get("lens")
    if given is None:
        return DIFFERENCES
    if not isinstance(given, dict):
        raise _BadParams("lens is an object")
    tree = given.get("filter_tree")
    return Lens(
        statuses=_lens_names(
            given.get("statuses", list(DIFFERENCES.statuses)),
            "statuses",
            lambda names: Lens(statuses=names).statuses,
        ),
        stops=_lens_names(
            given.get("stops", list(DIFFERENCES.stops)),
            "stops",
            lambda names: Lens(stops=names).stops,
        ),
        context=int(given.get("context", DIFFERENCES.context)),
        sort=_sort(given.get("sort") or []),
        filter=_filter(given.get("filter") or []),
        filter_tree=None if tree is None else _tree(tree, "lens.filter_tree"),
    )


def _viewer_lens(params: Mapping[str, Any]) -> tuple[tuple[Sorted, ...], Node | None]:
    """The sort and the [[filter]] a viewer's window, locate, filter run or copy is asked under.

    Neither is the source's own order and every row. The sort travels in the
    comparison's shape, so the grid sends one sort whichever tab it is in; the
    filter is the tree the webview parsed from the [[filter bar]], never its
    text (ADR-0040), under ``filter_tree``: a name that is not the viewer's
    alone, since ADR-0062 gives a comparison's lens the same tree, beside its
    [[column filter]], which holds ``filter``.
    """
    given = params.get("lens")
    if given is None:
        return (), None
    if not isinstance(given, dict):
        raise _BadParams("lens is an object")
    tree = given.get("filter_tree")
    return _sort(given.get("sort") or []), (
        None if tree is None else _tree(tree, "lens.filter_tree")
    )


def _tree(given: Any, at: str) -> Node:
    """One node of a viewer's filter as the wire carries it, checked for shape alone.

    ``{kind: "term", text}`` is a [[search term]]; ``{kind: "condition",
    column, op, value}`` a column condition, its value a number, a boolean, a
    string or null; ``and`` and ``or`` hold a non-empty list ``of`` nodes, and
    ``not`` one node ``of``. ``at`` is where in the tree a complaint points.
    Whether a condition's value fits its column is the viewer's to say, since
    that takes the columns (``filtering.py``).
    """
    if not isinstance(given, dict):
        raise _BadParams(f"{at} is a {{kind, ...}} object")
    kind = given.get("kind")
    of = given.get("of")
    if kind == "term":
        if not isinstance(given.get("text"), str):
            raise _BadParams(f"{at} is a term, and a term's text is a string")
        return Term(given["text"])
    if kind == "condition":
        column, op, value = given.get("column"), given.get("op"), given.get("value")
        if not isinstance(column, str):
            raise _BadParams(f"{at} is a condition, and its column is a key")
        if op not in OPERATORS:
            raise _BadParams(f"{at}.op is one of {' '.join(sorted(OPERATORS))}, not {op!r}")
        if "value" not in given or not (
            value is None or isinstance(value, bool | int | float | str)
        ):
            raise _BadParams(
                f"{at} is a condition, and its value a number, boolean, string or null"
            )
        return Condition(column, op, value)
    if kind in ("and", "or"):
        if not isinstance(of, list) or not of:
            raise _BadParams(f"{at} is {kind!r}, which holds a list of nodes")
        nodes = tuple(_tree(each, f"{at}.of[{index}]") for index, each in enumerate(of))
        return And(nodes) if kind == "and" else Or(nodes)
    if kind == "not":
        return Not(_tree(of, f"{at}.of"))
    raise _BadParams(f"{at}.kind is term, condition, and, or or not, not {kind!r}")


def _wired(condition: Condition) -> dict[str, Any]:
    """A condition as the wire carried it into ``_tree``."""
    return {
        "kind": "condition",
        "column": condition.column,
        "op": condition.op,
        "value": condition.value,
    }


def _sort(given: Any) -> tuple[Sorted, ...]:
    """A sort as the wire carries it: ``{column, direction}`` objects, first priority first.

    Whether the column exists is the comparison's to say, because only it holds
    the layout; the shape is this layer's.
    """
    if not isinstance(given, list) or any(
        not isinstance(wanted, dict) or not isinstance(wanted.get("column"), str)
        for wanted in given
    ):
        raise _BadParams("lens.sort is a list of {column, direction} objects")
    try:
        return tuple(
            Sorted(wanted["column"], wanted.get("direction", ASCENDING)) for wanted in given
        )
    except ValueError as wrong:
        raise _BadParams(str(wrong)) from wrong


def _lens_names(
    given: Any, field: str, kept: Callable[[frozenset[str]], frozenset[str]]
) -> frozenset[str]:
    """The names a lens field holds, as the wire carries them: a list, checked by ``Lens``.

    ``kept`` builds a lens from the names and gives the field back, so a name
    the lens does not know is the lens's error.
    """
    if not isinstance(given, list) or any(not isinstance(name, str) for name in given):
        raise _BadParams(f"lens.{field} is a list of names")
    try:
        return kept(frozenset(given))
    except ValueError as wrong:
        raise _BadParams(str(wrong)) from wrong


def _filter(given: Any) -> tuple[Filtered, ...]:
    """A filter as the wire carries it: ``{column, kind}`` objects, one per count pressed.

    Whether a named column exists is the comparison's to say, as it is for a
    sort.
    """
    if not isinstance(given, list) or any(
        not isinstance(wanted, dict)
        or not isinstance(wanted.get("column"), str)
        or not isinstance(wanted.get("kind"), str)
        for wanted in given
    ):
        raise _BadParams("lens.filter is a list of {column, kind} objects")
    try:
        return tuple(Filtered(wanted["column"], wanted["kind"]) for wanted in given)
    except ValueError as wrong:
        raise _BadParams(str(wrong)) from wrong


def _epsilon(given: Any) -> float:
    """The tolerance a profile asks for, or the default where it asks for nothing.

    Absent and zero are different answers: a profile that says nothing about
    epsilon is one nobody has configured and gets ``DEFAULT_EPSILON``, while a
    profile that says ``0`` is a user who turned the tolerance off, and turning
    it back on under them would be the comparison deciding something they did
    not.
    """
    if given is None:
        return DEFAULT_EPSILON
    # ``isfinite`` rather than a bare ``>= 0`` so that a NaN and an infinity go
    # with the negatives: one compares false against everything and the other
    # makes every number equal to every other, and neither is a tolerance.
    if (
        isinstance(given, bool)
        or not isinstance(given, (int, float))
        or not math.isfinite(given)
        or given < 0
    ):
        raise _BadParams("profile.epsilon is a number no smaller than zero")
    return float(given)


def _names(given: Mapping[str, Any], field: str) -> list[str]:
    values = given.get(field) or []
    if not isinstance(values, list) or any(not isinstance(name, str) for name in values):
        raise _BadParams(f"profile.{field} is a list of column names")
    return values


def _string(params: Mapping[str, Any], name: str) -> str:
    value = params.get(name)
    if not isinstance(value, str):
        raise _BadParams(f"{name} is a string")
    return value


def _string_or_null(params: Mapping[str, Any], name: str) -> str | None:
    """A string, or ``null`` said outright: a param left out is a mistake, not a null."""
    value = params.get(name)
    if name not in params or (value is not None and not isinstance(value, str)):
        raise _BadParams(f"{name} is a string or null")
    return value


def _boolean(params: Mapping[str, Any], name: str) -> bool:
    value = params.get(name)
    if not isinstance(value, bool):
        raise _BadParams(f"{name} is true or false")
    return value


def _spans(params: Mapping[str, Any]) -> list[Span] | None:
    """The rows a copy is of, as ``{sorted, first, last}`` spans; every row shown for ``null``."""
    given = params.get("rows")
    if given is None:
        return None
    if not isinstance(given, list) or any(not isinstance(span, dict) for span in given):
        raise _BadParams("rows is a list of {sorted, first, last} or null")
    spans = []
    for span in given:
        if not isinstance(span.get("sorted"), bool):
            raise _BadParams("rows[].sorted is true or false")
        spans.append(Span(span["sorted"], _integer(span, "first"), _integer(span, "last")))
    return spans


def _opened(params: Mapping[str, Any]) -> list[tuple[int, int]]:
    """The runs opened in place, each its first and last sorted index."""
    given = params.get("opened")
    if not isinstance(given, list) or any(
        not isinstance(run, list)
        or len(run) != 2
        or any(not isinstance(at, int) or isinstance(at, bool) for at in run)
        for run in given
    ):
        raise _BadParams("opened is a list of [first, last] sorted indices")
    return [(first, last) for first, last in given]


def _keys(params: Mapping[str, Any]) -> list[str]:
    given = params.get("columns")
    if not isinstance(given, list) or any(not isinstance(key, str) for key in given):
        raise _BadParams("columns is a list of column keys")
    return given


def _shown(params: Mapping[str, Any]) -> list[str]:
    """The keys of the columns the grid draws, in screen order: where a step may stop."""
    given = params.get("shown")
    if not isinstance(given, list) or any(not isinstance(key, str) for key in given):
        raise _BadParams("shown is a list of column keys")
    return given


_WIRE_SIDES = {word: side for side, word in SIDE_WORDS.items()}
"""Each side as the engine names it, from its name on the wire."""


def _sides(params: Mapping[str, Any]) -> list[str]:
    """The panes a copy is of, as the wire names them, as the sides the engine does."""
    given = params.get("sides")
    if not isinstance(given, list) or any(side not in _WIRE_SIDES for side in given):
        raise _BadParams('sides is a list of "left" and "right"')
    return [_WIRE_SIDES[side] for side in given]


def _integer(params: Mapping[str, Any], name: str) -> int:
    value = params.get(name)
    if not isinstance(value, int) or isinstance(value, bool):
        raise _BadParams(f"{name} is a whole number")
    return value


def _contents(plan: Saving) -> dict[str, Any]:
    """What one choice of a save holds, as the panel lists it: ``as_text`` only where a
    column is written as its text."""
    held: dict[str, Any] = {
        "rows": plan.rows,
        "columns": len(plan.frame.collect_schema()),
        "renamed": [list(pair) for pair in plan.renamed],
    }
    if plan.as_text:
        held["as_text"] = list(plan.as_text)
    return held


_DIFFERENCE = "diff"
"""The *What* of a comparison's [[save as]] that writes the [[difference file]]."""


def _files(params: Mapping[str, Any], comparison: Comparison) -> dict[str, str]:
    """What the [[difference file]]'s ``_file`` calls each side: ``files``, the names the
    tab gives the two files, or else each file's own name."""
    files = params.get("files", {})
    if not isinstance(files, Mapping):
        raise _BadParams("files is an object of the two files' names")
    named = {}
    for side, word in SIDE_WORDS.items():
        name = files.get(word)
        if name is None:
            source = (comparison.left if side == LEFT else comparison.right).source
            name = word if source is None else source.name
        if not isinstance(name, str):
            raise _BadParams(f"files.{word} is a file's name")
        named[side] = name
    return named


def _versions() -> dict[str, str | None]:
    """Polars' and fastexcel's versions, as this interpreter has them.

    Not the engine's own: it ships as source beside the extension, with no
    package metadata to ask, and the extension knows Captain Grid's version itself.
    """
    return {
        "polars": _installed("polars"),
        "fastexcel": _installed("fastexcel"),
    }


def _fingerprint_of(failure: EngineError) -> dict[str, Any]:
    """An ``unreadable_file``'s ``fingerprint`` for *Report this file*, as the part of its
    ``data`` that carries it; nothing for any other failure.

    Taken here rather than where the reader fails, because it is the protocol's
    to say what versions answered, and because it is only the extension that
    offers the report. A fingerprint that fails anyway costs the report and
    never the error it was to go with.
    """
    path = failure.data.get("path")
    # A setting the reader refused is not the file's fault, and not a file to report.
    if failure.code != UNREADABLE_FILE or not isinstance(path, str) or "refused" in failure.data:
        return {}
    reason = failure.data.get("reason")
    error = reason if isinstance(reason, str) else failure.message
    try:
        return {"fingerprint": fingerprint(Path(path), error, _versions())}
    except Exception as unexpected:
        print(f"captain-grid-engine: fingerprint: {unexpected!r}", file=sys.stderr)
        return {}


def _installed(package: str) -> str | None:
    """What version of ``package`` this interpreter actually has, or nothing."""
    try:
        return metadata.version(package)
    except metadata.PackageNotFoundError:
        return None
