"""The engine as a command-line tool: two paths in, a summary and windows out.

No VS Code, no extension host and no protocol anywhere — this is the surface
ADR-0002's UI-agnostic core survives as, and the fastest way to see a real
comparison working. It is also not ``__main__``: that entry point is reserved
for the stdio protocol, where nothing but JSON may reach stdout (ADR-0011).

The assertions here are about what a person reads, so they are written against
the printed text rather than against the objects behind it.
"""

import subprocess
import sys
from collections.abc import Sequence
from pathlib import Path

import polars as pl
import pytest
import xlsx_fixtures as xlsx
from csv_fixtures import COLUMNS, LEFT_ROWS, RIGHT_ROWS, write_csv

from captain_grid_engine import cli


def write_parquet(path: Path, rows: Sequence[tuple[str, ...]]) -> Path:
    pl.DataFrame(
        {
            "id": [int(row[0]) for row in rows],
            "name": [row[1] for row in rows],
            "amount": [int(row[2]) for row in rows],
        }
    ).write_parquet(path)
    return path


def write_xlsx(path: Path, rows: Sequence[tuple[str, ...]]) -> Path:
    sheet = [xlsx.text_row(1, *COLUMNS)]
    for number, row in enumerate(rows, start=2):
        sheet.append(
            xlsx.row(
                number,
                xlsx.number_cell(f"A{number}", int(row[0])),
                xlsx.text_cell(f"B{number}", row[1]),
                xlsx.number_cell(f"C{number}", int(row[2])),
            )
        )
    return xlsx.write_workbook(path, sheet, f"A1:C{len(rows) + 1}")


WRITERS = {"csv": write_csv, "xlsx": write_xlsx, "parquet": write_parquet}


@pytest.fixture
def pair(tmp_path: Path) -> tuple[str, str]:
    """The four-verdict pair as two csv files, which most of these tests use."""
    left = write_csv(tmp_path / "left.csv", LEFT_ROWS)
    right = write_csv(tmp_path / "right.csv", RIGHT_ROWS)
    return str(left), str(right)


def run(capsys, *arguments: str) -> tuple[int, str, str]:
    """The command, in this process, as its exit code and what it wrote."""
    code = cli.main(list(arguments))
    printed = capsys.readouterr()
    return code, printed.out, printed.err


def ten_row_pair(tmp_path: Path, *changed: int) -> tuple[str, str]:
    """Ten keyed rows, identical but for the ones named — enough to collapse a run."""
    left = [(str(at), f"n{at}", str(at * 10)) for at in range(10)]
    right = [(str(at), f"n{at}x" if at in changed else f"n{at}", str(at * 10)) for at in range(10)]
    return (
        str(write_csv(tmp_path / "ten-left.csv", left)),
        str(write_csv(tmp_path / "ten-right.csv", right)),
    )


def test_two_paths_print_a_summary(capsys, pair: tuple[str, str]) -> None:
    code, out, err = run(capsys, *pair)

    assert code == 0, err
    assert "unchanged  1" in out
    assert "changed    1" in out
    assert "added      1" in out
    assert "removed    1" in out


def test_the_summary_names_both_files(capsys, pair: tuple[str, str]) -> None:
    _, out, _ = run(capsys, *pair)

    assert "left.csv" in out
    assert "right.csv" in out


def test_a_key_nobody_asked_for_is_reported_as_proposed(capsys, pair: tuple[str, str]) -> None:
    """A key that appears from nowhere is indistinguishable from one the user set."""
    _, out, _ = run(capsys, *pair)

    assert "key: id (proposed)" in out


def test_a_key_the_user_named_is_reported_as_chosen(capsys, pair: tuple[str, str]) -> None:
    _, out, _ = run(capsys, "--key", "name", *pair)

    assert "key: name (chosen)" in out


def test_no_key_holds_the_proposal_off_a_pair_that_has_one(capsys, pair: tuple[str, str]) -> None:
    """A pair whose key the engine would find, compared without one on purpose."""
    code, out, err = run(capsys, "--no-key", *pair)

    assert code == 0
    assert err == ""
    assert "key: none" in out


def test_no_key_and_a_named_key_ask_for_opposite_things(capsys, pair: tuple[str, str]) -> None:
    code, _, err = run(capsys, "--no-key", "--key", "id", *pair)

    assert code == 2
    assert "--no-key" in err


