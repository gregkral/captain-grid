"""Proposing a key column: what qualifies, what does not, and saying that we picked it.

The proposal has to be honest in both directions. A column it names must
actually identify a row on both sides, because a wrong key does not degrade the
comparison gracefully - it pairs unrelated rows and reports differences that
never happened (ADR-0013). And when nothing qualifies it must say so rather than
fall back to "the first column", which would be that same failure with more
confidence behind it.

Being unique on both sides is only half of it. A column can be unique and filled
on each side and share not one value with the other — a per-file surrogate id, an
export stamp, a line number after rows shifted — and a key like that turns both
files entirely into orphans. So the first section is what qualifies, the second
is which qualifier wins: overlap first, then not being a row counter, then the
shape of the values, then the leftmost, which is where the older rule now lives.

These are verdicts about tables, not about the expressions that reach them, with
one exception: the last section holds the cost claims ADR-0013 rests on, because
a proposal that scans per column is a different feature at the budget size. The
walk asks about candidates a batch at a time and stops once no later column could
outrank what it holds, so those tests count collects as well as reading the key it
names — and two of them hold the answer itself steady across batch sizes, since
batching that could move the proposal would be a bug and not an optimisation.
"""

from collections.abc import Callable

import polars as pl

from captain_grid_engine import proposal as key_proposal
from captain_grid_engine.compare import compare
from captain_grid_engine.profile import CHOSEN, LITERAL, PROPOSED, Profile, roles
from captain_grid_engine.proposal import propose_key
from captain_grid_engine.reader import Table

LITERAL_PROFILE = Profile(rules=LITERAL)
"""Every rule off, so a test that is not about the rules reads its cells literally."""


def table(headers: tuple[str, ...], *rows: tuple[str | None, ...]) -> Table:
    """A table from its header text and its cells, the way a reader would hand one over.

    Positional frame names, because a file may name two columns the same thing
    and a frame may not.
    """
    frame = pl.DataFrame(
        {f"c{at}": [row[at] for row in rows] for at in range(len(headers))},
        schema={f"c{at}": pl.String for at in range(len(headers))},
    )
    return Table(frame=frame.lazy(), headers=headers)


def proposed(left: Table, right: Table, profile: Profile = LITERAL_PROFILE) -> list[str]:
    return propose_key(left, right, profile).key_columns


def uuid(at: int) -> str:
    """A distinct UUID-shaped value, which is the top of the shape ladder."""
    return f"0000ffff-aaaa-bbbb-cccc-{at:012d}"


# --- what qualifies -------------------------------------------------------


def test_proposes_the_leftmost_column_that_can_be_a_key():
    left = table(("region", "id", "name"), ("north", "1", "ann"), ("north", "2", "bob"))
    right = table(("region", "id", "name"), ("north", "2", "bob"), ("north", "1", "ann"))
    assert proposed(left, right) == ["id"]


def test_proposes_nothing_when_no_column_qualifies():
    left = table(("region", "name"), ("north", "ann"), ("north", "ann"))
    right = table(("region", "name"), ("north", "ann"), ("north", "ann"))
    assert proposed(left, right) == []


def test_a_column_unique_on_one_side_only_does_not_qualify():
    left = table(("id", "code"), ("1", "x"), ("2", "y"))
    right = table(("id", "code"), ("1", "x"), ("1", "y"))
    assert proposed(left, right) == ["code"]


def test_a_null_cell_disqualifies_a_column():
    left = table(("id", "code"), ("1", "x"), (None, "y"))
    right = table(("id", "code"), ("1", "x"), ("2", "y"))
    assert proposed(left, right) == ["code"]


def test_an_empty_cell_disqualifies_a_column():
    left = table(("id", "code"), ("1", "x"), ("", "y"))
    right = table(("id", "code"), ("1", "x"), ("2", "y"))
    assert proposed(left, right) == ["code"]


