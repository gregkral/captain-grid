"""The vendored [[specimen]]s are the ones ``vendored.py`` takes, unchanged and licensed.

The specimen suite holds each to the invariants, to its approved reading and to
the rest of its group. What is left is what that cannot see: that the committed
set is the one the script would fetch, each file the bytes its source holds at
the pinned commit, each sidecar saying where from and why, the licenses
reproduced as each source requires, every producer the corpus is meant to
cover in it, every csv-spectrum case held to what csv-spectrum expects, the
INT96 timestamps read as timestamps, the binary workbook read as its ``.xlsx``
past its text, its numbers exact or not, and the whole inside its size budget.
"""

import polars as pl
import pytest
import specimen
from examine import Compared, Viewed, examine
from vendored import (
    BUDGET,
    CSV_SPECTRUM,
    EXCEL,
    EXCEL_MAC,
    GOOGLE_SHEETS,
    HERE,
    LIBREOFFICE,
    NUMBERS,
    SOURCES,
    TAKEN,
    Taken,
    digest,
    origin,
)

from captain_grid_engine.reader import EXACT_NUMBERS, read_table, read_typed


def test_the_committed_set_is_the_one_the_script_takes() -> None:
    committed = sorted(specimen.specimen_of(sidecar) for sidecar in specimen.sidecars(HERE))
    assert committed == sorted(taken.here for taken in TAKEN)


@pytest.mark.parametrize("taken", TAKEN, ids=lambda taken: f"{taken.source.name}/{taken.name}")
def test_each_file_is_its_source_s_unchanged_and_its_sidecar_says_so(taken: Taken) -> None:
    """The hash in the sidecar is of the bytes fetched; the one here is of the bytes committed."""
    given = specimen.load(specimen.sidecar_of(taken.here))

    assert given["origin"] == origin(taken, digest(taken.here))
    assert given.get("agrees_with") == taken.group
    said = given.get("expects", {})
    assert said.get("said_by") == (taken.expects and taken.expects.said_by)
    assert said.get("apart_from") == (taken.expects and taken.expects.apart_from)


def test_each_source_s_license_is_reproduced_beside_its_files() -> None:
    for source in SOURCES:
        for kept in source.kept:
            assert kept.is_file(), f"{source.name}'s {kept.name} is not beside its files"


def test_every_producer_the_corpus_is_meant_to_cover_is_in_it() -> None:
    covered = {taken.producer for taken in TAKEN}

    assert {EXCEL, EXCEL_MAC, NUMBERS, GOOGLE_SHEETS, LIBREOFFICE} <= covered


def test_every_csv_spectrum_case_is_held_to_the_reading_csv_spectrum_expects() -> None:
    """The specimen suite holds each to its ``expects``; here, that none is left without one."""
    cases = [taken for taken in TAKEN if taken.source == CSV_SPECTRUM]

    assert len(cases) == 12
    for taken in cases:
        said = specimen.load(specimen.sidecar_of(taken.here))["expects"]
        assert said["said_by"] == f"csv-spectrum's json/{taken.here.stem}.json"
        assert said["headers"], f"{taken.name} expects no headers"


INT96 = [taken for taken in TAKEN if taken.int96]


@pytest.mark.parametrize("taken", INT96, ids=lambda taken: taken.name)
def test_an_int96_timestamp_reads_as_a_timestamp(taken: Taken) -> None:
    schema = read_typed(taken.here).frame.collect_schema()

    for name in taken.int96:
        assert isinstance(schema[name], pl.Datetime), f"{taken.name}'s {name} is {schema[name]}"


def test_the_vendored_specimens_stay_inside_their_size_budget() -> None:
    size = sum(path.stat().st_size for path in HERE.rglob("*") if path.is_file())

    assert size < BUDGET, f"the vendored specimens are {size:,} bytes, past {BUDGET:,}"


BINARY = HERE / "calamine" / "date.xlsb"
"""The binary workbook, which LibreOffice cannot save: Excel's, of date.xlsx's table."""


def test_a_binary_workbook_reads_as_its_xlsx_does_on_both_paths() -> None:
    """Past the text the group holds alike: the headers, the sheets, and the types a viewer sees."""
    binary, workbook = examine(BINARY), examine(BINARY.with_suffix(".xlsx"))

    assert isinstance(binary.compared, Compared) and isinstance(workbook.compared, Compared)
    assert binary.compared.text.equals(workbook.compared.text)
    assert binary.compared.table.described == workbook.compared.table.described
    assert isinstance(binary.viewed, Viewed) and isinstance(workbook.viewed, Viewed)
    assert binary.viewed.typed.equals(workbook.viewed.typed)


def test_a_binary_workbook_reads_as_its_xlsx_does_when_numbers_are_read_exactly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ADR-0045's second read, as floats, is met in calamine's binary reader too."""
    monkeypatch.setenv(EXACT_NUMBERS, "1")
    binary, workbook = (read_table(each) for each in (BINARY, BINARY.with_suffix(".xlsx")))

    assert binary.frame.collect().equals(workbook.frame.collect())
