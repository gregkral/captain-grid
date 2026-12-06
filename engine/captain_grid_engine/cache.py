"""Where the [[normalised parquet]] each source file is read through lives.

Every file the engine reads is converted to an all-``String`` parquet once and
scanned from there afterwards (ADR-0020). That conversion is the only eager read
in the engine, so it wants doing exactly once per file: a comparison re-run under
a new profile, or a lens the front end changes its mind about, asks the same
questions of the same parquet rather than paying for the workbook again.

**A file is identified by where it is and what state it is in** — its resolved
path and inode, and the modification time, change time and size of that inode.
A source edited between two reads gets a new parquet rather than a stale one,
and one that has not changed is not converted twice. That is a cache key rather
than a content hash on purpose: hashing a 500,000-row workbook to find out
whether to read it costs what reading it costs. The timestamps come from the
filesystem and are only as fine as it keeps them, which is why there are two of
them and the size and the inode as well: an in-place save that lands inside one
coarse timestamp tick is exactly the edit a diff user makes, and the failure it
would cause — a difference reported that the user has already fixed — is silent.

**A file converted twice leaves two parquets, and the older one stays.** It is
still being scanned: a comparison already on screen holds tables that read from
it, and deleting the file underneath them turns a scroll into a crash. So the
cost of a user saving a source between two comparisons is one more parquet until
the directory goes, which is the cheaper of the two failures.

**The directory is the VS Code window's** (ADR-0044): the extension makes it,
names it to every engine it starts in ``CAPTAIN_GRID_CACHE``, and deletes it when the
window closes, so a viewer and a comparison of one file share its parquet. An
engine started with no directory named — a test, the CLI — makes one of its own
and deletes it on the way out, as every engine did before. Either way the
parquets are derived data and nothing above this module is allowed to care where
they sit — a caller asks for the parquet standing for a file and is handed a
path.

Writes land under a temp name and are moved into place, so a conversion that
fails halfway leaves no half-written parquet for the next run to trust. What a
conversion learned about its source is written beside its parquet the same way,
after it, so that a parquet another engine converted comes with everything the
conversion found. Two engines converting one file at once both do the work, and
the second move keeps one of two identical results: wasted work, not a wrong
answer, and not worth a lock.
"""

import atexit
import hashlib
import json
import os
import shutil
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any, cast

SHARED = "CAPTAIN_GRID_CACHE"
"""The environment variable the extension names its window's directory in."""

_PREFIX = "captain-grid-"

_SOURCE, _STATE = 16, 16
"""How many hex characters name the file, and the state of it. Both halves are
in the parquet's name so that replacing one file's parquet never touches
another's, and two files with the same name in different directories never
collide."""

_directory: Path | None = None
_own = False
"""Whether ``_directory`` is one this process made, and so one it removes."""
_registered = False

_kept: dict[tuple[Path, str], object] = {}
"""What has been worked out about each parquet, by the parquet and the fact's name."""

_LEARNED = ".json"
"""The suffix of the file beside a parquet holding what its conversion learned."""


class Unavailable(Exception):
    """The cache itself could not do its job — no temp directory, no room, no move.

    Distinct from anything ``convert`` raises, which is a fact about the user's
    file. This is a fact about the machine, and the reader turns the two into
    different [[engine error]]s because they send the user to different places.
    """


def directory() -> Path:
    """The directory this process keeps its normalised parquets in.

    The one named in ``CAPTAIN_GRID_CACHE`` where there is one, made if it is not
    there yet and never removed by this process: it is the window's, and the
    window's other engines read from it. Otherwise a temp directory of this
    process's own, made on first use rather than at import, so a process that
    never reads a file never leaves a directory behind, and removed at exit —
    once, however many times a caller has discarded and remade it.
    """
    global _directory, _own, _registered
    if _directory is None:
        shared = os.environ.get(SHARED)
        try:
            if shared:
                Path(shared).mkdir(parents=True, exist_ok=True)
                _directory, _own = Path(shared), False
            else:
                _directory, _own = Path(tempfile.mkdtemp(prefix=_PREFIX)), True
        except OSError as failure:
            raise Unavailable(f"no temporary directory to work in: {failure}") from failure
        if not _registered:
            atexit.register(discard)
            _registered = True
    return _directory


