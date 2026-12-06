"""Workbooks with the structure a real producer writes, each read or failed by name.

Built at test time and never committed: through xlsxwriter, the writer polars
itself uses, for formulas, the 1904 date system, merged cells, hidden sheets,
rich text and error cells; through openpyxl, so that a second writer's layout is
covered; and as raw sheet XML (``xlsx_fixtures``) for what no library writes on
purpose. Every file goes through ``examine`` and is held to the invariants,
beside the table it was written from where a cell was left empty on purpose, and
each test says what the file reads as.

ADR-0014 applies to each: the point of a case is the shape of the file, and a
writer's call does not promise it, so every test first checks the written XML
has that shape.
"""

import datetime as dt
import zipfile
from collections.abc import Iterator
from pathlib import Path

import openpyxl
import polars as pl
import pytest
import xlsx_fixtures as xlsx
import xlsxwriter
from examine import Compared, Examined, Viewed, assert_invariants, assert_same_reading, examine

from captain_grid_engine import cache
from captain_grid_engine.compare import compare
from captain_grid_engine.profile import Profile
from captain_grid_engine.proposal import propose_key
from captain_grid_engine.reader import EXACT_NUMBERS, read_table
from captain_grid_engine.result import ColumnDifferences


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No converted parquet outlives a test, so each workbook is read from scratch."""
    cache.discard()
    yield
    cache.discard()


def part(path: Path, name: str = "xl/worksheets/sheet1.xml") -> str:
    """One part of the written workbook, as the XML it holds."""
    with zipfile.ZipFile(path) as workbook:
        return workbook.read(name).decode("utf-8")


def held(path: Path, written: list[list[object]] | None = None) -> Examined:
    """``path`` examined and held to every invariant.

    ``written`` is the rows under the header the producer wrote, ``None`` where
    it wrote no value, so that a written cell read back missing fails.
    """
    examined = examine(path)
    table = None if written is None else pl.DataFrame(written, orient="row")
    assert_invariants(examined, table)
    return examined


def names(path: Path) -> list[str]:
    """The parts the written workbook holds."""
    with zipfile.ZipFile(path) as workbook:
        return workbook.namelist()


def compared(examined: Examined) -> Compared:
    """The comparison path's outcome, which must be a reading."""
    assert isinstance(examined.compared, Compared), examined.compared
    return examined.compared


def viewed(examined: Examined) -> Viewed:
    """The viewer path's outcome, which must be a reading."""
    assert isinstance(examined.viewed, Viewed), examined.viewed
    return examined.viewed


def rows(examined: Examined) -> list[tuple[str | None, ...]]:
    """The comparison path's rows, as text or ``None``."""
    return compared(examined).text.rows()


def sheets(examined: Examined) -> tuple[tuple[str, ...], str | None]:
    """The sheets the workbook offered, and the one read."""
    described = compared(examined).table.described
    return described.sheets, described.sheet


def types(examined: Examined) -> dict[str, pl.DataType]:
    """The viewer path's column types, by name."""
    return dict(viewed(examined).typed.schema)


# Through xlsxwriter.


def test_a_formula_reads_as_its_cached_value(tmp_path: Path) -> None:
    path = tmp_path / "formulas.xlsx"
    with xlsxwriter.Workbook(path) as workbook:
        sheet = workbook.add_worksheet()
        sheet.write_row(0, 0, ["a", "b", "sum", "label"])
        sheet.write_row(1, 0, [1, 2])
        sheet.write_formula(1, 2, "=A2+B2", None, 3)
        sheet.write_formula(1, 3, '="x"&A2', None, "x1")
    xml = part(path)
    assert '<c r="C2"><f>A2+B2</f><v>3</v></c>' in xml
    assert '<c r="D2" t="str"><f>"x"&amp;A2</f><v>x1</v></c>' in xml

    examined = held(path, [[1, 2, 3, "x1"]])
    assert rows(examined) == [("1", "2", "3", "x1")]
    assert types(examined)["sum"] == pl.Int64


