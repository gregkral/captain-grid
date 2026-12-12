SHELL := /bin/bash
.DEFAULT_GOAL := help
.PHONY: help check lock lock-check lint lint-ts test test-streaming test-ts contrast characters-cost scaling budget bench-data rival-bench rival-bench-publish typecheck build watch \
        specimen specimen-approve libreoffice-specimens vendored-specimens fuzz ci ci-e2e \
        package publish install install-vsix leak-check test-e2e test-e2e-mac scroll-cost test-e2e-slow test-e2e-report ui-look prototype logo ui-reload ui-compare ui-palette ui-view ui-shot ui-click ui-scroll features features2 features-resume features-stop features-clean

help: ## Show this help
	@grep -hE '^[a-z0-9%-]+:.*?## ' $(MAKEFILE_LIST) \
	  | awk -F':.*?## ' '{printf "  \033[1m%-14s\033[0m %s\n", $$1, $$2}'

check: lock-check lint lint-ts test test-ts typecheck build ## Run every gate

# This runs gitleaks over the tracked files as they are on disk, not over the
# history, because the public repo starts from one fresh commit of this tree.
# It scans a copy, from inside it, so that .gitleaksignore's fingerprints are
# paths in the repo. Run it before a public push. make check does not run it,
# so a contributor does not need gitleaks.
leak-check: ## Scan the tracked files for secrets with gitleaks, before a public push
	@command -v gitleaks >/dev/null || { echo "gitleaks is not installed: brew install gitleaks, or see https://github.com/gitleaks/gitleaks#installing" >&2; exit 2; }
	@set -o pipefail; d=$$(mktemp -d) && trap 'rm -rf "$$d"' EXIT && \
	git ls-files -z | tar --null -T - -cf - | tar -xf - -C "$$d" && \
	cd "$$d" && gitleaks dir --no-banner --redact .

# The engine's runtime set, pinned in pyproject.toml and shipped in the .vsix as
# pylock.engine.toml (ADR-0034). uv.lock is the dev environment's lock and holds
# every dependency group too; the export is the runtime half of it, for every platform
# pyproject.toml's required-environments names, and src/engine/pins.ts is the
# extension's view of that. The export keeps each package's sdist beside its
# wheels, so whatever installs from it passes --only-binary :all: to hold it to
# the wheels no-build resolved against. Headerless so that lock-check can diff a fresh export
# against the file byte for byte.
LOCK := pylock.engine.toml
EXPORT := uv export --locked --no-default-groups --no-emit-project --no-header --format pylock.toml

lock: ## Re-resolve the engine's pins after editing them in pyproject.toml: uv.lock, pylock.engine.toml, src/engine/pins.ts
	uv lock
	$(EXPORT) -o $(LOCK)
	uv run python scripts/pins.py

lock-check: ## Fail if pylock.engine.toml or src/engine/pins.ts has fallen behind pyproject.toml
	$(EXPORT) --quiet | diff -u $(LOCK) - || (echo "$(LOCK) is stale; run make lock." >&2; exit 1)
	uv run python scripts/pins.py --check

lint: ## Ruff
	uv run ruff format .
	uv run ruff check .
	uv run ty check

# The same shape as `lint`: the formatter writes, then the linter reads. It is
# pointed at the TypeScript and the JavaScript beside it and nothing else -
# oxfmt would otherwise rewrap the ADRs and rewrite the corpus snapshots, which
# are prose and test data respectively. What oxlint has switched off, and why,
# is written down in .oxlintrc.json.
lint-ts: ## oxfmt and oxlint
	npm run format
	npm run lint

test: ## Pytest
	uv run pytest

# Polars 2 makes the streaming engine the default. Polars reads this variable
# itself, in pytest and in each child the tests start. It is 74-105% slower than
# make test (218-257 s against 125 s, 2026-10-24), so make check does not run it.
test-streaming: ## Pytest on polars' streaming engine, polars 2's default
	POLARS_ENGINE_AFFINITY=streaming uv run pytest

