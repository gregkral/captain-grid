"""Parquets of every type and layout polars writes, each read or failed by name.

Written at test time and never committed: through polars, the one writer the
engine itself links, for each dtype it can put in a parquet, every compression
codec, many row groups and none; and through pandas, whose parquet carries its
index as a column of its own. Every file goes through ``examine`` and is held to
the invariants beside the frame it was written from, and each test says what
the file reads as on the comparison path. On the viewer path a parquet is
scanned at the dtypes it stores, so there the frame must come back as written,
to the last digit of a ``uint64`` or a ``decimal``.

ADR-0014 applies to each: the point of a case is what the file holds, and a
writer's call does not promise it, so each test first checks the written footer
says so — its schema, and where the case is its layout, its codec or row groups.
"""

import datetime as dt
import decimal
import json
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, get_args

import pandas as pd
import polars as pl
import pytest
from examine import Compared, Examined, Viewed, assert_invariants, examine

from captain_grid_engine import cache, footer
from captain_grid_engine.compare import compare
from captain_grid_engine.errors import UNREADABLE_FILE, EngineError
from captain_grid_engine.filtering import Condition, Term
from captain_grid_engine.profile import KEY, Profile, roles
from captain_grid_engine.proposal import propose_key
from captain_grid_engine.reader import NESTED_BYTES, read_table, read_typed
from captain_grid_engine.result import Sorted
from captain_grid_engine.viewer import View


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No converted parquet outlives a test, so each parquet is read from scratch."""
    cache.discard()
    yield
    cache.discard()


def held(path: Path, written: pl.DataFrame) -> Examined:
    """``path`` examined and held to every invariant, beside the frame written to it."""
    examined = examine(path)
    assert_invariants(examined, written)
    return examined


def compared(examined: Examined) -> Compared:
    """The comparison path's outcome, which must be a reading."""
    assert isinstance(examined.compared, Compared), examined.compared
    return examined.compared


def viewed(examined: Examined) -> Viewed:
    """The viewer path's outcome, which must be a reading."""
    assert isinstance(examined.viewed, Viewed), examined.viewed
    return examined.viewed


def rows(examined: Examined) -> list[tuple[str | None, ...]]:
    """The comparison path's rows, as text or ``None``."""
    return compared(examined).text.rows()


def _footer(path: Path) -> Any:
    """The written parquet's footer, as pyarrow reads it.

    polars says nothing of a file's layout, so this is the one place a test
    reads a parquet through something else. pyarrow has no win_arm64 wheel, so
    there a test that needs it skips.
    """
    return pytest.importorskip("pyarrow.parquet").ParquetFile(path).metadata


def codecs(path: Path) -> set[str]:
    """The compression codecs the written parquet's first row group names, in capitals."""
    group = _footer(path).row_group(0)
    return {group.column(at).compression for at in range(group.num_columns)}


def row_groups(path: Path) -> int:
    """How many row groups the written parquet holds."""
    return _footer(path).num_row_groups


def group_rows(path: Path) -> list[int]:
    """How many rows each row group of the written parquet holds, in order."""
    footer = _footer(path)
    return [footer.row_group(at).num_rows for at in range(footer.num_row_groups)]


# Every dtype polars writes to a parquet.


@dataclass(frozen=True)
class Column:
    """One column of one dtype, and what the comparison path reads it as."""

    name: str
    column: pl.Series
    text: list[str | None]
    """The column as text, row by row, on the comparison path."""

    def write(self, directory: Path) -> tuple[Path, pl.DataFrame]:
        """The column written beside an ``id``, and the frame written; its schema checked."""
        frame = pl.DataFrame({"id": range(len(self.column))}).with_columns(self.column)
        path = directory / f"{self.name}.parquet"
        frame.write_parquet(path)
        assert pl.read_parquet_schema(path) == frame.schema
        return path, frame


