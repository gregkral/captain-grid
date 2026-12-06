"""Every format arrives as the same thing: an all-text frame (ADR-0017).

This suite runs against real files on disk, and it has to. The corpus is JSON
tables that never touch a reader, so it is structurally incapable of catching a
reader bug — and ADR-0014 records that reading a reader's behaviour as a
comparison rule has been this project's most productive source of wrong
conclusions. The two are kept apart on purpose.

ADR-0017's table of what an ``.xlsx`` contains is the specification the workbook
tests below assert, one test per row of it.
"""

import re
import zipfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

import polars as pl
import pytest
import xlsx_fixtures as xlsx
from examine import DIVERGENCES, agreeing
from specimen import REPOSITORY, SPECIMENS
from test_parquet_types import group_rows

from captain_grid_engine.errors import UNREADABLE_FILE, UNSUPPORTED_FORMAT, EngineError
from captain_grid_engine.profile import Source
from captain_grid_engine.reader import (
    EXACT_NUMBERS,
    ROW_GROUP,
    as_text,
    read_table,
    read_typed,
)


def read_frame(path: Path) -> pl.DataFrame:
    """What a file holds, collected.

    ``read_table`` hands back a plan over a [[normalised parquet]] and never
    reads a row (ADR-0020); these tests are about the values that plan produces,
    so every one of them runs it.
    """
    return read_table(path).frame.collect()


# The same three rows, told to each format in the way that format tells it:
# text in the csv, stored numbers in the workbook, native int64 in the parquet.
SHARED_ROWS = [("1", "alice", "10"), ("2", "bob", "20"), ("3", "carol", "30")]
SHARED_COLUMNS = ("id", "name", "amount")


def write_csv(path: Path, header: tuple[str, ...], rows: Sequence[tuple[str, ...]]) -> Path:
    lines = [",".join(header), *(",".join(row) for row in rows)]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def write_parquet(path: Path) -> Path:
    pl.DataFrame(
        {
            "id": [int(row[0]) for row in SHARED_ROWS],
            "name": [row[1] for row in SHARED_ROWS],
            "amount": [int(row[2]) for row in SHARED_ROWS],
        }
    ).write_parquet(path)
    return path


def write_xlsx(path: Path) -> Path:
    rows = [xlsx.text_row(1, *SHARED_COLUMNS)]
    for number, row in enumerate(SHARED_ROWS, start=2):
        rows.append(
            xlsx.row(
                number,
                xlsx.number_cell(f"A{number}", int(row[0])),
                xlsx.text_cell(f"B{number}", row[1]),
                xlsx.number_cell(f"C{number}", int(row[2])),
            )
        )
    return xlsx.write_workbook(path, rows, f"A1:C{len(SHARED_ROWS) + 1}")


def numbered_row(sheet_row: int) -> str:
    """One stored ``id``/``name`` row, whose id is its position in the data."""
    return xlsx.text_row(sheet_row, str(sheet_row - 1), f"n{sheet_row - 1}")


@pytest.fixture
def shared_data(tmp_path: Path) -> dict[str, Path]:
    """The same three rows written as a csv, a workbook and a parquet."""
    return {
        "csv": write_csv(tmp_path / "shared.csv", SHARED_COLUMNS, SHARED_ROWS),
        "xlsx": write_xlsx(tmp_path / "shared.xlsx"),
        "parquet": write_parquet(tmp_path / "shared.parquet"),
    }


@pytest.mark.parametrize("format_name", ["csv", "xlsx", "parquet"])
def test_every_column_is_text_whatever_the_format(
    shared_data: dict[str, Path], format_name: str
) -> None:
    table = read_table(shared_data[format_name])
    assert table.frame.collect_schema().dtypes() == [pl.String] * 3
    assert table.columns == SHARED_COLUMNS
    assert table.source == shared_data[format_name]


def test_the_same_data_in_two_formats_hashes_the_same(shared_data: dict[str, Path]) -> None:
    """The claim the whole design rests on: nothing downstream can tell the formats apart.

    Over the values where the three readers agree on the text, which is where the
    reader's own job ends — ``test_where_the_formats_do_not_converge`` records the
    rest and says who closes each one.
    """
    hashes = {
        format_name: read_frame(path).hash_rows().to_list()
        for format_name, path in shared_data.items()
    }
    assert hashes["xlsx"] == hashes["csv"]
    assert hashes["parquet"] == hashes["csv"]


def test_a_csv_and_a_parquet_converge_on_the_values_the_shared_fixture_has_none_of(
    tmp_path: Path,
) -> None:
    """The spec's own claim, over a float, a date, a null and a boolean.

    ``SHARED_ROWS`` is ascii text and small integers, which is the one data shape
    that could not tell the readers apart. This is the pair the spec says was
    verified — "the same expression over the same data read from ``.csv`` and
    ``.parquet``" — held to values that can actually diverge.
    """
    columns = ("amount", "when", "note", "flag")
    csv = write_csv(tmp_path / "wide.csv", columns, [("3.2", "2025-08-05", "", "true")])
    parquet = tmp_path / "wide.parquet"
    pl.DataFrame(
        {"amount": [3.2], "when": ["2025-08-05"], "note": [None], "flag": [True]}
    ).write_parquet(parquet)

    from_csv = read_frame(csv)
    from_parquet = read_frame(parquet)

    assert from_csv.to_dicts() == from_parquet.to_dicts()
    assert from_csv.hash_rows().to_list() == from_parquet.hash_rows().to_list()


