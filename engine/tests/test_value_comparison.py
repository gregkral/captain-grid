"""Whether two cells hold the same value, and which differences are unimportant.

The corpus runs with every rule off, so that each snapshot records the engine
comparing literally. What ships has three of the four rules on, so the rules
and the numeric tolerance need a suite of their own — and so does the half of
ADR-0006 that a recorded alignment cannot settle: which differences a user gets
to call unimportant is a product decision, not a fact about the files.

Each case is one cell pair in one column, put through a real comparison, and
asserted on the verdict rather than on the token behind it.
"""

import polars as pl
import pytest
from corpus_fixtures import snapshots, tables
from polars.testing import assert_frame_equal

from captain_grid_engine import compare as comparison
from captain_grid_engine import values
from captain_grid_engine.compare import compare
from captain_grid_engine.profile import DEFAULT_EPSILON, LITERAL, Profile, Rules, roles
from captain_grid_engine.reader import Table

WHITESPACE = Rules(whitespace=True, blank_kinds=False, date_format=False, case_only=False)
BLANKS = Rules(whitespace=False, blank_kinds=True, date_format=False, case_only=False)
DATES = Rules(whitespace=False, blank_kinds=False, date_format=True, case_only=False)
CAPITALS = Rules(whitespace=False, blank_kinds=False, date_format=False, case_only=True)


def verdict(
    left: str | None,
    right: str | None,
    rules: Rules = LITERAL,
    epsilon: float = 0.0,
    key: str = "k",
) -> tuple[str, list[str], list[str]]:
    """One cell pair compared, as the status and the two lists the row names."""
    result = compare(
        _one_row(key, left),
        _one_row(key, right),
        Profile(column_roles=roles(key=["id"]), rules=rules, epsilon=epsilon),
    )
    row = result.rows.row(0, named=True)
    return row["status"], row["changed_columns"], row["minor_columns"]


def _one_row(key: str, value: str | None) -> Table:
    return Table(
        frame=pl.LazyFrame({"c0": [key], "c1": [value]}, schema={"c0": pl.String, "c1": pl.String}),
        headers=("id", "value"),
    )


@pytest.mark.parametrize(
    ("left", "right", "why"),
    [
        ("007", "7", "leading zeros are notation, not value"),
        ("1,234.50", "1234.5", "thousands separators are notation"),
        ("(5.00)", "-5", "accounting brackets are a minus sign"),
        ("1e3", "1000", "exponent notation is the same number"),
        ("TRUE", "true", "a boolean written two ways"),
        ("19.99", "19.990000000000002", "equal to fifteen significant digits"),
    ],
)
def test_one_value_written_two_ways_is_not_a_difference(left: str, right: str, why: str) -> None:
    assert verdict(left, right) == ("unchanged", [], []), why


@pytest.mark.parametrize(
    ("left", "right", "why"),
    [
        ("$12.50", "12.50", "a currency symbol is information, not notation"),
        ("12.5", "12.500000001", "a difference above the fifteenth digit is real"),
        ("2026-08-03", "2026-08-04", "different days"),
        ("Acme", "Borel", "a real edit"),
    ],
)
def test_a_real_difference_is_reported(left: str, right: str, why: str) -> None:
    assert verdict(left, right) == ("changed", ["value"], []), why


@pytest.mark.parametrize(
    ("left", "right", "rules", "why"),
    [
        ("  Acme  ", "Acme", WHITESPACE, "padding"),
        ("ACME", "Acme", CAPITALS, "capitalisation"),
        ("", None, BLANKS, "an empty cell against no cell at all"),
        ("2026-08-03", "2026-08-03T00:00:00", DATES, "one instant written two ways"),
    ],
)
def test_a_difference_the_rule_forgives_is_unimportant(
    left: str, right: str | None, rules: Rules, why: str
) -> None:
    """The row reads unchanged, and the column is still named as differing.

    Recorded whether or not it is being reported, so the count of what is being
    hidden is always available (ADR-0006). Trim the padding on the way in
    instead and the evidence is gone.
    """
    assert verdict(left, right, rules) == ("unchanged", [], ["value"]), why
    assert verdict(left, right, LITERAL) == ("changed", ["value"], []), f"{why}, rule off"


def test_a_rule_forgives_only_what_it_is_about() -> None:
    """The smallest sufficient set of rules wins, so one rule is not all of them."""
    assert verdict("  Acme  ", "acme", WHITESPACE)[0] == "changed"
    assert verdict("  Acme  ", "acme", CAPITALS)[0] == "changed"
    assert verdict("  Acme  ", "acme", Rules(whitespace=True, case_only=True))[0] == "unchanged"


def test_an_ambiguous_date_is_text_however_the_rules_are_set() -> None:
    """03/08/2026 is the 3rd of August or the 8th of March depending on who
    exported it, and a tool that guesses wrong hides a real difference."""
    assert verdict("2026-08-03", "03/08/2026", DATES)[0] == "changed"


def test_a_tolerance_settles_a_difference_below_what_anyone_displays() -> None:
    assert verdict("1.00", "1.005", epsilon=0.01) == ("unchanged", [], [])
    assert verdict("1.00", "1.005") == ("changed", ["value"], [])
    assert verdict("1.00", "1.02", epsilon=0.01) == ("changed", ["value"], [])


