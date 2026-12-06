"""The [[viewer]]'s engine: one source at its [[column type]]s, and a screenful of it.

The main seam of the viewer, asked the questions the tab asks — what are the
columns and what type is each, and what does this screenful of rows say — over
real files the tests write. Never how the answer was worked out: which polars
calls typed a csv, or how many passes a window took, is the module's business.

ADR-0044 is the specification for the types: a parquet's stored dtypes, and a
csv's or a workbook's found from its text — the first of boolean, integer,
float, date, datetime and time that every non-blank value reads as, exactly as
written, and text otherwise.
"""

import datetime as dt
import json
from collections.abc import Iterator
from decimal import Decimal
from pathlib import Path
from typing import Any

import pandas as pd
import polars as pl
import pytest
import xlsx_fixtures as xlsx
import xlsxwriter

from captain_grid_engine import cache
from captain_grid_engine.errors import UNREADABLE_FILE, UNSUPPORTED_FORMAT, EngineError
from captain_grid_engine.profile import Source
from captain_grid_engine.reader import EXACT_NUMBERS, read_table, read_typed
from captain_grid_engine.result import ASCENDING, DESCENDING, Sorted
from captain_grid_engine.viewer import View


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No typed parquet outlives a test, so each one converts from scratch."""
    cache.discard()
    yield
    cache.discard()


def view(path: Path) -> View:
    return View(read_typed(path))


def types(opened: View) -> dict[str, str]:
    return {column.name: column.type for column in opened.columns}


def rows(opened: View, start: int = 0, count: int = 1_000) -> list[dict[str, Any]]:
    """A window as the tab parses it: the JSON, read back."""
    return json.loads(opened.window(start, count).to_json())


def by(*keys: tuple[str, str]) -> tuple[Sorted, ...]:
    """A sort by ``(column key, direction)`` pairs, first priority first."""
    return tuple(Sorted(column, direction) for column, direction in keys)


def sorted_rows(opened: View, *keys: tuple[str, str]) -> list[dict[str, Any]]:
    """Every row of a window asked under a sort, as the tab parses it."""
    return json.loads(opened.window(0, 1_000, by(*keys)).to_json())


def column(entries: list[dict[str, Any]], key: str) -> list[Any]:
    return [entry[key] for entry in entries]


def write_lines(path: Path, *lines: str) -> Path:
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


# Column types, per source


def test_a_parquet_s_columns_are_the_dtypes_it_stores(tmp_path: Path) -> None:
    path = tmp_path / "stored.parquet"
    pl.DataFrame(
        {
            "count": pl.Series([1, 2], dtype=pl.Int32),
            "price": [1.5, 2.25],
            "day": [dt.date(2024, 1, 2), dt.date(2024, 1, 3)],
            "at": [dt.datetime(2024, 1, 2, 3, 4, 5), dt.datetime(2024, 1, 2, 3, 4, 6)],
            "flag": [True, False],
            "name": ["a", "b"],
        }
    ).write_parquet(path)

    assert types(view(path)) == {
        "count": "integer",
        "price": "float",
        "day": "date",
        "at": "datetime",
        "flag": "boolean",
        "name": "text",
    }


def test_a_parquet_is_scanned_where_it_is_and_nothing_is_written(tmp_path: Path) -> None:
    path = tmp_path / "stored.parquet"
    pl.DataFrame({"id": [1]}).write_parquet(path)

    opened = read_typed(path)

    assert opened.parquet is None
    assert not any(cache.directory().iterdir())


def test_a_csv_s_integers_floats_dates_and_booleans_are_typed(tmp_path: Path) -> None:
    path = write_lines(
        tmp_path / "typed.csv",
        "id,price,day,flag,name",
        "1,1.5,2024-01-02,true,alice",
        "2,2.25,2024-01-03,false,bob",
    )

    assert types(view(path)) == {
        "id": "integer",
        "price": "float",
        "day": "date",
        "flag": "boolean",
        "name": "text",
    }


def test_a_late_value_that_fits_no_number_makes_its_column_text(tmp_path: Path) -> None:
    """A misfit past polars' own hundred-row sample: one pass over the whole column finds it."""
    lines = [f"{at},{at * 2}" for at in range(500)]
    path = write_lines(tmp_path / "late.csv", "id,amount", *lines, "n/a,7")

    opened = view(path)

    assert types(opened) == {"id": "text", "amount": "integer"}
    last = rows(opened, 500, 1)[0]
    assert last["0"] == "n/a"
    assert last["1"] == "7"


def test_two_late_misfits_widen_both_columns(tmp_path: Path) -> None:
    lines = [f"{at},{at * 2},{at}" for at in range(500)]
    path = write_lines(tmp_path / "late.csv", "id,amount,other", *lines, "n/a,-,3")

    assert types(view(path)) == {"id": "text", "amount": "text", "other": "integer"}


