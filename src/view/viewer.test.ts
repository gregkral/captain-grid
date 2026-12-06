/**
 * A [[viewer]]'s answers read into the grid, and what only a viewer draws.
 *
 * The grid's own behaviour in one pane — pin, hide, fit, drag, scroll through
 * cached windows — is `grid.test.ts`'s. Held here: that a viewer's columns and
 * windows arrive as the grid's layout and entries, that a missing value and an
 * empty one are drawn apart, and the tab's title, its row numbers and its types.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { ViewerColumn } from "../engine/viewer.ts";
import { MISSING, paintRow } from "./entries.ts";
import { VIEWER, cellsOn, has, longestIn, rightAligned, DECORATIONS } from "./grid.ts";
import { Windows } from "./store.ts";
import { pairCard, readCard } from "./loading.ts";
import type { Figured, FootFigured } from "./figure-count.ts";
import { NO_HEADER_ROW, fileRow } from "./profile.ts";
import type { Described } from "../engine/comparison.ts";
import {
  keptKeys,
  numbersWidth,
  tabbedSheets,
  sourceSettings,
  unsplitNote,
  viewerControl,
  readViewerWindow,
  pairedSheets,
  pathParts,
  pathWords,
  shapeWords,
  sheetLoading,
  rereadLoading,
  applyPairing,
  figuresSaid,
  footCard,
  figureCard,
  footFigures,
  sumChange,
  sumChangeOf,
  footFit,
  footParts,
  stripRoom,
  STRIP_RESERVE,
  waitedInTab,
  shownPath,
  sourceSize,
  tabTitle,
  typeLabel,
  viewerColumns,
} from "./viewer.ts";

const COLUMNS: ViewerColumn[] = [
  {
    key: "0",
    name: "id",
    type: "integer",
    longest: ["1024"],
    unreadable: null,
  },
  {
    key: "1",
    name: "note",
    type: "text",
    longest: ["a long note"],
    unreadable: null,
  },
];

/** A window as `viewer/window` answers it. */
function window(
  entries: Array<Record<string, unknown>>,
  start = 0,
  total = entries.length,
): string {
  return JSON.stringify({ start, total, entries });
}

describe("a viewer's columns", () => {
  test("are the grid's layout, each on the left with nothing opposite", () => {
    const [id, note] = viewerColumns(COLUMNS);
    assert.equal(id.key, "0");
    assert.equal(id.left_name, "id");
    assert.equal(id.right_name, null);
    assert.equal(id.status, "unchanged");
    assert.equal(note.left_index, 1);
    assert.equal(note.right_index, null);
  });

  test("open at the width of their longest values", () => {
    const [, note] = viewerColumns(COLUMNS);
    assert.deepEqual(longestIn(VIEWER, note), ["a long note"]);
  });

  test("are drawn against the right edge when their type is a number", () => {
    const [id, note] = viewerColumns(COLUMNS);
    assert.equal(rightAligned(id, "left"), true);
    assert.equal(rightAligned(note, "left"), false);
  });

  test("carry their type on the left, the side they are drawn on", () => {
    const [id, note] = viewerColumns(COLUMNS);
    assert.deepEqual([id.left_type, id.right_type], ["integer", null]);
    assert.equal(note.left_type, "text");
  });

  test("say their type in the header, and in full on hover", () => {
    assert.deepEqual(typeLabel("integer"), {
      label: "int",
      title: "integer column",
    });
    assert.equal(typeLabel("boolean").label, "bool");
    assert.equal(typeLabel("text").label, "text");
  });
});

describe("a viewer's window", () => {
  test("carries each row's number as the row it keeps a row by", () => {
    const read = readViewerWindow(window([{ position: 0, row: 17, "0": "1", "1": "x" }], 0, 40));
    assert.equal(read.total, 40);
    assert.equal(read.entries[0].alignment_index, 17);
    assert.equal(read.entries[0].position, 0);
  });

  test("under a sort, each row keeps its number in the source while its place follows the sort", () => {
    const read = readViewerWindow(
      window(
        [
          { position: 5, row: 12, "0": "1" },
          { position: 6, row: 3, "0": "2" },
        ],
        5,
        40,
      ),
    );
    assert.deepEqual(
      read.entries.map((entry) => [entry.position, entry.sorted_index, entry.alignment_index]),
      [
        [5, 5, 12],
        [6, 6, 3],
      ],
    );
  });

  test("draws a missing value as a dimmed null, and an empty string blank", () => {
    const columns = viewerColumns(COLUMNS);
    const read = readViewerWindow(
      window([
        { position: 0, row: 0, "0": null, "1": "" },
        { position: 1, row: 1, "0": "7", "1": "null" },
      ]),
    );
    const [first, second] = read.entries.map((entry) => cellsOn(paintRow(entry, columns), "left"));

    assert.deepEqual(
      first.map((cell) => [cell.text, cell.missing]),
      [
        [MISSING, true],
        ["", false],
      ],
    );
    // The word itself, written in the file, is a value and not a missing one.
    assert.deepEqual(
      second.map((cell) => [cell.text, cell.missing]),
      [
        ["7", false],
        ["null", false],
      ],
    );
  });

  test("marks no cell as a difference, since a viewer has none", () => {
    const columns = viewerColumns(COLUMNS);
    const [entry] = readViewerWindow(window([{ position: 0, row: 0, "0": "1", "1": "x" }])).entries;
    assert.deepEqual(
      cellsOn(paintRow(entry, columns), "left").map((cell) => cell.mark),
      ["", ""],
    );
  });

  test("an empty window is no rows rather than a failure", () => {
    const read = readViewerWindow(JSON.stringify({ start: 400, total: 3, entries: [] }));
    assert.deepEqual(read.entries, []);
    assert.equal(read.total, 3);
  });

  test("is what the grid's window cache holds, when it is told to read one", async () => {
    const shown = new Windows(
      async (start) => window([{ position: start, row: start, "0": "1" }], start, 10),
      () => {},
      1,
      4,
      readViewerWindow,
    );
    await shown.need(3, 4);
    assert.equal(shown.total, 10);
    assert.equal(shown.entry(3)?.alignment_index, 3);
  });
});

