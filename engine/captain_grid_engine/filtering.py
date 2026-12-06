"""The [[viewer]]'s [[filter]]: the tree the [[filter bar]] is parsed into, as one expression.

The text is parsed in the webview, which already knows every column (ADR-0040);
what arrives here is the tree, and the engine turns it into one expression over
the source and asks polars to filter by it. A tree is a handful of nodes typed
by a person, so walking it in Python is walking the question, not the rows
(ADR-0015): no Python reads a cell.

**A [[search term]] is a row any of whose cells contains it**, ignoring case, in
the text the grid draws for that cell — a date as printed, a float as polars
prints it, a [[nested column]] as JSON — and a missing cell never contains
anything. So it is ``any_horizontal`` of a case-insensitive regex per column,
the term escaped so that what is typed is what is looked for.

**A column whose drawn text cannot hold the term is not searched.** An integer
is drawn in digits and a minus sign, so ``harrow`` is never in one, and turning
twenty million of them into text to find that out is most of what a search
would cost: ADR-0040 measured 1.42s searching every column against 0.24s
searching only those that could hold the term. Which characters each [[column
type]]'s drawing is made of is ``_DRAWN_IN``; a type not there — text, nested,
a datetime with a zone, anything else — can hold anything.

**A column condition compares one column with a value** already read at the
column's [[column type]] by the webview — a number, a boolean, a date as
``2025-12-09``, a date and time as ``2025-12-09T08:30:00``, or text — and read
again here: a value that does not fit its column is refused, not trusted
(ADR-0040). ``~`` is a search term within one column. A date against a datetime
is the whole day in the column's own zone, so it compares the column's date; a
date and time is exact, read in that zone. ``= null`` and ``!= null`` test for
missing, and a missing value fails every other condition, ``!=`` included.
Ordering is for numbers and dates: text is refused rather than compared
alphabetically, since ``2025-12-9`` sorts after ``2025-12-10`` as text.

**The expression is built as ``Said``**, so the code that builds it comes with
it, and a user can copy the filter as polars (viewer ticket 19): what they paste is the
record of the expression the engine ran, not a second account of the filter.
That is also why the columns a term searches are asked in groups — every column
drawn alike in one ``pl.col`` — which is one line to a reader and costs polars
nothing: 0.22s against 0.23s asked one column at a time, searching 21,702,944
rows x 6 columns for ``harrow`` (2026-09-24).
"""

import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

import polars as pl

from captain_grid_engine.column_types import (
    BOOLEAN,
    DATE,
    DATETIME,
    FLOAT,
    INTEGER,
    NUMERIC,
    ORDERED,
    TEXT,
    column_type,
)
from captain_grid_engine.drawing import grouped
from captain_grid_engine.reader import no_text_form
from captain_grid_engine.said import STRING, Constant, Said, literal, render

_DIGITS = "0123456789"

_DRAWN_IN: dict[type[pl.DataType], frozenset[str]] = {
    pl.Date: frozenset(_DIGITS + "-"),
    pl.Time: frozenset(_DIGITS + ":."),
    pl.Datetime: frozenset(_DIGITS + "-: ."),
    # ISO 8601, ``-P3DT1.5S``, folded (ADR-0042).
    pl.Duration: frozenset(_DIGITS + "-.pdthms"),
    pl.Boolean: frozenset("truefals"),
}
"""Every character, folded, that a column of each type can be drawn in.

A datetime only without a zone: with one, the zone's name is drawn after it.
The numbers are ``_drawn_in``'s, since there are a dozen dtypes of them.
"""

_COMPARED: dict[str, str] = {
    "=": "==",
    "!=": "!=",
    ">": ">",
    ">=": ">=",
    "<": "<",
    "<=": "<=",
}
"""What each comparing operator is in Python; ``~`` is not one, being a search."""

OPERATORS = frozenset({*_COMPARED, "~"})
"""Every operator a condition can have."""

_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
_MOMENT = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?")

_INTEGER = frozenset(_DIGITS + "-,")
_FLOAT = frozenset(_DIGITS + "-+.e," + "inf" + "nan")
"""A float as polars prints it: ``-0.5``, ``1e+20``, ``inf``, ``NaN``. A decimal is a subset.

Each with the ``,`` the grid groups a number's thousands by (ADR-0106)."""


