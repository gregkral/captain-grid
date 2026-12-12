"""Publishing a [[rival benchmark]] run, through its entry point: a results JSON goes in,
the copied JSON and the page's tables come out. The JSONs here are written by hand, so
that each outcome's cell is checked against a literal."""

import json
import os
from pathlib import Path

import pytest

import rival_bench_publish
from rival_bench_publish import publish

PAGE = """# Rival benchmarks

Prose that the developer wrote, before the tables.

<!-- rival-bench:open -->
OLD OPEN TABLE
<!-- /rival-bench:open -->

Prose between the tables.

<!-- rival-bench:compare -->
OLD COMPARE TABLE
<!-- /rival-bench:compare -->

Prose after the tables.
"""

MACHINE = {
    "model": "MacBook Air (Mac17,3)",
    "chip": "Apple M5",
    "ram_gb": 16.0,
    "os": "macOS 27.2.1",
}


LABELS = {
    "captain-grid-headless-compare": "Captain Grid, engine headless",
    "captain-grid-tab-compare": "Captain Grid, tab until the first differences",
    "beyondcompare-compare": "Beyond Compare, script",
    "captain-grid-tab-open-warm": "Captain Grid (warm open)",
}
"""The labels that the runner writes in the records (`Contender.label`)."""


def record(contender: str, outcome: str = "done", **fields: object) -> dict:
    tool = str(fields.get("tool", "Captain Grid"))
    base: dict = {
        "contender": contender,
        "tool": "Captain Grid",
        "label": LABELS.get(contender, tool),
        "table": "compare" if "compare" in contender else "open",
        "format": "csv",
        "rows": 100_000,
        "outcome": outcome,
        "seconds": {},
        "peak_gb": None,
        "memory_gb": {},
        "limit": None,
        "note": None,
    }
    if base["table"] == "open" and "warm" not in contender:
        base["scroll"] = True  # the runner's mark of an open that scrolls
    base.update(fields)
    return base


def results(*records: dict, place: str = "host") -> dict:
    return {
        "schema": 1,
        "run": {
            "date": "2026-12-12T12:09:58+08:00",
            "host": place == "host",
            "place": place,
            "machine": MACHINE,
            "versions": {"Captain Grid": "1.0.3 (7cbedde)", "Beyond Compare": "5.1.2"},
            "limits": {"seconds": 600.0, "ceiling_gb": 12.8},
        },
        "files": {"seed": 0, "rows": [100_000], "columns": 50, "changes": 100, "formats": ["csv"]},
        "results": list(records),
    }


@pytest.fixture
def docs(tmp_path: Path) -> Path:
    (tmp_path / "benchmarks.md").write_text(PAGE)
    return tmp_path


def run_of(tmp_path: Path, data: dict) -> Path:
    folder = tmp_path / "run" / "2026-12-12T12-09-58"
    folder.mkdir(parents=True)
    (folder / "results.json").write_text(json.dumps(data))
    return folder


def page(docs: Path) -> str:
    return (docs / "benchmarks.md").read_text()


def compare_rows(docs: Path) -> list[str]:
    """The table lines of the compare block, without the header."""
    block = (
        page(docs).split("<!-- rival-bench:compare -->")[1].split("<!-- /rival-bench:compare")[0]
    )
    return [line for line in block.splitlines() if line.startswith("|")][2:]


def test_the_json_is_copied_to_its_date_and_the_prose_outside_the_markers_stays(
    tmp_path: Path, docs: Path
) -> None:
    data = results(
        record(
            "captain-grid-headless-compare",
            seconds={"total": 2.46},
            peak_gb=0.258,
        )
    )
    publish(run_of(tmp_path, data), docs)

    assert json.loads((docs / "benchmarks" / "2026-12-12.json").read_text()) == data
    text = page(docs)
    assert "Prose that the developer wrote, before the tables." in text
    assert "Prose between the tables." in text
    assert "Prose after the tables." in text
    assert "OLD COMPARE TABLE" not in text
    assert compare_rows(docs) == ["| 100,000 | Captain Grid, engine headless | 2.5 s | 0.26 GB |"]


