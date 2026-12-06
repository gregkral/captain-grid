"""A [[header row]] below the file's first row: the rows above it are not read (ADR-0064).

Each file is built as raw bytes or literal sheet XML at test time (ADR-0014),
goes through ``examine`` on both paths, and is held to the invariants beside the
rows under its real header. The rows above the header row are not names, not
data and not a vote in detection. The header row counts file rows from 0, as
the grid numbers them: a quoted line break does not start a row, an Excel ``sep=`` line is
not a row, and a blank line is one. A header row past the file's end refuses the
file by the setting's name.
"""

from collections.abc import Iterator, Mapping, Sequence
from datetime import date, datetime
from pathlib import Path

import polars as pl
import pytest
from examine import Compared, Examined, Viewed, assert_invariants, examine
from xlsx_fixtures import text_row, write_workbook

from captain_grid_engine import cache
from captain_grid_engine.column_types import INTEGER, TEXT
from captain_grid_engine.compare import compare
from captain_grid_engine.errors import UNREADABLE_FILE, EngineError
from captain_grid_engine.profile import NO_HEADER_ROW, HeaderRow, Profile
from captain_grid_engine.proposal import propose_key
from captain_grid_engine.reader import EXACT_NUMBERS, Source, read_table, read_typed


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No converted parquet outlives a test, so each file is read from scratch."""
    cache.discard()
    yield
    cache.discard()


def written(path: Path, data: bytes) -> Path:
    """``data`` written to ``path`` as it stands: the bytes are the file."""
    path.write_bytes(data)
    return path


def held(
    path: Path, header_row: HeaderRow, rows: Sequence[Sequence[str | None]], **given: str
) -> Examined:
    """``path`` examined under ``header_row``, and held to every invariant beside ``rows``."""
    examined = examine(path, Source(header_row=header_row, **given))
    assert_invariants(examined, pl.DataFrame(rows, orient="row"))
    return examined


def compared(examined: Examined) -> Compared:
    """The comparison path's outcome, which must be a reading."""
    assert isinstance(examined.compared, Compared), examined.compared
    return examined.compared


def viewed(examined: Examined) -> Viewed:
    """The viewer path's outcome, which must be a reading."""
    assert isinstance(examined.viewed, Viewed), examined.viewed
    return examined.viewed


def read_from(
    examined: Examined,
    header_row: HeaderRow,
    columns: tuple[str, ...],
    rows: Sequence[tuple[str | None, ...]],
) -> None:
    """Both paths read ``columns`` as the names and ``rows`` as the data, and say ``header_row``."""
    table = compared(examined).table
    assert table.columns == columns
    assert compared(examined).text.rows() == rows
    assert [column.name for column in viewed(examined).columns] == list(columns)
    for described in (table.described, viewed(examined).view.table.described):
        assert described.header_row == header_row


TITLED = b"Monthly report\nprinted 2026-10-01\nid,name\n1,Alice\n2,Bob\n"
"""A csv with a title and a note above its real header, on row 2."""


def test_a_csv_s_title_rows_are_not_read(tmp_path: Path) -> None:
    examined = held(written(tmp_path / "titled.csv", TITLED), 2, [["1", "Alice"], ["2", "Bob"]])
    read_from(examined, 2, ("id", "name"), [("1", "Alice"), ("2", "Bob")])


def test_header_row_0_reads_the_first_row_as_the_names(tmp_path: Path) -> None:
    """The default: the title is the header, as before, and the rows under it are data."""
    path = written(tmp_path / "titled.csv", b"id,name\n1,Alice\n")
    examined = held(path, 0, [["1", "Alice"]])
    read_from(examined, 0, ("id", "name"), [("1", "Alice")])


def test_a_header_row_is_part_of_how_the_file_is_read(tmp_path: Path) -> None:
    """Read under 0 and then under 1, the same file is two readings, not the first one kept."""
    path = written(tmp_path / "titled.csv", b"Report,2026\nid,name\n1,Alice\n")
    assert read_table(path).columns == ("Report", "2026")
    assert read_table(path, Source(header_row=1)).columns == ("id", "name")
    assert read_table(path).columns == ("Report", "2026")


