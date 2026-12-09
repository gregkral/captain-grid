import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  elapsed,
  isAppLink,
  orphaning,
  pairCard,
  pairClock,
  readCard,
  readClock,
  setupCard,
} from "./loading.ts";
import type { Clock } from "./loading.ts";
import type {
  SetupEnd,
  SetupKind,
  SetupProgress,
  SetupStep,
  StepProgress,
} from "../engine/setup.ts";

describe("how long the read has taken", () => {
  test("starts at nothing", () => {
    assert.equal(elapsed(0), "00:00");
  });

  test("counts whole seconds, never rounding up", () => {
    assert.equal(elapsed(4_999), "00:04");
  });

  test("goes past a minute", () => {
    assert.equal(elapsed(83_000), "01:23");
  });

  test("a clock a little behind the host's is not a negative time", () => {
    assert.equal(elapsed(-40), "00:00");
  });
});

describe("the engine memory on a wait's clock line", () => {
  const loading = { title: "big.xlsx", bytes: 167_772_160, since: 0 };
  const pairing = {
    left: { title: "biga.xlsx" },
    right: { title: "bigb.xlsx" },
    step: "Converting the workbook",
    since: 0,
  };

  test("is not shown before the wait has lasted 2 s, so a fast open does not flicker", () => {
    assert.equal(readClock(loading, 1_999, 2_300_000_000), "160.0 MB · 00:01");
    assert.equal(pairClock(pairing, 1_999, 2_300_000_000), "00:01");
  });

  test("is shown from 2 s, once the engine has reported", () => {
    assert.equal(readClock(loading, 2_000, 2_300_000_000), "160.0 MB · 00:02 · engine 2.3 GB");
    assert.equal(pairClock(pairing, 2_000, 2_300_000_000), "00:02 · engine 2.3 GB");
  });

  test("is not shown while the engine has not reported", () => {
    assert.equal(readClock(loading, 5_000, undefined), "160.0 MB · 00:05");
    assert.equal(pairClock(pairing, 5_000, undefined), "00:05");
  });

  test("says the engine's newest report", () => {
    assert.equal(pairClock(pairing, 4_000, 2_300_000_000), "00:04 · engine 2.3 GB");
    assert.equal(pairClock(pairing, 6_000, 412_000_000), "00:06 · engine 412 MB");
  });

  test("reads the same in a viewer and a comparison", () => {
    const said = " · engine 1.6 GB";
    assert.ok(readClock(loading, 3_000, 1_600_000_000).endsWith(said));
    assert.ok(pairClock(pairing, 3_000, 1_600_000_000).endsWith(said));
  });

  test("counts the wait from the host's start, not the page's", () => {
    assert.equal(pairClock({ ...pairing, since: 10_000 }, 11_000, 412_000_000), "00:01");
  });
});

describe("what the card says while a pair is compared", () => {
  const since = 0;

  test("names both files with their sizes, and the step it is on", () => {
    const card = pairCard({
      left: { title: "mida.xlsx", bytes: 167_772_160 },
      right: { title: "midb.xlsx", bytes: 24_793_192 },
      step: "Reading the left file",
      since,
    });
    assert.deepEqual(card, {
      heading: "Comparing",
      files: ["mida.xlsx · 160.0 MB", "midb.xlsx · 23.6 MB"],
      step: "Reading the left file",
    });
  });

  test("a file that could not be looked at is named without a size", () => {
    const card = pairCard({
      left: { title: "mida.xlsx" },
      right: { title: "midb.xlsx", bytes: 2_048 },
      step: "Matching rows",
      since,
    });
    assert.deepEqual(card.files, ["mida.xlsx", "midb.xlsx · 2.0 KB"]);
  });
});

describe("what the card says while a file is read", () => {
  const since = 0;

  test("names the file, and no step while there is nothing to add to it", () => {
    assert.deepEqual(readCard({ title: "biga.parquet", bytes: 2_048, since }), {
      heading: "Reading biga.parquet",
    });
  });

  test("says the step that its heading does not", () => {
    const card = readCard({ title: "biga.parquet", since, step: "Sheet: Totals" });
    assert.equal(card.step, "Sheet: Totals");
  });
});

