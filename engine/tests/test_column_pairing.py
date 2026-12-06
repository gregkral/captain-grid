"""Which column of the left file faces which column of the right (ADR-0030).

The layout is stated here the way a user would read it off the screen — two
rows of headers, a blank where a side has no column — because that is the thing
the decision is about. How ``align_columns`` reaches it is its own business.
"""

from pathlib import Path

import pytest
from csv_fixtures import write_csv

from captain_grid_engine.columns import ADDED, REMOVED, UNCHANGED, align_columns, settle_roles
from captain_grid_engine.compare import compare
from captain_grid_engine.profile import IGNORED, KEY, Profile, roles
from captain_grid_engine.reader import read_table


def layout(left: str, right: str, profile: Profile | None = None) -> str:
    """The two header rows a comparison of these columns would show.

    Both sides are written as space-separated names, and a side with no column
    in a slot is written ``_``, so a whole expectation reads as the two rows of
    headers face to face.
    """
    columns = align_columns(
        left.split(), right.split(), profile if profile is not None else Profile()
    )
    return "\n".join(
        " ".join(name if name is not None else "_" for name in side)
        for side in (
            [column.left_name for column in columns],
            [column.right_name for column in columns],
        )
    )


def test_the_same_columns_in_the_same_order_pair_straight_across() -> None:
    assert layout("a b c", "a b c") == "a b c\na b c"


def test_a_column_pairs_wherever_the_other_file_puts_it() -> None:
    """A pure reorder is not a difference: four columns in, four pairs out."""
    assert layout("a b c d", "b c d a") == "a b c d\na b c d"


def test_a_column_only_the_left_file_has_faces_a_blank() -> None:
    assert layout("a b c", "a c") == "a b c\na _ c"


def test_a_column_only_the_right_file_has_faces_a_blank() -> None:
    assert layout("a c", "a b c") == "a _ c\na b c"


def test_a_right_only_column_walks_back_past_columns_the_layout_lacks() -> None:
    """``x`` is only on the right too, so ``y`` anchors to ``a``, the last one shared."""
    assert layout("a b", "a x y b") == "a _ _ b\na x y b"


def test_a_right_only_column_with_nothing_before_it_goes_to_the_front() -> None:
    assert layout("a b", "x a b") == "_ a b\nx a b"


def test_a_renamed_column_reads_as_one_removed_and_one_added() -> None:
    """``status2`` follows ``id`` on the right, so that is where it lands."""
    assert layout("id statuse", "id status2") == "id _ statuse\nid status2 _"


def test_two_files_sharing_no_column_pair_nothing() -> None:
    """No fallback to position: the honest report is that every column is one-sided."""
    assert layout("a b", "c d") == "_ _ a b\nc d _ _"


def test_the_reported_example_lays_out_the_way_the_ticket_drew_it() -> None:
    assert layout("order_id statuse customer qty", "order_id customer qty greg status2") == (
        "order_id statuse customer qty _ _\norder_id _ customer qty greg status2"
    )


@pytest.mark.parametrize("right_name", ["QTY", "qty ", " Qty"])
def test_names_match_after_trimming_spaces_and_folding_case(right_name: str) -> None:
    columns = align_columns(["Qty"], [right_name], Profile())
    assert [column.paired for column in columns] == [True]


def test_each_side_still_shows_its_own_header_text() -> None:
    (column,) = align_columns([" Qty"], ["QTY "], Profile())
    assert (column.left_name, column.right_name) == (" Qty", "QTY ")


def test_a_pairs_status_says_which_side_is_missing() -> None:
    columns = align_columns(["a", "b"], ["a", "c"], Profile())
    assert [column.status for column in columns] == [UNCHANGED, ADDED, REMOVED]


def test_a_column_index_points_into_its_own_file() -> None:
    """The layout is a sequence of slots, not a position both files share."""
    columns = align_columns(["a", "b", "c"], ["c", "a"], Profile())
    assert [(c.left_index, c.right_index) for c in columns] == [(0, 1), (1, None), (2, 0)]


def test_the_profile_marks_a_column_ignored_by_the_key_the_layout_gave_it() -> None:
    profile = Profile(column_roles=roles(ignored=("b",)))
    columns = align_columns(["a", "b"], ["b", "a"], profile)
    assert [column.ignored for column in columns] == [False, True]


def test_columns_sharing_a_name_pair_in_the_order_they_appear() -> None:
    """1st with 1st, 2nd with 2nd, the extra one-sided — ADR-0030's rule for duplicates."""
    columns = align_columns(["a", "a"], ["a", "a", "a"], Profile())
    assert [(c.left_index, c.right_index) for c in columns] == [(0, 0), (1, 1), (None, 2)]


