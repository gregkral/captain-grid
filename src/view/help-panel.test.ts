/**
 * The help panel's size (ADR-0102, help docks at the tab's right edge): docked
 * at a width from the tab's width and the width the user wants, or floating in
 * a tab too narrow for a dock.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { helpDock } from "./help-panel.ts";

describe("the help panel's size", () => {
  test("docks 360px wide at the start", () => {
    assert.equal(helpDock(1400), 360);
  });

  test("holds the wanted width to 280px at least", () => {
    assert.equal(helpDock(1400, 120), 280);
  });

  test("holds the wanted width to 560px at most", () => {
    assert.equal(helpDock(1400, 900), 560);
  });

  test("keeps a wanted width between the limits", () => {
    assert.equal(helpDock(1400, 420), 420);
  });

  test("takes at most two fifths of the tab", () => {
    assert.equal(helpDock(1000, 560), 400);
    assert.equal(helpDock(800, 360), 320);
  });

  test("docks in a tab 760px wide, at two fifths of it", () => {
    assert.equal(helpDock(760, 560), 304);
  });

  test("floats in a tab narrower than 760px", () => {
    assert.equal(helpDock(759), "floating");
    assert.equal(helpDock(500, 280), "floating");
  });

  test("docks at 360px when the wanted width is not a number", () => {
    assert.equal(helpDock(1400, Number.NaN), 360);
  });
});
