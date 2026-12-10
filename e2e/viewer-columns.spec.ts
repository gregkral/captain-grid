/** The viewer's UI tests: the Columns page's stats, from the viewer's engine. */
import {
  columnDetails,
  expect,
  expectStatsCounted,
  expectStatsRow,
  NONE_MISSING,
  oneStatsCell,
  pageTab,
  STATS_HEADINGS,
  statsCell,
  statsSelected,
  statsTable,
  statsTableRow,
  test,
} from "./vscode.ts";
import { FILTER, openOrders, runFilter } from "./viewer-shared.ts";

/*
 * The Columns page is one code for the viewer and the comparison
 * (`columns-view.ts`). Where it draws a behaviour on both sides, only
 * `comparison-columns.spec.ts` checks it (ADR-0117). This file keeps what
 * only the viewer does: its own question for the stats, and a hidden column.
 */

/**
 * The viewer's Columns page on one open file: its checks are steps.
 */
test("a viewer's Columns page shows one row of stats for each column", async ({
  front,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  /**
   * The Columns page lists one row for each column: Column, Type, Sum,
   * Distinct, Length, Min, Max, Mean, Missing, Median and Std dev, each row
   * filled in from the column's stats. Every column of this workbook holds each
   * value once, so Distinct says *all unique*, with no tick, whatever the type.
   * A number's min, max and median are at the column's decimals, with grouping,
   * as its sum is (ADR-0103's amendment), and its std dev as its mean is. A
   * text's length counts characters, not bytes: `Zoë` is 3. A stat that does not
   * apply is `–`. Each side asks the engine for its stats by its own question
   * (`viewer/stats` here, `stats` in a comparison), so each side checks the stats
   * it shows (ADR-0117).
   */
  await test.step("a viewer's Columns page shows one row of stats for each column", async () => {
    await pageTab(grid, "Columns").click();
    const table = statsTable(grid);

    await expect(table.getByRole("columnheader")).toHaveText(STATS_HEADINGS.split("\t"));
    await expect(table.getByRole("row")).toHaveCount(1 + 8);
    await expectStatsCounted(grid, 8);
    await expectStatsRow(grid, table, "id", [
      "id",
      "int",
      "6",
      "all unique",
      "–",
      "1",
      "3",
      "2.00",
      NONE_MISSING,
      "2",
      "1.00",
    ]);
    await expectStatsRow(grid, table, "price", [
      "price",
      "float",
      "1,237.75",
      "all unique",
      "–",
      "-7.00",
      "1,234.50",
      "412.58",
      NONE_MISSING,
      "10.25",
      "711.85",
    ]);
    await expectStatsRow(grid, table, "customer", [
      "customer",
      "text",
      "–",
      "all unique",
      "3–8",
      // A text's min and max in the order of the characters' code points.
      "François",
      "Zoë",
      "–",
      NONE_MISSING,
      "–",
      "–",
    ]);
    await expectStatsRow(grid, table, "ordered", [
      "ordered",
      "date",
      "–",
      "all unique",
      "–",
      "1999-12-31",
      "2024-02-29",
      "–",
      NONE_MISSING,
      "2024-01-15",
      "–",
    ]);
    await expectStatsCounted(grid, 8);
    await expect(table.getByText("counting…")).toHaveCount(0);
  });

  /**
   * The stats count the rows the filter lets through. The
   * filter row, which shows the filter, stays on the Columns page, and no line
   * on the page says which rows were counted. The viewer's engine filters its
   * stats by its own question, so this side checks it too (ADR-0117).
   */
  await test.step("a viewer's Columns page counts the rows the filter lets through", async () => {
    await pageTab(grid, "Columns").click();
    const table = statsTable(grid);
    await expectStatsRow(grid, table, "price", [
      "price",
      "float",
      "1,237.75",
      "all unique",
      "–",
      "-7.00",
      "1,234.50",
      "412.58",
      NONE_MISSING,
      "10.25",
      "711.85",
    ]);

    await runFilter(filterBox, FILTER);
    await expectStatsRow(grid, table, "price", [
      "price",
      "float",
      "1,244.75",
      "all unique",
      "–",
      "10.25",
      "1,234.50",
      "622.38",
      NONE_MISSING,
      "622.38",
      "865.68",
    ]);
  });

  /**
   * A hidden column is still listed, dim, with *hidden*: the page describes the
   * whole file. A double-click on its name selects that cell and shows its column
   * details, as a click does, and the page stays (ADR-0114).
   */
  await test.step("a viewer's Columns page lists a hidden column, and a double-click on its row shows its details", async () => {
    await pageTab(grid, "Rows").click();
    const city = grid.getByTestId("column-header").filter({ hasText: "city" });
    await city.getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
    await expect(city).toHaveCount(0);

    await pageTab(grid, "Columns").click();
    const table = statsTable(grid);
    await expect(statsTableRow(grid, table, "city")).toContainText("hidden");
    await expect(table.getByRole("row")).toHaveCount(1 + 8);

    await (await statsCell(grid, table, "city", "Column")).dblclick();
    await expect(columnDetails(grid, "city")).toBeVisible();
    await expect.poll(() => statsSelected(table)).toEqual(oneStatsCell("city/Column"));
    await expect(pageTab(grid, "Columns")).toHaveAttribute("aria-selected", "true");
  });
});
