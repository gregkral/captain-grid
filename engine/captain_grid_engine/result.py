"""A finished comparison, and everything the front end can ask it.

The front end never holds the data (ADR-0011). It asks for the rows it is about
to paint, and it asks *where* the next difference is rather than being handed a
list — which is what lets a difference cursor jump to row 400,000 without
materialising the 399,900 rows in between.

A [[lens]] is the other half of that. The statuses whose rows show, and the
count of context rows around each block, are parameters to a window rather than
a reason to recompute: the alignment is finished and a lens asks a different
question about it, so toggling one is instant at any file size (ADR-0012). A
lens can never move a row.

Which means there are two coordinate spaces, and everything here says which one
it means. A **position** is a place in what a lens shows, where unchanged runs
have collapsed into markers. An **alignment index** is a row's place in the full
alignment, which is retained whatever a lens hides. ``WHOLE_FILE`` is the lens
under which the two coincide, so "answer me in the full alignment" needs no
second parameter: it is that question asked through that lens.

A sort adds a **sorted index** between them: a row's place in the full
alignment as the sort orders it, which is its position under the whole-file lens
with the same sort. Unsorted, it is the alignment index. The differences
lens collapses runs of the sorted order, so a marker's rows are consecutive in
sorted indices and not in alignment indices, and that is what expanding one asks
for.

Nothing here iterates a number of times that grows with the row count. The plan
a lens implies is a handful of vectorised passes, built once per lens and held;
a window is a slice of it, gathered and serialised columnar in Rust. The Python
that runs is bounded by the column count.

``compare.py`` builds these; nothing here knows how one is reached.
"""

import threading
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from functools import cached_property

import polars as pl

from captain_grid_engine import values
from captain_grid_engine.column_stats import (
    VALUE,
    ColumnStats,
    Spread,
    column_stats,
    gathered,
    shares,
    spread,
    widened,
)
from captain_grid_engine.column_types import day, held_as
from captain_grid_engine.columns import (
    LEFT,
    RIGHT,
    SIDE_WORDS,
    AlignedColumn,
    opposite,
    paired,
)
from captain_grid_engine.copying import Span, chosen, tab_separated
from captain_grid_engine.drawing import drawn, grouped, shown
from captain_grid_engine.figures import Figures, counted
from captain_grid_engine.filtering import (
    Condition,
    Node,
    Passing,
    columns_holding,
    kept,
    leniently,
    lit,
    passing,
    terms,
)
from captain_grid_engine.profile import Profile
from captain_grid_engine.reader import HeldSlice, Redrawn, Table, decoding, read_typed
from captain_grid_engine.said import Said
from captain_grid_engine.saving import DIFFERENCE_HEAD, Marks, Saving, saving, written_names
from captain_grid_engine.stops import NEXT, NO_STOPS, POSITION, PREVIOUS, Cell, Stop, Stops

UNCHANGED, CHANGED, ADDED, REMOVED = "unchanged", "changed", "added", "removed"
"""What became of one aligned row."""

STATUSES = (CHANGED, ADDED, REMOVED, UNCHANGED)
"""Every status a row can have, in the order the bar and a run's label name them."""

LEFT_INDEX = "left_index"
RIGHT_INDEX = "right_index"
STATUS = "status"
CHANGED_COLUMNS = "changed_columns"
MINOR_COLUMNS = "minor_columns"
LEFT_MATCHED = "left_matched"
RIGHT_MATCHED = "right_matched"

ALIGNMENT_INDEX = "alignment_index"
SORTED_INDEX = "sorted_index"


def held[Key, Value](
    cache: dict[Key, Value], key: Key, lock: threading.Lock, limit: int, work: Callable[[], Value]
) -> Value:
    """What ``cache`` holds for ``key``, or ``work``'s answer, put in it.

    The cache keeps the ``limit`` latest used, oldest use first. The work is
    done outside ``lock``: a filter's run is on one of the engine's workers,
    and the windows of the lens on screen are answered beside it.
    """
    with lock:
        found = cache.pop(key, None)
        if found is not None:
            cache[key] = found
            return found
    found = work()
    with lock:
        cache[key] = found
        while len(cache) > limit:
            del cache[next(iter(cache))]
    return found


def row_index(side: str) -> str:
    """What that side's row index column is called."""
    return LEFT_INDEX if side == LEFT else RIGHT_INDEX


COLLAPSED_ROWS = "collapsed_rows"
COLLAPSED_STATUSES = "collapsed_statuses"
"""A marker's rows counted by status: a count for each status it holds, and null for the rest."""
_STOP = "stop"
"""This row is a cursor stop: one a pressed count counts, or a shown row that differs."""
_KEPT = "kept"
"""This row shows: its status is on, a pressed count counts it, or it is a context row."""
_PASSES = "passes"
"""This row is one the lens's [[filter]] lets through: its left row passes, or its right does."""
_RUN = "run"
"""Which run of kept or hidden rows a row is in, while the hidden runs are counted."""

LEFT_CELL, RIGHT_CELL = "l:", "r:"
"""How a window names one side's cells. A column key is unique, so a prefix is enough."""

ASCENDING, DESCENDING = "ascending", "descending"
"""Which way one column of a sort runs."""

MINOR = "minor"
"""The [[unimportant difference]] tier of a column's count; ``CHANGED`` is the real one."""

_HELD_PLANS = 2
"""How many lenses' plans to keep: the one in use, and the one a toggle came from.

A plan is sized by the row count (ADR-0010), so this is a cache rather than a
record: a user dragging a context-row slider would otherwise mint one per value
and free none.
"""

_KEY = "key"
"""What a column-key tally names its keys, while it is being counted."""

_BUCKET = "bucket"
"""Which band of the [[difference map]] a row falls in, while it is being counted."""

_FIRST = "first"
"""The first differing row of a band of the [[difference map]], and the name it goes out under."""

_LAST = "last"
"""The last differing row of a band of the [[difference map]], and the name it goes out under."""

DIFFERING = (CHANGED, ADDED, REMOVED)
"""The verdicts that differ: every status but unchanged."""

_COUNTED = DIFFERING
"""The verdicts the [[difference map]] counts in each band."""

_MAPPED = (*_COUNTED, _FIRST, _LAST)
"""What the [[difference map]] says of each band: its counts, then where its differences lie."""

_NO_COLUMNS = pl.lit([], pl.List(pl.String))
"""What a collapsed-run marker names instead of changed or minor columns."""

_BY_STATUS = pl.Struct({status: pl.Int64 for status in STATUSES})
"""A marker's rows counted by status, as ``collapsed_statuses`` carries them."""

_NO_RUN = pl.lit(None, _BY_STATUS).alias(COLLAPSED_STATUSES)
"""What a real row carries in place of a marker's counts."""

_PAIRED = pl.col(STATUS).is_in([UNCHANGED, CHANGED])
"""A row present on both sides: what a column's count counts, and so what its filter keeps."""

_ROW = "row"
"""A side's row number, while the rows a [[filter]] lets through on it are found."""

_CELL = "cell"
"""What one sort column's text is called while it is read, by its place in the sort."""

_CHANGE, _FILE, _COLUMNS = DIFFERENCE_HEAD
"""The [[difference file]]'s own columns, first in it: a line's status, its file, what differs."""

_UNIMPORTANT = "_unimportant"
"""The Excel [[difference file]]'s hidden last column: what differs in an unimportant way."""

_LINE = "line"
"""Which shown row a line of the [[difference file]] is of, while the lines are put in order."""

_SIDE = "side"
"""Which file a line of the [[difference file]] is from, the left first, while they are ordered."""

_DATA = "="
"""What a file's column is called under, by its key, while the [[difference file]] is made.

A key may be ``_change`` or ``line``. No column the difference file adds starts with
this, so the two cannot meet before the columns get their written names.
"""


@dataclass(frozen=True)
class SideColumn:
    """One file's column of a column slot: its place in the file, and its type there."""

    at: int
    dtype: pl.DataType


@dataclass(frozen=True)
class Sorted:
    """One column of a sort: which column, by key, and which way."""

    column: str
    """The column's key, which is what a window's cells are named by."""
    direction: str = ASCENDING

    def __post_init__(self) -> None:
        if self.direction not in (ASCENDING, DESCENDING):
            raise ValueError(
                f"a sort's direction is {ASCENDING!r} or {DESCENDING!r}, not {self.direction!r}"
            )

    @property
    def descending(self) -> bool:
        return self.direction == DESCENDING


