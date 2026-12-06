"""The sort: a [[lens]] that orders the rows by one or more columns (25b).

A sort reorders what the user is shown and never re-pairs a row, so everything
here is asked of a finished comparison: a window, a seek and a locate through a
lens that carries a sort, against the same comparison asked without one.

The ordering is the engine's because the view only ever holds a [[window]]. So
what is held here is what the view cannot check for itself: that values sort by
their [[inferred type]], that blanks go last both ways, that a right-only row
sorts on its own value, and that the differences lens, the cursor and
``locate`` all speak in the sorted order.
"""

import polars as pl
import pytest

from captain_grid_engine import result
from captain_grid_engine.compare import compare
from captain_grid_engine.profile import LITERAL, Profile, roles
from captain_grid_engine.reader import Table
from captain_grid_engine.result import (
    ASCENDING,
    DESCENDING,
    DIFFERENCES,
    NEXT,
    PREVIOUS,
    WHOLE_FILE,
    Lens,
    Sorted,
)

KEYED = Profile(column_roles=roles(key=["id"]), rules=LITERAL)


def table(headers: tuple[str, ...], *rows: tuple[str | None, ...]) -> Table:
    frame = pl.DataFrame(
        {f"c{at}": [row[at] for row in rows] for at in range(len(headers))},
        schema={f"c{at}": pl.String for at in range(len(headers))},
    )
    return Table(frame=frame.lazy(), headers=headers)


def by(*keys: tuple[str, str], differences: bool = False, context: int = 3) -> Lens:
    """A lens sorted by ``(column, direction)`` pairs, in priority order.

    The whole file, or the differences where ``differences`` asks for them.
    """
    return Lens(
        statuses=(DIFFERENCES if differences else WHOLE_FILE).statuses,
        context=context,
        sort=tuple(Sorted(column, direction) for column, direction in keys),
    )


def cells(comparison, lens: Lens, column: str, side: str = "l") -> list[str]:
    window = comparison.window(start=0, count=100, lens=lens)
    return window.frame.get_column(f"{side}:{column}").to_list()


def column(comparison, lens: Lens, name: str) -> list:
    return comparison.window(start=0, count=100, lens=lens).frame.get_column(name).to_list()


def same_both_sides(headers: tuple[str, ...], *rows: tuple[str | None, ...]):
    return compare(table(headers, *rows), table(headers, *rows), KEYED)


# --- what order the rows come in --------------------------------------------


def test_numbers_sort_by_value_and_not_as_text():
    comparison = same_both_sides(("id", "n"), ("1", "10"), ("2", "9"), ("3", "100"), ("4", "-2"))
    assert cells(comparison, by(("n", ASCENDING)), "n") == ["-2", "9", "10", "100"]


def test_descending_reverses_the_values():
    comparison = same_both_sides(("id", "n"), ("1", "10"), ("2", "9"), ("3", "100"))
    assert cells(comparison, by(("n", DESCENDING)), "n") == ["100", "10", "9"]


def test_blanks_sort_last_in_both_directions():
    comparison = same_both_sides(
        ("id", "n"), ("1", ""), ("2", "5"), ("3", None), ("4", "1"), ("5", "  ")
    )
    assert cells(comparison, by(("n", ASCENDING)), "id") == ["4", "2", "1", "3", "5"]
    assert cells(comparison, by(("n", DESCENDING)), "id") == ["2", "4", "1", "3", "5"]


def test_dates_sort_by_the_instant_they_name():
    comparison = same_both_sides(
        ("id", "d"),
        ("1", "2024-03-01"),
        ("2", "2023-12-31T23:59:00"),
        ("3", "2024-03-01 08:00"),
    )
    assert cells(comparison, by(("d", ASCENDING)), "id") == ["2", "1", "3"]


def test_text_sorts_as_text():
    comparison = same_both_sides(("id", "t"), ("1", "pear"), ("2", "apple"), ("3", "fig"))
    assert cells(comparison, by(("t", ASCENDING)), "t") == ["apple", "fig", "pear"]


def test_ties_keep_the_unsorted_order():
    comparison = same_both_sides(
        ("id", "g"), ("1", "b"), ("2", "a"), ("3", "b"), ("4", "a"), ("5", "b")
    )
    assert cells(comparison, by(("g", ASCENDING)), "id") == ["2", "4", "1", "3", "5"]
    assert cells(comparison, by(("g", DESCENDING)), "id") == ["1", "3", "5", "2", "4"]


def test_a_second_column_orders_the_ties_of_the_first():
    comparison = same_both_sides(
        ("id", "g", "n"), ("1", "b", "2"), ("2", "a", "9"), ("3", "b", "1"), ("4", "a", "10")
    )
    lens = by(("g", ASCENDING), ("n", DESCENDING))
    assert cells(comparison, lens, "id") == ["4", "2", "1", "3"]


