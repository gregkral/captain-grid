/** The viewer's UI tests: the page switch and the Columns page, its stats, histograms and column details. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { CD_NOTES_LEFT, place } from "./files.ts";
import {
  activeWebview,
  clearOpenSelection,
  expect,
  explorerMenu,
  openLink,
  runCommand,
  tokenInk,
  test,
  resize,
  ROOMY_BAR,
  WORKSPACE,
  expectBarStaysOnColumns,
  expectHighContrastTabs,
  expectPageTabLook,
  expectOnPage,
  expectPageSwitchKeys,
  expectSwitchWordsGoFirst,
  pageTab,
  statsTable,
  expectStatsHeadOnFrame,
  statsTableRow,
  statsCell,
  statsSelected,
  oneStatsCell,
  expectDownShows,
  expectStatsBlock,
  columnDetails,
  expectClickShows,
  expectOneFrame,
  expectCutWhole,
  frameCsv,
  FRAME_LONG,
  FRAME_WIDTHS,
  expectNoValuesSaidFirst,
  expectValuesFirst,
  cellMarks,
  expectOnlyStats,
  expectStatsCounted,
  expectShownInColumns,
  expectNameCut,
  expectStatsRow,
  expectStatsFit,
  expectStatsScrollInView,
  expectFixedHeading,
  manyColumnsCsv,
  missingCountsCsv,
  expectMissingAligned,
  expectMissingHeadingRight,
  NONE_MISSING,
  STATS_HEADINGS,
  pickPage,
  expectStatsKeys,
  expectPageChoiceFocus,
  expectRowsClickStartsFresh,
  openTallStats,
  PAGE_CHOICES,
  NUMBER_DETAILS_CSV,
  LONG_NUMBERS_CSV,
  LONG_NUMBERS_SAID,
  expectNumbersWhole,
  expectLinkShowsRows,
  expectQtyFarLinks,
  NOTES_CSV,
  expectFarAndBarLinks,
  VIEWER_FAR_AND_BAR,
} from "./vscode.ts";
import {
  FILTER,
  openOrders,
  runFilter,
} from "./viewer-shared.ts";

/**
 * A click on a column's type, or *Show in Columns* in its ⋮, opens the
 * Columns page at that column, with its [[column details]] open, and not at
 * the cursor cell's column (ADR-0109). The Rows page has no stats popover.
 * `comparison-columns.spec.ts` checks each pane of a comparison (parity).
 */
test("a viewer's type click and Show in Columns open the Columns page at that column", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  const header = (column: string) =>
    grid.getByTestId("column-header").filter({ hasText: column });
  const table = statsTable(grid);
  await grid.getByText("Zoë", { exact: true }).click();

  await header("price").locator(".statsword").click();
  await expectShownInColumns(grid, [table], "price");
  await expect(grid.getByRole("dialog")).toHaveCount(0);

  await pageTab(grid, "Rows").click();
  await header("ordered").getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menuitem").last()).toHaveText("Show in Columns");
  await grid.getByRole("menuitem").last().click();
  await expectShownInColumns(grid, [table], "ordered");
  await expect(table).toBeFocused();
});

/**
 * In a narrow tab, the page switch drops its words and keeps its icons before
 * the tools drop theirs, so it never pushes the tools off the bar (spec
 * *summary page*, user story 10). `comparison-columns.spec.ts` checks the comparison's
 * switch (parity).
 */
test("in a narrow tab, the viewer's page switch drops its words before the tools drop theirs", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid } = await openOrders(window);
  await expectSwitchWordsGoFirst(app, window, grid);
});

/**
 * A viewer opens on Rows. The Rows · Columns switch at the left end of the bar
 * shows the Columns page, which holds only the stats table, with no file name
 * and no facts line over it, and keeps the filter row. The arrow keys and
 * Enter or Space move between the pages. `comparison-columns.spec.ts` checks the
 * comparison's switch (parity).
 */
