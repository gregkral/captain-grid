"""What a cell holds, and whether two cells hold the same thing — as expressions.

Every function here builds a polars expression; ``stage`` alone touches a frame,
and only to put those expressions on it. No Python reads a cell value
(ADR-0015): a cell is read once per *column*, into a bundle of expressions, and
everything downstream — the four rules, epsilon, the join key — is another
expression over that bundle. The Python that runs is bounded by the column
count and never by the row count.

Comparison has three tiers, because "same or not" is not enough to build a diff
tool on (ADR-0006):

    same    the two cells hold the same VALUE. The text may differ — ``007`` and
            ``7``, ``1,234.50`` and ``1234.5``, ``(5.00)`` and ``-5`` are each
            one value written two ways — but there is nothing to report.
    minor   the values differ, but only in a way the user has declared
            unimportant: padding, capitalisation, empty against missing.
    major   a real edit.

The middle tier is the point. "Ignore unimportant differences" is a lens over a
finished comparison, not a normalisation applied before it: trim the padding on
the way in and the evidence is gone, so the user who asks to see everything has
nothing left to be shown. Compare literally, then classify.
"""

from collections.abc import Sequence
from dataclasses import dataclass, replace

import polars as pl

from captain_grid_engine.profile import Rules
from captain_grid_engine.said import col

# 1,234.50 reads as 1234.5 and (5.00) as -5, but $12.50 stays text
# (``accounting-numbers``). Grouping and accounting brackets are notation for a
# number; a currency symbol is a separate piece of information, and a column of
# dollars against a column of bare numbers is a real difference.
_PLAIN = r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?"
_THOUSANDS = r"\d{1,3}(?:,\d{3})+(?:\.\d*)?"
_NUMERIC = rf"^{_PLAIN}$"
_GROUPED = rf"^{_THOUSANDS}$"
_BRACKETED = r"^\((.+)\)$"

# Only unambiguous stamps. 03/08/2026 is the 3rd of August or the 8th of March
# depending on who exported it, and a tool that guesses wrong hides a real
# difference, so a locale date stays text until the user names the format.
_ISO_DATE = r"^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$"

# Two tools computing the same total can land one unit-in-the-last-place apart —
# 19.99 against 19.990000000000002 — and the cells display identically. The engine
# calls those equal and reports 12.500000001 as a difference (``float-precision``),
# which is Excel's rule: a number is what it is to fifteen significant digits.
_SIGNIFICANT_DIGITS = 15

BLANK, NUMBER, BOOLEAN, TEXT = 0, 1, 2, 3
"""What kind of thing a cell holds. Ordered as ``read`` decides between them."""

_READINGS = ("trimmed", "number", "folded")
"""What the first two stages read out of the cell text: the trim, then the rest."""

_DERIVED = ("kind", "boolean", "date")
"""What the third stage decides from those, once they are columns to be read."""

_STAGED = _READINGS + _DERIVED
"""The fields ``staged`` leaves a column behind for.

The other two are not worth a column. The cell text *is* the source column, and
the blank token is two nodes over it.
"""


@dataclass(frozen=True)
class Value:
    """One column's cells, read once. Every field is an expression over that column."""

    kind: pl.Expr
    """``BLANK``, ``NUMBER``, ``BOOLEAN`` or ``TEXT``."""
    blank_token: pl.Expr
    """``~missing`` for no cell at all, ``~empty`` for a cell holding nothing."""
    number: pl.Expr
    """The value as a float, to fifteen significant digits; null unless numeric."""
    boolean: pl.Expr
    """``true`` or ``false``, folded to lower case; null unless boolean."""
    text: pl.Expr
    """The cell exactly as written — the padding and the capitals are evidence."""
    trimmed: pl.Expr
    folded: pl.Expr
    """Trimmed and lowercased: what ``caseOnly`` plus ``whitespace`` would see."""
    date: pl.Expr
    """The instant this text names, when it names one unambiguously; else null."""


