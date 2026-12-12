"""Run a [[rival benchmark]] (ADR-0119): Captain Grid and each installed rival, on the same files.

    uv run python scripts/rival_bench.py --sizes 100000
    make rival-bench SIZES=100000 RIVALS=beyondcompare

**The files** come from `bench_data.py` with a fixed seed: a pair `a`/`b` of
`COLUMNS` columns with `CHANGES` changed cells, one folder for each size under
`<out>/files/`. They are kept between runs, and written again only when the
seed, the size, the formats or the generator change.

**A contender** is one tool doing one task (`Contender`). The runner gives it a
`Job` (the files, an empty folder, an empty cache folder, the time limit) and
starts the `Command` it returns. The runner does not know how the contender
works inside. A contender can tell the runner more through files in its job
folder: the times it measured (`Job.measures`), the pids to watch in place of the
command's own process tree (`Job.pids`), and the moments to read the memory at
(`Job.marks`).

**The watcher** is the same for each contender. It samples the memory of the
watched process tree with the engine's own memory functions (ADR-0098: the
macOS footprint, ``VmRSS`` on Linux), keeps the peak, and stops the command's
tree at the time limit or at the memory ceiling. Each record has one outcome
(`OUTCOMES`).

**The results JSON** (`RESULTS`) goes into a new folder under `<out>/` and is
written again after each result, so a stopped run keeps what it measured.
"""

# The engine before polars, so that jemalloc reads the engine's setting (ADR-0087).
import captain_grid_engine  # noqa: F401

# isort: split
import argparse
import contextlib
import hashlib
import json
import os
import platform
import plistlib
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Literal

import polars as pl

import bench_data
import rival_datawrangler
import rival_vscode
from captain_grid_engine.memory import engine_memory, engine_peak

ROOT = Path(__file__).resolve().parent.parent

SEED, COLUMNS, CHANGES = 0, 50, 100
"""The pair of the rival benchmark: `bench_data.py`'s seed, its columns (the id included) and
its changed cells.

Few changes, and the same columns in `b` (the pair is made with ``--dropped 0 --added 0``), so
that a rival's report stays small even when it lists each difference."""

SIZES = (100_000, 1_000_000, 5_000_000, 10_000_000)
"""The rows of each size that ``--sizes`` runs when it is not given."""

RIVAL_SCROLL_ROWS = 100_000
"""The most rows at which a rival of the open table scrolls (``--rival-scroll-rows``). Above
them, it opens the file and its memory is read, but it does not scroll: a drag through a grid
that loads its rows as it scrolls takes about 46 s at 100,000 rows, so at 1,000,000 rows and
more it only runs out the time limit. Captain Grid scrolls at each size."""

SECONDS = 600.0
"""The time limit of one contender at one size: 10 minutes."""

CEILING = 0.8
"""The memory ceiling, as a part of the machine's RAM."""

SAMPLE_SECONDS = 0.1
"""How often the watcher reads the memory of the watched tree."""

GRACE_SECONDS = 5.0
"""How long a stopped tree has to end after SIGTERM, before SIGKILL."""

WARN_SECONDS = 10.0
"""How long a host run waits after its warning that windows will open, so that the developer
can stop it with Ctrl+C."""

RESULTS = "results.json"
"""The name of the results JSON in its run folder."""

SCHEMA = 1
"""The version of the results JSON's shape. A change that a reader of an older JSON must know
of increments it."""

GB = 1024**3

RIVALS = {"beyondcompare": "compare", "datawrangler": "open"}
"""Each rival that ``--rivals`` can name, and the table it is in. Captain Grid's contenders of a
table run when one rival of that table is asked for, installed or not."""

Outcome = Literal["done", "gave_up_time", "gave_up_memory", "crashed", "skipped"]
OUTCOMES: tuple[Outcome, ...] = ("done", "gave_up_time", "gave_up_memory", "crashed", "skipped")
"""What can happen to one contender at one size. ``crashed`` is only for a tool that ended with
an error: a tool the runner stops has given up."""