def test_an_excel_sep_line_is_not_counted_as_a_row(tmp_path: Path) -> None:
    path = written(tmp_path / "hinted.csv", b"sep=;\nMonthly report\nid;name\n1;Alice,B\n")
    examined = held(path, 1, [["1", "Alice,B"]])
    read_from(examined, 1, ("id", "name"), [("1", "Alice,B")])
    assert compared(examined).table.described.delimiter == ";"


def test_a_quoted_line_break_above_the_header_is_inside_one_row(tmp_path: Path) -> None:
    path = written(tmp_path / "quoted.csv", b'"Monthly\nreport"\nid,name\n1,Alice\n')
    examined = held(path, 1, [["1", "Alice"]])
    read_from(examined, 1, ("id", "name"), [("1", "Alice")])


def test_a_blank_line_above_the_header_is_a_row(tmp_path: Path) -> None:
    path = written(tmp_path / "blank.csv", b"Monthly report\n\nid,name\n1,Alice\n")
    examined = held(path, 2, [["1", "Alice"]])
    read_from(examined, 2, ("id", "name"), [("1", "Alice")])


def test_a_title_with_no_delimiter_does_not_make_the_file_one_column(tmp_path: Path) -> None:
    """Under header row 0 the title splits nothing, so no delimiter splits every row the same
    way; from the real header on, the semicolon does."""
    data = b"Monthly report\nid;name;amount\n1;Alice;10\n2;Bob;20\n"
    path = written(tmp_path / "titled.csv", data)
    assert read_table(path).width == 1

    examined = held(path, 1, [["1", "Alice", "10"], ["2", "Bob", "20"]])
    read_from(examined, 1, ("id", "name", "amount"), [("1", "Alice", "10"), ("2", "Bob", "20")])
    described = compared(examined).table.described
    assert described.delimiter == described.detected_delimiter == ";"
    assert not described.unsplit


def test_a_title_in_another_encoding_does_not_choose_the_encoding(tmp_path: Path) -> None:
    """A title in Windows-1252 over rows in UTF-8: the rows are what is read, so they decide."""
    data = "Caf\xe9 report\n".encode("cp1252") + "id,name\n1,Dvořák\n".encode()
    examined = held(written(tmp_path / "mixed.csv", data), 1, [["1", "Dvořák"]])
    read_from(examined, 1, ("id", "name"), [("1", "Dvořák")])
    assert compared(examined).table.described.detected_encoding == "utf-8"


def test_a_utf16_file_s_title_rows_are_not_read(tmp_path: Path) -> None:
    data = "Monthly report\r\nid\tname\r\n1\tAlice\r\n".encode("utf-16-le")
    examined = held(written(tmp_path / "unicode.csv", data), 1, [["1", "Alice"]])
    read_from(examined, 1, ("id", "name"), [("1", "Alice")])


def test_a_chosen_encoding_reads_from_the_header_row(tmp_path: Path) -> None:
    data = "Café report\nid,name\n1,Dvořák\n".encode("cp1250")
    path = written(tmp_path / "legacy.csv", data)
    examined = held(path, 1, [["1", "Dvořák"]], encoding="windows-1250")
    read_from(examined, 1, ("id", "name"), [("1", "Dvořák")])


def test_a_csv_with_no_header_row_reads_its_first_row_as_data(tmp_path: Path) -> None:
    """Under none every row is data, and the columns are named by their place from 1
    (ADR-0084)."""
    path = written(tmp_path / "bare.csv", b"1,Alice\n2,Bob\n")
    examined = held(path, NO_HEADER_ROW, [["1", "Alice"], ["2", "Bob"]])
    read_from(examined, NO_HEADER_ROW, ("column 1", "column 2"), [("1", "Alice"), ("2", "Bob")])


def test_a_csv_with_no_header_row_still_reads_a_sep_line_as_no_row(tmp_path: Path) -> None:
    """The ``sep=`` line names the delimiter, and the first row under it is data."""
    path = written(tmp_path / "hinted.csv", b"sep=;\nid;name\n1;Alice,B\n")
    examined = held(path, NO_HEADER_ROW, [["id", "name"], ["1", "Alice,B"]])
    read_from(examined, NO_HEADER_ROW, ("column 1", "column 2"), [("id", "name"), ("1", "Alice,B")])
    assert compared(examined).table.described.delimiter == ";"


