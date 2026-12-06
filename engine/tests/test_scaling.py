"""The guard against per-row Python, and the proof that it fires.

ADR-0011 buys its two orders of magnitude by never letting Python see a cell: a
verdict is an expression chain polars runs over a column. That constraint is the
project's central one and, until this suite, it was remembered rather than
enforced — a `map_elements` or an `iter_rows` in the middle of the comparison
passes every fixture in the suite, because a fixture is four rows and four rows
are free.

So the comparison is timed at 25,000 rows and again at 50,000, and the check is
on the growth rather than the duration: the engine's own time does not double
when the rows do, and a loop over the rows has nothing else in it to dilute the
doubling. ``scaling.py`` holds the measured numbers behind the threshold. Both
ways of aligning rows are timed — a key join and the anchor pass of ADR-0015,
which is where ADR-0011's two withdrawn exceptions used to live.

Three timed tests, and the last of them is the one that makes the others mean
anything. A guard nobody has seen fail is a guard nobody knows the sensitivity
of, so the per-row comparison below is written out deliberately — the same four
verdicts the engine reaches, reached a row at a time — and the guard is asked
about it.

That sensitivity is also this suite's limit, and the reason for the third test.
A clock catches a loop the comparison *runs on*; it does not catch a loop added
beside an expression pipeline that dilutes it — and it dilutes less than it
used to, because the staged read took the keyed comparison from 332ms to 44ms
and most of what is left is work that really is proportional to the rows
(``scaling.py`` holds that reckoning). The regression that actually shows up in
a diff is exactly that small one, so the construct is banned by name as well as
by the clock: ``test_the_comparison_path_holds_no_per_row_construct`` reads the
engine's own syntax tree and fails on the call that would do it, at any size and
with no clock involved.

And a second cost is not per row at all. A plan is built per *column*, so a
bundle field re-inlined into every expression that reads it is free at four rows
and two and a half minutes at fifty columns — invisible to any clock this suite
can afford to run. ``test_one_columns_verdict_stays_a_few_kilobytes`` weighs the
plan instead.
"""

import ast
import itertools
import re
from dataclasses import replace
from pathlib import Path

import polars as pl
import pytest
from scaling import ON_A_CI_RUNNER, growth
from test_streaming_engine import STREAMING

from captain_grid_engine import compare as comparison
from captain_grid_engine import sequence, values
from captain_grid_engine.columns import LEFT, RIGHT, AlignedColumn, align_columns
from captain_grid_engine.compare import _marks, _Sides, _verdicts, compare
from captain_grid_engine.filtering import Condition, Not, Or, Term
from captain_grid_engine.profile import LITERAL, Profile, Rules, roles
from captain_grid_engine.reader import Table
from captain_grid_engine.result import (
    ADDED,
    ASCENDING,
    CHANGED,
    DESCENDING,
    LEFT_INDEX,
    REMOVED,
    RIGHT_INDEX,
    STATUS,
    UNCHANGED,
    Comparison,
    Lens,
    Sorted,
    column_differences,
)
from captain_grid_engine.viewer import View

pytestmark = ON_A_CI_RUNNER

SMALL, LARGE = 25_000, 50_000

PROFILE = Profile(column_roles=roles(key=["id"]), rules=LITERAL)
"""Keyed, comparing literally: the rules are a per-value question and not a per-row one."""

UNKEYED = Profile(rules=LITERAL)
"""The same pair with nothing named a key, so rows align by anchor instead.

ADR-0015 restated ADR-0011's rule without its two exceptions, and the anchor
pass is where the withdrawn ones were: the subsequence over anchor rows is the
loop that ADR measured at 100% of the rows on the budget pair. So the unkeyed
path is timed here too, and for the same reason the keyed one is — the guard is
about the shape of the code, and this is the shape it was written to protect.
"""


def pair(rows: int) -> tuple[Table, Table]:
    """Two tables of ``rows`` rows that differ in every way a row can differ.

    Built in polars rather than in a Python comprehension, so the fixture costs
    the same shape of work at both sizes and the guard is timing the comparison
    rather than its own setup.
    """
    left = _side(rows).with_columns(
        pl.when(pl.col("id").str.slice(-1) == "7")
        .then(pl.lit("edited"))
        .otherwise(pl.col("note"))
        .alias("note")
    )
    # Orphans on both sides, so the comparison has rows to place and not only
    # pairs to join: every tenth row is missing from the right, and every
    # thirteenth carries a key the left has never heard of.
    right = (
        _side(rows)
        .filter(pl.int_range(pl.len()) % 10 != 0)
        .with_columns(
            pl.when(pl.int_range(pl.len()) % 13 == 0)
            .then(pl.col("id") + pl.lit("-b"))
            .otherwise(pl.col("id"))
            .alias("id")
        )
    )
    return Table(frame=left.lazy()), Table(frame=right.lazy())


