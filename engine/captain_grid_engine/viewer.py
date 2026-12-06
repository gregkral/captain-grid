"""One source, looked at rather than compared: what a [[viewer]] asks the engine.

A viewer is its own kind of session and not a comparison with one side. It
has no [[row alignment]], no verdicts and no profile — it has a table at its
[[column type]]s (``reader.read_typed``, ADR-0044) and two questions about it:
what is in it (``describe``), and a screenful of its rows (``window``).

**A window is display strings, with the missing kept missing.** A comparison
paints a missing cell and an empty one alike, because it has already decided
what the difference between them means. A viewer has decided nothing, and a
user counting what is missing has to be able to see which cells are: so a
missing value arrives as JSON ``null`` and an empty string as ``""``, and the
view draws them differently. Every other value is the string polars itself
would print for it — a float as the cast writes it, a datetime without the
zeros polars leaves off, a [[nested column]] as JSON (ADR-0026) — and a number
grouped (``drawing.gridded``, ADR-0106).

**No Python reads a row** (ADR-0015). The rows a window names are gathered out
of the table's [[block]]s (``Table.hold``), bounded by the screenful, and every
column is turned into text by one expression over the gathered frame. The
window goes out as the JSON polars writes, never as Python objects.

Each row carries its **row number**: its place in the source, counted from
nought as polars counts it. Unsorted, that is its position in the window's own
coordinates too; a [[sort]] parts the two, and the grid goes on drawing the row
number, so a sorted row still says where it lives in the file.

**A sort is the engine's**, because the tab only ever holds a window. It is the
comparison's [[sort]] — the same ``Sorted`` columns, first priority first, and
missing values last both ways — with one difference that is the reason the
viewer reads types at all (ADR-0044): a value sorts by its [[column type]] as
polars stores it, rather than by the type a comparison infers from its text.
The ordering is worked out once per sort, by one stable polars sort over the
sort columns and the row index, and every window under that sort gathers its
rows by it — so a sorted screenful costs a screenful, as an unsorted one does.

**A [[filter]] is the engine's for the same reason**, and held the same way:
the rows it lets through are worked out once, by one polars filter over the
source (``filtering.py``, ADR-0040), and kept as their row numbers; a window
gathers by them, and a sort under a filter orders only those rows. A filtered
row keeps its row number, as a sorted one does.

**A column's [[column stats]] are asked for, never offered**: one pass over the
one column, among the rows the filter let through, when the user asks
(``column_stats.py``). A sort does not change them, so they are not asked under one.
"""

import threading
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from functools import cached_property

import polars as pl

from captain_grid_engine.column_stats import VALUE, ColumnStats, column_stats, gathered
from captain_grid_engine.column_types import column_type
from captain_grid_engine.copying import Span, chosen, tab_separated
from captain_grid_engine.drawing import drawn, gridded, shown
from captain_grid_engine.figures import Figures, counted
from captain_grid_engine.filtering import Node, Passing, kept, lit, matching, passing
from captain_grid_engine.reader import Described, Table, decoding
from captain_grid_engine.result import Ordering, Sorted, held
from captain_grid_engine.said import Call, Code, Said, literal, modules, render
from captain_grid_engine.saving import Saving, saving
from captain_grid_engine.stops import NO_STOPS, POSITION, Cell, Stop, Stops

ROW = "row"
"""Where the entry's row sits in the source, counted from nought."""

_HELD_ORDERINGS = 2
"""How many sorts' orderings a viewer keeps: the one in use, and the one a click came from.

An ordering is as long as the source, so this is a cache rather than a record,
as a comparison's is: a user clicking through the columns' sorts would
otherwise hold one per click.
"""

_Lens = tuple[tuple[Sorted, ...], Node | None]
"""What an ordering is held by: the sort, and the filter whose rows it orders."""


def _drawn_by_type(
    dtypes: Mapping[str, pl.DataType], draw: Callable[[Sequence[str], pl.DataType], Said]
) -> list[pl.Expr]:
    """Every column in ``dtypes`` drawn as ``draw`` draws it, each keeping its name.

    ``draw`` is ``gridded`` for a window, which groups a number (ADR-0106), and
    ``drawn`` for a copy, which gives the value without groups (ADR-0056).

    One expression for all the columns of a dtype rather than one a column, so a
    window of 2,000 columns builds a handful of expressions and not 2,000 (issue
    26). A [[nested column]] is the exception, drawn by itself: its JSON is a
    ``when``/``then`` that would name every column it covers ``literal``.
    """
    alike: dict[pl.DataType, list[str]] = {}
    for name, dtype in dtypes.items():
        alike.setdefault(dtype, []).append(name)
    expressions: list[pl.Expr] = []
    for dtype, names in alike.items():
        if dtype.is_nested():
            expressions += [draw([name], dtype).expr.alias(name) for name in names]
        else:
            expressions.append(draw(names, dtype).expr)
    return expressions


