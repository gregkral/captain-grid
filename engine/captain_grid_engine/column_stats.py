"""What one of a [[viewer]]'s columns holds: its [[column stats]], worked out when asked.

Nothing here runs until the user opens the Columns page, which asks for each
column in turn (ADR-0109): the grid opens at the speed of the read, and a column is as wide as its
text rather than as wide as a block of numbers above it (viewer ticket 11).
The rows counted are the ones the [[filter]] lets through, handed in as a lazy
frame of that one column.

**One pass over the rows, and an answer the same size for ten rows or ten
million.** Every stat is an aggregate polars works out (ADR-0015); what comes
back is a handful — five values, twenty counts and twenty-one
edges at most — and only that is read in Python.

**A text column is counted once, by value, and everything else is said of the
counts.** One ``group_by`` over the rows gives each distinct value and how many
rows hold it; the rows, the missing, the distinct count and the most common
values are sums and a ``top_k`` over those.

**A column of all different values is said to be unique**, whatever its type
but nested. A text column then names none of its values: three of a hundred
different towns, each held once, said nothing about the column; that every
value is held once does. A column of one value is not called unique: naming the
value says more. Not looking for the most common values there also spares the
``top_k`` its 0.69s on 10M different values.

**A text column's length is its shortest and its longest value in characters**,
not in bytes, found over its distinct values, which the count already holds.

**A number column's std dev is the sample one (n - 1)**, of the same values as
its mean, as polars' ``std`` gives it. A date's median is a date, the instant
halfway cut to its type, drawn as its min and max are.

The length, the std dev, a date's median and the uniqueness of a column of any
type cost little: on 10M rows read from a parquet (2026-11-14, 10 cores) the
pass took 120ms before and 121ms after for floats, 93ms and 97ms for
integers, 54ms and 51ms for text of 500 values and 2.17s and 2.20s for text
of 10M values; dates, which gained the median and the uniqueness check, went
from 34ms to 59ms.

**A number's and a date's quartiles, and a number's zeros and negatives, are of
the values its mean is of**, and so are their five most common values: a
``value_counts`` and a ``top_k_by`` in the same pass, put in order and drawn
after it, on five rows. A date's quartiles are dates, cut to the type as its
median is. A text's min and max are its first and last value in the order of
the characters' code points, found over its distinct values. On 10M rows read
from a parquet (2026-11-14, 10 cores) the pass took 129ms before and 169ms
after for floats, 82ms and 93ms for integers of 1,000 values, 51ms and 89ms
for dates, and 58ms for text of 500 values, as before. Integers of 10M
different values went from 53ms to 435ms: the count of every value is the
cost, and is paid in the same pass whether or not the column is unique.

**A number's far values are those past a fence**: below Q1 - 3 x IQR or above
Q3 + 3 x IQR, of the values its quartiles are of, counted in the same pass.
**A text column counts how many of its values read as a number, a number with
a decimal comma, a date and a datetime**, by the rules its [[column type]] is
found by (``column_types.reading``), over its distinct values and their
counts, as its length is. The view decides what share is enough to say so
(ADR-0109). The file has no decimal separator of its own to read with, so
both separators are counted, and the view says the one more values read with.
On 10M rows read from a parquet (2026-11-14, 10 cores) the pass took 95ms
before and 128ms after for integers of 1,000 values, 511ms and 522ms for
floats of 10M values, 79ms and 83ms for dates (which count nothing new), 53ms
for text of 500 values, as before, and 2.21s and 2.68s for text of 10M
values, where the four readings run over every value.

**A histogram is twenty bins from its low end to its high end, at short edges**
(``_breaks``): twenty equal steps, each edge rounded to what the Columns page
writes short and a link to the bar's rows says exactly, and polars' ``hist``
counts at those edges, in the same pass. So the rows a bar's link lets through
are the bar's count. A date or a datetime is binned on its physical integer,
its edges on a whole day (or hour, minute, second), and its edges turned back
into dates. A number's two fences are rounded so too (``_far``). Missing values
are left out, since they have their own count, and so are a float's infinities
and NaN, which have no place between two edges. A column of one value is one
bar, since twenty bins around a point would draw nineteen empty ones and a bar
that is not at the value. On 10M rows read from a parquet (2026-11-14, 10
cores) the pass took 530ms before and 630ms after for floats of 10M values,
130ms and 270ms for integers of 1,000 values and 117ms and 167ms for dates:
counting at given edges costs more than at equal ones.

**A number's histogram holds the values between its two fences** (ADR-0111).
Its low end is the lowest value that is not below the lower fence. Its high
end is the highest value that is not above the upper fence. Thus a few far
values do not put all the other rows in one bar. A value past a fence is in
no bar. The far counts say it, and ``low`` and ``high`` still say the min and
the max. A column can have no spread: its quartiles are equal, so the fences
are the quartiles and each other value is far. Then, and where the fences are
``null``, the two ends are the min and the max, as before. A date or a
datetime has no fences. Its histogram goes from its min to its max. The two
ends are found ahead of the pass, as the quartiles are. On 10M rows read from
a parquet (2026-11-17, 10 cores), the pass took 607ms before and 587ms after
for floats of 10M values with 30 far. It took 266ms and 146ms for integers of
1,000 values, and 136ms and 140ms for dates. With the two ends found inside
the pass, it took 1,022ms and 638ms.

**A comparison bins the two sides of a column slot at one set of edges**
(ADR-0111). This is so where the two are numbers, or dates or datetimes of one
type (``shares``). The edges go from the lower of the two sides' low ends to
the higher of their high ends (``widened``). Each side finds its ends over the
rows that the [[filter]] lets through on that side. Each side's bars count
only its own rows, and only those between its own fences. Its far counts are
its own too. Thus a value past its file's fence is in no bar, also where the
other side's edges reach past that fence.

So the ends and a number's quartiles are found ahead of the pass, as their
own query (``spread``). The pass gets them as values. A comparison holds each
side's spread, so the second side's stats find both. On 10M rows a side read
from a parquet (2026-11-17, 10 cores), the stats of the two sides took
1,528ms before and 1,563ms after for floats of 10M values with 30 far. They
took 427ms and 440ms for integers of 1,000 values, and 432ms and 419ms for
dates. Under a filter that lets half the rows through, they took 976ms and
972ms, 388ms and 394ms, and 422ms and 400ms. A viewer's stats with no filter
took 768ms and 786ms for the floats, 217ms and 222ms for the integers, and
221ms and 206ms for the dates. Under the filter, they took 476ms before and
428ms after, 192ms and 171ms, and 190ms and 167ms.

**Under a filter, the spread and the pass read one copy of the rows**
(``gathered``). A number's or a date's rows are read twice, by the spread and
by the pass. Thus the rows that the filter lets through are collected once,
and only the one column ``value`` is held. A text column is read once, so its
rows stay lazy. Again on 10M rows, under the filter (2026-11-17, 10 cores,
another day's load), a comparison's stats took 711ms with the column
collected and 795ms with no collect for the floats. They took 258ms and 359ms
for the integers, and 228ms and 329ms for the dates: 12%, 39% and 44% more
with no collect. A viewer's took 356ms and 407ms, 125ms and 175ms, and 116ms
and 166ms. Thus the column is collected. With no filter, a comparison's stats
took 1,233ms, 301ms and 269ms, and a viewer's 612ms, 146ms and 134ms.

**A number column's mean and median are of the values its histogram bins**, so
a float's are of its finite values; worked out as floats, whatever the column
holds, since the mean of whole numbers need not be one (look-and-feel ticket 24).
Its sum is of the same values, so the mean times their count is the sum. With
no values, the sum is ``null``, as the mean is, so the two agree.

**A whole-number sum is exact or not said, and travels as text.** Polars sums
an Int64 into an Int64 and wraps past its limit without a word, so the sum is
found in an Int128, which a column of 64 bits or fewer and of fewer than
2 ** 64 rows cannot wrap. A 128-bit column's sum can: it is said only where
its largest value times its count is under 2 ** 126 (worked out as floats, so
with a margin of two), and is ``null`` otherwise, which the view says as a dash.
A JSON number loses digits past 2 ** 53, so the sum goes on the wire as its
full digits in text: the view writes it as it comes. A float's sum is a float,
of its finite values, as its mean is.

**A stat that overflows is ``null``.** Finite floats can add up past what a float
holds: the sum of 1.7e308 and 1.7e308 is ``inf``, and adding more of the opposite
sign gives ``nan``. JSON has neither, and the tab cannot parse an answer that
holds one, so such a sum, mean or median is ``null``, which the view says as a
dash. A range past what a float holds has no bars, as polars cannot bin it; its
min and max are values of the column and are said.

**A float's range is its finite values', and what is not finite is counted.**
The range is the min and max finite value, not an ``inf`` the bars never
reach; NaN and the infinities are counted as not finite instead, so the bars,
the far counts and that count add up to the values present and nothing drops
out unseen (viewer ticket 23).

**A number column's decimals are what its mean and its float sum are written at**
(ADR-0103), and they are of the same values as the mean, so they follow the
[[filter]]. An integer has 0, and a Decimal its scale, with at most ``MOST_DECIMALS``.
A float has the fewest decimals that hold every value: the lowest *d* where each
value is the same rounded to *d*, or ``MOST_DECIMALS`` where none fits, which is
what float noise (``0.30000000000000004``) gets. With no values, every value is
whole, so a column has 0, and no mean and no sum to write at them.

**A number column's min and max come twice** (ADR-0103's amendment): in ``low``
and ``high`` as the grid draws them, which the histogram's two ends are labelled
with, and in ``min`` and ``max`` in the form the sum has, which the view writes
at the column's decimals with grouping, as it writes the sum. A whole number's
and a Decimal's are text, since a JSON number loses digits past 2 ** 53; a
float's are numbers. A date's, a time's and a text's are in ``low`` and ``high``
only, as the grid draws them.
"""