@pytest.mark.parametrize(
    "lines",
    [
        [f'{at},"{at},05",2026-08-07' for at in range(501)],
        [f"{at},{at}.5,2026-08-07" for at in range(500)] + ['500,"15,05",2026-08-07'],
    ],
    ids=["in the sample", "past the sample"],
)
def test_a_comma_decimal_column_beside_a_date_column_leaves_the_dates_dates(
    tmp_path: Path, lines: list[str]
) -> None:
    """Issue 20's suspicion, that a ``"15,05"`` widened to text takes the dates with it."""
    path = write_lines(tmp_path / "prices.csv", "id,price,day", *lines)

    assert types(view(path)) == {"id": "integer", "price": "text", "day": "date"}


def test_a_late_day_no_month_has_makes_its_column_text(tmp_path: Path) -> None:
    """What does widen a date column: a day no month has, like the ``2026-08-32``s of issue 20."""
    lines = [f"{at},2026-08-07" for at in range(500)]
    path = write_lines(tmp_path / "late.csv", "id,day", *lines, "500,2026-08-32")

    opened = view(path)

    assert types(opened) == {"id": "integer", "day": "text"}
    assert rows(opened, 500, 1)[0]["1"] == "2026-08-32"


def test_an_xlsx_number_that_does_not_fit_past_the_sample_makes_its_column_text(
    tmp_path: Path,
) -> None:
    """What ADR-0033 lost and ADR-0044 keeps: the ``n/a`` fastexcel's sample made missing."""
    stored = [xlsx.text_row(1, "id", "name")]
    stored += [
        xlsx.row(at, xlsx.number_cell(f"A{at}", at), xlsx.text_cell(f"B{at}", f"n{at}"))
        for at in range(2, 1203)
    ]
    stored.append(xlsx.text_row(1203, "n/a", "last"))
    path = xlsx.write_workbook(tmp_path / "late.xlsx", stored, "A1:B1203")

    opened = view(path)

    assert types(opened) == {"id": "text", "name": "text"}
    last = rows(opened, 1201, 1)[0]
    assert last["0"] == "n/a"
    assert last["1"] == "last"


def test_a_workbook_s_dates_are_dates(tmp_path: Path) -> None:
    stored = [
        xlsx.text_row(1, "day"),
        xlsx.row(2, xlsx.number_cell("A2", 45292, xlsx.DATE_STYLE)),
    ]
    path = xlsx.write_workbook(tmp_path / "dates.xlsx", stored, "A1:A2")

    opened = view(path)

    assert types(opened) == {"day": "date"}
    assert rows(opened)[0]["0"] == "2024-01-01"


def test_a_list_and_a_struct_column_arrive_as_json(tmp_path: Path) -> None:
    path = tmp_path / "nested.parquet"
    pl.DataFrame({"tags": [[1, 2], None], "point": [{"x": 1}, {"x": 2}]}).write_parquet(path)

    opened = view(path)

    assert types(opened) == {"tags": "nested", "point": "nested"}
    first, second = rows(opened)
    assert json.loads(first["0"]) == [1, 2]
    assert json.loads(first["1"]) == {"x": 1}
    assert second["0"] is None


def test_the_comparison_still_reads_the_same_csv_as_text(tmp_path: Path) -> None:
    """One reading, held two ways: the comparison's text, and the viewer's cast of it (ADR-0044)."""
    from captain_grid_engine.reader import read_table

    path = write_lines(tmp_path / "both.csv", "id", "1")

    assert read_table(path).schema.dtypes() == [pl.String]
    assert types(view(path)) == {"id": "integer"}


# Column types found from the text (ADR-0044), a csv and a workbook alike
#
# A cell is given as the value a user's tool would store: a ``str`` is text in
# both formats, and a number, a date, a datetime or a boolean is written as a
# csv writes it and stored in a workbook as a typed cell. ``None`` is a blank.

Cell = str | int | float | bool | dt.date | None


def _csv_text(cell: Cell) -> str:
    if cell is None:
        return ""
    if isinstance(cell, bool):
        return "true" if cell else "false"
    if isinstance(cell, dt.datetime):
        return cell.isoformat(sep=" ")
    if isinstance(cell, dt.date):
        return cell.isoformat()
    return str(cell)