@dataclass(frozen=True)
class Filtered:
    """One column's count, pressed: the rows it counts.

    A column header carries two counts (ADR-0004), and each is its own filter,
    because a real difference and an unimportant one are different facts about
    a column. The [[summary]]'s counts by status are not a filter: they are the
    [[status switch]]es, which a lens carries as its ``statuses``.
    """

    column: str
    """The column's key, as ``column_differences`` names it."""
    kind: str
    """``changed`` or ``minor``."""

    def __post_init__(self) -> None:
        if self.kind not in (CHANGED, MINOR):
            raise ValueError(f"a filter's tier is one of {(CHANGED, MINOR)!r}, not {self.kind!r}")


@dataclass(frozen=True)
class Lens:
    """What the user is shown about a finished comparison, never which rows paired.

    The ignore-unimportant toggle is a lens too, and the pins and the hidden
    [[quiet column]]s are lenses the view applies by itself; these are the ones
    the engine has to, because only it holds every row.
    """

    statuses: frozenset[str] = frozenset(DIFFERING)
    """The statuses whose rows show, one for each [[status switch]] that is on.

    By default these are the differences. The rows of every other status
    collapse into runs, each marker counting its rows by status, and with none
    on the whole file is one run. The cursor stops at the rows shown whose
    status is not unchanged and is among ``stops``. While a column count is
    pressed, the rows present on both sides that show are the rows it counts,
    whatever this holds, and only the added and removed statuses here still
    have an effect.
    """
    stops: frozenset[str] = frozenset(DIFFERING)
    """The [[kind]]s the [[difference cursor]] stops at; all three by default.

    Separate from ``statuses``, because on the *All* tab every status shows but
    the cursor goes through the ticked kinds only (ADR-0108). A row is a stop
    when its status is in both sets. A pressed column count and a [[filter]]
    put this aside, as they do ``statuses``. Part of the lens's identity, so
    two lenses that differ only here do not share a plan.
    """
    context: int = 0
    """Unchanged rows kept either side of each block of differences; none by default.

    An unchanged row is what a [[collapsed run]] is for, and one left standing
    beside a difference reads as a row the collapsing missed (ADR-0012). The run
    that follows a difference is right under it and opens in place, so a user
    who wants the rows around a change is one press from them. Still a
    parameter of the window, which the command line's ``--context`` can ask
    for, because a printout has no runs to open.
    """
    sort: tuple[Sorted, ...] = ()
    """The columns the rows are ordered by, first priority first; none is the alignment's order.

    Stable over the alignment, so ties keep the unsorted order, and a row sorts
    on its left value unless it has none — so right-only rows interleave rather
    than gathering at the end (ADR-0019). The statuses filter the sorted
    order, and the [[difference map]] ignores it.
    """
    filter: tuple[Filtered, ...] = ()
    """The column counts pressed in the headers; none is the rows of ``statuses``.

    With any, a row present on both sides is shown when *any* of them counts
    it, changed or unchanged, and the unchanged status adds no other. A column's
    count is over the rows present on both sides, so an [[orphan row]] is in
    none of them and shows when its status is on, as it does without one.
    Every row shown is a stop for the cursor. The rest collapse as unchanged
    rows do, with no context rows around them even where some are
    asked for, so what shows is what the count counted. The [[difference map]]
    ignores it, as it does the sort.
    """
    filter_tree: Node | None = None
    """The [[filter]] the [[filter bar]] was parsed into; none for every row (ADR-0062).

    Asked of each file's rows whole, and a row is let through where its left
    row passes or its right row does. While there is one, the rows it lets
    through are every row shown, changed or not, and the rest are absent rather
    than collapsed: ``statuses`` and ``context`` stand aside, kept for when
    it is gone. A pressed column
    count still narrows to the rows it counts among them, and the sort orders
    them. The [[summary]] and the [[difference map]]
    ignore it.
    """

    def __post_init__(self) -> None:
        unknown = self.statuses - set(STATUSES)
        if unknown:
            raise ValueError(f"a lens's statuses are among {STATUSES!r}, not {sorted(unknown)!r}")
        unknown = self.stops - set(DIFFERING)
        if unknown:
            raise ValueError(f"a lens's stops are among {DIFFERING!r}, not {sorted(unknown)!r}")


DIFFERENCES = Lens()
"""What a comparison opens on: the differing rows, every unchanged run collapsed (ADR-0012)."""

WHOLE_FILE = Lens(statuses=frozenset(STATUSES))
"""Every row, collapsing nothing — and so the full alignment's own coordinates."""


@dataclass(frozen=True)
class LeftOut:
    """The conditions of a [[filter]] each file could not be asked, so failed there (ADR-0062).

    A condition on a column a file lacks, or whose value does not read at its
    [[column type]] there. What the [[filter bar]] says after a run, so the user
    knows that part of the answer is about one file.
    """

    left: tuple[Condition, ...]
    right: tuple[Condition, ...]


@dataclass(frozen=True)
class ColumnDifferences:
    """How many rows differ in one column, split by whether the difference counts.

    Both numbers are over the rows present on both sides only. An [[orphan row]]
    has no counterpart and so trivially differs in every column, and counting
    that would make every column look busy in any comparison that added a row —
    which is most of them. It is also the rule that decides a [[quiet column]]
    (ADR-0023).
    """

    changed: int
    """Rows whose difference in this column is a real one."""
    minor: int
    """Rows whose difference here is an [[unimportant difference]].

    Counted rather than dropped, because a difference being ignored is still one
    the user chose not to look at and is entitled to see the size of (ADR-0004).
    """


@dataclass(frozen=True)
class DifferenceMap:
    """Where the differences are, over the full alignment, in bands (ADR-0025).

    The [[difference cursor]] answers *take me to the next one* and this answers
    *where are they* — whether forty differences are one block at row four
    hundred thousand or scattered through the file, which is the first thing a
    user wants and the last thing a sequential walk tells them.

    Three lists of the same length, one per verdict, because a band that said
    only *something happened here* would not distinguish a block of edits from a
    block of inserts. Unchanged rows are not counted: a band is what is drawn on
    the rail, and the rail's own length already says where the unchanged rows are.

    Always over the full alignment, whatever [[lens]] is in force, which is why
    nothing here takes one: a map of the filtered view would report that the
    differences are everywhere. So the bands are alignment indices, and a click
    on one resolves through ``locate`` into whatever the user is looking at.
    """

    buckets: int
    """How many bands there are — the number the caller asked for, exactly."""
    rows: int
    """How many rows the full alignment has, which is what the bands divide."""
    changed: list[int]
    added: list[int]
    removed: list[int]
    first: list[int | None]
    """Each band's first differing row, as an alignment index: where a click on it goes.

    A band is thousands of rows of a large file, and its differences can be a
    handful of them anywhere inside it, so the band's own first row is not where
    they are. ``None`` for a band with nothing in it.
    """
    last: list[int | None]
    """Each band's last differing row, so that it can say which rows it is about."""


@dataclass(frozen=True)
class Summary:
    """The size of what the user is looking at, in numbers they can check it by.

    Reported whatever a lens hides, because a view that drops rows without
    saying how many is one nobody can check (ADR-0012).
    """

    unchanged: int
    changed: int
    added: int
    removed: int
    added_columns: int
    """Columns the right file has and the left does not."""
    removed_columns: int
    column_differences: dict[str, ColumnDifferences]
    """How many rows differ in each column, keyed by column key (ADR-0025).

    A column with nothing to report is absent rather than present at zero: the
    mark in a column header is only worth having if its absence means something,
    and the wire says the same thing the header does.
    """
    unreadable_columns: int = 0
    """Columns both files have that one could not read, so were not compared (ADR-0042).

    Each column's layout entry says why; this is the count the bar says once,
    as it says the columns only one file has. A one-sided column is counted
    there already, and was never going to be compared, so it is not counted here.
    """

    @property
    def rows(self) -> int:
        """Every aligned row, hidden or shown."""
        return self.unchanged + self.changed + self.added + self.removed


@dataclass(frozen=True)
class Window:
    """A screenful of aligned rows, every cell already the string to display."""

    start: int
    """Where in the lens's coordinates this window begins."""
    total: int
    """How many entries that lens has in all — the scroll extent."""
    lens: Lens
    frame: pl.DataFrame
    """One row per entry.

    ``position``, ``alignment_index``, ``sorted_index``, ``collapsed_rows``,
    ``collapsed_statuses``, ``left_index``, ``right_index``, ``status``, ``changed_columns``,
    ``minor_columns``, then ``l:``- and ``r:``-prefixed display strings, one
    pair per aligned column, and while a [[filter]] is in force
    ``left_matched`` and ``right_matched``: whether the filter lets that side's
    row through.

    ``left_index`` and ``right_index`` are the row's place in each file, which
    each pane numbers it by: null on the side an [[orphan row]] is missing
    from, and on a marker.

    An entry with ``collapsed_rows`` set is a marker standing for that many
    rows rather than a row of its own: ``collapsed_statuses`` counts them by
    status, a count for each status it holds and null for the rest. It has no
    status, no place in either file and paints no cells, and its alignment and
    sorted indices are those of the first row it hides. Its ``sorted_index`` is where expanding it
    in place asks for its window, through the whole-file lens with the same sort.
    """

    def to_json(self) -> str:
        """The window as JSON, serialised columnar in Rust.

        ``to_dicts()`` is banned from this path: it builds a Python dict per row
        and measured 0.57 ms against 0.12 ms at a hundred rows (ADR-0011). The
        extension host relays this string and never parses it.
        """
        return self.frame.write_json()


