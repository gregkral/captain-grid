"""The step through a [[filter]]'s [[filter match]]es: where the next *stop* is (ADR-0113).

A stop is a cell the grid draws, in a row the filter lets through, with at
least one filter match in it. The order is the order the user reads: across
the row, by the shown cells in screen order (in a comparison the left [[pane]]'s,
then the right's), then down. The webview lights the cells on screen; this
finds the next stop however far down it is, by the same rule (``filtering.lit``).

**The pass over the file is made once per filter, in its run.** The scan
that finds the rows a filter lets through also asks which of their cells are
lit, and keeps the rows with one (``filtering.passing``): a frame of
booleans, held with the passing rows (``Stops``). The rows with a lit cell
among the cells now shown are found once for those cells and held; a step is
then a bisection over their positions, as ``seek`` bisects the differences.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field

import polars as pl

POSITION = "position"
"""Where an entry sits in what the lens shows."""

NEXT, PREVIOUS = "next", "previous"
"""Which way ``seek`` and a step walk."""


@dataclass(frozen=True)
class Cell:
    """A cell of a row: the side its pane shows, empty in a viewer, and its column slot's key."""

    side: str
    key: str

    @property
    def name(self) -> str:
        """What the frame of a filter's lit cells calls this cell's column."""
        return f"{self.side}:{self.key}"


@dataclass(frozen=True)
class Stop:
    """A cell to step to: a row by its position in the lens, and the cell in it."""

    position: int
    cell: Cell


@dataclass
class Stops:
    """A filter's rows with a lit cell, by their position in one lens: what a step bisects.

    ``lit`` holds ``position``, sorted, then a boolean per cell that can be
    lit, named by ``Cell.name``.
    """

    lit: pl.DataFrame
    _shown: tuple[tuple[str, ...], pl.DataFrame] | None = field(default=None, repr=False)
    """The rows of ``lit`` with a lit cell among the latest cells shown, by those cells' names.

    One set is enough: the tab asks a step and the chevrons' two ways with
    the cells on screen, which change only when the user hides or moves a
    column. One assignment, so a step on another thread reads the old pair
    or the new one, never half of each.
    """

    def step(
        self, shown: Sequence[Cell], position: int, at: Cell | None, direction: str
    ) -> tuple[Stop | None, bool]:
        """The stop after or before a cell, and whether one more follows it in that direction.

        ``shown`` are the shown cells, in reading order across a row: a cell
        not among them is never a stop. ``at`` is the cell at ``position`` to
        step from, which is not itself a stop; with none, the step starts at
        the edge of that row, so the row's own stops count. ``None`` at either
        end: a step does not wrap.

        Two bisections and a read of two rows, whatever the count of rows with
        a stop: the rows with a lit cell among ``shown`` are found once for
        those cells, and held. Over 900,000 x 54 text columns, a term in one
        row in two (450,000 rows with a stop), 40 steps from random rows: a
        viewer's step took 0.6 ms median and 1.1 ms at most, where it took
        2.0 ms and 2.2 ms when each step found those rows again; a
        comparison's, 0.6 ms and 1.4 ms, against 5.3 ms and 6.0 ms. The first
        step after a run, which also puts the rows in the lens's order, took
        16 ms in a viewer and 33 ms in a comparison (2026-11-21).
        """
        if direction not in (NEXT, PREVIOUS):
            raise ValueError(f"a direction is {NEXT!r} or {PREVIOUS!r}, not {direction!r}")
        if at is not None and at not in shown:
            raise ValueError(f"the cell {at.name!r} is not among those shown")
        names = [each.name for each in shown]
        rows = self._rows(names)
        if rows.width == 1:
            return None, False
        way = 1 if direction == NEXT else -1
        # With no cell, the edge of the row: before its first cell, or after its last.
        edge = (-1 if way > 0 else len(shown)) if at is None else shown.index(at)
        found = _stop_past(rows, shown, position, edge, way)
        if found is None:
            return None, False
        more = _stop_past(rows, shown, found.position, shown.index(found.cell), way)
        return found, more is not None

    def _rows(self, names: Sequence[str]) -> pl.DataFrame:
        """``position`` and the cells of ``names`` that can be lit, of the rows with one lit."""
        asked = tuple(names)
        held = self._shown
        if held is not None and held[0] == asked:
            return held[1]
        cells = [name for name in names if name in self.lit.columns]
        rows = (
            self.lit.select(POSITION, *cells).filter(pl.any_horizontal(cells))
            if cells
            else self.lit.select(POSITION).clear()
        )
        self._shown = (asked, rows)
        return rows


NO_STOPS = Stops(pl.DataFrame({POSITION: pl.Series([], dtype=pl.Int64)}))
"""What a step finds without a filter: no cell is lit."""


def _stop_past(
    rows: pl.DataFrame, shown: Sequence[Cell], position: int, edge: int, way: int
) -> Stop | None:
    """The first stop past the ``edge``-th shown cell of the row at ``position``, ``way`` on.

    Else the first in the rows past that row. ``way`` is 1 for the next stop
    and -1 for the previous.
    """
    positions = rows.get_column(POSITION)
    # The first of a list the way the step reads it.
    first = 0 if way > 0 else -1
    # The row at `position`, or where it would go: the first row past it the step meets.
    row = int(positions.search_sorted(position, side="left" if way > 0 else "right")) + min(way, 0)
    if 0 <= row < positions.len() and positions[row] == position:
        past = [at for at in _lit_places(rows, row, shown) if way * (at - edge) > 0]
        if past:
            return Stop(position, shown[past[first]])
        row += way
    if not 0 <= row < positions.len():
        return None
    return Stop(int(positions[row]), shown[_lit_places(rows, row, shown)[first]])


def _lit_places(rows: pl.DataFrame, row: int, shown: Sequence[Cell]) -> list[int]:
    """Where in ``shown`` the lit cells of the ``row``-th held row are, in reading order."""
    names = (
        rows.slice(row, 1)
        .drop(POSITION)
        .unpivot()
        .filter(pl.col("value"))
        .get_column("variable")
        .to_list()
    )
    place = {each.name: at for at, each in enumerate(shown)}
    return sorted(place[name] for name in names)
