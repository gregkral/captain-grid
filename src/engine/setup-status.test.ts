/** The status-bar item's words, made from the one current setup progress. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Setup } from "./setup.ts";
import { describeSetup, setupStatus } from "./setup-status.ts";
import { UV_VERSION } from "./uv.ts";

/** A setup whose clock the test sets. */
function clocked(at = 1_000) {
  return new Setup(() => at);
}

describe("describeSetup", () => {
  /** The status-bar item's tooltip after `events`. */
  function line(...events: Parameters<Setup["report"]>[0][]) {
    const setup = clocked();
    setup.report({ kind: "fresh" });
    for (const event of events) {
      setup.report(event);
    }
    return describeSetup(setup.current!);
  }

  test("says setup starts before a step starts, and names the check of a uv already in place", () => {
    assert.equal(line(), "Starting setup");
    assert.equal(line({ step: "installer", state: "now" }), "Get the installer (uv)");
  });

  test("says the same between two steps, for the moment no step runs", () => {
    assert.equal(line({ step: "installer", state: "done" }), "Starting setup");
  });

  test("names the uv download, its host, its try and how much has arrived", () => {
    assert.equal(
      line({ step: "installer", state: "now", from: "github.test", attempt: 1 }),
      `Downloading uv ${UV_VERSION} from github.test`,
    );
    assert.equal(
      line({ step: "installer", state: "now", from: "pypi.test", attempt: 2 }),
      `Downloading uv ${UV_VERSION} from pypi.test, try 2 of 3`,
    );
    assert.equal(
      line({
        step: "installer",
        state: "now",
        from: "pypi.test",
        attempt: 1,
        received: 6_100_000,
        total: 17_238_363,
      }),
      `Downloading uv ${UV_VERSION} from pypi.test (6.1 of 17.2 MB)`,
    );
  });

  test("names the other steps in the setup card's words", () => {
    assert.equal(
      line({ step: "installer", state: "done" }, { step: "python", state: "now" }),
      "Get Python",
    );
    assert.equal(
      line({ step: "python", state: "done" }, { step: "engine", state: "now" }),
      "Install the data engine (polars)",
    );
    assert.equal(
      line({ step: "engine", state: "now", checking: true }),
      "Install the data engine (polars)",
    );
  });

  test("says it waits for another window", () => {
    assert.equal(
      line({ step: "waiting", state: "now" }),
      "Wait for another VS Code window to do setup",
    );
  });
});

describe("setupStatus", () => {
  /** The status-bar item for a setup of `kind` after `events`. */
  function status(kind: "fresh" | "update", ...events: Parameters<Setup["report"]>[0][]) {
    const setup = clocked();
    setup.report({ kind });
    for (const event of events) {
      setup.report(event);
    }
    return setupStatus(setup.current!);
  }

  test("says setting up for a fresh install, with the step in its tooltip", () => {
    assert.deepEqual(
      status("fresh", { step: "installer", state: "done" }, { step: "python", state: "now" }),
      {
        text: "Captain Grid: setting up",
        tooltip: "Get Python",
      },
    );
  });

  test("says updating for an update", () => {
    assert.equal(status("update")?.text, "Captain Grid: updating");
  });

  test("goes away when setup ends, however it ends", () => {
    assert.equal(status("fresh", { end: { state: "ready" } }), undefined);
    assert.equal(status("update", { end: { state: "failed", reason: "No network." } }), undefined);
    assert.equal(status("fresh", { end: { state: "stopped" } }), undefined);
  });
});
