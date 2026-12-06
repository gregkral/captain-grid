"""Unkeyed row alignment: anchors, the conflicts between them, and the gaps.

The other half of ADR-0001. With no [[key column]] to join on, which row meets
which is decided from the rows themselves: the [[anchor row]]s are the rows
unique on each side and present on both, the [[conflict site]]s where two of
them cross are resolved, and whatever falls between two surviving anchors is one
block of edits paired in order.

One algorithm at every file size (ADR-0016). There is no dense ``n x m`` table
over the files and no row-count threshold: the same passes run over ten rows and
over five hundred thousand, and what decides how much work a pair costs is how
alike the two files are, not how big they are.

Three passes, and the first two are polars start to finish:

* **Anchors** — one ``group_by`` a side and a join. Two files in the same row
  order anchor every row, and no Python runs at all.
* **Conflicts** — an anchor above every anchor before it and below every anchor
  after it is in *every* longest increasing run of them: any run without it can
  take it and get longer. Those are found with a cumulative maximum and a
  reverse cumulative minimum and are kept without being thought about, which
  splits the rest into independent gaps between them. Only those reach Python.
* **Blocks** — the rows between two anchors, paired under ADR-0001's rule:
  leave as few orphans as possible, then take the most resemblance among the
  pairings that do not cross. The first constraint fixes the *number* of pairs
  at the shorter side's height, which does two things. A block with equal sides
  then has exactly one pairing left, so it needs no search at all: the k-th row
  meets the k-th row, and that is a join. And an unequal one only has to look
  along the band its slack allows — the k-th row of its shorter side can reach
  the k-th to the (k+slack)-th of its longer one and no further — so the search
  is the block's height by its slack rather than by its width.

**ADR-0001 asks for both constraints, in its order, and both are here.** The
first is the anchors' count and the second is the orphans theirs leave, and
skipping the second is not a small loss: on a file against its own reverse every
choice keeps one anchor, and only the one in the middle lets the rows around it
pair at all. Which is what makes the tie-break the one part of this that is
*not* free — it is a pass over a gap squared where the length alone is a pass
over a gap and its logarithm. So a set of gaps too large for it falls back to
length alone, deliberately and for the whole set at once, and ``_resolved`` says
why.

**Where it degrades, and why that is a property of the pair.** What is left for
Python is the anchors that conflict and the cells a block's band would hold.
Blocks hold the rows that failed to anchor and a band is as wide as the orphans
a block must leave, so both are counts of differences rather than of rows —
small on two files with anything in common, unbounded on two with nothing. A
pair demanding more than :data:`_WORK_CEILING` has too few anchors to align in
detail, and the comparison says so and pairs the rest in order rather than
refusing or hanging (ADR-0010, ADR-0016).
"""

import bisect
from collections.abc import Callable
from dataclasses import dataclass

import polars as pl

from captain_grid_engine import values
from captain_grid_engine.columns import LEFT, RIGHT, AlignedColumn
from captain_grid_engine.profile import Profile
from captain_grid_engine.result import LEFT_INDEX, RIGHT_INDEX

Stager = Callable[[list[AlignedColumn], str], pl.LazyFrame]
"""Reads the named columns of one side beside its rows and its row index.

The frame a :data:`CellReader`'s expressions run on, for as many columns as the
pass asks for: the anchors ask a few at a time, so the readings of the whole
width are never live together.
"""

CellReader = Callable[[AlignedColumn, str], values.Value]
"""Reads one column of one side into the bundle every expression is built on.

All of ``compare.py`` that row alignment needs: how a side is stored is that
module's business, and nothing here asks.
"""

_SETTLED = "settled"
_LOW, _HIGH = "low", "high"
_OPENS, _CLOSES = "opens", "closes"
_DRIFT = "drift"
_GAP = "gap"
_AT = "at"
_ROW_KEY = "row_key"
_BLOCK = "block"
_RANK = "rank"
_SCORE = "score"
_ANCHORED = "anchored"
_LEFT_SIZE, _RIGHT_SIZE = "left_size", "right_size"
_SLACK = "slack"
"""How many rows a block has spare on its longer side — the orphans it must leave."""
_SHORT, _STEP = "short", "step"
_LEFT_SHORT = "left_short"
_LEFT_RANK, _RIGHT_RANK = "left_rank", "right_rank"
_ATTACH = "attach"
_TIE = "tie"

