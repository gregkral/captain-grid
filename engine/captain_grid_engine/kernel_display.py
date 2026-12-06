"""Captain Grid's display hook in a notebook's kernel (ADR-0052).

Not part of the engine and never imported by it: the extension sends this
file's source to a Jupyter kernel, which runs it as a module of its own,
``_captain_grid_display``, in the user's Python. So it imports nothing but the
standard library, and it runs on whatever Python the kernel has.

It does four things, and each is cheap whatever the frame's size:

- **Answers one output type** for a polars or pandas DataFrame or Series,
  ``application/vnd.captain-grid.frame.v1+json``, beside every other formatter
  IPython has — Data Wrangler's among them — and never in place of one. The
  answer is an id, the session's id and the frame's shape.
- **Holds the frame it answered for**, the last ``KEPT`` of them, so the
  extension can later write exactly what was displayed to a parquet
  (``held``), whatever expression displayed it.
- **Is ``import captain_grid``.** Its one function, ``compare``, holds each
  frame that it gets. It keeps these frames in a store of their own, so frames
  that later cells display do not push them out. It makes each path absolute.
  Then it displays one output, ``application/vnd.captain-grid.compare.v1+json``,
  that asks the extension to open the comparison. It imports IPython's
  ``display`` only when a cell calls it. It writes nothing: the extension takes
  the snapshots from the held frames when the cell ends.
- **Never raises out of a formatter.** IPython lets a formatter's exception
  out of ``DisplayFormatter.format``, which would lose the cell's display
  altogether; so anything that goes wrong here answers nothing, and the output
  keeps every other type it had.

polars and pandas are looked up among the modules already imported, never
imported, as the snapshot's expression does (``snapshot.ts``): a program that
never loaded one cannot be displaying one of its frames.
"""

from __future__ import annotations

import collections
import os
import sys
import types
import uuid
from typing import Any

MIME = "application/vnd.captain-grid.frame.v1+json"

# The output type of a comparison that ``compare`` asks the extension to open.
COMPARE = "application/vnd.captain-grid.compare.v1+json"

# Which source this is, so an extension that has moved on replaces it rather
# than keeping a module from an older build in a long-running kernel.
VERSION = 4

# How many displayed frames the kernel keeps for their outputs. They stay alive
# until this many more have been displayed; IPython's own `Out` holds a bare
# name's result for longer than that anyway. ``compare`` keeps the same number
# of frames in a store of its own.
KEPT = 16

# This kernel session's id. A kernel restarted since an output was displayed
# has a new one, and so has lost the output's frame even where the id matches.
SESSION = uuid.uuid4().hex

# What an output's frame is, when the extension asks: still held, let go of
# because more than KEPT have been displayed since, or displayed by another
# session of the kernel.
HELD = "held"
GONE = "gone"
ENDED = "ended"

# The frames that the formatter displayed.
_held: collections.OrderedDict[str, object] = collections.OrderedDict()

# The frames that ``compare`` got. They are counted apart from ``_held``: if a
# later cell displays many frames, a comparison keeps its frames until the
# extension takes them. The output viewer's setting does not release them.
_compared: collections.OrderedDict[str, object] = collections.OrderedDict()


def kind(value: object) -> str | None:
    """Which of the four displayed types ``value`` is, or nothing."""
    pl = sys.modules.get("polars")
    if pl is not None:
        if isinstance(value, pl.DataFrame):
            return "polars.DataFrame"
        if isinstance(value, pl.Series):
            return "polars.Series"
    pd = sys.modules.get("pandas")
    if pd is not None:
        if isinstance(value, pd.DataFrame):
            return "pandas.DataFrame"
        if isinstance(value, pd.Series):
            return "pandas.Series"
    return None


def _shape(value: Any, of: str) -> tuple[int, int]:
    """Rows and columns, without touching a value: every one of these knows its own."""
    if of.endswith("Series"):
        return len(value), 1
    rows, columns = value.shape
    return int(rows), int(columns)


def _hold(value: object, store: collections.OrderedDict[str, object]) -> str:
    """Hold ``value`` in ``store`` under a new id. Let go of the oldest past ``KEPT``."""
    key = uuid.uuid4().hex
    store[key] = value
    while len(store) > KEPT:
        store.popitem(last=False)
    return key


def formatted(value: object, count: int | None = None) -> dict[str, object] | None:
    """What the output carries for ``value``: nothing for anything else, or if anything fails."""
    try:
        of = kind(value)
        if of is None:
            return None
        rows, columns = _shape(value, of)
        return {
            "id": _hold(value, _held),
            "session": SESSION,
            "kind": of,
            "rows": rows,
            "columns": columns,
            "count": count,
        }
    except Exception:
        return None


def state(key: str, session: str) -> str:
    """Whether the output ``key``, displayed in ``session``, still has its frame here."""
    if session != SESSION:
        return ENDED
    return HELD if key in _held or key in _compared else GONE


def held(key: str, session: str) -> Any:
    """
    The frame the output ``key`` displayed, as the snapshot writes it: a pandas
    Series as a one-column frame, since the snapshot writes pandas frames only.
    """
    if state(key, session) != HELD:
        raise LookupError("this output's frame is no longer held by the kernel")
    value: Any = _held[key] if key in _held else _compared[key]
    if kind(value) == "pandas.Series":
        return value.to_frame()
    return value