describe("what the setup card says in a file's tab", () => {
  const next = { state: "next" } as const;
  const started = 1_000_000;
  /** A setup of `kind` that began at `started`, with `steps` over the next ones. */
  const progress = (
    kind: SetupKind,
    steps: Partial<Record<SetupStep, StepProgress>> = {},
    ended?: SetupEnd,
  ): SetupProgress => ({
    kind,
    started,
    steps: { installer: next, python: next, engine: next, waiting: next, ...steps },
    ...(ended ? { ended: { ...ended, at: started } } : {}),
  });

  test("a fresh install promises once, about its download, and names the file", () => {
    const card = setupCard({
      progress: progress("fresh", { installer: { state: "now" } }),
      files: ["sales.parquet"],
      now: started,
      cancellable: true,
    });
    assert.equal(card.heading, "Setting up Captain Grid");
    assert.equal(
      card.promise,
      "This happens only once. Captain Grid downloads about 120 MB. " +
        "This takes from a few seconds to a few minutes.",
    );
    assert.equal(card.file, "sales.parquet opens when setup is done.");
    assert.deepEqual(card.buttons, ["cancel"]);
  });

  test("an update says it happens once after an update, with no MB figure", () => {
    const card = setupCard({
      progress: progress("update", { python: { state: "now" } }),
      files: ["sales.parquet"],
      now: started,
      cancellable: true,
    });
    assert.equal(card.heading, "Updating Captain Grid's engine");
    assert.equal(card.promise, "This happens once after an update.");
    assert.doesNotMatch(JSON.stringify(card), /MB/);
  });

  test("a pair names both files", () => {
    const card = setupCard({
      progress: progress("fresh"),
      files: ["old.csv", "new.csv"],
      now: started,
      cancellable: true,
    });
    assert.equal(card.file, "old.csv and new.csv open when setup is done.");
  });

  test("the three steps keep their labels, and a download with its size has a real bar", () => {
    const card = setupCard({
      progress: progress("fresh", {
        installer: { state: "now", received: 14_200_000, total: 27_000_000 },
      }),
      files: ["sales.parquet"],
      now: started,
      cancellable: true,
    });
    assert.deepEqual(card.steps, [
      {
        label: "Get the installer (uv)",
        state: "now",
        said: "in progress",
        figure: "14 of 27 MB",
        bar: { share: 14_200_000 / 27_000_000 },
      },
      { label: "Get Python", state: "next", said: "next" },
      { label: "Install the data engine (polars)", state: "next", said: "next" },
    ]);
  });

  test("a step with no byte count has a moving bar, and a done step has none", () => {
    const card = setupCard({
      progress: progress("fresh", {
        installer: { state: "done", received: 27_000_000, total: 27_000_000 },
        python: { state: "now" },
      }),
      files: ["sales.parquet"],
      now: started,
      cancellable: true,
    });
    assert.deepEqual(card.steps.slice(0, 2), [
      { label: "Get the installer (uv)", state: "done", said: "done" },
      { label: "Get Python", state: "now", said: "in progress", bar: "moving" },
    ]);
  });

  test("says it is still working from 30 seconds, and not before", () => {
    const at = (now: number) =>
      setupCard({ progress: progress("fresh"), files: ["a.csv"], now, cancellable: true }).slow;
    assert.equal(at(started + 29_999), undefined);
    assert.equal(
      at(started + 30_000),
      "Still working. A slow connection can make this take a few minutes.",
    );
  });

  test("a setup that waits on another window says so, with a moving bar", () => {
    const card = setupCard({
      progress: progress("fresh", { waiting: { state: "now" } }),
      files: ["sales.parquet"],
      now: started,
      cancellable: true,
    });
    assert.deepEqual(card.steps, [
      {
        label: "Wait for another VS Code window to do setup",
        state: "now",
        said: "in progress",
        bar: "moving",
      },
    ]);
    assert.deepEqual(card.buttons, ["cancel"]);
  });

  test("a failed setup says why, marks the step it failed on, and offers Retry and Show Log", () => {
    const card = setupCard({
      progress: progress(
        "fresh",
        { installer: { state: "done" }, python: { state: "failed" } },
        { state: "failed", reason: "uv exited with code 2 while creating an environment." },
      ),
      files: ["sales.parquet"],
      now: started + 60_000,
      cancellable: true,
    });
    const why =
      "Captain Grid could not finish setup: uv exited with code 2 while creating an environment.";
    assert.equal(card.heading, "Setup did not finish");
    assert.equal(card.promise, why);
    assert.equal(card.steps[1]?.said, "failed");
    assert.equal(card.slow, undefined);
    assert.deepEqual(card.buttons, ["retry", "log"]);
    assert.equal(card.alert, `Setup did not finish. ${why}`);
    assert.equal(card.running, false);
  });

  test("a setup that could not reach the internet says so in plain words, not uv's", () => {
    const card = setupCard({
      progress: progress(
        "fresh",
        { installer: { state: "failed" } },
        {
          state: "failed",
          reason:
            "it needs to download uv and the connection failed (3 tries, the last: ENOTFOUND github.com).",
          offline: true,
        },
      ),
      files: ["sales.parquet"],
      now: started,
      cancellable: true,
    });
    assert.equal(
      card.promise,
      "Captain Grid could not download what it needs. Check your internet connection or proxy.",
    );
  });

  test("a stopped setup says Captain Grid needs it, and offers Retry", () => {
    const card = setupCard({
      progress: progress("update", { python: { state: "now" } }, { state: "stopped" }),
      files: ["old.csv", "new.csv"],
      now: started,
      cancellable: true,
    });
    assert.equal(card.heading, "Setup stopped");
    assert.equal(card.promise, "Captain Grid needs setup to open files.");
    assert.deepEqual(card.buttons, ["retry"]);
    assert.equal(card.news, "Setup stopped. Captain Grid needs setup to open files.");
    assert.equal(card.running, false);
  });

  test("an output's card says what a tab's says, with no Cancel", () => {
    const shown = { progress: progress("fresh"), files: ["df"], now: started };
    const output = setupCard({ ...shown, cancellable: false });
    const { buttons, ...words } = setupCard({ ...shown, cancellable: true });
    assert.deepEqual(output, { ...words, buttons: [] });
    assert.equal(output.heading, "Setting up Captain Grid");
    assert.equal(output.file, "df opens when setup is done.");
    assert.deepEqual(buttons, ["cancel"]);
  });

  test("an output's card offers Retry and Show Log when setup fails", () => {
    const card = setupCard({
      progress: progress("fresh", {}, { state: "failed", reason: "No network." }),
      files: ["df"],
      now: started,
      cancellable: false,
    });
    assert.deepEqual(card.buttons, ["retry", "log"]);
  });

  test("says the step that changed last, and not its bytes", () => {
    const news = (steps: Partial<Record<SetupStep, StepProgress>>) =>
      setupCard({
        progress: progress("fresh", steps),
        files: ["a.csv"],
        now: started,
        cancellable: true,
      }).news;
    assert.equal(news({}), "");
    assert.equal(
      news({ installer: { state: "now", received: 1, total: 9 } }),
      "Get the installer (uv): in progress",
    );
    assert.equal(
      news({ installer: { state: "done" }, python: { state: "done" } }),
      "Get Python: done",
    );
  });
});

