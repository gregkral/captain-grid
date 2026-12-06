import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import {
  EACH_TYPE_COLUMNS,
  EACH_TYPE_FRAME,
  FRUIT_PARQUET,
  LICENSE_TXT,
  CD_NOTES_LEFT,
  ORDERS_XLSX,
  place,
  placeSheets,
  placeSharedNames,
  placeTitledTyped,
  placeTyped,
  placeTallWidePair,
  placeWideSharedNames,
  placeWidePair,
  placeUnnamedPair,
  placeMidnightPair,
  placeGroupedPair,
  placeWrappedTextPair,
  readWorkbook,
  SHARED_ROWS_CSV,
  WRAPPED_FOUR,
  WRAPPED_SEVEN,
  WRAPPED_WIDE,
  longCsv,
} from "./files.ts";
import {
  expectEachTypeShape,
  inkAndMark,
  typeGlyphShapes,
  expectOrphaned,
  expectNoChangeMarks,
  editorTabs,
  pressReopen,
  restartExtensionHost,
  activeWebview,
  clearOpenSelection,
  pointedAt,
  tabIntoGrid,
  expectStopsAroundGrid,
  expectFirstKeyStarts,
  expectOpensOnNoCell,
  expectFirstSeenPinnedAndScrolled,
  clickPlace,
  expectPlace,
  railsAt,
  type Place,
  expectRingOnlyOnKeyboardFocus,
  expectNoRingWhereEscapeGivesFocus,
  expectPicklistKeepsShiftTab,
  expectFocusComesBack,
  menuKeysOpenCellMenu,
  menuKeysFollowSelection,
  expectFocusComesBackToGridMenuAndHelp,
  sharedNamesHeaded,
  sharedNamesListed,
  edgeMarked,
  scrollBarsAtRest,
  edgesFirmWhileHidden,
  goToScrollsToLit,
  goToShowsPinAndSort,
  hiddenLineLightsNothing,
  answerDialog,
  chooseOnGrid,
  columnMenuTarget,
  columnMenuItems,
  glyphOf,
  PIN_REFUSED_WIDTH,
  selectableColumns,
  expectSelectedColumnsGroup,
  expectSelectedColumnsPinRefused,
  typeWordLook,
  menuItems,
  openGridMenu,
  barStageOf,
  expectAtRightEdge,
  expectHelpStaysAsClearComes,
  expectClearFilterKey,
  expectPastedBreaksAreSpaces,
  expectTabToTheEnd,
  expectCutFilterCard,
  expectBoxShowsAllText,
  expectClickAfterTextToTheEnd,
  expectRecalledWhole,
  expectRecentCutAndHovered,
  expectArrowsMoveBetweenLines,
  drawnBox,
  expectInTheBar,
  expectBoxInTheBar,
  expectBoxGrowsWithFocus,
  expectBarHoldsWhenFocusLeaves,
  expectGroupsLeaveForBox,
  expectListUnderBox,
  expectBarLabels,
  expectMark,
  expectPathRow,
  expectUnderGrownBox,
  expectRefreshGlyph,
  barSays,
  barPartsGap,
  expectBarWords,
  expectColumnsButtonSteps,
  tabIconOf,
  engineMemoryItem,
  ENGINE_MEMORY,
  expect,
  explorerItem,
  explorerMenu,
  focusRing,
  linkReply,
  literal,
  expectRefusedInPlace,
  expectUnopenedCard,
  offTheBarsLine,
  openHelp,
  expectHelpLeavesTheGrid,
  expectHelpWidthRemembered,
  openLink,
  runCommand,
  tokenInk,
  test,
  userSettings,
  resize,
  ROOT,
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
  noMatchCard,
  PACE,
  WORKSPACE,
  numbersOffTheirLines,
  expectDayFitted,
  expectBarStaysOnColumns,
  expectHighContrastTabs,
  expectPageTabLook,
  expectSelectionInMarkColour,
  withoutRowBand,
  expectEdgeMarks,
  expectEdgeMarksInHighContrast,
  expectOnPage,
  expectPageSwitchKeys,
  expectPageKeys,
  expectGoToKey,
  expectReadKeys,
  expectBarGlyphs,
  expectSaveAsHolds,
  expectSaveAsIcon,
  expectSaveAsCommand,
  expectLongSaveCancelled,
  expectOwnFileRefused,
  expectRememberedExcelFalls,
  expectRevealed,
  expectSavedNoticeGoes,
  expectSaveAsKeys,
  saveAsIcon,
  savePanel,
  expectSaveListCut,
  expectSaveListFits,
  saveTo,
  savedNotice,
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
  listenToStatus,
  expectHeard,
  statusWidth,
  expectLongFilterCut,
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
  MONTHS,
  expectCurrentMatch,
  expectStepBelowWrappedBox,
} from "./vscode.ts";
import { barReached } from "../src/view/room.ts";
import { COUNTING } from "../src/view/messages.ts";
import type { BarStep } from "../src/view/room.ts";

/**
 * A file opened with *Open with Captain Grid*, one of each format a user most often
 * has: every column in the header with its [[column type]], the first row's
 * values, and the last row's once the grid is scrolled to its end.
 */
type Opened = {
  specimen: string;
  /** Each column's name and its type word, as the header says it. */
  columns: [string, string][];
  /**
   * Some of the values the first row shows, the first of them the one the
   * wheel is pointed at. Each is found by its text alone, so each is one no
   * other cell in the file holds.
   */
  first: string[];
  /** Some of the values the last row shows, the first of them the one the scroll waits for. */
  last: string[];
  /** Whether the last row starts off screen, so that only a scroll reaches it. */
  long: boolean;
};

const FILES: Record<string, Opened> = {
  csv: {
    specimen: SHARED_ROWS_CSV,
    columns: [
      ["id", "int"],
      ["name", "text"],
      ["amount", "int"],
    ],
    first: ["alice"],
    last: ["carol", "30"],
    long: false,
  },
  xlsx: {
    specimen: ORDERS_XLSX,
    columns: [
      ["id", "int"],
      ["customer", "text"],
      ["city", "text"],
      ["price", "float"],
      ["quantity", "int"],
      ["total", "float"],
      ["ordered", "date"],
      ["note", "text"],
    ],
    first: ["Zoë", "Köln", "10.25", "first order"],
    last: ["François", "Zürich", "refund of €7"],
    long: false,
  },
  parquet: {
    specimen: FRUIT_PARQUET,
    columns: [["FRUIT", "text"]],
    first: ["apple_banana_mango0"],
    last: ["apple_banana_mango998001"],
    long: true,
  },
};

/**
 * *Swap Sides* is a comparison's alone: a viewer has one side (ADR-0067), and
 * no divider for the button to stand on (ADR-0070).
 */
test("a viewer has no Swap Sides", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByTestId("column-header").first()).toBeVisible();
  const buttons = window.locator(".editor-group-container.active .editor-actions");
  await expect(buttons.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  await expect(buttons.getByRole("button", { name: "Swap Sides" })).toHaveCount(0);
  await expect(grid.getByRole("button", { name: "Swap Sides" })).toHaveCount(0);
});

/** The title bar of the group in front: the buttons VS Code draws for the tab there. */
const titleBar = (window: Page): Locator =>
  window.locator(".editor-group-container.active .editor-actions");

/** The title bar's *Open as Text*, which only a viewer of a text table has (ADR-0076). */
const openAsText = (window: Page): Locator =>
  titleBar(window).getByRole("button", { name: "Open as Text", exact: true });

/**
 * *Open as Text*, just left of Help, opens the viewer's csv in VS Code's text
 * editor as the tab in front (ADR-0076).
 */
test("Open as Text in the title bar opens a csv viewer's file in the text editor", async ({
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  await expect(activeWebview(window).getByTestId("column-header").first()).toBeVisible();
  await expect(openAsText(window)).toBeVisible();
  const labels = await titleBar(window)
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(labels.indexOf("Open as Text")).toBe(labels.indexOf("Help") - 1);

  await openAsText(window).click();
  await readingText(window, name);
  // VS Code keeps the viewer as a second tab in the same group.
  await expect(
    window.locator(".editor-group-container.active").getByRole("tab", { name, exact: true }),
  ).toHaveCount(2);
});

/**
 * A setting that names Captain Grid for every csv does not send *Open as Text*
 * back to a viewer: it opens VS Code's own text editor by name.
 */
test("Open as Text opens the text editor though a setting names the viewer for csv", async ({
  window,
}) => {
  try {
    userSettings({ "workbench.editorAssociations": { "*.csv": "captainGrid.viewer" } });
    const name = await place(window, SHARED_ROWS_CSV);
    await explorerMenu(window, name, "Open with Captain Grid");
    await expect(activeWebview(window).getByTestId("column-header").first()).toBeVisible();
    await openAsText(window).click();
    await readingText(window, name);
  } finally {
    userSettings();
  }
});

/**
 * *Open as Text* is there only while the tab in front is a viewer of a text
 * table on disk (ADR-0076): not for a workbook, a viewer with no file yet or a
 * comparison, and it follows the viewer's path field to another file.
 */
test("Open as Text shows only while a viewer of a text table is in front", async ({ window }) => {
  const orders = await place(window, ORDERS_XLSX);
  const csv = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, orders, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("Köln", { exact: true })).toBeVisible();
  await expect(titleBar(window).getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(openAsText(window)).toHaveCount(0);

  // The path field moves the tab to the csv, and the button comes; back, and it goes.
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  await field.fill(csv);
  await field.press("Enter");
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await expect(openAsText(window)).toBeVisible();
  await field.fill(orders);
  await field.press("Enter");
  await expect(grid.getByText("Köln", { exact: true })).toBeVisible();
  await expect(openAsText(window)).toHaveCount(0);
  await field.fill(csv);
  await field.press("Enter");
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await expect(openAsText(window)).toBeVisible();

  // A viewer with no file yet has nothing to open.
  await runCommand(window, "Captain Grid: Viewer");
  await expect(
    window.getByRole("tab", { name: "Viewer", exact: true, selected: true }),
  ).toBeVisible();
  await expect(titleBar(window).getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(openAsText(window)).toHaveCount(0);

  // Back on the csv's viewer, it comes again.
  await window.getByRole("tab", { name: new RegExp(`^${literal(csv)}`) }).click();
  await expect(openAsText(window)).toBeVisible();

  // A comparison of two csvs has none: its text form would be a text diff.
  const pair = await placeUnnamedPair(window);
  await explorerMenu(window, pair.left, "Captain Grid: Select for Compare");
  await explorerMenu(window, pair.right, "Captain Grid: Compare with Selected");
  await expect(
    window.getByRole("tab", { name: `${pair.left} ↔ ${pair.right}`, selected: true }),
  ).toBeVisible();
  await expect(titleBar(window).getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(openAsText(window)).toHaveCount(0);
});

/** The tab in front is VS Code's own text editor on `name`, with the file's lines in it. */
async function readingText(window: Page, name: string): Promise<void> {
  // The lines first: until they show, the viewer's tab can still be the selected one.
  await expect(window.locator(".editor-group-container.active .view-lines")).toContainText("alice");
  const tab = window.getByRole("tab", { name: new RegExp(`^${literal(name)}`), selected: true });
  await expect(tab).toBeVisible();
  expect(await tabIconOf(tab)).not.toMatch(/media\/tab\.svg/);
}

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

for (const [format, file] of Object.entries(FILES)) {
  test(`a ${format} opens in the viewer and scrolls to its last row`, async ({ window }) => {
    const name = await place(window, file.specimen);

    await explorerMenu(window, name, "Open with Captain Grid");

    const grid = activeWebview(window);
    await expect(grid.getByTestId("column-header")).toHaveCount(file.columns.length);
    for (const [column, type] of file.columns) {
      const header = grid
        .getByTestId("column-header")
        .filter({ has: grid.getByText(column, { exact: true }) });
      await expect(header).toHaveCount(1);
      await expect(header.getByText(type, { exact: true })).toBeVisible();
    }

    // Only a workbook has sheets to draw as tabs in the foot.
    await expect(grid.getByRole("tablist", { name: "Sheets" })).toHaveCount(
      format === "xlsx" ? 1 : 0,
    );
    for (const value of file.first) {
      await expect(grid.getByText(value, { exact: true })).toBeVisible();
    }
    const last = grid.getByText(file.last[0], { exact: true });
    if (file.long) {
      // Not drawn at all yet: the grid draws only the rows on screen.
      await expect(last).toHaveCount(0);
    }

    // A wheel over the rows, as far as it will go, until the last row is drawn.
    await grid.getByText(file.first[0], { exact: true }).hover();
    await expect(async () => {
      await window.mouse.wheel(0, 100_000);
      await expect(last).toBeVisible({ timeout: 1_000 * PACE });
    }).toPass({ timeout: 15_000 * PACE });
    for (const value of file.last) {
      await expect(grid.getByText(value, { exact: true })).toBeVisible();
    }
  });
}

test("the viewer opens a date column fitted to its day, without the midnight", async ({
  window,
}) => {
  const { left } = await placeMidnightPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  await expectDayFitted(activeWebview(window));
});

test("the viewer draws a number cell with its thousands grouped", async ({ window }) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("897,987,987", { exact: true })).toBeVisible();
  // A whole number in a float column has no `.0`, as in the comparison (parity).
  await expect(grid.getByText("1,234,567", { exact: true })).toBeVisible();
  await expect(grid.getByText("1,234,567.0", { exact: true })).toHaveCount(0);
});

/**
 * A search term without groups finds a grouped number, and the mark covers the
 * digits it matched and the comma between them (ADR-0106). `comparison.spec.ts`
 * holds the same in each pane (parity).
 */
test("the viewer's filter finds a grouped number without its groups and marks across the comma", async ({
  window,
}) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("897987");
  await filterBox.press("Enter");
  const cell = grid.locator(".row .cell").filter({ hasText: "897,987,987" });
  await expect(cell.locator("mark.matched")).toHaveText("897,987");
  await expect(grid.locator(".row .cell").filter({ hasText: /^12$/ })).toHaveCount(0);
});

/**
 * The matches in the active cell are the current match (ADR-0113): a click on a
 * lit cell draws it in gold, and an arrow key off the cell takes the gold away.
 * `comparison.spec.ts` holds the same in each pane (parity).
 */
test("the viewer draws the matches in the active cell as the current match", async ({
  window,
}) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("5");
  await filterBox.press("Enter");
  const cells = grid.locator(".row .cell");
  const first = cells.filter({ hasText: /^5\.6$/ }).locator("mark.matched");
  const second = cells.filter({ hasText: /^1,234,567$/ }).locator("mark.matched");
  // Running the filter makes no match current.
  await expectCurrentMatch(first, second, false);
  await cells.filter({ hasText: /^5\.6$/ }).click();
  await expectCurrentMatch(first, second, true);
  await grid.getByRole("grid").first().press("ArrowLeft");
  await expectCurrentMatch(first, second, false);
});

/**
 * The chevrons step the active cell through the filter's matches (ADR-0113):
 * they show only after a run, Enter and Shift+Enter in the box step once the
 * text has run, F3 and Shift+F3 step from anywhere in the tab, each step is
 * said, and ⌄ goes off at the last match. `comparison.spec.ts` holds the same
 * across the two panes (parity).
 */
test("the viewer steps through the filter's matches with the chevrons, F3 and Enter", async ({
  window,
}) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const next = grid.getByRole("button", { name: "Next match" });
  const previous = grid.getByRole("button", { name: "Previous match" });
  const said = grid.getByTestId("difference-said");
  await filterBox.pressSequentially("5");
  // Text that has not run shows the Enter key in the chevrons' place.
  await expect(next).toBeHidden();
  await filterBox.press("Enter");
  await expect(next).toBeVisible();
  const cells = grid.locator(".row .cell");
  const first = cells.filter({ hasText: /^5\.6$/ }).locator("mark.matched");
  const second = cells.filter({ hasText: /^1,234,567$/ }).locator("mark.matched");
  await expectCurrentMatch(first, second, false);
  // Enter in the box, with its text run, steps and does not run again.
  await filterBox.press("Enter");
  await expectCurrentMatch(first, second, true);
  await expect(said).toHaveText("Row 2, price, 5.6");
  await window.keyboard.press("F3");
  await expectCurrentMatch(second, first, true);
  await expect(said).toHaveText("Row 3, price, 1,234,567");
  // The last match: nothing after it.
  await expect(next).toBeDisabled();
  await filterBox.press("Shift+Enter");
  await expectCurrentMatch(first, second, true);
  await expect(next).toBeEnabled();
  await expect(previous).toBeDisabled();
  await next.click();
  await expectCurrentMatch(second, first, true);
});

/** A filter that lights no cell has no chevrons, and F3 does nothing (ADR-0113). */
test("the viewer shows no chevrons for a filter that lights no cell", async ({ window }) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("[price] > 3");
  await filterBox.press("Enter");
  await expect(grid.locator(".filtercount")).toHaveText(/2/);
  await expect(grid.getByRole("button", { name: "Next match" })).toBeHidden();
  await window.keyboard.press("F3");
  await expect(grid.getByTestId("difference-said")).toHaveText("");
});

/**
 * A long filter wraps over the grid's top with the focus: a step to a match
 * under its lines scrolls the match out from under them, and Enter adds no
 * line (ADR-0113). `comparison.spec.ts` holds the same (parity).
 */
test("the viewer steps to a match under a wrapped filter box", async ({ window }) => {
  const { left } = await placeTallWidePair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (name: string) => grid.getByRole("gridcell", { name, exact: true });
  await expect(cell("c01 r0")).toBeVisible();
  await expectStepBelowWrappedBox(grid, cell("c01 r0"), cell("c01 r29"), cell("c01 r30"));
});

test("the viewer wraps long text up to the row-height limit and caps columns at half the grid", async ({
  app,
  front,
  window,
}) => {
  await resize(app, window, 1000);
  const { left } = await placeWrappedTextPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const fourLines = grid.getByText(WRAPPED_FOUR, { exact: true });
  const sevenLines = grid.getByText(WRAPPED_SEVEN, { exact: true });
  const wide = grid.getByText(WRAPPED_WIDE, { exact: true });
  const tail = grid.getByText("tail", { exact: true });

  await expect(fourLines).toBeVisible();
  await expect(sevenLines).toBeVisible();
  await expect(wide).toBeVisible();
  await expect(tail).toBeVisible();
  const expanded = (await fourLines.boundingBox())!.height;
  const capped = (await sevenLines.boundingBox())!;
  const wrappedWide = (await wide.boundingBox())!;
  expect(expanded).toBeGreaterThan(22);
  expect(expanded).toBeLessThanOrEqual(72);
  expect(capped.height).toBe(expanded);
  expect((await tail.boundingBox())!.y).toBeGreaterThanOrEqual(capped.y + capped.height);
  expect(wrappedWide.height).toBeGreaterThan(22);
  expect(wrappedWide.height).toBeLessThanOrEqual(72);
  expect((await tail.boundingBox())!.y).toBeGreaterThanOrEqual(wrappedWide.y + wrappedWide.height);

  const scroll = grid.locator(".scroll");
  const gridBox = (await scroll.boundingBox())!;
  const available = await scroll.evaluate((element) => element.clientWidth);
  const description = grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText("description", { exact: true }) });
  expect((await description.boundingBox())!.width).toBeLessThanOrEqual(available / 2 + 1);

  const id = grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText("id", { exact: true }) });
  const grip = (await id.locator(".grip").boundingBox())!;
  await window.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await window.mouse.down();
  await window.mouse.move(gridBox.x + gridBox.width - 1, grip.y + grip.height / 2, {
    steps: 8,
  });
  await window.mouse.up();
  await expect
    .poll(async () => (await id.boundingBox())!.width)
    .toBeLessThanOrEqual(available / 2 + 1);

  await resize(app, window, 800);
  const narrowerHalf = (await scroll.evaluate((element) => element.clientWidth)) / 2 + 1;
  await expect
    .poll(async () => (await description.boundingBox())!.width)
    .toBeLessThanOrEqual(narrowerHalf);
  await expect.poll(async () => (await id.boundingBox())!.width).toBeLessThanOrEqual(narrowerHalf);
});

/**
 * A viewer is one grid a screen reader can read: named for its file and the
 * file's whole shape, every row headed by the number drawn beside it, and the
 * thousand rows of the parquet counted though a screenful is drawn.
 */
test("a screen reader reads the viewer as a grid of the whole file", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const table = grid.getByRole("grid", { name: `${name}, 1,000 rows, 1 column` });
  await expect(table).toHaveAttribute("aria-rowcount", "1001");
  await expect(table).toHaveAttribute("aria-colcount", "2");
  await expect(table).toMatchAriaSnapshot(`
    - grid:
      - row:
        - columnheader "Row"
        - columnheader "FRUIT"
      - rowgroup:
        - row:
          - rowheader "2"
          - gridcell "apple_banana_mango0"
  `);
});

/**
 * A viewer's editor tab shows the Captain Grid mark as its icon, as a
 * comparison's does.
 */
test("a viewer's editor tab shows the Captain Grid mark", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  const tab = window.getByRole("tab", { name: new RegExp(`^${literal(name)}`), selected: true });
  await expect.poll(() => tabIconOf(tab)).toMatch(/media\/tab\.svg/);
});

/**
 * A viewer's path is drawn as a comparison's is: its folder set apart from its
 * file's name, the name last; and, not being a field, says nothing of Enter.
 */
test("a viewer's path sets its folder apart from its file's name", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  const folder = "nested";
  const nested = join(WORKSPACE, folder);
  mkdirSync(nested, { recursive: true });
  renameSync(join(WORKSPACE, name), join(nested, name));
  try {
    await runCommand(window, "Refresh Explorer");
    await (await explorerItem(window, folder)).click();
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    const shownFolder = grid.getByText(new RegExp(`^${literal(folder)}[\\\\/]$`));
    const shownName = grid.getByText(name, { exact: true });
    await expect(shownFolder).toBeVisible();
    await expect(shownName).toBeVisible();
    expect((await shownName.boundingBox())!.x).toBeGreaterThan(
      (await shownFolder.boundingBox())!.x,
    );
    // A field, which opens what is typed there rather than comparing it.
    const field = grid.getByRole("combobox", { name: "File path", exact: true });
    await field.focus();
    await expect(field).toHaveAccessibleDescription("Enter to open · Esc to cancel");
    await expect(grid.getByText(/Enter to compare/)).toHaveCount(0);
  } finally {
    rmSync(nested, { recursive: true, force: true });
  }
});

/**
 * A viewer whose extension host restarted is an [[orphaned tab]] (ADR-0081),
 * as a comparison is: a filter typed in it finds out within a few seconds,
 * and the banner says so in the comparison's words. The rows stay.
 */
