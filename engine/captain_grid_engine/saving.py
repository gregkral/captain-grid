"""[[Save as]]: write what the grid shows to a new file, as data.

The rows the lens shows, in its order, by the columns on screen, each value at
its [[column type]]. The viewer and the comparison each say *which* rows and
columns (``View.saving``, ``Comparison.saving``), as a ``Saving``; this module
writes one, the same way for both.

**The file at the path the user chose is whole or not there.** polars writes to
a temporary file in the same folder, and only a save that ends is renamed onto
the path, which is one step on one disk. A cancel or a failure deletes the
temporary file, so a cut file never looks like a full one.

**No Python reads a cell** (ADR-0015): the frame is lazy, and polars writes it.

**A save reports the rows written, and a cancel stops it between batches.**
polars streams the rows to the file in batches (about 100,000 rows each). One
``map_batches`` step before the writer counts each batch, reports the count, and
raises ``cancelled`` when the user cancelled, which stops the write at once.
Python sees only each batch's row count, so the work grows with the batches,
not the cells. The step measured no cost on 5,000,000 rows to CSV and Parquet.

Excel can stop only between its parts. The rows are counted and cancelled as
they are collected, as above. Then polars gives every row to xlsxwriter in one
``add_table``, and xlsxwriter writes the sheet in one ``close``; neither has a
place to stop between rows. A cancel is seen after each of the two, and a
cancel before ``close`` skips it, the longest part. To write the sheet in row
slices, Captain Grid would have to write each cell and its type's format
itself, which is what polars' ``write_excel`` is used for.
"""

import errno
import os
import re
import tempfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

import polars as pl
from xlsxwriter import Workbook
from xlsxwriter.utility import xl_col_to_name, xl_rowcol_to_cell

from captain_grid_engine.drawing import shown
from captain_grid_engine.errors import CANCELLED, INTERNAL, EngineError
from captain_grid_engine.reader import decoding

CSV, XLSX, PARQUET = "csv", "xlsx", "parquet"
"""The formats a save writes."""

FORMATS = (CSV, XLSX, PARQUET)
"""Every format, in the order the panel offers them."""

EXCEL_ROWS = 1_048_575
"""The most data rows an Excel sheet holds: its 1,048,576 rows less the header row."""

_QUIET_TABLE = "Table Style Light 1"
"""The look of the table polars writes the rows as: black and white, no colour of its own."""

SHEET = "data"
"""The sheet of an Excel file whose source has no sheet name."""

DIFFERENCE_HEAD = ("_change", "_file", "_columns")
"""The [[difference file]]'s own columns, first in it: a line's status, its file, what differs."""

DIFFERENCE_SHEET = "difference"
"""The sheet of the [[difference file]] in Excel."""

_GOLD = "#FFE699"
"""A changed cell's fill in the Excel [[difference file]]."""

_UNDERLINE = "#8F6914"
"""An [[unimportant difference]]'s underline: the grid's own ``--minor``. The grid draws an
unimportant cell with no fill and a 2px line under it in this colour (``.cell.minorcell`` in
``style.css``); the sheet's medium bottom border is that line."""

_MEDIUM = 2
"""xlsxwriter's index of the medium border, 2px: the grid's unimportant line."""

_REMOVED, _ADDED = "#FCE6E3", "#E0F2E3"
"""A removed and an added line's fill: the grid's red and green row tints
(``--changed-left-row``, ``--changed-right-row``). Not its orphan fills: at 1.08:1
on the page they are made to sit near a changed cell's stronger fill, and on a
sheet they are hard to see at all."""


@dataclass(frozen=True, eq=False)
class Marks:
    """What an Excel [[difference file]] colours its cells by, beside what it holds.

    ``_columns`` names each column that differs, unimportant ones too, as a CSV
    does. The grid colours an unimportant one differently, so the sheet must know
    which it is. That goes in one more column, hidden, at the end of the sheet
    only: CSV and Parquet hold the difference file as it is.
    """

    frame: pl.LazyFrame
    """``Saving.frame``, then one text column: the written names of the columns that
    differ in the line's pair in an unimportant way, as ``_columns`` names them."""
    unmarked: tuple[str, ...] = ()
    """The written names of the columns whose unimportant differences have no mark:
    an ignored column's, as the grid marks none of its cells (ADR-0004)."""


