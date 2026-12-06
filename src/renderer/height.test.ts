/** How tall an [[output viewer]] opens, from the rows its output says the frame has. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { frameHeight } from "./height.ts";

test("grows with the rows, up to a dozen of them", () => {
  assert.ok(frameHeight(9) > frameHeight(8));
  assert.equal(frameHeight(12), frameHeight(500_000));
});

test("never opens too short for a menu, even with no rows at all", () => {
  assert.equal(frameHeight(0), frameHeight(1));
  assert.ok(frameHeight(0) >= 220);
});

test("takes a count that is not a whole number of rows as the rows it could be", () => {
  assert.equal(frameHeight(-3), frameHeight(0));
  assert.equal(frameHeight(Number.NaN), frameHeight(0));
});
