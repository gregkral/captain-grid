"""A comparison's [[filter]]: the whole tree asked of each file's rows (ADR-0062).

Asked of real files the tests write, the way the tab asks: a window, a seek, a
tally and a locate under a lens that carries the tree the [[filter bar]] was
parsed into. Each file is asked with the viewer's own builder, over the file at
its [[column type]]s, and an aligned row is let through when its left row
passes or its right row does.

What is held is what the tab cannot check for itself: that the tree is asked of
each side whole, never condition by condition across the pair; that a row's
partner comes with it and an [[orphan row]] is asked on its one side; that while
a filter is in force nothing collapses and the rows it does not let through are
absent; that a pressed column count and a sort combine with it, while a pressed
[[summary]] count stands aside; and that the
[[difference cursor]] walks the filtered rows while the [[summary]] and the
[[difference map]] stay the whole comparison's.
"""

from collections.abc import Iterator
from pathlib import Path

import pytest

from captain_grid_engine import cache, columns
from captain_grid_engine.compare import compare
from captain_grid_engine.filtering import And, Condition, Node, Not, Or, Term
from captain_grid_engine.profile import LITERAL, Profile, roles
from captain_grid_engine.reader import read_table
from captain_grid_engine.result import (
    ADDED,
    CHANGED,
    DESCENDING,
    DIFFERENCES,
    NEXT,
    PREVIOUS,
    REMOVED,
    UNCHANGED,
    WHOLE_FILE,
    Comparison,
    Filtered,
    LeftOut,
    Lens,
    Sorted,
)


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No parquet outlives a test, so each one reads its files from scratch."""
    cache.discard()
    yield
    cache.discard()


LEFT = """code,id,status,qty
a,12,pending,3
b,13,shipped,4
c,14,pending,5
d,15,shipped,6
e,16,pending,7
f,17,lost,8
"""

RIGHT = """code,id,status,qty
a,99,shipped,3
b,13,shipped,4
c,14,pending,5
d,15,shipped,60
e,16,pending,7
g,18,harrow,9
"""
"""Keyed on ``code``. ``a`` has id 12 on the left and is shipped on the right, so a
filter asked condition by condition across the pair would stitch the two
together. ``d`` changed, ``f`` was removed and ``g`` added; the rest are the same."""


def compared(tmp_path: Path, left: str = LEFT, right: str = RIGHT) -> Comparison:
    (tmp_path / "left.csv").write_text(left)
    (tmp_path / "right.csv").write_text(right)
    profile = Profile(column_roles=roles(key=["code"]), rules=LITERAL)
    return compare(read_table(tmp_path / "left.csv"), read_table(tmp_path / "right.csv"), profile)


def filtered(tree: Node, **lens) -> Lens:
    """The differences lens the tab opens on, with ``tree`` in force."""
    return Lens(filter_tree=tree, **lens)


def codes(comparison: Comparison, lens: Lens) -> list[str]:
    """Each entry's code, the left's where it has one: which aligned rows are shown."""
    frame = comparison.window(0, 100, lens).frame
    return [
        left or right
        for left, right in zip(
            frame.get_column("l:code").to_list(), frame.get_column("r:code").to_list(), strict=True
        )
    ]


# --- each side asked whole ---------------------------------------------------


def test_a_condition_finds_the_row_on_whichever_side_holds_it(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    assert codes(comparison, filtered(Condition("id", "=", 12))) == ["a"]
    assert codes(comparison, filtered(Condition("id", "=", 99))) == ["a"]


def test_the_tree_is_never_stitched_together_from_the_two_files(tmp_path: Path) -> None:
    """Left ``a`` is 12 and pending, right ``a`` is 99 and shipped: neither row is both."""
    comparison = compared(tmp_path)
    tree = And((Condition("id", "=", 12), Condition("status", "=", "shipped")))
    assert codes(comparison, filtered(tree)) == []


def test_a_row_let_through_by_one_side_is_drawn_with_its_partner(tmp_path: Path) -> None:
    window = compared(tmp_path).window(0, 100, filtered(Condition("id", "=", 12))).frame
    assert window.get_column("l:id").to_list() == ["12"]
    assert window.get_column("r:id").to_list() == ["99"]
    assert window.get_column("status").to_list() == [CHANGED]


def test_an_orphan_row_is_asked_on_the_side_it_has(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    assert codes(comparison, filtered(Term("lost"))) == ["f"]
    assert codes(comparison, filtered(Term("harrow"))) == ["g"]
    window = comparison.window(0, 100, filtered(Term("harrow"))).frame
    assert window.get_column("status").to_list() == [ADDED]


def test_each_entry_says_which_of_its_sides_the_filter_let_through(tmp_path: Path) -> None:
    """Left ``a`` is pending and right ``a`` shipped, so only its right is lit."""
    comparison = compared(tmp_path)
    lens = filtered(Term("shipped"), statuses=WHOLE_FILE.statuses)
    window = comparison.window(0, 100, lens).frame
    assert window.select("l:code", "left_matched", "right_matched").rows() == [
        ("a", False, True),
        ("b", True, True),
        ("d", True, True),
    ]
    orphan = comparison.window(0, 100, filtered(Term("harrow"))).frame
    assert orphan.select("left_matched", "right_matched").rows() == [(False, True)]


def test_without_a_filter_no_entry_says_what_matched(tmp_path: Path) -> None:
    window = compared(tmp_path).window(0, 100, DIFFERENCES).frame
    assert "left_matched" not in window.columns


def test_a_term_searches_each_file_as_the_grid_draws_it_ignoring_case(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    assert codes(comparison, filtered(Term("SHIPPED"))) == ["a", "b", "d"]
    assert codes(comparison, filtered(Term("60"))) == ["d"]


BIG_LEFT = """code,amount,note
a,100123,x
b,7,100123
c,2500.5,y
"""

BIG_RIGHT = """code,amount,note
a,5,x
b,7,"100,123"
c,2500.5,y
d,4100123,z
"""
"""``amount`` is a number column on each side; ``note`` is text that holds numbers."""


@pytest.mark.parametrize("term", ["100123", "100,123"])
def test_a_term_finds_a_number_on_each_side_by_its_grouped_text_and_without_groups(
    tmp_path: Path, term: str
) -> None:
    comparison = compared(tmp_path, BIG_LEFT, BIG_RIGHT)
    # ``a`` on the left and ``d`` on the right by amount; ``b`` by its note as written.
    assert codes(comparison, filtered(Term(term))) == ["a", "b", "d"]
    assert comparison.holding(And((Term(term), Not(Term("z"))))) == ("amount", "note")
    assert comparison.holding(Term("2,500.5")) == ("amount",)


def test_a_condition_on_a_number_compares_the_value_not_its_groups(tmp_path: Path) -> None:
    comparison = compared(tmp_path, BIG_LEFT, BIG_RIGHT)
    assert codes(comparison, filtered(Condition("amount", ">", 1000))) == ["a", "c", "d"]


def test_not_is_asked_of_each_side_too(tmp_path: Path) -> None:
    """Every row but ``b``: a row is let through where either of its rows is not shipped."""
    comparison = compared(tmp_path)
    assert codes(comparison, filtered(Not(Term("shipped")))) == ["a", "c", "e", "f", "g"]


def test_a_condition_reads_its_value_at_each_side_s_type(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    assert codes(comparison, filtered(Condition("qty", ">", 6))) == ["d", "e", "f", "g"]


def test_a_value_that_fits_neither_side_is_refused(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="holds numbers"):
        compared(tmp_path).window(0, 100, filtered(Condition("qty", ">", "lots")))


def test_a_column_the_comparison_lacks_is_refused(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="no column 'price' to filter by"):
        compared(tmp_path).window(0, 100, filtered(Condition("price", "=", 1)))


# --- columns the two files disagree on ----------------------------------------

PRICED_LEFT = """code,price,note
a,lots,harrow
b,7,plain
c,2,plain
"""

PRICED_RIGHT = """code,price,discount
a,8,0
b,7,5
c,2,0
d,9,1
"""
"""The left's ``price`` is text, for its stray ``lots``; the right's is a number.
Only the right has ``discount`` and only the left ``note``. ``d`` was added."""


def priced(tmp_path: Path) -> Comparison:
    return compared(tmp_path, PRICED_LEFT, PRICED_RIGHT)


def test_a_column_only_one_side_has_fails_on_the_other_and_brings_its_partner(
    tmp_path: Path,
) -> None:
    comparison = priced(tmp_path)
    lens = filtered(Condition("discount", ">", 0))
    assert codes(comparison, lens) == ["b", "d"]
    window = comparison.window(0, 100, lens).frame
    assert window.get_column("l:code").to_list() == ["b", ""]


def test_a_condition_unreadable_on_one_side_is_left_out_there_and_a_term_still_searches_both(
    tmp_path: Path,
) -> None:
    """``[price] > 8`` cannot be asked of the left's text, but ``harrow`` is found there."""
    comparison = priced(tmp_path)
    tree = Or((Condition("price", ">", 8), Term("harrow")))
    assert codes(comparison, filtered(tree)) == ["a", "d"]
    assert codes(comparison, filtered(Condition("price", "=", 7))) == ["b"]


