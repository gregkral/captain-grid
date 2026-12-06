"""``make test-streaming`` runs the suite on polars' streaming engine, polars 2's default.

The target sets ``POLARS_ENGINE_AFFINITY``, and polars 1.44.2 reads that
variable itself, in the pytest process and in each child the tests start, so
neither the conftest nor the engine's entry point sets the engine. These tests
show that each ``collect()`` runs on the streaming engine: with polars' verbose
log on, only that engine writes ``polars-stream``. Under ``make test`` they skip.
"""

import os
import subprocess
import sys

import polars as pl
import pytest

STREAMING = os.environ.get("POLARS_ENGINE_AFFINITY") == "streaming"
"""True under ``make test-streaming``."""

pytestmark = pytest.mark.skipif(
    not STREAMING, reason="only make test-streaming turns the streaming engine on"
)

_COLLECT = 'pl.LazyFrame({"a": [1, 2, 3]}).group_by("a", maintain_order=False).len().collect()'
"""A query that each engine runs and that writes to the verbose log, as the child runs it."""

_STREAM_LOG = "polars-stream"
"""What the streaming engine writes to the verbose log, and the default engine does not."""


def test_the_streaming_engine_runs_a_collect_in_the_test_process(capfd):
    with pl.Config(verbose=True):
        pl.LazyFrame({"a": [1, 2, 3]}).group_by("a", maintain_order=False).len().collect()

    assert _STREAM_LOG in capfd.readouterr().err


def test_the_streaming_engine_runs_a_collect_in_an_engine_child():
    done = subprocess.run(
        [sys.executable, "-c", f"import captain_grid_engine, polars as pl; {_COLLECT}"],
        env={**os.environ, "POLARS_VERBOSE": "1"},
        capture_output=True,
        text=True,
        check=True,
    )

    assert _STREAM_LOG in done.stderr