test("an orphaned viewer says so when a filter waits, and keeps its rows", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);

  await restartExtensionHost(window);
  await runFilter(filterBox, FILTER);

  await expectOrphaned(grid);
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
});

/**
 * Reopen in an orphaned viewer opens the same file again in its place, with
 * the filter the user typed run, as a comparison's Reopen keeps what was
 * staged (ADR-0081). The orphaned tab is gone.
 */
test("Reopen opens an orphaned viewer again with its filter", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  const before = await editorTabs(window);

  await restartExtensionHost(window);
  await runFilter(filterBox, FILTER);
  await expectOrphaned(grid);
  await pressReopen(window, grid);

  const reopened = activeWebview(window);
  await expect(reopened.getByText(COUNT, { exact: true })).toBeVisible({ timeout: 20_000 * PACE });
  await expectRows(reopened, LET_THROUGH, HELD_BACK);
  await expect(reopened.getByRole("textbox", { name: "Filter" })).toHaveValue(FILTER);
  await expect.poll(() => editorTabs(window)).toEqual(before);
});

/**
 * A viewer's path pointed at another file, typed or browsed for (ADR-0061):
 * read in the same tab, which is named after it, and nothing of the file it
 * replaces comes across — here, the filter. A path with nothing at it, or a
 * file Captain Grid does not read, is refused under the field, what was typed
 * kept, over the file still on screen. The browse dialog opens in the folder
 * of the file on screen.
 */
test("a viewer's path is pointed at another file, typed or browsed for", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  const orders = basename(ORDERS_XLSX);
  const csv = await place(window, SHARED_ROWS_CSV);
  const unread = join(WORKSPACE, await place(window, LICENSE_TXT));
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  const browse = grid.getByRole("button", { name: "Browse for a file", exact: true });
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);

  // Nothing there: refused in words, the text kept, the workbook still filtered.
  await field.fill("missing.csv");
  await field.press("Enter");
  await expect(field).toHaveAccessibleErrorMessage(
    `There is no file at ${join(WORKSPACE, "missing.csv")}.`,
  );
  await expect(field).toHaveValue("missing.csv");
  await expectFiltered(grid);

  // A name, found beside the workbook: the tab is of it now, and the filter went.
  await field.fill(csv);
  await field.press("Enter");
  await expect(window.getByRole("tab", { name: csv, exact: true, selected: true })).toBeVisible();
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await expectRows(grid, [], [...LET_THROUGH, ...HELD_BACK]);
  await expect(filterBox).toHaveValue("");
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveValue(`\u200e${csv}\u200e`);

  // Before its field: left of it, and first in the Tab order.
  const browseBox = (await browse.boundingBox())!;
  const fieldBox = (await field.boundingBox())!;
  expect(browseBox.x + browseBox.width).toBeLessThanOrEqual(fieldBox.x);
  await browse.focus();
  await window.keyboard.press("Tab");
  await expect(field).toBeFocused();

  // Browsed for: opened where the file on screen is; a file it does not read
  // refused under the field, and the workbook picked read in its place.
  await browse.click();
  const dialog = window.locator(".quick-input-widget");
  await expect(dialog.getByRole("textbox")).toHaveValue(
    new RegExp(`^${literal(WORKSPACE)}[\\\\/]?$`, "i"),
  );
  await answerDialog(window, "View a file", unread);
  await expect(field).toHaveAccessibleErrorMessage(/^Captain Grid does not read \.txt files\./);
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await browse.click();
  await answerDialog(window, "View a file", join(WORKSPACE, orders));
  await expect(
    window.getByRole("tab", { name: orders, exact: true, selected: true }),
  ).toBeVisible();
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], ["carol"]);
});

/**
 * A recent path with a folder too long for the list keeps its file's name
 * whole and gives way from the folder's start (ADR-0083). The mouse on an
 * entry does not highlight it, so Enter after it still reads the typed path.
 */
test("a viewer's recent path keeps its name whole, and the mouse does not highlight it", async ({
  window,
}) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  const orders = basename(ORDERS_XLSX);
  const segments = Array.from({ length: 6 }, (_, at) => `exports-${at}-kept-for-a-long-time`);
  const folder = join(...segments);
  mkdirSync(join(WORKSPACE, folder), { recursive: true });
  copyFileSync(join(WORKSPACE, csv), join(WORKSPACE, folder, csv));
  try {
    const { grid } = await openOrders(window);
    const field = grid.getByRole("combobox", { name: "File path", exact: true });
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    await field.fill(join(folder, csv));
    await field.press("Enter");
    await expect(grid.getByText("carol", { exact: true })).toBeVisible();
    await field.fill(join(WORKSPACE, orders));
    await field.press("Enter");
    await expect(
      window.getByRole("tab", { name: orders, exact: true, selected: true }),
    ).toBeVisible();

    // The file in the long folder is offered, and the typed name keeps it there.
    await field.click();
    await expect(list).toBeVisible();
    await field.fill(csv);
    const entry = list.getByRole("option", { name: new RegExp(literal(csv)) });
    await expectRecentCutAndHovered(entry, field, csv, segments.at(-1)!);

    // Enter reads the typed path, the file beside the workbook.
    await window.keyboard.press("Enter");
    await expect(window.getByRole("tab", { name: csv, exact: true, selected: true })).toBeVisible();
    await expect(field).toHaveValue(`‎${csv}‎`);
  } finally {
    rmSync(join(WORKSPACE, segments[0]), { recursive: true, force: true });
  }
});

/**
 * A viewer's path field offers the files read before in the workspace, newest
 * first, in a list under it (ADR-0083). Nothing is highlighted until ↓, and
 * Enter reads the highlighted file as a typed path is read. The file on
 * screen is not offered. The first Esc closes the list and keeps the focus.
 */
test("a viewer's path field offers a recent path, picked with the keyboard", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  const orders = basename(ORDERS_XLSX);
  const { grid } = await openOrders(window);
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  const list = grid.getByRole("listbox", { name: /recent paths?$/ });
  await field.fill(csv);
  await field.press("Enter");
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();

  // A click on the field opens the list, the whole path selected, nothing highlighted.
  await field.click();
  await expect(list).toBeVisible();
  await expect(field).toHaveAttribute("aria-expanded", "true");
  const entries = list.getByRole("option");
  await expect(entries.first()).toContainText(orders);
  await expect(list.getByRole("option", { name: new RegExp(literal(csv)) })).toHaveCount(0);
  await expect(list.getByRole("option", { selected: true })).toHaveCount(0);
  expect(
    await field.evaluate((input: HTMLInputElement) => input.selectionEnd! - input.selectionStart!),
  ).toBe((await field.inputValue()).length);

  // The first Esc closes the list only.
  await window.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(field).toBeFocused();
  await field.blur();

  // ↓ highlights the newest; the field's text stays; Enter reads it.
  await field.click();
  await expect(list).toBeVisible();
  const typed = await field.inputValue();
  await window.keyboard.press("ArrowDown");
  await expect(entries.first()).toHaveAttribute("aria-selected", "true");
  await expect(field).toHaveAttribute(
    "aria-activedescendant",
    (await entries.first().getAttribute("id"))!,
  );
  await expect(field).toHaveValue(typed);
  await window.keyboard.press("Enter");
  await expect(
    window.getByRole("tab", { name: orders, exact: true, selected: true }),
  ).toBeVisible();
  await expect(grid.getByText("Köln", { exact: true }).first()).toBeVisible();
  await expect(list).toBeHidden();
});

/**
 * Shift+Delete removes the highlighted recent path from the list and from the
 * workspace's store, so the field does not offer it on the next focus (spec
 * stories 21–23). Delete only edits the field's text. The highlight goes to
 * the next entry.
 */
test("a viewer's recent path is removed with Shift+Delete", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  const parquet = await place(window, FRUIT_PARQUET);
  const orders = basename(ORDERS_XLSX);
  const { grid } = await openOrders(window);
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  const list = grid.getByRole("listbox", { name: /recent paths?$/ });
  const csvEntry = list.getByRole("option", { name: new RegExp(literal(csv)) });
  await field.fill(csv);
  await field.press("Enter");
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await field.fill(parquet);
  await field.press("Enter");
  await expect(
    window.getByRole("tab", { name: parquet, exact: true, selected: true }),
  ).toBeVisible();

  // Delete edits the text only: the entries stay.
  await field.click();
  await expect(list).toBeVisible();
  const entries = list.getByRole("option");
  await expect(entries.nth(0)).toContainText(csv);
  await expect(entries.nth(1)).toContainText(orders);
  await window.keyboard.press("Delete");
  await expect(field).toHaveValue("");
  await expect(csvEntry).toHaveCount(1);

  // Shift+Delete on the highlight removes it; the highlight goes to the next.
  await window.keyboard.press("ArrowDown");
  await expect(entries.first()).toHaveAttribute("aria-selected", "true");
  await window.keyboard.press("Shift+Delete");
  await expect(csvEntry).toHaveCount(0);
  await expect(entries.first()).toContainText(orders);
  await expect(entries.first()).toHaveAttribute("aria-selected", "true");
  await expect(field).toHaveValue("");

  // Gone on the next focus too, since the host forgot it.
  await window.keyboard.press("Escape");
  await window.keyboard.press("Escape");
  await expect(field).not.toBeFocused();
  await field.click();
  await expect(list).toBeVisible();
  await expect(entries.first()).toContainText(orders);
  await expect(csvEntry).toHaveCount(0);
});

/**
 * Typing in a viewer's path field narrows its recent paths to those that hold
 * the text, with no case match, the matched part marked (ADR-0083). With no
 * match the list closes; text that matches again opens it again.
 */
test("typing in a viewer's path field narrows its recent paths", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  const parquet = await place(window, FRUIT_PARQUET);
  const orders = basename(ORDERS_XLSX);
  const { grid } = await openOrders(window);
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  const list = grid.getByRole("listbox", { name: /recent paths?$/ });
  for (const path of [csv, parquet]) {
    await field.fill(path);
    await field.press("Enter");
    await expect(
      window.getByRole("tab", { name: path, exact: true, selected: true }),
    ).toBeVisible();
  }

  await field.click();
  await expect(list.getByRole("option", { name: new RegExp(literal(csv)) })).toHaveCount(1);
  await window.keyboard.type("ORDE");
  await expect(list.getByRole("option", { name: new RegExp(literal(csv)) })).toHaveCount(0);
  const entry = list.getByRole("option", { name: new RegExp(literal(orders)) });
  await expect(entry.locator("mark")).toHaveText("orde");

  // No match closes the list; text that matches again opens it again.
  await window.keyboard.type("zzz");
  await expect(list).toBeHidden();
  await expect(field).toHaveAttribute("aria-expanded", "false");
  for (let at = 0; at < 3; at++) {
    await window.keyboard.press("Backspace");
  }
  await expect(entry).toBeVisible();

  await window.keyboard.press("ArrowDown");
  await expect(list.getByRole("option", { selected: true })).toHaveAccessibleName(
    new RegExp(literal(orders)),
  );
  await window.keyboard.press("Enter");
  await expect(
    window.getByRole("tab", { name: orders, exact: true, selected: true }),
  ).toBeVisible();
  await expect(grid.getByText("Köln", { exact: true }).first()).toBeVisible();
});

/**
 * *Captain Grid: Viewer* from the palette: a tab with no file, its path field
 * empty over an empty grid, and nothing read until a file is chosen in it. A
 * relative path is found from the workspace folder; once read, the tab is a
 * viewer like any other, named after its file.
 */
test("Captain Grid: Viewer from the palette chooses its file in its tab", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  await runCommand(window, "Captain Grid: Viewer");
  await expect(
    window.getByRole("tab", { name: "Viewer", exact: true, selected: true }),
  ).toBeVisible();
  const grid = activeWebview(window);
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("placeholder", "Type a path or browse for a file");
  await expect(grid.getByText("Choose a file to view.", { exact: true })).toBeVisible();
  await expect(grid.getByRole("button", { name: "Browse for a file", exact: true })).toBeVisible();
  // No row-number gutter over an empty grid, as in a new comparison; the
  // gutters have no role or text of their own to be found by.
  await expect(grid.locator(".numbers").filter({ visible: true })).toHaveCount(0);

  // Emptied, it stays empty and reads nothing, once the host has answered.
  await field.fill("");
  await field.press("Enter");
  await expect(field).not.toHaveAttribute("aria-busy", "true");
  await expect(field).toHaveValue("");
  await expect(grid.getByText("Choose a file to view.", { exact: true })).toBeVisible();

  await field.fill(csv);
  await field.press("Enter");
  await expect(window.getByRole("tab", { name: csv, exact: true, selected: true })).toBeVisible();
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toBeVisible();
  await expect(field).toHaveValue(`\u200e${csv}\u200e`);
});

/**
 * The viewer's [[filter bar]] (ADR-0040), over the workbook of three orders
 * whose prices, as `libreoffice/orders.xlsx.json` records them, are 10.25,
 * 1234.5 and -7: `[price] > 3` lets the first two through, so the count reads
 * 2 of the file's 3 rows.
 */
const FILTER = "[price] > 3";
const COUNT = "2 of 3 rows";
/**
 * Each row, by its customer, split by whether the filter lets it through. A
 * price will not do to find a row by: the refund's -7 is its total too.
 */
const LET_THROUGH = ["Zoë" /* 10.25 */, "Renée" /* 1234.5 */];
const HELD_BACK = ["François" /* -7 */];

/** The workbook opened in the viewer, and its filter box. */
async function openOrders(
  window: Page,
): Promise<{ grid: FrameLocator; filterBox: Locator; name: string }> {
  const name = await place(window, ORDERS_XLSX);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
  return { grid, filterBox: grid.getByRole("textbox", { name: "Filter" }), name };
}

/**
 * Type `filter` over whatever the box holds, and run it with Enter. Typed over
 * a selection, as a user does it: a box emptied on the way would show every row
 * again of itself.
 *
 * Selected by the page, not with ⌘A: VS Code takes a webview's ⌘A itself and
 * sends the select-all back to the page, which can land a few milliseconds
 * later, over the first letters already typed.
 */
async function runFilter(filterBox: Locator, filter: string): Promise<void> {
  await filterBox.selectText();
  await filterBox.pressSequentially(filter);
  await filterBox.press("Enter");
}

/** The rows of the customers `drawn` are on screen, and those of the customers `gone` are not. */
async function expectRows(grid: FrameLocator, drawn: string[], gone: string[]): Promise<void> {
  for (const customer of drawn) {
    await expect(grid.getByText(customer, { exact: true })).toBeVisible();
  }
  for (const customer of gone) {
    await expect(grid.getByText(customer, { exact: true })).toHaveCount(0);
  }
}

/** The filter on screen: its count, and only the rows it lets through. */
async function expectFiltered(grid: FrameLocator): Promise<void> {
  await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();
  await expectRows(grid, LET_THROUGH, HELD_BACK);
}

test("the viewer's filter narrows the rows to those it lets through", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);

  await runFilter(filterBox, FILTER);

  await expectFiltered(grid);
});

/**
 * A click on a column's type, or *Show in Columns* in its ⋮, opens the
 * Columns page at that column, with its [[column details]] open, and not at
 * the cursor cell's column (ADR-0109). The Rows page has no stats popover.
 * `comparison.spec.ts` checks each pane of a comparison (parity).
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
 * A column's ⋮ menu says its items in the Title Case of VS Code's own menus,
 * as the grid's context menu does, and so does an item that undoes a pin or a sort.
 */
test("the viewer's column menu says its items in Title Case", async ({ window }) => {
  const { grid } = await openOrders(window);
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
  const items = grid.getByRole("menuitem");

  await customer.getByRole("button", { name: "⋮" }).click();
  await expect(items).toHaveText(["Pin", "Hide", "Sort Ascending", "Sort Descending", "Show in Columns"]);
  await grid.getByRole("menuitem", { name: "Sort Ascending" }).click();
  await customer.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin customer" }).click();
  await customer.getByRole("button", { name: "⋮" }).click();

  await expect(items).toHaveText(["Unpin", "Hide", "Clear Sort", "Sort Descending", "Show in Columns"]);
});

/**
 * Every item of a column's ⋮ menu has a glyph in front of its words, silent to
 * a screen reader. An item that undoes a state draws its action's glyph, and
 * Clear Sort draws the arrow of the sort in force, as the header does.
 */
test("the viewer's column menu draws a glyph before every item", async ({ window }) => {
  const { grid } = await openOrders(window);
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });

  await customer.getByRole("button", { name: "⋮" }).click();
  const before = await columnMenuItems(grid);
  await grid.getByRole("menuitem", { name: "Sort Descending" }).click();
  await customer.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin customer" }).click();
  await customer.getByRole("button", { name: "⋮" }).click();
  const after = await columnMenuItems(grid);

  for (const item of [...before, ...after]) {
    expect(item.glyph, item.text).not.toBe("");
  }
  expect(new Set(before.map((item) => item.glyph)).size).toBe(before.length);
  expect(glyphOf(after, "Unpin")).toBe(glyphOf(before, "Pin"));
  expect(glyphOf(after, "Clear Sort")).toBe(glyphOf(before, "Sort Descending"));
  await expect(grid.getByRole("menuitem", { name: "Unpin customer" })).toHaveText("Unpin");
});

/**
 * The marks of the viewer keep their tooltips and show no help cursor. The
 * *unreadable* mark, which a user cannot press, keeps the normal pointer. The
 * column type word opens the column stats, so it keeps the hand.
 * `comparison.spec.ts` checks the comparison's marks (parity).
 */
test("the viewer's marks keep the normal pointer", async ({ window }) => {
  const name = "marks-unread.parquet";
  copyFileSync(
    join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet"),
    join(WORKSPACE, name),
  );
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const header = (column: string) => grid.getByTestId("column-header").filter({ hasText: column });

  await expectMark("the type word", header("id").locator(".type"), "pointer");
  await expectMark("the unreadable mark", header("blobs").locator(".changemark.unreadable"));
});

/**
 * A ⋮ menu item that can be pressed has no tooltip, as in VS Code's own menus:
 * its words say what it does. One that cannot be pressed keeps a tooltip that
 * says why: a sort on a column the file could not read, or a pin with no room,
 * as in the comparison (parity). Each item keeps its name for a screen reader,
 * and the header's controls at rest keep their tooltips.
 */
test("the viewer's column menu has a tooltip only on an item it refuses", async ({
  app,
  window,
}) => {
  const name = "menu-unread.parquet";
  copyFileSync(
    join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet"),
    join(WORKSPACE, name),
  );
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const blobs = grid.getByTestId("column-header").filter({ hasText: "blobs" });

  await blobs.getByRole("button", { name: "⋮" }).click();
  const drawn = await columnMenuItems(grid);

  expect(drawn.filter((item) => item.disabled).map((item) => item.text)).toEqual([
    "Sort Ascending",
    "Sort Descending",
  ]);
  for (const item of drawn) {
    if (item.disabled) {
      expect(item.tooltip, item.text).toMatch(/^blobs cannot be sorted\. \S/);
    } else {
      expect(item.tooltip, item.text).toBeNull();
    }
  }
  await grid.getByRole("menuitem", { name: "Pin blobs" }).click();
  await expect(blobs.getByRole("button", { name: "Unpin blobs" })).toHaveAttribute(
    "title",
    "Unpin blobs",
  );

  await resize(app, window, PIN_REFUSED_WIDTH);
  // From the keyboard, as in the comparison: so narrow a tab puts id's ⋮ past
  // its edge. Try again until the menu shows: just after the resize, a press
  // can open no menu.
  const id = grid.getByTestId("column-header").filter({ hasText: "id" });
  await expect(async () => {
    await id.getByRole("button", { name: "⋮" }).focus();
    await window.keyboard.press("Enter");
    await expect(grid.getByRole("menuitem", { name: /^Pin / })).toHaveAttribute(
      "title",
      "No room to pin another column: the grid needs one left to scroll.",
      { timeout: 2_000 },
    );
  }).toPass();
});

/**
 * With several columns selected, the ⋮ of one of them has only a group that
 * pins or hides all of them at once; the ⋮ of a column that is not selected
 * has its own items. The comparison does the same (parity).
 */
test("the viewer pins and hides the selected columns from the ⋮ of one of them", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const file = join(WORKSPACE, "selected-columns.csv");
  writeFileSync(file, selectableColumns());
  await openLink(window, "view", { file });
  const grid = activeWebview(window);

  await expectSelectedColumnsGroup(window, grid);
});

/** A pin of the selected columns with no room for all of them pins none, as in the comparison (parity). */
test("the viewer refuses a pin of the selected columns whole", async ({ app, window }) => {
  const file = join(WORKSPACE, "selected-columns-refused.csv");
  writeFileSync(file, selectableColumns());
  await openLink(window, "view", { file });
  const grid = activeWebview(window);

  await expectSelectedColumnsPinRefused(app, window, grid);
});

/**
 * A click on a column's ⋮ opens its menu with no item chosen, so the first
 * Down chooses the first item. Down and Up walk the menu, and wrap at its
 * ends; Enter does what the item says, as a click does.
 */
test("the viewer's column menu takes Down, Up and Enter", async ({ window }) => {
  const { grid } = await openOrders(window);
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
  const focused = grid.locator("[role=menuitem]:focus");

  await customer.getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menu")).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(focused).toHaveText("Pin");
  await expect(focused).toHaveCSS("outline-style", "none");
  await window.keyboard.press("ArrowUp");
  await expect(focused).toHaveText("Show in Columns");
  await window.keyboard.press("ArrowDown");
  await expect(focused).toHaveText("Pin");
  await window.keyboard.press("ArrowDown");
  await window.keyboard.press("ArrowDown");
  await expect(focused).toHaveText("Sort Ascending");
  await window.keyboard.press("Enter");

  await expect(grid.getByRole("menu")).toHaveCount(0);
  await customer.getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menuitem").filter({ hasText: "Clear Sort" })).toBeVisible();
});

/**
 * A selected cell's column shows its ⋮ with no hover, and no other column
 * does (ADR-0009). The ⋮ is a 20x20 target, and it opens the menu.
 */
test("the viewer shows a selected cell's column ⋮ with no hover", async ({ window }) => {
  const { grid } = await openOrders(window);
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
  const price = grid.getByTestId("column-header").filter({ hasText: "price" });
  await expect.poll(async () => (await columnMenuTarget(customer)).shown).toBe(false);

  await grid.getByText("Zoë", { exact: true }).click();

  await expect.poll(async () => (await columnMenuTarget(customer)).shown).toBe(true);
  expect((await columnMenuTarget(price)).shown).toBe(false);
  const target = await columnMenuTarget(customer);
  expect(target.across).toBeGreaterThanOrEqual(20);
  expect(target.down).toBeGreaterThanOrEqual(20);
  await customer.getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menuitem").first()).toHaveText("Pin");
});

