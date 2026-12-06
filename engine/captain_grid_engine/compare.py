"""The comparison: which row pairs with which, and what differs between them.

Pure over two tables. It never opens a file and never asks a reader for one —
a table arrives knowing where its rows are and this decides what they mean —
which is what lets the ninety-six recorded corpus snapshots, which are JSON and
touch no reader at all, run against it directly (ADR-0003).

Keyed only. Rows join on ``(key, occurrence)``, so a key that repeats pairs by
order of occurrence and the answer does not depend on either file's row order.
The left file's own order is then the spine of the display (ADR-0007) and rows
that exist only on the right gather at the end, because the left file gave them
no position and anchoring one would invent it (ADR-0019).

Everything between the two files and the answer is lazy (ADR-0020). Neither
file is read on the way in — a table is a scan of the [[normalised parquet]]
standing for it — so each plan polars optimises reaches all the way back to the
files, and re-comparing under a new profile re-collects without converting
either one again. It is collected in pieces, not once: the pairs, then each
batch of verdicts. ``_verdicts`` says why: it keeps the peak low.

Unkeyed, rows align by content and position instead: ``sequence.py`` holds the
anchors, the conflict sites and the edit blocks, and hands back the same two
columns a key join produces, so everything below this — the verdicts, the
statuses, the window — cannot tell which way the rows were paired.
"""

import polars as pl

from captain_grid_engine import sequence, values
from captain_grid_engine.columns import LEFT, RIGHT, AlignedColumn, align_columns, settle_roles
from captain_grid_engine.profile import Profile
from captain_grid_engine.reader import Table
from captain_grid_engine.result import (
    ADDED,
    CHANGED,
    CHANGED_COLUMNS,
    LEFT_INDEX,
    MINOR_COLUMNS,
    REMOVED,
    RIGHT_INDEX,
    STATUS,
    UNCHANGED,
    Comparison,
    row_index,
)


def compare(left: Table, right: Table, profile: Profile) -> Comparison:
    """Align two tables under ``profile`` and say what differs.

    Which alignment runs is the profile's business and nothing else's: a key
    column both files have joins on it, and anything else aligns by sequence.
    A profile naming a key only one file has is not an error — the key cannot
    join, so the pair is unkeyed, exactly as it would be with no key named.

    The profile is settled against the layout before any of that, because a
    profile remembered for this pair of paths may name a column this layout no
    longer has (``settle_roles``). What comes back on the comparison is the
    settled one, so nothing downstream draws a role the alignment did not use,
    beside the roles that could not be placed, for whoever remembers the profile
    to write back rather than lose.
    """
    columns = align_columns(
        left.columns, right.columns, profile, (left.unreadable, right.unreadable)
    )
    settled = settle_roles(profile, columns)
    profile = settled.profile
    keys = [c for c in columns if c.key in profile.key_columns]
    sides = _Sides(left, right)
    note = None
    if keys:
        pairs = _join_on_key(sides, keys, profile).collect()
    else:
        alignment = sequence.align(sides.staged, sides.cell, columns, profile)
        note = alignment.note
        pairs = alignment.rows
    marked, significant, unimportant = _verdicts(sides, pairs, columns, profile)
    verdicts = _with_column_lists(marked.lazy(), significant, unimportant)
    if keys and profile.order_spine == "key":
        verdicts = _sort_by_key(verdicts, sides, keys)
    return Comparison(
        left=left,
        right=right,
        columns=columns,
        rows=verdicts.select(
            pl.col(LEFT_INDEX).cast(pl.Int64),
            pl.col(RIGHT_INDEX).cast(pl.Int64),
            _status(),
            pl.col(CHANGED_COLUMNS),
            pl.col(MINOR_COLUMNS),
        ).collect(),
        profile=profile,
        adrift=settled.adrift,
        note=note,
    )


