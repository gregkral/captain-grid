"""Picking a key column, so the first screen is useful before the user configures anything.

**Of the columns that could be a key, the one that actually joins these two
files** (ADR-0013, as amended twice). A column qualifies when its values are
unique and non-blank on both sides; among the qualifiers the proposal takes the
leftmost that both joins most of the smaller file and looks like an identifier,
and where there is no such column it ranks what is left by how much of the
smaller file pairs up, then by shape, then leftmost. Defaulting to the first
column would be right most of the time and confidently wrong the rest, and a
wrong key is not a cosmetic failure: it pairs unrelated rows and reports
differences that never happened. Checking is affordable — ADR-0013 measured
twenty-five columns on both sides of a 500,000-row pair at 50 ms — so the engine
checks rather than assumes.

**Qualifying is not the same as joining.** A per-file surrogate id, an export
timestamp or a line number can be unique and filled on each side and share
nothing at all between them; the older rule took the leftmost such column, the
join then matched no row, and every row on both sides came back an orphan. That
is the silent mis-pairing this module exists to prevent, wearing a different
hat, so a candidate whose tokens intersect the other side in zero rows is never
proposed.

**Uniqueness is measured on the token the join will actually use.** Raw cell text
is the wrong thing to count: ``007`` and ``7`` are one value to the comparison
(ADR-0006) and would join as one key, and with the whitespace rule on so would
``A`` and ``A ``. A column that reads as unique but collapses at join time is
exactly the silent mis-pairing the check exists to prevent, so the same
``key_token`` expression answers both questions. Every collapse only merges
values, so this is strictly stricter than counting the text — it costs a little
more per column than the raw ``n_unique`` ADR-0013 timed, in the same one pass.

**Blank rather than merely null**, for the same reason: a cell holding nothing
identifies a row no better than a missing one, and the comparison already treats
the two as one kind of thing.

Single columns only. A composite key is a combinatorial search and a judgement
about what the data means, so the user builds those (ADR-0013). A proposed key
is still all-or-nothing unique: near-keys, where a handful of duplicates would be
tolerated, change what a keyed join means for row alignment and are a separate
decision.

A profile that already names a key is returned untouched: the proposal never
runs again over one a human has touched, and it never takes a key away.
"""

from dataclasses import dataclass, replace
from typing import Any

import polars as pl

from captain_grid_engine import values
from captain_grid_engine.columns import LEFT, RIGHT, AlignedColumn, align_columns
from captain_grid_engine.profile import KEY, PROPOSED, Profile
from captain_grid_engine.reader import Table

_UNIQUE, _FILLED = "unique", "filled"
"""The two answers that decide whether a column could be a key at all."""

_NUMERIC, _INTEGRAL, _LOW, _HIGH, _ASCENDING = "numeric", "integral", "low", "high", "ascending"
_DATED, _SHAPED = "dated", "shaped"
"""The answers that decide what a qualifying column *looks like*, asked in the same pass."""

_ROWS = "rows"
"""How many rows the unique count is measured against, asked in that same ``select``."""

_TOKEN = "token"  # noqa: S105 - a column name, not a secret
"""The one column the overlap join sees: the same key token uniqueness was counted on."""

_UUID = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
"""What a UUID looks like, which is the only thing about a name the proposal reads.

ADR-0013 rejected picking a key by column *name* — ``id``, ``key``, ``_id`` —
because that guesses intent from spelling, and a heuristic that fires on the
wrong header is harder for a user to predict than a rule about the values. This
is not that heuristic returning: the shape of a value is evidence in the data,
it is only ever a tie-break between columns that have already qualified and
already overlap, and it reads the cells rather than the header.
"""

