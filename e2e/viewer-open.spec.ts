/** The viewer's UI tests: opening a file, the paths, the links, a reload, the drawing of cells and the rest. */
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import {
  EACH_TYPE_COLUMNS,
  EACH_TYPE_FRAME,
  FRUIT_PARQUET,
  LICENSE_TXT,
  ORDERS_XLSX,
  place,
  placeSheets,
  placeTyped,
  placeTallWidePair,
  placeUnnamedPair,
  placeMidnightPair,
  placeGroupedPair,
  placeWrappedTextPair,
  SHARED_ROWS_CSV,
  WRAPPED_FOUR,
  WRAPPED_SEVEN,
  WRAPPED_WIDE,
  longCsv,
} from "./files.ts";
import {
  expectEachTypeShape,
  inkAndMark,
  typeGlyphShapes,
  activeWebview,
  scrollBarsAtRest,
  edgesFirmWhileHidden,
  answerDialog,
  expectRecentCutAndHovered,
  tabIconOf,
  engineMemoryItem,
  ENGINE_MEMORY,
  expect,
  explorerItem,
  explorerMenu,
  linkReply,
  literal,
  expectUnopenedCard,
  openLink,
  runCommand,
  test,
  userSettings,
  resize,
  PACE,
  WORKSPACE,
  numbersOffTheirLines,
  expectDayFitted,
  statsTable,
  statsTableRow,
  expectShownInColumns,
} from "./vscode.ts";
import {
  FILTER,
  LET_THROUGH,
  HELD_BACK,
  openOrders,
  runFilter,
  expectRows,
  expectFiltered,
  SHEETS,
} from "./viewer-shared.ts";

/**
 * A file opened with *Open with Captain Grid*, one of each format a user most often
 * has: every column in the header with its [[column type]], the first row's
 * values, and the last row's once the grid is scrolled to its end.
 */
type Opened = {
  specimen: string;
  /** Each column's name and its type word, as the header says it. */
  columns: [string, string][];
  /**
   * Some of the values the first row shows, the first of them the one the
   * wheel is pointed at. Each is found by its text alone, so each is one no
   * other cell in the file holds.
   */
  first: string[];
  /** Some of the values the last row shows, the first of them the one the scroll waits for. */
  last: string[];
  /** Whether the last row starts off screen, so that only a scroll reaches it. */
  long: boolean;
};

const FILES: Record<string, Opened> = {
  csv: {
    specimen: SHARED_ROWS_CSV,
    columns: [
      ["id", "int"],
      ["name", "text"],
      ["amount", "int"],
    ],
    first: ["alice"],
    last: ["carol", "30"],
    long: false,
  },
  xlsx: {
    specimen: ORDERS_XLSX,
    columns: [
      ["id", "int"],
      ["customer", "text"],
      ["city", "text"],
      ["price", "float"],
      ["quantity", "int"],
      ["total", "float"],
      ["ordered", "date"],
      ["note", "text"],
    ],
    first: ["Zoë", "Köln", "10.25", "first order"],
    last: ["François", "Zürich", "refund of €7"],
    long: false,
  },
  parquet: {
    specimen: FRUIT_PARQUET,
    columns: [["FRUIT", "text"]],
    first: ["apple_banana_mango0"],
    last: ["apple_banana_mango998001"],
    long: true,
  },
};

/**
 * *Swap Sides* is a comparison's alone: a viewer has one side (ADR-0067), and
 * no divider for the button to stand on (ADR-0070).
 */
test("a viewer has no Swap Sides", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByTestId("column-header").first()).toBeVisible();
  const buttons = window.locator(".editor-group-container.active .editor-actions");
  await expect(buttons.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  await expect(buttons.getByRole("button", { name: "Swap Sides" })).toHaveCount(0);
  await expect(grid.getByRole("button", { name: "Swap Sides" })).toHaveCount(0);
});

/** The title bar of the group in front: the buttons VS Code draws for the tab there. */
const titleBar = (window: Page): Locator =>
  window.locator(".editor-group-container.active .editor-actions");

/** The title bar's *Open as Text*, which only a viewer of a text table has (ADR-0076). */
const openAsText = (window: Page): Locator =>
  titleBar(window).getByRole("button", { name: "Open as Text", exact: true });

/**
 * *Open as Text*, just left of Help, opens the viewer's csv in VS Code's text
 * editor as the tab in front (ADR-0076).
 */
