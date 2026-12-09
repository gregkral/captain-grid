/** The comparison's UI tests: Save as, orphaned tabs and Reopen. */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator } from "@playwright/test";
import {
  placeBigPair,
  readWorkbook,
  placeSavePair,
  placeMixedSavePair,
  UNEVEN_BLOCK,
} from "./files.ts";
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
  openLink,
  runCommand,
  statusTab,
  test,
  userSettings,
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
  pageTab,
} from "./vscode.ts";
import {
  COUNTS,
  changedInGit,
  COMPARISON_FILTER,
  compareFiltered,
  compare,
  runs,
  compareFiles,
  header,
} from "./comparison-shared.ts";

/**
 * The Save as icon is drawn at the bar's right end, with its card, and opens
 * its panel under it (spec *save as*, user stories 1–7).
 * `viewer-save-as.spec.ts` checks the viewer's (parity).
 */
test("the comparison's Save as icon has its card and opens its panel under it", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectSaveAsIcon(grid);
});

/**
 * The comparison's Save as card says the file holds what the grid shows, with
 * no count: its rows are pairs, whose number answers nothing (ADR-0062), and the
 * panel counts each choice (spec *one bar*, story 44). `viewer-save-as.spec.ts` checks the viewer's counts (parity).
 */
test("the comparison's Save as card says what the grid shows, with no count", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const card = await expectSaveAsHolds(grid, "What the grid shows.");
  await expect(card).not.toContainText("×");
});

/** The comparison's Save as panel works by keys, and closes as a popover does (parity). */
test("the comparison's Save as panel works by keys, and Escape or a click outside closes it", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectSaveAsKeys(window, grid);
});

/**
 * On the Columns page, the comparison's panel says Save as saves the Rows
 * page's rows, not the stats (spec *columns page*, user story 24).
 * `viewer-save-as.spec.ts` checks the viewer's (parity).
 */
test("on the Columns page, the comparison's Save as panel says it saves rows", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await pageTab(grid, "Columns").click();
  await saveAsIcon(grid).click();
  await expect(savePanel(grid)).toContainText(
    "The rows on the Rows page, not the Columns page's stats",
  );
});

/**
 * The palette's *Save shown rows as…* and Ctrl+S (ADR-0093) open the
 * comparison's panel, Ctrl+S writes nothing of itself, and a second comparison's panel opens on the last format and
 * *What* choice (spec *save as*, user stories 8, 9, 13). `viewer-save-as.spec.ts`
 * checks the viewer's (parity).
 */
test("the palette and Ctrl+S open the comparison's Save as panel, Ctrl+S writes nothing, and the last choices are remembered", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const compareSaved = () => compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const grid = await compareSaved();
  await expectSaveAsCommand(
    window,
    grid,
    join(WORKSPACE, "save-kept.parquet"),
    compareSaved,
    "save-right.csv only",
  );
});

/**
 * Save as in a comparison writes one file's shown rows, with that file's own
 * columns and no `_` columns (spec *save as*, user stories 8–13, 26). With
 * *Differences* lit, the unchanged rows stay out, and the panel says so.
 * `viewer-save-as.spec.ts` saves a viewer's rows (parity).
 */
