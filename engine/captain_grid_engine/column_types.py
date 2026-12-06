"""The [[column type]]s: the one type a whole column is held as (ADR-0044).

Its own module because both the viewer's header and its [[filter]] read a
column by it: the header to say what the column is, the filter to know what a
condition's value is read at and whether it can be ordered.

**A csv's or a workbook's types are found from its text** (``found``), which is
the [[normalised parquet]] the reader makes of it: each column takes the first
of boolean, integer, float, date, datetime and time that every non-blank value
reads as, exactly as written, and is text otherwise. Strict, not a threshold:
one ``n/a`` in a million rows keeps a column text, so nothing in the file
disappears. A blank is a missing cell; an empty string, a space or a padded
``" 12 "`` is a value, and not a number as written.

What "reads as" means is ``reading``, one polars expression per type that is the
typed value where the text reads as it and missing where it does not. The check
and the cast are that same expression, so a column found to be an integer can
never be cast to something the check did not see.
"""

import polars as pl

from captain_grid_engine.said import col

INTEGER, FLOAT, DATE, DATETIME, TIME, DURATION, TEXT, BOOLEAN, NESTED, OTHER = (
    "integer",
    "float",
    "date",
    "datetime",
    "time",
    "duration",
    "text",
    "boolean",
    "nested",
    "other",
)
"""The [[column type]]s, as the wire names them."""

NUMERIC = frozenset({INTEGER, FLOAT})
"""The column types whose values are numbers, which the grid draws against the right edge."""

ORDERED = frozenset({INTEGER, FLOAT, DATE, DATETIME})
"""The column types whose values have an order a person means by ``>``, which a filter may ask."""


def column_type(dtype: pl.DataType) -> str:
    """The [[column type]] a polars dtype is, which is the one the header shows."""
    if dtype.is_integer():
        return INTEGER
    if dtype.is_float() or dtype.is_decimal():
        return FLOAT
    if dtype == pl.Date:
        return DATE
    if isinstance(dtype, pl.Datetime):
        return DATETIME
    if dtype == pl.Time:
        return TIME
    if isinstance(dtype, pl.Duration):
        return DURATION
    if dtype == pl.String or isinstance(dtype, pl.Categorical | pl.Enum):
        return TEXT
    if dtype == pl.Boolean:
        return BOOLEAN
    if dtype.is_nested():
        return NESTED
    return OTHER


FOUND = (BOOLEAN, INTEGER, FLOAT, DATE, DATETIME, TIME)
"""The types a column of text can be found to be, first tried first; text is what is left."""

SAMPLE = 1_000
"""How many rows rule a type out before the whole column is asked (ADR-0044).

The sample can only rule a type out, never accept one: a type left standing is
checked over every value, so the answer is the one the whole column gives and a
misfit at row 1,001 still makes its column text. What the sample saves is the
whole-column check of every type a column's first rows already refuse, which is
most of them for most columns.
"""

_INTEGER = r"^(?:0|-?[1-9][0-9]*)$"
"""A whole number as a person writes one: no sign but a minus, no leading zero, no ``-0``.

``[0-9]`` rather than ``\\d`` here and below, which polars' regex reads as any Unicode digit.
"""
_FLOAT = r"^(?:-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|NaN|-?inf)$"
"""A number with a decimal point, an exponent, or neither; and the spellings polars writes for
the floats that are not numbers, so a column it wrote with a NaN in it reads back as floats."""
_DAY = r"[0-9]{4}-[0-9]{2}-[0-9]{2}"
_CLOCK = r"[0-9]{2}:[0-9]{2}:[0-9]{2}"
_DATE = rf"^{_DAY}(?:[ T]00:00:00(?:\.0+)?)?$"
"""An ISO date, or an ISO datetime at midnight: a workbook writes its dates with the time."""
_DATETIME = rf"^{_DAY}[ T]{_CLOCK}(?:\.[0-9]{{1,6}})?$"
"""To the microsecond, which is what the datetime is held at, so no digit written is dropped."""
_TIME = rf"^{_CLOCK}(?:\.[0-9]{{1,9}})?$"


