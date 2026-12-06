"""One file driven through both of the engine's read paths, and what must be true of it.

The seam every file-robustness test asserts through: a committed [[specimen]], a
file a test builds, a table ``hypothesis`` generates. ``examine`` hands a path to
the engine the way the extension does, and never to the reader's private
conversions:

- the **comparison path**: the file read as text on both sides, a key proposed
  as for a pair nobody has configured, compared with itself, its [[summary]]
  counted and its first [[window]] taken;
- the **viewer path**: the file read at its [[column type]]s and opened in a
  [[viewer]], its columns listed, its first window taken, every column sorted
  both ways and its [[column stats]] computed.

Each path ends in what it read or in the named [[engine error]] it raised, and
either is an outcome, not a test failure. Any other exception escapes
``examine`` and fails the test that called it, because a traceback is the one
thing no file may produce.

The invariants are functions over what ``examine`` returns, each an assertion
that says what went wrong in a sentence a failing test can print as it stands.
``assert_invariants`` runs all of them; ``assert_same_reading`` is the one that
takes two files, for the same table written in two formats.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

import polars as pl

from captain_grid_engine.column_stats import ColumnStats
from captain_grid_engine.compare import compare
from captain_grid_engine.errors import EngineError
from captain_grid_engine.profile import Profile
from captain_grid_engine.proposal import propose_key
from captain_grid_engine.reader import Source, Table, read_table, read_typed
from captain_grid_engine.result import (
    ADDED,
    ASCENDING,
    CHANGED,
    DESCENDING,
    REMOVED,
    STATUS,
    Sorted,
    Summary,
    Window,
)
from captain_grid_engine.viewer import View, ViewColumn, ViewWindow

SCREENFUL = 40
"""The rows a window asks for: about what the tab asks for when it opens."""


@dataclass(frozen=True)
class Compared:
    """What the comparison path made of a file compared with itself."""

    table: Table
    """The left side as read: every column text."""
    text: pl.DataFrame
    """Its rows, collected: what the approved reading and the other invariants look at."""
    summary: Summary
    window: Window


@dataclass(frozen=True)
class Viewed:
    """What the viewer path made of a file opened in a viewer."""

    view: View
    typed: pl.DataFrame
    """Its rows at their column types, collected."""
    columns: tuple[ViewColumn, ...]
    window: ViewWindow
    sorted: Mapping[str, tuple[ViewWindow, ViewWindow]]
    """Each column's first window sorted ascending and descending, by column key."""
    stats: Mapping[str, ColumnStats]
    """Each column's stats, by column key."""


@dataclass(frozen=True)
class Examined:
    """One file's outcome on each path: what it read, or the engine error it failed by."""

    path: Path
    compared: Compared | EngineError
    viewed: Viewed | EngineError


_UNSAID = Source()
"""A [[source]] that says nothing: every setting detected."""


def examine(path: Path, given: Source = _UNSAID) -> Examined:
    """``path`` driven through both read paths the way the extension drives it, read as
    ``given`` says where the user has said: a delimiter, an encoding."""
    return Examined(
        path=path,
        compared=_named(_compared, path, given),
        viewed=_named(_viewed, path, given),
    )


def _named[T](run: Callable[[Path, Source], T], path: Path, given: Source) -> T | EngineError:
    """The outcome of ``run``ning one read path, a named engine error included; anything else
    is raised."""
    try:
        return run(path, given)
    except EngineError as failure:
        return failure


def _compared(path: Path, given: Source) -> Compared:
    # Two reads, as the protocol's ``open`` makes: the second is the cache's.
    left, right = read_table(path, given), read_table(path, given)
    comparison = compare(left, right, propose_key(left, right, Profile()))
    return Compared(
        table=left,
        text=left.frame.collect(),
        summary=comparison.summary,
        window=comparison.window(0, SCREENFUL),
    )


def _viewed(path: Path, given: Source) -> Viewed:
    view = View(read_typed(path, given))
    columns = view.columns
    return Viewed(
        view=view,
        typed=view.table.frame.collect(),
        columns=columns,
        window=view.window(0, SCREENFUL),
        sorted={
            column.key: (
                view.window(0, SCREENFUL, (Sorted(column.key, ASCENDING),)),
                view.window(0, SCREENFUL, (Sorted(column.key, DESCENDING),)),
            )
            for column in columns
        },
        stats={column.key: view.stats(column.key) for column in columns},
    )


# The invariants.


def assert_invariants(examined: Examined, written: pl.DataFrame | None = None) -> None:
    """Every invariant that holds of one file, asserted in turn."""
    assert_reads_or_fails_by_name(examined)
    assert_matches_itself(examined)
    assert_paths_agree(examined)
    assert_nothing_written_is_missing(examined, written)
    assert_every_column_sorts_and_counts(examined)


