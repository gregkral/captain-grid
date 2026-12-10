/** The comparison's UI tests: Save as, orphaned tabs and Reopen. */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readWorkbook, placeSavePair, UNEVEN_BLOCK } from "./files.ts";
import {
  activeWebview,
  differencesOnly,
  counted,
  expect,
  expectNotOrphaned,
  editorTabs,
  pressReopen,
  expectOrphaned,
  restartExtensionHost,
  runCommand,
  test,
  PACE,
  WORKSPACE,
  expectSaveAsIcon,
  expectOwnFileRefused,
  expectRevealed,
  expectSaveAsKeys,
  saveAsIcon,
  savePanel,
  saveTo,
} from "./vscode.ts";
import { COUNTS, compare, runs, compareFiles, header } from "./comparison-shared.ts";

test("the comparison's Save as icon has its card and opens its panel under it", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);

  /**
   * The Save as icon is drawn at the bar's right end, with its card, and opens
   * its panel under it (spec *save as*, user stories 1–7). One code draws it on
   * both sides, so only this side checks it (ADR-0117).
   */
  await test.step("the comparison's Save as icon has its card and opens its panel under it", async () => {
    await expectSaveAsIcon(grid);
  });

  /**
   * The comparison's Save as panel works by keys, and closes as a popover does.
   * One code draws it on both sides, so only this side checks it (ADR-0117).
   */
  await test.step("the comparison's Save as panel works by keys, and Escape or a click outside closes it", async () => {
    await expectSaveAsKeys(window, grid);
  });
});

