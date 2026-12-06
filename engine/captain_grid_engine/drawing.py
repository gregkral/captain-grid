"""The text the grid draws for a value of each dtype: what a [[filter]] searches.

Three functions, which differ so:

- ``drawn``: the text a value has, without groups. A copy and a [[filter]] use
  it; a filter groups it too for a term with a comma (``filtering._found``). A
  ``Said``, for many columns of one dtype.
- ``gridded``: what the viewer's grid draws. ``unpointed``, with a number
  column's thousands grouped (ADR-0106). A ``Said``, for many columns of one dtype.
- ``unpointed``: ``drawn``, with a whole float's ``.0`` taken off (ADR-0106).
- ``shown``: ``drawn`` for one column, as a bare polars expression, without groups.

A [[viewer]]'s window draws by it, and a [[filter]] looks in it, in a viewer and
in each file of a comparison alike (ADR-0062), so it is here rather than in
either: the comparison's ``result.py`` asks it without asking the viewer.
"""

from collections.abc import Sequence

import polars as pl

from captain_grid_engine.column_types import NUMERIC, column_type
from captain_grid_engine.reader import no_text_form, text_of
from captain_grid_engine.said import STRING, Said


def shown(name: str, dtype: pl.DataType) -> pl.Expr:
    """The column ``name`` as the text polars would print for each value, missing left missing.

    ``drawn`` of one column, as a bare polars expression: without groups, which
    ``gridded`` adds.
    """
    return drawn([name], dtype).expr


def drawn(names: Sequence[str], dtype: pl.DataType) -> Said:
    """Columns of ``dtype`` as the text polars would print for each value, missing left missing.

    The text a value has, without the groups the grid draws (``gridded``).

    One expression over the whole column, so it is the same cost at a screenful
    as it would be at the file. The comparison's own text (``reader.text_of``)
    wherever that is what polars prints: a cast, a [[nested column]] as JSON
    (ADR-0026) and only ever one at a time, a duration as ISO 8601, a time with
    its fraction of a second and bytes as hex (ADR-0042). A datetime is formatted
    instead, since its cast writes six places of zeros polars leaves off and an
    offset where polars names the zone.
    A column with no text form is empty text for each value, which the grid
    draws *unreadable*, and missing where there is none (ADR-0042).

    ``Said``, so that a [[filter]]'s search can be copied as the code it ran (viewer ticket 19).
    """
    column = Said.col(*names)
    if no_text_form(dtype):
        # Empty where there is a value the grid draws *unreadable*, and missing
        # where there is none, so a missing value is still told apart (ADR-0042).
        return Said.fn("when", column.call("is_not_null")).call("then", Said.fn("lit", "", STRING))
    if isinstance(dtype, pl.Datetime):
        zone = " %Z" if dtype.time_zone else ""
        return column.call("dt.to_string", f"%Y-%m-%d %H:%M:%S%.f{zone}")
    return text_of(column, dtype)


def gridded(names: Sequence[str], dtype: pl.DataType) -> Said:
    """Columns of ``dtype`` as the viewer's grid draws them: ``unpointed``, a number ``grouped``.

    What a viewer's window carries, and its longest values (``Table.longest``).
    A copy and the [[value peek]] give the value as ``drawn``: ``12.0``, without groups.
    """
    text = unpointed(names, dtype)
    return grouped(text) if column_type(dtype) in NUMERIC else text


WHOLE = r"^(-?[0-9]+)\.0$"
"""A float's text with no decimals but the cast's ``.0``: ``12.0``, ``-0.0``. Not exponent form."""


def unpointed(names: Sequence[str], dtype: pl.DataType) -> Said:
    """Columns of ``dtype`` as ``drawn``, a whole float without its ``.0`` (ADR-0106).

    A csv's ``12`` read as a float casts back to ``12.0``. The viewer draws it
    ``12``, as the comparison draws the file's own text, so the grid adds no
    text. ``-0.0`` is ``-0``, which keeps its sign. Exponent form, ``NaN`` and
    ``inf`` are left as they are. A Decimal keeps its scale's places: they are
    the column's type, not a cast's.
    """
    text = drawn(names, dtype)
    return text.call("str.replace", WHOLE, "${1}") if dtype.is_float() else text


PLAIN = r"^-?[0-9]+(?:\.[0-9]+)?$"
"""A number with no exponent: the only text ``grouped`` changes. ``[0-9]``, not ``\\d``, which
polars' regex reads as any Unicode digit."""


def grouped(text: Said) -> Said:
    """The [[grouped number]] of each value of ``text``, the drawn text of a number column.

    ``,`` between each three digits of the whole part, counted from the right,
    and the sign and the decimals as the text has them: ``-1234567.50`` is
    ``-1,234,567.50``. A value in exponent form, ``NaN``, ``inf``, a missing
    value and any other text are left as they are (ADR-0106).

    String operations alone, so a long integer or a Decimal keeps every digit:
    a cast through a float would lose them. Polars' regex has no look-ahead, so
    the whole part is reversed, a comma put after each three digits, the comma
    at the end taken off, and reversed again. Each step is over the column, so
    it holds one or many columns of one dtype (``drawn``'s ``names``).

    ``longest._longest`` counts the commas this adds without adding them, to
    rank a number column's values fast: a change to this rule changes that count too.
    """
    whole = text.call("str.extract", r"^-?([0-9]+)", 1)
    groups = (
        whole.call("str.reverse")
        .call("str.replace_all", "([0-9]{3})", "${1},")
        .call("str.strip_chars_end", ",")
        .call("str.reverse")
    )
    plain = text.call("str.contains", PLAIN)
    return (
        Said.fn("when", plain)
        .call("then", text.call("str.replace", "[0-9]+", groups))
        .call("otherwise", text)
    )