_WORK_CEILING = 1_000_000
"""How much row-at-a-time work one pair may spend on what polars cannot express.

A constant rather than a share of the file, because ADR-0015 allows Python
bounded by the difference count and not by the row count, and a ceiling that
grew with the rows would be the second of those wearing the name of the first.
Both things measured against it are counts of differences, so this is the point
where a pair's differences approach its whole height — two unrelated files — and
not a point where a file gets large. Two files of any size that mostly agree
never reach it; two of any size that do not, reach it at ten rows as readily as
at five hundred thousand.
"""


class Alignment:
    """Which row met which, in display order, and anything the pair has to be told."""

    def __init__(self, rows: pl.DataFrame, note: str | None) -> None:
        self.rows = rows
        """``left_index``/``right_index``, nullable, one row per aligned row."""
        self.note = note
        """Why the pair was aligned less carefully than usual, or ``None``."""


@dataclass(frozen=True)
class _Pair:
    """The two sides of one unkeyed comparison, and how to read a cell of either.

    Every pass below needs the same five things, so they travel as one — the
    same shape ``compare.py`` gives them with ``_Sides``, carrying the profile
    and the columns that take part as well.
    """

    left: pl.LazyFrame
    right: pl.LazyFrame
    """Each side read for every compared column, for the passes that read a few rows."""
    staged: Stager
    """Reads a side for some of its columns, for the pass that reads every row."""
    cell: CellReader
    """Reads one column of one side into a bundle of expressions."""
    compared: list[AlignedColumn]
    """The columns a row is judged the same row by: compared, and not ignored."""
    profile: Profile
    heights: tuple[int, int]
    """How many rows each side has."""

    def row_key(self, batch: list[AlignedColumn], side: str) -> pl.Expr:
        """What two rows share when they are the same row, over one batch of columns.

        The same tokens a key join would use, so alignment reads the [[rule]]s
        and never the [[lens]] here too, and two rows differing only by padding
        anchor to each other where padding is excused. Hashed, so a batch leaves
        eight bytes a row behind and not its text.

        A row with a null token keeps a null hash, as the text key did: a null
        key never joins, so the row never anchors.
        """
        tokens = [values.key_token(self.cell(column, side), self.profile.rules) for column in batch]
        text = pl.concat_str(tokens, separator=" | ")
        return pl.when(text.is_not_null()).then(text.hash())

    def resemblance(self) -> pl.Expr:
        """How many compared columns two rows hold the same value in.

        The same reading a verdict uses (ADR-0006): a cell excused by a [[rule]]
        resembles its counterpart, because a row is not less the same row for
        being padded differently.
        """
        if not self.compared:
            return pl.lit(0, pl.Int64).alias(_SCORE)
        alike = []
        for column in self.compared:
            one, other = self.cell(column, LEFT), self.cell(column, RIGHT)
            agrees = values.same(one, other, self.profile.epsilon) | values.excused(
                one, other, self.profile.rules
            )
            alike.append(agrees.fill_null(False).cast(pl.Int64))
        return pl.sum_horizontal(alike).alias(_SCORE)


def align(
    staged: Stager, cell: CellReader, columns: list[AlignedColumn], profile: Profile
) -> Alignment:
    """Align two unkeyed sides by content and position."""
    pair = _pair(staged, cell, columns, profile)
    kept, crowded = _uncrossed(_anchors(pair), pair.heights)
    pairs, blocked = _blocks(pair, kept)
    return Alignment(_ordered(pairs, pair.heights), _note(crowded, blocked, pair.heights))


def _pair(
    staged: Stager, cell: CellReader, columns: list[AlignedColumn], profile: Profile
) -> _Pair:
    """The two sides of one unkeyed comparison, read for the columns that take part."""
    left, right = staged(columns, LEFT), staged(columns, RIGHT)
    return _Pair(
        left=left,
        right=right,
        staged=staged,
        cell=cell,
        compared=[column for column in columns if column.compared and not column.ignored],
        profile=profile,
        heights=_heights(left, right),
    )


