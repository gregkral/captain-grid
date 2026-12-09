/** The comparison's UI tests: Read as, the sheet tabs and the encodings. */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ElectronApplication,
  FrameLocator,
  Locator,
  Page,
} from "@playwright/test";
import {
  placeSheets,
  placeTitledTyped,
  placeTyped,
  UNEVEN_BLOCK,
} from "./files.ts";
import {
  differencesOnly,
  counted,
  expect,
  pointSide,
  clickPlace,
  expectPlace,
  type Place,
  resize,
  runCommand,
  viewLit,
  test,
  PACE,
  WORKSPACE,
  clearOpenSelection,
} from "./vscode.ts";
import {
  COUNTS,
  UNCHANGED,
  type Landing,
  DIFFERENCES,
  FIRST,
  LAST,
  WIDTH,
  swapSides,
  TABLES,
  ROOMY,
  sheetTabs,
  lit,
  watchPaneGhosts,
  compare,
  runs,
  compareFiles,
  header,
  roleToggle,
  press,
  landedOn,
  numbersAre,
  box,
} from "./comparison-shared.ts";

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
