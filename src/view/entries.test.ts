/**
 * What the grid draws, held to the two rules that are easy to lose.
 *
 * The first: an unchanged cell carries no mark of its own even in a changed
 * row, so a wide file with one bad column reads as one column of marks
 * (ADR-0003). And
 * ADR-0012's: a collapsed run says how many rows it stands for, because hidden
 * rows are counted and never merely absent.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  columnMark,
  dividerPointers,
  differingColumns,
  statusSign,
  paintRow,
  pointerCard,
  readWindow,
  revealColumn,
  rowMarked,
  voidOutline,
  headerOutline,
  BORDER,
} from "./entries.ts";
import type { Entry } from "./entries.ts";
import type { Column } from "./messages.ts";
import { geometry } from "./geometry.ts";

/** Three columns, the third of which only the right file has. */
const COLUMNS: Column[] = [
  column("order_id", "unchanged"),
  column("amount", "unchanged"),
  column("note", "added"),
];

function column(key: string, status: Column["status"]): Column {
  return {
    key,
    name: key,
    left_name: status === "added" ? null : key,
    right_name: status === "removed" ? null : key,
    left_index: status === "added" ? null : 0,
    right_index: status === "removed" ? null : 0,
    status,
    ignored: false,
    left_longest: [],
    right_longest: [],
    left_type: null,
    right_type: null,
    left_unreadable: null,
    right_unreadable: null,
  };
}

/** One entry, spelled the way a window spells it. */
function entry(over: Partial<Entry> = {}): Entry {
  return {
    position: 0,
    alignment_index: 0,
    sorted_index: 0,
    collapsed_rows: null,
    left_index: 0,
    right_index: 0,
    status: "unchanged",
    changed_columns: [],
    minor_columns: [],
    "l:order_id": "1",
    "r:order_id": "1",
    "l:amount": "10",
    "r:amount": "10",
    "l:note": "",
    "r:note": "new",
    ...over,
  };
}

const marks = (painted: { mark: string }[]) => painted.map((cell) => cell.mark);

describe("which side of a row a filter lights", () => {
  test("only the side the filter let through is lit, so its partner is drawn unlit", () => {
    const row = paintRow(entry({ left_matched: false, right_matched: true }), COLUMNS);
    assert.deepEqual(row.lit, { left: false, right: true });
  });

  test("a row from a window that does not say, as a viewer's, is lit on both sides", () => {
    assert.deepEqual(paintRow(entry(), COLUMNS).lit, { left: true, right: true });
  });
});

describe("painting a changed row", () => {
  test("marks the cells that changed and leaves the others plain", () => {
    const row = paintRow(entry({ status: "changed", changed_columns: ["amount"] }), COLUMNS);
    assert.deepEqual(marks(row.left), ["", "diffcell", "void"]);
    assert.equal(row.left[1].text, "10");
  });

  test("marks a difference the profile calls unimportant as the smaller claim", () => {
    const row = paintRow(entry({ status: "unchanged", minor_columns: ["order_id"] }), COLUMNS);
    assert.deepEqual(marks(row.left), ["minorcell", "", "void"]);
  });

  test("leaves an ignored column's difference unmarked", () => {
    const firstIgnored = [{ ...COLUMNS[0]!, ignored: true }, COLUMNS[1]!, COLUMNS[2]!];
    const row = paintRow(entry({ status: "unchanged", minor_columns: ["order_id"] }), firstIgnored);
    assert.deepEqual(marks(row.left), ["", "", "void"]);
    assert.deepEqual(marks(row.right), ["", "", "addedcol"]);
  });
});