from collections.abc import Callable
from dataclasses import asdict, dataclass, replace

import polars as pl

from captain_grid_engine.column_types import (
    BOOLEAN,
    DATE,
    DATETIME,
    FLOAT,
    INTEGER,
    NUMERIC,
    TEXT,
    column_type,
    reading,
)

COMMON = 5
"""How many of a text, number or date column's values are named; the rest are Other."""

QUARTERS = {"q25": 0.25, "q75": 0.75}
"""The quantiles a ranged column says, by their names on the wire."""

FAR = 3
"""How many IQRs past a quartile a number's value must be to be far: past a fence."""

NUMBER_ONLY = (
    "mean",
    "std",
    "zeros",
    "negatives",
    "far_below",
    "far_above",
    "far_low",
    "far_high",
    "sum",
    "min",
    "max",
    "decimals",
)
"""The stats only a number column has, each as the pass found it."""

READS = {"reads_number": FLOAT, "reads_date": DATE, "reads_datetime": DATETIME}
"""The types a text column's values are counted as reading as, by their names on the wire."""

BINS = 20
"""How many bars a histogram has, between the two ends it is binned between."""

RANGED = NUMERIC | {DATE, DATETIME}
"""The column types that have a range, and a histogram across it."""

MOST_DECIMALS = 6
"""The most decimals a number column's mean and float sum are written at (ADR-0103)."""

