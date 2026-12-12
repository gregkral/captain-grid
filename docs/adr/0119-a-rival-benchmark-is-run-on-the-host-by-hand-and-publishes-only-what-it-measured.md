---
Status: accepted
---

# A rival benchmark is run on the host, by hand, and publishes only what it measured

ADR-0010 (the performance budget) measures Captain Grid against its own ceilings. The README also says that Captain Grid is faster and lighter on memory than Data Wrangler, and that it compares pairs that Beyond Compare does not. **A [[rival benchmark]] is the proof: Captain Grid and a rival on the same files, on the same machine, in a run that anyone can do again with `make rival-bench`. The README says only what a committed run measured.**

**Two tables, one rival each.** *Open and scroll* is Captain Grid against Data Wrangler, on CSV and Parquet, from 100,000 to 10,000,000 rows by 50 columns: the time to the first rows, the peak memory, the memory 10 s after the first rows with no input, and the time until a drag of the scroll bar to the bottom draws the last row. The table also times the end key to the last row. On macOS, Captain Grid's end key is End, because Chromium on macOS does not scroll on Ctrl+End; Data Wrangler's grid takes Ctrl+End on each system. Above 100,000 rows, Data Wrangler opens the file and its memory is read, but it does not scroll, and its scroll cells say "not run over 100,000 rows": its drag takes about 46 s at 100,000 rows, so at 1,000,000 rows and more it only runs out the 10-minute limit. `RIVAL_SCROLL=<rows>` moves this limit. *Compare two files* is Captain Grid against Beyond Compare, on CSV only (Table Compare does not read Parquet), at the same sizes. A 20,000,000-row compare is not in the default run, because it adds time and the 10,000,000-row pair already shows where each tool stops; `SIZES=20000000` still runs it. Data Wrangler has no comparison, and Beyond Compare has no viewer that is like Captain Grid's. The files come from `scripts/bench_data.py` with a fixed seed.

**Cold opens are the headline.** Each cache is empty, so Captain Grid converts the file to its [[normalised parquet]], and Data Wrangler starts its Python kernel. A warm open is shown only as a row with that label.

**Beyond Compare is measured in script mode, against Captain Grid's engine on its own.** `bcompare -silent @script` runs a Table Compare and writes its smallest report, and the method gives the exact script. Captain Grid's side is its engine, started as `make budget` starts it: it reads both sides, compares them and writes the summary. The two rows do the same task. A second row measures the real tab until the first differences are drawn, because that is what a user sees. `captain-grid compare` does not measure this, because it waits about 30 s and then returns `reading` (ADR-0066).

**A tool that passes its limits has given up, and that is a result.** Each tool has 10 minutes at each size and a memory ceiling of 80% of the machine's RAM. The run stops a tool that passes a limit and records "gave up after 10 min" or "stopped at N GB". "Crashed" is a result only when the tool crashed.

**The published numbers come from one run on the host.** Beyond Compare is a desktop app and cannot run in the Docker VS Code, so all the published tables come from one host run, on a machine whose model, chip and RAM the page states. The Docker run (the container of ADR-0079) is a way to rerun the Data Wrangler table with no setup, and its numbers are never put in the README.

**Each version is recorded and pinned.** The JSON of a run records the versions of VS Code, each rival and Captain Grid. Data Wrangler runs on a uv venv whose Python and pandas are pinned in a lock file. The Docker image installs a pinned Data Wrangler version, and pinned versions of the extensions it depends on.

**A rival that is not installed is skipped.** The target never installs Beyond Compare. `docs/benchmarks.md` says how to install it and start its trial. The published run uses the trial licence, which is the full product.

**Considered options:**

- *Run the benchmark in CI.* A run takes minutes to hours and gigabytes, and Beyond Compare needs a licence and a desktop. Rejected.
- *Beyond Compare in its GUI, until the differences are drawn.* That needs UI automation of a native app, which a reader cannot easily run again. Rejected.
- *Compare only the engines (polars against pandas `read_csv`).* That does not measure what a user waits for. Rejected.
- *Publish the Docker numbers.* On a Mac they come from a Linux VM, and Beyond Compare cannot be in them. Rejected.
- *A written manual procedure with a stopwatch.* It gives rough numbers that differ for each person. Rejected.

**Consequences:**

- A claim in the README goes out of date when a rival improves. The next run shows it, and the recorded versions show which run is older.
- `make rival-bench` opens windows on the developer's screen when it runs on the host, so it is run only when the developer asks.
- `make rival-bench-publish` writes the tables in `docs/benchmarks.md` from a run's JSON, so the tables cannot drift from the numbers.