@dataclass(frozen=True)
class Term:
    """A [[search term]]: a row meets it when any cell's drawn text contains it."""

    text: str


@dataclass(frozen=True)
class And:
    """Every one of ``of``."""

    of: tuple[Node, ...]


@dataclass(frozen=True)
class Or:
    """Any one of ``of``."""

    of: tuple[Node, ...]


@dataclass(frozen=True)
class Not:
    """The rows ``of`` does not let through."""

    of: Node


Value = bool | int | float | str | None
"""A condition's value as the wire carries it: ``None`` is missing."""


@dataclass(frozen=True)
class Condition:
    """A column condition: the column keyed ``column``, compared by ``op`` with ``value``."""

    column: str
    op: str
    value: Value


Node = Term | Condition | And | Or | Not
"""A filter, as the webview parsed it. Hashable, so what it matched can be held by it.

Not a key on its own, though: ``True == 1``, so a tree is checked against the
columns before anything held for it is looked up.
"""

Drawn = Callable[[Sequence[str], pl.DataType], Said]
"""Columns of one dtype as the text the grid draws, missing left missing: ``drawing.drawn``."""


def searched(schema: pl.Schema, term: str) -> list[str]:
    """The columns whose drawn text could contain ``term``, in source order."""
    folded = set(term.casefold())
    return [name for name, dtype in schema.items() if _can_hold(dtype, folded)]


def terms(node: Node) -> list[str]:
    """The [[search term]]s ``node`` lets a row through by: each one not under a ``not``.

    Under a ``not``, a term found is why a row is absent, not why it is shown.
    Under two, it is again why a row is shown, as ``matches.ts`` reads it.
    """
    return lighting(node)[0]


def lighting(node: Node) -> tuple[list[str], dict[str, list[str]]]:
    """What ``node`` lights in a cell: its [[search term]]s, and each column's ``~`` texts.

    The rule ``matches.ts`` lights the cells on screen by. A ``~`` lights only
    in its own column, and only with text to look for. Any other condition
    matches a whole value, not text in it, so it lights nothing. Nothing under
    a ``not`` lights, since it is why a row is absent; under two ``not``, it is
    why a row is shown again.
    """
    looked_for: list[str] = []
    within: dict[str, list[str]] = {}

    def walk(node: Node, negated: bool) -> None:
        if isinstance(node, Not):
            walk(node.of, not negated)
        elif isinstance(node, Term):
            if not negated:
                looked_for.append(node.text)
        elif isinstance(node, Condition):
            if not negated and node.op == "~" and isinstance(node.value, str) and node.value:
                within.setdefault(node.column, []).append(node.value)
        else:
            for each in node.of:
                walk(each, negated)

    walk(node, False)
    return looked_for, within


def lit(
    node: Node, schema: pl.Schema, drawn: Drawn, keys: Mapping[str, int]
) -> list[tuple[str, pl.Expr]]:
    """Each column slot in ``keys`` where ``node`` can light a cell, and whether each cell is lit.

    By ``lighting``'s rule, over the text the grid draws, case ignored: a
    [[filter match]] in that cell. ``keys`` places each slot in ``schema``. A
    missing cell is never lit, so each answer is true or false, never missing.
    A slot whose column cannot hold any of the texts is left out.
    """
    looked_for, within = lighting(node)
    names, dtypes = schema.names(), schema.dtypes()
    asked: list[tuple[str, pl.Expr]] = []
    for key, at in keys.items():
        dtype = dtypes[at]
        texts = [
            text
            for text in [*looked_for, *within.get(key, [])]
            if _can_hold(dtype, set(text.casefold()))
        ]
        if not texts:
            continue
        found = [_found(drawn, [names[at]], dtype, text).expr for text in texts]
        # One text needs no `any_horizontal`: it is the cell's own answer.
        whether = found[0] if len(found) == 1 else pl.any_horizontal(found)
        asked.append((key, whether.fill_null(False)))
    return asked


