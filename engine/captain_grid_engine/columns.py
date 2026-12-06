"""The unified, both-sides column layout both grids render.

By name, not by position (ADR-0030, superseding ADR-0005): pairing the Nth
column with the Nth turns one inserted column into a whole file of false
differences. Two columns are the same column when their headers are equal once
surrounding whitespace is trimmed and case is folded; anything else is one
column removed and one added.

The layout is a sequence of slots rather than a width both files share. A slot
holds a column from each side, or from one side and a blank opposite it. The
left file's order is the spine, as it is for rows (ADR-0007), and a column only
the right file has sits just after whichever column preceded it there.

Explicit remaps are a stage 4 lens and are not here yet.
"""

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace

from captain_grid_engine.profile import KEY, Profile

UNCHANGED, ADDED, REMOVED = "unchanged", "added", "removed"

LEFT, RIGHT = "l", "r"
"""Which side of the comparison a column belongs to."""

SIDE_WORDS = {LEFT: "left", RIGHT: "right"}
"""Each side as the wire and the user name it, the left first."""


def opposite(side: str) -> str:
    """The side that is not ``side``."""
    return RIGHT if side == LEFT else LEFT


def paired[T](pair: tuple[T, T], side: str) -> T:
    """``side``'s half of ``pair``, which holds the left's first."""
    return pair[0] if side == LEFT else pair[1]


@dataclass(frozen=True)
class AlignedColumn:
    """One column of the layout, and which column of each file it stands for."""

    key: str
    """Addresses this column everywhere else in the result, so it is unique."""
    left_index: int | None
    right_index: int | None
    left_name: str | None
    right_name: str | None
    status: str
    ignored: bool
    """The profile marks this column unimportant: still compared, never significant."""
    left_unreadable: str | None = None
    """Why the left file's column has no text form, where it has none (ADR-0042)."""
    right_unreadable: str | None = None
    """Why the right file's column has no text form, where it has none (ADR-0042)."""

    def index(self, side: str) -> int | None:
        """This column's position on ``LEFT`` or ``RIGHT``; null where that side has none."""
        return self.left_index if side == LEFT else self.right_index

    def position(self, side: str) -> int:
        """This column's position on ``side``, for a column already known to be paired.

        A paired column has a position on both sides, so asking for one is not a
        question about whether it exists; this says so once instead of at every
        caller that has checked ``paired`` already.
        """
        index = self.index(side)
        if index is None:
            raise ValueError(f"column {self.key!r} has no column on {side}")
        return index

    @property
    def paired(self) -> bool:
        return self.left_index is not None and self.right_index is not None

    @property
    def compared(self) -> bool:
        """Both files have this column and both could read it: what a row's verdict reads.

        A column either file could not read (ADR-0042) changes no row: there is
        no value on that side to differ, only a column nobody could read, which
        the [[summary]] says once. A one-sided column is not compared either, but
        it changes every row both files have (ADR-0031).
        """
        return self.paired and self.left_unreadable is None and self.right_unreadable is None

    @property
    def one_sided(self) -> bool:
        """Only one file has this column: a difference between the two schemas.

        It is counted once, as an added or removed column, and it changes every
        row both files have (ADR-0031): a value on one side, no column on the
        other. Set to ignored, that difference is unimportant (ADR-0004).
        """
        return (self.left_index is None) != (self.right_index is None)

    @property
    def name(self) -> str:
        """The header a report would print. Two columns can share one; keys cannot."""
        return _printed(self.left_name, self.right_name)


def align_columns(
    left: Sequence[str],
    right: Sequence[str],
    profile: Profile,
    unreadable: tuple[Mapping[int, str], Mapping[int, str]] = ({}, {}),
) -> list[AlignedColumn]:
    """Pair the two files' headers up by name, along the left file's order.

    ``unreadable`` is each side's ``Table.unreadable``: why a column at a
    position has no text form. Such a column pairs by name like any other, and
    is laid out where its name puts it; it is only never compared.
    """
    slots = _slots(len(left), len(right), _pairs(left, right))
    names = [_printed(*_names(left, right, slot)) for slot in slots]
    return [
        _column(left, right, slot, key, profile, unreadable)
        for slot, key in zip(slots, _keys(names), strict=True)
    ]


@dataclass(frozen=True)
class Settled:
    """A profile as this layout can hold it, and the roles it could not place."""

    profile: Profile
    adrift: Mapping[str, str]
    """The roles that named no column here, by the key they named.

    Carried rather than merely counted because whoever remembers the profile has
    to write them back: they are dropped from the comparison, not from the
    user's decision. A tab that drew them as if they were in force would be
    saying the rows paired by something they did not.
    """


