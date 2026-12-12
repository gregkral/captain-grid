# Rival benchmarks

Captain Grid against Data Wrangler (open and scroll) and against Beyond Compare (compare
two files), on the same fixed-seed files, on the same machine (ADR-0119).

The two tables below come from one run of `make rival-bench`. `make rival-bench-publish`
writes them from the run's results JSON and copies the JSON to `docs/benchmarks/`. Do not
edit the text between the markers: publish writes it again. The text outside the markers
is the method. It says what the code does.

Each table's first line gives the date, the machine and the versions of the run. A run
that is not a host run says "not for the README".

To run it again, see [Run it again](#run-it-again). For how each number is measured, see
[Method](#method).

## Open and scroll

<!-- rival-bench:open -->
Not run yet.
<!-- /rival-bench:open -->

## Compare two files

<!-- rival-bench:compare -->
Not run yet.
<!-- /rival-bench:compare -->

## Run it again

On a Mac, with the tools in [What you need](#what-you-need):

```sh
make rival-bench
make rival-bench-publish
```

The first command prints the path of the run folder. Each result is added to
`results.json` in that folder as soon as it is measured, so a run that you stop keeps what
it measured. Publish takes the newest run folder, rewrites the two tables above and copies
the JSON. To publish an older run, give its folder:
`make rival-bench-publish RUN=tmp/rival-bench/<folder>`.

A host run opens VS Code windows on your screen, again and again, and takes the focus. It
prints a warning and waits 10 s before the first window. Do not type or click until the
run ends. A run at every size can take hours: each tool can use 10 minutes at each size.

Choose what to run:

| Option | Meaning |
|---|---|
| `SIZES=100000,1000000` | The row counts to run. The default is 100,000, 1,000,000, 5,000,000 and 10,000,000. A larger size runs only the compare table. |
| `RIVALS=datawrangler` | The rivals to run: `datawrangler`, `beyondcompare`, or both (the default). A table runs when one of its rivals is named. Captain Grid's rows of that table run each time. |
| `DOCKER=1` | Run in the Docker VS Code, off your screen. The run is then not a host run (see [Docker](#docker)). |
| `RIVAL_SCROLL=1000000` | The most rows at which Data Wrangler scrolls. The default is 100,000: above it, Data Wrangler opens the file but does not scroll, and its scroll cells say "not run over 100,000 rows". Captain Grid scrolls at each size. |

A first check takes minutes: `make rival-bench SIZES=100000`.

### What you need

- macOS, with VS Code in `/Applications` (or `CODE=<path>` in the environment), `uv`, and
  `npm ci` done in the repository.
- Data Wrangler, installed in your own VS Code. If it is not there, the runner records
  "skipped: Data Wrangler not found" and goes on. The run does not use your copy: it
  installs the versions pinned in `scripts/datawrangler/extensions.txt` into its own VS Code
  profile. Change a version in that file on purpose, then run again. The JSON records the
  versions that ran.
- Beyond Compare, for the compare table. See [Beyond Compare](#beyond-compare). The runner
  never installs it. If it is not found, the runner records "skipped: Beyond Compare not
  found" and goes on.

The first host run also builds the rival benchmark's own VS Code profile (it is not the UI
suite's profile) and Data Wrangler's Python environment. This takes some minutes and is not
part of any time.

## Method

### The files

`scripts/bench_data.py` writes the files. The seed is 0, so each run and each reader gets the
same bytes. The run keeps the files in `tmp/rival-bench/files/<rows>/` and writes them again
only when the seed, the size, the formats or `bench_data.py` change.

- **Size.** 100,000, 1,000,000, 5,000,000 and 10,000,000 rows. Each file has 50 columns.
- **Columns.** The first column is `id`, a key. The other 49 are, in turn, integer, float,
  text, date and boolean columns. About 1% of the cells are null.
- **Formats.** The open table uses CSV and Parquet. The compare table uses CSV only: Beyond
  Compare's Table Compare does not read Parquet. Neither table uses xlsx.
- **The pair.** File `a` is the base. File `b` is a near copy: the same 50 columns, about 100
  changed cells, 3 rows that only `a` has and 3 rows that only `b` has. The few changes keep
  Beyond Compare's report small. The open table opens `a` only.

### Open and scroll

Captain Grid and Data Wrangler open `a` in the real VS Code. One Playwright test
(`e2e/rival-bench.spec.ts`) drives each tool as a user does, in one new window for each size
and format. It is not a check: it never fails on a number. The runner starts each job, and
`scripts/rival_vscode.py` writes the job. Each number is one run, not an average.

1. **First rows.** The test right-clicks the file in the explorer, focuses the menu item
   ("Open with Captain Grid" or "Open in Data Wrangler"), and presses Enter. The time runs
   from that Enter to the moment the first data cell is on the screen. It holds everything a
   user waits for: for Captain Grid, the start of its engine and the conversion of the file;
   for Data Wrangler, the start of its Python kernel.
2. **Memory 10 s after.** The test leaves the tab 10 s with no input. The runner then reads
   the memory of the tool's processes (see [Memory](#memory)).
3. **Drag to the last row.** The test moves the pointer to the scroll bar, presses on the
   thumb, drags it to the last pixel of the bar and lets go. The time runs from the press to
   the moment the last row is on the screen. For Captain Grid, the test looks for the last
   row's `id`. For Data Wrangler, it looks for the row with the last row number and a cell
   that shows a value.
4. **The key to the last row.** The test scrolls back to the top, gives the grid the focus
   by a click on its first cell, and presses the end key. The time runs from the key to the
   moment the last row is on the screen. Captain Grid's end key is End on macOS and Ctrl+End
   on other systems: on macOS, Chromium does not scroll on Ctrl+End. Data Wrangler's end key
   is Ctrl+End on each system: its grid takes that key to the last row.

**Data Wrangler loads its rows 1,000 at a time as the grid scrolls.** One drag reaches only
the rows that are loaded. So the test drags again each time the grid's content grows, until
the last row is drawn, as a user scrolls again. The time of the drag holds each round.
Captain Grid has all its rows: the test drags once.

**Data Wrangler's end key is measured after the drag.** The drag has loaded the rows, so the
key finds every row loaded. Its time is not the time of a key from a cold start. Do not read
it as such. The drag is the number that compares the two tools.

**Data Wrangler asks for a runtime the first time it opens a file.** The test does this
first, on a file of two rows that is not timed. It chooses the local Python interpreter (the
environment of the run, see below), closes the tab and waits until the kernel has ended. Then
the job starts its timed open.

Data Wrangler runs on a Python environment of its own: `uv sync --locked` makes it from
`scripts/datawrangler/`, where `uv.lock` pins Python, pandas, pyarrow and ipykernel. The
engine's own Python is not used.

### Compare two files

The compare table has three rows for each size. All three compare `a.csv` and `b.csv`, with
`id` as the key.

- **Captain Grid, engine headless.** The runner starts
  `python -m captain_grid_engine.cli a.csv b.csv --key id` in a process of its own. This is
  the engine as `make budget` starts it: it reads both files, compares them and prints the
  summary. Its cache folder is new, so the run is cold. This is the row that does the same
  task as Beyond Compare's script.
- **Beyond Compare, script.** `bcomp -silent @script a.csv b.csv report log`, with the script
  in [Beyond Compare](#beyond-compare).
- **Captain Grid, tab until the first differences.** The test right-clicks `a` in the explorer
  and takes "Captain Grid: Select for Compare" (not timed). It then right-clicks `b`, focuses
  "Captain Grid: Compare with Selected" and presses Enter. The time runs from that Enter to the moment the tab has counted the
  differences (the "Differences" switch of its status bar shows its count) and a data cell is
  on the screen. The tab opens on the whole file, not on the differences (ADR-0074). This is
  what a user waits for. `captain-grid compare` does not measure it: that command waits about
  30 s and then returns `reading` (ADR-0066).

For the two Captain Grid rows, the headline time is the whole run (headless) and the time to
the first differences (tab). For Beyond Compare, it is the whole run of `bcomp`, which ends
when it has written its report.

### Cold opens

Each headline number is a cold open.

- **Captain Grid's tab.** Each job is a new window. The extension makes a new cache folder
  for each window (ADR-0044), so the file is converted to its normalised parquet again.
- **Captain Grid's engine, headless.** The job gives the engine an empty cache folder
  (`CAPTAIN_GRID_CACHE`) and deletes it after the job.
- **Data Wrangler.** It opens a new kernel for each open, and ends the kernel when the tab
  closes. Each job is a new window.

A warm open is a row of its own, "(warm open)". The test opens `a`, closes the tab, waits
until that tab's process has ended, and opens `a` again in the same window. Captain Grid's
second open finds the file's cache. Data Wrangler opens a new kernel for the second open too:
it has no cache of the file to find, so its warm open is about as slow as its cold open.
The warm row has the first rows and the memory 10 s after, and its peak is the second tab's
only. It has no scroll numbers.

### Memory

The runner reads the memory of the tool's own processes, not of VS Code as a whole.

| Row | The processes that the runner reads |
|---|---|
| Captain Grid, tab | The engine (`python -m captain_grid_engine`) that VS Code starts, and its children. |
| Data Wrangler | The Python kernel (`ipykernel_launcher`) that VS Code starts, and its children. |
| Captain Grid, headless | The engine process that the runner starts, and its children. |
| Beyond Compare | The `BCompare` processes that start while `bcomp` runs. `bcomp` starts the work in a process that is not its child, so a helper command finds it. A `BCompare` that was already running is not counted. |

So the memory of VS Code's own processes (the window, the extension host, the webviews that
draw the grid) is in no number, for either tool.

The runner reads each process the way the status bar reads Captain Grid's engine memory
(ADR-0098): the footprint on macOS (the number that Activity Monitor shows), `VmRSS` on
Linux. It reads the sum of the watched processes every 0.1 s.

- **Peak memory** is the highest of two numbers: the highest sum that a read found, and the
  highest of the operating system's own high-water mark of one process. A peak that two
  processes hold for less than 0.1 s, at the same time, can be missed.
- **Memory 10 s after** is the sum at the first read after the 10 s of rest with no input.
  The compare table has no such number.

### Limits and "gave up"

Each tool has 10 minutes at each size and format, and a memory ceiling of 80% of the
machine's RAM. The 10 minutes count the whole job: the window's start, the 10 s of rest, and
each scroll. When a tool passes a limit, the runner stops its processes (SIGTERM, and SIGKILL
5 s after) and records the limit. This is a result, not a failure of the run. The run goes
on with the next job. The tables show:

| The table says | What happened |
|---|---|
| gave up after 10 min | The runner stopped the tool at the time limit. If the first rows were drawn, the table keeps their time and the memory it read. |
| not reached in 10 min | The first rows were drawn, but the last row was not drawn before the runner stopped the job. |
| stopped at N GB | The processes passed the memory ceiling (N GB, 80% of RAM), and the runner stopped them. |
| crashed | The command ended with an exit code that is not 0, and the runner did not stop it. For a VS Code row it is the Playwright test, so a wait of the test that fails is a crash too. The JSON keeps the last five lines of the error. |
| skipped: ... | The tool is not installed, or the run cannot use it here. The reason is in the cell. |
| - | The measure does not apply, or no number was written. |

A scroll number that is missing after the first rows is "not reached in 10 min". A drag and
an end key share the one limit of their job: a drag that takes most of 10 minutes leaves the
key little time.

### Beyond Compare

Beyond Compare runs as a script (`-silent`), with a Table Compare that writes its smallest
report: the counts of identical, only-one-side and changed rows, with no row listed. This
measures the comparison, not a report writer. The runner never opens Beyond Compare's
window. Beyond Compare matches the rows on the first column, `id`, which is the key that
Captain Grid's headless row is given.

Where `%1` and `%2` are the two files, `%3` the report and `%4` the log, the script
(`scripts/bcompare_table_report.txt`) is:

```
# Beyond Compare script for the rival benchmark (ADR-0119), run as
#   bcomp -silent @bcompare_table_report.txt LEFT RIGHT REPORT LOG
# %1 and %2 are the two CSV files, %3 the report, %4 the log.
#
# The files are given to the report command, which compares them as a Table Compare.
# Its summary layout is the smallest report there is: the counts of identical rows,
# orphan rows and changed rows, with no row listed. Beyond Compare matches the rows on
# the first column, which is `id`, the key that Captain Grid's headless compare is given.
log normal "%4"
data-report layout:summary output-to:"%3" "%1" "%2"
```

The command is `bcomp -silent @bcompare_table_report.txt a.csv b.csv report log`. On macOS
the command is `bcomp`, in `Beyond Compare.app/Contents/MacOS`. The runner finds it on the
`PATH` or in `/Applications/Beyond Compare.app`. A run is a success when `bcomp` ends with
exit code 0 and has written the report. The run never reads the report or the log: Beyond
Compare writes them in the language of the app.

**Install the trial.** The published run uses the trial licence, which is the full product.

```sh
brew install --cask beyond-compare
```

Then start Beyond Compare one time in its window, and choose the trial. The runner finds the
trial banner in the log and records the licence as `trial`, and the version of the app, in
the results JSON.

### Machine and versions

The results JSON records the machine (model, chip, RAM, operating system), the date, and the
versions of Captain Grid, VS Code, Data Wrangler and its extensions, Python, pandas, polars and
Beyond Compare, with the Beyond Compare licence kind. The first line of each table above
shows them. The files' seed, rows, columns and changes are in the JSON too.

One table holds the numbers of one host run, so that all of them come from one machine. A
number can be old when a rival has a new version: read the date and the versions first.

### Docker

A run with `DOCKER=1` is not a host run. It runs the open table (Captain Grid and Data
Wrangler) in the Docker VS Code that the UI suite uses (ADR-0079), which a reader can run
with no setup. Beyond Compare is a desktop app: it cannot run there, so its row is
"skipped". The JSON records `"place": "docker"` (and `"host": false`), and the table says
"not for the README". Docker numbers come from a Linux VM on a Mac, so they never go in the
README and never mix with host numbers.

To run the Data Wrangler table in Docker (Docker Desktop must be installed; the script starts
it):

```sh
make rival-bench RIVALS=datawrangler SIZES=100000 DOCKER=1
```

No window comes on the screen. The first run builds two images: the UI suite's image (VS
Code and `node_modules`) and the rival image on top of it (the pinned extensions of
`scripts/datawrangler/extensions.txt` and Data Wrangler's Python). It also builds the rival
benchmark's managed environment. This takes some minutes and is not part of any time. A
change to a file of `scripts/datawrangler/` builds the rival image again.

The machine line of a Docker run is the Linux VM, not the Mac: the model and chip are
`aarch64`, and the RAM is the RAM that Docker Desktop gives the VM. So the memory ceiling is
80% of the VM's RAM.