COLUMNS = [
    # Past the signed maximum, where a cast through int64 would wrap or round.
    Column(
        "uint64",
        pl.Series("v", [2**64 - 1, 2**63, 0, None], pl.UInt64),
        ["18446744073709551615", "9223372036854775808", "0", None],
    ),
    Column(
        "uint128",
        pl.Series("v", [2**128 - 1, 0], pl.UInt128),
        ["340282366920938463463374607431768211455", "0"],
    ),
    Column(
        "int128",
        pl.Series("v", [-(2**127), 2**127 - 1], pl.Int128),
        ["-170141183460469231731687303715884105728", "170141183460469231731687303715884105727"],
    ),
    Column("int8", pl.Series("v", [-128, 127], pl.Int8), ["-128", "127"]),
    Column("int16", pl.Series("v", [-32768, 32767], pl.Int16), ["-32768", "32767"]),
    Column(
        "int32", pl.Series("v", [-2147483648, 2147483647], pl.Int32), ["-2147483648", "2147483647"]
    ),
    Column(
        "int64",
        pl.Series("v", [-9223372036854775808, 9223372036854775807], pl.Int64),
        ["-9223372036854775808", "9223372036854775807"],
    ),
    Column("uint8", pl.Series("v", [0, 255], pl.UInt8), ["0", "255"]),
    Column("uint16", pl.Series("v", [0, 65535], pl.UInt16), ["0", "65535"]),
    Column("uint32", pl.Series("v", [0, 4294967295], pl.UInt32), ["0", "4294967295"]),
    # Thirty-eight digits, eighteen after the point: more than a float carries.
    Column(
        "decimal",
        pl.Series(
            "v",
            [
                decimal.Decimal("12345678901234567890.123456789012345678"),
                decimal.Decimal("-0.000000000000000001"),
                decimal.Decimal("1.100000000000000000"),
                None,
            ],
            pl.Decimal(38, 18),
        ),
        [
            "12345678901234567890.123456789012345678",
            "-0.000000000000000001",
            "1.100000000000000000",
            None,
        ],
    ),
    Column(
        "decimal-whole",
        pl.Series("v", [decimal.Decimal("9" * 38)], pl.Decimal(38, 0)),
        ["9" * 38],
    ),
    Column(
        "float64",
        pl.Series("v", [float("nan"), float("inf"), float("-inf"), -0.0, 0.0, 1e308, 5e-324, None]),
        ["NaN", "inf", "-inf", "-0.0", "0.0", "1e+308", "5e-324", None],
    ),
    Column(
        "float32",
        pl.Series("v", [float("nan"), 0.1, -0.0], pl.Float32),
        ["NaN", "0.1", "-0.0"],
    ),
    Column(
        "float16",
        pl.Series("v", [0.5, -2.0, float("inf")], pl.Float16),
        ["0.5", "-2.0", "inf"],
    ),
    Column(
        "boolean",
        pl.Series("v", [True, False, None]),
        ["true", "false", None],
    ),
    Column(
        "date",
        pl.Series("v", [dt.date(1, 1, 1), dt.date(1899, 12, 31), dt.date(9999, 12, 31)]),
        ["0001-01-01", "1899-12-31", "9999-12-31"],
    ),
    Column(
        "datetime-ms",
        pl.Series("v", [dt.datetime(2024, 3, 15, 12, 30, 0, 123000)], pl.Datetime("ms")),
        ["2024-03-15 12:30:00.123"],
    ),
    # The zone is kept, and the instant is read in it: 12:30 UTC is 13:30 in Paris.
    Column(
        "datetime-zoned",
        pl.Series(
            "v",
            [dt.datetime(2024, 3, 15, 12, 30, tzinfo=dt.UTC)],
            pl.Datetime("us", "Europe/Paris"),
        ),
        ["2024-03-15 13:30:00.000000+01:00"],
    ),
    Column(
        "datetime-ns-utc",
        pl.Series("v", [dt.datetime(2024, 3, 15, 12, 30, 0, 123456)], pl.Datetime("ns", "UTC")),
        ["2024-03-15 12:30:00.123456000+00:00"],
    ),
    Column(
        "time",
        pl.Series("v", [dt.time(12, 30, 5), dt.time(0, 0), None]),
        ["12:30:05", "00:00:00", None],
    ),
    Column(
        "enum",
        pl.Series("v", ["b", "a", None, "b"], pl.Enum(["b", "a", "unused"])),
        ["b", "a", None, "b"],
    ),
    Column(
        "categorical",
        pl.Series("v", ["x", "y", "x", None], pl.Categorical),
        ["x", "y", "x", None],
    ),
    # Lists of structs of lists of lists, and a struct of a list of structs (ADR-0026).
    Column(
        "nested",
        pl.Series(
            "v",
            [
                [{"a": [[1, 2], [3]], "b": {"c": [{"d": "x"}]}}],
                [],
                None,
                [{"a": None, "b": {"c": []}}],
            ],
        ),
        [
            '[{"a":[[1,2],[3]],"b":{"c":[{"d":"x"}]}}]',
            "[]",
            None,
            '[{"a":null,"b":{"c":[]}}]',
        ],
    ),
    Column(
        "struct",
        pl.Series("v", [{"a": 1, "b": {"c": [1.5]}}, None, {"a": None, "b": None}]),
        ['{"a":1,"b":{"c":[1.5]}}', None, '{"a":null,"b":null}'],
    ),
    Column(
        "array",
        pl.Series("v", [[1, 2], [3, 4]], pl.Array(pl.Int16, 2)),
        ["[1,2]", "[3,4]"],
    ),
    # A column of only nulls, with no type but ``Null``, and one with a type.
    Column("all-null", pl.Series("v", [None, None]), [None, None]),
    Column("all-null-int", pl.Series("v", [None, None], pl.Int64), [None, None]),
]