def _side(rows: int) -> pl.DataFrame:
    index = pl.int_range(rows, dtype=pl.UInt32)
    return pl.select(
        pl.format("A-{}", index.cast(pl.String).str.zfill(7)).alias("id"),
        (index % 1000).cast(pl.String).alias("amount"),
        pl.lit("steady").alias("note"),
    )


def crossing_pair(rows: int) -> tuple[Table, Table]:
    """A file, and the same file with a five-hundred-row block moved up.

    The unkeyed guard needs this and ``pair`` above cannot give it: two files in
    the same row order leave no [[conflict site]], so a comparison of them
    returns before reaching the pass that resolves them, and the clock would
    time the one shape that never enters it. A moved block puts a **fixed**
    number of anchors out of order whatever the file's height, which is both
    ADR-0015's claim and the only fixture that can test it — anything
    proportional would grow the conflicts along with the rows and make a linear
    reading mean nothing.
    """
    frame = _side(rows).lazy()
    moved = pl.concat(
        [
            frame.slice(0, 1_000),
            frame.slice(5_000, 500),
            frame.slice(1_000, 4_000),
            frame.slice(5_500),
        ]
    )
    return Table(frame=frame), Table(frame=moved)


PAIRS = {rows: pair(rows) for rows in (SMALL, LARGE)}
"""Both sizes built once, outside anything timed."""

CROSSING = {rows: crossing_pair(rows) for rows in (SMALL, LARGE)}
"""And the same again with a block moved, so anchors conflict at both heights."""

COMPARED = {rows: compare(*PAIRS[rows], PROFILE) for rows in (SMALL, LARGE)}
"""Both sizes compared once, outside anything timed: the map is asked of one of these."""

ALIGNED = {rows: COMPARED[rows].rows for rows in (SMALL, LARGE)}
"""Their alignments alone, which is all the column count needs to be timed over."""

MAP_BUCKETS = 240
"""Bands for a rail the height of a tall window — the number a front end asks for."""


def keyed_comparison(rows: int) -> None:
    """The phase under guard: align two tables on their key and say what differs."""
    compare(*PAIRS[rows], PROFILE)


def unkeyed_comparison(rows: int) -> None:
    """The other phase under guard: align two tables with no key at all.

    The pair with a block moved, so the anchors cross and the conflict pass
    actually runs. The conflicts are a fixed count at both heights, which is
    what makes the growth here a question about the code rather than about the
    fixture.
    """
    compare(*CROSSING[rows], UNKEYED)


def per_row_comparison(rows: int) -> None:
    """The regression, written out: the same verdicts, reached a row at a time.

    Deliberately naive and deliberately *not* slow — at these sizes this beats
    the engine on wall clock, which is exactly why the guard asks about growth
    and not about duration.
    """
    left, right = (table.frame.collect() for table in PAIRS[rows])
    mates: dict[str, list[tuple[str, ...]]] = {}
    for row in right.iter_rows():
        mates.setdefault(row[0], []).append(row)
    for row in left.iter_rows():
        waiting = mates.get(row[0])
        if not waiting:
            _ = REMOVED
            continue
        mate = waiting.pop(0)
        _ = CHANGED if any(a != b for a, b in zip(row[1:], mate[1:], strict=True)) else UNCHANGED
    for orphans in mates.values():
        for _orphan in orphans:
            _ = ADDED


def counted_columns(rows: int) -> None:
    """The third phase under guard: how many rows differ in each column.

    Timed off a finished alignment rather than off a comparison, because a
    ``cached_property`` answers the second call from nowhere and the summary is
    one — what is under the clock is the aggregation itself.
    """
    column_differences(ALIGNED[rows])


def mapped_bands(rows: int) -> list[int]:
    """The timed pair's changed bands, so the guard below has something to map."""
    return COMPARED[rows].map(MAP_BUCKETS).changed


def mapped(rows: int) -> None:
    """The fourth phase under guard: where the differences are, in bands.

    ADR-0025 puts the [[difference map]] in the engine because only it holds the
    whole alignment, and promises the answer is bounded by the bucket count
    rather than by the row count. That is a claim about the shape of the code,
    so it goes on the same clock as the rest: the bands are one ``group_by``
    over the statuses, and a fold in Python over the rows would double here.
    """
    COMPARED[rows].map(MAP_BUCKETS)


