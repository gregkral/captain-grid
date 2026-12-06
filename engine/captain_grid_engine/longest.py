"""The longest values in each column, which is what a [[column width]] opens fitted to.

A column opens at the width of its widest value (ADR-0029), and the width is
taken over every row of both files rather than over the [[window]] on screen: a
width fitted to a screenful would change under the user as they scroll. Only the
engine holds every row, and only the view knows the font, so the work is split.
The engine finds the handful of values with the most characters, and the view
measures them in pixels.

**A handful, not one.** A proportional font does not rank values the way a
character count does: ``WWW`` is wider than ``iiiii``. So ``LONGEST`` values go
back and the widest of them in pixels wins. They are *distinct* values, because
a status column holding ``backordered`` in a quarter of its rows would otherwise
spend every slot on the same word.

**Each is cut at ``CUT`` characters**, because no column can show more than that
and the view's ceiling would clip it anyway, so a 10,000-character note costs a
few hundred bytes to send. The whole answer is at most columns x ``LONGEST`` x
``CUT`` characters a side, whatever the file's height.

**One expression per column, one select per ``_BATCH`` columns** (ADR-0015). No
Python reads a value; what comes back is one row of short lists for each batch, and the
loop grows with the columns, not the rows. A select holds every distinct value
of each column in it at once, so the peak follows the batch and not the file's
width. Measured (2026-10-20, dev machine: Apple M5, 16 GB, macOS, polars
1.44.2), the parquet already converted, each row a process of its own, peak RSS
in GB of 2**30. *csv big* is ``tmp/csv big.csv``, 563 MB of 54 text columns.
*budget* is ``make budget``'s viewer csv, 900,000 x 54 text columns with a
different value in every cell, which is the worst case:

==============================  ===============  ===============
columns a select                csv big          budget
==============================  ===============  ===============
1                               0.81s  0.20 GB   2.23s  0.35 GB
**2**                           0.50s  0.27 GB   1.39s  0.58 GB
3                               0.46s  0.35 GB   1.25s  0.70 GB
4                               0.40s  0.41 GB   1.14s  0.81 GB
8                               0.36s  0.55 GB   1.15s  1.22 GB
all 54 (one select, as before)  0.36s  2.43 GB   1.11s  3.83 GB
all 54, streaming engine        1.55s  2.45 GB   4.09s  2.86 GB
==============================  ===============  ===============

2 is the largest batch that keeps the budget's open under the viewer's 0.75 GB
ceiling with room for noise: 3 is at 0.70 GB, 4 is over. It costs 0.14s on csv
big and 0.28s on the budget against the one select. The streaming engine does
not help. Earlier, as first written (2026-09-16): ``unique`` without
``maintain_order`` was slower; and ``top_k_by`` over the column before the
distinct values are taken was the cheaper form and the wrong answer — a text
column of four repeated words came back with one value where it has five to
give. So the distinct values are asked for first, by name.

**It is not folded into the conversion, because that bought nothing.** The
conversion is where the file is scanned anyway, and polars will collect a sink
and a select together. Measured on the same frame written as a csv: converting
and finding the longest values in one ``collect_all`` took 0.127s, against
0.120s for converting and then scanning the parquet it wrote. Parquet is read a
column at a time and in parallel, so the second scan is nearly free, and it
keeps the conversion knowing nothing about widths. The answer is still paid once
per file rather than once per comparison: ``Table.longest`` keeps it beside the
[[normalised parquet]] (``cache.kept``).
"""

from collections.abc import Collection
from typing import NamedTuple

import polars as pl

from captain_grid_engine.said import Code, Said, col

LONGEST = 5
"""How many of a column's longest values are sent, for the view to measure in pixels."""

CUT = 512
"""The most characters of one value that are ever sent.

Past what a column can show. A column is held under its pane's width less a
column of grid (``geometry.ceiling``), and the grid draws text at 13px, where
text averages over six pixels a character: 512 characters is over 3,000 pixels,
which is wider than that ceiling leaves on any common display.
"""


_BATCH = 2
"""How many columns one select finds the longest values of. The table above is why."""


class Contents(NamedTuple):
    """What one column holds, as much as the view needs to open it."""

    values: tuple[str, ...]
    """Its longest distinct values, cut at ``CUT`` characters."""


Longest = tuple[Contents, ...]
"""What a table holds: for each column in file order, its ``Contents``."""


def longest(frame: pl.LazyFrame, numbers: Collection[str]) -> Longest:
    """Each column's ``LONGEST`` longest distinct values.

    A missing value and an empty one are never among them: neither has any
    width to give a column, so a column with nothing else in it answers with
    nothing, and its header is what decides how wide it opens. Ties in length
    are broken however polars breaks them, which is safe because the view
    measures every value it is sent and keeps the widest.

    A column in ``numbers`` is a number column's drawn text, and its values come
    back as the [[grouped number]]s the grid draws (ADR-0106), longest by those.
    """
    names = frame.collect_schema().names()
    if not names:
        return ()
    found: list[Contents] = []
    for at in range(0, len(names), _BATCH):
        batch = frame.select(
            _longest(name, name in numbers) for name in names[at : at + _BATCH]
        ).collect()
        # One row, of a short list per column: bounded by the columns, not the file.
        found.extend(Contents(tuple(values)) for values in batch.row(0))
    return tuple(found)


def _longest(name: str, number: bool) -> pl.Expr:
    """One column's longest distinct values, as a list of at most ``LONGEST``."""
    # shortcut: imported here, not at the top, because ``drawing`` reads ``reader``,
    # which reads this module; move it to the top when ``grouped`` moves out of
    # ``drawing`` or ``drawing`` stops reading ``reader``.
    from captain_grid_engine.drawing import PLAIN, grouped

    distinct = col(name).unique(maintain_order=True)
    # ``len_chars`` of a null is null, and a filter drops a null, so this one
    # comparison throws away the missing values and the empty ones together.
    shown = distinct.filter(distinct.str.len_chars() > 0)
    length = shown.str.len_chars()
    if not number:
        return shown.top_k_by(length, LONGEST).str.slice(0, CUT).implode()
    # Ranked by the grouped text's length, worked out, and only the ``LONGEST``
    # chosen are grouped. The count of commas says again the rule
    # ``drawing.grouped`` groups by (only ``PLAIN`` text, a comma each three
    # digits of the whole part): a change to that rule changes this count too.
    # Measured (2026-11-11, dev machine, polars 1.44.2) on 900,000 distinct
    # integers: 0.03s to rank by the text, 0.12s by this, and 0.34s to group
    # every value first and rank by that.
    point = pl.coalesce(shown.str.find(".", literal=True), length).cast(pl.Int64)
    whole = point - shown.str.starts_with("-").cast(pl.Int64)
    commas = pl.when(shown.str.contains(PLAIN)).then((whole - 1) // 3).otherwise(0)
    chosen = shown.top_k_by(length + commas, LONGEST).implode()
    # In ``list.eval``: grouped over ``chosen`` itself, polars 1.44's common
    # subexpressions broadcast the five values to the column's length and fail.
    each = grouped(Said(pl.element(), Code("pl.element()"))).expr
    return chosen.list.eval(each.str.slice(0, CUT))