test("Open as Text in the title bar opens a csv viewer's file in the text editor", async ({
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  await expect(activeWebview(window).getByTestId("column-header").first()).toBeVisible();
  await expect(openAsText(window)).toBeVisible();
  const labels = await titleBar(window)
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(labels.indexOf("Open as Text")).toBe(labels.indexOf("Help") - 1);

  await openAsText(window).click();
  await readingText(window, name);
  // VS Code keeps the viewer as a second tab in the same group.
  await expect(
    window.locator(".editor-group-container.active").getByRole("tab", { name, exact: true }),
  ).toHaveCount(2);
});

/**
 * A setting that names Captain Grid for every csv does not send *Open as Text*
 * back to a viewer: it opens VS Code's own text editor by name.
 */
test("Open as Text opens the text editor though a setting names the viewer for csv", async ({
  window,
}) => {
  try {
    userSettings({ "workbench.editorAssociations": { "*.csv": "captainGrid.viewer" } });
    const name = await place(window, SHARED_ROWS_CSV);
    await explorerMenu(window, name, "Open with Captain Grid");
    await expect(activeWebview(window).getByTestId("column-header").first()).toBeVisible();
    await openAsText(window).click();
    await readingText(window, name);
  } finally {
    userSettings();
  }
});

/**
 * *Open as Text* is there only while the tab in front is a viewer of a text
 * table on disk (ADR-0076): not for a workbook, a viewer with no file yet or a
 * comparison, and it follows the viewer's path field to another file.
 */
test("Open as Text shows only while a viewer of a text table is in front", async ({ window }) => {
  const orders = await place(window, ORDERS_XLSX);
  const csv = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, orders, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("Köln", { exact: true })).toBeVisible();
  await expect(titleBar(window).getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(openAsText(window)).toHaveCount(0);

  // The path field moves the tab to the csv, and the button comes; back, and it goes.
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  await field.fill(csv);
  await field.press("Enter");
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await expect(openAsText(window)).toBeVisible();
  await field.fill(orders);
  await field.press("Enter");
  await expect(grid.getByText("Köln", { exact: true })).toBeVisible();
  await expect(openAsText(window)).toHaveCount(0);
  await field.fill(csv);
  await field.press("Enter");
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await expect(openAsText(window)).toBeVisible();

  // A viewer with no file yet has nothing to open.
  await runCommand(window, "Captain Grid: Viewer");
  await expect(
    window.getByRole("tab", { name: "Viewer", exact: true, selected: true }),
  ).toBeVisible();
  await expect(titleBar(window).getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(openAsText(window)).toHaveCount(0);

  // Back on the csv's viewer, it comes again.
  await window.getByRole("tab", { name: new RegExp(`^${literal(csv)}`) }).click();
  await expect(openAsText(window)).toBeVisible();

  // A comparison of two csvs has none: its text form would be a text diff.
  const pair = await placeUnnamedPair(window);
  await explorerMenu(window, pair.left, "Captain Grid: Select for Compare");
  await explorerMenu(window, pair.right, "Captain Grid: Compare with Selected");
  await expect(
    window.getByRole("tab", { name: `${pair.left} ↔ ${pair.right}`, selected: true }),
  ).toBeVisible();
  await expect(titleBar(window).getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(openAsText(window)).toHaveCount(0);
});

/** The tab in front is VS Code's own text editor on `name`, with the file's lines in it. */
async function readingText(window: Page, name: string): Promise<void> {
  // The lines first: until they show, the viewer's tab can still be the selected one.
  await expect(window.locator(".editor-group-container.active .view-lines")).toContainText("alice");
  const tab = window.getByRole("tab", { name: new RegExp(`^${literal(name)}`), selected: true });
  await expect(tab).toBeVisible();
  expect(await tabIconOf(tab)).not.toMatch(/media\/tab\.svg/);
}

for (const [format, file] of Object.entries(FILES)) {
  test(`a ${format} opens in the viewer and scrolls to its last row`, async ({ window }) => {
    const name = await place(window, file.specimen);

    await explorerMenu(window, name, "Open with Captain Grid");

    const grid = activeWebview(window);
    await expect(grid.getByTestId("column-header")).toHaveCount(file.columns.length);
    for (const [column, type] of file.columns) {
      const header = grid
        .getByTestId("column-header")
        .filter({ has: grid.getByText(column, { exact: true }) });
      await expect(header).toHaveCount(1);
      await expect(header.getByText(type, { exact: true })).toBeVisible();
    }

    // Only a workbook has sheets to draw as tabs in the foot.
    await expect(grid.getByRole("tablist", { name: "Sheets" })).toHaveCount(
      format === "xlsx" ? 1 : 0,
    );
    for (const value of file.first) {
      await expect(grid.getByText(value, { exact: true })).toBeVisible();
    }
    const last = grid.getByText(file.last[0], { exact: true });
    if (file.long) {
      // Not drawn at all yet: the grid draws only the rows on screen.
      await expect(last).toHaveCount(0);
    }

    // A wheel over the rows, as far as it will go, until the last row is drawn.
    await grid.getByText(file.first[0], { exact: true }).hover();
    await expect(async () => {
      await window.mouse.wheel(0, 100_000);
      await expect(last).toBeVisible({ timeout: 1_000 * PACE });
    }).toPass({ timeout: 15_000 * PACE });
    for (const value of file.last) {
      await expect(grid.getByText(value, { exact: true })).toBeVisible();
    }
  });
}

test("the viewer opens a date column fitted to its day, without the midnight", async ({
  window,
}) => {
  const { left } = await placeMidnightPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  await expectDayFitted(activeWebview(window));
});

test("the viewer draws a number cell with its thousands grouped", async ({ window }) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("897,987,987", { exact: true })).toBeVisible();
  // A whole number in a float column has no `.0`, as in the comparison (parity).
  await expect(grid.getByText("1,234,567", { exact: true })).toBeVisible();
  await expect(grid.getByText("1,234,567.0", { exact: true })).toHaveCount(0);
});

test("the viewer wraps long text up to the row-height limit and caps columns at half the grid", async ({
  app,
  front,
  window,
}) => {
  await resize(app, window, 1000);
  const { left } = await placeWrappedTextPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const fourLines = grid.getByText(WRAPPED_FOUR, { exact: true });
  const sevenLines = grid.getByText(WRAPPED_SEVEN, { exact: true });
  const wide = grid.getByText(WRAPPED_WIDE, { exact: true });
  const tail = grid.getByText("tail", { exact: true });

  await expect(fourLines).toBeVisible();
  await expect(sevenLines).toBeVisible();
  await expect(wide).toBeVisible();
  await expect(tail).toBeVisible();
  const expanded = (await fourLines.boundingBox())!.height;
  const capped = (await sevenLines.boundingBox())!;
  const wrappedWide = (await wide.boundingBox())!;
  expect(expanded).toBeGreaterThan(22);
  expect(expanded).toBeLessThanOrEqual(72);
  expect(capped.height).toBe(expanded);
  expect((await tail.boundingBox())!.y).toBeGreaterThanOrEqual(capped.y + capped.height);
  expect(wrappedWide.height).toBeGreaterThan(22);
  expect(wrappedWide.height).toBeLessThanOrEqual(72);
  expect((await tail.boundingBox())!.y).toBeGreaterThanOrEqual(wrappedWide.y + wrappedWide.height);

  const scroll = grid.locator(".scroll");
  const gridBox = (await scroll.boundingBox())!;
  const available = await scroll.evaluate((element) => element.clientWidth);
  const description = grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText("description", { exact: true }) });
  expect((await description.boundingBox())!.width).toBeLessThanOrEqual(available / 2 + 1);

  const id = grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText("id", { exact: true }) });
  const grip = (await id.locator(".grip").boundingBox())!;
  await window.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await window.mouse.down();
  await window.mouse.move(gridBox.x + gridBox.width - 1, grip.y + grip.height / 2, {
    steps: 8,
  });
  await window.mouse.up();
  await expect
    .poll(async () => (await id.boundingBox())!.width)
    .toBeLessThanOrEqual(available / 2 + 1);

  await resize(app, window, 800);
  const narrowerHalf = (await scroll.evaluate((element) => element.clientWidth)) / 2 + 1;
  await expect
    .poll(async () => (await description.boundingBox())!.width)
    .toBeLessThanOrEqual(narrowerHalf);
  await expect.poll(async () => (await id.boundingBox())!.width).toBeLessThanOrEqual(narrowerHalf);
});