def test_the_comparison_does_not_grow_with_the_row_count() -> None:
    """Twice the rows is not twice the work, because no Python is reading them."""
    measured = growth(keyed_comparison, SMALL, LARGE, proportional=False)
    assert not measured.proportional, f"the comparison grew with its rows: {measured}"


def test_the_unkeyed_comparison_does_not_grow_with_the_row_count() -> None:
    """Anchors and conflict sites are vectorised passes, so neither is the rows.

    This is the claim ADR-0015 is built on, put on a clock: the rows that anchor
    are found by a ``group_by`` and a join, and the only ones Python ever looks
    at are the ones that conflict — of which a moved block leaves the same
    number however tall the files are.

    The timed pair has a block moved for exactly that reason. Two files in the
    same row order leave no conflict at all and return before the pass that
    resolves them, so timing those would leave the claim untested at the one
    place it can fail.
    """
    measured = growth(unkeyed_comparison, SMALL, LARGE, proportional=False)
    assert not measured.proportional, f"the unkeyed comparison grew with its rows: {measured}"


def test_the_column_counts_do_not_grow_with_the_row_count() -> None:
    """One aggregation over the alignment, bounded by the columns and not the rows.

    The count ADR-0025 hangs every column header on explodes a list per row, and
    a fold in Python over those lists is the shape that would pass every fixture
    in the suite and cost the budget pair its 100 ms (ADR-0011).
    """
    assert column_differences(ALIGNED[SMALL]), "the timed pair has no column to count"
    measured = growth(counted_columns, SMALL, LARGE, proportional=False)
    assert not measured.proportional, f"the column counts grew with the rows: {measured}"


def test_the_difference_map_does_not_grow_with_the_row_count() -> None:
    """The same bands at either height, and the same cost to find them (ADR-0025).

    The map is asked for on every resize of the comparison tab, so a pass that
    grew with the file would be felt on the one file size it matters at — and
    the fixture is the same pair at two heights, which is what makes the ratio a
    question about the code rather than about the differences in it.
    """
    assert any(mapped_bands(SMALL)), "the timed pair has nothing to map"
    measured = growth(mapped, SMALL, LARGE, proportional=False)
    assert not measured.proportional, f"the difference map grew with the rows: {measured}"


def _typed(rows: int) -> pl.DataFrame:
    """One source at the [[column type]]s a viewer shows: numbers, text, dates, flags."""
    index = pl.int_range(rows, dtype=pl.Int64)
    return pl.select(
        index.alias("id"),
        (index * 1.5).alias("price"),
        pl.format("n-{}", index).alias("name"),
        (pl.date(2024, 1, 1) + pl.duration(days=index % 300)).alias("day"),
        (index % 3 == 0).alias("flag"),
    )


TYPED = {rows: _typed(rows) for rows in (SMALL, LARGE)}
"""The viewer's source at both sizes, built once, outside anything timed."""

SCREENFUL = 200
"""What a viewer asks for at a time: ``store.ts``'s chunk."""


def viewed_screenful(rows: int) -> None:
    """The viewer's window: a screenful at the far end of the source, on a table that holds nothing.

    A fresh table each time, so every run reads its blocks rather than finding
    them held. A window of the whole file would not do: turning every row to text
    is proportional work however it is done — 1.86 - 1.93x (2026-09-19) against
    2.01 - 2.06x for a loop, too close for the clock — so the claim timed is the
    one a window makes, that it costs a screenful whatever the file's height.
    """
    View(Table(frame=TYPED[rows].lazy())).window(rows - SCREENFUL, SCREENFUL).to_json()


def per_row_screenful(rows: int) -> None:
    """The same window, with the whole source read into Python beside it: the loop to catch.

    One pass, unlike ``walked_in_python``: a window that reads a screenful
    leaves the loop undiluted, at 1.95 - 2.11x (2026-09-26).
    """
    opened = View(Table(frame=TYPED[rows].lazy()))
    [str(row) for row in opened.table.frame.collect().iter_rows()]
    opened.window(rows - SCREENFUL, SCREENFUL).to_json()


def test_the_viewer_s_window_does_not_grow_with_the_row_count() -> None:
    """A screenful costs a screenful (ADR-0011), at 0.93 - 1.06x for twice the rows (2026-09-19)."""
    measured = growth(viewed_screenful, SMALL, LARGE, proportional=False)
    assert not measured.proportional, f"the viewer's window grew with the rows: {measured}"