def test_the_default_tolerance_settles_a_wobble_and_nothing_a_user_typed() -> None:
    """A comparison nobody has configured carries ``DEFAULT_EPSILON``.

    Two numbers a spreadsheet arrived at by different routes land a few ulps
    apart and are one value to anyone reading them; a cent is not, however
    small it looks.
    """
    assert verdict("3.2", "3.2000001", epsilon=DEFAULT_EPSILON) == ("unchanged", [], [])
    assert verdict("3.2", "3.21", epsilon=DEFAULT_EPSILON) == ("changed", ["value"], [])
    assert Profile().epsilon == DEFAULT_EPSILON


def test_a_tolerance_of_zero_is_a_choice_the_profile_keeps() -> None:
    """Turning the tolerance off is exact equality, default or no default."""
    assert verdict("3.2", "3.2000001", epsilon=0.0) == ("changed", ["value"], [])


@pytest.mark.parametrize(
    ("rules", "expected"),
    [(WHITESPACE, ["unchanged"]), (LITERAL, ["removed", "added"])],
)
def test_a_padded_key_joins_only_when_the_rule_says_padding_is_nothing(
    rules: Rules, expected: list[str]
) -> None:
    """Alignment reads the rules but never the lens: two rows differing only by
    padding are the same row, whatever the user is currently being shown."""
    result = compare(
        _one_row("A-1 ", "Acme"),
        _one_row("A-1", "Acme"),
        Profile(column_roles=roles(key=["id"]), rules=rules),
    )
    assert result.rows["status"].to_list() == expected


AWKWARD = (
    "007",
    "7",
    "(5.00)",
    "-5",
    "1,234.50",
    "1234.5",
    "19.99",
    "19.990000000000002",
    "1e3",
    "-0",
    "0",
    " Acme ",
    "acme",
    "ACME",
    "TRUE",
    "false",
    "2026-08-03",
    "2026-08-03T00:00:00",
    "03/08/2026",
    "$12.50",
    "",
    "   ",
    None,
    "d:20260803000000",
    "n:7.0",
)
"""One of every case the two readings could disagree about, crossed with itself."""


def _pairs() -> pl.DataFrame:
    """Every awkward token against every other, as one two-column frame."""
    return pl.DataFrame(
        {
            "l0": [left for left in AWKWARD for _ in AWKWARD],
            "r0": [right for _ in AWKWARD for right in AWKWARD],
        },
        schema={"l0": pl.String, "r0": pl.String},
    )


def _answers(cells: tuple[values.Value, values.Value], rules: Rules, epsilon: float) -> list:
    left, right = cells
    return [
        values.same(left, right, epsilon).alias("same"),
        values.excused(left, right, rules).alias("excused"),
        values.key_token(left, rules).alias("token"),
        *(key.alias(f"sort{at}") for at, key in enumerate(values.sort_keys(left))),
    ]


@pytest.mark.parametrize("rules", [LITERAL, WHITESPACE, BLANKS, DATES, CAPITALS, Rules()])
@pytest.mark.parametrize("epsilon", [0.0, 0.01])
def test_the_staged_read_answers_exactly_what_read_answers(rules: Rules, epsilon: float) -> None:
    """The two entry points are one reading, so 625 awkward pairs cannot tell them apart.

    ``read`` inlines the whole bundle into every expression built on it and
    ``staged`` leaves a column behind per field; what a verdict, a join token or
    a sort key then says has to be the same thing, and this is where that is
    held rather than believed. The tokens are the cases the two could plausibly
    diverge on — notation, padding, capitals, blanks, stamps and the tokens the
    key itself emits.
    """
    pairs = _pairs()
    inlined = pairs.select(
        _answers((values.read(pl.col("l0")), values.read(pl.col("r0"))), rules, epsilon)
    )
    staged = [values.staged(name) for name in ("l0", "r0")]
    read = values.stage(pairs.lazy(), staged)
    assert_frame_equal(
        inlined, read.select(_answers((staged[0].value, staged[1].value), rules, epsilon)).collect()
    )


WHOLE = 1000
"""A batch wider than any file in the corpus: every column in one round."""


@pytest.mark.parametrize("batch", [1, 2, 3])
def test_a_batch_size_cannot_change_a_verdict(batch: int, monkeypatch: pytest.MonkeyPatch) -> None:
    """The verdicts are read a batch at a time, and the batch is nobody's business.

    ``_BATCH`` exists to keep the staged read's peak inside ADR-0010, and the
    thing it must never do is buy that with a different answer: no column's
    verdict reads another's, so a round of one and a round of everything have to
    agree. Asked of every pair the corpus holds, keyed where the snapshot named a
    key — which is also what puts the restaged sort under it, since the key
    columns' reading is dropped with their batch like any other.

    The sizes are small because the corpus files are narrow. A batch wider than
    the file is the baseline each is measured against, not a case of its own.
    """
    for snapshot in snapshots():
        left, right = tables(snapshot["fixture"])
        profile = Profile(column_roles=_roles(left, snapshot), rules=LITERAL)
        monkeypatch.setattr(comparison, "_BATCH", WHOLE)
        whole = compare(left, right, profile).rows
        monkeypatch.setattr(comparison, "_BATCH", batch)
        assert_frame_equal(compare(left, right, profile).rows, whole)


def _roles(left: Table, snapshot: dict) -> dict[str, str]:
    """The snapshot's own key, and one ignored column wherever there is one to spare.

    The ignored column is not decoration. An ignored column contributes one mark
    where every other column contributes two, so it is the only place a slip
    between a column and the mark naming it could go unnoticed — and without one
    the corpus would batch nothing but the two-mark case.
    """
    keys = list(snapshot.get("keyColumns") or [])
    spare = [name for name in left.columns if name not in keys]
    return roles(key=keys, ignored=spare[-1:])
