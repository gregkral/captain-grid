"""The step through a [[filter]]'s [[filter match]]es: ``viewer/match`` and ``match`` (ADR-0113).

Asked through the protocol, as the tab asks: a position in the lens's
coordinates, a column slot or none, a direction and the slots the grid shows,
in screen order. The answer is the next *stop* — a shown cell with at least one
match, in a row the filter lets through — and whether one more stop follows.

What is held is what the tab cannot check for itself: that the engine finds the
cells by the rule the webview lights them by, far past the rows the webview
holds, in the order the user reads them.
"""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import polars as pl
import pytest

from captain_grid_engine import cache, protocol


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No typed parquet outlives a test, so each one converts from scratch."""
    cache.discard()
    yield
    cache.discard()


class Session:
    """A protocol session that answers each request at once, on this thread."""

    def __init__(self) -> None:
        self.lines: list[str] = []
        self.session = protocol.Session(self.lines.append)
        self.call("initialize")

    def call(self, method: str, **params: Any) -> dict[str, Any]:
        """One request in; its response out."""
        before = len(self.lines)
        request = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
        self.session.handle(json.dumps(request))
        (answer,) = [message for message in map(json.loads, self.lines[before:]) if "id" in message]
        return answer

    def result(self, method: str, **params: Any) -> Any:
        answer = self.call(method, **params)
        assert "result" in answer, answer
        return answer["result"]


def term(text: str) -> dict[str, Any]:
    return {"kind": "term", "text": text}


def condition(column: str, op: str, value: Any) -> dict[str, Any]:
    return {"kind": "condition", "column": column, "op": op, "value": value}


def both(*of: dict[str, Any]) -> dict[str, Any]:
    return {"kind": "and", "of": list(of)}


def either(*of: dict[str, Any]) -> dict[str, Any]:
    return {"kind": "or", "of": list(of)}


def negated(of: dict[str, Any]) -> dict[str, Any]:
    return {"kind": "not", "of": of}


# --- a viewer -----------------------------------------------------------------


def viewer(tmp_path: Path, frame: pl.DataFrame) -> Session:
    path = tmp_path / "viewed.parquet"
    frame.write_parquet(path)
    session = Session()
    session.result("viewer/open", path=str(path))
    return session


PEOPLE = pl.DataFrame(
    {
        "name": ["Harrow Road", "new york", "Atlanta", "York Lane", None],
        "city": ["york", "Leeds", "York", "Bath", "york"],
        "qty": pl.Series([100123, 7, 1200, 3, None], dtype=pl.Int64),
    }
)
"""Five rows: ``york`` in the name or the city of four, a grouped number in the third column."""


def stops(
    session: Session,
    tree: dict[str, Any],
    shown: list[str],
    direction: str = "next",
    sort: list[dict[str, str]] | None = None,
) -> list[tuple[int, str]]:
    """Every stop, stepped one at a time from the edge, as the chevron steps."""
    lens = {"filter_tree": tree, "sort": sort or []}
    total = session.result("viewer/filter", lens=lens)["rows"]
    position, slot = (0, None) if direction == "next" else (total - 1, None)
    found: list[tuple[int, str]] = []
    while True:
        answer = session.result(
            "viewer/match",
            position=position,
            slot=slot,
            direction=direction,
            shown=shown,
            lens=lens,
        )
        stop = answer["stop"]
        if stop is None:
            assert not found or answer["more"] is False
            return found
        position, slot = stop["position"], stop["slot"]
        found.append((position, slot))


def test_a_term_stops_at_each_cell_that_holds_it_across_then_down(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    # Rows 0, 1, 2, 3, 4 hold york; the filter shows them as positions 0 to 4.
    assert stops(session, term("york"), ["0", "1", "2"]) == [
        (0, "1"),
        (1, "0"),
        (2, "1"),
        (3, "0"),
        (4, "1"),
    ]


SHARED = json.loads((Path(__file__).parent / "filter-matches.json").read_text(encoding="utf-8"))
"""The fixture ``matches.test.ts`` checks the webview's lighting against."""

_DTYPES = {"text": pl.String, "integer": pl.Int64, "float": pl.Float64}


def shared(tmp_path: Path) -> Session:
    """The shared fixture's table, open in a viewer."""
    columns = SHARED["columns"]
    frame = pl.DataFrame(
        SHARED["rows"],
        schema={column["name"]: _DTYPES[column["type"]] for column in columns},
        orient="row",
    )
    return viewer(tmp_path, frame)


