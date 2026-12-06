"""The [[selection figures]]: Count, Sum and Average of a [[grid selection]].

Asked as the tab asks them, of a [[viewer]] and of a comparison: the same rows,
columns and sides a copy is asked of. The tests read the figures that come
back, never how they were counted.
"""

import csv
import io
import math
import time
from decimal import Decimal
from pathlib import Path

import polars as pl
import pytest
from test_streaming_engine import STREAMING

from captain_grid_engine.compare import compare
from captain_grid_engine.copying import Span
from captain_grid_engine.filtering import Condition
from captain_grid_engine.profile import LITERAL, Profile, roles
from captain_grid_engine.reader import Table, read_typed
from captain_grid_engine.result import ASCENDING, CHANGED, WHOLE_FILE, Comparison, Lens, Sorted
from captain_grid_engine.viewer import View


def unsorted(first: int, last: int) -> Span:
    return Span(sorted=False, first=first, last=last)


def view(tmp_path: Path, text: str) -> View:
    path = tmp_path / "file.csv"
    path.write_text(text, encoding="utf-8")
    return View(read_typed(path))


def parquet(tmp_path: Path, frame: pl.DataFrame) -> View:
    path = tmp_path / "file.parquet"
    frame.write_parquet(path)
    return View(read_typed(path))


def cells(text: str) -> list[list[str]]:
    """The copied text read back as a spreadsheet reads a paste: rows of cells."""
    return list(csv.reader(io.StringIO(text, newline=""), delimiter="\t"))


# A viewer


def test_a_block_of_numbers_is_counted_summed_and_averaged(tmp_path: Path):
    shown = view(tmp_path, "price,qty\n19.99,12\n5.00,4800\n1000,3\n")
    figures = shown.figures([unsorted(0, 1)], ["0", "1"])
    assert figures.count == 4
    assert figures.numbers == 4
    assert figures.sum == pytest.approx(4836.99)
    assert figures.mean == pytest.approx(4836.99 / 4)
    assert figures.decimals == 2


def test_a_missing_cell_and_an_empty_text_are_not_counted(tmp_path: Path):
    shown = parquet(tmp_path, pl.DataFrame({"name": ["ann", "", None], "n": [1, None, 3]}))
    figures = shown.figures(None, ["0", "1"])
    assert (figures.count, figures.numbers, figures.sum) == (3, 2, "4")


def test_text_dates_and_booleans_are_counted_and_not_added(tmp_path: Path):
    shown = view(tmp_path, "code,day,ok\nab,2024-01-05,true\ncd,2024-01-06,false\n")
    figures = shown.figures(None, ["0", "1", "2"])
    assert figures.count == 6
    assert (figures.numbers, figures.sum, figures.mean) == (0, None, None)


def test_a_text_column_that_holds_numbers_is_counted_and_not_added(tmp_path: Path):
    shown = view(tmp_path, "code\n017\n2\n")
    figures = shown.figures(None, ["0"])
    assert (figures.count, figures.numbers, figures.sum) == (2, 0, None)


def test_a_sum_of_whole_numbers_is_exact_text(tmp_path: Path):
    shown = view(tmp_path, "a,b\n1,2\n3,4\n")
    figures = shown.figures(None, ["0", "1"])
    assert (figures.sum, figures.mean, figures.decimals) == ("10", 2.5, 0)


def test_a_whole_number_sum_past_64_bits_is_not_wrapped(tmp_path: Path):
    big = 2**62
    shown = parquet(tmp_path, pl.DataFrame({"a": [big, big], "b": [big, big]}))
    assert shown.figures(None, ["0", "1"]).sum == str(4 * big)


def test_a_whole_number_sum_that_cannot_be_made_exact_is_null(tmp_path: Path):
    near = 2**126
    frame = pl.DataFrame({"a": pl.Series([near, near], dtype=pl.Int128), "b": [1, 2]})
    figures = parquet(tmp_path, frame).figures(None, ["0", "1"])
    assert figures.numbers == 4
    assert figures.sum is None


