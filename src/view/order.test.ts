/**
 * The grid's column order, away from the DOM.
 *
 * The questions only this file can get wrong: *where does a pinned column go*
 * when several are pinned and the user asked for them out of the file's order,
 * *what closes up behind it*, and *when is a pin refused* — the floor that
 * keeps a column of scrolling grid is a clamp, and a clamp is where off-by-one
 * lives.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Column } from "./messages.ts";
import { columnOrder, drawnColumns, leastPane, roomToPin, withPin, withoutPin } from "./order.ts";

/** A layout of `names`, in the file's own order, with nothing one-sided. */
function layout(...names: string[]): Column[] {
  return names.map((name, index) => ({
    key: name,
    name,
    left_name: name,
    right_name: name,
    left_index: index,
    right_index: index,
    status: "unchanged" as const,
    ignored: false,
    left_longest: [],
    right_longest: [],
    left_type: null,
    right_type: null,
    left_unreadable: null,
    right_unreadable: null,
  }));
}

/** The keys of a run, which is all these tests ever ask of a column. */
function keys(columns: Column[]): string[] {
  return columns.map((column) => column.key);
}

describe("the order the grid draws its columns in", () => {
  const columns = layout("a", "b", "c", "d");

  test("is the file's own order while nothing is pinned", () => {
    const order = columnOrder(columns, []);
    assert.deepEqual(keys(order.pinned), []);
    assert.deepEqual(keys(order.scrolling), ["a", "b", "c", "d"]);
  });

  test("brings a pinned column to the front and closes up behind it", () => {
    const order = columnOrder(columns, ["c"]);
    assert.deepEqual(keys(order.pinned), ["c"]);
    assert.deepEqual(keys(order.scrolling), ["a", "b", "d"]);
  });

  test("stacks pins in the order they were asked for, not the file's", () => {
    const order = columnOrder(columns, ["d", "b"]);
    assert.deepEqual(keys(order.pinned), ["d", "b"]);
    assert.deepEqual(keys(order.scrolling), ["a", "c"]);
  });

  test("leaves the rest in the file's order however many are pinned", () => {
    const order = columnOrder(columns, ["c", "a"]);
    assert.deepEqual(keys(order.scrolling), ["b", "d"]);
  });

  test("ignores a pin on a column this layout does not have", () => {
    // What a re-read that dropped a column leaves behind: the pin names
    // nothing, and a run with a hole in it would paint cells against the
    // wrong headers.
    const order = columnOrder(columns, ["z", "b"]);
    assert.deepEqual(keys(order.pinned), ["b"]);
    assert.deepEqual(keys(order.scrolling), ["a", "c", "d"]);
  });

  test("draws the pinned run first and the scrolling one behind it", () => {
    assert.deepEqual(keys(drawnColumns(columnOrder(columns, ["d", "b"]))), ["d", "b", "a", "c"]);
  });
});

describe("pinning and unpinning a column", () => {
  test("adds a pin at the end, so the newest sits behind the others", () => {
    assert.deepEqual(withPin(["d"], "b"), ["d", "b"]);
  });

  test("leaves a column already pinned where the user put it", () => {
    assert.deepEqual(withPin(["d", "b"], "d"), ["d", "b"]);
  });

  test("returns a column to the file's order by dropping its pin", () => {
    assert.deepEqual(withoutPin(["d", "b", "a"], "b"), ["d", "a"]);
  });

  test("says nothing about a column that was not pinned", () => {
    assert.deepEqual(withoutPin(["d"], "b"), ["d"]);
  });
});

describe("the room a pin needs", () => {
  test("pins the first column in a pane with two columns' room", () => {
    assert.equal(roomToPin(0, 148, 296, 148), true);
  });

  test("refuses a pin that would leave less than a column to scroll", () => {
    assert.equal(roomToPin(0, 148, 295, 148), false);
    assert.equal(roomToPin(148, 148, 443, 148), false);
  });

  test("counts the pins already held against the room", () => {
    assert.equal(roomToPin(148, 148, 444, 148), true);
    assert.equal(roomToPin(296, 148, 444, 148), false);
  });

  test("measures the pinned run and the column asked for at their own widths", () => {
    // A narrowed column pins where a default one would not, and a widened
    // pinned run leaves less room than its count of columns would say.
    assert.equal(roomToPin(0, 60, 208, 148), true);
    assert.equal(roomToPin(0, 148, 208, 148), false);
    assert.equal(roomToPin(400, 60, 444, 148), false);
  });

  test("refuses everything in a pane that has not been laid out", () => {
    assert.equal(roomToPin(0, 148, 0, 148), false);
  });
});

describe("the least a pane may be narrowed to", () => {
  test("is one column while nothing is pinned, as the divider always had it", () => {
    assert.equal(leastPane(0, 148), 148);
  });

  test("rises with the pinned run, which is drawn whatever the pane's width", () => {
    assert.equal(leastPane(296, 148), 444);
    assert.equal(leastPane(360, 148), 508);
  });

  test("never takes back the column the pin was granted on", () => {
    // The invariant the two functions exist to keep between them: a pane just
    // wide enough to accept a pin cannot then be narrowed below what that pin
    // left scrolling — whatever width the pinned columns were dragged to.
    for (const [run, asked] of [
      [0, 148],
      [148, 60],
      [208, 300],
      [508, 40],
    ]) {
      const least = run + asked + 148;
      assert.equal(roomToPin(run, asked, least, 148), true);
      assert.ok(leastPane(run + asked, 148) <= least);
    }
  });
});