class _Sides:
    """Both frames under positional column names, so duplicate headers stay apart.

    A file may name two columns the same thing (``duplicate-column-names``) and a
    frame may not, so nothing in the comparison addresses a column by its header:
    a column is its position on its side, from here down.

    Nothing here reads a row. A table's width comes from its schema, which a
    parquet states in its footer, so renaming every column by position costs no
    more than asking the file what it holds.
    """

    def __init__(self, left: Table, right: Table) -> None:
        self.left = self._positional(left, LEFT, LEFT_INDEX)
        self.right = self._positional(right, RIGHT, RIGHT_INDEX)

    @staticmethod
    def _positional(table: Table, side: str, index: str) -> pl.LazyFrame:
        """One side's frame under ``l0``/``r0`` names — the side's letter, then the position."""
        renamed = table.frame.select(pl.nth(at).alias(f"{side}{at}") for at in range(table.width))
        return renamed.with_row_index(index)

    def cell(self, column: AlignedColumn, side: str) -> values.Value:
        """One column of one side, read once (ADR-0015) for every later expression.

        Over the columns :meth:`read` leaves behind, so every field is a leaf:
        the expression tree a verdict or a key token builds on this is a few
        kilobytes rather than the megabyte an inlined bundle costs.
        """
        return self._reading(column, side).value

    def read(
        self, frame: pl.LazyFrame, columns: list[AlignedColumn], sides: tuple[str, ...]
    ) -> pl.LazyFrame:
        """``frame``, with every paired column of the named sides read beside it.

        One ``with_columns`` per stage over all of them at once, so the frame
        grows by a handful of nodes per column instead of by a subtree. A field
        nothing downstream names never runs: the stages are lazy, and projection
        pushdown drops the column along with the expression that would fill it.
        """
        return values.stage(frame, self.readings(columns, sides))

    def readings(self, columns: list[AlignedColumn], sides: tuple[str, ...]) -> list[values.Staged]:
        """One :class:`values.Staged` per compared column of each named side."""
        return [
            self._reading(column, side) for column in columns if column.compared for side in sides
        ]

    def staged(self, columns: list[AlignedColumn], side: str) -> pl.LazyFrame:
        """One side's frame, read: what [[row alignment]] is handed as its ``CellReader``."""
        return self.read(self.frame(side), columns, (side,))

    def frame(self, side: str) -> pl.LazyFrame:
        """One side's positional frame, for the passes that take a side rather than both."""
        return self.left if side == LEFT else self.right

    @staticmethod
    def _reading(column: AlignedColumn, side: str) -> values.Staged:
        return values.staged(f"{side}{column.position(side)}")


def _join_on_key(sides: _Sides, keys: list[AlignedColumn], profile: Profile) -> pl.LazyFrame:
    """The left file's rows in their own order, then the right file's orphans, as two indices.

    Occurrence is what makes a repeated key deterministic: the second ``A-1001``
    on the left meets the second ``A-1001`` on the right, and a third with no
    partner is an orphan like any other.
    """
    left = _key_frame(sides, keys, LEFT, profile)
    right = _key_frame(sides, keys, RIGHT, profile)
    on = ["key", "occurrence"]

    matched = left.join(right, on=on, how="left", maintain_order="left")
    orphans = right.join(left, on=on, how="anti", maintain_order="none").sort(RIGHT_INDEX)
    return pl.concat(
        [
            matched.select(LEFT_INDEX, RIGHT_INDEX),
            orphans.select(pl.lit(None, pl.UInt32).alias(LEFT_INDEX), RIGHT_INDEX),
        ]
    )


def _gathered(sides: _Sides, pairs: pl.LazyFrame, columns: list[AlignedColumn]) -> pl.LazyFrame:
    """``pairs``, with the cells of ``columns`` on both sides joined beside each row.

    Only those columns: each side's scan is asked for them alone, so the join
    holds a few columns of each file and not its whole width.
    """
    for side in (LEFT, RIGHT):
        index = row_index(side)
        names = [f"{side}{column.position(side)}" for column in columns if column.compared]
        pairs = pairs.join(
            sides.frame(side).select(index, *names), on=index, how="left", maintain_order="left"
        )
    return pairs