@dataclass(frozen=True, eq=False)
class Saving:
    """What one save writes: the rows, already in order, and what they came from.

    ``eq=False`` because ``frame`` is a polars frame.
    """

    frame: pl.LazyFrame
    """The rows in the order on screen, one column per column written, named as written."""
    rows: int
    """How many rows ``frame`` holds: what the panel counts and the Saved notice says."""
    renamed: tuple[tuple[str, str], ...] = ()
    """Each column whose name another column written before it has, and the name it gets."""
    sources: tuple[Path, ...] = ()
    """The files the tab shows, which a save never writes over."""
    decoded: Path | None = None
    """The file whose pages a parquet read can fail on, named in that failure (``decoding``)."""
    sheet: str | None = None
    """The source's sheet name, which an Excel file keeps; none for a source with no sheets."""
    as_text: tuple[str, ...] = ()
    """Each column written as its text, by its written name: in the [[difference file]], a
    column whose type is not the same in the two files."""
    marks: Marks | None = None
    """For the [[difference file]], what Excel colours it by; none for one table."""


def written_names(names: Sequence[str]) -> tuple[str, ...]:
    """``names`` each unique, as the [[filter bar]] numbers a shared name: ``code``, ``code#2``.

    The first keeps its name. A later one takes the next number its name has
    that no column written has, so a file's own ``code#2`` is not taken twice.
    Case does not count: ``PRICE`` after ``price`` is ``PRICE#2``. An Excel
    table refuses two headers that differ only in case. Then polars writes the
    header row and no rows. CSV and Parquet take the same names, so a save has
    the same columns in each format. Bounded by the column count, not the row
    count.
    """
    # lower(), not casefold(): it is the test xlsxwriter refuses a table header by.
    taken = {name.lower() for name in names}
    seen: set[str] = set()
    written: list[str] = []
    for name in names:
        folded = name.lower()
        if folded not in seen:
            seen.add(folded)
            written.append(name)
            continue
        number = 2
        while f"{folded}#{number}" in taken:
            number += 1
        taken.add(f"{folded}#{number}")
        written.append(f"{name}#{number}")
    return tuple(written)


def saving(
    frame: pl.LazyFrame,
    names: Sequence[str],
    rows: int,
    sources: Sequence[Path | None],
    decoded: Path | None,
    sheet: str | None = None,
) -> Saving:
    """A ``Saving`` of ``frame``'s columns under ``names``, made unique."""
    written = written_names(names)
    return Saving(
        frame=frame.select(pl.nth(at).alias(name) for at, name in enumerate(written)),
        rows=rows,
        renamed=tuple(
            (name, as_written)
            for name, as_written in zip(names, written, strict=True)
            if name != as_written
        ),
        sources=tuple(path for path in sources if path is not None),
        decoded=decoded,
        sheet=sheet,
    )


def sheet_name(plan: Saving) -> str:
    """The sheet an Excel file of ``plan`` has: the source's sheet name, or ``data``.

    Excel allows 31 characters and none of ``[]:*?/\\``; a source sheet name
    already fits, so this only guards a name a workbook should not have had.
    """
    name = re.sub(r"[\[\]:*?/\\]", "_", plan.sheet or "").strip("'")[:31]
    return name or SHEET


