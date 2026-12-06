"""The comparison profile: everything the user gets to decide about a comparison.

Roles are the truth and the two lists are derived from them (ADR-0004), so a
column cannot be a key and ignored at once. The profile is stated in full here
rather than resolved from partial input at every call site: the engine never
re-derives a default.

A profile also records where its key columns came from, because the engine
proposes one for a pair nobody has configured and a proposed key the user cannot
tell from their own is a mis-proposal they will read as their own mistake
(ADR-0013). ``proposal.py`` is the only thing that sets that.

The user edits one from the comparison tab, which stages the edits and applies
them in one recomputation (ADR-0013); the wire carries it as ``protocol.py``'s
``_profile`` reads it. Column remapping is not here yet.

Each side also carries a [[source]]: which sheet of a workbook is compared, the
[[header row]] of a file, and the delimiter and encoding a csv is read
with. They are profile fields rather than reader settings because they are the
user's decision about this pair, kept with the rest of it; the reader only
consumes them.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, fields
from typing import Final, Literal

KEY = "key"
STANDARD = "standard"
IGNORED = "ignored"

PROPOSED, CHOSEN = "proposed", "chosen"
"""Where a profile's key columns came from: the engine picked them, or a person did."""

DEFAULT_EPSILON = 0.00001
"""The tolerance a comparison nobody has configured is made at.

Exact equality was the first default and it was the wrong one: two numbers a
spreadsheet computed the same way land a few ulps apart often enough that the
grid's first screen is differences no user can see, and the fifteen-digit rule
of ADR-0006 does not reach far enough to catch them. A tolerance this small
cannot hide a difference anyone means — a price, a quantity, a rate all differ
by more — so it costs nothing to carry it by default, and zero is one keystroke
away for the user who wants the machine's own answer.
"""


@dataclass(frozen=True)
class Rules:
    """The classes of difference a user can declare unimportant.

    These are part of the comparison, not a view of it: two rows differing only
    by an enabled rule are the same row, so a padded key still joins (ADR-0006).
    """

    whitespace: bool = True
    """Leading and trailing spaces."""
    blank_kinds: bool = True
    """An empty cell against a missing one."""
    date_format: bool = True
    """The same instant written two ways."""
    case_only: bool = False
    """Capitalisation — renaming Acme to ACME is usually a person."""


RULE_NAMES = tuple(rule.name for rule in fields(Rules))
"""What the rules are called, for everything that takes them by name.

The command line and the wire both accept a rule by name and both have to say
so when they are handed one nobody has; deriving the list here means neither of
them can drift from what ``Rules`` actually holds.
"""


LITERAL = Rules(whitespace=False, blank_kinds=False, date_format=False, case_only=False)
"""Every rule off: two cells differ unless they hold the same value."""


NO_HEADER_ROW: Final = "none"
"""The [[header row]] of a file whose first row is already data: none (ADR-0084).

The same word on the wire and in a stored record, where a null already means
row 0. Not a row number, since 0 and -1 are numbers the grid draws.
"""

type HeaderRow = int | Literal["none"]
"""A [[header row]]: a row number counted from 0, or ``NO_HEADER_ROW`` (ADR-0084)."""

NAMED_BY_PLACE = "column {}"
"""The name of a column of a file with no [[header row]], by its place counted from 1 (ADR-0084).

From 1 whatever ``captainGrid.firstRowNumber`` says, since a name is kept in
profiles, rules and filters, and a display setting must not change it.
"""


def named_by_place(width: int) -> tuple[str, ...]:
    """The names of ``width`` columns of a file with no [[header row]]: ``column 1`` and on."""
    return tuple(NAMED_BY_PLACE.format(place) for place in range(1, width + 1))


@dataclass(frozen=True)
class Source:
    """How one side's file is read, where the user has said. ``None`` is: work it out.

    Only the fields that apply to a file's format mean anything for it — a
    parquet has no sheet and a workbook no delimiter — and the others are
    carried and ignored, so a profile does not have to change shape when one
    side of a pair is re-saved in another format.
    """

    sheet: str | None = None
    """The workbook sheet to compare, by name; its first sheet where ``None``."""
    delimiter: str | None = None
    """The one character a csv's fields are separated by; detected where ``None``."""
    encoding: str | None = None
    """The text encoding a csv is written in; detected where ``None``."""
    header_row: HeaderRow = 0
    """The row of a file that holds the column names, counted from 0 (ADR-0064, ADR-0078),
    or ``NO_HEADER_ROW``, where every row is data (ADR-0084).

    The rows above it are not read. Never ``None``: nothing guesses it, so it is
    the first row until the user says another.
    """


@dataclass(frozen=True)
class Profile:
    """How one pair of files is compared."""

    column_roles: Mapping[str, str] = field(default_factory=dict)
    """One role per column, keyed by the column's name."""
    rules: Rules = Rules()
    epsilon: float = DEFAULT_EPSILON
    """Numeric tolerance beyond the fifteen-digit rule; 0 means none."""
    order_spine: str = "left"
    """Whose row order the keyed result follows: ``left``, or ``key`` to sort by the key columns."""
    key_origin: str = CHOSEN
    """``PROPOSED`` where the engine picked the key columns, ``CHOSEN`` where a person did.

    A key that appears from nowhere is indistinguishable to the user from one
    they set, so the difference travels with the profile rather than being
    reconstructed by whoever displays it (ADR-0013). ``CHOSEN`` is the default
    because a profile built by hand is somebody's decision by construction; only
    ``propose_key`` says otherwise.
    """
    left: Source = Source()
    """How the left file is read."""
    right: Source = Source()
    """How the right file is read."""

    @property
    def key_columns(self) -> list[str]:
        return self._named(KEY)

    @property
    def key_proposed(self) -> bool:
        """There is a key, and the engine rather than the user is the one who named it."""
        return bool(self.key_columns) and self.key_origin == PROPOSED

    @property
    def ignored_columns(self) -> list[str]:
        return self._named(IGNORED)

    def _named(self, role: str) -> list[str]:
        return [name for name, given in self.column_roles.items() if given == role]


def roles(*, key: Sequence[str] = (), ignored: Sequence[str] = ()) -> dict[str, str]:
    """Two lists of column names as the role map the profile actually holds."""
    return {**{name: KEY for name in key}, **{name: IGNORED for name in ignored}}