def one_column(tmp_path: Path, suffix: str, *cells: Cell) -> Path:
    """A file whose column ``value`` holds ``cells`` as the format stores them.

    Beside a column ``row`` numbering them, because a workbook row with no
    stored cells is not a row (ADR-0017), and a blank has to be a cell.
    """
    path = tmp_path / f"column{suffix}"
    if suffix == ".csv":
        quoted = (
            '"' + _csv_text(cell).replace('"', '""') + '"' if cell is not None else ""
            for cell in cells
        )
        return write_lines(path, "row,value", *(f"{at},{cell}" for at, cell in enumerate(quoted)))
    with xlsxwriter.Workbook(path) as workbook:
        sheet = workbook.add_worksheet()
        stamp = workbook.add_format({"num_format": "yyyy-mm-dd hh:mm:ss"})
        sheet.write_row(0, 0, ["row", "value"])
        for at, cell in enumerate(cells, start=1):
            sheet.write(at, 0, at - 1)
            if isinstance(cell, dt.date):
                sheet.write_datetime(at, 1, cell, stamp)
            elif cell is not None:
                sheet.write(at, 1, cell)
    return path


def column_of(path: Path) -> tuple[str, list[Any]]:
    """Column ``value``'s type, and its values as the viewer draws them."""
    opened = view(path)
    return types(opened)["value"], column(rows(opened), "1")


BOTH = pytest.mark.parametrize("suffix", [".csv", ".xlsx"])


@BOTH
def test_one_n_a_among_integers_keeps_the_column_text_and_the_n_a(
    tmp_path: Path, suffix: str
) -> None:
    assert column_of(one_column(tmp_path, suffix, 1, 2, "n/a", 4)) == (
        "text",
        ["1", "2", "n/a", "4"],
    )


@BOTH
def test_a_leading_zero_keeps_the_column_text(tmp_path: Path, suffix: str) -> None:
    assert column_of(one_column(tmp_path, suffix, "0", "0.5", "017")) == (
        "text",
        ["0", "0.5", "017"],
    )


@BOTH
def test_zero_and_a_fraction_of_one_are_numbers(tmp_path: Path, suffix: str) -> None:
    assert column_of(one_column(tmp_path, suffix, "0", "0.5", "-2"))[0] == "float"


@BOTH
@pytest.mark.parametrize("stray", [" 12 ", "44,5", "1,234", "$5", "(5.00)", "03/08/2026", "+5"])
def test_a_number_not_written_as_one_keeps_the_column_text(
    tmp_path: Path, suffix: str, stray: str
) -> None:
    assert column_of(one_column(tmp_path, suffix, 1, 2.5, stray)) == ("text", ["1", "2.5", stray])


@BOTH
def test_whole_numbers_are_integers_and_a_decimal_point_makes_them_floats(
    tmp_path: Path, suffix: str
) -> None:
    assert column_of(one_column(tmp_path, suffix, 1, -2, 30))[0] == "integer"
    assert column_of(one_column(tmp_path, suffix, 1, -2.5, 30))[0] == "float"


@BOTH
def test_iso_dates_are_a_date(tmp_path: Path, suffix: str) -> None:
    days = one_column(tmp_path, suffix, dt.date(2025, 8, 5), dt.date(1899, 12, 30))

    assert column_of(days) == ("date", ["2025-08-05", "1899-12-30"])


@BOTH
def test_datetimes_that_are_all_midnight_are_a_date(tmp_path: Path, suffix: str) -> None:
    midnights = one_column(
        tmp_path, suffix, dt.datetime(2025, 8, 5), dt.datetime(2025, 8, 6), "2025-08-07 00:00:00"
    )

    assert column_of(midnights) == ("date", ["2025-08-05", "2025-08-06", "2025-08-07"])


@BOTH
def test_one_time_that_is_not_midnight_makes_the_column_datetimes(
    tmp_path: Path, suffix: str
) -> None:
    stamps = one_column(tmp_path, suffix, dt.datetime(2025, 8, 5), dt.datetime(2025, 8, 5, 13, 4))

    assert column_of(stamps) == ("datetime", ["2025-08-05 00:00:00", "2025-08-05 13:04:00"])


@BOTH
def test_times_are_a_time(tmp_path: Path, suffix: str) -> None:
    assert column_of(one_column(tmp_path, suffix, "13:04:05", "00:00:00.5"))[0] == "time"


@BOTH
def test_true_and_false_in_any_case_are_a_boolean(tmp_path: Path, suffix: str) -> None:
    assert column_of(one_column(tmp_path, suffix, "TRUE", "false", True, "False")) == (
        "boolean",
        ["true", "false", "true", "false"],
    )


@BOTH
def test_blanks_are_missing_and_do_not_stop_a_cast(tmp_path: Path, suffix: str) -> None:
    assert column_of(one_column(tmp_path, suffix, 1, None, 3, None)) == (
        "integer",
        ["1", None, "3", None],
    )