@dataclass(frozen=True, eq=False)
class Comparison:
    """Two tables, aligned. One row of ``rows`` per row of the full alignment."""

    left: Table
    """Held for the life of the comparison, so a window can quote its cells."""
    right: Table
    """Held for the life of the comparison, so a window can quote its cells."""
    columns: list[AlignedColumn]
    rows: pl.DataFrame
    """``left_index``, ``right_index``, ``status``, ``changed_columns``, ``minor_columns``.

    An index is null where that side has no row. ``changed_columns`` holds the
    keys of the columns that differ significantly; ``minor_columns`` the keys
    that differ only in a way the profile calls unimportant, recorded whether or
    not they are being reported so the count of what is hidden is always
    available (ADR-0006).

    Two indices and a status per row is a few megabytes at the budget size, so
    it is retained rather than recomputed: showing the whole file after a
    filtered view costs nothing (ADR-0012).
    """
    profile: Profile
    adrift: Mapping[str, str] = field(default_factory=dict)
    """The profile's roles this layout could not place, by the key they named.

    A comparison is made under the profile settled against its layout, and these
    are what that settling dropped (``columns.settle_roles``). They are reported
    rather than swallowed for two reasons: whoever remembers the profile writes
    them back, so a key is not lost to a file that grew a second column of the
    same name, and the tab can say *why* there is no key in force instead of
    leaving the fallback to be inferred.
    """
    note: str | None = None
    """Why this pair was aligned less carefully than usual, if it was.

    Set only by the unkeyed path, and only for a pair with too little in common
    for its anchors to settle: the engine degrades explicitly rather than
    refusing or hanging (ADR-0010), and a degradation nobody is told about is
    the same as no degradation at all. ``None`` on every ordinary comparison.
    """
    _orderings: dict[tuple[Sorted, ...], Ordering] = field(
        default_factory=dict, repr=False, compare=False
    )
    """The most recent sorts' orderings, which every lens with that sort shares.

    Held apart from the plans because a toggle of the statuses, or the
    whole-file lens an expanded run reads through, is a new plan over the same
    sort — and the ordering is the one part of a plan that reads cells.
    """
    _plans: dict[Lens, _Plan] = field(default_factory=dict, repr=False, compare=False)
    """The most recent lenses' plans, because a scroll is many windows over one.

    Identity is what equality means here — ``eq=False`` — because two of these
    fields are polars frames, and a generated ``__eq__`` over them answers by
    raising.
    """
    _typed: dict[str, Table] = field(default_factory=dict, repr=False, compare=False)
    """Each side at its [[column type]]s, read when a [[filter]] is first asked of it."""
    _matched: dict[tuple[Node, str], Passing] = field(
        default_factory=dict, repr=False, compare=False
    )
    """The row numbers the latest filters let through on each side, dropped past ``_HELD_PLANS``.

    Held apart from the plans, so that pressing a count or sorting under one
    filter plans its rows again without asking either file again. With them,
    the rows with a lit cell, which the same scan found.
    """
    _spreads: dict[tuple[str, str, Node | None], Spread | None] = field(
        default_factory=dict, repr=False, compare=False
    )
    """The latest columns' spreads on each side, by slot, side and filter (``_spread``)."""
    _gathered: dict[tuple[str, str, Node | None], pl.LazyFrame] = field(
        default_factory=dict, repr=False, compare=False
    )
    """One side's column under a filter, gathered for its spread and held for its stats."""
    _stops: dict[Lens, Stops] = field(default_factory=dict, repr=False, compare=False)
    """The same rows of both sides by their position in the latest lenses, which a step bisects."""
    _holding: threading.Lock = field(default_factory=threading.Lock, repr=False, compare=False)
    """Held while a cache changes: a filter's run is on a worker, beside the windows."""

    def window(self, start: int, count: int, lens: Lens = DIFFERENCES) -> Window:
        """``count`` entries from ``start`` in ``lens``'s coordinates, ready to paint.

        A start past the end is an empty window rather than a failure: a front
        end scrolling into a comparison that a profile change has shortened is
        asking a reasonable question about a shorter answer.
        """
        shown = self._plan(lens)
        start = max(start, 0)
        entries = shown.entries.slice(start, max(count, 0)).with_row_index(POSITION, offset=start)
        real = pl.col(COLLAPSED_ROWS).is_null()
        verdicts = (
            self.rows.select(pl.all().gather(entries.get_column(ALIGNMENT_INDEX)))
            .hstack(entries.select(COLLAPSED_ROWS))
            .with_columns(
                pl.when(real).then(pl.col(name)).alias(name)
                for name in (LEFT_INDEX, RIGHT_INDEX, STATUS)
            )
            .with_columns(
                pl.when(real).then(pl.col(name)).otherwise(_NO_COLUMNS).alias(name)
                for name in (CHANGED_COLUMNS, MINOR_COLUMNS)
            )
        )
        cells = self._cells(verdicts) if entries.height else _no_cells(self.columns)
        frame = (
            entries.select(
                pl.col(POSITION).cast(pl.Int64),
                ALIGNMENT_INDEX,
                SORTED_INDEX,
                COLLAPSED_ROWS,
                COLLAPSED_STATUSES,
            )
            .hstack(
                verdicts.select(LEFT_INDEX, RIGHT_INDEX, STATUS, CHANGED_COLUMNS, MINOR_COLUMNS)
            )
            .hstack(cells)
        )
        if lens.filter_tree is not None:
            frame = frame.with_columns(self._matched_sides(lens.filter_tree, frame))
        return Window(start=start, total=shown.entries.height, lens=lens, frame=frame)

    def seek(self, position: int, direction: str, lens: Lens = DIFFERENCES) -> int | None:
        """The next or previous difference from ``position``, in ``lens``'s coordinates.

        ``None`` at either end, which is the cursor stopping rather than
        wrapping. Bisection over positions the plan already knows, so reaching a
        difference four hundred thousand rows down costs what reaching the next
        one does. ``position`` is exclusive, so seeking forward from ``-1``
        finds the first difference and backward from the row count finds the last.
        """
        marks = self._plan(lens).differences
        if direction == NEXT:
            found = marks.search_sorted(position, side="right")
            return int(marks[found]) if found < marks.len() else None
        if direction == PREVIOUS:
            found = marks.search_sorted(position, side="left")
            return int(marks[found - 1]) if found > 0 else None
        raise ValueError(f"a direction is {NEXT!r} or {PREVIOUS!r}, not {direction!r}")

    def tally(self, position: int, lens: Lens = DIFFERENCES) -> tuple[int, int]:
        """How many differences sit before ``position``, and how many ``lens`` shows.

        What lets the [[difference cursor]] say where it is — *3 of 26* — without
        the front end ever holding the list (ADR-0011): the same bisection
        ``seek`` makes, over the same positions, counted rather than followed.
        ``position`` is exclusive, so a cursor on a difference is one more than
        what comes back.
        """
        marks = self._plan(lens).differences
        return int(marks.search_sorted(position, side="left")), marks.len()

    def locate(self, alignment_index: int, lens: Lens = DIFFERENCES) -> int:
        """Where a row of the full alignment sits in what ``lens`` shows.

        A row the lens hides locates to the marker standing for it, so toggling
        the lens moves the user to where their row went rather than losing their
        place. Under a sort the row is first found in the sorted order, which is
        the order the plan's entries are in.
        """
        entries = self._plan(lens).entries.get_column(SORTED_INDEX)
        ordering = self._ordering(lens.sort)
        at = alignment_index if ordering is None else ordering.rank(alignment_index)
        return max(int(entries.search_sorted(at, side="right")) - 1, 0)

    def prepare(self, lens: Lens) -> LeftOut:
        """Work out what ``lens`` shows now, and hold it for the windows after.

        What a [[filter]]'s run is (ADR-0062): the pass over both files a filter
        costs, asked for on its own so that it can run beside the windows of the
        lens the grid is still showing, and be abandoned. What comes back is
        the conditions each file could not be asked. A condition neither file
        can be asked is a ``ValueError``.
        """
        self._plan(lens)
        if lens.filter_tree is None:
            return LeftOut((), ())
        return self._asked(lens.filter_tree)[1]

    def match(
        self,
        position: int,
        side: str,
        slot: str | None,
        direction: str,
        shown: Sequence[str],
        lens: Lens,
    ) -> tuple[Stop | None, bool]:
        """The next or previous stop from the cell ``slot`` on ``side`` of the entry ``position``.

        And whether one more stop follows it (``stops.step``). ``shown`` are the
        keys of the column slots the grid draws, in screen order, and ``slot``
        none for the edge of the row. Across a row, the left pane's shown cells
        come first, then the right's. A side whose row the filter did not let
        through has no stop, nor does a slot its file lacks. A stop's cell is
        its side and its slot's key. Without a
        filter there is no stop. Inside the 100 ms of ADR-0010 over
        900,000 rows: ``Stops.step`` has the figures.
        """
        if side not in SIDE_WORDS:
            raise ValueError(f"a side is {LEFT!r} or {RIGHT!r}, not {side!r}")
        self._keyed(shown, "step through")
        cells = [Cell(each, key) for each in (LEFT, RIGHT) for key in shown]
        at = None if slot is None else Cell(side, slot)
        return self._lens_stops(lens).step(cells, position, at, direction)

    def _lens_stops(self, lens: Lens) -> Stops:
        """Both sides' rows with a lit cell, by their entry's position in ``lens``.

        What a step bisects. Each side's rows were found with the filter's run,
        in the scan that found its rows (``filtering.passing``). One join of
        each onto the lens's entries, held by the lens. A partner the filter
        did not let through is not among its side's rows, so its cells are not
        lit.
        """
        tree = lens.filter_tree
        if tree is None:
            return NO_STOPS
        return held(
            self._stops,
            lens,
            self._holding,
            _HELD_PLANS,
            lambda: self._lens_stops_worked_out(lens, tree),
        )

    def _lens_stops_worked_out(self, lens: Lens, tree: Node) -> Stops:
        """Both sides' rows with a lit cell, by their entry's position in ``lens``, worked out."""
        asked = self._asked(tree)[0]
        sides = [
            self._passing(tree, side, wanted).lit.rename({_ROW: row_index(side)})
            for side, wanted in zip((LEFT, RIGHT), asked, strict=True)
        ]
        entries = self._plan(lens).entries.with_row_index(POSITION)
        real = entries.filter(pl.col(COLLAPSED_ROWS).is_null())
        positioned = self.rows.select(
            pl.col(LEFT_INDEX, RIGHT_INDEX).gather(real.get_column(ALIGNMENT_INDEX)).cast(pl.Int64)
        ).with_columns(real.get_column(POSITION).cast(pl.Int64))
        for found in sides:
            positioned = positioned.join(
                found, on=found.columns[0], how="left", maintain_order="left"
            )
        lit_cells = [name for found in sides for name in found.columns[1:]]
        if not lit_cells:
            return NO_STOPS
        return Stops(
            positioned.select(POSITION, pl.col(lit_cells).fill_null(False)).filter(
                pl.any_horizontal(lit_cells)
            )
        )

    def holding(self, tree: Node) -> tuple[str, ...]:
        """The column slots, in layout order, where ``tree``'s [[search term]]s match a cell.

        Asked of each side over only the rows the filter lets through there:
        the cells a pane lights. A [[quiet column]] among them is shown while
        the filter is in force, so no row is shown for a reason the user cannot
        see (ADR-0062). One ``any`` per column per side, over the passing rows.
        A condition names its own column, so it is not asked here. Over
        2,000,000 x 4 a side, once each side's rows were matched: 0.04s for a
        term half the rows hold, 0.006s for one 1,000 rows hold (2026-10-07).
        The rows are joined from those the run already matched: asking the
        filter again, ``.filter(wanted)``, took 0.014s for the second term.
        """
        looked_for = terms(tree)
        if not looked_for:
            return ()
        sides = self._asked(tree)[0]
        found: set[str] = set()
        for side, wanted in zip((LEFT, RIGHT), sides, strict=True):
            matched = self._matching(tree, side, wanted)
            table = self._typed_side(side)
            asked = columns_holding(looked_for, table.schema, drawn)
            if matched.is_empty() or not asked:
                continue
            with decoding(table.source):
                held = kept(table.frame, matched).select(asked).collect()
            places = set(held.unpivot().filter(pl.col("value")).get_column("variable"))
            found |= {
                column.key
                for column in self.columns
                if (at := column.index(side)) is not None and str(at) in places
            }
        return tuple(column.key for column in self.columns if column.key in found)

    def stats(self, key: str, side: str, filter: Node | None = None) -> ColumnStats:
        """The [[column stats]] of ``side``'s file in the column slot ``key``.

        This is what one file's side of the Columns page shows. It is that
        file's column, over that file's rows that ``filter`` lets through. The
        filter is asked of the whole file, as a filter run asks it (ADR-0062),
        so the matched rows are the rows that the run holds.

        It is the same pass that a viewer of the file makes, so the two tabs
        give the same stats. Only the histogram can differ. Where the two
        sides' columns ``shares`` a line, each side is binned at the shared
        edges (``widened``). Thus the [[column details]] draw the two at one x
        (ADR-0111).

        There is no lens: the [[status switch]]es choose aligned rows, not a
        file's rows, and do not change what a file holds. A side that does
        not have the column has no stats.
        """
        if side not in SIDE_WORDS:
            raise ValueError(f"a side is {LEFT!r} or {RIGHT!r}, not {side!r}")
        column = next((each for each in self.columns if each.key == key), None)
        if column is None:
            raise ValueError(f"no column {key!r} to count")
        here = self._side_column(column, side)
        if here is None:
            raise ValueError(f"the {SIDE_WORDS[side]} file has no column {key!r}")
        other = opposite(side)
        there = self._side_column(column, other)
        with decoding(self._typed_side(side).source):
            rows = self._side_rows(key, side, here, filter)
            binned_by = self._spread(key, side, here, filter, rows)
            if there is not None and shares(here.dtype, there.dtype):
                binned_by = widened(binned_by, self._spread(key, other, there, filter))
            return column_stats(rows, key, here.dtype, shown, binned_by)

    def _side_column(self, column: AlignedColumn, side: str) -> SideColumn | None:
        """Where ``side``'s file has the slot ``column``, and its type there; nothing if not."""
        at = column.index(side)
        return None if at is None else SideColumn(at, self._typed_side(side).schema.dtypes()[at])

    def _side_rows(
        self, key: str, side: str, column: SideColumn, filter: Node | None, hold: bool = False
    ) -> pl.LazyFrame:
        """``side``'s ``column`` of the slot ``key``, over the rows ``filter`` lets through.

        Under a filter, one semi-join finds the rows, and ``gathered`` collects
        them once for the spread and the pass. A semi-join for each made the
        stats up to 44% slower (the docstring of ``column_stats`` has the
        numbers). ``hold`` keeps them for the side's own stats, which the tab
        asks next, and which take them. Only the latest rows are held.
        """
        asked = (key, side, filter)
        with self._holding:
            held = self._gathered.pop(asked, None)
        if held is not None:
            return held
        rows = self._typed_side(side).frame.select(pl.nth(column.at).alias(VALUE))
        if filter is None:
            return rows
        wanted = paired(self._asked(filter)[0], side)
        rows = gathered(kept(rows, self._matching(filter, side, wanted)), column.dtype)
        if hold:
            with self._holding:
                self._gathered.clear()
                self._gathered[asked] = rows
        return rows

    def _spread(
        self,
        key: str,
        side: str,
        column: SideColumn,
        filter: Node | None,
        rows: pl.LazyFrame | None = None,
    ) -> Spread | None:
        """The ``spread`` of ``side``'s ``column`` in the slot ``key``, held.

        Over the rows ``filter`` lets through: ``rows``, where the caller has
        them. Each side's stats need the two sides' spreads to bin at shared
        edges, and the tab asks the two sides in turn, so the second finds both held.
        """
        asked = (key, side, filter)
        with self._holding:
            if asked in self._spreads:
                return self._spreads[asked]
        with decoding(self._typed_side(side).source):
            if rows is None:
                rows = self._side_rows(key, side, column, filter, hold=True)
            found = spread(rows, column.dtype)
        with self._holding:
            self._spreads[asked] = found
            while len(self._spreads) > 4 * _HELD_PLANS:
                del self._spreads[next(iter(self._spreads))]
        return found

    def copy(
        self,
        lens: Lens,
        spans: Sequence[Span] | None,
        opened: Sequence[tuple[int, int]],
        columns: Sequence[str],
        sides: Sequence[str],
        header: bool,
    ) -> str:
        """The cells a [[grid selection]] holds, as the text a spreadsheet pastes.

        The rows ``lens`` shows and the rows of the runs ``opened`` in place —
        each the first and last sorted index it holds — that are in ``spans``,
        or all of them for none, in the order drawn; by ``columns``, the keys in
        the order drawn, on each of ``sides`` in turn, so both files' cells sit
        side by side, the left's first. ``header`` heads them with each side's
        own names for its columns.
        """
        by_key = self._keyed(columns, "copy")
        if not columns or not sides:
            return ""
        wanted = self._shown(lens, opened, spans)
        places = self.rows.select(LEFT_INDEX, RIGHT_INDEX).select(pl.all().gather(wanted))
        tables = {
            LEFT: (self.left, LEFT_INDEX, LEFT_CELL),
            RIGHT: (self.right, RIGHT_INDEX, RIGHT_CELL),
        }
        sided = []
        for side in sides:
            table, index, prefix = tables[side]
            # A copy gives each number without the groups a window draws (ADR-0056).
            ungrouped = table.redrawn._replace(numbers=())
            held = _cells(
                table.hold(places.get_column(index)), ungrouped, self.columns, side, prefix
            )
            sided.append(held.select(prefix + key for key in columns))
        names = [_named(by_key[key], side) for side in sides for key in columns]
        return tab_separated(
            pl.DataFrame([cells for frame in sided for cells in frame.get_columns()]),
            names if header else None,
        )

    def figures(
        self,
        lens: Lens,
        spans: Sequence[Span] | None,
        opened: Sequence[tuple[int, int]],
        columns: Sequence[str],
        sides: Sequence[str],
    ) -> dict[str, Figures]:
        """The [[selection figures]] of each of ``sides``, of the cells a copy of them takes.

        The rows and the columns are asked as ``copy`` asks them, less the
        header. Each side's are of its own file at its own [[column type]]s: the
        missing side of an [[orphan row]] and a column the file does not have
        add nothing to it.
        """
        by_key = self._keyed(columns, "count")
        wanted = self._shown(lens, opened, spans)
        found: dict[str, Figures] = {}
        for side in sides:
            table, places, had = self._side_cells(side, wanted, columns, by_key)
            found[side] = counted(table, places, {column.key: at for column, at in had})
        return found

    def saving(
        self,
        lens: Lens,
        opened: Sequence[tuple[int, int]],
        columns: Sequence[str],
        side: str,
    ) -> Saving:
        """What [[save as]] writes of one file: the rows its [[pane]] shows, in their order.

        The rows ``lens`` shows and those of the runs ``opened`` in place that
        ``side``'s file has, so an [[orphan row]] of the other file is not a
        blank line. By ``columns``, the keys in the order drawn, those ``side``'s
        file has, each at that file's [[column type]] and under its own name:
        the file alone, no column of the comparison's own.
        """
        if side not in SIDE_WORDS:
            raise ValueError(f"a side is {LEFT!r} or {RIGHT!r}, not {side!r}")
        by_key = self._keyed(columns, "save")
        wanted = self._shown(lens, opened, None)
        table, places, had = self._side_cells(side, wanted, columns, by_key)
        frame = table.frame.select(pl.nth(at).alias(column.key) for column, at in had).select(
            pl.all().gather(places)
        )
        source = table.source
        return saving(
            frame,
            [_named(column, side) for column, _ in had],
            places.len(),
            (source, table.parquet),
            source,
            table.described.sheet,
        )

    def difference(
        self,
        lens: Lens,
        opened: Sequence[tuple[int, int]],
        columns: Sequence[str],
        files: Mapping[str, str],
    ) -> Saving:
        """What [[save as]] writes as the [[difference file]]: both files' shown rows, in pairs.

        The rows ``lens`` shows and those of the runs ``opened`` in place, in
        their order. A pair is two lines, the left file's row over the right
        file's; an [[orphan row]] is one line. ``_change`` (the row's status),
        ``_file`` (the name in ``files`` of the side the line is from) and
        ``_columns`` (the columns written that differ in the pair, unimportant
        ones too, in the order on screen) come first. Then ``columns``, the keys
        in the order drawn, each under the left file's name for it. A column
        whose type is not the same in the two files is its text (``drawing.shown``),
        and a column one file does not have is missing in that file's lines.

        One frame of polars expressions over both sides (ADR-0015): each side's
        lines gathered from its file, then the two stacked and put in order.
        """
        by_key = self._keyed(columns, "save")
        chosen = [by_key[key] for key in columns]
        tables = {side: self._typed_side(side) for side in SIDE_WORDS}
        types = {side: tables[side].frame.collect_schema().dtypes() for side in SIDE_WORDS}

        def dtype(column: AlignedColumn, side: str) -> pl.DataType:
            return types[side][column.position(side)]

        as_text = {
            column.key
            for column in chosen
            if column.paired and dtype(column, LEFT) != dtype(column, RIGHT)
        }
        names = [_CHANGE, _FILE, _COLUMNS, *(column.name for column in chosen)]
        written = written_names(names)
        place = {key: at for at, key in enumerate(columns)}

        def differing(keys: pl.Expr) -> pl.Expr:
            """The written names of ``keys`` among those written, in the order on screen."""
            named = (
                keys.list.eval(
                    pl.element().replace_strict(place, default=None, return_dtype=pl.Int64)
                )
                .list.drop_nulls()
                .list.sort()
                .list.eval(
                    pl.element().replace_strict(
                        dict(enumerate(written[len(DIFFERENCE_HEAD) :])), return_dtype=pl.String
                    )
                )
                .list.join(", ")
            )
            return pl.when(named != "").then(named)

        picked = (
            self.rows.select(STATUS, LEFT_INDEX, RIGHT_INDEX, CHANGED_COLUMNS, MINOR_COLUMNS)
            .select(pl.all().gather(self._shown(lens, opened, None)))
            .with_row_index(_LINE)
            .with_columns(
                differing(pl.concat_list(CHANGED_COLUMNS, MINOR_COLUMNS)).alias(_COLUMNS),
                differing(pl.col(MINOR_COLUMNS)).alias(_UNIMPORTANT),
            )
        )

        def lines(side: str, index: str) -> pl.LazyFrame:
            """The lines of ``side``: its rows among those shown, by the columns written."""
            own = picked.filter(pl.col(index).is_not_null())
            other = opposite(side)

            def cell(column: AlignedColumn) -> pl.Expr:
                """``column`` in ``side``'s lines: its text, or nothing where the file has
                none, or itself."""
                name = _DATA + column.key
                if column.key in as_text:
                    return shown(name, dtype(column, side)).alias(name)
                if column.index(side) is None:
                    return pl.lit(None, dtype(column, other)).alias(name)
                return pl.col(name)

            had = [(column, at) for column in chosen if (at := column.index(side)) is not None]
            cells = (
                tables[side]
                .frame.select(pl.nth(at).alias(_DATA + column.key) for column, at in had)
                .select(pl.all().gather(own.get_column(index)))
            )
            head = own.lazy().select(
                _LINE,
                pl.lit(0 if side == LEFT else 1, pl.Int8).alias(_SIDE),
                pl.col(STATUS).alias(_CHANGE),
                pl.lit(files[side], pl.String).alias(_FILE),
                _COLUMNS,
                _UNIMPORTANT,
            )
            return pl.concat([head, cells], how="horizontal", strict=True).select(
                _LINE,
                _SIDE,
                _CHANGE,
                _FILE,
                _COLUMNS,
                *(cell(column) for column in chosen),
                _UNIMPORTANT,
            )

        marked = (
            pl.concat([lines(LEFT, LEFT_INDEX), lines(RIGHT, RIGHT_INDEX)])
            .sort(_LINE, _SIDE)
            .drop(_LINE, _SIDE)
        )
        counted = picked.select(pl.col(LEFT_INDEX).count() + pl.col(RIGHT_INDEX).count()).item()
        sources = [path for table in tables.values() for path in (table.source, table.parquet)]
        plan = saving(marked.drop(_UNIMPORTANT), names, counted, sources, None)
        hidden = written_names([*written, _UNIMPORTANT])[-1]
        data = written[len(DIFFERENCE_HEAD) :]
        marks = Marks(
            frame=marked.select(
                pl.nth(at).alias(name) for at, name in enumerate([*written, hidden])
            ),
            unmarked=tuple(data[at] for at, column in enumerate(chosen) if column.ignored),
        )
        return replace(
            plan,
            as_text=tuple(data[at] for at, key in enumerate(columns) if key in as_text),
            marks=marks,
        )

    def shown_statuses(self, lens: Lens, opened: Sequence[tuple[int, int]]) -> dict[str, int]:
        """How many rows of each status ``lens`` and the runs ``opened`` in place show.

        What the Save as panel says beside the [[summary]]: the rows a [[status
        switch]] that is off, a pressed count or a [[filter]] keeps out.
        """
        shown = self.rows.get_column(STATUS).gather(self._shown(lens, opened, None))
        # One count per status, not one Python row per row (ADR-0011).
        tally = shown.cast(pl.String).value_counts(name="rows")
        counts = dict(
            zip(tally.get_column(STATUS).to_list(), tally.get_column("rows").to_list(), strict=True)
        )
        return {status: counts.get(status, 0) for status in STATUSES}

    def _side_cells(
        self,
        side: str,
        wanted: pl.Series,
        columns: Sequence[str],
        by_key: dict[str, AlignedColumn],
    ) -> tuple[Table, pl.Series, list[tuple[AlignedColumn, int]]]:
        """``side``'s typed file, its rows among ``wanted``, and the ``columns`` it has.

        The rows are that file's own places, without an [[orphan row]] of the
        other file. Each column comes with its position in that file.
        """
        places = self.rows.get_column(row_index(side)).gather(wanted).drop_nulls()
        had = [(by_key[key], at) for key in columns if (at := by_key[key].index(side)) is not None]
        return self._typed_side(side), places, had

    def _keyed(self, columns: Sequence[str], doing: str) -> dict[str, AlignedColumn]:
        """Each column by its key, once each of ``columns`` is known to be one; ``doing``
        is what the refusal says the columns were asked for."""
        by_key = {column.key: column for column in self.columns}
        unknown = [key for key in columns if key not in by_key]
        if unknown:
            raise ValueError(f"no column {unknown[0]!r} to {doing}")
        return by_key

    def _shown(
        self,
        lens: Lens,
        opened: Sequence[tuple[int, int]],
        spans: Sequence[Span] | None,
    ) -> pl.Series:
        """The alignment indices of the rows ``lens`` shows, and those of the runs ``opened``.

        In the order drawn, among those in ``spans``, or all for none. Each run
        opened is its first and last sorted index.
        """
        shown = [self._plan(lens).entries.filter(pl.col(COLLAPSED_ROWS).is_null())]
        if opened:
            whole = self._plan(Lens(statuses=WHOLE_FILE.statuses, sort=lens.sort)).entries
            shown.append(
                whole.filter(
                    pl.any_horizontal(
                        pl.col(SORTED_INDEX).is_between(first, last) for first, last in opened
                    )
                )
            )
        return (
            pl.concat(shown)
            .filter(chosen(spans, ALIGNMENT_INDEX, SORTED_INDEX))
            .sort(SORTED_INDEX)
            .get_column(ALIGNMENT_INDEX)
        )

    def map(self, buckets: int) -> DifferenceMap:
        """The whole alignment in ``buckets`` bands: what differs, and whereabouts.

        One pass over the row statuses already held, bucketed by
        ``alignment_index * buckets // rows``, so what comes back is bounded by
        the bucket count and not by the row count — kilobytes at any file size.
        The caller names the number of bands because that is a question about
        the alignment; the height of a window is not, which is why the front end
        states the number rather than handing over its own size (ADR-0025).

        More buckets than rows is a rail taller than the file, which is a
        reasonable thing to ask for and answers with empty bands. A comparison
        with no rows at all answers with empty bands too, rather than dividing
        by a file that is not there.
        """
        if buckets < 1:
            raise ValueError(f"a map has at least one bucket, not {buckets}")
        bands = _bands(self.rows, buckets)
        return DifferenceMap(
            buckets=buckets,
            rows=self.rows.height,
            **{name: bands.get_column(name).to_list() for name in _MAPPED},
        )

    def _cells(self, verdicts: pl.DataFrame) -> list[pl.Series]:
        """Both sides' display strings for the rows one window shows.

        Each side is asked for a [[held slice]] holding the rows this window
        names and no more, once for the whole width rather than once per column:
        forty aligned rows fall in a bounded number of each file's [[block]]s, so
        what is read is a handful of slices of the scan and not the file behind
        it. The blocks are the table's to keep, so scrolling back is served from
        memory, and two comparisons over the same tables — a profile changed, a
        key chosen — quote the same cells rather than reading the parquets twice
        each (ADR-0020).
        """
        left, right = (
            _cells(
                table.hold(verdicts.get_column(index)), table.redrawn, self.columns, side, prefix
            )
            for table, side, index, prefix in (
                (self.left, LEFT, LEFT_INDEX, LEFT_CELL),
                (self.right, RIGHT, RIGHT_INDEX, RIGHT_CELL),
            )
        )
        return (
            left.hstack(right)
            .select(
                pl.col(
                    [
                        prefix + column.key
                        for column in self.columns
                        for prefix in (LEFT_CELL, RIGHT_CELL)
                    ]
                )
            )
            .get_columns()
        )

    @cached_property
    def summary(self) -> Summary:
        """The whole comparison counted: rows, one-sided columns, per-column counts."""
        tally = self.rows.select(
            (pl.col(STATUS) == status).sum().alias(status)
            for status in (UNCHANGED, CHANGED, ADDED, REMOVED)
        ).row(0)
        return Summary(
            *(int(count) for count in tally),
            added_columns=sum(1 for column in self.columns if column.left_index is None),
            removed_columns=sum(1 for column in self.columns if column.right_index is None),
            column_differences=column_differences(self.rows),
            unreadable_columns=sum(
                1 for column in self.columns if column.paired and not column.compared
            ),
        )

    def _plan(self, lens: Lens) -> _Plan:
        # The tree is built first, since building is what checks it against the
        # columns: an ill-fitting tree equal to one held (`True == 1`) is refused.
        tree = lens.filter_tree
        sides = None if tree is None else self._asked(tree)[0]
        with self._holding:
            held = self._plans.get(lens)
        if held is None:
            keys = {column.key for column in self.columns}
            unknown = [wanted.column for wanted in lens.filter if wanted.column not in keys]
            if unknown:
                raise ValueError(f"no column {unknown[0]!r} to filter by")
            passes = None
            if tree is not None and sides is not None:
                left, right = (
                    self._matching(tree, side, wanted)
                    for side, wanted in zip((LEFT, RIGHT), sides, strict=True)
                )
                passes = pl.any_horizontal(
                    pl.col(LEFT_INDEX).is_in(left.implode()),
                    pl.col(RIGHT_INDEX).is_in(right.implode()),
                )
            held = _Plan(self.rows, lens, self._ordering(lens.sort), passes)
            with self._holding:
                self._plans[lens] = held
                while len(self._plans) > _HELD_PLANS:
                    del self._plans[next(iter(self._plans))]
        return held

    def _ordering(self, sort: tuple[Sorted, ...]) -> Ordering | None:
        """The alignment in ``sort``'s order: worked out when the sort changes, not per window."""
        if not sort:
            return None
        with self._holding:
            held = self._orderings.get(sort)
        if held is None:
            held = Ordering(ordering(self, sort))
            with self._holding:
                self._orderings[sort] = held
                while len(self._orderings) > _HELD_PLANS:
                    del self._orderings[next(iter(self._orderings))]
        return held

    def _asked(self, tree: Node) -> tuple[tuple[pl.Expr, pl.Expr], LeftOut]:
        """``tree`` as each side's filter, the left's first, and what each side left out.

        Each side is asked with the viewer's own builder, over that file at its
        [[column type]]s, its conditions' slots named by that side's own columns
        (ADR-0062). A condition that does not fit one side fails there and is
        still asked of the other; one that fits neither is a ``ValueError``, in
        the words of a side that has its column, where one does.

        So a filter costs what a viewer's does, once a side, and a join of the two
        sets of row numbers onto the alignment: a window under a term and a
        condition, over 2,000,000 x 4 a side, took 0.03 - 0.07s, median 0.04s,
        once each side's typed reading was cached (2026-10-07).
        """
        asked, left_out = [], []
        on_left = {column.key for column in self.columns if column.index(LEFT) is not None}
        for side in (LEFT, RIGHT):
            table = self._typed_side(side)
            keys = {
                column.key: at for column in self.columns if (at := column.index(side)) is not None
            }
            wanted, missed = leniently(tree, table.schema, drawn, table.columns, keys)
            asked.append(wanted.expr)
            left_out.append(missed)
        left, right = left_out
        for condition, said in left:
            # The same node on both sides: the two were asked the one tree.
            on_right = next((why for each, why in right if each is condition), None)
            if on_right is not None:
                raise ValueError(said if condition.column in on_left else on_right)
        return (asked[0], asked[1]), LeftOut(
            tuple(each for each, _ in left), tuple(each for each, _ in right)
        )

    def _matched_sides(self, tree: Node, frame: pl.DataFrame) -> list[pl.Series]:
        """Whether each entry's left row, and its right row, is one ``tree`` lets through.

        Each pane lights only its own side's [[filter match]]es by this, so a
        partner shown beside the row that matched is drawn unlit. Each side's
        rows that pass are held sorted, so each entry is a bisection into them:
        over 2,000,000 passing rows a window of 100 took 0.25 ms this way and
        9 ms by ``is_in``, which hashes every passing row (2026-10-07).
        """
        sides = self._asked(tree)[0]
        lit = []
        for side, wanted, index, name in (
            (LEFT, sides[0], LEFT_INDEX, LEFT_MATCHED),
            (RIGHT, sides[1], RIGHT_INDEX, RIGHT_MATCHED),
        ):
            matched = self._matching(tree, side, wanted)
            rows = frame.get_column(index).cast(pl.Int64)
            if matched.is_empty():
                lit.append(pl.repeat(False, rows.len(), eager=True).alias(name))
                continue
            at = matched.search_sorted(rows.fill_null(-1)).clip(upper_bound=matched.len() - 1)
            lit.append((rows.is_not_null() & (matched.gather(at) == rows)).alias(name))
        return lit

    def _matching(self, tree: Node, side: str, wanted: pl.Expr) -> pl.Series:
        """The row numbers of ``side`` that ``wanted``, ``tree`` built for it, lets through.

        One polars filter over the file, ``passing`` as a viewer's is, held for the tree.
        """
        return self._passing(tree, side, wanted).rows

    def _passing(self, tree: Node, side: str, wanted: pl.Expr) -> Passing:
        """What the one scan of ``side`` for ``tree`` found: its rows, and those with a lit cell."""

        def scan() -> Passing:
            table = self._typed_side(side)
            keys = {
                column.key: at for column in self.columns if (at := column.index(side)) is not None
            }
            cells = [
                (Cell(side, key).name, whether)
                for key, whether in lit(tree, table.schema, drawn, keys)
            ]
            with decoding(table.source):
                return passing(table.frame, table.schema, wanted, _ROW, cells)

        return held(self._matched, (tree, side), self._holding, 2 * _HELD_PLANS, scan)

    def _typed_side(self, side: str) -> Table:
        """One side at its [[column type]]s: the reading a viewer of its file scans (ADR-0044).

        Read from the file through the window's shared cache, which holds it
        already where the file has been viewed. A side with no file — a test's
        table, or the side a deleted file left — is its own text held at the
        types it was found to have.
        """
        with self._holding:
            held = self._typed.get(side)
        if held is not None:
            return held
        table = self.left if side == LEFT else self.right
        source = self.profile.left if side == LEFT else self.profile.right
        if table.source is not None:
            held = read_typed(table.source, source)
        elif table.types is not None:
            names = table.schema.names()
            held = Table(
                frame=table.frame.select(
                    held_as(name, kind) for name, kind in zip(names, table.types, strict=True)
                ),
                headers=table.headers,
                types=table.types,
            )
        else:
            held = table
        with self._holding:
            self._typed[side] = held
        return held


