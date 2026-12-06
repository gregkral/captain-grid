/** The tabs that wait for an event, and which of them wait for trust (ADR-0104). */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { untrustedFolder } from "./environment.ts";
import { ENVIRONMENT, EngineError } from "./errors.ts";
import { TabWaits, updateTrustWait } from "./tab-waits.ts";

/** A tab that counts each time it opens again. */
function tab(closed = false) {
  const made = { closed, opened: 0 };
  return { made, again: async () => void made.opened++ };
}

describe("TabWaits", () => {
  test("each tab that waits opens again at the event, once", () => {
    const waits = new TabWaits();
    const one = tab();
    const two = tab();
    waits.wait(one.made, one.again);
    waits.wait(two.made, two.again);
    waits.openAgain();
    waits.openAgain();
    assert.equal(one.made.opened, 1);
    assert.equal(two.made.opened, 1);
  });

  test("a tab closed before the event does not open again", () => {
    const waits = new TabWaits();
    const closed = tab(true);
    waits.wait(closed.made, closed.again);
    waits.openAgain();
    assert.equal(closed.made.opened, 0);
  });
});

describe("updateTrustWait", () => {
  const other = new EngineError(ENVIRONMENT, "No environment.");

  test("a tab that shows the notice opens again when the folder is trusted", () => {
    const waits = new TabWaits();
    const noticed = tab();
    updateTrustWait(waits, untrustedFolder(), noticed.made, noticed.again);
    waits.openAgain();
    assert.equal(noticed.made.opened, 1);
  });

  test("a tab that shows any other failure does not open again", () => {
    const waits = new TabWaits();
    const failed = tab();
    updateTrustWait(waits, other, failed.made, failed.again);
    waits.openAgain();
    assert.equal(failed.made.opened, 0);
  });

  test("a tab that showed the notice and now shows another failure does not open again", () => {
    const waits = new TabWaits();
    const moved = tab();
    updateTrustWait(waits, untrustedFolder(), moved.made, moved.again);
    updateTrustWait(waits, other, moved.made, moved.again);
    waits.openAgain();
    assert.equal(moved.made.opened, 0);
  });
});