def test_a_blank_on_one_side_alone_disqualifies_a_column():
    left = table(("id", "code"), ("1", "x"), ("2", "y"))
    right = table(("id", "code"), ("1", "x"), ("", "y"))
    assert proposed(left, right) == ["code"]


def test_a_column_only_one_file_has_cannot_be_a_key():
    left = table(("id", "code"), ("1", "x"), ("1", "y"))
    right = table(("id",), ("1",), ("2",))
    assert proposed(left, right) == []


def test_a_key_column_each_file_puts_in_a_different_place_is_still_proposed():
    """The proposal runs over the pairing, so a moved column is the same column.

    Under the old positional pairing the leftmost candidate was whatever sat at
    position 1 on each side, which here is two different columns.
    """
    left = table(("id", "code"), ("1", "x"), ("2", "y"))
    right = table(("code", "id"), ("x", "1"), ("y", "2"))
    assert proposed(left, right) == ["id"]


def test_the_proposed_key_joins_a_file_that_moved_it():
    left = table(("id", "amount"), ("1", "10"), ("2", "20"))
    right = table(("amount", "id"), ("21", "2"), ("10", "1"))
    result = compare(left, right, propose_key(left, right, LITERAL_PROFILE))
    assert result.rows["status"].to_list() == ["unchanged", "changed"]


def test_an_ignored_column_is_not_a_candidate():
    left = table(("id", "code"), ("1", "x"), ("2", "y"))
    right = table(("id", "code"), ("1", "x"), ("2", "y"))
    profile = Profile(column_roles=roles(ignored=["id"]))
    assert propose_key(left, right, profile).key_columns == ["code"]


def test_values_that_are_the_same_value_written_twice_are_not_unique():
    """``007`` and ``7`` join as one key (ADR-0006), so they cannot identify two rows."""
    left = table(("id", "code"), ("007", "x"), ("7", "y"))
    right = table(("id", "code"), ("007", "x"), ("7", "y"))
    assert proposed(left, right) == ["code"]


def test_uniqueness_is_measured_the_way_the_rules_will_join():
    """With padding forgiven, ``A`` and ``A `` are one key, so the column cannot be one."""
    left = table(("id", "code"), ("A", "x"), ("A ", "y"))
    right = table(("id", "code"), ("A", "x"), ("A ", "y"))
    assert propose_key(left, right, Profile()).key_columns == ["code"]
    assert propose_key(left, right, LITERAL_PROFILE).key_columns == ["id"]


def test_duplicate_headers_are_proposed_under_the_key_that_addresses_them():
    left = table(("id", "id"), ("a", "1"), ("a", "2"))
    right = table(("id", "id"), ("a", "1"), ("a", "2"))
    assert proposed(left, right) == ["id_2"]


def test_a_pair_with_no_rows_proposes_its_leftmost_column():
    """Vacuously unique, and nothing to mis-pair — the rule needs no case of its own."""
    left = table(("id", "code"))
    right = table(("id", "code"))
    assert proposed(left, right) == ["id"]


# --- which qualifier wins -------------------------------------------------
#
# Qualifying says a column could be a key. These say which of them is one:
# overlap first, then not being a row counter, then shape, then leftmost.


def test_a_column_that_shares_nothing_with_the_other_side_is_not_proposed():
    """Unique and filled on both sides and joining nothing — every row an orphan."""
    left = table(("stamp", "code"), ("100", "x"), ("200", "y"))
    right = table(("stamp", "code"), ("300", "x"), ("400", "y"))
    assert proposed(left, right) == ["code"]


def test_a_pair_whose_only_qualifier_shares_nothing_proposes_nothing():
    """The veto is not a preference: a key that pairs no row is worse than no key."""
    left = table(("stamp",), ("100",), ("200",))
    right = table(("stamp",), ("300",), ("400",))
    assert proposed(left, right) == []


