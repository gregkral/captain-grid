"""A viewer's filter copied as polars code (viewer ticket 19, ADR-0040).

The code is what the engine runs, said: ``pl.scan_parquet`` of the parquet the
viewer scans and ``.filter`` of the expression it filters by, collected and
printed so a debug console shows the rows. What is held is
that running the code lets through the rows the viewer does, for every kind of
node the filter bar writes, over a parquet and a csv; and that it reads as a
person would write it.
"""

import ast
import datetime as dt
import json
from collections.abc import Iterator
from pathlib import Path

import polars as pl
import pytest
from polars.testing import assert_frame_equal

from captain_grid_engine import cache, said
from captain_grid_engine.filtering import And, Condition, Node, Not, Or, Term
from captain_grid_engine.reader import read_typed
from captain_grid_engine.viewer import ROW, View

NAME, QTY, PRICE, DAY, AT, DONE, TAGS, ZONED, KIND, STARTS, LAPSE = (str(at) for at in range(11))


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """No typed parquet outlives a test, so each one converts from scratch."""
    cache.discard()
    yield
    cache.discard()


def orders(tmp_path: Path) -> View:
    """Five rows, a column of each type the filter reads, the last row all missing."""
    path = tmp_path / "orders.parquet"
    pl.DataFrame(
        {
            "name": ["Harrow Road", "new york", "Atlanta", "harrow road", None],
            "qty": pl.Series([12, 7, 199, 3, None], dtype=pl.Int64),
            "price": [1.5, 2.25, 12.0, None, None],
            "day": [dt.date(2025, 12, 9), dt.date(2024, 1, 2), None, dt.date(2025, 12, 10), None],
            "at": pl.Series(
                [
                    dt.datetime(2025, 12, 9, 8, 30),
                    dt.datetime(2025, 12, 9, 23, 59, 59),
                    dt.datetime(2020, 1, 1),
                    None,
                    None,
                ],
                dtype=pl.Datetime("ms"),
            ),
            "done": [True, False, None, True, None],
            "tags": [["green", "rose"], ["orange"], [], ["Fillet"], None],
            "zoned": pl.Series(
                [dt.datetime(2025, 12, 9, 23, 30), None, None, None, None],
                dtype=pl.Datetime("us", "UTC"),
            ).dt.convert_time_zone("Asia/Singapore"),
            "kind": pl.Series(["a", "b", "a", "b", None], dtype=pl.Categorical),
            "starts": [dt.time(8), dt.time(9), None, None, None],
            "lapse": [dt.timedelta(days=1), None, dt.timedelta(hours=2), None, None],
        }
    ).write_parquet(path)
    return View(read_typed(path))


def ran(code: str) -> pl.DataFrame:
    """What the copied code lets through, run as a person would paste it: the frame it prints."""
    module = ast.parse(code)
    last = module.body.pop()
    assert isinstance(last, ast.Expr), "the code ends in printing the frame"
    assert isinstance(last.value, ast.Call), "the code ends in printing the frame"
    assert isinstance(last.value.func, ast.Name), "the code ends in printing the frame"
    assert last.value.func.id == "print", "the code ends in printing the frame"
    (printed,) = last.value.args
    scope: dict[str, object] = {}
    exec(compile(module, "<copied>", "exec"), scope)
    frame = eval(compile(ast.Expression(printed), "<copied>", "eval"), scope)
    assert isinstance(frame, pl.DataFrame)
    return frame


def viewed(opened: View, filter: Node) -> pl.DataFrame:
    """The source's rows the viewer lets through, in the source's order."""
    rows = [entry[ROW] for entry in json.loads(opened.window(0, 1_000, (), filter).to_json())]
    return opened.table.frame.collect()[rows]


def typed(path: Path) -> str:
    """``path`` as a person types it into Python: raw where it has a backslash, as on Windows."""
    return f'r"{path}"' if "\\" in str(path) else f'"{path}"'


TREES: list[Node] = [
    Term("harrow"),
    Term("99"),
    Term("2025-12"),
    Term("fillet"),
    Term("true"),
    Term("p1d"),
    Term("08:00"),
    Term("nothing like it"),
    Term('a "quoted" \\ back.slash'),
    Term("2.25"),
    Term("(x) [y] {z} ^$ | +? * #&-~"),
    Condition(NAME, "=", "harrow road"),
    Condition(NAME, "~", "HARROW"),
    Condition(QTY, ">", 7),
    Condition(QTY, "<=", 7.5),
    Condition(QTY, "~", "99"),
    Condition(QTY, "~", "letters"),
    Condition(PRICE, "!=", 1.5),
    Condition(DAY, ">=", "2025-12-09"),
    Condition(AT, "=", "2025-12-09"),
    Condition(AT, "<", "2025-12-09T08:30:00.5"),
    Condition(AT, "=", "2025-12-09T08:30:00"),
    Condition(ZONED, "=", "2025-12-10"),
    Condition(ZONED, ">", "2025-12-10T07:00:00"),
    Condition(DONE, "=", True),
    Condition(DONE, "!=", False),
    Condition(TAGS, "~", "rose"),
    Condition(TAGS, "=", None),
    Condition(KIND, "=", "a"),
    Condition(STARTS, "!=", None),
    Condition(LAPSE, "~", "2h"),
    Not(Condition(PRICE, "<", 100)),
    Not(Term("harrow")),
    Not(Not(Condition(DONE, "!=", False))),
    Not(And((Condition(QTY, ">", 5), Term("york")))),
    Or((Term("york"), And((Condition(QTY, ">", 5), Not(Term("atlanta")))))),
    And((Term("harrow"), Condition(DAY, ">", "2025-12-09"))),
]


