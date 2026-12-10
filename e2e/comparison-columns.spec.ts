/** The comparison's UI tests: the page switch and the Columns page, its stats, histograms and column details. */
import { copyFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type {
  ElectronApplication,
  FrameLocator,
  Locator,
  Page,
} from "@playwright/test";
import {
  placePair,
  UNEVEN_BLOCK,
} from "./files.ts";
import {
  differencesOnly,
  counted,
  expect,
  literal,
  pointSide,
  resize,
  runCommand,
  expectPageTabLook,
  tokenInk,
  test,
  WORKSPACE,
  expectBarStaysOnColumns,
  expectOnPage,
  expectPageSwitchKeys,
  expectSwitchWordsGoFirst,
  expectOnlyStats,
  expectStatsCounted,
  expectShownInColumns,
  columnsPage,
  expectStatsRow,
  expectStatsFit,
  expectStatsScrollInView,
  expectFixedHeading,
  manyColumnsCsv,
  NONE_MISSING,
  STATS_HEADINGS,
  pageTab,
  pickPage,
  expectStatsKeys,
  expectPageChoiceFocus,
  expectRowsClickStartsFresh,
  clearOpenSelection,
  TALL_STATS_CSV,
  NUMBER_DETAILS_CSV,
  expectLinkShowsRows,
  detailsHistogram,
  NOTES_CSV,
  expectFarAndBarLinks,
  COMPARISON_FAR_AND_BAR,
  statsTable,
  statsTableRow,
  statsCell,
  statsSelected,
  oneStatsCell,
  NO_STATS_CELL,
  expectDownShows,
  expectStatsBlock,
  LONG_NUMBER,
  columnDetails,
  expectClickShows,
  expectNoValuesSaidFirst,
  expectValuesFirst,
  marks,
} from "./vscode.ts";
import {
  COUNTS,
  swapSides,
  paneHeader,
  RED,
  GREEN,
  expectBold,
  expectNotBold,
  expectMarkedCharacter,
  inLightModern,
  compareFiles,
  press,
  drag,
  box,
} from "./comparison-shared.ts";

/**
 * One comparison of the uneven block: each old test is a step. The steps that change the pair or the window size come last.
 */
test("a comparison opens on Rows, and its page switch shows the Columns page with only the stats tables", async ({ app, window }) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);

  /**
   * A comparison opens on Rows. The Rows · Columns switch at the left end of the
   * bar shows the Columns page, which holds only the two files' stats tables: no
   * counts band and no file name over each side, and the column details. A
   * double-click on a column's row selects it and stays on the page (ADR-0109).
   * One code draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("a comparison opens on Rows, and its page switch shows the Columns page with only the stats tables", async () => {
    const rows = grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first();
    await expectPageSwitchKeys(window, grid, rows);

    // The lit page tab has the look of a switch that is on; the other has none (ADR-0101).
    await expectPageTabLook(grid, "Rows");
    await pickPage(window, grid, "Columns");
    await expectOnPage(grid, "Columns", rows);
    await expectPageTabLook(grid, "Columns");
    await expectOnlyStats(grid);

    // A double-click on a column's row selects it, and the page stays.
    const name = statsTable(grid, "Left file's column stats").locator(".statsnamed").last();
    const column = (await name.textContent())!;
    await name.dblclick();
    await expect(columnDetails(grid, column)).toBeVisible();
    await expect(pageTab(grid, "Columns")).toHaveAttribute("aria-selected", "true");
  });

  /**
   * In each pane of a comparison, a click on a column's type, or *Show in
   * Columns* in its ⋮, opens the Columns page at that column, selected in both
   * tables, with its [[column details]] open, as in a viewer (parity, ADR-0109).
   * The Rows page has no stats popover.
   */
  await test.step("a comparison's type click and Show in Columns open the Columns page at that column, from each pane", async () => {
  await pickPage(window, grid, "Rows");
    const tables = [
      statsTable(grid, "Left file's column stats"),
      statsTable(grid, "Right file's column stats"),
    ];

    await paneHeader(grid, "qty", "right").locator(".statsword").click();
    await expectShownInColumns(grid, tables, "qty");
    await expect(grid.getByRole("dialog")).toHaveCount(0);

    await pickPage(window, grid, "Rows");
    await paneHeader(grid, "customer", "left").locator(".statsword").click();
    await expectShownInColumns(grid, tables, "customer");

    await pickPage(window, grid, "Rows");
    await paneHeader(grid, "qty", "left").getByRole("button", { name: "⋮" }).click();
    await expect(grid.getByRole("menuitem").last()).toHaveText("Show in Columns");
    await grid.getByRole("menuitem").last().click();
    await expectShownInColumns(grid, tables, "qty");
    await expect(tables[0]!).toBeFocused();
  });

  /**
   * Nothing in the comparison's bar moves when the page changes. Go to column
   * stays dim in its place on the Columns page, with the hover card *On the Rows
   * page*. The difference arrows stay in their place and step through the columns
   * that differ there, and Alt+F5 on that page moves no cursor of the Rows page.
   * The other controls work on both pages. One code draws it on both sides, so
   * only this side checks it (ADR-0117).
   */
  await test.step("nothing in the comparison's bar moves on the Columns page, where Go to column is dim", async () => {
  await pickPage(window, grid, "Rows");
    const rows = grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first();
    const next = grid.getByRole("button", { name: "Next difference", exact: true });
    await expect(next).toBeEnabled();
    await expectBarStaysOnColumns(
      window,
      grid,
      rows,
      ["Go to column"],
      ["Previous difference", "Next difference"],
    );

    // The arrows' key on the Columns page moves no cursor of the Rows page.
    const cursor = grid.getByTestId("difference-cursor");
    await expect(cursor).toBeHidden();
    await pickPage(window, grid, "Columns");
    const details = columnDetails(grid);
    const shown = await details.getAttribute("aria-label");
    await press(window, "Alt+F5");
    // The press has gone through once the Columns page has moved to the next
    // column: had it moved the Rows page's cursor too, that move is done too.
    await expect(details).not.toHaveAttribute("aria-label", shown!);
    await pickPage(window, grid, "Rows");
    await expectOnPage(grid, "Rows", rows);
    await expect(cursor).toBeHidden();
    await press(window, "Alt+F5");
    await expect(cursor).toBeVisible();
  });

  /**
   * The page holds through a Refresh, and goes back to Rows when a side is
   * another file. The palette's *Switch Page* shows the other page of the tab in
   * front, each way.
   */
  await test.step("a comparison's page holds through a Refresh, goes back to Rows with another file, and the palette's Switch Page shows either page", async () => {
  await pickPage(window, grid, "Rows");
    const rows = grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first();
    await runCommand(window, "Captain Grid: Switch Page");
    await expectOnPage(grid, "Columns", rows);

    const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
    await refresh.click();
    await expect(refresh).toBeEnabled();
    await expectOnPage(grid, "Columns", rows);
    await runCommand(window, "Captain Grid: Switch Page");
    await expectOnPage(grid, "Rows", rows);

    await pageTab(grid, "Columns").click();
    await expectOnPage(grid, "Columns", rows);
    const other = right.replace(/\.xlsx$/, "-other.xlsx");
    copyFileSync(right, other);
    await pointSide(grid, "Right", other);
    await expect(
      grid.getByRole("combobox", { name: "Right file path", exact: true }),
    ).toHaveAttribute("title", new RegExp(`${basename(other)}$`));
    await expectOnPage(grid, "Rows", rows);
  });

  /**
   * In a narrow tab, the page switch drops its words and keeps its icons before
   * the arrows and the tools drop theirs, so it never pushes the tools off the
   * bar (spec *summary page*, user story 10). One code draws it on both sides, so
   * only this side checks it (ADR-0117).
   */
  await test.step("in a narrow tab, a comparison's page switch drops its words before the tools drop theirs", async () => {
    await counted(grid, COUNTS);
    await expectSwitchWordsGoFirst(app, window, grid);
  });
});
/**
 * On the Columns page of a comparison, Alt+F5, Shift+Alt+F5 and the
 * difference arrows move the selected row to the next or the previous column
 * that differs: a column with a stat that differs, or a column that only one
 * file has. They go round at the ends, and the column details follow. The bar
 * says how many columns differ, and each arrow's card says what it does on
 * this page (ADR-0109).
 */