def ordering(comparison: Comparison, sort: tuple[Sorted, ...]) -> pl.Series:
    """Every alignment index, in the order ``sort`` puts the rows in.

    One lazy pipeline over the alignment, collected once: each sort column's
    cells joined in by row index from whichever side the row has — the left,
    unless it is a right-only row — read by [[inferred type]] as the comparison
    reads a cell, and one stable ``sort`` over the lot. Only the sort columns
    are read, and no Python sees a row (ADR-0015).

    A column only the right file has is blank on every row the left file has,
    by the same rule: a row sorts on its left value.
    """
    by_key = {column.key: column for column in comparison.columns}
    unknown = [wanted.column for wanted in sort if wanted.column not in by_key]
    if unknown:
        raise ValueError(f"no column {unknown[0]!r} to sort by")
    frame = comparison.rows.lazy().select(LEFT_INDEX, RIGHT_INDEX).with_row_index(ALIGNMENT_INDEX)
    readings: list[values.Staged] = []
    keys: list[pl.Expr] = []
    descending: list[bool] = []
    for at, wanted in enumerate(sort):
        name = f"{_CELL}{at}"
        column = by_key[wanted.column]
        sides = []
        for table, side, index in (
            (comparison.left, LEFT, LEFT_INDEX),
            (comparison.right, RIGHT, RIGHT_INDEX),
        ):
            given = column.index(side)
            cell = f"{name}{side}"
            if given is None:
                frame = frame.with_columns(pl.lit(None, pl.String).alias(cell))
            else:
                cells = table.frame.select(pl.nth(given).alias(cell)).with_row_index(index)
                frame = frame.join(
                    cells.with_columns(pl.col(index).cast(pl.Int64)),
                    on=index,
                    how="left",
                    maintain_order="left",
                )
            sides.append(pl.col(cell))
        left, right = sides
        frame = frame.with_columns(
            pl.when(pl.col(LEFT_INDEX).is_not_null()).then(left).otherwise(right).alias(name)
        )
        reading = values.staged(name)
        readings.append(reading)
        expressions = values.ordered(reading.value)
        keys += expressions
        descending += [wanted.descending] * len(expressions)
    return (
        values.stage(frame, readings)
        .sort(by=keys, descending=descending, nulls_last=True, maintain_order=True)
        .select(pl.col(ALIGNMENT_INDEX).cast(pl.Int64))
        .collect()
        .to_series()
    )