def assert_reads_or_fails_by_name(examined: Examined) -> None:
    """Each path read the file, or failed by a named engine error.

    True by construction of anything ``examine`` returns, since every other
    exception escapes it; stated so that the list of invariants is complete, and
    so that an outcome built some other way is held to it too.
    """
    for name, outcome in (("comparison", examined.compared), ("viewer", examined.viewed)):
        assert isinstance(outcome, Compared | Viewed | EngineError), (
            f"{examined.path.name}: the {name} path ended in {outcome!r}"
        )


def assert_matches_itself(examined: Examined) -> None:
    """Compared with itself, the file has no differences: not a row, not a column."""
    compared = examined.compared
    if isinstance(compared, EngineError):
        return
    summary = compared.summary
    found = {
        "changed rows": summary.changed,
        "added rows": summary.added,
        "removed rows": summary.removed,
        "added columns": summary.added_columns,
        "removed columns": summary.removed_columns,
        "columns with differences": len(summary.column_differences),
    }
    assert not any(found.values()), f"{examined.path.name} differs from itself: " + ", ".join(
        f"{count} {what}" for what, count in found.items() if count
    )
    differing = compared.window.frame.filter(pl.col(STATUS).is_in([CHANGED, ADDED, REMOVED]))
    assert differing.is_empty(), (
        f"{examined.path.name}: its comparison with itself shows differing rows\n{differing}"
    )


def assert_paths_agree(examined: Examined) -> None:
    """The two paths read the same rows, under the same column names, missing in the same cells.

    And both read the file or neither does.
    """
    compared, viewed = examined.compared, examined.viewed
    name = examined.path.name
    if isinstance(compared, EngineError) or isinstance(viewed, EngineError):
        if isinstance(compared, EngineError) and isinstance(viewed, EngineError):
            return
        refused = compared if isinstance(compared, EngineError) else viewed
        assert isinstance(refused, EngineError)
        raise AssertionError(
            f"{name}: one path read it and the other failed: {refused.code}: {refused.message}"
        )
    text_columns = compared.table.columns
    viewer_columns = tuple(column.name for column in viewed.columns)
    assert text_columns == viewer_columns, (
        f"{name}: the comparison reads columns {text_columns}, the viewer {viewer_columns}"
    )
    marked = dict(compared.table.unreadable)
    viewer_marked = {
        at: column.unreadable for at, column in enumerate(viewed.columns) if column.unreadable
    }
    assert marked == viewer_marked, (
        f"{name}: the comparison marks {marked} unreadable, the viewer {viewer_marked}"
    )
    assert compared.text.height == viewed.view.rows == viewed.typed.height, (
        f"{name}: the comparison reads {compared.text.height} rows, the viewer {viewed.view.rows}"
    )
    # A column neither path could read (ADR-0042) is missing throughout on the
    # comparison's, and held as stored on the viewer's: marked the same, above.
    text_missing = readable(missing(compared.text), marked)
    typed_missing = readable(missing(viewed.typed), marked)
    differing = combined(text_missing, typed_missing, lambda text, typed: text != typed)
    only_text = combined(text_missing, typed_missing, lambda text, typed: text & ~typed)
    assert not cells(differing), (
        f"{name}: the paths disagree about which cells are missing at (row, column) "
        f"{cells(differing)}; of those, the comparison has missing {cells(only_text)}"
    )


def assert_nothing_written_is_missing(
    examined: Examined, written: pl.DataFrame | None = None
) -> None:
    """No cell the producer wrote comes back missing, on either path.

    ``written`` is the table the file was written from, where the test knows it:
    a missing cell in it is one the producer left empty. A committed specimen
    has no such table, and there what either path read is the best witness of
    what the file holds — so a cell one path read and the other lost is the
    failure, which ``assert_paths_agree`` already says; and each path's missing
    cells are in the approved reading, for a person to have looked at.
    """
    if written is None:
        return
    name = examined.path.name
    for path_name, outcome in (("comparison", examined.compared), ("viewer", examined.viewed)):
        if isinstance(outcome, EngineError):
            continue
        read = outcome.text if isinstance(outcome, Compared) else outcome.typed
        assert read.shape == written.shape, (
            f"{name}: the {path_name} path read {read.shape} (rows, columns) "
            f"from a table of {written.shape}"
        )
        # A column the comparison marked unreadable (ADR-0042) is not lost: it says so.
        marked = outcome.table.unreadable if isinstance(outcome, Compared) else {}
        lost = combined(
            readable(missing(read), marked),
            readable(missing(written), marked),
            lambda got, gave: got & ~gave,
        )
        assert not cells(lost), f"{name}: the {path_name} path lost written cells at {cells(lost)}"


