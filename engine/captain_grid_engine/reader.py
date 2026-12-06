"""Reading a file into a table the comparison can work on.

**Every file becomes a parquet, and every table is a scan of one** (ADR-0020).
A csv is streamed into one, a workbook is read into one, a parquet is rewritten
as one with its columns cast to text, and an Arrow file or JSON lines are
copied into a typed parquet and rewritten from that; from there down there is a
single code path, and what a table holds is a ``LazyFrame`` over a file rather
than rows in memory. Polars is handed the whole question — the scan, the join and every
verdict — before any of it runs, and picks the plan itself, which is what
ADR-0020 buys. The conversion is paid once per file rather than once per
comparison, so a comparison re-run under a new profile does not read a workbook
again (see ``cache.py``), and a caller that only wants the summary never
materialises either file at all.

**A [[window]] reads a screenful, never the file.** The rows a screenful names fall
in a bounded number of [[block]]s, so the scan is sliced into those before it is
collected and what comes back is a [[held slice]]. The blocks stay on the table,
so scrolling back and re-comparing under a new profile are both answered from
memory. ADR-0011 lets the window path materialise because a screenful is
bounded; this is where that permission stays about the screenful rather than
about the file behind it.

Reading is a dispatch on file extension and nothing else in the engine branches
on format: a csv, a workbook, a parquet, an Arrow file and JSON lines converge
on tables that are indistinguishable to every later step, down to the row hash.

A parquet, and an Arrow file or JSON lines read as one, can hand the reader a
column that is not text to begin with, and three kinds of column have no cast
to text. Each reads in a standard text form instead, rendered by one polars
expression over the column rather than by a function per row: a [[nested
column]] as JSON (ADR-0026), a list as ``[1,2]`` and a struct as ``{"a":1}``; a
duration as ISO 8601, ``PT1H30M``; and binary as lowercase hex, ``ff00``
(ADR-0042).

**A column still without a text form does not sink the file** (ADR-0042). It is
marked unreadable, with the reason, and read as missing throughout; every other
column is read as ever. Whether a column has one is a question about its dtype,
which the footer answers, and never about its values (``no_text_form``).

**Every column is read as text, deliberately** (ADR-0017). A reader that infers a
column's type from a sample destroys the values that do not fit it — one ``n/a``
in a numeric column becomes ``null``, which in a diff tool is a real change
vanishing, and it needs a thousand rows to fire so no small fixture catches it.
ADR-0006 infers type per *value* anyway, so a native dtype would only be
re-parsed on the way in.

**Each column's [[column type]] is then found from that text** (ADR-0044), as part
of the conversion and kept with it: the first type every non-blank value reads
as, exactly as written (``column_types.found``), or the dtype a parquet stores.
The comparison still compares text; a [[viewer]] holds a parquet cast from the
text one by those types (``read_typed``), so the two read a file one way between
them and a workbook is read once.

What the Excel reader returns is decided by the cells the workbook stores, not by
the range it declares; ADR-0017 states the four cases and ``tests/test_readers.py``
asserts them.

**Nothing here globs.** Every scan is told `glob=False`, or for JSON lines, which
cannot be, handed a pattern that matches only its path, because a path is a path
the user picked and not a pattern: ``invoices[1].xlsx`` is what a browser calls
the second copy of a download, and a scan that expands it matches nothing and
fails with a sentence about path expansion.

The conversion is also where a file gets to fail. Everything polars objects to —
a missing file, bytes that are not a workbook, a csv with no header — is raised
while converting, which is what keeps ``unreadable_file`` a thing the reader
reports rather than a polars exception surfacing from the middle of a comparison
(ADR-0018). A parquet a [[viewer]] scans in place is not converted, and its
pages fail by name where they are first read instead (``decoding``).
"""

import codecs
import csv
import io
import os
import re
import shutil
import sys
from collections.abc import Callable, Collection, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field, replace
from functools import cached_property
from pathlib import Path
from typing import Any, NamedTuple

import fastexcel
import polars as pl
from polars._typing import PolarsDataType

from captain_grid_engine import cache, encryption, footer, workbook_process
from captain_grid_engine.column_types import DATE, NUMERIC, column_type, day, found, held_as
from captain_grid_engine.errors import INTERNAL, UNREADABLE_FILE, UNSUPPORTED_FORMAT, EngineError
from captain_grid_engine.longest import Longest, longest
from captain_grid_engine.profile import NO_HEADER_ROW, HeaderRow, Source, named_by_place
from captain_grid_engine.said import STRING, Said, col

HELD_ROWS = 512
"""How many rows one [[block]] of a table covers.

A window's rows are rounded out to whole blocks, so the rows around the ones a
screenful named come along and a window back over them is answered from memory.

**Measured at the size the front end actually asks for.** `store.ts` fetches two
hundred entries a request, not a screenful of forty, and two hundred entries
under the differences [[lens]] land in far more blocks than forty do — so
the number is chosen against two hundred, and ``HELD_BLOCKS`` with it.

Against a fixed memory cap of ``HELD_ROWS * HELD_BLOCKS``, smaller blocks win
(2026-09-15, dev machine; six windows of two hundred, then three of them asked
again). On a 900,000 x 20 pair with a difference every twenty thousand rows:
512-row blocks read 24,064 rows and **re-read nothing**, where 4,096-row blocks
read 184,320 and re-read 106,496 — the same memory holds eight times fewer
places, and the differences lens needs places rather than length. Scrolling
on costs 8.9 ms either way. On a 400,000 x 20 pair with a difference every
thousand rows, 512 reads 78,336 and re-reads nothing against 151,552 and 61,440.

Smaller still buys little and costs a read apiece: 256-row blocks halve the rows
read and cost 9.5 ms a window on the 904,288 x 54 pair against 6.6 ms at 512.
"""

HELD_BLOCKS = 256
"""How many [[block]]s a table keeps, least recently used dropped first.

The cap is really the product of this and ``HELD_ROWS`` — 131,072 rows, about a
seventh of what the whole collected file cost on the 904,288 x 54 pair ADR-0010
budgets for — and what this half of it decides is how many separate *places* in
the file fit inside that. Two hundred entries under the differences lens
are two hundred separate places on a sparse pair, so the number has to be
hundreds for scrolling back over a few requests to cost nothing.

A window that names more blocks than this keeps them all for the window that
asked — dropping a block this window needs would be reading it twice in one
breath — and the cap applies again at the next window.
"""

_APART = pl.QueryOptFlags(comm_subplan_elim=False)
"""The block read's flags: no shared scan, so each block is read on its own (``Table._collect``)."""


@dataclass(frozen=True, eq=False)
class HeldSlice:
    """The rows one [[window]] shows, in memory, and where each of them landed.

    What a window gathers its cells from. ADR-0011 lets the window path
    materialise, because a screenful is bounded; this is what keeps that
    permission about the screenful rather than about the file behind it. The
    [[block]]s it is assembled from outlive it on the table, so the next window
    over the same rows is answered without going back to the parquet.

    Identity is what equality means here — ``eq=False`` — because ``frame`` is a
    polars frame, and a generated ``__eq__`` over one answers by raising.
    """

    frame: pl.DataFrame
    """The blocks this window's rows fall in, end to end in file order."""
    positions: pl.Series
    """Where in ``frame`` each entry of the window sits; null where the entry has no row."""

    def gathered(self, names: Sequence[str] | None = None) -> pl.DataFrame:
        """Every column, gathered for the rows this window shows, in its order.

        Called ``names`` where they are given, and what the table calls them where not.

        A null stays a null — an entry this side has no row for is nothing to
        paint, not a row to find.

        One gather of the whole frame rather than one a column (issue 26): a
        ``Series.gather`` is a query of its own collected, so a window of 2,000
        columns was 2,000 of them. Indexed rather than ``select``-ed, because
        indexing a frame by a series of row numbers is polars' own
        ``gather_with_series``, and an expression a column is planned a column
        at a time: 0.31ms against 1.86ms over 2,000 columns (2026-09-27).
        Cast to polars' index type, which is the one a series of nothing but
        nulls is not mistaken for column numbers in.
        """
        gathered = self.frame[self.positions.cast(pl.get_index_type())]
        if names is not None:
            gathered.columns = list(names)
        return gathered


_BLOCK = "block"
"""What a window's row indices are called once divided into block numbers."""


@dataclass(frozen=True)
class Described:
    """What reading a file found out about it, and what it did about each [[source]] setting.

    The front end offers the user the choices a file has — a workbook's sheets,
    a csv's delimiter and encoding — so it has to be told what they are and which
    one was used. Detection runs whether or not the user overrode it, because an
    override is only legible beside what it overrode.
    """

    format: str = ""
    """``csv``, ``xlsx`` or ``parquet``: which of these fields mean anything."""
    sheets: tuple[str, ...] = ()
    """A workbook's sheets, in the workbook's order."""
    sheet: str | None = None
    """The sheet that was read."""
    header_row: HeaderRow = 0
    """The [[header row]] the file was read from, counted from 0 (ADR-0064, ADR-0078), or
    ``NO_HEADER_ROW`` (ADR-0084)."""
    headed: bool = False
    """Whether the file has a [[header row]] *Read as* can set (``HEADED``).

    Every format Captain Grid reads has one (ADR-0078), so the engine sets it for
    every file, a [[snapshot]]'s parquet too. The tab does not offer a snapshot's
    header row: it masks it (``snapshotFile`` in ``profile.ts``).
    """
    missing_sheet: str | None = None
    """The sheet the [[source]] asked for where the workbook has none of that name.

    The first sheet is read instead and this says so, rather than a renamed tab
    making a remembered pair impossible to open.
    """
    delimiter: str | None = None
    """The delimiter a csv was read with."""
    detected_delimiter: str | None = None
    """The delimiter detection chose, whatever was then used."""
    encoding: str | None = None
    """The encoding a csv was read with."""
    detected_encoding: str | None = None
    """The encoding detection chose, whatever was then used."""
    unsplit: bool = False
    """Whether a csv was read as one column because no delimiter Captain Grid reads split it.

    Its rows look split by something else: a delimiter of more than one
    character, or columns laid out by width. Neither is read, and the bar says
    so, rather than leaving the user to wonder why the file is one column. Never
    where the user chose the delimiter or a ``sep=`` line named it.
    """


class Redrawn(NamedTuple):
    """Where a table's columns are that the grid draws other than as their text."""

    dates: tuple[int, ...]
    """Date columns, drawn without a midnight (ADR-0017)."""
    numbers: tuple[int, ...]
    """Number columns, drawn grouped (ADR-0106)."""