def column_differences(rows: pl.DataFrame) -> dict[str, ColumnDifferences]:
    """How many rows differ in each column, over the rows present on both sides.

    One aggregation over the alignment already held: explode the column keys the
    paired rows name and count by key. Python sees one entry per column that has
    something to report and never a row, so this is bounded by the column count
    at any file size (ADR-0011).

    An [[orphan row]] takes no part. It has no counterpart, so it differs in
    every column trivially, and a count that included it would report every
    column of every comparison that added a row as busy (ADR-0025).
    """
    paired = rows.lazy().filter(_PAIRED)
    counted = pl.collect_all([_tally(paired, name) for name in (CHANGED_COLUMNS, MINOR_COLUMNS)])
    changed, minor = (dict(zip(*_pairs(frame), strict=True)) for frame in counted)
    # Sorted because a ``group_by`` answers in whatever order it finishes in, and
    # a wire payload that reshuffles between two runs of the same pair is one
    # nobody can diff.
    return {
        key: ColumnDifferences(changed=changed.get(key, 0), minor=minor.get(key, 0))
        for key in sorted({*changed, *minor})
    }


def _bands(rows: pl.DataFrame, buckets: int) -> pl.DataFrame:
    """One row per band: its counts, and where its differences start and end.

    One ``group_by`` over the alignment, joined onto every bucket so a band with
    nothing in it is a row of noughts and nulls rather than a gap — which leaves
    Python one list per column to read, bounded by the bucket count and never by
    the file's height (ADR-0011). An alignment of no rows is every band empty.
    """
    counts = [(pl.col(STATUS) == status).sum().alias(status) for status in _COUNTED]
    differing = (
        rows.lazy()
        .with_row_index(ALIGNMENT_INDEX)
        .filter(pl.col(STATUS) != UNCHANGED)
        .group_by(
            (pl.col(ALIGNMENT_INDEX).cast(pl.Int64) * buckets // max(rows.height, 1)).alias(
                _BUCKET
            ),
            maintain_order=False,
        )
        .agg(
            *counts,
            pl.col(ALIGNMENT_INDEX).min().alias(_FIRST),
            pl.col(ALIGNMENT_INDEX).max().alias(_LAST),
        )
    )
    return (
        pl.LazyFrame({_BUCKET: pl.int_range(buckets, eager=True, dtype=pl.Int64)})
        .join(differing, on=_BUCKET, how="left", maintain_order="left")
        .with_columns(pl.col(_COUNTED).fill_null(0))
        .collect()
    )


