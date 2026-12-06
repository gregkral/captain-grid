"""Keyed row alignment, held to the answers recorded in the corpus.

Every snapshot that names a key column is answered here, and the unkeyed ones in
``test_unkeyed_alignment.py``. The suite states answers, not mechanisms: each
snapshot's rows — status, changed columns and the cells of each side — are
asserted against what the engine says, with no reference to how the engine
reached them (ADR-0003).

A snapshot that no longer matches is a change in behaviour. If the change is
right, ``make corpus-record`` records it again and the diff is what a person
reviews.
"""

import json

import pytest
from corpus_fixtures import snapshots, verdicts

KEYED = [snap for snap in snapshots() if snap.get("keyColumns")]


def label(snapshot: dict) -> str:
    return snapshot["file"].removesuffix(".json")


@pytest.mark.parametrize("snapshot", KEYED, ids=label)
def test_the_engine_gives_the_recorded_answer(snapshot: dict) -> None:
    assert verdicts(snapshot) == snapshot["rows"], snapshot["title"]


@pytest.mark.parametrize("snapshot", KEYED, ids=label)
def test_the_key_order_spine_only_reorders_the_rows(snapshot: dict) -> None:
    """ADR-0007: under a key, the order spine moves rows and changes no row's answer.

    A row that gets another status or other changed columns when the rows follow
    the key would be a real difference hiding behind a change of order.
    """
    by_key = verdicts(snapshot, order_spine="key")
    assert sorted(map(json.dumps, by_key)) == sorted(map(json.dumps, snapshot["rows"]))


def test_the_corpus_still_asks_the_questions_this_suite_answers() -> None:
    """The snapshots are read out of the corpus, so an empty group is silent."""
    assert KEYED
