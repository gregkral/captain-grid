"""Files that break things by their size or shape rather than their content, each read in time.

Built at test time and never committed: a cell at the workbook maximum of 32,767
characters, a csv of a million empty lines, a deeply nested struct, a workbook
declaring the whole sheet as its range, and thousands of columns. Each goes
through ``examine``, is held to the invariants, and is timed against a stated
budget: **the budget is the assertion**. Each docstring gives the budget and
what the dev machine measured (2026-09-26, macOS arm64, python 3.14.7), which
is ``examine``'s whole run — both read paths, every column sorted both ways and
counted — and so more than the extension spends opening the same file.

No size guard is in the reader. A shape that misses its budget has a ticket of
its own, naming what it costs and where, and is marked expected-to-fail under
it rather than guarded here.

**The slow shapes are behind** ``make scaling``, which sets ``CAPTAIN_GRID_SCALING``:
each takes two minutes or more while it misses its budget, and
``make check`` runs only the ones that take a second.

ADR-0014 applies to each: the point of a case is the shape of the file, so each
test first checks the written file has it.
"""

import os
import time
import zipfile
from collections.abc import Iterator
from pathlib import Path

import polars as pl
import pytest
import xlsx_fixtures as xlsx
import xlsxwriter
from examine import Compared, Examined, Viewed, assert_invariants, examine

from captain_grid_engine import cache
from captain_grid_engine.errors import EngineError

SCALING = "CAPTAIN_GRID_SCALING"
"""Set by ``make scaling``. Its absence keeps the slow shapes out of ``make check``."""

slow = pytest.mark.skipif(
    SCALING not in os.environ,
    reason=f"a shape too slow for make check: make scaling (or set {SCALING})",
)


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No converted parquet outlives a test, so each file is read, and timed, from scratch."""
    cache.discard()
    yield
    cache.discard()


def within(path: Path, seconds: float) -> Examined:
    """``path`` examined inside ``seconds`` and held to every invariant."""
    started = time.perf_counter()
    examined = examine(path)
    took = time.perf_counter() - started
    assert_invariants(examined)
    assert took <= seconds, f"{path.name} took {took:.2f}s against a budget of {seconds}s"
    return examined


def text(examined: Examined) -> pl.DataFrame:
    """The comparison path's rows, which must have been read."""
    assert isinstance(examined.compared, Compared), examined.compared
    return examined.compared.text


def test_a_cell_at_the_workbook_maximum_reads_whole(tmp_path: Path) -> None:
    """Budget 2s; measured 0.05s. 32,767 characters, every one of them read back."""
    longest = ("0123456789" * 3_277)[:32_767]
    path = tmp_path / "longest-cell.xlsx"
    with xlsxwriter.Workbook(path) as workbook:
        sheet = workbook.add_worksheet()
        sheet.write_row(0, 0, ["id", "text"])
        sheet.write_row(1, 0, [1, longest])
    with zipfile.ZipFile(path) as written:
        assert f"<t>{longest}</t>" in written.read("xl/sharedStrings.xml").decode("utf-8")

    examined = within(path, 2)
    assert text(examined).rows() == [("1", longest)]
    assert isinstance(examined.viewed, Viewed), examined.viewed
    assert examined.viewed.typed.rows() == [(1, longest)]


def test_a_million_empty_lines_after_a_csvs_rows_read_as_blank_rows(tmp_path: Path) -> None:
    """Budget 5s; measured 0.93s. A padded export: every blank line a row, as ADR-0014 rules."""
    path = tmp_path / "padded.csv"
    path.write_bytes(b"id,note\n1,a\n" + b"\n" * 1_000_000)

    read = text(within(path, 5))
    assert read.row(0) == ("1", "a")
    assert read.slice(1).select(pl.all_horizontal(pl.all().is_null()).all()).item()
    assert read.height == 1_000_001


