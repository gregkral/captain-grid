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
  CD_NOTES_LEFT,
  CD_NOTES_RIGHT,
  place,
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
  ROOMY_BAR,
  runCommand,
  expectPageTabLook,
  tokenInk,
  test,
  userSettings,
  PACE,
  WORKSPACE,
  expectBarStaysOnColumns,
  expectOnPage,
  expectPageSwitchKeys,
  expectSwitchWordsGoFirst,
  expectOnlyStats,
  expectStatsCounted,
  expectShownInColumns,
  columnsPage,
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
  pageTab,
  pickPage,
  expectStatsKeys,
  expectPageChoiceFocus,
  expectRowsClickStartsFresh,
  PAGE_CHOICES,
  clearOpenSelection,
  TALL_STATS_CSV,
  NUMBER_DETAILS_CSV,
  LONG_NUMBERS_CSV,
  LONG_NUMBERS_SAID,
  expectNumbersWhole,
  expectLinkShowsRows,
  expectQtyFarLinks,
  detailsHistogram,
  NOTES_CSV,
  expectFarAndBarLinks,
  COMPARISON_FAR_AND_BAR,
  statsTable,
  expectStatsHeadOnFrame,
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
  expectOneFrame,
  expectCutWhole,
  expectValuesScrollDown,
  frameCsv,
  FRAME_LONG,
  FRAME_WIDTHS,
  expectNoValuesSaidFirst,
  expectValuesFirst,
} from "./vscode.ts";
import {
  expectRing,
  inkIn,
  inkOnScreen,
  pngSize,
} from "./pixels.ts";
import type { Rgb } from "./pixels.ts";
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
  comparePair,
  ROOMY,
  UNLIT,
  compare,
  compareFiles,
  header,
  press,
  drag,
  marks,
  box,
} from "./comparison-shared.ts";

/**
 * In a narrow tab, the page switch drops its words and keeps its icons before
 * the arrows and the tools drop theirs, so it never pushes the tools off the
 * bar (spec *summary page*, user story 10). `viewer-columns.spec.ts` checks the
 * viewer's switch (parity).
 */
test("in a narrow tab, a comparison's page switch drops its words before the tools drop theirs", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectSwitchWordsGoFirst(app, window, grid);
});

/**
 * A comparison opens on Rows. The Rows · Columns switch at the left end of the
 * bar shows the Columns page, which holds only the two files' stats tables:
 * no counts band and no file name over each side, and the column details. A
 * double-click on a column's row selects it and stays on the page (ADR-0109).
 * `viewer-columns.spec.ts` checks the viewer's switch (parity).
 */
