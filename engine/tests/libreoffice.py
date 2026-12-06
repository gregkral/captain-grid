"""The [[specimen]]s LibreOffice saves, remade from their committed source.

CI has no LibreOffice, so these are made on a machine that has one and
committed with their sidecars; ``make libreoffice-specimens`` runs this to make
them again, and adding a line to ``MADE`` extends the set. Each is
``specimens/libreoffice/orders.fods`` opened by a headless ``soffice`` and saved
in one format: a workbook, the csv exports of the same sheet in three encodings
by three delimiters, a legacy ``.xls``, an ``.ods``, a ``.tsv``, and a
macro-enabled ``.xlsm``.

Every sidecar's origin is written here, LibreOffice's version and the exact
conversion in it, and its reading approved as ``make specimen-approve`` would; an
``expected_failure`` a person added is kept. So a remade set is a diff in git,
of the files and of what they read as.

LibreOffice runs in a profile of its own, made afresh with an en-US locale: it
exports a number as it shows it, and on a machine whose locale writes a decimal
comma it would otherwise write ``10,25``.
"""

import os
import platform
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import specimen
from specimen import SPECIMENS

HERE = SPECIMENS / "libreoffice"
"""Where the LibreOffice specimens, and their source, live."""

SOURCE = HERE / "orders.fods"
"""The table every one of them holds, as flat OpenDocument: text a person reviews."""

GROUP = "libreoffice-orders"
"""The ``agrees_with`` of the specimens whose text readings must be the same."""

APART_FROM = ["row with nothing stored"]
"""The group's ``agrees_apart_from``: a workbook has no empty row where a csv export has one."""

CSV_WRITTEN = {"width": 8, "missing": ["vvvvvvvv", "vvvvvvvv", "--------", "vvvvvvvv"]}
"""A csv's ``written``: ``SOURCE``'s rows, every cell written but the empty row's, which is a
line of delimiters."""

WORKBOOK_WRITTEN = {"width": 8, "missing": ["vvvvvvvv", "vvvvvvvv", "vvvvvvvv"]}
"""A workbook's ``written``: LibreOffice stores no cell of the empty row, so it is not in the
file (ADR-0014, ADR-0017), and ``DIVERGENCES`` settles the row it is apart from a csv by."""

MACOS_SOFFICE = Path("/Applications/LibreOffice.app/Contents/MacOS/soffice")
"""Where LibreOffice's installer puts ``soffice`` on macOS, off the path."""

LOCALE = """<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
  <item oor:path="/org.openoffice.Setup/L10N">
    <prop oor:name="ooSetupSystemLocale" oor:op="fuse"><value>en-US</value></prop>
  </item>
</oor:items>
"""
"""The one setting the profile LibreOffice runs in is given."""


@dataclass(frozen=True)
class Made:
    """One specimen: its name, the ``--convert-to`` that saves it, and why it is here."""

    name: str
    convert_to: str
    why: str
    agrees: bool = True
    """Whether its text reading is held to be the others' (``GROUP``)."""
    written: dict[str, Any] = field(default_factory=lambda: WORKBOOK_WRITTEN)
    """The sidecar's ``written``: which cells of ``SOURCE`` the file holds, and which are empty."""
    encoding: str | None = None
    """For a csv, the encoding it is saved in, as the reader names what it detects."""
    delimiter: str | None = None
    """For a csv, the delimiter it is split by."""


CSV_FILTER = "Text - txt - csv (StarCalc)"
"""LibreOffice's csv export filter, which takes its options after a colon."""

ENCODINGS = {
    "utf8": ("76", "UTF-8", "utf-8"),
    "cp1252": ("1", "Windows-1252", "windows-1252"),
    "utf16": ("65535", "UTF-16", "utf-16"),
}
"""The csv encodings, by the name in a file's name: LibreOffice's number for it, its name, and
the reader's."""

DELIMITERS = {"comma": ("44", "commas"), "semicolon": ("59", "semicolons"), "tab": ("9", "tabs")}
"""The csv delimiters, by the name in a file's name: its character code, and its name."""


def _csv(encoding: str, delimiter: str) -> Made:
    charset, encoding_name, read_as = ENCODINGS[encoding]
    code, delimiter_name = DELIMITERS[delimiter]
    return Made(
        f"orders-{encoding}-{delimiter}.csv",
        f"csv:{CSV_FILTER}:{code},34,{charset}",
        f"LibreOffice's csv export in {encoding_name}, split by {delimiter_name}: "
        "reads as the workbook it was exported from does, the formula as its value.",
        written=CSV_WRITTEN,
        encoding=read_as,
        delimiter=chr(int(code)),
    )


