"""Every file is read through a parquet, and only converted when it has to be (ADR-0020).

The reader's own suite asserts what the formats produce; this one asserts the
route they take to get there — that a table is a plan rather than rows, that the
parquet behind it is derived data in a temp directory, and that a second read of
an unchanged file does not pay for the conversion twice.

The cache is shared by everything in a process — or, where the extension names
one, by every engine in a window — so every test here clears it on the way out
rather than leaving the next one to guess what has already been converted.
"""

import json
import os
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path

import polars as pl
import pytest
import xlsx_fixtures as xlsx
from test_readers import SHARED_COLUMNS, SHARED_ROWS, write_csv, write_xlsx

from captain_grid_engine import cache
from captain_grid_engine.errors import EngineError
from captain_grid_engine.reader import Table, read_table


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No normalised parquet outlives a test here, so each one converts from scratch."""
    cache.discard()
    yield
    cache.discard()


def one_row_csv(path: Path, note: str) -> Path:
    return write_csv(path, ("id", "note"), [("1", note)])


def parquet_of(table: Table) -> Path:
    """The parquet a table read from a file scans, which every test here has one of."""
    assert table.parquet is not None
    return table.parquet


@pytest.mark.parametrize("format_name", ["csv", "xlsx"])
def test_a_source_file_is_read_through_a_parquet_in_the_cache(
    tmp_path: Path, format_name: str
) -> None:
    """The parquet is derived data: it sits in the cache, not beside the file it came from."""
    if format_name == "csv":
        source = write_csv(tmp_path / "shared.csv", SHARED_COLUMNS, SHARED_ROWS)
    else:
        source = write_xlsx(tmp_path / "shared.xlsx")

    table = read_table(source)

    assert isinstance(table.frame, pl.LazyFrame)
    assert parquet_of(table).parent == cache.directory()
    assert parquet_of(table).suffix == ".parquet"
    assert sorted(path.name for path in tmp_path.iterdir()) == [source.name]


def test_the_schema_and_the_row_count_are_known_without_collecting_the_rows(
    tmp_path: Path,
) -> None:
    """A parquet states both in its footer, which is what lets a summary be cheap."""
    source = write_csv(tmp_path / "shared.csv", SHARED_COLUMNS, SHARED_ROWS)

    table = read_table(source)

    assert table.columns == SHARED_COLUMNS
    assert table.width == 3
    assert table.height == len(SHARED_ROWS)


def test_reading_the_same_unchanged_file_twice_converts_it_once(tmp_path: Path) -> None:
    """The point of the cache: a second comparison of the same pair re-reads nothing.

    A workbook, because that is the format where converting is the expensive part
    — there is no ``scan_excel`` and the whole file is read to make the parquet.
    """
    source = write_xlsx(tmp_path / "shared.xlsx")

    first = read_table(source)
    converted_at = parquet_of(first).stat().st_mtime_ns
    second = read_table(source)

    assert parquet_of(second) == parquet_of(first)
    assert parquet_of(second).stat().st_mtime_ns == converted_at


def test_a_file_edited_between_two_reads_is_converted_again(tmp_path: Path) -> None:
    """A stale parquet would report a difference that has already been fixed."""
    source = one_row_csv(tmp_path / "notes.csv", "before")

    first = read_table(source)
    one_row_csv(source, "after!")
    second = read_table(source)

    assert parquet_of(second) != parquet_of(first)
    assert second.frame.collect()["note"].to_list() == ["after!"]
    assert first.frame.collect()["note"].to_list() == ["before"]


def test_a_file_touched_without_changing_size_is_converted_again(tmp_path: Path) -> None:
    """Size alone is a weak identity, so the modification time is part of the key too."""
    source = one_row_csv(tmp_path / "notes.csv", "aaaaaa")

    first = read_table(source)
    one_row_csv(source, "bbbbbb")
    os.utime(source, ns=(0, source.stat().st_mtime_ns + 1_000_000_000))
    second = read_table(source)

    assert parquet_of(second) != parquet_of(first)
    assert second.frame.collect()["note"].to_list() == ["bbbbbb"]


NO_SUCH_NAME_ON_WINDOWS = pytest.mark.skipif(
    sys.platform == "win32", reason="Windows allows no * or ? in a file name (ticket 33)"
)


@pytest.mark.parametrize(
    "name",
    [
        "invoices[1]",
        "report{final}",
        pytest.param("q1*draft", marks=NO_SUCH_NAME_ON_WINDOWS),
        pytest.param("who?", marks=NO_SUCH_NAME_ON_WINDOWS),
    ],
)
def test_a_file_whose_name_looks_like_a_glob_is_read_like_any_other(
    tmp_path: Path, name: str
) -> None:
    """A path is a path the user picked, not a pattern (ADR-0020).

    ``invoices[1].csv`` is what a browser calls the second copy of a download,
    and a scan that expands it matches nothing and fails talking about path
    expansion. Nothing in the reader globs, on the source or on the parquet it
    is converted into.
    """
    source = one_row_csv(tmp_path / f"{name}.csv", "alice")

    table = read_table(source)

    assert table.columns == ("id", "note")
    assert table.frame.collect()["note"].to_list() == ["alice"]


def test_two_files_with_the_same_name_in_different_directories_get_their_own_parquets(
    tmp_path: Path,
) -> None:
    """A comparison is usually one file against the same name somewhere else."""
    for directory in ("before", "after"):
        (tmp_path / directory).mkdir()

    first = read_table(one_row_csv(tmp_path / "before" / "book.csv", "one"))
    second = read_table(one_row_csv(tmp_path / "after" / "book.csv", "two"))

    assert parquet_of(first) != parquet_of(second)
    assert first.frame.collect()["note"].to_list() == ["one"]
    assert second.frame.collect()["note"].to_list() == ["two"]


def test_a_conversion_that_fails_leaves_nothing_behind_to_be_trusted_later(
    tmp_path: Path,
) -> None:
    """A half-written parquet reused as a whole one would be a silently truncated file."""
    source = tmp_path / "impostor.xlsx"
    source.write_bytes(b"\x00\x01\x02 not a workbook")

    with pytest.raises(EngineError):
        read_table(source)

    assert list(cache.directory().iterdir()) == []


def test_the_cache_is_a_directory_the_process_can_throw_away(tmp_path: Path) -> None:
    """Nothing in it is anybody's data, so discarding it is always allowed."""
    read_table(write_csv(tmp_path / "shared.csv", SHARED_COLUMNS, SHARED_ROWS))
    directory = cache.directory()
    assert list(directory.iterdir())

    cache.discard()

    assert not directory.exists()
    assert cache.directory() != directory