VALUE = "value"
"""What the one column is called in the frame handed in, whatever the source calls it."""

_COUNT = "count"

ENDS = ("floor", "ceiling")
"""What the two ends a histogram is binned between are called in the pass, low first."""

Drawing = Callable[[str, pl.DataType], pl.Expr]
"""The column named, as the text the grid draws for a value of the type given: ``viewer.shown``."""


@dataclass(frozen=True)
class Counted:
    """A value, and how many of the rows counted hold it."""

    value: str
    count: int


@dataclass(frozen=True)
class Histogram:
    """How a column's values spread across its range: counts and edges, never values.

    A number's range is the values between its fences, a date's its min to its max.

    ``edges`` is one longer than ``counts``: bar ``i`` runs from ``edges[i]`` to
    ``edges[i + 1]``. Numbers for a number column, and for a date or a datetime
    the text polars prints for one.
    """

    counts: tuple[int, ...]
    edges: tuple[float | str, ...]


@dataclass(frozen=True)
class ColumnStats:
    """One column's [[column stats]] over the rows a filter let through."""

    column: str
    """The column's key."""
    type: str
    """Its [[column type]], which decides which of the rest there are."""
    rows: int
    """How many rows were counted: those the filter let through."""
    missing: int
    distinct: int | None
    """How many different values there are, a missing value not among them; nothing if nested.

    Exact, never ``approx_n_unique``. On a 10M-row text column of 10M different
    values (2026-09-25, 10 cores) ``n_unique`` took 143ms and
    ``approx_n_unique`` 32ms: a tenth of a second on a pass of seconds that the
    user asked for, so the count is the true one and never shown as ``≈``. A
    text column's is the number of values its count found, which costs nothing
    on top.
    """
    common: tuple[Counted, ...] = ()
    """A text, number or date column's most common values, most common first, ties in order.

    None if unique. A number's are of the same values as its mean; each value
    as the grid draws it.
    """
    unique: bool | None = None
    """Whether the column holds more than one value and none twice; nothing if nested."""
    shortest: int | None = None
    """A text column's shortest value, in characters (not bytes); nothing with no values."""
    longest: int | None = None
    """A text column's longest value, in characters."""
    low: str | None = None
    """The min value of a number, date, datetime or text column, as polars prints it.

    A float's min finite value: the one its histogram starts at, where it has no
    far value below. A text's first value in the order of its characters' code
    points.
    """
    high: str | None = None
    min: str | float | None = None
    """A number column's min value in the form of its sum, which the view writes as the sum.

    A whole number's or a Decimal's as text, every digit kept; a float's min
    finite value as a float. Nothing with no values, and for any other type,
    whose min is ``low`` only. The module's docstring has why.
    """
    max: str | float | None = None
    """A number column's max value, in the form ``min`` is."""
    mean: float | None = None
    """A number column's mean, of the values its histogram bins: a float's finite ones.

    ``null`` where it overflows, since JSON has no ``inf`` or ``nan``.
    """
    median: float | str | None = None
    """A number column's median, of the same values as its mean; ``null`` where it overflows.

    A date's or a datetime's is a value of its type, as the grid draws it: the
    instant halfway, cut to the type, so a date between two days is the first.
    """
    std: float | None = None
    """A number column's sample std dev (n - 1), of the same values as its mean.

    ``null`` with fewer than two such values, and where it overflows.
    """
    q25: float | str | None = None
    """The 25% quantile of a number column, of the values its median is of; ``null`` with none.

    A straight line between the two values it falls between, as the median
    has. A date's or a datetime's is a value of its type, as its median is.
    """
    q75: float | str | None = None
    """The 75% quantile, as ``q25`` is."""
    zeros: int | None = None
    """How many of a number column's values are zero, of the values its mean is of."""
    negatives: int | None = None
    """How many of a number column's values are below zero, of the values its mean is of."""
    far_below: int | None = None
    """How many of a number column's values are below its lower fence, Q1 - 3 x IQR.

    Of the values its mean is of; 0 with none. The module's docstring has the fences.
    """
    far_above: int | None = None
    """How many of a number column's values are above its upper fence, Q3 + 3 x IQR."""
    far_low: float | None = None
    """A number column's lower fence, which ``far_below`` counts past; nothing with no values.

    Rounded down to two figures of 3 x IQR, so the [[column details]] write it short
    and their link lets through the rows counted. The module's docstring has the fences.
    """
    far_high: float | None = None
    """A number column's upper fence, rounded up as ``far_low`` is rounded down."""
    reads_number: int | None = None
    """How many of a text column's values read as a number with a decimal point.

    By the rules its [[column type]] is found by (``column_types.reading``), an
    integer too. A count of values, not of distinct ones; nothing for any other type.
    """
    reads_comma_number: int | None = None
    """How many of a text column's values read as a number with a decimal comma.

    As ``reads_number``, with a ``,`` in the place of the point, and no ``.`` in the value.
    """
    reads_date: int | None = None
    """How many of a text column's values read as a date, as ``reads_number`` counts."""
    reads_datetime: int | None = None
    """How many of a text column's values read as a datetime, as ``reads_number`` counts."""
    decimals: int | None = None
    """The decimals a number column's mean and float sum are written at, from 0 to 6; else nothing.

    The module's docstring says how they are counted.
    """
    sum: str | float | None = None
    """A number column's sum, of the same values as its mean; ``null`` if there are none.

    An integer's as text, every digit kept, or nothing where a 128-bit column's
    sum cannot be made exact (the module's docstring has why); a float's a float,
    or ``null`` where it overflows, since JSON has no ``inf`` or ``nan``.
    """
    histogram: Histogram | None = None
    """A ranged column's bars; nothing with no values, or with a range past what a float holds."""
    not_finite: int | None = None
    """A float column's NaN and infinities, which have no place in its range or its histogram."""
    trues: int | None = None
    """A boolean column's trues."""
    falses: int | None = None

    def to_dict(self) -> dict[str, object]:
        """The stats as the wire carries them, with what the named values leave over as Other."""
        present = self.rows - self.missing
        return {
            **asdict(self),
            "common_other": present - sum(one.count for one in self.common) if self.common else 0,
        }


