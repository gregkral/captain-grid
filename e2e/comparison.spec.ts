import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { ElectronApplication, FrameLocator, Locator, Page } from "@playwright/test";
import {
  LICENSE_TXT,
  EACH_TYPE_COLUMNS,
  EACH_TYPE_FRAME,
  CD_NOTES_LEFT,
  CD_NOTES_RIGHT,
  place,
  placePair,
  placeSheets,
  placeTitledTyped,
  placeTyped,
  placeBigPair,
  readWorkbook,
  placeSharedNames,
  placeTallWidePair,
  placeWideSharedNames,
  placeWidePair,
  placeUnnamedPair,
  placeSavePair,
  placeMixedSavePair,
  placeMidnightPair,
  placeGroupedPair,
  placeWrappedTextPair,
  REPEATED_KEY,
  UNEVEN_BLOCK,
  WRAPPED_FOUR,
  WRAPPED_SEVEN,
  longCsv,
} from "./files.ts";
import {
  expectEachTypeShape,
  typeGlyphShapes,
  activeWebview,
  expectNoChangeMarks,
  pointedAt,
  tabIntoGrid,
  expectStopsAroundGrid,
  expectFirstKeyStarts,
  expectOpensOnNoCell,
  expectRingOnlyOnKeyboardFocus,
  expectNoRingWhereEscapeGivesFocus,
  expectFirstSeenPinnedAndScrolled,
  expectPicklistKeepsShiftTab,
  firstKeyAgain,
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
  differencesOnly,
  barStageOf,
  expectAtRightEdge,
  expectRecentCutAndHovered,
  expectHelpStaysAsClearComes,
  expectClearFilterKey,
  expectPastedBreaksAreSpaces,
  expectTabToTheEnd,
  expectCutFilterCard,
  drawnBox,
  expectBoxShowsAllText,
  expectClickAfterTextToTheEnd,
  expectRecalledWhole,
  expectArrowsMoveBetweenLines,
  expectBoxInTheBar,
  expectBoxGrowsWithFocus,
  expectBarHoldsWhenFocusLeaves,
  expectGroupsLeaveForBox,
  expectInTheBar,
  expectListUnderBox,
  expectBarLabels,
  expectMark,
  expectPathRow,
  expectUnderGrownBox,
  expectRefreshGlyph,
  barSays,
  barStep,
  barPartsGap,
  expectBarWords,
  expectColumnsButtonSteps,
  chooseOnGrid,
  columnMenuTarget,
  columnMenuItems,
  glyphOf,
  PIN_REFUSED_WIDTH,
  selectableColumns,
  selectThreeColumns,
  expectSelectedColumnsGroup,
  expectSelectedColumnsPinRefused,
  typeWordLook,
  counted,
  expect,
  focusRing,
  gridTree,
  linkReply,
  literal,
  menuItems,
  expectRefusedInPlace,
  expectUnopenedCard,
  expectNotOrphaned,
  editorTabs,
  pressReopen,
  expectOrphaned,
  restartExtensionHost,
  offTheBarsLine,
  openHelp,
  expectHelpLeavesTheGrid,
  expectHelpWidthRemembered,
  openGridMenu,
  openLink,
  pointSide,
  clickPlace,
  expectPlace,
  type Place,
  resize,
  ROOMY_BAR,
  expectCountDrawn,
  expectNoCountCard,
  expectShortCount,
  noMatchCard,
  runCommand,
  leaveEditorTab,
  statusTab,
  kindsButton,
  kindsMenu,
  kindLine,
  hasFocusRing,
  viewLit,
  standsAside,
  expectBarLook,
  expectHighContrastTabs,
  expectLitFocusRing,
  expectPageTabLook,
  expectSelectionInMarkColour,
  withoutRowBand,
  expectPairedHeaders,
  expectPairedHeaderInHighContrast,
  bandShows,
  tokenInk,
  test,
  tabIconOf,
  engineMemoryItem,
  ENGINE_MEMORY,
  titleButtons,
  userSettings,
  useTheme,
  PACE,
  ROOT,
  WORKSPACE,
  numbersOffTheirLines,
  expectDayFitted,
  expectBarStaysOnColumns,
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
  explorerMenu,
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
  expectHeard,
  fieldWidth,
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
  statusWidth,
  expectLongFilterCut,
  listenToStatus,
  MONTHS,
  expectCurrentMatch,
  expectStepBelowWrappedBox,
} from "./vscode.ts";
import type { Counts } from "./vscode.ts";
import { barReached } from "../src/view/room.ts";
import { COUNTING } from "../src/view/messages.ts";
import { SIGN_STROKES } from "../src/view/switches.ts";
import type { BarStep } from "../src/view/room.ts";
import {
  expectRing,
  expectWave,
  inkAlong,
  inkIn,
  inkOnScreen,
  inkRows,
  pngSize,
  rgbOf,
} from "./pixels.ts";
import type { InkLines, Rgb, Side } from "./pixels.ts";

/** Each of `lines` is a line of `tree`, each below the one before it. */
function inOrder(tree: string, lines: string[]): void {
  const held = tree.split("\n").map((line) => line.trim());
  let from = 0;
  for (const line of lines) {
    const at = held.indexOf(line, from);
    expect(at, `${line}, after line ${from}, in\n${tree}`).toBeGreaterThanOrEqual(0);
    from = at + 1;
  }
}

/**
 * Two workbooks compared in a *New Comparison*, as a user with the files
 * already on disk does it: the summary, the differences the tab opens on
 * (ADR-0012), and the difference cursor walked end to end with Alt+F5 and
 * Shift+Alt+F5.
 *
 * The pair is the corpus's `big-uneven-block`, which the engine keys on
 * `order_id`; every number and row here is copied from its recorded verdict,
 * `engine/tests/corpus/snapshots/big-uneven-block.key=order_id.json`, and none is
 * read back from the engine:
 *
 *     unchanged  A-1001, A-1002
 *     removed    A-1003
 *     changed    A-1004  price 45 → 47.5
 *     removed    A-1005
 *     changed    A-1006  qty 12 → 15
 *     removed    A-1007
 *     unchanged  A-1008, A-1009
 *     added      Z-7000
 */
const COUNTS: Counts = { changed: 2, added: 1, removed: 3 };

test("a comparison opens a date column fitted to its day, without the midnight", async ({
  window,
}) => {
  const { left, right } = await placeMidnightPair(window);
  await expectDayFitted(await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right)));
});

test("a comparison draws a number cell with its thousands grouped in both panes", async ({
  window,
}) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("897,987,987", { exact: true })).toHaveCount(2);
  // A whole number in a float column has no `.0`, as in the viewer (parity).
  await expect(grid.getByText("1,234,567", { exact: true })).toHaveCount(2);
});

/**
 * A search term without groups finds a grouped number on each side, and the
 * mark covers the digits it matched and the comma between them (ADR-0106).
 * `viewer.spec.ts` holds the same in the viewer (parity).
 */
test("a comparison's filter finds a grouped number without its groups and marks across the comma in both panes", async ({
  window,
}) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("897987");
  await filterBox.press("Enter");
  for (const side of ["left", "right"]) {
    const cell = grid.locator(`.pane.${side} .row .cell`).filter({ hasText: "897,987,987" });
    await expect(cell.locator("mark.matched")).toHaveText("897,987");
  }
});

test("comparison wraps long text to the same bounded row height in both panes", async ({
  window,
}) => {
  const { left, right } = await placeWrappedTextPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const fourLines = grid.getByText(WRAPPED_FOUR, { exact: true });
  const otherFourLines = grid.getByText("red\ngreen\nblue\nblack", { exact: true });
  const sevenLines = grid.getByText(WRAPPED_SEVEN, { exact: true });
  const otherSevenLines = grid.getByText("R1\nR2\nR3\nR4\nR5\nR6\nR7", { exact: true });
  const tail = grid.getByText("tail", { exact: true });
  const otherTail = grid.getByText("end", { exact: true });

  await expect(fourLines).toBeVisible();
  await expect(otherFourLines).toBeVisible();
  await expect(sevenLines).toBeVisible();
  await expect(otherSevenLines).toBeVisible();
  await expect(tail).toBeVisible();
  await expect(otherTail).toBeVisible();
  const expanded = (await fourLines.boundingBox())!.height;
  const capped = (await sevenLines.boundingBox())!;
  expect(expanded).toBeGreaterThan(22);
  expect(expanded).toBeLessThanOrEqual(72);
  expect(capped.height).toBe(expanded);
  expect((await otherFourLines.boundingBox())!.height).toBe(expanded);
  expect((await otherSevenLines.boundingBox())!.height).toBe(capped.height);
  expect((await tail.boundingBox())!.y).toBeGreaterThanOrEqual(capped.y + capped.height);
  expect((await otherTail.boundingBox())!.y).toBeGreaterThanOrEqual(capped.y + capped.height);
});

/**
 * A comparison's editor tab shows the Captain Grid mark as its icon, as a
 * viewer's does.
 */
test("a comparison's editor tab shows the Captain Grid mark", async ({ window }) => {
  const { left, right } = await placeWrappedTextPair(window);
  await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const tab = window.getByRole("tab", { name: `${left} ↔ ${right}`, selected: true });
  await expect.poll(() => tabIconOf(tab)).toMatch(/media\/tab\.svg/);
});

/**
 * A run opened beside a wrapped row: the run's rows go in under its marker, the
 * wrapped row below keeps its height and its row mark stands as tall as it,
 * and the last row, pushed down, is still drawn.
 */
test("opening a run beside a wrapped row keeps the rows below it drawn at their heights", async ({
  window,
}) => {
  const left = "wrapped-run-left.csv";
  const right = "wrapped-run-right.csv";
  writeFileSync(
    join(WORKSPACE, left),
    `id,description\n1,before\n2,same\n3,alike\n4,"${WRAPPED_FOUR}"\n5,tail\n`,
  );
  writeFileSync(
    join(WORKSPACE, right),
    `id,description\n1,after\n2,same\n3,alike\n4,"red\ngreen\nblue\nblack"\n5,end\n`,
  );
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  // The cell as the pane draws it, which is where its height is.
  const wrapped = grid.locator(".track .row .cell").filter({ hasText: "fourth" });
  await expect(wrapped).toBeVisible();
  const tall = (await wrapped.boundingBox())!.height;
  expect(tall).toBeGreaterThan(22);

  await runs(grid).getByRole("button", { name: "2 unchanged rows", exact: true }).click();
  await expect(grid.getByText("alike", { exact: true }).first()).toBeVisible();
  await expect(grid.getByText("tail", { exact: true })).toBeVisible();
  await expect(grid.getByText("end", { exact: true })).toBeVisible();
  const row = (await wrapped.boundingBox())!;
  expect(row.height).toBe(tall);
  expect((await grid.getByText("tail", { exact: true }).boundingBox())!.y).toBeGreaterThanOrEqual(
    row.y + row.height,
  );
  // The row mark of the wrapped row: the row number drawn level with it.
  const marks = await Promise.all(
    (await grid.locator(".numbers .row").all()).map(async (mark) => (await mark.boundingBox())!),
  );
  const level = marks.find((mark) => Math.abs(mark.y - row.y) < 1);
  expect(level?.height).toBe(tall);
});

/**
 * A changed cell's ring is on the grid lines (ADR-0025, "one line on each
 * edge"). Two changed cells that touch share one 1px line. No ring is open on
 * a side, also at the header, at a collapsed run's bar, at a pane's edge and
 * at the pinned seam. The test counts the pixels in the changed ink across
 * each side of each ring. It counts again after the rows are drawn from the
 * bottom up, with a column pinned, and with a column selected.
 *
 *     id  a    b    c
 *     1   ≠    ≠         a block of 2×2, under the header
 *     2   ≠    ≠
 *     3–5                one collapsed run
 *     6        ≠         alone, under the run's bar
 *     7             ≠    touching row 6's b at a corner only
 *     8…  ≠              one under the other, to the end
 */
test("changed cells share one line on each edge, and every ring is closed", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const file = (side: string): string => {
    const rows = ["id,a,b,c", `1,${side}1a,${side}1b,same`, `2,${side}2a,${side}2b,same`];
    rows.push("3,same,same,same", "4,same,same,same", "5,same,same,same");
    rows.push(`6,same,${side}6b,same`, `7,same,same,${side}7c`);
    for (let row = 8; row <= 80; row += 1) {
      rows.push(`${row},${side}${row}a,same,same`);
    }
    return `${rows.join("\n")}\n`;
  };
  writeFileSync(join(WORKSPACE, "rings-left.csv"), file("L"));
  writeFileSync(join(WORKSPACE, "rings-right.csv"), file("R"));
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(
    window,
    join(WORKSPACE, "rings-left.csv"),
    join(WORKSPACE, "rings-right.csv"),
  );
  await differencesOnly(grid);
  // The switch's card closed, so it covers no cell.
  await window.keyboard.press("Escape");
  await expect(grid.getByRole("tooltip")).toBeHidden();
  const cell = (value: string): Locator =>
    grid.locator(".row .cell.diffcell").filter({ hasText: new RegExp(`^${value}$`) });
  await expect(cell("R1a")).toBeVisible();
  await expect(
    runs(grid).getByRole("button", { name: "3 unchanged rows", exact: true }),
  ).toBeVisible();
  // Each side rings its changed cells in its own ink (ADR-0086).
  const inkOf = async (value: string): Promise<Rgb> =>
    rgbOf(await cell(value).evaluate((element) => getComputedStyle(element).borderRightColor));
  const inks: Record<string, Rgb> = { L: await inkOf("L1a"), R: await inkOf("R1a") };
  const ringsClosed = async (): Promise<void> => {
    // Off the grid, so no cell is shaded under the pointer.
    await window.mouse.move(0, 0);
    for (const side of ["L", "R"]) {
      for (const value of ["1a", "1b", "2a", "2b", "6b", "7c", "8a", "9a"]) {
        await expectRing(window, cell(`${side}${value}`), inks[side]!, `${side}${value}`);
      }
    }
  };
  await ringsClosed();

  // Down to the end and back. The rows at the top are drawn again, now after
  // the rows under them.
  const body = await box(cell("R8a"));
  await window.mouse.move(body.x + 20, body.y + 10);
  await expect(async () => {
    await window.mouse.wheel(0, 1_000);
    await expect(cell("R1a")).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await expect(async () => {
    await window.mouse.wheel(0, -1_000);
    await expect(cell("R1a")).toBeVisible({ timeout: 500 });
  }).toPass();
  await ringsClosed();

  // Pinned, a is at the pane's edge and before the seam, and b is after it.
  await header(grid, "a").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin a" }).click();
  await expect(header(grid, "a").getByRole("button", { name: "Unpin a" })).toBeVisible();
  await ringsClosed();

  // Selected, b has the selection's 2px edges inside its rings.
  await header(grid, "b").click();
  await expect(cell("R1b")).toHaveClass(/\bpicked\b/);
  await ringsClosed();
});

/**
 * A comparison pane's selection, its active cell's ring, the [[difference
 * cursor]] and the [[difference map]]'s pointed band are in the mark colour
 * (ADR-0112), as a viewer's are: the theme's focus colour, grey for a green
 * one, white in high contrast, each in place as the theme changes. A changed
 * cell in the selection keeps its own fill.
 */
test("a comparison's selection and difference cursor take the mark colour of each theme", async ({
  window,
}) => {
  const left = join(WORKSPACE, "mark-left.csv");
  const right = join(WORKSPACE, "mark-right.csv");
  writeFileSync(left, "id,name,city\n1,Leeds,a\n2,York,b\n3,Hull,c\n");
  writeFileSync(right, "id,name,city\n1,Leeds,a\n2,York,b\n3,Hull,d\n");
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, left, right);
  const cell = (side: "left" | "right", value: string): Locator =>
    grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({ hasText: value });
  await rowIs(grid, "d", "changed");
  // The cursor on Hull's row, the only changed one.
  await press(window, "Alt+F5");
  const cursor = grid.getByTestId("difference-cursor");
  await expect(cursor).toBeVisible();
  const changedFill = await cell("right", /^d$/).evaluate((at) => getComputedStyle(at).backgroundColor);
  await expectSelectionInMarkColour(window, cell("left", /^Leeds$/), cell("left", /^b$/), [
    [cursor, "outline-color"],
    [grid.locator(".mapbox.pointedbox"), "outline-color"],
  ]);

  // A changed cell in a block keeps its fill: no tint is laid over it.
  await cell("right", /^Leeds$/).click();
  await cell("right", /^d$/).click({ modifiers: ["Shift"] });
  // Off the grid, inside the tab: a move out of the webview is not always heard.
  await grid.locator(".paths").hover();
  await expect(cell("right", /^d$/)).toHaveClass(/\binblock\b/);
  await expect(cell("right", /^d$/)).toHaveCSS("background-color", changedFill);
  const shadow = await cell("right", /^d$/).evaluate((at) => getComputedStyle(at).boxShadow);
  const fills = [...shadow.matchAll(/((?:rgba?|color)\([^)]*\)) 0px 0px 0px \d{3,}px inset/g)];
  expect(
    fills.every(([, colour]) => /^rgba\(0, 0, 0, 0\)$|\/ 0\)$/.test(colour!)),
    `no tint over the changed cell in ${shadow}`,
  ).toBe(true);
});

/**
 * The other pane marks the paired column of the active cell (ADR-0112): the
 * column in the same [[column slot]], with the other file's spelling of its
 * name, by a 1px line of the mark colour and no tint. It follows a click and
 * an arrow in either pane, and a column only one file has puts no mark in the
 * other pane. The gutter's bar is only in the pane with the active cell; the
 * band is in both, but not over an orphan row or a missing side. A changed
 * row's number keeps its fill and ink when it is the active row. In high
 * contrast the paired header has a 1px solid inner box.
 */
test("the other pane marks the paired column of the active cell", async ({ window }) => {
  const left = join(WORKSPACE, "paired-left.csv");
  const right = join(WORKSPACE, "paired-right.csv");
  writeFileSync(left, "id,City,name,gone\n1,Leeds,a,g1\n2,York,b,g2\n3,Hull,c,g3\n4,Bath,d,g4\n");
  writeFileSync(right, "id,city,name,new\n1,Leeds,a,n1\n2,York,bb,n2\n4,Bath,d,n4\n5,Ely,e,n5\n");
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, left, right);
  await viewLit(grid, "All");
  const cell = (side: "left" | "right", value: string): Locator =>
    grid
      .locator(`.pane.${side} .row .cell:not(.rownumber)`)
      .filter({ hasText: new RegExp(`^${value}$`) });
  const bars = (side: "left" | "right"): Locator =>
    grid.locator(`.pane.${side} .numbers .row.placemark`);
  await expect(cell("right", "Ely")).toBeVisible();

  // A click in the left pane: the right pane marks its own spelling of the column.
  await cell("left", "Leeds").click();
  await expectPairedHeaders(grid, "right", ["city"]);
  await expectPairedHeaders(grid, "left", []);
  await expect(bars("left")).toHaveCount(1);
  await expect(bars("right")).toHaveCount(0);
  await expect.poll(() => bandShows(cell("left", "a")), "the band on the left").toBe(true);
  await expect.poll(() => bandShows(cell("right", "a")), "the band on the right").toBe(true);

  // An arrow moves the paired mark; a column only the left file has marks nothing on the right.
  // The column only the right file has is drawn after `name`, hatched on the left.
  await window.keyboard.press("ArrowRight");
  await expectPairedHeaders(grid, "right", ["name"]);
  await window.keyboard.press("ArrowRight");
  await expectPairedHeaders(grid, "right", ["new"]);
  await window.keyboard.press("ArrowRight");
  await expect(grid.locator(".pane.left .headers .cell.placemark .name")).toHaveText(["gone"]);
  await expectPairedHeaders(grid, "right", []);

  // A click in the right pane marks the left; a column only the right file has marks nothing.
  await cell("right", "n4").click();
  await expectPairedHeaders(grid, "left", []);
  await expect(bars("right")).toHaveCount(1);
  await expect(bars("left")).toHaveCount(0);
  await cell("right", "Bath").click();
  await expectPairedHeaders(grid, "left", ["City"]);
  await expectPairedHeaders(grid, "right", []);

  // A changed row's number keeps its changed fill and ink when it is the active row.
  const number = await numberBeside(grid, cell("right", "bb"));
  const look = (): Promise<string[]> =>
    number.evaluate((at) => {
      const drawn = getComputedStyle(at);
      return [drawn.backgroundColor, drawn.color];
    });
  const resting = await look();
  await cell("right", "bb").click();
  await expect(bars("right")).toHaveCount(1);
  expect(await look(), "the changed row's number").toEqual(resting);

  // No band over an orphan row, or over the missing side across from it.
  await cell("left", "Hull").click();
  await expect(grid.locator(".pane.left .track .row.banded")).toHaveCount(1);
  await expect(grid.locator(".pane.right .track .row.banded")).toHaveCount(1);
  expect(await bandShows(cell("left", "c")), "the orphan row").toBe(false);
  const missing = grid.locator(".pane.right .track .row.banded .cell").first();
  expect(await bandShows(missing), "the missing side").toBe(false);

  await cell("left", "York").click();
  await expectPairedHeaderInHighContrast(grid.locator(".pane.right .headers .cell.paired"));
});

/**
 * An [[unimportant difference]] is marked with a wavy underline in --minor, not
 * a solid line: a box says "changed" and a wave says "unimportant", so a reader
 * who cannot tell red from green tells them apart by shape (ADR-0086). The wave
 * belongs to the cell, so it runs the cell's full width, and an empty cell
 * against a missing one has it too. The grid selection and the difference
 * cursor do not cover it, and a changed row's tint is under it. The test counts
 * the pixels in --minor along each cell's bottom, in the dark, light and
 * high-contrast themes.
 */
test("an unimportant cell draws a wavy underline across its full width, in every theme", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = join(WORKSPACE, "wave-left.csv");
  const right = join(WORKSPACE, "wave-right.csv");
  writeFileSync(left, "id,name,note,city\n1,Leeds,x,a\n2,York,,b\n3,Hull,z,c\n");
  // Row 3 is a changed row, as its city changed, and its name is padded.
  writeFileSync(right, 'id,name,note,city\n1,Leeds ,x,a\n2,York,"",b\n3,Hull ,z,d\n');
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, left, right);
  const padded = (side: "left" | "right"): Locator =>
    grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({ hasText: /^Leeds ?$/ });
  const tinted = (side: "left" | "right"): Locator =>
    grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({ hasText: /^Hull ?$/ });
  // Row 2's note: missing on the left, empty on the right.
  const blank = (side: "left" | "right"): Locator =>
    grid
      .locator(`.pane.${side} .row`)
      .filter({ hasText: "York" })
      .locator(".cell:not(.rownumber)")
      .nth(2);
  await expect(padded("right")).toBeVisible();
  await expect(blank("left")).toHaveText("");
  await expect(blank("right")).toHaveText("");
  await rowIs(grid, "d", "changed");
  const waved = async (what: string, cell: Locator): Promise<void> => {
    await expectWave(window, cell, await inkOnScreen(window, cell, "var(--minor)"), what, 0.9);
    const shadow = await cell.evaluate((element) => getComputedStyle(element).boxShadow);
    expect(shadow, `${what}: no solid line inset at the bottom`).not.toContain(
      await tokenInk(cell, "--minor"),
    );
  };
  const allWaved = async (theme: string): Promise<void> => {
    // Off the grid, so no cell is shaded under the pointer.
    await window.mouse.move(0, 0);
    for (const side of ["left", "right"] as const) {
      await waved(`${theme}, ${side}, a padded value`, padded(side));
      await waved(`${theme}, ${side}, an empty cell against a missing one`, blank(side));
      await waved(`${theme}, ${side}, in a changed row`, tinted(side));
    }
  };
  await allWaved("dark");

  // Selected, the cell is ringed and greyed, and the wave is over both.
  await padded("left").click();
  await expect(padded("left")).toHaveClass(/\bringed\b/);
  await window.mouse.move(0, 0);
  await waved("dark, selected", padded("left"));
  await window.keyboard.press("Escape");

  // The difference cursor's outline is round the changed row, and the wave is
  // inside it.
  // Row 3 is the only changed row, so one press of the cursor goes to it.
  await press(window, "Alt+F5");
  const cursor = grid.getByTestId("difference-cursor");
  await expect(async () => {
    expect(Math.abs((await box(cursor)).y - (await box(tinted("left"))).y)).toBeLessThanOrEqual(1);
  }, "the cursor is on Hull's row").toPass({ timeout: 10_000 * PACE });
  await window.mouse.move(0, 0);
  for (const side of ["left", "right"] as const) {
    await waved(`dark, ${side}, under the difference cursor`, tinted(side));
  }

  try {
    userSettings({ "workbench.colorTheme": "Default Light Modern" });
    await expect
      .poll(() => grid.locator("body").evaluate((body) => body.classList.contains("vscode-light")))
      .toBe(true);
    await allWaved("light");
    userSettings({ "workbench.colorTheme": "Default High Contrast" });
    await expect
      .poll(() =>
        grid.locator("body").evaluate((body) => body.classList.contains("vscode-high-contrast")),
      )
      .toBe(true);
    await allWaved("high contrast");
  } finally {
    userSettings();
  }
});

/**
 * In a high-contrast theme, each boxed mark is drawn on the grid lines, as a
 * changed cell's ring is (ADR-0025, "one line on each edge"). Where two marks
 * share an edge, the stronger one is drawn: the ring, then the orphan's solid
 * line, then the changed row's dashed line, then the grid line. The test
 * counts the lines in each ink along each shared edge, in two comparisons.
 * Then it pins the one-sided column and counts the lines along each side of
 * its cell.
 *
 *     id  a    b             id  a    b    c (right only)
 *     1                      1                  every row changed,
 *     2   ≠        changed   2        ≠         by its c
 *     3            removed   3
 *     4            removed
 *     5        ≠   changed
 *     6
 *     7   ≠        changed
 *     8
 */
test("in a high-contrast theme, marks that touch share one line, and the stronger one is drawn", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const write = (name: string, lines: string[]): string => {
    const path = join(WORKSPACE, name);
    writeFileSync(path, `${lines.join("\n")}\n`);
    return path;
  };
  const rows = (side: string, ids: number[]): string[] => [
    "id,a,b",
    ...ids.map((id) => {
      const a = id === 2 || id === 7 ? `${side}${id}a` : `${id}a`;
      const b = id === 5 ? `${side}${id}b` : `${id}b`;
      return `${id},${a},${b}`;
    }),
  ];
  const rowsLeft = write("marks-left.csv", rows("L", [1, 2, 3, 4, 5, 6, 7, 8]));
  const rowsRight = write("marks-right.csv", rows("R", [1, 2, 5, 6, 7, 8]));
  const columnLeft = write("column-left.csv", ["id,a,b", "1,1a,1b", "2,2a,L2b", "3,3a,3b"]);
  const columnRight = write("column-right.csv", [
    "id,a,b,c",
    "1,1a,1b,1c",
    "2,2a,R2b,2c",
    "3,3a,3b,3c",
  ]);
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, rowsLeft, rowsRight);
  await viewLit(grid, "All");
  userSettings({ "workbench.colorTheme": "Default High Contrast" });
  try {
    const cell = (side: "left" | "right", value: string): Locator =>
      grid
        .locator(`.pane.${side} .row .cell:not(.rownumber)`)
        .filter({ hasText: new RegExp(`^${value}$`) });
    await expect(cell("left", "8a")).toBeVisible();
    await expect
      .poll(() =>
        cell("left", "8a").evaluate(() => document.body.classList.contains("vscode-high-contrast")),
      )
      .toBe(true);
    const inkOf = (css: string): Promise<Rgb> => inkOnScreen(window, cell("left", "1a"), css);
    const inks = {
      changed: await inkOf("var(--changed-ink)"),
      removed: await inkOf("var(--removed-ink)"),
      added: await inkOf("var(--added-ink)"),
      grid: await inkOf("var(--vscode-editorWidget-border)"),
    };
    // Off the grid, so no cell is shaded under the pointer, and any card
    // closed, so it covers no cell.
    await window.mouse.move(0, 0);
    await window.keyboard.press("Escape");
    await expect(grid.getByRole("tooltip")).toBeHidden();
    const along = (at: Locator, side: Side, ink: keyof typeof inks): Promise<InkLines> =>
      inkAlong(window, at, side, inks[ink]);
    const oneLine = { solid: 1, touched: 1 };

    // Two removed rows: one line between them, and their ends on the pane's edge.
    expect(await along(cell("left", "3a"), "bottom", "removed"), "between rows 3 and 4").toEqual(
      oneLine,
    );
    expect(await along(cell("left", "3"), "left", "removed"), "at the pane's edge").toEqual(
      oneLine,
    );
    // A changed cell next to a removed row: the ring, not the orphan's line.
    expect(await along(cell("left", "3a"), "top", "changed"), "under L2a").toEqual(oneLine);
    expect((await along(cell("left", "3a"), "top", "removed")).touched, "under L2a").toBe(0);
    expect(await along(cell("left", "4b"), "bottom", "changed"), "over L5b").toEqual(oneLine);
    expect((await along(cell("left", "4b"), "bottom", "removed")).touched, "over L5b").toBe(0);
    // A changed row next to a removed row: the orphan's line, not the dashed one.
    expect(await along(cell("left", "3b"), "top", "removed"), "under row 2").toEqual(oneLine);
    expect((await along(cell("left", "3b"), "top", "changed")).touched, "under row 2").toBe(0);
    expect(await along(cell("left", "4a"), "bottom", "removed"), "over row 5").toEqual(oneLine);
    expect((await along(cell("left", "4a"), "bottom", "changed")).touched, "over row 5").toBe(0);
    // A changed row next to a plain row: the dashed line, on the grid line.
    for (const side of ["top", "bottom"] as const) {
      expect((await along(cell("left", "7b"), side, "changed")).touched, `row 7's ${side}`).toBe(1);
      expect((await along(cell("left", "7b"), side, "grid")).solid, `row 7's ${side}`).toBe(0);
    }
    // The row marks (ADR-0096): no fill, a box in the changed colour, dashed
    // for a changed row and solid for a removed one.
    const box = async (value: string): Promise<{ fill: string; style: string; ink: string }> =>
      (await numberBeside(grid, cell("left", value))).evaluate((number) => {
        const line = getComputedStyle(number.closest(".row")!, "::after");
        return {
          fill: getComputedStyle(number).backgroundColor,
          style: line.borderTopStyle,
          ink: line.borderTopColor,
        };
      });
    const changedInk = await tokenInk(cell("left", "1a"), "--changed-ink");
    expect(await box("7b"), "row 7's number").toEqual({
      fill: UNLIT,
      style: "dashed",
      ink: changedInk,
    });
    expect(await box("3a"), "row 3's number").toEqual({
      fill: UNLIT,
      style: "solid",
      ink: changedInk,
    });
    // A changed character stays turned over in the contrast border, not bold (ADR-0110).
    const turned = cell("left", "L2a").locator(".edit");
    await expect(turned).toHaveText("L");
    await expect(cell("left", "L2a").locator(".gap"), "no gap mark in a cell").toHaveCount(0);
    await expect(turned).toHaveCSS("background-color", changedInk);
    await expect(turned).toHaveCSS("-webkit-text-stroke-width", "0px");

    await runCommand(window, "View: Close Editor");
    const column = await compareFiles(window, columnLeft, columnRight);
    const added = (value: string): Locator =>
      column.locator(".pane.right .row .cell").filter({ hasText: new RegExp(`^${value}$`) });
    await expect(added("3c")).toBeVisible();
    await window.mouse.move(0, 0);
    // The added column: one line between its cells, down the column, over the
    // changed rows' dashed lines.
    for (const value of ["1c", "2c"]) {
      expect(await along(added(value), "bottom", "added"), `under ${value}`).toEqual(oneLine);
      expect((await along(added(value), "bottom", "changed")).touched, `under ${value}`).toBe(0);
    }
    // A changed cell beside the added column: the ring.
    expect(await along(added("2c"), "left", "changed"), "beside R2b").toEqual(oneLine);
    expect((await along(added("2c"), "left", "added")).touched, "beside R2b").toBe(0);

    // Pinned, the added column is at the pane's edge and before the seam: each
    // side is still one line. Under the header, the header's cell is boxed on
    // its own, as a row is beside a collapsed run's bar.
    await header(column, "c").getByRole("button", { name: "⋮" }).click();
    await column.getByRole("menuitem", { name: "Pin c" }).click();
    await expect(header(column, "c").getByRole("button", { name: "Unpin c" })).toBeVisible();
    await window.mouse.move(0, 0);
    for (const side of ["right", "bottom", "left"] as const) {
      expect(await along(added("1c"), side, "added"), `1c's ${side}, pinned`).toEqual(oneLine);
    }
  } finally {
    userSettings();
  }
});

/** What a filled path field says while it has the focus. */
const PATH_HINT = "Enter to compare · Esc to cancel";

/** The unchanged rows, by a value only each one holds. */
const UNCHANGED = ["Acme Metals", "Borel Ltd", "Harrow Textiles", "Iver Chemical"];

/**
 * A difference the cursor lands on: the row, by its `order_id`, and the column
 * the cursor brings into view there, with what that cell holds on each side
 * that has the row. That is the column that differs, or, on a row only one file
 * has, the first (`revealColumn`).
 */
type Landing = { row: string; column: string; left?: string; right?: string };

/** Every difference, top to bottom, in the order the cursor walks them. */
const DIFFERENCES: Landing[] = [
  { row: "A-1003", column: "order_id", left: "A-1003" },
  { row: "A-1004", column: "price", left: "45", right: "47.5" },
  { row: "A-1005", column: "order_id", left: "A-1005" },
  { row: "A-1006", column: "qty", left: "12", right: "15" },
  { row: "A-1007", column: "order_id", left: "A-1007" },
  { row: "Z-7000", column: "order_id", right: "Z-7000" },
];
const FIRST = 0;
const LAST = DIFFERENCES.length - 1;

/**
 * Narrow enough that `price` is cut off at each pane's edge, so the cursor has
 * to slide the panes sideways to show a difference there. A pane narrower than `price` itself is widened to fit it
 * (`roomFor`).
 */
const WIDTH = 560;

test("two workbooks compare, show their differences, and the cursor walks them", async ({
  app,
  window,
}) => {
  await resize(app, window, WIDTH);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await roomFor(app, window, grid, "price");

  // The differences: changed, added and removed on, unchanged off, every
  // unchanged row left out, and the two runs of them collapsed in their place.
  await differencesOnly(grid);
  for (const value of UNCHANGED) {
    await expect(grid.getByText(value, { exact: true })).toHaveCount(0);
  }
  await expect(
    runs(grid).getByRole("button", { name: "2 unchanged rows", exact: true, expanded: false }),
  ).toHaveCount(2);

  const cursor = grid.getByTestId("difference-cursor");
  await expect(cursor).toBeHidden();
  // Cut off at the side until the cursor comes to it.
  await expect(grid.getByText("47.5", { exact: true })).not.toBeInViewport({ ratio: 1 });
  const next = (): Promise<void> => press(window, "Alt+F5");
  const previous = (): Promise<void> => press(window, "Shift+Alt+F5");

  // Down to the first, and Shift+Alt+F5 there goes nowhere: the next press
  // down lands on the second, where a cursor wrapped round to the last would
  // have stopped.
  await next();
  await landedOn(grid, DIFFERENCES[FIRST]);
  await previous();
  await next();
  await landedOn(grid, DIFFERENCES[FIRST + 1]);

  // Down through the rest, across the run of unchanged rows before the added
  // one, and Alt+F5 at the last goes nowhere either: the press back up lands
  // on the one before it, where a cursor wrapped round to the first would have
  // stopped.
  for (let at = FIRST + 2; at <= LAST; at++) {
    await next();
    await landedOn(grid, DIFFERENCES[at]);
  }
  await next();
  await previous();
  await landedOn(grid, DIFFERENCES[LAST - 1]);

  // And back up, one at a time.
  for (let at = LAST - 2; at >= FIRST; at--) {
    await previous();
    await landedOn(grid, DIFFERENCES[at]);
  }
});

test("a tab of the status switch shows its state by its border, fill and ink, and its card says what it shows", async ({
  front,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, { ...COUNTS, unchanged: UNCHANGED.length });
  const all = statusTab(grid, "All");
  const differences = statusTab(grid, "Differences");
  const card = grid.getByRole("tooltip");
  const ink = (tab: Locator) =>
    tab.evaluate((at) => [
      getComputedStyle(at).color,
      getComputedStyle(at.querySelector(".n")!).color,
    ]);

  // Lit: the ink border, the 16% ink fill and the bar's ink (ADR-0101), on the
  // word and on the count. No colour (ADR-0095).
  await viewLit(grid, "All");
  await expectBarLook(grid, all, true);
  await expectBarLook(grid, differences, false);
  await expectLitFocusRing(all);
  const full = await tokenInk(grid.locator("body"), "--vscode-foreground");
  expect(await ink(all)).toEqual([full, full]);
  await all.hover();
  await expect(card.getByText("All 10 rows", { exact: true })).toBeVisible();
  await expect(
    card.getByText("Shows each row of the two files: the differences and the unchanged rows.", {
      exact: true,
    }),
  ).toBeVisible();
  await differences.hover();
  await expect(card.getByText("6 differences", { exact: true })).toBeVisible();
  await expect(
    card.getByText("Rows that are changed, added or removed.", { exact: true }),
  ).toBeVisible();
  await expect(
    card.getByText("Shows only these rows. The unchanged rows collapse into runs.", {
      exact: true,
    }),
  ).toBeVisible();

  // Pressed, Differences is lit and All is not, at the faint ink.
  await differences.click();
  await viewLit(grid, "Differences");
  await expect(differences).toBeFocused();
  // The pointer is moved off: a tab that is not lit takes the hover fill under it.
  await grid.locator(".paths").hover();
  await expectBarLook(grid, differences, true);
  await expectBarLook(grid, all, false);
  const faint = await tokenInk(grid.locator("body"), "--ink-faint");
  expect(await ink(all)).toEqual([faint, faint]);
  // Esc shuts the card.
  await differences.hover();
  await expect(card.getByText("6 differences", { exact: true })).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(card).toBeHidden();
});

/**
 * The status switch is one frame with two tabs, *All* and *Differences*, then
 * a hairline and the kinds button (▾). Each tab is a 24px target that shows
 * its word and its short count, and its name and its card say the exact count
 * (ADR-0108). A count from 10,000 is short.
 */
test("the status switch is one framed row of two 24px tabs, each its word and its count", async ({
  window,
}) => {
  const left = "row-of-switches-left.csv";
  const right = "row-of-switches-right.csv";
  // 2 changed, 1 added, 0 removed and 10,268 unchanged rows. One value in
  // every row, so the id is the key.
  writeFileSync(
    join(WORKSPACE, left),
    longCsv(10_270, () => "x"),
  );
  writeFileSync(
    join(WORKSPACE, right),
    longCsv(10_271, (id) => (id <= 2 ? "y" : "x")),
  );
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const all = statusTab(grid, "All");
  await expect(all).toHaveAccessibleName("All 10,271 rows");

  const row = await grid.locator(".bar .statusswitch").evaluate((frame) =>
    [...frame.children].map((part) => {
      const box = part.getBoundingClientRect();
      return {
        is: part.getAttribute("aria-label"),
        text: (part as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
        top: Math.round(box.top),
        height: box.height,
      };
    }),
  );
  // The two tabs, then a hairline and the kinds button (▾), its glyph alone,
  // then the difference arrows' group, which stands the frame's full height.
  expect(row.map(({ is }) => is)).toEqual([
    "All 10,271 rows",
    "3 differences",
    null,
    "Kinds of difference",
    "Step through differences",
  ]);
  expect(row.map(({ text }) => text)).toEqual(["All 10.2K", "Differences 3", "", "", ""]);
  for (const { is, height, top } of row.filter(
    ({ is }) => is !== null && is !== "Step through differences",
  )) {
    expect(height, `${is}`).toBeGreaterThanOrEqual(24);
    expect(top, `${is} on the row's line`).toBe(row[0]!.top);
  }

  // The card's heading gives the exact count. The bar is built again while
  // the long file settles, which closes its cards, so the pointer goes again.
  const card = grid.getByRole("tooltip");
  await expect(async () => {
    await grid.locator(".paths").hover();
    await all.hover();
    await expect(card.getByText("All 10,271 rows", { exact: true })).toBeVisible({
      timeout: 5_000,
    });
  }).toPass();
});

/**
 * In a high-contrast theme, dark or light, a lit tab of the status switch and
 * the lit page tab have a 1px inset outline and no fill. A tab that is not lit
 * has no outline, a dashed one under the pointer, and the focus ring when it
 * has the keyboard focus, also under the pointer. On the Columns page and under
 * a filter, the status switch stands aside: the tab that was lit loses its
 * outline (CONTEXT.md, *Status switch*). `viewer.spec.ts` checks the viewer's page tab (parity).
 */
test("in a high-contrast theme a lit tab of the status switch and the lit page tab are outlined, and an off one is not", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, { ...COUNTS, unchanged: UNCHANGED.length });
  await differencesOnly(grid);
  for (const theme of ["Default High Contrast", "Default High Contrast Light"] as const) {
    await expectHighContrastTabs(grid, theme, {
      lit: [statusTab(grid, "Differences"), pageTab(grid, "Rows")],
      off: [statusTab(grid, "All"), pageTab(grid, "Columns")],
    });
  }

  // On the Columns page the status switch stands aside: neither tab has an outline.
  await pickPage(window, grid, "Columns");
  await standsAside(grid);
  await expectHighContrastTabs(grid, "Default High Contrast", {
    lit: [pageTab(grid, "Columns")],
    off: [pageTab(grid, "Rows")],
    inert: [statusTab(grid, "All"), statusTab(grid, "Differences")],
  });
  await pickPage(window, grid, "Rows");

  // A filter in force fades the two tabs to 0.6, and they stand aside: the one
  // that was lit and the one that was not have no outline, and none under the
  // pointer, since they take no press.
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await standsAside(grid);
  await expectHighContrastTabs(grid, "Default High Contrast", {
    lit: [pageTab(grid, "Rows")],
    off: [pageTab(grid, "Columns")],
    inert: [statusTab(grid, "All"), statusTab(grid, "Differences")],
  });
});

test("All shows the whole file, and Differences again the differences", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, { ...COUNTS, unchanged: UNCHANGED.length });
  await differencesOnly(grid);
  const all = statusTab(grid, "All");

  await all.click();
  await viewLit(grid, "All");
  await expect(all).toBeFocused();
  for (const value of UNCHANGED) {
    await expect(grid.getByText(value, { exact: true }).first()).toBeVisible();
  }
  await expect(grid.getByRole("button", { name: /rows?(:.*)?$/, expanded: false })).toHaveCount(0);

  await statusTab(grid, "Differences").click();
  await viewLit(grid, "Differences");
  for (const value of UNCHANGED) {
    await expect(grid.getByText(value, { exact: true })).toHaveCount(0);
  }
});

/**
 * The kinds button (▾) opens the kinds menu under the left edge of
 * *Differences*: a line for each [[kind]], with its tick, its word, its exact
 * count and what it is, then the unchanged count on a line with no box. A
 * tick while *All* is lit moves the view to *Differences*, and the menu stays
 * open. Escape closes it and gives the focus back to the ▾; a click outside
 * closes it too (ADR-0108).
 */
test("the ▾ opens the kinds menu under Differences, which stays open after a tick and closes with Escape or a click outside", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, { ...COUNTS, unchanged: UNCHANGED.length });
  const kinds = kindsButton(grid);
  const menu = kindsMenu(grid);
  const card = grid.getByRole("tooltip");
  await expect(kinds).toHaveAttribute("aria-haspopup", "menu");
  await expect(kinds).toHaveAttribute("aria-expanded", "false");
  const [size, tabHeight] = [await box(kinds), await box(statusTab(grid, "All"))];
  expect([size.width, size.height]).toEqual([24, tabHeight.height]);
  // The bar is built again while the comparison settles, which closes its
  // cards, so the pointer goes again.
  await expect(async () => {
    await grid.locator(".paths").hover();
    await kinds.hover();
    await expect(card.getByText("Kinds of difference", { exact: true })).toBeVisible({
      timeout: 5_000,
    });
  }).toPass();
  await expect(
    card.getByText("Choose which differences the grid shows: changed, added, removed.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(card.getByText("Now: all the kinds.", { exact: true })).toBeVisible();

  await kinds.click();
  await expect(menu).toBeVisible();
  await expect(kinds).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByText("Differences to show", { exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitemcheckbox")).toHaveCount(3);
  for (const [word, count, says] of [
    ["Changed", "2", "a cell is different"],
    ["Added", "1", "only in the right file"],
    ["Removed", "3", "only in the left file"],
  ] as const) {
    const line = kindLine(grid, word);
    await expect(line).toHaveAttribute("aria-checked", "true");
    await expect(line).toHaveAccessibleName(`${word} ${count} ${says}`);
  }
  // The unchanged rows: a line with no box, no focus and no press.
  const unchanged = menu.locator(".kindline.unchanged");
  await expect(unchanged).toHaveText(/^Unchanged\s*4\s*the same in the two files; under All$/);
  await expect(unchanged.locator(".box")).toHaveCount(0);
  await expect(unchanged).not.toHaveAttribute("tabindex");
  // Under the left edge of the Differences tab.
  const [tab, opened] = [await box(statusTab(grid, "Differences")), await box(menu)];
  expect(Math.abs(opened.x - tab.x)).toBeLessThanOrEqual(1);
  expect(opened.y).toBeGreaterThanOrEqual(tab.y + tab.height);

  // A tick while All is lit moves the view to Differences, and the menu stays open.
  await viewLit(grid, "All");
  await kindLine(grid, "Added").click();
  await expect(kindLine(grid, "Added")).toHaveAttribute("aria-checked", "false");
  await viewLit(grid, "Differences");
  await expect(menu).toBeVisible();
  await kindLine(grid, "Added").click();
  await expect(kindLine(grid, "Added")).toHaveAttribute("aria-checked", "true");
  await expect(menu).toBeVisible();

  // Escape closes it and gives the focus back to the ▾.
  await window.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(kinds).toBeFocused();
  await expect(kinds).toHaveAttribute("aria-expanded", "false");

  // A click outside closes it, and a second click on the ▾ does too.
  await kinds.click();
  await grid.locator(".foot").click();
  await grid.locator(".paths").click();
  await expect(menu).toBeHidden();
  await kinds.click();
  await expect(menu).toBeVisible();
  await kinds.click();
  await expect(menu).toBeHidden();
});

/**
 * The kinds menu by keys: Enter, Space or ↓ on the ▾ opens it with the focus
 * on the first line, ↑ and ↓ move between the three kind lines, Enter or Space
 * ticks. The Tab order is *All*, *Differences*, ▾, and the ▾ has the focus
 * ring only for keyboard focus (ADR-0108).
 */
test("the kinds menu works by keys, and the Tab order is All, Differences, ▾", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const kinds = kindsButton(grid);
  const menu = kindsMenu(grid);

  await statusTab(grid, "All").focus();
  await window.keyboard.press("Tab");
  await expect(statusTab(grid, "Differences")).toBeFocused();
  await window.keyboard.press("Tab");
  await expect(kinds).toBeFocused();
  expect(await hasFocusRing(kinds)).toBe(true);

  await window.keyboard.press("ArrowDown");
  await expect(menu).toBeVisible();
  await expect(kindLine(grid, "Changed")).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(kindLine(grid, "Added")).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(kindLine(grid, "Removed")).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(kindLine(grid, "Changed")).toBeFocused();
  await window.keyboard.press("ArrowUp");
  await expect(kindLine(grid, "Removed")).toBeFocused();
  await window.keyboard.press("Space");
  await expect(kindLine(grid, "Removed")).toHaveAttribute("aria-checked", "false");
  await expect(kindLine(grid, "Removed")).toBeFocused();
  await window.keyboard.press("Enter");
  await expect(kindLine(grid, "Removed")).toHaveAttribute("aria-checked", "true");
  await expect(menu).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(kinds).toBeFocused();

  for (const key of ["Enter", "Space"]) {
    await window.keyboard.press(key);
    await expect(menu).toBeVisible();
    await expect(kindLine(grid, "Changed")).toBeFocused();
    await window.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  }

  // A click opens it with no line chosen, and the focus that Escape gives back has no ring.
  await kinds.click();
  await expect(menu).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(kinds).toBeFocused();
  expect(await hasFocusRing(kinds)).toBe(false);
});

/**
 * A kind unticked: *Differences* shows the other kinds, and its rows collapse
 * with the unchanged rows into runs that say what they hold. The tab reads *N
 * of M* and the ▾ has a dot in the bar's ink. The choice stays while *All* is
 * lit, and through a refresh. The arrows walk the ticked kinds on
 * *Differences* and on *All*. The last kind that shows keeps its tick
 * (ADR-0108).
 */
test("a kind unticked leaves its rows in mixed runs, the tab says N of M with a dot, and the choice stays on All", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const differences = statusTab(grid, "Differences");
  const kinds = kindsButton(grid);
  const card = grid.getByRole("tooltip");
  await expect(kinds).not.toHaveClass(/\bpart\b/);

  await kinds.click();
  await kindLine(grid, "Removed").click();
  await viewLit(grid, "Differences");
  await expect(differences).toHaveAccessibleName("3 of 6 differences");
  await expect(differences).toHaveText("Differences 3 of 6", { useInnerText: true });
  await expect(kinds).toHaveClass(/\bpart\b/);
  const ink = await tokenInk(grid.locator("body"), "--vscode-foreground");
  const dot = await kinds.evaluate((at) => {
    const drawn = getComputedStyle(at, "::after");
    return [drawn.content, drawn.backgroundColor];
  });
  expect(dot).toEqual(['""', ink]);
  // The removed rows collapse: alone between two changed rows, and with the unchanged ones.
  await expect(
    runs(grid).getByRole("button", { name: "1 removed row", exact: true, expanded: false }),
  ).toHaveCount(1);
  await expect(
    runs(grid)
      .getByRole("button", { name: /^\d+ rows: 1 removed, 2 unchanged$/, expanded: false })
      .first(),
  ).toBeVisible();
  await expect(grid.getByText("Corvid Foods", { exact: true })).toHaveCount(0);

  await window.keyboard.press("Escape");
  await differences.hover();
  await expect(card.getByText("3 of 6 differences", { exact: true })).toBeVisible();
  await expect(
    card.getByText("Shows only the changed and added rows. The other rows collapse into runs.", {
      exact: true,
    }),
  ).toBeVisible();
  await kinds.hover();
  await expect(
    card.getByText("Now: only the changed and added rows.", { exact: true }),
  ).toBeVisible();

  // The arrows walk only the ticked kinds on Differences.
  await press(window, "Alt+F5");
  await landedOn(grid, DIFFERENCES[1]);
  await press(window, "Alt+F5");
  await landedOn(grid, DIFFERENCES[3]);
  await press(window, "Alt+F5");
  await landedOn(grid, DIFFERENCES[5]);

  // All keeps the choice, and its Differences tab says the same; the arrows
  // walk the ticked kinds there too, past the removed row the grid shows.
  await statusTab(grid, "All").click();
  await viewLit(grid, "All");
  await expect(differences).toHaveText("Differences 3 of 6", { useInnerText: true });
  await expect(kinds).toHaveClass(/\bpart\b/);
  await press(window, "Shift+Alt+F5");
  await landedOn(grid, DIFFERENCES[3]);

  // The choice survives a refresh.
  await grid.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  await differences.click();
  await expect(differences).toHaveAccessibleName("3 of 6 differences");

  // The last kind that shows keeps its tick, and says why.
  await kinds.click();
  await kindLine(grid, "Added").click();
  const changed = kindLine(grid, "Changed");
  await expect(changed).toHaveAccessibleName("Changed 2 stays on: one kind must show");
  await expect(changed).toHaveAttribute("aria-disabled", "true");
  await changed.click({ force: true });
  await expect(changed).toHaveAttribute("aria-checked", "true");
  await expect(differences).toHaveAccessibleName("2 of 6 differences");
});

/**
 * On *All*, with *added* not ticked, the down arrow goes past an added row
 * that shows in the grid, and is off at the last difference of the ticked
 * kinds. A tick changes the set at the next press, and the arrows' state
 * follows it (ADR-0108, its amendment).
 */
test("on All with added not ticked, the down arrow goes past an added row", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const kinds = kindsButton(grid);
  const next = grid.getByRole("button", { name: "Next difference", exact: true });
  await kinds.click();
  await kindLine(grid, "Added").click();
  await window.keyboard.press("Escape");
  await statusTab(grid, "All").click();
  await viewLit(grid, "All");
  // The added row shows in the grid, after the last removed row.
  await expect(grid.getByText("Z-7000", { exact: true }).first()).toBeAttached();
  for (const at of [FIRST, 1, 2, 3, 4]) {
    await next.click();
    await landedOn(grid, DIFFERENCES[at]);
  }
  // The added row is no stop, so the down arrow is off at the last removed row.
  await expect(next).toBeDisabled();
  // Added ticked again: the arrow goes on, and goes to the added row.
  await kinds.click();
  await kindLine(grid, "Added").click();
  await window.keyboard.press("Escape");
  await statusTab(grid, "All").click();
  await viewLit(grid, "All");
  await expect(next).toBeEnabled();
  await next.click();
  await landedOn(grid, DIFFERENCES[LAST]);
});

/**
 * A kind with no row is a dim line that says *no row*, takes no press and
 * keeps its tick, and it does not make the count a part (ADR-0108).
 */
test("a kind with no row is a dim line in the kinds menu that takes no press", async ({
  window,
}) => {
  const grid = await onePriceChanged(window, "kinds-no-row");
  await counted(grid, { changed: 1, added: 0, removed: 0, unchanged: 2 });
  await kindsButton(grid).click();
  for (const word of ["Added", "Removed"] as const) {
    const line = kindLine(grid, word);
    await expect(line).toHaveAccessibleName(`${word} 0 no row`);
    await expect(line).toHaveAttribute("aria-disabled", "true");
    await expect(line).toHaveAttribute("aria-checked", "true");
    expect(
      Number(await line.locator(".word").evaluate((at) => getComputedStyle(at).opacity)),
    ).toBeLessThan(1);
    await line.click({ force: true });
    await expect(line).toHaveAttribute("aria-checked", "true");
  }
  await viewLit(grid, "All");
  await expect(kindLine(grid, "Changed")).toHaveAccessibleName(
    "Changed 1 stays on: one kind must show",
  );
  await expect(kindsButton(grid)).not.toHaveClass(/\bpart\b/);
  await expect(statusTab(grid, "Differences")).toHaveAccessibleName("1 difference");
});

/**
 * A solo on a line of the kinds menu shows that kind alone and moves the view
 * to *Differences*; the same solo again goes back to the kinds from before;
 * a solo after a plain tick goes back to what the tick left. The menu stays
 * open. Alt+click on a tab or the ▾ is a plain press. The menu's foot says the
 * solo (ADR-0108).
 */
test("a solo on a kinds menu line shows one kind alone, by mouse and by keys, and the same again goes back", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const differences = statusTab(grid, "Differences");
  const kinds = kindsButton(grid);
  const menu = kindsMenu(grid);
  const ticks = async (): Promise<string[]> =>
    Promise.all(
      (["Changed", "Added", "Removed"] as const).map(
        async (word) => (await kindLine(grid, word).getAttribute("aria-checked")) ?? "",
      ),
    );

  // The foot says the solo, with the keys of the platform.
  await kinds.click();
  await expect(menu.locator(".kindsfoot")).toHaveText(
    /^(Alt\+Click, Alt\+Enter or Alt\+Space|\u2325Click, \u2325\u21b5 or \u2325Space) shows one kind alone, and the same again goes back\.$/,
  );

  // The mouse: Alt+click shows Removed alone, with the menu open.
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  await viewLit(grid, "Differences");
  expect(await ticks()).toEqual(["false", "false", "true"]);
  await expect(differences).toHaveAccessibleName("3 of 6 differences");
  await expect(menu).toBeVisible();
  // The same again goes back to the three kinds.
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "true", "true"]);
  await expect(differences).toHaveAccessibleName("6 differences");
  await expect(menu).toBeVisible();

  // A solo on another kind after a solo: its second press goes back to the set from before the first.
  await kindLine(grid, "Added").click({ modifiers: ["Alt"], force: true });
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["false", "false", "true"]);
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "true", "true"]);

  // A plain tick forgets the set from before; a solo after it goes back to what the tick left.
  await kindLine(grid, "Added").click({ modifiers: ["Alt"], force: true });
  await kindLine(grid, "Changed").click();
  expect(await ticks()).toEqual(["true", "true", "false"]);
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["false", "false", "true"]);
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "true", "false"]);

  // A solo on the one ticked kind works, and goes back to itself.
  await kindLine(grid, "Added").click();
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await kindLine(grid, "Changed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await kindLine(grid, "Changed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await expect(differences).toHaveAccessibleName("2 of 6 differences");

  // The keys: Alt+Enter and Alt+Space on the focused line, and a held key solos once.
  await kindLine(grid, "Added").focus();
  await window.keyboard.press("Alt+Enter");
  await expect(kindLine(grid, "Added")).toBeFocused();
  expect(await ticks()).toEqual(["false", "true", "false"]);
  await window.keyboard.press("Alt+Enter");
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await kindLine(grid, "Removed").focus();
  await window.keyboard.press("Alt+Space");
  expect(await ticks()).toEqual(["false", "false", "true"]);
  await window.keyboard.press("Alt+Space");
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await kindLine(grid, "Added").focus();
  await window.keyboard.down("Alt");
  await window.keyboard.down("Enter");
  await window.keyboard.down("Enter");
  await window.keyboard.up("Enter");
  await window.keyboard.up("Alt");
  expect(await ticks()).toEqual(["false", "true", "false"]);
  await expect(menu).toBeVisible();

  // Alt+click on a tab or the ▾ is a plain press.
  await window.keyboard.press("Escape");
  await statusTab(grid, "All").click({ modifiers: ["Alt"] });
  await viewLit(grid, "All");
  await differences.click({ modifiers: ["Alt"] });
  await viewLit(grid, "Differences");
  await kinds.click({ modifiers: ["Alt"] });
  await expect(menu).toBeVisible();
  await expect(kinds).toHaveAttribute("aria-expanded", "true");
});

/**
 * A comparison opens on the whole file (ADR-0074): *All* lit, every
 * unchanged row drawn among the differences, no run collapsed, and the grid at
 * row 1 rather than at the first difference.
 */
test("a comparison opens on every row, with All lit, at row 1", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, { ...COUNTS, unchanged: UNCHANGED.length });

  await viewLit(grid, "All");
  for (const value of UNCHANGED) {
    await expect(grid.getByText(value, { exact: true }).first()).toBeVisible();
  }
  await expect(grid.getByRole("button", { name: /rows?(:.*)?$/, expanded: false })).toHaveCount(0);
  // Row 1 of the file, A-1001, is at the top, and the cursor is on no difference.
  await expect(grid.getByTestId("grid-scroll")).toHaveJSProperty("scrollTop", 0);
  await numbersAre(grid, "A-1001", ["2", "2"]);
  await expect(grid.getByText("A-1001", { exact: true }).first()).toBeInViewport();
  await expect(grid.getByTestId("difference-cursor")).toBeHidden();
  // The differences are marked among the unchanged rows, as they are alone.
  await rowIs(grid, "A-1004", "changed");
  // One press of the cursor goes from row 1 to the first difference.
  await press(window, "Alt+F5");
  await landedOn(grid, DIFFERENCES[FIRST]);
});

/**
 * The status switch as the user left it survives a refresh, and a new comparison
 * opens on the whole file again: after Swap Sides, and after a side is pointed
 * at another file (ADR-0074).
 */
test("the status switch survives a refresh, and Swap Sides or another file opens on every row again", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  const unchangedRun = runs(grid).getByRole("button", {
    name: "2 unchanged rows",
    exact: true,
    expanded: false,
  });

  await differencesOnly(grid);
  await grid.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  await viewLit(grid, "Differences");
  await expect(unchangedRun).toHaveCount(2);

  await swapSides(grid).click();
  await counted(grid, { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added });
  await viewLit(grid, "All");
  await expect(unchangedRun).toHaveCount(0);
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(2);

  // The left side, which holds the right file since the swap, pointed at a
  // copy of it: the same differences, in a new comparison.
  await differencesOnly(grid);
  const other = right.replace(/\.xlsx$/, "-other.xlsx");
  copyFileSync(right, other);
  await pointSide(grid, "Left", other);
  await expect(grid.getByRole("combobox", { name: "Left file path", exact: true })).toHaveAttribute(
    "title",
    new RegExp(`${basename(other)}$`),
  );
  await viewLit(grid, "All");
  await expect(unchangedRun).toHaveCount(0);
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(2);
});

/**
 * The path row is 24 px high, with 12 px text, and the editable path fields and
 * their browse buttons fit in it (spec *summary page*, user story 25).
 * `viewer.spec.ts` checks the viewer's path row (parity).
 */
test("a comparison's path row is 24 px high, with 12 px text", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectPathRow(grid);
});

/**
 * Every label in the bar is 13px: the page switch, the status switch,
 * the tools and the columns not compared alike (ADR-0094). `viewer.spec.ts`
 * checks the viewer's bar (parity).
 */
test("every label in the comparison's bar is 13px", async ({ app, window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectBarLabels(grid);

  const left = join(WORKSPACE, "labels-unread-left.parquet");
  const right = join(WORKSPACE, "labels-unread-right.parquet");
  const specimen = join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet");
  copyFileSync(specimen, left);
  copyFileSync(specimen, right);
  // Wide enough for the bar to say the words of what it does not compare.
  await resize(app, window, ROOMY);
  const unread = await compareFiles(window, left, right);
  await expect(unread.locator(".bar .stat.notcompared .wordy")).toBeVisible();
  await expectBarLabels(unread);
});

/**
 * The Save as icon is drawn at the bar's right end, with its card, and opens
 * its panel under it (spec *save as*, user stories 1–7).
 * `viewer.spec.ts` checks the viewer's (parity).
 */
test("the comparison's Save as icon has its card and opens its panel under it", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectSaveAsIcon(grid);
});

/**
 * The comparison's Save as card says the file holds what the grid shows, with
 * no count: its rows are pairs, whose number answers nothing (ADR-0062), and the
 * panel counts each choice (spec *one bar*, story 44). `viewer.spec.ts` checks the viewer's counts (parity).
 */
test("the comparison's Save as card says what the grid shows, with no count", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const card = await expectSaveAsHolds(grid, "What the grid shows.");
  await expect(card).not.toContainText("×");
});

/**
 * The comparison's bar glyphs each mean one thing, and a glyph-only control's
 * card is a heading and one sentence (spec *one bar*, stories 33 to 38). A draft
 * that reads a file otherwise puts a blue dot on *Read as*, and its card says
 * the words; a Revert takes the dot away. `viewer.spec.ts` checks the viewer's
 * (parity).
 */
test("the comparison's filter box has the funnel, Read as the sliders with a dot while staged, and one card style", async ({
  front,
  window,
}) => {
  const left = join(WORKSPACE, "glyphs-left.csv");
  const right = join(WORKSPACE, "glyphs-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "sep=,\nid;name\n1;ann\n2;bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "id;name")).toBeVisible();
    await expectBarGlyphs(grid);
    const readAs = grid.getByRole("button", { name: "Read as", exact: true });
    const dot = readAs.locator(".stageddot");
    await expect(dot).toHaveCount(0);

    await readAs.click();
    await grid
      .getByRole("combobox", { name: "Right delimiter" })
      .selectOption({ label: "semicolon" });
    await expect(dot).toBeVisible();
    await expect(readAs).toHaveText("", { useInnerText: true });
    await readAs.hover();
    const card = grid.getByRole("tooltip").filter({ hasText: "A change is staged" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("Read as");

    await grid.getByRole("button", { name: "Revert", exact: true }).click();
    await expect(dot).toHaveCount(0);
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/** The comparison's Save as panel works by keys, and closes as a popover does (parity). */
test("the comparison's Save as panel works by keys, and Escape or a click outside closes it", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectSaveAsKeys(window, grid);
});

/**
 * On the Columns page, the comparison's panel says Save as saves the Rows
 * page's rows, not the stats (spec *columns page*, user story 24).
 * `viewer.spec.ts` checks the viewer's (parity).
 */
test("on the Columns page, the comparison's Save as panel says it saves rows", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await pageTab(grid, "Columns").click();
  await saveAsIcon(grid).click();
  await expect(savePanel(grid)).toContainText(
    "The rows on the Rows page, not the Columns page's stats",
  );
});

/**
 * The palette's *Save shown rows as…* and Ctrl+S (ADR-0093) open the
 * comparison's panel, Ctrl+S writes nothing of itself, and a second comparison's panel opens on the last format and
 * *What* choice (spec *save as*, user stories 8, 9, 13). `viewer.spec.ts`
 * checks the viewer's (parity).
 */
test("the palette and Ctrl+S open the comparison's Save as panel, Ctrl+S writes nothing, and the last choices are remembered", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const compareSaved = () => compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const grid = await compareSaved();
  await expectSaveAsCommand(
    window,
    grid,
    join(WORKSPACE, "save-kept.parquet"),
    compareSaved,
    "save-right.csv only",
  );
});

/**
 * Save as in a comparison writes one file's shown rows, with that file's own
 * columns and no `_` columns (spec *save as*, user stories 8–13, 26). With
 * *Differences* lit, the unchanged rows stay out, and the panel says so.
 * `viewer.spec.ts` saves a viewer's rows (parity).
 */
test("Save as in a comparison writes the right file's shown rows as CSV", async ({ window }) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "save-left.csv only" }).check();
  await expect(panel).toContainText("2 rows of save-left.csv · 1 changed, 1 removed");
  await panel.getByRole("radio", { name: "save-right.csv only" }).check();
  await expect(panel).toContainText("2 rows of save-right.csv · 1 changed, 1 added");
  await expect(panel).toContainText("2 unchanged rows stay out: the switch is off");
  await expect(panel).toContainText(`save-right.shown.csv · in ${WORKSPACE}`);
  const path = join(WORKSPACE, "save-right-saved.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to save-right-saved.csv.");
    expect(readFileSync(path, "utf8")).toBe("id,name,price\n2,bobby,2.5\n5,eve,5.5\n");
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * Save as writes one file of a comparison as Excel: the sheet is `data` for a
 * file with no sheets, the first row is frozen, the column filters are on
 * (spec *save as*, user stories 11–12, 38–39). `viewer.spec.ts` saves a
 * viewer's rows as Excel (parity).
 */
test("Save as in a comparison writes the right file's shown rows as Excel", async ({ window }) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "save-right.csv only" }).check();
  await panel.getByRole("radio", { name: "Excel" }).check();
  await expect(panel).toContainText(`save-right.shown.xlsx · in ${WORKSPACE}`);
  const path = join(WORKSPACE, "save-right-saved.xlsx");
  rmSync(path, { force: true });
  try {
    const said = "Saved 2 rows to save-right-saved.xlsx.";
    await saveTo(window, grid, path, said);
    await expectSavedNoticeGoes(window, said);
    const book = readWorkbook(path);
    expect(book.sheets).toEqual(["data"]);
    expect(book.frozen).toBe("A2");
    expect(book.filters).toBe(true);
    expect(book.rows).toEqual([
      ["id", "name", "price"],
      [2, "bobby", 2.5],
      [5, "eve", 5.5],
    ]);
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * With *All* lit, a file of more rows than a sheet holds has Excel struck
 * through, and the note says to press *Differences*; with *Differences* lit,
 * Excel is offered again (spec *save as*, user stories 11–12).
 * `viewer.spec.ts` checks the viewer's (parity).
 */
test("the comparison's Save as panel strikes Excel through for more rows than a sheet holds, until Differences is lit", async ({
  window,
}) => {
  const { left, right } = await placeBigPair(window, 1_048_576);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  // Excel is chosen for the one row that differs, and the tab remembers the choice.
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "Excel" }).check();
  await panel.press("Escape");
  await expect(panel).toBeHidden();
  await statusTab(grid, "All").click();
  await saveAsIcon(grid).click();
  await expect(panel.getByRole("radio", { name: "Excel" })).toBeDisabled();
  await expect(panel.getByRole("radio", { name: "Parquet", exact: true })).toBeChecked();
  await expect(panel).toContainText(
    "Excel holds 1,048,575 rows on a sheet; this is 2,097,152. Press Differences, or save as CSV or Parquet.",
  );
  await panel.press("Escape");
  await statusTab(grid, "Differences").click();
  await saveAsIcon(grid).click();
  await expect(panel.getByRole("radio", { name: "Excel" })).toBeEnabled();
});

/**
 * The comparison's first choice is the difference file: each changed pair on
 * two lines, the left file's row over the right's, an added or removed row on
 * one, and `_change`, `_file` and `_columns` first (spec *save as*, user
 * stories 16, 27–32, 43). *Differences* is lit, so the unchanged rows stay out,
 * and the panel says so.
 */
test("Save as in a comparison writes the difference file as CSV, first of the choices", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  const choice = panel.getByRole("radio", { name: "Both tables, as one difference file" });
  await expect(choice).toBeChecked();
  await expect(panel.locator(".saveoption").first()).toContainText(
    "Both tables, as one difference file4 rows",
  );
  await expect(panel).toContainText("3 row pairs, a pair on two lines, the left file's row first");
  await expect(panel).toContainText("· 1 changed, 1 added, 1 removed");
  await expect(panel).toContainText("2 unchanged rows stay out: the switch is off");
  await expect(panel).toContainText("6 columns, with _change, _file and _columns first");
  await expect(panel).toContainText(`save-left-vs-save-right.csv · in ${WORKSPACE}`);
  const path = join(WORKSPACE, "save-difference.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 4 rows to save-difference.csv.");
    expect(readFileSync(path, "utf8")).toBe(
      "_change,_file,_columns,id,name,price\n" +
        "changed,save-left.csv,name,2,bob,2.5\n" +
        "changed,save-right.csv,name,2,bobby,2.5\n" +
        "removed,save-left.csv,,4,dee,4.5\n" +
        "added,save-right.csv,,5,eve,5.5\n",
    );
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * The difference file as Excel keeps the tab's colours by conditional formats:
 * a changed cell gold, an unimportant difference underlined, a removed row
 * red, an added row green. Its sheet is `difference`, its first row frozen and
 * its filters on. The unimportant columns of each line are in one more column,
 * hidden (spec *save as*, user stories 37–39). A viewer has no difference file.
 */
test("Save as in a comparison writes the difference file as Excel, with the tab's colours", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(
    panel.getByRole("radio", { name: "Both tables, as one difference file" }),
  ).toBeChecked();
  await panel.getByRole("radio", { name: "Excel" }).check();
  await expect(panel).toContainText(`save-left-vs-save-right.xlsx · in ${WORKSPACE}`);
  const path = join(WORKSPACE, "save-difference.xlsx");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 4 rows to save-difference.xlsx.");
    const book = readWorkbook(path);
    expect(book.sheets).toEqual(["difference"]);
    expect(book.frozen).toBe("A2");
    expect(book.filters).toBe(true);
    expect(book.rows).toEqual([
      ["_change", "_file", "_columns", "id", "name", "price", "_unimportant"],
      ["changed", "save-left.csv", "name", 2, "bob", 2.5, null],
      ["changed", "save-right.csv", "name", 2, "bobby", 2.5, null],
      ["removed", "save-left.csv", null, 4, "dee", 4.5, null],
      ["added", "save-right.csv", null, 5, "eve", 5.5, null],
    ]);
    expect(book.hidden).toEqual(["G"]);
    expect(book.colours.toSorted()).toEqual([
      ["A2:F5", "FFE0F2E3"],
      ["A2:F5", "FFFCE6E3"],
      ["D2:F5", "FF8F6914"],
      ["D2:F5", "FFFFE699"],
    ]);
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * In the difference file a column whose type is not the same in the two files
 * is text, and the panel says so; a pressed column count keeps only its rows,
 * and the panel names it (spec *save as*, user stories 17, 32, 33).
 */
test("the difference file writes a column of two types as text, and a pressed count keeps its rows", async ({
  window,
}) => {
  const { left, right } = await placeMixedSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  // Both panes draw a column's count: the left pane's is the first.
  const count = grid.locator('.differing.changed[data-key="price"]').first();
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText(
    "price is text here: its type is not the same in the two files",
  );
  await expect(panel).toContainText("Only the rows the changed count of price holds");
  await expect(panel).toContainText("1 row pair, a pair on two lines");
  const path = join(WORKSPACE, "mixed-difference.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to mixed-difference.csv.");
    expect(readFileSync(path, "utf8")).toBe(
      "_change,_file,_columns,id,name,price,qty\n" +
        "changed,mixed-left.csv,price,2,bob,gg,2\n" +
        "changed,mixed-right.csv,price,2,bob,2.5,2\n",
    );
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * Save as never writes over a file the tab shows, and says why (spec *save
 * as*, user story 46). `viewer.spec.ts` checks the viewer's (parity).
 */
test("the comparison's Save as refuses to write over the left file, and says why", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await expectOwnFileRefused(window, grid, join(WORKSPACE, left), "CSV");
});

/**
 * A long save shows the rows written in its progress notice, a second save is
 * refused while it runs and the panel says why, and Cancel in the notice
 * leaves no file (spec *save as*, user stories 47–50). `viewer.spec.ts`
 * checks the viewer's (parity).
 */
test("a long save in a comparison shows its rows written, refuses a second save, and Cancel leaves no file", async ({
  window,
}) => {
  const { left, right } = await placeBigPair(window, 1_000_000);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  // Differences and back to All: All is lit once the comparison is open.
  await differencesOnly(grid);
  await statusTab(grid, "All").click();
  await expectLongSaveCancelled(
    window,
    grid,
    join(WORKSPACE, "big-left-saved.xlsx"),
    "big-left.parquet only",
  );
});

/**
 * Two columns of one name are written `name` and `name#2`, and the panel says
 * so; the Saved notice offers *Reveal* by the system's name for it (spec
 * *save as*, user stories 36, 52). `viewer.spec.ts` checks the viewer's (parity).
 */
test("the comparison's Save as writes a second name as name#2, says so, and the Saved notice reveals the file", async ({
  window,
}) => {
  const left = join(WORKSPACE, "twice-left.csv");
  const right = join(WORKSPACE, "twice-right.csv");
  writeFileSync(left, "id,name,name\n1,a,b\n2,c,d\n");
  writeFileSync(right, "id,name,name\n1,a,x\n2,c,d\n");
  const grid = await compareFiles(window, left, right);
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText("A second name is written as name#2");
  const path = join(WORKSPACE, "twice-difference.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to twice-difference.csv.");
    expect(readFileSync(path, "utf8")).toBe(
      "_change,_file,_columns,id,name,name#2\n" +
        "changed,twice-left.csv,name#2,1,a,b\n" +
        "changed,twice-right.csv,name#2,1,a,x\n",
    );
    await expectRevealed(window, "Saved 2 rows to twice-difference.csv.");
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * More than three columns that repeat an earlier name get one line, with the
 * count and each name one time, so that the panel stays short (spec *the Save
 * as panel stays short*, user stories 2, 3). `viewer.spec.ts` checks the
 * viewer's (parity).
 */
test("the comparison's Save as gives one line for many repeated names, each name one time", async ({
  window,
}) => {
  const left = join(WORKSPACE, "repeats-left.csv");
  const right = join(WORKSPACE, "repeats-right.csv");
  const header = "id,greg,greg,greg,greg2,greg2,greg3,greg3\n";
  writeFileSync(left, `${header}1,a,b,c,d,e,f,g\n2,h,i,j,k,l,m,n\n`);
  writeFileSync(right, `${header}1,a,b,c,d,e,f,x\n2,h,i,j,k,l,m,n\n`);
  const grid = await compareFiles(window, left, right);
  // All rows stay on, so that one file's lines are few enough to fit.
  await expect(grid.getByRole("gridcell", { name: "x", exact: true }).first()).toBeVisible();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText(
    "4 columns repeat an earlier name and get #2, #3…: greg, greg2, greg3",
  );
  await expect(panel).not.toContainText("A second greg");
  // One file's lines are fewer than the difference file's, and fit.
  await panel.getByRole("radio", { name: "repeats-right.csv only" }).check();
  await expectSaveListFits(window, grid);
});

/**
 * A *What goes in* list longer than about six lines scrolls inside the panel,
 * with a fade while more is below, and is a Tab stop; in a tab shorter than
 * the panel, the panel stops at the tab's bottom, and Save stays in view
 * (spec *the Save as panel stays short*, user stories 9–19). Three long
 * repeated names give three lines that wrap. `viewer.spec.ts` checks the
 * viewer's (parity).
 */
test("the comparison's Save as list stops at about six lines and scrolls, and Save stays in view", async ({
  app,
  window,
}) => {
  const left = join(WORKSPACE, "long-repeats-left.csv");
  const right = join(WORKSPACE, "long-repeats-right.csv");
  const names = ["one", "two", "three"].map((each) => `a_column_name_long_enough_to_wrap_${each}`);
  const header = `id,${names.flatMap((name) => [name, name]).join(",")}\n`;
  writeFileSync(left, `${header}1,a,b,c,d,e,f\n2,g,h,i,j,k,l\n`);
  writeFileSync(right, `${header}1,a,b,c,d,e,x\n2,g,h,i,j,k,l\n`);
  const grid = await compareFiles(window, left, right);
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  await expectSaveListCut(app, window, grid);
});

/**
 * A second comparison opens on the last choice the workspace kept, Excel of
 * the left file, unless Excel cannot hold its rows: then Excel is struck
 * through, and the choice falls to Parquet (spec *save as*, user stories 12,
 * 13). `viewer.spec.ts` checks the viewer's (parity).
 */
test("a comparison whose rows Excel cannot hold opens its panel on Parquet, where Excel was the last choice kept", async ({
  window,
}) => {
  const saved = await placeSavePair(window);
  const grid = await compareFiles(
    window,
    join(WORKSPACE, saved.left),
    join(WORKSPACE, saved.right),
  );
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "save-left.csv only" }).check();
  await panel.getByRole("radio", { name: "Excel" }).check();
  const path = join(WORKSPACE, "save-left-kept.xlsx");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to save-left-kept.xlsx.");
  } finally {
    rmSync(path, { force: true });
  }
  const { left, right } = await placeBigPair(window, 1_048_576);
  const big = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  // Differences and back to All: All is lit once the comparison is open.
  await differencesOnly(big);
  await statusTab(big, "All").click();
  await expectRememberedExcelFalls(big);
  await saveAsIcon(big).click();
  await expect(savePanel(big).getByRole("radio", { name: "big-left.parquet only" })).toBeChecked();
});

/**
 * A run of unchanged rows opened in place goes in, in the order on screen,
 * and the panel says so (spec *save as*, user stories 15, 20). A viewer has
 * no runs.
 */
test("Save as in a comparison writes the rows of a run opened in place, and the panel says so", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await runs(grid).getByRole("button", { name: "1 unchanged row", exact: true }).first().click();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "save-left.csv only" }).check();
  await expect(panel).toContainText("The rows of the 1 run opened in place");
  await expect(panel).toContainText("3 rows of save-left.csv");
  const path = join(WORKSPACE, "save-left-opened.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 3 rows to save-left-opened.csv.");
    expect(readFileSync(path, "utf8")).toBe("id,name,price\n1,ann,1.5\n2,bob,2.5\n4,dee,4.5\n");
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * In a narrow tab, the page switch drops its words and keeps its icons before
 * the arrows and the tools drop theirs, so it never pushes the tools off the
 * bar (spec *summary page*, user story 10). `viewer.spec.ts` checks the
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
 * `viewer.spec.ts` checks the viewer's switch (parity).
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
 * Ctrl+Alt+P (⌥⌘P on a Mac) shows the comparison's other page, and each page's
 * tab has a hover card that names its key (ADR-0093). `viewer.spec.ts` checks
 * the viewer's (parity).
 */
test("Ctrl+Alt+P switches the comparison's page, Ctrl+1 does not, and each page's card names the key", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectPageKeys(
    window,
    grid,
    grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first(),
  );
});

/**
 * Ctrl+G (⌘G) opens the comparison's Go to column with the cursor in its
 * search, and its card names the key; on the Columns page the key does nothing
 * (ADR-0093). `viewer.spec.ts` checks the viewer's (parity).
 */
test("Ctrl+G opens the comparison's Go to column, and its card names the key", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectGoToKey(
    window,
    grid,
    grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first(),
  );
});

/**
 * Ctrl+E (⌘E) opens the comparison's *Read as*, Ctrl+R (⌘R) reads a changed
 * file again, and Ctrl+S (⌘S) opens Save as; each card names its key
 * (ADR-0093). `viewer.spec.ts` checks the viewer's (parity).
 */
test("Ctrl+E, Ctrl+R and Ctrl+S work the comparison's Read as, Refresh and Save as, and their cards name the keys", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  await expectReadKeys(
    window,
    grid,
    grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first(),
    () => writeFileSync(right, readFileSync(right)),
    "Right changed",
  );
});

/**
 * Nothing in the comparison's bar moves when the page changes. Go to column
 * stays dim in its place on the Columns page, with the hover card *On the Rows
 * page*. The difference arrows stay in their place and step through the
 * columns that differ there, and Alt+F5 on that page moves no cursor of the
 * Rows page. The other controls work on both pages. `viewer.spec.ts` checks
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
 * `viewer.spec.ts` checks the viewer's one table (parity).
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
      .filter({ hasText: new RegExp(`^${value.replaceAll(".", "\\.")}$`) });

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
 * grid's header is. `viewer.spec.ts` checks the viewer (parity).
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
 * amendment). `viewer.spec.ts` reads a grouped max in the viewer (parity).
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
 * slot still faces its partner. `viewer.spec.ts` checks the viewer's one table (parity).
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
 * `viewer.spec.ts` checks the viewer's one table (parity).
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
 * Columns page, and its hover card says it in full. `viewer.spec.ts` checks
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
 * selected there. `viewer.spec.ts` checks the viewer (parity).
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
 * `viewer.spec.ts` checks the viewer (parity).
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
 * comparison with `and`. `viewer.spec.ts` checks the viewer (parity).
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
 * `viewer.spec.ts` checks the viewer (parity).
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
 * the Rows page with its rows. `viewer.spec.ts` checks the viewer (parity).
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
 * its hover text and a copy give all of it. `viewer.spec.ts` checks the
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
 * `viewer.spec.ts` checks the viewer (parity).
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
 * `viewer.spec.ts` checks the viewer (parity).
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
 * (`expectStatsKeys`). `viewer.spec.ts` checks the viewer (parity).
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
 * its active cell where it was (`expectPageChoiceFocus`). `viewer.spec.ts`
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
 * (`expectRowsClickStartsFresh`). `viewer.spec.ts` checks the viewer (parity).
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
 * empty. `viewer.spec.ts` checks the viewer (parity).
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
 * `viewer.spec.ts` checks the viewer (parity).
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
 * (ADR-0114). `viewer.spec.ts` checks the viewer (parity).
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
 * theme and a light one. `viewer.spec.ts` checks the viewer's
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
 * `viewer.spec.ts` checks the viewer's (parity).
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
 * right of its column, above the share. `viewer.spec.ts` checks the viewer's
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
 * Two files that are the same open on every row, under the "no differences"
 * panel. The status switch holds *All*, lit, and the words *No differences*,
 * which are not a button, and the difference arrows are dim (ADR-0108).
 */
test("two identical files open on every row, and the status switch says No differences", async ({
  window,
}) => {
  const left = join(WORKSPACE, "identical-left.csv");
  const right = join(WORKSPACE, "identical-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n3,cy\n");
  writeFileSync(right, "id,name\n1,ann\n2,bob\n3,cy\n");
  const grid = await compareFiles(window, left, right);
  await counted(grid, { changed: 0, added: 0, removed: 0, unchanged: 3 });

  await viewLit(grid, "All");
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  const bob = grid.getByRole("gridcell", { name: "bob", exact: true }).first();
  await expect(bob).toBeVisible();
  await expect(
    grid.getByRole("status").getByRole("button", { name: "Show unchanged rows" }),
  ).toHaveCount(0);
  const words = grid.locator(".bar .statusswitch .nodifferences");
  await expect(words).toHaveText("No differences", { useInnerText: true });
  await expect(words).toHaveCSS("opacity", "1");
  // No hairline, no ▾ and no menu.
  await expect(kindsButton(grid)).toHaveCount(0);
  await expect(grid.locator(".bar .statusswitch .hair")).toHaveCount(0);
  for (const name of ["Previous difference", "Next difference"]) {
    await expect(grid.getByRole("button", { name, exact: true })).toBeDisabled();
  }

  // A press on All, or on the words, changes nothing.
  await statusTab(grid, "All").click();
  await words.click();
  await viewLit(grid, "All");
  await expect(bob).toBeVisible();

  // On the Columns page, All stands aside as in a comparison with differences.
  await pickPage(window, grid, "Columns");
  const all = statusTab(grid, "All");
  await expect(all).not.toHaveAttribute("aria-pressed");
  await expect(all).toHaveAttribute("aria-disabled", "true");
  await expect(all).not.toHaveClass(/\bon\b/);
  await expect(words).toHaveText("No differences", { useInnerText: true });
  await pickPage(window, grid, "Rows");
  await viewLit(grid, "All");
});

/**
 * A column count pressed shows only its rows. The status switch stands aside
 * while the count is pressed, a press on a tab changes nothing, and the
 * release is in the header. The view comes back as it was (ADR-0108).
 */
test("a column count pressed shows only its rows, and the status switch stands aside", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  // Both panes draw a column's count: the left pane's is the first.
  const count = grid.locator(".differing.changed").first();
  const orphans = grid.getByRole("rowheader", { name: /(added|removed)$/ });
  await expect(orphans).not.toHaveCount(0);

  // An orphan row is in no column's count, so none shows.
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await expect(orphans).toHaveCount(0);
  await standsAside(grid);
  await statusTab(grid, "Differences").click({ force: true });
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await expect(orphans).toHaveCount(0);
  await standsAside(grid);

  // Released in the header, the count gives back All, as it was.
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "false");
  await expect(orphans).not.toHaveCount(0);
  await viewLit(grid, "All");

  // Pressed while Differences is lit, the count still shows its changed rows.
  await differencesOnly(grid);
  await count.click();
  await expect(orphans).toHaveCount(0);
  await expect(grid.locator(".differing.changed").first()).toHaveAttribute("aria-pressed", "true");
  await count.click();
  await expect(orphans).not.toHaveCount(0);
  await viewLit(grid, "Differences");
});

test("a comparison's bar has 24px arrows beside its counts that walk the differences, side by side", async ({
  front,
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const mac = process.platform === "darwin";
  const previous = grid.getByRole("button", { name: "Previous difference", exact: true });
  const next = grid.getByRole("button", { name: "Next difference", exact: true });
  /** Where the down arrow is: it must not move as the cursor comes, goes or moves (ADR-0069). */
  const nextAt = async (): Promise<string> => {
    const box = (await next.boundingBox())!;
    return `${box.x},${box.y}`;
  };

  // Beside the counts, before the cursor is used: the two arrows, ↑ then ↓,
  // each a 24×24 glyph with no words, and nothing between them (ADR-0094).
  const stepper = grid.locator(".bar .stepper");
  await expect(stepper).toBeVisible();
  // In the status switch's frame, last, after ⌄, as a group of its own (ADR-0069).
  await expect(grid.locator(".bar .statusswitch > .stepper:last-child")).toHaveCount(1);
  await expect(grid.locator(".bar .counts + .stepper")).toHaveCount(0);
  await expect(
    grid.getByRole("group", { name: "Step through differences", exact: true }),
  ).toHaveCount(1);
  await expect(kindsButton(grid).locator("xpath=following-sibling::*[1]")).toHaveClass(
    /\bstepper\b/,
  );
  // The rule is the arrows' own left border, from the frame's top edge to its bottom edge.
  const rule = await stepper.evaluate((arrows) => {
    const frame = arrows.closest(".statusswitch")!.getBoundingClientRect();
    const at = arrows.getBoundingClientRect();
    return {
      border: getComputedStyle(arrows).borderLeftWidth,
      above: Math.round(at.top - frame.top),
      below: Math.round(frame.bottom - at.bottom),
    };
  });
  // The frame's own 1px border is the edge.
  expect(rule).toEqual({ border: "1px", above: 1, below: 1 });
  await expect(stepper.locator("> *")).toHaveCount(2);
  await expect(stepper).toHaveText("", { useInnerText: true });
  await expect(stepper.locator(".steparrow > svg.stepmark")).toHaveCount(2);
  const [up, down] = [(await previous.boundingBox())!, (await next.boundingBox())!];
  for (const box of [up, down]) {
    expect([box.width, box.height]).toEqual([24, 24]);
  }
  expect(up.y).toBe(down.y);
  expect(up.x + up.width).toBeLessThanOrEqual(down.x);
  const nextX = await nextAt();
  // Each arrow has a card as a switch has, after the same wait and with no
  // native tooltip: its name, where it goes and its key as this platform writes it.
  const card = grid.getByRole("tooltip");
  await expect(next).not.toHaveAttribute("title");
  await next.hover();
  await expect(card.getByText("Next difference", { exact: true })).toBeVisible();
  await expect(card.getByText("Go to the next difference.", { exact: true })).toBeVisible();
  await expect(card.getByText(mac ? "Keys: ⌥F5." : "Keys: Alt+F5.", { exact: true })).toBeVisible();
  await previous.hover();
  await expect(card.getByText("Previous difference", { exact: true })).toBeVisible();
  await expect(
    card.getByText("There is no difference before the cursor.", { exact: true }),
  ).toBeVisible();
  await expect(
    card.getByText(mac ? "Keys: ⇧⌥F5." : "Keys: Shift+Alt+F5.", { exact: true }),
  ).toBeVisible();
  // Each arrow's card opens under that arrow.
  const under = async (arrow: Locator): Promise<void> => {
    const [at, opened] = [(await arrow.boundingBox())!, (await card.boundingBox())!];
    expect(opened.y).toBeGreaterThanOrEqual(at.y + at.height);
    expect(opened.x).toBeLessThanOrEqual(at.x);
    expect(opened.x + opened.width).toBeGreaterThanOrEqual(at.x + at.width);
  };
  await under(previous);
  await next.hover();
  await expect(card.getByText("Next difference", { exact: true })).toBeVisible();
  await under(next);
  await grid.locator(".paths").hover();
  await expect(card).toBeHidden();

  // A click on next goes where Alt+F5 goes, and the arrow stays where it was.
  await next.click();
  await landedOn(grid, DIFFERENCES[FIRST]);
  await expect(stepper).toHaveText("", { useInnerText: true });
  expect(await nextAt()).toBe(nextX);
  // At the first, there is no way back, and that arrow is faded; there is a way on.
  await expect(previous).toBeDisabled();
  await expect(previous).toHaveCSS("opacity", "0.6");
  await expect(next).toHaveCSS("opacity", "1");
  await expect(next).toBeEnabled();
  await next.click();
  await landedOn(grid, DIFFERENCES[FIRST + 1]);
  expect(await nextAt()).toBe(nextX);
  await expect(previous).toBeEnabled();
  await previous.click();
  await landedOn(grid, DIFFERENCES[FIRST]);
  await expect(previous).toBeDisabled();
  // On to the last: there is a way back, and no way on.
  for (let at = FIRST + 1; at <= LAST; at++) {
    await next.click();
    await landedOn(grid, DIFFERENCES[at]);
  }
  await expect(next).toBeDisabled();
  // The card under the pointer says the arrow went off.
  await expect(
    card.getByText("There is no difference after the cursor.", { exact: true }),
  ).toBeVisible();
  expect(await nextAt()).toBe(nextX);
  await expect(previous).toBeEnabled();
  expect(await offTheBarsLine(grid)).toBeLessThan(4);

  // Escape puts the cursor away, though the focus is still on the arrow just
  // clicked, and the next click starts again at the first difference.
  await previous.click();
  await previous.click();
  await next.click();
  await landedOn(grid, DIFFERENCES[LAST - 1]);
  await expect(next).toBeFocused();
  // The Tab order in the frame: All, Differences, ⌄, ↑, ↓.
  await statusTab(grid, "All").focus();
  for (const stop of [statusTab(grid, "Differences"), kindsButton(grid), previous, next]) {
    await window.keyboard.press("Tab");
    await expect(stop).toBeFocused();
  }
  await window.keyboard.press("Escape");
  await expect(grid.getByTestId("difference-cursor")).toBeHidden();
  expect(await nextAt()).toBe(nextX);
  await next.click();
  await landedOn(grid, DIFFERENCES[FIRST]);
});

/**
 * The count of the Differences tab lights with the arrows (ADR-0069): its first
 * number is underlined while the pointer is on an arrow, with All lit and with
 * Differences lit. A click's focus does not keep it, and a filter takes it away.
 */
test("the Differences count is underlined while the pointer is on an arrow", async ({
  front,
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const next = grid.getByRole("button", { name: "Next difference", exact: true });
  const number = statusTab(grid, "Differences").locator(".n");
  const of = statusTab(grid, "Differences").locator(".of");
  const underlined = (): Promise<void> => expect(number).toHaveCSS("text-decoration-line", "underline");
  const plain = (): Promise<void> => expect(number).toHaveCSS("text-decoration-line", "none");

  await plain();
  const before = await grid.locator(".bar .statusswitch").boundingBox();
  // With All lit.
  await viewLit(grid, "All");
  await next.hover();
  await underlined();
  // Nothing in the bar moves, and the underline is 2px, 4px off.
  expect(await grid.locator(".bar .statusswitch").boundingBox()).toEqual(before);
  await expect(number).toHaveCSS("text-decoration-thickness", "2px");
  await expect(number).toHaveCSS("text-underline-offset", "4px");
  if ((await of.count()) > 0) {
    await expect(of).toHaveCSS("text-decoration-line", "none");
  }
  await grid.locator(".paths").hover();
  await plain();
  // With Differences lit.
  await differencesOnly(grid);
  await next.hover();
  await underlined();
  // A click moves the pointer away: the focus the click gave does not keep it.
  await next.click();
  await grid.locator(".paths").hover();
  await expect(next).toBeFocused();
  await plain();
  // Under a filter, the arrows go through other rows: nothing is underlined.
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await standsAside(grid);
  await next.hover();
  await plain();
});

/**
 * The keyboard gives the same underline (ADR-0069): Tab onto an arrow lights
 * the Differences count. A click's focus, then Alt+F5 from the grid, does not.
 */
test("the Differences count is underlined while an arrow has keyboard focus, not after a click", async ({
  front,
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const next = grid.getByRole("button", { name: "Next difference", exact: true });
  const number = statusTab(grid, "Differences").locator(".n");
  await grid.locator(".paths").hover();
  await expect(number).toHaveCSS("text-decoration-line", "none");

  // Tab from the Differences tab until an arrow has the focus.
  await statusTab(grid, "Differences").focus();
  for (let tabs = 0; tabs < 6 && !(await grid.locator(".steparrow:focus").count()); tabs += 1) {
    await window.keyboard.press("Tab");
  }
  await expect(grid.locator(".steparrow:focus")).toHaveCount(1);
  await expect(number).toHaveCSS("text-decoration-line", "underline");

  // Click, move the pointer away, press the difference key: nothing is underlined.
  await next.click();
  await grid.locator(".paths").hover();
  await expect(next).toBeFocused();
  await press(window, "Alt+F5");
  await expect(number).toHaveCSS("text-decoration-line", "none");
});

/** *Swap Sides* on the path row's divider (ADR-0067, ADR-0070). */
function swapSides(grid: FrameLocator): Locator {
  return grid.getByRole("button", { name: "Swap Sides" });
}

/**
 * *Swap Sides* is on the divider between the two paths (ADR-0070), and not in
 * the editor title bar. A press [[exchange]]s the sides (ADR-0067): the old
 * right file is on the left, the counts are of the new direction, so what was
 * removed is added, and the ghost an apply stands is over both panes while it
 * runs. A second press, from the palette, gives the first order back. The
 * viewer's spec holds that a viewer has no such button.
 */
test("Swap Sides puts the right file on the left and counts the other direction", async ({
  front,
  app,
  window,
}) => {
  await resize(app, window, WIDTH);
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  const leftField = grid.getByRole("combobox", { name: "Left file path", exact: true });
  const rightField = grid.getByRole("combobox", { name: "Right file path", exact: true });
  await expect(leftField).toHaveAttribute("title", new RegExp(`${basename(left)}$`));

  const exchangeButton = swapSides(grid);
  await expect(exchangeButton).toBeEnabled();
  await expect(
    titleButtons(window).and(window.getByRole("button", { name: "Swap Sides" })),
  ).toHaveCount(0);
  // The seam between the two paths is the button: right of the left side's
  // path, left of the right side's browse button, 28×24, the full height of
  // the path row, and its edges the grid divider's at an even and at an
  // uneven split (ADR-0070).
  const at = await box(exchangeButton);
  const field = await box(leftField);
  const browse = await box(grid.getByRole("button", { name: "Browse for the right file" }));
  expect(at.x).toBeGreaterThanOrEqual(field.x + field.width);
  expect(at.x + at.width).toBeLessThanOrEqual(browse.x);
  expect(Math.abs(at.y + at.height / 2 - (browse.y + browse.height / 2))).toBeLessThan(2);
  const segments = grid.getByTestId("pane-divider");
  const seamIsTheDivider = async () => {
    const [button, row, split] = await Promise.all(
      [exchangeButton, segments.first(), segments.nth(2)].map(box),
    );
    expect(button.width).toBe(28);
    expect(button.height).toBe(24);
    expect(button.y).toBe(row.y);
    expect(button.height).toBe(row.height);
    expect(Math.abs(button.x - split.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(button.x + button.width - (split.x + split.width))).toBeLessThanOrEqual(0.5);
  };
  await expect(seamIsTheDivider).toPass();
  await drag(window, segments.last(), -97);
  await expect(seamIsTheDivider).toPass();
  // A hover lights the whole button, in the toolbar's hover fill.
  const look = () => exchangeButton.evaluate((element) => getComputedStyle(element).background);
  const resting = await look();
  await exchangeButton.hover();
  await expect.poll(look).not.toBe(resting);
  await even(segments.last());

  const ghosts = await watchPaneGhosts(grid);
  await exchangeButton.click();
  await counted(grid, { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added });
  await expect(leftField).toHaveAttribute("title", new RegExp(`${basename(right)}$`));
  await expect(rightField).toHaveAttribute("title", new RegExp(`${basename(left)}$`));
  // Each file side can still be pointed at another file.
  for (const side of ["left", "right"]) {
    await expect(grid.getByRole("button", { name: `Browse for the ${side} file` })).toBeEnabled();
  }
  await expect(leftField).toBeEditable();
  const ghosted = await ghosts();
  expect(ghosted).toHaveLength(1);
  expect(ghosted[0]!.card[2]).toBe("Swap Sides");
  expect(ghosted[0]!.over).toEqual({ left: true, right: true });

  await runCommand(window, "Captain Grid: Swap Sides");
  await counted(grid, COUNTS);
  await expect(leftField).toHaveAttribute("title", new RegExp(`${basename(left)}$`));
  await expect(rightField).toHaveAttribute("title", new RegExp(`${basename(right)}$`));
});

/**
 * The *Swap Sides* seam's focus ring is inside the seam, so the path row's
 * edges do not cut it. In a high-contrast theme, its two edges are the
 * theme's contrast border (ADR-0070).
 */
test("the Swap Sides seam has its focus ring inside it and the contrast border in high contrast", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  const seam = swapSides(grid);
  await expect(seam).toBeEnabled();

  // From the left path, Tab goes to the seam, with the keyboard's focus ring inside it.
  await grid.getByRole("combobox", { name: "Left file path", exact: true }).focus();
  await window.keyboard.press("Tab");
  await expect(seam).toBeFocused();
  await expect(seam).toHaveCSS("outline-style", "solid");
  await expect(seam).toHaveCSS("outline-offset", "-2px");
  await expect(seam).toHaveCSS("outline-color", await tokenInk(seam, "--vscode-focusBorder"));

  try {
    userSettings({ "workbench.colorTheme": "Default High Contrast" });
    await expect
      .poll(() =>
        grid.locator("body").evaluate((body) => body.classList.contains("vscode-high-contrast")),
      )
      .toBe(true);
    const border = await tokenInk(seam, "--vscode-contrastBorder");
    await expect(seam).toHaveCSS("border-left-color", border);
    await expect(seam).toHaveCSS("border-right-color", border);
  } finally {
    userSettings();
  }
});

/**
 * A `/compare` link with a `reply` id, as an agent's `captain-grid compare`
 * sends (ADR-0066): the comparison opens as any other does, and its reply is
 * the summary and the key the engine proposed — no cell value — written under
 * that id. The counts are the pair's, as `COUNTS` above has them; the viewer's
 * spec of the same name holds the other side to parity.
 */
test("a link with a reply id opens the comparison and writes its reply", async ({ window }) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const id = randomUUID();

  await openLink(window, "compare", { left, right, reply: id });

  await counted(activeWebview(window), COUNTS);
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      kind: "comparison",
      link: expect.stringContaining(`/compare?left=`),
      summary: {
        rows: 10,
        unchanged: 4,
        changed: 2,
        added: 1,
        removed: 3,
        columns: { price: { changed: 1, minor: 0 }, qty: { changed: 1, minor: 0 } },
        added_columns: [],
        removed_columns: [],
        unreadable_columns: [],
      },
      key: { columns: ["order_id"], origin: "proposed" },
    });
});

/**
 * A `/compare` link with `tab=false`, as `captain-grid compare --no-tab` sends:
 * a [[check]] (ADR-0066, amendment *a check gets the reply and opens no
 * tab*). Its reply is the tab call's, and no tab opens. With a tab of the pair
 * open behind another tab, a check leaves both as they are: the tab in front
 * stays in front. A key column the files do not have is only a
 * `key_not_found` reply. The viewer's spec of the same name holds the other
 * side to parity.
 */
test("a link with tab=false writes the comparison's reply and opens no tab", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const pairTab = window.getByRole("tab", { name: `${basename(left)} ↔ ${basename(right)}` });
  const id = randomUUID();

  await openLink(window, "compare", { left, right, tab: "false", reply: id });

  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      kind: "comparison",
      link: expect.not.stringContaining("tab="),
      summary: {
        rows: 10,
        unchanged: 4,
        changed: 2,
        added: 1,
        removed: 3,
        columns: { price: { changed: 1, minor: 0 }, qty: { changed: 1, minor: 0 } },
        added_columns: [],
        removed_columns: [],
        unreadable_columns: [],
      },
      key: { columns: ["order_id"], origin: "proposed" },
    });
  await expect(pairTab).toHaveCount(0);

  // A tab of the pair, and a viewer of the left file in front of it.
  await openLink(window, "compare", { left, right });
  await counted(activeWebview(window), COUNTS);
  await openLink(window, "view", { file: left });
  const inFront = window.getByRole("tab", { name: basename(left), exact: true });
  await expect(inFront).toHaveAttribute("aria-selected", "true");

  const again = randomUUID();
  await openLink(window, "compare", { left, right, tab: "false", reply: again });
  await expect
    .poll(() => linkReply(again), { timeout: 15_000 * PACE })
    .toMatchObject({ kind: "comparison", summary: { changed: 2 } });
  const missing = randomUUID();
  await openLink(window, "compare", { left, right, key: "region", tab: "false", reply: missing });
  await expect
    .poll(() => linkReply(missing), { timeout: 15_000 * PACE })
    .toMatchObject({ version: 1, error: { code: "key_not_found" } });

  await expect(inFront).toHaveAttribute("aria-selected", "true");
  await expect(pairTab).toHaveCount(1);
  await expect(pairTab).toHaveAttribute("aria-selected", "false");
});

/**
 * A `/compare` link with a side at a git version, as `captain-grid changes`
 * sends (ADR-0066): the left side is the file as git holds it at `HEAD`, read
 * through the git extension and named as source control names it, and the
 * right is the file on disk, which the test overwrites. The UI suite runs with
 * git off, so this test turns it on, over a repository of its own in a folder
 * of the workspace, which git finds by its scan.
 */
test("a link with a side at a git version compares the file at HEAD with the file on disk, or says git holds none", async ({
  window,
}) => {
  const { repo, file, right } = await changedInGit(window);
  userSettings({ "git.enabled": true });
  try {
    const id = randomUUID();
    await openLink(window, "compare", { left: file, leftRef: "HEAD", right: file, reply: id });

    await expect(
      window.getByRole("tab", { name: "orders.xlsx (HEAD) ↔ orders.xlsx", selected: true }),
    ).toBeVisible({ timeout: 30_000 * PACE });
    await counted(activeWebview(window), COUNTS);
    await expect
      .poll(() => linkReply(id), { timeout: 15_000 * PACE })
      .toMatchObject({
        version: 1,
        kind: "comparison",
        link: expect.stringContaining("&leftRef=HEAD&"),
        summary: { rows: 10, unchanged: 4, changed: 2, added: 1, removed: 3 },
        key: { columns: ["order_id"], origin: "proposed" },
      });

    // Swap Sides (ADR-0067): the committed side takes its title, its read-only
    // state and its sheet to the right, and the file on disk comes to the left.
    const grid = activeWebview(window);
    const sheets = async () => ({
      left: await sheetTabs(grid, "Left").getByRole("tab", { selected: true }).textContent(),
      right: await sheetTabs(grid, "Right").getByRole("tab", { selected: true }).textContent(),
    });
    const before = await sheets();
    await swapSides(grid).click();
    await expect(
      window.getByRole("tab", { name: "orders.xlsx ↔ orders.xlsx (HEAD)", selected: true }),
    ).toBeVisible();
    await counted(grid, { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added });
    await expect(grid.getByRole("combobox", { name: /file path$/ })).toHaveCount(0);
    await expect(grid.locator(".paths .pathbox").nth(1)).toHaveText(/orders\.xlsx \(HEAD\)/);
    expect(await sheets()).toEqual({ left: before.right, right: before.left });

    // A file git does not track opens no tab, and its reply says why.
    const untracked = join(repo, "new.xlsx");
    copyFileSync(right, untracked);
    const failed = randomUUID();
    await openLink(window, "compare", {
      left: untracked,
      leftRef: "HEAD",
      right: untracked,
      reply: failed,
    });
    await expect
      .poll(() => linkReply(failed), { timeout: 15_000 * PACE })
      .toMatchObject({
        version: 1,
        error: {
          code: "not_in_git",
          message: expect.stringMatching(/^git holds no new\.xlsx at HEAD\./),
        },
      });
    await expect(window.getByRole("tab", { name: /^new\.xlsx/ })).toHaveCount(0);
  } finally {
    userSettings();
  }
});

/**
 * A [[check]] of a git version, as `captain-grid changes --no-tab` sends
 * (ADR-0066, amendment *a check gets the reply and opens no tab*): the left
 * side is read through the git extension, as for a tab, and the reply is the
 * tab call's, with the git version in its link and no `tab=false`. No tab
 * opens. A file that git does not track gives `not_in_git`, as a tab call
 * does, and opens no tab either.
 */
test("a link with tab=false and a side at a git version writes the reply and opens no tab", async ({
  window,
}) => {
  const { repo, file, right } = await changedInGit(window);
  userSettings({ "git.enabled": true });
  try {
    const id = randomUUID();
    await openLink(window, "compare", {
      left: file,
      leftRef: "HEAD",
      right: file,
      tab: "false",
      reply: id,
    });
    await expect
      .poll(() => linkReply(id), { timeout: 30_000 * PACE })
      .toMatchObject({
        version: 1,
        kind: "comparison",
        link: expect.stringMatching(/&leftRef=HEAD&(?!.*tab=)/),
        summary: { rows: 10, unchanged: 4, changed: 2, added: 1, removed: 3 },
        key: { columns: ["order_id"], origin: "proposed" },
      });
    await expect(window.getByRole("tab", { name: /orders\.xlsx/ })).toHaveCount(0);

    const untracked = join(repo, "new.xlsx");
    copyFileSync(right, untracked);
    const failed = randomUUID();
    await openLink(window, "compare", {
      left: untracked,
      leftRef: "HEAD",
      right: untracked,
      tab: "false",
      reply: failed,
    });
    await expect
      .poll(() => linkReply(failed), { timeout: 15_000 * PACE })
      .toMatchObject({
        version: 1,
        error: {
          code: "not_in_git",
          message: expect.stringMatching(/^git holds no new\.xlsx at HEAD\./),
        },
      });
    await expect(window.getByRole("tab", { name: /new\.xlsx/ })).toHaveCount(0);
  } finally {
    userSettings();
  }
});

/**
 * A repository of its own in a folder of the workspace, which git finds by its
 * scan: `orders.xlsx` committed as the pair's left workbook, then overwritten
 * on disk by its right one. Git is still off; the test turns it on.
 */
async function changedInGit(window: Page): Promise<{ repo: string; file: string; right: string }> {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const repo = join(WORKSPACE, "repo");
  rmSync(repo, { recursive: true, force: true });
  mkdirSync(repo);
  const file = join(repo, "orders.xlsx");
  copyFileSync(left, file);
  for (const args of [
    ["init", "--quiet"],
    ["add", "orders.xlsx"],
    ["-c", "user.name=e2e", "-c", "user.email=e2e@example.com", "commit", "--quiet", "-m", "old"],
  ]) {
    execFileSync("git", args, { cwd: repo });
  }
  copyFileSync(right, file);
  return { repo, file, right };
}

/** A click on the changed `orders.xlsx` in the Source Control view: VS Code's *Open Changes*. */
async function openChanges(window: Page): Promise<void> {
  await runCommand(window, "Source Control: Focus on Changes View");
  const change = window
    .locator(".part.sidebar")
    .getByRole("treeitem", { name: /orders\.xlsx/ })
    .first();
  await expect(change).toBeVisible({ timeout: 30_000 * PACE });
  await change.click();
}

/**
 * *Open Changes* on a [[binary table]] with no setting (ADR-0075): Captain
 * Grid is the file's default editor, so its changes open as a comparison of
 * the version in the index against the file on disk, and VS Code's diff,
 * which would show nothing, closes.
 *
 * VS Code before 1.130 draws the diff with the custom editor instead, one side
 * at a time (`diffSide`). Run there with `CODE=` (a VS Code 1.105 app
 * bundle), the same test holds that no viewer opens for either side.
 */
test("Open Changes on a changed xlsx with no setting opens a comparison", async ({ window }) => {
  await changedInGit(window);
  userSettings({ "git.enabled": true });
  try {
    await openChanges(window);
    await expect(
      window.getByRole("tab", { name: "orders.xlsx (Index) ↔ orders.xlsx", selected: true }),
    ).toBeVisible({ timeout: 30_000 * PACE });
    await counted(activeWebview(window), COUNTS);
    await expect(window.getByRole("tab", { name: /Working Tree/ })).toHaveCount(0);
    // One comparison and no viewer, on VS Code before 1.130 too (CODE=).
    await expect(window.locator(".tabs-container").getByRole("tab")).toHaveCount(1);
  } finally {
    userSettings();
  }
});

/**
 * A user who has set `.xlsx` to open as text: the setting wins over the
 * default, and Captain Grid takes no comparison (ADR-0075).
 *
 * The viewer that this test waits for is VS Code's fallback, not Captain
 * Grid taking the diff. VS Code's own diff of a binary file does not stay a
 * text diff. VS Code 1.140 and later replace it with the first editor other
 * than text that matches the modified side (`getBinaryDiffFallbackEditor`).
 * VS Code does not read the setting for this, and that editor is the viewer
 * of the file on disk. So the test waits for that viewer. By then the tab
 * watcher has had VS Code's diff tab, and the test finds no comparison.
 *
 * Soon after a window opens, VS Code can take its text editor in place of the
 * viewer, which then says the file is binary. Seen in the container's runs:
 * VS Code does not yet know the viewer when it picks. That fallback ends the
 * diff tab too, so the test takes either one.
 */
test("Open Changes on a changed xlsx set to open as text opens no comparison, only VS Code's binary fallback", async ({
  window,
}) => {
  await changedInGit(window);
  userSettings({
    "git.enabled": true,
    "workbench.editorAssociations": { "*.xlsx": "default" },
  });
  try {
    await openChanges(window);
    const tab = window.getByRole("tab", { name: /^orders\.xlsx/, selected: true });
    await expect(tab).toBeVisible({ timeout: 30_000 * PACE });
    const viewer = activeWebview(window)
      .getByTestId("column-header")
      .filter({ hasText: "customer" });
    const binary = window.getByText(
      /^The file is not displayed in the text editor because it is either binary/,
    );
    await expect.poll(async () => (await viewer.count()) + (await binary.count())).toBe(1);
    await expect(window.getByRole("tab", { name: /↔/ })).toHaveCount(0);
    await expect(window.locator(".tabs-container").getByRole("tab")).toHaveCount(1);
  } finally {
    userSettings();
  }
});

/**
 * A comparison's [[filter bar]] (ADR-0062), over the same pair: `acme` is only
 * in Acme Metals' unchanged row A-1001, which the differences lens collapses, and
 * `47.5` only in the right file's price of A-1004, whose left is 45. Each file
 * is asked the whole filter, so both rows are let through, each with its
 * partner, and nothing else is drawn, collapsed or not.
 */
const COMPARISON_FILTER = "acme or 47.5";

/** The pair compared, on the view of the differences, and its filter box. */
async function compareFiltered(
  window: Page,
): Promise<{ grid: FrameLocator; filterBox: Locator; left: string; right: string }> {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  await differencesOnly(grid);
  return { grid, filterBox: grid.getByRole("textbox", { name: "Filter" }), left, right };
}

/** The comparison's filter on screen: A-1001 and A-1004 in both panes, and no other row. */
async function expectComparisonFiltered(grid: FrameLocator): Promise<void> {
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(2);
  await expect(grid.getByText("A-1004", { exact: true })).toHaveCount(2);
  for (const gone of ["A-1003", "A-1005", "Z-7000", "Borel Ltd"]) {
    await expect(grid.getByText(gone, { exact: true })).toHaveCount(0);
  }
  await expect(runs(grid).getByRole("button", { name: /unchanged rows?$/ })).toHaveCount(0);
}

test("a comparison's filter shows the rows either file lets through, each with its partner", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  const tabs = [statusTab(grid, "All"), statusTab(grid, "Differences")];
  for (const each of tabs) {
    await expect(each).not.toHaveAttribute("aria-disabled");
  }

  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");

  await expectComparisonFiltered(grid);
  // The switch stands aside while the filter shows every row it lets through:
  // no tab is said to be pressed. It keeps its view, which shows again below.
  await standsAside(grid);
  // No Copy as Python in a comparison: its rows are pairs.
  await expect(grid.getByRole("button", { name: /as Python$/ })).toHaveCount(0);
  // The summary is still the whole comparison's.
  await counted(grid, COUNTS);

  // Emptied, with no Enter: back on the differences, as the switch was.
  await filterBox.selectText();
  await filterBox.press("Backspace");

  for (const each of tabs) {
    await expect(each).not.toHaveAttribute("aria-disabled");
  }
  await viewLit(grid, "Differences");
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(0);
  await expect(
    runs(grid).getByRole("button", { name: "2 unchanged rows", exact: true, expanded: false }),
  ).toHaveCount(2);
});

/** One pane's header of `column`: the left pane's or the right pane's. */
function paneHeader(grid: FrameLocator, column: string, side: "left" | "right"): Locator {
  return grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText(column, { exact: true }) })
    .nth(side === "left" ? 0 : 1);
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

/**
 * A comparison's bar says how many rows a filter shows, at each filter, with
 * the viewer's wording (ADR-0062, a comparison counts its filter's rows). The
 * pair has 10 aligned rows (`COUNTS`), nine of them with an id that holds `a-1`.
 * That second number stays the same whatever a status switch or a column
 * filter leaves out. `viewer.spec.ts` checks the viewer's count (parity).
 */
test("a comparison's bar counts the rows a filter shows, of all the aligned rows", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await compareFiltered(window);
  const { status, said, drawn } = await listenToStatus(grid);

  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);
  // The box with the focus takes the count's room, even in a roomy bar.
  await filterBox.blur();
  await expectCountDrawn(status, "2 of 10 rows");
  await expectHeard(status, "2 of 10 rows.");
  // The running text reached the page before the count, a screen reader, and the eye.
  expect(await said()).toContain("Filtering… Esc stops it.");
  expect((await drawn()).some((text) => text.startsWith("Filtering…"))).toBe(true);

  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expectHeard(status, "No row matches the filter. 0 of 10 rows.");
  await filterBox.blur();
  await expectCountDrawn(status, "0 of 10 rows");
  await expectHeard(status, "No row matches the filter. 0 of 10 rows.");

  await filterBox.selectText();
  await filterBox.press("Backspace");
  await expect(status).toHaveText("");

  // Under Differences, which leaves rows out, the second number is the same.
  await viewLit(grid, "Differences");
  await filterBox.fill("a-1");
  await filterBox.press("Enter");
  await expectHeard(status, "9 of 10 rows.");

  // And under a column filter, which leaves out all but one row.
  const count = grid.locator(".differing.changed").first();
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await expectHeard(status, "1 of 10 rows.");
  await count.click();
  await expectHeard(status, "9 of 10 rows.");
});

/**
 * When a filter leaves no row, a card over both panes names the filter and both
 * files, and the bar's status says the result, once. The card has no status role,
 * and hides the filter from a screen reader. *Clear filter* comes after the bar
 * and before the grid, acts as the × does, and puts the focus in the box.
 * `viewer.spec.ts` checks the same (parity).
 */
test("a comparison's filter with no match shows the no-match card, and Clear filter takes it away", async ({
  window,
}) => {
  const { grid, filterBox, left, right } = await compareFiltered(window);
  const { status, said } = await listenToStatus(grid);
  await filterBox.fill("no such word");
  await filterBox.press("Enter");

  const card = noMatchCard(grid);
  await expect(card).toContainText("No row matches no such word");
  await expect(card).toContainText(
    `Asked of both files: ${basename(left)} and ${basename(right)}.`,
  );
  await expect(card.getByText("no such word")).toHaveAttribute("aria-hidden", "true");
  await expect(card).not.toHaveAttribute("role");
  await expectHeard(status, "No row matches the filter. 0 of 10 rows.");
  const result = (await said()).filter((text) => text.includes("No row matches"));
  expect(result).toHaveLength(1);

  await tabIntoGrid(window, grid, 0, { rows: false });

  await card.getByRole("button", { name: "Clear filter" }).click();
  await expect(card).toHaveCount(0);
  await expect(filterBox).toBeFocused();
  await expect(filterBox).toHaveValue("");
  await expect(status).toHaveText("");
});

/**
 * The old card stays until the next answer comes, so the panes do not flash, and
 * goes when a filter finds rows. It is on the Rows page only.
 */
test("the no-match card stays until the answer comes, goes with rows, and is on the Rows page only", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  const card = noMatchCard(grid);
  await expect(card).toContainText("no such word");

  const removed = grid.locator(".middle").evaluate((middle) => {
    const gone = { times: 0 };
    new MutationObserver((changes) => {
      gone.times += changes.flatMap((each) => Array.from(each.removedNodes)).length;
    }).observe(middle, { childList: true });
    Object.assign(middle, { gone });
  });
  await removed;
  await filterBox.fill("nothing at all");
  await filterBox.press("Enter");
  await expect(card).toContainText("nothing at all");
  const times = await grid
    .locator(".middle")
    .evaluate((middle) => (middle as unknown as { gone: { times: number } }).gone.times);
  expect(times).toBe(0);

  await pickPage(window, grid, "Columns");
  await expect(card).toBeHidden();
  await pickPage(window, grid, "Rows");
  await expect(card).toBeVisible();

  await filterBox.fill(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);
  await expect(card).toHaveCount(0);
});

/**
 * A very long filter stops at 3 lines with `…`, and the button stays in view.
 * The whole filter stays in the box. `viewer.spec.ts` checks the same (parity).
 */
test("a comparison's no-match card cuts a long filter at 3 lines, and its button stays in view", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  const long = Array.from({ length: 60 }, (_, at) => `word${at}`).join(" or ");
  await filterBox.fill(long);
  await filterBox.press("Enter");
  await expectLongFilterCut(noMatchCard(grid));
  await expect(filterBox).toHaveValue(long);
});

/**
 * Part of the filter was not asked of a file (ADR-0062): the card does not say
 * that both files were asked, and the hint under the box still names each
 * condition left out.
 */
test("the no-match card says which file was not asked all of the filter", async ({ window }) => {
  const left = join(WORKSPACE, "nomatch-part-left.csv");
  const right = join(WORKSPACE, "nomatch-part-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,channel\n1,ann,web\n2,bob,mail\n");
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const card = noMatchCard(grid);

  const asked = async (filter: string, line: string, hint: string): Promise<void> => {
    await filterBox.fill(filter);
    await filterBox.press("Enter");
    await expect(card).toContainText(line);
    await expect(grid.getByText(hint, { exact: true })).toBeVisible();
  };

  await asked(
    "[channel] = none",
    "Not all of it was asked of the left file.",
    "Not asked of the left file: [channel] = none.",
  );
  await asked(
    "[region] = none",
    "Not all of it was asked of the right file.",
    "Not asked of the right file: [region] = none.",
  );
  await asked(
    "[region] = none and [channel] = none",
    "Not all of it was asked of each file.",
    "Not asked of the left file: [channel] = none. Not asked of the right file: [region] = none.",
  );
  // The hint keeps its place with the focus gone from the box.
  await card.getByRole("button", { name: "Clear filter" }).focus();
  await expect(grid.locator("#filternote")).toContainText("Not asked of the right file");

  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expect(card).toContainText(
    `Asked of both files: ${basename(left)} and ${basename(right)}.`,
  );
});

/**
 * A long hint for two files uses the room to the tab's edge and stays on one
 * line where the tab has the room, so it does not cover the column names.
 */
test("a long hint of what was left out stays on one line, over no column name", async ({
  window,
}) => {
  const left = join(WORKSPACE, "nomatch-hint-left.csv");
  const right = join(WORKSPACE, "nomatch-hint-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,channel\n1,ann,web\n2,bob,mail\n");
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.fill("[region] = northern-europe and [channel] = web-and-telephone-orders");
  await filterBox.press("Enter");

  const note = grid.locator("#filternote");
  await expect(note).toContainText("Not asked of the right file");
  await note.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const lines = await note.evaluate((node) => {
    const style = getComputedStyle(node);
    const edges = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    return (node.clientHeight - edges) / parseFloat(style.fontSize);
  });
  expect(lines).toBeLessThan(1.5);
  await expect(note).toBeInViewport({ ratio: 1 });
  const under = (await note.boundingBox())!;
  const name = (await grid.getByTestId("column-header").first().boundingBox())!;
  expect(under.y + under.height).toBeLessThanOrEqual(name.y + 1);
});

/**
 * For each time a run said *Filtering…* in the tab since the listen
 * (`listenToStatus`), whether it was drawn off the bar's line, after the box.
 */
async function runsOffLine(listen: {
  drawn: () => Promise<string[]>;
  offLine: () => Promise<boolean[]>;
}): Promise<boolean[]> {
  const drawn = await listen.drawn();
  const offLine = await listen.offLine();
  return offLine.filter((_, at) => drawn[at]!.startsWith("Filtering…"));
}

/**
 * A comparison's count is the answer to a filter, so a bar out of room first
 * makes it short, and lets it go late (ADR-0062, the count gets short first
 * and leaves late): at `fraction` it is `2/10`, and its hover card says
 * `2 of 10 rows`; it stays while *Go to column* keeps only its glyph, and
 * leaves at `countout`, before the columns button drops its label. The status
 * still says the whole count and the no-match sentence, the box keeps its
 * width, and the count comes back with the room. A viewer keeps its count
 * (`viewer.spec.ts`).
 */
test("out of room, a comparison's count gets short, stays while Go to column drops its words, then leaves, and the status still speaks", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await compareFiltered(window);
  const { status } = await listenToStatus(grid);
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await filterBox.blur();
  await expect.poll(() => barStageOf(grid)).toBe("full");
  await expectNoCountCard(grid, status, "2 of 10 rows");
  const box = await fieldWidth(grid);

  let width = await narrowTo(app, window, grid, "fraction", ROOMY_BAR);
  expect((await barSays(grid)).goTo).toBe("Go to column");
  await expectShortCount(grid, status, "2/10", "2 of 10 rows");
  await expectHeard(status, "2 of 10 rows.");

  width = await narrowTo(app, window, grid, "goto", width);
  expect((await barSays(grid)).goTo).toBe("");
  await expectCountDrawn(status, "2/10");

  width = await narrowTo(app, window, grid, "countout", width);
  expect((await barSays(grid)).goTo).toBe("");
  expect(await statusWidth(status)).toBe(1);
  expect(await fieldWidth(grid)).toBe(box);
  await expectHeard(status, "2 of 10 rows.");

  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expect(noMatchCard(grid)).toBeVisible();
  await expectHeard(status, "No row matches the filter. 0 of 10 rows.");
  await filterBox.blur();
  await expect.poll(() => barStageOf(grid)).toBe("countout");
  expect(await statusWidth(status)).toBe(1);

  // A little wider, the count is back: at `goto`, not at a later step.
  do {
    width += 12;
    expect(width, "the count comes back").toBeLessThan(ROOMY_BAR);
    await resize(app, window, width);
  } while ((await barSays(grid)).stage === "countout");
  expect((await barSays(grid)).stage).toBe("goto");
  await expectCountDrawn(status, "0/10");

  await resize(app, window, ROOMY_BAR);
  await expect.poll(() => barStageOf(grid)).toBe("full");
  await expectCountDrawn(status, "0 of 10 rows");
});

/**
 * Before `countout`, a run draws its text in the count's room, as a viewer
 * does: the whole sentence at `full`, and *Filtering…* alone from `fraction`
 * on. At `countout` and after, the count is out of the bar, so *Filtering…*
 * is drawn after the box, off the bar's line, and takes no room from it. The
 * status says the whole sentence at every step (ADR-0062).
 */
test("the bar draws Filtering… off its line only where the count has left it", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await compareFiltered(window);
  // A filter on keeps the count's room, so each step below is the one a run is drawn at.
  await filterBox.fill(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectHeard(grid.locator(".filterbar").getByRole("status"), "2 of 10 rows.");
  // Text not run keeps the box at its focus width, so the step stays as it is when Enter runs it.
  await filterBox.fill("a-1");
  const width = await narrowTo(app, window, grid, "goto", ROOMY_BAR);
  let listen = await listenToStatus(grid);
  await filterBox.press("Enter");
  await expectHeard(listen.status, "9 of 10 rows.");
  expect(await listen.said()).toContain("Filtering… Esc stops it.");
  expect(await runsOffLine(listen)).toEqual([false]);
  // In the count's room, *Filtering…* alone: the rest of the sentence is said, not drawn.
  const runs = (await listen.drawn()).filter((text) => text.startsWith("Filtering…"));
  expect(runs.length).toBeGreaterThan(0);
  expect(new Set(runs)).toEqual(new Set(["Filtering…"]));
  await expectCountDrawn(listen.status, "9/10");

  await filterBox.fill(COMPARISON_FILTER);
  await narrowTo(app, window, grid, "countout", width);
  const box = await fieldWidth(grid);
  listen = await listenToStatus(grid);
  await filterBox.press("Enter");
  await expectHeard(listen.status, "2 of 10 rows.");
  expect(await listen.said()).toContain("Filtering… Esc stops it.");
  expect(await runsOffLine(listen)).toEqual([true]);
  expect(await statusWidth(listen.status)).toBe(1);
  expect(await fieldWidth(grid)).toBe(box);
});

/**
 * The note under the box keeps the `--left` measured when it was said. The
 * count is at the right of the box, so its going does not move the box, and a
 * hint said before or at the `countout` step ends inside the tab.
 */
test("a long hint ends inside the tab while the count is out of the bar", async ({
  app,
  window,
}) => {
  const left = join(WORKSPACE, "narrow-hint-left.csv");
  const right = join(WORKSPACE, "narrow-hint-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,channel\n1,ann,web\n2,bob,mail\n");
  await resize(app, window, ROOMY_BAR);
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.fill("[region] = north and [channel] = web");
  await filterBox.press("Enter");
  const note = grid.locator("#filternote");
  await expect(note).toContainText("Not asked of the right file");
  await filterBox.blur();
  await narrowTo(app, window, grid, "countout", ROOMY_BAR);
  await expect(note).toBeInViewport({ ratio: 1 });

  // Said again with the focus in the box, where the bar is at a later step.
  await filterBox.fill("[region] = northern-europe and [channel] = web-and-telephone-orders");
  await filterBox.press("Enter");
  await expect(note).toContainText("northern-europe");
  await filterBox.blur();
  await expect.poll(() => barStageOf(grid)).toBe("countout");
  await expect(note).toBeInViewport({ ratio: 1 });
});

/**
 * With a column count pressed, the column filter can be why no row is left, so
 * the card says it is on. *Clear filter* does only what it says: the count stays
 * pressed, and shows its rows.
 */
test("the no-match card says that the column filter is on, and Clear filter leaves it on", async ({
  window,
}) => {
  const left = join(WORKSPACE, "nomatch-column-left.csv");
  const right = join(WORKSPACE, "nomatch-column-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,rob\n");
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const card = noMatchCard(grid);
  const count = grid.locator(".differing.changed").first();

  await filterBox.fill("ann");
  await filterBox.press("Enter");
  await expect(grid.getByRole("gridcell", { name: "ann", exact: true })).toHaveCount(2);
  await expect(card).toHaveCount(0);

  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await expect(card).toContainText("With the column filter on.");
  await expect(card).toContainText("Asked of both files");

  await card.getByRole("button", { name: "Clear filter" }).click();
  await expect(card).toHaveCount(0);
  await expect(filterBox).toHaveValue("");
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await expect(grid.getByRole("gridcell", { name: "rob", exact: true })).toHaveCount(1);
  await expect(grid.getByRole("gridcell", { name: "ann", exact: true })).toHaveCount(0);

  // With no column filter on, the card has no such line.
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "false");
  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expect(card).toContainText("no such word");
  await expect(card).not.toContainText("column filter");
});

/** The identical-files card and the no-match card never show together. */
test("two identical files show one card under a filter with no match", async ({ window }) => {
  const left = join(WORKSPACE, "nomatch-identical-left.csv");
  const right = join(WORKSPACE, "nomatch-identical-right.csv");
  writeFileSync(left, "id,name\n1,a\n2,b\n");
  writeFileSync(right, "id,name\n1,a\n2,b\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.locator(".samecard")).toHaveCount(1);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expect(noMatchCard(grid)).toBeVisible();
  await expect(grid.locator(".samecard")).toHaveCount(1);

  await noMatchCard(grid).getByRole("button", { name: "Clear filter" }).click();
  await expect(noMatchCard(grid)).toHaveCount(0);
  await expect(grid.locator(".samecard")).toHaveCount(1);
});

/**
 * From 10,000 a comparison's count is short, as the status switch's is, and a
 * screen reader hears the exact numbers. `viewer.spec.ts` checks the same.
 */
test("a comparison's filter count is short from 10,000, and exact to a screen reader", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const left = "short-count-left.csv";
  const right = "short-count-right.csv";
  writeFileSync(
    join(WORKSPACE, left),
    longCsv(12_345, () => "x"),
  );
  writeFileSync(
    join(WORKSPACE, right),
    longCsv(12_345, (id) => (id <= 2 ? "y" : "x")),
  );
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(statusTab(grid, "All")).toHaveAccessibleName("All 12,345 rows");
  await expect(statusTab(grid, "All")).toHaveText("All12.3K");

  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.fill("[id] <= 10268");
  await filterBox.press("Enter");

  const status = grid.locator(".filterbar").getByRole("status");
  await filterBox.blur();
  await expectCountDrawn(status, "10.2K of 12.3K rows");
  await expect(status).toMatchAriaSnapshot("- status: 10,268 of 12,345 rows.");
});

/**
 * The filter box is in the bar, after the status switches and the arrows, and
 * no filter row is under the bar (ADR-0092). It has no copy icon, and its
 * status says nothing until a filter runs. With the focus, its placeholder says
 * that it filters both files. The `[` list opens under the box, over the
 * rows. `viewer.spec.ts` checks the viewer's box (parity).
 */
test("a comparison's filter box is in the bar, with no filter row, the box alone", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await expect(grid.locator(".filterline")).toHaveCount(0);
  await expect(grid.locator(".filterbar").getByRole("status")).toHaveText("");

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
    "Filter rows in both files, as [qty] > 10",
    COMPARISON_FILTER,
    false,
  );
  await expectComparisonFiltered(grid);
});

/**
 * With the focus, a comparison's filter box grows, the tools drop their words
 * to give it the room, and the status switch stays (ADR-0092), as in the
 * viewer (parity, `viewer.spec.ts`).
 */
test("a comparison's filter box grows with the focus, the tools drop their words, and the status switch stays", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectBoxGrowsWithFocus(
    app,
    window,
    grid,
    filterBox,
    grid.locator(".bar .statusswitch"),
    "",
  );
  await counted(grid, COUNTS);
});

/**
 * A focus that leaves a comparison's tab, to VS Code's tab strip or to the
 * Explorer, changes nothing in the filter bar; a click on a cell back in the
 * tab gives the room back, and the `[` picklist closes as the focus leaves.
 * The filter is `COMPARISON_FILTER` eight times, so that it wraps in the
 * focused box. The same as in the viewer (parity, `viewer.spec.ts`).
 */
test("a comparison's filter bar holds when the focus leaves the tab", async ({ window }) => {
  const { grid, filterBox } = await compareFiltered(window);
  await filterBox.fill(Array(8).fill(COMPARISON_FILTER).join(" or "));
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);

  await expectBarHoldsWhenFocusLeaves(
    window,
    grid,
    grid.getByRole("gridcell", { name: "Acme Metals", exact: true }).first(),
  );
});

/**
 * Out of room steps with the focus in a comparison's filter box, the groups
 * leave the bar one at a time, the arrows first, and come back when the box
 * loses the focus. The status switch stays, and Alt+F5 still walks the
 * differences while the arrows are out (ADR-0092), as in the viewer (parity,
 * `viewer.spec.ts`).
 */
test("out of room, a comparison's bar lets its groups go for the focused filter box, and Alt+F5 still works", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectGroupsLeaveForBox(
    app,
    window,
    grid,
    filterBox,
    grid.locator(".bar .statusswitch"),
    async () => {
      await press(window, "Alt+F5");
      await landedOn(grid, DIFFERENCES[FIRST]);
    },
  );
  await counted(grid, COUNTS);
});

/** *Clear Filter* from the key: the × without the mouse (`viewer.spec.ts` checks it there, parity). */
test("Clear Filter in a comparison empties the box from the grid, the box and a bar control, and its cards say the key", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectClearFilterKey(window, grid, {
    filterBox,
    cell: grid.getByText("A-1004", { exact: true }).first(),
    filter: COMPARISON_FILTER,
    filtered: () => expectComparisonFiltered(grid),
    all: () => expect(grid.getByText("A-1003", { exact: true }).first()).toBeVisible(),
  });
});

/**
 * The `?` is inside the filter box at its right edge, and the × comes in to its
 * left, as in the viewer (parity, `viewer.spec.ts`).
 */
test("a comparison's ? stays at the filter box's right edge while you type, and the × comes in to its left", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectHelpStaysAsClearComes(grid, filterBox, COMPARISON_FILTER);
});

/**
 * A pasted line break is a space, and Enter runs the filter and adds no line,
 * as in the viewer (parity, `viewer.spec.ts`).
 */
test("a line break pasted into a comparison's filter box is a space, and Enter adds no line", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectPastedBreaksAreSpaces(filterBox, "acme\r\nor\n\n47.5", COMPARISON_FILTER);

  await expectComparisonFiltered(grid);
});

/**
 * Tab into a comparison's filter box puts the caret at the end of a long
 * filter, which the box cuts while it does not have the focus, and Ctrl+F
 * selects all of it, as in the viewer (parity, `viewer.spec.ts`).
 */
test("Tab into a comparison's filter box puts the caret at the end, and Ctrl+F selects all", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectTabToTheEnd(
    grid,
    filterBox,
    "acme or 47.5 or [customer] contains metals or [price] > 3 or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains tools or [price] > 40 or [price] < 7 or zoë or renée or françois or zelda",
    grid.getByText("A-1004", { exact: true }).first(),
  );
});

/**
 * Without the focus, a filter that a comparison's filter box cuts with `…`
 * shows whole in a hover card; a filter the box shows whole has none, and nor
 * does the box with the focus, as in the viewer (parity, `viewer.spec.ts`).
 */
test("a hover card shows a filter that a comparison's filter box cuts, and only then", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectCutFilterCard(
    grid,
    filterBox,
    "acme",
    "acme or 47.5 or [customer] contains metals or [price] > 3 or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains tools or [price] > 40 or [price] < 7 or zoë or renée or françois or zelda",
    grid.getByText("A-1004", { exact: true }).first(),
  );
});

/**
 * While a comparison's filter box has the focus, all of its text is in view,
 * as in the viewer (parity, `viewer.spec.ts`).
 */
test("a comparison's filter box shows all of its text while it has the focus", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await compareFiltered(window);

  await expectBoxShowsAllText(
    grid,
    filterBox,
    Array.from({ length: 160 }, (_, n) => `word${n}`).join(" "),
    grid.getByText("A-1004", { exact: true }).first(),
  );
});

/**
 * A click after the text puts the caret at its end, and a recalled filter
 * shows whole, as in the viewer (parity, `viewer.spec.ts`).
 */
test("a click after a comparison's filter puts the caret at the end, and a recalled filter shows whole", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectClickAfterTextToTheEnd(
    filterBox,
    COMPARISON_FILTER,
    grid.getByText("A-1004", { exact: true }).first(),
  );
  await expectRecalledWhole(
    filterBox,
    Array.from({ length: 12 }, (_, n) => `w${n}`).join(" or "),
    COMPARISON_FILTER,
  );
});

/**
 * In a wrapped filter, ↑ and ↓ move the caret between its lines, and step to
 * an older or a newer filter only on the first or the last line. A one-line
 * filter steps as before, and the `[` list keeps its own ↑ and ↓. This is
 * the same as in the viewer (parity, `viewer.spec.ts`).
 */
test("↑ and ↓ move between the lines of a comparison's filter box, and recall on its first and last line", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectArrowsMoveBetweenLines(
    grid,
    filterBox,
    "acme",
    Array.from({ length: 100 }, (_, n) => `w${n}`).join(" or "),
    COMPARISON_FILTER,
  );
});

/**
 * The `[` list, the `?` card and the error note open under the bottom of a
 * comparison's grown filter box, as in the viewer (parity, `viewer.spec.ts`).
 */
test("the [ list, the ? card and the error note stay under a comparison's grown filter box", async ({
  front,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectUnderGrownBox(
    grid,
    filterBox,
    Array.from({ length: 6 }, (_, n) => `word${n}`).join(" or "),
  );
});

/**
 * *Refresh* is a glyph at every step, its word kept as its name and card,
 * as in the viewer (parity, `viewer.spec.ts`). A file that moved still says so
 * in words, on a tag joined to the glyph.
 */
test("a comparison's Refresh is a glyph named Refresh, joined to the tag when a file has moved", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, right } = await compareFiltered(window);
  expect(await barStageOf(grid)).toBe("full");
  await expectRefreshGlyph(grid);

  writeFileSync(right, readFileSync(right));

  await expectRefreshGlyph(grid, "Right changed");
  await expect(
    grid.getByRole("group", { name: "The right file has changed on disk." }),
  ).toBeVisible();
});

/**
 * The bar's parts stand 16px apart, and the arrows end the status switch's frame, so
 * they read as one group with what they move through (ADR-0062, ADR-0094).
 */
test("a comparison's bar parts stand 16px apart, and the arrows end the status switch's frame", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid } = await compareFiltered(window);
  await grid.getByText("A-1004", { exact: true }).first().click();
  await press(window, "Alt+F5");
  await expect(grid.locator(".bar .stepper")).toBeVisible();
  const spaces = await grid.locator(".bar").evaluate((bar) => {
    const at = (selector: string): DOMRect => bar.querySelector(selector)!.getBoundingClientRect();
    const start = bar.getBoundingClientRect().left + parseFloat(getComputedStyle(bar).paddingLeft);
    return {
      // The filter has its own row (ADR-0090): the page switch starts the
      // bar, and the counts stand a part's space after it.
      switchAtStart: Math.round(at(".pageswitch").left - start),
      switchToCounts: Math.round(at(".counts").left - at(".pageswitch").right),
      // The arrows end the status switch's frame, inside its 1px border and 1px padding.
      arrowsToFrameEnd: Math.round(at(".statusswitch").right - at(".stepper").right),
    };
  });
  expect(spaces).toEqual({ switchAtStart: 0, switchToCounts: 16, arrowsToFrameEnd: 2 });
  expect(await barPartsGap(grid)).toBe(16);
});

test("a comparison's bar drops its words one group at a time, and never wraps", async ({
  front,
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid } = await compareFiltered(window);
  const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
  const differences = statusTab(grid, "Differences");
  const differenceCount = COUNTS.changed + COUNTS.added + COUNTS.removed;
  const said = `Differences ${differenceCount}`;
  // The cursor on the first difference: the arrows say no place at any stage.
  await grid.getByText("A-1004", { exact: true }).first().click();
  await press(window, "Alt+F5");
  await expect(grid.getByTestId("difference-cursor")).toBeVisible();
  await expect(refresh).toHaveText("", { useInnerText: true });
  expect(await barStageOf(grid)).toBe("full");
  // Each tab says its word and its count (ADR-0108).
  await expect(differences).toHaveText(said, { useInnerText: true });
  const filterBox = grid.getByRole("textbox", { name: "Filter" });

  // Narrowed a step at a time: the steps come in order, each group's words go
  // from its step on, and the bar is one line at each.
  let width = ROOMY_BAR;
  let stage: BarStep = "full";
  const seen: BarStep[] = [stage];
  let arrowAt: number | undefined;
  while (stage !== "icons") {
    width -= 12;
    expect(width, "the bar reaches its last stage").toBeGreaterThan(400);
    await resize(app, window, width);
    // Read in one go, as the tab may lay the bar out again a moment after the window.
    const drawn = await grid.locator(".bar").evaluate((bar) => {
      const said = (selector: string): string =>
        (bar.querySelector<HTMLElement>(selector)?.innerText ?? "").trim();
      return {
        stage: bar.dataset.stage,
        refresh: said('[aria-label="Refresh"]'),
        differences: said(".statustab.differences").replace(/\s+/g, " "),
        // The switch's frame inside the bar's padding: the bar is no taller for it.
        switchesIn: (() => {
          const box = bar.querySelector(".statusswitch")!.getBoundingClientRect();
          const at = bar.getBoundingClientRect();
          const style = getComputedStyle(bar);
          return (
            box.top >= at.top + parseFloat(style.paddingTop) - 3 &&
            box.bottom <= at.bottom - parseFloat(style.paddingBottom) + 3
          );
        })(),
        // The words drawn: the other form of each is in the tab too, not drawn.
        words: [...bar.querySelectorAll<HTMLElement>(".statustab .barlabel")]
          .filter((word) => word.getClientRects().length > 0)
          .map((word) => word.innerText.trim()),
        arrows: [...bar.querySelectorAll<HTMLElement>(".stepper .steparrow")].map(
          (arrow) =>
            `${arrow.innerText.trim()}|${arrow.querySelector("svg.stepmark") ? "icon" : ""}`,
        ),
        // The two arrows side by side, each 24×24.
        sideBySide: (() => {
          const [up, down] = [...bar.querySelectorAll(".stepper .steparrow")].map((arrow) =>
            arrow.getBoundingClientRect(),
          );
          return (
            [up!, down!].every((box) => box.width === 24 && box.height === 24) &&
            up!.top === down!.top &&
            up!.right <= down!.left
          );
        })(),
        // Where the next arrow is, from the switch: it does not move from step to step.
        arrowAt: (() => {
          const arrow = bar.querySelector(".stepper .steparrow.next")!;
          const switches = bar.querySelector(".statusswitch")!;
          return Math.round(
            arrow.getBoundingClientRect().left - switches.getBoundingClientRect().right,
          );
        })(),
      };
    });
    arrowAt ??= drawn.arrowAt;
    expect(drawn.arrowAt, `the next arrow in place at ${width}px`).toBe(arrowAt);
    // At each step, the two arrows beside the counts, side by side, each its
    // glyph alone, with no place said between them (ADR-0094).
    expect(drawn.arrows, `the arrows at ${width}px`).toEqual(["|icon", "|icon"]);
    expect(drawn.sideBySide, `the arrows side by side at ${width}px`).toBe(true);
    // At each stage, the tabs keep a word: *Diffs* from the step where the
    // counts drop their words (ADR-0108).
    const short = barReached(barStep(drawn.stage), "terse");
    expect(drawn.words, `the tabs' words at ${width}px`).toEqual([
      "All",
      short ? "Diffs" : "Differences",
    ]);
    expect(drawn.switchesIn, `the switch in the bar at ${width}px`).toBe(true);
    // Refresh is its glyph alone at every step.
    expect(drawn.refresh, `Refresh at ${width}px`).toBe("");
    // At each step, the Differences tab keeps a word and its count.
    expect(drawn.differences, `the Differences tab at ${width}px`).toBe(
      short ? `Diffs ${differenceCount}` : said,
    );
    const says = await barSays(grid);
    if (says.stage === drawn.stage) {
      // These files have no columns button (see below).
      expectBarWords(says, undefined, `at ${width}px`);
    }
    const now = barStep(drawn.stage);
    expect(barReached(now, stage), `${now} after ${stage}, at ${width}px`).toBe(true);
    expect(await offTheBarsLine(grid), `at ${width}px`).toBeLessThan(4);
    if (now !== stage) {
      seen.push(now);
    }
    stage = now;
  }
  // The page switch's words go first. The arrows have no words, so `arrows`
  // saves no room and the bar skips it (ADR-0094). At `terse` the status
  // switch says *Diffs*. These files have no hidden column, so no columns
  // button, and the bar skips `columns`. Read as is its glyph alone at every
  // step, so `readas` saves no room either.
  expect(seen).toEqual(["full", "pages", "terse", "goto", "icons"]);
  // At the last step every label is gone, each kept as its control's name and
  // tooltip or card, and the arrows' cards still say where they go; the counts stay
  // short, and each switch keeps only its mark and its count, its card saying
  // its label.
  await expect(refresh).toHaveText("", { useInnerText: true });
  await expect(refresh).not.toHaveAttribute("title");
  for (const name of ["Previous difference", "Next difference"]) {
    const arrow = grid.getByRole("button", { name, exact: true });
    await expect(arrow).toBeVisible();
    await expect(arrow).toHaveText("", { useInnerText: true });
  }
  await expect(grid.locator(".bar .stepper")).toHaveText("", { useInnerText: true });
  // The glyph alone, its card still says its words and its key.
  await grid.getByRole("button", { name: "Next difference", exact: true }).hover();
  const arrowCard = grid.locator("#barcard");
  await expect(arrowCard.getByText("Next difference", { exact: true })).toBeVisible();
  await expect(arrowCard.getByText(/^Keys: /)).toBeVisible();
  // The keys still go, at the last step as at full.
  await press(window, "Alt+F5");
  await expect(grid.getByTestId("difference-cursor")).toBeVisible();
  await grid.locator(".paths").hover();
  await expect(differences).toHaveText(`Diffs ${differenceCount}`, { useInnerText: true });
  await differences.hover();
  await expect(
    grid.getByRole("tooltip").getByText(`${differenceCount} differences`, { exact: true }),
  ).toBeVisible();
  await grid.locator(".paths").hover();
  await counted(grid, COUNTS);
  await expect(refresh).toBeVisible();

  // The steps act on the whole bar, the filter box in it (ADR-0092): at the
  // last step, the box narrows to the room left, and does not cover the tools.
  await expectInTheBar(grid);
  await filterBox.click();
  await expectInTheBar(grid);
  expect(await offTheBarsLine(grid)).toBeLessThan(4);
  // The arrows scrolled the key column out of view at this width: no cell of it to click.
  await filterBox.blur();

  // The room back, the labels and words back.
  await resize(app, window, ROOMY_BAR);
  await expect.poll(() => barStageOf(grid)).toBe("full");
  await expect(refresh).toHaveText("", { useInnerText: true });
  await expect(differences).toHaveText(said, { useInnerText: true });
});

/**
 * In a narrow tab, the status switch gets narrower in two steps (ADR-0108):
 * *Differences* becomes *Diffs* where the counts drop their words, and at the
 * last step the *of M* part goes, and the dot on the ▾ stays. *All*, the two
 * counts and the ▾ stay, also with the focus in the filter box, when the other
 * groups leave the bar. The names and the cards keep the full word and the
 * exact counts, and a wider tab gives the long forms back. A comparison with
 * no difference says *No diffs*.
 */
test("in a narrow tab, the status switch says Diffs, then drops its of M part, and never leaves the bar", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const all = statusTab(grid, "All");
  const differences = statusTab(grid, "Differences");
  const kinds = kindsButton(grid);
  const card = grid.getByRole("tooltip");
  await kinds.click();
  await kindLine(grid, "Removed").click();
  await window.keyboard.press("Escape");
  await expect(differences).toHaveText("Differences 3 of 6", { useInnerText: true });

  /** The switch at a step: its words as drawn, its names, its dot, and its card. */
  const expectSwitch = async (says: string): Promise<void> => {
    await expect(differences).toHaveText(says, { useInnerText: true });
    await expect(all).toHaveText("All 10", { useInnerText: true });
    await expect(differences).toHaveAccessibleName("3 of 6 differences");
    await expect(all).toHaveAccessibleName("All 10 rows");
    await expect(kinds).toBeVisible();
    await expect(kinds).toHaveClass(/\bpart\b/);
    await differences.hover();
    await expect(card.getByText("3 of 6 differences", { exact: true })).toBeVisible();
    await grid.locator(".paths").hover();
    await expectInTheBar(grid);
    expect(await offTheBarsLine(grid)).toBeLessThan(4);
  };

  // The counts drop their words: Diffs, with its of M part.
  await narrowTo(app, window, grid, "terse", ROOMY_BAR);
  await expectSwitch("Diffs 3 of 6");
  // The last step: no of M part, and the dot stays.
  const least = await narrowTo(app, window, grid, "icons", ROOMY_BAR);
  await expectSwitch("Diffs 3");
  // With the focus in the box, the other groups leave the bar, and the switch stays.
  await grid.getByRole("textbox", { name: "Filter" }).focus();
  await expect(grid.locator(".bar")).toHaveAttribute("data-out", /arrows/);
  await expect(differences).toHaveText("Diffs 3", { useInnerText: true });
  await expect(all).toBeVisible();
  await expect(kinds).toBeVisible();
  await grid.getByRole("textbox", { name: "Filter" }).blur();
  expect(least).toBeGreaterThan(300);

  // A wider tab gives the long forms back.
  await resize(app, window, ROOMY_BAR);
  await expect.poll(() => barStageOf(grid)).toBe("full");
  await expectSwitch("Differences 3 of 6");

  // No difference: No diffs where the counts drop their words.
  const left = join(WORKSPACE, "narrow-same-left.csv");
  const right = join(WORKSPACE, "narrow-same-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n3,cy\n");
  writeFileSync(right, "id,name\n1,ann\n2,bob\n3,cy\n");
  const same = await compareFiles(window, left, right);
  await counted(same, { changed: 0, added: 0, removed: 0, unchanged: 3 });
  const words = same.locator(".bar .statusswitch .nodifferences");
  await expect(words).toHaveText("No differences", { useInnerText: true });
  await narrowTo(app, window, same, "terse", ROOMY_BAR);
  await expect(words).toHaveText("No diffs", { useInnerText: true });
  await narrowTo(app, window, same, "icons", ROOMY_BAR);
  await expect(words).toHaveText("No diffs", { useInnerText: true });
  await words.hover();
  await expect(
    same.getByRole("tooltip").getByText("No differences", { exact: true }),
  ).toBeVisible();
});

test("a comparison's filter lights the side that matched and not its partner", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  // Both files have A-1004, but only the right one's price is 47.5: the right
  // row passes and the left one does not, though it holds `a-1004` too.
  await filterBox.pressSequentially("a-1004 and 47.5");
  await filterBox.press("Enter");

  const cell = (side: string, text: string): Locator =>
    grid.locator(`.pane.${side} .row .cell`).filter({ hasText: text });
  await expect(cell("right", "A-1004").locator("mark.matched")).toHaveText("A-1004");
  await expect(cell("right", "47.5").locator("mark.matched")).toHaveText("47.5");
  await expect(cell("left", "A-1004")).toHaveCount(1);
  await expect(cell("left", "A-1004").locator("mark.matched")).toHaveCount(0);
});

/**
 * The matches in the active cell are the current match (ADR-0113), in the pane
 * the cell is in. `viewer.spec.ts` holds the same in the viewer (parity).
 */
test("a comparison draws the matches in the active cell as the current match, in either pane", async ({
  window,
}) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("5");
  await filterBox.press("Enter");
  for (const [side, name] of [
    ["left", "Left"],
    ["right", "Right"],
  ]) {
    const cells = grid.locator(`.pane.${side} .row .cell`);
    const first = cells.filter({ hasText: /^5\.6$/ }).locator("mark.matched");
    const second = cells.filter({ hasText: /^1,234,567$/ }).locator("mark.matched");
    await cells.filter({ hasText: /^5\.6$/ }).click();
    await expectCurrentMatch(first, second, true);
    await grid.getByRole("grid", { name: new RegExp(`^${name}: `) }).press("ArrowLeft");
    await expectCurrentMatch(first, second, false);
  }
});

/**
 * The chevrons step the active cell through the filter's matches (ADR-0113),
 * across a row from the left pane to the right, then down. `viewer.spec.ts`
 * holds the same in the viewer (parity).
 */
test("a comparison steps through the filter's matches with the chevrons, F3 and Enter, left pane first", async ({
  window,
}) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const next = grid.getByRole("button", { name: "Next match" });
  const previous = grid.getByRole("button", { name: "Previous match" });
  const said = grid.getByTestId("difference-said");
  await filterBox.pressSequentially("5");
  await expect(next).toBeHidden();
  await filterBox.press("Enter");
  await expect(next).toBeVisible();
  const lit = (side: string, value: RegExp) =>
    grid.locator(`.pane.${side} .row .cell`).filter({ hasText: value }).locator("mark.matched");
  const stops = [
    lit("left", /^5\.6$/),
    lit("right", /^5\.6$/),
    lit("left", /^1,234,567$/),
    lit("right", /^1,234,567$/),
  ];
  await expectCurrentMatch(stops[0], stops[3], false);
  await filterBox.press("Enter");
  await expectCurrentMatch(stops[0], stops[3], true);
  await expect(said).toHaveText("Row 2 left, price, 5.6");
  await window.keyboard.press("F3");
  await expectCurrentMatch(stops[1], stops[0], true);
  await expect(said).toHaveText("Row 2 right, price, 5.6");
  await window.keyboard.press("F3");
  await expectCurrentMatch(stops[2], stops[1], true);
  await next.click();
  await expectCurrentMatch(stops[3], stops[2], true);
  await expect(next).toBeDisabled();
  await filterBox.press("Shift+Enter");
  await expectCurrentMatch(stops[2], stops[3], true);
  await window.keyboard.press("Shift+F3");
  await expectCurrentMatch(stops[1], stops[2], true);
  await expect(next).toBeEnabled();
  await previous.click();
  await expectCurrentMatch(stops[0], stops[1], true);
  await expect(previous).toBeDisabled();
});

/** A filter that lights no cell has no chevrons, and F3 does nothing (ADR-0113). */
test("a comparison shows no chevrons for a filter that lights no cell", async ({ window }) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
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
 * line (ADR-0113). The step goes from the right pane to the left pane of the
 * next row. `viewer.spec.ts` holds the same (parity).
 */
test("a comparison steps to a match under a wrapped filter box", async ({ window }) => {
  const { left, right } = await placeTallWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const cell = (side: string, name: string) =>
    grid.locator(`.pane.${side}`).getByRole("gridcell", { name, exact: true });
  await expect(cell("left", "c01 r0")).toBeVisible();
  await expectStepBelowWrappedBox(
    grid,
    cell("left", "c01 r0"),
    cell("right", "c01 r29"),
    cell("left", "c01 r30"),
  );
});

test("a comparison's status switch stands aside while a filter is in force, and keeps its view", async ({
  front,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await viewLit(grid, "Differences");

  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");

  // The switch stands aside: Acme Metals is unchanged and still let through.
  await expectComparisonFiltered(grid);
  await standsAside(grid);
  // A tab's card says why it takes no press. The switch is at the bar's left,
  // under the editor's tab, whose VS Code hover can cover it: the pointer
  // goes out of the tab to the workbench first, and that hover closes.
  await leaveEditorTab(window);
  await statusTab(grid, "All").hover();
  await expect(
    grid.getByRole("tooltip").getByText(/^Off while a filter is in force\./),
  ).toBeVisible();
  await expect(
    grid
      .getByRole("tooltip")
      .getByText("Its count is over the whole comparison, not over the rows that the grid shows.", {
        exact: true,
      }),
  ).toBeVisible();
  // A press while it stands aside changes nothing.
  await statusTab(grid, "All").click({ force: true });
  await expectComparisonFiltered(grid);
  await standsAside(grid);

  await filterBox.selectText();
  await filterBox.press("Backspace");

  await viewLit(grid, "Differences");
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(0);
});

/**
 * The kinds menu, read while the switch stands aside: it opens with the mouse
 * and with the keys, shows the kept ticks and the exact counts, takes no press
 * and says why in its foot, and its card says that the counts are over the
 * whole comparison (ADR-0108). `unticked` names the kinds that were unticked
 * before (none, by default). On the Columns page the card has no such line
 * (`whole: false`), since no grid rows show there.
 */
async function expectKindsMenuRead(
  grid: FrameLocator,
  foot: string,
  { unticked = [], whole = true }: { unticked?: readonly string[]; whole?: boolean } = {},
): Promise<void> {
  const kinds = kindsButton(grid);
  const menu = kindsMenu(grid);
  await expect(kinds).not.toHaveAttribute("tabindex", "-1");
  await kinds.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByText(foot, { exact: true })).toBeVisible();
  for (const word of ["Changed", "Added", "Removed"] as const) {
    const line = kindLine(grid, word);
    const ticked = String(!unticked.includes(word));
    await expect(line).toHaveAttribute("aria-disabled", "true");
    await expect(line).toHaveAttribute("aria-checked", ticked);
    await expect(line.locator(".num")).toHaveText(/^[\d,]+$/);
    await line.click({ force: true });
    await expect(line).toHaveAttribute("aria-checked", ticked);
    // A line that takes no press gets no hover fill under the pointer.
    await line.hover({ force: true });
    expect(await fill(line)).toBe(NO_FILL);
  }
  // The tabs stay aside, and the menu stays open and unchanged after the presses.
  await standsAside(grid);
  await expect(menu).toBeVisible();
  // Escape closes it and gives the focus back; Enter on the ▾ opens it again.
  await kinds.focus();
  await window_press(grid, "Escape");
  await expect(menu).toHaveCount(0);
  await kinds.press("Enter");
  await expect(menu).toBeVisible();
  await expect(menu.getByText(foot, { exact: true })).toBeVisible();
  await kinds.press("Escape");
  await expect(menu).toHaveCount(0);
  // Its card says that the counts are over the whole comparison. The pointer
  // leaves the ▾ first, so that it enters it again.
  await grid.locator(".bar").hover({ position: { x: 600, y: 4 } });
  await kinds.hover();
  const line = grid
    .getByRole("tooltip")
    .getByText("The counts are over the whole comparison, not over the rows that the grid shows.", {
      exact: true,
    });
  if (whole) {
    await expect(line).toBeVisible();
  } else {
    await expect(grid.getByRole("tooltip")).toBeVisible();
    await expect(line).toHaveCount(0);
  }
}

/** The computed background colour of `target`. */
async function fill(target: Locator): Promise<string> {
  return target.evaluate((node) => getComputedStyle(node).backgroundColor);
}

/** The computed background colour of an element with no fill. */
const NO_FILL = "rgba(0, 0, 0, 0)";

/** Press `key` on the focused element of `grid`. */
async function window_press(grid: FrameLocator, key: string): Promise<void> {
  await grid.locator("body").press(key);
}

test("the kinds menu can be read while a filter is in force, takes no press, and takes presses again when the filter is emptied", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await viewLit(grid, "Differences");
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);
  await standsAside(grid);
  await expectKindsMenuRead(grid, "Off while a filter is in force");

  await filterBox.selectText();
  await filterBox.press("Backspace");
  await viewLit(grid, "Differences");
  // The kept ticks are the ones in force, and a press counts again.
  await kindsButton(grid).click();
  await expect(kindsMenu(grid).getByText("Off while a filter is in force")).toBeHidden();
  const removed = kindLine(grid, "Removed");
  await expect(removed).not.toHaveAttribute("aria-disabled", "true");
  // A line that takes a press gets the hover fill again.
  await removed.hover();
  await expect.poll(() => fill(removed)).not.toBe(NO_FILL);
  await removed.click();
  await expect(removed).toHaveAttribute("aria-checked", "false");
  await expect(kindsButton(grid)).toHaveClass(/\bpart\b/);
});

/**
 * A click on the ▾ right after typing in the filter box, with no Enter and the
 * focus still in the box, opens the kinds menu as any click on the ▾ does: in
 * a wide bar, and in a bar so narrow that the box takes the room of the
 * switch's words while it has the focus.
 */
test("a click on the ▾ right after typing in the filter box opens the kinds menu", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await viewLit(grid, "Differences");
  for (const narrow of [false, true]) {
    if (narrow) {
      // The box empty and with no focus, so that it is at its rest width.
      await filterBox.fill("");
      await kindsButton(grid).focus();
      await narrowTo(app, window, grid, "pages", ROOMY_BAR);
    }
    await filterBox.pressSequentially(COMPARISON_FILTER);
    await expect(filterBox).toBeFocused();
    await kindsButton(grid).click();
    await expect(kindsMenu(grid)).toBeVisible();
    await expect(kindsButton(grid)).toHaveAttribute("aria-expanded", "true");
    await window.keyboard.press("Escape");
    await expect(kindsMenu(grid)).toHaveCount(0);
  }
});

test("the kinds menu can be read while a column count is pressed, takes no press, and takes presses again when the count is released", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const count = grid.locator(".differing.changed").first();
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await standsAside(grid);
  await expectKindsMenuRead(grid, "Off while a column count is pressed");

  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "false");
  await kindsButton(grid).click();
  await expect(kindsMenu(grid).getByText("Off while a column count is pressed")).toBeHidden();
  const removed = kindLine(grid, "Removed");
  await expect(removed).not.toHaveAttribute("aria-disabled", "true");
  await removed.click();
  await expect(removed).toHaveAttribute("aria-checked", "false");
});

/**
 * The kinds menu on the Columns page: it reads as under a filter, with the foot
 * *On the Rows page*, and a solo (Alt + press) on a line changes nothing.
 */
async function expectKindsMenuOnColumns(grid: FrameLocator): Promise<void> {
  await expectKindsMenuRead(grid, "On the Rows page", { unticked: ["Removed"], whole: false });
  await kindsButton(grid).click();
  await kindLine(grid, "Added").click({ force: true, modifiers: ["Alt"] });
  await expect(kindLine(grid, "Changed")).toHaveAttribute("aria-checked", "true");
  await expect(kindLine(grid, "Added")).toHaveAttribute("aria-checked", "true");
  await expect(kindLine(grid, "Removed")).toHaveAttribute("aria-checked", "false");
  await window_press(grid, "Escape");
  await expect(kindsMenu(grid)).toHaveCount(0);
}

/**
 * On the Columns page the status switch stands aside, as under a filter: its
 * tabs are faint and take no press, its card says *On the Rows page.*, and its
 * kinds menu can be read. Back on Rows, the kept view is in force. The page is
 * the reason given before a filter.
 */
test("a comparison's status switch stands aside on the Columns page, and keeps its view", async ({
  front,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  const rows = grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first();
  // Differences with only the changed and added kinds: A-1003 is removed.
  await kindsButton(grid).click();
  await kindLine(grid, "Removed").click();
  await window_press(grid, "Escape");
  await viewLit(grid, "Differences");
  await expect(grid.getByText("A-1003", { exact: true })).toHaveCount(0);

  await pickPage(window, grid, "Columns");
  await expectOnPage(grid, "Columns", rows);
  await standsAside(grid);
  await statusTab(grid, "All").click({ force: true });
  await standsAside(grid);
  // A tab's card says what it shows, then where it works.
  await leaveEditorTab(window);
  await statusTab(grid, "Differences").hover();
  const card = grid.getByRole("tooltip");
  await expect(card.getByText("On the Rows page.", { exact: true })).toBeVisible();
  await expect(card.getByText(/over the whole comparison/)).toHaveCount(0);
  await expectKindsMenuOnColumns(grid);

  // The ▾ stays a Tab stop, and Tab skips the two tabs that stand aside.
  await pageTab(grid, "Columns").focus();
  await window.keyboard.press("Tab");
  await expect(kindsButton(grid)).toBeFocused();

  await pickPage(window, grid, "Rows");
  await viewLit(grid, "Differences");
  await expect(kindsButton(grid)).toHaveClass(/\bpart\b/);
  await expect(grid.getByText("Z-7000", { exact: true }).first()).toBeVisible();
  await expect(grid.getByText("A-1003", { exact: true })).toHaveCount(0);

  // With a filter in force, the page is the reason on the Columns page.
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await standsAside(grid);
  await pickPage(window, grid, "Columns");
  await expectKindsMenuOnColumns(grid);
  await pickPage(window, grid, "Rows");
  await kindsButton(grid).click();
  await expect(
    kindsMenu(grid).getByText("Off while a filter is in force", { exact: true }),
  ).toBeVisible();
});

/** A pair of three rows in which one price changed, written as `name`-left.csv and `name`-right.csv. */
async function onePriceChanged(window: Page, name: string): Promise<FrameLocator> {
  const head = "order_id,customer,ship_date,status,price\n";
  const rows = (price: string): string =>
    `A-1001,Acme Metals International,2024-01-03,shipped,${price}\n` +
    "A-1002,Harrow Textiles Limited,2024-01-04,cancelled,30\n" +
    "A-1003,Borel and Sons Engineering,2024-01-05,shipped,8\n";
  const left = join(WORKSPACE, `${name}-left.csv`);
  const right = join(WORKSPACE, `${name}-right.csv`);
  writeFileSync(left, head + rows("12.5"));
  writeFileSync(right, head + rows("13.5"));
  return compareFiles(window, left, right);
}

/**
 * Press *Hide N quiet columns* on a comparison that opened with them showing
 * (ADR-0074). The button stands alone in the bar's group that acts on columns,
 * as in the viewer.
 */
async function hideQuiet(grid: FrameLocator, count: number): Promise<void> {
  const columns = grid.getByRole("group", { name: "Tools" });
  await columns.getByRole("button", { name: `Hide ${count} quiet columns` }).click();
  await expect(columns.getByRole("button", { name: `Show ${count} quiet columns` })).toBeVisible();
}

/**
 * `onePriceChanged` has three quiet columns, customer, ship_date and status,
 * hidden here by the button. `harrow` is only in a customer, Harrow Textiles,
 * and the condition names status, so both come back while the filter is in
 * force (ADR-0062); ship_date stays hidden, and the button counts it alone.
 */
test("a comparison's filter shows the quiet columns it matched in or names, until it is emptied", async ({
  app,
  window,
}) => {
  await resize(app, window, SCROLLS);
  const grid = await onePriceChanged(window, "quiet-filter");
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await hideQuiet(grid, 3);
  for (const quiet of ["customer", "ship_date", "status"]) {
    await expect(header(grid, quiet)).toHaveCount(0);
  }

  await filterBox.pressSequentially("harrow or [status] = cancelled");
  await filterBox.press("Enter");
  // The filter box keeps its focus width while it has the focus, and the Tools
  // group can leave the bar at `SCROLLS` (ADR-0092): the grid takes the focus back.
  const leftGrid = grid.getByRole("grid", { name: /^Left: / });
  await leftGrid.focus();

  await expect(grid.getByRole("button", { name: "Show 1 quiet column" })).toBeVisible();
  await expect(header(grid, "customer")).toBeVisible();
  await expect(header(grid, "status")).toBeVisible();
  await expect(header(grid, "ship_date")).toHaveCount(0);
  await expect(
    grid.locator(".pane.left .row .cell mark.matched").filter({ hasText: "Harrow" }),
  ).toBeVisible();

  await filterBox.selectText();
  await filterBox.press("Backspace");
  // The empty filter box has the focus again, so the Tools group leaves the
  // bar (ADR-0092): the grid takes the focus back.
  await leftGrid.focus();

  await expect(grid.getByRole("button", { name: "Show 3 quiet columns" })).toBeVisible();
  for (const quiet of ["customer", "ship_date", "status"]) {
    await expect(header(grid, quiet)).toHaveCount(0);
  }
});

/**
 * The columns button keeps its noun one step longer than the other tools
 * (ADR-0062): `3 quiet` at the `columns` step, `3` at the `icons` step, its
 * whole label always its name and, when it shows less, its card's first line.
 * The viewer's spec holds the same test.
 */
test("a comparison's columns button keeps its noun at the columns step", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await onePriceChanged(window, "quiet-steps");
  await expectColumnsButtonSteps(app, window, grid, {
    label: "Hide 3 quiet columns",
    short: "3 quiet",
    count: "3",
  });
});

test("the columns button says hidden, not quiet, once the user hides a column by hand", async ({
  app,
  window,
}) => {
  await resize(app, window, SCROLLS);
  const grid = await onePriceChanged(window, "quiet-by-hand");
  const columns = grid.getByRole("group", { name: "Tools" });
  await hideQuiet(grid, 3);

  await header(grid, "price").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();

  await expect(columns.getByRole("button", { name: "Show 4 hidden columns" })).toBeVisible();
  await columns.getByRole("button", { name: "Show 4 hidden columns" }).click();
  await expect(header(grid, "price")).toBeVisible();
  await expect(columns.getByRole("button", { name: "Hide 3 quiet columns" })).toBeVisible();
});

/**
 * A comparison opens with every column showing, also where they do not fit the
 * narrower pane (ADR-0074). Only the button hides the quiet ones: a resize, a
 * [[pane divider]] drag and a refresh keep them as it left them. Swap Sides
 * and another file in a side are a new comparison, which shows them again.
 */
test("a comparison opens with every column showing, and only the button hides the quiet ones", async ({
  app,
  front,
  window,
}) => {
  await resize(app, window, SCROLLS);
  const grid = await onePriceChanged(window, "quiet-open");
  const columns = grid.getByRole("group", { name: "Tools" });
  const quiet = ["customer", "ship_date", "status"];
  const showing = async (shown: boolean): Promise<void> => {
    for (const key of quiet) {
      await expect(header(grid, key)).toHaveCount(shown ? 1 : 0);
    }
  };
  // The columns are wider than the narrower pane, and still all show.
  await expect(header(grid, "price")).toHaveCount(1);
  await showing(true);
  await expect(columns.getByRole("button", { name: "Hide 3 quiet columns" })).toBeVisible();

  await hideQuiet(grid, 3);
  await showing(false);

  await resize(app, window, 1600);
  await resize(app, window, SCROLLS);
  await drag(window, grid.getByTestId("pane-divider").last(), 200);
  await grid.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  await expect(columns.getByRole("button", { name: "Show 3 quiet columns" })).toBeVisible();
  await showing(false);

  await swapSides(grid).click();
  await expect(columns.getByRole("button", { name: "Hide 3 quiet columns" })).toBeVisible();
  await showing(true);

  // The left side, which holds the right file since the swap, pointed at a
  // copy of it: the same differences, in a new comparison.
  await hideQuiet(grid, 3);
  const other = join(WORKSPACE, "quiet-open-other.csv");
  copyFileSync(join(WORKSPACE, "quiet-open-right.csv"), other);
  await pointSide(grid, "Left", other);
  await expect(grid.getByRole("combobox", { name: "Left file path", exact: true })).toHaveAttribute(
    "title",
    new RegExp(`${basename(other)}$`),
  );
  await expect(columns.getByRole("button", { name: "Hide 3 quiet columns" })).toBeVisible();
  await showing(true);
});

test("each status tab's count is bold, lit or not, and not struck through", async ({ window }) => {
  const grid = await onePriceChanged(window, "bold-counts");
  await counted(grid, { changed: 1, added: 0, removed: 0, unchanged: 2 });
  const look = (view: "All" | "Differences") =>
    statusTab(grid, view)
      .locator(".n")
      .evaluate((count) => {
        const style = getComputedStyle(count);
        return `${style.fontWeight} ${style.textDecorationLine}`;
      });
  for (const lit of ["All", "Differences"] as const) {
    await statusTab(grid, lit).click();
    await viewLit(grid, lit);
    expect(await look("All"), `All, with ${lit} lit`).toBe("600 none");
    expect(await look("Differences"), `Differences, with ${lit} lit`).toBe("600 none");
  }
});

test("a comparison's filter card says a row of either file lets a row through", async ({
  front,
  window,
}) => {
  const { grid } = await compareFiltered(window);
  // The pointer off the editor's tab, and VS Code's hover for the tab's title
  // gone: it is drawn over the ?, inside the box under the tab.
  await window.mouse.move(0, 0);
  await expect(window.locator(".monaco-hover")).toBeHidden();
  // The `?` shows only while the box has the focus (ADR-0092).
  await grid.getByRole("textbox", { name: "Filter" }).focus();

  await grid.getByRole("button", { name: "Filter syntax" }).hover();

  await expect(grid.getByText(/row of either file matches/)).toBeVisible();
});

/**
 * The `?` card waits on hover as the viewer's does (parity, the
 * [[hover card]]), and the `?` has no browser tooltip there either. Esc closes
 * it, and the box keeps the focus.
 */
test("a comparison's ? card opens after a wait on hover, as the viewer's does", async ({
  front,
  window,
}) => {
  const { grid } = await compareFiltered(window);
  const help = grid.getByRole("button", { name: "Filter syntax" });
  const helpCard = grid.locator("#filterhelp");
  // The Differences tab just pressed has the focus, so its card is open. Esc
  // closes it with no carry-over, so the `?` card waits and does not open at once.
  await window.keyboard.press("Escape");
  await expect(grid.locator("#barcard")).toBeHidden();
  // The `?` shows only while the box has the focus (ADR-0092).
  await grid.getByRole("textbox", { name: "Filter" }).click();
  await expect(help).not.toHaveAttribute("title");

  await help.hover();

  await expect(helpCard).toBeHidden();
  await expect(helpCard).toBeVisible();
  await expect(help).toHaveAttribute("aria-expanded", "true");
  // Esc closes the card first, and the box keeps the focus, as in the viewer.
  await window.keyboard.press("Escape");
  await expect(helpCard).toBeHidden();
  await expect(grid.getByRole("textbox", { name: "Filter" })).toBeFocused();
});

/**
 * The status tab, arrow and quiet cards wait on hover as the `?` card does
 * (the [[hover card]]). A move to the next tab opens its card at once, and a
 * focus that a key moved opens a card at once. Esc closes a card and leaves no
 * carry-over, so the next hover waits again.
 */
test("a comparison's switch, arrow and quiet cards open after a wait on hover, and at once on the next", async ({
  front,
  window,
}) => {
  const grid = await onePriceChanged(window, "hover-wait");
  const all = statusTab(grid, "All");
  const differences = statusTab(grid, "Differences");
  const next = grid.getByRole("button", { name: "Next difference", exact: true });
  const quiet = grid.getByRole("button", { name: "Hide 3 quiet columns" });
  const barCard = grid.locator("#barcard");
  const quietCard = grid.locator("#quietcard");
  // The focus in the tab, so Esc goes to it.
  await grid.getByText("Harrow Textiles Limited", { exact: true }).first().click();

  await all.hover();
  await expect(barCard).toBeHidden();
  await expect(barCard.getByText("All 3 rows", { exact: true })).toBeVisible();
  // The next tab's card opens with no new wait.
  await differences.hover();
  await expect(barCard.getByText("1 difference", { exact: true })).toBeVisible({ timeout: 250 });
  await window.keyboard.press("Escape");
  await expect(barCard).toBeHidden();

  await next.hover();
  await expect(barCard).toBeHidden();
  await expect(barCard.getByText("Next difference", { exact: true })).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(barCard).toBeHidden();

  await quiet.hover();
  await expect(quietCard).toBeHidden();
  await expect(quietCard).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(quietCard).toBeHidden();

  // A focus that a key moved opens a tab's card with no wait.
  await all.focus();
  await window.keyboard.press("Shift+Tab");
  await window.keyboard.press("Tab");
  await expect(all).toBeFocused();
  await expect(barCard.getByText("All 3 rows", { exact: true })).toBeVisible({ timeout: 250 });
});

/**
 * *Help*, the `?` just left of the Settings gear in the editor title bar, opens
 * the help panel (ticket 31, ADR-0072): *Read the tab*, the comparison's
 * *Marks*, and its *Keys* as this platform writes them. In *Marks*, each row
 * status has its sign, in the editor's ink, and no
 * sample (ADR-0099); each other mark has a sample. The column pointer's sample
 * is a piece of the pane divider, with its `‹` and `›`.
 * The bar has no `?` of its own. Esc in the panel closes it and gives the
 * focus to the grid; the button closes it too. The viewer's spec holds the
 * viewer's panel.
 */
test("Help in the title bar opens the comparison's help panel, which Esc closes", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expect(grid.locator(".bar .wordsbutton")).toHaveCount(0);
  await expect(grid.getByRole("button", { name: "Comparison words" })).toHaveCount(0);

  const panel = await openHelp(window, grid);
  await expect(panel.getByRole("heading")).toHaveText(["Read the tab", "Marks", "Keys"]);
  for (const said of [
    "changed",
    "added",
    "removed",
    "unchanged",
    "column pointer",
    "not compared",
    "key",
    "unimportant",
    "staged",
    "Read as",
  ]) {
    await expect(panel.locator(".helpword").getByText(said, { exact: true })).toBeVisible();
  }
  await expect(panel.locator(".helpsample")).toHaveCount(6);
  // The unimportant sample draws the grid's wave in amber, with no solid line.
  const sample = panel.locator(".helpsample.unimportant span");
  await sample.scrollIntoViewIfNeeded();
  const waveInk = await inkOnScreen(window, sample, "var(--minor)");
  await expectWave(window, sample, waveInk, "the sample", 0.6);
  expect(await sample.evaluate((el) => getComputedStyle(el).boxShadow), "no solid line").toBe(
    "none",
  );
  // The wave is under the digits, and does not go through them.
  const digitInk = await sample.evaluate((el) => getComputedStyle(el).color);
  const wave = await inkRows(window, sample, waveInk);
  const digits = await inkRows(window, sample, await inkOnScreen(window, sample, digitInk));
  expect(digits.last, "the digits are drawn").toBeGreaterThanOrEqual(0);
  expect(wave.first, "the wave starts under the digits").toBeGreaterThan(digits.last);
  // The column pointer's sample: a piece of the divider with its two arrows.
  await expect(panel.locator(".helpsample.pointer .helpdivider span")).toHaveText(["‹", "›"]);
  await expect(
    panel.getByText(/points to the nearest changed column off the screen\.$/),
  ).toBeVisible();
  await expect(panel.getByText(/only in the right file/)).toBeVisible();
  const statuses = ["changed", "added", "removed", "unchanged"] as const;
  const signed = panel.locator(".helpterm:has(.helprowsign)");
  await expect(signed.locator(".helpword")).toHaveText([...statuses]);
  const ink = await editorInk(grid);
  for (const [at, status] of statuses.entries()) {
    const drawn = signed.nth(at).locator(".helprowsign");
    await expect(drawn.locator("path"), `${status}: its sign`).toHaveAttribute(
      "d",
      SIGN_STROKES[status],
    );
    await expect(drawn, `${status}: in the editor's ink`).toHaveCSS("color", ink);
  }
  await expect(
    panel.getByText("Its row number and its cells are not filled.", { exact: true }),
  ).toBeVisible();
  // Each part of the tab is named by its glossary term (ADR-0102).
  const named = panel.locator(".helpterm .helpword");
  for (const term of [
    "Pane",
    "Pane divider",
    "Status switch",
    "Quiet column",
    "Column filter",
    "Collapsed run",
    "Column stats",
    "Difference map",
    "Sheet tabs",
    "Columns page",
  ]) {
    await expect(named.getByText(term, { exact: true }), term).toBeVisible();
  }
  await expect(panel.getByText(/Margin of differences|Status switches/)).toHaveCount(0);
  // A type click or Show in Columns opens the Columns page at the column (ADR-0109).
  await expect(
    panel.getByText(
      "Click a column's type, or Show in Columns in its ⋮ menu, to open the Columns page at that column.",
    ),
  ).toBeVisible();
  // The status switch: All and Differences (ADR-0108).
  await expect(panel.getByText(/at the start All is lit\.$/)).toBeVisible();
  await expect(
    panel.getByText(/^Differences shows only the changed, added and removed rows/),
  ).toBeVisible();
  await expect(panel.getByText(/Show all rows|Hide unchanged rows|four switches/)).toHaveCount(0);
  await expect(panel.locator(".helpword").getByText(/^(⌥F5|Alt\+F5)$/)).toBeVisible();
  await expect(panel.locator(".helpword").getByText(/^(⌘C|Ctrl\+C)$/)).toBeVisible();

  // Esc in it closes it, and the focus is on the grid, not in the panel.
  await panel.locator(".helptitle").click();
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(grid.getByRole("grid").first()).toBeFocused();

  // The title bar's button closes it too.
  await openHelp(window, grid);
  await titleButtons(window)
    .and(window.getByRole("button", { name: "Help", exact: true }))
    .click();
  await expect(panel).toBeHidden();
});

/**
 * In a narrow tab, the help panel floats (ADR-0102): it is the tab's full
 * width less a gutter, and stays inside it. It covers the grid, so a click
 * outside it closes it.
 */
test("the comparison's help panel floats in a narrow tab, and a click outside closes it", async ({
  app,
  window,
}) => {
  await resize(app, window, WIDTH);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const panel = await openHelp(window, grid);
  const fits = await panel.evaluate((box) => {
    const at = box.getBoundingClientRect();
    return at.left >= 0 && at.right <= innerWidth && at.bottom <= innerHeight;
  });
  expect(fits).toBe(true);
  // The panel covers nearly all of a tab this narrow, so the press goes to the bar.
  await grid.locator(".bar").dispatchEvent("pointerdown");
  await expect(panel).toBeHidden();
});

/**
 * The comparison's help panel docks beside the grid (ADR-0102): the right
 * pane's last column and the difference map end at its left edge, and it
 * leaves the grid to the user, as a viewer's does (parity).
 */
test("the comparison's help panel docks beside the right pane and the difference map", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const rows = (amount: number): string =>
    `id,name,amount\n${Array.from({ length: 300 }, (_, at) => `${at + 1},row${at + 1},${at === 0 ? amount : 5}`).join("\n")}\n`;
  const left = join(WORKSPACE, "help-dock-left.csv");
  const right = join(WORKSPACE, "help-dock-right.csv");
  writeFileSync(left, rows(1));
  writeFileSync(right, rows(2));
  await openLink(window, "compare", { left, right });
  const grid = activeWebview(window);
  const map = grid.locator(".maprail");
  await expect(map).toBeVisible();
  const panel = await openHelp(window, grid);
  const last = grid.getByRole("grid").nth(1).getByTestId("column-header").last();
  await expect(last).toBeVisible();
  const edge = (await panel.boundingBox())!.x;
  for (const [said, part] of [
    ["the right pane's last column", last],
    ["the difference map", map],
  ] as const) {
    const box = (await part.boundingBox())!;
    expect(box.x + box.width, `${said} ends at the panel`).toBeLessThanOrEqual(edge + 0.5);
  }
  // Its × closes it.
  await panel.getByRole("button", { name: "Close help" }).click();
  await expect(panel).toBeHidden();
  await expectHelpLeavesTheGrid(window, grid, grid.getByText("row3", { exact: true }).nth(1), 1);
});

/**
 * The comparison's help panel width is dragged at its left edge and remembered
 * in the next tab (ADR-0102), as a viewer's is (parity).
 */
test("the comparison's help panel width is dragged and remembered in the next tab", async ({
  app,
  front,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const left = join(WORKSPACE, "help-width-left.csv");
  const right = join(WORKSPACE, "help-width-right.csv");
  writeFileSync(left, "id,name\n1,a\n2,b\n");
  writeFileSync(right, "id,name\n1,a\n2,c\n");
  const open = async (): Promise<FrameLocator> => {
    await openLink(window, "compare", { left, right });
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

test("a filter that does not parse is refused in a comparison, and its bar does not move", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectRefusedInPlace(grid, filterBox, "[price] >", "Nothing comes after “>”.");
  await counted(grid, COUNTS);
});

test("Ctrl+F in a comparison puts the focus in its filter box", async ({ window }) => {
  const { grid, filterBox } = await compareFiltered(window);

  await grid.getByText("A-1004", { exact: true }).first().click();
  await window.keyboard.press("ControlOrMeta+f");

  await expect(filterBox).toBeFocused();
});

test("a comparison's filter survives a refresh and goes when a side is another file", async ({
  window,
}) => {
  const { grid, filterBox, right } = await compareFiltered(window);
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);

  // The filter runs again after the re-read. Until it answers, the bar still
  // holds it, so no tab of the status switch is said to be pressed or takes a press.
  await grid.locator("body").evaluate((body) => {
    const shown: string[] = [];
    Object.assign(window, { shown });
    new MutationObserver(() => {
      for (const press of body.querySelectorAll<HTMLButtonElement>(".bar .statustab")) {
        if (press.hasAttribute("aria-pressed") || !press.hasAttribute("aria-disabled")) {
          shown.push(press.getAttribute("aria-label") ?? "");
        }
      }
    }).observe(body, { subtree: true, childList: true, attributes: true });
  });
  await grid.getByRole("button", { name: "Refresh" }).click();

  await expect(grid.getByRole("button", { name: "Refresh" })).toBeEnabled();
  await expect(filterBox).toHaveValue(COMPARISON_FILTER);
  await expectComparisonFiltered(grid);
  await standsAside(grid);
  expect(
    await grid.locator("body").evaluate(() => (window as unknown as { shown: string[] }).shown),
  ).toEqual([]);

  const other = right.replace(/\.xlsx$/, "-copy.xlsx");
  copyFileSync(right, other);
  await pointSide(grid, "Right", other);

  // A new comparison: no filter, and every row, with All lit (ADR-0074).
  await expect(filterBox).toHaveValue("");
  await viewLit(grid, "All");
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(2);
  await expect(grid.getByRole("button", { name: /rows?(:.*)?$/, expanded: false })).toHaveCount(0);
});

/**
 * A filter in force survives an exchange (ADR-0067), because it names columns:
 * it is asked of each file in the new direction (ADR-0062), and lets the same
 * two rows through, now with the counts of the new direction.
 */
test("a comparison's filter survives an exchange of its sides", async ({ window }) => {
  const { grid, filterBox } = await compareFiltered(window);
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);

  await swapSides(grid).click();

  await counted(grid, { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added });
  await expect(filterBox).toHaveValue(COMPARISON_FILTER);
  await expectComparisonFiltered(grid);
});

/**
 * Columns the two files disagree on (ADR-0062). The `[` picklist offers a
 * column spelt differently on each side once, under both spellings. A condition
 * on a column only the right file has is asked of the right file and fails on
 * the left, so the row comes with its left partner, and the bar says the left
 * file was not asked it.
 */
test("a comparison's filter on a column one file lacks shows that file's rows and says so", async ({
  window,
}) => {
  const left = join(WORKSPACE, "one-sided-left.csv");
  const right = join(WORKSPACE, "one-sided-right.csv");
  writeFileSync(left, "id,NAME\n1,ann\n2,bob\n3,cy\n");
  writeFileSync(right, "id,name,discount\n1,ann,0\n2,bob,5\n3,cy,0\n");
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });

  await filterBox.pressSequentially("[nam");
  await expect(grid.getByRole("option", { name: /^NAME \/ name/ })).toBeVisible();
  await filterBox.press("Escape");
  await filterBox.fill("");

  await filterBox.pressSequentially("[discount] > 0");
  await filterBox.press("Enter");

  await expect(grid.getByRole("gridcell", { name: "bob", exact: true })).toHaveCount(2);
  await expect(grid.getByRole("gridcell", { name: "ann", exact: true })).toHaveCount(0);
  await expect(grid.getByRole("gridcell", { name: "cy", exact: true })).toHaveCount(0);
  await expect(grid.getByText("Not asked of the left file: [discount] > 0.")).toBeVisible();
});

/**
 * A column only one file has differs on every row both files have (ADR-0031),
 * so no row is unchanged. The comparison opens on its differences (ADR-0012),
 * and they are every row, with every value of the column. No row is
 * unchanged, so the unchanged switch is disabled.
 */
test("a column only one file has changes every row", async ({ window }) => {
  const left = join(WORKSPACE, "new-column-left.csv");
  const right = join(WORKSPACE, "new-column-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n3,cy\n");
  writeFileSync(right, "id,name,region\n1,ann,north\n2,bob,south\n3,cy,east\n");
  const grid = await compareFiles(window, left, right);

  for (const region of ["north", "south", "east"]) {
    await expect(grid.getByRole("gridcell", { name: region, exact: true })).toBeVisible();
  }
  await counted(grid, { changed: 3, added: 0, removed: 0, unchanged: 0 });
  await viewLit(grid, "All");
});

/**
 * An ignored column's differences are unimportant (ADR-0004), and a column only
 * one file has is no exception (ADR-0031). So once `region` is set to ignored,
 * the files have no differences: the panel says so, over the rows, and names
 * the column. With the unchanged rows hidden, it stands in their place.
 */
test("a column only one file has, set to ignored, leaves files with no differences", async ({
  window,
}) => {
  const left = join(WORKSPACE, "ignored-column-left.csv");
  const right = join(WORKSPACE, "ignored-column-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name,region\n1,ann,north\n2,bob,south\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "north", exact: true })).toBeVisible();

  await header(grid, "region").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore region:/ }).click();
  await grid.getByRole("button", { name: "Apply", exact: true }).click();

  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await expect(
    grid.getByText("Differing only in columns set to ignored: region (only in the right file)."),
  ).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "bob", exact: true }).first()).toBeVisible();
  // No row is a difference: the status switch shows All, lit, and the words
  // No differences, which are not a button (ADR-0108).
  await counted(grid, { changed: 0, added: 0, removed: 0, unchanged: 2 });
  await viewLit(grid, "All");
});

test("next and previous differences start from a clicked cell", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const next = (): Promise<void> => press(window, "Alt+F5");
  const previous = (): Promise<void> => press(window, "Shift+Alt+F5");

  // An existing cursor must not take precedence over a cell clicked later.
  await next();
  await landedOn(grid, DIFFERENCES[FIRST]);
  await grid.getByText("47.5", { exact: true }).click();
  await next();
  await landedOn(grid, DIFFERENCES[FIRST + 2]);

  // A fresh click also resets the start point for the opposite direction.
  await grid.getByText("47.5", { exact: true }).click();
  await previous();
  await landedOn(grid, DIFFERENCES[FIRST]);
});

/**
 * The key changed from the header (ADR-0004): staged and not applied, then
 * reverted, then staged again and applied (ADR-0013), and finally applied back
 * to the key it opened on. Revert drops a draft and recomputes nothing, so it is
 * tried on the staged change; an applied one is undone by applying again.
 *
 * `repeated-key-uneven` opens keyed on the `qty` the engine proposes, which
 * pairs its rows as the unkeyed comparison does
 * (`repeated-key-uneven.json`). Keyed on `order_id` instead, the three
 * `A-1001` rows on the left pair with the two on the right by order of
 * occurrence (`repeated-key-uneven.key=order_id.json`), and the one left over
 * moves from the middle to the last:
 *
 *                             opened, on qty   keyed on order_id
 *     A-1001  qty 9   4.2     unchanged        unchanged
 *     A-1001  qty 3   19.99   removed          changed, against qty 5 7.5
 *     A-1001  qty 5   7.5     unchanged        removed
 *     A-1002                  unchanged        unchanged
 *     A-1003                  unchanged        unchanged
 *
 * `qty` is taken off as the key as well as `order_id` put on: a key is added
 * to the keys in force, and `qty` and `order_id` together pair as `qty` does.
 * The same two role changes, the other way round, give the opened rows back.
 */
const OPENED: Counts = { changed: 0, added: 0, removed: 1 };
const KEYED: Counts = { changed: 1, added: 0, removed: 1 };

/**
 * The middle `A-1001` row, the one the key re-pairs, by its `qty`, which no
 * other cell on either side holds. By `qty` because that column is drawn under
 * both keys: the key first, then a column that differs.
 */
const MIDDLE_ROW = "3";

/** The quiet columns' one button, either way it points. */
const QUIET_BUTTON = /(quiet|hidden) columns?$/;

/** What the strip over the grid says while the two role changes wait. */
const STAGED = "2 changes staged.";

test("a key is staged, reverted, and applied", async ({ app, window }) => {
  await resize(app, window, WIDTH);
  const grid = await compare(window, REPEATED_KEY);
  await counted(grid, OPENED);
  // A row is removed, so no column is quiet and every column shows (ADR-0023).
  // So order_id's header is there to set its role from.
  await expect(grid.getByRole("button", { name: QUIET_BUTTON })).toHaveCount(0);
  await rowIs(grid, MIDDLE_ROW, "removed");
  await expect(roleToggle(grid, "Remove qty from key")).toBeVisible();

  const settled = async (): Promise<void> => {
    await expect(grid.getByText(STAGED)).toBeHidden();
    await expect(grid.getByText(/^Recomputing\./)).toBeHidden();
  };

  // Staged: the headers say so and the rows do not. What is on screen is still
  // the comparison it opened on, and nothing has been recomputed.
  await rekey(grid, "qty", "order_id");
  await expect(roleToggle(grid, "Remove order_id from key")).toBeVisible();
  await expect(roleToggle(grid, "Remove qty from key")).toHaveCount(0);
  await counted(grid, OPENED);
  await rowIs(grid, MIDDLE_ROW, "removed");

  // Reverted: the draft is dropped, qty is the key again, and the rows are the
  // ones it opened on.
  await grid.getByRole("button", { name: "Revert", exact: true }).click();
  await settled();
  await expect(roleToggle(grid, "Remove qty from key")).toBeVisible();
  await expect(roleToggle(grid, "Remove order_id from key")).toHaveCount(0);
  await counted(grid, OPENED);
  await rowIs(grid, MIDDLE_ROW, "removed");

  // Applied: the rows pair on order_id.
  await rekey(grid, "qty", "order_id");
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await settled();
  await expect(roleToggle(grid, "Remove order_id from key")).toBeVisible();
  await expect(roleToggle(grid, "Remove qty from key")).toHaveCount(0);
  await counted(grid, KEYED);
  await rowIs(grid, MIDDLE_ROW, "changed");

  // And applied back: keyed on qty again, by the user's word now rather than
  // the engine's, the rows are the ones it opened on.
  await rekey(grid, "order_id", "qty");
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await settled();
  await expect(roleToggle(grid, "Remove qty from key")).toBeVisible();
  await expect(roleToggle(grid, "Remove order_id from key")).toHaveCount(0);
  await counted(grid, OPENED);
  await rowIs(grid, MIDDLE_ROW, "removed");
});

/**
 * A staged change has no colour (ADR-0095's amendment), so it is not taken for
 * an unimportant difference, whose wavy underline is amber. A staged header and the
 * strip over the grid draw a hatched rule in the editor's ink on their left
 * edge, their text in that ink, and no fill.
 */
test("a staged header and the staged strip are drawn with an ink hatch and no amber", async ({
  app,
  window,
}) => {
  await resize(app, window, WIDTH);
  const grid = await compare(window, REPEATED_KEY);
  await counted(grid, OPENED);
  await rekey(grid, "qty", "order_id");

  const ink = await grid.locator("body").evaluate((el) => getComputedStyle(el).color);
  const look = (el: Element) => {
    const style = getComputedStyle(el);
    return {
      fill: style.backgroundColor,
      hatch: style.backgroundImage,
      rule: style.backgroundSize,
      text: style.color,
    };
  };
  const staged = await header(grid, "order_id").evaluate(look);
  const apply = grid.getByRole("button", { name: "Apply", exact: true });
  const strip = await apply.locator("..").evaluate(look);
  for (const [what, drawn, width] of [
    ["the staged header", staged, "3px"],
    ["the staged strip", strip, "4px"],
  ] as const) {
    expect(drawn.fill, `${what} has no fill`).toBe("rgba(0, 0, 0, 0)");
    expect(drawn.hatch, `${what} is hatched`).toMatch(/^repeating-linear-gradient\(/);
    expect(drawn.hatch, `${what}'s hatch is in the ink`).toContain(ink);
    expect(drawn.rule, `${what}'s hatch is a rule ${width} wide`).toBe(`${width} 100%`);
    expect(drawn.text, `${what}'s text is the ink`).toBe(ink);
  }
  await expect(header(grid, "order_id").getByText("order_id", { exact: true })).toHaveCSS(
    "color",
    ink,
  );
  const unstaged = await header(grid, "price").evaluate(look);
  expect(unstaged.hatch, "a header that is not staged is not hatched").toBe("none");
});

/** What the strip says first while the last key is staged away. */
const LOST_KEY = "No key column: rows will pair by their content and order, not by a key.";
const LOST_KEY_PATTERN = LOST_KEY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Removing the only key changes how every row pairs, so the strip says that
 * first, and counts only the one edit the user made. A key added back before
 * the apply takes the warning away (ADR-0013).
 */
test("removing the only key says the consequence first, and counts one change", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const grid = await compare(window, REPEATED_KEY);
  await counted(grid, OPENED);
  const strip = grid.locator(".stagesaid");

  await roleToggle(grid, "Remove qty from key").click();
  await expect(strip).toContainText("1 change staged.");
  expect(await strip.textContent()).toMatch(new RegExp(`^${LOST_KEY_PATTERN} 1 change staged\\. `));
  expect(await strip.getAttribute("title")).toMatch(
    new RegExp(`^${LOST_KEY_PATTERN}\\nqty: key → `),
  );

  await header(grid, "order_id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Add order_id to key" }).click();
  await expect(grid.getByText(STAGED)).toBeVisible();
  await expect(strip).not.toContainText(LOST_KEY);

  // In a narrow tab the text wraps to a second line, the whole consequence
  // stays inside it, and the buttons stay at the right end of the strip.
  await grid.getByRole("button", { name: "Revert", exact: true }).click();
  await resize(app, window, 1000);
  await roleToggle(grid, "Remove qty from key").click();
  await expect(strip).toContainText("1 change staged.");
  const fit = await strip.evaluate((el) => {
    const said = el.getBoundingClientRect();
    const rects = [...el.querySelector(".consequence")!.getClientRects()];
    const line = rects[0]!.height;
    const apply = el.parentElement!.querySelector("button.apply")!.getBoundingClientRect();
    const keys = el.parentElement!.querySelector(".keys")!.getBoundingClientRect();
    return {
      lines: Math.round(said.height / line),
      cut: Math.max(...rects.map((r) => r.bottom)) - said.bottom,
      overflows: el.scrollWidth > el.clientWidth,
      buttonsRight: apply.left >= said.right,
      keysRight: keys.left >= said.right,
    };
  });
  expect(fit.lines, "the text wraps to two lines").toBe(2);
  expect(fit.cut, "the consequence is not cut").toBeLessThanOrEqual(0.5);
  expect(fit.overflows).toBe(false);
  expect(fit.buttonsRight, "the buttons stay at the right").toBe(true);
  expect(fit.keysRight, "the key hint stays at the right").toBe(true);
});

/**
 * An apply is waited on under a ghost over both panes, their headers included,
 * since the rows on screen were compared before the changes the headers
 * already show. Its card says it is applying, names both files and what is
 * applied, and offers a Cancel; it is gone once the new rows land.
 */
test("an apply stands a ghost over both panes until its rows land", async ({ app, window }) => {
  await resize(app, window, WIDTH);
  const grid = await compare(window, REPEATED_KEY);
  await counted(grid, OPENED);
  await rekey(grid, "qty", "order_id");
  const ghosts = await watchPaneGhosts(grid);

  await grid.getByRole("button", { name: "Apply", exact: true }).click();

  await counted(grid, KEYED);
  await expect(grid.getByRole("status", { name: /^Applying/ })).toHaveCount(0);
  // The host answered the check while the apply ran (ADR-0081).
  await expectNotOrphaned(grid);
  const ghosted = await ghosts();
  expect(ghosted).toHaveLength(1);
  const seen = ghosted[0]!;
  const [heading, files, step, clock] = seen.card;
  expect(heading).toBe("Applying");
  expect(files).toMatch(/^Left.*-left\.xlsx · .*Right.*-right\.xlsx · /);
  expect(step).toContain("order_id");
  expect(step).toContain("qty");
  expect(clock).toMatch(/^\d\d:\d\d$/);
  expect(seen.cancel).toBe(true);
  expect(seen.over).toEqual({ left: true, right: true });
});

/** Rows in each file of the pair an apply is cancelled on: enough that re-keying takes seconds. */
const SLOW_ROWS = 2_000_000;

/**
 * The apply's ghost carries its Cancel: pressed, the ghost goes, the rows it
 * opened on are the ones in force, and the changes are still staged, since
 * cancelling an apply is not changing one's mind about what was set. A view
 * rebuilt mid-apply stands the ghost again, naming what is applied, on the
 * press's clock; a rebuilt view holds no draft, so its Cancel leaves nothing
 * staged. On a pair big enough that the apply is still running by then,
 * and still running at 2 s, when the clock line says the engine memory.
 */
test("an apply's ghost cancels it, and stands again in a view rebuilt mid-apply", async ({
  app,
  window,
}) => {
  test.setTimeout(120_000);
  await resize(app, window, ROOMY);
  const lines = Array.from({ length: SLOW_ROWS }, (_, row) => `${row},${row * 2}`);
  const csv = `id,n\n${lines.join("\n")}\n`;
  writeFileSync(join(WORKSPACE, "slow-left.csv"), csv);
  writeFileSync(join(WORKSPACE, "slow-right.csv"), csv);
  const grid = await compareFiles(
    window,
    join(WORKSPACE, "slow-left.csv"),
    join(WORKSPACE, "slow-right.csv"),
  );
  await expect(grid.getByText("These files have no differences")).toBeVisible({
    timeout: 60_000,
  });
  // `n` is proposed, `id` being a row counter (ADR-0013); the user keys on `id`.
  await rekey(grid, "n", "id");
  const apply = grid.getByRole("button", { name: "Apply", exact: true });
  const ghost = grid.getByRole("status", { name: /^Applying/ });

  await apply.click();
  await expect(ghost).toBeVisible();
  await expect(ghost).toContainText("id: compared → key");
  await ghost.getByRole("button", { name: "Cancel" }).click();

  await expect(ghost).toHaveCount(0);
  await expect(grid.getByText(STAGED)).toBeVisible();
  await expect(roleToggle(grid, "Remove id from key")).toBeVisible();
  await expect(grid.getByText("These files have no differences")).toBeVisible();

  await apply.click();
  const pressed = Date.now();
  await expect(ghost).toBeVisible();
  // Reloaded rather than hidden: a hidden tab keeps its page (ADR-0060).
  await runCommand(window, "Developer: Reload Webviews");
  const rebuilt = activeWebview(window).getByRole("status", { name: /^Applying/ });
  await expect(rebuilt).toBeVisible();
  await expect(rebuilt).toContainText("id: compared → key");
  // Read once, not retried: a clock started afresh by the rebuild reads behind the press.
  // From 2 s the line also says the engine memory, after the time (ADR-0098).
  const [, minutes, seconds] = /^(\d+):(\d+)/
    .exec((await rebuilt.locator(".ghostclock").textContent())!)!
    .map(Number);
  const waited = Math.floor((Date.now() - pressed) / 1000);
  expect(minutes! * 60 + seconds!).toBeGreaterThanOrEqual(waited - 1);
  // A wait of 2 s says the engine memory, in the status bar's format.
  await expect(rebuilt.locator(".ghostclock")).toHaveText(
    /^\d+:\d+ · engine (\d{1,3} MB|\d+\.\d GB)$/,
  );
  await rebuilt.getByRole("button", { name: "Cancel" }).click();

  await expect(rebuilt).toHaveCount(0);
  await expect(grid.getByText(/^Recomputing\./)).toBeHidden();
  await expect(roleToggle(grid, "Remove n from key")).toBeVisible();
});

/**
 * The Applying card names a column with no name by its number, as the column
 * lists do, and puts changes of one kind on one line with a count. The full
 * list is the line's hover. The pair is big, so the apply still runs when the
 * test reads the card.
 */
test("the Applying card names a blank column by its number and puts ignores on one line", async ({
  app,
  window,
}) => {
  test.setTimeout(120_000);
  await resize(app, window, ROOMY);
  // `id` is proposed as the key; the first row differs in every other column,
  // so none of them is quiet and each header shows (ADR-0023).
  const rest = Array.from(
    { length: SLOW_ROWS },
    (_, n) => `${n * 2 + 2},${n % 5},${n % 7},${n % 3}`,
  );
  const csv = (first: string): string => `id,,a,b\n${first}\n${rest.join("\n")}\n`;
  writeFileSync(join(WORKSPACE, "blank-left.csv"), csv("0,0,0,0"));
  writeFileSync(join(WORKSPACE, "blank-right.csv"), csv("0,9,8,8"));
  const grid = await compareFiles(
    window,
    join(WORKSPACE, "blank-left.csv"),
    join(WORKSPACE, "blank-right.csv"),
  );
  await expect(header(grid, "b")).toBeVisible({ timeout: 60_000 });

  await grid.getByTestId("column-header").nth(1).getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore / }).click();
  for (const column of ["a", "b"]) {
    await header(grid, column).getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: `Ignore ${column}:`, exact: false }).click();
  }
  const grouped = "Column 2 (no name) and 2 more: compared → ignored";
  await expect(grid.getByText("3 changes staged.")).toBeVisible();
  await expect(grid.getByText(grouped)).toBeVisible();

  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  const ghost = grid.getByRole("status", { name: /^Applying/ });
  await expect(ghost).toBeVisible();
  const step = ghost.getByText(grouped);
  await expect(step).toBeVisible();
  await expect(step).toHaveAttribute(
    "title",
    [
      "Column 2 (no name): compared → ignored",
      "a: compared → ignored",
      "b: compared → ignored",
    ].join("\n"),
  );
});

/**
 * *Swap Sides* is off while the tab cannot exchange (ADR-0067, ADR-0070): not
 * drawn in a new comparison with no pair yet, nor while the pair opens; off
 * while an apply runs. It is on once the rows have landed, and again once the
 * apply is cancelled. On a pair big enough that the open and the apply take
 * seconds.
 */
test("Swap Sides is off while the tab opens and while an apply runs", async ({ app, window }) => {
  test.setTimeout(120_000);
  await resize(app, window, ROOMY);
  const lines = Array.from({ length: SLOW_ROWS }, (_, row) => `${row},${row * 2}`);
  const csv = `id,n\n${lines.join("\n")}\n`;
  writeFileSync(join(WORKSPACE, "slow-left.csv"), csv);
  writeFileSync(join(WORKSPACE, "slow-right.csv"), csv);

  await runCommand(window, "Captain Grid: New Comparison");
  const grid = activeWebview(window);
  const button = swapSides(grid);
  await expect(grid.getByRole("combobox", { name: "Left file path", exact: true })).toBeVisible();
  await expect(button).toBeHidden();
  await pointSide(grid, "Left", join(WORKSPACE, "slow-left.csv"));
  await pointSide(grid, "Right", join(WORKSPACE, "slow-right.csv"));
  await expect(grid.getByRole("status", { name: /^Comparing/ })).toBeVisible();
  await expect(button).toBeHidden();
  await expect(grid.getByText("These files have no differences")).toBeVisible({
    timeout: 60_000,
  });
  await expect(button).toBeEnabled();

  await rekey(grid, "n", "id");
  const ghost = grid.getByRole("status", { name: /^Applying/ });
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(ghost).toBeVisible();
  await expect(button).toBeDisabled();
  await ghost.getByRole("button", { name: "Cancel" }).click();
  await expect(ghost).toHaveCount(0);
  await expect(button).toBeEnabled();
});

/**
 * Each pane is a grid a screen reader can read: named for its side and its
 * file's whole shape, counting every row the lens has rather than the ones
 * drawn, and each row headed by its number in that pane's file and its status;
 * by its status alone on the side an orphan row is missing from.
 *
 * On the differences of `big-uneven-block`, the lens is eight rows: the
 * run of A-1001 and A-1002, the five rows from A-1003 to A-1007, the run of
 * A-1008 and A-1009, and Z-7000. ARIA counts the header as its row 1, so
 * A-1004 is its row 4: `aria-rowindex`, not the number drawn.
 */
test("a screen reader reads each pane as a grid of the whole file", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await differencesOnly(grid);

  const left = grid.getByRole("grid", { name: /^Left: .*-left\.xlsx, \d+ rows, \d+ columns$/ });
  const right = grid.getByRole("grid", { name: /^Right: .*-right\.xlsx, \d+ rows, \d+ columns$/ });
  await expect(left).toHaveAttribute("aria-rowcount", "9");
  await expect(right).toHaveAttribute("aria-rowcount", "9");

  // As a screen reader is given it. The header names each column by its name
  // alone, over the statuses' column first, so the header over a cell is the
  // one in its place; each row starts with its status; a run is one cell; and
  // the rows are in the grid's order, the runs among them, on each side.
  const tree = await gridTree(window, grid);
  inOrder(tree, [
    'grid "Left: big-uneven-block-left.xlsx, 9 rows, 6 columns"',
    'columnheader "Row, Status"',
    'columnheader "order_id"',
    'columnheader "customer"',
    'row "2 unchanged rows"',
    'gridcell "2 unchanged rows"',
    'rowheader "4, removed"',
    'gridcell "A-1003"',
    'rowheader "5, changed"',
    'gridcell "A-1004"',
    'gridcell "Dunmore Bros"',
    'gridcell "45"',
    'row "2 unchanged rows"',
    'rowheader "added"',
    'grid "Right: big-uneven-block-right.xlsx, 7 rows, 6 columns"',
    'columnheader "Row, Status"',
    'rowheader "4, changed"',
    'gridcell "A-1004"',
    'gridcell "47.5"',
    'rowheader "6, added"',
    'gridcell "Z-7000"',
  ]);

  // Each row stands where it does in the whole lens. The row is its number's
  // box, which takes its cells in, so it is found by its header: A-1004's on the left.
  const row = grid.getByRole("row").filter({
    has: grid.getByRole("rowheader", { name: "5, changed", exact: true }),
  });
  await expect(row.first()).toHaveAttribute("aria-rowindex", "4");
  const run = grid.getByRole("row").filter({
    has: grid.getByRole("button", { name: "2 unchanged rows", exact: true, expanded: false }),
  });
  await expect(run.first()).toHaveAttribute("aria-rowindex", "2");
});

/**
 * Each pane numbers a row by its own file, from 1 as Excel counts, the header
 * row being row 1 (`big-uneven-block`), its number over the row numbers: the
 * left file is in `order_id` order and the right is not, since its Z-7000 is
 * its fifth data row and the key join draws it last.
 *
 *              left  right
 *     header    1     1
 *     A-1001    2     2
 *     A-1003    4           removed
 *     A-1004    5     4     changed
 *     A-1008    9     7
 *     A-1009    10    8
 *     Z-7000          6     added
 *
 * A side with no row shows no number, and a collapsed run's marker none at all.
 */
test("each pane numbers its rows by its own file", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await differencesOnly(grid);

  await expect(grid.getByTestId("header-number-left")).toHaveText("1");
  await expect(grid.getByTestId("header-number-right")).toHaveText("1");
  await numbersAre(grid, "A-1003", ["4", ""]);
  await numbersAre(grid, "A-1004", ["5", "4"]);
  await numbersAre(grid, "Z-7000", ["", "6"]);
  const run = runs(grid).getByRole("button", { name: "2 unchanged rows", exact: true }).first();
  expect(await numbersBeside(grid, run)).toEqual([]);

  await statusTab(grid, "All").click();
  await numbersAre(grid, "A-1001", ["2", "2"]);
  await numbersAre(grid, "A-1008", ["9", "7"]);
  await numbersAre(grid, "A-1009", ["10", "8"]);
  await numbersAre(grid, "Z-7000", ["", "6"]);
});

/**
 * In each pane, a number column's type word ends where its name and its values
 * end, the header row's number sits at the bottom right of the header on the
 * type words' line, and a row's number is on the line of the row's values, as
 * in a viewer.
 */
test("each pane's numbers sit on the lines of the names and values beside them", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const inLine = { type: 1, header: 2, headerRight: 1, row: 1 };
  for (const [side, value] of [
    ["left", "12"],
    ["right", "15"],
  ] as const) {
    const off = await numbersOffTheirLines(grid, side, "qty", value);
    for (const [part, most] of Object.entries(inLine)) {
      expect(off[part as keyof typeof off], `${side} ${part}`).toBeLessThanOrEqual(most);
    }
  }
});

/**
 * `captainGrid.rowNumbers` turned off takes the row-number column from both panes
 * of a comparison already open, and its width goes to the columns; each row
 * keeps a header a screen reader names by its status. Turned on again, each
 * pane numbers its rows by its own file once more.
 */
test("turning the row numbers off and on redraws an open comparison", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await numbersAre(grid, "A-1004", ["5", "4"]);
  const value = grid.getByText("A-1004", { exact: true }).first();
  const numbered = (await box(value)).x;

  try {
    userSettings({ "captainGrid.rowNumbers": false });
    await expect(grid.getByRole("rowheader", { name: "5, changed", exact: true })).toHaveCount(0, {
      timeout: 10_000 * PACE,
    });
    expect((await box(value)).x).toBeLessThan(numbered);
    await expect(
      grid.getByRole("rowheader", { name: "changed", exact: true }).first(),
    ).toBeAttached();
    await expect(grid.getByRole("columnheader", { name: "Status", exact: true })).toHaveCount(2);
  } finally {
    userSettings();
  }
  await numbersAre(grid, "A-1004", ["5", "4"]);
  expect((await box(value)).x).toBe(numbered);
});

/**
 * `captainGrid.firstRowNumber` set by a developer counts an open comparison's
 * rows from that number in both panes (ADR-0065), as a viewer's: the headers'
 * numbers, the rows', the Header row fields and the staged change, with
 * nothing compared again.
 */
test("the first row's number set to -1 counts an open comparison's rows from it", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await numbersAre(grid, "A-1004", ["5", "4"]);
  // A header row staged under the default count, and said again under the new one.
  await grid.getByRole("button", { name: "Read as" }).click();
  const row = grid.getByRole("spinbutton", { name: "Left header row" });
  await expect(row).toHaveValue("1");
  await row.fill("2");
  await row.press("Enter");
  await expect(grid.getByText("Left header row: 1 → 2")).toBeVisible();

  try {
    userSettings({ "captainGrid.firstRowNumber": -1 });
    await expect(grid.getByTestId("header-number-left")).toHaveText("-1", {
      timeout: 10_000 * PACE,
    });
    await expect(grid.getByTestId("header-number-right")).toHaveText("-1");
    await numbersAre(grid, "A-1004", ["3", "2"]);
    await counted(grid, COUNTS);
    await expect(grid.getByText("Left header row: -1 → 0")).toBeVisible();
    await expect(row).toHaveValue("0");
    await expect(row).toHaveAttribute("min", "-1");
    await grid.getByRole("button", { name: "Revert", exact: true }).click();
  } finally {
    userSettings();
  }
  await numbersAre(grid, "A-1004", ["5", "4"]);
});

/**
 * A row's number in either pane selects that aligned row in both, and a cell
 * clicked after it is all that is selected, in the pane it was clicked in
 * (ADR-0039).
 */
test("a row's number selects the row in both panes, and a cell clicked then selects that cell alone", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const left = grid.getByRole("gridcell", { name: "A-1004", exact: true }).first();
  const right = grid.getByRole("gridcell", { name: "A-1004", exact: true }).nth(1);
  const other = grid.getByRole("gridcell", { name: "A-1006", exact: true }).first();
  await expect(right).toBeVisible();
  const rest = { left: await marks(left), right: await marks(right), other: await marks(other) };

  await grid.getByRole("rowheader", { name: "5, changed", exact: true }).first().click();
  await expect.poll(() => marks(left)).not.toBe(rest.left);
  expect(await marks(right)).not.toBe(rest.right);
  expect(await marks(other)).toBe(rest.other);

  await right.click();
  // Off the cell, so what it wears is the selection and not the pointer's shade.
  await window.mouse.move(0, 0);
  await expect.poll(() => marks(left)).toBe(rest.left);
  expect(await marks(right)).not.toBe(rest.right);
  expect(await marks(other)).toBe(rest.other);
});

/**
 * A comparison put behind another tab and brought back is the comparison it
 * was: its cell still selected — not a grid read afresh, as a webview VS Code
 * tears down while hidden would be. The viewer keeps its filter and selection
 * the same way (`viewer.spec.ts`).
 */
test("a comparison behind another tab keeps its selection", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const right = grid.getByRole("gridcell", { name: "A-1004", exact: true }).nth(1);
  await expect(right).toBeVisible();
  const rest = await marks(right);
  await right.click();
  // Off the cell, so what it wears is the selection and not the pointer's shade.
  // In steps, as a hand moves it, so that the webview sees the pointer leave
  // the cell: after one jump out of the webview, it does not always hear it.
  await window.mouse.move(0, 0, { steps: 10 });
  await expect.poll(() => right.evaluate((element) => element.matches(":hover"))).toBe(false);
  await expect.poll(() => marks(right)).not.toBe(rest);
  const selected = await marks(right);

  await runCommand(window, "File: New Untitled Text File");
  await window.getByRole("tab", { name: new RegExp(`^${UNEVEN_BLOCK}`) }).click();

  const back = activeWebview(window);
  await counted(back, COUNTS);
  await window.mouse.move(0, 0);
  await expect
    .poll(() => marks(back.getByRole("gridcell", { name: "A-1004", exact: true }).nth(1)))
    .toBe(selected);
});

/**
 * Shift-click on a second cell in a pane selects the block between the two,
 * in that pane alone; Shift-click in the other pane selects just the cell
 * clicked there, since a block holds the cells of one file (ADR-0039).
 */
test("a Shift-click on a cell selects the block from the last cell clicked, in that pane alone", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const cell = (name: string, pane: number): Locator =>
    grid.getByRole("gridcell", { name, exact: true }).nth(pane);
  const corner = cell("Dunmore Bros", 0);
  const inside = cell("A-1004", 0);
  const outside = cell("12", 0);
  const across = cell("Dunmore Bros", 1);
  const there = cell("Fenwick Supply", 1);
  await expect(there).toBeVisible();
  const rest = {
    corner: await marks(corner),
    inside: await marks(inside),
    outside: await marks(outside),
    across: await marks(across),
    there: await marks(there),
  };

  await corner.click();
  await cell("A-1006", 0).click({ modifiers: ["Shift"] });
  // Off the cell, so what it wears is the selection and not the pointer's shade.
  await window.mouse.move(0, 0);
  await expect.poll(() => marks(inside)).not.toBe(rest.inside);
  expect(await marks(corner)).not.toBe(rest.corner);
  expect(await marks(outside)).toBe(rest.outside);
  expect(await marks(across)).toBe(rest.across);

  await there.click({ modifiers: ["Shift"] });
  await window.mouse.move(0, 0);
  await expect.poll(() => marks(inside)).toBe(rest.inside);
  expect(await marks(corner)).toBe(rest.corner);
  expect(await marks(there)).not.toBe(rest.there);
  expect(await marks(across)).toBe(rest.across);
});

/**
 * An arrow moves the selected cell within its pane and steps over a collapsed
 * run, which is not a row, as Shift with an arrow does growing a block; Shift+Space
 * then selects the row in both panes (ADR-0039).
 */
test("the arrows move the selected cell within its pane, and Shift grows a block, over a collapsed run", async ({
  front,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await differencesOnly(grid);
  const cell = (name: string, pane: number): Locator =>
    grid.getByRole("gridcell", { name, exact: true }).nth(pane);
  const start = cell("Fenwick Supply", 1);
  const beyond = cell("Unrelated Trading", 0);
  const across = cell("A-1006", 0);
  await expect(beyond).toBeVisible();
  const rest = {
    start: await marks(start),
    beyond: await marks(beyond),
    across: await marks(across),
  };

  await start.click();
  // On a row's number, which no pointer shades, so what the cells wear is the
  // selection: the cell clicked stays under a pointer moved out of the tab.
  await grid.getByRole("rowheader").first().hover();
  // Down onto the missing side of A-1007, then over the run to Z-7000.
  await window.keyboard.press("ArrowDown");
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => marks(beyond)).not.toBe(rest.beyond);
  expect(await marks(start)).toBe(rest.start);

  // Shift back over the run: a block from Z-7000 up to A-1006, in this pane.
  await window.keyboard.press("Shift+ArrowUp");
  await window.keyboard.press("Shift+ArrowUp");
  await expect.poll(() => marks(start)).not.toBe(rest.start);
  expect(await marks(beyond)).not.toBe(rest.beyond);
  expect(await marks(across)).toBe(rest.across);

  // From the active cell, Z-7000, where the block began: up to A-1006 alone.
  await window.keyboard.press("ArrowUp");
  await window.keyboard.press("ArrowUp");
  await expect.poll(() => marks(beyond)).toBe(rest.beyond);
  expect(await marks(start)).not.toBe(rest.start);
  expect(await marks(across)).toBe(rest.across);
  await window.keyboard.press("Shift+Space");
  await expect.poll(() => marks(across)).not.toBe(rest.across);
});

/**
 * VS Code restarted its extension host, and the tab stayed on screen with no
 * host behind it: an [[orphaned tab]] (ADR-0081). An apply in it finds out
 * within a few seconds: the Applying card goes, the rows it had stay, and the
 * banner says that the tab no longer answers.
 */
test("an orphaned comparison says so when an apply waits, and keeps its rows", async ({
  window,
}) => {
  const left = join(WORKSPACE, "orphaned-left.csv");
  const right = join(WORKSPACE, "orphaned-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name,region\n1,ann,north\n2,bob,south\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "north", exact: true })).toBeVisible();

  await restartExtensionHost(window);
  await header(grid, "region").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore region:/ }).click();
  await grid.getByRole("button", { name: "Apply", exact: true }).click();

  await expectOrphaned(grid);
  await expect(grid.getByRole("status", { name: /^Applying/ })).toHaveCount(0);
  await expect(grid.getByRole("gridcell", { name: "north", exact: true })).toBeVisible();
});

/** A filter that waits in an orphaned comparison finds out as an apply does (ADR-0081). */
test("an orphaned comparison says so when a filter waits", async ({ window }) => {
  const { grid, filterBox } = await compareFiltered(window);

  await restartExtensionHost(window);
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");

  await expectOrphaned(grid);
  await counted(grid, COUNTS);
});

/**
 * Reopen in an [[orphaned tab]] (ADR-0081) opens the same pair in a new tab,
 * in the orphaned tab's place: in its editor group, the second, between the
 * tabs around it. The columns the user staged are ignored; the orphaned tab
 * is gone.
 */
test("Reopen opens an orphaned comparison again in its place, with what was staged", async ({
  window,
}) => {
  const left = join(WORKSPACE, "reopen-left.csv");
  const right = join(WORKSPACE, "reopen-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,region\n1,anne,east\n2,rob,west\n");
  const label = "reopen-left.csv ↔ reopen-right.csv";
  // A tab in the first group, and one moved into a second, where the pair opens.
  await runCommand(window, "File: New Untitled Text File");
  await runCommand(window, "File: New Untitled Text File");
  await runCommand(window, "View: Move Editor into Next Group");
  const grid = await compareFiles(window, left, right);
  const secondGroup = window.locator(".editor-group-container").last();
  await expect(secondGroup.getByRole("tab", { name: label })).toHaveCount(1);
  await expect(grid.getByRole("gridcell", { name: "east", exact: true })).toBeVisible();
  await runCommand(window, "File: New Untitled Text File");
  await window.getByRole("tab", { name: label }).click();
  const before = await editorTabs(window);

  await restartExtensionHost(window);
  for (const column of ["name", "region"]) {
    await header(grid, column).getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: new RegExp(`^Ignore ${column}:`) }).click();
  }
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await expectOrphaned(grid);
  await pressReopen(window, grid);

  const reopened = activeWebview(window);
  await expect(
    reopened.getByText(
      "Differing only in columns set to ignored: name in 2 rows, region in 2 rows.",
    ),
  ).toBeVisible({ timeout: 20_000 * PACE });
  await expectNotOrphaned(reopened);
  await expect(window.getByRole("tab", { name: label })).toHaveCount(1);
  await expect(secondGroup.getByRole("tab", { name: label })).toHaveCount(1);
  await expect.poll(() => editorTabs(window)).toEqual(before);
});

/** With nothing staged, Reopen keeps the profile the tab had applied (ADR-0081). */
test("Reopen keeps an orphaned comparison's applied profile", async ({ window }) => {
  const left = join(WORKSPACE, "reopen-applied-left.csv");
  const right = join(WORKSPACE, "reopen-applied-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,region\n1,ann,east\n2,bob,west\n");
  const grid = await compareFiles(window, left, right);
  await header(grid, "region").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore region:/ }).click();
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  const ignored = "Differing only in columns set to ignored: region in 2 rows.";
  await expect(grid.getByText(ignored)).toBeVisible();

  await restartExtensionHost(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("ann");
  await filterBox.press("Enter");
  await expectOrphaned(grid);
  await pressReopen(window, grid);

  const reopened = activeWebview(window);
  await expect(reopened.getByText(ignored)).toBeVisible({ timeout: 20_000 * PACE });
  await expect(
    window.getByRole("tab", { name: "reopen-applied-left.csv ↔ reopen-applied-right.csv" }),
  ).toHaveCount(1);
});

/**
 * Two [[orphaned tab]]s: Reopen in one replaces only that one, and the other
 * stays as it was, orphaned (ADR-0081).
 */
test("Reopen in one of two orphaned comparisons closes only that one", async ({ window }) => {
  const pair = (name: string) => {
    const [left, right] = [`${name}-left.csv`, `${name}-right.csv`];
    writeFileSync(join(WORKSPACE, left), "id,name\n1,ann\n2,bob\n");
    writeFileSync(join(WORKSPACE, right), "id,name\n1,anne\n2,bob\n");
    return {
      left: join(WORKSPACE, left),
      right: join(WORKSPACE, right),
      label: `${left} ↔ ${right}`,
    };
  };
  const first = pair("reopen-first");
  const second = pair("reopen-second");
  await compareFiles(window, first.left, first.right);
  const grid = await compareFiles(window, second.left, second.right);
  await expect(grid.getByRole("gridcell", { name: "anne", exact: true })).toBeVisible();

  await restartExtensionHost(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("ann");
  await filterBox.press("Enter");
  await expectOrphaned(grid);
  await pressReopen(window, grid);

  await expect(
    activeWebview(window).getByRole("gridcell", { name: "anne", exact: true }),
  ).toBeVisible({
    timeout: 20_000 * PACE,
  });
  await expect(window.getByRole("tab", { name: second.label })).toHaveCount(1);
  await expect(window.getByRole("tab", { name: first.label })).toHaveCount(1);
});

/**
 * An [[orphaned tab]] and a live tab of the same pair, which the new host
 * opened: Reopen in the orphaned one replaces only it, and the live tab
 * stays (ADR-0081). Neither of the two left says that it no longer answers.
 */
test("Reopen in an orphaned comparison leaves a live tab of the same pair open", async ({
  window,
}) => {
  const left = join(WORKSPACE, "reopen-live-left.csv");
  const right = join(WORKSPACE, "reopen-live-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,anne\n2,bob\n");
  const tabs = window.getByRole("tab", { name: "reopen-live-left.csv ↔ reopen-live-right.csv" });
  const anne = (grid: FrameLocator) => grid.getByRole("gridcell", { name: "anne", exact: true });
  await expect(anne(await compareFiles(window, left, right))).toBeVisible();

  await restartExtensionHost(window);
  await expect(anne(await compareFiles(window, left, right))).toBeVisible();
  await expect(tabs).toHaveCount(2);
  await tabs.first().click();
  const orphan = activeWebview(window);
  const filterBox = orphan.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("ann");
  await filterBox.press("Enter");
  await expectOrphaned(orphan);
  await pressReopen(window, orphan);

  await expect(anne(activeWebview(window))).toBeVisible({ timeout: 20_000 * PACE });
  await expect(tabs).toHaveCount(2);
  for (const at of [0, 1]) {
    await tabs.nth(at).click();
    await expect(anne(activeWebview(window))).toBeVisible();
    await expectNotOrphaned(activeWebview(window));
  }
});

/**
 * Reopen in an orphaned comparison with a side at a git version (ADR-0081)
 * compares the same version again: its link carries the side's ref, as
 * `captain-grid changes` sends one (ADR-0066). The UI suite runs with git
 * off, so this test turns it on, as the link test of a git version does.
 */
test("Reopen opens an orphaned comparison of a git version on the same version", async ({
  window,
}) => {
  const { file } = await changedInGit(window);
  userSettings({ "git.enabled": true });
  try {
    await openLink(window, "compare", { left: file, leftRef: "HEAD", right: file });
    const label = "orders.xlsx (HEAD) ↔ orders.xlsx";
    await expect(window.getByRole("tab", { name: label, selected: true })).toBeVisible({
      timeout: 30_000 * PACE,
    });
    const grid = activeWebview(window);
    await counted(grid, COUNTS);

    await restartExtensionHost(window);
    const filterBox = grid.getByRole("textbox", { name: "Filter" });
    await filterBox.pressSequentially("ann");
    await filterBox.press("Enter");
    await expectOrphaned(grid);
    await pressReopen(window, grid);

    await expect(window.getByRole("tab", { name: label, selected: true })).toBeVisible({
      timeout: 30_000 * PACE,
    });
    const reopened = activeWebview(window);
    await counted(reopened, COUNTS);
    await expectNotOrphaned(reopened);
    await expect(window.getByRole("tab", { name: label })).toHaveCount(1);
  } finally {
    userSettings();
  }
});

/**
 * A double-click on a cell selects its row, in both panes, as a click on the
 * row's number does (ADR-0039).
 */
test("a double-click on a cell selects its row in both panes", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const left = grid.getByRole("gridcell", { name: "A-1004", exact: true }).first();
  const right = grid.getByRole("gridcell", { name: "A-1004", exact: true }).nth(1);
  const other = grid.getByRole("gridcell", { name: "A-1006", exact: true }).first();
  await expect(right).toBeVisible();
  const rest = { left: await marks(left), other: await marks(other) };

  await right.dblclick();
  await expect.poll(() => marks(left)).not.toBe(rest.left);
  expect(await marks(other)).toBe(rest.other);
});

/**
 * Wide enough to pin a column beside the row numbers, too narrow for every
 * column once the quiet ones are shown. A pin must leave room for one more
 * column of `COLUMN` width (src/view/geometry.ts) in each pane. At 900 there
 * is not room for order_id, which the glyph before its type word makes wider.
 * shortcut: a width set by hand, set it again when a pin test is refused.
 */
const SCROLLS = 1000;

/**
 * At `SCROLLS` the columns do not fit, and no row present on both sides differs
 * in customer, ship_date or status. But the pair has an added row, Z-7000, and
 * three removed ones, and those rows have values in every column. So no column
 * is quiet (ADR-0023): every column shows, and there is no button to hide any.
 */
test("a comparison with added or removed rows has no quiet columns", async ({ app, window }) => {
  await resize(app, window, SCROLLS);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expect(header(grid, "customer")).toBeVisible();
  await expect(grid.getByText("Unrelated Trading", { exact: true })).toHaveCount(1);
  await expect(grid.getByRole("button", { name: QUIET_BUTTON })).toHaveCount(0);
});

/**
 * The row numbers are held at each pane's edge, as the pinned run is, and ahead
 * of it: a sideways scroll slides the scrolling columns under both and moves
 * neither.
 */
/**
 * Cmd+C (Ctrl+C off a Mac) puts the cells selected on the clipboard as Excel
 * and LibreOffice paste them: a block from its own pane, and a row from both
 * panes side by side under each file's names, blank on the side an orphan row
 * is missing from; a column, over the rows the differences show and not those
 * a collapsed run hides.
 */
test("Cmd+C copies the cells selected, a row from both panes side by side", async ({
  clipboard,
  app,
  window,
}) => {
  const left = join(WORKSPACE, "copy-left.csv");
  const right = join(WORKSPACE, "copy-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n3,cy\n");
  writeFileSync(right, "id,name\n1,ann\n2,bobby\n3,cy\n");
  const grid = await compareFiles(window, left, right);
  await differencesOnly(grid);
  await app.evaluate(({ clipboard }) => clipboard.clear());
  const bobby = grid.getByRole("gridcell", { name: "bobby", exact: true });
  await expect(bobby).toBeVisible();

  await bobby.click();
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("bobby\r\n");

  await bobby.dblclick();
  await window.keyboard.press("ControlOrMeta+c");
  // An added row: the left file has none, so its side is blank.
  await expect.poll(clipboard).toBe("id\tname\tid\tname\r\n\t\t2\tbobby\r\n");

  await bobby.click();
  await window.keyboard.press("Control+Space");
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("name\tname\r\nbob\t\r\n\tbobby\r\n");
});

/**
 * A block of cells is in one pane, so only that pane's foot shows its
 * [[selection figures]]; the other foot does not change (ADR-0107).
 * `viewer.spec.ts` checks the viewer (parity).
 */
test("a block in one pane shows its selection figures in that pane's foot only", async ({
  window,
}) => {
  const left = join(WORKSPACE, "figures-left.csv");
  const right = join(WORKSPACE, "figures-right.csv");
  writeFileSync(left, "id,price,qty\n1,19.99,12\n2,5,4800\n3,1000,3\n");
  writeFileSync(right, "id,price,qty\n1,21,12\n2,4.5,4800\n3,999,3\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  await expect(cell("19.99")).toBeVisible();
  const feet = grid.locator(".footbox");

  await cell("19.99").click();
  await cell("1,000").click({ modifiers: ["Shift"] });
  await expect(feet.nth(0).locator(".footfigures")).toHaveText("Count3Sum1,024.99Average341.66");
  await expectFigures(feet.nth(1), "");

  await cell("4.5").click();
  await cell("999").click({ modifiers: ["Shift"] });
  await expect(feet.nth(1).locator(".footfigures")).toHaveText("Count2Sum1,003.5Average501.75");
  await expectFigures(feet.nth(0), "");
});

/**
 * Each pane's shape and size keep the right end of its foot in every painted
 * frame while the selection in the left pane goes from a block to another
 * block, to one cell, and to none with Escape; the right pane's shape does not
 * move either (ADR-0107, "The foot does not move on a selection").
 * `viewer.spec.ts` checks the viewer (parity).
 */
test("a selection does not move the shape in either pane's foot", async ({ window }) => {
  const left = join(WORKSPACE, "figures-still-left.csv");
  const right = join(WORKSPACE, "figures-still-right.csv");
  writeFileSync(left, "id,price,qty\n1,19.99,12\n2,5,4800\n3,1000,3\n");
  writeFileSync(right, "id,price,qty\n1,21,12\n2,4.5,4800\n3,999,3\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await expect(cell("19.99")).toBeVisible();
  const feet = grid.locator(".footbox");
  await expectShapeAtRightEnd(feet.nth(0));
  await expectShapeAtRightEnd(feet.nth(1));
  const shapes = [await watchShape(feet.nth(0)), await watchShape(feet.nth(1))];

  await cell("19.99").click();
  await cell("1,000").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count3Sum1,024.99Average341.66");
  await expectShapeAtRightEnd(feet.nth(0));
  await cell("12").click();
  await cell("4,800").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count2Sum4,812Average2,406.00");
  await expectShapeAtRightEnd(feet.nth(0));
  await cell("19.99").click();
  await expectFigures(feet.nth(0), "");
  await cell("1,000").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count3Sum1,024.99Average341.66");
  await window.keyboard.press("Escape");
  await expectFigures(feet.nth(0), "");

  for (const shape of shapes) {
    expectShapeStill(await shape.stop());
  }
  await expectFigures(feet.nth(1), "");
});

/**
 * From one block to another, each pane's foot keeps its figure elements and
 * writes only the numbers that changed, no frame shows it with no figures,
 * and the other pane's foot does not change; the same figures change nothing
 * in either foot and are not said again. After a change in place, the right
 * Sum's hover card gives the new left Sum and difference. In a narrow foot, an
 * item that dropped does not come back for a frame (ADR-0107). Each block is
 * a Shift-click from one cell, or a header click, so no step selects one
 * cell. `viewer.spec.ts` checks the viewer (parity).
 */
test("each pane's foot writes only the numbers that change", async ({ app, window }) => {
  await resize(app, window, 1600);
  const left = join(WORKSPACE, "figures-kept-left.csv");
  const right = join(WORKSPACE, "figures-kept-right.csv");
  writeFileSync(left, "id,price,qty,more\n1,19.99,12,4800\n2,5,4800,12\n3,1000,3,3\n");
  writeFileSync(right, "id,price,qty,more\n1,21,12,4800\n2,4.5,4800,12\n3,999,7,7\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await expect(cell("19.99")).toBeVisible();
  const feet = grid.locator(".footbox");
  // Each block is of 5 and one cell next to it.
  await cell("5").click();
  await cell("19.99").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count2Sum24.99Average12.50");

  let watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await cell("1,000").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count2Sum1,005Average502.50");
  let [shown, other] = [await watches[0]!.stop(), await watches[1]!.stop()];
  expect(shown.same, "the same figure elements").toBe(true);
  expect(shown.rebuilt, "figure elements added or removed").toEqual([]);
  expect([...shown.written].sort(), "numbers written").toEqual(["Average", "Sum"]);
  expect(shown.said).toEqual(["Count 2, Sum 1,005, Average 502.50"]);
  expectFiguresInEveryFrame(shown.frames);
  expect(other.changes, "changes to the other pane's foot").toBe(0);

  await header(grid, "price").click();
  await expectFigures(feet.nth(1), "Count3Sum1,024.5Average341.50");
  watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await header(grid, "qty").click();
  await expectFigures(feet.nth(0), "Count3Sum4,815Average1,605.00");
  await expectFigures(feet.nth(1), "Count3Sum4,819Average1,606.33");
  for (const watch of watches) {
    const watched = await watch.stop();
    expect(watched.same, "the same figure elements").toBe(true);
    expect(watched.rebuilt, "figure elements added or removed").toEqual([]);
    expect([...watched.written].sort(), "numbers written").toEqual(["Average", "Sum"]);
    expectFiguresInEveryFrame(watched.frames);
  }
  await expectFigureCard(
    grid,
    feet.nth(1).getByRole("button", { name: "Sum 4,819" }),
    "Sum of 3 number cellsLeft: 4,815 · +4Click to copy",
  );

  // The same figures from another column on each side.
  watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await header(grid, "more").click();
  await expectFiguresCame(grid);
  await expectFigures(feet.nth(1), "Count3Sum4,819Average1,606.33");
  [shown, other] = [await watches[0]!.stop(), await watches[1]!.stop()];
  for (const watched of [shown, other]) {
    expect(watched.changes, "changes to the foot").toBe(0);
    expect(watched.said, "words said again").toEqual([]);
    expectFiguresInEveryFrame(watched.frames);
  }

  // In a narrow foot, Average stays out for the same figures.
  await expectFootDropsAverageFirst(app, window, feet.nth(0), 1600);
  const watch = await watchFigures(feet.nth(0));
  await header(grid, "qty").click();
  await expectFiguresCame(grid);
  await expectFigures(feet.nth(0), "Count3Sum4,815");
  const narrow = await watch.stop();
  expect(narrow.flipped, "Average shown and hidden again").not.toContain("Average");
  for (const [at, items] of narrow.frames.entries()) {
    expect(items, `items in frame ${at}`).not.toContain("Average");
  }
  expectFiguresInEveryFrame(narrow.frames);
});

/**
 * Between two selections in the left pane, its foot does not glitch
 * (`expectFootNeverGlitches`): from a block to a block with numbers of the
 * same digits nothing moves; to a block with more digits only the figures
 * move left; to one cell the figures go, and nothing else moves. The right
 * pane's foot does not change (ADR-0107). Each block is a Shift-click from
 * one anchor, so no step selects one cell. `viewer.spec.ts` checks the viewer
 * (parity).
 */
test("each pane's foot moves nothing between two selections", async ({ app, window }) => {
  await resize(app, window, 1600);
  const left = join(WORKSPACE, "figures-still-left.csv");
  const right = join(WORKSPACE, "figures-still-right.csv");
  writeFileSync(left, "id,a,b,c\n1,20,3,4000\n2,50,11,10\n");
  writeFileSync(right, "id,a,b,c\n1,21,5,4001\n2,52,13,12\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await expect(cell("20")).toBeVisible();
  const feet = grid.locator(".footbox");
  await cell("20").click();
  await cell("50").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count2Sum70Average35.00");

  const steps: [Locator, string][] = [
    // The same count of digits in each number.
    [cell("11"), "Count4Sum84Average21.00"],
    // More digits in Sum and Average.
    [cell("10"), "Count6Sum4,094Average682.33"],
  ];
  for (const [to, shown] of steps) {
    const watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
    await to.click({ modifiers: ["Shift"] });
    await expectFigures(feet.nth(0), shown);
    const [watched, other] = [await watches[0]!.stop(), await watches[1]!.stop()];
    expect(watched.same, "the same figure elements").toBe(true);
    expectFootNeverGlitches(watched.boxes);
    expect(other.changes, "changes to the other pane's foot").toBe(0);
  }

  const watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await cell("20").click();
  await expectFigures(feet.nth(0), "");
  const [watched, other] = [await watches[0]!.stop(), await watches[1]!.stop()];
  expectFootNeverGlitches(watched.boxes, ["Count", "Sum", "Average", "sigma"]);
  expect(other.changes, "changes to the other pane's foot").toBe(0);
});

/**
 * While a slow count of a whole column runs on both sides, each pane's foot
 * keeps its old figures in their place, muted once the count is late, with
 * no text and no spinner after them, until its own side's new ones come;
 * then they show in full colour. When one side's come, the other pane's foot
 * does not change. No frame shows either foot with no figures, and nothing
 * else in a foot changes (`expectFootNeverGlitches`). From a block in the
 * left pane to a whole column, the right foot, with no old figures, shows
 * none until its own come, and its hover card says *Counting…* meanwhile
 * (ADR-0107). `viewer.spec.ts` checks the viewer (parity).
 */
test("each pane's foot keeps its old figures until its own side's new ones come", async ({
  window,
}) => {
  const left = join(WORKSPACE, "figures-slow-left.csv");
  const right = join(WORKSPACE, "figures-slow-right.csv");
  writeFileSync(left, "id,a,b\n1,1,10\n2,2,20\n3,3,30\n");
  writeFileSync(right, "id,a,b\n1,1,11\n2,2,21\n3,4,31\n");
  const grid = await compareFiles(window, left, right);
  const feet = grid.locator(".footbox");
  await header(grid, "a").click();
  await expectFigures(feet.nth(0), "Count3Sum6Average2.00");
  await expectFigures(feet.nth(1), "Count3Sum7Average2.33");

  const slow = await holdFigures(grid);
  const watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await header(grid, "b").click();
  for (const foot of [feet.nth(0), feet.nth(1)]) {
    await expect(foot.locator(".footfigure.muted")).toHaveCount(3);
  }
  await expectFigures(feet.nth(0), "Count3Sum6Average2.00");
  await expectFigures(feet.nth(1), "Count3Sum7Average2.33");

  const other = await watchFigures(feet.nth(1));
  await slow.release("left");
  await expectFigures(feet.nth(0), "Count3Sum60Average20.00");
  await expect(feet.nth(0).locator(".footfigure.muted")).toHaveCount(0);
  await expectFigures(feet.nth(1), "Count3Sum7Average2.33");
  expect((await other.stop()).changes, "changes to the other pane's foot").toBe(0);

  await slow.release("right");
  await expectFigures(feet.nth(1), "Count3Sum63Average21.00");
  await expect(feet.nth(1).locator(".footfigure.muted")).toHaveCount(0);
  for (const watch of watches) {
    const watched = await watch.stop();
    expect(watched.same, "the same figure elements").toBe(true);
    expect(watched.rebuilt, "figure elements added or removed").toEqual([]);
    expectFiguresInEveryFrame(watched.frames);
    expectFootNeverGlitches(watched.boxes);
  }

  // A block in the left pane, then a whole column: the right foot has no old figures.
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await cell("10").click();
  await expectFigures(feet.nth(1), "");
  await cell("20").click({ modifiers: ["Shift"] });
  await slow.release("left");
  await expectFigures(feet.nth(0), "Count2Sum30Average15.00");
  const [shown, empty] = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await header(grid, "a").click();
  await expect(feet.nth(0).locator(".footfigure.muted")).toHaveCount(3);
  await expect(async () => {
    await feet.nth(1).locator(".footsize").hover();
    await expect(grid.locator("#barcard")).toContainText(COUNTING, { timeout: 3_000 });
  }).toPass();
  await expectFigures(feet.nth(1), "");
  await slow.release("left");
  await expectFigures(feet.nth(0), "Count3Sum6Average2.00");
  await expectFigures(feet.nth(1), "");
  await slow.release("right");
  await expectFigures(feet.nth(1), "Count3Sum7Average2.33");
  expectFootNeverGlitches((await shown.stop()).boxes);
  expectFiguresComeTogether((await empty.stop()).frames);

  // While both feet are grey, the right Sum's card still gives the left Sum and the difference.
  await header(grid, "b").click();
  for (const foot of [feet.nth(0), feet.nth(1)]) {
    await expect(foot.locator(".footfigure.muted")).toHaveCount(3);
  }
  const sum = feet.nth(1).getByRole("button", { name: "Sum 7" });
  await expectFigureCard(grid, sum, "Sum of 3 number cellsLeft: 6 · +1Click to copy");
});

/**
 * In a comparison of two workbooks of 12 sheets, each pane's strip of
 * [[sheet tabs]] keeps its place and width in every painted frame while the
 * selection in the left pane goes from a block to another and to none with
 * Escape. The left strip scrolls with its arrows to each sheet beside the
 * figures, and in a narrow pane keeps one tab and its arrows (`stripRoom`).
 * `viewer.spec.ts` checks the viewer (parity).
 */
test("a selection does not move or narrow either pane's sheet tabs", async ({ app, window }) => {
  await resize(app, window, 1600);
  const left = await placeSheets(window, "figures-months-left.xlsx", MONTHS);
  const right = await placeSheets(window, "figures-months-right.xlsx", [
    "January=id,name*",
    ...MONTHS.slice(1),
  ]);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await expect(cell("id 1")).toBeVisible();
  const feet = grid.locator(".footbox");
  const strips = [await watchStrip(feet.nth(0)), await watchStrip(feet.nth(1))];

  await cell("id 1").click();
  await cell("name 2").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count4");
  await cell("id 1").click();
  await cell("id 2").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count2");
  await window.keyboard.press("Escape");
  await expectFigures(feet.nth(0), "");
  for (const strip of strips) {
    expectStripStill(await strip.stop());
  }

  const tabs = sheetTabs(grid, "Left");
  const before = grid.getByRole("button", { name: "Scroll left sheets left" });
  const after = grid.getByRole("button", { name: "Scroll left sheets right" });
  await expectEachSheetReached(tabs, before, after);
  await cell("id 1").click();
  await cell("name 2").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count4");
  await expectEachSheetReached(tabs, before, after);
  await expectNarrowFootKeepsOneTab(app, window, feet.nth(0), 1600);
});

/**
 * A column is selected on both sides, so each pane's foot shows the
 * [[selection figures]] of its own file's column, at its own decimals
 * (ADR-0107). `viewer.spec.ts` checks the viewer (parity).
 */
test("a header click shows each side's selection figures in its own foot", async ({ window }) => {
  const left = join(WORKSPACE, "figures-column-left.csv");
  const right = join(WORKSPACE, "figures-column-right.csv");
  writeFileSync(left, "id,price,qty\n1,19.99,12\n2,5,4800\n3,1000,3\n");
  writeFileSync(right, "id,price,qty\n1,21,12\n2,4.5,4800\n3,999,3\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "19.99", exact: true })).toBeVisible();
  const feet = grid.locator(".footbox");

  await header(grid, "price").click();
  await expect(feet.nth(0).locator(".footfigures")).toHaveText("Count3Sum1,024.99Average341.66");
  await expect(feet.nth(1).locator(".footfigures")).toHaveText("Count3Sum1,024.5Average341.50");
  await expect(grid.getByTestId("figures-said")).toHaveText(
    "Left: Count 3, Sum 1,024.99, Average 341.66; Right: Count 3, Sum 1,024.5, Average 341.50",
  );

  await window.keyboard.press("Escape");
  await expectFigures(feet.nth(0), "");
  await expectFigures(feet.nth(1), "");
});

/**
 * A click on a figure puts its value on the clipboard without groups, as in a
 * viewer (`viewer.spec.ts`, parity). The right Sum's hover card also gives the
 * left Sum and the difference, at the right side's decimals, with its sign.
 */
test("a click on the right Sum copies it, and its hover card gives the difference to the left", async ({
  clipboard,
  app,
  window,
}) => {
  const left = join(WORKSPACE, "figures-change-left.csv");
  const right = join(WORKSPACE, "figures-change-right.csv");
  writeFileSync(left, "id,price\n1,19.99\n2,5.00\n3,1000.00\n");
  writeFileSync(right, "id,price\n1,21.50\n2,4.50\n3,999.25\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "19.99", exact: true })).toBeVisible();
  const feet = grid.locator(".footbox");

  await header(grid, "price").click();
  await expect(feet.nth(0).locator(".footfigures")).toHaveText("Count3Sum1,024.99Average341.66");
  const sum = feet.nth(1).getByRole("button", { name: "Sum 1,025.25" });
  await expect(sum).toBeVisible();
  await app.evaluate(({ clipboard }) => clipboard.clear());

  await sum.click();
  await expect.poll(clipboard).toBe("1025.25");
  await expectFigureCard(grid, sum, "Sum of 3 number cellsLeft: 1,024.99 · +0.26Click to copy");
});

/**
 * A pane's foot with too little room drops whole items, Average first, and
 * keeps Sum (`footFit`). `viewer.spec.ts` checks the viewer (parity).
 */
test("a narrow pane's foot drops Average and keeps Sum", async ({ app, window }) => {
  await resize(app, window, 1600);
  const left = join(WORKSPACE, "figures-narrow-left.csv");
  const right = join(WORKSPACE, "figures-narrow-right.csv");
  writeFileSync(left, "id,amount\n1,1234567.25\n2,7654321.75\n3,1111111.50\n");
  writeFileSync(right, "id,amount\n1,1234567.5\n2,7654321.5\n3,1111111.75\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  const foot = grid.locator(".footbox").nth(0);
  await cell("1,111,111.50").click();
  await cell("1,234,567.25").click({ modifiers: ["Shift"] });
  await expect(foot.locator(".footfigures")).toHaveText(
    "Count3Sum10,000,000.50Average3,333,333.50",
  );

  await expectFootDropsAverageFirst(app, window, foot, 1600);
});

/**
 * Tab moves into each pane's grid with no mouse, as in a viewer: the first
 * cell seen in the left pane, then the same row and column in the right, so
 * the old value is read and then the new. A step of the difference cursor
 * tells a screen reader which difference of how many it is on, its row and
 * the column that differs, and leaves the selection where it was.
 */
test("Tab moves into each pane's grid, and a step of the cursor is said", async ({ window }) => {
  const left = join(WORKSPACE, "said-left.csv");
  const right = join(WORKSPACE, "said-right.csv");
  writeFileSync(left, "id,name,amount\n1,ann,5\n2,bob,6\n");
  writeFileSync(right, "id,name,amount\n1,ann,5\n2,bob,7\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "7", exact: true })).toBeVisible();

  await tabIntoGrid(window, grid, 0);
  await expect.poll(() => pointedAt(grid, 0)).toBe("1");
  await window.keyboard.press("ArrowDown");
  await window.keyboard.press("ArrowRight");
  await window.keyboard.press("ArrowRight");
  await expect.poll(() => pointedAt(grid, 0)).toBe("6");
  await tabIntoGrid(window, grid, 1);
  await expect.poll(() => pointedAt(grid, 1)).toBe("7");
  expect(await pointedAt(grid, 0)).toBeNull();

  await press(window, "Alt+F5");
  await expect(grid.getByTestId("difference-said")).toHaveText(
    /^Difference 1 of 1, changed, row \d+, amount$/,
  );
  await expect.poll(() => pointedAt(grid, 1)).toBe("7");
});

/**
 * A comparison opens with the left grid in the focus and its first cell seen
 * as the active cell, as a viewer opens with its grid. The right grid has no
 * active cell. Back from the explorer, the focus goes to where it was in the tab.
 */
test("the left grid has the focus on open, and the focus comes back to the tab", async ({
  window,
}) => {
  const left = join(WORKSPACE, "focused-left.csv");
  const right = join(WORKSPACE, "focused-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bobby\n");
  await openLink(window, "compare", { left, right });
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "bobby", exact: true })).toBeVisible();

  await expectFirstKeyStarts(window, grid, "1", "2");
  expect(await pointedAt(grid, 1)).toBeNull();
  await expectFocusComesBack(window, grid);
});

/**
 * A comparison opened from the explorer's menu (*Select for Compare*, then
 * *Compare with Selected*) opens with the focus in its left grid too, as one
 * opened by a link does: ↓ moves from the first cell seen at once.
 */
test("a comparison opened from the explorer's menu has the focus in its left grid", async ({
  window,
}) => {
  writeFileSync(join(WORKSPACE, "menu-focus-left.csv"), "id,name\n1,ann\n2,bob\n");
  writeFileSync(join(WORKSPACE, "menu-focus-right.csv"), "id,name\n1,ann\n2,bobby\n");
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "menu-focus-left.csv", "Captain Grid: Select for Compare");
  await explorerMenu(window, "menu-focus-right.csv", "Captain Grid: Compare with Selected");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "bobby", exact: true })).toBeVisible();

  await expect(grid.getByRole("grid").nth(0)).toBeFocused();
  await expect.poll(() => pointedAt(grid, 0)).toBe("1");
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => pointedAt(grid, 0)).toBe("2");
  expect(await pointedAt(grid, 1)).toBeNull();
});

/**
 * A comparison chosen in its own tab (*New Comparison*) opens with the focus
 * in its left grid too, as one opened by a link does. The path field that had
 * the focus goes as the comparison opens, and the focus does not stay on
 * nothing. The first cell seen is the active cell, with no focus ring.
 */
test("a comparison chosen in its tab opens with the focus in its left grid", async ({
  window,
}) => {
  const left = join(WORKSPACE, "chosen-focus-left.csv");
  const right = join(WORKSPACE, "chosen-focus-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bobby\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "bobby", exact: true })).toBeVisible();

  await expect(grid.getByRole("grid").nth(0)).toBeFocused();
  await expect.poll(() => pointedAt(grid, 0)).toBe("1");
  const active = await grid.getByRole("grid").nth(0).getAttribute("aria-activedescendant");
  expect(await hasFocusRing(grid.locator(`[id="${active}"]`))).toBe(false);
  await expectFirstKeyStarts(window, grid, "1", "2");
  expect(await pointedAt(grid, 1)).toBeNull();
});

/**
 * A click in the tab while a comparison opens is the user's: the open does not
 * then move the focus to the left grid, and selects no cell.
 */
test("a click while a comparison opens keeps the focus off its grid", async ({ window }) => {
  test.setTimeout(120_000);
  const lines = Array.from({ length: SLOW_ROWS }, (_, row) => `${row},${row * 2}`);
  const csv = `id,n\n${lines.join("\n")}\n`;
  const left = join(WORKSPACE, "clicked-open-left.csv");
  const right = join(WORKSPACE, "clicked-open-right.csv");
  writeFileSync(left, csv);
  writeFileSync(right, csv);
  await openLink(window, "compare", { left, right });
  const grid = activeWebview(window);
  const ghost = grid.getByRole("status", { name: /^Comparing/ });
  await expect(ghost).toBeVisible();
  // On the ghost's corner, away from its Cancel.
  await ghost.click({ position: { x: 2, y: 2 } });
  await expect(grid.getByText("These files have no differences")).toBeVisible({
    timeout: 60_000,
  });

  await expect(grid.getByRole("grid").nth(0)).not.toBeFocused();
  expect(await pointedAt(grid, 0)).toBeNull();
});

/**
 * The first cell seen, which a comparison opens on, counts a pinned column as
 * the first column. On a grid scrolled down, it is the first row in view, so
 * the view does not jump. As in a viewer (parity).
 */
test("the first cell seen is in the pinned column, and in the first row in view", async ({
  window,
}) => {
  const left = join(WORKSPACE, "first-seen-left.csv");
  const right = join(WORKSPACE, "first-seen-right.csv");
  writeFileSync(
    left,
    `id,name\n${Array.from({ length: 300 }, (_, at) => `${at + 1},row${at + 1}`).join("\n")}\n`,
  );
  writeFileSync(
    right,
    `id,name\n${Array.from({ length: 300 }, (_, at) => `${at + 1},row${at + 1}`).join("\n")}\n`,
  );
  await openLink(window, "compare", { left, right });
  const grid = activeWebview(window);
  await expect.poll(() => pointedAt(grid, 0)).toBe("1");
  await expectFirstSeenPinnedAndScrolled(window, grid, "name", "row");
});

/**
 * The first cell seen steps over what is not a cell of the left file: the
 * empty side of an orphan row, and a collapsed run's marker. On open, the left
 * pane's top row is always a row of the left file, because the rows that only
 * the right file has come after them. So a sort brings such a row to the top,
 * and the first key after Escape, which finds the first cell seen as the open
 * does, is checked.
 */
test("the first cell seen steps over an orphan row's empty side and a collapsed run", async ({
  window,
}) => {
  const left = join(WORKSPACE, "orphan-left.csv");
  const right = join(WORKSPACE, "orphan-right.csv");
  writeFileSync(left, "id,name\n2,bob\n3,cy\n4,dan\n5,eve\n");
  writeFileSync(right, "id,name\n1,ann\n2,bob\n3,cy\n4,dan\n5,eva\n");
  await openLink(window, "compare", { left, right });
  const grid = activeWebview(window);
  const ann = grid.getByRole("gridcell", { name: "ann", exact: true });
  await expect(ann).toBeVisible();
  await expect.poll(() => pointedAt(grid, 0)).toBe("2");

  await header(grid, "id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Sort Ascending" }).click();
  // The row that only the right file has is the top row now.
  const bob = grid.getByRole("gridcell", { name: "bob", exact: true }).first();
  await expect.poll(async () => (await box(ann)).y < (await box(bob)).y).toBe(true);
  await firstKeyAgain(window, grid, 0);
  await expect.poll(() => pointedAt(grid, 0)).toBe("2");

  await differencesOnly(grid);
  // The run's marker in the grid, not the switch's card, which names the same count.
  await expect(
    runs(grid).getByRole("button", { name: "3 unchanged rows", exact: true }).first(),
  ).toBeVisible();
  await firstKeyAgain(window, grid, 0);
  await expect.poll(() => pointedAt(grid, 0)).toBe("5");
});

/**
 * VS Code's focus ring is on a grid only for [[keyboard focus]]: not on the
 * left grid on open, nor after a scroll takes its active cell out of view,
 * nor after a click or an arrow, and on the right grid's active cell, or on
 * its grid box while it points at no cell, after Tab. As in a viewer (parity).
 */
test("a comparison's grids have the focus ring only after Tab", async ({ window }) => {
  const left = join(WORKSPACE, "ring-left.csv");
  const right = join(WORKSPACE, "ring-right.csv");
  const rows = (last: string): string =>
    `id,name,amount\n${Array.from({ length: 300 }, (_, at) => `${at + 1},row${at + 1},${at === 299 ? last : 5}`).join("\n")}\n`;
  writeFileSync(left, rows("5"));
  writeFileSync(right, rows("6"));
  await openLink(window, "compare", { left, right });
  const grid = activeWebview(window);
  await expect.poll(() => pointedAt(grid, 0)).toBe("1");
  await expectRingOnlyOnKeyboardFocus(window, grid, "row", 1);
});

/**
 * Escape on a column's ⋮ menu gives the focus back with no focus ring, and a
 * bar control that Tab reaches keeps it. As in a viewer (parity).
 */
test("a comparison gives the focus back after Escape with no focus ring", async ({ window }) => {
  const left = join(WORKSPACE, "ring-escape-left.csv");
  const right = join(WORKSPACE, "ring-escape-right.csv");
  const rows = (last: string): string =>
    `id,name,amount\n${Array.from({ length: 30 }, (_, at) => `${at + 1},row${at + 1},${at === 29 ? last : 5}`).join("\n")}\n`;
  writeFileSync(left, rows("5"));
  writeFileSync(right, rows("6"));
  await openLink(window, "compare", { left, right });
  const grid = activeWebview(window);
  await expect.poll(() => pointedAt(grid, 0)).toBe("1");
  await expectNoRingWhereEscapeGivesFocus(window, grid, "row", 1);
});

/**
 * A comparison whose left file has no rows opens with the left grid in the
 * focus and no cell selected: the focus does not go to the right grid, which
 * has rows. As a viewer of a file with no rows opens (parity).
 */
test("a left file with no rows opens with the left grid in the focus and no cell selected", async ({
  window,
}) => {
  const left = join(WORKSPACE, "no-rows-left.csv");
  const right = join(WORKSPACE, "no-rows-right.csv");
  writeFileSync(left, "id,name\n");
  writeFileSync(right, "id,name\n1,ann\n");
  await openLink(window, "compare", { left, right });
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "ann", exact: true })).toBeVisible();
  await expectOpensOnNoCell(grid);
});

/**
 * Shift+F10 and the Menu key open the right-click menu of the active cell, with
 * no mouse, as in a viewer (parity).
 */
test("Shift+F10 and the Menu key open the menu of the active cell", async ({ window }) => {
  const left = join(WORKSPACE, "menu-left.csv");
  const right = join(WORKSPACE, "menu-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bobby\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "bobby", exact: true })).toBeVisible();

  await tabIntoGrid(window, grid, 0);
  await window.keyboard.press("ArrowRight");
  await expect.poll(() => pointedAt(grid, 0)).toBe("ann");
  await menuKeysOpenCellMenu(window, grid, 0);
});

/**
 * Enter on the active cell opens the [[value peek]] as it does in a viewer
 * (parity): a changed row's two values, left above right, and an orphan row's
 * one value, never an empty other side. It follows the arrows, Escape closes it
 * alone, and Cmd+C copies the text selected in it (ADR-0068).
 */
test("Enter opens the value peek on both sides of a row, or an orphan row's one side", async ({
  clipboard,
  app,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const peek = grid.getByRole("dialog", { name: "Full value of price" });
  const sides = peek.locator(".peekside");
  await app.evaluate(({ clipboard }) => clipboard.clear());

  await grid.getByRole("gridcell", { name: "45", exact: true }).click();
  await window.keyboard.press("Enter");
  await expect(peek).toBeFocused();
  await expect(sides).toHaveText(["Left45", "Right47.5"]);

  // Down to A-1005, which the right file does not have.
  await window.keyboard.press("ArrowDown");
  await expect(sides).toHaveText(["Left8.75"]);

  await peek
    .locator(".peektext")
    .evaluate((value) =>
      getSelection()!.setBaseAndExtent(value.firstChild!, 1, value.firstChild!, 4),
    );
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe(".75");

  await window.keyboard.press("Escape");
  await expect(peek).toHaveCount(0);
  // One Escape closed the value peek and nothing else: the cell is still selected.
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("8.75\r\n");
  await window.keyboard.press("Enter");
  await expect(sides).toHaveText(["Left8.75"]);
  await window.keyboard.press("Enter");
  await expect(peek).toHaveCount(0);

  await window.keyboard.press("Enter");
  await expect(peek).toBeVisible();
  await header(grid, "customer").click();
  await expect(peek).toHaveCount(0);
});

/**
 * The value peek says how to close it as it does in a viewer (parity): the Esc
 * key in its head, and a close button that closes it and leaves the cell
 * selected.
 */
test("the value peek shows the key that closes it, and a close button", async ({
  clipboard,
  app,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const peek = grid.getByRole("dialog", { name: "Full value of price" });

  await grid.getByRole("gridcell", { name: "45", exact: true }).click();
  await window.keyboard.press("Enter");
  await expect(peek).toBeFocused();
  await expect(peek.locator(".peekkeys")).toHaveText("Esc closes");
  await peek.getByRole("button", { name: "Close full value" }).click();
  await expect(peek).toHaveCount(0);
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("45\r\n");
});

/**
 * A right-click on the grid opens VS Code's own context menu, with the items a
 * viewer's has (parity, ADR-0068). Show Full Value on the side an orphan row is
 * missing from shows the side that has it. A header gives only Copy Selection,
 * which copies what Cmd+C copies, and a right-click inside the selection keeps
 * it. A collapsed run's marker gives no menu.
 */
test("the grid's context menu shows a full value, on a row's missing side too, and copies the selection", async ({
  clipboard,
  app,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await differencesOnly(grid);
  const peek = grid.getByRole("dialog", { name: "Full value of price" });
  const sides = peek.locator(".peekside");
  await app.evaluate(({ clipboard }) => clipboard.clear());
  const changed = grid.getByRole("gridcell", { name: "47.5", exact: true });

  let menu = await openGridMenu(window, changed);
  expect(await menuItems(menu, 3)).toEqual(["Show Full Value", "Copy Selection", "Copy Row"]);
  await chooseOnGrid(window, menu, "Show Full Value");
  await expect(sides).toHaveText(["Left45", "Right47.5"]);
  await chooseOnGrid(window, await openGridMenu(window, changed), "Copy Selection");
  await expect.poll(clipboard).toBe("47.5\r\n");

  // A-1005's price on the right, which the right file does not have: in the
  // right pane's price column, level with the left value.
  const left = (await grid.getByRole("gridcell", { name: "8.75", exact: true }).boundingBox())!;
  const column = (await changed.boundingBox())!;
  await window.mouse.click(column.x + column.width / 2, left.y + left.height / 2, {
    button: "right",
  });
  menu = window.getByRole("menu");
  expect(await menuItems(menu, 3)).toEqual(["Show Full Value", "Copy Selection", "Copy Row"]);
  await chooseOnGrid(window, menu, "Show Full Value");
  await expect(sides).toHaveText(["Left8.75"]);

  // A header: its column selected, only Copy Selection, and the copy Cmd+C makes.
  menu = await openGridMenu(window, header(grid, "price"));
  expect(await menuItems(menu, 1)).toEqual(["Copy Selection"]);
  await chooseOnGrid(window, menu, "Copy Selection");
  await expect.poll(clipboard).toMatch(/^price\tprice\r\n/);
  const columnCopy = await clipboard();
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await header(grid, "price").click();
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe(columnCopy);

  // Inside the column selected: kept, so the whole column copies again.
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await chooseOnGrid(window, await openGridMenu(window, changed), "Copy Selection");
  await expect.poll(clipboard).toBe(columnCopy);

  // A cell outside the column selected: that cell alone.
  await chooseOnGrid(window, await openGridMenu(window, changed), "Show Full Value");
  await expect(sides).toHaveText(["Left45", "Right47.5"]);
  const outside = grid.getByRole("gridcell", { name: "A-1006", exact: true }).first();
  await chooseOnGrid(window, await openGridMenu(window, outside), "Copy Selection");
  await expect.poll(clipboard).toBe("A-1006\r\n");

  // A row's number: its row selected, from both panes side by side, and Copy Selection and Copy Row.
  menu = await openGridMenu(window, grid.getByRole("rowheader").first());
  expect(await menuItems(menu, 2)).toEqual(["Copy Selection", "Copy Row"]);
  await chooseOnGrid(window, menu, "Copy Selection");
  await expect.poll(clipboard).toMatch(/\tprice\t.*\tprice\t/);

  // A collapsed run's marker keeps the menu from opening, VS Code's and the webview's own.
  const run = runs(grid).getByRole("button", { name: "2 unchanged rows", exact: true }).first();
  const opened = await run.evaluate((marker) =>
    marker.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })),
  );
  expect(opened).toBe(false);
});

/**
 * Copy Row copies the row right-clicked as Cmd+C copies that row selected, as a
 * viewer's does (parity): both panes side by side, and on an orphan row the
 * side that has it, the other blank. It copies that one row while other rows
 * are selected, and keeps them selected.
 */
test("Copy Row copies the row right-clicked from both panes, as a selected row copies", async ({
  clipboard,
  app,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const changed = grid.getByRole("gridcell", { name: "47.5", exact: true });
  // A-1005's price, on the left only.
  const orphan = grid.getByRole("gridcell", { name: "8.75", exact: true });

  /** What Cmd+C copies with the row of `cell` selected, which Copy Row must copy. */
  const rowCopy = async (cell: Locator): Promise<string> => {
    await app.evaluate(({ clipboard }) => clipboard.clear());
    await cell.dblclick();
    await window.keyboard.press("ControlOrMeta+c");
    await expect.poll(clipboard).not.toBe("");
    const copied = await clipboard();
    await window.keyboard.press("Escape");
    return copied;
  };
  const copyRow = async (cell: Locator): Promise<string> => {
    await app.evaluate(({ clipboard }) => clipboard.clear());
    await chooseOnGrid(window, await openGridMenu(window, cell), "Copy Row");
    await expect.poll(clipboard).not.toBe("");
    return clipboard();
  };

  const paired = await rowCopy(changed);
  expect(paired).toMatch(/^order_id\t.*\tprice\t.*\torder_id\t.*\tprice\b/);
  expect(paired).toMatch(/\t45\t.*\t47\.5\b/);
  expect(await copyRow(changed)).toBe(paired);

  // An orphan row: its side filled, the right side blank.
  const single = await rowCopy(orphan);
  expect(single).toMatch(/\r\nA-1005\t[^\r]*\tshipped\t{6}\r\n$/);
  expect(await copyRow(orphan)).toBe(single);

  // From the row's number too: A-1004's, the row of 47.5.
  const number = grid.getByRole("rowheader", { name: "4, changed", exact: true }).first();
  expect(await copyRow(number)).toBe(paired);

  // Rows selected from the first to A-1004: Copy Row copies A-1004's alone,
  // and the rows stay selected.
  await grid.getByRole("rowheader").first().click();
  await number.click({ modifiers: ["Shift"] });
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(async () => (await clipboard()).split("\r\n").length).toBeGreaterThan(3);
  const selected = await clipboard();
  expect(await copyRow(changed)).toBe(paired);
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe(selected);
});

/**
 * The [[value peek]] marks the characters that changed between a row's two
 * values, as the grid's cell marks them, and an orphan row's one value has no
 * marks (ADR-0068).
 */
test("the value peek marks the changed characters of a changed pair", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const peek = grid.getByRole("dialog", { name: "Full value of price" });
  const sides = peek.locator(".peekside");

  await grid.getByRole("gridcell", { name: "45", exact: true }).click();
  await window.keyboard.press("Enter");
  await expect(sides).toHaveText(["Left45", "Right47.5"]);
  // 45 and 47.5 share the 4 and the 5: the left has a gap where the right has 7.
  await expect(sides.nth(0).locator(".peekedit")).toHaveClass(["peekgap peekedit"]);
  await expect(sides.nth(1).locator(".peekedit")).toHaveText(["7."]);
  await expect(peek.locator(".peeknote")).toHaveCount(0);

  // Down to A-1005, which the right file does not have.
  await window.keyboard.press("ArrowDown");
  await expect(sides).toHaveText(["Left8.75"]);
  await expect(peek.locator(".peekedit")).toHaveCount(0);
});

/** Light Modern's red and green (ADR-0086): a changed cell's pale fill (ADR-0110) and ring ink. */
const RED = { fill: "rgb(253, 231, 228)", ink: "rgb(163, 34, 27)" };
const GREEN = { fill: "rgb(223, 243, 228)", ink: "rgb(16, 100, 41)" };
/** Light Modern's [[filter match]] yellow, `--find-match`. */
const FIND_MATCH_FILL = "rgb(255, 243, 176)";

/**
 * A changed text drawn bold as ADR-0110 draws it: a stroke round each
 * character, so the text is heavier and not wider.
 */
async function expectBold(text: Locator, what?: string): Promise<void> {
  await expect(text, what).not.toHaveCSS("-webkit-text-stroke-width", "0px");
}

/** A text in its usual weight: no stroke round its characters. */
async function expectNotBold(text: Locator, what?: string): Promise<void> {
  await expect(text, what).toHaveCSS("-webkit-text-stroke-width", "0px");
}

/** A changed character as ADR-0110 draws it: in its side's `ink` and bold, with no fill. */
async function expectMarkedCharacter(edit: Locator, ink: string, what?: string): Promise<void> {
  await expect(edit, what).toHaveCSS("color", ink);
  await expectBold(edit, what);
  await expect(edit, what).toHaveCSS("background-color", UNLIT);
}

/** How many lines the text of `cell` is drawn on. */
function linesOf(cell: Locator): Promise<number> {
  return cell.evaluate((held) => {
    const range = document.createRange();
    range.selectNodeContents(held);
    return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
  });
}
/** Light Modern's orphan fills and inks (ADR-0105): a removed column's, and an added one's. */
const REMOVED = { fill: "rgb(253, 245, 244)", ink: "rgb(179, 38, 30)" };
const ADDED = { fill: "rgb(240, 249, 241)", ink: "rgb(23, 117, 52)" };
/** A fill as a stats table row's mark draws it: an image over the cell's own fill. */
const laid = (fill: string): string => `linear-gradient(${fill}, ${fill})`;

/**
 * The row number drawn in `cell`'s pane beside `cell`'s row: the [[row mark]]
 * where the row differs (ADR-0096).
 */
async function numberBeside(grid: FrameLocator, cell: Locator): Promise<Locator> {
  const { side, at } = await cell.evaluate((found) => ({
    side: found.closest(".pane")!.classList.contains("left") ? "left" : "right",
    at: found.closest(".row")!.getAttribute("data-at"),
  }));
  return grid.locator(`.pane.${side} .numbers .row[data-at="${at}"] .rownumber`);
}

/**
 * Compares two CSV files, `name`-left.csv and `name`-right.csv, in Light Modern
 * and runs `run` on the comparison's grid, with the pointer off it so no cell is
 * shaded under it. The theme is reset after.
 */
async function inLightModern(
  window: Page,
  name: string,
  files: { left: string; right: string },
  run: (grid: FrameLocator) => Promise<void>,
): Promise<void> {
  try {
    await useTheme(window, "Default Light Modern");
    const grid = await comparePair(window, name, files);
    // The tab's page takes the theme after the workbench.
    await expect
      .poll(() => grid.locator("body").evaluate((body) => body.classList.contains("vscode-light")))
      .toBe(true);
    await window.mouse.move(0, 0);
    await run(grid);
  } finally {
    userSettings();
  }
}

/** Writes two CSV files, `name`-left.csv and `name`-right.csv, and compares them. */
async function comparePair(
  window: Page,
  name: string,
  files: { left: string; right: string },
): Promise<FrameLocator> {
  const left = join(WORKSPACE, `${name}-left.csv`);
  const right = join(WORKSPACE, `${name}-right.csv`);
  writeFileSync(left, files.left);
  writeFileSync(right, files.right);
  await runCommand(window, "Refresh Explorer");
  return compareFiles(window, left, right);
}

/**
 * In Light Modern, the value peek's changed marks take their side's colour as
 * the cells do (ADR-0086): the gap the left value has in red, the characters
 * the right value changed in green and bold, with no fill (ADR-0110).
 */
test("the value peek draws each side's changed characters in that side's colour", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const peek = grid.getByRole("dialog", { name: "Full value of price" });
  await grid.getByRole("gridcell", { name: "45", exact: true }).click();
  await window.keyboard.press("Enter");
  await expect(peek).toBeFocused();

  const leftInk = await tokenInk(peek.locator(".peekside.left"), "--changed-ink");
  const rightInk = await tokenInk(peek.locator(".peekside.right"), "--changed-ink");
  expect(leftInk).not.toBe(rightInk);

  const gap = peek.locator(".peekside.left .peekedit");
  const edit = peek.locator(".peekside.right .peekedit");
  expect(await gap.evaluate((el) => getComputedStyle(el).boxShadow)).toContain(leftInk);
  await expectMarkedCharacter(edit, rightInk);
});

/**
 * A changed cell is the strongest mark (ADR-0025's ring amendment): ringed in
 * the changed ink, a shape no orphan row's cell has, on a pale fill that is not
 * weaker than an orphan row's (ADR-0110).
 */
test("a changed cell is ringed in the changed ink, on a fill not weaker than an orphan row's", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const changed = grid.getByRole("gridcell", { name: "45", exact: true });
  const removed = grid.getByRole("gridcell", { name: "A-1003", exact: true });

  const changedMark = await markOf(changed);
  expect(changedMark.right).toBe(changedMark.changedInk);
  expect(changedMark.bottom).toBe(changedMark.changedInk);

  const removedMark = await markOf(removed);
  expect(removedMark.right).not.toBe(removedMark.changedInk);
  expect(removedMark.bottom).not.toBe(removedMark.changedInk);
  expect(removedMark.fillOnPage).toBeGreaterThan(1);
  expect(removedMark.fillOnPage).toBeLessThanOrEqual(changedMark.fillOnPage);
});

/**
 * In Dark Modern, a removed row's cells and an added row's cells have the fills
 * that show them against the page (ADR-0105): `#3c2723` and `#1c3024`.
 */
test("in a dark theme, a removed row and an added row have the ADR-0105 fills", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expect(grid.locator("body")).toHaveClass(/\bvscode-dark\b/);
  const cell = (side: "left" | "right", status: "removed" | "added"): Locator =>
    grid.locator(`.pane.${side} .row.s-${status} .cell:not(.rownumber):not(.void)`).first();
  await expect(cell("left", "removed")).toHaveCSS("background-color", "rgb(60, 39, 35)");
  await expect(cell("right", "added")).toHaveCSS("background-color", "rgb(28, 48, 36)");
});

/**
 * In Light Modern, a changed cell takes its side's colours, as VS Code's diff
 * editor does (ADR-0086): on the left pane a red fill and ring, with its
 * changed characters (none here: it only lacks some) in red; on the right
 * a pale green fill and ring, with its changed characters in green and bold,
 * with no fill (ADR-0110). The rest of each changed row is blank, and its
 * number is the row mark: on the changed cell's fill, in its ring's ink and
 * bold (ADR-0096). The column header's count is neutral (ADR-0095). A filter
 * match over a changed character keeps its yellow, and the character inside
 * it keeps the side's ink and bold (ADR-0110). The colours are the palette's,
 * as the spec sets them.
 */
test("in Light Modern, a changed cell is red on the left and green on the right", async ({
  window,
}) => {
  await inLightModern(
    window,
    "sides",
    {
      left: "id,name,city\n1,Acme Metals,Leeds\n2,Borel Ltd,York\n",
      right: "id,name,city\n1,Acme Metals1,Leeds\n2,Borel Ltd,York\n",
    },
    async (grid) => {
      const changed = (side: "left" | "right"): Locator =>
        grid.locator(`.pane.${side} .row .cell.diffcell`);
      const blank = (side: "left" | "right"): Locator =>
        grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({ hasText: /^Leeds$/ });
      await expect(changed("left")).toHaveText("Acme Metals");

      for (const [side, colours] of [
        ["left", RED],
        ["right", GREEN],
      ] as const) {
        await expect(changed(side), `${side} fill`).toHaveCSS("background-color", colours.fill);
        await expect(changed(side), `${side} ring`).toHaveCSS("border-right-color", colours.ink);
        await expect(changed(side), `${side} ring`).toHaveCSS("border-bottom-color", colours.ink);
        await expect(blank(side), `${side} unchanged cell`).toHaveCSS("background-color", UNLIT);
        const number = await numberBeside(grid, changed(side));
        await expect(number, `${side} row mark`).toHaveText("2");
        await expect(number, `${side} row mark`).toHaveCSS("background-color", colours.fill);
        await expect(number, `${side} row mark`).toHaveCSS("color", colours.ink);
        await expect(number, `${side} row mark`).toHaveCSS("font-weight", "700");
      }
      // The left only lost the 1: no gap mark, the usual ink and weight (ADR-0110).
      await expect(changed("left").locator(".edit")).toHaveCount(0);
      await expect(changed("left")).not.toHaveCSS("color", RED.ink);
      await expectNotBold(changed("left"));
      await expect(changed("right").locator(".edit")).toHaveText("1");
      await expectMarkedCharacter(changed("right").locator(".edit"), GREEN.ink);
      // The characters that did not change keep the usual ink and weight.
      await expect(changed("right")).not.toHaveCSS("color", GREEN.ink);
      await expectNotBold(changed("right"));

      const filterBox = grid.getByRole("textbox", { name: "Filter" });
      await filterBox.pressSequentially("metals1");
      await filterBox.press("Enter");
      const matched = changed("right").locator("mark.matched");
      await expect(matched).toHaveText("Metals1");
      await expect(matched).toHaveCSS("background-color", FIND_MATCH_FILL);
      await expectMarkedCharacter(matched.locator(".edit"), GREEN.ink, "in the match");
    },
  );
});

/**
 * A side that only lost characters (`Iver Chemical` against `Iver Chemicals`)
 * keeps the usual ink and weight and draws no gap mark (ADR-0110); its fill and
 * ring stay, and the other side shows the extra character in its ink and bold.
 * A cell where both sides changed characters keeps them marked on both sides.
 */
test("in Light Modern, a cell whose side only lost characters has no gap mark", async ({
  window,
}) => {
  await inLightModern(
    window,
    "lost",
    {
      left: "id,name,city\n1,Iver Chemical,Leeds\n",
      right: "id,name,city\n1,Iver Chemicals,Leads\n",
    },
    async (grid) => {
      const changed = (side: "left" | "right", text: RegExp): Locator =>
        grid.locator(`.pane.${side} .row .cell.diffcell`).filter({ hasText: text });
      const left = changed("left", /^Iver Chemical$/);
      const right = changed("right", /^Iver Chemicals$/);
      await expect(left.locator(".gap")).toHaveCount(0);
      await expect(left.locator(".edit")).toHaveCount(0);
      await expect(left).not.toHaveCSS("color", RED.ink);
      await expectNotBold(left);
      await expect(left).toHaveCSS("background-color", RED.fill);
      await expect(left).toHaveCSS("border-right-color", RED.ink);
      await expect(right.locator(".edit")).toHaveText("s");
      await expectMarkedCharacter(right.locator(".edit"), GREEN.ink);
      for (const [side, colours] of [
        ["left", RED],
        ["right", GREEN],
      ] as const) {
        const city = changed(side, /^Le[ae]ds$/);
        await expect(city.locator(".gap"), `${side} city`).toHaveCount(0);
        await expectMarkedCharacter(city.locator(".edit"), colours.ink, `${side} city`);
      }
    },
  );
});

/**
 * A changed value that the character diff leaves whole (`pending` against
 * `hh`, which share nothing) has no marked character. All of its text is in
 * its side's ink and bold (ADR-0110); a value that is not changed is not.
 */
test("in Light Modern, a changed cell that stays whole is all in its side's ink and bold", async ({
  window,
}) => {
  await inLightModern(
    window,
    "whole-cell",
    {
      left: "id,status\n1,pending\n2,same\n",
      right: "id,status\n1,hh\n2,same\n",
    },
    async (grid) => {
      for (const [side, text, colours] of [
        ["left", "pending", RED],
        ["right", "hh", GREEN],
      ] as const) {
        const whole = grid
          .locator(`.pane.${side} .row .cell:not(.rownumber)`)
          .filter({ hasText: new RegExp(`^${text}$`) });
        await expect(whole.locator(".edit"), `${side} marks`).toHaveCount(0);
        await expect(whole, `${side} ink`).toHaveCSS("color", colours.ink);
        await expectBold(whole, `${side} weight`);
      }
      const same = grid.locator(".pane.left .row .cell").filter({ hasText: /^same$/ });
      await expectNotBold(same);
    },
  );
});

/**
 * A changed value as wide as its column (its column's longest value) stays on
 * one line: the bold does not make it wider, so it does not wrap (ADR-0110).
 * Here `Acme Metals1` with its bold `1`, and `907,568,409`, which changed
 * whole and is all bold.
 */
test("a changed value as wide as its column stays on one line", async ({ window }) => {
  const grid = await comparePair(window, "near-width", {
      // Only `id` is unique, so it is the key that pairs the rows.
      left: "id,co,n\n1,Acme Metals,5\n2,Borel Ltd,620713\n3,Corin,5\n4,Corin,6\n",
      right: "id,co,n\n1,Acme Metals1,5\n2,Borel Ltd,907568409\n3,Corin,5\n4,Corin,6\n",
  });
  for (const value of ["Acme Metals1", "907,568,409"]) {
    const changed = grid
      .locator(".pane.right .row .cell.diffcell")
      .filter({ hasText: new RegExp(`^${value}$`) });
    await expectBold(value === "907,568,409" ? changed : changed.locator(".edit"), value);
    expect(await linesOf(changed), value).toBe(1);
  }
});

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
          new RegExp(`^${ink.replace(/[()]/g, "\\$&")} `),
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
      const red = RED.ink.replace(/[()]/g, "\\$&");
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

/**
 * The [[row mark]] (ADR-0096): a changed row's number on both panes takes its
 * pane's changed-cell fill and ink, bold. An orphan row's cells keep their
 * orphan fill, and its number has the bar of the next test (ADR-0105). The
 * side without the row has no number and no mark, and an unchanged row's
 * number is plain. Selected, a marked number is not greyed.
 */
test("a changed row is marked at its numbers, and the side without an orphan row has no number", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await window.mouse.move(0, 0);
  const cell = (side: "left" | "right", value: string): Locator =>
    grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({
      hasText: new RegExp(`^${value}$`),
    });
  const marked = async (number: Locator, side: "left" | "right", what: string): Promise<void> => {
    await expect(number, what).toHaveCSS("background-color", await tokenInk(number, "--changed"));
    await expect(number, what).toHaveCSS("color", await tokenInk(number, `--changed-${side}-ink`));
    await expect(number, what).toHaveCSS("font-weight", "700");
  };

  // A changed row: marked on both panes, its unchanged cells blank.
  for (const side of ["left", "right"] as const) {
    await marked(await numberBeside(grid, cell(side, "Dunmore Bros")), side, `A-1004, ${side}`);
    await expect(cell(side, "Dunmore Bros"), `A-1004's name, ${side}`).toHaveCSS(
      "background-color",
      UNLIT,
    );
  }
  // A removed row: on the left, its cells in the orphan fill; on the right, no
  // number and no mark.
  const removed = cell("left", "Corvid Foods");
  expect(await background(removed)).not.toBe(UNLIT);
  const gap = await removed.evaluate((found) => found.closest(".row")!.getAttribute("data-at"));
  const missing = grid.locator(`.pane.right .numbers .row[data-at="${gap}"] .rownumber`);
  await expect(missing).toHaveText("");
  expect(await background(missing)).not.toBe(await tokenInk(missing, "--changed"));
  await expect(missing).toHaveCSS("font-weight", "400");
  // An added row: on the right, its cells in the orphan fill.
  const added = cell("right", "Unrelated Trading");
  expect(await background(added)).not.toBe(UNLIT);
  // An unchanged row: a plain number.
  const plain = await numberBeside(grid, cell("left", "Acme Metals"));
  await expect(plain).toHaveCSS("font-weight", "400");
  expect(await background(plain)).not.toBe(await tokenInk(plain, "--changed"));

  // Selected, the changed row's number keeps its mark and takes no grey.
  const number = await numberBeside(grid, cell("left", "Dunmore Bros"));
  await number.click();
  await expect(grid.locator(".pane.left .track .row.picked")).toHaveCount(1);
  await marked(number, "left", "A-1004, selected");
  await expect(number).toHaveCSS("box-shadow", "none");
});

/**
 * In Dark Modern and in Light Modern, an orphan row's number has no fill
 * (ADR-0105): it is in its side's orphan ink, regular, with a 4px bar in that
 * ink at its left edge. The removed row's on the left pane, the added row's on
 * the right. On the same grid, a changed row's number keeps the changed fill,
 * the changed ink and bold, so red or green at the number means "changed" only
 * when it is filled. Selected, an orphan row's number keeps its bar and takes
 * no grey, as a changed row's number does.
 *
 *     id  name                 id  name
 *     1   Acme                 1   Acme
 *     2   Borel     changed    2   Borel1
 *     3   Corvid    removed
 *                   added      4   Zeta
 */
test("an orphan row's number has a bar in its side's ink, and a changed row's number its fill", async ({
  window,
}) => {
  const files = {
    left: "id,name\n1,Acme\n2,Borel\n3,Corvid\n",
    right: "id,name\n1,Acme\n2,Borel1\n4,Zeta\n",
  };
  const check = async (grid: FrameLocator, theme: string): Promise<void> => {
    const cell = (side: "left" | "right", value: string): Locator =>
      grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({
        hasText: new RegExp(`^${value}$`),
      });
    const barred = async (number: Locator, status: string, what: string): Promise<void> => {
      const ink = await tokenInk(number, `--${status}-ink`);
      await expect(number, what).toHaveCSS("background-color", UNLIT);
      await expect(number, what).toHaveCSS("color", ink);
      await expect(number, what).toHaveCSS("font-weight", "400");
      await expect(number, what).toHaveCSS("box-shadow", `${ink} 4px 0px 0px 0px inset`);
    };
    await expect(cell("left", "Corvid")).toBeVisible();
    await window.mouse.move(0, 0);
    for (const [side, value, status] of [
      ["left", "Corvid", "removed"],
      ["right", "Zeta", "added"],
    ] as const) {
      await barred(
        await numberBeside(grid, cell(side, value)),
        status,
        `${theme}, the ${status} row's number`,
      );
    }
    for (const side of ["left", "right"] as const) {
      const what = `${theme}, the changed row's number, ${side}`;
      const number = await numberBeside(grid, cell(side, side === "left" ? "Borel" : "Borel1"));
      await expect(number, what).toHaveCSS("background-color", await tokenInk(number, "--changed"));
      await expect(number, what).toHaveCSS(
        "color",
        await tokenInk(number, `--changed-${side}-ink`),
      );
      await expect(number, what).toHaveCSS("font-weight", "700");
      await expect(number, what).toHaveCSS("box-shadow", "none");
    }
    // Selected, the removed row's number keeps its bar and takes no grey.
    const removed = await numberBeside(grid, cell("left", "Corvid"));
    await removed.click();
    await expect(grid.locator(".pane.left .track .row.picked")).toHaveCount(1);
    await barred(removed, "removed", `${theme}, the removed row's number, selected`);
  };

  const grid = await comparePair(window, "bar", files);
  await expect(grid.locator("body")).toHaveClass(/\bvscode-dark\b/);
  await check(grid, "Dark Modern");
  await runCommand(window, "View: Close Editor");
  await inLightModern(window, "bar", files, (light) => check(light, "Light Modern"));
});

/**
 * With `captainGrid.rowNumbers` off, the [[row mark]] is a 4px stripe at the
 * pane's left edge (ADR-0096): on both panes of a changed row, in the side's
 * changed ink; on the side that has an orphan row, in its side's orphan ink,
 * in Dark Modern and in Light Modern, the same as the bar on its number
 * (ADR-0105); and on no unchanged row. A sideways scroll does not move it. In
 * a high-contrast theme every stripe, an orphan row's too, is in the theme's
 * changed colour. Turned on again, the numbers take the mark back, and a
 * sideways scroll does not move an orphan row's bar.
 */
test("with the row numbers off, a changed, an added and a removed row are marked by a stripe", async ({
  app,
  window,
}) => {
  await resize(app, window, SCROLLS);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await window.mouse.move(0, 0);
  const cell = (side: "left" | "right", value: string): Locator =>
    grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({
      hasText: new RegExp(`^${value}$`),
    });
  // The stripe on `side` in the row of the cell holding `value` on `from`.
  const stripeBeside = async (
    side: "left" | "right",
    value: string,
    from = side,
  ): Promise<Locator> => {
    const at = await cell(from, value)
      .first()
      .evaluate((found) => found.closest(".row")!.getAttribute("data-at"));
    return grid.locator(`.pane.${side} .stripes .stripe[data-at="${at}"]`);
  };
  const striped = async (
    stripe: Locator,
    side: "left" | "right",
    what: string,
    ink = `--changed-${side}-ink`,
  ): Promise<void> => {
    await expect(stripe, what).toHaveCSS("background-color", await tokenInk(stripe, ink));
    expect((await box(stripe)).width, what).toBe(4);
    const pane = await box(grid.locator(`.body .pane.${side}`));
    expect((await box(stripe)).x, what).toBe(pane.x);
  };
  // The removed row's stripe on the left and the added row's on the right, in
  // `removed` and `added`: their orphan inks where the theme draws fills.
  const orphansStriped = async (
    theme: string,
    removed = "--removed-ink",
    added = "--added-ink",
  ): Promise<void> => {
    await striped(
      await stripeBeside("left", "Corvid Foods"),
      "left",
      `${theme}, A-1003, left`,
      removed,
    );
    await striped(
      await stripeBeside("right", "Unrelated Trading"),
      "right",
      `${theme}, Z-7000, right`,
      added,
    );
  };
  // The row numbers still off, the theme `theme`, once the tab's body has `drawn`.
  const themed = async (theme: string, drawn: string): Promise<void> => {
    userSettings({ "captainGrid.rowNumbers": false, "workbench.colorTheme": theme });
    await expect
      .poll(() =>
        grid.locator("body").evaluate((body, want) => body.classList.contains(want), drawn),
      )
      .toBe(true);
  };

  try {
    userSettings({ "captainGrid.rowNumbers": false });
    await expect(grid.locator(".pane .stripes .stripe").first()).toBeAttached({
      timeout: 10_000 * PACE,
    });
    for (const side of ["left", "right"] as const) {
      await striped(await stripeBeside(side, "Dunmore Bros"), side, `A-1004, ${side}`);
    }
    await orphansStriped("Dark Modern");
    await expect(await stripeBeside("right", "Corvid Foods", "left"), "A-1003, right").toHaveCount(
      0,
    );
    await expect(
      await stripeBeside("left", "Unrelated Trading", "right"),
      "Z-7000, left",
    ).toHaveCount(0);
    for (const side of ["left", "right"] as const) {
      await expect(await stripeBeside(side, "Acme Metals"), `A-1001, ${side}`).toHaveCount(0);
    }

    // Scrolled sideways, the stripe stays at the pane's edge.
    const stripe = await stripeBeside("left", "Dunmore Bros");
    const scrolling = cell("left", "Dunmore Bros");
    const before = {
      stripe: await box(stripe),
      slid: (await box(scrolling)).x,
    };
    await window.mouse.move(before.stripe.x + 200, before.stripe.y);
    await window.mouse.wheel(300, 0);
    await expect.poll(async () => (await box(scrolling)).x).toBeLessThan(before.slid - 50);
    expect((await box(stripe)).x).toBe(before.stripe.x);

    // In Light Modern, an orphan row's stripe is in its side's orphan ink too.
    await themed("Default Light Modern", "vscode-light");
    await orphansStriped("Light Modern");

    // In a high-contrast theme, every stripe is in the theme's changed colour,
    // an orphan row's too.
    await themed("Default High Contrast", "vscode-high-contrast");
    const contrast = "--vscode-contrastActiveBorder";
    await expect(stripe).toHaveCSS("background-color", await tokenInk(stripe, contrast));
    await orphansStriped("High Contrast", contrast, contrast);
  } finally {
    userSettings();
  }
  // Turned on again, the stripes go and the number is the mark once more.
  await expect(grid.locator(".pane .stripes .stripe")).toHaveCount(0, {
    timeout: 10_000 * PACE,
  });
  const number = await numberBeside(grid, cell("left", "Dunmore Bros"));
  await expect(number).toHaveCSS("font-weight", "700");

  // Scrolled to the right above, and then back to the left, the removed row's
  // number has its bar at the pane's edge (ADR-0105).
  const bar = await numberBeside(grid, cell("left", "Corvid Foods"));
  const ink = await tokenInk(bar, "--removed-ink");
  const edge = (await box(grid.locator(".body .pane.left"))).x;
  const slid = (await box(cell("left", "Corvid Foods"))).x;
  const atEdge = async (scrolled: string): Promise<void> => {
    await expect(bar, scrolled).toHaveCSS("box-shadow", `${ink} 4px 0px 0px 0px inset`);
    expect((await box(bar)).x, scrolled).toBe(edge);
  };
  await atEdge("scrolled to the right");
  await window.mouse.wheel(-300, 0);
  await expect.poll(async () => (await box(cell("left", "Corvid Foods"))).x).toBeGreaterThan(slid);
  await atEdge("scrolled back to the left");
});

/**
 * On a changed row whose changed cell is off screen, a [[column pointer]] in
 * the [[pane divider]]'s lane for its way is a chevron in its row, over no
 * cell, and its hover card names the column and opens over the pane it points
 * to (ADR-0100). The card closes when the mouse leaves. A click takes both
 * panes sideways to it, closes the card, the pointer goes away, and the
 * selection stays where it was.
 */
test("a column pointer names an off-screen changed column and goes to it", async ({ window }) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const first = grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true }).first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(first).toHaveClass(/\bringed\b/);

  // One pointer for both panes, to c30, in the right lane of the changed row only.
  const pointers = grid.locator(".colpointer:not([hidden]) .pointerlane:not([hidden])");
  await expect(pointers).toHaveCount(1);
  const pointer = pointerAt(grid, "right");
  await expect(pointer).toHaveText("›");
  await expectInDivider(grid, pointer, "right", first);
  const changed = grid.getByRole("gridcell", { name: "y1", exact: true });
  await expect(changed).not.toBeInViewport();

  // Its card names the column and says what a click does, opens over the
  // right pane, and closes when the mouse leaves.
  await expectPointerCard(grid, pointer, ["c30", "Click to go to c30"]);
  const divider = await box(gridDivider(grid));
  expect((await box(grid.locator("#barcard"))).x).toBeGreaterThanOrEqual(
    divider.x + divider.width - 1,
  );
  await grid.locator(".paths").hover();
  await expect(grid.locator("#barcard")).toBeHidden();

  await expectPointerCard(grid, pointer, ["c30", "Click to go to c30"]);
  await pointer.click();
  await expect(grid.locator("#barcard")).toBeHidden();
  await expect(changed).toBeInViewport({ ratio: 1 });
  await expect(pointers).toHaveCount(0);
  await expect(first).toHaveClass(/\bringed\b/);
  await expect(grid.getByTestId("difference-cursor")).toBeHidden();
});

/**
 * While the mouse is on a [[column pointer]], its row's cells in both panes
 * take the cell hover wash (`--hovered`), so the user sees which row the arrow
 * is for. The wash goes when the mouse leaves. Another row is never lit.
 */
test("a column pointer lights its row in both panes while the mouse is on it", async ({
  window,
}) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const cells = grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true });
  await expect(cells.first()).toBeVisible();
  const other = grid.getByRole("gridcell", { name: "c01-value-of-row-2", exact: true });
  const washed = (cell: Locator): Promise<string> =>
    cell.evaluate((el) => getComputedStyle(el).getPropertyValue("--mark-hover").trim());
  await expect(cells).toHaveCount(2);

  // A mouse move that the suite's window sends now and then can take the
  // mouse off the arrow, so the mouse goes off and on again until it holds.
  await expect(async () => {
    await grid.locator(".paths").hover();
    await pointerAt(grid, "right").hover();
    for (const cell of [cells.first(), cells.last()]) {
      expect(await washed(cell)).toContain("inset");
    }
  }).toPass();
  expect(await washed(other.first())).toBe("");
  expect(await washed(other.last())).toBe("");

  await grid.locator(".paths").hover();
  for (const cell of [cells.first(), cells.last()]) {
    await expect.poll(() => washed(cell)).toBe("");
  }
});

/**
 * A press on a [[column pointer]] is the divider's too (ADR-0100): one that
 * moves 3px or more drags the split and leaves the panes where they were
 * sideways. A double click on a pointer is two clicks on it: the panes go to
 * its column and the split stays. A double click on the divider where there
 * is no pointer gives an even split.
 */
test("a drag from a column pointer moves the split and not the panes", async ({ window }) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const first = grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true }).first();
  const changed = grid.getByRole("gridcell", { name: "y1", exact: true });
  const pointer = pointerAt(grid, "right");
  await expect(pointer).toBeVisible();
  const middle = async (): Promise<number> => {
    const held = await box(gridDivider(grid));
    return held.x + held.width / 2;
  };

  const split = await middle();
  const cellAt = (await box(first)).x;
  const lane = await box(pointer);
  const x = lane.x + lane.width / 2;
  const y = lane.y + lane.height / 2;
  await window.mouse.move(x, y);
  await window.mouse.down();
  await window.mouse.move(x - 120, y, { steps: 8 });
  await window.mouse.up();
  await expect.poll(middle).not.toBe(split);
  expect(Math.abs((await middle()) - (x - 120))).toBeLessThanOrEqual(4);
  expect((await box(first)).x).toBe(cellAt);
  await expect(changed).not.toBeInViewport();

  // A double click on the pointer goes to its column, and the split stays.
  const dragged = await middle();
  await pointer.dblclick();
  await expect(changed).toBeInViewport({ ratio: 1 });
  expect(await middle()).toBe(dragged);

  // A double click on the divider at the unchanged row, which has no pointer, gives an even split.
  const unchanged = await box(
    grid.getByRole("gridcell", { name: "c01-value-of-row-2", exact: true }).first(),
  );
  const strip = await box(gridDivider(grid));
  await window.mouse.dblclick(strip.x + strip.width / 2, unchanged.y + unchanged.height / 2);
  await expect.poll(middle).not.toBe(dragged);
  const panes = await Promise.all(
    (["left", "right"] as const).map(
      async (side) => (await box(grid.locator(`.body .pane.${side}`))).width,
    ),
  );
  expect(Math.abs(panes[0]! - panes[1]!)).toBeLessThanOrEqual(2);
});

/**
 * A press on a [[column pointer]] that has not moved is not yet a drag
 * (ADR-0100): its card stays open, its row stays lit, and the tab shows no
 * resize cursor. Its release goes to the column.
 */
test("a press on a column pointer keeps its card and its lit row until it moves", async ({
  window,
}) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const cells = grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true });
  const changed = grid.getByRole("gridcell", { name: "y1", exact: true });
  const pointer = pointerAt(grid, "right");
  const washed = (cell: Locator): Promise<string> =>
    cell.evaluate((el) => getComputedStyle(el).getPropertyValue("--mark-hover").trim());
  await expectPointerCard(grid, pointer, ["c30", "Click to go to c30"]);

  await window.mouse.down();
  // Long enough for a card that was told the mouse left to close.
  await window.waitForTimeout(500);
  await expect(grid.locator("#barcard")).toBeVisible();
  expect(await washed(cells.first())).toContain("inset");
  expect(await washed(cells.last())).toContain("inset");
  await expect(grid.locator("body")).not.toHaveClass(/\bdragging\b/);
  await expect(pointer).toHaveCSS("cursor", "pointer");

  await window.mouse.up();
  await expect(changed).toBeInViewport({ ratio: 1 });
});

/**
 * A press on a [[column pointer]] that moves 3px or more is not a click, in
 * any direction (ADR-0100): one that moves only up or down does not go to the
 * column, and it leaves the split where it was.
 */
test("a press on a column pointer that moves up or down is not a click", async ({ window }) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const changed = grid.getByRole("gridcell", { name: "y1", exact: true });
  const pointer = pointerAt(grid, "right");
  await expect(pointer).toBeVisible();
  const split = await box(gridDivider(grid));

  const lane = await box(pointer);
  const x = lane.x + lane.width / 2;
  const y = lane.y + lane.height / 2;
  await window.mouse.move(x, y);
  await window.mouse.down();
  await window.mouse.move(x, y + 5, { steps: 3 });
  await window.mouse.up();
  // Long enough for a click to have moved the panes.
  await window.waitForTimeout(500);
  await expect(changed).not.toBeInViewport();
  expect((await box(gridDivider(grid))).x).toBe(split.x);
});

/**
 * Thirty columns keyed on c01, whose first row differs in the columns `changed`
 * names: a changed row with changed columns past both edges of a pane. The
 * other `rows - 1` rows are the same in both files.
 */
function placeSpreadPair(changed: string[], rows = 2): { left: string; right: string } {
  const names = Array.from({ length: 30 }, (_, at) => `c${String(at + 1).padStart(2, "0")}`);
  const row = (id: number, differ: string[]): string =>
    names
      .map((name) => (differ.includes(name) ? `${name}-new` : `${name}-value-of-row-${id}`))
      .join(",");
  const header = names.join(",");
  const left = join(WORKSPACE, "spread-left.csv");
  const right = join(WORKSPACE, "spread-right.csv");
  const same = Array.from({ length: rows - 1 }, (_, at) => `${row(at + 2, [])}\n`).join("");
  writeFileSync(left, `${header}\n${row(1, [])}\n${same}`);
  writeFileSync(right, `${header}\n${row(1, changed)}\n${same}`);
  return { left, right };
}

/** The grid's part of the [[pane divider]], which holds the [[column pointer]]s. */
function gridDivider(grid: FrameLocator): Locator {
  return grid.locator('.body > [data-testid="pane-divider"]');
}

/** The [[column pointer]] in the divider's lane for `way`, while it shows. */
function pointerAt(grid: FrameLocator, way: "left" | "right"): Locator {
  return grid
    .locator(`.colpointer:not([hidden]) .pointerlane.${way}:not([hidden])`)
    .and(grid.getByTestId("column-pointer"));
}

/**
 * Check that `pointer`, a [[column pointer]], is in the grid's divider, in
 * the half for its `way`, as tall as the row of `cell` and level with it, and
 * over no cell of either pane (ADR-0100).
 */
async function expectInDivider(
  grid: FrameLocator,
  pointer: Locator,
  way: "left" | "right",
  cell: Locator,
): Promise<void> {
  const lane = await box(pointer);
  const divider = await box(gridDivider(grid));
  const half = divider.x + divider.width / 2;
  expect(lane.x).toBeGreaterThanOrEqual(divider.x);
  expect(lane.x + lane.width).toBeLessThanOrEqual(divider.x + divider.width);
  if (way === "left") {
    expect(lane.x + lane.width).toBeLessThanOrEqual(half + 1);
  } else {
    expect(lane.x).toBeGreaterThanOrEqual(half - 1);
  }
  const row = await box(
    cell.locator("xpath=ancestor::div[contains(concat(' ', @class, ' '), ' row ')][1]"),
  );
  expect(Math.abs(lane.y - row.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(lane.height - row.height)).toBeLessThanOrEqual(1);
  const leftPane = await box(grid.locator(".body .pane.left"));
  const rightPane = await box(grid.locator(".body .pane.right"));
  expect(leftPane.x + leftPane.width).toBeLessThanOrEqual(lane.x);
  expect(rightPane.x).toBeGreaterThanOrEqual(lane.x + lane.width);
}

/**
 * Hover `pointer`, a [[column pointer]], until its hover card opens, and check
 * that the card says `lines`, its heading first. A mouse move that the UI
 * suite's window sends now and then can take the mouse off the chevron during
 * the wait, so the mouse goes off and on again, as the switch cards' tests do.
 */
async function expectPointerCard(
  grid: FrameLocator,
  pointer: Locator,
  lines: string[],
): Promise<void> {
  const card = grid.locator("#barcard");
  await expect(async () => {
    await grid.locator(".paths").hover();
    await pointer.hover();
    await expect(card).toBeVisible({ timeout: 5_000 });
    await expect(card.locator(".filterhelphead, .copytipsays")).toHaveText(lines, { timeout: 500 });
  }).toPass();
}

/**
 * With c02 pinned, a [[column pointer]] never names a pinned column: c03,
 * scrolled behind the run, is past the left edge; c02, changed but pinned, is
 * never named (ADR-0096). The left lane's card opens over the left pane.
 */
test("a column pointer never names a pinned column", async ({ app, window }) => {
  await resize(app, window, ROOMY);
  const { left, right } = placeSpreadPair(["c02", "c03", "c15", "c30"]);
  const grid = await compareFiles(window, left, right);
  await header(grid, "c02").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin c02" }).click();
  await expect(header(grid, "c02").getByRole("button", { name: "Unpin c02" })).toBeVisible();

  await expect(pointerAt(grid, "right")).toHaveText("›");
  await expect(pointerAt(grid, "left")).toHaveCount(0);
  await expectPointerCard(grid, pointerAt(grid, "right"), [
    "c15",
    "and 1 more changed column to the right · Click to go to c15",
  ]);
  await pointerAt(grid, "right").click();

  // At c15: c03 is behind the pinned run, so past the left edge, and c30 past the right.
  await expect(pointerAt(grid, "left")).toHaveText("‹");
  await expect(pointerAt(grid, "right")).toHaveText("›");
  await expectPointerCard(grid, pointerAt(grid, "left"), ["c03", "Click to go to c03"]);
  const divider = await box(gridDivider(grid));
  const card = await box(grid.locator("#barcard"));
  expect(card.x + card.width).toBeLessThanOrEqual(divider.x + 1);
  await expectPointerCard(grid, pointerAt(grid, "right"), ["c30", "Click to go to c30"]);
});

/**
 * A row with changed columns off screen on both sides shows both arrows, each
 * in its own lane of that row's part of the divider (ADR-0100).
 */
test("a row with changes off both sides shows both arrows", async ({ app, window }) => {
  await resize(app, window, ROOMY);
  const { left, right } = placeSpreadPair(["c02", "c15", "c30"]);
  const grid = await compareFiles(window, left, right);
  await expect(pointerAt(grid, "right")).toBeVisible();
  await expect(pointerAt(grid, "left")).toHaveCount(0);
  await expect(async () => {
    await pointerAt(grid, "right").click();
    await expect(pointerAt(grid, "left")).toBeVisible({ timeout: 500 });
  }).toPass();
  const row = grid.getByRole("gridcell", { name: "c15-new", exact: true });
  await expectInDivider(grid, pointerAt(grid, "left"), "left", row);
  await expectInDivider(grid, pointerAt(grid, "right"), "right", row);
});

/** A tab whose panes are each under 400 pixels wide. */
const NARROW_PANES = 1000;

/**
 * A narrow pane shows the same chevrons, `‹` and `›`, as a wide one, and the
 * two do not overlap. A pointer is in the editor's ink with no box at rest. In
 * a high-contrast theme the hovered lane has no fill and the theme's contrast
 * border (ADR-0100).
 */
test("in a narrow pane, the column pointers are the same chevrons", async ({ app, window }) => {
  await resize(app, window, NARROW_PANES);
  const { left, right } = placeSpreadPair(["c02", "c15", "c30"]);
  const grid = await compareFiles(window, left, right);
  await expect(pointerAt(grid, "right")).toHaveText("›");
  // Each click goes to the nearest change past the right edge, until one is past the left too.
  await expect(async () => {
    await pointerAt(grid, "right").click();
    await expect(pointerAt(grid, "left")).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(pointerAt(grid, "left")).toHaveText("‹");
  await expect(pointerAt(grid, "right")).toHaveText("›");
  const start = await box(pointerAt(grid, "left"));
  const end = await box(pointerAt(grid, "right"));
  expect(start.x + start.width).toBeLessThanOrEqual(end.x);

  // At rest: the editor's ink, no fill, no border.
  await grid.locator(".paths").hover();
  const pointer = pointerAt(grid, "right");
  await expect(pointer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(pointer).toHaveCSS("border-top-style", "none");
  await expect(pointer).toHaveCSS("color", await tokenInk(pointer, "--vscode-foreground"));

  // In a high-contrast theme, the hovered lane has no fill and the contrast border.
  try {
    userSettings({ "workbench.colorTheme": "Default High Contrast" });
    await expect
      .poll(() =>
        grid.locator("body").evaluate((body) => body.classList.contains("vscode-high-contrast")),
      )
      .toBe(true);
    await pointer.hover();
    await expect(pointer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(pointer).toHaveCSS("outline-style", "solid");
    await expect(pointer).toHaveCSS(
      "outline-color",
      await tokenInk(pointer, "--vscode-contrastBorder"),
    );
  } finally {
    userSettings();
  }
});

/**
 * The header covers the [[column pointer]] of a row under it. A pointer whose
 * row is half under the header is cut at the header's lower edge, and its
 * part below still takes the mouse.
 */
test("the header covers the column pointer of a row under it", async ({ window }) => {
  const { left, right } = placeSpreadPair(["c30"], 60);
  const grid = await compareFiles(window, left, right);
  await expect(pointerAt(grid, "right")).toBeVisible();
  /** Scrolled down by `rows` rows: what the mouse finds above and below the header's lower edge. */
  const scrolled = (rows: number) =>
    grid.getByTestId("grid-scroll").evaluate(async (scroll, rows) => {
      const height = document
        .querySelector<HTMLElement>(".body .row")!
        .getBoundingClientRect().height;
      scroll.scrollTop = Math.round(rows * height);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const lane = document.querySelector<HTMLElement>(
        ".colpointer:not([hidden]) .pointerlane.right:not([hidden])",
      )!;
      const head = document.querySelector(".head")!.getBoundingClientRect();
      const box = lane.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const finds = (y: number): boolean => lane.contains(document.elementFromPoint(x, y));
      return {
        over: box.top < head.bottom,
        above: finds(Math.max(box.top, head.top) + 1),
        below: box.bottom > head.bottom + 2 && finds(head.bottom + 2),
      };
    }, rows);
  // Half under: the header covers the top of the pointer, and the rest still shows.
  expect(await scrolled(0.5)).toEqual({ over: true, above: false, below: true });
  // Fully under: the header covers all of it.
  expect(await scrolled(2)).toEqual({ over: true, above: false, below: false });
});

/**
 * In Light Modern, a column's `≠` count, its pressed border and the mark of a
 * column only one file has are neutral (ADR-0095): the count is one pill on
 * both panes, a pressed count is bordered in the editor's ink, and the `+` of
 * a one-sided column is in the editor's ink on its header, in Go to column and
 * in the filter's `[` list. The unimportant count has the same pill, with the
 * wave of an unimportant cell as its sign, in the editor's ink and clear of
 * its digits. Go to column's `≠` chip on the lit line has no gradient and its
 * text stays readable, and its unimportant count keeps its pill, its ink and
 * its wave there.
 */
test("in Light Modern, the column counts, pressed borders and one-sided marks are neutral", async ({
  window,
}) => {
  await inLightModern(
    window,
    "pressed",
    {
      left: "id,name,city\n1,Acme Metals,Leeds\n2,Borel Ltd,York\n",
      right: "id,name,city,extra\n1,Acme Metals1,Leeds ,x\n2,Borel Ltd,York,y\n",
    },
    async (grid) => {
      const ink = await tokenInk(grid.locator("body"), "--vscode-foreground");
      const count = (side: "left" | "right"): Locator =>
        grid.locator(`.pane.${side} .headers .differing.changed[data-key="name"]`);
      await expect(count("left")).toBeVisible();
      await expect(count("right")).toBeVisible();
      const look = (side: "left" | "right"): Promise<string[]> =>
        count(side).evaluate((el) => {
          const style = getComputedStyle(el);
          return [style.backgroundColor, style.color];
        });
      const left = await look("left");
      expect(left, "both panes' ≠ counts are one pill").toEqual(await look("right"));
      expect(left[1], "its text is the foreground").toBe(ink);
      expect([RED.fill, GREEN.fill], "its fill is neither side's").not.toContain(left[0]);

      await count("left").click();
      for (const side of ["left", "right"] as const) {
        await expect(count(side), `${side} count pressed`).toHaveClass(/\bon\b/);
        for (const edge of ["top", "right", "bottom", "left"]) {
          await expect(count(side), `${side} ${edge} border`).toHaveCSS(
            `border-${edge}-color`,
            ink,
          );
        }
      }
      await count("left").click();
      await expect(count("left")).not.toHaveClass(/\bon\b/);

      await expect(grid.locator(".headers .sidedmark").first(), "the + on the header").toHaveCSS(
        "color",
        ink,
      );

      const filter = grid.getByRole("textbox", { name: "Filter" });
      await filter.click();
      await filter.pressSequentially("[");
      const listed = grid.getByRole("listbox", { name: "Columns" });
      await expect(listed.locator(".sidedmark").first(), "the + in the filter's [ list").toHaveCSS(
        "color",
        ink,
      );
      await filter.press("Escape");
      await expect(listed).toBeHidden();

      await grid.getByRole("button", { name: "Go to column" }).click();
      const dialog = grid.getByRole("dialog", { name: "Go to column" });
      await expect(dialog.locator(".sidedmark").first(), "the + in Go to column").toHaveCSS(
        "color",
        ink,
      );
      await dialog.getByRole("textbox", { name: "Column name" }).fill("name");
      const chip = dialog.locator(".gotohit.picked .differing.changed");
      await expect(chip, "Go to column's chip on the lit line").toBeVisible();
      await expect(chip, "no gradient").toHaveCSS("background-image", "none");
      await expect(chip, "its text is not transparent").toHaveCSS("color", ink);
      const [fill, text] = await chip.evaluate((el) => [
        getComputedStyle(el).backgroundColor,
        getComputedStyle(el).color,
      ]);
      expect(fill, "its fill is opaque").not.toContain("/");
      // Computed colours come as `rgb(…)` or `color(srgb …)`, in 0-255 or 0-1.
      const luminance = (colour: string): number => {
        const unit = colour.startsWith("color(");
        const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => {
          const level = unit ? Number(part) : Number(part) / 255;
          return level <= 0.03928 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [light, dark] = [luminance(fill), luminance(text)].sort((a, b) => b - a);
      expect((light + 0.05) / (dark + 0.05), "its text is readable on its fill").toBeGreaterThan(
        4.5,
      );
      await window.keyboard.press("Escape");

      // A trailing space is an unimportant difference: the header has an
      // unimportant count, whose sign is the wave of an unimportant cell.
      const minor = grid.locator('.pane.left .headers .differing.minor[data-key="city"]');
      const sign = minor.locator(".wavesign");
      await expect(minor).toBeVisible();
      // A count says what it counts to a screen reader, not only its text.
      await expect(
        grid
          .getByRole("button", { name: "1 row differs unimportantly in this column", exact: true })
          .first(),
        "the unimportant count's name",
      ).toBeVisible();
      await expect(
        grid.getByRole("button", { name: "2 rows differ in this column", exact: true }).first(),
        "the changed count's name",
      ).toBeVisible();
      await expect(minor, "the unimportant count's ink is not amber").toHaveCSS("color", ink);
      await expect(minor, "the unimportant count's text is its numeral alone").toHaveText("1");
      await expect(sign, "the sign is hidden from a screen reader").toHaveAttribute(
        "aria-hidden",
        "true",
      );
      // One kind of count: the same pill as the changed count.
      const changed = grid.locator('.pane.left .headers .differing.changed[data-key="name"]');
      const pill = (at: Locator): Promise<[string, number]> =>
        at.evaluate((el) => [
          getComputedStyle(el).backgroundColor,
          el.getBoundingClientRect().height,
        ]);
      expect(await pill(minor), "the same fill and height as the changed count").toEqual(
        await pill(changed),
      );
      const waved = async (count: Locator, what: string): Promise<void> => {
        const drawn = count.locator(".wavesign");
        const onScreen = await inkOnScreen(window, drawn, ink);
        await expectWave(window, drawn, onScreen, `${what} in the editor's ink`, 0.6);
        expect(
          await count.evaluate((el) => getComputedStyle(el).boxShadow),
          `${what}: no solid line`,
        ).toBe("none");
        // The wave is beside the digits, not under them: with the digits'
        // glyphs made clear, no ink of the wave is in the digits' box. The box
        // is inside the count's border, which is in the ink when pressed.
        const host = (await count.boundingBox())!;
        const digits = await count.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el.lastChild!);
          const outer = el.getBoundingClientRect();
          const text = range.getBoundingClientRect();
          const top = Math.max(text.top, outer.top + 1);
          const bottom = Math.min(text.bottom, outer.bottom - 1);
          return {
            x: text.left - outer.left,
            y: top - outer.top,
            width: text.width,
            height: bottom - top,
          };
        });
        const clip = {
          x: host.x + digits.x,
          y: host.y + digits.y,
          width: digits.width,
          height: digits.height,
        };
        const inkOnDigits = async (): Promise<number> => {
          const png = await window.screenshot({ clip });
          return inkIn(png, { x: 0, y: 0, ...pngSize(png) }, onScreen);
        };
        expect(await inkOnDigits(), `${what}: the box holds the digits`).toBeGreaterThan(0);
        await count.evaluate((el) =>
          (el as HTMLElement).style.setProperty("-webkit-text-fill-color", "transparent"),
        );
        try {
          expect(await inkOnDigits(), `${what}: no ink of the wave on the digits`).toBe(0);
        } finally {
          await count.evaluate((el) =>
            (el as HTMLElement).style.removeProperty("-webkit-text-fill-color"),
          );
        }
      };
      await window.mouse.move(0, 0);
      await waved(minor, "the unimportant count");
      await minor.click();
      await expect(minor).toHaveClass(/\bon\b/);
      await window.mouse.move(0, 0);
      await waved(minor, "the pressed unimportant count");
      for (const edge of ["top", "right", "bottom", "left"]) {
        await expect(minor, `pressed unimportant count's ${edge} border`).toHaveCSS(
          `border-${edge}-color`,
          ink,
        );
      }
      const countFill = (await pill(changed))[0];
      await minor.click();
      await expect(minor).not.toHaveClass(/\bon\b/);

      // Go to column shows the same sign. On the lit line the chip keeps its
      // pill and the editor's ink, as the changed chip does, and has no solid
      // underline.
      await grid.getByRole("button", { name: "Go to column" }).click();
      await dialog.getByRole("textbox", { name: "Column name" }).fill("city");
      const litMinor = dialog.locator(".gotohit.picked .differing.minor");
      await expect(litMinor, "Go to column's unimportant count on the lit line").toBeVisible();
      await expect(litMinor, "its text is its numeral alone").toHaveText("1");
      await expect(litMinor, "the editor's ink").toHaveCSS("color", ink);
      await expect(litMinor, "the neutral pill").toHaveCSS("background-color", countFill);
      await waved(litMinor, "Go to column's lit unimportant count");
      await window.keyboard.press("Escape");
    },
  );
});

/**
 * In Light Modern, the two tabs of the status switch share one neutral ink
 * (ADR-0095, ADR-0101, ADR-0108): the lit tab has the ink border and fill of
 * the lit page tab and the editor's foreground, and the other tab no border,
 * no fill and the faint ink. No red or green.
 */
test("in Light Modern, the tabs of the status switch share one neutral ink", async ({ window }) => {
  await inLightModern(
    window,
    "neutral",
    {
      left: "id,name\n1,Acme\n2,Borel\n3,Cato\n",
      right: "id,name\n1,Acme1\n3,Cato\n4,Dyer\n",
    },
    async (grid) => {
      await expectBarLook(grid, statusTab(grid, "All"), true);
      await expectBarLook(grid, statusTab(grid, "Differences"), false);
      await expectPageTabLook(grid, "Rows");
      await statusTab(grid, "Differences").click();
      // The pointer is moved off: a tab that is not lit takes the hover fill under it.
      await grid.locator(".paths").hover();
      await expectBarLook(grid, statusTab(grid, "Differences"), true);
      await expectBarLook(grid, statusTab(grid, "All"), false);
    },
  );
});

/**
 * In Light Modern, a mark that stands for both sides is drawn in both sides'
 * inks, red then green (ADR-0086): the map's changed lane, split on its
 * diagonal. The map's viewport box stays in the editor's ink, which is neither.
 * The pane divider has no ≠, + or − (ADR-0100): the row mark at the row's
 * number says the kind of row.
 */
test("in Light Modern, a mark for both sides is red and green, and the divider has no ≠, + or −", async ({
  window,
}) => {
  // Long enough for the map; the changed row first. Each orphan has a row the
  // two files share on each side of it, so it pairs with no row of the other
  // file.
  const rows = (city: string, orphan: string, after: number): string => {
    const same = Array.from({ length: 200 }, (_, at) => `${at + 1},row ${at + 1},York`);
    return [
      "id,name,city",
      `0,Acme Metals,${city}`,
      ...same.slice(0, after),
      orphan,
      ...same.slice(after),
    ].join("\n");
  };
  await inLightModern(
    window,
    "both",
    {
      left: rows("Leeds", "300,Only Left,Ely", 1),
      right: rows("Hull", "301,Only Right,Ely", 2),
    },
    async (grid) => {
      await expect(grid.getByRole("rowheader", { name: /(^|, )changed$/ })).toHaveCount(2);
      // The colours a mark's background paints, in their order.
      const painted = (mark: Locator): Promise<string[]> =>
        mark.evaluate(
          (element) => getComputedStyle(element).backgroundImage.match(/rgb\([^)]*\)/g) ?? [],
        );

      const lane = grid.locator(".lane.s-changed").first();
      await expect(lane).toBeAttached();
      expect(await painted(lane), "the map's changed lane").toEqual([RED.ink, GREEN.ink]);
      const mapBox = grid.locator(".mapbox").first();
      const boxInk = await mapBox.evaluate((element) => getComputedStyle(element).outlineColor);
      expect([RED.ink, GREEN.ink], "the viewport box is neither side's ink").not.toContain(boxInk);

      // The unchanged rows collapsed, so the three rows are all in view, each
      // with its row mark, and the divider beside them says nothing.
      await differencesOnly(grid);
      for (const status of ["changed", "added", "removed"]) {
        await expect(
          grid.getByRole("rowheader", { name: new RegExp(`(^|, )${status}$`) }).first(),
          `the ${status} row`,
        ).toBeVisible();
      }
      for (const segment of await grid.getByTestId("pane-divider").all()) {
        const drawn = await segment.evaluate((element) => {
          const said = [element, ...element.querySelectorAll("*")].flatMap((each) => [
            getComputedStyle(each, "::before").content,
            getComputedStyle(each, "::after").content,
          ]);
          return `${element.textContent ?? ""} ${said.join(" ")}`;
        });
        expect(drawn, "the divider's text").not.toMatch(/[≠+−]/);
      }
      // A collapsed run's marker meets the 28px divider, no gap and no overlap.
      const gap = await box(grid.locator(".row.marker .gap").first());
      const split = await box(grid.getByTestId("pane-divider").nth(2));
      expect(gap.width, "the run's gap").toBe(28);
      expect(Math.abs(gap.x - split.x), "the run's gap, over the divider").toBeLessThanOrEqual(0.5);
    },
  );
});

/** The editor's foreground, as the tab's body takes it, as a colour. */
function editorInk(grid: FrameLocator): Promise<string> {
  return grid.locator("body").evaluate((body) => getComputedStyle(body).color);
}

/**
 * The colours of `cell`'s right and bottom grid lines, the changed ink as a
 * colour, and the WCAG contrast of the cell's fill with the page, as
 * `getComputedStyle` says them. A ring's right and bottom edges are its cell's
 * own grid lines (ADR-0025, "one line on each edge"). The test "changed cells
 * share one line on each edge, and every ring is closed" counts all four
 * edges on the screen.
 */
async function markOf(cell: Locator): Promise<{
  right: string;
  bottom: string;
  changedInk: string;
  fillOnPage: number;
}> {
  const changedInk = await tokenInk(cell, "--changed-ink");
  // In the page, so the luminance is written here again: contrast.test.ts has it
  // too, but code run in the webview cannot import it.
  return cell.evaluate((element, ink) => {
    const luminance = (colour: string): number => {
      const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => {
        const s = Number(part) / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [fill, page] = [
      luminance(getComputedStyle(element).backgroundColor),
      luminance(getComputedStyle(document.body).backgroundColor),
    ].sort((a, b) => b - a);
    const drawn = getComputedStyle(element);
    return {
      right: drawn.borderRightColor,
      bottom: drawn.borderBottomColor,
      changedInk: ink,
      fillOnPage: (fill + 0.05) / (page + 0.05),
    };
  }, changedInk);
}

/**
 * A selected cell's column shows its ⋮ with no hover, and no other column
 * does, as in the viewer (ADR-0009). The ⋮ is a 20x20 target, and it opens the menu.
 */
test("the comparison shows a selected cell's column ⋮ with no hover", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expect.poll(async () => (await columnMenuTarget(header(grid, "price"))).shown).toBe(false);

  await grid.getByRole("gridcell", { name: "45", exact: true }).click();

  await expect.poll(async () => (await columnMenuTarget(header(grid, "price"))).shown).toBe(true);
  expect((await columnMenuTarget(header(grid, "customer"))).shown).toBe(false);
  const target = await columnMenuTarget(header(grid, "price"));
  expect(target.across).toBeGreaterThanOrEqual(20);
  expect(target.down).toBeGreaterThanOrEqual(20);
  await header(grid, "price").getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menuitem").first()).toHaveText("Add to Key");
});

/**
 * A type word has no underline, and its ⋮ is in its ink, as in the viewer
 * (parity); its tooltip says the type in full and that a click shows the
 * column on the Columns page (impeccable-review ticket 22, ADR-0109).
 */
test("the comparison's type words have no underline, and the ⋮ is in their ink", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const word = await typeWordLook(header(grid, "customer"));
  expect(word.underline).toBe("none");
  expect(word.title).toBe("text column · click to show in Columns");
  expect(word.moreInk).toBe(word.ink);
});

/**
 * A click on a column's ⋮ opens its menu with no item chosen, so the first
 * Down chooses the first item. Down and Up walk the menu, and wrap at its
 * ends; Enter does what the item says, as in the viewer (parity).
 */
test("the comparison's column menu takes Down, Up and Enter", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const focused = grid.locator("[role=menuitem]:focus");

  await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menu")).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(focused).toHaveText("Add to Key");
  await expect(focused).toHaveCSS("outline-style", "none");
  await window.keyboard.press("ArrowUp");
  await expect(focused).toHaveText("Show in Columns");
  await window.keyboard.press("ArrowDown");
  await expect(focused).toHaveText("Add to Key");
  for (let step = 0; step < 4; step++) {
    await window.keyboard.press("ArrowDown");
  }
  await expect(focused).toHaveText("Sort Ascending");
  await window.keyboard.press("Enter");

  await expect(grid.getByRole("menu")).toHaveCount(0);
  await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menuitem").filter({ hasText: "Clear Sort" })).toBeVisible();
});

/**
 * A column each file reads as a different type has a mark on its header in
 * both panes, which says both types in its tooltip and to a screen reader. A
 * column of one type on both sides has none (impeccable-review ticket 12).
 */
test("the comparison marks a column whose type differs between the files", async ({ window }) => {
  const left = join(WORKSPACE, "types-differ-left.csv");
  const right = join(WORKSPACE, "types-differ-right.csv");
  writeFileSync(left, "id,price,name\n1,abc,ann\n2,2.5,bob\n");
  writeFileSync(right, "id,price,name\n1,1.5,ann\n2,2.5,bob\n");
  const grid = await compareFiles(window, left, right);
  const said =
    "The files have different types for this column: text on the left, float on the right";

  const marks = grid.getByRole("img", { name: said, exact: true });
  await expect(marks).toHaveCount(2);
  await expect(marks.first()).toBeVisible();
  await expect(marks.last()).toBeVisible();
  await expect(marks.first()).toHaveAttribute("title", said);
  await expect(header(grid, "price").locator(".typesdiffer")).toHaveCount(1);
  await expect(header(grid, "name").locator(".typesdiffer")).toHaveCount(0);
  await expect(header(grid, "id").locator(".typesdiffer")).toHaveCount(0);

  // A circle, so its one glyph is at the centre, not to one side of a pill.
  const box = await marks.first().boundingBox();
  expect(box?.width).toBe(box?.height);
});

/**
 * A column's ⋮ menu says its items in the Title Case of VS Code's own menus,
 * the same words as the viewer's (parity), with the roles a comparison adds,
 * and so does an item that undoes a role, a pin or a sort.
 */
test("the comparison's column menu says its items in Title Case", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const items = grid.getByRole("menuitem");

  await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  await expect(items).toHaveText([
    "Add to Key",
    "Ignore",
    "Pin",
    "Hide",
    "Sort Ascending",
    "Sort Descending",
    "Show in Columns",
  ]);
  const choose = async (item: RegExp | string): Promise<void> => {
    await grid.getByRole("menuitem", { name: item }).click();
    await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  };
  await grid.getByRole("menuitem", { name: "Sort Ascending" }).click();
  await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  await choose("Pin customer");
  await choose(/^Ignore customer/);

  await expect(items).toHaveText([
    "Add to Key",
    "Stop Ignoring",
    "Unpin",
    "Hide",
    "Clear Sort",
    "Sort Descending",
    "Show in Columns",
  ]);
  await choose("Add customer to key");
  await expect(items.first()).toHaveText("Remove from Key");
});

/**
 * Every item of a column's ⋮ menu has a glyph in front of its words, silent to
 * a screen reader, as in the viewer (parity). An item that undoes a role, a pin
 * or a sort draws its action's glyph: the header's key, skip mark, pin and arrow.
 */
test("the comparison's column menu draws a glyph before every item", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const more = header(grid, "customer").getByRole("button", { name: "⋮" });
  const choose = async (item: RegExp | string): Promise<void> => {
    await grid.getByRole("menuitem", { name: item }).click();
    await more.click();
  };

  await more.click();
  const before = await columnMenuItems(grid);
  await choose("Sort Ascending");
  await choose("Pin customer");
  await choose(/^Ignore customer/);
  const after = await columnMenuItems(grid);
  await choose("Add customer to key");
  const keyed = await columnMenuItems(grid);

  for (const item of [...before, ...after, ...keyed]) {
    expect(item.glyph, item.text).not.toBe("");
  }
  expect(new Set(before.map((item) => item.glyph)).size).toBe(before.length);
  expect(glyphOf(after, "Stop Ignoring")).toBe(glyphOf(before, "Ignore"));
  expect(glyphOf(after, "Unpin")).toBe(glyphOf(before, "Pin"));
  expect(glyphOf(after, "Clear Sort")).toBe(glyphOf(before, "Sort Ascending"));
  expect(glyphOf(keyed, "Remove from Key")).toBe(glyphOf(before, "Add to Key"));
  await expect(grid.getByRole("menuitem", { name: "Remove customer from key" })).toHaveText(
    "Remove from Key",
  );
});

/**
 * The marks of the comparison keep their tooltips and show no help cursor.
 * The marks that a user cannot press keep the normal pointer: the spelling
 * mark, the mark that the types differ, the sided mark, the *not compared*
 * mark and the bar's stat of the columns not compared. The column type word
 * opens the column stats, so it keeps the hand. `viewer.spec.ts` checks the
 * viewer's marks (parity).
 */
test("the comparison's marks keep the normal pointer", async ({ app, window }) => {
  const left = join(WORKSPACE, "marks-left.csv");
  const right = join(WORKSPACE, "marks-right.csv");
  writeFileSync(left, "id,NAME,price\n1,ann,abc\n2,bob,2.5\n");
  writeFileSync(right, "id,name,price,discount\n1,ann,1.5,0\n2,bob,2.5,5\n");
  const grid = await compareFiles(window, left, right);
  await expectMark("the spelling mark", grid.locator(".headers .spelling").first());
  await expectMark("the types differ mark", header(grid, "price").locator(".typesdiffer").first());
  await expectMark("the type word", header(grid, "id").locator(".type").first(), "pointer");
  await expectMark("the sided mark", grid.locator(".headers .sidedmark").first());

  const unreadLeft = join(WORKSPACE, "marks-unread-left.parquet");
  const unreadRight = join(WORKSPACE, "marks-unread-right.parquet");
  const specimen = join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet");
  copyFileSync(specimen, unreadLeft);
  copyFileSync(specimen, unreadRight);
  // Wide enough for the bar to show the stat of what it does not compare.
  await resize(app, window, ROOMY);
  const unread = await compareFiles(window, unreadLeft, unreadRight);
  await expectMark(
    "the not compared mark",
    header(unread, "blobs").locator(".changemark.unreadable").first(),
  );
  await expectMark("the not compared stat", unread.locator(".bar .stat.notcompared"));
});

/**
 * A ⋮ menu item that can be pressed has no tooltip, as in the viewer (parity)
 * and in VS Code's own menus. One that cannot be pressed keeps a tooltip that
 * says why: a sort on a column a file could not read, or a pin with no room.
 * Each item keeps its name for a screen reader, and the header's controls at
 * rest keep their tooltips.
 */
test("the comparison's column menu has a tooltip only on an item it refuses", async ({
  app,
  window,
}) => {
  const left = join(WORKSPACE, "menu-unread-left.parquet");
  const right = join(WORKSPACE, "menu-unread-right.parquet");
  const specimen = join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet");
  copyFileSync(specimen, left);
  copyFileSync(specimen, right);
  const grid = await compareFiles(window, left, right);
  await expect(header(grid, "blobs")).toContainText("not compared");
  const more = header(grid, "blobs").getByRole("button", { name: "⋮" });

  await more.click();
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
  await expect(header(grid, "blobs").getByRole("button", { name: "Unpin blobs" })).toHaveAttribute(
    "title",
    "Unpin blobs",
  );

  await resize(app, window, PIN_REFUSED_WIDTH);
  // From the keyboard: in so narrow a pane, the divider covers id's ⋮. Try
  // again until the menu shows, as in the viewer: just after the resize, a
  // press can open no menu.
  await expect(async () => {
    await header(grid, "id").getByRole("button", { name: "⋮" }).focus();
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
 * acts on all of them at once: it adds them to the key or ignores them, and it
 * pins or hides them; the ⋮ of a column that is not selected has its own
 * items. The viewer does the same (parity).
 */
test("the comparison pins and hides the selected columns from the ⋮ of one of them", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const grid = await compareSelectable(window, "selected-columns");

  await expectSelectedColumnsGroup(window, grid, true);
});

/**
 * Add 3 Columns to Key stages three keys in one change, which wait for Apply as
 * a single key does, with the columns kept selected. The key the engine
 * proposed (`id`) stays in the key. Keyed on three columns whose every value
 * changed, each row is removed on the left and added on the right. Then
 * Ignore 3 Columns stages the same three key columns as ignored.
 */
test("the comparison adds the selected columns to the key, and ignores them, from the ⋮ of one of them", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const grid = await compareSelectable(window, "selected-columns-key");
  await counted(grid, { changed: 3, added: 0, removed: 0 });
  await expect(roleToggle(grid, "Remove id from key")).toHaveCount(1);
  await selectThreeColumns(grid);

  await header(grid, "charlie").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Add 3 Columns to Key" }).click();
  await expect(grid.getByText("3 changes staged.")).toBeVisible();
  for (const name of ["bravo", "charlie", "echo"]) {
    await expect(roleToggle(grid, `Remove ${name} from key`)).toHaveCount(1);
    await expect(header(grid, name)).toHaveClass(/\bpicked\b/);
  }
  await counted(grid, { changed: 3, added: 0, removed: 0 });

  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await counted(grid, { changed: 0, added: 3, removed: 3 });
  await expect(grid.getByText(/staged\.$/)).toBeHidden();
  await expect(roleToggle(grid, "Remove id from key")).toHaveCount(1);

  await header(grid, "charlie").getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menuitem").first()).toHaveText("Remove 3 Columns from Key");
  await grid.getByRole("menuitem", { name: "Ignore 3 Columns" }).click();
  await expect(grid.getByText("3 changes staged.")).toBeVisible();
  for (const name of ["bravo", "charlie", "echo"]) {
    await expect(roleToggle(grid, `Stop ignoring ${name}`)).toHaveCount(1);
    await expect(header(grid, name)).toHaveClass(/\bpicked\b/);
  }
});

/**
 * A selected column that only one file has cannot be a key column: the key
 * item shows the full count but cannot be pressed, and its tooltip names that
 * column. The keyboard still reaches it, and a press says why. The other items
 * still act on all the selected columns.
 */
test("the comparison cannot add a one-sided selected column to the key", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = join(WORKSPACE, "selected-columns-lone-left.csv");
  const right = join(WORKSPACE, "selected-columns-lone-right.csv");
  writeFileSync(left, selectableColumns());
  // The right file without echo, its last column.
  writeFileSync(right, selectableColumns(true).replace(/,[^,\n]*$/gm, ""));
  const grid = await compareFiles(window, left, right);
  await selectThreeColumns(grid);
  const why = "echo is only in the left file, so it cannot be a key column.";

  // The keyboard still reaches it, as it reaches a refused Pin, and a press
  // says why out loud and stages nothing.
  await window.keyboard.press("Alt+ArrowDown");
  await expect(grid.locator("[role=menuitem]:focus")).toHaveText("Add 3 Columns to Key");
  await window.keyboard.press("Enter");
  await expect(grid.getByText(why, { exact: true })).toBeVisible();
  await expect(grid.getByText(/staged\.$/)).toHaveCount(0);

  await header(grid, "charlie").getByRole("button", { name: "⋮" }).click();
  const key = grid.getByRole("menuitem", { name: "Add 3 Columns to Key" });
  await expect(key).toBeDisabled();
  await expect(key).toHaveAttribute("title", why);
  await expect(grid.getByRole("menuitem", { name: "Ignore 3 Columns" })).toBeEnabled();
  await expect(grid.getByRole("menuitem", { name: "Hide 3 Columns" })).toBeEnabled();
});

/** A pin of the selected columns with no room for all of them pins none, as in the viewer (parity). */
test("the comparison refuses a pin of the selected columns whole", async ({ app, window }) => {
  const grid = await compareSelectable(window, "selected-columns-refused");

  await expectSelectedColumnsPinRefused(app, window, grid);
});

/** A comparison of two `selectableColumns` files that differ in every column but the id. */
async function compareSelectable(window: Page, name: string): Promise<FrameLocator> {
  const left = join(WORKSPACE, `${name}-left.csv`);
  const right = join(WORKSPACE, `${name}-right.csv`);
  writeFileSync(left, selectableColumns());
  writeFileSync(right, selectableColumns(true));
  return compareFiles(window, left, right);
}

test("the row numbers stay put when the grid scrolls sideways", async ({ app, window }) => {
  await resize(app, window, SCROLLS);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await header(grid, "order_id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin order_id" }).click();

  const numbers = grid.getByRole("rowheader", { name: "5, changed", exact: true }).first();
  const pinned = grid.getByText("A-1004", { exact: true }).first();
  const scrolling = grid.getByText("Dunmore Bros", { exact: true }).first();
  await expect(numbers).toBeVisible();
  const before = { numbers: await box(numbers), pinned: await box(pinned) };
  expect(before.numbers.x + before.numbers.width).toBeLessThanOrEqual(before.pinned.x + 1);
  const slid = (await box(scrolling)).x;

  await window.mouse.move(before.pinned.x + 200, before.pinned.y);
  await window.mouse.wheel(300, 0);
  await expect.poll(async () => (await box(scrolling)).x).toBeLessThan(slid - 50);
  expect((await box(numbers)).x).toBe(before.numbers.x);
  expect((await box(pinned)).x).toBe(before.pinned.x);
});

/**
 * A side's browse button: VS Code's own dialog, opened in the folder of that
 * side's file, whose pick is pointed at as a typed path is (ADR-0055).
 *
 * The right file is moved into a folder of its own first, so the dialog
 * opening there is told apart from its opening in the workspace. Cancelled, it
 * changes nothing. A file Captain Grid does not read is refused under the field,
 * the pick kept in it, over the comparison still live. And the left file
 * picked for the right side is a pair of one file, which differs nowhere, under
 * a tab named for it.
 *
 * Windows hands paths back from a dialog with the drive letter lower-cased, so
 * a path read back from one is matched without regard to case.
 */
test("a side is browsed for in VS Code's dialog", async ({ window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const later = join(WORKSPACE, "later");
  const right = join(later, basename(placed.right));
  mkdirSync(later, { recursive: true });
  renameSync(placed.right, right);
  const unread = join(WORKSPACE, await place(window, LICENSE_TXT));
  try {
    const grid = await compareFiles(window, placed.left, right);
    await counted(grid, COUNTS);

    const browse = grid.getByRole("button", { name: "Browse for the right file", exact: true });
    const field = grid.getByRole("combobox", { name: "Right file path", exact: true });
    const dialog = window.locator(".quick-input-widget");
    const title = "Compare on the right";
    await expect(
      grid.getByRole("button", { name: "Browse for the left file", exact: true }),
    ).toBeVisible();
    // Before its field: left of it, and first in the Tab order.
    const browseBox = (await browse.boundingBox())!;
    const fieldBox = (await field.boundingBox())!;
    expect(browseBox.x + browseBox.width).toBeLessThanOrEqual(fieldBox.x);
    await browse.focus();
    await window.keyboard.press("Tab");
    await expect(field).toBeFocused();

    // Opened where the right file is, and cancelled: the path in force is
    // still the one in `later`.
    await browse.click();
    await expect(dialog).toContainText(title);
    await expect(dialog.getByRole("textbox")).toHaveValue(
      new RegExp(`^${literal(later)}[\\\\/]?$`, "i"),
    );
    await window.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(field).toHaveValue(
      new RegExp(`^\u200e(.*[\\\\/])?later[\\\\/]${literal(basename(right))}\u200e$`),
    );

    // A file Captain Grid does not read: refused in words under this field, the
    // pick kept to correct, over the comparison it had.
    await browse.click();
    await answerDialog(window, title, unread);
    await expect(field).toHaveAccessibleErrorMessage(/^Captain Grid does not read \.txt files\./);
    await expect(field).toHaveValue(new RegExp(`^${literal(unread)}$`, "i"));
    await counted(grid, COUNTS);

    // The left file on the right too: the right pane is of it, retitled, and
    // nothing differs.
    await browse.click();
    await answerDialog(window, title, placed.left);
    const name = basename(placed.left);
    await expect(
      window.getByRole("tab", { name: `${name} ↔ ${name}`, exact: true, selected: true }),
    ).toBeVisible();
    await expect(
      grid.getByRole("grid", { name: new RegExp(`^Right: ${literal(name)}, `) }),
    ).toBeVisible();
    await counted(grid, { changed: 0, added: 0, removed: 0 });
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
  } finally {
    // Its explorer is the workspace's, which the tests after this one read.
    rmSync(later, { recursive: true, force: true });
    rmSync(unread, { force: true });
  }
});

/**
 * The [[pane divider]] runs from between the two paths down to between the two
 * feet. It drags from the grid and the foot, the whole of it moving as one,
 * and never shutting a pane, and a double click there returns the split to
 * even. In the path row it is *Swap Sides* (ADR-0070): a press-and-drag there
 * does not move the split, and a double click there does not reset it.
 */
test("the pane divider drags from the foot and not from the path row", async ({
  front,
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, placed.left, placed.right);
  await counted(grid, COUNTS);
  const segments = grid.getByTestId("pane-divider");
  await expect(segments).toHaveCount(5);
  const top = segments.first();
  const bottom = segments.last();
  const left = grid.getByRole("grid", { name: /^Left: / });
  const right = grid.getByRole("grid", { name: /^Right: / });

  // The top of it stands between the two paths, the bottom of it under the rails.
  const leftField = grid.getByRole("combobox", { name: "Left file path", exact: true });
  const field = await box(leftField);
  const topBox = await box(top);
  expect(topBox.y).toBeLessThanOrEqual(field.y);
  expect(topBox.y + topBox.height).toBeGreaterThanOrEqual(field.y + field.height);
  expect(topBox.x).toBeGreaterThanOrEqual(field.x + field.width);
  // 28px wide from the path row to the foot (ADR-0100).
  for (const segment of await segments.all()) {
    expect((await box(segment)).width).toBe(28);
  }
  // And out of the Tab order: the left browse button goes on to its own field.
  await grid.getByRole("button", { name: "Browse for the left file", exact: true }).focus();
  await window.keyboard.press("Tab");
  await expect(leftField).toBeFocused();
  // A hover changes the cursor, not the fill.
  const look = () =>
    bottom.evaluate((element) => {
      const style = getComputedStyle(element);
      return { fill: style.backgroundColor, cursor: style.cursor };
    });
  const resting = await look();
  await bottom.hover();
  expect(await look()).toEqual(resting);
  expect(resting.cursor).toBe("col-resize");

  // The path row's part is *Swap Sides*: a press-and-drag that starts on it
  // leaves the split where it was, and so does a double click on it.
  const middleOf = async (segment: Locator) => {
    const held = await box(segment);
    return held.x + held.width / 2;
  };
  await even(bottom);
  const split = await middleOf(bottom);
  await drag(window, top, -120);
  expect(await middleOf(bottom)).toBe(split);
  const moved = await drag(window, bottom, -120);
  await expect.poll(() => middleOf(top)).not.toBe(split);
  expect(Math.abs((await middleOf(top)) - moved)).toBeLessThanOrEqual(4);
  // A double click is two presses of *Swap Sides*: an exchange mirrors the
  // split (ADR-0067), and nothing puts it back to even.
  await top.dblclick({ position: grip(await box(top)) });
  await expect(swapSides(grid)).toBeEnabled();
  expect(Math.abs((await box(left)).width - (await box(right)).width)).toBeGreaterThan(200);

  for (const [segment, by] of [
    [bottom, 160],
    [segments.nth(2), -80],
  ] as const) {
    const at = await drag(window, segment, by);
    // The whole divider is where the pointer left it, within the pixels its
    // split rounds to, and in one line down the tab.
    const middles = await Promise.all(
      (await segments.all()).map(async (each) => {
        const held = await box(each);
        return held.x + held.width / 2;
      }),
    );
    for (const middle of middles) {
      expect(Math.abs(middle - at)).toBeLessThanOrEqual(4);
      expect(Math.abs(middle - middles[0]!)).toBeLessThanOrEqual(1);
    }
  }

  // Never past the floor: a pane can be made narrow, not shut. Dragged to the
  // pane's far edge, not past it: a pointer that leaves the tab is a drag the
  // tab never hears the end of, and the split would stay where it was.
  for (const [segment, pane, other, edge] of [
    [bottom, left, right, (at: Box) => at.x + 2],
    [bottom, right, left, (at: Box) => at.x + at.width - 2],
  ] as const) {
    const before = await box(pane);
    const otherBefore = await box(other);
    const start = await box(segment);
    await drag(window, segment, edge(before) - (start.x + start.width / 2));
    await expect(async () => {
      // It moved: the other pane took what this one gave up.
      expect((await box(pane)).width).toBeLessThan(before.width - 100);
      expect((await box(other)).width).toBeGreaterThan(otherBefore.width + 100);
    }).toPass();
    expect((await box(pane)).width).toBeGreaterThan(100);
  }

  for (const segment of [segments.nth(2), bottom]) {
    await drag(window, segment, -200);
    await even(segment);
    await expect(async () => {
      expect(Math.abs((await box(left)).width - (await box(right)).width)).toBeLessThanOrEqual(1);
    }).toPass();
  }
});

/**
 * On the Columns page, the [[pane divider]] is under *Swap Sides*, between the
 * two stats tables. It drags and double-clicks as on the Rows page. The tab has
 * one split for both pages. The divider has no column pointers and no Tab stop.
 */
test("the pane divider on the Columns page is the tab's one split, under Swap Sides", async ({
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, placed.left, placed.right);
  await counted(grid, COUNTS);
  const foot = grid.getByTestId("pane-divider").last();
  const top = grid.getByTestId("pane-divider").first();
  const leftGrid = grid.getByRole("grid", { name: /^Left: / });
  const rightGrid = grid.getByRole("grid", { name: /^Right: / });
  const middleOf = async (segment: Locator) => {
    const held = await box(segment);
    return held.x + held.width / 2;
  };
  await even(foot);

  await pickPage(window, grid, "Columns");
  const divider = grid.getByTestId("columns-divider");
  const leftTable = statsTable(grid, "Left file's column stats");
  const rightTable = statsTable(grid, "Right file's column stats");
  await expect(divider).toBeVisible();
  // 28px wide, in one line with *Swap Sides*, the left table before it and the
  // right one after it. A table wider than its side scrolls inside the part
  // that holds it, so the left one is seen up to that part's end.
  const inLine = async () => {
    const held = await box(divider);
    expect(held.width).toBe(28);
    expect(Math.abs((await middleOf(divider)) - (await middleOf(top)))).toBeLessThanOrEqual(1);
    const leftAt = await box(leftTable.locator(".."));
    const rightAt = await box(rightTable);
    expect(leftAt.x + leftAt.width).toBeLessThanOrEqual(held.x + 1);
    expect(rightAt.x).toBeGreaterThanOrEqual(held.x + held.width - 1);
  };
  await expect(inLine).toPass();
  // The divider runs down between the tables, not only beside their header.
  expect((await box(divider)).height).toBeGreaterThan((await box(top)).height * 4);
  // No column pointers on this page, the Rows page's cursor and look, and no Tab stop.
  await expect(divider.locator(".colpointers, .colpointer")).toHaveCount(0);
  const look = (segment: Locator) =>
    segment.evaluate((element) => {
      const style = getComputedStyle(element);
      return { fill: style.backgroundColor, cursor: style.cursor, tab: element.tabIndex };
    });
  expect(await look(divider)).toEqual(await look(foot));

  // A drag moves the path row's part with it, live on this page.
  const moved = await drag(window, divider, 160);
  await expect(async () => {
    expect(Math.abs((await middleOf(top)) - moved)).toBeLessThanOrEqual(4);
    await inLine();
  }).toPass();
  // The tab has one split: back on the Rows page, the grid's divider is there too.
  await pickPage(window, grid, "Rows");
  await expect(async () => {
    expect(Math.abs((await middleOf(foot)) - moved)).toBeLessThanOrEqual(4);
  }).toPass();
  // And a drag on the Rows page moves the Columns page's divider.
  const back = await drag(window, foot, -240);
  await pickPage(window, grid, "Columns");
  await expect(async () => {
    expect(Math.abs((await middleOf(divider)) - back)).toBeLessThanOrEqual(4);
    await inLine();
  }).toPass();

  // A double click makes the split even, on both pages.
  await even(divider);
  const evenAt = await middleOf(divider);
  await expect(inLine).toPass();
  await pickPage(window, grid, "Rows");
  await expect(async () => {
    expect(Math.abs((await middleOf(foot)) - evenAt)).toBeLessThanOrEqual(1);
    expect(
      Math.abs((await box(leftGrid)).width - (await box(rightGrid)).width),
    ).toBeLessThanOrEqual(1);
  }).toPass();
});

/**
 * A window resize on the Columns page applies the split again: the divider
 * stays under *Swap Sides*, and the narrow side keeps the same floor as on
 * the Rows page.
 */
test("a window resize on the Columns page keeps the divider under Swap Sides, at the floor", async ({
  app,
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  await resize(app, window, ROOMY);
  const grid = await compareFiles(window, placed.left, placed.right);
  await counted(grid, COUNTS);
  const top = grid.getByTestId("pane-divider").first();
  await pickPage(window, grid, "Columns");
  const divider = grid.getByTestId("columns-divider");
  const leftSide = statsTable(grid, "Left file's column stats").locator("..");
  await expect(divider).toBeVisible();
  const middleOf = async (segment: Locator) => {
    const held = await box(segment);
    return held.x + held.width / 2;
  };
  const inLine = async () => {
    expect(Math.abs((await middleOf(divider)) - (await middleOf(top)))).toBeLessThanOrEqual(1);
  };
  // As far left as the divider goes: the left side is at the floor.
  await drag(window, divider, -2000);
  await expect(inLine).toPass();
  const floor = (await box(leftSide)).width;

  // Narrower, in two steps: after each, the left side keeps the floor and
  // does not shrink with the window.
  for (const width of [ROOMY - 300, NARROW_PANES]) {
    await resize(app, window, width);
    await expect(async () => {
      expect(Math.abs((await box(leftSide)).width - floor)).toBeLessThanOrEqual(1);
      await inLine();
    }).toPass();
  }
});

/**
 * At rest a path is drawn with its folder set apart from its file's name, the
 * name last and the last of it to give way in a narrow pane. Once the field
 * has the focus it is the whole path to edit, and Esc puts the drawing back.
 * A file at the workspace's root has no folder to set apart. The field is
 * named for its side throughout.
 */
test("a path's folder is set apart from its file's name", async ({ front, window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const folder = "a-folder-named-at-some-length";
  const nested = join(WORKSPACE, folder);
  const right = join(nested, basename(placed.right));
  mkdirSync(nested, { recursive: true });
  renameSync(placed.right, right);
  try {
    const grid = await compareFiles(window, placed.left, right);
    await counted(grid, COUNTS);
    const field = grid.getByRole("combobox", { name: "Right file path", exact: true });
    const shownFolder = grid.getByText(new RegExp(`^${literal(folder)}[\\\\/]$`));
    const shownName = grid.getByText(basename(right), { exact: true });
    await expect(shownFolder).toBeVisible();
    await expect(shownName).toBeVisible();
    expect((await box(shownName)).x).toBeGreaterThan((await box(shownFolder)).x);
    // At the root, the whole of it is the name, with no folder drawn before it.
    const leftName = grid.getByText(basename(placed.left), { exact: true });
    await expect(leftName).toBeVisible();
    await expect(leftName.locator("..")).toHaveText(
      new RegExp(`^\u200e?${literal(basename(placed.left))}\u200e?$`),
    );

    // The whole path to edit, and nothing drawn over it.
    await field.focus();
    await expect(field).toHaveValue(right);
    await expect(shownFolder).toBeHidden();
    // The first Esc closes the recent paths under the field, the second leaves it.
    await expect(grid.getByRole("listbox", { name: /recent paths?$/ })).toBeVisible();
    await window.keyboard.press("Escape");
    await window.keyboard.press("Escape");
    await expect(shownFolder).toBeVisible();
    await expect(field).not.toBeFocused();

    // The right pane narrower than the path and wider than the name: the
    // folder gives way, and the name is whole. From even, as a split is
    // remembered across comparisons.
    const divider = grid.getByTestId("pane-divider").last();
    await even(divider);
    await drag(window, divider, 280);
    await expect(async () => {
      const drawn = await box(shownName.locator(".."));
      const named = await box(shownName);
      expect((await box(shownFolder)).x).toBeLessThan(drawn.x);
      expect(named.x).toBeGreaterThanOrEqual(drawn.x);
      expect(named.x + named.width).toBeLessThanOrEqual(drawn.x + drawn.width + 1);
    }).toPass();
  } finally {
    rmSync(nested, { recursive: true, force: true });
  }
});

/**
 * In a narrow side, a recent path with a long folder keeps its file's name
 * whole and gives way from the folder's start, as in a viewer (ADR-0083). The
 * mouse on an entry does not highlight it, so Enter after it still reads the
 * typed path.
 */
test("a narrow side's recent path keeps its name whole, and the mouse does not highlight it", async ({
  front,
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const name = basename(placed.left);
  const segments = Array.from({ length: 3 }, (_, at) => `exports-${at}-kept-for-a-long-time`);
  const folder = join(WORKSPACE, ...segments);
  mkdirSync(folder, { recursive: true });
  copyFileSync(placed.left, join(folder, name));
  try {
    const grid = await compareFiles(window, placed.left, placed.right);
    await counted(grid, COUNTS);
    const field = grid.getByRole("combobox", { name: "Right file path", exact: true });
    await pointSide(grid, "Right", join(folder, name));
    await expect(field).toHaveAttribute("title", new RegExp(literal(segments[2])));
    await pointSide(grid, "Right", placed.right);
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(placed.right))}$`));

    // The right side narrow, from even, as a split is remembered.
    const divider = grid.getByTestId("pane-divider").last();
    await even(divider);
    await drag(window, divider, 280);

    // The file in the long folder is offered, and the typed name keeps it there.
    await field.click();
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    await expect(list).toBeVisible();
    await field.fill(name);
    const entry = list.getByRole("option", { name: new RegExp(literal(segments[2])) });
    await expectRecentCutAndHovered(entry, field, name, segments[2]);

    // Enter reads the typed path, the left side's file, on this side.
    await window.keyboard.press("Enter");
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(name)}$`));
    await expect(field).not.toHaveAttribute("title", new RegExp(literal(segments[2])));
  } finally {
    rmSync(join(WORKSPACE, segments[0]), { recursive: true, force: true });
  }
});

/**
 * A side's path field offers the files read before in the workspace, newest
 * first, in a list under it (ADR-0083), as a viewer's does: the file on the
 * other side too, and not the file this side shows. ↓ highlights, and Enter
 * reads the highlighted file on this side as a typed path is read.
 */
test("a side's path field offers recent paths, the other side's file too", async ({
  front,
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const third = join(WORKSPACE, `recent-${basename(placed.right)}`);
  copyFileSync(placed.right, third);
  try {
    const grid = await compareFiles(window, placed.left, placed.right);
    await counted(grid, COUNTS);
    const field = grid.getByRole("combobox", { name: "Left file path", exact: true });
    await pointSide(grid, "Left", third);
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(third))}$`));

    // Newest first: the other side's file, then the file this side showed
    // before. The file this side shows now is not offered.
    await field.click();
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    await expect(list).toBeVisible();
    await expect(field).toHaveAttribute("aria-expanded", "true");
    const entries = list.getByRole("option");
    await expect(entries.nth(0)).toContainText(basename(placed.right));
    await expect(entries.nth(1)).toContainText(basename(placed.left));
    await expect(
      list.getByRole("option", { name: new RegExp(literal(basename(third))) }),
    ).toHaveCount(0);
    await expect(list.getByRole("option", { selected: true })).toHaveCount(0);

    // ↓ twice to the earlier file, and Enter reads it on this side.
    await window.keyboard.press("ArrowDown");
    await window.keyboard.press("ArrowDown");
    await expect(entries.nth(1)).toHaveAttribute("aria-selected", "true");
    await window.keyboard.press("Enter");
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(placed.left))}$`));
    await counted(grid, COUNTS);
    await expect(list).toBeHidden();
  } finally {
    rmSync(third, { force: true });
  }
});

/**
 * The × on a hovered recent path removes it with a click and reads no file
 * (spec stories 21–23). The workspace's store forgets it, so the other
 * side's field does not offer it on its next focus either.
 */
test("a side's recent path is removed with its ×", async ({ front, window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const third = join(WORKSPACE, `removed-${basename(placed.right)}`);
  copyFileSync(placed.right, third);
  try {
    const grid = await compareFiles(window, placed.left, placed.right);
    await counted(grid, COUNTS);
    const left = grid.getByRole("combobox", { name: "Left file path", exact: true });
    const right = grid.getByRole("combobox", { name: "Right file path", exact: true });
    await pointSide(grid, "Left", third);
    await expect(left).toHaveAttribute("title", new RegExp(`${literal(basename(third))}$`));

    await left.click();
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    await expect(list).toBeVisible();
    const earlier = list.getByRole("option", { name: new RegExp(literal(basename(placed.left))) });
    await expect(earlier).toHaveCount(1);
    await earlier.hover();
    await earlier.getByTitle(`Remove ${basename(placed.left)} from recent paths`).click();
    await expect(earlier).toHaveCount(0);
    await expect(list.getByRole("option").first()).toContainText(basename(placed.right));
    // The click read no file: the side still shows the file it showed.
    await expect(left).toHaveAttribute("title", new RegExp(`${literal(basename(third))}$`));
    await expect(left).toBeFocused();

    // The other side's field, on its next focus, does not offer it.
    await window.keyboard.press("Escape");
    await window.keyboard.press("Escape");
    await right.click();
    await expect(list.getByRole("option").first()).toContainText(basename(third));
    await expect(earlier).toHaveCount(0);
    await window.keyboard.press("Escape");
    await window.keyboard.press("Escape");
    await expect(right).not.toBeFocused();
  } finally {
    rmSync(third, { force: true });
  }
});

/**
 * Typing in a side's path field narrows its recent paths to those that hold
 * the text, with no case match, the matched part marked, as a viewer's does
 * (ADR-0083). With no match the list closes; text that matches again opens it.
 */
test("typing in a side's path field narrows its recent paths", async ({ front, window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const third = join(WORKSPACE, `recent-${basename(placed.right)}`);
  copyFileSync(placed.right, third);
  try {
    const grid = await compareFiles(window, placed.left, placed.right);
    await counted(grid, COUNTS);
    const field = grid.getByRole("combobox", { name: "Left file path", exact: true });
    await pointSide(grid, "Left", third);
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(third))}$`));

    await field.click();
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    const right = list.getByRole("option", { name: new RegExp(literal(basename(placed.right))) });
    const left = list.getByRole("option", { name: new RegExp(literal(basename(placed.left))) });
    await expect(right).toHaveCount(1);
    await window.keyboard.type("LEFT");
    await expect(right).toHaveCount(0);
    await expect(left.locator("mark")).toHaveText("left");

    // No match closes the list; text that matches again opens it again.
    await window.keyboard.type("zzz");
    await expect(list).toBeHidden();
    await expect(field).toHaveAttribute("aria-expanded", "false");
    for (let at = 0; at < 3; at++) {
      await window.keyboard.press("Backspace");
    }
    await expect(left).toBeVisible();

    await window.keyboard.press("ArrowDown");
    await expect(left).toHaveAttribute("aria-selected", "true");
    await window.keyboard.press("Enter");
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(placed.left))}$`));
    await counted(grid, COUNTS);
  } finally {
    rmSync(third, { force: true });
  }
});

/**
 * A path field with the focus says what Enter and Esc do, at its right end
 * and as its description, and says nothing at rest. In a pane too narrow for
 * it beside the path it gives way, and is still the field's description. A
 * refused path keeps its own line under the field, as the field's error.
 */
test("a focused path says what Enter and Esc do", async ({ front, window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, placed.left, placed.right);
  await counted(grid, COUNTS);
  const field = grid.getByRole("combobox", { name: "Right file path", exact: true });
  const hint = grid.getByText(PATH_HINT, { exact: true }).filter({ visible: true });
  const divider = grid.getByTestId("pane-divider").last();
  await expect(hint).toHaveCount(0);

  // The side bar closed and the right pane as wide as it goes, so the hint has
  // room beside the path, also beside the long path of a git worktree's
  // workspace.
  await runCommand(window, "View: Close Primary Side Bar");
  await expect(divider).toBeVisible();
  await even(divider);
  await drag(window, divider, -800);
  const panes = [
    grid.getByRole("grid", { name: /^Left: / }),
    grid.getByRole("grid", { name: /^Right: / }),
  ];
  await expect(async () => {
    expect((await box(panes[1]!)).width).toBeGreaterThan((await box(panes[0]!)).width);
  }).toPass();
  await field.focus();
  await expect(field).toHaveAccessibleDescription(PATH_HINT);
  await expect(hint).toBeVisible();
  // Inside the field's right end, clear of the path typed in it.
  const fieldBox = await box(field);
  const hintBox = await box(hint);
  expect(hintBox.x + hintBox.width).toBeLessThanOrEqual(fieldBox.x + fieldBox.width);
  expect(hintBox.x).toBeGreaterThan(fieldBox.x + fieldBox.width / 2);
  // The first Esc closes the recent paths under the field, the second leaves it.
  await expect(grid.getByRole("listbox", { name: /recent paths?$/ })).toBeVisible();
  await window.keyboard.press("Escape");
  await window.keyboard.press("Escape");
  await expect(hint).toHaveCount(0);

  // Compared: Enter is done with the field as Esc is, the path back at rest.
  await field.focus();
  await field.fill(placed.right);
  await window.keyboard.press("Enter");
  await expect(field).not.toBeFocused();
  await expect(field).toHaveValue(`‎${basename(placed.right)}‎`);
  await expect(hint).toHaveCount(0);
  await counted(grid, COUNTS);

  // Refused: the refusal under the field is its error, the hint still its description.
  await field.focus();
  await field.fill(join(WORKSPACE, "no-such-file.xlsx"));
  await window.keyboard.press("Enter");
  await expect(field).toHaveAccessibleErrorMessage(/./);
  await expect(field).toHaveAccessibleDescription(PATH_HINT);
  await window.keyboard.press("Escape");

  // The right pane as narrow as it goes: no room, so no hint, though it is
  // still what the field is described by.
  await drag(window, divider, 800);
  await field.focus();
  await expect(field).toHaveAccessibleDescription(PATH_HINT);
  await expect(hint).toHaveCount(0);
  await window.keyboard.press("Escape");
});

/**
 * *Captain Grid: New Comparison* from the palette: a tab with neither file chosen,
 * each side typed or browsed for in it, and nothing read until both are.
 *
 * The left side is typed relative, which an empty side finds from the
 * workspace folder; the right is browsed for, and the dialog opens there too.
 * A filled side emptied with Enter has its file put back, since it cannot be
 * emptied. Once both are chosen the tab is a comparison like any other, named
 * after its pair.
 */
test("a new comparison chooses both files in its tab", async ({ window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const left = basename(placed.left);
  await runCommand(window, "Captain Grid: New Comparison");
  const tab = window.getByRole("tab", { name: "New Comparison", exact: true, selected: true });
  await expect(tab).toBeVisible();
  const grid = activeWebview(window);
  const leftField = grid.getByRole("combobox", { name: "Left file path", exact: true });
  const rightField = grid.getByRole("combobox", { name: "Right file path", exact: true });
  await expect(leftField).toHaveValue("");
  await expect(rightField).toHaveValue("");
  // An empty side has its placeholder, and no word of Enter comparing.
  await leftField.focus();
  await expect(leftField).toHaveAttribute("placeholder", "Type a path or browse for the left file");
  await expect(leftField).not.toHaveAccessibleDescription(PATH_HINT);
  await expect(grid.getByText(PATH_HINT, { exact: true }).filter({ visible: true })).toHaveCount(0);
  // The divider already splits the empty grid evenly, in the path row and
  // down the grid, with no row-number gutter beside it to read as a second
  // one; the right field starts past it. A taller or shorter grid keeps it.
  const segments = grid.getByTestId("pane-divider");
  await emptySplit(grid, leftField, rightField);
  await runCommand(window, "View: Toggle Panel Visibility");
  await emptySplit(grid, leftField, rightField);
  await runCommand(window, "View: Toggle Panel Visibility");

  // One side chosen: named in its field, and nothing compared.
  await pointSide(grid, "Left", left);
  await leftField.blur();
  await expect(leftField).toHaveValue(`\u200e${left}\u200e`);
  await expect(tab).toBeVisible();
  await expect(grid.getByText(/\bchanged\b/i)).toHaveCount(0);
  // Enter there only fills the side again while the other is empty.
  await leftField.focus();
  await expect(leftField).not.toHaveAccessibleDescription(PATH_HINT);
  await leftField.blur();
  // And with one side chosen.
  await emptySplit(grid, leftField, rightField);

  // Emptied, it is filled again.
  await pointSide(grid, "Left", "");
  await leftField.blur();
  await expect(leftField).toHaveValue(`\u200e${left}\u200e`);

  // Browsed for from the workspace folder: the comparison opens, named after the pair.
  await grid.getByRole("button", { name: "Browse for the right file", exact: true }).click();
  const dialog = window.locator(".quick-input-widget");
  await expect(dialog.getByRole("textbox")).toHaveValue(
    new RegExp(`^${literal(WORKSPACE)}[\\\\/]?$`, "i"),
  );
  await answerDialog(window, "Compare on the right", placed.right);
  await expect(
    window.getByRole("tab", {
      name: `${left} ↔ ${basename(placed.right)}`,
      exact: true,
      selected: true,
    }),
  ).toBeVisible();
  await counted(grid, COUNTS);
  await expect(grid.getByRole("rowheader").first()).toBeVisible();
  // The whole of it with the grid, the path row's and the foot's included;
  // the rails' is there too, folded flat while nothing scrolls sideways.
  await expect(segments).toHaveCount(5);
  for (const drawn of [0, 1, 2, 4]) {
    await expect(segments.nth(drawn)).toBeVisible();
  }
});

/**
 * A new comparison's empty grid split as an open one is: the divider standing
 * in the path row and down the whole grid, the two sides even beside it, the
 * right field past it, and no row-number gutter, which with no rows to number
 * would stand beside the divider as a second, wider one.
 */
async function emptySplit(grid: FrameLocator, leftField: Locator, rightField: Locator) {
  const [path, , down] = await grid.getByTestId("pane-divider").all();
  await expect(path!).toBeVisible();
  await expect(down!).toBeVisible();
  // The gutters have no role or text of their own to be found by.
  await expect(grid.locator(".numbers").filter({ visible: true })).toHaveCount(0);
  await expect(async () => {
    const [split, grown, left, right] = await Promise.all(
      [path!, down!, leftField, rightField].map(box),
    );
    expect(Math.abs(grown!.x - split!.x)).toBeLessThanOrEqual(1);
    expect(grown!.height).toBeGreaterThan(100);
    expect(Math.abs(left!.width - right!.width)).toBeLessThanOrEqual(1);
    expect(right!.x).toBeGreaterThanOrEqual(split!.x + split!.width);
  }).toPass();
}

/** Two sheets of different columns, sharing `id`, which the engine proposes as the key. */
const TABLES = ["orders=id,qty", "customers=id,name"];

/** Wide enough for each pane's foot to show both of `TABLES`' tabs. */
const ROOMY = 1600;

/**
 * More sheets than a narrowed pane's foot has room for, the names of different
 * lengths so the end of the last whole tab moves as the strip scrolls.
 */
const REGIONS = [
  "north region",
  "south region",
  "east region",
  "west",
  "the middle of the region",
  "up",
  "the lower part of the region",
  "inner region",
];

/** A side's sheet tabs, as a screen reader finds them. */
function sheetTabs(grid: FrameLocator, side: "Left" | "Right"): Locator {
  return grid.getByRole("tablist", { name: `${side} sheets` });
}

/** Whether a side's tab of `sheet` is the lit one. */
async function lit(grid: FrameLocator, side: "Left" | "Right", sheet: string): Promise<void> {
  await expect(sheetTabs(grid, side).getByRole("tab", { name: sheet })).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

/**
 * Two workbooks, each pane with its own sheet tabs in its foot and none in the
 * bar. A press reads that side's sheet at once, with no apply, and the other
 * side keeps the sheet it was on. Another sheet is another table (ADR-0032): a
 * key taken away on one pair of sheets is not taken away on the next, where
 * the engine proposes one afresh, and is still away on coming back.
 */
test("each pane's sheet tab reads its sheet at once, and each pair of sheets keeps its own key", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "tabs-left.xlsx", TABLES);
  const right = await placeSheets(window, "tabs-right.xlsx", TABLES);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await expect(sheetTabs(grid, "Left").getByRole("tab")).toHaveText(["orders", "customers"]);
  await expect(sheetTabs(grid, "Right").getByRole("tab")).toHaveText(["orders", "customers"]);
  await lit(grid, "Left", "orders");
  await lit(grid, "Right", "orders");
  // The bar offers no sheet.
  await expect(grid.getByRole("button", { name: /sheet/i })).toHaveCount(0);
  const settled = async (): Promise<void> => {
    await expect(grid.getByText(/staged\.$/)).toBeHidden();
    await expect(grid.getByText(/^Recomputing\./)).toBeHidden();
  };

  // The engine proposed `id` as the key; the user takes it away.
  await roleToggle(grid, "Remove id from key").click();
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await settled();
  await expect(roleToggle(grid, "Remove id from key")).toHaveCount(0);

  // The left on customers, read at once; the right still on orders.
  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();
  await expect(header(grid, "name")).toBeVisible();
  await lit(grid, "Left", "customers");
  await lit(grid, "Right", "orders");
  await expect(grid.getByTestId("column-header").filter({ hasText: "qty" })).not.toHaveCount(0);
  await expect(grid.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
  // Nothing of the orders key comes across: the engine proposes one.
  await expect(roleToggle(grid, "Remove id from key")).toBeVisible();

  await sheetTabs(grid, "Right").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Right", "customers");
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await expect(roleToggle(grid, "Remove id from key")).toBeVisible();

  // Back on orders, both sides: the key taken away there is still away.
  await sheetTabs(grid, "Left").getByRole("tab", { name: "orders" }).click();
  await lit(grid, "Left", "orders");
  await sheetTabs(grid, "Right").getByRole("tab", { name: "orders" }).click();
  await lit(grid, "Right", "orders");
  await expect(header(grid, "qty")).toBeVisible();
  await expect(roleToggle(grid, "Remove id from key")).toHaveCount(0);
});

/** The sheet a side's path row names after its path, as it is drawn. */
function pathSheet(grid: FrameLocator, side: "left" | "right"): Locator {
  return grid
    .locator(".pathbox")
    .nth(side === "left" ? 0 : 1)
    .locator(".pathsheet");
}

/**
 * The path rows say which sheets are paired, only where the names differ
 * (ADR-0032): none on the first sheet of both sides; both, and each pane's
 * label, once the right is on another sheet; none again once the left is on
 * that sheet too.
 */
test("the path rows name both sheets only while the two sides' sheets differ", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "paired-left.xlsx", TABLES);
  const right = await placeSheets(window, "paired-right.xlsx", TABLES);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await lit(grid, "Left", "orders");
  await lit(grid, "Right", "orders");
  await expect(pathSheet(grid, "left")).toBeHidden();
  await expect(pathSheet(grid, "right")).toBeHidden();

  await sheetTabs(grid, "Right").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Right", "customers");
  await expect(pathSheet(grid, "left")).toHaveText("\u203a orders");
  await expect(pathSheet(grid, "right")).toHaveText("\u203a customers");
  await expect(pathSheet(grid, "left")).toBeVisible();
  await expect(pathSheet(grid, "right")).toBeVisible();
  // Beside the field, never in its value.
  await expect(grid.getByRole("combobox", { name: "Right file path" })).not.toHaveValue(
    /customers/,
  );
  await expect(grid.getByRole("grid", { name: /^Right: .*, sheet customers, / })).toBeVisible();

  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Left", "customers");
  await expect(pathSheet(grid, "left")).toBeHidden();
  await expect(pathSheet(grid, "right")).toBeHidden();
  await expect(grid.getByRole("grid", { name: /sheet/ })).toHaveCount(0);
});

/**
 * Two workbooks whose *orders* sheets differ in one row's qty and note, and
 * whose *customers* sheets are the same. Each sheet holds an id, so the pairs
 * can share a pin. The orders also hold a zone that differs nowhere: their
 * one [[quiet column]].
 */
const EDITED = {
  left: ["orders=id,qty,note,zone", "customers=id,name"],
  right: ["orders=id,qty*,note*,zone", "customers=id,name"],
};

/**
 * A sheet switch drops what was staged against the old sheet, and the tab says
 * so. Each pair of sheets keeps its own arrangement (ADR-0032, amendment of
 * 2026-11-11): a pair seen for the first time starts afresh, though a column of
 * the pinned one's name is there. A pair that comes back has its pin, its
 * hide, its sort, its status switch, its pressed column count, its hidden
 * quiet columns and its filter as the user left them. The filter runs again
 * before the place lands.
 */
test("a sheet tab drops what was staged, says so, and keeps each pair's lenses for its return", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "staged-left.xlsx", EDITED.left);
  const right = await placeSheets(window, "staged-right.xlsx", EDITED.right);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const count = header(grid, "qty").locator(".differing.changed");
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const tools = grid.getByRole("group", { name: "Tools" });
  await expect(count).toBeVisible();

  await header(grid, "id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await tools.getByRole("button", { name: "Hide 1 quiet column" }).click();
  await expect(header(grid, "zone")).toHaveCount(0);
  await header(grid, "note").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await header(grid, "qty").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Sort Descending" }).click();
  await differencesOnly(grid);
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await filterBox.pressSequentially("qty 1");
  await filterBox.press("Enter");
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true }).first()).toBeVisible();
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(header(grid, "note")).toHaveCount(0);
  await expect(
    header(grid, "qty").getByRole("button", { name: /is sorted descending/ }),
  ).toBeVisible();
  await roleToggle(grid, "Remove id from key").click();
  await expect(grid.getByText(/staged\.$/)).toBeVisible();

  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Left", "customers");
  await expect(
    grid.getByText("The changes staged against the sheet that was replaced were dropped."),
  ).toBeVisible();
  await expect(grid.getByText(/staged\.$/)).toBeHidden();
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toHaveCount(0);
  await expect(grid.getByRole("button", { name: /is sorted/ })).toHaveCount(0);
  await expect(filterBox).toHaveValue("");

  await sheetTabs(grid, "Left").getByRole("tab", { name: "orders" }).click();
  await lit(grid, "Left", "orders");
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(header(grid, "note")).toHaveCount(0);
  // The quiet zone is hidden again: the button counts it with the note hidden by hand.
  await expect(header(grid, "zone")).toHaveCount(0);
  await expect(tools.getByRole("button", { name: "Show 2 hidden columns" })).toBeVisible();
  await expect(filterBox).toHaveValue("qty 1");
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true }).first()).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "id 2", exact: true })).toHaveCount(0);
  await expect(
    header(grid, "qty").getByRole("button", { name: /is sorted descending/ }),
  ).toBeVisible();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  // The status switch stands aside while the count is pressed and while the
  // filter is in force. With both gone, it shows its kept state.
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "false");
  await filterBox.fill("");
  await filterBox.press("Enter");
  await viewLit(grid, "Differences");
});

/**
 * Swap Sides mirrors the arrangements kept for the other pairs of sheets
 * (ADR-0067, ADR-0032 amendment of 2026-11-11). The pair (customers, orders)
 * comes back as (orders, customers) with its pin, hide and sort. The pair of
 * orders was left on a difference. After the swap its place does not come
 * back, so its cursor goes to the first difference.
 */
test("Swap Sides keeps the arrangement of a pair left before it, for the return", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "swap-kept-left.xlsx", EDITED.left);
  const right = await placeSheets(window, "swap-kept-right.xlsx", EDITED.right);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(header(grid, "qty").locator(".differing.changed")).toBeVisible();
  // The pair of orders is left on its difference.
  await press(window, "Alt+F5");
  const cursor = grid.getByTestId("difference-cursor");
  await expect(cursor).toBeVisible();

  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Left", "customers");
  await lit(grid, "Right", "orders");
  await expect(header(grid, "name")).toBeVisible();
  await header(grid, "id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await header(grid, "note").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await header(grid, "name").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Sort Descending" }).click();
  await expect(
    header(grid, "name").getByRole("button", { name: /is sorted descending/ }),
  ).toBeVisible();

  // Leave the pair for another, and swap there.
  await sheetTabs(grid, "Right").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Right", "customers");
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toHaveCount(0);
  await swapSides(grid).click();
  await expect(grid.getByRole("combobox", { name: "Left file path", exact: true })).toHaveAttribute(
    "title",
    /swap-kept-right\.xlsx$/,
  );
  await lit(grid, "Left", "customers");
  await lit(grid, "Right", "customers");

  // The pair (customers, orders) comes back the other way round, as it was left.
  await sheetTabs(grid, "Left").getByRole("tab", { name: "orders" }).click();
  await lit(grid, "Left", "orders");
  await lit(grid, "Right", "customers");
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(header(grid, "note")).toHaveCount(0);
  await expect(
    header(grid, "name").getByRole("button", { name: /is sorted descending/ }),
  ).toBeVisible();

  // The pair of orders was on a difference: its cursor is on the first one.
  await sheetTabs(grid, "Right").getByRole("tab", { name: "orders" }).click();
  await lit(grid, "Right", "orders");
  const first = grid.getByRole("gridcell", { name: "id 1", exact: true }).first();
  await expect(async () => {
    expect(Math.abs((await box(first)).y - (await box(cursor)).y)).toBeLessThanOrEqual(1);
  }, "the cursor is on id 1").toPass({ timeout: 10_000 * PACE });
});

/**
 * A side pointed at another file is another workbook. The arrangement kept
 * for a pair of the old file's sheets does not come back on the new file's
 * sheets of the same names (ADR-0032, amendment of 2026-11-11). This is so
 * for the left side and for the right side.
 */
test("a side pointed at another file forgets the arrangements of the old file's sheets", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "forget-left.xlsx", TABLES);
  const right = await placeSheets(window, "forget-right.xlsx", TABLES);
  // The other file's sheets have the same names and an id, and a column of
  // their own to know each by.
  const other = await placeSheets(window, "forget-other.xlsx", [
    "orders=id,qty,zone",
    "customers=id,name,area",
  ]);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Left", "customers");
  await sheetTabs(grid, "Right").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Right", "customers");
  await expect(header(grid, "qty")).toHaveCount(0);
  await header(grid, "id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  // The pair of customers is left with its pin kept.
  await sheetTabs(grid, "Left").getByRole("tab", { name: "orders" }).click();
  await lit(grid, "Left", "orders");
  await expect(header(grid, "qty")).toBeVisible();

  await pointSide(grid, "Left", join(WORKSPACE, other));
  await expect(header(grid, "zone")).toHaveCount(1);
  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();

  await lit(grid, "Left", "customers");
  await lit(grid, "Right", "customers");
  await expect(header(grid, "area")).toBeVisible();
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toHaveCount(0);

  // The same for the right side: the pair of customers is left with a pin.
  await header(grid, "id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  await sheetTabs(grid, "Right").getByRole("tab", { name: "orders" }).click();
  await lit(grid, "Right", "orders");
  await expect(header(grid, "qty")).toBeVisible();

  await pointSide(grid, "Right", join(WORKSPACE, other));
  await expect(header(grid, "zone")).toHaveCount(1);
  await sheetTabs(grid, "Right").getByRole("tab", { name: "customers" }).click();

  await lit(grid, "Left", "customers");
  await lit(grid, "Right", "customers");
  await expect(header(grid, "qty")).toHaveCount(0);
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toHaveCount(0);
});

/**
 * Two workbooks whose *orders* sheets are long and wide enough to scroll down
 * and sideways: an `id`, 20 more columns and a `qty` at the far right, over
 * 200 rows. The right side's qty differs on rows 1, 51, 101 and 151
 * (`sheets.py`). Their *customers* sheets are small and the same.
 */
const LONG_EDITED = (() => {
  const wide = Array.from({ length: 20 }, (_, at) => `c${at + 1}`).join(",");
  return {
    left: [`orders=id,${wide},qty@200`, "customers=id,name"],
    right: [`orders=id,${wide},qty*@200`, "customers=id,name"],
  };
})();

/** The third difference of `LONG_EDITED`, where the cursor is left. */
const THIRD: Landing = { row: "id 101", column: "qty", left: "qty 101", right: "qty 101 edited" };

/**
 * Compare `LONG_EDITED` as `left` and `right`. On the pair of orders, pin
 * `id`, and run `filter` where one is given. Step the [[difference cursor]]
 * to the third difference (which slides the panes sideways to `qty`), and
 * select a cell. Then put the left side on customers. Gives back the grid,
 * the place left and how far down it was.
 */
async function leaveOrders(
  app: ElectronApplication,
  window: Page,
  names: { left: string; right: string },
  filter?: string,
): Promise<{ grid: FrameLocator; place: Place; down: number }> {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, names.left, LONG_EDITED.left);
  const right = await placeSheets(window, names.right, LONG_EDITED.right);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true }).first()).toBeVisible();
  await header(grid, "id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  if (filter !== undefined) {
    const filterBox = grid.getByRole("textbox", { name: "Filter" });
    await filterBox.pressSequentially(filter);
    await filterBox.press("Enter");
    await expect(grid.getByText("200 of 200 rows", { exact: true })).toBeVisible();
  }
  for (let step = 0; step < 3; step++) {
    await press(window, "Alt+F5");
  }
  await landedOn(grid, THIRD);
  const place = await clickPlace(window, grid);
  const down = await grid.getByTestId("grid-scroll").evaluate((scroll) => scroll.scrollTop);
  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Left", "customers");
  await expect(header(grid, "name")).toBeVisible();
  return { grid, place, down };
}

/**
 * A pair of sheets that comes back unchanged on disk is where the user left
 * it: the rows they read, as far sideways, with their cell selected and the
 * difference cursor on the same difference (ADR-0032, amendment of
 * 2026-11-11). Its filter runs again first, and the place lands after it.
 */
test("a pair of sheets that comes back unchanged is at the place it was left, with its cursor", async ({
  app,
  window,
}) => {
  const { grid, place } = await leaveOrders(
    app,
    window,
    { left: "place-left.xlsx", right: "place-right.xlsx" },
    "id",
  );
  // The new pair starts at its top row, so no row is hidden behind the header (ADR-0112).
  const scroller = grid.getByTestId("grid-scroll");
  await expect(scroller).not.toHaveClass(/\bdown\b/);

  await sheetTabs(grid, "Left").getByRole("tab", { name: "orders" }).click();

  await lit(grid, "Left", "orders");
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(grid.getByRole("textbox", { name: "Filter" })).toHaveValue("id");
  await expect(grid.getByText("200 of 200 rows", { exact: true })).toBeVisible();
  await expectPlace(window, grid, place);
  await landedOn(grid, THIRD);
  // Drawn at the place it was left, so cells are hidden behind the header and
  // the row numbers, and both edges are firm with no scroll from the user.
  await expect(scroller).toHaveClass(/\bdown\b/);
  await expect(scroller).toHaveClass(/\bright\b/);
});

/**
 * A pair of sheets whose file was written while the user was on another pair
 * comes back with its lenses, and its place follows the refresh rule: the
 * cursor goes to the first difference, and a selected row is not kept
 * (ADR-0024, ADR-0039).
 */
test("a pair of sheets changed on disk while away keeps its lenses, and its cursor goes to the first difference", async ({
  app,
  window,
}) => {
  const names = { left: "moved-left.xlsx", right: "moved-right.xlsx" };
  const { grid, place, down } = await leaveOrders(app, window, names);
  // Written again, so the file has moved, though it holds the same rows.
  await placeSheets(window, names.right, LONG_EDITED.right);

  await sheetTabs(grid, "Left").getByRole("tab", { name: "orders" }).click();

  await lit(grid, "Left", "orders");
  await expect(header(grid, "id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  // On the row: how far sideways the step goes is not what this checks.
  const cursor = grid.getByTestId("difference-cursor");
  const first = grid.getByRole("gridcell", { name: "id 1", exact: true }).first();
  await expect(async () => {
    expect(Math.abs((await box(first)).y - (await box(cursor)).y)).toBeLessThanOrEqual(1);
  }, "the cursor is on id 1").toPass({ timeout: 10_000 * PACE });
  await grid.getByTestId("grid-scroll").evaluate((scroll, top) => {
    scroll.scrollTop = top;
  }, down);
  const cell = grid.getByRole("gridcell", { name: place.row, exact: true }).first();
  await expect(cell).toBeVisible();
  await window.mouse.move(0, 0);
  await expect
    .poll(() => cell.evaluate((element) => getComputedStyle(element).boxShadow))
    .not.toBe(place.marks);
});

/** What a comparison's page looked like as a pane's ghost was added to it, recorded by `watchPaneGhosts`. */
type PaneGhosted = {
  /** The card's lines: its heading, its step and its clock. */
  card: string[];
  cancel: boolean;
  /** Each side's lit sheet tab. */
  lit: { left: string[]; right: string[] };
  /** Whether the ghost is what is drawn where each pane's column header is. */
  over: { left: boolean; right: boolean };
};

/**
 * Record each ghost added to a comparison's page from now on, and the page
 * around it at that moment: the sheet read it stands for may land before any
 * assertion could look, so the page watches for itself.
 */
async function watchPaneGhosts(grid: FrameLocator): Promise<() => Promise<PaneGhosted[]>> {
  await grid.locator("body").evaluate(() => {
    const seen: PaneGhosted[] = [];
    Object.assign(window, { ghosted: seen });
    const lit = (side: string): string[] =>
      [...document.querySelectorAll<HTMLElement>(`[aria-label="${side} sheets"] .sheettab.on`)].map(
        (tab) => tab.dataset.name ?? "",
      );
    const over = (ghost: HTMLElement, side: string): boolean => {
      const header = document.querySelector(`.head .pane.${side}`)!.getBoundingClientRect();
      const there = document.elementFromPoint(
        header.left + header.width / 2,
        header.top + header.height / 2,
      );
      return there !== null && ghost.contains(there);
    };
    new MutationObserver((records) => {
      for (const node of records.flatMap((record) => [...record.addedNodes])) {
        if (!(node instanceof HTMLElement) || !node.classList.contains("ghost")) {
          continue;
        }
        seen.push({
          card: [...node.querySelectorAll<HTMLElement>(".ghostread > div")]
            .filter((line) => !line.hidden)
            .map((line) => line.textContent ?? ""),
          cancel: node.querySelector(".ghostcancel") !== null,
          lit: { left: lit("Left"), right: lit("Right") },
          over: { left: over(node, "left"), right: over(node, "right") },
        });
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  return () =>
    grid.locator("body").evaluate(() => (window as unknown as { ghosted: PaneGhosted[] }).ghosted);
}

/**
 * Another sheet is waited on in its pane as a viewer's is: its tab lit at once,
 * and a ghost over that pane's grid and header naming the file and the sheet,
 * gone once the sheet is on screen. The other pane is left as it was.
 */
test("a comparison's sheet tab stands a ghost over its pane until its sheet lands", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "ghost-left.xlsx", TABLES);
  const right = await placeSheets(window, "ghost-right.xlsx", TABLES);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  const ghosts = await watchPaneGhosts(grid);

  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();

  await expect(header(grid, "name")).toBeVisible();
  await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
  const ghosted = await ghosts();
  expect(ghosted).toHaveLength(1);
  const seen = ghosted[0]!;
  const [heading, step, clock] = seen.card;
  expect([heading, step]).toEqual([`Reading ${left}`, "Sheet: customers"]);
  expect(clock).toMatch(/^\d+(\.\d)? (B|KB) · \d\d:\d\d$/);
  expect(seen.cancel).toBe(false);
  expect(seen.lit).toEqual({ left: ["customers"], right: ["orders"] });
  expect(seen.over).toEqual({ left: true, right: false });
});

/**
 * A second tab pressed on a side while its first is read is the one waited
 * on: its ghost stands, and the first's is never stood again over it.
 */
test("a comparison's second sheet tab pressed stands its own ghost", async ({ app, window }) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "twice-left.xlsx", TABLES);
  const right = await placeSheets(window, "twice-right.xlsx", TABLES);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Left", "customers");
  await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
  const ghosts = await watchPaneGhosts(grid);

  // Both presses inside one turn of the page, before the host can answer
  // either; each found afresh, since a press draws the strip again.
  await grid.locator("body").evaluate(() => {
    for (const name of ["orders", "customers"]) {
      document
        .querySelector<HTMLElement>(`[aria-label="Left sheets"] .sheettab[data-name="${name}"]`)!
        .click();
    }
  });

  await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
  await lit(grid, "Left", "customers");
  await expect(header(grid, "name")).not.toHaveCount(0);
  const steps = (await ghosts()).map((seen) => seen.card[1]);
  expect(steps).toEqual(["Sheet: orders", "Sheet: customers"]);
});

/**
 * A pane's sheet that cannot be read takes its ghost away and leaves the sheet
 * it was pressed from: its rows, its tab lit, and the failure said over them.
 */
test("a comparison's sheet that fails to read leaves the sheet before it", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "failing-left.xlsx", TABLES);
  const right = await placeSheets(window, "failing-right.xlsx", TABLES);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  // No workbook any more, though the name is the same.
  writeFileSync(join(WORKSPACE, left), "not a workbook");
  const ghosts = await watchPaneGhosts(grid);

  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();

  await expect(grid.getByRole("button", { name: "Show Log" })).toBeVisible();
  await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
  expect(await ghosts()).toHaveLength(1);
  await lit(grid, "Left", "orders");
  await expect(header(grid, "qty")).not.toHaveCount(0);
  await expect(header(grid, "name")).toHaveCount(0);
});

/**
 * A narrowed pane's sheet tabs scroll by their arrows, each pane by its own:
 * each arrow where it was after each press, each press a tab further, and the
 * arrow at an end with no tabs past it disabled.
 */
test("a narrowed pane's sheet tabs scroll by their own arrows", async ({ app, window }) => {
  await resize(app, window, 1000);
  const left = await placeSheets(window, "regions-left.xlsx", REGIONS);
  const right = await placeSheets(window, "regions-right.xlsx", REGIONS);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  const shown = sheetTabs(grid, "Left").getByRole("tab").first();
  const before = grid.getByRole("button", { name: "Scroll left sheets left" });
  const after = grid.getByRole("button", { name: "Scroll left sheets right" });
  const otherBefore = grid.getByRole("button", { name: "Scroll right sheets left" });
  const last = sheetTabs(grid, "Left").getByRole("tab", { name: "inner region" });

  await expect(after).toBeEnabled();
  await expect(before).toBeVisible();
  await expect(before).toBeDisabled();
  await expect(last).toBeHidden();
  await expect(grid.getByRole("button", { name: "Scroll right sheets right" })).toBeEnabled();
  const beforeBox = await before.boundingBox();
  const afterBox = await after.boundingBox();
  const shownLeft = (await shown.boundingBox())?.x;

  // Each press a tab further, both arrows and the first tab shown where they were.
  let press = 0;
  while (press < REGIONS.length && (await after.isEnabled())) {
    await after.click();
    press += 1;
    await expect(shown).toHaveAccessibleName(REGIONS[press]!);
    expect(await after.boundingBox()).toEqual(afterBox);
    expect(await before.boundingBox()).toEqual(beforeBox);
    expect((await shown.boundingBox())?.x).toBe(shownLeft);
    // The other pane's strip is where it was.
    await expect(otherBefore).toBeDisabled();
  }
  await expect(after).toBeVisible();
  await expect(after).toBeDisabled();
  await expect(before).toBeEnabled();
  await expect(last).toBeVisible();
  // A press on the disabled arrow moves nothing, and leaves the focus on its tab.
  await last.focus();
  await after.click({ force: true });
  await expect(shown).toHaveAccessibleName(REGIONS[press]!);
  await expect(last).toBeFocused();
});

/** A workbook compared with a csv has tabs under the workbook's pane alone. */
test("a workbook compared with a csv has sheet tabs on its side only", async ({ window }) => {
  const left = await placeSheets(window, "beside-csv.xlsx", TABLES);
  const right = join(WORKSPACE, "beside-workbook.csv");
  writeFileSync(right, "id,qty\nid 1,qty 1\nid 2,qty 2\n");
  try {
    const grid = await compareFiles(window, join(WORKSPACE, left), right);
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(sheetTabs(grid, "Left").getByRole("tab")).toHaveText(["orders", "customers"]);
    await expect(sheetTabs(grid, "Right")).toHaveCount(0);
  } finally {
    rmSync(right, { force: true });
  }
});

/**
 * A csv detection misread is put right from its side's *Read as*: the pick is
 * staged and named over the grid, a Revert drops it, and an Apply reads that
 * side again at the delimiter picked, which the pair reopens with. The right
 * file's `sep=,` line is what misleads detection; the left side, read right,
 * offers its own settings and is left alone.
 */
test("a csv side misread as comma-separated is put right from its Read as", async ({ window }) => {
  const left = join(WORKSPACE, "read-as-left.csv");
  const right = join(WORKSPACE, "read-as-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "sep=,\nid;name\n1;ann\n2;bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "id;name")).toBeVisible();
    const delimiter = grid.getByRole("combobox", { name: "Right delimiter" });
    await expect(delimiter).toBeHidden();

    await grid.getByRole("button", { name: "Read as" }).click();
    await expect(grid.getByRole("combobox", { name: "Left delimiter" })).toHaveValue("");
    await expect(delimiter.locator("option:checked")).toHaveText("comma (detected)");
    await expect(delimiter.locator("option")).toHaveText([
      "comma (detected)",
      "semicolon",
      "tab",
      "pipe",
      "Other…",
    ]);

    // Staged: named over the grid, and the rows are the ones it opened on.
    await delimiter.selectOption({ label: "semicolon" });
    const staged = grid.getByText("Right delimiter: comma (detected) → semicolon");
    await expect(staged).toBeVisible();
    await expect(grid.getByText("These files have no differences")).toBeHidden();

    // Reverted: the pick is dropped, and the select is back to detection.
    await grid.getByRole("button", { name: "Revert", exact: true }).click();
    await expect(staged).toBeHidden();
    await expect(delimiter).toHaveValue("");

    // Applied: the right file is split at the semicolon, and the pair is the same.
    await delimiter.selectOption({ label: "semicolon" });
    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(staged).toBeHidden();
    await expect(delimiter).toHaveValue(";");
    await expect(grid.getByRole("combobox", { name: "Left delimiter" })).toHaveValue("");

    // Remembered with the pair: reopened, the right file is read at the semicolon.
    await runCommand(window, "View: Close Editor");
    const reopened = await compareFiles(window, left, right);
    await expect(reopened.getByText("These files have no differences")).toBeVisible();
    await reopened.getByRole("button", { name: "Read as" }).click();
    await expect(reopened.getByRole("combobox", { name: "Right delimiter" })).toHaveValue(";");
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * A staged draft survives an exchange (ADR-0067): the delimiter staged for the
 * misread file goes with it to the left and is named there over the grid. It
 * can then be reverted, or applied. Nothing staged is applied by the exchange.
 */
test("a staged draft stays staged over an exchange, on the side its file went to", async ({
  window,
}) => {
  const left = join(WORKSPACE, "exchange-draft-left.csv");
  const right = join(WORKSPACE, "exchange-draft-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "sep=,\nid;name\n1;ann\n2;bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "id;name")).toBeVisible();
    await grid.getByRole("button", { name: "Read as" }).click();
    await grid
      .getByRole("combobox", { name: "Right delimiter" })
      .selectOption({ label: "semicolon" });
    await expect(grid.getByText("Right delimiter: comma (detected) → semicolon")).toBeVisible();

    await swapSides(grid).click();

    const staged = grid.getByText("Left delimiter: comma (detected) → semicolon");
    await expect(staged).toBeVisible();
    await expect(grid.getByText("Right delimiter: comma (detected) → semicolon")).toHaveCount(0);
    await expect(grid.getByRole("combobox", { name: "Left delimiter" })).toHaveValue(";");
    await expect(grid.getByRole("combobox", { name: "Right delimiter" })).toHaveValue("");
    await expect(header(grid, "id;name")).toBeVisible();

    // Reverted: the draft is dropped, and the misread file is read as it was.
    await grid.getByRole("button", { name: "Revert", exact: true }).click();
    await expect(staged).toBeHidden();
    await expect(grid.getByRole("combobox", { name: "Left delimiter" })).toHaveValue("");

    // Staged again on its new side, and applied: the pair is the same.
    await grid
      .getByRole("combobox", { name: "Left delimiter" })
      .selectOption({ label: "semicolon" });
    await expect(staged).toBeVisible();
    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(staged).toBeHidden();
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * A delimiter outside the four, typed into a side's "Other…": staged and named
 * over the grid as a pick from the list is, applied to that side alone, and
 * remembered with the pair, whose reopened select says the character.
 */
test("a csv side split by a delimiter outside the four is read through Other…", async ({
  window,
}) => {
  const left = join(WORKSPACE, "other-left.csv");
  const right = join(WORKSPACE, "other-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id^name\n1^ann\n2^bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "id^name")).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const delimiter = grid.getByRole("combobox", { name: "Right delimiter" });
    await delimiter.selectOption({ label: "Other…" });
    const other = grid.getByRole("textbox", { name: "Right delimiter, other" });
    await expect(other).toBeFocused();
    await other.fill("^");
    await other.press("Enter");
    const staged = grid.getByText("Right delimiter: comma (detected) → ^");
    await expect(staged).toBeVisible();
    await expect(other).toBeHidden();
    await expect(delimiter).toHaveValue("^");

    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(delimiter.locator("option:checked")).toHaveText("^");

    await runCommand(window, "View: Close Editor");
    const reopened = await compareFiles(window, left, right);
    await expect(reopened.getByText("These files have no differences")).toBeVisible();
    await reopened.getByRole("button", { name: "Read as" }).click();
    await expect(reopened.getByRole("combobox", { name: "Right delimiter" })).toHaveValue("^");
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * An encoding off the list, typed into a side's "Other…": staged and named
 * over the grid as a pick from the list is, and applied to that side alone.
 */
test("a csv side in an encoding off the list is read through Other…", async ({ window }) => {
  const left = join(WORKSPACE, "codec-left.csv");
  const right = join(WORKSPACE, "codec-right.csv");
  writeFileSync(left, "id,name\n1,Café\n");
  // cp437's é, which detection's Windows-1252 reads as ‚.
  writeFileSync(right, Buffer.from("id,name\n1,Caf\x82\n", "latin1"));
  try {
    const grid = await compareFiles(window, left, right);

    await grid.getByRole("button", { name: "Read as" }).click();
    const encoding = grid.getByRole("combobox", { name: "Right encoding" });
    await encoding.selectOption({ label: "Other…" });
    const other = grid.getByRole("textbox", { name: "Right encoding, other" });
    await expect(other).toBeFocused();
    await other.fill("cp437");
    await other.press("Enter");
    await expect(grid.getByText("Right encoding: Windows-1252 (detected) → cp437")).toBeVisible();
    await expect(encoding).toHaveValue("cp437");

    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(encoding.locator("option:checked")).toHaveText("cp437");
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * A side no delimiter splits is read as one column, and its *Read as* says so,
 * over that side alone; the button is tagged so it is seen unopened.
 */
test("a csv side no delimiter splits says it was read as one column", async ({ window }) => {
  const left = join(WORKSPACE, "one-column-left.csv");
  const right = join(WORKSPACE, "one-column-right.csv");
  writeFileSync(left, "id   name\n1    ann\n2    bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "id   name")).toBeVisible();
    await expect(grid.getByText("One column", { exact: true })).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    await expect(grid.getByRole("combobox", { name: "Right delimiter" })).toBeVisible();
    await expect(grid.getByText(/read as one column.*fixed-width file are not read/)).toHaveCount(
      1,
    );
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * A titled export compared with a clean one: the left side's header row is
 * staged in its *Read as*, named over the grid, and applied to that side, so
 * the columns pair by their real names; the button is tagged in pane order,
 * and the pair reopens with the row it was applied with (ADR-0064).
 */
test("a side's header row is staged in Read as, applied, and remembered with the pair", async ({
  window,
}) => {
  const left = join(WORKSPACE, "titled-left.csv");
  const right = join(WORKSPACE, "titled-right.csv");
  writeFileSync(left, "Sales report,\nexported Monday,\nid,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "Sales report")).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const row = grid.getByRole("spinbutton", { name: "Left header row" });
    await expect(row).toHaveValue("1");
    await expect(grid.getByRole("spinbutton", { name: "Right header row" })).toHaveValue("1");
    await row.fill("3");
    await row.press("Enter");
    const staged = grid.getByText("Left header row: 1 → 3");
    await expect(staged).toBeVisible();
    await expect(header(grid, "Sales report")).toBeVisible();

    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(staged).toBeHidden();
    const tag = grid.getByText("H3 · H1", { exact: true });
    await expect(tag).toBeVisible();
    await expect(tag).toHaveAttribute(
      "title",
      "Left file: header row 3 · Right file: header row 1",
    );
    // Each side numbers its rows in its own file, under its own header row's
    // number: ann is row 4 on the left, 2 on the right.
    await expect(grid.getByTestId("header-number-left")).toHaveText("3");
    await expect(grid.getByTestId("header-number-left")).toHaveAttribute(
      "title",
      "Header row 3: the rows above it are not read",
    );
    await expect(grid.getByTestId("header-number-right")).toHaveText("1");
    await numbersAre(grid, "ann", ["4", "2"]);

    await runCommand(window, "View: Close Editor");
    const reopened = await compareFiles(window, left, right);
    await expect(reopened.getByText("These files have no differences")).toBeVisible();
    await reopened.getByRole("button", { name: "Read as" }).click();
    await expect(reopened.getByRole("spinbutton", { name: "Left header row" })).toHaveValue("3");
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * Two csvs with no column names: *None* is staged on each side in its *Read
 * as*, applied, and the columns pair by their place names; the button is
 * tagged `H–` per pane, and the pair reopens with None (ADR-0084).
 */
test("a side read with no header row is staged in Read as, applied, and remembered with the pair", async ({
  window,
}) => {
  const left = join(WORKSPACE, "bare-left.csv");
  const right = join(WORKSPACE, "bare-right.csv");
  writeFileSync(left, "1,ann\n2,bob\n");
  writeFileSync(right, "1,ann\n2,bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "ann")).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const leftNone = grid.getByRole("checkbox", { name: "Left no header row" });
    await expect(leftNone).not.toBeChecked();
    await leftNone.check();
    const staged = grid.getByText("Left header row: 1 → none");
    await expect(staged).toBeVisible();
    await expect(grid.getByRole("spinbutton", { name: "Left header row" })).toHaveValue("");
    await expect(header(grid, "ann")).toBeVisible();
    await grid.getByRole("checkbox", { name: "Right no header row" }).check();
    await expect(grid.getByText("Right header row: 1 → none")).toBeVisible();

    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(staged).toBeHidden();
    await expect(header(grid, "column 1")).toBeVisible();
    await expect(header(grid, "column 2")).toBeVisible();
    const tag = grid.getByText("H– · H–", { exact: true });
    await expect(tag).toBeVisible();
    await expect(tag).toHaveAttribute(
      "title",
      "Left file: no header row · Right file: no header row",
    );
    await expect(grid.getByTestId("header-number-left")).toHaveText("");
    // The first row is data, numbered 1 on each side.
    await numbersAre(grid, "ann", ["1", "1"]);

    await runCommand(window, "View: Close Editor");
    const reopened = await compareFiles(window, left, right);
    await expect(header(reopened, "column 1")).toBeVisible();
    await reopened.getByRole("button", { name: "Read as" }).click();
    await expect(reopened.getByRole("checkbox", { name: "Left no header row" })).toBeChecked();
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * Two parquets with other stored names, read with *None* on each side
 * (ADR-0084): the stored names are data row 1, the integer columns are read as
 * text, which the None hover text says, and the columns pair by their place
 * names.
 */
test("two parquets read with no header row pair their columns by place, as text", async ({
  window,
}) => {
  const left = await placeTyped(
    window,
    "bare-left.parquet",
    "{'id': [7, 8], 'name': ['ann', 'bob']}",
  );
  const right = await placeTyped(
    window,
    "bare-right.parquet",
    "{'key': [7, 8], 'who': ['ann', 'bob']}",
  );
  try {
    const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
    await expect(header(grid, "id")).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const leftNone = grid.getByRole("checkbox", { name: "Left no header row" });
    await expect(leftNone.locator("xpath=..")).toHaveAttribute(
      "title",
      /read the columns that are not text as text, so the stored names fit in row 1$/,
    );
    await leftNone.check();
    await grid.getByRole("checkbox", { name: "Right no header row" }).check();
    await grid.getByRole("button", { name: "Apply", exact: true }).click();

    await expect(header(grid, "column 1").getByText("text", { exact: true })).toBeVisible();
    await expect(header(grid, "column 2")).toBeVisible();
    await expect(grid.getByText("H– · H–", { exact: true })).toBeVisible();
    // The stored names differ, in row 1 of the column both sides call column 1.
    await expect(grid.getByRole("gridcell", { name: "id", exact: true }).first()).toBeVisible();
    await expect(grid.getByRole("gridcell", { name: "key", exact: true }).first()).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, left), { force: true });
    rmSync(join(WORKSPACE, right), { force: true });
  }
});

/**
 * *Use selected row* in a comparison uses the side of the cell selected: on
 * for that side alone, and staged as a number typed is; the palette's *Use
 * Selected Row as Header* does the same. A header row past the end is refused
 * on apply, by the setting's name, and the field can still be changed.
 */
test("Use selected row stages the side of the cell selected, and a row past the end is refused", async ({
  window,
}) => {
  const left = join(WORKSPACE, "selected-left.csv");
  const right = join(WORKSPACE, "selected-right.csv");
  writeFileSync(left, "Sales report,Monday\nid,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "Sales report")).toBeVisible();
    // The tab opens with its first cell selected: clear it, as the viewer's test does.
    await clearOpenSelection(window, grid);
    await grid.getByRole("button", { name: "Read as" }).click();
    const useLeft = grid.getByRole("button", { name: "Left use selected row" });
    const useRight = grid.getByRole("button", { name: "Right use selected row" });
    await expect(useLeft).toBeDisabled();

    // The left file's real header, which the grid numbers row 2 on that side.
    await grid.getByRole("gridcell", { name: "name", exact: true }).click();
    await expect(useLeft).toBeEnabled();
    await expect(useRight).toBeDisabled();
    await useLeft.click();
    const staged = grid.getByText("Left header row: 1 → 2");
    await expect(staged).toBeVisible();

    // Reverted, then the same from the palette.
    await grid.getByRole("button", { name: "Revert", exact: true }).click();
    await expect(staged).toBeHidden();
    await grid.getByRole("gridcell", { name: "name", exact: true }).click();
    await runCommand(window, "Captain Grid: Use Selected Row as Header");
    await expect(staged).toBeVisible();
    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();

    // Past the end: refused by name, the pair on screen stays, and the field is still there.
    const row = grid.getByRole("spinbutton", { name: "Left header row" });
    await row.fill("50");
    await row.press("Enter");
    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText(/header row is set past its last row/).first()).toBeVisible();
    await expect(row).toBeEnabled();
    await row.fill("2");
    await row.press("Enter");
    await expect(grid.getByText("Left header row: 2 → 50")).toBeHidden();
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * *Use selected row* on a side read with *None* (ADR-0084): it turns that
 * side's None off and stages the row selected as its header row.
 */
test("Use selected row on a side with no header row turns None off and stages that row", async ({
  window,
}) => {
  const left = join(WORKSPACE, "bare-selected-left.csv");
  const right = join(WORKSPACE, "bare-selected-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "id")).toBeVisible();
    await grid.getByRole("button", { name: "Read as" }).click();
    const leftNone = grid.getByRole("checkbox", { name: "Left no header row" });
    await leftNone.check();
    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(header(grid, "column 1")).toBeVisible();
    await expect(leftNone).toBeChecked();

    // The left file's names are its data row 1 now: select it, and use it.
    await grid.getByRole("gridcell", { name: "id", exact: true }).click();
    const useLeft = grid.getByRole("button", { name: "Left use selected row" });
    await expect(useLeft).toBeEnabled();
    await useLeft.click();
    await expect(grid.getByText("Left header row: none → 1")).toBeVisible();
    await expect(leftNone).not.toBeChecked();
    await expect(grid.getByRole("spinbutton", { name: "Left header row" })).toHaveValue("1");

    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(header(grid, "column 1")).toBeHidden();
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * Two workbooks' sheets read with *None* on each side (ADR-0084): each sheet's
 * first row is data, numbered 1, and the columns pair by their place names, as
 * in the viewer.
 */
test("two workbooks read with no header row have every row as data", async ({ window }) => {
  const left = await placeSheets(window, "bare-left.xlsx", ["orders=id,qty"]);
  const right = await placeSheets(window, "bare-right.xlsx", ["orders=id,qty"]);
  try {
    const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
    await expect(header(grid, "id")).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    await grid.getByRole("checkbox", { name: "Left no header row" }).check();
    await grid.getByRole("checkbox", { name: "Right no header row" }).check();
    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(header(grid, "column 1")).toBeVisible();
    await expect(header(grid, "column 2")).toBeVisible();
    await expect(grid.getByText("H– · H–", { exact: true })).toBeVisible();
    // The names the sheets had are data now, on row 1 of each side.
    await numbersAre(grid, "id", ["1", "1"]);
  } finally {
    rmSync(join(WORKSPACE, left), { force: true });
    rmSync(join(WORKSPACE, right), { force: true });
  }
});

/** A workbook side's *Read as* holds its header row alone; a csv side's keeps its delimiter and encoding. */
test("a workbook side's Read as has only its header row", async ({ window }) => {
  const left = await placeSheets(window, "titled-book.xlsx", ["orders=id,qty"]);
  const right = join(WORKSPACE, "titled-book.csv");
  writeFileSync(right, "id 1,qty 1\nid 2,qty 2\n");
  try {
    const grid = await compareFiles(window, join(WORKSPACE, left), right);
    await expect(header(grid, "id")).toBeVisible();
    await grid.getByRole("button", { name: "Read as" }).click();
    await expect(grid.getByRole("combobox", { name: "Left delimiter" })).toHaveCount(0);
    await expect(grid.getByRole("combobox", { name: "Right delimiter" })).toBeVisible();
    const row = grid.getByRole("spinbutton", { name: "Left header row" });
    await row.fill("2");
    await row.press("Enter");
    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(grid.getByText("H2 · H1", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, left), { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * A parquet side's *Read as* holds its header row alone, as a workbook side's
 * does (ADR-0078): header row 2 is staged, applied, takes the names from the
 * first data row, and is remembered with the pair.
 */
test("a parquet side's Read as has only its header row, staged and applied", async ({ window }) => {
  const left = await placeTitledTyped(window, "titled-side.parquet");
  const right = join(WORKSPACE, "titled-side.csv");
  writeFileSync(right, "id,name\n1,ann\n2,bob\n");
  try {
    const grid = await compareFiles(window, join(WORKSPACE, left), right);
    await expect(header(grid, "Sales report")).toBeVisible();
    await grid.getByRole("button", { name: "Read as" }).click();
    await expect(grid.getByRole("combobox", { name: "Left delimiter" })).toHaveCount(0);
    await expect(grid.getByRole("combobox", { name: "Right delimiter" })).toBeVisible();
    const row = grid.getByRole("spinbutton", { name: "Left header row" });
    await expect(row).toHaveValue("1");
    await row.fill("2");
    await row.press("Enter");
    const staged = grid.getByText("Left header row: 1 → 2");
    await expect(staged).toBeVisible();
    await expect(header(grid, "Sales report")).toBeVisible();

    await grid.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(grid.getByText("These files have no differences")).toBeVisible();
    await expect(staged).toBeHidden();
    await expect(grid.getByText("H2 · H1", { exact: true })).toBeVisible();

    await runCommand(window, "View: Close Editor");
    const reopened = await compareFiles(window, join(WORKSPACE, left), right);
    await expect(reopened.getByText("These files have no differences")).toBeVisible();
    await reopened.getByRole("button", { name: "Read as" }).click();
    await expect(reopened.getByRole("spinbutton", { name: "Left header row" })).toHaveValue("2");
  } finally {
    rmSync(join(WORKSPACE, left), { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * An Arrow side's and a JSON lines side's *Read as* hold their header row
 * alone, as a parquet side's does (ADR-0078): the palette's *Use Selected Row
 * as Header* on a cell of the row the grid numbers 2 stages header row 2, and
 * applied, it takes the names from that row.
 */
for (const [kind, file] of [
  ["an Arrow", "titled-side.arrow"],
  ["a JSON lines", "titled-side.jsonl"],
] as const) {
  test(`${kind} side's Read as has only its header row, set from the row selected`, async ({
    window,
  }) => {
    const left = await placeTitledTyped(window, file);
    const right = join(WORKSPACE, "titled-typed-side.csv");
    writeFileSync(right, "id,name\n1,ann\n2,bob\n");
    try {
      const grid = await compareFiles(window, join(WORKSPACE, left), right);
      await expect(header(grid, "Sales report")).toBeVisible();
      await grid.getByRole("button", { name: "Read as" }).click();
      await expect(grid.getByRole("combobox", { name: "Left delimiter" })).toHaveCount(0);
      await expect(grid.getByRole("combobox", { name: "Right delimiter" })).toBeVisible();
      const row = grid.getByRole("spinbutton", { name: "Left header row" });
      await expect(row).toHaveValue("1");

      // The left file's real names, which the grid numbers row 2 on that side.
      await grid.getByRole("gridcell", { name: "name", exact: true }).click();
      await runCommand(window, "Captain Grid: Use Selected Row as Header");
      const staged = grid.getByText("Left header row: 1 → 2");
      await expect(staged).toBeVisible();

      await grid.getByRole("button", { name: "Apply", exact: true }).click();
      await expect(grid.getByText("These files have no differences")).toBeVisible();
      await expect(staged).toBeHidden();
      await expect(grid.getByText("H2 · H1", { exact: true })).toBeVisible();
    } finally {
      rmSync(join(WORKSPACE, left), { force: true });
      rmSync(right, { force: true });
    }
  });
}

/**
 * A pair reopens on the sheets it was last on; where the workbook has since
 * lost one, the first sheet is compared, its tab lit and saying which sheet
 * has gone.
 */
test("a remembered sheet that has gone is said on the first sheet's tab", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "gone-left.xlsx", TABLES);
  const right = await placeSheets(window, "gone-right.xlsx", TABLES);
  let grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await sheetTabs(grid, "Left").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Left", "customers");
  await sheetTabs(grid, "Right").getByRole("tab", { name: "customers" }).click();
  await lit(grid, "Right", "customers");
  await runCommand(window, "View: Close Editor");

  // The left workbook loses customers.
  await placeSheets(window, left, ["orders=id,qty", "notes=id,note"]);
  grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const first = sheetTabs(grid, "Left").getByRole("tab", { name: "orders" });
  await expect(first).toHaveAttribute("aria-selected", "true");
  await expect(first).toHaveAccessibleDescription(
    "No sheet called customers, so orders is compared",
  );
  await lit(grid, "Right", "customers");

  // Pressing another tab lets the gone sheet go.
  await sheetTabs(grid, "Left").getByRole("tab", { name: "notes" }).click();
  await lit(grid, "Left", "notes");
  await sheetTabs(grid, "Left").getByRole("tab", { name: "orders" }).click();
  await lit(grid, "Left", "orders");
  await expect(first).not.toHaveAccessibleDescription(/No sheet called/);
});

/**
 * Go to column, a list with a box to type in above it: VS Code's focus ring
 * on the box, not the browser's in the system's accent, and one lit line at a
 * time, which Enter opens. The pointer and the arrow keys move the lit line,
 * and typing lights the first match again.
 */
test("Go to column lights the name Enter takes, under VS Code's focus ring", async ({
  front,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  await expect(box).toBeFocused();
  const ring = await focusRing(box);
  expect(ring.outline).toBe(ring.focus);
  expect(ring.width).toBe("1px");

  const options = panel.getByRole("option");
  await expect(options.first()).toContainText("order_id");
  expect(await background(options.first())).not.toBe(UNLIT);
  expect(await background(options.nth(1))).toBe(UNLIT);

  // The pointer moves the lit line: the first match is not lit beside it.
  await options.nth(1).hover();
  expect(await background(options.nth(1))).not.toBe(UNLIT);
  expect(await background(options.first())).toBe(UNLIT);

  // Down goes on from the lit line. A line the arrows reach wears the box's
  // ring, not the browser's orange, and becomes the lit line.
  await box.press("ArrowDown");
  await expect(options.nth(2)).toBeFocused();
  expect(await focusRing(options.nth(2))).toEqual(ring);
  expect(await background(options.nth(2))).not.toBe(UNLIT);
  expect(await background(options.nth(1))).toBe(UNLIT);
  await box.focus();

  await box.fill("pri");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("price");
  expect(await background(options.first())).not.toBe(UNLIT);
  await box.press("Enter");
  await expect(panel).toBeHidden();
});

/**
 * Enter in Go to column's box takes the name the pointer lit, so a click and
 * Enter take the same column.
 */
test("Go to column's Enter takes the name under the pointer", async ({
  clipboard,
  front,
  app,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const options = panel.getByRole("option");
  await expect(options.nth(1)).toContainText("customer");
  await options.nth(1).hover();
  await expect(box).toBeFocused();
  await box.press("Enter");
  await expect(panel).toBeHidden();
  // The column taken is selected: a copy is its values under its name.
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toMatch(/^customer\b/);
});

test("Go to column's names are walked with Down and Up, and Enter takes one", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const options = panel.getByRole("option");
  await expect(box).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(options.first()).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toBeFocused();
  await window.keyboard.press("ArrowUp");
  await window.keyboard.press("ArrowUp");
  await expect(box).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await window.keyboard.press("Enter");
  await expect(panel).toBeHidden();
});

/**
 * A column with no name is listed by its place in Go to column and in the
 * filter's `[` list, as tall as a named one, and two of them are told apart.
 */
test("a column with no name is listed by its place", async ({ window }) => {
  const { left, right } = await placeUnnamedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("button", { name: "Go to column" })).toBeVisible();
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

/**
 * Two `category` columns on the left and three on the right are three slots,
 * `#1` to `#3`, in both lists and in the bar (`sharedNamesListed`). The third
 * is only in the right file, and Go to column marks it so.
 */
test("columns that share a name have their number in both lists and in the bar", async ({
  window,
}) => {
  const { left, right } = await placeSharedNames(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "big", exact: true })).toBeVisible();
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  await expect(
    panel.getByRole("option", { name: /^category number 3,.*Only the right file has this column/ }),
  ).toBeVisible();
  await panel.getByRole("textbox", { name: "Column name" }).press("Escape");
  await sharedNamesListed(grid, 3);
});

/**
 * The filter's `[` list marks the slot only the right file has, with the mark
 * Go to column draws for it, and says so to a screen reader. The slots both
 * files have get no mark.
 */
test("the filter's [ list marks a column only one file has, as Go to column does", async ({
  window,
}) => {
  const { left, right } = await placeSharedNames(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "big", exact: true })).toBeVisible();
  const third = (list: Locator): Locator =>
    list.getByRole("option", { name: /^category number 3,.*Only the right file has this column/ });

  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const glyph = await third(panel).locator(".sidedmark").textContent();
  expect(glyph).toBeTruthy();
  await panel.getByRole("textbox", { name: "Column name" }).press("Escape");

  const filter = grid.getByRole("textbox", { name: "Filter" });
  const columns = grid.getByRole("listbox", { name: "Columns" });
  await filter.click();
  await filter.pressSequentially("[");
  await expect(third(columns).locator(".sidedmark")).toHaveText(glyph!);
  for (const n of [1, 2]) {
    const line = columns.getByRole("option", { name: new RegExp(`^category number ${n},`) });
    await expect(line).not.toHaveAccessibleName(/Only the/);
    await expect(line.locator(".sidedmark")).toHaveCount(0);
  }
  await filter.press("Escape");
});

/**
 * Both panes draw the same `#n` and tooltip for a slot, the third included,
 * which only the right file has (`sharedNamesHeaded`).
 */
test("the header of a column that shares a name shows its number and says it", async ({
  window,
}) => {
  const { left, right } = await placeSharedNames(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "big", exact: true })).toBeVisible();
  await sharedNamesHeaded(grid, 3, 2);
});

/**
 * The filter's `[` list does not move the grid: a lit column off the screen
 * has a mark at the edge of each pane, which names it (`edgeMarked`).
 */
test("the filter's [ list marks the edge for a lit column off the screen", async ({ window }) => {
  const { left, right } = await placeWideSharedNames(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "fruit", exact: true }).first()).toBeVisible();
  await edgeMarked(grid, 2);
});

/**
 * The vertical scroll bar and the rail under each side are drawn at rest on a
 * Mac too: all three use the tab's own scroll bar style (`scrollBarsAtRest`).
 */
test("the scroll bars use the tab's own style", async ({ window }) => {
  const { left, right } = await placeTallWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "c01 r0", exact: true }).first()).toBeVisible();
  await scrollBarsAtRest(grid, 2);
});

/**
 * The panes share one scroll, so both take one state: the header's edge is
 * firmer in both after a scroll down, the row numbers' edge in both after a
 * scroll right, and a scroll back takes each away (ADR-0112).
 */
test("both panes' header and row-number edges are firmer while cells are hidden behind them", async ({
  window,
}) => {
  const { left, right } = await placeTallWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "c01 r0", exact: true }).first()).toBeVisible();
  await edgesFirmWhileHidden(grid, 2);
});

/** A column name longer than any panel is wide. */
const LONG_NAME =
  "quarterly_revenue_adjusted_for_regional_currency_fluctuations_and_returns_net_of_discounts_and_shipping";

/**
 * Two files whose columns show each change mark: `price` changed, `qty` with no
 * difference, `old` only on the left, `new` only on the right, and a long name.
 */
async function compareMarked(window: Page): Promise<FrameLocator> {
  const left = join(WORKSPACE, "marks-left.csv");
  const right = join(WORKSPACE, "marks-right.csv");
  writeFileSync(left, `id,price,qty,old,${LONG_NAME}\n1,10,5,a,1\n2,20,6,b,2\n3,30,7,c,3\n`);
  writeFileSync(right, `id,price,qty,new,${LONG_NAME}\n1,11,5,x,1\n2,21,6,y,9\n3,30,7,z,8\n`);
  return compareFiles(window, left, right);
}

/**
 * Each line of Go to column shows its column's change marks, the same as its
 * header: the counts, `+` for a column only the right file has and `−` for one
 * only the left file has, and nothing for a column with no difference. The
 * line says them in words to a screen reader.
 */
test("Go to column shows each column's change marks, as its header does", async ({ window }) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });

  await expect(option("price")).toContainText("≠ 2");
  await expect(option("price")).toHaveAccessibleName(/2 rows differ in this column/);
  await expectNoChangeMarks(option("qty"));
  await expect(option("new")).toContainText("+");
  await expect(option("new")).toHaveAccessibleName(/Only the right file has this column/);
  await expect(option("old")).toContainText("−");
  await expect(option("old")).toHaveAccessibleName(/Only the left file has this column/);
  // The type is said beside the name.
  await expect(option("qty")).toHaveAccessibleName(/^qty, integer column$/);
  // The name says it all; no line has a tooltip.
  await expect(panel.locator("[title]")).toHaveCount(0);
});

/**
 * A comparison's Go to column shows the pin and the sort in force on each
 * column, as a viewer's does (`goToShowsPinAndSort`).
 */
test("Go to column shows each column's pin and sort, as its header does", async ({ window }) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  // `old` has nothing in force: `id` is the key, so its line shows the key glyph.
  await goToShowsPinAndSort(grid, (column) => header(grid, column), "price", "qty", "old");
});

/**
 * A comparison's Go to column shows each column's role in force with its
 * header's glyph, first in the role part: the key (faded while the engine
 * proposed it) and the skip glyph of an ignored column. A role only staged
 * shows nothing until it is applied. An ignored name is not struck through.
 * The line says the role in words.
 */
test("Go to column shows the key and the ignored columns, as their headers do", async ({
  window,
}) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  const glyphs = (place: Locator): Promise<string[]> =>
    place.locator("svg").evaluateAll((svgs) => svgs.map((svg) => svg.innerHTML));
  const opacity = (place: Locator): Promise<string> =>
    place.locator("svg").evaluate((svg) => getComputedStyle(svg).opacity);
  const key = roleToggle(grid, "Remove id from key");
  // The engine proposed `id`: unique and filled on both sides.
  await expect(header(grid, "id")).toHaveClass(/\bproposed\b/);
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const line = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  const open = async (): Promise<void> => {
    await grid.getByRole("button", { name: "Go to column" }).click();
    await expect(panel).toBeVisible();
  };
  const close = async (): Promise<void> => {
    await panel.press("Escape");
    await expect(panel).toBeHidden();
  };

  await open();
  expect(await glyphs(line("id")), "the header's key glyph").toEqual(await glyphs(key));
  await expect(line("id")).toHaveAccessibleName(/^id, integer column\. Proposed key$/);
  expect(await opacity(line("id")), "faded as the header fades it").toBe("0.6");
  expect(await glyphs(line("qty"))).toEqual([]);
  await close();

  // Staged and not applied: the header's toggle is lit, the line shows nothing.
  await header(grid, "qty").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore qty:/ }).click();
  const skip = roleToggle(grid, "Stop ignoring qty");
  await expect(skip).toBeVisible();
  await open();
  expect(await glyphs(line("qty")), "a staged role is not in force").toEqual([]);
  await expect(line("qty")).not.toHaveAccessibleName(/Ignored/);
  await close();

  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(grid.getByText(/staged\.$/)).toBeHidden();
  await expect(grid.getByText(/^Recomputing\./)).toBeHidden();
  await open();
  expect(await glyphs(line("qty")), "the header's skip glyph").toEqual(await glyphs(skip));
  await expect(line("qty")).toHaveAccessibleName(/^qty, integer column\. Ignored$/);
  const name = line("qty").locator(".gotoname");
  expect(await name.evaluate((part) => getComputedStyle(part).textDecorationLine)).toBe("none");
  // A role set by the user makes the key theirs, no longer proposed.
  await expect(line("id")).toHaveAccessibleName(/^id, integer column\. Key$/);
  expect(await opacity(line("id"))).toBe("1");
  await expect(panel.locator("[title]")).toHaveCount(0);
});

/**
 * `compareMarked`'s two files, and `lit`, which waits until the grid lights one
 * column (none for "") in the panes that have it, and leaves the headers and
 * cells of every other column of `among` (all of them by default) as they were
 * at rest. A column only one file has is lit on that side only.
 */
async function compareLighting(window: Page): Promise<{
  grid: FrameLocator;
  lit: (column: string, among?: string[]) => Promise<void>;
}> {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  const parts = (side: Side): Locator =>
    grid.locator(`.pane.${side} [data-testid="column-header"], .pane.${side} .row[data-at] .cell`);
  const has: Record<string, Side[]> = {
    id: ["left", "right"],
    price: ["left", "right"],
    qty: ["left", "right"],
    old: ["left"],
    new: ["right"],
  };
  // Each column's headers and cells in a pane, by the name its header says in
  // either pane: the looks of each, in order.
  const shadows = (side: Side): Promise<Record<string, string[]>> =>
    parts(side).evaluateAll((cells) => {
      const byColumn: Record<string, string[]> = {};
      for (const cell of cells) {
        const key = (cell as HTMLElement).dataset.key ?? "";
        const names = document.querySelectorAll(
          `.headers .cell[data-key="${CSS.escape(key)}"] .name`,
        );
        const column = [...names].map((name) => name.textContent ?? "").find(Boolean) ?? "";
        (byColumn[column] ??= []).push(getComputedStyle(cell).boxShadow);
      }
      return byColumn;
    });
  // The pointer away from the cells, whose shade under it is not the light.
  const away = (): Promise<void> => grid.getByRole("button", { name: "Go to column" }).hover();
  await away();
  const rest = { left: await shadows("left"), right: await shadows("right") };
  const lit = async (column: string, among = Object.keys(has)): Promise<void> => {
    await away();
    for (const side of ["left", "right"] as const) {
      const looks = (byColumn: Record<string, string[]>, lighting: boolean) =>
        among.map((key) =>
          (byColumn[key] ?? []).map((marks, at) =>
            key === column &&
            has[key]?.includes(side) &&
            (!lighting || marks !== rest[side][key][at])
              ? "lit"
              : marks,
          ),
        );
      await expect
        .poll(async () => looks(await shadows(side), true))
        .toEqual(looks(rest[side], false));
    }
  };
  return { grid, lit };
}

/**
 * The line lit in Go to column lights its column in both panes, and a column
 * only one file has on that file's side. Closing the list takes the light away.
 */
test("Go to column's lit line lights its column in both panes", async ({ window }) => {
  const { grid, lit } = await compareLighting(window);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  await lit("id");
  await option("price").hover();
  await lit("price");
  await panel.getByRole("textbox", { name: "Column name" }).press("ArrowDown");
  await lit("qty");
  await option("old").hover();
  await lit("old");
  await option("new").hover();
  await lit("new");
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await lit("");
});

/**
 * A hidden column has no place in either pane to light: its line in Go to
 * column lights nothing and does not bring it back. Enter still brings it
 * back, as in a viewer (`hiddenLineLightsNothing`).
 */
test("Go to column's lit line for a hidden column lights nothing", async ({ window }) => {
  const { grid, lit } = await compareLighting(window);
  const qty = grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText("qty", { exact: true }) });
  await hiddenLineLightsNothing(grid, "qty", qty, () => lit("", ["id", "price", "old", "new"]));
});

/**
 * Go to column scrolls both panes to a lit column that is off the screen, and
 * puts them back if the user leaves without choosing, as in a viewer
 * (`goToScrollsToLit`).
 */
test("Go to column scrolls both panes to a lit column off the screen", async ({ window }) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(
    grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true }).first(),
  ).toBeVisible();
  await goToScrollsToLit(grid);
});

/**
 * The line lit in the filter's `[` list lights its column in both panes, as
 * Go to column does. Closing the list takes the light away.
 */
test("the filter's [ list lights the lit line's column in both panes", async ({ window }) => {
  const { grid, lit } = await compareLighting(window);
  const filter = grid.getByRole("textbox", { name: "Filter" });
  const columns = grid.getByRole("listbox", { name: "Columns" });
  await filter.click();
  await filter.pressSequentially("[");
  await lit("id");
  await filter.press("ArrowDown");
  await lit("price");
  await columns.getByRole("option", { name: /^new\b/ }).hover();
  await lit("new");
  await expect(filter).toBeFocused();
  await filter.press("Escape");
  await expect(columns).toBeHidden();
  await lit("");
});

/**
 * A long name ends in `…` and gives way, so its count stays whole; the
 * tooltip has the full name. The panel fits its widest line up to 640px, and
 * keeps that width while the user types.
 */
test("Go to column cuts a long name, not its count, and keeps its width", async ({ window }) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const line = panel.getByRole("option", { name: new RegExp(`^${LONG_NAME}`) });
  await expect(line).toContainText("≠ 2");
  await expect(line).not.toHaveAttribute("title");
  const drawn = await line.evaluate((hit) => {
    const name = hit.querySelector<HTMLElement>(".gotoname .spelled")!;
    const count = [...hit.querySelectorAll<HTMLElement>("span")].find((span) =>
      span.textContent?.startsWith("≠"),
    )!;
    return {
      cut: name.scrollWidth > name.clientWidth,
      count: count.getBoundingClientRect().right,
      line: hit.getBoundingClientRect().right,
      countWhole: count.scrollWidth <= count.clientWidth,
    };
  });
  expect(drawn.cut, "the long name is cut").toBe(true);
  expect(drawn.countWhole, "the count is whole").toBe(true);
  expect(drawn.count).toBeLessThanOrEqual(drawn.line);

  const width = (await panel.boundingBox())!.width;
  expect(width).toBeGreaterThanOrEqual(320);
  expect(width).toBeLessThanOrEqual(640);
  await panel.getByRole("textbox", { name: "Column name" }).fill("qt");
  await expect(panel.getByRole("option")).toHaveCount(1);
  expect((await panel.boundingBox())!.width).toBe(width);
});

/**
 * Go to column says a column's two types, left / right, where the files type
 * it differently: the same pair as the header's type mark. A column with one
 * type on both sides shows one word, and a column only one file has shows
 * that file's type.
 */
test("Go to column shows both types of a column the files type differently", async ({ window }) => {
  const left = join(WORKSPACE, "goto-types-left.csv");
  const right = join(WORKSPACE, "goto-types-right.csv");
  writeFileSync(left, "id,price,qty\n1,10,5\n2,20,6\n");
  writeFileSync(right, "id,price,qty,note\n1,abc,5,x\n2,20,6,y\n");
  const grid = await compareFiles(window, left, right);
  await expect(header(grid, "price").locator(".typesdiffer")).toHaveCount(1);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });

  await expect(option("price")).toHaveText(/^price\s*int \/ text\b/, { useInnerText: true });
  await expect(option("price")).toHaveAccessibleName(
    /^price, integer on the left, text on the right\b/,
  );
  await expect(option("qty")).toHaveText(/^qty\s*int$/, { useInnerText: true });
  await expect(option("note")).toHaveAccessibleName(/^note, text column\b/);
  await expect(option("note")).toContainText("+");
});

/** A tab 360px wide or less drops the type from Go to column and keeps the marks. */
test("Go to column in a narrow tab hides the type and keeps the marks", async ({ app, window }) => {
  await resize(app, window, 400);
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  const tab = await grid.locator("body").evaluate((body) => body.clientWidth);
  expect(tab, "the tab is narrow").toBeLessThanOrEqual(360);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });

  await expect(option("price")).toHaveText(/^price\s*≠ 2$/, { useInnerText: true });
  await expect(option("new")).toHaveText(/^new\s*≠ 3\s*\+$/, { useInnerText: true });
  // The marks are on the tab, not past its right edge.
  const right = await option("price").evaluate(
    (hit) => hit.querySelector(".gotostatus")!.getBoundingClientRect().right,
  );
  expect(right).toBeLessThanOrEqual(tab);
  // The words still say the type.
  await expect(option("qty")).toHaveAccessibleName(/^qty, integer column$/);
});

/**
 * A comparison that opens again while Go to column is open (here, its sides
 * swapped) draws the list again with the new marks, and keeps the typed text
 * and the lit line.
 */
test("Go to column draws new marks while it is open, and keeps what was typed", async ({
  front,
  window,
}) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  await box.fill("e");
  const options = panel.getByRole("option");
  const line = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  await expect(line("new")).toContainText("+");
  await line("new").hover();
  await expect(line("new")).toHaveAttribute("aria-selected", "true");

  await runCommand(window, "Captain Grid: Swap Sides");
  await expect(line("new")).toContainText("−");
  await expect(line("new")).toHaveAccessibleName(/Only the left file has this column/);
  await expect(panel).toBeVisible();
  await expect(box).toHaveValue("e");
  await expect(line("new")).toHaveAttribute("aria-selected", "true");
  await expect(options.and(panel.locator("[aria-selected=true]"))).toHaveCount(1);
});

/**
 * Down from the box starts at the line the pointer lit, not at the first line:
 * the arrows and the pointer move the same lit line.
 */
test("Go to column's Down goes on from the line the pointer lit", async ({ front, window }) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const options = panel.getByRole("option");
  await options.nth(3).hover();
  await expect(options.nth(3)).toHaveAttribute("aria-selected", "true");
  await expect(box).toBeFocused();
  await box.press("ArrowDown");
  await expect(options.nth(4)).toBeFocused();
  await expect(options.nth(4)).toHaveAttribute("aria-selected", "true");
  await expect(panel.locator("[aria-selected=true]")).toHaveCount(1);
});

/**
 * A column a file could not read (ADR-0042) says *not compared* in Go to
 * column, as its header does, and why in words.
 */
test("Go to column says not compared for a column a file could not read", async ({ window }) => {
  const left = join(WORKSPACE, "goto-unread-left.parquet");
  const right = join(WORKSPACE, "goto-unread-right.parquet");
  const specimen = join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet");
  copyFileSync(specimen, left);
  copyFileSync(specimen, right);
  const grid = await compareFiles(window, left, right);
  await expect(header(grid, "blobs")).toContainText("not compared");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  await expect(option("blobs")).toContainText("not compared");
  await expect(option("blobs")).toHaveAccessibleName(/Not compared: in both files, it holds bytes/);
  await expect(option("amount")).not.toContainText("not compared");
});

/** A background with nothing drawn in it, as `getComputedStyle` says it. */
const UNLIT = "rgba(0, 0, 0, 0)";

/** The background `target` is drawn on. */
function background(target: Locator): Promise<string> {
  return target.evaluate((element) => getComputedStyle(element).backgroundColor);
}

/**
 * Two workbooks compared in a *New Comparison*, the corpus pair
 * `fixture` written out as them, and the tab it opens.
 */
async function compare(window: Page, fixture: string): Promise<FrameLocator> {
  const { left, right } = await placePair(window, fixture);
  return compareFiles(window, left, right);
}

/**
 * Where the [[collapsed run]]s are: the grid, not the bar, whose status
 * switches are named the same way (*2 unchanged rows*).
 */
function runs(grid: FrameLocator): Locator {
  return grid.getByTestId("grid-scroll");
}

/**
 * `left` and `right` typed into a *New Comparison*, and the tab it opens. The
 * pointer leaves the editor's tab: its VS Code hover covers the status
 * switches, which stand in one row under it.
 */
async function compareFiles(window: Page, left: string, right: string): Promise<FrameLocator> {
  await runCommand(window, "Captain Grid: New Comparison");
  const grid = activeWebview(window);
  await pointSide(grid, "Left", left);
  await pointSide(grid, "Right", right);
  await leaveEditorTab(window);
  return grid;
}

/**
 * Make `to` the key in place of `from`, from their headers: `to` from its ⋮,
 * where a role not in force is offered, and `from` from the key toggle lit on
 * its header. Staged, and so said over the grid.
 */
async function rekey(grid: FrameLocator, from: string, to: string): Promise<void> {
  await header(grid, to).getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: `Add ${to} to key` }).click();
  await roleToggle(grid, `Remove ${from} from key`).click();
  await expect(grid.getByText(STAGED)).toBeVisible();
}

/** The left pane's header of `column`: the right pane has one too. */
function header(grid: FrameLocator, column: string): Locator {
  return grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText(column, { exact: true }) })
    .first();
}

/** A role toggle lit on a header, by what pressing it does; the left pane's. */
function roleToggle(grid: FrameLocator, name: string): Locator {
  return grid.getByRole("button", { name, exact: true }).first();
}

/**
 * Widen the window, if it has to be, until the left pane has room for `column`
 * whole beside its row numbers: a column wider than its pane can never be
 * wholly on screen, so the cursor shows its left edge and stops there.
 *
 * At `WIDTH` the explorer keeps the width the profile left it and the editor
 * gets what remains, which on a fresh profile is its least. Windows draws the
 * columns wider than macOS, and there `price` is wider than that least; where
 * it fits, as on macOS, the window is left as it is.
 */
async function roomFor(
  app: ElectronApplication,
  window: Page,
  grid: FrameLocator,
  column: string,
): Promise<void> {
  // The clipping box's width: from the first column's left edge, at no offset
  // yet, to the divider, which stands at the pane's right edge.
  const room = async (): Promise<number> =>
    (await box(grid.getByTestId("pane-divider").first())).x -
    (await box(grid.getByTestId("column-header").first())).x;
  const needs = (await box(header(grid, column))).width;
  const short = needs - (await room());
  if (short <= 0) {
    return;
  }
  // The two panes share the editor evenly, so each takes half of what it
  // grows; 4 pixels more than that, so the column is not left a fraction of a
  // pixel short, and still too few to bring the column beside it into view.
  const wide = await window.evaluate(() => innerWidth);
  await resize(app, window, wide + 2 * (short + 4));
  await expect.poll(room, `${column} has room in a pane`).toBeGreaterThanOrEqual(needs);
}

/**
 * The row holding `value` is marked `status`, as its row header says it: the
 * header is in the row-number column and not in the row's cells, so it is the
 * row's when the two stand at the same height.
 */
async function rowIs(grid: FrameLocator, value: string, status: string): Promise<void> {
  await expect(async () => {
    // A cell's, and not a count in the bar that reads the same.
    const cell = grid.locator(".pane .row .cell").getByText(value, { exact: true });
    const row = await box(cell.first());
    const marks = await grid.getByRole("rowheader", { name: new RegExp(`(^|, )${status}$`) }).all();
    const heights = await Promise.all(marks.map(async (mark) => (await box(mark)).y));
    expect(heights.some((y) => Math.abs(y - row.y) <= 1)).toBe(true);
  }, `${value}'s row is ${status}`).toPass({ timeout: 10_000 * PACE });
}

/**
 * A key pressed at a hand's pace rather than Playwright's.
 *
 * Two presses sent back to back, well under a millisecond apart, can reach the
 * extension in the other order: Shift+Alt+F5 then Alt+F5 arrived as *next*,
 * then *previous*, every time, and 30ms apart they arrived in order. A held key
 * repeats about that fast, so 100ms is still quicker than a person presses.
 */
async function press(window: Page, key: string): Promise<void> {
  await window.keyboard.press(key);
  await window.waitForTimeout(100);
}

/**
 * The cursor's outline is on `landing`'s row, and the panes have been slid
 * sideways to show its column: each of the row's cells named is wholly on
 * screen, and under that column's header.
 *
 * The outline is drawn over the panes rather than inside a row, so it is on a
 * row when the two stand at the same height.
 */
async function landedOn(grid: FrameLocator, landing: Landing): Promise<void> {
  const cursor = grid.getByTestId("difference-cursor");
  const find = (value: string): Locator => grid.getByText(value, { exact: true }).first();
  const cells = [landing.left, landing.right].filter((value) => value !== undefined);
  await expect(async () => {
    const outline = await box(cursor);
    for (const value of [landing.row, ...cells]) {
      expect(Math.abs((await box(find(value))).y - outline.y)).toBeLessThanOrEqual(1);
    }
  }, `the cursor is on ${landing.row}`).toPass({ timeout: 10_000 * PACE });

  const headers = grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText(landing.column, { exact: true }) });
  for (const value of cells) {
    await expect(find(value), `${value} is on screen`).toBeInViewport({ ratio: 1 });
    const cell = await box(find(value));
    const middle = cell.x + cell.width / 2;
    const under = [];
    for (const header of await headers.all()) {
      const { x, width } = await box(header);
      under.push(x <= middle && middle <= x + width);
    }
    expect(under, `${value} is under ${landing.column}`).toContain(true);
  }
}

/**
 * Where a pointer takes `segment` of the pane divider, inside its box: near its
 * top, at its middle. The path row's segment is *Swap Sides* (ADR-0070), and
 * does not drag.
 */
function grip(segment: Box): { x: number; y: number } {
  return { x: segment.width / 2, y: 2 };
}

/**
 * `segment` dragged `by` pixels sideways with the mouse, from its `grip`;
 * where the pointer was let go.
 */
async function drag(window: Page, segment: Locator, by: number): Promise<number> {
  const from = await box(segment);
  const at = grip(from);
  const x = from.x + at.x;
  const y = from.y + at.y;
  await window.mouse.move(x, y);
  await window.mouse.down();
  await window.mouse.move(x + by, y, { steps: 8 });
  await window.mouse.up();
  return x + by;
}

/** `segment` double-clicked at its `grip`, which returns the split to even. */
async function even(segment: Locator): Promise<void> {
  await segment.dblclick({ position: grip(await box(segment)) });
}

/**
 * The row numbers drawn level with `at`, left to right: one a pane, and blank
 * where that pane's file has no such row.
 */
async function numbersBeside(grid: FrameLocator, at: Locator): Promise<string[]> {
  const row = await box(at);
  const level: Array<{ x: number; text: string }> = [];
  for (const number of await grid.getByRole("rowheader").all()) {
    const held = await number.boundingBox();
    if (held && Math.abs(held.y - row.y) <= 1) {
      level.push({ x: held.x, text: (await number.innerText()).trim() });
    }
  }
  return level.sort((one, other) => one.x - other.x).map(({ text }) => text);
}

/** The row holding `value` is numbered `numbers` in the left pane and the right. */
async function numbersAre(grid: FrameLocator, value: string, numbers: string[]): Promise<void> {
  await expect(
    async () => {
      const cell = grid.getByText(value, { exact: true }).first();
      expect(await numbersBeside(grid, cell)).toEqual(numbers);
    },
    `${value} is numbered ${numbers.join(" and ")}`,
  ).toPass({ timeout: 10_000 * PACE });
}

/**
 * The marks laid over a cell: a selection's edges and tint, or the pointer's
 * shade. Not the band across the active cell's row (ADR-0112), which marks the
 * row and not the cells selected.
 */
function marks(cell: Locator): Promise<string> {
  return cell.evaluate(withoutRowBand);
}

/** Where an element is on screen. */
type Box = { x: number; y: number; width: number; height: number };

/** Where an element is on screen, which it must be. */
async function box(locator: Locator): Promise<Box> {
  const at = await locator.boundingBox();
  if (!at) {
    throw new Error(`${locator} is not on screen`);
  }
  return at;
}

/**
 * A comparison of two files, and a new comparison still choosing its files,
 * come back after the window reloads (ADR-0063): the pair compared again, the
 * new one empty.
 */
test("a comparison comes back after the window reloads", async ({ window }) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  await counted(await compareFiles(window, left, right), COUNTS);
  // The pair first: with two tabs still choosing, the second's paths can go
  // to the first while it opens. And the palette from the pair's tab: a tab
  // still choosing keeps F1.
  await runCommand(window, "Captain Grid: New Comparison");
  await expect(activeWebview(window).getByText(/^Choose a file for each side/)).toBeVisible();
  const pair = `${basename(left)} ↔ ${basename(right)}`;
  await window.getByRole("tab", { name: pair, exact: true }).click();
  await counted(activeWebview(window), COUNTS);

  await runCommand(window, "Developer: Reload Window");

  const fresh = window.getByRole("tab", { name: "New Comparison", exact: true });
  await fresh.click();
  const chooser = activeWebview(window);
  await expect(chooser.getByRole("combobox", { name: "Left file path", exact: true })).toHaveValue(
    "",
  );
  await expect(chooser.getByRole("combobox", { name: "Right file path", exact: true })).toHaveValue(
    "",
  );
  await window.getByRole("tab", { name: pair, exact: true }).click();
  await counted(activeWebview(window), COUNTS);
});

/**
 * A tab whose sides were exchanged comes back in the exchanged order after the
 * window reloads (ADR-0067, ADR-0063): the order is the tab's, so the restore
 * record is sent again when the exchange lands.
 */
test("an exchanged comparison comes back in the exchanged order after the window reloads", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  const exchangedCounts = { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added };
  await swapSides(grid).click();
  await counted(grid, exchangedCounts);
  const pair = `${basename(right)} ↔ ${basename(left)}`;
  await expect(window.getByRole("tab", { name: pair, exact: true })).toBeVisible();

  await runCommand(window, "Developer: Reload Window");

  await window.getByRole("tab", { name: pair, exact: true }).click();
  const back = activeWebview(window);
  await counted(back, exchangedCounts);
  await expect(back.getByRole("combobox", { name: "Left file path", exact: true })).toHaveAttribute(
    "title",
    new RegExp(`${basename(right)}$`),
  );
});

/**
 * A `/compare` link with a `key` and a `sheet`, as `captain-grid compare
 * --key name --sheet customers` sends (ADR-0066): the comparison opens on that
 * sheet of each workbook, with that key, and its reply says the key was
 * chosen. A key column the files do not have is a `key_not_found` reply that
 * names it, and a sheet they do not have is the engine's `sheet_not_found`. The viewer's spec of a link's sheet holds the other side to parity.
 */
test("a link's key and sheet open the comparison on them, and the reply says the key was chosen", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = join(WORKSPACE, await placeSheets(window, "agent-left.xlsx", TABLES));
  const right = join(WORKSPACE, await placeSheets(window, "agent-right.xlsx", TABLES));
  const id = randomUUID();

  await openLink(window, "compare", { left, right, key: "name", sheet: "customers", reply: id });

  const grid = activeWebview(window);
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await lit(grid, "Left", "customers");
  await lit(grid, "Right", "customers");
  await expect(roleToggle(grid, "Remove name from key")).toBeVisible();
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toMatchObject({
      kind: "comparison",
      link: expect.stringContaining("&key=name&sheet=customers"),
      key: { columns: ["name"], origin: "chosen" },
    });

  const missing = randomUUID();
  await openLink(window, "compare", { left, right, key: "region", reply: missing });
  await expect
    .poll(() => linkReply(missing), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      error: {
        code: "key_not_found",
        message: expect.stringContaining("The key column region is not in both agent-left.xlsx"),
      },
    });

  const noSheet = randomUUID();
  await openLink(window, "compare", { left, right, sheet: "suppliers", reply: noSheet });
  await expect
    .poll(() => linkReply(noSheet), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      error: {
        code: "sheet_not_found",
        message: "agent-left.xlsx has no sheet called suppliers. It has orders, customers.",
      },
    });
});

/**
 * A `/compare` link with a whole `profile`, as Reopen sends (ADR-0081): the
 * comparison opens with the two columns the profile ignores set to ignored,
 * and as a person's choice, so the engine proposes no key over it (ADR-0013)
 * though `id` would be its proposal. The viewer's spec of a link's filter
 * holds the other side to parity.
 */
test("a link's profile opens the comparison with its ignored columns and no key proposed", async ({
  window,
}) => {
  const left = join(WORKSPACE, "linked-profile-left.csv");
  const right = join(WORKSPACE, "linked-profile-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,region\n1,anne,east\n2,rob,west\n");
  const source = { sheet: null, delimiter: null, encoding: null, header_row: 0 };
  const profile = {
    key: [],
    ignored: ["name", "region"],
    rules: {},
    epsilon: 0,
    spine: "left",
    origin: "chosen",
    left: source,
    right: source,
  };
  const id = randomUUID();

  await openLink(window, "compare", { left, right, profile: JSON.stringify(profile), reply: id });

  const grid = activeWebview(window);
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await expect(
    grid.getByText("Differing only in columns set to ignored: name in 2 rows, region in 2 rows."),
  ).toBeVisible();
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toMatchObject({
      kind: "comparison",
      link: expect.stringContaining("&profile="),
      key: { columns: [], origin: "chosen" },
    });
});

test.describe("on a French Mac", () => {
  test.use({ lang: "fr-FR" });

  /**
   * The tab writes every count and row number one way. The window's own locale
   * would write `1 498`, but a run of unchanged rows and a row's number read as
   * the viewer's do (`numeral.ts`).
   */
  test("the comparison writes its counts and row numbers as 1,501", async ({ window }) => {
    const [left, right] = ["french-long-left.csv", "french-long-right.csv"];
    writeFileSync(join(WORKSPACE, left), longCsv(1500));
    // The first and the last row changed, and the 1,498 between them not.
    writeFileSync(
      join(WORKSPACE, right),
      longCsv(1500, (id) => (id === 1 || id === 1500 ? `w${id}` : `v${id}`)),
    );
    await runCommand(window, "Refresh Explorer");
    const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
    await differencesOnly(grid);
    // The window's own way, which the tab does not take.
    expect(await grid.locator("body").evaluate(() => (1501).toLocaleString())).not.toBe("1,501");

    await expect(
      runs(grid).getByRole("button", { name: "1,498 unchanged rows", exact: true }).first(),
    ).toBeVisible();
    // The last row's number, on each side.
    await expect(grid.locator(".rownumber").getByText("1,501", { exact: true })).toHaveCount(2);
  });
});

/**
 * A side that cannot be opened stands the same card as a viewer's, in its own
 * pane: its edge even all round, and the error icon before its headline.
 */
test("a comparison's side that cannot be opened stands an error card with its icon", async ({
  window,
}) => {
  const left = join(WORKSPACE, "damaged-left.xlsx");
  const right = join(WORKSPACE, "damaged-right.csv");
  writeFileSync(left, "this is not a workbook");
  writeFileSync(right, "id,name\n1,ann\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expectUnopenedCard(grid, "damaged-left.xlsx is damaged");
    await expect(grid.getByRole("alert").getByText("Left file", { exact: true })).toBeVisible();
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * A thumb dragged far down a long comparison: the rows where it stops show
 * their values on each side, though no window of them was read before.
 */
test("a jump far down a long comparison shows the values of the rows it lands on", async ({
  window,
}) => {
  const left = "long-left.csv";
  const right = "long-right.csv";
  writeFileSync(join(WORKSPACE, left), longCsv(50_000));
  writeFileSync(
    join(WORKSPACE, right),
    longCsv(50_000, (id) => `w${id}`),
  );
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "w1", exact: true })).toBeVisible();

  await grid.getByTestId("grid-scroll").evaluate((scroll) => {
    scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) * 0.8;
  });

  await expect(
    grid.getByRole("gridcell", { name: /^v(3[6-9]|4[0-4])\d{3}$/ }).first(),
  ).toBeVisible();
  await expect(
    grid.getByRole("gridcell", { name: /^w(3[6-9]|4[0-4])\d{3}$/ }).first(),
  ).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "w1", exact: true })).toHaveCount(0);
  await expect(
    grid.getByRole("grid", { name: `Right: ${right}, 50,000 rows, 2 columns` }),
  ).toBeVisible();
});

/**
 * One Tab goes from the left grid to the right grid, with the active cell on
 * the same row and column, and Shift+Tab goes back. Shift+Tab from the left
 * grid reaches the bar, and Tab from the right grid goes back to the Filter
 * box (ADR-0089).
 */
test("Tab goes from the left grid to the right grid, and Shift+Tab back", async ({ window }) => {
  const left = join(WORKSPACE, "tabs-left.csv");
  const right = join(WORKSPACE, "tabs-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bobby\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "bobby", exact: true })).toBeVisible();

  await tabIntoGrid(window, grid, 0);
  await window.keyboard.press("ArrowDown");
  await window.keyboard.press("ArrowRight");
  await expect.poll(() => pointedAt(grid, 0)).toBe("bob");
  await window.keyboard.press("Tab");
  await expect(grid.getByRole("grid").nth(1)).toBeFocused();
  await expect.poll(() => pointedAt(grid, 1)).toBe("bobby");
  await window.keyboard.press("Shift+Tab");
  await expect(grid.getByRole("grid").nth(0)).toBeFocused();
  await expect.poll(() => pointedAt(grid, 0)).toBe("bob");

  await expectStopsAroundGrid(window, grid, 2);
  await expectPicklistKeepsShiftTab(window, grid);
});

/** Tab goes round inside the tab also when the files have no rows (ADR-0089). */
test("Tab goes round inside the tab on files with no rows", async ({ window }) => {
  const left = join(WORKSPACE, "tabs-empty-left.csv");
  const right = join(WORKSPACE, "tabs-empty-right.csv");
  writeFileSync(left, "id,name\n");
  writeFileSync(right, "id,name\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("grid", { name: /^Right: / })).toBeVisible();
  await expectStopsAroundGrid(window, grid, 2, { rows: false });
});

/**
 * Alt+Down on a pane's grid opens the ⋮ menu of the active cell's column, as in
 * a viewer (parity); Escape gives the focus back to that grid. No ⋮ is a Tab
 * stop, and a click on one still opens its menu.
 */
test("Alt+Down opens the active cell's column menu, and no ⋮ is a Tab stop", async ({ window }) => {
  const left = join(WORKSPACE, "alt-left.csv");
  const right = join(WORKSPACE, "alt-right.csv");
  writeFileSync(left, "id,name,amount\n1,ann,5\n2,bob,6\n");
  writeFileSync(right, "id,name,amount\n1,ann,5\n2,bob,7\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "7", exact: true })).toBeVisible();
  const menu = grid.getByRole("menu");

  // The ⋮ tooltip names the key that opens the same menu, in each pane.
  const key = process.platform === "darwin" ? "⌥↓" : "Alt+Down";
  const more = grid.getByRole("button", { name: "⋮" });
  expect(await more.count()).toBeGreaterThan(0);
  for (let at = 0; at < (await more.count()); at++) {
    await expect(more.nth(at)).toHaveAttribute(
      "title",
      new RegExp(`^Key, skip, pin, sort or hide .+ \\(${key.replace("+", "\\+")}\\)$`),
    );
  }

  await tabIntoGrid(window, grid, 0);
  // The Tab made the first cell seen the active cell.
  await window.keyboard.press("Alt+ArrowDown");
  await expect(menu).toHaveCount(1);
  await expect(grid.locator("[role=menuitem]:focus")).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(grid.getByRole("grid").nth(0)).toBeFocused();

  // Neither an active cell nor a selected column: the key does nothing.
  await window.keyboard.press("Escape");
  await window.keyboard.press("Alt+ArrowDown");
  await expect(menu).toHaveCount(0);

  // A selected column and no active cell.
  const header = grid.getByTestId("column-header").getByText("name", { exact: true }).first();
  await header.click();
  await window.keyboard.press("Alt+ArrowDown");
  await expect(menu).toHaveCount(1);
  await window.keyboard.press("Escape");
  await expect(grid.getByRole("grid").nth(0)).toBeFocused();

  // The same column taken out of the selection: no column is selected now.
  await header.click({ modifiers: ["ControlOrMeta"] });
  await expect(grid.getByRole("grid").nth(0)).toBeFocused();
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
 * The focus comes back to the right grid, with its active cell, when the user
 * leaves the tab and comes back. A ⋮ menu closes, and its grid gets the focus.
 * The help panel stays open, and gets the focus. As in a viewer (parity).
 */
test("the focus comes back to the right grid, from a column menu, and to the help panel", async ({
  window,
}) => {
  const left = join(WORKSPACE, "back-left.csv");
  const right = join(WORKSPACE, "back-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bobby\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "bobby", exact: true })).toBeVisible();

  await tabIntoGrid(window, grid, 1);
  await expectFocusComesBackToGridMenuAndHelp(window, grid, 1);
});

/**
 * Shift+F10 with a selected header opens the header's menu, and with nothing
 * selected asks for no Captain Grid menu. A mouse right-click on the grid where
 * no cell is stays as it was. As in a viewer (parity).
 */
test("Shift+F10 follows the selection, and a right-click off the cells is not a menu key", async ({
  window,
}) => {
  const left = join(WORKSPACE, "follow-left.csv");
  const right = join(WORKSPACE, "follow-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,bobby\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "bobby", exact: true })).toBeVisible();

  await menuKeysFollowSelection(window, grid, "name");
});

/**
 * While a comparison is in front, VS Code's status bar shows its [[engine
 * memory]], as a viewer's (ADR-0098).
 */
test("a comparison shows its engine memory in the status bar", async ({ window }) => {
  const { left, right } = await placeWrappedTextPair(window);
  await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY);
});

/**
 * With `captainGrid.showEngineMemory` off, the engine memory is not in the
 * status bar. On again, it comes back for the tab in front without a reload,
 * as a viewer's (ADR-0098).
 */
test("the setting hides a comparison's engine memory, and shows it again", async ({ window }) => {
  const { left, right } = await placeWrappedTextPair(window);
  await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY);
  try {
    userSettings({ "captainGrid.showEngineMemory": false });
    await expect(engineMemoryItem(window)).toHaveCount(0, { timeout: 10_000 * PACE });
  } finally {
    userSettings();
  }
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY, { timeout: 10_000 * PACE });
});

/**
 * In each pane of a comparison, and on each side of the Columns page, each
 * column type has its glyph before its type word, as in a viewer (parity).
 */
test("a comparison draws a glyph before each column's type word, in each pane and on the Columns page", async ({
  window,
}) => {
  const left = await placeTyped(window, "each-type-left.parquet", EACH_TYPE_FRAME);
  const right = await placeTyped(window, "each-type-right.parquet", EACH_TYPE_FRAME);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  for (const side of ["left", "right"] as const) {
    await expect(paneHeader(grid, "nested", side)).toBeVisible();
    expectEachTypeShape(
      await typeGlyphShapes(
        EACH_TYPE_COLUMNS.map((column) => paneHeader(grid, column, side).locator(".statsword")),
      ),
    );
  }

  await pickPage(window, grid, "Columns");
  for (const name of ["Left file's column stats", "Right file's column stats"]) {
    const table = statsTable(grid, name);
    expectEachTypeShape(
      await typeGlyphShapes(
        EACH_TYPE_COLUMNS.map((column) =>
          statsTableRow(grid, table, column).locator(".statstypeword"),
        ),
      ),
    );
  }
});

/**
 * The empty filter box says the longest form of its words that fits whole, and
 * never a cut one: at 720px, where *Filter rows* does not fit, it says *Filter*
 * at rest, right after the tab opens, with no resize. With the focus there it
 * says *Filter rows*, not *in both files* cut. With the focus, the groups leave
 * the bar for the box (ADR-0092), so even at the narrowest tab VS Code allows,
 * the box has room for *Filter rows*: it does not drop to *Filter* with the
 * focus, and no test checks that. At 1,110px it says *Filter rows* at rest.
 * Its accessible name stays *Filter* at each width.
 * `viewer.spec.ts` checks the viewer's box (parity).
 */
test("a comparison's empty filter box never cuts its words, at rest and with the focus", async ({
  app,
  window,
}) => {
  await resize(app, window, 720);
  const { filterBox } = await compareFiltered(window);
  await expect(filterBox).toHaveAttribute("placeholder", "Filter");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await filterBox.focus();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
  await filterBox.blur();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter");
  await resize(app, window, 1110);
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await resize(app, window, ROOMY_BAR);
  await filterBox.focus();
  await expect(filterBox).toHaveAttribute(
    "placeholder",
    /^Filter rows in both files(, as \[qty\] > 10)?$/,
  );
  await expect(filterBox).toHaveAccessibleName("Filter");
});