class Formatter:
    """
    The formatter IPython calls for Captain Grid's output type.

    Duck-typed rather than a subclass of IPython's ``BaseFormatter``, so this
    module imports nothing of IPython's. ``DisplayFormatter.format`` calls it,
    and asks ``lookup`` only of an object whose own ``_repr_mimebundle_``
    already answered this type, which none of these do.
    """

    format_type = MIME
    enabled = True

    def __init__(self, shell: object) -> None:
        self._shell = shell

    def __call__(self, value: object) -> dict[str, object] | None:
        try:
            count = getattr(self._shell, "execution_count", None)
            return formatted(value, count if isinstance(count, int) else None)
        except Exception:
            return None

    def lookup(self, value: object) -> object:
        raise KeyError(type(value))


def _comparable(value: object) -> str | None:
    """Which kind of frame ``compare`` takes ``value`` as: a displayed kind, or a LazyFrame."""
    of = kind(value)
    if of is not None:
        return of
    pl = sys.modules.get("polars")
    if pl is not None and isinstance(value, pl.LazyFrame):
        return "polars.LazyFrame"
    return None


def _named(value: object, caller: Any) -> str | None:
    """
    The caller's variable that *is* ``value``, its locals before its globals, or
    nothing. IPython's own names (``_``, ``_7``, ``Out``'s) start with ``_``,
    and are not the user's.
    """
    for scope in (caller.f_locals, caller.f_globals):
        for name, one in list(scope.items()):
            if one is value and not name.startswith("_"):
                return name
    return None


def _file(value: object) -> str | None:
    """
    The absolute path of ``value``, a ``str`` or a ``pathlib.Path``. A relative
    path is made absolute against the kernel's working folder. A value that is
    not a path gives nothing. Raises ``FileNotFoundError`` if no file is at the
    path, and ``IsADirectoryError`` if a folder is at it.
    """
    if not isinstance(value, (str, os.PathLike)):
        return None
    path = os.path.abspath(os.fspath(value))
    if not isinstance(path, str):
        return None
    if os.path.isdir(path):
        raise IsADirectoryError(f"captain_grid.compare takes a file, but {path} is a folder.")
    if not os.path.exists(path):
        raise FileNotFoundError(f"captain_grid.compare found no file at {path}.")
    return path


def compare(left: object, right: object) -> None:
    """
    Open a comparison in a Captain Grid tab, ``left`` on the left.

    Each of ``left`` and ``right`` is a polars DataFrame, Series or LazyFrame,
    a pandas DataFrame or Series, or a path to a file (a ``str`` or a
    ``pathlib.Path``, relative to the kernel's working folder). Each frame side
    is a snapshot of the frame that you give. Captain Grid takes it when the
    cell ends, so later cells do not change it. A change that the same cell
    makes to the frame in place, after the call, shows in the snapshot. The
    variable that is the frame names the side. A LazyFrame is collected. A
    file side is the file, as in any comparison. Works in a notebook whose
    kernel runs on this machine. Returns nothing.
    """
    caller = sys._getframe(1)
    kinds: list[tuple[str, str]] = []
    for value in (left, right):
        of = _comparable(value)
        if of is not None:
            kinds.append(("frame", of))
            continue
        path = _file(value)
        if path is None:
            raise TypeError(
                "captain_grid.compare takes a polars DataFrame, Series or LazyFrame, "
                "a pandas DataFrame or Series, or a path to a file, "
                f"but got a {type(value).__name__}."
            )
        kinds.append(("path", path))
    sides: dict[str, dict[str, object]] = {}
    titles: dict[str, str] = {}
    for side, value, (what, of) in zip(("left", "right"), (left, right), kinds, strict=True):
        if what == "path":
            sides[side] = {"path": of}
            titles[side] = os.path.basename(of)
            continue
        name = _named(value, caller)
        sides[side] = {"frame": _hold(value, _compared), "kind": of, "name": name}
        titles[side] = name or side
    count = getattr(_shell, "execution_count", None)
    said = {
        "id": uuid.uuid4().hex,
        "session": SESSION,
        "count": count if isinstance(count, int) else None,
        **sides,
    }
    # The plain-text line, for a front end that does not draw the compare type.
    # The source of these words is ``COMPARE_OUTPUT.line`` in ``messages.ts``.
    # ``kernel-display.test.ts`` checks that the two lines agree.
    line = f"Compared {titles['left']} with {titles['right']}."
    from IPython.display import display  # ty: ignore[unresolved-import]

    display({COMPARE: said, "text/plain": line}, raw=True)


# The shell the hook was installed in, whose count a comparison carries.
_shell: Any = None

# What ``import captain_grid`` finds: ``compare`` alone, so the user's
# completions and ``help`` show nothing of the hook's own.
captain_grid = types.ModuleType("captain_grid", "Captain Grid, from a notebook's kernel.")
captain_grid.compare = compare  # ty: ignore[unresolved-attribute]


def install(shell: Any, frames: bool = True) -> str:
    """
    Register ``captain_grid`` among the kernel's modules. With ``frames``, put
    the frame formatter among the formatters of ``shell``, over an earlier one
    of Captain Grid. Without ``frames`` (``captainGrid.notebook.output`` off),
    take the formatter out and release the displayed frames. Outputs already
    displayed keep what they carry. The frames that ``compare`` got stay
    held, because ``compare`` works with the setting off. Return the session's id.
    """
    global _shell
    _shell = shell
    sys.modules["captain_grid"] = captain_grid
    if frames:
        shell.display_formatter.formatters[MIME] = Formatter(shell)
    else:
        shell.display_formatter.formatters.pop(MIME, None)
        _held.clear()
    return SESSION
