"""[[Save as]]: the file holds what the grid shows, as data.

Asked as the tab asks it, of a [[viewer]] and of one file of a comparison: the
rows the lens shows, in its order, by the columns on screen, in a format. Each
test reads the written file back with polars and checks its rows, columns,
types and order, never how it was written.
"""

from collections.abc import Iterator, Sequence
from datetime import UTC, date, datetime
from pathlib import Path

import openpyxl
import polars as pl
import pytest
import xlsxwriter

from captain_grid_engine import cache
from captain_grid_engine.compare import compare
from captain_grid_engine.errors import CANCELLED, INTERNAL, EngineError
from captain_grid_engine.filtering import Condition, Node
from captain_grid_engine.profile import LITERAL, Profile, Rules, roles
from captain_grid_engine.reader import read_table, read_typed
from captain_grid_engine.result import (
    ADDED,
    CHANGED,
    DESCENDING,
    REMOVED,
    UNCHANGED,
    WHOLE_FILE,
    Filtered,
    Lens,
    Sorted,
)
from captain_grid_engine.saving import CSV, EXCEL_ROWS, PARQUET, XLSX, Saving, write, written_names
from captain_grid_engine.viewer import View

KEYED = Profile(column_roles=roles(key=["id"]), rules=LITERAL)


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    cache.discard()
    yield
    cache.discard()


def people(tmp_path: Path) -> View:
    path = tmp_path / "people.csv"
    path.write_text(
        "name,age,born\nann,30,1994-02-01\nbob,,1990-07-15\ncy,25,1999-12-31\ndee,41,1983-05-09\n",
        encoding="utf-8",
    )
    return View(read_typed(path))


def saved(
    view: View,
    tmp_path: Path,
    format: str = PARQUET,
    *,
    columns: Sequence[str] | None = None,
    sort: tuple[Sorted, ...] = (),
    filter: Node | None = None,
) -> pl.DataFrame:
    path = tmp_path / f"out.{format}"
    keys = [column.key for column in view.columns] if columns is None else columns
    plan = view.saving(keys, sort, filter)
    assert write(plan, format, path) == plan.rows
    return pl.read_parquet(path) if format == PARQUET else pl.read_csv(path, try_parse_dates=True)


# A viewer


def test_a_viewer_saves_every_row_at_its_column_type(tmp_path: Path) -> None:
    frame = saved(people(tmp_path), tmp_path)
    assert frame.columns == ["name", "age", "born"]
    assert frame.schema["age"] == pl.Int64
    assert frame.schema["born"] == pl.Date
    assert frame.get_column("name").to_list() == ["ann", "bob", "cy", "dee"]
    assert frame.get_column("age").to_list() == [30, None, 25, 41]


def test_a_viewer_saves_only_the_rows_the_filter_lets_through(tmp_path: Path) -> None:
    frame = saved(people(tmp_path), tmp_path, filter=Condition("1", ">", 26))
    assert frame.get_column("name").to_list() == ["ann", "dee"]


def test_a_viewer_saves_the_rows_in_the_order_of_its_sort(tmp_path: Path) -> None:
    frame = saved(people(tmp_path), tmp_path, sort=(Sorted("1", DESCENDING),))
    assert frame.get_column("name").to_list() == ["dee", "ann", "cy", "bob"]


def test_a_sort_orders_the_rows_a_filter_lets_through(tmp_path: Path) -> None:
    frame = saved(
        people(tmp_path),
        tmp_path,
        sort=(Sorted("1", DESCENDING),),
        filter=Condition("1", ">", 26),
    )
    assert frame.get_column("name").to_list() == ["dee", "ann"]


def test_a_viewer_saves_the_columns_on_screen_in_their_order_a_hidden_one_out(
    tmp_path: Path,
) -> None:
    frame = saved(people(tmp_path), tmp_path, columns=["2", "0"])
    assert frame.columns == ["born", "name"]


def test_a_column_the_viewer_does_not_have_is_refused(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="no column"):
        people(tmp_path).saving(["9"])