@dataclass(frozen=True)
class Staged:
    """One column's reading, as columns rather than as a subtree.

    What ``read`` returns is a bundle of expressions, and every field of it
    re-embeds the whole subtree beneath it: the number holds the trimmed text
    some seventy-four times over, the kind holds the number twice, and the two
    verdicts a column contributes embed all of that twice again. Each of a
    column's two verdicts came to about 593,900 bytes of plan that way and its
    key token to 255,893, so a fifty-column pair was tens of megabytes before
    the optimiser had seen any of it — ADR-0010's "eleven megabytes of text at
    25 columns", named.

    So the same reading is written down as ``with_columns`` instead. Each stage
    reads the one before, the frame carries a column per field, and the bundle's
    fields are ``pl.col`` over them — so everything downstream reads a leaf and
    a verdict is a couple of kilobytes rather than half a megabyte: the same two
    verdicts are 1,898 and 1,858 bytes, and the same key token 771.

    Nothing is asked for that is not read. Stages are added to a lazy frame, so
    a field nothing downstream names is pruned with the column it would have
    left behind: a comparison with every rule off carries no date column.

    Measured (2026-09-13, dev machine) on a real 904,288 x 54 `.xlsx` pair,
    keyed, at ``--rows 0``: **2m35.9s before, 59.9s after**, the same verdicts
    either way, and the timed 25,000-row pair of ``test_scaling.py`` fell from
    332ms to 44ms with it.

    What it costs is memory: six columns live per column per side, where the
    inlined form spent none. The answer is to stage a few columns at a time and
    keep only what they were read for rather than to stage a whole file — see
    ``compare._BATCH``, which is what keeps ADR-0010's four gigabytes.
    """

    stages: list[list[pl.Expr]]
    """One list of named expressions per ``with_columns``, in the order they run."""
    value: Value
    """The same bundle ``read`` returns, over the columns the stages leave behind."""
    names: list[str]
    """Every column the stages leave behind, so a caller can drop them again.

    Named here rather than re-spelled by whoever wants them gone: the staging is
    the only thing that knows what it wrote, and a caller guessing the spelling
    would keep a column alive by getting it wrong rather than by failing.
    """


def read(column: pl.Expr) -> Value:
    """Read one column of text into the bundle every later expression is built on.

    The reference reading, and the tests' oracle. Everything that runs over a
    real file — the comparison and the [[key proposal]] both — reads through
    :func:`staged` instead, because fifty of these bundles is a plan nothing can
    optimise in reasonable time. This says the same eight fields as one
    expression tree over one column, with no frame to stage them on, which is
    what lets ``test_the_staged_read_answers_exactly_what_read_answers`` hold
    the staged reading to an independent statement of the rules.
    """
    trimmed = _trimmed(column)
    return _bundle(text=column, trimmed=trimmed, number=_number(trimmed), folded=_folded(trimmed))


def staged(name: str) -> Staged:
    """Read the column called ``name`` as three ``with_columns`` and a bundle of leaves.

    Three stages, because each reads the one before: the trimmed text, then the
    number and the folded text over it, then the kind, the boolean and the date.
    The bracket/grouping/cast/round chain stays inlined inside the number — it
    is 15 KB *once*, and nothing but the number reads its intermediates. The
    cell text stays the source column and the blank token stays inline: two
    nodes, read nowhere hot.

    The number waits for the trim rather than sharing its stage, because a
    ``with_columns`` cannot see what it is writing and would make it trim again:
    73 copies of the trim inside the chain, 20 KB of plan a column against 15,
    and 0.772s against 0.560s over a 200,000 x 12 pair.
    """
    text = col(name)
    at = {field: f"{name}.{field}" for field in _STAGED}
    trimmed, number, folded = (col(at[field]) for field in _READINGS)
    inline = _bundle(text=text, trimmed=trimmed, number=number, folded=folded)
    return Staged(
        names=list(at.values()),
        stages=[
            [_trimmed(text).alias(at["trimmed"])],
            [_number(trimmed).alias(at["number"]), _folded(trimmed).alias(at["folded"])],
            # The three that read the two stages before. None may read the kind
            # beside it — a ``with_columns`` does not see what it is writing —
            # so each says the kind again over those leaves, which is a few
            # nodes and not a subtree.
            [
                inline.kind.alias(at["kind"]),
                inline.boolean.alias(at["boolean"]),
                inline.date.alias(at["date"]),
            ],
        ],
        value=replace(inline, **{field: col(at[field]) for field in _DERIVED}),
    )


