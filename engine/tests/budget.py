"""ADR-0010's budget, as a number that can be re-run.

The budget is 500,000 rows by 25 columns on both sides, from `.xlsx`: reading and
comparing inside about 30 seconds, peak memory inside about 4 GB. Those were
targets until `src/core/prototypes/scale.prototype.mjs` turned them into figures,
and that harness measured a TypeScript core that no longer exists (ADR-0011).
This is the same instrument pointed at the engine that does.

**It also settles the question ADR-0017 left open.** Every column is read as text
so that one ``n/a`` in a numeric column cannot become a null, and the read figure
behind the budget was taken with native dtypes — so the read half of the budget
was, strictly, a figure for a reader we no longer have. ``text_cost`` reads one
side both ways and says what the ruling costs.

**Nothing here runs in `make check`.** A run writes two workbooks of twelve and a
half million cells and reads them back; it is minutes, not the couple of seconds
`make check` spends on the scaling guard, and it is a measurement rather than a
regression test. `make budget` is how it runs, and `test_budget.py` holds the
assertions it makes on the way past.

The fixture is cached on disk between runs, keyed by its shape and by what the
generator actually produces, because writing the pair costs more than measuring
against it does. Writing is never part of the verdict: it stands in for the file
the user already has.

Nothing here reads a row in Python either — the fixture is built from a row index
in polars. A generator that looped would be the slowest thing in a harness whose
whole subject is speed, and ADR-0011's ban is not suspended for test code.
"""

# The engine before polars, so that jemalloc reads the engine's setting (ADR-0087).
import captain_grid_engine  # noqa: F401

# isort: split
import hashlib
import json
import os
import platform
import random
import shutil
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from tempfile import TemporaryDirectory, gettempdir

import polars as pl
import xlsx_fixtures

from captain_grid_engine import cache
from captain_grid_engine.compare import compare
from captain_grid_engine.memory import engine_peak, with_children
from captain_grid_engine.profile import Profile, roles
from captain_grid_engine.protocol import SAMPLING, VERSION, Session
from captain_grid_engine.reader import HELD_ROWS, Table, read_table, read_typed
from captain_grid_engine.result import (
    DESCENDING,
    DIFFERENCES,
    WHOLE_FILE,
    Comparison,
    Lens,
    Sorted,
)
from captain_grid_engine.viewer import View

# Unix only, and it is what measures the budget's memory: Windows has no
# ``resource`` and its peak is ticket 30's to measure. Imported only where it
# exists, so the rest of the suite still collects there.
if sys.platform != "win32":
    import resource

GENERATE, GENERATE_WIDE, SCROLL, OPEN = "--generate", "--generate-wide", "--scroll", "--open"
"""How a child is asked for the pair or the viewer's file, or to scroll or open that file."""

GENERATE_WIDE_PAIR, COMPARE_WIDE = "--generate-wide-pair", "--compare-wide"
"""How a child is asked for the wide pair, or to compare it."""

DRAG = "--drag"
"""How a child is asked to open a file in a viewer, or a pair in a comparison, and drag over it."""

DRAG_SEED = 1
"""The seed of a drag's random window starts, so that each run asks the same windows."""

ROWS, COLUMNS = 500_000, 25
"""The pair ADR-0010 is written about."""

SECONDS, GIGABYTES = 30.0, 4.0
"""What reading and comparing that pair is allowed to cost."""

KEY = "order_id"
"""The [[key column]] the pair is compared on.

ADR-0010 meets the budget keyed and only keyed: a key join is a hash lookup per
row and linear in the row count, and the unkeyed path is stage 2.
"""

WINDOW_ROWS = 100
"""Rows in the [[window]] the run asks for — a screenful, as the front end asks for one."""

EDIT_RATE, INSERT_RATE, DELETE_RATE = 50, 100, 100
"""One row in this many is edited, inserted, dropped.

A pair with no differences in it measures a join and nothing else: nothing to
fold into a changed-column list, no orphans to place, and no [[diff]]s for a
[[lens]] to keep. Written as divisors because the fixture is built from a row
index rather than from a random number per row.
"""

READ, LONGEST, COMPARE, SUMMARY, WINDOW, SORT = (
    "read both sides",
    "longest values",
    "compare",
    "summary",
    "first window",
    "sorted window",
)
"""The phases ADR-0010's 30 seconds covers: opening the pair, and showing it.

The longest values are their own phase because they are on the open path for
the first frame to be drawn at fitted widths (ADR-0029), and the promise that
bought that place is that they cost a small fraction of a second.
"""

BUDGETED = (READ, LONGEST, COMPARE, SUMMARY, WINDOW, SORT)
"""The phases the verdict is taken over.

Generating the fixture and reading a side twice more for ``text_cost`` are timed
alongside them and deliberately outside it — one stands in for a file the user
already has, and the other is a second question asked of the same process. Named
by constant rather than by a re-typed string, because a phase misspelled at one
of the two sites would drop out of the verdict without failing anything.
"""

GENERATING, GENERATING_WIDE, AS_TEXT, NATIVELY, VIEWING = (
    "generate the pair",
    "generate the wide file",
    "read as text",
    "read natively",
    "scroll the viewer",
)
GENERATING_WIDE_PAIR, WIDE_UNKEYED, WIDE_KEYED = (
    "generate the wide pair",
    "compare wide, unkeyed",
    "compare wide, keyed",
)
OPEN_COLD, OPEN_WARM, OPEN_TALLER, OPEN_WORKBOOK = (
    "open the viewer, cold",
    "open the viewer, warm",
    "open 2x as tall, warm",
    "open a workbook, cold",
)
DRAG_VIEWER, DRAG_WIDE = "drag the viewer", "drag wide, keyed"
"""The phases outside the verdict."""

SORTED_BY = "total"
"""The column the sorted window is ordered by: numbers, so the [[inferred type]] is timed too."""

SORT_SECONDS = 1.0
"""What the first window under a new sort may cost (25b).

A sort is a [[lens]], and a lens costs a window rather than a recomputation
(ADR-0011): the ordering is worked out once when the sort changes. A second is
the ceiling on that — past it the click reads as the tab stalling. Measured
(2026-09-17, dev machine) on a 500,000 x 25 pair of csvs through the real
reader: **0.19s** for the first differences window under a descending sort
on one numeric column, 0.20s on two, and 0.08s for each window, seek and
locate after it. ``make budget`` on its own pair (same day): **0.18s**, with the
peak unchanged at 2.91 GB.
"""


VIEWER_ROWS, VIEWER_COLUMNS = 900_000, 54
"""The [[viewer]]'s file: text only, shaped like the `biga.parquet` (904,288 x 54) a user scrolled.

A file that wide is where a [[window]] that decodes more than its [[block]]s
shows: before the fix that makes a window read only its blocks (ticket 01 of
viewer-block-read), that one file took the engine to 3.7 GB.
"""

VIEWER_WINDOWS, VIEWER_WINDOW_ROWS = 100, 200
"""Windows the viewer is asked for across its file, and rows in each, as ``store.ts`` asks."""

MEASURED = "2026-10-23, dev machine, macOS arm64, polars 1.44.2"
"""Where and when the ceilings below were measured, in two ``make budget`` runs with the
engine's allocator setting (ADR-0087) and one with polars' default (``_RJEM_MALLOC_CONF=``).

Each ceiling is the higher of the two values with the setting plus 20 %, rounded
up to the next hundredth. ADR-0010 has the table, before and after the setting.
"""

