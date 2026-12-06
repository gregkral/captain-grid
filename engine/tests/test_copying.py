"""A [[grid selection]] copied: the cells it holds as text a spreadsheet pastes.

Asked as the tab asks it, of a comparison and of a [[viewer]]: these rows, by
these columns, on these sides. What comes back is the text Excel and LibreOffice
take off the clipboard — a tab between cells, a line a row — and the tests read
it back as the cells it holds, never how it was gathered.
"""

import csv
import io
from collections.abc import Iterator
from pathlib import Path

import polars as pl
import pytest

from captain_grid_engine import cache
from captain_grid_engine.compare import compare
from captain_grid_engine.copying import Span
from captain_grid_engine.filtering import Condition
from captain_grid_engine.profile import LITERAL, Profile, roles
from captain_grid_engine.reader import Table, read_typed
from captain_grid_engine.result import ASCENDING, DESCENDING, WHOLE_FILE, Lens, Sorted
from captain_grid_engine.viewer import View

KEYED = Profile(column_roles=roles(key=["id"]), rules=LITERAL)


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    cache.discard()
    yield
    cache.discard()


def table(headers: tuple[str, ...], *rows: tuple[str | None, ...]) -> Table:
    frame = pl.DataFrame(
        {f"c{at}": [row[at] for row in rows] for at in range(len(headers))},
        schema={f"c{at}": pl.String for at in range(len(headers))},
    )
    return Table(frame=frame.lazy(), headers=headers)


def cells(text: str) -> list[list[str]]:
    """The copied text read back as a spreadsheet reads a paste: rows of cells."""
    return list(csv.reader(io.StringIO(text, newline=""), delimiter="\t"))


def ten_rows(*changed: int):
    """Ten keyed rows, identical on both sides but for the ones named."""
    headers = ("id", "name")
    left = table(headers, *((str(at), f"n{at}") for at in range(10)))
    right = table(
        headers,
        *((str(at), f"n{at}x" if at in changed else f"n{at}") for at in range(10)),
    )
    return compare(left, right, KEYED)


def unsorted(first: int, last: int) -> Span:
    return Span(sorted=False, first=first, last=last)


# A comparison


def test_a_block_of_cells_is_its_pane_s_values_without_a_header():
    comparison = ten_rows(2, 3)
    text = comparison.copy(WHOLE_FILE, [unsorted(2, 3)], [], ["name"], ["r"], header=False)
    assert cells(text) == [["n2x"], ["n3x"]]


def test_both_sides_are_copied_side_by_side_left_first():
    comparison = ten_rows(2)
    text = comparison.copy(
        WHOLE_FILE, [unsorted(2, 2)], [], ["id", "name"], ["l", "r"], header=True
    )
    assert cells(text) == [["id", "name", "id", "name"], ["2", "n2", "2", "n2x"]]


def test_each_row_ends_as_a_spreadsheet_ends_it():
    comparison = ten_rows()
    text = comparison.copy(WHOLE_FILE, [unsorted(0, 1)], [], ["name"], ["l"], header=False)
    assert text == "n0\r\nn1\r\n"


def test_every_row_the_lens_shows_is_copied_when_no_rows_are_named():
    comparison = ten_rows(2, 7)
    text = comparison.copy(Lens(), None, [], ["name"], ["r"], header=False)
    assert cells(text) == [["n2x"], ["n7x"]]


def test_rows_a_collapsed_run_hides_are_left_out_of_a_range():
    comparison = ten_rows(2, 7)
    text = comparison.copy(Lens(), [unsorted(0, 9)], [], ["name"], ["l"], header=False)
    assert cells(text) == [["n2"], ["n7"]]


def test_the_rows_of_a_run_opened_in_place_are_copied_in_their_place():
    comparison = ten_rows(2, 7)
    text = comparison.copy(Lens(), [unsorted(0, 9)], [(3, 6)], ["name"], ["l"], header=False)
    assert cells(text) == [["n2"], ["n3"], ["n4"], ["n5"], ["n6"], ["n7"]]


def test_rows_are_copied_in_the_order_a_sort_draws_them():
    comparison = ten_rows()
    by_name = Lens(statuses=WHOLE_FILE.statuses, sort=(Sorted("name", DESCENDING),))
    text = comparison.copy(by_name, [unsorted(1, 3)], [], ["name"], ["l"], header=False)
    assert cells(text) == [["n3"], ["n2"], ["n1"]]


def test_a_range_made_under_a_sort_is_of_the_sort_s_places():
    comparison = ten_rows()
    by_name = Lens(statuses=WHOLE_FILE.statuses, sort=(Sorted("name", DESCENDING),))
    places = Span(sorted=True, first=0, last=1)
    text = comparison.copy(by_name, [places], [], ["name"], ["l"], header=False)
    assert cells(text) == [["n9"], ["n8"]]


