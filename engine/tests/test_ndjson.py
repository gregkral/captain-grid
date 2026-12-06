"""JSON-lines files, read as a typed source: the schema taken from every row, never a sample.

Written at test time as text, since what is under test is how the reader takes
a file whose rows disagree with each other, and polars' ``write_ndjson`` writes
only files whose rows agree. Each goes through ``examine`` and is held to the
invariants; where a parquet of the same table exists it is held to read as that
parquet does.
"""

import datetime as dt
import json
from collections.abc import Iterator, Mapping, Sequence
from pathlib import Path

import polars as pl
import pytest
from examine import Compared, Examined, Viewed, assert_invariants, assert_same_reading, examine
from test_normalisation import NO_SUCH_NAME_ON_WINDOWS

from captain_grid_engine import cache
from captain_grid_engine.errors import UNREADABLE_FILE, EngineError
from captain_grid_engine.reader import JSON_LINES, read_table, read_typed


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No converted parquet outlives a test, so each file is read from scratch."""
    cache.discard()
    yield
    cache.discard()


def compared(examined: Examined) -> Compared:
    assert isinstance(examined.compared, Compared), examined.compared
    return examined.compared


def viewed(examined: Examined) -> Viewed:
    assert isinstance(examined.viewed, Viewed), examined.viewed
    return examined.viewed


def written(path: Path, lines: Sequence[str]) -> Path:
    path.write_text("".join(f"{line}\n" for line in lines), encoding="utf-8")
    return path


def rows_of(path: Path, rows: Sequence[Mapping[str, object]]) -> Path:
    return written(path, [json.dumps(row) for row in rows])


ORDERS = pl.DataFrame(
    {
        "id": [1, 2, 3],
        "name": ["alice", "bob", None],
        "amount": [10.5, 20.0, 30.25],
        "paid": [True, False, None],
    }
)


@pytest.mark.parametrize("extension", JSON_LINES)
def test_a_json_lines_file_reads_on_both_paths(tmp_path: Path, extension: str) -> None:
    path = tmp_path / f"orders{extension}"
    ORDERS.write_ndjson(path)

    examined = examine(path)
    assert_invariants(examined, ORDERS)

    text = compared(examined)
    assert text.text.rows() == [
        ("1", "alice", "10.5", "true"),
        ("2", "bob", "20.0", "false"),
        ("3", None, "30.25", None),
    ]
    assert text.table.described.format == "parquet"
    assert viewed(examined).typed.equals(ORDERS)
    assert viewed(examined).typed.schema == ORDERS.schema


def test_a_type_conflict_past_the_sample_reads_the_column_as_text(tmp_path: Path) -> None:
    """Polars samples 100 rows; a row-201 ``n/a`` in a number column would fail the read."""
    rows = [{"id": at, "amount": at * 10} for at in range(200)] + [{"id": 200, "amount": "n/a"}]
    path = rows_of(tmp_path / "late.jsonl", rows)

    examined = examine(path)
    assert_invariants(examined)

    typed = viewed(examined).typed
    assert typed.schema == pl.Schema({"id": pl.Int64, "amount": pl.String})
    assert typed["amount"].tail(2).to_list() == ["1990", "n/a"]
    assert compared(examined).text["amount"].tail(2).to_list() == ["1990", "n/a"]


def test_a_key_some_rows_lack_is_missing_there_and_one_first_seen_last_is_a_column(
    tmp_path: Path,
) -> None:
    path = rows_of(
        tmp_path / "ragged.jsonl",
        [{"id": 1, "name": "alice"}, {"id": 2}, {"id": 3, "name": "carol", "late": "x"}],
    )

    examined = examine(path)
    assert_invariants(examined)

    assert compared(examined).text.rows() == [
        ("1", "alice", None),
        ("2", None, None),
        ("3", "carol", "x"),
    ]


@pytest.mark.parametrize(
    ("rows", "order"),
    [
        # Polars' own inference puts ``a`` first here, from the struct and the list in row 3.
        (
            [{"b": 1, "a": 2}, {"a": 3}, {"a": 4, "c": {"x": [1, 2]}, "d": [1, 2]}],
            ["b", "a", "c", "d"],
        ),
        # A key is there from the row that names it, whatever that row says it holds.
        ([{"a": 1, "b": None}, {"c": 1}, {"b": 2}], ["a", "b", "c"]),
        ([{"a": 1}, {"z": None, "y": 2}], ["a", "z", "y"]),
    ],
    ids=["nested values", "a null first", "a null beside its first value"],
)
def test_columns_stand_in_the_order_their_keys_first_appear(
    tmp_path: Path, rows: list[dict[str, object]], order: list[str]
) -> None:
    path = rows_of(tmp_path / "ordered.jsonl", rows)

    assert list(read_typed(path).frame.collect_schema()) == order
    assert read_table(path).headers == tuple(order)


def test_nested_objects_and_arrays_read_as_json_text(tmp_path: Path) -> None:
    path = rows_of(
        tmp_path / "nested.ndjson",
        [
            {"id": 1, "point": {"x": 1, "y": "a"}, "items": [1, 2]},
            {"id": 2, "point": {"x": 2}, "items": None},
        ],
    )

    examined = examine(path)
    assert_invariants(examined)

    assert compared(examined).text.rows() == [
        ("1", '{"x":1,"y":"a"}', "[1,2]"),
        ("2", '{"x":2,"y":null}', None),
    ]
    assert viewed(examined).typed.schema == pl.Schema(
        {
            "id": pl.Int64,
            "point": pl.Struct({"x": pl.Int64, "y": pl.String}),
            "items": pl.List(pl.Int64),
        }
    )


@pytest.mark.parametrize(
    ("lines", "line"),
    [
        (['{"a":1}', "", '{"a":2}', '{"a":3,', '{"a":4}'], 4),
        (['{"a":1}', "not json"], 2),
        (['{"a":1}', '{"a":2}', "[1,2]"], 3),
        (['{"a":1}', "5"], 2),
    ],
    ids=["cut short, after a blank line", "not json", "an array", "a number"],
)
def test_a_malformed_line_is_an_unreadable_file_naming_the_line(
    tmp_path: Path, lines: list[str], line: int
) -> None:
    path = written(tmp_path / "broken.jsonl", lines)

    examined = examine(path)

    for outcome in (examined.compared, examined.viewed):
        assert isinstance(outcome, EngineError), outcome
        assert outcome.code == UNREADABLE_FILE
        assert path.name in outcome.message
        assert f"line {line} " in outcome.message


def test_an_empty_file_is_an_unreadable_file(tmp_path: Path) -> None:
    path = written(tmp_path / "empty.jsonl", [])

    examined = examine(path)

    for outcome in (examined.compared, examined.viewed):
        assert isinstance(outcome, EngineError), outcome
        assert outcome.code == UNREADABLE_FILE


def test_a_json_lines_file_reads_as_the_parquet_of_the_same_table(tmp_path: Path) -> None:
    """Alike on both paths, apart from a date: JSON has none, so it reads as the text it is."""
    table = ORDERS.with_columns(
        items=pl.Series([[1, 2], [], None]),
        when=pl.Series([dt.date(2024, 1, 15), dt.date(2024, 2, 1), None]),
    )
    lines, parquet = tmp_path / "orders.jsonl", tmp_path / "orders.parquet"
    table.write_ndjson(lines)
    table.write_parquet(parquet)

    from_lines, from_parquet = examine(lines), examine(parquet)
    assert_same_reading([from_lines, from_parquet])
    assert compared(from_lines).text.equals(compared(from_parquet).text)

    typed = viewed(from_lines).typed
    assert typed.schema == table.schema | {"when": pl.String}
    assert typed.drop("when").equals(viewed(from_parquet).typed.drop("when"))


def test_a_key_that_is_only_ever_null_is_a_column_of_missing_cells(tmp_path: Path) -> None:
    path = rows_of(tmp_path / "nulls.jsonl", [{"id": 1, "note": None}, {"id": 2, "note": None}])

    examined = examine(path)
    assert_invariants(examined)

    assert compared(examined).text.rows() == [("1", None), ("2", None)]


def test_a_null_inside_a_string_is_the_text_it_is(tmp_path: Path) -> None:
    """The order is found from a copy with each ``: null`` marked; the rows are not."""
    path = rows_of(tmp_path / "said.jsonl", [{"id": 1, "note": "ratio: null"}, {"x": None}])

    assert compared(examine(path)).text.rows() == [("1", "ratio: null", None), (None, None, None)]


@pytest.mark.parametrize(
    "name",
    [
        "orders[1]",
        pytest.param("orders *", marks=NO_SUCH_NAME_ON_WINDOWS),
        pytest.param("orders?", marks=NO_SUCH_NAME_ON_WINDOWS),
    ],
)
def test_a_name_a_glob_would_expand_is_read_as_the_file_it_names(tmp_path: Path, name: str) -> None:
    path = tmp_path / f"{name}.jsonl"
    ORDERS.write_ndjson(path)

    assert viewed(examine(path)).typed.equals(ORDERS)


def test_finding_the_order_leaves_nothing_in_the_cache_but_the_parquets(tmp_path: Path) -> None:
    path = rows_of(tmp_path / "orders.jsonl", [{"a": 1, "b": None}])

    read_table(path)

    assert sorted(entry.suffix for entry in cache.directory().iterdir()) == [
        ".json",
        ".json",
        ".parquet",
        ".parquet",
    ]


@pytest.mark.parametrize(
    "lines",
    [['{"a":1}', '{"a":true}'], ['{"a":{"x":1}}', '{"a":2}', '{"a":{"x":1.5}}']],
    ids=["a number and true", "a struct and a number"],
)
def test_a_column_polars_has_no_supertype_for_is_an_unreadable_file(
    tmp_path: Path, lines: list[str]
) -> None:
    """Polars cannot read such a column, so neither can Captain Grid (ADR-0015); it says why in a
    sentence, without the context stack polars adds for a caller."""
    path = written(tmp_path / "mixed.jsonl", lines)

    examined = examine(path)

    for outcome in (examined.compared, examined.viewed):
        assert isinstance(outcome, EngineError), outcome
        assert outcome.code == UNREADABLE_FILE
        assert path.name in outcome.message
        assert "context stack" not in outcome.message


def test_a_byte_order_mark_is_named_rather_than_the_line_after_it(tmp_path: Path) -> None:
    path = tmp_path / "marked.jsonl"
    path.write_bytes(b'\xef\xbb\xbf{"a":1}\n{"a":2}\n')

    examined = examine(path)

    for outcome in (examined.compared, examined.viewed):
        assert isinstance(outcome, EngineError), outcome
        assert outcome.code == UNREADABLE_FILE
        assert "byte order mark" in outcome.message
        assert "line 1" not in outcome.message