test("a comparison opens on Rows, and its page switch shows the Columns page with only the stats tables", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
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
 * Nothing in the comparison's bar moves when the page changes. Go to column
 * stays dim in its place on the Columns page, with the hover card *On the Rows
 * page*. The difference arrows stay in their place and step through the
 * columns that differ there, and Alt+F5 on that page moves no cursor of the
 * Rows page. The other controls work on both pages. `viewer-columns.spec.ts` checks
 * the viewer's bar (parity).
 */
test("nothing in the comparison's bar moves on the Columns page, where Go to column is dim", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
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
  await press(window, "Alt+F5");
  await pickPage(window, grid, "Rows");
  await expectOnPage(grid, "Rows", rows);
  // A move is async: a press that went through would show the cursor by now.
  await window.waitForTimeout(1_000 * PACE);
  await expect(cursor).toBeHidden();
  await press(window, "Alt+F5");
  await expect(cursor).toBeVisible();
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
 * A column whose only difference is a share of its values (a ≠ in the
 * Values group of the column details) differs as a column with a changed stat
 * does: its name takes the row mark, the bar counts it, and Alt+F5 goes to it.
 */
test("on a comparison's Columns page, a boolean that differs only in its shares is a column that differs", async ({
  window,
}) => {
  const left = join(WORKSPACE, "shares-left.csv");
  const right = join(WORKSPACE, "shares-right.csv");
  writeFileSync(left, "id,done\n1,true\n2,true\n3,false\n4,true\n");
  writeFileSync(right, "id,done\n1,true\n2,false\n3,false\n4,true\n");
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 4);
  await expect(
    grid.locator(".bar").getByText("1 of 2 columns differs", { exact: true }),
  ).toBeVisible();
  const leftTable = statsTable(grid, "Left file's column stats");
  await expect(
    statsTableRow(grid, leftTable, "done").locator(".statsnamed"),
  ).toHaveCSS("font-weight", "700");
  await expect(
    statsTableRow(grid, leftTable, "id").locator(".statsnamed"),
  ).not.toHaveCSS("font-weight", "700");
  await press(window, "Alt+F5");
  await expect.poll(() => statsSelected(leftTable)).toEqual(oneStatsCell("done/Column"));
  const values = columnDetails(grid, "done").locator("tbody tr:has(.detailsvaluename)");
  await expect(values).toHaveText(["true≠75%50%", "false≠25%50%"]);
});

/**
 * The page holds through a Refresh, and goes back to Rows when a side is
 * another file. The palette's *Switch Page* shows the other page of the tab in
 * front, each way.
 */
test("a comparison's page holds through a Refresh, goes back to Rows with another file, and the palette's Switch Page shows either page", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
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
 * The Columns page shows each file's column stats side by side, by column
 * slot. A column only one file has is an empty row on the other side. A stat
 * that is not the same in the two files is marked. The stats count the rows
 * the filter lets through, which the status switches do not change.
 * `viewer-columns.spec.ts` checks the viewer's one table (parity).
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
 * A stat that differs is drawn as a changed cell of the Rows page: its side's
 * fill, a 1px border in its side's ink, and the characters that changed
 * marked by the Rows page's rule, so no character is marked where the two
 * values share less than half of the longer one (ADR-0109). A name that
 * differs only in case takes *Aa*, whose hover card gives both names. A column
 * only one file has has `+` (added) or `−` (removed) before its name.
 */
test("a comparison's Columns page draws a changed stat as a changed cell of the Rows page", async ({
  front,
  window,
}) => {
  const left = join(WORKSPACE, "marks-left.csv");
  const right = join(WORKSPACE, "marks-right.csv");
  writeFileSync(left, "id,CUSTOMER,amount,note\n1,a,5,x\n2,b,907568409,y\n3,c,5,z\n");
  writeFileSync(
    right,
    "id,customer,amount,tracking\n1,a,5,t1\n2,b,620713,t2\n3,c,5,t3\n4,d,5,t4\n",
  );
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  const leftTable = statsTable(grid, "Left file's column stats");
  const rightTable = statsTable(grid, "Right file's column stats");
  await expectStatsCounted(grid, 8);
  const cell = (table: Locator, column: string, value: string) =>
    statsTableRow(grid, table, column)
      .locator(".differs")
      .filter({ hasText: new RegExp(`^${literal(value)}$`) });

  // The mean 2.00 against 2.50 shares most of its text: only the 0 and the 5 are marked.
  await expect(cell(leftTable, "id", "2.00").locator(".edit")).toHaveText(["0"]);
  await expect(cell(rightTable, "id", "2.50").locator(".edit")).toHaveText(["5"]);
  // The sum 6 against 10, and the max 907,568,409 against 620,713, share less
  // than half: they are marked, and no character is.
  for (const [table, column, value] of [
    [leftTable, "id", "6"],
    [rightTable, "id", "10"],
    [leftTable, "amount", "907,568,409"],
    [rightTable, "amount", "620,713"],
  ] as const) {
    await expect(cell(table, column, value), value).toBeVisible();
    await expect(cell(table, column, value).locator(".edit"), value).toHaveCount(0);
  }
  // Its side's fill and a 1px ring in its side's ink on its grid lines, as a
  // changed cell of the Rows page.
  const changed = cell(rightTable, "amount", "620,713");
  const ink = await tokenInk(changed, "--changed-ink");
  await expect(changed).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(changed).toHaveCSS("border-right-color", ink);
  await expect(changed).toHaveCSS("border-bottom-color", ink);

  // Aa by the name on both sides, with a hover card that gives both names.
  for (const [table, name] of [
    [leftTable, "CUSTOMER"],
    [rightTable, "customer"],
  ] as const) {
    await expect(statsTableRow(grid, table, name).locator(".statscase")).toHaveText("Aa");
  }
  await expect(statsTableRow(grid, leftTable, "amount").locator(".statscase")).toHaveCount(0);
  await statsTableRow(grid, rightTable, "customer").locator(".statscase").hover();
  await expect(grid.locator("#barcard")).toContainText('"CUSTOMER" on the left');
  await expect(grid.locator("#barcard")).toContainText('"customer" on the right');

  // A removed column has − before its name, an added one +.
  await expect(statsTableRow(grid, leftTable, "note").getByRole("gridcell").first()).toHaveText(
    "− note",
    { useInnerText: true },
  );
  await expect(
    statsTableRow(grid, rightTable, "tracking").getByRole("gridcell").first(),
  ).toHaveText("+ tracking", { useInnerText: true });
  await expect(statsTableRow(grid, rightTable, "id").getByRole("gridcell").first()).toHaveText(
    "id",
    { useInnerText: true },
  );
});

/**
 * The header row of each stats table is on the Rows grid's frame fill, as the
 * grid's header is. `viewer-columns.spec.ts` checks the viewer (parity).
 */
test("a comparison's stats table headers are on the Rows grid's frame fill", async ({ window }) => {
  const left = join(WORKSPACE, "frame-left.csv");
  const right = join(WORKSPACE, "frame-right.csv");
  writeFileSync(left, "id,amount\n1,5\n2,6\n");
  writeFileSync(right, "id,amount\n1,5\n2,7\n");
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 4);
  for (const name of ["Left file's column stats", "Right file's column stats"]) {
    await expectStatsHeadOnFrame(grid, statsTable(grid, name));
  }
});

/**
 * A stat that differs has its ring on the grid lines, by the Rows page's rule
 * for a changed cell (ADR-0025, "one line on each edge"; ADR-0110's
 * amendment). Two stats that differ and touch, across or down, share one 1px
 * line. The ring is closed under the stuck header, beside the stuck names and
 * in the last stat column, and the active cell's ring does not open it. A ring
 * under a plain stat is on that stat's own grid line.
 *
 *     column  Type  …  Min  Max  Mean  …  Median  Std
 *     a             …  ≠    ≠    ≠     …  ≠       ≠    under the header
 *     b             …  ≠    ≠    ≠     …  ≠       ≠
 *     t       ≠                                        its type differs
 */
test("a comparison's Columns page draws the ring of a stat that differs on the grid lines", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const grid = await comparePair(window, "stats-rings", {
    left: "a,b,t\n1,10,1\n2,20,2\n",
    right: "a,b,t\n5,30,x\n9,70,y\n",
  });
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 6);
  // Off the table, so no row is shaded under the pointer.
  await window.mouse.move(0, 0);
  const sides = [
    ["left", statsTable(grid, "Left file's column stats")],
    ["right", statsTable(grid, "Right file's column stats")],
  ] as const;
  // Each side's changed ink, as the screen draws it. It is read now, while
  // the table's corner is in view, as the probe is drawn there.
  const inks = new Map<Locator, Rgb>();
  for (const [, table] of sides) {
    inks.set(table, await inkOnScreen(window, table, await tokenInk(table, "--changed-ink")));
  }
  /** Each edge of each stat of a and b under `headings` crosses one line of its side's ink. */
  const statsClosed = async (when: string, headings: string[]): Promise<void> => {
    for (const [side, table] of sides) {
      const ink = inks.get(table)!;
      for (const column of ["a", "b"]) {
        for (const heading of headings) {
          const cell = await statsCell(grid, table, column, heading);
          await expect(cell, `${side} ${column} ${heading}`).toHaveClass(/\bdiffers\b/);
          await expectRing(window, cell, ink, `${when}: ${side} ${column}'s ${heading}`);
        }
      }
    }
  };
  const ringsClosed = async (when: string): Promise<void> => {
    await statsClosed(when, ["Min", "Max", "Mean"]);
    for (const [side, table] of sides) {
      const ink = inks.get(table)!;
      // The type beside the stuck names, under a plain type.
      const type = await statsCell(grid, table, "t", "Type");
      await expect(type, `${side} t's type`).toHaveClass(/\bdiffers\b/);
      await expectRing(window, type, ink, `${when}: ${side} t's type`);
      // Its top edge is on the plain type's own bottom grid line, the last
      // pixel of that cell, and not on a pixel of its own under it.
      const above = await box(await statsCell(grid, table, "b", "Type"));
      const top = Math.round(above.y) + 2;
      const shot = await window.screenshot({
        clip: {
          x: Math.round(above.x) + 4,
          y: top,
          width: Math.round(above.width) - 8,
          height: Math.round(above.y + above.height - 1) - top + 1,
        },
      });
      expect(
        inkIn(shot, { x: 0, y: 0, ...pngSize(shot) }, ink),
        `${when}: ${side}, the ring on the grid line above`,
      ).toBeGreaterThan(0);
    }
  };
  await ringsClosed("at rest");

  // Selected, b's Min has the active cell's 2px ring inside its ring.
  const [, left] = sides[0];
  await (await statsCell(grid, left, "b", "Min")).click();
  await expect(await statsCell(grid, left, "b", "Min")).toHaveClass(/\bringed\b/);
  await window.mouse.move(0, 0);
  await ringsClosed("selected");
  // The active cell's 2px ring is a layer of the stat's shadow.
  await expect(await statsCell(grid, left, "b", "Min")).toHaveCSS(
    "box-shadow",
    /0px 0px 0px 2px inset/,
  );

  // Scrolled to the end, Std is the last stat column, at the side's right edge.
  for (const [, table] of sides) {
    await table.evaluate((found) => {
      const side = found.closest(".columnssidepart")!;
      side.scrollLeft = side.scrollWidth;
    });
  }
  await window.mouse.move(0, 0);
  await statsClosed("scrolled to the end", ["Median", "Std"]);
});

