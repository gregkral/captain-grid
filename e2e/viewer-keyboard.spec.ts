/** The viewer's UI tests: the keyboard, the focus, the selection, copy and the value peek. */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import {
  FRUIT_PARQUET,
  place,
  placeSheets,
  placeWrappedTextPair,
  SHARED_ROWS_CSV,
  WRAPPED_SEVEN,
  WRAPPED_WIDE,
} from "./files.ts";
import {
  activeWebview,
  clearOpenSelection,
  pointedAt,
  tabIntoGrid,
  expectStopsAroundGrid,
  expectFirstKeyStarts,
  expectOpensOnNoCell,
  expectFirstSeenPinnedAndScrolled,
  expectRingOnlyOnKeyboardFocus,
  expectNoRingWhereEscapeGivesFocus,
  expectPicklistKeepsShiftTab,
  expectFocusComesBack,
  menuKeysOpenCellMenu,
  menuKeysFollowSelection,
  expectFocusComesBackToGridMenuAndHelp,
  chooseOnGrid,
  menuItems,
  openGridMenu,
  expect,
  explorerItem,
  explorerMenu,
  literal,
  openLink,
  runCommand,
  test,
  userSettings,
  PACE,
  WORKSPACE,
  expectSelectionInMarkColour,
  expectEdgeMarks,
  expectEdgeMarksInHighContrast,
} from "./vscode.ts";
import {
  FILTER,
  openOrders,
  runFilter,
  expectFiltered,
  marks,
} from "./viewer-shared.ts";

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
