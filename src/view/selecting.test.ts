/**
 * What a click on the grid does to the [[grid selection]], away from the DOM.
 *
 * The questions only this file can get wrong: *does a plain click start over*,
 * *does a Cmd-click add to both kinds at once* — the one place Captain Grid parts
 * from Data Wrangler, which keeps rows and columns apart — *what does a
 * Shift-click range hold*, when the grid only ever has a window of the rows
 * between its ends, and *does a cell clicked stay apart from rows and columns*
 * (ADR-0039).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  NOTHING,
  selectActiveColumns,
  selectActiveRows,
  blockEdges,
  extendColumns,
  extendRows,
  movingFrom,
  PLAIN,
  UNSORTED,
  clickCell,
  clickHeader,
  clickRow,
  copying,
  copyingRow,
  figuring,
  keptColumns,
  withoutColumns,
  nothingSelected,
  pickedCell,
  pickedColumn,
  activeColumn,
  pickedRow,
  keptUnder,
  oneRow,
  ringedCell,
  clickRight,
  enterGrid,
  firstKey,
  openGrid,
  menuColumn,
  markedNumber,
  markedHeader,
  pairedHeader,
  bandedRow,
} from "./selecting.ts";
import type { PaneSide } from "./grid.ts";
import type { CellAt, Click, GridSelection, RowAt } from "./selecting.ts";

const LEFT: PaneSide = "left";
const CMD: Click = { adding: true, extending: false };
const SHIFT: Click = { adding: false, extending: true };
const CMD_SHIFT: Click = { adding: true, extending: true };
const LAYOUT = ["order_id", "customer", "qty", "price", "ship_date"];
const BY_PRICE = '[{"column":"price","direction":"descending"}]';

/** A row while nothing is sorted: its sorted index is its alignment index. */
function at(row: number): RowAt {
  return { alignment: row, sorted: row };
}

function rowsIn(selected: GridSelection, among: RowAt[], order = UNSORTED): number[] {
  return among.filter((row) => pickedRow(selected, row, order)).map((row) => row.alignment);
}

const header = (selected: GridSelection, column: string, click: Click): GridSelection =>
  clickHeader(selected, column, click, LAYOUT);
const row = (
  selected: GridSelection,
  place: RowAt,
  click: Click,
  order = UNSORTED,
): GridSelection => clickRow(selected, place, click, order);
const cell = (
  selected: GridSelection,
  place: RowAt,
  column = "qty",
  side: PaneSide = LEFT,
  click: Click = PLAIN,
  order = UNSORTED,
): GridSelection => clickCell(selected, place, column, side, click, LAYOUT, order);

/** The cells of a grid selected, as "row:column", among the rows and the layout's columns. */
function cellsIn(
  selected: GridSelection,
  among: RowAt[],
  order = UNSORTED,
  side: PaneSide = LEFT,
): string[] {
  return among.flatMap((place) =>
    LAYOUT.filter((column) => pickedCell(selected, place, column, side, order)).map(
      (column) => `${place.alignment}:${column}`,
    ),
  );
}

/** Whether anything at all of a cell is selected: its row, its column, or itself. */
function marked(
  selected: GridSelection,
  place: RowAt,
  column: string,
  side: PaneSide = LEFT,
): boolean {
  return (
    pickedRow(selected, place, UNSORTED) ||
    pickedColumn(selected, column) ||
    pickedCell(selected, place, column, side, UNSORTED)
  );
}

describe("a plain click", () => {
  test("on a header selects that column and nothing else", () => {
    const before = row(header(NOTHING, "qty", PLAIN), at(4), CMD);
    const after = header(before, "price", PLAIN);
    assert.deepEqual([...after.columns], ["price"]);
    assert.deepEqual(rowsIn(after, [at(4)]), []);
  });

  test("on a row's number selects that row and nothing else", () => {
    const before = header(header(NOTHING, "qty", PLAIN), "price", CMD);
    const after = row(before, at(7), PLAIN);
    assert.deepEqual(rowsIn(after, [at(6), at(7), at(8)]), [7]);
    assert.equal(after.columns.size, 0);
  });

  test("on a cell selects that cell alone, not its row or its column", () => {
    const after = cell(NOTHING, at(7), "customer");
    assert.equal(pickedCell(after, at(7), "customer", LEFT, UNSORTED), true);
    assert.equal(pickedRow(after, at(7), UNSORTED), false);
    assert.equal(pickedColumn(after, "customer"), false);
    assert.equal(marked(after, at(7), "qty"), false);
    assert.equal(marked(after, at(6), "customer"), false);
  });

  test("on a cell rings that cell", () => {
    const after = cell(NOTHING, at(7), "customer");
    assert.equal(ringedCell(after, 7, "customer", LEFT), true);
    assert.equal(ringedCell(after, 7, "qty", LEFT), false);
  });

  test("on a cell forgets every row and column selected", () => {
    let before = header(header(NOTHING, "qty", PLAIN), "price", CMD);
    before = row(row(before, at(2), CMD), at(5), CMD);
    const after = cell(before, at(3), "customer");
    assert.equal(after.columns.size, 0);
    assert.deepEqual(rowsIn(after, [at(2), at(3), at(5)]), []);
  });

  test("on a cell forgets where a range of rows or columns would start", () => {
    const before = header(row(NOTHING, at(2), PLAIN), "qty", CMD);
    const after = cell(before, at(9), "customer");
    assert.deepEqual(rowsIn(row(after, at(4), SHIFT), [at(2), at(3), at(4)]), [4]);
    assert.deepEqual([...header(after, "price", SHIFT).columns], ["price"]);
  });

  test("on a row's number or a header forgets the cell selected", () => {
    const one = cell(NOTHING, at(4), "qty");
    for (const after of [row(one, at(4), PLAIN), header(one, "qty", PLAIN)]) {
      assert.equal(pickedCell(after, at(4), "qty", LEFT, UNSORTED), false);
      assert.equal(ringedCell(after, 4, "qty", LEFT), false);
    }
  });
});

describe("a Cmd-click", () => {
  test("adds columns and rows together", () => {
    let selected = header(NOTHING, "qty", CMD);
    selected = header(selected, "price", CMD);
    selected = row(selected, at(2), CMD);
    selected = row(selected, at(5), CMD);
    assert.deepEqual([...selected.columns].sort(), ["price", "qty"]);
    assert.deepEqual(rowsIn(selected, [at(1), at(2), at(3), at(5)]), [2, 5]);
  });

  test("on a selected column takes it back out", () => {
    assert.equal(header(header(NOTHING, "qty", CMD), "qty", CMD).columns.size, 0);
  });

  test("on a selected row takes it back out", () => {
    let selected = row(NOTHING, at(2), CMD);
    selected = row(selected, at(5), CMD);
    selected = row(selected, at(2), CMD);
    assert.deepEqual(rowsIn(selected, [at(2), at(5)]), [5]);
  });

  test("on a row's number or a header forgets the cell selected, as a plain click does", () => {
    const one = cell(NOTHING, at(2), "qty");
    for (const after of [row(one, at(5), CMD), header(one, "price", CMD)]) {
      assert.equal(pickedCell(after, at(2), "qty", LEFT, UNSORTED), false);
      assert.equal(ringedCell(after, 2, "qty", LEFT), false);
    }
  });

  test("on a cell is a plain click", () => {
    const before = header(row(NOTHING, at(2), PLAIN), "qty", CMD);
    const after = cell(cell(before, at(4), "qty"), at(6), "price", LEFT, CMD);
    assert.equal(marked(after, at(4), "qty"), false);
    assert.equal(marked(after, at(2), "customer"), false);
    assert.equal(pickedCell(after, at(6), "price", LEFT, UNSORTED), true);
  });

  test("never changes the selection it was handed", () => {
    const one = header(NOTHING, "qty", CMD);
    header(one, "price", CMD);
    row(one, at(1), CMD);
    assert.deepEqual([...one.columns], ["qty"]);
    assert.equal(one.rows.length, 0);
  });
});