def test_a_row_counter_loses_to_a_real_identifier():
    """``1..N`` pairs everything today and mis-pairs everything after one insert."""
    left = table(("rownum", "order"), ("1", "A7"), ("2", "B3"), ("3", "C9"))
    right = table(("rownum", "order"), ("1", "B3"), ("2", "C9"), ("3", "D1"))
    assert proposed(left, right) == ["order"]


def test_a_row_counter_is_proposed_when_it_is_the_only_qualifier():
    """Demoted, not vetoed: on an append-only pair it still beats no key at all."""
    left = table(("rownum", "region"), ("1", "north"), ("2", "north"))
    right = table(("rownum", "region"), ("1", "north"), ("2", "north"))
    assert proposed(left, right) == ["rownum"]


def test_dense_integers_that_arrive_shuffled_are_data_and_not_a_counter():
    """A counter numbers rows in file order; an id that survived a sort does not."""
    left = table(("id", "label"), ("1", "a"), ("2", "b"), ("3", "c"))
    right = table(("id", "label"), ("3", "c"), ("1", "a"), ("2", "b"))
    assert proposed(left, right) == ["id"]


def test_a_uuid_beats_a_unique_text_column():
    left = table(("label", "id"), ("alpha", uuid(1)), ("beta", uuid(2)))
    assert proposed(left, left) == ["id"]


def test_a_gapless_primary_key_beats_a_column_of_amounts():
    """Stepping over a counter must never mean keying an export on its money."""
    rows = [(str(at + 1), f"{at * 7 + 1}.50") for at in range(10)]
    left = table(("order_id", "total"), *rows)
    right = table(("order_id", "total"), *[(at, total) for at, total in rows])
    assert proposed(left, right) == ["order_id"]


def test_two_adjacent_numbers_are_not_evidence_of_a_counter():
    """A short extract keeps its id, rather than losing it to whatever sits beside it."""
    left = table(("id", "note"), ("7", "alpha"), ("8", "beta"))
    assert proposed(left, left) == ["id"]


def test_an_integer_beats_a_date():
    """A stamp identifies an export or an event; it does not identify a row."""
    left = table(("when", "num"), ("2026-01-01", "10"), ("2026-01-02", "20"))
    assert proposed(left, left) == ["num"]


def test_the_column_that_pairs_more_of_the_file_wins():
    left = table(("sparse", "solid"), ("a1", "d1"), ("a2", "d2"), ("a3", "d3"), ("a4", "d4"))
    right = table(("sparse", "solid"), ("z1", "d1"), ("z2", "d2"), ("z3", "d3"), ("a4", "d4"))
    assert proposed(left, right) == ["solid"]


def test_a_weak_column_is_still_proposed_when_it_is_the_only_qualifier():
    """The band orders the qualifiers; it is never the reason there are none."""
    rows = [("a1", "north"), ("a2", "north"), ("a3", "north"), ("a4", "north")]
    left = table(("sparse", "region"), *rows)
    right = table(("sparse", "region"), *[("z" + a[1:], b) for a, b in rows[:3]], rows[3])
    assert proposed(left, right) == ["sparse"]


# --- saying that we picked it --------------------------------------------


def test_the_result_says_the_key_was_proposed():
    left = table(("id",), ("1",), ("2",))
    right = table(("id",), ("1",), ("2",))
    proposal = propose_key(left, right, LITERAL_PROFILE)
    assert proposal.key_origin == PROPOSED
    assert proposal.key_proposed


def test_a_profile_a_person_built_says_chosen():
    profile = Profile(column_roles=roles(key=["id"]))
    assert profile.key_origin == CHOSEN
    assert not profile.key_proposed


def test_proposing_nothing_is_not_a_proposed_key():
    left = table(("name",), ("ann",), ("ann",))
    right = table(("name",), ("ann",), ("ann",))
    assert not propose_key(left, right, LITERAL_PROFILE).key_proposed


