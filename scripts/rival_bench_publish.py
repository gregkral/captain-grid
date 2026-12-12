"""Publish a [[rival benchmark]] run (ADR-0119): copy its results JSON to
``docs/benchmarks/<date>.json`` and write the two tables in ``docs/benchmarks.md`` from it.

    uv run python scripts/rival_bench_publish.py tmp/rival-bench/2026-12-12T12-09-58
    make rival-bench-publish RUN=tmp/rival-bench/2026-12-12T12-09-58

Each table sits between two markers, ``<!-- rival-bench:open -->`` and
``<!-- /rival-bench:open -->`` (and the same for ``compare``). Publish writes only what is
between a pair, so the prose around it stays. A table that the run has no record for is
left as it was. The page must already hold the markers.

This is a module of its own, so that the contenders of ``rival_bench.py`` can change
without a merge here.
"""

import argparse
import json
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path

from rival_bench import RESULTS, ROOT, SCHEMA

DOCS = ROOT / "docs"
PAGE = "benchmarks.md"
COPIES = "benchmarks"
"""The folder in ``docs/`` that holds each published JSON."""

LABELS = {
    "captain-grid-tab-open": "Captain Grid",
    "datawrangler-open": "Data Wrangler",
    "captain-grid-headless-compare": "Captain Grid, engine headless",
    "captain-grid-tab-compare": "Captain Grid, tab until the first differences",
    "beyondcompare-compare": "Beyond Compare, script",
}
"""The name of each contender in a table, in the order of its rows. A contender that is not
here shows its ``tool``."""

WARM = "-warm"
"""A contender whose name is another's with this ending is that one's warm open. It shows as
a row of its own, with the label "warm open"."""

DASH = "-"
FIRST = {"open": "first_rows", "compare": "first_differences"}
"""The measure that a table's first column shows. A compare record that is done and has no
such measure shows the runner's ``total``."""
SCROLLS = ("last_row_drag", "last_row_end")
"""The measures of the scroll columns: the drag of the scroll bar, and the key to the end
(Ctrl+End; End on macOS)."""
IDLE = "idle"
"""The mark of the memory 10 s after the first rows, in ``memory_gb``."""

HEADS = {
    "open": [
        "Format",
        "Rows",
        "Tool",
        "First rows",
        "Peak memory",
        "Memory 10 s after",
        "Drag to the last row",
        "Ctrl+End (End on macOS) to the last row",
    ],
    "compare": ["Rows", "Tool", "Time", "Peak memory"],
}
TITLES = {"open": "Open and scroll", "compare": "Compare two files"}


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("run", type=Path, help="a run folder, or its results.json")
    parser.add_argument("--docs", type=Path, default=DOCS, help="the folder of benchmarks.md")
    args = parser.parse_args(argv)
    print(f"published: {publish(args.run, args.docs)}")


def publish(run: Path, docs: Path = DOCS) -> Path:
    """Copy the run's JSON into ``docs`` and write its tables into the page. Return the copy."""
    source = run / RESULTS if run.is_dir() else run
    data = json.loads(source.read_text())
    if data.get("schema") != SCHEMA:
        raise SystemExit(f"{source}: schema {data.get('schema')}, publish reads {SCHEMA}")
    text = (docs / PAGE).read_text()
    for table in HEADS:
        records = [r for r in data["results"] if r["table"] == table]
        if records:
            text = _replace(text, table, _block(table, data, records), docs / PAGE)
    copy = docs / COPIES / f"{datetime.fromisoformat(data['run']['date']):%Y-%m-%d}.json"
    copy.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, copy)
    (docs / PAGE).write_text(text)
    return copy


def _replace(text: str, table: str, block: str, page: Path) -> str:
    pair = re.compile(
        rf"(<!-- rival-bench:{table} -->\n).*?(\n<!-- /rival-bench:{table} -->)", re.DOTALL
    )
    if not pair.search(text):
        raise SystemExit(
            f"{page}: no <!-- rival-bench:{table} --> ... <!-- /rival-bench:{table} --> markers"
        )
    return pair.sub(lambda found: found[1] + block + found[2], text, count=1)