describe("what only a viewer draws", () => {
  test("its grid numbers every row and hangs none of the comparison's decorations on it", () => {
    assert.equal(VIEWER.numbered, true);
    for (const decoration of DECORATIONS) {
      assert.equal(has(VIEWER, decoration), false, decoration);
    }
  });

  test("a data row's place in its file comes after the header row, which is row 0 unless set", () => {
    assert.equal(fileRow(0, 0), 1);
    assert.equal(fileRow(0, 9), 10);
    assert.equal(fileRow(3, 4), 8);
    assert.equal(fileRow(NO_HEADER_ROW, 0), 0);
  });

  test("the row-number column is as wide as its widest number and a character either side", () => {
    assert.equal(numbersWidth(10, 0, 0), "10".length + 2);
    assert.equal(numbersWidth(10, 0, 1), "11".length + 2);
    assert.equal(numbersWidth(1_000_000, 0, 0), "1,000,000".length + 2);
    assert.equal(numbersWidth(0, 0, 0), 3);
    assert.equal(numbersWidth(5, 998, 0), "1,003".length + 2);
    // The header's -1 is wider than the one data row's 0.
    assert.equal(numbersWidth(1, 0, -1), "-1".length + 2);
    // With no header row, only the data rows are numbered: 1 to 10.
    assert.equal(numbersWidth(10, NO_HEADER_ROW, 1), "10".length + 2);
    assert.equal(numbersWidth(1, NO_HEADER_ROW, 1), "1".length + 2);
  });

  test("the foot counts the rows by the columns, as a spreadsheet's shape is said", () => {
    assert.equal(sourceSize(1, 1), "1 × 1");
    assert.equal(sourceSize(1_500, 6), "1,500 × 6");
    assert.equal(sourceSize(0, 1_200), "0 × 1,200");
  });

  test("the foot's tooltip spells the shape out", () => {
    assert.equal(shapeWords(1, 1), "1 row × 1 column");
    assert.equal(shapeWords(1_500, 6), "1,500 rows × 6 columns");
  });

  test("the foot says how big the file is after its shape, where it could be measured", () => {
    assert.equal(sourceSize(3, 4, 3 * 1024 * 1024), "3 × 4 · 3.0 MB");
    assert.equal(sourceSize(3, 4, 512), "3 × 4 · 512 B");
    assert.equal(sourceSize(3, 4, null), "3 × 4");
  });

  test("the foot writes the selection figures as the column stats write a sum and a mean", () => {
    const figures = { count: 7, numbers: 6, sum: 6089.99, mean: 1014.998333, decimals: 2 };
    assert.deepEqual(footFigures(figures), [
      { label: "Count", value: "7", copied: "7" },
      { label: "Sum", value: "6,089.99", copied: "6089.99", of: 6 },
      { label: "Average", value: "1,015.00", copied: "1015.00", of: 6 },
    ]);
  });

  test("the foot writes a whole-number sum with every digit, and a mean with at least 2 decimals", () => {
    const figures = { count: 3, numbers: 3, sum: "12345678901234567890", mean: 4.5, decimals: 0 };
    assert.deepEqual(footFigures(figures), [
      { label: "Count", value: "3", copied: "3" },
      { label: "Sum", value: "12,345,678,901,234,567,890", copied: "12345678901234567890", of: 3 },
      { label: "Average", value: "4.50", copied: "4.50", of: 3 },
    ]);
  });

  test("the foot says Count only with no number cells, and no Sum that is null", () => {
    const text = { count: 1_204, numbers: 0, sum: null, mean: null, decimals: 0 };
    assert.deepEqual(footFigures(text), [{ label: "Count", value: "1,204", copied: "1204" }]);
    const overflowed = { count: 2, numbers: 2, sum: null, mean: null, decimals: 0 };
    assert.deepEqual(footFigures(overflowed), [{ label: "Count", value: "2", copied: "2" }]);
  });

  /**
   * The widths of the mockup's section 5 (`.scratch/selection-figures`): the
   * shape, the size and the three figures, each with its padding, and `Σ`.
   */
  const WIDE = { shape: 100, size: 60, Count: 100, Sum: 130, Average: 100 };
  const SIGMA = 30;

  test("a foot with room for all shows every figure, then the shape and the size at its right end", () => {
    assert.deepEqual(footFit(WIDE, SIGMA, 560), {
      shown: ["Count", "Sum", "Average", "shape", "size"],
      sigma: false,
    });
  });

  test("a foot with too little room drops Average, the size, Count and the shape, in that order", () => {
    assert.deepEqual(footFit(WIDE, SIGMA, 430).shown, ["Count", "Sum", "shape", "size"]);
    assert.deepEqual(footFit(WIDE, SIGMA, 330).shown, ["Count", "Sum", "shape"]);
    assert.deepEqual(footFit(WIDE, SIGMA, 230).shown, ["Sum", "shape"]);
    assert.deepEqual(footFit(WIDE, SIGMA, 150), { shown: ["Sum"], sigma: false });
  });

  /** A strip of 12 [[sheet tabs]], 70 px each, whose lit tab and arrows take 110 px. */
  const TWELVE = { tabs: 840, least: 110 };

  test("the tab strip keeps room for Count and Sum, beside the shape and the size", () => {
    const kept = stripRoom({ ...TWELVE, room: 800, widths: WIDE, reserve: STRIP_RESERVE });
    assert.deepEqual(kept, { width: 800 - 100 - 60 - 230, reserve: 230 });
  });

  test("the tab strip has the same width with and without figures", () => {
    const shape = { shape: 100, size: 60 };
    const none = stripRoom({ ...TWELVE, room: 800, widths: shape, reserve: STRIP_RESERVE });
    const figured = stripRoom({
      ...TWELVE,
      room: 800,
      widths: { ...shape, Count: 70, Sum: 90 },
      reserve: none.reserve,
    });
    const after = stripRoom({ ...TWELVE, room: 800, widths: shape, reserve: figured.reserve });
    assert.equal(none.width, 800 - 160 - STRIP_RESERVE);
    assert.equal(figured.width, none.width);
    assert.equal(after.width, none.width);
  });

  test("a wider Sum takes its room from the strip once, and the strip keeps that width after", () => {
    const wide = stripRoom({ ...TWELVE, room: 800, widths: WIDE, reserve: 100 });
    const after = stripRoom({
      ...TWELVE,
      room: 800,
      widths: { shape: 100, size: 60 },
      reserve: wide.reserve,
    });
    assert.deepEqual(wide, { width: 410, reserve: 230 });
    assert.deepEqual(after, wide);
  });

  test("a strip whose tabs all fit is as wide as its tabs", () => {
    const three = { tabs: 210, least: 110 };
    const kept = stripRoom({ ...three, room: 800, widths: WIDE, reserve: STRIP_RESERVE });
    assert.equal(kept.width, 210);
  });

  test("in a narrow foot, the strip keeps one tab and its arrows", () => {
    assert.equal(stripRoom({ ...TWELVE, room: 300, widths: WIDE, reserve: 230 }).width, 110);
  });

  test("a foot with no room for Sum shows Σ alone", () => {
    assert.deepEqual(footFit(WIDE, SIGMA, 80), { shown: [], sigma: true });
    assert.deepEqual(footFit(WIDE, SIGMA, 10), { shown: [], sigma: true });
  });

  test("Count alone gives way to Σ, so a figure is always one hover away", () => {
    const counted = { shape: 100, size: 60, Count: 100 };
    assert.deepEqual(footFit(counted, SIGMA, 200), { shown: ["Count", "shape"], sigma: false });
    assert.deepEqual(footFit(counted, SIGMA, 150), { shown: ["shape"], sigma: true });
    assert.deepEqual(footFit(counted, SIGMA, 50), { shown: [], sigma: true });
  });

  test("the foot's right end has each figure, and Σ to stand for them where none fits", () => {
    const figures = { count: 7, numbers: 6, sum: "24", mean: 4, decimals: 0 };
    assert.deepEqual(footParts({ kind: "counted", figures }), [
      ...footFigures(figures).map((figure) => ({ fit: figure.label, figure })),
      { fit: "sigma", sigma: "Σ" },
    ]);
    assert.deepEqual(footParts(undefined), []);
  });

  test("while the count runs with no old figures, the foot shows nothing", () => {
    assert.deepEqual(footParts({ kind: "counting", since: 0 }), []);
  });

  test("a late count mutes the old figures in their place, and adds nothing after them", () => {
    const figures = { count: 7, numbers: 6, sum: "24", mean: 4, decimals: 0 };
    assert.deepEqual(footParts({ kind: "muted", figures, since: 0 }), [
      { fit: "Count", figure: footFigures(figures)[0], muted: true },
      { fit: "Sum", figure: footFigures(figures)[1], muted: true },
      { fit: "Average", figure: footFigures(figures)[2], muted: true },
      { fit: "sigma", sigma: "Σ" },
    ]);
  });

  test("a viewer's foot and each pane of a comparison get the same parts for the same figures", () => {
    const figures = { count: 7, numbers: 6, sum: "24", mean: 4, decimals: 0 };
    const states: Figured[] = [
      { kind: "counting", since: 0 },
      { kind: "counted", figures },
      { kind: "muted", figures, since: 0 },
    ];
    for (const state of states) {
      // A viewer has one pane; a column selected in a comparison is on both sides.
      const viewer: FootFigured = { left: state };
      const comparison: FootFigured = { left: { ...state }, right: { ...state } };
      const parts = footParts(viewer.left);
      assert.deepEqual(footParts(comparison.left), parts);
      assert.deepEqual(footParts(comparison.right), parts);
    }
  });

  test("a foot with no figures keeps the shape and the size, as it did before", () => {
    assert.deepEqual(footFit({ shape: 100, size: 60 }, SIGMA, 40), {
      shown: ["shape", "size"],
      sigma: false,
    });
  });

  test("the foot's hover card says the shape, the size and every figure in words", () => {
    const figures = {
      count: 479_812,
      numbers: 479_810,
      sum: 48213904.17,
      mean: 100.49,
      decimals: 2,
    };
    assert.deepEqual(footCard(480_000, 4, 9.8 * 1024 * 1024, { kind: "counted", figures }), {
      heading: "480,000 rows × 4 columns · 9.8 MB",
      says: [
        "Count 479,812: the cells that are not empty",
        "Sum 48,213,904.17, of 479,810 number cells",
        "Average 100.49, of 479,810 number cells",
      ],
    });
  });

  test("the foot's hover card says no size it could not measure, and no figures where none show", () => {
    assert.deepEqual(footCard(1, 1, null), { heading: "1 row × 1 column", says: [] });
    const text = { count: 2, numbers: 0, sum: null, mean: null, decimals: 0 };
    assert.deepEqual(footCard(3, 2, null, { kind: "counted", figures: text }).says, [
      "Count 2: the cells that are not empty",
    ]);
    const one = { count: 2, numbers: 1, sum: "5", mean: 5, decimals: 0 };
    assert.deepEqual(footCard(3, 2, null, { kind: "counted", figures: one }).says, [
      "Count 2: the cells that are not empty",
      "Sum 5, of 1 number cell",
      "Average 5.00, of 1 number cell",
    ]);
  });

  test("the foot's hover card says every figure while the figures are grey", () => {
    const figures = { count: 2, numbers: 1, sum: "5", mean: 5, decimals: 0 };
    assert.deepEqual(footCard(3, 2, null, { kind: "muted", figures, since: 0 }).says, [
      "Count 2: the cells that are not empty",
      "Sum 5, of 1 number cell",
      "Average 5.00, of 1 number cell",
    ]);
  });

  test("the foot's hover card says Counting… for a side counted with no old figures", () => {
    assert.deepEqual(footCard(3, 2, null, { kind: "counting", since: 0 }), {
      heading: "3 rows × 2 columns",
      says: ["Counting…"],
    });
  });

  test("each figure's hover card says what it is of, and that a click copies it", () => {
    const figures = {
      count: 7,
      numbers: 6,
      sum: 6089.99,
      mean: 1014.998333,
      decimals: 2,
    };
    const [count, sum, average] = footFigures(figures);
    assert.deepEqual(figureCard(count!), {
      heading: "Count of the cells that are not empty",
      says: ["Click to copy"],
    });
    assert.deepEqual(figureCard(sum!), {
      heading: "Sum of 6 number cells",
      says: ["Click to copy"],
    });
    assert.deepEqual(figureCard(average!), {
      heading: "Average of 6 number cells",
      says: ["Click to copy"],
    });
  });

  test("the right Sum's hover card gives the left Sum and the difference, at the right's decimals", () => {
    const left = {
      count: 479_812,
      numbers: 479_810,
      sum: 48213904.17,
      mean: 100.49,
      decimals: 2,
    };
    const right = {
      count: 479_815,
      numbers: 479_815,
      sum: 48215192.57,
      mean: 100.49,
      decimals: 2,
    };
    const sum = footFigures(right)[1]!;
    assert.deepEqual(figureCard(sum, sumChange(left, right)), {
      heading: "Sum of 479,815 number cells",
      says: ["Left: 48,213,904.17 · +1,288.40", "Click to copy"],
    });
  });

  test("the right Sum's hover card gives the left Sum and the difference also while a figure is grey", () => {
    const left = { count: 2, numbers: 2, sum: "10", mean: 5, decimals: 0 };
    const right = { count: 2, numbers: 2, sum: "13", mean: 6.5, decimals: 0 };
    const change = { left: "10", change: "+3" };
    const both = (l: Figured, r: Figured): FootFigured => ({ left: l, right: r });
    const muted = (figures: typeof left): Figured => ({ kind: "muted", figures, since: 0 });
    const counted = (figures: typeof left): Figured => ({ kind: "counted", figures });
    assert.deepEqual(sumChangeOf(both(muted(left), muted(right)), "right"), change);
    assert.deepEqual(sumChangeOf(both(counted(left), muted(right)), "right"), change);
    assert.deepEqual(sumChangeOf(both(muted(left), counted(right)), "right"), change);
    // Only the right Sum gives it, and not while a side shows no Sum.
    assert.equal(sumChangeOf(both(counted(left), counted(right)), "left"), undefined);
    assert.equal(
      sumChangeOf(both({ kind: "counting", since: 0 }, muted(right)), "right"),
      undefined,
    );
  });

  test("the difference of the Sums has its sign, and none where it is zero", () => {
    const at = (sum: string | number, decimals: number) => ({
      count: 2,
      numbers: 2,
      sum,
      mean: 1,
      decimals,
    });
    assert.deepEqual(sumChange(at(10.5, 1), at(4, 0)), {
      left: "11",
      change: "-7",
    });
    assert.deepEqual(sumChange(at("5", 0), at("5", 0)), {
      left: "5",
      change: "0",
    });
    assert.deepEqual(sumChange(at(1.25, 2), at(1.25, 2)), {
      left: "1.25",
      change: "0.00",
    });
  });

  test("the difference of two whole-number Sums keeps every digit", () => {
    const at = (sum: string) => ({
      count: 2,
      numbers: 2,
      sum,
      mean: 1,
      decimals: 0,
    });
    assert.deepEqual(sumChange(at("12345678901234567890"), at("12345678901234567891")), {
      left: "12,345,678,901,234,567,890",
      change: "+1",
    });
    assert.deepEqual(sumChange(at("-1000.50"), at("2000.25")), {
      left: "-1,000.50",
      change: "+3,000.75",
    });
  });

  test("there is no difference where either side shows no Sum", () => {
    const shown = { count: 2, numbers: 2, sum: "5", mean: 2.5, decimals: 0 };
    const overflowed = {
      count: 2,
      numbers: 2,
      sum: null,
      mean: null,
      decimals: 0,
    };
    const text = { count: 2, numbers: 0, sum: null, mean: null, decimals: 0 };
    assert.equal(sumChange(overflowed, shown), undefined);
    assert.equal(sumChange(shown, overflowed), undefined);
    assert.equal(sumChange(text, shown), undefined);
    assert.equal(sumChange(undefined, shown), undefined);
  });

  test("the selection figures are said as one line", () => {
    const figures = { count: 7, numbers: 6, sum: "24", mean: 4, decimals: 0 };
    assert.equal(figuresSaid(footFigures(figures)), "Count 7, Sum 24, Average 4.00");
  });

  test("a file in the workspace is named from the workspace's folder", () => {
    const home = "/home/greg";
    assert.equal(shownPath("/home/greg/captain-grid/tmp/a.csv", "tmp/a.csv", home), "tmp/a.csv");
  });

  test("a file outside the workspace is named from home, or in full outside that", () => {
    const home = "/home/greg";
    const outside = "/home/greg/Downloads/a.csv";
    assert.equal(shownPath(outside, outside, home), "~/Downloads/a.csv");
    assert.equal(shownPath("/data/a.csv", "/data/a.csv", home), "/data/a.csv");
    assert.equal(
      shownPath("/home/gregory/a.csv", "/home/gregory/a.csv", home),
      "/home/gregory/a.csv",
    );
    assert.equal(
      shownPath("C:\\Users\\greg\\a.csv", "C:\\Users\\greg\\a.csv", "C:\\Users\\greg"),
      "~\\a.csv",
    );
  });

  test("the tab is titled with the file's name", () => {
    assert.equal(tabTitle("/data/exports/orders.parquet"), "orders.parquet");
    assert.equal(tabTitle("C:\\data\\orders.csv"), "orders.csv");
  });

  test("a path is its folder, up to its last separator, and its file's name", () => {
    assert.deepEqual(pathParts("a/b.xlsx"), { folder: "a/", name: "b.xlsx" });
    assert.deepEqual(pathParts("a\\b.xlsx"), { folder: "a\\", name: "b.xlsx" });
    assert.deepEqual(pathParts("~/x/b.xlsx"), {
      folder: "~/x/",
      name: "b.xlsx",
    });
    assert.deepEqual(pathParts("/b.xlsx"), { folder: "/", name: "b.xlsx" });
    assert.deepEqual(pathParts("C:\\b.xlsx"), {
      folder: "C:\\",
      name: "b.xlsx",
    });
    assert.deepEqual(pathParts("a\\x/y\\b.xlsx"), {
      folder: "a\\x/y\\",
      name: "b.xlsx",
    });
    assert.deepEqual(pathParts("a/x\\b.xlsx"), {
      folder: "a/x\\",
      name: "b.xlsx",
    });
  });

  test("a path with no folder is all its file's name", () => {
    assert.deepEqual(pathParts("b.xlsx"), { folder: "", name: "b.xlsx" });
  });
});