# The pathological shapes that take too long for make check sit behind
# CAPTAIN_GRID_SCALING in test_pathological_shapes.py; the rest run on every check.
scaling: ## Time the comparison at 25,000 and 50,000 rows, the guard against per-row Python, and the slow pathological shapes
	CAPTAIN_GRID_SCALING=1 uv run pytest engine/tests/test_scaling.py engine/tests/test_pathological_shapes.py -q

# Minutes and gigabytes, so it is asked for rather than run: the pair is written
# once and cached under $CAPTAIN_GRID_BUDGET_DIR (a temp directory by default).
# ADR-0010 records the numbers. The viewer phases scroll a 900,000 x 54 parquet
# and open the same columns as a csv, each in its own process, against a
# ceiling on its peak (budget.SCROLL_GIGABYTES, budget.OPEN_GIGABYTES). A cold
# open of the same columns as a workbook, in its own process, has ceilings on its
# time, its peak and what the engine holds after it (budget.WORKBOOK_*). The wide
# pair is 900,000 x 54 compared with a copy of itself, unkeyed and keyed, each
# in its own process (budget.WIDE_GIGABYTES, budget.WIDE_SECONDS). The drag asks
# 1,000 windows at random places in the viewer and in the keyed comparison,
# each in its own process (budget.DRAG_GIGABYTES, budget.DRAG_MILLISECONDS).
budget: ## Measure ADR-0010's budget: 500,000 x 25 both sides, read, compared, windowed; the viewer scrolling and opening 900,000 x 54, as a csv and as a workbook; a wide pair of 900,000 x 54 compared unkeyed and keyed; and a fast drag of 1,000 windows in the viewer and the keyed comparison
	CAPTAIN_GRID_BUDGET=1 uv run pytest engine/tests/test_budget.py -q -s

# A pair to benchmark with by hand: a, and b with columns dropped and added, rows
# removed and added, and cells changed, listed in changes.csv and orphans.csv. The defaults are 10,000,000 x 100 as CSV
# and parquet, which is gigabytes on disk; xlsx is asked for in FORMATS and holds
# at most 1,048,575 rows. `uv run python scripts/bench_data.py -h` has the rest.
# Write a benchmark pair a/b under tmp/bench:
# make bench-data ROWS=1000000 COLUMNS=100 CHANGES=100 REMOVED_ROWS=5 ADDED_ROWS=5 FORMATS=csv,parquet,xlsx
bench-data: ## Write a benchmark pair a/b under tmp/bench (ROWS, COLUMNS, CHANGES, ...)
	uv run python scripts/bench_data.py \
	  $(if $(ROWS),--rows $(ROWS)) $(if $(COLUMNS),--columns $(COLUMNS)) \
	  $(if $(CHANGES),--changes $(CHANGES)) $(if $(DROPPED),--dropped $(DROPPED)) \
	  $(if $(ADDED),--added $(ADDED)) $(if $(REMOVED_ROWS),--removed-rows $(REMOVED_ROWS)) \
	  $(if $(ADDED_ROWS),--added-rows $(ADDED_ROWS)) $(if $(FORMATS),--formats $(FORMATS)) \
	  $(if $(SEED),--seed $(SEED)) $(if $(OUT),--out "$(OUT)")