@dataclass(frozen=True)
class Spread:
    """What a ranged column's pass bins by, found ahead of it (``spread``).

    ``ends`` are the two ends that its histogram is binned between. For a
    number, they are its lowest and highest value between its fences
    (``_ends``), as floats. For a date or a datetime, they are its min and max
    stored integer, exact: a float of a date far out can be past the last day
    that polars prints. With no values, ``ends`` is ``None``.

    ``q25`` and ``q75`` are a number's first and third quartiles, which its
    fences are of. A date has none.
    """

    ends: tuple[float, float] | None
    q25: float | None = None
    q75: float | None = None


def spread(frame: pl.LazyFrame, dtype: pl.DataType) -> Spread | None:
    """The ``Spread`` of ``frame``'s one column ``value``, of ``dtype``; nothing if not ranged.

    A comparison finds each side's ahead of both passes, to bin the two at
    shared edges (``widened``).
    """
    kind = column_type(dtype)
    return _spread(frame, kind) if kind in RANGED else None


def _spread(frame: pl.LazyFrame, kind: str) -> Spread:
    """The ``Spread`` of ``frame``'s one column ``value``, of the ranged type ``kind``.

    Found ahead of the pass, as its own query: the fences use each quartile many
    times, and polars finds an expression again for each use inside a ``when``,
    which made the pass 8 times slower.
    """
    placed = summed(pl.col(VALUE), kind)
    if kind not in NUMERIC:
        stored = placed.to_physical()
        found = frame.select(stored.min().alias(ENDS[0]), stored.max().alias(ENDS[1])).collect()
        return Spread(_ended(found))
    binned = placed.cast(pl.Float64)
    quartiles = frame.with_columns(
        binned.quantile(part, "linear").alias(name) for name, part in QUARTERS.items()
    )
    low, high = (pl.col(name).first() for name in QUARTERS)
    found = quartiles.select(
        *_ends(binned, low, high, _fences(low, high)), low.alias("q25"), high.alias("q75")
    ).collect()
    return Spread(_ended(found), found["q25"].item(), found["q75"].item())


def _ended(found: pl.DataFrame) -> tuple[float, float] | None:
    """The two ends ``found`` holds, as ``ENDS`` names them; nothing where there are none."""
    floor, ceiling = (found[end].item() for end in ENDS)
    return None if floor is None else (floor, ceiling)


def gathered(rows: pl.LazyFrame, dtype: pl.DataType) -> pl.LazyFrame:
    """``rows``, the one column ``value`` of ``dtype`` that a filter lets through, for the stats.

    The spread and the pass read a ranged column, so its rows are collected
    once and held. Only that one column is held. A text column is read once,
    so it stays lazy. The module's docstring has the numbers.
    """
    return rows.collect().lazy() if column_type(dtype) in RANGED else rows


def shares(one: pl.DataType, other: pl.DataType) -> bool:
    """Whether a comparison bins columns of the two types ``one`` and ``other`` at shared edges.

    Two numbers of any number type, or two dates or datetimes of the same type,
    unit and zone: a value of one is then a place on the other's line.
    """
    kinds = (column_type(one), column_type(other))
    if all(kind in NUMERIC for kind in kinds):
        return True
    return kinds[0] in RANGED and one == other


