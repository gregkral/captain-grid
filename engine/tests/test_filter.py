"""The column filter: a [[lens]] narrowing the differences to the counts pressed.

A column header says how many rows differ in it, in two tiers (ADR-0004);
pressing one of those numbers asks for those rows. So everything here is asked
of a finished comparison through a lens that carries a filter: which rows count
as differences, which collapse, and what the cursor walks. Several filters are
one question — a row differing in *any* of them — because the count on each
header is a count of rows and a user pressing a second one is asking to see its
rows too.
"""

import polars as pl
import pytest

from captain_grid_engine.compare import compare
from captain_grid_engine.profile import LITERAL, Profile, roles
from captain_grid_engine.reader import Table
from captain_grid_engine.result import (
    ADDED,
    CHANGED,
    DESCENDING,
    MINOR,
    NEXT,
    REMOVED,
    UNCHANGED,
    WHOLE_FILE,
    Filtered,
    Lens,
    Sorted,
)

PROFILE = Profile(column_roles=roles(key=["id"], ignored=["note"]), rules=LITERAL)


def table(*rows: tuple[str, str, str, str]) -> Table:
    headers = ("id", "a", "b", "note")
    frame = pl.DataFrame(
        {f"c{at}": [row[at] for row in rows] for at in range(len(headers))},
        schema={f"c{at}": pl.String for at in range(len(headers))},
    )
    return Table(frame=frame.lazy(), headers=headers)


def pair():
    """Ten rows: ``a`` differs on 2 and 7, ``b`` on 5 and 7, ``note`` on 3, and row 9 is removed."""
    left = table(*((str(at), f"a{at}", f"b{at}", f"n{at}") for at in range(10)))
    right = table(
        *(
            (
                str(at),
                f"a{at}x" if at in (2, 7) else f"a{at}",
                f"b{at}x" if at in (5, 7) else f"b{at}",
                f"n{at}x" if at == 3 else f"n{at}",
            )
            for at in range(9)
        )
    )
    return compare(left, right, PROFILE)


def key_of(comparison, name: str) -> str:
    return next(column.key for column in comparison.columns if column.name == name)


def through(comparison, *wanted: tuple[str, str], context: int = 0, **given) -> Lens:
    return Lens(
        context=context,
        filter=tuple(Filtered(key_of(comparison, name), kind) for name, kind in wanted),
        **given,
    )


def shown(comparison, lens: Lens) -> list[tuple[str, int | None]]:
    frame = comparison.window(start=0, count=100, lens=lens).frame
    return list(
        zip(frame.get_column("l:" + key_of(comparison, "id")), frame["collapsed_rows"], strict=True)
    )


def rows(comparison, lens: Lens) -> list[str]:
    """The ids of the rows a lens shows, markers left out."""
    return [at for at, hidden in shown(comparison, lens) if hidden is None]


def test_a_filter_shows_the_rows_differing_in_that_column_and_collapses_the_rest():
    comparison = pair()
    lens = through(comparison, ("a", CHANGED))
    assert shown(comparison, lens) == [
        ("", 2),
        ("2", None),
        ("", 4),
        ("7", None),
        ("", 2),
    ]


def test_a_filter_shows_as_many_rows_as_its_count():
    comparison = pair()
    for name, kind in (("a", CHANGED), ("b", CHANGED), ("note", MINOR)):
        counted = comparison.summary.column_differences[key_of(comparison, name)]
        lens = through(comparison, (name, kind), statuses=frozenset({CHANGED}))
        assert len(rows(comparison, lens)) == getattr(counted, kind)


def test_a_minor_filter_asks_for_the_unimportant_differences():
    comparison = pair()
    lens = through(comparison, ("note", MINOR), statuses=frozenset({CHANGED}))
    assert rows(comparison, lens) == ["3"]


@pytest.mark.parametrize("statuses", [(CHANGED, ADDED, REMOVED), (CHANGED, ADDED), (REMOVED,)])
def test_an_orphan_row_is_in_no_column_filter_whatever_its_switch(statuses):
    """The count leaves orphans out (ADR-0025), so the rows it shows leave them out too."""
    comparison = pair()
    wanted = (("a", CHANGED), ("b", CHANGED))
    assert "9" not in rows(comparison, through(comparison, *wanted, statuses=frozenset(statuses)))