test("a viewer opens on Rows, and its page switch shows the Columns page with only the stats table", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  const rows = grid.getByTestId("grid-scroll").getByText("Zoë", { exact: true });
  await expectPageSwitchKeys(window, grid, rows);

  // The lit page tab has the look of a switch that is on; the other has none (ADR-0101).
  await expectPageTabLook(grid, "Rows");
  await pageTab(grid, "Columns").click();
  await expectOnPage(grid, "Columns", rows);
  await expectPageTabLook(grid, "Columns");
  await expectStatsCounted(grid, 8);
  await expectOnlyStats(grid);
  await pageTab(grid, "Rows").click();
  await expectOnPage(grid, "Rows", rows);
});

/**
 * In a high-contrast theme, dark or light, the viewer's lit page tab has a
 * 1px inset outline and no fill. The tab that is off has none, a dashed one
 * under the pointer, and the focus ring when it has the keyboard focus, also
 * under the pointer (ADR-0097). `comparison-status.spec.ts` checks the comparison's
 * (parity).
 */
test("in a high-contrast theme the viewer's lit page tab is outlined, and the off one is not", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  for (const theme of ["Default High Contrast", "Default High Contrast Light"] as const) {
    await expectHighContrastTabs(grid, theme, {
      lit: [pageTab(grid, "Rows")],
      off: [pageTab(grid, "Columns")],
    });
  }
});

/**
 * Nothing in the viewer's bar moves when the page changes. Go to column stays
 * dim in its place on the Columns page, with the hover card *On the Rows page*,
 * and the other controls work on both pages. `comparison-columns.spec.ts` checks the
 * comparison's bar, with its arrows (parity).
 */
test("nothing in the viewer's bar moves on the Columns page, where Go to column is dim", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  const rows = grid.getByTestId("grid-scroll").getByText("Zoë", { exact: true });
  await expectBarStaysOnColumns(window, grid, rows, ["Go to column"]);
});

/**
 * The page holds through a Refresh, and the palette's *Switch Page* shows the
 * other page of the tab in front, each way.
 */
test("a viewer's page holds through a Refresh, and the palette's Switch Page shows either page", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  const rows = grid.getByTestId("grid-scroll").getByText("Zoë", { exact: true });
  await runCommand(window, "Captain Grid: Switch Page");
  await expectOnPage(grid, "Columns", rows);

  const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
  await refresh.click();
  await expect(refresh).toBeEnabled();
  await expectOnPage(grid, "Columns", rows);

  await runCommand(window, "Captain Grid: Switch Page");
  await expectOnPage(grid, "Rows", rows);
});

/**
 * The Columns page lists one row for each column: Column, Type, Sum,
 * Distinct, Length, Min, Max, Mean, Missing, Median and Std dev, each row
 * filled in from the column's stats. Every column of this workbook holds each
 * value once, so Distinct says *all unique*, with no tick, whatever the type.
 * A number's min, max and median are at the column's decimals, with grouping,
 * as its sum is (ADR-0103's amendment), and its std dev as its mean is. A
 * text's length counts characters, not bytes: `Zoë` is 3. A stat that does not
 * apply is `–`. `comparison-columns.spec.ts` reads the same on each side (parity).
 */