def test_a_value_read_at_one_side_s_type_is_read_again_at_the_other_s(tmp_path: Path) -> None:
    """The bar reads ``[price] = 7`` at the left's text, as ``"7"``; the right's number is 7."""
    comparison = priced(tmp_path)
    lens = filtered(Condition("price", "=", "7"))
    assert comparison.prepare(lens) == LeftOut((), ())
    window = comparison.window(0, 100, filtered(Condition("price", "=", "9"))).frame
    assert window.get_column("r:code").to_list() == ["d"]


def test_under_a_not_a_left_out_condition_fails_before_the_not_as_a_missing_value_does(
    tmp_path: Path,
) -> None:
    """Every left row passes ``not [discount] > 0``; on the right, ``a`` and ``c`` do."""
    comparison = priced(tmp_path)
    assert codes(comparison, filtered(Not(Condition("discount", ">", 0)))) == ["a", "b", "c"]


def test_a_condition_unreadable_on_both_sides_is_refused_in_the_viewer_s_words(
    tmp_path: Path,
) -> None:
    comparison = priced(tmp_path)
    with pytest.raises(ValueError, match="price is text"):
        comparison.window(0, 100, filtered(Or((Term("a"), Condition("price", ">", "lots")))))
    with pytest.raises(ValueError, match="note is text"):
        comparison.window(0, 100, filtered(Condition("note", ">", 5)))