describe("a Shift-click on a header", () => {
  test("selects every column between it and the last header clicked, in the layout's order", () => {
    const selected = header(header(NOTHING, "price", PLAIN), "customer", SHIFT);
    assert.deepEqual([...selected.columns], ["customer", "qty", "price"]);
  });

  test("starts over, as a plain click does", () => {
    const before = row(header(NOTHING, "order_id", CMD), at(3), CMD);
    const selected = header(header(before, "qty", CMD), "ship_date", SHIFT);
    assert.deepEqual([...selected.columns], ["qty", "price", "ship_date"]);
    assert.deepEqual(rowsIn(selected, [at(3)]), []);
  });

  test("keeps where it started, so a second one re-draws the range from the same end", () => {
    let selected = header(NOTHING, "qty", PLAIN);
    selected = header(selected, "ship_date", SHIFT);
    selected = header(selected, "customer", SHIFT);
    assert.deepEqual([...selected.columns], ["customer", "qty"]);
  });

  test("with Cmd adds the range to what is selected", () => {
    let selected = row(header(NOTHING, "order_id", PLAIN), at(3), CMD);
    selected = header(selected, "qty", CMD);
    selected = header(selected, "ship_date", CMD_SHIFT);
    assert.deepEqual([...selected.columns].sort(), ["order_id", "price", "qty", "ship_date"]);
    assert.deepEqual(rowsIn(selected, [at(3)]), [3]);
  });

  test("with nothing clicked before is a plain click", () => {
    assert.deepEqual([...header(NOTHING, "qty", SHIFT).columns], ["qty"]);
  });

  test("from a column no longer drawn is a plain click", () => {
    const selected = clickHeader(header(NOTHING, "gone", PLAIN), "qty", SHIFT, LAYOUT);
    assert.deepEqual([...selected.columns], ["qty"]);
  });
});

describe("a Shift-click on a row", () => {
  const rows = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(at);

  test("selects every row between it and the last row clicked, either way up", () => {
    const down = row(row(NOTHING, at(2), PLAIN), at(5), SHIFT);
    const up = row(row(NOTHING, at(5), PLAIN), at(2), SHIFT);
    assert.deepEqual(rowsIn(down, rows), [2, 3, 4, 5]);
    assert.deepEqual(rowsIn(up, rows), [2, 3, 4, 5]);
  });

  test("holds the range as its two ends, so a million rows cost what two do", () => {
    const selected = row(row(NOTHING, at(0), PLAIN), at(1_000_000), SHIFT);
    assert.equal(pickedRow(selected, at(654_321), UNSORTED), true);
    assert.equal(selected.rows.length, 1);
  });

  test("starts over, and a second one re-draws the range from the same end", () => {
    let selected = header(row(NOTHING, at(4), PLAIN), "qty", CMD);
    selected = row(selected, at(7), SHIFT);
    selected = row(selected, at(2), SHIFT);
    assert.deepEqual(rowsIn(selected, rows), [2, 3, 4]);
    assert.equal(selected.columns.size, 0);
  });

  test("with Cmd adds the range to what is selected", () => {
    let selected = header(row(NOTHING, at(0), PLAIN), "qty", CMD);
    selected = row(selected, at(4), CMD);
    selected = row(selected, at(6), CMD_SHIFT);
    assert.deepEqual(rowsIn(selected, rows), [0, 4, 5, 6]);
    assert.deepEqual([...selected.columns], ["qty"]);
  });

  test("with nothing clicked before is a plain click", () => {
    assert.deepEqual(rowsIn(row(NOTHING, at(3), SHIFT), rows), [3]);
  });

  test("leaves a gap where a Cmd-click takes a row back out of it", () => {
    let selected = row(row(NOTHING, at(2), PLAIN), at(6), SHIFT);
    selected = row(selected, at(4), CMD);
    assert.deepEqual(rowsIn(selected, rows), [2, 3, 5, 6]);
  });

  test("takes in the rows a lens hides between its ends, since it is a range of the order", () => {
    // Under the differences lens rows 3 to 5 sit in a collapsed run: opening it
    // shows them selected, as they are between the two rows the user chose.
    const selected = row(row(NOTHING, at(2), PLAIN), at(6), SHIFT);
    assert.equal(pickedRow(selected, at(4), UNSORTED), true);
  });
});

