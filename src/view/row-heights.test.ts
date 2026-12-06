import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { RowHeights } from "./row-heights.ts";

/** Rows of 22 pixels at least and 72 at most, as the grid draws them. */
function heights(rows: number): RowHeights {
  const held = new RowHeights();
  held.reset(rows, 22, 72);
  return held;
}

describe("variable row heights", () => {
  test("maps rows to cumulative pixels and back", () => {
    const held = heights(5);
    held.set(1, 40);
    held.set(3, 60);

    assert.equal(held.total, 166);
    assert.equal(held.top(0), 0);
    assert.equal(held.top(2), 62);
    assert.equal(held.top(5), 166);
    assert.equal(held.at(21), 0);
    assert.equal(held.at(22), 1);
    assert.equal(held.at(61), 1);
    assert.equal(held.at(62), 2);
    assert.equal(held.at(166), 4);
  });

  test("ranges visible rows with overscan", () => {
    const held = heights(20);
    held.set(4, 50);

    assert.deepEqual(held.range(80, 44, 1), { first: 2, last: 6 });
  });

  test("counts the screens around the viewport in pixels, so tall rows are fewer rows", () => {
    const held = heights(1000);
    for (let row = 400; row < 600; row += 1) {
      held.set(row, 44);
    }
    const viewport = 220;
    const top = held.top(500);

    // Three screens above and three below: half the rows they would be at the
    // base height, because each row is twice as tall.
    assert.deepEqual(held.range(top - 3 * viewport, 7 * viewport, 0), { first: 485, last: 521 });
  });

  test("caps measured rows and keeps sizes when the grid grows", () => {
    const held = heights(2);
    held.set(1, 100);
    held.resize(3);

    assert.equal(held.height(1), 72);
    assert.equal(held.height(2), 22);
    assert.equal(held.total, 116);
  });

  test("holds a row between the floor and the cap it was reset with", () => {
    const held = new RowHeights();
    held.reset(2, 20, 50);
    held.set(0, 10);
    held.set(1, 90);

    assert.equal(held.height(0), 20);
    assert.equal(held.height(1), 50);
  });
});

describe("a run opened or closed in the middle of the grid", () => {
  test("opening one moves the rows below it down, keeping their heights", () => {
    const held = heights(4);
    held.set(1, 40);
    held.set(3, 60);
    held.splice(2, 3);

    assert.equal(held.length, 7);
    assert.equal(held.height(1), 40);
    assert.deepEqual(
      [2, 3, 4].map((row) => held.height(row)),
      [22, 22, 22],
    );
    assert.equal(held.height(6), 60);
    assert.equal(held.total, 22 + 40 + 4 * 22 + 60);
    assert.equal(held.at(held.top(6)), 6);
  });

  test("closing one takes its rows out and pulls the rows below it up", () => {
    const held = heights(7);
    held.set(1, 40);
    held.set(3, 50);
    held.set(6, 60);
    held.splice(2, -3);

    assert.equal(held.length, 4);
    assert.equal(held.height(1), 40);
    assert.equal(held.height(3), 60);
    assert.equal(held.total, 22 + 40 + 22 + 60);
  });
});