def test_the_rest_of_the_profile_is_carried_through():
    left = table(("id", "note"), ("1", "x"), ("2", "y"))
    right = table(("id", "note"), ("1", "x"), ("2", "y"))
    profile = Profile(column_roles=roles(ignored=["note"]), epsilon=0.5, order_spine="key")
    proposal = propose_key(left, right, profile)
    assert proposal.key_columns == ["id"]
    assert proposal.ignored_columns == ["note"]
    assert proposal.epsilon == 0.5
    assert proposal.order_spine == "key"


def test_a_key_the_user_named_is_left_alone():
    """The proposal never runs again over a profile a human has touched (ADR-0013)."""
    left = table(("id", "code"), ("1", "x"), ("2", "y"))
    right = table(("id", "code"), ("1", "x"), ("2", "y"))
    profile = Profile(column_roles=roles(key=["code"]))
    proposal = propose_key(left, right, profile)
    assert proposal.key_columns == ["code"]
    assert proposal.key_origin == CHOSEN


def test_a_key_the_user_named_survives_a_pair_where_nothing_would_qualify():
    """Proposing nothing must never be a way of taking somebody's key away."""
    left = table(("id",), ("1",), ("1",))
    right = table(("id",), ("1",), ("1",))
    profile = Profile(column_roles=roles(key=["id"]))
    proposal = propose_key(left, right, profile)
    assert proposal.key_columns == ["id"]
    assert proposal.key_origin == CHOSEN


# --- it is a key the comparison can actually use --------------------------


def test_the_proposal_drives_a_comparison_without_further_configuration():
    left = table(("id", "amount"), ("1", "10"), ("2", "20"))
    right = table(("id", "amount"), ("2", "21"), ("1", "10"))
    result = compare(left, right, propose_key(left, right, LITERAL_PROFILE))
    assert result.rows["status"].to_list() == ["unchanged", "changed"]


# --- the cost claim -------------------------------------------------------


def counting_collects(monkeypatch) -> Callable[[], int]:
    """How many times the proposal has collected, so a pass per column is visible.

    Both shapes of collect, because the overlap pass gathers every candidate's
    join in one ``pl.collect_all`` and a count that could not see it would call
    a scan per column free.
    """
    collects = 0
    collect, collect_all = pl.LazyFrame.collect, pl.collect_all

    def counted(self, *args, **kwargs):
        nonlocal collects
        collects += 1
        return collect(self, *args, **kwargs)

    def gathered(*args, **kwargs):
        nonlocal collects
        collects += 1
        return collect_all(*args, **kwargs)

    monkeypatch.setattr(pl.LazyFrame, "collect", counted)
    monkeypatch.setattr(key_proposal.pl, "collect_all", gathered)
    return lambda: collects