/**
 * A type word has no underline at rest, and its ⋮ is in its ink, so the row
 * under the names is quiet. Its column's ⋮ and its underline show together, on
 * the selected cell's column; its tooltip is there at all times
 * (impeccable-review ticket 22).
 */
test("the viewer's type words have no underline until their column shows its ⋮", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
  const price = grid.getByTestId("column-header").filter({ hasText: "price" });
  const atRest = await typeWordLook(customer);
  expect(atRest.underline).toBe("none");
  expect(atRest.title).toBe("text column · click to show in Columns");
  expect(atRest.moreInk).toBe(atRest.ink);

  await grid.getByText("Zoë", { exact: true }).click();

  await expect.poll(async () => (await typeWordLook(customer)).underline).toBe("underline");
  expect((await typeWordLook(price)).underline).toBe("none");
});

/**
 * A viewer has no quiet columns, so the one rule of ADR-0062 it holds is that a
 * column the user hid by hand stays hidden, though the filter matched in it.
 */
test("the viewer's filter leaves a column hidden by hand hidden, though it matched there", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
  await customer.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await expect(customer).toHaveCount(0);

  await runFilter(filterBox, "zoë");

  await expect(grid.getByText("1 of 3 rows", { exact: true })).toBeVisible();
  await expect(customer).toHaveCount(0);
  // It is in the bar's tools.
  const columns = grid.getByRole("group", { name: "Tools" });
  await expect(columns.getByRole("button", { name: "Show 1 hidden column" })).toBeVisible();
});

test("emptying the viewer's filter shows every row again", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);

  // Emptied, with no Enter: an empty bar can only mean every row.
  await filterBox.selectText();
  await filterBox.press("Backspace");

  // All 3 rows, and no count: with no filter, there is nothing to count against.
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
  await expect(grid.getByText(COUNT, { exact: true })).toHaveCount(0);
});

/** The filter box's width on screen, in pixels. */
async function widthOf(box: Locator): Promise<number> {
  return (await box.boundingBox())!.width;
}

/**
 * A file with no number column says Filter rows alone in its filter box, at
 * rest and with the focus (spec *the placeholder*). `comparison.spec.ts` checks
 * the example in a comparison (parity).
 */
test("the viewer's filter box of a file with no number column gives no example", async ({
  window,
}) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
  await filterBox.click();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
});

/**
 * The filter box is in the bar, after the page switch, with the count after
 * it, and no filter row is under the bar (ADR-0092). The count says nothing
 * while no filter is on. The copy icon is inside the box by the `?`, and both
 * show only with the focus. The `[` list opens under the box, over the rows.
 * `comparison.spec.ts` checks the comparison's box (parity).
 */
test("the viewer's filter box is in the bar, with no filter row, the copy icon in it and the count after it", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await expect(grid.locator(".filterline")).toHaveCount(0);
  const count = grid.locator(".filterbar").getByRole("status");
  await expect(count).toHaveText("");

  // The `[` list under the box, over the rows and not over the bar.
  await filterBox.click();
  await filterBox.pressSequentially("[cu");
  await expectListUnderBox(grid, filterBox);
  await filterBox.press("Escape");
  await filterBox.fill("");
  await filterBox.blur();

  await expectBoxInTheBar(
    grid,
    filterBox,
    "Filter rows, as [id] > 10",
    FILTER,
    true,
  );
  await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();
  await expectInTheBar(grid, 280);
});

/**
 * The path row is 24 px high, with 12 px text, and all of its parts fit in it
 * (spec *summary page*, user story 25). `comparison.spec.ts` checks the
 * comparison's path row (parity).
 */
test("the viewer's path row is 24 px high, with 12 px text", async ({ window }) => {
  const { grid } = await openOrders(window);
  await expectPathRow(grid);
});

/**
 * Every label in the bar is 13px, the filter count with them (ADR-0094).
 * `comparison.spec.ts` checks the comparison's bar (parity).
 */
test("every label in the viewer's bar is 13px", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();
  await expectBarLabels(grid);
});

/**
 * The Save as icon is drawn at the bar's right end, with its card, and opens
 * its panel under it (spec *save as*, user stories 1–7).
 * `comparison.spec.ts` checks the comparison's (parity).
 */
test("the viewer's Save as icon has its card and opens its panel under it", async ({ window }) => {
  const { grid } = await openOrders(window);
  await expectSaveAsIcon(grid);
});

/**
 * The viewer's Save as card counts the rows and the columns the grid shows, and
 * the counts follow the filter and a column hidden by hand (spec *one bar*,
 * story 43). `comparison.spec.ts` checks that a comparison's gives no count
 * (parity).
 */
test("the viewer's Save as card counts the rows and columns the grid shows", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  const headers = grid.getByTestId("column-header");
  const all = await headers.count();
  await expectSaveAsHolds(grid, `3 rows × ${all} columns, as the grid shows them.`);

  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);
  await expectSaveAsHolds(grid, `2 rows × ${all} columns, as the grid shows them.`);

  const customer = headers.filter({ hasText: "customer" });
  await customer.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await expect(customer).toHaveCount(0);
  await expectSaveAsHolds(grid, `2 rows × ${all - 1} columns, as the grid shows them.`);

  await filterBox.selectText();
  await filterBox.press("Backspace");
  await filterBox.press("Enter");
  // The customer column is hidden, so the count going away says the rows are back.
  await expect(grid.getByText(COUNT, { exact: true })).toHaveCount(0);
  await expectSaveAsHolds(grid, `3 rows × ${all - 1} columns, as the grid shows them.`);

  await grid.getByRole("button", { name: "Show 1 hidden column" }).click();
  await expect(customer).toHaveCount(1);
  await expectSaveAsHolds(grid, `3 rows × ${all} columns, as the grid shows them.`);
});

/**
 * The viewer's bar glyphs each mean one thing, and a glyph-only control's card
 * is a heading and one sentence (spec *one bar*, stories 33 to 38). A viewer
 * stages nothing, so its *Read as* has no dot. `comparison.spec.ts` checks the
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

/** The viewer's Save as panel works by keys, and closes as a popover does (parity). */
test("the viewer's Save as panel works by keys, and Escape or a click outside closes it", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await expectSaveAsKeys(window, grid);
});

/**
 * The palette's *Save shown rows as…* and Ctrl+S (ADR-0093) open the viewer's
 * panel, Ctrl+S writes nothing of itself, and a second viewer's panel opens on the last format (spec *save
 * as*, user stories 8, 9, 13). `comparison.spec.ts` checks the comparison's (parity).
 */
test("the palette and Ctrl+S open the viewer's Save as panel, Ctrl+S writes nothing, and the last format is remembered", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await expectSaveAsCommand(window, grid, join(WORKSPACE, "orders-kept.parquet"), async () => {
    await runCommand(window, "View: Close Editor");
    return (await openOrders(window)).grid;
  });
});

/**
 * Save as writes the rows the filter lets through, in the order on screen, as
 * data: a comma, a header, ISO dates, no thousands separator (spec *save as*,
 * user stories 14–25, 43, 45, 52, 53). The panel says what goes in first, and
 * *Open* opens the file in a viewer. `comparison.spec.ts` saves one file of a
 * comparison (parity).
 */
test("Save as in a viewer writes the rows the filter lets through as CSV, and opens it", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText(`2 of 3 rows · the filter ${FILTER}`);
  await expect(panel).toContainText("All 8 columns, in the order on screen");
  await expect(panel).toContainText("In the file's own order");
  await expect(panel).toContainText(`orders.shown.csv · in ${WORKSPACE}`);
  const path = join(WORKSPACE, "orders-saved.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to orders-saved.csv.");
    expect(readFileSync(path, "utf8")).toBe(
      [
        "id,customer,city,price,quantity,total,ordered,note",
        "1,Zoë,Köln,10.25,3,30.75,2024-01-15,first order",
        '2,Renée,São Paulo,1234.5,2,2469.0,2024-02-29,"boxed, taped; ""fragile"""',
        "",
      ].join("\n"),
    );
    await savedNotice(window, "Saved 2 rows")
      .getByRole("button", { name: "Open", exact: true })
      .click();
    await expect(window.getByRole("tab", { name: "orders-saved.csv" })).toBeVisible();
    await expectRows(activeWebview(window), LET_THROUGH, HELD_BACK);
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * Save as writes Excel through polars: the sheet is named after the source
 * sheet, the first row is frozen, the column filters are on, and a number and
 * a date stay a number and a date (spec *save as*, user stories 11–12, 38–39,
 * 42). `comparison.spec.ts` saves one file of a comparison (parity).
 */
test("Save as in a viewer writes Excel, with the source sheet's name, a frozen first row, filters and typed values", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "Excel" }).check();
  await expect(panel).toContainText(`orders.shown.xlsx · in ${WORKSPACE}`);
  const path = join(WORKSPACE, "orders-saved.xlsx");
  rmSync(path, { force: true });
  try {
    const said = "Saved 2 rows to orders-saved.xlsx.";
    await saveTo(window, grid, path, said);
    await expectSavedNoticeGoes(window, said);
    const book = readWorkbook(path);
    expect(book.sheets).toEqual(["Orders"]);
    expect(book.frozen).toBe("A2");
    expect(book.filters).toBe(true);
    expect(book.rows).toHaveLength(3);
    expect(book.rows[1].slice(0, 4)).toEqual([1, "Zoë", "Köln", 10.25]);
    expect(book.rows[1][6]).toBe("2024-01-15 00:00:00");
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * Above 1,048,575 rows Excel is struck through, a note says why and what to do,
 * and the choice falls to Parquet (spec *save as*, user stories 11–12).
 * `comparison.spec.ts` checks the comparison's (parity).
 */
test("the viewer's Save as panel strikes Excel through for more rows than a sheet holds, and falls to Parquet", async ({
  window,
}) => {
  const name = await placeTyped(window, "big.parquet", "{'id': range(1048576)}");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  // Excel is chosen for a few rows, and the tab remembers the choice.
  await runFilter(filterBox, "[id] < 5");
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "Excel" }).check();
  await panel.press("Escape");
  await expect(panel).toBeHidden();
  await filterBox.selectText();
  await filterBox.press("Backspace");
  await filterBox.press("Enter");
  await saveAsIcon(grid).click();
  await expect(panel.getByRole("radio", { name: "Excel" })).toBeDisabled();
  await expect(panel.getByRole("radio", { name: "Parquet", exact: true })).toBeChecked();
  await expect(panel).toContainText(
    "Excel holds 1,048,575 rows on a sheet; this is 1,048,576. Narrow the rows with a filter, or save as CSV or Parquet.",
  );
  await expect(panel).toContainText(`big.shown.parquet · in ${WORKSPACE}`);
});

/**
 * Save as never writes over the file the tab shows, and says why (spec *save
 * as*, user story 46). `comparison.spec.ts` checks the comparison's (parity).
 */
test("the viewer's Save as refuses to write over the viewer's own file, and says why", async ({
  window,
}) => {
  const { grid, name } = await openOrders(window);
  await expectOwnFileRefused(window, grid, join(WORKSPACE, name), "Excel");
});

/**
 * A long save shows the rows written in its progress notice, a second save is
 * refused while it runs and the panel says why, and Cancel in the notice
 * leaves no file (spec *save as*, user stories 47–50). `comparison.spec.ts`
 * checks the comparison's (parity).
 */
test("a long save in a viewer shows its rows written, refuses a second save, and Cancel leaves no file", async ({
  window,
}) => {
  const rows = 1_000_000;
  const name = await placeTyped(
    window,
    "long.parquet",
    `{'id': range(${rows}), 'name': ['row'] * ${rows}, 'price': [1.5] * ${rows}}`,
  );
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "row", exact: true }).first()).toBeVisible();
  await expectLongSaveCancelled(window, grid, join(WORKSPACE, "long-saved.xlsx"));
});

/**
 * Two columns of one name are written `id` and `id#2`, and the panel says so;
 * the Saved notice offers *Reveal* by the system's name for it (spec *save
 * as*, user stories 36, 52). `comparison.spec.ts` checks the comparison's (parity).
 */
test("the viewer's Save as writes a second id as id#2, says so, and the Saved notice reveals the file", async ({
  window,
}) => {
  writeFileSync(join(WORKSPACE, "twice.csv"), "id,id\n1,2\n3,4\n");
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "twice.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "3", exact: true }).first()).toBeVisible();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText("A second id is written as id#2");
  const path = join(WORKSPACE, "twice-saved.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to twice-saved.csv.");
    expect(readFileSync(path, "utf8")).toBe("id,id#2\n1,2\n3,4\n");
    await expectRevealed(window, "Saved 2 rows to twice-saved.csv.");
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * More than three columns that repeat an earlier name get one line, with the
 * count and each name one time, so that the panel stays short (spec *the Save
 * as panel stays short*, user stories 2, 3). `comparison.spec.ts` checks the
 * comparison's (parity).
 */
test("the viewer's Save as gives one line for many repeated names, each name one time", async ({
  window,
}) => {
  writeFileSync(
    join(WORKSPACE, "repeats.csv"),
    "greg,greg,greg,greg2,greg2,greg3,greg3\n1,2,3,4,5,6,7\n",
  );
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "repeats.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "7", exact: true }).first()).toBeVisible();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText(
    "4 columns repeat an earlier name and get #2, #3…: greg, greg2, greg3",
  );
  await expect(panel).not.toContainText("A second greg");
  await expectSaveListFits(window, grid);
});

/**
 * A *What goes in* list longer than about six lines scrolls inside the panel,
 * with a fade while more is below, and is a Tab stop; in a tab shorter than
 * the panel, the panel stops at the tab's bottom, and Save stays in view
 * (spec *the Save as panel stays short*, user stories 9–19). Three long
 * repeated names give three lines that wrap. `comparison.spec.ts` checks the
 * comparison's (parity).
 */
test("the viewer's Save as list stops at about six lines and scrolls, and Save stays in view", async ({
  app,
  window,
}) => {
  const names = ["one", "two", "three"].map((each) => `a_column_name_long_enough_to_wrap_${each}`);
  const header = names.flatMap((name) => [name, name]).join(",");
  writeFileSync(join(WORKSPACE, "long-repeats.csv"), `${header}\n1,2,3,4,5,6\n`);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "long-repeats.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "6", exact: true }).first()).toBeVisible();
  await saveAsIcon(grid).click();
  await expectSaveListCut(app, window, grid);
});

/**
 * A second viewer opens on the last choice the workspace kept, Excel, unless
 * Excel cannot hold its rows: then Excel is struck through, and the choice
 * falls to Parquet (spec *save as*, user stories 12, 13). `comparison.spec.ts`
 * checks the comparison's (parity).
 */
test("a viewer whose rows Excel cannot hold opens its panel on Parquet, where Excel was the last choice kept", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await saveAsIcon(grid).click();
  await savePanel(grid).getByRole("radio", { name: "Excel" }).check();
  const path = join(WORKSPACE, "orders-kept.xlsx");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 3 rows to orders-kept.xlsx.");
  } finally {
    rmSync(path, { force: true });
  }
  await runCommand(window, "View: Close Editor");
  const name = await placeTyped(window, "big.parquet", "{'id': range(1048576)}");
  await explorerMenu(window, name, "Open with Captain Grid");
  const big = activeWebview(window);
  await expect(big.getByRole("gridcell", { name: "0", exact: true }).first()).toBeVisible();
  await expectRememberedExcelFalls(big);
});

/**
 * On the Columns page, the panel says Save as saves the Rows page's rows, not
 * the stats (spec *save as*, user story 24). A hidden column stays out, and
 * the panel names it.
 */
test("the viewer's Save as panel names a hidden column, and on the Columns page says it saves rows", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText("note", { exact: true }) })
    .first()
    .getByRole("button", { name: "⋮" })
    .click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await pageTab(grid, "Columns").click();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText("The rows on the Rows page, not the Columns page's stats");
  await expect(panel).toContainText("7 of 8 columns, in the order on screen");
  await expect(panel).toContainText("note is hidden, so it stays out");
});

/**
 * In a narrow tab, the page switch drops its words and keeps its icons before
 * the tools drop theirs, so it never pushes the tools off the bar (spec
 * *summary page*, user story 10). `comparison.spec.ts` checks the comparison's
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
 * Enter or Space move between the pages. `comparison.spec.ts` checks the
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
 * under the pointer (ADR-0097). `comparison.spec.ts` checks the comparison's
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
 * Ctrl+Alt+P (⌥⌘P on a Mac) shows the viewer's other page, and each page's tab
 * has a hover card that names its key (ADR-0093). `comparison.spec.ts` checks
 * the comparison's (parity).
 */
test("Ctrl+Alt+P switches the viewer's page, Ctrl+1 does not, and each page's card names the key", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await expectPageKeys(
    window,
    grid,
    grid.getByTestId("grid-scroll").getByText("Zoë", { exact: true }),
  );
});

/**
 * Ctrl+G (⌘G) opens the viewer's Go to column with the cursor in its search,
 * and its card names the key; on the Columns page the key does nothing
 * (ADR-0093). `comparison.spec.ts` checks the comparison's (parity).
 */
test("Ctrl+G opens the viewer's Go to column, and its card names the key", async ({ window }) => {
  const { grid } = await openOrders(window);
  await expectGoToKey(
    window,
    grid,
    grid.getByTestId("grid-scroll").getByText("Zoë", { exact: true }),
  );
});

/**
 * Ctrl+E (⌘E) opens the viewer's *Read as*, Ctrl+R (⌘R) reads the changed file
 * again, and Ctrl+S (⌘S) opens Save as; each card names its key (ADR-0093).
 * `comparison.spec.ts` checks the comparison's (parity).
 */
test("Ctrl+E, Ctrl+R and Ctrl+S work the viewer's Read as, Refresh and Save as, and their cards name the keys", async ({
  window,
}) => {
  const name = "read-keys.csv";
  writeFileSync(join(WORKSPACE, name), "id,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    const rows = grid.getByText("ann", { exact: true });
    await expect(rows).toBeVisible();
    await expectReadKeys(
      window,
      grid,
      rows,
      () => writeFileSync(join(WORKSPACE, name), "id,name\n1,ann\n2,bob\n3,cy\n"),
      "Changed",
    );
    await expect(grid.getByText("cy", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * Nothing in the viewer's bar moves when the page changes. Go to column stays
 * dim in its place on the Columns page, with the hover card *On the Rows page*,
 * and the other controls work on both pages. `comparison.spec.ts` checks the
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
 * apply is `–`. `comparison.spec.ts` reads the same on each side (parity).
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
 * sideways inside its own part. `comparison.spec.ts` checks the comparison's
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
 * `comparison.spec.ts` checks the comparison's two tables (parity).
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
 * and their shares end at one x. `comparison.spec.ts` checks each table of a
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
 * number's heading is. `comparison.spec.ts` checks both tables of a comparison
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
 * light one. `comparison.spec.ts` checks each side of a comparison (parity).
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
 * grid's header is. `comparison.spec.ts` checks both sides (parity).
 */
test("a viewer's stats table header is on the Rows grid's frame fill", async ({ window }) => {
  const { grid } = await openOrders(window);
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, 8);
  await expectStatsHeadOnFrame(grid, statsTable(grid));
});

/**
 * A column name longer than 240px is cut with `…` on the Columns page, and its
 * hover card says it in full. `comparison.spec.ts` checks the comparison (parity).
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
 * there. `comparison.spec.ts` checks the comparison (parity).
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
 * spread, and its values with their shares of all rows. `comparison.spec.ts`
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
 * Rows page, their condition added to the filter in force with `and`. `comparison.spec.ts`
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
 * the Rows page with the rows they count (ADR-0111). `comparison.spec.ts`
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
 * `comparison.spec.ts` checks the comparison (parity).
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
 * copy give all of it. `comparison.spec.ts` checks the comparison (parity).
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
 * `comparison.spec.ts` checks the comparison (parity).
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
 * and the head says what a text column reads as. `comparison.spec.ts` checks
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
 * (`expectStatsKeys`). `comparison.spec.ts` checks the comparison (parity).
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
 * `comparison.spec.ts` checks the comparison (parity).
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
 * `comparison.spec.ts` checks the comparison (parity).
 */
test("a click on Rows gives a viewer's grid with no active cell its first cell seen", async ({
  window,
}) => {
  const grid = await openTallStats(window);
  await clearOpenSelection(window, grid);
  await expectRowsClickStartsFresh(window, grid);
});

/**
 * A block of two or more cells shows its [[selection figures]] in the foot,
 * directly to the left of the shape: Count, Sum and Average, written as the
 * column stats write a sum and a mean (ADR-0107). The shape keeps the right
 * end. Escape takes them away. `comparison.spec.ts` checks the comparison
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
 * not move on a selection"). `comparison.spec.ts` checks the comparison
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
 * (`stripRoom`, `footFit`). `comparison.spec.ts` checks the comparison (parity).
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
 * one cell. `comparison.spec.ts` checks the comparison (parity).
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
 * `comparison.spec.ts` checks the comparison (parity).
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
 * `comparison.spec.ts` checks the comparison (parity).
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
 * its rows out. `comparison.spec.ts` checks the comparison (parity).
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
 * `comparison.spec.ts` checks the comparison (parity).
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
 * click copies it. `comparison.spec.ts` checks the comparison (parity).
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
 * Cmd+C (Ctrl+C off a Mac) on the Columns page puts the active cell's value
 * on the clipboard as Excel and LibreOffice paste it, as the table writes it,
 * with no heading; a stat with no value is an empty cell (ADR-0114).
 * `comparison.spec.ts` checks the comparison (parity).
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
 * `comparison.spec.ts` checks the comparison (parity).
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
 * `comparison.spec.ts` checks the comparison (parity).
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

/**
 * With the focus, the viewer's filter box grows, the tools drop their words to
 * give it the room, and the count stays (ADR-0092). Esc and Tab give the words
 * back, a click on Go to column lands there, and text not run keeps the box
 * wide. `comparison.spec.ts` checks the same (parity).
 */
test("the viewer's filter box grows with the focus, the tools drop their words, and the count stays", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  const count = grid.getByText(COUNT, { exact: true });
  await expect(count).toBeVisible();
  await filterBox.blur();

  await expectBoxGrowsWithFocus(app, window, grid, filterBox, count, FILTER);
  await expect(count).toBeVisible();
});

/**
 * A focus that leaves the viewer's tab, to VS Code's tab strip or to the
 * Explorer, changes nothing in the filter bar; a click on a cell back in the
 * tab gives the room back, and the `[` picklist closes as the focus leaves.
 * The filter is `FILTER` eight times, so that it wraps in the focused box.
 * `comparison.spec.ts` checks the same (parity).
 */
test("the viewer's filter bar holds when the focus leaves the tab", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  await filterBox.fill(Array(8).fill(FILTER).join(" or "));
  await filterBox.press("Enter");
  await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();

  await expectBarHoldsWhenFocusLeaves(
    window,
    grid,
    grid.getByRole("gridcell", { name: LET_THROUGH[0], exact: true }),
  );
});

/**
 * Out of room steps with the focus in the viewer's filter box, the groups
 * leave the bar one at a time, the tools first, and come back when the box
 * loses the focus. The count stays (ADR-0092). `comparison.spec.ts` checks the
 * same, and Alt+F5 there (parity): a viewer's groups have no keys.
 */
test("out of room, the viewer's bar lets its groups go for the focused filter box, and the count stays", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  const count = grid.getByText(COUNT, { exact: true });
  await expect(count).toBeVisible();
  await filterBox.blur();

  await expectGroupsLeaveForBox(app, window, grid, filterBox, count);
  await expect(count).toBeVisible();
});

/**
 * The `?` is inside the filter box at its right edge, and the × comes in to its
 * left. The copy icon is inside the box too, by the `?` (ADR-0092). The count is
 * about the result, not the text, and stays after the box. `comparison.spec.ts`
 * checks the `?` and × there (parity).
 */
test("the viewer's ? stays at the filter box's right edge while you type, and the × comes in to its left", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectHelpStaysAsClearComes(grid, filterBox, FILTER);

  await filterBox.press("Enter");
  await expectFiltered(grid);
  const field = (await drawnBox(filterBox).boundingBox())!;
  const copy = (await grid.getByRole("button", { name: /as Python$/ }).boundingBox())!;
  const mark = (await grid.getByRole("button", { name: "Filter syntax" }).boundingBox())!;
  const count = (await grid.getByText(COUNT, { exact: true }).boundingBox())!;
  expect(copy.x).toBeGreaterThan(field.x);
  expect(copy.x + copy.width).toBeLessThanOrEqual(mark.x);
  expect(count.x).toBeGreaterThanOrEqual(field.x + field.width);

  // The help card opens from the ? in the box, held by a click, and Esc closes
  // it and gives the focus back to the ?.
  const help = grid.getByRole("button", { name: "Filter syntax" });
  await help.click();
  await expect(grid.locator("#filterhelp")).toBeVisible();
  await expect(help).toHaveAttribute("aria-expanded", "true");
  await window.keyboard.press("Escape");
  await expect(grid.locator("#filterhelp")).toBeHidden();
  await expect(help).toBeFocused();
});