def settle_roles(profile: Profile, columns: Sequence[AlignedColumn]) -> Settled:
    """``profile`` holding only the roles this layout actually puts on a column.

    A profile is remembered per pair of paths and outlives the layout it was
    written against. A column's key depends on the *other* file's headers, since
    a name is numbered only where the layout holds it more than once: a user who
    chose ``price`` as their key, against a file that later grows a second
    ``price``, has a profile naming ``price`` and a layout holding ``price_1``
    and ``price_2``. The role then names nothing, and a role that names nothing
    is dropped: left in place it would go quiet without a word, and the key would
    still be drawn in the bar as the key in force, which is the surprise the
    other way around.

    A key has to have something to join to, so a key naming a column only one
    file has, or one a file could not read (ADR-0042), goes the same way:
    ``compare`` aligns that pair unkeyed, and a key the alignment did not use is
    not the key in force. An ignored column only one file has keeps its role —
    there is a column on the screen to ignore.

    Dropped from the comparison is not forgotten, which is where this parts
    company with a remembered [[column width]]: a width is worked out again from
    the content, and a role is a decision nobody else can reconstruct. The file
    that grew a second ``price`` can lose it again, so what could not be placed
    comes back as ``adrift`` for the caller that remembers profiles to write
    back untouched.
    """
    held = {column.key for column in columns}
    joinable = {column.key for column in columns if column.compared}

    def placed(key: str, role: str) -> bool:
        return key in (joinable if role == KEY else held)

    return Settled(
        profile=replace(
            profile,
            column_roles={
                key: role for key, role in profile.column_roles.items() if placed(key, role)
            },
        ),
        adrift={key: role for key, role in profile.column_roles.items() if not placed(key, role)},
    )


def _pairs(left: Sequence[str], right: Sequence[str]) -> dict[int, int]:
    """Which right column each left column is the same column as, by index.

    Columns sharing a name pair by where they stand first: the longest run of
    names both files have in the same order pairs up (ADR-0030), so a column
    inserted in the middle leaves the same-named columns after it with the ones
    they were. Counting 1st-to-1st across the whole file paired every
    ``active`` after the insert with the one before it.

    What the order cannot settle — a column moved across the file — then pairs
    by name among the ones still unpaired. A side with more columns of a name
    than the other has extras, and each is one-sided like any other unpaired
    column. ``_keys`` is where they a
    re told apart.

    Last, the columns of each name pair 1st-to-1st among the ones that paired,
    so a moved column never crosses another of its name. Where no name repeats
    on either side, each name pairs once whatever the order, so the order is
    not read at all.
    """
    folded_left, folded_right = [_folded(name) for name in left], [_folded(name) for name in right]
    repeats = len(set(folded_left)) < len(folded_left) or len(set(folded_right)) < len(folded_right)
    matched = _in_order(folded_left, folded_right) if repeats else {}
    held = set(matched.values())
    unpaired: dict[str, list[int]] = {}
    for right_index, name in enumerate(folded_right):
        if right_index not in held:
            unpaired.setdefault(name, []).append(right_index)
    for left_index, name in enumerate(folded_left):
        candidates = unpaired.get(name)
        if left_index not in matched and candidates:
            matched[left_index] = candidates.pop(0)
    by_name: dict[str, tuple[list[int], list[int]]] = {}
    for left_index, right_index in matched.items():
        lefts, rights = by_name.setdefault(folded_left[left_index], ([], []))
        lefts.append(left_index)
        rights.append(right_index)
    return {
        left_index: right_index
        for lefts, rights in by_name.values()
        for left_index, right_index in zip(sorted(lefts), sorted(rights), strict=True)
    }


def _in_order(left: Sequence[str], right: Sequence[str]) -> dict[int, int]:
    """A longest common subsequence of two header lists, as left index to right index.

    Of the subsequences that long, the one that pairs each column as early as
    it can on each side: where the order allows either, the 1st ``price``
    pairs with the 1st, which is the rule ADR-0030 had before order was read.
    No choice made while the table is walked gives that on both sides, so each
    pair is moved after: to the earliest column of its name after the pair
    before it, which keeps the subsequence as long and in order.

    The shared prefix and suffix pair without the table, since most pairs of
    files share most of their headers. The table is quadratic in what is left:
    1,000 columns a side that share none of their order is a million steps,
    paid once per comparison and not per row.
    """
    end = min(len(left), len(right))
    start = next((n for n in range(end) if left[n] != right[n]), end)
    tail = next((n for n in range(end - start) if left[-1 - n] != right[-1 - n]), end - start)
    middle_left, middle_right = left[start : len(left) - tail], right[start : len(right) - tail]
    # ``longest[i][j]``: the answer's length for ``middle_left[i:]`` and ``middle_right[j:]``.
    longest = [[0] * (len(middle_right) + 1) for _ in range(len(middle_left) + 1)]
    for i in range(len(middle_left) - 1, -1, -1):
        below, here = longest[i + 1], longest[i]
        for j in range(len(middle_right) - 1, -1, -1):
            here[j] = (
                below[j + 1] + 1
                if middle_left[i] == middle_right[j]
                else max(below[j], here[j + 1])
            )
    found = [(n, n) for n in range(start)]
    i = j = 0
    while i < len(middle_left) and j < len(middle_right):
        if middle_left[i] == middle_right[j] and longest[i][j] == longest[i + 1][j + 1] + 1:
            found.append((start + i, start + j))
            i, j = i + 1, j + 1
        elif longest[i + 1][j] >= longest[i][j + 1]:
            i += 1
        else:
            j += 1
    found += [(len(left) - tail + n, len(right) - tail + n) for n in range(tail)]
    matched: dict[int, int] = {}
    before_left = before_right = -1
    for left_index, right_index in found:
        name = left[left_index]
        before_left = next(n for n in range(before_left + 1, left_index + 1) if left[n] == name)
        before_right = next(n for n in range(before_right + 1, right_index + 1) if right[n] == name)
        matched[before_left] = before_right
    return matched


