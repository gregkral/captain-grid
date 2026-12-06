"""Windows, seek and the summary: a finished comparison answered in screenfuls.

The front end never holds the data. It asks for the rows it is about to paint,
and it asks where the next difference is rather than being handed a list. These
are verdicts about what comes back, not about how it is computed.

Two coordinate spaces run through all of it (ADR-0012). A position under the
default lens is a place in the filtered view, where unchanged runs have
collapsed into markers; a position under ``WHOLE_FILE`` is a place in the full
alignment. Every question here states which one it is asking in.
"""

import json

import polars as pl
import pytest
import xlsx_fixtures as xlsx

from captain_grid_engine import reader
from captain_grid_engine.compare import compare
from captain_grid_engine.profile import LITERAL, Profile, Rules, roles
from captain_grid_engine.reader import Table
from captain_grid_engine.result import (
    DIFFERENCES,
    NEXT,
    PREVIOUS,
    WHOLE_FILE,
    ColumnDifferences,
    Filtered,
    Lens,
)

KEYED = Profile(column_roles=roles(key=["id"]), rules=LITERAL)
"""Every rule off, so a test that is not about the rules reads its cells literally."""

CLOSE = Lens(context=1)
"""One unchanged row either side, which keeps a hand-written fixture readable."""


def table(headers: tuple[str, ...], *rows: tuple[str | None, ...]) -> Table:
    """A table from its header text and its cells, the way a reader hands one over."""
    frame = pl.DataFrame(
        {f"c{at}": [row[at] for row in rows] for at in range(len(headers))},
        schema={f"c{at}": pl.String for at in range(len(headers))},
    )
    return Table(frame=frame.lazy(), headers=headers)


def ten_rows(*changed: int):
    """Ten keyed rows, identical on both sides but for the ones named."""
    headers = ("id", "name")
    left = table(headers, *((str(at), f"n{at}") for at in range(10)))
    right = table(
        headers,
        *((str(at), f"n{at}x" if at in changed else f"n{at}") for at in range(10)),
    )
    return compare(left, right, KEYED)


def positions(window) -> list[int]:
    return window.frame.get_column("position").to_list()


def alignment(window) -> list[int]:
    return window.frame.get_column("alignment_index").to_list()


def statuses(window) -> list[str | None]:
    return window.frame.get_column("status").to_list()


def collapsed(window) -> list[int | None]:
    return window.frame.get_column("collapsed_rows").to_list()


# --- what a window returns -------------------------------------------------


def test_a_window_returns_the_rows_it_was_asked_for():
    comparison = ten_rows(3)
    window = comparison.window(start=2, count=3, lens=WHOLE_FILE)
    assert positions(window) == [2, 3, 4]
    assert alignment(window) == [2, 3, 4]
    assert window.total == 10


def test_a_window_past_the_end_is_empty_rather_than_an_error():
    window = ten_rows(3).window(start=50, count=10, lens=WHOLE_FILE)
    assert window.frame.height == 0
    assert window.total == 10


def read_files(comparison) -> bool:
    """Whether either side is holding rows yet, which a [[held slice]] records."""
    return any(table.blocks for table in (comparison.left, comparison.right))


def test_a_window_with_nothing_in_it_does_not_read_either_file():
    """Scrolling off the end must not be the thing that materialises two files (ADR-0020)."""
    comparison = ten_rows(3)

    empty = comparison.window(start=50, count=10, lens=WHOLE_FILE)

    assert empty.frame.height == 0
    assert not read_files(comparison)
    assert comparison.window(start=0, count=2, lens=WHOLE_FILE).frame.height == 2
    assert read_files(comparison)


def test_a_summary_is_answered_without_reading_either_file():
    """The count of what differs is the whole comparison; the cells are a screenful."""
    comparison = ten_rows(3)

    assert comparison.summary.changed == 1
    assert not read_files(comparison)


def test_re_comparing_the_same_tables_quotes_the_cells_already_in_memory():
    """A profile change re-runs the comparison, not the read (ADR-0020)."""
    headers = ("id", "name")
    left = table(headers, ("1", "ann"), ("2", "bob"))
    right = table(headers, ("1", "ANN"), ("2", "bob"))
    first = compare(left, right, KEYED)
    first.window(start=0, count=2, lens=WHOLE_FILE)
    already = left.collected

    second = compare(left, right, Profile(column_roles=roles(key=["id"], ignored=["name"])))
    window = second.window(start=0, count=2, lens=WHOLE_FILE)

    assert window.frame.get_column("l:name").to_list() == ["ann", "bob"]
    assert left.collected == already


def test_a_window_is_clamped_to_the_start():
    window = ten_rows(3).window(start=-5, count=2, lens=WHOLE_FILE)
    assert positions(window) == [0, 1]


def test_every_cell_arrives_as_the_string_the_grid_paints():
    left = table(("id", "name"), ("1", "ann"), ("2", "bob"))
    right = table(("id", "name"), ("1", "ANN"), ("2", "bob"))
    window = compare(left, right, KEYED).window(start=0, count=2, lens=WHOLE_FILE)
    assert window.frame.get_column("l:name").to_list() == ["ann", "bob"]
    assert window.frame.get_column("r:name").to_list() == ["ANN", "bob"]


def test_a_date_column_paints_without_the_midnight_a_workbook_gives_it():
    """ADR-0017: a date with no time drops its ``00:00:00``, whatever the other side holds."""
    headers = ("id", "shipped")
    left = Table(
        frame=table(headers, ("1", "2026-08-07 00:00:00"), ("2", None)).frame,
        headers=headers,
        types=("integer", "date"),
    )
    right = table(headers, ("1", "2026-08-07"), ("2", "2026-08-08"))
    window = compare(left, right, KEYED).window(start=0, count=2, lens=WHOLE_FILE)
    assert window.frame.get_column("l:shipped").to_list() == ["2026-08-07", ""]