/**
 * A pasted line break is a space, and Enter runs the filter and adds no line:
 * the box's lines come only from wrapping. `comparison.spec.ts` checks the same
 * (parity).
 */
test("a line break pasted into the viewer's filter box is a space, and Enter adds no line", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectPastedBreaksAreSpaces(filterBox, "[price]\r\n>\n\n3", FILTER);

  await expectFiltered(grid);
});

/**
 * Tab into the viewer's filter box puts the caret at the end of a long filter,
 * which the box cuts while it does not have the focus, and Ctrl+F selects all
 * of it. `comparison.spec.ts` checks the same (parity).
 */
test("Tab into the viewer's filter box puts the caret at the end, and Ctrl+F selects all", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectTabToTheEnd(
    grid,
    filterBox,
    "zoë or renée or françois or [price] > 3 or [customer] contains acme or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains metals or [price] > 40 or [price] < 7 or [customer] contains tools or zelda",
    grid.getByText("Zoë", { exact: true }),
  );
});

/**
 * Without the focus, a filter that the viewer's filter box cuts with `…` shows
 * whole in a hover card; a filter the box shows whole has none, and nor does
 * the box with the focus. `comparison.spec.ts` checks the same (parity).
 */
test("a hover card shows a filter that the viewer's filter box cuts, and only then", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectCutFilterCard(
    grid,
    filterBox,
    "zoë",
    "zoë or renée or françois or [price] > 3 or [customer] contains acme or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains metals or [price] > 40 or [price] < 7 or [customer] contains tools or zelda",
    grid.getByText("Zoë", { exact: true }),
  );
});

/**
 * While the viewer's filter box has the focus, all of its text is in view: it
 * wraps over the grid, up to six lines. Left, it is
 * one line again. `comparison.spec.ts` checks the same (parity).
 */
test("the viewer's filter box shows all of its text while it has the focus", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await openOrders(window);

  await expectBoxShowsAllText(
    grid,
    filterBox,
    Array.from({ length: 160 }, (_, n) => `word${n}`).join(" "),
    grid.getByText("Zoë", { exact: true }),
  );
});

/**
 * A click after the text of a filter the viewer's box was left with puts the
 * caret at its end, and a recalled filter shows whole, the caret at its end.
 * `comparison.spec.ts` checks the same (parity).
 */
test("a click after the viewer's filter puts the caret at the end, and a recalled filter shows whole", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectClickAfterTextToTheEnd(
    filterBox,
    "zoë or [price] > 3",
    grid.getByText("Zoë", { exact: true }),
  );
  await expectRecalledWhole(
    filterBox,
    Array.from({ length: 12 }, (_, n) => `w${n}`).join(" or "),
    FILTER,
  );
});

/**
 * In a wrapped filter, ↑ and ↓ move the caret between its lines, and step to
 * an older or a newer filter only on the first or the last line. A one-line
 * filter steps as before, and the `[` list keeps its own ↑ and ↓.
 * `comparison.spec.ts` checks the same (parity).
 */
test("↑ and ↓ move between the lines of the viewer's filter box, and recall on its first and last line", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectArrowsMoveBetweenLines(
    grid,
    filterBox,
    "zoë",
    Array.from({ length: 100 }, (_, n) => `w${n}`).join(" or "),
    FILTER,
  );
});

/**
 * The `[` list, the `?` card and the error note open under the bottom of the
 * viewer's grown filter box: the box never covers them. `comparison.spec.ts`
 * checks the same (parity).
 */
test("the [ list, the ? card and the error note stay under the viewer's grown filter box", async ({
  front,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectUnderGrownBox(
    grid,
    filterBox,
    Array.from({ length: 6 }, (_, n) => `word${n}`).join(" or "),
  );
});

/**
 * *Refresh* is a glyph at every step, its word kept as its name and card,
 * as in a comparison (parity, `comparison.spec.ts`). A file that moved still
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

test("the viewer's count is shown whole beside a filter that ran", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);

  await runFilter(filterBox, FILTER);
  await grid.getByText("Zoë", { exact: true }).click();

  const count = grid.getByText(COUNT, { exact: true });
  await expect(count).toBeVisible();
  const [drawn, needed] = await count.evaluate((said) => [said.clientWidth, said.scrollWidth]);
  expect(drawn).toBeGreaterThanOrEqual(needed);
  // Beside the box, on its line.
  const box = (await filterBox.boundingBox())!;
  const at = (await count.boundingBox())!;
  expect(at.x).toBeGreaterThanOrEqual(box.x + box.width);
  expect(Math.abs(at.y + at.height / 2 - (box.y + box.height / 2))).toBeLessThan(4);
});

/** *Clear Filter* from the key: the × without the mouse (`comparison.spec.ts` checks it there, parity). */
test("Clear Filter in the viewer empties the box from the grid, the box and a bar control, and its cards say the key", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectClearFilterKey(window, grid, {
    filterBox,
    cell: grid.getByText("Zoë", { exact: true }),
    filter: FILTER,
    filtered: () => expectFiltered(grid),
    all: () => expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []),
  });
});

test("the viewer's filter box's clear button empties it and shows every row again", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const clear = grid.getByRole("button", { name: "Clear filter" });
  // Nothing to clear in an empty box, so no ×.
  await expect(clear).toBeHidden();
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);

  await clear.click();

  await expect(filterBox).toHaveValue("");
  // The caret stays in the box, to type the next filter.
  await expect(filterBox).toBeFocused();
  await expect(clear).toBeHidden();
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
  await expect(grid.getByText(COUNT, { exact: true })).toHaveCount(0);
});

test("the copy icon puts the file, and the filter on screen, on the clipboard as Python", async ({
  clipboard,
  front,
  app,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const copy = grid.getByRole("button", { name: /as Python$/ });
  await app.evaluate(({ clipboard }) => clipboard.clear());

  // It shows only while the box has the focus (ADR-0092).
  await expect(copy).toBeHidden();
  await filterBox.focus();
  // With no filter, it is named for the file, and its card says so, since the button is only an icon.
  await expect(copy).toHaveAccessibleName("Copy file as Python");
  await copy.hover();
  await expect(grid.getByRole("tooltip")).toContainText("Copy file as Python");

  // A press copies the scan of the file alone.
  await copy.click();
  await expect.poll(clipboard).toContain("pl.scan_parquet(");
  expect(await clipboard()).toContain("# orders.xlsx, as Captain Grid read it into its cache");
  expect(await clipboard()).not.toContain(".filter(");

  // With a filter, it is named for the filter, and copies the rows it lets through.
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);
  await expect(copy).toHaveAccessibleName("Copy filter as Python");
  // The icon does not move when the count shows, so the pointer leaves it and comes back.
  await filterBox.hover();
  await copy.hover();
  await expect(grid.getByRole("tooltip")).toContainText("Copy filter as Python");
  await copy.click();
  await expect.poll(clipboard).toContain(".filter(");
  expect(await clipboard()).toContain('"price"');
});

/**
 * The filter bar's [[hover card]]s, and the quiet button's, open after a short
 * wait on hover, and at once on the focus. The `?` has its card only, and no
 * browser tooltip.
 * `comparison.spec.ts` checks that the `?` card waits there too (parity).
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

test("a filter that does not parse is refused, the grid keeps its rows, and its bar does not move", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);

  await expectRefusedInPlace(grid, filterBox, "[price] >", "Nothing comes after “>”.");
  await expectFiltered(grid);
});

/**
 * A viewer put behind another tab and brought back is the viewer it was: its
 * filter still typed and in force, and its cell still selected — not a grid
 * read afresh, as a webview VS Code tears down while hidden would be.
 */
test("a viewer behind another tab keeps its filter and its selection", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);
  const zoe = grid.getByRole("gridcell", { name: "Zoë", exact: true });
  const rest = await marks(zoe);
  await zoe.click();
  // Off the cell, so what it wears is the selection and not the pointer's shade.
  await window.mouse.move(0, 0);
  await expect.poll(() => marks(zoe)).not.toBe(rest);
  const selected = await marks(zoe);

  await runCommand(window, "File: New Untitled Text File");
  await window.getByRole("tab", { name: /^orders\.xlsx/ }).click();

  const back = activeWebview(window);
  await expect(back.getByRole("textbox", { name: "Filter" })).toHaveValue(FILTER);
  await expectFiltered(back);
  await window.mouse.move(0, 0);
  await expect
    .poll(() => marks(back.getByRole("gridcell", { name: "Zoë", exact: true })))
    .toBe(selected);
});

/**
 * More sheets than a narrowed window's foot has room for, each named as the
 * sheet it says it is, the names of different lengths so the end of the last
 * whole tab moves as the strip scrolls.
 */
const SHEETS = [
  "north region",
  "south region",
  "east region",
  "west",
  "the middle of the region",
  "up",
  "the lower part of the region",
  "inner region",
  "outer region",
  "far region",
];

/**
 * A workbook's sheets as tabs in the viewer's foot: a press reads that sheet at
 * once. Each sheet keeps its own arrangement (ADR-0032, amendment of
 * 2026-11-11): nothing set on one is carried to another, though the columns of
 * each have the same names and places. A sheet that comes back has its pin,
 * hide, sort, filter and column widths as the user left them.
 */
test("a workbook's sheet tab reads its sheet, afresh the first time, and as it was left on return", async ({
  window,
}) => {
  const name = await placeSheets(window, "kept-sheets.xlsx", [
    "north=id,name,city",
    "south=id,name,city",
  ]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const tabs = grid.getByRole("tablist", { name: "Sheets" });
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  // The stylesheet's unseen bold copy of the name is not read out with it.
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAccessibleName("north");
  // The bar offers no sheet.
  await expect(grid.getByRole("button", { name: /^Sheet/ })).toHaveCount(0);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const column = (named: string): Locator =>
    grid.getByTestId("column-header").filter({ hasText: named });

  await column("id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await column("name").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Sort Descending" }).click();
  await column("city").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await runFilter(filterBox, "name 2");
  // Make the name column wider by 120 pixels at its grip.
  const width = async (): Promise<number> => (await column("name").boundingBox())!.width;
  const narrow = await width();
  const grip = (await column("name").locator(".grip").boundingBox())!;
  await window.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await window.mouse.down();
  await window.mouse.move(grip.x + grip.width / 2 + 120, grip.y + grip.height / 2, { steps: 8 });
  await window.mouse.up();
  await expect.poll(width).toBeGreaterThan(narrow + 100);
  const wide = await width();
  await expect(column("id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(column("name").getByRole("button", { name: /is sorted descending/ })).toBeVisible();
  await expect(column("city")).toHaveCount(0);
  await expect(grid.getByText("1 of 2 rows", { exact: true })).toBeVisible();

  await tabs.getByRole("tab", { name: "south" }).click();

  await expect(tabs.getByRole("tab", { name: "south" })).toHaveAttribute("aria-selected", "true");
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "false");
  await expect(column("city")).toHaveCount(1);
  await expect(column("id").getByRole("button", { name: "Unpin id" })).toHaveCount(0);
  await expect(column("name").getByRole("button", { name: /is sorted/ })).toHaveCount(0);
  await expect(filterBox).toHaveValue("");
  expect(await width()).toBeLessThan(wide - 100);

  await tabs.getByRole("tab", { name: "north" }).click();

  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await expect(column("id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(column("name").getByRole("button", { name: /is sorted descending/ })).toBeVisible();
  await expect(column("city")).toHaveCount(0);
  await expect(filterBox).toHaveValue("name 2");
  await expect(grid.getByText("1 of 2 rows", { exact: true })).toBeVisible();
  expect(await width()).toBe(wide);
});

/**
 * A viewer pointed at another file is another workbook: the arrangement kept
 * for a sheet of the old file does not come back on the new file's sheet of
 * the same name (ADR-0032, amendment of 2026-11-11).
 */
test("a viewer pointed at another file forgets the arrangements of the old file's sheets", async ({
  window,
}) => {
  const name = await placeSheets(window, "forget-sheets.xlsx", ["north=id,name", "south=id,name"]);
  // The other file's sheets have the same names and an id, and a column of
  // their own to know each by.
  await placeSheets(window, "forget-other.xlsx", ["north=id,zone", "south=id,area"]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const tabs = grid.getByRole("tablist", { name: "Sheets" });
  const id = grid.getByTestId("column-header").filter({ hasText: "id" });
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await tabs.getByRole("tab", { name: "south" }).click();
  await expect(tabs.getByRole("tab", { name: "south" })).toHaveAttribute("aria-selected", "true");
  await id.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await expect(id.getByRole("button", { name: "Unpin id" })).toBeVisible();
  // South is left with its pin kept, and the other file opens on its first sheet.
  await tabs.getByRole("tab", { name: "north" }).click();
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  // Landed: north is seen for the first time, so nothing is pinned on it.
  await expect(id.getByRole("button", { name: "Unpin id" })).toHaveCount(0);

  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  await field.fill(join(WORKSPACE, "forget-other.xlsx"));
  await field.press("Enter");
  await expect(grid.getByTestId("column-header").filter({ hasText: "zone" })).toHaveCount(1);
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await tabs.getByRole("tab", { name: "south" }).click();

  await expect(tabs.getByRole("tab", { name: "south" })).toHaveAttribute("aria-selected", "true");
  await expect(grid.getByTestId("column-header").filter({ hasText: "area" })).toHaveCount(1);
  await expect(id).toHaveCount(1);
  await expect(id.getByRole("button", { name: "Unpin id" })).toHaveCount(0);
});

/** A sheet long and wide enough to scroll down and sideways: an `id` and 30 more columns, over 200 rows. */
const LONG_WIDE = `north=id,${Array.from({ length: 30 }, (_, at) => `c${at + 1}`).join(",")}@200`;

/**
 * Open `name`, a workbook of a long, wide *north* sheet and a small *south*
 * one. On north, pin `id`, and run `filter` where one is given. Scroll down
 * and sideways, and select a cell. Then go to south. Gives back the grid, its
 * sheet tabs, the pinned header and the place left on north.
 */
async function leaveNorth(
  window: Page,
  name: string,
  filter?: string,
): Promise<{ grid: FrameLocator; tabs: Locator; id: Locator; place: Place }> {
  await placeSheets(window, name, [LONG_WIDE, "south=id,name"]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const tabs = grid.getByRole("tablist", { name: "Sheets" });
  const id = grid.getByTestId("column-header").filter({ hasText: /^id/ });
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true })).toBeVisible();
  await id.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await expect(id.getByRole("button", { name: "Unpin id" })).toBeVisible();
  if (filter !== undefined) {
    await runFilter(grid.getByRole("textbox", { name: "Filter" }), filter);
    await expect(grid.getByText("200 of 200 rows", { exact: true })).toBeVisible();
  }
  await grid.getByTestId("grid-scroll").evaluate((scroll) => {
    scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) / 2;
  });
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true })).toHaveCount(0);
  await grid
    .locator(".rail")
    .first()
    .evaluate((rail) => {
      rail.scrollLeft = 300;
    });
  await expect.poll(() => railsAt(grid)).toEqual([300]);
  const place = await clickPlace(window, grid);
  await tabs.getByRole("tab", { name: "south" }).click();
  await expect(tabs.getByRole("tab", { name: "south" })).toHaveAttribute("aria-selected", "true");
  await expect(grid.getByRole("gridcell", { name: "name 1", exact: true })).toBeVisible();
  return { grid, tabs, id, place };
}

/**
 * A sheet that comes back unchanged on disk is where the user left it: the
 * rows they read, as far sideways, with their cell selected (ADR-0032,
 * amendment of 2026-11-11). Its filter runs again first, and the place lands
 * after it.
 */
test("a viewer's sheet that comes back unchanged is at the place it was left", async ({
  window,
}) => {
  const { grid, tabs, id, place } = await leaveNorth(window, "place-sheets.xlsx", "id");

  await tabs.getByRole("tab", { name: "north" }).click();

  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await expect(id.getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(grid.getByRole("textbox", { name: "Filter" })).toHaveValue("id");
  await expect(grid.getByText("200 of 200 rows", { exact: true })).toBeVisible();
  await expectPlace(window, grid, place);
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true })).toHaveCount(0);
});

/**
 * A sheet whose file was written while the user was on another sheet comes
 * back with its lenses, and its place follows the refresh rule: the grid is
 * at its first row, and a selected row is not kept (ADR-0024, ADR-0039).
 */
test("a viewer's sheet changed on disk while away keeps its lenses and starts at its top", async ({
  window,
}) => {
  const { grid, tabs, id, place } = await leaveNorth(window, "moved-sheets.xlsx");
  // Written again, so the file has moved, though it holds the same rows.
  await placeSheets(window, "moved-sheets.xlsx", [LONG_WIDE, "south=id,name"]);

  await tabs.getByRole("tab", { name: "north" }).click();

  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await expect(id.getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true })).toBeInViewport();
  await grid.getByTestId("grid-scroll").evaluate((scroll) => {
    scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) / 2;
  });
  const cell = grid.getByRole("gridcell", { name: place.row, exact: true }).first();
  await expect(cell).toBeVisible();
  await window.mouse.move(0, 0);
  await expect
    .poll(() => cell.evaluate((element) => getComputedStyle(element).boxShadow))
    .not.toBe(place.marks);
});

/** What a viewer's page looked like as a ghost was added to it, recorded by `watchGhosts`. */
type Ghosted = {
  /** The card's lines: its heading, its step and its clock. */
  card: string[];
  cancel: boolean;
  /** The lit sheet tab, and the ones said to be not pressable. */
  lit: string[];
  held: string[];
  /** Whether the ghost is what is drawn where the column header is. */
  overHeader: boolean;
};

/**
 * Record each ghost added to the viewer's page from now on, and the page around
 * it at that moment: the read it stands for may land before any assertion
 * could look, so the page watches for itself.
 */