def _heights(left: pl.LazyFrame, right: pl.LazyFrame) -> tuple[int, int]:
    """How many rows each side has, asked of the plan rather than of the rows."""
    counts = pl.concat([left.select(pl.len()), right.select(pl.len())]).collect()
    return int(counts.item(0, 0)), int(counts.item(1, 0))


def _anchors(pair: _Pair) -> pl.DataFrame:
    """The rows unique on each side and present on both, in the left file's order.

    Uniqueness is what makes an anchor a *pair* rather than a choice: a row whose
    content appears twice on its own side names no particular counterpart, so it
    is left to a block, where order and resemblance decide between the copies.
    """
    unique = [
        _row_keys(pair, side, index).lazy().filter(pl.col(_ROW_KEY).is_unique())
        for index, side in ((LEFT_INDEX, LEFT), (RIGHT_INDEX, RIGHT))
    ]
    return (
        unique[0]
        .join(unique[1], on=_ROW_KEY, how="inner", maintain_order="none")
        .select(pl.col(LEFT_INDEX).cast(pl.Int64), pl.col(RIGHT_INDEX).cast(pl.Int64))
        .sort(LEFT_INDEX)
        .collect()
    )


_BATCH = 4
"""How many columns of a side the anchors read and hash at a time.

Measured on ``make budget``'s wide pair, 900,000 x 54 compared unkeyed with a
copy of itself (2026-10-20, dev machine, polars 1.44.2), one process a run. The
time is the alignment's own. The peak is the process's peak when the alignment
ends, so it includes the read of both sides. **One text over the whole width:
5.9 to 6.2s, 6.76 to 8.25 GB.** Hashed a batch at a time:

| Batch | Alignment | Peak after it |
|---|---|---|
| 2 | 6.9 to 8.3s | 2.18 to 2.21 GB |
| 4 | 5.8 to 7.2s | 2.15 to 2.59 GB |
| 8 | 7.2s | 3.31 GB |

The run-to-run
spread on this machine is a second or more, so four is the batch whose time is
nearest the whole width's, not a tuned number. Over the whole comparison,
``make budget`` measured 15.8s before and 15.0s after: inside the spec's 10 %.

Tried and not kept: both sides' batch collected in one ``collect_all``, so that
the two run at the same time, gave 5.7 to 6.4s at 2.7 to 3.2 GB. Each batch's
hash folded into a running hash, as the text before it, cost 7.2 to 7.4s.
"""


def _row_keys(pair: _Pair, side: str, index: str) -> pl.DataFrame:
    """One side's rows as ``(index, row key)``: a 64-bit hash of each row's content.

    Built ``_BATCH`` columns at a time. Each batch is read for its own columns,
    hashed and collected before the next batch is read, so only one batch's
    readings are live at once; the row's key is a hash of its batches' hashes,
    in column order. One text over every column at once staged the whole width
    together: 7.6 GB on a 904,288 x 54 pair. Hashing that text did not help
    (7.55 GB): the cost is the staged width, not the text.

    **A collision is accepted.** A left row and a right row of different content
    with the same hash anchor to each other. The verdict then compares their
    cells and the user sees a changed pair, so no difference is hidden: only the
    choice of partner is wrong. The chance is about ``left rows x right rows /
    2⁶⁴`` a comparison: about 1 in 22 million for 904,288 rows a side. Two rows of
    one side that collide are not unique, so they go to a block, which pairs them
    by resemblance as it pairs any repeated row.
    """
    rows = pair.staged([], side).select(index).collect()
    batch_hashes = []
    for at in range(0, len(pair.compared), _BATCH):
        batch = pair.compared[at : at + _BATCH]
        batch_hashes.append(f"{_ROW_KEY}{at}")
        rows = rows.with_columns(
            pair.staged(batch, side)
            .select(pair.row_key(batch, side).alias(batch_hashes[-1]))
            .collect()
            .to_series()
        )
    if not batch_hashes:
        # No compared column: every row has the same content, as the empty text
        # had, so no row is unique unless it is the only one.
        return rows.with_columns(pl.lit(0, pl.UInt64).alias(_ROW_KEY))
    # shortcut: 64 bits can pair two different rows (see above), upgrade to two
    # hashes of different seeds if a user ever reports a wrong partner.
    all_hashed = pl.all_horizontal(pl.col(batch_hashes).is_not_null())
    return rows.select(
        index, pl.when(all_hashed).then(pl.struct(batch_hashes).hash()).alias(_ROW_KEY)
    )