def test_a_number_column_paints_grouped_on_each_side_and_a_text_column_as_written():
    """ADR-0106: each side's integer and float cells grouped by that side's own types.

    Each value keeps its own decimals, and a value in exponent form, ``NaN`` and
    ``inf`` stay as they are. The right side reads ``count`` as text, so its
    cells are not grouped.
    """
    headers = ("id", "count", "share")
    rows = (
        ("1", "897987987", "34878758984.8"),
        ("2", "-1234", "12"),
        ("3", "999", "1e-10"),
        ("4", None, "NaN"),
    )
    left = Table(
        frame=table(headers, *rows).frame, headers=headers, types=("integer", "integer", "float")
    )
    right = Table(
        frame=table(headers, *rows).frame, headers=headers, types=("integer", "text", "float")
    )
    window = compare(left, right, KEYED).window(start=0, count=4, lens=WHOLE_FILE)

    assert window.frame.get_column("l:count").to_list() == ["897,987,987", "-1,234", "999", ""]
    assert window.frame.get_column("r:count").to_list() == ["897987987", "-1234", "999", ""]
    share = ["34,878,758,984.8", "12", "1e-10", "NaN"]
    assert window.frame.get_column("l:share").to_list() == share
    assert window.frame.get_column("r:share").to_list() == share


def test_a_changed_number_cell_arrives_grouped_on_both_sides():
    """The character diff (``characters.ts``) marks the two strings a window carries."""
    headers = ("id", "count")
    left = Table(
        frame=table(headers, ("1", "1234567")).frame, headers=headers, types=("integer", "integer")
    )
    right = Table(
        frame=table(headers, ("1", "1234568")).frame, headers=headers, types=("integer", "integer")
    )
    window = compare(left, right, KEYED).window(start=0, count=1, lens=WHOLE_FILE)

    assert statuses(window) == ["changed"]
    assert window.frame.get_column("l:count").to_list() == ["1,234,567"]
    assert window.frame.get_column("r:count").to_list() == ["1,234,568"]


def test_a_number_column_opens_as_wide_as_its_grouped_text():
    table_ = Table(
        frame=table(("count",), ("897987987",), ("12",)).frame,
        headers=("count",),
        types=("integer",),
    )
    (count,) = table_.longest
    assert sorted(count.values) == ["12", "897,987,987"]


def test_a_workbook_s_number_column_paints_grouped(tmp_path):
    """Spec stories 25 and 26: the comparison reads a workbook's number column as the viewer
    does, the exact digits too."""
    stored = [xlsx.text_row(1, "id", "n")]
    for at, number in ((2, 1234567), (3, 1234.0000000001)):
        stored.append(
            xlsx.row(at, xlsx.number_cell(f"A{at}", at), xlsx.number_cell(f"B{at}", number))
        )
    path = xlsx.write_workbook(tmp_path / "n.xlsx", stored, "A1:B3")

    def painted() -> list[str]:
        side = reader.read_table(path)
        window = compare(side, side, KEYED).window(start=0, count=2, lens=WHOLE_FILE)
        return window.frame.get_column("l:n").to_list()

    assert painted() == ["1,234,567", "1,234"]
    with pytest.MonkeyPatch.context() as patched:
        patched.setenv(reader.EXACT_NUMBERS, "1")
        assert painted() == ["1,234,567", "1,234.0000000001"]


def test_a_datetime_column_keeps_its_midnights():
    """A midnight among other times is a time the column holds, not noise."""
    headers = ("id", "at")
    left = Table(
        frame=table(headers, ("1", "2026-08-07 00:00:00"), ("2", "2026-08-07 09:30:00")).frame,
        headers=headers,
        types=("integer", "datetime"),
    )
    window = compare(left, left, KEYED).window(start=0, count=2, lens=WHOLE_FILE)
    assert window.frame.get_column("l:at").to_list() == [
        "2026-08-07 00:00:00",
        "2026-08-07 09:30:00",
    ]


def test_a_date_column_opens_as_wide_as_the_date_it_paints():
    table_ = Table(
        frame=table(("shipped",), ("2026-08-07 00:00:00",)).frame,
        headers=("shipped",),
        types=("date",),
    )
    assert table_.longest[0].values == ("2026-08-07",)


def test_a_cell_the_file_never_stored_paints_as_nothing():
    """The blank a comparison distinguishes is not a blank a grid can draw."""
    left = table(("id", "name"), ("1", None), ("2", ""))
    right = table(("id", "name"), ("1", ""), ("2", None))
    window = compare(left, right, KEYED).window(start=0, count=2, lens=WHOLE_FILE)
    assert window.frame.get_column("l:name").to_list() == ["", ""]
    assert window.frame.get_column("r:name").to_list() == ["", ""]


def test_a_row_carries_its_status_and_its_changed_columns():
    comparison = ten_rows(3)
    window = comparison.window(start=2, count=2, lens=WHOLE_FILE)
    assert statuses(window) == ["unchanged", "changed"]
    assert window.frame.get_column("changed_columns").to_list() == [[], ["name"]]


def test_a_row_carries_the_columns_that_differ_only_unimportantly():
    left = table(("id", "name"), ("1", "ann"))
    right = table(("id", "name"), ("1", " ann "))
    profile = Profile(column_roles=roles(key=["id"]))
    window = compare(left, right, profile).window(start=0, count=1, lens=WHOLE_FILE)
    assert statuses(window) == ["unchanged"]
    assert window.frame.get_column("minor_columns").to_list() == [["name"]]
    assert window.frame.get_column("l:name").to_list() == ["ann"]
    assert window.frame.get_column("r:name").to_list() == [" ann "]


