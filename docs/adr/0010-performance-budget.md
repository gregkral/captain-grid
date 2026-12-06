# Half a million rows by twenty-five columns is the budget, and the unkeyed path does not meet it

Captain Grid exists because the tools that already diff tabular data are slow, and ADR-0002 chose an in-process native dataframe engine over a Python subprocess on that argument. But "as fast as possible" is not a claim anything can be checked against, so it has never been checked. This ADR gives the speed argument a number.

**Performance is a design input here, not a tuning phase.** Every decision this project records is checked against the numbers below before it is taken, and the ones that have been taken since show what that means in practice: the engine is a Python polars process because the alternative had no maintained fast reader (ADR-0011); the engine is written in expressions because a per-row Python loop gives back two orders of magnitude (ADR-0011); the front end receives windows rather than data because 500,000 rows cannot cross a boundary or enter a webview (ADR-0011); the default view is the differences because painting a file the user did not ask to see is work nobody wanted (ADR-0012); profile edits are staged because re-pairing every row three times to set three key columns is three times the work the user asked for (ADR-0013). A design that is elegant and misses the budget is the wrong design, and the budget is what makes that judgement available rather than arguable.

**The budget is 500,000 rows by 25 columns, on both sides, from `.xlsx`.** That is the file Captain Grid has to open without the user wondering whether it has hung. Against it:

- **Reading and comparing completes within about 30 seconds**, with progress visible throughout — a user who can see the work happening will wait; one staring at a frozen pane will not.
- **The view never blocks for more than about 100ms at a time.** Scrolling, sorting, filtering, freezing a column and jumping the difference cursor to row 400,000 all stay responsive, whatever the file size. This is the harder half of the budget and the one that actually decides whether the extension feels fast.
- **Peak memory stays under about 4GB.** The extension host is shared with the rest of the user's VS Code session; a diff tool that evicts their language servers has not succeeded.

These were targets, not measurements, until `src/core/prototypes/scale.prototype.mjs` was built to turn them into numbers (`npm run scale`, **both since deleted with the engine they measured — the paragraph below names what replaced them**). What it reports, on 2026-09-08: the **keyed path meets the budget with room to spare** — 500,000 x 25 both sides in 4.3s at 1.0 GB in memory — and the whole `.xlsx` round trip (read both sides with SheetJS, then diff) comes in at **24.2s and 3.63 GB peak**, inside both numbers but with no margin. Reading is 19.6s of that 24.2s: the reader is the budget, and the comparison is a rounding error next to it.

**The engine that replaced it is measured by `make budget`, and it meets both numbers.** `engine/tests/budget.py` is that harness ported onto the Python polars engine of ADR-0011 — it writes a 500,000 x 25 `.xlsx` pair, reads both sides, compares them keyed, asks for the first [[window]], and asserts the two numbers above. It runs on demand: a run is minutes and gigabytes, which is not something `make check` can carry. On 2026-09-14, on a developer machine (python 3.14.7, macOS arm64, polars 1.44.1):

| phase | wall clock | peak RSS as it ended |
|---|---|---|
| read both sides | 6.7s | 1.95 GB |
| compare, keyed | 2.4s | 3.18 GB |
| summary and first window | 0.0s | 3.18 GB |
| **read and compare** | **9.2s** against ~30s | **3.18 GB** against ~4 GB |

On 2026-09-16, the same machine and versions, with a free-text `description` column added to the pair and each column's longest values (ADR-0029) now found on the open path:

| phase | wall clock | peak RSS as it ended |
|---|---|---|
| read both sides | 7.07s | 1.97 GB |
| longest values, both sides | 0.26s | 2.37 GB |
| compare, keyed | 2.58s | 3.41 GB |
| summary and first window | 0.07s | 3.41 GB |
| **read and compare** | **10.0s** against ~30s | **3.41 GB** against ~4 GB |

Peak RSS is the whole process's high-water mark as each phase ended, not that phase's own footprint — a high-water mark never falls. Read down the column for where the memory was reached, not for how much each phase held.

On 2026-10-20, on the same machine (python 3.14.7, macOS arm64, polars 1.44.2), `make budget` also scrolls a [[viewer]]. The viewer opens a generated parquet of 900,000 x 54 text columns. This file has the shape of `biga.parquet`, which took the engine to 3.7 GB. The viewer asks for 100 windows of 200 rows across the file, and each window needs two [[block]]s. This phase runs in its own process, so its peak is the viewer's and not the comparison's. It asserts a ceiling of 0.75 GB (`budget.VIEWER_GIGABYTES`):