describe("a changed text cell", () => {
  const text: Column[] = [
    { ...COLUMNS[0]!, left_type: "text", right_type: "text" },
    { ...COLUMNS[1]!, left_type: "integer", right_type: "integer" },
    COLUMNS[2]!,
  ];
  const changed = (over: Partial<Entry>) =>
    paintRow(
      entry({
        status: "changed",
        changed_columns: ["order_id", "amount"],
        ...over,
      }),
      text,
    );

  test("carries the characters that changed on each side", () => {
    const row = changed({
      "l:order_id": "Acme Metals1",
      "r:order_id": "Acme Metals",
    });
    assert.deepEqual(row.left[0]!.stretches, [
      { text: "Acme Metals", changed: false },
      { text: "1", changed: true },
    ]);
    assert.deepEqual(row.right[0]!.stretches, [
      { text: "Acme Metals", changed: false },
      { text: "", changed: true },
    ]);
  });

  test("carries none where the values share too little, so the cell is marked whole", () => {
    const row = changed({ "l:order_id": "Smith", "r:order_id": "Jones" });
    assert.equal(row.left[0]!.mark, "diffcell");
    assert.equal(row.left[0]!.stretches, undefined);
  });

  test("leaves a number to say how much it changed, not which digits", () => {
    const row = changed({ "l:amount": "1234.5", "r:amount": "1234.6" });
    assert.equal(row.left[1]!.stretches, undefined);
    assert.equal(row.right[1]!.stretches, undefined);
  });

  test("leaves an unimportant difference its own mark", () => {
    const row = paintRow(
      entry({
        minor_columns: ["order_id"],
        "l:order_id": "acme",
        "r:order_id": "Acme",
      }),
      text,
    );
    assert.equal(row.left[0]!.mark, "minorcell");
    assert.equal(row.left[0]!.stretches, undefined);
  });

  test("leaves a side it could not read marked whole", () => {
    const unread = [{ ...text[0]!, left_unreadable: "bytes" }, text[1]!, text[2]!];
    const row = paintRow(
      entry({
        status: "changed",
        changed_columns: ["order_id"],
        "r:order_id": "unreadablex",
      }),
      unread,
    );
    assert.equal(row.left[0]!.stretches, undefined);
    assert.equal(row.right[0]!.stretches, undefined);
  });
});

describe("painting an orphan row", () => {
  test("leaves the side that has no row with nothing to draw", () => {
    const row = paintRow(entry({ status: "added", changed_columns: [] }), COLUMNS);
    assert.deepEqual(marks(row.left), ["void", "void", "void"]);
    assert.deepEqual(
      row.left.map((cell) => cell.text),
      ["", "", ""],
    );
    assert.deepEqual(marks(row.right), ["", "", "addedcol"]);
  });

  test("does the same on the other side for a removed row", () => {
    const row = paintRow(entry({ status: "removed" }), COLUMNS);
    assert.deepEqual(marks(row.right), ["void", "void", "void"]);
  });
});

describe("a column only one file has", () => {
  test("is marked added on every row of it, unchanged rows included", () => {
    const row = paintRow(entry(), COLUMNS);
    assert.equal(row.right[2].mark, "addedcol");
  });

  test("is marked removed where only the left file has it", () => {
    const row = paintRow(entry({ "l:note": "old" }), [COLUMNS[0]!, column("note", "removed")]);
    assert.equal(row.left[1].mark, "removedcol");
  });

  test("leaves the side without it with nothing to draw", () => {
    const left = paintRow(entry(), COLUMNS).left[2];
    const right = paintRow(entry(), [column("note", "removed")]).right[0];
    assert.deepEqual(left, { text: "", mark: "void", missing: false });
    assert.deepEqual(right, { text: "", mark: "void", missing: false });
  });

  test("marks its header as it marks its cells", () => {
    assert.equal(columnMark(column("note", "added"), "left"), "void");
    assert.equal(columnMark(column("note", "added"), "right"), "addedcol");
    assert.equal(columnMark(column("note", "removed"), "left"), "removedcol");
    assert.equal(columnMark(column("note", "removed"), "right"), "void");
    assert.equal(columnMark(column("note", "unchanged"), "left"), "");
  });

  test("is drawn void on the side of an orphan row that lacks it", () => {
    const added = paintRow(entry({ status: "added" }), [column("note", "removed")]);
    const removed = paintRow(entry({ status: "removed" }), [column("note", "added")]);
    assert.deepEqual(marks(added.right), ["void"]);
    assert.deepEqual(marks(removed.left), ["void"]);
  });
});

/**
 * The outline round the hatching: a side of a void cell is lined where the
 * cell next to it on that side is not void, so a block of hatching is outlined
 * once round its outside.
 */
