"""The viewer's column conditions: ``[qty] > 5`` in the [[filter]] (10, ADR-0040).

Asked of real files the tests write, as ``test_viewer_filter.py`` asks its
search terms: a window under a lens that carries the tree the webview parsed.
The value in a condition arrives already read at its column's [[column type]],
and the engine checks that it fits rather than trusting it.

What is held is what the tab cannot check for itself: each operator over each
type; missing, which only ``= null`` finds and which fails every other test,
``!=`` included; a date against a datetime by the whole day in the column's own
zone; an ordering on text refused; a condition beside a search term; and a
column the filter names that a re-read has lost.
"""

import datetime as dt
import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import polars as pl
import pytest

from captain_grid_engine import cache
from captain_grid_engine.filtering import And, Condition, Node, Not, Or, Term, Value
from captain_grid_engine.reader import read_typed
from captain_grid_engine.viewer import View

NAME, QTY, PRICE, DAY, AT, DONE, TAGS, ZONED, KIND, STARTS = (str(at) for at in range(10))


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No typed parquet outlives a test, so each one converts from scratch."""
    cache.discard()
    yield
    cache.discard()


def orders(tmp_path: Path) -> View:
    """Five rows, one column of each type a condition reads, the last row all missing.

    ``zoned`` is held in Singapore: the first row is 23:30 on the 9th in UTC,
    and 07:30 on the 10th where the column is.
    """
    path = tmp_path / "orders.parquet"
    pl.DataFrame(
        {
            "name": ["Harrow Road", "new york", "Atlanta", "harrow road", None],
            "qty": pl.Series([12, 7, 199, 3, None], dtype=pl.Int64),
            "price": [1.5, 2.25, 12.0, None, None],
            "day": [dt.date(2025, 12, 9), dt.date(2024, 1, 2), None, dt.date(2025, 12, 10), None],
            "at": [
                dt.datetime(2025, 12, 9, 8, 30),
                dt.datetime(2025, 12, 9, 23, 59, 59),
                dt.datetime(2020, 1, 1),
                None,
                None,
            ],
            "done": [True, False, None, True, None],
            "tags": [["green", "rose"], ["orange"], [], ["Fillet"], None],
            "zoned": pl.Series(
                [dt.datetime(2025, 12, 9, 23, 30), None, None, None, None],
                dtype=pl.Datetime("us", "UTC"),
            ).dt.convert_time_zone("Asia/Singapore"),
            "kind": pl.Series(["a", "b", "a", "b", None], dtype=pl.Categorical),
            "starts": [dt.time(8), dt.time(9), None, None, None],
        }
    ).write_parquet(path)
    return View(read_typed(path))


def when(column: str, op: str, value: Value) -> Condition:
    """A condition, read as the bar writes it: ``when(QTY, ">", 5)`` for ``[qty] > 5``."""
    return Condition(column, op, value)


def names(opened: View, lens: Node) -> list[Any]:
    """The name of every row the lens lets through, as the tab parses the window."""
    return [entry[NAME] for entry in json.loads(opened.window(0, 1_000, (), lens).to_json())]


# --- each operator over each type ----------------------------------------------


@pytest.mark.parametrize(
    ("op", "value", "found"),
    [
        ("=", 7, ["new york"]),
        ("!=", 7, ["Harrow Road", "Atlanta", "harrow road"]),
        (">", 7, ["Harrow Road", "Atlanta"]),
        (">=", 12, ["Harrow Road", "Atlanta"]),
        ("<", 7, ["harrow road"]),
        ("<=", 7, ["new york", "harrow road"]),
        (">", 7.5, ["Harrow Road", "Atlanta"]),
    ],
)
def test_an_integer_column_compares_as_numbers(
    tmp_path: Path, op: str, value: Value, found: list[str]
) -> None:
    assert names(orders(tmp_path), when(QTY, op, value)) == found


def test_a_float_column_compares_as_numbers(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(PRICE, "=", 1.5)) == ["Harrow Road"]
    assert names(opened, when(PRICE, ">", 2)) == ["new york", "Atlanta"]


def test_text_equals_exactly_and_minds_case(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(NAME, "=", "harrow road")) == ["harrow road"]
    assert names(opened, when(NAME, "=", "Harrow")) == []
    assert names(opened, when(NAME, "!=", "Atlanta")) == ["Harrow Road", "new york", "harrow road"]


def test_a_categorical_column_is_text(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(KIND, "=", "a")) == ["Harrow Road", "Atlanta"]
    assert names(opened, when(KIND, "=", "neither")) == []


def test_contains_ignores_case_in_the_drawn_text_of_one_column(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(NAME, "~", "HARROW")) == ["Harrow Road", "harrow road"]
    assert names(opened, when(QTY, "~", "99")) == ["Atlanta"]
    assert names(opened, when(TAGS, "~", "fillet")) == ["harrow road"]
    assert names(opened, when(DAY, "~", "12-1")) == ["harrow road"]


def test_contains_is_literal_and_not_a_pattern(tmp_path: Path) -> None:
    assert names(orders(tmp_path), when(PRICE, "~", "2.2")) == ["new york"]
    assert names(orders(tmp_path), when(PRICE, "~", "2.")) == ["new york", "Atlanta"]


def test_a_boolean_column_compares_true_and_false(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(DONE, "=", True)) == ["Harrow Road", "harrow road"]
    assert names(opened, when(DONE, "!=", True)) == ["new york"]


def test_a_date_column_compares_as_dates(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(DAY, "=", "2025-12-09")) == ["Harrow Road"]
    assert names(opened, when(DAY, ">", "2025-12-09")) == ["harrow road"]
    assert names(opened, when(DAY, "<=", "2025-12-09")) == ["Harrow Road", "new york"]


# --- missing ---------------------------------------------------------------------


def test_null_finds_the_missing_and_not_null_the_rest(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(QTY, "=", None)) == [None]
    assert names(opened, when(PRICE, "!=", None)) == ["Harrow Road", "new york", "Atlanta"]
    assert names(opened, when(TAGS, "=", None)) == [None]


def test_a_missing_value_fails_not_equals(tmp_path: Path) -> None:
    assert names(orders(tmp_path), when(DONE, "!=", False)) == ["Harrow Road", "harrow road"]


def test_a_missing_value_fails_a_condition_and_passes_its_not(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(PRICE, "<", 100)) == ["Harrow Road", "new york", "Atlanta"]
    assert names(opened, Not(when(PRICE, "<", 100))) == ["harrow road", None]


# --- a date against a datetime ---------------------------------------------------


@pytest.mark.parametrize(
    ("op", "found"),
    [
        ("=", ["Harrow Road", "new york"]),
        ("!=", ["Atlanta"]),
        (">", []),
        (">=", ["Harrow Road", "new york"]),
        ("<", ["Atlanta"]),
        ("<=", ["Harrow Road", "new york", "Atlanta"]),
    ],
)
def test_a_date_against_a_datetime_compares_the_whole_day(
    tmp_path: Path, op: str, found: list[str]
) -> None:
    assert names(orders(tmp_path), when(AT, op, "2025-12-09")) == found


def test_a_date_and_time_against_a_datetime_compares_exactly(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(AT, "=", "2025-12-09T08:30:00")) == ["Harrow Road"]
    assert names(opened, when(AT, ">", "2025-12-09T08:30:00")) == ["new york"]
    assert names(opened, when(AT, "<", "2025-12-09T08:30:00.5")) == ["Harrow Road", "Atlanta"]


def test_a_date_against_a_zoned_datetime_is_the_day_in_the_column_s_zone(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, when(ZONED, "=", "2025-12-10")) == ["Harrow Road"]
    assert names(opened, when(ZONED, "=", "2025-12-09")) == []


def test_a_time_against_a_zoned_datetime_is_read_in_the_column_s_zone(tmp_path: Path) -> None:
    assert names(orders(tmp_path), when(ZONED, "=", "2025-12-10T07:30:00")) == ["Harrow Road"]


def test_a_time_finer_than_its_column_is_not_rounded_onto_it(tmp_path: Path) -> None:
    path = tmp_path / "millis.parquet"
    pl.DataFrame(
        {"at": pl.Series([dt.datetime(2025, 12, 9, 8, 30)], dtype=pl.Datetime("ms"))}
    ).write_parquet(path)
    opened = View(read_typed(path))
    assert opened.total((), when("0", "=", "2025-12-09T08:30:00.0005")) == 0
    assert opened.total((), when("0", "<", "2025-12-09T08:30:00.0005")) == 1


# --- with the rest of the filter ---------------------------------------------------


def test_a_condition_mixes_with_a_search_term(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert names(opened, And((Term("harrow"), when(QTY, ">", 5)))) == ["Harrow Road"]
    assert names(opened, Or((Term("york"), when(DAY, "=", "2025-12-10")))) == [
        "new york",
        "harrow road",
    ]


# --- what the engine refuses ----------------------------------------------------------


def test_an_ordering_on_text_is_refused(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="name is text; '>' needs a number or date column"):
        orders(tmp_path).window(0, 10, (), when(NAME, ">", "b"))


@pytest.mark.parametrize(
    ("condition", "said"),
    [
        (when(QTY, "=", "7"), "qty holds numbers"),
        (when(QTY, "=", True), "qty holds numbers"),
        (when(DONE, "=", 1), "done holds true or false"),
        (when(DONE, ">", True), "done is boolean"),
        (when(DAY, "=", "2025-12-9"), "day holds dates"),
        (when(DAY, "=", "2025-12-09T08:00:00"), "day holds dates"),
        (when(DAY, "=", 20251209), "day holds dates"),
        (when(AT, "=", "noon"), "at holds dates and times"),
        (when(NAME, "=", 5), "name holds text"),
        (when(TAGS, "=", "rose"), "tags is nested"),
        (when(STARTS, "=", "08:00:00"), "starts is time"),
        (when(QTY, "~", 99), "'~' looks for text"),
        (when(QTY, ">", None), "only = and != test for null"),
        (when("10", "=", 1), "no column '10'"),
    ],
)
def test_a_condition_whose_value_does_not_fit_its_column_is_refused(
    tmp_path: Path, condition: Condition, said: str
) -> None:
    with pytest.raises(ValueError, match=said):
        orders(tmp_path).total((), Not(condition))


def test_a_condition_refused_is_refused_even_after_one_like_it_ran(tmp_path: Path) -> None:
    # True == 1 in Python, so a cache keyed by the tree alone would answer it.
    opened = orders(tmp_path)
    assert opened.total((), when(QTY, "=", 1)) == 0
    with pytest.raises(ValueError, match="qty holds numbers"):
        opened.total((), when(QTY, "=", True))


def test_a_column_a_re_read_lost_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "shrinks.csv"
    path.write_text("a,b,c\n1,2,3\n4,5,6\n")
    assert View(read_typed(path)).total((), when("2", ">", 3)) == 1
    path.write_text("a,b\n1,2\n4,5\n")
    with pytest.raises(ValueError, match="no column '2' to filter by"):
        View(read_typed(path)).total((), when("2", ">", 3))
