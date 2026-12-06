"""The [[selection figures]] of a [[grid selection]]: its Count, Sum and Average.

The grid holds a [[window]] of the rows, so a selection's figures are the
engine's to count, as its copy is (ADR-0107). They are counted over the rows a
copy of the same selection takes (``copying.chosen``), so the figures and the
copy are of the same cells.

**Count is the cells that are not empty**: a missing cell and an empty text are
left out, as a copy writes both as an empty cell. **Sum and Average are of the
number cells only**: the cells of an integer, float or Decimal [[column type]].
A text, date, time or boolean cell is counted and not added, and so is a text
column that holds numbers: the rule follows the type the header shows.

**The rules of the sum and the mean are the [[column stats]]' own**, and this
module uses that module's expressions for them, so the two cannot drift:

- the values added are those present, and of a float only the finite ones, so
  NaN and an infinity are counted but are not in the sum or the mean;
- over several columns, the values are put in one run. The sum is a float if
  any column is a float, and exact if all are whole numbers: a whole-number sum
  travels as text, and is ``null`` where it cannot be made exact;
- a float sum or a mean that overflows is ``null``, since JSON has no ``inf``;
- the decimals are the most among the number columns, each column's found as
  its column stats find them (ADR-0103).

No Python reads a cell (ADR-0015): the figures are one ``select`` over the rows
chosen, and only that one row of answers is read. ``counted`` finds those rows:
from a [[held slice]] where they are few, and with a scan of the file where not.
"""

from collections.abc import Mapping
from dataclasses import asdict, dataclass, replace
from functools import reduce

import polars as pl

from captain_grid_engine.column_stats import (
    finite_or_null,
    number_decimals,
    number_sum,
    summed,
)
from captain_grid_engine.column_types import FLOAT, INTEGER, NUMERIC, TEXT, column_type
from captain_grid_engine.filtering import kept
from captain_grid_engine.reader import HELD_ROWS, Table, decoding


@dataclass(frozen=True)
class Figures:
    """The selection figures of one side's cells: counts, a sum and a mean, never a cell's value."""

    count: int
    """The cells that are not empty."""
    numbers: int
    """The number cells the sum and the mean are of: a float's finite ones."""
    sum: str | float | None
    """The sum of the number cells, in the form the column stats' sum has; ``null`` for none.

    Text, every digit kept, where every column is a whole number, or ``null``
    where it cannot be made exact; a float where any column is a float, or
    ``null`` where it overflows.
    """
    mean: float | None
    """The mean of the number cells; ``null`` for none, or where it overflows."""
    decimals: int
    """The decimals the sum and the mean are written at: the most among the number columns."""

    def to_dict(self) -> dict[str, object]:
        """The figures as the wire carries them."""
        return asdict(self)


NONE = Figures(count=0, numbers=0, sum=None, mean=None, decimals=0)
"""The figures of no cells."""


HELD_FIGURES = 256
"""The most [[block]]s a selection's rows may fall in for ``counted`` to read them as a held slice.

Where the held slice stops being cheaper than the scan, as measured on two
files (``counted`` has the numbers). It is the same number as ``HELD_BLOCKS``,
the table's cap on the blocks it keeps, but not for that reason: a count keeps
no block. It also bounds what a count holds in memory at once to what the
blocks a table keeps may hold, 131,072 rows.
"""