describe("a Shift-click on a cell", () => {
  const rows = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(at);

  test("selects the block with the two cells at opposite corners, either way round", () => {
    const down = cell(cell(NOTHING, at(2), "customer"), at(4), "price", LEFT, SHIFT);
    const up = cell(cell(NOTHING, at(4), "price"), at(2), "customer", LEFT, SHIFT);
    const block = [2, 3, 4].flatMap((place) =>
      ["customer", "qty", "price"].map((column) => `${place}:${column}`),
    );
    assert.deepEqual(cellsIn(down, rows), block);
    assert.deepEqual(cellsIn(up, rows), block);
  });

  test("keeps the ring on the cell the block was started from", () => {
    const selected = cell(cell(NOTHING, at(2), "customer"), at(4), "price", LEFT, SHIFT);
    assert.equal(ringedCell(selected, 2, "customer", LEFT), true);
    assert.equal(ringedCell(selected, 4, "price", LEFT), false);
  });

  test("a second time re-draws the block from the same corner", () => {
    let selected = cell(NOTHING, at(4), "qty");
    selected = cell(selected, at(7), "ship_date", LEFT, SHIFT);
    selected = cell(selected, at(3), "customer", LEFT, SHIFT);
    assert.deepEqual(cellsIn(selected, rows), ["3:customer", "3:qty", "4:customer", "4:qty"]);
    assert.equal(ringedCell(selected, 4, "qty", LEFT), true);
  });

  test("with Cmd too is a Shift-click, since only one block is ever selected", () => {
    const selected = cell(cell(NOTHING, at(2), "qty"), at(3), "price", LEFT, CMD_SHIFT);
    assert.deepEqual(cellsIn(selected, rows), ["2:qty", "2:price", "3:qty", "3:price"]);
  });

  test("holds the rows as two ends, so a million rows cost what two do", () => {
    const selected = cell(cell(NOTHING, at(0), "qty"), at(1_000_000), "qty", LEFT, SHIFT);
    assert.equal(pickedCell(selected, at(654_321), "qty", LEFT, UNSORTED), true);
  });

  test("takes in the rows a lens hides between its ends", () => {
    // Under the differences lens rows 3 to 5 sit in a collapsed run.
    const selected = cell(cell(NOTHING, at(2), "qty"), at(6), "qty", LEFT, SHIFT);
    assert.equal(pickedCell(selected, at(4), "qty", LEFT, UNSORTED), true);
  });

  test("in the other pane selects that cell alone, and starts there", () => {
    let selected = cell(cell(NOTHING, at(2), "qty"), at(4), "price", "right", SHIFT);
    assert.deepEqual(cellsIn(selected, rows), []);
    assert.deepEqual(cellsIn(selected, rows, UNSORTED, "right"), ["4:price"]);
    assert.equal(ringedCell(selected, 4, "price", "right"), true);
    selected = cell(selected, at(5), "ship_date", "right", SHIFT);
    assert.deepEqual(cellsIn(selected, rows, UNSORTED, "right"), [
      "4:price",
      "4:ship_date",
      "5:price",
      "5:ship_date",
    ]);
  });

  test("with no cell clicked before is a plain click, even after a row's number or a header", () => {
    for (const before of [
      NOTHING,
      row(NOTHING, at(2), PLAIN),
      header(NOTHING, "customer", PLAIN),
    ]) {
      const selected = cell(before, at(4), "price", LEFT, SHIFT);
      assert.deepEqual(cellsIn(selected, rows), ["4:price"]);
      assert.deepEqual(rowsIn(selected, rows), []);
      assert.equal(selected.columns.size, 0);
    }
  });

  test("leaves a row's number or a header with only a cell before it a plain click", () => {
    const one = cell(NOTHING, at(2), "customer");
    assert.deepEqual(rowsIn(row(one, at(5), SHIFT), rows), [5]);
    assert.deepEqual([...header(one, "price", SHIFT).columns], ["price"]);
  });

  test("takes its columns in the order drawn when it is made", () => {
    const drawn = ["price", "order_id", "qty", "customer", "ship_date"];
    const start = clickCell(NOTHING, at(1), "order_id", LEFT, PLAIN, drawn, UNSORTED);
    const selected = clickCell(start, at(1), "customer", LEFT, SHIFT, drawn, UNSORTED);
    // Read back in LAYOUT's order: order_id, customer, qty — not price or ship_date.
    assert.deepEqual(cellsIn(selected, rows), ["1:order_id", "1:customer", "1:qty"]);
  });

  test("from a column no longer drawn is a plain click", () => {
    const selected = cell(cell(NOTHING, at(1), "gone"), at(3), "qty", LEFT, SHIFT);
    assert.deepEqual(cellsIn(selected, rows), ["3:qty"]);
  });

  test("is something for Escape to clear", () => {
    assert.equal(
      nothingSelected(cell(cell(NOTHING, at(1), "qty"), at(3), "price", LEFT, SHIFT)),
      false,
    );
  });

  test("draws the block's edge round its outside", () => {
    const selected = cell(cell(NOTHING, at(2), "customer"), at(4), "price", LEFT, SHIFT);
    const edges = (place: number, column: string): string[] =>
      blockEdges(selected, at(place), column, LEFT, UNSORTED);
    assert.deepEqual(edges(2, "customer"), ["top", "left"]);
    assert.deepEqual(edges(3, "qty"), []);
    assert.deepEqual(edges(4, "price"), ["bottom", "right"]);
    assert.deepEqual(edges(3, "price"), ["right"]);
    assert.deepEqual(edges(5, "price"), []);
    assert.deepEqual(blockEdges(selected, at(3), "customer", "right", UNSORTED), []);
  });
});

describe("a block of cells made under a sort", () => {
  // Sorted by price, the rows stand in this order: alignment 7, 2, 9, 4.
  const sorted: RowAt[] = [
    { alignment: 7, sorted: 0 },
    { alignment: 2, sorted: 1 },
    { alignment: 9, sorted: 2 },
    { alignment: 4, sorted: 3 },
  ];

  test("is the rows between its corners in that order, not in the file's", () => {
    const start = cell(NOTHING, sorted[0], "qty", LEFT, PLAIN, BY_PRICE);
    const selected = cell(start, sorted[2], "qty", LEFT, SHIFT, BY_PRICE);
    assert.deepEqual(cellsIn(selected, sorted, BY_PRICE), ["7:qty", "2:qty", "9:qty"]);
  });

  test("goes when the sort changes", () => {
    const start = cell(NOTHING, sorted[0], "qty", LEFT, PLAIN, BY_PRICE);
    const selected = keptUnder(cell(start, sorted[2], "qty", LEFT, SHIFT, BY_PRICE), UNSORTED);
    assert.deepEqual(cellsIn(selected, [2, 4, 7, 9].map(at)), []);
    assert.equal(nothingSelected(selected), true);
  });

  test("made while nothing was sorted survives a sort, since it is held by alignment", () => {
    const selected = keptUnder(
      cell(cell(NOTHING, at(2), "qty"), at(4), "qty", LEFT, SHIFT),
      BY_PRICE,
    );
    assert.deepEqual(cellsIn(selected, sorted, BY_PRICE), ["2:qty", "4:qty"]);
  });

  test("is re-drawn from its first cell once the sort is taken off, in the file's order", () => {
    const start = cell(NOTHING, sorted[0], "qty", LEFT, PLAIN, BY_PRICE);
    const selected = cell(keptUnder(start, UNSORTED), at(9), "qty", LEFT, SHIFT);
    assert.deepEqual(cellsIn(selected, [6, 7, 8, 9, 10].map(at)), ["7:qty", "8:qty", "9:qty"]);
    assert.equal(ringedCell(selected, 7, "qty", LEFT), true);
  });

  test("cannot be drawn from a cell clicked under another sort, and is a plain click", () => {
    const selected = cell(
      keptUnder(cell(NOTHING, at(2), "qty"), BY_PRICE),
      sorted[3],
      "qty",
      LEFT,
      SHIFT,
      BY_PRICE,
    );
    assert.deepEqual(cellsIn(selected, sorted, BY_PRICE), ["4:qty"]);
  });
});

describe("a range made under a sort", () => {
  // Sorted by price, the rows stand in this order: alignment 7, 2, 9, 4.
  const sorted: RowAt[] = [
    { alignment: 7, sorted: 0 },
    { alignment: 2, sorted: 1 },
    { alignment: 9, sorted: 2 },
    { alignment: 4, sorted: 3 },
  ];

  test("is the rows between its ends in that order, not in the file's", () => {
    const selected = row(row(NOTHING, sorted[0], PLAIN, BY_PRICE), sorted[2], SHIFT, BY_PRICE);
    assert.deepEqual(rowsIn(selected, sorted, BY_PRICE), [7, 2, 9]);
  });

  test("goes when the sort changes, and the rows clicked one by one stay", () => {
    let selected = row(row(NOTHING, sorted[0], PLAIN, BY_PRICE), sorted[2], SHIFT, BY_PRICE);
    selected = row(selected, sorted[3], CMD, BY_PRICE);
    selected = keptUnder(selected, UNSORTED);
    assert.deepEqual(rowsIn(selected, [2, 4, 7, 9].map(at)), [4]);
  });

  test("made while nothing was sorted survives a sort, since it is held by alignment", () => {
    let selected = row(row(NOTHING, at(2), PLAIN), at(4), SHIFT);
    selected = keptUnder(selected, BY_PRICE);
    assert.deepEqual(rowsIn(selected, sorted, BY_PRICE), [2, 4]);
  });

  test("cannot be drawn from a row clicked under another sort, and is a plain click", () => {
    let selected = row(NOTHING, at(2), PLAIN);
    selected = keptUnder(selected, BY_PRICE);
    selected = row(selected, sorted[3], SHIFT, BY_PRICE);
    assert.deepEqual(rowsIn(selected, sorted, BY_PRICE), [4]);
  });
});

