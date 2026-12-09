/**
 * What two or more of the comparison's spec files (`comparison-*.spec.ts`) share:
 * their fixtures, constants and helpers.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { placePair, UNEVEN_BLOCK } from "./files.ts";
import {
  activeWebview,
  differencesOnly,
  counted,
  expect,
  pointSide,
  runCommand,
  leaveEditorTab,
  withoutRowBand,
  userSettings,
  useTheme,
  PACE,
  WORKSPACE,
} from "./vscode.ts";
import type { Counts } from "./vscode.ts";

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
export const COUNTS: Counts = { changed: 2, added: 1, removed: 3 };

/** The unchanged rows, by a value only each one holds. */
export const UNCHANGED = ["Acme Metals", "Borel Ltd", "Harrow Textiles", "Iver Chemical"];

/**
 * A difference the cursor lands on: the row, by its `order_id`, and the column
 * the cursor brings into view there, with what that cell holds on each side
 * that has the row. That is the column that differs, or, on a row only one file
 * has, the first (`revealColumn`).
 */
export type Landing = { row: string; column: string; left?: string; right?: string };

/** Every difference, top to bottom, in the order the cursor walks them. */
export const DIFFERENCES: Landing[] = [
  { row: "A-1003", column: "order_id", left: "A-1003" },
  { row: "A-1004", column: "price", left: "45", right: "47.5" },
  { row: "A-1005", column: "order_id", left: "A-1005" },
  { row: "A-1006", column: "qty", left: "12", right: "15" },
  { row: "A-1007", column: "order_id", left: "A-1007" },
  { row: "Z-7000", column: "order_id", right: "Z-7000" },
];

export const FIRST = 0;

export const LAST = DIFFERENCES.length - 1;

/**
 * Narrow enough that `price` is cut off at each pane's edge, so the cursor has
 * to slide the panes sideways to show a difference there. A pane narrower than `price` itself is widened to fit it
 * (`roomFor`).
 */
export const WIDTH = 560;

/** *Swap Sides* on the path row's divider (ADR-0067, ADR-0070). */
export function swapSides(grid: FrameLocator): Locator {
  return grid.getByRole("button", { name: "Swap Sides" });
}

/**
 * A repository of its own in a folder of the workspace, which git finds by its
 * scan: `orders.xlsx` committed as the pair's left workbook, then overwritten
 * on disk by its right one. Git is still off; the test turns it on.
 */
export async function changedInGit(window: Page): Promise<{ repo: string; file: string; right: string }> {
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

/**
 * A comparison's [[filter bar]] (ADR-0062), over the same pair: `acme` is only
 * in Acme Metals' unchanged row A-1001, which the differences lens collapses, and
 * `47.5` only in the right file's price of A-1004, whose left is 45. Each file
 * is asked the whole filter, so both rows are let through, each with its
 * partner, and nothing else is drawn, collapsed or not.
 */
export const COMPARISON_FILTER = "acme or 47.5";

/** The pair compared, on the view of the differences, and its filter box. */
export async function compareFiltered(
  window: Page,
): Promise<{ grid: FrameLocator; filterBox: Locator; left: string; right: string }> {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  await differencesOnly(grid);
  return { grid, filterBox: grid.getByRole("textbox", { name: "Filter" }), left, right };
}

/** The comparison's filter on screen: A-1001 and A-1004 in both panes, and no other row. */
export async function expectComparisonFiltered(grid: FrameLocator): Promise<void> {
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(2);
  await expect(grid.getByText("A-1004", { exact: true })).toHaveCount(2);
  for (const gone of ["A-1003", "A-1005", "Z-7000", "Borel Ltd"]) {
    await expect(grid.getByText(gone, { exact: true })).toHaveCount(0);
  }
  await expect(runs(grid).getByRole("button", { name: /unchanged rows?$/ })).toHaveCount(0);
}

/** One pane's header of `column`: the left pane's or the right pane's. */
export function paneHeader(grid: FrameLocator, column: string, side: "left" | "right"): Locator {
  return grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText(column, { exact: true }) })
    .nth(side === "left" ? 0 : 1);
}