describe("what the setup card says in the setup tab", () => {
  const next = { state: "next" } as const;
  const done = { state: "done" } as const;
  const started = 1_000_000;
  const progress = (
    kind: SetupKind,
    steps: Partial<Record<SetupStep, StepProgress>> = {},
    ended?: SetupEnd,
  ): SetupProgress => ({
    kind,
    started,
    steps: { installer: next, python: next, engine: next, waiting: next, ...steps },
    ...(ended ? { ended: { ...ended, at: started } } : {}),
  });
  /** The setup tab's card: no file waits on it, and it has a Cancel. */
  const tab = (shown: SetupProgress, now = started) =>
    setupCard({ progress: shown, files: [], now, cancellable: true });

  test("while setup runs, it says a file can be opened now, and names no file", () => {
    const card = tab(progress("fresh", { installer: { state: "now" } }));
    assert.equal(card.heading, "Setting up Captain Grid");
    assert.equal(card.file, "");
    assert.equal(card.free, "You can open a file now. It opens when setup is done.");
    assert.deepEqual(card.buttons, ["cancel"]);
    assert.equal(card.running, true);
  });

  test("at the end it says Captain Grid is ready, offers open, compare and close, and stops", () => {
    const card = tab(
      progress("fresh", { installer: done, python: done, engine: done }, { state: "ready" }),
      started + 60_000,
    );
    assert.equal(card.heading, "Captain Grid is ready");
    assert.equal(card.promise, "You can now open a file or compare two files.");
    assert.equal(card.free, undefined);
    assert.equal(card.slow, undefined);
    assert.deepEqual(card.buttons, ["open", "compare", "close"]);
    assert.equal(card.ready, true);
    assert.equal(card.running, false);
    assert.equal(card.news, "You can now open a file or compare two files.");
  });

  test("a ready card's clock says how long setup took, under a minute and over", () => {
    const ready = (took: number) =>
      tab(
        { ...progress("fresh"), ended: { state: "ready", at: started + took } },
        started + 99_000,
      );
    assert.equal(ready(24_400).clock, "Done in 24 s");
    assert.equal(ready(83_000).clock, "Done in 1 min 23 s");
    assert.equal(ready(120_000).clock, "Done in 2 min 0 s");
  });

  test("a running, failed and stopped card has no fixed clock, and is not ready", () => {
    for (const card of [
      tab(progress("fresh")),
      tab(progress("fresh", {}, { state: "stopped" })),
      tab(progress("fresh", {}, { state: "failed", reason: "download Python" })),
    ]) {
      assert.equal(card.clock, undefined);
      assert.equal(card.ready, undefined);
    }
  });

  test("an update says it is ready the same way, with the same buttons", () => {
    const card = tab(progress("update", { engine: done }, { state: "ready" }));
    assert.equal(card.heading, "Captain Grid is ready");
    assert.equal(card.promise, "You can now open a file or compare two files.");
    assert.deepEqual(card.buttons, ["open", "compare", "close"]);
  });

  test("a failure and a stop show with Retry, and no line about opening a file", () => {
    const failed = tab(
      progress(
        "fresh",
        { python: { state: "failed" } },
        { state: "failed", reason: "No network." },
      ),
    );
    assert.equal(failed.heading, "Setup did not finish");
    assert.deepEqual(failed.buttons, ["retry", "log"]);
    assert.equal(failed.free, undefined);
    assert.equal(failed.file, "");
    const stopped = tab(progress("fresh", {}, { state: "stopped" }));
    assert.equal(stopped.heading, "Setup stopped");
    assert.deepEqual(stopped.buttons, ["retry"]);
    assert.equal(stopped.free, undefined);
  });

  test("a file's tab has no line about opening a file", () => {
    const card = setupCard({
      progress: progress("fresh"),
      files: ["sales.parquet"],
      now: started,
      cancellable: true,
    });
    assert.equal(card.free, undefined);
  });
});