/** What `viewer/open` says it read, and how. */
function file(said: Partial<Described>): Described {
  return {
    format: "csv",
    sheets: [],
    sheet: null,
    missing_sheet: null,
    delimiter: ",",
    detected_delimiter: ",",
    encoding: "utf-8",
    detected_encoding: "utf-8",
    header_row: 0,
    headed: true,
    unsplit: false,
    ...said,
  };
}

const UNSAID = { sheet: null, delimiter: null, encoding: null, header_row: 0 };

describe("what a comparison's path rows say", () => {
  test("the path rows name both sheets only where the sheet names differ", () => {
    assert.deepEqual(pairedSheets({ left: "data_2_2", right: "data" }), {
      left: "data_2_2",
      right: "data",
    });
    assert.equal(pairedSheets({ left: "data", right: "data" }), undefined);
    // A csv has no sheet, so there is no pair of sheets to say.
    assert.equal(pairedSheets({ left: "data", right: undefined }), undefined);
    assert.equal(pairedSheets({ left: undefined, right: "data" }), undefined);
    assert.equal(pairedSheets({}), undefined);
  });
});

describe("the sheet tabs", () => {
  test("are a workbook's sheets, in its own order", () => {
    const book = file({
      format: "xlsx",
      sheets: ["Orders", "Days"],
      sheet: "Orders",
    });
    assert.deepEqual(tabbedSheets(book), ["Orders", "Days"]);
  });

  test("are the one sheet of a workbook of one sheet", () => {
    assert.deepEqual(tabbedSheets(file({ format: "xlsx", sheets: ["Only"], sheet: "Only" })), [
      "Only",
    ]);
  });

  test("are none for a csv or a parquet", () => {
    assert.deepEqual(tabbedSheets(file({})), []);
    assert.deepEqual(tabbedSheets(file({ format: "parquet" })), []);
  });
});