# A parquet is the one format that can hand the reader a column that is not text
# to begin with, and a [[nested column]] has no text form of its own: ADR-0026
# rules that it arrives as JSON rather than as a failure, and these are that
# ruling's tests.
@dataclass(frozen=True)
class Nested:
    """One nested column, and the JSON ADR-0026 says it arrives as."""

    name: str
    dtype: pl.DataType
    values: Sequence[object]
    """One value, written the way polars takes that dtype."""
    text: str
    """What the one value reads as once the reader has rendered it."""

    def write(self, directory: Path) -> Path:
        path = directory / f"{self.name}.parquet"
        frame = pl.DataFrame({"nested": list(self.values)}, schema={"nested": self.dtype})
        frame.write_parquet(path)
        return path

    def write_with_a_missing_cell(self, directory: Path) -> Path:
        path = directory / f"{self.name}-null.parquet"
        rows = [*self.values, None]
        pl.DataFrame({"nested": rows}, schema={"nested": self.dtype}).write_parquet(path)
        return path


# In order of how much the dtype holds, and the struct is the one that was not an
# error before the ruling: it cast without complaint and arrived as ``{1}``,
# which is polars' own debug rendering and not a value anyone chose to show a user.
NESTED = [
    Nested("list", pl.List(pl.Int64), [[1, 2]], "[1,2]"),
    Nested("array", pl.Array(pl.Int64, 2), [[1, 2]], "[1,2]"),
    Nested(
        "struct",
        pl.Struct({"a": pl.Int64, "b": pl.String}),
        [{"a": 1, "b": "x"}],
        '{"a":1,"b":"x"}',
    ),
    Nested(
        "list-of-struct",
        pl.List(pl.Struct({"a": pl.List(pl.Int64)})),
        [[{"a": [1, 2]}]],
        '[{"a":[1,2]}]',
    ),
]


@pytest.mark.parametrize("nested", NESTED, ids=lambda nested: nested.name)
def test_a_nested_column_arrives_as_json_and_not_as_a_failure(
    tmp_path: Path, nested: Nested
) -> None:
    assert read_frame(nested.write(tmp_path))["nested"].to_list() == [nested.text]


@pytest.mark.parametrize("nested", NESTED, ids=lambda nested: nested.name)
def test_a_nested_column_is_text_like_every_other_column(tmp_path: Path, nested: Nested) -> None:
    """ADR-0017's rule holds for the nested types too: the table is all ``String``."""
    assert read_table(nested.write(tmp_path)).schema == pl.Schema({"nested": pl.String})


@pytest.mark.parametrize("nested", NESTED, ids=lambda nested: nested.name)
def test_a_missing_nested_cell_is_missing_and_not_the_text_null(
    tmp_path: Path, nested: Nested
) -> None:
    """A cell the file does not have is a blank, not four letters spelling one."""
    path = nested.write_with_a_missing_cell(tmp_path)

    assert read_frame(path)["nested"].to_list() == [nested.text, None]


def test_an_empty_list_and_a_missing_one_are_told_apart(tmp_path: Path) -> None:
    """Two different things in the file stay two different things in the table."""
    path = Nested("empty", pl.List(pl.Int64), [[]], "[]").write_with_a_missing_cell(tmp_path)

    assert read_frame(path)["nested"].to_list() == ["[]", None]


def test_a_nested_column_sits_beside_ordinary_ones_without_changing_them(tmp_path: Path) -> None:
    """The ruling is per column: the columns that have a text form keep theirs."""
    path = tmp_path / "mixed.parquet"
    pl.DataFrame({"id": [1], "items": [[1, 2]], "name": ["alice"]}).write_parquet(path)

    frame = read_frame(path)

    assert frame.to_dicts() == [{"id": "1", "items": "[1,2]", "name": "alice"}]
    assert frame.columns == ["id", "items", "name"]


# Ticket 28: polars 1.44's ``json_encode`` reads the missing values of a struct inside a
# list from the wrong entries where the list is a slice of a longer one — and the
# streaming engine that converts a parquet hands it slices, as many as it has threads
# for. An array's missing values are read the same wrong way. Each shape here holds a
# struct or an array a list moves off the start of its buffer: under a list, under an
# array under a list, under a struct under a list and under a list under an array.
_POINT = pl.Struct({"v": pl.Struct({"h": pl.Int64})})
_POINTS = [{"v": {"h": 1}}, {"v": None}, None, {"v": {"h": 2}}]
SLICED = {
    "list": (pl.List(_POINT), [[_POINTS[0]], [_POINTS[1], _POINTS[3]], None, [_POINTS[2]]]),
    "struct-of-list": (
        pl.Struct({"g": pl.List(_POINT)}),
        [{"g": [_POINTS[0]]}, {"g": [_POINTS[1], _POINTS[3]]}, None, {"g": [_POINTS[2]]}],
    ),
    "list-of-array-of-struct": (
        pl.List(pl.Array(_POINT, 2)),
        [[_POINTS[:2]], [_POINTS[1:3], _POINTS[2:]], None, [_POINTS[::3]]],
    ),
    "array-of-list": (
        pl.Array(pl.List(_POINT), 2),
        [[[_POINTS[0]], [_POINTS[1]]], [[_POINTS[3]], None], None, [[_POINTS[2]], []]],
    ),
    "list-of-array": (
        pl.List(pl.Array(pl.Int64, 2)),
        [[[1, 2]], [None, [3, 4]], None, [[5, 6], None]],
    ),
    "array-of-list-of-array": (
        pl.Array(pl.List(pl.Array(pl.Int64, 2)), 1),
        [[[[1, 2]]], [[None, [3, 4]]], None, [[[5, 6], None]]],
    ),
    "list-of-struct-of-list": (
        pl.List(pl.Struct({"a": pl.List(_POINT)})),
        [[{"a": [_POINTS[0]]}, None], [{"a": [_POINTS[1], _POINTS[3]]}], None, [{"a": None}]],
    ),
}


