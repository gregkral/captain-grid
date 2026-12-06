"""Csvs no library writes, each read or failed by name.

Built as raw bytes at test time and never committed: the file is the bytes, so
there is no writer between the test and the shape it is there for (ADR-0014).
Every file goes through ``examine`` and is held to the invariants, beside the
rows it was written with where a cell was left out on purpose, and each test
says what the file reads as — or the sentence it fails with, which names what is
wrong with the file rather than what polars was asked to do with it.

The readings this suite decides: a ``sep=`` first line is Excel's delimiter hint
and not the header; CR-only line ends split rows; a quoted newline or delimiter
stays inside its cell; a row shorter than the header reads its missing fields as
missing; a NUL byte is a character like any other; empty and duplicate headers
keep every column; UTF-16 without a byte order mark is found by where its NUL
bytes fall. A file no delimiter Captain Grid reads splits — one split by ``::``, or
laid out by width — reads as one column and says so, and a genuine one-column
file does not. A row longer than the header, a quote that is never closed and a
file of only whitespace fail by name.
"""

from collections.abc import Iterator
from pathlib import Path

import polars as pl
import pytest
from examine import Compared, Examined, Viewed, assert_invariants, examine

from captain_grid_engine import cache
from captain_grid_engine.errors import UNREADABLE_FILE, EngineError
from captain_grid_engine.reader import Source, read_table


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No converted parquet outlives a test, so each csv is read from scratch."""
    cache.discard()
    yield
    cache.discard()


def written(path: Path, data: bytes) -> Path:
    """``data`` written to ``path`` as it stands: the bytes are the file."""
    path.write_bytes(data)
    return path


def held(path: Path, rows: list[list[str | None]] | None = None) -> Examined:
    """``path`` examined and held to every invariant.

    ``rows`` is what the file holds under its header, ``None`` for a field it
    left out, so that a written field read back missing fails.
    """
    examined = examine(path)
    table = None if rows is None else pl.DataFrame(rows, orient="row")
    assert_invariants(examined, table)
    return examined


def compared(examined: Examined) -> Compared:
    """The comparison path's outcome, which must be a reading."""
    assert isinstance(examined.compared, Compared), examined.compared
    return examined.compared


def viewed(examined: Examined) -> Viewed:
    """The viewer path's outcome, which must be a reading."""
    assert isinstance(examined.viewed, Viewed), examined.viewed
    return examined.viewed


def rows(examined: Examined) -> list[tuple[str | None, ...]]:
    """The comparison path's rows, as text or ``None``."""
    return compared(examined).text.rows()


def columns(examined: Examined) -> tuple[str, ...]:
    """The comparison path's header row, as the file wrote it."""
    return compared(examined).table.columns


def failure(examined: Examined) -> str:
    """The sentence both paths failed with, which must be the same named failure."""
    assert_invariants(examined)
    assert isinstance(examined.compared, EngineError), examined.compared
    assert isinstance(examined.viewed, EngineError), examined.viewed
    assert examined.compared.code == examined.viewed.code == UNREADABLE_FILE
    assert examined.compared.message == examined.viewed.message
    assert examined.path.name in examined.compared.message
    return examined.compared.message


# Line ends and the first line.


def test_cr_only_line_ends_split_into_rows(tmp_path: Path) -> None:
    """Classic Mac OS ends a line with CR alone; read as one line it would be one wide header."""
    path = written(tmp_path / "cr.csv", b'id,note\r1,"a\rb"\r2,c\r')
    assert b"\n" not in path.read_bytes()

    examined = held(path, [["1", "a\rb"], ["2", "c"]])
    assert columns(examined) == ("id", "note")
    assert rows(examined) == [("1", "a\rb"), ("2", "c")]


def test_crlf_line_ends_are_not_mistaken_for_cr_only(tmp_path: Path) -> None:
    path = written(tmp_path / "crlf.csv", b"id,note\r\n1,a\r\n2,b\r\n")

    examined = held(path, [["1", "a"], ["2", "b"]])
    assert rows(examined) == [("1", "a"), ("2", "b")]


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("lf", b"sep=;\nid;note\n1;a,b\n"),
        ("crlf", b"sep=;\r\nid;note\r\n1;a,b\r\n"),
        ("cr", b"sep=;\rid;note\r1;a,b\r"),
        ("bom", b"\xef\xbb\xbfsep=;\nid;note\n1;a,b\n"),
    ],
)
def test_an_excel_sep_line_is_the_delimiter_and_not_the_header(
    tmp_path: Path, name: str, data: bytes
) -> None:
    """Excel writes ``sep=;`` as a first line to say what splits the rest; it is not a row.

    The hint wins over detection, so ``a,b`` stays one cell even though a comma
    would split every row the same way too.
    """
    examined = held(written(tmp_path / f"{name}.csv", data), [["1", "a,b"]])
    assert columns(examined) == ("id", "note")
    assert rows(examined) == [("1", "a,b")]
    described = compared(examined).table.described
    assert described.delimiter == described.detected_delimiter == ";"