describe("a csv's delimiter and encoding", () => {
  test("are the delimiter and the encoding, each left to detection and saying what it found", () => {
    const options = sourceSettings(file({ delimiter: ";", detected_delimiter: ";" }), UNSAID);
    assert.deepEqual(
      options.map(({ field, chosen, detected }) => ({
        field,
        chosen,
        detected,
      })),
      [
        { field: "delimiter", chosen: null, detected: "semicolon" },
        { field: "encoding", chosen: null, detected: "UTF-8" },
      ],
    );
  });

  test("an override is said as chosen, beside what detection found", () => {
    const read = file({
      encoding: "latin-1",
      detected_encoding: "windows-1252",
    });
    const [, encoding] = sourceSettings(read, {
      ...UNSAID,
      encoding: "latin-1",
    });
    assert.equal(encoding.chosen, "latin-1");
    assert.equal(encoding.detected, "Windows-1252");
  });

  test("every value the engine reads is offered, but the detected one, which detection already reads", () => {
    const [delimiter, encoding] = sourceSettings(file({}), UNSAID);
    assert.deepEqual(
      delimiter.offered.map((option) => option.value),
      [";", "\t", "|"],
    );
    assert.ok(encoding.offered.some((option) => option.value === "windows-1252"));
    assert.ok(!encoding.offered.some((option) => option.value === "utf-8"));
  });

  test("the detected value is still offered where it was chosen, so the choice is shown", () => {
    const [delimiter] = sourceSettings(file({}), { ...UNSAID, delimiter: "," });
    assert.deepEqual(
      delimiter.offered.map((option) => option.value),
      [",", ";", "\t", "|"],
    );
  });

  test("are never staged in a viewer, which reads a pick at once", () => {
    const options = sourceSettings(file({}), { ...UNSAID, delimiter: ";" });
    assert.deepEqual(
      options.map((option) => option.staged),
      [false, false],
    );
  });

  test("on a comparison's side, are staged where the draft reads it differently", () => {
    const [delimiter, encoding] = sourceSettings(file({}), { ...UNSAID, delimiter: ";" }, UNSAID);
    assert.equal(delimiter.chosen, ";");
    assert.equal(delimiter.staged, true);
    assert.equal(encoding.staged, false);
  });

  test('offer "Other…" for the delimiter and the encoding, for a value off the list', () => {
    const [delimiter, encoding] = sourceSettings(file({}), UNSAID);
    assert.equal(delimiter.other, "one character");
    assert.equal(encoding.other, "codec, e.g. cp437");
  });

  test("offer every encoding the engine names, by name, the detected one first", () => {
    const [, encoding] = sourceSettings(file({ detected_encoding: "windows-1252" }), UNSAID);
    assert.equal(encoding.detected, "Windows-1252");
    assert.deepEqual(
      encoding.offered.map((option) => option.label),
      [
        "UTF-8",
        "Windows-1250",
        "Latin-1",
        "ISO-8859-2",
        "UTF-16",
        "Shift-JIS",
        "GB18030",
        "Mac Roman",
      ],
    );
  });

  test("an encoding chosen through Other… is offered after the list, as its own name", () => {
    const [, encoding] = sourceSettings(file({}), { ...UNSAID, encoding: "cp437" });
    assert.equal(encoding.chosen, "cp437");
    assert.deepEqual(encoding.offered.at(-1), { value: "cp437", label: "cp437" });
    assert.equal(encoding.detected, "UTF-8");
  });

  test("a delimiter chosen through Other… is offered, so the choice is shown, and said legibly", () => {
    const said = (chosen: string) =>
      sourceSettings(file({}), { ...UNSAID, delimiter: chosen })[0]!.offered.find(
        (option) => option.value === chosen,
      )?.label;
    assert.equal(said("^"), "^");
    assert.equal(said(":"), ":");
    assert.equal(said(" "), "space");
    assert.equal(said("\t"), "tab");
    assert.equal(said("\u001f"), "U+001F");
  });

  test("a detected delimiter outside the four, a sep= line's, is said as itself", () => {
    const [delimiter] = sourceSettings(file({ detected_delimiter: "^" }), UNSAID);
    assert.equal(delimiter.detected, "^");
  });

  test("are not offered for a workbook or a parquet", () => {
    assert.deepEqual(sourceSettings(file({ format: "xlsx" }), UNSAID), []);
    assert.deepEqual(sourceSettings(file({ format: "parquet" }), UNSAID), []);
  });
});

