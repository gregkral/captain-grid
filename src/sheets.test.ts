/**
 * The one thing a [[viewer]] remembers: the sheet the user chose, per file path.
 *
 * Against a store that stands in for VS Code's memento, so what is held is
 * what a viewer opened next time would be told.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Described, HeaderRow } from "./engine/comparison.ts";
import { ChosenSheets } from "./sheets.ts";
import { NO_HEADER_ROW } from "./view/profile.ts";

function store() {
  const held = new Map<string, unknown>();
  return {
    held,
    get: (key: string) => held.get(key),
    update: (key: string, value: unknown) => {
      if (value === undefined) {
        held.delete(key);
      } else {
        held.set(key, value);
      }
    },
  };
}

function workbook(sheet: string, missing: string | null = null): Described {
  return {
    format: "xlsx",
    sheets: ["Orders", "Days"],
    sheet,
    missing_sheet: missing,
    delimiter: null,
    detected_delimiter: null,
    encoding: null,
    detected_encoding: null,
    header_row: 0,
    headed: true,
    unsplit: false,
  };
}

const read = (sheet: string | null) => ({ sheet, delimiter: null, encoding: null, header_row: 0 });

describe("the chosen sheet", () => {
  test("a file nobody chose a sheet for opens at its first", () => {
    assert.equal(new ChosenSheets(store()).recall("/data/book.xlsx").sheet, null);
  });

  test("a sheet chosen and read is recalled next time, for that path only", () => {
    const sheets = new ChosenSheets(store());
    sheets.settle("/data/book.xlsx", read("Days"), workbook("Days"));
    assert.equal(sheets.recall("/data/book.xlsx").sheet, "Days");
    assert.equal(sheets.recall("/data/other.xlsx").sheet, null);
  });

  test("a sheet the workbook no longer has is forgotten", () => {
    const sheets = new ChosenSheets(store());
    sheets.settle("/data/book.xlsx", read("Days"), workbook("Days"));
    sheets.settle("/data/book.xlsx", read("Days"), workbook("Orders", "Days"));
    assert.equal(sheets.recall("/data/book.xlsx").sheet, null);
  });

  test("a read that names no sheet remembers none", () => {
    const held = store();
    new ChosenSheets(held).settle("/data/book.xlsx", read(null), workbook("Orders"));
    assert.equal(held.held.size, 0);
  });

  test("a csv remembers nothing", () => {
    const held = store();
    new ChosenSheets(held).settle(
      "/data/a.csv",
      { sheet: null, delimiter: ";", encoding: null, header_row: 0 },
      {
        ...workbook("Orders"),
        format: "csv",
        sheets: [],
        sheet: null,
      },
    );
    assert.equal(held.held.size, 0);
  });

  test("what is held that is not a sheet name is not recalled", () => {
    const held = store();
    held.update("captainGrid.viewer.sheet:/data/book.xlsx", 7);
    assert.equal(new ChosenSheets(held).recall("/data/book.xlsx").sheet, null);
  });
});

describe("the header row", () => {
  test("a file nobody set one for opens at row 0, with nothing held", () => {
    const held = store();
    const rows = new ChosenSheets(held);
    assert.equal(rows.recall("/data/a.csv").header_row, 0);
    rows.settle("/data/a.csv", read(null), csv(0));
    assert.equal(held.held.size, 0);
  });

  test("a csv's and a workbook's are recalled next time, for that path only", () => {
    const rows = new ChosenSheets(store());
    rows.settle("/data/a.csv", read(null), csv(3));
    rows.settle("/data/book.xlsx", read(null), {
      ...workbook("Orders"),
      header_row: 2,
    });
    assert.equal(rows.recall("/data/a.csv").header_row, 3);
    assert.equal(rows.recall("/data/book.xlsx").header_row, 2);
    assert.equal(rows.recall("/data/b.csv").header_row, 0);
  });

  test("set back to 0 is forgotten", () => {
    const held = store();
    const rows = new ChosenSheets(held);
    rows.settle("/data/a.csv", read(null), csv(3));
    rows.settle("/data/a.csv", read(null), csv(0));
    assert.equal(rows.recall("/data/a.csv").header_row, 0);
    assert.equal(held.held.size, 0);
  });

  test("past the end of a file that got shorter is forgotten", () => {
    const rows = new ChosenSheets(store());
    rows.settle("/data/a.csv", read(null), csv(3));
    rows.forgetHeaderRow("/data/a.csv");
    assert.equal(rows.recall("/data/a.csv").header_row, 0);
  });

  test("what is held that is not a row number from 0 is not recalled", () => {
    const held = store();
    for (const row of [-1, 2.5, "3", "None"]) {
      held.update("captainGrid.viewer.headerRowAt:/data/a.csv", row);
      assert.equal(new ChosenSheets(held).recall("/data/a.csv").header_row, 0);
    }
  });

  test("no header row is recalled next time as none, and not as row 0", () => {
    const held = store();
    const rows = new ChosenSheets(held);
    rows.settle("/data/a.csv", read(null), csv(NO_HEADER_ROW));
    assert.equal(held.held.get("captainGrid.viewer.headerRowAt:/data/a.csv"), "none");
    assert.equal(rows.recall("/data/a.csv").header_row, NO_HEADER_ROW);
    rows.settle("/data/a.csv", read(null), csv(0));
    assert.equal(rows.recall("/data/a.csv").header_row, 0);
  });

  test("one held while header rows counted from 1 is read one row up, then cleared", () => {
    const held = store();
    held.update("captainGrid.viewer.headerRow:/data/a.csv", 3);
    const rows = new ChosenSheets(held);
    assert.equal(rows.recall("/data/a.csv").header_row, 2);
    rows.settle("/data/a.csv", read(null), csv(2));
    assert.equal(held.held.has("captainGrid.viewer.headerRow:/data/a.csv"), false);
    assert.equal(rows.recall("/data/a.csv").header_row, 2);
  });
});

function csv(header_row: HeaderRow): Described {
  return {
    ...workbook("Orders"),
    format: "csv",
    sheets: [],
    sheet: null,
    header_row,
  };
}
