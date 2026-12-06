"""The [[specimen]] corpus: committed files, each beside the reading approved for it.

A specimen is a file in ``specimens/`` beside a JSON sidecar of the same name
with ``.json`` after it. The sidecar holds:

- ``origin``: who produced the file and at what version, how it was made or
  where it was taken from, its license, and why it is in the corpus. A person
  writes this, once, and a test holds that nothing in it is left to fill in.
- ``reading``: what ``examine`` made of the file, on each path (``reading``
  below). Written only by ``approve`` — ``make specimen-approve`` — so that a
  reading that changes is a diff in git for somebody to look at, and until it
  is approved the suite says what changed.
- ``agrees_with``, optionally: a name the specimens holding the same table in
  other formats share, whose text readings must agree (``assert_same_reading``).
  Each member holds the whole group to it, so a disagreement fails every one.
- ``agrees_apart_from``, optionally, beside ``agrees_with``: the divergences of
  rows in ``examine.DIVERGENCES`` the group is known to differ by, which no
  group is held apart from unless it says so.
- ``written``, optionally: which cells of the table the file was written from
  are missing, where a test wrote it (``written``, below), so that a cell the
  producer wrote and a path lost is a failure here too.
- ``expects``, optionally: the reading the file's source says it has, its
  headers and rows as text, and ``said_by``, who says so (``_held_to_expected``).
  A silent wrong answer holds every invariant; this is what sees it. Where the
  file is known not to read that way, ``apart_from`` says how, in a sentence.
- ``expected_failure``, optionally: the ticket that tracks why this file does not
  yet hold, and in a sentence what is wrong. A known limitation names
  ``README.md``, whose Known limitations list records it. It passes while it fails and fails
  once it holds, naming the ticket either way, so a fixed bug does not leave a
  stale mark behind.

Run as a script, it is what the Makefile's ``specimen`` and
``specimen-approve`` targets call: ``add FILE`` copies a file in, writes the
origin to be filled in and approves its first reading; ``approve [NAME ...]``
rewrites the readings.
"""

import argparse
import difflib
import hashlib
import json
import shutil
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import polars as pl
from examine import (
    Compared,
    Examined,
    Viewed,
    assert_invariants,
    assert_same_reading,
    examine,
    missing,
)

from captain_grid_engine.errors import EngineError

SPECIMENS = Path(__file__).parent / "specimens"
"""Where the committed specimens live."""

REPOSITORY = Path(__file__).parents[2]
"""What a ticket an expected failure names is a path in."""

HELD_ROWS = 100
"""The most rows a sidecar holds as text; past it, the count and a hash stand in for them."""

ORIGIN = {
    "producer": "TODO: the application or library that wrote the file",
    "version": "TODO: its version",
    "made": "TODO: how it was made, or where it was taken from (repository, path, commit)",
    "license": "TODO: the license it is used under",
    "why": "TODO: what this file has that no other specimen does",
}
"""The origin a new specimen starts with, every field a question to answer."""

UNFILLED = "TODO"
"""What an origin field still waiting to be written starts with."""


class StillFailing(Exception):
    """A specimen marked expected-to-fail that still fails: the ticket, and how it fails."""


def sidecar_of(path: Path) -> Path:
    return path.with_name(path.name + ".json")


def specimen_of(sidecar: Path) -> Path:
    return sidecar.with_name(sidecar.name.removesuffix(".json"))


def sidecars(directory: Path = SPECIMENS) -> list[Path]:
    """Every specimen's sidecar under ``directory``, in a stable order."""
    return sorted(directory.rglob("*.json"))


def load(sidecar: Path) -> dict[str, Any]:
    return json.loads(sidecar.read_text(encoding="utf-8"))


# The reading.


def reading(examined: Examined) -> dict[str, Any]:
    """What a sidecar approves of a file: each path's reading, or the error it failed by."""
    return {
        "comparison": _failed(examined.compared) or _text_reading(_as(examined.compared, Compared)),
        "viewer": _failed(examined.viewed) or _viewer_reading(_as(examined.viewed, Viewed)),
    }


def _as[T](outcome: object, kind: type[T]) -> T:
    assert isinstance(outcome, kind)
    return outcome


def _failed(outcome: object) -> dict[str, Any] | None:
    if not isinstance(outcome, EngineError):
        return None
    return {"error": {"code": outcome.code, "message": outcome.message}}


def _text_reading(compared: Compared) -> dict[str, Any]:
    described = compared.table.described
    return {
        "headers": compared.text.columns,
        "header_row": list(compared.table.columns),
        "rows": _rows_or_digest(compared.text),
        "sheets": list(described.sheets),
        "sheet": described.sheet,
        "encoding": described.encoding,
        "delimiter": described.delimiter,
        # Only where there is one, so a reading of a file with none is as it was.
        **_marked(compared.table.unreadable),
    }


