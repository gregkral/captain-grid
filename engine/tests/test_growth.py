"""The scaling guard's own retry: a stall costs another look, never a verdict.

The phases here cost nothing: each moves a clock of its own by what it plants, and
``growth`` reads that clock instead of ``perf_counter``. Sleeping the cost was
what these tests did until a shared CI runner read a planted 4x as 1.29x and a
planted 1x as 2.00x (issue 29), which tested the runner rather than the retry.
"""

from collections.abc import Callable

from scaling import ATTEMPTS, REPEATS, growth

STEADY = 1.0
"""A phase's cost at one row, or at any row count when it does not grow.

One that grows grows with the square of its rows, so twice the rows is four
times the time: clear of ``PROPORTIONAL`` on either side, so what is tested is the
retry and not the fixture."""

STALL = 6.0
"""What a stall adds to one run: enough to move a ratio to either side of ``PROPORTIONAL``."""


class Clock:
    """Time that passes only when a phase says it does."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def phase(
    clock: Clock, *, grows: bool, stalled: int | None = None, stalls: int = 1
) -> Callable[[int], None]:
    """A phase that grows with its rows or not, its first ``stalls`` measurements stalled
    at ``stalled``."""
    calls = 0

    def run(rows: int) -> None:
        nonlocal calls
        calls += 1
        early = calls <= stalls * 2 * REPEATS
        clock.now += STEADY * (rows**2 if grows else 1) + (
            STALL if early and rows == stalled else 0
        )

    return run


def test_a_stall_that_looks_like_growth_is_measured_again() -> None:
    clock = Clock()
    measured = growth(phase(clock, grows=False, stalled=2), 1, 2, proportional=False, clock=clock)
    assert not measured.proportional, f"a stall was reported as growth: {measured}"


def test_a_stall_that_hides_growth_is_measured_again() -> None:
    clock = Clock()
    measured = growth(phase(clock, grows=True, stalled=1), 1, 2, proportional=True, clock=clock)
    assert measured.proportional, f"a stall hid the growth: {measured}"


def test_a_stall_on_every_attempt_but_the_last_is_measured_again() -> None:
    clock = Clock()
    stalled = phase(clock, grows=True, stalled=1, stalls=ATTEMPTS - 1)
    measured = growth(stalled, 1, 2, proportional=True, clock=clock)
    assert measured.proportional, f"two stalls in a row hid the growth: {measured}"


def test_growth_that_is_there_every_time_is_reported() -> None:
    clock = Clock()
    measured = growth(phase(clock, grows=True), 1, 2, proportional=False, clock=clock)
    assert measured.proportional, f"growth was measured away: {measured}"
    assert measured.ratio == 4, f"the clock read something other than the planted cost: {measured}"


def test_no_growth_every_time_is_reported() -> None:
    clock = Clock()
    measured = growth(phase(clock, grows=False), 1, 2, proportional=True, clock=clock)
    assert not measured.proportional, f"growth was invented: {measured}"
    assert measured.ratio == 1, f"the clock read something other than the planted cost: {measured}"
