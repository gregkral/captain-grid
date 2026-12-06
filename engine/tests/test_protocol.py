"""The engine as a process the extension talks to: JSON-RPC 2.0 over stdio.

Only what this layer alone can be wrong about — framing, ids, the error
envelope, the handshake, and one happy path over real files. **No comparison
semantics.** What a difference is, which rows pair, where a lens puts them and
which column gets proposed as the key are all seam 1's, tested in
``test_keyed_alignment.py``, ``test_windows.py`` and ``test_key_proposal.py``;
asserting them again here would buy a slower copy of a test that already exists.
So the happy path asserts that an answer arrives with the right shape, and never
what the numbers in it are.
"""

import json
import subprocess
import sys
import time
import zipfile
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

import polars as pl
import pytest
import xlsx_fixtures as xlsx
from compound_fixtures import PASSWORD, RIGHTS_MANAGED, Tree, write_compound
from csv_fixtures import COLUMNS, LEFT_ROWS, RIGHT_ROWS, write_csv
from libreoffice import HERE as LIBREOFFICE
from vendored import HERE as VENDORED

from captain_grid_engine import cache, protocol, reader, viewer
from captain_grid_engine.errors import CANCELLED, UNREADABLE_FILE, UNSUPPORTED_FORMAT
from captain_grid_engine.fingerprint import LINES
from captain_grid_engine.profile import DEFAULT_EPSILON
from captain_grid_engine.reader import NESTED_BYTES


@pytest.fixture
def pair(tmp_path: Path) -> tuple[str, str]:
    """The four-verdict pair as two csv files, which most of these tests use."""
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    right = write_csv(tmp_path / "right.csv", RIGHT_ROWS)
    return str(left), str(right)


class Client:
    """A session and everything it has written, as the parsed messages.

    ``deferred`` holds a recomputation back until ``run`` is called, which is
    the one way to stand a ``cancel`` beside an ``open`` that has not finished
    without a thread and a race in the test. A stats pass, a count of the
    [[selection figures]] and a save are each held in a queue of their own, as
    the process runs each on a thread of its own.
    """

    def __init__(
        self,
        *,
        deferred: bool = False,
        measure: Callable[[], int | None] | None = None,
        peak: Callable[[], int | None] | None = None,
        interval: float = protocol.INTERVAL,
    ) -> None:
        self.lines: list[str] = []
        self.waiting: list[Callable[[], None]] = []
        self.counting: list[Callable[[], None]] = []
        self.saving: list[Callable[[], None]] = []
        self.figuring: list[Callable[[], None]] = []
        self.session = protocol.Session(
            lambda line: self.lines.append(line),
            self.waiting.append if deferred else None,
            self.counting.append if deferred else None,
            self.saving.append if deferred else None,
            self.figuring.append if deferred else None,
            measure=measure,
            peak=peak,
            interval=interval,
        )

    def run(self) -> None:
        """Every recomputation held back so far, in the order asked, then every stats
        pass, then every save, then every count of the selection figures."""
        self.run_worker()
        while self.counting:
            self.counting.pop(0)()
        while self.saving:
            self.saving.pop(0)()
        while self.figuring:
            self.figuring.pop(0)()

    def run_worker(self) -> None:
        """The recomputations held back so far, and none of the stats passes."""
        while self.waiting:
            self.waiting.pop(0)()

    def answer(self, id: int) -> dict[str, Any]:
        """The one response written under ``id``, whenever it was written."""
        (found,) = [
            message
            for message in map(json.loads, self.lines)
            if "id" in message and message["id"] == id
        ]
        return found

    def cancel(self, id: int) -> list[dict[str, Any]]:
        return self.send(json.dumps({"jsonrpc": "2.0", "method": "cancel", "params": {"id": id}}))

    def sampling(self, on: bool) -> list[dict[str, Any]]:
        return self.send(json.dumps({"jsonrpc": "2.0", "method": "sampling", "params": {"on": on}}))

    def sample(self) -> list[dict[str, Any]]:
        return self.send(json.dumps({"jsonrpc": "2.0", "method": "sample"}))

    def memory(self) -> list[int]:
        """The bytes of every ``memory`` notification written so far, in order."""
        return [report["bytes"] for report in self.reports()]

    def reports(self) -> list[dict[str, Any]]:
        """Every ``memory`` notification's params written so far, in order."""
        return [
            message["params"]
            for message in self.notifications()
            if message["method"] == protocol.MEMORY
        ]

    def send(self, line: str) -> list[dict[str, Any]]:
        """One raw line in; every message it produced out, parsed."""
        before = len(self.lines)
        self.session.handle(line)
        return [json.loads(written) for written in self.lines[before:]]

    def call(self, method: str, id: int | str | None = 1, **params: Any) -> dict[str, Any]:
        """One request in, its response out — the progress notifications dropped."""
        request: dict[str, Any] = {"jsonrpc": "2.0", "method": method, "params": params}
        if id is not None:
            request["id"] = id
        answers = [message for message in self.send(json.dumps(request)) if "id" in message]
        assert len(answers) == 1, answers
        return answers[0]

    def notifications(self) -> list[dict[str, Any]]:
        return [message for message in map(json.loads, self.lines) if "id" not in message]


@pytest.fixture
def client() -> Client:
    return Client()


@pytest.fixture
def opened(client: Client, pair: tuple[str, str]) -> Client:
    """A client past the handshake with the four-verdict pair open."""
    client.call("initialize")
    left, right = pair
    assert "result" in client.call("open", id=2, left=left, right=right)
    return client


# The handshake


def test_initialize_is_answered_before_any_file_is_named(client: Client) -> None:
    answer = client.call("initialize")
    assert answer["result"]["protocol"] == protocol.PROTOCOL


def test_the_handshake_names_the_versions_a_front_end_has_to_check(client: Client) -> None:
    versions = client.call("initialize")["result"]
    assert versions.keys() == {"protocol", "polars", "fastexcel"}
    assert versions["polars"] and versions["fastexcel"]


def test_a_file_cannot_be_named_before_the_handshake(client: Client, pair: tuple[str, str]) -> None:
    left, right = pair
    failure = client.call("open", left=left, right=right)["error"]
    assert "initialize" in failure["message"]


# Framing and ids


def test_each_line_is_one_message(client: Client) -> None:
    lines = [
        json.dumps({"jsonrpc": "2.0", "id": at, "method": "initialize", "params": {}})
        for at in (1, 2, 3)
    ]
    answers = [message for line in lines for message in client.send(line)]
    assert [answer["id"] for answer in answers] == [1, 2, 3]


def test_a_blank_line_is_not_a_message(client: Client) -> None:
    assert client.send("   \n") == []


def test_every_response_carries_the_request_id(opened: Client) -> None:
    window = opened.call("window", id=17, start=0, count=10)
    seek = opened.call("seek", id="cursor", position=-1, direction="next")
    assert (window["id"], seek["id"]) == (17, "cursor")


def test_a_notification_is_not_answered(client: Client) -> None:
    assert client.send(json.dumps({"jsonrpc": "2.0", "method": "initialize"})) == []


