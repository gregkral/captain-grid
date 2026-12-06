"""A workbook of the sheets asked for, for the [[sheet tabs]].

The specimens and the corpus hold no workbook of more sheets than a foot has
room for, so this writes one: each sheet named as given, holding one column,
``sheet``, and one row that says which sheet it is.

A sheet asked for as ``name=first,second`` holds those columns instead, and two
rows, each cell saying its column and its row, so two sheets of different
columns are two different tables. A column asked for as ``second*`` is named
``second``, and its first row says ``second 1 edited``: compared with a sheet
that asks for ``second``, that row is changed in that column and the other is
not. A sheet asked for as ``name=first,second@200`` holds 200 rows, enough to
scroll; there, ``second*`` edits rows 1, 51, 101 and on, each 50 rows apart:

    uv run python e2e/sheets.py many-sheets.xlsx first second third ...
    uv run python e2e/sheets.py tables.xlsx orders=id,qty customers=id,name
    uv run python e2e/sheets.py edited.xlsx orders=id,qty* customers=id,name
    uv run python e2e/sheets.py long.xlsx orders=id,qty*@200 customers=id,name
"""

import sys
from pathlib import Path

import xlsxwriter

#: The rows apart of two edited rows in a ``*`` column.
EDITED_EVERY = 50


def write(path: Path, names: list[str]) -> None:
    """Write a workbook to ``path`` with a sheet for each of ``names``, in order."""
    with xlsxwriter.Workbook(path) as book:
        for asked in names:
            name, _, wanted_columns = asked.partition("=")
            sheet = book.add_worksheet(name)
            if not wanted_columns:
                sheet.write_string(0, 0, "sheet")
                sheet.write_string(1, 0, f"on {name}")
                continue
            columns, _, rows = wanted_columns.partition("@")
            for at, wanted in enumerate(columns.split(",")):
                column = wanted.removesuffix("*")
                sheet.write_string(0, at, column)
                for row in range(1, int(rows or 2) + 1):
                    edited = wanted.endswith("*") and row % EDITED_EVERY == 1
                    sheet.write_string(row, at, f"{column} {row}{' edited' if edited else ''}")


if __name__ == "__main__":
    write(Path(sys.argv[1]), sys.argv[2:])
