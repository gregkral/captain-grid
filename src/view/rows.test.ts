/**
 * Expanding a collapsed run in place, which is the third coordinate space.
 *
 * ADR-0012 names two — a position in what the lens shows, and an alignment
 * index in the full alignment — and says every feature that names a row has to
 * be explicit about which one it means. Expanding a run adds a third, and the
 * failure it invites is silent: the grid draws the right number of rows and the
 * wrong rows in them. So these tests read the whole space, row by row, rather
 * than sampling it.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ViewRows } from "./rows.ts";

/** Every row of the space, as `at` reads it — a position, or `a<index>` when aligned. */
function walk(rows: ViewRows): string[] {
  const drawn: string[] = [];
  for (let row = 0; row < rows.height; row += 1) {
    const place = rows.at(row);
    drawn.push(place?.kind === "aligned" ? `a${place.sortedIndex}` : String(place?.position));
  }
  return drawn;
}

describe("a view with nothing expanded", () => {
  test("draws the lens's own positions, one for one", () => {
    const rows = new ViewRows();
    rows.reset(4);
    assert.equal(rows.height, 4);
    assert.deepEqual(walk(rows), ["0", "1", "2", "3"]);
  });

  test("has nothing past the end", () => {
    const rows = new ViewRows();
    rows.reset(2);
    assert.equal(rows.at(2), undefined);
    assert.equal(rows.at(-1), undefined);
  });
});

describe("expanding a collapsed run", () => {
  test("opens the rows it stood for under it, and keeps the marker", () => {
    const rows = new ViewRows();
    rows.reset(4);
    rows.expand(1, 50, 3);
    assert.equal(rows.height, 7);
    assert.deepEqual(walk(rows), ["0", "1", "a50", "a51", "a52", "2", "3"]);
  });

  test("keeps every later position reachable, with two runs open", () => {
    const rows = new ViewRows();
    rows.reset(5);
    rows.expand(3, 90, 2);
    rows.expand(1, 50, 3);
    assert.equal(rows.height, 10);
    assert.deepEqual(walk(rows), ["0", "1", "a50", "a51", "a52", "2", "3", "a90", "a91", "4"]);
  });

  test("is a click when the same marker is opened twice", () => {
    const rows = new ViewRows();
    rows.reset(4);
    rows.expand(1, 50, 3);
    rows.expand(1, 50, 3);
    assert.equal(rows.height, 7);
  });

  test("puts the marker back when it is closed", () => {
    const rows = new ViewRows();
    rows.reset(4);
    rows.expand(1, 50, 3);
    rows.collapse(1);
    assert.deepEqual(walk(rows), ["0", "1", "2", "3"]);
  });

  test("says which rows are open, as the first and last sorted index of each run", () => {
    const rows = new ViewRows();
    rows.reset(5);
    rows.expand(3, 90, 2);
    rows.expand(1, 50, 3);
    rows.expand(4, 120, 1);
    rows.collapse(4);
    assert.deepEqual(rows.opened(), [
      [50, 52],
      [90, 91],
    ]);
  });

  test("is forgotten when the lens the marker belonged to is", () => {
    const rows = new ViewRows();
    rows.reset(4);
    rows.expand(1, 50, 3);
    rows.reset(9);
    assert.equal(rows.height, 9);
  });
});

describe("finding the row a position is drawn at", () => {
  test("agrees with what is drawn there, expansions or not", () => {
    const rows = new ViewRows();
    rows.reset(5);
    rows.expand(1, 50, 3);
    for (const position of [0, 1, 2, 3, 4]) {
      assert.deepEqual(rows.at(rows.rowFor(position)), {
        kind: "entry",
        position,
      });
    }
  });

  test("leaves the marker itself where the run opens, so it can be closed", () => {
    const rows = new ViewRows();
    rows.reset(5);
    rows.expand(1, 50, 3);
    assert.equal(rows.expanded(1), true);
    assert.deepEqual(rows.at(1), { kind: "entry", position: 1 });
    assert.deepEqual(rows.at(2), { kind: "aligned", sortedIndex: 50 });
  });
});

describe("the position a drawn row belongs to", () => {
  test("is the row's own position where nothing is expanded", () => {
    const rows = new ViewRows();
    rows.reset(5);
    assert.equal(rows.positionFor(3), 3);
  });

  test("is the marker's, for a row of the run the marker opened", () => {
    // A cursor seeking from inside an opened run seeks from the run, which is
    // the only thing about it the lens has a position for.
    const rows = new ViewRows();
    rows.reset(5);
    rows.expand(1, 50, 3);
    assert.equal(rows.positionFor(3), 1);
    assert.equal(rows.positionFor(5), 2);
  });

  test("is the top of the comparison for a row that is not drawn at all", () => {
    const rows = new ViewRows();
    rows.reset(2);
    assert.equal(rows.positionFor(9), 0);
    assert.equal(rows.positionFor(-1), 0);
  });
});
