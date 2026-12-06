"""The [[status switch]]es: a [[lens]] that shows the rows of the statuses that are on.

A comparison's bar has one switch for each row status. The lens carries the
set of statuses that are on, and every other row collapses into a
[[collapsed run]] whose marker counts its rows by status. The [[difference
cursor]] stops only at the shown rows whose status is not unchanged. So
everything here is asked through the lens: which rows show, what each run
holds, and where the cursor stops.
"""

from itertools import combinations

import polars as pl
import pytest

from captain_grid_engine.compare import compare
from captain_grid_engine.filtering import Term
from captain_grid_engine.profile import LITERAL, Profile, roles
from captain_grid_engine.reader import Table
from captain_grid_engine.result import (
    ADDED,
    CHANGED,
    COLLAPSED_STATUSES,
    DESCENDING,
    DIFFERENCES,
    NEXT,
    PREVIOUS,
    REMOVED,
    STATUSES,
    UNCHANGED,
    WHOLE_FILE,
    Filtered,
    Lens,
    Sorted,
)

PROFILE = Profile(column_roles=roles(key=["id"]), rules=LITERAL)


def table(*rows: tuple[str, str]) -> Table:
    frame = pl.DataFrame(
        {"c0": [row[0] for row in rows], "c1": [row[1] for row in rows]},
        schema={"c0": pl.String, "c1": pl.String},
    )
    return Table(frame=frame.lazy(), headers=("id", "a"))


def pair():
    """Eight rows: 2 and 6 changed, 5 removed, 8 added, and the rest unchanged."""
    left = table(*((str(at), f"a{at}") for at in range(8)))
    right = table(
        *((str(at), f"a{at}x" if at in (2, 6) else f"a{at}") for at in (0, 1, 2, 3, 4, 6, 7, 8))
    )
    return compare(left, right, PROFILE)


STATUS_OF = {"2": CHANGED, "6": CHANGED, "5": REMOVED, "8": ADDED}


def key_of(comparison, name: str) -> str:
    return next(column.key for column in comparison.columns if column.name == name)


def on(*statuses: str, **given) -> Lens:
    return Lens(statuses=frozenset(statuses), **given)


def entries(comparison, lens: Lens) -> list[str | dict[str, int]]:
    """What a lens shows: each row's id, and each marker's count by status."""
    key = key_of(comparison, "id")
    frame = comparison.window(start=0, count=100, lens=lens).frame
    said = frame.select(
        pl.coalesce(pl.col("l:" + key).replace("", None), pl.col("r:" + key)).alias("id"),
        pl.col(COLLAPSED_STATUSES),
    ).to_dicts()
    return [
        entry["id"]
        if entry[COLLAPSED_STATUSES] is None
        else {status: n for status, n in entry[COLLAPSED_STATUSES].items() if n is not None}
        for entry in said
    ]


def ids(comparison, lens: Lens) -> list[str]:
    return [entry for entry in entries(comparison, lens) if isinstance(entry, str)]


def stops(comparison, lens: Lens) -> list[int]:
    """Every position the cursor stops at, walked forward from the top."""
    found, at = [], comparison.seek(-1, NEXT, lens)
    while at is not None:
        found.append(at)
        at = comparison.seek(at, NEXT, lens)
    return found


def test_the_default_statuses_show_the_differences():
    comparison = pair()
    assert ids(comparison, DIFFERENCES) == ["2", "5", "6", "8"]


def test_all_four_statuses_show_every_row_and_collapse_nothing():
    comparison = pair()
    assert entries(comparison, WHOLE_FILE) == [str(at) for at in range(9)]


@pytest.mark.parametrize(
    "statuses",
    [set(chosen) for size in range(len(STATUSES) + 1) for chosen in combinations(STATUSES, size)],
)
def test_each_set_of_statuses_shows_its_rows_and_collapses_the_rest(statuses):
    comparison = pair()
    every = [str(at) for at in range(9)]
    assert ids(comparison, on(*statuses)) == [
        at for at in every if STATUS_OF.get(at, UNCHANGED) in statuses
    ]
    counted: dict[str, int] = {}
    for entry in entries(comparison, on(*statuses)):
        if isinstance(entry, dict):
            for status, n in entry.items():
                counted[status] = counted.get(status, 0) + n
    hidden = [STATUS_OF.get(at, UNCHANGED) for at in every]
    assert counted == {
        status: hidden.count(status) for status in STATUSES if status not in statuses
    }