def test_a_row_only_one_file_has_is_blank_on_the_other_side():
    left = table(("id", "name"), ("1", "ann"))
    right = table(("id", "name"), ("2", "bob"))
    window = compare(left, right, KEYED).window(start=0, count=2, lens=WHOLE_FILE)
    assert statuses(window) == ["removed", "added"]
    assert window.frame.get_column("l:name").to_list() == ["ann", ""]
    assert window.frame.get_column("r:name").to_list() == ["", "bob"]


def sides(window) -> list[tuple[int | None, int | None]]:
    """Each entry's row in the left file and in the right, as a pane numbers it."""
    return list(
        zip(
            window.frame.get_column("left_index").to_list(),
            window.frame.get_column("right_index").to_list(),
            strict=True,
        )
    )


def test_a_row_carries_its_place_in_each_file():
    left = table(("name",), ("ann",), ("bob",), ("cy",))
    right = table(("name",), ("ann",), ("new",), ("bob",), ("cy",))
    window = compare(left, right, Profile(rules=LITERAL)).window(0, 10, WHOLE_FILE)
    assert statuses(window) == ["unchanged", "added", "unchanged", "unchanged"]
    assert sides(window) == [(0, 0), (None, 1), (1, 2), (2, 3)]


def test_a_key_join_carries_the_right_files_own_rows_out_of_their_order():
    left = table(("id", "name"), ("1", "ann"), ("2", "bob"), ("3", "cy"))
    right = table(("id", "name"), ("3", "cy"), ("1", "ann"), ("2", "bob"))
    window = compare(left, right, KEYED).window(0, 10, WHOLE_FILE)
    assert sides(window) == [(0, 1), (1, 2), (2, 0)]


def test_a_row_only_one_file_has_has_no_place_in_the_other():
    left = table(("id", "name"), ("1", "ann"))
    right = table(("id", "name"), ("2", "bob"))
    window = compare(left, right, KEYED).window(start=0, count=2, lens=WHOLE_FILE)
    assert sides(window) == [(0, None), (None, 0)]


def test_a_collapsed_run_has_no_place_in_either_file():
    window = ten_rows(3, 7).window(start=0, count=3, lens=CLOSE)
    assert collapsed(window) == [2, None, None]
    assert sides(window) == [(None, None), (2, 2), (3, 3)]


def test_a_column_only_one_file_has_is_blank_on_the_side_that_lacks_it():
    left = table(("id", "name", "city"), ("1", "ann", "york"))
    right = table(("id", "name"), ("1", "ann"))
    window = compare(left, right, KEYED).window(start=0, count=1, lens=WHOLE_FILE)
    assert window.frame.get_column("l:city").to_list() == ["york"]
    assert window.frame.get_column("r:city").to_list() == [""]
    # The blank is the column's absence, and a row with it differs (ADR-0031).
    assert statuses(window) == ["changed"]


def test_the_window_serialises_to_json_the_front_end_can_parse():
    window = ten_rows(3).window(start=0, count=2, lens=WHOLE_FILE)
    painted = json.loads(window.to_json())
    assert [row["position"] for row in painted] == [0, 1]
    assert painted[0]["l:name"] == "n0"


def test_nothing_in_the_window_path_builds_a_dict_per_row(monkeypatch):
    """``to_dicts`` costs 0.57 ms against 0.12 ms at a hundred rows (ADR-0011).

    The ban is the kind that is kept by nobody thinking about it, so it is held
    by a test rather than by a comment: the window is serialised columnar, in
    Rust, and a regression to a Python dict per row fails here.
    """

    def banned(*_: object, **__: object) -> None:
        raise AssertionError("to_dicts is banned from the window path (ADR-0011)")

    monkeypatch.setattr(pl.DataFrame, "to_dicts", banned)
    monkeypatch.setattr(pl.DataFrame, "iter_rows", banned)
    monkeypatch.setattr(pl.DataFrame, "rows", banned)
    comparison = ten_rows(3, 7)
    comparison.window(start=0, count=100, lens=CLOSE).to_json()
    comparison.seek(-1, NEXT, CLOSE)
    assert comparison.summary.changed == 2


# --- what a window reads ---------------------------------------------------
#
# A window is the one place in the engine allowed to materialise, because a
# screenful is bounded (ADR-0011). These hold that the permission is for the
# screenful and not for the file behind it: a window of forty rows reads forty.
#
# ``Table.collected`` is what they go by — how many rows a side has read from
# its parquet, ever — because that is the cost the issue is about, and a window
# answered from memory does not move it.
#
# Measured on a 904,288 x 54 pair (2026-09-15, dev machine), both sides already
# converted so no workbook is in the figure, in windows of two hundred entries
# because that is what `store.ts` asks for. Collecting the whole file, which is
# what a window used to do, took **50 ms and left about 0.7 GB resident that was
# never given back**, having read 1,808,534 rows to show two hundred — half of
# ADR-0010's 100 ms line spent, and a sixth of its four gigabytes held. Reading
# [[block]]s answers the same window in 27 ms, reads 1,024 rows and leaves no
# memory the process can measure; a window that is the first its tables have
# answered costs 44 ms near the start and 45 ms at the far end.
#
# On a 900,000 x 20 pair with a difference every twenty thousand rows, which is
# the scatter the default lens makes, six windows read 24,064 rows and, asked
# again, re-read nothing. That was with three context rows either side of each
# difference, the default until ADR-0012's amendment.