def _key_frame(
    sides: _Sides, keys: list[AlignedColumn], side: str, profile: Profile
) -> pl.LazyFrame:
    """One side's rows as ``(index, key, occurrence)``, and nothing else.

    The key columns are read on the way in and everything else is left where it
    is: the join carries two indices and a token, not a file.
    """
    key = pl.concat_str(
        [values.key_token(sides.cell(column, side), profile.rules) for column in keys],
        separator=" | ",
    )
    keyed = sides.staged(keys, side).select(row_index(side), key.alias("key"))
    return keyed.with_columns(pl.int_range(pl.len()).over("key").alias("occurrence"))


_SIGNIFICANT, _MINOR = "significant", "minor"
"""The two tiers a paired column can contribute to, and what its marks are called."""

_BATCH = 4
"""How many columns' verdicts are read and collected at a time.

The staged read leaves six columns behind per column per side (18b), so reading
the whole width before asking it anything holds 12 columns a column live at
once — the memory the single-expression form never spent. Each column only ever
contributes the one or two booleans below, so a batch is staged and ``select``-ed
down to those, and its readings go when the batch does.

What it buys, measured by ``make budget`` on ADR-0010's own 500,000 x 25 pair
(2026-09-14, dev machine), the same build reading the same cached fixture with
this number set both ways: **3.23 GB at 9.5s eight at a time against 4.00 GB at
9.1s over the whole width**, and 4.34 GB before this file batched anything at
all. Four tenths of a second of wall clock for most of a gigabyte of peak, and
the whole width is the one of the two that misses ADR-0010's four gigabytes.

**Arbitrary, and measured to be.** A separate sweep over the same pair: four
landed at 3.09 GB and 9.4s, eight at 3.21 GB and 9.4s, sixteen at 3.02 GB and
10.2s — within eight tenths of a second and two tenths of a gigabyte of each
other. Nothing here is
tuned, and nobody should later read it as though it were: the win is batching at
all, not this number. ``make budget`` is what would say otherwise.

**Four since issue 26**, which laid the batches side by side instead of one on
another (``_verdicts``) and so said otherwise. At eight the new shape held more
than the old: over the budget pair's comparison alone, its parquets already
converted (2026-09-27, dev machine), 2.19 GB against the chain's 2.04 GB at the
same eight. At four it holds 1.99 GB, and whole runs of ``make budget`` read
4.01 and 3.85 GB where the chain at eight read 3.96 and 4.08 GB — the same peak
inside the run-to-run noise, in the same 2.4-2.6s of comparing.
"""


