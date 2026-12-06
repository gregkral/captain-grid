"""Captain Grid's display hook, as a notebook's kernel runs it (ADR-0052).

The extension sends `kernel_display.py`'s source to the kernel and runs it as a
module of its own, so that is how these tests load it: from the source text,
into a fresh module, with nothing of the engine's package around it. The
shell is a stand-in with IPython's one attribute the hook touches — the
formatters are a plain dict there too — and each test asks what IPython asks:
call the formatter with the displayed value.
"""

import sys
import types
from pathlib import Path
from typing import Any

import polars as pl
import pytest

SOURCE = Path(__file__).parents[1] / "captain_grid_engine" / "kernel_display.py"
MIME = "application/vnd.captain-grid.frame.v1+json"


class Shell:
    """The part of an IPython shell the hook reads: its formatters and its count."""

    def __init__(self) -> None:
        self.display_formatter = types.SimpleNamespace(formatters={"text/plain": object()})
        self.execution_count = 7


def loaded() -> Any:
    """The hook as the kernel has it: the source run in a module of its own."""
    module = types.ModuleType("_captain_grid_display")
    exec(compile(SOURCE.read_text(), "_captain_grid_display", "exec"), module.__dict__)
    return module


def displayed(module: Any, value: object) -> Any:
    """What the output carries for `value`, once the hook is installed in a shell."""
    shell = Shell()
    module.install(shell)
    return shell.display_formatter.formatters[MIME](value)


def test_a_polars_frame_is_answered_with_its_shape_and_count_and_held() -> None:
    module = loaded()
    frame = pl.DataFrame({"a": [1, 2, 3], "b": ["x", "y", "z"]})
    said = displayed(module, frame)
    assert said["kind"] == "polars.DataFrame"
    assert (said["rows"], said["columns"]) == (3, 2)
    assert said["count"] == 7
    assert said["session"] == module.SESSION
    assert module.held(said["id"], said["session"]) is frame


def test_a_polars_series_is_one_column() -> None:
    said = displayed(loaded(), pl.Series("s", [1, 2]))
    assert (said["kind"], said["rows"], said["columns"]) == ("polars.Series", 2, 1)


def test_anything_else_is_answered_with_nothing() -> None:
    module = loaded()
    for value in (3, "df", [1, 2], {"a": 1}, pl.LazyFrame({"a": [1]})):
        assert displayed(module, value) is None


def test_a_frame_that_cannot_say_its_shape_answers_nothing_rather_than_raising() -> None:
    class Broken(pl.DataFrame):
        @property
        def shape(self) -> tuple[int, int]:
            raise RuntimeError("no")

    assert displayed(loaded(), Broken({"a": [1]})) is None


def test_the_last_sixteen_are_held_and_an_older_one_is_gone() -> None:
    module = loaded()
    ids = [displayed(module, pl.DataFrame({"a": [n]}))["id"] for n in range(17)]
    assert module.state(ids[0], module.SESSION) == module.GONE
    assert all(module.state(one, module.SESSION) == module.HELD for one in ids[1:])
    with pytest.raises(LookupError, match="no longer held"):
        module.held(ids[0], module.SESSION)


def test_another_session_has_ended_even_where_the_id_matches() -> None:
    module = loaded()
    said = displayed(module, pl.DataFrame({"a": [1]}))
    assert module.state(said["id"], "an older session") == module.ENDED
    with pytest.raises(LookupError):
        module.held(said["id"], "an older session")


def test_installing_twice_is_one_formatter_and_without_frames_leaves_the_others() -> None:
    module = loaded()
    shell = Shell()
    module.install(shell)
    module.install(shell)
    assert [one for one in shell.display_formatter.formatters if one == MIME] == [MIME]
    module.install(shell, False)
    assert list(shell.display_formatter.formatters) == ["text/plain"]
    # `captainGrid.notebook.output` adds or removes the formatter alone: compare stays.
    assert "compare" in vars(sys.modules["captain_grid"])


def test_it_loads_nothing_the_program_had_not() -> None:
    before = set(sys.modules)
    displayed(loaded(), 3)
    assert set(sys.modules) - before == set()