# The rival benchmark (ADR-0119): Captain Grid and each installed rival, on the same
# fixed-seed files. Each run is a new folder under tmp/rival-bench/ with its
# results.json. RIVALS= names the rivals (beyondcompare, datawrangler), SIZES= the
# rows, comma-separated. By default it runs on this machine: the open table's VS Code
# contenders (e2e/rival-bench.spec.ts, through scripts/rival_vscode.py) then open
# windows on this screen and take the focus, so an agent runs it only when the
# developer asks. With DOCKER=1 the runner runs in the Docker VS Code of the UI suite
# (ADR-0079), in the rival image (e2e/container/rival.Dockerfile), which installs the
# Data Wrangler pinned in scripts/datawrangler/extensions.txt and its venv. No window
# reaches this screen. Beyond Compare is skipped there, and the numbers are never
# for the README (ADR-0119).
#
# What `make rival-bench` runs, one run at a time, in this order. For each of
# 100,000, 1,000,000, 5,000,000 and 10,000,000 rows (4 x 11 = 44 runs):
#    1. Captain Grid, engine headless, compares the CSV pair         (compare table)
#    2. Captain Grid tab compares the CSV pair (to first differences) (compare)
#    3. Captain Grid opens the CSV                                    (open table)
#    4. Captain Grid opens the Parquet                                (open)
#    5. Captain Grid opens the CSV again (warm: in the disk cache)    (open)
#    6. Captain Grid opens the Parquet again (warm)                   (open)
#    7. Beyond Compare compares the CSV pair                          (compare)
#    8. Data Wrangler opens the CSV                                   (open)
#    9. Data Wrangler opens the Parquet                               (open)
#   10. Data Wrangler opens the CSV again (warm)                      (open)
#   11. Data Wrangler opens the Parquet again (warm)                  (open)
# Runs 1, 2 and 7 measure the time and the peak memory. Runs 3, 4, 8 and 9 measure
# the first rows, the peak memory, the memory 10 s after, a drag to the last row
# and the end key to the last row. Above 100,000 rows, runs 8 and 9 do not scroll
# (RIVAL_SCROLL=<rows> moves this limit). The warm runs measure the first rows and
# the peak memory. Each run stops at 10 minutes or at 80% of the RAM ("gave up"), and
# the run goes on. Before the first run, it makes the files once.
# RIVALS=datawrangler runs only the open table (3-6, 8-11). RIVALS=beyondcompare
# runs only the compare table (1, 2, 7). SIZES=100000 runs only that size.
RIVAL_ARGS = $(if $(RIVALS),--rivals $(RIVALS)) $(if $(SIZES),--sizes $(SIZES)) \
  $(if $(RIVAL_SCROLL),--rival-scroll-rows $(RIVAL_SCROLL))

rival-bench: ## Run the rival benchmark on this Mac (windows take the focus), or in Docker with DOCKER=1: make rival-bench SIZES=100000 RIVALS=datawrangler
ifeq ($(DOCKER),)
	uv run python scripts/rival_bench.py $(RIVAL_ARGS) --host
else
	$(MAKE) package
	RIVAL=1 RIVAL_ARGS="$(RIVAL_ARGS)" VSIX=$(VSIX) WORKERS=1 scripts/e2e-container.sh
endif

# Copy a run's results.json to docs/benchmarks/<date>.json and write the two tables
# in docs/benchmarks.md from it (ADR-0119). The prose around the markers stays.
# Without RUN=, it publishes the newest run folder in tmp/rival-bench/.
rival-bench-publish: ## Publish the newest rival benchmark run to docs/benchmarks, or one run: make rival-bench-publish RUN=tmp/rival-bench/<folder>
	uv run python scripts/rival_bench_publish.py $(if $(RUN),"$(RUN)")

# A specimen is a committed file held to the reading approved for it
# (engine/tests/specimen.py). Adding one approves its first reading and leaves its
# origin for a person to fill in, which the suite fails on until they have; a
# changed reading fails the suite until it is approved, and the approval is the
# diff in git.
SPECIMEN := uv run python engine/tests/specimen.py

specimen: ## Add FILE to the specimen corpus and approve its reading: make specimen FILE=path/to/file.xlsx
	$(if $(FILE),,$(error FILE is missing. Usage: make specimen FILE=path/to/file.xlsx))
	$(SPECIMEN) add "$(FILE)"

specimen-approve: ## Rewrite every specimen's approved reading, or NAMES="a.csv b.xlsx"; review the diff
	$(SPECIMEN) approve $(NAMES)

