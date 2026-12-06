"""The [[specimen]]s taken from other projects' test files, fetched at a pinned commit.

Parquets and csvs from the public conformance sets: apache/parquet-testing
(Apache-2.0) for what polars will not write — INT96 timestamps, float16, the
delta and byte-stream-split encodings, a malformed dictionary, the legacy nested
layouts, the lz4 variants — and csv-spectrum (BSD-2-Clause), whose every case
comes with the reading it expects, held in its sidecar's ``expects``.

Workbooks from producers this project cannot run: Excel for Windows and for Mac
across versions, Numbers, Google Sheets, and the libraries and other
applications a workbook in the wild comes from. They are taken from calamine's
test files (MIT), whose regression files were each filed about a real
producer's workbook, and from Apache POI's ``test-data`` (Apache-2.0). About one
per producer and feature, chosen and not dumped: each ``Taken`` below says why
it is in the corpus.

SheetJS's ``test_files``, which the file-robustness spec first named beside
calamine's, is not taken from, not even a fork of it: GitHub has blocked the
repository since 2024-07-19, for private information. Apache POI's
``test-data`` stands in for it, under the same license.

``make vendored-specimens`` runs this. Each file is fetched from its
repository at the commit in ``SOURCES`` and committed unchanged, beside the
license files its source requires reproduced: fetched, or written where the
repository reproduces its license in no file of its own. Unchanged means as a
checkout of the repository writes it, which for csv-spectrum's ``_crlf`` cases
is CRLF where the stored blob is LF (``Taken.checkout_crlf``). Its sidecar's
origin says where it came from, down to a hash of its bytes, and why it was
chosen. Its reading is approved as ``make specimen-approve`` would approve it,
and an ``expected_failure`` a person added is kept. So a refetched set is a
diff in git, of the files and of what they read as, and adding a line to
``TAKEN`` extends it.
"""

import hashlib
import json
import sys
import urllib.request
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

import specimen
from specimen import SPECIMENS

HERE = SPECIMENS / "vendored"
"""Where the vendored specimens live, a directory to each source."""

BUDGET = 5_000_000
"""The bytes every vendored specimen shares, in plain git, the licenses and sidecars with
them: workbooks here, parquets and csvs beside them (the file-robustness spec)."""


@dataclass(frozen=True)
class Source:
    """A repository files are taken from, at the commit they are taken at."""

    name: str
    """The directory under ``HERE`` its files are kept in."""
    repository: str
    commit: str
    license: str
    notices: tuple[str, ...]
    """The files, by their path in the repository, that its license has reproduced with its
    files, kept beside them by their own names."""
    written: str | None = None
    """The license's text, where the repository reproduces it in no file of its own: written
    beside its files as ``LICENSE``."""

    @property
    def fetched(self) -> tuple[Path, ...]:
        """Where ``notices`` are kept, beside the files taken."""
        return tuple(HERE / self.name / PurePosixPath(notice).name for notice in self.notices)

    @property
    def written_to(self) -> Path:
        """Where ``written`` is kept, beside the files taken."""
        return HERE / self.name / "LICENSE"

    @property
    def kept(self) -> tuple[Path, ...]:
        """Every license file beside the files taken, fetched or written."""
        return self.fetched + ((self.written_to,) if self.written else ())

    def raw(self, path: str) -> str:
        """Where the bytes of ``path`` at ``commit`` are fetched from."""
        owner_and_name = self.repository.removeprefix("https://github.com/")
        return f"https://raw.githubusercontent.com/{owner_and_name}/{self.commit}/{path}"