def test_a_csv_is_comma_separated_utf8_with_a_header_and_iso_dates(tmp_path: Path) -> None:
    view = people(tmp_path)
    path = tmp_path / "out.csv"
    write(view.saving(["0", "1", "2"]), CSV, path)
    raw = path.read_bytes()
    assert not raw.startswith(b"\xef\xbb\xbf")
    assert raw.decode("utf-8").splitlines() == [
        "name,age,born",
        "ann,30,1994-02-01",
        "bob,,1990-07-15",
        "cy,25,1999-12-31",
        "dee,41,1983-05-09",
    ]


def test_a_csv_writes_a_number_with_no_thousands_separator(tmp_path: Path) -> None:
    source = tmp_path / "money.parquet"
    pl.DataFrame({"cost": [1249.0, 1234567.5]}).write_parquet(source)
    path = tmp_path / "out.csv"
    write(View(read_typed(source)).saving(["0"]), CSV, path)
    assert path.read_text(encoding="utf-8").splitlines() == ["cost", "1249.0", "1234567.5"]


def test_a_nested_column_is_json_text_in_a_csv_and_keeps_its_type_in_parquet(
    tmp_path: Path,
) -> None:
    source = tmp_path / "nested.parquet"
    pl.DataFrame({"id": [1, 2], "tags": [["a", "b"], []]}).write_parquet(source)
    view = View(read_typed(source))
    csv = tmp_path / "out.csv"
    write(view.saving(["0", "1"]), CSV, csv)
    assert pl.read_csv(csv).get_column("tags").to_list() == ['["a","b"]', "[]"]
    parquet = tmp_path / "out.parquet"
    write(view.saving(["0", "1"]), PARQUET, parquet)
    assert pl.read_parquet(parquet).schema["tags"] == pl.List(pl.String)


def test_a_duplicate_column_name_is_written_with_its_number(tmp_path: Path) -> None:
    path = tmp_path / "twice.csv"
    path.write_text("code,code,code\n1,2,3\n", encoding="utf-8")
    view = View(read_typed(path))
    plan = view.saving(["0", "1", "2"])
    assert plan.renamed == (("code", "code#2"), ("code", "code#3"))
    frame = saved(view, tmp_path)
    assert frame.columns == ["code", "code#2", "code#3"]


def test_a_number_already_taken_is_passed_over() -> None:
    assert written_names(["a", "a#2", "a"]) == ("a", "a#2", "a#3")


@pytest.mark.parametrize("format", [CSV, XLSX, PARQUET])
def test_a_name_that_differs_only_in_case_is_written_with_its_number(
    tmp_path: Path, format: str
) -> None:
    # An Excel table refuses two headers that differ only in case, and polars
    # then writes the header row with no rows under it.
    path = tmp_path / "cased.csv"
    path.write_text("price,PRICE\n1,2\n3,4\n", encoding="utf-8")
    view = View(read_typed(path))
    plan = view.saving(["0", "1"])
    assert plan.renamed == (("PRICE", "PRICE#2"),)
    out = tmp_path / f"out.{format}"
    write(plan, format, out)
    frame = {CSV: pl.read_csv, XLSX: pl.read_excel, PARQUET: pl.read_parquet}[format](out)
    assert frame.rows() == [(1, 2), (3, 4)]
    assert frame.columns == ["price", "PRICE#2"]


def test_a_number_taken_in_another_case_is_passed_over() -> None:
    assert written_names(["A#2", "a", "A"]) == ("A#2", "a", "A#3")


def test_one_file_of_a_comparison_with_a_name_in_two_cases_saves_its_rows_to_excel(
    tmp_path: Path,
) -> None:
    left = tmp_path / "left.csv"
    left.write_text("id,price\n1,10\n2,20\n", encoding="utf-8")
    right = tmp_path / "right.csv"
    right.write_text("id,price,PRICE\n1,10,11\n2,20,21\n", encoding="utf-8")
    comparison = compare(read_table(left), read_table(right), KEYED)
    keys = [column.key for column in comparison.columns]
    path = tmp_path / "right.xlsx"
    write(comparison.saving(WHOLE_FILE, (), keys, "r"), XLSX, path)
    frame = pl.read_excel(path)
    assert frame.columns == ["id", "price", "PRICE#2"]
    assert frame.rows() == [(1, 10, 11), (2, 20, 21)]


# One file of a comparison


