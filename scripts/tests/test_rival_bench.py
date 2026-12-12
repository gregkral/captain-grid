"""The [[rival benchmark]]'s runner, through its command, with fake contenders.

Each fake contender is a small Python command: it ends at once, sleeps past the
time limit, holds memory past the ceiling, ends with an error, or is not
installed. The tests give the runner small limits and read the results JSON it
writes. The files are real: `bench_data.py` writes them, at a small size.
"""

import json
import os
import re
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

import pytest

import rival_bench
from rival_bench import Command, Contender, Job

ROWS = 200
"""The size of the fake runs: enough rows for the 100 changes of the rival benchmark's pair."""


@pytest.fixture(scope="session")
def out(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """One folder for every test's runs, so that the files are written once and kept."""
    return tmp_path_factory.mktemp("rival-bench")


def python(code: str) -> list[str]:
    return [sys.executable, "-c", code]


def fake(name: str, code: str, **more: object) -> Contender:
    """A Captain Grid contender of the compare table that runs ``code``."""
    fields: dict = {
        "name": name,
        "tool": "Captain Grid",
        "table": "compare",
        "formats": ("csv",),
        "command": lambda job: Command(python(code)),
    }
    fields.update(more)
    return Contender(**fields)


def bench(out: Path, contenders: list[Contender], *argv: str) -> dict:
    """Run the runner and return the results JSON of its run."""
    folder = rival_bench.main(
        ["--out", str(out), "--sizes", str(ROWS), "--seconds", "5", *argv],
        contenders=contenders,
    )
    return json.loads((folder / rival_bench.RESULTS).read_text())


def test_a_contender_that_ends_at_once_is_done(out: Path) -> None:
    results = bench(out, [fake("quick", "pass")])["results"]
    assert [(r["contender"], r["rows"], r["format"], r["outcome"]) for r in results] == [
        ("quick", ROWS, "csv", "done")
    ]
    assert results[0]["seconds"]["total"] < 5
    assert results[0]["limit"] is None


def test_a_contender_past_the_time_limit_gives_up(out: Path) -> None:
    sleeper = fake("sleeper", "import time; time.sleep(60)")
    (record,) = bench(out, [sleeper], "--seconds", "1")["results"]
    assert record["outcome"] == "gave_up_time"
    assert record["limit"] == {"seconds": 1.0}
    assert 1 <= record["seconds"]["total"] < 10


HOLD = "import time; held = bytearray(400 * 1024**2); held[::4096] = b'x' * len(held[::4096])"
"""Code that holds 400 MB, each page touched so that the OS counts it."""


def test_a_contender_past_the_memory_ceiling_gives_up(out: Path) -> None:
    holder = fake("holder", HOLD + "; time.sleep(60)")
    (record,) = bench(out, [holder], "--ceiling-gb", "0.2")["results"]
    assert record["outcome"] == "gave_up_memory"
    assert record["limit"] == {"gb": 0.2}
    assert record["peak_gb"] > 0.2
    assert record["seconds"]["total"] < 5


def test_the_memory_of_the_whole_tree_is_counted(out: Path) -> None:
    held = HOLD + "; time.sleep(60)"
    child = f"import subprocess, sys; subprocess.run([sys.executable, '-c', {held!r}])"
    (record,) = bench(out, [fake("parent", child)], "--ceiling-gb", "0.2")["results"]
    assert record["outcome"] == "gave_up_memory"


def test_an_error_of_the_tool_is_a_crash(out: Path) -> None:
    failing = fake("failing", "import sys; sys.exit('no such column: id')")
    (record,) = bench(out, [failing])["results"]
    assert record["outcome"] == "crashed"
    assert record["limit"] is None
    assert "no such column: id" in record["note"]


def test_a_rival_that_is_not_installed_is_skipped(out: Path) -> None:
    absent = fake(
        "absent",
        "pass",
        tool="Beyond Compare",
        rival="beyondcompare",
        missing=lambda host: "Beyond Compare not found",
    )
    results = bench(out, [absent, fake("quick", "pass")], "--sizes", f"{ROWS},{ROWS * 2}")
    assert [(r["contender"], r["rows"], r["outcome"], r["note"]) for r in results["results"]] == [
        ("absent", ROWS, "skipped", "skipped: Beyond Compare not found"),
        ("quick", ROWS, "done", None),
        ("absent", ROWS * 2, "skipped", "skipped: Beyond Compare not found"),
        ("quick", ROWS * 2, "done", None),
    ]


def test_a_failure_does_not_stop_the_run(out: Path) -> None:
    def broken(job: Job) -> Command:
        raise RuntimeError("the contender cannot make its command")

    contenders = [
        fake("failing", "import sys; sys.exit(3)"),
        fake("broken", "", command=broken),
        fake("sleeper", "import time; time.sleep(60)"),
        fake("quick", "pass"),
    ]
    results = bench(out, contenders, "--seconds", "1")["results"]
    assert [(r["contender"], r["outcome"]) for r in results] == [
        ("failing", "crashed"),
        ("broken", "skipped"),
        ("sleeper", "gave_up_time"),
        ("quick", "done"),
    ]
    assert "the runner failed" in results[1]["note"]


def test_the_json_is_written_after_each_result(out: Path) -> None:
    def peek(job: Job) -> Command:
        results = job.folder.parent.parent / rival_bench.RESULTS
        seen = job.folder / "seen.json"
        return Command(python(f"import shutil; shutil.copy({str(results)!r}, {str(seen)!r})"))

    folder = rival_bench.main(
        ["--out", str(out), "--sizes", str(ROWS), "--seconds", "5"],
        contenders=[fake("first", "pass"), fake("second", "", command=peek)],
    )
    seen = json.loads((folder / "jobs" / f"second-csv-{ROWS}" / "seen.json").read_text())
    assert [r["contender"] for r in seen["results"]] == ["first"]


def test_the_json_holds_the_run_and_the_files(out: Path) -> None:
    versioned = fake("quick", "pass", versions=lambda: {"Captain Grid": "1.0.3"})
    results = bench(out, [versioned], "--ceiling-gb", "3")
    run = results["run"]
    assert run["versions"] == {"Captain Grid": "1.0.3"}
    assert run["limits"] == {"seconds": 5.0, "ceiling_gb": 3.0, "rival_scroll_rows": 100_000}
    assert run["host"] is False
    assert set(run["machine"]) == {"model", "chip", "ram_gb", "os"}
    assert run["machine"]["ram_gb"] > 0
    assert results["files"] == {
        "seed": 0,
        "rows": [ROWS],
        "columns": 50,
        "changes": 100,
        "formats": ["csv"],
    }


@pytest.mark.parametrize(
    ("image", "argv", "place"),
    [(True, [], "docker"), (False, ["--host"], "host"), (False, [], "local")],
)
def test_the_json_says_where_the_run_was(
    out: Path,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    image: bool,
    argv: list[str],
    place: str,
) -> None:
    if image:
        monkeypatch.setenv("RIVAL_IMAGE", str(tmp_path))
    else:
        monkeypatch.delenv("RIVAL_IMAGE", raising=False)
    assert bench(out, [fake("quick", "pass")], *argv)["run"]["place"] == place


def test_the_files_are_kept_until_the_seed_changes(out: Path) -> None:
    def written(*argv: str) -> float:
        bench(out, [fake("quick", "pass")], *argv)
        return (out / "files" / str(ROWS) / "a.csv").stat().st_mtime_ns

    first = written()
    assert written() == first
    assert written("--seed", "1") != first


def test_the_headless_compare_finds_each_changed_row(out: Path, tmp_path: Path) -> None:
    # The engine reads a number to 15 significant digits (ADR-0006), so a change must show at
    # that precision: one that does not is a task the rivals do and Captain Grid does not.
    bench(out, [fake("quick", "pass")])
    folder = out / "files" / str(ROWS)
    job = Job(ROWS, "csv", folder / "a.csv", folder / "b.csv", tmp_path, tmp_path, 60.0, False)
    headless = next(c for c in rival_bench.CONTENDERS if c.name == "captain-grid-headless-compare")
    command = headless.command(job)
    summary = subprocess.run(
        command.argv, env={**os.environ, **command.env}, capture_output=True, text=True, check=True
    ).stdout
    assert re.search(rf"^changed +{rival_bench.CHANGES}$", summary, re.MULTILINE), summary


def test_the_contender_adds_its_measures_and_marks(out: Path) -> None:
    def measuring(job: Job) -> Command:
        code = (
            f"{HOLD}; import json; time.sleep(0.5)\n"
            f"open({str(job.marks)!r}, 'w').write('idle\\n'); time.sleep(0.5)\n"
            f"open({str(job.measures)!r}, 'w')"
            ".write(json.dumps({'seconds': {'first_rows': 0.25}}))"
        )
        return Command(python(code))

    (record,) = bench(out, [fake("measuring", "", command=measuring)])["results"]
    assert record["outcome"] == "done"
    assert record["seconds"]["first_rows"] == 0.25
    assert record["seconds"]["total"] >= 1
    assert record["memory_gb"]["idle"] > 0.35


def test_a_contender_can_name_the_pids_to_watch(out: Path) -> None:
    def inside(job: Job) -> Command:
        # The parent plays VS Code and holds 400 MB; the child plays the engine and holds little.
        child = "import time; time.sleep(1)"
        code = (
            f"{HOLD}; import subprocess, sys\n"
            f"engine = subprocess.Popen([sys.executable, '-c', {child!r}])\n"
            f"open({str(job.pids)!r}, 'w').write(f'{{engine.pid}}\\n'); engine.wait()"
        )
        return Command(python(code), watch="pids")

    (record,) = bench(out, [fake("inside", "", command=inside)], "--ceiling-gb", "0.2")["results"]
    assert record["outcome"] == "done"
    assert 0 < record["peak_gb"] < 0.2


def test_rivals_choose_the_tables(out: Path) -> None:
    contenders = [
        fake("compare", "pass"),
        fake("open", "pass", table="open"),
        fake("wrangler", "pass", table="open", rival="datawrangler", tool="Data Wrangler"),
    ]
    chosen = bench(out, contenders, "--rivals", "datawrangler")["results"]
    assert [r["contender"] for r in chosen] == ["open", "wrangler"]
    every = bench(out, contenders)["results"]
    assert [r["contender"] for r in every] == ["compare", "open", "wrangler"]


def test_a_record_has_the_label_of_its_contender_or_its_tool(out: Path) -> None:
    every = bench(out, [fake("named", "pass", label="Captain Grid, named"), fake("plain", "pass")])
    assert [r["label"] for r in every["results"]] == ["Captain Grid, named", "Captain Grid"]


def test_each_result_prints_the_measures_the_table_shows(
    out: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    def measuring(job: Job) -> Command:
        measures = {"first_rows": 1.25, "last_row_drag": 0.5, "last_row_end": 0.75}
        written = json.dumps({"seconds": measures})
        return Command(python(f"open({str(job.measures)!r}, 'w').write({written!r})"))

    bench(out, [fake("measuring", "", table="open", command=measuring)])
    (line,) = [said for said in capsys.readouterr().out.splitlines() if "measuring" in said]
    assert "first_rows 1.25 s  last_row_drag 0.50 s  last_row_end 0.75 s" in line


def test_a_host_run_warns_before_the_first_window_opens(
    out: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(rival_bench, "WARN_SECONDS", 0)
    said: list[str] = []

    def setup(host: bool) -> None:
        said.append(capsys.readouterr().out)

    windowed = fake("windowed", "pass", windows=True, setup=setup)
    bench(out, [windowed, fake("quick", "pass")], "--host")
    assert len(said) == 1
    assert "opens VS Code windows on this screen and takes the focus" in said[0]


def test_a_run_off_the_host_does_not_warn(out: Path, capsys: pytest.CaptureFixture[str]) -> None:
    bench(out, [fake("windowed", "pass", windows=True)])
    assert "takes the focus" not in capsys.readouterr().out


def test_a_setup_runs_once_before_the_first_job(out: Path) -> None:
    calls: list[bool] = []
    readied = fake("readied", "pass", setup=calls.append)
    results = bench(out, [readied], "--sizes", f"{ROWS},{ROWS * 2}")["results"]
    assert calls == [False]
    assert [r["outcome"] for r in results] == ["done", "done"]


def test_a_failed_setup_skips_that_contender_only(out: Path) -> None:
    def setup(host: bool) -> None:
        raise RuntimeError("no VS Code here")

    results = bench(out, [fake("unready", "pass", setup=setup), fake("quick", "pass")])["results"]
    assert [(r["contender"], r["outcome"], r["note"]) for r in results] == [
        ("unready", "skipped", "skipped: setup failed: no VS Code here"),
        ("quick", "done", None),
    ]


def test_the_benchmark_pair_has_the_same_columns_and_few_changes(out: Path) -> None:
    """Only the changed cells differ (spec story 31): a rival's report stays small."""
    headless = next(c for c in rival_bench.CONTENDERS if c.name == "captain-grid-headless-compare")
    folder = rival_bench.main(
        ["--out", str(out), "--sizes", str(ROWS), "--seconds", "60"], contenders=[headless]
    )
    shown = (folder / "jobs" / f"{headless.name}-csv-{ROWS}" / "stdout.log").read_text()
    assert "columns    0 added, 0 removed" in shown
    changed = next(line for line in shown.splitlines() if line.startswith("changed"))
    assert 0 < int(changed.split()[1]) <= rival_bench.CHANGES


@pytest.fixture
def fake_bcomp(tmp_path: Path) -> Path:
    """A `bcomp` that writes the report and the log as Beyond Compare does, with the trial
    banner on the first line of the log, and starts a `BCompare` process that is not its child."""
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    (bin_ / "BCompare").symlink_to("/bin/sleep")
    bcomp = bin_ / "bcomp"
    bcomp.write_text(
        f"#!{sys.executable}\n"
        "import subprocess, sys, time\n"
        "log = sys.argv[-1]\n"
        "open(log, 'w').write('*** Evaluation of Beyond Compare 5 -- 30 days left ***\\n')\n"
        f"worker = subprocess.Popen(['{bin_ / 'BCompare'}', '30'], start_new_session=True)\n"
        "time.sleep(1)\n"
        "if len(sys.argv) == 7: open(sys.argv[5], 'w').write('100 rows differ')\n"
        "worker.terminate()\n"
    )
    bcomp.chmod(0o755)
    return bcomp


def test_beyond_compare_that_is_not_installed_is_skipped(out: Path) -> None:
    absent = rival_bench.beyond_compare(find=lambda: None)
    (record,) = bench(out, [absent])["results"]
    assert (record["tool"], record["outcome"], record["note"]) == (
        "Beyond Compare",
        "skipped",
        "skipped: Beyond Compare not found",
    )


def test_beyond_compare_in_the_docker_run_is_skipped(
    out: Path, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("RIVAL_IMAGE", str(tmp_path))
    in_docker = rival_bench.beyond_compare(find=lambda: None)
    (record,) = bench(out, [in_docker])["results"]
    assert (record["outcome"], record["note"]) == (
        "skipped",
        "skipped: Beyond Compare runs only on the host, not with DOCKER=1",
    )


def test_beyond_compare_runs_the_table_report_and_names_its_process(
    out: Path, fake_bcomp: Path
) -> None:
    present = rival_bench.beyond_compare(find=lambda: fake_bcomp)
    folder = rival_bench.main(
        ["--out", str(out), "--sizes", str(ROWS), "--seconds", "30"], contenders=[present]
    )
    results = json.loads((folder / rival_bench.RESULTS).read_text())
    (record,) = results["results"]
    assert (record["contender"], record["table"], record["format"]) == (
        "beyondcompare-compare",
        "compare",
        "csv",
    )
    assert record["outcome"] == "done"
    assert set(results["run"]["versions"]) == {"Beyond Compare", "Beyond Compare licence"}
    assert results["run"]["versions"]["Beyond Compare licence"] == "trial"
    job = folder / "jobs" / f"beyondcompare-compare-csv-{ROWS}"
    assert (job / "report.txt").read_text() == "100 rows differ"
    assert len((job / "pids").read_text().split()) == 1  # the work process, found


def test_the_tab_compare_is_the_second_captain_grid_row_of_the_compare_table(
    tmp_path: Path,
) -> None:
    """The real tab opened on the csv pair, beside the headless row (spec story 30)."""
    names = [c.name for c in rival_bench.CONTENDERS if c.table == "compare"]
    assert names == [
        "captain-grid-headless-compare",
        "captain-grid-tab-compare",
        "beyondcompare-compare",
    ]
    tab = next(c for c in rival_bench.CONTENDERS if c.name == "captain-grid-tab-compare")
    assert (tab.tool, tab.rival, tab.formats, tab.largest, tab.windows) == (
        "Captain Grid",
        None,
        ("csv",),
        None,
        True,
    )

    # The command is one Playwright run of the spec's compare task, watched by pid.
    a, b = tmp_path / "a.csv", tmp_path / "b.csv"
    a.write_text("id,x\n1,2\n")
    b.write_text("id,x\n1,3\n")
    folder = tmp_path / "job"
    folder.mkdir()
    job = Job(ROWS, "csv", a, b, folder, tmp_path / "cache", 60.0, True)
    command = tab.command(job)
    assert command.watch == "pids"
    shown = json.loads((folder / "job.json").read_text())
    assert (shown["tool"], shown["task"], shown["left"], shown["right"]) == (
        "captain-grid",
        "compare",
        str(a),
        str(b),
    )


def test_a_rival_does_not_scroll_above_the_scroll_rows(out: Path) -> None:
    scrolls: dict[str, bool] = {}

    def opening(name: str) -> Callable[[Job], Command]:
        def command(job: Job) -> Command:
            scrolls[name] = job.scroll
            return Command(python("pass"))

        return command

    contenders = [
        fake("grid", "", table="open", scrolls=True, command=opening("grid")),
        fake(
            "wrangler",
            "",
            table="open",
            scrolls=True,
            rival="datawrangler",
            command=opening("wrangler"),
        ),
        fake("warm", "", table="open", rival="datawrangler", command=opening("warm")),
    ]
    run = bench(out, contenders, "--rival-scroll-rows", str(ROWS - 1))
    assert scrolls == {"grid": True, "wrangler": False, "warm": True}
    assert [r.get("scroll") for r in run["results"]] == [True, False, None]
    assert run["run"]["limits"]["rival_scroll_rows"] == ROWS - 1
    bench(out, contenders, "--rival-scroll-rows", str(ROWS))
    assert scrolls == {"grid": True, "wrangler": True, "warm": True}