def columns_holding(looked_for: Sequence[str], schema: pl.Schema, drawn: Drawn) -> list[pl.Expr]:
    """For each column that could hold one of ``looked_for``, whether any of its cells does.

    Each is named by its column's place in ``schema``, never by the name the
    file gives it, so a column a file calls ``variable`` or ``value`` cannot
    meet the names an ``unpivot`` of the answers adds. Each is asked by the rule
    a [[search term]] is: in the text the grid draws, ignoring case, a missing
    cell never.
    """
    asked: list[pl.Expr] = []
    for at, (name, dtype) in enumerate(schema.items()):
        can = [text for text in looked_for if _can_hold(dtype, set(text.casefold()))]
        if not can:
            continue
        found = [_found(drawn, [name], dtype, text).expr for text in can]
        # One term needs no `any_horizontal`: it is the column's own answer.
        whether = found[0] if len(found) == 1 else pl.any_horizontal(found)
        asked.append(whether.any().alias(str(at)))
    return asked


def unused(name: str, schema: pl.Schema) -> str:
    """``name``, or ``name`` with underscores after it: a name no column of ``schema`` has.

    For a column added beside a file's own, such as its row number while a
    filter is asked: a file can call a column anything, ``row`` too.
    """
    while name in schema:
        name += "_"
    return name


@dataclass(frozen=True)
class Passing:
    """What one scan of a filter found: the rows it lets through, and those with a lit cell."""

    rows: pl.Series
    """The number of each row the filter lets through, in order."""
    lit: pl.DataFrame
    """Those of ``rows`` with a lit cell: the row number, then whether each cell is lit."""


def passing(
    frame: pl.LazyFrame,
    schema: pl.Schema,
    wanted: pl.Expr,
    name: str,
    cells: Sequence[tuple[str, pl.Expr]] = (),
) -> Passing:
    """The number of each row of ``frame`` that ``wanted`` lets through, in order, as ``name``.

    The one scan a filter costs, in a viewer and in each file of a comparison.
    The row number is added under a name ``schema`` does not have, so a file
    may call a column ``row``. Over 2,000,000 x 4: 0.020s for a term half the
    rows hold, and 0.016s for one 1 row holds; ``pl.int_range(pl.len())
    .filter(wanted)``, which adds no column, took 0.039s and 0.024s (2026-10-16).

    The same scan asks each of ``cells``, a name and whether a cell is lit
    (``lit``), of the rows let through, for the step through the [[filter
    match]]es (ADR-0113). Over 900,000 x 54 text columns, a term in one row in
    two: the scan took 354 ms without the cells and 420 ms with them, where a
    second scan for them, a semi-join on the rows, took 287 ms more. For a term
    in 11,111 rows, 437 ms and 422 ms (2026-11-21).
    """
    row = unused(name, schema)
    found = (
        frame.with_row_index(row)
        .filter(wanted)
        .select(
            pl.col(row).cast(pl.Int64).alias(name), *(whether.alias(at) for at, whether in cells)
        )
        .collect()
    )
    rows = found.get_column(name)
    if not cells:
        return Passing(rows, found.clear())
    return Passing(rows, found.filter(pl.any_horizontal(at for at, _ in cells)))


def kept(frame: pl.LazyFrame, rows: pl.Series) -> pl.LazyFrame:
    """The rows of ``frame`` whose numbers are in ``rows``, in no set order: what ``passing`` found.

    A semi-join on a row number, added under a name ``frame`` does not have.
    The numbers ``rows`` holds are cast to the row number's type, not the row
    number to theirs, so no cast runs over the file. A semi-join lets polars
    read only the columns asked after it, and stream them; a ``gather`` of
    them did not (2026-10-16).
    """
    row = unused("row", frame.collect_schema())
    numbers = rows.cast(pl.get_index_type()).to_frame(row).lazy()
    return (
        frame.with_row_index(row).join(numbers, on=row, how="semi", maintain_order="none").drop(row)
    )


