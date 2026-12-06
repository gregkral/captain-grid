"""An encrypted workbook is refused by name, and nothing that is not one is.

What a file is gets asked only once calamine has failed on it, so the tests
here are of files that fail, and of the two that must not be mistaken for them:
a legacy ``.xls``, which is a compound file too and reads, and a corrupt
``.xlsx``, which is not one and keeps calamine's sentence.
"""

import zipfile
from pathlib import Path

import pytest
from compound_fixtures import PASSWORD, RIGHTS_MANAGED, Tree, write_compound
from libreoffice import HERE as LIBREOFFICE
from vendored import HERE as VENDORED

from captain_grid_engine import encryption
from captain_grid_engine.errors import UNREADABLE_FILE, EngineError
from captain_grid_engine.reader import read_table, read_typed


def refusal(path: Path) -> EngineError:
    """The failure reading ``path`` ends in."""
    with pytest.raises(EngineError) as raised:
        read_table(path)
    return raised.value


@pytest.mark.parametrize("extension", [".xlsx", ".xlsm", ".xlsb"])
def test_a_rights_managed_workbook_says_it_has_a_sensitivity_label(
    tmp_path: Path, extension: str
) -> None:
    path = write_compound(tmp_path / f"labelled{extension}", RIGHTS_MANAGED)
    failure = refusal(path)

    assert failure.code == UNREADABLE_FILE
    assert failure.data["encryption"] == encryption.RIGHTS_MANAGEMENT
    assert f"labelled{extension}" in failure.message
    assert "sensitivity label" in failure.message
    assert "only Microsoft Office" in failure.message
    assert "copy the sheet into a new workbook" in failure.message
    assert "calamine" not in failure.message


def test_a_password_encrypted_workbook_says_how_to_take_the_password_off(tmp_path: Path) -> None:
    failure = refusal(write_compound(tmp_path / "locked.xlsx", PASSWORD))

    assert failure.code == UNREADABLE_FILE
    assert failure.data["encryption"] == encryption.PASSWORD
    assert "password" in failure.message
    assert "Encrypt with Password" in failure.message
    assert "save a copy" in failure.message


def test_an_encrypted_workbook_is_refused_to_the_viewer_too(tmp_path: Path) -> None:
    path = write_compound(tmp_path / "labelled.xlsx", RIGHTS_MANAGED)
    with pytest.raises(EngineError) as raised:
        read_typed(path)

    assert raised.value.data["encryption"] == encryption.RIGHTS_MANAGEMENT


def test_a_compound_file_with_no_encrypted_package_is_not_called_encrypted(
    tmp_path: Path,
) -> None:
    path = write_compound(tmp_path / "other.xlsx", {"Workbook": None})

    assert "encryption" not in refusal(path).data


def test_a_legacy_workbook_is_a_compound_file_and_still_reads(tmp_path: Path) -> None:
    """The ``.xls`` reads, so nothing asks; and asked, it is not encrypted."""
    assert read_table(LIBREOFFICE / "orders.xls").columns
    assert encryption.of(LIBREOFFICE / "orders.xls") is None


def test_a_corrupt_workbook_that_is_no_compound_file_keeps_its_message(tmp_path: Path) -> None:
    path = tmp_path / "impostor.xlsx"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("hello.txt", "not a workbook")
    failure = refusal(path)

    assert "encryption" not in failure.data
    assert failure.message.startswith("impostor.xlsx could not be read: ")
    assert "encrypt" not in failure.message


def test_a_compound_file_cut_short_is_not_called_encrypted(tmp_path: Path) -> None:
    whole = write_compound(tmp_path / "whole.xlsx", RIGHTS_MANAGED).read_bytes()
    cut = tmp_path / "cut.xlsx"
    cut.write_bytes(whole[:600])

    assert encryption.of(cut) is None
    assert refusal(cut).code == UNREADABLE_FILE


@pytest.mark.parametrize(
    ("tree", "kind"), [(RIGHTS_MANAGED, "rights_management"), (PASSWORD, "password")]
)
def test_a_version_4_compound_file_with_4096_byte_sectors_is_read(
    tmp_path: Path, tree: Tree, kind: str
) -> None:
    assert encryption.of(write_compound(tmp_path / "wide.xlsx", tree, shift=12)) == kind


def test_a_directory_past_the_headers_fat_list_is_found_down_the_difat(tmp_path: Path) -> None:
    """A workbook over about 7 MB has FAT sectors the header cannot list itself."""
    path = write_compound(tmp_path / "large.xlsx", RIGHTS_MANAGED, far=True)

    assert path.stat().st_size > 7_000_000
    assert encryption.of(path) == encryption.RIGHTS_MANAGEMENT


@pytest.mark.parametrize("name", ["protect.xlsx", "protected_passtika.xlsb"])
def test_a_real_password_encrypted_workbook_is_refused_as_one(name: str) -> None:
    """The vendored specimens, in both of Office's schemes. Their sidecars hold the sentence;
    this holds the kind the extension branches on."""
    path = VENDORED / "poi" / name

    assert encryption.of(path) == encryption.PASSWORD
    assert refusal(path).data["encryption"] == encryption.PASSWORD