def test_a_csv_of_only_a_million_empty_lines_fails_by_name(tmp_path: Path) -> None:
    """Budget 1s; measured 0.01s. Nothing but blank lines has no header, however many."""
    path = tmp_path / "blank.csv"
    path.write_bytes(b"\n" * 1_000_000)

    examined = within(path, 1)
    assert isinstance(examined.compared, EngineError)
    assert "no header row" in examined.compared.message


def nested(path: Path, depth: int) -> Path:
    """A parquet of an id and a struct ``depth`` levels deep, checked to be that deep."""
    struct = pl.lit(1)
    for level in range(depth):
        struct = pl.struct(struct.alias(f"l{level}"))
    pl.select(pl.int_range(1_000).alias("id"), struct.alias("deep")).write_parquet(path)
    dtype = pl.read_parquet_schema(path)["deep"]
    levels = 0
    while isinstance(dtype, pl.Struct):
        dtype, levels = dtype.fields[0].dtype, levels + 1
    assert levels == depth
    return path


def written_json(depth: int) -> str:
    """The JSON a struct written by ``nested`` arrives as (ADR-0026)."""
    written = "1"
    for level in range(depth):
        written = f'{{"l{level}":{written}}}'
    return written


def test_a_struct_a_hundred_levels_deep_reads_as_json(tmp_path: Path) -> None:
    """Budget 2s; measured 0.21s.

    It grows steeply with the depth — 2.8s at 256 levels, 10.3s at
    400 — and a few hundred levels deeper it is a traceback: see the next test.
    """
    depth = 100
    read = text(within(nested(tmp_path / "deep.parquet", depth), 2))
    assert read.height == 1_000
    assert read.select((pl.col("deep") == written_json(depth)).all()).item()


@slow
@pytest.mark.xfail(
    strict=True,
    raises=RecursionError,
    reason="a struct hundreds of levels deep sinks the viewer",
)
def test_a_struct_512_levels_deep_reads_as_json(tmp_path: Path) -> None:
    """Budget 2s, as a hundred levels have; measured 127s, then a ``RecursionError``."""
    depth = 512
    read = text(within(nested(tmp_path / "deeper.parquet", depth), 2))
    assert read.select((pl.col("deep") == written_json(depth)).all()).item()


def test_a_workbook_declaring_the_whole_sheet_reads_only_its_cells(tmp_path: Path) -> None:
    """Budget 1s; measured 0.03s. ``A1:XFD1048576`` over six cells: the range is not believed."""
    path = xlsx.write_workbook(
        tmp_path / "whole-sheet.xlsx",
        [xlsx.text_row(1, "id", "name", "note"), xlsx.text_row(2, "1", "a", "x")],
        "A1:XFD1048576",
    )
    with zipfile.ZipFile(path) as written:
        sheet = written.read("xl/worksheets/sheet1.xml").decode("utf-8")
    assert '<dimension ref="A1:XFD1048576"/>' in sheet

    read = text(within(path, 1))
    assert read.columns == ["id", "name", "note"]
    assert read.rows() == [("1", "a", "x")]


@slow
def test_a_csv_of_two_thousand_columns_reads_in_time(tmp_path: Path) -> None:
    """Budget 30s, ADR-0010's for opening a file of 625 times as many cells; measured 24.7s.

    Ten rows. A workbook and a parquet of the same table measured 24.9s and
    22.4s: the cost is past the reader, so the csv stands for all three. It was
    135s until issue 26 (2026-09-27), most of it the viewer's 4,001 windows at
    about 30ms each, which are 2ms each now; most of what is left is the
    [[key proposal]], 6s asking eight columns a round, and the comparison, 5s.
    """
    path = tmp_path / "wide.csv"
    pl.select(pl.int_range(10).cast(pl.String).alias(f"c{at}") for at in range(2_000)).write_csv(
        path
    )
    assert path.read_text().splitlines()[0].count(",") == 1_999

    read = text(within(path, 30))
    assert read.shape == (10, 2_000)