/**
 * A clock that moves only when a test moves it, and runs each timer that
 * falls due on the way, in time order.
 */
function fakeClock(): { clock: Clock; advance(ms: number): void; running(): number } {
  let now = 0;
  const timers = new Set<{ at: number; run: () => void }>();
  return {
    clock: {
      now: () => now,
      setTimeout: (run, ms) => {
        const timer = { at: now + ms, run };
        timers.add(timer);
        return timer;
      },
      clearTimeout: (handle) => void timers.delete(handle as { at: number; run: () => void }),
    },
    advance: (ms) => {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
        if (due === undefined) {
          break;
        }
        now = due.at;
        timers.delete(due);
        due.run();
      }
      now = end;
    },
    running: () => timers.size,
  };
}

describe("how a tab finds out that its host is gone", () => {
  /** A check over a fake clock, with a host that answers while `answers` is true. */
  function watched(waiting: boolean, answers: boolean) {
    const time = fakeClock();
    const seen = { asked: 0, orphaned: 0, waiting, answers };
    const check = orphaning(
      () => {
        seen.asked += 1;
        if (seen.answers) {
          check.heard();
        }
      },
      () => seen.waiting,
      () => {
        seen.orphaned += 1;
      },
      time.clock,
    );
    return { ...time, seen, check };
  }

  test("asks the host every 2 s while the tab waits", () => {
    const { advance, seen, check } = watched(true, true);
    check.check();
    assert.equal(seen.asked, 1);
    advance(1_999);
    assert.equal(seen.asked, 1);
    advance(1);
    assert.equal(seen.asked, 2);
    advance(2_000);
    assert.equal(seen.asked, 3);
  });

  test("is orphaned after 3 s with no reply, once, and asks no more", () => {
    const { advance, seen, check } = watched(true, false);
    check.check();
    advance(2_999);
    assert.equal(seen.orphaned, 0);
    assert.equal(check.orphaned, false);
    advance(1);
    assert.equal(seen.orphaned, 1);
    assert.equal(check.orphaned, true);
    const asked = seen.asked;
    advance(10_000);
    check.check();
    check.probe();
    assert.equal(seen.orphaned, 1);
    assert.equal(seen.asked, asked);
  });

  test("a host that stops answering mid-wait orphans the tab 3 s after the first unanswered ask", () => {
    const { advance, seen, check } = watched(true, true);
    check.check();
    advance(2_500);
    seen.answers = false;
    // Asked at 4 s with no reply: orphaned at 7 s, and not before.
    advance(4_499);
    assert.equal(seen.orphaned, 0);
    advance(1);
    assert.equal(seen.orphaned, 1);
  });

  test("says nothing while the host answers, however long the wait", () => {
    const { advance, seen, check } = watched(true, true);
    check.check();
    advance(10 * 60_000);
    assert.equal(seen.orphaned, 0);
    assert.equal(seen.asked, 301);
  });

  test("stops asking when the wait ends", () => {
    const { advance, seen, check, running } = watched(true, true);
    check.check();
    advance(2_000);
    seen.waiting = false;
    check.check();
    assert.equal(running(), 0);
    advance(10_000);
    assert.equal(seen.asked, 2);
  });

  test("asks nothing while the tab waits on nothing", () => {
    const { advance, seen, check, running } = watched(false, false);
    check.check();
    advance(10_000);
    assert.equal(seen.asked, 0);
    assert.equal(seen.orphaned, 0);
    assert.equal(running(), 0);
  });

  test("a wait that starts again soon after the last ask does not ask at once", () => {
    const { advance, seen, check } = watched(true, true);
    check.check();
    seen.waiting = false;
    check.check();
    advance(500);
    seen.waiting = true;
    check.check();
    assert.equal(seen.asked, 1);
    advance(1_500);
    assert.equal(seen.asked, 2);
  });

  test("a press that the host answers with nothing asks once, and is orphaned if no reply comes", () => {
    const live = watched(false, true);
    live.check.probe();
    live.advance(10_000);
    assert.equal(live.seen.asked, 1);
    assert.equal(live.running(), 0);
    const gone = watched(false, false);
    gone.check.probe();
    gone.advance(2_999);
    assert.equal(gone.seen.orphaned, 0);
    gone.advance(1);
    assert.equal(gone.seen.orphaned, 1);
  });
});

