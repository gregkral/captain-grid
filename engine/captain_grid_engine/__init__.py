"""Captain Grid's polars diff engine (ADR-0011).

Nothing here may import polars: jemalloc, polars' allocator, reads ``ALLOCATOR``
once, when polars loads, and every way the engine starts loads this package
first (ADR-0087).
"""

import os

ALLOCATOR = "_RJEM_MALLOC_CONF"
"""The variable jemalloc reads its settings from.

Polars puts its own default before the value it finds here, and jemalloc takes
the last value of each setting, so the value here wins.
"""

GIVES_BACK = "dirty_decay_ms:0,muzzy_decay_ms:0"
"""jemalloc gives freed memory back to the system at once, not when the process allocates again.

Measured (2026-10-23, dev machine, macOS arm64, polars 1.44.2), 1,000 windows of
200 rows at random places in ``biga.parquet`` (904,288 x 54) in a [[viewer]]:
764 MB with polars' default, 190 MB with this, and the number does not fall when
the engine is idle (ADR-0087). Muzzy is 0 too, because Linux counts muzzy pages
in the RSS. On Windows polars uses mimalloc, and the variable does nothing.
"""

# A value that the user set is kept.
os.environ.setdefault(ALLOCATOR, GIVES_BACK)
