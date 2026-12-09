/** The viewer's UI tests: Go to column, the column menu, the profile (key and ignored columns) and the bar's keys. */
import { copyFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import {
  place,
  placeSharedNames,
  placeWideSharedNames,
  placeWidePair,
  placeUnnamedPair,
  SHARED_ROWS_CSV,
} from "./files.ts";
import {
  expectNoChangeMarks,
  activeWebview,
  clearOpenSelection,
  sharedNamesHeaded,
  sharedNamesListed,
  edgeMarked,
  goToScrollsToLit,
  goToShowsPinAndSort,
  hiddenLineLightsNothing,
  columnMenuTarget,
  columnMenuItems,
  glyphOf,
  PIN_REFUSED_WIDTH,
  selectableColumns,
  expectSelectedColumnsGroup,
  expectSelectedColumnsPinRefused,
  typeWordLook,
  expectMark,
  expect,
  explorerMenu,
  focusRing,
  openLink,
  runCommand,
  test,
  resize,
  ROOT,
  ROOMY_BAR,
  WORKSPACE,
  expectPageKeys,
  expectGoToKey,
  expectReadKeys,
} from "./vscode.ts";
import {
  openOrders,
  marks,
} from "./viewer-shared.ts";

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
 * `comparison-menus.spec.ts` checks the comparison's marks (parity).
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
 * Ctrl+Alt+P (⌥⌘P on a Mac) shows the viewer's other page, and each page's tab
 * has a hover card that names its key (ADR-0093). `comparison-menus.spec.ts` checks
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
 * (ADR-0093). `comparison-menus.spec.ts` checks the comparison's (parity).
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
 * `comparison-menus.spec.ts` checks the comparison's (parity).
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