SCROLL_GIGABYTES = 0.56
"""The ceiling on the viewer's peak RSS as it scrolls, its own process's: the value measured
plus 20 % (``MEASURED``).

Measured, ``VIEWER_WINDOWS`` windows of two blocks each: **0.46 GB** peak and
after the windows, 2.03 to 2.04 s. With polars' default: 0.50 GB, 1.85 s.

Measured before (2026-10-20), with the block read as it was before ticket 01
of viewer-block-read: 5.25 GB peak, 1.72 GB after, 17.3 s.
"""

OPEN_GIGABYTES = {OPEN_COLD: 0.40, OPEN_WARM: 0.38}
"""The ceiling on a viewer's peak footprint as it opens the viewer's columns as a csv
(``opening``), cold and warm, each its own process's: the value measured plus 20 %
(``MEASURED``).

Measured: cold **0.33 GB** in 4.29 to 4.53 s, warm **0.31 GB** in 1.78 to
1.81 s. With polars' default: cold 0.78 GB in 3.77 s, over the 0.75 GB that
was the viewer's one ceiling before, which is why the cold open was not
asserted; warm 0.50 GB in 1.63 s.
"""

WORKBOOK_MEASURED = "2026-10-24, dev machine, macOS arm64, 16 GB, polars 1.44.2, fastexcel 0.21.0"
"""Where and when the ``WORKBOOK_*`` ceilings were measured: five cold opens of the viewer's
columns as a workbook (``workbook_opened``), each its own process.

Each ceiling is the highest of the five plus 20 %, as for ``MEASURED``. ADR-0010 has the table.
"""

WORKBOOK_SECONDS = 21.6
"""The ceiling on a cold open of the viewer's columns as a workbook (``workbook_opened``).

Measured (``WORKBOOK_MEASURED``): **17.47 to 17.97 s**. The child's start is about 0.12 s
of it (ADR-0088).
"""

WORKBOOK_PEAK_GIGABYTES = 7.78
"""The ceiling on that open's peak: the engine's footprint or its child's RSS, the higher.

Measured (``WORKBOOK_MEASURED``): the child **5.85 to 6.48 GB**, the engine 0.32 GB. The
peak is calamine's, which holds every cell of the sheet (ADR-0088). It is above ADR-0010's
4 GB; reading a sheet in parts is what would lower it, and ADR-0088 keeps that as the next
step.
"""

WORKBOOK_HELD_GIGABYTES = 0.10
"""The ceiling on the engine's footprint after that open, its child gone (ADR-0088).

Measured (``WORKBOOK_MEASURED``): **0.078 GB**, about what a csv leaves. A read in the
engine, before ADR-0088, held 0.37 GB after a first open of `biga.xlsx`. This is the
ceiling that stops a later change from bringing that memory back.
"""

DRAG_WINDOWS = 1_000
"""Windows of ``VIEWER_WINDOW_ROWS`` rows a fast drag asks at random places: enough to fill
every [[block]] the engine holds (``reader.HELD_BLOCKS``)."""

DRAG_GIGABYTES = {DRAG_VIEWER: 0.66, DRAG_WIDE: 1.16}
"""The ceiling on what the engine holds after a fast drag (``engine_now``), its own
process's: the value measured plus 20 % (``MEASURED``).

Measured, ``DRAG_WINDOWS`` windows: the viewer **0.54 GB**, the keyed wide
comparison **0.96 GB**. With polars' default: 0.79 GB and 2.74 GB.
"""

DRAG_MILLISECONDS = {DRAG_VIEWER: 23.1, DRAG_WIDE: 44.6}
"""The ceiling on what a window of a fast drag costs on average, its own process's: the
value measured plus 20 % (``MEASURED``).

Measured: the viewer **19.2 ms** a window, the keyed wide comparison
**37.0 to 37.1 ms**. With polars' default: 17.3 ms and 34.5 ms. So the setting
costs about a tenth more a window.

The spec's 4 ms is not met on these files, with the setting or without it.
What costs the time is the files' shape and not the allocator. The viewer's
parquet is polars' default, with row groups of 128,572 rows of text that is
different in each cell, and a [[viewer]] scans a parquet in place
(``read_typed``): the same file in row groups of ``reader.ROW_GROUP`` rows
takes 2.3 ms a window. A comparison's window at 54 columns costs about 36 ms
whatever the row groups. On `biga.parquet`, the setting's window is 3.2 ms
(ADR-0087).
"""

TALLER = 2
"""How many times ``VIEWER_ROWS`` the growth check's csv is, at the same columns."""

GROWTH = 2.2
"""The most the taller open's peak may be, as a multiple of the warm open's.

Two times for two times the height, and a tenth more for the run-to-run noise.
This catches a peak that grows faster than the height. A peak that grows with
the width is what ``OPEN_GIGABYTES`` catches, at this width.
"""

WIDE_GIGABYTES = {WIDE_UNKEYED: 1.92, WIDE_KEYED: 1.91}
"""The ceiling on a comparison of the wide pair's peak RSS, its own process's: the value
measured plus 20 % (``MEASURED``).

Measured: unkeyed **1.59 to 1.60 GB**, keyed **1.58 to 1.59 GB**, and 0.17 GB
after the comparison. With polars' default: 2.16 GB and 2.78 GB, and 1.19 GB
and 1.31 GB after.

Ticket 03 of comparison-memory (the verdict step stays inside the budget) took
the peak from 6.4 to 8.5 GB to 2.5 to 2.7 GB (ADR-0010 has the table).
"""

WIDE_SECONDS = {WIDE_UNKEYED: 16.2, WIDE_KEYED: 9.3}
"""The ceiling on a comparison of the wide pair's time: the time measured before
comparison-memory, plus 10 %. Enforced since ticket 03, as ``WIDE_GIGABYTES``.

The time is ``compare``, the summary and the first window: the work that
comparison-memory changes. The read of both sides comes before it and is
reported apart.

Measured (2026-10-20, dev machine, polars 1.44.2), three runs of each case,
each its own process, before comparison-memory changed anything:

- unkeyed: 16.3 s at 6.41 GB, 14.7 s at 7.53 GB, 13.9 s at 8.51 GB peak RSS,
  2.9 to 3.1 GB after;
- keyed: 8.24 s at 6.60 GB, 8.49 s at 6.60 GB, 8.57 s at 6.46 GB peak RSS,
  3.0 to 3.6 GB after.

The ceiling is the middle time of the three plus 10 %. The unkeyed time moves
by more than 10 % from run to run. The peaks before are higher than the 7.8 GB
and 5.0 GB the user's `biga.parquet` gave, because one column in nine here is a
number and one a date. After comparison-memory, three runs took 12.4 to 13.5s
unkeyed and 7.4 to 7.9s keyed.

With the engine's allocator setting (``MEASURED``): 10.41 to 10.43 s unkeyed and
6.26 to 6.34 s keyed. With polars' default: 10.50 s and 6.43 s. So the
comparison keeps the setting (ADR-0087).
"""


@dataclass(frozen=True)
class Phase:
    """One named piece of work, what it cost, and where memory stood when it ended."""

    label: str
    seconds: float
    peak_gigabytes: float
    """The process's high-water mark as of the end of this phase.

    A high-water mark never falls, so this is cumulative by construction: it is
    the most the machine has been asked for by the time the phase finished,
    rather than the phase's own footprint. That is the number ADR-0010 budgets —
    what the extension host's neighbours actually feel — and it is why a phase's
    figure may not be read as that phase's memory.
    """

    @property
    def budgeted(self) -> bool:
        return self.label in BUDGETED

    def __str__(self) -> str:
        return f"{self.label:<24} {self.seconds:>7.2f}s   peak {self.peak_gigabytes:>5.2f} GB"