async function watchGhosts(grid: FrameLocator): Promise<() => Promise<Ghosted[]>> {
  await grid.locator("body").evaluate(() => {
    const seen: Ghosted[] = [];
    Object.assign(window, { ghosted: seen });
    const named = (selector: string): string[] =>
      [...document.querySelectorAll<HTMLElement>(selector)].map((tab) => tab.dataset.name ?? "");
    new MutationObserver((records) => {
      for (const node of records.flatMap((record) => [...record.addedNodes])) {
        if (!(node instanceof HTMLElement) || !node.classList.contains("ghost")) {
          continue;
        }
        const header = document
          .querySelector("[data-testid=column-header]")!
          .getBoundingClientRect();
        const there = document.elementFromPoint(
          header.left + header.width / 2,
          header.top + header.height / 2,
        );
        seen.push({
          card: [...node.querySelectorAll<HTMLElement>(".ghostread > div")]
            .filter((line) => !line.hidden)
            .map((line) => line.textContent ?? ""),
          cancel: node.querySelector(".ghostcancel") !== null,
          lit: named(".sheettab.on"),
          held: named('.sheettab[aria-disabled="true"]'),
          overHeader: there !== null && node.contains(there),
        });
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  return () =>
    grid.locator("body").evaluate(() => (window as unknown as { ghosted: Ghosted[] }).ghosted);
}

/**
 * Another sheet is waited on as the first was: its tab lit at once, the others
 * held, and the first read's ghost over the grid and its header, naming the
 * file and the sheet, and gone once the sheet is on screen.
 */
test("a workbook's sheet tab stands the ghost until its sheet lands", async ({ window }) => {
  const name = await placeSheets(window, "ghost-sheets.xlsx", SHEETS.slice(0, 3));
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("on north region", { exact: true })).toBeVisible();
  const ghosts = await watchGhosts(grid);

  await grid.getByRole("tab", { name: "south region" }).click();

  await expect(grid.getByText("on south region", { exact: true })).toBeVisible();
  await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
  const ghosted = await ghosts();
  expect(ghosted).toHaveLength(1);
  const seen = ghosted[0]!;
  const [heading, step, clock] = seen.card;
  expect([heading, step]).toEqual([`Reading ${name}`, "Sheet: south region"]);
  expect(clock).toMatch(/^\d+(\.\d)? (B|KB) · \d\d:\d\d$/);
  expect(seen.cancel).toBe(false);
  expect(seen.lit).toEqual(["south region"]);
  expect(seen.held).toEqual(["north region", "east region"]);
  expect(seen.overHeader).toBe(true);
  await expect(grid.getByRole("tab", { name: "north region" })).not.toHaveAttribute(
    "aria-disabled",
  );
});

/**
 * A sheet that cannot be read takes its ghost away and leaves the sheet it was
 * pressed from: its rows, its tab lit, and the failure said over them.
 */
test("a workbook's sheet that fails to read leaves the sheet before it", async ({ window }) => {
  const name = await placeSheets(window, "failing-sheets.xlsx", SHEETS.slice(0, 3));
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("on north region", { exact: true })).toBeVisible();
  // No workbook any more, though the name is the same.
  writeFileSync(join(WORKSPACE, name), "not a workbook");

  await grid.getByRole("tab", { name: "south region" }).click();

  await expect(grid.getByRole("button", { name: "Show Log" })).toBeVisible();
  await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
  await expect(grid.getByText("on north region", { exact: true })).toBeVisible();
  await expect(grid.getByRole("tab", { name: "north region" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(grid.getByRole("tab", { name: "south region" })).not.toHaveAttribute(
    "aria-disabled",
  );
});

/**
 * A csv read another way is waited on as a comparison's apply is: the first
 * read's ghost over the grid and its header, naming the file and the change
 * from what was read to what will be, and gone once the rows land read anew.
 */
test("a csv's Read as stands the ghost until its file lands read the new way", async ({
  window,
}) => {
  const name = "ghost-semicolons.csv";
  writeFileSync(join(WORKSPACE, name), "id;name\n1;ann\n2;bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    const ghosts = await watchGhosts(grid);

    await grid.getByRole("button", { name: "Read as" }).click();
    await grid.getByRole("combobox", { name: "Delimiter" }).selectOption({ label: "comma" });

    await expect(grid.getByText("1;ann", { exact: true })).toBeVisible();
    await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
    const ghosted = await ghosts();
    expect(ghosted).toHaveLength(1);
    const seen = ghosted[0]!;
    const [heading, step, clock] = seen.card;
    expect([heading, step]).toEqual([`Reading ${name}`, "Delimiter: semicolon (detected) → comma"]);
    expect(clock).toMatch(/^\d+(\.\d)? (B|KB) · \d\d:\d\d$/);
    expect(seen.cancel).toBe(false);
    expect(seen.overHeader).toBe(true);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A csv no delimiter splits is read as one column, and *Read as* says so: a tag
 * on the button, and the sentence over the file's settings. A delimiter the
 * user picks is no longer detection's to have missed, so the notice goes.
 */
test("a csv no delimiter splits says it was read as one column", async ({ window }) => {
  const name = "double-colon.csv";
  writeFileSync(join(WORKSPACE, name), "id::name\n1::ann\n2::bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("1::ann", { exact: true })).toBeVisible();
    const tag = grid.getByText("One column", { exact: true });
    await expect(tag).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const notice = grid.getByText(/read as one column.*fixed-width file are not read/);
    await expect(notice).toBeVisible();

    await grid.getByRole("combobox", { name: "Delimiter" }).selectOption({ label: "semicolon" });
    await expect(grid.getByRole("combobox", { name: "Delimiter" })).toHaveValue(";");
    await expect(notice).toBeHidden();
    await expect(tag).toBeHidden();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * "Other…" takes a delimiter outside the four: typed and entered, the file is
 * read again split by it, and the select says the character. One that is not
 * one ASCII character is refused in Captain Grid's words, and the grid read before
 * stays on screen.
 */
test("a delimiter typed into Other… re-splits the grid, and one it cannot read is refused", async ({
  window,
}) => {
  const name = "caret.csv";
  writeFileSync(join(WORKSPACE, name), "id^name\n1^ann\n2^bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("1^ann", { exact: true })).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const delimiter = grid.getByRole("combobox", { name: "Delimiter" });
    await delimiter.selectOption({ label: "Other…" });
    const other = grid.getByRole("textbox", { name: "Delimiter, other" });
    await other.fill("^");
    await other.press("Enter");
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await expect(grid.getByText("1^ann", { exact: true })).toBeHidden();
    await expect(delimiter.locator("option:checked")).toHaveText("^");

    await delimiter.selectOption({ label: "Other…" });
    await other.fill("::");
    await other.press("Enter");
    await expect(grid.getByText("caret.csv cannot be read with that delimiter")).toBeVisible();
    await expect(grid.getByText(/A delimiter is one ASCII character/).first()).toBeVisible();
    await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * The encodings beyond detection's: one from the list reads a character only
 * it has, and "Other…" takes any codec Python knows. A name Python does not
 * know is refused in Captain Grid's words, and the grid read before stays.
 */
test("an encoding chosen from the list or typed into Other… reads its characters", async ({
  window,
}) => {
  const name = "central.csv";
  // Windows-1250's ř, which detection's Windows-1252 reads as ø.
  writeFileSync(join(WORKSPACE, name), Buffer.from("id,name\n1,Dvo\xf8\xe1k\n", "latin1"));
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("Dvoøák", { exact: true })).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const encoding = grid.getByRole("combobox", { name: "Encoding" });
    await expect(encoding.locator("option").first()).toHaveText("Windows-1252 (detected)");
    await encoding.selectOption({ label: "Windows-1250" });
    await expect(grid.getByText("Dvořák", { exact: true })).toBeVisible();

    await encoding.selectOption({ label: "Other…" });
    const other = grid.getByRole("textbox", { name: "Encoding, other" });
    await expect(other).toBeFocused();
    await other.fill("cp1250");
    await other.press("Enter");
    await expect(encoding.locator("option:checked")).toHaveText("cp1250");
    await expect(grid.getByText("Dvořák", { exact: true })).toBeVisible();

    await encoding.selectOption({ label: "Other…" });
    await other.fill("klingon");
    await other.press("Enter");
    await expect(grid.getByText("central.csv cannot be read with that encoding")).toBeVisible();
    await expect(grid.getByText(/An encoding is a text codec Python knows/).first()).toBeVisible();
    await expect(grid.getByText("Dvořák", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A number column's type word ends where its name and its values end, the
 * header row's number sits at the bottom right of the header on the type
 * words' line, and a row's number is on the line of the row's values, as in
 * each pane of a comparison. The column is wider than its name, as a long
 * number makes it.
 */
test("a viewer's numbers sit on the lines of the names and values beside them", async ({
  window,
}) => {
  const name = "aligned-viewer.csv";
  writeFileSync(
    join(WORKSPACE, name),
    "order_id,customer\n1,Jessop Freight\n2,Iver Chemical\n21000000,Harrow\n",
  );
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("21,000,000", { exact: true })).toBeVisible();
    const off = await numbersOffTheirLines(grid, "left", "order_id", "2");
    expect(off.type, "type word").toBeLessThanOrEqual(1);
    expect(off.header, "header number").toBeLessThanOrEqual(2);
    expect(off.headerRight, "header number's right edge").toBeLessThanOrEqual(1);
    expect(off.row, "row number").toBeLessThanOrEqual(1);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A csv with a title over its column names is read from the header row set in
 * *Read as* (ADR-0064): at once, the rows above it gone, the button tagged
 * with the row, the header's own number over the row numbers, and the row
 * remembered for the file's next open. Rows count from 1, as Excel counts
 * (ADR-0065).
 */
test("a csv's header row set in Read as reads its names from that row, and is remembered", async ({
  window,
}) => {
  const name = "titled-viewer.csv";
  writeFileSync(join(WORKSPACE, name), "Sales report,\nexported Monday,\nid,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    const readAs = grid.getByRole("button", { name: "Read as" });
    await expect(readAs.getByText(/^H\d/)).toHaveCount(0);
    // Row 1 is the header row, and says so over the numbers; the first data row is row 2.
    const header = grid.getByTestId("header-number-left");
    await expect(header).toHaveText("1");
    await expect(header).toHaveAttribute("title", "Header row 1");
    await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toBeVisible();

    await readAs.click();
    const row = grid.getByRole("spinbutton", { name: "Header row" });
    await expect(row).toHaveValue("1");
    await row.fill("3");
    await row.press("Enter");
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(grid.getByText("exported Monday", { exact: true })).toBeHidden();
    // The rows keep their numbers in the file: ann's row is row 4, under header row 3.
    await expect(header).toHaveText("3");
    await expect(header).toHaveAttribute("title", "Header row 3: the rows above it are not read");
    await expect(grid.getByRole("rowheader", { name: "4", exact: true })).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toHaveCount(0);
    const tag = readAs.getByText("H3", { exact: true });
    await expect(tag).toBeVisible();
    await expect(tag).toHaveAttribute("title", "Header row 3: the rows above it are not read");

    // Remembered for the file: opened again, it is read from row 3, and says so.
    await runCommand(window, "View: Close Editor");
    await explorerMenu(window, name, "Open with Captain Grid");
    const reopened = activeWebview(window);
    await expect(reopened.getByText("ann", { exact: true })).toBeVisible();
    await expect(reopened.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(reopened.getByText("H3", { exact: true })).toBeVisible();

    // Set back to 1, which is the undo: the title is the names again, and the tag goes.
    await reopened.getByRole("button", { name: "Read as" }).click();
    const again = reopened.getByRole("spinbutton", { name: "Header row" });
    await expect(again).toHaveValue("3");
    await again.fill("1");
    await again.press("Enter");
    await expect(reopened.getByText("Sales report", { exact: true })).toBeVisible();
    await expect(reopened.getByText("H3", { exact: true })).toHaveCount(0);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A csv with no column names is read with *None* in *Read as* (ADR-0084): at
 * once, its first row is data numbered 1, its columns are named by their place,
 * the button is tagged `H–`, nothing is over the row numbers, and None is
 * remembered for the file's next open. *Use selected row* stays on, and turns
 * None off.
 */
test("a csv read with no header row in Read as has every row as data, and is remembered", async ({
  window,
}) => {
  const name = "bare-viewer.csv";
  writeFileSync(join(WORKSPACE, name), "1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    const readAs = grid.getByRole("button", { name: "Read as" });

    await readAs.click();
    const none = grid.getByRole("checkbox", { name: "None" });
    await expect(none).not.toBeChecked();
    await none.check();
    await expect(grid.getByText("column 1", { exact: true })).toBeVisible();
    await expect(grid.getByText("column 2", { exact: true })).toBeVisible();
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    // The first row is data, numbered 1, and nothing is over the row numbers.
    await expect(grid.getByRole("rowheader", { name: "1", exact: true })).toBeVisible();
    const header = grid.getByTestId("header-number-left");
    await expect(header).toHaveText("");
    await expect(header).toHaveAttribute("title", "No header row");
    await expect(grid.getByRole("spinbutton", { name: "Header row" })).toHaveValue("");
    const tag = readAs.getByText("H–", { exact: true });
    await expect(tag).toBeVisible();
    await expect(tag).toHaveAttribute("title", "No header row");
    await expect(grid.getByRole("button", { name: "Use selected row" })).toBeVisible();

    // Remembered for the file: opened again, it is read with no header row, and says so.
    await runCommand(window, "View: Close Editor");
    await explorerMenu(window, name, "Open with Captain Grid");
    const reopened = activeWebview(window);
    await expect(reopened.getByText("column 1", { exact: true })).toBeVisible();
    await expect(reopened.getByText("H–", { exact: true })).toBeVisible();

    // Off again, the first row is the names, and the tag goes.
    await reopened.getByRole("button", { name: "Read as" }).click();
    const again = reopened.getByRole("checkbox", { name: "None" });
    await expect(again).toBeChecked();
    await again.uncheck();
    await expect(reopened.getByText("ann", { exact: true })).toBeVisible();
    await expect(reopened.getByText("H–", { exact: true })).toHaveCount(0);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A parquet read with *None* in *Read as* (ADR-0084): its stored names are data
 * row 1, its columns are named by their place, and its integer column is read
 * as text, which the None hover text says.
 */
test("a parquet read with no header row has its stored names as row 1, and its columns as text", async ({
  window,
}) => {
  const name = await placeTyped(
    window,
    "bare-viewer.parquet",
    "{'id': [7, 8], 'name': ['ann', 'bob']}",
  );
  try {
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    const column = (named: string): Locator =>
      grid.getByTestId("column-header").filter({ has: grid.getByText(named, { exact: true }) });
    await expect(column("id").getByText("int", { exact: true })).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const none = grid.getByRole("checkbox", { name: "None" });
    await expect(none.locator("xpath=..")).toHaveAttribute(
      "title",
      /read the columns that are not text as text, so the stored names fit in row 1$/,
    );
    await none.check();
    await expect(column("column 1").getByText("text", { exact: true })).toBeVisible();
    await expect(column("column 2").getByText("text", { exact: true })).toBeVisible();
    await expect(grid.getByRole("gridcell", { name: "id", exact: true })).toBeVisible();
    await expect(grid.getByRole("gridcell", { name: "7", exact: true })).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "1", exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * *Use selected row* sets the header row to the row selected, by the number the
 * grid draws beside it: on with one row selected, off with none; and the
 * palette's *Use Selected Row as Header* does the same.
 */
test("Use selected row reads the names from the row selected, from the button or the palette", async ({
  window,
}) => {
  const name = "selected-header.csv";
  writeFileSync(join(WORKSPACE, name), "Sales report,\nid,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    await clearOpenSelection(window, grid);
    await grid.getByRole("button", { name: "Read as" }).click();
    const use = grid.getByRole("button", { name: "Use selected row" });
    await expect(use).toBeDisabled();

    // One cell of the real header, which the grid numbers row 2.
    await grid.getByRole("gridcell", { name: "name", exact: true }).click();
    await expect(use).toBeEnabled();
    await expect(use).toHaveAttribute(
      "title",
      "Read the column names from row 2, the row selected",
    );
    await use.click();
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
    const row = grid.getByRole("spinbutton", { name: "Header row" });
    await expect(row).toHaveValue("2");

    // Back to 1, then the same from the palette, the row picked by its number.
    await row.fill("1");
    await row.press("Enter");
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    await grid.getByRole("rowheader", { name: "2", exact: true }).click();
    await runCommand(window, "Captain Grid: Use Selected Row as Header");
    await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(row).toHaveValue("2");

    // Row 1 again, so the next run opens the file with nothing remembered.
    await row.fill("1");
    await row.press("Enter");
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * *Use selected row* under *None* (ADR-0084): it turns None off and reads the
 * names from the row selected, by the number the grid draws beside it.
 */
test("Use selected row under no header row turns None off and reads the names from that row", async ({
  window,
}) => {
  const name = "bare-selected.csv";
  writeFileSync(join(WORKSPACE, name), "id,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await grid.getByRole("button", { name: "Read as" }).click();
    const none = grid.getByRole("checkbox", { name: "None" });
    await none.check();
    await expect(grid.getByText("column 1", { exact: true })).toBeVisible();

    // The names are data row 1 now: select it, and use it.
    await grid.getByRole("gridcell", { name: "id", exact: true }).click();
    const use = grid.getByRole("button", { name: "Use selected row" });
    await expect(use).toBeEnabled();
    await use.click();
    await expect(none).not.toBeChecked();
    await expect(grid.getByRole("spinbutton", { name: "Header row" })).toHaveValue("1");
    await expect(grid.getByText("column 1", { exact: true })).toBeHidden();
    await expect(grid.getByRole("gridcell", { name: "id", exact: true })).toHaveCount(0);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * `captainGrid.firstRowNumber` set by a developer counts an open viewer's rows
 * from that number (ADR-0065): the header's number, the rows', the Header row
 * field and the tag, with nothing read again; and a row typed in the field is
 * the row the grid numbers so.
 */
test("the first row's number set to -1 or 0 counts an open viewer's rows from it", async ({
  window,
}) => {
  const name = "counted-viewer.csv";
  writeFileSync(join(WORKSPACE, name), "Sales report,\nid,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    const header = grid.getByTestId("header-number-left");
    await expect(header).toHaveText("1");
    await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toBeVisible();

    try {
      userSettings({ "captainGrid.firstRowNumber": -1 });
      await expect(header).toHaveText("-1", { timeout: 10_000 * PACE });
      // The first data row is 0, as a DataFrame's index counts.
      await expect(grid.getByRole("rowheader", { name: "0", exact: true })).toBeVisible();
      const readAs = grid.getByRole("button", { name: "Read as" });
      await readAs.click();
      const row = grid.getByRole("spinbutton", { name: "Header row" });
      await expect(row).toHaveValue("-1");
      await expect(row).toHaveAttribute("min", "-1");
      // Row 0 is the real header, the row the grid numbers 0.
      await row.fill("0");
      await row.press("Enter");
      await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
      await expect(header).toHaveText("0");
      await expect(grid.getByRole("rowheader", { name: "1", exact: true })).toBeVisible();
      await expect(readAs.getByText("H0", { exact: true })).toBeVisible();

      userSettings({ "captainGrid.firstRowNumber": 0 });
      await expect(header).toHaveText("1", { timeout: 10_000 * PACE });
      await expect(row).toHaveValue("1");
      await expect(readAs.getByText("H1", { exact: true })).toBeVisible();
      await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toBeVisible();

      await row.fill("0");
      await row.press("Enter");
      await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    } finally {
      userSettings();
    }
    await expect(header).toHaveText("1", { timeout: 10_000 * PACE });
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A workbook's *Read as* holds its header row alone, which is read as a
 * csv's is; a header row past the file's end is refused by the setting's
 * name, the grid read before stays, and the field can still be changed.
 */
test("a workbook's Read as has only its header row, and one past the end is refused", async ({
  window,
}) => {
  const name = await placeSheets(window, "titled-viewer.xlsx", ["orders=id,qty"]);
  try {
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("id 1", { exact: true })).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    await expect(grid.getByRole("combobox", { name: /^(Delimiter|Encoding)/ })).toHaveCount(0);
    const row = grid.getByRole("spinbutton", { name: "Header row" });
    await row.fill("2");
    await row.press("Enter");
    await expect(grid.getByText("id 2", { exact: true })).toBeVisible();
    await expect(grid.getByText("id", { exact: true })).toBeHidden();
    await expect(grid.getByText("H2", { exact: true })).toBeVisible();

    await row.fill("50");
    await row.press("Enter");
    await expect(grid.getByText(`${name} cannot be read with that header row`)).toBeVisible();
    await expect(grid.getByText(/header row is set past its last row/).first()).toBeVisible();
    await expect(grid.getByText("id 2", { exact: true })).toBeVisible();
    await expect(row).toBeEnabled();
    await row.fill("1");
    await row.press("Enter");
    await expect(grid.getByText("id", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A workbook's sheet read with *None* in *Read as* (ADR-0084): its first row is
 * data, numbered 1, and the columns are named by their place.
 */
test("a workbook's sheet read with no header row has every row as data", async ({ window }) => {
  const name = await placeSheets(window, "bare-viewer.xlsx", ["orders=id,qty"]);
  try {
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("id 1", { exact: true })).toBeVisible();

    const readAs = grid.getByRole("button", { name: "Read as" });
    await readAs.click();
    await grid.getByRole("checkbox", { name: "None" }).check();
    await expect(grid.getByText("column 1", { exact: true })).toBeVisible();
    await expect(grid.getByText("column 2", { exact: true })).toBeVisible();
    // The names the sheet had are data now, on row 1.
    await expect(grid.getByText("id", { exact: true })).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "1", exact: true })).toBeVisible();
    await expect(grid.getByTestId("header-number-left")).toHaveAttribute("title", "No header row");
    await expect(readAs.getByText("H–", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A parquet's *Read as* holds only its header row, as a workbook's does
 * (ADR-0078). Its stored names are row 1; header row 2 takes the names from
 * the first data row, which *Use selected row* sets too, tags the button and
 * is remembered for the file's next open.
 */
test("a parquet's Read as has only its header row, which reads its names from that row", async ({
  window,
}) => {
  const name = await placeTitledTyped(window, "titled-viewer.parquet");
  try {
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    const readAs = grid.getByRole("button", { name: "Read as" });
    await readAs.click();
    await expect(grid.getByRole("combobox", { name: /^(Delimiter|Encoding)/ })).toHaveCount(0);
    const row = grid.getByRole("spinbutton", { name: "Header row" });
    await expect(row).toHaveValue("1");

    // The real names are the row the grid numbers 2.
    await grid.getByRole("gridcell", { name: "name", exact: true }).click();
    await grid.getByRole("button", { name: "Use selected row" }).click();
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(row).toHaveValue("2");
    await expect(readAs.getByText("H2", { exact: true })).toBeVisible();

    // Remembered for the file: opened again, it is read from row 2.
    await runCommand(window, "View: Close Editor");
    await explorerMenu(window, name, "Open with Captain Grid");
    const reopened = activeWebview(window);
    await expect(reopened.getByText("ann", { exact: true })).toBeVisible();
    await expect(reopened.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(reopened.getByText("H2", { exact: true })).toBeVisible();

    // Set back to 1: the stored names are the names again, and the tag goes.
    await reopened.getByRole("button", { name: "Read as" }).click();
    const again = reopened.getByRole("spinbutton", { name: "Header row" });
    await again.fill("1");
    await again.press("Enter");
    await expect(reopened.getByText("Sales report", { exact: true })).toBeVisible();
    await expect(reopened.getByText("H2", { exact: true })).toHaveCount(0);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * An Arrow file's and JSON lines' *Read as* hold only their header row, as a
 * parquet's does. Each is read through the typed copy the cache keeps. The
 * palette's *Use Selected Row as Header* on the row the grid numbers 2 takes
 * the names from it, and the first data row is then numbered 3 (ADR-0078).
 */
for (const [kind, file] of [
  ["an Arrow file's", "titled-viewer.arrow"],
  ["JSON lines'", "titled-viewer.jsonl"],
] as const) {
  test(`${kind} Read as has only its header row, which reads its names from that row`, async ({
    window,
  }) => {
    const name = await placeTitledTyped(window, file);
    try {
      await explorerMenu(window, name, "Open with Captain Grid");
      const grid = activeWebview(window);
      await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
      const readAs = grid.getByRole("button", { name: "Read as" });
      await readAs.click();
      await expect(grid.getByRole("combobox", { name: /^(Delimiter|Encoding)/ })).toHaveCount(0);
      const row = grid.getByRole("spinbutton", { name: "Header row" });
      await expect(row).toHaveValue("1");

      await grid.getByRole("rowheader", { name: "2", exact: true }).click();
      await runCommand(window, "Captain Grid: Use Selected Row as Header");
      await expect(row).toHaveValue("2");
      await expect(grid.getByRole("columnheader", { name: "name", exact: true })).toBeVisible();
      await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
      await expect(readAs.getByText("H2", { exact: true })).toBeVisible();
      // Its two data rows are numbered 3 and 4, under the header row 2.
      await expect(grid.getByRole("rowheader")).toHaveText(["3", "4"]);

      // Row 1 again, so the next run opens the file with nothing remembered.
      await row.fill("1");
      await row.press("Enter");
      await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    } finally {
      rmSync(join(WORKSPACE, name), { force: true });
    }
  });
}

/**
 * A narrow window's sheet tabs: an arrow at either end, each where it was after
 * each press, each press a tab further, and the arrow at an end with no tabs
 * past it disabled; and the keyboard, which moves along the strip and scrolls
 * it as it goes.
 */
test("a workbook's sheet tabs scroll by their arrows and by the keyboard", async ({
  app,
  window,
}) => {
  await resize(app, window, 1000);
  // A workbook of its own, so no other test's remembered sheet opens it.
  const name = await placeSheets(window, "narrow-sheets.xlsx", SHEETS);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("on north region", { exact: true })).toBeVisible();
  const tabs = grid.getByRole("tablist", { name: "Sheets" });
  const shown = tabs.getByRole("tab").first();
  const before = grid.getByRole("button", { name: "Scroll sheets left" });
  const after = grid.getByRole("button", { name: "Scroll sheets right" });
  const last = tabs.getByRole("tab", { name: "far region" });

  await expect(after).toBeEnabled();
  await expect(before).toBeVisible();
  await expect(before).toBeDisabled();
  await expect(last).toBeHidden();
  const beforeBox = await before.boundingBox();
  const afterBox = await after.boundingBox();
  const shownLeft = (await shown.boundingBox())?.x;

  // Each press a tab further, both arrows and the first tab shown where they were.
  let press = 0;
  while (press < SHEETS.length && (await after.isEnabled())) {
    await after.click();
    press += 1;
    await expect(shown).toHaveAccessibleName(SHEETS[press]!);
    expect(await after.boundingBox()).toEqual(afterBox);
    expect(await before.boundingBox()).toEqual(beforeBox);
    expect((await shown.boundingBox())?.x).toBe(shownLeft);
  }
  await expect(after).toBeVisible();
  await expect(after).toBeDisabled();
  await expect(before).toBeEnabled();
  await expect(last).toBeVisible();
  // A press on the disabled arrow moves nothing, and leaves the focus on its tab.
  await last.focus();
  await after.click({ force: true });
  await expect(shown).toHaveAccessibleName(SHEETS[press]!);
  await expect(last).toBeFocused();

  // The keyboard: Home goes to the first, scrolling back to it; End to the
  // last; the arrows a tab along; Enter reads the one with the focus.
  await last.focus();
  await window.keyboard.press("Home");
  await expect(tabs.getByRole("tab", { name: "north region" })).toBeFocused();
  await expect(before).toBeDisabled();
  await window.keyboard.press("End");
  await expect(last).toBeFocused();
  await expect(after).toBeDisabled();
  await window.keyboard.press("ArrowLeft");
  await expect(tabs.getByRole("tab", { name: "outer region" })).toBeFocused();
  await window.keyboard.press("Home");
  await expect(tabs.getByRole("tab", { name: "north region" })).toBeFocused();
  await expect(before).toBeDisabled();
  await window.keyboard.press("ArrowRight");
  await window.keyboard.press("ArrowRight");
  await window.keyboard.press("Enter");
  await expect(grid.getByText("on east region", { exact: true })).toBeVisible();
  await expect(tabs.getByRole("tab", { name: "east region" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(tabs.getByRole("tab", { name: "east region" })).toBeFocused();
});

/** The sheet tabs' arrows come and go together as the window is narrowed and widened again. */
test("a workbook's sheet tabs' arrows follow the window's width", async ({ app, window }) => {
  await resize(app, window, 1000);
  const name = await placeSheets(window, "three-sheets.xlsx", SHEETS.slice(0, 3));
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("on north region", { exact: true })).toBeVisible();
  const before = grid.getByRole("button", { name: "Scroll sheets left" });
  const after = grid.getByRole("button", { name: "Scroll sheets right" });
  await expect(grid.getByRole("tab", { name: "east region" })).toBeVisible();
  await expect(before).toBeHidden();
  await expect(after).toBeHidden();

  await resize(app, window, 600);
  await expect(before).toBeVisible();
  await expect(after).toBeVisible();

  await resize(app, window, 1000);
  await expect(before).toBeHidden();
  await expect(after).toBeHidden();
  await expect(grid.getByRole("tab", { name: "east region" })).toBeVisible();
});

/** A workbook of one sheet has its one tab, which says which sheet is read and picks nothing. */
test("a workbook of one sheet shows its one tab", async ({ window }) => {
  const name = await placeSheets(window, "one-sheet.xlsx", ["only"]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("on only", { exact: true })).toBeVisible();
  const only = grid.getByRole("tablist", { name: "Sheets" }).getByRole("tab");
  await expect(only).toHaveText("only");
  await expect(only).toHaveAttribute("aria-selected", "true");
  await expect(only).toHaveAttribute("aria-disabled", "true");
});

/**
 * How a box is painted, as the eye sees it: its own fill, or the first one
 * behind it, and the marks laid over it. With `y`, what is painted at that
 * height in the box's column instead.
 */
function painted(box: Locator, y?: number): Promise<{ fill: string; marks: string }> {
  return box.evaluate((element, y) => {
    const left = element.getBoundingClientRect().left;
    const start = y === undefined ? element : document.elementFromPoint(left + 2, y)!;
    let fill = "rgba(0, 0, 0, 0)";
    for (let at: Element | null = start; at; at = at.parentElement) {
      fill = getComputedStyle(at).backgroundColor;
      if (fill !== "rgba(0, 0, 0, 0)" && fill !== "transparent") {
        break;
      }
    }
    return { fill, marks: getComputedStyle(start).boxShadow };
  }, y);
}

/**
 * The row-number column sits on a background of its own, so it reads as where
 * a row is rather than one more column of values; the header's corner above it
 * shares it; and a cell selected in its row leaves it as it was.
 */
test("the viewer's row numbers sit on a background of their own", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const number = grid.getByRole("rowheader", { name: "2", exact: true });
  const value = grid.getByRole("gridcell", { name: "alice", exact: true });
  await expect(value).toBeVisible();

  const before = await painted(number);
  const unpicked = await painted(value);
  expect(before.fill).not.toBe(unpicked.fill);
  // The header's corner, level with the names, over the numbers.
  const level = await grid
    .getByTestId("column-header")
    .first()
    .evaluate((name) => {
      const box = name.getBoundingClientRect();
      return box.top + box.height / 2;
    });
  expect((await painted(number, level)).fill).toBe(before.fill);

  await value.click();
  // Off the cell, so what it wears is the selection and not the pointer's shade.
  await window.mouse.move(0, 0);
  // The click has landed once the cell wears the selection.
  await expect.poll(async () => (await painted(value)).marks).not.toBe(unpicked.marks);
  expect(await painted(number)).toEqual(before);
});

/**
 * A row's number selects the row, and a cell clicked after it is all that is
 * selected: the row's other cells go back to how they were (ADR-0039).
 */
test("a row's number selects its row, and a cell clicked then selects that cell alone", async ({
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const number = grid.getByRole("rowheader", { name: "2", exact: true });
  const alice = grid.getByRole("gridcell", { name: "alice", exact: true });
  const ten = grid.getByRole("gridcell", { name: "10", exact: true });
  const bob = grid.getByRole("gridcell", { name: "bob", exact: true });
  await expect(alice).toBeVisible();
  const rest = { alice: await marks(alice), ten: await marks(ten), bob: await marks(bob) };

  await number.click();
  await expect.poll(() => marks(alice)).not.toBe(rest.alice);
  expect(await marks(ten)).not.toBe(rest.ten);
  expect(await marks(bob)).toBe(rest.bob);

  await ten.click();
  // Off the cell, so what it wears is the selection and not the pointer's shade.
  await window.mouse.move(0, 0);
  await expect.poll(() => marks(alice)).toBe(rest.alice);
  expect(await marks(ten)).not.toBe(rest.ten);
  expect(await marks(bob)).toBe(rest.bob);
});

/**
 * A double-click on a cell selects its row, as a click on the row's number
 * does — and so does with the row numbers turned off, where there is no number
 * to click (ADR-0039). It selects no text, as a double-click on a word would.
 */
test("a double-click on a cell selects its row, with the row numbers off", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const number = grid.getByRole("rowheader", { name: "2", exact: true });
  const alice = grid.getByRole("gridcell", { name: "alice", exact: true });
  const ten = grid.getByRole("gridcell", { name: "10", exact: true });
  const bob = grid.getByRole("gridcell", { name: "bob", exact: true });
  await expect(alice).toBeVisible();

  try {
    userSettings({ "captainGrid.rowNumbers": false });
    await expect(number).toHaveText("", { timeout: 10_000 * PACE });
    const rest = { alice: await marks(alice), bob: await marks(bob) };

    await ten.dblclick();
    await expect.poll(() => marks(alice)).not.toBe(rest.alice);
    expect(await marks(bob)).toBe(rest.bob);
    expect(await ten.evaluate(() => getSelection()?.toString() ?? "")).toBe("");
  } finally {
    userSettings();
  }
});

/**
 * Shift-click on a second cell selects the block with the two at opposite
 * corners, and nothing outside it (ADR-0039).
 */
test("a Shift-click on a cell selects the block from the last cell clicked", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  const inside = ["alice", "10", "bob", "20"].map(cell);
  const outside = ["1", "2", "carol", "30"].map(cell);
  await expect(cell("carol")).toBeVisible();
  await clearOpenSelection(window, grid);
  const rest = {
    inside: await Promise.all(inside.map(marks)),
    outside: await Promise.all(outside.map(marks)),
  };

  await cell("alice").click();
  await cell("20").click({ modifiers: ["Shift"] });
  // Off the cell, so what it wears is the selection and not the pointer's shade.
  await window.mouse.move(0, 0);
  await expect.poll(() => marks(inside[3])).not.toBe(rest.inside[3]);
  for (const [index, one] of inside.entries()) {
    expect(await marks(one)).not.toBe(rest.inside[index]);
  }
  expect(await Promise.all(outside.map(marks))).toEqual(rest.outside);
});

/**
 * The keyboard works the selection as Excel's does: an arrow moves the
 * selected cell, Shift with an arrow grows a block from it, Shift+Space
 * selects the rows of the cells selected and Ctrl+Space their columns
 * (ADR-0039).
 */
test("the arrows move the selected cell, Shift grows a block, Shift+Space selects its rows and Ctrl+Space its column", async ({
  front,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  const all = ["1", "alice", "10", "2", "bob", "20", "3", "carol", "30"];
  await expect(cell("carol")).toBeVisible();
  await clearOpenSelection(window, grid);
  const rest = new Map(
    await Promise.all(all.map(async (value) => [value, await marks(cell(value))] as const)),
  );
  /** The cells that wear a mark of the selection, once they have settled to `expected`. */
  const markedAre = async (expected: string[]): Promise<void> => {
    await expect
      .poll(async () => {
        const worn = await Promise.all(
          all.map(async (value) => (await marks(cell(value))) !== rest.get(value)),
        );
        return all.filter((_, index) => worn[index]);
      })
      .toEqual(expected);
  };

  await cell("alice").click();
  // On a row's number, which no pointer shades, so what the cells wear is the
  // selection: the cell clicked stays under a pointer moved out of the tab.
  await grid.getByRole("rowheader").first().hover();
  await window.keyboard.press("ArrowDown");
  await markedAre(["bob"]);
  await window.keyboard.press("ArrowRight");
  await markedAre(["20"]);
  await window.keyboard.press("Shift+ArrowUp");
  await window.keyboard.press("Shift+ArrowLeft");
  await markedAre(["alice", "10", "bob", "20"]);
  await window.keyboard.press("Shift+Space");
  await markedAre(["1", "alice", "10", "2", "bob", "20"]);
  // From the active cell, still 20 where the block began: down to 30, then
  // its column — Ctrl on every platform, as in Excel.
  await window.keyboard.press("ArrowDown");
  await window.keyboard.press("Control+Space");
  await markedAre(["10", "20", "30"]);
});

/**
 * Cmd+C (Ctrl+C off a Mac) puts the cells selected on the clipboard as Excel
 * and LibreOffice paste them: a tab between cells and a line a row, whole rows
 * and columns under their names and a block of cells without.
 */
test("Cmd+C copies the cells selected, as a spreadsheet pastes them", async ({
  clipboard,
  app,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await expect(cell("carol")).toBeVisible();

  await cell("alice").click();
  await cell("20").click({ modifiers: ["Shift"] });
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("alice\t10\r\nbob\t20\r\n");

  await window.keyboard.press("Control+Space");
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("name\tamount\r\nalice\t10\r\nbob\t20\r\ncarol\t30\r\n");

  await grid.getByRole("rowheader", { name: "3", exact: true }).click();
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("id\tname\tamount\r\n2\tbob\t20\r\n");
});

/**
 * A workbook sheet's selection, its active cell's ring and its lit sheet tab's
 * line are in the mark colour (ADR-0112): the theme's focus colour, grey for a
 * green one, white in high contrast, each in place as the theme changes.
 */
test("a viewer's selection and sheet tab take the mark colour of each theme", async ({
  window,
}) => {
  const name = await placeSheets(window, "marked-sheets.xlsx", [
    "north=id,name,city",
    "south=id,name",
  ]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const tab = grid.getByRole("tablist", { name: "Sheets" }).getByRole("tab", { name: "north" });
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expectSelectionInMarkColour(
    window,
    grid.getByRole("gridcell", { name: "id 1", exact: true }),
    grid.getByRole("gridcell", { name: "name 2", exact: true }),
    [[tab, "border-bottom-color"]],
  );
});

/**
 * The active cell is marked at the grid's two edges (ADR-0112): its row's
 * number and its column's header, in the mark colour. A click and an arrow
 * move both marks; a range marks each of its row numbers and headers, and its
 * rows are one run in the gutter; Escape takes the marks away. The active
 * cell's row takes the band across its values. In high contrast the marks are
 * white shapes.
 */
test("a viewer marks the active cell's row number and header", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  await expect(cell("carol")).toBeVisible();

  await cell("alice").click();
  await expectEdgeMarks(grid, ["2"], ["name"]);
  await expect(cell("alice").locator("..")).toHaveClass(/\bbanded\b/);
  await expect(cell("bob").locator("..")).not.toHaveClass(/\bbanded\b/);

  await cell("30").click();
  await expectEdgeMarks(grid, ["4"], ["amount"]);
  await window.keyboard.press("ArrowUp");
  await expectEdgeMarks(grid, ["3"], ["amount"]);
  await expect(cell("bob").locator("..")).toHaveClass(/\bbanded\b/);

  await cell("alice").click({ modifiers: ["Shift"] });
  await expectEdgeMarks(grid, ["2", "3"], ["name", "amount"], true);

  await cell("carol").click();
  await expectEdgeMarksInHighContrast(grid);

  await window.keyboard.press("Escape");
  await expectEdgeMarks(grid, [], []);
});

/** A workbook sheet is drawn by the same grid, so it takes the marks at the edges too (ADR-0112). */
test("a workbook sheet marks the active cell's row number and header", async ({ window }) => {
  const name = await placeSheets(window, "edge-sheets.xlsx", [
    "north=id,name,city",
    "south=id,name",
  ]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  await cell("name 2").click();
  await expectEdgeMarks(grid, ["3"], ["name"]);
  await window.keyboard.press("ArrowRight");
  await expectEdgeMarks(grid, ["3"], ["city"]);
  await cell("id 1").click({ modifiers: ["Shift"] });
  await expectEdgeMarks(grid, ["2", "3"], ["id", "name", "city"], true);
});

/**
 * Escape clears the selection though a button has the focus, as a
 * comparison's Escape puts its cursor away from an arrow just clicked.
 */
test("Escape clears the selection while a button has the focus", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const alice = grid.getByRole("gridcell", { name: "alice", exact: true });

  await alice.click();
  await expect(alice).toHaveClass(/\bringed\b/);
  const goTo = grid.getByRole("button", { name: "Go to column", exact: true });
  await goTo.focus();
  await window.keyboard.press("Escape");
  await expect(alice).not.toHaveClass(/\bringed\b/);
  await expect(goTo).toBeFocused();
});

/**
 * Enter on the active cell opens the [[value peek]] with the cell's full text,
 * and Enter closes it again. An arrow moves the active cell as ever, and the
 * open value peek follows it. Escape closes it and leaves the selection; a
 * click outside closes it too (ADR-0068).
 */
test("Enter opens the value peek on the active cell, and it follows the arrows", async ({
  clipboard,
  app,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  const peek = grid.getByRole("dialog", { name: "Full value of name" });
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await expect(cell("carol")).toBeVisible();

  await cell("alice").click();
  await window.keyboard.press("Enter");
  await expect(peek).toBeVisible();
  await expect(peek.locator(".peektext")).toHaveJSProperty("textContent", "alice");
  await expect(peek).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(peek.locator(".peektext")).toHaveJSProperty("textContent", "bob");
  await window.keyboard.press("Enter");
  await expect(peek).toHaveCount(0);

  await window.keyboard.press("Enter");
  await expect(peek).toBeVisible();
  // Nothing selected in it: the copy is the grid selection's, as ever.
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("bob\r\n");
  await window.keyboard.press("Escape");
  await expect(peek).toHaveCount(0);
  // One Escape closed the value peek and nothing else: the cell is still selected.
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("bob\r\n");

  await window.keyboard.press("Enter");
  await expect(peek).toBeVisible();
  await grid.getByTestId("column-header").first().click();
  await expect(peek).toHaveCount(0);
});

/**
 * Tab moves into the grid with no mouse: the first cell the user sees becomes
 * the active cell, the grid points a screen reader at it, and the arrows, Cmd+C
 * and Enter work from there. Escape on the value peek gives the focus back to
 * the grid.
 */
test("Tab moves into the grid, and the keys work from the first cell seen", async ({
  clipboard,
  app,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const table = grid.getByRole("grid");
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await expect(grid.getByRole("gridcell", { name: "carol", exact: true })).toBeVisible();

  await tabIntoGrid(window, grid);
  await expect.poll(() => pointedAt(grid)).toBe("1");
  await window.keyboard.press("ArrowRight");
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => pointedAt(grid)).toBe("bob");
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("bob\r\n");

  const peek = grid.getByRole("dialog", { name: "Full value of name" });
  await window.keyboard.press("Enter");
  await expect(peek).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(peek).toHaveCount(0);
  await expect(table).toBeFocused();
  await expect.poll(() => pointedAt(grid)).toBe("bob");
});

/**
 * Enter on a file in the explorer opens the viewer with the grid in the
 * focus, so the keys work at once, and the first cell seen is the active cell.
 * Back from the explorer, the focus goes to where it was in the tab.
 */
test("the grid has the focus on open, and the focus comes back to the tab", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  // A click opens a preview and keeps the focus in the explorer; Enter opens the file.
  await (await explorerItem(window, name)).click();
  await window.keyboard.press("Enter");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "apple_banana_mango0" })).toBeVisible();
  await expect(grid.getByRole("grid", { name: `${name}, 1,000 rows, 1 column` })).toBeFocused();

  await expectFirstKeyStarts(window, grid, "apple_banana_mango0", "apple_banana_mango1");
  await expectFocusComesBack(window, grid);
});

/**
 * The first cell seen, which the viewer opens on, counts a pinned column as
 * the first column. On a grid scrolled down, it is the first row in view, so
 * the view does not jump. As in a comparison (parity).
 */
test("the first cell seen is in the pinned column, and in the first row in view", async ({
  window,
}) => {
  const file = join(WORKSPACE, "first-seen.csv");
  writeFileSync(
    file,
    `id,name\n${Array.from({ length: 300 }, (_, at) => `${at + 1},row${at + 1}`).join("\n")}\n`,
  );
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  await expect.poll(() => pointedAt(grid)).toBe("1");
  await expectFirstSeenPinnedAndScrolled(window, grid, "name", "row");
});

/**
 * VS Code's focus ring is on the grid only for [[keyboard focus]]: not on open,
 * not after a scroll, a click or an arrow, and on the active cell, or on the
 * grid box while it points at no cell, after Tab. As in a comparison (parity).
 */
test("the viewer's grid has the focus ring only after Tab", async ({ window }) => {
  const file = join(WORKSPACE, "ring.csv");
  writeFileSync(
    file,
    `id,name\n${Array.from({ length: 300 }, (_, at) => `${at + 1},row${at + 1}`).join("\n")}\n`,
  );
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  await expect.poll(() => pointedAt(grid)).toBe("1");
  await expectRingOnlyOnKeyboardFocus(window, grid, "row");
});

/**
 * Escape on a column's ⋮ menu gives the focus back with no focus ring, and a
 * bar control that Tab reaches keeps it. As in a comparison (parity).
 */
test("the viewer gives the focus back after Escape with no focus ring", async ({ window }) => {
  const file = join(WORKSPACE, "ring-escape.csv");
  writeFileSync(
    file,
    `id,name\n${Array.from({ length: 30 }, (_, at) => `${at + 1},row${at + 1}`).join("\n")}\n`,
  );
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  await expect.poll(() => pointedAt(grid)).toBe("1");
  await expectNoRingWhereEscapeGivesFocus(window, grid, "row");
});

/** A viewer of a file with no rows opens with its grid in the focus and no cell selected. */
test("a file with no rows opens with the grid in the focus and no cell selected", async ({
  window,
}) => {
  const file = join(WORKSPACE, "no-rows.csv");
  writeFileSync(file, "id,name\n");
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  await expect(grid.getByTestId("column-header").getByText("name", { exact: true })).toBeVisible();
  await expectOpensOnNoCell(grid);
});

/**
 * Shift+F10 and the Menu key open the right-click menu of the active cell, with
 * no mouse, as the mouse's right-click does.
 */
test("Shift+F10 and the Menu key open the menu of the active cell", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "carol", exact: true })).toBeVisible();

  await tabIntoGrid(window, grid);
  await window.keyboard.press("ArrowRight");
  await expect.poll(() => pointedAt(grid)).toBe("alice");
  await menuKeysOpenCellMenu(window, grid);
});

/**
 * The value peek says how to close it: its head shows the Esc key, and a close
 * button with a name. The button closes it and leaves the cell selected, as
 * Escape does.
 */
test("the value peek shows the key that closes it, and a close button", async ({
  clipboard,
  app,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const peek = grid.getByRole("dialog", { name: "Full value of name" });

  await grid.getByRole("gridcell", { name: "bob", exact: true }).click();
  await window.keyboard.press("Enter");
  await expect(peek).toBeFocused();
  await expect(peek.locator(".peekkeys")).toHaveText("Esc closes");
  await peek.getByRole("button", { name: "Close full value" }).click();
  await expect(peek).toHaveCount(0);
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("bob\r\n");
});

/**
 * A right-click on the grid opens VS Code's own context menu (ADR-0068): a
 * value cell gives Show Full Value and Copy Selection, a header or a row's
 * number only Copy Selection, and none gives the webview's Cut, Copy and Paste.
 * A right-click outside the selection selects what it is on first, as a click
 * does; one inside keeps it. Copy Selection copies what Cmd+C copies.
 */
test("the grid's context menu shows a full value and copies the selection", async ({
  clipboard,
  app,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  const peek = grid.getByRole("dialog", { name: "Full value of name" });
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await expect(cell("carol")).toBeVisible();

  // Nothing selected: the cell right-clicked is selected, and the value peek opens on it.
  let menu = await openGridMenu(window, cell("bob"));
  expect(await menuItems(menu, 3)).toEqual(["Show Full Value", "Copy Selection", "Copy Row"]);
  await chooseOnGrid(window, menu, "Show Full Value");
  await expect(peek.locator(".peektext")).toHaveJSProperty("textContent", "bob");
  await chooseOnGrid(window, await openGridMenu(window, cell("bob")), "Copy Selection");
  await expect.poll(clipboard).toBe("bob\r\n");

  // Inside a block: the block is kept, and copied as Cmd+C copies it.
  await cell("alice").click();
  await cell("20").click({ modifiers: ["Shift"] });
  await chooseOnGrid(window, await openGridMenu(window, cell("bob")), "Copy Selection");
  await expect.poll(clipboard).toBe("alice\t10\r\nbob\t20\r\n");
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("alice\t10\r\nbob\t20\r\n");

  // Outside it: the cell alone, and the value peek on it.
  await chooseOnGrid(window, await openGridMenu(window, cell("carol")), "Show Full Value");
  await expect(peek.locator(".peektext")).toHaveJSProperty("textContent", "carol");
  await chooseOnGrid(window, await openGridMenu(window, cell("carol")), "Copy Selection");
  await expect.poll(clipboard).toBe("carol\r\n");

  // A header: its column selected, and only Copy Selection.
  const amount = grid.getByTestId("column-header").filter({ hasText: "amount" });
  menu = await openGridMenu(window, amount);
  expect(await menuItems(menu, 1)).toEqual(["Copy Selection"]);
  await chooseOnGrid(window, menu, "Copy Selection");
  await expect.poll(clipboard).toBe("amount\r\n10\r\n20\r\n30\r\n");

  // A row's number: its row selected, and Copy Selection and Copy Row.
  menu = await openGridMenu(window, grid.getByRole("rowheader", { name: "3", exact: true }));
  expect(await menuItems(menu, 2)).toEqual(["Copy Selection", "Copy Row"]);
  await chooseOnGrid(window, menu, "Copy Selection");
  await expect.poll(clipboard).toBe("id\tname\tamount\r\n2\tbob\t20\r\n");
});

/**
 * Copy Row on the grid's context menu copies the row right-clicked as Cmd+C
 * copies that row selected (ADR-0056): its column names, then its values. It
 * copies that one row while other rows are selected, and keeps them selected.
 */
test("Copy Row copies the row right-clicked, as a selected row copies", async ({
  clipboard,
  app,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  const number = (row: string): Locator => grid.getByRole("rowheader", { name: row, exact: true });
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await expect(cell("carol")).toBeVisible();

  // The row selected and Cmd+C: what Copy Row must copy.
  await number("3").click();
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("id\tname\tamount\r\n2\tbob\t20\r\n");
  const bob = await clipboard();
  await window.keyboard.press("Escape");

  await app.evaluate(({ clipboard }) => clipboard.clear());
  await chooseOnGrid(window, await openGridMenu(window, cell("bob")), "Copy Row");
  await expect.poll(clipboard).toBe(bob);

  // From the row's number too.
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await chooseOnGrid(window, await openGridMenu(window, number("3")), "Copy Row");
  await expect.poll(clipboard).toBe(bob);

  // Three rows selected: Copy Row copies bob's alone, and the three stay selected.
  await number("2").click();
  await number("4").click({ modifiers: ["Shift"] });
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await chooseOnGrid(window, await openGridMenu(window, cell("bob")), "Copy Row");
  await expect.poll(clipboard).toBe(bob);
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect
    .poll(clipboard)
    .toBe("id\tname\tamount\r\n1\talice\t10\r\n2\tbob\t20\r\n3\tcarol\t30\r\n");
});

/**
 * The value peek shows a value as it is held: every line of one the row cuts
 * at four lines, in a monospace font, and a long one scrolling inside the value
 * peek, which never covers the whole tab.
 */
test("the value peek shows every line of a long value and scrolls inside", async ({ window }) => {
  const { left } = await placeWrappedTextPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const peek = grid.getByRole("dialog", { name: "Full value of description" });
  const value = peek.locator(".peektext");
  await expect(grid.getByText(WRAPPED_SEVEN, { exact: true })).toBeVisible();

  await grid.getByText(WRAPPED_SEVEN, { exact: true }).click();
  await window.keyboard.press("Enter");
  await expect(value).toHaveJSProperty("textContent", WRAPPED_SEVEN);
  expect(await value.evaluate((held) => getComputedStyle(held).whiteSpace)).toBe("pre-wrap");
  expect(await value.evaluate((held) => getComputedStyle(held).fontFamily)).toMatch(
    /mono|Menlo|Consolas|Courier/i,
  );

  await window.keyboard.press("ArrowDown");
  await expect(value).toHaveJSProperty("textContent", WRAPPED_WIDE);
  const held = await peek.evaluate((box) => ({
    scrolls: box.scrollHeight > box.clientHeight,
    height: box.getBoundingClientRect().height,
    tab: window.innerHeight,
  }));
  expect(held.scrolls).toBe(true);
  expect(held.height).toBeLessThan(held.tab);
});

/**
 * Shift with Left or Right grows and shrinks a range of columns, from a header
 * clicked or from Ctrl+Space, as Shift with Up or Down does a range of rows
 * (ADR-0039).
 */
test("Shift+Left and Shift+Right grow and shrink the columns selected", async ({
  front,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  const all = ["1", "alice", "10", "2", "bob", "20", "3", "carol", "30"];
  await expect(cell("carol")).toBeVisible();
  await clearOpenSelection(window, grid);
  const rest = new Map(
    await Promise.all(all.map(async (value) => [value, await marks(cell(value))] as const)),
  );
  /** The cells that wear a mark of the selection, once they have settled to `expected`. */
  const markedAre = async (expected: string[]): Promise<void> => {
    await expect
      .poll(async () => {
        const worn = await Promise.all(
          all.map(async (value) => (await marks(cell(value))) !== rest.get(value)),
        );
        return all.filter((_, index) => worn[index]);
      })
      .toEqual(expected);
  };

  await grid.getByTestId("column-header").getByText("id", { exact: true }).click();
  // On a row's number, which no pointer shades, so what the cells wear is the selection.
  await grid.getByRole("rowheader").first().hover();
  await markedAre(["1", "2", "3"]);
  await window.keyboard.press("Shift+ArrowRight");
  await markedAre(["1", "alice", "2", "bob", "3", "carol"]);
  await window.keyboard.press("Shift+ArrowRight");
  await markedAre(all);
  await window.keyboard.press("Shift+ArrowLeft");
  // Across the columns, Shift+Down has no range of rows to grow.
  await window.keyboard.press("Shift+ArrowDown");
  await markedAre(["1", "alice", "2", "bob", "3", "carol"]);

  await cell("alice").click();
  await grid.getByRole("rowheader").first().hover();
  await window.keyboard.press("Control+Space");
  await window.keyboard.press("Shift+ArrowRight");
  await markedAre(["alice", "10", "bob", "20", "carol", "30"]);
  await window.keyboard.press("Shift+ArrowLeft");
  await window.keyboard.press("Shift+ArrowLeft");
  await markedAre(["1", "alice", "2", "bob", "3", "carol"]);
});

test("Go to column's names are walked with Down and Up, and Enter takes one", async ({
  front,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  await expect(cell("carol")).toBeVisible();
  const before = await marks(cell("20"));

  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const option = (column: string): Locator => panel.getByRole("option", { name: column });
  await expect(box).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(option("id")).toBeFocused();
  // The name wears the box's ring, not the browser's orange.
  const ring = await focusRing(option("id"));
  expect(ring.outline).toBe(ring.focus);
  expect(ring.width).toBe("1px");
  await window.keyboard.press("ArrowDown");
  await expect(option("name")).toBeFocused();
  await window.keyboard.press("ArrowUp");
  await window.keyboard.press("ArrowUp");
  await expect(box).toBeFocused();
  for (const _ of [1, 2, 3, 4]) {
    await window.keyboard.press("ArrowDown");
  }
  // Down stops on the last name.
  await expect(option("amount")).toBeFocused();
  await window.keyboard.press("Enter");
  await expect(panel).toBeHidden();
  await grid.getByRole("rowheader").first().hover();
  await expect.poll(() => marks(cell("20"))).not.toBe(before);
});

/**
 * Enter in Go to column's box takes the name the pointer lit, so a click and
 * Enter take the same column; the first match is not lit beside it.
 */
test("Go to column's Enter takes the name under the pointer", async ({ front, window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  await expect(cell("carol")).toBeVisible();
  const before = await marks(cell("alice"));
  const other = await marks(cell("20"));

  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const option = (column: string): Locator => panel.getByRole("option", { name: column });
  const lit = (target: Locator): Promise<string> =>
    target.evaluate((element) => getComputedStyle(element).backgroundColor);
  await option("name").hover();
  expect(await lit(option("name"))).not.toBe("rgba(0, 0, 0, 0)");
  expect(await lit(option("id"))).toBe("rgba(0, 0, 0, 0)");
  await expect(box).toBeFocused();
  await box.press("Enter");
  await expect(panel).toBeHidden();
  await grid.getByRole("rowheader").first().hover();
  await expect.poll(() => marks(cell("alice"))).not.toBe(before);
  expect(await marks(cell("20"))).toBe(other);
});

/**
 * A viewer's Go to column draws the same line as a comparison's: the name and
 * the type, said in words, and no change marks, since one file has no
 * differences. The panel fits its widest line, from 320px.
 */
test("Go to column's lines show the name and type, and no change marks", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "carol", exact: true })).toBeVisible();
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator => panel.getByRole("option", { name: column });
  await expect(option("amount")).toHaveAccessibleName("amount, integer column");
  await expect(option("amount")).not.toHaveAttribute("title");
  await expect(panel.locator("[title]")).toHaveCount(0);
  await expect(option("amount")).toHaveText(/^amount\s*int$/, { useInnerText: true });
  await expect(option("name")).toHaveAccessibleName("name, text column");
  await expectNoChangeMarks(panel.getByRole("listbox"));
  await expect(panel.getByRole("listbox")).not.toContainText("not compared");
  // A viewer has no column roles, and nothing is pinned or sorted: no line
  // shows a key, a skip or any other glyph.
  await expect(panel.getByRole("listbox").locator("svg")).toHaveCount(0);
  expect((await panel.boundingBox())!.width).toBeGreaterThanOrEqual(320);
});

/**
 * A viewer's Go to column shows the pin and the sort in force on each column,
 * as a comparison's does (`goToShowsPinAndSort`).
 */
test("Go to column shows each column's pin and sort, as its header does", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "carol", exact: true })).toBeVisible();
  await goToShowsPinAndSort(grid, (column) => columnHeader(grid, column), "name", "amount", "id");
});

/**
 * Down from the box starts at the line the pointer lit, not at the first line:
 * the arrows and the pointer move the same lit line.
 */
test("Go to column's Down goes on from the line the pointer lit", async ({ front, window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "carol", exact: true })).toBeVisible();
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const option = (column: string): Locator => panel.getByRole("option", { name: column });
  await option("name").hover();
  await expect(option("name")).toHaveAttribute("aria-selected", "true");
  await expect(box).toBeFocused();
  await box.press("ArrowDown");
  await expect(option("amount")).toBeFocused();
  await expect(option("amount")).toHaveAttribute("aria-selected", "true");
  await expect(panel.locator("[aria-selected=true]")).toHaveCount(1);
});

/**
 * The viewer's `shared-rows.csv`, with what tells whether the grid lights a
 * column: each column's header and one cell, and how they look at rest.
 */
async function viewLighting(window: Page): Promise<{
  grid: FrameLocator;
  lit: (column: string, among?: string[]) => Promise<void>;
}> {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
  const parts: Record<string, Locator[]> = {
    id: [columnHeader(grid, "id"), cell("1")],
    name: [columnHeader(grid, "name"), cell("alice")],
    amount: [columnHeader(grid, "amount"), cell("10")],
  };
  await expect(cell("10")).toBeVisible();
  await clearOpenSelection(window, grid);
  // The pointer away from the cells, whose shade under it is not the light.
  const away = (): Promise<void> => grid.getByRole("button", { name: "Go to column" }).hover();
  await away();
  const rest = new Map<Locator, string>();
  for (const part of Object.values(parts).flat()) {
    rest.set(part, await marks(part));
  }
  const lit = async (column: string, among = Object.keys(parts)): Promise<void> => {
    await away();
    for (const key of among) {
      for (const part of parts[key]) {
        const now = expect.poll(() => marks(part), { message: `${key} lit: ${key === column}` });
        await (key === column ? now.not.toBe(rest.get(part)) : now.toBe(rest.get(part)));
      }
    }
  };
  return { grid, lit };
}

/** A viewer's column header, found by its name. */
function columnHeader(grid: FrameLocator, column: string): Locator {
  return grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText(column, { exact: true }) })
    .first();
}

/**
 * The line lit in Go to column, by the pointer or by the arrow keys, lights
 * its column's header and cells in the grid. The light goes away when the
 * list closes, by Escape, by Enter or by a click away.
 */
test("Go to column's lit line lights its column in the grid", async ({ window }) => {
  const { grid, lit } = await viewLighting(window);
  const goTo = grid.getByRole("button", { name: "Go to column" });
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator => panel.getByRole("option", { name: column });

  await goTo.click();
  // The first line is lit when the list opens.
  await lit("id");
  await option("name").hover();
  await lit("name");
  await panel.getByRole("textbox", { name: "Column name" }).press("ArrowDown");
  await lit("amount");
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await lit("");

  await goTo.click();
  await option("name").hover();
  await lit("name");
  await grid.getByRole("gridcell", { name: "carol", exact: true }).click();
  await expect(panel).toBeHidden();
  await lit("");

  await goTo.click();
  await option("amount").hover();
  await lit("amount");
  await panel.getByRole("textbox", { name: "Column name" }).press("Enter");
  await expect(panel).toBeHidden();
  // Enter selects the column. With the selection cleared, nothing stays lit.
  await window.keyboard.press("Escape");
  await lit("");
});

/**
 * The line lit in the filter's `[` list, by the pointer or by the arrow keys,
 * lights its column in the grid, as Go to column does. Closing the list takes
 * the light away.
 */
test("the filter's [ list lights the lit line's column in the grid", async ({ window }) => {
  const { grid, lit } = await viewLighting(window);
  const filter = grid.getByRole("textbox", { name: "Filter" });
  const columns = grid.getByRole("listbox", { name: "Columns" });
  const option = (column: string): Locator => columns.getByRole("option", { name: column });

  await filter.click();
  await filter.pressSequentially("[");
  await lit("id");
  await filter.press("ArrowDown");
  await lit("name");
  await option("amount").hover();
  await lit("amount");
  await expect(filter).toBeFocused();
  await filter.press("Escape");
  await expect(columns).toBeHidden();
  await lit("");

  await filter.fill("");
  await filter.pressSequentially("[");
  await lit("id");
  await filter.press("Enter");
  await expect(columns).toBeHidden();
  await lit("");

  await filter.pressSequentially(" [");
  await lit("id");
  await grid.getByRole("gridcell", { name: "carol", exact: true }).click();
  await expect(columns).toBeHidden();
  await lit("");
});

/**
 * A hidden column has no place in the grid to light: its line in Go to column
 * lights nothing and does not bring it back. Enter still brings it back.
 */
test("Go to column's lit line for a hidden column lights nothing", async ({ window }) => {
  const { grid, lit } = await viewLighting(window);
  await hiddenLineLightsNothing(grid, "amount", columnHeader(grid, "amount"), () =>
    lit("", ["id", "name"]),
  );
});

/**
 * Go to column scrolls the grid to a lit column that is off the screen, and
 * puts the grid back if the user leaves without choosing (`goToScrollsToLit`).
 */
test("Go to column scrolls to a lit column off the screen", async ({ window }) => {
  const { left } = await placeWidePair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(
    grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true }),
  ).toBeVisible();
  await goToScrollsToLit(grid);
});

/** A column name longer than any panel is wide. */
const LONG_NAME =
  "quarterly_revenue_adjusted_for_regional_currency_fluctuations_and_returns_net_of_discounts_and_shipping";

/** A file with a short column name and a long one, open in the viewer. */
async function viewLong(window: Page): Promise<FrameLocator> {
  const name = "goto-long.csv";
  writeFileSync(join(WORKSPACE, name), `id,qty,${LONG_NAME}\n1,5,7\n2,6,8\n`);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "7", exact: true })).toBeVisible();
  return grid;
}

/**
 * The panel fits its widest line up to 640px, and keeps that width while the
 * user types.
 */
test("Go to column keeps its width while the user types", async ({ window }) => {
  const grid = await viewLong(window);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  await expect(panel.getByRole("option", { name: new RegExp(`^${LONG_NAME}`) })).toBeVisible();
  const width = (await panel.boundingBox())!.width;
  expect(width).toBeGreaterThan(320);
  expect(width).toBeLessThanOrEqual(640);
  await panel.getByRole("textbox", { name: "Column name" }).fill("qt");
  await expect(panel.getByRole("option")).toHaveCount(1);
  expect((await panel.boundingBox())!.width).toBe(width);
});

/**
 * A tab 360px wide or less drops the type from Go to column; the words still
 * say it. The sort in force stays on screen.
 */
test("Go to column in a narrow tab hides the type", async ({ app, window }) => {
  await resize(app, window, 400);
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "carol", exact: true })).toBeVisible();
  const tab = await grid.locator("body").evaluate((body) => body.clientWidth);
  expect(tab, "the tab is narrow").toBeLessThanOrEqual(360);
  const amount = columnHeader(grid, "amount");
  await amount.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Sort Ascending" }).click();
  await expect(amount.getByRole("button", { name: /is sorted ascending/ })).toBeVisible();
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator => panel.getByRole("option", { name: column });
  await expect(option("amount")).toHaveText(/^amount$/, { useInnerText: true });
  const right = await panel.evaluate((box) => box.getBoundingClientRect().right);
  expect(right).toBeLessThanOrEqual(tab);
  const arrow = await option("amount")
    .locator("svg")
    .evaluate((svg) => svg.getBoundingClientRect().right);
  expect(arrow, "the sort arrow is on screen").toBeLessThanOrEqual(right);
  await expect(option("amount")).toHaveAccessibleName("amount, integer column. Sorted ascending");
});

/**
 * A column with no name is listed by its place in Go to column and in the
 * filter's `[` list, as tall as a named one, and two of them are told apart.
 */
test("a column with no name is listed by its place", async ({ window }) => {
  const { left } = await placeUnnamedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "20", exact: true })).toBeVisible();
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator => panel.getByRole("option", { name: column });
  await expect(option("Column 2 (no name)")).toBeVisible();
  await expect(option("Column 4 (no name)")).toBeVisible();
  const named = await option("id").boundingBox();
  const unnamed = await option("Column 2 (no name)").boundingBox();
  expect(unnamed?.height).toBe(named?.height);
  await option("Column 4 (no name)").click();
  await expect(panel).toBeHidden();

  const filter = grid.getByRole("textbox", { name: "Filter" });
  await filter.click();
  await filter.pressSequentially("[");
  const columns = grid.getByRole("listbox", { name: "Columns" });
  await expect(columns.getByRole("option", { name: "Column 2 (no name)" })).toBeVisible();
  await expect(columns.getByRole("option", { name: "Column 4 (no name)" })).toBeVisible();
});

/** Two columns named `category` are `#1` and `#2` in both lists and in the bar (`sharedNamesListed`). */
test("columns that share a name have their number in both lists and in the bar", async ({
  window,
}) => {
  const { left } = await placeSharedNames(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "red", exact: true })).toBeVisible();
  await sharedNamesListed(grid, 2);
});

/** The headers of two columns named `category` show `#1` and `#2` and say them (`sharedNamesHeaded`). */
test("the header of a column that shares a name shows its number and says it", async ({
  window,
}) => {
  const { left } = await placeSharedNames(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "red", exact: true })).toBeVisible();
  await sharedNamesHeaded(grid, 2, 1);
});

/**
 * The filter's `[` list does not move the grid: a lit column off the screen
 * has a mark at the pane's edge that names it (`edgeMarked`).
 */
test("the filter's [ list marks the edge for a lit column off the screen", async ({ window }) => {
  const { left } = await placeWideSharedNames(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "fruit", exact: true })).toBeVisible();
  await edgeMarked(grid, 1);
});

/**
 * The vertical scroll bar and the rail are drawn at rest on a Mac too: both
 * use the tab's own scroll bar style (`scrollBarsAtRest`).
 */
test("the scroll bars use the tab's own style", async ({ window }) => {
  const { left } = await placeTallWidePair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "c01 r0", exact: true })).toBeVisible();
  await scrollBarsAtRest(grid, 1);
});

/**
 * While rows are hidden behind the header, the rule below it is firmer, and
 * while columns are hidden behind the row numbers, the rule beside them is
 * (ADR-0112). A scroll back takes each away.
 */
test("the viewer's header and row-number edges are firmer while cells are hidden behind them", async ({
  window,
}) => {
  const { left } = await placeTallWidePair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "c01 r0", exact: true })).toBeVisible();
  await edgesFirmWhileHidden(grid, 1);
});

/**
 * The marks laid over a cell: a selection's edges and tint, or the pointer's
 * shade. Not the band across the active cell's row (ADR-0112), which marks the
 * row and not the cells selected: `expectEdgeMarks` tests it.
 */
function marks(cell: Locator): Promise<string> {
  return cell.evaluate(withoutRowBand);
}

/**
 * `captainGrid.rowNumbers` turned off takes the row-number column from a viewer
 * already open, and its width goes to the columns; a screen reader still
 * hears each row's number, and the viewer keeps its filter, which Cmd-F still opens. Turned on again, the column comes back.
 */
test("turning the row numbers off and on redraws an open viewer", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const number = grid.getByRole("rowheader", { name: "2", exact: true });
  const value = grid.getByRole("gridcell", { name: "alice", exact: true });
  await expect(number).toBeVisible();
  const numbered = (await value.boundingBox())!.x;

  try {
    userSettings({ "captainGrid.rowNumbers": false });
    // A header only a screen reader finds still says the row's number; no digit is drawn.
    await expect(number).toHaveText("", { timeout: 10_000 * PACE });
    expect((await value.boundingBox())!.x).toBeLessThan(numbered);

    await value.click();
    await window.keyboard.press("ControlOrMeta+f");
    await expect(grid.getByRole("textbox", { name: "Filter" })).toBeFocused();
  } finally {
    userSettings();
  }
  await expect(number).toHaveText("2", { timeout: 10_000 * PACE });
  expect((await value.boundingBox())!.x).toBe(numbered);
});

/**
 * A viewer on a file, and a new viewer still choosing its file, come back
 * after the window reloads (ADR-0063): the file read again, the new one empty.
 */
test("a viewer comes back after the window reloads", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  await runCommand(window, "Captain Grid: Viewer");
  await expect(
    window.getByRole("tab", { name: "Viewer", exact: true, selected: true }),
  ).toBeVisible();
  await explorerMenu(window, csv, "Open with Captain Grid");
  // A cell clicked, so the focus is in the grid and not in a path field, which keeps F1.
  await activeWebview(window).getByText("carol", { exact: true }).click();

  await runCommand(window, "Developer: Reload Window");

  await window.getByRole("tab", { name: "Viewer", exact: true }).click();
  const chooser = activeWebview(window);
  await expect(chooser.getByRole("combobox", { name: "File path", exact: true })).toHaveValue("");
  await expect(chooser.getByText("Choose a file to view.", { exact: true })).toBeVisible();
  await window.getByRole("tab", { name: csv, exact: true }).click();
  await expect(activeWebview(window).getByText("carol", { exact: true })).toBeVisible();
});

/**
 * A `/view` link with a `reply` id, as an agent's `captain-grid view` sends
 * (ADR-0066): the viewer opens as any other does, and its reply is the file's
 * shape — no cell value — written under that id. The comparison's spec of
 * the same name holds the other side to parity.
 */
test("a link with a reply id opens the viewer and writes its reply", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  const id = randomUUID();

  await openLink(window, "view", { file: join(WORKSPACE, name), reply: id });

  const grid = activeWebview(window);
  await expect(grid.getByText("alice", { exact: true })).toBeVisible();
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      kind: "view",
      link: expect.stringContaining(`/view?file=`),
      rows: 3,
      column_count: 3,
      columns: [
        { name: "id", type: "integer" },
        { name: "name", type: "text" },
        { name: "amount", type: "integer" },
      ],
    });
});

/**
 * A `/view` link with `tab=false`, as `captain-grid view --no-tab` sends: a
 * [[check]] (ADR-0066, amendment *a check gets the reply and opens no tab*).
 * Its reply is the tab call's, and no tab opens. With a viewer of the
 * workbook open behind another tab, a check on another sheet leaves both as
 * they are: the tab in front stays in front, and the viewer stays on its
 * sheet. A sheet the workbook does not have is only a `sheet_not_found`
 * reply. The comparison's spec of the same name holds the other side to
 * parity.
 */
test("a link with tab=false writes the viewer's reply and opens no tab", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  const id = randomUUID();

  await openLink(window, "view", { file: join(WORKSPACE, name), tab: "false", reply: id });

  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      kind: "view",
      link: expect.not.stringContaining("tab="),
      rows: 3,
      column_count: 3,
      columns: [
        { name: "id", type: "integer" },
        { name: "name", type: "text" },
        { name: "amount", type: "integer" },
      ],
    });
  await expect(window.getByRole("tab", { name, exact: true })).toHaveCount(0);

  // A viewer of the workbook on its first sheet, and a viewer of the csv in front of it.
  const workbook = await placeSheets(window, "check-sheets.xlsx", SHEETS.slice(0, 3));
  await openLink(window, "view", { file: join(WORKSPACE, workbook) });
  await expect(activeWebview(window).getByText("on north region", { exact: true })).toBeVisible();
  await openLink(window, "view", { file: join(WORKSPACE, name) });
  const inFront = window.getByRole("tab", { name, exact: true });
  await expect(inFront).toHaveAttribute("aria-selected", "true");

  const east = randomUUID();
  const file = join(WORKSPACE, workbook);
  await openLink(window, "view", { file, sheet: "east region", tab: "false", reply: east });
  await expect
    .poll(() => linkReply(east), { timeout: 15_000 * PACE })
    .toMatchObject({ kind: "view", rows: 1 });
  const missing = randomUUID();
  await openLink(window, "view", { file, sheet: "far region", tab: "false", reply: missing });
  await expect
    .poll(() => linkReply(missing), { timeout: 15_000 * PACE })
    .toMatchObject({ version: 1, error: { code: "sheet_not_found" } });

  await expect(inFront).toHaveAttribute("aria-selected", "true");
  const workbookTab = window.getByRole("tab", { name: workbook, exact: true });
  await expect(workbookTab).toHaveCount(1);
  await workbookTab.click();
  await expect(activeWebview(window).getByText("on north region", { exact: true })).toBeVisible();
});

/**
 * A `/view` link with a `filter`, as Reopen sends for a viewer that had one
 * typed (ADR-0081): the viewer opens with that text in its bar, run, so only
 * the rows it lets through show. The comparison's spec of a link's profile
 * holds the other side to parity.
 */
test("a link's filter opens the viewer with that filter run", async ({ window }) => {
  const file = join(WORKSPACE, "linked-filter.csv");
  writeFileSync(file, "id,name\n1,ann\n2,bob\n3,cy\n");
  const filter = "[name] = bob";

  await openLink(window, "view", { file, filter });

  const grid = activeWebview(window);
  await expect(grid.getByRole("textbox", { name: "Filter" })).toHaveValue(filter);
  await expect(grid.getByRole("gridcell", { name: "bob", exact: true })).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "ann", exact: true })).toHaveCount(0);
  await expect(grid.getByRole("gridcell", { name: "cy", exact: true })).toHaveCount(0);
});

/**
 * A `/view` link with a `sheet`, as `captain-grid view --sheet` sends
 * (ADR-0066): the viewer opens on that sheet, not the first, and a viewer
 * already open on the file moves to it. A sheet the workbook does not have
 * is the engine's `sheet_not_found` reply. The
 * comparison's spec of a link's key and sheet holds the other side to parity.
 */
test("a link's sheet opens the viewer on it, and a sheet not there is a failure", async ({
  window,
}) => {
  const name = await placeSheets(window, "agent-sheets.xlsx", SHEETS.slice(0, 3));
  const id = randomUUID();

  await openLink(window, "view", { file: join(WORKSPACE, name), sheet: "east region", reply: id });

  const grid = activeWebview(window);
  await expect(grid.getByText("on east region", { exact: true })).toBeVisible();
  await expect(
    grid.getByRole("tablist", { name: "Sheets" }).getByRole("tab", { name: "east region" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toMatchObject({
      kind: "view",
      link: expect.stringContaining("&sheet=east%2520region"),
      rows: 1,
    });

  // The tab already open on the file moves to the sheet asked for.
  const again = randomUUID();
  await openLink(window, "view", {
    file: join(WORKSPACE, name),
    sheet: "south region",
    reply: again,
  });
  await expect(grid.getByText("on south region", { exact: true })).toBeVisible();
  await expect
    .poll(() => linkReply(again), { timeout: 15_000 * PACE })
    .toMatchObject({
      kind: "view",
      link: expect.stringContaining("&sheet=south%2520region"),
    });

  const other = await placeSheets(window, "agent-no-sheet.xlsx", SHEETS.slice(0, 2));
  const missing = randomUUID();
  await openLink(window, "view", {
    file: join(WORKSPACE, other),
    sheet: "far region",
    reply: missing,
  });
  await expect
    .poll(() => linkReply(missing), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      error: {
        code: "sheet_not_found",
        message:
          "agent-no-sheet.xlsx has no sheet called far region. It has north region, south region.",
      },
    });
});

test.describe("on a French Mac", () => {
  test.use({ lang: "fr-FR" });

  /**
   * The tab writes every count and row number one way. The window's own locale
   * would write `1 501`, but the file's shape, the filter's count and a row's
   * number all read `1,501` (`numeral.ts`).
   */
  test("the viewer writes its counts and row numbers as 1,501", async ({ window }) => {
    const name = "french-long.csv";
    writeFileSync(join(WORKSPACE, name), longCsv(1500));
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByRole("grid", { name: `${name}, 1,500 rows, 2 columns` })).toBeVisible();
    // The window's own way, which the tab does not take.
    expect(await grid.locator("body").evaluate(() => (1501).toLocaleString())).not.toBe("1,501");

    await runFilter(grid.getByRole("textbox", { name: "Filter" }), "[id] = 1500");

    await expect(grid.getByText("1 of 1,500 rows", { exact: true })).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "1,501", exact: true })).toBeVisible();
  });
});