def test_a_pair_with_no_possible_key_is_compared_anyway(capsys, tmp_path: Path) -> None:
    """No column is unique on both sides, so the rows align by sequence instead."""
    left = str(write_csv(tmp_path / "dup-left.csv", [("1", "a", "1"), ("1", "a", "1")]))
    right = str(write_csv(tmp_path / "dup-right.csv", [("1", "a", "1"), ("1", "a", "2")]))

    code, out, err = run(capsys, left, right)

    assert code == 0
    assert err == ""
    assert "key: none" in out
    assert "changed    1" in out


def test_ignored_columns_and_epsilon_reach_the_comparison(capsys, tmp_path: Path) -> None:
    left = str(write_csv(tmp_path / "e-left.csv", [("1", "a", "10.00"), ("2", "b", "20")]))
    right = str(write_csv(tmp_path / "e-right.csv", [("1", "z", "10.004"), ("2", "b", "20")]))

    _, out, _ = run(capsys, "--key", "id", "--ignore", "name", "--epsilon", "0.01", left, right)

    assert "changed    0" in out


def test_the_default_epsilon_settles_a_wobble_the_flag_can_turn_off(capsys, tmp_path: Path) -> None:
    """The flag's default is the engine's, and `--epsilon 0` is exact equality."""
    left = str(write_csv(tmp_path / "w-left.csv", [("1", "a", "3.2")]))
    right = str(write_csv(tmp_path / "w-right.csv", [("1", "a", "3.2000001")]))

    _, settled, _ = run(capsys, "--key", "id", left, right)
    _, exact, _ = run(capsys, "--key", "id", "--epsilon", "0", left, right)

    assert "changed    0" in settled
    assert "changed    1" in exact


def test_a_window_prints_the_aligned_rows(capsys, pair: tuple[str, str]) -> None:
    _, out, _ = run(capsys, "--rows", "10", *pair)

    assert "unchanged" in out
    assert "bob -> bobby" in out
    assert "carol" in out
    assert "dave" in out


def test_a_window_shows_the_columns_by_their_headers(capsys, pair: tuple[str, str]) -> None:
    _, out, _ = run(capsys, "--rows", "10", *pair)

    header = next(line for line in out.splitlines() if "status" in line)
    assert header.split()[-3:] == list(COLUMNS)


def test_a_window_collapses_the_unchanged_runs_between_differences(capsys, tmp_path: Path) -> None:
    _, out, _ = run(capsys, "--rows", "20", "--context", "1", *ten_row_pair(tmp_path, 5))

    assert "4 unchanged rows" in out
    assert "3 unchanged rows" in out


def test_the_whole_file_lens_collapses_nothing(capsys, tmp_path: Path) -> None:
    _, out, _ = run(capsys, "--rows", "20", "--whole-file", *ten_row_pair(tmp_path, 5))

    assert "unchanged rows" not in out
    assert len([line for line in out.splitlines() if " unchanged " in line]) == 9


def test_a_window_starts_where_it_is_asked_to(capsys, tmp_path: Path) -> None:
    _, out, _ = run(capsys, "--rows", "2", "--start", "4", "--whole-file", *ten_row_pair(tmp_path))

    printed = [line for line in out.splitlines() if line.startswith(" ")]
    assert "n4" in printed[-2]
    assert "n5" in printed[-1]


def test_the_summary_counts_the_columns_only_one_file_has(capsys, tmp_path: Path) -> None:
    left = str(write_csv(tmp_path / "narrow.csv", [("1", "a", "1")], ("id", "name", "amount")))
    right = str(write_csv(tmp_path / "wide.csv", [("1", "a", "1", "x")], (*COLUMNS, "note")))

    _, out, _ = run(capsys, left, right)

    assert "columns    1 added, 0 removed" in out


@pytest.mark.parametrize("format_name", ["csv", "xlsx", "parquet"])
def test_it_compares_any_of_the_three_formats(capsys, tmp_path: Path, format_name: str) -> None:
    write = WRITERS[format_name]
    left = str(write(tmp_path / f"left.{format_name}", LEFT_ROWS))
    right = str(write(tmp_path / f"right.{format_name}", RIGHT_ROWS))

    code, out, err = run(capsys, "--rows", "10", left, right)

    assert code == 0, err
    assert "changed    1" in out
    assert "bob -> bobby" in out


