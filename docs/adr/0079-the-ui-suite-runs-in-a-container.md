---
Status: accepted
---

# The UI suite runs in a container, off the developer's screen

Amends ADR-0050 (the UI suite drives the real VS Code and is run by hand) and ADR-0077 (the UI suite runs in parallel workers).

The developer's one MacBook is also the personal laptop. A full run of the UI suite on it opens about 200 windows in 4 workers, each in front of what the developer watches. The `front` tests pull their window in front on purpose, and the `clipboard` tests write the machine's clipboard. Agents run the suite often, so the laptop was not usable for long periods. **Now `make test-e2e` runs Linux VS Code in a Docker container, on a virtual display (Xvfb), so no window, focus, pointer or clipboard reaches the Mac. The visible run on the Mac stays, as `make test-e2e-mac`.**

**The container.** The image (`e2e/container/Dockerfile`) is for linux/arm64, so the Mac runs it with no emulation. It holds the latest stable Linux VS Code, Xvfb, Node with the repo's Playwright, uv and Python. `scripts/e2e-container.sh` starts it with the repo shared read-only. `e2e/container/run.sh` copies the repo to a Docker volume (`captain-grid-e2e`), where the profiles, workspaces and caches also stay between runs, because a folder shared from the Mac is slow. The report and the results come back to the Mac's `tmp/e2e/`, so `make test-e2e-report` shows the last run, from either place. `GREP=`, `REUSE=1`, `WORKERS=`, `KEEP=1` and `SLOW=` work as on the Mac. Where the suite's code is different for each platform (the VS Code executable, the CLI, the profile copy, the worker count), it now has a Linux case too (`e2e/vscode.ts`). The `front` and `clipboard` locks stay: the windows in the container still share one screen and one clipboard, but they are the container's. A test that drags (the pane divider, a column's grip) now takes `front` too, as a hover test does: a new window in front takes the pointer capture, and the drag stops where it was.

**The 1.25× rule, and the times.** The container run had to take at most 1.25 times the Mac run, or the change would stop. A spike, before this change, measured both on the same machine and day, with 4 workers each: the full suite took 343 s in the container and 460 s on the Mac (0.75×), and a 9-test `GREP` 26 s against 36 s.

**The Linux skip rule.** Every test runs in the container and on the Mac. A test that cannot run on Linux skips there with a stated reason, for the developer to accept. None does yet: each Linux-only failure of the spike was fixed at its cause.

**The container draws as this Mac draws, in two ways:**

- Scroll bars are drawn over the page (`--enable-features=OverlayScrollbar`), as on macOS. Linux's own scroll bars take room from the page.
- The virtual screen is the Mac's screen in points, 1470 x 956.

The reason: tests that measure what a narrow tab shows, or that drag a pane divider by a fixed amount, expect what the Mac shows. With Linux's scroll bars or a wider screen, they failed.

**`make test-e2e-mac`, `make test-e2e-slow` and `make scroll-cost` run on the Mac.** The first is the run of ADR-0050, to watch or to check what is only on macOS. A slowed-down run is for watching, so it is on the Mac. `scroll-cost` measures a frame on real hardware, not in a VM with no GPU. `make ci-e2e` does not change: the Windows runner runs the suite on Windows directly, and on Windows `make test-e2e` is the run on that machine, as there is no container.

**Considered options:**

- *A macOS VM (for example Tart).* It keeps the macOS build, but each VM is a whole macOS: large on disk, slow to start, and heavy for a 16 GB laptop. Rejected.
- *Hide the Mac windows in place* (off screen, or on another Space). The `front` tests need a window in front, and the clipboard is still the machine's. Rejected.

**Consequences:**

- The default run no longer tests the macOS build of VS Code. What is only on macOS (its menus, its dialogs, its keys) is tested only when the developer runs `make test-e2e-mac`.
- The default run does not test Linux's own scroll bars, and its screen is fixed to this Mac's size.
- `make test-e2e` needs Docker, but no step by hand. When the daemon does not answer, the script starts Docker Desktop in the background (`open -g -a Docker`) and waits for it. It builds the image on the first run, again when its VS Code is more than 7 days old (the Marketplace cache's rule), and again when the package lock or the Dockerfile changed. Labels on the image record the hash of those inputs and the time of the VS Code download. The image's own creation time is not used: a build for a new lock takes VS Code from the build cache.
- After Docker's first start, a container can stay in `Created`, and `docker run` then waits and does not stop. The script stops such a run after 60 s, removes the container and tells the developer to restart Docker Desktop.
- The machine stays usable while the suite runs, but the run still takes CPU and about 4 to 6 GB of RAM for the VM and its windows.
- Each worker now has its own virtual display in the container, so the locks are off there: see ADR-0118.