def widened(own: Spread | None, other: Spread | None) -> Spread | None:
    """``own``, its ends widened to hold ``other``'s: the shared edges of a comparison.

    From the lower of the two floors to the higher of the two ceilings. A side
    with no values keeps its own, so it has no bars; one beside a side with no
    values keeps its own too.
    """
    if own is None or other is None or own.ends is None or other.ends is None:
        return own
    (floor, ceiling), (other_floor, other_ceiling) = own.ends, other.ends
    return replace(own, ends=(min(floor, other_floor), max(ceiling, other_ceiling)))


def column_stats(
    frame: pl.LazyFrame,
    key: str,
    dtype: pl.DataType,
    draw: Drawing,
    binned_by: Spread | None = None,
) -> ColumnStats:
    """The stats of ``frame``'s one column ``value``, of ``dtype``.

    ``draw`` is how the viewer prints a value, which a range's two ends and a
    date's edges are said in; handed in, as the [[filter]]'s is (``filtering.matching``).
    ``binned_by`` is the column's ``spread``, its ends perhaps ``widened`` to a
    comparison's shared edges; found here where it is not handed in.
    """
    kind = column_type(dtype)
    if kind == TEXT:
        return _text(frame, key)
    value = pl.col(VALUE)
    present = value.drop_nulls()
    asked = [pl.len().alias("rows"), value.null_count().alias("missing")]
    if not dtype.is_nested():
        # A nested column says what is missing and nothing of its values.
        distinct = present.n_unique()
        asked += [
            distinct.alias("distinct"),
            ((distinct > 1) & (distinct == present.len())).alias("unique"),
        ]
    if kind in RANGED:
        # Only a float's finite values have a place on the line: an infinity has
        # no bin and NaN is not a place at all. A date is binned on the integer
        # it is stored as; a number as a float, never a decimal's stored integer,
        # which is its value times ten to its scale.
        placed = summed(value, kind)
        if kind == FLOAT:
            asked.append(present.cast(pl.Float64).is_finite().not_().sum().alias("not_finite"))
        binned = (placed.to_physical() if kind in (DATE, DATETIME) else placed).cast(pl.Float64)
        ahead = binned_by or _spread(frame, kind)
        floor, ceiling = (pl.lit(end, pl.Float64) for end in (ahead.ends or (None, None)))
        low, high = (pl.lit(quartile, pl.Float64) for quartile in (ahead.q25, ahead.q75))
        fences = _fences(low, high)
        # A number's value past its own fence is in no bar, also where the
        # shared edges of a comparison reach past that fence.
        held = _held(binned, low, high, fences) if kind in NUMERIC else binned
        asked += [
            placed.min().alias("low"),
            placed.max().alias("high"),
            floor.alias(ENDS[0]),
            ceiling.alias(ENDS[1]),
            held.hist(bins=_breaks(floor, ceiling, dtype), include_breakpoint=True)
            .implode()
            .alias("bins"),
            _top(placed).alias("common"),
        ]
        if kind in NUMERIC:
            asked += [
                finite_or_null(binned.mean()).alias("mean"),
                finite_or_null(binned.median()).alias("median"),
                finite_or_null(binned.std()).alias("std"),
                finite_or_null(low).alias("q25"),
                finite_or_null(high).alias("q75"),
                (binned == 0).sum().alias("zeros"),
                (binned < 0).sum().alias("negatives"),
                *_far(binned, fences),
                number_sum(placed, binned, kind, dtype).alias("sum"),
                number_decimals(placed, kind, dtype).alias("decimals"),
                _as_sum(placed.min(), dtype).alias("min"),
                _as_sum(placed.max(), dtype).alias("max"),
            ]
        else:
            # A date's median and quantiles are dates: the day (or the instant), cut to the type.
            # A quantile is of the stored integer, since polars 1.44 panics on the
            # quantile of a date column with no values.
            physical = pl.Int32 if dtype == pl.Date else pl.Int64
            asked += [
                placed.median().cast(dtype).alias("median"),
                *(
                    binned.quantile(part, "linear").floor().cast(physical).cast(dtype).alias(name)
                    for name, part in QUARTERS.items()
                ),
            ]
    if kind == BOOLEAN:
        asked.append(value.sum().alias("trues"))
    found = frame.select(asked).collect()

    rows, missing = int(found["rows"].item()), int(found["missing"].item())
    nested = dtype.is_nested()
    stats = ColumnStats(
        column=key,
        type=kind,
        rows=rows,
        missing=missing,
        distinct=None if nested else int(found["distinct"].item()),
        unique=None if nested else bool(found["unique"].item()),
    )
    if kind in RANGED:
        ends = ("low", "high") if kind in NUMERIC else ("low", "high", "median", *QUARTERS)
        drawn = found.select(draw(end, dtype).alias(end) for end in ends)
        said = found if kind in NUMERIC else drawn
        return replace(
            stats,
            common=() if stats.unique else _named(found, dtype, draw),
            low=drawn["low"].item(),
            high=drawn["high"].item(),
            histogram=_histogram(found, dtype, draw, ahead.ends),
            median=said["median"].item(),
            q25=said["q25"].item(),
            q75=said["q75"].item(),
            not_finite=int(found["not_finite"].item()) if kind == FLOAT else None,
            **({name: found[name].item() for name in NUMBER_ONLY} if kind in NUMERIC else {}),
        )
    if kind == BOOLEAN:
        trues = int(found["trues"].item() or 0)
        return replace(stats, trues=trues, falses=rows - missing - trues)
    return stats


