"""A viewer's [[column stats]]: what one column holds, over the rows the [[filter]] lets through.

Asked of real files the tests write, the way the tab asks: one column by its
key, under the lens on screen. Held here is what the Columns page cannot work
out for itself — each stat per [[column type]], that a filter narrows them,
that a missing value is not empty text, and a histogram's bins and edges. The
shares the page draws are its own arithmetic over the counts and the rows
counted, so the counts are what is checked.
"""

import datetime as dt
import json
from collections.abc import Iterator, Sequence
from math import inf, nan
from pathlib import Path
from typing import Any

import polars as pl
import pytest

from captain_grid_engine import cache
from captain_grid_engine.filtering import And, Condition, Term
from captain_grid_engine.reader import read_typed
from captain_grid_engine.viewer import View


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No typed parquet outlives a test, so each one converts from scratch."""
    cache.discard()
    yield
    cache.discard()


def shop(tmp_path: Path) -> View:
    """Six rows over text, number, date, datetime, flag and nested columns, with gaps in each."""
    path = tmp_path / "shop.parquet"
    pl.DataFrame(
        {
            "city": ["paris", "paris", "lyon", "", None, "paris"],
            "qty": pl.Series([1, 5, 5, 9, None, 3], dtype=pl.Int64),
            "price": [1.5, 2.0, None, 4.5, 3.0, 2.0],
            "day": [
                dt.date(2024, 1, 1),
                dt.date(2024, 1, 21),
                dt.date(2024, 1, 11),
                None,
                dt.date(2024, 1, 1),
                dt.date(2024, 1, 3),
            ],
            "at": [
                dt.datetime(2024, 1, 1, 0, 0),
                None,
                dt.datetime(2024, 1, 1, 20, 0),
                None,
                None,
                None,
            ],
            "done": [True, False, True, None, True, False],
            "tags": [["a"], None, [], ["b", "c"], None, ["a"]],
        }
    ).write_parquet(path)
    return View(read_typed(path))


def csv(path: Path, **columns: Sequence[str | None]) -> View:
    """A csv of text columns, quoted where a value holds the delimiter, opened as the tab would."""
    pl.DataFrame(columns).write_csv(path)
    return View(read_typed(path))


def stats(opened: View, key: str, filter: Any = None) -> dict[str, Any]:
    """One column's stats as the tab reads them off the wire."""
    return json.loads(json.dumps(opened.stats(key, filter).to_dict()))


# --- every type ----------------------------------------------------------------


def test_every_column_says_the_rows_counted_its_missing_and_its_distinct(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "0")
    assert said["column"] == "0"
    assert said["type"] == "text"
    assert said["rows"] == 6
    assert said["missing"] == 1
    # paris, lyon and the empty text: a missing value is not one of them.
    assert said["distinct"] == 3


def test_a_missing_value_is_not_empty_text(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "0")
    common = {value["value"]: value["count"] for value in said["common"]}
    assert common == {"paris": 3, "lyon": 1, "": 1}
    assert None not in common


def test_a_nested_column_says_what_is_missing_and_nothing_of_its_values(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "6")
    assert said["type"] == "nested"
    assert said["missing"] == 2 and said["distinct"] is None
    assert said["common"] == []
    assert said["low"] is None and said["histogram"] is None
    assert said["trues"] is None


# --- text ------------------------------------------------------------------------


def test_text_names_its_five_most_common_values_and_the_rest_as_other(tmp_path: Path) -> None:
    fruit = ["apple"] * 6 + ["pear"] * 5 + ["fig"] * 4 + ["kiwi"] * 3 + ["lime"] * 2 + ["a", "b"]
    said = stats(csv(tmp_path / "fruit.csv", fruit=fruit), "0")
    assert [(value["value"], value["count"]) for value in said["common"]] == [
        ("apple", 6),
        ("pear", 5),
        ("fig", 4),
        ("kiwi", 3),
        ("lime", 2),
    ]
    assert said["common_other"] == 2


def test_values_as_common_as_each_other_are_named_in_order(tmp_path: Path) -> None:
    code = ["b", "c", "a", "d", "c", "a", "b", "f", "e", "e", "f", "d", "g", "g"]
    said = stats(csv(tmp_path / "tied.csv", code=code), "0")
    assert [value["value"] for value in said["common"]] == ["a", "b", "c", "d", "e"]


def test_a_text_column_of_all_different_values_says_so_and_names_none(tmp_path: Path) -> None:
    said = stats(
        csv(tmp_path / "towns.csv", town=["Acevedoville", "Bensonview", None, "Lyon"]), "0"
    )
    assert said["unique"] is True
    assert said["common"] == [] and said["common_other"] == 0
    assert said["distinct"] == 3


def test_a_text_column_with_a_value_twice_is_not_unique(tmp_path: Path) -> None:
    said = stats(csv(tmp_path / "towns.csv", town=["Lyon", "Paris", "Lyon"]), "0")
    assert said["unique"] is False
    assert [value["value"] for value in said["common"]] == ["Lyon", "Paris"]


def test_a_text_column_of_one_value_names_it_rather_than_calling_it_unique(
    tmp_path: Path,
) -> None:
    said = stats(csv(tmp_path / "one.csv", town=["Lyon", None]), "0")
    assert said["unique"] is False
    assert said["common"] == [{"value": "Lyon", "count": 1}]