_UUID_SHAPED, _INTEGER, _TEXT, _COUNTER, _DATE, _FLOAT = 5, 4, 3, 2, 1, 0
"""What a qualifying column looks like, best first, as the second thing the rank asks.

A UUID is a value minted to identify a row and nothing else. An integer is the
other thing identifiers are usually made of. Free text is unremarkable but
harmless. A row counter is an integer that turned out to be a line number rather
than an identifier, which is worth stepping over but not worth refusing: it is
below the three things that can be an identifier and above the two things that
cannot. A date identifies an export or an event rather than a row, and a float
is fragile — ADR-0006 compares numbers to fifteen significant digits, so two
files can round one key apart and stop pairing.

One ladder rather than a demotion tier of its own, because a tier above the
shape would sort a dense primary key below *any* other strongly overlapping
column, a money total included, and keying an export on its amounts is a worse
answer than keying it on numbers that might shift.
"""

_COUNTED = 3
"""How long a run of consecutive numbers has to be before it is evidence of a counter.

Two rows in ascending order are a coin toss and one row is nothing at all, so a
short extract whose ids happen to be adjacent would otherwise lose its key to
whatever free text sat beside it — and gain it back by being one value apart.
Three is the shortest run that says something about the column rather than about
the sample.
"""

_STRONG = 0.5
"""The share of the smaller file that has to pair up for a candidate to be a strong one.

One boundary rather than a continuous score, deliberately. A ranking that reads
as "97.2% beats 96.8%" is a proposal the user cannot predict or argue with; a
band says something they can check — *half the smaller file pairs up on this
column*. Below it a candidate is still proposed if nothing better qualifies, so
the band orders the answer without ever being the reason there is none.
"""

_BATCH = 8
"""How many candidates one round of the walk asks about.

On a normal file the column to propose is at or near the left edge, so asking
all fifty is forty-nine answers thrown away. One at a time is the other extreme
and is the wrong shape: the qualifying pass is one ``select`` over the lazy
table, and a scan per column would be a different feature at the budget size.

Eight, so the usual file is one round. Measured (2026-09-13, dev machine) over a
900,000 x 50 pair whose key sits at column two: **7.1s a side before, 1.1s a
side reading through the staged form, and 0.2s a side once batched on top** —
15.1s, 2.3s and 0.4s for the pair. A second run of the baseline read 7.8s, so
the first number is the kinder of the two.

A file where *nothing* qualifies pays a round per eight columns to establish it,
and that is the case batching cannot help: measured over a 300,000 x 50 pair
with no unique column, 0.42s a side batched against 0.38s unbatched. Neutral,
which is what it needs to be — the win is the usual file, not this one.

Ranking keeps the batching rather than spending it: a round that holds a strong,
non-counter, identifier-shaped candidate is the end of the walk, because no
later column could outrank it. Anything weaker is held and the walk goes on, so
only a file whose best candidate is a poor one is asked about in full.

What ranking cost, end to end, measured through the reader (2026-09-16, dev
machine) on the 904,288 x 54 `.xlsx` pair: **0.88s for the pair before, 0.98s
after**, the same key proposed either way. The file where nothing qualifies is
unchanged — 0.84s the pair, both before and after — because a pair with no
qualifier has no overlap to count.

That 0.98s is what stopping at the leftmost settled candidate buys. Ranking the
whole width instead — so the best-shaped column in the file always won, rather
than the leftmost good enough one — measured **2.9s** on the same pair, for the
same key. `_settled` says why that trade went the way it did.
"""


@dataclass(frozen=True)
class _Reading:
    """What one side says about one candidate, off one ``select``.

    Kept as a record rather than collapsed to a verdict on the spot, because the
    rank asks about the same column four more times and re-reading the file to
    answer would be the scan-per-column this module is written to avoid.
    """

    rows: int
    unique: int
    filled: bool
    numeric: bool
    integral: bool
    ascending: bool
    span: float | None
    dated: bool
    shaped: bool

    @property
    def qualifies(self) -> bool:
        """Whether this column could be a key on this side at all."""
        return self.unique == self.rows and self.filled

    @property
    def counting(self) -> bool:
        """Whether this column reads as this side's row counter rather than its data.

        A run of at least ``_COUNTED`` consecutive whole numbers laid out in file
        order — ``1..N``, or the line numbers an export wrote down the side. It
        is a perfect key today and a poor one tomorrow: insert a row near the
        top of a renumbering counter and everything below it shifts, so every
        later row pairs with its neighbour and the comparison reports a file
        that changed everywhere.

        *In file order* is what separates it from a real integer id. An id that
        happens to be dense is still data — it arrives shuffled with respect to
        the other side, it survives an insert, and stepping over it would cost
        the user the best key in the file.

        A snapshot cannot tell a renumbering counter from a gapless primary key,
        which is why this only moves the column one rung down the shape ladder
        rather than ruling it out.
        """
        return (
            self.rows >= _COUNTED
            and self.numeric
            and self.integral
            and self.ascending
            and self.span == self.rows
        )