def _verdicts(
    sides: _Sides, pairs: pl.DataFrame, columns: list[AlignedColumn], profile: Profile
) -> tuple[pl.DataFrame, list[tuple[str, pl.Expr]], list[tuple[str, pl.Expr]]]:
    """``pairs`` with every column's verdict beside it, as the two lists a row names.

    Significant: what makes a paired row a changed row. Unimportant: what
    differs but does not, recorded whether or not it is being reported so that
    the count of what is hidden is always available (ADR-0006).

    Each list comes back naming leaf columns rather than holding the verdicts
    themselves, because the verdicts are read ``_BATCH`` columns at a time: a
    batch is staged and reduced to its booleans, so the readings of fifty
    columns are never all live together. Batching cannot change an answer — no
    column's verdict reads another's — and it cannot change an order either,
    since both lists are built in column order below, before any batch runs.

    **The batches sit side by side, not one on another** (issue 26). Each is a
    ``select`` of its own off the pairs, and the pairs and every batch's
    booleans are laid beside each other in order.
    Chained instead — each batch a ``select`` over the frame the batch before it
    left — every batch carried every column the batches after it would read, so
    the plan named the width once per batch: the width squared over eight. That
    cost nothing at fifty columns and 14.7s for a csv of 2,000 columns and ten
    rows (2026-09-27, dev machine, keyed). Side by side, the same csv compares
    in 5.0s, and 0.54s, 1.12s and 2.34s at 250, 500 and 1,000 columns. At 4,000
    it is 12.9s, 2.5 times 2,000's rather than twice: that part is polars'
    optimiser, whose own time over the plan goes 0.96s, 2.13s, 5.04s from 1,000
    columns up, no one pass of it responsible, and neither a narrower frame
    beside the batches nor a concat of concats moved it.

    **Each batch joins its own columns, and is collected before the next one
    is read** (comparison-memory, ticket 03). Measured alone on ``make
    budget``'s wide pair, 900,000 x 54 against a copy of itself (2026-10-20, dev
    machine, polars 1.44.2), the read of both sides at 1.9 to 2.1 GB before it:
    the verdicts peaked at **5.91 GB in 8.1s unkeyed and 6.52 GB in 9.0s
    keyed**, from three causes together. The whole width of both sides was
    joined onto the pairs, a frame of 1.5 GB, and cached; polars ran the lazy
    batches at the same time, although their concat said not to; and
    ``_column_list`` made one text per column per row. Each batch joined
    narrow but left lazy: 6.91 GB. Collected one after another: 4.88 GB. With
    the lists built as positions too: **2.62 GB in 7.1s unkeyed, 2.74 GB in
    9.4s keyed**. The whole width joined and collected once, with the other two
    fixes: 5.49 GB. Without the cache, as it was: 6.27 GB. In ``make budget``,
    with the lists also built only on the rows that differ
    (``_with_column_lists``), the whole comparison went from 6.4 to 8.5 GB to
    2.5 to 2.7 GB, and keyed from 8.2 to 8.8s to 7.4 to 7.9s (ADR-0010).
    """
    significant: list[tuple[str, pl.Expr]] = []
    unimportant: list[tuple[str, pl.Expr]] = []
    batched: list[AlignedColumn] = []
    for column in columns:
        if column.one_sided:
            # A column only one file has differs on every row both files have
            # (ADR-0031): a value on one side, no column on the other. There is
            # no cell opposite it to read, so the verdict is a constant and
            # there is nothing to batch.
            tier = unimportant if column.ignored else significant
            tier.append((column.key, pl.lit(True)))
            continue
        if not column.compared:
            # A column a file could not read has no cell to read on that side,
            # so it changes no row and is counted once (ADR-0042).
            continue
        batched.append(column)
        if not column.ignored:
            significant.append((column.key, pl.col(_mark(_SIGNIFICANT, column))))
        unimportant.append((column.key, pl.col(_mark(_MINOR, column))))
    batches = [
        sides.read(_gathered(sides, pairs.lazy(), batch), batch, (LEFT, RIGHT))
        .select(mark for column in batch for mark in _marks(sides, column, profile))
        .collect()
        for batch in (batched[at : at + _BATCH] for at in range(0, len(batched), _BATCH))
    ]
    return pairs.hstack([mark for batch in batches for mark in batch]), significant, unimportant


def _marks(sides: _Sides, column: AlignedColumn, profile: Profile) -> list[pl.Expr]:
    """The one or two booleans this column contributes, each named for its tier."""
    left, right = sides.cell(column, LEFT), sides.cell(column, RIGHT)
    differs = ~values.same(left, right, profile.epsilon).fill_null(False)
    if column.ignored:
        # A column the user marked unimportant is still compared — a difference
        # in it is real, it is just not significant. Unimportance in a table is
        # per column, rather than per kind of value (ADR-0004).
        return [differs.alias(_mark(_MINOR, column))]
    excused = values.excused(left, right, profile.rules)
    return [
        (differs & ~excused).alias(_mark(_SIGNIFICANT, column)),
        (differs & excused).alias(_mark(_MINOR, column)),
    ]


def _mark(tier: str, column: AlignedColumn) -> str:
    """What one column's verdict in one tier is called on the frame.

    By position and never by header, for the reason :class:`_Sides` renames
    everything: a file may name two columns the same thing, and a frame may not.
    """
    return f"{tier}{column.position(LEFT)}"


_ROW = "row"
"""Each row's place in the frame, while ``_with_column_lists`` builds its lists apart."""


