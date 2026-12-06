"""Tables of hostile values, written in every format and held to the invariants.

``tables`` is a ``hypothesis`` strategy for a small typed table: an ``id``
column and a few columns of text, floats, integers, booleans or dates, each
cell drawn from values that have broken readers before — NaN, ±inf, -0.0,
1e308 and 5e-324, leading zeros, capitalised booleans, strings tens of
thousands of characters long, emoji, combining marks, right-to-left text,
delimiters, quotes and line ends, dates before 1900.

``hold_everywhere`` writes one such table as a csv, a workbook, a parquet, an
Arrow file and JSON lines, through the writers a user's own tools would use
(polars' own, and xlsxwriter for the workbook), and holds each file to
``examine``'s invariants — the table it was written from included, so a cell
the producer wrote that comes back missing is caught — and all of them to
reading the same, wherever the formats can agree.

**Where the formats cannot agree is said here, per format, as a mask.** A
workbook has no NaN and no infinity, no empty string, no string past 32,767
characters, and no integer a double does not hold; each of those cells is left
out of the workbook it is written to (``HELD``), because the file cannot say it,
and out of the comparison with the other formats; JSON has no NaN and no
infinity either, and a table with no rows is not written as JSON lines at all
(``NEEDS_A_ROW``). Where a format reads a value it holds in a spelling the
others do not, by ruling, the cell is written and left out of the comparison
only (``DISAGREE``). A known bug that would fail the property is
masked the same way (``KNOWN``), naming the ticket that owns it,
so that the gate stays green and the bug stays written down: fixing it is
deleting its entry and watching the property hold without it.

Every column is generated at a dtype, the ``id`` column included, and ``id``
exists for one reason: a workbook row with no stored cells is not a row
(ADR-0017), so every row keeps one cell a workbook stores.

Run as ``make fuzz``, a failing table is also written into the specimen corpus
(``save``) with a ticket to triage it, so that a bug found once is never lost.
"""

import datetime as dt
import hashlib
import math
import operator
import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import polars as pl
import specimen
import xlsxwriter
from examine import (
    Examined,
    assert_invariants,
    assert_same_reading,
    assert_same_types,
    examine,
    left_out,
)
from hypothesis import strategies as st

# The values.

PIECES = (
    # Delimiters, quotes and line ends, each a way of splitting one csv cell in two.
    ",",
    ";",
    "\t",
    "|",
    '"',
    "'",
    '""',
    "\n",
    "\r\n",
    "\r",
    # A combining mark, alone and on its letter; emoji a joiner or a flag holds together.
    "é",
    "́",
    "\U0001f469‍\U0001f469‍\U0001f467",
    "\U0001f1fa\U0001f1f3",
    "\U0001f600",
    # Right-to-left text, and the marks that turn a line's direction around.
    "שלום",
    "مرحبا",
    "‏",
    "‮",
    # Words a reader might take for something other than text.
    "TRUE",
    "True",
    "FALSE",
    "false",
    "NaN",
    "inf",
    "-0",
    "null",
    "N/A",
    " ",
)
"""Pieces of text a hostile string is assembled from."""

ALPHABET = st.characters(exclude_categories=("Cc", "Cs"))
"""Any character but a control or a lone surrogate.

A workbook is XML, which has no way to hold most control characters; those are
ticket 03's structures, not a value a user types.
"""

WORKBOOK_LONGEST = 32_767
"""The most characters a workbook cell holds (Excel's limit, and xlsxwriter's)."""

WORKBOOK_WIDEST_INTEGER = 2**53
"""Past this a workbook number, which is a double, no longer holds every integer."""


def _texts() -> st.SearchStrategy[str]:
    piece = st.sampled_from(PIECES) | st.text(ALPHABET, min_size=1, max_size=4)
    assembled = st.lists(piece, max_size=6).map("".join)
    leading_zeros = st.builds(
        operator.add,
        st.text("0", min_size=1, max_size=4),
        st.text("0123456789", max_size=6),
    )
    capitalised = st.sampled_from(("TRUE", "True", "FALSE", "False", "tRUE", "fALSE"))
    # Built by repetition, not drawn a character at a time: a draw that long is
    # all hypothesis would have time for.
    long = st.builds(operator.mul, piece, st.integers(8_000, 12_000))
    return assembled | leading_zeros | capitalised | long


