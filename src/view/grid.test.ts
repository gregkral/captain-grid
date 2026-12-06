/**
 * The grid as a configuration: how many panes, and which of the comparison's
 * decorations are on it.
 *
 * The comparison is the grid with everything; the viewer is the grid with one
 * pane and none of it. So these tests hold both ends — each decoration can be
 * taken away on its own, and what the grid still does with one pane and none
 * of them (pin, hide, sort, fit and drag a width, scroll through cached
 * windows) is read through the same pure modules the comparison uses.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Column, Profile, Summary } from "./messages.ts";
import type { Entry } from "./entries.ts";
import { paintRow } from "./entries.ts";
import {
  COMPARISON,
  DECORATIONS,
  VIEWER,
  NO_MARKS,
  NOTHING_IN_FORCE,
  NOTHING_HELD,
  cellsOn,
  changeMarks,
  countsIn,
  foundLine,
  type FoundLine,
  dividers,
  grid,
  gridFrom,
  has,
  headerName,
  longestIn,
  paneRoom,
  quietIn,
  rightAligned,
  shares,
  spellingIn,
  typeOn,
  typesIn,
  typesLabel,
} from "./grid.ts";
import { COLUMN, dragged, fitCeiling, fitted, sized, widthOf, withWidth } from "./geometry.ts";
import { columnOrder, drawnColumns, roomToPin, withPin } from "./order.ts";
import { hiding, hidingControl, shownColumns } from "./quiet.ts";
import { resorted, sortMark } from "./sort.ts";
import { Windows } from "./store.ts";
import { ViewRows } from "./rows.ts";
import { RowHeights } from "./row-heights.ts";
import { EVEN } from "./split.ts";

/** A pair's layout: every column on both sides, named alike. */
function pair(...keys: string[]): Column[] {
  return keys.map((key, index) => ({
    key,
    name: key,
    left_name: key,
    right_name: key.toUpperCase(),
    left_index: index,
    right_index: index,
    status: "unchanged" as const,
    ignored: false,
    left_longest: [`${key}-left`],
    right_longest: [`${key}-right-and-longer`],
    left_type: "text" as const,
    right_type: "text" as const,
    left_unreadable: null,
    right_unreadable: null,
  }));
}

/** A profile in force with these roles, chosen by the user unless it says. */
function profile(roles: Partial<Profile>): Profile {
  return {
    key: [],
    ignored: [],
    rules: { whitespace: true, blank_kinds: true, date_format: true, case_only: false },
    epsilon: 0,
    spine: "left",
    origin: "chosen",
    left: { sheet: null, delimiter: null, encoding: null, header_row: 0 },
    right: { sheet: null, delimiter: null, encoding: null, header_row: 0 },
    ...roles,
  };
}

/** One source's layout, as a viewer is handed it: a left side and nothing opposite. */
function single(...keys: string[]): Column[] {
  return keys.map((key, index) => ({
    key,
    name: key,
    left_name: key,
    right_name: null,
    left_index: index,
    right_index: null,
    status: "unchanged" as const,
    ignored: false,
    left_longest: [`${key}-value`],
    right_longest: [],
    left_type: "text" as const,
    right_type: null,
    left_unreadable: null,
    right_unreadable: null,
  }));
}

/** A summary in which no column differs, so every column of a pair is quiet. */
const QUIET: Summary = {
  unchanged: 3,
  changed: 0,
  added: 0,
  removed: 0,
  rows: 3,
  added_columns: 0,
  removed_columns: 0,
  unreadable_columns: 0,
  column_differences: {},
};