describe("the outline round the hatching", () => {
  const BOTH = [column("order_id", "unchanged"), column("amount", "unchanged")];
  const kept = paintRow(entry(), BOTH);
  const added = paintRow(entry({ status: "added" }), BOTH);

  test("lines an orphan row's void side at its top and bottom between rows that are not void", () => {
    const sides = voidOutline(added, kept, kept);
    assert.deepEqual(sides.left, [
      ["top", "bottom"],
      ["top", "bottom"],
    ]);
    assert.deepEqual(sides.right, [[], []]);
  });

  test("lines a run of three void rows at the top of the first and the bottom of the last only", () => {
    assert.deepEqual(voidOutline(added, kept, added).left, [["top"], ["top"]]);
    assert.deepEqual(voidOutline(added, added, added).left, [[], []]);
    assert.deepEqual(voidOutline(added, added, kept).left, [["bottom"], ["bottom"]]);
  });

  test("draws no line above the grid's first row or below its last", () => {
    assert.deepEqual(voidOutline(added, BORDER, kept).left, [["bottom"], ["bottom"]]);
    assert.deepEqual(voidOutline(added, kept, BORDER).left, [["top"], ["top"]]);
  });

  test("lines a void column down both its sides between columns that are not void", () => {
    const columns = [column("a", "unchanged"), column("note", "added"), column("b", "unchanged")];
    const row = paintRow(entry(), columns);
    const sides = voidOutline(row, row, row);
    assert.deepEqual(sides.left, [[], ["left", "right"], []]);
    assert.deepEqual(sides.right, [[], [], []]);
  });

  test("lines two void columns side by side as one block, left of the first and right of the second", () => {
    const columns = [
      column("a", "unchanged"),
      column("note", "added"),
      column("more", "added"),
      column("b", "unchanged"),
    ];
    const row = paintRow(entry(), columns);
    assert.deepEqual(voidOutline(row, row, row).left, [[], ["left"], ["right"], []]);
  });

  test("lines the right of the pinned run's last void column, whatever scrolls beside it", () => {
    // Paint order is the pinned run, then the scrolling run: `note` is pinned
    // and `more` scrolls. Scrolled sideways, any column can stand beside the
    // seam, so the seam is lined as the grid's edge is not.
    const columns = [column("note", "added"), column("more", "added"), column("b", "unchanged")];
    const row = paintRow(entry(), columns);
    assert.deepEqual(voidOutline(row, row, row).left, [[], ["right"], []]);
    assert.deepEqual(voidOutline(row, row, row, 1).left, [["right"], ["right"], []]);
    assert.deepEqual(headerOutline(columns, "left", 1), [["right"], ["right"], []]);
  });

  test("draws no line where a void row crosses a void column", () => {
    const columns = [column("a", "unchanged"), column("note", "added"), column("b", "unchanged")];
    const kept = paintRow(entry(), columns);
    const orphan = paintRow(entry({ status: "added" }), columns);
    // The orphan row's void side meets the void column in its middle cell.
    assert.deepEqual(voidOutline(orphan, kept, kept).left, [
      ["top", "bottom"],
      [],
      ["top", "bottom"],
    ]);
    // And the void column, above and below the orphan row, has no line towards it.
    assert.deepEqual(voidOutline(kept, BORDER, orphan).left, [[], ["left", "right"], []]);
  });

  test("lines a void row under a collapsed run's bar at its top", () => {
    const bar = paintRow(entry({ collapsed_rows: 40, status: null }), BOTH);
    assert.deepEqual(voidOutline(added, bar, added).left, [["top"], ["top"]]);
  });

  test("lines a void row whose neighbour's window has not arrived on that side", () => {
    assert.deepEqual(voidOutline(added, undefined, added).left, [["top"], ["top"]]);
    assert.deepEqual(voidOutline(added, added, undefined).left, [["bottom"], ["bottom"]]);
  });

  test("gives no sides to a row with no void cell", () => {
    assert.deepEqual(voidOutline(kept, added, added), { left: [[], []], right: [[], []] });
  });

  test("lines a void column's header down both its sides, and never along its top or bottom", () => {
    const columns = [
      column("a", "unchanged"),
      column("note", "added"),
      column("more", "added"),
      column("b", "unchanged"),
    ];
    assert.deepEqual(headerOutline(columns, "left"), [[], ["left"], ["right"], []]);
    assert.deepEqual(headerOutline(columns, "right"), [[], [], [], []]);
  });
});

