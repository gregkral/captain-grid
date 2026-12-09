/** The comparison's UI tests: the keyboard, the focus, the selection, copy and the value peek. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { UNEVEN_BLOCK } from "./files.ts";
import {
  activeWebview,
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
  differencesOnly,
  chooseOnGrid,
  counted,
  expect,
  literal,
  menuItems,
  openGridMenu,
  openLink,
  runCommand,
  hasFocusRing,
  viewLit,
  expectSelectionInMarkColour,
  expectPairedHeaders,
  expectPairedHeaderInHighContrast,
  bandShows,
  test,
  WORKSPACE,
  explorerMenu,
} from "./vscode.ts";
import {
  COUNTS,
  DIFFERENCES,
  FIRST,
  SLOW_ROWS,
  numberBeside,
  compare,
  runs,
  compareFiles,
  header,
  rowIs,
  press,
  landedOn,
  marks,
  box,
} from "./comparison-shared.ts";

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
 * the same way (`viewer-keyboard.spec.ts`).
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
      new RegExp(`^Key, skip, pin, sort or hide .+ \\(${literal(key)}\\)$`),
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