describe("reading it back", () => {
  const selected = header(row(NOTHING, at(4), PLAIN), "price", CMD);
  const right = cell(NOTHING, at(4), "qty", "right");

  test("says which columns are selected", () => {
    assert.equal(pickedColumn(selected, "price"), true);
    assert.equal(pickedColumn(selected, "qty"), false);
  });

  test("is nothing only once nothing at all is held", () => {
    assert.equal(nothingSelected(NOTHING), true);
    assert.equal(nothingSelected(selected), false);
    assert.equal(nothingSelected(right), false);
    assert.equal(nothingSelected(header(header(NOTHING, "qty", CMD), "qty", CMD)), true);
  });

  test("selects and rings the cell on the side it was clicked and no other", () => {
    assert.equal(pickedCell(right, at(4), "qty", "right", UNSORTED), true);
    assert.equal(pickedCell(right, at(4), "qty", LEFT, UNSORTED), false);
    assert.equal(pickedCell(right, at(4), "price", "right", UNSORTED), false);
    assert.equal(ringedCell(right, 4, "qty", "right"), true);
    assert.equal(ringedCell(right, 4, "qty", LEFT), false);
  });
});

describe("one row selected", () => {
  test("is a row's number clicked, in no pane the selection knows", () => {
    assert.deepEqual(oneRow(row(NOTHING, at(4), PLAIN)), {
      alignment: 4,
      side: undefined,
    });
  });

  test("is one cell clicked, or a block in one row, in that cell's pane", () => {
    assert.deepEqual(oneRow(cell(NOTHING, at(4), "qty", "right")), {
      alignment: 4,
      side: "right",
    });
    const block = cell(cell(NOTHING, at(4), "qty"), at(4), "price", LEFT, SHIFT);
    assert.deepEqual(oneRow(block), { alignment: 4, side: LEFT });
  });

  test("is a cell's row, as a double-click selects it, in that cell's pane", () => {
    const selected = selectActiveRows(cell(NOTHING, at(4), "qty", "right"), UNSORTED);
    assert.deepEqual(oneRow(selected), { alignment: 4, side: "right" });
  });

  test("is the row left when a Cmd-click takes the other out", () => {
    const selected = row(row(row(NOTHING, at(2), PLAIN), at(3), CMD), at(3), CMD);
    assert.deepEqual(oneRow(selected), { alignment: 2, side: undefined });
  });

  test("is a row under a sort, by its alignment index", () => {
    const place = { alignment: 7, sorted: 0 };
    const selected = row(row(NOTHING, place, PLAIN, BY_PRICE), place, SHIFT, BY_PRICE);
    assert.deepEqual(oneRow(selected), { alignment: 7, side: undefined });
  });

  test("is nothing for two rows, a column, a block over two rows, or nothing", () => {
    assert.equal(oneRow(NOTHING), undefined);
    assert.equal(oneRow(row(row(NOTHING, at(2), PLAIN), at(3), SHIFT)), undefined);
    assert.equal(oneRow(row(row(NOTHING, at(2), PLAIN), at(5), CMD)), undefined);
    assert.equal(oneRow(header(row(NOTHING, at(2), PLAIN), "qty", CMD)), undefined);
    assert.equal(oneRow(cell(cell(NOTHING, at(2)), at(3), "qty", LEFT, SHIFT)), undefined);
    assert.equal(oneRow(header(NOTHING, "qty", PLAIN)), undefined);
  });
});

describe("a cell selected", () => {
  // Sorted by price, the rows stand in this order: alignment 7, 2, 9, 4.
  const sorted: RowAt[] = [
    { alignment: 7, sorted: 0 },
    { alignment: 2, sorted: 1 },
    { alignment: 9, sorted: 2 },
    { alignment: 4, sorted: 3 },
  ];

  test("while nothing is sorted stays selected under a sort, where its row has moved", () => {
    const selected = keptUnder(cell(NOTHING, at(9), "price"), BY_PRICE);
    assert.equal(pickedCell(selected, sorted[2], "price", LEFT, BY_PRICE), true);
    assert.equal(pickedCell(selected, sorted[1], "price", LEFT, BY_PRICE), false);
    assert.equal(ringedCell(selected, 9, "price", LEFT), true);
  });

  test("under a sort stays selected once the sort is taken off", () => {
    const selected = keptUnder(cell(NOTHING, sorted[3], "price", LEFT, PLAIN, BY_PRICE), UNSORTED);
    assert.equal(pickedCell(selected, at(4), "price", LEFT, UNSORTED), true);
  });
});

describe("a right-click", () => {
  const block = cell(cell(NOTHING, at(2), "customer"), at(4), "price", LEFT, SHIFT);

  test("on a cell outside the selection selects that cell, as a click does", () => {
    const selected = clickRight(
      block,
      { kind: "cell", at: at(7), column: "qty", side: LEFT },
      LAYOUT,
      UNSORTED,
    );
    assert.deepEqual(selected, cell(block, at(7), "qty"));
  });

  test("on a cell inside the block keeps the block and its active cell", () => {
    const pointed = { kind: "cell", at: at(3), column: "qty", side: LEFT } as const;
    assert.equal(clickRight(block, pointed, LAYOUT, UNSORTED), block);
  });

  test("on the same cell in the other pane selects it, since a block is in one pane", () => {
    const pointed = { kind: "cell", at: at(3), column: "qty", side: "right" } as const;
    assert.deepEqual(
      clickRight(block, pointed, LAYOUT, UNSORTED),
      cell(block, at(3), "qty", "right"),
    );
  });

  test("on a cell of a selected row or column keeps the selection", () => {
    const rows = row(NOTHING, at(5), PLAIN);
    const onRow = { kind: "cell", at: at(5), column: "qty", side: LEFT } as const;
    assert.equal(clickRight(rows, onRow, LAYOUT, UNSORTED), rows);
    const columns = header(NOTHING, "price", PLAIN);
    const onColumn = { kind: "cell", at: at(9), column: "price", side: LEFT } as const;
    assert.equal(clickRight(columns, onColumn, LAYOUT, UNSORTED), columns);
  });

  test("on a row's number keeps the rows selected, and selects a row outside them", () => {
    const rows = row(row(NOTHING, at(1), PLAIN), at(3), SHIFT);
    assert.equal(clickRight(rows, { kind: "row", at: at(2) }, LAYOUT, UNSORTED), rows);
    assert.deepEqual(
      clickRight(rows, { kind: "row", at: at(8) }, LAYOUT, UNSORTED),
      row(rows, at(8), PLAIN),
    );
  });

  test("on a row's number inside a block of cells selects the row: the block holds no whole row", () => {
    assert.deepEqual(
      clickRight(block, { kind: "row", at: at(3) }, LAYOUT, UNSORTED),
      row(block, at(3), PLAIN),
    );
  });

  test("on a header keeps the columns selected, and selects a column outside them", () => {
    const columns = header(header(NOTHING, "qty", PLAIN), "price", CMD);
    assert.equal(clickRight(columns, { kind: "header", column: "qty" }, LAYOUT, UNSORTED), columns);
    assert.deepEqual(
      clickRight(columns, { kind: "header", column: "customer" }, LAYOUT, UNSORTED),
      header(columns, "customer", PLAIN),
    );
  });
});

