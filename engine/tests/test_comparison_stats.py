"""A comparison's [[column stats]]: one file's column, over its rows the [[filter]] lets through.

The comparison's counterpart of ``test_viewer_stats.py``. Each [[pane]] asks for
its own side, so what is held here is what the side adds: that each side counts
its own file's rows, that the filter narrows each side on its own (ADR-0062),
and that a column only one file has is answered for that side only. That the
[[status switch]]es do not change the stats is held at the protocol, where the
lens that carries them arrives (``test_protocol.py``). What each stat says of
a column is the viewer's, and is checked there.
"""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from captain_grid_engine import cache
from captain_grid_engine.columns import LEFT, RIGHT
from captain_grid_engine.compare import compare
from captain_grid_engine.filtering import Condition, Node, Or, Term
from captain_grid_engine.profile import LITERAL, Profile, roles
from captain_grid_engine.reader import read_table
from captain_grid_engine.result import Comparison


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No parquet outlives a test, so each one reads its files from scratch."""
    cache.discard()
    yield
    cache.discard()


LEFT_FILE = """code,status,qty,note
a,pending,3,x
b,shipped,4,y
c,pending,5,
d,shipped,6,z
e,pending,7,x
"""

RIGHT_FILE = """code,status,qty,discount
a,shipped,3,1
b,shipped,4,0
c,pending,50,0
g,lost,9,2
"""
"""Keyed on ``code``. Five rows on the left and four on the right; only the left
has ``note`` and only the right ``discount``. Three left rows are pending, one
right row is."""


def compared(tmp_path: Path) -> Comparison:
    (tmp_path / "left.csv").write_text(LEFT_FILE)
    (tmp_path / "right.csv").write_text(RIGHT_FILE)
    profile = Profile(column_roles=roles(key=["code"]), rules=LITERAL)
    return compare(read_table(tmp_path / "left.csv"), read_table(tmp_path / "right.csv"), profile)


def key(comparison: Comparison, name: str) -> str:
    """The column slot that names ``name`` on either side."""
    return next(
        column.key for column in comparison.columns if name in (column.left_name, column.right_name)
    )


def stats(comparison: Comparison, name: str, side: str, filter: Node | None = None) -> Any:
    """One side's stats of one column, as the tab reads them off the wire."""
    asked = comparison.stats(key(comparison, name), side, filter)
    return json.loads(json.dumps(asked.to_dict()))


