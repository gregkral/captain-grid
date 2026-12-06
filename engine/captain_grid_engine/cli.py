"""The engine as a command-line tool: two paths and a profile, printed.

This is what keeps the engine reusable by something that is not the extension —
ADR-0002's UI-agnostic core, honoured by the engine process being runnable as a
plain CLI (ADR-0011) — and it is the fastest way to see a real comparison
working, with no VS Code and no extension host anywhere near it.

It is deliberately not ``__main__``. That entry point is the stdio protocol,
where nothing but JSON may ever reach stdout (ADR-0011), and a printed table is
exactly what would break it.

Everything the comparison itself decides is left to the comparison: this module
parses arguments, prints, and chooses an exit code. What it prints is the
[[summary]] and, on request, one [[window]] — the same two answers the protocol
gives, in the form a person reads rather than the form a front end parses.

    python -m captain_grid_engine.cli left.csv right.csv --rows 40

Exit codes: 0 for a comparison, 1 for a failure the engine can name, 2 for
arguments it cannot use.
"""

import argparse
import sys
from typing import Any

from captain_grid_engine.columns import AlignedColumn
from captain_grid_engine.compare import compare
from captain_grid_engine.errors import SHEET_NOT_FOUND, EngineError
from captain_grid_engine.profile import (
    CHOSEN,
    DEFAULT_EPSILON,
    LITERAL,
    NO_HEADER_ROW,
    PROPOSED,
    RULE_NAMES,
    HeaderRow,
    Profile,
    Rules,
    Source,
    roles,
)
from captain_grid_engine.proposal import propose_key
from captain_grid_engine.reader import Table, read_table
from captain_grid_engine.result import (
    ADDED,
    ALIGNMENT_INDEX,
    CHANGED_COLUMNS,
    COLLAPSED_ROWS,
    DIFFERENCES,
    LEFT_CELL,
    MINOR_COLUMNS,
    POSITION,
    REMOVED,
    RIGHT_CELL,
    STATUS,
    WHOLE_FILE,
    Comparison,
    Lens,
    Summary,
    Window,
)

_LABEL = 9
"""How wide the summary's labels are, so its numbers line up in one column."""

_CELL = 32
"""The widest a printed cell gets before it is cut. A terminal is not a grid."""

_NO_RULES = "none"
"""What to pass ``--rules`` to compare two cells literally."""

_CHANGED, _MINOR = "->", "~>"
"""How a printed cell says a real edit, and a difference a rule excuses."""

_COLLAPSED = "collapsed"
"""What stands in the status column of a marker, which has no status of its own."""