def test_a_name_inserted_in_the_middle_does_not_shift_the_same_name_after_it() -> None:
    """The reported file: a new ``active`` block in the middle, the old ``active`` after it.

    Counted 1st-to-1st, the new ``active`` took the right's only ``active``, and
    the old one faced a blank. Every same-named column after the insert is the
    column it was.
    """
    assert layout("x active a active b", "x a active b") == "x active a active b\nx _ a active b"


def test_a_duplicate_moved_across_the_file_still_pairs_by_name() -> None:
    """Where the order cannot say which is which, the count does, as it did before."""
    assert layout("a x b x", "x a b") == "a x b x\na x b _"


@pytest.mark.parametrize(
    ("left", "right", "pairs"),
    [
        (["price", "price"], ["cost", "price"], [(None, 0), (0, 1), (1, None)]),
        (["cost", "price"], ["price", "price"], [(0, None), (1, 0), (None, 1)]),
    ],
)
def test_where_the_order_allows_either_the_1st_of_a_name_pairs_on_each_side(
    left: list[str], right: list[str], pairs: list[tuple[int | None, int | None]]
) -> None:
    """Two subsequences are as long, and the one that pairs the 1st ``price`` is used."""
    columns = align_columns(left, right, Profile())
    assert [(c.left_index, c.right_index) for c in columns] == pairs


def test_a_moved_duplicate_does_not_cross_the_other_column_of_its_name() -> None:
    """``p`` moved to the end on the right: the 1st ``p`` still pairs with the 1st."""
    columns = align_columns(["p", "a", "b", "c", "p"], ["a", "b", "c", "p", "p"], Profile())
    assert [(c.left_index, c.right_index) for c in columns if c.left_name == "p"] == [
        (0, 3),
        (4, 4),
    ]


def test_a_duplicate_the_other_side_lacks_faces_a_blank_like_any_one_sided_column() -> None:
    """Three prices against two: two pairs, and the third removed with a blank beside it."""
    assert layout("price price price", "price price") == ("price price price\nprice price _")


def test_blank_headers_pair_among_themselves_in_the_order_they_appear() -> None:
    """A blank header is a name like any other, so it pairs 1st-to-1st too."""
    columns = align_columns(["", "", ""], ["", ""], Profile())
    assert [(c.left_index, c.right_index) for c in columns] == [(0, 0), (1, 1), (2, None)]


def test_a_name_the_file_uses_once_is_its_own_key() -> None:
    columns = align_columns(["a", "b"], ["b", "a"], Profile())
    assert [column.key for column in columns] == ["a", "b"]


def test_columns_sharing_a_name_are_numbered_in_the_order_they_appear() -> None:
    """``price`` cannot mean three things to a pin, a width or a role."""
    columns = align_columns(["price", "price", "price"], ["price", "price"], Profile())
    assert [column.key for column in columns] == ["price_1", "price_2", "price_3"]


def test_a_numbered_column_still_draws_the_file_s_own_header() -> None:
    """The user's file says ``price`` twice, so the grid says ``price`` twice."""
    columns = align_columns(["price", "price"], ["price", "price"], Profile())
    assert [(column.name, column.left_name) for column in columns] == [
        ("price", "price"),
        ("price", "price"),
    ]


def test_blank_headers_are_numbered_the_same_way() -> None:
    columns = align_columns(["", ""], ["", ""], Profile())
    assert [column.key for column in columns] == ["_1", "_2"]


def test_names_are_counted_as_duplicates_by_the_folding_that_pairs_them() -> None:
    """``Price`` and ``price`` are one column's name twice, so both are numbered."""
    columns = align_columns(["Price", "price"], ["price"], Profile())
    assert [column.key for column in columns] == ["Price_1", "price_2"]


def test_a_right_only_duplicate_is_numbered_along_with_the_left_ones() -> None:
    columns = align_columns(["a"], ["a", "a"], Profile())
    assert [column.key for column in columns] == ["a_1", "a_2"]


def test_a_header_that_is_already_a_numbered_key_does_not_take_another_column_s() -> None:
    """The numbering is a name for the layout, and a file may have used it first."""
    columns = align_columns(["a_1", "a", "a"], ["a_1", "a", "a"], Profile())
    assert len({column.key for column in columns}) == 3


