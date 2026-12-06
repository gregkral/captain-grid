"""The one open correctness question ADR-0015 left behind, asked directly.

That ADR resolves crossing [[anchor row]]s by the [[conflict site]]s between
them rather than by a longest increasing subsequence, because the conflicts are
bounded by the count of differences and a subsequence pass is bounded by the
count of rows. It closed saying the cost was validated and the correctness was
not: *what is not yet established is that resolving conflict sites gives the
same answer a true LIS would*.

The fifty unkeyed snapshots answer it for the fifty file pairs in the corpus.
This answers it as the general claim, over the shapes a corpus of ten-row
fixtures cannot contain — every crossing pattern of seven anchors, and a run of
larger random ones — by comparing what the engine keeps against plain
written-out searches over every subsequence.

ADR-0001 asks for two things of the kept anchors, in order: **as many identical
rows as possible, then as few [[orphan row]]s as possible.** Both are checked,
and the second is the one that matters: every longest increasing subsequence
satisfies the first, so a pass that only maximised length would look right here
and be badly wrong on the fixture ADR-0001 names, where every choice keeps one
anchor and only one of them lets the rows around it pair.

Unlike the rest of the suite this reads the engine's own internals, and
deliberately: the claim is about a pass, not about a verdict, and routing it
through a comparison would be asking a harder question than the one in doubt.
"""

import itertools
import random

import polars as pl

from captain_grid_engine.result import LEFT_INDEX, RIGHT_INDEX
from captain_grid_engine.sequence import _uncrossed


def longest_increasing(sequence: list[int]) -> int:
    """How long the longest increasing subsequence is, the slow obvious way."""
    best = [1] * len(sequence)
    for at, value in enumerate(sequence):
        for before in range(at):
            if sequence[before] < value and best[before] + 1 > best[at]:
                best[at] = best[before] + 1
    return max(best, default=0)


def pairs_left_over(sequence: list[int], chosen: list[int], height: int) -> int:
    """How many rows pair, given anchors at ``chosen`` positions of ``sequence``.

    The rows between two anchors are one block, and a block pairs every row it
    can: the shorter side's height. So the anchor count plus what its blocks can
    pair is what a choice of anchors is worth, and the rows left over are the
    orphans ADR-0001 asks for the fewest of.
    """
    total = len(chosen)
    walls = [(-1, -1), *[(at, sequence[at]) for at in chosen], (height, height)]
    for (left, right), (next_left, next_right) in itertools.pairwise(walls):
        total += min(next_left - left - 1, next_right - right - 1)
    return total


def best_possible(sequence: list[int]) -> tuple[int, int]:
    """The longest run of anchors and, among those, the most rows it can pair.

    Every subsequence, tried. Only affordable at the sizes below, which is the
    point of writing it out rather than reusing the engine's own reasoning.
    """
    height = len(sequence)
    best = (0, 0)
    for size in range(height + 1):
        for chosen in itertools.combinations(range(height), size):
            values = [sequence[at] for at in chosen]
            if values != sorted(values) or len(set(values)) != len(values):
                continue
            best = max(best, (size, pairs_left_over(sequence, list(chosen), height)))
    return best


def kept(sequence: list[int], height: int | None = None) -> list[int]:
    """What the engine keeps of anchors whose right-hand rows run ``sequence``."""
    height = len(sequence) if height is None else height
    anchors = pl.DataFrame(
        {LEFT_INDEX: list(range(len(sequence))), RIGHT_INDEX: sequence},
        schema={LEFT_INDEX: pl.Int64, RIGHT_INDEX: pl.Int64},
    )
    survivors, crowded = _uncrossed(anchors, (height, height))
    assert crowded == 0
    return survivors.get_column(RIGHT_INDEX).to_list()


def test_every_crossing_pattern_of_seven_anchors_is_resolved_exactly() -> None:
    """All 5,040 of them, against both constraints, by trying every subsequence.

    Seven because the check is exhaustive twice over — every order the anchors
    can cross in, and for each of those every subsequence that could have been
    kept instead. ADR-0001's second constraint is the one this is here for:
    every longest increasing subsequence satisfies the first, so a pass
    maximising length alone passes a length-only check and still strands most of
    a file.
    """
    for sequence in itertools.permutations(range(7)):
        rows = list(sequence)
        survived = kept(rows)
        assert survived == sorted(survived), rows
        chosen = [rows.index(value) for value in survived]
        length, pairs = best_possible(rows)
        assert len(survived) == length, rows
        assert pairs_left_over(rows, chosen, len(rows)) == pairs, rows


def test_larger_anchor_runs_are_resolved_exactly() -> None:
    """Shapes past what exhaustion reaches, including runs with rows left out.

    An anchor set is not a permutation: rows that failed to anchor leave holes
    in it, and a partly-sorted file leaves long settled stretches between the
    crossings. Both are the ordinary case and neither appears above.
    """
    shuffle = random.Random(0x7AB)
    for size in (40, 400):
        for disorder in (2, 10, size):
            sequence = sorted(shuffle.sample(range(size * 3), size))
            height = size * 3
            for at in range(0, size - disorder, disorder):
                window = sequence[at : at + disorder]
                shuffle.shuffle(window)
                sequence[at : at + disorder] = window
            survived = kept(sequence, height)
            assert survived == sorted(survived), (size, disorder)
            assert len(survived) == longest_increasing(sequence), (size, disorder)


def test_anchors_already_in_order_are_kept_whole() -> None:
    """The common case, and the one that must cost nothing: two files in step."""
    ascending = list(range(500))
    assert kept(ascending) == ascending
