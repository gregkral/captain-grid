/**
 * Each file's own row count, read off the counted comparison.
 *
 * The one thing this can get wrong is which side an [[orphan row]] belongs to,
 * and it is invisible on screen: a removed row counted into the right file
 * gives the two files the same row count whatever they actually are. So the sides are
 * pinned here with counts that cannot be confused for one another.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Column } from "./messages.ts";
import {
  columnMarks,
  fileColumns,
  fileRows,
  markLabel,
  notCompared,
  notComparedLabel,
  sameness,
  sidedLabel,
  unreadableLabel,
} from "./summary.ts";

const counted = {
  unchanged: 100,
  changed: 10,
  added: 3,
  removed: 7,
  rows: 120,
  added_columns: 0,
  removed_columns: 0,
  unreadable_columns: 0,
  column_differences: {},
};

describe("how many rows each compared file has", () => {
  test("gives the left file the rows only it has", () => {
    assert.equal(fileRows(counted).left, 117);
  });

  test("gives the right file the rows only it has", () => {
    assert.equal(fileRows(counted).right, 113);
  });

  test("counts a changed row once on each side", () => {
    const both = fileRows({ ...counted, unchanged: 0, added: 0, removed: 0 });
    assert.deepEqual(both, { left: 10, right: 10 });
  });

  test("is two empty files when nothing was read", () => {
    const empty = {
      ...counted,
      unchanged: 0,
      changed: 0,
      added: 0,
      removed: 0,
      rows: 0,
    };
    assert.deepEqual(fileRows(empty), { left: 0, right: 0 });
  });
});

describe("how many columns each compared file has", () => {
  const column = (left: number | null, right: number | null) => ({
    left_index: left,
    right_index: right,
  });

  test("counts a column both files have on each side, and one only a file has on its side", () => {
    const layout = [column(0, 0), column(1, 1), column(2, null), column(null, 2), column(null, 3)];
    assert.deepEqual(fileColumns(layout), { left: 3, right: 4 });
  });

  test("is no columns on either side of an empty layout", () => {
    assert.deepEqual(fileColumns([]), { left: 0, right: 0 });
  });
});

describe("what a column header says about itself", () => {
  const withColumns = {
    unchanged: 100,
    changed: 10,
    added: 3,
    removed: 7,
    rows: 120,
    added_columns: 0,
    removed_columns: 0,
    unreadable_columns: 0,
    column_differences: {
      amount: { changed: 12, minor: 0 },
      updated: { changed: 0, minor: 4 },
      both: { changed: 2, minor: 1 },
    },
  };

  test("says how many rows differ in the column", () => {
    assert.deepEqual(columnMarks(withColumns, { key: "amount", ignored: false }), [
      { count: 12, kind: "changed" },
    ]);
  });

  test("says nothing at all about a column with nothing to report", () => {
    assert.deepEqual(columnMarks(withColumns, { key: "order_id", ignored: false }), []);
  });

  test("counts an unimportant difference as the unimportant one it is", () => {
    assert.deepEqual(columnMarks(withColumns, { key: "updated", ignored: false }), [
      { count: 4, kind: "minor" },
    ]);
  });

  test("keeps the two tiers apart on a column that has both", () => {
    assert.deepEqual(columnMarks(withColumns, { key: "both", ignored: false }), [
      { count: 2, kind: "changed" },
      { count: 1, kind: "minor" },
    ]);
  });

  test("says nothing about an ignored column, whose role already says it", () => {
    assert.deepEqual(columnMarks(withColumns, { key: "updated", ignored: true }), []);
    assert.deepEqual(columnMarks(withColumns, { key: "both", ignored: true }), []);
  });

  test("says nothing where a count is present but zero", () => {
    const quiet = {
      ...withColumns,
      column_differences: { amount: { changed: 0, minor: 0 } },
    };
    assert.deepEqual(columnMarks(quiet, { key: "amount", ignored: false }), []);
  });
});

describe("what a column's mark says in words", () => {
  test("says how many rows differ", () => {
    assert.equal(markLabel({ count: 12, kind: "changed" }), "12 rows differ in this column");
  });

  test("says one row in the singular", () => {
    assert.equal(markLabel({ count: 1, kind: "changed" }), "1 row differs in this column");
  });

  test("says an unimportant difference is one", () => {
    assert.equal(
      markLabel({ count: 4, kind: "minor" }),
      "4 rows differ unimportantly in this column",
    );
  });
});

describe("a column a file could not read", () => {
  const BYTES = "it holds bytes inside a list or a struct, which have no text form";
  const column = (left: string | null, right: string | null) =>
    ({
      name: "blobs",
      left_name: "blobs",
      right_name: "blobs",
      left_unreadable: left,
      right_unreadable: right,
    }) as Column;

  test("says which file could not read it, and why", () => {
    assert.equal(notCompared(column(BYTES, null)), `Not compared: in the left file, ${BYTES}`);
    assert.equal(notCompared(column(null, BYTES)), `Not compared: in the right file, ${BYTES}`);
    assert.equal(notCompared(column(BYTES, BYTES)), `Not compared: in both files, ${BYTES}`);
  });

  test("says nothing of a column both files read", () => {
    assert.equal(notCompared(column(null, null)), null);
  });

  test("a column only one file has says which file in words", () => {
    assert.equal(sidedLabel("added"), "Only the right file has this column");
    assert.equal(sidedLabel("removed"), "Only the left file has this column");
  });

  test("is counted in the bar, each named with why", () => {
    const columns = [column(BYTES, null), { ...column(null, null), name: "id" }];
    assert.deepEqual(notComparedLabel({ ...counted, unreadable_columns: 1 }, columns), {
      count: 1,
      label: "column not compared",
      title: `blobs. Not compared: in the left file, ${BYTES}.`,
    });
  });

  test("leaves a column only one file has to the bar's own count of those", () => {
    const only = { ...column(BYTES, null), right_name: null };
    assert.equal(notComparedLabel({ ...counted, unreadable_columns: 1 }, [only])?.title, "");
  });

  test("puts nothing in the bar where every column was compared", () => {
    assert.equal(notComparedLabel(counted, [column(null, null)]), null);
  });

  test("says in a viewer why its cells are unreadable", () => {
    assert.equal(unreadableLabel(BYTES), `Unreadable: ${BYTES}.`);
  });
});

describe("what a comparison with no differences says", () => {
  const same = {
    ...counted,
    unchanged: 7,
    changed: 0,
    added: 0,
    removed: 0,
    rows: 7,
  };
  const named = (name: string, more: Partial<Column> = {}) =>
    ({
      key: name,
      name,
      left_name: name,
      right_name: name,
      status: "unchanged",
      ignored: false,
      left_unreadable: null,
      right_unreadable: null,
      ...more,
    }) as Column;
  const six = ["id", "label", "value", "zip", "when", "note"].map((name) => named(name));
  const rules = {
    whitespace: true,
    blank_kinds: true,
    date_format: true,
    case_only: false,
  };

  test("says so, with the rows and columns compared", () => {
    assert.deepEqual(sameness(same, six, rules), {
      headline: "These files have no differences",
      compared: "7 rows × 6 columns compared.",
      why: [],
    });
  });

  test("counts one row and one column as one", () => {
    const one = { ...same, unchanged: 1, rows: 1 };
    assert.equal(sameness(one, [named("id")], rules)?.compared, "1 row × 1 column compared.");
  });

  test("says nothing where anything differs", () => {
    assert.equal(sameness({ ...same, changed: 1 }, six, rules), undefined);
    assert.equal(sameness({ ...same, added: 1 }, six, rules), undefined);
    assert.equal(sameness({ ...same, removed: 1 }, six, rules), undefined);
    const region = named("region", { left_name: null, status: "added" });
    const fax = named("fax", { right_name: null, status: "removed" });
    assert.equal(sameness({ ...same, added_columns: 1 }, [...six, region], rules), undefined);
    assert.equal(sameness({ ...same, removed_columns: 1 }, [...six, fax], rules), undefined);
  });

  // An ignored column's differences are unimportant (ADR-0004), and a column
  // only one file has is no exception (ADR-0031).
  test("names a column only one file has that is set to ignored, and which file has it", () => {
    const columns = [
      ...six,
      named("region", { left_name: null, status: "added", ignored: true }),
      named("fax", { right_name: null, status: "removed", ignored: true }),
    ];
    const counts = { ...same, added_columns: 1, removed_columns: 1 };
    assert.deepEqual(sameness(counts, columns, rules)?.why, [
      "Differing only in columns set to ignored: region (only in the right file), fax (only in the left file).",
    ]);
  });

  test("names the unimportant differences, and the rules in force that made them so", () => {
    const minor = {
      ...same,
      column_differences: {
        label: { changed: 0, minor: 3 },
        note: { changed: 0, minor: 1 },
      },
    };
    assert.deepEqual(sameness(minor, six, rules)?.why, [
      "Differing only in ways the rules make unimportant: label in 3 rows, note in 1 row.",
      "Rules in force: surrounding spaces, empty against missing, date format.",
    ]);
  });

  test("names a column set to ignored that differs, and no rules for it", () => {
    const columns = six.map((column) =>
      column.name === "note" ? { ...column, ignored: true } : column,
    );
    const ignored = {
      ...same,
      column_differences: { note: { changed: 0, minor: 2 } },
    };
    assert.deepEqual(sameness(ignored, columns, rules)?.why, [
      "Differing only in columns set to ignored: note in 2 rows.",
    ]);
  });

  test("names a column that could not be read, since it was not compared", () => {
    const columns = [...six, named("blobs", { left_unreadable: "bytes" })];
    assert.deepEqual(sameness({ ...same, unreadable_columns: 1 }, columns, rules)?.why, [
      "Not compared, because a file could not read it: blobs.",
    ]);
  });
});