/**
 * A number's min and max are written at each file's decimals, with grouping, as
 * its sum is. A min or a max is marked where the two values are not equal, not
 * where the written text differs: 1.50 and 1.5 are one value (ADR-0103's
 * amendment). `viewer-columns.spec.ts` reads a grouped max in the viewer (parity).
 */
test("a comparison's Columns page writes a min and a max as the sum, and marks them by value", async ({
  window,
}) => {
  const left = join(WORKSPACE, "limits-left.csv");
  const right = join(WORKSPACE, "limits-right.csv");
  writeFileSync(left, "id,amount\n1,1.5\n2,10276.25\n");
  writeFileSync(right, "id,amount\n1,1.5\n2,3000000.2\n");
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  const leftTable = statsTable(grid, "Left file's column stats");
  const rightTable = statsTable(grid, "Right file's column stats");
  await expectStatsCounted(grid, 4);
  await expectStatsRow(grid, leftTable, "amount", [
    "amount",
    "float",
    "10,277.75",
    "all unique",
    "–",
    "1.50",
    "10,276.25",
    "5,138.88",
    NONE_MISSING,
    "5,138.88",
    "7,265.35",
  ]);
  await expectStatsRow(grid, rightTable, "amount", [
    "amount",
    "float",
    "3,000,001.7",
    "all unique",
    "–",
    "1.5",
    "3,000,000.2",
    "1,500,000.85",
    NONE_MISSING,
    "1,500,000.9",
    "2,121,319.42",
  ]);
  const marked = (table: Locator) => statsTableRow(grid, table, "amount").locator(".differs");
  await expect(marked(leftTable)).toHaveText([
    "10,277.75",
    "10,276.25",
    "5,138.88",
    "5,138.88",
    "7,265.35",
  ]);
  await expect(marked(rightTable)).toHaveText([
    "3,000,001.7",
    "3,000,000.2",
    "1,500,000.85",
    "1,500,000.9",
    "2,121,319.42",
  ]);
});

/**
 * A float sum is marked where it differs in the decimals the user sees, and the
 * number tolerance, which is for cells, does not take the mark away (ADR-0103).
 * Under a tolerance of 1 the Rows page has no differences, and the stats still
 * differ. The viewer has one table and no marks, so it has no such test.
 */
test("a comparison's Columns page marks a float sum that differs in its decimals, under any number tolerance", async ({
  window,
}) => {
  const left = join(WORKSPACE, "float-sum-left.csv");
  const right = join(WORKSPACE, "float-sum-right.csv");
  writeFileSync(left, "id,price\n1,1234560.89\n2,7.00\n");
  writeFileSync(right, "id,price\n1,1234560.49\n2,7.00\n");
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 4);
  const markedSum = (table: string, sum: string) =>
    statsTableRow(grid, statsTable(grid, table), "price").locator(".differs", { hasText: sum });
  await expect(markedSum("Left file's column stats", "1,234,567.89")).toHaveCount(1);
  await expect(markedSum("Right file's column stats", "1,234,567.49")).toHaveCount(1);

  try {
    userSettings({ "captainGrid.numberTolerance": 1 });
    await pickPage(window, grid, "Rows");
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await pickPage(window, grid, "Columns");
    await expectStatsCounted(grid, 4);
    await expect(markedSum("Left file's column stats", "1,234,567.89")).toHaveCount(1);
    await expect(markedSum("Right file's column stats", "1,234,567.49")).toHaveCount(1);
  } finally {
    userSettings();
  }
});

/**
 * The two files' stats tables fit the tab: at a common width and at a narrow
 * one, the page does not scroll sideways. A side whose table is wider than its
 * half scrolls sideways inside itself, the two sides still top to top, so a
 * slot still faces its partner. `viewer-columns.spec.ts` checks the viewer's one table (parity).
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
 * Two stats tables taller than the page scroll inside their parts, and down
 * together to their ends, also where only one of them scrolls sideways; each
 * sideways scroll bar is in view with the page at its top.
 * `viewer-columns.spec.ts` checks the viewer's one table (parity).
 */
test("a comparison's tall stats tables scroll down together, their sideways scroll bars in view", async ({
  app,
  window,
}) => {
  const left = join(WORKSPACE, "tall-stats-left.csv");
  const right = join(WORKSPACE, "tall-stats-right.csv");
  writeFileSync(left, manyColumnsCsv(60, "ab"));
  writeFileSync(right, manyColumnsCsv(60, "a"));
  await resize(app, window, 2000);
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 120);
  // The two tables are equally wide (each stat column is as wide as its wider
  // side), so the divider makes them differ: the left side is too narrow for
  // its table, and the right one fits it.
  await drag(window, grid.getByTestId("columns-divider"), -500);
  expect(await expectStatsScrollInView(grid)).toEqual([true, false]);
});

/**
 * A column name longer than 240px is cut with `…` in both tables of the
 * Columns page, and its hover card says it in full. `viewer-columns.spec.ts` checks
 * the viewer's table (parity).
 */
test("a comparison's Columns page cuts a long column name at 240px in both tables", async ({
  front,
  window,
}) => {
  const name = `a_column_whose_name_is_very_long_${"x".repeat(60)}`;
  const left = join(WORKSPACE, "long-name-left.csv");
  const right = join(WORKSPACE, "long-name-right.csv");
  writeFileSync(left, `${name},b\n1,2\n3,4\n`);
  writeFileSync(right, `${name},b\n1,2\n3,5\n`);
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 4);
  for (const side of ["Left", "Right"]) {
    await expectNameCut(grid, statsTable(grid, `${side} file's column stats`), name, "b");
  }
});

/**
 * The Columns page opens with the active cell on the name cell of the Rows
 * page's cursor cell's column, in the left table, with its column details
 * open. A click on a cell of either table selects that cell alone and rings
 * it, in that table only, and shows its column's details at once: one panel,
 * with a value column for each file (ADR-0114). One ↓ moves the active cell
 * down in its stat column, and the details follow at once. Each page keeps
 * its own selection: the cell selected on the Rows page is still the one
 * selected there. `viewer-columns.spec.ts` checks the viewer (parity).
 */