/**
 * The bar's status is in the page before a filter, says that a filter is
 * running, then says the count, and is empty again without a filter.
 * `comparison.spec.ts` checks the same (parity).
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
 * step of the bar (ADR-0062). `comparison.spec.ts` checks that a comparison's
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
 * opens no card. `comparison.spec.ts` checks the same (parity).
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

/**
 * When a filter leaves no row, a card over the pane names the filter and the
 * file, and the bar's status says the result, once. The card has no status role,
 * and hides the filter from a screen reader. *Clear filter* comes after the bar
 * and before the grid, acts as the × does, and puts the focus in the box. On the
 * Rows page only. `comparison.spec.ts` checks the same (parity).
 */
test("a viewer's filter with no match shows the no-match card, and Clear filter takes it away", async ({
  window,
}) => {
  const { grid, filterBox, name } = await openOrders(window);
  const { status, said } = await listenToStatus(grid);
  await runFilter(filterBox, "no such word");

  const card = noMatchCard(grid);
  await expect(card).toContainText("No row matches no such word");
  await expect(card).toContainText(`Asked of ${name}.`);
  await expect(card.getByText("no such word")).toHaveAttribute("aria-hidden", "true");
  await expect(card).not.toHaveAttribute("role");
  await expectHeard(status, "No row matches the filter. 0 of 3 rows.");
  const result = (await said()).filter((text) => text.includes("No row matches"));
  expect(result).toHaveLength(1);

  await tabIntoGrid(window, grid, 0, { rows: false });

  await pickPage(window, grid, "Columns");
  await expect(card).toBeHidden();
  await pickPage(window, grid, "Rows");

  await card.getByRole("button", { name: "Clear filter" }).click();
  await expect(card).toHaveCount(0);
  await expect(filterBox).toBeFocused();
  await expect(filterBox).toHaveValue("");
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
});