@pytest.mark.parametrize("column", COLUMNS, ids=lambda column: column.name)
def test_every_type_polars_writes_reads_as_written(tmp_path: Path, column: Column) -> None:
    path, frame = column.write(tmp_path)

    examined = held(path, frame)

    assert compared(examined).text["v"].to_list() == column.text
    # The viewer holds the parquet at its own dtypes: every value, to the last digit.
    assert viewed(examined).typed.equals(frame)


def test_a_time_reads_with_its_fraction_of_a_second(tmp_path: Path) -> None:
    column = Column(
        "time-fraction",
        pl.Series("v", [dt.time(12, 30, 5, 250), dt.time(1, 2, 3, 500000)]),
        ["12:30:05.000250", "01:02:03.500"],
    )
    path, frame = column.write(tmp_path)

    examined = held(path, frame)

    assert compared(examined).text["v"].to_list() == column.text
    # The viewer draws it as the comparison reads it.
    view = viewed(examined)
    assert view.window.frame[view.columns[1].key].to_list() == column.text


# ADR-0042: a duration and binary have no cast to text, and each has a standard text
# form instead, which both paths read — ISO 8601 and lowercase hex.
TEXT_FORMS = [
    Column(
        "duration",
        pl.Series(
            "v",
            [
                dt.timedelta(hours=1, minutes=30),
                dt.timedelta(0),
                None,
                -dt.timedelta(hours=1, minutes=30),
                dt.timedelta(days=3, seconds=1, microseconds=500000),
                dt.timedelta(microseconds=250),
                -dt.timedelta(microseconds=1),
            ],
        ),
        ["PT1H30M", "PT0S", None, "-PT1H30M", "P3DT1.5S", "PT0.00025S", "-PT0.000001S"],
    ),
    Column(
        "duration-ns",
        pl.Series("v", [1, -1_500_000_000, 0], pl.Duration("ns")),
        ["PT0.000000001S", "-PT1.5S", "PT0S"],
    ),
    Column(
        "duration-ms",
        pl.Series("v", [dt.timedelta(milliseconds=1), dt.timedelta(weeks=2)], pl.Duration("ms")),
        ["PT0.001S", "P14D"],
    ),
    # An empty value is no bytes, and a missing one is missing: the two are told apart.
    Column("binary", pl.Series("v", [b"\xff\x00", b"", None]), ["ff00", "", None]),
    # Bytes that happen to be text are bytes still: whether a column reads as text or hex
    # does not turn on its content, so one byte that is not UTF-8 cannot change every cell.
    Column("binary-that-is-text", pl.Series("v", [b"abc", b"0"]), ["616263", "30"]),
]


@pytest.mark.parametrize("column", TEXT_FORMS, ids=lambda column: column.name)
def test_a_duration_and_binary_read_in_their_text_form(tmp_path: Path, column: Column) -> None:
    path, frame = column.write(tmp_path)

    examined = held(path, frame)

    assert compared(examined).text["v"].to_list() == column.text
    # The viewer holds the column at its own dtype, and draws it as the comparison reads it.
    view = viewed(examined)
    assert view.typed.equals(frame)
    assert view.window.frame[view.columns[1].key].to_list() == column.text


@pytest.mark.parametrize(
    ("name", "values", "ascending"),
    [
        # As text, ``P1D`` sorts before ``PT2H`` and ``-PT5S`` first; as durations, a day is last.
        (
            "duration",
            [dt.timedelta(days=1), dt.timedelta(hours=2), -dt.timedelta(seconds=5)],
            ["-PT5S", "PT2H", "P1D"],
        ),
        # By bytes, which hex keeps in order.
        ("binary", [b"\xff", b"", b"\x00\x01"], ["", "0001", "ff"]),
    ],
)
def test_a_duration_and_binary_sort_as_their_own_type(
    tmp_path: Path, name: str, values: list[object], ascending: list[str | None]
) -> None:
    path, frame = Column(name, pl.Series("v", values), ascending).write(tmp_path)

    view = viewed(held(path, frame))
    key = view.columns[1].key
    up, down = view.sorted[key]

    assert up.frame[key].to_list() == ascending
    assert down.frame[key].to_list() == ascending[::-1]
    assert view.stats[key].rows == 3