def test_a_formula_with_no_cached_value_reads_as_missing(tmp_path: Path) -> None:
    """Nothing is stored to read, and Captain Grid does not calculate: the cell is missing.

    Three producers leave a formula without its value in three ways: an empty
    ``<v>`` (xlsxwriter asked for no value), ``<v />`` (openpyxl, always), and
    no ``<v>`` at all (raw XML). Each reads as a missing cell, which is what
    was written. xlsxwriter given nothing stores ``0`` for Excel to recalculate
    on opening, and Captain Grid reads that ``0``, which is also what was written.
    """
    by_xlsxwriter = tmp_path / "xlsxwriter.xlsx"
    with xlsxwriter.Workbook(by_xlsxwriter) as workbook:
        sheet = workbook.add_worksheet()
        sheet.write_row(0, 0, ["id", "empty", "unsaid"])
        sheet.write(1, 0, 1)
        sheet.write_formula(1, 1, "=A2*2", None, "")
        sheet.write_formula(1, 2, "=A2*2")
    xml = part(by_xlsxwriter)
    assert '<c r="B2"><f>A2*2</f><v></v></c>' in xml
    assert '<c r="C2"><f>A2*2</f><v>0</v></c>' in xml
    assert rows(held(by_xlsxwriter, [[1, None, 0]])) == [("1", None, "0")]

    by_openpyxl = tmp_path / "openpyxl.xlsx"
    workbook = openpyxl.Workbook()
    assert workbook.active is not None
    workbook.active.append(["id", "twice"])
    workbook.active.append([1, "=A2*2"])
    workbook.save(by_openpyxl)
    assert '<c r="B2"><f>A2*2</f><v /></c>' in part(by_openpyxl)
    assert rows(held(by_openpyxl, [[1, None]])) == [("1", None)]

    by_hand = xlsx.write_workbook(
        tmp_path / "raw.xlsx",
        [
            xlsx.text_row(1, "id", "twice"),
            '<row r="2"><c r="A2"><v>1</v></c><c r="B2"><f>A2*2</f></c></row>',
        ],
        "A1:B2",
    )
    assert '<c r="B2"><f>A2*2</f></c>' in part(by_hand)
    assert rows(held(by_hand, [[1, None]])) == [("1", None)]


def test_a_1904_date_reads_as_the_date_excel_shows(tmp_path: Path) -> None:
    """A 1904 workbook stores 2024-03-15 as 43904, which under 1900 is 2020-03-14.

    Read as the date it is, the 1904 workbook reads as the same table as a 1900
    one holding that date.
    """
    when = dt.datetime(2024, 3, 15)
    paths = {}
    for system, options in (("1904", {"date_1904": True}), ("1900", {})):
        paths[system] = tmp_path / f"{system}.xlsx"
        with xlsxwriter.Workbook(paths[system], options) as workbook:
            sheet = workbook.add_worksheet()
            dated = workbook.add_format({"num_format": "yyyy-mm-dd"})
            sheet.write_row(0, 0, ["id", "when"])
            sheet.write(1, 0, 1)
            sheet.write_datetime(1, 1, when, dated)
    assert '<workbookPr date1904="1"' in part(paths["1904"], "xl/workbook.xml")
    assert '<c r="B2" s="1"><v>43904</v></c>' in part(paths["1904"])
    assert '<c r="B2" s="1"><v>45366</v></c>' in part(paths["1900"])

    in_1904, in_1900 = held(paths["1904"], [[1, when]]), held(paths["1900"], [[1, when]])
    assert rows(in_1904) == [("1", "2024-03-15 00:00:00")]
    assert types(in_1904)["when"] == pl.Date
    assert viewed(in_1904).typed["when"].to_list() == [when.date()]
    assert_same_reading([in_1904, in_1900])


def test_a_merged_range_reads_its_value_in_its_top_left_cell_and_the_rest_missing(
    tmp_path: Path,
) -> None:
    """A merge stores one value, in its top-left cell, and a range the other cells are drawn
    under: Captain Grid reads what is stored, so the value is not repeated across the range."""
    path = tmp_path / "merged.xlsx"
    with xlsxwriter.Workbook(path) as workbook:
        sheet = workbook.add_worksheet()
        sheet.write_row(0, 0, ["id", "a", "b"])
        sheet.write_column(1, 0, [1, 2, 3])
        sheet.merge_range(1, 1, 2, 2, "merged")
        sheet.write_row(3, 1, ["x", "y"])
    xml = part(path)
    assert '<mergeCell ref="B2:C3"/>' in xml
    assert '<row r="3" spans="1:3"><c r="A3"><v>2</v></c></row>' in xml

    examined = held(path, [[1, "merged", None], [2, None, None], [3, "x", "y"]])
    assert rows(examined) == [("1", "merged", None), ("2", None, None), ("3", "x", "y")]