# The corpus (ADR-0003): each fixture in engine/tests/corpus/fixtures.mjs is
# exported to tables/, and the engine's answer for each snapshot is recorded in
# snapshots/ under that snapshot's session. A fixture with no snapshot gets a
# defaults one. The diff in git is the review.
corpus-record: ## Export the corpus fixtures' tables and record every snapshot from the engine; review the diff
	npm run corpus:export
	uv run python engine/tests/corpus_fixtures.py

# CI has no LibreOffice, so its specimens are made here and committed: each is
# engine/tests/specimens/libreoffice/orders.fods saved by a headless soffice, its
# sidecar's origin written and its reading approved. SOFFICE picks another soffice.
libreoffice-specimens: ## Remake the LibreOffice specimens from their source with soffice, and approve their readings
	uv run python engine/tests/libreoffice.py

# Workbooks from producers this project cannot run, taken unchanged from calamine's
# and Apache POI's test files, and parquets and csvs from apache/parquet-testing and
# csv-spectrum, at the commits engine/tests/vendored.py pins, beside the licenses
# they require; each sidecar says where from and why, and a mark a person added is
# kept. Needs the network, so make check never runs it.
vendored-specimens: ## Fetch the vendored specimens again at their pinned commits, and approve their readings
	uv run python engine/tests/vendored.py

# The generated-value properties of test_generated_values.py, which make check
# runs derandomised at a hundred examples, run here with a fresh seed and
# EXAMPLES of them (five thousand by default, about fifteen minutes, which conftest.py sets). Each falsifying table, shrunk, is
# written into engine/tests/specimens/fuzzed/ marked expected-to-fail under a new
# needs-triage ticket, so a bug found once stays found.
FUZZED_PROPERTY := engine/tests/test_generated_values.py::test_a_generated_table_holds_in_every_format_and_reads_the_same_in_each

# The property writes a generated table in every format and checks that each one
# reads back the same. This runs it verbosely with Hypothesis's statistics; make ci
# FUZZ=1 runs it too, on Linux.
fuzz: ## Search the generated-value properties hard, saving each failure as a specimen: make fuzz EXAMPLES=5000
	CAPTAIN_GRID_HYPOTHESIS=fuzz CAPTAIN_GRID_FUZZ_SAVE=1 $(if $(EXAMPLES),CAPTAIN_GRID_FUZZ_EXAMPLES=$(EXAMPLES),) \
	  uv run pytest -v -s --hypothesis-show-statistics "$(FUZZED_PROPERTY)"

# .github/workflows/ci.yml, started on each PR to main and by hand: make check on
# Linux. The slow jobs run only when asked for: WINDOWS=1 adds make check on
# Windows, MACOS=1 on macOS (billed at ten times Linux), and FUZZ=1 adds make fuzz
# on Linux, whose specimens come back as the run's fuzzed-specimens artifact.
# EXAMPLES passes on to the fuzz job and asks for it too. The branch must be
# pushed, and GitHub dispatches only a workflow that main also holds.
ci: ## Run CI on the current branch, pushed, and follow it to its result: make ci FUZZ=1 EXAMPLES=5000 WINDOWS=1 MACOS=1
	EXAMPLES=$(EXAMPLES) FUZZ=$(FUZZ) WINDOWS=$(WINDOWS) MACOS=$(MACOS) GREP= scripts/ci.sh

# .github/workflows/e2e.yml, started only by hand (ADR-0050): make test-e2e on a
# Windows runner, against the portable VS Code, its report back as the run's
# e2e-report artifact. Like make ci, the branch must be pushed and main must hold
# the workflow.
ci-e2e: ## Run the UI suite on a GitHub Windows runner, pushed, and follow it to its result: make ci-e2e GREP=viewer
	WORKFLOW=e2e.yml GREP="$(GREP)" EXAMPLES= FUZZ= WINDOWS= MACOS= scripts/ci.sh

