"""A window over two [[block]]s holds the memory of two blocks, not of the file.

The window tests count the rows a table collects (``test_windows.py``), and
that count cannot see this fault: polars handed back two blocks and the count
was right, but to slice them it had decoded the whole file. So this test goes
by what the user feels, the engine's peak memory, and not by how polars plans
the read.

Each measurement runs in a child process, so that its peak is its own and not
the peak of the whole pytest run (``budget.scrolled``). The child opens a generated parquet in a
[[viewer]] and asks for windows spread across the file; one child's windows
each need two blocks, the other's need one. One block alone never had the
fault, so the second child is the baseline the first is held to.
"""

import sys

import pytest
from budget import scrolled, wide

ROWS, COLUMNS = 150_000, 20
"""The fixture: long and wide enough that a whole-file decode costs many times two blocks.

Measured (2026-10-20, dev machine, polars 1.44.2), ten windows of two hundred
rows: when the block read decoded the whole file, the two-block child peaked
at 1,155 MB against 113 MB for the one-block child, **10.2x**; now it peaks at
125 MB against 114 MB, **1.1x**. The two children take 0.7 s. Smaller shapes
close the gap the test needs (100,000 x 10 was 4.2x).
"""

WINDOWS = 10
"""How many windows a child asks for, of ``budget.VIEWER_WINDOW_ROWS`` rows each."""

AT_MOST = 2.0
"""How many times the one-block child's peak the two-block child may reach.

Two sits between the ratios measured at ``ROWS``, with room on both sides: a
process's peak moves by tens of MB from run to run, and a whole-file decode
adds a gigabyte.
"""


@pytest.mark.skipif(sys.platform == "win32", reason="the peak is measured by ru_maxrss: ticket 30")
def test_a_window_over_two_blocks_holds_no_more_than_a_window_over_one(tmp_path):
    path = tmp_path / "wide.parquet"
    wide(ROWS, COLUMNS).write_parquet(path)

    two, one = (scrolled(path, ROWS, WINDOWS, blocks).peak_gigabytes for blocks in (2, 1))

    assert two <= AT_MOST * one, f"two blocks a window peaked at {two:.3f} GB, one at {one:.3f} GB"