test("Save as in a comparison writes the right file's shown rows as CSV", async ({ window }) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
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
 * Save as writes one file of a comparison as Excel: the sheet is `data` for a
 * file with no sheets, the first row is frozen, the column filters are on
 * (spec *save as*, user stories 11–12, 38–39). `viewer-save-as.spec.ts` saves a
 * viewer's rows as Excel (parity).
 */
test("Save as in a comparison writes the right file's shown rows as Excel", async ({ window }) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "save-right.csv only" }).check();
  await panel.getByRole("radio", { name: "Excel" }).check();
  await expect(panel).toContainText(`save-right.shown.xlsx · in ${WORKSPACE}`);
  const path = join(WORKSPACE, "save-right-saved.xlsx");
  rmSync(path, { force: true });
  try {
    const said = "Saved 2 rows to save-right-saved.xlsx.";
    await saveTo(window, grid, path, said);
    await expectSavedNoticeGoes(window, said);
    const book = readWorkbook(path);
    expect(book.sheets).toEqual(["data"]);
    expect(book.frozen).toBe("A2");
    expect(book.filters).toBe(true);
    expect(book.rows).toEqual([
      ["id", "name", "price"],
      [2, "bobby", 2.5],
      [5, "eve", 5.5],
    ]);
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * With *All* lit, a file of more rows than a sheet holds has Excel struck
 * through, and the note says to press *Differences*; with *Differences* lit,
 * Excel is offered again (spec *save as*, user stories 11–12).
 * `viewer-save-as.spec.ts` checks the viewer's (parity).
 */
test("the comparison's Save as panel strikes Excel through for more rows than a sheet holds, until Differences is lit", async ({
  window,
}) => {
  const { left, right } = await placeBigPair(window, 1_048_576);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  // Excel is chosen for the one row that differs, and the tab remembers the choice.
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "Excel" }).check();
  await panel.press("Escape");
  await expect(panel).toBeHidden();
  await statusTab(grid, "All").click();
  await saveAsIcon(grid).click();
  await expect(panel.getByRole("radio", { name: "Excel" })).toBeDisabled();
  await expect(panel.getByRole("radio", { name: "Parquet", exact: true })).toBeChecked();
  await expect(panel).toContainText(
    "Excel holds 1,048,575 rows on a sheet; this is 2,097,152. Press Differences, or save as CSV or Parquet.",
  );
  await panel.press("Escape");
  await statusTab(grid, "Differences").click();
  await saveAsIcon(grid).click();
  await expect(panel.getByRole("radio", { name: "Excel" })).toBeEnabled();
});

/**
 * The comparison's first choice is the difference file: each changed pair on
 * two lines, the left file's row over the right's, an added or removed row on
 * one, and `_change`, `_file` and `_columns` first (spec *save as*, user
 * stories 16, 27–32, 43). *Differences* is lit, so the unchanged rows stay out,
 * and the panel says so.
 */
test("Save as in a comparison writes the difference file as CSV, first of the choices", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  const choice = panel.getByRole("radio", { name: "Both tables, as one difference file" });
  await expect(choice).toBeChecked();
  await expect(panel.locator(".saveoption").first()).toContainText(
    "Both tables, as one difference file4 rows",
  );
  await expect(panel).toContainText("3 row pairs, a pair on two lines, the left file's row first");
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
test("Save as in a comparison writes the difference file as Excel, with the tab's colours", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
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
 * In the difference file a column whose type is not the same in the two files
 * is text, and the panel says so; a pressed column count keeps only its rows,
 * and the panel names it (spec *save as*, user stories 17, 32, 33).
 */
test("the difference file writes a column of two types as text, and a pressed count keeps its rows", async ({
  window,
}) => {
  const { left, right } = await placeMixedSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  // Both panes draw a column's count: the left pane's is the first.
  const count = grid.locator('.differing.changed[data-key="price"]').first();
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText(
    "price is text here: its type is not the same in the two files",
  );
  await expect(panel).toContainText("Only the rows the changed count of price holds");
  await expect(panel).toContainText("1 row pair, a pair on two lines");
  const path = join(WORKSPACE, "mixed-difference.csv");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to mixed-difference.csv.");
    expect(readFileSync(path, "utf8")).toBe(
      "_change,_file,_columns,id,name,price,qty\n" +
        "changed,mixed-left.csv,price,2,bob,gg,2\n" +
        "changed,mixed-right.csv,price,2,bob,2.5,2\n",
    );
  } finally {
    rmSync(path, { force: true });
  }
});

/**
 * Save as never writes over a file the tab shows, and says why (spec *save
 * as*, user story 46). `viewer-save-as.spec.ts` checks the viewer's (parity).
 */
test("the comparison's Save as refuses to write over the left file, and says why", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await expectOwnFileRefused(window, grid, join(WORKSPACE, left), "CSV");
});