| phase | wall clock | peak RSS as it ended | RSS after |
|---|---|---|---|
| read both sides | 7.72s | 2.92 GB | |
| longest values, both sides | 0.29s | 3.12 GB | |
| compare, keyed | 2.45s | 3.90 GB | |
| summary, first and sorted window | 0.25s | 3.90 GB | |
| **read and compare** | **10.7s** against ~30s | **3.90 GB** against ~4 GB | |
| scroll the viewer, its own process | 1.82s | **0.49 GB** against 0.75 GB | 0.49 GB |

With the block read as it was before the fix that makes a window read only its blocks, the same viewer phase peaked at 5.25 GB, kept 1.72 GB after the windows, and took 17.3s.

On 2026-10-20, the same machine and versions, `make budget` also opens a [[viewer]]. The file is the same 900,000 x 54 text columns, written as a csv (959 MB). Each open is what the viewer's `open` does (its columns and row count) and its first window, in its own process. A cold open has an empty cache, so it converts the csv to its [[normalised parquet]]. A warm open finds that parquet kept. A third open is warm, at 1,800,000 rows (two times the height), and its peak may be at most 2.2 times the warm open's (`budget.GROWTH`). Each peak includes the memory of python and polars, so a cost that is linear in the height shows as less than 2 times. The warm open is asserted against the viewer's ceiling of 0.75 GB. The cold open is reported, but not asserted (see below).

| phase, each its own process | wall clock | peak RSS |
|---|---|---|
| open the viewer, cold | 3.75s | 2.16 GB, not asserted |
| open the viewer, warm | 1.45s | **0.58 GB** against 0.75 GB |
| open 2x as tall, warm | 3.26s | 0.76 GB, **1.30x** the warm open against 2.2x |

On 2026-10-20, later, the same machine and versions, the open phases measure the peak *footprint* on macOS, not the peak RSS (`budget.footprint_peak`). The footprint is what Activity Monitor shows. Polars maps the whole csv into memory when it converts it. The RSS counts the clean pages of that map, so a cold open's RSS is always more than the csv's size. On this 959 MB csv, the lowest cold RSS measured was 1.18 GB. macOS drops those pages without a swap, so they do not slow the user's other apps. Linux has no peak footprint, so there the RSS is measured. The scroll and the comparison still measure the RSS.

| phase, each its own process | wall clock | peak footprint |
|---|---|---|
| open the viewer, cold | 3.75s | 0.80 GB, not asserted |
| open the viewer, warm | 1.51s | **0.48 GB** against 0.75 GB |
| open 2x as tall, warm | 3.95s | 0.72 GB, **1.48x** the warm open against 2.2x |

Before this change, the cold open peaked at 2.2 GB footprint. Each step was measured in its own process. The csv sink was not the cause: alone, it peaks at 0.86 GB footprint. These were the two causes:

1. Two steps decoded polars' row groups of 262,144 rows of all 54 columns at once: finding the [[column type]]s, and the cast of the text parquet to the typed one. Each peaked at about 1.8 GB. The fix: the csv's parquets are now written in row groups of 2,500 rows (`reader.ROW_GROUP`, which has the table of sizes), and the types are found on the streaming engine (`column_types.found`).
2. Polars sets jemalloc to keep freed memory for up to one second (`dirty_decay_ms:500,muzzy_decay_ms:1000`). Thus the steps of one open add up. In one cold open, the footprint after the sink was 0.64 GB, after the types 0.77 GB, and after the cast 0.98 GB, although each step had freed its memory.

After the fix, the cold open peaks at 0.73 to 0.75 GB in runs of the open alone (`reader.ROW_GROUP`), and at 0.80 GB in the `make budget` run above, after the comparison. This is at the ceiling, with no margin for the change from run to run. Thus the cold open is still not asserted.

A jemalloc decay of 0 (`_RJEM_MALLOC_CONF=dirty_decay_ms:0,muzzy_decay_ms:0`) was also measured, in runs of the open alone. The cold open then peaks at 0.44 GB, and the warm open at 0.29 GB. But the cold open takes 1 s more (2.7 s to 3.7 s), and the warm open 0.2 s more. This changes the engine's allocator, so it needs a spec of its own.

The types are found on the streaming engine for every format, so the comparison uses it too. Two `make budget` runs with this change read and compared the pair in 11.2s at 3.51 GB peak RSS, and in 12.0s at 3.96 GB. The table above has 10.7s and 3.90 GB. So the change to the comparison is not more than the change from run to run.