def open_rows(docs: Path) -> list[str]:
    block = page(docs).split("<!-- rival-bench:open -->")[1].split("<!-- /rival-bench:open")[0]
    return [line for line in block.splitlines() if line.startswith("|")][2:]


@pytest.mark.parametrize(
    ("fields", "cells"),
    [
        ({"outcome": "done", "seconds": {"total": 75.0}, "peak_gb": 2.5}, "1 min 15 s | 2.50 GB"),
        (
            {
                "outcome": "gave_up_time",
                "seconds": {"total": 600.0},
                "peak_gb": 3.0,
                "limit": {"seconds": 600.0},
            },
            "gave up after 10 min | 3.00 GB",
        ),
        (
            {"outcome": "gave_up_memory", "peak_gb": 12.9, "limit": {"gb": 12.8}},
            "stopped at 12.8 GB | 12.90 GB",
        ),
        ({"outcome": "crashed", "peak_gb": 0.1, "note": "no such column: id"}, "crashed | 0.10 GB"),
        (
            {"outcome": "skipped", "note": "skipped: Beyond Compare not found"},
            "skipped: Beyond Compare not found | -",
        ),
    ],
)
def test_each_outcome_of_the_compare_table_has_its_own_cell(
    tmp_path: Path, docs: Path, fields: dict, cells: str
) -> None:
    data = results(record("beyondcompare-compare", tool="Beyond Compare", **fields))
    publish(run_of(tmp_path, data), docs)
    assert compare_rows(docs) == [f"| 100,000 | Beyond Compare, script | {cells} |"]


def test_the_tab_compare_shows_the_time_to_the_first_differences(
    tmp_path: Path, docs: Path
) -> None:
    tab = record(
        "captain-grid-tab-compare",
        seconds={"total": 40.0, "first_differences": 12.34},
        peak_gb=1.0,
    )
    publish(run_of(tmp_path, results(tab)), docs)
    assert compare_rows(docs) == [
        "| 100,000 | Captain Grid, tab until the first differences | 12.3 s | 1.00 GB |"
    ]


def test_the_tables_state_the_date_the_machine_and_the_versions(tmp_path: Path, docs: Path) -> None:
    publish(run_of(tmp_path, results(record("captain-grid-headless-compare", peak_gb=1.0))), docs)
    text = page(docs)
    assert "2026-12-12" in text
    assert "MacBook Air (Mac17,3), Apple M5, 16 GB RAM, macOS 27.2.1" in text
    assert "Captain Grid 1.0.3 (7cbedde), Beyond Compare 5.1.2" in text
    assert "seed 0, 50 columns, 100 changes" in text
    assert "10 min for each size, and stops at 12.8 GB" in text
    assert "not for the README" not in text


@pytest.mark.parametrize(
    ("place", "said"),
    [
        ("docker", "in the Docker VS Code, with DOCKER=1 (not for the README)"),
        ("local", "off the host and out of Docker (not for the README)"),
    ],
)
def test_a_run_off_the_host_says_where_it_was(
    tmp_path: Path, docs: Path, place: str, said: str
) -> None:
    data = results(record("captain-grid-headless-compare", peak_gb=1.0), place=place)
    publish(run_of(tmp_path, data), docs)
    assert f"Run {said} on 2026-12-12" in page(docs)


def test_the_open_table_has_a_cell_for_each_measure(tmp_path: Path, docs: Path) -> None:
    cold = record(
        "captain-grid-tab-open",
        seconds={"total": 90.0, "first_rows": 1.5, "last_row_drag": 0.25, "last_row_end": 2.0},
        peak_gb=0.9,
        memory_gb={"idle": 0.4},
    )
    publish(run_of(tmp_path, results(cold)), docs)
    assert open_rows(docs) == [
        "| csv | 100,000 | Captain Grid | 1.5 s | 0.90 GB | 0.40 GB | 0.2 s | 2 s |"
    ]
    assert "| Format | Rows | Tool | First rows | Peak memory | Memory 10 s after |" in page(docs)
    assert "| Drag to the last row | The end key to the last row |" in page(docs)