def _uncrossed(anchors: pl.DataFrame, heights: tuple[int, int]) -> tuple[pl.DataFrame, int]:
    """The anchors that can all survive a table read top to bottom on both sides.

    A side-by-side diff has one row order per side, so anchors that cross cannot
    all be kept, and ADR-0001 says which of them do: **as many identical rows as
    possible first, then as few [[orphan row]]s as possible.** The first is a
    longest increasing subsequence; the second is the tie-break the same ADR
    proves a file against its own reverse needs, where every choice keeps one
    anchor and only the middle one leaves the rows around it able to pair.

    What is vectorised is the part nobody has to decide. Only the anchors that
    actually conflict reach Python — never the settled ones, which are 100% of
    the rows on the ADR-0010 budget pair.
    """
    if anchors.height == 0:
        return anchors, 0
    right = anchors.get_column(RIGHT_INDEX)
    above = right.cum_max().shift(1, fill_value=-1)
    below = right.reverse().cum_min().reverse().shift(-1, fill_value=heights[1])
    settled = right.is_between(above, below, closed="none")
    if bool(settled.all()):
        return anchors, 0
    conflicts = _conflicts(anchors, settled, heights)
    if conflicts.height > _WORK_CEILING:
        # Anchors conflicting in numbers approaching the row count is ADR-0016's
        # definition of two files arranged past aligning. The settled ones cost
        # nothing to keep; the rest go to the blocks, which is where this is
        # reported from.
        return anchors.filter(settled), int((~settled).sum())
    return anchors.filter(settled.scatter(_resolved(conflicts), True)), 0


def _conflicts(anchors: pl.DataFrame, settled: pl.Series, heights: tuple[int, int]) -> pl.DataFrame:
    """The disputed anchors, each carrying the gap it falls in and that gap's ends.

    Which gap an anchor is in and what bounds it are worked out for every anchor
    at once and then gathered **only at the disputed ones**, because reading even
    the positions of the settled ones into Python would be the row-count
    iteration ADR-0015 has no exceptions to.

    A gap's ends are the settled anchors either side of it, or the row before
    both files and the row after both — so the first and last gaps need no
    special case. Each end is carried as its *drift*, the left row minus the
    right row, because that is the whole of what the orphan count depends on: a
    block between two anchors leaves ``|drift moved|`` rows unpaired, so leaving
    the fewest is holding the drift as steady as the anchors allow.
    """
    settled_left = pl.when(pl.col(_SETTLED)).then(pl.col(LEFT_INDEX))
    settled_right = pl.when(pl.col(_SETTLED)).then(pl.col(RIGHT_INDEX))
    return (
        anchors.lazy()
        .with_columns(settled.alias(_SETTLED))
        .with_row_index(_AT)
        .with_columns(
            settled_left.forward_fill().fill_null(-1).alias(_OPENS + LEFT_INDEX),
            settled_right.forward_fill().fill_null(-1).alias(_LOW),
            settled_left.backward_fill().fill_null(heights[0]).alias(_CLOSES + LEFT_INDEX),
            settled_right.backward_fill().fill_null(heights[1]).alias(_HIGH),
            pl.col(_SETTLED).cum_sum().alias(_GAP),
        )
        .filter(~pl.col(_SETTLED))
        # An anchor outside its own gap's bounds cannot join the settled ones at
        # all: taking it would put two anchors out of order again.
        .filter(pl.col(RIGHT_INDEX).is_between(pl.col(_LOW), pl.col(_HIGH), closed="none"))
        .select(
            _AT,
            RIGHT_INDEX,
            _GAP,
            (pl.col(LEFT_INDEX) - pl.col(RIGHT_INDEX)).alias(_DRIFT),
            (pl.col(_OPENS + LEFT_INDEX) - pl.col(_LOW)).alias(_OPENS),
            (pl.col(_CLOSES + LEFT_INDEX) - pl.col(_HIGH)).alias(_CLOSES),
        )
        .collect()
    )