describe("a csv read as one column", () => {
  test("says no delimiter split it, and what Captain Grid does not read", () => {
    const note = unsplitNote(file({ unsplit: true }));
    assert.match(note ?? "", /read as one column/);
    assert.match(note ?? "", /more than one character/);
    assert.match(note ?? "", /fixed-width/);
  });

  test("says nothing of a file a delimiter split", () => {
    assert.equal(unsplitNote(file({})), undefined);
  });
});

describe("the refresh control", () => {
  test("a viewer of what is on disk carries it unlit", () => {
    assert.deepEqual(viewerControl("current"), {
      label: "Refresh",
      says: "Reads the file again.",
      tag: "",
      note: "",
      lit: false,
      off: false,
    });
  });

  test("a changed file lights it and says so", () => {
    const drawn = viewerControl("changed");
    assert.equal(drawn.lit, true);
    assert.equal(drawn.off, false);
    assert.equal(drawn.label, "Refresh");
    assert.equal(drawn.tag, "Changed");
    assert.equal(drawn.note, "The file has changed on disk.");
  });

  test("a snapshot whose session has ended, a debug session or a kernel, turns it off and says why", () => {
    const drawn = viewerControl("ended");
    assert.equal(drawn.off, true);
    assert.equal(drawn.lit, false);
    assert.equal(drawn.label, "Refresh");
    assert.equal(drawn.tag, "Session ended");
    assert.match(drawn.note, /session .* has ended/);
    assert.match(drawn.note, /debug session/);
    assert.match(drawn.note, /kernel/);
  });
});