@dataclass
class Run:
    """Every phase of one measurement, and the verdict ADR-0010 asks of them."""

    rows: int
    columns: int
    phases: list[Phase] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    """Lines the report prints as measured and asserts nothing about: the row
    counts a run reached, where its fixture came from, and what text cost."""
    text: TextCost | None = None
    """What ADR-0017's ruling cost on this run, once it has been measured."""
    viewing: Viewing | None = None
    """What scrolling the viewer's file cost, once it has been measured."""
    opening: Opening | None = None
    """What opening the viewer's file as a csv cost, once it has been measured."""
    workbook: WorkbookOpening | None = None
    """What opening the viewer's file as a workbook cost, cold, once it has been measured."""
    comparing: list[WideComparison] = field(default_factory=list)
    """What comparing the wide pair cost, unkeyed and keyed, once measured."""
    dragging: list[Dragging] = field(default_factory=list)
    """What a fast drag kept, in the viewer and in the wide comparison, once measured."""
    memory_notifications: list[str] = field(default_factory=list)
    """The ``memory`` notifications the engine sent while the run measured (ADR-0098)."""

    @property
    def seconds(self) -> float:
        """Wall clock for reading and comparing, which is what the budget names."""
        return sum(record.seconds for record in self.phases if record.budgeted)

    @property
    def peak(self) -> float:
        """Peak memory in GB reached by the end of the budgeted work."""
        budgeted = [record.peak_gigabytes for record in self.phases if record.budgeted]
        return max(budgeted, default=resident_peak())

    @property
    def sort_seconds(self) -> float:
        """What the first window under a sort cost, which is its own line (``SORT_SECONDS``)."""
        return sum(record.seconds for record in self.phases if record.label == SORT)

    @property
    def meets_wall_clock(self) -> bool:
        return self.seconds <= SECONDS

    @property
    def meets_memory(self) -> bool:
        return self.peak <= GIGABYTES

    def __str__(self) -> str:
        return "\n".join(
            [
                f"ADR-0010 budget: {self.rows:,} x {self.columns} both sides, "
                f"~{SECONDS:.0f}s, ~{GIGABYTES:.0f} GB",
                f"python {platform.python_version()} on {platform.platform()}, "
                f"polars {pl.__version__}",
                "",
                *(f"  {record}" for record in self.phases),
                "  (peak is the whole process's high-water mark, not the phase's own)",
                *([f"  {self.viewing}"] if self.viewing else []),
                *([f"  {self.opening}"] if self.opening else []),
                *([f"  {self.workbook}"] if self.workbook else []),
                *(f"  {drag}" for drag in self.dragging),
                "",
                *self.notes,
                "",
                f"  {_verdict(self.meets_wall_clock)}  read + compare in ~{SECONDS:.0f}s"
                f"      actual {self.seconds:.1f}s",
                f"  {_verdict(self.meets_memory)}  peak memory under ~{GIGABYTES:.0f} GB"
                f"      actual {self.peak:.2f} GB",
                f"  {_verdict(self.sort_seconds <= SORT_SECONDS)}  a sort in ~{SORT_SECONDS:.0f}s"
                f"      actual {self.sort_seconds:.2f}s",
                *(
                    [
                        f"  {_verdict(self.viewing.peak_gigabytes <= SCROLL_GIGABYTES)}  "
                        f"viewer peak under ~{SCROLL_GIGABYTES:.2f} GB"
                        f"      actual {self.viewing.peak_gigabytes:.2f} GB"
                    ]
                    if self.viewing
                    else []
                ),
                *(
                    [
                        *(
                            f"  {_verdict(opened.peak_gigabytes <= OPEN_GIGABYTES[opened.label])}"
                            f"  {opened.label} under ~{OPEN_GIGABYTES[opened.label]:.2f} GB"
                            f"      actual {opened.peak_gigabytes:.2f} GB {OPEN_MEASURE}"
                            for opened in (self.opening.cold, self.opening.warm)
                        ),
                        f"  {_verdict(self.opening.growth <= GROWTH)}  "
                        f"open {TALLER}x as tall under ~{GROWTH:.1f}x the peak"
                        f"      actual {self.opening.growth:.2f}x",
                    ]
                    if self.opening
                    else []
                ),
                *(
                    [
                        f"  {_verdict(self.workbook.seconds <= WORKBOOK_SECONDS)}  "
                        f"{OPEN_WORKBOOK} in ~{WORKBOOK_SECONDS:.1f}s"
                        f"      actual {self.workbook.seconds:.1f}s",
                        f"  {_verdict(self.workbook.peak_gigabytes <= WORKBOOK_PEAK_GIGABYTES)}  "
                        f"{OPEN_WORKBOOK}, peak under ~{WORKBOOK_PEAK_GIGABYTES:.2f} GB"
                        f"      actual {self.workbook.peak_gigabytes:.2f} GB",
                        f"  {_verdict(self.workbook.held_gigabytes <= WORKBOOK_HELD_GIGABYTES)}  "
                        f"{OPEN_WORKBOOK}, held under ~{WORKBOOK_HELD_GIGABYTES:.2f} GB"
                        f"      actual {self.workbook.held_gigabytes:.2f} GB {OPEN_MEASURE}",
                    ]
                    if self.workbook
                    else []
                ),
                *(
                    line
                    for wide in self.comparing
                    for line in (
                        f"  {_verdict(wide.meets_memory)}  {wide.label} under "
                        f"~{WIDE_GIGABYTES[wide.label]:.2f} GB      "
                        f"actual {wide.peak_gigabytes:.2f} GB",
                        f"  {_verdict(wide.meets_wall_clock)}  {wide.label} in "
                        f"~{wide.ceiling:.1f}s      actual {wide.seconds:.1f}s",
                    )
                ),
                *(
                    line
                    for drag in self.dragging
                    for line in (
                        f"  {_verdict(drag.meets_memory)}  {drag.label} keeps under "
                        f"~{DRAG_GIGABYTES[drag.label]:.2f} GB      "
                        f"actual {drag.drag_gigabytes:.2f} GB {OPEN_MEASURE}",
                        f"  {_verdict(drag.meets_wall_clock)}  {drag.label} in "
                        f"~{DRAG_MILLISECONDS[drag.label]:.1f} ms a window      "
                        f"actual {drag.milliseconds:.2f} ms",
                    )
                ),
                "  ----    view never blocks >100ms   not measurable here (issue 18)",
            ]
        )


def _verdict(met: bool) -> str:
    return "MEETS " if met else "MISSES"


def resident_peak() -> float:
    """The most resident memory this process has held, in GB.

    ``ru_maxrss`` is a high-water mark the kernel keeps, so there is no sampler
    to run and nothing to miss between two samples. It covers this process only,
    which is what makes writing the fixture in a child the right answer. Its unit
    is the one thing that varies: bytes on macOS, kibibytes on Linux.
    """
    if sys.platform == "win32":
        raise NotImplementedError("the budget's memory is not measured on Windows: ticket 30")
    return _maxrss(resource.RUSAGE_SELF)


def _maxrss(who: int) -> float:
    """``ru_maxrss`` of ``who`` (``resource.RUSAGE_SELF`` or ``RUSAGE_CHILDREN``), in GB."""
    peak = resource.getrusage(who).ru_maxrss
    scale = 1 if platform.system() == "Darwin" else 1024
    return peak * scale / 2**30


def engine_now() -> float:
    """The [[engine memory]] this process holds now, in GB: the number the status bar shows.

    It is the engine's own function (``memory.with_children``), so the budget measures what
    the user sees (ADR-0098): the footprint on macOS, ``VmRSS`` on Linux, and a workbook's
    child while one runs.
    """
    held = with_children()
    if held is None:
        raise OSError("the engine memory cannot be read on this system")
    return held / 2**30


OPEN_MEASURE = "footprint" if platform.system() == "Darwin" else "RSS"
"""What a viewer open's peak is (``footprint_peak``), as the report names it."""


