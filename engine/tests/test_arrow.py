"""Arrow IPC files, read as a parquet is: typed, and converted into a typed parquet in the cache.

Written at test time through polars' ``write_ipc``, the one writer the engine
links. Each file goes through ``examine`` and is held to the invariants beside
the frame it was written from, and where a parquet of the same frame exists it
is held to read exactly as that parquet does, on both paths: an Arrow file is a
parquet that is not yet one.
"""

import datetime as dt
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Literal

import polars as pl
import pytest
from examine import Compared, Examined, Viewed, assert_invariants, examine
from test_viewer_polars import typed

from captain_grid_engine import cache, reader
from captain_grid_engine.errors import INTERNAL, UNREADABLE_FILE, EngineError
from captain_grid_engine.reader import ARROWS, read_table, read_typed
from captain_grid_engine.viewer import View

Compression = Literal["uncompressed", "lz4", "zstd"]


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


ORDERS = pl.DataFrame(
    {
        "id": [1, 2, 3],
        "name": ["alice", "bob", None],
        "amount": [10.5, 20.0, 30.25],
        "when": [dt.date(2024, 1, 15), dt.date(2024, 2, 1), None],
    }
)

FORMS = pl.DataFrame(
    {
        "id": [1, 2],
        "items": [[1, 2], None],
        "point": [{"x": 1, "y": "a"}, {"x": 2, "y": None}],
        "took": [dt.timedelta(hours=1, minutes=30), None],
        "bytes": [b"\xff\x00", b"a"],
    }
)
"""A list, a struct, a duration and binary: every column a cast cannot turn into text."""


@pytest.mark.parametrize("compression", ["uncompressed", "lz4", "zstd"])
@pytest.mark.parametrize("extension", ARROWS)
def test_an_arrow_file_reads_on_both_paths(
    tmp_path: Path, extension: str, compression: Compression
) -> None:
    path = tmp_path / f"orders{extension}"
    ORDERS.write_ipc(path, compression=compression)

    examined = examine(path)
    assert_invariants(examined, ORDERS)

    text = compared(examined)
    assert text.text.rows() == [
        ("1", "alice", "10.5", "2024-01-15"),
        ("2", "bob", "20.0", "2024-02-01"),
        ("3", None, "30.25", None),
    ]
    assert text.table.described.format == "parquet"
    assert viewed(examined).typed.equals(ORDERS)
    assert viewed(examined).typed.schema == ORDERS.schema


def test_an_arrow_file_s_forms_are_a_parquet_s(tmp_path: Path) -> None:
    """ADR-0026's JSON and ADR-0042's ISO 8601 and hex, as the parquet of the same frame reads."""
    arrow, parquet = tmp_path / "forms.arrow", tmp_path / "forms.parquet"
    FORMS.write_ipc(arrow)
    FORMS.write_parquet(parquet)

    from_arrow, from_parquet = examine(arrow), examine(parquet)
    assert_invariants(from_arrow, FORMS)

    assert compared(from_arrow).text.rows() == [
        ("1", "[1,2]", '{"x":1,"y":"a"}', "PT1H30M", "ff00"),
        ("2", None, '{"x":2,"y":null}', None, "61"),
    ]
    assert compared(from_arrow).text.equals(compared(from_parquet).text)
    assert compared(from_arrow).table.types == compared(from_parquet).table.types
    assert viewed(from_arrow).typed.equals(viewed(from_parquet).typed)


def test_a_viewer_holds_the_types_the_file_stores(tmp_path: Path) -> None:
    path = tmp_path / "forms.feather"
    FORMS.write_ipc(path)

    assert read_typed(path).frame.collect().schema == FORMS.schema


def test_copy_as_python_scans_the_typed_parquet_in_the_cache(tmp_path: Path) -> None:
    path = tmp_path / "orders.arrow"
    ORDERS.write_ipc(path)
    opened = View(read_typed(path))

    code = opened.polars(None)

    assert opened.table.parquet is not None and opened.table.parquet != path
    assert code.count("pl.scan_parquet(") == 1
    assert f"pl.scan_parquet({typed(opened.table.parquet)})" in code
    assert "# orders.arrow, as Captain Grid read it into its cache" in code
    assert "scan_ipc" not in code


def test_viewing_then_comparing_reads_the_file_once(tmp_path: Path) -> None:
    """The typed copy is what the text one is made from, so the source is converted once."""
    path = tmp_path / "orders.arrow"
    ORDERS.write_ipc(path)
    typed = read_typed(path)
    typed_parquet = typed.parquet
    assert typed_parquet is not None
    before = typed_parquet.stat().st_mtime_ns

    read_table(path)

    assert typed_parquet.stat().st_mtime_ns == before
    assert read_typed(path).parquet == typed_parquet


def broken_arrow(folder: Path) -> Path:
    """An lz4 Arrow file whose body is overwritten so that it cannot be decompressed; its schema
    is intact."""
    path = folder / "broken.arrow"
    ORDERS.write_ipc(path, compression="lz4")
    stored = bytearray(path.read_bytes())
    middle = len(stored) // 2
    stored[middle - 40 : middle + 40] = b"\xff" * 80
    path.write_bytes(stored)
    return path


@pytest.mark.parametrize(
    "write",
    [
        broken_arrow,
        lambda folder: _written(folder / "text.arrow", b"id,name\n1,alice\n"),
        lambda folder: _written(folder / "empty.feather", b""),
    ],
    ids=["corrupt body", "a csv", "empty"],
)
def test_a_file_that_is_not_arrow_is_an_unreadable_file_named(tmp_path: Path, write) -> None:
    path = write(tmp_path)

    examined = examine(path)

    for outcome in (examined.compared, examined.viewed):
        assert isinstance(outcome, EngineError), outcome
        assert outcome.code == UNREADABLE_FILE
        assert path.name in outcome.message


def test_the_comparison_says_why_as_the_viewer_does(tmp_path: Path) -> None:
    """The typed copy fails inside the text conversion, and is named once, not twice."""
    path = _written(tmp_path / "text.arrow", b"id,name\n1,alice\n")

    with pytest.raises(EngineError) as compared:
        read_table(path)
    with pytest.raises(EngineError) as viewed:
        read_typed(path)

    assert compared.value.message == viewed.value.message
    assert compared.value.message.count(path.name) == 1


def test_a_machine_with_nowhere_to_copy_it_is_internal_on_both_paths(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "orders.arrow"
    ORDERS.write_ipc(path)

    normalised = cache.normalised

    def copy_unavailable(source: Path, convert: Callable[[Path, Path], object], variant: str = ""):
        # Only the typed copy, which the comparison makes inside its own conversion.
        if variant == reader._TYPED:
            raise cache.Unavailable("no room")
        return normalised(source, convert, variant)

    monkeypatch.setattr(cache, "normalised", copy_unavailable)
    for read in (read_table, read_typed):
        with pytest.raises(EngineError) as raised:
            read(path)
        assert raised.value.code == INTERNAL


def _written(path: Path, content: bytes) -> Path:
    path.write_bytes(content)
    return path
