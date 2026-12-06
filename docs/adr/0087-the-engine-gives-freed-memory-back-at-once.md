---
Status: accepted
---

# The engine gives freed memory back at once

A user dragged the scrollbar of a [[viewer]] on `biga.parquet` (904,288 x 54) up and down. The engine went from 155 MB to 637 MB in Activity Monitor and did not go down when the user stopped. **The engine now sets jemalloc's `dirty_decay_ms:0,muzzy_decay_ms:0` before it imports polars, on every platform and for the viewer and the comparison alike.** A value the user already set in `_RJEM_MALLOC_CONF` is kept.

**The cause is the allocator, not the [[block]]s.** Polars uses jemalloc on macOS and Linux. Its default keeps freed memory for up to one second, but it gives that memory back only when the process allocates again. On macOS, jemalloc cannot use a background thread to give it back. So an idle engine keeps all the memory it freed. Measured on 2026-10-23 (dev machine, macOS arm64, polars 1.44.2): 1,000 windows of 200 rows at random places in `biga.parquet`, with all 256 blocks held. The blocks' data is 19 MB.

| jemalloc setting | footprint after the windows | 3 s later | ms per window |
|---|---|---|---|
| polars' default | 764 MB | 764 MB | 2.8 |
| `dirty_decay_ms:100,muzzy_decay_ms:100` | 623 MB | 623 MB | 2.8 |
| `dirty_decay_ms:0,muzzy_decay_ms:0` | 190 MB | 190 MB | 3.2 |

**How it takes effect.** The package (`captain_grid_engine/__init__.py`) sets `_RJEM_MALLOC_CONF` when it loads. Polars, when it loads, puts its own default (`dirty_decay_ms:500,muzzy_decay_ms:1000`) before the value it finds in the variable, and jemalloc takes the last value of each setting. So the engine's value wins, and a value the user set wins in the same way. Every way the engine starts loads the package before polars: `python -m captain_grid_engine`, the `captain-grid` command, and the tests through `conftest.py` and `budget.py`. Measured on `biga.parquet` with the value set by the package: 190 MB, so the fallback to `spawnEngine` was not necessary.

**The comparison keeps the setting.** Measured on 2026-10-23 with `make budget` (ADR-0010 has the table), two runs with the setting and one with polars' default. The wide pair, 900,000 x 54, takes 10.41 to 10.43s unkeyed against 10.50s before, and 6.26 to 6.34s keyed against 6.43s, inside its ceilings of 16.2s and 9.3s (`budget.WIDE_SECONDS`). Its peak RSS falls from 2.16 GB to 1.60 GB unkeyed and from 2.78 GB to 1.59 GB keyed, and it holds 0.17 GB after the comparison against 1.19 to 1.31 GB. After 1,000 windows at random places, the keyed comparison holds 0.96 GB against 2.74 GB, at 37.1 ms a window against 34.5 ms. The viewer holds 0.54 GB against 0.79 GB, at 19.2 ms a window against 17.3 ms. Neither drag meets the spec's 4 ms a window, with or without the setting, because of the files' shape (ADR-0010).

Any decay above 0 keeps memory while the engine is idle, so only 0 fixes it. Muzzy is set to 0 too, because Linux counts muzzy pages in the RSS until the kernel takes them. On Windows polars uses mimalloc, and the setting does nothing.

**Considered Options**: *copy each block so that it does not keep the decoded pages it came from* (rejected — 249 MB, and with a decay of 0 it saves nothing: 191 MB against 190 MB); *hold 64 blocks, not 256* (rejected alone — 313 MB that stays when idle, and more re-reads under the differences [[lens]]); *set the variable in `spawnEngine`* (rejected — the tests, `make budget` and the `captain-grid` command would not measure what the user runs).

**Consequences**: each allocation that frees memory now pays to give it back. ADR-0010 measured a cold open 1 s slower and a warm open 0.2 s slower with a decay of 0, and a window takes 0.4 ms more. The change is kept only while every time ceiling in `make budget` stays green, the drag's included (`budget.DRAG_MILLISECONDS`, the measured time plus 20 %, because the budget's files do not meet 4 ms a window with or without the setting). If the comparison misses its time ceiling, the comparison keeps polars' default, and this ADR says why.