def discard() -> None:
    """Forget every normalised parquet, and delete them where the directory is this process's.

    Registered to run at exit, and called directly by tests that want the next
    read to convert again. Missing files are not a failure: the directory is
    derived data and something else having cleared it is fine. A directory the
    extension named is left where it is, for the window's other engines.
    """
    global _directory
    _kept.clear()
    if _directory is not None and _own:
        shutil.rmtree(_directory, ignore_errors=True)
    _directory = None


def normalised(
    source: Path, convert: Callable[[Path, Path], object], variant: str = ""
) -> tuple[Path, Any]:
    """The parquet standing for ``source``, converting it with ``convert`` if need be.

    ``variant`` is how the file is read, where one file can be read more than
    one way — a workbook's second sheet, a csv under another delimiter — and is
    part of the parquet's name, so each reading of a file is its own parquet and
    none of them is ever handed back for another.

    ``convert`` is handed the source and the destination to write, and is only
    called when there is no parquet for this state of the file. Whatever it
    raises comes back to the caller untouched — deciding what a polars failure
    means is the reader's job, not the cache's — and everything that goes wrong
    with the cache's own machinery is an ``Unavailable``.

    What ``convert`` says about the file, in anything ``json`` can write, comes
    back with the parquet and is written beside it: the conversion is the only
    thing that reads the source, so what it learned there — the header text a
    frame cannot hold, the sheets, the delimiter and encoding detected — is not
    available to anyone who arrives after it, including another engine in the
    same window. It is moved into place after the parquet, so its being there
    is what says the parquet is whole.
    """
    identity = _identity(source)
    destination = directory() / f"{identity}-{_state(source, variant)}.parquet"
    learned_at = destination.with_suffix(_LEARNED)
    if learned_at.exists():
        return destination, _learned(learned_at)
    # A distinct temp name per attempt, so two conversions of the same file
    # cannot write over each other's half-finished parquet.
    attempt = f".{os.getpid()}.{os.urandom(4).hex()}.pending"
    pending = destination.with_suffix(attempt)
    pending_learned = destination.with_suffix(f"{attempt}{_LEARNED}")
    try:
        learned = convert(source, pending)
        _write(pending_learned, json.dumps(learned))
        try:
            _replace(pending, destination)
            _replace(pending_learned, learned_at)
        except Unavailable:
            # Windows will not replace a file another engine has open, and that
            # engine converted this same state of this same file: its result is
            # this one, already in place.
            if not learned_at.exists():
                raise
            return destination, _learned(learned_at)
    finally:
        pending.unlink(missing_ok=True)
        pending_learned.unlink(missing_ok=True)
    return destination, learned


def kept[Fact](parquet: Path, fact: str, work_out: Callable[[], Fact]) -> Fact:
    """``fact`` about ``parquet``, worked out the first time it is asked for and kept.

    A fact about a [[normalised parquet]] is a fact about one state of one file,
    because a parquet's name is that state (``normalised``): a file that changes
    gets a new parquet and so asks again, and one that does not is never asked
    twice however many comparisons read it. Kept in memory rather than on disk
    beside it, because it is worked out from the parquet and so any engine can
    work it out again, and forgotten by ``discard``.
    """
    held = (parquet, fact)
    if held not in _kept:
        _kept[held] = work_out()
    return cast(Fact, _kept[held])


def _learned(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as failure:
        raise Unavailable(f"could not read what a conversion learned: {failure}") from failure


def _write(path: Path, text: str) -> None:
    try:
        path.write_text(text, encoding="utf-8")
    except OSError as failure:
        raise Unavailable(f"could not keep what a conversion learned: {failure}") from failure


def _replace(pending: Path, destination: Path) -> None:
    try:
        os.replace(pending, destination)
    except OSError as failure:
        raise Unavailable(f"could not put a converted file in place: {failure}") from failure


def _identity(source: Path) -> str:
    """Which file this is: where it lives, and the inode living there."""
    stat = source.stat()
    return _digest(f"{source.resolve()}\0{stat.st_dev}\0{stat.st_ino}", _SOURCE)


def _state(source: Path, variant: str) -> str:
    """What state that file is in, as finely as the filesystem will say, and how it is read."""
    stat = source.stat()
    return _digest(f"{stat.st_mtime_ns}\0{stat.st_ctime_ns}\0{stat.st_size}\0{variant}", _STATE)


def _digest(identity: str, length: int) -> str:
    return hashlib.blake2b(identity.encode("utf-8"), digest_size=length // 2).hexdigest()