def test_a_scroll_that_did_not_end_is_not_reached(tmp_path: Path, docs: Path) -> None:
    slow = record(
        "datawrangler-open",
        tool="Data Wrangler",
        outcome="gave_up_time",
        seconds={"total": 600.0, "first_rows": 20.0},
        peak_gb=6.0,
        memory_gb={"idle": 5.0},
        limit={"seconds": 600.0},
    )
    publish(run_of(tmp_path, results(slow)), docs)
    assert open_rows(docs) == [
        "| csv | 100,000 | Data Wrangler | 20 s | 6.00 GB | 5.00 GB "
        "| not reached in 10 min | not reached in 10 min |"
    ]


def test_a_stop_before_the_first_rows_shows_in_the_first_cell(tmp_path: Path, docs: Path) -> None:
    stopped = record(
        "datawrangler-open",
        tool="Data Wrangler",
        outcome="gave_up_memory",
        peak_gb=13.0,
        limit={"gb": 12.8},
    )
    publish(run_of(tmp_path, results(stopped)), docs)
    assert open_rows(docs) == [
        "| csv | 100,000 | Data Wrangler | stopped at 12.8 GB | 13.00 GB | - | - | - |"
    ]


def test_a_scroll_stopped_by_memory_after_the_first_rows_says_so(
    tmp_path: Path, docs: Path
) -> None:
    stopped = record(
        "datawrangler-open",
        tool="Data Wrangler",
        outcome="gave_up_memory",
        seconds={"first_rows": 3.0},
        peak_gb=13.0,
        limit={"gb": 12.8},
    )
    publish(run_of(tmp_path, results(stopped)), docs)
    assert open_rows(docs) == [
        "| csv | 100,000 | Data Wrangler | 3 s | 13.00 GB | - "
        "| stopped at 12.8 GB | stopped at 12.8 GB |"
    ]


def test_a_skipped_rival_shows_why_in_the_open_table(tmp_path: Path, docs: Path) -> None:
    absent = record(
        "datawrangler-open",
        tool="Data Wrangler",
        outcome="skipped",
        note="skipped: Data Wrangler not found",
    )
    publish(run_of(tmp_path, results(absent)), docs)
    assert open_rows(docs) == [
        "| csv | 100,000 | Data Wrangler | skipped: Data Wrangler not found | - | - | - | - |"
    ]


def test_each_row_has_its_records_label_in_the_order_of_the_run(tmp_path: Path, docs: Path) -> None:
    def tab(name: str, label: str) -> dict:
        return record(name, label=label, seconds={"first_rows": 1.0}, peak_gb=0.5)

    data = results(
        tab("captain-grid-tab-open", "Captain Grid"),
        tab("captain-grid-tab-open-warm", "Captain Grid (warm open)"),
        tab("datawrangler-open", "Data Wrangler"),
    )
    publish(run_of(tmp_path, data), docs)
    assert [row.split(" | ")[2] for row in open_rows(docs)] == [
        "Captain Grid",
        "Captain Grid (warm open)",
        "Data Wrangler",
    ]


def test_a_record_without_a_label_shows_its_tool(tmp_path: Path, docs: Path) -> None:
    plain = record("datawrangler-open", tool="Data Wrangler", seconds={"first_rows": 1.0})
    del plain["label"]
    publish(run_of(tmp_path, results(plain)), docs)
    assert open_rows(docs)[0].split(" | ")[2] == "Data Wrangler"


