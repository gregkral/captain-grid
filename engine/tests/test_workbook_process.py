"""A workbook is converted in a process of its own (ADR-0088).

calamine holds every cell of a sheet before it gives one row back, and fastexcel
does not give the memory it freed back to macOS. When the child that converts
the workbook exits, the system gets back all of its memory, so after the open
the engine holds about what the same table as a csv leaves.

Each footprint is measured in a child process of the test, so that it is that
process's own and not the pytest run's (``test_freed_memory.py``).
"""

import json
import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest
from budget import dragged, wide
from xlsx_fixtures import text_row, write_workbook

from captain_grid_engine import cache
from captain_grid_engine.errors import INTERNAL, UNREADABLE_FILE, EngineError
from captain_grid_engine.fingerprint import fingerprint
from captain_grid_engine.memory import engine_memory
from captain_grid_engine.profile import Source
from captain_grid_engine.protocol import Session, _fingerprint_of, _versions
from captain_grid_engine.reader import EXACT_NUMBERS, convert_excel, read_table

ROWS, COLUMNS = 30_000, 8
"""The workbook and the csv (``budget.wide``): large enough that what calamine leaves shows.

Measured (2026-10-24, dev machine, macOS arm64, polars 1.44.2, fastexcel
0.21.0), the footprint after the open, before the change: the csv 0.069 GB, the
workbook read in the engine 0.110 GB. Writing the workbook takes about 0.8 s.
"""

CLOSE_TO = 0.015
"""How many GB more than the csv the engine may hold after the open of the workbook.

Less than half of the 0.041 GB that the read in the engine kept.
"""


@pytest.fixture(scope="module")
def same_table(tmp_path_factory: pytest.TempPathFactory) -> tuple[Path, Path]:
    """The same table as a workbook and as a csv."""
    directory = tmp_path_factory.mktemp("same-table")
    frame = wide(ROWS, COLUMNS)
    workbook, text = directory / "table.xlsx", directory / "table.csv"
    frame.write_excel(workbook)
    frame.write_csv(text)
    return workbook, text


@pytest.mark.skipif(sys.platform == "win32", reason="the footprint is not measured on Windows")
@pytest.mark.parametrize("exact", [False, True], ids=["text", "exact-numbers"])
def test_a_workbook_leaves_about_what_a_csv_leaves_after_its_first_open(
    same_table: tuple[Path, Path], monkeypatch: pytest.MonkeyPatch, exact: bool
) -> None:
    workbook, text = same_table
    if exact:
        monkeypatch.setenv(EXACT_NUMBERS, "1")

    as_text = dragged("drag", 0, text)
    as_workbook = dragged("drag", 0, workbook)

    assert as_workbook.open_gigabytes <= as_text.open_gigabytes + CLOSE_TO, (
        f"the workbook kept too much: {as_workbook}, where the csv kept {as_text}"
    )


_CRASH = """\
import os, sys
print("the child broke before it read the workbook", file=sys.stderr, flush=True)
os._exit(3)
"""
"""A ``sitecustomize`` that ends every Python that starts after it is planted, with no result."""