@BOTH
def test_a_column_with_nothing_in_it_is_text(tmp_path: Path, suffix: str) -> None:
    path = one_column(tmp_path, suffix, "x", None, None)
    opened = view(path)

    assert types(opened)["value"] == "text"


@BOTH
def test_a_misfit_past_the_first_thousand_rows_makes_the_column_text(
    tmp_path: Path, suffix: str
) -> None:
    """The sample only rules a type out: the whole column is what accepts one."""
    path = one_column(tmp_path, suffix, *range(1_500), "n/a")
    opened = view(path)

    assert types(opened) == {"row": "integer", "value": "text"}
    assert rows(opened, 1_500, 1)[0]["1"] == "n/a"


def test_the_comparison_s_table_says_the_types_the_viewer_holds(tmp_path: Path) -> None:
    """The found types are a fact of the conversion, so the comparison has them too."""
    from captain_grid_engine.reader import read_table

    path = write_lines(tmp_path / "both.csv", "id,price,name", "1,1.5,a", "2,2.5,b")

    assert read_table(path).types == ("integer", "float", "text")


def test_the_typed_parquet_is_cast_from_the_text_one_and_kept_beside_it(tmp_path: Path) -> None:
    from captain_grid_engine.reader import read_table

    path = write_lines(tmp_path / "both.csv", "id", "1")

    typed = read_typed(path)

    assert typed.parquet is not None and typed.parquet.parent == cache.directory()
    assert read_table(path).parquet in cache.directory().iterdir()
    assert pl.read_parquet(typed.parquet).schema == pl.Schema({"id": pl.Int64})


# A window


def test_a_window_carries_each_row_s_row_number_and_the_row_count(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "ten.csv", "id", *(str(at) for at in range(10)))

    opened = view(path)
    window = opened.window(4, 3)
    entries = json.loads(window.to_json())

    assert window.total == 10
    assert [entry["row"] for entry in entries] == [4, 5, 6]
    assert [entry["0"] for entry in entries] == ["4", "5", "6"]


def test_a_window_past_the_end_is_empty_rather_than_a_failure(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "two.csv", "id", "1", "2")

    window = view(path).window(40, 10)

    assert window.total == 2
    assert json.loads(window.to_json()) == []


def test_a_window_that_runs_off_the_end_stops_there(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "three.csv", "id", "1", "2", "3")

    assert [entry["row"] for entry in rows(view(path), 1, 10)] == [1, 2]


def test_a_missing_value_and_an_empty_string_arrive_distinguishable(tmp_path: Path) -> None:
    path = tmp_path / "blanks.parquet"
    pl.DataFrame({"note": ["", None, "x"]}).write_parquet(path)

    assert [entry["0"] for entry in rows(view(path))] == ["", None, "x"]


def test_a_csv_s_missing_number_arrives_missing(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "gaps.csv", "id,amount", "1,10", "2,", "3,30")

    assert [entry["1"] for entry in rows(view(path))] == ["10", None, "30"]


def test_values_are_the_text_polars_prints(tmp_path: Path) -> None:
    path = tmp_path / "printed.parquet"
    pl.DataFrame(
        {
            "price": [1.0, 2.5],
            "at": [dt.datetime(2024, 1, 2, 3, 4, 5), dt.datetime(2024, 1, 2, 3, 4, 5, 123000)],
            "day": [dt.date(2024, 1, 2)] * 2,
            "flag": [True, False],
            "took": [dt.timedelta(seconds=5), dt.timedelta(minutes=1)],
        }
    ).write_parquet(path)

    first, second = rows(view(path))

    assert (first["0"], second["0"]) == ("1", "2.5")
    assert (first["1"], second["1"]) == ("2024-01-02 03:04:05", "2024-01-02 03:04:05.123")
    assert first["2"] == "2024-01-02"
    assert (first["3"], second["3"]) == ("true", "false")
    assert (first["4"], second["4"]) == ("PT5S", "PT1M")


def test_a_zoned_datetime_says_its_zone(tmp_path: Path) -> None:
    path = tmp_path / "zoned.parquet"
    pl.DataFrame({"at": [dt.datetime(2024, 1, 2, 3, 4, 5)]}).with_columns(
        pl.col("at").dt.replace_time_zone("UTC")
    ).write_parquet(path)

    assert rows(view(path))[0]["0"] == "2024-01-02 03:04:05 UTC"


def test_each_column_says_its_longest_values_as_the_grid_draws_them(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "wide.csv", "day,name", "2024-01-02,al", "2024-01-03,alexandra")

    day, name = view(path).columns

    assert name.longest[0] == "alexandra"
    assert len(day.longest[0]) == len("2024-01-02")


