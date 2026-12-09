/** The viewer's UI tests: Save as, orphaned tabs and Reopen. */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { placeTyped, readWorkbook } from "./files.ts";
import {
  expectOrphaned,
  editorTabs,
  pressReopen,
  restartExtensionHost,
  activeWebview,
  expect,
  explorerMenu,
  runCommand,
  test,
  PACE,
  WORKSPACE,
  expectSaveAsHolds,
  expectSaveAsIcon,
  expectSaveAsCommand,
  expectLongSaveCancelled,
  expectOwnFileRefused,
  expectRememberedExcelFalls,
  expectRevealed,
  expectSavedNoticeGoes,
  expectSaveAsKeys,
  saveAsIcon,
  savePanel,
  expectSaveListCut,
  expectSaveListFits,
  saveTo,
  savedNotice,
  pageTab,
} from "./vscode.ts";
import {
  FILTER,
  COUNT,
  LET_THROUGH,
  HELD_BACK,
  openOrders,
  runFilter,
  expectRows,
  expectFiltered,
} from "./viewer-shared.ts";

/**
 * A viewer whose extension host restarted is an [[orphaned tab]] (ADR-0081),
 * as a comparison is: a filter typed in it finds out within a few seconds,
 * and the banner says so in the comparison's words. The rows stay.
 */
test("an orphaned viewer says so when a filter waits, and keeps its rows", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);

  await restartExtensionHost(window);
  await runFilter(filterBox, FILTER);

  await expectOrphaned(grid);
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
});

/**
 * Reopen in an orphaned viewer opens the same file again in its place, with
 * the filter the user typed run, as a comparison's Reopen keeps what was
 * staged (ADR-0081). The orphaned tab is gone.
 */
test("Reopen opens an orphaned viewer again with its filter", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  const before = await editorTabs(window);

  await restartExtensionHost(window);
  await runFilter(filterBox, FILTER);
  await expectOrphaned(grid);
  await pressReopen(window, grid);

  const reopened = activeWebview(window);
  await expect(reopened.getByText(COUNT, { exact: true })).toBeVisible({ timeout: 20_000 * PACE });
  await expectRows(reopened, LET_THROUGH, HELD_BACK);
  await expect(reopened.getByRole("textbox", { name: "Filter" })).toHaveValue(FILTER);
  await expect.poll(() => editorTabs(window)).toEqual(before);
});

/**
 * The Save as icon is drawn at the bar's right end, with its card, and opens
 * its panel under it (spec *save as*, user stories 1–7).
 * `comparison-save-as.spec.ts` checks the comparison's (parity).
 */
test("the viewer's Save as icon has its card and opens its panel under it", async ({ window }) => {
  const { grid } = await openOrders(window);
  await expectSaveAsIcon(grid);
});

/**
 * The viewer's Save as card counts the rows and the columns the grid shows, and
 * the counts follow the filter and a column hidden by hand (spec *one bar*,
 * story 43). `comparison-save-as.spec.ts` checks that a comparison's gives no count
 * (parity).
 */
test("the viewer's Save as card counts the rows and columns the grid shows", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  const headers = grid.getByTestId("column-header");
  const all = await headers.count();
  await expectSaveAsHolds(grid, `3 rows × ${all} columns, as the grid shows them.`);

  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);
  await expectSaveAsHolds(grid, `2 rows × ${all} columns, as the grid shows them.`);

  const customer = headers.filter({ hasText: "customer" });
  await customer.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await expect(customer).toHaveCount(0);
  await expectSaveAsHolds(grid, `2 rows × ${all - 1} columns, as the grid shows them.`);

  await filterBox.selectText();
  await filterBox.press("Backspace");
  await filterBox.press("Enter");
  // The customer column is hidden, so the count going away says the rows are back.
  await expect(grid.getByText(COUNT, { exact: true })).toHaveCount(0);
  await expectSaveAsHolds(grid, `3 rows × ${all - 1} columns, as the grid shows them.`);

  await grid.getByRole("button", { name: "Show 1 hidden column" }).click();
  await expect(customer).toHaveCount(1);
  await expectSaveAsHolds(grid, `3 rows × ${all} columns, as the grid shows them.`);
});

/** The viewer's Save as panel works by keys, and closes as a popover does (parity). */
test("the viewer's Save as panel works by keys, and Escape or a click outside closes it", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await expectSaveAsKeys(window, grid);
});

/**
 * The palette's *Save shown rows as…* and Ctrl+S (ADR-0093) open the viewer's
 * panel, Ctrl+S writes nothing of itself, and a second viewer's panel opens on the last format (spec *save
 * as*, user stories 8, 9, 13). `comparison-save-as.spec.ts` checks the comparison's (parity).
 */
test("the palette and Ctrl+S open the viewer's Save as panel, Ctrl+S writes nothing, and the last format is remembered", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await expectSaveAsCommand(window, grid, join(WORKSPACE, "orders-kept.parquet"), async () => {
    await runCommand(window, "View: Close Editor");
    return (await openOrders(window)).grid;
  });
});