/**
 * A viewer is one grid a screen reader can read: named for its file and the
 * file's whole shape, every row headed by the number drawn beside it, and the
 * thousand rows of the parquet counted though a screenful is drawn.
 */
test("a screen reader reads the viewer as a grid of the whole file", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const table = grid.getByRole("grid", { name: `${name}, 1,000 rows, 1 column` });
  await expect(table).toHaveAttribute("aria-rowcount", "1001");
  await expect(table).toHaveAttribute("aria-colcount", "2");
  await expect(table).toMatchAriaSnapshot(`
    - grid:
      - row:
        - columnheader "Row"
        - columnheader "FRUIT"
      - rowgroup:
        - row:
          - rowheader "2"
          - gridcell "apple_banana_mango0"
  `);
});

/**
 * A viewer's editor tab shows the Captain Grid mark as its icon, as a
 * comparison's does.
 */
test("a viewer's editor tab shows the Captain Grid mark", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  const tab = window.getByRole("tab", { name: new RegExp(`^${literal(name)}`), selected: true });
  await expect.poll(() => tabIconOf(tab)).toMatch(/media\/tab\.svg/);
});

/**
 * A viewer's path is drawn as a comparison's is: its folder set apart from its
 * file's name, the name last; and, not being a field, says nothing of Enter.
 */
test("a viewer's path sets its folder apart from its file's name", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  const folder = "nested";
  const nested = join(WORKSPACE, folder);
  mkdirSync(nested, { recursive: true });
  renameSync(join(WORKSPACE, name), join(nested, name));
  try {
    await runCommand(window, "Refresh Explorer");
    await (await explorerItem(window, folder)).click();
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    const shownFolder = grid.getByText(new RegExp(`^${literal(folder)}[\\\\/]$`));
    const shownName = grid.getByText(name, { exact: true });
    await expect(shownFolder).toBeVisible();
    await expect(shownName).toBeVisible();
    expect((await shownName.boundingBox())!.x).toBeGreaterThan(
      (await shownFolder.boundingBox())!.x,
    );
    // A field, which opens what is typed there rather than comparing it.
    const field = grid.getByRole("combobox", { name: "File path", exact: true });
    await field.focus();
    await expect(field).toHaveAccessibleDescription("Enter to open · Esc to cancel");
    await expect(grid.getByText(/Enter to compare/)).toHaveCount(0);
  } finally {
    rmSync(nested, { recursive: true, force: true });
  }
});

/**
 * A viewer's path pointed at another file, typed or browsed for (ADR-0061):
 * read in the same tab, which is named after it, and nothing of the file it
 * replaces comes across — here, the filter. A path with nothing at it, or a
 * file Captain Grid does not read, is refused under the field, what was typed
 * kept, over the file still on screen. The browse dialog opens in the folder
 * of the file on screen.
 */
test("a viewer's path is pointed at another file, typed or browsed for", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  const orders = basename(ORDERS_XLSX);
  const csv = await place(window, SHARED_ROWS_CSV);
  const unread = join(WORKSPACE, await place(window, LICENSE_TXT));
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  const browse = grid.getByRole("button", { name: "Browse for a file", exact: true });
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);

  // Nothing there: refused in words, the text kept, the workbook still filtered.
  await field.fill("missing.csv");
  await field.press("Enter");
  await expect(field).toHaveAccessibleErrorMessage(
    `There is no file at ${join(WORKSPACE, "missing.csv")}.`,
  );
  await expect(field).toHaveValue("missing.csv");
  await expectFiltered(grid);

  // A name, found beside the workbook: the tab is of it now, and the filter went.
  await field.fill(csv);
  await field.press("Enter");
  await expect(window.getByRole("tab", { name: csv, exact: true, selected: true })).toBeVisible();
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await expectRows(grid, [], [...LET_THROUGH, ...HELD_BACK]);
  await expect(filterBox).toHaveValue("");
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveValue(`\u200e${csv}\u200e`);

  // Before its field: left of it, and first in the Tab order.
  const browseBox = (await browse.boundingBox())!;
  const fieldBox = (await field.boundingBox())!;
  expect(browseBox.x + browseBox.width).toBeLessThanOrEqual(fieldBox.x);
  await browse.focus();
  await window.keyboard.press("Tab");
  await expect(field).toBeFocused();

  // Browsed for: opened where the file on screen is; a file it does not read
  // refused under the field, and the workbook picked read in its place.
  await browse.click();
  const dialog = window.locator(".quick-input-widget");
  await expect(dialog.getByRole("textbox")).toHaveValue(
    new RegExp(`^${literal(WORKSPACE)}[\\\\/]?$`, "i"),
  );
  await answerDialog(window, "View a file", unread);
  await expect(field).toHaveAccessibleErrorMessage(/^Captain Grid does not read \.txt files\./);
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await browse.click();
  await answerDialog(window, "View a file", join(WORKSPACE, orders));
  await expect(
    window.getByRole("tab", { name: orders, exact: true, selected: true }),
  ).toBeVisible();
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], ["carol"]);
});