@BOTH
def test_a_date_column_s_longest_values_are_its_days(tmp_path: Path, suffix: str) -> None:
    """A workbook stores a date at midnight, which the grid does not draw (ADR-0017)."""
    midnights = one_column(tmp_path, suffix, dt.datetime(2025, 8, 5), dt.datetime(2025, 8, 6))

    assert view(midnights).columns[1].longest == ("2025-08-05", "2025-08-06")


@BOTH
def test_a_viewer_s_longest_values_are_its_table_s(tmp_path: Path, suffix: str) -> None:
    """The viewer fits its columns to the text the comparison fits them to (ADR-0029)."""
    path = one_column(tmp_path, suffix, dt.datetime(2025, 8, 5), "n/a", 12.5)

    assert tuple(column.longest for column in view(path).columns) == tuple(
        found.values for found in read_table(path).longest
    )


def test_a_csv_names_its_columns_as_the_file_does(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "twice.csv", "price,price", "1,2")

    assert [column.name for column in view(path).columns] == ["price", "price"]


# The typed parquet


def test_a_csv_is_converted_once_and_reused_while_it_is_unchanged(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "once.csv", "id", "1")

    first = read_typed(path)
    assert first.parquet is not None
    converted_at = first.parquet.stat().st_mtime_ns
    second = read_typed(path)

    assert second.parquet == first.parquet
    assert second.parquet.stat().st_mtime_ns == converted_at


def test_a_workbook_is_converted_once_and_reused_while_it_is_unchanged(tmp_path: Path) -> None:
    stored = [xlsx.text_row(1, "id"), xlsx.row(2, xlsx.number_cell("A2", 1))]
    path = xlsx.write_workbook(tmp_path / "once.xlsx", stored, "A1:A2")

    first = read_typed(path)
    assert first.parquet is not None
    converted_at = first.parquet.stat().st_mtime_ns
    second = read_typed(path)

    assert second.parquet == first.parquet
    assert second.parquet.stat().st_mtime_ns == converted_at


def test_the_typed_parquet_is_not_the_comparison_s(tmp_path: Path) -> None:
    from captain_grid_engine.reader import read_table

    path = write_lines(tmp_path / "both.csv", "id", "1")

    assert read_typed(path).parquet != read_table(path).parquet


def test_a_changed_file_is_converted_again(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "moving.csv", "id", "1")

    first = read_typed(path)
    write_lines(path, "id", "1", "2")
    second = read_typed(path)

    assert second.parquet != first.parquet
    assert second.height == 2


# Failing


def test_a_format_the_viewer_does_not_open_is_named(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "notes.txt", "hello")

    with pytest.raises(EngineError) as raised:
        read_typed(path)

    assert raised.value.code == UNSUPPORTED_FORMAT


@pytest.mark.parametrize("name", ["broken.parquet", "broken.xlsx", "missing.csv"])
def test_a_file_that_cannot_be_read_says_why(tmp_path: Path, name: str) -> None:
    path = tmp_path / name
    if name != "missing.csv":
        path.write_bytes(b"not what it says it is")

    with pytest.raises(EngineError) as raised:
        read_typed(path)

    assert raised.value.code == UNREADABLE_FILE
    assert name in raised.value.message


# A sort
#
# The ordering is the engine's because the tab only ever holds a window. What is
# held here is what the tab cannot check for itself: that a value sorts by its
# [[column type]] rather than its printing, that missing goes last both ways, and
# that each row keeps its place in the source as its row number.


def test_integers_sort_as_numbers_and_not_as_text(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "n.csv", "n", "10", "9", "100", "-2")

    assert column(sorted_rows(view(path), ("0", ASCENDING)), "0") == ["-2", "9", "10", "100"]


def test_floats_sort_as_numbers_and_not_as_text(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "f.csv", "x", "1.5", "10.25", "-0.5", "2.0")

    assert column(sorted_rows(view(path), ("0", DESCENDING)), "0") == [
        "10.25",
        "2",
        "1.5",
        "-0.5",
    ]


def test_dates_sort_by_when_they_are(tmp_path: Path) -> None:
    path = tmp_path / "days.parquet"
    pl.DataFrame(
        {"day": [dt.date(2024, 10, 1), dt.date(2024, 9, 30), dt.date(2023, 12, 31)]}
    ).write_parquet(path)

    assert column(sorted_rows(view(path), ("0", ASCENDING)), "0") == [
        "2023-12-31",
        "2024-09-30",
        "2024-10-01",
    ]


def test_a_csv_s_dates_sort_by_when_they_are(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "d.csv", "day", "2024-10-01", "2024-09-30", "2023-12-31")

    assert column(sorted_rows(view(path), ("0", DESCENDING)), "0") == [
        "2024-10-01",
        "2024-09-30",
        "2023-12-31",
    ]


