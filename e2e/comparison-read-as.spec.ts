/** The comparison's UI tests: Read as, the sheet tabs and the encodings. */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ElectronApplication,
  FrameLocator,
  Locator,
  Page,
} from "@playwright/test";
import { placeSheets, UNEVEN_BLOCK } from "./files.ts";
import {
  differencesOnly,
  counted,
  expect,
  resize,
  runCommand,
  viewLit,
  test,
  WORKSPACE,
} from "./vscode.ts";
import {
  COUNTS,
  UNCHANGED,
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

/** The sheet a side's path row names after its path, as it is drawn. */
function pathSheet(grid: FrameLocator, side: "left" | "right"): Locator {
  return grid
    .locator(".pathbox")
    .nth(side === "left" ? 0 : 1)
    .locator(".pathsheet");
}

test("a comparison's sheet tab stands a ghost over its pane until its sheet lands", async ({ app, window }) => {
  await resize(app, window, ROOMY);
  const left = await placeSheets(window, "paired-left.xlsx", TABLES);
  const right = await placeSheets(window, "paired-right.xlsx", TABLES);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  // A step leaves its sheets where its checks end; the next puts them back first.
  const onOrders = async (): Promise<void> => {
    for (const side of ["Left", "Right"] as const) {
      await sheetTabs(grid, side).getByRole("tab", { name: "orders" }).click();
      await lit(grid, side, "orders");
    }
    await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
  };

  /**
   * The path rows say which sheets are paired, only where the names differ
   * (ADR-0032): none on the first sheet of both sides; both, and each pane's
   * label, once the right is on another sheet; none again once the left is on
   * that sheet too.
   */
  await test.step("the path rows name both sheets only while the two sides' sheets differ", async () => {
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
   * Another sheet is waited on in its pane as a viewer's is: its tab lit at once,
   * and a ghost over that pane's grid and header naming the file and the sheet,
   * gone once the sheet is on screen. The other pane is left as it was.
   */
  await test.step("a comparison's sheet tab stands a ghost over its pane until its sheet lands", async () => {
    await onOrders();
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
  await test.step("a comparison's second sheet tab pressed stands its own ghost", async () => {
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
  await test.step("a comparison's sheet that fails to read leaves the sheet before it", async () => {
    await onOrders();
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