def _tally(paired: pl.LazyFrame, name: str) -> pl.LazyFrame:
    """One of the two column-key lists, exploded and counted by key."""
    exploded = pl.col(name).explode(empty_as_null=False, keep_nulls=False)
    return paired.select(exploded.alias(_KEY)).group_by(_KEY, maintain_order=False).len()


def _pairs(tally: pl.DataFrame) -> tuple[list[str], list[int]]:
    """A counted tally as two lists — one entry per column, never one per row."""
    return tally.get_column(_KEY).to_list(), tally.get_column("len").to_list()


class Ordering:
    """One sort's order over the rows, and the way back out of it.

    A comparison's rows are its alignment's; a [[viewer]]'s are its source's,
    and it keeps the same pair of answers about them (``viewer.View``).
    """

    def __init__(self, order: pl.Series) -> None:
        self.order = order
        """Every row's index — an alignment index, or a viewer's row number — in sorted order.

        What a plan or a viewer's window gathers the rows by.
        """

    @cached_property
    def ranks(self) -> pl.Series:
        """Each row's sorted index: ``order`` inverted, which is its ``arg_sort``."""
        return self.order.arg_sort()

    def rank(self, row: int) -> int:
        """Where one row sits in the sorted order.

        Past either end answers past that end, so ``locate`` bisects it to the
        first or the last entry, as it does an index out of range.
        """
        if row < 0:
            return -1
        if row >= self.order.len():
            return self.order.len()
        return int(self.ranks[row])


