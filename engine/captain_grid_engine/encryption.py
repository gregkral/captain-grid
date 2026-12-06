"""Whether a workbook that could not be read is encrypted, and how.

An encrypted ``.xlsx``, ``.xlsm`` or ``.xlsb`` is not the zip its extension
promises. Office wraps the workbook, encrypted, in an OLE compound file: an
``EncryptedPackage`` stream, beside a ``\\x06DataSpaces`` storage that names the
transform that encrypted it (MS-OFFCRYPTO 2.1). ``DRMEncryptedTransform`` is a
sensitivity label's, Information Rights Management, which only Office signed in
to the owner's tenant can undo; ``StrongEncryptionTransform`` is a password's.
calamine sees neither, only a zip that is broken, so without this the user is
told a library failed on their file and offered a report that cannot help.

Asked only once a read has already failed, so the normal path costs nothing.
It reads the file's header and its directory, a few sectors of names, and
never the encrypted package: what a file is is said by the names it holds.
A legacy ``.xls`` is a compound file too, which is why only the zip formats
are asked about at all.
"""

import struct
from pathlib import Path
from typing import BinaryIO, Final, Literal

type Kind = Literal["rights_management", "password", "unknown"]
"""How a workbook is encrypted: the ``encryption`` its ``unreadable_file`` carries (ADR-0018)."""

RIGHTS_MANAGEMENT: Final = "rights_management"
"""A sensitivity label with encryption (Microsoft Purview Information Rights Management)."""

PASSWORD: Final = "password"  # noqa: S105 - the name of a kind of encryption, not a secret
"""A password set in Excel's *Encrypt with Password*."""

UNKNOWN: Final = "unknown"
"""An ``EncryptedPackage`` under a transform neither of the others names."""

ENCRYPTABLE = (".xlsx", ".xlsm", ".xlsb")
"""The extensions whose file is a zip unless it is encrypted, and so the ones asked about."""

ADVICE: dict[Kind, str] = {
    RIGHTS_MANAGEMENT: (
        "it is protected by a sensitivity label that only Microsoft Office can open. In "
        "Excel, change its label to one without encryption, or copy the sheet into a new "
        "workbook, and open that copy."
    ),
    PASSWORD: (
        "it is encrypted with a password. Open it in Excel, clear the password under File > "
        "Info > Protect Workbook > Encrypt with Password, save a copy, and open that copy."
    ),
    UNKNOWN: (
        "it is encrypted. Open it in Excel, save a copy without encryption, and open that copy."
    ),
}
"""Why a workbook encrypted each way could not be read, and what to do instead."""

_MAGIC = bytes.fromhex("d0cf11e0a1b11ae1")
_PACKAGE = "EncryptedPackage"
_TRANSFORMS: dict[str, Kind] = {
    "DRMEncryptedTransform": RIGHTS_MANAGEMENT,
    "StrongEncryptionTransform": PASSWORD,
}

_HEADER = 512
_ENTRY = 128
_HELD = 109
"""How many FAT sectors the header lists itself; the rest are in the DIFAT's chain."""
_LAST = 0xFFFFFFFA
"""The highest sector number that is a sector; those past it end a chain or mark one free."""
_DIRECTORY = 256
"""The most directory sectors read. An encrypted workbook's directory fills three or four;
a chain longer than this is a loop or noise."""


def of(path: Path) -> Kind | None:
    """How the workbook at ``path`` is encrypted, or nothing where it is not, or will not say.

    Never raises: it describes a file that has just failed to read, and a
    compound file too broken to list its names is not called encrypted.
    """
    if path.suffix.lower() not in ENCRYPTABLE:
        return None
    try:
        with path.open("rb") as file:
            header = file.read(_HEADER)
            if len(header) < _HEADER or not header.startswith(_MAGIC):
                return None
            names = _Compound(file, header).names()
    except OSError, ValueError, struct.error:
        return None
    if _PACKAGE not in names:
        return None
    return next((kind for name, kind in _TRANSFORMS.items() if name in names), UNKNOWN)


class _Compound:
    """An OLE compound file (MS-CFB), read for the names in its directory and nothing else."""

    def __init__(self, file: BinaryIO, header: bytes) -> None:
        (shift,) = struct.unpack_from("<H", header, 0x1E)
        if shift not in (9, 12):
            raise ValueError(f"no compound file has sectors of 2**{shift} bytes")
        self._file = file
        self._size = 1 << shift
        self._per = self._size // 4
        (self._directory,) = struct.unpack_from("<I", header, 0x30)
        (self._difat,) = struct.unpack_from("<I", header, 0x44)
        self._held = struct.unpack_from(f"<{_HELD}I", header, 0x4C)

    def names(self) -> set[str]:
        """The name of every storage and stream the directory holds."""
        names: set[str] = set()
        sector = self._directory
        for _ in range(_DIRECTORY):
            if sector > _LAST:
                return names
            stored = self._sector(sector)
            for at in range(0, self._size, _ENTRY):
                length, kind = struct.unpack_from("<HB", stored, at + 0x40)
                if kind and 2 <= length <= 64:
                    names.add(stored[at : at + length - 2].decode("utf-16-le", errors="replace"))
            sector = self._next(sector)
        raise ValueError("the directory runs longer than any workbook's")

    def _sector(self, number: int) -> bytes:
        """Sector ``number``, whole, or a ``ValueError`` where the file ends first."""
        self._file.seek((number + 1) * self._size)
        stored = self._file.read(self._size)
        if len(stored) < self._size:
            raise ValueError(f"sector {number} is past the end of the file")
        return stored

    def _next(self, sector: int) -> int:
        """The sector after ``sector`` in its chain, from the FAT."""
        fat = self._sector(self._fat(sector // self._per))
        return struct.unpack_from("<I", fat, sector % self._per * 4)[0]

    def _fat(self, index: int) -> int:
        """Where the ``index``th FAT sector is: in the header, or down the DIFAT's chain."""
        if index < _HELD:
            return self._held[index]
        index -= _HELD
        sector = self._difat
        # Each DIFAT sector lists ``_per - 1`` FAT sectors and ends with the next one.
        for _ in range(index // (self._per - 1)):
            sector = struct.unpack_from("<I", self._sector(sector), self._size - 4)[0]
        return struct.unpack_from("<I", self._sector(sector), index % (self._per - 1) * 4)[0]
