"""A polars expression and the code that says it, built by the same calls.

What lets a [[viewer]]'s [[filter]] be copied as polars (viewer ticket 19): the engine builds
the expression it filters by out of these, so the code a user copies is not a
second account of the filter that could drift from the first, but the record
of how the one the engine runs was built. Each step names the polars function
or method it calls and hands it the same arguments; the expression is that
call, and the code is its spelling.

The code is laid out as a person would write it: on one line where it fits,
and otherwise a call's arguments one to a line, indented under it.
"""

import json
import operator
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal

import polars as pl
import polars.selectors as cs

WIDTH = 88
"""How wide a line of code may run before a call's arguments go one to a line."""

_OPERATORS: dict[str, Callable[[Any, Any], Any]] = {
    "==": operator.eq,
    "!=": operator.ne,
    ">": operator.gt,
    ">=": operator.ge,
    "<": operator.lt,
    "<=": operator.le,
}


@dataclass(frozen=True)
class Code:
    """Code for a value that is not an expression: a literal, or a name such as ``pl.String``."""

    text: str


@dataclass(frozen=True)
class Call:
    """``target.name(args)``, or ``module.name(args)`` without a target."""

    target: Spelled | None
    name: str
    args: tuple[Spelled, ...] = ()
    keywords: tuple[tuple[str, Spelled], ...] = ()
    module: Literal["pl", "cs"] = "pl"
    """What a call without a target is called on: ``pl``, or ``cs`` for ``polars.selectors``."""


@dataclass(frozen=True)
class Compared:
    """``left op right``, which a method called on it has to put in parentheses first."""

    left: Spelled
    op: str
    right: Spelled


Spelled = Code | Call | Compared
"""Code, as a tree the layout can break over lines."""


@dataclass(frozen=True)
class Said:
    """An expression, and the code that builds it."""

    expr: pl.Expr
    code: Spelled

    @staticmethod
    def col(*names: str) -> Said:
        """``pl.col`` of one or more columns, or ``cs.by_name`` where a name needs it (``col``)."""
        if not _read_as_pattern(names):
            return Said.fn("col", *names)
        return Said(_by_name(names), Call(None, "by_name", _codes(names), module="cs"))

    @staticmethod
    def fn(name: str, *args: object, **keywords: object) -> Said:
        """``pl.<name>(...)``: a polars function, over expressions, literals or ``Constant``s."""
        return Said(
            getattr(pl, name)(*_values(args), **_values(keywords)),
            Call(None, name, _codes(args), _keyword_codes(keywords)),
        )

    def call(self, path: str, *args: object, **keywords: object) -> Said:
        """``self.<path>(...)``, where ``path`` may pass through a namespace: ``"str.contains"``."""
        method: Any = self.expr
        for step in path.split("."):
            method = getattr(method, step)
        return Said(
            method(*_values(args), **_values(keywords)),
            Call(self.code, path, _codes(args), _keyword_codes(keywords)),
        )

    def compare(self, op: str, other: object) -> Said:
        """``self op other``, with ``op`` one of Python's comparisons: ``==``, ``!=``, ``>`` …"""
        (value,) = _values((other,))
        (code,) = _codes((other,))
        return Said(_OPERATORS[op](self.expr, value), Compared(self.code, op, code))


def col(*names: str) -> pl.Expr:
    """The columns called ``names``: use it, not ``pl.col``, for a name a file gives.

    ``pl.col`` reads a name that starts with ``^`` and ends with ``$`` as a
    pattern. It reads ``*`` as every column. So in a file with a column called
    ``^.*$``, ``pl.col("^.*$")`` is every column. ``cs.by_name`` reads each
    name as it is. Only such names get it, so the code a user copies says
    ``pl.col`` for the names that nearly every file has.
    """
    return _by_name(names) if _read_as_pattern(names) else pl.col(list(names))


def _read_as_pattern(names: tuple[str, ...]) -> bool:
    """Whether ``pl.col`` reads one of ``names`` as other than the one column of that name."""
    return any(name == "*" or (name.startswith("^") and name.endswith("$")) for name in names)


def _by_name(names: tuple[str, ...]) -> pl.Expr:
    return cs.by_name(*names).as_expr()