def pair(tmp_path: Path, extra: bool) -> tuple[Path, Path]:
    """Rows 1 and 3 unchanged, 2 changed, 4 removed and 5 added; and on the right
    a column ``extra`` where ``extra`` is asked for, which changes every pair."""
    left = tmp_path / "left.csv"
    left.write_text("id,name,price\n1,ann,1.5\n2,bob,2.5\n3,cy,3.5\n4,dee,4.5\n", encoding="utf-8")
    right = tmp_path / "right.csv"
    rows = ["id,name,price", "1,ann,1.5", "2,bobby,2.5", "3,cy,3.5", "5,eve,5.5"]
    if extra:
        rows = [
            f"{row},{tail}" for row, tail in zip(rows, ["extra", "x", "y", "z", "w"], strict=True)
        ]
    right.write_text("\n".join(rows) + "\n", encoding="utf-8")
    return left, right


def compared(tmp_path: Path, extra: bool = False):
    left, right = pair(tmp_path, extra)
    return compare(read_table(left), read_table(right), KEYED)


def side_saved(
    tmp_path: Path, lens: Lens, side: str, opened=(), columns=None, extra=False
) -> pl.DataFrame:
    comparison = compared(tmp_path, extra)
    keys = columns or [column.key for column in comparison.columns]
    plan = comparison.saving(lens, opened, keys, side)
    path = tmp_path / "side.parquet"
    write(plan, PARQUET, path)
    return pl.read_parquet(path)


def test_one_file_of_a_comparison_has_its_own_columns_and_types(tmp_path: Path) -> None:
    frame = side_saved(tmp_path, WHOLE_FILE, "l")
    assert frame.columns == ["id", "name", "price"]
    assert frame.schema["price"] == pl.Float64
    assert frame.get_column("id").to_list() == [1, 2, 3, 4]
    right = side_saved(tmp_path, WHOLE_FILE, "r", extra=True)
    assert right.columns == ["id", "name", "price", "extra"]
    assert right.get_column("id").to_list() == [1, 2, 3, 5]


def test_a_status_switch_that_is_off_keeps_its_rows_out(tmp_path: Path) -> None:
    differences = Lens(statuses=frozenset({CHANGED, ADDED, REMOVED}))
    assert side_saved(tmp_path, differences, "l").get_column("id").to_list() == [2, 4]
    assert side_saved(tmp_path, differences, "r").get_column("id").to_list() == [2, 5]


def test_the_rows_of_a_run_opened_in_place_go_in(tmp_path: Path) -> None:
    differences = Lens(statuses=frozenset({CHANGED, ADDED, REMOVED}))
    frame = side_saved(tmp_path, differences, "l", opened=[(2, 2)])
    assert frame.get_column("id").to_list() == [2, 3, 4]


def test_a_pressed_column_count_keeps_only_its_rows(tmp_path: Path) -> None:
    pressed = Lens(statuses=WHOLE_FILE.statuses, filter=(Filtered("name", CHANGED),))
    assert side_saved(tmp_path, pressed, "l").get_column("id").to_list() == [2]


def test_one_file_s_rows_follow_the_sort(tmp_path: Path) -> None:
    by_id = Lens(statuses=WHOLE_FILE.statuses, sort=(Sorted("id", DESCENDING),))
    assert side_saved(tmp_path, by_id, "l").get_column("id").to_list() == [4, 3, 2, 1]


def test_one_file_leaves_a_hidden_column_out(tmp_path: Path) -> None:
    frame = side_saved(tmp_path, WHOLE_FILE, "r", columns=["extra", "name"], extra=True)
    assert frame.columns == ["extra", "name"]


def test_a_comparison_counts_the_rows_each_file_would_save_and_their_statuses(
    tmp_path: Path,
) -> None:
    comparison = compared(tmp_path)
    keys = [column.key for column in comparison.columns]
    differences = Lens(statuses=frozenset({CHANGED, ADDED, REMOVED}))
    assert comparison.saving(differences, (), keys, "l").rows == 2
    assert comparison.saving(differences, (), keys, "r").rows == 2
    assert comparison.shown_statuses(differences, ()) == {
        CHANGED: 1,
        ADDED: 1,
        REMOVED: 1,
        UNCHANGED: 0,
    }


# Writing