describe("the grid a tab is handed", () => {
  test("is the comparison when the page names nothing", () => {
    assert.equal(gridFrom(undefined), COMPARISON);
    assert.equal(gridFrom("comparison"), COMPARISON);
  });

  test("is the viewer when the page names it", () => {
    assert.equal(gridFrom("viewer"), VIEWER);
  });

  test("is the comparison for a name it does not know, which is what every tab was", () => {
    assert.equal(gridFrom("spreadsheet"), COMPARISON);
  });

  test("the comparison has two panes and every decoration", () => {
    assert.deepEqual(COMPARISON.panes, ["left", "right"]);
    for (const decoration of DECORATIONS) {
      assert.equal(has(COMPARISON, decoration), true, decoration);
    }
  });

  test("the viewer has one pane and no decoration", () => {
    assert.deepEqual(VIEWER.panes, ["left"]);
    for (const decoration of DECORATIONS) {
      assert.equal(has(VIEWER, decoration), false, decoration);
    }
  });

  test("the comparison and the viewer both number each row", () => {
    assert.equal(COMPARISON.numbered, true);
    assert.equal(VIEWER.numbered, true);
  });

  test("only the viewer makes the viewer's offers", () => {
    assert.equal(COMPARISON.viewer, false);
    assert.equal(VIEWER.viewer, true);
  });

  test("numbering rows does not make a grid a viewer", () => {
    const numbered = grid(["left", "right"], DECORATIONS, { numbered: true });
    assert.equal(numbered.numbered, true);
    assert.equal(numbered.viewer, false);
  });

  test("names the five decorations the comparison draws", () => {
    assert.deepEqual([...DECORATIONS].sort(), ["counts", "cursor", "map", "profile", "quiet"]);
  });

  for (const decoration of DECORATIONS) {
    test(`can be two panes without the ${decoration}, and with everything else`, () => {
      const configured = grid(
        ["left", "right"],
        DECORATIONS.filter((each) => each !== decoration),
      );
      assert.equal(has(configured, decoration), false);
      for (const other of DECORATIONS.filter((each) => each !== decoration)) {
        assert.equal(has(configured, other), true, other);
      }
    });
  }
});

describe("the room the panes share", () => {
  test("two panes split it by the divider, which takes its own width out first", () => {
    assert.equal(dividers(COMPARISON), 1);
    assert.equal(paneRoom(COMPARISON, 814, 14), 800);
    assert.deepEqual(shares(COMPARISON, 0.25), [0.25, 0.75]);
  });

  test("one pane has no divider, and takes the whole of it whatever the split", () => {
    assert.equal(dividers(VIEWER), 0);
    assert.equal(paneRoom(VIEWER, 814, 14), 814);
    assert.deepEqual(shares(VIEWER, 0.25), [1]);
  });
});