def test_a_column_of_any_type_says_whether_it_is_unique(tmp_path: Path) -> None:
    path = tmp_path / "ids.parquet"
    pl.DataFrame(
        {
            "id": pl.Series([3, 1, None, 2], dtype=pl.Int64),
            "twice": pl.Series([3, 1, 3, None], dtype=pl.Int64),
            "one": pl.Series([7, None, None, None], dtype=pl.Int64),
            "day": [dt.date(2024, 1, 1), dt.date(2024, 1, 2), None, dt.date(2024, 1, 5)],
        }
    ).write_parquet(path)
    opened = View(read_typed(path))
    assert stats(opened, "0")["unique"] is True
    assert stats(opened, "1")["unique"] is False
    # One value is not called unique, as a text column's is not.
    assert stats(opened, "2")["unique"] is False
    assert stats(opened, "3")["unique"] is True
    shopped = shop(tmp_path)
    # The shop's floats hold 2.0 twice; its flags and dates repeat too.
    for key in ("1", "2", "3", "5"):
        assert stats(shopped, key)["unique"] is False, key
    assert stats(shopped, "4")["unique"] is True


def test_a_nested_column_does_not_say_whether_it_is_unique(tmp_path: Path) -> None:
    assert stats(shop(tmp_path), "6")["unique"] is None


# --- length ----------------------------------------------------------------------


def test_a_text_column_says_its_shortest_and_longest_value_in_characters(tmp_path: Path) -> None:
    # Characters, not bytes: "日本語" is 3 characters and 9 bytes, "naïve" 5 and 6.
    said = stats(csv(tmp_path / "words.csv", word=["日本語", "naïve", None, "é", "naïve"]), "0")
    assert (said["shortest"], said["longest"]) == (1, 5)


def test_empty_text_is_a_value_of_no_characters(tmp_path: Path) -> None:
    path = tmp_path / "blank.parquet"
    pl.DataFrame({"t": ["", "abc", None]}).write_parquet(path)
    said = stats(View(read_typed(path)), "0")
    assert (said["shortest"], said["longest"]) == (0, 3)


def test_the_length_follows_the_filter(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "0", Condition("0", "=", "paris"))
    assert (said["shortest"], said["longest"]) == (5, 5)


def test_a_text_column_with_no_values_has_no_length(tmp_path: Path) -> None:
    path = tmp_path / "none.parquet"
    pl.DataFrame({"t": pl.Series([None, None], dtype=pl.String)}).write_parquet(path)
    said = stats(View(read_typed(path)), "0")
    assert said["shortest"] is None and said["longest"] is None


def test_only_a_text_column_has_a_length(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("1", "2", "3", "4", "5", "6"):
        said = stats(opened, key)
        assert said["shortest"] is None and said["longest"] is None, key


# --- std dev ---------------------------------------------------------------------


def test_a_number_column_says_its_sample_std_dev(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1")
    # 1, 5, 5, 9, 3: the mean is 4.6, and the squares sum to 35.2 over n - 1 = 4.
    assert said["std"] == pytest.approx(8.8**0.5)


def test_a_float_column_s_std_dev_is_of_its_finite_values(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [1.0, nan, inf, None, 2.0, 6.0, -inf]), "0")
    # 1, 2, 6: the mean is 3, and the squares sum to 14 over n - 1 = 2.
    assert said["std"] == pytest.approx(7**0.5)


def test_a_128_bit_column_says_its_std_dev(tmp_path: Path) -> None:
    path = tmp_path / "wide.parquet"
    pl.DataFrame(
        {"n": pl.Series([2**100, 2**100 + 2**90, 2**100 + 2 * 2**90], dtype=pl.UInt128)}
    ).write_parquet(path)
    assert stats(View(read_typed(path)), "0")["std"] == pytest.approx(2.0**90)


def test_a_number_column_of_one_value_has_no_std_dev(tmp_path: Path) -> None:
    # A sample std dev needs two values: n - 1 is 0.
    said = stats(floats(tmp_path, [4.0, nan, None]), "0")
    assert said["std"] is None


def test_a_std_dev_that_overflows_is_null(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [HUGE, -HUGE]), "0")
    assert said["std"] is None
    json.dumps(floats(tmp_path, [HUGE, -HUGE]).stats("0").to_dict(), allow_nan=False)


