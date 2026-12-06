/**
 * The quiet-column rule, away from the DOM.
 *
 * The questions only this file can get wrong: *which columns are quiet* once
 * the key, the pins and the one-sided columns are taken out, *when does the
 * layout not fit* as a comparison opens — a comparison of two widths, which
 * is where off-by-one lives — and *what the button offers* from there on.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Column, Summary } from "./messages.ts";
import {
  hiding,
  hidingCard,
  hidingControl,
  quietColumns,
  quietUnder,
  shownColumns,
} from "./quiet.ts";
import type { FilterNode } from "../engine/viewer.ts";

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

/** A summary whose columns differ as given, with no row only in one file. */
function counted(differences: Summary["column_differences"]): Summary {
  return {
    unchanged: 10,
    changed: 1,
    added: 0,
    removed: 0,
    rows: 11,
    added_columns: 0,
    removed_columns: 0,
    unreadable_columns: 0,
    column_differences: differences,
  };
}

describe("which columns are quiet", () => {
  const columns = layout("id", "a", "b", "c");

  test("is every column no row present on both sides differs in", () => {
    const summary = counted({ b: { changed: 3, minor: 0 } });
    assert.deepEqual(quietColumns(columns, summary, [], []), ["id", "a", "c"]);
  });

  test("leaves out a column a file could not read, which was not compared at all", () => {
    const unread = columns.map((column) =>
      column.key === "a" ? { ...column, right_unreadable: "it has no text form" } : column,
    );
    assert.deepEqual(quietColumns(unread, counted({}), [], []), ["id", "b", "c"]);
  });

  test("leaves out a column whose only differences are unimportant ones", () => {
    // An ignored difference is still a difference in that column (ADR-0004).
    const summary = counted({ a: { changed: 0, minor: 2 } });
    assert.deepEqual(quietColumns(columns, summary, [], []), ["id", "b", "c"]);
  });

  test("never names a key column", () => {
    assert.deepEqual(quietColumns(columns, counted({}), ["id"], []), ["a", "b", "c"]);
  });

  test("never names a pinned column", () => {
    assert.deepEqual(quietColumns(columns, counted({}), [], ["c", "a"]), ["id", "b"]);
  });

  test("never names a column only one file has", () => {
    const sided: Column[] = [
      ...columns,
      {
        ...columns[1],
        key: "new",
        name: "new",
        left_name: null,
        left_index: null,
        status: "added",
      },
      {
        ...columns[1],
        key: "old",
        name: "old",
        right_name: null,
        right_index: null,
        status: "removed",
      },
    ];
    assert.deepEqual(quietColumns(sided, counted({}), ["id"], []), ["a", "b", "c"]);
  });

  // An added or removed row has a value in every column, so it is a change in
  // every column, and no column is quiet (ADR-0023).
  test("names no column when a row is only in one file", () => {
    assert.deepEqual(quietColumns(columns, { ...counted({}), added: 1 }, ["id"], []), []);
    assert.deepEqual(quietColumns(columns, { ...counted({}), removed: 1 }, ["id"], []), []);
  });
});

describe("whether the quiet columns are hidden", () => {
  const quiet = ["a", "c"];

  test("hides every one of them unless they are showing", () => {
    assert.deepEqual(hiding(quiet, false), {
      hidden: ["a", "c"],
      reason: "hiding",
    });
  });

  test("hides nothing while they are showing", () => {
    assert.deepEqual(hiding(quiet, true), { hidden: [], reason: "showing" });
  });

  test("has nothing to hide or show when no column is quiet", () => {
    assert.deepEqual(hiding([], false), { hidden: [], reason: "none" });
    assert.deepEqual(hiding([], true), { hidden: [], reason: "none" });
  });
});