def footprint_peak() -> float:
    """The most memory this process has held as macOS counts it, in GB; elsewhere ``resident_peak``.

    The phys_footprint is what Activity Monitor shows (``memory.engine_peak``). Unlike
    ``ru_maxrss``, it does not count the clean pages of a file mapped into memory, which
    macOS drops without a swap: polars maps the whole csv it converts, so the RSS of
    a first open is the csv's size and more, whatever the engine holds
    (ADR-0010). Linux has no such peak, so there the RSS is what is measured.
    """
    if platform.system() != "Darwin":
        return resident_peak()
    peak = engine_peak(os.getpid())
    if peak is None:
        raise OSError("the peak footprint cannot be read")
    return peak / 2**30


def children_peak() -> float:
    """The most resident memory a child of this process has held, in GB: of the children that
    ended, the one that held the most (``resident_peak``)."""
    return _maxrss(resource.RUSAGE_CHILDREN)


def turn_sampling_on() -> list[str]:
    """Turn this process's [[engine memory]] sampling on, as the host does for the tab in front.

    Every ceiling is then measured with the sampler's thread awake (ADR-0098). The
    ``memory`` notifications are kept in the list returned, which the run counts.
    """
    sent: list[str] = []
    Session(sent.append).handle(
        json.dumps({"jsonrpc": VERSION, "method": SAMPLING, "params": {"on": True}})
    )
    return sent


def record(run: Run, label: str, seconds: float) -> None:
    """Keep what a piece of work cost, and print it as it lands.

    Printed as it goes rather than at the end because a run is minutes long, and
    a harness that says nothing until it is finished is one nobody can tell from
    a hang — the argument ADR-0010 makes about the extension itself.
    """
    run.phases.append(Phase(label, seconds, resident_peak()))
    print(f"  {run.phases[-1]}", flush=True)


@contextmanager
def phase(run: Run, label: str) -> Iterator[None]:
    """Time a piece of work into ``run``."""
    started = time.perf_counter()
    try:
        yield
    finally:
        record(run, label, time.perf_counter() - started)


def measure(rows: int = ROWS, columns: int = COLUMNS) -> Run:
    """Read, compare and window a budget-sized pair, reporting what each phase cost.

    The phases are the ones a user waits through: both files read, the rows
    aligned, the comparison counted, and the first screenful painted. A
    [[table]] is a scan until something asks it for cells (ADR-0020), so the
    window is where the files are materialised and where the memory figure is
    made.

    The read phase is a cold one however often this is run: the [[normalised
    parquet]] cache lives in a temp directory per process unless the extension
    names one (``cache.py``), and nothing names one here, so a process that has
    just started has converted nothing, and the reuse of the `.xlsx` fixture
    between runs does not carry over into the read being measured.
    """
    run = Run(rows=rows, columns=columns)
    left_path, right_path = fixture(rows, columns, run)
    run.memory_notifications = turn_sampling_on()

    with phase(run, READ):
        left, right = read_table(left_path), read_table(right_path)
    with phase(run, LONGEST):
        found = left.longest, right.longest
    profile = Profile(column_roles=roles(key=[KEY]))
    with phase(run, COMPARE):
        comparison = compare(left, right, profile)
    with phase(run, SUMMARY):
        summary = comparison.summary
    with phase(run, WINDOW):
        window = comparison.window(0, WINDOW_ROWS, DIFFERENCES)
    sorted_by = next(column.key for column in comparison.columns if column.name == SORTED_BY)
    with phase(run, SORT):
        comparison.window(0, WINDOW_ROWS, Lens(sort=(Sorted(sorted_by, DESCENDING),)))

    run.notes.append(
        f"  {summary.rows:,} aligned rows — {summary.changed:,} changed, "
        f"{summary.added:,} added, {summary.removed:,} removed; "
        f"{window.total:,} entries under the differences [[lens]]"
    )
    longest = sum(len(value) for side in found for column in side for value in column.values)
    run.notes.append(f"  {longest:,} characters of longest values across both sides")
    run.notes.append(
        f"  {len(run.memory_notifications):,} engine memory notifications, "
        "with sampling on (ADR-0098)"
    )
    run.text = text_cost(left_path, run)
    run.viewing = scrolled(wide_fixture(run), VIEWER_ROWS, VIEWER_WINDOWS, blocks=2)
    print(f"  {run.viewing}", flush=True)
    run.opening = opening(
        wide_fixture(run, VIEWER_ROWS, ".csv"), wide_fixture(run, VIEWER_ROWS * TALLER, ".csv")
    )
    print(f"  {run.opening}", flush=True)
    run.workbook = workbook_opened(wide_fixture(run, VIEWER_ROWS, ".xlsx"))
    print(f"  {run.workbook}", flush=True)
    left_wide, right_wide = wide_pair(run)
    for label, key in ((WIDE_UNKEYED, None), (WIDE_KEYED, KEY)):
        run.comparing.append(compared(label, left_wide, right_wide, key))
        print(f"  {run.comparing[-1]}", flush=True)
    run.dragging.append(dragged(DRAG_VIEWER, DRAG_WINDOWS, wide_fixture(run)))
    print(f"  {run.dragging[-1]}", flush=True)
    run.dragging.append(dragged(DRAG_WIDE, DRAG_WINDOWS, left_wide, right_wide, KEY))
    print(f"  {run.dragging[-1]}", flush=True)
    return run


@dataclass(frozen=True)
class WideComparison:
    """What one child process cost to read and compare the wide pair.

    Its own process, so that its peak is this comparison's and not the
    budget pair's. The memory after is read while the comparison is still
    held, as an open tab holds it, so that a peak can be told from memory the
    process keeps.
    """

    label: str
    read_seconds: float
    seconds: float
    """``compare``, the summary and the first window, after the read."""
    peak_gigabytes: float
    after_gigabytes: float
    """The [[engine memory]] (``engine_now``). On macOS it is the footprint, and the peak is the
    RSS (``resident_peak``), so the memory after can be above the peak."""

    @property
    def ceiling(self) -> float:
        return WIDE_SECONDS[self.label]

    @property
    def meets_memory(self) -> bool:
        return self.peak_gigabytes <= WIDE_GIGABYTES[self.label]

    @property
    def meets_wall_clock(self) -> bool:
        return self.seconds <= self.ceiling

    def __str__(self) -> str:
        return (
            f"{self.label:<24} {self.seconds:>7.2f}s   peak {self.peak_gigabytes:>5.2f} GB"
            f"   {self.after_gigabytes:.2f} GB after the comparison"
            f" (its own process, after a read of {self.read_seconds:.2f}s)"
        )


def compared(label: str, left: Path, right: Path, key: str | None) -> WideComparison:
    """What a child process costs that compares ``left`` with ``right``, on ``key`` or none."""
    done = _child(COMPARE_WIDE, left, right, key or "", capture=True)
    read, seconds, peak, after = (float(number) for number in done.stdout.split())
    return WideComparison(label, read, seconds, peak, after)


def compare_wide(left: Path, right: Path, key: str) -> tuple[float, float, Comparison]:
    """Read both sides and compare them as a tab does, keyed on ``key`` or unkeyed if empty.

    The comparison is returned, so that the memory after it is read while it
    is still held.
    """
    started = time.perf_counter()
    sides = read_table(left), read_table(right)
    read = time.perf_counter() - started
    started = time.perf_counter()
    comparison = compare(*sides, Profile(column_roles=roles(key=[key] if key else [])))
    assert comparison.summary.rows > 0
    comparison.window(0, WINDOW_ROWS, DIFFERENCES)
    return read, time.perf_counter() - started, comparison


