/**
 * What a screen reader is told about the grid: where a row and a cell stand in
 * the whole, what a row's header says, and what a pane's grid is called.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { COMPARISON, DECORATIONS, VIEWER, grid } from "./grid.ts";
import {
  colCount,
  differenceSaid,
  gridLabel,
  matchSaid,
  rowCount,
  rowHeader,
  rowHeading,
  rowIndex,
} from "./spoken.ts";

test("the header is the first row, and the grid's first row the second", () => {
  assert.equal(rowIndex(0), 2);
  assert.equal(rowIndex(499_999), 500_001);
});

test("the row count is every row the grid scrolls through, and the header", () => {
  assert.equal(rowCount(500_000), 500_001);
  assert.equal(rowCount(0), 1);
});

test("the column count is the file's columns, and the row header's", () => {
  assert.equal(colCount(25), 26);
});

/** A comparison whose rows are not numbered, which a grid can be drawn as. */
const UNNUMBERED = grid(["left", "right"], DECORATIONS);

test("a comparison's row header says the side's row number and the row's status", () => {
  assert.equal(rowHeader(COMPARISON, "changed", 1_234), "1,234, changed");
  assert.equal(rowHeader(COMPARISON, "unchanged", 0), "0, unchanged");
});

test("a comparison's row header on the side an orphan row is missing from says only its status", () => {
  assert.equal(rowHeader(COMPARISON, "added", null), "added");
  assert.equal(rowHeader(COMPARISON, "removed", null), "removed");
});

test("an unnumbered comparison's row header says the row's status, unchanged included", () => {
  assert.equal(rowHeader(UNNUMBERED, "changed", 4), "changed");
  assert.equal(rowHeader(UNNUMBERED, "added", 4), "added");
  assert.equal(rowHeader(UNNUMBERED, "removed", 4), "removed");
  assert.equal(rowHeader(UNNUMBERED, "unchanged", 4), "unchanged");
});

test("a viewer's row header says the row's number, and no status", () => {
  assert.equal(rowHeader(VIEWER, "unchanged", 1_234), "1,234");
  assert.equal(rowHeader(VIEWER, null, 0), "0");
});

/** A viewer with `captainGrid.rowNumbers` off: no column of numbers on screen. */
const UNNUMBERED_VIEWER = { ...VIEWER, numbered: false };

test("an unnumbered viewer's row header still says the row's number, which nothing else would", () => {
  assert.equal(rowHeader(UNNUMBERED_VIEWER, null, 1_234), "1,234");
});

test("the row headers' column is headed by what they say", () => {
  assert.equal(rowHeading(COMPARISON), "Row, Status");
  assert.equal(rowHeading(UNNUMBERED), "Status");
  assert.equal(rowHeading(VIEWER), "Row");
  assert.equal(rowHeading(UNNUMBERED_VIEWER), "Row");
});

test("a comparison's grid is named for its side, its file and the file's whole shape", () => {
  const file = {
    path: "data/q3/orders.xlsx",
    title: "/w/data/q3/orders.xlsx",
    bytes: 9,
  };
  assert.equal(
    gridLabel(COMPARISON, "left", file, 1_204, 25),
    "Left: orders.xlsx, 1,204 rows, 25 columns",
  );
  assert.equal(gridLabel(COMPARISON, "right", undefined, 1, 1), "Right, 1 row, 1 column");
});

test("a comparison's grid says its sheet where the path row names it", () => {
  const file = { path: "data/mida.xlsx", title: "/w/data/mida.xlsx", bytes: 9 };
  assert.equal(
    gridLabel(COMPARISON, "right", file, 2, 3, "data"),
    "Right: mida.xlsx, sheet data, 2 rows, 3 columns",
  );
});

test("a viewer's grid is named for its file alone, a Windows path included", () => {
  const file = {
    path: "C:\\data\\orders.csv",
    title: "C:\\data\\orders.csv",
    bytes: null,
  };
  assert.equal(gridLabel(VIEWER, "left", file, 3, 2), "orders.csv, 3 rows, 2 columns");
  assert.equal(gridLabel(VIEWER, "left", undefined, 3, 2), "3 rows, 2 columns");
});

test("a step to a difference says which of how many, its status, its row and its column", () => {
  assert.equal(
    differenceSaid(5, 7, "changed", { left: 11, right: 11 }, ["customer"]),
    "Difference 5 of 7, changed, row 11, customer",
  );
});

test("a difference names each file's row where the two number it differently", () => {
  assert.equal(
    differenceSaid(7, 7, "changed", { left: 15, right: 16 }, ["amount"]),
    "Difference 7 of 7, changed, row 15 left, row 16 right, amount",
  );
});

test("a row only one file has is named in that file alone, with no column", () => {
  assert.equal(
    differenceSaid(2, 7, "removed", { left: 5, right: null }, []),
    "Difference 2 of 7, removed, row 5 left",
  );
  assert.equal(
    differenceSaid(4, 7, "added", { left: null, right: 8 }, []),
    "Difference 4 of 7, added, row 8 right",
  );
});

test("a step to a filter match says the row, the column and the cell's text (ADR-0113)", () => {
  assert.equal(
    matchSaid(29, undefined, "customer", "Corvid Foods"),
    "Row 29, customer, Corvid Foods",
  );
  assert.equal(
    matchSaid(1_204, "right", "note", "via corvid"),
    "Row 1,204 right, note, via corvid",
  );
});

test("a step to a filter match in a row with no number says the column and the text", () => {
  assert.equal(matchSaid(null, undefined, "a", "x"), "a, x");
});

test("a difference in more columns names the first and counts the rest", () => {
  assert.equal(
    differenceSaid(3, 7, "changed", { left: 7, right: 6 }, ["customer", "amount"]),
    "Difference 3 of 7, changed, row 7 left, row 6 right, customer and 1 more column",
  );
  assert.equal(
    differenceSaid(1_204, 2_000, "changed", { left: 1_204, right: 1_204 }, ["a", "b", "c"]),
    "Difference 1,204 of 2,000, changed, row 1,204, a and 2 more columns",
  );
});