def test_a_sep_line_s_delimiter_can_still_be_overridden(tmp_path: Path) -> None:
    """The hint is detection's answer, and a delimiter the user chose beats detection.

    Read with a [[source]], which ``examine`` does not take: the one test here
    that is about a setting and not only the file.
    """
    path = written(tmp_path / "hinted.csv", b"sep=;\nid,note\n1,a\n")

    table = read_table(path, Source(delimiter=","))
    assert table.columns == ("id", "note")
    assert table.frame.collect().rows() == [("1", "a")]
    assert table.described.detected_delimiter == ";"


# Rows the wrong width.


def test_a_row_shorter_than_the_header_reads_its_missing_fields_as_missing(
    tmp_path: Path,
) -> None:
    """The fields a row left out were never written, so a missing cell is what was written."""
    path = written(tmp_path / "short.csv", b"id,name,note\n1,a\n2,b,c\n")

    examined = held(path, [["1", "a", None], ["2", "b", "c"]])
    assert rows(examined) == [("1", "a", None), ("2", "b", "c")]


def test_a_row_longer_than_the_header_fails_by_name(tmp_path: Path) -> None:
    """A field past the header has no column to go in, and dropping it would lose a written cell."""
    path = written(tmp_path / "long.csv", b"id,name\n1,a\n2,b,extra\n")

    message = failure(examine(path))
    assert "more fields than the header" in message
    assert "truncate_ragged_lines" not in message


# Quoting.


def test_a_quoted_newline_and_delimiter_stay_inside_one_cell(tmp_path: Path) -> None:
    path = written(tmp_path / "quoted.csv", b'id,note\n1,"one\ntwo, three"\n2,"say ""hi"""\n')

    examined = held(path, [["1", "one\ntwo, three"], ["2", 'say "hi"']])
    assert rows(examined) == [("1", "one\ntwo, three"), ("2", 'say "hi"')]


@pytest.mark.parametrize(
    ("name", "data", "column"),
    [
        ("row", b'id,note\n1,"never closed\n2,b\n3,c\n', 2),
        ("first", b'id,note\n"1,never closed\n2,b\n', 1),
        ("header", b'id,"note\n1,a\n2,b\n', 2),
    ],
)
def test_a_quote_that_is_never_closed_fails_by_name(
    tmp_path: Path, name: str, data: bytes, column: int
) -> None:
    """The open quote swallows every line after it into one cell; that is not a reading.

    Named by position, since a quote left open in the header leaves no name to
    give the column.
    """
    message = failure(examine(written(tmp_path / f"{name}.csv", data)))
    assert f"quote opened in column {column} is never closed" in message
    assert "infer_schema" not in message


@pytest.mark.parametrize(
    ("name", "tail", "said"),
    [
        ("long", b"9,z,extra\n", "more fields than the header"),
        ("unclosed", b'9,"z\n10,y\n', "quote opened in column 2 is never closed"),
    ],
)
def test_a_malformed_row_past_a_legacy_byte_still_fails_by_name(
    tmp_path: Path, name: str, tail: bytes, said: str
) -> None:
    """Past the detection sample, a windows-1252 byte makes the reader start again in 1252;
    the second read's failure is named as the first read's would be."""
    rows = b"".join(b"%d,plain\n" % n for n in range(10_000))
    path = written(
        tmp_path / f"{name}.csv", b"id,name\n" + rows + "8,café\n".encode("cp1252") + tail
    )
    assert path.stat().st_size > 64 * 1024

    message = failure(examine(path))
    assert said in message
    assert "Consider" not in message and "infer_schema" not in message


# Bytes and encodings.


def test_a_nul_byte_reads_as_a_character_in_its_cell(tmp_path: Path) -> None:
    """A NUL is a character like any other: kept, so a file with one differs from one without."""
    path = written(tmp_path / "nul.csv", b"id,note\n1,a\x00b\n2,c\n")

    examined = held(path, [["1", "a\x00b"], ["2", "c"]])
    assert rows(examined) == [("1", "a\x00b"), ("2", "c")]
    assert compared(examined).table.described.encoding == "utf-8"


