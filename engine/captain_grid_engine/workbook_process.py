"""A workbook is converted to its [[normalised parquet]] in a process of its own (ADR-0088).

calamine holds every cell of a sheet before it gives one row back, and
fastexcel does not give the memory it freed back to macOS. When a process
exits, the system gets back all of its memory. So the engine starts a child
with its own Python, the child does all of the workbook's conversion and writes
the parquet, and then the child exits.

The child is started with ``-m``, so the engine package loads before polars and
the allocator setting holds in the child too (ADR-0087). The environment is the
engine's, ``reader.EXACT_NUMBERS`` included, so both reads of the exact-numbers
setting run in the child.

The child writes one JSON result in a file beside the destination: what the
conversion learned, or the failure it raised. The parent raises that failure
again, as the read in the engine raised it, so ``reader._converted`` makes the
same [[engine error]] of it (ADR-0018). An engine error comes back with its
code and data; another failure comes back as its text. The child's stderr is the
engine's, so the extension's log shows what the child says. A child that ends
with no result fails the read as an unexpected exception does, and the engine
writes its exit code on its stderr, so the log shows it even when the child
said nothing.

The child's stdin is a pipe that the parent never writes to. A thread of the
child reads it, and the read ends only when the pipe closes: when the parent
closes it after the child's result, or when the parent stops in any way, a kill
included. Then the thread ends the child at once, in the middle of calamine's
read if it must. calamine's read releases the GIL, so the thread runs during it
(ADR-0088). A read interrupted in the parent kills the child.

While the child lives, the engine memory counts it (ADR-0098): the parent gives its
pid to ``memory.counted`` from the start until the child is waited for, whether it
exited, was killed or failed.
"""

import json
import os
import subprocess
import sys
import threading
from dataclasses import asdict
from pathlib import Path
from typing import TYPE_CHECKING, Any

from captain_grid_engine.errors import EngineError
from captain_grid_engine.memory import counted
from captain_grid_engine.profile import Source

if TYPE_CHECKING:
    from captain_grid_engine.reader import Conversion

_STOPPED = 4
"""The exit code of a child that stopped because its stdin closed before its result."""

_LEARNED, _PAST_THE_END, _NAMED, _FAILED = "learned", "past_the_end", "named", "failed"
"""The keys of the child's result: one of them, and only one, is in it."""


class ChildFailure(Exception):
    """A failure the child raised, or a child that ended with no result, said in its words."""


def convert(source: Path, destination: Path, given: Source) -> Conversion:
    """``reader.convert_excel``, run in a child process that exits when the parquet is written."""
    from captain_grid_engine.reader import Conversion, PastTheEnd

    result_at = _result(destination)
    # The engine's own Python and module, with the paths as arguments and no shell.
    child = subprocess.Popen(  # noqa: S603
        [
            sys.executable,
            "-m",
            __name__,
            str(source),
            str(destination),
            json.dumps(asdict(given)),
        ],
        stdin=subprocess.PIPE,
    )
    try:
        # Taken back as soon as the child is waited for, before its pid can go to another process.
        with counted(child.pid):
            try:
                ended = child.wait()
            finally:
                if child.poll() is None:
                    # The wait was interrupted in the parent: the child must not read on alone.
                    child.kill()
                    child.wait()
        result = _read(result_at)
    finally:
        if child.stdin is not None:
            child.stdin.close()
        result_at.unlink(missing_ok=True)
    if result is None:
        said = f"the workbook's conversion ended with no result (exit code {ended})"
        print(f"captain-grid-engine: {said}", file=sys.stderr, flush=True)
        raise ChildFailure(said)
    if _LEARNED in result:
        return Conversion.read(result[_LEARNED])
    if _PAST_THE_END in result:
        raise PastTheEnd()
    if _NAMED in result:
        named = result[_NAMED]
        raise EngineError(named["code"], named["message"], **named["data"])
    raise ChildFailure(result[_FAILED])


def _result(destination: Path) -> Path:
    """Where the child writes its result: beside the parquet it writes."""
    return destination.with_name(f"{destination.name}.result.json")


def _read(path: Path) -> dict[str, Any] | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except OSError, ValueError:
        return None


def _stop_with_parent() -> None:
    """Wait until the stdin closes, then end this process at once.

    It reads the file descriptor, not ``sys.stdin``: a daemon thread that waits
    in ``sys.stdin``'s read holds that object's lock, and Python then aborts at
    its normal exit, after the result is written.
    """
    while os.read(sys.stdin.fileno(), 1):
        pass
    os._exit(_STOPPED)


def main(argv: list[str]) -> None:
    """The child: convert the workbook, write the result, and exit."""
    threading.Thread(target=_stop_with_parent, daemon=True).start()
    from captain_grid_engine.reader import PastTheEnd, convert_excel

    source, destination, given = Path(argv[0]), Path(argv[1]), Source(**json.loads(argv[2]))
    result: dict[str, object]
    try:
        result = {_LEARNED: convert_excel(source, destination, given).learned()}
    except PastTheEnd:
        result = {_PAST_THE_END: True}
    except EngineError as failure:
        named = {"code": failure.code, "message": failure.message, "data": failure.data}
        result = {_NAMED: named}
    except Exception as failure:
        result = {_FAILED: str(failure)}
    _result(destination).write_text(json.dumps(result), encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1:])
