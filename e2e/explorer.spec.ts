import type { Page } from "@playwright/test";
import { basename } from "node:path";
import {
  FRUIT_PARQUET,
  ORDERS_XLSX,
  place,
  placePair,
  SHARED_ROWS_CSV,
  UNEVEN_BLOCK,
} from "./files.ts";
import {
  activeWebview,
  expect,
  explorerItem,
  explorerMenu,
  literal,
  openExplorerMenu,
  tabIconOf,
  test,
  SELECT_FOR_COMPARE,
  COMPARE_WITH_SELECTED,
} from "./vscode.ts";

/**
 * The explorer's two ways into a comparison (ADR-0027, ADR-0037), each over the
 * corpus pair `big-uneven-block` written out as two workbooks. What each is held
 * to is the pair its tab names, left first: which file is the left one is the
 * thing the two routes differ on. The tests of the comparison itself are
 * in `comparison-*.spec.ts`.
 */

const COMPARE_SELECTED = "Captain Grid: Compare Selected";

/**
 * The two-step route names the sides by asking twice: the file selected first
 * is the left. It is run on the `-right` workbook first, so a tab that put the
 * files in the order of their names, or of the explorer, would read the other
 * way round.
 */
test("select for compare, then compare with selected, puts the first file on the left", async ({
  window,
}) => {
  const pair = await placePair(window, UNEVEN_BLOCK);
  const [first, second] = [basename(pair.right), basename(pair.left)];

  // Nothing is selected yet, so there is nothing to compare with.
  const menu = await openExplorerMenu(window, second);
  await expect(menu.getByRole("menuitem", { name: SELECT_FOR_COMPARE, exact: true })).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: COMPARE_WITH_SELECTED, exact: true }),
  ).toHaveCount(0);
  await window.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await explorerMenu(window, first, SELECT_FOR_COMPARE);
  await explorerMenu(window, second, COMPARE_WITH_SELECTED);
  await comparing(window, first, second);
});

/**
 * The one-step route takes the explorer's order: the first file it hands over
 * is the left. The `-right` workbook is Cmd-clicked first and the `-left` one
 * after it, so the order the files were clicked in is neither their names'
 * order nor the tree's, and a pairing that sorted them would read the other
 * way round. A plain click would open the workbook in the viewer, whose
 * webview takes the focus as it loads; the menu then raced it for the focus.
 *
 * That VS Code hands a selection over in the order it was clicked is VS Code's
 * behaviour, not a promise (ADR-0027). If this fails with the tab reading
 * `-left ↔ -right`, check what VS Code now hands over before looking at
 * `pairSelection`.
 */
test("two files selected compare in the order the explorer gives them", async ({ window }) => {
  const pair = await placePair(window, UNEVEN_BLOCK);
  const [first, second] = [basename(pair.right), basename(pair.left)];

  await (await explorerItem(window, first)).click({ modifiers: ["ControlOrMeta"] });
  await (await explorerItem(window, second)).click({ modifiers: ["ControlOrMeta"] });
  await expect(window.getByRole("treeitem", { selected: true })).toHaveCount(2);

  await explorerMenu(window, second, COMPARE_SELECTED);
  await comparing(window, first, second);
});

/** The tab in front is a comparison of `left` against `right`, as its title names them. */
async function comparing(window: Page, left: string, right: string): Promise<void> {
  await expect(
    window.getByRole("tab", { name: `${left} ↔ ${right}`, exact: true, selected: true }),
  ).toBeVisible();
}

/**
 * A click on a file in the explorer (ADR-0075): a [[binary table]] opens in
 * the viewer, as Captain Grid is its default editor, and a [[text table]]
 * opens as text. A user's setting wins over both. A setting that names
 * `captainGrid.viewer` still opens the viewer for a text table, though the
 * text tables have a view type of their own.
 */
test("a parquet clicked in the explorer opens in the viewer", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await (await explorerItem(window, name)).click();
  await viewing(window, name, "FRUIT");
});

test("a csv clicked in the explorer opens as text", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await (await explorerItem(window, name)).click();
  await readingText(window, name);
  await expect(window.locator(".editor-group-container .view-lines")).toContainText("alice");
});

for (const [format, specimen, column] of [
  ["csv", SHARED_ROWS_CSV, "amount"],
  ["xlsx", ORDERS_XLSX, "customer"],
] as const) {
  test.describe(() => {
    test.use({
      settings: { "workbench.editorAssociations": { [`*.${format}`]: "captainGrid.viewer" } },
    });
    test(`a ${format} set to captainGrid.viewer opens in the viewer on a click`, async ({
      window,
    }) => {
      const name = await place(window, specimen);
      await (await explorerItem(window, name)).click();
      await viewing(window, name, column);
    });
  });
}

test.describe(() => {
  test.use({ settings: { "workbench.editorAssociations": { "*.parquet": "default" } } });
  test("a parquet set to open as text opens as text on a click", async ({ window }) => {
    const name = await place(window, FRUIT_PARQUET);
    await (await explorerItem(window, name)).click();
    await expect(window.locator(".editor-group-container")).toContainText("binary");
    await readingText(window, name);
  });
});

/** The tab in front is a viewer of `name`, whose header holds `column`. */
async function viewing(window: Page, name: string, column: string): Promise<void> {
  const tab = window.getByRole("tab", { name: new RegExp(`^${literal(name)}`), selected: true });
  await expect(tab).toBeVisible();
  await expect.poll(() => tabIconOf(tab)).toMatch(/media\/tab\.svg/);
  await expect(
    activeWebview(window).getByTestId("column-header").filter({ hasText: column }),
  ).toHaveCount(1);
}

/**
 * The tab in front is VS Code's own text editor on `name`, and no viewer is
 * open. A binary file in it shows VS Code's notice instead of lines.
 */
async function readingText(window: Page, name: string): Promise<void> {
  const tab = window.getByRole("tab", { name: new RegExp(`^${literal(name)}`), selected: true });
  await expect(tab).toBeVisible();
  expect(await tabIconOf(tab)).not.toMatch(/media\/tab\.svg/);
  await expect(activeWebview(window).getByTestId("column-header")).toHaveCount(0);
}