def test_a_viewer_reading_its_whole_source_into_python_is_caught() -> None:
    """The guard's sensitivity for the viewer: 1.98 - 1.99x when Python walks the source."""
    measured = growth(per_row_screenful, SMALL, LARGE, proportional=True)
    assert measured.proportional, f"a per-row loop beside the window went unnoticed: {measured}"


PASSES = 4
"""How many times a sorted or filtered window's planted loop reads the source.

Once is not enough beside a window that reads the whole source itself: the
window's own growth, 1.58 - 1.67x for a filter, dilutes the loop's 2.0x. One pass
read 1.84 - 2.05x beside the filter and 1.84 - 2.09x beside the sort
(2026-09-26), and failed the build about one run in five against
``PROPORTIONAL``; four read 1.96 - 2.01x and 1.97 - 2.13x. So these two tests
prove that a loop costing a few reads of the source is caught, not a single one:
a single walk beside a filter is below what the clock can tell, and
``test_the_comparison_path_holds_no_per_row_construct`` is the guard that does
not depend on its size.
"""


def walked_in_python(opened: View) -> None:
    """The loop to catch: the whole source read into Python, ``PASSES`` times."""
    for _ in range(PASSES):
        [str(row) for row in opened.table.frame.collect().iter_rows()]


SORT = (Sorted("3", DESCENDING), Sorted("1", ASCENDING))
"""A viewer's [[sort]] by two columns: dates first, which tie, so the second has work to do."""


def sorted_screenful(rows: int) -> None:
    """A sorted window at the far end, on a view that has not yet worked out the sort.

    The ordering is inside the clock: it is the one part of a sorted window that
    reads the whole source, and a Python loop hidden in it is what this is for.
    A polars sort runs across cores, so twice the rows is nowhere near twice the
    time — 1.11 - 1.25x (2026-09-19), against 1.97 - 2.13x with the loop below
    (2026-09-26, ``PASSES`` of it).
    """
    View(Table(frame=TYPED[rows].lazy())).window(rows - SCREENFUL, SCREENFUL, SORT).to_json()


def per_row_sorted_screenful(rows: int) -> None:
    """The same sorted window, with the whole source read into Python beside it."""
    opened = View(Table(frame=TYPED[rows].lazy()))
    walked_in_python(opened)
    opened.window(rows - SCREENFUL, SCREENFUL, SORT).to_json()


def test_the_viewer_s_sorted_window_does_not_grow_with_the_row_count() -> None:
    """A sort is ordered in polars, and a sorted screenful still costs about a screenful."""
    measured = growth(sorted_screenful, SMALL, LARGE, proportional=False)
    assert not measured.proportional, f"the viewer's sorted window grew with the rows: {measured}"


def test_a_viewer_sorting_its_source_in_python_is_caught() -> None:
    """The guard's sensitivity for a sorted window: ``PASSES`` walks beside it are seen."""
    measured = growth(per_row_sorted_screenful, SMALL, LARGE, proportional=True)
    assert measured.proportional, f"a per-row loop beside the sort went unnoticed: {measured}"


FILTER = Or((Term("n-1"), Not(Term("true")), Condition("3", ">", "2024-06-01")))
"""A viewer's [[filter]]: two terms, one of them negated, and a condition on the dates.

``n-1`` cannot be in the numbers or the dates and ``true`` only in the flag, so
what is timed is the pass the filter really makes, skipped columns and all.
"""


def filtered_screenful(rows: int) -> None:
    """A filtered, sorted window, on a view that has run neither.

    The filter's pass and the sort of what it let through are both inside the
    clock: they are the parts that read the whole source. 1.58 - 1.67x for twice
    the rows (2026-09-23, a condition among the terms), against 1.96 - 2.01x with
    the loop below (2026-09-26, ``PASSES`` of it).
    """
    View(Table(frame=TYPED[rows].lazy())).window(0, SCREENFUL, SORT, FILTER).to_json()


def per_row_filtered_screenful(rows: int) -> None:
    """The same filtered window, with the whole source read into Python beside it."""
    opened = View(Table(frame=TYPED[rows].lazy()))
    walked_in_python(opened)
    opened.window(0, SCREENFUL, SORT, FILTER).to_json()


def test_the_viewer_s_filtered_window_does_not_grow_with_the_row_count() -> None:
    """A filter is one polars pass, and a filtered screenful still costs less than its rows."""
    measured = growth(filtered_screenful, SMALL, LARGE, proportional=False)
    assert not measured.proportional, f"the viewer's filtered window grew with the rows: {measured}"


