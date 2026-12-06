"""Timing one phase at two row counts, and saying whether it grew with the rows.

ADR-0011's central constraint is that no Python reads a cell value: every
verdict is an expression polars runs over a column. A per-row loop is the one
regression that gives back two orders of magnitude at the budget (ADR-0010) and
the one that costs nothing visible in a test fixture of four rows, so it has to
be caught by its shape rather than by its wall clock.

The shape is the growth between two row counts. Doubling the rows doubles the
work a per-row loop does, and the loop is all the work, so its time doubles with
them. The engine's own time does not: the join, the plan and the collect carry a
cost the rows do not move, and what is left is spread over every core. Measured
on the dev machine (2026-09-13), at 25,000 and 50,000 rows:

* the keyed comparison: 1.77 - 1.78, in 44ms and 79ms
* the unkeyed comparison: 1.37 - 1.41
* the same four verdicts reached by a Python loop over the rows: 2.05 - 2.08

``PROPORTIONAL`` sits between them. What that catches is a loop the comparison
*runs on*, which is the regression ADR-0011 is about; a loop over a handful of
rows at the edge of an otherwise expression-shaped pipeline is diluted by
everything around it and is not what this is watching for.

**The band is narrower than it was, and the reason is a win.** On 2026-09-11 the
keyed comparison grew 1.37 - 1.48 and took 332ms at 25,000 rows; the fixed cost
doing that diluting was the megabytes of plan an inlined bundle of value
expressions built per column, which the staged read removed — the same
comparison is now 44ms, and what is left of it is mostly work that really is
proportional to the rows. So
the clock separates the two shapes by less than it used to, and the guard that
holds at any size is ``test_the_comparison_path_holds_no_per_row_construct`` in
``test_scaling.py``: it reads the call out of the syntax tree and needs no
margin at all.

The check is a ratio and not a duration because the absolute numbers say nothing
useful: at these sizes a naive Python loop is *faster* than the engine in wall
clock, and only the growth tells them apart.

Nothing here knows what a comparison is. A phase is any callable taking a row
count, which is what lets the same guard be pointed at the engine and at a
deliberate per-row loop and asked the same question about both.
"""

import os
import time
from collections.abc import Callable
from dataclasses import dataclass

import pytest

ON_A_CI_RUNNER = pytest.mark.xfail(
    "CI" in os.environ,
    reason=(
        "a shared runner's neighbours move a millisecond ratio past PROPORTIONAL either way, "
        "so timing on a shared CI runner reads noise as growth"
    ),
    strict=False,
)
"""For a test timed in milliseconds: a shared runner of two to four cores is too noisy
to tell growth from noise, so there the guard reports and does not gate. It gates
in `make check` on a developer's machine, where it was calibrated.

Nothing tried here held on a busy machine (issue 29, 2026-09-27; the dev Mac with
fourteen spinning processes on its ten cores, polars on four threads):

* More runs: the fastest of 25 at each size still read a sort that does not grow
  at 2.72x and a filter at 14.55x, and a loop beside a sort at 1.77x. A stall on
  a shared machine lasts longer than a run does.
* The calling thread's CPU time (``time.thread_time``): clear of stalls, and it
  took the keyed comparison to 1.02 - 1.07x against 1.77x and up for a loop. But
  a ``map_elements`` behind a join, or under the streaming engine the reader
  sinks through, runs on polars' own threads and read 1.01x: blind to the very
  loop this guards against.
* The whole process's CPU time: every thread's work summed takes away the
  spread over cores the band depends on, and the keyed comparison read 1.89x.

Quiet, the guard held on two polars threads, but only just: the engine read
1.84x at most and the loops 1.95x at least. None of this was measured on a
runner. The dev Mac stood in for one, so that the failures in CI came from the
neighbours and not from the cores is inferred and not shown. Either way the
guard gates only where it was calibrated."""

PROPORTIONAL = 1.9
"""Above this, a doubling of rows doubled the time and Python is reading rows."""


@dataclass(frozen=True)
class Growth:
    """What one phase cost at two row counts, and the ratio between them."""

    small: int
    large: int
    small_seconds: float
    large_seconds: float

    @property
    def ratio(self) -> float:
        return self.large_seconds / self.small_seconds

    @property
    def proportional(self) -> bool:
        """The time grew with the row count: something is working a row at a time."""
        return self.ratio >= PROPORTIONAL

    def __str__(self) -> str:
        return (
            f"{self.small:,} rows in {self.small_seconds * 1000:.0f}ms, "
            f"{self.large:,} in {self.large_seconds * 1000:.0f}ms "
            f"— {self.ratio:.2f}x for twice the rows (proportional at {PROPORTIONAL}x)"
        )


REPEATS = 3
"""Timed runs at each size, of which the fastest is kept.

Three rather than two since the comparison came down to 44ms: the band around
``PROPORTIONAL`` is narrow enough that a stalled run has to be thrown away
rather than averaged in, and three runs of 59ms is still nothing to pay."""


ATTEMPTS = 3
"""Measurements taken at most before a verdict the caller did not expect stands."""


def growth(
    phase: Callable[[int], object],
    small: int,
    large: int,
    *,
    proportional: bool,
    clock: Callable[[], float] = time.perf_counter,
) -> Growth:
    """Time ``phase`` at both row counts and report how much the doubling cost it.

    ``proportional`` is the verdict the caller expects, and a measurement that
    disagrees with it is taken again, up to ``ATTEMPTS`` in all, and the last one
    reported. A deliberate loop sits at 1.96x against a threshold of 1.9, so one
    stall in a busy suite was enough to read it as 1.84x and fail the build with
    nothing changed (2026-09-22) — and timing more rows did not widen the margin,
    it narrowed it. Two attempts were not enough either: a loop beside a window
    read 1.83x on both, in a full suite (2026-09-26). What the retry cannot do is
    hide a real change of shape: a loop that has come back grows on every
    attempt, and so fails on every one.

    ``clock`` is what the time is read off. A test of this function passes one
    its phases move by exactly what they plant, so a coarse or busy timer cannot
    blur the cost it is testing the retry against (issue 29).
    """
    measured = _timed(phase, small, large, clock)
    for _ in range(ATTEMPTS - 1):
        if measured.proportional == proportional:
            break
        measured = _timed(phase, small, large, clock)
    return measured


def _timed(
    phase: Callable[[int], object], small: int, large: int, clock: Callable[[], float]
) -> Growth:
    """One measurement: the two sizes interleaved, the fastest run of each kept.

    Interleaved so a machine that stalls mid-suite loses a run rather than
    reporting the stall as growth, and the one-off costs of the first call —
    polars spinning up a thread pool — are dropped with it.
    """
    fastest = {small: float("inf"), large: float("inf")}
    for _ in range(REPEATS):
        for size in (small, large):
            started = clock()
            phase(size)
            fastest[size] = min(fastest[size], clock() - started)
    return Growth(small, large, fastest[small], fastest[large])