@pytest.mark.parametrize("codec", ["utf-16-le", "utf-16-be"])
def test_utf16_without_a_byte_order_mark_is_read(tmp_path: Path, codec: str) -> None:
    """Excel's "Unicode text" export: tab-separated UTF-16, little-endian, with no mark.

    The byte order is found from where the NUL bytes of its ASCII fall, and
    the encoding is named ``utf-16`` like one with a mark.
    """
    text = "id\tname\n1\tcafé\n2\t日本\n"
    path = written(tmp_path / f"{codec}.csv", text.encode(codec))
    assert not path.read_bytes().startswith((b"\xff\xfe", b"\xfe\xff"))

    examined = held(path, [["1", "café"], ["2", "日本"]])
    assert columns(examined) == ("id", "name")
    assert rows(examined) == [("1", "café"), ("2", "日本")]
    described = compared(examined).table.described
    assert described.encoding == described.detected_encoding == "utf-16"
    assert described.delimiter == "\t"


def test_utf16_without_a_byte_order_mark_and_cr_only_line_ends_is_read(tmp_path: Path) -> None:
    path = written(tmp_path / "old-mac.csv", "id,name\r1,é\r".encode("utf-16-le"))

    assert rows(held(path, [["1", "é"]])) == [("1", "é")]


# Headers.


def test_empty_and_duplicate_headers_keep_every_column(tmp_path: Path) -> None:
    """Named as the file names them: two ``price`` and two blank headers, four columns."""
    path = written(tmp_path / "headers.csv", b"price,,price,\n1,2,3,4\n")

    examined = held(path, [["1", "2", "3", "4"]])
    assert columns(examined) == ("price", "", "price", "")
    assert rows(examined) == [("1", "2", "3", "4")]
    assert [column.name for column in viewed(examined).columns] == ["price", "", "price", ""]


# Nothing to read.


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("empty", b""),
        ("blank", b"\n\n"),
        ("spaces", b"  \n\t\r\n \n"),
        ("hinted", b"sep=;\n"),
        ("hinted-spaces", b"sep=;\n\n  \n"),
        ("long-blank", b"\n" * 200_000),
    ],
    # Named, not spelled out: pytest puts the id in PYTEST_CURRENT_TEST, and on
    # Windows 200,000 newlines is past what an environment variable may hold.
    ids=lambda value: value if isinstance(value, str) else f"{len(value)}-bytes",
)
def test_a_file_of_only_whitespace_fails_by_name(tmp_path: Path, name: str, data: bytes) -> None:
    """No header means no columns, so there is no table to put beside another one."""
    message = failure(examine(written(tmp_path / f"{name}.csv", data)))
    assert "no header row" in message


# Read as one column.


def unsplit(examined: Examined) -> tuple[bool, bool]:
    """Whether each path, the comparison's and the viewer's, says no delimiter split the file."""
    return compared(examined).table.described.unsplit, viewed(examined).view.described.unsplit


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("double-colon", b"id::name::amount\n1::Alice::10\n2::Bob::20\n"),
        ("double-colon-time", b"id::at\n1::12:30\n2::13:45\n"),
        ("tildes", b"id~~name\n1~~Alice\n"),
        (
            "fixed-width",
            b"id    name      amount\n1     Alice     10\n22    Bob       2000\n",
        ),
        (
            "fixed-width-full",
            b"id    name      amount\n1     Alice     10\n12345 Bobbbbbbb 2000\n",
        ),
    ],
)
def test_a_file_no_delimiter_splits_reads_as_one_column_and_says_so(
    tmp_path: Path, name: str, data: bytes
) -> None:
    """A delimiter longer than one character, or columns laid out by width, is not read.

    The file is read, as one column, rather than refused, and what was read says
    that no delimiter split it, so the bar can say why it is one column.
    """
    lines = data.decode().splitlines()
    examined = held(written(tmp_path / f"{name}.csv", data), [[line] for line in lines[1:]])
    assert columns(examined) == (lines[0],)
    assert unsplit(examined) == (True, True)


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("names", b"name\nAlice Smith\nBob\n"),
        ("numbers", b"amount\n1.5\n22.25\n"),
        ("times", b"at\n12:30\n13:45\n"),
        ("quoted", b'note\n"a,b"\n"c;d"\n'),
        ("hyphens", b"first-name\nAnn-Marie\nJean-Luc\n"),
        ("dotted", b"price.eur\n1.5\n2.5\n"),
        ("emails", b"e-mail\nx-y@a.com\nb-c@d.com\n"),
        ("paths", b"path/name\na/b\nc/d\n"),
        ("header-only", b"Total (USD)\n"),
        ("ellipsis", b"note\nwait...\nand...\n"),
        ("split", b"id,name\n1,Alice\n"),
        ("hinted", b"sep=;\nid::name\n1::Alice\n"),
    ],
)
def test_a_file_of_one_column_or_of_several_does_not_say_so(
    tmp_path: Path, name: str, data: bytes
) -> None:
    """A genuine one-column csv is not a file nothing split, though its values hold marks.

    Nor is a file whose ``sep=`` line names its delimiter: the file said.
    """
    assert unsplit(held(written(tmp_path / f"{name}.csv", data))) == (False, False)


