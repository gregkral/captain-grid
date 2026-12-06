"""What a parquet's footer says that polars does not: which of its columns are INT96,
which store a list in a layout polars misreads, and whether a footer polars refuses is
well formed.

An INT96 timestamp is a day and the nanoseconds into it, as Spark, Hive and
Impala write one. polars reads it at nanoseconds, where a timestamp holds
1677-09-21 to 2262-04-11, and a value outside that saturates: every one reads
as the same ``2262-04-11 23:47:16.854775807`` (ticket 22). What polars hands
back is a ``Datetime("ns")``, the dtype an INT64 timestamp at nanoseconds reads
as too, and an INT64 one at that nanosecond is really there — pandas'
``Timestamp.max`` is it. So which columns are INT96 is asked of the footer,
which polars does not say and pyarrow is not here to (ADR-0034).

The footer is Thrift's compact protocol, and only the start of it is read: the
format version, then the schema, a flat list of elements, each group followed
by its children. Every other field is skipped by its wire type, so a field
parquet-format adds later costs nothing.

A list is a repeated field, and parquet-format's LIST annotation came after
writers had laid lists out their own ways: a repeated field on its own, a
repeated primitive under a LIST group, a repeated group that is itself the list.
polars reads each of those without an error and wrong, its values lost or its
rows gone (ticket 24). So a column is asked whether it stores a repeated field
anywhere but where the standard puts one (``_standard``). Over the 71 files of
parquet-testing, that is the three polars misreads and none it reads.

polars reads the footer with a Thrift reader of its own, which refuses a footer
that is damaged, and one that is not but has what it does not know: a union's
variant from a newer writer, or a field an old one left out or gave its own
meaning (ticket 25). Its sentence is the same for both, so whether the footer is
well formed Thrift is asked here, where it is read to the end (``well_formed``).
"""

import struct
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

INT96 = 3
"""``Type.INT96`` in parquet-format's ``parquet.thrift``."""

_REPEATED = 2
"""``FieldRepetitionType.REPEATED``."""

_CONVERTED_MAP = frozenset({1, 2})
"""``ConvertedType.MAP`` and ``MAP_KEY_VALUE``, either of which a map's group carries."""

_CONVERTED_LIST = 3
"""``ConvertedType.LIST``."""

_LOGICAL_MAP = 2
"""The field of the ``LogicalType`` union set for a map."""

_LOGICAL_LIST = 3
"""The field of the ``LogicalType`` union set for a list."""

_MAGIC = b"PAR1"

# The fields read, by their ids in ``parquet.thrift``: ``FileMetaData.schema``, and a
# ``SchemaElement``'s ``type``, ``repetition_type``, ``name``, ``num_children``,
# ``converted_type`` and ``logicalType``.
_SCHEMA = 2
_TYPE, _REPETITION, _NAME, _CHILDREN, _CONVERTED, _LOGICAL = 1, 3, 4, 5, 6, 10

# Compact protocol wire types.
_TRUE, _FALSE, _BYTE, _I16, _I32, _I64, _DOUBLE, _BINARY, _LIST, _SET, _MAP, _STRUCT = range(1, 13)


@dataclass(frozen=True)
class Layout:
    """What the footer says of a parquet's top-level columns that polars does not."""

    int96: frozenset[str]
    """The columns that hold an INT96 at any depth."""

    legacy_lists: tuple[str, ...]
    """The columns that store a list outside the standard layout at any depth, in order."""


def layout(path: Path) -> Layout:
    """What the footer of the parquet at ``path`` says of its columns.

    Nothing for a file whose footer is not plain parquet, an encrypted one
    among them: that is for polars to refuse, in its own words.
    """
    data = _footer(path)
    if data is None:
        return Layout(frozenset(), ())
    columns = _Footer(data).columns()
    return Layout(
        frozenset(column.name for column in columns if INT96 in column.types),
        tuple(column.name for column in columns if column.legacy_list),
    )


def well_formed(path: Path) -> bool:
    """Whether the footer of the parquet at ``path`` is whole and well formed Thrift: a
    ``FileMetaData`` whose every field has a wire type and a length that fit, ending
    where the footer says it ends. Asked of every field, so of a footer polars has
    already refused: a file it reads has its footer read only as far as its schema."""
    data = _footer(path)
    return data is not None and _Footer(data).whole()


def _footer(path: Path) -> bytes | None:
    """The footer of the parquet at ``path``, or nothing for a file that does not end
    in one: too short to, not ending ``PAR1``, or stating a length it does not have."""
    with path.open("rb") as file:
        size = file.seek(0, 2)
        if size < 12:
            return None
        file.seek(-8, 2)
        length, magic = struct.unpack("<I4s", file.read(8))
        if magic != _MAGIC or length > size - 12:
            return None
        file.seek(-8 - length, 2)
        return file.read(length)


