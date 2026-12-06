/**
 * The sort as the header holds it, away from the DOM.
 *
 * The ordering itself is the engine's (the view only ever holds a window), so
 * what is left here is the list the user builds by clicking: which direction a
 * press leaves a column in, what priority each sorted column has, and what the
 * header says about it at rest.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Column } from "./messages.ts";
import { keptSort, resorted, sortLanding, sortMark } from "./sort.ts";

function layout(...keys: string[]): Column[] {
  return keys.map((key, index) => ({
    key,
    name: key,
    left_name: key,
    right_name: key,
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

describe("a press on Sort Ascending or Sort Descending", () => {
  test("sorts an unsorted column in that direction", () => {
    assert.deepEqual(resorted([], "a", "ascending"), [{ column: "a", direction: "ascending" }]);
  });

  test("clears a column already sorted in that direction", () => {
    const sort = resorted([], "a", "descending");
    assert.deepEqual(resorted(sort, "a", "descending"), []);
  });

  test("turns a column sorted the other way round, keeping its priority", () => {
    const sort = [
      { column: "a", direction: "ascending" as const },
      { column: "b", direction: "ascending" as const },
    ];
    assert.deepEqual(resorted(sort, "a", "descending"), [
      { column: "a", direction: "descending" },
      { column: "b", direction: "ascending" },
    ]);
  });

  test("appends a further column at the next priority", () => {
    const sort = resorted(resorted([], "c", "ascending"), "a", "descending");
    assert.deepEqual(
      sort.map((sorted) => sorted.column),
      ["c", "a"],
    );
  });

  test("closes the gap when a column in the middle is cleared", () => {
    let sort = resorted([], "a", "ascending");
    sort = resorted(sort, "b", "ascending");
    sort = resorted(sort, "c", "descending");
    sort = resorted(sort, "b", "ascending");
    assert.deepEqual(sortMark(sort, "a"), {
      priority: 1,
      direction: "ascending",
      of: 2,
    });
    assert.deepEqual(sortMark(sort, "c"), {
      priority: 2,
      direction: "descending",
      of: 2,
    });
  });

  test("leaves the list it was given alone", () => {
    const sort = [{ column: "a", direction: "ascending" as const }];
    resorted(sort, "a", "ascending");
    assert.equal(sort.length, 1);
  });
});

describe("what a header says about its sort at rest", () => {
  test("nothing for an unsorted column", () => {
    assert.equal(sortMark([{ column: "a", direction: "ascending" }], "b"), undefined);
  });

  test("its direction and no number while one column is sorted", () => {
    assert.deepEqual(sortMark([{ column: "a", direction: "descending" }], "a"), {
      priority: undefined,
      direction: "descending",
      of: 1,
    });
  });

  test("its direction and its priority once several are", () => {
    const sort = [
      { column: "b", direction: "ascending" as const },
      { column: "a", direction: "descending" as const },
    ];
    assert.equal(sortMark(sort, "b")?.priority, 1);
    assert.equal(sortMark(sort, "a")?.priority, 2);
  });
});

describe("a sort across a re-read", () => {
  test("keeps the columns the new layout still has, in their priority", () => {
    const sort = [
      { column: "c", direction: "ascending" as const },
      { column: "gone", direction: "ascending" as const },
      { column: "a", direction: "descending" as const },
    ];
    assert.deepEqual(keptSort(sort, layout("a", "b", "c")), [
      { column: "c", direction: "ascending" },
      { column: "a", direction: "descending" },
    ]);
  });
});

describe("where the grid lands after a sort", () => {
  const city = [{ column: "city", direction: "ascending" as const }];
  const cityDown = [{ column: "city", direction: "descending" as const }];

  test("a new sort goes to the first row, and holds the place it left", () => {
    assert.deepEqual(sortLanding([], city, 40, undefined), {
      to: "top",
      held: 40,
    });
  });

  test("a changed sort goes to the first row, and keeps the place held before any sort", () => {
    assert.deepEqual(sortLanding(city, cityDown, 7, 40), {
      to: "top",
      held: 40,
    });
  });

  test("a cleared sort goes back to the place held before it", () => {
    assert.deepEqual(sortLanding(city, [], 7, 40), { to: 40, held: undefined });
  });

  test("a cleared sort with no place held stays on the row at the top", () => {
    assert.deepEqual(sortLanding(city, [], 7, undefined), {
      to: 7,
      held: undefined,
    });
  });
});