def test_a_pandas_series_is_held_as_a_frame_for_the_snapshot() -> None:
    pd = pytest.importorskip("pandas")
    module = loaded()
    series = pd.Series([1, 2], name="s")
    said = displayed(module, series)
    assert (said["kind"], said["rows"], said["columns"]) == ("pandas.Series", 2, 1)
    assert list(module.held(said["id"], said["session"]).columns) == ["s"]


COMPARE = "application/vnd.captain-grid.compare.v1+json"

Shown = list[tuple[dict[str, Any], bool]]


@pytest.fixture
def shown(monkeypatch: pytest.MonkeyPatch) -> Shown:
    """What `compare` displays, through a stand-in for IPython's `display`."""
    said: Shown = []
    ipython = types.ModuleType("IPython")
    display = types.ModuleType("IPython.display")
    display.display = lambda bundle, raw=False: said.append((bundle, raw))  # ty: ignore[unresolved-attribute]
    monkeypatch.setitem(sys.modules, "IPython", ipython)
    monkeypatch.setitem(sys.modules, "IPython.display", display)
    monkeypatch.delitem(sys.modules, "captain_grid", raising=False)
    return said


def installed() -> tuple[Any, Any]:
    """The hook installed in a shell, and `captain_grid` as `import` then finds it."""
    module = loaded()
    module.install(Shell())
    import captain_grid  # ty: ignore[unresolved-import]

    return module, captain_grid


def test_compare_holds_both_frames_and_displays_one_output_with_a_line_beside_it(
    shown: Shown,
) -> None:
    module, captain_grid = installed()
    df_before = pl.DataFrame({"a": [1, 2]})
    df_after = pl.DataFrame({"a": [1, 3]})
    assert captain_grid.compare(df_before, df_after) is None
    [(bundle, raw)] = shown
    assert raw
    assert bundle["text/plain"] == "Compared df_before with df_after."
    said = bundle[COMPARE]
    assert said["session"] == module.SESSION
    assert said["count"] == 7
    assert (said["left"]["name"], said["right"]["name"]) == ("df_before", "df_after")
    assert said["left"]["kind"] == said["right"]["kind"] == "polars.DataFrame"
    assert module.held(said["left"]["frame"], said["session"]) is df_before
    assert module.held(said["right"]["frame"], said["session"]) is df_after


def test_compare_takes_every_kind_of_frame_and_holds_a_lazy_frame_as_it_is(shown: Shown) -> None:
    pd = pytest.importorskip("pandas")
    module, captain_grid = installed()
    lazy = pl.LazyFrame({"a": [1]})
    series = pl.Series("s", [1])
    pandas_frame = pd.DataFrame({"a": [1]})
    pandas_series = pd.Series([1], name="s")
    captain_grid.compare(lazy, series)
    captain_grid.compare(pandas_frame, pandas_series)
    kinds = [(one[COMPARE]["left"]["kind"], one[COMPARE]["right"]["kind"]) for one, _ in shown]
    assert kinds == [
        ("polars.LazyFrame", "polars.Series"),
        ("pandas.DataFrame", "pandas.Series"),
    ]
    first = shown[0][0][COMPARE]
    assert module.held(first["left"]["frame"], first["session"]) is lazy


def test_a_side_that_no_variable_is_has_no_name(shown: Shown) -> None:
    _, captain_grid = installed()
    df = pl.DataFrame({"a": [1, 2]})
    captain_grid.compare(df.filter(pl.col("a") > 1), df)
    [(bundle, _)] = shown
    assert bundle[COMPARE]["left"]["name"] is None
    assert bundle[COMPARE]["right"]["name"] == "df"
    assert bundle["text/plain"] == "Compared left with df."


def test_each_call_is_an_output_of_its_own(shown: Shown) -> None:
    _, captain_grid = installed()
    df = pl.DataFrame({"a": [1]})
    captain_grid.compare(df, df)
    captain_grid.compare(df, df)
    first, second = (bundle[COMPARE] for bundle, _ in shown)
    assert first["id"] != second["id"]
    assert first["left"]["frame"] != second["left"]["frame"]