def counted(table: Table, rows: pl.Series, columns: Mapping[str, int]) -> Figures:
    """The figures of ``table``'s ``rows``, by ``columns``: each key and the column's position.

    **A block of some rows is read from its own rows**, as a [[held slice]]: the
    [[block]]s they fall in, which the window most often holds already. Rows
    that fall in more than ``HELD_FIGURES`` blocks, as a whole column of a
    large file does, are counted with a scan of every row, which streams and
    does not put the file in memory. Both routes give one chunk, in row order,
    to ``figures``, so the answers are the same, a float Sum too, to the last
    bit (on polars' streaming engine, a float Sum that does not add exactly
    changes from run to run; ADR-0107).

    **A count keeps no block** (``Table.hold`` with ``keep=False``). It uses
    the blocks the table holds, and reads the others, but it does not keep
    them, and it does not make the held ones recent. Kept, a count of 256
    blocks pushed out every block the window held, and the next window read
    them again: under the differences [[lens]], up to 200 blocks, about 90 ms
    (``Table._collect``).

    **Measured** (2026-11-12, dev machine, polars 1.44.2), with no block held
    before, each of the two routes over every column:

    * ``midb 21 million.csv`` (21,702,944 x 6): the scan took 220-800 ms for
      any selection. A held slice took 1-3 ms for 14 rows, 21-25 ms for
      131,072 rows in a run (256 blocks), and 19-27 ms for 256 rows each in a
      block of its own. At 1,024 blocks it took 100-113 ms, still less.
    * ``biga.csv`` (904,288 x 54): the scan took 64-280 ms. A held slice took
      4-7 ms for 14 rows, 70-75 ms for a run of 131,072 rows against the scan's
      81-106 ms, and 45-49 ms for 256 blocks against 80-116 ms. At 1,024 blocks
      it took 191-215 ms, against the scan's 64-159 ms: past the bound, the
      held slice stops being cheaper.

    **Kept or not** (2026-11-12, same machine), a window of 200 rows at the
    end of the file, then a count of a run of 256 blocks, then the window
    again, five times each:

    * ``biga.csv``: kept, the count took 62-66 ms, and the window after it
      read its 608 rows again in 2.3-2.6 ms. Not kept, the count took
      72-75 ms, and the window read nothing, in 1.5-2.0 ms.
    * ``midb 21 million.csv``: kept, 37-47 ms, and the window read its 288
      rows again in 0.9-1.5 ms. Not kept, 38-43 ms, and 0.6-0.7 ms.
    """
    dtypes = table.schema.dtypes()
    typed = {key: dtypes[at] for key, at in columns.items()}
    asked = [pl.nth(at).alias(key) for key, at in columns.items()]
    with decoding(table.source):
        if rows.len() <= HELD_FIGURES * HELD_ROWS and _blocks(rows) <= HELD_FIGURES:
            held = table.hold(rows, keep=False)
            frame = held.frame.select(asked)[held.positions.cast(pl.get_index_type())]
            return figures(frame.lazy(), typed)
        return figures(kept(table.frame.select(asked), rows), typed)


def _blocks(rows: pl.Series) -> int:
    """How many [[block]]s ``rows`` fall in."""
    return (rows // HELD_ROWS).n_unique()


def figures(frame: pl.LazyFrame, dtypes: Mapping[str, pl.DataType]) -> Figures:
    """The figures of every cell of ``frame``: the rows chosen, by the columns ``dtypes`` names.

    Each column is named by its key in ``frame`` and in ``dtypes``, at its
    [[column type]].
    """
    if not dtypes:
        return NONE
    counted = pl.sum_horizontal(_filled(key, dtype).sum() for key, dtype in dtypes.items())
    asked = [counted.alias("count")]
    numbers = {key: dtype for key, dtype in dtypes.items() if column_type(dtype) in NUMERIC}
    if numbers:
        asked += _added(numbers)
    found = frame.select(asked).collect().row(0, named=True)
    if not numbers:
        return replace(NONE, count=int(found["count"]))
    return Figures(
        count=int(found["count"]),
        numbers=int(found["numbers"]),
        sum=found["sum"],
        mean=found["mean"],
        decimals=int(found["decimals"]),
    )


def _filled(key: str, dtype: pl.DataType) -> pl.Expr:
    """Whether each cell of the column ``key`` is not empty: not missing, and not an empty text."""
    value = pl.col(key)
    if column_type(dtype) == TEXT:
        return value.cast(pl.String).str.len_bytes() > 0
    return value.is_not_null()


def _added(numbers: Mapping[str, pl.DataType]) -> list[pl.Expr]:
    """The number columns' count, sum, mean and decimals, as the column stats work out one's.

    The values each column adds are put in one run, as floats where any column
    is a float and as Int128 where all are whole numbers, so the column stats'
    sum and mean are asked of the run as of one column. A whole-number run is
    held to the 128-bit check where any column is 128 bits wide.
    """
    kinds = {key: column_type(dtype) for key, dtype in numbers.items()}
    placed = {key: summed(pl.col(key), kinds[key]) for key in numbers}
    binned = reduce(pl.Expr.append, (values.cast(pl.Float64) for values in placed.values()))
    run: pl.Expr = binned
    kind, dtype = FLOAT, pl.Float64()
    if FLOAT not in kinds.values():
        wide = any(held in (pl.Int128, pl.UInt128) for held in numbers.values())
        kind, dtype = INTEGER, pl.Int128() if wide else pl.Int64()
        run = reduce(
            pl.Expr.append,
            (values.cast(pl.Int128, strict=False) for values in placed.values()),
        )
    return [
        binned.len().alias("numbers"),
        number_sum(run, binned, kind, dtype).alias("sum"),
        finite_or_null(binned.mean()).alias("mean"),
        pl.max_horizontal(
            number_decimals(placed[key], kinds[key], held) for key, held in numbers.items()
        ).alias("decimals"),
    ]