@pytest.mark.parametrize(
    ("name", "left", "right"),
    [
        ("duration", dt.timedelta(seconds=90), dt.timedelta(seconds=90, microseconds=1)),
        ("binary", b"\x00\x01", b"\x00\x02"),
        ("time", dt.time(12, 30, 5), dt.time(12, 30, 5, 250)),
    ],
)
def test_one_duration_time_or_byte_apart_is_a_changed_cell(
    tmp_path: Path, name: str, left: object, right: object
) -> None:
    pl.DataFrame({"id": [1, 2], "v": [left, left]}).write_parquet(tmp_path / "left.parquet")
    pl.DataFrame({"id": [1, 2], "v": [left, right]}).write_parquet(tmp_path / "right.parquet")
    before, after = read_table(tmp_path / "left.parquet"), read_table(tmp_path / "right.parquet")

    summary = compare(before, after, propose_key(before, after, Profile())).summary

    assert (summary.unchanged, summary.changed, summary.added, summary.removed) == (1, 1, 0, 0)
    assert set(summary.column_differences) == {"v"}


# ADR-0042's second half: a column still without a text form is marked, and the file reads.
# Bytes inside a nested column are the one polars leaves: JSON has no bytes.
NO_TEXT_FORM = [
    pl.Series("v", [[b"\xff", b""], [], None]),
    pl.Series("v", [{"a": b"\x00", "n": 1}, {"a": None, "n": 2}, None]),
    pl.Series("v", [[b"\x01", b"\x02"], None, [b"", b"\xff"]], pl.Array(pl.Binary, 2)),
    pl.Series("v", [[{"a": [b"\x00"]}], [], None]),
]


@pytest.mark.parametrize("column", NO_TEXT_FORM, ids=lambda column: str(column.dtype))
def test_a_column_with_no_text_form_is_marked_and_the_rest_read(
    tmp_path: Path, column: pl.Series
) -> None:
    frame = pl.DataFrame({"id": [1, 2, 3], "name": ["a", "b", None]}).insert_column(1, column)
    path = tmp_path / "marked.parquet"
    frame.write_parquet(path)

    examined = held(path, frame)

    table = compared(examined).table
    assert table.unreadable == {1: NESTED_BYTES}
    assert rows(examined) == [("1", None, "a"), ("2", None, "b"), ("3", None, None)]
    assert compared(examined).summary.unreadable_columns == 1
    # The viewer holds it as stored, and draws a value as empty text, a missing one missing.
    view = viewed(examined)
    assert view.typed.equals(frame)
    assert [column.unreadable for column in view.columns] == [None, NESTED_BYTES, None]
    drawn = [None if value is None else "" for value in frame["v"].to_list()]
    assert view.window.frame["1"].to_list() == drawn
    assert view.stats["1"].missing == frame["v"].null_count()


def test_a_difference_in_a_marked_column_changes_no_row(tmp_path: Path) -> None:
    left = pl.DataFrame({"id": [1, 2, 3], "v": [[b"\x00"]] * 3, "n": [1, 2, 3]})
    right = pl.DataFrame({"id": [1, 2, 3], "v": [[b"\x00"], [b"\xff"], [b"\xff"]], "n": [1, 2, 4]})
    left.write_parquet(tmp_path / "left.parquet")
    right.write_parquet(tmp_path / "right.parquet")
    before, after = read_table(tmp_path / "left.parquet"), read_table(tmp_path / "right.parquet")

    comparison = compare(before, after, Profile(column_roles=roles(key=["id"])))

    # Row 2 differs only in the marked column; row 3 in it and in ``n``, which still shows.
    summary = comparison.summary
    assert (summary.unchanged, summary.changed, summary.added, summary.removed) == (2, 1, 0, 0)
    assert set(summary.column_differences) == {"n"}
    assert summary.unreadable_columns == 1
    marked = next(column for column in comparison.columns if column.key == "v")
    assert (marked.left_unreadable, marked.right_unreadable, marked.compared) == (
        NESTED_BYTES,
        NESTED_BYTES,
        False,
    )