@dataclass(frozen=True)
class ViewColumn:
    """One column of the source, as the viewer's header and its fitted width need it."""

    key: str
    """What a window names the column's cells by: its place in the source, as text."""
    name: str
    """What the source calls it."""
    type: str
    """Its [[column type]]."""
    longest: tuple[str, ...]
    """Its longest values as the grid draws them, which its width opens fitted to (ADR-0029)."""
    unreadable: str | None = None
    """Why it has no text form, where it has none: drawn missing in every row (ADR-0042)."""


@dataclass(frozen=True)
class ViewWindow:
    """A screenful of the source's rows, every value already the text to draw."""

    start: int
    total: int
    """How many rows there are in all — the scroll extent."""
    frame: pl.DataFrame
    """``position``, ``row``, then one column per source column, named by its key."""

    def to_json(self) -> str:
        """The window as JSON, serialised columnar in Rust, as a comparison's is (ADR-0011)."""
        return self.frame.write_json()


@dataclass(frozen=True, eq=False)
class View:
    """One typed source, held open for the life of a viewer tab."""

    table: Table
    _orderings: dict[_Lens, Ordering] = field(default_factory=dict, repr=False, compare=False)
    """The most recent lenses' orderings, oldest use first, dropped past ``_HELD_ORDERINGS``."""
    _filtered: dict[Node, Passing] = field(default_factory=dict, repr=False, compare=False)
    """The rows the latest filters let through, oldest use first, dropped past ``_HELD_ORDERINGS``.

    Two, as orderings are: the filter on screen, and one run beside it — which
    a user who presses Esc abandons, and whose rows must not push out the
    rows the grid is still gathering by. With them, the rows with a lit cell,
    which the same scan found.
    """
    _stops: dict[_Lens, Stops] = field(default_factory=dict, repr=False, compare=False)
    """The same rows by their position in the latest lenses, which a step bisects."""
    _holding: threading.Lock = field(default_factory=threading.Lock, repr=False, compare=False)
    """Held while either cache changes: a filter and a stats pass each run on a worker of
    their own, beside the windows and beside each other."""

    @property
    def described(self) -> Described:
        """What the file offered — a workbook's sheets, a csv's delimiter — and what was used."""
        return self.table.described

    @property
    def rows(self) -> int:
        """How many rows the source has. A parquet's footer answers it."""
        return self.table.height

    @cached_property
    def columns(self) -> tuple[ViewColumn, ...]:
        """Every column, in source order, with its type and its longest values.

        The longest values are the table's (``Table.longest``), which the
        comparison fits its columns to as well: those of the text the grid
        draws, so a date is as wide as its day rather than its storage.
        """
        schema = self.table.schema
        found = self.table.longest
        return tuple(
            ViewColumn(
                key=str(at),
                name=self.table.columns[at],
                type=column_type(dtype),
                longest=found[at].values,
                unreadable=self.table.unreadable.get(at),
            )
            for at, dtype in enumerate(schema.dtypes())
        )

    @cached_property
    def _drawing(self) -> tuple[list[str], list[pl.Expr]]:
        """What a window's gathered columns are called, and the expressions that draw them.

        Built once per viewer rather than once per window: they depend on the
        schema and nothing else, and at 2,000 columns building them is 1.4ms,
        where the rest of a window is 2.1ms (issue 26, 2026-09-27).
        """
        keys = [str(at) for at in range(self.table.width)]
        return keys, _drawn_by_type(
            dict(zip(keys, self.table.schema.dtypes(), strict=True)), gridded
        )

    def window(
        self,
        start: int,
        count: int,
        sort: tuple[Sorted, ...] = (),
        filter: Node | None = None,
    ) -> ViewWindow:
        """``count`` rows from ``start`` of those ``filter`` lets through, in ``sort``'s order.

        A start past the end is an empty window rather than a failure, as a
        comparison's is: a front end scrolled far down a file that turned out
        shorter is asking a reasonable question with a short answer.
        """
        order = self._order(sort, filter)
        total = self.rows if order is None else order.len()
        start = max(start, 0)
        end = min(start + max(count, 0), total)
        positions = pl.int_range(start, max(end, start), dtype=pl.Int64, eager=True)
        wanted = positions if order is None else order.slice(start, positions.len())
        with decoding(self.table.source):
            held = self.table.hold(wanted)
        keys, drawing = self._drawing
        frame = (
            held.gathered(keys)
            .with_columns(drawing)
            .insert_column(0, wanted.alias(ROW))
            .insert_column(0, positions.alias(POSITION))
        )
        return ViewWindow(start=start, total=total, frame=frame)

    def copy(
        self,
        spans: Sequence[Span] | None,
        columns: Sequence[str],
        header: bool,
        sort: tuple[Sorted, ...] = (),
        filter: Node | None = None,
    ) -> str:
        """The cells a [[grid selection]] holds, as the text a spreadsheet pastes.

        The rows ``filter`` lets through that are in ``spans`` — of row numbers,
        or of places in ``sort``'s order — or all of them for none, in that
        order; by ``columns``, the keys in the order drawn, each value as a
        window draws it but a number without its groups, and a missing one
        empty. ``header`` heads them with the source's names for them.
        """
        self._known(columns, "copy")
        wanted = self._chosen(spans, sort, filter)
        with decoding(self.table.source):
            held = self.table.hold(wanted)
        keys, _ = self._drawing
        dtypes = self.table.schema.dtypes()
        drawing = _drawn_by_type({key: dtypes[int(key)] for key in columns}, drawn)
        cells = held.gathered(keys).select(columns).with_columns(drawing)
        names = [self.table.columns[int(key)] for key in columns]
        return tab_separated(cells, names if header else None)

    def figures(
        self,
        spans: Sequence[Span] | None,
        columns: Sequence[str],
        sort: tuple[Sorted, ...] = (),
        filter: Node | None = None,
    ) -> Figures:
        """The [[selection figures]] of the cells a copy of the same selection takes.

        The rows and the columns are asked as ``copy`` asks them, less the header.
        """
        self._known(columns, "count")
        wanted = self._chosen(spans, sort, filter)
        return counted(self.table, wanted, {key: int(key) for key in columns})

    def _known(self, columns: Sequence[str], doing: str) -> None:
        """Refuse ``columns`` where one is not a column's key; ``doing`` is what they are for."""
        width = self.table.width
        unknown = [key for key in columns if not key.isdigit() or int(key) >= width]
        if unknown:
            raise ValueError(f"no column {unknown[0]!r} to {doing}")

    def _chosen(
        self, spans: Sequence[Span] | None, sort: tuple[Sorted, ...], filter: Node | None
    ) -> pl.Series:
        """The row numbers a selection's ``spans`` hold among the rows ``filter`` lets through.

        In ``sort``'s order; all of them for none. What a copy and the figures take.
        """
        order = self._order(sort, filter)
        rows = pl.int_range(self.rows, dtype=pl.Int64, eager=True) if order is None else order
        return (
            rows.alias(ROW)
            .to_frame()
            .with_row_index(POSITION)
            .filter(chosen(spans, ROW, POSITION))
            .get_column(ROW)
        )

    def saving(
        self,
        columns: Sequence[str],
        sort: tuple[Sorted, ...] = (),
        filter: Node | None = None,
    ) -> Saving:
        """What [[save as]] writes: the rows ``filter`` lets through, in ``sort``'s order.

        By ``columns``, the keys in the order drawn, a [[hidden column]] left
        out, each at its [[column type]] and under the source's name for it.
        """
        width = self.table.width
        unknown = [key for key in columns if not key.isdigit() or int(key) >= width]
        if unknown:
            raise ValueError(f"no column {unknown[0]!r} to save")
        order = self._order(sort, filter)
        frame = self.table.frame.select(pl.nth(int(key)).alias(key) for key in columns)
        if order is not None:
            frame = frame.select(pl.all().gather(order))
        return saving(
            frame,
            [self.table.columns[int(key)] for key in columns],
            self.rows if order is None else order.len(),
            (self.table.source, self.table.parquet),
            self.table.source,
            self.table.described.sheet,
        )

    def total(
        self,
        sort: tuple[Sorted, ...] = (),
        filter: Node | None = None,
    ) -> int:
        """How many rows ``filter`` lets through, worked out now and held for the windows after.

        What a filter's run is: the one pass over the source a filter costs,
        asked for on its own so that it can be run beside the windows of the
        lens the grid is still showing, and abandoned.
        """
        order = self._order(sort, filter)
        return self.rows if order is None else order.len()

    def match(
        self,
        position: int,
        slot: str | None,
        direction: str,
        shown: Sequence[str],
        sort: tuple[Sorted, ...] = (),
        filter: Node | None = None,
    ) -> tuple[Stop | None, bool]:
        """The next or previous stop from the cell ``slot`` of the row at ``position``.

        And whether one more stop follows it (``stops.step``). ``shown`` are the
        keys of the columns the grid draws, in screen order, and ``slot`` none
        for the edge of the row. A stop's cell has an empty side. Without a
        filter there is no stop. The rows with a lit cell were found with the
        filter's run (``total``), in the scan that found its rows; a step bisects
        their positions in the lens.
        Inside the 100 ms of ADR-0010 over 900,000 rows: ``Stops.step`` has the figures.
        """
        self._known(shown, "step through")
        cells = [Cell("", key) for key in shown]
        at = None if slot is None else Cell("", slot)
        stops = NO_STOPS if filter is None else self._lens_stops(sort, filter)
        return stops.step(cells, position, at, direction)

    def locate(
        self,
        row: int,
        sort: tuple[Sorted, ...] = (),
        filter: Node | None = None,
    ) -> int:
        """Where the source's row ``row`` sits among the rows the lens shows.

        What keeps the user's place across a change of sort, as a comparison's
        ``locate`` does across a change of lens. A row past either end locates
        to the first or the last row rather than failing, and a row the filter
        does not let through to the first.
        """
        if filter is not None:
            at = self._filtered_order(sort, filter).index_of(row)
            return 0 if at is None else at
        ordering = self._ordering(sort)
        at = row if ordering is None else ordering.rank(row)
        return min(max(at, 0), max(self.rows - 1, 0))

    def stats(self, key: str, filter: Node | None = None) -> ColumnStats:
        """The [[column stats]] of the column ``key``, over the rows ``filter`` lets through.

        The rows a filter matched are the ones its windows gather by, so a filter
        on screen is not run again to count its column.
        """
        if key not in {column.key for column in self.columns}:
            raise ValueError(f"no column {key!r} to count")
        at = int(key)
        dtype = self.table.schema.dtypes()[at]
        rows = self.table.frame.select(pl.nth(at).alias(VALUE))
        with decoding(self.table.source):
            if filter is not None:
                rows = gathered(kept(rows, self._matched(filter)), dtype)
            return column_stats(rows, key, dtype, shown)

    def polars(self, filter: Node | None) -> str:
        """``filter`` as the polars code that runs it: what Copy as Python puts on the clipboard.

        The parquet this viewer scans — a parquet file itself, or the typed
        parquet a csv or a workbook was read into, which a comment names — and
        ``.filter`` of the expression the viewer filters it by, built by the
        same calls (``said.py``), so it lets through the same rows. Where
        the code names a column by ``cs.by_name``, it imports
        ``polars.selectors``. A path
        polars would read as a pattern is marked as not being one. The frame is
        collected and printed, so that pasted into a debug console it shows the
        rows rather than the plan; the ``print(`` stands on a line of its own.
        """
        path = self.table.parquet or self.table.source
        if path is None:
            raise ValueError("a viewer's table is read from a file")
        glob = (("glob", Code("False")),) if any(one in str(path) for one in "*?[") else ()
        code: Call = Call(None, "scan_parquet", (Code(literal(str(path))),), glob)
        if filter is not None:
            wanted = matching(filter, self.table.schema, drawn, self.table.columns)
            code = Call(code, "filter", (wanted.code,))
        code = Call(code, "collect")
        read = self.table.source
        named = (
            ""
            if read is None or read == path
            else f"# {read.name}, as Captain Grid read it into its cache\n"
        )
        selectors = "import polars.selectors as cs\n" if "cs" in modules(code) else ""
        return f"import polars as pl\n{selectors}\n{named}print(\n    {render(code, 4)}\n)\n"

    def _order(self, sort: tuple[Sorted, ...], filter: Node | None) -> pl.Series | None:
        """The row numbers the lens shows, in its order; nothing for the source as it is."""
        if filter is None:
            ordering = self._ordering(sort)
            return None if ordering is None else ordering.order
        return self._filtered_order(sort, filter)

    def _filtered_order(self, sort: tuple[Sorted, ...], filter: Node) -> pl.Series:
        """The row numbers ``filter`` lets through, in ``sort``'s order."""
        matched = self._matched(filter)
        if not sort:
            return matched
        return self._held((sort, filter), lambda: self._sorted(sort, matched)).order

    def _ordering(self, sort: tuple[Sorted, ...]) -> Ordering | None:
        """The source in ``sort``'s order: worked out when the sort changes, not per window."""
        if not sort:
            return None
        return self._held((sort, None), lambda: self._sorted(sort, None))

    def _held(self, lens: _Lens, work: Callable[[], pl.Series]) -> Ordering:
        """The ordering for ``lens``, from the cache or worked out and put in it.

        Worked out outside the lock: a filter's run is on one of the engine's
        workers, and the windows of the lens on screen are answered beside it.
        """
        return held(self._orderings, lens, self._holding, _HELD_ORDERINGS, lambda: Ordering(work()))

    def _matched(self, filter: Node) -> pl.Series:
        """The row numbers ``filter`` lets through, in the source's order: one scan per filter.

        Held apart from the orderings, so that sorting the filtered rows by one
        column after another orders what was matched rather than scanning the
        source again.
        """
        return self._passing(filter).rows

    def _passing(self, filter: Node) -> Passing:
        """What the one scan per filter found: its rows, and those with a lit cell."""
        # Built first, since building is what checks the tree against the
        # columns: an ill-fitting tree equal to one held (`True == 1`) is refused.
        schema = self.table.schema
        wanted = matching(filter, schema, drawn, self.table.columns).expr

        def scan() -> Passing:
            keys = {str(at): at for at in range(self.table.width)}
            cells = [
                (Cell("", key).name, whether) for key, whether in lit(filter, schema, drawn, keys)
            ]
            with decoding(self.table.source):
                return passing(self.table.frame, schema, wanted, ROW, cells)

        return held(self._filtered, filter, self._holding, _HELD_ORDERINGS, scan)

    def _lens_stops(self, sort: tuple[Sorted, ...], filter: Node) -> Stops:
        """The rows with a lit cell by their position in the lens, in order: what a step bisects.

        The rows were found with the filter's run, in the scan that found its
        rows (``filtering.passing``). One join of them with the lens's order,
        held by the lens.
        """

        def join() -> Stops:
            found = self._passing(filter).lit
            order = self._filtered_order(sort, filter).alias(ROW).to_frame()
            return Stops(
                found.join(
                    order.with_row_index(POSITION), on=ROW, how="inner", maintain_order="none"
                )
                .sort(POSITION)
                .select(pl.col(POSITION).cast(pl.Int64), pl.exclude(POSITION, ROW))
            )

        return held(self._stops, (sort, filter), self._holding, _HELD_ORDERINGS, join)

    def _sorted(self, sort: tuple[Sorted, ...], among: pl.Series | None) -> pl.Series:
        """Every row number, or those in ``among``, in the order ``sort`` puts the rows in.

        One stable sort over the sort columns alone, at the types the source
        stores, with missing values last in both directions; ties keep the
        source's order. No Python sees a row (ADR-0015).
        """
        keys = {str(at): at for at in range(self.table.width)}
        unknown = [wanted.column for wanted in sort if wanted.column not in keys]
        if unknown:
            raise ValueError(f"no column {unknown[0]!r} to sort by")
        rows = self.table.frame.select(
            pl.nth(keys[wanted.column]).alias(str(at)) for at, wanted in enumerate(sort)
        ).with_row_index(ROW)
        rows = rows.with_columns(pl.col(ROW).cast(pl.Int64))
        if among is not None:
            rows = rows.join(among.to_frame(ROW).lazy(), on=ROW, how="semi", maintain_order="left")
        with decoding(self.table.source):
            return (
                rows.sort(
                    by=[str(at) for at in range(len(sort))],
                    descending=[wanted.descending for wanted in sort],
                    nulls_last=True,
                    maintain_order=True,
                )
                .select(ROW)
                .collect()
                .to_series()
            )