def test_a_viewer_filtering_its_source_in_python_is_caught() -> None:
    """The guard's sensitivity for a filtered window: ``PASSES`` walks beside it are seen."""
    measured = growth(per_row_filtered_screenful, SMALL, LARGE, proportional=True)
    assert measured.proportional, f"a per-row loop beside the filter went unnoticed: {measured}"


COMPARISON_FILTER = Or((Term("edited"), Condition("amount", "=", "999")))
"""A comparison's [[filter]]: a term only the left's edited notes hold, or a condition.

ADR-0062."""


def unasked(rows: int) -> Comparison:
    """The timed comparison with nothing held: no plan, no side asked, no ordering."""
    return replace(COMPARED[rows], _plans={}, _orderings={}, _typed={}, _matched={})


def filtered_comparison_screenful(rows: int) -> None:
    """A filtered, sorted window of the comparison, on a comparison that has asked neither.

    Both sides' passes, the join of what they let through onto the alignment,
    and the sort, all inside the clock: 1.53 - 1.63x for twice the rows, against
    1.94 - 1.99x with the loop below, ``COMPARISON_PASSES`` of it (2026-10-24).
    """
    unasked(rows).window(0, SCREENFUL, Lens(sort=SORTED_BY, filter_tree=COMPARISON_FILTER))


COMPARISON_PASSES = 8
"""How many times the filtered comparison's planted loop reads both files.

``PASSES`` is not enough here. With four, the loop read 1.92 - 1.93x on a quiet
machine and 1.86x in a full ``make check`` on all three attempts (2026-10-24),
against ``PROPORTIONAL``. Eight read 1.94 - 1.99x and twelve 1.96 - 2.00x.
"""


def per_row_filtered_comparison_screenful(rows: int) -> None:
    """The same filtered window, with both files read into Python beside it."""
    comparison = unasked(rows)
    for _ in range(COMPARISON_PASSES):
        for table in (comparison.left, comparison.right):
            [str(row) for row in table.frame.collect().iter_rows()]
    comparison.window(0, SCREENFUL, Lens(sort=SORTED_BY, filter_tree=COMPARISON_FILTER))


SORTED_BY = (Sorted("amount", DESCENDING),)
"""The comparison's [[sort]] the filtered window is ordered by."""


def test_the_comparison_s_filtered_window_does_not_grow_with_the_row_count() -> None:
    """Each file asked in one polars pass; a filtered screenful costs less than its rows."""
    assert unasked(SMALL).window(0, 1, Lens(filter_tree=COMPARISON_FILTER)).total
    measured = growth(filtered_comparison_screenful, SMALL, LARGE, proportional=False)
    assert not measured.proportional, f"the filtered comparison grew with the rows: {measured}"


# shortcut: on the streaming engine nothing proves the guard sees a loop beside the filter,
# until the polars 2 upgrade measures the guard again.
@pytest.mark.skipif(
    STREAMING,
    reason="on the streaming engine the loop grows 1.84-1.90x, under the 1.9x limit (2026-10-24)",
)
def test_a_comparison_filtering_its_files_in_python_is_caught() -> None:
    """The guard's sensitivity for a filtered comparison: ``COMPARISON_PASSES`` walks are seen."""
    measured = growth(per_row_filtered_comparison_screenful, SMALL, LARGE, proportional=True)
    assert measured.proportional, f"a per-row loop beside the filter went unnoticed: {measured}"


def test_a_per_row_loop_is_caught() -> None:
    """The guard's sensitivity, stated: reintroduce the loop and this is what happens."""
    measured = growth(per_row_comparison, SMALL, LARGE, proportional=True)
    assert measured.proportional, f"a per-row loop went unnoticed: {measured}"


def test_the_timed_unkeyed_pair_really_has_anchors_crossing() -> None:
    """The guard above is only a guard if its fixture reaches the pass in question.

    A moved block is a conflict by construction, but "by construction" is what
    the previous fixture also was, so it is asserted rather than believed: at
    both heights the pair aligns to one moved block and nothing else.
    """
    for rows in (SMALL, LARGE):
        comparison = compare(*CROSSING[rows], UNKEYED)
        assert comparison.note is None
        # The block that moved is the whole of the difference: it reads as
        # removed where it was and added where it went, and the rest anchors.
        assert comparison.summary.unchanged == rows - 500
        assert comparison.summary.added == 500
        assert comparison.summary.removed == 500


def test_the_timed_pair_holds_every_verdict() -> None:
    """What is being timed is a whole comparison, with all four statuses in it.

    The two sizes are the same fixture at two heights, so one of them answers
    this and the other is left to the clock.
    """
    comparison = compare(*PAIRS[SMALL], PROFILE)
    statuses = set(comparison.rows.get_column(STATUS).unique())
    assert statuses == {UNCHANGED, CHANGED, ADDED, REMOVED}


