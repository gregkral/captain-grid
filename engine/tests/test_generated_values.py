"""Tables of hostile values, in every format, held to the invariants (``generated.py``).

Inside ``make check`` the property runs the ``check`` profile (``conftest.py``):
derandomised, a hundred examples, so the gate runs the same tables every time.
That costs about seventeen seconds (2026-09-28, dev machine): each example writes a
csv, a workbook, a parquet, an Arrow file and JSON lines and drives each through
both read paths, about a sixth of a second the five; it was nine with the first
three alone. ``make fuzz`` runs the same property with a
fresh seed and a large budget, and saves what it finds as specimens.
"""

import datetime as dt
import math
import os
import sys
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from tempfile import TemporaryDirectory

import generated
import polars as pl
import pytest
import specimen
from generated import save, tables
from hypothesis import find, given, note, settings
from hypothesis.control import current_build_context
from specimen import StillFailing, hold, unfilled

from captain_grid_engine import cache

SAVING = os.environ.get("CAPTAIN_GRID_FUZZ_SAVE") == "1"
"""Whether a falsifying table is saved as a specimen: ``make fuzz`` says so, the gate does not."""

FUZZING = os.environ.get("CAPTAIN_GRID_HYPOTHESIS") == "fuzz"
"""Whether to say how far a run has got: ``make fuzz`` takes minutes, the gate seconds."""

EVERY = 250
"""How many tables pass between two progress lines: about one every twenty seconds."""


class Progress:
    """Counts the tables a fuzz run tries and, every ``EVERY``, says so on stderr."""

    def __init__(self) -> None:
        self.tried = 0
        self.started = time.monotonic()

    def tick(self) -> None:
        self.tried += 1
        if self.tried % EVERY == 0:
            elapsed = time.monotonic() - self.started
            # The first lands after pytest's test name, which ends no line.
            fresh = "\n" if self.tried == EVERY else ""
            budget = settings().max_examples
            line = f"{fresh}  {self.tried}/{budget} tables tried, {elapsed:.0f}s"
            print(line, file=sys.stderr, flush=True)


PROGRESS = Progress()


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    cache.discard()
    yield
    cache.discard()


@given(tables())
def test_a_generated_table_holds_in_every_format_and_reads_the_same_in_each(
    table: pl.DataFrame,
) -> None:
    if FUZZING:
        PROGRESS.tick()
    with TemporaryDirectory() as directory:
        try:
            generated.hold_everywhere(table, Path(directory))
        except Exception as failure:
            # Only the shrunk example hypothesis replays at the end, once.
            if SAVING and current_build_context().is_final:
                saved = save(table, failure)
                note("saved as " + ", ".join(str(path) for path in saved))
            raise
        finally:
            cache.discard()


# Each class of hostile value the ticket names, as a test of whether a column of
# one dtype holds one: that the generator reaches every one of them.
HOSTILE: dict[str, tuple[type[pl.DataType], Callable[[pl.Expr], pl.Expr]]] = {
    "NaN": (pl.Float64, lambda cell: cell.is_nan()),
    "infinity": (pl.Float64, lambda cell: cell == math.inf),
    "negative infinity": (pl.Float64, lambda cell: cell == -math.inf),
    "negative zero": (pl.Float64, lambda cell: (cell == 0) & (1 / cell == -math.inf)),
    "an extreme magnitude": (pl.Float64, lambda cell: cell.abs().is_between(1e300, 2e308)),
    "a subnormal": (
        pl.Float64,
        lambda cell: cell.abs().is_between(0, 2.2250738585072014e-308, closed="none"),
    ),
    "leading zeros": (pl.String, lambda cell: cell.str.contains(r"^0\d")),
    "a capitalised boolean": (
        pl.String,
        lambda cell: cell.is_in(["TRUE", "True", "FALSE", "False"]),
    ),
    "a very long string": (pl.String, lambda cell: cell.str.len_chars() >= 8_000),
    "an emoji": (pl.String, lambda cell: cell.str.contains(r"\p{Extended_Pictographic}")),
    "a combining mark": (pl.String, lambda cell: cell.str.contains(r"\p{Mn}")),
    "right-to-left text": (pl.String, lambda cell: cell.str.contains(r"[\p{Hebrew}\p{Arabic}]")),
    "an embedded delimiter": (pl.String, lambda cell: cell.str.contains(r"[,;\t|]")),
    "an embedded quote": (pl.String, lambda cell: cell.str.contains('"', literal=True)),
    "an embedded newline": (pl.String, lambda cell: cell.str.contains(r"[\r\n]")),
    "a date before 1900": (pl.Date, lambda cell: cell < dt.date(1900, 1, 1)),
}