describe("what survives the file being read again", () => {
  const renamed: ViewerColumn[] = [
    { key: "0", name: "id", type: "integer", longest: [], unreadable: null },
    { key: "1", name: "status", type: "text", longest: [], unreadable: null },
  ];

  test("a key whose column has the same name either side", () => {
    assert.deepEqual(keptKeys(COLUMNS, renamed, ["0", "1"]), ["0"]);
  });

  test("a key the new read does not have goes", () => {
    assert.deepEqual(keptKeys(COLUMNS, COLUMNS.slice(0, 1), ["1"]), []);
  });

  test("every key, when the columns are the same", () => {
    assert.deepEqual(keptKeys(COLUMNS, COLUMNS, ["1", "0"]), ["1", "0"]);
  });
});

describe("which read is waited on in the tab rather than in a notification", () => {
  const ON_DAYS = { sheet: "Days", delimiter: null, encoding: null, header_row: 0 };

  test("another sheet, which is another table", () => {
    assert.equal(waitedInTab({ ...ON_DAYS, sheet: "Nights" }, ON_DAYS), true);
  });

  test("a sheet asked for by name where the first was read unnamed", () => {
    assert.equal(waitedInTab(ON_DAYS, { ...ON_DAYS, sheet: null }), true);
  });

  test("not a refresh, which reads the same table again", () => {
    assert.equal(waitedInTab(undefined, ON_DAYS), false);
    assert.equal(waitedInTab(ON_DAYS, ON_DAYS), false);
  });

  test("a source setting, whose rows on screen were read the old way, as a comparison's apply is", () => {
    assert.equal(waitedInTab({ ...ON_DAYS, delimiter: ";" }, ON_DAYS), true);
    assert.equal(waitedInTab({ ...ON_DAYS, encoding: "windows-1252" }, ON_DAYS), true);
    assert.equal(waitedInTab({ ...ON_DAYS, header_row: 3 }, ON_DAYS), true);
  });
});

