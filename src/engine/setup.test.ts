/**
 * The one current setup progress, as the extension host keeps it, and the
 * step it is on now.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Setup, SetupButtons, currentStep } from "./setup.ts";
import type { SetupProgress } from "./setup.ts";
import { Stop } from "./supervise.ts";

/** A setup whose clock the test sets. */
function clocked(at = 1_000) {
  return new Setup(() => at);
}

describe("Setup", () => {
  test("begins with every step next, its kind and the time it started", () => {
    const setup = clocked(1_234);
    setup.report({ kind: "fresh" });
    assert.deepEqual(setup.current, {
      kind: "fresh",
      started: 1_234,
      steps: {
        installer: { state: "next" },
        python: { state: "next" },
        engine: { state: "next" },
        waiting: { state: "next" },
      },
    });
  });

  test("keeps the last state of each step, and how setup ended", () => {
    const setup = clocked();
    setup.report({ kind: "update" });
    setup.report({ step: "installer", state: "now", received: 10, total: 20 });
    setup.report({ step: "installer", state: "done" });
    setup.report({ step: "python", state: "failed" });
    setup.report({ end: { state: "failed", reason: "no network" } });
    const current = setup.current!;
    assert.equal(current.kind, "update");
    assert.deepEqual(current.steps.installer, { state: "done" });
    assert.deepEqual(current.steps.python, { state: "failed" });
    assert.deepEqual(current.steps.engine, { state: "next" });
    assert.deepEqual(current.ended, { state: "failed", reason: "no network", at: 1_000 });
  });

  test("records when setup ended, with how it ended", () => {
    let at = 1_000;
    const setup = new Setup(() => at);
    setup.report({ kind: "fresh" });
    at = 25_000;
    setup.report({ end: { state: "ready" } });
    assert.deepEqual(setup.current!.ended, { state: "ready", at: 25_000 });
  });

  test("a new setup starts again from nothing", () => {
    const setup = clocked();
    setup.report({ kind: "fresh" });
    setup.report({ step: "installer", state: "done" });
    setup.report({ end: { state: "stopped" } });
    setup.report({ kind: "fresh" });
    assert.deepEqual(setup.current!.steps.installer, { state: "next" });
    assert.equal(setup.current!.ended, undefined);
  });

  test("ignores a step that no setup began", () => {
    const setup = clocked();
    setup.report({ step: "installer", state: "now" });
    assert.equal(setup.current, undefined);
  });

  test("a late subscriber gets the current progress at once, then each change", () => {
    const setup = clocked();
    setup.report({ kind: "fresh" });
    setup.report({ step: "installer", state: "now" });
    const heard: SetupProgress[] = [];
    const stop = setup.subscribe((progress) => heard.push(progress));
    assert.equal(heard.length, 1);
    assert.deepEqual(heard[0].steps.installer, { state: "now" });
    setup.report({ step: "installer", state: "done" });
    assert.equal(heard.length, 2);
    stop();
    setup.report({ step: "python", state: "now" });
    assert.equal(heard.length, 2);
  });

  test("a subscriber before any setup hears nothing until one begins", () => {
    const setup = clocked();
    const heard: SetupProgress[] = [];
    setup.subscribe((progress) => heard.push(progress));
    assert.deepEqual(heard, []);
    setup.report({ kind: "fresh" });
    assert.equal(heard.length, 1);
  });
});

describe("currentStep", () => {
  /** The step a fresh setup is on after `events`. */
  function on(...events: Parameters<Setup["report"]>[0][]) {
    const setup = clocked();
    setup.report({ kind: "fresh" });
    for (const event of events) {
      setup.report(event);
    }
    return currentStep(setup.current!);
  }

  test("is none before a step starts, and between two steps", () => {
    assert.equal(on(), undefined);
    assert.equal(on({ step: "installer", state: "done" }), undefined);
  });

  test("is the step in progress", () => {
    assert.equal(
      on({ step: "installer", state: "done" }, { step: "python", state: "now" }),
      "python",
    );
  });

  test("is the wait for another window while it waits", () => {
    assert.equal(on({ step: "waiting", state: "now" }), "waiting");
  });
});

describe("SetupButtons", () => {
  /** A tab that waits on setup, which counts each time it is opened again. */
  function waiting(closed = false) {
    const tab = {
      opened: 0,
      closed,
      setup: () => {},
      onSetupPressed: () => {},
      cancellation: new Stop(),
    };
    return { tab, again: async () => void tab.opened++ };
  }

  /** The buttons, with what they did. */
  function buttons() {
    const did: string[] = [];
    const pressed = new SetupButtons({
      showLog: () => did.push("log"),
      start: () => did.push("start"),
    });
    return { pressed, did };
  }

  test("Cancel stops the setup that runs now, and only it", () => {
    const { pressed, did } = buttons();
    const stops: string[] = [];
    pressed.running({ stop: () => stops.push("first") });
    pressed.running({ stop: () => stops.push("second") });
    pressed.press("cancel");
    assert.deepEqual(stops, ["second"]);
    assert.deepEqual(did, []);
  });

  test("Cancel before any setup runs does nothing", () => {
    const { pressed, did } = buttons();
    pressed.press("cancel");
    assert.deepEqual(did, []);
  });

  test("Show Log shows the log", () => {
    const { pressed, did } = buttons();
    pressed.press("log");
    assert.deepEqual(did, ["log"]);
  });

  test("Retry starts one setup and opens each waiting tab again, once", () => {
    const { pressed, did } = buttons();
    const one = waiting();
    const two = waiting();
    pressed.wait(one.tab, one.again);
    pressed.wait(two.tab, two.again);
    pressed.press("retry");
    pressed.press("retry");
    assert.deepEqual(did, ["start", "start"]);
    assert.equal(one.tab.opened, 1);
    assert.equal(two.tab.opened, 1);
  });

  test("Retry does not open a tab the user closed", () => {
    const { pressed } = buttons();
    const shut = waiting(true);
    pressed.wait(shut.tab, shut.again);
    pressed.press("retry");
    assert.equal(shut.tab.opened, 0);
  });

  test("takes only the shared buttons: the setup tab's own do not typecheck here", () => {
    // The typecheck holds this test: each value below must be a type error.
    type Pressed = Parameters<SetupButtons["press"]>[0];
    // @ts-expect-error Open a File… is the setup tab's own (`SetupTab`).
    const open: Pressed = "open";
    // @ts-expect-error Compare Two Files… is the setup tab's own.
    const compare: Pressed = "compare";
    // @ts-expect-error Close is the setup tab's own.
    const close: Pressed = "close";
    assert.deepEqual([open, compare, close], ["open", "compare", "close"]);
  });
});