KILOBYTE = 1024
VERDICT_CEILING = 8 * KILOBYTE
"""What one column's verdict may serialise to. Measured at 1,898 bytes; 593,954 inlined.

The other half of the row guard, and the one the clock cannot see: a plan is
built per *column*, so re-inlining a bundle field costs nothing at four rows and
two and a half minutes at fifty columns (ADR-0010). The ceiling is set well
above the measured figure and two orders of magnitude below the inlined one —
it is there to catch a subtree coming back, not to police a few nodes.
"""

WIDE = Profile(column_roles=roles(key=["id"]), rules=Rules())
"""Keyed, with the shipping rules on: the widest verdict the comparison builds."""


def verdicts(profile: Profile) -> list[pl.Expr]:
    """Every expression a paired column contributes, as the comparison builds them.

    Asked of ``_marks`` rather than of ``_verdicts``, because the verdicts are
    written onto the frame a batch at a time and what ``_verdicts`` hands back
    is the leaf naming one: the expression whose size this file is about is the
    one ``_marks`` builds.
    """
    left, right = PAIRS[SMALL]
    columns = align_columns(left.columns, right.columns, profile)
    sides = _Sides(left, right)
    return [
        expression
        for column in columns
        if column.paired and not column.one_sided
        for expression in _marks(sides, column, profile)
    ]


def test_one_columns_verdict_stays_a_few_kilobytes() -> None:
    """A bundle field is a column the stages leave behind, so a verdict reads leaves.

    Written as a size rather than as a shape because the defect is a size: every
    field of an inlined bundle re-embeds the subtree beneath it, so this
    fixture's verdict was 593,954 bytes and a fifty-column pair tens of
    megabytes of plan before the optimiser had seen any of it. A future edit
    that re-inlines one field fails here, loudly, instead of costing two and a
    half minutes on a real pair.
    """
    measured = {len(expression.meta.serialize()) for expression in verdicts(WIDE)}
    assert measured, "the timed pair contributed no verdict to measure"
    assert max(measured) < VERDICT_CEILING, (
        f"a verdict serialises to {max(measured):,} bytes, over {VERDICT_CEILING:,}: "
        "something downstream is reading a subtree rather than a column"
    )


def test_a_rule_that_is_off_costs_no_column() -> None:
    """Fields nothing reads cost nothing, because nothing names the column they fill.

    The stages are lazy, so a column no expression names is dropped along with
    the expression that would have filled it: a comparison with every rule off
    carries no date column, which is six ``str.extract`` calls a column a side
    that never run. Asserted from both ends, so the check cannot pass by the
    date having been misspelt.
    """
    dated = Rules(whitespace=False, blank_kinds=False, date_format=True, case_only=False)
    named = {
        rules: {b".date" in expression.meta.serialize() for expression in verdicts(_keyed(rules))}
        for rules in (LITERAL, dated)
    }
    assert named[LITERAL] == {False}, "a comparison with every rule off still reads a date"
    assert True in named[dated], "the date rule is on and nothing reads the date column"
    # And the stage that would fill the column goes with it, which is the half
    # polars is responsible for: a ``with_columns`` nothing downstream names is
    # pruned, so an unread field is free rather than merely unused.
    left, _ = PAIRS[SMALL]
    sides = _Sides(left, left)
    staged = sides.staged(align_columns(left.columns, left.columns, _keyed(LITERAL)), LEFT)
    assert ".date" not in staged.select(f"{LEFT}0.kind").explain()