def _with_column_lists(
    frame: pl.LazyFrame,
    significant: list[tuple[str, pl.Expr]],
    unimportant: list[tuple[str, pl.Expr]],
) -> pl.LazyFrame:
    """``frame`` with the two lists of column keys each row names.

    The lists are built only on the paired rows that have a mark, and joined
    back in order. Every other row names no column. Measured on a 900,000 x 54
    frame of marks (2026-10-20, dev machine, polars 1.44.2):

    * 9,720 rows differ: 2.9s over every row, 0.03s over the rows that differ.
    * Every row differs: 3.8s over every row, 2.5s with the filter and the join.
    """
    paired = pl.all_horizontal(pl.col(LEFT_INDEX, RIGHT_INDEX).is_not_null())
    marks = [mark for _, mark in significant + unimportant]
    if not marks:
        return frame.with_columns(
            _column_list(CHANGED_COLUMNS, significant, paired),
            _column_list(MINOR_COLUMNS, unimportant, paired),
        )
    rows = frame.with_row_index(_ROW)
    differ = rows.filter(paired & pl.any_horizontal(marks)).select(
        _ROW,
        _column_list(CHANGED_COLUMNS, significant, paired),
        _column_list(MINOR_COLUMNS, unimportant, paired),
    )
    nothing = pl.lit([], pl.List(pl.String))
    return (
        rows.join(differ, on=_ROW, how="left", maintain_order="left")
        .with_columns(pl.col(CHANGED_COLUMNS, MINOR_COLUMNS).fill_null(nothing))
        .drop(_ROW)
    )


def _column_list(name: str, marks: list[tuple[str, pl.Expr]], paired: pl.Expr) -> pl.Expr:
    """Fold one boolean per column into the list of column keys the row names.

    The list is built of positions and its nulls dropped before a position
    becomes a key. A list of keys held one text per column per row first: over
    every row of a 900,000 x 54 pair, it peaked 1.9 GB higher (``_verdicts``).
    ``_with_column_lists`` asks for the list only on the rows that differ, and
    a pair where every row differs still asks for all of them.
    """
    if not marks:
        return pl.lit([], pl.List(pl.String)).alias(name)
    keys = [key for key, _ in marks]
    at = [pl.when(paired & mark).then(pl.lit(n, pl.UInt32)) for n, (_, mark) in enumerate(marks)]
    return (
        pl.concat_list(at)
        .list.drop_nulls()
        .list.eval(pl.element().replace_strict(range(len(keys)), keys, return_dtype=pl.String))
        .alias(name)
    )


def _status() -> pl.Expr:
    return (
        pl.when(pl.col(LEFT_INDEX).is_null())
        .then(pl.lit(ADDED))
        .when(pl.col(RIGHT_INDEX).is_null())
        .then(pl.lit(REMOVED))
        .when(pl.col(CHANGED_COLUMNS).list.len() > 0)
        .then(pl.lit(CHANGED))
        .otherwise(pl.lit(UNCHANGED))
        .alias(STATUS)
    )


def _sort_by_key(frame: pl.LazyFrame, sides: _Sides, keys: list[AlignedColumn]) -> pl.LazyFrame:
    """The key spine (ADR-0007): every row, matched or orphaned, sorted by key.

    An orphan is not parked anywhere special — it sorts where its key falls,
    even where that looks like parking the orphans at the bottom. The default
    spine is ``left``, and this exists to hold ADR-0007's claim that the two
    spines differ in order and nothing else.

    The key columns are joined and read again here rather than kept from the
    verdicts: the verdicts join only a batch's columns at a time and drop them
    with the batch, and one or two key columns joined again is cheaper than the
    whole width held to the end. The ``select`` this frame ends in names
    neither, so they are pruned.
    """
    frame = sides.read(_gathered(sides, frame, keys), keys, (LEFT, RIGHT))
    present = pl.col(LEFT_INDEX).is_not_null()
    ordering = []
    for column in keys:
        ours = values.sort_keys(sides.cell(column, LEFT))
        theirs = values.sort_keys(sides.cell(column, RIGHT))
        ordering += [
            pl.when(present).then(left).otherwise(right)
            for left, right in zip(ours, theirs, strict=True)
        ]
    return frame.sort(by=ordering, maintain_order=True)
