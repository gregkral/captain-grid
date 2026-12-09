/** The viewer's UI tests: the bar, the foot, the help panel, the hover cards and the layout. */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { place, placeSheets, SHARED_ROWS_CSV } from "./files.ts";
import {
  activeWebview,
  barStageOf,
  expectInTheBar,
  expectBarLabels,
  expectPathRow,
  expectRefreshGlyph,
  barSays,
  barPartsGap,
  expectBarWords,
  expectColumnsButtonSteps,
  expect,
  explorerMenu,
  offTheBarsLine,
  openHelp,
  expectHelpLeavesTheGrid,
  expectHelpWidthRemembered,
  openLink,
  runCommand,
  test,
  resize,
  ROOMY_BAR,
  expectCountDrawn,
  expectNoCountCard,
  expectShortCount,
  narrowTo,
  expectFootDropsAverageFirst,
  expectShapeAtRightEnd,
  expectShapeStill,
  expectStripStill,
  expectEachSheetReached,
  expectNarrowFootKeepsOneTab,
  watchShape,
  watchStrip,
  expectFigureCard,
  expectFigures,
  watchFigures,
  expectFiguresCame,
  expectFiguresInEveryFrame,
  expectFiguresComeTogether,
  expectFootNeverGlitches,
  holdFigures,
  WORKSPACE,
  expectBarGlyphs,
  pageTab,
  listenToStatus,
  expectHeard,
  statusWidth,
  MONTHS,
} from "./vscode.ts";
import { barReached } from "../src/view/room.ts";
import { COUNTING } from "../src/view/messages.ts";
import type { BarStep } from "../src/view/room.ts";
import {
  FILTER,
  COUNT,
  openOrders,
  runFilter,
} from "./viewer-shared.ts";

/**
 * *Help* in the title bar opens the same panel as a comparison's (ADR-0072),
 * drawn by one class: *Read the tab* and *Keys*, without the comparison's
 * *Marks* and its difference keys. Esc closes it.
 */
test("Help in the title bar opens the viewer's help panel, without the comparison's marks", async ({
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByTestId("column-header").first()).toBeVisible();
  const panel = await openHelp(window, grid);
  await expect(panel.getByRole("heading")).toHaveText(["Read the tab", "Keys"]);
  await expect(panel.locator(".helpsample, .helprowsign")).toHaveCount(0);
  // The viewer's Read the tab has the entries of both tabs, and none that only a comparison has.
  const named = panel.locator(".helpterm .helpword");
  for (const term of ["Columns page", "Column stats", "Sheet tabs"]) {
    await expect(named.getByText(term, { exact: true }), term).toBeVisible();
  }
  for (const term of [
    "Pane divider",
    "Quiet column",
    "Column filter",
    "Collapsed run",
    "Difference map",
  ]) {
    await expect(named.getByText(term, { exact: true }), term).toHaveCount(0);
  }
  await expect(panel.locator(".helpword").getByText(/^(⌘C|Ctrl\+C)$/)).toBeVisible();
  await expect(panel.locator(".helpword").getByText(/F5$/)).toHaveCount(0);
  // The viewer has no status switch, so no solo key.
  await expect(panel.locator(".helpword").getByText(/Click$/)).toHaveCount(0);
  await panel.locator(".helptitle").click();
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  // The palette's Captain Grid: Help opens it too.
  await runCommand(window, "Captain Grid: Help");
  await expect(panel).toBeVisible();
});

/**
 * The viewer's help panel docks beside the grid (ADR-0102), as a comparison's
 * does (parity): a click in the grid selects a cell and leaves it open, Esc in
 * the grid does not close it, it stays open across a page change, and Esc in it
 * closes it and gives the focus to the grid.
 */
test("the viewer's help panel docks beside the grid and leaves the grid to the user", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByTestId("column-header").first()).toBeVisible();
  await expectHelpLeavesTheGrid(window, grid, grid.getByText("bob", { exact: true }));
});

/**
 * The viewer's help panel width is dragged at its left edge and remembered in
 * the next tab (ADR-0102), as a comparison's is (parity).
 */
