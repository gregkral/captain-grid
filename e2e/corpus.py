"""A corpus fixture's two tables, written out as the two workbooks a user compares.

The UI suite opens corpus pairs rather than files made for it (ADR-0050): each
pair's verdict is already recorded in ``engine/tests/corpus/snapshots``, so the
suite asserts only that the tab shows it. The tables are committed as JSON
(``engine/tests/corpus/tables``), and this writes one fixture's as xlsx: a header
row, then each row, a JSON number as a number, text as text, true and false as
a workbook's own, and null as no cell at all.

    uv run python e2e/corpus.py big-uneven-block left.xlsx right.xlsx

Cell by cell, not through polars: a corpus column may hold text in one row and
a number in the next, which a frame cannot, and each is written as what it is.
"""

import json
import sys
from pathlib import Path

import xlsxwriter

TABLES = Path(__file__).parent.parent / "engine" / "tests" / "corpus" / "tables"


def write(fixture: str, left: Path, right: Path) -> None:
    """Write the fixture's left table to ``left`` and its right table to ``right``."""
    pair = json.loads((TABLES / f"{fixture}.json").read_text(encoding="utf-8"))
    for side, path in (("left", left), ("right", right)):
        table = pair[side]
        with xlsxwriter.Workbook(path) as book:
            sheet = book.add_worksheet()
            sheet.write_row(0, 0, table["columns"])
            for at, row in enumerate(table["rows"], start=1):
                for column, value in enumerate(row):
                    if isinstance(value, str):
                        # As text whatever it looks like: write() would take
                        # `=…` for a formula and `http…` for a link.
                        sheet.write_string(at, column, value)
                    elif isinstance(value, bool):
                        sheet.write_boolean(at, column, value)
                    elif value is not None:
                        sheet.write_number(at, column, value)


if __name__ == "__main__":
    write(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]))