/** A pair of three rows in which one price changed, written as `name`-left.csv and `name`-right.csv. */
export async function onePriceChanged(window: Page, name: string): Promise<FrameLocator> {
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
export async function hideQuiet(grid: FrameLocator, count: number): Promise<void> {
  const columns = grid.getByRole("group", { name: "Tools" });
  await columns.getByRole("button", { name: `Hide ${count} quiet columns` }).click();
  await expect(columns.getByRole("button", { name: `Show ${count} quiet columns` })).toBeVisible();
}

/** The quiet columns' one button, either way it points. */
export const QUIET_BUTTON = /(quiet|hidden) columns?$/;

/** Rows in each file of the pair an apply is cancelled on: enough that re-keying takes seconds. */
export const SLOW_ROWS = 2_000_000;

/**
 * Wide enough to pin a column beside the row numbers, too narrow for every
 * column once the quiet ones are shown. A pin must leave room for one more
 * column of `COLUMN` width (src/view/geometry.ts) in each pane. At 900 there
 * is not room for order_id, which the glyph before its type word makes wider.
 * shortcut: a width set by hand, set it again when a pin test is refused.
 */
export const SCROLLS = 1000;

/** Light Modern's red and green (ADR-0086): a changed cell's pale fill (ADR-0110) and ring ink. */
export const RED = { fill: "rgb(253, 231, 228)", ink: "rgb(163, 34, 27)" };

export const GREEN = { fill: "rgb(223, 243, 228)", ink: "rgb(16, 100, 41)" };

/**
 * A changed text drawn bold as ADR-0110 draws it: a stroke round each
 * character, so the text is heavier and not wider.
 */
export async function expectBold(text: Locator, what?: string): Promise<void> {
  await expect(text, what).not.toHaveCSS("-webkit-text-stroke-width", "0px");
}

/** A text in its usual weight: no stroke round its characters. */
export async function expectNotBold(text: Locator, what?: string): Promise<void> {
  await expect(text, what).toHaveCSS("-webkit-text-stroke-width", "0px");
}

/** A changed character as ADR-0110 draws it: in its side's `ink` and bold, with no fill. */
export async function expectMarkedCharacter(edit: Locator, ink: string, what?: string): Promise<void> {
  await expect(edit, what).toHaveCSS("color", ink);
  await expectBold(edit, what);
  await expect(edit, what).toHaveCSS("background-color", UNLIT);
}

/**
 * The row number drawn in `cell`'s pane beside `cell`'s row: the [[row mark]]
 * where the row differs (ADR-0096).
 */
export async function numberBeside(grid: FrameLocator, cell: Locator): Promise<Locator> {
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
export async function inLightModern(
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
export async function comparePair(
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

/** A tab whose panes are each under 400 pixels wide. */
export const NARROW_PANES = 1000;

/** Two sheets of different columns, sharing `id`, which the engine proposes as the key. */
export const TABLES = ["orders=id,qty", "customers=id,name"];

/** Wide enough for each pane's foot to show both of `TABLES`' tabs. */
export const ROOMY = 1600;

/** A side's sheet tabs, as a screen reader finds them. */
export function sheetTabs(grid: FrameLocator, side: "Left" | "Right"): Locator {
  return grid.getByRole("tablist", { name: `${side} sheets` });
}

/** Whether a side's tab of `sheet` is the lit one. */
export async function lit(grid: FrameLocator, side: "Left" | "Right", sheet: string): Promise<void> {
  await expect(sheetTabs(grid, side).getByRole("tab", { name: sheet })).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

/** What a comparison's page looked like as a pane's ghost was added to it, recorded by `watchPaneGhosts`. */
export type PaneGhosted = {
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
export async function watchPaneGhosts(grid: FrameLocator): Promise<() => Promise<PaneGhosted[]>> {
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

/** A background with nothing drawn in it, as `getComputedStyle` says it. */
export const UNLIT = "rgba(0, 0, 0, 0)";

/** The background `target` is drawn on. */
export function background(target: Locator): Promise<string> {
  return target.evaluate((element) => getComputedStyle(element).backgroundColor);
}

/**
 * Two workbooks compared in a *New Comparison*, the corpus pair
 * `fixture` written out as them, and the tab it opens.
 */
export async function compare(window: Page, fixture: string): Promise<FrameLocator> {
  const { left, right } = await placePair(window, fixture);
  return compareFiles(window, left, right);
}

/**
 * Where the [[collapsed run]]s are: the grid, not the bar, whose status
 * switches are named the same way (*2 unchanged rows*).
 */
export function runs(grid: FrameLocator): Locator {
  return grid.getByTestId("grid-scroll");
}

/**
 * `left` and `right` typed into a *New Comparison*, and the tab it opens. The
 * pointer leaves the editor's tab: its VS Code hover covers the status
 * switches, which stand in one row under it.
 */
export async function compareFiles(window: Page, left: string, right: string): Promise<FrameLocator> {
  await runCommand(window, "Captain Grid: New Comparison");
  const grid = activeWebview(window);
  await pointSide(grid, "Left", left);
  await pointSide(grid, "Right", right);
  await leaveEditorTab(window);
  return grid;
}

/** The left pane's header of `column`: the right pane has one too. */
export function header(grid: FrameLocator, column: string): Locator {
  return grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText(column, { exact: true }) })
    .first();
}

/** A role toggle lit on a header, by what pressing it does; the left pane's. */
export function roleToggle(grid: FrameLocator, name: string): Locator {
  return grid.getByRole("button", { name, exact: true }).first();
}

/**
 * The row holding `value` is marked `status`, as its row header says it: the
 * header is in the row-number column and not in the row's cells, so it is the
 * row's when the two stand at the same height.
 */
export async function rowIs(grid: FrameLocator, value: string, status: string): Promise<void> {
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
export async function press(window: Page, key: string): Promise<void> {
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
export async function landedOn(grid: FrameLocator, landing: Landing): Promise<void> {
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
export function grip(segment: Box): { x: number; y: number } {
  return { x: segment.width / 2, y: 2 };
}

/**
 * `segment` dragged `by` pixels sideways with the mouse, from its `grip`;
 * where the pointer was let go.
 */
export async function drag(window: Page, segment: Locator, by: number): Promise<number> {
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
export async function even(segment: Locator): Promise<void> {
  await segment.dblclick({ position: grip(await box(segment)) });
}

/**
 * The row numbers drawn level with `at`, left to right: one a pane, and blank
 * where that pane's file has no such row.
 */
export async function numbersBeside(grid: FrameLocator, at: Locator): Promise<string[]> {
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
export async function numbersAre(grid: FrameLocator, value: string, numbers: string[]): Promise<void> {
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
export function marks(cell: Locator): Promise<string> {
  return cell.evaluate(withoutRowBand);
}

/** Where an element is on screen. */
export type Box = { x: number; y: number; width: number; height: number };

/** Where an element is on screen, which it must be. */
export async function box(locator: Locator): Promise<Box> {
  const at = await locator.boundingBox();
  if (!at) {
    throw new Error(`${locator} is not on screen`);
  }
  return at;
}