@pytest.mark.parametrize("shape", SLICED)
def test_a_nested_column_reads_the_same_from_a_slice_of_it(shape: str) -> None:
    dtype, rows = SLICED[shape]
    frame = pl.DataFrame({"nested": rows}, schema={"nested": dtype})
    whole = frame.select(as_text("nested", dtype))["nested"].to_list()

    for start in range(1, len(rows)):
        sliced = frame.slice(start).select(as_text("nested", dtype))["nested"].to_list()
        assert sliced == whole[start:], f"from row {start}"


def test_a_struct_in_a_slice_of_a_list_keeps_its_own_missing_value() -> None:
    """The smallest shape ticket 28 was seen in, read as pyarrow reads it."""
    dtype, rows = SLICED["list"]
    frame = pl.DataFrame({"nested": rows}, schema={"nested": dtype}).slice(1, 1)

    assert frame.select(as_text("nested", dtype)).item() == '[{"v":null},{"v":{"h":2}}]'


# ADR-0042: the two dtypes polars cannot cast to text each have a standard text form,
# and read in it beside the columns that are cast. ``test_parquet_types`` has the rest.
def test_a_duration_and_bytes_that_are_not_text_read_in_a_text_form(tmp_path: Path) -> None:
    path = tmp_path / "forms.parquet"
    pl.DataFrame(
        {"id": [1], "took": [1]},
        schema={"id": pl.Int64, "took": pl.Duration("ms")},
    ).with_columns(bytes=pl.lit(b"\xff", pl.Binary)).write_parquet(path)

    assert read_frame(path).to_dicts() == [{"id": "1", "took": "PT0.001S", "bytes": "ff"}]


# The formats agree on the text of ordinary values and disagree on four of them,
# and on one row: see the interior-row tests below.
# None of the four is the reader's to reconcile, and each is closed by a ruling
# that already exists: ``examine.DIVERGENCES`` lists them, with the ruling that
# settles each, and is the one place they are listed. Reconciling any of them
# here would mean the reader deciding what a value *means*, which is the
# column-level type inference ADR-0017 exists to refuse.
#
# Note what this costs: the blank cell, the trailing zero and the boolean case
# are settled before a row hash is ever compared, but the date is not — its
# ruling sits in the window — so a keyed join on a date column across a
# workbook and a csv is a known gap, carried until the window lands.
@dataclass(frozen=True)
class Divergence:
    """One value two formats hand on as different text, and which of ``DIVERGENCES`` it is."""

    named: str
    left: Path
    right: Path
    column: str
    left_text: str | None
    right_text: str | None


def a_blank_cell(directory: Path) -> Divergence:
    """A csv comma with nothing after it reads as missing; a stored empty cell reads as empty."""
    return Divergence(
        named="blank cell",
        left=write_csv(directory / "blank.csv", ("id", "note"), [("1", "")]),
        right=xlsx.write_workbook(
            directory / "blank.xlsx",
            [xlsx.text_row(1, "id", "note"), xlsx.text_row(2, "1", "")],
            "A1:B2",
        ),
        column="note",
        left_text=None,
        right_text="",
    )


def a_date(directory: Path) -> Divergence:
    """A workbook date is an instant, so it keeps the midnight a csv never wrote down."""
    return Divergence(
        named="date",
        left=write_csv(directory / "date.csv", ("when",), [("2025-08-05",)]),
        right=xlsx.write_workbook(
            directory / "date.xlsx",
            [xlsx.text_row(1, "when"), xlsx.row(2, xlsx.number_cell("A2", 45874, xlsx.DATE_STYLE))],
            "A1:A2",
        ),
        column="when",
        left_text="2025-08-05",
        right_text="2025-08-05 00:00:00",
    )


def a_trailing_zero(directory: Path) -> Divergence:
    """A csv keeps the digits it was given; a parquet float has no memory of them."""
    parquet = directory / "float.parquet"
    pl.DataFrame({"amount": [3.20]}).write_parquet(parquet)
    return Divergence(
        named="trailing zero",
        left=write_csv(directory / "float.csv", ("amount",), [("3.20",)]),
        right=parquet,
        column="amount",
        left_text="3.20",
        right_text="3.2",
    )


def a_capitalised_boolean(directory: Path) -> Divergence:
    """A csv keeps the case it was written in; a parquet boolean has no case to keep."""
    parquet = directory / "bool.parquet"
    pl.DataFrame({"flag": [True]}).write_parquet(parquet)
    return Divergence(
        named="boolean case",
        left=write_csv(directory / "bool.csv", ("flag",), [("TRUE",)]),
        right=parquet,
        column="flag",
        left_text="TRUE",
        right_text="true",
    )


@pytest.mark.parametrize(
    "build",
    [a_blank_cell, a_date, a_trailing_zero, a_capitalised_boolean],
    ids=lambda build: build.__name__,
)
def test_where_the_formats_do_not_converge(
    tmp_path: Path, build: Callable[[Path], Divergence]
) -> None:
    """The named limit of the convergence claim: four values, each two different texts.

    Pinned rather than fixed, so that if a reader ever starts reconciling one of
    these it is a decision someone took and not a silent change of meaning. And
    each is one ``DIVERGENCES`` names, which is what the harness's cross-format
    agreement settles and nothing more.
    """
    case = build(tmp_path)

    left = read_frame(case.left)
    right = read_frame(case.right)

    assert left[case.column][0] == case.left_text
    assert right[case.column][0] == case.right_text
    assert left.hash_rows().to_list() != right.hash_rows().to_list()
    settled = DIVERGENCES[case.named].normalised(pl.col(case.column))
    assert left.select(settled).equals(right.select(settled))