class _Plan:
    """What one lens shows, in the order it shows it.

    Built once per lens and held, because rebuilding it per window would put a
    pass over every row inside the 100 ms line that windows exist to keep.
    """

    def __init__(
        self,
        rows: pl.DataFrame,
        lens: Lens,
        ordering: Ordering | None,
        passes: pl.Expr | None = None,
    ) -> None:
        self.entries = _entries(rows, lens, ordering, passes)
        self.differences = (
            self.entries.with_row_index(POSITION)
            .filter(pl.col(_STOP))
            .get_column(POSITION)
            .cast(pl.Int64)
        )
        """Every position a difference sits at, ascending — what ``seek`` bisects."""


def _entries(
    rows: pl.DataFrame, lens: Lens, ordering: Ordering | None, passes: pl.Expr | None
) -> pl.DataFrame:
    """The rows a lens shows, with each hidden run standing as one marker.

    Or, under a [[filter]], the rows ``passes`` lets through — among them only
    those a pressed column count counts — and no marker at all (ADR-0062).

    The rows are put in sorted order first, where there is a sort, so every run
    below is a run of what the user sees. A marker takes the indices of the
    first row it hides, and no row the lens shows shares its sorted index, so
    ordering markers and rows together by sorted index interleaves them
    correctly — and leaves that column ascending, which is what ``locate``
    bisects.
    """
    # Under a filter the statuses stand aside, and every status is a stop
    # but unchanged (ADR-0062).
    statuses = lens.statuses if passes is None else frozenset(STATUSES)
    stops = statuses & lens.stops if passes is None else statuses
    asked = [pl.col(STATUS), _stop(lens.filter, stops)]
    if passes is not None:
        asked.append(passes.alias(_PASSES))
    indexed = rows.lazy().select(asked).with_row_index(ALIGNMENT_INDEX)
    if ordering is not None:
        indexed = indexed.select(pl.all().gather(ordering.order))
    indexed = indexed.with_row_index(SORTED_INDEX)
    shown = [
        pl.col(ALIGNMENT_INDEX).cast(pl.Int64),
        pl.col(SORTED_INDEX).cast(pl.Int64),
        pl.lit(None, pl.Int64).alias(COLLAPSED_ROWS),
        _NO_RUN,
        pl.col(_STOP),
    ]
    if passes is not None:
        # Filtered after the sorted index is given, so it is still each row's
        # place in the whole sorted alignment, which ``locate`` bisects.
        let_through = indexed.filter(_PASSES)
        if lens.filter:
            let_through = let_through.filter(_STOP)
        return let_through.select(shown).collect()
    if not lens.filter and statuses == frozenset(STATUSES):
        return indexed.select(shown).collect()

    # A pressed column count shows the rows it counts and no other, whatever
    # the statuses: those are rows present on both sides, never an orphan.
    # Otherwise a row shows when its status is on, and an unchanged row also
    # when a stop falls within `context` of it, which is one centred rolling
    # maximum rather than a pass per block. A column count keeps no context:
    # its count says how many rows it shows, and a row around them would read
    # as one the count forgot.
    kept = pl.col(_STOP) if lens.filter else pl.col(STATUS).is_in(list(statuses))
    if lens.context and not lens.filter:
        near = (
            pl.col(_STOP)
            .cast(pl.Int8)
            .rolling_max(window_size=2 * lens.context + 1, min_samples=1, center=True)
            .cast(pl.Boolean)
        )
        kept = kept | ((pl.col(STATUS) == UNCHANGED) & near)
    # ``rle_id`` numbers the runs polars already knows how to find, so each
    # hidden run is one group, counted by status in the one pass.
    run = pl.col(_KEPT).rle_id()
    marked = indexed.with_columns(kept.alias(_KEPT)).with_columns(run.alias(_RUN))
    markers = (
        marked.filter(~pl.col(_KEPT))
        .group_by(_RUN, maintain_order=True)
        .agg(
            pl.col(ALIGNMENT_INDEX).first().cast(pl.Int64),
            pl.col(SORTED_INDEX).first().cast(pl.Int64),
            pl.len().cast(pl.Int64).alias(COLLAPSED_ROWS),
            *((pl.col(STATUS) == status).sum().cast(pl.Int64).alias(status) for status in STATUSES),
        )
        .select(
            ALIGNMENT_INDEX,
            SORTED_INDEX,
            COLLAPSED_ROWS,
            pl.struct(
                pl.when(pl.col(status) > 0).then(pl.col(status)).alias(status)
                for status in STATUSES
            ).alias(COLLAPSED_STATUSES),
            pl.lit(False).alias(_STOP),
        )
    )
    return (
        pl.concat([marked.filter(pl.col(_KEPT)).select(shown), markers])
        .sort(SORTED_INDEX)
        .collect()
    )