def _viewer_reading(viewed: Viewed) -> dict[str, Any]:
    return {
        "schema": [[name, str(dtype)] for name, dtype in viewed.typed.schema.items()],
        "missing": _masks(viewed.typed),
        **_marked({at: column.unreadable for at, column in enumerate(viewed.columns)}),
    }


def _marked(unreadable: Mapping[int, str | None]) -> dict[str, Any]:
    """The columns a path marked unreadable (ADR-0042) and why, by position, where it marked any."""
    marked = {str(at): reason for at, reason in unreadable.items() if reason is not None}
    return {"unreadable": marked} if marked else {}


def _masks(frame: pl.DataFrame) -> list[Any] | dict[str, Any]:
    """Each row of ``frame`` as a line of ``v`` for a value and ``-`` for a missing cell."""
    if frame.width == 0:
        # No columns to join, and a frame of none holds no rows.
        return []
    return _rows_or_digest(
        missing(frame).select(
            pl.concat_str(
                pl.when(pl.all()).then(pl.lit("-")).otherwise(pl.lit("v")), separator=""
            ).alias("mask")
        )
    )


def written(frame: pl.DataFrame) -> dict[str, Any]:
    """What a sidecar's ``written`` says of the table a file was written from."""
    return {"width": frame.width, "missing": _masks(frame)}


def _written_table(given: dict[str, Any]) -> pl.DataFrame | None:
    """A table with the shape and the missing cells of the one a sidecar says was written.

    Past ``HELD_ROWS`` only a hash of the mask is kept, which cannot be turned
    back into a table; such a specimen is held to the rest of the invariants.
    """
    said = given.get("written")
    if said is None or not isinstance(said["missing"], list):
        return None
    rows = pl.DataFrame({"mask": said["missing"]}, schema={"mask": pl.String})
    return rows.select(
        pl.when(pl.col("mask").str.slice(at, 1) == "v").then(True).alias(str(at))
        for at in range(said["width"])
    )


def _rows_or_digest(frame: pl.DataFrame) -> list[Any] | dict[str, Any]:
    """``frame``'s rows, or, past ``HELD_ROWS``, their count and a hash of them.

    Past it no row is read into Python: the hash is of the JSON polars writes,
    so a polars that writes it differently is a reading to approve again.
    """
    if frame.height > HELD_ROWS:
        digest = hashlib.sha256(frame.write_json().encode()).hexdigest()
        return {"count": frame.height, "sha256": digest}
    if frame.width == 1:
        return frame.to_series().to_list()
    return [list(row) for row in frame.rows()]


# Holding a specimen to its sidecar.


def hold(sidecar: Path) -> None:
    """Hold one specimen to the invariants and to its approved reading.

    Raises ``AssertionError`` saying what failed, ``StillFailing`` for a
    specimen marked expected-to-fail that fails as expected, and
    ``AssertionError`` naming its ticket for one marked expected-to-fail that
    now holds.
    """
    given = load(sidecar)
    expected = given.get("expected_failure")
    if expected is None:
        _held_to(sidecar, given)
        return
    ticket = expected["ticket"]
    assert (REPOSITORY / ticket).is_file(), (
        f"{sidecar.name} is expected to fail under {ticket}, which is not a ticket"
    )
    try:
        _held_to(sidecar, given)
    except Exception as failure:
        raise StillFailing(f"{ticket}: {expected['why']} ({failure})") from failure
    raise AssertionError(
        f"{specimen_of(sidecar).name} now holds, but is marked as failing under {ticket}: "
        "close the ticket, drop expected_failure from the sidecar and approve its reading"
    )


def _held_to(sidecar: Path, given: dict[str, Any]) -> None:
    examined = examine(specimen_of(sidecar))
    assert_invariants(examined, _written_table(given))
    group = given.get("agrees_with")
    if group is not None:
        company = group_of(sidecar, group)
        assert len(company) > 1, f"{sidecar.name} agrees with {group}, which has no other file"
        assert_same_reading(
            [examine(path) for path in company], rows=given.get("agrees_apart_from", ())
        )
    expected = given.get("expects")
    if expected is not None:
        _held_to_expected(examined, expected)
    approved = given.get("reading")
    if approved is None and "expected_failure" in given:
        # Approved while it could not be read at all: there is no reading to hold it to,
        # and holding to the invariants is how it is seen to start working.
        return
    found = json.loads(json.dumps(reading(examined)))
    if found != approved:
        change = difflib.unified_diff(
            dumps(approved).splitlines(),
            dumps(found).splitlines(),
            "approved",
            "read now",
            lineterm="",
        )
        raise AssertionError(
            f"{specimen_of(sidecar).name} reads differently from its approved reading; "
            "`make specimen-approve` approves the new one.\n" + "\n".join(change)
        )


