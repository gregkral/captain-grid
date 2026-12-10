---
Status: accepted
---

# The UI suite drives the real VS Code, and is run by hand

The engine is held by pytest, the corpus (ADR-0003) and the specimens. The extension host (`extension.ts`) and the tab (`src/view/main.ts`) are not: nothing checks that a real file, opened the way a user opens it, draws the right grid and answers a click. Until now that check was an agent looking at screenshots through the `ui-*` targets, which costs tokens every time and proves nothing between times.

**The UI suite is Playwright driving the VS Code installed on this machine**, through `_electron`, with Captain Grid installed from a freshly packaged .vsix into a throwaway profile (its own `--user-data-dir` and `--extensions-dir`), over an empty workspace. Its first test is a new user's first use: the managed environment is built from nothing (ADR-0034, ADR-0035), because the throwaway profile has none. Every other test opens pre-selected specimens and corpus pairs through the menus, the palette and the Variables pane, and finds what is on screen with Playwright's own locators — role and text first, `data-testid` only where nothing stable is there to hold.

**It is run by hand, locally with `make test-e2e` or on a GitHub Windows runner with `make ci-e2e`, and nothing waits on it.** It is not part of `make check`, not in `make ci`'s workflow, and never started by a push. A full run takes minutes, most of it the environment build.

**Considered options:**

- Chromium and a fake host that replays `messages.ts`. Fast and deterministic, and it could run in CI. But `extension.ts`, `panel.ts` and `viewer-panel.ts` import `vscode` directly, so it means either faking the `vscode` module or keeping a second host. Either one drifts from the real host, and then the suite tests the fake. It also cannot reach the explorer menus, the debug Variables pane or a notebook.
- The working tree loaded with `--extensionDevelopmentPath`. Faster to start, but it is not the artifact a user installs, and the user's own profile, with its settings and other tabular extensions, leaks in.
- `@vscode/test-electron`'s downloaded VS Code. The installed one is what the user runs, and it keeps itself up to date.

**Consequences:**

- A change to `messages.ts` or the tab's markup can break the suite without `make check` noticing. The next manual run is where that shows.
- A VS Code window opens and takes the focus while the suite runs.
- The notebook and debug snapshot tests install the Python, Jupyter, debugpy and Data Wrangler extensions from the Marketplace. Their .vsix files are kept between runs in `tmp/e2e/marketplace/` and downloaded again when they are more than 7 days old, so that new versions get tested. The suite needs the network for uv on each run without `REUSE=1` (the managed environment is never kept), and for these extensions when their cache is missing or old.
- `make test-e2e REUSE=1` keeps the last run's profile, to iterate on one test without rebuilding the environment. A run without it is always from scratch.
- The suite runs in parallel workers, each with its own copy of the profile, and each test still in a new window: see ADR-0077.
- `make test-e2e` now runs the suite in Linux VS Code in a container, off the developer's screen, and the run on the installed VS Code is `make test-e2e-mac`: see ADR-0079.
- The suite does not check all that the tab does. A UI test is only for what needs a real window, and a behaviour that one shared function draws is tested on one side: see ADR-0117.