def test_the_std_dev_follows_the_filter(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1", Condition("1", ">", 4))
    # 5, 5, 9: the mean is 19 / 3.
    assert said["std"] == pytest.approx((16 / 3) ** 0.5)


def test_only_a_number_column_has_a_std_dev(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("0", "3", "4", "5", "6"):
        assert stats(opened, key)["std"] is None, key


# --- quantiles, zeros and negatives ---------------------------------------------


def test_a_number_column_says_its_25_and_75_percent_quantiles(tmp_path: Path) -> None:
    path = tmp_path / "four.parquet"
    pl.DataFrame({"n": pl.Series([4, 1, None, 3, 2], dtype=pl.Int64)}).write_parquet(path)
    said = stats(View(read_typed(path)), "0")
    # 1, 2, 3, 4, with a straight line between two values, as the median has.
    assert (said["q25"], said["q75"]) == (1.75, 3.25)


def test_a_float_column_s_quantiles_zeros_and_negatives_are_of_its_finite_values(
    tmp_path: Path,
) -> None:
    said = stats(floats(tmp_path, [0.0, -1.5, nan, -inf, 2.0, 0.0, None, inf, 4.0]), "0")
    # -1.5, 0, 0, 2, 4: NaN and the infinities are left out, as the mean leaves them.
    assert (said["q25"], said["q75"]) == (0.0, 2.0)
    assert (said["zeros"], said["negatives"]) == (2, 1)


def test_a_128_bit_column_says_its_quantiles(tmp_path: Path) -> None:
    path = tmp_path / "wide.parquet"
    pl.DataFrame(
        {"n": pl.Series([2**100, 2**100 + 2**90, 2**100 + 2 * 2**90], dtype=pl.UInt128)}
    ).write_parquet(path)
    said = stats(View(read_typed(path)), "0")
    assert said["q25"] == pytest.approx(2.0**100 + 2.0**89)
    assert (said["zeros"], said["negatives"]) == (0, 0)


def test_the_quantiles_zeros_and_negatives_follow_the_filter(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1", Condition("1", ">", 4))
    # 5, 5, 9.
    assert (said["q25"], said["q75"]) == (5.0, 7.0)
    assert (said["zeros"], said["negatives"]) == (0, 0)


def test_a_number_column_with_no_values_has_no_quantiles(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [nan, None]), "0")
    assert said["q25"] is None and said["q75"] is None
    assert (said["zeros"], said["negatives"]) == (0, 0)


def test_a_date_column_s_quantiles_are_dates(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "3")
    # 01-01 twice, 01-03, 01-11 and 01-21.
    assert (said["q25"], said["q75"]) == ("2024-01-01", "2024-01-11")


def test_a_datetime_column_s_quantiles_are_datetimes(tmp_path: Path) -> None:
    # 00:00 and 20:00: a quarter of the way is 05:00.
    said = stats(shop(tmp_path), "4")
    assert (said["q25"], said["q75"]) == ("2024-01-01 05:00:00", "2024-01-01 15:00:00")


def test_only_a_number_column_counts_its_zeros_and_negatives(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("0", "3", "4", "5", "6"):
        said = stats(opened, key)
        assert said["zeros"] is None and said["negatives"] is None, key
    for key in ("0", "5", "6"):
        said = stats(opened, key)
        assert said["q25"] is None and said["q75"] is None, key


# --- the most common values of any type -------------------------------------------


def test_a_number_column_names_its_five_most_common_values(tmp_path: Path) -> None:
    path = tmp_path / "counts.parquet"
    values = [7] * 4 + [3] * 3 + [9] * 2 + [1, 2, 5, 8] + [None] * 5
    pl.DataFrame({"n": pl.Series(values, dtype=pl.Int64)}).write_parquet(path)
    said = stats(View(read_typed(path)), "0")
    # Ties in the values' order; a missing value is not one of them, though it is the most.
    assert [(value["value"], value["count"]) for value in said["common"]] == [
        ("7", 4),
        ("3", 3),
        ("9", 2),
        ("1", 1),
        ("2", 1),
    ]
    assert said["common_other"] == 2


def test_a_float_column_s_common_values_are_of_its_finite_values(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [nan, nan, nan, 1.5, 1.5, inf, inf, inf, 2.0]), "0")
    assert [(value["value"], value["count"]) for value in said["common"]] == [
        ("1.5", 2),
        ("2.0", 1),
    ]


def test_a_date_column_names_its_common_values_as_dates(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "3")
    assert [(value["value"], value["count"]) for value in said["common"]][:2] == [
        ("2024-01-01", 2),
        ("2024-01-03", 1),
    ]


def test_a_unique_number_column_names_none_of_its_values(tmp_path: Path) -> None:
    path = tmp_path / "ids.parquet"
    pl.DataFrame({"id": pl.Series([3, 1, 2], dtype=pl.Int64)}).write_parquet(path)
    said = stats(View(read_typed(path)), "0")
    assert said["common"] == [] and said["common_other"] == 0


def test_the_common_values_follow_the_filter(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1", Condition("1", ">", 4))
    assert [(value["value"], value["count"]) for value in said["common"]] == [("5", 2), ("9", 1)]


# --- a text's order ------------------------------------------------------------------


def test_a_text_column_says_its_min_and_max_in_text_order(tmp_path: Path) -> None:
    said = stats(csv(tmp_path / "words.csv", word=["pear", "Apple", None, "fig", "pear"]), "0")
    # In the order of the characters' code points: a capital comes before a small letter.
    assert (said["low"], said["high"]) == ("Apple", "pear")


def test_empty_text_is_the_min_of_a_text_column(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "0")
    assert (said["low"], said["high"]) == ("", "paris")


def test_a_text_column_with_no_values_has_no_min_or_max(tmp_path: Path) -> None:
    path = tmp_path / "none.parquet"
    pl.DataFrame({"t": pl.Series([None, None], dtype=pl.String)}).write_parquet(path)
    said = stats(View(read_typed(path)), "0")
    assert said["low"] is None and said["high"] is None


# --- a date's median -------------------------------------------------------------


def test_a_date_column_says_its_median_as_a_date(tmp_path: Path) -> None:
    # 2024-01-01 twice, 01-03, 01-11 and 01-21: the middle one.
    assert stats(shop(tmp_path), "3")["median"] == "2024-01-03"


def test_a_date_median_between_two_days_is_the_first_of_them(tmp_path: Path) -> None:
    path = tmp_path / "two.parquet"
    pl.DataFrame({"d": [dt.date(2024, 1, 2), dt.date(2024, 1, 3)]}).write_parquet(path)
    assert stats(View(read_typed(path)), "0")["median"] == "2024-01-02"


def test_a_datetime_column_says_its_median_as_a_datetime(tmp_path: Path) -> None:
    # 00:00 and 20:00: the median is halfway, at 10:00.
    assert stats(shop(tmp_path), "4")["median"] == "2024-01-01 10:00:00"


def test_a_date_column_with_no_values_has_no_median(tmp_path: Path) -> None:
    assert stats(shop(tmp_path), "3", Condition("1", ">", 100))["median"] is None


# --- patterns --------------------------------------------------------------------


def test_no_column_counts_its_patterns(tmp_path: Path) -> None:
    """The text patterns went with the stats popover (ADR-0109): nothing counts or sends them."""
    opened = shop(tmp_path)
    for key in ("0", "1", "2", "3", "4", "5", "6"):
        said = stats(opened, key)
        assert "patterns" not in said and "pattern_other" not in said, key


# --- ranges and histograms -----------------------------------------------------------


def test_a_number_column_says_its_range_and_how_its_values_spread(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1")
    assert said["type"] == "integer"
    assert (said["low"], said["high"]) == ("1", "9")
    histogram = said["histogram"]
    assert len(histogram["counts"]) == 20
    assert len(histogram["edges"]) == 21
    assert sum(histogram["counts"]) == said["rows"] - said["missing"]
    assert histogram["edges"][0] == 1 and histogram["edges"][-1] == 9
    assert histogram["counts"][0] == 1 and histogram["counts"][-1] == 1


def test_a_number_column_says_its_mean_and_median(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1")
    # 1, 5, 5, 9, 3 and a missing value, which is neither.
    assert said["mean"] == pytest.approx(4.6)
    assert said["median"] == 5


def test_a_float_column_s_mean_and_median_are_of_its_finite_values(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [1.0, nan, inf, None, 2.0, 6.0]), "0")
    assert said["mean"] == 3 and said["median"] == 2


def test_an_all_missing_number_column_has_no_mean_or_median(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [None, nan]), "0")
    assert said["mean"] is None and said["median"] is None


def test_a_number_column_with_no_values_has_no_sum(tmp_path: Path) -> None:
    # As its mean has none: the two cells agree.
    said = stats(floats(tmp_path, [None, nan, inf]), "0")
    assert said["sum"] is None and said["mean"] is None
    path = tmp_path / "blank.parquet"
    pl.DataFrame({"n": pl.Series([None, None], dtype=pl.Int64)}).write_parquet(path)
    assert stats(View(read_typed(path)), "0")["sum"] is None
    assert stats(shop(tmp_path), "1", Condition("1", ">", 100))["sum"] is None


def test_only_a_number_column_has_a_mean(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("0", "3", "4", "5", "6"):
        assert stats(opened, key)["mean"] is None, key


def test_only_a_number_a_date_or_a_datetime_column_has_a_median(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("0", "5", "6"):
        assert stats(opened, key)["median"] is None, key


def test_an_integer_column_says_its_sum_as_its_full_digits(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1")
    # 1, 5, 5, 9, 3 and a missing value, which is not zero.
    assert said["sum"] == "23"


def test_a_float_column_s_sum_is_of_its_finite_values(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [1.0, nan, inf, None, 2.0, 6.5]), "0")
    assert said["sum"] == 9.5


def test_only_a_number_column_has_a_sum(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("0", "3", "4", "5", "6"):
        assert stats(opened, key)["sum"] is None, key


def test_the_sum_follows_the_filter(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1", Condition("1", ">", 4))
    assert said["sum"] == "19"


def test_an_integer_sum_past_int64_s_limit_is_exact(tmp_path: Path) -> None:
    path = tmp_path / "big.parquet"
    most = 2**63 - 1
    pl.DataFrame({"n": pl.Series([most, most, 3], dtype=pl.Int64)}).write_parquet(path)
    # Int64 wraps this to 1; the sum is 2 ** 64 + 1, every digit kept.
    assert stats(View(read_typed(path)), "0")["sum"] == "18446744073709551617"


def test_a_128_bit_sum_is_exact_or_not_said(tmp_path: Path) -> None:
    path = tmp_path / "wide.parquet"
    pl.DataFrame(
        {
            "small": pl.Series([2**100, 7], dtype=pl.UInt128),
            "past": pl.Series([2**128 - 1, 1], dtype=pl.UInt128),
            "near": pl.Series([2**126, 2**126], dtype=pl.Int128),
        }
    ).write_parquet(path)
    opened = View(read_typed(path))
    assert stats(opened, "0")["sum"] == str(2**100 + 7)
    # Past what an Int128 holds, or near it: no sum is said, never a wrapped one.
    assert stats(opened, "1")["sum"] is None
    assert stats(opened, "2")["sum"] is None


def test_an_integer_sum_past_2_to_the_53_keeps_every_digit(tmp_path: Path) -> None:
    path = tmp_path / "past53.parquet"
    pl.DataFrame({"n": pl.Series([2**53, 1], dtype=pl.Int64)}).write_parquet(path)
    # As a JSON number this would read 9007199254740992, one short.
    assert stats(View(read_typed(path)), "0")["sum"] == "9007199254740993"


def test_a_float_column_s_range_is_printed_as_polars_prints_it(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "2")
    assert (said["low"], said["high"]) == ("1.5", "4.5")
    assert sum(said["histogram"]["counts"]) == 5


def floats(tmp_path: Path, values: Sequence[float | None]) -> View:
    """One float column of ``values``, NaN and the infinities kept as parquet keeps them."""
    path = tmp_path / "floats.parquet"
    pl.DataFrame({"x": pl.Series(values, dtype=pl.Float64)}).write_parquet(path)
    return View(read_typed(path))


def test_a_float_column_s_range_is_its_finite_values_and_it_counts_the_rest(
    tmp_path: Path,
) -> None:
    said = stats(floats(tmp_path, [1.5, -inf, 4.5, nan, None, inf, 2.0]), "0")
    assert (said["low"], said["high"]) == ("1.5", "4.5")
    edges = said["histogram"]["edges"]
    assert (edges[0], edges[-1]) == (1.5, 4.5)
    assert said["not_finite"] == 3


def test_a_float_column_s_bars_and_not_finite_add_up_to_the_values_present(
    tmp_path: Path,
) -> None:
    said = stats(floats(tmp_path, [1.0, nan, nan, None, 3.0, -inf, 2.0, 2.0]), "0")
    present = said["rows"] - said["missing"]
    assert sum(said["histogram"]["counts"]) + said["not_finite"] == present == 7


def test_a_float_column_of_only_finite_values_has_none_not_finite(tmp_path: Path) -> None:
    assert stats(shop(tmp_path), "2")["not_finite"] == 0


def test_a_float_column_with_no_finite_value_has_no_histogram(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [nan, inf, None, -inf]), "0")
    assert said["histogram"] is None
    assert said["low"] is None and said["high"] is None
    assert said["not_finite"] == said["rows"] - said["missing"] == 3


HUGE = 1.7e308
"""A finite float: two of them add up past what a float holds."""


@pytest.mark.parametrize(
    "values",
    [
        [HUGE, HUGE],
        [HUGE] * 2000 + [-HUGE] * 2000,
        [HUGE, -HUGE],
        [HUGE, HUGE, 1.0],
    ],
    ids=["sum-is-inf", "sum-is-nan", "range-is-inf", "sum-is-inf-with-bars"],
)
def test_the_answer_for_finite_values_that_overflow_is_valid_json(
    tmp_path: Path, values: list[float]
) -> None:
    # A JSON number has no Infinity or NaN: the tab cannot parse a line that holds
    # one, and its row stays in "counting".
    json.dumps(floats(tmp_path, values).stats("0").to_dict(), allow_nan=False)


def test_a_mean_and_a_sum_that_overflow_are_null_and_the_rest_are_said(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [HUGE, HUGE]), "0")
    assert said["mean"] is None and said["sum"] is None
    assert (said["low"], said["high"]) == ("1.7e+308", "1.7e+308")
    assert said["median"] == HUGE
    assert said["histogram"]["counts"] == [2]
    assert said["not_finite"] == 0


def test_a_sum_that_overflows_on_the_way_and_gives_nan_is_null(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [HUGE] * 2000 + [-HUGE] * 2000), "0")
    assert said["mean"] is None and said["sum"] is None


def test_a_range_past_what_a_float_holds_has_no_bars_and_no_median(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [HUGE, -HUGE]), "0")
    assert said["histogram"] is None
    assert said["median"] is None
    assert (said["low"], said["high"]) == ("-1.7e+308", "1.7e+308")
    # These two add up to a value a float holds, so they are said.
    assert said["sum"] == 0 and said["mean"] == 0


def test_a_range_a_float_holds_has_its_bars_whatever_the_sum_does(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [HUGE, HUGE, 1.0]), "0")
    assert said["sum"] is None
    assert sum(said["histogram"]["counts"]) == 3
    assert (said["histogram"]["edges"][0], said["histogram"]["edges"][-1]) == (1.0, HUGE)


def test_a_decimal_column_s_edges_are_its_values_not_its_stored_integers(tmp_path: Path) -> None:
    path = tmp_path / "money.parquet"
    pl.DataFrame({"x": pl.Series(["1.50", "2.25", "3.00"]).cast(pl.Decimal(10, 2))}).write_parquet(
        path
    )
    said = stats(View(read_typed(path)), "0")
    assert said["type"] == "float"
    edges = said["histogram"]["edges"]
    assert (edges[0], edges[-1]) == (1.5, 3.0)
    assert said["not_finite"] == 0


def test_only_a_float_column_counts_what_is_not_finite(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("0", "1", "3", "4", "5", "6"):
        assert stats(opened, key)["not_finite"] is None, key


def test_a_date_column_s_edges_come_back_as_dates(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "3")
    assert (said["low"], said["high"]) == ("2024-01-01", "2024-01-21")
    edges = said["histogram"]["edges"]
    assert edges[0] == "2024-01-01" and edges[-1] == "2024-01-21"
    assert all(isinstance(edge, str) for edge in edges)
    assert sum(said["histogram"]["counts"]) == 5


def test_a_datetime_column_s_edges_come_back_as_datetimes(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "4")
    assert said["low"] == "2024-01-01 00:00:00"
    edges = said["histogram"]["edges"]
    assert edges[0] == "2024-01-01 00:00:00" and edges[-1] == "2024-01-01 20:00:00"
    assert edges[1] == "2024-01-01 01:00:00"


def far_values(tmp_path: Path) -> View:
    """A number with one far value below and two above: -80, 10 to 17, 100 and 250."""
    path = tmp_path / "far.parquet"
    values = [-80, 10, 11, 12, 13, 14, 15, 16, 17, 100, 250, None]
    pl.DataFrame({"n": pl.Series(values, dtype=pl.Int64)}).write_parquet(path)
    return View(read_typed(path))


def test_a_number_s_histogram_holds_the_values_between_its_fences(tmp_path: Path) -> None:
    said = stats(far_values(tmp_path), "0")
    # The 25% and 75% quantiles are 11.5 and 16.5, so the fences are -4 and 32.
    assert (said["far_low"], said["far_high"]) == (-4, 32)
    assert (said["far_below"], said["far_above"]) == (1, 2)
    histogram = said["histogram"]
    assert (histogram["edges"][0], histogram["edges"][-1]) == (10, 17)
    assert sum(histogram["counts"]) == said["rows"] - said["missing"] - 3
    # The range still says the real min and max.
    assert (said["low"], said["high"], said["min"], said["max"]) == ("-80", "250", "-80", "250")


def test_a_number_with_no_far_values_is_binned_from_its_min_to_its_max(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [1.0, 2.0, 2.0, 3.0, 4.0]), "0")
    assert (said["far_below"], said["far_above"]) == (0, 0)
    histogram = said["histogram"]
    assert (histogram["edges"][0], histogram["edges"][-1]) == (1.0, 4.0)
    assert sum(histogram["counts"]) == 5


def test_a_number_with_no_spread_is_binned_from_its_min_to_its_max(tmp_path: Path) -> None:
    # The quartiles are both 5, so the fences are 5 and each other value is far.
    said = stats(floats(tmp_path, [1.0, 5.0, 5.0, 5.0, 5.0, 5.0, 9.0]), "0")
    assert (said["far_below"], said["far_above"]) == (1, 1)
    histogram = said["histogram"]
    assert (histogram["edges"][0], histogram["edges"][-1]) == (1.0, 9.0)
    assert sum(histogram["counts"]) == 7


def test_a_float_s_histogram_between_its_fences_leaves_out_nan_and_infinities(
    tmp_path: Path,
) -> None:
    said = stats(floats(tmp_path, [1.0, 2.0, 2.0, 3.0, 50.0, inf, -inf, nan, None]), "0")
    assert (said["far_above"], said["not_finite"]) == (1, 3)
    histogram = said["histogram"]
    assert (histogram["edges"][0], histogram["edges"][-1]) == (1.0, 3.0)
    assert sum(histogram["counts"]) == 4


def test_a_column_of_one_value_is_one_bar(tmp_path: Path) -> None:
    said = stats(csv(tmp_path / "same.csv", n=["7", "7", None, "7"]), "0")
    assert said["type"] == "integer"
    assert said["histogram"] == {"counts": [3], "edges": [7, 7]}


def test_an_all_missing_column_has_no_histogram(tmp_path: Path) -> None:
    path = tmp_path / "gaps.parquet"
    pl.DataFrame({"n": pl.Series([None, None], dtype=pl.Int64)}).write_parquet(path)
    said = stats(View(read_typed(path)), "0")
    assert said["missing"] == 2 and said["distinct"] == 0
    assert said["low"] is None and said["high"] is None
    assert said["histogram"] is None


# --- booleans ------------------------------------------------------------------


def test_a_boolean_column_counts_its_trues_and_falses(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "5")
    assert (said["trues"], said["falses"], said["missing"]) == (3, 2, 1)
    assert said["histogram"] is None


# --- under a filter --------------------------------------------------------------


def test_stats_under_a_filter_count_only_the_rows_it_lets_through(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    whole = stats(opened, "1")
    narrowed = stats(opened, "1", Term("paris"))
    assert whole["rows"] == 6 and narrowed["rows"] == 3
    assert (narrowed["low"], narrowed["high"]) == ("1", "5")
    assert sum(narrowed["histogram"]["counts"]) == 3
    assert narrowed["distinct"] != whole["distinct"]


def test_a_filter_that_lets_nothing_through_counts_nothing(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1", Term("nowhere at all"))
    assert (said["rows"], said["missing"], said["distinct"]) == (0, 0, 0)
    assert said["histogram"] is None


def test_an_unknown_column_is_refused(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="no column"):
        shop(tmp_path).stats("99", None)


# --- far values ------------------------------------------------------------------


def test_a_number_column_counts_its_far_values_below_and_above(tmp_path: Path) -> None:
    path = tmp_path / "far.parquet"
    values = [-80, 10, 11, 12, 13, 14, 15, 16, 17, 100, None]
    pl.DataFrame({"n": pl.Series(values, dtype=pl.Int64)}).write_parquet(path)
    said = stats(View(read_typed(path)), "0")
    # The 25% and 75% quantiles are 11.25 and 15.75, so the fences are -2.25 and 29.25.
    assert (said["far_below"], said["far_above"]) == (1, 1)


def test_a_value_on_a_fence_is_not_far(tmp_path: Path) -> None:
    # 0, 0, 0, 1, 4: the quantiles are 0 and 1, so the fence above is 4.
    said = stats(floats(tmp_path, [0.0, 0.0, 0.0, 1.0, 4.0]), "0")
    assert (said["far_below"], said["far_above"]) == (0, 0)


def test_a_float_column_s_far_values_are_of_its_finite_values(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [1.0, 2.0, 2.0, 3.0, 50.0, inf, -inf, nan, None]), "0")
    assert (said["far_below"], said["far_above"]) == (0, 1)


def test_the_far_values_follow_the_filter(tmp_path: Path) -> None:
    path = tmp_path / "far.parquet"
    pl.DataFrame({"n": [1, 2, 2, 3, 50], "keep": [1, 1, 1, 1, 0]}).write_parquet(path)
    said = stats(View(read_typed(path)), "0", Condition("1", "=", 1))
    assert (said["far_below"], said["far_above"]) == (0, 0)


def test_a_number_column_with_no_values_has_no_far_values(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [nan, None]), "0")
    assert (said["far_below"], said["far_above"]) == (0, 0)


def test_only_a_number_column_counts_far_values(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("0", "3", "4", "5", "6"):
        said = stats(opened, key)
        assert said["far_below"] is None and said["far_above"] is None, key


# --- what a text column reads as ------------------------------------------------------


def test_a_text_column_counts_its_values_that_read_as_numbers_with_a_decimal_comma(
    tmp_path: Path,
) -> None:
    opened = csv(tmp_path / "prices.csv", price=["44,5", "12", "3,25", "n/a", None, "1.5"])
    said = stats(opened, "0")
    assert said["type"] == "text"
    # "12" reads both ways; "1.5" only with a point; "44,5" and "3,25" only with a comma.
    assert (said["reads_number"], said["reads_comma_number"]) == (2, 3)
    assert (said["reads_date"], said["reads_datetime"]) == (0, 0)


def test_a_column_of_numbers_with_one_n_a_reads_as_numbers_but_one(tmp_path: Path) -> None:
    opened = csv(tmp_path / "qty.csv", qty=["7", "7", "2.5", "-3", "n/a", "017"])
    said = stats(opened, "0")
    assert said["type"] == "text"
    # Counted by row, not by value; "017" is not a number, as the column type says.
    assert said["reads_number"] == 4


def test_a_text_column_counts_its_values_that_read_as_dates_and_datetimes(
    tmp_path: Path,
) -> None:
    opened = csv(
        tmp_path / "days.csv",
        day=["2026-05-01", "2026-05-02", "2026-02-30", "n/a", "2026-05-01 10:30:00"],
    )
    said = stats(opened, "0")
    # 2026-02-30 has a date's shape and is no day.
    assert (said["reads_date"], said["reads_datetime"]) == (2, 1)
    assert said["reads_number"] == 0


def test_what_a_text_column_reads_as_follows_the_filter(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "0", Condition("1", ">", 4))
    assert (said["reads_number"], said["reads_date"]) == (0, 0)


def test_only_a_text_column_says_what_it_reads_as(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("1", "2", "3", "4", "5", "6"):
        said = stats(opened, key)
        reads = ("reads_number", "reads_comma_number", "reads_date", "reads_datetime")
        assert all(said[one] is None for one in reads), key


# --- a number column's decimals --------------------------------------------------


def typed(tmp_path: Path, values: pl.Series) -> View:
    """One column of exactly `values`' type, from a parquet, as the tab opens it."""
    path = tmp_path / "typed.parquet"
    values.alias("x").to_frame().write_parquet(path)
    return View(read_typed(path))


def test_an_integer_column_has_no_decimals(tmp_path: Path) -> None:
    assert stats(shop(tmp_path), "1")["decimals"] == 0


@pytest.mark.parametrize(
    ("values", "decimals"),
    [
        ([1.0, 2.0, -3.0], 0),
        ([1e20, 1e300, 2.0], 0),
        ([1.5, 2.25, 3.125], 3),
        ([0.5, 1e300], 1),
        ([0.07, 1.1, 19.99, 1234567.89, -2.55], 2),
        ([123456789012.34, 0.01], 2),
        ([0.123456], 6),
        ([0.1234567], 6),
        ([0.1 + 0.2], 6),
    ],
)
def test_a_float_column_s_decimals_are_the_fewest_that_hold_every_value(
    tmp_path: Path, values: list[float], decimals: int
) -> None:
    assert stats(floats(tmp_path, values), "0")["decimals"] == decimals


def test_a_32_bit_float_column_s_decimals_are_of_the_values_it_holds(tmp_path: Path) -> None:
    # Not of the same values as 64-bit floats, where 0.1 is 0.10000000149011612.
    prices = pl.Series([0.1, 2.25, 19.99], dtype=pl.Float32)
    assert stats(typed(tmp_path, prices), "0")["decimals"] == 2


def test_a_float_column_s_decimals_are_of_the_values_its_mean_is_of(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [1.5, nan, inf, -inf, None, 2.0]), "0")
    assert said["decimals"] == 1


def test_a_decimal_column_s_decimals_are_its_scale_at_most_six(tmp_path: Path) -> None:
    def scaled(scale: int) -> int:
        decimal = pl.Series(["1"]).cast(pl.Decimal(30, scale))
        return stats(typed(tmp_path, decimal), "0")["decimals"]

    assert (scaled(0), scaled(2), scaled(6), scaled(9)) == (0, 2, 6, 6)


def test_the_decimals_follow_the_filter(tmp_path: Path) -> None:
    opened = floats(tmp_path, [1.25, 2.5, 3.0])
    assert stats(opened, "0")["decimals"] == 2
    assert stats(opened, "0", Condition("0", ">", 2))["decimals"] == 1
    assert stats(opened, "0", Condition("0", ">", 2.5))["decimals"] == 0


def test_a_number_column_with_no_values_has_no_decimals(tmp_path: Path) -> None:
    # Every value of none is whole, so the fewest is 0, with no mean or sum to write at it.
    said = stats(floats(tmp_path, [None, nan, inf]), "0")
    assert said["decimals"] == 0 and said["mean"] is None and said["sum"] is None
    blank = typed(tmp_path, pl.Series([None, None], dtype=pl.Int64))
    assert stats(blank, "0")["decimals"] == 0


def test_only_a_number_column_has_decimals(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("0", "3", "4", "5", "6"):
        assert stats(opened, key)["decimals"] is None, key


# --- a number column's min and max, in the form of its sum ------------------------


def test_an_integer_column_s_min_and_max_are_its_full_digits(tmp_path: Path) -> None:
    most = 2**63 - 1
    said = stats(typed(tmp_path, pl.Series([most, -most, 3], dtype=pl.Int64)), "0")
    # As a JSON number the max would read 9223372036854775808, one past it.
    assert (said["min"], said["max"]) == (str(-most), str(most))


def test_a_float_column_s_min_and_max_are_numbers_of_its_finite_values(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [0.5, nan, inf, -inf, None, 3000000.23]), "0")
    assert (said["min"], said["max"]) == (0.5, 3000000.23)


def test_a_decimal_column_s_min_and_max_are_its_digits_at_its_scale(tmp_path: Path) -> None:
    money = pl.Series(["-1.50", "12345678901234567890.25"]).cast(pl.Decimal(30, 2))
    said = stats(typed(tmp_path, money), "0")
    assert (said["min"], said["max"]) == ("-1.50", "12345678901234567890.25")


def test_the_min_and_max_follow_the_filter(tmp_path: Path) -> None:
    said = stats(shop(tmp_path), "1", Condition("1", ">", 4))
    assert (said["min"], said["max"]) == ("5", "9")


def test_a_number_column_with_no_values_has_no_min_or_max(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [None, nan, inf]), "0")
    assert said["min"] is None and said["max"] is None


def test_only_a_number_column_has_a_min_and_a_max_in_its_sum_s_form(tmp_path: Path) -> None:
    # A date's range is said as the grid draws it, in low and high, and only there.
    opened = shop(tmp_path)
    for key in ("0", "3", "4", "5", "6"):
        said = stats(opened, key)
        assert said["min"] is None and said["max"] is None, key


# --- the links of the column details ---------------------------------------------------


def bar_rows(opened: View, key: str, edges: Sequence[Any], at: int) -> int:
    """How many rows the link of bar ``at`` lets through: past its low edge, to its high edge.

    The first bar holds its low edge too. A date and time is sent as the bar sends it.
    """
    moment = [edge.replace(" ", "T") if isinstance(edge, str) else edge for edge in edges]
    low = Condition(key, ">=" if at == 0 else ">", moment[at])
    return stats(opened, key, And((low, Condition(key, "<=", moment[at + 1]))))["rows"]


def test_a_number_bar_s_edges_are_short_and_its_link_counts_its_rows(tmp_path: Path) -> None:
    """Twenty equal steps from 0.1 to 9.9 are long floats: the edges are rounded, and the
    bars are counted at the rounded edges, so a bar's link lets through its count."""
    values = [round(0.1 * step, 1) for step in range(1, 100)] + [5.0, 5.0, 5.49]
    opened = floats(tmp_path, values)
    histogram = stats(opened, "0")["histogram"]
    edges = histogram["edges"]
    assert (edges[0], edges[-1]) == (0.1, 9.9)
    assert all(len(repr(edge)) <= 5 for edge in edges), edges
    assert sum(histogram["counts"]) == len(values)
    for at, count in enumerate(histogram["counts"]):
        assert bar_rows(opened, "0", edges, at) == count, (at, edges[at : at + 2])


def test_each_bar_s_link_counts_its_rows_where_far_values_are_past_the_ends(
    tmp_path: Path,
) -> None:
    opened = far_values(tmp_path)
    histogram = stats(opened, "0")["histogram"]
    for at, count in enumerate(histogram["counts"]):
        assert bar_rows(opened, "0", histogram["edges"], at) == count, at


def test_a_date_bar_s_edges_are_whole_days_and_each_day_is_in_one_bar(tmp_path: Path) -> None:
    path = tmp_path / "days.parquet"
    days = [dt.date(2024, 1, 1) + dt.timedelta(days=step) for step in range(0, 45, 2)]
    pl.DataFrame({"day": days}).write_parquet(path)
    opened = View(read_typed(path))
    histogram = stats(opened, "0")["histogram"]
    edges = histogram["edges"]
    assert (edges[0], edges[-1]) == ("2024-01-01", "2024-02-14")
    assert edges == sorted(set(edges))
    assert sum(histogram["counts"]) == len(days)
    for at, count in enumerate(histogram["counts"]):
        assert bar_rows(opened, "0", edges, at) == count, (at, edges[at : at + 2])


def test_a_short_date_range_has_a_bar_for_each_day_at_most(tmp_path: Path) -> None:
    path = tmp_path / "days.parquet"
    days = [dt.date(2024, 1, 1), dt.date(2024, 1, 2), dt.date(2024, 1, 2), dt.date(2024, 1, 4)]
    pl.DataFrame({"day": days}).write_parquet(path)
    histogram = stats(View(read_typed(path)), "0")["histogram"]
    assert histogram["edges"] == ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"]
    assert histogram["counts"] == [3, 0, 1]


def test_a_datetime_bar_s_link_counts_its_rows(tmp_path: Path) -> None:
    path = tmp_path / "moments.parquet"
    start = dt.datetime(2024, 1, 1, 0, 0, 7)
    moments = [start + dt.timedelta(minutes=37 * step, seconds=step) for step in range(60)]
    pl.DataFrame({"at": moments}).write_parquet(path)
    opened = View(read_typed(path))
    histogram = stats(opened, "0")["histogram"]
    edges = histogram["edges"]
    assert all(edge.endswith(":00:00") for edge in edges[1:-1]), edges
    for at, count in enumerate(histogram["counts"]):
        assert bar_rows(opened, "0", edges, at) == count, (at, edges[at : at + 2])


def test_a_number_column_sends_its_fences_short_and_its_far_counts_match_them(
    tmp_path: Path,
) -> None:
    path = tmp_path / "far.parquet"
    values = [-80, 10, 11, 12, 13, 14, 15, 16, 17, 100, None]
    pl.DataFrame({"n": pl.Series(values, dtype=pl.Int64)}).write_parquet(path)
    opened = View(read_typed(path))
    said = stats(opened, "0")
    # The quantiles are 11.25 and 15.75: 3 x IQR is 13.5, and the fences round outward on it.
    assert (said["far_low"], said["far_high"]) == (-3, 30)
    below = stats(opened, "0", Condition("0", "<", said["far_low"]))
    above = stats(opened, "0", Condition("0", ">", said["far_high"]))
    assert (below["rows"], above["rows"]) == (said["far_below"], said["far_above"]) == (1, 1)


def test_a_column_with_no_spread_has_its_quartiles_for_fences(tmp_path: Path) -> None:
    said = stats(floats(tmp_path, [2.0, 2.0, 2.0, 2.0, 9.0]), "0")
    assert (said["far_low"], said["far_high"]) == (2.0, 2.0)
    assert (said["far_below"], said["far_above"]) == (0, 1)


def test_only_a_number_column_sends_fences(tmp_path: Path) -> None:
    opened = shop(tmp_path)
    for key in ("0", "3", "4", "5", "6"):
        said = stats(opened, key)
        assert said["far_low"] is None and said["far_high"] is None, key