def test_a_cancelled_save_leaves_no_file(tmp_path: Path) -> None:
    path = tmp_path / "out.csv"
    with pytest.raises(EngineError) as raised:
        write(people(tmp_path).saving(["0"]), CSV, path, cancelled=lambda: True)
    assert raised.value.code == CANCELLED
    assert list(tmp_path.glob("out*")) == []
    assert [one.name for one in tmp_path.iterdir() if one.name.startswith(".")] == []


def long_plan(rows: int) -> Saving:
    """A plan of ``rows`` rows, more than polars writes in one batch, in an order a sort gives."""
    frame = pl.LazyFrame({"n": pl.int_range(rows, eager=True).reverse()}).sort("n")
    return Saving(frame=frame, rows=rows)


@pytest.mark.parametrize("format", [CSV, PARQUET, XLSX])
def test_a_save_reports_the_rows_written_as_it_goes(tmp_path: Path, format: str) -> None:
    rows = 250_000
    reports: list[int] = []
    path = tmp_path / f"out.{format}"
    assert write(long_plan(rows), format, path, report=reports.append) == rows
    assert len(reports) > 1
    assert reports == sorted(reports)
    assert reports[-1] == rows
    if format != XLSX:
        read = pl.read_parquet(path) if format == PARQUET else pl.read_csv(path)
        assert read.get_column("n").to_list() == list(range(rows))


@pytest.mark.parametrize("format", [CSV, PARQUET, XLSX])
def test_a_cancel_during_the_write_stops_it_and_leaves_no_file(tmp_path: Path, format: str) -> None:
    reports: list[int] = []
    with pytest.raises(EngineError) as raised:
        write(
            long_plan(250_000),
            format,
            tmp_path / f"out.{format}",
            cancelled=lambda: bool(reports),
            report=reports.append,
        )
    assert raised.value.code == CANCELLED
    assert raised.value.message == f"The save to out.{format} was cancelled."
    assert reports[-1] < 250_000
    assert list(tmp_path.iterdir()) == []


def test_a_save_writes_over_a_file_the_user_chose_to_replace(tmp_path: Path) -> None:
    path = tmp_path / "out.csv"
    path.write_text("old\n", encoding="utf-8")
    write(people(tmp_path).saving(["0"]), CSV, path)
    assert path.read_text(encoding="utf-8").splitlines()[0] == "name"


def test_a_save_that_fails_says_why_in_plain_words_and_leaves_no_file(tmp_path: Path) -> None:
    path = tmp_path / "no-such-folder" / "out.csv"
    with pytest.raises(EngineError) as raised:
        write(people(tmp_path).saving(["0"]), CSV, path)
    assert raised.value.code == INTERNAL
    assert "no-such-folder" in raised.value.message
    assert not path.exists()


def test_a_save_over_the_file_the_tab_shows_is_refused(tmp_path: Path) -> None:
    view = people(tmp_path)
    with pytest.raises(ValueError, match="the file the tab shows"):
        write(view.saving(["0"]), CSV, tmp_path / "people.csv")
    assert (tmp_path / "people.csv").read_text(encoding="utf-8").startswith("name,age")


def test_a_date_stays_a_date(tmp_path: Path) -> None:
    frame = saved(people(tmp_path), tmp_path)
    assert frame.get_column("born").to_list()[0] == date(1994, 2, 1)


# The difference file


FILES = {"l": "left.csv", "r": "right.csv"}


def difference_saved(
    tmp_path: Path, lens: Lens, opened=(), columns=None, extra=False, format=PARQUET
) -> pl.DataFrame:
    comparison = compared(tmp_path, extra)
    keys = columns or [column.key for column in comparison.columns]
    plan = comparison.difference(lens, opened, keys, FILES)
    path = tmp_path / f"difference.{format}"
    assert write(plan, format, path) == plan.rows
    return pl.read_parquet(path) if format == PARQUET else pl.read_csv(path)


def test_a_changed_pair_is_two_lines_left_over_right_and_an_orphan_one(tmp_path: Path) -> None:
    frame = difference_saved(tmp_path, WHOLE_FILE)
    assert frame.columns == ["_change", "_file", "_columns", "id", "name", "price"]
    assert frame.rows() == [
        (UNCHANGED, "left.csv", None, 1, "ann", 1.5),
        (UNCHANGED, "right.csv", None, 1, "ann", 1.5),
        (CHANGED, "left.csv", "name", 2, "bob", 2.5),
        (CHANGED, "right.csv", "name", 2, "bobby", 2.5),
        (UNCHANGED, "left.csv", None, 3, "cy", 3.5),
        (UNCHANGED, "right.csv", None, 3, "cy", 3.5),
        (REMOVED, "left.csv", None, 4, "dee", 4.5),
        (ADDED, "right.csv", None, 5, "eve", 5.5),
    ]
    assert frame.schema["price"] == pl.Float64


