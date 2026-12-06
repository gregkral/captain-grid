"""What a file that could not be read is made of, without anything it holds.

When a file fails to open, the user can report it without sharing their data
(*Report this file*): the ``unreadable_file`` [[engine error]] carries this
fingerprint, the extension shows it whole, and only on the user's say-so does it
become a GitHub issue. It is enough to rebuild a [[specimen]] from — who wrote
the file and in what shape — and never a cell value, a csv or workbook header,
or the file's path beyond its extension.

Parquet and Arrow column names are the exception, because they are the schema:
they go in, and the report shows them to the user before anything is sent.

**It never fails to compute.** It describes a file that has just failed to read,
so every part of it is read on the expectation that it will not be there: a part
that cannot be read is ``None``, and the error and the size still arrive.

The error is the one thing in it the file had a say in: the path is taken out of
it, but a library's sentence can quote what it choked on, which is one more
reason the user sees the whole report before anything is sent.
"""

import csv
import zipfile
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

import fastexcel
import polars as pl

from captain_grid_engine import encryption
from captain_grid_engine.reader import ARROWS, DELIMITED, WORKBOOKS, detect, start

LINES = 10
"""How many of a csv's first lines have their fields counted."""

_PART = 1024 * 1024
"""The most of any one workbook part read: the two read here are a few hundred bytes."""

_FOOTER = 16 * 1024 * 1024
"""The largest parquet footer read for its ``created_by``; one past it is not a footer."""


def fingerprint(path: Path, error: str, versions: Mapping[str, str | None]) -> dict[str, Any]:
    """The structure of the file at ``path``, which failed to read with ``error``.

    ``versions`` are polars' and fastexcel's, as the handshake says them.
    """
    extension = path.suffix.lower()
    found: dict[str, Any] = {
        "extension": extension,
        "size": _tried(lambda: path.stat().st_size),
        "error": _unnamed(error, path),
        "versions": dict(versions),
    }
    if extension in WORKBOOKS:
        found["workbook"] = _workbook(path)
    elif extension == ".parquet":
        found["parquet"] = {
            "created_by": _tried(lambda: _created_by(path)),
            "schema": _tried(lambda: _schema(pl.read_parquet_schema(path))),
        }
    elif extension in ARROWS:
        found["arrow"] = {"schema": _tried(lambda: _schema(pl.read_ipc_schema(path)))}
    elif extension in DELIMITED:
        found["csv"] = _tried(lambda: _csv(path)) or dict.fromkeys(_CSV)
    return found


def _schema(schema: Mapping[str, pl.DataType]) -> list[list[str]]:
    """A schema as the fingerprint says it: each column's name and dtype."""
    return [[name, str(dtype)] for name, dtype in schema.items()]


def _tried[T](read: Callable[[], T]) -> T | None:
    """What ``read`` finds, or nothing where the file will not say."""
    try:
        return read()
    except Exception:
        return None


def _unnamed(error: str, path: Path) -> str:
    """``error`` with the file's path and name taken out of it, and its folder and the home
    folder wherever they are said on their own.

    Longest first, so a path is taken out whole before its folder is.
    """
    resolved = _tried(path.resolve) or path
    said = {
        str(path): "<file>",
        str(resolved): "<file>",
        path.name: "<file>",
        str(path.parent): "<folder>",
        str(resolved.parent): "<folder>",
        str(_tried(Path.home) or path.anchor): "~",
    }
    for text in sorted(said, key=len, reverse=True):
        if len(text) > 1:
            error = error.replace(text, said[text])
    return error


def _workbook(path: Path) -> dict[str, Any]:
    """Who wrote a workbook, and its sheets: from its document properties and its index.

    Read from the zip rather than through calamine, which is what just failed
    on it; a legacy ``.xls`` is no zip, and a binary ``.xlsb`` keeps its index as
    records rather than xml, so their sheets are calamine's or nothing. An
    ``.ods`` names who wrote it in its ``meta.xml``, application and version in
    one, and keeps its sheets in its content, so they too are calamine's.

    An encrypted workbook keeps all of that inside its encryption, and says
    only how it is encrypted (``encryption.of``).
    """
    application = _tried(lambda: _property(path, "Application")) or _tried(lambda: _generator(path))
    version = _tried(lambda: _property(path, "AppVersion"))
    sheets = _tried(lambda: _sheets(path)) or _tried(
        lambda: list(fastexcel.read_excel(path).sheet_names)
    )
    return {
        "application": application,
        "version": version,
        "sheets": sheets,
        "encryption": encryption.of(path),
    }


def _part(path: Path, name: str) -> ElementTree.Element:
    """The xml part ``name`` of the workbook at ``path``, never more than ``_PART`` of it."""
    with zipfile.ZipFile(path) as workbook, workbook.open(name) as part:
        # The read is capped at _PART, and expat does not expand external entities.
        return ElementTree.fromstring(part.read(_PART))  # noqa: S314


def _property(path: Path, name: str) -> str | None:
    """One of the extended properties the producing application writes into ``docProps/app.xml``."""
    for element in _part(path, "docProps/app.xml"):
        if element.tag.rpartition("}")[2] == name:
            return element.text
    return None


def _generator(path: Path) -> str | None:
    """The application and version an OpenDocument file's ``meta.xml`` says wrote it."""
    for element in _part(path, "meta.xml").iter():
        if element.tag.rpartition("}")[2] == "generator":
            return element.text
    return None