/**
 * A recent path with a folder too long for the list keeps its file's name
 * whole and gives way from the folder's start (ADR-0083). The mouse on an
 * entry does not highlight it, so Enter after it still reads the typed path.
 */
test("a viewer's recent path keeps its name whole, and the mouse does not highlight it", async ({
  window,
}) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  const orders = basename(ORDERS_XLSX);
  const segments = Array.from({ length: 6 }, (_, at) => `exports-${at}-kept-for-a-long-time`);
  const folder = join(...segments);
  mkdirSync(join(WORKSPACE, folder), { recursive: true });
  copyFileSync(join(WORKSPACE, csv), join(WORKSPACE, folder, csv));
  try {
    const { grid } = await openOrders(window);
    const field = grid.getByRole("combobox", { name: "File path", exact: true });
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    await field.fill(join(folder, csv));
    await field.press("Enter");
    await expect(grid.getByText("carol", { exact: true })).toBeVisible();
    await field.fill(join(WORKSPACE, orders));
    await field.press("Enter");
    await expect(
      window.getByRole("tab", { name: orders, exact: true, selected: true }),
    ).toBeVisible();

    // The file in the long folder is offered, and the typed name keeps it there.
    await field.click();
    await expect(list).toBeVisible();
    await field.fill(csv);
    const entry = list.getByRole("option", { name: new RegExp(literal(csv)) });
    await expectRecentCutAndHovered(entry, field, csv, segments.at(-1)!);

    // Enter reads the typed path, the file beside the workbook.
    await window.keyboard.press("Enter");
    await expect(window.getByRole("tab", { name: csv, exact: true, selected: true })).toBeVisible();
    await expect(field).toHaveValue(`‎${csv}‎`);
  } finally {
    rmSync(join(WORKSPACE, segments[0]), { recursive: true, force: true });
  }
});

/**
 * A viewer's path field offers the files read before in the workspace, newest
 * first, in a list under it (ADR-0083). Nothing is highlighted until ↓, and
 * Enter reads the highlighted file as a typed path is read. The file on
 * screen is not offered. The first Esc closes the list and keeps the focus.
 */
test("a viewer's path field offers a recent path, picked with the keyboard", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  const orders = basename(ORDERS_XLSX);
  const { grid } = await openOrders(window);
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  const list = grid.getByRole("listbox", { name: /recent paths?$/ });
  await field.fill(csv);
  await field.press("Enter");
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();

  // A click on the field opens the list, the whole path selected, nothing highlighted.
  await field.click();
  await expect(list).toBeVisible();
  await expect(field).toHaveAttribute("aria-expanded", "true");
  const entries = list.getByRole("option");
  await expect(entries.first()).toContainText(orders);
  await expect(list.getByRole("option", { name: new RegExp(literal(csv)) })).toHaveCount(0);
  await expect(list.getByRole("option", { selected: true })).toHaveCount(0);
  expect(
    await field.evaluate((input: HTMLInputElement) => input.selectionEnd! - input.selectionStart!),
  ).toBe((await field.inputValue()).length);

  // The first Esc closes the list only.
  await window.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(field).toBeFocused();
  await field.blur();

  // ↓ highlights the newest; the field's text stays; Enter reads it.
  await field.click();
  await expect(list).toBeVisible();
  const typed = await field.inputValue();
  await window.keyboard.press("ArrowDown");
  await expect(entries.first()).toHaveAttribute("aria-selected", "true");
  await expect(field).toHaveAttribute(
    "aria-activedescendant",
    (await entries.first().getAttribute("id"))!,
  );
  await expect(field).toHaveValue(typed);
  await window.keyboard.press("Enter");
  await expect(
    window.getByRole("tab", { name: orders, exact: true, selected: true }),
  ).toBeVisible();
  await expect(grid.getByText("Köln", { exact: true }).first()).toBeVisible();
  await expect(list).toBeHidden();
});

/**
 * Shift+Delete removes the highlighted recent path from the list and from the
 * workspace's store, so the field does not offer it on the next focus (spec
 * stories 21–23). Delete only edits the field's text. The highlight goes to
 * the next entry.
 */
test("a viewer's recent path is removed with Shift+Delete", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  const parquet = await place(window, FRUIT_PARQUET);
  const orders = basename(ORDERS_XLSX);
  const { grid } = await openOrders(window);
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  const list = grid.getByRole("listbox", { name: /recent paths?$/ });
  const csvEntry = list.getByRole("option", { name: new RegExp(literal(csv)) });
  await field.fill(csv);
  await field.press("Enter");
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await field.fill(parquet);
  await field.press("Enter");
  await expect(
    window.getByRole("tab", { name: parquet, exact: true, selected: true }),
  ).toBeVisible();

  // Delete edits the text only: the entries stay.
  await field.click();
  await expect(list).toBeVisible();
  const entries = list.getByRole("option");
  await expect(entries.nth(0)).toContainText(csv);
  await expect(entries.nth(1)).toContainText(orders);
  await window.keyboard.press("Delete");
  await expect(field).toHaveValue("");
  await expect(csvEntry).toHaveCount(1);

  // Shift+Delete on the highlight removes it; the highlight goes to the next.
  await window.keyboard.press("ArrowDown");
  await expect(entries.first()).toHaveAttribute("aria-selected", "true");
  await window.keyboard.press("Shift+Delete");
  await expect(csvEntry).toHaveCount(0);
  await expect(entries.first()).toContainText(orders);
  await expect(entries.first()).toHaveAttribute("aria-selected", "true");
  await expect(field).toHaveValue("");

  // Gone on the next focus too, since the host forgot it.
  await window.keyboard.press("Escape");
  await window.keyboard.press("Escape");
  await expect(field).not.toBeFocused();
  await field.click();
  await expect(list).toBeVisible();
  await expect(entries.first()).toContainText(orders);
  await expect(csvEntry).toHaveCount(0);
});