describe("a re-read", () => {
  test("keeps the columns the new layout still has and drops every row and where a range would start", () => {
    let selected = header(row(NOTHING, at(4), PLAIN), "qty", CMD);
    selected = header(selected, "gone", CMD);
    const kept = keptColumns(selected, ["qty", "price"]);
    assert.deepEqual([...kept.columns], ["qty"]);
    assert.deepEqual(rowsIn(kept, [at(4)]), []);
    // No row to draw a range from: a Shift-click after it is a plain click.
    assert.deepEqual(rowsIn(row(kept, at(6), SHIFT), [at(4), at(5), at(6)]), [6]);
  });

  test("drops a block of cells", () => {
    const block = cell(cell(NOTHING, at(2), "qty"), at(4), "price", LEFT, SHIFT);
    const kept = keptColumns(block, ["qty", "price"]);
    assert.deepEqual(cellsIn(kept, [2, 3, 4].map(at)), []);
    // No cell to draw a block from: a Shift-click after it is a plain click.
    assert.deepEqual(cellsIn(cell(kept, at(3), "qty", LEFT, SHIFT), [2, 3, 4].map(at)), ["3:qty"]);
  });

  test("drops the cell selected", () => {
    const kept = keptColumns(cell(NOTHING, at(4), "qty"), ["qty", "price"]);
    assert.equal(pickedCell(kept, at(4), "qty", LEFT, UNSORTED), false);
    assert.equal(ringedCell(kept, 4, "qty", LEFT), false);
    assert.equal(nothingSelected(kept), true);
  });
});

describe("columns hidden", () => {
  test("leave the selection, and the rows and the other columns stay", () => {
    const selected = header(header(row(NOTHING, at(4), PLAIN), "qty", CMD), "ship_date", CMD_SHIFT);

    const kept = withoutColumns(selected, ["qty", "price"]);

    assert.deepEqual([...kept.columns], ["ship_date"]);
    assert.deepEqual(rowsIn(kept, [at(4)]), [4]);
    assert.equal(menuColumn(kept), "ship_date");
  });

  test("that are the start of a range of columns take the start with them", () => {
    const selected = header(header(NOTHING, "qty", PLAIN), "price", SHIFT);

    const kept = withoutColumns(selected, ["qty"]);

    // No column to draw a range from: a Shift-click after it is a plain click.
    assert.deepEqual([...header(kept, "ship_date", SHIFT).columns], ["ship_date"]);
  });
});