@dataclass(frozen=True)
class Table:
    """A file read as a lazy frame, and what its columns are called.

    One side of a comparison, where every column is ``String`` (``read_table``),
    or the source a [[viewer]] looks at, held at its [[column type]]s (``read_typed``).
    """

    frame: pl.LazyFrame
    """The rows, unread.

    Lazy all the way to the comparison's single ``collect``, so the plan polars
    optimises is the whole question rather than a read followed by one.
    """
    source: Path | None = None
    """The file this was read from, where there was one."""
    parquet: Path | None = None
    """The [[normalised parquet]] the frame scans, where the table came from a file."""
    headers: tuple[str, ...] | None = None
    """The header text the file gave each column, where a frame cannot hold it.

    A file may name two columns the same thing and a frame may not, so the
    display headers and the frame's own names are not always the same list. A
    reader leaves this unset and lets the frame speak for itself; a caller
    holding headers a frame would reject sets it. Either way the comparison
    addresses a column by its position and never by its name.
    """
    described: Described = Described()
    """What the file offered and how it was read — its sheets, a csv's delimiter and encoding."""
    types: tuple[str, ...] | None = None
    """Each column's [[column type]], where the table came from a file (ADR-0044).

    The same whichever of the comparison and the viewer read the file, because
    the conversion finds them: a comparison's table is still text, and this
    says what the viewer holds each of its columns as.
    """
    unreadable: Mapping[int, str] = field(default_factory=dict)
    """Why each column with no text form has none, by its position (ADR-0042).

    Such a column is read as missing in every row, and the comparison leaves it
    out of every row's verdict; this is what says it was never read at all.
    """
    _blocks: dict[int, pl.DataFrame] = field(default_factory=dict, repr=False, compare=False)
    """The [[block]]s of this table that are in memory, oldest use first.

    A dict rather than a field of the table because a table is frozen and this
    is a cache rather than a fact about the file: the rows recent windows asked
    for, kept so that scrolling back and forth does not go to the parquet each
    time, and dropped oldest-first past ``HELD_BLOCKS``. Two comparisons over
    the same ``Table`` share it, which is what the whole collected file used to
    be for — though the protocol does not yet reach that: ``Session._open``
    reads both paths afresh on every ``open``, so a key or a rule changed in the
    UI builds new tables with nothing held. The [[normalised parquet]] is still
    reused (``cache.py``); the blocks are not.
    """
    _collected: list[int] = field(default_factory=lambda: [0], repr=False, compare=False)
    """How many rows this table has read from the parquet, ever, in a list of one."""

    @cached_property
    def schema(self) -> pl.Schema:
        """The frame's columns and dtypes, without reading a row of it.

        A parquet says what it holds in its footer, so this is metadata rather
        than data — which is what lets the width and the column names be
        available everywhere without anything being collected.

        Asked of a clone, because asking the frame itself costs every later
        query over it its pushdown: polars 1.44 then keeps a row index and a
        filter out of the parquet scan rather than in it. A [[filter]] over
        21,702,944 rows took 0.92s after ``frame.collect_schema()`` and 0.24s
        after ``frame.clone().collect_schema()`` (2026-09-23).
        """
        return self.frame.clone().collect_schema()

    @cached_property
    def nothing(self) -> pl.DataFrame:
        """No rows, in this table's columns: what a window this side has no row in gathers from.

        Built from the schema, which is the footer and not a row of data, and
        built once: a frame is a Python ``Series`` a column to construct, which
        at 2,000 columns is 5ms a window for a frame that never changes (issue 26).
        """
        return self.schema.to_frame()

    def without_rows(self) -> Table:
        """This table's columns with none of its rows: the side of a comparison with no file.

        A file deleted in its change is compared against this, so every row of
        it reads as removed and no column does. Nothing about it is a file, so
        it has no source to be read again from.
        """
        return Table(
            frame=self.frame.clear(),
            headers=self.headers,
            types=self.types,
            unreadable=self.unreadable,
        )

    @cached_property
    def longest(self) -> Longest:
        """Each column's longest values, which its [[column width]] opens fitted to (ADR-0029).

        The values of the text the grid draws, in the viewer and the comparison
        alike: each column as ``drawing.unpointed`` prints its dtype, a date
        column cut to its day (ADR-0017), and a number column grouped
        (ADR-0106). A comparison's text holds a workbook's
        date at its midnight; a viewer's date column already prints without one.

        Scanned once per file rather than once per table: a comparison re-run
        under a new profile reads the same file into a new table, and asks the
        parquet it already has (``cache.kept``). A table with no file behind it
        has nowhere to keep the answer, and scans its frame.
        """
        # Here and not at the top: ``drawing`` reads its text rules from this module.
        from captain_grid_engine.drawing import unpointed

        names = self.schema.names()
        as_drawn = self.frame.select(
            unpointed([name], dtype).expr.alias(name) for name, dtype in self.schema.items()
        )
        dates, numbers = self.redrawn
        frame = as_drawn.with_columns(day(col(*(names[at] for at in dates))))

        def measured() -> Longest:
            with decoding(self.source):
                return longest(frame, {names[at] for at in numbers})

        if self.parquet is None:
            return measured()
        return cache.kept(self.parquet, "longest", measured)

    @property
    def redrawn(self) -> Redrawn:
        """Where this table's columns are that the grid draws other than as their text."""
        return Redrawn(dates=self._of({DATE}), numbers=self._of(NUMERIC))

    def _of(self, kinds: Collection[str]) -> tuple[int, ...]:
        """Where this table's columns of a [[column type]] in ``kinds`` are."""
        return tuple(at for at, kind in enumerate(self.types or ()) if kind in kinds)

    @property
    def columns(self) -> tuple[str, ...]:
        """What each column is called, in file order."""
        return self.headers if self.headers is not None else tuple(self.schema.names())

    @property
    def width(self) -> int:
        """How many columns the table has."""
        return self.schema.len()

    @property
    def blocks(self) -> tuple[int, ...]:
        """Which [[block]]s of this table are in memory, in file order.

        Read by tests and by anything that wants to know what this table is
        costing. A caller that only wants the [[summary]] never makes one
        (ADR-0020).
        """
        return tuple(sorted(self._blocks))

    @property
    def collected(self) -> int:
        """How many rows this table has read from the parquet since it was opened.

        The honest measure of what a window costs: a window that re-reads rows
        it already holds moves this number, and one answered from memory does
        not.
        """
        return self._collected[0]

    def hold(self, wanted: pl.Series, *, keep: bool = True) -> HeldSlice:
        """A [[held slice]] holding every row ``wanted`` names, and nothing else read.

        ``wanted`` is one side's row indices for the entries a window shows,
        nulls and all. Each falls in one [[block]]; the blocks this table does
        not already hold are collected in a single pass, and what comes back is
        those blocks end to end with each entry told where in them it sits.
        Unless ``keep``, the blocks read are not kept, and the blocks held do
        not become recent: a read that is not a window's (the [[selection
        figures]]) does not push a window's blocks out.
        What is read is a bounded number of bounded slices of the scan and never
        the file — the scan is sliced before it is collected, so parquet skips
        whole row groups and a window near the end of a long file costs what one
        near the start costs.

        Blocks rather than one run because the [[lens]] a comparison opens on shows
        only the differences (ADR-0012), so a screenful's forty entries are scattered
        across the file rather than consecutive in it. One run reaching from the
        first to the last would read everything between them, and would have to
        be thrown away and read again at the next scroll.

        **What it replaced, measured** (2026-09-15, dev machine; a 904,288 x 54
        pair, both sides already converted so no workbook is in the figure, and
        windows of two hundred entries because that is what ``store.ts`` asks
        for). Collecting the whole file, which is what a window used to do: the
        first window took **50 ms and left about 0.7 GB resident that was never
        given back**, having read 1,808,534 rows to show two hundred. Reading
        blocks: **27 ms, 1,024 rows read, and no resident memory the process can
        measure**. Scrolling on then costs 7.0 ms and scrolling back 4.6 ms, and
        six windows read 1,536 rows a side.

        Position does not enter into it: a window that is the first its tables
        have answered costs 44 ms a thousand rows in and 45 ms at the far end of
        the 904,288, because the scan is sliced before it is collected and
        parquet skips the row groups between.

        On a 900,000 x 20 pair with a difference every twenty thousand rows —
        the scatter the default lens makes — six windows read 24,064 rows and,
        asked again, **re-read nothing**. The first attempt at this held one
        contiguous run instead of blocks; on a 400,000 x 20 pair with a
        difference every thousand rows it cost 7.8 ms a scroll and read the file
        again on *every* one, because a screenful's rows are not next to each
        other and the run had to be thrown away each time.

        Wall clock was never the whole of it — 50 ms is a twentieth of a second
        against the two minutes and forty-three seconds issue 18 started from —
        but it was half of ADR-0010's 100 ms line spent before a cell was
        painted, and a sixth of its four gigabytes held for the life of the
        comparison, to show two hundred rows.

        **The single pass decoded the whole file until 2026-10-20.** polars
        cached the scan that all the blocks' plans share and sliced the cache,
        so a window that needed two blocks or more read every row; scrolling
        ``biga.parquet`` through ``View.window`` took the engine to 4.0 GB. The
        pass now runs with common-subplan elimination off, and the same windows
        leave 500 MB. ``_collect`` has the numbers and the cause.
        """
        blocks = (wanted // HELD_ROWS).rename(_BLOCK)
        needed = blocks.drop_nulls().unique().sort()
        if needed.is_empty():
            # Every entry on this side is a null: a screenful of rows only the
            # other file has. There is nothing to gather, and asking the parquet
            # for nothing must not be the thing that reads it — so the empty
            # frame is built from the schema, which is the parquet's footer and
            # not a row of its data. (``LazyFrame.clear`` would read: it is
            # ``limit(0)`` against the scan, cheap but still a read.)
            return HeldSlice(frame=self.nothing, positions=blocks)
        # ``needed`` is bounded by the entries in one window, so this loop and
        # the concat under it are bounded by the screenful and not by the file.
        held = self._collect(needed, keep=keep)
        ordinals = pl.Series(_BLOCK, range(needed.len()), dtype=blocks.dtype)
        positions = blocks.replace_strict(needed, ordinals, default=None) * HELD_ROWS + (
            wanted % HELD_ROWS
        )
        # ``rechunk=False`` makes this a chaining of chunks rather than a copy;
        # every block but the file's last is a full ``HELD_ROWS`` and the last
        # sorts last, so a row's place is its block's ordinal and its offset in it.
        return HeldSlice(frame=pl.concat(held, rechunk=False), positions=positions)

    def _collect(self, needed: pl.Series, *, keep: bool) -> list[pl.DataFrame]:
        """The blocks ``needed`` names, in its order: read where this table does not hold them.

        One ``collect_all`` rather than a ``collect`` apiece: polars runs the
        plans together and reads the blocks in parallel, which is where the win
        is. It is still one scan of the parquet per block — the saving is that
        they do not queue behind each other.

        **Common-subplan elimination is off for it** (``_APART``). With it on,
        polars sees one scan shared by every block's plan, caches that scan
        whole and slices the cache: two blocks or more decoded the whole file
        to keep a thousand rows. One block has no shared plan and never did.
        Measured on 2026-10-20 (dev machine, polars 1.44.2): 100 windows across
        ``biga.parquet`` (904,288 x 54), each needing two blocks. With the
        blocks not kept, the three reads cost:

        * ``collect_all`` as it was: **907 MB and 16.9 ms a window**
        * with the elimination off: **126 MB and 2.8 ms**
        * one ``collect`` per block: 123 MB and 5.0 ms

        Through ``View.window``, with the blocks kept, the engine held 4.0 GB
        after those windows (5.3 GB at its peak, 28 ms a window). It holds
        500 MB now, at 3.2 ms. Most of the 500 MB is not the blocks' own data:
        ``estimated_size`` gives 15 MB for them. It is memory the reads freed
        and that jemalloc kept (ADR-0087). With the engine's allocator setting
        (``GIVES_BACK`` in the package), 1,000 windows that fill all the blocks
        keep 190 MB, and a copy of each block, so that it keeps nothing it came
        from, saves nothing: 191 MB against 190 MB (2026-10-23).

        Reading apart costs time when a window needs very many blocks. A comparison
        window under the differences lens can need two hundred. One whole-file
        decode read them in 28 ms; two hundred separate reads take 90 ms. At
        fifty blocks the two cost the same, 23 ms, and at ten the reads take
        5 ms. The whole-file decode cost gigabytes at every count, so the elimination
        stays off.

        Using a block is what makes it recent, which is what the eviction below
        goes by; a window's own blocks are never the ones dropped, because
        dropping a block this window needs would be reading it twice in one
        breath. Unless ``keep``, the blocks read are given back and not kept,
        and no block becomes recent (``hold``).
        """
        missing = [int(block) for block in needed if int(block) not in self._blocks]
        read: dict[int, pl.DataFrame] = {}
        if missing:
            frames = pl.collect_all(
                [self.frame.slice(block * HELD_ROWS, HELD_ROWS) for block in missing],
                optimizations=_APART,
            )
            read = dict(zip(missing, frames, strict=True))
            self._collected[0] += sum(frame.height for frame in frames)
        if not keep:
            return [
                read[int(block)] if int(block) in read else self._blocks[int(block)]
                for block in needed
            ]
        self._blocks.update(read)
        for block in needed:
            self._blocks[int(block)] = self._blocks.pop(int(block))
        while len(self._blocks) > max(HELD_BLOCKS, needed.len()):
            del self._blocks[next(iter(self._blocks))]
        return [self._blocks[int(block)] for block in needed]

    @cached_property
    def height(self) -> int:
        """How many rows the table has.

        A parquet counts its own rows in its footer and polars answers ``len``
        from there, so this is metadata for a table read from a file too.
        """
        return int(self.frame.select(pl.len()).collect().item())


def _own(row: tuple[object, ...]) -> tuple[str, ...]:
    """A file's header row as the file wrote it, with a cell it left out read as blank.

    A blank header is a name like any other (ADR-0030) — it pairs with the other
    file's blank header and it is drawn blank — so the absence of header text is
    the empty name rather than no name at all.
    """
    return tuple("" if cell is None else str(cell) for cell in row)


DELIMITERS = (",", ";", "\t", "|")
"""The delimiters detection chooses between, most usual first, which is also the tie-break."""

_SAMPLE = 64 * 1024
"""How many bytes of a csv detection reads: the start of the file, never the whole of it."""

_SAMPLE_ROWS = 20
"""How many of the sample's rows the delimiter has to split the same way."""

_RUN = re.compile(r'[^\w\s"]{2,}')
"""Two marks or more together, ``::`` or ``~~``: a delimiter of more than one character."""

_GAP = re.compile(r"\S {2,}\S")
"""Two words two spaces or more apart: where a fixed-width file's header names meet."""


@dataclass(frozen=True)
class Conversion:
    """What converting a file learned about it: its header row, ``Described``, its column types."""

    headers: tuple[str, ...]
    described: Described
    types: tuple[str, ...]
    unreadable: Mapping[int, str] = field(default_factory=dict)
    """``Table.unreadable``: only a parquet has columns without a text form."""

    def learned(self) -> dict[str, object]:
        """As the cache writes it beside the parquet, for an engine that did not convert it."""
        return {
            "headers": list(self.headers),
            "described": asdict(self.described),
            "types": list(self.types),
            "unreadable": [[at, reason] for at, reason in self.unreadable.items()],
        }

    @classmethod
    def read(cls, learned: Any) -> Conversion:
        """What ``learned`` wrote, as it was: JSON has lists where these have tuples."""
        described = learned["described"]
        return cls(
            tuple(learned["headers"]),
            replace(Described(**described), sheets=tuple(described["sheets"])),
            tuple(learned["types"]),
            # Absent from what an engine before ADR-0042's marking wrote into a
            # window's cache, which marked nothing because it could mark nothing.
            {at: reason for at, reason in learned.get("unreadable", [])},
        )


def _found_in(destination: Path) -> tuple[str, ...]:
    """The [[column type]]s of the text parquet just written at ``destination`` (ADR-0044)."""
    return found(pl.scan_parquet(destination, glob=False))


def _detected_encoding(sample: bytes, header_row: int) -> str:
    """The encoding the start of a csv is in: UTF-16 by its mark or its NULs, UTF-8 if its
    rows from the [[header row]] on decode, else 1252.

    A UTF-8 sample can still be followed by a byte that is not, which is found
    where it is read rather than here; see ``_convert_csv``. The rows above the
    header row are not read, so they do not vote (ADR-0064). To find them, the
    bytes are read as Latin-1, one character for each byte. Then each quote and
    line end is where UTF-8 and 1252 put it, and each row starts on a character
    boundary in both.
    """
    if sample.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)) or _utf16_order(sample):
        return "utf-16"
    mark = len(codecs.BOM_UTF8) if sample.startswith(codecs.BOM_UTF8) else 0
    rows = sample[mark + _header_at(sample[mark:].decode("latin-1"), header_row) :]
    try:
        # Incremental, so a character the sample cut in half is not a failure.
        codecs.getincrementaldecoder("utf-8")().decode(rows, final=False)
    except UnicodeDecodeError:
        return "windows-1252"
    return "utf-8"