/**
 * Typing in a viewer's path field narrows its recent paths to those that hold
 * the text, with no case match, the matched part marked (ADR-0083). With no
 * match the list closes; text that matches again opens it again.
 */
test("typing in a viewer's path field narrows its recent paths", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  const parquet = await place(window, FRUIT_PARQUET);
  const orders = basename(ORDERS_XLSX);
  const { grid } = await openOrders(window);
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  const list = grid.getByRole("listbox", { name: /recent paths?$/ });
  for (const path of [csv, parquet]) {
    await field.fill(path);
    await field.press("Enter");
    await expect(
      window.getByRole("tab", { name: path, exact: true, selected: true }),
    ).toBeVisible();
  }

  await field.click();
  await expect(list.getByRole("option", { name: new RegExp(literal(csv)) })).toHaveCount(1);
  await window.keyboard.type("ORDE");
  await expect(list.getByRole("option", { name: new RegExp(literal(csv)) })).toHaveCount(0);
  const entry = list.getByRole("option", { name: new RegExp(literal(orders)) });
  await expect(entry.locator("mark")).toHaveText("orde");

  // No match closes the list; text that matches again opens it again.
  await window.keyboard.type("zzz");
  await expect(list).toBeHidden();
  await expect(field).toHaveAttribute("aria-expanded", "false");
  for (let at = 0; at < 3; at++) {
    await window.keyboard.press("Backspace");
  }
  await expect(entry).toBeVisible();

  await window.keyboard.press("ArrowDown");
  await expect(list.getByRole("option", { selected: true })).toHaveAccessibleName(
    new RegExp(literal(orders)),
  );
  await window.keyboard.press("Enter");
  await expect(
    window.getByRole("tab", { name: orders, exact: true, selected: true }),
  ).toBeVisible();
  await expect(grid.getByText("Köln", { exact: true }).first()).toBeVisible();
});

/**
 * *Captain Grid: Viewer* from the palette: a tab with no file, its path field
 * empty over an empty grid, and nothing read until a file is chosen in it. A
 * relative path is found from the workspace folder; once read, the tab is a
 * viewer like any other, named after its file.
 */
test("Captain Grid: Viewer from the palette chooses its file in its tab", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  await runCommand(window, "Captain Grid: Viewer");
  await expect(
    window.getByRole("tab", { name: "Viewer", exact: true, selected: true }),
  ).toBeVisible();
  const grid = activeWebview(window);
  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("placeholder", "Type a path or browse for a file");
  await expect(grid.getByText("Choose a file to view.", { exact: true })).toBeVisible();
  await expect(grid.getByRole("button", { name: "Browse for a file", exact: true })).toBeVisible();
  // No row-number gutter over an empty grid, as in a new comparison; the
  // gutters have no role or text of their own to be found by.
  await expect(grid.locator(".numbers").filter({ visible: true })).toHaveCount(0);

  // Emptied, it stays empty and reads nothing, once the host has answered.
  await field.fill("");
  await field.press("Enter");
  await expect(field).not.toHaveAttribute("aria-busy", "true");
  await expect(field).toHaveValue("");
  await expect(grid.getByText("Choose a file to view.", { exact: true })).toBeVisible();

  await field.fill(csv);
  await field.press("Enter");
  await expect(window.getByRole("tab", { name: csv, exact: true, selected: true })).toBeVisible();
  await expect(grid.getByText("carol", { exact: true })).toBeVisible();
  await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toBeVisible();
  await expect(field).toHaveValue(`\u200e${csv}\u200e`);
});

/**
 * A number column's type word ends where its name and its values end, the
 * header row's number sits at the bottom right of the header on the type
 * words' line, and a row's number is on the line of the row's values, as in
 * each pane of a comparison. The column is wider than its name, as a long
 * number makes it.
 */