test("on a comparison's Columns page, Alt+F5 and the arrows go to the next column that differs, and the bar counts them", async ({
  front,
  window,
}) => {
  const left = join(WORKSPACE, "step-stats-left.csv");
  const right = join(WORKSPACE, "step-stats-right.csv");
  // price differs, only the left file has note, and only the right file has tag.
  writeFileSync(left, "id,price,qty,note,kind\n1,5,2,a,x\n2,7,3,b,x\n3,9,4,c,x\n");
  writeFileSync(right, "id,price,qty,kind,tag\n1,5,2,x,t\n2,8,3,x,t\n3,9,4,x,t\n");
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 10);
  await expect(
    grid.locator(".bar").getByText("3 of 6 columns differ", { exact: true }),
  ).toBeVisible();
  const next = grid.getByRole("button", { name: "Next difference", exact: true });
  const previous = grid.getByRole("button", { name: "Previous difference", exact: true });
  await expect(next).toBeEnabled();
  await expect(previous).toBeEnabled();
  const leftTable = statsTable(grid, "Left file's column stats");
  await expect(columnDetails(grid, "id")).toBeVisible();

  await press(window, "Alt+F5");
  await expect(columnDetails(grid, "price")).toBeVisible();
  await expect.poll(() => statsSelected(leftTable)).toEqual(oneStatsCell("price/Column"));
  await next.click();
  await expect(columnDetails(grid, "note")).toBeVisible();
  await press(window, "Alt+F5");
  await expect(columnDetails(grid, "tag")).toBeVisible();
  // Round at the end, each way.
  await press(window, "Alt+F5");
  await expect(columnDetails(grid, "price")).toBeVisible();
  await press(window, "Shift+Alt+F5");
  await expect(columnDetails(grid, "tag")).toBeVisible();
  await previous.click();
  await expect(columnDetails(grid, "note")).toBeVisible();

  const card = grid.getByRole("tooltip");
  await next.hover();
  await expect(card.getByText("Next difference", { exact: true })).toBeVisible();
  await expect(
    card.getByText("Go to the next column that differs.", { exact: true }),
  ).toBeVisible();

  // The count is the Columns page's: the Rows page does not show it.
  await pickPage(window, grid, "Rows");
  await expect(
    grid.locator(".bar").getByText("3 of 6 columns differ", { exact: true }),
  ).toBeHidden();
});

/**
 * The Columns page shows each file's column stats side by side, by column
 * slot. A column only one file has is an empty row on the other side. A stat
 * that is not the same in the two files is marked. The stats count the rows
 * the filter lets through, which the status switches do not change.
 * `viewer-columns.spec.ts` checks the viewer's one table: each side asks its
 * engine for the stats by its own question (ADR-0117).
 */
test("a comparison's Columns page shows each file's column stats side by side, by column slot", async ({
  front,
  window,
}) => {
  const left = join(WORKSPACE, "stats-left.csv");
  const right = join(WORKSPACE, "stats-right.csv");
  writeFileSync(left, "id,price,note,kind\n1,5,a,x\n2,7,b,x\n3,9,c,x\n");
  writeFileSync(right, "id,price,kind\n1,5.5,x\n2,7.5,x\n3,12.5,x\n4,1.5,x\n");
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  const leftTable = statsTable(grid, "Left file's column stats");
  const rightTable = statsTable(grid, "Right file's column stats");

  await expectStatsCounted(grid, 7);
  // No Distribution column: the column details show it (ADR-0109).
  await expect(rightTable.getByRole("columnheader", { name: "Distribution" })).toHaveCount(0);
  // The two tables beside each other, top to top.
  // (A table wider than its half scrolls inside its part, so the parts are measured.)
  const parts = columnsPage(grid).locator(".columnssidepart");
  const leftBox = (await parts.first().boundingBox())!;
  const rightBox = (await parts.last().boundingBox())!;
  expect(rightBox.y).toBe(leftBox.y);
  expect(rightBox.x).toBeGreaterThanOrEqual(leftBox.x + leftBox.width);
  // The table's columns in the order the viewer has (parity).
  await expect(leftTable.getByRole("columnheader")).toHaveText(STATS_HEADINGS.split("\t"));
  await expect(rightTable.getByRole("columnheader")).toHaveText(STATS_HEADINGS.split("\t"));
  await expectStatsRow(grid, leftTable, "price", [
    "price",
    "int",
    "21",
    "all unique",
    "–",
    "5",
    "9",
    "7.00",
    NONE_MISSING,
    "7",
    "2.00",
  ]);
  await expectStatsRow(grid, rightTable, "price", [
    "price",
    "float",
    "27.0",
    "all unique",
    "–",
    "1.5",
    "12.5",
    "6.75",
    NONE_MISSING,
    "6.5",
    "4.57",
  ]);
  // The note column is the left file's only: its slot is an empty row on the right.
  await expectStatsRow(grid, leftTable, "note", [
    // The sign and the name are two flex items: their inner text is two lines.
    /^−\s+note$/,
    "text",
    "–",
    "all unique",
    "1",
    "a",
    "c",
    "–",
    NONE_MISSING,
    "–",
    "–",
  ]);
  await expect(leftTable.getByRole("row")).toHaveCount(1 + 4);
  await expect(rightTable.getByRole("row")).toHaveCount(1 + 4);
  await expect(rightTable.getByRole("row").nth(3).getByRole("gridcell")).toHaveText(
    Array<string>(11).fill(""),
  );
  // The type, the sum, the min, the max, the mean, the median and the std dev
  // differ in price; Distinct says *all unique* on both sides (3 values on the
  // left, 4 on the right), as the user reads it the same, so it is not marked.
  // Kind is the same in both files.
  const marked = (table: Locator, column: string) =>
    statsTableRow(grid, table, column).locator(".differs");
  await expect(marked(leftTable, "price")).toHaveText(["int", "21", "5", "9", "7.00", "7", "2.00"]);
  await expect(marked(rightTable, "price")).toHaveText([
    "float",
    "27.0",
    "1.5",
    "12.5",
    "6.75",
    "6.5",
    "4.57",
  ]);
  await expect(marked(rightTable, "price").first()).toHaveAttribute(
    "title",
    "Not the same in the other file",
  );
  // Only the id's sum, max, mean, median and std dev differ: both sides are all unique.
  await expect(marked(rightTable, "id")).toHaveText(["10", "4", "2.50", "2.5", "1.29"]);
  await expect(marked(leftTable, "kind")).toHaveCount(0);
  await expect(marked(rightTable, "kind")).toHaveCount(0);

  // The status switch does not change what a file holds: the unchanged rows are still counted.
  // It stands aside on this page, so it is set on the Rows page.
  await pickPage(window, grid, "Rows");
  await differencesOnly(grid);
  await pickPage(window, grid, "Columns");
  await expectStatsRow(grid, rightTable, "price", [
    "price",
    "float",
    "27.0",
    "all unique",
    "–",
    "1.5",
    "12.5",
    "6.75",
    NONE_MISSING,
    "6.5",
    "4.57",
  ]);

  // The filter narrows each file's rows.
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("[id] = 2");
  await filterBox.press("Enter");
  await expectStatsRow(grid, rightTable, "price", [
    "price",
    "float",
    "7.5",
    "1",
    "–",
    "7.5",
    "7.5",
    "7.50",
    NONE_MISSING,
    "7.5",
    "–",
  ]);
});