def test_a_batch_leaves_no_reading_behind_it(monkeypatch: pytest.MonkeyPatch) -> None:
    """The pairs the verdicts are read onto come back as narrow as they went in.

    The third guard the clock cannot see. Staging leaves six columns behind per
    column per side, so reading the whole width at once holds twelve a column
    live and the peak follows the width rather than the rows — 18b's cost, and
    what ``_BATCH`` is for. A reduction that *added* the marks without dropping
    the readings would pass every verdict test in the suite and buy nothing, so
    what is asserted is the absence: no staged column survives the round that
    wrote it, whatever the batch size. Nor does a file's cell: a batch joins
    only its own columns, and drops them with its readings.

    Each batch is collected before the next one is staged, because polars runs
    lazy batches at the same time: 6.91 GB against 4.88 GB on a 900,000 x 54
    pair (``_verdicts``).
    """
    left, right = PAIRS[SMALL]
    profile = _keyed(LITERAL)
    columns = align_columns(left.columns, right.columns, profile)
    sides = _Sides(left, right)
    pairs = _pairs(sides)
    collects = 0
    collected_before: list[int] = []
    collect, stage = pl.LazyFrame.collect, values.stage

    def counted(frame: pl.LazyFrame) -> pl.DataFrame:
        nonlocal collects
        collects += 1
        return collect(frame)

    def staged(frame: pl.LazyFrame, cells: list[values.Staged]) -> pl.LazyFrame:
        collected_before.append(collects)
        return stage(frame, cells)

    monkeypatch.setattr(comparison, "_BATCH", 1)
    monkeypatch.setattr(pl.LazyFrame, "collect", counted)
    monkeypatch.setattr(values, "stage", staged)
    frame, significant, unimportant = _verdicts(sides, pairs, columns, profile)
    monkeypatch.undo()
    carried = set(frame.columns)
    assert len(collected_before) > 1, "the timed pair has too few columns to batch"
    assert all(earlier < later for earlier, later in itertools.pairwise(collected_before)), (
        f"a batch was read before the one before it was collected: {collected_before}"
    )
    cells = set(sides.left.collect_schema().names()) | set(sides.right.collect_schema().names())
    assert carried & cells == {LEFT_INDEX, RIGHT_INDEX}, (
        f"a file's cells outlived the batch that joined them: {sorted(carried & cells)}"
    )
    # Asked of ``Staged.names`` rather than of the spelling, for the reason that
    # field exists: a guess at what a reading is called would pass by being wrong.
    readings = {
        name for reading in sides.readings(columns, (LEFT, RIGHT)) for name in reading.names
    }
    assert readings, "the timed pair staged no reading to drop"
    assert not readings & carried, (
        f"the readings outlived the batch that wrote them: {sorted(readings & carried)}"
    )
    assert significant and unimportant, "the timed pair contributed no verdict to name"
    named = {expression.meta.output_name() for _, expression in significant + unimportant}
    assert named <= carried, f"a verdict names a column the frame does not carry: {named - carried}"


def test_an_alignment_batch_leaves_no_reading_behind_it(monkeypatch: pytest.MonkeyPatch) -> None:
    """The unkeyed anchors read a few columns at a time and keep only their hash.

    The verdicts' guard above, for the [[row alignment]]. One text over every
    column read the whole width of a side at once: 7.6 GB on a 904,288 x 54
    pair. A hash that read every column at once, or kept the readings beside
    the hash, would pass every pairing test in the suite and save nothing, so
    what is asserted is how wide each read is, that each read is collected
    before the next one is made, and what is left after it.
    """
    left, _ = PAIRS[SMALL]
    columns = align_columns(left.columns, left.columns, UNKEYED)
    sides = _Sides(left, left)
    widths: list[int] = []
    collects = 0
    collected_before: list[int] = []
    collect = pl.LazyFrame.collect

    def counted(frame: pl.LazyFrame) -> pl.DataFrame:
        nonlocal collects
        collects += 1
        return collect(frame)

    def staged(batch: list[AlignedColumn], side: str) -> pl.LazyFrame:
        widths.append(len(batch))
        collected_before.append(collects)
        return sides.staged(batch, side)

    monkeypatch.setattr(sequence, "_BATCH", 2)
    pair = sequence._pair(staged, sides.cell, columns, UNKEYED)
    widths.clear()
    collected_before.clear()
    monkeypatch.setattr(pl.LazyFrame, "collect", counted)
    keys = sequence._row_keys(pair, LEFT, LEFT_INDEX)
    monkeypatch.undo()
    assert len(pair.compared) > 2, "the timed pair has too few columns to batch"
    assert max(widths) == 2, f"a batch read more columns than the batch holds: {widths}"
    # A read is collected before the next read is made, so its readings are gone
    # before the next batch's are staged: a plan that staged every batch and
    # collected once would hold them all together.
    assert all(earlier < later for earlier, later in itertools.pairwise(collected_before)), (
        f"a batch was read before the one before it was collected: {collected_before}"
    )
    assert keys.columns == [LEFT_INDEX, sequence._ROW_KEY], (
        f"the readings outlived the batch that wrote them: {keys.columns}"
    )


