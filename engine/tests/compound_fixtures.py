"""Hand-built OLE compound files, laid out as an encrypted Office workbook's are.

An encrypted ``.xlsx`` is not a zip: Office wraps the workbook, encrypted, in a
compound file's ``EncryptedPackage`` stream, beside a ``\\x06DataSpaces`` storage
naming the transform that encrypted it (MS-OFFCRYPTO 2.1). Real workbooks
encrypted with a password are vendored from Apache POI, but no rights-managed
one can be: it is its owner's tenant's. So these carry the storages and streams
by name, empty, which is all a reader that asks what a file is can look at. They
are the suite's only rights-managed case, and its only 4096-byte sectors and
directory past the header's FAT list.

The directory spans more than one sector, so a reader has to follow the FAT
from one to the next, as it would in a real file.
"""

import struct
from itertools import pairwise
from pathlib import Path

_MAGIC = bytes.fromhex("d0cf11e0a1b11ae1")
_FREE, _END, _FAT, _DIF, _NONE = 0xFFFFFFFF, 0xFFFFFFFE, 0xFFFFFFFD, 0xFFFFFFFC, 0xFFFFFFFF
_STORAGE, _STREAM, _ROOT = 1, 2, 5

type Tree = dict[str, "Tree | None"]
"""A storage's children by name: a storage is a ``Tree``, a stream is ``None``."""


def _data_spaces(transform: str, data_space: str) -> Tree:
    """The ``\\x06DataSpaces`` storage for one transform, as MS-OFFCRYPTO 2.2 lays it out."""
    return {
        "Version": None,
        "DataSpaceMap": None,
        "DataSpaceInfo": {data_space: None},
        "TransformInfo": {transform: {"\x06Primary": None}},
    }


RIGHTS_MANAGED: Tree = {
    "\x06DataSpaces": _data_spaces("DRMEncryptedTransform", "DRMEncryptedDataSpace"),
    "EncryptedPackage": None,
    "\x05SummaryInformation": None,
}
"""A workbook under a sensitivity label (Information Rights Management)."""

PASSWORD: Tree = {
    "\x06DataSpaces": _data_spaces("StrongEncryptionTransform", "StrongEncryptionDataSpace"),
    "EncryptionInfo": None,
    "EncryptedPackage": None,
}
"""A workbook encrypted with a password."""


def write_compound(path: Path, tree: Tree, shift: int = 9, far: bool = False) -> Path:
    """A compound file at ``path`` holding ``tree``, every stream in it empty.

    ``shift`` is the sector size as a power of two: 9 for a version 3 file, 12
    for a version 4 one. ``far`` puts the directory past every sector the
    header's own list of FAT sectors covers, as in a workbook of more than about
    7 MB, so that finding it means walking the DIFAT. It pads the file to reach
    there, with free sectors.
    """
    size = 1 << shift
    per = size // 4
    entries: list[tuple[str, int, list[int]]] = []

    def add(name: str, kind: int, children: Tree) -> int:
        at = len(entries)
        entries.append((name, kind, []))
        for child, below in children.items():
            entries[at][2].append(
                add(child, _STREAM, {}) if below is None else add(child, _STORAGE, below)
            )
        return at

    add("Root Entry", _ROOT, tree)
    # Each storage's children are one chain of right siblings: a degenerate tree,
    # and a valid one, since only the order of names is a red-black tree's concern.
    right = dict.fromkeys(range(len(entries)), _NONE)
    for _, _, children in entries:
        for this, following in pairwise(children):
            right[this] = following
    directory = b"".join(
        _entry(name, kind, right[at], children[0] if children else _NONE)
        for at, (name, kind, children) in enumerate(entries)
    )
    directory += b"\0" * (-len(directory) % size)
    sectors = len(directory) // size
    if not far:
        # Sector 0 is the FAT; the directory is sectors 1 to ``sectors``, chained in order.
        chain = [_FAT, *range(2, sectors + 1), _END]
        fat = struct.pack(f"<{per}I", *chain, *[_FREE] * (per - len(chain)))
        header = _header(shift, first=1, fats=1, held=0, difat=_END, difats=0)
        path.write_bytes(header + fat + directory)
        return path
    # Sector 0 is the DIFAT, and sectors 1 to 110 the FAT: the header lists the
    # first 109 and the DIFAT the last, which covers the directory, at the first
    # sector only it does.
    fats = _HELD + 1
    first = _HELD * per
    table = [_DIF, *[_FAT] * fats, *[_FREE] * (first - 1 - fats)]
    table += [*range(first + 1, first + sectors), _END]
    table += [_FREE] * (fats * per - len(table))
    fat = struct.pack(f"<{fats * per}I", *table)
    difat = struct.pack(f"<{per}I", fats, *[_FREE] * (per - 2), _END)
    header = _header(shift, first=first, fats=fats, held=1, difat=0, difats=1)
    padding = b"\0" * ((first - 1 - fats) * size)
    path.write_bytes(header + difat + fat + padding + directory)
    return path


_HELD = 109
"""How many FAT sectors a header lists itself."""


def _header(shift: int, first: int, fats: int, held: int, difat: int, difats: int) -> bytes:
    """A header for sectors of ``2**shift`` bytes, padded to a sector, its directory at
    ``first``, its ``fats`` FAT sectors running on from ``held``, and its DIFAT from ``difat``."""
    fixed = struct.pack(
        "<8s16sHHHHH6sIIIIIIIII",
        _MAGIC,
        b"\0" * 16,
        0x3E,
        3 if shift == 9 else 4,
        0xFFFE,
        shift,
        6,
        b"\0" * 6,
        0,
        fats,
        first,
        0,
        4096,
        _END,
        0,
        difat,
        difats,
    )
    listed = fixed + struct.pack(
        f"<{_HELD}I", *range(held, held + min(fats, _HELD)), *[_FREE] * (_HELD - min(fats, _HELD))
    )
    return listed + b"\0" * ((1 << shift) - len(listed))


def _entry(name: str, kind: int, right: int, child: int) -> bytes:
    """One directory entry: a black node, empty, with its right sibling and first child."""
    said = (name + "\0").encode("utf-16-le")
    return struct.pack(
        "<64sHBBIII16sIQQIQ",
        said,
        len(said),
        kind,
        1,
        _NONE,
        right,
        child,
        b"\0" * 16,
        0,
        0,
        0,
        _END,
        0,
    )