describe("the quiet columns a filter leaves hidden", () => {
  const quiet = ["a", "b", "c", "d"];
  const named: FilterNode = {
    kind: "or",
    of: [
      { kind: "condition", column: "b", op: ">", value: 1 },
      {
        kind: "not",
        of: { kind: "condition", column: "c", op: "=", value: null },
      },
    ],
  };

  test("are every quiet column without a filter", () => {
    assert.deepEqual(quietUnder(quiet, null, []), quiet);
  });

  test("leave out a column a term matched a cell in, among the rows let through", () => {
    assert.deepEqual(quietUnder(quiet, { kind: "term", text: "x" }, ["d", "key"]), ["a", "b", "c"]);
  });

  test("leave out a column the filter names, under a not too", () => {
    assert.deepEqual(quietUnder(quiet, named, []), ["a", "d"]);
  });

  test("count only those left on the button, and name only those on its card", () => {
    const left = quietUnder(quiet, named, ["a"]);
    const state = hiding(left, false);
    assert.deepEqual(hidingControl(state, left.length, []), {
      label: "Show 1 quiet column",
      short: "1 quiet",
      count: 1,
      press: "show",
    });
    assert.equal(hidingCard(state, left, [], (key) => key)?.names.listed, "d");
    assert.deepEqual(hidingControl(hiding(left, true), left.length, []), {
      label: "Hide 1 quiet column",
      short: "1 quiet",
      count: 1,
      press: "hide",
    });
  });

  test("bring back no column the user hid by hand, though a term matched in it", () => {
    const left = quietUnder(["a"], { kind: "term", text: "x" }, ["a"]);
    const state = hiding(left, false);
    assert.deepEqual(
      shownColumns(layout("a", "b"), [...state.hidden, "a"]).map((c) => c.key),
      ["b"],
    );
    assert.deepEqual(hidingControl(state, left.length, ["a"]), {
      label: "Show 1 hidden column",
      short: "1 hidden",
      count: 1,
      press: "show",
    });
  });

  test("call the columns hidden, not quiet, where the user hid any of them by hand", () => {
    const state = hiding(["a", "d"], false);
    assert.deepEqual(hidingControl(state, 2, ["a"]), {
      label: "Show 2 hidden columns",
      short: "2 hidden",
      count: 2,
      press: "show",
    });
    assert.deepEqual(hidingControl(state, 2, ["b"]), {
      label: "Show 3 hidden columns",
      short: "3 hidden",
      count: 3,
      press: "show",
    });
  });

  test("leave no button when the filter brought every quiet column back", () => {
    const left = quietUnder(quiet, named, ["a", "d"]);
    assert.equal(hidingControl(hiding(left, false), left.length, []), undefined);
  });
});

describe("the columns the grid draws", () => {
  test("are the layout less the hidden ones, in the file's order", () => {
    const shown = shownColumns(layout("a", "b", "c", "d"), ["c", "a"]);
    assert.deepEqual(
      shown.map((column) => column.key),
      ["b", "d"],
    );
  });

  test("are the whole layout when nothing is hidden", () => {
    assert.equal(shownColumns(layout("a", "b"), []).length, 2);
  });
});

describe("the button in the chrome", () => {
  test("shows the hidden quiet columns, and counts them in its label", () => {
    assert.deepEqual(hidingControl({ hidden: ["a", "c"], reason: "hiding" }, 2, []), {
      label: "Show 2 quiet columns",
      short: "2 quiet",
      count: 2,
      press: "show",
    });
    assert.deepEqual(hidingControl({ hidden: ["a"], reason: "hiding" }, 1, []), {
      label: "Show 1 quiet column",
      short: "1 quiet",
      count: 1,
      press: "show",
    });
  });

  test("hides them again while they are showing", () => {
    assert.deepEqual(hidingControl({ hidden: [], reason: "showing" }, 3, []), {
      label: "Hide 3 quiet columns",
      short: "3 quiet",
      count: 3,
      press: "hide",
    });
  });

  test("is not there when no column is quiet and none is hidden by hand", () => {
    assert.equal(hidingControl({ hidden: [], reason: "none" }, 0, []), undefined);
  });

  test("counts the columns the user hid by hand with the quiet ones, each once", () => {
    assert.deepEqual(hidingControl({ hidden: ["a", "c"], reason: "hiding" }, 2, ["c", "e"]), {
      label: "Show 3 hidden columns",
      short: "3 hidden",
      count: 3,
      press: "show",
    });
  });

  test("brings back a column hidden by hand when no column is quiet", () => {
    assert.deepEqual(hidingControl({ hidden: [], reason: "none" }, 0, ["b"]), {
      label: "Show 1 hidden column",
      short: "1 hidden",
      count: 1,
      press: "show",
    });
  });

  test("offers every hidden column before hiding the quiet ones again", () => {
    assert.deepEqual(hidingControl({ hidden: [], reason: "showing" }, 3, ["b"]), {
      label: "Show 1 hidden column",
      short: "1 hidden",
      count: 1,
      press: "show",
    });
    assert.deepEqual(hidingControl({ hidden: [], reason: "showing" }, 3, []), {
      label: "Hide 3 quiet columns",
      short: "3 quiet",
      count: 3,
      press: "hide",
    });
  });
});