def _resolved(conflicts: pl.DataFrame) -> list[int]:
    """Which disputed anchors join the settled ones, as positions into the anchors.

    Every settled anchor is in *every* longest increasing subsequence — it is
    above everything before it and below everything after it, so any subsequence
    without it can take it and get longer, and no longest one can be missing it.
    That splits the disputed anchors into independent gaps between them, each
    solved on its own. Nothing below this line is longer than the number of
    conflicts.

    Which of the two solvers runs is decided once for the whole set rather than
    gap by gap, so that what the engine answers does not depend on the order it
    happened to visit them in. ADR-0001's first constraint is met either way;
    what a large gap gives up is its second.
    """
    at = conflicts.get_column(_AT).to_list()
    rows = conflicts.get_column(RIGHT_INDEX).to_list()
    drifts = conflicts.get_column(_DRIFT).to_list()
    opens = conflicts.get_column(_OPENS).to_list()
    closes = conflicts.get_column(_CLOSES).to_list()
    gaps = _runs(conflicts.get_column(_GAP))
    steady = sum((last - first) ** 2 for first, last in gaps) <= _WORK_CEILING
    keep: list[int] = []
    for first, last in gaps:
        chosen = (
            _longest_then_steadiest(
                rows[first:last], drifts[first:last], opens[first], closes[first]
            )
            if steady
            else _patience(rows[first:last])
        )
        keep += [at[first + step] for step in chosen]
    return keep


def _patience(rows: list[int]) -> list[int]:
    """The longest increasing run of one gap's anchors, and nothing about orphans.

    What a gap too large for the pass below falls back to. It meets ADR-0001's
    first constraint and gives up its second, which is a real loss and a bounded
    one: a gap is only large when the two files disagree about the order of that
    many rows at once, and the anchors it then picks between are all equally long
    runs through the same disorder.

    Patience sorting, so this is the gap's own size and its logarithm rather than
    its square.
    """
    piles: list[int] = []
    """Where the shortest increasing run of each length ends."""
    tops: list[int] = []
    """``rows`` at each of those, ascending — what the bisection searches."""
    behind: list[int] = []
    for at, row in enumerate(rows):
        pile = bisect.bisect_left(tops, row)
        behind.append(piles[pile - 1] if pile > 0 else -1)
        if pile == len(piles):
            piles.append(at)
            tops.append(row)
        else:
            piles[pile] = at
            tops[pile] = row
    run: list[int] = []
    at = piles[-1] if piles else -1
    while at >= 0:
        run.append(at)
        at = behind[at]
    return run[::-1]


def _longest_then_steadiest(
    rows: list[int], drifts: list[int], opens: int, closes: int
) -> list[int]:
    """One gap's anchors: the longest increasing run, and of those the steadiest.

    ADR-0001's two constraints, in its order. The first is the run's length. The
    second is as few orphans as possible, and the orphans a choice costs are
    exactly how far the [[anchor row]]s make the drift travel between the gap's
    two ends: a block between two anchors pairs every row it can and leaves the
    difference in their heights over, which is the drift's step. So the second
    constraint is the least total movement from ``opens`` to ``closes``, and
    both come out of one pass.

    ``left-unsorted`` is the fixture that needs this and the reason ADR-0001
    states it. A file against its own reverse keeps exactly one anchor whichever
    is chosen, so length settles nothing; the one in the middle holds the drift
    near where it started and leaves two rows over, and the one at either end
    swings it the width of the file and strands every other row.
    """
    reach = [1] * len(rows)
    """The longest increasing run of anchors ending at each."""
    moved = [abs(drift - opens) for drift in drifts]
    """What that run cost in drift, counting the step in from the gap's near end."""
    behind = [-1] * len(rows)
    for at in range(len(rows)):
        for before in range(at):
            if rows[before] >= rows[at]:
                continue
            length = reach[before] + 1
            cost = moved[before] + abs(drifts[at] - drifts[before])
            if (length, -cost) > (reach[at], -moved[at]):
                reach[at], moved[at], behind[at] = length, cost, before
    at, best = -1, (0, -abs(closes - opens))
    for candidate in range(len(rows)):
        # The step out to the gap's far end is paid once, by whichever anchor
        # ends the run, so it joins the comparison here rather than in the loop.
        score = (reach[candidate], -(moved[candidate] + abs(closes - drifts[candidate])))
        if score > best:
            at, best = candidate, score
    run: list[int] = []
    while at >= 0:
        run.append(at)
        at = behind[at]
    return run[::-1]