def test_a_csv_with_no_header_row_is_detected_from_its_first_row(tmp_path: Path) -> None:
    """Every row votes for the delimiter and the encoding, the first one too."""
    path = written(tmp_path / "bare.csv", "Zoë;1\nAl;2\n".encode("cp1252"))
    examined = held(path, NO_HEADER_ROW, [["Zoë", "1"], ["Al", "2"]])
    described = compared(examined).table.described
    assert (described.delimiter, described.encoding) == (";", "windows-1252")


def test_a_csv_with_no_header_row_is_another_reading_of_the_file(tmp_path: Path) -> None:
    path = written(tmp_path / "titled.csv", b"id,name\n1,Alice\n")
    assert read_table(path, Source(header_row=NO_HEADER_ROW)).columns == ("column 1", "column 2")
    assert read_table(path).columns == ("id", "name")


def test_a_csv_with_one_row_and_no_header_row_is_not_past_its_end(tmp_path: Path) -> None:
    path = written(tmp_path / "one.csv", b"1,Alice\n")
    examined = held(path, NO_HEADER_ROW, [["1", "Alice"]])
    read_from(examined, NO_HEADER_ROW, ("column 1", "column 2"), [("1", "Alice")])


def test_two_csvs_with_no_header_row_pair_their_columns_by_place(tmp_path: Path) -> None:
    """``column 1`` pairs with ``column 1``: names, as any pair of names (ADR-0084)."""
    bare = Source(header_row=NO_HEADER_ROW)
    left = read_table(written(tmp_path / "left.csv", b"1,Alice\n2,Bob\n"), bare)
    right = read_table(written(tmp_path / "right.csv", b"1,Alice\n2,Bobby\n"), bare)
    paired = {
        (column.left_name, column.right_index) for column in compare(left, right, Profile()).columns
    }
    assert paired == {("column 1", 0), ("column 2", 1)}


def test_a_csv_with_no_header_row_pairs_no_column_with_a_named_one(tmp_path: Path) -> None:
    left = read_table(
        written(tmp_path / "left.csv", b"1,Alice\n"), Source(header_row=NO_HEADER_ROW)
    )
    right = read_table(written(tmp_path / "right.csv", b"id,name\n1,Alice\n"))
    columns = compare(left, right, Profile()).columns
    assert not any(column.paired for column in columns)


def test_the_key_proposal_names_a_column_of_csvs_with_no_header_row(tmp_path: Path) -> None:
    bare = Source(header_row=NO_HEADER_ROW)
    rows = b"".join(b"%d,x\n" % at for at in range(20))
    left = read_table(written(tmp_path / "left.csv", rows), bare)
    right = read_table(written(tmp_path / "right.csv", rows), bare)
    assert propose_key(left, right, Profile()).key_columns == ["column 1"]


TITLED_SHEET = [
    text_row(1, "Monthly report"),
    text_row(2, "printed 2026-10-01"),
    text_row(3, "id", "name"),
    text_row(4, "1", "Alice"),
    text_row(5, "2", "Bob"),
]
"""A sheet with a title and a note above its real header, on row 2 from 0."""


def test_a_sheet_s_title_rows_are_not_read(tmp_path: Path) -> None:
    path = write_workbook(tmp_path / "titled.xlsx", TITLED_SHEET, None)
    examined = held(path, 2, [["1", "Alice"], ["2", "Bob"]])
    read_from(examined, 2, ("id", "name"), [("1", "Alice"), ("2", "Bob")])


def test_a_sheet_s_rows_count_from_its_first_row_and_not_its_first_cell(tmp_path: Path) -> None:
    """A sheet whose first stored cell is on row 2: its header on Excel's row 3 is header row 2."""
    rows = [text_row(2, "Monthly report"), text_row(3, "id", "name"), text_row(4, "1", "Alice")]
    path = write_workbook(tmp_path / "low.xlsx", rows, None)
    examined = held(path, 2, [["1", "Alice"]])
    read_from(examined, 2, ("id", "name"), [("1", "Alice")])