def test_each_side_counts_its_own_file_s_rows(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    left, right = stats(comparison, "qty", LEFT), stats(comparison, "qty", RIGHT)
    assert (left["rows"], left["low"], left["high"]) == (5, "3", "7")
    assert (right["rows"], right["low"], right["high"]) == (4, "3", "50")


def test_the_answer_names_the_column_slot_and_the_side_s_type(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    left = stats(comparison, "status", LEFT)
    assert left["column"] == key(comparison, "status")
    assert left["type"] == "text" and left["distinct"] == 2


def test_the_filter_narrows_each_side_on_its_own(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    pending = Term("pending")
    assert stats(comparison, "qty", LEFT, pending)["rows"] == 3
    right = stats(comparison, "qty", RIGHT, pending)
    assert (right["rows"], right["low"]) == (1, "50")


def test_each_side_sums_its_own_rows_under_the_filter(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    assert (stats(comparison, "qty", LEFT)["sum"], stats(comparison, "qty", RIGHT)["sum"]) == (
        "25",
        "66",
    )
    pending = Term("pending")
    assert stats(comparison, "qty", LEFT, pending)["sum"] == "15"
    assert stats(comparison, "qty", RIGHT, pending)["sum"] == "50"
    assert stats(comparison, "status", LEFT)["sum"] is None


def test_each_side_counts_its_own_quantiles_zeros_and_common_values(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    left, right = stats(comparison, "qty", LEFT), stats(comparison, "qty", RIGHT)
    # 3, 4, 5, 6, 7 on the left; 3, 4, 9, 50 on the right.
    assert (left["q25"], left["q75"]) == (4.0, 6.0)
    assert (right["q25"], right["q75"]) == (3.75, 19.25)
    assert stats(comparison, "discount", RIGHT)["zeros"] == 2
    status = stats(comparison, "status", RIGHT)
    assert [(value["value"], value["count"]) for value in status["common"]] == [
        ("shipped", 2),
        ("lost", 1),
        ("pending", 1),
    ]
    assert (status["low"], status["high"]) == ("lost", "shipped")


def test_each_side_counts_its_own_far_values_and_what_its_text_reads_as(tmp_path: Path) -> None:
    (tmp_path / "left.csv").write_text(
        'code,n,price\na,1,"1,5"\nb,2,"2,5"\nc,2,n/a\nd,3,4\ne,50,5\n'
    )
    (tmp_path / "right.csv").write_text("code,n,price\na,1,1.5\nb,2,x\nc,2,y\nd,3,4\ne,4,5\n")
    profile = Profile(column_roles=roles(key=["code"]), rules=LITERAL)
    comparison = compare(
        read_table(tmp_path / "left.csv"), read_table(tmp_path / "right.csv"), profile
    )
    assert stats(comparison, "n", LEFT)["far_above"] == 1
    assert stats(comparison, "n", RIGHT)["far_above"] == 0
    left, right = stats(comparison, "price", LEFT), stats(comparison, "price", RIGHT)
    assert (left["reads_number"], left["reads_comma_number"]) == (2, 4)
    assert (right["reads_number"], right["reads_comma_number"]) == (3, 2)


def far_pair(tmp_path: Path) -> Comparison:
    """``n`` is 1, 2, 2, 3 and a far 50 on the left, and 4, 6, 6, 8, 9 on the right."""
    (tmp_path / "left.csv").write_text("code,n\na,1\nb,2\nc,2\nd,3\ne,50\n")
    (tmp_path / "right.csv").write_text("code,n\na,4\nb,6\nc,6\nd,8\ne,9\n")
    profile = Profile(column_roles=roles(key=["code"]), rules=LITERAL)
    return compare(read_table(tmp_path / "left.csv"), read_table(tmp_path / "right.csv"), profile)


def ends(said: Any) -> tuple[object, object]:
    """The first and the last edge of a side's histogram."""
    return said["histogram"]["edges"][0], said["histogram"]["edges"][-1]


def test_two_number_columns_are_binned_at_one_set_of_edges(tmp_path: Path) -> None:
    comparison = far_pair(tmp_path)
    left, right = stats(comparison, "n", LEFT), stats(comparison, "n", RIGHT)
    # The left's 50 is far above its fence, so its own ends are 1 and 3; the
    # right's are 4 and 9. The two share edges from 1 to 9.
    assert left["histogram"]["edges"] == right["histogram"]["edges"]
    assert ends(left) == (1, 9)
    # Each side's bars count its own rows: the left's far 50 is in no bar.
    assert (sum(left["histogram"]["counts"]), left["high"]) == (4, "50")
    assert sum(right["histogram"]["counts"]) == 5
    assert left["histogram"]["counts"][0] == 1 and right["histogram"]["counts"][0] == 0


def test_a_far_value_inside_the_shared_edges_is_in_no_bar(tmp_path: Path) -> None:
    # The left is 1 to 40 and three 100s, which are far; the right is 1 to 200.
    # The shared edges run to 200, so the 100s are inside them, and still in no bar.
    left_rows = [*range(1, 41), 100, 100, 100]
    right_rows = list(range(1, 201))
    (tmp_path / "left.csv").write_text(
        "code,n\n" + "".join(f"k{at},{n}\n" for at, n in enumerate(left_rows))
    )
    (tmp_path / "right.csv").write_text(
        "code,n\n" + "".join(f"k{at},{n}\n" for at, n in enumerate(right_rows))
    )
    profile = Profile(column_roles=roles(key=["code"]), rules=LITERAL)
    comparison = compare(
        read_table(tmp_path / "left.csv"), read_table(tmp_path / "right.csv"), profile
    )
    left, right = stats(comparison, "n", LEFT), stats(comparison, "n", RIGHT)
    assert left["histogram"]["edges"] == right["histogram"]["edges"]
    assert ends(left) == (1, 200)
    assert left["far_above"] == 3
    assert sum(left["histogram"]["counts"]) == 40
    assert (right["far_above"], sum(right["histogram"]["counts"])) == (0, 200)


def test_the_shared_edges_are_of_the_rows_the_filter_lets_through(tmp_path: Path) -> None:
    comparison = far_pair(tmp_path)
    # Rows b, c and d: 2, 2, 3 on the left and 6, 6, 8 on the right.
    middle = Or(
        (Condition("code", "=", "b"), Condition("code", "=", "c"), Condition("code", "=", "d"))
    )
    left, right = stats(comparison, "n", LEFT, middle), stats(comparison, "n", RIGHT, middle)
    assert left["histogram"]["edges"] == right["histogram"]["edges"]
    assert ends(left) == (2, 8)
    assert (sum(left["histogram"]["counts"]), sum(right["histogram"]["counts"])) == (3, 3)


def test_two_date_columns_share_edges_and_a_column_of_two_types_has_its_own(
    tmp_path: Path,
) -> None:
    (tmp_path / "left.csv").write_text(
        "code,day,mixed\na,2024-01-01,1\nb,2024-01-10,2\nc,2024-01-21,3\n"
    )
    (tmp_path / "right.csv").write_text(
        "code,day,mixed\na,2024-01-05,2024-02-01\nb,2024-02-10,2024-02-02\nc,2024-02-20,2024-03-01\n"
    )
    profile = Profile(column_roles=roles(key=["code"]), rules=LITERAL)
    comparison = compare(
        read_table(tmp_path / "left.csv"), read_table(tmp_path / "right.csv"), profile
    )
    left, right = stats(comparison, "day", LEFT), stats(comparison, "day", RIGHT)
    assert left["histogram"]["edges"] == right["histogram"]["edges"]
    assert ends(left) == ("2024-01-01", "2024-02-20")
    assert (sum(left["histogram"]["counts"]), sum(right["histogram"]["counts"])) == (3, 3)
    # A number on the left and a date on the right: each is binned alone.
    assert ends(stats(comparison, "mixed", LEFT)) == (1, 3)
    assert ends(stats(comparison, "mixed", RIGHT)) == ("2024-02-01", "2024-03-01")


def test_a_column_only_one_file_has_is_binned_alone(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    # The right's discount is 1, 0, 0, 2: no left column widens it.
    assert ends(stats(comparison, "discount", RIGHT)) == (0, 2)


def test_each_side_counts_its_own_length_std_dev_and_uniqueness(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    left, right = stats(comparison, "status", LEFT), stats(comparison, "status", RIGHT)
    # pending and shipped on the left; lost, pending and shipped on the right.
    assert (left["shortest"], left["longest"]) == (7, 7)
    assert (right["shortest"], right["longest"]) == (4, 7)
    # 3, 4, 5, 6, 7 on the left; 3, 4, 50, 9 on the right.
    assert stats(comparison, "qty", LEFT)["std"] == pytest.approx(2.5**0.5)
    assert stats(comparison, "qty", RIGHT)["std"] == pytest.approx(22.4870333, rel=1e-6)
    assert stats(comparison, "qty", LEFT)["unique"] is True
    assert stats(comparison, "discount", RIGHT)["unique"] is False


def test_each_side_counts_its_own_decimals(tmp_path: Path) -> None:
    (tmp_path / "left.csv").write_text("code,price\na,1.25\nb,3.5\n")
    (tmp_path / "right.csv").write_text("code,price\na,1.5\nb,2\n")
    profile = Profile(column_roles=roles(key=["code"]), rules=LITERAL)
    comparison = compare(
        read_table(tmp_path / "left.csv"), read_table(tmp_path / "right.csv"), profile
    )
    assert stats(comparison, "price", LEFT)["decimals"] == 2
    assert stats(comparison, "price", RIGHT)["decimals"] == 1
    assert stats(comparison, "code", LEFT)["decimals"] is None


def test_a_condition_on_a_column_one_side_lacks_lets_none_of_that_side_through(
    tmp_path: Path,
) -> None:
    """Asked of the left alone, as the grid asks it: the left has no discount to read."""
    comparison = compared(tmp_path)
    given = Condition("discount", ">", 0)
    assert stats(comparison, "qty", RIGHT, given)["rows"] == 2
    assert stats(comparison, "qty", LEFT, given)["rows"] == 0


def test_a_column_only_one_file_has_is_answered_for_that_side_only(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    assert stats(comparison, "note", LEFT)["missing"] == 1
    assert stats(comparison, "discount", RIGHT)["rows"] == 4
    with pytest.raises(ValueError, match="right file has no column"):
        stats(comparison, "note", RIGHT)
    with pytest.raises(ValueError, match="left file has no column"):
        stats(comparison, "discount", LEFT)


def test_a_column_the_comparison_lacks_or_a_side_it_has_not_is_refused(tmp_path: Path) -> None:
    comparison = compared(tmp_path)
    with pytest.raises(ValueError, match="no column"):
        comparison.stats("99", LEFT)
    with pytest.raises(ValueError, match="side"):
        comparison.stats(key(comparison, "qty"), "middle")