def rounds(reaching: int) -> int:
    """Collects a walk that has to reach column ``reaching`` costs, two sides a round.

    Derived from ``_BATCH`` rather than written out, so retuning the batch size
    reads as the knob moving and not as a correctness regression.
    """
    return 2 * -(-reaching // key_proposal._BATCH)


def wide(width: int, unique_at: int | None) -> Table:
    """A ``width``-column table, every column repeating except the one named.

    The unique column holds UUIDs, because only a strongly overlapping UUID
    settles the walk — anything further down the shape ladder could still be
    outranked by a column the walk has not reached. These tests are about where
    the walk stops when it can stop;
    ``test_a_walk_that_cannot_settle_asks_about_every_column`` is the other half.
    """
    headers = tuple(f"c{at}" for at in range(width))
    rows = [
        tuple(uuid(row) if at == unique_at else "same" for at in range(width)) for row in range(50)
    ]
    return table(headers, *rows)


def test_a_key_at_the_left_edge_costs_one_pass_a_side(monkeypatch):
    """The usual file, and what ADR-0013's 50 ms buys: one round, the rest of the file unasked."""
    collects = counting_collects(monkeypatch)
    left = wide(50, unique_at=1)
    assert proposed(left, left) == ["c1"]
    assert collects() == 3  # one qualifying round a side, and one overlap gather


def test_a_key_further_right_is_still_found_and_is_still_the_leftmost(monkeypatch):
    """Past the first batch, so the walk has to keep going — and stop when it arrives."""
    collects = counting_collects(monkeypatch)
    left = wide(50, unique_at=20)
    assert proposed(left, left) == ["c20"]
    # And the thirty columns past it go unasked. One gather, in the round that
    # turned up the only qualifier — the rounds before it had nothing to join.
    assert collects() == rounds(reaching=21) + 1


def test_a_walk_that_cannot_settle_asks_about_every_column(monkeypatch):
    """Ranking is a comparison, so a candidate that is merely good buys no shortcut.

    A unique text column at the left edge is proposable and could still lose to
    a UUID at column forty, and a walk that stopped at it would make the key
    depend on where the batch boundary fell.
    """
    collects = counting_collects(monkeypatch)
    headers = tuple(f"c{at}" for at in range(24))
    rows = [tuple(f"id{row}" if at == 1 else "same" for at in range(24)) for row in range(50)]
    left = table(headers, *rows)
    assert proposed(left, left) == ["c1"]
    assert collects() == rounds(reaching=24) + 1


def test_nothing_qualifying_asks_about_every_column(monkeypatch):
    """No key is a verdict on the whole file, so the whole file has to be asked about."""
    collects = counting_collects(monkeypatch)
    left = wide(24, unique_at=None)
    assert proposed(left, left) == []
    assert collects() == rounds(reaching=24)  # every column, which is the whole file


def test_batching_proposes_what_asking_about_everything_proposes(monkeypatch):
    """The answer is the leftmost qualifying column at every batch size, or there is a bug."""
    left = wide(30, unique_at=17)
    monkeypatch.setattr(key_proposal, "_BATCH", 1)
    assert proposed(left, left) == ["c17"]
    monkeypatch.setattr(key_proposal, "_BATCH", 1000)
    assert proposed(left, left) == ["c17"]


def test_batching_ranks_what_ranking_everything_at_once_ranks(monkeypatch):
    """A candidate held from an early round still loses to a better one three rounds later."""
    left = table(
        ("rownum", "pad", "pad", "pad", "pad", "pad", "pad", "pad", "pad", "order"),
        *(("1", *["p"] * 8, "A7"), ("2", *["p"] * 8, "B3"), ("3", *["p"] * 8, "C9")),
    )
    right = table(
        ("rownum", "pad", "pad", "pad", "pad", "pad", "pad", "pad", "pad", "order"),
        *(("1", *["p"] * 8, "B3"), ("2", *["p"] * 8, "C9"), ("3", *["p"] * 8, "D1")),
    )
    for batch in (1, 3, 8, 1000):
        monkeypatch.setattr(key_proposal, "_BATCH", batch)
        assert proposed(left, right) == ["order"]


def test_a_uuid_past_the_batch_boundary_beats_text_before_it(monkeypatch):
    """Unique free text is proposable and never settles, so the walk reads past it."""
    headers = ("notes", *[f"pad{at}" for at in range(7)], "order_uuid")
    left = table(headers, *((f"note {row}", *["p"] * 7, uuid(row)) for row in range(5)))
    for batch in (1, 3, 8, 1000):
        monkeypatch.setattr(key_proposal, "_BATCH", batch)
        assert proposed(left, left) == ["order_uuid"]


def test_the_leftmost_settled_column_wins_at_every_batch_size(monkeypatch):
    """The one place the rank is not a total order, and it must still be predictable.

    A strongly overlapping integer id settles where it stands, so a UUID eight
    columns to its right does not displace it — and that answer is the same
    whether the two were asked about together or four rounds apart.
    """
    headers = ("intid", *[f"pad{at}" for at in range(7)], "order_uuid")
    left = table(headers, *((str(row * 3 + 40), *["p"] * 7, uuid(row)) for row in range(5)))
    for batch in (1, 3, 8, 1000):
        monkeypatch.setattr(key_proposal, "_BATCH", batch)
        assert proposed(left, left) == ["intid"]