def test_a_row_only_one_file_has_is_blank_on_the_other_side():
    left = table(("id", "name"), ("1", "a"), ("2", "b"))
    right = table(("id", "name"), ("1", "a"))
    comparison = compare(left, right, KEYED)
    text = comparison.copy(WHOLE_FILE, None, [], ["name"], ["l", "r"], header=False)
    assert cells(text) == [["a", "a"], ["b", ""]]


def test_a_number_is_copied_without_its_groups_from_both_sides():
    headers = ("id", "count")
    left = Table(
        frame=table(headers, ("1", "897987987")).frame,
        headers=headers,
        types=("integer", "integer"),
    )
    right = Table(
        frame=table(headers, ("1", "-1234.5")).frame, headers=headers, types=("integer", "float")
    )
    comparison = compare(left, right, KEYED)
    text = comparison.copy(WHOLE_FILE, None, [], ["count"], ["l", "r"], header=False)
    assert cells(text) == [["897987987", "-1234.5"]]


def test_an_empty_cell_is_written_as_nothing_between_its_tabs():
    left = table(("id", "name"), ("1", "a"), ("2", "b"))
    right = table(("id", "name"), ("1", "a"))
    comparison = compare(left, right, KEYED)
    text = comparison.copy(
        WHOLE_FILE, [unsorted(1, 1)], [], ["id", "name"], ["r", "l"], header=False
    )
    assert text == "\t\t2\tb\r\n"


def test_each_side_s_header_is_its_own_file_s_name_for_the_column():
    left = table(("id", "Name"), ("1", "a"))
    right = table(("id", "name"), ("1", "a"))
    comparison = compare(left, right, Profile(column_roles=roles(key=["id"]), rules=LITERAL))
    keys = [column.key for column in comparison.columns]
    text = comparison.copy(WHOLE_FILE, None, [], keys, ["l", "r"], header=True)
    assert cells(text)[0] == ["id", "Name", "id", "name"]


def test_a_value_holding_a_tab_or_a_line_is_quoted_as_a_spreadsheet_reads_it():
    left = table(("id", "note"), ("1", "a\tb"), ("2", "two\nlines"), ("3", 'say "hi"'))
    comparison = compare(left, left, KEYED)
    text = comparison.copy(WHOLE_FILE, None, [], ["note"], ["l"], header=False)
    assert cells(text) == [["a\tb"], ["two\nlines"], ['say "hi"']]


def test_a_cell_is_copied_as_the_grid_draws_it():
    headers = ("id", "day")
    left = Table(
        frame=table(headers, ("1", "2024-01-05 00:00:00")).frame,
        headers=headers,
        types=("integer", "date"),
    )
    comparison = compare(left, left, KEYED)
    text = comparison.copy(WHOLE_FILE, None, [], ["day"], ["l"], header=False)
    assert cells(text) == [["2024-01-05"]]


def test_no_column_is_nothing_to_copy():
    assert ten_rows().copy(WHOLE_FILE, None, [], [], ["l"], header=True) == ""


def test_a_column_the_comparison_does_not_have_is_refused():
    with pytest.raises(ValueError, match="no column"):
        ten_rows().copy(WHOLE_FILE, None, [], ["nine"], ["l"], header=False)


# A viewer


def viewer(tmp_path: Path) -> View:
    path = tmp_path / "people.csv"
    path.write_text("name,age\nann,30\nbob,\ncy,25\ndee,41\n", encoding="utf-8")
    return View(read_typed(path))


def test_a_viewer_s_rows_are_its_source_s_row_numbers(tmp_path: Path):
    text = viewer(tmp_path).copy([unsorted(1, 2)], ["0", "1"], header=False)
    assert cells(text) == [["bob", ""], ["cy", "25"]]


def test_a_viewer_copies_a_number_without_its_groups(tmp_path: Path):
    path = tmp_path / "n.csv"
    path.write_text("n,x\n897987987,-1234.5\n", encoding="utf-8")
    text = View(read_typed(path)).copy(None, ["0", "1"], header=False)
    assert cells(text) == [["897987987", "-1234.5"]]


def test_a_viewer_s_header_is_the_source_s_names(tmp_path: Path):
    text = viewer(tmp_path).copy([unsorted(0, 0)], ["1"], header=True)
    assert cells(text) == [["age"], ["30"]]


def test_a_viewer_s_whole_column_is_every_row_the_filter_lets_through(tmp_path: Path):
    shown = viewer(tmp_path)
    over = Condition("1", ">", 26)
    text = shown.copy(None, ["0"], header=False, filter=over)
    assert cells(text) == [["ann"], ["dee"]]


def test_a_viewer_s_range_under_a_sort_is_of_the_sort_s_places(tmp_path: Path):
    shown = viewer(tmp_path)
    by_age = (Sorted("1", ASCENDING),)
    text = shown.copy([Span(sorted=True, first=0, last=1)], ["0"], header=False, sort=by_age)
    assert cells(text) == [["cy"], ["ann"]]