/**
 * Save as writes the rows the filter lets through, in the order on screen, as
 * data: a comma, a header, ISO dates, no thousands separator (spec *save as*,
 * user stories 14–25, 43, 45, 52, 53). The panel says what goes in first, and
 * *Open* opens the file in a viewer. `comparison-save-as.spec.ts` saves one file of a
 * comparison (parity).
 */
test("Save as in a viewer writes the rows the filter lets through as CSV, and opens it", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText(`2 of 3 rows · the filter ${FILTER}`);
  await expect(panel).toContainText("All 8 columns, in the order on screen");
  await expect(panel).toContainText("In the file's own order");
  await expect(panel).toContainText(`orders.shown.csv · in ${WORKSPACE}`);
  const path = join(WORKSPACE, "orders-saved.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to orders-saved.csv.");
    expect(readFileSync(path, "utf8")).toBe(
      [
        "id,customer,city,price,quantity,total,ordered,note",
        "1,Zoë,Köln,10.25,3,30.75,2024-01-15,first order",
        '2,Renée,São Paulo,1234.5,2,2469.0,2024-02-29,"boxed, taped; ""fragile"""',
        "",
      ].join("\n"),
    );
    await savedNotice(window, "Saved 2 rows")
      .getByRole("button", { name: "Open", exact: true })
      .click();
    await expect(window.getByRole("tab", { name: "orders-saved.csv" })).toBeVisible();
    await expectRows(activeWebview(window), LET_THROUGH, HELD_BACK);
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * Save as writes Excel through polars: the sheet is named after the source
 * sheet, the first row is frozen, the column filters are on, and a number and
 * a date stay a number and a date (spec *save as*, user stories 11–12, 38–39,
 * 42). `comparison-save-as.spec.ts` saves one file of a comparison (parity).
 */
test("Save as in a viewer writes Excel, with the source sheet's name, a frozen first row, filters and typed values", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "Excel" }).check();
  await expect(panel).toContainText(`orders.shown.xlsx · in ${WORKSPACE}`);
  const path = join(WORKSPACE, "orders-saved.xlsx");
  rmSync(path, { force: true });
  try {
    const said = "Saved 2 rows to orders-saved.xlsx.";
    await saveTo(window, grid, path, said);
    await expectSavedNoticeGoes(window, said);
    const book = readWorkbook(path);
    expect(book.sheets).toEqual(["Orders"]);
    expect(book.frozen).toBe("A2");
    expect(book.filters).toBe(true);
    expect(book.rows).toHaveLength(3);
    expect(book.rows[1].slice(0, 4)).toEqual([1, "Zoë", "Köln", 10.25]);
    expect(book.rows[1][6]).toBe("2024-01-15 00:00:00");
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * Above 1,048,575 rows Excel is struck through, a note says why and what to do,
 * and the choice falls to Parquet (spec *save as*, user stories 11–12).
 * `comparison-save-as.spec.ts` checks the comparison's (parity).
 */
test("the viewer's Save as panel strikes Excel through for more rows than a sheet holds, and falls to Parquet", async ({
  window,
}) => {
  const name = await placeTyped(window, "big.parquet", "{'id': range(1048576)}");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  // Excel is chosen for a few rows, and the tab remembers the choice.
  await runFilter(filterBox, "[id] < 5");
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "Excel" }).check();
  await panel.press("Escape");
  await expect(panel).toBeHidden();
  await filterBox.selectText();
  await filterBox.press("Backspace");
  await filterBox.press("Enter");
  await saveAsIcon(grid).click();
  await expect(panel.getByRole("radio", { name: "Excel" })).toBeDisabled();
  await expect(panel.getByRole("radio", { name: "Parquet", exact: true })).toBeChecked();
  await expect(panel).toContainText(
    "Excel holds 1,048,575 rows on a sheet; this is 1,048,576. Narrow the rows with a filter, or save as CSV or Parquet.",
  );
  await expect(panel).toContainText(`big.shown.parquet · in ${WORKSPACE}`);
});

/**
 * Save as never writes over the file the tab shows, and says why (spec *save
 * as*, user story 46). `comparison-save-as.spec.ts` checks the comparison's (parity).
 */
test("the viewer's Save as refuses to write over the viewer's own file, and says why", async ({
  window,
}) => {
  const { grid, name } = await openOrders(window);
  await expectOwnFileRefused(window, grid, join(WORKSPACE, name), "Excel");
});

/**
 * A long save shows the rows written in its progress notice, a second save is
 * refused while it runs and the panel says why, and Cancel in the notice
 * leaves no file (spec *save as*, user stories 47–50). `comparison-save-as.spec.ts`
 * checks the comparison's (parity).
 */