def mixed(tmp_path: Path):
    """``Name`` on the left is ``name`` on the right; ``price`` is text on the left and
    a number on the right; ``extra`` is only on the right."""
    left = tmp_path / "left.csv"
    left.write_text("id,Name,price\n1,ann,1.5\n2,bob,gg\n", encoding="utf-8")
    right = tmp_path / "right.csv"
    right.write_text("id,name,price,extra\n1,ann,1.5,x\n2,bobby,2.5,y\n", encoding="utf-8")
    return compare(read_table(left), read_table(right), KEYED)


def test_a_type_that_differs_is_text_a_one_sided_column_is_empty_and_the_left_names(
    tmp_path: Path,
) -> None:
    comparison = mixed(tmp_path)
    keys = [column.key for column in comparison.columns]
    plan = comparison.difference(WHOLE_FILE, (), keys, FILES)
    assert plan.as_text == ("price",)
    path = tmp_path / "difference.parquet"
    write(plan, PARQUET, path)
    frame = pl.read_parquet(path)
    assert frame.columns == ["_change", "_file", "_columns", "id", "Name", "price", "extra"]
    assert frame.schema["price"] == pl.String
    assert frame.schema["extra"] == pl.String
    assert frame.schema["id"] == pl.Int64
    assert frame.select("_file", "Name", "price", "extra").rows() == [
        ("left.csv", "ann", "1.5", None),
        ("right.csv", "ann", "1.5", "x"),
        ("left.csv", "bob", "gg", None),
        ("right.csv", "bobby", "2.5", "y"),
    ]


def test_columns_names_every_differing_column_written_unimportant_ones_too(
    tmp_path: Path,
) -> None:
    left, right = pair(tmp_path, extra=False)
    right.write_text(
        "id,name,price\n1,ann,1.5\n2,bobby,2.75\n3,cy,3.5\n5,eve,5.5\n", encoding="utf-8"
    )
    profile = Profile(column_roles=roles(key=["id"], ignored=["price"]), rules=LITERAL)
    comparison = compare(read_table(left), read_table(right), profile)
    keys = [column.key for column in comparison.columns]
    path = tmp_path / "difference.parquet"
    write(comparison.difference(WHOLE_FILE, (), keys, FILES), PARQUET, path)
    assert pl.read_parquet(path).get_column("_columns").to_list()[2:4] == ["name, price"] * 2
    write(comparison.difference(WHOLE_FILE, (), ["price", "id"], FILES), PARQUET, path)
    assert pl.read_parquet(path).get_column("_columns").to_list()[2:4] == ["price"] * 2


def test_a_status_switch_that_is_off_keeps_its_rows_out_of_the_difference_file(
    tmp_path: Path,
) -> None:
    differences = Lens(statuses=frozenset({CHANGED, ADDED, REMOVED}))
    frame = difference_saved(tmp_path, differences)
    assert frame.select("_change", "id").rows() == [
        (CHANGED, 2),
        (CHANGED, 2),
        (REMOVED, 4),
        (ADDED, 5),
    ]


def test_a_collapsed_run_stays_out_and_one_opened_in_place_goes_in(tmp_path: Path) -> None:
    differences = Lens(statuses=frozenset({CHANGED, ADDED, REMOVED}))
    frame = difference_saved(tmp_path, differences, opened=[(2, 2)])
    assert frame.get_column("id").to_list() == [2, 2, 3, 3, 4, 5]


def test_a_pressed_column_count_keeps_only_its_pairs(tmp_path: Path) -> None:
    pressed = Lens(statuses=WHOLE_FILE.statuses, filter=(Filtered("name", CHANGED),))
    assert difference_saved(tmp_path, pressed).get_column("id").to_list() == [2, 2]