def long_pair(height: int, changed: int = 100):
    """Two keyed files of ``height`` rows, differing in one cell every ``changed`` rows.

    Built from a row index in polars: the ban on Python that grows with the row
    count is not suspended for a fixture, and this one is tall on purpose.
    """
    index = pl.int_range(height, dtype=pl.Int64)
    name = pl.format("n{}", index)
    edited = pl.when(index % changed == 0).then(name + pl.lit("x")).otherwise(name)
    headers = ("id", "name")
    left, right = (
        Table(
            frame=pl.select(index.cast(pl.String).alias("c0"), text.alias("c1")).lazy(),
            headers=headers,
        )
        for text in (name, edited)
    )
    return compare(left, right, KEYED)


SCATTERED, FAR_APART = 200_000, 2_000
"""A pair whose differences are further apart than a [[block]] is wide.

Which is what the default lens does to a real file, and what a single run of
held rows could not answer without reading everything between them.
"""


def collected(comparison) -> tuple[int, int]:
    """How many rows each side has read from its parquet so far."""
    return comparison.left.collected, comparison.right.collected


def test_a_window_gathers_its_cells_from_blocks_rather_than_the_whole_file():
    comparison = long_pair(SCATTERED, changed=FAR_APART)

    comparison.window(start=0, count=40)

    for side in collected(comparison):
        assert 0 < side <= 40 * reader.HELD_ROWS < SCATTERED


def test_a_window_near_the_end_of_a_long_file_costs_no_more_than_one_near_the_start():
    """The blocks are sliced out of the scan, so the rows above them are never read.

    Two comparisons rather than one, so each is the only window its tables have
    answered: a second window over the same tables would be measuring the cache.
    """
    height = reader.HELD_ROWS * 200
    total = long_pair(height).window(0, 1).total

    at_the_start = long_pair(height)
    at_the_start.window(start=0, count=40)

    at_the_end = long_pair(height)
    at_the_end.window(start=total - 40, count=40)

    assert 0 < min(collected(at_the_start)) <= 40 * reader.HELD_ROWS
    assert collected(at_the_end) == collected(at_the_start)


def test_scrolling_back_to_a_window_already_seen_does_not_read_either_file():
    """The blocks stay on the table, so a scroll that returns costs nothing (ADR-0020).

    Under the default lens, which is where this bites: the forty entries a
    screenful shows are scattered across the file, so what one window holds and
    the next needs are different blocks of it.
    """
    comparison = long_pair(SCATTERED, changed=FAR_APART)
    for start in (0, 40, 80):
        comparison.window(start=start, count=40)
    already = collected(comparison)

    for start in (40, 0, 80, 40):
        comparison.window(start=start, count=40)

    assert collected(comparison) == already


def test_scrolling_on_reads_the_new_rows_and_no_more():
    """A scroll is bounded by the screenful, whatever is between its rows in the file."""
    comparison = long_pair(SCATTERED, changed=FAR_APART)
    comparison.window(start=0, count=40)
    before = collected(comparison)

    comparison.window(start=40, count=40)

    for now, was in zip(collected(comparison), before, strict=True):
        assert 0 < now - was <= 40 * reader.HELD_ROWS


def test_a_window_whose_rows_scatter_reads_a_block_each_and_nothing_between():
    """Forty rows thousands of rows apart are forty blocks, not the run that spans them."""
    comparison = long_pair(SCATTERED, changed=FAR_APART)

    window = comparison.window(start=0, count=40)
    span = max(alignment(window)) - min(alignment(window))

    assert span > FAR_APART
    for side in collected(comparison):
        assert side < span


def test_a_window_deep_in_a_long_file_shows_that_files_own_rows():
    """The cells a window shows are unchanged by where they are gathered from."""
    window = long_pair(40_000).window(start=39_998, count=2, lens=WHOLE_FILE)

    assert window.frame.get_column("l:name").to_list() == ["n39998", "n39999"]
    assert window.frame.get_column("r:name").to_list() == ["n39998", "n39999"]


def test_a_window_straddling_a_block_boundary_shows_every_row_of_both():
    comparison = long_pair(40_000)
    at = reader.HELD_ROWS - 2

    window = comparison.window(start=at, count=4, lens=WHOLE_FILE)

    assert window.frame.get_column("l:name").to_list() == [f"n{at + step}" for step in range(4)]


def test_a_window_reaching_the_short_last_block_shows_every_row_of_it():
    """The file's last block is the one that is not a full ``HELD_ROWS``."""
    height = reader.HELD_ROWS * 2 + 3
    comparison = long_pair(height)

    window = comparison.window(start=height - 4, count=4, lens=WHOLE_FILE)

    assert window.frame.get_column("l:name").to_list() == [
        f"n{height - 4 + step}" for step in range(4)
    ]


def parquet_pair(tmp_path, height: int, changed: int):
    """``long_pair``, but scanned off disk, which is what a read file actually is.

    The in-memory fixtures above prove the arithmetic; only a real scan proves
    the claim ADR-0020 makes about it — that slicing before collecting lets
    parquet skip whole row groups rather than read past them.
    """
    index = pl.int_range(height, dtype=pl.Int64)
    name = pl.format("n{}", index)
    edited = pl.when(index % changed == 0).then(name + pl.lit("x")).otherwise(name)
    written = []
    for at, text in enumerate((name, edited)):
        path = tmp_path / f"side{at}.parquet"
        pl.select(index.cast(pl.String).alias("c0"), text.alias("c1")).write_parquet(path)
        written.append(Table(frame=pl.scan_parquet(path), headers=("id", "name")))
    left, right = written
    return compare(left, right, KEYED)