/** A very long filter stops at 3 lines with `…`, and the button stays in view (parity). */
test("a viewer's no-match card cuts a long filter at 3 lines, and its button stays in view", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const long = Array.from({ length: 60 }, (_, at) => `word${at}`).join(" or ");
  await filterBox.fill(long);
  await filterBox.press("Enter");
  await expectLongFilterCut(noMatchCard(grid));
  await expect(filterBox).toHaveValue(long);
});

/** An empty file gets the same card, and `0 of 0 rows`. */
test("an empty file gets the no-match card and 0 of 0 rows", async ({ window }) => {
  const name = "nomatch-empty.csv";
  writeFileSync(join(WORKSPACE, name), "id,name\n");
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("grid", { name: `${name}, 0 rows, 2 columns` })).toBeVisible();
  await runFilter(grid.getByRole("textbox", { name: "Filter" }), "no such word");
  await expect(noMatchCard(grid)).toContainText(`Asked of ${name}.`);
  await expect(grid.getByText("0 of 0 rows", { exact: true })).toBeVisible();
});

/**
 * From 10,000 the filter's count is short, cut and never rounded up, and a
 * screen reader hears the exact numbers (ADR-0094, short counts).
 */
test("the viewer's filter count is short from 10,000, and exact to a screen reader", async ({
  window,
}) => {
  const name = "short-count.csv";
  writeFileSync(join(WORKSPACE, name), longCsv(12_345));
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("grid", { name: `${name}, 12,345 rows, 2 columns` })).toBeVisible();

  await runFilter(grid.getByRole("textbox", { name: "Filter" }), "[id] <= 10268");

  const status = grid.locator(".filterbar").getByRole("status");
  await expectCountDrawn(status, "10.2K of 12.3K rows");
  await expect(status).toMatchAriaSnapshot("- status: 10,268 of 12,345 rows.");
});

