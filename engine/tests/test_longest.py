"""The longest values in each column, which a [[column width]] opens fitted to (ADR-0029).

What only this seam can get wrong: which values are the longest by character
count, which values are not candidates at all (a null, an empty string, the
second copy of a word), how long a value may be once it leaves, and that a file
is scanned for them once rather than once per comparison. What a value measures
in pixels is the view's question and is tested there.
"""

from collections.abc import Collection, Iterator
from pathlib import Path

import polars as pl
import pytest

from captain_grid_engine import cache, reader
from captain_grid_engine.longest import CUT, LONGEST, Contents, Longest, longest
from captain_grid_engine.reader import read_table


def of(*values: str | None) -> tuple[str, ...]:
    """The longest values of one column holding ``values``, sorted for comparing."""
    frame = pl.LazyFrame({"column": list(values)}, schema={"column": pl.String})
    (found,) = longest(frame, numbers=())
    return tuple(sorted(found.values))


@pytest.fixture
def fresh() -> Iterator[None]:
    """No parquet converted and nothing kept, before and after."""
    cache.discard()
    yield
    cache.discard()


def test_the_values_with_the_most_characters_come_back() -> None:
    values = ["a", "bb", "ccc", "dddd", "eeeee", "ffffff", "ggggggg"]
    assert of(*values) == tuple(sorted(values[-LONGEST:]))


def test_a_number_column_s_longest_values_are_its_grouped_text() -> None:
    """``1234567`` is drawn ``1,234,567``: nine characters, longer than ``1.234561``'s eight."""
    decimals = [f"1.23456{at}" for at in range(1, LONGEST + 1)]
    frame = pl.LazyFrame({"x": ["1234567", *decimals], "y": ["1234567", *decimals]})

    grouped, text = longest(frame, numbers={"x"})

    assert "1,234,567" in grouped.values
    assert "1234567" not in text.values


def test_characters_are_counted_rather_than_bytes() -> None:
    """``éééé`` is eight bytes and four characters, and a column draws characters."""
    longer = ["aaaaa", "bbbbb", "ccccc", "dddddd", "eeeeeee"][:LONGEST]
    assert of("éééé", *longer) == tuple(sorted(longer))


def test_a_repeated_value_takes_one_place_and_leaves_room_for_the_others() -> None:
    """A quarter of the rows saying ``backordered`` is one value to measure, not five."""
    assert of(*(["backordered"] * 10), "cancelled", "shipped", "open") == (
        "backordered",
        "cancelled",
        "open",
        "shipped",
    )


def test_a_tie_in_length_is_broken_without_a_shorter_value_getting_in() -> None:
    """More values share the longest length than there are places: all of them are that long."""
    tied = [f"{letter}" * 4 for letter in "abcdefgh"]
    found = of(*tied, "zzz", "yy")
    assert len(found) == LONGEST
    assert all(len(value) == 4 for value in found)


def test_missing_and_empty_values_are_never_among_them() -> None:
    assert of(None, "", "ab", None, "") == ("ab",)


def test_a_column_of_nothing_but_missing_or_empty_values_has_no_longest_value() -> None:
    """Its header decides how wide it opens, which is the view's arithmetic."""
    assert of(None, None) == ()
    assert of("", "") == ()


def test_a_long_value_is_cut_before_it_leaves_the_engine() -> None:
    assert of("x" * 10_000, "short") == ("short", "x" * CUT)


def test_each_column_answers_for_itself_in_file_order() -> None:
    frame = pl.LazyFrame({"flag": ["Y", "N"], "description": ["a long one", "short"]})
    flag, description = longest(frame, numbers=())
    assert (sorted(flag.values), sorted(description.values)) == (
        ["N", "Y"],
        ["a long one", "short"],
    )


def test_a_frame_wider_than_a_batch_gives_each_column_its_own_answer_in_file_order() -> None:
    """Eleven columns are read a few at a time, and none takes another's values."""
    columns = {f"c{at}": [f"{at}" * at, "", None] for at in range(1, 12)}
    found = longest(pl.LazyFrame(columns), numbers=())
    assert found == tuple(Contents((f"{at}" * at,)) for at in range(1, 12))
    alone = tuple(
        longest(pl.LazyFrame({name: values}), numbers=())[0] for name, values in columns.items()
    )
    assert found == alone


def test_a_table_of_no_columns_has_no_longest_values() -> None:
    assert longest(pl.LazyFrame(), numbers=()) == ()


def test_a_nested_column_is_measured_as_the_json_it_arrives_as(tmp_path: Path, fresh: None) -> None:
    """ADR-0026: the text a [[nested column]] is drawn as is the text it is fitted to."""
    path = tmp_path / "nested.parquet"
    pl.DataFrame({"items": [[1, 2, 300], [4]]}).write_parquet(path)
    (items,) = read_table(path).longest
    assert sorted(items.values) == ["[1,2,300]", "[4]"]


# Paid once per file


def scans(monkeypatch: pytest.MonkeyPatch) -> list[pl.LazyFrame]:
    """Every frame the reader scans for its longest values, from here on."""
    scanned: list[pl.LazyFrame] = []

    def counted(frame: pl.LazyFrame, numbers: Collection[str] = ()) -> Longest:
        scanned.append(frame)
        return longest(frame, numbers)

    monkeypatch.setattr(reader, "longest", counted)
    return scanned


def write(path: Path, *values: str) -> Path:
    path.write_text("\n".join(["note", *values]) + "\n", encoding="utf-8")
    return path


def test_a_file_read_again_is_not_scanned_again(
    tmp_path: Path, fresh: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A re-comparison under a new profile reads the same file into a new table."""
    scanned = scans(monkeypatch)
    path = write(tmp_path / "notes.csv", "short", "a longer note")

    first, second = read_table(path).longest, read_table(path).longest

    assert first == second
    assert len(scanned) == 1


def test_a_file_that_changed_is_scanned_again(
    tmp_path: Path, fresh: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    scanned = scans(monkeypatch)
    path = write(tmp_path / "notes.csv", "short")
    before = read_table(path).longest

    write(path, "short", "the note is now very much longer")
    after = read_table(path).longest

    assert before == (Contents(("short",)),)
    assert "the note is now very much longer" in after[0].values
    assert len(scanned) == 2