def test_a_marked_column_only_one_file_has_is_counted_once(tmp_path: Path) -> None:
    pl.DataFrame({"id": [1], "v": [[b"\x00"]]}).write_parquet(tmp_path / "left.parquet")
    pl.DataFrame({"id": [1]}).write_parquet(tmp_path / "right.parquet")
    before, after = read_table(tmp_path / "left.parquet"), read_table(tmp_path / "right.parquet")

    summary = compare(before, after, Profile()).summary

    assert (summary.removed_columns, summary.unreadable_columns) == (1, 0)


def test_a_marked_column_is_no_key(tmp_path: Path) -> None:
    """Not proposed, where its bytes are all distinct, and dropped where it is asked for."""
    frame = pl.DataFrame({"v": [[b"\x00"], [b"\x01"], [b"\x02"]], "n": ["a", "a", "b"]})
    frame.write_parquet(tmp_path / "left.parquet")
    frame.write_parquet(tmp_path / "right.parquet")
    before, after = read_table(tmp_path / "left.parquet"), read_table(tmp_path / "right.parquet")

    assert propose_key(before, after, Profile()).key_columns == []
    asked = compare(before, after, Profile(column_roles=roles(key=["v"])))
    assert asked.profile.key_columns == []
    assert asked.adrift == {"v": KEY}


def test_a_search_passes_over_a_marked_column(tmp_path: Path) -> None:
    frame = pl.DataFrame({"v": [[b"ff"], None], "n": ["ff", "a"]})
    frame.write_parquet(tmp_path / "marked.parquet")
    view = View(read_typed(tmp_path / "marked.parquet"))

    assert view.window(0, 10, filter=Term("ff")).frame["1"].to_list() == ["ff"]
    assert view.window(0, 10, filter=Condition("0", "~", "ff")).total == 0


# Layouts: how the rows are compressed and grouped, which must never change a reading.


LAYOUT = pl.select(
    id=pl.int_range(1000),
    name=pl.format("row {}", pl.int_range(1000)),
    amount=pl.int_range(1000) / 4,
)
"""Enough rows to be compressed and split, in columns of three kinds."""


Codec = Literal["uncompressed", "snappy", "gzip", "brotli", "zstd", "lz4"]
"""Every codec polars writes a parquet with."""


@pytest.mark.parametrize("codec", get_args(Codec))
def test_every_codec_reads_the_same_rows(tmp_path: Path, codec: Codec) -> None:
    path = tmp_path / f"{codec}.parquet"
    LAYOUT.write_parquet(path, compression=codec)
    assert codecs(path) == {codec.upper()}

    examined = held(path, LAYOUT)

    assert rows(examined)[:2] == [("0", "row 0", "0.0"), ("1", "row 1", "0.25")]
    assert compared(examined).text.height == 1000
    assert viewed(examined).typed.equals(LAYOUT)


def test_many_row_groups_read_as_one_table(tmp_path: Path) -> None:
    path = tmp_path / "groups.parquet"
    LAYOUT.write_parquet(path, row_group_size=10)
    assert row_groups(path) == 100

    examined = held(path, LAYOUT)

    assert compared(examined).text.height == 1000
    assert rows(examined)[-1] == ("999", "row 999", "249.75")
    # Sorted, the last group's row comes first: the sort is over every group.
    _, descending = viewed(examined).sorted[viewed(examined).columns[0].key]
    assert descending.frame["row"][0] == 999


def test_a_parquet_of_no_rows_reads_its_columns(tmp_path: Path) -> None:
    path = tmp_path / "empty.parquet"
    frame = LAYOUT.clear()
    frame.write_parquet(path)
    assert pl.read_parquet_schema(path) == frame.schema

    examined = held(path, frame)

    assert compared(examined).table.columns == ("id", "name", "amount")
    assert rows(examined) == []
    assert viewed(examined).typed.schema == frame.schema


# Through pandas, which keeps a DataFrame's index in the file.


def test_a_pandas_index_reads_as_an_ordinary_column(tmp_path: Path) -> None:
    """An index that is not ``0, 1, 2…`` is written as a column pyarrow calls
    ``__index_level_0__``, last; it reads as a column like any other, under that name."""
    pytest.importorskip("pyarrow")
    path = tmp_path / "pandas.parquet"
    pd.DataFrame({"amount": [1.5, 2.5], "name": ["a", "b"]}, index=["x", "y"]).to_parquet(path)
    assert list(pl.read_parquet_schema(path)) == ["amount", "name", "__index_level_0__"]
    pandas = json.loads(pl.read_parquet_metadata(path)["pandas"])
    assert pandas["index_columns"] == ["__index_level_0__"]

    examined = held(path, pl.read_parquet(path))

    assert compared(examined).table.columns == ("amount", "name", "__index_level_0__")
    assert rows(examined) == [("1.5", "a", "x"), ("2.5", "b", "y")]