describe("what the card says while a csv is read another way", () => {
  const foot = { title: "/data/sales.csv", bytes: 2_458 };

  test("names the file as the first read did, and the change as a comparison's apply does", () => {
    assert.deepEqual(
      rereadLoading(foot, file({}), UNSAID, { ...UNSAID, delimiter: ";" }, 1_000, 1),
      {
        title: "sales.csv",
        bytes: 2_458,
        since: 1_000,
        step: "Delimiter: comma (detected) → semicolon",
        cancellable: false,
      },
    );
  });

  test("names a header row as the row it was and the row it will be, by the grid's numbers", () => {
    const wanted = { ...UNSAID, header_row: 3 };
    assert.equal(rereadLoading(foot, file({}), UNSAID, wanted, 1_000, 1).step, "Header row: 1 → 4");
    assert.equal(rereadLoading(foot, file({}), UNSAID, wanted, 1_000, 0).step, "Header row: 0 → 3");
  });

  test("names each setting that changed, and a choice put back to detection", () => {
    const chosen = { ...UNSAID, encoding: "windows-1252" };
    assert.equal(
      rereadLoading(foot, file({}), chosen, { ...UNSAID, delimiter: "^" }, 0, 1).step,
      "Delimiter: comma (detected) → ^ · Encoding: Windows-1252 → UTF-8 (detected)",
    );
  });

  test("another sheet is named as the sheet tab's ghost names it", () => {
    const book = file({ format: "xlsx", sheets: ["Days", "Nights"], sheet: "Days" });
    assert.deepEqual(
      rereadLoading(foot, book, UNSAID, { ...UNSAID, sheet: "Nights" }, 1_000, 1),
      sheetLoading(foot, "Nights", 1_000),
    );
  });
});

