## Agent skills

### Issue tracker

Issues live as local markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Flow

After a grilling, do not ask whether to implement.
The next step is `/to-spec`, then `/to-tickets`, then `/clear`, then `/implement` and `/clear` for each ticket. 
I start each step. End the grilling by naming `/to-spec` as the next step.

Open each pull request as a draft (`gh pr create --draft`), with its body written by `/pr` (the glossary it names is `CONTEXT.md`).

### Plugins

`.claude/settings.json` (the project's Claude settings) declares two plugins:

- **mattpocock-skills** is the flow for every change: grill, spec, tickets,
  implement, review. A shipped change always goes through this flow.
- **ui-ux-pro-max** is for UI mockups. Use its `ui-ux-pro-max:design` skill.
  The mattpocock-skills flow (`grill-with-docs` and the next steps) stays the
  flow to implement the design.

The agent workflow needs both. To build or test, you need neither.

### Subagent models

Before you spawn a subagent, read `docs/agents/subagent-models.md` to choose its model.

## Coding standards

Before you write code for main, read `CODING_STANDARDS.md` (reuse first, complete change).
Throwaway code from `/prototype` follows that skill's rules.

## Polars

Anything over a column is a polars expression (ADR-0015): no Python reads a
cell, and no Python loop grows with the row count.

Ask polars for its named function over the operators that spell it out:
`is_unique` over `pl.len().over(k) == 1`, `is_between` over a `>`/`<` pair,
`rle`/`rle_id` over a shifted comparison, `is_first_distinct` over
`run != run.shift(1)`, `any_horizontal`/`all_horizontal` over a fold of `|`/`&`,
`cast(pl.Boolean)` over `== 1`. A plain comparison stays `pl.col(x) == y`, not
`.eq(y)`.

Where the named function measures slower, keep the cheaper form and record the
number in its docstring, as `proposal._qualifying` does.

Each `join` and `group_by` states `maintain_order=`. A call that does not need
order says `"none"` or `False` (`test_row_order.py` enforces it).

## Viewer and comparison

The viewer and the comparison are one app, held to *parity*: what a user can
do, see or wait on in one works and reads the same in the other. A change to
either — a control, a wait, a notice, a wording — lands in both in the same
change, drawn by one shared function where both draw it (`viewer.ts`,
`profile.ts`, `loading.ts`). Where the two must differ, the ADR says why.

Where one shared function draws a behaviour on both sides, put its UI test on
one side only. Put a UI test on each side only where the code of the two sides
differs (ADR-0117, a UI test is only for what needs a real window).

## Gates

A change to code, tests, the build or the locks is done when `make check` is
green. Run it once, at the end, and fix what it reports at its cause.

The `Makefile` is the entry point for every task in this repo. When you add a
command a human or agent will rerun, add a target for it with a `## ` help line,
and keep the existing targets working.

## UI suite

The UI suite (`make test-e2e`, `e2e/`, ADR-0050) is part of any change to the
UI. A change to what the tab, the menus or the palette show or do, or to
`messages.ts`, updates the specs it breaks. A new thing a user can do in the UI
gets a test there in the same change. `make check` does not run the suite, so
run the tests you touched with `make test-e2e GREP=…` before the change is done.

A new UI test is only for what needs a real window: focus, the menus, the host
round-trip, the drawing. Logic (a count format, a wording, a list filter) goes
to `node --test` (`make test-ts`, part of `make check`), over an exported pure
function (ADR-0117).

The suite has a budget of 7 minutes of wall time; each run prints its time
against it. Each test pays about 5 s to open and close its window. So add a
new check as a `test.step` to a test that already opens the same file or pair
before you add a new test. Give the step a title that says what it checks.
Keep a test's own steps to about 30 s. A check that changes state a later
step would see (a restart, a setting, Save as) goes last, or gets its own test.

On macOS, `make test-e2e` runs the suite in a Docker container, off the
developer's screen (ADR-0079, the UI suite runs in a container). Run the suite
only by this target. Run `make test-e2e-mac`, `make test-e2e-slow` and
`make scroll-cost` only when the developer asks: they open windows on the
developer's screen and take the focus.

## Files for the user

Save each file you show the user or ask them to open (a mockup, screenshot,
image or report) in this repo's `tmp/` folder; git ignores it. A mockup that
a spec keeps goes in that spec's folder under `.scratch/`.

The session scratchpad (`/private/...`) is for your own work only. When the
user must see a file from it, copy the file to `tmp/` and name that path.

## Seeing a change in the tab

To see, screenshot, click or scroll the comparison tab, follow
`docs/agents/ui.md` (how to look at the tab): use `make ui-look`, a screenshot
from the Docker container, which leaves the developer's screen and focus alone.
Use the other `ui-*` targets, which drive this VS Code window and take the
focus, only when the developer asks.

A change to what the tab shows is done when you have seen it there. Take
`make ui-look` screenshots of each state the spec or mockup draws, of the file
kinds it did not draw (a workbook with sheet tabs, a comparison), and of the
moment a state changes (a shot right after a click), where a blink or a jump
shows. Compare each with the mockup or spec, and give the user the paths in
`tmp/`. An implementer subagent does this for its ticket too.

## English

English is the reader's second language. Write all prose (replies, code
comments, commits, ADRs, docs) in ASD-STE100 Simplified Technical English.
Give the answer first. When you name a file, term or earlier decision, add a
few words that say what it is. Keep it brief. End each reply about a change
with one line: what you did not check, and any risk the user must know.

## Viewing or comparing tabular files

- To show the user a tabular file (CSV, Excel, Parquet and more), run `captain-grid view <file>`. To show what changed, run `captain-grid compare <old> <new>`, or `captain-grid changes <file>` to compare with git's HEAD. Each opens a Captain Grid tab in VS Code and prints a JSON summary with counts and column names, never a cell value. See `captain-grid --help`.