def test_a_window_over_a_real_parquet_reads_its_blocks_and_not_the_rows_above_them(tmp_path):
    """The claim ADR-0020 makes, asked of a scan rather than of a frame in memory."""
    height = reader.HELD_ROWS * 200
    comparison = parquet_pair(tmp_path, height, changed=FAR_APART)
    total = comparison.window(0, 1).total

    deep = parquet_pair(tmp_path, height, changed=FAR_APART)
    deep.window(start=total - 40, count=40)

    assert 0 < max(collected(deep)) <= 40 * reader.HELD_ROWS
    assert max(deep.left.blocks) * reader.HELD_ROWS > height // 2


def test_a_window_over_a_real_parquet_shows_that_files_own_rows(tmp_path):
    height = reader.HELD_ROWS * 4
    comparison = parquet_pair(tmp_path, height, changed=FAR_APART)

    window = comparison.window(start=height - 3, count=3, lens=WHOLE_FILE)

    assert window.frame.get_column("l:name").to_list() == [
        f"n{height - 3 + step}" for step in range(3)
    ]


def test_a_table_drops_its_oldest_blocks_rather_than_growing_with_the_scrolling(monkeypatch):
    """What a long session holds is capped, so a user who scrolls all day is bounded."""
    monkeypatch.setattr(reader, "HELD_BLOCKS", 2)
    comparison = long_pair(SCATTERED, changed=FAR_APART)

    for start in range(0, 160, 40):
        comparison.window(start=start, count=40)

    left = comparison.left
    assert len(left.blocks) * reader.HELD_ROWS < left.collected


def test_a_window_naming_more_blocks_than_the_cap_keeps_all_of_them(monkeypatch):
    """Dropping a block this window needs would be reading it twice in one breath."""
    monkeypatch.setattr(reader, "HELD_BLOCKS", 2)
    comparison = long_pair(SCATTERED, changed=FAR_APART)

    comparison.window(start=0, count=40)
    read = collected(comparison)
    comparison.window(start=0, count=40)

    assert len(comparison.left.blocks) > 2
    assert collected(comparison) == read


def test_a_window_of_rows_only_the_right_file_has_reads_nothing_on_the_left():
    """Every index on one side is null, which is not a row to go looking for."""
    left = table(("id", "name"), ("1", "ann"))
    right = table(("id", "name"), ("2", "bob"), ("3", "cal"))
    comparison = compare(left, right, KEYED)

    window = comparison.window(start=1, count=2, lens=WHOLE_FILE)

    assert statuses(window) == ["added", "added"]
    assert window.frame.get_column("l:name").to_list() == ["", ""]
    assert window.frame.get_column("r:name").to_list() == ["bob", "cal"]
    assert comparison.left.collected == 0


# --- the lens --------------------------------------------------------------


def test_the_default_lens_collapses_every_unchanged_row():
    """An unchanged row is what a collapsed run is for, beside a difference or not (ADR-0012)."""
    window = ten_rows(3, 7).window(start=0, count=20, lens=DIFFERENCES)
    assert alignment(window) == [0, 3, 4, 7, 8]
    assert collapsed(window) == [3, None, 3, None, 2]


def test_context_asked_for_shows_the_rows_either_side():
    comparison = ten_rows(3, 7)
    window = comparison.window(start=0, count=20, lens=CLOSE)
    assert alignment(window) == [0, 2, 3, 4, 5, 6, 7, 8, 9]
    assert collapsed(window) == [2, None, None, None, 1, None, None, None, 1]


def test_a_collapsed_run_says_how_many_rows_it_stands_for():
    window = ten_rows(3, 7).window(start=0, count=1, lens=CLOSE)
    assert collapsed(window) == [2]
    assert statuses(window) == [None]
    assert window.frame.get_column("changed_columns").to_list() == [[]]


def test_a_collapsed_run_names_the_first_row_it_hides():
    """Expanding a run in place is a window over the full alignment from there."""
    window = ten_rows(3, 7).window(start=0, count=1, lens=CLOSE)
    assert alignment(window) == [0]


def test_a_collapsed_run_paints_no_cells():
    window = ten_rows(3, 7).window(start=0, count=1, lens=CLOSE)
    assert window.frame.get_column("l:name").to_list() == [""]
    assert window.frame.get_column("r:name").to_list() == [""]


def test_the_whole_file_lens_collapses_nothing():
    window = ten_rows(3, 7).window(start=0, count=20, lens=WHOLE_FILE)
    assert alignment(window) == list(range(10))
    assert collapsed(window) == [None] * 10


def test_no_context_shows_the_differing_rows_alone():
    window = ten_rows(3, 7).window(start=0, count=20, lens=Lens(context=0))
    assert alignment(window) == [0, 3, 4, 7, 8]
    assert collapsed(window) == [3, None, 3, None, 2]


def test_a_lens_can_never_move_a_row():
    """Filtering changes what is shown and nothing about which rows were paired."""
    comparison = ten_rows(3, 7)
    filtered = comparison.window(start=0, count=20, lens=CLOSE)
    whole = comparison.window(start=0, count=20, lens=WHOLE_FILE)
    verdicts = dict(zip(alignment(whole), statuses(whole), strict=True))
    shown = [
        (at, status)
        for at, status, hidden in zip(
            alignment(filtered), statuses(filtered), collapsed(filtered), strict=True
        )
        if hidden is None
    ]
    assert shown == [(at, verdicts[at]) for at, _ in shown]
    assert len(shown) == 6


def test_a_comparison_with_nothing_to_show_still_answers():
    comparison = ten_rows()
    window = comparison.window(start=0, count=20, lens=CLOSE)
    assert collapsed(window) == [10]


# --- seek ------------------------------------------------------------------


def test_seek_walks_the_differences_in_the_filtered_view():
    comparison = ten_rows(3, 7)
    first = comparison.seek(-1, NEXT, CLOSE)
    assert first == 2
    assert comparison.seek(first, NEXT, CLOSE) == 6