describe("the keyboard", () => {
  const rows = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(at);

  test("moves from the cell clicked, which is the active cell", () => {
    assert.deepEqual(movingFrom(cell(NOTHING, at(3), "qty"), false, "rows"), {
      kind: "cell",
      at: at(3),
      column: "qty",
      side: LEFT,
    });
  });

  test("moves from where a block started, and grows it from its far corner", () => {
    const block = cell(cell(NOTHING, at(3), "qty"), at(5), "price", LEFT, SHIFT);
    assert.deepEqual(movingFrom(block, false, "rows"), {
      kind: "cell",
      at: at(3),
      column: "qty",
      side: LEFT,
    });
    assert.deepEqual(movingFrom(block, true, "rows"), {
      kind: "cell",
      at: at(5),
      column: "price",
      side: LEFT,
    });
  });

  test("grows a block one more step from its far corner, keeping the ring where it started", () => {
    // Shift+Down from a block of 3:qty to 5:price is a Shift-click on 6:price.
    const block = cell(cell(NOTHING, at(3), "qty"), at(5), "price", LEFT, SHIFT);
    const grown = cell(block, at(6), "price", LEFT, SHIFT);
    assert.deepEqual(movingFrom(grown, true, "rows"), {
      kind: "cell",
      at: at(6),
      column: "price",
      side: LEFT,
    });
    assert.deepEqual(cellsIn(grown, rows).length, 8);
    assert.equal(ringedCell(grown, 3, "qty", LEFT), true);
  });

  test("has nowhere to move from after a click on a row's number or a header", () => {
    const one = cell(NOTHING, at(3), "qty");
    assert.equal(movingFrom(row(one, at(4), PLAIN), false, "rows"), undefined);
    assert.equal(movingFrom(header(one, "price", PLAIN), false, "rows"), undefined);
    assert.equal(movingFrom(row(row(one, at(4), PLAIN), at(5), CMD), false, "rows"), undefined);
    assert.equal(
      movingFrom(header(header(one, "qty", PLAIN), "price", CMD), false, "rows"),
      undefined,
    );
    assert.equal(ringedCell(row(one, at(4), PLAIN), 3, "qty", LEFT), false);
  });

  test("with Shift grows a range of rows clicked by their numbers from its far end", () => {
    const range = row(row(NOTHING, at(2), PLAIN), at(4), SHIFT);
    assert.deepEqual(movingFrom(range, true, "rows"), {
      kind: "rows",
      at: at(4),
    });
    const grown = extendRows(range, at(5), UNSORTED);
    assert.deepEqual(rowsIn(grown, rows), [2, 3, 4, 5]);
    assert.deepEqual(movingFrom(grown, true, "rows"), {
      kind: "rows",
      at: at(5),
    });
  });

  test("with Shift grows a range of columns clicked by their headers from its far end", () => {
    const range = header(header(NOTHING, "qty", PLAIN), "price", SHIFT);
    assert.deepEqual(movingFrom(range, true, "columns"), {
      kind: "columns",
      column: "price",
    });
    const grown = extendColumns(range, "ship_date", LAYOUT);
    assert.deepEqual([...grown.columns], ["qty", "price", "ship_date"]);
    assert.deepEqual(movingFrom(grown, true, "columns"), {
      kind: "columns",
      column: "ship_date",
    });
  });

  test("with Shift shrinks a range of columns, and past its start grows it the other way", () => {
    const range = header(header(NOTHING, "qty", PLAIN), "price", SHIFT);
    assert.deepEqual([...extendColumns(range, "qty", LAYOUT).columns], ["qty"]);
    assert.deepEqual([...extendColumns(range, "customer", LAYOUT).columns], ["customer", "qty"]);
  });

  test("with Shift grows the rows up and down and the columns left and right", () => {
    const both = header(row(row(NOTHING, at(2), PLAIN), at(3), SHIFT), "qty", CMD);
    assert.deepEqual(movingFrom(both, true, "rows"), {
      kind: "rows",
      at: at(3),
    });
    assert.deepEqual(movingFrom(both, true, "columns"), {
      kind: "columns",
      column: "qty",
    });
    const down = extendRows(both, at(4), UNSORTED);
    assert.deepEqual(rowsIn(down, rows), [2, 3, 4]);
    assert.deepEqual([...down.columns], ["qty"]);
    const right = extendColumns(down, "price", LAYOUT);
    assert.deepEqual(rowsIn(right, rows), [2, 3, 4]);
    assert.deepEqual([...right.columns], ["qty", "price"]);
  });

  test("with Shift across a range, grows nothing", () => {
    const columns = header(NOTHING, "qty", PLAIN);
    assert.deepEqual(movingFrom(columns, true, "rows"), {
      kind: "columns",
      column: "qty",
    });
    const rows = row(NOTHING, at(2), PLAIN);
    assert.deepEqual(movingFrom(rows, true, "columns"), {
      kind: "rows",
      at: at(2),
    });
  });

  describe("Shift+Space", () => {
    test("selects the active cell's row and keeps the cell active and ringed", () => {
      const selected = selectActiveRows(cell(NOTHING, at(3), "qty"), UNSORTED);
      assert.deepEqual(rowsIn(selected, rows), [3]);
      assert.deepEqual(cellsIn(selected, rows), []);
      assert.equal(ringedCell(selected, 3, "qty", LEFT), true);
      assert.deepEqual(movingFrom(selected, false, "rows"), {
        kind: "cell",
        at: at(3),
        column: "qty",
        side: LEFT,
      });
    });

    test("selects every row of a block", () => {
      const block = cell(cell(NOTHING, at(5), "qty"), at(3), "price", LEFT, SHIFT);
      assert.deepEqual(rowsIn(selectActiveRows(block, UNSORTED), rows), [3, 4, 5]);
    });

    test("leaves Shift+Down to grow the rows, with the cell still active", () => {
      let selected = selectActiveRows(cell(NOTHING, at(3), "qty"), UNSORTED);
      assert.deepEqual(movingFrom(selected, true, "rows"), {
        kind: "rows",
        at: at(3),
      });
      selected = extendRows(selected, at(4), UNSORTED);
      selected = extendRows(selected, at(5), UNSORTED);
      assert.deepEqual(rowsIn(selected, rows), [3, 4, 5]);
      assert.equal(ringedCell(selected, 3, "qty", LEFT), true);
      assert.deepEqual(movingFrom(selected, false, "rows"), {
        kind: "cell",
        at: at(3),
        column: "qty",
        side: LEFT,
      });
    });

    test("then an arrow selects the cell it moves to, alone", () => {
      const selected = cell(selectActiveRows(cell(NOTHING, at(3), "qty"), UNSORTED), at(4), "qty");
      assert.deepEqual(rowsIn(selected, rows), []);
      assert.deepEqual(cellsIn(selected, rows), ["4:qty"]);
    });

    test("with nothing active changes nothing", () => {
      const selected = row(NOTHING, at(2), PLAIN);
      assert.equal(selectActiveRows(selected, UNSORTED), selected);
      assert.equal(selectActiveColumns(selected), selected);
    });
  });

  describe("Ctrl+Space", () => {
    test("selects the active cell's column and keeps the cell active and ringed", () => {
      const selected = selectActiveColumns(cell(NOTHING, at(3), "qty"));
      assert.deepEqual([...selected.columns], ["qty"]);
      assert.deepEqual(cellsIn(selected, rows), []);
      assert.equal(ringedCell(selected, 3, "qty", LEFT), true);
      assert.deepEqual(movingFrom(selected, false, "rows"), {
        kind: "cell",
        at: at(3),
        column: "qty",
        side: LEFT,
      });
    });

    test("selects every column of a block, and a Shift-click on a header ranges from its first", () => {
      const block = cell(cell(NOTHING, at(3), "customer"), at(5), "price", LEFT, SHIFT);
      const selected = selectActiveColumns(block);
      assert.deepEqual([...selected.columns], ["customer", "qty", "price"]);
      assert.deepEqual([...header(selected, "order_id", SHIFT).columns], ["order_id", "customer"]);
    });

    test("leaves Shift+Right to grow the columns, with the cell still active", () => {
      let selected = selectActiveColumns(cell(NOTHING, at(3), "qty"));
      assert.deepEqual(movingFrom(selected, true, "columns"), {
        kind: "columns",
        column: "qty",
      });
      selected = extendColumns(selected, "price", LAYOUT);
      selected = extendColumns(selected, "ship_date", LAYOUT);
      assert.deepEqual([...selected.columns], ["qty", "price", "ship_date"]);
      assert.equal(ringedCell(selected, 3, "qty", LEFT), true);
      assert.deepEqual(movingFrom(selected, false, "columns"), {
        kind: "cell",
        at: at(3),
        column: "qty",
        side: LEFT,
      });
    });

    test("grows the columns of a block from the block's far corner", () => {
      const block = cell(cell(NOTHING, at(3), "price"), at(5), "customer", LEFT, SHIFT);
      const selected = selectActiveColumns(block);
      assert.deepEqual(movingFrom(selected, true, "columns"), {
        kind: "columns",
        column: "customer",
      });
      const shrunk = extendColumns(selected, "qty", LAYOUT);
      assert.deepEqual([...shrunk.columns], ["qty", "price"]);
    });
  });

  test("keeps where a range of columns ends over a re-read", () => {
    const range = header(header(NOTHING, "qty", PLAIN), "price", SHIFT);
    assert.deepEqual(movingFrom(keptColumns(range, LAYOUT), true, "columns"), {
      kind: "columns",
      column: "price",
    });
  });

  test("loses its active cell along with everything else", () => {
    const one = selectActiveRows(cell(NOTHING, at(3), "qty"), UNSORTED);
    assert.equal(movingFrom(keptColumns(one, LAYOUT), false, "rows"), undefined);
    const start = cell(NOTHING, { alignment: 7, sorted: 0 }, "qty", LEFT, PLAIN, BY_PRICE);
    const block = cell(start, { alignment: 2, sorted: 1 }, "qty", LEFT, SHIFT, BY_PRICE);
    assert.equal(movingFrom(keptUnder(block, UNSORTED), false, "rows"), undefined);
    assert.equal(ringedCell(keptUnder(block, UNSORTED), 7, "qty", LEFT), false);
  });

  test("keeps its active cell under a sort while what it selected holds", () => {
    const selected = keptUnder(cell(NOTHING, at(3), "qty"), BY_PRICE);
    assert.deepEqual(movingFrom(selected, false, "rows"), {
      kind: "cell",
      at: at(3),
      column: "qty",
      side: LEFT,
    });
  });
});