def propose_key(left: Table, right: Table, profile: Profile) -> Profile:
    """``profile`` with the best column that can be a key named as its key.

    Where the profile already names one, that is somebody's decision and it
    stands unchanged. Where no column qualifies — or every qualifier turns out
    to share no value with the other side — the profile comes back as it went
    in, naming no key: row alignment then has to work without one, which is the
    honest answer rather than a key that would mis-pair.

    Only a proposal this made carries ``PROPOSED``, so a profile never claims
    the engine named a key it did not.

    The candidates are asked about ``_BATCH`` at a time, and every candidate is
    held against the best one seen so far. Only a settled candidate — one no
    column further right could outrank — ends the walk early; every other file
    is asked about in full, because a rank that stopped at the first acceptable
    answer would make the key depend on where the batch boundary fell.
    """
    if profile.key_columns:
        return profile
    columns = align_columns(
        left.columns, right.columns, profile, (left.unreadable, right.unreadable)
    )
    # A key has to exist and be read on both sides to join on, and a column the
    # user called unimportant is not a candidate to identify a row with (ADR-0004).
    candidates = [column for column in columns if column.compared and not column.ignored]
    best: tuple[tuple[int, int, int], AlignedColumn] | None = None
    for at in range(0, len(candidates), _BATCH):
        batch = candidates[at : at + _BATCH]
        on_left = _qualifying(left, batch, LEFT, profile)
        on_right = _qualifying(right, batch, RIGHT, profile)
        qualified = [
            column
            for column in batch
            if on_left[column.key].qualifies and on_right[column.key].qualifies
        ]
        # A side with no rows has no join to count and nothing to choose between,
        # so the overlap pass is skipped rather than run over the whole width of
        # a file where every column qualified vacuously.
        smaller = min(on_left[batch[0].key].rows, on_right[batch[0].key].rows)
        matched = _matching(left, right, qualified, profile) if smaller else {}
        for position, column in enumerate(batch, start=at):
            if column not in qualified:
                continue
            ranking = _rank(
                matched.get(column.key),
                smaller,
                on_left[column.key],
                on_right[column.key],
                position,
            )
            if ranking is None:
                continue
            if _settled(ranking):
                # Leftmost settled, and the walk is over: this outranks every
                # column before it and nothing after it is allowed to displace
                # it, so where the batch boundary fell cannot matter.
                return _proposing(profile, column)
            if best is None or ranking < best[0]:
                best = (ranking, column)
    if best is None:
        # Aligning without a key is stage 2, so at stage 1 this is a pair the
        # comparison cannot yet take — and it is still the honest answer.
        return profile
    return _proposing(profile, best[1])


def _proposing(profile: Profile, column: AlignedColumn) -> Profile:
    """``profile`` with ``column`` named as the key this proposed."""
    return replace(
        profile,
        column_roles={column.key: KEY, **profile.column_roles},
        key_origin=PROPOSED,
    )


def _rank(
    matched: int | None,
    smaller: int,
    on_left: _Reading,
    on_right: _Reading,
    position: int,
) -> tuple[int, int, int] | None:
    """Where this candidate sorts among the qualifiers, or ``None`` if it is vetoed.

    Smaller is better, so the tuple is read as: in the strong band before below
    it, further up the shape ladder before further down, and leftmost last —
    which is the whole of the older rule, kept as the tie-break it always really
    was.

    The veto is the one hard line. A candidate that shares no value with the
    other side cannot pair a single row, so proposing it would turn both files
    entirely into orphans; no amount of shape makes that a key.

    ``matched`` is ``None`` where one of the files has no rows. Nothing can pair
    there whatever column is named, so there is no choice for the overlap to
    make and it steps aside: the veto would refuse every candidate equally, and
    refusing them all would say something about the columns that is really only
    true of the empty file.
    """
    if matched is None:
        overlap = 1.0
    elif matched == 0:
        return None
    else:
        overlap = matched / smaller
    band = 0 if overlap >= _STRONG else 1
    return (band, -_shape(on_left, on_right), position)