def matching(node: Node, schema: pl.Schema, drawn: Drawn, names: Sequence[str]) -> Said:
    """Whether each row is one ``node`` lets through: true where it is, and not true where not.

    Missing where a row fails for want of a value — ``[price] < 100`` on a row
    with no price — which a filter drops as it drops false, and which an ``and``
    or an ``or`` keeps on the same side as false. A ``not`` would turn false
    into true and leave missing missing, so what is under one is made
    two-valued where it is built: a row with nothing in it fails the leaf and
    passes its ``not``, rather than being dropped by both. Only there, so the
    code a user copies says ``fill_null`` where it changes something.

    ``names`` is what the source calls each column, which is what a refusal
    says; a condition that does not fit is a ``ValueError``.
    """
    keys = {str(at): at for at in range(len(schema))}
    return _Asking(schema, drawn, names, keys, left_out=None).matching(node, negated=False)


def leniently(
    node: Node, schema: pl.Schema, drawn: Drawn, names: Sequence[str], keys: Mapping[str, int]
) -> tuple[Said, list[tuple[Condition, str]]]:
    """``matching`` for one file of a comparison: what does not fit it fails, and is said.

    How a comparison asks the tree of each file (ADR-0062). Its conditions name a
    [[column slot]] by key, which ``keys`` places in this file; a slot this file
    lacks is not in it. A condition on a column this file lacks, or whose value
    does not read at its [[column type]], is false here rather than a refusal —
    false before any ``not`` over it, as a missing value is — so the rest of the
    tree is still asked. Each condition left out comes back, the very node in
    ``node``, with the words ``matching`` would have refused it in.
    """
    left_out: list[tuple[Condition, str]] = []
    asking = _Asking(schema, drawn, names, keys, left_out=left_out)
    return asking.matching(node, negated=False), left_out


@dataclass(frozen=True)
class _Asking:
    """One file a tree is asked of, and where a lenient asking puts what it left out."""

    schema: pl.Schema
    drawn: Drawn
    names: Sequence[str]
    keys: Mapping[str, int]
    """Where each column a condition names sits in ``schema``."""
    left_out: list[tuple[Condition, str]] | None
    """None to refuse a condition that does not fit, as a viewer does."""

    def matching(self, node: Node, *, negated: bool) -> Said:
        if isinstance(node, Term):
            schema, drawn = self.schema, self.drawn
            groups = _alike(schema, drawn, searched(schema, node.text))
            found = [_found(drawn, alike, dtype, node.text) for alike, dtype in groups]
            if not found:
                return Said.fn("lit", False)
            # One column needs no `any_horizontal`: it is the column's own answer.
            alone = len(groups) == 1 and len(groups[0][0]) == 1
            whether = found[0] if alone else Said.fn("any_horizontal", *found)
            return _two_valued(whether) if negated else whether
        if isinstance(node, Condition):
            try:
                whether, total = self._condition(node)
            except ValueError as wrong:
                if self.left_out is None:
                    raise
                self.left_out.append((node, str(wrong)))
                return Said.fn("lit", False)
            return _two_valued(whether) if negated and not total else whether
        if isinstance(node, And | Or):
            combined = "all_horizontal" if isinstance(node, And) else "any_horizontal"
            return Said.fn(combined, *(self.matching(each, negated=negated) for each in node.of))
        return self.matching(node.of, negated=True).call("not_")

    def _condition(self, node: Condition) -> tuple[Said, bool]:
        """``_condition`` over the column ``node`` names here; a ``ValueError`` where it cannot be.

        Asked leniently, a value that does not fit is read again at the other
        kind first: the webview reads a value at one side's [[column type]], so
        ``[price] = 7`` comes as ``"7"`` where the left's price is text, and the
        right's number column is asked ``7`` (ADR-0062).
        """
        if node.column not in self.keys:
            raise ValueError(f"no column {node.column!r} to filter by")
        at = self.keys[node.column]
        try:
            return _condition(node, at, self.schema, self.drawn, self.names)
        except ValueError:
            if self.left_out is None:
                raise
            for value in _reread(node.value):
                again = Condition(node.column, node.op, value)
                try:
                    return _condition(again, at, self.schema, self.drawn, self.names)
                except ValueError:
                    pass
            raise


_BOOLEANS = {"true": True, "yes": True, "1": True, "false": False, "no": False, "0": False}
"""The words the webview reads as a boolean."""

_NUMBER = re.compile(
    r"[+-]?(?:\d+(?:_\d+)*(?:\.(?:\d+(?:_\d+)*)?)?|\.\d+(?:_\d+)*)(?:e[+-]?\d+)?", re.IGNORECASE
)
"""A number as the webview reads one (``NUMBER`` in ``filtering.ts``), which ``float`` reads too."""