def test_rows_are_ordered_by_format_then_size(tmp_path: Path, docs: Path) -> None:
    def tab(form: str, rows: int) -> dict:
        return record("captain-grid-tab-open", format=form, rows=rows, seconds={"first_rows": 1.0})

    data = results(tab("parquet", 100), tab("csv", 1_000), tab("csv", 100))
    publish(run_of(tmp_path, data), docs)
    assert [row.split(" | ")[:2] for row in open_rows(docs)] == [
        ["| csv", "100"],
        ["| csv", "1,000"],
        ["| parquet", "100"],
    ]


def test_a_table_without_records_is_left_as_it_was(tmp_path: Path, docs: Path) -> None:
    publish(run_of(tmp_path, results(record("captain-grid-headless-compare", peak_gb=1.0))), docs)
    assert "OLD OPEN TABLE" in page(docs)
    assert "OLD COMPARE TABLE" not in page(docs)


def test_publishing_again_does_not_grow_the_page(tmp_path: Path, docs: Path) -> None:
    run = run_of(tmp_path, results(record("captain-grid-headless-compare", peak_gb=1.0)))
    publish(run, docs)
    once = page(docs)
    publish(run / "results.json", docs)
    assert page(docs) == once


def test_a_page_without_the_markers_is_not_changed(tmp_path: Path) -> None:
    (tmp_path / "benchmarks.md").write_text("# No markers\n")
    run = run_of(tmp_path, results(record("captain-grid-headless-compare", peak_gb=1.0)))
    with pytest.raises(SystemExit, match="rival-bench:compare"):
        publish(run, tmp_path)
    assert (tmp_path / "benchmarks.md").read_text() == "# No markers\n"
    assert not (tmp_path / "benchmarks").exists()


def test_the_command_publishes_a_run(
    tmp_path: Path, docs: Path, capsys: pytest.CaptureFixture
) -> None:
    run = run_of(tmp_path, results(record("captain-grid-headless-compare", peak_gb=1.0)))
    rival_bench_publish.main([str(run), "--docs", str(docs)])
    assert (docs / "benchmarks" / "2026-12-12.json").exists()
    assert "2026-12-12.json" in capsys.readouterr().out


def test_without_a_run_the_command_publishes_the_newest_run(
    tmp_path: Path, docs: Path, capsys: pytest.CaptureFixture
) -> None:
    older = run_of(tmp_path, results(record("captain-grid-headless-compare")))
    os.utime(older / "results.json", (1, 1))
    runs = older.parent
    # A Docker run names its folder in UTC, so the run written last can sort first.
    newer = runs / "2026-12-11T08-00-00"
    newer.mkdir()
    data = results(record("captain-grid-headless-compare"))
    data["run"]["date"] = "2026-12-13T08:00:00+08:00"
    (newer / "results.json").write_text(json.dumps(data))
    (runs / "files").mkdir()
    rival_bench_publish.main(["--docs", str(docs), "--runs", str(runs)])
    assert "2026-12-13.json" in capsys.readouterr().out


def test_without_a_run_and_with_no_run_folder_the_command_says_what_to_do(
    tmp_path: Path, docs: Path
) -> None:
    with pytest.raises(SystemExit, match="make rival-bench"):
        rival_bench_publish.main(["--docs", str(docs), "--runs", str(tmp_path / "none")])


def test_a_scroll_that_the_run_did_not_ask_for_says_so(tmp_path: Path, docs: Path) -> None:
    data = results(
        record(
            "datawrangler-open",
            tool="Data Wrangler",
            rows=1_000_000,
            scroll=False,
            seconds={"first_rows": 9.5},
        )
    )
    data["run"]["limits"]["rival_scroll_rows"] = 100_000
    publish(run_of(tmp_path, data), docs)
    assert "| not run over 100,000 rows | not run over 100,000 rows |" in page(docs)


def test_a_warm_open_has_no_scroll_cells(tmp_path: Path, docs: Path) -> None:
    warm = record("captain-grid-tab-open-warm", seconds={"first_rows": 1.4})
    publish(run_of(tmp_path, results(warm)), docs)
    assert "not reached" not in page(docs)
    assert "| - | - |" in page(docs)
