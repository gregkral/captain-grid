/** The viewer's UI tests: the keyboard, the focus, the selection, copy and the value peek. */
import { writeFileSync } from "node:fs";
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
  pointedAt,
  tabIntoGrid,
  expectStopsAroundGrid,
  expectFirstKeyStarts,
  expectPicklistKeepsShiftTab,
  expectFocusComesBack,
  menuKeysOpenCellMenu,
  menuKeysFollowSelection,
  expect,
  explorerItem,
  explorerMenu,
  runCommand,
  test,
  userSettings,
  PACE,
  expectSelectionInMarkColour,
  expectEdgeMarks,
  expectEdgeMarksInHighContrast,
  marks,
  expectOpensOnNoCell,
  openLink,
  WORKSPACE,
} from "./vscode.ts";
import {
  FILTER,
  openOrders,
  runFilter,
  expectFiltered,
} from "./viewer-shared.ts";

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
 * A viewer of a file with no rows opens with its grid in the focus and no cell
 * selected. The comparison checks it too: the open path and its focus differ
 * by side (ADR-0117).
 */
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
 * One viewer of the three-row CSV, read-only but for the last step (a setting): the
 * keyboard, the selection, copy, the edge marks and the value peek, each a step.
 */
test("the arrows move the selected cell, Shift grows a block, Shift+Space selects its rows and Ctrl+Space its column", async ({ front, clipboard, app, window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "carol", exact: true })).toBeVisible();

  /**
   * Shift+F10 and the Menu key open the right-click menu of the active cell, with
   * no mouse, as the mouse's right-click does.
   * One code draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("Shift+F10 and the Menu key open the menu of the active cell", async () => {
    await expect(grid.getByRole("gridcell", { name: "carol", exact: true })).toBeVisible();

    await tabIntoGrid(window, grid);
    await window.keyboard.press("ArrowRight");
    await expect.poll(() => pointedAt(grid)).toBe("alice");
    await menuKeysOpenCellMenu(window, grid);
  });

  /**
   * The keyboard works the selection as Excel's does: an arrow moves the
   * selected cell, Shift with an arrow grows a block from it, Shift+Space
   * selects the rows of the cells selected and Ctrl+Space their columns
   * (ADR-0039).
   */
  await test.step("the arrows move the selected cell, Shift grows a block, Shift+Space selects its rows and Ctrl+Space its column", async () => {
    const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
    const all = ["1", "alice", "10", "2", "bob", "20", "3", "carol", "30"];
    await expect(cell("carol")).toBeVisible();
    await cell("alice").click();
    await window.keyboard.press("Escape");
    await expect.poll(() => pointedAt(grid)).toBeNull();
    await grid.getByRole("rowheader").first().hover();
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
  await test.step("Cmd+C copies the cells selected, as a spreadsheet pastes them", async () => {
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
   * Shift with Left or Right grows and shrinks a range of columns, from a header
   * clicked or from Ctrl+Space, as Shift with Up or Down does a range of rows
   * (ADR-0039).
   */
  await test.step("Shift+Left and Shift+Right grow and shrink the columns selected", async () => {
    const cell = (value: string): Locator => grid.getByRole("gridcell", { name: value, exact: true });
    const all = ["1", "alice", "10", "2", "bob", "20", "3", "carol", "30"];
    await expect(cell("carol")).toBeVisible();
    await cell("alice").click();
    await window.keyboard.press("Escape");
    await expect.poll(() => pointedAt(grid)).toBeNull();
    await grid.getByRole("rowheader").first().hover();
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
   * The active cell is marked at the grid's two edges (ADR-0112): its row's
   * number and its column's header, in the mark colour. A click and an arrow
   * move both marks; a range marks each of its row numbers and headers, and its
   * rows are one run in the gutter; Escape takes the marks away. The active
   * cell's row takes the band across its values. In high contrast the marks are
   * white shapes.
   */
  await test.step("a viewer marks the active cell's row number and header", async () => {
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

  /**
   * Escape clears the selection though a button has the focus, as a
   * comparison's Escape puts its cursor away from an arrow just clicked.
   */
  await test.step("Escape clears the selection while a button has the focus", async () => {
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
   * The value peek says how to close it: its head shows the Esc key, and a close
   * button with a name. The button closes it and leaves the cell selected, as
   * Escape does.
   * One code draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("the value peek shows the key that closes it, and a close button", async () => {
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
   * A double-click on a cell selects its row, as a click on the row's number
   * does — and so does with the row numbers turned off, where there is no number
   * to click (ADR-0039). It selects no text, as a double-click on a word would.
   * One code draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("a double-click on a cell selects its row, with the row numbers off", async () => {
    const number = grid.getByRole("rowheader", { name: "2", exact: true });
    const alice = grid.getByRole("gridcell", { name: "alice", exact: true });
    const ten = grid.getByRole("gridcell", { name: "10", exact: true });
    const bob = grid.getByRole("gridcell", { name: "bob", exact: true });
    await expect(alice).toBeVisible();

    try {
      userSettings({ "captainGrid.rowNumbers": false });
      await expect(number).toHaveText("", { timeout: 10_000 * PACE });
      // The steps before leave a cell selected: clear it, so the marks at rest are bare.
      await alice.click();
      await window.keyboard.press("Escape");
      await expect.poll(() => pointedAt(grid)).toBeNull();
      await grid.getByRole("rowheader").first().hover();
      const rest = { alice: await marks(alice), bob: await marks(bob) };

      await ten.dblclick();
      await expect.poll(() => marks(alice)).not.toBe(rest.alice);
      expect(await marks(bob)).toBe(rest.bob);
      expect(await ten.evaluate(() => getSelection()?.toString() ?? "")).toBe("");
    } finally {
      userSettings();
    }
  });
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
 * One viewer of the orders workbook: the Tab stops, the menu keys, and last, a viewer put
 * behind another tab (which opens a tab).
 */
test("Tab and Shift+Tab around the grid stop where they should", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);

  /**
   * The path to the grid has exact stops: from the Filter box, Tab reaches the
   * grid after the listed bar controls. From the grid, Shift+Tab reaches the
   * bar, and Tab goes back to the Filter box (ADR-0089). Shift+Tab in the `[`
   * picklist stays the picklist's key.
   */
  await test.step("Tab and Shift+Tab around the grid stop where they should", async () => {
    await expectStopsAroundGrid(window, grid, 1);
    await expectPicklistKeepsShiftTab(window, grid);
  });

  /**
   * Shift+F10 with a selected header opens the header's menu, and with nothing
   * selected asks for no Captain Grid menu. A mouse right-click on the grid where
   * no cell is stays as it was: no Captain Grid menu.
   * One code draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("Shift+F10 follows the selection, and a right-click off the cells is not a menu key", async () => {
    await menuKeysFollowSelection(window, grid, "id");
  });

  /**
   * A viewer put behind another tab and brought back is the viewer it was: its
   * filter still typed and in force, and its cell still selected — not a grid
   * read afresh, as a webview VS Code tears down while hidden would be.
   * One code draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("a viewer behind another tab keeps its filter and its selection", async () => {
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
});