@pytest.mark.parametrize("direction", [ASCENDING, DESCENDING])
def test_missing_values_sort_last_in_both_directions(tmp_path: Path, direction: str) -> None:
    path = tmp_path / "gaps.parquet"
    pl.DataFrame({"n": [None, 5, 1, None, 3]}).write_parquet(path)

    shown = column(sorted_rows(view(path), ("0", direction)), "0")

    assert shown[3:] == [None, None]
    assert shown[:3] == (["1", "3", "5"] if direction == ASCENDING else ["5", "3", "1"])


def test_an_empty_string_is_a_value_and_sorts_first_rather_than_as_missing(tmp_path: Path) -> None:
    path = tmp_path / "blanks.parquet"
    pl.DataFrame({"note": ["b", None, "", "a"]}).write_parquet(path)

    assert column(sorted_rows(view(path), ("0", ASCENDING)), "0") == ["", "a", "b", None]


def test_a_second_column_orders_the_ties_of_the_first(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "two.csv", "g,n", "b,1", "a,2", "b,3", "a,1")

    entries = sorted_rows(view(path), ("0", ASCENDING), ("1", DESCENDING))

    assert [(entry["0"], entry["1"]) for entry in entries] == [
        ("a", "2"),
        ("a", "1"),
        ("b", "3"),
        ("b", "1"),
    ]


def test_the_priority_is_the_order_the_columns_were_given_in(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "two.csv", "g,n", "b,1", "a,2", "b,3", "a,1")

    entries = sorted_rows(view(path), ("1", ASCENDING), ("0", ASCENDING))

    assert [(entry["1"], entry["0"]) for entry in entries] == [
        ("1", "a"),
        ("1", "b"),
        ("2", "a"),
        ("3", "b"),
    ]


@pytest.mark.parametrize("direction", [ASCENDING, DESCENDING])
def test_ties_keep_the_source_s_order(tmp_path: Path, direction: str) -> None:
    path = write_lines(tmp_path / "ties.csv", "g,id", "x,0", "y,1", "x,2", "y,3", "x,4")

    entries = sorted_rows(view(path), ("0", direction))

    assert column(entries, "row") == (
        [0, 2, 4, 1, 3] if direction == ASCENDING else [1, 3, 0, 2, 4]
    )


def test_each_row_keeps_its_row_number_under_a_sort(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "n.csv", "id,n", "a,30", "b,10", "c,20")

    entries = sorted_rows(view(path), ("1", ASCENDING))

    assert [(entry["row"], entry["0"]) for entry in entries] == [(1, "b"), (2, "c"), (0, "a")]
    assert column(entries, "position") == [0, 1, 2]


def test_a_sorted_window_part_way_down_is_that_stretch_of_the_sorted_order(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "n.csv", "n", *(str(9 - at) for at in range(10)))

    window = view(path).window(4, 3, by(("0", ASCENDING)))
    entries = json.loads(window.to_json())

    assert window.total == 10
    assert column(entries, "0") == ["4", "5", "6"]
    assert column(entries, "position") == [4, 5, 6]
    assert column(entries, "row") == [5, 4, 3]


def test_a_sorted_window_past_the_end_is_empty(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "two.csv", "n", "2", "1")

    assert json.loads(view(path).window(5, 10, by(("0", ASCENDING))).to_json()) == []


def test_a_nested_column_sorts_without_failing(tmp_path: Path) -> None:
    path = tmp_path / "nested.parquet"
    pl.DataFrame({"tags": [[3], None, [1, 2]]}).write_parquet(path)

    assert column(sorted_rows(view(path), ("0", ASCENDING)), "row")[-1] == 1


def test_sorting_by_a_column_the_source_does_not_have_is_refused(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "one.csv", "n", "1")

    with pytest.raises(ValueError, match="no column '7'"):
        view(path).window(0, 10, by(("7", ASCENDING)))


def test_a_row_is_located_where_the_sort_puts_it(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "n.csv", "n", "30", "10", "20")
    opened = view(path)

    assert opened.locate(0, by(("0", ASCENDING))) == 2
    assert opened.locate(1, by(("0", DESCENDING))) == 2
    assert opened.locate(2, ()) == 2


def test_a_row_past_the_end_is_located_at_the_last_row(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "n.csv", "n", "30", "10", "20")

    assert view(path).locate(99, by(("0", ASCENDING))) == 2
    assert view(path).locate(99, ()) == 2


# Sheets and reading options: the [[source]] settings, as the viewer reads under them