CALAMINE = Source(
    "calamine",
    "https://github.com/tafia/calamine",
    "0af05f4f6030351e3b8a999ea0810c8618368776",
    "MIT",
    ("LICENSE-MIT.md",),
)
POI = Source(
    "poi",
    "https://github.com/apache/poi",
    "942d95d85b15d0dfdb3bc9ba1b4f273f277757c8",
    "Apache-2.0",
    ("legal/LICENSE", "legal/NOTICE"),
)
PARQUET_TESTING = Source(
    "parquet-testing",
    "https://github.com/apache/parquet-testing",
    "56653c437c8092f704a092d0d1d4e600124cd49f",
    "Apache-2.0",
    ("LICENSE.txt",),
)
CSV_SPECTRUM = Source(
    "csv-spectrum",
    "https://github.com/max-mapper/csv-spectrum",
    "d30e80f8b99d2eecb3778f1d7b9ed1cb425502ec",
    "BSD-2-Clause",
    (),
    written="""\
csv-spectrum (https://github.com/max-mapper/csv-spectrum) declares its license
in its package.json as BSD-2-Clause, and its author there as max ogden. The
repository holds no license file of its own, so the license's text is
reproduced here, as SPDX gives it, with that author as the holder. Its readme
says some of its csvs were taken from csvkit (MIT); none taken here has a name
among csvkit's examples.

Copyright (c) max ogden

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
""",
)
SOURCES = (CALAMINE, POI, PARQUET_TESTING, CSV_SPECTRUM)

LEGACY_LIST = (
    "polars reads a list in this legacy layout with its values lost, so the file is "
    "refused by name rather than misread"
)
"""The ``apart_from`` of each parquet storing a list in a legacy layout (ticket 24)."""

EXCEL = "Microsoft Excel for Windows"
EXCEL_MAC = "Microsoft Excel for Mac"
EXCEL_ONLINE = "Microsoft Excel Online"
GOOGLE_SHEETS = "Google Sheets"
NUMBERS = "Apple Numbers"
LIBREOFFICE = "LibreOffice"
OFFICE = "Microsoft Office"
"""A producer known only by an encryption header Office writes: which application, and on
which platform, the file does not say."""

UNRECORDED = "not recorded: it writes no document properties"
"""The version of a producer that says none."""

AS_GOOGLE_SHEETS = f"{UNRECORDED}; known by the workbook Google writes, as temperature.xlsx"
"""The version of every Google Sheets workbook but the first, which says how it is known."""

ENCRYPTED = "not recorded: its properties are inside the encryption; known as Office's by"
"""The start of an encrypted workbook's version, which goes on to name the header that says
Office wrote it."""


@dataclass(frozen=True)
class Expects:
    """The reading a specimen's source says it has: its sidecar's ``expects``."""

    said_by: str
    headers: tuple[str, ...] = ()
    rows: tuple[Any, ...] = ()
    """Each a list of a row's cells as text, or, for a single column, the cell itself: as
    a sidecar's reading holds them."""
    fetched_from: str | None = None
    """The file in the source that holds the headers and rows instead, as csv-spectrum's
    json does: an array of objects, one to a row, keyed by header."""
    apart_from: str | None = None
    """How the file is known not to read as said, in a sentence, where it does not."""


@dataclass(frozen=True)
class Taken:
    """One vendored specimen: where it is taken from, who wrote it, and why it is here."""

    source: Source
    path: str
    """Its path in ``source``'s repository."""
    producer: str
    version: str
    """The producer's version, as the file records it, or how the producer is known where it
    records none."""
    why: str
    group: str | None = None
    """The ``agrees_with`` of the specimens in the same directory whose text readings must
    be the same: one table, saved by more than one producer."""
    expects: Expects | None = None
    """The reading its source says it has, where the source says one."""
    int96: tuple[str, ...] = ()
    """Its INT96 columns, which must read as timestamps."""
    checkout_crlf: bool = False
    """Stored LF in the source's git and written CRLF by a checkout of it, as its
    ``.gitattributes`` says: committed here as the checkout writes it."""

    @property
    def name(self) -> str:
        return PurePosixPath(self.path).name

    @property
    def here(self) -> Path:
        return HERE / self.source.name / self.name


