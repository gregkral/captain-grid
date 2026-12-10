/** The viewer's UI tests: opening a file, the paths, the links, a reload, the drawing of cells and the rest. */
import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import {
  FRUIT_PARQUET,
  LICENSE_TXT,
  ORDERS_XLSX,
  place,
  placeSheets,
  placeUnnamedPair,
  placeWrappedTextPair,
  SHARED_ROWS_CSV,
  WRAPPED_FOUR,
  WRAPPED_SEVEN,
  WRAPPED_WIDE,
  longCsv,
} from "./files.ts";
import {
  activeWebview,
  answerDialog,
  tabIconOf,
  engineMemoryItem,
  ENGINE_MEMORY,
  expect,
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

/** The title bar of the group in front: the buttons VS Code draws for the tab there. */
const titleBar = (window: Page): Locator =>
  window.locator(".editor-group-container.active .editor-actions");

/** The title bar's *Open as Text*, which only a viewer of a text table has (ADR-0076). */
const openAsText = (window: Page): Locator =>
  titleBar(window).getByRole("button", { name: "Open as Text", exact: true });

test("a viewer has no Swap Sides", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);

  /**
   * *Swap Sides* is a comparison's alone: a viewer has one side (ADR-0067), and
   * no divider for the button to stand on (ADR-0070).
   */
  await test.step("a viewer has no Swap Sides", async () => {
    await expect(grid.getByTestId("column-header").first()).toBeVisible();
    const buttons = window.locator(".editor-group-container.active .editor-actions");
    await expect(buttons.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
    await expect(buttons.getByRole("button", { name: "Swap Sides" })).toHaveCount(0);
    await expect(grid.getByRole("button", { name: "Swap Sides" })).toHaveCount(0);
  });

  /**
   * `captainGrid.rowNumbers` turned off takes the row-number column from a viewer
   * already open, and its width goes to the columns; a screen reader still
   * hears each row's number, and the viewer keeps its filter, which Cmd-F still opens. Turned on again, the column comes back.
   */
  await test.step("turning the row numbers off and on redraws an open viewer", async () => {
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
   * *Open as Text*, just left of Help, opens the viewer's csv in VS Code's text
   * editor as the tab in front (ADR-0076).
   */
  await test.step("Open as Text in the title bar opens a csv viewer's file in the text editor", async () => {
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

test("a csv opens in the viewer and scrolls to its last row", async ({ window }) => {
  const name = await place(window, SHARED_ROWS_CSV);

  await explorerMenu(window, name, "Open with Captain Grid");

  const grid = activeWebview(window);
  const columns = [
    ["id", "int"],
    ["name", "text"],
    ["amount", "int"],
  ];
  await expect(grid.getByTestId("column-header")).toHaveCount(columns.length);
  for (const [column, type] of columns) {
    const header = grid
      .getByTestId("column-header")
      .filter({ has: grid.getByText(column, { exact: true }) });
    await expect(header).toHaveCount(1);
    await expect(header.getByText(type, { exact: true })).toBeVisible();
  }

  // Only a workbook has sheets to draw as tabs in the foot.
  await expect(grid.getByRole("tablist", { name: "Sheets" })).toHaveCount(0);
  await expect(grid.getByText("alice", { exact: true })).toBeVisible();

  // A wheel over the rows, as far as it will go, until the last row is drawn.
  await grid.getByText("alice", { exact: true }).hover();
  await expect(async () => {
    await window.mouse.wheel(0, 100_000);
    await expect(grid.getByText("carol", { exact: true })).toBeVisible({ timeout: 1_000 * PACE });
  }).toPass({ timeout: 15_000 * PACE });
  await expect(grid.getByText("30", { exact: true })).toBeVisible();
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

test("a screen reader reads the viewer as a grid of the whole file", async ({ window }) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);

  /**
   * A viewer is one grid a screen reader can read: named for its file and the
   * file's whole shape, every row headed by the number drawn beside it, and the
   * thousand rows of the parquet counted though a screenful is drawn.
   */
  await test.step("a screen reader reads the viewer as a grid of the whole file", async () => {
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
   * A viewer's editor tab shows the Captain Grid mark as its icon. One host
   * function (`tabIcon`) gives it to both kinds of tab, so only this side
   * checks it (ADR-0117).
   */
  await test.step("a viewer's editor tab shows the Captain Grid mark", async () => {
    const tab = window.getByRole("tab", { name: new RegExp(`^${literal(name)}`), selected: true });
    await expect.poll(() => tabIconOf(tab)).toMatch(/media\/tab\.svg/);
  });

  /**
   * With `captainGrid.showEngineMemory` off, the engine memory is not in the
   * status bar. On again, it comes back for the tab in front without a reload
   * (ADR-0098). Before the setting goes off, the item shows the viewer's
   * [[engine memory]] while the viewer is in front.
   */
  await test.step("the setting hides a viewer's engine memory, and shows it again", async () => {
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
 * A `/view` link with a `sheet`, as `captain-grid view --sheet` sends
 * (ADR-0066): the viewer opens on that sheet, not the first, and a viewer
 * already open on the file moves to it. A sheet the workbook does not have
 * is the engine's `sheet_not_found` reply. One link
 * code opens both tabs, so the comparison has no link test of its own for it.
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