/**
 * The two files' stats tables fit the tab: at a common width and at a narrow
 * one, the page does not scroll sideways. A side whose table is wider than its
 * half scrolls sideways inside itself, the two sides still top to top, so a
 * slot still faces its partner. One code draws it on both sides, so only this
 * side checks it (ADR-0117).
 */
test("a comparison's two stats tables fit the tab, at a common width and a narrow one", async ({
  app,
  window,
}) => {
  const long = "a value long enough to make a wide column";
  const header = "id,price,note,kind,place";
  const left = join(WORKSPACE, "wide-stats-left.csv");
  const right = join(WORKSPACE, "wide-stats-right.csv");
  writeFileSync(left, `${header}\n1,5,${long} 1,x,Oslo\n2,7,${long} 2,y,Bergen\n`);
  writeFileSync(right, `${header}\n1,5.5,${long} 1,x,Oslo\n2,7.5,${long} 3,y,Tromsø\n`);
  await resize(app, window, 1280);
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 10);
  await expectStatsFit(grid);

  await resize(app, window, 700);
  await expect.poll(() => expectStatsFit(grid)).toBe(true);
  // The rows still face each other: the same slot at the same height on both sides.
  const place = async (table: string) =>
    (await statsTableRow(grid, statsTable(grid, table), "place").boundingBox())!.y;
  expect(await place("Right file's column stats")).toBe(await place("Left file's column stats"));
});

/**
 * One comparison of a changed price and qty: each old test is a step. The first step reads the opening state.
 */