def test_a_role_lands_on_the_one_of_three_same_named_columns_it_names() -> None:
    profile = Profile(column_roles=roles(ignored=("a_2",)))
    columns = align_columns(["a", "a", "a"], ["a", "a", "a"], profile)
    assert [column.ignored for column in columns] == [False, True, False]


def test_two_files_of_duplicate_headers_pair_as_they_are_read(tmp_path: Path) -> None:
    """The whole rule over real files: the headers the files wrote, paired 1st-to-1st.

    The reader is in this one on purpose. Polars will not hold two columns
    called ``price``, so what a file calls its columns and what its frame calls
    them are two different lists, and pairing the frame's would pair ``price``
    on the left with ``price_duplicated_0`` on the right.
    """
    left = write_csv(tmp_path / "left.csv", [("1", "2", "3", "x")], ("price", "price", "price", ""))
    right = write_csv(tmp_path / "right.csv", [("1", "9", "x")], ("price", "PRICE", ""))
    columns = align_columns(read_table(left).columns, read_table(right).columns, Profile())

    assert [(column.key, column.status) for column in columns] == [
        ("price_1", UNCHANGED),
        ("price_2", UNCHANGED),
        ("price_3", REMOVED),
        ("", UNCHANGED),
    ]


# --- the roles a saved profile still puts on a column ----------------------


def in_force(left: str, right: str, profile: Profile) -> dict[str, str]:
    """The roles that survive this layout, as the comparison would answer with them."""
    columns = align_columns(left.split(), right.split(), profile)
    return dict(settle_roles(profile, columns).profile.column_roles)


def adrift(left: str, right: str, profile: Profile) -> dict[str, str]:
    """The roles this layout could not place, for whoever remembers the profile."""
    columns = align_columns(left.split(), right.split(), profile)
    return dict(settle_roles(profile, columns).adrift)


def test_a_role_naming_a_column_of_the_layout_is_held() -> None:
    profile = Profile(column_roles=roles(key=("a",), ignored=("b",)))
    assert in_force("a b", "b a", profile) == {"a": KEY, "b": IGNORED}


def test_a_role_naming_no_column_of_the_layout_is_dropped() -> None:
    """A profile outlives the layout it was written against: `price` is now `price_1`."""
    profile = Profile(column_roles=roles(key=("price",)))
    assert in_force("id price price", "id price price", profile) == {}


def test_a_key_on_a_column_only_one_file_has_is_dropped() -> None:
    """Nothing to join it to, so it is not the key in force however it is drawn."""
    profile = Profile(column_roles=roles(key=("id",)))
    assert in_force("id code", "code", profile) == {}


def test_a_column_only_one_file_has_is_still_ignored_where_it_was() -> None:
    """There is a column on the screen to ignore, unlike a key with no other side."""
    profile = Profile(column_roles=roles(ignored=("id",)))
    assert in_force("id code", "code", profile) == {"id": IGNORED}


def test_the_rest_of_the_profile_is_untouched() -> None:
    profile = Profile(column_roles=roles(key=("gone",)), epsilon=0.5, order_spine="key")
    held = settle_roles(profile, align_columns(["a"], ["a"], profile)).profile
    assert (held.column_roles, held.epsilon, held.order_spine) == ({}, 0.5, "key")


def test_a_dropped_role_comes_back_for_whoever_remembers_the_profile() -> None:
    """Dropped from the comparison is not forgotten: the user still chose it."""
    profile = Profile(column_roles=roles(key=("price",), ignored=("gone",)))
    assert adrift("id price price", "id price price", profile) == {
        "price": KEY,
        "gone": IGNORED,
    }


def test_a_role_the_layout_places_is_not_adrift() -> None:
    profile = Profile(column_roles=roles(key=("a",), ignored=("b",)))
    assert adrift("a b", "b a", profile) == {}


def test_a_key_with_nothing_to_join_to_is_adrift_rather_than_lost() -> None:
    profile = Profile(column_roles=roles(key=("id",)))
    assert adrift("id code", "code", profile) == {"id": KEY}


def test_a_comparison_answers_with_the_roles_it_used(tmp_path: Path) -> None:
    """The key saved last week names ``price``; this layout holds ``price_1``.

    What comes back names no key, so nothing draws ``Key: price`` over rows
    that paired by content and order instead.
    """
    left = write_csv(tmp_path / "left.csv", [("1", "9")], ("price", "price"))
    right = write_csv(tmp_path / "right.csv", [("1", "9")], ("price", "price"))
    saved = Profile(column_roles=roles(key=("price",)))
    result = compare(read_table(left), read_table(right), saved)
    assert result.profile.key_columns == []
    assert dict(result.adrift) == {"price": KEY}