def test_a_workbook_whose_first_sheet_is_hidden_reads_that_sheet(tmp_path: Path) -> None:
    """With no sheet asked for, the first sheet in the workbook's order is read, hidden or
    not, and every sheet is offered: a source left unsaid means a workbook's first sheet
    (CONTEXT.md, *source*), and the picker names the one read, which is what keeps a
    hidden sheet from becoming the one compared silently (ticket 16)."""
    path = tmp_path / "hidden.xlsx"
    with xlsxwriter.Workbook(path) as workbook:
        hidden, visible = workbook.add_worksheet("Hidden"), workbook.add_worksheet("Visible")
        hidden.write_column(0, 0, ["name", "hidden"])
        visible.write_column(0, 0, ["name", "visible"])
        visible.activate()
        hidden.hide()
    book = part(path, "xl/workbook.xml")
    assert '<sheet name="Hidden" sheetId="1" state="hidden" r:id="rId1"/>' in book
    assert '<sheet name="Visible" sheetId="2" r:id="rId2"/>' in book

    examined = held(path, [["hidden"]])
    assert sheets(examined) == (("Hidden", "Visible"), "Hidden")
    assert rows(examined) == [("hidden",)]


def test_a_hidden_sheet_that_is_not_first_changes_nothing(tmp_path: Path) -> None:
    path = tmp_path / "hidden-second.xlsx"
    with xlsxwriter.Workbook(path) as workbook:
        visible, hidden = workbook.add_worksheet("Visible"), workbook.add_worksheet("Hidden")
        visible.write_column(0, 0, ["name", "visible"])
        hidden.write_column(0, 0, ["name", "hidden"])
        hidden.hide()
    assert 'name="Hidden" sheetId="2" state="hidden"' in part(path, "xl/workbook.xml")

    examined = held(path, [["visible"]])
    assert sheets(examined) == (("Visible", "Hidden"), "Visible")


def test_a_rich_text_cell_reads_as_its_runs_joined(tmp_path: Path) -> None:
    path = tmp_path / "rich.xlsx"
    with xlsxwriter.Workbook(path) as workbook:
        sheet = workbook.add_worksheet()
        bold = workbook.add_format({"bold": True})
        sheet.write_row(0, 0, ["id", "note"])
        sheet.write(1, 0, 1)
        sheet.write_rich_string(1, 1, "plain ", bold, "bold", " tail")
    strings = part(path, "xl/sharedStrings.xml")
    assert '<r><t xml:space="preserve">plain </t></r><r><rPr><b/>' in strings

    examined = held(path, [[1, "plain bold tail"]])
    assert rows(examined) == [("1", "plain bold tail")]


def error_workbook(path: Path) -> Path:
    with xlsxwriter.Workbook(path) as workbook:
        sheet = workbook.add_worksheet()
        sheet.write_row(0, 0, ["id", "lookup", "ratio"])
        sheet.write(1, 0, 1)
        sheet.write_formula(1, 1, "=NA()", None, "#N/A")
        sheet.write_formula(1, 2, "=1/0", None, "#DIV/0!")
    xml = part(path)
    assert '<c r="B2" t="e"><f>NA()</f><v>#N/A</v></c>' in xml
    assert '<c r="C2" t="e"><f>1/0</f><v>#DIV/0!</v></c>' in xml
    return path


def test_an_error_cell_reads_as_missing_today(tmp_path: Path) -> None:
    """A known limitation (ticket 17): fastexcel reports an error cell's kind only
    through pyarrow, which the managed environment leaves out, so it reads as empty."""
    examined = held(error_workbook(tmp_path / "errors.xlsx"))
    assert rows(examined) == [("1", None, None)]
    assert viewed(examined).typed.row(0) == (1, None, None)


@pytest.mark.xfail(
    strict=True,
    reason="an error cell reads as missing, not as its text",
)
def test_an_error_cell_reads_as_its_text(tmp_path: Path) -> None:
    examined = held(error_workbook(tmp_path / "errors.xlsx"), [[1, "#N/A", "#DIV/0!"]])
    assert rows(examined) == [("1", "#N/A", "#DIV/0!")]


