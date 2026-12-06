"""The [[engine memory]] of a process, by pid, against what the OS itself shows for it.

The OS's own tool is the source of truth (ADR-0098): ``top``'s MEM on macOS,
which is Activity Monitor's footprint, and ``ps``'s RSS on Linux. A child that
holds a known block and then sleeps keeps the number still while both are read.
shortcut: the Windows branch has no such check, until CI runs the engine's tests on Windows.
"""

import os
import subprocess
import sys

import pytest

from captain_grid_engine.memory import counted, engine_memory, engine_peak, with_children

HELD = 300_000_000
"""What the child holds, in bytes: written, so every page of it is resident."""


KNOWN = sys.platform in ("darwin", "linux", "win32")
"""Whether the engine memory is read on this system."""


def _shown(pid: int) -> int:
    """What the OS's own tool shows for ``pid``, in bytes."""
    if sys.platform == "darwin":
        told = subprocess.run(
            ["/usr/bin/top", "-l", "1", "-pid", str(pid), "-stats", "mem"],
            capture_output=True,
            text=True,
            check=True,
        )
        shown = told.stdout.split()[-1].rstrip("+-")
        units = {"B": 1, "K": 2**10, "M": 2**20, "G": 2**30}
        return round(float(shown[:-1]) * units[shown[-1]])
    told = subprocess.run(
        ["/bin/ps", "-o", "rss=", "-p", str(pid)], capture_output=True, text=True, check=True
    )
    return int(told.stdout) * 1024


@pytest.mark.skipif(
    sys.platform not in ("darwin", "linux"), reason="no OS tool is asked on this system"
)
def test_the_memory_of_a_process_is_what_the_os_shows_for_it() -> None:
    child = subprocess.Popen(
        [
            sys.executable,
            "-c",
            f"import sys, time; held = b'x' * {HELD}; print(flush=True); time.sleep(60)",
        ],
        stdout=subprocess.PIPE,
    )
    try:
        assert child.stdout is not None
        child.stdout.readline()
        measured = engine_memory(child.pid)
        shown = _shown(child.pid)
    finally:
        child.kill()
        child.wait()
    assert measured is not None
    assert measured > HELD
    assert abs(measured - shown) < 0.05 * shown, (measured, shown)


def test_a_process_that_is_gone_has_no_memory() -> None:
    child = subprocess.Popen([sys.executable, "-c", "pass"])
    child.wait()
    assert engine_memory(child.pid) is None


def test_this_process_has_memory_where_the_system_is_known() -> None:
    measured = engine_memory(os.getpid())
    if sys.platform in ("darwin", "linux", "win32"):
        assert measured is not None and measured > 0
    else:
        assert measured is None


@pytest.mark.skipif(not KNOWN, reason="the OS keeps no peak here")
def test_the_peak_of_a_process_keeps_what_it_gave_back() -> None:
    """A child that held a block of its own and gave it back to the OS: its memory now is
    below the block, and its peak is above it.

    A mapping on macOS and Linux, written 1 MB at a time: a freed bytes object of that
    size stays in the macOS footprint. A bytearray on Windows, whose large blocks are
    given back when freed: a mapping there is charged to the system, not to the
    process's private bytes."""
    hold = (
        f"held = bytearray(b'x') * {HELD}\ndel held\n"
        if sys.platform == "win32"
        else f"import mmap\nheld = mmap.mmap(-1, {HELD}); chunk = b'x' * 2**20\n"
        f"for _ in range({HELD} // 2**20): held.write(chunk)\n"
        "held.close()\n"
    )
    child = subprocess.Popen(
        [sys.executable, "-c", f"import time\n{hold}print(flush=True); time.sleep(60)"],
        stdout=subprocess.PIPE,
    )
    try:
        assert child.stdout is not None
        child.stdout.readline()
        now = engine_memory(child.pid)
        peak = engine_peak(child.pid)
    finally:
        child.kill()
        child.wait()
    assert now is not None and peak is not None
    assert now < HELD < peak


def test_a_process_that_is_gone_has_no_peak() -> None:
    child = subprocess.Popen([sys.executable, "-c", "pass"])
    child.wait()
    assert engine_peak(child.pid) is None


@pytest.mark.skipif(not KNOWN, reason="the engine memory is not read on this system")
def test_a_counted_child_is_added_until_its_block_ends_even_by_a_failure() -> None:
    child = subprocess.Popen(
        [
            sys.executable,
            "-c",
            f"import time; held = b'x' * {HELD}; print(flush=True); time.sleep(60)",
        ],
        stdout=subprocess.PIPE,
    )
    try:
        assert child.stdout is not None
        child.stdout.readline()
        with pytest.raises(RuntimeError), counted(child.pid):
            during = with_children()
            own = engine_memory(os.getpid())
            raise RuntimeError("the read failed")
        after = with_children()
    finally:
        child.kill()
        child.wait()
    assert during is not None and own is not None and after is not None
    assert during > own + HELD
    assert after < own + HELD / 2


@pytest.mark.skipif(not KNOWN, reason="the engine memory is not read on this system")
def test_a_counted_child_that_is_gone_is_counted_as_nothing() -> None:
    child = subprocess.Popen([sys.executable, "-c", "pass"])
    child.wait()
    with counted(child.pid):
        measured = with_children()
        own = engine_memory(os.getpid())
    assert measured is not None and own is not None
    assert abs(measured - own) < 0.05 * own