test("a viewer's Columns page shows one row of stats for each column", async ({
  front,
  window,
}) => {
  const { grid } = await openOrders(window);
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
 * on the page says which rows were counted.
 */
test("a viewer's Columns page counts the rows the filter lets through", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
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
 * The stats table fits the tab: at a common width and at a narrow one, the
 * page does not scroll sideways, and a table wider than the tab scrolls
 * sideways inside its own part. `comparison-columns.spec.ts` checks the comparison's
 * two tables (parity).
 */
test("a viewer's stats table fits the tab, at a common width and a narrow one", async ({
  app,
  window,
}) => {
  await resize(app, window, 1280);
  const { grid } = await openOrders(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 8);
  await expectStatsFit(grid);

  await resize(app, window, 500);
  await expect.poll(() => expectStatsFit(grid)).toBe(true);
});

/**
 * A stats table taller than the page scrolls inside its part, and the part's
 * sideways scroll bar is in view with the page at its top.
 * `comparison-columns.spec.ts` checks the comparison's two tables (parity).
 */
test("a viewer's tall stats table scrolls inside its part, its sideways scroll bar in view", async ({
  app,
  window,
}) => {
  writeFileSync(join(WORKSPACE, "tall-stats.csv"), manyColumnsCsv(60));
  await resize(app, window, 700);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "tall-stats.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 60);
  await expectStatsScrollInView(grid);
});

/**
 * The Missing bars of rows with counts of different lengths start at one x,
 * and their shares end at one x. `comparison-columns.spec.ts` checks each table of a
 * comparison (parity).
 */
test("a viewer's Missing bars start at one x and the shares end at one x", async ({ window }) => {
  writeFileSync(join(WORKSPACE, "missing-counts.csv"), missingCountsCsv());
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "missing-counts.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 3);
  await expectMissingAligned(grid, 1);
});

/**
 * The Missing heading is at the right of its column, above the share, as a
 * number's heading is. `comparison-columns.spec.ts` checks both tables of a comparison
 * (parity).
 */
test("a viewer's Missing heading is right-aligned", async ({ window }) => {
  writeFileSync(join(WORKSPACE, "missing-counts.csv"), missingCountsCsv());
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "missing-counts.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 3);
  await expectMissingHeadingRight(grid, 1);
});

/**
 * The stats table has a fixed heading, frozen at B2: scrolled down, its header
 * row stays at the top; scrolled right, each row's column name stays at the
 * left, and the COLUMN header cell stays in the corner. In a dark theme and a
 * light one. `comparison-columns.spec.ts` checks each side of a comparison (parity).
 */
test("a viewer's stats table keeps its fixed heading on both axes", async ({ app, window }) => {
  writeFileSync(join(WORKSPACE, "fixed-heading.csv"), manyColumnsCsv(60));
  await resize(app, window, 700);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "fixed-heading.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 60);
  await expectFixedHeading(window, grid);
});

/**
 * The header row of the stats table is on the Rows grid's frame fill, as the
 * grid's header is. `comparison-columns.spec.ts` checks both sides (parity).
 */
test("a viewer's stats table header is on the Rows grid's frame fill", async ({ window }) => {
  const { grid } = await openOrders(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 8);
  await expectStatsHeadOnFrame(grid, statsTable(grid));
});

/**
 * A column name longer than 240px is cut with `…` on the Columns page, and its
 * hover card says it in full. `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("a viewer's Columns page cuts a long column name at 240px and keeps its full name", async ({
  front,
  window,
}) => {
  const name = `a_column_whose_name_is_very_long_${"x".repeat(60)}`;
  writeFileSync(join(WORKSPACE, "long-name.csv"), `${name},b\n1,2\n3,4\n`);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "long-name.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 2);
  await expectNameCut(grid, statsTable(grid), name, "b");
});

/**
 * A hidden column is still listed, dim, with *hidden*: the page describes the
 * whole file. A double-click on its name selects that cell and shows its column
 * details, as a click does, and the page stays (ADR-0114).
 */
test("a viewer's Columns page lists a hidden column, and a double-click on its row shows its details", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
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

/**
 * The Columns page opens with the active cell on the name cell of the Rows
 * page's cursor cell's column, with its column details open. A click on a
 * cell selects that cell alone and rings it, as in the grid, and shows its
 * column's details at once; no row is filled (ADR-0114). One ↓ moves the
 * active cell down in its stat column, and the details follow at once. The
 * details show the column's stats in groups. Each page keeps its own
 * selection: the cell selected on the Rows page is still the one selected
 * there. `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("a viewer's Columns page opens on the cursor cell's column, and a click on a cell shows its column details", async ({
  front,
  window,
}) => {
  const { grid } = await openOrders(window);
  const zoe = grid.getByRole("gridcell", { name: "Zoë", exact: true });
  const unpicked = await cellMarks(zoe);
  await zoe.click();
  // The pointer leaves in steps: after one jump out of the webview, the webview does not always hear it.
  await window.mouse.move(0, 0, { steps: 10 });
  await expect.poll(() => cellMarks(zoe)).not.toBe(unpicked);
  // Read the marks when the pointer has left the cell: a hover shades it too.
  await expect.poll(() => zoe.evaluate((cell) => cell.matches(":hover"))).toBe(false);
  const onRows = await cellMarks(zoe);

  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 8);
  const table = statsTable(grid);
  await expect.poll(() => statsSelected(table)).toEqual(oneStatsCell("customer/Column"));
  await expect(columnDetails(grid, "customer")).toBeVisible();

  await expectClickShows(grid, [table], table, "price", "Min");
  const details = columnDetails(grid, "price");
  // The picture, the counts, the range; the values follow only where a value has 5% of the rows.
  for (const [at, title] of ["Distribution", "Counts and sum", "Range and spread"].entries()) {
    await expect(details.getByRole("heading").nth(at)).toHaveText(title);
  }
  await expect(details.locator("tr", { hasText: "Max" })).toHaveText("Max1,234.50");
  // The panel is on the side bar colour, not the page's.
  await expect(details).toHaveCSS(
    "background-color",
    await tokenInk(details, "--vscode-sideBar-background"),
  );
  await (await statsCell(grid, table, "price", "Column")).click();
  await expect(details).toBeVisible();
  // No row is filled: the selected cell alone has the selection's wash.
  await expect(table.locator(".picked")).toHaveCount(0);
  // A click on a stat cell, then one ↓: the details follow at once, in the same stat column.
  await expectClickShows(grid, [table], table, "price", "Max");
  await expectDownShows(window, grid, [table], table);
  const left = await statsSelected(table);

  await pageTab(grid, "Rows").click();
  await window.mouse.move(0, 0, { steps: 10 });
  await expect.poll(() => cellMarks(zoe)).toBe(onRows);
  // Back on the Columns page, the active cell is where the user left it.
  await pageTab(grid, "Columns").click();
  await expect.poll(() => statsSelected(table)).toEqual(left);
});

/**
 * A number column's details show every group of a number: the histogram, the
 * sum and range, the counts with the zeros and negatives, the quantiles and
 * spread, and its values with their shares of all rows. `comparison-columns.spec.ts`
 * checks the comparison (parity).
 */
test("a viewer's number column details show every group of a number", async ({ window }) => {
  writeFileSync(join(WORKSPACE, "number-details.csv"), NUMBER_DETAILS_CSV);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "number-details.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 2);
  await (await statsCell(grid, statsTable(grid), "n", "Column")).click();
  const details = columnDetails(grid, "n");
  await expect(details.getByRole("heading")).toHaveText([
    "Distribution",
    "Counts and sum",
    "Range and spread",
    // 4 is in 3 of the 8 rows: a value with 5% of the rows, so the values follow the range.
    "Values · part of all rows",
  ]);
  // Distinct and Missing are the first two lines of the counts.
  await expect(details.locator(".detailsgroup").nth(1).locator("tbody th")).toHaveText([
    "Distinct",
    "Missing",
    "Zeros",
    "Negative",
    "Sum",
    "Mean",
  ]);
  await expect(details.locator(".detailsbars")).toHaveCount(1);
  // -2, 0, 0, 4, 4, 4, 6, 10.
  for (const [stat, said] of [
    ["Zeros", "2"],
    ["Negative", "1"],
    ["25%", "0"],
    ["75%", "4.5"],
  ]) {
    await expect(details.locator("tr", { hasText: stat }).first()).toHaveText(`${stat}${said}`);
  }
  await expect(details.locator("tbody tr:has(.detailsvaluename)")).toHaveText([
    "438%",
    "025%",
    "-213%",
    "613%",
    "1013%",
  ]);
});

/**
 * A bar of the histogram and a common value in the column details open the
 * Rows page, their condition added to the filter in force with `and`. `comparison-columns.spec.ts`
 * checks the comparison (parity).
 */
test("a viewer's histogram bar or common value opens the Rows page filtered", async ({
  window,
}) => {
  writeFileSync(join(WORKSPACE, "linked.csv"), NUMBER_DETAILS_CSV);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "linked.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await runFilter(grid.getByRole("textbox", { name: "Filter" }), "[id] > 1");
  const columns = async () => {
    await pageTab(grid, "Columns").click();
    await expectStatsCounted(grid, 2);
    await (await statsCell(grid, statsTable(grid), "n", "Column")).click();
    return columnDetails(grid, "n");
  };
  // -2, 4, 4, 4, 10, 6, 0 under the filter: the last bar holds the 10. Its
  // link writes its edge short, as its hover card says it, and shows its 1 row.
  const last = (await columns()).locator(".detailsbars rect").last();
  await expect(last.locator("title")).toHaveText("9.4 – 10: 1 row");
  await expectLinkShowsRows(grid, last, "[id] > 1 and [n] > 9.4", "1 of 8 rows");
  await runFilter(grid.getByRole("textbox", { name: "Filter" }), "[id] > 1");
  await expectLinkShowsRows(
    grid,
    (await columns()).getByRole("button", { name: "4", exact: true }),
    "[id] > 1 and [n] = 4",
    "3 of 8 rows",
  );
});

/**
 * A number's histogram holds the values between its fences, and its far count
 * is a link at its end of the axis; the far link and the last bar each open
 * the Rows page with the rows they count (ADR-0111). `comparison-columns.spec.ts`
 * checks the comparison (parity).
 */
test("a viewer's far count and last bar open the Rows page with their rows", async ({
  window,
}) => {
  writeFileSync(join(WORKSPACE, "far-links.csv"), NOTES_CSV);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "far-links.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const open = async () => {
    await filterBox.fill("");
    await filterBox.press("Enter");
    await pageTab(grid, "Columns").click();
    await expectStatsCounted(grid, 5);
    await (await statsCell(grid, statsTable(grid), "n", "Column")).click();
    return columnDetails(grid, "n");
  };
  await expectFarAndBarLinks(grid, open, "1 of 20 rows", VIEWER_FAR_AND_BAR);
});

/**
 * The mockup's left file (`CD_NOTES_LEFT`): its `qty` has 3 values far above
 * its fence, and its far link opens the Rows page with those 3 rows.
 * `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("a viewer of the mockup's file links its far values at the end of the axis", async ({
  window,
}) => {
  const name = await place(window, CD_NOTES_LEFT);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const open = async () => {
    await filterBox.fill("");
    await filterBox.press("Enter");
    await pageTab(grid, "Columns").click();
    await expectStatsCounted(grid, 11);
    await (await statsCell(grid, statsTable(grid), "qty", "Column")).click();
    return columnDetails(grid, "qty");
  };
  await expectQtyFarLinks(grid, open, {
    ends: ["1", "1203 far above ›"],
    above: { title: "3 far above: show rows", count: "3 of 400 rows" },
  });
});

/**
 * A long number is never cut in the table (story 21): each of a 31-digit
 * column's numbers is whole, with no `…`. In the column details, whose groups
 * have fixed widths (ADR-0111), it is cut with `…`, and its hover text and a
 * copy give all of it. `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("a viewer's Columns page cuts no long number in the table, and gives all of it where the details cut it", async ({
  window,
}) => {
  writeFileSync(join(WORKSPACE, "long-numbers.csv"), LONG_NUMBERS_CSV);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "long-numbers.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 2);
  const table = statsTable(grid);
  await (await statsCell(grid, table, "huge", "Column")).click();
  await expectNumbersWhole(grid, [table], "huge", LONG_NUMBERS_SAID);
});

/**
 * The column details are one frame (ADR-0111): one height for a number, a
 * text, a date, a boolean and an empty column, the table's bottom and the
 * counts group's x the same for each, and each group at the mockup's width.
 * A narrow tab scrolls the groups sideways under the head; a short tab keeps
 * the table's header and 3 rows (`expectOneFrame`). A text's long least value
 * is cut with `…`, and its hover text and a copy give all of it.
 * `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("a viewer's column details are one frame of one height", async ({ app, window }) => {
  writeFileSync(join(WORKSPACE, "frame.csv"), frameCsv());
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "frame.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 6);
  const table = statsTable(grid);
  await (await statsCell(grid, table, "name", "Column")).click();
  const min = columnDetails(grid, "name")
    .locator("tr", { has: grid.getByRole("rowheader", { name: "Min", exact: true }) })
    .locator("td.detailsvalue");
  await expectCutWhole(min, FRAME_LONG);
  await expectOneFrame(app, window, grid, table, FRAME_WIDTHS.viewer);
});

/**
 * The column details end with the notes of what stands out in the column,
 * and the head says what a text column reads as. `comparison-columns.spec.ts` checks
 * the comparison (parity).
 */
test("a viewer's column details give the notes of a column", async ({ window }) => {
  writeFileSync(join(WORKSPACE, "notes.csv"), NOTES_CSV);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "notes.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 5);
  const table = statsTable(grid);
  for (const [column, note] of [
    ["n", "1 value is far above the rest. It moves the mean to 59.50, but the median is 10.5."],
    ["price", "95% of the values read as numbers with a decimal comma. 1 does not."],
    ["region", "One value in every row: “EU”."],
  ]) {
    await (await statsCell(grid, table, column!, "Column")).click();
    const details = columnDetails(grid, column!);
    await expect(details.getByRole("heading").last()).toHaveText("Notes");
    await expect(details.locator(".detailsnote")).toHaveText([note!]);
    await expect(details.locator(".detailshead")).toContainText("1 note");
  }
  await expectValuesFirst(columnDetails(grid, "region"), ["Counts", "Text order"]);
  // A column with no values says so in its first group, and has no note.
  await (await statsCell(grid, table, "legacy", "Column")).click();
  await expectNoValuesSaidFirst(columnDetails(grid, "legacy"));
  await expect(columnDetails(grid, "legacy").locator(".detailshead")).not.toContainText("reads as");
  await expect(columnDetails(grid, "legacy").locator(".detailshead")).not.toContainText(/\d notes?\b/);
  await (await statsCell(grid, table, "price", "Column")).click();
  await expect(columnDetails(grid, "price").locator(".detailshead")).toContainText(
    "text · reads as number",
  );
});

/**
 * The viewer's Columns page works with the keyboard only: its stats table is
 * one Tab stop, ↑ ↓ Home End move the active cell, Enter opens or closes the
 * column details, Escape closes them, and Tab skips them
 * (`expectStatsKeys`). `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("a viewer's Columns page selects with the keyboard only", async ({ window }) => {
  const grid = await openTallStats(window);
  await pickPage(window, grid, "Columns");
  await expectStatsKeys(window, grid, [statsTable(grid)]);
});

/**
 * A click on a page tab (`pointer`) and the *Switch Page* key (`command`) give
 * the page shown the focus, with no focus ring and no hover card: the stats
 * table on Columns, where ↓ moves the selected row at once, and the grid on
 * Rows, with its active cell where it was (`expectPageChoiceFocus`).
 * `comparison-columns.spec.ts` checks the comparison (parity).
 */
for (const by of PAGE_CHOICES) {
  test(`a viewer's page chosen by ${by} gets the focus`, async ({ window }) => {
    const grid = await openTallStats(window);
    await expectPageChoiceFocus(window, grid, [statsTable(grid)], { by });
  });
}

/**
 * Back on Rows by a click on its tab, a grid with no active cell makes the
 * first cell seen its active cell, as on open (`expectRowsClickStartsFresh`).
 * `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("a click on Rows gives a viewer's grid with no active cell its first cell seen", async ({
  window,
}) => {
  const grid = await openTallStats(window);
  await clearOpenSelection(window, grid);
  await expectRowsClickStartsFresh(window, grid);
});

/**
 * Cmd+C (Ctrl+C off a Mac) on the Columns page puts the active cell's value
 * on the clipboard as Excel and LibreOffice paste it, as the table writes it,
 * with no heading; a stat with no value is an empty cell (ADR-0114).
 * `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("Cmd+C on a viewer's Columns page copies the active cell", async ({
  clipboard,
  app,
  window,
}) => {
  const file = join(WORKSPACE, "copy-stats.csv");
  writeFileSync(file, "id,price,qty,note\n1,5,2,a\n2,7,3,b\n3,9,4,c\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 4);
  const table = statsTable(grid);
  /** Cmd+C on a clipboard emptied first, so each copy is seen. */
  const copied = async (): Promise<void> => {
    await app.evaluate(({ clipboard }) => clipboard.writeText("before"));
    await window.keyboard.press("ControlOrMeta+c");
  };

  await (await statsCell(grid, table, "qty", "Max")).click();
  await copied();
  await expect.poll(clipboard).toBe("4\r\n");
  // A text's max is copied as written; its mean is `–`: an empty cell.
  await window.keyboard.press("ArrowDown");
  await copied();
  await expect.poll(clipboard).toBe("c\r\n");
  await window.keyboard.press("ArrowRight");
  await copied();
  await expect.poll(clipboard).toBe("\r\n");
  await (await statsCell(grid, table, "note", "Column")).click();
  await copied();
  await expect.poll(clipboard).toBe("note\r\n");
});

/**
 * Cmd+C (Ctrl+C off a Mac) on a block of the Columns page copies its values
 * with no heading (ADR-0114).
 * `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("Cmd+C on a viewer's Columns page copies a block", async ({
  clipboard,
  app,
  window,
}) => {
  const file = join(WORKSPACE, "copy-block.csv");
  writeFileSync(file, "id,price,qty,note\n1,5,2,a\n2,7,3,b\n3,9,4,c\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 4);
  const table = statsTable(grid);
  const copied = async (): Promise<void> => {
    await app.evaluate(({ clipboard }) => clipboard.writeText("before"));
    await window.keyboard.press("ControlOrMeta+c");
  };

  // Min and Max of price and qty: four numbers, tab and line separated, no heading.
  await (await statsCell(grid, table, "price", "Min")).click();
  await (await statsCell(grid, table, "qty", "Max")).click({ modifiers: ["Shift"] });
  await copied();
  await expect.poll(clipboard).toBe("5\t9\r\n2\t4\r\n");
});

/**
 * On the Columns page, Shift+click selects the block between the cell and the
 * active cell, as in the grid, and a click on a stat's heading selects that
 * stat column; the ring and the column details stay (ADR-0114).
 * `comparison-columns.spec.ts` checks the comparison (parity).
 */
test("Shift+click on a viewer's Columns page selects a block, and a heading its stat column", async ({
  window,
}) => {
  const file = join(WORKSPACE, "block-stats.csv");
  writeFileSync(file, "id,price,qty,note\n1,5,2,a\n2,7,3,b\n3,9,4,c\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 4);
  const table = statsTable(grid);
  await expectStatsBlock(window, grid, [table], table);
});