test-ts: ## node --test, over the extension host, the comparison tab, the corpus export and the UI suite's helpers
	npm test

# test-ts runs it too; this lists every ink's ratio, for choosing a colour.
contrast: ## Measure every ink in the tab's palette against what it sits on, at WCAG AA
	node --test --test-reporter=spec src/view/contrast.test.ts

# The worst case, a screen of long unrelated values, is the cost to watch.
characters-cost: ## Time painting a screen of changed cells with and without their changed characters marked
	node src/view/characters-cost.ts

typecheck: ## tsc
	npm run typecheck

build: ## Bundle the extension host, the comparison tab and the agents' captain-grid command into dist/
	npm run build

watch: ## Rebuild dist/ on every save, for the Extension Development Host
	npm run watch

# The mark is drawn once, in src/view/logo.ts; this writes its files from it.
logo: ## Write the extension icon (media/icon.png) and the editor tab's icon (media/tab.svg) from src/view/logo.ts
	node scripts/logo.ts

PROTOTYPE := src/core/prototypes/captain-grid.prototype.html

# One double-clickable file with no build step, which is the whole point of it:
# the design questions it holds open are ones you can only answer by clicking.
# STAGED=banner or HEADER=menu open straight into a variant.
prototype: ## Open the interaction prototype in a browser
	open "file://$(CURDIR)/$(PROTOTYPE)$(if $(STAGED),?staged=$(STAGED),$(if $(HEADER),?header=$(HEADER),))"

# One platform-independent .vsix. It carries no uv: the first build that needs
# one downloads the pinned uv into the extension's storage (ADR-0035).
PACKAGE_VERSION := $(shell node -p "require('./package.json').version")
EXTENSION_ID := $(shell node -p "p = require('./package.json'); p.publisher + '.' + p.name")
VSIX = captain-grid-$(PACKAGE_VERSION).vsix
VSCE := npx --yes @vscode/vsce

package: ## Build a .vsix, for installing without the Development Host
	$(VSCE) package --out $(VSIX)

# Each release is a new version, so VS Code restarts for the update.
# BUMP= is the npm version part: patch, minor or major.
# NOTES= is optional text for the top of the GitHub release notes. Below it,
# GitHub lists the PRs merged since the last release.
# scripts/publish.sh does the steps (ADR-0116). The Marketplace upload is
# manual, because Microsoft retired the global tokens that vsce needs. GitHub
# and the Marketplace get the same .vsix. The Marketplace cannot use a version
# two times, even after an unpublish.
BUMP ?= patch
export NOTES

publish: leak-check ## Bump (BUMP=patch|minor|major), build, commit, push, create the GitHub release (NOTES="..." on top of the PR list); the Marketplace upload is manual
	MAKE=$(MAKE) BUMP=$(BUMP) scripts/publish.sh

install: package ## Build the .vsix and install it into the VS Code on this machine
	code --install-extension $(VSIX) --force