def assert_every_column_sorts_and_counts(examined: Examined) -> None:
    """Every viewer column sorted both ways and gave its stats, over every row."""
    viewed = examined.viewed
    if isinstance(viewed, EngineError):
        return
    name = examined.path.name
    keys = [column.key for column in viewed.columns]
    assert list(viewed.sorted) == keys and list(viewed.stats) == keys, (
        f"{name}: not every column was sorted and counted"
    )
    for key, windows in viewed.sorted.items():
        for window in windows:
            assert window.frame.height == viewed.window.frame.height, (
                f"{name}: column {key} sorted gives {window.frame.height} rows of a screenful "
                f"of {viewed.window.frame.height}"
            )
    for key, stats in viewed.stats.items():
        assert stats.rows == viewed.view.rows, (
            f"{name}: column {key}'s stats counted {stats.rows} of {viewed.view.rows} rows"
        )


def missing(frame: pl.DataFrame) -> pl.DataFrame:
    """Which of ``frame``'s cells are missing, positionally, one boolean column per column."""
    return frame.select(pl.all().is_null()).rename(
        {name: str(at) for at, name in enumerate(frame.columns)}
    )


def readable(mask: pl.DataFrame, unreadable: Mapping[int, str]) -> pl.DataFrame:
    """A ``missing`` mask without the columns at the positions ``unreadable`` marks."""
    return mask.drop(str(at) for at in unreadable)


def combined(
    left: pl.DataFrame, right: pl.DataFrame, how: Callable[[pl.Expr, pl.Expr], pl.Expr]
) -> pl.DataFrame:
    """Two masks of one shape made one, cell by cell, as ``how`` says: one expression per column."""
    theirs = right.rename({name: f"right {name}" for name in right.columns})
    return left.hstack(theirs).select(
        how(pl.col(name), pl.col(f"right {name}")).alias(name) for name in left.columns
    )


def cells(mask: pl.DataFrame, most: int = 10) -> list[tuple[int, int]]:
    """The first ``most`` (row, column) positions ``mask`` holds true, for a failure to name."""
    found = (
        mask.with_row_index("row")
        .unpivot(index="row", variable_name="column")
        # A mask of no columns unpivots to a ``value`` of dtype ``Null``.
        .filter(pl.col("value").cast(pl.Boolean))
        .select("row", pl.col("column").cast(pl.Int64))
        .sort("row", "column")
        .head(most)
    )
    return found.rows()


# Where the formats agree.


@dataclass(frozen=True)
class Divergence:
    """One way two formats hand on the same value as different text, and what settles it.

    None of these is the reader's to reconcile — reconciling any of them would be
    the reader deciding what a value *means*, the column-level inference ADR-0017
    exists to refuse — and ``test_readers.test_where_the_formats_do_not_converge``
    pins each value as the reader's behaviour, and
    ``test_a_row_with_nothing_stored_is_one_a_csv_keeps_and_a_divergence_leaves_out``
    the row. Here each value's is a normalisation both texts go through before
    two formats' readings are compared, so that the agreement the suite asserts
    is exactly "the same apart from these". A row's leaves rows out, and only
    where the files being compared are said to diverge by it: it would otherwise
    hide a blank row, which is data (ADR-0014), gained or lost anywhere.
    """

    settled_by: str
    """The ruling that closes the gap downstream of the reader."""
    normalised: Callable[[pl.Expr], pl.Expr] = lambda text: text
    """Both formats' text, made to agree on this one point and on nothing else."""
    kept: pl.Expr | None = None
    """Where the gap is a whole row and not a value: the rows both formats' text keep, once
    every value is settled, where they are said to diverge by it."""


DIVERGENCES: dict[str, Divergence] = {
    # A csv comma with nothing after it reads as missing; a stored empty cell as empty.
    "blank cell": Divergence(
        "ADR-0006 tier two, empty against missing, which ships enabled",
        lambda text: pl.when(text == "").then(None).otherwise(text),
    ),
    # A workbook date is an instant, so it keeps the midnight a csv never wrote down, and an
    # .ods, which stores the day (ADR-0017).
    "date": Divergence(
        "ADR-0017's date without a time, in the window; ADR-0006's date and time formatting rule",
        lambda text: text.str.replace(r"^(\d{4}-\d{2}-\d{2}) 00:00:00$", "$1"),
    ),
    # A csv keeps the digits it was given; a parquet float has no memory of them.
    "trailing zero": Divergence(
        "ADR-0006 tier one, Same: 1,234.50 and 1234.5 are one value written two ways",
        lambda text: text.str.replace(r"^(-?\d+)(?:\.0*|(\.\d*?[1-9])0*)$", "$1$2"),
    ),
    # A csv keeps the case it was written in; a parquet boolean has no case to keep.
    "boolean case": Divergence(
        "ADR-0006 tier one, Same: TRUE and true",
        lambda text: (
            pl.when(text.str.to_lowercase().is_in(["true", "false"]))
            .then(text.str.to_lowercase())
            .otherwise(text)
        ),
    ),
    # A workbook row with no cell stored in it is not in the file; a csv writes its delimiters.
    "row with nothing stored": Divergence(
        "ADR-0017: the reader believes the cells, and names this cost of it",
        kept=~pl.all_horizontal(pl.all().is_null()),
    ),
}
"""Every way the formats are known to disagree on the text of one value, or on whether a row
of none is there, in one place."""