test("a viewer's numbers sit on the lines of the names and values beside them", async ({
  window,
}) => {
  const name = "aligned-viewer.csv";
  writeFileSync(
    join(WORKSPACE, name),
    "order_id,customer\n1,Jessop Freight\n2,Iver Chemical\n21000000,Harrow\n",
  );
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("21,000,000", { exact: true })).toBeVisible();
    const off = await numbersOffTheirLines(grid, "left", "order_id", "2");
    expect(off.type, "type word").toBeLessThanOrEqual(1);
    expect(off.header, "header number").toBeLessThanOrEqual(2);
    expect(off.headerRight, "header number's right edge").toBeLessThanOrEqual(1);
    expect(off.row, "row number").toBeLessThanOrEqual(1);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * `captainGrid.firstRowNumber` set by a developer counts an open viewer's rows
 * from that number (ADR-0065): the header's number, the rows', the Header row
 * field and the tag, with nothing read again; and a row typed in the field is
 * the row the grid numbers so.
 */
test("the first row's number set to -1 or 0 counts an open viewer's rows from it", async ({
  window,
}) => {
  const name = "counted-viewer.csv";
  writeFileSync(join(WORKSPACE, name), "Sales report,\nid,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    const header = grid.getByTestId("header-number-left");
    await expect(header).toHaveText("1");
    await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toBeVisible();

    try {
      userSettings({ "captainGrid.firstRowNumber": -1 });
      await expect(header).toHaveText("-1", { timeout: 10_000 * PACE });
      // The first data row is 0, as a DataFrame's index counts.
      await expect(grid.getByRole("rowheader", { name: "0", exact: true })).toBeVisible();
      const readAs = grid.getByRole("button", { name: "Read as" });
      await readAs.click();
      const row = grid.getByRole("spinbutton", { name: "Header row" });
      await expect(row).toHaveValue("-1");
      await expect(row).toHaveAttribute("min", "-1");
      // Row 0 is the real header, the row the grid numbers 0.
      await row.fill("0");
      await row.press("Enter");
      await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
      await expect(header).toHaveText("0");
      await expect(grid.getByRole("rowheader", { name: "1", exact: true })).toBeVisible();
      await expect(readAs.getByText("H0", { exact: true })).toBeVisible();

      userSettings({ "captainGrid.firstRowNumber": 0 });
      await expect(header).toHaveText("1", { timeout: 10_000 * PACE });
      await expect(row).toHaveValue("1");
      await expect(readAs.getByText("H1", { exact: true })).toBeVisible();
      await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toBeVisible();

      await row.fill("0");
      await row.press("Enter");
      await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    } finally {
      userSettings();
    }
    await expect(header).toHaveText("1", { timeout: 10_000 * PACE });
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * How a box is painted, as the eye sees it: its own fill, or the first one
 * behind it, and the marks laid over it. With `y`, what is painted at that
 * height in the box's column instead.
 */
function painted(box: Locator, y?: number): Promise<{ fill: string; marks: string }> {
  return box.evaluate((element, y) => {
    const left = element.getBoundingClientRect().left;
    const start = y === undefined ? element : document.elementFromPoint(left + 2, y)!;
    let fill = "rgba(0, 0, 0, 0)";
    for (let at: Element | null = start; at; at = at.parentElement) {
      fill = getComputedStyle(at).backgroundColor;
      if (fill !== "rgba(0, 0, 0, 0)" && fill !== "transparent") {
        break;
      }
    }
    return { fill, marks: getComputedStyle(start).boxShadow };
  }, y);
}

/**
 * The row-number column sits on a background of its own, so it reads as where
 * a row is rather than one more column of values; the header's corner above it
 * shares it; and a cell selected in its row leaves it as it was.
 */
test("the viewer's row numbers sit on a background of their own", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const number = grid.getByRole("rowheader", { name: "2", exact: true });
  const value = grid.getByRole("gridcell", { name: "alice", exact: true });
  await expect(value).toBeVisible();

  const before = await painted(number);
  const unpicked = await painted(value);
  expect(before.fill).not.toBe(unpicked.fill);
  // The header's corner, level with the names, over the numbers.
  const level = await grid
    .getByTestId("column-header")
    .first()
    .evaluate((name) => {
      const box = name.getBoundingClientRect();
      return box.top + box.height / 2;
    });
  expect((await painted(number, level)).fill).toBe(before.fill);

  await value.click();
  // Off the cell, so what it wears is the selection and not the pointer's shade.
  await window.mouse.move(0, 0);
  // The click has landed once the cell wears the selection.
  await expect.poll(async () => (await painted(value)).marks).not.toBe(unpicked.marks);
  expect(await painted(number)).toEqual(before);
});

/**
 * The vertical scroll bar and the rail are drawn at rest on a Mac too: both
 * use the tab's own scroll bar style (`scrollBarsAtRest`).
 */
test("the scroll bars use the tab's own style", async ({ window }) => {
  const { left } = await placeTallWidePair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "c01 r0", exact: true })).toBeVisible();
  await scrollBarsAtRest(grid, 1);
});

/**
 * While rows are hidden behind the header, the rule below it is firmer, and
 * while columns are hidden behind the row numbers, the rule beside them is
 * (ADR-0112). A scroll back takes each away.
 */
test("the viewer's header and row-number edges are firmer while cells are hidden behind them", async ({
  window,
}) => {
  const { left } = await placeTallWidePair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "c01 r0", exact: true })).toBeVisible();
  await edgesFirmWhileHidden(grid, 1);
});

/**
 * `captainGrid.rowNumbers` turned off takes the row-number column from a viewer
 * already open, and its width goes to the columns; a screen reader still
 * hears each row's number, and the viewer keeps its filter, which Cmd-F still opens. Turned on again, the column comes back.
 */
test("turning the row numbers off and on redraws an open viewer", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const number = grid.getByRole("rowheader", { name: "2", exact: true });
  const value = grid.getByRole("gridcell", { name: "alice", exact: true });
  await expect(number).toBeVisible();
  const numbered = (await value.boundingBox())!.x;

  try {
    userSettings({ "captainGrid.rowNumbers": false });
    // A header only a screen reader finds still says the row's number; no digit is drawn.
    await expect(number).toHaveText("", { timeout: 10_000 * PACE });
    expect((await value.boundingBox())!.x).toBeLessThan(numbered);

    await value.click();
    await window.keyboard.press("ControlOrMeta+f");
    await expect(grid.getByRole("textbox", { name: "Filter" })).toBeFocused();
  } finally {
    userSettings();
  }
  await expect(number).toHaveText("2", { timeout: 10_000 * PACE });
  expect((await value.boundingBox())!.x).toBe(numbered);
});

/**
 * A viewer on a file, and a new viewer still choosing its file, come back
 * after the window reloads (ADR-0063): the file read again, the new one empty.
 */
test("a viewer comes back after the window reloads", async ({ window }) => {
  const csv = await place(window, SHARED_ROWS_CSV);
  await runCommand(window, "Captain Grid: Viewer");
  await expect(
    window.getByRole("tab", { name: "Viewer", exact: true, selected: true }),
  ).toBeVisible();
  await explorerMenu(window, csv, "Open with Captain Grid");
  // A cell clicked, so the focus is in the grid and not in a path field, which keeps F1.
  await activeWebview(window).getByText("carol", { exact: true }).click();

  await runCommand(window, "Developer: Reload Window");

  await window.getByRole("tab", { name: "Viewer", exact: true }).click();
  const chooser = activeWebview(window);
  await expect(chooser.getByRole("combobox", { name: "File path", exact: true })).toHaveValue("");
  await expect(chooser.getByText("Choose a file to view.", { exact: true })).toBeVisible();
  await window.getByRole("tab", { name: csv, exact: true }).click();
  await expect(activeWebview(window).getByText("carol", { exact: true })).toBeVisible();
});

/**
 * A `/view` link with a `reply` id, as an agent's `captain-grid view` sends
 * (ADR-0066): the viewer opens as any other does, and its reply is the file's
 * shape — no cell value — written under that id. The comparison's spec of
 * the same name holds the other side to parity.
 */
