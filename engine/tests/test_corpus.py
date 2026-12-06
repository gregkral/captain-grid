"""The corpus is readable from Python, and nothing was lost getting it here.

The snapshots in ``corpus/snapshots`` are language-neutral JSON, and their
inputs are the JavaScript closures in ``corpus/fixtures.mjs``, exported to
``corpus/tables``. That export is what lets the Python engine be held to the
corpus (ADR-0003, ADR-0011).

Nothing here compares tables. What it asserts is that the export arrived
intact: every question has its inputs, the inputs are shaped like tables, and
the two values that a careless round trip would silently destroy did not get
destroyed.

``corpus/tables.test.mjs`` guards the other direction, failing if the
committed files drift from the generator that produced them.
"""

import json
import unicodedata
from pathlib import Path

import pytest

CORPUS = Path(__file__).parent / "corpus"
TABLES = CORPUS / "tables"
SNAPSHOTS = CORPUS / "snapshots"

FIXTURE_IDS = sorted(p.stem for p in TABLES.glob("*.json"))


def load(fixture_id: str) -> dict:
    return json.loads((TABLES / f"{fixture_id}.json").read_text(encoding="utf-8"))


def test_every_fixture_has_a_snapshot_and_every_snapshot_has_its_tables() -> None:
    """A snapshot naming a fixture with no tables is a question with no input,
    and a fixture with no snapshot is a question nobody holds the engine to.

    The count of either is not pinned: adding a fixture is a supported thing to
    do, and ``make corpus-record`` exports its tables and records its snapshot.
    """
    snapshots = sorted(SNAPSHOTS.glob("*.json"))
    assert FIXTURE_IDS
    asked_about = {json.loads(p.read_text(encoding="utf-8"))["fixture"] for p in snapshots}
    assert asked_about == set(FIXTURE_IDS)


@pytest.mark.parametrize("fixture_id", FIXTURE_IDS)
def test_both_sides_are_rectangular(fixture_id: str) -> None:
    table = load(fixture_id)
    assert table["fixture"] == fixture_id
    for side in ("left", "right"):
        columns = table[side]["columns"]
        assert columns, f"{fixture_id}.{side} has no columns"
        assert all(isinstance(name, str) for name in columns)
        for index, row in enumerate(table[side]["rows"]):
            assert len(row) == len(columns), f"{fixture_id}.{side} row {index}"


@pytest.mark.parametrize("fixture_id", FIXTURE_IDS)
def test_every_cell_is_a_json_scalar(fixture_id: str) -> None:
    """Text, a number, or a blank. ADR-0017 has the reader hand text to the
    comparison, so whatever a consumer does with these, it starts from one of
    three kinds and never from a nested structure."""
    table = load(fixture_id)
    for side in ("left", "right"):
        for row in table[side]["rows"]:
            for cell in row:
                assert cell is None or isinstance(cell, (str, int, float)), repr(cell)


def test_an_exact_double_survives_the_round_trip() -> None:
    """``float-precision`` exists to ask whether a difference below what anyone
    displays is a difference. The question only survives if the digits do: if
    the export rounded ``19.990000000000002`` to ``19.99`` the fixture would
    quietly become a test that two identical numbers are identical."""
    table = load("float-precision")
    assert table["left"]["rows"][0][1] == 19.99
    assert table["right"]["rows"][0][1] == 19.990000000000002
    assert table["left"]["rows"][0][1] != table["right"]["rows"][0][1]
    assert table["right"]["rows"][1][2] == 0.1 + 0.2


def test_the_two_unicode_normalisations_stay_apart() -> None:
    """``unicode-normalisation`` asks what to do about a name composed two
    ways. Any normalising step on the way through JSON would answer it by
    accident, and the corpus would record a verdict on a case it no longer
    contains."""
    table = load("unicode-normalisation")
    composed = table["left"]["rows"][0][1]
    decomposed = table["right"]["rows"][0][1]
    assert composed == "Caf\u00e9 Noir"  # NFC: e-acute as one code point
    assert decomposed == "Cafe\u0301 Noir"  # NFD: e, then a combining acute
    assert composed != decomposed
    assert unicodedata.normalize("NFC", decomposed) == composed