def _runs(ascending: pl.Series) -> list[tuple[int, int]]:
    """Half-open spans of equal values in an ascending column.

    ``rle`` is the run-length encoding polars already has, so the spans are its
    lengths accumulated rather than a walk that reads every value to find the
    boundaries between them.
    """
    ends = ascending.rle().struct.field("len").cum_sum()
    return list(zip(ends.shift(1, fill_value=0).to_list(), ends.to_list(), strict=True))


def _blocks(pair: _Pair, anchors: pl.DataFrame) -> tuple[pl.DataFrame, int]:
    """Every pair of rows, the anchors and the blocks between them alike.

    A block is what sits between two anchors, and ADR-0001's rule for it is two
    constraints in order: leave as few orphans as possible, then take the most
    resemblance among the pairings that do not cross. The first constraint fixes
    the *number* of pairs at the shorter side's height, so a block with equal
    sides has exactly one pairing left and nothing to choose between — the k-th
    row meets the k-th row, which is a join and not a search.
    """
    left_rows = _unanchored(pair.heights[0], anchors, LEFT_INDEX)
    right_rows = _unanchored(pair.heights[1], anchors, RIGHT_INDEX)
    shapes = (
        left_rows.group_by(_BLOCK, maintain_order=False)
        .len(name=_LEFT_SIZE)
        .join(
            right_rows.group_by(_BLOCK, maintain_order=False).len(name=_RIGHT_SIZE),
            on=_BLOCK,
            how="inner",
            maintain_order="none",
        )
        # Signed, because a block's slack is the difference between two heights
        # and ``len`` counts them unsigned: the shorter side minus the longer one
        # wraps to four billion rather than going negative.
        .with_columns(pl.col(_LEFT_SIZE, _RIGHT_SIZE).cast(pl.Int64))
        .with_columns(
            pl.min_horizontal(_LEFT_SIZE, _RIGHT_SIZE).alias(_SHORT),
            (pl.col(_LEFT_SIZE) - pl.col(_RIGHT_SIZE)).abs().alias(_SLACK),
            (pl.col(_LEFT_SIZE) <= pl.col(_RIGHT_SIZE)).alias(_LEFT_SHORT),
        )
    )
    uneven = shapes.filter(pl.col(_SLACK) > 0)
    demanded = uneven.select((pl.col(_SHORT) * (pl.col(_SLACK) + 1)).sum()).item()
    blocked = 0
    if demanded and demanded > _WORK_CEILING:
        # Too few anchors to break the rows into blocks small enough to search,
        # which ADR-0016 makes the thing the engine degrades on. Pairing in
        # order is what a block with equal sides gets anyway; saying so is what
        # makes this a degradation rather than a silent second rule.
        blocked = int(uneven.select((pl.col(_LEFT_SIZE) + pl.col(_RIGHT_SIZE)).sum()).item())
        uneven = uneven.clear()
    searched = uneven.get_column(_BLOCK)
    in_order = (
        left_rows.filter(~pl.col(_BLOCK).is_in(searched.implode()))
        .join(right_rows, on=[_BLOCK, _RANK], how="inner", maintain_order="none")
        .select(LEFT_INDEX, RIGHT_INDEX)
    )
    paired = [
        anchors.select(LEFT_INDEX, RIGHT_INDEX),
        in_order,
        _searched(pair, left_rows, right_rows, uneven),
    ]
    return pl.concat(paired).sort(LEFT_INDEX), blocked


def _every_row(height: int, index: str) -> pl.DataFrame:
    """One side's row indices, nothing else — the spine both passes below start from."""
    return pl.select(pl.int_range(height, dtype=pl.Int64).alias(index))


