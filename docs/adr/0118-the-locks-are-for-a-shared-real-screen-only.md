---
Status: accepted
---

# The locks are for a shared real screen only

Amends ADR-0077 (the UI suite runs in parallel workers) and ADR-0079 (the UI suite runs in a container).

The `opening`, `front` and `clipboard` locks (`e2e/locks.ts`) exist because all workers open their windows on one screen and share one clipboard. In the container all workers shared one virtual display too, so the locks stayed there. A full run spent about 470 s of worker time waiting on them, about 2 minutes of wall time. **Now, in the container, each worker opens its windows on its own virtual display, and no lock is taken. On a shared real screen (`make test-e2e-mac`, and Windows through `make ci-e2e`) the locks work as before.**

**One display for each worker.** `e2e/container/run.sh` starts one Xvfb display for each worker, at `:100` and up, each the size of the Mac's screen in points. The count is Playwright's worker count: `WORKERS=` when it is a number, or else 4. It tells the suite the count in `E2E_DISPLAYS`. The worker fixture `display` (`e2e/vscode.ts`) sets `DISPLAY` to its worker's display, so each window and each CLI call of that worker opens there. A worker that has no display stops with a message.

**The X clipboard is separate for each display.** This was checked in the container: two VS Code windows on display `:120` read the same clipboard text, and a window on display `:121` read its own text. So the `clipboard` lock is off too.

**The lock module knows the screen.** `Locks` takes `shared`: true when there is no `E2E_DISPLAYS`, that is, on a real screen. When it is false, `hold`, `holdFront` and `opening` take nothing and do not wait. The `front` fixture still brings its window in front and waits for the focus.

**Considered options:**

- *Keep one display and the locks.* It costs about 2 minutes of each run. Rejected.
- *Keep the `clipboard` lock in the container.* The check above shows that the clipboards are separate. Rejected.
- *A unit test for the on/off choice.* The full container run checks it (no lock waits), and `make test-e2e-mac` checks a real screen. Rejected, as the spec of this change says.

**Consequences:**

- The container no longer checks windows that fight for the focus, the pointer or the clipboard: no other window opens in front of a test's window there. `make test-e2e-mac` still checks it, so a run on the Mac is the one that finds a test that forgot its lock.
- A new test that uses the clipboard or needs the front window must still ask for the lock fixture, for the real screen.
- `make ui-look` (one window) opens on its worker's display, as a test does.