def test_a_sheet_read_with_exact_numbers_skips_the_same_rows(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Read twice, as text and as floats (ADR-0045): both reads skip the title rows."""
    monkeypatch.setenv(EXACT_NUMBERS, "1")
    path = write_workbook(tmp_path / "titled.xlsx", TITLED_SHEET, None)
    examined = held(path, 2, [["1", "Alice"], ["2", "Bob"]])
    read_from(examined, 2, ("id", "name"), [("1", "Alice"), ("2", "Bob")])


def test_header_row_0_reads_a_sheet_from_its_first_stored_row_as_before(tmp_path: Path) -> None:
    rows = [text_row(3, "id", "name"), text_row(4, "1", "Alice")]
    path = write_workbook(tmp_path / "low.xlsx", rows, None)
    examined = held(path, 0, [["1", "Alice"]])
    read_from(examined, 0, ("id", "name"), [("1", "Alice")])


def test_a_sheet_read_with_no_header_row_reads_every_row_as_data(tmp_path: Path) -> None:
    sheet = [
        text_row(1, "Monthly report", "2026"),
        text_row(2, "id", "name"),
        text_row(3, "1", "Alice"),
    ]
    path = write_workbook(tmp_path / "titled.xlsx", sheet, None)
    rows = [["Monthly report", "2026"], ["id", "name"], ["1", "Alice"]]
    examined = held(path, NO_HEADER_ROW, rows)
    read_from(
        examined,
        NO_HEADER_ROW,
        ("column 1", "column 2"),
        [("Monthly report", "2026"), ("id", "name"), ("1", "Alice")],
    )


@pytest.mark.parametrize("exact", [False, True], ids=["rounded", "exact-numbers"])
def test_a_sheet_with_no_header_row_counts_from_its_first_row_and_not_its_first_cell(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, exact: bool
) -> None:
    """Excel's rows 1 and 2 are empty here: they are data rows 1 and 2, so each row's
    number is its Excel row. An empty row below the first cell is dropped, as under a
    header row (ADR-0017)."""
    if exact:
        monkeypatch.setenv(EXACT_NUMBERS, "1")
    rows = [text_row(3, "id", "name"), text_row(4, "1", "Alice"), text_row(6, "2", "Bob")]
    path = write_workbook(tmp_path / "low.xlsx", rows, None)
    data = [(None, None), (None, None), ("id", "name"), ("1", "Alice"), ("2", "Bob")]
    examined = held(path, NO_HEADER_ROW, data)
    read_from(examined, NO_HEADER_ROW, ("column 1", "column 2"), data)


def test_a_sheet_with_no_header_row_is_read_the_same_with_exact_numbers(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(EXACT_NUMBERS, "1")
    rows = [text_row(1, "id", "name"), text_row(2, "1", "Alice")]
    path = write_workbook(tmp_path / "plain.xlsx", rows, None)
    examined = held(path, NO_HEADER_ROW, [["id", "name"], ["1", "Alice"]])
    read_from(examined, NO_HEADER_ROW, ("column 1", "column 2"), [("id", "name"), ("1", "Alice")])


def refused(examined: Examined) -> str:
    """The sentence both paths refused the file with, marked as the header row's fault."""
    assert_invariants(examined)
    for outcome in (examined.compared, examined.viewed):
        assert isinstance(outcome, EngineError), outcome
        assert outcome.code == UNREADABLE_FILE
        assert outcome.data["refused"] == "header_row"
    assert isinstance(examined.compared, EngineError)
    assert isinstance(examined.viewed, EngineError)
    assert examined.compared.message == examined.viewed.message
    return examined.compared.message


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("short", b"id,name\n1,Alice\n"),
        ("blank-tail", b"id,name\n1,Alice\n\n\n\n"),
        ("hinted", b"sep=;\nid;name\n1;Alice\n"),
    ],
)
def test_a_header_row_past_a_csv_s_end_is_refused_by_name(
    tmp_path: Path, name: str, data: bytes
) -> None:
    message = refused(examine(written(tmp_path / f"{name}.csv", data), Source(header_row=50)))
    assert "header row is set past its last row" in message


def test_a_header_row_past_a_big_csv_s_sample_is_refused_by_name(tmp_path: Path) -> None:
    """Past the bytes detection reads, so the read itself finds the end."""
    data = b"id,name\n" + b"".join(b"%d,%s\n" % (at, b"x" * 40) for at in range(3_000))
    path = written(tmp_path / "long.csv", data)
    assert "header row is set past its last row" in refused(examine(path, Source(header_row=5_000)))


def test_a_header_row_past_a_sheet_s_end_is_refused_by_name(tmp_path: Path) -> None:
    path = write_workbook(tmp_path / "titled.xlsx", TITLED_SHEET, None)
    assert "header row is set past its last row" in refused(examine(path, Source(header_row=50)))