def _settled(ranking: tuple[int, int, int]) -> bool:
    """Whether this candidate ends the walk where it stands.

    A strongly overlapping column whose values are UUIDs or whole numbers: the
    two shapes that are evidence somebody minted this column to identify a row.
    The walk returns the *leftmost* of those rather than the best-shaped one in
    the file, which is the one place the rank is not a total order over every
    column — and it is deliberate. A settled candidate already outranks every
    column to its left, so the only thing it can lose to is a better shape
    further right; buying that would mean staging the whole width of every file
    instead of stopping at the second column, measured at 2.9s against 0.98s on
    the 904,288 x 54 pair, and a UUID at column forty is not a better key than a
    unique integer id at column two.

    What this must not do is depend on ``_BATCH``, and it does not: the
    candidates are visited in column order, so the leftmost settled column is
    the leftmost settled column however the rounds are cut.
    """
    band, shape, _ = ranking
    return band == 0 and -shape >= _INTEGER


def _shape(on_left: _Reading, on_right: _Reading) -> int:
    """What the two sides agree this column looks like.

    Agreement, because a column that is a UUID on one side and a date on the
    other is neither — it is two different columns that happen to sit at the
    same position, and the fallback of plain text says exactly that.
    """
    if on_left.shaped and on_right.shaped:
        return _UUID_SHAPED
    if on_left.numeric and on_right.numeric:
        if not (on_left.integral and on_right.integral):
            return _FLOAT
        return _COUNTER if on_left.counting and on_right.counting else _INTEGER
    if on_left.dated and on_right.dated:
        return _DATE
    return _TEXT


def _qualifying(
    table: Table, candidates: list[AlignedColumn], side: str, profile: Profile
) -> dict[str, _Reading]:
    """What this side says about each candidate, in one pass over the file.

    Every answer for every column, and the row count the first is measured
    against, are one ``select`` over the lazy table, so the proposal collects
    once per side per round and the Python that runs is bounded by the column
    count (ADR-0015). A scan per column would be a different feature at the
    budget size. Uniqueness stays an ``n_unique`` against the row count rather
    than ``is_unique().all()``: the mask the latter builds measured three times
    the cost on the ADR-0013 pair, for the same answer.

    The shape answers ride along rather than costing a pass of their own, which
    is why they are asked of every candidate and not only of the qualifiers:
    measured (2026-09-15, dev machine) over eight columns of a 900,000 x 50
    frame, **17-27 ms for the two key answers against 76-83 ms for all nine**,
    both of them noise beside the 1.1s the staged read below costs. Through the
    reader on the real 904,288 x 54 pair the whole proposal went 0.88s to 0.98s
    (2026-09-16), and the pair where nothing qualifies did not move at all.

    Each candidate is read through :func:`values.staged` rather than
    :func:`values.read`, so the token and the blank test are expressions over a
    handful of leaf columns instead of two copies of the whole reading. That is
    18b's cure applied here: measured (2026-09-13, dev machine) over all fifty
    columns of a 900,000 x 50 pair, **7.1s a side inlined against 1.1s staged**.

    A file with no rows makes every column vacuously unique, and every column is
    therefore a candidate. There is nothing to mis-pair in an empty table, so
    this stays a plain consequence of the rule rather than a case of its own.
    """
    if not candidates:
        return {}
    frame, readings = _staged(table, candidates, side)
    counts: list[pl.Expr] = [pl.len().alias(_ROWS)]

    for column, reading in zip(candidates, readings, strict=True):
        cell = reading.value
        token = values.key_token(cell, profile.rules)
        counts.append(token.n_unique().alias(_alias(_UNIQUE, column)))
        # ``ne(...).all()`` asks the question the rule is written in — every cell
        # holds something — rather than counting the blanks to find none.
        counts.append(cell.kind.ne(values.BLANK).all().alias(_alias(_FILLED, column)))
        counts.append(cell.kind.eq(values.NUMBER).all().alias(_alias(_NUMERIC, column)))
        counts.append((cell.number.mod(1) == 0).all().alias(_alias(_INTEGRAL, column)))
        counts.append(cell.number.is_sorted().alias(_alias(_ASCENDING, column)))
        counts.append(cell.number.min().alias(_alias(_LOW, column)))
        counts.append(cell.number.max().alias(_alias(_HIGH, column)))
        counts.append(cell.date.is_not_null().all().alias(_alias(_DATED, column)))
        counts.append(cell.trimmed.str.contains(_UUID).all().alias(_alias(_SHAPED, column)))
    counted = values.stage(frame, readings).select(counts).collect().row(0, named=True)
    return {column.key: _reading(counted, column) for column in candidates}