def stage(frame: pl.LazyFrame, cells: Sequence[Staged]) -> pl.LazyFrame:
    """``frame``, with every column's reading left beside it.

    One ``with_columns`` per stage over every column at once, rather than per
    column: the stages of one column are three passes the frame would otherwise
    make one at a time, and nothing in a stage reads another column anyway.

    The one place stages are applied, so what a test measures is what the
    comparison runs.
    """
    for stage_of_each in zip(*(cell.stages for cell in cells), strict=True):
        frame = frame.with_columns(
            expression for expressions in stage_of_each for expression in expressions
        )
    return frame


def _bundle(*, text: pl.Expr, trimmed: pl.Expr, number: pl.Expr, folded: pl.Expr) -> Value:
    """The eight fields, over whatever expressions stand for the four readings above."""
    is_blank = text.is_null() | (trimmed == "")
    is_boolean = ~is_blank & number.is_null() & folded.is_in(["true", "false"])
    is_text = ~is_blank & number.is_null() & ~is_boolean

    stamp = [trimmed.str.extract(_ISO_DATE, group) for group in range(1, 7)]
    return Value(
        kind=(
            pl.when(is_blank)
            .then(BLANK)
            .when(number.is_not_null())
            .then(NUMBER)
            .when(is_boolean)
            .then(BOOLEAN)
            .otherwise(TEXT)
        ),
        blank_token=pl.when(text.is_null()).then(pl.lit("~missing")).otherwise(pl.lit("~empty")),
        number=number,
        boolean=pl.when(is_boolean).then(folded),
        text=text,
        trimmed=trimmed,
        folded=folded,
        date=pl.when(is_text & stamp[0].is_not_null()).then(
            pl.concat_str([pl.lit("d:"), *stamp[:3], *(part.fill_null("00") for part in stamp[3:])])
        ),
    )


def _trimmed(text: pl.Expr) -> pl.Expr:
    return text.str.strip_chars()


def _folded(trimmed: pl.Expr) -> pl.Expr:
    return trimmed.str.to_lowercase()


def _number(trimmed: pl.Expr) -> pl.Expr:
    """The cell as a float, to fifteen significant digits; null unless numeric."""
    inside = trimmed.str.extract(_BRACKETED, 1).str.strip_chars()
    body = pl.when(inside.is_not_null()).then(inside).otherwise(trimmed)
    ungrouped = (
        pl.when(body.str.contains(_GROUPED)).then(body.str.replace_all(",", "")).otherwise(body)
    )
    magnitude = pl.when(ungrouped.str.contains(_NUMERIC)).then(
        ungrouped.cast(pl.Float64, strict=False)
    )
    signed = pl.when(inside.is_not_null()).then(-magnitude).otherwise(magnitude)
    # Rounding here rather than at every comparison is what makes the fifteen-digit
    # rule one place: the join key, the verdict and epsilon all read this number.
    # Negative zero is folded into zero so that -0 and 0 share one token.
    return pl.when(signed == 0).then(0.0).otherwise(signed.round_sig_figs(_SIGNIFICANT_DIGITS))


def same(left: Value, right: Value, epsilon: float) -> pl.Expr:
    """True where the two cells hold the same value, whatever they look like."""
    identical = (left.kind == right.kind) & (
        pl.when(left.kind == BLANK)
        .then(left.blank_token == right.blank_token)
        .when(left.kind == NUMBER)
        .then(left.number == right.number)
        .when(left.kind == BOOLEAN)
        .then(left.boolean == right.boolean)
        .otherwise(left.text == right.text)
    )
    if epsilon <= 0:
        return identical
    close = _both(left, right, NUMBER) & ((left.number - right.number).abs() <= epsilon)
    return identical | close