@dataclass(frozen=True)
class Viewing:
    """What one child process cost to scroll a file in a [[viewer]].

    Its own process, so that its peak is the viewer's and not the comparison's,
    which reached gigabytes before it. The memory after the windows is apart
    from the peak, so that a peak can be told from memory the process keeps.
    """

    seconds: float
    peak_gigabytes: float
    after_gigabytes: float
    """The [[engine memory]] (``engine_now``). On macOS it is the footprint, and the peak is the
    RSS (``resident_peak``), so the memory after can be above the peak."""

    def __str__(self) -> str:
        return (
            f"{VIEWING:<24} {self.seconds:>7.2f}s   peak {self.peak_gigabytes:>5.2f} GB"
            f"   {self.after_gigabytes:.2f} GB after the windows (its own process)"
        )


def scrolled(path: Path, rows: int, windows: int, blocks: int) -> Viewing:
    """What a child process costs that scrolls ``path`` over ``blocks`` blocks a window."""
    done = _child(SCROLL, path, rows, windows, blocks, capture=True)
    seconds, peak, after = (float(number) for number in done.stdout.split())
    return Viewing(seconds, peak, after)


@dataclass(frozen=True)
class Opening:
    """What a [[viewer]] costs to open the viewer's file as a csv, each open its own process.

    Cold is the first open, with an empty cache, so it converts the csv to its
    [[normalised parquet]]. Warm is the next open, with that parquet kept, as a
    tab opened again in the same window finds it. Taller is a warm open of the
    same columns at ``TALLER`` times the height.

    On macOS, each peak is the footprint (``footprint_peak``) and not the RSS: a cold
    open's RSS counts the csv polars maps, about its size, which no engine
    change can lower.
    """

    cold: Phase
    warm: Phase
    taller: Phase

    @property
    def growth(self) -> float:
        """The taller warm open's peak, as a multiple of the warm open's."""
        return self.taller.peak_gigabytes / self.warm.peak_gigabytes

    def __str__(self) -> str:
        return "\n  ".join(
            f"{phase}   (its own process, {OPEN_MEASURE})"
            for phase in (self.cold, self.warm, self.taller)
        )


def opening(path: Path, taller: Path) -> Opening:
    """Open ``path`` cold and then warm, and ``taller`` warm, each in a child of its own."""
    with TemporaryDirectory(prefix="captain-grid-budget-cache-") as directory:
        kept = Path(directory)
        cold, warm = _opened(OPEN_COLD, path, kept), _opened(OPEN_WARM, path, kept)
        # The taller file's cold open only converts it, so that the next is warm.
        _opened(OPEN_COLD, taller, kept)
        return Opening(cold, warm, _opened(OPEN_TALLER, taller, kept))


def _opened(label: str, path: Path, kept: Path) -> Phase:
    """What a child process costs that opens ``path`` in a viewer, its cache in ``kept``."""
    opened = json.loads(_child(OPEN, path, kept, capture=True).stdout)
    return Phase(label, opened["seconds"], opened["peak"])


@dataclass(frozen=True)
class WorkbookOpening:
    """What a [[viewer]] costs to open the viewer's file as a workbook, cold, in its own process.

    The engine converts the workbook in a child of its own, which exits when the
    parquet is written (ADR-0088). So the peak of the open is the child's, and
    what the engine holds after is about what a csv leaves. The held footprint
    is read while the view is still open, as a tab holds it.
    """

    seconds: float
    engine_gigabytes: float
    """The engine's peak footprint (``footprint_peak``)."""
    child_gigabytes: float
    """The peak RSS of the child that converted the workbook (``children_peak``)."""
    held_gigabytes: float
    """The engine's footprint after the open (``engine_now``)."""

    @property
    def peak_gigabytes(self) -> float:
        """The most that the engine or its child held."""
        return max(self.engine_gigabytes, self.child_gigabytes)

    def __str__(self) -> str:
        return (
            f"{OPEN_WORKBOOK:<24} {self.seconds:>7.2f}s   peak {self.peak_gigabytes:>5.2f} GB"
            f"   (the engine {self.engine_gigabytes:.2f} GB {OPEN_MEASURE}, its child "
            f"{self.child_gigabytes:.2f} GB RSS)   {self.held_gigabytes:.2f} GB after the open"
            f" (its own process, {OPEN_MEASURE})"
        )


def workbook_opened(path: Path) -> WorkbookOpening:
    """What a child process costs that opens the workbook ``path`` in a viewer, its cache empty."""
    with TemporaryDirectory(prefix="captain-grid-budget-cache-") as directory:
        opened = json.loads(_child(OPEN, path, directory, capture=True).stdout)
    return WorkbookOpening(opened["seconds"], opened["peak"], opened["child"], opened["held"])


def open_view(path: Path, kept: Path) -> View:
    """Open ``path`` as the viewer's ``open`` does, and ask its first window.

    The cache is the directory ``kept``, as the extension names its window's
    (``cache.SHARED``), so that a second child finds the parquet the first wrote.
    The view is returned, so that it still holds its columns when the peak is read.
    """
    os.environ[cache.SHARED] = str(kept)
    opened = View(read_typed(path))
    assert len(opened.columns) == opened.table.width and opened.rows > 0
    opened.window(0, VIEWER_WINDOW_ROWS)
    return opened


def _child(flag: str, *args: object, capture: bool = False) -> subprocess.CompletedProcess[str]:
    """Run this file again in a child process, under ``flag``, and fail if it fails."""
    command = [sys.executable, str(Path(__file__).resolve()), flag, *map(str, args)]
    return subprocess.run(command, check=True, capture_output=capture, text=True)