describe("what the card says while another sheet is read", () => {
  test("names the file and its size as the first read did, and the sheet as its step", () => {
    const loading = sheetLoading({ title: "sales.xlsx", bytes: 2_458 }, "Days", 1_000);
    assert.deepEqual(loading, {
      title: "sales.xlsx",
      bytes: 2_458,
      since: 1_000,
      step: "Sheet: Days",
      cancellable: false,
    });
    assert.deepEqual(readCard(loading), {
      heading: "Reading sales.xlsx",
      step: "Sheet: Days",
    });
  });

  test("a path is named by its file, as the tab is", () => {
    assert.equal(
      sheetLoading({ title: "/data/q3/sales.xlsx", bytes: 1 }, "Days", 0).title,
      "sales.xlsx",
    );
    assert.equal(
      sheetLoading({ title: "C:\\q3\\sales.xlsx", bytes: 1 }, "Days", 0).title,
      "sales.xlsx",
    );
  });

  test("a file that could not be measured is named without a size", () => {
    const loading = sheetLoading({ title: "sales.xlsx", bytes: null }, "Days", 1_000);
    assert.equal("bytes" in loading, false);
  });
});

describe("what the card says while an apply is recomputed", () => {
  const feet = {
    left: { title: "/data/mida.xlsx", bytes: 74_335_797 },
    right: { title: "midb.xlsx", bytes: null },
  };

  test("says it is applying, names both files by name, and the changes as its step", () => {
    const changed = [
      {
        said: "customer and 1 more: compared → ignored",
        every: ["customer: compared → ignored", "Column 3 (no name): compared → ignored"],
      },
      { said: "order_id: key → compared", every: ["order_id: key → compared"] },
    ];
    const pairing = applyPairing(feet, changed, 1_000, 0.4);
    assert.deepEqual(pairing, {
      heading: "Applying",
      left: { title: "mida.xlsx", bytes: 74_335_797 },
      right: { title: "midb.xlsx" },
      step: "customer and 1 more: compared → ignored · order_id: key → compared",
      hover:
        "customer: compared → ignored\nColumn 3 (no name): compared → ignored\norder_id: key → compared",
      since: 1_000,
      split: 0.4,
    });
    assert.deepEqual(pairCard(pairing), {
      heading: "Applying",
      files: ["mida.xlsx · 70.9 MB", "midb.xlsx"],
      step: "customer and 1 more: compared → ignored · order_id: key → compared",
      hover:
        "customer: compared → ignored\nColumn 3 (no name): compared → ignored\norder_id: key → compared",
    });
  });

  test("with the last key lost, says the consequence first, in its step and its hover", () => {
    const lost = "No key column: rows will pair by their content and order, not by a key.";
    const changed = [
      { said: "order_id: key → ignored", every: ["order_id: key → ignored"] },
      { said: lost, every: [lost], consequence: true as const },
      { said: "Left delimiter: , → ;", every: ["Left delimiter: , → ;"] },
    ];
    const pairing = applyPairing(feet, changed, 1_000, 0.4);
    assert.equal(pairing.step, `${lost} order_id: key → ignored · Left delimiter: , → ;`);
    assert.equal(pairing.hover, `${lost}\norder_id: key → ignored\nLeft delimiter: , → ;`);
  });

  test("with the changes not known, as in a view rebuilt mid-apply, says it is recomputing", () => {
    assert.equal(applyPairing(feet, [], 0, 0.5).step, "Recomputing the comparison");
  });
});

describe("what a pane's path field says", () => {
  test("a comparison's names its side, and says Enter compares", () => {
    assert.deepEqual(pathWords("left", false), {
      label: "Left file path",
      placeholder: "Type a path or browse for the left file",
      browse: "Browse for the left file",
      hint: "Enter to compare · Esc to cancel",
    });
    assert.equal(pathWords("right", false).label, "Right file path");
  });

  test("a viewer's names no side, since it has one, and says Enter opens", () => {
    assert.deepEqual(pathWords("left", true), {
      label: "File path",
      placeholder: "Type a path or browse for a file",
      browse: "Browse for a file",
      hint: "Enter to open · Esc to cancel",
    });
  });
});
