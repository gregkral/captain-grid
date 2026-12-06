"""The LibreOffice [[specimen]]s are the ones ``libreoffice.py`` makes, and read as they were saved.

The specimen suite holds each to the invariants, to its approved reading and to
the rest of its group. What is left is what that cannot see: that the committed
set is the one the script would remake, each sidecar saying how; that a csv is
detected in the encoding and delimiter it was saved in; and that the workbook
and its exports need the one divergence their group names.
"""

import shutil
import zipfile
from collections.abc import Iterator
from pathlib import Path

import libreoffice
import polars as pl
import pytest
import specimen
from examine import DIVERGENCES, Compared, Viewed, assert_same_reading, examine
from libreoffice import HERE, MADE, SOURCE

from captain_grid_engine import cache
from captain_grid_engine.column_types import DATE
from captain_grid_engine.compare import compare
from captain_grid_engine.profile import Profile
from captain_grid_engine.proposal import propose_key
from captain_grid_engine.reader import EXACT_NUMBERS, read_table


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No converted parquet outlives a test, so each specimen is read from scratch."""
    cache.discard()
    yield
    cache.discard()


def test_the_committed_set_is_the_one_the_script_makes() -> None:
    committed = sorted(specimen.specimen_of(sidecar).name for sidecar in specimen.sidecars(HERE))
    assert committed == sorted(made.name for made in MADE)
    assert SOURCE.is_file()


@pytest.mark.parametrize("made", MADE, ids=lambda made: made.name)
def test_each_sidecar_says_it_was_made_as_the_script_makes_it(made: libreoffice.Made) -> None:
    given = specimen.load(specimen.sidecar_of(HERE / made.name))
    at_version = given["origin"]["version"]

    assert given["origin"] == libreoffice.origin(made, at_version)
    assert at_version.split()[0].replace(".", "").isdigit()
    assert {key: given.get(key) for key in ("agrees_with", "agrees_apart_from", "written")} == {
        "agrees_with": libreoffice.GROUP if made.agrees else None,
        "agrees_apart_from": libreoffice.APART_FROM if made.agrees else None,
        "written": made.written,
    }


CSVS = [made for made in MADE if made.encoding is not None]


@pytest.mark.parametrize("made", CSVS, ids=lambda made: made.name)
def test_a_csv_is_read_in_the_encoding_and_by_the_delimiter_it_was_saved_in(
    made: libreoffice.Made,
) -> None:
    compared = examine(HERE / made.name).compared

    assert isinstance(compared, Compared)
    assert compared.table.described.encoding == made.encoding
    assert compared.table.described.delimiter == made.delimiter


def test_the_workbooks_and_their_exports_agree_only_apart_from_the_empty_row() -> None:
    """The one row ADR-0017 costs, met in a real file: the group says so, and needs to."""
    group = [examine(HERE / made.name) for made in MADE if made.agrees]

    with pytest.raises(AssertionError, match="reads differently"):
        assert_same_reading(group)
    assert_same_reading(group, rows=libreoffice.APART_FROM)


SAVED_ALSO_AS = ["orders.xls", "orders.xlsm", "orders.ods"]
"""The workbooks saved from the same sheet as ``orders.xlsx``, other than in its format: a legacy
one, a macro-enabled one and LibreOffice's own."""


@pytest.mark.parametrize("name", SAVED_ALSO_AS)
def test_another_workbook_reads_as_the_workbook_does_on_both_paths(name: str) -> None:
    """Past the text the group holds alike: the headers, the sheets, and the types a viewer sees."""
    other, workbook = examine(HERE / name), examine(HERE / "orders.xlsx")

    assert isinstance(other.compared, Compared) and isinstance(workbook.compared, Compared)
    assert other.compared.table.headers == workbook.compared.table.headers
    assert other.compared.table.described == workbook.compared.table.described
    assert isinstance(other.viewed, Viewed) and isinstance(workbook.viewed, Viewed)
    assert other.viewed.typed.equals(workbook.viewed.typed)


@pytest.mark.parametrize("name", SAVED_ALSO_AS)
def test_another_workbook_reads_as_the_workbook_does_when_numbers_are_read_exactly(
    monkeypatch: pytest.MonkeyPatch, name: str
) -> None:
    """ADR-0045's second read, as floats, is fastexcel's and not polars', so it is met in a
    real ``.xls``, ``.xlsm`` and ``.ods`` too, an ``.ods``'s dates the days it stores."""
    monkeypatch.setenv(EXACT_NUMBERS, "1")
    dated = DIVERGENCES["date"].normalised
    other, workbook = (
        read_table(HERE / each).frame.select(dated(pl.all())).collect()
        for each in (name, "orders.xlsx")
    )

    assert other.equals(workbook)


def test_a_macro_enabled_workbook_s_macros_are_not_read(tmp_path: Path) -> None:
    """LibreOffice saves no macros, so the ``.xlsm`` is given a project that is not one: were it
    read, let alone run, it would fail the read."""
    planted = tmp_path / "orders.xlsm"
    shutil.copyfile(HERE / "orders.xlsm", planted)
    with zipfile.ZipFile(planted, "a") as workbook:
        workbook.writestr("xl/vbaProject.bin", b"\xd0\xcf\x11\xe0 not a macro project")

    assert (
        read_table(planted).frame.collect().equals(read_table(HERE / "orders.xlsm").frame.collect())
    )


def test_libreoffice_s_own_format_reads_a_date_as_the_day_it_stores() -> None:
    """An ``.ods`` stores a date as a day and an ``.xlsx`` as an instant at midnight, and calamine
    says each as stored: the one divergence past the empty row, a date column on both paths."""
    ods, workbook = examine(HERE / "orders.ods"), examine(HERE / "orders.xlsx")

    assert isinstance(ods.compared, Compared) and isinstance(workbook.compared, Compared)
    assert ods.compared.text["ordered"].to_list() == ["2024-01-15", "2024-02-29", "1999-12-31"]
    assert workbook.compared.text["ordered"].to_list() == [
        "2024-01-15 00:00:00",
        "2024-02-29 00:00:00",
        "1999-12-31 00:00:00",
    ]
    at = ods.compared.table.columns.index("ordered")
    assert ods.compared.table.types is not None and ods.compared.table.types[at] == DATE
    assert isinstance(ods.viewed, Viewed)
    assert ods.viewed.columns[at].type == DATE


def test_an_ods_compared_with_its_workbook_differs_only_unimportantly_in_its_dates() -> None:
    """The divergence is ADR-0006's date and time formatting rule, which ships enabled: each date
    is an unimportant difference, and none is a change (ADR-0017)."""
    ods, workbook = read_table(HERE / "orders.ods"), read_table(HERE / "orders.xlsx")
    summary = compare(ods, workbook, propose_key(ods, workbook, Profile())).summary

    assert (summary.changed, summary.added, summary.removed) == (0, 0, 0)
    assert {
        key: (each.changed, each.minor) for key, each in summary.column_differences.items()
    } == {"ordered": (0, 3)}
