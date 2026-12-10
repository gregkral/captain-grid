/**
 * What the Save as panel says about Excel's row limit, the file it holds, and
 * its *What goes in* lines (`save-as.ts`).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { SaveChoice } from "../engine/questions.ts";
import {
  excelHolds,
  excelRefusedSaid,
  goesIn,
  gridCounts,
  saveAsHolds,
  type Shown,
} from "./save-as.ts";

/** The engine's limit: a sheet's 1,048,576 rows less the header row. */
const excel_rows = 1_048_575;

describe("Excel's row limit", () => {
  test("a sheet holds the data rows the engine says, the header row being one more", () => {
    assert.equal(excelHolds(excel_rows, { choices: {}, excel_rows }), true);
    assert.equal(excelHolds(excel_rows + 1, { choices: {}, excel_rows }), false);
  });

  test("the note says why, and a comparison with unchanged on says to turn it off", () => {
    const contents = { choices: {}, switched_off: {}, excel_rows };
    assert.equal(
      excelRefusedSaid(1_808_557, contents, "left"),
      "Excel holds 1,048,575 rows on a sheet; this is 1,808,557. Press Differences, or save as CSV or Parquet.",
    );
  });

  test("with unchanged already off, or in a viewer, the note says to narrow the rows", () => {
    const off = { choices: {}, switched_off: { unchanged: 5 }, excel_rows };
    assert.match(excelRefusedSaid(2_000_000, off, "left"), /Narrow the rows with a filter/);
    assert.match(
      excelRefusedSaid(2_000_000, { choices: {}, excel_rows }, "shown"),
      /Narrow the rows/,
    );
  });
});

describe("what the Save as card says the file holds", () => {
  test("a viewer's card counts the rows and the columns the grid shows", () => {
    assert.equal(
      saveAsHolds({ rows: 512_400, columns: 7 }),
      "512,400 rows × 7 columns, as the grid shows them.",
    );
    assert.equal(saveAsHolds({ rows: 1, columns: 1 }), "1 row × 1 column, as the grid shows them.");
  });

  test("a comparison's card, or a viewer's while its rows are not counted, gives no count", () => {
    assert.equal(saveAsHolds(undefined), "What the grid shows.");
  });

  test("a comparison's card says what the grid shows, with no count, whatever its rows and columns", () => {
    assert.equal(saveAsHolds(gridCounts(false, 3, () => 8)), "What the grid shows.");
    assert.equal(saveAsHolds(gridCounts(false, 0, () => 1)), "What the grid shows.");
  });

  test("a viewer counts its rows and the columns drawn, and gives none while its filter runs", () => {
    assert.deepEqual(
      gridCounts(true, 2, () => 7),
      { rows: 2, columns: 7 },
    );
    assert.equal(
      gridCounts(true, undefined, () => 7),
      undefined,
    );
  });

  test("the columns are counted only when there is a count to give", () => {
    let counted = 0;
    const columns = (): number => {
      counted += 1;
      return 7;
    };
    gridCounts(false, 3, columns);
    gridCounts(true, undefined, columns);
    assert.equal(counted, 0);
    gridCounts(true, 2, columns);
    assert.equal(counted, 1);
  });
});

/** The *What goes in* lines of a save of `what` whose choice is `choice`, with `hidden` not drawn. */
function linesOf(
  choice: Partial<SaveChoice>,
  what: "shown" | "diff" = "shown",
  hidden: string[] = [],
): string[] {
  const shown: Shown = {
    page: "rows",
    pressed: [],
    sort: [],
    files: {},
    columns: {},
    hidden: { [what]: hidden },
  };
  const contents = {
    choices: { [what]: { rows: 2, columns: 9, renamed: [], ...choice } },
    excel_rows,
  };
  return goesIn(shown, contents, what).map((line) => line.text);
}

describe("the Save as panel's lines of names", () => {
  test("three renamed columns give a line each", () => {
    const lines = linesOf({
      renamed: [
        ["id", "id#2"],
        ["id", "id#3"],
        ["name", "name#2"],
      ],
    });
    assert.deepEqual(lines.slice(-3), [
      "A second id is written as id#2",
      "A second id is written as id#3",
      "A second name is written as name#2",
    ]);
  });

  test("more than three renamed columns give one line, each name one time in first-seen order", () => {
    const renamed: [string, string][] = [
      ["greg", "greg#2"],
      ["greg2", "greg2#2"],
      ["greg", "greg#3"],
      ["greg3", "greg3#2"],
      ["greg2", "greg2#3"],
    ];
    const lines = linesOf({ renamed });
    assert.equal(
      lines.at(-1),
      "5 columns repeat an earlier name and get #2, #3…: greg, greg2, greg3",
    );
    assert.equal(lines.filter((line) => line.startsWith("A second")).length, 0);
  });

  test("three columns held as text give a line each", () => {
    const lines = linesOf({ as_text: ["a", "b", "c"] }, "diff");
    assert.deepEqual(lines.slice(-3), [
      "a is text here: its type is not the same in the two files",
      "b is text here: its type is not the same in the two files",
      "c is text here: its type is not the same in the two files",
    ]);
  });

  test("more than three columns held as text give one line with the count and the names", () => {
    const lines = linesOf({ as_text: ["a", "b", "c", "d"] }, "diff");
    assert.equal(
      lines.at(-1),
      "4 columns are text here, as their type is not the same in the two files: a, b, c, d",
    );
    assert.equal(lines.filter((line) => line.includes("is text here")).length, 0);
  });

  test("hidden columns keep their lines: one each up to three, then one line", () => {
    assert.deepEqual(
      linesOf({}, "shown", ["x", "y", "z"]).filter((line) => line.includes("hidden")),
      [
        "x is hidden, so it stays out",
        "y is hidden, so it stays out",
        "z is hidden, so it stays out",
      ],
    );
    assert.deepEqual(
      linesOf({}, "shown", ["w", "x", "y", "z"]).filter((line) => line.includes("hidden")),
      ["4 hidden columns stay out: w, x, y, z"],
    );
  });
});