def _floats() -> st.SearchStrategy[float]:
    extremes = st.sampled_from(
        (
            math.nan,
            math.inf,
            -math.inf,
            -0.0,
            1e308,
            -1e308,
            1.7976931348623157e308,
            5e-324,
            -5e-324,
            2.2250738585072014e-308,
        )
    )
    return extremes | st.floats()


def _integers() -> st.SearchStrategy[int]:
    widest = 2**63
    return st.sampled_from((0, -1, widest - 1, -widest, 2**53 + 1)) | st.integers(
        -widest, widest - 1
    )


def _dates() -> st.SearchStrategy[dt.date]:
    before_1900 = st.dates(max_value=dt.date(1899, 12, 31))
    around_excel_s_leap_day = st.dates(dt.date(1900, 1, 1), dt.date(1900, 3, 31))
    return before_1900 | around_excel_s_leap_day | st.dates()


@dataclass(frozen=True)
class Kind:
    """One dtype a generated column can have, and where its values come from."""

    dtype: pl.DataType
    values: st.SearchStrategy[object]


KINDS = (
    Kind(pl.String(), _texts()),
    Kind(pl.Float64(), _floats()),
    Kind(pl.Int64(), _integers()),
    Kind(pl.Boolean(), st.booleans()),
    Kind(pl.Date(), _dates()),
)

MOST_ROWS = 12
MOST_COLUMNS = 4


@st.composite
def tables(draw: st.DrawFn) -> pl.DataFrame:
    """A table of ``id`` and up to ``MOST_COLUMNS`` columns of hostile values, some missing."""
    rows = draw(st.integers(0, MOST_ROWS))
    kinds = draw(st.lists(st.sampled_from(KINDS), min_size=1, max_size=MOST_COLUMNS))
    columns = [pl.Series("id", range(1, rows + 1), dtype=pl.Int64)]
    for at, kind in enumerate(kinds, start=1):
        cells = st.none() | kind.values
        values = draw(st.lists(cells, min_size=rows, max_size=rows))
        columns.append(pl.Series(f"c{at}", values, dtype=kind.dtype))
    return pl.DataFrame(columns)


# What each format holds.

Mask = Callable[[str, pl.DataType], pl.Expr | None]
"""Which of a column's cells something applies to, as an expression; ``None`` for none of them."""


def _workbook_cannot_hold(name: str, dtype: pl.DataType) -> pl.Expr | None:
    column = pl.col(name)
    if dtype == pl.Float64:
        return ~column.is_finite()
    if dtype == pl.String:
        # xlsxwriter writes an empty string as a blank cell, and truncates a long one.
        return (column == "") | (column.str.len_chars() > WORKBOOK_LONGEST)
    if dtype == pl.Int64:
        return column.abs() > WORKBOOK_WIDEST_INTEGER
    return None


def _json_cannot_hold(name: str, dtype: pl.DataType) -> pl.Expr | None:
    # JSON has no NaN and no infinity: polars' write_ndjson writes each as null.
    if dtype == pl.Float64:
        return ~pl.col(name).is_finite()
    return None


HELD: dict[str, Mask] = {
    "csv": lambda name, dtype: None,
    "parquet": lambda name, dtype: None,
    "xlsx": _workbook_cannot_hold,
    "arrow": lambda name, dtype: None,
    "jsonl": _json_cannot_hold,
}
"""The cells each format cannot hold: left out of the file and of any agreement with it."""


@dataclass(frozen=True)
class Known:
    """A bug the property would find in one format, the cells that set it off, and its ticket.

    ``in_file`` says what the bug breaks: a reading of the file, in which case its
    cells are left out of the file; or only the agreement with the other formats,
    in which case they are written and held to every other invariant.
    """

    ticket: str
    format: str
    cells: Mask
    in_file: bool


ISSUES = specimen.REPOSITORY / ".scratch" / "file-robustness" / "issues"
"""Where a ticket for a failure the fuzzing run found is written."""


def _ticket_path(name: str) -> str:
    return (ISSUES / f"{name}.md").relative_to(specimen.REPOSITORY).as_posix()