def reading(kind: str, text: pl.Expr) -> pl.Expr:
    """``text`` as the type ``kind``: the value where it reads as one, missing where it does not.

    Each is a shape the text must have, and the cast polars makes of what has
    it — the shape because a cast alone is lenient (``+5``, ``017`` and
    ``2025-8-5`` all cast), the cast because a shape alone is not a value
    (``2025-02-30`` and an integer past int64 have the shape).
    """
    if kind == BOOLEAN:
        folded = text.str.to_lowercase()
        return pl.when(folded.is_in(["true", "false"])).then(folded == "true")
    if kind == INTEGER:
        return pl.when(text.str.contains(_INTEGER)).then(text.cast(pl.Int64, strict=False))
    if kind == FLOAT:
        return pl.when(text.str.contains(_FLOAT)).then(text.cast(pl.Float64, strict=False))
    if kind == DATE:
        day = text.str.slice(0, 10).str.to_date("%Y-%m-%d", strict=False)
        return pl.when(text.str.contains(_DATE)).then(day)
    if kind == DATETIME:
        spaced = text.str.replace("T", " ", literal=True)
        stamp = spaced.str.to_datetime("%Y-%m-%d %H:%M:%S%.f", time_unit="us", strict=False)
        return pl.when(text.str.contains(_DATETIME)).then(stamp)
    if kind == TIME:
        return pl.when(text.str.contains(_TIME)).then(text.str.to_time("%H:%M:%S%.f", strict=False))
    raise ValueError(f"{kind} is not a type a column of text is found to be")


def day(text: pl.Expr) -> pl.Expr:
    """A date column's ``text`` as the day it names, without the midnight a workbook
    writes a date at (ADR-0017): every value of a date column has ``_DATE``'s shape, so
    the day is its first ten characters."""
    return text.str.head(10)


def found(frame: pl.LazyFrame) -> tuple[str, ...]:
    """Each column of ``frame``, all text, as the [[column type]] its values read as (ADR-0044).

    Two passes, each one polars query over every column at once: the first
    ``SAMPLE`` rows rule types out, and the whole frame is asked only about the
    types left standing, and whether each column has a value at all — a column
    with none is text rather than, vacuously, a boolean.

    The whole frame is asked on the streaming engine, which reads it a row group
    at a time; the in-memory engine holds every column whole. Measured
    (2026-10-20, dev machine, polars 1.44.2) on the text parquet of ``make
    budget``'s viewer csv, 900,000 x 54, in row groups of 2,500 rows
    (``reader.ROW_GROUP``): 0.10s at a peak footprint of 0.18 GB streaming,
    against 0.15s at 2.02 GB in memory.
    """
    names = frame.collect_schema().names()
    if not names:
        return ()
    sample = frame.head(SAMPLE).select(
        _fits(name, kind).alias(f"{at}:{kind}") for at, name in enumerate(names) for kind in FOUND
    )
    ruled = sample.collect().row(0, named=True)
    standing = [[kind for kind in FOUND if ruled[f"{at}:{kind}"]] for at in range(len(names))]
    whole = (
        frame.select(
            *(col(name).is_not_null().any().alias(f"{at}:any") for at, name in enumerate(names)),
            *(
                _fits(name, kind).alias(f"{at}:{kind}")
                for at, name in enumerate(names)
                for kind in standing[at]
            ),
        )
        .collect(engine="streaming")
        .row(0, named=True)
    )
    return tuple(
        next((kind for kind in standing[at] if whole[f"{at}:{kind}"]), TEXT)
        if whole[f"{at}:any"]
        else TEXT
        for at in range(len(names))
    )


def _fits(name: str, kind: str) -> pl.Expr:
    """Whether every non-blank value of column ``name`` reads as ``kind``."""
    text = col(name)
    return reading(kind, text).null_count() == text.null_count()


def held_as(name: str, kind: str) -> pl.Expr:
    """Column ``name``, all text, held as the [[column type]] ``kind`` that ``found`` gave it."""
    return col(name) if kind == TEXT else reading(kind, col(name)).alias(name)