# The UI suite (ADR-0050, ADR-0079): Playwright driving VS Code on a throwaway
# profile, with the .vsix just packaged. It needs uv on PATH.
#
# make test-e2e runs it in Linux VS Code inside a Docker container, on one
# virtual display for each worker (e2e/container/, scripts/e2e-container.sh,
# ADR-0118), so no window, focus, pointer or clipboard reaches this machine's,
# and the workers take no lock. The profiles, workspaces
# and caches live on the Docker volume captain-grid-e2e; the report and
# results come back to tmp/e2e/. The script starts Docker when it does not
# answer, and builds the image when it is missing, more than 7 days old, or
# built from another package lock or Dockerfile. On Windows, which has no
# container, it is the run on this machine.
#
# make test-e2e-mac runs it in the VS Code installed on this machine (or CODE=,
# an app bundle on macOS, Code.exe's folder on Windows). A window opens and
# takes the focus, and it is closed at the end, pass or fail.
#
# On Windows (make ci-e2e runs it on a GitHub runner; see c4697c4):
#   1. Install Node, uv, VS Code, Git for Windows and GNU make
#      (winget install ezwinports.make).
#   2. From Git Bash, not cmd or PowerShell, since the recipes are sh:
#      npm ci, then make test-e2e.
#   3. CODE= defaults to the user install, %LOCALAPPDATA%\Programs\Microsoft VS Code;
#      for a system install, make test-e2e CODE="/c/Program Files/Microsoft VS Code".
#   The likeliest first failures are the tests that type a path into VS Code's
#   own open dialog, and any that match a tab title or path holding a `/`.
#
# Each run ends with its wall time and its 10 slowest tests
# (e2e/timing-reporter.ts), which cannot fail it. A look prints neither.
#
# Everything it writes is under tmp/e2e/, less Playwright's ffmpeg for the
# videos, fetched once into its own cache, and in a worktree the profile, which
# goes to a short folder in the temp folder so VS Code's socket path fits. Run by hand; make check does not run it.
# GREP= runs the tests whose titles match; REUSE=1 keeps the last run's profile,
# environment and all, and skips the first-use test that builds it. SLOW=
# pauses that many milliseconds before each click and key, to watch a run;
# KEEP=1 records and keeps every test's trace and video, a pass too, for make
# test-e2e-report. Without it a passing test records nothing: a failed test is
# run once more, and only that retry records its trace and video, kept in the
# report with the first try's screenshot; one that then passes shows as flaky.
# WORKERS= runs that many VS Code windows at once, 4 on macOS and Linux and 1 on Windows
# unless set: each worker takes its own copy of the profile and its own
# workspace after the setup test (ADR-0077), and GREP=, REUSE=1, SLOW= and
# KEEP=1 work with any number. WORKERS=1 is the serial run, to rule out the
# workers when a test fails.
define e2e-here
@npx playwright install ffmpeg
VSIX=$(VSIX) REUSE=$(REUSE) CODE="$(CODE)" SLOW=$(SLOW) KEEP=$(KEEP) WORKERS=$(WORKERS) npx playwright test -c e2e/playwright.config.ts \
  $(if $(REUSE),--project ui --no-deps,) $(if $(GREP),--grep "$(GREP)",)
endef

test-e2e: package ## Package, then run the UI suite in a Docker container, off this machine's screen (on Windows, on this machine): make test-e2e GREP=viewer REUSE=1 WORKERS=1 SLOW=500 KEEP=1
ifeq ($(OS),Windows_NT)
	$(e2e-here)
else
	@if [ -n "$(CODE)" ]; then echo "CODE= names a VS Code on this machine: use make test-e2e-mac CODE=…" >&2; exit 2; fi
	VSIX=$(VSIX) GREP="$(GREP)" REUSE=$(REUSE) WORKERS=$(WORKERS) KEEP=$(KEEP) SLOW=$(SLOW) scripts/e2e-container.sh
endif

test-e2e-mac: package ## Package, then run the UI suite on this machine's screen, in the installed VS Code: make test-e2e-mac GREP=viewer REUSE=1 WORKERS=1 CODE=… SLOW=500 KEEP=1 (E2E_PROFILE=dir puts the profile there; a worktree gets a short one in the temp folder)
	$(e2e-here)

scroll-cost: ## Time a frame of scrolling a wide comparison in the installed VS Code, on this machine's screen, a screen at a time: make scroll-cost REUSE=1
	SCROLL_COST=1 $(MAKE) test-e2e-mac GREP="scroll cost" WORKERS=1

test-e2e-slow: ## The UI suite on this machine's screen, slowed down to watch, every test's video kept: make test-e2e-slow GREP=viewer REUSE=1 SLOW=1000
	$(MAKE) test-e2e-mac SLOW=$(or $(SLOW),500) KEEP=1