def test_nothing_but_protocol_json_reaches_stdout(pair: tuple[str, str]) -> None:
    left, right = pair
    requests = [
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
        {"jsonrpc": "2.0", "id": 2, "method": "open", "params": {"left": left, "right": right}},
        {"jsonrpc": "2.0", "id": 3, "method": "window", "params": {"start": 0, "count": 5}},
        {"jsonrpc": "2.0", "id": 4, "method": "nonesuch", "params": {}},
    ]
    done = subprocess.run(
        [sys.executable, "-m", "captain_grid_engine"],
        input="".join(json.dumps(request) + "\n" for request in requests),
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    messages = [json.loads(line) for line in done.stdout.splitlines() if line.strip()]
    assert [message["jsonrpc"] for message in messages] == ["2.0"] * len(messages)
    # Every request answered once. Not in the order asked: a method nobody has is
    # refused on the thread that reads, while the ``open`` ahead of it is still
    # being worked out on the one that computes.
    assert sorted(message["id"] for message in messages if "id" in message) == [1, 2, 3, 4]
    assert "result" in next(message for message in messages if message.get("id") == 3)


# The error envelope


def test_a_line_that_is_not_json_is_a_parse_error(client: Client) -> None:
    (failure,) = client.send("{not json")
    assert failure["error"]["code"] == protocol.PARSE_ERROR
    assert failure["id"] is None


def test_a_method_nobody_has_is_named_as_such(client: Client) -> None:
    failure = client.call("nonesuch")["error"]
    assert failure["code"] == protocol.METHOD_NOT_FOUND


def test_params_the_method_cannot_use_are_an_invalid_params_error(client: Client) -> None:
    client.call("initialize")
    failure = client.call("open", id=2, left="only-one-side")["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_a_domain_failure_carries_the_code_a_front_end_branches_on(
    client: Client, tmp_path: Path
) -> None:
    client.call("initialize")
    missing = str(tmp_path / "nowhere.csv")
    failure = client.call("open", id=2, left=missing, right=missing)["error"]
    assert failure["data"]["code"] == UNREADABLE_FILE
    assert failure["message"]


def test_a_format_the_engine_does_not_read_is_its_own_code(client: Client, tmp_path: Path) -> None:
    client.call("initialize")
    odd = tmp_path / "notes.txt"
    odd.write_text("hello", encoding="utf-8")
    failure = client.call("open", id=2, left=str(odd), right=str(odd))["error"]
    assert failure["data"]["code"] == UNSUPPORTED_FORMAT


def test_every_domain_code_travels_under_a_number_of_its_own() -> None:
    numbers = list(protocol.NUMBERS.values())
    assert len(set(numbers)) == len(numbers)


# The fingerprint an unreadable file carries (Report this file)

PLANTED = "Zq7planted"
"""A value no fingerprint has any business holding: planted in cells, headers and file names."""


def broken_workbook(folder: Path) -> Path:
    """A workbook xlsxwriter made, with the planted value in a header and a cell, whose sheet
    is cut off halfway so that it cannot be read."""
    whole = folder / "whole.xlsx"
    pl.DataFrame({"id": ["1"], f"{PLANTED}h": [f"{PLANTED}c"]}).write_excel(
        whole, worksheet="Orders"
    )
    return cut_sheets(whole, folder / f"{PLANTED}.xlsx")


def cut_sheets(whole: Path, broken: Path, parts: str = "xl/worksheets/") -> Path:
    """The workbook ``whole`` written to ``broken`` with every part whose name starts ``parts``,
    where its sheets are, cut off halfway."""
    with zipfile.ZipFile(whole) as reading, zipfile.ZipFile(broken, "w") as writing:
        for part in reading.namelist():
            stored = reading.read(part)
            cut = part.startswith(parts)
            writing.writestr(part, stored[: len(stored) // 2] if cut else stored)
    return broken


def broken_parquet(folder: Path) -> Path:
    """A parquet polars wrote, with the planted value in its cells, whose first data page is
    overwritten so that it cannot be decoded; the footer is intact."""
    path = folder / f"{PLANTED}.parquet"
    pl.DataFrame(
        {"id": list(range(100)), "note": [f"{PLANTED}c{at}" for at in range(100)]}
    ).write_parquet(path, compression="uncompressed")
    stored = bytearray(path.read_bytes())
    at = stored.find(PLANTED.encode())
    stored[at - 20 : at + 30] = b"\xff" * 50
    path.write_bytes(stored)
    return path


def broken_arrow(folder: Path) -> Path:
    """An lz4 Arrow file polars wrote, with the planted value in its cells, whose body is
    overwritten so that it cannot be decompressed; the schema is intact."""
    path = folder / f"{PLANTED}.arrow"
    pl.DataFrame(
        {"id": list(range(100)), "note": [f"{PLANTED}c{at}" for at in range(100)]}
    ).write_ipc(path, compression="lz4")
    stored = bytearray(path.read_bytes())
    middle = len(stored) // 2
    stored[middle - 40 : middle + 40] = b"\xff" * 80
    path.write_bytes(stored)
    return path


def broken_csv(folder: Path) -> Path:
    """A semicolon csv with the planted value in a header and its cells, whose last row is too
    wide to read; far enough down that detection does not see it."""
    path = folder / f"{PLANTED}.csv"
    rows = [f"id;{PLANTED}h", *(f"{at};{PLANTED}c" for at in range(30)), f"30;{PLANTED}c;x"]
    path.write_text("\n".join(rows) + "\n", encoding="utf-8")
    return path


def fingerprint_of(client: Client, path: Path, method: str = "open") -> dict[str, Any]:
    """The fingerprint the session's ``unreadable_file`` carries for ``path``."""
    client.call("initialize")
    params = {"left": str(path), "right": str(path)} if method == "open" else {"path": str(path)}
    failure = client.call(method, id=2, **params)["error"]
    assert failure["data"]["code"] == UNREADABLE_FILE
    return failure["data"]["fingerprint"]


def test_a_workbook_that_fails_says_who_wrote_it_and_what_sheets_it_has(
    client: Client, tmp_path: Path
) -> None:
    path = broken_workbook(tmp_path)
    found = fingerprint_of(client, path)

    assert (found["extension"], found["size"]) == (".xlsx", path.stat().st_size)
    assert found["workbook"] == {
        "application": "Microsoft Excel",
        "version": "12.0000",
        "sheets": ["Orders"],
        "encryption": None,
    }
    assert "not closed" in found["error"]
    handshake = client.call("initialize", id=9)["result"]
    assert found["versions"] == {name: handshake[name] for name in ("polars", "fastexcel")}


def test_a_macro_enabled_workbook_that_fails_is_fingerprinted_as_a_workbook(
    client: Client, tmp_path: Path
) -> None:
    """LibreOffice's ``.xlsm``, its sheet cut off: the same zip, read for the same parts."""
    path = cut_sheets(LIBREOFFICE / "orders.xlsm", tmp_path / "orders.xlsm")
    found = fingerprint_of(client, path)

    assert found["extension"] == ".xlsm"
    assert found["workbook"]["application"].startswith("LibreOffice/")
    assert found["workbook"]["sheets"] == ["Orders"]


def test_a_binary_workbook_that_fails_has_its_sheets_from_calamine(
    client: Client, tmp_path: Path
) -> None:
    """Excel's ``.xlsb``, its sheet cut off: its properties are xml, and its index is not, so
    its sheets are the ones calamine finds, which it does without reading a sheet."""
    path = cut_sheets(VENDORED / "calamine" / "date.xlsb", tmp_path / "date.xlsb")
    found = fingerprint_of(client, path)

    assert found["extension"] == ".xlsb"
    assert found["workbook"] == {
        "application": "Microsoft Excel",
        "version": "16.0300",
        "sheets": ["Sheet1"],
        "encryption": None,
    }


@pytest.mark.parametrize(
    ("tree", "kind"), [(RIGHTS_MANAGED, "rights_management"), (PASSWORD, "password")]
)
def test_an_encrypted_workbook_is_fingerprinted_with_its_encryption(
    client: Client, tmp_path: Path, tree: Tree, kind: str
) -> None:
    """Its error's data says the kind for the extension to branch on, and so does the
    fingerprint's workbook part; the rest of the workbook is inside the encryption."""
    path = write_compound(tmp_path / "locked.xlsx", tree)
    client.call("initialize")
    failure = client.call("open", id=2, left=str(path), right=str(path))["error"]

    assert failure["data"]["encryption"] == kind
    assert failure["data"]["fingerprint"]["workbook"] == {
        "application": None,
        "version": None,
        "sheets": None,
        "encryption": kind,
    }


def test_an_opendocument_workbook_that_fails_says_who_wrote_it(
    client: Client, tmp_path: Path
) -> None:
    """LibreOffice's ``.ods``, its content cut off: who wrote it is in its metadata, and its sheets
    were in the content, so nothing says them."""
    path = cut_sheets(LIBREOFFICE / "orders.ods", tmp_path / "orders.ods", "content.xml")
    found = fingerprint_of(client, path)

    assert found["extension"] == ".ods"
    assert found["workbook"]["application"].startswith("LibreOffice/")
    assert found["workbook"]["sheets"] is None


def test_a_parquet_that_fails_says_who_wrote_it_and_its_schema(
    client: Client, tmp_path: Path
) -> None:
    found = fingerprint_of(client, broken_parquet(tmp_path))

    assert found["extension"] == ".parquet"
    assert found["parquet"]["created_by"].startswith("Polars")
    assert found["parquet"]["schema"] == [["id", "Int64"], ["note", "String"]]


def test_an_arrow_file_that_fails_says_its_schema(client: Client, tmp_path: Path) -> None:
    found = fingerprint_of(client, broken_arrow(tmp_path))

    assert found["extension"] == ".arrow"
    assert found["arrow"]["schema"] == [["id", "Int64"], ["note", "String"]]


def test_a_csv_that_fails_says_how_it_was_detected_and_how_wide_its_first_lines_are(
    client: Client, tmp_path: Path
) -> None:
    found = fingerprint_of(client, broken_csv(tmp_path))

    assert found["extension"] == ".csv"
    assert found["csv"] == {"encoding": "utf-8", "delimiter": ";", "fields": [2] * LINES}
    assert found["error"] == "a row has more fields than the header row has columns"


@pytest.mark.parametrize("broken", [broken_workbook, broken_parquet, broken_arrow, broken_csv])
def test_a_fingerprint_holds_no_value_header_or_path(
    client: Client, tmp_path: Path, broken: Callable[[Path], Path]
) -> None:
    said = json.dumps(fingerprint_of(client, broken(tmp_path)))

    assert PLANTED not in said
    assert str(tmp_path) not in said


def test_a_file_the_viewer_cannot_open_is_fingerprinted_too(client: Client, tmp_path: Path) -> None:
    found = fingerprint_of(client, broken_csv(tmp_path), "viewer/open")

    assert found["csv"]["delimiter"] == ";"


PARTS = {
    ".xlsx": "workbook",
    ".xlsm": "workbook",
    ".xlsb": "workbook",
    ".ods": "workbook",
    ".parquet": "parquet",
    ".arrow": "arrow",
    ".feather": "arrow",
    ".ipc": "arrow",
    ".csv": "csv",
    ".tsv": "csv",
}
"""Which part of a fingerprint describes a file of each extension."""


@pytest.mark.parametrize("extension", list(PARTS))
def test_a_file_that_is_not_there_is_fingerprinted_as_far_as_it_can_be(
    client: Client, tmp_path: Path, extension: str
) -> None:
    found = fingerprint_of(client, tmp_path / f"nowhere{extension}")

    assert (found["extension"], found["size"]) == (extension, None)
    assert set(found[PARTS[extension]].values()) == {None}
    assert found["error"]


def test_a_parquet_footer_claiming_more_than_it_holds_is_not_walked(
    client: Client, tmp_path: Path
) -> None:
    """A footer whose row groups are a list of 2^63 doubles, in the nine bytes that say so."""
    footer = bytes([0x49, 0xF7]) + b"\xff" * 8 + b"\x7f"
    path = tmp_path / "claims.parquet"
    path.write_bytes(b"PAR1" + footer + len(footer).to_bytes(4, "little") + b"PAR1")
    found = fingerprint_of(client, path)

    assert found["parquet"]["created_by"] is None
    assert found["size"] == path.stat().st_size


@pytest.mark.parametrize("extension", [".xlsx", ".parquet", ".arrow"])
def test_a_file_too_broken_to_fingerprint_still_gets_its_error_and_its_size(
    client: Client, tmp_path: Path, extension: str
) -> None:
    path = tmp_path / f"noise{extension}"
    path.write_bytes(b"\x00\xff" * 300)
    found = fingerprint_of(client, path)

    assert (found["extension"], found["size"]) == (extension, 600)
    assert set(found[PARTS[extension]].values()) == {None}
    assert found["error"]


def test_a_pair_no_column_can_key_is_opened_anyway(client: Client, tmp_path: Path) -> None:
    """No column is unique on both sides, so the pair aligns by sequence instead.

    Which rows that pairs belongs to seam 1; here it only has to reach this
    layer as an answer rather than as a failure.
    """
    client.call("initialize")
    repeated = [("1", "alice", "10"), ("1", "alice", "10")]
    left = str(write_csv(tmp_path / "left.csv", repeated))
    right = str(write_csv(tmp_path / "right.csv", repeated))
    opened = client.call("open", id=2, left=left, right=right)["result"]
    assert opened["key"]["columns"] == []
    assert opened["summary"]["unchanged"] == 2
    assert opened["note"] is None


def test_a_side_with_no_file_is_the_other_sides_columns_with_no_rows(
    client: Client, pair: tuple[str, str]
) -> None:
    """A file deleted in its change is compared against nothing: every row gone, no column."""
    client.call("initialize")
    left, _ = pair
    opened = client.call("open", id=2, left=left, right=None)["result"]
    assert [column["name"] for column in opened["columns"]] == list(COLUMNS)
    assert opened["summary"]["removed"] == len(LEFT_ROWS)
    assert opened["summary"]["rows"] == len(LEFT_ROWS)
    assert (opened["summary"]["added_columns"], opened["summary"]["removed_columns"]) == (0, 0)
    window = client.call("window", id=3, start=0, count=10)["result"]
    assert {entry["status"] for entry in window["entries"]} == {"removed"}


def test_a_file_added_in_its_change_has_nothing_on_its_left(
    client: Client, pair: tuple[str, str]
) -> None:
    client.call("initialize")
    _, right = pair
    opened = client.call("open", id=2, left=None, right=right)["result"]
    assert opened["summary"]["added"] == len(RIGHT_ROWS)
    assert opened["summary"]["rows"] == len(RIGHT_ROWS)


def test_a_side_with_no_file_is_read_again_as_nothing(
    client: Client, pair: tuple[str, str]
) -> None:
    client.call("initialize")
    left, _ = pair
    client.call("open", id=2, left=left, right=None)
    again = client.call("open", id=3, left=left, right=None)["result"]
    assert again["summary"]["removed"] == len(LEFT_ROWS)


def test_a_profile_applies_to_a_side_with_no_file(client: Client, pair: tuple[str, str]) -> None:
    client.call("initialize")
    left, _ = pair
    client.call("open", id=2, left=left, right=None)
    after = client.call("profile", id=3, profile={"key": ["id"], "origin": "chosen"})["result"]
    assert after["key"]["columns"] == ["id"]
    assert after["summary"]["removed"] == len(LEFT_ROWS)


def test_a_pair_with_no_file_on_either_side_is_refused(client: Client) -> None:
    client.call("initialize")
    assert "error" in client.call("open", id=2, left=None, right=None)


def test_a_window_before_a_comparison_is_open_is_refused(client: Client) -> None:
    client.call("initialize")
    failure = client.call("window", id=2, start=0, count=10)["error"]
    assert failure["code"] == protocol.INVALID_REQUEST


# Progress


def test_progress_arrives_as_notifications_carrying_a_phase(
    client: Client, pair: tuple[str, str]
) -> None:
    client.call("initialize")
    left, right = pair
    client.call("open", id=2, left=left, right=right)
    phases = [message["params"]["phase"] for message in client.notifications()]
    assert phases == list(protocol.PHASES)


def test_progress_invents_no_percentage(client: Client, pair: tuple[str, str]) -> None:
    """A phase, the request it belongs to, and at most a fraction of a phase of ours.

    ADR-0018 leaves room for a fraction on the phases the engine itself runs;
    what it forbids is a number across the opaque read, which is why anything
    spelled as a percentage is what this rules out.
    """
    client.call("initialize")
    left, right = pair
    client.call("open", id=2, left=left, right=right)
    for message in client.notifications():
        assert message["method"] == protocol.PROGRESS
        assert set(message["params"]) <= {"id", "phase", "fraction"}
        assert message["params"]["phase"]


# The happy path, over real files


def test_a_comparison_opens_and_a_window_paints_it(client: Client, pair: tuple[str, str]) -> None:
    """One smoke test end to end: two real files in, a layout and a screenful out."""
    client.call("initialize")
    left, right = pair
    opening = client.call("open", id=2, left=left, right=right)["result"]
    assert [column["name"] for column in opening["columns"]] == list(COLUMNS)
    assert set(opening["summary"]) >= {"unchanged", "changed", "added", "removed", "rows"}
    assert set(opening["key"]) == {"columns", "origin"}

    window = client.call("window", id=3, start=0, count=10)["result"]
    assert window["start"] == 0
    assert window["entries"], "a comparison with differences in it paints something"
    assert all("position" in entry for entry in window["entries"])


def test_the_summary_says_how_many_rows_differ_in_each_column(
    client: Client, pair: tuple[str, str]
) -> None:
    """The count each column header hangs its mark on, travelling with the layout.

    Only ``name`` differs on a row present on both sides. ``amount`` differs on
    the orphans alone, which is what a column with nothing to report looks like
    on the wire: absent (ADR-0025).
    """
    client.call("initialize")
    left, right = pair
    opening = client.call("open", id=2, left=left, right=right)["result"]
    assert opening["summary"]["column_differences"] == {"name": {"changed": 1, "minor": 0}}


def test_each_column_carries_its_longest_values_on_each_side(
    client: Client, tmp_path: Path
) -> None:
    """What a [[column width]] opens fitted to, arriving with the layout (ADR-0029).

    A column one file does not have has nothing on that side to fit.
    """
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    noted = [(*row, "x") for row in RIGHT_ROWS]
    right = write_csv(tmp_path / "right.csv", noted, (*COLUMNS, "note"))
    client.call("initialize")
    opening = client.call("open", id=2, left=str(left), right=str(right))["result"]
    columns = {column["name"]: column for column in opening["columns"]}

    assert sorted(columns["name"]["left_longest"]) == ["alice", "bob", "carol"]
    assert sorted(columns["name"]["right_longest"]) == ["alice", "bobby", "dave"]
    assert (columns["note"]["left_longest"], columns["note"]["right_longest"]) == ([], ["x"])


def test_a_column_is_aligned_by_its_types_and_carries_no_figures_flag(
    client: Client, tmp_path: Path
) -> None:
    """Each pane aligns by its own side's [[column type]], so a column says only those.

    A column of ``44,5`` is text on both sides and nothing on the wire says
    otherwise: the figures rule, worked out over every row, is gone.
    """
    left = write_csv(tmp_path / "left.csv", [("1", '"44,5"')], ("id", "share"))
    right = write_csv(tmp_path / "right.csv", [("1", '"5,38"')], ("id", "share"))
    client.call("initialize")
    opening = client.call("open", id=2, left=str(left), right=str(right))["result"]
    columns = {column["name"]: column for column in opening["columns"]}

    assert not any("numeric" in column for column in columns.values())
    assert (columns["share"]["left_type"], columns["share"]["right_type"]) == ("text", "text")
    assert (columns["id"]["left_type"], columns["id"]["right_type"]) == ("integer", "integer")


def test_each_column_carries_its_type_on_each_side(client: Client, tmp_path: Path) -> None:
    """What each pane's header draws, as the viewer draws it (ADR-0044).

    Each side's own [[column type]], so a column that is an int on the left and
    text on the right says both; a side without the column has none.
    """
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    noted = [
        (row[0], row[1], "n/a" if at == 0 else row[2], "x") for at, row in enumerate(RIGHT_ROWS)
    ]
    right = write_csv(tmp_path / "right.csv", noted, (*COLUMNS, "note"))
    client.call("initialize")
    opening = client.call("open", id=2, left=str(left), right=str(right))["result"]
    types = {
        column["name"]: (column["left_type"], column["right_type"]) for column in opening["columns"]
    }

    assert types == {
        "id": ("integer", "integer"),
        "name": ("text", "text"),
        "amount": ("integer", "text"),
        "note": (None, "text"),
    }


def test_a_parquet_side_carries_the_type_it_stores(client: Client, tmp_path: Path) -> None:
    left = tmp_path / "left.parquet"
    pl.DataFrame({"id": [1, 2], "when": [date(2025, 1, 1), date(2025, 1, 2)]}).write_parquet(left)
    right = write_csv(tmp_path / "right.csv", [("1", "2025-01-01"), ("2", "x")], ("id", "when"))
    client.call("initialize")
    opening = client.call("open", id=2, left=str(left), right=str(right))["result"]
    types = [(column["left_type"], column["right_type"]) for column in opening["columns"]]

    assert types == [("integer", "integer"), ("date", "text")]


def test_a_column_a_file_could_not_read_is_named_with_why(client: Client, tmp_path: Path) -> None:
    left = tmp_path / "left.parquet"
    pl.DataFrame({"id": [1, 2], "raw": [[b"\x00"], [b"\xff"]]}).write_parquet(left)
    right = write_csv(tmp_path / "right.csv", [("1", "a"), ("2", "b")], ("id", "raw"))
    client.call("initialize")
    opening = client.call("open", id=2, left=str(left), right=str(right))["result"]
    raw = opening["columns"][1]

    assert (raw["left_unreadable"], raw["right_unreadable"]) == (NESTED_BYTES, None)
    assert opening["summary"]["unreadable_columns"] == 1
    viewed = client.call("viewer/open", id=3, path=str(left))["result"]
    assert [column["unreadable"] for column in viewed["columns"]] == [None, NESTED_BYTES]


def scans(monkeypatch: pytest.MonkeyPatch) -> list[object]:
    """Every scan for a file's longest values the session makes, from here on."""
    scanned: list[object] = []
    scan = reader.longest

    def counted(frame: Any, numbers: Any = ()) -> Any:
        scanned.append(frame)
        return scan(frame, numbers)

    monkeypatch.setattr(reader, "longest", counted)
    return scanned


def test_a_new_profile_does_not_scan_either_file_for_its_longest_values_again(
    client: Client, pair: tuple[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    cache.discard()
    try:
        scanned = scans(monkeypatch)
        left, right = pair
        client.call("initialize")
        first = client.call("open", id=2, left=left, right=right)["result"]
        again = client.call("open", id=3, left=left, right=right, profile={"key": ["name"]})

        assert first["columns"] == again["result"]["columns"]
        assert len(scanned) == 2, "one scan a file, and none for the second profile"
    finally:
        cache.discard()


def test_a_window_is_spliced_in_as_polars_wrote_it(opened: Client) -> None:
    """The rows reach the wire without being parsed into Python and back (ADR-0011).

    polars writes JSON with no space after a separator and this module writes it
    with one, so the rows being in polars' spelling is the evidence that nothing
    re-encoded them — which is the per-row interpreter work that ADR bans.
    """
    opened.call("window", id=3, start=0, count=10)
    line = opened.lines[-1]
    assert '"entries": [{"position":0,' in line


def test_seek_is_answered_and_stops_rather_than_wrapping(opened: Client) -> None:
    """Where it lands is seam 1's; that it answers, and answers with a position, is this layer's."""
    found = opened.call("seek", id=3, position=-1, direction="next")["result"]
    end = opened.call("seek", id=4, position=99, direction="next")["result"]
    assert isinstance(found["position"], int)
    assert end["position"] is None


def test_tally_is_answered_as_a_count_before_and_a_count_of(opened: Client) -> None:
    """What the counts are is seam 1's; that both arrive as integers is this layer's."""
    answer = opened.call("tally", id=3, position=0)["result"]
    assert isinstance(answer["before"], int)
    assert isinstance(answer["of"], int)
    assert answer["before"] <= answer["of"]


def test_a_direction_seek_does_not_have_is_an_invalid_params_error(opened: Client) -> None:
    failure = opened.call("seek", id=3, position=0, direction="sideways")["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


EVERY_STATUS = ["changed", "added", "removed", "unchanged"]
"""The lens of the whole file, as the wire carries it."""


def test_locate_answers_in_the_lens_it_is_asked_through(opened: Client) -> None:
    """Which position a row lands at is seam 1's; that both lenses answer is this layer's."""
    shown = opened.call("locate", id=3, alignment_index=1)["result"]
    whole = opened.call("locate", id=4, alignment_index=1, lens={"statuses": EVERY_STATUS})[
        "result"
    ]
    assert isinstance(shown["position"], int)
    assert whole["position"] == 1


def test_a_lens_says_back_its_statuses_in_the_order_the_bar_names_them(opened: Client) -> None:
    shown = opened.call("window", id=3, start=0, count=1)["result"]
    whole = opened.call(
        "window", id=4, start=0, count=1, lens={"statuses": list(reversed(EVERY_STATUS))}
    )["result"]
    assert shown["lens"]["statuses"] == ["changed", "added", "removed"]
    assert whole["lens"]["statuses"] == EVERY_STATUS


@pytest.mark.parametrize("statuses", ["changed", ["sideways"], [None], {"changed": True}])
def test_statuses_the_engine_does_not_know_are_an_invalid_params_error(
    opened: Client, statuses: Any
) -> None:
    failure = opened.call("window", id=3, start=0, count=1, lens={"statuses": statuses})["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_a_lens_carries_the_kinds_the_cursor_stops_at(opened: Client) -> None:
    """Each kind alone counts its own stops, and the three add up to a lens without the field."""

    def of(identifier: int, lens: dict[str, Any]) -> int:
        return opened.call("tally", id=identifier, position=0, lens=lens)["result"]["of"]

    every = of(3, {"statuses": EVERY_STATUS})
    alone = [
        of(at, {"statuses": EVERY_STATUS, "stops": [kind]})
        for at, kind in ((4, "changed"), (5, "added"), (6, "removed"))
    ]
    assert every > max(alone)
    assert sum(alone) == every
    said = opened.call("window", id=7, start=0, count=1, lens={"stops": ["removed", "added"]})
    assert said["result"]["lens"]["stops"] == ["added", "removed"]


@pytest.mark.parametrize("stops", ["changed", ["unchanged"], ["sideways"], [None]])
def test_stops_that_are_not_kinds_are_an_invalid_params_error(opened: Client, stops: Any) -> None:
    failure = opened.call("window", id=3, start=0, count=1, lens={"stops": stops})["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


WHOLE_BY_AMOUNT = {
    "statuses": EVERY_STATUS,
    "sort": [{"column": "amount", "direction": "descending"}],
}
"""The whole file, most money first — the added row's 40 on top."""


def test_a_window_is_asked_for_through_a_sort(opened: Client) -> None:
    """Where a sort puts a row is seam 1's; that a sort travels and is said back is this layer's."""
    answer = opened.call("window", id=3, start=0, count=10, lens=WHOLE_BY_AMOUNT)["result"]
    assert all(isinstance(entry["sorted_index"], int) for entry in answer["entries"])
    assert answer["lens"]["sort"] == WHOLE_BY_AMOUNT["sort"]


def test_seek_and_locate_answer_through_a_sort(opened: Client) -> None:
    located = opened.call("locate", id=3, alignment_index=0, lens=WHOLE_BY_AMOUNT)["result"]
    found = opened.call("seek", id=4, position=-1, direction="next", lens=WHOLE_BY_AMOUNT)
    assert isinstance(located["position"], int)
    assert isinstance(found["result"]["position"], int)


def test_an_unsorted_lens_says_so(opened: Client) -> None:
    answer = opened.call("window", id=3, start=0, count=1)["result"]
    assert answer["lens"]["sort"] == []


@pytest.mark.parametrize(
    "sort",
    [
        "amount",
        [{"column": "amount", "direction": "sideways"}],
        [{"column": "nothing", "direction": "ascending"}],
        [{"direction": "ascending"}],
        ["amount"],
    ],
)
def test_a_sort_the_engine_cannot_use_is_an_invalid_params_error(opened: Client, sort: Any) -> None:
    failure = opened.call("window", id=3, start=0, count=1, lens={"sort": sort})["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


BY_AMOUNT_CHANGES = {"filter": [{"column": "amount", "kind": "changed"}]}
"""The rows whose amount changed: the column count, pressed."""


def test_a_window_is_asked_for_through_a_filter(opened: Client) -> None:
    """Which rows a filter keeps is seam 1's; that it travels and is said back is this layer's."""
    answer = opened.call("window", id=3, start=0, count=10, lens=BY_AMOUNT_CHANGES)["result"]
    assert answer["lens"]["filter"] == BY_AMOUNT_CHANGES["filter"]


def test_a_summary_count_is_not_a_filter(opened: Client) -> None:
    """The summary's counts are the [[status switch]]es, carried as the lens's statuses."""
    lens = {"filter": [{"column": None, "kind": "added"}]}
    failure = opened.call("window", id=3, start=0, count=10, lens=lens)["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_a_marker_counts_its_rows_by_status_on_the_wire(opened: Client) -> None:
    answer = opened.call("window", id=3, start=0, count=10, lens={"statuses": []})["result"]
    (marker,) = answer["entries"]
    counted = {status: n for status, n in marker["collapsed_statuses"].items() if n is not None}
    assert sum(counted.values()) == marker["collapsed_rows"]


def test_an_unfiltered_lens_says_so(opened: Client) -> None:
    answer = opened.call("window", id=3, start=0, count=1)["result"]
    assert answer["lens"]["filter"] == []


def test_a_comparison_s_lens_carries_the_filter_bar_s_tree(opened: Client) -> None:
    """ADR-0062: the tree under ``filter_tree``, beside the column filter; its run answers no count.

    ``bob`` is the left's row 2, which the right calls ``bobby``; ``alice`` is in
    both files and unchanged, so the differences lens would have collapsed it.
    """
    lens = {"filter_tree": {"kind": "or", "of": [_term("bob"), _term("alice")]}}
    assert opened.call("filter", id=3, lens=lens)["result"] == {
        "left_out": {"left": [], "right": []},
        "holding": ["name"],
    }
    answer = opened.call("window", id=4, start=0, count=10, lens=lens)["result"]
    assert answer["total"] == 2
    assert [entry["status"] for entry in answer["entries"]] == ["unchanged", "changed"]
    # Which side each pane lights: ``bobby`` holds ``bob`` too.
    assert [(entry["left_matched"], entry["right_matched"]) for entry in answer["entries"]] == [
        (True, True),
        (True, True),
    ]
    assert opened.call("tally", id=5, position=0, lens=lens)["result"] == {"before": 0, "of": 1}


def test_a_comparison_s_filter_run_says_what_each_file_left_out(
    client: Client, tmp_path: Path
) -> None:
    """ADR-0062: a condition on a column one file lacks is said back as the tree sent it."""
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    right_rows = [(*row, "5") for row in RIGHT_ROWS]
    right = write_csv(tmp_path / "right.csv", right_rows, (*COLUMNS, "discount"))
    client.call("initialize")
    client.call("open", id=2, left=str(left), right=str(right))
    discount = {"kind": "condition", "column": "discount", "op": ">", "value": 0}
    lens = {"filter_tree": {"kind": "or", "of": [_term("bob"), discount]}}
    answer = client.call("filter", id=3, lens=lens)["result"]
    assert answer == {"left_out": {"left": [discount], "right": []}, "holding": ["name"]}


def _slot(client: Client, name: str) -> str:
    """The key of the column slot named ``name``, as the comparison opened it."""
    opened = client.answer(2)["result"]
    return next(column["key"] for column in opened["columns"] if column["name"] == name)


def test_a_comparison_s_column_stats_are_one_side_s_under_the_filter(opened: Client) -> None:
    """``bob`` is in the left's row 2 and in the right's ``bobby``: one row on each side."""
    amount = _slot(opened, "amount")
    left = opened.call("stats", id=3, column=amount, side="left")["result"]
    right = opened.call("stats", id=4, column=amount, side="right")["result"]
    assert (left["column"], left["rows"], left["high"]) == (amount, 3, "30")
    assert (right["rows"], right["high"]) == (3, "40")
    lens = {"filter_tree": _term("carol")}
    narrowed = opened.call("stats", id=5, column=amount, side="left", lens=lens)["result"]
    assert (narrowed["rows"], narrowed["low"]) == (1, "30")
    assert opened.call("stats", id=6, column=amount, side="right", lens=lens)["result"]["rows"] == 0


def test_the_status_switches_do_not_change_a_comparison_s_column_stats(opened: Client) -> None:
    amount = _slot(opened, "amount")
    asked = [
        opened.call("stats", id=at, column=amount, side="right", lens={"statuses": statuses})
        for at, statuses in ((3, []), (4, ["added"]), (5, ["changed", "unchanged"]))
    ]
    assert [answer["result"]["rows"] for answer in asked] == [3, 3, 3]


@pytest.mark.parametrize(
    "params",
    [{"column": "amount"}, {"column": "amount", "side": "middle"}, {"side": "left"}],
)
def test_a_comparison_s_stats_without_a_column_and_a_side_are_invalid_params(
    opened: Client, params: dict[str, Any]
) -> None:
    if "column" in params:
        params = {**params, "column": _slot(opened, "amount")}
    assert opened.call("stats", id=3, **params)["error"]["code"] == protocol.INVALID_PARAMS


def test_a_comparison_s_stats_of_a_column_one_side_lacks_are_refused_there(
    client: Client, tmp_path: Path
) -> None:
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    right_rows = [(*row, "5") for row in RIGHT_ROWS]
    right = write_csv(tmp_path / "right.csv", right_rows, (*COLUMNS, "discount"))
    client.call("initialize")
    client.call("open", id=2, left=str(left), right=str(right))
    discount = _slot(client, "discount")
    assert client.call("stats", id=3, column=discount, side="right")["result"]["rows"] == 3
    failure = client.call("stats", id=4, column=discount, side="left")["error"]
    assert failure["code"] == protocol.INVALID_PARAMS
    assert failure["message"] == f"the left file has no column {discount!r}"


def test_a_cancelled_comparison_stats_pass_answers_cancelled(pair: tuple[str, str]) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    left, right = pair
    client.send(
        json.dumps(
            {"jsonrpc": "2.0", "id": 2, "method": "open", "params": {"left": left, "right": right}}
        )
    )
    client.run()
    amount = _slot(client, "amount")
    params = {"column": amount, "side": "left"}
    client.send(json.dumps({"jsonrpc": "2.0", "id": 3, "method": "stats", "params": params}))
    client.send(json.dumps({"jsonrpc": "2.0", "id": 4, "method": "stats", "params": params}))
    assert client.cancel(3) == []
    client.run_worker()
    assert not [line for line in map(json.loads, client.lines) if line.get("id") in (3, 4)]
    client.run()
    assert client.answer(3)["error"]["data"]["code"] == CANCELLED
    assert client.answer(4)["result"]["rows"] == 3


def test_a_comparison_s_filter_that_does_not_fit_is_refused_in_words(opened: Client) -> None:
    lens = {"filter_tree": {"kind": "condition", "column": "nowhere", "op": "=", "value": 1}}
    failure = opened.call("filter", id=3, lens=lens)["error"]
    assert failure["code"] == protocol.INVALID_PARAMS
    assert failure["message"] == "no column 'nowhere' to filter by"


@pytest.mark.parametrize(
    "filter",
    [
        "amount",
        [{"column": "amount", "kind": "sideways"}],
        [{"column": "nothing", "kind": "changed"}],
        [{"kind": "changed"}],
        [{"column": "amount"}],
        [{"column": None, "kind": "minor"}],
    ],
)
def test_a_filter_the_engine_cannot_use_is_an_invalid_params_error(
    opened: Client, filter: Any
) -> None:
    failure = opened.call("window", id=3, start=0, count=1, lens={"filter": filter})["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_locate_without_a_whole_number_is_an_invalid_params_error(opened: Client) -> None:
    failure = opened.call("locate", id=3, alignment_index="one")["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_the_map_is_answered_and_matched_to_its_request_id(opened: Client) -> None:
    """Where the differences are is seam 1's; that it arrives under its id is this layer's."""
    answer = opened.call("map", id=7, buckets=4)
    drawn = answer["result"]
    assert answer["id"] == 7
    assert drawn["buckets"] == len(drawn["changed"]) == 4
    assert set(drawn) == {"buckets", "rows", "changed", "added", "removed", "first", "last"}


def test_the_map_is_over_the_full_alignment_and_takes_no_lens(opened: Client) -> None:
    """A map of the filtered view would report that the differences are everywhere."""
    plain = opened.call("map", id=3, buckets=4)["result"]
    lensed = opened.call("map", id=4, buckets=4, lens={"statuses": EVERY_STATUS})["result"]
    assert plain == lensed


def test_a_map_without_a_whole_number_of_buckets_is_an_invalid_params_error(
    opened: Client,
) -> None:
    assert opened.call("map", id=3, buckets="four")["error"]["code"] == protocol.INVALID_PARAMS
    assert opened.call("map", id=4, buckets=0)["error"]["code"] == protocol.INVALID_PARAMS


# Reading the pair again
#
# A refresh is ``open`` again on the same live process with the same profile
# (ADR-0024). The engine never learns that a file changed — watching is the
# host's job — so what this layer owes is that a second ``open`` replaces the
# comparison, that a failed one leaves the previous alignment live, and that the
# side which did not change is not converted twice (ADR-0020).


def test_a_refresh_is_open_again_on_the_same_session(client: Client, tmp_path: Path) -> None:
    """The process already exists and already holds the profile. Nothing is spawned."""
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    right = write_csv(tmp_path / "right.csv", RIGHT_ROWS)
    client.call("initialize")
    before = client.call("open", id=2, left=str(left), right=str(right))["result"]

    write_csv(left, RIGHT_ROWS)
    after = client.call("open", id=3, left=str(left), right=str(right))["result"]

    assert before["summary"]["changed"] != after["summary"]["changed"]
    assert after["summary"]["changed"] == 0, "the two files are now the same file"


def test_a_window_after_a_refresh_is_of_the_new_alignment(client: Client, tmp_path: Path) -> None:
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    right = write_csv(tmp_path / "right.csv", RIGHT_ROWS)
    client.call("initialize")
    client.call("open", id=2, left=str(left), right=str(right))
    before = client.call("window", id=3, start=0, count=10)["result"]

    write_csv(left, RIGHT_ROWS)
    client.call("open", id=4, left=str(left), right=str(right))
    after = client.call("window", id=5, start=0, count=10)["result"]

    # Under the differences lens the refreshed pair is one [[collapsed run]]
    # standing for the whole file and nothing else: there is no longer anything
    # to show, and the view still accounts for every row (ADR-0012).
    assert before["total"] > after["total"]
    assert after["total"] == 1


def test_only_the_side_that_changed_is_converted_again(client: Client, tmp_path: Path) -> None:
    """The [[normalised parquet]] cache is keyed on path, mtime and size (ADR-0020)."""
    cache.discard()
    try:
        left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
        right = write_csv(tmp_path / "right.csv", RIGHT_ROWS)
        client.call("initialize")
        client.call("open", id=2, left=str(left), right=str(right))
        first = {parquet.name for parquet in cache.directory().glob("*.parquet")}

        write_csv(left, RIGHT_ROWS)
        client.call("open", id=3, left=str(left), right=str(right))
        second = {parquet.name for parquet in cache.directory().glob("*.parquet")}

        # The right file's parquet is the one it already had; the left file has
        # one more. An older parquet is kept rather than deleted, because the
        # previous alignment may still be scanning it.
        assert first < second
        assert len(second - first) == 1
    finally:
        cache.discard()


def test_a_refresh_that_reads_a_changed_file_scans_that_file_again(
    client: Client, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Its values may have changed, and the side that did not change is not scanned."""
    cache.discard()
    try:
        scanned = scans(monkeypatch)
        left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
        right = write_csv(tmp_path / "right.csv", RIGHT_ROWS)
        client.call("initialize")
        client.call("open", id=2, left=str(left), right=str(right))

        write_csv(left, [*LEFT_ROWS, ("5", "a much longer name", "50")])
        after = client.call("open", id=3, left=str(left), right=str(right))["result"]

        name = next(column for column in after["columns"] if column["name"] == "name")
        assert "a much longer name" in name["left_longest"]
        assert len(scanned) == 3
    finally:
        cache.discard()


def test_a_file_deleted_between_the_announcement_and_the_press_is_named(
    client: Client, tmp_path: Path
) -> None:
    """The user asked to re-read, and that is when they find out (ADR-0024)."""
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    right = write_csv(tmp_path / "right.csv", RIGHT_ROWS)
    client.call("initialize")
    client.call("open", id=2, left=str(left), right=str(right))

    left.unlink()
    failure = client.call("open", id=3, left=str(left), right=str(right))["error"]

    assert failure["data"]["code"] == UNREADABLE_FILE
    assert failure["data"]["path"] == str(left)


def test_a_refused_refresh_leaves_the_previous_alignment_live(
    client: Client, tmp_path: Path
) -> None:
    """Nothing blanks: the view is still showing what the last good read produced."""
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    right = write_csv(tmp_path / "right.csv", RIGHT_ROWS)
    client.call("initialize")
    opened = client.call("open", id=2, left=str(left), right=str(right))["result"]

    left.unlink()
    assert "error" in client.call("open", id=3, left=str(left), right=str(right))
    window = client.call("window", id=4, start=0, count=10)["result"]

    assert window["total"] > 0
    assert opened["summary"]["changed"] > 0


# The profile applied
#
# ``profile`` is the comparison recomputed under a profile the user applied, over
# the two tables this session already read (ADR-0011, ADR-0013). Not ``open``
# again: a file that moved on disk is announced and re-read only when the user
# says so (ADR-0024), and an apply is not that press.


def test_a_profile_before_a_comparison_is_open_is_refused(client: Client) -> None:
    client.call("initialize")
    failure = client.call("profile", id=2, profile={})["error"]
    assert failure["code"] == protocol.INVALID_REQUEST


def test_a_profile_recomputes_without_reading_either_file_again(
    client: Client, tmp_path: Path
) -> None:
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    right = write_csv(tmp_path / "right.csv", RIGHT_ROWS)
    client.call("initialize")
    before = client.call("open", id=2, left=str(left), right=str(right))["result"]

    write_csv(left, RIGHT_ROWS)
    after = client.call("profile", id=3, profile={"key": ["id"], "origin": "chosen"})["result"]

    assert after["summary"] == before["summary"], "the left file on disk is not the one compared"


def test_a_profile_answers_as_open_does_and_says_what_it_was_applied_as(opened: Client) -> None:
    applied = opened.call(
        "profile",
        id=3,
        profile={
            "key": ["id"],
            "ignored": ["name"],
            "rules": {"case_only": True},
            "epsilon": 0.5,
            "origin": "chosen",
        },
    )["result"]

    assert set(applied) >= {"columns", "key", "summary", "note", "profile", "dropped"}
    assert applied["key"] == {"columns": ["id"], "origin": "chosen"}
    assert applied["profile"]["key"] == ["id"]
    assert applied["profile"]["ignored"] == ["name"]
    assert applied["profile"]["rules"]["case_only"] is True
    assert applied["profile"]["epsilon"] == 0.5
    assert applied["profile"]["origin"] == "chosen"


def test_a_profile_that_says_nothing_about_epsilon_is_compared_at_the_default(
    opened: Client,
) -> None:
    """Absent and zero are different answers (ADR-0006).

    A pair nobody has configured gets the tolerance the engine ships with; a
    user who turned it off gets exactly that back, and nothing puts it on again
    under them.
    """
    absent = opened.call("profile", id=3, profile={"key": ["id"], "origin": "chosen"})["result"]
    off = opened.call("profile", id=4, profile={"key": ["id"], "epsilon": 0, "origin": "chosen"})[
        "result"
    ]

    assert absent["profile"]["epsilon"] == DEFAULT_EPSILON
    assert off["profile"]["epsilon"] == 0


def test_an_epsilon_that_is_not_a_tolerance_is_refused(opened: Client) -> None:
    for asked in ("lots", -1, float("inf"), float("nan")):
        failed = opened.call("profile", id=5, profile={"epsilon": asked, "origin": "chosen"})
        assert failed["error"]["code"] == protocol.INVALID_PARAMS, asked


def test_a_role_naming_no_column_is_dropped_and_said_to_be(opened: Client) -> None:
    """The role does nothing here, and comes back so the host can write it back.

    A profile remembered for a pair of paths outlives the layout it was written
    against, and losing a key the user chose to a file that renamed its columns
    would be the comparison deciding something the user did not.
    """
    applied = opened.call(
        "profile",
        id=3,
        profile={"key": ["id"], "ignored": ["gone"], "origin": "chosen"},
    )["result"]

    assert applied["key"]["columns"] == ["id"]
    assert applied["profile"]["ignored"] == []
    assert applied["dropped"] == {"key": [], "ignored": ["gone"]}


def test_nothing_is_dropped_from_a_profile_the_layout_can_place(opened: Client) -> None:
    applied = opened.call("profile", id=3, profile={"key": ["id"], "origin": "chosen"})["result"]
    assert applied["dropped"] == {"key": [], "ignored": []}


def test_open_says_the_key_it_proposed_in_the_profile_too(opened: Client) -> None:
    opening = opened.answer(2)["result"]
    assert opening["profile"]["key"] == opening["key"]["columns"] == ["id"]
    assert opening["profile"]["origin"] == "proposed"


def test_a_chosen_profile_with_no_key_is_not_proposed_one(opened: Client) -> None:
    """Removing every key column is a choice, and the fallback is unkeyed alignment (ADR-0013)."""
    applied = opened.call("profile", id=3, profile={"origin": "chosen"})["result"]
    assert applied["key"] == {"columns": [], "origin": "chosen"}
    assert applied["profile"]["key"] == []


def test_a_proposed_key_that_is_kept_stays_proposed(opened: Client) -> None:
    """A rule changed under a proposed key is not the user choosing that key."""
    applied = opened.call(
        "profile", id=3, profile={"key": ["id"], "origin": "proposed", "rules": {"case_only": True}}
    )["result"]
    assert applied["key"] == {"columns": ["id"], "origin": "proposed"}


def test_an_origin_nobody_has_is_an_invalid_params_error(opened: Client) -> None:
    failure = opened.call("profile", id=3, profile={"origin": "guessed"})["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_an_ignored_column_still_counts_its_differences_as_unimportant(opened: Client) -> None:
    """Counted and marked even while ignored (ADR-0004): it moves tier and does not vanish."""
    applied = opened.call(
        "profile", id=3, profile={"key": ["id"], "ignored": ["name"], "origin": "chosen"}
    )["result"]
    assert applied["summary"]["column_differences"] == {"name": {"changed": 0, "minor": 1}}


def test_a_profile_reports_only_the_phases_it_runs(opened: Client) -> None:
    opened.call("profile", id=3, profile={"origin": "chosen"})
    phases = [
        message["params"]["phase"]
        for message in opened.notifications()
        if message["params"]["id"] == 3
    ]
    assert phases == ["aligning", "indexing"]


# Sources: which sheet, and how a csv is read
#
# Profile fields like any other (spec, stage 3), except that an apply which
# changes one has to read that side again: the tables the engine holds are of
# the old sheet. Only the side whose source moved is read.


def workbook(path: Path, sheets: dict[str, list[tuple[str, ...]]]) -> str:
    """A workbook of several sheets, each a header and its rows of text."""
    return str(
        xlsx.write_sheets(
            path,
            [
                (
                    name,
                    [xlsx.text_row(at, *row) for at, row in enumerate(rows, start=1)],
                    f"A1:{xlsx.column_letter(len(rows[0]) - 1)}{len(rows)}",
                )
                for name, rows in sheets.items()
            ],
        )
    )


@pytest.fixture
def sheets(client: Client, tmp_path: Path) -> Client:
    """A pair of two-sheet workbooks, open. ``A`` keys on ``id`` and ``B`` on ``code``."""
    both: dict[str, list[tuple[str, ...]]] = {
        "A": [("id", "x"), ("1", "a"), ("2", "b")],
        "B": [("note", "code"), ("n", "10"), ("m", "20"), ("o", "30")],
    }
    client.call("initialize")
    opened = client.call(
        "open",
        id=2,
        left=workbook(tmp_path / "left.xlsx", both),
        right=workbook(tmp_path / "right.xlsx", both),
    )
    assert "result" in opened, opened
    return client


def test_open_says_what_each_file_offered_and_how_it_was_read(sheets: Client) -> None:
    files = sheets.answer(2)["result"]["files"]
    assert files["left"]["format"] == "xlsx"
    assert files["left"]["sheets"] == ["A", "B"]
    assert files["left"]["sheet"] == "A"
    assert files["right"]["missing_sheet"] is None


def test_a_csv_says_the_delimiter_and_encoding_it_was_read_with(opened: Client) -> None:
    left = opened.answer(2)["result"]["files"]["left"]
    assert left["format"] == "csv"
    assert left["delimiter"] == left["detected_delimiter"] == ","
    assert left["encoding"] == left["detected_encoding"] == "utf-8"


def test_an_apply_reads_the_sheet_the_profile_picks(sheets: Client) -> None:
    answer = sheets.call(
        "profile",
        id=3,
        profile={"left": {"sheet": "B"}, "right": {"sheet": "B"}, "origin": "chosen"},
    )["result"]
    assert [column["name"] for column in answer["columns"]] == ["note", "code"]
    assert answer["files"]["left"]["sheet"] == "B"
    assert answer["profile"]["left"] == {
        "sheet": "B",
        "delimiter": None,
        "encoding": None,
        "header_row": 0,
    }


def test_an_apply_that_changes_one_side_s_source_reads_that_side_only(sheets: Client) -> None:
    sheets.call("profile", id=3, profile={"right": {"sheet": "B"}, "origin": "chosen"})
    phases = [
        message["params"]["phase"]
        for message in sheets.notifications()
        if message["params"]["id"] == 3
    ]
    assert phases == ["reading-right", "aligning", "indexing"]


def test_an_apply_reads_a_csv_side_again_at_the_delimiter_it_picks(
    client: Client, tmp_path: Path
) -> None:
    left = tmp_path / "left.csv"
    left.write_text("id;x\n1;a\n2;b\n")
    right = tmp_path / "right.csv"
    right.write_text("id;x\n1;a\n2;c\n")
    client.call("initialize")
    misread = client.call(
        "open",
        id=2,
        left=str(left),
        right=str(right),
        profile={"left": {"delimiter": ","}, "right": {"delimiter": ","}, "origin": "chosen"},
    )["result"]
    assert [column["name"] for column in misread["columns"]] == ["id;x"]

    answer = client.call(
        "profile",
        id=3,
        profile={**misread["profile"], "right": {"delimiter": ";"}},
    )["result"]

    phases = [
        message["params"]["phase"]
        for message in client.notifications()
        if message["params"]["id"] == 3
    ]
    assert phases == ["reading-right", "aligning", "indexing"]
    assert answer["files"]["right"]["delimiter"] == ";"
    assert answer["files"]["right"]["detected_delimiter"] == ";"
    assert answer["files"]["left"]["delimiter"] == ","
    assert answer["profile"]["right"] == {
        "sheet": None,
        "delimiter": ";",
        "encoding": None,
        "header_row": 0,
    }


def test_an_apply_reads_a_side_again_from_the_header_row_it_picks(
    client: Client, tmp_path: Path
) -> None:
    """The [[header row]] is a [[source]] setting: only the side whose one changed is read
    (ADR-0064)."""
    left = tmp_path / "left.csv"
    left.write_text("Report,2026\nid,x\n1,a\n")
    right = tmp_path / "right.csv"
    right.write_text("id,x\n1,b\n")
    client.call("initialize")
    opening = client.call("open", id=2, left=str(left), right=str(right))["result"]
    assert opening["files"]["left"]["header_row"] == 0

    answer = client.call(
        "profile",
        id=3,
        profile={**opening["profile"], "left": {"header_row": 1}, "origin": "chosen"},
    )["result"]

    phases = [
        message["params"]["phase"]
        for message in client.notifications()
        if message["params"]["id"] == 3
    ]
    assert phases == ["reading-left", "aligning", "indexing"]
    assert [column["name"] for column in answer["columns"]] == ["id", "x"]
    assert answer["files"]["left"]["header_row"] == 1
    assert answer["files"]["right"]["header_row"] == 0
    assert answer["profile"]["left"]["header_row"] == 1


def test_an_apply_reads_a_side_with_no_header_row(client: Client, tmp_path: Path) -> None:
    """None is ``"none"`` on the wire, in the source and in what reading found (ADR-0084)."""
    left = tmp_path / "left.csv"
    left.write_text("1,a\n2,b\n")
    right = tmp_path / "right.csv"
    right.write_text("1,a\n2,c\n")
    client.call("initialize")
    opening = client.call("open", id=2, left=str(left), right=str(right))["result"]
    bare = {"header_row": "none"}

    answer = client.call(
        "profile",
        id=3,
        profile={**opening["profile"], "left": bare, "right": bare, "origin": "chosen"},
    )["result"]

    assert [column["name"] for column in answer["columns"]] == ["column 1", "column 2"]
    assert answer["files"]["left"]["header_row"] == "none"
    assert answer["profile"]["right"]["header_row"] == "none"


def test_an_apply_that_leaves_the_sources_alone_reads_nothing(sheets: Client) -> None:
    sheets.call("profile", id=3, profile={"left": {"sheet": None}, "origin": "chosen"})
    phases = [
        message["params"]["phase"]
        for message in sheets.notifications()
        if message["params"]["id"] == 3
    ]
    assert phases == ["aligning", "indexing"]


def test_a_new_sheet_under_a_proposed_key_is_proposed_a_key_of_its_own(sheets: Client) -> None:
    """The proposal was the engine's, about the old sheet; a person has not touched it."""
    opening = sheets.answer(2)["result"]
    assert opening["key"] == {"columns": ["id"], "origin": "proposed"}

    moved = sheets.call(
        "profile",
        id=3,
        profile={**opening["profile"], "left": {"sheet": "B"}, "right": {"sheet": "B"}},
    )["result"]

    assert moved["key"] == {"columns": ["code"], "origin": "proposed"}


def test_a_new_sheet_under_a_chosen_key_keeps_it(sheets: Client) -> None:
    moved = sheets.call(
        "profile",
        id=3,
        profile={
            "key": ["id"],
            "origin": "chosen",
            "left": {"sheet": "B"},
            "right": {"sheet": "B"},
        },
    )["result"]

    assert moved["key"]["columns"] == []
    assert moved["dropped"]["key"] == ["id"]


def test_a_sheet_the_workbook_does_not_have_opens_the_first_and_says_so(
    client: Client, tmp_path: Path
) -> None:
    path = workbook(tmp_path / "book.xlsx", {"Only": [("id",), ("1",)]})
    client.call("initialize")
    answer = client.call(
        "open", id=2, left=path, right=path, profile={"left": {"sheet": "Gone"}, "origin": "chosen"}
    )["result"]
    assert answer["files"]["left"]["sheet"] == "Only"
    assert answer["files"]["left"]["missing_sheet"] == "Gone"
    assert answer["profile"]["left"]["sheet"] == "Gone", "the pick is kept, not forgotten"


@pytest.mark.parametrize(
    "source",
    [
        "B",
        {"sheet": 3},
        {"delimiter": 3},
        {"encoding": 3},
        {"header_row": "3"},
        {"header_row": "None"},
        {"header_row": 2.5},
        {"header_row": True},
        {"colour": "red"},
    ],
)
def test_a_source_the_engine_cannot_use_is_an_invalid_params_error(
    opened: Client, source: Any
) -> None:
    failure = opened.call("profile", id=3, profile={"left": source, "origin": "chosen"})["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


# Cancelling a recomputation
#
# ``cancel`` is a notification naming the request it is about. It marks that
# request and the next phase boundary unwinds it: the request answers
# ``cancelled`` and the previous good alignment stays live (ADR-0018).


def test_a_cancelled_profile_answers_cancelled_and_leaves_the_previous_alignment_live(
    pair: tuple[str, str],
) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    left, right = pair
    client.send(
        json.dumps(
            {"jsonrpc": "2.0", "id": 2, "method": "open", "params": {"left": left, "right": right}}
        )
    )
    client.run()
    before = client.call("window", id=3, start=0, count=10)["result"]

    client.send(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 4,
                "method": "profile",
                "params": {"profile": {"origin": "chosen", "ignored": ["name"]}},
            }
        )
    )
    assert client.cancel(4) == [], "a notification is answered with nothing"
    client.run()

    failure = client.answer(4)["error"]
    assert failure["data"]["code"] == CANCELLED
    assert failure["code"] == protocol.NUMBERS[CANCELLED]
    assert client.call("window", id=5, start=0, count=10)["result"] == before


def test_a_cancel_between_phases_unwinds_at_the_boundary(opened: Client) -> None:
    """The cancel lands mid-flight, and the work after the boundary is never adopted."""
    before = opened.call("map", id=3, buckets=4)["result"]
    lines = opened.lines

    def emit(line: str) -> None:
        lines.append(line)
        message = json.loads(line)
        if message.get("method") == protocol.PROGRESS and message["params"] == {
            "id": 4,
            "phase": "aligning",
        }:
            opened.cancel(4)

    opened.session._emit = emit
    answer = opened.call("profile", id=4, profile={"origin": "chosen"})

    assert answer["error"]["data"]["code"] == CANCELLED
    assert opened.call("map", id=5, buckets=4)["result"] == before


def test_a_second_apply_cancels_the_first_by_its_id(pair: tuple[str, str]) -> None:
    """What ADR-0013's re-apply resolves to: the first is cancelled by id, the second lands."""
    client = Client(deferred=True)
    client.call("initialize")
    left, right = pair
    client.send(
        json.dumps(
            {"jsonrpc": "2.0", "id": 2, "method": "open", "params": {"left": left, "right": right}}
        )
    )
    client.run()

    for id, ignored in ((3, ["name"]), (4, ["amount"])):
        client.send(
            json.dumps(
                {
                    "jsonrpc": "2.0",
                    "id": id,
                    "method": "profile",
                    "params": {"profile": {"origin": "chosen", "ignored": ignored}},
                }
            )
        )
    client.cancel(3)
    client.run()

    assert client.answer(3)["error"]["data"]["code"] == CANCELLED
    assert client.answer(4)["result"]["profile"]["ignored"] == ["amount"]


def test_a_recomputation_under_an_id_still_running_is_refused(pair: tuple[str, str]) -> None:
    """An id is what a cancel is addressed to, so two live under one would make it ambiguous."""
    client = Client(deferred=True)
    client.call("initialize")
    left, right = pair
    client.send(
        json.dumps(
            {"jsonrpc": "2.0", "id": 2, "method": "open", "params": {"left": left, "right": right}}
        )
    )
    client.run()

    request = {"jsonrpc": "2.0", "id": 3, "method": "profile", "params": {"profile": {}}}
    client.send(json.dumps(request))
    (refused,) = [message for message in client.send(json.dumps(request)) if "id" in message]
    client.run()

    assert refused["error"]["code"] == protocol.INVALID_REQUEST
    answers = [m for m in map(json.loads, client.lines) if m.get("id") == 3 and "result" in m]
    assert len(answers) == 1


def test_a_cancel_for_a_request_already_answered_changes_nothing(opened: Client) -> None:
    assert opened.cancel(2) == []
    assert "result" in opened.call("window", id=3, start=0, count=10)


def test_a_question_asked_while_the_first_open_runs_waits_for_it(pair: tuple[str, str]) -> None:
    """With nothing live yet there is no previous alignment to answer from."""
    client = Client(deferred=True)
    client.call("initialize")
    left, right = pair
    client.send(
        json.dumps(
            {"jsonrpc": "2.0", "id": 2, "method": "open", "params": {"left": left, "right": right}}
        )
    )
    client.send(
        json.dumps(
            {"jsonrpc": "2.0", "id": 3, "method": "window", "params": {"start": 0, "count": 10}}
        )
    )
    client.run()
    assert "result" in client.answer(3)


def test_a_question_asked_while_a_profile_runs_is_answered_from_the_live_alignment(
    opened: Client,
) -> None:
    """The grid keeps scrolling while the user waits for an apply (ADR-0013)."""
    client = Client(deferred=True)
    client.session._comparison = opened.session._comparison
    client.session._initialized = True
    client.send(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 3,
                "method": "profile",
                "params": {"profile": {"origin": "chosen"}},
            }
        )
    )
    answers = client.send(
        json.dumps(
            {"jsonrpc": "2.0", "id": 4, "method": "window", "params": {"start": 0, "count": 10}}
        )
    )
    assert [answer["id"] for answer in answers] == [4]


def test_the_process_answers_a_window_beside_a_cancelled_profile(pair: tuple[str, str]) -> None:
    """Over real pipes and a real thread: every request is answered, once."""
    left, right = pair
    requests = [
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
        {"jsonrpc": "2.0", "id": 2, "method": "open", "params": {"left": left, "right": right}},
        {
            "jsonrpc": "2.0",
            "id": 3,
            "method": "profile",
            "params": {"profile": {"origin": "chosen"}},
        },
        {"jsonrpc": "2.0", "method": "cancel", "params": {"id": 3}},
        {"jsonrpc": "2.0", "id": 4, "method": "window", "params": {"start": 0, "count": 5}},
    ]
    done = subprocess.run(
        [sys.executable, "-m", "captain_grid_engine"],
        input="".join(json.dumps(request) + "\n" for request in requests),
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    answers = [json.loads(line) for line in done.stdout.splitlines() if '"id"' in line]
    answered = [message["id"] for message in answers if "id" in message]
    assert sorted(answered) == [1, 2, 3, 4]
    third = next(message for message in answers if message.get("id") == 3)
    assert "result" in third or third["error"]["data"]["code"] == CANCELLED
    assert "result" in next(message for message in answers if message.get("id") == 4)


# The exchange
#
# ``exchange`` compares the two tables held in the other direction (ADR-0067).
# The result is the result of opening the pair in that order, and no file is
# read again.

WIDER = (*COLUMNS, "note")
"""The right file's columns: one more than the left's, so one column is one-sided."""


def two_files(folder: Path) -> tuple[str, str]:
    """Orphans on both sides and a column only the right file has."""
    left = write_csv(folder / "a.csv", [*LEFT_ROWS, ("5", "erin", "50")])
    right_rows = [
        ("1", "alice", "10"),
        ("2", "bobby", "20"),
        ("5", "erin", "50"),
        ("9", "zed", "99"),
    ]
    right = write_csv(folder / "b.csv", [(*row, "x") for row in right_rows], WIDER)
    return str(left), str(right)


def seen(client: Client, first: int) -> list[Any]:
    """What a front end asks of a comparison: a window and the map."""
    return [
        client.call("window", id=first, start=0, count=50)["result"],
        client.call("map", id=first + 1, buckets=8)["result"],
    ]


@pytest.mark.parametrize(
    "profile", [{"key": ["id"], "origin": "chosen"}, {"origin": "chosen"}], ids=["keyed", "unkeyed"]
)
def test_an_exchange_gives_what_opening_the_pair_the_other_way_gives(
    tmp_path: Path, profile: dict[str, Any]
) -> None:
    a, b = two_files(tmp_path)
    exchanged = Client()
    exchanged.call("initialize")
    exchanged.call("open", id=2, left=a, right=b, profile=profile)
    reply = exchanged.call("exchange", id=3)["result"]

    fresh = Client()
    fresh.call("initialize")
    opened = fresh.call("open", id=2, left=b, right=a, profile=profile)["result"]

    assert reply == opened
    assert reply["summary"]["added"] and reply["summary"]["removed"]
    assert seen(exchanged, 4) == seen(fresh, 4)


def test_two_exchanges_give_back_the_first_reply(tmp_path: Path) -> None:
    a, b = two_files(tmp_path)
    client = Client()
    client.call("initialize")
    first = client.call("open", id=2, left=a, right=b)["result"]
    before = seen(client, 3)

    client.call("exchange", id=5)
    again = client.call("exchange", id=6)["result"]

    assert again == first
    assert seen(client, 7) == before


def test_an_exchange_before_a_comparison_is_open_is_refused_as_a_profile_is(
    client: Client,
) -> None:
    client.call("initialize")
    exchange = client.call("exchange", id=2)["error"]
    profile = client.call("profile", id=3, profile={})["error"]
    assert exchange["code"] == profile["code"] == protocol.INVALID_REQUEST


def test_an_exchange_reads_neither_file_again(client: Client, tmp_path: Path) -> None:
    a, b = two_files(tmp_path)
    client.call("initialize")
    before = client.call("open", id=2, left=a, right=b)["result"]

    write_csv(Path(a), RIGHT_ROWS)
    after = client.call("exchange", id=3)["result"]

    assert after["summary"]["added"] == before["summary"]["removed"]
    assert after["summary"]["removed"] == before["summary"]["added"]
    phases = [m["params"]["phase"] for m in client.notifications() if m["params"]["id"] == 3]
    assert phases == ["aligning", "indexing"]


def test_each_side_s_source_goes_with_its_file(sheets: Client) -> None:
    sheets.call("profile", id=3, profile={"right": {"sheet": "B"}, "origin": "chosen"})
    reply = sheets.call("exchange", id=4)["result"]
    assert reply["profile"]["left"]["sheet"] == "B"
    assert reply["profile"]["right"]["sheet"] is None
    assert reply["files"]["left"]["sheet"] == "B"
    assert reply["files"]["right"]["sheet"] == "A"

    applied = sheets.call("profile", id=5, profile=reply["profile"])["result"]
    phases = [m["params"]["phase"] for m in sheets.notifications() if m["params"]["id"] == 5]
    assert phases == ["aligning", "indexing"], "the sources held are the profile's"
    assert applied["files"] == reply["files"]


def test_a_proposed_key_stays_proposed_after_an_exchange(opened: Client) -> None:
    proposed = opened.answer(2)["result"]["key"]
    assert proposed["origin"] == "proposed"
    assert opened.call("exchange", id=3)["result"]["key"] == proposed


def test_a_side_with_no_file_goes_with_its_side(client: Client, pair: tuple[str, str]) -> None:
    left, _ = pair
    client.call("initialize")
    client.call("open", id=2, left=left, right=None)
    reply = client.call("exchange", id=3)["result"]
    assert reply["summary"]["added"] == 3
    assert reply["summary"]["removed"] == 0


def test_a_cancelled_exchange_leaves_the_held_pair_as_it_was(opened: Client) -> None:
    before = seen(opened, 3)
    lines = opened.lines

    def emit(line: str) -> None:
        lines.append(line)
        message = json.loads(line)
        if message.get("method") == protocol.PROGRESS and message["params"] == {
            "id": 5,
            "phase": "aligning",
        }:
            opened.cancel(5)

    opened.session._emit = emit
    assert opened.call("exchange", id=5)["error"]["data"]["code"] == CANCELLED
    assert seen(opened, 6) == before
    opened.session._emit = lines.append
    reply = opened.call("profile", id=8, profile={"origin": "chosen"})["result"]
    assert reply["files"]["left"] == opened.answer(2)["result"]["files"]["left"]


# The viewer
#
# Its methods sit beside the comparison's and share the handshake, the error
# envelope and cancellation. What a column's type is and what a window's cells
# say is ``test_viewer.py``'s; here only that the answers arrive, in shape.


@pytest.fixture
def source(tmp_path: Path) -> str:
    """One csv, for a viewer to open."""
    return str(write_csv(tmp_path / "left.csv", LEFT_ROWS))


def test_a_viewer_cannot_open_a_file_before_the_handshake(client: Client, source: str) -> None:
    failure = client.call("viewer/open", path=source)["error"]
    assert "initialize" in failure["message"]


def test_a_viewer_opens_a_file_and_a_window_paints_it(client: Client, source: str) -> None:
    client.call("initialize")
    opened = client.call("viewer/open", id=2, path=source)["result"]
    assert [column["name"] for column in opened["columns"]] == list(COLUMNS)
    assert set(opened["columns"][0]) == {"key", "name", "type", "longest", "unreadable"}
    assert opened["rows"] == len(LEFT_ROWS)
    assert opened["file"]["format"] == "csv"

    window = client.call("viewer/window", id=3, start=0, count=2)["result"]
    assert window["start"] == 0
    assert window["total"] == len(LEFT_ROWS)
    assert [entry["row"] for entry in window["entries"]] == [0, 1]
    assert set(window["entries"][0]) == {
        "position",
        "row",
        *(column["key"] for column in opened["columns"]),
    }


def test_a_viewer_opens_under_a_source_and_says_what_it_read_with(
    client: Client, source: str
) -> None:
    client.call("initialize")
    opened = client.call("viewer/open", id=2, path=source, source={"delimiter": ";"})["result"]
    assert opened["file"]["delimiter"] == ";"
    assert opened["file"]["detected_delimiter"] == ","


def test_a_viewer_s_source_in_the_wrong_shape_is_an_invalid_params_error(
    client: Client, source: str
) -> None:
    client.call("initialize")
    failure = client.call("viewer/open", id=2, path=source, source={"delimiter": 3})["error"]
    assert failure["code"] == protocol.INVALID_PARAMS
    assert failure["message"].startswith("source.delimiter")


@pytest.mark.parametrize("delimiter", ["::", "§", ""])
def test_a_delimiter_that_is_not_one_ascii_character_is_refused_as_the_setting_s(
    client: Client, source: str, delimiter: str
) -> None:
    """The reader's refusal, in its words, from the bar as from the command line: the file
    is not at fault, so the refusal carries no fingerprint to report it by."""
    client.call("initialize")
    failure = client.call("viewer/open", id=2, path=source, source={"delimiter": delimiter})[
        "error"
    ]
    assert failure["data"]["code"] == UNREADABLE_FILE
    assert failure["data"]["refused"] == "delimiter"
    assert "a delimiter is one ASCII character" in failure["message"]
    assert "fingerprint" not in failure["data"]


@pytest.mark.parametrize("encoding", ["klingon", "base64", ""])
def test_an_encoding_python_has_no_text_codec_for_is_refused_as_the_setting_s(
    client: Client, source: str, encoding: str
) -> None:
    """As a delimiter is: in the reader's words, with no fingerprint to report the file by."""
    client.call("initialize")
    failure = client.call("viewer/open", id=2, path=source, source={"encoding": encoding})["error"]
    assert failure["data"]["code"] == UNREADABLE_FILE
    assert failure["data"]["refused"] == "encoding"
    assert "an encoding is a text codec Python knows" in failure["message"]
    assert "fingerprint" not in failure["data"]


def test_a_header_row_past_the_file_s_end_is_refused_as_the_setting_s(
    client: Client, source: str
) -> None:
    """As a delimiter is: in the reader's words, with no fingerprint to report the file by."""
    client.call("initialize")
    failure = client.call("viewer/open", id=2, path=source, source={"header_row": 500})["error"]
    assert failure["data"]["code"] == UNREADABLE_FILE
    assert failure["data"]["refused"] == "header_row"
    assert "its header row is set past its last row" in failure["message"]
    assert "fingerprint" not in failure["data"]


def test_a_viewer_reads_from_the_header_row_its_source_names(
    client: Client, tmp_path: Path
) -> None:
    path = tmp_path / "titled.csv"
    path.write_text("Monthly report\nid,name\n1,Alice\n")
    client.call("initialize")
    opened = client.call("viewer/open", id=2, path=str(path), source={"header_row": 1})["result"]
    assert opened["file"]["header_row"] == 1
    assert [column["name"] for column in opened["columns"]] == ["id", "name"]


def test_a_viewer_reads_a_file_with_no_header_row(client: Client, tmp_path: Path) -> None:
    path = tmp_path / "bare.csv"
    path.write_text("1,Alice\n")
    client.call("initialize")
    opened = client.call("viewer/open", id=2, path=str(path), source={"header_row": "none"})[
        "result"
    ]
    assert opened["file"]["header_row"] == "none"
    assert [column["name"] for column in opened["columns"]] == ["column 1", "column 2"]


def test_an_encoding_off_the_offered_list_reads_a_viewer_s_file(
    client: Client, tmp_path: Path
) -> None:
    path = tmp_path / "dos.csv"
    path.write_bytes("id,name\n1,Café\n".encode("cp437"))
    client.call("initialize")
    opened = client.call("viewer/open", id=2, path=str(path), source={"encoding": "cp437"})[
        "result"
    ]
    assert opened["file"]["encoding"] == "cp437"
    assert opened["file"]["detected_encoding"] == "windows-1252"


def test_a_viewer_opened_again_reads_the_file_again(client: Client, tmp_path: Path) -> None:
    """A refresh is ``viewer/open`` again on the same process (ADR-0024)."""
    path = write_csv(tmp_path / "moving.csv", LEFT_ROWS)
    client.call("initialize")
    client.call("viewer/open", id=2, path=str(path))
    write_csv(path, LEFT_ROWS[:1])
    again = client.call("viewer/open", id=3, path=str(path))["result"]
    assert again["rows"] == 1
    assert client.call("viewer/window", id=4, start=0, count=10)["result"]["total"] == 1


def test_a_viewer_that_fails_to_open_again_keeps_what_it_had(
    client: Client, tmp_path: Path
) -> None:
    path = write_csv(tmp_path / "going.csv", LEFT_ROWS)
    client.call("initialize")
    client.call("viewer/open", id=2, path=str(path))
    path.unlink()
    assert "error" in client.call("viewer/open", id=3, path=str(path))
    window = client.call("viewer/window", id=4, start=0, count=10)["result"]
    assert window["total"] == len(LEFT_ROWS)


def test_a_viewer_s_window_is_spliced_in_as_polars_wrote_it(client: Client, source: str) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    client.call("viewer/window", id=3, start=0, count=2)
    line = next(written for written in client.lines if '"id": 3' in written)
    assert '"entries": [{"position":0,' in line


def test_a_viewer_s_window_is_asked_under_a_sort(client: Client, source: str) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    lens = {"sort": [{"column": "0", "direction": "descending"}]}
    window = client.call("viewer/window", id=3, start=0, count=100, lens=lens)["result"]
    rows = [entry["row"] for entry in window["entries"]]
    assert sorted(rows) == list(range(len(LEFT_ROWS)))
    assert rows != sorted(rows)
    assert [entry["position"] for entry in window["entries"]] == list(range(len(LEFT_ROWS)))


def test_a_viewer_locates_a_row_under_a_sort(client: Client, source: str) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    lens = {"sort": [{"column": "0", "direction": "descending"}]}
    window = client.call("viewer/window", id=3, start=0, count=100, lens=lens)["result"]
    last = window["entries"][-1]["row"]
    found = client.call("viewer/locate", id=4, row=last, lens=lens)["result"]
    assert found == {"position": len(LEFT_ROWS) - 1}


def test_a_viewer_sorted_by_a_column_it_does_not_have_is_an_invalid_params_error(
    client: Client, source: str
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    lens = {"sort": [{"column": "99", "direction": "ascending"}]}
    failure = client.call("viewer/window", id=3, start=0, count=10, lens=lens)["error"]
    assert failure["code"] == protocol.INVALID_PARAMS
    assert "99" in failure["message"]


def test_a_viewer_s_sort_in_the_wrong_shape_is_an_invalid_params_error(
    client: Client, source: str
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    failure = client.call("viewer/locate", id=3, row=0, lens={"sort": "id"})["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def _term(text: str) -> dict[str, Any]:
    return {"kind": "term", "text": text}


def test_a_viewer_s_window_is_asked_under_a_filter(client: Client, source: str) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    lens = {
        "sort": [],
        "filter_tree": {"kind": "and", "of": [_term("o"), {"kind": "not", "of": _term("bob")}]},
    }
    window = client.call("viewer/window", id=3, start=0, count=100, lens=lens)["result"]
    assert window["total"] == 1
    assert [(entry["position"], entry["row"]) for entry in window["entries"]] == [(0, 2)]


def test_a_viewer_locates_a_row_under_a_filter(client: Client, source: str) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    lens = {"filter_tree": {"kind": "or", "of": [_term("bob"), _term("carol")]}}
    assert client.call("viewer/locate", id=3, row=2, lens=lens)["result"] == {"position": 1}


def test_a_viewer_s_filter_runs_and_answers_how_many_rows_it_lets_through(
    client: Client, source: str
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    lens = {"sort": [], "filter_tree": {"kind": "or", "of": [_term("bob"), _term("carol")]}}
    assert client.call("viewer/filter", id=3, lens=lens)["result"] == {"rows": 2}


def test_a_viewer_s_windows_are_answered_while_a_filter_runs(source: str) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    client.run()
    lens = {"filter_tree": _term("bob")}
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 3, "method": "viewer/filter", "params": {"lens": lens}})
    )
    window = client.call("viewer/window", id=4, start=0, count=10)["result"]
    assert window["total"] == len(LEFT_ROWS)
    client.run()
    assert client.answer(3)["result"] == {"rows": 1}


def test_a_cancelled_filter_answers_cancelled(source: str) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    client.run()
    client.send(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 3,
                "method": "viewer/filter",
                "params": {"lens": {"filter_tree": _term("bob")}},
            }
        )
    )
    assert client.cancel(3) == []
    client.run()
    assert client.answer(3)["error"]["data"]["code"] == CANCELLED


def test_a_viewer_s_filter_carries_a_column_condition(client: Client, source: str) -> None:
    client.call("initialize")
    opened = client.call("viewer/open", id=2, path=source)["result"]
    name = next(column for column in opened["columns"] if column["type"] == "text")
    lens = {"filter_tree": {"kind": "condition", "column": name["key"], "op": "~", "value": "bob"}}
    assert client.call("viewer/filter", id=3, lens=lens)["result"] == {"rows": 1}


def test_a_comparison_s_selection_is_answered_as_the_text_a_spreadsheet_pastes(
    opened: Client,
) -> None:
    rows = [{"sorted": False, "first": 0, "last": 0}]
    answer = opened.call(
        "copy",
        id=3,
        lens={"statuses": EVERY_STATUS},
        rows=rows,
        opened=[],
        columns=["name"],
        sides=["left", "right"],
        header=True,
    )
    assert answer["result"]["text"].split("\r\n")[0] == "name\tname"


def test_a_comparison_copies_every_row_shown_for_no_rows(opened: Client) -> None:
    answer = opened.call(
        "copy", id=3, rows=None, opened=[], columns=["id"], sides=["left"], header=False
    )
    assert answer["result"]["text"] != ""


@pytest.mark.parametrize(
    "params",
    [
        {"rows": "all"},
        {"rows": [{"sorted": False, "first": 0}]},
        {"rows": [{"sorted": "no", "first": 0, "last": 1}]},
        {"opened": [[0]]},
        {"columns": "id"},
        {"columns": ["nothing"]},
        {"sides": ["middle"]},
        {"header": "yes"},
    ],
)
def test_a_copy_the_engine_cannot_read_is_an_invalid_params_error(
    opened: Client, params: dict[str, Any]
) -> None:
    asked = {
        "rows": None,
        "opened": [],
        "columns": ["id"],
        "sides": ["left"],
        "header": False,
    } | params
    assert opened.call("copy", id=3, **asked)["error"]["code"] == protocol.INVALID_PARAMS


def test_a_comparison_s_selection_figures_are_answered_for_each_side_asked(
    opened: Client,
) -> None:
    answer = opened.call(
        "figures",
        id=3,
        lens={"statuses": EVERY_STATUS},
        rows=None,
        opened=[],
        columns=["name", "amount"],
        sides=["left", "right"],
    )
    figures = answer["result"]["figures"]
    assert figures["left"] == {"count": 6, "numbers": 3, "sum": "60", "mean": 20.0, "decimals": 0}
    assert (figures["right"]["count"], figures["right"]["sum"]) == (6, "70")


def test_a_comparison_s_figures_of_a_column_it_does_not_have_are_invalid_params(
    opened: Client,
) -> None:
    failure = opened.call(
        "figures", id=3, rows=None, opened=[], columns=["nothing"], sides=["left"]
    )["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_a_viewer_s_selection_figures_are_answered_without_a_cell_value(
    client: Client, source: str
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    rows = [{"sorted": False, "first": 1, "last": 2}]
    answer = client.call("viewer/figures", id=3, rows=rows, columns=["1", "2"])
    assert answer["result"]["figures"] == {
        "count": 4,
        "numbers": 2,
        "sum": "50",
        "mean": 25.0,
        "decimals": 0,
    }


def test_a_viewer_s_figures_of_a_column_it_does_not_have_are_invalid_params(
    client: Client, source: str
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    failure = client.call("viewer/figures", id=3, rows=None, columns=["9"])["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def _asked(client: Client, id: int, method: str, **params: Any) -> None:
    """Send one request and leave it where its worker holds it."""
    client.send(json.dumps({"jsonrpc": "2.0", "id": id, "method": method, "params": params}))


def _deferred_viewer(source: str) -> Client:
    client = Client(deferred=True)
    client.call("initialize")
    _asked(client, 2, "viewer/open", path=source)
    client.run()
    return client


def test_a_stats_pass_does_not_wait_for_a_count_of_the_figures(source: str) -> None:
    client = _deferred_viewer(source)
    _asked(client, 3, "viewer/figures", rows=None, columns=["2"])
    _asked(client, 4, "viewer/stats", column="0")
    while client.counting:
        client.counting.pop(0)()
    assert "result" in client.answer(4)
    assert not [line for line in client.lines if json.loads(line).get("id") == 3]
    while client.figuring:
        client.figuring.pop(0)()
    assert client.answer(3)["result"]["figures"]["sum"] == "60"


def test_a_count_of_the_figures_cancelled_in_its_queue_is_never_counted(
    source: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = _deferred_viewer(source)

    def counted(*_: object) -> None:
        raise AssertionError("a cancelled count of the figures was counted")

    monkeypatch.setattr(viewer.View, "figures", counted)
    _asked(client, 3, "viewer/figures", rows=None, columns=["2"])
    assert client.cancel(3) == []
    client.run()
    assert client.answer(3)["error"]["data"]["code"] == CANCELLED


def test_a_comparison_s_count_of_the_figures_cancelled_in_its_queue_answers_cancelled(
    pair: tuple[str, str],
) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    left, right = pair
    _asked(client, 2, "open", left=left, right=right)
    client.run()
    asked = {
        "lens": {"statuses": EVERY_STATUS},
        "rows": None,
        "opened": [],
        "columns": ["amount"],
        "sides": ["left"],
    }
    _asked(client, 3, "figures", **asked)
    _asked(client, 4, "figures", **asked)
    client.cancel(3)
    client.run_worker()
    assert not [line for line in map(json.loads, client.lines) if line.get("id") in (3, 4)]
    client.run()
    assert client.answer(3)["error"]["data"]["code"] == CANCELLED
    assert client.answer(4)["result"]["figures"]["left"]["sum"] == "60"


def test_a_count_of_the_figures_asked_while_the_viewer_opens_waits_behind_the_open(
    source: str,
) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    _asked(client, 2, "viewer/open", path=source)
    _asked(client, 3, "viewer/figures", rows=None, columns=["2"])
    client.run_worker()
    assert "result" in client.answer(2) and "result" in client.answer(3)


def test_a_viewer_s_selection_is_answered_as_the_text_a_spreadsheet_pastes(
    client: Client, source: str
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    rows = [{"sorted": False, "first": 1, "last": 2}]
    answer = client.call("viewer/copy", id=3, rows=rows, columns=["1"], header=True)
    assert answer["result"]["text"] == "name\r\nbob\r\ncarol\r\n"


def test_a_viewer_s_copy_of_a_column_it_does_not_have_is_invalid_params(
    client: Client, source: str
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    failure = client.call("viewer/copy", id=3, rows=None, columns=["9"], header=False)["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_a_viewer_s_filter_is_answered_as_polars_code(client: Client, source: str) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    code = client.call("viewer/polars", id=3, lens={"filter_tree": _term("bob")})["result"]["code"]
    assert code.startswith("import polars as pl\n")
    assert '.str.contains("(?i)bob")' in code


def test_a_viewer_s_polars_code_for_a_condition_that_does_not_fit_is_invalid_params(
    client: Client, source: str
) -> None:
    client.call("initialize")
    opened = client.call("viewer/open", id=2, path=source)["result"]
    name = next(column for column in opened["columns"] if column["type"] == "text")
    lens = {"filter_tree": {"kind": "condition", "column": name["key"], "op": ">", "value": "b"}}
    assert client.call("viewer/polars", id=3, lens=lens)["error"]["code"] == protocol.INVALID_PARAMS


def test_a_viewer_s_condition_that_does_not_fit_its_column_is_an_invalid_params_error(
    client: Client, source: str
) -> None:
    client.call("initialize")
    opened = client.call("viewer/open", id=2, path=source)["result"]
    name = next(column for column in opened["columns"] if column["type"] == "text")
    lens = {"filter_tree": {"kind": "condition", "column": name["key"], "op": ">", "value": "b"}}
    failure = client.call("viewer/window", id=3, start=0, count=10, lens=lens)["error"]
    assert failure["code"] == protocol.INVALID_PARAMS
    assert "needs a number or date column" in failure["message"]


@pytest.mark.parametrize(
    "tree",
    [
        "bob",
        {"kind": "term"},
        {"kind": "condition", "op": "=", "value": 1},
        {"kind": "condition", "column": "0", "op": "==", "value": 1},
        {"kind": "condition", "column": "0", "op": "="},
        {"kind": "condition", "column": "0", "op": "=", "value": [1]},
        {"kind": "term", "text": 3},
        {"kind": "and", "of": _term("bob")},
        {"kind": "or", "of": []},
        {"kind": "not", "of": [_term("bob")]},
        {"kind": "near", "of": [_term("bob")]},
    ],
)
def test_a_viewer_s_filter_in_the_wrong_shape_is_an_invalid_params_error(
    client: Client, source: str, tree: Any
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    lens = {"filter_tree": tree}
    failure = client.call("viewer/window", id=3, start=0, count=10, lens=lens)["error"]
    assert failure["code"] == protocol.INVALID_PARAMS
    assert failure["message"].startswith("lens.filter_tree")


def test_a_viewer_locate_before_anything_is_open_is_refused(client: Client) -> None:
    client.call("initialize")
    failure = client.call("viewer/locate", id=2, row=0)["error"]
    assert failure["code"] == protocol.INVALID_REQUEST


def test_a_viewer_reports_reading_as_its_phase(client: Client, source: str) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    phases = [message["params"]["phase"] for message in client.notifications()]
    assert phases == [protocol.VIEWER_PHASE]


def test_a_viewer_window_before_anything_is_open_is_refused(client: Client) -> None:
    client.call("initialize")
    failure = client.call("viewer/window", id=2, start=0, count=10)["error"]
    assert failure["code"] == protocol.INVALID_REQUEST


def test_a_viewer_window_without_whole_numbers_is_an_invalid_params_error(
    client: Client, source: str
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    failure = client.call("viewer/window", id=3, start="top", count=10)["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_a_viewer_without_a_path_is_an_invalid_params_error(client: Client) -> None:
    client.call("initialize")
    failure = client.call("viewer/open", id=2)["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_an_unreadable_file_is_named_to_the_viewer(client: Client, tmp_path: Path) -> None:
    client.call("initialize")
    broken = tmp_path / "broken.parquet"
    broken.write_bytes(b"not a parquet")
    failure = client.call("viewer/open", id=2, path=str(broken))["error"]
    assert failure["code"] == protocol.NUMBERS[UNREADABLE_FILE]
    assert failure["data"]["code"] == UNREADABLE_FILE
    assert "broken.parquet" in failure["message"]


def test_a_viewer_window_asked_while_the_file_opens_waits_for_it(source: str) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    client.send(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 3,
                "method": "viewer/window",
                "params": {"start": 0, "count": 10},
            }
        )
    )
    client.run()
    assert "result" in client.answer(3)


def test_a_cancelled_viewer_answers_cancelled_and_opens_nothing(source: str) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    assert client.cancel(2) == []
    client.run()

    assert client.answer(2)["error"]["data"]["code"] == CANCELLED
    assert client.call("viewer/window", id=3, start=0, count=10)["error"]["code"] == (
        protocol.INVALID_REQUEST
    )


def test_a_viewer_s_column_stats_are_asked_under_the_lens(client: Client, source: str) -> None:
    client.call("initialize")
    opened = client.call("viewer/open", id=2, path=source)["result"]
    name = next(column for column in opened["columns"] if column["type"] == "text")
    whole = client.call("viewer/stats", id=3, column=name["key"])["result"]
    assert whole["column"] == name["key"] and whole["rows"] == len(LEFT_ROWS)
    lens = {"sort": [], "filter_tree": _term("bob")}
    narrowed = client.call("viewer/stats", id=4, column=name["key"], lens=lens)["result"]
    assert narrowed["rows"] == 1
    assert [value["value"] for value in narrowed["common"]] == ["bob"]


def test_stats_of_a_column_the_viewer_does_not_have_are_invalid_params(
    client: Client, source: str
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    failure = client.call("viewer/stats", id=3, column="99")["error"]
    assert failure["code"] == protocol.INVALID_PARAMS


def test_a_cancelled_stats_pass_answers_cancelled(source: str) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    client.run()
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 3, "method": "viewer/stats", "params": {"column": "0"}})
    )
    assert client.cancel(3) == []
    client.run()
    assert client.answer(3)["error"]["data"]["code"] == CANCELLED


def test_a_filter_s_answer_does_not_wait_for_a_stats_pass(source: str) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    client.run()
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 3, "method": "viewer/stats", "params": {"column": "0"}})
    )
    lens = {"filter_tree": _term("bob")}
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 4, "method": "viewer/filter", "params": {"lens": lens}})
    )
    client.run_worker()
    assert client.answer(4)["result"] == {"rows": 1}
    assert not [line for line in client.lines if json.loads(line).get("id") == 3]
    client.run()
    assert "result" in client.answer(3)


def test_stats_asked_while_the_viewer_opens_wait_behind_the_open(source: str) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 3, "method": "viewer/stats", "params": {"column": "0"}})
    )
    client.run_worker()
    assert "result" in client.answer(2) and "result" in client.answer(3)


def test_a_stats_pass_cancelled_in_its_queue_is_never_counted(
    source: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    client.run()

    def counted(*_: object) -> None:
        raise AssertionError("a cancelled stats pass was counted")

    monkeypatch.setattr(viewer.View, "stats", counted)
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 3, "method": "viewer/stats", "params": {"column": "0"}})
    )
    client.cancel(3)
    client.run()
    assert client.answer(3)["error"]["data"]["code"] == CANCELLED


def test_the_process_answers_a_filter_and_a_stats_pass_side_by_side(source: str) -> None:
    """Over real pipes, with both workers' threads: each answer is the one it would be alone.

    Whether a pass and a filter overlap here is up to the scheduler; what is
    asserted is that nothing they share is left wrong whenever they do.
    """
    lens = {"filter_tree": _term("bob")}
    requests = [
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
        {"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}},
        *(
            request
            for at in range(10)
            for request in (
                {
                    "jsonrpc": "2.0",
                    "id": 10 + 2 * at,
                    "method": "viewer/stats",
                    "params": {"column": "0", "lens": lens},
                },
                {
                    "jsonrpc": "2.0",
                    "id": 11 + 2 * at,
                    "method": "viewer/filter",
                    "params": {"lens": lens},
                },
            )
        ),
    ]
    done = subprocess.run(
        [sys.executable, "-m", "captain_grid_engine"],
        input="".join(json.dumps(request) + "\n" for request in requests),
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    answers = {
        message["id"]: message
        for message in map(json.loads, done.stdout.splitlines())
        if "id" in message
    }
    assert sorted(answers) == [1, 2, *range(10, 30)]
    for at in range(10):
        assert answers[10 + 2 * at]["result"]["rows"] == 1
        assert answers[11 + 2 * at]["result"] == {"rows": 1}


def test_stats_asked_while_the_viewer_opens_another_file_count_the_new_one(
    source: str, tmp_path: Path
) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    client.run()
    other = str(write_csv(tmp_path / "other.csv", RIGHT_ROWS[:2]))
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 3, "method": "viewer/open", "params": {"path": other}})
    )
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 4, "method": "viewer/stats", "params": {"column": "0"}})
    )
    client.run_worker()
    assert client.answer(4)["result"]["rows"] == 2


# Save as


def test_a_viewer_s_contents_say_how_many_rows_a_save_holds_and_what_is_renamed(
    client: Client, tmp_path: Path
) -> None:
    path = tmp_path / "twice.csv"
    path.write_text("id,id\n1,2\n3,4\n5,6\n", encoding="utf-8")
    client.call("initialize")
    client.call("viewer/open", id=2, path=str(path))
    lens = {"filter_tree": {"kind": "condition", "column": "0", "op": ">", "value": 1}}
    answer = client.call("viewer/contents", id=3, lens=lens, columns=["0", "1"])["result"]
    assert answer["choices"] == {"shown": {"rows": 2, "columns": 2, "renamed": [["id", "id#2"]]}}


def test_a_viewer_s_save_writes_the_file_and_answers_its_rows(
    client: Client, source: str, tmp_path: Path
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    out = tmp_path / "out.parquet"
    answer = client.call(
        "viewer/save",
        id=3,
        what="shown",
        format="parquet",
        path=str(out),
        lens={"sort": [{"column": "1", "direction": "descending"}]},
        columns=["1", "0"],
    )["result"]
    assert answer == {"rows": 3}
    frame = pl.read_parquet(out)
    assert frame.columns == ["name", "id"]
    assert frame.get_column("name").to_list() == ["carol", "bob", "alice"]


def test_a_comparison_s_save_writes_one_file_s_shown_rows(opened: Client, tmp_path: Path) -> None:
    out = tmp_path / "out.csv"
    keys = [column["key"] for column in opened.answer(2)["result"]["columns"]]
    asked = {"lens": {"statuses": ["changed", "added", "removed"]}, "opened": [], "columns": keys}
    contents = opened.call("contents", id=3, **asked)["result"]
    assert contents["choices"]["left"]["rows"] == 2
    assert contents["choices"]["right"]["rows"] == 2
    assert contents["statuses"] == {"changed": 1, "added": 1, "removed": 1, "unchanged": 0}
    assert contents["switched_off"] == {"unchanged": 1}
    answer = opened.call("save", id=4, what="right", format="csv", path=str(out), **asked)
    assert answer["result"] == {"rows": 2}
    assert pl.read_csv(out).get_column("name").to_list() == ["bobby", "dave"]


def test_a_comparison_s_save_writes_the_difference_file(opened: Client, tmp_path: Path) -> None:
    out = tmp_path / "out.parquet"
    keys = [column["key"] for column in opened.answer(2)["result"]["columns"]]
    asked = {"lens": {"statuses": ["changed", "added", "removed"]}, "opened": [], "columns": keys}
    contents = opened.call("contents", id=3, **asked)["result"]
    assert contents["choices"]["diff"]["rows"] == 4
    assert contents["choices"]["diff"]["columns"] == len(keys) + 3
    assert "as_text" not in contents["choices"]["diff"]
    files = {"left": "a.csv", "right": "b.csv"}
    answer = opened.call(
        "save", id=4, what="diff", format="parquet", path=str(out), files=files, **asked
    )
    assert answer["result"] == {"rows": 4}
    frame = pl.read_parquet(out)
    assert frame.columns[:3] == ["_change", "_file", "_columns"]
    assert frame.select("_change", "_file").rows() == [
        ("changed", "a.csv"),
        ("changed", "b.csv"),
        ("removed", "a.csv"),
        ("added", "b.csv"),
    ]


def test_a_save_reports_the_rows_written_as_progress(
    client: Client, source: str, tmp_path: Path
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    before = len(client.notifications())
    client.call(
        "viewer/save", id=3, what="shown", format="csv", path=str(tmp_path / "o.csv"), columns=["0"]
    )
    reports = client.notifications()[before:]
    assert {report["method"] for report in reports} == {protocol.PROGRESS}
    assert {(report["params"]["id"], report["params"]["phase"]) for report in reports} == {
        (3, "saving")
    }
    rows = [report["params"]["rows"] for report in reports]
    assert rows == sorted(rows)
    assert reports[-1]["params"] == {
        "id": 3,
        "phase": "saving",
        "rows": len(LEFT_ROWS),
        "fraction": 1.0,
    }


def test_a_comparison_s_contents_and_a_viewer_s_say_how_many_rows_excel_holds(
    opened: Client, tmp_path: Path, source: str
) -> None:
    keys = [column["key"] for column in opened.answer(2)["result"]["columns"]]
    asked = {"lens": {}, "opened": [], "columns": keys}
    assert opened.call("contents", id=3, **asked)["result"]["excel_rows"] == 1_048_575
    viewer = Client()
    viewer.call("initialize")
    viewer.call("viewer/open", id=2, path=source)
    contents = viewer.call("viewer/contents", id=3, columns=["0"])["result"]
    assert contents["excel_rows"] == 1_048_575


def test_a_save_in_a_format_there_is_not_is_invalid_params(
    client: Client, source: str, tmp_path: Path
) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    failure = client.call(
        "viewer/save", id=3, what="shown", format="docx", path=str(tmp_path / "x"), columns=["0"]
    )["error"]
    assert failure["code"] == protocol.INVALID_PARAMS
    assert not (tmp_path / "x").exists()


def test_a_save_over_the_viewer_s_own_file_is_invalid_params(client: Client, source: str) -> None:
    client.call("initialize")
    client.call("viewer/open", id=2, path=source)
    failure = client.call(
        "viewer/save", id=3, what="shown", format="csv", path=source, columns=["0"]
    )["error"]
    assert failure["code"] == protocol.INVALID_PARAMS
    assert Path(source).read_text(encoding="utf-8").startswith("id,name,amount")


def test_a_cancelled_save_answers_cancelled_and_leaves_no_file(source: str, tmp_path: Path) -> None:
    client = Client(deferred=True)
    client.call("initialize")
    client.send(
        json.dumps({"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": source}})
    )
    client.run()
    out = tmp_path / "out.csv"
    params = {"what": "shown", "format": "csv", "path": str(out), "columns": ["0"]}
    client.send(json.dumps({"jsonrpc": "2.0", "id": 3, "method": "viewer/save", "params": params}))
    window = client.call("viewer/window", id=4, start=0, count=10)["result"]
    assert window["total"] == len(LEFT_ROWS)
    assert client.cancel(3) == []
    client.run()
    assert client.answer(3)["error"]["data"]["code"] == CANCELLED
    assert not out.exists()


# Engine memory
#
# The host turns sampling on and off with ``sampling``, a notification like
# ``cancel``. While it is on, a thread sends a ``memory`` notification at once,
# and then one only when the value changed by more than 1% (ADR-0098). A
# ``measure`` given to the session stands in for the OS, so a test chooses the
# values and the interval.


def _until(met: Callable[[], bool], seconds: float = 5.0) -> None:
    deadline = time.monotonic() + seconds
    while not met():
        assert time.monotonic() < deadline, "the condition was not met in time"
        time.sleep(0.005)


class _Values:
    """A stand-in for the OS: the values given, one a call, and then the last one again."""

    def __init__(self, *values: int | None) -> None:
        self.values = list(values)
        self.calls = 0

    def __call__(self) -> int | None:
        self.calls += 1
        return self.values.pop(0) if len(self.values) > 1 else self.values[0]


def test_sampling_turned_on_sends_the_engine_memory_at_once(client: Client) -> None:
    assert client.sampling(True) == [], "a notification is answered with nothing"
    _until(lambda: len(client.memory()) == 1)
    assert client.memory()[0] > 0


def test_the_peak_is_never_below_the_value_now(client: Client) -> None:
    client.sampling(True)
    _until(lambda: len(client.reports()) == 1)
    (report,) = client.reports()
    assert report["peak"] >= report["bytes"] > 0


def test_the_peak_is_the_highest_value_sampled_where_the_os_keeps_none() -> None:
    values = _Values(1000, 3000, 2000, 1000)
    client = Client(measure=values, peak=lambda: None, interval=0.01)
    client.sampling(True)
    _until(lambda: len(client.reports()) == 4)
    client.sampling(False)
    assert client.reports() == [
        {"bytes": 1000, "peak": 1000},
        {"bytes": 3000, "peak": 3000},
        {"bytes": 2000, "peak": 3000},
        {"bytes": 1000, "peak": 3000},
    ]


def test_the_peak_is_the_os_high_water_mark_where_it_is_higher() -> None:
    client = Client(measure=lambda: 1000, peak=lambda: 5000, interval=60)
    client.sampling(True)
    _until(lambda: len(client.reports()) == 1)
    assert client.reports() == [{"bytes": 1000, "peak": 5000}]


def test_one_sample_asked_gives_exactly_one_notification_without_sampling() -> None:
    values = _Values(1000, 1500)
    client = Client(measure=values, peak=lambda: None, interval=0.01)
    assert all("id" not in message for message in client.sample()), "nothing is answered"
    time.sleep(0.1)
    assert client.reports() == [{"bytes": 1000, "peak": 1000}]


def test_one_sample_asked_is_sent_even_unchanged() -> None:
    client = Client(measure=lambda: 1000, peak=lambda: None, interval=60)
    client.sample()
    client.sample()
    _until(lambda: len(client.reports()) == 2)
    assert client.memory() == [1000, 1000]


def test_one_sample_asked_where_the_memory_cannot_be_read_sends_nothing() -> None:
    unknown = _Values(None)
    client = Client(measure=unknown, interval=60)
    client.sample()
    _until(lambda: unknown.calls >= 1)
    time.sleep(0.05)
    assert client.reports() == []


def test_a_new_value_is_sent_only_when_it_changed_by_more_than_one_percent() -> None:
    values = _Values(1000, 1005, 1009, 1020, 1024)
    client = Client(measure=values, interval=0.01)
    client.sampling(True)
    _until(lambda: values.calls >= 8)
    assert client.memory() == [1000, 1020]


def test_sampling_turned_off_sends_no_more() -> None:
    growing = iter(range(1, 10_000))
    client = Client(measure=lambda: 2 ** next(growing), interval=0.01)
    client.sampling(True)
    _until(lambda: len(client.memory()) >= 3)
    client.sampling(False)
    sent = len(client.memory())
    time.sleep(0.1)
    assert len(client.memory()) == sent


def test_a_value_is_sent_at_most_once_an_interval() -> None:
    growing = iter(range(1, 10_000))
    client = Client(measure=lambda: 2 ** next(growing), interval=0.05)
    client.sampling(True)
    time.sleep(0.5)
    client.sampling(False)
    assert 2 <= len(client.memory()) <= 0.5 / 0.05 + 2


def test_sampling_turned_on_again_sends_the_value_at_once_even_unchanged() -> None:
    client = Client(measure=lambda: 1000, interval=60)
    client.sampling(True)
    _until(lambda: len(client.memory()) == 1)
    client.sampling(False)
    client.sampling(True)
    _until(lambda: len(client.memory()) == 2)
    assert client.memory() == [1000, 1000]


def test_where_the_memory_cannot_be_read_nothing_is_sent_and_requests_still_work(
    source: str,
) -> None:
    unknown = _Values(None)
    client = Client(measure=unknown, interval=0.01)
    client.sampling(True)
    _until(lambda: unknown.calls >= 3)
    assert "result" in client.call("initialize")
    assert "result" in client.call("viewer/open", id=2, path=source)
    assert client.memory() == []


def test_a_sampling_notification_that_is_not_well_formed_is_answered_with_nothing(
    client: Client,
) -> None:
    for params in (None, [], {"on": "yes"}):
        line = json.dumps({"jsonrpc": "2.0", "method": "sampling", "params": params})
        assert client.send(line) == []
    time.sleep(0.05)
    assert client.memory() == []


def test_samples_go_on_while_a_long_read_runs_on_its_worker(tmp_path: Path) -> None:
    """The sampler is not held up by polars: samples taken after the read began arrive
    before its answer."""
    large = tmp_path / "large.csv"
    rows = 2_000_000
    pl.select(
        id=pl.int_range(rows), name=pl.concat_str(pl.lit("name "), pl.int_range(rows))
    ).write_csv(large)
    growing = iter(range(1, 10_000))
    worker = protocol._Worker("test-recompute")
    client = Client(measure=lambda: 2 ** next(growing), interval=0.01)
    client.session._recompute = worker.submit
    client.call("initialize")
    client.send(
        json.dumps(
            {"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": str(large)}}
        )
    )
    client.sampling(True)
    worker.finish()
    client.sampling(False)
    messages = [json.loads(line) for line in client.lines]
    opened = next(at for at, message in enumerate(messages) if message.get("id") == 2)
    assert "result" in messages[opened]
    before = [message for message in messages[:opened] if message.get("method") == protocol.MEMORY]
    assert len(before) >= 3


def test_the_process_reports_its_memory_while_a_long_read_runs(tmp_path: Path) -> None:
    """Over real pipes: ``sampling`` is heard while ``viewer/open`` reads, and is answered
    first, each line one whole message."""
    large = tmp_path / "large.csv"
    rows = 2_000_000
    pl.select(
        id=pl.int_range(rows), name=pl.concat_str(pl.lit("name "), pl.int_range(rows))
    ).write_csv(large)
    requests = [
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
        {"jsonrpc": "2.0", "id": 2, "method": "viewer/open", "params": {"path": str(large)}},
        {"jsonrpc": "2.0", "method": "sampling", "params": {"on": True}},
    ]
    done = subprocess.run(
        [sys.executable, "-m", "captain_grid_engine"],
        input="".join(json.dumps(request) + "\n" for request in requests),
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    messages = [json.loads(line) for line in done.stdout.splitlines()]
    told = [at for at, message in enumerate(messages) if message.get("method") == protocol.MEMORY]
    opened = next(at for at, message in enumerate(messages) if message.get("id") == 2)
    assert "result" in messages[opened]
    assert told and told[0] < opened
    assert messages[told[0]]["params"]["bytes"] > 0