def test_the_shared_fixture_draws_its_cells_as_the_grid_does(tmp_path: Path) -> None:
    session = shared(tmp_path)
    entries = session.result("viewer/window", start=0, count=100)["entries"]
    keys = [str(at) for at in range(len(SHARED["columns"]))]
    assert [[entry[key] for key in keys] for entry in entries] == SHARED["drawn"]


@pytest.mark.parametrize("asked", SHARED["filters"], ids=lambda asked: asked["about"])
def test_the_engine_stops_at_the_cells_the_shared_fixture_lights(
    tmp_path: Path, asked: dict[str, Any]
) -> None:
    session = shared(tmp_path)
    lens = {"filter_tree": asked["tree"]}
    session.result("viewer/filter", lens=lens)
    entries = session.result("viewer/window", start=0, count=100, lens=lens)["entries"]
    rows = [entry["row"] for entry in entries]
    assert rows == asked["passing"]
    keys = [str(at) for at in range(len(SHARED["columns"]))]
    found = stops(session, asked["tree"], keys)
    assert [[rows[position], slot] for position, slot in found] == asked["lit"]


def test_a_tilde_stops_only_in_its_own_column(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    # Rows 0, 2 and 4 hold york in the city; the filter shows them as positions 0 to 2.
    assert stops(session, condition("1", "~", "york"), ["0", "1", "2"]) == [
        (0, "1"),
        (1, "1"),
        (2, "1"),
    ]


def test_a_term_under_not_is_never_a_stop(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    # Rows 1 and 3 have no york in the city. The york under not lights nothing.
    tree = both(negated(condition("1", "~", "york")), either(term("new"), term("lane")))
    assert stops(session, tree, ["0", "1", "2"]) == [(0, "0"), (1, "0")]
    assert stops(session, negated(term("leeds")), ["0", "1", "2"]) == []


def test_a_condition_on_a_whole_value_is_never_a_stop(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    assert stops(session, condition("2", ">", 5), ["0", "1", "2"]) == []


def test_a_grouped_number_is_found_with_and_without_its_groups(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    assert stops(session, term("0,12"), ["0", "1", "2"]) == [(0, "2")]
    assert stops(session, term("0012"), ["0", "1", "2"]) == [(0, "2")]


def test_a_hidden_slot_is_never_a_stop(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    assert stops(session, term("york"), ["2", "0"]) == [(1, "0"), (3, "0")]


def test_a_column_hidden_after_a_step_is_no_longer_a_stop(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    assert stops(session, term("york"), ["0", "1", "2"])[0] == (0, "1")
    assert stops(session, term("york"), ["2", "0"]) == [(1, "0"), (3, "0")]
    assert stops(session, term("york"), ["1"]) == [(0, "1"), (2, "1"), (4, "1")]


def test_the_order_across_a_row_is_the_order_on_screen(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    tree = either(term("harrow"), term("york"))
    assert stops(session, tree, ["1", "0"]) == [
        (0, "1"),
        (0, "0"),
        (1, "0"),
        (2, "1"),
        (3, "0"),
        (4, "1"),
    ]


def test_previous_steps_the_same_stops_back_up(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    tree = either(term("harrow"), term("york"))
    assert stops(session, tree, ["0", "1"], direction="previous") == [
        (4, "1"),
        (3, "0"),
        (2, "1"),
        (1, "0"),
        (0, "1"),
        (0, "0"),
    ]


def test_more_says_whether_a_stop_follows_and_the_given_cell_is_not_one(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    lens = {"filter_tree": term("york")}
    session.result("viewer/filter", lens=lens)

    def ask(position: int, slot: str | None, direction: str) -> Any:
        return session.result(
            "viewer/match",
            position=position,
            slot=slot,
            direction=direction,
            shown=["0", "1", "2"],
            lens=lens,
        )

    assert ask(0, None, "next") == {"stop": {"position": 0, "slot": "1"}, "more": True}
    assert ask(3, "0", "next") == {"stop": {"position": 4, "slot": "1"}, "more": False}
    assert ask(4, "1", "next") == {"stop": None, "more": False}
    assert ask(1, "0", "previous") == {"stop": {"position": 0, "slot": "1"}, "more": False}
    assert ask(0, "1", "previous") == {"stop": None, "more": False}
    # From a cell with no match, and from past either end.
    assert ask(1, "2", "previous") == {"stop": {"position": 1, "slot": "0"}, "more": True}
    assert ask(-1, None, "next") == {"stop": {"position": 0, "slot": "1"}, "more": True}
    assert ask(5, None, "previous") == {"stop": {"position": 4, "slot": "1"}, "more": True}


def test_a_stop_is_a_position_in_the_lens_s_sort(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    by_name = [{"column": "0", "direction": "ascending"}]
    # By name, missing last: Atlanta (row 2), Harrow Road (row 0), then row 4.
    tree = either(term("atlanta"), term("harrow"))
    assert stops(session, tree, ["0", "1"], sort=by_name) == [(0, "0"), (1, "0")]


def test_a_stop_far_down_a_large_frame_is_one_step_away(tmp_path: Path) -> None:
    rows = 500_000
    names = pl.int_range(rows, eager=True).cast(pl.String)
    far = pl.DataFrame({"n": names, "note": pl.Series(["x"] * rows)})
    far = far.with_columns(
        pl.when(pl.int_range(pl.len()).is_in([3, 400_003]))
        .then(pl.lit("harrow"))
        .otherwise(pl.col("note"))
        .alias("note")
    )
    session = viewer(tmp_path, far)
    # Every row passes, and only two cells are lit: a = lights nothing.
    lens = {"filter_tree": either(term("harrow"), condition("1", "=", "x"))}
    assert session.result("viewer/filter", lens=lens) == {"rows": rows}
    answer = session.result(
        "viewer/match", position=3, slot="1", direction="next", shown=["0", "1"], lens=lens
    )
    assert answer == {"stop": {"position": 400_003, "slot": "1"}, "more": False}
    back = session.result(
        "viewer/match",
        position=400_003,
        slot="0",
        direction="previous",
        shown=["0", "1"],
        lens=lens,
    )
    assert back == {"stop": {"position": 3, "slot": "1"}, "more": False}


def test_without_a_filter_there_is_no_stop(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    answer = session.result(
        "viewer/match", position=0, slot=None, direction="next", shown=["0"], lens={}
    )
    assert answer == {"stop": None, "more": False}


def test_a_slot_not_shown_a_bad_direction_or_no_slot_is_refused(tmp_path: Path) -> None:
    session = viewer(tmp_path, PEOPLE)
    lens = {"filter_tree": term("york")}
    asked: dict[str, Any] = {"position": 0, "lens": lens}
    assert "error" in session.call("viewer/match", slot="1", direction="next", shown=["0"], **asked)
    assert "error" in session.call("viewer/match", slot=None, direction="up", shown=["0"], **asked)
    assert "error" in session.call("viewer/match", direction="next", shown=["0"], **asked)
    assert "error" in session.call(
        "viewer/match", slot=None, direction="next", shown=["9"], **asked
    )


# --- a comparison -------------------------------------------------------------

LEFT = """code,city,note
a,York,new york
b,Leeds,old
c,Bath,york lane
d,York,quiet
f,Hull,york gone
"""

RIGHT = """code,city,note
a,Leeds,new york
b,Leeds,old
c,Bath,lane
d,York,quiet
g,York,added
"""
"""Keyed on ``code``. ``f`` was removed and ``g`` added; ``a`` and ``c`` changed."""

EVERY_STATUS = ["changed", "added", "removed", "unchanged"]


def comparison(tmp_path: Path) -> tuple[Session, dict[str, str]]:
    """The pair open, and each column's key by its name."""
    (tmp_path / "left.csv").write_text(LEFT)
    (tmp_path / "right.csv").write_text(RIGHT)
    session = Session()
    opened = session.result(
        "open",
        left=str(tmp_path / "left.csv"),
        right=str(tmp_path / "right.csv"),
        profile={"key": ["code"], "origin": "chosen"},
    )
    return session, {column["name"]: column["key"] for column in opened["columns"]}


def paired_stops(
    session: Session, tree: dict[str, Any], shown: list[str], direction: str = "next"
) -> list[tuple[int, str, str]]:
    """Every stop of the whole comparison, stepped one at a time from the edge."""
    lens = {"statuses": EVERY_STATUS, "filter_tree": tree}
    session.result("filter", lens=lens)
    position = -1 if direction == "next" else 1_000
    side: str | None = None
    slot: str | None = None
    found: list[tuple[int, str, str]] = []
    while True:
        answer = session.result(
            "match",
            position=position,
            side=side,
            slot=slot,
            direction=direction,
            shown=shown,
            lens=lens,
        )
        stop = answer["stop"]
        if stop is None:
            return found
        position, side, slot = stop["position"], stop["side"], stop["slot"]
        found.append((position, side, slot))


def test_a_row_s_left_cells_come_before_its_right_cells(tmp_path: Path) -> None:
    session, key = comparison(tmp_path)
    shown = [key["code"], key["city"], key["note"]]
    # Rows: a, c, d, f (removed), g (added): the rows with york on a side.
    assert paired_stops(session, term("york"), shown) == [
        (0, "left", key["city"]),
        (0, "left", key["note"]),
        (0, "right", key["note"]),
        (1, "left", key["note"]),
        (2, "left", key["city"]),
        (2, "right", key["city"]),
        (3, "left", key["note"]),
        (4, "right", key["city"]),
    ]


def test_a_partner_the_filter_did_not_let_through_has_no_stops(tmp_path: Path) -> None:
    session, key = comparison(tmp_path)
    shown = [key["code"], key["city"], key["note"]]
    # Only c's left passes. Its right note holds "lane" too, but its right row has no york.
    tree = both(term("lane"), term("york"))
    assert paired_stops(session, tree, shown) == [(0, "left", key["note"])]


def test_a_tilde_and_a_hidden_slot_in_a_comparison(tmp_path: Path) -> None:
    session, key = comparison(tmp_path)
    tree = condition(key["city"], "~", "york")
    # Rows a, d and g: York in a city.
    assert paired_stops(session, tree, [key["note"], key["city"]]) == [
        (0, "left", key["city"]),
        (1, "left", key["city"]),
        (1, "right", key["city"]),
        (2, "right", key["city"]),
    ]
    assert paired_stops(session, tree, [key["note"]]) == []


def test_a_stop_far_down_a_large_comparison_is_one_step_away(tmp_path: Path) -> None:
    rows = 200_000
    side = pl.DataFrame({"code": pl.int_range(rows, eager=True), "note": ["x"] * rows})
    side.write_csv(tmp_path / "left.csv")
    side.with_columns(
        pl.when(pl.col("code") == 150_000).then(pl.lit("harrow")).otherwise("note").alias("note")
    ).write_csv(tmp_path / "right.csv")
    session = Session()
    opened = session.result(
        "open",
        left=str(tmp_path / "left.csv"),
        right=str(tmp_path / "right.csv"),
        profile={"key": ["code"], "origin": "chosen"},
    )
    shown = [column["key"] for column in opened["columns"]]
    # Every row passes, and only one cell is lit: a >= lights nothing.
    tree = either(term("harrow"), condition(shown[0], ">=", 0))
    lens = {"statuses": EVERY_STATUS, "filter_tree": tree}
    session.result("filter", lens=lens)
    answer = session.result(
        "match",
        position=0,
        side="left",
        slot=shown[0],
        direction="next",
        shown=shown,
        lens=lens,
    )
    assert answer == {
        "stop": {"position": 150_000, "side": "right", "slot": shown[1]},
        "more": False,
    }


def test_a_comparison_steps_back_up_and_says_when_no_stop_follows(tmp_path: Path) -> None:
    session, key = comparison(tmp_path)
    shown = [key["city"], key["note"]]
    assert paired_stops(session, term("new"), shown, direction="previous") == [
        (0, "right", key["note"]),
        (0, "left", key["note"]),
    ]
    lens = {"statuses": EVERY_STATUS, "filter_tree": term("new")}
    asked: dict[str, Any] = {"direction": "next", "shown": shown, "lens": lens}
    first = session.result("match", position=-1, side=None, slot=None, **asked)
    assert first == {"stop": {"position": 0, "side": "left", "slot": key["note"]}, "more": True}
    last = session.result("match", position=0, side="left", slot=key["note"], **asked)
    assert last == {"stop": {"position": 0, "side": "right", "slot": key["note"]}, "more": False}
    end = session.result("match", position=0, side="right", slot=key["note"], **asked)
    assert end == {"stop": None, "more": False}
    assert "error" in session.call("match", position=0, side=None, slot=key["note"], **asked)
    assert "error" in session.call("match", position=0, side="up", slot=None, **asked)
