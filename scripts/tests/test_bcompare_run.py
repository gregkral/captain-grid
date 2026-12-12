"""`bcompare_run.py`, the command that the Beyond Compare contender gives the runner.

On macOS `bcomp` starts the work in a BCompare process that is not its child, so the
runner cannot find it in the command's tree. The command finds it and names it in the pids
file. These tests use a fake `bcomp` that starts a fake `BCompare` the same way: a copy of
`sleep` with that name, in a session of its own.
"""

import os
import signal
import subprocess
import sys
import textwrap
import time
from pathlib import Path

import pytest

import bcompare_run

HOLD = 60
"""How long a fake BCompare lives, if nothing ends it: more than any test waits."""


@pytest.fixture
def fake(tmp_path: Path) -> dict[str, Path]:
    """A fake `bcomp` and the files it is given, as `bcompare_run.py` gives them."""
    (tmp_path / "bin").mkdir()
    process = tmp_path / "bin" / "FakeBCompare"
    process.symlink_to("/bin/sleep")
    bcomp = tmp_path / "bin" / "bcomp"
    bcomp.write_text(
        textwrap.dedent(f"""\
        #!{sys.executable}
        import os, subprocess, sys, time
        _, silent, script, left, right, report, log = sys.argv
        assert silent == "-silent" and script.startswith("@"), sys.argv
        worker = subprocess.Popen(["{process}", "{HOLD}"], start_new_session=True)
        time.sleep(1)
        if "FAKE_NO_REPORT" not in os.environ:
            open(report, "w").write("1 row differs")
        worker.terminate()
        """)
    )
    bcomp.chmod(0o755)
    return {
        "bcomp": bcomp,
        "pids": tmp_path / "pids",
        "script": tmp_path / "script.txt",
        "left": tmp_path / "a.csv",
        "right": tmp_path / "b.csv",
        "report": tmp_path / "report.txt",
        "log": tmp_path / "log.txt",
    }


def start(files: dict[str, Path], **env: str) -> subprocess.Popen:
    argv = [
        sys.executable,
        bcompare_run.__file__,
        *map(str, files.values()),
        "--process=FakeBCompare",
    ]
    return subprocess.Popen(argv, env={**os.environ, **env})


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def test_the_work_process_that_is_not_a_child_is_named_in_the_pids_file(
    fake: dict[str, Path],
) -> None:
    helper = start(fake)
    assert helper.wait(timeout=20) == 0
    (pid,) = fake["pids"].read_text().split()
    assert pid.isdigit()
    assert fake["report"].read_text() == "1 row differs"


def test_a_stop_ends_the_work_process_too(fake: dict[str, Path]) -> None:
    helper = start(fake)
    deadline = time.monotonic() + 10
    while not fake["pids"].exists() and time.monotonic() < deadline:
        time.sleep(0.05)
    pid = int(fake["pids"].read_text().split()[0])
    helper.send_signal(signal.SIGTERM)
    helper.wait(timeout=20)
    deadline = time.monotonic() + 5
    while alive(pid) and time.monotonic() < deadline:
        time.sleep(0.05)
    assert not alive(pid)
    assert helper.returncode != 0


def test_no_report_is_a_failure(fake: dict[str, Path]) -> None:
    helper = start(fake, FAKE_NO_REPORT="1")
    assert helper.wait(timeout=20) == 1