describe("which links an orphaned tab's Reopen draws", () => {
  test("draws a link to VS Code, with its query", () => {
    assert.equal(isAppLink("vscode://kralgreg.captain-grid/view?reopen=1&left=%252Fa.csv"), true);
  });

  test("draws a link under a fork's or Insiders' own scheme, as the host writes it", () => {
    assert.equal(isAppLink("vscode-insiders://kralgreg.captain-grid/compare?reopen=1"), true);
    assert.equal(isAppLink("cursor://kralgreg.captain-grid/view?reopen=1"), true);
  });

  test("refuses a link that runs script, or opens a web page, a file or another app", () => {
    for (const link of [
      "command:workbench.action.terminal.new",
      "ms-msdt:/id",
      "intent://x",
      "javascript://kralgreg.captain-grid/%0aalert(1)",
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "https://example.com/?vscode://x",
      "HTTP://example.com",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:x",
      "file:///etc/passwd",
      "blob:https://example.com/x",
    ]) {
      assert.equal(isAppLink(link), false, link);
    }
  });

  test("refuses an empty link, and one with its scheme only in the middle", () => {
    assert.equal(isAppLink(""), false);
    assert.equal(isAppLink("/view?vscode://kralgreg.captain-grid/view"), false);
    assert.equal(isAppLink("x vscode://kralgreg.captain-grid/view"), false);
  });
});