def test_a_pandas_range_index_is_not_a_column(tmp_path: Path) -> None:
    """``0, 1, 2…`` is written as metadata alone, so there is no column to read."""
    pytest.importorskip("pyarrow")
    path = tmp_path / "pandas.parquet"
    pd.DataFrame({"amount": [1.5, 2.5]}).to_parquet(path)
    assert list(pl.read_parquet_schema(path)) == ["amount"]

    examined = held(path, pl.read_parquet(path))

    assert rows(examined) == [("1.5",), ("2.5",)]


# Timestamps at and past what polars can hold (ticket 22).


def refused(examined: Examined) -> str:
    """The message both paths refuse the file with, which must be one and the same."""
    assert isinstance(examined.compared, EngineError), examined.compared
    assert isinstance(examined.viewed, EngineError), examined.viewed
    assert examined.compared.code == examined.viewed.code == UNREADABLE_FILE
    assert examined.compared.message == examined.viewed.message
    return examined.compared.message


def test_a_timestamp_at_the_int64_limit_gives_its_stats(tmp_path: Path) -> None:
    """The last nanosecond a timestamp holds, as pandas' ``Timestamp.max`` is: read, and
    binned, its histogram's last edge that nanosecond."""
    column = Column(
        "int64-limit",
        pl.Series("v", [0, 2**63 - 1], pl.Int64).cast(pl.Datetime("ns")),
        ["1970-01-01 00:00:00.000000000", "2262-04-11 23:47:16.854775807"],
    )
    path, frame = column.write(tmp_path)

    examined = held(path, frame)

    assert compared(examined).text["v"].to_list() == column.text
    histogram = viewed(examined).stats["1"].histogram
    assert histogram is not None
    assert histogram.edges[-1] == "2262-04-11 23:47:16.854775807"


FIRST_DAY = -96_465_292
"""-262143-01-01, as days since 1970: the first day polars can print."""
LAST_DAY = 95_026_236
"""+262142-12-31, as days since 1970: the last day polars can print."""
MICROS_A_DAY = 86_400 * 10**6


@pytest.mark.parametrize(
    ("dtype", "first", "last"),
    [
        (pl.Date, FIRST_DAY, LAST_DAY),
        (pl.Datetime("ms"), FIRST_DAY * 86_400_000, (LAST_DAY + 1) * 86_400_000 - 1),
        (pl.Datetime("us"), FIRST_DAY * MICROS_A_DAY, (LAST_DAY + 1) * MICROS_A_DAY - 1),
        (pl.Datetime("us", "UTC"), FIRST_DAY * MICROS_A_DAY, (LAST_DAY + 1) * MICROS_A_DAY - 1),
    ],
    ids=str,
)
def test_a_date_polars_cannot_print_is_refused_by_name_and_the_last_it_can_reads(
    tmp_path: Path, dtype: pl.DataType, first: int, last: int
) -> None:
    """chrono, which polars prints a date through, panics past its years; the file is
    refused before it gets there, and one on the first or last day it can print reads."""
    physical = pl.Int32 if dtype == pl.Date else pl.Int64
    edges = pl.DataFrame({"v": pl.Series(values=[first, last], dtype=physical).cast(dtype)})
    edges.write_parquet(tmp_path / "edges.parquet")
    held(tmp_path / "edges.parquet", edges)

    for beyond in (first - 1, last + 1):
        frame = pl.DataFrame(
            {"id": [1], "far": pl.Series(values=[beyond], dtype=physical).cast(dtype)}
        )
        path = tmp_path / "far.parquet"
        frame.write_parquet(path)

        assert "column far holds a date polars cannot print" in refused(examine(path))


@pytest.mark.parametrize(
    "far",
    [
        pl.Series("far", [[0, 2**63 - 1]], pl.List(pl.Int64)).cast(pl.List(pl.Datetime("us"))),
        pl.Series("far", [{"at": 2**63 - 1}]).cast(pl.Struct({"at": pl.Datetime("us")})),
    ],
    ids=["list", "struct"],
)
def test_a_date_polars_cannot_print_inside_a_nested_column_is_refused_by_name(
    tmp_path: Path, far: pl.Series
) -> None:
    path = tmp_path / "far.parquet"
    pl.DataFrame({"id": [1]}).with_columns(far).write_parquet(path)

    assert "column far holds a date polars cannot print" in refused(examine(path))