def test_a_header_row_on_a_sheet_s_last_row_reads_no_rows(tmp_path: Path) -> None:
    path = write_workbook(tmp_path / "titled.xlsx", TITLED_SHEET, None)
    table = read_table(path, Source(header_row=4))
    assert table.columns == ("2", "Bob")
    assert table.height == 0


def test_a_header_row_below_zero_is_refused_by_name(tmp_path: Path) -> None:
    path = written(tmp_path / "titled.csv", TITLED)
    assert "a header row is a row number from 0" in refused(examine(path, Source(header_row=-1)))


TITLED_PARQUET = {
    "Monthly report": ["id", "1", "2"],
    "column_2": ["name", "Alice", "Bob"],
}
"""A parquet written from a sheet with a title row: its real names are its first row."""


def parquet(path: Path, columns: Mapping[str, Sequence[object]]) -> Path:
    """``columns`` written to the parquet at ``path``, at the dtypes polars gives them."""
    pl.DataFrame(columns).write_parquet(path)
    return path


def test_header_row_0_reads_a_parquet_s_stored_names_and_scans_it_in_place(
    tmp_path: Path,
) -> None:
    """As before ADR-0078: the viewer writes nothing, and the comparison's parquet is the same."""
    path = parquet(tmp_path / "titled.parquet", TITLED_PARQUET)
    before = read_table(path).parquet
    examined = held(path, 0, [["id", "name"], ["1", "Alice"], ["2", "Bob"]])
    read_from(
        examined,
        0,
        ("Monthly report", "column_2"),
        [("id", "name"), ("1", "Alice"), ("2", "Bob")],
    )
    assert viewed(examined).view.table.parquet is None
    assert compared(examined).table.parquet == before
    assert read_table(path, Source(header_row=1)).parquet != before


def test_a_header_row_past_a_parquet_s_end_is_refused_by_name(tmp_path: Path) -> None:
    path = parquet(tmp_path / "titled.parquet", TITLED_PARQUET)
    assert "header row is set past its last row" in refused(examine(path, Source(header_row=4)))


def test_a_header_row_on_a_parquet_s_last_row_reads_no_rows(tmp_path: Path) -> None:
    path = parquet(tmp_path / "titled.parquet", TITLED_PARQUET)
    examined = examine(path, Source(header_row=3))
    assert compared(examined).table.columns == ("2", "Bob")
    assert compared(examined).text.height == 0
    assert [column.name for column in viewed(examined).columns] == ["2", "Bob"]
    assert viewed(examined).typed.height == 0


TYPED_FILES = (".parquet", ".arrow", ".feather", ".ipc", ".jsonl", ".ndjson")
"""Every typed file's extension: an Arrow file and JSON lines are read through the typed
parquet the cache keeps of them, and the header row applies to that copy (ADR-0078)."""


def typed_file(path: Path, columns: Mapping[str, Sequence[object]]) -> Path:
    """``columns`` written to ``path`` by the writer its extension names."""
    frame = pl.DataFrame(columns)
    if path.suffix == ".parquet":
        frame.write_parquet(path)
    elif path.suffix in (".jsonl", ".ndjson"):
        frame.write_ndjson(path)
    else:
        frame.write_ipc(path)
    return path


@pytest.mark.parametrize("extension", TYPED_FILES)
def test_a_typed_file_s_first_row_gives_its_names_under_header_row_1(
    tmp_path: Path, extension: str
) -> None:
    path = typed_file(tmp_path / f"titled{extension}", TITLED_PARQUET)
    examined = held(path, 1, [["1", "Alice"], ["2", "Bob"]])
    read_from(examined, 1, ("id", "name"), [("1", "Alice"), ("2", "Bob")])


@pytest.mark.parametrize("extension", TYPED_FILES)
def test_a_typed_file_s_rows_under_its_header_row_keep_the_types_it_stores(
    tmp_path: Path, extension: str
) -> None:
    columns = {"Report": ["amount", "10", "20"], "year": [2026, 1, 2]}
    examined = held(
        typed_file(tmp_path / f"typed{extension}", columns), 1, [["10", "1"], ["20", "2"]]
    )
    assert [column.type for column in viewed(examined).columns] == [TEXT, INTEGER]
    assert viewed(examined).typed.dtypes == [pl.String, pl.Int64]