def scroll(path: Path, rows: int, windows: int, blocks: int) -> View:
    """Ask ``windows`` windows across a file of ``rows`` rows, each over one or two ``blocks``.

    A window of two blocks starts a hundred rows before a block ends; a window
    of one starts a hundred rows into a block.

    The table is a scan of the file itself and not ``read_table``'s: the
    [[normalised parquet]] cache is a temp directory per process, so each run
    would convert the file first, and that conversion's peak is not the
    viewer's.

    The view is returned, so that the memory after the windows is read while
    the view still holds its blocks, as an open tab does.
    """
    assert blocks in (1, 2)
    opened = View(Table(frame=pl.scan_parquet(path)))
    # The last block a window may start in: its next block must be a full one.
    last = rows // HELD_ROWS - 2
    into = HELD_ROWS - VIEWER_WINDOW_ROWS // 2 if blocks == 2 else VIEWER_WINDOW_ROWS // 2
    for step in range(windows):
        opened.window(step * last // windows * HELD_ROWS + into, VIEWER_WINDOW_ROWS)
    return opened


@dataclass(frozen=True)
class Dragging:
    """What one child process holds after a fast drag of the scrollbar, and before it.

    Its own process, so that the footprints are its own (``engine_now``).
    Each is read while the [[viewer]] or the comparison is still open, as a tab
    holds it.
    """

    label: str
    windows: int
    started_gigabytes: float
    """After the engine and polars load, before the files are read."""
    open_gigabytes: float
    """After the open: for a comparison the comparison too, and the first window."""
    drag_gigabytes: float
    """After ``windows`` windows at random places."""
    peak_gigabytes: float
    """The most the process held, up to the end of the drag (``footprint_peak``)."""
    seconds: float
    """For the windows of the drag, not the open."""

    @property
    def growth(self) -> float:
        """The drag's footprint, as a multiple of the footprint before a cell was read."""
        return self.drag_gigabytes / self.started_gigabytes

    @property
    def milliseconds(self) -> float:
        """What a window of the drag cost, on average."""
        return self.seconds * 1000 / self.windows

    @property
    def meets_memory(self) -> bool:
        return self.drag_gigabytes <= DRAG_GIGABYTES[self.label]

    @property
    def meets_wall_clock(self) -> bool:
        return self.milliseconds <= DRAG_MILLISECONDS[self.label]

    def __str__(self) -> str:
        return (
            f"{self.label:<24} {self.started_gigabytes:.3f} GB started, "
            f"{self.open_gigabytes:.3f} GB after the open, {self.drag_gigabytes:.3f} GB after "
            f"{self.windows:,} windows ({self.growth:.2f}x), peak {self.peak_gigabytes:.2f} GB, "
            f"{self.milliseconds:.2f} ms a window (its own process, {OPEN_MEASURE})"
        )


def dragged(
    label: str, windows: int, left: Path, right: Path | None = None, key: str = ""
) -> Dragging:
    """What a child process holds that opens ``left`` in a viewer, or the pair in a comparison
    on ``key`` or unkeyed, and asks ``windows`` windows at random places (``drag``)."""
    done = _child(DRAG, windows, left, right or "", key, capture=True)
    started, opened, after, peak, seconds = (float(number) for number in done.stdout.split())
    return Dragging(label, windows, started, opened, after, peak, seconds)


def drag(windows: int, left: Path, right: Path | None, key: str) -> tuple[float, ...]:
    """Open ``left`` in a viewer, or the pair in a comparison, and ask ``windows`` windows of
    ``VIEWER_WINDOW_ROWS`` rows at random places, as a fast drag of the scrollbar does.

    The files are read as the user's tab reads them: ``read_typed`` for a viewer,
    as ``open_view`` does, and ``read_table`` for a comparison. So the windows
    read the [[normalised parquet]]'s small row groups (``reader.ROW_GROUP``),
    and not the row groups of the file itself, which can be far larger. The
    comparison is on ``key``, or unkeyed if it is empty, and shows the whole
    file, so that its windows go everywhere a viewer's go.

    Returns the footprint before the read, after the open, after the drag, the
    peak, and the drag's seconds, in the order ``Dragging`` holds them.
    """
    started = engine_now()
    profile = Profile(column_roles=roles(key=[key] if key else []))
    opened: View | Comparison = (
        View(read_typed(left))
        if right is None
        else compare(read_table(left), read_table(right), profile)
    )

    def window(start: int) -> int:
        if isinstance(opened, View):
            return opened.window(start, VIEWER_WINDOW_ROWS).total
        return opened.window(start, VIEWER_WINDOW_ROWS, WHOLE_FILE).total

    total = window(0)
    at_open = engine_now()
    chosen = random.Random(DRAG_SEED)
    starts = [chosen.randrange(total - VIEWER_WINDOW_ROWS) for _ in range(windows)]
    began = time.perf_counter()
    for start in starts:
        window(start)
    seconds = time.perf_counter() - began
    return started, at_open, engine_now(), footprint_peak(), seconds


def wide(rows: int, columns: int) -> pl.DataFrame:
    """A file of text only, every cell its own value, built from a row index in polars."""
    index = pl.int_range(rows, dtype=pl.Int64)
    return pl.select(_wide_text(index, at).alias(f"c{at}") for at in range(columns))


REPEATED = 10_000
"""How many values each column of ``repeated`` holds, over and over."""


def repeated(rows: int, columns: int) -> pl.DataFrame:
    """A file of text only, each column ``REPEATED`` short values over and over.

    The shape of the columns of `biga.parquet` that showed the memory a drag
    frees (ADR-0087): parquet stores such a column as a dictionary, and each
    [[block]] read decodes it. Measured (2026-10-23, dev machine, polars
    1.44.2), 1,000 windows over 900,000 rows: 48 columns of this shape kept
    0.58 GB with polars' allocator default and 0.17 GB with the engine's,
    where 54 columns of ``wide``'s text kept 0.29 GB against 0.21 GB.
    """
    index = pl.int_range(rows, dtype=pl.Int64)
    return pl.select(
        ((index + at) % REPEATED).cast(pl.String).alias(f"c{at}") for at in range(columns)
    )


def _wide_text(index: pl.Expr, at: int) -> pl.Expr:
    return pl.format(f"row {{}} column {at}", index)


def wide_side(rows: int) -> pl.DataFrame:
    """One side of the wide pair: the viewer's file, with a key and some numbers and dates.

    The first column is the key, ``KEY``. One column in nine is a number and one
    in nine a date, and the others are the viewer's text: so the comparison
    reads each kind of value. The kinds read differently, so a file of text
    only would not measure them (the further notes of
    `.scratch/comparison-memory/spec.md`).
    """
    index = pl.int_range(rows, dtype=pl.Int64)
    return pl.select(_wide_column(index, at) for at in range(VIEWER_COLUMNS))


def _wide_column(index: pl.Expr, at: int) -> pl.Expr:
    if at == 0:
        return KEY_SHAPE.make(index, at).alias(KEY)
    make = {4: NUMBER.make, 8: DATE.make}.get(at % 9, _wide_text)
    return make(index, at).alias(f"c{at}")


def wide_pair(run: Run) -> tuple[Path, Path]:
    """The wide pair as parquet, written once and kept, as ``fixture`` keeps the budget pair.

    The right side is a copy of the left, as the `biga.parquet` the user
    compared was: every row pairs, and every verdict is "the same".
    """
    directory = _directory()
    named = f"{VIEWER_ROWS}x{VIEWER_COLUMNS}-{_digest(wide_side(SAMPLE))}"
    left, right = (directory / f"wide-{side}-{named}.parquet" for side in ("left", "right"))
    if left.exists() and right.exists():
        run.notes.append(f"  wide pair reused from {directory}: {left.name}, {right.name}")
        return left, right

    with phase(run, GENERATING_WIDE_PAIR):
        _child(GENERATE_WIDE_PAIR, VIEWER_ROWS, left, right)
    run.notes.append(
        f"  wide pair written to {directory} — "
        + ", ".join(f"{path.name} {path.stat().st_size / 2**20:,.0f} MB" for path in (left, right))
    )
    return left, right


def wide_fixture(run: Run, rows: int = VIEWER_ROWS, suffix: str = ".parquet") -> Path:
    """The viewer's file as parquet, csv or workbook, written once and kept, as ``fixture``
    keeps the pair: a workbook of this size takes about 15 s to write
    (``xlsx_fixtures.write_frame``)."""
    directory = _directory()
    digest = _digest(wide(SAMPLE, VIEWER_COLUMNS))
    path = directory / f"wide-{rows}x{VIEWER_COLUMNS}-{digest}{suffix}"
    if path.exists():
        run.notes.append(f"  viewer fixture reused from {directory}: {path.name}")
        return path

    with phase(run, GENERATING_WIDE):
        _child(GENERATE_WIDE, rows, VIEWER_COLUMNS, path)
    run.notes.append(
        f"  viewer fixture written to {directory} — "
        f"{path.name} {path.stat().st_size / 2**20:,.0f} MB"
    )
    return path


@dataclass(frozen=True)
class TextCost:
    """What ADR-0017's ruling costs: one side's workbook read each way.

    The workbook read alone, not the engine's whole read — the parquet the
    reader writes is paid either way, and putting it in both figures would
    dilute the one difference being measured.

    The ruling is not up for renegotiation on this number. A reader that samples
    a thousand rows and nulls what does not fit destroys real values silently,
    and no read time buys that back. What the number decides is how much of the
    budget the read is allowed to be, which is issue 18's problem.
    """

    text_seconds: float
    native_seconds: float

    @property
    def ratio(self) -> float:
        return self.text_seconds / self.native_seconds

    def __str__(self) -> str:
        return (
            f"reading every column as text (ADR-0017) costs "
            f"{self.text_seconds:.1f}s a side against {self.native_seconds:.1f}s "
            f"with native dtypes — {self.ratio:.2f}x"
        )


READS = 2
"""Timed reads each way. Two is what noise rejection costs and what it buys."""

_TEXT_OPTIONS: dict[str, object] = {"dtypes": "string"}
"""What ``reader.py`` passes calamine, so this measures the reader's own ruling."""


def text_cost(path: Path, run: Run) -> TextCost:
    """Read one side both ways, and say what reading it all as text costs.

    ADR-0017 closes with this as an open measurement, and it is taken here
    rather than in its own harness because the workbook it needs is the budget's
    own and costs minutes to write.

    The two reads are interleaved and the fastest of each kept, as ``scaling.py``
    does: run in a fixed order, one of them would always be the one paying for a
    cold page cache and a heap that has just held the comparison, and the
    difference being measured is about a second wide.
    """
    fastest = {AS_TEXT: float("inf"), NATIVELY: float("inf")}
    height = 0
    for _ in range(READS):
        for label, options in ((AS_TEXT, _TEXT_OPTIONS), (NATIVELY, {})):
            started = time.perf_counter()
            frame = pl.read_excel(path, engine="calamine", read_options=options)
            elapsed = time.perf_counter() - started
            height = frame.height
            del frame
            fastest[label] = min(fastest[label], elapsed)
    for label in (AS_TEXT, NATIVELY):
        record(run, label, fastest[label])
    cost = TextCost(text_seconds=fastest[AS_TEXT], native_seconds=fastest[NATIVELY])
    run.notes.append(f"  {cost} ({height:,} rows a side)")
    return cost


def fixture(rows: int, columns: int, run: Run) -> tuple[Path, Path]:
    """Both sides of the pair as `.xlsx`, written once and kept.

    The two workbooks are twelve and a half million cells each and cost more to
    write than the whole measurement costs to make, so they are cached under a
    directory that outlives the run — ``CAPTAIN_GRID_BUDGET_DIR``, or one in the
    system temp. A cached pair is not re-timed: a phase reporting a second of
    file stats as a write would be a lie about the fixture.

    The writing happens in a child process, and that is not tidiness. Peak
    memory is a fact about a process and never falls, so a run that built twelve
    and a half million cells before opening anything would report the
    generator's bytes as the comparison's for the rest of its life. The child
    exits and takes its high-water mark with it.
    """
    directory = _directory()
    left, right = paths(rows, columns, directory)
    if left.exists() and right.exists():
        run.notes.append(f"  fixture reused from {directory}")
        return left, right

    with phase(run, GENERATING):
        _child(GENERATE, rows, columns, directory)
    run.notes.append(
        f"  fixture written to {directory} — "
        + ", ".join(f"{path.name} {path.stat().st_size / 2**20:,.0f} MB" for path in (left, right))
    )
    return left, right


def paths(rows: int, columns: int, directory: Path) -> tuple[Path, Path]:
    """Where a pair of this shape, made by this generator, lives."""
    named = f"{rows}x{columns}-{recipe(columns)}"
    left, right = (directory / f"{side}-{named}.xlsx" for side in ("left", "right"))
    return left, right


SAMPLE = 100
"""Rows of the pair the recipe digest is taken over."""


def recipe(columns: int) -> str:
    """A digest of what this generator produces, for the cached pair's name.

    The shape is not enough of a key. Change what a column holds or how a cell is
    edited, re-run, and a pair named only by its row and column counts is the old
    pair being measured under the new generator's name — the silent failure
    ``cache.py`` takes the same trouble to avoid. Taken over a hundred rows of
    both sides, so it costs milliseconds and still moves for any change to a
    value, a dtype, an edit or a rate.
    """
    sample = _side(SAMPLE, columns)
    return _digest(sample, _edited(sample))


def _digest(*frames: pl.DataFrame) -> str:
    """A short digest of what ``frames`` hold, for a cached file's name."""
    held = "".join(frame.write_csv() for frame in frames)
    return hashlib.blake2b(held.encode("utf-8"), digest_size=4).hexdigest()


def generate(rows: int, columns: int, directory: Path) -> None:
    """Write the pair, each workbook landing under a temp name and being moved into place.

    A half-written workbook that the next run finds and trusts is the one failure
    a cache keyed by name cannot see, and an interrupted generation is how it
    happens — this one was interrupted the first time it ran. Same answer as
    ``cache.py`` gives for the same reason.
    """
    left, right = paths(rows, columns, directory)
    side = _side(rows, columns)
    _write(lambda pending: side.write_excel(pending, autofit=False), left)
    _write(lambda pending: _edited(side).write_excel(pending, autofit=False), right)


def _write(write: Callable[[Path], object], destination: Path) -> None:
    pending = destination.with_suffix(f".{os.getpid()}.pending")
    try:
        write(pending)
        os.replace(pending, destination)
    finally:
        pending.unlink(missing_ok=True)


def _directory() -> Path:
    """Where the fixtures are kept: ``CAPTAIN_GRID_BUDGET_DIR``, or one in the system temp."""
    directory = Path(
        os.environ.get("CAPTAIN_GRID_BUDGET_DIR", Path(gettempdir()) / "captain-grid-budget")
    )
    directory.mkdir(parents=True, exist_ok=True)
    return directory


@dataclass(frozen=True)
class Shape:
    """One kind of column: how its cells are made, and how one of them is changed.

    Both halves in one place, because a column shape that could be generated and
    not edited is a column the right file would never differ in, and the two
    were written as separate dispatches once — which is exactly how that happens.
    """

    make: Callable[[pl.Expr, int], pl.Expr]
    """The column's values, from the row index and the column's position."""
    bump: Callable[[pl.Expr], pl.Expr] | None
    """The same cell, changed — or nothing, for a column that is never edited.

    A changed cell has to differ under ADR-0006's inferred type, so the change is
    per shape: a number gains one, a date gains a day, text gains a mark.
    """


_REGIONS = ("EMEA", "AMER", "APAC", "LATAM")
_STATUSES = ("open", "shipped", "cancelled", "backordered")


def _from(values: tuple[str, ...], index: pl.Expr) -> pl.Expr:
    """One of ``values``, picked by row, as a when/then chain rather than a gather.

    A gather against a literal series would be shorter and is not worth the
    dependency on how polars broadcasts one: the list is four long.
    """
    choice = index % len(values)
    picked = pl.lit(values[-1])
    for at, value in reversed(list(enumerate(values[:-1]))):
        picked = pl.when(choice == at).then(pl.lit(value)).otherwise(picked)
    return picked


def _text(index: pl.Expr, at: int) -> pl.Expr:
    """A text column: a region, a status or a customer, by row.

    Three cardinalities in one column, because four repeated values and ten
    thousand distinct ones are different work for a string reader and the fixture
    should hold both.
    """
    which = (index + at) % 3
    return (
        pl.when(which == 0)
        .then(_from(_REGIONS, index))
        .when(which == 1)
        .then(_from(_STATUSES, index))
        .otherwise(pl.format("cust-{}", (index + at) % 9973))
    )


def _long_text(index: pl.Expr, at: int) -> pl.Expr:
    """A free-text column: a sentence repeated a row-dependent number of times.

    From one line to a few hundred characters, and one row in ten thousand runs
    to thousands, so the longest values have text to rank and a value past
    ``longest.CUT`` to cut. Mostly distinct, which is the expensive case for
    finding a column's distinct values.
    """
    sentence = pl.format("order {} needs a signature on delivery. ", index + at)
    times = pl.when(index % 10_000 == 0).then(80).otherwise(index % 9 + 1)
    return sentence.repeat_by(times).list.join("")


KEY_SHAPE = Shape(
    make=lambda index, at: pl.format("A-{}", index.cast(pl.String).str.zfill(7)),
    # Never edited: a changed key is an orphan on both sides, which the delete
    # and insert rates are already asking for.
    bump=None,
)
TEXT = Shape(make=_text, bump=lambda cell: cell + pl.lit("!"))
DATE = Shape(
    make=lambda index, at: pl.date(2024, 1, 1) + pl.duration(days=(index + at) % 900),
    bump=lambda cell: cell + pl.duration(days=1),
)
INTEGER = Shape(make=lambda index, at: (index * 7 + at) % 500, bump=lambda cell: cell + 1)
NUMBER = Shape(
    make=lambda index, at: (((index * 13 + at) % 100_000) / 100).round(2),
    bump=lambda cell: cell + 1,
)
BOOLEAN = Shape(make=lambda index, at: (index + at) % 10 < 3, bump=lambda cell: ~cell)

SHAPES: tuple[tuple[str, Shape], ...] = (
    (KEY, KEY_SHAPE),
    ("customer", TEXT),
    ("region", TEXT),
    ("status", TEXT),
    ("ordered_at", DATE),
    ("shipped_at", DATE),
    ("quantity", INTEGER),
    ("unit_price", NUMBER),
    ("total", NUMBER),
    ("discount", NUMBER),
    ("expedited", BOOLEAN),
    ("notes", TEXT),
    ("description", Shape(make=_long_text, bump=lambda cell: cell + pl.lit("!"))),
)
"""An order book, so the comparison does the work it will do in the field.

With a ``description`` of free text, because the longest values (ADR-0029) are
measured on the budget pair and a pair of short words would put nothing under
that clock.

Twenty-five columns of one dtype would measure string equality twenty-five times
over. ADR-0006 infers a type per value, and a fixture of dates, numbers, booleans
and text is what puts that chain — and ADR-0017's ruling about reading it all as
text — under the clock. Cycled with a suffix where the width asks for more
columns than there are shapes.
"""


def _named(at: int) -> tuple[str, Shape]:
    """The name and shape of the column at position ``at``."""
    name, shape = SHAPES[at % len(SHAPES)]
    repeat = at // len(SHAPES)
    return (name if repeat == 0 else f"{name}_{repeat}"), shape


def _side(rows: int, columns: int) -> pl.DataFrame:
    """One file: ``rows`` rows of ``columns`` columns, in their own dtypes.

    Native dtypes on the way out, deliberately. A workbook of strings would make
    ``text_cost`` measure nothing, because the reader it asks about is the one
    that has types to destroy.
    """
    index = pl.int_range(rows, dtype=pl.Int64)
    return pl.select(_column(index, at) for at in range(columns))


def _column(index: pl.Expr, at: int) -> pl.Expr:
    name, shape = _named(at)
    return shape.make(index, at).alias(name)


_AT = "_at"
"""Where a row sits in the right file, doubled so an inserted row can land between two."""


def _edited(left: pl.DataFrame) -> pl.DataFrame:
    """The left file with a realistic edit mix: cells changed, rows added, rows dropped.

    Every rate is taken against the row's position in the *left* file, kept in
    ``_at`` before anything is dropped, so which rows are edited does not depend
    on which were deleted.

    Nothing is reordered. Under a key join a reorder is not a difference at all,
    so it would measure nothing new and would hide the cost of the edits inside
    the sort.
    """
    index = pl.int_range(pl.len(), dtype=pl.Int64)
    placed = left.lazy().with_columns((index * 2).alias(_AT))
    original = pl.col(_AT) // 2
    kept = placed.filter(original % DELETE_RATE != 0).with_columns(
        _bumped(at, original) for at in range(left.width)
    )
    # An inserted row lands after the row it follows rather than at the end, so
    # the right file reads like an edited file and not like an appended one.
    inserted = placed.filter(original % INSERT_RATE == 0).with_columns(
        pl.format("B-{}", original.cast(pl.String).str.zfill(7)).alias(KEY),
        (pl.col(_AT) + 1).alias(_AT),
    )
    return pl.concat([kept, inserted]).sort(_AT).drop(_AT).collect()


def _bumped(at: int, original: pl.Expr) -> pl.Expr:
    """The column at ``at``, changed on one row in ``EDIT_RATE`` of them."""
    name, shape = _named(at)
    cell = pl.col(name)
    if shape.bump is None:
        return cell
    return pl.when(original % EDIT_RATE == 0).then(shape.bump(cell)).otherwise(cell).alias(name)


def main(argv: list[str]) -> None:
    """Measure and print; or, as a child, write a fixture or scroll the viewer's file.

    ``--generate``, ``--generate-wide`` and ``--generate-wide-pair`` are what
    ``fixture``, ``wide_fixture`` and ``wide_pair`` re-enter this file for, and
    say nothing. ``--compare-wide`` is what ``compared`` re-enters it for, and
    prints the read's seconds, the comparison's seconds, the peak and the
    memory after the comparison. ``--scroll`` is
    what ``scrolled`` re-enters it for, and prints the seconds, the peak and the
    memory after the windows. ``--open`` is what ``opening`` and
    ``workbook_opened`` re-enter it for, and prints one JSON object: the
    ``seconds``, the ``peak`` footprint, the footprint ``held`` after the open,
    and the peak RSS of the ``child`` that converted a workbook. ``--drag`` is what ``dragged``
    re-enters it for, and prints the footprint before the open, after it, after
    the drag, the peak, and the drag's seconds.

    Running the file directly takes the measurement without pytest in the way, which is what
    a harness wants to be during the hardening issue 18 asks for; ``make budget``
    is the form that asserts.
    """
    if argv[:1] == [GENERATE]:
        rows, columns, directory = int(argv[1]), int(argv[2]), Path(argv[3])
        generate(rows, columns, directory)
        return
    if argv[:1] == [GENERATE_WIDE]:
        rows, columns, path = int(argv[1]), int(argv[2]), Path(argv[3])
        frame = wide(rows, columns)
        writers = {
            ".csv": frame.write_csv,
            ".xlsx": lambda pending: xlsx_fixtures.write_frame(pending, frame),
        }
        _write(writers.get(path.suffix, frame.write_parquet), path)
        return
    if argv[:1] == [GENERATE_WIDE_PAIR]:
        rows, left, right = int(argv[1]), Path(argv[2]), Path(argv[3])
        side = wide_side(rows)
        _write(side.write_parquet, left)
        _write(lambda pending: shutil.copyfile(left, pending), right)
        return
    if argv:
        # A child that measures turns sampling on, as the host does for the tab in
        # front. ``measure`` turns it on for itself.
        turn_sampling_on()
    if argv[:1] == [COMPARE_WIDE]:
        left, right, key = Path(argv[1]), Path(argv[2]), argv[3]
        read, seconds, comparison = compare_wide(left, right, key)
        print(read, seconds, resident_peak(), engine_now())
        del comparison
        return
    if argv[:1] == [OPEN]:
        path, kept = Path(argv[1]), Path(argv[2])
        started = time.perf_counter()
        opened = open_view(path, kept)
        seconds = time.perf_counter() - started
        said = {
            "seconds": seconds,
            "peak": footprint_peak(),
            "held": engine_now(),
            "child": children_peak(),
        }
        print(json.dumps(said))
        del opened
        return
    if argv[:1] == [DRAG]:
        windows, left, right, key = int(argv[1]), Path(argv[2]), argv[3], argv[4]
        print(*drag(windows, left, Path(right) if right else None, key))
        return
    if argv[:1] == [SCROLL]:
        path, rows, windows, blocks = Path(argv[1]), int(argv[2]), int(argv[3]), int(argv[4])
        started = time.perf_counter()
        opened = scroll(path, rows, windows, blocks)
        print(time.perf_counter() - started, resident_peak(), engine_now())
        del opened
        return
    print(measure())


if __name__ == "__main__":
    main(sys.argv[1:])