@pytest.mark.parametrize("exact", ["0", "1"])
def test_a_sheet_of_nothing_but_missing_cells_reads_as_a_table_of_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, exact: str
) -> None:
    """Ticket 19. Every stored cell is an error, which reads as missing (ticket 17),
    so no row has a value and none is a header row: both paths read no columns,
    with a workbook's numbers read exactly or not."""
    monkeypatch.setenv(EXACT_NUMBERS, exact)
    path = tmp_path / "only-errors.xlsx"
    with xlsxwriter.Workbook(path) as workbook:
        sheet = workbook.add_worksheet()
        sheet.write_formula(0, 0, "=NA()", None, "#N/A")
        sheet.write_formula(1, 0, "=1/0", None, "#DIV/0!")
    examined = held(path)
    assert compared(examined).table.headers == ()
    assert rows(examined) == []
    assert viewed(examined).typed.shape == (0, 0)


@pytest.mark.parametrize("exact", ["0", "1"])
def test_a_sheet_with_no_cells_stored_reads_as_a_table_of_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, exact: str
) -> None:
    """Ticket 20. A first sheet with no cells stored, as Google Sheets exports an
    empty one, reads as the same empty table as a sheet of missing cells (ticket
    19), and the sheet holding the data is named to pick."""
    monkeypatch.setenv(EXACT_NUMBERS, exact)
    path = tmp_path / "empty-first.xlsx"
    with xlsxwriter.Workbook(path) as workbook:
        workbook.add_worksheet("Empty")
        workbook.add_worksheet("Data").write_row(0, 0, ["id"])
    assert "<sheetData/>" in part(path)
    examined = held(path)
    assert compared(examined).table.headers == ()
    assert rows(examined) == []
    assert viewed(examined).typed.shape == (0, 0)
    assert sheets(examined) == (("Empty", "Data"), "Empty")


# Through openpyxl.


def test_an_ordinary_openpyxl_workbook_reads_as_written(tmp_path: Path) -> None:
    """openpyxl lays a sheet out unlike xlsxwriter: every string inline rather than
    shared, every number marked ``t="n"``, no ``spans`` on a row."""
    path = tmp_path / "openpyxl.xlsx"
    workbook = openpyxl.Workbook()
    sheet = workbook.active
    assert sheet is not None
    written: list[list[object]] = [
        [1, "a", 1.5, dt.datetime(2024, 3, 15), True],
        [2, "b", None, dt.datetime(2024, 3, 16, 12, 30), False],
    ]
    sheet.append(["id", "name", "price", "when", "ok"])
    for values in written:
        sheet.append(values)
    workbook.save(path)
    xml = part(path)
    assert '<row r="1"><c r="A1" t="inlineStr"><is><t>id</t></is></c>' in xml
    assert '<c r="A2" t="n"><v>1</v></c>' in xml
    assert '<c r="E2" t="b"><v>1</v></c>' in xml
    assert "spans=" not in xml
    assert "xl/sharedStrings.xml" not in names(path)

    examined = held(path, written)
    assert rows(examined) == [
        ("1", "a", "1.5", "2024-03-15 00:00:00", "true"),
        ("2", "b", None, "2024-03-16 12:30:00", "false"),
    ]
    assert list(types(examined).values()) == [
        pl.Int64,
        pl.String,
        pl.Float64,
        pl.Datetime("us"),
        pl.Boolean,
    ]


# As raw sheet XML, for what no library writes.


def test_an_inline_string_cell_is_read(tmp_path: Path) -> None:
    path = xlsx.write_workbook(
        tmp_path / "inline.xlsx",
        [
            xlsx.text_row(1, "id", "note"),
            '<row r="2"><c r="A2"><v>1</v></c><c r="B2" t="inlineStr"><is>'
            '<r><t xml:space="preserve">rich </t></r><r><t>inline</t></r></is></c></row>',
            xlsx.row(3, xlsx.number_cell("A3", 2), xlsx.text_cell("B3", "plain")),
        ],
        "A1:B3",
    )
    xml = part(path)
    assert "xl/sharedStrings.xml" not in names(path)
    assert '<c r="B3" t="inlineStr"><is><t>plain</t></is></c>' in xml

    examined = held(path, [[1, "rich inline"], [2, "plain"]])
    assert rows(examined) == [("1", "rich inline"), ("2", "plain")]


def test_cells_with_no_reference_take_the_next_place_along(tmp_path: Path) -> None:
    """A cell or row without ``r`` sits just after the one before it; a later cell's own
    reference still places it, and the columns it skipped are missing."""
    path = xlsx.write_workbook(
        tmp_path / "unreferenced.xlsx",
        [
            '<row><c t="inlineStr"><is><t>id</t></is></c><c t="inlineStr"><is><t>a</t></is></c>'
            '<c t="inlineStr"><is><t>b</t></is></c></row>',
            '<row><c><v>1</v></c><c t="inlineStr"><is><t>x</t></is></c></row>',
            '<row><c><v>2</v></c><c r="C3" t="inlineStr"><is><t>y</t></is></c></row>',
        ],
        "A1:C3",
    )
    xml = part(path)
    assert '<row><c><v>1</v></c><c t="inlineStr">' in xml
    assert ' r="A' not in xml and ' r="B' not in xml

    examined = held(path, [[1, "x", None], [2, None, "y"]])
    assert compared(examined).table.columns == ("id", "a", "b")
    assert rows(examined) == [("1", "x", None), ("2", None, "y")]