def _held_to_expected(examined: Examined, expected: dict[str, Any]) -> None:
    """The text reading is the one ``expected`` says, or, where it states ``apart_from``, not.

    Honest in both directions, as ``expected_failure`` is: a stated difference
    that is no longer there fails, so it is not left behind.
    """
    found = reading(examined)["comparison"]
    # Through JSON, as the sidecar was: a tuple read now compares equal to a list read there.
    found = json.loads(json.dumps({"headers": found.get("headers"), "rows": found.get("rows")}))
    said = {"headers": expected["headers"], "rows": expected["rows"]}
    who = expected["said_by"]
    if "apart_from" in expected:
        assert found != said, (
            f"{examined.path.name} reads as {who} expects, apart from nothing: "
            "drop apart_from from its sidecar's expects"
        )
        return
    change = difflib.unified_diff(
        dumps(said).splitlines(), dumps(found).splitlines(), "expected", "read", lineterm=""
    )
    assert found == said, f"{examined.path.name} reads other than as {who} expects.\n" + "\n".join(
        change
    )


def group_of(sidecar: Path, group: str) -> list[Path]:
    """The specimens beside ``sidecar`` that say they agree with ``group``, itself included."""
    return [
        specimen_of(other)
        for other in sorted(sidecar.parent.glob("*.json"))
        if load(other).get("agrees_with") == group
    ]


def unfilled(sidecar: Path) -> list[str]:
    """The origin fields of a sidecar still waiting to be written."""
    origin = load(sidecar).get("origin") or {}
    return [
        field
        for field in ORIGIN
        if not isinstance(origin.get(field), str)
        or not origin[field].strip()
        or origin[field].startswith(UNFILLED)
    ]


# Writing sidecars.


def dumps(value: Any) -> str:
    """JSON a person reads in a diff: nested objects indented, a list of plain values on one line.

    So a row of a reading is one line, and a changed cell changes one line.
    """
    return _dumps(value, "") + "\n"


def _dumps(value: Any, indent: str) -> str:
    inner = indent + "  "
    if isinstance(value, dict) and value:
        items = (f"{inner}{json.dumps(key)}: {_dumps(item, inner)}" for key, item in value.items())
        return "{\n" + ",\n".join(items) + f"\n{indent}}}"
    if isinstance(value, list) and any(isinstance(item, dict | list) for item in value):
        items = (inner + _dumps(item, inner) for item in value)
        return "[\n" + ",\n".join(items) + f"\n{indent}]"
    return json.dumps(value, ensure_ascii=False)


def approve(sidecar: Path) -> None:
    """Rewrite a sidecar's reading as the file reads now, leaving the rest of it as it was.

    A specimen that does not read at all — an exception, not an engine error —
    has no reading to approve: one marked expected-to-fail is left with none,
    and any other is an error, since it would fail every test anyway.
    """
    given = load(sidecar)
    try:
        found = reading(examine(specimen_of(sidecar)))
    except Exception:
        if "expected_failure" not in given:
            raise
        found = None
    sidecar.write_text(dumps({**given, "reading": found}), encoding="utf-8")


def add(file: Path, directory: Path = SPECIMENS) -> Path:
    """Copy ``file`` into the corpus, write its origin to be filled in, and approve its reading."""
    directory.mkdir(parents=True, exist_ok=True)
    copied = directory / file.name
    if copied.exists():
        raise FileExistsError(f"{copied} is already a specimen")
    shutil.copyfile(file, copied)
    sidecar = sidecar_of(copied)
    sidecar.write_text(dumps({"origin": ORIGIN}), encoding="utf-8")
    approve(sidecar)
    return sidecar


def main(arguments: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("add", help="copy a file into the corpus").add_argument("file", type=Path)
    commands.add_parser("approve", help="rewrite the readings").add_argument(
        "names", nargs="*", help="specimen file names; every specimen if none"
    )
    given = parser.parse_args(arguments)
    if given.command == "add":
        sidecar = add(given.file)
        print(f"{sidecar.relative_to(REPOSITORY)} written: fill in its origin")
        return 0
    chosen = [
        sidecar
        for sidecar in sidecars()
        if not given.names or specimen_of(sidecar).name in given.names
    ]
    for sidecar in chosen:
        approve(sidecar)
        print(f"approved {specimen_of(sidecar).relative_to(SPECIMENS)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