def test_a_file_it_cannot_read_is_a_named_failure(capsys, tmp_path: Path) -> None:
    notes = tmp_path / "notes.txt"
    notes.write_text("id\n1\n", encoding="utf-8")
    other = str(write_csv(tmp_path / "left.csv", LEFT_ROWS))

    code, out, err = run(capsys, other, str(notes))

    assert code == 1
    assert err.startswith("unsupported_format: ")
    assert "Traceback" not in err
    assert out == ""


def test_a_sheet_and_a_delimiter_can_be_named_per_side(capsys, tmp_path: Path) -> None:
    left = xlsx.write_sheets(
        tmp_path / "left.xlsx",
        [
            ("Cover", [xlsx.text_row(1, "title")], "A1:A1"),
            ("Data", [xlsx.text_row(1, *COLUMNS), xlsx.text_row(2, "1", "alice", "10")], "A1:C2"),
        ],
    )
    right = tmp_path / "right.csv"
    right.write_text("id;name;amount\n1;alicia;10\n", encoding="utf-8")

    code, out, err = run(
        capsys,
        "--left-sheet",
        "Data",
        "--right-delimiter",
        ";",
        "--rows",
        "5",
        str(left),
        str(right),
    )

    assert code == 0, err
    assert "alice -> alicia" in out


@pytest.mark.parametrize("delimiter", ["^", ":", " "])
def test_any_one_ascii_character_can_be_named_as_a_delimiter(
    capsys, tmp_path: Path, delimiter: str
) -> None:
    right = tmp_path / "right.csv"
    right.write_text(delimiter.join(COLUMNS) + "\n" + delimiter.join(("1", "alicia", "10")) + "\n")
    left = tmp_path / "left.csv"
    left.write_text(",".join(COLUMNS) + "\n1,alice,10\n")

    code, out, err = run(
        capsys, f"--right-delimiter={delimiter}", "--rows", "5", str(left), str(right)
    )

    assert code == 0, err
    assert "alice -> alicia" in out


@pytest.mark.parametrize("delimiter", ["::", "§", ""])
def test_a_delimiter_that_is_not_one_ascii_character_is_a_named_failure(
    capsys, pair: tuple[str, str], delimiter: str
) -> None:
    """The rule the bar is held to, said in Captain Grid's words rather than polars'."""
    left, right = pair

    code, _, err = run(capsys, f"--left-delimiter={delimiter}", left, right)

    assert code == 1
    assert err.startswith("unreadable_file: ")
    assert "a delimiter is one ASCII character" in err


def test_any_text_codec_python_knows_can_be_named_as_an_encoding(capsys, tmp_path: Path) -> None:
    right = tmp_path / "right.csv"
    right.write_bytes("id,name,amount\n1,Dvořák,10\n".encode("cp1250"))
    left = tmp_path / "left.csv"
    left.write_text("id,name,amount\n1,Dvorak,10\n")

    code, out, err = run(capsys, "--right-encoding=CP1250", "--rows", "5", str(left), str(right))

    assert code == 0, err
    assert "Dvorak -> Dvořák" in out


@pytest.mark.parametrize("encoding", ["klingon", "base64"])
def test_an_encoding_python_has_no_text_codec_for_is_a_named_failure(
    capsys, pair: tuple[str, str], encoding: str
) -> None:
    """The rule the bar is held to, said in Captain Grid's words rather than Python's."""
    left, right = pair

    code, _, err = run(capsys, f"--left-encoding={encoding}", left, right)

    assert code == 1
    assert err.startswith("unreadable_file: ")
    assert "an encoding is a text codec Python knows" in err


def test_a_header_row_reads_a_side_from_the_row_it_names(capsys, tmp_path: Path) -> None:
    """Counted as Excel counts, from 1, as the tab counts by default (ADR-0065)."""
    left = tmp_path / "left.csv"
    left.write_text("Monthly report\nprinted today\nid,name\n1,Alice\n")
    right = tmp_path / "right.csv"
    right.write_text("id,name\n1,Alicia\n")

    code, out, err = run(capsys, "--left-header-row=3", "--rows", "5", str(left), str(right))

    assert code == 0, err
    assert "Alice -> Alicia" in out