def _reading(counted: dict[str, Any], column: AlignedColumn) -> _Reading:
    """One column's row of that ``select``, as the record the rank reads."""
    low, high = counted[_alias(_LOW, column)], counted[_alias(_HIGH, column)]
    return _Reading(
        rows=counted[_ROWS],
        unique=counted[_alias(_UNIQUE, column)],
        filled=counted[_alias(_FILLED, column)],
        numeric=counted[_alias(_NUMERIC, column)],
        integral=counted[_alias(_INTEGRAL, column)],
        ascending=counted[_alias(_ASCENDING, column)],
        # Null where the column held no number at all, which is the same answer
        # as "no dense range here" and needs no case of its own.
        span=None if low is None or high is None else high - low + 1,
        dated=counted[_alias(_DATED, column)],
        shaped=counted[_alias(_SHAPED, column)],
    )


def _matching(
    left: Table, right: Table, candidates: list[AlignedColumn], profile: Profile
) -> dict[str, int]:
    """How many left rows each candidate would pair up on the right, in one collect.

    The same join ``compare`` would perform on this key, asked of the key token
    alone: a ``semi`` join counts the left rows whose token appears on the
    right, and the qualifiers have already established that each of those is one
    row. Every candidate's plan goes into one ``pl.collect_all`` rather than a
    collect apiece — measured (2026-09-15, dev machine) on a 900,000 x 50 pair,
    **6-10 ms for one candidate and 30 ms for four together**.

    Only qualifying candidates reach here, so the number of joins is the number
    of columns that could be a key and not the width of the file. A pair where
    the smaller file has no rows pairs up vacuously rather than by division.
    """
    if not candidates:
        return {}
    plans = [
        _tokens(left, column, LEFT, profile)
        .join(_tokens(right, column, RIGHT, profile), on=_TOKEN, how="semi", maintain_order="none")
        .select(pl.len().alias(_ROWS))
        for column in candidates
    ]
    matched = [frame.item() for frame in pl.collect_all(plans)]
    return dict(zip((column.key for column in candidates), matched, strict=True))


def _tokens(table: Table, column: AlignedColumn, side: str, profile: Profile) -> pl.LazyFrame:
    """One candidate's key tokens, as the only column of a lazy frame to join on."""
    frame, (reading,) = _staged(table, [column], side)
    return values.stage(frame, [reading]).select(
        values.key_token(reading.value, profile.rules).alias(_TOKEN)
    )


def _staged(
    table: Table, candidates: list[AlignedColumn], side: str
) -> tuple[pl.LazyFrame, list[values.Staged]]:
    """The candidates' columns under positional names, and the reading of each.

    Positional names, because a file may name two columns the same thing and a
    frame may not — and because the staged read addresses a column by name.
    """
    named = {column.key: f"{side}{column.position(side)}" for column in candidates}
    frame = table.frame.select(
        pl.nth(column.position(side)).alias(named[column.key]) for column in candidates
    )
    return frame, [values.staged(named[column.key]) for column in candidates]


def _alias(count: str, column: AlignedColumn) -> str:
    """Name one column's count inside a ``select`` that holds every column's."""
    return f"{count}:{column.key}"