@dataclass(frozen=True)
class Constant:
    """A value that is not a literal Python spells by itself: a dtype, say, as ``pl.String``."""

    value: object
    code: str


STRING = Constant(pl.String, "pl.String")
"""The text dtype, which a cast to text is handed."""


def literal(value: object) -> str:
    """A Python literal for ``value``: a string in double quotes, as a formatter would write it.

    JSON's escapes are all Python's too, and nothing outside the first plane is
    escaped into surrogates, so any string reads back as itself. A string with
    a backslash in it — a pattern, mostly — is raw where it can be, so that
    ``a\\.b`` is not written ``a\\\\.b``.
    """
    if not isinstance(value, str):
        return repr(value)
    if "\\" in value and _RAW.fullmatch(value):
        return f'r"{value}"'
    return json.dumps(value, ensure_ascii=False)


_RAW = re.compile(r'(?:[^"\\\x00-\x1f\x7f]|\\[^\x00-\x1f\x7f])*')
"""A string a raw literal holds as it is: no quote, no control, every backslash escaping."""


def render(code: Spelled, indent: int = 0) -> str:
    """``code`` laid out from column ``indent``: on one line if it fits, else its calls broken.

    Only a call handed code of its own is broken, its arguments one to a line; a
    call on literals alone — a path, ``fill_null(False)``, ``not_()`` — stays on
    the line its target ends on, however long: on a line of its own it is no
    easier to read.
    """
    flat = _flat(code)
    if indent + len(flat) <= WIDTH or isinstance(code, Code):
        return flat
    if isinstance(code, Compared):
        return f"{render(code.left, indent)} {code.op} {render(code.right, indent)}"
    arguments = [*code.args, *(arg for _, arg in code.keywords)]
    if all(isinstance(arg, Code) for arg in arguments):
        return _head(code, indent) + flat[len(_head(code, None)) :]
    inner = " " * (indent + 4)
    lines = [f"{inner}{render(arg, indent + 4)}," for arg in code.args]
    lines += [f"{inner}{key}={render(arg, indent + 4)}," for key, arg in code.keywords]
    return _head(code, indent) + "\n" + "\n".join(lines) + "\n" + " " * indent + ")"


def modules(code: Spelled) -> set[str]:
    """Every module ``code`` calls a function of: what it needs imported."""
    if isinstance(code, Code):
        return set()
    if isinstance(code, Compared):
        return modules(code.left) | modules(code.right)
    called = {code.module} if code.target is None else modules(code.target)
    for arg in (*code.args, *(arg for _, arg in code.keywords)):
        called |= modules(arg)
    return called


def _flat(code: Spelled) -> str:
    if isinstance(code, Code):
        return code.text
    if isinstance(code, Compared):
        return f"{_flat(code.left)} {code.op} {_flat(code.right)}"
    args = [_flat(arg) for arg in code.args]
    args += [f"{key}={_flat(arg)}" for key, arg in code.keywords]
    return _head(code, None) + ", ".join(args) + ")"


def _head(code: Call, indent: int | None) -> str:
    """Everything up to and including the call's ``(``, its target laid out if ``indent`` is set."""
    if code.target is None:
        return f"{code.module}.{code.name}("
    target = _flat(code.target) if indent is None else render(code.target, indent)
    if isinstance(code.target, Compared):
        target = f"({target})"
    return f"{target}.{code.name}("


def _values(given: Any) -> Any:
    if isinstance(given, dict):
        return {key: _value(each) for key, each in given.items()}
    return [_value(each) for each in given]


def _value(given: object) -> object:
    if isinstance(given, Said):
        return given.expr
    if isinstance(given, Constant):
        return given.value
    return given


def _codes(given: tuple[object, ...]) -> tuple[Spelled, ...]:
    return tuple(_code(each) for each in given)


def _keyword_codes(given: dict[str, object]) -> tuple[tuple[str, Spelled], ...]:
    return tuple((key, _code(each)) for key, each in given.items())


def _code(given: object) -> Spelled:
    if isinstance(given, Said):
        return given.code
    if isinstance(given, Constant):
        return Code(given.code)
    return Code(literal(given))
