/**
 * The column filter as the headers hold it, away from the DOM.
 *
 * Which rows a filter keeps is the engine's (the view only ever holds a
 * window), so what is left here is the list the user builds by pressing the
 * counts: what a press leaves in force, whether a count is pressed, and what
 * survives a re-read.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Summary } from "./messages.ts";
import { filtered, keptFilter, refiltered } from "./filter.ts";

function summary(column_differences: Summary["column_differences"]): Summary {
  return {
    unchanged: 0,
    changed: 0,
    added: 0,
    removed: 0,
    rows: 0,
    added_columns: 0,
    removed_columns: 0,
    unreadable_columns: 0,
    column_differences,
  };
}

describe("a press on a column's count", () => {
  test("puts that count's filter in force", () => {
    assert.deepEqual(refiltered([], { column: "a", kind: "changed" }), [
      { column: "a", kind: "changed" },
    ]);
  });

  test("a second count is added beside the first", () => {
    assert.deepEqual(
      refiltered([{ column: "a", kind: "changed" }], {
        column: "b",
        kind: "changed",
      }),
      [
        { column: "a", kind: "changed" },
        { column: "b", kind: "changed" },
      ],
    );
  });

  test("the other tier of the same column is its own filter", () => {
    assert.deepEqual(
      refiltered([{ column: "a", kind: "changed" }], {
        column: "a",
        kind: "minor",
      }),
      [
        { column: "a", kind: "changed" },
        { column: "a", kind: "minor" },
      ],
    );
  });

  test("a count already pressed is released, and the others stay", () => {
    const filter = [
      { column: "a", kind: "changed" as const },
      { column: "b", kind: "changed" as const },
    ];
    assert.deepEqual(refiltered(filter, { column: "a", kind: "changed" }), [
      { column: "b", kind: "changed" },
    ]);
  });
});

describe("whether a count is pressed", () => {
  test("names both the column and the tier", () => {
    const filter = [{ column: "a", kind: "changed" as const }];
    assert.equal(filtered(filter, { column: "a", kind: "changed" }), true);
    assert.equal(filtered(filter, { column: "a", kind: "minor" }), false);
    assert.equal(filtered(filter, { column: "b", kind: "changed" }), false);
  });
});

describe("a re-read", () => {
  test("keeps the counts the new comparison still has", () => {
    const filter = [
      { column: "a", kind: "changed" as const },
      { column: "a", kind: "minor" as const },
      { column: "b", kind: "changed" as const },
    ];
    const counted = summary({
      a: { changed: 2, minor: 0 },
      c: { changed: 1, minor: 0 },
    });
    const columns = ["a", "b", "c"].map((key) => ({ key, ignored: false }));
    assert.deepEqual(keptFilter(filter, counted, columns), [{ column: "a", kind: "changed" }]);
  });

  test("lets go of a count on a column since ignored, whose header no longer offers it", () => {
    const filter = [{ column: "a", kind: "minor" as const }];
    const counted = summary({ a: { changed: 0, minor: 4 } });
    assert.deepEqual(keptFilter(filter, counted, [{ key: "a", ignored: true }]), []);
    assert.deepEqual(keptFilter(filter, counted, [{ key: "a", ignored: false }]), filter);
  });
});