def test_a_file_whose_delimiter_was_chosen_does_not_say_so(tmp_path: Path) -> None:
    """The user asked for the delimiter, so detection finding none is no longer the reading."""
    path = written(tmp_path / "chosen.csv", b"id::name\n1::Alice\n")

    assert not read_table(path, Source(delimiter=",")).described.unsplit
    assert read_table(path).described.unsplit


# A delimiter the user chose.


def chosen(path: Path, delimiter: str, rows: list[list[str | None]]) -> Examined:
    """``path`` examined with ``delimiter`` chosen over detection, and held to every invariant."""
    examined = examine(path, Source(delimiter=delimiter))
    assert_invariants(examined, pl.DataFrame(rows, orient="row"))
    return examined


@pytest.mark.parametrize(
    ("name", "delimiter", "data"),
    [
        ("caret", "^", b"id^name^amount\n1^Alice^10\n2^Bob^20\n"),
        ("colon", ":", b"id:name:amount\n1:Alice:10\n2:Bob:20\n"),
        ("space", " ", b"id name amount\n1 Alice 10\n2 Bob 20\n"),
        ("tilde", "~", b"id~name~amount\n1~Alice~10\n2~Bob~20\n"),
    ],
)
def test_a_delimiter_detection_does_not_choose_splits_the_file_when_chosen(
    tmp_path: Path, name: str, delimiter: str, data: bytes
) -> None:
    """Any one ASCII character splits a file as polars splits on any other, on both paths.

    Detection is unchanged: it still chooses among its four, and says what it chose.
    """
    examined = chosen(
        written(tmp_path / f"{name}.csv", data),
        delimiter,
        [["1", "Alice", "10"], ["2", "Bob", "20"]],
    )
    assert columns(examined) == ("id", "name", "amount")
    assert [column.name for column in viewed(examined).columns] == ["id", "name", "amount"]
    for table in (compared(examined).table, viewed(examined).view.table):
        assert table.described.delimiter == delimiter
        assert table.described.detected_delimiter == ","


@pytest.mark.parametrize(
    ("name", "delimiter"),
    [
        ("double-colon", "::"),
        ("section", "§"),
        ("empty", ""),
        ("quote", '"'),
        ("newline", "\n"),
        ("return", "\r"),
    ],
)
def test_a_delimiter_polars_cannot_split_on_is_refused_by_name(
    tmp_path: Path, name: str, delimiter: str
) -> None:
    """Not one ASCII character, or one that is not a delimiter: refused in Captain Grid's words.

    ``§`` is one character and two bytes in UTF-8, and polars splits on a byte.
    A quote and a line end are one byte each, and polars takes them, and reads
    nothing a delimiter would split. The refusal says what Captain Grid reads, and is
    marked as the setting's, not the file's, which is not at fault.
    """
    path = written(tmp_path / f"{name}.csv", b"id::name\n1::Alice\n")
    examined = examine(path, Source(delimiter=delimiter))

    message = failure(examined)
    assert "a delimiter is one ASCII character" in message
    assert "polars" not in message
    assert isinstance(examined.compared, EngineError)
    assert examined.compared.data["refused"] == "delimiter"


def test_a_delimiter_a_workbook_carries_is_not_refused(tmp_path: Path) -> None:
    """A [[source]]'s delimiter means nothing to a workbook, which is read without a word on it."""
    path = tmp_path / "book.xlsx"
    pl.DataFrame({"id": ["1"]}).write_excel(path)

    assert read_table(path, Source(delimiter="::")).columns == ("id",)


# An encoding the user chose.


def encoded(path: Path, encoding: str, name: str) -> Examined:
    """``path`` examined in ``encoding`` chosen over detection, its one row ``1`` and ``name``,
    and held to every invariant."""
    examined = examine(path, Source(encoding=encoding))
    assert_invariants(examined, pl.DataFrame([["1", name]], orient="row"))
    return examined