def _int96(path: Path, table: dict[str, Any]) -> None:
    """``table`` written with its timestamps as INT96 and no Arrow schema, as Spark writes
    them: polars then reads them at nanoseconds, where they have only 1677 to 2262."""
    pa = pytest.importorskip("pyarrow")
    pytest.importorskip("pyarrow.parquet").write_table(
        pa.table(table), path, use_deprecated_int96_timestamps=True, store_schema=False
    )
    schema = _footer(path).schema
    assert "INT96" in {schema.column(at).physical_type for at in range(len(schema))}
    assert "ARROW:schema" not in pl.read_parquet_metadata(path)


def test_an_int96_timestamp_inside_what_polars_holds_reads(tmp_path: Path) -> None:
    path = tmp_path / "int96.parquet"
    _int96(path, {"at": [dt.datetime(2000, 1, 1, 12, 30), None]})

    examined = held(path, pl.read_parquet(path))

    assert rows(examined) == [("2000-01-01 12:30:00.000000000",), (None,)]


@pytest.mark.parametrize("year", [1600, 3000, 9999])
def test_an_int96_timestamp_outside_what_polars_holds_is_refused_by_name(
    tmp_path: Path, year: int
) -> None:
    """Every such value reads as the same last nanosecond, so it is refused, not misread."""
    path = tmp_path / "int96.parquet"
    _int96(path, {"id": [1, 2], "at": [dt.datetime(2000, 1, 1), dt.datetime(year, 1, 1)]})
    assert pl.read_parquet(path)["at"][1] == pl.Series([2**63 - 1]).cast(pl.Datetime("ns"))[0]

    assert "column at holds an INT96 timestamp before 1677 or after 2262" in refused(examine(path))


@pytest.mark.parametrize("nested", ["list", "struct"])
def test_an_int96_timestamp_inside_a_nested_column_outside_what_polars_holds_is_refused(
    tmp_path: Path, nested: str
) -> None:
    pa = pytest.importorskip("pyarrow")
    far = dt.datetime(3000, 1, 1)
    column = (
        pa.array([[dt.datetime(2000, 1, 1), far]], pa.list_(pa.timestamp("us")))
        if nested == "list"
        else pa.array([{"t": far}], pa.struct([("t", pa.timestamp("us"))]))
    )
    path = tmp_path / "int96.parquet"
    _int96(path, {"id": [1], "at": column})

    assert "column at holds an INT96 timestamp before 1677 or after 2262" in refused(examine(path))


# A page polars cannot decode (ticket 23).


def _undecodable(path: Path) -> None:
    """A fixed-length binary column encoded BYTE_STREAM_SPLIT, which polars does not decode:
    its footer reads and its pages do not."""
    pa = pytest.importorskip("pyarrow")
    pytest.importorskip("pyarrow.parquet").write_table(
        pa.table({"id": [1, 2], "code": pa.array([b"ab", b"cd"], pa.binary(2))}),
        path,
        use_dictionary=False,
        column_encoding={"id": "PLAIN", "code": "BYTE_STREAM_SPLIT"},
    )
    assert pl.read_parquet_schema(path) == {"id": pl.Int64, "code": pl.Binary}


def test_a_page_polars_cannot_decode_is_refused_by_name(tmp_path: Path) -> None:
    path = tmp_path / "split.parquet"
    _undecodable(path)

    assert '"ByteStreamSplit"-encoded' in refused(examine(path))


@pytest.mark.parametrize(
    "read",
    [
        lambda view: view.columns,
        lambda view: view.window(0, 10),
        lambda view: view.total((Sorted("1"),)),
        lambda view: view.total(filter=Term("x")),
        lambda view: view.stats("1"),
    ],
    ids=["columns", "window", "sort", "filter", "stats"],
)
def test_every_read_of_a_page_polars_cannot_decode_fails_by_name(
    tmp_path: Path, read: Callable[[View], object]
) -> None:
    """Each of the viewer's reads, asked before its columns are: none of them is first."""
    path = tmp_path / "split.parquet"
    _undecodable(path)

    with pytest.raises(EngineError) as failure:
        read(View(read_typed(path)))

    assert failure.value.code == UNREADABLE_FILE
    assert failure.value.message.startswith("split.parquet could not be read: ")


# A list in a legacy layout (ticket 24). The three vendored specimens that store one are
# refused; every layout a writer puts under parquet's LIST or MAP annotation still reads.