def _rounded_to_nine_places(name: str, dtype: pl.DataType) -> pl.Expr | None:
    """A number the workbook reading rounds, or spells out in full where polars would not.

    Accepted, not a bug (ADR-0043). The workbook reading writes nine decimal
    places of the double's exact value, and polars the shortest text that
    round-trips. The two meet only on a number with at most nine places and
    fifteen significant digits in all, which is under a million, and at least
    1e-4, below which polars writes an exponent.
    """
    if dtype != pl.Float64:
        return None
    column = pl.col(name)
    plain = (column == 0) | column.abs().is_between(1e-4, 1e6, closed="left")
    return ~plain | (column.round(9) != column)


DISAGREE: dict[str, Mask] = {
    "csv": lambda name, dtype: None,
    "parquet": lambda name, dtype: None,
    "xlsx": _rounded_to_nine_places,
    "arrow": lambda name, dtype: None,
    "jsonl": lambda name, dtype: None,
}
"""The cells each format reads, by ruling, in a spelling the others do not: left out of agreeing.

A workbook number is compared at nine decimal places (ADR-0043). ADR-0045's setting restores the
digits, but it is off by default, and the property holds the default reading.
"""


KNOWN: dict[str, Known] = {}
"""Every bug the property is known to find, masked until its ticket is closed."""


def mask(table: pl.DataFrame, *masks: Mask) -> pl.DataFrame:
    """Where any of ``masks`` applies, one boolean column per column of ``table``."""

    def applies(name: str, dtype: pl.DataType) -> pl.Expr:
        found = [expr for given in masks if (expr := given(name, dtype)) is not None]
        if not found:
            return pl.repeat(False, pl.len()).alias(name)
        return pl.any_horizontal(*found).fill_null(False).alias(name)

    return table.select(applies(name, dtype) for name, dtype in table.schema.items())


# Writing and holding.


def write(table: pl.DataFrame, path: Path) -> pl.DataFrame:
    """``table`` written to ``path`` in the format its extension names; what the file holds."""
    format_name = path.suffix.removeprefix(".")
    held = left_out(table, mask(table, *_left_out_of(format_name, in_file=True)))
    if format_name == "csv":
        held.write_csv(path)
    elif format_name == "parquet":
        held.write_parquet(path)
    elif format_name == "arrow":
        held.write_ipc(path)
    elif format_name == "jsonl":
        held.write_ndjson(path)
    elif format_name == "xlsx":
        held.write_excel(path)
    else:
        raise ValueError(f"no writer for {path.name}")
    return held


FORMATS = tuple(HELD)

NEEDS_A_ROW = frozenset({"jsonl"})
"""The formats that say their columns only in their rows: a table with none is an empty file,
which is an unreadable one (``test_ndjson.test_an_empty_file_is_an_unreadable_file``), so it
is not written in them at all."""


def formats_holding(table: pl.DataFrame) -> list[str]:
    """The formats ``table`` is written in: every one, less those it has no rows for."""
    return [name for name in FORMATS if table.height or name not in NEEDS_A_ROW]


def hold_everywhere(table: pl.DataFrame, directory: Path) -> None:
    """``table`` in every format, each file held to the invariants and all to agreeing.

    Each format is agreed with the first, over the cells both hold; and the csv
    and the workbook on the [[column type]] of every column they write alike.
    """
    formats = formats_holding(table)
    examined: dict[str, Examined] = {}
    for format_name in formats:
        path = directory / f"table.{format_name}"
        written = write(table, path)
        examined[format_name] = examine(path)
        assert_invariants(examined[format_name], written)
    for format_name in formats[1:]:
        assert_same_reading(
            [examined[formats[0]], examined[format_name]],
            ignoring=mask(
                table,
                *_left_out_of(formats[0], in_file=False),
                *_left_out_of(format_name, in_file=False),
            ),
        )
    # A parquet's types are the ones it stores, so the text formats agree among themselves.
    assert_same_types([examined["csv"], examined["xlsx"]])


def _left_out_of(format_name: str, *, in_file: bool) -> list[Mask]:
    """What is left out of a format's file, ``in_file``, or else out of agreeing with it."""
    known = [
        bug for bug in KNOWN.values() if bug.format == format_name and (bug.in_file or not in_file)
    ]
    ruled = [] if in_file else [DISAGREE[format_name]]
    return [HELD[format_name], *ruled, *(bug.cells for bug in known)]