def test_a_row_sorts_on_its_left_value_and_a_right_only_row_on_its_right():
    """Right-only rows interleave under a sort rather than gathering at the end."""
    left = table(("id", "n"), ("1", "30"), ("2", "10"))
    right = table(("id", "n"), ("1", "5"), ("2", "10"), ("3", "20"))
    comparison = compare(left, right, KEYED)
    assert column(comparison, WHOLE_FILE, "status") == ["changed", "unchanged", "added"]
    assert cells(comparison, by(("n", ASCENDING)), "id", "r") == ["2", "3", "1"]


def test_an_unsorted_lens_is_the_alignment_order():
    comparison = same_both_sides(("id", "n"), ("1", "3"), ("2", "1"), ("3", "2"))
    window = comparison.window(start=0, count=3, lens=WHOLE_FILE)
    assert window.frame.get_column("sorted_index").to_list() == [0, 1, 2]
    assert window.frame.get_column("alignment_index").to_list() == [0, 1, 2]


def test_a_sorted_row_carries_its_alignment_index_and_its_sorted_index():
    comparison = same_both_sides(("id", "n"), ("1", "3"), ("2", "1"), ("3", "2"))
    lens = by(("n", ASCENDING))
    assert column(comparison, lens, "alignment_index") == [1, 2, 0]
    assert column(comparison, lens, "sorted_index") == [0, 1, 2]
    assert column(comparison, lens, "position") == [0, 1, 2]


def test_a_column_nobody_has_is_not_a_sort():
    comparison = same_both_sides(("id", "n"), ("1", "3"))
    with pytest.raises(ValueError, match="no column"):
        comparison.window(start=0, count=1, lens=by(("nope", ASCENDING)))


def test_a_direction_nobody_has_is_not_a_sort():
    with pytest.raises(ValueError, match="direction"):
        Sorted("n", "sideways")


# --- a sort is a lens --------------------------------------------------------


def ladder():
    """Ten keyed rows whose ``n`` runs against the key, differing at ids 2 and 7."""
    headers = ("id", "n", "name")
    left = table(headers, *((str(at), str(10 - at), f"n{at}") for at in range(10)))
    right = table(
        headers,
        *((str(at), str(10 - at), f"n{at}x" if at in (2, 7) else f"n{at}") for at in range(10)),
    )
    return compare(left, right, KEYED)


def test_a_sort_never_changes_which_rows_are_paired():
    comparison = ladder()
    pairs = set(
        comparison.window(start=0, count=100, lens=WHOLE_FILE)
        .frame.select("alignment_index", "status")
        .iter_rows()
    )
    sorted_pairs = set(
        comparison.window(start=0, count=100, lens=by(("n", ASCENDING)))
        .frame.select("alignment_index", "status")
        .iter_rows()
    )
    assert pairs == sorted_pairs
    assert comparison.summary.changed == 2


def test_the_differences_lens_collapses_runs_of_the_sorted_order():
    comparison = ladder()
    lens = by(("n", ASCENDING), differences=True, context=0)
    # Sorted by n ascending the ids run 9..0, so id 7 comes before id 2.
    assert column(comparison, lens, "collapsed_rows") == [2, None, 4, None, 2]
    assert cells(comparison, lens, "id") == ["", "7", "", "2", ""]
    assert column(comparison, lens, "sorted_index") == [0, 2, 3, 7, 8]
    assert column(comparison, lens, "alignment_index") == [9, 7, 6, 2, 1]


def test_seek_walks_the_sorted_order():
    comparison = ladder()
    lens = by(("n", ASCENDING), differences=True, context=0)
    first = comparison.seek(-1, NEXT, lens)
    second = comparison.seek(first, NEXT, lens)
    assert (first, second) == (1, 3)
    assert comparison.seek(second, NEXT, lens) is None
    assert comparison.seek(second, PREVIOUS, lens) == first


def test_locate_answers_in_the_sorted_order():
    comparison = ladder()
    assert comparison.locate(7, by(("n", ASCENDING))) == 2
    lens = by(("n", ASCENDING), differences=True, context=0)
    assert comparison.locate(2, lens) == 3
    # id 4 is hidden in the run between id 7 and id 2, so it locates to that marker.
    assert comparison.locate(4, lens) == 2


def test_the_map_is_over_the_alignment_whatever_the_sort():
    comparison = ladder()
    before = comparison.map(10)
    comparison.window(start=0, count=10, lens=by(("n", DESCENDING)))
    assert comparison.map(10) == before
    assert before.changed == [0, 0, 1, 0, 0, 0, 0, 1, 0, 0]


def test_the_ordering_is_worked_out_once_per_sort_and_not_per_window(monkeypatch):
    """A scroll is many windows over one sort, and a toggle keeps the sort it had."""
    comparison = ladder()
    lens = by(("n", ASCENDING))
    counted = []
    original = result.ordering

    def counting(*args, **kwargs):
        counted.append(1)
        return original(*args, **kwargs)

    monkeypatch.setattr(result, "ordering", counting)
    comparison.window(start=0, count=3, lens=lens)
    comparison.window(start=3, count=3, lens=lens)
    comparison.seek(-1, NEXT, lens)
    comparison.locate(4, lens)
    comparison.window(start=0, count=3, lens=by(("n", ASCENDING), differences=True))
    assert len(counted) == 1