describe("the button's hover card", () => {
  const named = (key: string) => key.toUpperCase();

  test("says what a quiet column is, that nothing is lost, and names the ones it shows", () => {
    const card = hidingCard({ hidden: ["a", "c"], reason: "hiding" }, ["a", "c"], [], named);
    assert.equal(card?.heading, "Quiet columns");
    assert.match(card!.says.join(" "), /the same values in both files, in every row/);
    assert.match(card!.says.join(" "), /nothing is lost/i);
    assert.deepEqual(card?.names, { label: "Hidden", listed: "A, C" });
  });

  test("names the quiet columns it would hide while they are showing", () => {
    const card = hidingCard({ hidden: [], reason: "showing" }, ["a", "b"], [], named);
    assert.equal(card?.heading, "Quiet columns");
    assert.deepEqual(card?.names, { label: "Hides", listed: "A, B" });
  });

  test("names a column hidden by hand among the ones it shows, each once, under the label's word", () => {
    const card = hidingCard(
      { hidden: ["a", "c"], reason: "hiding" },
      ["a", "c"],
      ["c", "e"],
      named,
    );
    assert.equal(card?.heading, "Hidden columns");
    assert.equal(card?.names.listed, "A, C, E");
    assert.match(card!.says.join(" "), /by hand/);
  });

  test("says nothing of quiet columns when only columns hidden by hand come back", () => {
    const card = hidingCard({ hidden: [], reason: "showing" }, ["a"], ["b"], named);
    assert.equal(card?.heading, "Hidden columns");
    assert.doesNotMatch(card!.says.join(" "), /quiet/i);
    assert.deepEqual(card?.names, { label: "Hidden", listed: "B" });
  });

  test("names ten and counts the rest", () => {
    const keys = Array.from({ length: 13 }, (_, index) => `c${index}`);
    const card = hidingCard({ hidden: keys, reason: "hiding" }, keys, [], (key) => key);
    assert.equal(card?.names.listed, "c0, c1, c2, c3, c4, c5, c6, c7, c8, c9 and 3 more");
  });

  test("is not there when the button is not", () => {
    assert.equal(hidingCard({ hidden: [], reason: "none" }, [], [], named), undefined);
  });
});

describe("the button in a bar out of room", () => {
  test("keeps its noun at the columns step, while the quiet columns show", () => {
    assert.equal(hidingControl({ hidden: [], reason: "showing" }, 3, [])?.short, "3 quiet");
  });

  test("keeps its noun at the columns step, while the quiet columns are hidden", () => {
    assert.equal(hidingControl({ hidden: ["a"], reason: "hiding" }, 1, [])?.short, "1 quiet");
  });

  test("says hidden at the columns step, where the user hid a column by hand", () => {
    assert.equal(hidingControl({ hidden: ["a"], reason: "hiding" }, 1, ["b"])?.short, "2 hidden");
    assert.equal(hidingControl({ hidden: [], reason: "none" }, 0, ["b"])?.short, "1 hidden");
  });
});