test("a long save in a viewer shows its rows written, refuses a second save, and Cancel leaves no file", async ({
  window,
}) => {
  const rows = 1_000_000;
  const name = await placeTyped(
    window,
    "long.parquet",
    `{'id': range(${rows}), 'name': ['row'] * ${rows}, 'price': [1.5] * ${rows}}`,
  );
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "row", exact: true }).first()).toBeVisible();
  await expectLongSaveCancelled(window, grid, join(WORKSPACE, "long-saved.xlsx"));
});

/**
 * Two columns of one name are written `id` and `id#2`, and the panel says so;
 * the Saved notice offers *Reveal* by the system's name for it (spec *save
 * as*, user stories 36, 52). `comparison-save-as.spec.ts` checks the comparison's (parity).
 */
test("the viewer's Save as writes a second id as id#2, says so, and the Saved notice reveals the file", async ({
  window,
}) => {
  writeFileSync(join(WORKSPACE, "twice.csv"), "id,id\n1,2\n3,4\n");
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "twice.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "3", exact: true }).first()).toBeVisible();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText("A second id is written as id#2");
  const path = join(WORKSPACE, "twice-saved.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to twice-saved.csv.");
    expect(readFileSync(path, "utf8")).toBe("id,id#2\n1,2\n3,4\n");
    await expectRevealed(window, "Saved 2 rows to twice-saved.csv.");
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * More than three columns that repeat an earlier name get one line, with the
 * count and each name one time, so that the panel stays short (spec *the Save
 * as panel stays short*, user stories 2, 3). `comparison-save-as.spec.ts` checks the
 * comparison's (parity).
 */
test("the viewer's Save as gives one line for many repeated names, each name one time", async ({
  window,
}) => {
  writeFileSync(
    join(WORKSPACE, "repeats.csv"),
    "greg,greg,greg,greg2,greg2,greg3,greg3\n1,2,3,4,5,6,7\n",
  );
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "repeats.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "7", exact: true }).first()).toBeVisible();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText(
    "4 columns repeat an earlier name and get #2, #3…: greg, greg2, greg3",
  );
  await expect(panel).not.toContainText("A second greg");
  await expectSaveListFits(window, grid);
});

/**
 * A *What goes in* list longer than about six lines scrolls inside the panel,
 * with a fade while more is below, and is a Tab stop; in a tab shorter than
 * the panel, the panel stops at the tab's bottom, and Save stays in view
 * (spec *the Save as panel stays short*, user stories 9–19). Three long
 * repeated names give three lines that wrap. `comparison-save-as.spec.ts` checks the
 * comparison's (parity).
 */
test("the viewer's Save as list stops at about six lines and scrolls, and Save stays in view", async ({
  app,
  window,
}) => {
  const names = ["one", "two", "three"].map((each) => `a_column_name_long_enough_to_wrap_${each}`);
  const header = names.flatMap((name) => [name, name]).join(",");
  writeFileSync(join(WORKSPACE, "long-repeats.csv"), `${header}\n1,2,3,4,5,6\n`);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "long-repeats.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("gridcell", { name: "6", exact: true }).first()).toBeVisible();
  await saveAsIcon(grid).click();
  await expectSaveListCut(app, window, grid);
});

/**
 * A second viewer opens on the last choice the workspace kept, Excel, unless
 * Excel cannot hold its rows: then Excel is struck through, and the choice
 * falls to Parquet (spec *save as*, user stories 12, 13). `comparison-save-as.spec.ts`
 * checks the comparison's (parity).
 */
test("a viewer whose rows Excel cannot hold opens its panel on Parquet, where Excel was the last choice kept", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await saveAsIcon(grid).click();
  await savePanel(grid).getByRole("radio", { name: "Excel" }).check();
  const path = join(WORKSPACE, "orders-kept.xlsx");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 3 rows to orders-kept.xlsx.");
  } finally {
    rmSync(path, { force: true });
  }
  await runCommand(window, "View: Close Editor");
  const name = await placeTyped(window, "big.parquet", "{'id': range(1048576)}");
  await explorerMenu(window, name, "Open with Captain Grid");
  const big = activeWebview(window);
  await expect(big.getByRole("gridcell", { name: "0", exact: true }).first()).toBeVisible();
  await expectRememberedExcelFalls(big);
});

/**
 * On the Columns page, the panel says Save as saves the Rows page's rows, not
 * the stats (spec *save as*, user story 24). A hidden column stays out, and
 * the panel names it.
 */
test("the viewer's Save as panel names a hidden column, and on the Columns page says it saves rows", async ({
  window,
}) => {
  const { grid } = await openOrders(window);
  await grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText("note", { exact: true }) })
    .first()
    .getByRole("button", { name: "⋮" })
    .click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await pageTab(grid, "Columns").click();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText("The rows on the Rows page, not the Columns page's stats");
  await expect(panel).toContainText("7 of 8 columns, in the order on screen");
  await expect(panel).toContainText("note is hidden, so it stays out");
});
