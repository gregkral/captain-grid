"""Data Wrangler in the [[rival benchmark]]: when it runs, what its job file says, and its versions.

No VS Code opens here. The spec's part (`e2e/rival-bench.spec.ts`) runs only in a real
window, under `make rival-bench RIVALS=datawrangler HOST=1`.
"""

import json
import sys
from pathlib import Path

import pandas
import pytest

import rival_bench
import rival_datawrangler
import rival_vscode
from rival_bench import Job

ROWS = 200


def data_wrangler() -> list[rival_bench.Contender]:
    return [c for c in rival_bench.CONTENDERS if c.rival == "datawrangler"]


@pytest.fixture
def vscode_here(monkeypatch: pytest.MonkeyPatch) -> None:
    """The rival benchmark's VS Code is found, as on the developer's Mac."""
    monkeypatch.setattr(rival_vscode, "missing", lambda host: None)


def test_data_wrangler_has_a_cold_and_a_warm_contender_of_the_open_table() -> None:
    assert [(c.name, c.table, c.formats) for c in data_wrangler()] == [
        ("datawrangler-open", "open", ("csv", "parquet")),
        ("datawrangler-open-warm", "open", ("csv", "parquet")),
    ]


def test_without_data_wrangler_in_vscode_the_run_records_skipped(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, vscode_here: None
) -> None:
    monkeypatch.setenv("VSCODE_EXTENSIONS", str(tmp_path / "extensions"))
    folder = rival_bench.main(
        ["--out", str(tmp_path), "--sizes", str(ROWS), "--rivals", "datawrangler"],
        contenders=data_wrangler(),
    )
    records = json.loads((folder / rival_bench.RESULTS).read_text())["results"]
    assert {(r["contender"], r["format"]) for r in records} == {
        ("datawrangler-open", "csv"),
        ("datawrangler-open", "parquet"),
        ("datawrangler-open-warm", "csv"),
        ("datawrangler-open-warm", "parquet"),
    }
    assert {(r["outcome"], r["note"]) for r in records} == {
        ("skipped", "skipped: Data Wrangler not found")
    }


def test_data_wrangler_in_the_users_vscode_can_run(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, vscode_here: None
) -> None:
    (tmp_path / "ms-toolsai.datawrangler-1.20.0").mkdir()
    monkeypatch.setenv("VSCODE_EXTENSIONS", str(tmp_path))
    assert rival_datawrangler.missing(host=True) is None


def test_the_pins_are_each_id_at_its_version() -> None:
    text = "# a comment\n\nms-toolsai.datawrangler@1.24.3\n  ms-python.python@2026.14.0\n"
    assert rival_datawrangler.pinned(text) == {
        "ms-toolsai.datawrangler": "1.24.3",
        "ms-python.python": "2026.14.0",
    }


def test_the_job_file_names_the_venvs_python_and_the_pinned_extensions(tmp_path: Path) -> None:
    (tmp_path / "a.csv").write_text("id,x\n1,2\n7,8\n")
    job = Job(ROWS, "csv", tmp_path / "a.csv", tmp_path / "b.csv", tmp_path, tmp_path, 60, True)
    command = data_wrangler()[0].command(job)
    assert command.watch == "pids"  # the kernel, not VS Code
    written = json.loads((tmp_path / "job.json").read_text())
    assert (written["tool"], written["task"], written["last_id"]) == ("datawrangler", "open", 7)
    assert written["python"] == str(rival_datawrangler.VENV / "bin" / "python")
    assert "ms-toolsai.datawrangler@1.24.3" in written["extensions"].split(",")


def test_the_versions_are_the_pins_and_what_the_venv_reports(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # This test's own Python, which has pandas, in place of the venv's.
    monkeypatch.setattr(rival_datawrangler, "python", lambda: Path(sys.executable))
    found = rival_datawrangler.versions()
    assert found["Data Wrangler"] == "1.24.3"
    assert found["Data Wrangler's Python"] == ".".join(map(str, sys.version_info[:3]))
    assert found["pandas"] == pandas.__version__
    # What the pins depend on is pinned in the same file, but a reader knows the three by name.
    assert "ms-python.debugpy" not in found


@pytest.fixture
def image(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """The rival image's folder (`e2e/container/rival.Dockerfile`), as the image sets it."""
    folder = tmp_path / "rival"
    (folder / "vsix").mkdir(parents=True)
    monkeypatch.setenv("RIVAL_IMAGE", str(folder))
    monkeypatch.setenv("VSCODE_EXTENSIONS", str(tmp_path / "none"))  # the image has no user
    return folder


def test_in_the_image_data_wrangler_runs_from_the_files_that_the_image_downloaded(
    image: Path, vscode_here: None
) -> None:
    assert rival_datawrangler.missing(host=False) == "Data Wrangler not found"
    (image / "vsix" / "ms-toolsai.datawrangler-1.24.3.vsix").write_text("")
    assert rival_datawrangler.missing(host=False) is None


def test_in_the_image_the_job_file_names_the_images_venv_and_vsix_files(
    tmp_path: Path, image: Path
) -> None:
    (tmp_path / "a.csv").write_text("id,x\n1,2\n7,8\n")
    job = Job(ROWS, "csv", tmp_path / "a.csv", tmp_path / "b.csv", tmp_path, tmp_path, 60, False)
    data_wrangler()[0].command(job)
    written = json.loads((tmp_path / "job.json").read_text())
    assert written["python"] == str(image / "venv" / "bin" / "python")
    assert written["vsix"] == str(image / "vsix")


def test_in_the_image_the_setup_does_not_make_the_venv_again(
    image: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(rival_vscode, "setup", lambda host: None)
    ran: list[list[str]] = []
    monkeypatch.setattr(rival_datawrangler.subprocess, "run", lambda argv, **_: ran.append(argv))
    rival_datawrangler.setup.__wrapped__(False)
    assert ran == []