def summed(value: pl.Expr, kind: str) -> pl.Expr:
    """The values of ``value``, of the type ``kind``, that a mean and a sum are of.

    Those present, and of a float only the finite ones: an infinity and NaN
    have no place on the line (the module's docstring has why).
    """
    present = value.drop_nulls()
    return present.filter(present.cast(pl.Float64).is_finite()) if kind == FLOAT else present


def finite_or_null(stat: pl.Expr) -> pl.Expr:
    """``stat``, a float worked out of finite values, or ``null`` where it overflowed.

    The module's docstring has why.
    """
    return pl.when(stat.is_finite()).then(stat)


def number_sum(placed: pl.Expr, binned: pl.Expr, kind: str, dtype: pl.DataType) -> pl.Expr:
    """A number column's sum: a float's as a float, a whole number's exact as text or ``null``.

    ``placed`` is the values summed, ``binned`` the same as floats, and ``kind``
    the column's type. With no values, or where a float's overflows, the sum is
    ``null``, as the mean is. The module's docstring has why a whole number's sum
    is text and when it is ``null``.
    """
    said = [binned.len() > 0]
    if kind == FLOAT:
        total = binned.sum()
        said.append(total.is_finite())
    else:
        total = placed.cast(pl.Int128, strict=False).sum().cast(pl.String)
    if dtype in (pl.Int128, pl.UInt128):
        # shortcut: a 128-bit sum within a factor of two of Int128's limit is not
        # said, though it can be exact; upgrade when polars has a checked sum.
        # A value past Int128 is null after the cast, but then the bound is past 2 ** 126 too.
        said.append(binned.abs().max() * binned.len() < 2.0**126)
    return pl.when(*said).then(total)


def _as_sum(value: pl.Expr, dtype: pl.DataType) -> pl.Expr:
    """``value``, a min or a max, in the form the sum has: a float as a float, else as its digits.

    A Decimal's digits are at its scale (``1.50``), as polars writes one.
    """
    return value.cast(pl.Float64) if dtype.is_float() else value.cast(pl.String)


def number_decimals(placed: pl.Expr, kind: str, dtype: pl.DataType) -> pl.Expr:
    """A number column's decimals, of ``placed``, the values its mean is of.

    The module's docstring says what they are. A float is rounded as the type it
    is, since a 32-bit 0.1 cast to 64 bits is 0.10000000149011612. No check is
    made for ``MOST_DECIMALS``: it is the answer where every other check fails.

    The six checks are cheap, and each column has all six: on 10M floats read
    from a parquet (2026-11-09, 10 cores) a stats pass took 113ms with them,
    against 88ms without, for float noise and for prices alike.
    """
    if kind == INTEGER:
        return pl.lit(0)
    if isinstance(dtype, pl.Decimal):
        return pl.lit(min(dtype.scale, MOST_DECIMALS))
    fits = (
        pl.when((placed.round(d) == placed).all()).then(pl.lit(d)) for d in range(MOST_DECIMALS)
    )
    return pl.coalesce(*fits, pl.lit(MOST_DECIMALS))


def _text(frame: pl.LazyFrame, key: str) -> ColumnStats:
    """A text column's stats, said of one count of its values (the module's docstring has why)."""
    counted = (
        frame.select(pl.col(VALUE).cast(pl.String))
        .group_by(VALUE, maintain_order=False)
        .agg(pl.len().cast(pl.Int64).alias(_COUNT))
        .collect()
    )
    count, value = pl.col(_COUNT), pl.col(VALUE)
    present = counted.filter(value.is_not_null())
    said = counted.select(
        count.sum().alias("rows"),
        count.filter(value.is_null()).sum().alias("missing"),
        value.count().alias("distinct"),
        ((value.count() > 1) & (count.filter(value.is_not_null()) == 1).all()).alias("unique"),
    )
    lengths = present.select(
        value.str.len_chars().min().alias("shortest"),
        value.str.len_chars().max().alias("longest"),
        value.min().alias("low"),
        value.max().alias("high"),
        *_reads(value, count),
    )
    unique = bool(said["unique"].item())
    return ColumnStats(
        column=key,
        type=TEXT,
        rows=int(said["rows"].item()),
        missing=int(said["missing"].item()),
        distinct=int(said["distinct"].item()),
        common=() if unique else _most_common(present, COMMON),
        unique=unique,
        shortest=lengths["shortest"].item(),
        longest=lengths["longest"].item(),
        low=lengths["low"].item(),
        high=lengths["high"].item(),
        reads_number=int(lengths["reads_number"].item()),
        reads_comma_number=int(lengths["reads_comma_number"].item()),
        reads_date=int(lengths["reads_date"].item()),
        reads_datetime=int(lengths["reads_datetime"].item()),
    )