def test_the_run_says_which_conditions_were_left_out_on_which_side(tmp_path: Path) -> None:
    comparison = priced(tmp_path)
    price, discount = Condition("price", ">", 8), Condition("discount", ">", 0)
    left_out = comparison.prepare(filtered(Or((price, discount, Term("harrow")))))
    assert left_out.left == (price, discount)
    assert left_out.right == ()
    assert comparison.prepare(filtered(Term("harrow"))) == LeftOut((), ())


def test_the_run_says_which_columns_a_term_matched_among_the_rows_let_through(
    tmp_path: Path,
) -> None:
    """``6`` is in ``d``'s qty on both sides, but only ``e`` passes, by its id 16."""
    comparison = compared(tmp_path)
    assert comparison.holding(And((Term("6"), Condition("code", "=", "e")))) == ("id",)
    assert comparison.holding(Term("harrow")) == ("status",)
    assert comparison.holding(Or((Term("harrow"), Term("lost")))) == ("status",)


def test_the_run_says_a_column_only_one_side_has_that_a_term_matched_in(tmp_path: Path) -> None:
    comparison = priced(tmp_path)
    assert comparison.holding(Term("harrow")) == ("note",)
    assert comparison.holding(Term("5")) == ("discount",)


def test_the_run_says_no_column_for_a_term_under_a_not_or_a_condition(tmp_path: Path) -> None:
    """A term under a ``not`` is why a row is absent; a condition names its own column."""
    comparison = compared(tmp_path)
    assert comparison.holding(Not(Term("pending"))) == ()
    assert comparison.holding(Condition("status", "~", "pend")) == ()
    assert comparison.holding(Term("nowhere")) == ()


