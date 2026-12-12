"""`docs/benchmarks.md`, the page of the [[rival benchmark]] (ADR-0119): the method prose must
keep the two table markers that publish writes between, and must show the Beyond Compare
script exactly as the runner gives it, so that the page cannot drift from the code."""

import rival_bench
from rival_bench_publish import DOCS, PAGE

PAGE_TEXT = (DOCS / PAGE).read_text()


def test_the_page_shows_the_beyond_compare_script_the_runner_runs() -> None:
    script = rival_bench.BCOMPARE_SCRIPT.read_text().rstrip("\n")
    assert f"```\n{script}\n```" in PAGE_TEXT


def test_the_page_keeps_the_markers_publish_writes_between() -> None:
    for table in ("open", "compare"):
        assert PAGE_TEXT.count(f"<!-- rival-bench:{table} -->\n") == 1
        assert PAGE_TEXT.count(f"\n<!-- /rival-bench:{table} -->") == 1


def test_the_page_names_the_rerun_command_and_the_end_keys() -> None:
    assert "make rival-bench HOST=1" in PAGE_TEXT
    assert "make rival-bench-publish RUN=" in PAGE_TEXT
    # The keys that the spec presses (e2e/rival-bench.spec.ts: TO_END, and Data Wrangler's end).
    assert "End on macOS and Ctrl+End" in PAGE_TEXT
    assert "Ctrl+End on each system" in PAGE_TEXT