describe("a column a file could not read", () => {
  const BYTES = "it holds bytes inside a list or a struct, which have no text form";
  const unread: Column[] = [COLUMNS[0]!, { ...COLUMNS[1]!, left_unreadable: BYTES }, COLUMNS[2]!];

  test("is drawn unreadable on that side, and not blank", () => {
    const row = paintRow(entry({ "l:amount": "" }), unread);
    assert.deepEqual(row.left[1], {
      text: "unreadable",
      mark: "unreadable",
      missing: false,
    });
    assert.deepEqual(row.right[1], { text: "10", mark: "", missing: false });
  });

  test("keeps a missing value missing, as a viewer sends one", () => {
    const row = paintRow(entry({ "l:amount": null }), unread);
    assert.deepEqual(row.left[1], { text: "null", mark: "", missing: true });
  });

  test("is still shaded as a column only one file has, where it is one", () => {
    const note: Column = { ...COLUMNS[2]!, right_unreadable: BYTES };
    const row = paintRow(entry(), [COLUMNS[0]!, COLUMNS[1]!, note]);
    assert.deepEqual(row.right[2], {
      text: "unreadable",
      mark: "addedcol",
      missing: false,
    });
  });

  test("leaves the side of an orphan row that has no row with nothing to draw", () => {
    const row = paintRow(entry({ status: "added" }), unread);
    assert.equal(row.left[1]!.mark, "void");
  });
});

describe("a collapsed run", () => {
  test("paints no cells and carries the row it starts at", () => {
    const row = paintRow(
      entry({
        collapsed_rows: 1200,
        alignment_index: 40,
        sorted_index: 40,
        status: null,
      }),
      COLUMNS,
    );
    assert.equal(row.collapsed, 1200);
    assert.equal(row.alignmentIndex, 40);
    assert.deepEqual([row.left, row.right], [[], []]);
  });

  test("under a sort, carries where its rows start in the sorted order", () => {
    // A marker's rows are consecutive in the sorted order and not in the
    // alignment, so expanding one asks for them by sorted index.
    const row = paintRow(
      entry({
        collapsed_rows: 4,
        alignment_index: 6,
        sorted_index: 3,
        status: null,
      }),
      COLUMNS,
    );
    assert.equal(row.alignmentIndex, 6);
    assert.equal(row.sortedIndex, 3);
  });

  test("carries its rows counted by status, which its label is said from", () => {
    const row = paintRow(
      entry({
        collapsed_rows: 12,
        collapsed_statuses: { unchanged: 9, removed: 3, changed: null, added: null },
        status: null,
      }),
      COLUMNS,
    );
    assert.deepEqual(row.holds, { unchanged: 9, removed: 3, changed: null, added: null });
  });
});

describe("reading a window", () => {
  test("takes the engine's own JSON, which no other tier has parsed", () => {
    const window = readWindow(
      '{"start":10,"total":4200,"lens":{"statuses":["changed","added","removed"],"context":3},' +
        '"entries":[{"position":10,"alignment_index":99,"collapsed_rows":null,' +
        '"status":"changed","changed_columns":["amount"],"minor_columns":[]}]}',
    );
    assert.equal(window.total, 4200);
    assert.equal(window.entries[0].alignment_index, 99);
  });
});

describe("the columns a step of the cursor names", () => {
  test("are the columns whose values differ, in paint order", () => {
    const row = paintRow(
      entry({ status: "changed", changed_columns: ["amount", "order_id"] }),
      COLUMNS,
    );
    assert.deepEqual(differingColumns(row), [0, 1]);
  });

  test("leave out an unimportant difference, which does not make the row changed", () => {
    const row = paintRow(
      entry({ status: "changed", changed_columns: ["amount"], minor_columns: ["order_id"] }),
      COLUMNS,
    );
    assert.deepEqual(differingColumns(row), [1]);
  });

  test("are none on an orphan row, which differs as a whole", () => {
    assert.deepEqual(differingColumns(paintRow(entry({ status: "added" }), COLUMNS)), []);
  });
});