@pytest.mark.parametrize("compliant", [True, False], ids=["element", "item"])
def test_every_list_and_map_pyarrow_writes_reads(tmp_path: Path, compliant: bool) -> None:
    """pyarrow names a list's element ``element``, or ``item`` as it did before parquet's
    standard said: both are the standard's layout, and not refused as a legacy one."""
    pa = pytest.importorskip("pyarrow")
    table = pa.table(
        {
            "list": pa.array([[1, None], None], pa.list_(pa.int64())),
            "lists": pa.array([[[1], []], [None]], pa.list_(pa.list_(pa.int64()))),
            "structs": pa.array([[{"a": 1}], []], pa.list_(pa.struct([("a", pa.int64())]))),
            "struct": pa.array(
                [{"b": [1, 2]}, {"b": None}], pa.struct([("b", pa.list_(pa.int64()))])
            ),
            "map": pa.array([[("k", 1)], []], pa.map_(pa.string(), pa.int64())),
        }
    )
    path = tmp_path / "lists.parquet"
    pytest.importorskip("pyarrow.parquet").write_table(
        table, path, use_compliant_nested_type=compliant
    )
    schema = str(_footer(path).schema)
    element = "element" if compliant else "item"
    assert "repeated group field_id=-1 list {" in schema
    assert f"optional int64 field_id=-1 {element};" in schema

    examined = held(path, pl.read_parquet(path))

    assert rows(examined) == [
        ("[1,null]", "[[1],[]]", '[{"a":1}]', '{"b":[1,2]}', '[{"key":"k","value":1}]'),
        (None, "[null]", "[]", '{"b":null}', "[]"),
    ]


# A footer polars does not accept (ticket 25). polars reads a parquet's footer with a
# Thrift reader of its own, which refuses a part of the format newer than it, or one a
# writer set down its own way, as it refuses a damaged footer.

_COLUMN_ORDER_AT = -12
"""Where the one column's ``ColumnOrder`` begins in a parquet polars writes, from the end
of the file: its field header, the empty ``TypeDefinedOrder``, the stops of the union
and of ``FileMetaData``, then the footer's length and ``PAR1``."""


def _column_ordered(path: Path, header: int) -> None:
    """A parquet of one column whose ``ColumnOrder`` has its field header set to
    ``header``, where polars writes ``0x1c``: field 1, ``TYPE_ORDER``, a struct."""
    pl.DataFrame({"a": [1, 2]}).write_parquet(path)
    written = bytearray(path.read_bytes())
    assert written[_COLUMN_ORDER_AT:] == b"\x1c\x00\x00\x00" + written[-8:]
    written[_COLUMN_ORDER_AT] = header
    path.write_bytes(written)


def test_a_well_formed_footer_polars_does_not_know_is_refused_in_tabdiffs_words(
    tmp_path: Path,
) -> None:
    """A column order of field 3, as parquet-format #584 added for INT96: the footer is
    well formed, and polars' reader knows only field 1."""
    path = tmp_path / "ordered.parquet"
    _column_ordered(path, 0x3C)

    assert refused(examine(path)) == (
        "ordered.parquet could not be read: polars' parquet reader does not accept its "
        "footer, where a parquet says what it holds (ColumnOrder union has no variant "
        "set). The footer is well formed, so this is most likely a part of the format "
        "newer than that reader, or one the file's writer set down its own way, rather "
        "than damage"
    )


def test_a_damaged_footer_is_refused_in_polars_words(tmp_path: Path) -> None:
    """A field header of wire type 14, which Thrift's compact protocol does not have."""
    path = tmp_path / "damaged.parquet"
    _column_ordered(path, 0x1E)

    assert refused(examine(path)) == (
        "damaged.parquet could not be read: parquet: File out of specification: "
        "Unexpected struct field type 14"
    )


def test_a_footer_counting_more_than_it_holds_is_not_well_formed(tmp_path: Path) -> None:
    """A list of 2**62 bytes in a footer of seven: counted against the bytes left, not
    skipped one by one for as long as the count says."""
    data = b"\x19\xf3" + _varint(2**62) + b"\x00"
    path = tmp_path / "counted.parquet"
    path.write_bytes(b"PAR1" + data + len(data).to_bytes(4, "little") + b"PAR1")

    assert not footer.well_formed(path)


def _varint(value: int) -> bytes:
    """``value`` as Thrift's compact protocol writes an unsigned count."""
    written = bytearray()
    while value >= 0x80:
        written.append(value & 0x7F | 0x80)
        value >>= 7
    return bytes([*written, value])