def test_a_workbook_and_its_parquet_hold_the_same_rows(tmp_path: Path) -> None:
    """The conversion is the reader: what lands in the parquet is what ADR-0017 says."""
    source = xlsx.write_workbook(
        tmp_path / "book.xlsx",
        [xlsx.text_row(1, "id", "name"), xlsx.text_row(2, "1", "alice")],
        "A1:B2",
    )

    table = read_table(source)

    assert pl.read_parquet(parquet_of(table)).to_dicts() == [{"id": "1", "name": "alice"}]


# One directory per VS Code window (ADR-0044). The extension makes it and names it
# to every engine it starts, so a second engine reads the first one's parquet
# rather than converting the file again. Each engine here is a real process,
# because what is being claimed is that nothing the second needs lives in the
# first one's memory.

_ENGINE = """
import dataclasses, json, sys
from captain_grid_engine import cache
from captain_grid_engine.reader import read_table
table = read_table(sys.argv[1])
print(json.dumps({
    "parquet": str(table.parquet),
    "headers": table.headers,
    "described": dataclasses.asdict(table.described),
    "directory": str(cache.directory()),
}))
"""


def engine_reads(source: Path, shared: Path | None) -> dict[str, object]:
    """What an engine process of its own reads ``source`` as, given ``shared`` or not."""
    environment = {key: value for key, value in os.environ.items() if key != cache.SHARED}
    if shared is not None:
        environment[cache.SHARED] = str(shared)
    done = subprocess.run(
        [sys.executable, "-c", _ENGINE, str(source)],
        capture_output=True,
        text=True,
        check=False,
        env=environment,
    )
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def semicolons_in_1252(path: Path) -> Path:
    path.write_bytes("id;name\n1;café\n2;€5\n".encode("windows-1252"))
    return path


