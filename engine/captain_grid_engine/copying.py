"""A [[grid selection]] copied: its cells as the text a spreadsheet pastes.

The grid holds a [[window]] of the rows and the selection holds spans of them,
so a range from the first row of a million-row file to its last is only ever
the engine's to read out. What it hands back is what Excel puts on the
clipboard and what Excel and LibreOffice both take off it: a tab between the
cells of a row, a carriage return and a line feed after each row, and a value
holding either, or a double quote, quoted as a csv quotes it.

The rows copied are the rows the user can see: those the [[lens]] shows, and
those of a [[collapsed run]] opened in place, in the order drawn. A range
holds the rows the lens hides between its ends (ADR-0039), and a copy leaves
them out, as Excel leaves out the rows its filter hides (ADR-0056). No
Python reads a cell (ADR-0015): which rows is one expression over the lens's
entries, and the text is written by polars.
"""

from collections.abc import Sequence
from dataclasses import dataclass

import polars as pl


@dataclass(frozen=True)
class Span:
    """The rows from ``first`` to ``last``, both in: alignment indices, or a sort's places."""

    sorted: bool
    """Places in the order the sort on screen gives, rather than alignment indices."""
    first: int
    last: int


def chosen(spans: Sequence[Span] | None, alignment: str, sorted: str) -> pl.Expr:
    """Whether an entry, at ``alignment`` and ``sorted``, is in any of ``spans``; all for none."""
    if spans is None:
        return pl.lit(True)
    return pl.any_horizontal(
        pl.lit(False),
        *(
            pl.col(sorted if span.sorted else alignment).is_between(span.first, span.last)
            for span in spans
        ),
    )


def tab_separated(cells: pl.DataFrame, header: Sequence[str] | None) -> str:
    """``cells`` as the lines a spreadsheet pastes, under ``header`` where there is one.

    A missing value is an empty cell, as an empty one is. The header is
    written by the same call as the cells, so a name holding a tab is quoted as
    a value holding one is; it is a frame of its own because a file may name
    two columns the same thing.
    """
    if cells.width == 0:
        return ""
    text = _lines(cells)
    if header is None:
        return text
    names = pl.DataFrame([pl.Series(str(at), [name], pl.String) for at, name in enumerate(header)])
    return _lines(names) + text


def _lines(frame: pl.DataFrame) -> str:
    """Each row of ``frame`` as a line of tab-separated cells, as Excel copies them.

    An empty value is written as nothing, as a missing one is, where polars
    would quote it to tell the two apart: a spreadsheet's empty cell is both.
    """
    return frame.with_columns(pl.all().replace("", None)).write_csv(
        separator="\t",
        include_header=False,
        quote_style="necessary",
        null_value="",
        line_terminator="\r\n",
    )
