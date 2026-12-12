"""Publish a [[rival benchmark]] run (ADR-0119): copy its results JSON to
``docs/benchmarks/<date>.json`` and write the two tables in ``docs/benchmarks.md`` from it.

    make rival-bench-publish
    make rival-bench-publish RUN=tmp/rival-bench/2026-12-12T12-09-58

Without a run folder, publish takes the newest run in ``tmp/rival-bench/``.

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

from rival_bench import FIRST, RESULTS, ROOT, SCHEMA, SCROLLS, first

DOCS = ROOT / "docs"
RUNS = ROOT / "tmp" / "rival-bench"
"""The folder that ``make rival-bench`` writes each run folder into."""
PAGE = "benchmarks.md"
COPIES = "benchmarks"
"""The folder in ``docs/`` that holds each published JSON."""

DASH = "-"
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
        "The end key to the last row",
    ],
    "compare": ["Rows", "Tool", "Time", "Peak memory"],
}
PLACES = {
    "host": "on the host",
    "docker": "in the Docker VS Code, with DOCKER=1 (not for the README)",
    "local": "off the host and out of Docker (not for the README)",
}
"""What a table says of the run's ``place`` (`rival_bench._place`)."""
TITLES = {"open": "Open and scroll", "compare": "Compare two files"}


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "run", type=Path, nargs="?", help="a run folder, or its results.json (default: the newest)"
    )
    parser.add_argument("--docs", type=Path, default=DOCS, help="the folder of benchmarks.md")
    parser.add_argument("--runs", type=Path, default=RUNS, help="the folder of the run folders")
    args = parser.parse_args(argv)
    run = args.run or newest(args.runs)
    print(f"run: {run}")
    print(f"published: {publish(run, args.docs)}")


def newest(runs: Path) -> Path:
    """The run folder in ``runs`` whose results JSON was written last. Not the newest name: a
    Docker run names its folder in UTC and a host run in local time. A folder without a
    results JSON (the files) is not a run."""
    written = list(runs.glob(f"*/{RESULTS}"))
    if not written:
        raise SystemExit(f"no run in {runs}: run make rival-bench first")
    return max(written, key=lambda path: path.stat().st_mtime).parent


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
    where = PLACES[run["place"]]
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
    """Rows by format (open table) and size; at one size, in the order of the run, which is
    the order of ``rival_bench.CONTENDERS``."""
    return lambda record: (record["format"], record["rows"]) if table == "open" else record["rows"]


def _label(record: dict) -> str:
    return record.get("label") or record["tool"]


def _compare_cells(record: dict) -> list[str]:
    return [f"{record['rows']:,}", _label(record), _time(record, first(record)), _peak(record)]


def _open_cells(record: dict, run: dict) -> list[str]:
    seconds = record["seconds"]
    reached = seconds.get(FIRST["open"]) is not None
    idle = record["memory_gb"].get(IDLE)
    scroll = record.get("scroll")
    if scroll is None:  # a warm open, which does not scroll
        scrolls = [DASH] * len(SCROLLS)
    elif scroll is False:
        scrolls = [f"not run over {run['limits']['rival_scroll_rows']:,} rows"] * len(SCROLLS)
    else:
        scrolls = [
            _time(record, seconds.get(name), missing=_unreached(record, run) if reached else DASH)
            for name in SCROLLS
        ]
    return [
        record["format"],
        f"{record['rows']:,}",
        _label(record),
        _time(record, first(record)),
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