@pytest.mark.parametrize("extension", TYPED_FILES[1:])
def test_header_row_0_reads_an_arrow_file_or_json_lines_from_the_typed_copy_it_has(
    tmp_path: Path, extension: str
) -> None:
    """As before ADR-0078: the stored names, from the typed copy already written, not again."""
    path = typed_file(tmp_path / f"titled{extension}", TITLED_PARQUET)
    copy = read_typed(path).parquet
    assert copy is not None
    written_at = copy.stat().st_mtime_ns
    held(path, 1, [["1", "Alice"], ["2", "Bob"]])
    examined = held(path, 0, [["id", "name"], ["1", "Alice"], ["2", "Bob"]])
    read_from(
        examined,
        0,
        ("Monthly report", "column_2"),
        [("id", "name"), ("1", "Alice"), ("2", "Bob")],
    )
    assert viewed(examined).view.table.parquet == copy
    assert copy.stat().st_mtime_ns == written_at


@pytest.mark.parametrize("extension", TYPED_FILES[1:])
def test_a_header_row_past_a_typed_file_s_end_is_refused_by_name(
    tmp_path: Path, extension: str
) -> None:
    path = typed_file(tmp_path / f"titled{extension}", TITLED_PARQUET)
    examined = examine(path, Source(header_row=4))
    assert "header row is set past its last row" in refused(examined)


@pytest.mark.parametrize("extension", TYPED_FILES)
def test_what_reading_found_says_a_typed_file_has_a_header_row(
    tmp_path: Path, extension: str
) -> None:
    """The UI offers the header row from this, as an Arrow file says ``parquet`` as its format."""
    path = typed_file(tmp_path / f"data{extension}", TITLED_PARQUET)
    examined = held(path, 0, [["id", "name"], ["1", "Alice"], ["2", "Bob"]])
    for described in (compared(examined).table.described, viewed(examined).view.table.described):
        assert described.headed
    csv = written(tmp_path / "plain.csv", b"id,name\n1,Alice\n")
    assert read_table(csv).described.headed


def names(examined: Examined) -> tuple[str, ...]:
    """The column names both paths read, which must be the same."""
    columns = compared(examined).table.columns
    assert tuple(column.name for column in viewed(examined).columns) == columns
    return columns


def test_a_parquet_s_typed_header_cells_give_the_names_the_tab_draws(tmp_path: Path) -> None:
    """A number, a date, a datetime and a boolean become their text, as the grid draws the cell."""
    columns = {
        "a": [7, 1],
        "b": [1.5, 2.0],
        "c": [date(2026, 10, 1), date(2026, 10, 2)],
        "d": [datetime(2026, 10, 1, 12, 30), datetime(2026, 10, 2, 8, 0)],
        "e": [True, False],
    }
    examined = examine(parquet(tmp_path / "typed.parquet", columns), Source(header_row=1))
    assert_invariants(examined)
    assert names(examined) == ("7", "1.5", "2026-10-01", "2026-10-01 12:30:00", "true")


def test_a_parquet_s_nested_header_cells_give_their_json_as_names(tmp_path: Path) -> None:
    columns = {"a": [{"x": 1, "y": "b"}, {"x": 2, "y": "c"}], "b": [[1, 2], [3]]}
    examined = examine(parquet(tmp_path / "nested.parquet", columns), Source(header_row=1))
    assert_invariants(examined)
    assert names(examined) == ('{"x":1,"y":"b"}', "[1,2]")


def test_a_parquet_s_null_and_binary_header_cells_are_named_as_a_csv_s_empty_cell(
    tmp_path: Path,
) -> None:
    """Bytes, and bytes in a list, have no text a user can read as a name (ADR-0078)."""
    columns = {
        "a": [None, "1"],
        "b": [b"\x00\x01", b"\x02"],
        "c": [[b"\x00"], [b"\x01"]],
        "d": ["id", "2"],
    }
    examined = examine(parquet(tmp_path / "blank.parquet", columns), Source(header_row=1))
    assert_invariants(examined)
    csv = examine(written(tmp_path / "blank.csv", b",,,id\n1,,,2\n"))
    assert names(examined) == names(csv) == ("", "", "", "id")