def test_ints_and_floats_together_sum_as_a_float_at_the_most_decimals(tmp_path: Path):
    shown = view(tmp_path, "price,qty,rate\n19.99,1,0.5\n5.00,2,0.25\n")
    figures = shown.figures(None, ["0", "1", "2"])
    assert figures.sum == pytest.approx(28.74)
    assert figures.decimals == 2


def test_a_decimal_is_added_at_its_scale(tmp_path: Path):
    prices = pl.Series([Decimal("1.250"), Decimal("2.500")], dtype=pl.Decimal(10, 3))
    shown = parquet(tmp_path, pl.DataFrame({"p": prices, "n": [1, 2]}))
    figures = shown.figures(None, ["0", "1"])
    assert figures.sum == pytest.approx(6.75)
    assert figures.decimals == 3


def test_nan_and_infinities_are_counted_and_not_added(tmp_path: Path):
    floats = [1.5, float("nan"), float("inf"), -float("inf"), 2.5]
    figures = parquet(tmp_path, pl.DataFrame({"x": floats})).figures(None, ["0"])
    assert (figures.count, figures.numbers) == (5, 2)
    assert (figures.sum, figures.mean) == (4.0, 2.0)


def test_a_float_sum_that_overflows_is_null(tmp_path: Path):
    figures = parquet(tmp_path, pl.DataFrame({"x": [1.7e308, 1.7e308]})).figures(None, ["0"])
    assert (figures.sum, figures.mean) == (None, None)


def test_a_whole_column_is_the_rows_the_filter_lets_through(tmp_path: Path):
    shown = view(tmp_path, "name,age\nann,30\nbob,\ncy,25\ndee,41\n")
    figures = shown.figures(None, ["1"], filter=Condition("1", ">", 26))
    assert (figures.count, figures.sum) == (2, "71")


def test_a_range_under_a_sort_is_of_the_sort_s_places(tmp_path: Path):
    shown = view(tmp_path, "name,age\nann,30\nbob,\ncy,25\ndee,41\n")
    by_age = (Sorted("1", ASCENDING),)
    figures = shown.figures([Span(sorted=True, first=0, last=1)], ["1"], sort=by_age)
    assert figures.sum == "55"


def test_whole_rows_are_every_cell_of_those_rows(tmp_path: Path):
    shown = view(tmp_path, "name,n,x\nann,1,0.5\nbob,2,1.5\ncy,3,2.5\n")
    figures = shown.figures([unsorted(0, 0), unsorted(2, 2)], ["0", "1", "2"])
    assert (figures.count, figures.numbers) == (6, 4)
    assert figures.sum == pytest.approx(7.0)


def test_rows_and_columns_together_are_the_cells_where_they_cross(tmp_path: Path):
    shown = view(tmp_path, "name,n,x\nann,1,0.5\nbob,2,1.5\ncy,3,2.5\n")
    figures = shown.figures([unsorted(0, 0), unsorted(2, 2)], ["1"])
    assert (figures.count, figures.sum) == (2, "4")