def test_the_difference_file_follows_the_sort_and_leaves_a_hidden_column_out(
    tmp_path: Path,
) -> None:
    by_id = Lens(statuses=WHOLE_FILE.statuses, sort=(Sorted("id", DESCENDING),))
    frame = difference_saved(tmp_path, by_id, columns=["name", "id"])
    assert frame.columns == ["_change", "_file", "_columns", "name", "id"]
    assert frame.get_column("id").to_list() == [5, 4, 3, 3, 2, 2, 1, 1]


def test_a_data_column_named_as_the_difference_file_s_own_is_numbered(tmp_path: Path) -> None:
    left = tmp_path / "left.csv"
    left.write_text("id,_change\n1,a\n", encoding="utf-8")
    right = tmp_path / "right.csv"
    right.write_text("id,_change\n1,b\n", encoding="utf-8")
    comparison = compare(read_table(left), read_table(right), KEYED)
    plan = comparison.difference(WHOLE_FILE, (), ["id", "_change"], FILES)
    assert plan.renamed == (("_change", "_change#2"),)
    path = tmp_path / "difference.parquet"
    write(plan, PARQUET, path)
    assert pl.read_parquet(path).rows() == [
        (CHANGED, "left.csv", "_change#2", 1, "a"),
        (CHANGED, "right.csv", "_change#2", 1, "b"),
    ]


def test_the_difference_file_as_csv(tmp_path: Path) -> None:
    differences = Lens(statuses=frozenset({CHANGED, ADDED, REMOVED}))
    comparison = compared(tmp_path, False)
    keys = [column.key for column in comparison.columns]
    path = tmp_path / "difference.csv"
    write(comparison.difference(differences, (), keys, FILES), CSV, path)
    assert path.read_text(encoding="utf-8") == (
        "_change,_file,_columns,id,name,price\n"
        "changed,left.csv,name,2,bob,2.5\n"
        "changed,right.csv,name,2,bobby,2.5\n"
        "removed,left.csv,,4,dee,4.5\n"
        "added,right.csv,,5,eve,5.5\n"
    )


def test_a_difference_file_counts_its_lines_and_is_never_written_over_a_source(
    tmp_path: Path,
) -> None:
    comparison = compared(tmp_path, False)
    keys = [column.key for column in comparison.columns]
    plan = comparison.difference(WHOLE_FILE, (), keys, FILES)
    assert plan.rows == 8
    with pytest.raises(ValueError, match="the file the tab shows"):
        write(plan, CSV, tmp_path / "right.csv")


# Excel


def excel(plan: Saving, tmp_path: Path) -> tuple[Path, pl.DataFrame]:
    path = tmp_path / "out.xlsx"
    assert write(plan, XLSX, path) == plan.rows
    return path, pl.read_excel(path, sheet_name=openpyxl.load_workbook(path).sheetnames[0])


def test_an_excel_file_keeps_each_value_at_its_type(tmp_path: Path) -> None:
    source = tmp_path / "typed.parquet"
    pl.DataFrame(
        {
            "n": [1, None],
            "x": [1.5, 2.5],
            "d": [date(2020, 1, 2), None],
            "t": [datetime(2020, 1, 2, 3, 4, 5, tzinfo=UTC), None],
            "s": ["a", "b"],
            "b": [True, False],
        }
    ).write_parquet(source)
    _, frame = excel(View(read_typed(source)).saving(["0", "1", "2", "3", "4", "5"]), tmp_path)
    assert frame.get_column("n").to_list() == [1, None]
    assert frame.schema["x"] == pl.Float64
    assert frame.schema["d"] == pl.Date
    assert frame.get_column("d").to_list() == [date(2020, 1, 2), None]
    assert frame.schema["t"] == pl.Datetime
    assert frame.get_column("s").to_list() == ["a", "b"]
    assert frame.get_column("b").to_list() == [True, False]


def test_a_nested_column_is_json_text_in_excel(tmp_path: Path) -> None:
    source = tmp_path / "nested.parquet"
    pl.DataFrame({"id": [1, 2], "tags": [["a", "b"], []]}).write_parquet(source)
    _, frame = excel(View(read_typed(source)).saving(["0", "1"]), tmp_path)
    assert frame.get_column("tags").to_list() == ['["a","b"]', "[]"]