class _Footer:
    """A ``FileMetaData`` in Thrift's compact protocol, read as far as its schema, or to
    its end to ask whether it is whole."""

    def __init__(self, data: bytes) -> None:
        self.data = data
        self.at = 0

    def whole(self) -> bool:
        """Whether the footer is one ``FileMetaData`` and nothing after it."""
        try:
            self._skip(_STRUCT)
        except IndexError, ValueError, RecursionError:
            return False
        return self.at == len(self.data)

    def columns(self) -> list[_Column]:
        """Each top-level column, from the elements under it.

        The schema is a tree written depth first, so it is walked with the groups
        still owed children on a stack rather than by recursion: a struct can be
        nested deeper than Python recurses.
        """
        elements = self._schema()
        columns: list[_Column] = []
        owed = [(elements[0], elements[0].children)]
        for element in elements[1:]:
            while not owed[-1][1]:
                owed.pop()
            parent, left = owed[-1]
            owed[-1] = (parent, left - 1)
            if len(owed) == 1:
                columns.append(_Column(element.name, set()))
            column = columns[-1]
            if element.type is not None:
                column.types.add(element.type)
            if element.repetition == _REPEATED and not _standard(element, parent):
                column.legacy_list = True
            if element.children:
                owed.append((element, element.children))
        return columns

    def _schema(self) -> list[_Element]:
        for field, wire in self._fields():
            if field == _SCHEMA and wire == _LIST:
                return [self._element() for _ in range(self._list_size())]
            self._skip(wire)
        raise ValueError("the parquet footer has no schema")

    def _element(self) -> _Element:
        element = _Element()
        for field, wire in self._fields():
            if field == _TYPE and wire == _I32:
                element.type = self._int()
            elif field == _REPETITION and wire == _I32:
                element.repetition = self._int()
            elif field == _CONVERTED and wire == _I32:
                element.converted = self._int()
            elif field == _LOGICAL and wire == _STRUCT:
                element.logical = self._union()
            elif field == _NAME and wire == _BINARY:
                element.name = self._bytes().decode("utf-8", errors="replace")
            elif field == _CHILDREN and wire == _I32:
                element.children = self._int()
            else:
                self._skip(wire)
        return element

    def _union(self) -> int | None:
        """Which field of a union is set, its value skipped."""
        chosen = None
        for field, wire in self._fields():
            chosen = field
            self._skip(wire)
        return chosen

    def _fields(self) -> Iterator[tuple[int, int]]:
        """A struct's fields, until its stop byte, each as its id and its wire type."""
        field = 0
        while (header := self._byte()) != 0:
            delta, wire = header >> 4, header & 0x0F
            field = field + delta if delta else self._int()
            yield field, wire

    def _skip(self, wire: int) -> None:
        """Read past one value of wire type ``wire``, whatever it holds."""
        if wire in (_TRUE, _FALSE):
            return
        if wire == _BYTE:
            self.at += 1
        elif wire in (_I16, _I32, _I64):
            self._varint()
        elif wire == _DOUBLE:
            self.at += 8
        elif wire == _BINARY:
            self._bytes()
        elif wire in (_LIST, _SET):
            inner = self.data[self.at] & 0x0F
            for _ in range(self._list_size()):
                self._skip_value(inner)
        elif wire == _MAP:
            size = self._size()
            if size:
                kinds = self._byte()
                for _ in range(size):
                    self._skip_value(kinds >> 4)
                    self._skip_value(kinds & 0x0F)
        elif wire == _STRUCT:
            for _, inner in self._fields():
                self._skip(inner)
        else:
            raise ValueError(f"the parquet footer has a field of unknown wire type {wire}")

    def _skip_value(self, wire: int) -> None:
        """Skip one value in a list, a set or a map, where a boolean is a byte of its own
        rather than folded into a field's header."""
        self._skip(_BYTE if wire in (_TRUE, _FALSE) else wire)

    def _list_size(self) -> int:
        size = self._byte() >> 4
        return self._size() if size == 0x0F else size

    def _size(self) -> int:
        """A count of what follows, each at least a byte: so never more than the bytes
        left, which a damaged footer would otherwise have skipped for as long as its
        count says."""
        size = self._varint()
        if size > len(self.data) - self.at:
            raise ValueError("the parquet footer counts more than it holds")
        return size

    def _bytes(self) -> bytes:
        size = self._size()
        self.at += size
        return self.data[self.at - size : self.at]

    def _int(self) -> int:
        """A zigzag-encoded integer."""
        value = self._varint()
        return (value >> 1) ^ -(value & 1)

    def _varint(self) -> int:
        value = shift = 0
        while True:
            byte = self._byte()
            value |= (byte & 0x7F) << shift
            if byte < 0x80:
                return value
            shift += 7

    def _byte(self) -> int:
        self.at += 1
        return self.data[self.at - 1]


def _standard(repeated: _Element, parent: _Element) -> bool:
    """Whether ``repeated`` is where parquet-format's standard puts a repeated field: a
    group, the one child of a LIST group that is not repeated itself, holding its
    element, or of such a MAP group, holding a key and a value.

    A LIST's group named ``array`` or for the list and ``_tuple`` is the element itself
    by the format's backward-compatibility rules, as parquet-avro and parquet-thrift
    wrote one, so it is not the standard's however many fields it holds."""
    if parent.repetition == _REPEATED or parent.children != 1 or not repeated.children:
        return False
    if parent.converted == _CONVERTED_LIST or parent.logical == _LOGICAL_LIST:
        legacy = repeated.name in ("array", f"{parent.name}_tuple")
        return repeated.children == 1 and not legacy
    if parent.converted in _CONVERTED_MAP or parent.logical == _LOGICAL_MAP:
        return repeated.children <= 2
    return False


@dataclass
class _Element:
    """One ``SchemaElement``: a leaf has a physical type, a group has children."""

    name: str = ""
    type: int | None = None
    repetition: int | None = None
    children: int = 0
    converted: int | None = None
    logical: int | None = None


@dataclass
class _Column:
    """A top-level column, as the elements under it store it."""

    name: str
    types: set[int]
    legacy_list: bool = False