@pytest.mark.parametrize("format_name", ["csv", "xlsx"])
def test_two_engines_given_one_directory_convert_a_file_once_between_them(
    tmp_path: Path, format_name: str
) -> None:
    """The second engine gets the parquet and every fact the first learned converting it."""
    shared = tmp_path / "window"
    shared.mkdir()
    if format_name == "csv":
        source = semicolons_in_1252(tmp_path / "legacy.csv")
    else:
        source = xlsx.write_sheets(
            tmp_path / "quarters.xlsx",
            [
                (name, [xlsx.text_row(1, "id", "quarter"), xlsx.text_row(2, "1", name)], "A1:B2")
                for name in ("Q1", "Q2")
            ],
        )

    first = engine_reads(source, shared)
    parquet = Path(str(first["parquet"]))
    converted = parquet.stat()
    second = engine_reads(source, shared)

    assert second == first
    assert parquet.parent == shared
    assert (parquet.stat().st_ino, parquet.stat().st_mtime_ns) == (
        converted.st_ino,
        converted.st_mtime_ns,
    )
    assert len(list(shared.glob("*.parquet"))) == 1
    described = first["described"]
    assert isinstance(described, dict)
    if format_name == "csv":
        assert (described["delimiter"], described["encoding"]) == (";", "windows-1252")
    else:
        assert described["sheets"] == ["Q1", "Q2"]


def test_an_engine_leaves_a_directory_it_was_given_behind(tmp_path: Path) -> None:
    """It is the window's, and the window's other engines are still reading from it."""
    shared = tmp_path / "window"
    shared.mkdir()

    engine_reads(one_row_csv(tmp_path / "notes.csv", "kept"), shared)

    assert list(shared.glob("*.parquet"))


def test_an_engine_given_no_directory_makes_its_own_and_removes_it(tmp_path: Path) -> None:
    """Tests and the CLI start an engine with no window behind it, and it cleans up after itself."""
    source = one_row_csv(tmp_path / "notes.csv", "alone")

    first = engine_reads(source, None)
    second = engine_reads(source, None)

    assert first["directory"] != second["directory"]
    assert not Path(str(first["directory"])).exists()
    assert not Path(str(second["directory"])).exists()


def test_two_conversions_of_one_file_at_once_both_succeed_and_one_is_kept(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """What two engines racing for one file do: both do the work, the move keeps one, neither fails.

    The race is staged in one process: while the first conversion is writing,
    a second read of the same file converts it and puts its parquet in place.
    """
    monkeypatch.setenv(cache.SHARED, str(tmp_path / "window"))
    source = one_row_csv(tmp_path / "notes.csv", "raced")
    raced: list[Table] = []

    def convert_racing(path: Path, destination: Path) -> dict[str, str]:
        if not raced:
            raced.append(read_table(path))
        pl.DataFrame({"id": ["1"], "note": ["raced"]}).write_parquet(destination)
        return {"said": "first"}

    # The variant ``read_table`` gives a file read with no [[source]] settings,
    # so the racing read lands on the same parquet.
    parquet, said = cache.normalised(source, convert_racing, variant="\0\0")

    assert raced[0].parquet == parquet
    assert said == {"said": "first"}
    assert pl.read_parquet(parquet).rows() == [("1", "raced")]
    assert [path.name for path in parquet.parent.iterdir() if "pending" in path.name] == []


def test_a_conversion_that_loses_the_race_on_windows_takes_the_winner_s(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Windows refuses to replace a parquet another engine has open, and that is not a failure.

    The other engine converted the same state of the same file, so what it put
    in place is what this conversion would have.
    """
    monkeypatch.setenv(cache.SHARED, str(tmp_path / "window"))
    source = semicolons_in_1252(tmp_path / "legacy.csv")
    replace = os.replace

    def held_open(pending: Path, destination: Path) -> None:
        if Path(destination).exists():
            raise PermissionError(13, "The process cannot access the file", str(destination))
        replace(pending, destination)

    def convert_racing(path: Path, destination: Path) -> dict[str, str]:
        winner.append(read_table(path))
        pl.DataFrame({"id": ["1"], "name": ["café"]}).write_parquet(destination)
        return {"said": "second"}

    winner: list[Table] = []
    monkeypatch.setattr(cache.os, "replace", held_open)
    parquet, learned = cache.normalised(source, convert_racing, variant="\0\0")

    assert parquet == winner[0].parquet
    assert learned["described"]["delimiter"] == ";"
    assert [path.name for path in parquet.parent.iterdir() if "pending" in path.name] == []