test("the viewer's help panel width is dragged and remembered in the next tab", async ({
  app,
  front,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const name = await place(window, SHARED_ROWS_CSV);
  const open = async (): Promise<FrameLocator> => {
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByTestId("column-header").first()).toBeVisible();
    return grid;
  };
  const grid = await open();
  await expectHelpWidthRemembered(window, grid, async () => {
    await runCommand(window, "View: Close Editor");
    return open();
  });
});

/**
 * The path row is 24 px high, with 12 px text, and all of its parts fit in it
 * (spec *summary page*, user story 25). `comparison-bar.spec.ts` checks the
 * comparison's path row (parity).
 */
test("the viewer's path row is 24 px high, with 12 px text", async ({ window }) => {
  const { grid } = await openOrders(window);
  await expectPathRow(grid);
});

/**
 * Every label in the bar is 13px, the filter count with them (ADR-0094).
 * `comparison-bar.spec.ts` checks the comparison's bar (parity).
 */
test("every label in the viewer's bar is 13px", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();
  await expectBarLabels(grid);
});

/**
 * The viewer's bar glyphs each mean one thing, and a glyph-only control's card
 * is a heading and one sentence (spec *one bar*, stories 33 to 38). A viewer
 * stages nothing, so its *Read as* has no dot. `comparison-bar.spec.ts` checks the
 * comparison's (parity).
 */
test("the viewer's filter box has the funnel, Read as the sliders, and Read as and Refresh one card style", async ({
  front,
  window,
}) => {
  const { grid } = await openOrders(window);
  await expectBarGlyphs(grid);
  await expect(grid.locator(".stageddot")).toHaveCount(0);
});

/**
 * A block of two or more cells shows its [[selection figures]] in the foot,
 * directly to the left of the shape: Count, Sum and Average, written as the
 * column stats write a sum and a mean (ADR-0107). The shape keeps the right
 * end. Escape takes them away. `comparison-bar.spec.ts` checks the comparison
 * (parity).
 */
