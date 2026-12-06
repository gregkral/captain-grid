"""Each polars ``join`` and ``group_by`` in the engine states its row order.

Polars 2 makes the streaming engine the default, and the streaming engine keeps
no row order for a ``join`` or a ``group_by`` that does not ask for it. A step
that reads the rows in order after such a call would then give a wrong result
with no error. So each call says ``maintain_order=``. It gives the order that
the call needs, or ``"none"`` / ``False`` where nothing reads the order. Then a
reader knows that someone checked the call.
"""

import ast
from pathlib import Path

ENGINE = Path(__file__).resolve().parent.parent / "captain_grid_engine"

_POLARS_JOIN = frozenset({"on", "left_on", "right_on", "how"})
"""The keywords that only a polars join takes: ``str.join`` and a thread's ``join`` take none.

A polars join with ``on`` as its second positional argument is found too: the
other two take one argument at most.
"""


def unordered(source: str) -> list[int]:
    """The line of each polars ``join`` or ``group_by`` in ``source`` with no ``maintain_order``."""
    return [
        node.lineno
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and (
            node.func.attr == "group_by"
            or (
                node.func.attr == "join"
                and (len(node.args) > 1 or any(k.arg in _POLARS_JOIN for k in node.keywords))
            )
        )
        and not any(k.arg == "maintain_order" for k in node.keywords)
    ]


def test_each_join_and_group_by_in_the_engine_states_its_row_order() -> None:
    found = [
        f"{module.relative_to(ENGINE)}:{line}"
        for module in sorted(ENGINE.rglob("*.py"))
        for line in unordered(module.read_text(encoding="utf-8"))
    ]
    assert not found, "These calls do not state maintain_order=: " + ", ".join(found)


def test_the_check_rejects_a_polars_join_or_group_by_with_no_order() -> None:
    assert unordered('left.join(right, on="k", how="left")') == [1]
    assert unordered('left.join(right, left_on="a", right_on="b")') == [1]
    assert unordered('left.join(right, "k")') == [1]
    assert unordered('frame.group_by("k").len()') == [1]


def test_the_check_keeps_a_call_that_states_its_order() -> None:
    assert unordered('left.join(right, on="k", how="left", maintain_order="left")') == []
    assert unordered('left.join(right, on="k", how="semi", maintain_order="none")') == []
    assert unordered('frame.group_by("k", maintain_order=False).len()') == []


def test_the_check_ignores_a_text_join_and_a_thread_join() -> None:
    assert unordered('", ".join(parts)') == []
    assert unordered("separator.join(parts)") == []
    assert unordered("self._thread.join()") == []
    assert unordered("thread.join(timeout=1)") == []