TAKEN = (
    Taken(
        CALAMINE,
        "tests/temperature.xlsx",
        GOOGLE_SHEETS,
        f"{UNRECORDED}; known by the workbook Google writes, `xmlns:mx`, "
        '`state="visible"` on every sheet and an empty `<definedNames/>` and `<calcPr/>`',
        "A workbook Google Sheets exported: no document properties, Google's own styles, and "
        "a drawing part on a sheet with no drawing. It holds the table of "
        "temperature-in-middle.xlsx and temperature-table.xlsx, and reads as they do.",
        group="temperature",
    ),
    Taken(
        CALAMINE,
        "tests/temperature-in-middle.xlsx",
        NUMBERS,
        "not recorded: its document properties are empty; known by what Numbers writes, "
        "Helvetica Neue, no gridlines, and the table drawn in a frame of styled empty cells",
        "A table exported from Numbers, set off from A1 in a frame of styled empty cells as "
        "Numbers draws one: the empty rows and columns fall away and it reads as the same "
        "table saved by Google Sheets and by Excel.",
        group="temperature",
    ),
    Taken(
        CALAMINE,
        "tests/temperature-table.xlsx",
        EXCEL,
        "AppVersion 16.0300 (Excel 2016 or later)",
        "The same table as an Excel table, a ListObject with its own part, and a second "
        "table on a second sheet: reads as the plain range the other two save it as.",
        group="temperature",
    ),
    Taken(
        CALAMINE,
        "tests/issue_261.xlsx",
        "SpreadsheetGear",
        "8.7.17.102, in workbook.xml's fileVersion",
        "calamine issue 261: a .NET library's workbook whose cells have no `r` attribute, so "
        "each cell's place is only its order in the row. It reads as Excel Online's resave of "
        "it, issue_261_fixed_by_excel.xlsx.",
        group="issue-261",
    ),
    Taken(
        CALAMINE,
        "tests/issue_261_fixed_by_excel.xlsx",
        EXCEL_ONLINE,
        "AppVersion 16.0300",
        "issue_261.xlsx opened and saved again by Excel Online, which writes every cell's "
        "reference: the same table from a second producer, with a date and blank cells in it.",
        group="issue-261",
    ),
    Taken(
        CALAMINE,
        "tests/date.xlsx",
        LIBREOFFICE,
        "7.4.7.2 (Linux)",
        "Dates and a duration, `[hh]:mm:ss`, in the 1900 date system: the twin of "
        "date_1904.xlsx, which holds the same table in the 1904 system.",
        group="date-systems",
    ),
    Taken(
        CALAMINE,
        "tests/date_1904.xlsx",
        LIBREOFFICE,
        "7.3.7.2 (Linux)",
        "The 1904 date system, which Excel for Mac used by default: the same dates as "
        "date.xlsx stored four years and a day fewer, which must read as the same dates.",
        group="date-systems",
    ),
    Taken(
        CALAMINE,
        "tests/date.xlsb",
        EXCEL,
        "AppVersion 16.0300 (Excel 2016 or later), its sheets headed in Russian",
        "A binary workbook, which LibreOffice reads and cannot save: date.xlsx's dates, "
        "duration and whole numbers in the 1900 date system, stored as records rather than "
        "xml, which must read as date.xlsx does.",
        group="date-systems",
    ),
    Taken(
        CALAMINE,
        "tests/any_sheets.xlsx",
        EXCEL,
        "AppVersion 16.0300 (Excel 2016 or later), its sheets headed in Russian",
        "A visible, a hidden and a very hidden sheet and a chart sheet, the visible one's "
        "fourth row never written: the twin of any_sheets.xlsb.",
        group="any-sheets",
    ),
    Taken(
        CALAMINE,
        "tests/any_sheets.xlsb",
        EXCEL,
        "AppVersion 16.0300 (Excel 2016 or later), its sheets headed in Russian",
        "any_sheets.xlsx as a binary workbook: its row with nothing stored is gone, as "
        "ADR-0017 rules for the .xlsx, and every sheet, the chart's too, is offered.",
        group="any-sheets",
    ),
    Taken(
        CALAMINE,
        "tests/shared_formula_simple.xlsx",
        EXCEL_MAC,
        "AppVersion 16.0300",
        "Shared formulas, as Excel stores a formula filled down: one cell holds the formula "
        "and the rest point at it, and every cell reads as its cached value.",
    ),
    Taken(
        POI,
        "test-data/spreadsheet/TestShiftRowSharedFormula.xlsx",
        EXCEL,
        "AppVersion 15.0300 (Excel 2013)",
        "Shared formulas from Excel 2013 for Windows, a totals row filled across, over a table "
        "whose first column is blank but for the totals' label.",
    ),
    Taken(
        POI,
        "test-data/spreadsheet/48962.xlsx",
        EXCEL_MAC,
        "AppVersion 12.0000 (Excel 2008)",
        "A task list Excel 2008 for Mac saved in the 1904 date system, its due dates mixed "
        "with text, and a column of ones and zeros with booleans among them.",
    ),
    Taken(
        POI,
        "test-data/spreadsheet/66365.xlsx",
        GOOGLE_SHEETS,
        AS_GOOGLE_SHEETS,
        'An array formula Google Sheets saved with its cached text, `t="str"`: reads as the '
        "value, and its header as a second column called what the first is.",
    ),
    Taken(
        POI,
        "test-data/poifs/protect.xlsx",
        OFFICE,
        f"{ENCRYPTED} its Standard Encryption header, `EncryptionInfo` 3.2, as Office 2007 "
        "writes it",
        "A workbook Office encrypted with a password: a compound file, not a zip, which must "
        "be refused by name on both paths as encrypted, with how to take the password off.",
    ),
    Taken(
        POI,
        "test-data/spreadsheet/protected_passtika.xlsb",
        OFFICE,
        f"{ENCRYPTED} its Agile Encryption header, `EncryptionInfo` 4.4, as Office 2010 and "
        "later write it",
        "A binary workbook Office encrypted with a password, in the later scheme: refused by "
        "name on both paths as encrypted, as the `.xlsx` is.",
    ),
    Taken(
        CALAMINE,
        "tests/errors.xlsx",
        EXCEL,
        "AppVersion 12.0000 (Excel 2007)",
        "Every error Excel writes, `#DIV/0!` to `#N/A`, each a formula's cached error, in a "
        "sheet with nothing else in it.",
    ),
    Taken(
        CALAMINE,
        "tests/pictures_in_cell_and_over_cell.xlsx",
        EXCEL_MAC,
        "AppVersion 16.0300",
        "Pictures placed in cells, which Excel stores as `#VALUE!` errors with rich-value "
        "metadata, and one floating over the sheet: what a modern workbook of photos is.",
    ),
    Taken(
        CALAMINE,
        "tests/empty_sheet.xlsx",
        GOOGLE_SHEETS,
        AS_GOOGLE_SHEETS,
        "A first sheet with no cells stored at all, `<sheetData/>`, as Google Sheets exports "
        "an empty one: read as a table of no columns and no rows, as a sheet of missing cells is "
        "(ticket 20).",
    ),
    Taken(
        CALAMINE,
        "tests/has_x000D_.xlsx",
        EXCEL,
        "AppVersion 16.0300 (Excel 2016 or later)",
        "Excel's escape for a character XML cannot hold, `_x000D_` for a carriage return in a "
        "shared string, which reads as the character.",
    ),
    Taken(
        CALAMINE,
        "tests/rph.xlsx",
        LIBREOFFICE,
        "6.4.3.2 (Linux)",
        "Japanese text with its phonetic reading stored beside it, `<rPh>`, which is not part "
        "of the cell's text and must not be read as if it were.",
    ),
    Taken(
        CALAMINE,
        "tests/merged_range.xlsx",
        EXCEL,
        "AppVersion 16.0300 (Excel 2016 or later)",
        "A two-row header of merged cells over a table with a merged column: a merge's value "
        "is in its top-left cell and the cells it covers are stored empty, so read missing.",
    ),
    Taken(
        CALAMINE,
        "tests/inlineStr_with_value.xlsx",
        "Unknown, declaring Microsoft Excel",
        "AppVersion 12.0000, company Blueprint Software Systems; Excel does not write inline "
        "strings, so not Excel itself",
        'calamine issue 633: inline strings, `t="inlineStr"`, each with a redundant `<v>` '
        "beside its text, as a tool writing a workbook without a string table does.",
    ),
    Taken(
        CALAMINE,
        "tests/strict_iso_paths.xlsx",
        EXCEL,
        "AppVersion 16.0300 (Excel 2016 or later)",
        "Saved as Strict Open XML, Excel's other xlsx: its elements and relationships in "
        "other namespaces from the ones every other workbook here uses, and a sheet of 75 rows.",
    ),
    Taken(
        CALAMINE,
        "tests/issue_174.xlsx",
        "Gnumeric",
        "AppVersion 1.1247 (1.12.47)",
        "A Gnumeric workbook that declares its sheet as the whole grid, `A1:XFD1048576`, and "
        "holds two rows: a real producer's case of the declared-range shape.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/alltypes_plain.parquet",
        "Apache Impala",
        "1.3.0-INTERNAL, in created_by",
        "A table of every primitive type as Impala wrote it: its timestamps INT96, its "
        "strings binary with no UTF8 annotation. The INT96 reads as a timestamp and the "
        "strings, being bytes, as hex (ADR-0042).",
        int96=("timestamp_col",),
    ),
    Taken(
        PARQUET_TESTING,
        "data/int96_from_spark.parquet",
        "Apache Spark",
        "3.4.3, with parquet-mr 1.13.1, in created_by and the footer's metadata",
        "INT96 timestamps as Spark writes them, at microseconds: two of them, 9999-12-31 and "
        "the year 290000, past what a timestamp at nanoseconds can hold. Refused by name, "
        "since polars would read both as 2262-04-11 (ticket 22).",
        expects=Expects(
            "int96_from_spark.md's microseconds since the epoch, read as UTC",
            ("a",),
            (
                "2024-01-01 20:34:56.123456",
                "2024-01-01 01:00:00.000000",
                "9999-12-31 03:00:00.000000",
                "2024-12-30 23:00:00.000000",
                None,
                "290000-12-30 23:00:00.000000",
            ),
            apart_from="polars reads INT96 at nanoseconds, where 9999-12-31 and the year "
            "290000 read as 2262-04-11, so the file is refused by name rather than misread",
        ),
    ),
    Taken(
        PARQUET_TESTING,
        "data/int96_timestamp_order.parquet",
        "parquet-java",
        "parquet-mr 1.18.0-SNAPSHOT, in created_by",
        "INT96 timestamps under the column order parquet-format added for them "
        "(parquet-format #584), from a parquet-java snapshot. Refused in TabDiff's words, "
        "for a well-formed footer polars' reader does not know (ticket 25).",
    ),
    Taken(
        PARQUET_TESTING,
        "data/float16_nonzeros_and_nans.parquet",
        "Apache Arrow C++ (pyarrow)",
        "parquet-cpp-arrow 15.0.0-SNAPSHOT, in created_by",
        "The Float16 logical type, two-byte floats polars does not write, with a missing "
        "value, NaN, and zero both ways round among them.",
        expects=Expects(
            "the values parquet-testing's README writes it from",
            ("x",),
            (None, "1.0", "-2.0", "NaN", "0.0", "-1.0", "-0.0", "2.0"),
        ),
    ),
    Taken(
        PARQUET_TESTING,
        "data/byte_stream_split.zstd.parquet",
        "Apache Arrow C++ (pyarrow)",
        "parquet-cpp-arrow 14.0.2, in created_by",
        "BYTE_STREAM_SPLIT, the encoding for floats pyarrow offers, over a float and a double "
        "column, compressed with zstd.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/byte_stream_split_extended.gzip.parquet",
        "Apache Arrow C++ (pyarrow)",
        "parquet-cpp-arrow 16.0.0-SNAPSHOT, in created_by",
        "BYTE_STREAM_SPLIT over every type it was extended to, float16, integers, a "
        "fixed-length binary and a decimal, each beside the same column encoded PLAIN, "
        "compressed with gzip. polars decodes all but the fixed-length binary, so the file "
        "is refused by name on both paths: polars' limitation, not TabDiff's (ticket 23).",
    ),
    Taken(
        PARQUET_TESTING,
        "data/delta_binary_packed.parquet",
        "parquet-mr",
        "1.10.0, in created_by",
        "DELTA_BINARY_PACKED, the v2 integer encoding, at every bit width from 0 to 64 over "
        "INT32 and INT64 columns: 200 rows of 66 columns.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/delta_length_byte_array.parquet",
        "Unknown",
        "not recorded: its footer has no created_by",
        "DELTA_LENGTH_BYTE_ARRAY, the v2 string encoding that stores the lengths apart from "
        "the bytes: 1,000 strings.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/delta_encoding_optional_column.parquet",
        "parquet-mr",
        "1.10.0, in created_by",
        "DELTA_BINARY_PACKED and DELTA_BYTE_ARRAY over optional columns, so with missing "
        "values among the deltas: TPC-DS's customer table.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/nation.dict-malformed.parquet",
        "parquet-mr",
        "not recorded: its created_by says `parquet-mr` and no version",
        "A dictionary page whose header states the wrong size: a file that cannot be read, "
        "which must fail by name on both paths.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/old_list_structure.parquet",
        "parquet-java",
        "parquet-mr 1.14.3, in created_by, through parquet-avro",
        "A list of lists in the legacy two-level layout parquet-avro writes by default, "
        "with no element group between a list and its values. Refused by name, since polars "
        "reads it as two empty lists (ticket 24).",
        expects=Expects(
            "old_list_structure.md",
            ("a",),
            ("[[1,2],[3,4]]",),
            apart_from=LEGACY_LIST,
        ),
    ),
    Taken(
        PARQUET_TESTING,
        "data/repeated_no_annotation.parquet",
        "parquet-rs",
        "0.3.0, in created_by",
        "A repeated group inside an optional one with no LIST annotation, the layout the "
        "format's backward-compatibility rules describe: users and their "
        "phone numbers, none to three each. Refused by name, since polars reads it as no "
        "rows (ticket 24).",
        expects=Expects(
            "the file's schema, as pyarrow reads it",
            ("id", "phoneNumbers"),
            (
                ["1", None],
                ["2", None],
                ["3", '{"phone":[]}'],
                ["4", '{"phone":[{"number":5555555555,"kind":null}]}'],
                ["5", '{"phone":[{"number":1111111111,"kind":"home"}]}'],
                [
                    "6",
                    '{"phone":[{"number":1111111111,"kind":"home"},'
                    '{"number":2222222222,"kind":null},'
                    '{"number":3333333333,"kind":"mobile"}]}',
                ],
            ),
            apart_from=LEGACY_LIST,
        ),
    ),
    Taken(
        PARQUET_TESTING,
        "data/repeated_primitive_no_list.parquet",
        "parquet-rs",
        "53.2.0, in created_by",
        "Repeated primitive fields with no LIST annotation, at the top and inside a group: "
        "the plainest legacy list there is. Refused by name, since polars reads every list "
        "empty (ticket 24).",
        expects=Expects(
            "the file's schema, as pyarrow reads it",
            ("Int32_list", "String_list", "group_of_lists"),
            (
                [
                    "[0,1,2,3]",
                    '["foo","zero","one","two"]',
                    '{"Int32_list_in_group":[0,1,2,3],'
                    '"String_list_in_group":["foo","zero","one","two"]}',
                ],
                [
                    "[]",
                    '["three"]',
                    '{"Int32_list_in_group":[],"String_list_in_group":["three"]}',
                ],
                ["[4]", '["four"]', '{"Int32_list_in_group":[4],"String_list_in_group":["four"]}'],
                [
                    "[5,6,7,8]",
                    '["five","six","seven","eight"]',
                    '{"Int32_list_in_group":[5,6,7,8],'
                    '"String_list_in_group":["five","six","seven","eight"]}',
                ],
            ),
            apart_from=LEGACY_LIST,
        ),
    ),
    Taken(
        PARQUET_TESTING,
        "data/incorrect_map_schema.parquet",
        "Presto",
        "parquet-mr 1.12.2, in created_by; Presto before 0.274, by parquet-testing's README",
        "A map whose keys are optional where the format says required, as Presto and Trino "
        "wrote them: pyarrow refuses it; it reads.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/nullable.impala.parquet",
        "parquet-mr",
        "1.8.0, in created_by, from Impala's test data",
        "Lists of lists, maps of lists and structs of maps of lists, with a missing value at "
        "every level of nesting: the deepest real-world nesting in the corpus.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/hadoop_lz4_compressed.parquet",
        "parquet-mr",
        "1.10.1, in created_by",
        "LZ4 as Hadoop frames it, which parquet-mr wrote for the LZ4 codec: the same table "
        "as non_hadoop_lz4_compressed.parquet and lz4_raw_compressed.parquet.",
        group="lz4",
    ),
    Taken(
        PARQUET_TESTING,
        "data/non_hadoop_lz4_compressed.parquet",
        "parquet-cpp",
        "1.5.1-SNAPSHOT, in created_by",
        "LZ4 as parquet-cpp once framed it for the same codec, incompatibly with Hadoop's: the "
        "table hadoop_lz4_compressed.parquet holds.",
        group="lz4",
    ),
    Taken(
        PARQUET_TESTING,
        "data/lz4_raw_compressed.parquet",
        "parquet-cpp",
        "1.5.1-SNAPSHOT, in created_by",
        "LZ4_RAW, the codec the format added to end the confusion of the other two: the table "
        "hadoop_lz4_compressed.parquet holds.",
        group="lz4",
    ),
    Taken(
        PARQUET_TESTING,
        "data/hadoop_lz4_compressed_larger.parquet",
        "parquet-mr",
        "1.11.1, in created_by",
        "Hadoop's LZ4 over a page larger than one Hadoop frame, so read across frames: the "
        "same 10,000 rows as lz4_raw_compressed_larger.parquet.",
        group="lz4-larger",
    ),
    Taken(
        PARQUET_TESTING,
        "data/lz4_raw_compressed_larger.parquet",
        "parquet-cpp",
        "1.5.1-SNAPSHOT, in created_by",
        "LZ4_RAW over a page as large: the rows hadoop_lz4_compressed_larger.parquet holds.",
        group="lz4-larger",
    ),
    Taken(
        PARQUET_TESTING,
        "data/datapage_v2.snappy.parquet",
        "parquet-mr",
        "1.8.1, in created_by",
        "Data pages v2, compressed with snappy, over strings, numbers, booleans and a list, "
        "with missing values among them.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/fixed_length_decimal_legacy.parquet",
        "parquet-mr",
        "1.8.2, in created_by",
        "Decimals as fixed-length binary with only the legacy converted type and no logical type.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/fixed_length_byte_array.parquet",
        "parquet-mr",
        "1.13.0-SNAPSHOT, in created_by",
        "A fixed-length binary column with no annotation, and its bytes not text: what a "
        "hash or a uuid stored raw is.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/rle_boolean_encoding.parquet",
        "Unknown",
        "not recorded: its footer has no created_by",
        "Booleans encoded RLE, with missing values among them.",
    ),
    Taken(
        PARQUET_TESTING,
        "data/dict-page-offset-zero.parquet",
        "parquet-mr",
        "1.12.0 snapshot build 201812210311360288, in created_by",
        "A dictionary page offset of zero, and a field of its column metadata a parquet-mr "
        "snapshot wrote as a list of page headers, where polars' reader looks for a sort "
        "order: refused in TabDiff's words, for that well-formed footer (ticket 25).",
    ),
    Taken(
        PARQUET_TESTING,
        "data/unknown-logical-type.parquet",
        "Apache Arrow C++ (pyarrow)",
        "parquet-cpp-arrow 20.0.0-SNAPSHOT, in created_by",
        "A column with a logical type from a writer newer than any reader, there so that a "
        "reader can be seen to read it as its physical type: refused in TabDiff's words, "
        "for a well-formed footer polars' reader does not know (ticket 25).",
    ),
    *(
        Taken(
            CSV_SPECTRUM,
            f"csvs/{name}.csv",
            "csv-spectrum",
            "2.0.0, its package's version at the commit",
            why,
            group=group,
            expects=Expects(
                f"csv-spectrum's json/{name}.json",
                fetched_from=f"json/{name}.json",
                apart_from=apart_from,
            ),
            checkout_crlf=name.endswith("_crlf"),
        )
        for name, why, group, apart_from in (
            (
                "simple",
                "Three columns, one row, LF: the case every other starts from.",
                "simple",
                None,
            ),
            ("simple_crlf", "simple.csv with CRLF line ends.", "simple", None),
            (
                "comma_in_quotes",
                "A comma inside a quoted field, and a zip code with a leading zero, which stays.",
                None,
                None,
            ),
            ("escaped_quotes", 'A quote inside a quoted field, doubled `""`.', None, None),
            (
                "quotes_and_newlines",
                "Doubled quotes and line ends inside one quoted field.",
                None,
                None,
            ),
            ("newlines", "An LF inside a quoted field, in a file of LF line ends.", None, None),
            (
                "newlines_crlf",
                "A CRLF inside a quoted field, in a file of CRLF line ends: the CR is kept.",
                None,
                None,
            ),
            (
                "empty",
                'Quoted empty fields, `""`, which read as empty text and not as missing.',
                "empty",
                None,
            ),
            ("empty_crlf", "empty.csv with CRLF line ends.", "empty", None),
            ("utf8", "A letter outside ASCII, `ʤ`, in UTF-8 with no BOM.", None, None),
            ("json", "A JSON document in a field, its quotes doubled.", None, None),
            (
                "location_coordinates",
                "Headers with spaces, and coordinates holding U+FFFD where degree signs were "
                "lost before csv-spectrum took them, and a quote for seconds.",
                None,
                "csv-spectrum's json gives the phone number as 1234567890 where its csv holds "
                "2095257564: the case's two files disagree, and this reads the csv.",
            ),
        )
    ),
)
"""Every vendored specimen, in the order they are fetched."""