test("a Shift-click block in a viewer shows Count, Sum and Average in the foot", async ({
  window,
}) => {
  const file = join(WORKSPACE, "figures.csv");
  writeFileSync(file, "id,name,price,qty\n1,Widget,19.99,12\n2,Gadget,5.00,4800\n3,Bolt,,3\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  const foot = grid.locator(".footbox");
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  await expect(cell("19.99")).toBeVisible();
  await expectShapeAtRightEnd(foot);

  await cell("19.99").click();
  await expectFigures(foot, "");
  await cell("3")
    .last()
    .click({ modifiers: ["Shift"] });
  await expectFigures(foot, "Count5Sum4,839.99Average968.00");
  await expect(grid.getByTestId("figures-said")).toHaveText(
    "Count 5, Sum 4,839.99, Average 968.00",
  );
  await expectShapeAtRightEnd(foot);

  await window.keyboard.press("Escape");
  await expectFigures(foot, "");
  // Said once: the same figures are not said again when they come back.
  await expect(grid.getByTestId("figures-said")).toHaveText(
    "Count 5, Sum 4,839.99, Average 968.00",
  );
});

/**
 * The shape and the size keep the right end of the foot in every painted
 * frame while the selection goes from a block to another block, to one cell,
 * and to none with Escape, in a CSV and in workbooks of 3 and 12 sheets, whose
 * strip of [[sheet tabs]] keeps its place and width (ADR-0107, "The foot does
 * not move on a selection"). `comparison-bar.spec.ts` checks the comparison
 * (parity).
 */
test("a selection does not move the shape in a viewer's foot, in a CSV or a workbook", async ({
  window,
}) => {
  const csv = join(WORKSPACE, "figures-still.csv");
  writeFileSync(csv, "id,price,qty\n1,19.99,12\n2,5.00,4800\n3,1000,3\n");
  await openLink(window, "view", { file: csv });
  let grid = activeWebview(window);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  await expect(cell("19.99")).toBeVisible();
  await expectShapeStillThrough(window, grid, [
    [cell("19.99"), cell("1,000"), "Count3Sum1,024.99Average341.66"],
    [cell("12"), cell("4,800"), "Count2Sum4,812Average2,406.00"],
  ]);

  for (const [name, sheets] of [
    ["figures-still.xlsx", ["north=id,name", "south=id", "east=id"]],
    ["figures-still-months.xlsx", MONTHS],
  ] as const) {
    const book = await placeSheets(window, name, sheets);
    await explorerMenu(window, book, "Open with Captain Grid");
    grid = activeWebview(window);
    const tabs = grid.getByRole("tablist", { name: "Sheets" });
    await expect(tabs.getByRole("tab").first()).toBeVisible();
    await expect(cell("id 1")).toBeVisible();
    await expect(grid.locator(".footbox .footsize")).toBeVisible();
    await expectShapeStillThrough(window, grid, [
      [cell("id 1"), cell("name 2"), "Count4"],
      [cell("id 1"), cell("id 2"), "Count2"],
    ]);
  }
});

/**
 * A workbook of 12 sheets keeps room for Count and Sum beside its strip of
 * [[sheet tabs]], so its strip scrolls with its arrows, and each sheet can be
 * reached, with and without figures. In a narrow pane, the strip keeps one tab
 * and its arrows, and the foot drops the size, then Count, then the shape
 * (`stripRoom`, `footFit`). `comparison-bar.spec.ts` checks the comparison (parity).
 */
test("a viewer's 12 sheet tabs scroll beside the figures, and keep one tab in a narrow pane", async ({
  app,
  window,
}) => {
  await resize(app, window, 1000);
  const book = await placeSheets(window, "figures-months.xlsx", MONTHS);
  await explorerMenu(window, book, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  const foot = grid.locator(".footbox");
  await expect(cell("id 1")).toBeVisible();
  const tabs = grid.getByRole("tablist", { name: "Sheets" });
  const before = grid.getByRole("button", { name: "Scroll sheets left" });
  const after = grid.getByRole("button", { name: "Scroll sheets right" });

  await expectEachSheetReached(tabs, before, after);
  await cell("id 1").click();
  await cell("name 2").click({ modifiers: ["Shift"] });
  await expectFigures(foot, "Count4");
  await expectEachSheetReached(tabs, before, after);
  await expectFigures(foot, "Count4");
  await expectNarrowFootKeepsOneTab(app, window, foot, 1000);
});

/**
 * In the foot of `grid`'s one pane, the shape is at the right end with no
 * selection, and keeps that place in every frame (`watchShape`) while each of
 * `blocks` is selected in turn (a click on its first cell, a Shift-click on its
 * last, and its figures shown), then one cell, then none with Escape.
 */
async function expectShapeStillThrough(
  window: Page,
  grid: FrameLocator,
  blocks: readonly [Locator, Locator, string][],
): Promise<void> {
  const foot = grid.locator(".footbox");
  await expectShapeAtRightEnd(foot);
  const shape = await watchShape(foot);
  const tabbed = (await foot.locator(".sheetstrip").count()) > 0;
  const strip = tabbed ? await watchStrip(foot) : undefined;
  for (const [from, to, shown] of blocks) {
    await from.click();
    await to.click({ modifiers: ["Shift"] });
    await expectFigures(foot, shown);
    await expectShapeAtRightEnd(foot);
  }
  const [from, to, shown] = blocks[0]!;
  await from.click();
  await expectFigures(foot, "");
  await to.click({ modifiers: ["Shift"] });
  await expectFigures(foot, shown);
  await window.keyboard.press("Escape");
  await expectFigures(foot, "");
  expectShapeStill(await shape.stop());
  if (strip) {
    expectStripStill(await strip.stop());
  }
}

/**
 * From one block to another, the foot keeps its figure elements and writes
 * only the numbers that changed, and no frame shows it with no figures; a
 * block with the same figures changes nothing in the foot and is not said
 * again. A click copies the new value. In a narrow foot, an item that dropped
 * does not come back for a frame (ADR-0107, "The foot does not move on a
 * selection"). Each block is a Shift-click from one cell, so no step selects
 * one cell. `comparison-bar.spec.ts` checks the comparison (parity).
 */
test("a viewer's foot writes only the numbers that change", async ({ clipboard, app, window }) => {
  await resize(app, window, 1200);
  const file = join(WORKSPACE, "figures-kept.csv");
  writeFileSync(file, "id,a,b,c\n1,11,7000001,13\n2,1000000003,5000002,17\n3,19,1000000003,23\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  const foot = grid.locator(".footbox");
  const cell = (name: string, at = 0): Locator =>
    grid.getByRole("gridcell", { name, exact: true }).nth(at);
  // Each block is of 5,000,002 and one cell next to it.
  await cell("5,000,002").click();
  await cell("7,000,001").click({ modifiers: ["Shift"] });
  await expectFigures(foot, "Count2Sum12,000,003Average6,000,001.50");

  let watch = await watchFigures(foot);
  await cell("1,000,000,003", 1).click({ modifiers: ["Shift"] });
  await expectFigures(foot, "Count2Sum1,005,000,005Average502,500,002.50");
  let watched = await watch.stop();
  expect(watched.same, "the same figure elements").toBe(true);
  expect(watched.rebuilt, "figure elements added or removed").toEqual([]);
  expect([...watched.written].sort(), "numbers written").toEqual(["Average", "Sum"]);
  expect(watched.said).toEqual(["Count 2, Sum 1,005,000,005, Average 502,500,002.50"]);
  expectFiguresInEveryFrame(watched.frames);

  await app.evaluate(({ clipboard }) => clipboard.clear());
  await foot.getByRole("button", { name: "Sum 1,005,000,005" }).click();
  await expect.poll(clipboard).toBe("1005000005");

  // The same figures from another block.
  watch = await watchFigures(foot);
  await cell("1,000,000,003", 0).click({ modifiers: ["Shift"] });
  await expectFiguresCame(grid);
  await expectFigures(foot, "Count2Sum1,005,000,005Average502,500,002.50");
  watched = await watch.stop();
  expect(watched.changes, "changes to the foot").toBe(0);
  expect(watched.said, "words said again").toEqual([]);
  expectFiguresInEveryFrame(watched.frames);

  // In a narrow foot, Average stays out for the same figures.
  await expectFootDropsAverageFirst(app, window, foot, 1200);
  watch = await watchFigures(foot);
  await cell("1,000,000,003", 1).click({ modifiers: ["Shift"] });
  await expectFiguresCame(grid);
  await expectFigures(foot, "Count2Sum1,005,000,005");
  watched = await watch.stop();
  expect(watched.flipped, "Average shown and hidden again").not.toContain("Average");
  for (const [at, shown] of watched.frames.entries()) {
    expect(shown, `items in frame ${at}`).not.toContain("Average");
  }
  expectFiguresInEveryFrame(watched.frames);
});

/**
 * Between two selections, the foot does not glitch (`expectFootNeverGlitches`):
 * from a block to a block with numbers of the same digits nothing moves; to a
 * block with more digits only the figures move left, and the shape does not;
 * to one cell the figures go, and nothing else moves (ADR-0107). Each block
 * is a Shift-click from one anchor, so no step selects one cell.
 * `comparison-bar.spec.ts` checks the comparison (parity).
 */
test("a viewer's foot moves nothing between two selections", async ({ app, window }) => {
  await resize(app, window, 1200);
  const file = join(WORKSPACE, "figures-still.csv");
  writeFileSync(file, "id,a,b,c\n1,20,3,4000\n2,50,11,10\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  const foot = grid.locator(".footbox");
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  await cell("20").click();
  await cell("50").click({ modifiers: ["Shift"] });
  await expectFigures(foot, "Count2Sum70Average35.00");

  const steps: [Locator, string][] = [
    // The same count of digits in each number.
    [cell("11"), "Count4Sum84Average21.00"],
    // More digits in Sum and Average.
    [cell("10"), "Count6Sum4,094Average682.33"],
  ];
  for (const [to, shown] of steps) {
    const watch = await watchFigures(foot);
    await to.click({ modifiers: ["Shift"] });
    await expectFigures(foot, shown);
    const watched = await watch.stop();
    expect(watched.same, "the same figure elements").toBe(true);
    expectFootNeverGlitches(watched.boxes);
  }

  const watch = await watchFigures(foot);
  await cell("20").click();
  await expectFigures(foot, "");
  expectFootNeverGlitches((await watch.stop()).boxes, ["Count", "Sum", "Average", "sigma"]);
});

/**
 * While a slow count of a whole column runs, the foot keeps the old figures
 * of a block in their place: in full colour at first, then muted once the
 * count is late, with no text and no spinner after them. When the count
 * comes, the new figures show in full colour, in the same elements, and
 * nothing else in the foot changes (`expectFootNeverGlitches`). With no old
 * figures (one cell, then a whole column), the foot shows none until they
 * come, and its hover card says *Counting…* meanwhile (ADR-0107).
 * `comparison-bar.spec.ts` checks the comparison (parity).
 */
test("a slow count in a viewer mutes the old figures until the new ones come", async ({
  window,
}) => {
  const file = join(WORKSPACE, "figures-slow.csv");
  writeFileSync(file, "id,a,b\n1,11,10\n2,12,20\n3,13,30\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  const foot = grid.locator(".footbox");
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  const columnHeader = (name: string): Locator =>
    grid.getByTestId("column-header").getByText(name, { exact: true });
  await cell("11").click();
  await cell("12").click({ modifiers: ["Shift"] });
  await expectFigures(foot, "Count2Sum23Average11.50");

  const slow = await holdFigures(grid);
  let watch = await watchFigures(foot);
  await columnHeader("b").click();
  await expect(foot.locator(".footfigure.muted")).toHaveCount(3);
  await expectFigures(foot, "Count2Sum23Average11.50");
  await slow.release();
  await expectFigures(foot, "Count3Sum60Average20.00");
  await expect(foot.locator(".footfigure.muted")).toHaveCount(0);
  const watched = await watch.stop();
  expect(watched.same, "the same figure elements").toBe(true);
  expect(watched.rebuilt, "figure elements added or removed").toEqual([]);
  expectFiguresInEveryFrame(watched.frames);
  expectFootNeverGlitches(watched.boxes);

  // No old figures: one cell, then a whole column.
  await cell("11").click();
  await expectFigures(foot, "");
  watch = await watchFigures(foot);
  await columnHeader("a").click();
  await expect(async () => {
    await foot.locator(".footsize").hover();
    await expect(grid.locator("#barcard")).toContainText(COUNTING, { timeout: 3_000 });
  }).toPass();
  await expectFigures(foot, "");
  await slow.release();
  await expectFigures(foot, "Count3Sum36Average12.00");
  expectFiguresComeTogether((await watch.stop()).frames);
  await expect(foot.locator(".footfigure.muted")).toHaveCount(0);
});

/**
 * A click on a column's header gives the [[selection figures]] of every row
 * the lens shows, not only those the grid holds (ADR-0107); a filter leaves
 * its rows out. `comparison-bar.spec.ts` checks the comparison (parity).
 */
test("a header click in a viewer shows the figures of the whole column", async ({ window }) => {
  const file = join(WORKSPACE, "figures-column.csv");
  const rows = Array.from({ length: 2000 }, (_, at) => `${at + 1},${at + 1}`);
  writeFileSync(file, `id,n\n${rows.join("\n")}\n`);
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  const figures = grid.locator(".footbox .footfigures");
  await expect(grid.getByRole("gridcell", { name: "1", exact: true }).first()).toBeVisible();

  await grid.getByTestId("column-header").getByText("n", { exact: true }).click();
  await expect(figures).toHaveText("Count2,000Sum2,001,000Average1,000.50");
  await expect(grid.getByTestId("figures-said")).toHaveText(
    "Count 2,000, Sum 2,001,000, Average 1,000.50",
  );
});

/**
 * A foot with too little room drops whole items, Average first, and keeps Sum;
 * its hover card still says every figure (`footFit`, `footCard`).
 * `comparison-bar.spec.ts` checks the comparison (parity).
 */
test("a narrow viewer's foot drops Average and keeps Sum, and its hover card says them all", async ({
  app,
  window,
}) => {
  await resize(app, window, 1200);
  const file = join(WORKSPACE, "figures-narrow.csv");
  writeFileSync(file, "id,amount\n1,1234567.25\n2,7654321.75\n3,1111111.50\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  const foot = grid.locator(".footbox");
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  await cell("1,234,567.25").click();
  await cell("1,111,111.5").click({ modifiers: ["Shift"] });
  await expect(foot.locator(".footfigures")).toHaveText(
    "Count3Sum10,000,000.50Average3,333,333.50",
  );

  await expectFootDropsAverageFirst(app, window, foot, 1200);
  // On the shape: each figure has its own card (`figureCard`).
  await foot.locator(".footsize").hover();
  await expect(grid.locator("#barcard")).toHaveText(
    "3 rows × 2 columns · 49 B" +
      "Count 3: the cells that are not empty" +
      "Sum 10,000,000.50, of 3 number cells" +
      "Average 3,333,333.50, of 3 number cells",
  );
});

/**
 * A click on a figure in the foot puts its value on the clipboard without
 * thousands groups, so a spreadsheet in any locale reads it as a number. Each
 * figure is a button, which a key presses too, with a hover card that says a
 * click copies it. `comparison-bar.spec.ts` checks the comparison (parity).
 */
test("a click on a viewer's Sum copies it without groups", async ({ clipboard, app, window }) => {
  const file = join(WORKSPACE, "figures-copy.csv");
  writeFileSync(file, "id,amount\n1,1234567.25\n2,7654321.75\n3,1111111.50\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  const foot = grid.locator(".footbox");
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  await cell("1,234,567.25").click();
  await cell("1,111,111.5").click({ modifiers: ["Shift"] });
  const sum = foot.getByRole("button", { name: "Sum 10,000,000.50" });
  await expect(sum).toBeVisible();
  await app.evaluate(({ clipboard }) => clipboard.clear());

  await sum.click();
  await expect.poll(clipboard).toBe("10000000.50");
  await expectFigureCard(grid, sum, "Sum of 3 number cellsClick to copy");

  await foot.getByRole("button", { name: "Average 3,333,333.50" }).press("Enter");
  await expect.poll(clipboard).toBe("3333333.50");
});

/**
 * *Refresh* is a glyph at every step, its word kept as its name and card,
 * as in a comparison (parity, `comparison-bar.spec.ts`). A file that moved still
 * says so in words, on a tag joined to the glyph.
 */
test("the viewer's Refresh is a glyph named Refresh, joined to the tag when the file has moved", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const name = "refresh-glyph.csv";
  writeFileSync(join(WORKSPACE, name), "id,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    expect(await barStageOf(grid)).toBe("full");
    await expectRefreshGlyph(grid);

    writeFileSync(join(WORKSPACE, name), "id,name\n1,ann\n2,bob\n3,cy\n");

    await expectRefreshGlyph(grid, "Changed");
    await expect(grid.getByRole("group", { name: "The file has changed on disk." })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/** The viewer's bar parts stand 16px apart, as a comparison's do (parity, ADR-0062). */
test("the viewer's bar parts stand 16px apart, as a comparison's do", async ({ app, window }) => {
  await resize(app, window, ROOMY_BAR);
  const { grid } = await openOrders(window);
  expect(await barPartsGap(grid)).toBe(16);
});

test("the viewer's bar drops its words one group at a time, as a comparison's does, and gets them back", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid } = await openOrders(window);
  // A column hidden by hand brings the columns button.
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
  await customer.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  const columns = grid.getByRole("button", { name: "Show 1 hidden column", exact: true });
  const readAs = grid.getByRole("button", { name: "Read as", exact: true });
  const goTo = grid.getByRole("button", { name: "Go to column", exact: true });
  const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
  await expect(columns).toHaveText("Show 1 hidden column", { useInnerText: true });
  await expect(goTo).toHaveText("Go to column", { useInnerText: true });
  await expect(refresh).toHaveText("", { useInnerText: true });
  expect(await barStageOf(grid)).toBe("full");

  // Narrowed a step at a time: the viewer's steps come in the comparison's
  // order, without the arrows and the counts it does not have, each group's
  // words gone from its step on, and the bar one line at each.
  let width = ROOMY_BAR;
  let stage: BarStep = "full";
  const seen: BarStep[] = [stage];
  while (stage !== "icons") {
    width -= 12;
    expect(width, "the bar reaches its last step").toBeGreaterThan(300);
    await resize(app, window, width);
    const says = await barSays(grid);
    expectBarWords(
      says,
      { label: "Show 1 hidden column", short: "1 hidden", count: "1" },
      `at ${width}px`,
    );
    expect(barReached(says.stage, stage), `${says.stage} after ${stage}, at ${width}px`).toBe(true);
    expect(await offTheBarsLine(grid), `at ${width}px`).toBeLessThan(4);
    if (says.stage !== stage) {
      seen.push(says.stage);
    }
    stage = says.stage;
  }
  // The page switch drops its words first, before the tools drop theirs.
  // Read as is its glyph alone at every step, so `readas` saves no room.
  expect(seen).toEqual(["full", "pages", "goto", "columns", "icons"]);
  // Each control its glyph alone (the columns button its count), its label
  // kept as its name and its tooltip or card.
  for (const control of [readAs, goTo, refresh]) {
    await expect(control).toBeVisible();
    await expect(control).toHaveText("", { useInnerText: true });
  }
  for (const page of ["Rows", "Columns"] as const) {
    await expect(pageTab(grid, page)).toHaveText("", { useInnerText: true });
    await expect(pageTab(grid, page)).not.toHaveAttribute("title");
  }
  await expect(columns).toHaveText("1", { useInnerText: true });
  // Read as, Go to column and Refresh have a hover card, and no browser tooltip as well.
  await expect(readAs).not.toHaveAttribute("title");
  await expect(goTo).not.toHaveAttribute("title");
  await expect(refresh).not.toHaveAttribute("title");
  await columns.hover();
  await expect(
    grid.locator("#quietcard").getByText("Show 1 hidden column", { exact: true }),
  ).toBeVisible();
  await grid.locator(".paths").hover();
  // Narrower still, it stays at its last step, and the filter box, in the bar,
  // narrows to the room left, and does not cover the tools (ADR-0092).
  await resize(app, window, width - 100);
  await expect.poll(() => barStageOf(grid)).toBe("icons");
  expect(await offTheBarsLine(grid)).toBeLessThan(4);
  await expectInTheBar(grid);

  await resize(app, window, ROOMY_BAR);
  await expect(goTo).toHaveText("Go to column", { useInnerText: true });
  await expect(refresh).toHaveText("", { useInnerText: true });
  expect(await offTheBarsLine(grid)).toBeLessThan(4);
});

/**
 * The columns button keeps its noun one step longer than the other tools
 * (ADR-0062): `1 hidden` at the `columns` step, `1` at the `icons` step, its
 * whole label always its name and, when it shows less, its card's first line.
 * The comparison's spec holds the same test.
 */
test("the viewer's columns button keeps its noun at the columns step", async ({ app, window }) => {
  await resize(app, window, ROOMY_BAR);
  const { grid } = await openOrders(window);
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
  await customer.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await expectColumnsButtonSteps(app, window, grid, {
    label: "Show 1 hidden column",
    short: "1 hidden",
    count: "1",
  });
});

/**
 * The filter bar's [[hover card]]s, and the quiet button's, open after a short
 * wait on hover, and at once on the focus. The `?` has its card only, and no
 * browser tooltip.
 * `comparison-bar.spec.ts` checks that the `?` card waits there too (parity).
 */
test("the viewer's copy, ? and quiet cards open after a wait on hover, and at once on a focus that Tab moves", async ({
  clipboard,
  front,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const copy = grid.getByRole("button", { name: /as Python$/ });
  const help = grid.getByRole("button", { name: "Filter syntax" });
  const copyCard = grid.locator("#copytip");
  const helpCard = grid.locator("#filterhelp");
  const quiet = grid.getByRole("button", { name: "Show 1 hidden column" });
  const quietCard = grid.locator("#quietcard");

  // The quiet button's card, which a column hidden by hand brings, waits too.
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
  await customer.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  // The focus in the tab, so Esc goes to it.
  await grid.getByText("Köln", { exact: true }).click();
  await quiet.hover();
  await expect(quietCard).toBeHidden();
  await expect(quietCard).toBeVisible();
  // Esc closes it, and leaves no carry-over that opens the next card at once.
  await window.keyboard.press("Escape");
  await expect(quietCard).toBeHidden();

  // The copy icon and the `?` show only while the box has the focus (ADR-0092).
  await filterBox.focus();
  await copy.hover();
  await expect(copyCard).toBeHidden();
  await expect(copyCard).toBeVisible();
  // The icon's name for a screen reader is the card's heading.
  await expect(copyCard.locator(".filterhelphead")).toHaveText(
    (await copy.getAttribute("aria-label")) ?? "",
  );
  // Esc closes the card first, and the box keeps the focus, so the icons stay.
  await window.keyboard.press("Escape");
  await expect(copyCard).toBeHidden();
  await expect(filterBox).toBeFocused();

  await expect(help).not.toHaveAttribute("title");
  await help.hover();
  await expect(helpCard).toBeHidden();
  await expect(helpCard).toBeVisible();
  await expect(help).toHaveAttribute("aria-expanded", "true");

  // Tab onto the icon opens the copy card with no wait.
  await filterBox.focus();
  await window.keyboard.press("Tab");
  await expect(copy).toBeFocused();
  await expect(copyCard).toBeVisible({ timeout: 250 });

  // A press still says that the copy worked.
  await copy.click();
  await expect(copyCard).toContainText("Copied to the clipboard.");
});

/**
 * The bar's status is in the page before a filter, says that a filter is
 * running, then says the count, and is empty again without a filter.
 * `comparison-bar.spec.ts` checks the same (parity).
 */
test("the viewer's status is in the page at all times, and says the running text or the count", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const { status, said, drawn } = await listenToStatus(grid);
  await expect(status).toHaveText("");

  await runFilter(filterBox, FILTER);
  await expectCountDrawn(status, COUNT);
  await expectHeard(status, `${COUNT}.`);
  expect(await said()).toContain("Filtering… Esc stops it.");
  expect(await drawn()).toContain("Filtering… Esc stops it.");

  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expect(grid.getByText("0 of 3 rows", { exact: true })).toBeVisible();
  await expectHeard(status, "No row matches the filter. 0 of 3 rows.");

  await filterBox.selectText();
  await filterBox.press("Backspace");
  await expect(status).toHaveText("");
});

/**
 * A viewer's bar is not as full as a comparison's, so its count stays at each
 * step of the bar (ADR-0062). `comparison-bar.spec.ts` checks that a comparison's
 * leaves at `countout`, the one difference between the two.
 */
test("out of room, a viewer's count stays in the bar", async ({ app, window }) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await openOrders(window);
  const { status } = await listenToStatus(grid);
  await runFilter(filterBox, FILTER);
  await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();
  await filterBox.blur();
  await expect.poll(() => barStageOf(grid)).toBe("full");

  let width = ROOMY_BAR;
  let stage = "full";
  while (stage !== "icons") {
    width -= 24;
    expect(width, "the bar reaches its last step").toBeGreaterThan(300);
    await resize(app, window, width);
    stage = (await barSays(grid)).stage;
    expect(stage).not.toBe("countout");
    // Drawn, whole or short (`2/3`, about 20px), and not out of the bar, where it is 1px.
    expect(await statusWidth(status), `at ${stage}`).toBeGreaterThan(10);
  }
});

/**
 * Out of room, the first change in a viewer's bar is that the count gets
 * short, as in a comparison (ADR-0062, the count gets short first and leaves
 * late): `2/3`, with the bar's hover card on it saying the exact whole count,
 * and the status still saying the whole count. At `full`, the whole count
 * opens no card. `comparison-bar.spec.ts` checks the same (parity).
 */
test("out of room, a viewer's count gets short first, and its hover card says the whole count", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await openOrders(window);
  const { status } = await listenToStatus(grid);
  await runFilter(filterBox, FILTER);
  await filterBox.blur();
  await expect.poll(() => barStageOf(grid)).toBe("full");
  await expectNoCountCard(grid, status, COUNT);

  const width = await narrowTo(app, window, grid, "fraction", ROOMY_BAR);
  expect((await barSays(grid)).pages).not.toBe("");
  await expectShortCount(grid, status, "2/3", COUNT);
  await expectHeard(status, `${COUNT}.`);

  await narrowTo(app, window, grid, "icons", width);
  await expectCountDrawn(status, "2/3");
  await expectHeard(status, `${COUNT}.`);

  await resize(app, window, ROOMY_BAR);
  await expect.poll(() => barStageOf(grid)).toBe("full");
  await expectCountDrawn(status, COUNT);
});