# fastexcel samples the first 1,000 rows to infer a dtype, so a text value below
# that line is the one a native-dtype read would silently null (ADR-0017).
TEXT_VALUE_ROWS = [1, 500, 1_200]


@pytest.mark.parametrize("offending_row", TEXT_VALUE_ROWS)
def test_a_text_value_in_a_numeric_workbook_column_survives(
    tmp_path: Path, offending_row: int
) -> None:
    rows = [xlsx.text_row(1, "id", "amount")]
    for index in range(1_201):
        number = index + 2
        amount = "n/a" if index == offending_row else None
        rows.append(
            xlsx.row(
                number,
                xlsx.number_cell(f"A{number}", index),
                xlsx.text_cell(f"B{number}", amount)
                if amount is not None
                else xlsx.number_cell(f"B{number}", index * 10),
            )
        )
    path = xlsx.write_workbook(tmp_path / "mixed.xlsx", rows, "A1:B1202")

    frame = read_frame(path)

    assert frame.height == 1_201
    assert frame["amount"][offending_row] == "n/a"


@pytest.mark.parametrize("offending_row", TEXT_VALUE_ROWS)
def test_a_text_value_in_a_numeric_csv_column_survives(tmp_path: Path, offending_row: int) -> None:
    rows = [
        (str(index), "n/a" if index == offending_row else str(index * 10)) for index in range(1_201)
    ]
    path = write_csv(tmp_path / "mixed.csv", ("id", "amount"), rows)

    frame = read_frame(path)

    assert frame.height == 1_201
    assert frame["amount"][offending_row] == "n/a"


def test_a_date_formatted_cell_reads_as_a_date_not_a_serial_number(tmp_path: Path) -> None:
    """45874 is what the cell stores; 2025-08-05 is what Excel shows, and what we read."""
    rows = [
        xlsx.text_row(1, "when"),
        xlsx.row(2, xlsx.number_cell("A2", 45874, xlsx.DATE_STYLE)),
    ]
    path = xlsx.write_workbook(tmp_path / "dates.xlsx", rows, "A1:A2")

    assert read_frame(path)["when"][0].startswith("2025-08-05")


# A workbook number past the ninth decimal place (ADR-0043, ADR-0045).

EXACT = EXACT_NUMBERS


def digits_workbook(path: Path) -> Path:
    """Numbers calamine's text rounds, beside the cells an exact read must not touch."""
    cells = [
        (1e-10, "0.1000000001"),
        (1 / 3, "007"),
        (5, "true"),
        (2.5, "n/a"),
        (123456789.1234568, "x"),
    ]
    rows = [xlsx.text_row(1, "number", "text")]
    for number, (value, text) in enumerate(cells, start=2):
        rows.append(
            xlsx.row(
                number,
                xlsx.number_cell(f"A{number}", value),
                xlsx.text_cell(f"B{number}", text),
            )
        )
    rows.append(xlsx.row(7, xlsx.number_cell("A7", 45874, xlsx.DATE_STYLE)))
    return xlsx.write_workbook(path, rows, "A1:B7")


def test_a_workbook_number_reads_rounded_to_nine_places_by_default(tmp_path: Path) -> None:
    frame = read_frame(digits_workbook(tmp_path / "digits.xlsx"))

    assert frame["number"].to_list()[:5] == ["0", "0.333333333", "5", "2.5", "123456789.123456806"]