def main(arguments: list[str] | None = None) -> int:
    parser = _parser()
    try:
        given = parser.parse_args(arguments)
        rules = _rules(given.rules, parser)
        if given.no_key and given.key:
            parser.error("--no-key and --key ask for opposite things; pass one or the other.")
    except SystemExit as stop:
        # argparse writes its own message and raises; a caller in-process wants
        # the code back rather than an exception through the middle of a test.
        return int(stop.code or 0)

    profile = Profile(
        column_roles=roles(key=given.key, ignored=given.ignore),
        rules=rules,
        epsilon=given.epsilon,
        order_spine=given.spine,
        left=_source(given, "left"),
        right=_source(given, "right"),
    )
    try:
        left = _of_the_sheet_asked_for(read_table(given.left, profile.left))
        right = _of_the_sheet_asked_for(read_table(given.right, profile.right))
        if not given.no_key:
            profile = propose_key(left, right, profile)
        comparison = compare(left, right, profile)
    except EngineError as failure:
        print(f"{failure.code}: {failure.message}", file=sys.stderr)
        return 1

    for line in _summary_lines(left, right, comparison.profile, comparison.summary):
        print(line)
    if comparison.note:
        print(f"note: {comparison.note}")
    if given.rows > 0:
        statuses = (WHOLE_FILE if given.whole_file else DIFFERENCES).statuses
        lens = Lens(statuses=statuses, context=given.context)
        window = comparison.window(given.start, given.rows, lens)
        print()
        for line in _window_lines(comparison, window):
            print(line)
    return 0


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="captainGrid",
        description="Compare two tabular files and print what differs.",
    )
    parser.add_argument("left", help="the file the display is spined on (ADR-0007)")
    parser.add_argument("right")
    parser.add_argument(
        "--key",
        action="append",
        default=[],
        metavar="COLUMN",
        help="a key column, repeatable; the engine proposes one when none is given",
    )
    parser.add_argument(
        "--no-key",
        action="store_true",
        help="compare with no key at all: skip the proposal and align by sequence",
    )
    parser.add_argument(
        "--ignore",
        action="append",
        default=[],
        metavar="COLUMN",
        help="a column whose differences are unimportant, repeatable",
    )
    parser.add_argument(
        "--epsilon",
        type=float,
        default=DEFAULT_EPSILON,
        help=f"numeric tolerance; 0 for exact equality (default {DEFAULT_EPSILON:g})",
    )
    parser.add_argument(
        "--rules",
        metavar="NAMES",
        help=f"the unimportance rules to enable, comma-separated, or {_NO_RULES}",
    )
    parser.add_argument(
        "--spine",
        choices=["left", "key"],
        default="left",
        help="whose order the rows follow: the left file's, or the key's",
    )
    for side in ("left", "right"):
        parser.add_argument(
            f"--{side}-sheet",
            metavar="NAME",
            help=f"the {side} workbook's sheet; its first if unset",
        )
        parser.add_argument(
            f"--{side}-delimiter",
            metavar="CHAR",
            help=f"the {side} csv's delimiter; detected if unset",
        )
        parser.add_argument(
            f"--{side}-encoding",
            metavar="CODEC",
            help=f"the {side} csv's encoding, any text codec Python knows; detected if unset",
        )
        parser.add_argument(
            f"--{side}-header-row",
            type=_excel_row,
            default=1,
            metavar="N|none",
            help=f"the {side} file's row of column names, from 1 as Excel counts; "
            "the rows above are not read, and a typed file's (parquet, Arrow, JSON lines) "
            "stored names are row 1; `none` reads a file with no row of names, "
            "and names the columns `column 1`, `column 2` and so on",
        )
    parser.add_argument("--rows", type=int, default=0, metavar="N", help="print N aligned rows")
    parser.add_argument(
        "--start", type=int, default=0, metavar="N", help="where that window begins"
    )
    parser.add_argument(
        "--context",
        type=int,
        default=DIFFERENCES.context,
        metavar="N",
        help="unchanged rows shown either side of a difference; none by default",
    )
    parser.add_argument(
        "--whole-file",
        action="store_true",
        help="show every row rather than only the differences",
    )
    return parser


def _source(given: argparse.Namespace, side: str) -> Source:
    """How one side is read, from the four flags that name it. A ``\\t`` is a tab."""
    delimiter = getattr(given, f"{side}_delimiter")
    return Source(
        sheet=getattr(given, f"{side}_sheet"),
        delimiter="\t" if delimiter == "\\t" else delimiter,
        encoding=getattr(given, f"{side}_encoding"),
        header_row=_engine_row(getattr(given, f"{side}_header_row")),
    )


def _engine_row(row: HeaderRow) -> HeaderRow:
    """The flag's header row, counted from 1, as the engine counts it, from 0; none stays none."""
    return row if row == NO_HEADER_ROW else row - 1


def _excel_row(text: str) -> HeaderRow:
    """A row number as a person gives it, from 1 as Excel counts (ADR-0065).

    The engine keeps the row's place from 0, so ``_engine_row`` takes 1 off. The
    tab's ``captainGrid.firstRowNumber`` is a VS Code setting, and this command
    runs with no VS Code, so it counts as the tab counts by default. ``none``
    is no row of names (ADR-0084); 0 is never none.
    """
    if text == NO_HEADER_ROW:
        return text
    try:
        row = int(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"{text} is not a row number") from None
    if row < 1:
        raise argparse.ArgumentTypeError(
            f"{row} is not a row: rows count from 1, as in Excel; give a row from 1 or none"
        )
    return row


def _of_the_sheet_asked_for(table: Table) -> Table:
    """``table``, unless it is not of the sheet the command line asked for.

    The front end reads the first sheet instead of a remembered one that has
    gone, because a pick made last month is not the user asking now. A sheet
    named on the command line is, so it is a failure rather than a substitute.
    """
    described = table.described
    if described.missing_sheet is None:
        return table
    name = table.source.name if table.source else "the workbook"
    raise EngineError(
        SHEET_NOT_FOUND,
        f"{name} has no sheet called {described.missing_sheet}. "
        f"It has {', '.join(described.sheets)}.",
        sheet=described.missing_sheet,
        sheets=list(described.sheets),
    )


def _rules(named: str | None, parser: argparse.ArgumentParser) -> Rules:
    """``--rules`` as the switches it names, or the defaults where it is absent."""
    if named is None:
        return Rules()
    if named.strip() == _NO_RULES:
        return LITERAL
    wanted = [name.strip() for name in named.split(",") if name.strip()]
    unknown = [name for name in wanted if name not in RULE_NAMES]
    if unknown:
        parser.error(
            f"no such rule: {', '.join(unknown)}. The rules are {', '.join(sorted(RULE_NAMES))}."
        )
    return Rules(**{name: name in wanted for name in RULE_NAMES})