On 2026-10-20, the same machine and versions, `make budget` also compares a wide pair: 900,000 x 54 parquet, compared with a copy of itself. The pair has the shape of `biga.parquet` (904,288 x 54), which a user compared at 7.8 GB peak unkeyed and 5.0 GB keyed. Its first column is the key, `order_id`. One column in nine is a number, one in nine is a date, and the others are text. Each case runs in its own process: the read of both sides, then `compare`, the summary and the first window. The time is `compare`, the summary and the first window. The read of both sides comes before it, takes about 0.95s, and is not in the time. The memory after is read while the comparison is still held, as an open tab holds it. The ceilings are 4 GB, and the time measured here plus 10 % (`budget.WIDE_GIGABYTES`, `budget.WIDE_SECONDS`). `make budget` enforces them since ticket 03 of comparison-memory. Three runs of each case alone, and the `make budget` run:

| phase, each its own process | wall clock | peak RSS | RSS after |
|---|---|---|---|
| compare wide, unkeyed, three runs alone | 13.9 to 16.3s | 6.41 to 8.51 GB | 2.9 to 3.1 GB |
| compare wide, unkeyed, in `make budget` | 15.8s against 16.2s | **6.66 GB** against 4 GB | 3.20 GB |
| compare wide, keyed, three runs alone | 8.24 to 8.57s | 6.46 to 6.60 GB | 3.0 to 3.6 GB |
| compare wide, keyed, in `make budget` | 8.79s against 9.3s | **6.63 GB** against 4 GB | 3.19 GB |

The keyed peak is higher than biga's 5.0 GB, because of the number and date columns: the reading of a value stages more for them. The times are also higher than biga's 8.6s unkeyed and 6.5s keyed. The cause was not measured: it can be these columns, or a difference in what the user's 8.6s and 6.5s included. The unkeyed time moves by more than 10 % from run to run, so ticket 03 compares more than one run with its ceiling.

After comparison-memory (2026-10-20, the same machine, macOS 26.6 on arm64, 16 GB, polars 1.44.2), three `make budget` runs. The unkeyed alignment finds its anchors on a hash built 4 columns at a time (ticket 02, ADR-0015). The verdicts join only a batch's columns, each batch is collected before the next, and the lists of column keys are built only on the rows that differ (ticket 03, `compare._verdicts`):

| phase, each its own process | wall clock | peak RSS | RSS after |
|---|---|---|---|
| compare wide, unkeyed, before (above) | 13.9 to 16.3s | 6.41 to 8.51 GB | 2.9 to 3.2 GB |
| compare wide, unkeyed, after | 12.4 to 13.5s against 16.2s | **2.50 to 2.70 GB** against 4 GB | 1.06 to 1.26 GB |
| compare wide, keyed, before (above) | 8.24 to 8.79s | 6.46 to 6.63 GB | 3.0 to 3.6 GB |
| compare wide, keyed, after | 7.42 to 7.92s against 9.3s | **2.60 to 2.70 GB** against 4 GB | 1.32 to 1.45 GB |

In the same runs, the 500,000 x 25 pair read and compared in 10.4 to 11.4s at 3.28 to 3.36 GB.