def _fences(low: pl.Expr, high: pl.Expr) -> dict[str, pl.Expr]:
    """A number's two fences, by their names on the wire, of its quartiles ``low`` and ``high``.

    Each fence is rounded outward to two figures of 3 x IQR (``_short``), so it
    is written short and a value past it is still that far; with no spread the
    fences are the quartiles. With no values, or where a fence is past what a
    float holds, the fences are ``null``.
    """
    spread = FAR * (high - low)
    figure = _figure(spread)
    fences = {
        "far_low": pl.when(spread > 0).then(_short(low - spread, figure, "floor")).otherwise(low),
        "far_high": pl.when(spread > 0).then(_short(high + spread, figure, "ceil")).otherwise(high),
    }
    return {name: finite_or_null(fence) for name, fence in fences.items()}


def _ends(
    binned: pl.Expr, low: pl.Expr, high: pl.Expr, fences: dict[str, pl.Expr]
) -> list[pl.Expr]:
    """The two ends a number's histogram is binned between, as ``ENDS`` names them.

    The lowest and the highest of the values ``binned`` that are not past a
    fence (``_fences``). ``low`` and ``high`` are its first and third quartiles.
    With no spread (the quartiles are equal) or with ``null`` fences, the min
    and the max: the module's docstring has why.
    """
    held = _held(binned, low, high, fences)
    return [held.min().alias(ENDS[0]), held.max().alias(ENDS[1])]


def _held(binned: pl.Expr, low: pl.Expr, high: pl.Expr, fences: dict[str, pl.Expr]) -> pl.Expr:
    """The values of ``binned`` a number's histogram holds: those not past a fence.

    ``low`` and ``high`` are its first and third quartiles. With no spread (the
    quartiles are equal) or with ``null`` fences, every value: the module's
    docstring has why.
    """
    inside = binned.is_between(fences["far_low"], fences["far_high"]).fill_null(True)
    return binned.filter(inside | (high == low))


def _far(binned: pl.Expr, fences: dict[str, pl.Expr]) -> list[pl.Expr]:
    """The ``fences`` of ``binned``, a number's values as floats, and how many are past each.

    A value on a fence is not past it. With ``null`` fences nothing is counted.
    """
    return [
        *(fence.alias(name) for name, fence in fences.items()),
        (binned < fences["far_low"]).sum().alias("far_below"),
        (binned > fences["far_high"]).sum().alias("far_above"),
    ]


def _figure(width: pl.Expr) -> pl.Expr:
    """The power of ten of the second figure of ``width``, a positive float: -1 for 3.7."""
    return width.log10().floor() - 1


def _short(value: pl.Expr, figure: pl.Expr, how: str) -> pl.Expr:
    """``value`` to a whole number of ``10 ** figure``, by ``how``: round, floor or ceil.

    A whole number divided by a power of ten is the float nearest that decimal,
    which is written short: ``55.75``, never ``55.75000000000001``. Polars
    divides a column by one value as a product with its inverse, which can be
    off in the last bit (``2.53`` comes out ``2.5300000000000002``), so the
    power of ten is made a column as long as ``value``.
    """
    power = pl.lit(10.0).pow(figure.abs()).alias("scale")
    scale = pl.struct(value.alias("value"), power).struct.field("scale")
    finer = getattr(value * scale, how)() / scale
    coarser = getattr(value / scale, how)() * scale
    return pl.when(figure < 0).then(finer).otherwise(coarser)


DAY_PARTS = (86_400, 3_600, 60, 1)
"""A day, an hour, a minute and a second, in seconds: what a datetime's edges are whole in."""

PER_SECOND = {"ms": 10**3, "us": 10**6, "ns": 10**9}
"""A datetime's stored integer per second, by its unit."""


def _breaks(floor: pl.Expr, ceiling: pl.Expr, dtype: pl.DataType) -> pl.Expr:
    """The edges of a histogram's bars, in order: ``floor``, nineteen between, ``ceiling``.

    ``floor`` and ``ceiling`` are the two ends the values are binned between, as
    floats: a date's min and max, and a number's ends between its fences (``_ends``).

    The nineteen are twenty equal steps, each rounded to what the [[column details]]
    can write short and their link can say exactly: a number to two figures of a
    step (``_short``), a date to a whole day, and a datetime to the largest of a
    day, an hour, a minute and a second that a step holds. The bars are counted at
    these edges, so a bar's link lets through its count. Where two edges round
    onto one, as the days of a range shorter than twenty days do, the bar between
    goes. A column of one value is binned from it to infinity, so its first bar
    holds every value (``_histogram`` makes it one bar).

    shortcut: the values are binned as floats, so a nanosecond datetime or a whole
    number past 2 ** 53 within a float's step of an edge can be counted in the
    bar next to its link's; upgrade if a user counts the rows of such a bar.
    """
    step = (ceiling - floor) / BINS
    step = pl.when(step.is_finite() & (step > 0)).then(step).otherwise(1.0)
    # The nineteen edges are one column of nineteen rows, so each expression over
    # the values is in the plan once: an edge by edge list was 30 times slower.
    raw = floor + pl.int_range(1, BINS).cast(pl.Float64) * step
    if isinstance(dtype, pl.Datetime):
        per = PER_SECOND[dtype.time_unit]
        whole = pl.lit(1.0)
        for part in reversed(DAY_PARTS):
            whole = pl.when(step >= part * per).then(float(part * per)).otherwise(whole)
        between = (raw / whole).round() * whole
    elif dtype == pl.Date:
        between = raw.round()
    else:
        between = _short(raw, _figure(step), "round")
    last = pl.when(ceiling > floor).then(ceiling).otherwise(float("inf"))
    # An edge a float cannot round (a step far under the values' own precision) stays as it was.
    held = pl.when(between.is_finite()).then(between).otherwise(raw).clip(floor, last)
    return floor.append(held).append(last).drop_nulls().unique().sort()