test("a comparison's Columns page opens on the cursor cell's column, and a click on a cell shows its column details", async ({ clipboard, front, app, window }) => {
  const left = join(WORKSPACE, "select-stats-left.csv");
  const right = join(WORKSPACE, "select-stats-right.csv");
  writeFileSync(left, "id,price,qty,note\n1,5,2,a\n2,7,3,b\n3,9,4,c\n");
  writeFileSync(right, "id,price,qty,note\n1,5,2,a\n2,8,3,b\n3,9,5,c\n");
  const grid = await compareFiles(window, left, right);

  /**
   * The Columns page opens with the active cell on the name cell of the Rows
   * page's cursor cell's column, in the left table, with its column details open.
   * A click on a cell of either table selects that cell alone and rings it, in
   * that table only, and shows its column's details at once: one panel, with a
   * value column for each file (ADR-0114). One ↓ moves the active cell down in
   * its stat column, and the details follow at once. Each page keeps its own
   * selection: the cell selected on the Rows page is still the one selected
   * there. One code draws it on both sides, so only this side checks it
   * (ADR-0117).
   */
  await test.step("a comparison's Columns page opens on the cursor cell's column, and a click on a cell shows its column details", async () => {
    const seven = grid.getByRole("gridcell", { name: "7", exact: true });
    const unpicked = await marks(seven);
    await seven.click();
    // The pointer leaves in steps: after one jump out of the webview, the webview does not always hear it.
    await window.mouse.move(0, 0, { steps: 10 });
    await expect.poll(() => marks(seven)).not.toBe(unpicked);
    // Read the marks when the pointer has left the cell: a hover shades it too.
    await expect.poll(() => seven.evaluate((cell) => cell.matches(":hover"))).toBe(false);
    const onRows = await marks(seven);

    await pickPage(window, grid, "Columns");
    await expectStatsCounted(grid, 8);
    const tables = [
      statsTable(grid, "Left file's column stats"),
      statsTable(grid, "Right file's column stats"),
    ];
    await expect.poll(() => statsSelected(tables[0]!)).toEqual(oneStatsCell("price/Column"));
    await expect.poll(() => statsSelected(tables[1]!)).toEqual(NO_STATS_CELL);
    await expect(columnDetails(grid, "price")).toBeVisible();

    await expectClickShows(grid, tables, tables[1]!, "qty", "Min");
    const details = columnDetails(grid, "qty");
    await expect(details.getByRole("heading")).toHaveText([
      "Distribution · select-stats-left.csv up · select-stats-right.csv down",
      "Counts and sum",
      "Range and spread",
      // 2, 3, 4 and 2, 3, 5: no value twice, so a number has no Values group.
    ]);
    // One value column for each file; the max differs: ≠, and the value marked on each side.
    const max = details.locator("tr", { hasText: "Max" });
    await expect(max).toHaveText("Max≠45");
    await expect(max.locator(".differs")).toHaveCount(2);
    // The panel is on the side bar colour, not the page's.
    await expect(details).toHaveCSS(
      "background-color",
      await tokenInk(details, "--vscode-sideBar-background"),
    );
    await (await statsCell(grid, tables[0]!, "qty", "Column")).click();
    await expect(details).toBeVisible();
    // The cell is in the left table only, and no row is filled.
    await expect.poll(() => statsSelected(tables[0]!)).toEqual(oneStatsCell("qty/Column"));
    await expect.poll(() => statsSelected(tables[1]!)).toEqual(NO_STATS_CELL);
    for (const table of tables) {
      await expect(table.locator(".picked")).toHaveCount(0);
    }
    // A click on a stat cell of the right table, then one ↓: the details follow at once, in the same stat column.
    await expectClickShows(grid, tables, tables[1]!, "price", "Max");
    await expectDownShows(window, grid, tables, tables[1]!);
    // A double-click does what a click does: the page stays.
    await (await statsCell(grid, tables[0]!, "id", "Column")).dblclick();
    await expect(columnDetails(grid, "id")).toBeVisible();
    await expect(pageTab(grid, "Columns")).toHaveAttribute("aria-selected", "true");

    await pickPage(window, grid, "Rows");
    await window.mouse.move(0, 0, { steps: 10 });
    await expect.poll(() => marks(seven)).toBe(onRows);
    // Back on the Columns page, the active cell is where the user left it, in the left table.
    await pickPage(window, grid, "Columns");
    await expect.poll(() => statsSelected(tables[0]!)).toEqual(oneStatsCell("id/Column"));
    await expect.poll(() => statsSelected(tables[1]!)).toEqual(NO_STATS_CELL);
  });

  /**
   * Cmd+C (Ctrl+C off a Mac) on a block of a comparison's Columns page copies its
   * values with no heading, from the table that holds the block (ADR-0114). One
   * code draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("Cmd+C on a comparison's Columns page copies a block of its table", async () => {
    await pickPage(window, grid, "Columns");
    await expectStatsCounted(grid, 8);
    const tables = [
      statsTable(grid, "Left file's column stats"),
      statsTable(grid, "Right file's column stats"),
    ];
    const copied = async (): Promise<void> => {
      await app.evaluate(({ clipboard }) => clipboard.writeText("before"));
      await window.keyboard.press("ControlOrMeta+c");
    };

    await (await statsCell(grid, tables[1]!, "price", "Min")).click();
    await (await statsCell(grid, tables[1]!, "qty", "Max")).click({ modifiers: ["Shift"] });
    await copied();
    await expect.poll(clipboard).toBe("5\t9\r\n2\t5\r\n");
    await (await statsCell(grid, tables[0]!, "price", "Min")).click();
    await (await statsCell(grid, tables[0]!, "qty", "Max")).click({ modifiers: ["Shift"] });
    await copied();
    await expect.poll(clipboard).toBe("5\t9\r\n2\t4\r\n");
  });

  /**
   * On the Columns page, Shift+click selects the block between the cell and the
   * active cell, in the one table that holds it, as a block is in one pane of the
   * grid; a click on a stat's heading selects that stat column, in that table
   * only. Shift+click in the other table acts as a plain click there (ADR-0114).
   * One code draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("Shift+click on a comparison's Columns page selects a block in one table, and a heading its stat column", async () => {
    await pickPage(window, grid, "Columns");
    await expectStatsCounted(grid, 8);
    const tables = [
      statsTable(grid, "Left file's column stats"),
      statsTable(grid, "Right file's column stats"),
    ];
    await expectStatsBlock(window, grid, tables, tables[1]!);
    // Shift+click in the other table: a plain click there, the one cell alone.
    await (await statsCell(grid, tables[0]!, "qty", "Max")).click({ modifiers: ["Shift"] });
    await expect.poll(() => statsSelected(tables[0]!)).toEqual(oneStatsCell("qty/Max"));
    await expect.poll(() => statsSelected(tables[1]!)).toEqual(NO_STATS_CELL);
    await expect(columnDetails(grid, "qty")).toBeVisible();
  });
});
/**
 * A number column's details in a comparison: the two files' histograms,
 * mirrored at shared edges, every group of a number with a value column for
 * each file, a ≠ before a stat that differs, and, where both files' value lists
 * are complete, a value only one file has marked removed or added. One code
 * draws it on both sides, so only this side checks it (ADR-0117).
 */
test("a comparison's number column details show both histograms, the ≠ marks and the added and removed values", async ({
  window,
}) => {
  const left = join(WORKSPACE, "number-details-left.csv");
  const right = join(WORKSPACE, "number-details-right.csv");
  writeFileSync(left, NUMBER_DETAILS_CSV);
  // 10 becomes 7, and one 0 becomes 1: one zero and a new value.
  writeFileSync(right, NUMBER_DETAILS_CSV.replace("6,10", "6,7").replace("8,0", "8,1"));
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 4);
  const table = statsTable(grid, "Left file's column stats");
  await (await statsCell(grid, table, "n", "Column")).click();
  const details = columnDetails(grid, "n");
  await expect(details.getByRole("heading")).toHaveText([
    "Distribution · number-details-left.csv up · number-details-right.csv down",
    "Counts and sum",
    "Range and spread",
    "All 5 values and top 5 of 6 · part of all rows",
  ]);
  // Distinct and Missing are the first two lines of the counts, under the two files' names.
  await expect(details.locator(".detailsgroup").nth(1).locator("tbody th")).toHaveText([
    "Distinct",
    "Missing",
    "Zeros",
    "Negative",
    "Sum",
    "Mean",
  ]);
  await expect(details.locator(".detailsbars")).toHaveCount(2);
  await expect(details.locator("tr", { hasText: "Zeros" })).toHaveText("Zeros≠21");
  await expect(details.locator("tr", { hasText: "Negative" })).toHaveText("Negative11");
  await expect(details.locator("tr", { hasText: "Max" }).first()).toHaveText("Max≠107");
  // The right file's list is not complete (6 values), so no value is added or removed.
  const values = details.locator("tbody tr:has(.detailsvaluename)");
  await expect(values.first()).toHaveText("438%38%");
  await expect(values.filter({ hasText: /^0/ })).toHaveText("0≠25%13%");
  await expect(values.filter({ hasText: /^10/ })).toHaveText("1013%below top 5");
});

/**
 * A bar of one file's histogram and a common value in a comparison's column
 * details open the Rows page, their condition added to the filter of the
 * comparison with `and`. One code draws it on both sides, so only this side
 * checks it (ADR-0117).
 */
test("a comparison's histogram bar or common value opens the Rows page filtered", async ({
  window,
}) => {
  const left = join(WORKSPACE, "linked-left.csv");
  const right = join(WORKSPACE, "linked-right.csv");
  writeFileSync(left, NUMBER_DETAILS_CSV);
  // The right file's 10 is 7: its last bar holds the 7.
  writeFileSync(right, NUMBER_DETAILS_CSV.replace("6,10", "6,7"));
  const grid = await compareFiles(window, left, right);
  const columns = async () => {
    await pickPage(window, grid, "Columns");
    await expectStatsCounted(grid, 4);
    const table = statsTable(grid, "Left file's column stats");
    await (await statsCell(grid, table, "n", "Column")).click();
    return columnDetails(grid, "n");
  };
  await columns();
  // The two files share their edges, -2 to 10. The link writes the bar's edges
  // short, as its hover card says them, and shows the right file's 1 row.
  const seven = detailsHistogram(grid, "linked-right.csv").locator("rect").nth(14);
  await expect(seven.locator("title")).toHaveText(
    "6.4 – 7: linked-left.csv 0 rows · linked-right.csv 1 row",
  );
  await expectLinkShowsRows(grid, seven, "[n] > 6.4 and [n] <= 7", "1 of 8");
  // The user's filter stays: the value's condition is added to it.
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.fill("[id] > 3");
  await filterBox.press("Enter");
  await expectLinkShowsRows(
    grid,
    (await columns()).getByRole("button", { name: "4", exact: true }),
    "[id] > 3 and [n] = 4",
    "2 of 8",
  );
});

/**
 * One comparison of the notes file and a changed copy: each old test is a step.
 */
test("a comparison's column details name each note by its file, or say it once", async ({ window }) => {
  const left = join(WORKSPACE, "far-links-left.csv");
  const right = join(WORKSPACE, "far-links-right.csv");
  writeFileSync(left, NOTES_CSV);
  // The right file has no far value and no `n/a`.
  writeFileSync(right, NOTES_CSV.replace('20,1000,n/a,EU,', '20,20,"20,5",EU,'));
  const grid = await compareFiles(window, left, right);

  /**
   * A comparison's column details give the notes of each file: a note both files
   * have is said once, and any other after its file's name. One code draws it on
   * both sides, so only this side checks it (ADR-0117).
   */
  await test.step("a comparison's column details name each note by its file, or say it once", async () => {
    await pickPage(window, grid, "Columns");
    await expectStatsCounted(grid, 10);
    const table = statsTable(grid, "Left file's column stats");
    await (await statsCell(grid, table, "price", "Column")).click();
    const price = columnDetails(grid, "price");
    await expect(price.locator(".detailshead")).toContainText("text · reads as number");
    await expect(price.locator(".detailsnote")).toHaveText([
      /^far-links-left\.csv: 95% of the values read as numbers with a decimal comma\. 1 does not\.$/,
      /^far-links-right\.csv: All values read as numbers with a decimal comma\.$/,
    ]);
    await expect(price.locator(".detailshead")).toContainText("2 notes");
    await (await statsCell(grid, table, "n", "Column")).click();
    await expect(columnDetails(grid, "n").locator(".detailsnote")).toHaveText([
      /^far-links-left\.csv: 1 value is far above the rest\./,
    ]);
    await expect(columnDetails(grid, "n").locator(".detailshead")).toContainText("1 note");
    await (await statsCell(grid, table, "region", "Column")).click();
    await expect(columnDetails(grid, "region").locator(".detailsnote")).toHaveText([
      "One value in every row: “EU”.",
    ]);
    await expectValuesFirst(columnDetails(grid, "region"), ["Counts", "Text order"]);
    // A column with no values in either file says so once, in its first group, and has no note.
    await (await statsCell(grid, table, "legacy", "Column")).click();
    await expectNoValuesSaidFirst(columnDetails(grid, "legacy"));
    await expect(columnDetails(grid, "legacy").locator(".detailshead")).not.toContainText(/\d notes?\b/);
  });

  /**
   * The two files' histograms are mirrored at shared edges (ADR-0111): the left
   * file's bars up and the right file's down, over one axis, and the title says
   * which file is which. Each file keeps its own far values: only the left file
   * has one, and its link has the left file's square. The far link and a bar of
   * the right file each open the Rows page with the rows they count. The left row
   * 20 is removed and the right's added, so the comparison has 21 rows. One code
   * draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("a comparison's mirrored histogram, far count and bar open the Rows page with their rows", async () => {
    const filterBox = grid.getByRole("textbox", { name: "Filter" });
    const open = async () => {
      await filterBox.fill("");
      await filterBox.press("Enter");
      await pickPage(window, grid, "Columns");
      await expectStatsCounted(grid, 10);
      const table = statsTable(grid, "Left file's column stats");
      await (await statsCell(grid, table, "n", "Column")).click();
      return columnDetails(grid, "n");
    };
    const details = await open();
    await expect(details.getByRole("heading").first()).toHaveText(
      "Distribution · far-links-left.csv up · far-links-right.csv down",
    );
    // The right file's bars hang from the axis: each starts at the top.
    const down = detailsHistogram(grid, "far-links-right.csv").locator("rect");
    await expect(down.first()).toHaveAttribute("y", "0");
    await expect(details.locator(".detailsends")).toHaveCount(1);
    await expectFarAndBarLinks(grid, open, "1 of 21", COMPARISON_FAR_AND_BAR);
  });
});
/**
 * At shared edges, a value past its own file's fence is in no bar, also where
 * the other file's range reaches past it (ADR-0111). The left file is 1 to 40
 * and three 100s, which are far above its fence of 96; the right file is 1 to
 * 200. The bar from 90.6 to 100.5 holds none of the left file's rows, and the
 * left file's far link is at the high end of the axis.
 */
test("a comparison's bar at shared edges holds no far value of a file", async ({ window }) => {
  const left = join(WORKSPACE, "far-in-bar-left.csv");
  const right = join(WORKSPACE, "far-in-bar-right.csv");
  const rows = (values: number[]) =>
    `code,n\n${values.map((value, at) => `k${at},${value}\n`).join("")}`;
  writeFileSync(left, rows([...Array.from({ length: 40 }, (_, at) => at + 1), 100, 100, 100]));
  writeFileSync(right, rows(Array.from({ length: 200 }, (_, at) => at + 1)));
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 4);
  const table = statsTable(grid, "Left file's column stats");
  await (await statsCell(grid, table, "n", "Column")).click();
  const bars = detailsHistogram(grid, "far-in-bar-left.csv").locator("rect");
  await expect(bars.nth(9).locator("title")).toHaveText(
    "90.6 – 100.5: far-in-bar-left.csv 0 rows · far-in-bar-right.csv 10 rows",
  );
  const high = columnDetails(grid, "n").locator(".detailsend").last();
  await expect(high).toHaveText("2003 far above ›");
  await expect(high.locator(".detailssquare.left")).toHaveCount(1);
});

/**
 * A comparison's Columns page works with the keyboard only: each stats table is
 * one Tab stop, Tab goes from the left table to the right one and takes the
 * active cell there, ↑ ↓ Home End move the active cell, Enter opens or closes
 * the column details, Escape closes them, and Tab skips them
 * (`expectStatsKeys`). One code draws it on both sides, so only this side
 * checks it (ADR-0117).
 */
test("a comparison's Columns page selects with the keyboard only", async ({ window }) => {
  const left = join(WORKSPACE, "tall-stats-left.csv");
  const right = join(WORKSPACE, "tall-stats-right.csv");
  writeFileSync(left, TALL_STATS_CSV);
  writeFileSync(right, TALL_STATS_CSV);
  const grid = await compareFiles(window, left, right);
  await expect(paneHeader(grid, "c01", "left")).toBeVisible();
  await pickPage(window, grid, "Columns");
  await expectStatsKeys(window, grid, [
    statsTable(grid, "Left file's column stats"),
    statsTable(grid, "Right file's column stats"),
  ]);
});

/**
 * A click on a page tab gives the page shown the focus, with no focus ring and
 * no hover card: the left stats table on Columns, where ↓ moves the selected
 * row of both tables at once, and on Rows the grid that had the focus last,
 * here the right one, with its active cell where it was
 * (`expectPageChoiceFocus`). The *Switch Page* key shows the page by the same
 * route, so it has no test of its own. One code draws it on both sides, so
 * only this side checks it (ADR-0117).
 */
test("a comparison's page chosen by pointer gets the focus", async ({ window }) => {
  const left = join(WORKSPACE, "page-pointer-left.csv");
  const right = join(WORKSPACE, "page-pointer-right.csv");
  writeFileSync(left, TALL_STATS_CSV);
  writeFileSync(right, TALL_STATS_CSV);
  const grid = await compareFiles(window, left, right);
  await expect(paneHeader(grid, "c01", "left")).toBeVisible();
  await expectPageChoiceFocus(
    window,
    grid,
    [statsTable(grid, "Left file's column stats"), statsTable(grid, "Right file's column stats")],
    { nth: 1 },
  );
});

/**
 * Back on Rows by a click on its tab, the left grid with no active cell makes
 * the first cell seen its active cell, as on open
 * (`expectRowsClickStartsFresh`). One code draws it on both sides, so only this
 * side checks it (ADR-0117).
 */
test("a click on Rows gives a comparison's grid with no active cell its first cell seen", async ({
  window,
}) => {
  const left = join(WORKSPACE, "rows-fresh-left.csv");
  const right = join(WORKSPACE, "rows-fresh-right.csv");
  writeFileSync(left, TALL_STATS_CSV);
  writeFileSync(right, TALL_STATS_CSV);
  const grid = await compareFiles(window, left, right);
  await expect(paneHeader(grid, "c01", "left")).toBeVisible();
  await clearOpenSelection(window, grid);
  await expectRowsClickStartsFresh(window, grid);
});

/**
 * Cmd+C (Ctrl+C off a Mac) on the Columns page puts the active cell's value on
 * the clipboard as Excel and LibreOffice paste it, from the table that holds
 * it, as the table writes it, with no heading (ADR-0114). A stat with no value,
 * and a cell of the side whose file does not have the column, is empty. One
 * code draws it on both sides, so only this side checks it (ADR-0117).
 */
test("Cmd+C on a comparison's Columns page copies the active cell of its table", async ({
  clipboard,
  app,
  window,
}) => {
  const left = join(WORKSPACE, "copy-stats-left.csv");
  const right = join(WORKSPACE, "copy-stats-right.csv");
  writeFileSync(left, "id,price,qty,note\n1,5,2,a\n2,7,3,b\n3,9,4,c\n");
  writeFileSync(right, "id,price,qty\n1,5,2\n2,8,3\n3,9,5\n");
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  // The right file has no `note`: its row there is empty and counts nothing.
  await expectStatsCounted(grid, 7);
  const tables = [
    statsTable(grid, "Left file's column stats"),
    statsTable(grid, "Right file's column stats"),
  ];
  /** Cmd+C on a clipboard emptied first, so each copy is seen. */
  const copied = async (): Promise<void> => {
    await app.evaluate(({ clipboard }) => clipboard.writeText("before"));
    await window.keyboard.press("ControlOrMeta+c");
  };

  await (await statsCell(grid, tables[1]!, "qty", "Max")).click();
  await copied();
  await expect.poll(clipboard).toBe("5\r\n");

  await (await statsCell(grid, tables[0]!, "qty", "Max")).click();
  await copied();
  await expect.poll(clipboard).toBe("4\r\n");
  await window.keyboard.press("ArrowLeft");
  await copied();
  await expect.poll(clipboard).toBe("2\r\n");

  // A number has no length: an empty cell.
  await (await statsCell(grid, tables[0]!, "qty", "Length")).click();
  await copied();
  await expect.poll(clipboard).toBe("\r\n");

  // The right file does not have `note`: Tab takes the active cell to its empty row.
  await (await statsCell(grid, tables[0]!, "note", "Column")).click();
  await copied();
  await expect.poll(clipboard).toBe("note\r\n");
  await window.keyboard.press("Tab");
  await copied();
  await expect.poll(clipboard).toBe("\r\n");
});

/**
 * One comparison of a wide and a narrow stats table: each old test is a step. The steps that move the divider, the window or the sides come last.
 */
test("a comparison's two stats tables scroll sideways together, each to its own end", async ({ app, window }) => {
  const grid = await wideAndNarrowStats(app, window, "shared-sideways");

  /**
   * Each side's stats table has its own fixed heading, frozen at B2, on both
   * axes. A scroll down or sideways on one side moves the other. In a dark
   * theme and a light one. One code draws it on both sides, so only this side
   * checks it (ADR-0117).
   */
  await test.step("each side of a comparison keeps its stats table's fixed heading on both axes", async () => {
    await expectFixedHeading(window, grid);
  });

  /**
   * Two stats tables taller than the page scroll inside their parts, and down
   * together to their ends, also where only one of them scrolls sideways; each
   * sideways scroll bar is in view with the page at its top.
   */
  await test.step("a comparison's tall stats tables scroll down together, their sideways scroll bars in view", async () => {
    await expectStatsScrollInView(grid);
  });

  /**
   * A comparison's two stats tables share one sideways offset, as the panes of
   * the Rows page do (ADR-0021, amendment *the Columns page shares the offset
   * too*): a scrollbar or a sideways wheel on either table moves both. The
   * narrower table stops at its own right edge and the wider one continues.
   * When the wider table moves back to the left, it moves from its own place,
   * and a drag of the narrower table's scrollbar moves both back from there.
   */
  await test.step("a comparison's two stats tables scroll sideways together, each to its own end", async () => {
    const [wide, narrow] = await sidewaysTravels(grid);
    expect(wide).toBeGreaterThan(narrow + 100);
    expect(narrow).toBeGreaterThan(100);
    const parts = columnsPage(grid).locator(".columnssidepart");
    const scrollTo = (at: number, left: number) =>
      parts.nth(at).evaluate((part, left) => {
        part.scrollLeft = left;
      }, left);

    // A scrollbar drag on either side moves the other side the same distance.
    await scrollTo(0, 80);
    await expect.poll(() => sidewaysAt(grid)).toEqual([80, 80]);
    await scrollTo(1, 30);
    await expect.poll(() => sidewaysAt(grid)).toEqual([30, 30]);
    // A sideways wheel over either side moves both.
    for (const at of [1, 0]) {
      const before = (await sidewaysAt(grid))[0]!;
      const held = await box(parts.nth(at));
      await window.mouse.move(held.x + held.width / 2, held.y + held.height / 2);
      await window.mouse.wheel(40, 0);
      await expect
        .poll(async () => {
          const [left, right] = await sidewaysAt(grid);
          return left === right && left! > before;
        })
        .toBe(true);
    }

    // To the wide side's end: the narrow side stops at its own end.
    await scrollTo(0, wide);
    await expect.poll(() => sidewaysAt(grid)).toEqual([wide, narrow]);
    // The wide side moved 40 pixels to the left: it moves from its own place,
    // and the narrow side stays at its end.
    await scrollTo(0, wide - 40);
    await expect.poll(() => sidewaysAt(grid)).toEqual([wide - 40, narrow]);
    // A drag of the narrow side's scrollbar to the left moves both from there.
    await scrollTo(1, narrow - 30);
    await expect.poll(() => sidewaysAt(grid)).toEqual([narrow - 30, narrow - 30]);
  });

  /**
   * The Columns page holds its own sideways offset, apart from the Rows page's.
   * Each page keeps its offset while the other one shows.
   */
  await test.step("a comparison's Columns page and Rows page each keep their own sideways offset", async () => {
    await pickPage(window, grid, "Rows");
    const rails = grid.locator(".rail");
    const railsAt = () => rails.evaluateAll((all) => all.map((rail) => Math.round(rail.scrollLeft)));
    await rails.first().evaluate((rail) => {
      rail.scrollLeft = 200;
    });
    await expect.poll(railsAt).toEqual([200, 200]);

    await pickPage(window, grid, "Columns");
    await columnsPage(grid)
      .locator(".columnssidepart")
      .first()
      .evaluate((part) => {
        part.scrollLeft = 90;
      });
    await expect.poll(() => sidewaysAt(grid)).toEqual([90, 90]);

    await pickPage(window, grid, "Rows");
    await expect.poll(railsAt).toEqual([200, 200]);
    await pickPage(window, grid, "Columns");
    await expect.poll(() => sidewaysAt(grid)).toEqual([90, 90]);
  });

  /**
   * A divider drag or a window resize changes how far each stats table can
   * scroll sideways. Each side is then at the shared offset again, clamped to
   * its new travel: a side that became narrower moves to the offset, or to
   * its end. The offset stays inside what the wider side can reach.
   */
  await test.step("a divider drag or a window resize puts each stats table at the shared offset again", async () => {
    const parts = columnsPage(grid).locator(".columnssidepart");
    /** Whether each side is at `offset`, or at its own end where that is nearer. */
    const clampedTo = async (offset: number) => {
      const travels = await sidewaysTravels(grid);
      const lefts = await sidewaysAt(grid);
      return lefts.every((left, at) => Math.abs(left - Math.min(offset, travels[at]!)) <= 1);
    };
    await parts.first().evaluate((part) => {
      part.scrollLeft = part.scrollWidth;
    });
    const [wide, narrow] = await sidewaysTravels(grid);
    await expect.poll(() => clampedTo(wide!)).toBe(true);

    // The left side wider and the right side narrower: the offset comes back
    // to the left side's new end, and the right side moves to its new end.
    await drag(window, grid.getByTestId("columns-divider"), 200);
    await expect.poll(async () => (await sidewaysTravels(grid))[1]).toBeGreaterThan(narrow! + 100);
    const dragged = (await sidewaysTravels(grid))[0]!;
    expect(dragged).toBeLessThan(wide! - 100);
    await expect.poll(() => clampedTo(dragged)).toBe(true);

    // A narrower window: both sides can scroll further. The offset stays, and
    // each side is at it, or at its own end.
    const before = await sidewaysTravels(grid);
    await resize(app, window, 1200);
    await expect
      .poll(async () => (await sidewaysTravels(grid)).every((travel, at) => travel > before[at]!))
      .toBe(true);
    await expect.poll(() => clampedTo(dragged)).toBe(true);
    // The right side at the offset or its end: it moved on from where it was.
    expect((await sidewaysAt(grid))[1]).toBeGreaterThan(before[1]!);
  });

  /**
   * A swap of the sides, or a new filter, while the Columns page is scrolled
   * sideways draws both stats tables again. The two tables then stay at one
   * shared offset (spec stories 19 and 20).
   */
  await test.step("a swap of the sides or a filter change keeps both stats tables at one shared offset", async () => {
    const parts = columnsPage(grid).locator(".columnssidepart");
    await parts.first().evaluate((part) => {
      part.scrollLeft = 70;
    });
    await expect.poll(() => sidewaysAt(grid)).toEqual([70, 70]);
    /** Whether both sides are at the same sideways offset. */
    const shared = async () => {
      const [left, right] = await sidewaysAt(grid);
      return left === right;
    };

    await swapSides(grid).click();
    await expectStatsCounted(grid, 120);
    await expect.poll(shared).toBe(true);
    // A scrollbar drag after the swap still moves both.
    await parts.nth(1).evaluate((part) => {
      part.scrollLeft = 50;
    });
    await expect.poll(() => sidewaysAt(grid)).toEqual([50, 50]);

    // Each row holds "b" after its first value, so this filter keeps every row.
    const filterBox = grid.getByRole("textbox", { name: "Filter" });
    await filterBox.pressSequentially("b");
    await filterBox.press("Enter");
    await expectStatsCounted(grid, 120);
    await expect.poll(shared).toBe(true);
    await parts.first().evaluate((part) => {
      part.scrollLeft = 30;
    });
    await expect.poll(() => sidewaysAt(grid)).toEqual([30, 30]);
  });
});
/**
 * A comparison on its Columns page, counted, whose left stats table can
 * scroll much further sideways than its right one. The two tables are equally
 * wide (each stat column is as wide as its wider side), and the left file's
 * first column holds a long number, so each table is wider than its side. The
 * divider then makes the left side narrower than the right one. The files are
 * named from `name`.
 */
async function wideAndNarrowStats(
  app: ElectronApplication,
  window: Page,
  name: string,
): Promise<FrameLocator> {
  const left = join(WORKSPACE, `${name}-left.csv`);
  const right = join(WORKSPACE, `${name}-right.csv`);
  writeFileSync(left, manyColumnsCsv(60, LONG_NUMBER));
  writeFileSync(right, manyColumnsCsv(60, "1"));
  await resize(app, window, 1400);
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 120);
  await drag(window, grid.getByTestId("columns-divider"), -300);
  return grid;
}

/** Each stats part's sideways scroll, left then right, rounded to the pixel. */
function sidewaysAt(grid: FrameLocator): Promise<number[]> {
  return columnsPage(grid)
    .locator(".columnssidepart")
    .evaluateAll((all) => all.map((part) => Math.round(part.scrollLeft)));
}

/** How far each stats part can scroll sideways, left then right. */
function sidewaysTravels(grid: FrameLocator): Promise<number[]> {
  return columnsPage(grid)
    .locator(".columnssidepart")
    .evaluateAll((all) => all.map((part) => Math.round(part.scrollWidth - part.clientWidth)));
}

/**
 * A marked stat keeps its mark under the active cell's ring and the hover shade,
 * which draw over it as over a changed cell of the Rows page. Cmd+C on the
 * cell copies the marked Missing as written, not the characters marked.
 */
test("a comparison's Columns page keeps a marked stat's mark when selected, and copies it", async ({
  clipboard,
  app,
  window,
}) => {
  await inLightModern(
    window,
    "stats-marked-picked",
    { left: "id,note\n1,a\n2,\n", right: "id,note\n1,a\n2,b\n" },
    async (grid) => {
      await pickPage(window, grid, "Columns");
      await expectStatsCounted(grid, 4);
      await app.evaluate(({ clipboard }) => clipboard.clear());
      const missing = await statsCell(
        grid,
        statsTable(grid, "Left file's column stats"),
        "note",
        "Missing",
      );
      // The ring's left and top edges, layers of the stat's shadow on its neighbours' grid lines.
      const red = literal(RED.ink);
      const ring = new RegExp(`${red} -1px 0px 0px 0px, ${red} 0px -1px 0px 0px`);
      await expect(missing).toHaveClass(/\bdiffers\b/);
      await expect(missing).toHaveCSS("box-shadow", ring);
      const unmarked = await missing.evaluate((cell) => getComputedStyle(cell).boxShadow);

      await missing.hover();
      await expect(missing, "hovered").not.toHaveCSS("box-shadow", unmarked);
      await expect(missing, "hovered").toHaveCSS("box-shadow", ring);
      await expect(missing, "hovered").toHaveCSS("background-color", RED.fill);

      await missing.click();
      await window.mouse.move(0, 0);
      await expect(missing, "selected").toHaveClass(/\bringed\b/);
      await expect(missing, "selected").not.toHaveCSS("box-shadow", unmarked);
      await expect(missing, "selected").toHaveCSS("box-shadow", ring);
      await expect(missing, "selected").toHaveCSS("background-color", RED.fill);

      await window.keyboard.press("ControlOrMeta+c");
      await expect.poll(clipboard).toBe("1 (50%)\r\n");
    },
  );
});

/**
 * Inside a stat of the Columns page that differs, only the characters that
 * changed are marked, in the side's changed ink and bold with no fill
 * (ADR-0110), by the grid's character rule (`5,138.9`**`7`** /
 * `5,138.9`**`4`**). Where one side lacks characters, nothing is drawn there.
 * Two texts that share less than half of the longer one mark nothing, as on
 * the Rows page (ADR-0109). Missing's count and share are marked where they
 * changed. The cell's text stays the stat as written. The column details mark
 * a value that differs by the same rule.
 */
test("a comparison's Columns page marks only the characters of a stat that changed", async ({
  window,
}) => {
  await inLightModern(
    window,
    "stats-characters",
    {
      left: "id,price,note\n1,5138.97,a\n2,5138.97,b\n",
      right: "id,price,note\n1,5138.94,a\n2,5138.94,\n",
    },
    async (grid) => {
      await pickPage(window, grid, "Columns");
      await expectStatsCounted(grid, 6);
      const tables = {
        left: statsTable(grid, "Left file's column stats"),
        right: statsTable(grid, "Right file's column stats"),
      };
      const row = (side: "left" | "right", column: string): Locator =>
        statsTableRow(grid, tables[side], column);
      const cell = (side: "left" | "right", column: string, heading: string) =>
        statsCell(grid, tables[side], column, heading);

      // The sum, the min, the max, the mean and the median; the std dev is 0.00 on both sides.
      await expect(row("left", "price").locator(".differs")).toHaveText([
        "10,277.94",
        "5,138.97",
        "5,138.97",
        "5,138.97",
        "5,138.97",
      ]);
      await expect(row("left", "price").locator(".differs .edit")).toHaveText([
        "94",
        "7",
        "7",
        "7",
        "7",
      ]);
      await expect(row("right", "price").locator(".differs .edit")).toHaveText([
        "88",
        "4",
        "4",
        "4",
        "4",
      ]);
      for (const [side, colours] of [
        ["left", RED],
        ["right", GREEN],
      ] as const) {
        await expectMarkedCharacter(row(side, "price").locator(".edit").first(), colours.ink, side);
      }

      // Missing: 0 (0%) against 1 (50%). The counts share nothing, so no
      // character of them is marked: each count is all in its side's ink and
      // bold. The share's 5 is marked, at a gap, and the rest of the share is not.
      const leftMissing = await cell("left", "note", "Missing");
      const rightMissing = await cell("right", "note", "Missing");
      await expect(leftMissing).toHaveClass(/\bdiffers\b/);
      for (const [side, missing, colours] of [
        ["left", leftMissing, RED],
        ["right", rightMissing, GREEN],
      ] as const) {
        const count = missing.locator(".statsmisscount");
        await expect(count.locator(".edit"), `${side} count marks`).toHaveCount(0);
        await expect(count, `${side} count`).toHaveCSS("color", colours.ink);
        await expectBold(count, `${side} count`);
        const share = missing.locator(".statsmissshare");
        await expect(share, `${side} share`).not.toHaveCSS("color", colours.ink);
        await expectNotBold(share, `${side} share`);
      }
      await expect(leftMissing.locator(".statsmissshare .edit"), "no gap mark").toHaveCount(0);
      await expect(rightMissing.locator(".statsmissshare .edit")).toHaveText("5");

      // Distinct: *all unique* against 1 share nothing, so neither is marked.
      const leftDistinct = await cell("left", "note", "Distinct");
      await expect(leftDistinct).toHaveClass(/\bdiffers\b/);
      await expect(leftDistinct.locator(".edit")).toHaveCount(0);
      await expect((await cell("right", "note", "Distinct")).locator(".edit")).toHaveCount(0);
      // A stat that stays whole is all in its side's ink and bold (ADR-0110).
      for (const [side, colours] of [
        ["left", RED],
        ["right", GREEN],
      ] as const) {
        const whole = await cell(side, "note", "Distinct");
        await expect(whole, `${side} whole stat`).toHaveCSS("color", colours.ink);
        await expectBold(whole, `${side} whole stat`);
      }

      // The column details mark a value that differs as the table does.
      await (await cell("left", "price", "Column")).click();
      const details = columnDetails(grid, "price");
      for (const [side, colours] of [
        ["left", RED],
        ["right", GREEN],
      ] as const) {
        const edit = details.locator(`td.detailsvalue.${side}.differs .edit`).first();
        await expectMarkedCharacter(edit, colours.ink, `${side} details`);
      }

      // A details value that changed whole is all in its side's ink and bold:
      // Distinct, and Missing's count (ADR-0110).
      await (await cell("left", "note", "Column")).click();
      const noted = columnDetails(grid, "note");
      for (const [side, colours] of [
        ["left", RED],
        ["right", GREEN],
      ] as const) {
        for (const [stat, said] of [
          ["Distinct", side === "left" ? /all unique/ : /^1$/],
          ["Missing", side === "left" ? /^0$/ : /^1$/],
        ] as const) {
          const value = noted
            .locator("tr", { hasText: stat })
            .locator(`td.detailsvalue.${side}.differs span span`)
            .filter({ hasText: said });
          await expect(value.locator(".edit"), `${side} ${stat} marks`).toHaveCount(0);
          await expect(value, `${side} ${stat}`).toHaveCSS("color", colours.ink);
          await expectBold(value, `${side} ${stat}`);
        }
      }
    },
  );
});
