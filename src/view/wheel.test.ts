/**
 * Which way a wheel moves the grid, away from the DOM.
 *
 * The question only this file can get wrong: *does a diagonal flick move one
 * axis or both*, and does the answer follow the flick rather than the last one.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { sideways } from "./wheel.ts";

describe("a wheel", () => {
  test("mostly downwards moves the grid down and not sideways", () => {
    assert.equal(sideways({ deltaX: 3, deltaY: 20, shiftKey: false }), undefined);
  });

  test("mostly sideways moves the panes sideways and not down", () => {
    assert.equal(sideways({ deltaX: -20, deltaY: 4, shiftKey: false }), -20);
  });

  test("a shifted downwards wheel is sideways", () => {
    assert.equal(sideways({ deltaX: 0, deltaY: 15, shiftKey: true }), 15);
  });

  test("a sideways swipe straight after a downwards one moves sideways", () => {
    // The downwards swipe's momentum is still arriving; nothing is held from it.
    assert.equal(sideways({ deltaX: 0, deltaY: 30, shiftKey: false }), undefined);
    assert.equal(sideways({ deltaX: 25, deltaY: 2, shiftKey: false }), 25);
  });
});