_Slot = tuple[int | None, int | None]
"""One place in the layout: the left column there, the right column there, or one and a blank."""

_FRONT = -1
"""Where a right-only column goes when no column before it made the layout."""


def _slots(left_width: int, right_width: int, pairs: dict[int, int]) -> list[_Slot]:
    """The layout: the left file's columns in order, with the right-only ones woven in.

    A right-only column belongs after whichever column came before it on the
    right. Walking the right file once and carrying the last column that did
    reach the layout does that walk-back for free: a run of right-only columns
    shares the anchor its first one found, and keeps its own order behind it.
    """
    at_slot = {right_index: left_index for left_index, right_index in pairs.items()}
    trailing: dict[int, list[int]] = {}
    anchor = _FRONT
    for right_index in range(right_width):
        if right_index in at_slot:
            anchor = at_slot[right_index]
        else:
            trailing.setdefault(anchor, []).append(right_index)
    slots: list[_Slot] = [(None, right_index) for right_index in trailing.get(_FRONT, ())]
    for left_index in range(left_width):
        slots.append((left_index, pairs.get(left_index)))
        slots.extend((None, right_index) for right_index in trailing.get(left_index, ()))
    return slots


def _keys(names: Sequence[str]) -> list[str]:
    """A key per slot, unique across the layout.

    The key is what the profile, the pins, the widths and the filters address a
    column by, so ``price`` cannot mean three things. A name the file uses once
    is its own key; a name it uses more than once numbers every column sharing
    it in the order they appear — ``price_1``, ``price_2``, ``price_3`` — and a
    blank header is a name like any other, so it is numbered too. What the grid
    draws is untouched: the user sees three columns called ``price``, which is
    what their file says.

    Duplicates are counted by the folding that pairs them, since that is what
    makes two headers one column's name twice.
    """
    duplicated = {name for name, count in Counter(map(_folded, names)).items() if count > 1}
    # A loop and not a comprehension because both counters are running state:
    # a column's key depends on the ones named before it.
    nth: Counter[str] = Counter()
    taken: set[str] = set()
    keys = []
    for name in names:
        folded = _folded(name)
        nth[folded] += 1
        keys.append(_unique(f"{name}_{nth[folded]}" if folded in duplicated else name, taken))
    return keys


def _names(left: Sequence[str], right: Sequence[str], slot: _Slot) -> tuple[str | None, str | None]:
    """The header each side has in this slot, or nothing where that side has no column."""
    left_index, right_index = slot
    return (
        left[left_index] if left_index is not None else None,
        right[right_index] if right_index is not None else None,
    )


def _column(
    left: Sequence[str],
    right: Sequence[str],
    slot: _Slot,
    key: str,
    profile: Profile,
    unreadable: tuple[Mapping[int, str], Mapping[int, str]],
) -> AlignedColumn:
    """One slot of the layout, read back into the column the rest of the engine addresses."""
    left_index, right_index = slot
    on_left, on_right = unreadable
    left_name, right_name = _names(left, right, slot)
    return AlignedColumn(
        key=key,
        left_index=left_index,
        right_index=right_index,
        left_name=left_name,
        right_name=right_name,
        status=ADDED if left_name is None else REMOVED if right_name is None else UNCHANGED,
        # By key, as a key column is and as the header's toggle is: the
        # right file's header naming an ignored column is not the user
        # ignoring the column the left file calls something else.
        ignored=key in profile.ignored_columns,
        left_unreadable=None if left_index is None else on_left.get(left_index),
        right_unreadable=None if right_index is None else on_right.get(right_index),
    )


def _folded(name: str) -> str:
    """The name two columns have to share to be the same column."""
    return name.strip().casefold()


def _printed(left_name: str | None, right_name: str | None) -> str:
    """The one header that stands for a slot, for a reader and for a key.

    The left file is the one being read (ADR-0007), so it names the slot
    wherever it has a column; a right-only slot has only its own name to give.
    """
    return left_name if left_name is not None else str(right_name)


def _unique(name: str, taken: set[str]) -> str:
    """The last guard on uniqueness: a file whose own header is ``price_1``.

    Numbering the duplicates is what keys same-named columns apart; this is only
    for the name a file already spells the way the numbering would.
    """
    key = name
    nth = 2
    while key in taken:
        key = f"{name} ({nth})"
        nth += 1
    taken.add(key)
    return key