def test_an_excel_file_freezes_its_first_row_and_turns_the_column_filters_on(
    tmp_path: Path,
) -> None:
    path, _ = excel(people(tmp_path).saving(["0", "1", "2"]), tmp_path)
    sheet = openpyxl.load_workbook(path).worksheets[0]
    assert sheet.freeze_panes == "A2"
    (table,) = sheet.tables.values()
    assert table.ref == "A1:C5"
    assert table.autoFilter is not None


def test_an_excel_sheet_is_named_data_for_a_source_with_no_sheets(tmp_path: Path) -> None:
    path, _ = excel(people(tmp_path).saving(["0"]), tmp_path)
    assert openpyxl.load_workbook(path).sheetnames == ["data"]


def workbook(path: Path, sheet: str, rows: list[tuple[int, str]]) -> Path:
    with xlsxwriter.Workbook(path) as book:
        page = book.add_worksheet(sheet)
        page.write_row(0, 0, ["id", "name"])
        for at, row in enumerate(rows, start=1):
            page.write_row(at, 0, row)
    return path


def test_an_excel_sheet_takes_the_name_of_the_source_sheet(tmp_path: Path) -> None:
    source = workbook(tmp_path / "in.xlsx", "Orders", [(1, "a"), (2, "b")])
    path, frame = excel(View(read_typed(source)).saving(["0", "1"]), tmp_path)
    assert openpyxl.load_workbook(path).sheetnames == ["Orders"]
    assert frame.get_column("id").to_list() == [1, 2]


def test_one_file_of_a_comparison_takes_that_file_s_sheet_name(tmp_path: Path) -> None:
    left = workbook(tmp_path / "left.xlsx", "Q1", [(1, "a"), (2, "b")])
    right = workbook(tmp_path / "right.xlsx", "Q2", [(1, "a"), (3, "c")])
    comparison = compare(read_table(left), read_table(right), KEYED)
    keys = [column.key for column in comparison.columns]
    for side, sheet in (("l", "Q1"), ("r", "Q2")):
        out = tmp_path / f"{side}.xlsx"
        write(comparison.saving(WHOLE_FILE, (), keys, side), XLSX, out)
        assert openpyxl.load_workbook(out).sheetnames == [sheet]


def test_excel_is_refused_for_more_rows_than_a_sheet_holds(tmp_path: Path) -> None:
    plan = people(tmp_path).saving(["0"])
    too_many = Saving(frame=plan.frame, rows=EXCEL_ROWS + 1)
    with pytest.raises(ValueError, match="1,048,575 rows"):
        write(too_many, XLSX, tmp_path / "out.xlsx")
    assert list(tmp_path.glob("out*")) == []
    assert (
        write(Saving(frame=plan.frame, rows=EXCEL_ROWS), XLSX, tmp_path / "ok.xlsx") == EXCEL_ROWS
    )


def test_a_cancelled_excel_save_leaves_no_file(tmp_path: Path) -> None:
    with pytest.raises(EngineError) as raised:
        write(people(tmp_path).saving(["0"]), XLSX, tmp_path / "out.xlsx", cancelled=lambda: True)
    assert raised.value.code == CANCELLED
    assert [one.name for one in tmp_path.iterdir() if one.name.startswith(".")] == []


# The difference file in Excel


def tiered(tmp_path: Path):
    """Row 1 differs only in case (unimportant), row 2 in ``name`` (changed) and in
    ``city``'s case, row 3 is removed and row 4 added. ``price`` is ignored and
    differs in row 1."""
    left = tmp_path / "left.csv"
    left.write_text(
        "id,name,city,price\n1,ann,oslo,1\n2,bob,rome,2\n3,cy,bonn,3\n", encoding="utf-8"
    )
    right = tmp_path / "right.csv"
    right.write_text(
        "id,name,city,price\n1,Ann,oslo,9\n2,bobby,Rome,2\n4,dee,lima,4\n", encoding="utf-8"
    )
    rules = Rules(whitespace=False, blank_kinds=False, date_format=False, case_only=True)
    profile = Profile(column_roles=roles(key=["id"], ignored=["price"]), rules=rules)
    return compare(read_table(left), read_table(right), profile)