def write(
    plan: Saving,
    format: str,
    path: str | Path,
    cancelled: Callable[[], bool] = lambda: False,
    report: Callable[[int], None] = lambda _: None,
) -> int:
    """Write ``plan`` to ``path`` as ``format``; how many rows went in.

    ``report`` is told the rows written so far, once for each batch; ``cancelled``
    is asked before each batch, and a cancel stops the write there.

    CSV: a comma, UTF-8 with no BOM, a header row, ISO dates, no thousands
    separator, and nothing for a missing value, which is what polars writes; a
    value CSV has no form for (a [[nested column]] as JSON, bytes, a duration)
    is the text the grid draws for it. Parquet keeps every type. Excel is one
    sheet (``sheet_name``) of typed cells, a date a date and a number a number, a
    nested column as the same text; its first row is frozen and its column
    filters are on. It is not a sink: the frame is collected, then written.

    Refused, as a ``ValueError``: a format there is not, a path that is a file
    the tab shows, and Excel for more rows than a sheet holds (``EXCEL_ROWS``).
    A cancel raises ``cancelled``; a failure to write raises ``internal`` in
    plain words. Either way no file is left at ``path``.
    """
    if format not in FORMATS:
        raise ValueError(f"a save's format is one of {', '.join(FORMATS)}, not {format!r}")
    if format == XLSX and plan.rows > EXCEL_ROWS:
        raise ValueError(
            f"Excel holds {EXCEL_ROWS:,} rows on a sheet, and this save has {plan.rows:,}"
        )
    target = Path(path).absolute()
    if any(_same(target, source) for source in plan.sources):
        raise ValueError(f"{target.name} is the file the tab shows, which a save never replaces")
    try:
        handle, temporary = tempfile.mkstemp(
            prefix=f".{target.name}.", suffix=".part", dir=target.parent
        )
    except OSError as failure:
        raise _unwritten(target, failure) from failure
    os.close(handle)
    part = Path(temporary)

    def stop() -> None:
        if cancelled():
            raise EngineError(CANCELLED, f"The save to {target.name} was cancelled.")

    try:
        with decoding(plan.decoded):
            if format == CSV:
                _watched(_csv_ready(plan.frame), stop, report).sink_csv(part)
            elif format == XLSX:
                _write_excel(plan, part, stop, report)
            else:
                _watched(plan.frame, stop, report).sink_parquet(part)
        stop()
        os.replace(part, target)
    except OSError as failure:
        raise _unwritten(target, failure) from failure
    finally:
        part.unlink(missing_ok=True)
    return plan.rows


def _watched(
    frame: pl.LazyFrame, stop: Callable[[], None], report: Callable[[int], None]
) -> pl.LazyFrame:
    """``frame``, with a step that ``stop``s or counts each batch on its way to the writer.

    ``report`` is told the rows that went through so far. Python reads each
    batch's height and no cell (ADR-0015).
    """
    written = 0

    def watch(batch: pl.DataFrame) -> pl.DataFrame:
        nonlocal written
        stop()
        written += batch.height
        report(written)
        return batch

    return frame.map_batches(watch, streamable=True, schema=frame.collect_schema())


def _write_excel(
    plan: Saving, part: Path, stop: Callable[[], None], report: Callable[[int], None]
) -> None:
    """Collect ``plan``, then write it as one Excel sheet: first row frozen, filters on.

    The [[difference file]] also has its ``Marks`` column, hidden, and its sheet
    is coloured as the grid colours the rows (``_colour``). The rows are counted
    and can be cancelled as they are collected; the write can stop only before
    and after polars' ``write_excel`` (the module's docstring says why).
    """
    marks = plan.marks
    frame = _watched(
        _excel_ready(plan.frame if marks is None else marks.frame), stop, report
    ).collect(engine="streaming")
    stop()
    sheet = sheet_name(plan) if marks is None else DIFFERENCE_SHEET
    book = Workbook(part)
    # polars always makes the data a table, whose header carries the column filters.
    frame.write_excel(
        book,
        worksheet=sheet,
        freeze_panes=(1, 0),
        autofilter=True,
        table_style=_QUIET_TABLE,
        hidden_columns=None if marks is None else frame.columns[-1],
    )
    if marks is not None and frame.height:
        _colour(book, frame.columns, frame.height, marks.unmarked)
    # A cancel here skips close, which writes the sheet: the longest part.
    stop()
    book.close()