def test_a_parquet_s_equal_header_cells_share_a_name_as_a_csv_s_do(tmp_path: Path) -> None:
    columns = {"a": ["id", "1"], "b": [None, "x"], "c": ["id", "2"]}
    examined = held(parquet(tmp_path / "shared.parquet", columns), 1, [["1", "x", "2"]])
    csv = held(written(tmp_path / "shared.csv", b"id,,id\n1,x,2\n"), 0, [["1", "x", "2"]])
    assert names(examined) == names(csv) == ("id", "", "id")


def test_column_alignment_pairs_a_parquet_s_columns_by_its_header_row_s_names(
    tmp_path: Path,
) -> None:
    """A csv whose header row is the parquet's typed first row, in another order."""
    columns = {"a": [2026, 1], "b": [date(2026, 10, 1), date(2026, 1, 2)], "c": ["name", "Al"]}
    left = read_table(parquet(tmp_path / "typed.parquet", columns), Source(header_row=1))
    right = read_table(written(tmp_path / "typed.csv", b"name,2026-10-01,2026\nAl,2026-01-02,1\n"))
    paired = {
        (column.left_name, column.right_index) for column in compare(left, right, Profile()).columns
    }
    assert paired == {("2026", 2), ("2026-10-01", 1), ("name", 0)}


@pytest.mark.parametrize("extension", TYPED_FILES)
def test_a_typed_file_with_no_header_row_reads_its_stored_names_as_row_1(
    tmp_path: Path, extension: str
) -> None:
    """The stored names are data, and the columns are named by their place (ADR-0084)."""
    path = typed_file(tmp_path / f"titled{extension}", TITLED_PARQUET)
    rows = [["Monthly report", "column_2"], ["id", "name"], ["1", "Alice"], ["2", "Bob"]]
    examined = held(path, NO_HEADER_ROW, rows)
    read_from(examined, NO_HEADER_ROW, ("column 1", "column 2"), [tuple(row) for row in rows])


@pytest.mark.parametrize("extension", TYPED_FILES)
def test_a_typed_file_with_no_header_row_reads_its_columns_that_are_not_text_as_text(
    tmp_path: Path, extension: str
) -> None:
    """A name is text, so the number column is text and the text column keeps its type."""
    columns = {"amount": [10, 20], "name": ["Alice", "Bob"]}
    path = typed_file(tmp_path / f"typed{extension}", columns)
    examined = held(path, NO_HEADER_ROW, [["amount", "name"], ["10", "Alice"], ["20", "Bob"]])
    assert [column.type for column in viewed(examined).columns] == [TEXT, TEXT]
    assert viewed(examined).typed.dtypes == [pl.String, pl.String]
    assert compared(examined).table.types == (TEXT, TEXT)


def test_a_parquet_with_no_header_row_reads_each_cell_by_the_text_a_header_cell_takes(
    tmp_path: Path,
) -> None:
    """The text ADR-0078 gives a header cell: a number, a date or a datetime as the grid
    draws it, a nested cell as JSON, and a missing cell still missing."""
    columns = {
        "a": [7, None],
        "b": [date(2026, 10, 1), date(2026, 10, 2)],
        "c": [datetime(2026, 10, 1, 12, 30), None],
        "d": [{"x": 1, "y": "b"}, None],
        "e": [[1, 2], [3]],
    }
    examined = examine(
        parquet(tmp_path / "typed.parquet", columns), Source(header_row=NO_HEADER_ROW)
    )
    assert_invariants(examined)
    assert viewed(examined).typed.rows() == [
        ("a", "b", "c", "d", "e"),
        ("7", "2026-10-01", "2026-10-01 12:30:00", '{"x":1,"y":"b"}', "[1,2]"),
        (None, "2026-10-02", None, None, "[3]"),
    ]


def test_two_parquets_with_no_header_row_pair_their_columns_by_place(tmp_path: Path) -> None:
    """``column 1`` pairs with ``column 1``, whatever the stored names (ADR-0084)."""
    bare = Source(header_row=NO_HEADER_ROW)
    left = read_table(parquet(tmp_path / "left.parquet", {"id": [1], "name": ["Al"]}), bare)
    right = read_table(parquet(tmp_path / "right.parquet", {"key": [1], "who": ["Al"]}), bare)
    paired = {
        (column.left_name, column.right_index) for column in compare(left, right, Profile()).columns
    }
    assert paired == {("column 1", 0), ("column 2", 1)}