def difference_excel(tmp_path: Path):
    comparison = tiered(tmp_path)
    keys = [column.key for column in comparison.columns]
    path = tmp_path / "difference.xlsx"
    plan = comparison.difference(WHOLE_FILE, (), keys, FILES)
    assert write(plan, XLSX, path) == plan.rows == 6
    return path, openpyxl.load_workbook(path).worksheets[0]


def test_the_difference_file_s_sheet_is_named_difference_with_its_first_row_frozen_and_filters(
    tmp_path: Path,
) -> None:
    path, sheet = difference_excel(tmp_path)
    assert openpyxl.load_workbook(path).sheetnames == ["difference"]
    assert sheet.freeze_panes == "A2"
    (table,) = sheet.tables.values()
    assert table.autoFilter is not None
    assert table.ref == "A1:H7"


def test_excel_holds_the_difference_file_s_columns_and_one_hidden_of_the_unimportant_ones(
    tmp_path: Path,
) -> None:
    path, sheet = difference_excel(tmp_path)
    frame = pl.read_excel(path, sheet_name="difference")
    assert frame.columns == [
        "_change",
        "_file",
        "_columns",
        "id",
        "name",
        "city",
        "price",
        "_unimportant",
    ]
    assert frame.select("_change", "_columns", "_unimportant").rows() == [
        (UNCHANGED, "name, price", "name, price"),
        (UNCHANGED, "name, price", "name, price"),
        (CHANGED, "name, city", "city"),
        (CHANGED, "name, city", "city"),
        (REMOVED, None, None),
        (ADDED, None, None),
    ]
    assert sheet.column_dimensions["H"].hidden


def rules_of(sheet) -> list[tuple[str, str, str | None, tuple[str, str] | None, bool]]:
    """Each conditional format: its cells, its formula, its fill, its underline's style
    and colour, and whether it stops the rules after it."""
    found = []
    for formatting in sheet.conditional_formatting:
        for rule in formatting.rules:
            fill = rule.dxf.fill
            border = rule.dxf.border
            found.append(
                (
                    str(formatting.sqref),
                    rule.formula[0],
                    fill.bgColor.rgb if fill is not None else None,
                    (border.bottom.style, border.bottom.color.rgb) if border is not None else None,
                    bool(rule.stopIfTrue),
                )
            )
    return sorted(found, key=lambda one: one[1])


def test_excel_colours_the_difference_file_as_the_grid_does(tmp_path: Path) -> None:
    _, sheet = difference_excel(tmp_path)
    found = {
        formula: (cells, fill, line, stops) for cells, formula, fill, line, stops in rules_of(sheet)
    }
    in_columns = 'ISNUMBER(FIND(", "&D$1&", ",", "&$C2&", "))'
    unimportant = 'ISNUMBER(FIND(", "&D$1&", ",", "&$H2&", "))'
    gold = f"AND({in_columns},NOT({unimportant}))"
    assert found[gold] == ("D2:G7", "FFFFE699", None, True)
    # The grid's 2px line under an unimportant cell is Excel's medium border.
    assert found[unimportant] == ("D2:F7", None, ("medium", "FF8F6914"), False)
    assert found['$A2="removed"'] == ("A2:G7", "FFFCE6E3", None, False)
    assert found['$A2="added"'] == ("A2:G7", "FFE0F2E3", None, False)
    assert len(found) == 4


def test_a_data_column_named_unimportant_keeps_its_name_and_the_hidden_one_is_numbered(
    tmp_path: Path,
) -> None:
    left = tmp_path / "left.csv"
    left.write_text("id,_unimportant\n1,a\n", encoding="utf-8")
    right = tmp_path / "right.csv"
    right.write_text("id,_unimportant\n1,b\n", encoding="utf-8")
    comparison = compare(read_table(left), read_table(right), KEYED)
    plan = comparison.difference(WHOLE_FILE, (), ["id", "_unimportant"], FILES)
    assert plan.renamed == ()
    path = tmp_path / "difference.xlsx"
    write(plan, XLSX, path)
    assert pl.read_excel(path, sheet_name="difference").rows() == [
        (CHANGED, "left.csv", "_unimportant", 1, "a", None),
        (CHANGED, "right.csv", "_unimportant", 1, "b", None),
    ]
    sheet = openpyxl.load_workbook(path).worksheets[0]
    assert [cell.value for cell in sheet[1]][-1] == "_unimportant#2"