# A look (ADR-0079, the UI suite runs in a container): one window in the container,
# off this machine's screen, pointer, keyboard and clipboard. It installs the
# build into the last profile. When there is no profile, the setup test builds
# it first. The look opens the file or the pair by a vscode:// link, as
# captain-grid does. Then it replays STEPS at the screenshot's pixels, which
# are CSS pixels (e2e/look.ts gives the steps). Each look starts from the same
# state: nothing is kept between looks. Windows has no container, so no look.
ui-look: $(if $(filter Windows_NT,$(OS)),,package) ## Screenshot a tab in the container, off this machine's screen, to SHOT (default tmp/ui.png): make ui-look FILE=tmp/a.csv or LEFT=tmp/a.csv RIGHT=tmp/b.csv, STEPS='click 600,300; scroll 0,400; type x; key enter', THEME='Default Light Modern', WIDTH=900
ifeq ($(OS),Windows_NT)
	@echo "make ui-look needs the container, which Windows does not have." >&2; exit 2
endif
	@if [ -n "$(FILE)" ] && [ -z "$(LEFT)$(RIGHT)" ]; then :; \
	elif [ -z "$(FILE)" ] && [ -n "$(LEFT)" ] && [ -n "$(RIGHT)" ]; then :; \
	else echo "Give FILE= for a viewer, or LEFT= and RIGHT= for a comparison." >&2; exit 2; fi
	LOOK=1 VSIX=$(VSIX) STEPS="$(STEPS)" THEME="$(THEME)" WIDTH="$(WIDTH)" SHOT="$(abspath $(SHOT))" \
	  $(if $(FILE),FILE="$(abspath $(FILE))",) \
	  $(if $(LEFT),LEFT="$(abspath $(LEFT))" RIGHT="$(abspath $(RIGHT))",) \
	  scripts/e2e-container.sh

test-e2e-report: ## Open the last UI suite run's report, from the container or this machine, with each failure's screenshot and its retry's trace and video, and under KEEP=1 each pass's trace and video
	npx playwright show-report tmp/e2e/report

# UI tests against this very VS Code window. macOS only; the terminal needs
# Screen Recording and Accessibility. See CLAUDE.md.
UI := scripts/ui
SHOT ?= tmp/ui.png

dev-reload:
	osascript $(UI)/palette.applescript "Developer: Reload Window"

ui-reload: install ## Install the build and reload the whole window, extension included; a session in its terminal carries on, less its IDE tools
	osascript $(UI)/palette.applescript "Developer: Reload Window"

ui-refresh: install ## Install the build and reload only the Captain Grid tabs; the webview's CSS and JS, not the extension's
	osascript $(UI)/palette.applescript "Developer: Reload Webviews"

# Both go by a vscode:// link (src/links.ts) to the window last used, with no
# palette, dialog or pause; the first one may ask to let Captain Grid open links.
ui-compare: ## Open LEFT and RIGHT in a comparison tab: make ui-compare LEFT=tmp/mida.xlsx RIGHT=tmp/midb.xlsx
	code --open-url "$$(node $(UI)/link.mjs compare "left=$(abspath $(LEFT))" "right=$(abspath $(RIGHT))")"

ui-palette: ## Run a command from the palette by its title: make ui-palette COMMAND='Captain Grid: New Comparison'
	osascript $(UI)/palette.applescript "$(COMMAND)"

ui-view: ## Open FILE in a viewer tab: make ui-view FILE=tmp/biga.parquet
	code --open-url "$$(node $(UI)/link.mjs view "file=$(abspath $(FILE))")"

ui-shot: ## Screenshot the screen to SHOT (default tmp/ui.png); REGION=x,y,w,h in points crops it
	screencapture -x $(if $(REGION),-R $(REGION),) $(SHOT)

ui-click: ## Click at screen points, MOD=cmd, shift or cmd+shift to hold them: make ui-click X=566 Y=201
	@test -x tmp/ui-click -a tmp/ui-click -nt $(UI)/click.swift || swiftc -O $(UI)/click.swift -o tmp/ui-click
	tmp/ui-click $(X) $(Y) $(MOD)