@pytest.mark.parametrize("tree", TREES, ids=repr)
def test_the_code_lets_through_the_rows_the_viewer_does(tmp_path: Path, tree: Node) -> None:
    opened = orders(tmp_path)
    assert_frame_equal(ran(opened.polars(tree)), viewed(opened, tree))


def test_a_csv_s_code_scans_the_typed_parquet_the_viewer_reads(tmp_path: Path) -> None:
    path = tmp_path / "orders.csv"
    path.write_text("name,qty,day\nHarrow,12,2025-12-09\nYork,7,2024-01-02\n")
    opened = View(read_typed(path))
    tree = Or((Term("york"), Condition("1", ">", 10)))
    code = opened.polars(tree)
    assert "# orders.csv, as Captain Grid read it into its cache\n" in code
    assert opened.table.parquet is not None
    assert f"pl.scan_parquet({typed(opened.table.parquet)})" in code
    assert_frame_equal(ran(code), viewed(opened, tree))


@pytest.mark.parametrize(
    "tree",
    [Term("2000"), Condition("1", "=", "y"), Condition("2", "~", "r")],
    ids=repr,
)
def test_the_code_names_a_column_called_like_a_pattern_as_that_one_column(
    tmp_path: Path, tree: Node
) -> None:
    """``pl.col("^.*$")`` is every column, and ``pl.col("*")`` too: such a name is said by name."""
    path = tmp_path / "patterns.csv"
    path.write_text("code,^.*$,*\na,x2000,p\nb,y,q2000\nc,z,r\n")
    opened = View(read_typed(path))
    code = opened.polars(tree)
    assert "import polars.selectors as cs\n" in code
    assert 'pl.col("^.*$")' not in code
    assert 'pl.col("*")' not in code
    assert_frame_equal(ran(code), viewed(opened, tree))


def test_the_code_imports_the_selectors_only_where_it_uses_them(tmp_path: Path) -> None:
    assert "selectors" not in orders(tmp_path).polars(Term("harrow"))


def test_the_code_reads_as_a_person_would_write_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # However long the test's temporary path.
    monkeypatch.setattr(said, "WIDTH", 1_000)
    opened = orders(tmp_path)
    source = typed(tmp_path / "orders.parquet")
    assert opened.polars(Condition(QTY, ">", 7)) == (
        "import polars as pl\n\n"
        "print(\n"
        f'    pl.scan_parquet({source}).filter(pl.col("qty") > 7).collect()\n'
        ")\n"
    )


def test_a_long_filter_is_printed_with_its_call_broken_inside_the_print(tmp_path: Path) -> None:
    code = orders(tmp_path).polars(
        And((Condition(NAME, "~", "harrow road"), Condition(DAY, ">", "2025-12-09")))
    )
    lines = code.splitlines()
    assert lines[2] == "print("
    assert lines[3].startswith("    pl.scan_parquet(")
    assert lines[3].endswith(".filter(")
    assert lines[4] == "        pl.all_horizontal("
    assert lines[-2:] == ["    ).collect()", ")"]


def test_a_search_term_asks_the_columns_drawn_alike_together(tmp_path: Path) -> None:
    code = orders(tmp_path).polars(Term("harrow"))
    assert 'pl.col("name", "kind").cast(pl.String).str.contains("(?i)harrow")' in code
    assert 'pl.col("tags")' in code
    assert '"qty"' not in code


def test_a_search_term_is_written_as_typed_where_it_has_nothing_special(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert '.str.contains("(?i)new york")' in opened.polars(Term("new york"))
    assert '.str.contains(r"(?i)2\\.25")' in opened.polars(Term("2.25"))


def test_only_what_is_under_a_not_fills_in_the_missing(tmp_path: Path) -> None:
    opened = orders(tmp_path)
    assert "fill_null" not in opened.polars(Or((Term("york"), Condition(QTY, ">", 5))))
    assert '(pl.col("price") < 100).fill_null(False).not_()' in opened.polars(
        Not(Condition(PRICE, "<", 100))
    )


def test_a_long_filter_is_broken_over_lines(tmp_path: Path) -> None:
    code = orders(tmp_path).polars(
        And(
            (
                Condition(NAME, "~", "harrow road"),
                Condition(DAY, ">", "2025-12-09"),
                Condition(QTY, "!=", None),
            )
        )
    )
    # The scan's path is as long as the test's temporary directory makes it.
    assert all(len(line) <= said.WIDTH for line in code.splitlines()[4:])
    assert "pl.all_horizontal(\n" in code


def test_a_path_polars_would_glob_is_taken_as_it_is(tmp_path: Path) -> None:
    path = tmp_path / "orders[1].parquet"
    pl.DataFrame({"name": ["harrow"]}).write_parquet(path)
    opened = View(read_typed(path))
    code = opened.polars(Term("harrow"))
    assert "glob=False" in code
    assert_frame_equal(ran(code), viewed(opened, Term("harrow")))


@pytest.mark.parametrize("names", [["city"], ["city", "street"]])
def test_a_term_over_one_group_of_columns_runs(tmp_path: Path, names: list[str]) -> None:
    path = tmp_path / "places.parquet"
    pl.DataFrame({name: ["harrow", "york"] for name in names}).write_parquet(path)
    opened = View(read_typed(path))
    assert_frame_equal(ran(opened.polars(Term("york"))), viewed(opened, Term("york")))


def test_a_condition_that_does_not_fit_is_refused(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="needs a number or date column"):
        orders(tmp_path).polars(Condition(NAME, ">", "b"))