def _reads(value: pl.Expr, count: pl.Expr) -> list[pl.Expr]:
    """How many rows of a text column's distinct ``value``s, each held ``count`` times, read as
    a number with a decimal point, a number with a decimal comma, a date and a datetime.

    A comma's number is the point's rule over the value with its comma made a
    point, so a value that holds a point is not one.
    """
    pointed = value.str.replace(",", ".", literal=True)
    comma = reading(FLOAT, pointed).is_not_null() & value.str.contains(".", literal=True).not_()
    return [
        *(
            count.filter(reading(kind, value).is_not_null()).sum().alias(name)
            for name, kind in READS.items()
        ),
        count.filter(comma).sum().alias("reads_comma_number"),
    ]


def _most_common(counted: pl.DataFrame, many: int) -> tuple[Counted, ...]:
    """The ``many`` values ``counted`` counts most of, most first and ties in the values' order.

    ``top_k`` rather than a sort and a head: on 10M different values it took
    0.69s against 2.10s, and it hands back no more than it was asked for.
    """
    top = counted.top_k(many, by=[_COUNT, VALUE], reverse=[False, True]).sort(
        [_COUNT, VALUE], descending=[True, False]
    )
    return tuple(
        Counted(**one) for one in top.select(pl.struct(VALUE, _COUNT)).to_series().to_list()
    )


def _top(placed: pl.Expr) -> pl.Expr:
    """The ``COMMON`` values ``placed`` holds most, with their counts, as one list in no order.

    A ``value_counts`` and a ``top_k_by``, in the one pass: ``_named`` puts the
    few it gives in order.
    """
    counted = placed.value_counts(name=_COUNT)
    by = [counted.struct.field(_COUNT), counted.struct.field(VALUE)]
    return counted.top_k_by(by, COMMON, reverse=[False, True]).implode()


def _named(found: pl.DataFrame, dtype: pl.DataType, draw: Drawing) -> tuple[Counted, ...]:
    """The values ``_top`` found, most common first, ties in the order of the values.

    Ordered at the column's own type, so ``9`` comes before ``10``, then drawn
    as the grid draws them.
    """
    top = (
        found.select(pl.col("common").explode(empty_as_null=False))
        .unnest("common")
        .drop_nulls(_COUNT)
        .sort([_COUNT, VALUE], descending=[True, False])
    )
    drawn = top.select(draw(VALUE, dtype).alias(VALUE), pl.col(_COUNT).cast(pl.Int64))
    return tuple(
        Counted(**one) for one in drawn.select(pl.struct(VALUE, _COUNT)).to_series().to_list()
    )


def _histogram(
    found: pl.DataFrame, dtype: pl.DataType, draw: Drawing, ends: tuple[float, float] | None
) -> Histogram | None:
    """The bins the pass counted, with edges at the column's own type; nothing with nothing to bin.

    The bins at ``_breaks``' edges, the first edge the low end binned and the
    rest the bins' own breakpoints. A column of one value is one bar from it to
    itself, holding every value. A range past what a float holds has no bars.
    ``ends`` are the two ends binned between, as ``Spread`` holds them.
    """
    floor, ceiling = (found[end] for end in ENDS)
    if floor.is_null().all():
        return None
    bins = found["bins"].explode(empty_as_null=False).struct.unnest()
    if (floor == ceiling).all():
        return Histogram(
            counts=(int(bins[_COUNT].sum()),),
            edges=_edges(pl.concat([floor, ceiling]), ends, dtype, draw),
        )
    if not (ceiling - floor).is_finite().all():
        return None
    return Histogram(
        counts=tuple(int(count) for count in bins[_COUNT].to_list()),
        edges=_edges(pl.concat([floor, bins["breakpoint"]]), ends, dtype, draw),
    )


def _edges(
    edges: pl.Series, ends: tuple[float, float] | None, dtype: pl.DataType, draw: Drawing
) -> tuple[float | str, ...]:
    """A histogram's edges as the wire carries them: numbers, or dates as polars prints them.

    A date's edge is a float of the integer it is stored as, rounded back onto one
    and kept between ``ends``, the two stored integers binned between
    (``Spread``), each a value of this column or, at a comparison's shared
    edges, of the other side's of the same type. A float is
    not exact that far out, and an edge past the last value can be past
    what the integer holds, ``2**63`` for the last nanosecond a timestamp has, or
    past the last day polars prints, where it panics (ticket 22).
    """
    if dtype.is_temporal():
        physical = pl.Int32 if dtype == pl.Date else pl.Int64
        low, high = ends or (None, None)
        held = edges.round().cast(pl.Int128).clip(low, high)
        dated = held.cast(physical).cast(dtype).to_frame(VALUE)
        return tuple(dated.select(draw(VALUE, dtype))[VALUE].to_list())
    return tuple(float(edge) for edge in edges.to_list())