def _unanchored(height: int, anchors: pl.DataFrame, index: str) -> pl.DataFrame:
    """One side's non-anchor rows, each tagged with the block it falls in.

    A block is named by how many anchors precede it, which both sides agree on
    because the surviving anchors ascend on both — so one ``cum_sum`` a side is
    the whole of the bookkeeping.
    """
    marked = _every_row(height, index).join(
        anchors.select(index).with_columns(pl.lit(True).alias(_ANCHORED)),
        on=index,
        how="left",
        maintain_order="left",
    )
    return (
        marked.with_columns(pl.col(_ANCHORED).fill_null(False).cum_sum().alias(_BLOCK))
        .filter(pl.col(_ANCHORED).is_null())
        .select(index, _BLOCK, pl.int_range(pl.len()).over(_BLOCK).alias(_RANK))
    )


def _searched(
    pair: _Pair, left_rows: pl.DataFrame, right_rows: pl.DataFrame, uneven: pl.DataFrame
) -> pl.DataFrame:
    """The unequal blocks, paired by resemblance without crossing.

    Every candidate pair in every one of them is scored in one vectorised pass —
    no Python reads a cell here either — and what Python then walks is a table of
    scores whose size the ceiling above has already agreed to.
    """
    empty = pl.DataFrame(schema={LEFT_INDEX: pl.Int64, RIGHT_INDEX: pl.Int64})
    if uneven.height == 0:
        return empty
    candidates = (
        _band(uneven)
        .join(
            left_rows.rename({_RANK: _LEFT_RANK}),
            on=[_BLOCK, _LEFT_RANK],
            how="inner",
            maintain_order="none",
        )
        .join(
            right_rows.rename({_RANK: _RIGHT_RANK}),
            on=[_BLOCK, _RIGHT_RANK],
            how="inner",
            maintain_order="none",
        )
        .lazy()
        .join(pair.left, on=LEFT_INDEX, how="left", maintain_order="none")
        .join(pair.right, on=RIGHT_INDEX, how="left", maintain_order="none")
    )
    scored = (
        candidates.select(_BLOCK, _SHORT, _STEP, LEFT_INDEX, RIGHT_INDEX, pair.resemblance())
        .sort(_BLOCK, _SHORT, _STEP)
        .collect()
    )
    return _walk(scored) if scored.height else empty


def _band(uneven: pl.DataFrame) -> pl.DataFrame:
    """Which pairs an unequal block could possibly make, which is far from all of them.

    A block leaves ``slack`` rows of its longer side over and pairs the rest
    without crossing, so the k-th row of its **shorter** side can only meet the
    k-th to the (k+slack)-th of its longer one: everything before is taken by the
    rows above it and everything after is needed by the rows below. So the search
    is the block's height by its slack, not the block's height squared — which is
    the difference between a pair that differs by one inserted row costing two
    steps a row and costing the whole file.
    """
    step = pl.col(_SHORT) + pl.col(_STEP)
    return (
        uneven.select(
            _BLOCK,
            _LEFT_SHORT,
            pl.int_ranges(0, pl.col(_SHORT)).alias(_SHORT),
            pl.int_ranges(0, pl.col(_SLACK) + 1).alias(_STEP),
        )
        # Neither range is ever empty — an unequal block has at least one row on
        # its shorter side and at least one row of slack — so the two readings
        # of an empty list coincide here, and stating one keeps the warning out
        # of a suite where a warning should mean something.
        .explode(_SHORT, empty_as_null=False)
        .explode(_STEP, empty_as_null=False)
        .select(
            _BLOCK,
            _SHORT,
            _STEP,
            pl.when(_LEFT_SHORT).then(pl.col(_SHORT)).otherwise(step).alias(_LEFT_RANK),
            pl.when(_LEFT_SHORT).then(step).otherwise(pl.col(_SHORT)).alias(_RIGHT_RANK),
        )
    )


def _walk(scored: pl.DataFrame) -> pl.DataFrame:
    """The best non-crossing pairing of each scored block, block by block.

    Every block is a rectangle in ``scored``: its shorter side's rows against the
    slack window each of them can reach, in order, so a block's own table is a
    slice read at the width of that window. The two indices come back off the
    same rows, so which side was the shorter one never has to be asked again.
    """
    steps = scored.get_column(_SHORT).to_list()
    lefts = scored.get_column(LEFT_INDEX).to_list()
    rights = scored.get_column(RIGHT_INDEX).to_list()
    scores = scored.get_column(_SCORE).to_list()
    pairs: list[tuple[int, int]] = []
    for first, last in _runs(scored.get_column(_BLOCK)):
        # Every row of the shorter side reaches the same number of partners, so
        # the rows sharing the block's first step are the width of the window.
        wide = steps[first:last].count(steps[first])
        table = [scores[at : at + wide] for at in range(first, last, wide)]
        for step, offset in _best_pairing(table):
            at = first + step * wide + offset
            pairs.append((lefts[at], rights[at]))
    return pl.DataFrame(pairs, schema={LEFT_INDEX: pl.Int64, RIGHT_INDEX: pl.Int64}, orient="row")


