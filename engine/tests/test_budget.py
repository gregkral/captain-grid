"""The budget, asserted: what ADR-0010 allows, against what this machine measures.

`budget.py` is the instrument; this is the verdict. An assertion per number the
budget names — reading and comparing a 500,000 x 25 pair inside about 30
seconds, and inside about 4 GB — one for the sort a user asks for next, which is
a [[lens]] and so costs a window rather than a recomputation (25b), and one that
closes ADR-0017's open measurement: reading every column as text is the ruling,
and what it costs is a figure this suite takes and prints whether or not it
likes it.

**Skipped unless asked for.** A run writes and reads two workbooks of twelve and
a half million cells, so it is minutes and gigabytes rather than the second the
rest of the suite costs, and it would make `make check` unusable. `make budget`
sets ``CAPTAIN_GRID_BUDGET`` and runs this file; nothing else does.

A failure here is a statement about the engine on this machine and not a broken
test. Issue 18 is where a missed number gets brought back inside the line; this
is where it stops being an opinion.

The whole run is one module-scoped fixture because the pair costs minutes to
read and every assertion is about the same pass over it.
"""

import os

import pytest
from budget import (
    COLUMNS,
    DRAG_GIGABYTES,
    DRAG_MILLISECONDS,
    DRAG_VIEWER,
    DRAG_WIDE,
    GIGABYTES,
    GROWTH,
    OPEN_GIGABYTES,
    ROWS,
    SCROLL_GIGABYTES,
    SECONDS,
    SORT_SECONDS,
    TALLER,
    WIDE_GIGABYTES,
    WIDE_KEYED,
    WIDE_UNKEYED,
    WORKBOOK_HELD_GIGABYTES,
    WORKBOOK_PEAK_GIGABYTES,
    WORKBOOK_SECONDS,
    Run,
    measure,
)

ENABLED = "CAPTAIN_GRID_BUDGET"
"""Set by `make budget`. Its absence is what keeps this out of every other run."""

ROWS_OVERRIDE, COLUMNS_OVERRIDE = "CAPTAIN_GRID_BUDGET_ROWS", "CAPTAIN_GRID_BUDGET_COLUMNS"
"""A smaller pair, for checking the harness itself without paying for the budget."""

pytestmark = pytest.mark.skipif(
    ENABLED not in os.environ,
    reason=f"the budget harness runs on demand: make budget (or set {ENABLED})",
)


@pytest.fixture(scope="module")
def run() -> Run:
    """One measured run, shared by every assertion about it."""
    measured = measure(
        rows=int(os.environ.get(ROWS_OVERRIDE, ROWS)),
        columns=int(os.environ.get(COLUMNS_OVERRIDE, COLUMNS)),
    )
    print(f"\n{measured}\n")
    return measured


def test_the_run_measures_with_sampling_on(run: Run) -> None:
    """The ceilings are met while the engine samples its memory, as for the tab in front
    (ADR-0098). If no notification came, the run did not show that sampling costs nothing."""
    assert run.memory_notifications, f"the engine sent no engine memory notification\n{run}"


def test_reading_and_comparing_stays_inside_the_wall_clock(run: Run) -> None:
    """ADR-0010's first number: the pair opens before the user wonders if it hung."""
    assert run.meets_wall_clock, (
        f"read + compare took {run.seconds:.1f}s against a budget of {SECONDS:.0f}s\n{run}"
    )


def test_peak_memory_stays_inside_the_budget(run: Run) -> None:
    """ADR-0010's third number: a diff tool that evicts the user's language servers
    has not succeeded."""
    assert run.meets_memory, (
        f"peak memory reached {run.peak:.2f} GB against a budget of {GIGABYTES:.0f} GB\n{run}"
    )


def test_a_sort_costs_a_window_and_not_a_recomputation(run: Run) -> None:
    """A sort is a [[lens]] (25b): the first window under one stays inside a second."""
    assert run.sort_seconds <= SORT_SECONDS, (
        f"the first sorted window took {run.sort_seconds:.2f}s against {SORT_SECONDS:.0f}s\n{run}"
    )


def test_scrolling_a_wide_file_in_a_viewer_stays_under_its_ceiling(run: Run) -> None:
    """A [[viewer]] holds the [[block]]s near what the user sees, not the file.

    The ceiling and what it was set from are at ``SCROLL_GIGABYTES``.
    """
    assert run.viewing is not None, "the run did not scroll the viewer fixture"
    assert run.viewing.peak_gigabytes <= SCROLL_GIGABYTES, (
        f"the viewer peaked at {run.viewing.peak_gigabytes:.2f} GB "
        f"against a ceiling of {SCROLL_GIGABYTES:.2f} GB\n{run}"
    )


def test_opening_a_wide_csv_in_a_viewer_stays_under_its_ceilings(run: Run) -> None:
    """The cold open converts the csv to its [[normalised parquet]]; the warm open finds it
    kept, and fits its columns (ADR-0029). Each has its own ceiling on its peak footprint
    (``OPEN_GIGABYTES``)."""
    assert run.opening is not None, "the run did not open the viewer fixture"
    for opened in (run.opening.cold, run.opening.warm):
        ceiling = OPEN_GIGABYTES[opened.label]
        assert opened.peak_gigabytes <= ceiling, (
            f"{opened.label} peaked at {opened.peak_gigabytes:.2f} GB "
            f"against a ceiling of {ceiling:.2f} GB\n{run}"
        )