@pytest.mark.parametrize("hostile", sorted(HOSTILE))
def test_the_generator_reaches_every_class_of_hostile_value(hostile: str) -> None:
    dtype, holds = HOSTILE[hostile]

    def has_one(table: pl.DataFrame) -> bool:
        columns = [name for name, found in table.schema.items() if isinstance(found, dtype)]
        found = table.select(pl.any_horizontal(False, *(holds(pl.col(n)).any() for n in columns)))
        return bool(found.item())

    find(tables(), has_one, settings=settings(derandomize=True, database=None))


@pytest.mark.parametrize("known", sorted(generated.KNOWN))
def test_every_known_bug_is_a_ticket_still_open(known: str) -> None:
    ticket = specimen.REPOSITORY / generated.KNOWN[known].ticket
    assert ticket.is_file(), f"{known}: {ticket} is not a ticket"
    assert "**Status:** resolved" not in ticket.read_text(encoding="utf-8"), (
        f"{known}: its ticket is resolved, so its entry in generated.KNOWN goes"
    )


# What ``make fuzz`` does with a table that fails.


@pytest.fixture
def fuzzing_into(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A repository of its own for ``save`` to write into, and nothing known or ruled to mask."""
    issues = tmp_path / ".scratch" / "file-robustness" / "issues"
    issues.mkdir(parents=True)
    (issues / "15-the-last-ticket.md").write_text("# 15\n", encoding="utf-8")
    monkeypatch.setattr(specimen, "REPOSITORY", tmp_path)
    monkeypatch.setattr(generated, "ISSUES", issues)
    monkeypatch.setattr(generated, "FUZZED", tmp_path / "specimens" / "fuzzed")
    monkeypatch.setattr(generated, "KNOWN", {})
    monkeypatch.setattr(
        generated, "DISAGREE", dict.fromkeys(generated.FORMATS, lambda name, dtype: None)
    )
    return tmp_path


def failure_of(table: pl.DataFrame, directory: Path) -> AssertionError:
    with pytest.raises(AssertionError) as failed:
        generated.hold_everywhere(table, directory)
    return failed.value


def test_a_table_that_fails_in_one_format_is_saved_as_that_file_under_a_new_ticket(
    fuzzing_into: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A workbook has no empty string: written unmasked, it comes back a blank cell.
    monkeypatch.setitem(generated.HELD, "xlsx", lambda name, dtype: None)
    table = pl.DataFrame({"id": [1], "c1": [""]})

    sidecars = save(table, failure_of(table, tmp_path))

    assert [specimen.specimen_of(sidecar).suffix for sidecar in sidecars] == [".xlsx"]
    ticket = specimen.load(sidecars[0])["expected_failure"]["ticket"]
    assert ticket.startswith(".scratch/file-robustness/issues/16-fuzzed-")
    assert "needs-triage" in (fuzzing_into / ticket).read_text(encoding="utf-8")
    assert not unfilled(sidecars[0])
    with pytest.raises(StillFailing, match=ticket):
        hold(sidecars[0])


def test_a_ticket_is_written_where_no_issues_folder_is_yet(
    fuzzing_into: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A clone has no issues folder: it is local, and not committed.
    monkeypatch.setattr(generated, "ISSUES", tmp_path / "nowhere" / "issues")
    table = pl.DataFrame({"id": [1], "c1": [1e-10], "c2": [math.nan]})

    sidecars = save(table, failure_of(table, tmp_path))

    ticket = specimen.load(sidecars[0])["expected_failure"]["ticket"]
    assert ticket.startswith("nowhere/issues/01-fuzzed-")
    assert "needs-triage" in (fuzzing_into / ticket).read_text(encoding="utf-8")


def test_a_table_the_formats_disagree_on_is_saved_in_every_format_as_one_group(
    fuzzing_into: Path, tmp_path: Path
) -> None:
    table = pl.DataFrame({"id": [1], "c1": [1e-10], "c2": [math.nan]})

    sidecars = save(table, failure_of(table, tmp_path))

    assert sorted(specimen.specimen_of(sidecar).suffix for sidecar in sidecars) == [
        ".arrow",
        ".csv",
        ".jsonl",
        ".parquet",
        ".xlsx",
    ]
    for sidecar in sidecars:
        with pytest.raises(StillFailing, match="reads differently"):
            hold(sidecar)