def made(taken: Taken) -> str:
    """Where a specimen was taken from, as its sidecar says it."""
    source = taken.source
    checkout = (
        ", its line ends CRLF as a checkout writes them: the repository's .gitattributes "
        "says `csvs/*_crlf.csv eol=crlf`, and git stores the file LF"
        if taken.checkout_crlf
        else ""
    )
    return (
        f"Taken unchanged from {source.repository} at {source.commit}, {taken.path}{checkout} "
        "(engine/tests/vendored.py)"
    )


def origin(taken: Taken, sha256: str) -> dict[str, Any]:
    """A specimen's sidecar's origin, for a file whose bytes hash to ``sha256``."""
    source = taken.source
    return {
        "producer": taken.producer,
        "version": taken.version,
        "made": made(taken),
        "license": f"{source.license}, as {source.name}'s test files; "
        f"{', '.join(kept.name for kept in source.kept)} reproduced beside it",
        "why": taken.why,
        "source": {
            "repository": source.repository,
            "commit": source.commit,
            "path": taken.path,
            "sha256": sha256,
        },
    }


def digest(path: Path) -> str:
    """The sha256 of the bytes at ``path``, as an origin records it."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def expected(expects: Expects, source: Source) -> dict[str, Any]:
    """A sidecar's ``expects``, fetching the headers and rows where they are a file's."""
    headers, rows = list(expects.headers), list(expects.rows)
    if expects.fetched_from is not None:
        said = json.loads(download(source.raw(expects.fetched_from)))
        # One case holds its only row as an object rather than an array of one.
        objects = said if isinstance(said, list) else [said]
        headers = list(objects[0])
        rows = [list(row.values()) for row in objects]
        if len(headers) == 1:
            rows = [row[0] for row in rows]
    return {
        "said_by": expects.said_by,
        "headers": headers,
        "rows": rows,
        **({"apart_from": expects.apart_from} if expects.apart_from is not None else {}),
    }


def sidecar(taken: Taken, path: Path) -> dict[str, Any]:
    """A specimen's sidecar before its reading is approved, keeping any expected failure the
    one at ``path`` has."""
    kept = specimen.load(path) if path.is_file() else {}
    return {
        "origin": origin(taken, digest(taken.here)),
        **({"agrees_with": taken.group} if taken.group is not None else {}),
        **({"expects": expected(taken.expects, taken.source)} if taken.expects is not None else {}),
        **({"expected_failure": kept["expected_failure"]} if "expected_failure" in kept else {}),
    }


def download(url: str) -> bytes:
    """The bytes at ``url``."""
    with urllib.request.urlopen(url, timeout=60) as response:
        return response.read()


def checked_out(data: bytes) -> bytes:
    """``data`` with its line ends CRLF, as a checkout under ``eol=crlf`` writes it."""
    return data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")


def main() -> int:
    for source in SOURCES:
        (HERE / source.name).mkdir(parents=True, exist_ok=True)
        for notice, kept in zip(source.notices, source.fetched, strict=True):
            kept.write_bytes(download(source.raw(notice)))
        if source.written is not None:
            source.written_to.write_text(source.written, encoding="utf-8")
    for taken in TAKEN:
        data = download(taken.source.raw(taken.path))
        taken.here.write_bytes(checked_out(data) if taken.checkout_crlf else data)
        path = specimen.sidecar_of(taken.here)
        path.write_text(specimen.dumps(sidecar(taken, path)), encoding="utf-8")
    # Approved once every file is in place: a group's members are read together.
    for taken in TAKEN:
        specimen.approve(specimen.sidecar_of(taken.here))
        print(f"fetched and approved {taken.source.name}/{taken.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
