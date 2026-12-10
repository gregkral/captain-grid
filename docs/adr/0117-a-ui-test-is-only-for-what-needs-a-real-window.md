---
Status: accepted
---

# A UI test is only for what needs a real window

Amends ADR-0050 (the UI suite drives the real VS Code and is run by hand).

The UI suite grew from about 200 tests (ADR-0077, the UI suite runs in parallel workers) to about 580, and no one saw it. A full run takes an estimated 15 to 18 minutes, plus the environment build, so the developer runs it less. Many tests cost a window and check little. **Now a UI test is only for what needs a real window: focus, the menus, the round-trip to the extension host, and the drawing. Logic (a count format, a wording, a list filter) goes to `node --test`.**

**The parity rule for tests changes.** The parity rule itself does not change: what a user can do, see or wait on in the [[viewer]] works and reads the same in the comparison. Before, each such behaviour had a UI test on each side. **Now, where one shared function (in `viewer.ts`, `profile.ts` or `loading.ts`) draws a behaviour on both sides, it has a UI test on one side only. It has a UI test on each side only where the code of the two sides differs.** The second test of a shared function opens one more window to check the same code.

**The four criteria for a cut.** A test leaves the UI suite when it is:

- **(a) A twin** under the parity rule above: the same behaviour on the other side, drawn by one shared function. The test on the other side stays.
- **(b) A cosmetic check** that `make ui-look` (a screenshot of a tab) finds better, for example a size in pixels or the shape of the pointer.
- **(c) Pure logic** in the form of a UI test. It is moved to a `node --test` unit, not only deleted. The move can pull the logic out into an exported pure function, with no change in behaviour. Where that is not a small change, the test stays in the suite.
- **(d) A subset** of another test: its steps and its assertions are all in that test.

The pull request that removes or moves tests lists each one with its criterion. For (a) and (d) it also names the test that still covers the behaviour. A cut changes product code only for a move under (c).

**Considered options:**

- *A UI test on each side, as before.* It also finds a side that stops calling the shared function. But each twin costs a window, and the twins are a part of why the suite is slow. Rejected.
- *More workers.* 6 workers took longer than 4 on the developer's Mac (ADR-0077). Rejected.
- *A small smoke run beside the full suite.* Then two sets of tests need care, and the full set runs even less. Rejected: `make test-e2e` stays the one full suite.
- *Delete the logic tests with no unit test.* Then nothing checks the logic. Rejected.

**Consequences:**

- No test finds a side that stops calling the shared function. A change that makes the code of the two sides differ adds the UI test for the other side in the same change.
- The suite no longer checks the look. `make ui-look` checks it, by hand.
- A moved test runs in `make check`, so it now runs on each change.
- An earlier ADR that says a behaviour has a UI test on each side records the state at its date. This rule replaces that part.
- A wrong cut comes back with a revert.