describe("Copying the selection", () => {
  const RIGHT: PaneSide = "right";

  test("copies nothing while nothing is selected", () => {
    assert.equal(copying(NOTHING, LAYOUT), undefined);
  });

  test("copies a block of cells from its own pane, with no header", () => {
    const block = cell(cell(NOTHING, at(3), "qty", RIGHT), at(5), "customer", RIGHT, SHIFT);
    assert.deepEqual(copying(block, LAYOUT), {
      rows: [{ order: UNSORTED, from: 3, to: 5 }],
      columns: ["customer", "qty"],
      side: RIGHT,
      header: false,
    });
  });

  test("copies a cell alone as a block of one", () => {
    assert.deepEqual(copying(cell(NOTHING, at(4), "price"), LAYOUT), {
      rows: [{ order: UNSORTED, from: 4, to: 4 }],
      columns: ["price"],
      side: LEFT,
      header: false,
    });
  });

  test("copies selected rows across every column drawn, both panes, under a header", () => {
    const rows = row(row(NOTHING, at(2), PLAIN), at(7), CMD);
    assert.deepEqual(copying(rows, LAYOUT), {
      rows: [
        { order: UNSORTED, from: 2, to: 2 },
        { order: UNSORTED, from: 7, to: 7 },
      ],
      columns: LAYOUT,
      side: undefined,
      header: true,
    });
  });

  test("copies selected columns over every row shown, in the order they are drawn", () => {
    const columns = header(header(NOTHING, "price", PLAIN), "customer", CMD);
    assert.deepEqual(copying(columns, LAYOUT), {
      rows: undefined,
      columns: ["customer", "price"],
      side: undefined,
      header: true,
    });
  });

  test("copies only where selected rows and columns cross when both are selected", () => {
    const both = header(row(NOTHING, at(2), PLAIN), "qty", CMD);
    assert.deepEqual(copying(both, LAYOUT), {
      rows: [{ order: UNSORTED, from: 2, to: 2 }],
      columns: ["qty"],
      side: undefined,
      header: true,
    });
  });

  test("leaves out a column of a block that is no longer drawn, in the order now drawn", () => {
    const block = cell(cell(NOTHING, at(3), "customer"), at(3), "price", LEFT, SHIFT);
    assert.deepEqual(copying(block, ["price", "order_id", "customer"])?.columns, [
      "price",
      "customer",
    ]);
  });

  test("leaves out a selected column that is no longer drawn", () => {
    const columns = header(header(NOTHING, "price", PLAIN), "qty", CMD);
    assert.deepEqual(copying(columns, ["order_id", "qty"])?.columns, ["qty"]);
  });
});

describe("the selection figures", () => {
  /** How many rows the lens shows. */
  const SHOWN = 20;

  test("are of a block of two or more cells: what a copy of it takes, in its pane", () => {
    const down = cell(cell(NOTHING, at(3), "qty"), at(4), "qty", "left", SHIFT);
    assert.deepEqual(figuring(down, LAYOUT, SHOWN), copying(down, LAYOUT));
    const across = cell(cell(NOTHING, at(3), "customer", "right"), at(3), "qty", "right", SHIFT);
    assert.equal(figuring(across, LAYOUT, SHOWN)?.side, "right");
  });

  test("are of a whole column, of whole rows, and of the cells where the two cross, as a copy takes them", () => {
    const column = header(NOTHING, "price", PLAIN);
    assert.deepEqual(figuring(column, LAYOUT, SHOWN), copying(column, LAYOUT));
    assert.equal(figuring(column, LAYOUT, SHOWN)?.side, undefined, "on both sides");
    const rows = row(row(NOTHING, at(2), PLAIN), at(7), CMD);
    assert.deepEqual(figuring(rows, LAYOUT, SHOWN), copying(rows, LAYOUT));
    const crossing = header(row(row(NOTHING, at(2), PLAIN), at(7), CMD), "price", CMD);
    assert.deepEqual(figuring(crossing, LAYOUT, SHOWN), copying(crossing, LAYOUT));
  });

  test("are of no single cell where one row and one column cross", () => {
    const crossing = header(row(NOTHING, at(2), PLAIN), "price", CMD);
    assert.equal(figuring(crossing, ["price"], SHOWN), undefined);
  });

  test("are of no whole column where the lens shows one row, which is one cell", () => {
    const column = header(NOTHING, "price", PLAIN);
    assert.equal(figuring(column, LAYOUT, 1), undefined);
    assert.deepEqual(figuring(column, LAYOUT, 2), copying(column, LAYOUT));
  });

  test("are of no whole row where one column is drawn, which is one cell", () => {
    const one = row(NOTHING, at(2), PLAIN);
    assert.equal(figuring(one, ["price"], SHOWN), undefined);
    assert.deepEqual(figuring(one, ["price", "qty"], SHOWN), copying(one, ["price", "qty"]));
  });

  test("are of no cell while the lens shows no row", () => {
    assert.equal(figuring(header(NOTHING, "price", PLAIN), LAYOUT, 0), undefined);
  });

  test("are of no single cell, and of nothing while nothing is selected", () => {
    assert.equal(figuring(cell(NOTHING, at(4), "price"), LAYOUT, SHOWN), undefined);
    assert.equal(figuring(NOTHING, LAYOUT, SHOWN), undefined);
  });

  test("are of no block whose columns but one are no longer drawn", () => {
    const block = cell(cell(NOTHING, at(3), "customer"), at(3), "price", "left", SHIFT);
    assert.equal(figuring(block, ["price"], SHOWN), undefined);
  });
});

describe("Copy Row", () => {
  test("copies what a selection of that one row copies: every column drawn, both panes, under a header", () => {
    assert.deepEqual(
      copyingRow(at(4), LAYOUT, UNSORTED),
      copying(row(NOTHING, at(4), PLAIN), LAYOUT),
    );
    assert.deepEqual(copyingRow(at(4), LAYOUT, UNSORTED), {
      rows: [{ order: UNSORTED, from: 4, to: 4 }],
      columns: LAYOUT,
      side: undefined,
      header: true,
    });
  });

  test("copies a row of a sorted grid by the row it is, as a selected row in that order copies", () => {
    const sorted = { alignment: 9, sorted: 2 };
    assert.deepEqual(
      copyingRow(sorted, LAYOUT, BY_PRICE),
      copying(row(NOTHING, sorted, PLAIN, BY_PRICE), LAYOUT),
    );
    assert.deepEqual(copyingRow(sorted, LAYOUT, BY_PRICE)?.rows, [
      { order: UNSORTED, from: 9, to: 9 },
    ]);
  });

  test("copies nothing when no column is drawn", () => {
    assert.equal(copyingRow(at(4), [], UNSORTED), undefined);
  });
});

describe("the column of the cell the user selected", () => {
  test("is the column whose ⋮ shows with no hover", () => {
    const selected = cell(NOTHING, at(7), "customer");
    assert.equal(activeColumn(selected, "customer"), true);
    assert.equal(activeColumn(selected, "qty"), false);
  });

  test("is no column while no cell is selected", () => {
    const selected = header(NOTHING, "customer", PLAIN);
    assert.equal(activeColumn(selected, "customer"), false);
    assert.equal(activeColumn(NOTHING, "customer"), false);
  });
});

describe("a pane's grid taking the focus", () => {
  const RIGHT: PaneSide = "right";
  const enter = (
    selected: GridSelection,
    side: PaneSide,
    here: boolean,
    first?: CellAt,
  ): GridSelection => enterGrid(selected, side, here, first, LAYOUT, UNSORTED);

  test("with nothing selected makes the first cell seen the active cell", () => {
    const entered = enter(NOTHING, LEFT, false, { at: at(12), column: "order_id" });
    assert.deepEqual(entered.active, { at: at(12), column: "order_id", side: LEFT });
    assert.deepEqual(cellsIn(entered, [at(12)]), ["12:order_id"]);
  });

  test("keeps the selection while its active cell is in that pane and on screen", () => {
    const block = cell(cell(NOTHING, at(3), "qty"), at(5), "price", LEFT, SHIFT);
    assert.equal(enter(block, LEFT, true, { at: at(0), column: "order_id" }), block);
  });

  test("takes the other pane's active cell to the same row and column here", () => {
    const entered = enter(cell(NOTHING, at(7), "customer"), RIGHT, true, {
      at: at(0),
      column: "order_id",
    });
    assert.deepEqual(entered.active, { at: at(7), column: "customer", side: RIGHT });
  });

  test("keeps rows or columns selected with no active cell", () => {
    const rowsPicked = row(row(NOTHING, at(2), PLAIN), at(4), SHIFT);
    assert.equal(enter(rowsPicked, LEFT, false, { at: at(0), column: "order_id" }), rowsPicked);
  });

  test("changes nothing while no cell is drawn to start from", () => {
    assert.equal(enter(NOTHING, LEFT, false), NOTHING);
  });
});