def _plant(code: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Every Python started from now on runs ``code`` first, as its ``sitecustomize``.

    This one runs on as it was: its ``sitecustomize`` is the one it started with.
    """
    planted = tmp_path / "planted"
    planted.mkdir()
    (planted / "sitecustomize.py").write_text(code, encoding="utf-8")
    monkeypatch.setenv("PYTHONPATH", str(planted))


def _break_children(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Every Python started from now on ends at once, with no result."""
    _plant(_CRASH, tmp_path, monkeypatch)


def _small(tmp_path: Path) -> Path:
    return write_workbook(
        tmp_path / "small.xlsx", [text_row(1, "id", "name"), text_row(2, "1", "Alice")], None
    )


_ENDLESS = """\
import os, pathlib, time
import captain_grid_engine  # the allocator setting first (ADR-0087)
import polars as pl

_read, _beat = pl.read_excel, pathlib.Path(os.environ["CAPTAIN_GRID_TEST_BEAT"])

def _endless(*given, **named):
    while True:
        _beat.write_text(str(time.monotonic_ns()), encoding="utf-8")
        _read(*given, **named)

pl.read_excel = _endless
"""
"""A ``sitecustomize`` whose sheet read never ends: it reads the sheet again and again.

Before each read it writes a new value in a beat file, so the test can see that a
read is in progress, and, when the beat stops, that no process reads any more.
"""

BEATS_IN = 1.0
"""How many seconds a reading child takes at most to write a new beat: a read of
the 30,000-row workbook takes less than 0.1 s."""

STARTS_IN = 10.0
"""How many seconds the engine may take to start its child and the child its first sheet read.

The child starts in about 0.12 s (ADR-0088); the rest is room for a busy machine.
"""

STOPS_IN = 10.0
"""How many seconds the child may take to stop after its engine stops."""


def _read_forever(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Every Python started from now on reads a sheet forever; the path is its beat file."""
    _plant(_ENDLESS, tmp_path, monkeypatch)
    beat = tmp_path / "beat"
    monkeypatch.setenv("CAPTAIN_GRID_TEST_BEAT", str(beat))
    monkeypatch.delenv(EXACT_NUMBERS, raising=False)
    return beat


def _beat_starts(beat: Path) -> None:
    deadline = time.monotonic() + STARTS_IN
    while not beat.exists():
        assert time.monotonic() < deadline, "no sheet read began"
        time.sleep(0.05)


def _beat_stops(beat: Path) -> None:
    deadline = time.monotonic() + STOPS_IN
    while True:
        before = beat.read_text(encoding="utf-8")
        time.sleep(BEATS_IN)
        if beat.read_text(encoding="utf-8") == before:
            return
        assert time.monotonic() < deadline, "a child still reads the workbook"


def test_a_child_stops_reading_when_its_engine_is_killed_during_the_read(
    same_table: tuple[Path, Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workbook, _ = same_table
    beat = _read_forever(tmp_path, monkeypatch)
    engine = subprocess.Popen(
        [
            sys.executable,
            "-c",
            "import sys; from pathlib import Path; "
            "from captain_grid_engine.reader import read_table; read_table(Path(sys.argv[1]))",
            str(workbook),
        ]
    )
    try:
        _beat_starts(beat)
    finally:
        engine.kill()
        engine.wait()

    _beat_stops(beat)


@pytest.mark.skipif(
    sys.platform == "win32", reason="Windows has no signal that interrupts a wait from a thread"
)
def test_a_read_interrupted_in_the_engine_stops_its_child(
    same_table: tuple[Path, Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workbook, _ = same_table
    beat = _read_forever(tmp_path, monkeypatch)
    cache.discard()
    reading = threading.get_ident()

    def interrupt() -> None:
        # Interrupt the read even where no beat starts, so the test cannot hang.
        try:
            _beat_starts(beat)
        finally:
            signal.pthread_kill(reading, signal.SIGINT)

    # A process started in the background ignores SIGINT; this one must not.
    ignored = signal.signal(signal.SIGINT, signal.default_int_handler)
    try:
        interrupter = threading.Thread(target=interrupt, daemon=True)
        interrupter.start()
        with pytest.raises(KeyboardInterrupt):
            read_table(workbook)
        interrupter.join()
    finally:
        signal.signal(signal.SIGINT, ignored)

    _beat_stops(beat)


def test_a_child_that_ends_with_no_result_fails_the_read_and_says_why_on_stderr(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    path = _small(tmp_path)
    cache.discard()
    _break_children(tmp_path, monkeypatch)

    with pytest.raises(EngineError) as raised:
        read_table(path)

    assert raised.value.code == UNREADABLE_FILE
    assert raised.value.data["path"] == str(path)
    said = capfd.readouterr().err
    assert "the child broke before it read the workbook" in said
    assert "the workbook's conversion ended with no result (exit code 3)" in said


def test_a_workbook_whose_parquet_is_cached_starts_no_child(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = _small(tmp_path)
    cache.discard()
    first = read_table(path)
    _break_children(tmp_path, monkeypatch)

    again = read_table(path)

    assert again.parquet == first.parquet
    assert again.frame.collect().rows() == [("1", "Alice")]


def test_an_unreadable_workbook_comes_back_as_the_engine_error_it_was(tmp_path: Path) -> None:
    path = tmp_path / "bad.xlsx"
    path.write_bytes(b"\x00\x01\x02 not a workbook")

    with pytest.raises(EngineError) as raised:
        read_table(path)

    reason = (
        "calamine error: Xlsx error: Zip error: invalid Zip archive: Could not find EOCD\n"
        f"Context:\n    0: Could not open workbook at {path}\n"
        f"    1: could not load excel file at {path}\n"
    )
    assert raised.value.code == UNREADABLE_FILE
    assert raised.value.message == f"bad.xlsx could not be read: {reason}"
    assert raised.value.data == {"path": str(path), "reason": reason}
    in_the_engine = fingerprint(path, _failure_in_the_engine(path, tmp_path), _versions())
    assert _fingerprint_of(raised.value) == {"fingerprint": in_the_engine}


def _failure_in_the_engine(path: Path, tmp_path: Path) -> str:
    """What the workbook's conversion says of ``path`` when it runs in this process."""
    with pytest.raises(Exception) as raised:
        convert_excel(path, tmp_path / "in-the-engine.parquet", Source())
    return str(raised.value)


def test_a_header_row_past_a_sheet_s_end_comes_back_as_the_engine_error_it_was(
    tmp_path: Path,
) -> None:
    path = _small(tmp_path)

    with pytest.raises(EngineError) as raised:
        read_table(path, Source(header_row=50))

    reason = "its header row is set past its last row"
    assert raised.value.code == UNREADABLE_FILE
    assert raised.value.message == f"small.xlsx could not be read: {reason}"
    assert raised.value.data == {"path": str(path), "reason": reason, "refused": "header_row"}


def test_a_missing_sheet_is_read_as_the_first_sheet_and_said(tmp_path: Path) -> None:
    table = read_table(_small(tmp_path), Source(sheet="Nope"))

    assert table.described.missing_sheet == "Nope"
    assert table.described.sheet == "Sheet1"
    assert table.frame.collect().rows() == [("1", "Alice")]


_NAMED = """\
import captain_grid_engine  # the allocator setting first (ADR-0087)
import polars as pl
from captain_grid_engine.errors import INTERNAL, EngineError

def _named(*given, **named):
    raise EngineError(INTERNAL, "the sheet read named its failure", reason="planted", at=3)

pl.read_excel = _named
"""
"""A ``sitecustomize`` whose sheet read raises an [[engine error]] of its own."""


def test_an_engine_error_in_the_child_comes_back_with_its_code_and_data(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = _small(tmp_path)
    cache.discard()
    monkeypatch.delenv(EXACT_NUMBERS, raising=False)
    _plant(_NAMED, tmp_path, monkeypatch)

    with pytest.raises(EngineError) as raised:
        read_table(path)

    assert raised.value.code == INTERNAL
    assert raised.value.message == "the sheet read named its failure"
    assert raised.value.data == {"reason": "planted", "at": 3}


# Engine memory
#
# While the child converts a workbook, the engine memory is the engine's own and
# the child's (ADR-0098). The planted child holds a known block until the test
# makes a ``go`` file, so the test samples while the block is held.

HELD = 300_000_000
"""What the planted child holds while it reads, in bytes: written, so each page is resident."""

_HOLDING = f"""\
import os, pathlib, time
import captain_grid_engine  # the allocator setting first (ADR-0087)
import polars as pl

_read, _held = pl.read_excel, pathlib.Path(os.environ["CAPTAIN_GRID_TEST_HELD"])

def _holding(*given, **named):
    held = b"x" * {HELD}
    _held.write_text("held", encoding="utf-8")
    while not _held.with_name("go").exists():
        time.sleep(0.01)
    del held
    return _read(*given, **named)

pl.read_excel = _holding
"""
"""A ``sitecustomize`` whose sheet read holds ``HELD`` bytes until the test makes a ``go`` file."""


def _sampled(session: Session, lines: list[str]) -> int:
    """The bytes of one sample the session is asked for now."""
    session.handle(json.dumps({"jsonrpc": "2.0", "method": "sample"}))
    return json.loads(lines[-1])["params"]["bytes"]


@pytest.mark.skipif(
    engine_memory(os.getpid()) is None, reason="the engine memory is not read on this system"
)
def test_the_engine_memory_counts_a_workbook_s_child_while_it_reads(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = _small(tmp_path)
    cache.discard()
    monkeypatch.delenv(EXACT_NUMBERS, raising=False)
    _plant(_HOLDING, tmp_path, monkeypatch)
    held = tmp_path / "held"
    monkeypatch.setenv("CAPTAIN_GRID_TEST_HELD", str(held))
    lines: list[str] = []
    session = Session(lines.append)
    reading = threading.Thread(target=read_table, args=(path,), daemon=True)
    reading.start()
    try:
        deadline = time.monotonic() + STARTS_IN
        while not held.exists():
            assert time.monotonic() < deadline, "the child did not hold its block"
            time.sleep(0.05)
        while_it_reads = _sampled(session, lines)
        own = engine_memory(os.getpid())
    finally:
        (tmp_path / "go").write_text("", encoding="utf-8")
        reading.join(STOPS_IN)
    after = _sampled(session, lines)

    assert own is not None
    assert while_it_reads > own + HELD
    assert after < while_it_reads - HELD
