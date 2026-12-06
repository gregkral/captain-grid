"""Hand-built ``.xlsx`` files, written as the XML that ends up in the zip.

ADR-0014's lesson is that a fixture writer cannot be trusted to produce the file
it appears to describe — "a blank row written into a workbook is not a blank row
in the workbook" — and ADR-0017's rulings turn on exactly that distinction: a row
that is absent, a row that is present with no cells, and a row whose cells are
stored and empty are three different files that no spreadsheet library will let
you write on purpose. So these workbooks are assembled from literal sheet XML,
where what is stored is what is written here and nothing intervenes.

Only what calamine needs is included: no shared-strings table (cells carry their
text inline) and one style, so that a date-formatted cell can be written as the
serial number a real workbook holds.
"""

import shutil
import zipfile
from pathlib import Path

import polars as pl

_PKG_RELS = "http://schemas.openxmlformats.org/package/2006/relationships"
_DOC_RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_SHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_OOXML = "application/vnd.openxmlformats-officedocument.spreadsheetml"
_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

_CONTENT_TYPES = f"""{_DECLARATION}
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels"
 ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="{_OOXML}.sheet.main+xml"/>
{{sheets}}
<Override PartName="/xl/styles.xml" ContentType="{_OOXML}.styles+xml"/>
</Types>"""

_ROOT_RELS = f"""{_DECLARATION}
<Relationships xmlns="{_PKG_RELS}">
<Relationship Id="rId1" Type="{_DOC_RELS}/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"""

_WORKBOOK = f"""{_DECLARATION}
<workbook xmlns="{_SHEET_NS}" xmlns:r="{_DOC_RELS}">
<sheets>{{sheets}}</sheets>
</workbook>"""

_WORKBOOK_RELS = f"""{_DECLARATION}
<Relationships xmlns="{_PKG_RELS}">
<Relationship Id="styles" Type="{_DOC_RELS}/styles" Target="styles.xml"/>
{{sheets}}
</Relationships>"""

# Two cell formats: 0 is General and 1 is the built-in short date (numFmtId 14),
# which is what makes a stored serial number read back as a date.
_STYLES = f"""{_DECLARATION}
<styleSheet xmlns="{_SHEET_NS}">
<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="1"><fill><patternFill patternType="none"/></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
</styleSheet>"""

DATE_STYLE = 1
"""The cell format that makes a stored serial number a date-formatted cell."""


def column_letter(index: int) -> str:
    """``0 -> A``, ``26 -> AA``."""
    letters = ""
    index += 1
    while index:
        index, remainder = divmod(index - 1, 26)
        letters = chr(ord("A") + remainder) + letters
    return letters


def text_cell(reference: str, value: str) -> str:
    """A cell holding text, stored inline rather than in a shared-strings table."""
    escaped = value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return f'<c r="{reference}" t="inlineStr"><is><t>{escaped}</t></is></c>'


def number_cell(reference: str, value: float, style: int = 0) -> str:
    """A cell holding a number, optionally under a number format."""
    return f'<c r="{reference}" s="{style}"><v>{value}</v></c>'


def row(number: int, *cells: str) -> str:
    """A stored row. With no cells this is ``<row r="N"/>`` — present, holding nothing."""
    if not cells:
        return f'<row r="{number}"/>'
    return f'<row r="{number}">{"".join(cells)}</row>'


def text_row(number: int, *values: str) -> str:
    """A stored row of text cells, from column A rightwards."""
    cells = (text_cell(f"{column_letter(i)}{number}", v) for i, v in enumerate(values))
    return row(number, *cells)


def write_workbook(path: Path, rows: list[str], dimension: str | None) -> Path:
    """Write the given sheet rows under a declared ``dimension`` that may disagree with them.

    ``None`` leaves the ``<dimension>`` element out, which the format allows.
    """
    return write_sheets(path, [("Sheet1", rows, dimension)])