def _block(table: str, data: dict, records: list[dict]) -> str:
    run = data["run"]
    machine, files = run["machine"], data["files"]
    where = (
        "on the host"
        if run["host"]
        else "without HOST=1, in the Docker VS Code (not for the README)"
    )
    versions = ", ".join(f"{tool} {version}" for tool, version in run["versions"].items())
    lines = [
        f"**{TITLES[table]}.** Run {where} on {datetime.fromisoformat(run['date']):%Y-%m-%d}, "
        f"{machine['model']}, {machine['chip']}, {machine['ram_gb']:g} GB RAM, {machine['os']}.",
        "",
        f"Versions: {versions}. Files: seed {files['seed']}, {files['columns']} columns, "
        f"{files['changes']} changes. Each tool has {_span(run['limits']['seconds'])} for each "
        f"size, and stops at {run['limits']['ceiling_gb']:g} GB.",
        "",
        "| " + " | ".join(HEADS[table]) + " |",
        "|" + "|".join(["---"] * len(HEADS[table])) + "|",
    ]
    for record in sorted(records, key=_order(table)):
        cells = _open_cells(record, run) if table == "open" else _compare_cells(record)
        lines.append("| " + " | ".join(cell.replace("|", "\\|") for cell in cells) + " |")
    return "\n".join(lines)


def _order(table: str):
    names = list(LABELS)

    def key(record: dict) -> tuple:
        base = record["contender"].removesuffix(WARM)
        place = names.index(base) if base in names else len(names)
        warm = record["contender"] != base
        first = (record["format"],) if table == "open" else ()
        return (*first, record["rows"], place, base, warm)

    return key


def _label(record: dict) -> str:
    name = record["contender"]
    base = name.removesuffix(WARM)
    label = LABELS.get(base, record["tool"])
    return f"{label} (warm open)" if base != name else label


def _compare_cells(record: dict) -> list[str]:
    seconds = record["seconds"]
    # The runner's total of a stopped tool is its limit, not a time it took.
    total = seconds.get("total") if record["outcome"] == "done" else None
    measure = seconds.get(FIRST["compare"], total)
    return [f"{record['rows']:,}", _label(record), _time(record, measure), _peak(record)]


def _open_cells(record: dict, run: dict) -> list[str]:
    seconds = record["seconds"]
    reached = seconds.get(FIRST["open"]) is not None
    idle = record["memory_gb"].get(IDLE)
    scrolls = [
        _time(record, seconds.get(name), missing=_unreached(record, run) if reached else DASH)
        for name in SCROLLS
    ]
    return [
        record["format"],
        f"{record['rows']:,}",
        _label(record),
        _time(record, seconds.get(FIRST["open"])),
        _peak(record),
        DASH if idle is None else _gb(idle),
        *scrolls,
    ]


def _time(record: dict, value: float | None, missing: str | None = None) -> str:
    """A measured time; or, where there is none, why: the outcome, or ``missing``."""
    if value is not None:
        return _span(value)
    if missing is not None:
        return missing
    return _ended(record) or DASH


def _unreached(record: dict, run: dict) -> str:
    """The cell of a scroll that did not end, when the first rows were drawn."""
    if record["outcome"] in ("crashed", "gave_up_memory"):
        return _ended(record) or DASH
    return f"not reached in {_span(run['limits']['seconds'])}"


def _ended(record: dict) -> str | None:
    """What stopped a record, in a reader's words. None for ``done``."""
    limit = record["limit"] or {}
    match record["outcome"]:
        case "gave_up_time":
            return f"gave up after {_span(limit['seconds'])}"
        case "gave_up_memory":
            return f"stopped at {limit['gb']:g} GB"
        case "crashed":
            return "crashed"
        case "skipped":
            return record["note"] or "skipped"
    return None


def _peak(record: dict) -> str:
    return DASH if record["peak_gb"] is None else _gb(record["peak_gb"])


def _gb(value: float) -> str:
    return f"{value:.2f} GB"


def _span(seconds: float) -> str:
    """``2.5 s``, ``1 min 05 s``, ``10 min``."""
    if seconds < 60:
        return f"{seconds:.1f} s" if seconds % 1 else f"{seconds:.0f} s"
    minutes, rest = divmod(round(seconds), 60)
    return f"{minutes} min" + (f" {rest:02d} s" if rest else "")


if __name__ == "__main__":
    main(sys.argv[1:])