test("Save as in a comparison writes the difference file as CSV, first of the choices", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);

  /**
   * The comparison's first choice is the difference file: each changed pair on
   * two lines, the left file's row over the right's, an added or removed row on
   * one, and `_change`, `_file` and `_columns` first (spec *save as*, user
   * stories 16, 27–32, 43). *Differences* is lit, so the unchanged rows stay out,
   * and the panel says so.
   */
  await test.step("Save as in a comparison writes the difference file as CSV, first of the choices", async () => {
    await saveAsIcon(grid).click();
    const panel = savePanel(grid);
    const choice = panel.getByRole("radio", { name: "Both tables, as one difference file" });
    await expect(choice).toBeChecked();
    await expect(panel.locator(".saveoption").first()).toContainText(
      "Both tables, as one difference file4 rows",
    );
    await expect(panel).toContainText(
      "3 row pairs, a pair on two lines, the left file's row first",
    );
    await expect(panel).toContainText("· 1 changed, 1 added, 1 removed");
    await expect(panel).toContainText("2 unchanged rows stay out: the switch is off");
    await expect(panel).toContainText("6 columns, with _change, _file and _columns first");
    await expect(panel).toContainText(`save-left-vs-save-right.csv · in ${WORKSPACE}`);
    const path = join(WORKSPACE, "save-difference.csv");
    rmSync(path, { force: true });
    try {
      await saveTo(window, grid, path, "Saved 4 rows to save-difference.csv.");
      expect(readFileSync(path, "utf8")).toBe(
        "_change,_file,_columns,id,name,price\n" +
          "changed,save-left.csv,name,2,bob,2.5\n" +
          "changed,save-right.csv,name,2,bobby,2.5\n" +
          "removed,save-left.csv,,4,dee,4.5\n" +
          "added,save-right.csv,,5,eve,5.5\n",
      );
    } finally {
      rmSync(path, { force: true });
    }
  });

  /**
   * The difference file as Excel keeps the tab's colours by conditional formats:
   * a changed cell gold, an unimportant difference underlined, a removed row
   * red, an added row green. Its sheet is `difference`, its first row frozen and
   * its filters on. The unimportant columns of each line are in one more column,
   * hidden (spec *save as*, user stories 37–39). A viewer has no difference file.
   */
  await test.step("Save as in a comparison writes the difference file as Excel, with the tab's colours", async () => {
    await saveAsIcon(grid).click();
    const panel = savePanel(grid);
    await expect(
      panel.getByRole("radio", { name: "Both tables, as one difference file" }),
    ).toBeChecked();
    await panel.getByRole("radio", { name: "Excel" }).check();
    await expect(panel).toContainText(`save-left-vs-save-right.xlsx · in ${WORKSPACE}`);
    const path = join(WORKSPACE, "save-difference.xlsx");
    rmSync(path, { force: true });
    try {
      await saveTo(window, grid, path, "Saved 4 rows to save-difference.xlsx.");
      const book = readWorkbook(path);
      expect(book.sheets).toEqual(["difference"]);
      expect(book.frozen).toBe("A2");
      expect(book.filters).toBe(true);
      expect(book.rows).toEqual([
        ["_change", "_file", "_columns", "id", "name", "price", "_unimportant"],
        ["changed", "save-left.csv", "name", 2, "bob", 2.5, null],
        ["changed", "save-right.csv", "name", 2, "bobby", 2.5, null],
        ["removed", "save-left.csv", null, 4, "dee", 4.5, null],
        ["added", "save-right.csv", null, 5, "eve", 5.5, null],
      ]);
      expect(book.hidden).toEqual(["G"]);
      expect(book.colours.toSorted()).toEqual([
        ["A2:F5", "FFE0F2E3"],
        ["A2:F5", "FFFCE6E3"],
        ["D2:F5", "FF8F6914"],
        ["D2:F5", "FFFFE699"],
      ]);
    } finally {
      rmSync(path, { force: true });
    }
  });

  /**
   * Save as in a comparison writes one file's shown rows, with that file's own
   * columns and no `_` columns (spec *save as*, user stories 8–13, 26). With
   * *Differences* lit, the unchanged rows stay out, and the panel says so.
   * `viewer-save-as.spec.ts` saves a viewer's rows: each side asks its engine by
   * its own question (ADR-0117).
   */
  await test.step("Save as in a comparison writes the right file's shown rows as CSV", async () => {
    await saveAsIcon(grid).click();
    const panel = savePanel(grid);
    // The Excel the step before chose is remembered: CSV is chosen again.
    await panel.getByRole("radio", { name: "CSV", exact: true }).check();
    await panel.getByRole("radio", { name: "save-left.csv only" }).check();
    await expect(panel).toContainText("2 rows of save-left.csv · 1 changed, 1 removed");
    await panel.getByRole("radio", { name: "save-right.csv only" }).check();
    await expect(panel).toContainText("2 rows of save-right.csv · 1 changed, 1 added");
    await expect(panel).toContainText("2 unchanged rows stay out: the switch is off");
    await expect(panel).toContainText(`save-right.shown.csv · in ${WORKSPACE}`);
    const path = join(WORKSPACE, "save-right-saved.csv");
    rmSync(path, { force: true });
    try {
      await saveTo(window, grid, path, "Saved 2 rows to save-right-saved.csv.");
      expect(readFileSync(path, "utf8")).toBe("id,name,price\n2,bobby,2.5\n5,eve,5.5\n");
    } finally {
      rmSync(path, { force: true });
    }
  });

  /**
   * A run of unchanged rows opened in place goes in, in the order on screen,
   * and the panel says so (spec *save as*, user stories 15, 20). A viewer has
   * no runs.
   */
  await test.step("Save as in a comparison writes the rows of a run opened in place, and the panel says so", async () => {
    await runs(grid).getByRole("button", { name: "1 unchanged row", exact: true }).first().click();
    await saveAsIcon(grid).click();
    const panel = savePanel(grid);
    await panel.getByRole("radio", { name: "CSV", exact: true }).check();
    await panel.getByRole("radio", { name: "save-left.csv only" }).check();
    await expect(panel).toContainText("The rows of the 1 run opened in place");
    await expect(panel).toContainText("3 rows of save-left.csv");
    const path = join(WORKSPACE, "save-left-opened.csv");
    rmSync(path, { force: true });
    try {
      await saveTo(window, grid, path, "Saved 3 rows to save-left-opened.csv.");
      expect(readFileSync(path, "utf8")).toBe("id,name,price\n1,ann,1.5\n2,bob,2.5\n4,dee,4.5\n");
    } finally {
      rmSync(path, { force: true });
    }
  });

  /**
   * Save as never writes over a file the tab shows, and says why (spec *save
   * as*, user story 46). `viewer-save-as.spec.ts` checks the viewer's: each side
   * gives its own list of the files it shows (ADR-0117).
   */
  await test.step("the comparison's Save as refuses to write over the left file, and says why", async () => {
    await expectOwnFileRefused(window, grid, join(WORKSPACE, left), "CSV");
  });
});