def agreeing(frame: pl.DataFrame, rows: Sequence[str] = ()) -> pl.DataFrame:
    """``frame``'s text with every known divergence of a value settled, one expression per
    column, and without the rows the divergences named in ``rows`` leave out."""
    settled = frame.select(_settled(pl.col(name)).alias(name) for name in frame.columns)
    kept = [kept for name in rows if (kept := DIVERGENCES[name].kept) is not None]
    assert len(kept) == len(rows), f"not every one of {rows} is a divergence of rows"
    return settled.filter(*kept) if kept else settled


def _settled(text: pl.Expr) -> pl.Expr:
    for divergence in DIVERGENCES.values():
        text = divergence.normalised(text)
    return text


def left_out(frame: pl.DataFrame, where: pl.DataFrame) -> pl.DataFrame:
    """``frame`` with every cell ``where`` holds true made missing, matched by position."""
    theirs = where.rename({name: f"left out {at}" for at, name in enumerate(where.columns)})
    return frame.hstack(theirs).select(
        pl.when(pl.col(f"left out {at}")).then(None).otherwise(pl.col(name)).alias(name)
        for at, name in enumerate(frame.columns)
    )


def assert_same_reading(
    files: Sequence[Examined], ignoring: pl.DataFrame | None = None, rows: Sequence[str] = ()
) -> None:
    """The same table in several formats reads as the same text, apart from ``DIVERGENCES``.

    The comparison path's reading, which is the one a comparison across formats
    rests on: its column names, and its rows once the known divergences are
    settled. Each file must have read; a table written in a format that refuses
    it is not the same table. ``ignoring`` is a mask of the cells, by position,
    that are left out of the agreement: those some of the formats cannot hold.
    ``rows`` names the divergences of rows the files are known to differ by.
    """
    first, *rest = files
    assert isinstance(first.compared, Compared), f"{first.path.name} did not read"
    expected = _agreed_on(first.compared.text, ignoring, rows)
    for other in rest:
        assert isinstance(other.compared, Compared), f"{other.path.name} did not read"
        assert other.compared.table.columns == first.compared.table.columns, (
            f"{other.path.name} reads columns {other.compared.table.columns}, "
            f"{first.path.name} {first.compared.table.columns}"
        )
        found = _agreed_on(other.compared.text, ignoring, rows).rename(
            dict(zip(other.compared.text.columns, expected.columns, strict=True))
        )
        assert found.equals(expected), (
            f"{other.path.name} reads differently from {first.path.name}:\n{found}\n{expected}"
        )


TYPE_BLIND = ("date", "boolean case")
"""The ``DIVERGENCES`` a column's type is found through: a workbook's midnight is a date as a
csv's bare date is, and ``TRUE`` a boolean as ``true`` is (ADR-0044)."""


def assert_same_types(files: Sequence[Examined]) -> None:
    """The same table in several formats holds a column at one type wherever they write it alike.

    A column's type is found from its text (ADR-0044), so two files whose text
    for a column is the same, apart from the ``TYPE_BLIND`` divergences, give it
    the same type on the viewer path. Where the text differs the types may too:
    a csv's ``2.0`` is a float and a workbook's ``2`` an integer, as written.
    """
    first, *rest = files
    assert isinstance(first.compared, Compared) and isinstance(first.viewed, Viewed)
    for other in rest:
        assert isinstance(other.compared, Compared) and isinstance(other.viewed, Viewed)
        for at, (mine, theirs) in enumerate(
            zip(first.viewed.columns, other.viewed.columns, strict=True)
        ):
            written_alike = _type_blind(first.compared.text.to_series(at)).equals(
                _type_blind(other.compared.text.to_series(at)), check_names=False
            )
            assert not written_alike or mine.type == theirs.type, (
                f"column {mine.name} is {mine.type} in {first.path.name} "
                f"and {theirs.type} in {other.path.name}, written alike"
            )


def _type_blind(text: pl.Series) -> pl.Series:
    settled = pl.col(text.name)
    for name in TYPE_BLIND:
        settled = DIVERGENCES[name].normalised(settled)
    return text.to_frame().select(settled).to_series()


def _agreed_on(
    text: pl.DataFrame, ignoring: pl.DataFrame | None, rows: Sequence[str]
) -> pl.DataFrame:
    return agreeing(text if ignoring is None else left_out(text, ignoring), rows)