def _stop(filter: tuple[Filtered, ...], stops: frozenset[str]) -> pl.Expr:
    """Whether a row is a cursor stop.

    Without a pressed count, it is a row whose status is in ``stops``, the
    statuses that differ and that the cursor stops at.
    With one, it is a row a pressed count counts, of either status, whatever
    the switches: an [[orphan row]] is in no column's count, so it is no stop
    (ADR-0012).
    """
    if filter:
        return pl.any_horizontal(*(_counted(wanted) for wanted in filter)).alias(_STOP)
    return pl.col(STATUS).is_in([status for status in stops if status != UNCHANGED]).alias(_STOP)


def _counted(wanted: Filtered) -> pl.Expr:
    """The rows one pressed count counts: over the rows present on both sides (ADR-0025)."""
    listed = {CHANGED: CHANGED_COLUMNS, MINOR: MINOR_COLUMNS}
    return _PAIRED & pl.col(listed[wanted.kind]).list.contains(wanted.column)


def _named(column: AlignedColumn, side: str) -> str:
    """What one side's file calls a column, or what the column is called where it has none."""
    own = column.left_name if side == LEFT else column.right_name
    return column.name if own is None else own


def _no_cells(columns: list[AlignedColumn]) -> list[pl.Series]:
    """The cell columns of a window with no entries in it.

    A window past the end of a lens is a reasonable question with a short
    answer, and answering it must not be the thing that materialises two files:
    the shape is the same either way, and there is nothing to gather into it.
    """
    return [
        pl.Series(prefix + column.key, [], dtype=pl.String)
        for column in columns
        for prefix in (LEFT_CELL, RIGHT_CELL)
    ]


def _cells(
    held: HeldSlice, redrawn: Redrawn, columns: list[AlignedColumn], side: str, prefix: str
) -> pl.DataFrame:
    """One side's cells, gathered out of the [[held slice]] a window covers, a date
    column (at ``redrawn.dates``) drawn without its midnight (ADR-0017), and a
    number column (at ``redrawn.numbers``) grouped (ADR-0106). A window names this
    side's numbers; a copy names none, so it gives each value without groups (ADR-0056).

    Bounded by the column count and by a screenful of rows — which ADR-0011 says
    may be materialised freely, and this is the only place in the engine that
    does. A row the side does not have, a column it does not have and a cell the
    file never stored are all nothing to paint: the blank a comparison
    distinguishes is not a blank a grid can draw.

    The whole width at once — one gather, one ``fill_null`` and a rename —
    rather than a gather and an expression a column: a window of a 2,000-column
    pair took 170ms that way and takes 12-16ms (issue 26, 2026-09-27), most of it
    the ``fill_null``, which polars works a column at a time. Only a column this
    side does not have is an expression of its own.
    """
    named: dict[int, str] = {}
    absent: list[str] = []
    for column in columns:
        at = column.index(side)
        if at is None:
            absent.append(prefix + column.key)
        else:
            named[at] = prefix + column.key
    gathered = held.gathered([named[at] for at in range(held.frame.width)])
    if redrawn.numbers:
        numbers = Said.col(*(named[at] for at in redrawn.numbers))
        gathered = gathered.with_columns(grouped(numbers).expr)
    return (
        gathered.with_columns(day(pl.col(named[at] for at in redrawn.dates)))
        .fill_null("")
        .with_columns(pl.lit("", pl.String).alias(name) for name in absent)
    )