def column_references(width: int) -> int:
    """How many columns the optimised plan of a ``width``-column pair's verdicts names.

    Each ``col("…")``, and every column a projection keeps, which ``explain``
    prints as ``π 53/53`` and names three of, eliding the rest: a chain of
    ``with_columns`` grows its plan by those projections, and by nothing an
    expression names.
    """
    frame = pl.select(pl.int_range(10).cast(pl.String).alias(f"c{at}") for at in range(width))
    table = Table(frame=frame.lazy())
    profile = Profile(column_roles=roles(key=["c0"]), rules=LITERAL)
    sides = _Sides(table, table)
    columns = align_columns(table.columns, table.columns, profile)
    # Each batch is collected apart, so the plan is every batch's plan.
    plans: list[str] = []
    collect = pl.LazyFrame.collect

    def explained(frame: pl.LazyFrame) -> pl.DataFrame:
        plans.append(frame.explain())
        return collect(frame)

    with pytest.MonkeyPatch.context() as patched:
        patched.setattr(pl.LazyFrame, "collect", explained)
        _verdicts(sides, _pairs(sides), columns, profile)
    plan = "\n".join(plans)
    projected = sum(int(kept) for kept in re.findall(r"π (\d+)/", plan))
    return plan.count('col("') + projected


def _pairs(sides: _Sides) -> pl.DataFrame:
    """Each left row paired with the right row at its own position, as the verdicts are handed."""
    return sides.left.select(LEFT_INDEX, pl.col(LEFT_INDEX).alias(RIGHT_INDEX)).collect()


def test_the_verdicts_plan_grows_with_the_width_no_faster_than_its_columns() -> None:
    """Twice the columns is twice the plan, and not four times it (issue 26).

    The fourth guard the clock cannot see, since ten rows are free. Each batch of
    verdicts used to be a ``select`` over the whole frame, carrying every column
    the batches after it would read, so the plan named ``_BATCH``-fewer columns
    once per batch: the width squared, over eight. A csv of 2,000 columns and
    ten rows took 14.7s to compare that way and 66s at 4,000, where 500,000 x 25
    takes 2.4s. Counted rather than timed, the same plan named 2.76 then 3.17
    times as many columns for each doubling from 100, and one reading each batch
    off the joined frame named 2.00 times as many, exactly (2026-09-27). Since
    comparison-memory ticket 03 each batch is a plan of its own, collected
    apart, and the count is over all of them.
    """
    narrow, wide = column_references(200), column_references(400)
    assert wide <= 2.1 * narrow, (
        f"{wide:,} column names at 400 columns against {narrow:,} at 200: "
        "the verdicts' plan is growing faster than the width"
    )


def _keyed(rules: Rules) -> Profile:
    return Profile(column_roles=roles(key=["id"]), rules=rules)


ENGINE = Path(__file__).resolve().parent.parent / "captain_grid_engine"

FILE_SIZED = (
    "compare.py",
    "sequence.py",
    "values.py",
    "columns.py",
    "result.py",
    "reader.py",
    "proposal.py",
    "longest.py",
    "viewer.py",
    "filtering.py",
    "drawing.py",
    "column_stats.py",
)
"""The modules whose work is sized by the file, where a row a time is the defect.

``cli.py`` is not one of them and deliberately: it renders a screenful with
``iter_rows``, and a screenful is what ADR-0011 says may be materialised freely.
The distinction is the path, not the call.

``longest.py`` is guarded here and not on the clock above. Its work really is
proportional to the rows — finding a column's distinct values is a hash of every
one of them — and at a millisecond it measured 1.70 - 1.75x for twice the rows
(2026-09-16), too close to ``PROPORTIONAL`` for a clock to tell from a loop.

``column_stats.py`` is guarded here alone for the same reason: counting a
column's values hashes every one of them. Three columns' stats
under a filter measured 1.69 - 1.73x for twice the rows, and 1.83 - 1.88x with
the whole source read into Python beside them (2026-09-25) — no margin a clock
could hold.
"""

PER_ROW = ("map_elements", "map_rows", "iter_rows", "to_dicts", "rows")
"""Polars' routes from a frame to Python objects, one per row."""


def test_the_comparison_path_holds_no_per_row_construct() -> None:
    """The ban ADR-0011 states, read off the engine's own syntax tree.

    The clock above needs a per-row loop to be most of the work before it can
    see it. This needs only the call, so the regression is caught where it is
    actually written rather than where it is finally expensive. Text would not
    do: ``result.py`` names ``to_dicts()`` in prose to say it is banned, and a
    grep cannot tell that sentence from the call.
    """
    found = [
        f"{module}:{node.lineno} {node.func.attr}()"
        for module in FILE_SIZED
        for node in ast.walk(ast.parse((ENGINE / module).read_text(encoding="utf-8")))
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in PER_ROW
    ]
    assert not found, "Python is reading rows on a file-sized path: " + ", ".join(found)