def excused(left: Value, right: Value, rules: Rules) -> pl.Expr:
    """True where the cells differ only in a way the profile's rules forgive.

    The rules that are off contribute nothing to the expression at all, so a
    comparison with every rule off carries no folding work.
    """
    forgiven: list[pl.Expr] = []
    if rules.blank_kinds:
        forgiven.append(_both(left, right, BLANK))
    if rules.date_format:
        forgiven.append(left.date.is_not_null() & (left.date == right.date))
    if rules.whitespace:
        forgiven.append(_both(left, right, TEXT) & (left.trimmed == right.trimmed))
    if rules.case_only:
        capitals = left.text.str.to_lowercase() == right.text.str.to_lowercase()
        forgiven.append(_both(left, right, TEXT) & capitals)
    if rules.whitespace and rules.case_only:
        forgiven.append(_both(left, right, TEXT) & (left.folded == right.folded))
    if not forgiven:
        return pl.lit(False)  # a literal column, not a flag
    # ``fill_null`` is what the horizontal fold still owes: polars ORs by Kleene
    # logic, and a rule that cannot answer about a pair of cells has not
    # forgiven them.
    return pl.any_horizontal(forgiven).fill_null(False)


def key_token(value: Value, rules: Rules) -> pl.Expr:
    """The token two cells share when they should pair.

    Alignment reads the rules but never the lens: rows that differ only by
    padding are the same row no matter whether the user is being shown that
    padding.
    """
    text = value.text
    if rules.whitespace:
        text = value.trimmed
    if rules.case_only:
        text = text.str.to_lowercase()
    if rules.date_format:
        text = pl.when(value.date.is_not_null()).then(value.date).otherwise(text)
    blank = pl.lit("~") if rules.blank_kinds else value.blank_token
    return (
        pl.when(value.kind == BLANK)
        .then(blank)
        .when(value.kind == NUMBER)
        .then(pl.lit("n:") + value.number.cast(pl.String))
        .when(value.kind == BOOLEAN)
        .then(pl.lit("b:") + value.boolean)
        .otherwise(pl.lit("s:") + text)
    )


def sort_keys(value: Value) -> list[pl.Expr]:
    """The key spine's order (ADR-0007), as sort expressions.

    By key VALUE, not by the key's text: a numeric key sorts 7 before 1000,
    which string comparison gets backwards. Blanks sort first and numbers before
    booleans before text (``blank-keys``). This order is for pairing a key
    column, not the order a user-facing sort lens would want.
    """
    rank = (
        pl.when(value.kind == BLANK)
        .then(0)
        .when(value.kind == NUMBER)
        .then(1)
        .when(value.kind == BOOLEAN)
        .then(2)
        .otherwise(3)
    )
    text = (
        pl.when(value.kind == BOOLEAN).then(value.boolean).when(value.kind == TEXT).then(value.text)
    )
    return [rank, value.number, text]


def ordered(value: Value) -> list[pl.Expr]:
    """How the sort [[lens]] orders a column, as sort expressions (25b).

    By [[inferred type]] rather than by text, so ``9`` sorts before ``10``:
    numbers first, then the dates ``read`` recognises, then booleans, then the
    rest of the text, trimmed so padding does not decide where a row goes.
    Unlike :func:`sort_keys`, which puts a blank key first for the key spine, a
    blank is null in every expression — so it goes wherever the caller's
    ``nulls_last`` puts it, which is last in both directions.
    """
    dated = value.date.is_not_null()
    words = (value.kind == TEXT) & ~dated
    rank = (
        pl.when(value.kind == NUMBER)
        .then(0)
        .when(dated)
        .then(1)
        .when(value.kind == BOOLEAN)
        .then(2)
        .when(words)
        .then(3)
    )
    return [rank, value.number, value.date, value.boolean, pl.when(words).then(value.trimmed)]


def _both(left: Value, right: Value, kind: int) -> pl.Expr:
    return (left.kind == kind) & (right.kind == kind)