def write_sheets(path: Path, sheets: list[tuple[str, list[str], str | None]]) -> Path:
    """Write a workbook of several sheets in order, each a name, its rows and its declared range.

    A declared range of ``None`` leaves that sheet's ``<dimension>`` element out.
    """
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as workbook:
        _package(workbook, [name for name, _, _ in sheets])
        for at, (_, rows, dimension) in enumerate(sheets, start=1):
            declared = "" if dimension is None else f'<dimension ref="{dimension}"/>'
            workbook.writestr(
                f"xl/worksheets/sheet{at}.xml",
                f"{_SHEET_START}{declared}<sheetData>{''.join(rows)}{_SHEET_END}",
            )
    return path


def write_frame(path: Path, frame: pl.DataFrame) -> Path:
    """Write ``frame`` as a workbook of one sheet: its header in row 1, then its rows.

    Each cell is inline text, and a null is a cell left out. The rows are made
    as polars expressions and streamed into the zip, so a sheet of millions of
    cells costs no Python per row and is never in memory as XML all at once: the
    budget's 900,000 x 54 workbook (``budget.wide_fixture``) is about 3 GB of
    sheet XML.
    """
    names = frame.columns
    header = row(1, *(text_cell(f"{column_letter(at)}1", name) for at, name in enumerate(names)))
    number = pl.col(_ROW_NUMBER).cast(pl.String)
    cells = [_cell(column_letter(at), number, pl.col(name)) for at, name in enumerate(names)]
    rows = path.with_name(f"{path.name}.rows")
    try:
        frame.lazy().with_row_index(_ROW_NUMBER, offset=2).select(
            pl.concat_str([pl.lit('<row r="'), number, pl.lit('">'), *cells, pl.lit("</row>")])
        ).sink_csv(rows, include_header=False, quote_style="never")
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as workbook:
            _package(workbook, ["Sheet1"])
            with (
                workbook.open("xl/worksheets/sheet1.xml", "w", force_zip64=True) as sheet,
                rows.open("rb") as made,
            ):
                sheet.write(f"{_SHEET_START}<sheetData>{header}".encode())
                shutil.copyfileobj(made, sheet)
                sheet.write(_SHEET_END.encode())
    finally:
        rows.unlink(missing_ok=True)
    return path


_ROW_NUMBER = "_row"
"""The row number ``write_frame`` gives each row of the frame, from 2, under the header."""


def _cell(letter: str, number: pl.Expr, value: pl.Expr) -> pl.Expr:
    """``text_cell`` as an expression: the cell in column ``letter``, or nothing for a null."""
    escaped = (
        value.str.replace_all("&", "&amp;", literal=True)
        .str.replace_all("<", "&lt;", literal=True)
        .str.replace_all(">", "&gt;", literal=True)
    )
    opened = pl.lit(f'<c r="{letter}')
    stored = pl.lit('" t="inlineStr"><is><t>')
    return pl.concat_str([opened, number, stored, escaped, pl.lit("</t></is></c>")]).fill_null("")


_SHEET_START = f'{_DECLARATION}<worksheet xmlns="{_SHEET_NS}">'
_SHEET_END = "</sheetData></worksheet>"


def _package(workbook: zipfile.ZipFile, names: list[str]) -> None:
    """Write each part of the workbook but its sheets' XML, for the sheets ``names`` in order."""
    numbered = list(enumerate(names, start=1))
    workbook.writestr(
        "[Content_Types].xml",
        _CONTENT_TYPES.format(
            sheets="".join(
                f'<Override PartName="/xl/worksheets/sheet{at}.xml"'
                f' ContentType="{_OOXML}.worksheet+xml"/>'
                for at, _ in numbered
            )
        ),
    )
    workbook.writestr("_rels/.rels", _ROOT_RELS)
    workbook.writestr(
        "xl/workbook.xml",
        _WORKBOOK.format(
            sheets="".join(
                f'<sheet name="{name}" sheetId="{at}" r:id="rId{at}"/>' for at, name in numbered
            )
        ),
    )
    workbook.writestr(
        "xl/_rels/workbook.xml.rels",
        _WORKBOOK_RELS.format(
            sheets="".join(
                f'<Relationship Id="rId{at}" Type="{_DOC_RELS}/worksheet"'
                f' Target="worksheets/sheet{at}.xml"/>'
                for at, _ in numbered
            )
        ),
    )
    workbook.writestr("xl/styles.xml", _STYLES)