def test_a_workbook_number_reads_exact_when_asked(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(EXACT, "1")

    frame = read_frame(digits_workbook(tmp_path / "digits.xlsx"))

    assert frame["number"].to_list()[:5] == [
        "1e-10",
        "0.3333333333333333",
        "5",
        "2.5",
        # Calamine's long spelling is this same double, so nothing was lost.
        "123456789.123456806",
    ]
    assert frame["number"][5].startswith("2025-08-05")
    assert frame["text"].to_list()[:5] == ["0.1000000001", "007", "true", "n/a", "x"]


def test_the_float_digits_specimen_reads_the_doubles_it_stores_when_asked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Ticket 14's specimen. xlsxwriter wrote 16 significant digits, so ``0.1 + 0.2`` is ``0.3``."""
    monkeypatch.setenv(EXACT, "1")

    values = read_frame(SPECIMENS / "workbook-float-digits.xlsx")["value"]

    assert values.cast(pl.Float64).to_list() == [1e-10, 1 / 3, 0.3, 123456789.1234568, 1e308]
    assert values.to_list()[:2] == ["1e-10", "0.3333333333333333"]


def test_a_whole_number_past_int64_reads_when_asked_for_exact_numbers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Ticket 15's specimen: polars' float read would narrow its all-whole column to int64."""
    monkeypatch.setenv(EXACT, "1")
    path = SPECIMENS / "whole-number-past-int64.xlsx"

    assert read_frame(path)["value"].to_list() == ["9223372036854775808", "1"]
    assert read_typed(path).frame.collect()["value"].to_list() == [2.0**63, 1.0]


def test_a_whole_1e308_reads_when_asked_for_exact_numbers(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(EXACT, "1")
    rows = [xlsx.text_row(1, "number")]
    for number, value in enumerate([1e308, 1], start=2):
        rows.append(xlsx.row(number, xlsx.number_cell(f"A{number}", value)))
    path = xlsx.write_workbook(tmp_path / "huge.xlsx", rows, "A1:A3")

    assert read_frame(path)["number"].cast(pl.Float64).to_list() == [1e308, 1.0]
    assert read_typed(path).frame.collect()["number"].to_list() == [1e308, 1.0]


def test_the_viewer_holds_an_exact_workbook_number_as_its_float(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(EXACT, "1")
    numbers = [1e-10, 1 / 3, 2.5]
    rows = [xlsx.text_row(1, "number")]
    for number, value in enumerate(numbers, start=2):
        rows.append(xlsx.row(number, xlsx.number_cell(f"A{number}", value)))
    path = xlsx.write_workbook(tmp_path / "numbers.xlsx", rows, "A1:A4")

    column = read_typed(path).frame.collect()["number"]

    assert column.dtype == pl.Float64
    assert column.to_list() == numbers


def test_an_exact_read_and_a_rounded_one_are_two_parquets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The window's engines share a cache, and they need not agree on the setting."""
    path = digits_workbook(tmp_path / "digits.xlsx")
    rounded = read_table(path)
    monkeypatch.setenv(EXACT, "1")
    exact = read_table(path)

    assert rounded.parquet != exact.parquet
    assert exact.frame.collect()["number"][0] == "1e-10"


def test_an_exact_read_changes_nothing_but_a_workbook(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A csv holds the digits it was written with, so the setting has nothing to fix there."""
    path = write_csv(tmp_path / "digits.csv", ("number",), [("0.3333333333333333",), ("1e-10",)])
    plain = read_table(path)
    monkeypatch.setenv(EXACT, "1")

    assert read_table(path).parquet == plain.parquet


def test_a_trailing_blank_row_is_dropped(tmp_path: Path) -> None:
    """Range says seven rows, cells stop at six: the trailing blank is not in the file."""
    rows = [xlsx.text_row(1, "id", "name"), *(numbered_row(n) for n in range(2, 7))]
    path = xlsx.write_workbook(tmp_path / "trailing.xlsx", rows, "A1:B7")

    frame = read_frame(path)

    assert frame.height == 5
    assert frame["id"].to_list() == ["1", "2", "3", "4", "5"]


def rows_with_an_interior_gap(gap: list[str]) -> list[str]:
    """Rows 1-7 where row 4 is whatever ``gap`` says it is — including nothing at all."""
    return [
        xlsx.text_row(1, "id", "name"),
        *(numbered_row(n) for n in (2, 3)),
        *gap,
        *(numbered_row(n) for n in (5, 6, 7)),
    ]


@pytest.mark.parametrize(
    ("case", "gap"),
    [("absent", []), ("present-but-empty", [xlsx.row(4)])],
)
def test_an_interior_row_with_no_stored_cells_is_dropped_and_the_rows_below_shift_up(
    tmp_path: Path, case: str, gap: list[str]
) -> None:
    """The named cost of ADR-0017: the gap collapses, and it is visible in the alignment."""
    rows = rows_with_an_interior_gap(gap)
    path = xlsx.write_workbook(tmp_path / f"{case}.xlsx", rows, "A1:B7")

    frame = read_frame(path)

    assert frame.height == 5
    assert frame["id"].to_list() == ["1", "2", "4", "5", "6"]


def test_a_row_with_nothing_stored_is_one_a_csv_keeps_and_a_divergence_leaves_out(
    tmp_path: Path,
) -> None:
    """The same gap exported as a csv is a line of delimiters, and a row of missing cells.

    So a workbook and its own csv export read a row apart, which is what
    ``DIVERGENCES`` names and settles where it is asked to, and nowhere else.
    """
    workbook = xlsx.write_workbook(tmp_path / "gap.xlsx", rows_with_an_interior_gap([]), "A1:B7")
    rows = [("1", "n1"), ("2", "n2"), ("", ""), ("4", "n4"), ("5", "n5"), ("6", "n6")]
    csv = write_csv(tmp_path / "gap.csv", ("id", "name"), rows)

    from_workbook, from_csv = read_frame(workbook), read_frame(csv)

    assert from_workbook.height == 5
    assert from_csv.row(2) == (None, None)
    assert not agreeing(from_csv).equals(agreeing(from_workbook))
    settled = ("row with nothing stored",)
    assert agreeing(from_csv, settled).equals(agreeing(from_workbook, settled))


def test_an_interior_row_whose_cells_are_stored_but_empty_is_kept(tmp_path: Path) -> None:
    """A row Excel actually touched stores cells, and a blank row is data (ADR-0014)."""
    rows = rows_with_an_interior_gap([xlsx.text_row(4, "", "")])
    path = xlsx.write_workbook(tmp_path / "stored-blank.xlsx", rows, "A1:B7")

    frame = read_frame(path)

    assert frame.height == 6
    # An empty string, not a null: which of the two decides whether this row
    # hashes the same as the blank row a csv would give (see the divergence test).
    assert frame["id"].to_list() == ["1", "2", "", "4", "5", "6"]


def test_an_unsupported_extension_is_named_rather_than_attempted(tmp_path: Path) -> None:
    path = tmp_path / "notes.txt"
    path.write_text("id,name\n1,alice\n", encoding="utf-8")

    with pytest.raises(EngineError) as raised:
        read_table(path)

    assert raised.value.code == UNSUPPORTED_FORMAT
    assert "notes.txt" in raised.value.message
    assert ".csv" in raised.value.message
    assert raised.value.data["path"] == str(path)


SELECTION = REPOSITORY / "src" / "selection.ts"
"""Where the extension keeps the one list of extensions it offers Captain Grid for."""


def test_the_extension_offers_itself_for_every_format_the_engine_reads_and_no_other(
    tmp_path: Path,
) -> None:
    """A format added to the engine or to the extension's list, and not the other, fails here.

    The list is read as text, as ``menus.test.ts`` reads the manifest's clauses.
    """
    offered = re.search(r"export const TABULAR = \[(?P<listed>[^\]]*)\]", SELECTION.read_text())
    assert offered, SELECTION
    with pytest.raises(EngineError) as raised:
        read_table(tmp_path / "notes.txt")

    assert raised.value.code == UNSUPPORTED_FORMAT
    assert raised.value.data["supported"] == sorted(re.findall(r'"(\.[a-z]+)"', offered["listed"]))


def test_a_file_that_is_not_there_is_named(tmp_path: Path) -> None:
    path = tmp_path / "missing.csv"

    with pytest.raises(EngineError) as raised:
        read_table(path)

    assert raised.value.code == UNREADABLE_FILE
    assert "missing.csv" in raised.value.message


@pytest.mark.parametrize("name", ["missing.csv", "missing.parquet", "missing.arrow"])
@pytest.mark.parametrize("read", [read_table, read_typed])
def test_a_file_that_is_not_there_says_so_in_its_data(
    tmp_path: Path, name: str, read: Callable[[Path], object]
) -> None:
    """The tab heads a missing file "not there" by this, not by the sentence (ADR-0018)."""
    with pytest.raises(EngineError) as raised:
        read(tmp_path / name)

    assert raised.value.data["missing"] is True


def test_a_file_that_is_there_and_broken_is_not_called_missing(tmp_path: Path) -> None:
    path = tmp_path / "broken.xlsx"
    path.write_bytes(BROKEN_FILES[".xlsx"])

    with pytest.raises(EngineError) as raised:
        read_table(path)

    assert "missing" not in raised.value.data


# What "broken" means depends on the format: a csv is text, so it takes bytes that
# are not text at all, while the binary formats take anything that is not them.
BROKEN_FILES = {
    # Bytes that are not UTF-8 are not this any more: they are a legacy
    # encoding, detected and read. A row wider than the header still is.
    ".csv": b"id,name\n1,alice,extra,fields\n",
    ".xlsx": b"\x00\x01\x02 not a workbook",
    ".parquet": b"\x00\x01\x02 not a parquet file",
    ".arrow": b"\x00\x01\x02 not an arrow file",
    ".jsonl": b'{"id": 1}\nnot a line of json\n',
}


@pytest.mark.parametrize("suffix", sorted(BROKEN_FILES))
def test_a_file_that_cannot_be_read_gives_a_reason_and_not_a_traceback(
    tmp_path: Path, suffix: str
) -> None:
    path = tmp_path / f"broken{suffix}"
    path.write_bytes(BROKEN_FILES[suffix])

    with pytest.raises(EngineError) as raised:
        read_table(path)

    assert raised.value.code == UNREADABLE_FILE
    assert path.name in raised.value.message
    assert raised.value.data["reason"]


@pytest.mark.parametrize("format_name", ["csv", "xlsx", "parquet"])
def test_a_file_with_a_header_and_no_rows_is_an_empty_table_not_a_failure(
    tmp_path: Path, format_name: str
) -> None:
    """A side with nothing on it is a comparison the corpus already records, not an error."""
    if format_name == "csv":
        path = write_csv(tmp_path / "header.csv", ("id", "name"), [])
    elif format_name == "xlsx":
        rows = [xlsx.text_row(1, "id", "name")]
        path = xlsx.write_workbook(tmp_path / "header.xlsx", rows, "A1:B1")
    else:
        path = tmp_path / "header.parquet"
        pl.DataFrame({"id": [], "name": []}).write_parquet(path)

    frame = read_frame(path)

    assert frame.height == 0
    assert frame.columns == ["id", "name"]
    assert frame.dtypes == [pl.String, pl.String]


def test_a_csv_with_nothing_in_it_at_all_is_a_named_failure(tmp_path: Path) -> None:
    """No header means no columns, so there is no table here to put beside another one.

    The line this draws is deliberate, and the header-only case above is the other
    side of it: an empty table has a schema and compares fine, an empty file has
    neither and is the "unreadable or unsupported file" the ticket asks be named.
    """
    path = tmp_path / "empty.csv"
    path.write_bytes(b"")

    with pytest.raises(EngineError) as raised:
        read_table(path)

    assert raised.value.code == UNREADABLE_FILE


def test_a_workbook_that_is_a_zip_but_not_a_workbook_is_a_named_failure(tmp_path: Path) -> None:
    path = tmp_path / "impostor.xlsx"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("hello.txt", "not a workbook")

    with pytest.raises(EngineError) as raised:
        read_table(path)

    assert raised.value.code == UNREADABLE_FILE


def test_a_csv_reports_its_own_header_row(tmp_path: Path) -> None:
    """Polars calls a file's second ``price`` ``price_duplicated_0``; the file does not.

    The headers are what the columns pair by and what the grid draws (ADR-0030),
    so what comes back is the file's own row, duplicates and blanks and all.
    """
    path = write_csv(
        tmp_path / "duplicates.csv", ("price", "price", "", "note"), [("1", "2", "3", "x")]
    )

    assert read_table(path).columns == ("price", "price", "", "note")


def test_a_workbook_reports_its_own_header_row(tmp_path: Path) -> None:
    """Calamine names a second ``price`` ``price_1`` and a blank header ``column_3``."""
    rows = [xlsx.text_row(1, "price", "price", "", "note"), xlsx.text_row(2, "1", "2", "3", "x")]
    path = xlsx.write_workbook(tmp_path / "duplicates.xlsx", rows, "A1:D2")

    assert read_table(path).columns == ("price", "price", "", "note")


def test_a_workbook_with_duplicate_headers_still_holds_every_column_s_rows(tmp_path: Path) -> None:
    """The headers may repeat; the values behind them are three separate columns."""
    rows = [xlsx.text_row(1, "price", "price", "price"), xlsx.text_row(2, "10", "11", "12")]
    path = xlsx.write_workbook(tmp_path / "three.xlsx", rows, "A1:C2")

    assert read_frame(path).rows() == [("10", "11", "12")]


# A workbook of several sheets, and a csv that is not comma-separated UTF-8: the
# two files a [[source]] exists for. Each sheet holds its own name in its one
# row, so which sheet was read is a value rather than an inference.


def three_sheets(tmp_path: Path) -> Path:
    return xlsx.write_sheets(
        tmp_path / "quarters.xlsx",
        [
            (name, [xlsx.text_row(1, "id", "quarter"), xlsx.text_row(2, "1", name)], "A1:B2")
            for name in ("Q1", "Q2", "Q3")
        ],
    )


def test_a_workbook_reads_its_first_sheet_when_none_is_picked(tmp_path: Path) -> None:
    table = read_table(three_sheets(tmp_path))

    assert table.frame.collect().rows() == [("1", "Q1")]
    assert table.described.sheets == ("Q1", "Q2", "Q3")
    assert table.described.sheet == "Q1"


def test_a_workbook_reads_the_sheet_it_is_asked_for(tmp_path: Path) -> None:
    table = read_table(three_sheets(tmp_path), Source(sheet="Q3"))

    assert table.frame.collect().rows() == [("1", "Q3")]
    assert table.described.sheet == "Q3"


def test_two_sheets_of_one_workbook_are_two_tables(tmp_path: Path) -> None:
    """The [[normalised parquet]] is per source *and* per sheet, or the second read is the first."""
    path = three_sheets(tmp_path)

    first = read_table(path, Source(sheet="Q1"))
    second = read_table(path, Source(sheet="Q2"))

    assert first.parquet != second.parquet
    assert second.frame.collect().rows() == [("1", "Q2")]


def test_a_sheet_the_workbook_no_longer_has_reads_the_first_and_says_so(tmp_path: Path) -> None:
    """A renamed tab does not make the pair unopenable; it makes it say what it did instead."""
    table = read_table(three_sheets(tmp_path), Source(sheet="Summary"))

    assert table.frame.collect().rows() == [("1", "Q1")]
    assert table.described.sheet == "Q1"
    assert table.described.missing_sheet == "Summary"


def test_a_csv_says_it_has_no_sheets(tmp_path: Path) -> None:
    path = write_csv(tmp_path / "plain.csv", ("id", "name"), [("1", "a")])

    assert read_table(path).described.sheets == ()
    assert read_table(path).described.format == "csv"


@pytest.mark.parametrize(("delimiter", "name"), [(";", "semicolon"), ("\t", "tab"), ("|", "pipe")])
def test_a_csv_s_delimiter_is_detected(tmp_path: Path, delimiter: str, name: str) -> None:
    path = tmp_path / f"{name}.csv"
    path.write_text(
        "\n".join(delimiter.join(row) for row in [("id", "name", "amount"), ("1", "a,b", "2,5")])
        + "\n",
        encoding="utf-8",
    )

    table = read_table(path)

    assert table.columns == ("id", "name", "amount")
    assert table.frame.collect().rows() == [("1", "a,b", "2,5")]
    assert table.described.delimiter == delimiter
    assert table.described.detected_delimiter == delimiter


def test_a_quoted_comma_does_not_outvote_the_real_delimiter(tmp_path: Path) -> None:
    path = tmp_path / "quoted.csv"
    path.write_text('id;note\n1;"a, b, c"\n2;"d, e"\n', encoding="utf-8")

    assert read_table(path).described.delimiter == ";"


def test_a_one_column_csv_is_comma_separated(tmp_path: Path) -> None:
    path = tmp_path / "one.csv"
    path.write_text("id\n1\n2\n", encoding="utf-8")

    table = read_table(path)

    assert table.described.delimiter == ","
    assert table.frame.collect().rows() == [("1",), ("2",)]


def test_a_delimiter_override_beats_detection(tmp_path: Path) -> None:
    """Detection that guessed wrong is what the override is for: it is obeyed, not re-guessed."""
    path = tmp_path / "commas.csv"
    path.write_text("id;name,x\n1;a,y\n", encoding="utf-8")

    table = read_table(path, Source(delimiter=";"))

    assert table.columns == ("id", "name,x")
    assert table.described.delimiter == ";"
    assert table.described.detected_delimiter == ","


def test_a_windows_1252_csv_is_detected_and_read_as_what_it_says(tmp_path: Path) -> None:
    path = tmp_path / "legacy.csv"
    path.write_bytes("id,name\n1,café\n2,€5\n".encode("windows-1252"))

    table = read_table(path)

    assert table.frame.collect().rows() == [("1", "café"), ("2", "€5")]
    assert table.described.encoding == "windows-1252"
    assert table.described.detected_encoding == "windows-1252"


def test_a_non_utf8_byte_past_the_detection_sample_is_still_read(tmp_path: Path) -> None:
    """Detection samples the start of the file; a legacy byte at row 100,000 is not in it."""
    path = tmp_path / "late.csv"
    lines = ["id,name", *(f"{n},plain" for n in range(100_000)), "100000,café"]
    path.write_bytes(("\n".join(lines) + "\n").encode("windows-1252"))

    table = read_table(path)

    assert table.frame.collect().row(-1) == ("100000", "café")
    assert table.described.encoding == "windows-1252"


def test_a_utf8_csv_with_a_byte_order_mark_does_not_put_it_in_the_first_header(
    tmp_path: Path,
) -> None:
    path = tmp_path / "bom.csv"
    path.write_bytes("id,name\n1,é\n".encode("utf-8-sig"))

    table = read_table(path)

    assert table.columns == ("id", "name")
    assert table.described.encoding == "utf-8"


def test_an_encoding_override_beats_detection(tmp_path: Path) -> None:
    """Latin-1 and UTF-8 agree on ASCII, so a sample with no accent detects UTF-8."""
    path = tmp_path / "latin.csv"
    path.write_bytes("id,name\n1,Ã©\n".encode("latin-1"))

    as_detected = read_table(path).frame.collect().rows()
    overridden = read_table(path, Source(encoding="latin-1"))

    assert as_detected == [("1", "é")]
    assert overridden.frame.collect().rows() == [("1", "Ã©")]
    assert overridden.described.encoding == "latin-1"
    assert overridden.described.detected_encoding == "utf-8"


def test_a_utf16_csv_is_read(tmp_path: Path) -> None:
    path = tmp_path / "wide.csv"
    path.write_bytes("id\tname\n1\tü\n".encode("utf-16"))

    table = read_table(path)

    assert table.frame.collect().rows() == [("1", "ü")]
    assert table.described.encoding == "utf-16"
    assert table.described.delimiter == "\t"


# A ``.tsv`` is a csv split by tabs: the csv reader reads it, detection finds its
# tab, and the pickers can still say otherwise.


def test_a_tsv_is_read_as_a_csv_on_both_paths_its_tab_detected(tmp_path: Path) -> None:
    path = tmp_path / "orders.tsv"
    path.write_text("id\tname\tamount\n1\talice\t2.5\n", encoding="utf-8")

    for table in (read_table(path), read_typed(path)):
        assert table.columns == ("id", "name", "amount")
        assert table.described.format == "csv"
        assert table.described.delimiter == "\t"
        assert table.described.detected_delimiter == "\t"
    assert read_typed(path).frame.collect().rows() == [(1, "alice", 2.5)]


def test_a_tsv_whose_cells_hold_commas_is_not_split_by_them(tmp_path: Path) -> None:
    """Every row holds more commas than tabs, the same number each time: a csv would split by
    them, and a file that says it is split by tabs is not."""
    path = tmp_path / "people.tsv"
    path.write_text(
        "last, first, middle\tcity, country\nDoe, Jane, Q\tParis, FR\nRoe, Rick, J\tRome, IT\n",
        encoding="utf-8",
    )

    table = read_table(path)

    assert table.columns == ("last, first, middle", "city, country")
    assert table.frame.collect().rows() == [
        ("Doe, Jane, Q", "Paris, FR"),
        ("Roe, Rick, J", "Rome, IT"),
    ]
    assert table.described.detected_delimiter == "\t"


def test_a_tsv_s_delimiter_override_beats_its_tab(tmp_path: Path) -> None:
    path = tmp_path / "commas.tsv"
    path.write_text("id,name\n1,a\n", encoding="utf-8")

    as_detected = read_table(path)
    overridden = read_table(path, Source(delimiter=","))

    assert as_detected.described.detected_delimiter == ","
    assert overridden.columns == ("id", "name")
    assert overridden.described.delimiter == ","


@pytest.mark.parametrize(
    "text",
    ["name\nDoe, Jane\nRoe, Rick\n", "a\tb\tc\nx, y\tz\n"],
    ids=["one column", "a row cut short"],
)
def test_a_tsv_nothing_splits_evenly_is_still_split_by_tabs(tmp_path: Path, text: str) -> None:
    """Where no delimiter splits every row the same way, a csv falls back to the comma, and a
    file that names its tab falls back to that."""
    path = tmp_path / "uneven.tsv"
    path.write_text(text, encoding="utf-8")

    assert read_table(path).described.detected_delimiter == "\t"


@pytest.mark.parametrize("exact", [False, True])
def test_a_workbooks_text_parquet_has_row_groups_of_the_csv_size(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, exact: bool
) -> None:
    """ADR-0088: a workbook's text parquet is split as a csv's is, in ``ROW_GROUP`` rows."""
    rows = ROW_GROUP + 100
    monkeypatch.setenv(EXACT_NUMBERS, "1" if exact else "0")
    sheet = [xlsx.text_row(1, "id")] + [
        xlsx.row(number, xlsx.number_cell(f"A{number}", number)) for number in range(2, rows + 2)
    ]
    path = xlsx.write_workbook(tmp_path / "long.xlsx", sheet, f"A1:A{rows + 1}")

    parquet = read_table(path).parquet

    assert parquet is not None
    assert group_rows(parquet) == [ROW_GROUP, 100]


def test_a_frame_written_as_a_workbook_reads_back_cell_for_cell(tmp_path: Path) -> None:
    """``xlsx.write_frame`` writes the budget's large workbook with no Python per row: each
    value, an escaped one too, comes back as it went in, and a null as an empty cell."""
    frame = pl.DataFrame(
        {"id": ["1", "2", "3"], "note": ["a & b", None, "<c>"], "last": ["x", "y", "z"]}
    )

    read = read_frame(xlsx.write_frame(tmp_path / "frame.xlsx", frame))

    assert read.columns == ["id", "note", "last"]
    assert read.rows() == [("1", "a & b", "x"), ("2", None, "y"), ("3", "<c>", "z")]