def _reread(value: Value) -> list[Value]:
    """``value`` as each other kind it could be read at: text as a number or boolean, and back."""
    if isinstance(value, bool):
        return [str(value).lower()]
    if isinstance(value, int | float):
        return [str(value)]
    if not isinstance(value, str):
        return []
    read: list[Value] = []
    if _NUMBER.fullmatch(value):
        whole = re.fullmatch(r"[+-]?[\d_]+", value)
        read.append(int(value.replace("_", "")) if whole else float(value))
    if value.lower() in _BOOLEANS:
        read.append(_BOOLEANS[value.lower()])
    return read


def _two_valued(whether: Said) -> Said:
    """Missing read as false: what a ``not`` over it needs."""
    return whether.call("fill_null", False)


def _alike(
    schema: pl.Schema, drawn: Drawn, names: Sequence[str]
) -> list[tuple[list[str], pl.DataType]]:
    """``names`` in groups drawn alike, in order of each group's first column.

    Two columns are drawn alike when their drawing says the same thing of them —
    an integer and a string are both cast, a zoned datetime is not drawn as a
    plain one — which is what their drawing's code says of a column with no
    name, and when both are numbers or neither is: a number is also searched by
    its [[grouped number]] (``_found``). A [[nested column]] is always on its
    own: its drawing names its column twice, and polars will not repeat a group
    through ``when``.
    """
    groups: dict[str, tuple[list[str], pl.DataType]] = {}
    for name in names:
        dtype = schema[name]
        number = "number " if column_type(dtype) in NUMERIC else ""
        drawing = render(drawn([""], dtype).code)
        key = f"nested {name}" if dtype.is_nested() else number + drawing
        groups.setdefault(key, ([], dtype))[0].append(name)
    return list(groups.values())


def _condition(
    node: Condition, at: int, schema: pl.Schema, drawn: Drawn, names: Sequence[str]
) -> tuple[Said, bool]:
    """One condition over its column, the ``at``-th, and whether it is never missing.

    ``ValueError`` where its value does not fit the column.
    """
    name, dtype = schema.names()[at], schema.dtypes()[at]
    said, kind = names[at], column_type(dtype)
    column, op, value = Said.col(name), node.op, node.value
    if value is None:
        if op not in ("=", "!="):
            raise ValueError("only = and != test for null")
        return column.call("is_null" if op == "=" else "is_not_null"), True
    if op == "~":
        if not isinstance(value, str):
            raise ValueError(f"'~' looks for text, not {value!r}")
        if not _can_hold(dtype, set(value.casefold())):
            return Said.fn("lit", False), True
        return _found(drawn, [name], dtype, value), False
    if op in ("=", "!=") or kind in ORDERED:
        compared = _COMPARED[op]
    else:
        raise ValueError(f"{said} is {kind}; {op!r} needs a number or date column")
    if kind in (INTEGER, FLOAT):
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise ValueError(f"{said} holds numbers, not {value!r}")
        return column.compare(compared, value), False
    if kind == BOOLEAN:
        if not isinstance(value, bool):
            raise ValueError(f"{said} holds true or false, not {value!r}")
        return column.compare(compared, value), False
    if kind == DATE:
        if not isinstance(value, str) or not _DAY.fullmatch(value):
            raise ValueError(f"{said} holds dates like 2025-12-09, not {value!r}")
        return column.compare(compared, _day(value)), False
    if kind == DATETIME:
        return _moment(compared, column, dtype, said, value), False
    if kind == TEXT:
        if not isinstance(value, str):
            raise ValueError(f"{said} holds text, not {value!r}")
        text = column if dtype == pl.String else column.call("cast", STRING)
        return text.compare(compared, value), False
    raise ValueError(f"{said} is {kind}; {op!r} needs a number, date, boolean or text column")


