"""Run Beyond Compare's table report for the rival benchmark, and name the process that works.

    python scripts/bcompare_run.py BCOMP PIDS SCRIPT LEFT RIGHT REPORT LOG

Runs ``BCOMP -silent @SCRIPT LEFT RIGHT REPORT LOG`` and ends with its exit code. On macOS,
``bcomp`` starts the work in a ``BCompare`` process that is not its child, so the runner
cannot find that process in the command's tree. This command lists the ``BCompare``
processes that start while ``bcomp`` runs, and writes each pid on a line of PIDS (`Job.pids`).
On a stop (SIGTERM) it ends those processes too. It fails when ``bcomp`` ends with no REPORT:
a run with no result is not a ``done``.
"""

import argparse
import contextlib
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

PROCESS = "BCompare"
"""The name of the process that does the work."""

POLL_SECONDS = 0.05
"""How often to look for new work processes. A pid that starts and ends between two looks is
missed: the work of a table compare takes seconds, not milliseconds."""


def processes(name: str) -> set[int]:
    """The pids of the processes called ``name``."""
    listed = subprocess.run(
        ["ps", "-A", "-o", "pid=,comm="],  # noqa: S607 - the same `ps` on macOS and Linux
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    found = set()
    for line in listed.splitlines():
        pid, _, command = line.strip().partition(" ")
        if os.path.basename(command.strip()) == name:
            found.add(int(pid))
    return found


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    for name in ("bcomp", "pids", "script", "left", "right", "report", "log"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--process", default=PROCESS, help="the name of the work process")
    args = parser.parse_args(argv)

    before = processes(args.process)
    work: set[int] = set()

    process = subprocess.Popen(  # noqa: S603 - the contender's own command
        [args.bcomp, "-silent", f"@{args.script}", args.left, args.right, args.report, args.log]
    )

    def stop(signum: int, frame: object) -> None:
        for pid in work:
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.kill(pid, signal.SIGKILL)
        process.kill()
        raise SystemExit(128 + signum)

    signal.signal(signal.SIGTERM, stop)
    while process.poll() is None:
        for pid in sorted(processes(args.process) - before - work):
            work.add(pid)
            with args.pids.open("a") as pids:
                pids.write(f"{pid}\n")
        time.sleep(POLL_SECONDS)
    if process.returncode == 0 and not args.report.exists():
        print(f"bcomp wrote no report: {args.report}", file=sys.stderr)
        return 1
    return process.returncode


if __name__ == "__main__":
    sys.exit(main())