describe("what each pane draws", () => {
  test("a header names its column as its own side does", () => {
    const [column] = pair("a");
    assert.equal(headerName(column, "left"), "a");
    assert.equal(headerName(column, "right"), "A");
  });

  test("a side without the column falls back to the layout's name", () => {
    const [column] = single("a");
    assert.equal(headerName(column, "right"), "a");
  });

  test("a header says its own side's column type, however the other side's differs", () => {
    const [column] = pair("a");
    const typed: Column = {
      ...column,
      left_type: "integer",
      right_type: "text",
    };
    assert.equal(typeOn(typed, "left"), "integer");
    assert.equal(typeOn(typed, "right"), "text");
  });

  test("a side without the column says no type", () => {
    const [column] = single("a");
    assert.equal(typeOn({ ...column, left_type: "date" }, "right"), null);
  });

  test("an integer or a float column right-aligns in its pane", () => {
    const [column] = pair("a");
    assert.equal(
      rightAligned({ ...column, left_type: "integer", right_type: "float" }, "left"),
      true,
    );
    assert.equal(
      rightAligned({ ...column, left_type: "integer", right_type: "float" }, "right"),
      true,
    );
  });

  test("a text column of decimal commas does not, whatever its values look like", () => {
    const [column] = pair("a");
    const commas: Column = {
      ...column,
      left_longest: ["44,5"],
      right_longest: ["5,38"],
    };
    assert.equal(rightAligned(commas, "left"), false);
    assert.equal(rightAligned(commas, "right"), false);
  });

  test("a column integer on the left and text on the right right-aligns on the left only", () => {
    const [column] = pair("a");
    const typed: Column = {
      ...column,
      left_type: "integer",
      right_type: "text",
    };
    assert.equal(rightAligned(typed, "left"), true);
    assert.equal(rightAligned(typed, "right"), false);
  });

  test("a side without the column aligns nothing", () => {
    const [column] = single("a");
    assert.equal(rightAligned({ ...column, left_type: "float" }, "right"), false);
  });

  test("a row's cells are its own side's", () => {
    const [column] = pair("a");
    const painted = paintRow(entry(0, { "l:a": "one", "r:a": "uno" }), [column]);
    assert.deepEqual(
      cellsOn(painted, "left").map((cell) => cell.text),
      ["one"],
    );
    assert.deepEqual(
      cellsOn(painted, "right").map((cell) => cell.text),
      ["uno"],
    );
  });

  test("two panes measure both sides' longest values, and one pane its own", () => {
    const [paired] = pair("a");
    assert.deepEqual(longestIn(COMPARISON, paired), ["a-left", "a-right-and-longer"]);
    assert.deepEqual(longestIn(VIEWER, paired), ["a-left"]);
  });

  test("the column counts are drawn only when the grid has them", () => {
    const summary: Summary = {
      ...QUIET,
      column_differences: { a: { changed: 2, minor: 0 } },
    };
    const [a] = pair("a");
    assert.deepEqual(
      countsIn(COMPARISON, summary, a).map((mark) => mark.count),
      [2],
    );
    assert.deepEqual(countsIn(VIEWER, summary, a), []);
    assert.deepEqual(countsIn(COMPARISON, undefined, a), []);
  });

  test("a name spelled differently on the two sides is said only where both are drawn", () => {
    const [column] = pair("a");
    assert.notEqual(spellingIn(COMPARISON, column), null);
    assert.equal(spellingIn(VIEWER, column), null);
  });

  test("a column whose type differs between the files is said only where both are drawn", () => {
    const [column] = pair("a");
    const differing = { ...column, left_type: "text" as const, right_type: "float" as const };
    assert.deepEqual(typesIn(COMPARISON, differing), { left: "text", right: "float" });
    assert.equal(typesIn(VIEWER, differing), null);
  });

  test("a difference of type says both types, each by its side", () => {
    assert.equal(
      typesLabel({ left: "text", right: "float" }),
      "The files have different types for this column: text on the left, float on the right",
    );
  });

  test("a column of one type on both sides, or on one side only, says no difference of type", () => {
    const [column] = pair("a");
    assert.equal(typesIn(COMPARISON, column), null);
    assert.equal(typesIn(COMPARISON, { ...column, right_type: null }), null);
  });

  test("a column a file could not read says no difference of type: it is not compared", () => {
    const [column] = pair("a");
    const unread = { ...column, right_type: "other" as const, right_unreadable: "bad cell" };
    assert.equal(typesIn(COMPARISON, unread), null);
  });

  test("a viewer's column has no change marks, whatever the summary says", () => {
    const [a] = single("a");
    const unread = { ...a, left_unreadable: "bad cell" };
    const summary: Summary = { ...QUIET, column_differences: { a: { changed: 2, minor: 1 } } };
    assert.deepEqual(changeMarks(VIEWER, summary, a), NO_MARKS);
    assert.deepEqual(changeMarks(VIEWER, summary, unread), NO_MARKS);
  });

  test("a column has no change marks before the summary arrives", () => {
    const [a] = pair("a");
    assert.deepEqual(changeMarks(COMPARISON, undefined, a), NO_MARKS);
  });

  test("a column with no difference, or a key column, has no change marks", () => {
    const [id, a] = pair("id", "a");
    assert.deepEqual(changeMarks(COMPARISON, QUIET, a), NO_MARKS);
    // A key column is what pairs the rows, so the engine counts nothing in it.
    const summary: Summary = { ...QUIET, column_differences: { a: { changed: 4, minor: 0 } } };
    assert.deepEqual(changeMarks(COMPARISON, summary, id), NO_MARKS);
  });

  test("a changed column has its changed count, its unimportant count, or both", () => {
    const [a, b, c] = pair("a", "b", "c");
    const summary: Summary = {
      ...QUIET,
      column_differences: {
        a: { changed: 6161, minor: 0 },
        b: { changed: 3, minor: 2 },
        c: { changed: 0, minor: 7 },
      },
    };
    assert.deepEqual(changeMarks(COMPARISON, summary, a).counts, [
      { count: 6161, kind: "changed" },
    ]);
    assert.deepEqual(changeMarks(COMPARISON, summary, b).counts, [
      { count: 3, kind: "changed" },
      { count: 2, kind: "minor" },
    ]);
    assert.deepEqual(changeMarks(COMPARISON, summary, c), {
      ...NO_MARKS,
      counts: [{ count: 7, kind: "minor" }],
    });
  });

  test("a column only one file has says which, beside its counts", () => {
    const [a, b] = pair("a", "b");
    const added = { ...a, status: "added" as const, left_name: null, left_type: null };
    const removed = { ...b, status: "removed" as const, right_name: null, right_type: null };
    const summary: Summary = { ...QUIET, column_differences: { a: { changed: 3, minor: 0 } } };
    assert.deepEqual(changeMarks(COMPARISON, summary, added), {
      ...NO_MARKS,
      counts: [{ count: 3, kind: "changed" }],
      sided: "added",
    });
    assert.deepEqual(changeMarks(COMPARISON, summary, removed), { ...NO_MARKS, sided: "removed" });
  });

  test("a column a file could not read says it was not compared, and why", () => {
    const [a] = pair("a");
    const unread = { ...a, right_unreadable: "bytes in a nested column" };
    assert.deepEqual(changeMarks(COMPARISON, QUIET, unread), {
      ...NO_MARKS,
      notCompared: "Not compared: in the right file, bytes in a nested column",
    });
  });

  test("a Go to column line has the header's change marks and the column's type", () => {
    const [a, b] = pair("a", "b");
    const added = {
      ...a,
      status: "added" as const,
      left_name: null,
      left_type: null,
      right_type: "integer" as const,
    };
    const summary: Summary = { ...QUIET, column_differences: { a: { changed: 3, minor: 0 } } };
    assert.deepEqual(foundLine(COMPARISON, summary, added, NOTHING_HELD), {
      type: "integer",
      marks: { ...NO_MARKS, counts: [{ count: 3, kind: "changed" }], sided: "added" },
      inForce: NOTHING_IN_FORCE,
    });
    assert.deepEqual(foundLine(COMPARISON, summary, b, NOTHING_HELD), {
      type: "text",
      marks: NO_MARKS,
      inForce: NOTHING_IN_FORCE,
    });
  });

  test("a Go to column line has one type where the sides agree, and both where they differ", () => {
    const [a] = pair("a");
    const type = (column: Column): FoundLine["type"] =>
      foundLine(COMPARISON, QUIET, column, NOTHING_HELD).type;
    assert.equal(type(a), "text");
    assert.deepEqual(type({ ...a, left_type: "integer" }), { left: "integer", right: "text" });
    assert.equal(type({ ...a, left_name: null, left_type: null, status: "added" }), "text");
    assert.equal(
      type({ ...a, right_name: null, right_type: null, left_type: "date", status: "removed" }),
      "date",
    );
  });

  test("a Go to column line for a column a file could not read has its header's one type", () => {
    const [a] = pair("a");
    const unread = { ...a, right_type: "other" as const, right_unreadable: "bad cell" };
    assert.equal(foundLine(COMPARISON, QUIET, unread, NOTHING_HELD).type, "text");
  });

  test("a Go to column line in a viewer has the type and no marks", () => {
    const [a] = single("a");
    const summary: Summary = { ...QUIET, column_differences: { a: { changed: 2, minor: 1 } } };
    assert.deepEqual(foundLine(VIEWER, summary, { ...a, left_type: "date" }, NOTHING_HELD), {
      type: "date",
      marks: NO_MARKS,
      inForce: NOTHING_IN_FORCE,
    });
  });

  test("a Go to column line has the pin of a pinned column, in a viewer and a comparison", () => {
    const [a, b] = pair("a", "b");
    const held = { ...NOTHING_HELD, pins: ["a"] };
    for (const drawn of [VIEWER, COMPARISON]) {
      assert.deepEqual(foundLine(drawn, QUIET, a, held).inForce, {
        ...NOTHING_IN_FORCE,
        pinned: true,
      });
      assert.deepEqual(foundLine(drawn, QUIET, b, held).inForce, NOTHING_IN_FORCE);
    }
  });

  test("a Go to column line has the sort arrow, with no number while one column is sorted", () => {
    const [a, b] = pair("a", "b");
    const held = { ...NOTHING_HELD, sort: [{ column: "a", direction: "descending" as const }] };
    for (const drawn of [VIEWER, COMPARISON]) {
      assert.deepEqual(foundLine(drawn, QUIET, a, held).inForce.sort, {
        direction: "descending",
        priority: undefined,
        of: 1,
      });
      assert.equal(foundLine(drawn, QUIET, b, held).inForce.sort, undefined);
    }
  });

  test("a Go to column line has the sort arrow and its priority once two columns are sorted", () => {
    const [a, b] = pair("a", "b");
    const sort = [
      { column: "b", direction: "ascending" as const },
      { column: "a", direction: "descending" as const },
    ];
    const held = { ...NOTHING_HELD, sort };
    for (const drawn of [VIEWER, COMPARISON]) {
      assert.deepEqual(foundLine(drawn, QUIET, a, held).inForce.sort, {
        direction: "descending",
        priority: 2,
        of: 2,
      });
      assert.deepEqual(foundLine(drawn, QUIET, b, held).inForce.sort, {
        direction: "ascending",
        priority: 1,
        of: 2,
      });
    }
  });

  test("a Go to column line has the pin and the sort of a column both pinned and sorted", () => {
    const [a] = pair("a");
    const held = { pins: ["a"], sort: [{ column: "a", direction: "ascending" as const }] };
    for (const drawn of [VIEWER, COMPARISON]) {
      assert.deepEqual(foundLine(drawn, QUIET, a, held).inForce, {
        ...NOTHING_IN_FORCE,
        pinned: true,
        sort: { direction: "ascending", priority: undefined, of: 1 },
      });
    }
  });

  test("a Go to column line has the key of every key column in force", () => {
    const [a, b, c] = pair("a", "b", "c");
    const held = { ...NOTHING_HELD, applied: profile({ key: ["a", "b"] }) };
    for (const column of [a, b]) {
      assert.deepEqual(foundLine(COMPARISON, QUIET, column, held).inForce, {
        ...NOTHING_IN_FORCE,
        role: "key",
      });
    }
    assert.deepEqual(foundLine(COMPARISON, QUIET, c, held).inForce, NOTHING_IN_FORCE);
  });

  test("a Go to column line has a key the engine proposed as proposed", () => {
    const [a] = pair("a");
    const applied = profile({ key: ["a"], origin: "proposed" });
    assert.deepEqual(foundLine(COMPARISON, QUIET, a, { ...NOTHING_HELD, applied }).inForce, {
      ...NOTHING_IN_FORCE,
      role: "key",
      proposed: true,
    });
  });

  test("a Go to column line has the ignored role of an ignored column", () => {
    const [a] = pair("a");
    const held = { ...NOTHING_HELD, applied: profile({ ignored: ["a"] }) };
    assert.deepEqual(foundLine(COMPARISON, QUIET, a, held).inForce, {
      ...NOTHING_IN_FORCE,
      role: "ignored",
    });
  });

  test("a Go to column line has the role in force, not one only staged", () => {
    // A role only staged is in the draft, which the line is never given.
    const [a, b] = pair("a", "b");
    const held = { ...NOTHING_HELD, applied: profile({ key: ["a"] }) };
    assert.equal(foundLine(COMPARISON, QUIET, a, held).inForce.role, "key");
    assert.equal(foundLine(COMPARISON, QUIET, b, held).inForce.role, null);
  });

  test("a Go to column line has the key, the pin and the sort of one column, all at once", () => {
    const [a] = pair("a");
    const held = {
      pins: ["a"],
      sort: [{ column: "a", direction: "descending" as const }],
      applied: profile({ key: ["a"] }),
    };
    assert.deepEqual(foundLine(COMPARISON, QUIET, a, held).inForce, {
      role: "key",
      proposed: false,
      pinned: true,
      sort: { direction: "descending", priority: undefined, of: 1 },
    });
  });

  test("a Go to column line in a viewer has no role, as a viewer has none", () => {
    const [a, b] = pair("a", "b");
    const applied = profile({ key: ["a"], ignored: ["b"], origin: "proposed" });
    const held = { ...NOTHING_HELD, pins: ["a"], applied };
    assert.deepEqual(foundLine(VIEWER, QUIET, a, held).inForce, {
      ...NOTHING_IN_FORCE,
      pinned: true,
    });
    assert.deepEqual(foundLine(VIEWER, QUIET, b, held).inForce, NOTHING_IN_FORCE);
  });

  test("the quiet columns are worked out only when the grid has them", () => {
    const columns = pair("a", "b");
    assert.deepEqual(quietIn(COMPARISON, columns, QUIET, [], []), ["a", "b"]);
    assert.deepEqual(quietIn(grid(["left", "right"], ["counts"]), columns, QUIET, [], []), []);
    assert.deepEqual(quietIn(VIEWER, columns, QUIET, [], []), []);
    assert.deepEqual(quietIn(COMPARISON, columns, undefined, [], []), []);
  });
});