describe("the column a pane scrolls sideways to", () => {
  test("is the first cell of that side carrying a difference", () => {
    const row = paintRow(entry({ status: "changed", changed_columns: ["amount"] }), COLUMNS);
    assert.equal(revealColumn(row, "left"), 1);
    assert.equal(revealColumn(row, "right"), 1);
  });

  test("counts an unimportant difference, which is still worth looking at", () => {
    const row = paintRow(entry({ status: "unchanged", minor_columns: ["order_id"] }), COLUMNS);
    assert.equal(revealColumn(row, "left"), 0);
  });

  test("shows an orphan row from its first column on the side that has it", () => {
    // The whole row is the difference, so there is no one cell to aim at.
    const row = paintRow(entry({ status: "added", changed_columns: [] }), COLUMNS);
    assert.equal(revealColumn(row, "right"), 0);
  });

  test("leaves the void side of an orphan row where the user put it", () => {
    const row = paintRow(entry({ status: "added", changed_columns: [] }), COLUMNS);
    assert.equal(revealColumn(row, "left"), undefined);
    assert.equal(revealColumn(paintRow(entry({ status: "removed" }), COLUMNS), "right"), undefined);
  });

  test("ignores a one-sided column, which every row of the file carries", () => {
    // Otherwise every reveal would drag both panes to the same column, whatever
    // the difference the cursor is actually on.
    assert.equal(revealColumn(paintRow(entry(), COLUMNS), "right"), undefined);
  });

  test("shows a one-sided column where it is the row's only difference", () => {
    // The row differs only there (ADR-0031), so it is the one cell that says why.
    const row = paintRow(entry({ status: "changed", changed_columns: ["note"] }), COLUMNS);
    assert.equal(revealColumn(row, "right"), 2);
    assert.equal(revealColumn(row, "left"), undefined);
  });
});

describe("the column pointers in the divider", () => {
  /** Six columns of 100 pixels, the last of which only the right file has. */
  const WIDE: Column[] = [
    ...["a", "b", "c", "d", "e"].map((key) => column(key, "unchanged")),
    column("note", "added"),
  ];
  /** The pane's columns from `offset`, 200 pixels of them, with `pinned` held at the edge. */
  const view = (offset: number, pinned = 0) => ({
    pinned,
    offset,
    viewport: 200,
    scrolling: geometry(
      WIDE.slice(pinned).map(({ key }) => ({ key })),
      Object.fromEntries(WIDE.map(({ key }) => [key, 100])),
    ),
  });
  const changed = (...keys: string[]) =>
    paintRow(entry({ status: "changed", changed_columns: keys }), WIDE);
  const NONE = { left: null, right: null };

  test("name the nearest changed column past the right edge, and count the others", () => {
    const pointers = dividerPointers(changed("c", "e", "d"), { left: view(0) });
    assert.deepEqual(pointers, { left: null, right: { place: 2, more: 2 } });
  });

  test("name the nearest changed column past the left edge", () => {
    const pointers = dividerPointers(changed("a", "b", "e"), { right: view(300) });
    assert.deepEqual(pointers, { left: { place: 1, more: 1 }, right: null });
  });

  test("go away when the column comes on screen", () => {
    assert.deepEqual(dividerPointers(changed("c"), { left: view(200) }), NONE);
  });

  test("count a column as past the edge while less than half of it shows", () => {
    // From 251, 49 pixels of c show; from 249, 51 do.
    assert.equal(dividerPointers(changed("c"), { left: view(251) }).left?.place, 2);
    assert.equal(dividerPointers(changed("c"), { left: view(249) }).left, null);
    // From 49, 49 pixels of c show at the right edge; from 51, 51 do.
    assert.equal(dividerPointers(changed("c"), { left: view(49) }).right?.place, 2);
    assert.equal(dividerPointers(changed("c"), { left: view(51) }).right, null);
  });

  test("never name an unimportant difference", () => {
    const row = paintRow(
      entry({ status: "changed", changed_columns: ["a"], minor_columns: ["e"] }),
      WIDE,
    );
    assert.equal(dividerPointers(row, { left: view(0) }).right, null);
  });

  test("never name a hidden column, which has no place in paint order", () => {
    const shown = WIDE.filter(({ key }) => key !== "e");
    const row = paintRow(entry({ status: "changed", changed_columns: ["e"] }), shown);
    assert.equal(dividerPointers(row, { left: view(0) }).right, null);
  });

  test("never name a pinned column, and count one behind the pinned run as past the left edge", () => {
    // a and b pinned; c starts the scrolling run, scrolled 150 pixels under them.
    const pointers = dividerPointers(changed("a", "c", "e"), { left: view(150, 2) });
    assert.deepEqual(pointers, { left: { place: 2, more: 0 }, right: null });
  });

  test("name a one-sided column only where it is the row's only difference", () => {
    assert.deepEqual(dividerPointers(changed("note"), { right: view(0) }).right, {
      place: 5,
      more: 0,
    });
    // The side that lacks the column has nothing there to show.
    assert.equal(dividerPointers(changed("note"), { left: view(0) }).right, null);
    // An unimportant difference beside it is not named in its place.
    const minor = paintRow(
      entry({ status: "changed", changed_columns: ["note"], minor_columns: ["e"] }),
      WIDE,
    );
    assert.deepEqual(dividerPointers(minor, { right: view(0) }).right, { place: 5, more: 0 });
    // With a difference elsewhere, only that one is named.
    assert.deepEqual(dividerPointers(changed("note", "d"), { right: view(0) }).right, {
      place: 3,
      more: 0,
    });
  });

  test("name the changed column nearest its pane's edge over both panes", () => {
    // The left pane is at 0, so d is 150 past its edge; the right pane is at
    // 150, so e is 100 past and d is on screen. The count has d and e once.
    const pointers = dividerPointers(changed("d", "e"), { left: view(0), right: view(150) });
    assert.deepEqual(pointers.right, { place: 4, more: 1 });
    assert.deepEqual(dividerPointers(changed("d", "e"), { left: view(0), right: view(50) }).right, {
      place: 3,
      more: 1,
    });
  });

  test("show both ways where changes are past both edges, in either pane", () => {
    const pointers = dividerPointers(changed("a", "e"), { left: view(150), right: view(0) });
    assert.deepEqual(pointers, { left: { place: 0, more: 0 }, right: { place: 4, more: 0 } });
  });

  test("count a column past the edge in both panes once", () => {
    const pointers = dividerPointers(changed("d", "e"), { left: view(0), right: view(0) });
    assert.deepEqual(pointers.right, { place: 3, more: 1 });
  });

  test("are none on an orphan row, which differs in every column", () => {
    const row = paintRow(entry({ status: "added", changed_columns: [] }), WIDE);
    assert.deepEqual(dividerPointers(row, { right: view(0) }), NONE);
  });

  test("give the column's name, the count of the others, and the click", () => {
    assert.deepEqual(pointerCard("right", "price", 26), {
      heading: "price",
      says: ["and 26 more changed columns to the right \u00b7 Click to go to price"],
    });
    assert.deepEqual(pointerCard("left", "price", 1), {
      heading: "price",
      says: ["and 1 more changed column to the left \u00b7 Click to go to price"],
    });
  });

  test("give only the click when one change is past the edge", () => {
    assert.deepEqual(pointerCard("right", "region", 0), {
      heading: "region",
      says: ["Click to go to region"],
    });
  });

  test("give a long name in full", () => {
    const name = "a_column_name_much_longer_than_sixteen_letters";
    assert.equal(pointerCard("left", name, 0).heading, name);
    assert.deepEqual(pointerCard("left", name, 0).says, [`Click to go to ${name}`]);
  });
});

