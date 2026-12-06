"""The viewer's [[filter]]: the rows a tree of [[search term]]s lets through (09, ADR-0040).

Asked of real files the tests write, the way the tab asks: a window under a
lens that carries the filter, and the count the filter bar says. The tree is
built here as the protocol hands it on — the text was parsed in the webview,
and the engine never sees it.

What is held is what the tab cannot check for itself: that a term is found in
the text the grid draws for every [[column type]], ignoring case; that a
missing cell never matches, hidden columns and all; how ``and``, ``or`` and
``not`` combine; that a sort orders only what the filter lets through; and that
a column whose drawn text cannot hold a term is not turned into text to look.
"""

import datetime as dt
import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import polars as pl
import pytest

from captain_grid_engine import cache
from captain_grid_engine.filtering import And, Condition, Not, Or, Term, searched
from captain_grid_engine.reader import read_typed
from captain_grid_engine.result import ASCENDING, DESCENDING, Sorted
from captain_grid_engine.viewer import View


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No typed parquet outlives a test, so each one converts from scratch."""
    cache.discard()
    yield
    cache.discard()


def people(tmp_path: Path) -> View:
    """Five rows over text, number, date, datetime, flag and nested columns, one row all missing."""
    path = tmp_path / "people.parquet"
    pl.DataFrame(
        {
            "name": ["Harrow Road", "new york", "Atlanta", "rock and roll", None],
            "qty": pl.Series([12, 7, 1200, 3, None], dtype=pl.Int64),
            "price": [1.5, 2.25, 12.0, None, None],
            "day": [
                dt.date(2025, 12, 9),
                dt.date(2024, 1, 2),
                None,
                dt.date(2025, 12, 10),
                None,
            ],
            "at": [
                dt.datetime(2025, 12, 9, 8, 30),
                None,
                dt.datetime(2020, 1, 1),
                None,
                None,
            ],
            "done": [True, False, None, True, None],
            "tags": [["green", "rose"], ["orange"], [], ["Fillet"], None],
        }
    ).write_parquet(path)
    return View(read_typed(path))


def names(opened: View, lens: Any = None, sort: tuple[Sorted, ...] = ()) -> list[Any]:
    return column(opened, "0", lens, sort)


def column(opened: View, key: str, lens: Any = None, sort: tuple[Sorted, ...] = ()) -> list[Any]:
    """One column of every row the lens shows, as the tab parses the window."""
    entries = json.loads(opened.window(0, 1_000, sort, lens).to_json())
    return [entry[key] for entry in entries]


# --- what a search term matches -----------------------------------------------


def test_a_term_is_found_inside_a_text_cell_ignoring_case(tmp_path: Path) -> None:
    assert names(people(tmp_path), Term("HARROW")) == ["Harrow Road"]


def test_a_term_is_found_in_a_number_as_the_grid_draws_it(tmp_path: Path) -> None:
    # 12 and 1200 in qty, 12.0 in price, and the month of 2025-12-10.
    assert names(people(tmp_path), Term("12")) == ["Harrow Road", "Atlanta", "rock and roll"]


def grouped_numbers(tmp_path: Path) -> View:
    """A key, an integer, a float and a Decimal past a thousand, and a text column of numbers."""
    path = tmp_path / "grouped.parquet"
    pl.DataFrame(
        {
            "key": ["a", "b", "c"],
            "n": pl.Series([100123, 7, None], dtype=pl.Int64),
            "x": [5.5, 1234567.25, None],
            "d": pl.Series(["9", "4100123.50", None], dtype=pl.Decimal(12, 2)),
            "text": ["100123", "3,2", "1,000"],
        }
    ).write_parquet(path)
    return View(read_typed(path))


@pytest.mark.parametrize("term", ["100123", "100,123"])
def test_a_number_is_found_by_its_grouped_text_and_by_its_text_without_groups(
    tmp_path: Path, term: str
) -> None:
    # 100,123 in n, and 4,100,123.50 in d.
    assert names(grouped_numbers(tmp_path), Term(term)) == ["a", "b"]


def test_a_float_is_found_by_its_grouped_text(tmp_path: Path) -> None:
    assert names(grouped_numbers(tmp_path), Term("234,567.2")) == ["b"]


def test_a_text_column_is_searched_as_written(tmp_path: Path) -> None:
    opened = grouped_numbers(tmp_path)
    assert names(opened, Term("3,2")) == ["b"]
    assert names(opened, Term("1,000")) == ["c"]


def test_a_column_search_finds_a_grouped_number(tmp_path: Path) -> None:
    assert names(grouped_numbers(tmp_path), Condition("1", "~", "100,123")) == ["a"]


def test_a_condition_on_a_number_compares_the_value_not_its_groups(tmp_path: Path) -> None:
    assert names(grouped_numbers(tmp_path), Condition("1", ">", 1000)) == ["a"]


def test_a_float_is_searched_as_polars_prints_it(tmp_path: Path) -> None:
    assert names(people(tmp_path), Term("2.25")) == ["new york"]


def test_a_date_is_searched_as_it_is_printed(tmp_path: Path) -> None:
    assert names(people(tmp_path), Term("2025-12-9")) == []
    assert names(people(tmp_path), Term("2025-12-09")) == ["Harrow Road"]


def test_a_datetime_is_searched_as_the_grid_draws_it(tmp_path: Path) -> None:
    assert names(people(tmp_path), Term("08:30:00")) == ["Harrow Road"]


def test_a_boolean_is_searched_as_its_word(tmp_path: Path) -> None:
    assert names(people(tmp_path), Term("FALSE")) == ["new york"]


def test_a_nested_column_is_searched_as_its_json(tmp_path: Path) -> None:
    assert names(people(tmp_path), Term("fillet")) == ["rock and roll"]
    assert names(people(tmp_path), Term('"orange"')) == ["new york"]


def test_a_term_is_matched_literally_and_not_as_a_pattern(tmp_path: Path) -> None:
    assert names(people(tmp_path), Term("a.lanta")) == []
    assert names(people(tmp_path), Term("1.5")) == ["Harrow Road"]


def test_a_missing_cell_never_matches(tmp_path: Path) -> None:
    opened = people(tmp_path)
    assert names(opened, Term("null")) == []
    assert names(opened, Term("None")) == []


def test_not_lets_through_the_row_whose_every_cell_is_missing(tmp_path: Path) -> None:
    # Missing matches nothing, so the row matches "not" anything.
    assert names(people(tmp_path), Not(Term("a"))) == [None]


def test_every_column_is_searched_whether_or_not_the_grid_shows_it(tmp_path: Path) -> None:
    # The engine is never told what is hidden: the filter searches the source.
    assert names(people(tmp_path), Term("rose")) == ["Harrow Road"]


# --- how terms combine ---------------------------------------------------------


def test_and_wants_every_term(tmp_path: Path) -> None:
    lens = And((Term("green"), Term("rose")))
    assert names(people(tmp_path), lens) == ["Harrow Road"]


def test_or_wants_any_term(tmp_path: Path) -> None:
    lens = Or((Term("new york"), Term("atlanta")))
    assert names(people(tmp_path), lens) == ["new york", "Atlanta"]


def test_not_wants_the_term_absent(tmp_path: Path) -> None:
    lens = And((Term("o"), Not(Term("rose"))))
    assert names(people(tmp_path), lens) == ["new york", "rock and roll"]


def test_a_term_holding_a_keyword_is_one_term(tmp_path: Path) -> None:
    assert names(people(tmp_path), Term("rock and roll")) == ["rock and roll"]


def test_a_nested_tree_combines_as_it_is_built(tmp_path: Path) -> None:
    lens = Or((And((Term("green"), Term("rose"))), Term("fillet")))
    assert names(people(tmp_path), lens) == ["Harrow Road", "rock and roll"]


# --- what the grid is told -------------------------------------------------------


def test_the_window_counts_only_what_the_filter_lets_through(tmp_path: Path) -> None:
    opened = people(tmp_path)
    window = opened.window(0, 1_000, (), Or((Term("york"), Term("atlanta"))))
    assert window.total == 2
    assert opened.total((), Or((Term("york"), Term("atlanta")))) == 2


def test_a_filtered_row_keeps_its_number_in_the_source(tmp_path: Path) -> None:
    assert column(people(tmp_path), "row", Or((Term("york"), Term("atlanta")))) == [1, 2]


def test_a_filtered_row_s_position_is_its_place_in_what_is_shown(tmp_path: Path) -> None:
    lens = Or((Term("york"), Term("atlanta")))
    assert column(people(tmp_path), "position", lens) == [0, 1]


def test_a_filter_matching_nothing_is_an_empty_grid_with_a_count_of_nought(
    tmp_path: Path,
) -> None:
    opened = people(tmp_path)
    window = opened.window(0, 1_000, (), Term("caca"))
    assert window.total == 0
    assert json.loads(window.to_json()) == []
    assert opened.total((), Term("caca")) == 0


def test_a_sort_orders_only_the_filtered_rows(tmp_path: Path) -> None:
    opened = people(tmp_path)
    lens = Not(Term("york"))
    by_qty = (Sorted("1", DESCENDING),)
    assert names(opened, lens, by_qty) == ["Atlanta", "Harrow Road", "rock and roll", None]
    assert column(opened, "row", lens, by_qty) == [2, 0, 3, 4]
    assert opened.window(0, 1_000, by_qty, lens).total == 4


def test_a_later_window_under_a_filter_starts_where_it_is_asked(tmp_path: Path) -> None:
    opened = people(tmp_path)
    lens = Term("o")
    entries = json.loads(opened.window(1, 1, (Sorted("0", ASCENDING),), lens).to_json())
    assert [entry["0"] for entry in entries] == ["new york"]


def test_locate_finds_a_row_among_the_filtered_ones(tmp_path: Path) -> None:
    opened = people(tmp_path)
    lens = Or((Term("york"), Term("atlanta")))
    assert opened.locate(2, (), lens) == 1
    assert opened.locate(2, (Sorted("0", ASCENDING),), lens) == 0


def test_a_filter_run_and_abandoned_leaves_the_one_on_screen_held(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    opened = people(tmp_path)
    on_screen, abandoned = Term("york"), Term("atlanta")
    opened.total((), on_screen)
    opened.total((), abandoned)
    frame = opened.table.frame
    scanned: list[object] = []
    monkeypatch.setattr(type(frame), "with_row_index", lambda *args, **kwargs: scanned.append(args))
    assert opened.total((), on_screen) == 1
    assert scanned == [], "the filter on screen was scanned for again"


def test_locate_puts_a_row_the_filter_left_out_at_the_top(tmp_path: Path) -> None:
    assert people(tmp_path).locate(0, (), Term("york")) == 0


def test_a_column_may_have_the_name_of_the_row_number_the_filter_adds(tmp_path: Path) -> None:
    """A file can call a column anything, so the row number a filter keeps never meets it."""
    path = tmp_path / "rows.csv"
    path.write_text("code,row\na,x2000\nb,y\n")
    opened = View(read_typed(path))
    assert column(opened, "0", Term("2000")) == ["a"]
    assert column(opened, "0", Condition("1", "=", "y")) == ["b"]


def rows_named_row(tmp_path: Path) -> View:
    """A file with a column called ``row``, and one called ``row_`` beside it."""
    path = tmp_path / "rows.csv"
    path.write_text("code,row,row_\na,x2000,p\nb,y,q\nc,x2000z,r\n")
    return View(read_typed(path))


def test_a_filter_on_a_file_with_a_row_column_sorts_only_what_it_lets_through(
    tmp_path: Path,
) -> None:
    opened = rows_named_row(tmp_path)
    by_row = (Sorted("1", DESCENDING),)
    assert column(opened, "0", Term("2000"), by_row) == ["c", "a"]
    assert column(opened, "row", Term("2000"), by_row) == [2, 0]
    assert column(opened, "0", Condition("2", "=", "q")) == ["b"]


def test_a_filter_on_a_file_with_a_row_column_counts_and_copies_only_what_it_lets_through(
    tmp_path: Path,
) -> None:
    opened = rows_named_row(tmp_path)
    assert opened.stats("1", Term("2000")).to_dict()["rows"] == 2
    assert opened.stats("2", Condition("1", "=", "y")).to_dict()["rows"] == 1
    assert opened.copy(None, ["0", "1", "2"], True, (), Term("2000")) == (
        "code\trow\trow_\r\na\tx2000\tp\r\nc\tx2000z\tr\r\n"
    )


def patterns(tmp_path: Path) -> View:
    """A file whose columns are named as polars reads a pattern: ``^.*$`` and ``*``."""
    path = tmp_path / "patterns.csv"
    path.write_text("code,^.*$,*\na,x2000,p\nb,y,q2000\nc,z,r\n")
    return View(read_typed(path))


def test_a_column_named_like_a_pattern_is_filtered_as_one_column(tmp_path: Path) -> None:
    """Polars reads ``pl.col("^.*$")`` as every column, and ``pl.col("*")`` too."""
    opened = patterns(tmp_path)
    assert column(opened, "0", Term("2000")) == ["a", "b"]
    assert column(opened, "0", Term("a")) == ["a"]
    assert column(opened, "0", Condition("1", "=", "y")) == ["b"]
    assert column(opened, "0", Condition("2", "~", "R")) == ["c"]
    assert column(opened, "0", Condition("1", "~", "b")) == []


def test_a_column_named_like_a_pattern_sorts_counts_and_copies_as_one_column(
    tmp_path: Path,
) -> None:
    opened = patterns(tmp_path)
    assert column(opened, "0", None, (Sorted("2", DESCENDING),)) == ["c", "b", "a"]
    assert opened.stats("1", Term("2000")).to_dict()["rows"] == 2
    assert opened.copy(None, ["2"], True, (), Condition("1", "=", "x2000")) == "*\r\np\r\n"


# --- what a term costs --------------------------------------------------------------


@pytest.mark.parametrize(
    ("dtype", "term", "holds"),
    [
        (pl.Int64, "harrow", False),
        (pl.Int64, "12", True),
        (pl.Int64, "-1", True),
        (pl.Int64, "100,123", True),
        (pl.Float64, "1,234.5", True),
        (pl.Decimal(12, 2), "1,234.50", True),
        (pl.Float64, "1.5", True),
        (pl.Float64, "NaN", True),
        (pl.Float64, "1e+20", True),
        (pl.Float64, "road", False),
        (pl.Date, "2025-12", True),
        (pl.Date, "dec", False),
        (pl.Datetime("us"), "08:30", True),
        (pl.Datetime("us"), "utc", False),
        (pl.Datetime("us", "Europe/London"), "gmt", True),
        (pl.Time, "08:30", True),
        (pl.Time, "am", False),
        (pl.Duration("us"), "p3dt2h", True),
        (pl.Duration("us"), "0.5S", True),
        (pl.Duration("us"), "3d 2h", False),
        (pl.Duration("us"), "week", False),
        (pl.Boolean, "TRUE", True),
        (pl.Boolean, "yes", False),
        (pl.String, "anything at all", True),
        (pl.List(pl.String), "harrow", True),
    ],
)
def test_a_column_is_searched_only_where_its_drawn_text_could_hold_the_term(
    dtype: pl.DataType, term: str, holds: bool
) -> None:
    schema = pl.Schema({"c": dtype})
    assert searched(schema, term) == (["c"] if holds else [])


def test_a_term_no_column_can_hold_matches_no_row(tmp_path: Path) -> None:
    path = tmp_path / "numbers.parquet"
    pl.DataFrame({"n": [1, 2, 3]}).write_parquet(path)
    opened = View(read_typed(path))
    assert opened.total((), Term("harrow")) == 0
    assert opened.total((), Not(Term("harrow"))) == 3