def test_cells_and_rows_stored_out_of_order_read_in_the_order_of_their_references(
    tmp_path: Path,
) -> None:
    path = xlsx.write_workbook(
        tmp_path / "shuffled.xlsx",
        [
            xlsx.row(1, xlsx.text_cell("B1", "name"), xlsx.text_cell("A1", "id")),
            xlsx.row(3, xlsx.number_cell("A3", 2), xlsx.text_cell("B3", "second")),
            xlsx.row(2, xlsx.text_cell("B2", "first"), xlsx.number_cell("A2", 1)),
        ],
        "A1:B3",
    )
    xml = part(path)
    assert xml.index('<row r="3">') < xml.index('<row r="2">')
    assert xml.index('r="B1"') < xml.index('r="A1"')

    examined = held(path, [[1, "first"], [2, "second"]])
    assert compared(examined).table.columns == ("id", "name")
    assert rows(examined) == [("1", "first"), ("2", "second")]


def test_an_iso_date_cell_reads_as_its_text_and_as_a_datetime(tmp_path: Path) -> None:
    """A ``t="d"`` cell holds the ISO 8601 text of its date, not a serial number, and the
    comparison reads that text as stored: ``T`` and all. Against the same instant stored
    as a serial, it is a formatting difference (ADR-0006), not a changed row."""
    path = xlsx.write_workbook(
        tmp_path / "iso-dates.xlsx",
        [
            xlsx.text_row(1, "id", "when"),
            '<row r="2"><c r="A2"><v>1</v></c><c r="B2" t="d"><v>2024-03-15T00:00:00</v></c></row>',
            '<row r="3"><c r="A3"><v>2</v></c><c r="B3" t="d"><v>2024-03-16T12:30:00</v></c></row>',
        ],
        "A1:B3",
    )
    assert '<c r="B3" t="d"><v>2024-03-16T12:30:00</v></c>' in part(path)

    first, second = dt.datetime(2024, 3, 15), dt.datetime(2024, 3, 16, 12, 30)
    examined = held(path, [[1, first], [2, second]])
    assert rows(examined) == [("1", "2024-03-15T00:00:00"), ("2", "2024-03-16T12:30:00")]
    assert types(examined)["when"] == pl.Datetime("us")
    assert viewed(examined).typed["when"].to_list() == [first, second]

    serial = xlsx.write_workbook(
        tmp_path / "serial-dates.xlsx",
        [
            xlsx.text_row(1, "id", "when"),
            xlsx.row(2, xlsx.number_cell("A2", 1), xlsx.number_cell("B2", 45366, xlsx.DATE_STYLE)),
            xlsx.row(
                3,
                xlsx.number_cell("A3", 2),
                xlsx.number_cell("B3", 45367.520833333336, xlsx.DATE_STYLE),
            ),
        ],
        "A1:B3",
    )
    assert rows(held(serial)) == [("1", "2024-03-15 00:00:00"), ("2", "2024-03-16 12:30:00")]
    left, right = read_table(serial), read_table(path)
    summary = compare(left, right, propose_key(left, right, Profile())).summary
    assert (summary.unchanged, summary.changed) == (2, 0)
    assert summary.column_differences["when"] == ColumnDifferences(changed=0, minor=2)


def test_a_sheet_with_no_dimension_element_reads_every_cell(tmp_path: Path) -> None:
    path = xlsx.write_workbook(
        tmp_path / "undimensioned.xlsx",
        [
            xlsx.text_row(1, "id", "name"),
            xlsx.row(2, xlsx.number_cell("A2", 1), xlsx.text_cell("B2", "a")),
            xlsx.row(3, xlsx.number_cell("A3", 2), xlsx.text_cell("B3", "b")),
        ],
        None,
    )
    assert "<dimension" not in part(path)

    examined = held(path, [[1, "a"], [2, "b"]])
    assert rows(examined) == [("1", "a"), ("2", "b")]