def test_seek_walks_the_differences_in_the_full_alignment():
    comparison = ten_rows(3, 7)
    first = comparison.seek(-1, NEXT, WHOLE_FILE)
    assert first == 3
    assert comparison.seek(first, NEXT, WHOLE_FILE) == 7


def test_seek_stops_cleanly_at_the_last_difference():
    comparison = ten_rows(3, 7)
    assert comparison.seek(7, NEXT, WHOLE_FILE) is None
    assert comparison.seek(6, NEXT, CLOSE) is None


def test_seek_stops_cleanly_at_the_first_difference():
    comparison = ten_rows(3, 7)
    assert comparison.seek(3, PREVIOUS, WHOLE_FILE) is None
    assert comparison.seek(2, PREVIOUS, CLOSE) is None


def test_seek_goes_back():
    comparison = ten_rows(3, 7)
    assert comparison.seek(7, PREVIOUS, WHOLE_FILE) == 3
    assert comparison.seek(6, PREVIOUS, CLOSE) == 2


def test_seek_finds_nothing_in_a_comparison_with_no_differences():
    comparison = ten_rows()
    assert comparison.seek(-1, NEXT, WHOLE_FILE) is None
    assert comparison.seek(10, PREVIOUS, WHOLE_FILE) is None


def test_seek_from_inside_a_collapsed_run_finds_the_next_difference():
    comparison = ten_rows(3, 7)
    assert comparison.seek(0, NEXT, CLOSE) == 2


def test_seek_rejects_a_direction_it_does_not_know():
    with pytest.raises(ValueError):
        ten_rows(3).seek(0, "sideways", WHOLE_FILE)


# --- tally -----------------------------------------------------------------


def test_tally_counts_the_differences_before_a_position_and_all_of_them():
    comparison = ten_rows(3, 7)
    assert comparison.tally(-1, WHOLE_FILE) == (0, 2)
    assert comparison.tally(3, WHOLE_FILE) == (0, 2)
    assert comparison.tally(4, WHOLE_FILE) == (1, 2)
    assert comparison.tally(7, WHOLE_FILE) == (1, 2)
    assert comparison.tally(10, WHOLE_FILE) == (2, 2)


def test_tally_answers_in_the_coordinates_of_the_lens_it_is_asked_through():
    comparison = ten_rows(3, 7)
    second = comparison.seek(comparison.seek(-1, NEXT, CLOSE), NEXT, CLOSE)
    assert comparison.tally(second, CLOSE) == (1, 2)


def test_tally_of_a_comparison_with_no_differences_is_nothing_of_nothing():
    assert ten_rows().tally(0, WHOLE_FILE) == (0, 0)


# --- the kinds the cursor stops at -------------------------------------------


EVERY = frozenset(("changed", "added", "removed", "unchanged"))
"""Every status shows, as on the *All* tab."""


def mixed():
    """Ten keyed rows on the left: 3 changed, 5 removed, and 10 and 11 added on the right.

    Under ``WHOLE_FILE`` the order is 0..9 then the added rows, so the stops are
    3 (changed), 5 (removed), 10 and 11 (added).
    """
    headers = ("id", "name")
    left = table(headers, *((str(at), f"n{at}") for at in range(10)))
    right = table(
        headers,
        *((str(at), f"n{at}x" if at == 3 else f"n{at}") for at in range(12) if at != 5),
    )
    return compare(left, right, KEYED)


def test_seek_on_every_status_goes_past_a_kind_that_is_not_a_stop():
    comparison = mixed()
    lens = Lens(statuses=EVERY, stops=frozenset(("changed", "removed")))
    assert comparison.seek(-1, NEXT, lens) == 3
    assert comparison.seek(3, NEXT, lens) == 5
    assert comparison.seek(5, NEXT, lens) is None
    assert comparison.seek(12, PREVIOUS, lens) == 5


def test_tally_counts_only_the_kinds_the_cursor_stops_at():
    comparison = mixed()
    assert comparison.tally(100, Lens(statuses=EVERY, stops=frozenset(("added",)))) == (2, 2)
    assert comparison.tally(100, Lens(statuses=EVERY, stops=frozenset(("changed",)))) == (1, 1)


def test_a_lens_that_does_not_name_its_stops_stops_at_every_kind():
    assert mixed().tally(100, WHOLE_FILE) == (4, 4)


def test_two_lenses_that_differ_only_in_their_stops_do_not_share_an_answer():
    comparison = mixed()
    every = Lens(statuses=EVERY)
    assert comparison.tally(100, every) == (4, 4)
    assert comparison.tally(100, Lens(statuses=EVERY, stops=frozenset(("removed",)))) == (1, 1)
    assert comparison.tally(100, every) == (4, 4)


def test_a_pressed_count_stops_at_the_rows_it_counts_whatever_the_stops():
    comparison = mixed()
    counted = (Filtered("name", "changed"),)
    for stops in (("added",), ("changed",), ("changed", "added", "removed")):
        lens = Lens(statuses=EVERY, filter=counted, stops=frozenset(stops))
        assert comparison.tally(100, lens) == (1, 1)


def test_a_lens_refuses_a_stop_that_is_not_a_kind():
    with pytest.raises(ValueError):
        Lens(stops=frozenset(("unchanged",)))


# --- moving between the two coordinate spaces ------------------------------


def test_a_row_is_locatable_in_the_lens_that_shows_it():
    comparison = ten_rows(3, 7)
    assert comparison.locate(3, CLOSE) == 2
    assert comparison.locate(3, WHOLE_FILE) == 3


