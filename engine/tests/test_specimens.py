"""Every [[specimen]] held to the invariants and to its approved reading.

One parametrised test over the specimen directory, so a new specimen is a new
test and needs no new code: ``make specimen FILE=…`` is the whole of adding one.
The rest of this file is the harness's own tests — that ``examine`` tells a named
failure from a traceback, that a changed reading fails and says what changed,
and that the expected-to-fail mark is honest in both directions — over
specimens written to a temporary corpus, so that the committed one is never
touched by a test.
"""

import json
import shutil
from collections import defaultdict
from collections.abc import Iterator
from pathlib import Path

import examine as harness
import polars as pl
import pytest
import specimen
from examine import Compared, assert_invariants, assert_same_reading, examine
from specimen import SPECIMENS, StillFailing, hold, sidecars, specimen_of, unfilled

from captain_grid_engine import cache
from captain_grid_engine.errors import UNREADABLE_FILE, UNSUPPORTED_FORMAT, EngineError
from captain_grid_engine.reader import Source, read_table


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No converted parquet outlives a test, so each specimen is read from scratch."""
    cache.discard()
    yield
    cache.discard()


SIDECARS = sidecars()


def named(sidecar: Path) -> str:
    return str(specimen_of(sidecar).relative_to(SPECIMENS))


@pytest.mark.parametrize("sidecar", SIDECARS, ids=named)
def test_a_specimen_holds_to_the_invariants_and_its_approved_reading(sidecar: Path) -> None:
    try:
        hold(sidecar)
    except StillFailing as known:
        pytest.xfail(str(known))


@pytest.mark.parametrize("sidecar", SIDECARS, ids=named)
def test_a_specimen_says_where_it_came_from(sidecar: Path) -> None:
    assert not unfilled(sidecar), f"{sidecar.name}: fill in origin {', '.join(unfilled(sidecar))}"


def test_every_format_the_engine_reads_has_a_specimen(tmp_path: Path) -> None:
    """A format the engine reads, an alias of another's reader included, is held to a reading
    of its own; the extensions are the ones a ``.txt`` is told are supported."""
    with pytest.raises(EngineError) as raised:
        read_table(tmp_path / "notes.txt")

    assert raised.value.code == UNSUPPORTED_FORMAT
    supported = raised.value.data["supported"]
    assert isinstance(supported, list), supported
    held = {specimen_of(sidecar).suffix for sidecar in SIDECARS}
    assert sorted(set(supported) - held) == []


def _groups() -> dict[str, list[Path]]:
    groups: defaultdict[str, list[Path]] = defaultdict(list)
    for sidecar in SIDECARS:
        group = specimen.load(sidecar).get("agrees_with")
        if group is not None:
            groups[group].append(specimen_of(sidecar))
    return dict(groups)


GROUPS = _groups()


def test_the_shared_rows_are_in_every_format() -> None:
    """The trio the harness was proven on stays whole, with LibreOffice's ``.ods``, an Arrow file
    and JSON lines beside it, each of those two under every name it goes by."""
    assert sorted(path.suffix for path in GROUPS["shared-rows"]) == [
        ".arrow",
        ".csv",
        ".feather",
        ".ipc",
        ".jsonl",
        ".ndjson",
        ".ods",
        ".parquet",
        ".xlsx",
    ]


# The harness itself.


def corpus_of(tmp_path: Path, *names: str) -> Path:
    """A temporary corpus holding copies of committed specimens, sidecars and all.

    A copy agrees with the others of its group only if they were copied too.
    """
    directory = tmp_path / "specimens"
    directory.mkdir()
    groups = [specimen.load(SPECIMENS / f"{name}.json").get("agrees_with") for name in names]
    for name in names:
        shutil.copyfile(SPECIMENS / name, directory / name)
        given = specimen.load(SPECIMENS / f"{name}.json")
        if groups.count(given.get("agrees_with")) < 2:
            given.pop("agrees_with", None)
        (directory / f"{name}.json").write_text(specimen.dumps(given), encoding="utf-8")
    return directory


def edited(sidecar: Path, **changes: object) -> Path:
    given = specimen.load(sidecar)
    sidecar.write_text(specimen.dumps({**given, **changes}), encoding="utf-8")
    return sidecar


def test_a_named_failure_is_an_outcome_and_not_a_test_failure(tmp_path: Path) -> None:
    notes = tmp_path / "notes.txt"
    notes.write_text("id\n1\n", encoding="utf-8")
    examined = examine(notes)

    assert isinstance(examined.compared, EngineError)
    assert isinstance(examined.viewed, EngineError)
    assert examined.compared.code == examined.viewed.code == UNSUPPORTED_FORMAT
    assert_invariants(examined)


def test_any_other_exception_escapes_examine(monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(path: Path, given: Source) -> None:
        raise ZeroDivisionError("a traceback, not a named failure")

    monkeypatch.setattr(harness, "read_typed", broken)

    with pytest.raises(ZeroDivisionError):
        examine(SPECIMENS / "shared-rows.csv")


def test_a_written_cell_read_as_missing_fails() -> None:
    examined = examine(SPECIMENS / "shared-rows.csv")
    written = pl.DataFrame(
        {"id": ["1", "2", "3"], "name": ["alice", "bob", "carol"], "amount": ["10", "20", "30"]}
    )
    assert_invariants(examined, written)

    assert isinstance(examined.compared, Compared)
    lost = examined.compared.text.with_columns(
        pl.when(pl.int_range(pl.len()) == 1).then(None).otherwise(pl.col("name")).alias("name")
    )
    losing = harness.Examined(
        path=examined.path,
        compared=Compared(
            examined.compared.table, lost, examined.compared.summary, examined.compared.window
        ),
        viewed=examined.viewed,
    )

    with pytest.raises(AssertionError, match=r"lost written cells at \[\(1, 1\)\]"):
        harness.assert_nothing_written_is_missing(losing, written)
    with pytest.raises(AssertionError, match="disagree about which cells are missing"):
        harness.assert_paths_agree(losing)


def test_a_changed_reading_fails_and_says_what_changed(tmp_path: Path) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    reading = specimen.load(sidecar)["reading"]
    reading["comparison"]["rows"][1][1] = "robert"
    edited(sidecar, reading=reading)

    with pytest.raises(AssertionError) as failed:
        hold(sidecar)

    changed = [line for line in str(failed.value).splitlines() if line[:1] in "-+"]
    assert changed[2:] == ['-      ["2", "robert", "20"],', '+      ["2", "bob", "20"],']
    assert "make specimen-approve" in str(failed.value)


def test_approving_rewrites_the_reading_and_nothing_else(tmp_path: Path) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    before = sidecar.read_text(encoding="utf-8")
    reading = specimen.load(sidecar)["reading"]
    reading["viewer"]["missing"] = []
    edited(sidecar, reading=reading)

    specimen.approve(sidecar)

    assert sidecar.read_text(encoding="utf-8") == before
    hold(sidecar)


def test_adding_a_file_copies_it_writes_its_origin_to_fill_in_and_approves_it(
    tmp_path: Path,
) -> None:
    directory = tmp_path / "specimens"

    sidecar = specimen.add(SPECIMENS / "shared-rows.xlsx", directory)

    assert (directory / "shared-rows.xlsx").read_bytes() == (
        SPECIMENS / "shared-rows.xlsx"
    ).read_bytes()
    assert unfilled(sidecar) == list(specimen.ORIGIN)
    assert (
        specimen.load(sidecar)["reading"]
        == specimen.load(SPECIMENS / "shared-rows.xlsx.json")["reading"]
    )
    hold(sidecar)
    with pytest.raises(FileExistsError):
        specimen.add(SPECIMENS / "shared-rows.xlsx", directory)


THIS_TICKET = "README.md"


def test_an_expected_failure_passes_while_it_fails_and_names_its_ticket(tmp_path: Path) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    reading = specimen.load(sidecar)["reading"]
    reading["comparison"]["rows"][1][1] = "robert"
    edited(
        sidecar,
        reading=reading,
        expected_failure={"ticket": THIS_TICKET, "why": "bob is read as bob"},
    )

    with pytest.raises(StillFailing, match=f"{THIS_TICKET}: bob is read as bob"):
        hold(sidecar)


def test_an_expected_failure_approved_with_no_reading_fails_once_it_reads(
    tmp_path: Path,
) -> None:
    """Approved while it crashed, it has no reading: the invariants holding is the news."""
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    edited(sidecar, reading=None, expected_failure={"ticket": THIS_TICKET, "why": "it crashed"})

    with pytest.raises(
        AssertionError, match=f"now holds, but is marked as failing under {THIS_TICKET}"
    ):
        hold(sidecar)


def test_an_expected_failure_that_holds_fails_and_names_its_ticket(tmp_path: Path) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    edited(sidecar, expected_failure={"ticket": THIS_TICKET, "why": "it used to fail"})

    with pytest.raises(
        AssertionError, match=f"now holds, but is marked as failing under {THIS_TICKET}"
    ):
        hold(sidecar)


def test_an_expected_failure_names_a_ticket_that_exists(tmp_path: Path) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    edited(sidecar, expected_failure={"ticket": "nowhere.md", "why": "?"})

    with pytest.raises(AssertionError, match="which is not a ticket"):
        hold(sidecar)


def test_an_expected_failure_with_no_reading_is_approved_as_none(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    edited(sidecar, expected_failure={"ticket": THIS_TICKET, "why": "it crashes"})

    def crashing(path: Path) -> None:
        raise ZeroDivisionError

    monkeypatch.setattr(specimen, "examine", crashing)
    specimen.approve(sidecar)

    assert specimen.load(sidecar)["reading"] is None
    assert json.loads(sidecar.read_text(encoding="utf-8"))["expected_failure"]["ticket"] == (
        THIS_TICKET
    )


EXPECTED = {
    "said_by": "the rows write_csv was given",
    "headers": ["id", "name", "amount"],
    "rows": [["1", "alice", "10"], ["2", "bob", "20"], ["3", "carol", "30"]],
}


def test_a_reading_its_source_expects_holds(tmp_path: Path) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    edited(sidecar, expects=EXPECTED)

    hold(sidecar)


def test_a_reading_other_than_the_one_its_source_expects_fails_and_says_what_differs(
    tmp_path: Path,
) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    edited(sidecar, expects={**EXPECTED, "rows": [["1", "alice", "10"], ["2", "robert", "20"]]})

    with pytest.raises(AssertionError) as failed:
        hold(sidecar)

    assert "reads other than as the rows write_csv was given expects" in str(failed.value)
    changed = [line for line in str(failed.value).splitlines() if line[:1] in "-+"]
    assert changed[2:] == [
        '-    ["2", "robert", "20"]',
        '+    ["2", "bob", "20"],',
        '+    ["3", "carol", "30"]',
    ]


def test_a_difference_from_the_expected_reading_holds_where_the_sidecar_states_it(
    tmp_path: Path,
) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    edited(sidecar, expects={**EXPECTED, "headers": ["id", "name", "total"], "apart_from": "?"})

    hold(sidecar)


def test_a_stated_difference_from_the_expected_reading_that_is_not_there_fails(
    tmp_path: Path,
) -> None:
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    edited(sidecar, expects={**EXPECTED, "apart_from": "bob is robert"})

    with pytest.raises(AssertionError, match="reads as the rows write_csv was given expects"):
        hold(sidecar)


def test_an_expected_failure_that_reads_other_than_expected_is_still_failing(
    tmp_path: Path,
) -> None:
    """A silent wrong answer is seen by what the source expects, not by the invariants."""
    sidecar = corpus_of(tmp_path, "shared-rows.csv") / "shared-rows.csv.json"
    edited(
        sidecar,
        expects={**EXPECTED, "rows": []},
        expected_failure={"ticket": THIS_TICKET, "why": "its rows are lost"},
    )

    with pytest.raises(StillFailing, match=f"{THIS_TICKET}: its rows are lost"):
        hold(sidecar)


def test_a_group_that_disagrees_fails_every_member(tmp_path: Path) -> None:
    directory = corpus_of(tmp_path, "shared-rows.csv", "shared-rows.parquet")
    (directory / "shared-rows.csv").write_text(
        "id,name,amount\n1,alice,10\n2,robert,20\n3,carol,30\n", encoding="utf-8"
    )
    specimen.approve(directory / "shared-rows.csv.json")

    for name in ("shared-rows.csv", "shared-rows.parquet"):
        with pytest.raises(AssertionError, match="reads differently"):
            hold(directory / f"{name}.json")


def test_a_cell_the_sidecar_says_was_written_and_reads_missing_fails(tmp_path: Path) -> None:
    directory = corpus_of(tmp_path, "shared-rows.csv")
    (directory / "shared-rows.csv").write_text(
        "id,name,amount\n1,alice,10\n2,,20\n3,carol,30\n", encoding="utf-8"
    )
    sidecar = directory / "shared-rows.csv.json"
    specimen.approve(sidecar)
    written = pl.DataFrame({"id": [1, 2, 3], "name": ["alice", "bob", "carol"], "amount": [1] * 3})
    edited(sidecar, written=specimen.written(written))

    with pytest.raises(AssertionError, match=r"lost written cells at \[\(1, 1\)\]"):
        hold(sidecar)


def test_formats_that_disagree_only_where_a_divergence_is_named_agree(tmp_path: Path) -> None:
    csv = tmp_path / "a.csv"
    csv.write_text("amount,flag,note\n3.20,TRUE,\n", encoding="utf-8")
    parquet = tmp_path / "a.parquet"
    pl.DataFrame({"amount": [3.2], "flag": [True], "note": [None]}).write_parquet(parquet)

    assert_same_reading([examine(csv), examine(parquet)])


def test_formats_that_disagree_anywhere_else_do_not(tmp_path: Path) -> None:
    csv = tmp_path / "a.csv"
    csv.write_text("amount\n3.21\n", encoding="utf-8")
    parquet = tmp_path / "a.parquet"
    pl.DataFrame({"amount": [3.2]}).write_parquet(parquet)

    with pytest.raises(AssertionError, match="reads differently"):
        assert_same_reading([examine(csv), examine(parquet)])


def test_a_large_specimen_s_reading_holds_its_row_count_and_a_hash(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(specimen, "HELD_ROWS", 2)

    found = specimen.reading(examine(SPECIMENS / "shared-rows.csv"))

    assert found["comparison"]["rows"]["count"] == 3
    assert len(found["comparison"]["rows"]["sha256"]) == 64
    assert found["viewer"]["missing"]["count"] == 3
    assert found == specimen.reading(examine(SPECIMENS / "shared-rows.csv"))


def test_one_path_failing_while_the_other_reads_is_the_paths_disagreeing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def refused(path: Path, given: Source) -> None:
        raise EngineError(UNREADABLE_FILE, f"{path.name} could not be read: the viewer's fault")

    monkeypatch.setattr(harness, "read_typed", refused)
    examined = examine(SPECIMENS / "shared-rows.csv")

    with pytest.raises(AssertionError, match="one path read it and the other failed"):
        harness.assert_paths_agree(examined)