describe("a one-pane grid with no decorations", () => {
  const columns = single("id", "name", "city");
  /** The pane as wide as a window of 814 pixels leaves it. */
  const pane = paneRoom(VIEWER, 814, 14) * shares(VIEWER, EVEN)[0];

  test("pins a column to the front of its one pane, against that pane's whole width", () => {
    const order = columnOrder(columns, withPin([], "city"));
    assert.deepEqual(
      drawnColumns(order).map((column) => column.key),
      ["city", "id", "name"],
    );
    // 814 fits a pinned run of four default columns and one to scroll; the
    // comparison's narrower pane, at half of what the divider leaves, fits one.
    assert.equal(roomToPin(3 * COLUMN, COLUMN, pane, COLUMN), true);
    const half = paneRoom(COMPARISON, 814, 14) * shares(COMPARISON, EVEN)[0];
    assert.equal(roomToPin(3 * COLUMN, COLUMN, half, COLUMN), false);
  });

  test("hides a column by hand, and offers only that column back", () => {
    const quiet = quietIn(VIEWER, columns, undefined, [], []);
    const state = hiding(quiet, true);
    assert.deepEqual(
      shownColumns(columns, [...state.hidden, "name"]).map((column) => column.key),
      ["id", "city"],
    );
    assert.deepEqual(hidingControl(state, quiet.length, ["name"]), {
      label: "Show 1 hidden column",
      short: "1 hidden",
      count: 1,
      press: "show",
    });
    assert.equal(hidingControl(state, quiet.length, []), undefined);
  });

  test("marks a sorted column with its arrow", () => {
    const sort = resorted(resorted([], "city", "ascending"), "id", "descending");
    assert.deepEqual(sortMark(sort, "city"), {
      direction: "ascending",
      priority: 1,
      of: 2,
    });
    assert.deepEqual(sortMark(sort, "id"), {
      direction: "descending",
      priority: 2,
      of: 2,
    });
    assert.equal(sortMark(sort, "name"), undefined);
  });

  test("fits a column to its own side's values, up to its one pane less a column", () => {
    const [column] = single("id");
    const values = longestIn(VIEWER, column).map((value) => value.length * 7);
    assert.equal(fitted(40, values, 12, fitCeiling(pane, false, 0)), 8 * 7 + 12);
    assert.equal(fitted(40, [5000], 12, fitCeiling(pane, false, 0)), pane - COLUMN);
  });

  test("resizes a column by dragging its edge, and the drag outranks the fit", () => {
    const fits = { id: 60 };
    const widths = withWidth({}, "id", dragged(60, 100, 180, fitCeiling(pane, false, 0)));
    assert.equal(widthOf(sized(fits, widths), "id"), 140);
  });

  test("scrolls through cached windows, asking only for the rows in view", async () => {
    const asked: Array<[number, number]> = [];
    let painted = 0;
    const shown = new Windows(
      async (start, count) => {
        asked.push([start, count]);
        const entries = Array.from({ length: count }, (_, at) =>
          entry(start + at, { "l:id": String(start + at) }),
        );
        return JSON.stringify({ start, total: 10_000, lens: {}, entries });
      },
      () => {
        painted += 1;
      },
      100,
      4,
    );
    const rows = new ViewRows();
    await shown.need(0, 1);
    rows.reset(shown.total ?? 0);
    const heights = new RowHeights();
    heights.reset(rows.height, 22, 72);
    const range = heights.range(5_000 * 22, 400, 12);
    await shown.need(range.first, range.last);
    assert.deepEqual(asked, [
      [0, 100],
      [4_900, 100],
      [5_000, 100],
    ]);
    assert.ok(painted > 0);
    const at = shown.entry(5_000);
    assert.ok(at);
    assert.deepEqual(
      cellsOn(paintRow(at, single("id")), VIEWER.panes[0]).map((cell) => cell.text),
      ["5000"],
    );
  });
});

/** One entry of a window, unchanged, with the cells given. */
function entry(position: number, cells: Record<string, string>): Entry {
  return {
    position,
    alignment_index: position,
    sorted_index: position,
    collapsed_rows: null,
    left_index: position,
    right_index: null,
    status: null,
    changed_columns: [],
    minor_columns: [],
    ...cells,
  };
}