On 2026-10-23 (the same machine, macOS arm64, polars 1.44.2), the engine gives the memory it frees back to the system at once (ADR-0087, jemalloc's `dirty_decay_ms:0,muzzy_decay_ms:0`). `make budget` now also measures a fast drag: 1,000 windows of 200 rows at random places (seed 1), in the viewer's 900,000 x 54 file and in the keyed wide comparison, each in its own process. Each memory ceiling is now the value measured with the setting plus 20 %, and the cold open is asserted too (`budget.SCROLL_GIGABYTES`, `OPEN_GIGABYTES`, `DRAG_GIGABYTES`, `WIDE_GIGABYTES`). Before is one `make budget` run with polars' default (`_RJEM_MALLOC_CONF=` set empty); after is two runs with the setting:

| phase, each its own process | before | after | ceiling |
|---|---|---|---|
| open the viewer, cold (peak footprint) | 0.78 GB, 3.77s | 0.33 GB, 4.29 to 4.53s | 0.40 GB |
| open the viewer, warm (peak footprint) | 0.50 GB, 1.63s | 0.31 GB, 1.78 to 1.81s | 0.38 GB |
| scroll the viewer (peak RSS) | 0.50 GB, 1.85s | 0.46 GB, 2.03 to 2.04s | 0.56 GB |
| drag the viewer (footprint after) | 0.79 GB, 17.3 ms a window | 0.54 GB, 19.2 ms a window | 0.66 GB, 23.1 ms |
| drag wide, keyed (footprint after) | 2.74 GB, 34.5 ms a window | 0.96 GB, 37.0 to 37.1 ms a window | 1.16 GB, 44.6 ms |
| compare wide, unkeyed (peak RSS) | 2.16 GB, 10.50s | 1.59 to 1.60 GB, 10.41 to 10.43s | 1.92 GB, 16.2s |
| compare wide, keyed (peak RSS) | 2.78 GB, 6.43s | 1.58 to 1.59 GB, 6.26 to 6.34s | 1.91 GB, 9.3s |

The 500,000 x 25 pair read and compared in 10.3s both times, at 3.33 GB peak before and 2.93 GB after. Every time ceiling stays green with the setting, so the comparison keeps it. The cold open is 0.5 to 0.8 s slower, the warm open 0.2 s, and a window of the drag about a tenth.

The spec of the setting asked for at most 4 ms a window in the drag. These files do not meet it, with the setting or without it, so the drag's time ceiling is the measured time plus 20 % (`budget.DRAG_MILLISECONDS`). The cause is the files' shape. The viewer scans a parquet in place, and this one has row groups of 128,572 rows of text that is different in each cell: the same file in row groups of 2,500 rows takes 2.3 ms a window. A window of the comparison costs about 36 ms at 54 columns whatever the row groups. On `biga.parquet`, a window takes 3.2 ms with the setting.

On 2026-10-24 (the same machine, macOS arm64, 16 GB, polars 1.44.2, fastexcel 0.21.0), the engine converts a workbook in a child process that exits when the parquet is written (ADR-0088). `make budget` now also opens the viewer's 900,000 x 54 text columns as a workbook (165 MB, inline text), cold, in its own process. The workbook is written once and kept, as the other fixtures are (`budget.wide_fixture`, `xlsx_fixtures.write_frame`, about 15 s to write). The open has three ceilings, each the highest of five opens plus 20 % (`budget.WORKBOOK_SECONDS`, `WORKBOOK_PEAK_GIGABYTES`, `WORKBOOK_HELD_GIGABYTES`). The peak is the higher of the engine's peak footprint and the child's peak RSS. The footprint held is read after the open and its first window, while the view is open:

| open a workbook, cold, its own process | measured, five opens | ceiling |
|---|---|---|
| wall clock | 17.47 to 17.97s | 21.6s |
| peak (the child; the engine 0.32 GB footprint) | 5.85 to 6.48 GB RSS | 7.78 GB |
| footprint held after the open | 0.078 GB | **0.10 GB** |

The held ceiling is the one that matters: before ADR-0088, a first open of `biga.xlsx` held 0.37 GB, and 0.61 GB with `exactWorkbookNumbers` on. The peak is above this ADR's 4 GB. It is calamine's, and it is gone when the child exits; reading a sheet in parts is what would lower it (ADR-0088).

Before the addendum of 2026-10-20 to ADR-0029, the longest values were found in one select. Then, on a warm open of this file, the longest values alone peaked at 3.83 GB.

**It missed both for a while, and how it stopped is the part worth keeping.** On 2026-09-11 the same harness read **41.6s and 6.10 GB**, with 34.8s and every gigabyte over the line inside the comparison. Reading was never the problem: 6.8s for both sides where the TypeScript core spent 19.6s, and ADR-0017's ruling that every column is read as text costs 3.3s a side against 2.3s with native dtypes — 1.42x, a second a side, which settles the question that ADR closed with.

**And it was not the row count that cost it.** The cost tracked the *column* count — roughly 0.14s and 190 MB a column at the time, and barely moving with the rows — so it was being paid before a file was large. It was not polars' parallelism either: pinned to one thread the peak was the same. What was sized by the column count was the per-column expression chain ADR-0006 and ADR-0017 imply, and specifically the fact that every field of a column's reading re-embedded the whole subtree beneath it: one column's verdict serialised to 593,954 bytes, and the plan that chain built was eleven megabytes of text at 25 columns.

**Two changes closed it, and each cost the other's currency.** The reading is now *staged* — written onto the frame as three `with_columns` and read back as leaf columns, so a verdict is 1,898 bytes rather than 593,954 (`values.staged`). That bought the wall clock and spent memory: six columns live per column per side, where the inlined form spent none. So the verdicts are then read **eight columns at a time** — a batch staged, reduced to the one or two booleans a column contributes, and dropped by the `select` that writes them (`compare._BATCH`). Measured on this pair as a controlled pair of runs of its own — the same build, the same cached fixture, the batch set both ways: **3.23 GB at 9.5s batched against 4.00 GB at 9.1s over the whole width.** (A different pair of runs from the table above, which is the confirming one; peak wanders a tenth of a gigabyte between runs and the gap does not.) Four tenths of a second for most of a gigabyte, and the difference between missing four gigabytes and meeting them. Both figures come from `make budget`; this document quotes them and does not own them.

**One of the three numbers above is still unmeasured.** `budget.py` reads, compares and asks for one window in a process with no extension host in it, so it can say nothing about the view never blocking for more than ~100ms — the harder half of the budget, by this ADR's own account. That, and progress being visible and the operation cancellable, is what remains of the budget's hardening.

**One failure is already certain from reading the code.** `alignBySequence` (the unkeyed path) allocates a dense `(n+1) x (m+1)` `Float64Array` table in `src/core/rows.ts` for its longest-common-subsequence, and `resolveBlock` builds another dense similarity matrix per block of edits. At the budget that first table is 500,000 x 500,000 x 8 bytes — **two terabytes**. Working backwards from a 1GB allowance, the unkeyed path caps out near **11,000 rows a side**; at 4GB, near 22,000. It fails two orders of magnitude below the budget, and it fails by allocating rather than by slowing down, so there is no gentle degradation to observe.

**The measurement says that is right about the failure and wrong about the mode.** The unkeyed path does not get as far as running out of memory: 1,000 rows a side takes 8.8s and 2,000 takes 35.8s, at 0.23 GB. The binding cost is CPU, not bytes — `anchorPairs` scores every candidate pair with a 25-cell `similarity` call, so the work is O(n·m·width) and quadratic in the row count, and the wall clock is unusable an order of magnitude below where the allocation would have died. The practical ceiling is **1,000-2,000 rows a side, a 250x shortfall**. This strengthens the decision below rather than changing it, but it changes what the replacement has to do: cut the number of *comparisons*, not the number of *bytes*. A smaller cell type, a band, or a memo of the pair scores all leave the quadratic comparison count intact.

The keyed path meets it in shape as well as in fact: a key join is a hash lookup per row and is linear in the row count. So the honest current position is that **500,000 rows works only with a key column set** — now measured on both halves, and true.

The engine that has to meet all of this is now the Python one of [ADR-0011](0011-python-polars-engine-and-the-window-protocol.md); the budget, the failure described above and the strategy below are unchanged by the move, and the anchor-based replacement is expressible as polars expressions rather than as a second hand-written table.

**The engine degrades explicitly rather than refusing or dying.** ([ADR-0016](0016-one-unkeyed-algorithm-at-every-size.md) supersedes the *switch* described here: there is one unkeyed algorithm at every size, and what the engine degrades on is a file pair whose anchors conflict in numbers approaching its row count, not a row count crossing a threshold. The commitment below — degrade and say so, never refuse, never allocate until the host dies — is unchanged.) Above whatever size the dense table stops being affordable, unkeyed alignment switches to a strategy that does not materialise an `n x m` table — anchoring on rows unique to both sides and recursing into the gaps, the family of algorithms text diff tools use for exactly this reason — and says in the UI that it has done so. Refusing to open a large file is not an option: the large file is the case where a diff tool is worth the most. Silently allocating until the extension host dies is worse than either.

**Considered Options**: no budget, as we had (rejected — it made ADR-0002's central argument unfalsifiable, and let an algorithm that dies at 11,000 rows sit in the core unnoticed); a hard row-count cap that declines files over some size (rejected as the primary answer, though a cap may still exist as a backstop far above the budget); optimising the existing dense table with a smaller cell type or a banded window (rejected as the whole answer — a `Uint32Array` and a band buy a constant factor and one order of magnitude against a shortfall of two, though banding may well be part of the replacement).

**Consequences**: the row alignment work is not finished, and its remaining half is a second algorithm rather than a refinement of the first — with the corpus (ADR-0003) holding both to the same answers, so the large-file strategy cannot quietly disagree with the small one. The view must be virtualised from the start; a difference cursor that jumps to row 400,000 has to do so without materialising the rows in between, which constrains the webview's design before it is written. `readTable` returning a fully materialised `Table` is the assumption most at risk here: streaming and paged reads are a v1 non-goal, and if the reader misses the budget that non-goal is what has to move. It does not miss it, but it spends 3.63 GB of a ~4GB allowance to make it, and SheetJS only gets there at all in `dense: true` mode — its default sheet is one object keyed by cell address, and V8's ~8.4M-property cap stops it dead somewhere between 300,000 and 400,000 rows at 25 columns, before any I/O. And a budget with no measurement behind it decays, so the numbers above belong in a script that can be re-run, not only in this document.
