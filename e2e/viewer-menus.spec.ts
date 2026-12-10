/** The viewer's UI tests: Go to column, the column menu, the profile (key and ignored columns) and the bar's keys. */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { place, SHARED_ROWS_CSV } from "./files.ts";
import {
  expectNoChangeMarks,
  activeWebview,
  typeWordLook,
  expect,
  explorerMenu,
  focusRing,
  runCommand,
  test,
  resize,
  WORKSPACE,
  expectPageKeys,
  expectGoToKey,
  expectReadKeys,
  marks,
} from "./vscode.ts";
import { openOrders } from "./viewer-shared.ts";

/**
 * One viewer of the orders workbook: the type words and the keys that switch its page and
 * open Go to column, each a step.
 */
test("Ctrl+Alt+P switches the viewer's page, Ctrl+1 does not, and each page's card names the key", async ({
  window,
}) => {
  const { grid } = await openOrders(window);

  /**
   * A type word has no underline at rest, and its ⋮ is in its ink, so the row
   * under the names is quiet. Its column's ⋮ and its underline show together, on
   * the selected cell's column; its tooltip is there at all times
   * (impeccable-review ticket 22). One code draws the header on both sides, so
   * only this side checks it (ADR-0117).
   */
  await test.step("the viewer's type words have no underline until their column shows its ⋮", async () => {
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
   * the comparison's: each kind of tab relays the key by its own code
   * (`viewer-panel.ts`, `panel.ts`), so both sides keep the test (ADR-0117).
   */
  await test.step("Ctrl+Alt+P switches the viewer's page, Ctrl+1 does not, and each page's card names the key", async () => {
    await expectPageKeys(
      window,
      grid,
      grid.getByTestId("grid-scroll").getByText("Zoë", { exact: true }),
    );
  });

  /**
   * Ctrl+G (⌘G) opens the viewer's Go to column with the cursor in its search,
   * and its card names the key; on the Columns page the key does nothing
   * (ADR-0093). `comparison-menus.spec.ts` checks the comparison's: each kind of
   * tab relays the key by its own code, so both sides keep the test (ADR-0117).
   */
  await test.step("Ctrl+G opens the viewer's Go to column, and its card names the key", async () => {
    await expectGoToKey(
      window,
      grid,
      grid.getByTestId("grid-scroll").getByText("Zoë", { exact: true }),
    );
  });
});

/**
 * Ctrl+E (⌘E) opens the viewer's *Read as*, Ctrl+R (⌘R) reads the changed file
 * again, and Ctrl+S (⌘S) opens Save as; each card names its key (ADR-0093).
 * `comparison-menus.spec.ts` checks the comparison's: each kind of tab relays
 * the keys by its own code, and reads its files again by its own engine
 * question, so both sides keep the test (ADR-0117).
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
 * One viewer of the three-row CSV: Go to column, each check a step. The narrow tab is
 * last: it resizes the window and sorts a column.
 */
test("Go to column's names are walked with Down and Up, and Enter takes one", async ({
  front,
  app,
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "carol", exact: true })).toBeVisible();

  /**
   * A viewer's Go to column draws the same line as a comparison's: the name and
   * the type, said in words, and no change marks, since one file has no
   * differences. The panel fits its widest line, from 320px.
   */
  await test.step("Go to column's lines show the name and type, and no change marks", async () => {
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
    await window.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  /**
   * Enter in Go to column's box takes the name the pointer lit, so a click and
   * Enter take the same column; the first match is not lit beside it. One code
   * draws Go to column on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("Go to column's Enter takes the name under the pointer", async () => {
    const cell = (value: string): Locator =>
      grid.getByRole("gridcell", { name: value, exact: true });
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
   * Down and Up walk Go to column's names from its box, under the box's ring, and
   * Enter takes one. One code draws Go to column on both sides, so only this
   * side checks it (ADR-0117).
   */
  await test.step("Go to column's names are walked with Down and Up, and Enter takes one", async () => {
    const cell = (value: string): Locator =>
      grid.getByRole("gridcell", { name: value, exact: true });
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
   * A tab 360px wide or less drops the type from Go to column; the words still
   * say it. The sort in force stays on screen. `comparison-menus.spec.ts` checks
   * that a comparison's change marks stay on screen; this side checks the sort.
   */
  await test.step("Go to column in a narrow tab hides the type", async () => {
    await resize(app, window, 400);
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
});

/** A viewer's column header, found by its name. */
function columnHeader(grid: FrameLocator, column: string): Locator {
  return grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText(column, { exact: true }) })
    .first();
}