def test_a_hidden_row_locates_to_the_marker_that_stands_for_it():
    comparison = ten_rows(3, 7)
    assert comparison.locate(0, CLOSE) == 0
    assert comparison.locate(1, CLOSE) == 0


def test_toggling_the_lens_keeps_the_users_place():
    comparison = ten_rows(3, 7)
    place = comparison.window(start=5, count=1, lens=CLOSE)
    whole = comparison.locate(alignment(place)[0], WHOLE_FILE)
    assert comparison.locate(whole, CLOSE) == 5


# --- the summary -----------------------------------------------------------


def test_the_summary_counts_every_row_by_status():
    left = table(("id", "name"), ("1", "ann"), ("2", "bob"), ("3", "cat"))
    right = table(("id", "name"), ("1", "ann"), ("2", "BOB"), ("4", "dan"))
    summary = compare(left, right, KEYED).summary
    assert (summary.unchanged, summary.changed) == (1, 1)
    assert (summary.added, summary.removed) == (1, 1)
    assert summary.rows == 4


def test_the_summary_counts_one_sided_columns():
    left = table(("id", "name", "city"), ("1", "ann", "york"))
    right = table(("id", "name"), ("1", "ann"))
    summary = compare(left, right, KEYED).summary
    assert (summary.removed_columns, summary.added_columns) == (1, 0)


def test_the_summary_accounts_for_the_whole_comparison():
    comparison = ten_rows(3, 7)
    summary = comparison.summary
    assert summary.unchanged + summary.changed + summary.added + summary.removed == summary.rows
    assert summary.rows == comparison.rows.height


# --- how many rows differ in each column -----------------------------------


def test_a_column_says_how_many_rows_differ_in_it():
    """The count a header hangs on: one number per column, not one per row."""
    left = table(("id", "name", "city"), ("1", "ann", "york"), ("2", "bob", "leeds"))
    right = table(("id", "name", "city"), ("1", "ANN", "york"), ("2", "BOB", "hull"))
    counted = compare(left, right, KEYED).summary.column_differences
    assert counted["name"].changed == 2
    assert counted["city"].changed == 1


def test_a_column_with_nothing_to_report_is_absent():
    """A column with no difference in it says nothing, so it names nothing here."""
    left = table(("id", "name"), ("1", "ann"), ("2", "bob"))
    right = table(("id", "name"), ("1", "ann"), ("2", "BOB"))
    counted = compare(left, right, KEYED).summary.column_differences
    assert set(counted) == {"name"}


def test_an_orphan_row_differs_in_no_column():
    """Orphans are excluded, or every column looks busy in any pair that added a row.

    An [[orphan row]] has no counterpart and so trivially differs everywhere.
    Counting that would make the mark meaningless — and it is the same rule that
    decides a [[quiet column]] (ADR-0023).
    """
    left = table(("id", "name", "city"), ("1", "ann", "york"))
    right = table(("id", "name", "city"), ("1", "ann", "york"), ("2", "bob", "leeds"))
    comparison = compare(left, right, KEYED)
    assert (comparison.summary.added, comparison.summary.changed) == (1, 0)
    assert comparison.summary.column_differences == {}


def test_an_ignored_columns_differences_are_counted_as_unimportant():
    """Ignored is still compared: the difference is real, it is just not significant.

    So it is counted where the user can see what they chose not to look at
    (ADR-0004), under the tier it belongs to rather than dropped.
    """
    left = table(("id", "name", "note"), ("1", "ann", "one"))
    right = table(("id", "name", "note"), ("1", "ANN", "two"))
    profile = Profile(column_roles=roles(key=["id"], ignored=["note"]), rules=LITERAL)
    counted = compare(left, right, profile).summary.column_differences
    assert counted["name"] == ColumnDifferences(changed=1, minor=0)
    assert counted["note"] == ColumnDifferences(changed=0, minor=1)


def test_a_renamed_column_is_ignored_by_its_key_and_not_by_the_right_files_header():
    """A role names the column the way the header shows it: by key, the left header.

    The view lights the ignore toggle by key, so the engine has to read the role
    the same way. Matched on either header, a profile kept from when the left
    file said ``status`` ignores the column the left file now calls ``Status`` —
    counted as unimportant under a header that says it is compared normally.
    """
    left = table(("id", "Status"), ("1", "shipped"))
    right = table(("id", "status"), ("1", "greg"))
    profile = Profile(column_roles=roles(key=["id"], ignored=["status"]), rules=LITERAL)
    comparison = compare(left, right, profile)
    assert comparison.summary.column_differences["Status"] == ColumnDifferences(changed=1, minor=0)
    assert comparison.summary.changed == 1


def test_a_difference_a_rule_excuses_is_counted_as_unimportant():
    """The other route to the unimportant tier: the value, rather than the column."""
    left = table(("id", "name"), ("1", "ann "))
    right = table(("id", "name"), ("1", "ann"))
    profile = Profile(column_roles=roles(key=["id"]), rules=Rules(whitespace=True))
    counted = compare(left, right, profile).summary.column_differences
    assert counted["name"] == ColumnDifferences(changed=0, minor=1)


def test_a_column_only_one_file_has_changes_every_paired_row():
    """A one-sided column is a difference on every row both files have (ADR-0031).

    An unchanged row is the same in every column. A row has a value in the
    column on one side and no column on the other, so it is changed, and the
    column is named among its changes. It is still counted once, as an added or
    removed column, and an orphan row is changed in no column for it.
    """
    left = table(("id", "name", "city"), ("1", "ann", "york"), ("2", "bob", "leeds"))
    right = table(("id", "name"), ("1", "ann"), ("3", "cat"))
    comparison = compare(left, right, KEYED)
    summary = comparison.summary
    assert summary.column_differences["city"] == ColumnDifferences(changed=1, minor=0)
    assert (summary.changed, summary.unchanged) == (1, 0)
    assert summary.removed_columns == 1
    changed = comparison.rows.filter(pl.col("status") == "changed")
    assert changed["changed_columns"].to_list() == [["city"]]