@dataclass(frozen=True)
class Job:
    """What a contender is given for one size and one format."""

    rows: int
    format: str
    left: Path
    """The base file ``a``."""
    right: Path
    """The near copy ``b``."""
    folder: Path
    """An empty folder of this job's own. The command's output goes to ``stdout.log`` and
    ``stderr.log`` in it."""
    cache: Path
    """An empty folder for the tool's cache, so that each open is cold. The runner deletes it
    after the job."""
    seconds: float
    """The time limit, which the contender gives each of its own waits."""
    host: bool
    """True on the developer's machine (``make rival-bench``), False in the Docker VS Code."""
    scroll: bool = True
    """False when an open does not scroll (``RIVAL_SCROLL_ROWS``): the job ends after the
    memory 10 s after the first rows."""

    @property
    def measures(self) -> Path:
        """Where the contender can write the times it measured, as
        ``{"seconds": {"first_rows": 1.2, ...}}``. They are added to the record's ``seconds``."""
        return self.folder / "measures.json"

    @property
    def pids(self) -> Path:
        """Where a command with ``watch="pids"`` writes the pids to watch, one on each line, as
        they start. The runner then watches each one's process tree, and not the command's."""
        return self.folder / "pids"

    @property
    def marks(self) -> Path:
        """Where the contender can write a name on a line of its own, such as ``idle``. The
        watcher records the memory of the watched tree at that moment under that name."""
        return self.folder / "marks"


@dataclass(frozen=True)
class Command:
    """What the runner starts for one job."""

    argv: list[str]
    env: dict[str, str] = field(default_factory=dict)
    """Added to the runner's environment."""
    cwd: Path = ROOT
    watch: Literal["tree", "pids"] = "tree"
    """``tree``: the memory is the command's whole process tree. ``pids``: it is the trees of
    the pids that the command writes to ``Job.pids``, such as Captain Grid's engine inside
    VS Code, and not VS Code itself."""


def _never_missing(host: bool) -> str | None:
    return None


@dataclass(frozen=True)
class Contender:
    """One tool doing one task. Add one to ``CONTENDERS`` to put it in the rival benchmark."""

    name: str
    """Its name in the results, such as ``captain-grid-headless-compare``."""
    tool: str
    """The tool, as a reader knows it: ``Captain Grid``, ``Beyond Compare``, ``Data Wrangler``."""
    table: Literal["open", "compare"]
    formats: tuple[str, ...]
    """The `bench_data.py` formats it runs on, each its own record."""
    command: Callable[[Job], Command]
    label: str = ""
    """Its row's name in the published table, such as ``Beyond Compare, script``; the
    ``tool`` when empty. The rows of a table are in the order of ``CONTENDERS``."""
    missing: Callable[[bool], str | None] = _never_missing
    """Why it cannot run here (``"Beyond Compare not found"``), given ``host``; None when it can.
    A contender that cannot run is recorded as ``skipped`` at each size."""
    versions: Callable[[], dict[str, str]] = dict
    """The versions to record, by the name a reader knows, such as ``{"Beyond Compare": "5.1"}``."""
    rival: str | None = None
    """Its key in ``RIVALS``, or None for Captain Grid."""
    largest: int | None = None
    """The most rows it runs at, or None for every size."""
    scrolls: bool = False
    """True for an open that scrolls to the last row (the open table's scroll columns). A warm
    open and a compare do not."""
    windows: bool = False
    """True for a contender that opens VS Code windows (`rival_vscode.py`). On the host, the
    runner warns before the first one opens."""
    setup: Callable[[bool], None] | None = None
    """Made ready once, given ``host``, before the first job and outside every watch: such as
    packaging the extension. When it raises, each job of this contender is ``skipped``."""