@pytest.mark.parametrize(
    ("encoding", "codec", "name"),
    [
        ("windows-1250", "cp1250", "Dvořák"),
        ("iso-8859-2", "iso-8859-2", "Erdős"),
        ("shift-jis", "shift_jis", "カタカナ"),
        ("gb18030", "gb18030", "汉字"),
        ("mac-roman", "mac_roman", "Café"),
    ],
)
def test_an_encoding_detection_does_not_choose_reads_its_own_characters_when_chosen(
    tmp_path: Path, encoding: str, codec: str, name: str
) -> None:
    """Each offered encoding reads a character only it has as that character, on both paths.

    Detection is unchanged: the file is not UTF-8, so it is detected as
    Windows-1252, and reads as something else until the encoding is chosen.
    """
    path = written(tmp_path / f"{encoding}.csv", f"id,name\n1,{name}\n".encode(codec))

    assert rows(held(path)) != [("1", name)]
    examined = encoded(path, encoding, name)
    assert rows(examined) == [("1", name)]
    for table in (compared(examined).table, viewed(examined).view.table):
        assert table.described.encoding == encoding
        assert table.described.detected_encoding == "windows-1252"


@pytest.mark.parametrize(
    ("encoding", "name"),
    [("cp437", "Café"), ("koi8-r", "Яков"), ("CP1250", "Dvořák")],
)
def test_any_codec_python_knows_reads_a_file_when_chosen(
    tmp_path: Path, encoding: str, name: str
) -> None:
    """ "Other…": a codec off the list is read as the offered ones are, in Python's codec."""
    path = written(tmp_path / "other.csv", f"id,name\n1,{name}\n".encode(encoding))

    assert rows(encoded(path, encoding, name)) == [("1", name)]


@pytest.mark.parametrize("encoding", ["UTF-16", "utf16", "utf_16"])
def test_utf16_named_another_way_through_other_finds_its_byte_order(
    tmp_path: Path, encoding: str
) -> None:
    """Typed rather than picked, UTF-16 with no mark is read as the listed one is."""
    path = written(tmp_path / "unmarked.csv", "id,name\n1,Café\n".encode("utf-16-le"))

    assert rows(encoded(path, encoding, "Café")) == [("1", "Café")]


@pytest.mark.parametrize("encoding", ["shift-jis", "utf-8"])
def test_a_byte_the_chosen_encoding_has_no_character_for_is_drawn_as_a_replacement(
    tmp_path: Path, encoding: str
) -> None:
    """A wrong choice looks wrong in the grid, where it can be changed, rather than failing.

    UTF-8 too, which polars reads itself: detected, a byte that is not UTF-8
    turns the reading to Windows-1252, and chosen, it is the user's to see.
    """
    # 0x80 is no character in Shift-JIS or UTF-8, and the euro sign in Windows-1252.
    path = written(tmp_path / "euro.csv", b"id,name\n1,\x80 5\n")

    examined = examine(path, Source(encoding=encoding))
    assert_invariants(examined)
    assert rows(examined) == [("1", "� 5")]


@pytest.mark.parametrize(
    ("name", "encoding"),
    [
        ("unknown", "klingon"),
        ("not-text", "base64"),
        ("strict-only", "idna"),
        ("undefined", "undefined"),
        ("empty", ""),
        ("spaced", "  "),
    ],
)
def test_an_encoding_python_does_not_know_is_refused_by_name(
    tmp_path: Path, name: str, encoding: str
) -> None:
    """Not a text codec Python has: refused in Captain Grid's words, as the setting's fault.

    ``base64`` is a codec Python knows, and not one that reads bytes as text;
    ``idna`` and ``undefined`` read none, since neither draws a byte it cannot
    read as a replacement.
    """
    path = written(tmp_path / f"{name}.csv", b"id,name\n1,Alice\n")
    examined = examine(path, Source(encoding=encoding))

    message = failure(examined)
    assert "an encoding is a text codec Python knows" in message
    assert isinstance(examined.compared, EngineError)
    assert examined.compared.data["refused"] == "encoding"


def test_an_encoding_a_workbook_carries_is_not_refused(tmp_path: Path) -> None:
    """A [[source]]'s encoding means nothing to a workbook, which is read without a word on it."""
    path = tmp_path / "book.xlsx"
    pl.DataFrame({"id": ["1"]}).write_excel(path)

    assert read_table(path, Source(encoding="klingon")).columns == ("id",)