def test_several_filters_show_a_row_differing_in_any_of_them():
    comparison = pair()
    lens = through(comparison, ("a", CHANGED), ("b", CHANGED))
    assert rows(comparison, lens) == ["2", "5", "7"]


def test_a_filter_shows_its_rows_and_no_context_around_them():
    """A count says 2, so 2 rows: context rows would read as rows the count forgot."""
    comparison = pair()
    lens = through(comparison, ("b", CHANGED), context=3)
    assert shown(comparison, lens) == [
        ("", 5),
        ("5", None),
        ("", 1),
        ("7", None),
        ("", 2),
    ]


def test_the_cursor_walks_only_the_filtered_rows():
    comparison = pair()
    lens = through(comparison, ("b", CHANGED))
    entries = shown(comparison, lens)
    first = comparison.seek(-1, NEXT, lens)
    second = comparison.seek(first, NEXT, lens)
    assert (entries[first][0], entries[second][0]) == ("5", "7")
    assert comparison.seek(second, NEXT, lens) is None


def test_a_filter_under_the_whole_file_lens_shows_no_unchanged_row_it_does_not_count():
    """The unchanged [[status switch]] adds no row to a pressed column count's rows."""
    comparison = pair()
    lens = through(comparison, ("b", CHANGED), statuses=WHOLE_FILE.statuses)
    assert rows(comparison, lens) == ["5", "7"]


def test_a_filter_walks_the_sorted_order():
    comparison = pair()
    lens = through(
        comparison,
        ("a", CHANGED),
        sort=(Sorted(key_of(comparison, "id"), DESCENDING),),
    )
    assert rows(comparison, lens) == ["7", "2"]


@pytest.mark.parametrize(
    "statuses",
    [
        (CHANGED, ADDED, REMOVED),
        (CHANGED, ADDED, REMOVED, UNCHANGED),
        (CHANGED,),
        (CHANGED, UNCHANGED),
        (REMOVED,),
    ],
)
def test_pressed_counts_show_their_rows_of_either_status_and_no_other_whatever_the_switches(
    statuses,
):
    """Row 3 differs only in the ignored ``note``: its status is unchanged, and the
    ``≈`` count counts it. No switch adds another row."""
    comparison = pair()
    lens = through(comparison, ("a", CHANGED), ("note", MINOR), statuses=frozenset(statuses))
    assert rows(comparison, lens) == ["2", "3", "7"]


@pytest.mark.parametrize("statuses", [(CHANGED, ADDED, REMOVED), (CHANGED,), (CHANGED, UNCHANGED)])
def test_the_cursor_stops_and_the_tally_are_the_rows_pressed_counts_show(statuses):
    comparison = pair()
    lens = through(comparison, ("a", CHANGED), ("note", MINOR), statuses=frozenset(statuses))
    ids = [row_id for row_id, _ in shown(comparison, lens)]
    positions, at = [], comparison.seek(-1, NEXT, lens)
    while at is not None:
        positions.append(at)
        at = comparison.seek(at, NEXT, lens)
    assert [ids[at] for at in positions] == rows(comparison, lens)
    assert comparison.tally(positions[1], lens) == (1, len(positions))
    assert comparison.tally(100, lens) == (len(positions), len(positions))


def test_no_filter_is_every_difference():
    comparison = pair()
    assert shown(comparison, through(comparison)) == shown(comparison, Lens(context=0))


def test_a_filter_never_changes_the_map():
    comparison = pair()
    before = comparison.map(10)
    comparison.window(start=0, count=10, lens=through(comparison, ("a", CHANGED)))
    assert comparison.map(10) == before


def test_a_column_nobody_has_is_not_a_filter():
    with pytest.raises(ValueError, match="nothing"):
        pair().window(start=0, count=1, lens=Lens(filter=(Filtered("nothing", CHANGED),)))


def test_a_tier_nobody_has_is_not_a_filter():
    with pytest.raises(ValueError, match="sideways"):
        Filtered("id", "sideways")


def test_a_column_count_has_no_added_tier():
    with pytest.raises(ValueError, match="added"):
        Filtered("id", ADDED)