def _best_pairing(table: list[list[int]]) -> list[tuple[int, int]]:
    """Where in its window each row of the block's shorter side meets its partner.

    Every row of the shorter side pairs, because ADR-0001's first constraint
    leaves only the slack over, so there is no counting left to do and the
    traversal maximises resemblance alone. Ties take the nearest partner, which
    is the earliest pairing and the one that moves fewest rows.
    """
    rows, window = len(table), len(table[0])
    best = [[0] * (window + 1) for _ in range(rows + 1)]
    for step in reversed(range(rows)):
        here, below, scores = best[step], best[step + 1], table[step]
        for offset in reversed(range(window)):
            here[offset] = max(scores[offset] + below[offset], here[offset + 1])
    pairs: list[tuple[int, int]] = []
    offset = 0
    for step in range(rows):
        while table[step][offset] + best[step + 1][offset] < best[step][offset + 1]:
            offset += 1
        pairs.append((step, offset))
    return pairs


def _ordered(pairs: pl.DataFrame, heights: tuple[int, int]) -> pl.DataFrame:
    """Every row of both files in the order the comparison prints them.

    The left file's order is the spine (ADR-0007), so a paired row and a
    left-only row both sit at the left row's own index. A right-only row has no
    index on the spine and takes the one belonging to the next paired row below
    it on the right — which is where a reader following the right file expects to
    meet it — and the end of the comparison when nothing below it is paired.
    """
    spine = pl.col(LEFT_INDEX).alias(_ATTACH)
    following = pl.lit(1, pl.Int8).alias(_TIE)
    orphans = _unpaired(heights[1], pairs, RIGHT_INDEX).join_asof(
        pairs.sort(RIGHT_INDEX), on=RIGHT_INDEX, strategy="forward"
    )
    return (
        pl.concat(
            [
                pairs.select(LEFT_INDEX, RIGHT_INDEX, spine, following),
                _unpaired(heights[0], pairs, LEFT_INDEX).select(
                    LEFT_INDEX, pl.lit(None, pl.Int64).alias(RIGHT_INDEX), spine, following
                ),
                orphans.select(
                    pl.lit(None, pl.Int64).alias(LEFT_INDEX),
                    RIGHT_INDEX,
                    pl.col(LEFT_INDEX).fill_null(heights[0]).alias(_ATTACH),
                    pl.lit(0, pl.Int8).alias(_TIE),
                ),
            ]
        )
        .sort(_ATTACH, _TIE, RIGHT_INDEX)
        .select(LEFT_INDEX, RIGHT_INDEX)
    )


def _unpaired(height: int, pairs: pl.DataFrame, index: str) -> pl.DataFrame:
    """One side's rows that no pair claimed — its [[orphan row]]s."""
    return _every_row(height, index).join(
        pairs.select(index), on=index, how="anti", maintain_order="left"
    )


def _note(crowded: int, blocked: int, heights: tuple[int, int]) -> str | None:
    """What to tell the user when the pair was aligned less carefully than usual.

    ADR-0010 has the engine degrade explicitly rather than refuse or hang, and
    ADR-0016 says what it degrades on: a file pair with too little in common for
    its anchors to settle, whatever its size. Saying nothing would leave the user
    reading a worse alignment than the tool is capable of, with no way to know.
    """
    if not crowded and not blocked:
        return None
    told = [
        f"{heights[0]:,} rows against {heights[1]:,}, "
        f"with too few anchor rows to align them in detail"
    ]
    if crowded:
        told.append(f"{crowded:,} anchor rows sit in a different order on each side")
    if blocked:
        told.append(f"{blocked:,} rows are paired in order rather than by resemblance")
    return "; ".join(told) + "."
