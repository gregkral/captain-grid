---
Status: accepted
---

# The UI suite runs in parallel workers

Amends ADR-0050 (the UI suite drives the real VS Code and is run by hand).

The UI suite ran its tests one at a time, in one worker. No test is slow (about 3 s each), but there are about 200 of them, so a full run took more than 12 minutes. A slow suite is run less. **Now the suite runs in `WORKERS=` VS Code windows at once, each test still in a new window of the real installed VS Code.**

**One profile for each worker.** The setup test (a new user's first use) runs alone first and builds the managed environment in the throwaway profile. Then each worker makes its own copy of the whole profile (user data with the managed environment, extensions, uv's cache) and its own empty workspace, named by its parallel index (`ownFolders` in `e2e/vscode.ts`). On macOS the copy is an APFS clone (`cp -c`), which takes almost no time and no disk. Elsewhere it is a plain copy. Everything that reads the profile, the workspace, the settings or the storage reads the worker's own. A test in one worker thus never sees the settings, extensions, tabs or files of a test in another. Under `REUSE=1` the copies come from the profile that the last run left. Playwright's `fullyParallel` spreads the tests of one file over the workers. The notebook and debug files are the exception: their tests stay in one worker, because their `beforeAll` installs extensions and builds a venv.

**Locks for what the machine shares.** The clipboard and the front window are one for the whole machine, not one for each profile. A test that needs one asks for it by a fixture (`clipboard` or `front`), which holds a file lock under the suite's temp folder for the whole test. A test that asks for neither takes no lock, so the tests that need one run among the others and not in a serial group at the end.

- `clipboard` is for a test that reads or writes the clipboard. The fixture also reads the clipboard's text for the test.
- `front` is for a test that waits on a hover: a hover card's wait, or the line under the pointer. Each new window comes in front of the others, and Chromium then tells the page under the pointer that the mouse left it. So while a test holds `front`, no other worker opens a window (`Locks.opening` in `e2e/locks.ts`), and its own window is brought in front.
- The focus is fixed at its cause, with no lock. Playwright keeps the workbench page focused when its window goes behind, but a webview runs in a process of its own and lost its focus. The window fixture now keeps each webview focused the same way (`keepFocused` in `e2e/vscode.ts`). A workbench menu item that loses the pointer is pointed at again (`choose`).

**A new window for each test stays.** It costs about 1 s for each test, and the workers divide that cost. A window that no earlier test changed is what makes a test pass the same alone and in a full run.

**Recording only on a retry.** A failed test runs once more (`retries: 1`). Only that retry records its trace and its video. A pass records nothing, so the run spends no time on files that it deletes. `KEEP=1` records every try.

**The Marketplace cache.** The extensions that the notebook and debug tests install are downloaded at most once in 7 days, into `tmp/e2e/marketplace/`, and each worker installs them from there into its own profile. The managed environment is never kept: a run without `REUSE=1` still builds it from nothing.

**Considered options:**

- *One window for many tests.* It saves the start of a window, but a test then starts from what the last test left: tabs, settings, focus, the state of a webview. The order of tests starts to matter, and a failure points at the wrong test. Rejected.
- *Fewer, longer tests with steps.* It saves starts too, but one failure then hides the steps after it, and a test no longer names one thing that a user can do. Rejected.
- *Chromium and a fake host.* Rejected in ADR-0050, and still for the same reason: it tests the fake, not VS Code.
- *One profile shared by all workers.* VS Code allows one instance for each user data folder, and the tests write settings, install extensions and leave workspace state. Rejected.

**Consequences:**

- `make test-e2e` opens 4 windows at once on macOS (1 elsewhere, until the Windows runner is checked with more). More did not help: 6 workers took 9.1 min against 6.5 min for 4 on the developer's Mac. The machine is busy for the run, and a test that measures time (`make scroll-cost`) runs with one worker.
- A new test that uses the clipboard or needs the front window must ask for the lock, or it can fail at random in a parallel run.
- A spec must read `WORKSPACE` and `STORAGE` while a test runs, not when the spec loads, because the worker sets them after the load.
- The workers of `make test-e2e` now open their windows in a container, on a virtual screen, and the locks hold that screen and clipboard: see ADR-0079. `make test-e2e-mac` opens them on the Mac, as above.
- In the container, each worker now has its own virtual display, and the locks are off there; they stay for a shared real screen: see ADR-0118.