@pytest.mark.parametrize("name", ["variable", "value", "row"])
def test_a_column_may_have_the_name_of_one_the_filter_adds_for_itself(
    tmp_path: Path, name: str
) -> None:
    """A file can call a column anything, so the names the filter works under never meet it."""
    left = f"code,{name}\na,x2000\nb,y\n"
    right = f"code,{name}\na,x2000\nb,z\n"
    comparison = compared(tmp_path, left, right)
    lens = filtered(Term("2000"), statuses=WHOLE_FILE.statuses)
    assert comparison.prepare(lens) == LeftOut((), ())
    assert comparison.holding(Term("2000")) == (name,)
    assert codes(comparison, lens) == ["a"]


def test_a_file_may_have_a_row_column_and_a_row__column_both(tmp_path: Path) -> None:
    left = "code,row,row_\na,x2000,p\nb,y,q\nc,z,r2000\n"
    right = "code,row,row_\na,x2000,p\nb,y,s\nc,z,r\n"
    comparison = compared(tmp_path, left, right)
    lens = filtered(Term("2000"), statuses=WHOLE_FILE.statuses)
    assert comparison.prepare(lens) == LeftOut((), ())
    assert comparison.holding(Term("2000")) == ("row", "row_")
    assert codes(comparison, lens) == ["a", "c"]


PATTERNS_LEFT = "code,^.*$,*\na,x2000,p\nb,y,q2000\nc,z,r\n"
PATTERNS_RIGHT = "code,^.*$,*\na,x2000,p\nb,y,q2000\nc,z,s\n"
"""Columns named as polars reads a pattern: ``pl.col("^.*$")`` and ``pl.col("*")`` are every
column. ``c`` changed."""


def test_a_column_named_like_a_pattern_is_filtered_as_one_column(tmp_path: Path) -> None:
    comparison = compared(tmp_path, PATTERNS_LEFT, PATTERNS_RIGHT)
    whole = {"statuses": WHOLE_FILE.statuses}
    assert codes(comparison, filtered(Term("2000"), **whole)) == ["a", "b"]
    assert codes(comparison, filtered(Term("a"), **whole)) == ["a"]
    assert codes(comparison, filtered(Condition("^.*$", "=", "y"), **whole)) == ["b"]
    assert codes(comparison, filtered(Condition("*", "~", "R"), **whole)) == ["c"]
    assert codes(comparison, filtered(Condition("^.*$", "~", "b"), **whole)) == []


def test_the_quiet_columns_a_term_matched_name_only_a_pattern_named_column_that_holds_it(
    tmp_path: Path,
) -> None:
    comparison = compared(tmp_path, PATTERNS_LEFT, PATTERNS_RIGHT)
    assert comparison.holding(Term("x2000")) == ("^.*$",)
    assert comparison.holding(Term("q2000")) == ("*",)
    assert comparison.holding(Term("a")) == ("code",)


def test_a_column_named_like_a_pattern_sorts_and_copies_as_one_column(tmp_path: Path) -> None:
    comparison = compared(tmp_path, PATTERNS_LEFT, PATTERNS_RIGHT)
    lens = filtered(Term("2000"), statuses=WHOLE_FILE.statuses, sort=(Sorted("*", DESCENDING),))
    assert codes(comparison, lens) == ["b", "a"]
    text = comparison.copy(lens, None, [], ["*"], [columns.LEFT], False)
    assert text.splitlines() == ["q2000", "p"]


# --- what a filtered lens shows ----------------------------------------------


def test_every_row_let_through_is_drawn_changed_or_not_and_nothing_collapses(
    tmp_path: Path,
) -> None:
    comparison = compared(tmp_path)
    window = comparison.window(0, 100, filtered(Term("pending")))
    assert codes(comparison, filtered(Term("pending"))) == ["a", "c", "e"]
    assert window.total == 3
    assert window.frame.get_column("collapsed_rows").null_count() == 3