describe("the side a row mark is drawn on", () => {
  test("is both sides of a changed row", () => {
    assert.equal(rowMarked("changed", "left"), true);
    assert.equal(rowMarked("changed", "right"), true);
  });

  test("is only the side that has an orphan row", () => {
    assert.deepEqual([rowMarked("added", "left"), rowMarked("added", "right")], [false, true]);
    assert.deepEqual([rowMarked("removed", "left"), rowMarked("removed", "right")], [true, false]);
  });

  test("is neither side of an unchanged row or of a collapsed run's marker", () => {
    // A row with only unimportant differences is unchanged, so it is not marked.
    for (const status of ["unchanged", null] as const) {
      assert.equal(rowMarked(status, "left"), false);
      assert.equal(rowMarked(status, "right"), false);
    }
  });
});

describe("the sign of a row status", () => {
  test("marks a changed row", () => {
    assert.notEqual(statusSign("changed"), "");
  });

  test("signs a changed row with ≠, which a small glyph cannot confuse with −", () => {
    // A ~ drawn small reads as a flat stroke beside a removed row's −.
    assert.equal(statusSign("changed"), "≠");
  });

  test("marks an added row and a removed row differently, and differently again", () => {
    const marks = ["changed", "added", "removed"].map((status) =>
      statusSign(status as "changed" | "added" | "removed"),
    );
    assert.equal(new Set(marks).size, 3, "the sign says what happened, not only that");
  });

  test("says nothing about an unchanged row", () => {
    assert.equal(statusSign("unchanged"), "");
  });

  test("says nothing about a collapsed run's marker, which has no status", () => {
    assert.equal(statusSign(null), "");
  });
});
