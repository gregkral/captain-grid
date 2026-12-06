"""Polars writes a workbook through xlsxwriter, which the managed environment must carry."""

import tomllib
from pathlib import Path

import polars as pl

ROOT = Path(__file__).resolve().parents[2]


def test_xlsxwriter_is_a_runtime_dependency_pinned_in_the_shipped_lock() -> None:
    project = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]
    assert any(line.startswith("xlsxwriter==") for line in project["dependencies"])
    lock = tomllib.loads((ROOT / "pylock.engine.toml").read_text())
    assert "xlsxwriter" in {package["name"] for package in lock["packages"]}


def test_polars_writes_a_workbook_that_it_reads_back(tmp_path: Path) -> None:
    path = tmp_path / "out.xlsx"
    frame = pl.DataFrame({"a": [1, 2], "b": ["x", "y"]})
    frame.write_excel(path)
    assert pl.read_excel(path).to_dict(as_series=False) == frame.to_dict(as_series=False)