/**
 * A long save shows the rows written in its progress notice, a second save is
 * refused while it runs and the panel says why, and Cancel in the notice
 * leaves no file (spec *save as*, user stories 47–50). `viewer-save-as.spec.ts`
 * checks the viewer's (parity).
 */
test("a long save in a comparison shows its rows written, refuses a second save, and Cancel leaves no file", async ({
  window,
}) => {
  const { left, right } = await placeBigPair(window, 1_000_000);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  // Differences and back to All: All is lit once the comparison is open.
  await differencesOnly(grid);
  await statusTab(grid, "All").click();
  await expectLongSaveCancelled(
    window,
    grid,
    join(WORKSPACE, "big-left-saved.xlsx"),
    "big-left.parquet only",
  );
});

/**
 * Two columns of one name are written `name` and `name#2`, and the panel says
 * so; the Saved notice offers *Reveal* by the system's name for it (spec
 * *save as*, user stories 36, 52). `viewer-save-as.spec.ts` checks the viewer's (parity).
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
 * More than three columns that repeat an earlier name get one line, with the
 * count and each name one time, so that the panel stays short (spec *the Save
 * as panel stays short*, user stories 2, 3). `viewer-save-as.spec.ts` checks the
 * viewer's (parity).
 */
test("the comparison's Save as gives one line for many repeated names, each name one time", async ({
  window,
}) => {
  const left = join(WORKSPACE, "repeats-left.csv");
  const right = join(WORKSPACE, "repeats-right.csv");
  const header = "id,greg,greg,greg,greg2,greg2,greg3,greg3\n";
  writeFileSync(left, `${header}1,a,b,c,d,e,f,g\n2,h,i,j,k,l,m,n\n`);
  writeFileSync(right, `${header}1,a,b,c,d,e,f,x\n2,h,i,j,k,l,m,n\n`);
  const grid = await compareFiles(window, left, right);
  // All rows stay on, so that one file's lines are few enough to fit.
  await expect(grid.getByRole("gridcell", { name: "x", exact: true }).first()).toBeVisible();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await expect(panel).toContainText(
    "4 columns repeat an earlier name and get #2, #3…: greg, greg2, greg3",
  );
  await expect(panel).not.toContainText("A second greg");
  // One file's lines are fewer than the difference file's, and fit.
  await panel.getByRole("radio", { name: "repeats-right.csv only" }).check();
  await expectSaveListFits(window, grid);
});

/**
 * A *What goes in* list longer than about six lines scrolls inside the panel,
 * with a fade while more is below, and is a Tab stop; in a tab shorter than
 * the panel, the panel stops at the tab's bottom, and Save stays in view
 * (spec *the Save as panel stays short*, user stories 9–19). Three long
 * repeated names give three lines that wrap. `viewer-save-as.spec.ts` checks the
 * viewer's (parity).
 */
test("the comparison's Save as list stops at about six lines and scrolls, and Save stays in view", async ({
  app,
  window,
}) => {
  const left = join(WORKSPACE, "long-repeats-left.csv");
  const right = join(WORKSPACE, "long-repeats-right.csv");
  const names = ["one", "two", "three"].map((each) => `a_column_name_long_enough_to_wrap_${each}`);
  const header = `id,${names.flatMap((name) => [name, name]).join(",")}\n`;
  writeFileSync(left, `${header}1,a,b,c,d,e,f\n2,g,h,i,j,k,l\n`);
  writeFileSync(right, `${header}1,a,b,c,d,e,x\n2,g,h,i,j,k,l\n`);
  const grid = await compareFiles(window, left, right);
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  await expectSaveListCut(app, window, grid);
});

/**
 * A second comparison opens on the last choice the workspace kept, Excel of
 * the left file, unless Excel cannot hold its rows: then Excel is struck
 * through, and the choice falls to Parquet (spec *save as*, user stories 12,
 * 13). `viewer-save-as.spec.ts` checks the viewer's (parity).
 */
