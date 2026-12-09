/**
 * What two or more of the viewer's spec files (`viewer-*.spec.ts`) share:
 * their fixtures, constants and helpers.
 */
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { ORDERS_XLSX, place } from "./files.ts";
import {
  activeWebview,
  expect,
  explorerMenu,
  withoutRowBand,
} from "./vscode.ts";

/**
 * The viewer's [[filter bar]] (ADR-0040), over the workbook of three orders
 * whose prices, as `libreoffice/orders.xlsx.json` records them, are 10.25,
 * 1234.5 and -7: `[price] > 3` lets the first two through, so the count reads
 * 2 of the file's 3 rows.
 */
export const FILTER = "[price] > 3";

export const COUNT = "2 of 3 rows";

/**
 * Each row, by its customer, split by whether the filter lets it through. A
 * price will not do to find a row by: the refund's -7 is its total too.
 */
export const LET_THROUGH = ["Zoë" /* 10.25 */, "Renée" /* 1234.5 */];

export const HELD_BACK = ["François" /* -7 */];

/** The workbook opened in the viewer, and its filter box. */
export async function openOrders(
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
export async function runFilter(filterBox: Locator, filter: string): Promise<void> {
  await filterBox.selectText();
  await filterBox.pressSequentially(filter);
  await filterBox.press("Enter");
}

/** The rows of the customers `drawn` are on screen, and those of the customers `gone` are not. */
export async function expectRows(grid: FrameLocator, drawn: string[], gone: string[]): Promise<void> {
  for (const customer of drawn) {
    await expect(grid.getByText(customer, { exact: true })).toBeVisible();
  }
  for (const customer of gone) {
    await expect(grid.getByText(customer, { exact: true })).toHaveCount(0);
  }
}

/** The filter on screen: its count, and only the rows it lets through. */
export async function expectFiltered(grid: FrameLocator): Promise<void> {
  await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();
  await expectRows(grid, LET_THROUGH, HELD_BACK);
}

/**
 * More sheets than a narrowed window's foot has room for, each named as the
 * sheet it says it is, the names of different lengths so the end of the last
 * whole tab moves as the strip scrolls.
 */
export const SHEETS = [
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
 * The marks laid over a cell: a selection's edges and tint, or the pointer's
 * shade. Not the band across the active cell's row (ADR-0112), which marks the
 * row and not the cells selected: `expectEdgeMarks` tests it.
 */
export function marks(cell: Locator): Promise<string> {
  return cell.evaluate(withoutRowBand);
}