def _found(drawn: Drawn, names: Sequence[str], dtype: pl.DataType, text: str) -> Said:
    """Whether the cells of ``names``, of ``dtype``, hold the [[search term]] ``text``.

    A number cell is found by its [[grouped number]] and by its text without
    groups, so ``100123`` and ``100,123`` both find ``100,123`` (ADR-0106).
    Without a ``,`` in it, a term is in the grouped text only where it is in
    the text without groups, so the groups are made only for a term with a
    ``,``, which the text without them never holds.
    """
    text_of = drawn(names, dtype)
    # Grouped only for a term with a comma. This finds what grouping every term
    # finds, since a number's drawn text holds no comma of its own: a term with
    # no comma is in the grouped text only where it is in the text without groups.
    if "," in text and column_type(dtype) in NUMERIC:
        text_of = grouped(text_of)
    return _contains(text_of, text)


def _contains(drawn: Said, text: str) -> Said:
    """Whether the drawn text holds ``text``, ignoring case and taken literally."""
    return drawn.call("str.contains", "(?i)" + _SPECIAL.sub(r"\\\g<0>", text))


_SPECIAL = re.compile(r"[\\.+*?()|\[\]{}^$]")
"""What a pattern reads as other than itself, outside a class and without the ``x`` flag.

Escaped by hand rather than by ``re.escape``, which escapes spaces and dashes
too: harmless to polars, but the pattern is copied as code (viewer ticket 19), where
``new\\ york`` says less plainly what is looked for than ``new york``.
"""


def _day(value: str) -> Said:
    """A date written ``2025-12-09``, as ``pl.date``."""
    year, month, day = (int(part) for part in value.split("-"))
    return Said.fn("date", year, month, day)


def _moment(
    compared: str,
    column: Said,
    dtype: pl.DataType,
    said: str,
    value: Value,
) -> Said:
    """A datetime column against a whole day, or against a date and time, in its own zone.

    The day is the column's date — which polars reads in the column's zone — so
    ``=`` is any time that day and ``>`` from the next midnight. A date and
    time is exact, and is taken to be the column's local time; one a change of
    clocks skips is missing, so it matches nothing. Both are compared at the
    finer of their units, so ``.0005`` against a column of milliseconds is not
    rounded onto the millisecond before it.
    """
    if isinstance(value, str) and _DAY.fullmatch(value):
        return column.call("dt.date").compare(compared, _day(value))
    if not isinstance(value, str) or not _MOMENT.fullmatch(value):
        raise ValueError(f"{said} holds dates and times like 2025-12-09T08:30:00, not {value!r}")
    if not isinstance(dtype, pl.Datetime):
        raise TypeError(f"{said} is compared as a date and time, but it holds {dtype}")
    unit = "ns" if dtype.time_unit == "ns" else "us"
    if dtype.time_unit != unit:
        finer = pl.Datetime(unit, dtype.time_zone)
        zone = "" if dtype.time_zone is None else f", {literal(dtype.time_zone)}"
        column = column.call("cast", Constant(finer, f'pl.Datetime("{unit}"{zone})'))
    day, time = value.split("T")
    year, month, date = (int(part) for part in day.split("-"))
    clock, _, fraction = time.partition(".")
    hour, minute, second = (int(part) for part in clock.split(":"))
    microsecond = int(fraction.ljust(6, "0")) if fraction else 0
    fine = (microsecond,) if microsecond else ()
    moment = Said.fn("datetime", year, month, date, hour, minute, second, *fine, time_unit=unit)
    if dtype.time_zone:
        moment = moment.call(
            "dt.replace_time_zone", dtype.time_zone, ambiguous="earliest", non_existent="null"
        )
    return column.compare(compared, moment)


def _can_hold(dtype: pl.DataType, folded: set[str]) -> bool:
    alphabet = _drawn_in(dtype)
    return alphabet is None or folded <= alphabet


def _drawn_in(dtype: pl.DataType) -> frozenset[str] | None:
    """What a column of ``dtype`` is drawn in, or nothing where it could be drawn in anything."""
    if no_text_form(dtype):
        # Drawn missing in every row, and a missing cell never contains a term.
        return frozenset()
    if dtype.is_integer():
        return _INTEGER
    if dtype.is_float() or dtype.is_decimal():
        return _FLOAT
    if isinstance(dtype, pl.Datetime) and dtype.time_zone:
        return None
    return _DRAWN_IN.get(dtype.base_type())
