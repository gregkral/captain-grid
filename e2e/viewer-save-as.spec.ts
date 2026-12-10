/** The viewer's UI tests: Save as, orphaned tabs and Reopen. */
import { readFileSync, rmSync } from "node:fs";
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
  expectSaveAsCommand,
  expectLongSaveCancelled,
  expectOwnFileRefused,
  expectSavedNoticeGoes,
  saveAsIcon,
  savePanel,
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

test("an orphaned viewer says so when a filter waits, and keeps its rows", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  const before = await editorTabs(window);

  await restartExtensionHost(window);
  await runFilter(filterBox, FILTER);

  /**
   * A viewer whose extension host restarted is an [[orphaned tab]] (ADR-0081),
   * as a comparison is: a filter typed in it finds out within a few seconds,
   * and the banner says so in the comparison's words. The rows stay. One code
   * in the tab finds an orphaned tab on both sides, so only this side checks a
   * filter that waits (ADR-0117).
   */
  await test.step("an orphaned viewer says so when a filter waits, and keeps its rows", async () => {
    await expectOrphaned(grid);
    await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
  });

  /**
   * Reopen in an orphaned viewer opens the same file again in its place, with
   * the filter the user typed run, as a comparison's Reopen keeps what was
   * staged (ADR-0081). The orphaned tab is gone.
   */
  await test.step("Reopen opens an orphaned viewer again with its filter", async () => {
    await pressReopen(window, grid);

    const reopened = activeWebview(window);
    await expect(reopened.getByText(COUNT, { exact: true })).toBeVisible({ timeout: 20_000 * PACE });
    await expectRows(reopened, LET_THROUGH, HELD_BACK);
    await expect(reopened.getByRole("textbox", { name: "Filter" })).toHaveValue(FILTER);
    await expect.poll(() => editorTabs(window)).toEqual(before);
  });
});

test("the viewer's Save as card counts the rows and columns the grid shows", async ({ window }) => {
  const { grid, filterBox, name } = await openOrders(window);

  /**
   * The viewer's Save as card counts the rows and the columns the grid shows, and
   * the counts follow the filter and a column hidden by hand (spec *one bar*,
   * story 43). A comparison's card gives no count: `node --test` checks it over
   * `gridCounts` (`src/view/save-as.test.ts`).
   */
  await test.step("the viewer's Save as card counts the rows and columns the grid shows", async () => {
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

  /**
   * Save as writes the rows the filter lets through, in the order on screen, as
   * data: a comma, a header, ISO dates, no thousands separator (spec *save as*,
   * user stories 14–25, 43, 45, 52, 53). The panel says what goes in first, and
   * *Open* opens the file in a viewer. `comparison-save-as.spec.ts` saves one file of a
   * comparison: each side asks its engine by its own question (ADR-0117).
   */
  await test.step("Save as in a viewer writes the rows the filter lets through as CSV, and opens it", async () => {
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
      // The saved file's tab is closed, so that the next steps are in the orders' tab.
      await runCommand(window, "View: Close Editor");
      await expect(window.getByRole("tab", { name: "orders-saved.csv" })).toHaveCount(0);
    } finally {
      rmSync(path, { force: true });
    }
  });

  /**
   * Save as never writes over the file the tab shows, and says why (spec *save
   * as*, user story 46). `comparison-save-as.spec.ts` checks the comparison's: each
   * side gives its own list of the files it shows (ADR-0117).
   */
  await test.step("the viewer's Save as refuses to write over the viewer's own file, and says why", async () => {
    await expectOwnFileRefused(window, grid, join(WORKSPACE, name), "Excel");
  });
});

test("Save as in a viewer writes Excel, with the source sheet's name, a frozen first row, filters and typed values", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  /**
   * Save as writes Excel through polars: the sheet is named after the source
   * sheet, the first row is frozen, the column filters are on, and a number and
   * a date stay a number and a date (spec *save as*, user stories 11–12, 38–39,
   * 42). `comparison-save-as.spec.ts` writes one file of a comparison as
   * Excel too: each side asks its engine by its own question (ADR-0117).
   */
  await test.step("Save as in a viewer writes Excel, with the source sheet's name, a frozen first row, filters and typed values", async () => {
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
   * On the Columns page, the panel says Save as saves the Rows page's rows, not
   * the stats (spec *save as*, user story 24). A hidden column stays out, and
   * the panel names it. One code draws it on both sides, so only this side
   * checks it (ADR-0117).
   */
  await test.step("the viewer's Save as panel names a hidden column, and on the Columns page says it saves rows", async () => {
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
});

/**
 * The palette's *Save shown rows as…* and Ctrl+S (ADR-0093) open the viewer's
 * panel, Ctrl+S writes nothing of itself, and a second viewer's panel opens on the last format (spec *save
 * as*, user stories 8, 9, 13). `comparison-save-as.spec.ts` checks the comparison's:
 * Ctrl+S's `when` clause names each tab's webview, and each kind of tab keeps
 * its own last choice (ADR-0117).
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
 * A long save shows the rows written in its progress notice, a second save is
 * refused while it runs and the panel says why, and Cancel in the notice
 * leaves no file (spec *save as*, user stories 47–50). `comparison-save-as.spec.ts`
 * checks the comparison's: each side's engine starts and cancels its save by
 * its own question (ADR-0117).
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