test("a comparison whose rows Excel cannot hold opens its panel on Parquet, where Excel was the last choice kept", async ({
  window,
}) => {
  const saved = await placeSavePair(window);
  const grid = await compareFiles(
    window,
    join(WORKSPACE, saved.left),
    join(WORKSPACE, saved.right),
  );
  await differencesOnly(grid);
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
  await panel.getByRole("radio", { name: "save-left.csv only" }).check();
  await panel.getByRole("radio", { name: "Excel" }).check();
  const path = join(WORKSPACE, "save-left-kept.xlsx");
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved 2 rows to save-left-kept.xlsx.");
  } finally {
    rmSync(path, { force: true });
  }
  const { left, right } = await placeBigPair(window, 1_048_576);
  const big = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  // Differences and back to All: All is lit once the comparison is open.
  await differencesOnly(big);
  await statusTab(big, "All").click();
  await expectRememberedExcelFalls(big);
  await saveAsIcon(big).click();
  await expect(savePanel(big).getByRole("radio", { name: "big-left.parquet only" })).toBeChecked();
});

/**
 * A run of unchanged rows opened in place goes in, in the order on screen,
 * and the panel says so (spec *save as*, user stories 15, 20). A viewer has
 * no runs.
 */
test("Save as in a comparison writes the rows of a run opened in place, and the panel says so", async ({
  window,
}) => {
  const { left, right } = await placeSavePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  await runs(grid).getByRole("button", { name: "1 unchanged row", exact: true }).first().click();
  await saveAsIcon(grid).click();
  const panel = savePanel(grid);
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
 * VS Code restarted its extension host, and the tab stayed on screen with no
 * host behind it: an [[orphaned tab]] (ADR-0081). An apply in it finds out
 * within a few seconds: the Applying card goes, the rows it had stay, and the
 * banner says that the tab no longer answers.
 */
test("an orphaned comparison says so when an apply waits, and keeps its rows", async ({
  window,
}) => {
  const left = join(WORKSPACE, "orphaned-left.csv");
  const right = join(WORKSPACE, "orphaned-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name,region\n1,ann,north\n2,bob,south\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "north", exact: true })).toBeVisible();

  await restartExtensionHost(window);
  await header(grid, "region").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore region:/ }).click();
  await grid.getByRole("button", { name: "Apply", exact: true }).click();

  await expectOrphaned(grid);
  await expect(grid.getByRole("status", { name: /^Applying/ })).toHaveCount(0);
  await expect(grid.getByRole("gridcell", { name: "north", exact: true })).toBeVisible();
});

/** A filter that waits in an orphaned comparison finds out as an apply does (ADR-0081). */
test("an orphaned comparison says so when a filter waits", async ({ window }) => {
  const { grid, filterBox } = await compareFiltered(window);

  await restartExtensionHost(window);
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");

  await expectOrphaned(grid);
  await counted(grid, COUNTS);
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

/** With nothing staged, Reopen keeps the profile the tab had applied (ADR-0081). */
test("Reopen keeps an orphaned comparison's applied profile", async ({ window }) => {
  const left = join(WORKSPACE, "reopen-applied-left.csv");
  const right = join(WORKSPACE, "reopen-applied-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,region\n1,ann,east\n2,bob,west\n");
  const grid = await compareFiles(window, left, right);
  await header(grid, "region").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore region:/ }).click();
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  const ignored = "Differing only in columns set to ignored: region in 2 rows.";
  await expect(grid.getByText(ignored)).toBeVisible();

  await restartExtensionHost(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("ann");
  await filterBox.press("Enter");
  await expectOrphaned(grid);
  await pressReopen(window, grid);

  const reopened = activeWebview(window);
  await expect(reopened.getByText(ignored)).toBeVisible({ timeout: 20_000 * PACE });
  await expect(
    window.getByRole("tab", { name: "reopen-applied-left.csv ↔ reopen-applied-right.csv" }),
  ).toHaveCount(1);
});

/**
 * Two [[orphaned tab]]s: Reopen in one replaces only that one, and the other
 * stays as it was, orphaned (ADR-0081).
 */
test("Reopen in one of two orphaned comparisons closes only that one", async ({ window }) => {
  const pair = (name: string) => {
    const [left, right] = [`${name}-left.csv`, `${name}-right.csv`];
    writeFileSync(join(WORKSPACE, left), "id,name\n1,ann\n2,bob\n");
    writeFileSync(join(WORKSPACE, right), "id,name\n1,anne\n2,bob\n");
    return {
      left: join(WORKSPACE, left),
      right: join(WORKSPACE, right),
      label: `${left} ↔ ${right}`,
    };
  };
  const first = pair("reopen-first");
  const second = pair("reopen-second");
  await compareFiles(window, first.left, first.right);
  const grid = await compareFiles(window, second.left, second.right);
  await expect(grid.getByRole("gridcell", { name: "anne", exact: true })).toBeVisible();

  await restartExtensionHost(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("ann");
  await filterBox.press("Enter");
  await expectOrphaned(grid);
  await pressReopen(window, grid);

  await expect(
    activeWebview(window).getByRole("gridcell", { name: "anne", exact: true }),
  ).toBeVisible({
    timeout: 20_000 * PACE,
  });
  await expect(window.getByRole("tab", { name: second.label })).toHaveCount(1);
  await expect(window.getByRole("tab", { name: first.label })).toHaveCount(1);
});

/**
 * An [[orphaned tab]] and a live tab of the same pair, which the new host
 * opened: Reopen in the orphaned one replaces only it, and the live tab
 * stays (ADR-0081). Neither of the two left says that it no longer answers.
 */
test("Reopen in an orphaned comparison leaves a live tab of the same pair open", async ({
  window,
}) => {
  const left = join(WORKSPACE, "reopen-live-left.csv");
  const right = join(WORKSPACE, "reopen-live-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,anne\n2,bob\n");
  const tabs = window.getByRole("tab", { name: "reopen-live-left.csv ↔ reopen-live-right.csv" });
  const anne = (grid: FrameLocator) => grid.getByRole("gridcell", { name: "anne", exact: true });
  await expect(anne(await compareFiles(window, left, right))).toBeVisible();

  await restartExtensionHost(window);
  await expect(anne(await compareFiles(window, left, right))).toBeVisible();
  await expect(tabs).toHaveCount(2);
  await tabs.first().click();
  const orphan = activeWebview(window);
  const filterBox = orphan.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("ann");
  await filterBox.press("Enter");
  await expectOrphaned(orphan);
  await pressReopen(window, orphan);

  await expect(anne(activeWebview(window))).toBeVisible({ timeout: 20_000 * PACE });
  await expect(tabs).toHaveCount(2);
  for (const at of [0, 1]) {
    await tabs.nth(at).click();
    await expect(anne(activeWebview(window))).toBeVisible();
    await expectNotOrphaned(activeWebview(window));
  }
});

/**
 * Reopen in an orphaned comparison with a side at a git version (ADR-0081)
 * compares the same version again: its link carries the side's ref, as
 * `captain-grid changes` sends one (ADR-0066). The UI suite runs with git
 * off, so this test turns it on, as the link test of a git version does.
 */
test("Reopen opens an orphaned comparison of a git version on the same version", async ({
  window,
}) => {
  const { file } = await changedInGit(window);
  userSettings({ "git.enabled": true });
  try {
    await openLink(window, "compare", { left: file, leftRef: "HEAD", right: file });
    const label = "orders.xlsx (HEAD) ↔ orders.xlsx";
    await expect(window.getByRole("tab", { name: label, selected: true })).toBeVisible({
      timeout: 30_000 * PACE,
    });
    const grid = activeWebview(window);
    await counted(grid, COUNTS);

    await restartExtensionHost(window);
    const filterBox = grid.getByRole("textbox", { name: "Filter" });
    await filterBox.pressSequentially("ann");
    await filterBox.press("Enter");
    await expectOrphaned(grid);
    await pressReopen(window, grid);

    await expect(window.getByRole("tab", { name: label, selected: true })).toBeVisible({
      timeout: 30_000 * PACE,
    });
    const reopened = activeWebview(window);
    await counted(reopened, COUNTS);
    await expectNotOrphaned(reopened);
    await expect(window.getByRole("tab", { name: label })).toHaveCount(1);
  } finally {
    userSettings();
  }
});