def _summary_lines(left: Table, right: Table, profile: Profile, summary: Summary) -> list[str]:
    """The whole comparison counted, in numbers a person can check it by (ADR-0012)."""
    origin = PROPOSED if profile.key_proposed else CHOSEN
    keys = ", ".join(profile.key_columns)
    counts = {
        "unchanged": summary.unchanged,
        "changed": summary.changed,
        "added": summary.added,
        "removed": summary.removed,
        "rows": summary.rows,
        "columns": f"{summary.added_columns} added, {summary.removed_columns} removed",
    }
    return [
        _side("left", left),
        _side("right", right),
        f"key: {keys or 'none'} ({origin})" if keys else "key: none",
        "",
        *(f"{label:<{_LABEL}}  {count}" for label, count in counts.items()),
    ]


def _side(side: str, table: Table) -> str:
    name = table.source.name if table.source is not None else "(no file)"
    shape = f"{_plural(table.height, 'row')} x {_plural(table.width, 'column')}"
    return f"{side:<{_LABEL}}  {name} ({shape})"


def _window_lines(comparison: Comparison, window: Window) -> list[str]:
    """One screenful of aligned rows as a table, and what it is a screenful of.

    A row at a time, which the window path itself may never do (ADR-0011) — but
    a window is a screenful, and a screenful is what that ADR says may be
    materialised freely. Nothing here is sized by the file.
    """
    headers = [_header(column) for column in comparison.columns]
    entries = list(window.frame.iter_rows(named=True))
    # A marker paints no cells, so it is given none: what it stands for is a
    # count of rows, not a row.
    cells = {
        at: [_cell(entry, column) for column in comparison.columns]
        for at, entry in enumerate(entries)
        if entry[COLLAPSED_ROWS] is None
    }
    widths = [
        max(len(header), *(len(row[at]) for row in cells.values())) if cells else len(header)
        for at, header in enumerate(headers)
    ]
    lines = [_row("pos", "align", "status", headers, widths)]
    for at, entry in enumerate(entries):
        position, index = str(entry[POSITION]), str(entry[ALIGNMENT_INDEX])
        if at not in cells:
            lines.append(_marker(position, index, entry[COLLAPSED_ROWS]))
            continue
        lines.append(_row(position, index, entry[STATUS], cells[at], widths))
    lines.append(f"\nshowing {window.frame.height} of {window.total} entries")
    return lines


def _header(column: AlignedColumn) -> str:
    """A column's name, marked where only one file has it — a schema change is a finding."""
    if column.left_index is None:
        return f"+{column.name}"
    if column.right_index is None:
        return f"-{column.name}"
    return column.name


def _row(position: str, index: str, status: str, cells: list[str], widths: list[int]) -> str:
    padded = "  ".join(cell.ljust(width) for cell, width in zip(cells, widths, strict=True))
    return f"{position:>6}  {index:>6}  {status:<9}  {padded}".rstrip()


def _marker(position: str, index: str, collapsed: int) -> str:
    """A [[collapsed run]] says how many rows it stands for and where they start."""
    rows = f"{_plural(collapsed, 'unchanged row')} from {index}"
    return f"{position:>6}  {index:>6}  {_COLLAPSED:<9}  {rows}"


def _cell(entry: dict[str, Any], column: AlignedColumn) -> str:
    """What one aligned column holds in one row: a value, or the edit made to it.

    ``entry`` is one row of a window, whose columns hold four different kinds of
    thing, which is what ``Any`` says here.
    """
    left = _fit(str(entry.get(LEFT_CELL + column.key, "")))
    right = _fit(str(entry.get(RIGHT_CELL + column.key, "")))
    status = entry[STATUS]
    if status == ADDED:
        return right
    if status == REMOVED:
        return left
    for changed, mark in ((CHANGED_COLUMNS, _CHANGED), (MINOR_COLUMNS, _MINOR)):
        if column.key in entry[changed]:
            return f"{left} {mark} {right}"
    return left


def _plural(count: int, thing: str) -> str:
    """One row is not 1 rows. The numbers here are read, so they are written out."""
    return f"{count} {thing}" if count == 1 else f"{count} {thing}s"


def _fit(text: str) -> str:
    """A terminal is not a grid: past ``_CELL`` characters a cell is cut and said to be."""
    text = text.replace("\n", " ")
    return text if len(text) <= _CELL else text[: _CELL - 1] + "…"


if __name__ == "__main__":
    raise SystemExit(main())