def _colour(book: Workbook, names: Sequence[str], rows: int, unmarked: Sequence[str]) -> None:
    """Colour the [[difference file]]'s one sheet as the grid does: four rules for the sheet.

    A changed cell gold; an [[unimportant difference]] underlined in the grid's
    unimportant colour, but not in an ``unmarked`` column; a removed line red;
    an added line green. A cell is changed or unimportant where its column's
    name is in the line's ``_columns``, and unimportant where it is
    also in the hidden marks column (the last). A name is found between ``", "``,
    so that ``name`` is not found in ``first name``; by ``FIND``, not ``SEARCH``,
    so that its case counts and a ``*`` or ``?`` in it is not a wildcard.
    """
    (worksheet,) = book.worksheets()
    data = range(len(DIFFERENCE_HEAD), len(names) - 1)
    differing = xl_col_to_name(DIFFERENCE_HEAD.index("_columns"))
    marks = xl_col_to_name(len(names) - 1)

    def listed(column: int, holder: str) -> str:
        header = xl_rowcol_to_cell(0, column, row_abs=True)
        return f'ISNUMBER(FIND(", "&{header}&", ",", "&${holder}2&", "))'

    def rule(columns: Sequence[int], formula: Callable[[int], str], look: dict, stop: bool):
        spans = _spans(columns)
        if not spans:
            return
        first, end = spans[0]
        cells = " ".join(
            f"{xl_rowcol_to_cell(1, start)}:{xl_rowcol_to_cell(rows, last)}"
            for start, last in spans
        )
        worksheet.conditional_format(
            1,
            first,
            rows,
            end,
            {
                "type": "formula",
                "criteria": "=" + formula(first),
                "format": book.add_format(look),
                "stop_if_true": stop,
                "multi_range": cells,
            },
        )

    # Gold first, and it stops the rest: a changed cell is not also underlined.
    rule(
        data,
        lambda at: f"AND({listed(at, differing)},NOT({listed(at, marks)}))",
        _fill(_GOLD),
        True,
    )
    rule(
        [at for at in data if names[at] not in unmarked],
        lambda at: listed(at, marks),
        {"bottom": _MEDIUM, "bottom_color": _UNDERLINE},
        False,
    )
    every = range(len(names) - 1)
    rule(every, lambda _: '$A2="removed"', _fill(_REMOVED), False)
    rule(every, lambda _: '$A2="added"', _fill(_ADDED), False)


def _fill(colour: str) -> dict[str, str]:
    """A conditional format's look: a cell filled with ``colour``."""
    return {"bg_color": colour}


def _spans(columns: Sequence[int]) -> list[tuple[int, int]]:
    """``columns``, in order, as runs of neighbours: each run's first and last.

    Bounded by the column count, not the row count.
    """
    spans: list[tuple[int, int]] = []
    for at in columns:
        if spans and spans[-1][1] == at - 1:
            spans[-1] = (spans[-1][0], at)
        else:
            spans.append((at, at))
    return spans


def _excel_ready(frame: pl.LazyFrame) -> pl.LazyFrame:
    """``frame`` as Excel holds it: ``_csv_ready``'s text, and no time zone on a time."""
    schema = frame.collect_schema()
    return _csv_ready(frame).with_columns(
        pl.col(name).dt.replace_time_zone(None)
        for name, dtype in schema.items()
        if isinstance(dtype, pl.Datetime) and dtype.time_zone is not None
    )


def _csv_ready(frame: pl.LazyFrame) -> pl.LazyFrame:
    """``frame`` with each column CSV has no form for as the text the grid draws."""
    schema = frame.collect_schema()
    return frame.with_columns(
        shown(name, dtype).alias(name)
        for name, dtype in schema.items()
        if dtype.is_nested() or isinstance(dtype, pl.Binary | pl.Duration | pl.Object)
    )


def _same(target: Path, source: Path) -> bool:
    """Whether ``target`` is ``source``: the same file, or the same path where it is not there."""
    try:
        return target.samefile(source)
    except OSError:
        return target == source.absolute()


def _unwritten(target: Path, failure: OSError) -> EngineError:
    """Why ``target`` could not be written, in the words a user can act on."""
    folder = target.parent
    if failure.errno == errno.ENOSPC:
        said = f"There is no room on the disk for {target.name}."
    elif failure.errno in (errno.EACCES, errno.EPERM, errno.EROFS):
        said = f"Captain Grid has no right to write to {folder}."
    elif failure.errno == errno.ENOENT:
        said = f"The folder {folder} is not there."
    else:
        said = f"Captain Grid could not write {target.name}: {failure.strerror or failure}."
    return EngineError(INTERNAL, said, path=str(target))