def test_a_whole_column_of_a_large_file_is_counted_over_every_row(tmp_path: Path):
    rows = 1_000_000
    shown = parquet(tmp_path, pl.DataFrame({"n": pl.int_range(rows, eager=True)}))
    figures = shown.figures(None, ["0"])
    assert (figures.count, figures.sum) == (rows, str(rows * (rows - 1) // 2))
    assert shown.table.blocks == (), "a whole column is scanned, not held in memory"


MIXED = pl.DataFrame(
    {
        "i": [1, None, 3, -4, 2**40, None, 7, 0, 9, None, 11, 12, -13, 14],
        "f": [0.5, 1.25, None, -2.0, 4.0, 0.25, None, 8.5, 1.0, 2.0, None, 0.75, -1.5, 3.0],
        "d": pl.Series(
            [Decimal("1.250"), None, Decimal("-2.500"), *[Decimal("0.125")] * 11],
            dtype=pl.Decimal(10, 3),
        ),
        "t": ["ann", "", None, "017", "bob", "", "cy", None, "dee", "e", "", "f", "g", None],
    }
)
"""Fourteen rows of ints, floats, Decimals and text, with nulls and empty texts among them."""

PADDING = 140_000
"""More rows than a block may hold, so a whole column of the padded file is counted by the scan."""


def padded(tmp_path: Path) -> View:
    """``MIXED`` at the top of a parquet, over ``PADDING`` rows of nothing that counts."""
    empty = MIXED.clear(PADDING).with_columns(t=pl.lit(""))
    return parquet(tmp_path, pl.concat([MIXED, empty]))


@pytest.mark.parametrize("columns", [["0"], ["1"], ["2"], ["3"], ["0", "1"], ["0", "2", "3"]])
def test_a_block_gives_the_figures_the_scan_of_the_same_cells_gives(
    tmp_path: Path, columns: list[str]
):
    shown = padded(tmp_path)
    block = shown.figures([unsorted(0, len(MIXED) - 1)], columns)
    assert block == shown.figures(None, columns)


FLOATS = 3_000
"""Rows of floats that do not add exactly, over more than one [[block]]."""


def inexact(rows: int) -> pl.Series:
    """Floats of mixed scale whose sum depends on the order they are added in."""
    at = pl.int_range(rows, eager=True)
    return (
        pl.select(
            pl.when(at % 7 == 0)
            .then(1e16)
            .when(at % 7 == 1)
            .then(-1e16)
            .otherwise((at % 13 + 1) * 0.1 + 1 / (at + 3))
        )
        .to_series()
        .alias("f")
    )


# limit: polars' streaming engine adds a float column's parts in the order its
# threads end, so there a float Sum that does not add exactly differs from run
# to run, and between the two routes (ADR-0107).
@pytest.mark.skipif(
    STREAMING,
    reason="the streaming engine's float sum changes from run to run (1,470.81 and 1,471.41 "
    "for the same frame, 2026-11-12)",
)
def test_a_block_of_floats_that_do_not_add_exactly_gives_the_scan_s_sum(tmp_path: Path):
    """Both routes give one chunk in row order, so a float Sum agrees to the last bit.

    The floats mix 1e16 with tenths, so their sum depends on the order they
    are added in: polars gives 1,452.39 in row order, and 1,450.05 in reverse.
    """
    floats = inexact(FLOATS).to_frame()
    shown = parquet(tmp_path, pl.concat([floats, floats.clear(PADDING)]))
    block = shown.figures([unsorted(0, FLOATS - 1)], ["0"])
    assert shown.table.collected > 0, "the block is read from its own rows, not scanned"
    scanned = shown.figures(None, ["0"])
    assert scanned.sum != pytest.approx(math.fsum(inexact(FLOATS)), abs=1)
    assert block == scanned


def test_a_count_of_a_block_keeps_the_window_s_rows_and_none_of_its_own(tmp_path: Path):
    """A count does not push the rows the window holds out of memory.

    The table keeps 256 [[block]]s of 512 rows. A block of cells across as
    many blocks would push out every block the window holds, and the next
    scroll back would read them again.
    """
    rows = 512 * 300
    shown = parquet(tmp_path, pl.DataFrame({"n": pl.int_range(rows, eager=True)}))
    shown.window(rows - 200, 200)
    window = shown.table.blocks
    figures = shown.figures([unsorted(0, 512 * 256 - 1)], ["0"])
    assert (figures.count, figures.sum) == (512 * 256, str(512 * 256 * (512 * 256 - 1) // 2))
    assert shown.table.blocks == window
    read = shown.table.collected
    shown.window(rows - 200, 200)
    assert shown.table.collected == read, "the window's rows are not read again"


def test_a_block_under_a_sort_and_a_filter_is_of_the_rows_a_copy_takes(tmp_path: Path):
    shown = padded(tmp_path)
    by_float = (Sorted("1", ASCENDING),)
    some = Condition("1", ">", 0)
    spans, columns = [Span(sorted=True, first=0, last=2)], ["0", "1"]
    copied = cells(shown.copy(spans, columns, header=False, sort=by_float, filter=some))
    figures = shown.figures(spans, columns, sort=by_float, filter=some)
    assert copied == [["", "0.25"], ["1", "0.5"], ["12", "0.75"]]
    assert (figures.count, figures.numbers, figures.sum) == (5, 5, pytest.approx(14.5))


def test_a_small_block_of_a_large_file_is_counted_well_inside_the_wait(tmp_path: Path):
    """A block of some rows is counted from its own rows, not with a scan of the file.

    The tab mutes the old figures 300 ms after it asks for new ones. A block
    counted with the scan of every row took 0.17-0.68 s on 21,702,944 rows, so
    the figures went grey on each new block. Counted from its own rows, the
    block takes a few milliseconds.

    So that a busy machine does not fail it, the test compares the best of
    three counts with the best of three scans of the whole file, which a busy
    machine slows too: the block took 3 ms and the scan 17 ms (2026-11-12),
    and the test asks for half. The block must also be inside the 300 ms, a
    hundred times what it takes.
    """
    rows = 1_000_000
    numbers = pl.int_range(rows, eager=True)
    frame = pl.DataFrame({"n": numbers, "x": numbers / 7, "t": numbers.cast(str)})
    shown = parquet(tmp_path, frame)
    columns = ["0", "1", "2"]
    block = [unsorted(500_008, 500_021)]

    def fastest(spans: list[Span] | None) -> float:
        took = []
        for _ in range(3):
            started = time.perf_counter()
            shown.figures(spans, columns)
            took.append(time.perf_counter() - started)
        return min(took)

    figures = shown.figures(block, columns)
    assert (figures.count, figures.sum) == (42, pytest.approx(sum(range(500_008, 500_022)) * 8 / 7))
    took = fastest(block)
    assert took < fastest(None) / 2
    assert took < 0.300


def test_a_column_the_viewer_does_not_have_is_refused(tmp_path: Path):
    with pytest.raises(ValueError, match="no column"):
        view(tmp_path, "a\n1\n").figures(None, ["9"])


def test_the_figures_agree_with_the_text_a_copy_gives(tmp_path: Path):
    shown = view(tmp_path, "name,n,x\nann,1,0.5\n,,\ncy,3,\n,4,1.25\n")
    spans, columns = [unsorted(0, 3)], ["0", "1", "2"]
    copied = cells(shown.copy(spans, columns, header=False))
    filled = [cell for row in copied for cell in row if cell != ""]
    numbers = [float(cell) for row in copied for cell in row[1:] if cell != ""]
    figures = shown.figures(spans, columns)
    assert figures.count == len(filled)
    assert figures.numbers == len(numbers)
    assert figures.sum == pytest.approx(sum(numbers))


# A comparison

KEYED = Profile(column_roles=roles(key=["id"]), rules=LITERAL)


def typed(*rows: tuple[str | None, str | None]) -> Table:
    """A file of an integer ``id`` and an integer ``n``, as a reader finds them."""
    frame = pl.DataFrame(
        {"c0": [row[0] for row in rows], "c1": [row[1] for row in rows]},
        schema={"c0": pl.String, "c1": pl.String},
    )
    return Table(frame=frame.lazy(), headers=("id", "n"), types=("integer", "integer"))


def ten(*changed: int) -> Comparison:
    """Ten keyed rows, ``n`` the row's own number, ten times more on the right where changed."""
    left = typed(*((str(at), str(at)) for at in range(10)))
    right = typed(*((str(at), str(at * 10 if at in changed else at)) for at in range(10)))
    return compare(left, right, KEYED)


def test_a_block_is_counted_on_its_own_side():
    counted = ten(2, 3).figures(WHOLE_FILE, [unsorted(2, 3)], [], ["n"], ["r"])
    assert list(counted) == ["r"]
    assert (counted["r"].count, counted["r"].sum) == (2, "50")


def test_each_side_is_counted_of_its_own_file():
    counted = ten(2).figures(WHOLE_FILE, [unsorted(1, 2)], [], ["id", "n"], ["l", "r"])
    assert (counted["l"].sum, counted["r"].sum) == ("6", "24")


def test_the_missing_side_of_an_orphan_row_is_not_counted():
    comparison = compare(typed(("1", "5"), ("2", "7")), typed(("1", "5")), KEYED)
    counted = comparison.figures(WHOLE_FILE, None, [], ["n"], ["l", "r"])
    assert (counted["l"].count, counted["r"].count) == (2, 1)


def test_a_block_over_an_orphan_row_counts_only_the_side_that_has_it():
    comparison = compare(typed(("1", "5"), ("2", "7"), ("3", "9")), typed(("1", "6")), KEYED)
    counted = comparison.figures(WHOLE_FILE, [unsorted(1, 2)], [], ["id", "n"], ["l", "r"])
    assert (counted["l"].count, counted["l"].sum) == (4, "21")
    assert (counted["r"].count, counted["r"].sum) == (0, None)


def test_each_side_is_counted_at_its_own_decimals():
    def prices(*values: str) -> Table:
        frame = pl.DataFrame({"c0": [str(at) for at in range(len(values))], "c1": list(values)})
        return Table(frame=frame.lazy(), headers=("id", "price"), types=("integer", "float"))

    comparison = compare(prices("1.5", "2.5"), prices("1.125", "2.25"), KEYED)
    counted = comparison.figures(WHOLE_FILE, None, [], ["price"], ["l", "r"])
    assert (counted["l"].decimals, counted["r"].decimals) == (1, 3)
    assert counted["r"].sum == pytest.approx(3.375)


def test_a_closed_collapsed_run_is_not_counted_and_an_opened_one_is():
    comparison = ten(2, 7)
    closed = comparison.figures(Lens(), [unsorted(0, 9)], [], ["n"], ["l"])["l"]
    opened = comparison.figures(Lens(), [unsorted(0, 9)], [(3, 6)], ["n"], ["l"])["l"]
    assert (closed.count, closed.sum) == (2, "9")
    assert (opened.count, opened.sum) == (6, "27")


def test_a_status_switch_that_is_off_leaves_its_rows_out():
    comparison = compare(typed(("1", "5"), ("2", "7")), typed(("1", "6"), ("3", "9")), KEYED)
    changed = Lens(statuses=frozenset({CHANGED}))
    counted = comparison.figures(changed, None, [], ["n"], ["l", "r"])
    assert (counted["l"].sum, counted["r"].sum) == ("5", "6")


def test_a_comparison_s_figures_agree_with_the_text_its_copy_gives():
    comparison = compare(typed(("1", "5"), ("2", None)), typed(("1", "6")), KEYED)
    copied = cells(comparison.copy(WHOLE_FILE, None, [], ["id", "n"], ["l", "r"], header=False))
    counted = comparison.figures(WHOLE_FILE, None, [], ["id", "n"], ["l", "r"])
    left = [cell for row in copied for cell in row[:2] if cell != ""]
    right = [cell for row in copied for cell in row[2:] if cell != ""]
    assert (counted["l"].count, counted["r"].count) == (len(left), len(right))
    assert counted["l"].sum == str(sum(int(cell) for cell in left))


def test_a_column_the_comparison_does_not_have_is_refused():
    with pytest.raises(ValueError, match="no column"):
        ten().figures(WHOLE_FILE, None, [], ["nine"], ["l"])