def _sheets(path: Path) -> list[str]:
    """The sheet names ``xl/workbook.xml`` lists, in the workbook's order."""
    return [
        element.attrib["name"]
        for element in _part(path, "xl/workbook.xml").iter()
        if element.tag.rpartition("}")[2] == "sheet"
    ]


def _csv(path: Path) -> dict[str, Any]:
    """How a csv's start was detected, and how many fields each of its first lines split into.

    The detection is the reader's own, over the same sample, so it says what the
    reader decided rather than a second opinion.
    """
    detected = detect(start(path), path.suffix.lower())
    lines = detected.rows.splitlines(keepends=True)[:LINES]
    return {
        "encoding": detected.encoding,
        "delimiter": detected.delimiter,
        # Counted by the ``csv`` module over a bounded sample, as the reader's
        # delimiter detection counts them, so a quoted delimiter is not a field.
        "fields": [len(row) for row in csv.reader(lines, delimiter=detected.delimiter)],
    }


_CSV = ("encoding", "delimiter", "fields")
"""What a csv's part says, each ``None`` where the file could not be opened to say it."""


# A parquet's ``created_by``, which polars does not hand out: its footer is a
# Thrift compact-protocol ``FileMetaData`` whose sixth field it is, so the few
# fields before it are stepped over by type. Bounded by the footer's size, which
# the file states: the row groups it steps over are as many as the writer made,
# and it runs once, on a file that has already failed.

_MAGIC = b"PAR1"
_CREATED_BY = 6
_STOP, _TRUE, _FALSE, _BYTE, _I16, _I32, _I64, _DOUBLE, _BINARY = range(9)
_LIST, _SET, _MAP, _STRUCT = 9, 10, 11, 12
_DEPTH = 64
"""How deep a footer's structs may nest before it is taken to be noise."""


def _created_by(path: Path) -> str | None:
    """What a parquet says wrote it, from its footer."""
    with path.open("rb") as file:
        file.seek(-8, 2)
        tail = file.read(8)
        length = int.from_bytes(tail[:4], "little")
        if tail[4:] != _MAGIC or not 0 < length <= _FOOTER:
            return None
        file.seek(-8 - length, 2)
        return _Footer(file.read(length)).created_by()


class _Footer:
    """A Thrift compact-protocol struct read forward from its first byte.

    Every step checks it is still inside the footer, so a corrupt one ends in an
    error rather than in a walk through sizes it made up.
    """

    def __init__(self, stored: bytes) -> None:
        self._stored = stored
        self._at = 0

    def created_by(self) -> str | None:
        """The ``created_by`` field, or nothing where the writer left it out."""
        field = 0
        while (header := self._byte()) != _STOP:
            kind = header & 0x0F
            field = field + (header >> 4) if header >> 4 else self._zigzag()
            if field == _CREATED_BY and kind == _BINARY:
                return self._binary().decode("utf-8", errors="replace")
            self._skip(kind, 0)
        return None

    def _byte(self) -> int:
        """The next byte."""
        at = self._at
        self._at += 1
        return self._stored[at]

    def _step(self, length: int) -> None:
        """Past the next ``length`` bytes, which have to be in the footer."""
        self._at += length
        if self._at > len(self._stored):
            raise ValueError("a value runs past the end of the footer")

    def _varint(self) -> int:
        """An unsigned variable-length integer."""
        value, shift = 0, 0
        while True:
            byte = self._byte()
            value |= (byte & 0x7F) << shift
            if not byte & 0x80:
                return value
            shift += 7

    def _zigzag(self) -> int:
        """A signed variable-length integer."""
        value = self._varint()
        return (value >> 1) ^ -(value & 1)

    def _binary(self) -> bytes:
        """A length-prefixed string of bytes."""
        length = self._varint()
        self._step(length)
        return self._stored[self._at - length : self._at]

    def _skip(self, kind: int, depth: int) -> None:
        """Past one value of Thrift type ``kind``, ``depth`` structs down."""
        if depth > _DEPTH:
            raise ValueError("the footer nests deeper than any parquet writes")
        if kind in (_TRUE, _FALSE):
            return
        if kind == _BYTE:
            self._step(1)
        elif kind in (_I16, _I32, _I64):
            self._varint()
        elif kind == _DOUBLE:
            self._step(8)
        elif kind == _BINARY:
            self._binary()
        elif kind in (_LIST, _SET):
            header = self._byte()
            size = header >> 4 if header >> 4 != 0x0F else self._varint()
            # Every element is at least a byte, so a size past what is left is noise.
            self._room(size)
            for _ in range(size):
                # A boolean in a list is a byte of its own, not a field header's type.
                self._skip(_BYTE if header & 0x0F in (_TRUE, _FALSE) else header & 0x0F, depth + 1)
        elif kind == _MAP:
            size = self._varint()
            self._room(size)
            if size:
                types = self._byte()
                for _ in range(size):
                    self._skip(types >> 4, depth + 1)
                    self._skip(types & 0x0F, depth + 1)
        elif kind == _STRUCT:
            while (header := self._byte()) != _STOP:
                if not header >> 4:
                    self._zigzag()
                self._skip(header & 0x0F, depth + 1)
        else:
            raise ValueError(f"no Thrift type {kind}")

    def _room(self, size: int) -> None:
        """That ``size`` more values, a byte each at the least, fit in what is left."""
        if size > len(self._stored) - self._at:
            raise ValueError("a collection is larger than the footer holding it")