def two_typed_sheets(tmp_path: Path) -> Path:
    """A workbook whose sheets differ in their columns and their types, so which was read shows."""
    return xlsx.write_sheets(
        tmp_path / "book.xlsx",
        [
            (
                "Orders",
                [
                    xlsx.text_row(1, "id", "status"),
                    xlsx.row(2, xlsx.number_cell("A2", 1), xlsx.text_cell("B2", "shipped")),
                ],
                "A1:B2",
            ),
            (
                "Days",
                [
                    xlsx.text_row(1, "day", "note"),
                    xlsx.row(
                        2, xlsx.number_cell("A2", 45292, xlsx.DATE_STYLE), xlsx.text_cell("B2", "x")
                    ),
                ],
                "A1:B2",
            ),
        ],
    )


def test_a_workbook_lists_its_sheets_and_opens_at_the_first(tmp_path: Path) -> None:
    opened = view(two_typed_sheets(tmp_path))

    assert opened.described.sheets == ("Orders", "Days")
    assert opened.described.sheet == "Orders"
    assert types(opened) == {"id": "integer", "status": "text"}


def test_a_workbook_reads_the_sheet_asked_for_at_its_column_types(tmp_path: Path) -> None:
    opened = View(read_typed(two_typed_sheets(tmp_path), Source(sheet="Days")))

    assert opened.described.sheet == "Days"
    assert types(opened) == {"day": "date", "note": "text"}
    assert rows(opened)[0]["0"] == "2024-01-01"


def test_a_sheet_the_workbook_no_longer_has_opens_the_first_and_says_so(tmp_path: Path) -> None:
    opened = View(read_typed(two_typed_sheets(tmp_path), Source(sheet="Gone")))

    assert opened.described.sheet == "Orders"
    assert opened.described.missing_sheet == "Gone"


def semicolons(tmp_path: Path) -> Path:
    """A semicolon csv: read as commas, it is one column of text."""
    return write_lines(tmp_path / "semi.csv", "id;amount;note", "1;2.5;a", "2;4.0;c")


def test_a_semicolon_csv_is_detected_and_typed(tmp_path: Path) -> None:
    opened = view(semicolons(tmp_path))

    assert types(opened) == {"id": "integer", "amount": "float", "note": "text"}
    assert opened.described.delimiter == ";"
    assert opened.described.detected_delimiter == ";"


def test_a_delimiter_override_is_read_under_and_the_detection_still_reported(
    tmp_path: Path,
) -> None:
    opened = View(read_typed(semicolons(tmp_path), Source(delimiter=",")))

    assert types(opened) == {"id;amount;note": "text"}
    assert opened.described.delimiter == ","
    assert opened.described.detected_delimiter == ";"


def legacy(tmp_path: Path) -> Path:
    """A Windows-1252 csv: its accented bytes are not UTF-8."""
    path = tmp_path / "legacy.csv"
    path.write_bytes("id,name\n1,café\n2,€5\n".encode("windows-1252"))
    return path


def test_a_windows_1252_csv_is_detected_and_read_as_what_it_says(tmp_path: Path) -> None:
    opened = view(legacy(tmp_path))

    assert types(opened) == {"id": "integer", "name": "text"}
    assert column(rows(opened), "1") == ["café", "€5"]
    assert opened.described.encoding == "windows-1252"
    assert opened.described.detected_encoding == "windows-1252"


def test_an_encoding_override_is_read_under_and_the_detection_still_reported(
    tmp_path: Path,
) -> None:
    opened = View(read_typed(legacy(tmp_path), Source(encoding="latin-1")))

    # Latin-1 has no euro: the byte 1252 spends on it is a control character there.
    assert column(rows(opened), "1") == ["café", "\x805"]
    assert opened.described.encoding == "latin-1"
    assert opened.described.detected_encoding == "windows-1252"


# Grouped numbers (ADR-0106): a number cell is drawn with its thousands grouped


def test_integer_float_and_decimal_cells_are_drawn_grouped(tmp_path: Path) -> None:
    path = tmp_path / "numbers.parquet"
    pl.DataFrame(
        {
            "count": [897987987, -1234, 999, 0],
            "share": [34878758984.8, -1234.5, 5.6, 0.5],
            "money": [Decimal("1234567.50"), Decimal("-1000.00"), Decimal("12.00"), None],
        },
        schema={"count": pl.Int64, "share": pl.Float64, "money": pl.Decimal(20, 2)},
    ).write_parquet(path)

    drawn = rows(view(path))

    assert column(drawn, "0") == ["897,987,987", "-1,234", "999", "0"]
    assert column(drawn, "1") == ["34,878,758,984.8", "-1,234.5", "5.6", "0.5"]
    assert column(drawn, "2") == ["1,234,567.50", "-1,000.00", "12.00", None]