ui-scroll: ## Scroll sideways DX pixels at screen points, negative to the right, and DY down the grid, negative downwards: make ui-scroll X=566 Y=400 DX=-300 DY=0
	@test -x tmp/ui-scroll -a tmp/ui-scroll -nt $(UI)/scroll.swift || swiftc -O $(UI)/scroll.swift -o tmp/ui-scroll
	tmp/ui-scroll $(X) $(Y) $(or $(DX),0) $(or $(DY),0)

ui-type: ## Type TEXT into whatever has the focus: make ui-type TEXT='[cost] > 3'
	osascript -e 'on run argv' -e 'tell application "System Events" to keystroke (item 1 of argv)' -e 'end run' "$(TEXT)"

ui-key: ## Press KEY (enter, tab, escape, up, down, left, right, delete): make ui-key KEY=enter
	osascript -e 'tell application "System Events" to key code $(or $(UI_KEY_$(KEY)),$(error KEY is one of enter tab escape up down left right delete))'

UI_KEY_enter := 36
UI_KEY_tab := 48
UI_KEY_escape := 53
UI_KEY_up := 126
UI_KEY_down := 125
UI_KEY_left := 123
UI_KEY_right := 124
UI_KEY_delete := 51

uninstall: ## Uninstall Captain Grid from the VS Code on this machine
	code --uninstall-extension $(EXTENSION_ID)

delete_uv:
	rm -rf ~/Library/Application\ Support/Code/User/globalStorage/gregkral.captain-grid

LEFT ?=
RIGHT ?=
ARGS ?=

# make captain-grid LEFT=tmp/a.xlsx RIGHT=tmp/b.xlsx ARGS="--rows 40"
captain-grid: ## Run the engine CLI: make captain-grid LEFT=path/to/a.xlsx RIGHT=path/to/b.xlsx
ifndef LEFT
	$(error LEFT is missing. Usage: make captain-grid LEFT=path/to/a.xlsx RIGHT=path/to/b.xlsx)
endif
ifndef RIGHT
	$(error RIGHT is missing. Usage: make captain-grid LEFT=path/to/a.xlsx RIGHT=path/to/b.xlsx)
endif
	uv run python -m captain_grid_engine.cli $(LEFT) $(RIGHT) $(ARGS)

# Feature runs (docs/agents/feature-runs.md): the supervisor builds each feature
# in its own Claude Code session in a Terminal.app window, and merges it into the
# run branch. caffeinate keeps the Mac awake while it runs. Ctrl-C stops only
# the supervisor; the session goes on.
RUN_SETUP := npm ci
# The start of a run on the subscription folder $(1). The record keeps the folder.
features_start = $(if $(FEATURES),,$(error FEATURES is missing. Usage: make $@ FEATURES="slug1 slug2")) \
	CLAUDE_CONFIG_DIR=$(1) caffeinate -i uv run python scripts/features.py start $(FEATURES) --setup '$(RUN_SETUP)'

features: ## Build features in order, unattended, on the ~/.claude subscription: make features FEATURES="a b c"
	$(call features_start,$(HOME)/.claude)

features2: ## Build features in order, unattended, on the ~/.claude2 subscription: make features2 FEATURES="a b c"
	$(call features_start,$(HOME)/.claude2)

features-resume: ## Continue a run after any stop: the newest run, or make features-resume RUN=<id>
	caffeinate -i uv run python scripts/features.py resume $(RUN)

features-stop: ## Stop a run cleanly, to continue later: the newest run, or make features-stop RUN=<id>
	uv run python scripts/features.py stop $(RUN)

features-clean: ## Remove a run's worktree and keep its run branch: the newest run, or make features-clean RUN=<id>
	uv run python scripts/features.py clean $(RUN)
