"""Unkeyed row alignment, held to the answers recorded in the corpus.

Every snapshot that names no key column is answered here, and is the evidence
that the anchor-based algorithm of ADR-0015 and ADR-0016 holds. The suite
states answers, not mechanisms, exactly as its keyed sibling does: each
snapshot's rows are asserted against what the engine says, with no reference to
how the engine reached them (ADR-0003).

Resolving [[conflict site]]s was validated on cost and not on correctness, and
the anchors themselves are a narrower set than the dense table's — rows unique
on each side rather than every identical row — so a change to either shows here
first. If the change is right, ``make corpus-record`` records it again and the
diff is what a person reviews.
"""

import polars as pl
import pytest
from corpus_fixtures import snapshots, tables, verdicts
from polars.testing import assert_frame_equal

from captain_grid_engine import sequence
from captain_grid_engine.compare import compare
from captain_grid_engine.profile import LITERAL, Profile, Rules
from captain_grid_engine.reader import Table

UNKEYED = [snap for snap in snapshots() if not snap.get("keyColumns")]


def label(snapshot: dict) -> str:
    return snapshot["file"].removesuffix(".json")


@pytest.mark.parametrize("snapshot", UNKEYED, ids=label)
def test_the_engine_gives_the_recorded_answer(snapshot: dict) -> None:
    assert verdicts(snapshot) == snapshot["rows"], snapshot["title"]


def test_the_corpus_still_asks_the_questions_this_suite_answers() -> None:
    """The snapshots are read out of the corpus, so an empty group is silent."""
    assert UNKEYED


WHOLE = 1000
"""An alignment batch wider than any file in the corpus: every column in one hash."""


@pytest.mark.parametrize("rules", [LITERAL, Rules()], ids=["literal", "every-rule"])
@pytest.mark.parametrize("batch", [1, 2])
def test_an_alignment_batch_size_cannot_change_a_pairing(
    batch: int, rules: Rules, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The anchors are found on a hash built a batch of columns at a time.

    ``sequence._BATCH`` keeps the alignment's peak inside ADR-0010, and it must
    never buy that with a different pairing: a row's hash is over the same
    tokens in the same order whatever the batch, so two rows anchor at one size
    exactly when they anchor at another. Asked of every pair the corpus holds,
    compared with no key, and under the rules too, because the rules change the
    tokens: a padded or recased row still anchors where a rule excuses it.
    """
    for snapshot in snapshots():
        left, right = tables(snapshot["fixture"])
        profile = Profile(rules=rules)
        monkeypatch.setattr(sequence, "_BATCH", WHOLE)
        whole = compare(left, right, profile).rows
        monkeypatch.setattr(sequence, "_BATCH", batch)
        assert_frame_equal(compare(left, right, profile).rows, whole)


def test_two_files_too_unalike_to_align_say_so() -> None:
    """ADR-0010's explicit degradation, on the pair ADR-0016 says triggers it.

    Nothing in either file appears in the other, so there is no anchor to build
    on and one block holds every row of both sides. Three times as many rows on
    one side as the other leaves that block a window too wide to search, so the
    rows pair in order — and the comparison says that is what happened, rather
    than refusing the pair or working at it until the user gives up.
    """
    left = _side("left", 3_000)
    right = _side("right", 1_000)
    result = compare(left, right, Profile(rules=LITERAL, epsilon=0.0))
    assert result.note is not None
    assert "3,000 rows against 1,000" in result.note
    assert "paired in order rather than by resemblance" in result.note
    # Degraded is not wrong: every row is still accounted for, and the 2,000 rows
    # the left file has spare are still its own.
    assert result.summary.rows == 3_000
    assert result.summary.changed == 1_000
    assert result.summary.removed == 2_000


def test_an_ordinary_unkeyed_comparison_carries_no_note() -> None:
    """A note is a degradation, so a pair that aligned properly must not carry one."""
    left, right = tables("insert-and-edit")
    assert compare(left, right, Profile(rules=LITERAL, epsilon=0.0)).note is None


def test_a_pair_no_row_can_anchor_degrades_on_its_shape_and_not_its_height() -> None:
    """The thing ADR-0016 forbids, asked directly: does the same pair, taller, differ?

    No row is unique on either side, so nothing anchors however tall the pair is
    and one block holds the lot. The two files are otherwise the same bar one
    inserted row, and a pair that alike must not start degrading somewhere
    between two heights the user cannot tell apart — which is what searching the
    whole block rather than the rows an inserted row could have displaced would
    do.
    """
    notes = [
        compare(_duplicated(rows), _duplicated(rows + 1), Profile(rules=LITERAL, epsilon=0.0)).note
        for rows in (200, 2_000, 20_000, 200_000)
    ]
    assert notes == [None, None, None, None]


def _duplicated(rows: int) -> Table:
    """One file in which every row appears twice, so no row identifies itself."""
    index = pl.int_range(rows, dtype=pl.Int64)
    frame = pl.select(((index // 2) % 50).cast(pl.String).alias("c0"), pl.lit("x").alias("c1"))
    return Table(frame=frame.lazy(), headers=("id", "note"))


def _side(word: str, rows: int) -> Table:
    """One file of unique rows sharing nothing at all with the other side's."""
    index = pl.int_range(rows, dtype=pl.UInt32).cast(pl.String)
    frame = pl.select(
        (pl.lit(f"{word}-") + index).alias("c0"),
        (pl.lit(f"{word} value ") + index).alias("c1"),
    )
    return Table(frame=frame.lazy(), headers=("id", "value"))