def test_exponent_form_not_a_number_infinity_and_missing_are_drawn_as_before(
    tmp_path: Path,
) -> None:
    path = tmp_path / "special.parquet"
    pl.DataFrame(
        {"x": [1e-10, 1e20, float("nan"), float("inf"), float("-inf"), None, 1234.5]}
    ).write_parquet(path)

    drawn = column(rows(view(path)), "0")

    assert drawn == ["1e-10", "1e+20", "NaN", "inf", "-inf", None, "1,234.5"]


def test_a_whole_float_is_drawn_without_its_point_zero(tmp_path: Path) -> None:
    """Spec story 6: the viewer draws ``12`` as the comparison draws the csv's ``12``."""
    path = write_lines(tmp_path / "p.csv", "price", "12", "5.6", "1234567", "-0", "-3")

    opened = view(path)

    assert column(rows(opened), "0") == ["12", "5.6", "1,234,567", "-0", "-3"]
    assert "1,234,567" in opened.columns[0].longest
    assert opened.copy(None, ["0"], header=False).split() == [
        "12.0",
        "5.6",
        "1234567.0",
        "-0.0",
        "-3.0",
    ]


def test_a_whole_float_in_exponent_form_is_drawn_as_before(tmp_path: Path) -> None:
    path = tmp_path / "e.parquet"
    pl.DataFrame({"x": [1e20, 1e16, 1e15]}).write_parquet(path)

    assert column(rows(view(path)), "0") == ["1e+20", "1e+16", "1,000,000,000,000,000"]


def test_a_text_column_of_numbers_is_drawn_as_written(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "t.csv", "id,price", "1,1234567", "2,3456.5", "3,n/a")

    assert column(rows(view(path)), "1") == ["1234567", "3456.5", "n/a"]
    assert column(rows(view(path)), "0") == ["1", "2", "3"]


def test_a_long_integer_and_a_decimal_keep_every_digit(tmp_path: Path) -> None:
    path = tmp_path / "long.parquet"
    pl.DataFrame(
        {
            "big": [9223372036854775807, -9223372036854775807],
            "exact": [Decimal("12345678901234567890123456.78"), Decimal("-0.01")],
        },
        schema={"big": pl.Int64, "exact": pl.Decimal(38, 2)},
    ).write_parquet(path)

    drawn = rows(view(path))

    assert column(drawn, "0") == ["9,223,372,036,854,775,807", "-9,223,372,036,854,775,807"]
    assert column(drawn, "1") == ["12,345,678,901,234,567,890,123,456.78", "-0.01"]


def test_a_number_column_opens_fitted_to_its_grouped_text(tmp_path: Path) -> None:
    path = write_lines(tmp_path / "n.csv", "n,name", "897987987,ann", "12,bob")

    longest = {column.name: column.longest for column in view(path).columns}

    assert sorted(longest["n"]) == ["12", "897,987,987"]
    assert sorted(longest["name"]) == ["ann", "bob"]


def test_a_notebook_frame_is_drawn_grouped(tmp_path: Path) -> None:
    """Spec story 24: an output viewer opens the parquet a [[snapshot]] writes (``snapshot.ts``)."""
    path = tmp_path / "0.parquet"
    frame = pd.DataFrame({"count": [1234567, -1000], "share": [1234.5, 0.25]})
    pl.from_pandas(frame).write_parquet(path)

    drawn = rows(view(path))

    assert column(drawn, "0") == ["1,234,567", "-1,000"]
    assert column(drawn, "1") == ["1,234.5", "0.25"]


def number_workbook(path: Path, *numbers: float) -> Path:
    """A sheet of one number column, ``n``."""
    stored = [xlsx.text_row(1, "n")]
    for at, number in enumerate(numbers, start=2):
        stored.append(xlsx.row(at, xlsx.number_cell(f"A{at}", number)))
    return xlsx.write_workbook(path, stored, f"A1:A{len(numbers) + 1}")


def test_a_workbook_s_number_column_is_drawn_grouped(tmp_path: Path) -> None:
    """Spec story 25: a workbook's number column reads as every other format's does."""
    path = number_workbook(tmp_path / "n.xlsx", 1234567, -1234.5)

    assert column(rows(view(path)), "0") == ["1,234,567", "-1,234.5"]


def test_a_workbook_s_exact_digits_are_drawn_grouped(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Spec story 26: ``tabdiff.exactWorkbookNumbers`` keeps the digits past the ninth place."""
    monkeypatch.setenv(EXACT_NUMBERS, "1")
    path = number_workbook(tmp_path / "exact.xlsx", 1234.0000000001, 1234567)

    assert column(rows(view(path)), "0") == ["1,234.0000000001", "1,234,567"]