def test_a_header_row_reads_a_parquet_from_the_row_it_names(capsys, tmp_path: Path) -> None:
    """A parquet's stored names are row 1, so row 2 is its first data row (ADR-0078)."""
    left = tmp_path / "left.parquet"
    pl.DataFrame({"Monthly report": ["id", "1"], "column_2": ["name", "Alice"]}).write_parquet(left)
    right = tmp_path / "right.csv"
    right.write_text("id,name\n1,Alicia\n")

    code, out, err = run(capsys, "--left-header-row=2", "--rows", "5", str(left), str(right))

    assert code == 0, err
    assert "Alice -> Alicia" in out


def test_a_header_row_of_none_reads_a_side_with_names_by_place(capsys, tmp_path: Path) -> None:
    """The first row is data, and the columns are named `column 1`, `column 2` (ADR-0084)."""
    left = tmp_path / "left.csv"
    left.write_text("1,Alice\n2,Bob\n")
    right = tmp_path / "right.csv"
    right.write_text("1,Alicia\n2,Bob\n")

    code, out, err = run(
        capsys,
        "--left-header-row=none",
        "--right-header-row=none",
        "--rows",
        "5",
        str(left),
        str(right),
    )

    assert code == 0, err
    assert "column 1" in out
    assert "column 2" in out
    assert "Alice -> Alicia" in out


@pytest.mark.parametrize(
    ("row", "said"),
    [
        ("0", "from 1 or none"),
        ("-1", "from 1 or none"),
        ("2a", "not a row"),
        ("None", "not a row"),
    ],
)
def test_a_header_row_that_is_not_a_row_from_1_is_an_argument_it_cannot_use(
    capsys, pair: tuple[str, str], row: str, said: str
) -> None:
    left, right = pair

    code, out, err = run(capsys, f"--right-header-row={row}", left, right)

    assert code == 2
    assert "--right-header-row" in err
    assert said in err
    assert out == ""


def test_a_sheet_named_on_the_command_line_that_is_not_there_is_a_named_failure(
    capsys, tmp_path: Path
) -> None:
    """Asked for by name, right now, so there is nothing to fall back on the user's behalf."""
    left = str(write_xlsx(tmp_path / "left.xlsx", LEFT_ROWS))

    code, _, err = run(capsys, "--left-sheet", "Nope", left, left)

    assert code == 1
    assert err.startswith("sheet_not_found: ")
    assert "Sheet1" in err


def test_it_runs_as_a_command_with_no_vs_code_anywhere(tmp_path: Path) -> None:
    """The one test through a real process, which is how anything but a test runs it."""
    left = str(write_csv(tmp_path / "left.csv", LEFT_ROWS))
    right = str(write_csv(tmp_path / "right.csv", RIGHT_ROWS))

    finished = subprocess.run(
        [sys.executable, "-m", "captain_grid_engine.cli", "--rows", "10", left, right],
        capture_output=True,
        text=True,
        check=False,
    )

    assert finished.returncode == 0, finished.stderr
    assert "key: id (proposed)" in finished.stdout
    assert "bob -> bobby" in finished.stdout


def test_an_unimportant_difference_is_marked_apart_from_a_real_one(capsys, tmp_path: Path) -> None:
    """A padded cell is a difference that is counted and marked, not a changed row.

    Which is why the window here is the whole file: a row the rules excuse is an
    unchanged row, and the default lens collapses it with the rest of them.
    """
    left = str(write_csv(tmp_path / "pad-left.csv", [("1", "alice", "10")]))
    right = str(write_csv(tmp_path / "pad-right.csv", [("1", "alice  ", "10")]))

    _, out, _ = run(capsys, "--rows", "10", "--whole-file", left, right)

    assert "changed    0" in out
    assert "alice ~> alice" in out


def test_rules_can_be_turned_off_so_every_difference_is_a_real_one(capsys, tmp_path: Path) -> None:
    left = str(write_csv(tmp_path / "pad-left.csv", [("1", "alice", "10")]))
    right = str(write_csv(tmp_path / "pad-right.csv", [("1", "alice  ", "10")]))

    _, out, _ = run(capsys, "--rules", "none", "--rows", "10", left, right)

    assert "changed    1" in out
    assert "alice -> alice" in out


def test_a_rule_name_nobody_has_is_a_usage_failure(capsys, pair: tuple[str, str]) -> None:
    code, out, err = run(capsys, "--rules", "typos", *pair)

    assert code == 2
    assert "typos" in err
    assert out == ""
