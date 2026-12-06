---
Status: accepted
---

# A workbook is converted in a process of its own

A user opened `biga.xlsx` (904,288 x 54) in a [[viewer]]. The engine went above 2 GB in Activity Monitor and then held about 600 MB. The same table as a csv or a parquet never went above 200 MB. A first open of `bigb.xlsx` took 45 s, where it usually takes about 15 s. **The engine now converts a workbook to its [[normalised parquet]] in a child process, which exits when the parquet is written. Every workbook format goes this way (`.xlsx`, `.xlsm`, `.xlsb`, `.xls`, `.ods`), for the viewer and the comparison alike.**

**The cause is calamine, not the engine's tables.** calamine, the reader under fastexcel, holds every cell of a sheet in memory before it gives one row back, and no fastexcel release (0.21.0 is the latest) reads a sheet in parts. The sheet XML of `biga.xlsx` is 2.1 GB unzipped. The table that comes out of it is 0.13 GB. fastexcel does not give the memory it freed back to macOS, so the engine kept what was left of the read. Measured on 2026-10-24 (dev machine, macOS arm64, 16 GB, polars 1.44.2, fastexcel 0.21.0), a first open of `biga`, each in its own process, the footprint as Activity Monitor shows it:

| file | open | peak | held after |
|---|---|---|---|
| `.csv` | 1.2 s | 0.26 GB | 0.09 GB |
| `.xlsx` | 13.1 s | 5.16 GB | 0.37 GB |
| `.xlsx`, `exactWorkbookNumbers` on | 23.6 s | 7.04 GB | 0.61 GB |
| `.xlsx`, second open (parquet cached) | 0.3 s | 0.15 GB | 0.08 GB |

A scroll adds about the same for all formats (0.08 GB to 0.21 GB after 300 windows), so the scroll is not where a workbook is different. The 45 s open is most probably swap: Docker's VM held 8 GB of the 16 GB when the peak came.

**When a process exits, macOS gets back all of its memory.** So the memory that stays after the open is about what a csv leaves, whatever calamine or fastexcel does. The peak does not change, but it is in the child, and it is gone when the child exits.

**How it works.** The engine starts the child itself, with its own Python, so that the CLI, the tests and `make budget` measure what the user runs (as ADR-0087 does). The child does all of the conversion, the sheet names, the header row and the exact-numbers read included. It gives back what the conversion learned, or the [[engine error]] it raised, and the parent raises that error again with the same code and data (ADR-0018). The child reads its stdin and exits when the stdin closes, so a child cannot hold 5 GB alone after its engine stops. The parent kills the child when the read is cancelled. The tab shows the same wait as before.

**The child watches its stdin with a Python thread, because calamine's read releases the GIL.** The parent never writes to the pipe. A daemon thread in the child blocks on a read of its stdin, and that read ends only when the pipe closes: when the parent closes it after the result, or when the parent stops in any way, a kill included. Then the thread calls `os._exit` at once, in the middle of calamine's read if it must. A thread can do this only if calamine's long native call lets other Python threads run. Measured (2026-10-24, dev machine, macOS arm64, fastexcel 0.21.0): a thread that ticks every 10 ms ran on through a 2.3 s read of a 1,000,000 x 8 sheet (`fastexcel.read_excel` and `load_sheet`), with no gap above 13 ms. So the read releases the GIL, and no watch outside Python is necessary. If the parent is interrupted while it waits (a `KeyboardInterrupt`, for example), it kills the child and waits for it before the exception goes on. `test_workbook_process.py` kills an engine while its child reads, and interrupts a read in the engine, and checks that no child reads on.

The text parquet of a workbook now has row groups of 2,500 rows, as a csv's has (`reader.ROW_GROUP`). Measured twice each: the open stays at 13.0 to 13.2 s and 300 windows at 0.31 to 0.33 s.

**Measured after the change** (2026-10-24, the same machine and versions). `make budget` opens a 900,000 x 54 workbook of text, cold, in its own process (ADR-0010, `budget.workbook_opened`). Five opens:

| open a workbook, cold | open | peak | held after |
|---|---|---|---|
| in the child, `make budget`'s workbook | 17.47 to 17.97 s | 5.85 to 6.48 GB RSS in the child, 0.32 GB footprint in the engine | **0.078 GB** |

So the engine holds about what the csv holds after its open (0.09 GB above), not the 0.37 GB to 0.61 GB of the read in the engine. The ceilings are 21.6 s, 7.78 GB and 0.10 GB (`budget.WORKBOOK_*`). This workbook is not `biga.xlsx`: its cells are inline text, and its open is slower and its peak higher than biga's 13.1 s and 5.16 GB.

**The child's start costs about 0.12 s, not 0.5 s.** Measured on a workbook of 2 rows, the conversion in the child against the same conversion in the engine, median of 7: 0.119 s (0.117 to 0.127 s) against 0.003 s. Ticket 02 measured 0.113 to 0.116 s the same way.

**Considered Options**: *read an `.xlsx` sheet in parts*, by cutting its XML at row ends and reading each part as a small workbook (not taken now — a throwaway test read the same table cell for cell in 12.6 s against 13.1 s, with a peak of 2.3 GB against 5.2 GB, but it held 2.2 GB after, it depends on each row having its `r` attribute (its row number), which ADR-0064 and ADR-0084 rely on, and it is a Python loop whose count grows with the file. Kept as the next step if the peak still makes a Mac swap); *nothing* (rejected — the 600 MB stays for as long as the tab is open, in every engine that opened a workbook).

**Consequences**: the first open of a workbook pays for a second Python to start and import polars, about 0.12 s (measured above). A second open finds the parquet and starts no child. `make budget` opens a 900,000 x 54 workbook cold, with ceilings on its open time, its peak and the memory held after it, so that a later change cannot bring the 600 MB back without a red gate.