def _captain_grid_versions() -> dict[str, str]:
    package = json.loads((ROOT / "package.json").read_text())
    commit = _output(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"])
    return {
        "Captain Grid": f"{package['version']} ({commit})" if commit else package["version"],
        "Python": platform.python_version(),
        "polars": pl.__version__,
    }


KEYED = ("--key", "id")
"""The headless compare is keyed on `bench_data.py`'s ``id``, as `make budget` compares keyed.
A rival is given the same key, so that both do the same task."""


def _headless_compare(job: Job) -> Command:
    # The engine in a process of its own, as `make budget` starts it: it reads both sides,
    # compares them on the key and prints the summary. Its cache is the job's, so it is cold.
    return Command(
        [sys.executable, "-m", "captain_grid_engine.cli", str(job.left), str(job.right), *KEYED],
        env={"CAPTAIN_GRID_CACHE": str(job.cache)},
    )


def _tab(tool: str, task: str, **more: Callable[[], str | None]) -> Callable[[Job], Command]:
    """A VS Code contender's command: one Playwright run of ``task`` by ``tool``, which gives the
    runner the pids of the tool's process to watch (`rival_vscode.py`). ``more`` are fields of
    the job file, each read as the job starts, such as Data Wrangler's ``python``. A field that
    is None is not written."""

    def command(job: Job) -> Command:
        fields = {name: found for name, value in more.items() if (found := value()) is not None}
        argv, env = rival_vscode.command(job, tool, task, **fields)
        return Command(argv, env=env, watch="pids")

    return command


BCOMPARE_APP = Path("/Applications/Beyond Compare.app/Contents/MacOS/bcomp")
"""Where a standard macOS install puts its command, which is not on the PATH."""

BCOMPARE_SCRIPT = ROOT / "scripts" / "bcompare_table_report.txt"
"""Beyond Compare's script: a Table Compare of the pair that writes the smallest report. The
docs show it as it is."""

BCOMPARE_RUN = ROOT / "scripts" / "bcompare_run.py"
"""The command that runs ``bcomp`` and names the process that does its work."""


def _find_bcompare() -> Path | None:
    """The ``bcomp`` command: on the PATH, or in ``/Applications``. The runner never installs it."""
    for name in ("bcomp", "bcompare"):
        if found := shutil.which(name):
            return Path(found)
    return BCOMPARE_APP if BCOMPARE_APP.exists() else None


def beyond_compare(find: Callable[[], Path | None] = _find_bcompare) -> Contender:
    """The Beyond Compare contender. ``find`` is for tests."""

    def found() -> Path:
        # `missing` skips the contender when it is not found: this is for a command or versions
        # asked of a contender that cannot run.
        if (bcomp := find()) is None:
            raise FileNotFoundError("Beyond Compare not found")
        return bcomp

    def command(job: Job) -> Command:
        bcomp = found()
        report, log = job.folder / "report.txt", job.folder / "bcompare.log"
        run = [sys.executable, str(BCOMPARE_RUN), str(bcomp), str(job.pids), str(BCOMPARE_SCRIPT)]
        # `bcomp` starts the work in a process that is not its child: watch that one.
        return Command([*run, str(job.left), str(job.right), str(report), str(log)], watch="pids")

    def missing(host: bool) -> str | None:
        # A desktop app, not in the Docker VS Code (ADR-0119).
        if rival_vscode.image() is not None:
            return "Beyond Compare runs only on the host, not with DOCKER=1"
        return None if find() else "Beyond Compare not found"

    def versions() -> dict[str, str]:
        bcomp = found()
        return {
            "Beyond Compare": _bcompare_version(bcomp),
            "Beyond Compare licence": _licence(bcomp),
        }

    return Contender(
        name="beyondcompare-compare",
        tool="Beyond Compare",
        label="Beyond Compare, script",
        table="compare",
        formats=("csv",),
        command=command,
        missing=missing,
        versions=versions,
        rival="beyondcompare",
    )


def _bcompare_version(bcomp: Path) -> str:
    """The app's version, from the ``Info.plist`` of the ``.app`` that ``bcomp`` is in."""
    plist = bcomp.resolve().parents[1] / "Info.plist"
    try:
        return plistlib.loads(plist.read_bytes())["CFBundleShortVersionString"]
    except OSError, ValueError, KeyError:
        return "unknown"


def _licence(bcomp: Path) -> str:
    """``trial`` when Beyond Compare logs its evaluation banner (``*** ... ***``, first line of
    each log, in the language of the app), else ``licensed``; ``unknown`` when it does not run.

    shortcut: the banner of a full licence is not checked here (only a trial is installed on the
    developer's Mac); upgrade when a licensed run is published."""
    with tempfile.TemporaryDirectory() as folder:
        log = Path(folder) / "probe.log"
        script = Path(folder) / "probe.txt"
        script.write_text('log normal "%1"\n')
        try:
            subprocess.run(  # noqa: S603 - the command found above
                [bcomp, "-silent", f"@{script}", log], check=True, timeout=60, capture_output=True
            )
            first = log.read_text(errors="replace").splitlines()[0]
        except OSError, subprocess.SubprocessError, IndexError:
            return "unknown"
    return "trial" if re.search(r"\*\*\*.*\*\*\*", first) else "licensed"


OPEN_FORMATS = ("csv", "parquet")
"""The formats of the open table."""

CONTENDERS: list[Contender] = [
    Contender(
        name="captain-grid-headless-compare",
        tool="Captain Grid",
        label="Captain Grid, engine headless",
        table="compare",
        formats=("csv",),
        command=_headless_compare,
        versions=_captain_grid_versions,
    ),
    *(
        # The compare is the real comparison tab, opened cold on the pair and timed until
        # the first differences are drawn: what a user waits for, beside the headless row.
        Contender(
            name=name,
            tool="Captain Grid",
            label=label,
            table=table,
            formats=("csv",) if table == "compare" else OPEN_FORMATS,
            command=_tab("captain-grid", task),
            missing=rival_vscode.missing,
            versions=lambda: {**_captain_grid_versions(), **rival_vscode.versions()},
            largest=None if table == "compare" else 10_000_000,
            scrolls=task == "open",
            windows=True,
            setup=rival_vscode.setup,
        )
        for name, task, table, label in (
            (
                "captain-grid-tab-compare",
                "compare",
                "compare",
                "Captain Grid, tab until the first differences",
            ),
            ("captain-grid-tab-open", "open", "open", "Captain Grid"),
            ("captain-grid-tab-open-warm", "warm", "open", "Captain Grid (warm open)"),
        )
    ),
    beyond_compare(),
    *(
        Contender(
            name=name,
            tool="Data Wrangler",
            label=label,
            table="open",
            formats=OPEN_FORMATS,
            command=_tab(
                "datawrangler",
                task,
                python=lambda: str(rival_datawrangler.python()),
                extensions=rival_datawrangler.extensions,
                vsix=rival_datawrangler.vsix,
            ),
            missing=rival_datawrangler.missing,
            versions=lambda: {**rival_vscode.versions(), **rival_datawrangler.versions()},
            rival="datawrangler",
            largest=10_000_000,
            scrolls=task == "open",
            windows=True,
            setup=rival_datawrangler.setup,
        )
        for name, task, label in (
            ("datawrangler-open", "open", "Data Wrangler"),
            ("datawrangler-open-warm", "warm", "Data Wrangler (warm open)"),
        )
    ),
]
"""Each contender, in the order of the rows of its table."""


FIRST = {"open": "first_rows", "compare": "first_differences"}
"""The measure that a table's first time column shows."""

SCROLLS = ("last_row_drag", "last_row_end")
"""The measures of the scroll columns of the open table: the drag of the scroll bar, and the
end key of the tool to the last row (docs/benchmarks.md names each tool's key)."""


def first(record: dict) -> float | None:
    """The time in a record's first time column: its ``FIRST`` measure. A compare that is done
    and has no such measure shows the runner's ``total`` (the time of a stopped tool is its
    limit, not a time it took)."""
    seconds = record["seconds"]
    done = record["table"] == "compare" and record["outcome"] == "done"
    return seconds.get(FIRST[record["table"]], seconds.get("total") if done else None)


@dataclass
class Watched:
    """What the watcher saw of one command."""

    outcome: Outcome
    seconds: float
    peak: int
    """Bytes."""
    marks: dict[str, int]
    """Bytes at each mark."""
    limit: dict[str, float] | None


def main(argv: list[str] | None = None, contenders: list[Contender] | None = None) -> Path:
    """Run the rival benchmark and return its run folder. ``contenders`` is for tests."""
    args = _parse(argv)
    chosen = _choose(contenders if contenders is not None else CONTENDERS, args.rivals)
    ceiling = round(args.ceiling_gb * GB)
    folder = _new_folder(args.out)
    print(f"rival benchmark: {folder / RESULTS}")

    missing = {c.name: c.missing(args.host) for c in chosen}
    if args.host and any(c.windows and missing[c.name] is None for c in chosen):
        print(WARNING, flush=True)
        time.sleep(WARN_SECONDS)
    for contender in chosen:
        if contender.setup is not None and missing[contender.name] is None:
            try:
                contender.setup(args.host)
            except Exception as failure:  # one failure does not stop the run
                missing[contender.name] = f"setup failed: {failure}"
    versions: dict[str, str] = {}
    for contender in chosen:
        if missing[contender.name] is None:
            versions.update(contender.versions())
    jobs = [
        (rows, contender, form)
        for rows in sorted(args.sizes)
        for contender in chosen
        if contender.largest is None or rows <= contender.largest
        for form in contender.formats
    ]
    formats = sorted({form for _, contender, form in jobs if missing[contender.name] is None})
    results = {
        "schema": SCHEMA,
        "run": {
            "date": datetime.now().astimezone().isoformat(timespec="seconds"),
            "host": args.host,
            "place": _place(args.host),
            "machine": _machine(),
            "versions": versions,
            "limits": {
                "seconds": args.seconds,
                "ceiling_gb": args.ceiling_gb,
                "rival_scroll_rows": args.rival_scroll_rows,
            },
        },
        "files": {
            "seed": args.seed,
            "rows": sorted({rows for rows, _, _ in jobs}),
            "columns": COLUMNS,
            "changes": CHANGES,
            "formats": formats,
        },
        "results": [],
    }
    _write(folder / RESULTS, results)

    for rows, contender, form in jobs:
        record = _record(contender, rows, form, args.rival_scroll_rows)
        if reason := missing[contender.name]:
            record.update(outcome="skipped", note=f"skipped: {reason}")
        else:
            try:
                files = _files(args.out / "files", rows, args.seed, formats)
                _run(contender, record, files, folder, args, ceiling)
            except Exception as failure:  # one failure does not stop the run
                # Not a crash: the tool did not end with an error, it did not run.
                record.update(outcome="skipped", note=f"the runner failed: {failure!r}")
        results["results"].append(record)
        _write(folder / RESULTS, results)
        print(_line(record), flush=True)
    return folder


WARNING = (
    "rival benchmark: this host run opens VS Code windows on this screen and takes the focus,\n"
    "again and again until the run ends. Do not type or click meanwhile. "
    f"Ctrl+C in the next {WARN_SECONDS:.0f} s stops it."
)


def _parse(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--rivals", type=_names, default=sorted(RIVALS), help="comma-separated")
    parser.add_argument("--sizes", type=_sizes, default=list(SIZES), help="rows, comma-separated")
    parser.add_argument("--host", action="store_true", help="run on this machine's VS Code")
    parser.add_argument("--out", type=Path, default=ROOT / "tmp" / "rival-bench")
    parser.add_argument("--seconds", type=float, default=SECONDS, help="the time limit")
    parser.add_argument(
        "--ceiling-gb", type=float, default=CEILING * _ram() / GB, help="the memory ceiling"
    )
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument(
        "--rival-scroll-rows",
        type=int,
        default=RIVAL_SCROLL_ROWS,
        help="the most rows at which a rival of the open table scrolls",
    )
    return parser.parse_args(argv)


def _names(text: str) -> list[str]:
    names = [name.strip() for name in text.split(",") if name.strip()]
    if unknown := sorted(set(names) - set(RIVALS)):
        raise argparse.ArgumentTypeError(
            f"unknown rival {', '.join(unknown)}: pick from {', '.join(sorted(RIVALS))}"
        )
    return names


def _sizes(text: str) -> list[int]:
    try:
        sizes = [int(size.replace("_", "")) for size in text.split(",") if size.strip()]
    except ValueError as failure:
        raise argparse.ArgumentTypeError(f"sizes are row counts: {failure}") from failure
    if not sizes or min(sizes) < 1:
        raise argparse.ArgumentTypeError("give at least one size, each at least 1 row")
    return sizes


def _choose(contenders: Iterable[Contender], rivals: list[str]) -> list[Contender]:
    tables = {RIVALS[rival] for rival in rivals}
    return [c for c in contenders if c.table in tables and (c.rival is None or c.rival in rivals)]


def _new_folder(out: Path) -> Path:
    stamp = datetime.now().strftime("%Y-%m-%dT%H-%M-%S")
    for attempt in range(1, 1000):
        folder = out / (stamp if attempt == 1 else f"{stamp}-{attempt}")
        try:
            folder.mkdir(parents=True)
            return folder
        except FileExistsError:
            continue
    raise SystemExit(f"no new run folder under {out}")


def _record(contender: Contender, rows: int, form: str, scroll_rows: int) -> dict:
    record = {
        "contender": contender.name,
        "tool": contender.tool,
        "label": contender.label or contender.tool,
        "table": contender.table,
        "format": form,
        "rows": rows,
        "outcome": None,
        "seconds": {},
        "peak_gb": None,
        "memory_gb": {},
        "limit": None,
        "note": None,
    }
    if contender.scrolls:
        record["scroll"] = contender.rival is None or rows <= scroll_rows
    return record


def _files(under: Path, rows: int, seed: int, formats: list[str]) -> dict[str, tuple[Path, Path]]:
    """The pair at ``rows`` in each format, written again only when its inputs changed: the
    arguments of `bench_data.py`, the generator itself, or a format the kept pair lacks."""
    folder = under / str(rows)
    stamp = folder / "stamp.json"
    pair = [
        *("--rows", str(rows), "--columns", str(COLUMNS), "--changes", str(CHANGES)),
        *("--seed", str(seed)),
        *("--dropped", "0", "--added", "0"),
    ]
    generator = hashlib.sha256(Path(bench_data.__file__).read_bytes()).hexdigest()
    try:
        kept = json.loads(stamp.read_text())
        current = kept["pair"] == pair and kept["generator"] == generator
        current = current and set(formats) <= set(kept["formats"])
    except OSError, ValueError, KeyError, TypeError:
        current = False
    if not current:
        stamp.unlink(missing_ok=True)  # a half-written pair is never trusted
        print(f"writing the {rows:,}-row files ({', '.join(formats)}) to {folder}", flush=True)
        bench_data.main([*pair, "--formats", ",".join(formats), "--out", str(folder)])
        _write(stamp, {"pair": pair, "generator": generator, "formats": formats})
    return {form: (folder / f"a.{form}", folder / f"b.{form}") for form in formats}


def _run(
    contender: Contender,
    record: dict,
    files: dict[str, tuple[Path, Path]],
    folder: Path,
    args: argparse.Namespace,
    ceiling: int,
) -> None:
    left, right = files[record["format"]]
    place = folder / "jobs" / f"{contender.name}-{record['format']}-{record['rows']}"
    job = Job(
        record["rows"],
        record["format"],
        left,
        right,
        place,
        place / "cache",
        args.seconds,
        args.host,
        record.get("scroll", True),
    )
    job.cache.mkdir(parents=True)
    try:
        watched = watch(contender.command(job), job, args.seconds, ceiling)
    finally:
        shutil.rmtree(job.cache, ignore_errors=True)
    record.update(
        outcome=watched.outcome,
        seconds={**_measured(job, record), "total": round(watched.seconds, 3)},
        peak_gb=round(watched.peak / GB, 3),
        memory_gb={name: round(held / GB, 3) for name, held in watched.marks.items()},
        limit=watched.limit,
    )
    if watched.outcome == "crashed":
        record["note"] = _tail(job.folder / "stderr.log")


def _measured(job: Job, record: dict) -> dict[str, float]:
    if not job.measures.exists():
        return {}
    try:
        seconds = json.loads(job.measures.read_text())["seconds"]
        return {str(name): float(value) for name, value in seconds.items()}
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as failure:
        record["note"] = f"{job.measures.name} is not readable: {failure!r}"
        return {}


def watch(command: Command, job: Job, seconds: float, ceiling: int) -> Watched:
    """Start ``command``, sample its memory, and stop it at ``seconds`` or at ``ceiling`` bytes."""
    with (
        (job.folder / "stdout.log").open("wb") as out,
        (job.folder / "stderr.log").open("wb") as err,
    ):
        started = time.perf_counter()
        process = subprocess.Popen(  # noqa: S603 - a contender's own command
            command.argv,
            cwd=command.cwd,
            env={**os.environ, **command.env},
            stdout=out,
            stderr=err,
            start_new_session=True,
        )
    ended: list[float] = []
    over = threading.Event()

    def wait() -> None:
        process.wait()
        ended.append(time.perf_counter())
        over.set()

    threading.Thread(target=wait, daemon=True).start()

    peak, marks, limit = 0, dict[str, int](), None
    outcome: Outcome | None = None
    while not over.is_set():
        watched = _tree(_roots(command, job, process.pid))
        held = sum(engine_memory(pid) or 0 for pid in watched)
        # shortcut: a peak between two samples is missed, except where one process holds it,
        # whose own high-water mark is read too; sample more often if a tool's peak is short.
        peak = max(peak, held, *(engine_peak(pid) or 0 for pid in watched))
        for name in _lines(job.marks):
            marks.setdefault(name, held)
        if held > ceiling:
            outcome, limit = "gave_up_memory", {"gb": round(ceiling / GB, 3)}
        elif time.perf_counter() - started > seconds:
            outcome, limit = "gave_up_time", {"seconds": seconds}
        if outcome:
            _stop(process, over)
            break
        over.wait(SAMPLE_SECONDS)
    over.wait()
    elapsed = ended[0] - started
    if outcome is None:
        outcome = "done" if process.returncode == 0 else "crashed"
    return Watched(outcome, elapsed, peak, marks, limit)


def _roots(command: Command, job: Job, pid: int) -> list[int]:
    if command.watch == "tree":
        return [pid]
    return [int(line) for line in _lines(job.pids) if line.isdigit()]


def _lines(path: Path) -> list[str]:
    try:
        return [line.strip() for line in path.read_text().splitlines() if line.strip()]
    except OSError:
        return []


def _tree(roots: list[int]) -> set[int]:
    """``roots`` and every process under them."""
    listed = _output(["ps", "-A", "-o", "pid=,ppid="]) or ""
    children: dict[int, list[int]] = {}
    for line in listed.splitlines():
        pid, parent = (int(number) for number in line.split())
        children.setdefault(parent, []).append(pid)
    tree, pending = set(), list(roots)
    while pending:
        pid = pending.pop()
        if pid not in tree:
            tree.add(pid)
            pending.extend(children.get(pid, ()))
    return tree


def _stop(process: subprocess.Popen, over: threading.Event) -> None:
    """End the command's whole tree: SIGTERM, then SIGKILL to what is left after the grace."""
    for sent in (signal.SIGTERM, signal.SIGKILL):
        for pid in _tree([process.pid]):
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.kill(pid, sent)
        if over.wait(GRACE_SECONDS) and not _tree([process.pid]) - {process.pid}:
            return


def _tail(path: Path, lines: int = 5) -> str:
    try:
        return "\n".join(path.read_text(errors="replace").splitlines()[-lines:])
    except OSError:
        return ""


def _place(host: bool) -> str:
    """Where the run was: ``docker`` in the rival image (``DOCKER=1``), ``host`` with
    ``--host`` (`make rival-bench`), else ``local``: this machine with no VS Code contender."""
    if rival_vscode.image() is not None:
        return "docker"
    return "host" if host else "local"


def _machine() -> dict:
    machine = {
        "model": platform.machine(),
        "chip": platform.processor() or platform.machine(),
        "ram_gb": round(_ram() / GB, 1),
        "os": f"{platform.system()} {platform.release()}",
    }
    if sys.platform == "darwin":
        said = json.loads(_output(["system_profiler", "-json", "SPHardwareDataType"]) or "{}")
        hardware = (said.get("SPHardwareDataType") or [{}])[0]
        machine.update(
            model=f"{hardware.get('machine_name', '')} ({hardware.get('machine_model', '')})",
            chip=hardware.get("chip_type") or machine["chip"],
            os=f"macOS {platform.mac_ver()[0]}",
        )
    elif sys.platform == "linux":
        name = Path("/sys/devices/virtual/dmi/id/product_name")
        cpus = Path("/proc/cpuinfo").read_text() if Path("/proc/cpuinfo").exists() else ""
        named = [line for line in cpus.splitlines() if line.startswith("model name")]
        chip = named[0].split(":", 1)[1].strip() if named else ""
        machine.update(
            model=name.read_text().strip() if name.exists() else machine["model"],
            chip=chip or machine["chip"],
            os=platform.freedesktop_os_release().get("PRETTY_NAME", machine["os"]),
        )
    return machine


def _ram() -> int:
    return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")


def _output(argv: list[str]) -> str | None:
    try:
        return subprocess.run(argv, capture_output=True, text=True, check=True).stdout.strip()  # noqa: S603
    except OSError, subprocess.CalledProcessError:
        return None


def _write(path: Path, data: dict) -> None:
    pending = path.with_suffix(".pending")
    pending.write_text(json.dumps(data, indent=2) + "\n")
    pending.replace(path)


def _line(record: dict) -> str:
    """One result, as it lands: the tool, the task, the size, the outcome, the times that its
    table shows and the peak memory."""
    seconds = record["seconds"]
    shown = [(FIRST[record["table"]], first(record))]
    shown += [(name, seconds.get(name)) for name in SCROLLS if record["table"] == "open"]
    times = "  ".join(f"{name} {value:.2f} s" for name, value in shown if value is not None)
    return "  ".join(
        [
            f"{record['tool']:<14}",
            f"{record['contender']:<32}",
            f"{record['format']:<7}",
            f"{record['rows']:>12,}",
            f"{record['outcome']:<14}",
            times,
            f"{record['peak_gb']:>6.2f} GB" if record["peak_gb"] is not None else "",
            record["note"] or "" if record["outcome"] != "done" else "",
        ]
    ).rstrip()


if __name__ == "__main__":
    main(sys.argv[1:])