# Saving a failure as a specimen, for ``make fuzz``.

FUZZED = specimen.SPECIMENS / "fuzzed"
"""Where the fuzzing run's specimens go: a directory of their own, so they are easy to review."""


def save(table: pl.DataFrame, failure: BaseException) -> list[Path]:
    """``table`` written into the corpus as specimens expected to fail, under a new ticket.

    The files that fail on their own are saved alone, each with the missing
    cells of the table it was written from; if none does, the failure is the
    formats disagreeing and all of them are saved, as one group that must agree.
    Returns the sidecars written.
    """
    digest = hashlib.sha256(table.write_json().encode()).hexdigest()[:12]
    FUZZED.mkdir(parents=True, exist_ok=True)
    written: dict[Path, pl.DataFrame] = {
        path: write(table, path)
        for path in (FUZZED / f"{digest}.{name}" for name in formats_holding(table))
    }
    failing = [path for path, held in written.items() if _fails(path, held)]
    if not failing:
        # The formats disagree. Each file is written again holding only the cells every
        # format holds, so the group is held to agreeing without a mask, and agrees once
        # the bug is fixed.
        everywhere = [cells for name in FORMATS for cells in _left_out_of(name, in_file=True)]
        common = left_out(table, mask(table, *everywhere))
        written = {path: write(common, path) for path in written}
    kept = failing or list(written)
    ticket = _ticket(digest, failure, kept)
    sidecars = []
    for path in kept:
        sidecar = specimen.sidecar_of(path)
        given: dict[str, object] = {
            "origin": _origin(failure),
            "written": specimen.written(written[path]),
            "expected_failure": {
                "ticket": ticket.relative_to(specimen.REPOSITORY).as_posix(),
                "why": _first_line(failure),
            },
        }
        if not failing:
            given["agrees_with"] = f"fuzzed-{digest}"
        sidecar.write_text(specimen.dumps(given), encoding="utf-8")
        specimen.approve(sidecar)
        sidecars.append(sidecar)
    for path in set(written) - set(kept):
        path.unlink()
    return sidecars


def _fails(path: Path, written: pl.DataFrame) -> bool:
    """Whether one file breaks an invariant on its own; a traceback out of ``examine`` does too."""
    try:
        assert_invariants(examine(path), written)
    except Exception:
        return True
    return False


def _first_line(failure: BaseException) -> str:
    return (str(failure).strip().splitlines() or [type(failure).__name__])[0]


def _origin(failure: BaseException) -> dict[str, str]:
    return {
        "producer": "polars (csv, parquet, arrow, jsonl), xlsxwriter through polars (xlsx)",
        "version": f"polars {pl.__version__}, xlsxwriter {xlsxwriter.__version__}",
        "made": "make fuzz: a falsifying example of engine/tests/test_generated_values.py",
        "license": "MIT, as Captain Grid",
        "why": f"The fuzzing run found it failing: {_first_line(failure)}",
    }


def _ticket(digest: str, failure: BaseException, files: list[Path]) -> Path:
    ISSUES.mkdir(parents=True, exist_ok=True)
    numbers = [int(found[1]) for p in ISSUES.glob("*.md") if (found := re.match(r"(\d+)-", p.name))]
    ticket = ISSUES / f"{max(numbers, default=0) + 1:02d}-fuzzed-{digest}.md"
    names = "\n".join(f"- `{path.relative_to(specimen.REPOSITORY).as_posix()}`" for path in files)
    ticket.write_text(
        f"# {ticket.stem.split('-', 1)[0]}: A generated table fails ({digest})\n\n"
        "**Status:** needs-triage\n\n"
        "**Blocked by:** None\n\n"
        "**What to build:**\n\n"
        "`make fuzz` found a table the invariants do not hold for, and saved it as the "
        "specimens below, marked expected-to-fail under this ticket. Find what is wrong, "
        "give this ticket a name that says so, and fix it; the specimens start passing, "
        "and the suite says so until their mark is removed.\n\n"
        f"{names}\n\n"
        "**The failure:**\n\n"
        f"```\n{failure}\n```\n",
        encoding="utf-8",
    )
    return ticket