describe("the first key on a grid with no active cell", () => {
  const FIRST = { at: at(12), column: "order_id" };
  const press = (key: string, more: { ctrlKey?: boolean; altKey?: boolean } = {}) => ({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...more,
  });
  const first = (
    selected: GridSelection,
    key = press("ArrowDown"),
    seen: CellAt | null = FIRST,
  ): GridSelection | undefined =>
    firstKey(selected, key, LEFT, seen ?? undefined, LAYOUT, UNSORTED);

  test("with nothing selected makes the first cell seen the active cell, and no more", () => {
    for (const key of ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Enter", " "]) {
      const started = first(NOTHING, press(key));
      assert.deepEqual(started?.active, { at: at(12), column: "order_id", side: LEFT }, key);
      assert.deepEqual(cellsIn(started ?? NOTHING, [at(12), at(13)]), ["12:order_id"], key);
    }
  });

  test("leaves a key that does not start to its usual work", () => {
    assert.equal(first(NOTHING, press("a")), undefined);
    assert.equal(first(NOTHING, press("ArrowDown", { ctrlKey: true })), undefined);
    assert.equal(first(NOTHING, press("ArrowDown", { altKey: true })), undefined);
  });

  test("leaves rows selected with no active cell to the keys as before", () => {
    const rowsPicked = row(row(NOTHING, at(2), PLAIN), at(4), SHIFT);
    assert.equal(first(rowsPicked), undefined);
  });

  test("leaves an active cell already there to the keys as before", () => {
    assert.equal(first(cell(NOTHING, at(7), "customer")), undefined);
    assert.equal(first(cell(NOTHING, at(7), "customer"), press("Enter")), undefined);
  });

  test("does nothing while no cell is drawn to start from", () => {
    assert.equal(first(NOTHING, press("ArrowDown"), null), undefined);
  });
});

describe("a grid that takes the focus as the tab opens", () => {
  const FIRST = { at: at(12), column: "order_id" };
  const opened = (selected: GridSelection, seen: CellAt | null = FIRST): GridSelection =>
    openGrid(selected, LEFT, seen ?? undefined, LAYOUT, UNSORTED);

  test("makes the first cell seen the active cell, as a plain click on it", () => {
    const started = opened(NOTHING);
    assert.deepEqual(started.active, { at: at(12), column: "order_id", side: LEFT });
    assert.deepEqual(cellsIn(started, [at(11), at(12), at(13)]), ["12:order_id"]);
  });

  test("selects nothing while no cell is drawn to start from", () => {
    assert.equal(opened(NOTHING, null), NOTHING);
  });

  test("keeps what is already selected", () => {
    const kept = cell(NOTHING, at(7), "customer");
    assert.equal(opened(kept), kept);
    const rowsPicked = row(row(NOTHING, at(2), PLAIN), at(4), SHIFT);
    assert.equal(opened(rowsPicked), rowsPicked);
  });
});

describe("the column a menu key is for", () => {
  test("is the active cell's column", () => {
    assert.equal(menuColumn(cell(NOTHING, at(3), "price")), "price");
  });

  test("is the selected header, with no active cell", () => {
    assert.equal(menuColumn(header(NOTHING, "customer", PLAIN)), "customer");
    assert.equal(menuColumn(header(header(NOTHING, "qty", PLAIN), "price", SHIFT)), "price");
  });

  test("is nothing when a header was taken out of the selection and none is left", () => {
    const taken = header(header(NOTHING, "qty", PLAIN), "qty", CMD);
    assert.equal(taken.columnEnd, "qty");
    assert.equal(menuColumn(taken), undefined);
  });

  test("is nothing with no active cell and no selected header", () => {
    assert.equal(menuColumn(NOTHING), undefined);
    assert.equal(menuColumn(row(NOTHING, at(2), PLAIN)), undefined);
  });
});

describe("the marks at the grid's edges (ADR-0112)", () => {
  test("a cell clicked marks its row's number and its header, in its pane only", () => {
    const selected = cell(NOTHING, at(4), "qty");
    assert.equal(markedNumber(selected, at(4), LEFT, UNSORTED), "active");
    assert.equal(markedNumber(selected, at(5), LEFT, UNSORTED), undefined);
    assert.equal(markedNumber(selected, at(4), "right", UNSORTED), undefined);
    assert.equal(markedHeader(selected, "qty", LEFT), true);
    assert.equal(markedHeader(selected, "price", LEFT), false);
    assert.equal(markedHeader(selected, "qty", "right"), false);
  });

  test("a range marks each of its rows as one run, and each of its headers", () => {
    const selected = cell(cell(NOTHING, at(2), "customer"), at(4), "price", LEFT, SHIFT);
    assert.deepEqual(
      [1, 2, 3, 4, 5].map((place) => markedNumber(selected, at(place), LEFT, UNSORTED)),
      [undefined, "run", "run", "run", undefined],
    );
    assert.deepEqual(
      LAYOUT.filter((column) => markedHeader(selected, column, LEFT)),
      ["customer", "qty", "price"],
    );
  });

  test("the band is on the active cell's row, in both panes, and not in a range", () => {
    const one = cell(NOTHING, at(4), "qty");
    assert.equal(bandedRow(one, at(4)), true);
    assert.equal(bandedRow(one, at(3)), false);
    const range = cell(one, at(6), "price", LEFT, SHIFT);
    assert.equal(bandedRow(range, at(4)), false);
  });

  test("the other pane marks the paired header of the active cell's column", () => {
    const selected = cell(NOTHING, at(4), "qty");
    assert.equal(pairedHeader(selected, "qty", "right"), true);
    assert.equal(pairedHeader(selected, "price", "right"), false);
    assert.equal(pairedHeader(selected, "qty", LEFT), false);
    const right = cell(NOTHING, at(4), "price", "right");
    assert.equal(pairedHeader(right, "price", LEFT), true);
    assert.equal(pairedHeader(right, "price", "right"), false);
  });

  test("the other pane marks the paired header of each column in a range", () => {
    const selected = cell(cell(NOTHING, at(2), "customer"), at(4), "price", LEFT, SHIFT);
    assert.deepEqual(
      LAYOUT.filter((column) => pairedHeader(selected, column, "right")),
      ["customer", "qty", "price"],
    );
    assert.deepEqual(
      LAYOUT.filter((column) => pairedHeader(selected, column, LEFT)),
      [],
    );
  });

  test("nothing is marked with nothing selected, or with rows alone", () => {
    for (const selected of [NOTHING, row(NOTHING, at(4), PLAIN)]) {
      assert.equal(markedNumber(selected, at(4), LEFT, UNSORTED), undefined);
      assert.equal(markedHeader(selected, "qty", LEFT), false);
      assert.equal(pairedHeader(selected, "qty", "right"), false);
      assert.equal(bandedRow(selected, at(4)), false);
    }
  });
});