def test_opening_a_taller_csv_grows_with_the_height_and_not_the_width(run: Run) -> None:
    """``TALLER`` times the rows costs about ``TALLER`` times the peak, and no more (``GROWTH``)."""
    assert run.opening is not None, "the run did not open the viewer fixture"
    assert run.opening.growth <= GROWTH, (
        f"opening {TALLER}x the rows peaked at {run.opening.growth:.2f}x "
        f"against {GROWTH:.1f}x\n{run}"
    )


def test_opening_a_wide_workbook_cold_stays_under_its_ceilings(run: Run) -> None:
    """The child converts the workbook and exits (ADR-0088), so the engine holds about what a
    csv leaves. Each of the time, the peak and the footprint held after has its ceiling
    (``WORKBOOK_SECONDS``, ``WORKBOOK_PEAK_GIGABYTES``, ``WORKBOOK_HELD_GIGABYTES``)."""
    assert run.workbook is not None, "the run did not open the viewer's workbook"
    opened = run.workbook
    assert opened.seconds <= WORKBOOK_SECONDS, (
        f"the workbook opened in {opened.seconds:.1f}s against {WORKBOOK_SECONDS:.1f}s\n{run}"
    )
    assert opened.peak_gigabytes <= WORKBOOK_PEAK_GIGABYTES, (
        f"the workbook's open peaked at {opened.peak_gigabytes:.2f} GB "
        f"against {WORKBOOK_PEAK_GIGABYTES:.2f} GB\n{run}"
    )
    assert opened.held_gigabytes <= WORKBOOK_HELD_GIGABYTES, (
        f"the engine held {opened.held_gigabytes:.2f} GB after the workbook's open "
        f"against {WORKBOOK_HELD_GIGABYTES:.2f} GB\n{run}"
    )


def test_the_wide_pair_is_compared_unkeyed_and_keyed(run: Run) -> None:
    """The measurement is taken, so that the two tests below have both cases to assert."""
    assert [wide.label for wide in run.comparing] == [WIDE_UNKEYED, WIDE_KEYED]


def test_comparing_a_wide_pair_stays_under_its_memory_ceiling(run: Run) -> None:
    """Each case has its own ceiling on its peak (``WIDE_GIGABYTES``)."""
    for wide in run.comparing:
        assert wide.meets_memory, (
            f"{wide.label} peaked at {wide.peak_gigabytes:.2f} GB "
            f"against a ceiling of {WIDE_GIGABYTES[wide.label]:.2f} GB\n{run}"
        )


def test_comparing_a_wide_pair_stays_under_its_time_ceiling(run: Run) -> None:
    """Less memory is not paid for with waiting (``WIDE_SECONDS``)."""
    for wide in run.comparing:
        assert wide.meets_wall_clock, (
            f"{wide.label} took {wide.seconds:.1f}s against a ceiling of {wide.ceiling:.1f}s\n{run}"
        )


def test_a_fast_drag_is_measured_in_a_viewer_and_in_the_wide_comparison(run: Run) -> None:
    """The measurement is taken, so that the two tests below have both cases to assert."""
    assert [drag.label for drag in run.dragging] == [DRAG_VIEWER, DRAG_WIDE]


def test_a_fast_drag_keeps_no_more_than_its_ceiling(run: Run) -> None:
    """After 1,000 windows at random places, the engine gives back what it freed (ADR-0087).
    Each case has its own ceiling (``DRAG_GIGABYTES``)."""
    for drag in run.dragging:
        assert drag.meets_memory, (
            f"{drag.label} kept {drag.drag_gigabytes:.2f} GB "
            f"against a ceiling of {DRAG_GIGABYTES[drag.label]:.2f} GB\n{run}"
        )


def test_a_fast_drag_shows_each_window_in_time(run: Run) -> None:
    """Less memory is not paid for with a slower scroll. Each case has its own ceiling
    (``DRAG_MILLISECONDS``)."""
    for drag in run.dragging:
        assert drag.meets_wall_clock, (
            f"{drag.label} took {drag.milliseconds:.2f} ms a window "
            f"against {DRAG_MILLISECONDS[drag.label]:.1f} ms\n{run}"
        )


def test_the_cost_of_reading_every_column_as_text_is_recorded(run: Run) -> None:
    """ADR-0017's open measurement, taken at the budget's own size.

    No budget is asserted on it, because neither ADR states one: ADR-0010
    budgets the read and the comparison together, and ADR-0017 rules that text
    is what the reader hands over whatever it costs. What this holds is that the
    figure was actually taken — both reads timed, on the budget pair — so the
    ratio the ADR quotes has a run behind it rather than a belief.
    """
    assert run.text is not None, "the run reported no text-against-native figure"
    assert run.text.text_seconds > 0 and run.text.native_seconds > 0
    assert str(run.text) in "\n".join(run.notes), "the figure was measured and not recorded"