/**
 * Two columns of one name are written `name` and `name#2`, and the panel says
 * so; the Saved notice offers *Reveal* by the system's name for it (spec
 * *save as*, user stories 36, 52). One code names the columns and draws the
 * notice on both sides, so only this side checks it (ADR-0117).
 */
test("the comparison's Save as writes a second name as name#2, says so, and the Saved notice reveals the file", async ({
  window,
}) => {
  const left = join(WORKSPACE, "twice-left.csv");
  const right = join(WORKSPACE, "twice-right.csv");
  writeFileSync(left, "id,name,name\n1,a,b\n2,c,d\n");
  writeFileSync(right, "id,name,name\n1,a,x\n2,c,d\n");
  const grid = await compareFiles(window, left, right);
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText("A second name is written as name#2");
  const path = join(WORKSPACE, "twice-difference.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to twice-difference.csv.");
    expect(readFileSync(path, "utf8")).toBe(
      "_change,_file,_columns,id,name,name#2\n" +
        "changed,twice-left.csv,name#2,1,a,b\n" +
        "changed,twice-right.csv,name#2,1,a,x\n",
    );
    await expectRevealed(window, "Saved 2 rows to twice-difference.csv.");
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * Reopen in an [[orphaned tab]] (ADR-0081) opens the same pair in a new tab,
 * in the orphaned tab's place: in its editor group, the second, between the
 * tabs around it. The columns the user staged are ignored; the orphaned tab
 * is gone.
 */
test("Reopen opens an orphaned comparison again in its place, with what was staged", async ({
  window,
}) => {
  const left = join(WORKSPACE, "reopen-left.csv");
  const right = join(WORKSPACE, "reopen-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,region\n1,anne,east\n2,rob,west\n");
  const label = "reopen-left.csv ↔ reopen-right.csv";
  // A tab in the first group, and one moved into a second, where the pair opens.
  await runCommand(window, "File: New Untitled Text File");
  await runCommand(window, "File: New Untitled Text File");
  await runCommand(window, "View: Move Editor into Next Group");
  const grid = await compareFiles(window, left, right);
  const secondGroup = window.locator(".editor-group-container").last();
  await expect(secondGroup.getByRole("tab", { name: label })).toHaveCount(1);
  await expect(grid.getByRole("gridcell", { name: "east", exact: true })).toBeVisible();
  await runCommand(window, "File: New Untitled Text File");
  await window.getByRole("tab", { name: label }).click();
  const before = await editorTabs(window);

  await restartExtensionHost(window);
  for (const column of ["name", "region"]) {
    await header(grid, column).getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: new RegExp(`^Ignore ${column}:`) }).click();
  }
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await expectOrphaned(grid);
  await pressReopen(window, grid);

  const reopened = activeWebview(window);
  await expect(
    reopened.getByText(
      "Differing only in columns set to ignored: name in 2 rows, region in 2 rows.",
    ),
  ).toBeVisible({ timeout: 20_000 * PACE });
  await expectNotOrphaned(reopened);
  await expect(window.getByRole("tab", { name: label })).toHaveCount(1);
  await expect(secondGroup.getByRole("tab", { name: label })).toHaveCount(1);
  await expect.poll(() => editorTabs(window)).toEqual(before);
});