MADE = (
    Made(
        "orders.xlsx",
        "xlsx:Calc Office Open XML",
        "A workbook LibreOffice saved, not one a library wrote: text, numbers, dates, "
        "formulas saved with their values, and an empty row between two orders.",
    ),
    Made(
        "orders.xls",
        "xls:MS Excel 97",
        "A legacy workbook, saved from the same sheet as the workbook: reads as it does, "
        "the empty row gone as it is from the workbook (ADR-0017).",
    ),
    Made(
        "orders.ods",
        "ods:calc8",
        "LibreOffice's own format, saved from the same sheet as the workbook: reads as it "
        "does, the empty row gone, and each date the day it stores, without the workbook's "
        "midnight (ADR-0017).",
    ),
    *(_csv(encoding, delimiter) for encoding in ENCODINGS for delimiter in DELIMITERS),
    Made(
        "orders.tsv",
        f"tsv:{CSV_FILTER}:9,34,76",
        "LibreOffice's tab-split export in UTF-8, saved as a .tsv: read as a csv, its tab "
        "detected, as the .csv of the same export is.",
        written=CSV_WRITTEN,
        encoding="utf-8",
        delimiter="\t",
    ),
    Made(
        "orders.xlsm",
        "xlsm:Calc MS Excel 2007 VBA XML",
        "A macro-enabled workbook, saved from the same sheet as the workbook: reads as it "
        "does, the empty row gone as it is from the workbook (ADR-0017).",
    ),
)
"""Every LibreOffice specimen, in the order they are made."""


def soffice() -> str:
    """The ``soffice`` to run: ``$SOFFICE``, else the one on the path, else macOS's."""
    found = os.environ.get("SOFFICE") or shutil.which("soffice")
    if found:
        return found
    if MACOS_SOFFICE.is_file():
        return str(MACOS_SOFFICE)
    raise SystemExit("No soffice: install LibreOffice, or set SOFFICE to its soffice.")


def version(program: str) -> str:
    """LibreOffice's version, and the system it ran on: ``26.8.0.3 (macOS)``."""
    said = subprocess.run([program, "--version"], capture_output=True, text=True, check=True)
    number = said.stdout.split()[1]
    return f"{number} ({'macOS' if platform.system() == 'Darwin' else platform.system()})"


def how_made(made_as: Made) -> str:
    """How a specimen was made, as its sidecar says it."""
    return (
        f"soffice --headless --convert-to '{made_as.convert_to}' {SOURCE.name}, "
        "in a fresh profile with an en-US locale (engine/tests/libreoffice.py)"
    )


def origin(made_as: Made, at_version: str) -> dict[str, str]:
    """A specimen's sidecar's origin, made by LibreOffice ``at_version``."""
    return {
        "producer": "LibreOffice",
        "version": at_version,
        "made": how_made(made_as),
        "license": "MIT, as TabDiff",
        "why": made_as.why,
    }


def sidecar(made_as: Made, at_version: str, path: Path) -> dict[str, Any]:
    """A specimen's sidecar before its reading is approved, keeping any expected failure the
    one at ``path`` has."""
    kept = specimen.load(path) if path.is_file() else {}
    return {
        "origin": origin(made_as, at_version),
        **({"agrees_with": GROUP, "agrees_apart_from": APART_FROM} if made_as.agrees else {}),
        "written": made_as.written,
        **({"expected_failure": kept["expected_failure"]} if "expected_failure" in kept else {}),
    }


def convert(program: str, profile: Path, made_as: Made, into: Path) -> Path:
    """``SOURCE`` saved as ``made_as`` into ``into``, under its specimen name."""
    out = into / made_as.name
    out.mkdir()
    subprocess.run(
        [
            program,
            f"-env:UserInstallation={profile.as_uri()}",
            "--headless",
            "--convert-to",
            made_as.convert_to,
            "--outdir",
            str(out),
            str(SOURCE),
        ],
        check=True,
        capture_output=True,
    )
    (saved,) = out.iterdir()
    return saved


def main() -> int:
    program = soffice()
    at_version = version(program)
    with tempfile.TemporaryDirectory() as scratch:
        work = Path(scratch)
        profile = work / "profile"
        (profile / "user").mkdir(parents=True)
        (profile / "user" / "registrymodifications.xcu").write_text(LOCALE, encoding="utf-8")
        for made_as in MADE:
            saved = convert(program, profile, made_as, work)
            shutil.copyfile(saved, HERE / made_as.name)
            path = specimen.sidecar_of(HERE / made_as.name)
            path.write_text(specimen.dumps(sidecar(made_as, at_version, path)), encoding="utf-8")
            specimen.approve(path)
            print(f"made and approved {made_as.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