test("a link with a reply id opens the viewer and writes its reply", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  const id = randomUUID();

  await openLink(window, "view", { file: join(WORKSPACE, name), reply: id });

  const grid = activeWebview(window);
  await expect(grid.getByText("alice", { exact: true })).toBeVisible();
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      kind: "view",
      link: expect.stringContaining(`/view?file=`),
      rows: 3,
      column_count: 3,
      columns: [
        { name: "id", type: "integer" },
        { name: "name", type: "text" },
        { name: "amount", type: "integer" },
      ],
    });
});

/**
 * A `/view` link with `tab=false`, as `captain-grid view --no-tab` sends: a
 * [[check]] (ADR-0066, amendment *a check gets the reply and opens no tab*).
 * Its reply is the tab call's, and no tab opens. With a viewer of the
 * workbook open behind another tab, a check on another sheet leaves both as
 * they are: the tab in front stays in front, and the viewer stays on its
 * sheet. A sheet the workbook does not have is only a `sheet_not_found`
 * reply. The comparison's spec of the same name holds the other side to
 * parity.
 */
test("a link with tab=false writes the viewer's reply and opens no tab", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  const id = randomUUID();

  await openLink(window, "view", { file: join(WORKSPACE, name), tab: "false", reply: id });

  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      kind: "view",
      link: expect.not.stringContaining("tab="),
      rows: 3,
      column_count: 3,
      columns: [
        { name: "id", type: "integer" },
        { name: "name", type: "text" },
        { name: "amount", type: "integer" },
      ],
    });
  await expect(window.getByRole("tab", { name, exact: true })).toHaveCount(0);

  // A viewer of the workbook on its first sheet, and a viewer of the csv in front of it.
  const workbook = await placeSheets(window, "check-sheets.xlsx", SHEETS.slice(0, 3));
  await openLink(window, "view", { file: join(WORKSPACE, workbook) });
  await expect(activeWebview(window).getByText("on north region", { exact: true })).toBeVisible();
  await openLink(window, "view", { file: join(WORKSPACE, name) });
  const inFront = window.getByRole("tab", { name, exact: true });
  await expect(inFront).toHaveAttribute("aria-selected", "true");

  const east = randomUUID();
  const file = join(WORKSPACE, workbook);
  await openLink(window, "view", { file, sheet: "east region", tab: "false", reply: east });
  await expect
    .poll(() => linkReply(east), { timeout: 15_000 * PACE })
    .toMatchObject({ kind: "view", rows: 1 });
  const missing = randomUUID();
  await openLink(window, "view", { file, sheet: "far region", tab: "false", reply: missing });
  await expect
    .poll(() => linkReply(missing), { timeout: 15_000 * PACE })
    .toMatchObject({ version: 1, error: { code: "sheet_not_found" } });

  await expect(inFront).toHaveAttribute("aria-selected", "true");
  const workbookTab = window.getByRole("tab", { name: workbook, exact: true });
  await expect(workbookTab).toHaveCount(1);
  await workbookTab.click();
  await expect(activeWebview(window).getByText("on north region", { exact: true })).toBeVisible();
});

/**
 * A `/view` link with a `filter`, as Reopen sends for a viewer that had one
 * typed (ADR-0081): the viewer opens with that text in its bar, run, so only
 * the rows it lets through show. The comparison's spec of a link's profile
 * holds the other side to parity.
 */
test("a link's filter opens the viewer with that filter run", async ({ window }) => {
  const file = join(WORKSPACE, "linked-filter.csv");
  writeFileSync(file, "id,name\n1,ann\n2,bob\n3,cy\n");
  const filter = "[name] = bob";

  await openLink(window, "view", { file, filter });

  const grid = activeWebview(window);
  await expect(grid.getByRole("textbox", { name: "Filter" })).toHaveValue(filter);
  await expect(grid.getByRole("gridcell", { name: "bob", exact: true })).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "ann", exact: true })).toHaveCount(0);
  await expect(grid.getByRole("gridcell", { name: "cy", exact: true })).toHaveCount(0);
});

/**
 * A `/view` link with a `sheet`, as `captain-grid view --sheet` sends
 * (ADR-0066): the viewer opens on that sheet, not the first, and a viewer
 * already open on the file moves to it. A sheet the workbook does not have
 * is the engine's `sheet_not_found` reply. The
 * comparison's spec of a link's key and sheet holds the other side to parity.
 */
test("a link's sheet opens the viewer on it, and a sheet not there is a failure", async ({
  window,
}) => {
  const name = await placeSheets(window, "agent-sheets.xlsx", SHEETS.slice(0, 3));
  const id = randomUUID();

  await openLink(window, "view", { file: join(WORKSPACE, name), sheet: "east region", reply: id });

  const grid = activeWebview(window);
  await expect(grid.getByText("on east region", { exact: true })).toBeVisible();
  await expect(
    grid.getByRole("tablist", { name: "Sheets" }).getByRole("tab", { name: "east region" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toMatchObject({
      kind: "view",
      link: expect.stringContaining("&sheet=east%2520region"),
      rows: 1,
    });

  // The tab already open on the file moves to the sheet asked for.
  const again = randomUUID();
  await openLink(window, "view", {
    file: join(WORKSPACE, name),
    sheet: "south region",
    reply: again,
  });
  await expect(grid.getByText("on south region", { exact: true })).toBeVisible();
  await expect
    .poll(() => linkReply(again), { timeout: 15_000 * PACE })
    .toMatchObject({
      kind: "view",
      link: expect.stringContaining("&sheet=south%2520region"),
    });

  const other = await placeSheets(window, "agent-no-sheet.xlsx", SHEETS.slice(0, 2));
  const missing = randomUUID();
  await openLink(window, "view", {
    file: join(WORKSPACE, other),
    sheet: "far region",
    reply: missing,
  });
  await expect
    .poll(() => linkReply(missing), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      error: {
        code: "sheet_not_found",
        message:
          "agent-no-sheet.xlsx has no sheet called far region. It has north region, south region.",
      },
    });
});

test.describe("on a French Mac", () => {
  test.use({ lang: "fr-FR" });

  /**
   * The tab writes every count and row number one way. The window's own locale
   * would write `1 501`, but the file's shape, the filter's count and a row's
   * number all read `1,501` (`numeral.ts`).
   */
  test("the viewer writes its counts and row numbers as 1,501", async ({ window }) => {
    const name = "french-long.csv";
    writeFileSync(join(WORKSPACE, name), longCsv(1500));
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByRole("grid", { name: `${name}, 1,500 rows, 2 columns` })).toBeVisible();
    // The window's own way, which the tab does not take.
    expect(await grid.locator("body").evaluate(() => (1501).toLocaleString())).not.toBe("1,501");

    await runFilter(grid.getByRole("textbox", { name: "Filter" }), "[id] = 1500");

    await expect(grid.getByText("1 of 1,500 rows", { exact: true })).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "1,501", exact: true })).toBeVisible();
  });
});