def test_an_ignored_column_only_one_file_has_is_an_unimportant_difference():
    """Ignored, the column differs on every paired row, but never significantly (ADR-0004)."""
    left = table(("id", "name", "city"), ("1", "ann", "york"))
    right = table(("id", "name"), ("1", "ann"))
    profile = Profile(column_roles=roles(key=["id"], ignored=["city"]), rules=LITERAL)
    summary = compare(left, right, profile).summary
    assert summary.column_differences["city"] == ColumnDifferences(changed=0, minor=1)
    assert (summary.changed, summary.unchanged) == (0, 1)


# --- what a comparison is --------------------------------------------------


def test_a_comparison_is_its_own_identity():
    """Two of its fields are polars frames, which do not answer an equality question."""
    comparison = ten_rows(3)
    assert comparison == comparison
    assert comparison != ten_rows(3)


def test_a_file_compared_with_itself_has_every_row_unchanged() -> None:
    """The floor under every other verdict, and the first thing a user tries.

    One table on both sides is the same file compared with itself, and the
    summary has to account for all of it: nothing changed, nothing orphaned, and
    every row still counted (ADR-0012).
    """
    headers = ("id", "name")
    both = table(headers, *((str(at), f"n{at}") for at in range(10)))
    comparison = compare(both, both, KEYED)
    summary = comparison.summary
    assert (summary.changed, summary.added, summary.removed) == (0, 0, 0)
    assert summary.unchanged == summary.rows == 10
    assert set(statuses(comparison.window(0, 20, WHOLE_FILE))) == {"unchanged"}


# --- the difference map ----------------------------------------------------


def mixed_rows():
    """Ten keyed rows with one of each verdict in them, for a map to place."""
    headers = ("id", "name")
    left = table(headers, *((str(at), f"n{at}") for at in range(10)))
    right = table(
        headers,
        *(
            (str(at), "edited" if at == 2 else f"n{at}")
            for at in range(10)
            # Row 6 is the left file's alone, so it reads as removed.
            if at != 6
        ),
        ("99", "new"),
    )
    return compare(left, right, KEYED)


def test_the_map_counts_the_differences_in_each_bucket():
    """One band per bucket of the full alignment, bucketed by alignment index."""
    drawn = ten_rows(3).map(5)
    assert drawn.buckets == 5
    assert drawn.rows == 10
    # Ten rows in five buckets is two rows each, so row 3 falls in the second.
    assert drawn.changed == [0, 1, 0, 0, 0]
    assert drawn.added == [0, 0, 0, 0, 0]
    assert drawn.removed == [0, 0, 0, 0, 0]


def test_the_map_says_where_in_each_bucket_the_differences_are():
    """A band covers thousands of rows, and a click belongs on its differences.

    So each bucket names its first and last differing row, in alignment indices,
    and a bucket with nothing in it names neither.
    """
    drawn = ten_rows(3, 4, 7).map(2)
    assert drawn.first == [3, 7]
    assert drawn.last == [4, 7]
    assert ten_rows(3).map(5).first == [None, 3, None, None, None]


def test_the_map_places_every_verdict_not_only_changes():
    drawn = mixed_rows().map(1)
    # Row 2 is edited, the left file's row 6 removed, and "99" added after them.
    assert (drawn.first, drawn.last) == ([2], [drawn.rows - 1])


def test_the_map_tells_the_three_verdicts_apart():
    comparison = mixed_rows()
    drawn = comparison.map(4)
    summary = comparison.summary
    assert sum(drawn.changed) == summary.changed == 1
    assert sum(drawn.added) == summary.added == 1
    assert sum(drawn.removed) == summary.removed == 1


def test_the_map_totals_the_summarys_own_counts():
    """The map is the summary laid out down the file: the two cannot disagree."""
    comparison = mixed_rows()
    drawn = comparison.map(7)
    summary = comparison.summary
    assert sum(drawn.changed) + sum(drawn.added) + sum(drawn.removed) == (
        summary.changed + summary.added + summary.removed
    )
    assert drawn.rows == summary.rows


def test_more_buckets_than_rows_leaves_buckets_empty():
    """A rail taller than the file has bands with nothing in them, not a failure."""
    drawn = ten_rows(3).map(40)
    assert len(drawn.changed) == 40
    assert sum(drawn.changed) == 1


def test_the_map_is_over_the_full_alignment_whatever_a_lens_shows():
    """A map of the filtered view would report that the differences are everywhere.

    So it takes no lens: it is one question about the alignment, asked in
    alignment indices, and windows taken under either lens leave it alone.
    """
    comparison = ten_rows(3, 7)
    before = comparison.map(5)
    comparison.window(start=0, count=20, lens=CLOSE)
    comparison.window(start=0, count=20, lens=WHOLE_FILE)
    assert comparison.map(5) == before


def test_two_identical_files_have_a_map_with_nothing_on_it():
    drawn = ten_rows().map(5)
    assert drawn.changed == drawn.added == drawn.removed == [0] * 5


def test_a_comparison_with_no_rows_at_all_still_answers():
    """No alignment to bucket is an empty map rather than a division by nothing."""
    empty = table(("id", "name"))
    drawn = compare(empty, empty, KEYED).map(3)
    assert (drawn.rows, drawn.changed, drawn.first) == (0, [0, 0, 0], [None] * 3)


def test_a_map_of_no_buckets_is_not_a_question():
    with pytest.raises(ValueError):
        ten_rows(3).map(0)