def test_with_no_status_on_the_whole_file_is_one_run():
    comparison = pair()
    assert entries(comparison, on()) == [{CHANGED: 2, ADDED: 1, REMOVED: 1, UNCHANGED: 5}]
    assert comparison.window(start=0, count=100, lens=on()).frame["collapsed_rows"].to_list() == [9]


def test_a_run_counts_only_the_statuses_it_holds():
    comparison = pair()
    assert entries(comparison, on(CHANGED, ADDED)) == [
        {UNCHANGED: 2},
        "2",
        {UNCHANGED: 2, REMOVED: 1},
        "6",
        {UNCHANGED: 1},
        "8",
    ]


def test_a_run_counts_its_rows_by_status_under_a_sort():
    comparison = pair()
    lens = on(CHANGED, sort=(Sorted(key_of(comparison, "id"), DESCENDING),))
    assert entries(comparison, lens) == [
        {ADDED: 1, UNCHANGED: 1},
        "6",
        {REMOVED: 1, UNCHANGED: 2},
        "2",
        {UNCHANGED: 2},
    ]


def test_a_real_row_carries_no_run_counts():
    comparison = pair()
    frame = comparison.window(start=0, count=100, lens=WHOLE_FILE).frame
    assert frame[COLLAPSED_STATUSES].null_count() == frame.height


def test_the_cursor_stops_only_at_the_shown_rows_that_differ():
    comparison = pair()
    assert stops(comparison, WHOLE_FILE) == [2, 5, 6, 8]
    lens = on(REMOVED, UNCHANGED)
    shown = entries(comparison, lens)
    assert [shown[at] for at in stops(comparison, lens)] == ["5"]
    assert comparison.tally(100, lens) == (1, 1)


def test_with_unchanged_alone_the_cursor_has_nowhere_to_stop():
    comparison = pair()
    lens = on(UNCHANGED)
    assert comparison.seek(-1, NEXT, lens) is None
    assert comparison.seek(100, PREVIOUS, lens) is None
    assert comparison.tally(100, lens) == (0, 0)


def test_the_cursor_stops_at_each_shown_difference_in_order():
    comparison = pair()
    lens = on(CHANGED, ADDED)
    shown = entries(comparison, lens)
    assert [shown[at] for at in stops(comparison, lens)] == ["2", "6", "8"]
    assert comparison.tally(stops(comparison, lens)[1], lens) == (1, 3)


def test_a_row_of_a_status_that_is_off_locates_to_its_run():
    comparison = pair()
    lens = on(CHANGED)
    shown = entries(comparison, lens)
    assert shown[comparison.locate(5, lens)] == {UNCHANGED: 2, REMOVED: 1}


def test_context_rows_are_unchanged_rows_beside_a_stop():
    comparison = pair()
    assert ids(comparison, on(ADDED, context=1)) == ["7", "8"]
    assert ids(comparison, on(CHANGED, context=1)) == ["1", "2", "3", "6", "7"]


def test_a_column_count_shows_its_rows_alone_whatever_the_switches():
    """An orphan row is in no column's count, so no switch adds one (ADR-0012)."""
    comparison = pair()
    counted = (Filtered(key_of(comparison, "a"), CHANGED),)
    for statuses in (
        DIFFERENCES.statuses,
        WHOLE_FILE.statuses,
        frozenset({ADDED}),
        frozenset({CHANGED, UNCHANGED}),
    ):
        lens = Lens(statuses=statuses, filter=counted)
        assert ids(comparison, lens) == ["2", "6"]
        assert len(stops(comparison, lens)) == 2


def test_a_filter_in_force_and_a_column_count_show_the_counted_rows_and_no_orphan():
    """Under a filter a column count still shows only the rows it counts."""
    comparison = pair()
    counted = (Filtered(key_of(comparison, "a"), CHANGED),)
    lens = on(CHANGED, filter=counted, filter_tree=Term("a"))
    assert ids(comparison, lens) == ["2", "6"]
    assert len(stops(comparison, lens)) == 2


def test_a_filter_in_force_puts_the_statuses_aside():
    comparison = pair()
    lens = on(ADDED, filter_tree=Term("a"))
    assert ids(comparison, lens) == [str(at) for at in range(9)]
    assert len(stops(comparison, lens)) == 4


def test_the_map_ignores_the_statuses():
    comparison = pair()
    before = comparison.map(4)
    comparison.window(start=0, count=10, lens=on(UNCHANGED))
    assert comparison.map(4) == before


def test_a_lens_names_only_the_four_statuses():
    with pytest.raises(ValueError, match="sideways"):
        on("sideways")