/**
 * A file that cannot be opened stands a card in the tab, in place of the grid:
 * its edge even all round, and the error icon before its headline.
 */
test("a viewer's file that cannot be opened stands an error card with its icon", async ({
  window,
}) => {
  const name = "damaged-viewer.xlsx";
  writeFileSync(join(WORKSPACE, name), "this is not a workbook");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expectUnopenedCard(grid, `${name} is damaged`);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A thumb dragged far down a long file: the rows where it stops show their
 * values, though no window of them was read before, and a screen reader is
 * still told the whole file's rows.
 */
test("a jump far down a long file shows the values of the rows it lands on", async ({ window }) => {
  const name = "long-viewer.csv";
  writeFileSync(join(WORKSPACE, name), longCsv(50_000));
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const table = grid.getByRole("grid", { name: `${name}, 50,000 rows, 2 columns` });
  await expect(grid.getByRole("gridcell", { name: "v1", exact: true })).toBeVisible();

  await grid.getByTestId("grid-scroll").evaluate((scroll) => {
    scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) * 0.8;
  });

  await expect(
    grid.getByRole("gridcell", { name: /^v(3[6-9]|4[0-4])\d{3}$/ }).first(),
  ).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "v1", exact: true })).toHaveCount(0);
  await expect(table).toHaveAttribute("aria-rowcount", "50001");
});

/**
 * While a viewer is in front, VS Code's status bar shows its [[engine
 * memory]], as a comparison's (ADR-0098).
 */
test("a viewer shows its engine memory in the status bar", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  await expect(activeWebview(window).getByTestId("column-header").first()).toBeVisible();
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY);
});

/**
 * With `captainGrid.showEngineMemory` off, the engine memory is not in the
 * status bar. On again, it comes back for the tab in front without a reload
 * (ADR-0098).
 */
test("the setting hides a viewer's engine memory, and shows it again", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  await expect(activeWebview(window).getByTestId("column-header").first()).toBeVisible();
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY);
  try {
    userSettings({ "captainGrid.showEngineMemory": false });
    await expect(engineMemoryItem(window)).toHaveCount(0, { timeout: 10_000 * PACE });
  } finally {
    userSettings();
  }
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY, { timeout: 10_000 * PACE });
});

/** Rows in the file a read is waited on: its read took 3.4 s in the container, more than the 2 s. */
const SLOW_READ_ROWS = 12_000_000;

/**
 * A read that lasts 2 s says the engine memory on its ghost's clock line,
 * after the file's size and the time, as a comparison's wait does (ADR-0098).
 */
test("a long read's ghost says the engine memory", async ({ window }) => {
  test.setTimeout(120_000);
  const path = join(WORKSPACE, "slow-read.csv");
  writeFileSync(path, "id,n,label\n");
  // In parts: the file is too big to be one string.
  const part = 1_000_000;
  for (let first = 0; first < SLOW_READ_ROWS; first += part) {
    const lines = Array.from(
      { length: part },
      (_, at) => `${first + at},${(first + at) * 2},r${at}`,
    );
    appendFileSync(path, `${lines.join("\n")}\n`);
  }
  // By its link: the explorer can be slow to list a file this big.
  await openLink(window, "view", { file: path });
  const ghost = activeWebview(window).getByRole("status", { name: /^Reading/ });

  await expect(ghost.locator(".ghostclock")).toHaveText(
    /^\S+ [KMG]B · \d+:\d+ · engine (\d{1,3} MB|\d+\.\d GB)$/,
  );
});

/**
 * Each column type has a glyph before its type word, on the Rows page and on
 * the Columns page: int and float share `#`. It is hidden from a screen
 * reader, in the word's ink, and in the mark colour in the active column. A
 * click on the word still opens the column's stats. `comparison-open.spec.ts`
 * checks each pane (parity).
 */
test("a viewer draws a glyph before each column's type word, on both pages", async ({ window }) => {
  const name = await placeTyped(window, "each-type.parquet", EACH_TYPE_FRAME);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const header = (column: string) =>
    grid.getByTestId("column-header").filter({ has: grid.getByText(column, { exact: true }) });
  await expect(header("nested")).toBeVisible();

  expectEachTypeShape(
    await typeGlyphShapes(EACH_TYPE_COLUMNS.map((column) => header(column).locator(".statsword"))),
  );
  await expect(header("int").locator(".statsword")).toContainText("int");

  await grid.getByText("a", { exact: true }).click();
  const active = await inkAndMark(header("text").locator(".typeglyph"));
  expect(active.ink).toBe(active.mark);
  const other = await inkAndMark(header("int").locator(".typeglyph"));
  expect(other.ink).not.toBe(other.mark);

  await header("float").locator(".statsword").click();
  await expectShownInColumns(grid, [statsTable(grid)], "float");

  const table = statsTable(grid);
  expectEachTypeShape(
    await typeGlyphShapes(
      EACH_TYPE_COLUMNS.map((column) => statsTableRow(grid, table, column).locator(".statstypeword")),
    ),
  );
});