def _utf16_order(sample: bytes) -> str | None:
    """The byte order of a UTF-16 sample with no mark, from where its NUL bytes fall.

    Excel's "Unicode text" export is UTF-16 with no byte order mark. Every ASCII
    character in it — each digit, delimiter and line end — is a byte and a NUL,
    so a sample whose NULs keep to one side of each pair, and which read that
    way has a line end in it, is UTF-16 in that order. A NUL in a UTF-8 file is
    not a vote: it has no line end beside it. An eighth of the pairs is enough,
    which a file of CJK text with ASCII delimiters between still clears; four
    times the other side's leaves room for the CJK characters whose low byte is
    a NUL, such as U+4E00.
    """
    even, odd = sample[0::2].count(0), sample[1::2].count(0)
    enough = max(1, len(sample) // 16)
    for order, nuls, others in (("utf-16-le", odd, even), ("utf-16-be", even, odd)):
        if nuls >= enough and nuls > 4 * others:
            text = codecs.getincrementaldecoder(order)(errors="replace").decode(sample)
            return order if "\n" in text or "\r" in text else None
    return None


def _codec(encoding: str, sample: bytes) -> str:
    """The Python codec that reads ``encoding``: ``utf-16`` with no mark in the byte order its
    NULs say, little-endian as Excel writes it where they say nothing."""
    # Python's own name for it, so a ``UTF16`` typed through "Other…" is found as one.
    if codecs.lookup(encoding).name != "utf-16" or sample.startswith(
        (codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)
    ):
        return encoding
    return _utf16_order(sample) or "utf-16-le"


def _sampled(text: str, full: bool) -> list[str]:
    """The lines of ``text`` that detection reads: its first rows, less one the sample cut short.

    ``full`` is whether the sample filled ``_SAMPLE``, so that its last line can be cut short.
    """
    lines = text.splitlines(keepends=True)
    if full and len(lines) > 1:
        lines = lines[:-1]
    return lines[:_SAMPLE_ROWS]


def _width(lines: list[str], delimiter: str) -> int:
    """How many fields ``delimiter`` splits every one of ``lines`` into, a blank one left out:
    ``0`` where it splits them into different numbers, or where there are none."""
    widths = {len(row) for row in csv.reader(lines, delimiter=delimiter) if row}
    return widths.pop() if len(widths) == 1 else 0


def _detected_delimiter(lines: list[str], named: str | None) -> str:
    """The delimiter that splits the sample's rows into the most columns, the same number each time.

    Read with the ``csv`` module rather than counted, so a comma inside a
    quoted field is not a vote for commas. A row the sample cut short is left
    out, and a file no candidate splits consistently is comma-separated — which
    is also what a one-column file is.

    ``named`` is the delimiter the file's extension names, a ``.tsv``'s tab. It
    is taken wherever it splits the rows into more than one column, the same
    number each time, however many commas those columns hold; a file it does
    not split so is detected as any csv is, and falls back to it rather than
    to the comma.
    """
    best, widest = named or DELIMITERS[0], 1
    for delimiter in DELIMITERS:
        if (width := _width(lines, delimiter)) <= 1:
            continue
        if delimiter == named:
            return delimiter
        if width > widest:
            best, widest = delimiter, width
    return best


def _unsplit(lines: list[str], delimiter: str) -> bool:
    """Whether the sample reads as one column under ``delimiter`` though its rows look split.

    Split, that is, by what Captain Grid does not read: a run of marks, such as
    ``::``, that the header holds and every row holds as often; or a header
    whose names stand two spaces or more apart, as a fixed-width file's do. A
    genuine one-column csv has neither, though its values hold a ``-``, a
    ``.`` or a ``:`` — one mark alone is a hyphen, a decimal point or a time
    far more often than a delimiter — and a value that fills its fixed-width
    column leaves the header's gaps as they were.
    """
    held = [line for line in lines if line.strip()]
    if not held or _width(lines, delimiter) != 1:
        return False
    header, *rows = held
    if _GAP.search(header.strip()):
        return True
    return any(
        all(row.count(run) == header.count(run) for row in rows)
        for run in set(_RUN.findall(header))
    )


_SEP_HINT = re.compile(r"\A\ufeff?sep=(.)(?:\r\n|\r|\n|\Z)")
"""Excel's first line naming a csv's delimiter, ``sep=;``: a directive to the reader, not a row."""

_CSV_ROW = re.compile(r'(?:"[^"]*"|[^"\r\n])*(?:\r\n|\r|\n)')
"""One csv row and its line end, a line break inside quotes kept in the row.

A quote opens and closes wherever it stands, not only at the start of a field,
because that is how polars counts the rows it skips (``skip_rows``).
"""


def _rows_above(header_row: HeaderRow) -> int:
    """How many rows of a file are above its [[header row]] and are not read.

    None with no header row: every row is data, from the first (ADR-0084).
    """
    return 0 if header_row == NO_HEADER_ROW else header_row


def _header_at(text: str, header_row: int) -> int:
    """Where the [[header row]] of the csv ``text`` begins, after any ``sep=`` line (ADR-0064).

    Counted in rows and not in lines, as polars skips them. The end of ``text``
    where the header row is past it, or past a quote that ``text`` never closes.
    The loop stops at ``header_row`` or at the end of the sample, so it does not
    grow with the file.
    """
    at = hint.end() if (hint := _SEP_HINT.match(text)) else 0
    for _ in range(header_row):
        row = _CSV_ROW.match(text, at)
        if row is None:
            return len(text)
        at = row.end()
    return at


class _Malformed(ValueError):
    """A csv whose bytes hold no table; the message says what is wrong with the file."""


class PastTheEnd(ValueError):
    """A [[header row]] past the last row of the file, or of its sheet (ADR-0064).

    The setting's fault and not the file's, so it is refused as a chosen
    delimiter is: marked ``refused`` for the bar to name the setting by.
    """

    def __init__(self) -> None:
        # No row number: the engine counts rows by place from 0, but the tab
        # numbers them from the first row's number (ADR-0065). The Read as
        # field shows the number the user set.
        super().__init__("its header row is set past its last row")


class _Misread(ValueError):
    """A parquet holding what polars would read as something else, a list or a date, or
    a date it cannot print, and the message says which column (ADR-0047, ADR-0048); or
    one whose well-formed footer polars' reader does not know (``_schema``)."""


@dataclass(frozen=True)
class _Split:
    """How a csv's text splits into rows and fields, as polars is told it."""

    delimiter: str
    line_end: str
    """``\\n``, which also ends a CRLF line, or ``\\r`` for a file with no ``\\n`` in it."""
    skipped: int
    """Rows before the header row that are not read: ``Detected.skipped``."""
    headed: bool = True
    """Whether the first row read holds the names; not where the file has none (ADR-0084)."""


def _transcoded(source: Path, codec: str, destination: Path) -> Path:
    """``source`` rewritten as UTF-8 beside ``destination``, which is what polars reads.

    A stream copy, so a file of any size costs a buffer and not its length in
    memory. A byte the encoding has no character for becomes U+FFFD rather than
    a failure: the user chose this encoding over the detected one, and a wrong
    choice should look wrong in the grid, where it can be seen and changed.
    """
    target = destination.with_suffix(".utf8.csv")
    with (
        source.open(encoding=codec, errors="replace", newline="") as reading,
        target.open("w", encoding="utf-8", newline="") as writing,
    ):
        shutil.copyfileobj(reading, writing)
    return target


@dataclass(frozen=True)
class Detected:
    """What the start of a csv says about how to read it, whatever the user then chose."""

    encoding: str
    delimiter: str
    text: str
    """The sample, decoded in ``encoding``."""
    rows: str
    """``text`` from the [[header row]] on."""
    skipped: int
    """Rows before the header row that are not read: an Excel ``sep=`` line, and the rows
    above the [[header row]]."""
    unsplit: bool
    """Whether no delimiter detection chooses split the rows, though something else seems to."""


def start(source: Path) -> bytes:
    """The start of a csv: as much of it as detection reads."""
    with source.open("rb") as file:
        return file.read(_SAMPLE)


DELIMITED = (".csv", ".tsv")
"""The extensions read as a csv, whose ``Described.format`` is ``csv``."""

_NAMED_DELIMITERS = {".tsv": "\t"}
"""The delimiter an extension names, which detection takes where it splits the file."""


def detect(sample: bytes, extension: str, header_row: HeaderRow = 0) -> Detected:
    """How the csv ``sample`` starts is read: its encoding, its delimiter and any ``sep=`` line.

    ``extension`` is the file's, lower-cased: a ``.tsv`` names its delimiter.
    Only the rows from the [[header row]] on are read for the encoding and the
    delimiter (ADR-0064): a title above the header splits nothing, and would
    leave no delimiter that splits every row the same way. Where the header
    row is past the sample, there is nothing to read, and detection gives the
    comma and UTF-8. With no header row, every row is read (ADR-0084). The reader's own
    detection, and the one a [[fingerprint]] reports.
    """
    above = _rows_above(header_row)
    encoding = _detected_encoding(sample, above)
    text = sample.decode(_codec(encoding, sample), errors="replace")
    rows = text[_header_at(text, above) :]
    if hint := _SEP_HINT.match(text):
        delimiter, unsplit = hint[1], False
    else:
        lines = _sampled(rows, full=len(text.encode("utf-8")) >= _SAMPLE)
        delimiter = _detected_delimiter(lines, _NAMED_DELIMITERS.get(extension))
        unsplit = _unsplit(lines, delimiter)
    return Detected(
        encoding=encoding,
        delimiter=delimiter,
        text=text,
        rows=rows,
        skipped=(1 if hint else 0) + above,
        unsplit=unsplit,
    )


def _convert_csv(source: Path, destination: Path, given: Source) -> Conversion:
    sample = start(source)
    detected = detect(sample, source.suffix.lower(), given.header_row)
    detected_encoding = detected.encoding
    encoding = given.encoding or detected_encoding
    text = detected.text
    if len(sample) < _SAMPLE and not detected.rows.strip():
        if _rows_above(given.header_row) > 0:
            raise PastTheEnd()
        empty = "it is empty" if not sample else "it holds only whitespace"
        raise _Malformed(f"{empty}, so it has no header row")
    detected_delimiter = detected.delimiter
    split = _Split(
        delimiter=given.delimiter or detected_delimiter,
        # A CR in a sample with no LF is every line's end, not a character in a cell.
        line_end="\r" if "\r" in text and "\n" not in text else "\n",
        skipped=detected.skipped,
        headed=given.header_row != NO_HEADER_ROW,
    )
    try:
        try:
            headers = _sink_csv(
                source,
                destination,
                split,
                _codec(encoding, sample),
                lossy=given.encoding is not None,
            )
        except pl.exceptions.ComputeError as failure:
            # The sample was UTF-8 and a byte further down is not. That is the
            # detection being wrong rather than the file, so it is corrected here
            # rather than reported (ADR-0032): a legacy export is ASCII for thousands
            # of rows before its first accented name.
            if given.encoding or encoding != "utf-8" or "utf-8" not in str(failure).lower():
                raise
            detected_encoding = encoding = "windows-1252"
            headers = _sink_csv(source, destination, split, encoding)
    except pl.exceptions.NoDataError as failure:
        # Past the sample: the rows the header row skips are all the file has.
        if _rows_above(given.header_row) > 0:
            raise PastTheEnd() from failure
        raise _malformed(failure) from failure
    except pl.exceptions.ComputeError as failure:
        if (malformed := _malformed(failure)) is failure:
            raise
        raise malformed from failure
    return Conversion(
        headers,
        Described(
            format="csv",
            header_row=given.header_row,
            delimiter=split.delimiter,
            detected_delimiter=detected_delimiter,
            encoding=encoding,
            detected_encoding=detected_encoding,
            # Detection found nothing, and the user has not said either.
            unsplit=detected.unsplit and given.delimiter is None,
        ),
        _found_in(destination),
    )


_NEVER_CLOSED = re.compile(
    r"could not parse `\".*?` as dtype `str` at column .*? \(column number (\d+)\)", re.S
)
"""Polars' sentence for a field whose opening quote runs to the end of the file."""


def _malformed(failure: pl.exceptions.PolarsError) -> Exception:
    """Polars' failure to read a csv, said as what is wrong with the file where that is known.

    Polars says what it was asked to do and what to ask instead —
    ``truncate_ragged_lines``, ``infer_schema_length`` — which is advice to a
    caller of polars and not to someone holding the file.
    """
    said = str(failure)
    if isinstance(failure, pl.exceptions.NoDataError):
        # Past the sample, where the whitespace check above does not look.
        return _Malformed("it holds only blank lines, so it has no header row")
    if said.startswith("found more fields than defined in 'Schema'"):
        # Truncating the row would read it, and lose a field the file holds.
        return _Malformed("a row has more fields than the header row has columns")
    if never_closed := _NEVER_CLOSED.match(said):
        return _Malformed(
            f"a quote opened in column {never_closed[1]} is never closed, "
            "so every line after it would be read into that one cell"
        )
    return failure


ROW_GROUP = 2_500
"""The rows in each row group of a csv's or a workbook's text parquet, and of every typed
parquet ``read_typed`` casts.

A read of a parquet decodes a whole row group of every column it asks for.
Polars' own size is 262,144 rows, so finding the [[column type]]s and casting
the text parquet to the typed one each held a quarter of a million rows of
every column at once. Measured (2026-10-20, dev machine: Apple M5, 16 GB,
macOS, polars 1.44.2), a viewer's first open of ``make budget``'s csv, 900,000
x 54 text columns, 1.0 GB, each row a process of its own. The peak is the
process's phys_footprint, which is what Activity Monitor shows:

==========================  =====  ==============  ==========
rows a row group            open   peak footprint  cached
==========================  =====  ==============  ==========
262,144 (polars' own)       2.7s   2.2 GB          46 MB
50,000                      3.0s   2.1 GB          47 MB
20,000                      2.7s   1.5 GB          47 MB
10,000                      2.4s   1.05 GB         45 MB
5,000                       2.5s   0.88-0.94 GB    61 MB
**2,500**                   2.6s   0.73-0.75 GB    68 MB
1,000                       3.0s   0.79 GB         81 MB
==========================  =====  ==============  ==========

2,500 is the lowest peak at the same time. What is left is jemalloc keeping
each step's freed memory for up to a second, so the steps add up (ADR-0010).
A scroll of the typed parquet (``budget.scrolled``) is faster in small row
groups: 0.23s against 1.82s, at the same 0.50 GB.

A workbook's text parquet has this size too (ADR-0088). Measured twice each on
``biga.xlsx``: the first open stays at 13.0 to 13.2 s and 300 windows at 0.31
to 0.33 s.

shortcut: the text parquets of the formats that are not a csv or a workbook (a
parquet, an Arrow file, JSON lines) keep polars' own size, because only the csv
and the workbook are measured; give them this size when ``make budget`` opens
one of them.
"""


def _sink_csv(
    source: Path, destination: Path, split: _Split, codec: str, *, lossy: bool = False
) -> tuple[str, ...]:
    """Stream a csv into the parquet at ``destination``, and say what its header row holds,
    or name its columns by place where it has none (ADR-0084).

    ``lossy`` draws a byte UTF-8 has no character for as U+FFFD, as
    ``_transcoded`` does for every other encoding: a UTF-8 the user chose is
    theirs to see wrong in the grid, where a detected one fails on such a byte,
    for ``_convert_csv`` to read the file in Windows-1252 instead.
    """
    readable = source if codec == "utf-8" else _transcoded(source, codec, destination)
    decoding = "utf8-lossy" if lossy else "utf8"
    try:
        pl.scan_csv(
            readable,
            infer_schema=False,
            glob=False,
            separator=split.delimiter,
            eol_char=split.line_end,
            skip_rows=split.skipped,
            has_header=split.headed,
            encoding=decoding,
        ).sink_parquet(destination, row_group_size=ROW_GROUP)
        # A second read of one row, rather than the headers the sink wrote: polars
        # renames a file's second ``price`` to ``price_duplicated_0``, and that is
        # the frame's business and not a header the user's file has. A csv's first
        # line is a line, so reading it again costs nothing the scan did not.
        header = pl.read_csv(
            readable,
            has_header=False,
            n_rows=1,
            infer_schema=False,
            glob=False,
            separator=split.delimiter,
            eol_char=split.line_end,
            skip_rows=split.skipped,
            encoding=decoding,
        )
    finally:
        if readable != source:
            readable.unlink(missing_ok=True)
    if not split.headed:
        return named_by_place(header.width)
    return _own(header.row(0)) if header.height else ()


def convert_excel(source: Path, destination: Path, given: Source) -> Conversion:
    # The sheet names are the workbook's own index, a few hundred bytes of it:
    # asking for them reads no sheet.
    sheets = tuple(fastexcel.read_excel(source).sheet_names)
    missing = given.sheet if given.sheet is not None and given.sheet not in sheets else None
    sheet = sheets[0] if given.sheet is None or missing is not None else given.sheet
    described = Described(
        format="xlsx",
        sheets=sheets,
        sheet=sheet,
        header_row=given.header_row,
        missing_sheet=missing,
    )
    # No ``scan_excel`` exists — a workbook is a zip of xml and there is nothing
    # to stream — so this is the one format that is read whole. It is read whole
    # once, which is the point of converting — so the header row comes out of
    # this read rather than a second one: reading the first row of a 159 MB
    # workbook costs 7.3 seconds, most of what reading all of it costs
    # (2026-09-18, dev machine).
    #
    # ``header_row=None`` is what makes the first row a row: calamine otherwise
    # hands back a second ``price`` as ``price_1`` and an empty header as
    # ``column_3``, either of which would reach the user as a header their
    # workbook does not have.
    #
    # The rows above the [[header row]] are skipped by calamine, which counts
    # them from the sheet's first row, Excel's row 1, and not from its first
    # stored cell (ADR-0064). With no header row it is told to skip 0, so the
    # read starts at row 1 and not at the first stored cell, and the empty rows
    # above that cell stay as data rows: each row's number is its Excel row
    # (ADR-0084). ``None`` is calamine's default: start at the first stored cell.
    unheaded = given.header_row == NO_HEADER_ROW
    skipped = 0 if unheaded else (_rows_above(given.header_row) or None)
    kept = _FROM_ROW_1 if unheaded else _SOME_CELL
    try:
        if exact_numbers():
            frame = _exact_sheet(source, sheet, skipped, kept)
        elif unheaded:
            frame = _sheet(source, sheet, "string", skipped, drop_empty_rows=False).filter(kept)
        else:
            frame = _sheet(source, sheet, "string", skipped)
    except fastexcel.InvalidParametersError as failure:
        # fastexcel's refusal to skip more rows than the sheet has.
        if skipped:
            raise PastTheEnd() from failure
        raise
    if frame.height == 0 and skipped:
        raise PastTheEnd()
    if frame.height == 0:
        # No cell is stored (ticket 20), or every stored cell read as missing and
        # polars dropped every row (ADR-0017), the header row with them. calamine
        # still hands back the columns those missing cells stood in; with no
        # header row there are none (ticket 19). Either way, a table of nothing.
        pl.DataFrame().write_parquet(destination)
        return Conversion((), described, ())
    if unheaded:
        headers = named_by_place(frame.width)
        rows = frame
        rows.columns = list(headers)
    else:
        headers = _own(frame.row(0))
        rows = frame.slice(1)
        rows.columns = _frame_names(headers)
    rows.write_parquet(destination, row_group_size=ROW_GROUP)
    return Conversion(headers, described, _found_in(destination))


EXACT_NUMBERS = "CAPTAIN_GRID_EXACT_WORKBOOK_NUMBERS"
"""Set to ``1`` by the extension where ``captainGrid.exactWorkbookNumbers`` is on."""

WORKBOOKS = (".xlsx", ".xlsm", ".xlsb", ".xls", ".ods")
"""The extensions read through calamine's text, whose ``Described.format`` is ``xlsx``, and so
the ones ``exact_numbers`` changes."""


ARROWS = (".arrow", ".feather", ".ipc")
"""The extensions read as an Arrow IPC file, whose ``Described.format`` is ``parquet``."""

JSON_LINES = (".ndjson", ".jsonl")
"""The extensions read as JSON lines, an object a row, whose ``Described.format`` is
``parquet``."""


TYPED_FILES = (".parquet", *ARROWS, *JSON_LINES)
"""The extensions of a typed file, which stores its own [[column type]]s: a parquet, an Arrow
file and JSON lines (ADR-0044, ADR-0078)."""


HEADED = (*DELIMITED, *WORKBOOKS, *TYPED_FILES)
"""The extensions that have a [[header row]]: a csv, a workbook (ADR-0064) and a typed file
(ADR-0078). A typed file's stored names are its row 0, and a header row below them takes its
names from that row (``_promoted``). An Arrow file and JSON lines take it on the typed copy
the cache keeps of them (``_typed_copy``)."""


def exact_numbers() -> bool:
    """Whether a workbook number is read to every digit its double holds (ADR-0045).

    Off unless the user turned it on: it reads every workbook twice.
    """
    return os.environ.get(EXACT_NUMBERS) == "1"


def _sheet(
    source: Path, sheet: str, dtypes: str, skipped: int | None = None, drop_empty_rows: bool = True
) -> pl.DataFrame:
    """``sheet`` of the workbook at ``source``, every column as ``dtypes``, the header a row.

    ``skipped`` is how many of the sheet's rows, from its row 1, are not read.
    Where it is none, calamine is not told to skip rows, and it starts at the
    sheet's first stored cell, as it always did. Told to skip ``0``, it starts
    at row 1, with an empty row for each row above that cell. A sheet with
    no cells stored reads as no columns and no rows, not as polars' refusal
    (ticket 20).
    """
    return pl.read_excel(
        source,
        engine="calamine",
        sheet_name=sheet,
        read_options={"header_row": None, "dtypes": dtypes, "skip_rows": skipped},
        drop_empty_rows=drop_empty_rows,
        raise_if_empty=False,
    )


def _float_sheet(source: Path, sheet: str, skipped: int | None) -> pl.DataFrame:
    """``sheet`` as ``_sheet`` reads it with ``float``, every row kept, asked of fastexcel.

    Not ``pl.read_excel``: it narrows a float column whose values are all whole
    to int64 with a strict cast, so one cell at or past 2^63 would fail the file
    (ticket 15). fastexcel drops no row and no column, and names its columns
    its own way, so the caller names them.
    """
    loaded = fastexcel.read_excel(source).load_sheet(
        sheet, header_row=None, dtypes="float", skip_rows=skipped
    )
    return loaded.to_polars()


_SOME_CELL = ~pl.all_horizontal(pl.all().is_null())
"""A row with a value in it: what polars keeps of a sheet where it drops empty rows."""

_FROM_ROW_1 = _SOME_CELL | (~_SOME_CELL.cum_max() & _SOME_CELL.any())
"""A row with a value in it, or an empty row above the first value: what a sheet with no
[[header row]] keeps, so each row's number is its Excel row (ADR-0084). An empty row below
the first value is dropped, as under a header row (ADR-0017), and a sheet with no value
keeps no row."""


def _exact_sheet(
    source: Path, sheet: str, skipped: int | None, kept: pl.Expr = _SOME_CELL
) -> pl.DataFrame:
    """``sheet`` as text, with each number calamine rounded put back as the double it is (ADR-0045).

    calamine renders a stored number as text rounded to nine decimal places,
    so ``1e-10`` reads as ``0``, and the digits are gone before polars sees the
    column. So the sheet is read a second time as floats, and each cell whose
    text reads as a number other than that float takes the float's own text,
    the shortest that round-trips to it: ``1e-10``, ``0.3333333333333333``.

    Only a cell that lost digits changes. A number the text already holds
    exactly keeps calamine's spelling, so ``5`` stays ``5`` and its column an
    integer one (ADR-0044). The float read turns a text cell such as ``007`` or
    ``0.1000000001`` into the number it spells, but the text reads as that same
    number, so it is kept as written. A date reads as no float and text that is
    not a number reads as none, so both keep the text too.

    So calamine's long spellings of an exact double stay: ``1e308`` as its 309
    digits, ``123456789.1234568`` as ``123456789.123456806``. They read back as
    the double the cell stores and compare equal to it (ADR-0006); rewriting
    them would need to know the cell held a number and not text, which neither
    read says.

    The float read has no value for a header or a date, so a row of them is
    empty to it, and polars drops an empty row. Neither read drops one here —
    the float read does not go through polars' ``read_excel`` at all — so
    the two line up cell for cell, and the rows the text read would have dropped
    are dropped from the merged frame, which leaves the rows ADR-0017 rules on
    as they were: a merged cell is missing exactly where its text was. ``kept``
    is the rows that stay: ``_FROM_ROW_1`` with no [[header row]].

    Measured on a 200,000 x 10 sheet of numbers, the float read costs about 60%
    more than the text read alone (ADR-0043), which is why it is a setting.
    """
    text = _sheet(source, sheet, "string", skipped, drop_empty_rows=False)
    floats = _float_sheet(source, sheet, skipped)
    if floats.shape != text.shape:
        # Both reads walk the same stored cells, so this is calamine changing
        # under us, and the rounded text is still a reading of the file. Said on
        # stderr, which the extension's log shows, since the user asked for more.
        print(
            f"captain-grid-engine: {source.name} read rounded: its float read is "
            f"{floats.shape} where its text is {text.shape}",
            file=sys.stderr,
        )
        return text.filter(kept)
    # The shapes agree, so the float read's columns are the text read's, in order.
    floats.columns = [f"{name}\0float" for name in text.columns]

    def exact(name: str) -> pl.Expr:
        written, stored = col(name), col(f"{name}\0float")
        rounded = written.cast(pl.Float64, strict=False) != stored
        return pl.when(rounded).then(stored.cast(pl.String)).otherwise(written).alias(name)

    return text.hstack(floats).select(exact(name) for name in text.columns).filter(kept)


def _frame_names(headers: Sequence[str]) -> list[str]:
    """Names for the same columns, in the same order, that a frame will accept.

    A frame may not hold two columns called ``price``, and a file may not call a
    column anything at all, so a header that is blank or already spoken for
    becomes its column's position instead. Nothing above the reader reads these
    — the file's own headers travel beside the frame on ``Table.headers`` and a
    column is addressed by its position — so this only has to be a list of
    distinct names that says what it can about which column is which.
    """
    names: list[str] = []
    taken: set[str] = set()
    for at, header in enumerate(headers):
        name = header if header and header not in taken else f"column_{at + 1}"
        while name in taken:
            name += "_"
        names.append(name)
        taken.add(name)
    return names


def as_text(name: str, dtype: pl.DataType) -> pl.Expr:
    """The column ``name`` as text, by whichever rule its dtype falls under (``text_of``).

    The ``alias`` is for a [[nested column]]: its ``when``/``then`` would
    otherwise hand the column back called ``literal``.
    """
    return text_of(Said.col(name), dtype).expr.alias(name)


def text_of(column: Said, dtype: pl.DataType) -> Said:
    """A column of ``dtype`` as text, a missing value left missing.

    A [[nested column]] is JSON (ADR-0026), a duration ISO 8601, a time as
    polars prints it and binary lowercase hex (ADR-0042), and every other column
    a cast. A time's cast drops its fraction of a second, so two files a fraction
    apart would read the same. Each is one polars
    expression over the whole column, so none is the per-row Python the scaling
    guard forbids. A column with ``no_text_form`` is missing in every row.

    Binary is hex even where its bytes happen to be UTF-8, as the unannotated
    strings of an Impala parquet are: a column read as text only while every
    value decodes would turn every cell to hex over one byte that does not.

    ``Said``, since a [[viewer]] draws a column by the same rule, and its search
    is copied as the code it ran (viewer ticket 19).
    """
    if no_text_form(dtype):
        return Said.fn("lit", None, STRING)
    if dtype.is_nested():
        return as_json(column, dtype)
    if isinstance(dtype, pl.Duration):
        return column.call("dt.to_string", "iso")
    if dtype == pl.Time:
        return column.call("dt.to_string")
    if dtype == pl.Binary:
        return column.call("bin.encode", "hex")
    return column.call("cast", STRING)


NESTED_BYTES = "it holds bytes inside a list or a struct, which have no text form"
"""Why a [[nested column]] holding binary is unreadable.

JSON has no bytes, and ``struct.json_encode`` does not choose a spelling for
them: polars 1.44 panics, ``not yet implemented: Writing BinaryView to JSON``.
"""


def no_text_form(dtype: pl.DataType) -> str | None:
    """Why a column of ``dtype`` cannot be read as text, or nothing where it can (ADR-0042).

    Asked of the dtype, which a parquet's footer states, and never of the
    values: a column is unreadable in every file that stores it the same way,
    whatever those files hold.
    """
    return NESTED_BYTES if dtype.is_nested() and _holds_bytes(dtype) else None


def _holds_bytes(dtype: PolarsDataType) -> bool:
    """Whether ``dtype`` is binary, or holds binary at any depth.

    A class as well as an instance, since that is what polars types a field's
    dtype and a list's inner one as.
    """
    if dtype == pl.Binary:
        return True
    if isinstance(dtype, pl.Struct):
        return any(_holds_bytes(field.dtype) for field in dtype.fields)
    if isinstance(dtype, pl.List | pl.Array):
        return _holds_bytes(dtype.inner)
    return False


def _unreadable_in(schema: pl.Schema) -> dict[int, str]:
    """Why each column of ``schema`` with no text form has none, by position."""
    reasons = {at: no_text_form(dtype) for at, dtype in enumerate(schema.dtypes())}
    return {at: reason for at, reason in reasons.items() if reason is not None}


def as_json(column: Said, dtype: PolarsDataType) -> Said:
    """A [[nested column]] of ``dtype`` as JSON, a missing value left missing (ADR-0026).

    ``Said``, since a [[viewer]]'s search reads the same text and is copied as
    the code it ran (viewer ticket 19).
    """
    # It reads like the wrong namespace and it is not: ``struct.json_encode``
    # renders a list and an array as readily as a struct, to any depth, which is
    # what makes one rule enough for every nested dtype (ADR-0026).
    #
    # What it gets wrong for a reader is the empty cell — it writes the four
    # letters ``null`` into one, and a cell the file does not have is a blank
    # rather than a word spelling one. Every other reader hands a missing value
    # on as missing, and a diff tool that wrote "null" into it would report a
    # difference against the blank a csv gives for the same absence.
    encoded = _lists_rebuilt(column, dtype).call("struct.json_encode")
    missing = Said.fn("lit", None, STRING)
    return Said.fn("when", column.call("is_null")).call("then", missing).call("otherwise", encoded)


def _lists_rebuilt(column: Said, dtype: PolarsDataType) -> Said:
    """``column`` with every list ``struct.json_encode`` would misread built afresh (ticket 28).

    polars 1.44's encoder reads a struct's or an array's own missing values from
    the start of its buffer, and its contents from where the list around it
    begins. The two agree only where the list begins at the start of its
    buffer, which a slice of it does not: every morsel the streaming engine
    converts but the first, and every [[held slice]] a [[viewer]] draws. Each
    struct or array under such a list then takes the missing values of the
    entries before it. ``eval`` over the list's own elements hands back the same
    values in a list built afresh, and an array holding such a list is rebuilt
    the same way to reach it. Measured on 2026-09-27 over 8,000,000 rows of a
    list of three structs of structs beside ten text columns: 0.97s against
    0.95s to convert, at the same peak memory.
    """
    if isinstance(dtype, pl.List | pl.Array) and _misread_in_a_list(dtype.inner):
        namespace = "list" if isinstance(dtype, pl.List) else "arr"
        return column.call(f"{namespace}.eval", _lists_rebuilt(Said.fn("element"), dtype.inner))
    if isinstance(dtype, pl.Struct):
        fields = [
            _lists_rebuilt(Said.fn("field", field.name), field.dtype).call("alias", field.name)
            for field in dtype.fields
            if _holds_a_misread_list(field.dtype)
        ]
        return column.call("struct.with_fields", *fields) if fields else column
    return column


def _misread_in_a_list(dtype: PolarsDataType) -> bool:
    """Whether ``dtype`` is, or holds, a struct or an array: what ``struct.json_encode``
    misreads under a slice of a list."""
    if isinstance(dtype, pl.Struct | pl.Array):
        return True
    return isinstance(dtype, pl.List) and _misread_in_a_list(dtype.inner)


def _holds_a_misread_list(dtype: PolarsDataType) -> bool:
    """Whether ``dtype`` holds, at any depth, a list or array ``_lists_rebuilt`` rebuilds."""
    if isinstance(dtype, pl.List | pl.Array):
        return _misread_in_a_list(dtype.inner)
    if isinstance(dtype, pl.Struct):
        return any(_holds_a_misread_list(field.dtype) for field in dtype.fields)
    return False


def _convert_parquet(source: Path, destination: Path, given: Source) -> Conversion:
    # Already parquet, and still rewritten: turning every column into text is
    # ADR-0017's rule and it belongs at the boundary, where a file polars
    # cannot read is an ``unreadable_file`` and not an exception out of a
    # comparison. A column with no text form is written missing, and marked.
    def texts(rows: pl.LazyFrame) -> pl.LazyFrame:
        # Of a clone, for ``Table.schema``'s reason: the stored dtypes, under the new names.
        return rows.select(
            as_text(name, dtype) for name, dtype in rows.clone().collect_schema().items()
        )

    headers, schema = _sink_promoted(source, destination, given.header_row, texts)
    return Conversion(
        headers,
        Described(format="parquet", header_row=given.header_row),
        tuple(column_type(dtype) for dtype in schema.dtypes()),
        _unreadable_in(schema),
    )


def _sink_promoted(
    source: Path,
    destination: Path,
    header_row: HeaderRow,
    written: Callable[[pl.LazyFrame], pl.LazyFrame] = lambda rows: rows,
) -> tuple[tuple[str, ...], pl.Schema]:
    """Write the parquet at ``source`` to ``destination`` under ``header_row`` (``_promoted``),
    each row as ``written`` makes it, and give back its names and the schema of its rows.

    A parquet ``_refuse_misread`` refuses is refused before a row is written. The
    schema is the parquet's own footer and not a row of its data, so asking what
    each column holds before rendering it costs nothing a whole-frame cast did
    not already pay. The schema given back is that footer's, under none with
    the columns ``_promoted`` turns to text as text. One path for the comparison's text parquet
    (``_convert_parquet``) and the viewer's typed one (``_headed``).
    """
    frame = pl.scan_parquet(source, glob=False)
    schema = _schema(source, frame.clone())
    _refuse_misread(source, frame.clone(), schema)
    headers, rows = _promoted(frame, schema, header_row)
    written(rows).sink_parquet(destination)
    return headers, rows.clone().collect_schema()


def _promoted(
    frame: pl.LazyFrame, schema: pl.Schema, header_row: HeaderRow
) -> tuple[tuple[str, ...], pl.LazyFrame]:
    """A typed frame's names and rows under ``header_row`` (ADR-0078).

    Header row 0 is the stored names, and the frame as it is. Below them, the
    row at data place ``header_row - 1`` gives the names, and the rows from
    ``header_row`` on are the data, at the dtypes the file stores. The names
    are the one row read out of the file here, as a csv's header row is
    (``_sink_csv``); the rows stay a lazy slice. That one row is the single
    exception the spec and the csv reader make to ADR-0015 (no Python reads a
    cell): it is one row, whatever the row count.

    A cell's name is its text as the grid draws it (``drawing.shown``): a
    datetime without the zeros a cast writes, a [[nested column]] as JSON. A
    missing cell, and a cell of bytes at any depth, is a blank name, as a csv's
    empty header cell is (``_own``): hex is no name a user reads. A blank or a
    shared name then takes the csv's path (``_frame_names``).

    Under none, the stored names are data row 1 (``_unheaded``).
    """
    if header_row == NO_HEADER_ROW:
        return _unheaded(frame, schema)
    if header_row == 0:
        # A parquet's own names are already a list a frame accepts, duplicates
        # and all being polars' problem on the way in rather than ours.
        return tuple(schema.names()), frame
    # Here and not at the top: ``drawing`` reads its text rules from this module.
    from captain_grid_engine.drawing import shown

    nameless = pl.lit(None, pl.String)
    cells = (
        (nameless if _holds_bytes(dtype) else shown(name, dtype)).alias(name)
        for name, dtype in schema.items()
    )
    header = frame.slice(header_row - 1, 1).select(cells).collect()
    if header.height == 0:
        raise PastTheEnd()
    headers = _own(header.row(0))
    named = zip(schema.names(), _frame_names(headers), strict=True)
    return headers, frame.slice(header_row).select(pl.col(name).alias(new) for name, new in named)


def _unheaded(frame: pl.LazyFrame, schema: pl.Schema) -> tuple[tuple[str, ...], pl.LazyFrame]:
    """A typed frame read with no [[header row]]: its stored names as data row 1, its
    columns named by their place (ADR-0084).

    A name is text, so each column that is not text becomes text by the text
    the grid draws (``drawing.shown``), the one a header cell takes (ADR-0078).
    The choice is made from the dtypes and never from the names or the rows, so
    the same file always gives the same columns. A text column keeps its type,
    and so does a column with ``no_text_form``: it can hold no name, and its
    row 1 is missing.
    """
    # Here and not at the top: ``drawing`` reads its text rules from this module.
    from captain_grid_engine.drawing import shown

    places = named_by_place(len(schema))
    kept = {name for name, dtype in schema.items() if dtype == pl.String or no_text_form(dtype)}
    rows = frame.select(
        (pl.col(name) if name in kept else shown(name, dtype)).alias(place)
        for (name, dtype), place in zip(schema.items(), places, strict=True)
    )
    names = pl.LazyFrame().select(
        (pl.lit(None, dtype) if no_text_form(dtype) else pl.lit(name, pl.String)).alias(place)
        for (name, dtype), place in zip(schema.items(), places, strict=True)
    )
    return places, pl.concat([names, rows])


_OUT_OF_SPECIFICATION = "parquet: File out of specification: "
"""How polars begins its refusal of a parquet's footer, damaged or only unknown to it.
polars' wording, not a contract: the three vendored specimens refused for a footer it
does not know hold their approved messages to it, so a polars that rewords it fails
there."""


def _schema(path: Path, frame: pl.LazyFrame) -> pl.Schema:
    """The schema of the parquet at ``path``, which ``frame`` scans, from its footer.

    A footer polars refuses is refused by name, and in Captain Grid's words where it
    is well formed Thrift (``footer.well_formed``): the file then most likely
    has a part of the format polars' reader does not know, from a writer newer
    than it or one that set it down its own way (ADR-0049). Only most likely: a
    bit flipped in a footer can leave it well formed, a field moved to another
    id, and a truncated one cannot. A footer that is not well formed keeps
    polars' sentence.
    """
    try:
        return frame.collect_schema()
    except pl.exceptions.ComputeError as failure:
        said = str(failure)
        if not said.startswith(_OUT_OF_SPECIFICATION) or not footer.well_formed(path):
            raise
        raise _Misread(
            "polars' parquet reader does not accept its footer, where a parquet says what "
            f"it holds ({said.removeprefix(_OUT_OF_SPECIFICATION)}). The footer is well "
            "formed, so this is most likely a part of the format newer than that reader, "
            "or one the file's writer set down its own way, rather than damage"
        ) from failure


_NANOSECONDS_END = 2**63 - 1
"""The last nanosecond a timestamp holds, 2262-04-11 23:47:16.854775807: what polars
reads every INT96 timestamp outside 1677 to 2262 as."""

_PRINTED_DAYS = (-96_465_292, 95_026_236)
"""The first and last day polars prints, -262143-01-01 and +262142-12-31, in days from
1970: chrono's, and past either polars panics rather than fail."""

_A_DAY = {"ms": 86_400_000, "us": 86_400_000_000}
"""A day in each unit of a timestamp that can hold one past ``_PRINTED_DAYS``. One at
nanoseconds cannot: its 1677 to 2262 is inside them."""


def _refuse_misread(path: Path, frame: pl.LazyFrame, schema: pl.Schema) -> None:
    """Refuse the parquet at ``path`` by name where polars would read it as something it
    does not hold: a list in a legacy layout (ADR-0048), or a date (ADR-0047)."""
    stored = footer.layout(path)
    if stored.legacy_lists:
        raise _Misread(
            f"its column {stored.legacy_lists[0]} stores a list in one of parquet's legacy "
            "layouts, which polars reads with its values lost"
        )
    _refuse_misread_dates(stored.int96, frame, schema)


def _refuse_misread_dates(int96: frozenset[str], frame: pl.LazyFrame, schema: pl.Schema) -> None:
    """Refuse a parquet by name where a date in it would read as another date, or not
    print at all (ADR-0047).

    An INT96 timestamp outside 1677 to 2262 reads as ``_NANOSECONDS_END``, so a
    column the footer says is INT96 (``int96``, from ``footer.layout``) is refused for
    holding one. A date or a timestamp past ``_PRINTED_DAYS`` has no text polars
    can give it, and is refused for that. Both at any depth of a [[nested
    column]], and both asked of the values in one pass over only the columns
    that could hold one; a parquet with none is not read past its footer.

    Measured on polars 1.44.2 (2026-09-27, dev machine, eight threads): over
    1,000,000 rows of five timestamps and a date, 7 ms, against 160 ms to read
    the same file as text.
    """
    asked: dict[str, pl.Expr] = {}
    for name, dtype in schema.items():
        misread, unprinted = [], []
        for leaf, kind in _leaves(col(name), dtype):
            stored = leaf.to_physical()
            if name in int96 and kind == pl.Datetime("ns"):
                misread.append((stored == _NANOSECONDS_END).any())
            if (per_day := _day_in(kind)) is not None:
                first, last = _PRINTED_DAYS
                inside = stored.is_between(first * per_day, (last + 1) * per_day - 1)
                unprinted.append(inside.not_().any())
        if misread:
            asked[
                f"its column {name} holds an INT96 timestamp before 1677 or after 2262, "
                "which polars reads as 2262-04-11"
            ] = pl.any_horizontal(misread)
        if unprinted:
            asked[
                f"its column {name} holds a date polars cannot print, "
                "before the year -262143 or after 262142"
            ] = pl.any_horizontal(unprinted)
    if not asked:
        return
    found = frame.select(held.alias(reason) for reason, held in asked.items()).collect().row(0)
    for reason, refused in zip(asked, found, strict=True):
        if refused:
            raise _Misread(reason)


def _day_in(dtype: PolarsDataType) -> int | None:
    """A day as ``dtype`` stores it, where it can hold one ``_PRINTED_DAYS`` does not."""
    if dtype == pl.Date:
        return 1
    if isinstance(dtype, pl.Datetime):
        return _A_DAY.get(dtype.time_unit)
    return None


def _leaves(column: pl.Expr, dtype: PolarsDataType) -> Iterator[tuple[pl.Expr, PolarsDataType]]:
    """Every value ``column`` holds that is not a list or a struct, as a column of its own,
    with its dtype: a list's values one to a row, a struct's field by field."""
    if isinstance(dtype, pl.Struct):
        for inner in dtype.fields:
            yield from _leaves(column.struct.field(inner.name), inner.dtype)
    elif isinstance(dtype, pl.List | pl.Array):
        yield from _leaves(column.explode(), dtype.inner)
    else:
        yield column, dtype


_LINE = "line"
"""The column ``scan_lines`` reads a line into."""

_LINE_NUMBER = "line number"
"""The line a row of JSON lines is on, counted from 1 as an editor counts it."""

_ROW = "row"
"""A row of JSON lines, counted from 0 as polars counts the rows it reads."""


def _copy_json_lines(source: Path, destination: Path) -> None:
    """The JSON lines at ``source`` written to the parquet at ``destination``, at the schema
    every one of its rows says.

    Never a sample, for ADR-0017's reason: polars reads 100 rows for a schema
    by default, and a row-201 ``n/a`` in a column of numbers then fails the
    whole read. Asked for every row, polars reads that column as ``String``,
    the ``n/a`` in it. A key a row lacks is missing in that row, and a nested
    value is the struct or the list it is, which the comparison reads as JSON
    (ADR-0026). A date is the text it is written as, since JSON has no dates:
    that is where JSON lines read other than the parquet of the same table.

    The dtypes are polars'; the column order is not (``_first_seen``). A line
    that is not a JSON object fails the read with the line named
    (``_malformed_line``). A column whose rows disagree in a way polars has no
    supertype for, a number in one and ``true`` in another, fails it too, with
    polars' reason and no line: a limitation of polars is one of Captain Grid's
    (ADR-0015).

    Five passes, each streamed: the schema, the copy of the lines that marks
    their keys, the read of that copy, the lines read alone and the rows. Measured on polars 1.44.2
    (2026-09-27, dev machine, eight threads), a 500,000 x 25 file of ADR-0010's
    budget shape (``budget._side``), 368 MB: the typed copy takes 1.1 s at a
    peak of 1.2 GB, of which polars' own schema is 0.7 s; read and compared
    against its edited pair, the whole of it is 6.4 s at 2.3 GB, against the
    budget's 30 s and 4 GB.
    """
    literal = _literal(source)
    try:
        schema = pl.scan_ndjson(literal, infer_schema_length=None).collect_schema()
        pl.scan_ndjson(literal, schema=_first_seen(source, schema)).sink_parquet(destination)
    except pl.exceptions.PolarsError as failure:
        # Not every such line fails the schema: one that is not an object is
        # passed over there, and fails the read.
        raise _malformed_line(source, failure) from failure


def _literal(path: Path) -> str:
    """``path`` as a pattern that matches only itself.

    ``scan_ndjson`` is the one scan that cannot be told ``glob=False``, so each
    of glob's metacharacters goes in brackets, which match it and nothing else.
    """
    return re.sub(r"[*?\[]", lambda metacharacter: f"[{metacharacter[0]}]", str(path))


def _json_rows(source: Path) -> pl.LazyFrame:
    """Each line of ``source`` that polars reads as a row, and the line it is on: a blank line
    is none."""
    return (
        pl.scan_lines(source, name=_LINE, glob=False)
        .with_row_index(_LINE_NUMBER, offset=1)
        .filter(pl.col(_LINE).str.strip_chars() != "")
    )


def _first_seen(source: Path, schema: pl.Schema) -> pl.Schema:
    """``schema`` with its columns in the order their keys first appear in ``source``.

    Polars merges its rows' schemas in an order of its own: rows ``{"b":…,"a":…}``
    and ``{"a":…,"c":{…},"d":[…]}`` read ``a, c, d, b``. So each key's first
    row is found, and the keys that first appear in one row are put in that
    row's order, which polars keeps when it reads one row alone. The rows read
    alone are one per column at most.

    A key set to ``null`` is there all the same, and a ``null`` read cannot say
    so; so the rows are copied beside the cache with each ``null`` after a
    colon written as a ``0``, and that copy is read with every key as text,
    which takes any value. A ``null`` inside a string is changed too, in text
    that is only looked at for which keys it has.
    """
    rows = _json_rows(source).with_row_index(_ROW)
    marked = cache.directory() / f".{os.getpid()}.{os.urandom(4).hex()}.keys.jsonl"
    try:
        rows.select(pl.col(_LINE).str.replace_all(r":\s*null\b", ":0")).sink_csv(
            marked, include_header=False, quote_style="never"
        )
        firsts = (
            pl.scan_ndjson(_literal(marked), schema=dict.fromkeys(schema, pl.String))
            .select(col(name).is_not_null().arg_true().first() for name in schema)
            .collect()
            .row(0, named=True)
        )
    finally:
        marked.unlink(missing_ok=True)
    alone = rows.filter(pl.col(_ROW).is_in(set(firsts.values()) - {None})).collect()
    keys = {
        row: line.get_column(_LINE).str.json_decode(infer_schema_length=None).struct.fields
        for (row,), line in alone.partition_by(_ROW, as_dict=True).items()
    }

    def place(name: str) -> tuple[float, int]:
        row = firsts[name]
        # A key whose own name holds ": null" is not found, and keeps polars' place, last.
        if row is None:
            return (float("inf"), list(schema).index(name))
        return (row, keys[row].index(name))

    return pl.Schema({name: schema[name] for name in sorted(schema, key=place)})


def _malformed_line(source: Path, failure: pl.exceptions.PolarsError) -> Exception:
    """Polars' failure to read JSON lines, said with the line at fault where there is one.

    Polars says what it could not parse and at which character of a line, but
    not which line. The first line that is not JSON, or is JSON but not an
    object, is the one.
    """
    line = pl.col(_LINE)
    # Polars has no test of whether text is JSON; a path to its root finds
    # nothing in text that is not.
    not_json = line.str.json_path_match("$").is_null()
    at_fault = not_json | ~line.str.strip_chars_start().str.starts_with("{")
    rows, at, marked = (
        _json_rows(source)
        .select(
            pl.len(),
            pl.col(_LINE_NUMBER).filter(at_fault).first(),
            line.first().str.starts_with("\ufeff"),
        )
        .collect()
        .row(0)
    )
    # Its first line, without the context stack polars adds for a caller.
    reason = str(failure).splitlines()[0]
    if not rows:
        return _Malformed("it holds no JSON lines, so it has no columns")
    if marked:
        return _Malformed("it starts with a byte order mark, which polars does not read JSON after")
    if at is None:
        return _Malformed(reason)
    return _Malformed(f"line {at} is not a JSON object ({reason})")


_TYPED_SOURCES: dict[str, Callable[[Path, Path], None]] = {
    **dict.fromkeys(
        ARROWS,
        lambda source, destination: pl.scan_ipc(source, glob=False).sink_parquet(destination),
    ),
    **dict.fromkeys(JSON_LINES, _copy_json_lines),
}
"""The extensions read as a typed source, other than a parquet, and what copies one into a
typed parquet.

A typed source has [[column type]]s of its own — an Arrow file stores them, and
JSON lines say them in how each value is written — and is read as a parquet is:
the viewer at those types, the comparison as their text. It is not what the
cache is made of, so it is first copied into a typed parquet in the cache
(``_typed_copy``), and both paths read that.
"""


def _typed_copy(path: Path) -> Path:
    """The typed parquet the cache holds of the typed source at ``path``, written if need be.

    Written by the source's own copy (``_TYPED_SOURCES``): an Arrow file's is a
    straight ``sink_parquet`` of its scan, JSON lines' is ``_copy_json_lines``.
    Its dtypes go through untouched, and a viewer and a comparison of the file read it once
    between them, since the comparison's text parquet is rendered from this one.

    Streamed, so a large file does not have to fit in memory. Measured on
    polars 1.44.2 (2026-09-27, dev machine, eight threads), a 500,000 x 25
    Arrow file of ADR-0010's budget shape (``budget._side``), 226 MB
    uncompressed: the typed copy takes 0.07 s and the text parquet from it
    0.14 s, at a peak of 0.6 GB; lz4 and zstd cost no more. Read and compared
    against its edited pair, the whole of it is 4.5 s at 2.0 GB, against the
    budget's 30 s and 4 GB.
    """
    if not path.is_file():
        raise _missing(path)
    parquet, _ = _converted(path, _TYPED_SOURCES[path.suffix.lower()], _TYPED)
    return parquet


def _convert_typed(source: Path, destination: Path, given: Source) -> Conversion:
    # Its typed copy is a parquet, and its text is that parquet's text.
    return _convert_parquet(_typed_copy(source), destination, given)


Converter = Callable[[Path, Path, Source], Conversion]
"""Writes ``source`` to the parquet at ``destination`` as the [[source]] settings say, and
says what the file calls its columns and what it offered."""


# ``.xls``, ``.xlsm``, ``.xlsb`` and ``.ods`` are read by calamine as ``.xlsx`` is,
# and a legacy, a macro-enabled or an OpenDocument workbook LibreOffice saved reads
# as its ``.xlsx`` does under ADR-0017's rulings (test_libreoffice.py), as does a
# binary one Excel saved (test_vendored.py); an ``.xlsm``'s macros are neither run
# nor read, and an ``.ods`` date is the day it stores, without the midnight an
# ``.xlsx`` date has (ADR-0017). A ``.tsv`` is a csv split by tabs, and says ``csv``
# as its format. An Arrow IPC file and JSON lines are read as the parquet the cache
# copies them into, and say ``parquet``.
_CONVERTERS: dict[str, Converter] = {
    **dict.fromkeys(DELIMITED, _convert_csv),
    **dict.fromkeys(WORKBOOKS, workbook_process.convert),
    ".parquet": _convert_parquet,
    **dict.fromkeys(_TYPED_SOURCES, _convert_typed),
}


def _unreadable(path: Path, reason: str) -> EngineError:
    """A file Captain Grid should have been able to read, named along with why it could not."""
    return EngineError(
        UNREADABLE_FILE,
        f"{path.name} could not be read: {reason}",
        path=str(path),
        reason=reason,
    )


_NOT_DELIMITERS = frozenset('"\r\n')
"""ASCII characters polars takes as a delimiter and splits nothing by: the quote, a line end."""


def _refused_delimiter(path: Path, given: Source) -> EngineError | None:
    """The refusal of a csv's chosen delimiter where it is not one ASCII character, or nothing.

    Polars splits on one byte, and says so in a sentence about its own
    arguments; ``§`` is one character and two bytes. Checked here rather than
    by the protocol, so the command line is held to the rule the bar is, and
    said as the setting's fault and not the file's (``refused``), which is not
    a file to report.
    """
    delimiter = given.delimiter
    if delimiter is None or (
        len(delimiter) == 1 and delimiter.isascii() and delimiter not in _NOT_DELIMITERS
    ):
        return None
    said = f"{delimiter!r} is not one" if delimiter else "none was given"
    return _as_refused(
        _unreadable(
            path, f"a delimiter is one ASCII character other than a quote or a line end, and {said}"
        ),
        "delimiter",
    )


def _refused_encoding(path: Path, given: Source) -> EngineError | None:
    """The refusal of a csv's chosen encoding where Python has no text codec of that name, or
    nothing.

    Every encoding is read by Python's codec into UTF-8, so any name Python
    opens a file in as ``_transcoded`` does is one Captain Grid reads: not
    ``base64``, which is a codec and not a text one, nor ``idna``, which draws
    no byte it cannot read as a replacement. Said as the setting's fault, as a
    delimiter's is (``_refused_delimiter``), rather than in Python's words.
    """
    encoding = given.encoding
    if encoding is None:
        return None
    try:
        io.TextIOWrapper(io.BytesIO(), encoding=encoding, errors="replace").read()
    except LookupError, UnicodeError:
        said = f"{encoding!r} is not one" if encoding.strip() else "none was given"
        return _as_refused(
            _unreadable(path, f"an encoding is a text codec Python knows, and {said}"), "encoding"
        )
    return None


def _refused_header_row(path: Path, given: Source) -> EngineError | None:
    """The refusal of a [[header row]] that is not a row number from 0, or nothing (ADR-0064).

    Said as the setting's fault, as a delimiter's is (``_refused_delimiter``).
    One past the file's end is found only by reading it (``PastTheEnd``), and
    none is never past it (ADR-0084).
    """
    # Every format Captain Grid reads can be read with none (ADR-0084).
    if given.header_row == NO_HEADER_ROW or given.header_row >= 0:
        return None
    return _as_refused(
        _unreadable(
            path, f"a header row is a row number from 0, and {given.header_row} is not one"
        ),
        "header_row",
    )


def _as_refused(error: EngineError, setting: str) -> EngineError:
    """``error``, marked as the fault of the [[source]] setting ``setting`` and not the file's."""
    error.data["refused"] = setting
    return error


def _missing(path: Path) -> EngineError:
    """No file at ``path``: ``unreadable_file``, marked ``missing`` for the extension to
    say so by rather than by the sentence (ADR-0018)."""
    refused = _unreadable(path, f"there is no file at {path}")
    refused.data["missing"] = True
    return refused


_UNSAID = Source()
"""A [[source]] that says nothing: the first sheet, and whatever a csv is detected as."""


def read_table(path: str | Path, given: Source = _UNSAID) -> Table:
    """Read ``path`` into an all-text table, or raise a named ``EngineError``.

    ``given`` is how the user asked for the file to be read — a sheet, a
    [[header row]], a delimiter, an encoding — and whatever it leaves unsaid is
    worked out. What
    was worked out, and what was used, comes back on ``Table.described``.

    The rows are not read: the file is converted to a [[normalised parquet]] if
    no engine in this window has already converted this version of it, and the table
    scans that. What comes back is a plan, and the comparison decides when to run
    it.

    Raises ``unsupported_format`` for an extension Captain Grid does not read, and
    ``unreadable_file`` for anything that goes wrong once it has committed to
    reading — a missing file, a corrupt one, a workbook that is not a workbook.
    """
    path = Path(path)
    convert = _CONVERTERS.get(path.suffix.lower())
    if convert is None:
        raise _unsupported(path, tuple(_CONVERTERS))
    if not path.is_file():
        raise _missing(path)
    if path.suffix.lower() in DELIMITED and (
        refused := _refused_delimiter(path, given) or _refused_encoding(path, given)
    ):
        raise refused
    if refused := _refused_header_row(path, given):
        raise refused
    parquet, learned = _converted(
        path,
        lambda source, destination: convert(source, destination, given).learned(),
        _variant(path, given),
    )
    conversion = Conversion.read(learned)
    return Table(
        frame=pl.scan_parquet(parquet, glob=False),
        source=path,
        parquet=parquet,
        headers=conversion.headers,
        # Said here and not in what the cache learned, which an engine before
        # ADR-0078 wrote without it.
        described=replace(conversion.described, headed=path.suffix.lower() in HEADED),
        types=conversion.types,
        unreadable=conversion.unreadable,
    )


def _unsupported(path: Path, supported: Sequence[str]) -> EngineError:
    """An extension Captain Grid does not read, named along with the ones it does."""
    return EngineError(
        UNSUPPORTED_FORMAT,
        f"{path.name} is not a format Captain Grid reads. It reads {', '.join(sorted(supported))}.",
        path=str(path),
        extension=path.suffix,
        supported=sorted(supported),
    )


def _converted(
    path: Path, convert: Callable[[Path, Path], object], variant: str
) -> tuple[Path, Any]:
    """``cache.normalised``, with what goes wrong named as the [[engine error]] it is."""
    try:
        return cache.normalised(path, convert, variant)
    except cache.Unavailable as failure:
        # The file is fine and the machine is not: a full disk or a temp
        # directory Captain Grid cannot write is nobody's spreadsheet's fault, and
        # calling it an unreadable file would send the user to look at the wrong
        # thing. ADR-0018 has a code for exactly this.
        raise EngineError(
            INTERNAL,
            f"Captain Grid could not prepare a workspace to read {path.name}: {failure}",
            path=str(path),
            reason=str(failure),
        ) from failure
    except EngineError:
        # Named already, by a conversion inside this one: a typed source's text
        # is made from its typed copy (``_convert_typed``).
        raise
    except PastTheEnd as failure:
        raise _as_refused(_unreadable(path, str(failure)), "header_row") from failure
    except Exception as failure:
        raise _refused_as_encrypted(path) or _unreadable(path, str(failure)) from failure


def _refused_as_encrypted(path: Path) -> EngineError | None:
    """The refusal of ``path``, which failed to read, where the reason is that it is encrypted.

    Asked only after the read failed (``encryption.of``), and said in Captain Grid's
    words: calamine's are about a zip it cannot open, and the file is not
    Captain Grid's to fix, so the error's ``encryption`` is what tells the extension
    not to offer it as a report (ADR-0018).
    """
    kind = encryption.of(path)
    if kind is None:
        return None
    refused = _unreadable(path, encryption.ADVICE[kind])
    refused.data["encryption"] = kind
    return refused


def _variant(path: Path, given: Source) -> str:
    """How ``path`` is read, as part of a parquet's name: a file read two ways is two parquets.

    The [[source]] settings, and for a workbook whether its numbers are read
    exactly: the window's engines share one cache, and one started before the
    setting changed reads the other way.
    """
    said = "\0".join(value or "" for value in (given.sheet, given.delimiter, given.encoding))
    if given.header_row != 0 and path.suffix.lower() in HEADED:
        # Only where it is not the first row, so a file read before ADR-0064 is
        # still found under the name it was converted to. Not ``header``, the
        # word of the days the header row counted from 1, so a parquet written
        # then is not read under the other count.
        said = f"{said}\0header-at {given.header_row}"
    return f"{said}\0exact" if path.suffix.lower() in WORKBOOKS and exact_numbers() else said


# The typed read: what a [[viewer]] looks at (ADR-0044).
#
# The same text read as the comparison's, and the same parquet: a csv or a
# workbook viewed and then compared is read once. The viewer holds its columns
# at the types that conversion found, in a parquet of its own cast from the
# text one and kept beside it, so that what [[copy as python]] prints is one
# ``scan_parquet`` rather than a cast per column.

_TYPED = "typed"
"""What sets a typed parquet's name apart from the all-text one of the same file."""


def read_typed(path: str | Path, given: Source = _UNSAID) -> Table:
    """Read ``path`` into a table held at its [[column type]]s (ADR-0044).

    A parquet is scanned in place at the dtypes it stores, and nothing is
    written: it is already the thing every other format is converted into. An
    Arrow file is copied at the dtypes it stores, and JSON lines at the ones
    every row says, into a typed parquet the cache keeps, and scanned from there
    (``_typed_copy``). A csv or a workbook is
    read as the comparison reads it, into the [[normalised parquet]] where its
    types are found, and that is cast once into a typed parquet kept by the
    cache beside it and scanned from there.

    Fails as ``read_table`` does: ``unsupported_format`` for an extension
    Captain Grid does not read, ``unreadable_file`` for a file it could not read, and
    ``internal`` for a machine with nowhere to convert it. A parquet scanned in
    place has read only its footer here, so a page it cannot decode fails the
    read that first decodes it, as ``unreadable_file`` still (``decoding``).
    """
    path = Path(path)
    if given.header_row != 0 and path.suffix.lower() in TYPED_FILES:
        return _headed(path, given)
    if path.suffix.lower() == ".parquet":
        return _stored(path)
    if path.suffix.lower() in _TYPED_SOURCES:
        return _stored(path, _typed_copy(path))
    text = read_table(path, given)
    types = text.types or ()
    held = [held_as(name, kind) for name, kind in zip(text.schema.names(), types, strict=True)]

    def cast(source: Path, destination: Path) -> None:
        # ``source`` is not read again: the text parquet is what is cast.
        text.frame.select(held).sink_parquet(destination, row_group_size=ROW_GROUP)

    parquet, _ = _converted(path, cast, f"{_TYPED}\0{_variant(path, given)}")
    return Table(
        frame=pl.scan_parquet(parquet, glob=False),
        source=path,
        parquet=parquet,
        headers=text.headers,
        described=text.described,
        types=types,
    )


def _headed(path: Path, given: Source) -> Table:
    """The typed file at ``path`` at the dtypes it stores, read from a [[header row]] below
    its stored names (ADR-0078).

    It cannot be scanned in place, since its names and its first rows are not
    the file's: its rows under the header row are written to a typed parquet
    the cache keeps (``_promoted``), and scanned from there. An Arrow file's or
    JSON lines' rows are taken from their typed copy (``_typed_copy``).
    """
    if (refused := _refused_header_row(path, given)) is not None:
        raise refused
    if not path.is_file():
        raise _missing(path)

    def promote(source: Path, destination: Path) -> list[str]:
        if source.suffix.lower() != ".parquet":
            source = _typed_copy(source)
        headers, _ = _sink_promoted(source, destination, given.header_row)
        return list(headers)

    parquet, headers = _converted(path, promote, f"{_TYPED}\0{_variant(path, given)}")
    stored = _stored(path, parquet)
    return replace(
        stored,
        headers=tuple(headers),
        described=replace(stored.described, header_row=given.header_row),
    )


def _stored(path: Path, parquet: Path | None = None) -> Table:
    """A parquet at the dtypes it stores: ``path`` scanned where it is, or the typed copy
    ``parquet`` the cache holds of it."""
    if not path.is_file():
        raise _missing(path)
    frame = pl.scan_parquet(parquet or path, glob=False)
    try:
        # The footer, which is where a file that is not a parquet says so; a
        # typed copy the cache wrote is one, and cannot.
        # Of a clone, for ``Table.schema``'s reason.
        schema = _schema(parquet or path, frame.clone())
        _refuse_misread(parquet or path, frame.clone(), schema)
    except Exception as failure:
        raise _unreadable(path, str(failure)) from failure
    return Table(
        frame=frame,
        source=path,
        parquet=parquet,
        headers=tuple(schema.names()),
        # Every path read here is a typed file, and each has a header row (``TYPED_FILES``).
        described=Described(format="parquet", headed=True),
        types=tuple(column_type(dtype) for dtype in schema.dtypes()),
        unreadable=_unreadable_in(schema),
    )


_PARQUET_SAYS = "parquet: "
"""How polars begins a failure of its parquet reader, as against one of an expression
over what it read: a page header stating the wrong size, or an encoding it does not
decode. polars' wording, not a contract: the two vendored specimens that fail this way
hold their approved messages to it, so a polars that rewords it fails there."""


@contextmanager
def decoding(source: Path | None) -> Iterator[None]:
    """A read of the pages of the parquet ``source`` was read from, failing as
    ``unreadable_file`` where a page cannot be decoded.

    A parquet scanned in place (``_stored``) has only its footer read before a
    viewer opens on it, so its pages are first decoded by whichever of the
    viewer's reads comes first. Reading the whole file up front to fail there is
    what scanning it in place avoids (ADR-0044), so each read fails by name
    instead, with the message the comparison's conversion fails the same file
    with. Only the parquet reader's own failure is named: any other is not the
    file's, and still reaches the protocol as ``internal``.
    """
    try:
        yield
    except pl.exceptions.ComputeError as failure:
        if source is None or not str(failure).startswith(_PARQUET_SAYS):
            raise
        raise _unreadable(source, str(failure)) from failure
