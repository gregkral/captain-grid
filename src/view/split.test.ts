/**
 * Where the pane divider puts the split, away from the DOM.
 *
 * The questions only this file can get wrong: *what fraction does a pointer at
 * this x ask for* when the divider itself takes room the panes do not, and
 * *what does a window too narrow for two columns do* — a pane that can be made
 * narrow but never shut is a clamp, and a clamp is where off-by-one lives.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { EVEN, clampSplit, rememberedSplit, splitFrom } from "./split.ts";

describe("holding the split inside what both panes need", () => {
  test("leaves a split with room on both sides alone", () => {
    assert.equal(clampSplit(0.7, 1000, 148), 0.7);
  });

  test("keeps roughly a column on the right when dragged to the end", () => {
    // 148 of 1000 is the least the right pane may have, so the left may have
    // 852 of it and no more.
    assert.equal(clampSplit(1, 1000, 148), 0.852);
  });

  test("keeps roughly a column on the left when dragged to the start", () => {
    assert.equal(clampSplit(0, 1000, 148), 0.148);
  });

  test("never shuts a pane, however far past the end it is asked", () => {
    assert.equal(clampSplit(4, 1000, 148), 0.852);
    assert.equal(clampSplit(-4, 1000, 148), 0.148);
  });

  test("splits a window too narrow for two columns evenly", () => {
    // Neither side can have its column, so neither side is given the other's.
    assert.equal(clampSplit(0.9, 200, 148), EVEN);
    assert.equal(clampSplit(0.9, 296, 148), EVEN);
  });

  test("answers evenly rather than dividing by a window of no width", () => {
    assert.equal(clampSplit(0.9, 0, 148), EVEN);
    assert.equal(clampSplit(Number.NaN, 1000, 148), EVEN);
  });
});

describe("the split a pointer is asking for", () => {
  const bounds = { left: 100, width: 1014 };
  const divider = 14;

  test("puts the middle of the divider under the pointer", () => {
    // The panes share 1000 of the 1014, and a pointer 407 in leaves 400 of it
    // on the left: the divider is centred on the pointer, not started at it.
    assert.equal(splitFrom(507, bounds, divider, 148), 0.4);
  });

  test("is measured from the panes and not from the window", () => {
    assert.equal(splitFrom(100 + 7, bounds, divider, 148), 0.148);
  });

  test("is held to a column at either end, wherever the pointer goes", () => {
    assert.equal(splitFrom(5000, bounds, divider, 148), 0.852);
    assert.equal(splitFrom(-5000, bounds, divider, 148), 0.148);
  });

  test("asks for nothing when the window has nothing to divide", () => {
    // A drag here can only move the divider nowhere, and the split the user
    // dragged to in a wider window is not theirs to overwrite with an even one.
    assert.equal(splitFrom(107, { left: 100, width: 14 }, divider, 148), undefined);
    assert.equal(splitFrom(250, { left: 100, width: 310 }, divider, 148), undefined);
  });

  test("answers again as soon as there is room for two columns", () => {
    assert.equal(splitFrom(600, { left: 100, width: 1014 }, divider, 148), 0.493);
  });
});

describe("the split that comes back with a comparison", () => {
  test("is the one the user last dragged to", () => {
    assert.equal(rememberedSplit(0.7), 0.7);
  });

  test("is even when nothing has been remembered yet", () => {
    assert.equal(rememberedSplit(undefined), EVEN);
  });

  test("is even rather than a pane shut by something malformed", () => {
    assert.equal(rememberedSplit(0), EVEN);
    assert.equal(rememberedSplit(1), EVEN);
    assert.equal(rememberedSplit(-3), EVEN);
    assert.equal(rememberedSplit("0.7"), EVEN);
    assert.equal(rememberedSplit(Number.NaN), EVEN);
  });
});
