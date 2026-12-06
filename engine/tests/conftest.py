"""The ``hypothesis`` profiles: derandomised for ``make check``, large for ``make fuzz``.

``check`` is loaded unless ``CAPTAIN_GRID_HYPOTHESIS`` names another, so the gate
runs the same examples every time and never fails at random. ``fuzz`` is what
``make fuzz`` names: a fresh seed each run and ``CAPTAIN_GRID_FUZZ_EXAMPLES``
examples a property, five thousand unless it says: about fifteen minutes.

It also loads the engine before any test loads polars, so that the tests run
with the engine's allocator setting, as the user does (ADR-0087).
"""

import captain_grid_engine  # noqa: F401

# isort: split
import os

from hypothesis import HealthCheck, settings

# Every example writes files and reads them back, so the time one takes is the
# disk's as much as the engine's: no deadline, and no complaint about a slow draw.
UNHURRIED = (HealthCheck.too_slow, HealthCheck.data_too_large)

settings.register_profile(
    "check",
    max_examples=100,
    derandomize=True,
    database=None,
    print_blob=False,
    deadline=None,
    suppress_health_check=UNHURRIED,
)
settings.register_profile(
    "fuzz",
    max_examples=int(os.environ.get("CAPTAIN_GRID_FUZZ_EXAMPLES", "5000")),
    # Said outright: hypothesis derandomises by default wherever CI is set, and
    # a fuzz run in CI that replayed one seed would search nothing new.
    derandomize=False,
    database=None,
    print_blob=True,
    deadline=None,
    suppress_health_check=UNHURRIED,
)
settings.load_profile(os.environ.get("CAPTAIN_GRID_HYPOTHESIS", "check"))