def test_anything_else_raises_a_type_error_that_names_what_it_takes_and_got(shown: Shown) -> None:
    module, captain_grid = installed()
    df = pl.DataFrame({"a": [1]})
    for wrong, named in ((3, "int"), ({"a": 1}, "dict"), ([1], "list")):
        with pytest.raises(TypeError) as raised:
            captain_grid.compare(df, wrong)
        assert str(raised.value) == (
            "captain_grid.compare takes a polars DataFrame, Series or LazyFrame, "
            f"a pandas DataFrame or Series, or a path to a file, but got a {named}."
        )
    assert shown == []
    assert len(module._compared) == 0


def test_captain_grid_has_compare_alone_and_says_what_it_takes(shown: Shown) -> None:
    _, captain_grid = installed()
    assert [name for name in vars(captain_grid) if not name.startswith("__")] == ["compare"]
    assert "polars DataFrame, Series or LazyFrame" in (captain_grid.compare.__doc__ or "")
    assert "path to a file" in (captain_grid.compare.__doc__ or "")


def test_a_path_on_either_side_or_both_is_a_file_side_made_absolute(
    shown: Shown, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, captain_grid = installed()
    raw = tmp_path / "data" / "raw.parquet"
    raw.parent.mkdir()
    raw.write_bytes(b"")
    monkeypatch.chdir(tmp_path)
    df_clean = pl.DataFrame({"a": [1]})
    captain_grid.compare(df_clean, "data/raw.parquet")
    captain_grid.compare(raw, df_clean)
    captain_grid.compare(str(raw), Path("data") / "raw.parquet")
    sides = [(one[COMPARE]["left"], one[COMPARE]["right"]) for one, _ in shown]
    assert sides[0][0]["name"] == "df_clean"
    assert sides[0][1] == {"path": str(raw)}
    assert sides[1][0] == {"path": str(raw)}
    assert sides[1][1]["kind"] == "polars.DataFrame"
    assert sides[2] == ({"path": str(raw)}, {"path": str(raw)})
    assert [one["text/plain"] for one, _ in shown] == [
        "Compared df_clean with raw.parquet.",
        "Compared raw.parquet with df_clean.",
        "Compared raw.parquet with raw.parquet.",
    ]


def test_a_path_to_no_file_raises_file_not_found_and_holds_nothing(
    shown: Shown, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    module, captain_grid = installed()
    monkeypatch.chdir(tmp_path)
    with pytest.raises(FileNotFoundError) as raised:
        captain_grid.compare(pl.DataFrame({"a": [1]}), "data/missing.parquet")
    assert str(raised.value) == (
        f"captain_grid.compare found no file at {tmp_path / 'data' / 'missing.parquet'}."
    )
    assert shown == []
    assert len(module._compared) == 0


def test_a_path_to_a_folder_raises_in_the_cell_and_holds_nothing(
    shown: Shown, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    module, captain_grid = installed()
    (tmp_path / "data").mkdir()
    monkeypatch.chdir(tmp_path)
    with pytest.raises(IsADirectoryError) as raised:
        captain_grid.compare(pl.DataFrame({"a": [1]}), "data")
    assert str(raised.value) == (
        f"captain_grid.compare takes a file, but {tmp_path / 'data'} is a folder."
    )
    assert shown == []
    assert len(module._compared) == 0


def test_frames_displayed_after_a_compare_do_not_let_go_of_its_frames(shown: Shown) -> None:
    module, captain_grid = installed()
    df_before = pl.DataFrame({"a": [1]})
    df_after = pl.DataFrame({"a": [2]})
    captain_grid.compare(df_before, df_after)
    said = shown[0][0][COMPARE]
    for n in range(module.KEPT + 1):
        displayed(module, pl.DataFrame({"a": [n]}))
    assert module.held(said["left"]["frame"], said["session"]) is df_before
    assert module.held(said["right"]["frame"], said["session"]) is df_after


def test_turning_the_output_viewer_off_lets_go_of_displayed_frames_and_keeps_compared_ones(
    shown: Shown,
) -> None:
    module, captain_grid = installed()
    df = pl.DataFrame({"a": [1]})
    output = displayed(module, df)
    captain_grid.compare(df, df)
    said = shown[0][0][COMPARE]
    module.install(Shell(), False)
    assert module.state(output["id"], output["session"]) == module.GONE
    assert module.held(said["left"]["frame"], said["session"]) is df