test("a comparison's Columns page opens on the cursor cell's column, and a click on a cell shows its column details", async ({
  front,
  window,
}) => {
  const left = join(WORKSPACE, "select-stats-left.csv");
  const right = join(WORKSPACE, "select-stats-right.csv");
  writeFileSync(left, "id,price,qty,note\n1,5,2,a\n2,7,3,b\n3,9,4,c\n");
  writeFileSync(right, "id,price,qty,note\n1,5,2,a\n2,8,3,b\n3,9,5,c\n");
  const grid = await compareFiles(window, left, right);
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
 * A number column's details in a comparison: the two files' histograms,
 * mirrored at shared edges, every group of a number with a value column for each
 * file, a ≠ before a stat that differs, and, where both files' value lists
 * are complete, a value only one file has marked removed or added.
 * `viewer-columns.spec.ts` checks the viewer (parity).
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
 * comparison with `and`. `viewer-columns.spec.ts` checks the viewer (parity).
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
 * The two files' histograms are mirrored at shared edges (ADR-0111): the left
 * file's bars up and the right file's down, over one axis, and the title says
 * which file is which. Each file keeps its own far values: only the left file
 * has one, and its link has the left file's square. The far link and a bar of
 * the right file each open the Rows page with the rows they count. The left
 * row 20 is removed and the right's added, so the comparison has 21 rows.
 * `viewer-columns.spec.ts` checks the viewer (parity).
 */
test("a comparison's mirrored histogram, far count and bar open the Rows page with their rows", async ({
  window,
}) => {
  const left = join(WORKSPACE, "far-links-left.csv");
  const right = join(WORKSPACE, "far-links-right.csv");
  writeFileSync(left, NOTES_CSV);
  writeFileSync(right, NOTES_CSV.replace("20,1000,n/a,EU,", '20,20,"20,5",EU,'));
  const grid = await compareFiles(window, left, right);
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

/**
 * The mockup's two files (`CD_NOTES_LEFT`, `CD_NOTES_RIGHT`): each file's
 * `qty` has the same 3 values far above the same fence, so the two have one
 * link there, with no square. Only the right file has a value far below, so
 * that link has the right file's square and names its file. Each link opens
 * the Rows page with its rows. `viewer-columns.spec.ts` checks the viewer (parity).
 */
test("a comparison of the mockup's files links each file's far values at its end of the axis", async ({
  window,
}) => {
  const left = await place(window, CD_NOTES_LEFT);
  const right = await place(window, CD_NOTES_RIGHT);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const open = async () => {
    await filterBox.fill("");
    await filterBox.press("Enter");
    await pickPage(window, grid, "Columns");
    await expectStatsCounted(grid, 22);
    const table = statsTable(grid, "Left file's column stats");
    await (await statsCell(grid, table, "qty", "Column")).click();
    return columnDetails(grid, "qty");
  };
  await expectQtyFarLinks(grid, open, {
    ends: ["‹ 1 far below1", "1203 far above ›"],
    below: { title: "1 far below in cd-notes-b.csv: show rows", count: "1 of 400" },
    above: { title: "3 far above: show rows", count: "3 of 400" },
  });
  const details = await open();
  await expect(details.locator(".detailsend").first().locator(".detailssquare.right")).toHaveCount(1);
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
 * A long number is never cut in the tables (story 21): each of a 31-digit
 * column's numbers is whole, with no `…`. In each value column of the column
 * details, whose groups have fixed widths (ADR-0111), it is cut with `…`, and
 * its hover text and a copy give all of it. `viewer-columns.spec.ts` checks the
 * viewer (parity).
 */
test("a comparison's Columns page cuts no long number in the tables, and gives all of it where the details cut it", async ({
  window,
}) => {
  const left = join(WORKSPACE, "long-numbers-left.csv");
  const right = join(WORKSPACE, "long-numbers-right.csv");
  writeFileSync(left, LONG_NUMBERS_CSV);
  writeFileSync(right, LONG_NUMBERS_CSV);
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 4);
  const tables = [
    statsTable(grid, "Left file's column stats"),
    statsTable(grid, "Right file's column stats"),
  ];
  await (await statsCell(grid, tables[0]!, "huge", "Column")).click();
  await expectNumbersWhole(grid, tables, "huge", LONG_NUMBERS_SAID);
});

/**
 * A comparison's column details are one frame (ADR-0111), one line higher
 * than a viewer's for the names of the two files: one height for a number, a
 * text, a date, a boolean and an empty column, the tables' bottom and the
 * counts group's x the same for each, and each group at the mockup's width.
 * A narrow tab scrolls the groups sideways under the head; a short tab keeps
 * the tables' header and 3 rows (`expectOneFrame`). The two files' 10 common
 * values scroll down in their group under the files' names; a long value is
 * cut with `…`, and its hover text and a copy give all of it. A column in
 * one file only keeps the frame, the other file's value column empty.
 * `viewer-columns.spec.ts` checks the viewer (parity).
 */
test("a comparison's column details are one frame of one height", async ({ app, window }) => {
  const left = join(WORKSPACE, "frame-left.csv");
  const right = join(WORKSPACE, "frame-right.csv");
  writeFileSync(left, frameCsv());
  // Other names, and a column only the right file has.
  const other = frameCsv(["golf", "hotel", "india", "juliet", "kilo", "lima"]).split("\n");
  const extra = other.map((line, at) => `${line},${at === 0 ? "extra" : at % 4}`);
  writeFileSync(right, extra.join("\n"));
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 13);
  const tables = [
    statsTable(grid, "Left file's column stats"),
    statsTable(grid, "Right file's column stats"),
  ];
  await (await statsCell(grid, tables[0]!, "name", "Column")).click();
  const name = columnDetails(grid, "name");
  await expectValuesScrollDown(name);
  const min = name
    .locator("tr", { has: grid.getByRole("rowheader", { name: "Min", exact: true }) })
    .locator("td.detailsvalue");
  await expectCutWhole(min.first(), FRAME_LONG);

  await (await statsCell(grid, tables[1]!, "extra", "Column")).click();
  const only = columnDetails(grid, "extra");
  await expect(only).toBeVisible();
  expect(Math.round((await only.boundingBox())!.height)).toBe(FRAME_WIDTHS.comparison.height);
  const distinct = only
    .locator("tr", { has: grid.getByRole("rowheader", { name: "Distinct", exact: true }) })
    .locator("td.detailsvalue");
  await expect(distinct).toHaveText(["", "4"]);

  await expectOneFrame(app, window, grid, tables[0]!, FRAME_WIDTHS.comparison);
});

/**
 * A comparison's number column whose two value lists are complete: a value
 * only one file has is marked removed on the left and added on the right.
 */
test("a comparison marks a value only one file has as removed or added", async ({ window }) => {
  const left = join(WORKSPACE, "values-left.csv");
  const right = join(WORKSPACE, "values-right.csv");
  writeFileSync(left, NUMBER_DETAILS_CSV);
  writeFileSync(right, NUMBER_DETAILS_CSV.replace("6,10", "6,7"));
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 4);
  await (
    await statsCell(grid, statsTable(grid, "Left file's column stats"), "n", "Column")
  ).click();
  const details = columnDetails(grid, "n");
  await expect(details.getByRole("heading").last()).toHaveText("Values · part of all rows");
  const values = details.locator("tbody tr:has(.detailsvaluename)");
  await expect(values.filter({ hasText: /^10/ })).toHaveText("10≠13% removednot in file");
  await expect(values.filter({ hasText: /^7/ })).toHaveText("7≠not in file13% added");
  await expect(values.filter({ hasText: /^10|^7/ }).locator(".differs")).toHaveCount(2);
});

/**
 * A comparison's column details give the notes of each file: a note both
 * files have is said once, and any other after its file's name.
 * `viewer-columns.spec.ts` checks the viewer (parity).
 */
test("a comparison's column details name each note by its file, or say it once", async ({
  window,
}) => {
  const left = join(WORKSPACE, "notes-left.csv");
  const right = join(WORKSPACE, "notes-right.csv");
  writeFileSync(left, NOTES_CSV);
  // The right file has no far value and no `n/a`.
  writeFileSync(right, NOTES_CSV.replace('20,1000,n/a,EU,', '20,20,"20,5",EU,'));
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 10);
  const table = statsTable(grid, "Left file's column stats");
  await (await statsCell(grid, table, "price", "Column")).click();
  const price = columnDetails(grid, "price");
  await expect(price.locator(".detailshead")).toContainText("text · reads as number");
  await expect(price.locator(".detailsnote")).toHaveText([
    /^notes-left\.csv: 95% of the values read as numbers with a decimal comma\. 1 does not\.$/,
    /^notes-right\.csv: All values read as numbers with a decimal comma\.$/,
  ]);
  await expect(price.locator(".detailshead")).toContainText("2 notes");
  await (await statsCell(grid, table, "n", "Column")).click();
  await expect(columnDetails(grid, "n").locator(".detailsnote")).toHaveText([
    /^notes-left\.csv: 1 value is far above the rest\./,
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
 * A comparison's Columns page works with the keyboard only: each stats table
 * is one Tab stop, Tab goes from the left table to the right one and takes
 * the active cell there, ↑ ↓ Home End move the active cell, Enter opens or
 * closes the column details, Escape closes them, and Tab skips them
 * (`expectStatsKeys`). `viewer-columns.spec.ts` checks the viewer (parity).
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
 * A click on a page tab (`pointer`) and the *Switch Page* key (`command`) give
 * the page shown the focus, with no focus ring and no hover card: the left
 * stats table on Columns, where ↓ moves the selected row of both tables at
 * once, and on Rows the grid that had the focus last, here the right one, with
 * its active cell where it was (`expectPageChoiceFocus`). `viewer-columns.spec.ts`
 * checks the viewer (parity).
 */
for (const by of PAGE_CHOICES) {
  test(`a comparison's page chosen by ${by} gets the focus`, async ({ window }) => {
    const left = join(WORKSPACE, `page-${by}-left.csv`);
    const right = join(WORKSPACE, `page-${by}-right.csv`);
    writeFileSync(left, TALL_STATS_CSV);
    writeFileSync(right, TALL_STATS_CSV);
    const grid = await compareFiles(window, left, right);
    await expect(paneHeader(grid, "c01", "left")).toBeVisible();
    await expectPageChoiceFocus(
      window,
      grid,
      [statsTable(grid, "Left file's column stats"), statsTable(grid, "Right file's column stats")],
      { nth: 1, by },
    );
  });
}

/**
 * Back on Rows by a click on its tab, the left grid with no active cell makes
 * the first cell seen its active cell, as on open
 * (`expectRowsClickStartsFresh`). `viewer-columns.spec.ts` checks the viewer (parity).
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
 * Cmd+C (Ctrl+C off a Mac) on the Columns page puts the active cell's value
 * on the clipboard as Excel and LibreOffice paste it, from the table that
 * holds it, as the table writes it, with no heading (ADR-0114). A stat with
 * no value, and a cell of the side whose file does not have the column, is
 * empty. `viewer-columns.spec.ts` checks the viewer (parity).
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
 * Cmd+C (Ctrl+C off a Mac) on a block of a comparison's Columns page copies
 * its values with no heading, from the table that holds the block (ADR-0114).
 * `viewer-columns.spec.ts` checks the viewer (parity).
 */
test("Cmd+C on a comparison's Columns page copies a block of its table", async ({
  clipboard,
  app,
  window,
}) => {
  const left = join(WORKSPACE, "copy-block-left.csv");
  const right = join(WORKSPACE, "copy-block-right.csv");
  writeFileSync(left, "id,price,qty,note\n1,5,2,a\n2,7,3,b\n3,9,4,c\n");
  writeFileSync(right, "id,price,qty,note\n1,5,2,a\n2,8,3,b\n3,9,5,c\n");
  const grid = await compareFiles(window, left, right);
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
 * active cell, in the one table that holds it, as a block is in one pane of
 * the grid; a click on a stat's heading selects that stat column, in that
 * table only. Shift+click in the other table acts as a plain click there
 * (ADR-0114). `viewer-columns.spec.ts` checks the viewer (parity).
 */
test("Shift+click on a comparison's Columns page selects a block in one table, and a heading its stat column", async ({
  window,
}) => {
  const left = join(WORKSPACE, "block-stats-left.csv");
  const right = join(WORKSPACE, "block-stats-right.csv");
  writeFileSync(left, "id,price,qty,note\n1,5,2,a\n2,7,3,b\n3,9,4,c\n");
  writeFileSync(right, "id,price,qty,note\n1,5,2,a\n2,8,3,b\n3,9,5,c\n");
  const grid = await compareFiles(window, left, right);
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

/**
 * Each side's stats table has its own fixed heading, frozen at B2, on both
 * axes. A scroll down or sideways on one side moves the other. In a dark
 * theme and a light one. `viewer-columns.spec.ts` checks the viewer's
 * one table (parity).
 */
test("each side of a comparison keeps its stats table's fixed heading on both axes", async ({
  app,
  window,
}) => {
  const left = join(WORKSPACE, "fixed-heading-left.csv");
  const right = join(WORKSPACE, "fixed-heading-right.csv");
  writeFileSync(left, manyColumnsCsv(60, LONG_NUMBER));
  writeFileSync(right, manyColumnsCsv(60, LONG_NUMBER));
  await resize(app, window, 1600);
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 120);
  await expectFixedHeading(window, grid);
});

/**
 * A comparison's two stats tables share one sideways offset, as the panes of
 * the Rows page do (ADR-0021, amendment *the Columns page shares the offset
 * too*): a scrollbar or a sideways wheel on either table moves both. The
 * narrower table stops at its own right edge and the wider one continues.
 * When the wider table moves back to the left, it moves from its own place,
 * and a drag of the narrower table's scrollbar moves both back from there.
 */
test("a comparison's two stats tables scroll sideways together, each to its own end", async ({
  app,
  window,
}) => {
  const grid = await wideAndNarrowStats(app, window, "shared-sideways");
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
test("a comparison's Columns page and Rows page each keep their own sideways offset", async ({
  app,
  window,
}) => {
  const grid = await wideAndNarrowStats(app, window, "own-offset");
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
test("a divider drag or a window resize puts each stats table at the shared offset again", async ({
  app,
  window,
}) => {
  const grid = await wideAndNarrowStats(app, window, "clamped-again");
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
 * Each stat column of a comparison's two stats tables is as wide as the wider
 * of its two sides, so each stat heading is at the same x on both sides, as a
 * column slot is on the Rows page. The left file's `c1` and the right file's
 * `c2` hold long numbers, so each side makes its Min, Max, Mean and Sum wide. The headings stay level while the stats land, and no
 * value is cut or wraps to make the sides match.
 */
test("each stat heading of a comparison's two stats tables is at the same x on both sides", async ({
  app,
  window,
}) => {
  const columns = 40;
  const names = Array.from({ length: columns }, (_, at) => `c${at + 1}`);
  const rows = (cell: (at: number, row: number) => string) =>
    [names, ...[1, 2, 3].map((row) => names.map((_, at) => cell(at, row)))]
      .map((line) => line.join(","))
      .join("\n");
  const left = join(WORKSPACE, "matched-widths-left.csv");
  const right = join(WORKSPACE, "matched-widths-right.csv");
  writeFileSync(
    left,
    rows((at, row) => (at === 0 ? `${row}${LONG_NUMBER}` : String(row))),
  );
  writeFileSync(
    right,
    rows((at, row) => (at === 1 ? `${row}234567.123456789` : at === 0 ? "a" : String(row))),
  );
  await resize(app, window, 1400);
  const grid = await compareFiles(window, left, right);
  // Before the Columns page opens, put in the frame a check that the stat
  // headings are level, and do it after each draw while a stat still loads.
  // The page draws its rows, all loading, in the same task that shows it, so
  // at least one check is made while the stats load.
  await grid.locator("body").evaluate(() => {
    const level = () => {
      const [ours, theirs] = [...document.querySelectorAll(".columnssidepart")].map((part) => {
        const from = part.getBoundingClientRect().left - part.scrollLeft;
        return [...part.querySelectorAll("thead th")].map((cell) => {
          const box = cell.getBoundingClientRect();
          return { x: Math.round(box.left - from), width: Math.round(box.width) };
        });
      });
      return ours!.every(
        ({ x, width }, at) =>
          Math.abs(x - theirs![at]!.x) <= 1 && Math.abs(width - theirs![at]!.width) <= 1,
      );
    };
    const whileLoading: boolean[] = [];
    Object.assign(window, { level, whileLoading });
    new MutationObserver(() => {
      const shown = document.querySelector(".columnssidepart")!.getBoundingClientRect().width > 0;
      if (shown && document.querySelector('.columnssidepart tr[aria-busy="true"]')) {
        whileLoading.push(level());
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  await pickPage(window, grid, "Columns");
  const tables = columnsPage(grid).locator(".columnssidepart");
  /** Each side's stat headings, with the left x from its part and the width, left then right. */
  const headings = () =>
    tables.evaluateAll((parts) =>
      parts.map((part) => {
        const from = part.getBoundingClientRect().left - part.scrollLeft;
        return [...part.querySelectorAll("thead th")].map((cell) => {
          const box = cell.getBoundingClientRect();
          return {
            name: cell.textContent!,
            x: Math.round(box.left - from),
            width: Math.round(box.width),
          };
        });
      }),
    );
  const level = () =>
    grid.locator("body").evaluate(() => (window as unknown as { level: () => boolean }).level());

  await expectStatsCounted(grid, 2 * columns);
  // While the stats loaded, the headings were level after each draw.
  const whileLoading = await grid
    .locator("body")
    .evaluate(() => (window as unknown as { whileLoading: boolean[] }).whileLoading);
  expect(whileLoading.length).toBeGreaterThan(0);
  expect(whileLoading.every(Boolean)).toBe(true);
  expect(await level()).toBe(true);
  // Each side's own long values made a column wider than the other side's
  // would be: the long numbers on each side. Both sides have them.
  const [ours] = await headings();
  const width = (heading: string) => ours!.find((each) => each.name === heading)!.width;
  expect(width("Min")).toBeGreaterThan(100);
  expect(width("Sum")).toBeGreaterThan(100);
  // No value is cut, and none wraps: each cell holds its text, on one line.
  // A row is 22 pixels high with a 1 pixel rule under it (`.statstable td` in
  // style.css); a second line of text makes a cell about 40 pixels high. So a
  // cell higher than 26 pixels has wrapped, and a pixel more allows for zoom.
  const oneLineHigh = 26;
  const cut = await tables.evaluateAll(
    (parts, oneLineHigh) =>
      parts.flatMap((part) =>
        [...part.querySelectorAll("th, td")].filter(
          (cell) =>
            cell.scrollWidth > cell.clientWidth + 1 ||
            cell.getBoundingClientRect().height > oneLineHigh,
        ),
      ).length,
    oneLineHigh,
  );
  expect(cut).toBe(0);
});

/**
 * In each table of a comparison's Columns page, the Missing bars of rows with
 * counts of different lengths start at one x, and their shares end at one x.
 * `viewer-columns.spec.ts` checks the viewer's (parity).
 */
test("a comparison's Missing bars start at one x and the shares end at one x in each table", async ({
  window,
}) => {
  const left = join(WORKSPACE, "missing-counts-left.csv");
  const right = join(WORKSPACE, "missing-counts-right.csv");
  writeFileSync(left, missingCountsCsv());
  writeFileSync(right, missingCountsCsv());
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 6);
  await expectMissingAligned(grid, 2);
});

/**
 * In both tables of a comparison's Columns page, the Missing heading is at the
 * right of its column, above the share. `viewer-columns.spec.ts` checks the viewer's
 * (parity).
 */
test("a comparison's Missing heading is right-aligned in each table", async ({ window }) => {
  const left = join(WORKSPACE, "missing-head-left.csv");
  const right = join(WORKSPACE, "missing-head-right.csv");
  writeFileSync(left, missingCountsCsv());
  writeFileSync(right, missingCountsCsv());
  const grid = await compareFiles(window, left, right);
  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 6);
  await expectMissingHeadingRight(grid, 2);
});

/**
 * A swap of the sides, or a new filter, while the Columns page is scrolled
 * sideways draws both stats tables again. The two tables then stay at one
 * shared offset (spec stories 19 and 20).
 */
test("a swap of the sides or a filter change keeps both stats tables at one shared offset", async ({
  app,
  window,
}) => {
  const grid = await wideAndNarrowStats(app, window, "swap-shared");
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
 * In each pane of a comparison, a click on a column's type, or *Show in
 * Columns* in its ⋮, opens the Columns page at that column, selected in both
 * tables, with its [[column details]] open, as in a viewer (parity, ADR-0109).
 * The Rows page has no stats popover.
 */
test("a comparison's type click and Show in Columns open the Columns page at that column, from each pane", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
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

/** The filter box's width on screen, in pixels. */
async function widthOf(filterBox: Locator): Promise<number> {
  return (await box(filterBox)).width;
}

/** Light Modern's orphan fills and inks (ADR-0105): a removed column's, and an added one's. */
const REMOVED = { fill: "rgb(253, 245, 244)", ink: "rgb(179, 38, 30)" };

const ADDED = { fill: "rgb(240, 249, 241)", ink: "rgb(23, 117, 52)" };

/** A fill as a stats table row's mark draws it: an image over the cell's own fill. */
const laid = (fill: string): string => `linear-gradient(${fill}, ${fill})`;

/**
 * In Light Modern, a stat of the Columns page that is not the same in the two
 * files is drawn as a changed cell of the Rows page (ADR-0086's amendment of
 * 2026-11-11): a red fill and ring in the left table, a green fill and ring in
 * the right. A table is left or right by its place, so after Swap Sides the
 * left is still red. A Missing count that differs is marked on both sides.
 */
test("a comparison's Columns page marks a stat red on the left and green on the right", async ({
  window,
}) => {
  await inLightModern(
    window,
    "stats-sides",
    {
      left: "id,price,note\n1,5,a\n2,7,\n",
      right: "id,price,note\n1,6,a\n2,7,b\n",
    },
    async (grid) => {
      await pickPage(window, grid, "Columns");
      await expectStatsCounted(grid, 6);
      const tables = {
        left: statsTable(grid, "Left file's column stats"),
        right: statsTable(grid, "Right file's column stats"),
      };
      const marked = (side: "left" | "right", column: string): Locator =>
        statsTableRow(grid, tables[side], column).locator(".differs");
      /** Each marked stat of each table in its own side's fill and ring. */
      const expectSideColours = async () => {
        for (const [side, colours] of [
          ["left", RED],
          ["right", GREEN],
        ] as const) {
          for (const cell of await marked(side, "price").all()) {
            await expect(cell, `${side} fill`).toHaveCSS("background-color", colours.fill);
            // The ring's right and bottom edges are its own grid lines.
            await expect(cell, `${side} ring`).toHaveCSS("border-right-color", colours.ink);
            await expect(cell, `${side} ring`).toHaveCSS("border-bottom-color", colours.ink);
          }
        }
      };

      await expect(marked("left", "price")).toHaveText(["12", "5", "6.00", "6", "1.41"]);
      await expect(marked("right", "price")).toHaveText(["13", "6", "6.50", "6.5", "0.71"]);
      await expectSideColours();
      for (const side of ["left", "right"] as const) {
        const missing = await statsCell(grid, tables[side], "note", "Missing");
        await expect(missing, `${side} Missing`).toHaveClass(/\bdiffers\b/);
        await expect(missing, `${side} Missing`).toHaveAttribute(
          "title",
          "Not the same in the other file",
        );
      }
      await expect(marked("left", "id")).toHaveCount(0);

      await swapSides(grid).click();
      await expect(marked("left", "price")).toHaveText(["13", "6", "6.50", "6.5", "0.71"]);
      await expectSideColours();
    },
  );
});

/**
 * The column name of a slot with a stat that differs takes the [[row mark]]
 * (ADR-0096): its side's changed fill, bold, in its side's changed ink. A
 * type difference marks the name, and a same slot's name has no mark.
 */
test("a comparison's Columns page marks the name of a changed column as a row mark", async ({
  window,
}) => {
  await inLightModern(
    window,
    "stats-name-mark",
    {
      left: "id,price,code\n1,5,7\n2,7,8\n",
      right: "id,price,code\n1,6,7\n2,7,x\n",
    },
    async (grid) => {
      await pickPage(window, grid, "Columns");
      await expectStatsCounted(grid, 6);
      for (const [side, colours, table] of [
        ["left", RED, "Left file's column stats"],
        ["right", GREEN, "Right file's column stats"],
      ] as const) {
        const name = (column: string): Locator =>
          statsTableRow(grid, statsTable(grid, table), column).locator("td.statscolumn");
        // `price` differs in its numbers, `code` in its type.
        for (const column of ["price", "code"]) {
          const at = `${side} ${column}`;
          await expect(name(column), at).toHaveCSS("background-image", laid(colours.fill));
          await expect(name(column), at).toHaveCSS("color", colours.ink);
          await expect(name(column).locator(".statsnamed"), at).toHaveCSS("font-weight", "700");
        }
        await expect(name("id").locator(".statsnamed"), `${side} id`).not.toHaveCSS(
          "font-weight",
          "700",
        );
        await expect(name("id"), `${side} id`).toHaveCSS("background-image", "none");
      }
    },
  );
});

/**
 * A stat that differs in an ignored column is an [[unimportant difference]]:
 * the one shared wave, no box, no hover text and no row mark on the name. Setting the column
 * to ignored, and back, changes the page at once from box to wave and back.
 */
test("a comparison's Columns page draws an ignored column's difference as a wave", async ({
  window,
}) => {
  const grid = await comparePair(window, "stats-ignored-wave", {
    left: "id,price\n1,5\n2,7\n",
    right: "id,price\n1,6\n2,7\n",
  });
  const setRole = async (item: RegExp): Promise<void> => {
    await pickPage(window, grid, "Rows");
    await header(grid, "price").getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: item }).click();
    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await pickPage(window, grid, "Columns");
    await expectStatsCounted(grid, 4);
  };
  const row = (table: string): Locator => statsTableRow(grid, statsTable(grid, table), "price");
  const tables = ["Left file's column stats", "Right file's column stats"];
  /** The wave: a 4px layer over the cell, drawn with the wave's gradients. */
  const wave = (cell: Locator): Promise<string[]> =>
    cell.first().evaluate((td) => {
      const after = getComputedStyle(td, "::after");
      return [after.height, after.backgroundImage.includes("radial-gradient") ? "wave" : "none"];
    });

  await pickPage(window, grid, "Columns");
  await expectStatsCounted(grid, 4);
  for (const table of tables) {
    await expect(row(table).locator("td.differs").first(), table).toBeVisible();
    await expect(row(table).locator("td.minorstat"), table).toHaveCount(0);
  }

  await setRole(/^Ignore price:/);
  for (const table of tables) {
    await expect(row(table).locator("td.differs"), table).toHaveCount(0);
    await expect(row(table).locator("td.minorstat").first(), table).toBeVisible();
    expect(await wave(row(table).locator("td.minorstat")), table).toEqual(["4px", "wave"]);
    // No hover text, as the Rows page's unimportant cell has none.
    await expect(row(table).locator("td.minorstat[title]"), table).toHaveCount(0);
    await expect(row(table).locator("td.statscolumn"), table).not.toHaveClass(/\browmark\b/);
  }

  await setRole(/^Stop ignoring price/);
  for (const table of tables) {
    await expect(row(table).locator("td.minorstat"), table).toHaveCount(0);
    await expect(row(table).locator("td.differs").first(), table).toBeVisible();
    await expect(row(table).locator("td.statscolumn"), table).toHaveClass(/\browmark\b/);
  }
});

/**
 * A column only one file has reads as an [[orphan row]] (ADR-0105): on the side
 * that has it, its quiet fill, and its name in the orphan ink with a 4px bar and
 * no row mark; across the other side's empty row, hatching.
 */
test("a comparison's Columns page reads a column only one file has as an orphan row", async ({
  window,
}) => {
  await inLightModern(
    window,
    "stats-orphan",
    { left: "id,old\n1,a\n2,b\n", right: "id,new\n1,a\n2,b\n" },
    async (grid) => {
      await pickPage(window, grid, "Columns");
      await expectStatsCounted(grid, 4);
      const left = statsTable(grid, "Left file's column stats");
      const right = statsTable(grid, "Right file's column stats");
      const cases = [
        // A deleted column: red in the left table, hatching in the right.
        ["old", left, right, REMOVED],
        // An added column: green in the right table, hatching in the left.
        ["new", right, left, ADDED],
      ] as const;
      for (const [column, has, lacks, { fill, ink }] of cases) {
        const name = statsTableRow(grid, has, column).locator("td.statscolumn");
        await expect(name, column).toHaveCSS("background-image", laid(fill));
        await expect(name, column).toHaveCSS("color", ink);
        await expect(name, column).not.toHaveClass(/rowmark/);
        await expect(name, column).toHaveCSS(
          "box-shadow",
          new RegExp(`^${literal(ink)} `),
        );
        await expect(statsTableRow(grid, has, column).locator("td").last(), column).toHaveCSS(
          "background-image",
          laid(fill),
        );
        const empty = lacks.locator("tr.statsabsent");
        await expect(empty, column).toHaveCount(1);
        await expect(empty.locator("td").first(), column).toHaveCSS(
          "background-image",
          /^repeating-linear-gradient\(/,
        );
      }
      // A column both files have is no orphan.
      await expect(statsTableRow(grid, left, "id").locator("td.statscolumn")).not.toHaveCSS(
        "background-image",
        laid(REMOVED.fill),
      );
    },
  );
});

/**
 * In a high-contrast theme, the Columns page outlines its marks as the Rows
 * page does: a stat that differs has no fill and a ring in the theme's changed
 * colour, a changed column's name has a dashed box, and an orphan column's
 * name is drawn as an orphan row's number is there: bold, in the changed
 * colour, in a solid box. The stuck name cell stays opaque under each mark, so
 * the stats that scroll under it do not show through.
 */
test("in a high-contrast theme, a comparison's Columns page outlines its marks", async ({
  window,
}) => {
  const grid = await comparePair(window, "stats-contrast", {
    left: "id,price,old\n1,5,a\n2,7,b\n",
    right: "id,price,new\n1,6,a\n2,7,b\n",
  });
  try {
    userSettings({ "workbench.colorTheme": "Default High Contrast" });
    await expect
      .poll(() =>
        grid.locator("body").evaluate((body) => body.classList.contains("vscode-high-contrast")),
      )
      .toBe(true);
    await pickPage(window, grid, "Columns");
    await expectStatsCounted(grid, 6);
    const ink = await tokenInk(grid.locator("body"), "--changed-ink");
    for (const [table, orphan] of [
      ["Left file's column stats", "old"],
      ["Right file's column stats", "new"],
    ] as const) {
      const stats = statsTable(grid, table);
      const name = (column: string): Locator =>
        statsTableRow(grid, stats, column).locator("td.statscolumn");
      const marked = statsTableRow(grid, stats, "price").locator("td.differs");
      await expect(marked.first(), table).toBeVisible();
      for (const cell of await marked.all()) {
        await expect(cell, `${table} stat`).toHaveCSS("background-color", UNLIT);
        await expect(cell, `${table} stat`).toHaveCSS("border-right-color", ink);
      }
      // The ring is on the grid lines: one line on each edge. Sum, Min and
      // Mean are in view in each side; the stats after them are scrolled off.
      await window.mouse.move(0, 0);
      for (const heading of ["Sum", "Min", "Mean"]) {
        const cell = await statsCell(grid, stats, "price", heading);
        const onScreen = await inkOnScreen(window, cell, "var(--changed-ink)");
        await expectRing(window, cell, onScreen, `${table} ${heading}`);
      }
      await expect(name("price"), `${table} price`).toHaveCSS("outline-style", "dashed");
      await expect(name("price"), `${table} price`).toHaveCSS("outline-color", ink);
      await expect(name(orphan), `${table} ${orphan}`).toHaveCSS("outline-style", "solid");
      await expect(name(orphan), `${table} ${orphan}`).toHaveCSS("outline-color", ink);
      const named = name(orphan).locator(".statsnamed");
      await expect(named, `${table} ${orphan}`).toHaveCSS("color", ink);
      await expect(named, `${table} ${orphan}`).toHaveCSS("font-weight", "700");
      const empty = stats.locator("tr.statsabsent td").first();
      for (const [what, cell] of [
        ["price", name("price")],
        [orphan, name(orphan)],
        ["empty row", empty],
      ] as const) {
        await expect(cell, `${table} ${what} is opaque`).not.toHaveCSS("background-color", UNLIT);
      }
    }
  } finally {
    userSettings();
  }
});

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

/**
 * In the column details of a comparison, a value that differs has no box
 * (ADR-0110, amendment): no padding, no fill and no ring, so it ends at the
 * same right edge as a plain value of its column, and the two sides' values
 * do not touch. Its changed characters keep the side's ink and bold.
 */
test("a comparison's column details draw a value that differs with no box, at its column's right edge", async ({
  window,
}) => {
  await inLightModern(
    window,
    "details-no-chip",
    {
      left: "id,price\n1,5138.97\n2,2\n",
      right: "id,price\n1,5138.94\n2,2\n",
    },
    async (grid) => {
      await pickPage(window, grid, "Columns");
      await expectStatsCounted(grid, 4);
      await (
        await statsCell(grid, statsTable(grid, "Left file's column stats"), "price", "Column")
      ).click();
      const details = columnDetails(grid, "price");
      const value = (side: "left" | "right", stat: string): Locator =>
        details
          .locator("tr", { has: grid.locator("th", { hasText: new RegExp(`^${stat}$`) }) })
          .locator(`td.detailsvalue.${side} > span`);
      for (const [side, colours] of [
        ["left", RED],
        ["right", GREEN],
      ] as const) {
        // Distinct is plain, in the same group as Sum (ADR-0111): the same value column.
        const sum = value(side, "Sum");
        const plain = value(side, "Distinct");
        await expect(sum.locator(".."), `${side} Sum differs`).toHaveClass(/\bdiffers\b/);
        await expect(plain.locator(".."), `${side} Distinct is plain`).not.toHaveClass(
          /\bdiffers\b/,
        );
        await expect(sum, `${side} fill`).toHaveCSS("background-color", UNLIT);
        await expect(sum, `${side} ring`).toHaveCSS("box-shadow", "none");
        await expect(sum, `${side} padding`).toHaveCSS("padding-left", "0px");
        await expect(sum, `${side} padding`).toHaveCSS("padding-right", "0px");
        const edge = async (found: Locator): Promise<number> =>
          found.evaluate((span) => span.getBoundingClientRect().right);
        expect(await edge(sum), `${side} right edge`).toBe(await edge(plain));
        await expectMarkedCharacter(
          sum.locator(".edit").first(),
          colours.ink,
          `${side} Sum's changed character`,
        );
      }
      // The two sides' values do not touch: a gap is between them.
      const left = await box(value("left", "Sum"));
      const right = await box(value("right", "Sum"));
      expect(right.x - (left.x + left.width), "gap between the two sides' Sum").toBeGreaterThan(0);
    },
  );
});