def test_a_filter_takes_no_context_rows_and_no_whole_file_choice(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    every = codes(comparison, filtered(Term("pending"), statuses=WHOLE_FILE.statuses))
    assert codes(comparison, filtered(Term("pending"), context=3)) == every == ["a", "c", "e"]


def test_removing_the_filter_restores_the_lens_it_stood_over(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    before = comparison.window(0, 100, DIFFERENCES).frame
    comparison.window(0, 100, filtered(Term("pending")))
    after = comparison.window(0, 100, DIFFERENCES).frame
    assert after.equals(before)
    assert after.get_column("collapsed_rows").drop_nulls().to_list() == [2, 1]


def test_a_pressed_column_count_shows_its_rows_among_the_ones_let_through(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    quantity = (Filtered("qty", CHANGED),)
    assert codes(comparison, filtered(Term("shipped"), filter=quantity)) == ["d"]


def test_the_statuses_stand_aside(tmp_path: Path) -> None:
    """``a``, ``b``, ``d`` hold *shipped*: ``a`` and ``d`` changed, and none was added
    or removed."""
    comparison = compared(tmp_path)
    every = codes(comparison, filtered(Term("shipped")))
    assert every == ["a", "b", "d"]
    for statuses in ((), (REMOVED,), (UNCHANGED,), (CHANGED, ADDED)):
        lens = filtered(Term("shipped"), statuses=frozenset(statuses))
        assert codes(comparison, lens) == every
        assert comparison.tally(100, lens) == (2, 2)


def test_the_sort_orders_the_rows_let_through(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    lens = filtered(Term("pending"), sort=(Sorted("qty", DESCENDING),))
    assert codes(comparison, lens) == ["e", "c", "a"]


def test_a_filter_matching_nothing_is_an_empty_window(tmp_path: Path) -> None:
    window = compared(tmp_path).window(0, 100, filtered(Term("zebra")))
    assert window.total == 0
    assert window.frame.height == 0


def test_two_identical_files_still_show_the_rows_a_filter_lets_through(tmp_path: Path) -> None:
    comparison = compared(tmp_path, LEFT, LEFT)
    unfiltered = comparison.window(0, 100, DIFFERENCES).frame
    assert unfiltered.get_column("collapsed_rows").to_list() == [6]
    assert codes(comparison, filtered(Term("pending"))) == ["a", "c", "e"]


# --- the cursor, the summary and the map --------------------------------------


def test_the_cursor_walks_only_the_differences_let_through(tmp_path: Path) -> None:
    """``a``, ``b``, ``d``: ``b`` is unchanged, so the cursor's two stops are 0 and 2."""
    comparison = compared(tmp_path)
    lens = filtered(Term("shipped"))
    assert comparison.seek(-1, NEXT, lens) == 0
    assert comparison.seek(0, NEXT, lens) == 2
    assert comparison.seek(2, NEXT, lens) is None
    assert comparison.seek(3, PREVIOUS, lens) == 2
    assert comparison.tally(2, lens) == (1, 2)


def test_the_cursor_stops_at_each_kind_let_through_whatever_the_lens_stops_at(
    tmp_path: Path,
) -> None:
    """``d`` changed, ``f`` removed and ``g`` added: under a filter all three are stops,
    as the statuses stand aside, so do the kinds the cursor stops at (ADR-0062)."""
    comparison = compared(tmp_path)
    tree = Or((Term("60"), Term("lost"), Term("harrow")))
    for stops in ((CHANGED,), (ADDED,), (CHANGED, REMOVED)):
        lens = filtered(
            tree, statuses=frozenset((CHANGED, ADDED, REMOVED, UNCHANGED)), stops=frozenset(stops)
        )
        assert comparison.tally(100, lens) == (3, 3)


def test_locate_puts_a_row_the_filter_left_out_at_the_nearest_match_before_it(
    tmp_path: Path,
) -> None:
    comparison = compared(tmp_path)
    lens = filtered(Term("pending"))  # a, c, e: alignment indices 0, 2, 4
    assert comparison.locate(2, lens) == 1
    assert comparison.locate(3, lens) == 1
    assert comparison.locate(4, lens) == 2


def test_the_summary_and_the_map_stay_the_whole_comparison_s(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    summary, drawn = comparison.summary, comparison.map(4)
    comparison.window(0, 100, filtered(Term("pending")))
    assert comparison.summary == summary
    assert comparison.map(4) == drawn
    assert (summary.changed, summary.added, summary.removed) == (2, 1, 1)


def test_copying_takes_only_the_rows_let_through(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    text = comparison.copy(filtered(Term("pending")), None, [], ["code"], [columns.LEFT], False)
    assert text.splitlines() == ["a", "c", "e"]