/**
 * A file that cannot be opened stands a card in the tab, in place of the grid:
 * its edge even all round, and the error icon before its headline.
 */
test("a viewer's file that cannot be opened stands an error card with its icon", async ({
  window,
}) => {
  const name = "damaged-viewer.xlsx";
  writeFileSync(join(WORKSPACE, name), "this is not a workbook");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expectUnopenedCard(grid, `${name} is damaged`);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A thumb dragged far down a long file: the rows where it stops show their
 * values, though no window of them was read before, and a screen reader is
 * still told the whole file's rows.
 */
test("a jump far down a long file shows the values of the rows it lands on", async ({ window }) => {
  const name = "long-viewer.csv";
  writeFileSync(join(WORKSPACE, name), longCsv(50_000));
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const table = grid.getByRole("grid", { name: `${name}, 50,000 rows, 2 columns` });
  await expect(grid.getByRole("gridcell", { name: "v1", exact: true })).toBeVisible();

  await grid.getByTestId("grid-scroll").evaluate((scroll) => {
    scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) * 0.8;
  });

  await expect(
    grid.getByRole("gridcell", { name: /^v(3[6-9]|4[0-4])\d{3}$/ }).first(),
  ).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "v1", exact: true })).toHaveCount(0);
  await expect(table).toHaveAttribute("aria-rowcount", "50001");
});

/**
 * The path to the grid has exact stops: from the Filter box, Tab reaches the
 * grid after the listed bar controls. From the grid, Shift+Tab reaches the
 * bar, and Tab goes back to the Filter box (ADR-0089). Shift+Tab in the `[`
 * picklist stays the picklist's key.
 */
test("Tab and Shift+Tab around the grid stop where they should", async ({ window }) => {
  const { grid } = await openOrders(window);
  await expectStopsAroundGrid(window, grid, 1);
  await expectPicklistKeepsShiftTab(window, grid);
});

/** Tab goes round inside the tab also when the file has no rows (ADR-0089). */
test("Tab goes round inside the tab on a file with no rows", async ({ window }) => {
  const name = "tabs-empty.csv";
  writeFileSync(join(WORKSPACE, name), "id,name\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByRole("grid", { name: new RegExp(`^${literal(name)}, `) })).toBeVisible();
    await expectStopsAroundGrid(window, grid, 1, { rows: false });
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * Alt+Down on the grid opens the ⋮ menu of the active cell's column with its
 * first item focused, and Escape gives the focus back to the grid. No ⋮ is a
 * Tab stop, but a click on one still opens its menu.
 */
test("Alt+Down opens the active cell's column menu, and no ⋮ is a Tab stop", async ({ window }) => {
  const { grid } = await openOrders(window);
  const table = grid.getByRole("grid");
  const menu = grid.getByRole("menu");

  // The ⋮ tooltip names the key that opens the same menu, on every column.
  const key = process.platform === "darwin" ? "⌥↓" : "Alt+Down";
  const more = grid.getByRole("button", { name: "⋮" });
  expect(await more.count()).toBeGreaterThan(0);
  for (let at = 0; at < (await more.count()); at++) {
    await expect(more.nth(at)).toHaveAttribute(
      "title",
      new RegExp(`^Pin, sort, hide or count .+ \\(${key.replace("+", "\\+")}\\)$`),
    );
  }

  await tabIntoGrid(window, grid);
  // The Tab made the first cell seen the active cell.
  await window.keyboard.press("Alt+ArrowDown");
  await expect(menu).toHaveCount(1);
  await expect(grid.locator("[role=menuitem]:focus")).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(table).toBeFocused();

  // Neither an active cell nor a selected column: the key does nothing.
  await window.keyboard.press("Escape");
  await window.keyboard.press("Alt+ArrowDown");
  await expect(menu).toHaveCount(0);

  // A selected column and no active cell.
  const header = grid.getByTestId("column-header").getByText("id", { exact: true });
  await header.click();
  await window.keyboard.press("Alt+ArrowDown");
  await expect(menu).toHaveCount(1);
  await window.keyboard.press("Escape");
  await expect(table).toBeFocused();

  // The same column taken out of the selection: no column is selected now.
  await header.click({ modifiers: ["ControlOrMeta"] });
  await expect(table).toBeFocused();
  await window.keyboard.press("Alt+ArrowDown");
  await expect(menu).toHaveCount(0);

  const buttons = grid.getByTestId("column-header").getByRole("button", { name: "⋮" });
  for (const index of await buttons.evaluateAll((all) => all.map((_, at) => at))) {
    await expect(buttons.nth(index)).toHaveAttribute("tabindex", "-1");
  }
  await buttons.first().click();
  await expect(menu).toHaveCount(1);
});

/**
 * The focus comes back to the grid, with its active cell, when the user
 * leaves the tab and comes back. A ⋮ menu closes, and its grid gets the focus.
 * The help panel stays open, and gets the focus.
 */
test("the focus comes back to the grid, from a column menu, and to the help panel", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await tabIntoGrid(window, grid);
  await expectFocusComesBackToGridMenuAndHelp(window, grid);
});

/**
 * Shift+F10 with a selected header opens the header's menu, and with nothing
 * selected asks for no Captain Grid menu. A mouse right-click on the grid where
 * no cell is stays as it was: no Captain Grid menu.
 */
test("Shift+F10 follows the selection, and a right-click off the cells is not a menu key", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await menuKeysFollowSelection(window, grid, "id");
});

/**
 * While a viewer is in front, VS Code's status bar shows its [[engine
 * memory]], as a comparison's (ADR-0098).
 */
test("a viewer shows its engine memory in the status bar", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  await expect(activeWebview(window).getByTestId("column-header").first()).toBeVisible();
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY);
});

/**
 * With `captainGrid.showEngineMemory` off, the engine memory is not in the
 * status bar. On again, it comes back for the tab in front without a reload
 * (ADR-0098).
 */
test("the setting hides a viewer's engine memory, and shows it again", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  await expect(activeWebview(window).getByTestId("column-header").first()).toBeVisible();
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY);
  try {
    userSettings({ "captainGrid.showEngineMemory": false });
    await expect(engineMemoryItem(window)).toHaveCount(0, { timeout: 10_000 * PACE });
  } finally {
    userSettings();
  }
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY, { timeout: 10_000 * PACE });
});

/** Rows in the file a read is waited on: its read took 3.4 s in the container, more than the 2 s. */
const SLOW_READ_ROWS = 12_000_000;

/**
 * A read that lasts 2 s says the engine memory on its ghost's clock line,
 * after the file's size and the time, as a comparison's wait does (ADR-0098).
 */
test("a long read's ghost says the engine memory", async ({ window }) => {
  test.setTimeout(120_000);
  const path = join(WORKSPACE, "slow-read.csv");
  writeFileSync(path, "id,n,label\n");
  // In parts: the file is too big to be one string.
  const part = 1_000_000;
  for (let first = 0; first < SLOW_READ_ROWS; first += part) {
    const lines = Array.from(
      { length: part },
      (_, at) => `${first + at},${(first + at) * 2},r${at}`,
    );
    appendFileSync(path, `${lines.join("\n")}\n`);
  }
  // By its link: the explorer can be slow to list a file this big.
  await openLink(window, "view", { file: path });
  const ghost = activeWebview(window).getByRole("status", { name: /^Reading/ });

  await expect(ghost.locator(".ghostclock")).toHaveText(
    /^\S+ [KMG]B · \d+:\d+ · engine (\d{1,3} MB|\d+\.\d GB)$/,
  );
});

/**
 * Each column type has a glyph before its type word, on the Rows page and on
 * the Columns page: int and float share `#`. It is hidden from a screen
 * reader, in the word's ink, and in the mark colour in the active column. A
 * click on the word still opens the column's stats. `comparison.spec.ts`
 * checks each pane (parity).
 */
test("a viewer draws a glyph before each column's type word, on both pages", async ({ window }) => {
  const name = await placeTyped(window, "each-type.parquet", EACH_TYPE_FRAME);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const header = (column: string) =>
    grid.getByTestId("column-header").filter({ has: grid.getByText(column, { exact: true }) });
  await expect(header("nested")).toBeVisible();

  expectEachTypeShape(
    await typeGlyphShapes(EACH_TYPE_COLUMNS.map((column) => header(column).locator(".statsword"))),
  );
  await expect(header("int").locator(".statsword")).toContainText("int");

  await grid.getByText("a", { exact: true }).click();
  const active = await inkAndMark(header("text").locator(".typeglyph"));
  expect(active.ink).toBe(active.mark);
  const other = await inkAndMark(header("int").locator(".typeglyph"));
  expect(other.ink).not.toBe(other.mark);

  await header("float").locator(".statsword").click();
  await expectShownInColumns(grid, [statsTable(grid)], "float");

  const table = statsTable(grid);
  expectEachTypeShape(
    await typeGlyphShapes(
      EACH_TYPE_COLUMNS.map((column) => statsTableRow(grid, table, column).locator(".statstypeword")),
    ),
  );
});

/**
 * The empty filter box says the longest form of its words that fits whole, and
 * never a cut one: at 500px, where *Filter rows* does not fit, it says *Filter*
 * right after the tab opens, with no resize, and again after the focus leaves.
 * The side bar's width changes from run to run, and at 720px the tab can be
 * wide enough for *Filter rows*. It says *Filter rows* again when the tab
 * gets wider, and it gives the example again when the focus widens the box,
 * with no reload. Its accessible name stays *Filter* at each width.
 * `comparison.spec.ts` checks the comparison's box (parity).
 */
test("the viewer's empty filter box never cuts its words, at a narrow tab and after a resize", async ({
  app,
  window,
}) => {
  await resize(app, window, 500);
  const { grid, filterBox } = await openOrders(window);
  await expect(filterBox).toHaveAttribute("placeholder", "Filter");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await filterBox.focus();
  await expect(filterBox).toHaveAttribute("placeholder", /^Filter rows(, as \[id\] > 10)?$/);
  await filterBox.blur();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter");
  await resize(app, window, 1000);
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await resize(app, window, ROOMY_BAR);
  await filterBox.focus();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows, as [id] > 10");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await resize(app, window, 720);
  await expect(filterBox).toHaveAttribute("placeholder", /^Filter rows(, as \[id\] > 10)?$/);
  await expect(grid.locator(".filterbox")).toBeVisible();
});
