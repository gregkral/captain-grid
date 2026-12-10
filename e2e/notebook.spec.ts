import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import {
  activeWebview,
  choose,
  counted,
  E2E,
  expect,
  expectLongFilterCut,
  explorerItem,
  installExtension,
  literal,
  runCommand,
  saveAsIcon,
  savePanel,
  saveTo,
  test,
  uninstallExtension,
  venvPython,
  WORKSPACE,
  PACE,
  pageTab,
  statsTable,
  expectInTheBar,
  expectPageCards,
  SWITCH_PAGE,
  expectOnlyStats,
  expectStatsCounted,
  expectStatsRow,
  NONE_MISSING,
  noMatchCard,
  SELECT_FOR_COMPARE,
  COMPARE_WITH_SELECTED,
} from "./vscode.ts";
import { FRAME_COLUMNS } from "./files.ts";
import { frameHeight } from "../src/renderer/height.ts";
import { COMPARE_OUTPUT } from "../src/view/messages.ts";

/**
 * A notebook's [[snapshot]] (ADR-0051): a cell that builds a polars DataFrame
 * and ends in `df` is run, and the DataFrame is opened from *Open 'df' with
 * Captain Grid* on the cell's status bar, from VS Code's Notebook Variables view,
 * and from the Jupyter extension's Variables pane; and two snapshots of it,
 * either side of a cell that changes it, are compared; and a cell compares two
 * frames, and a frame with a file, with `captain_grid.compare`.
 *
 * The kernel runs in a venv of its own under `tmp/e2e/`, with ipykernel and
 * polars: the user's Python, not Captain Grid's environment. Running it takes the
 * Jupyter extension, and the Python extension for it to find the venv, from
 * the Marketplace; Data Wrangler is not installed, so the only button on the
 * cell is Captain Grid's. All of it is set up here rather than in `prepare`, so a
 * run that `GREP`s past this file does without them.
 */

const KERNEL = join(E2E, "kernel");
const PYTHON = venvPython(KERNEL);
const NOTEBOOK = "analysis.ipynb";
/** A notebook of its own for the comparison, so the others' cells and counts stay as they are. */
const COMPARED = "compare.ipynb";
/**
 * `analysis.ipynb`'s twin, for the Notebook Variables view: on `analysis.ipynb`
 * itself, the Jupyter Variables pane's test after it found the pane stuck
 * loading its variables in two runs of three, and never on a notebook apart.
 */
const VARIABLES = "variables.ipynb";
/** A notebook of its own for the output viewer, whose kernel starts fresh with it. */
const OUTPUT = "output.ipynb";
/** A notebook of its own whose output opens at its least height (`frameHeight`). */
const SMALLEST = "smallest.ipynb";
/** A notebook of its own for `captain_grid.compare`, whose kernel starts fresh with it. */
const CALLED = "called.ipynb";
/** A notebook of its own for `captain_grid.compare` of a frame with a file. */
const MIXED = "mixed.ipynb";
/** The file `MIXED` writes `df` to, beside the notebook, and compares with. */
const RAW = "raw.parquet";

/** An int and a string beside it, which the variables views offer no snapshot of. */
const CELL = `import polars as pl

df = pl.DataFrame({
${FRAME_COLUMNS.map(([column, , values]) => `    ${JSON.stringify(column)}: ${JSON.stringify(values)},`).join("\n")}
})
rows = df.height
label = "cities"
df`;

/** A DataFrame of one row, whose output opens at the least height. */
const ONE_ROW = `import polars as pl

df = pl.DataFrame({"city": ["Lisbon"], "visits": [12]})
df`;

/** A cell of nothing but comments, tall enough that the notebook scrolls past the first. */
const PADDING = Array.from({ length: 60 }, (_, at) => `# ${at}`).join("\n");

/** The one value the comparison's second cell changes: Oslo's visits, 7 before it and 8 after. */
const CHANGED = { before: "7", after: "8" };

/** A cell that changes that one value of `df`, and ends in it. */
const CHANGE = `df = df.with_columns(
    pl.when(pl.col("city") == "Oslo").then(${CHANGED.after}).otherwise(pl.col("visits")).alias("visits")
)
df`;

/** A cell that compares `df` with a copy of it changed as `CHANGE` changes it, from Python. */
const COMPARING = `import captain_grid

df_b = df.with_columns(
    pl.when(pl.col("city") == "Oslo").then(${CHANGED.after}).otherwise(pl.col("visits")).alias("visits")
)
captain_grid.compare(df, df_b)`;

/** A cell that writes `df` to a file, and compares a changed copy of it with that file by a relative path. */
const AGAINST_FILE = `import captain_grid

df.write_parquet(${JSON.stringify(RAW)})
df_clean = df.with_columns(
    pl.when(pl.col("city") == "Oslo").then(${CHANGED.after}).otherwise(pl.col("visits")).alias("visits")
)
captain_grid.compare(df_clean, ${JSON.stringify(RAW)})`;

/** A cell that writes the file again, as it changes on disk under the comparison. */
const REWRITE = `df_clean.write_parquet(${JSON.stringify(RAW)})`;

/** A cell that asks for the same comparison twice, the other way round. */
const TWICE = `captain_grid.compare(df_b, df)
captain_grid.compare(df_b, df)`;

/**
 * A notebook of `cells`, none yet run, and its kernel named in its metadata:
 * the venv's Python, which the workspace's settings make the interpreter, so
 * the kernel it starts is that one.
 */
function ipynb(...cells: string[]) {
  return {
    cells: cells.map((cell) => ({
      cell_type: "code",
      execution_count: null,
      metadata: {},
      outputs: [],
      source: cell.split("\n").map((line, at, all) => (at < all.length - 1 ? `${line}\n` : line)),
    })),
    metadata: {
      kernelspec: { display_name: "Python 3", language: "python", name: "python3" },
      language_info: { name: "python" },
    },
    nbformat: 4,
    nbformat_minor: 5,
  };
}

// The tests of this file run one after another in one worker, as `fullyParallel`
// would run the costly `beforeAll` and `afterAll` again in each worker it
// gave a test of this file to, and the venv is in one folder for all of them.
test.describe.configure({ mode: "default" });

// Two Marketplace extensions from their cache (`MARKETPLACE`), and ipykernel and polars installed into a new venv.
test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(8 * 60_000 * PACE);
  installExtension("ms-python.python");
  installExtension("ms-toolsai.jupyter");
  for (const args of [
    ["venv", "--clear", KERNEL],
    ["pip", "install", "--python", PYTHON, "ipykernel", "polars"],
  ]) {
    const ran = spawnSync("uv", args, { encoding: "utf8" });
    if (ran.status !== 0) {
      throw new Error(`uv ${args.join(" ")} failed:\n${ran.stdout}${ran.stderr}`);
    }
  }
  writeFileSync(join(WORKSPACE, NOTEBOOK), JSON.stringify(ipynb(CELL), null, 1));
  writeFileSync(join(WORKSPACE, VARIABLES), JSON.stringify(ipynb(CELL), null, 1));
  writeFileSync(join(WORKSPACE, COMPARED), JSON.stringify(ipynb(CELL, CHANGE), null, 1));
  writeFileSync(join(WORKSPACE, OUTPUT), JSON.stringify(ipynb(CELL, PADDING), null, 1));
  writeFileSync(join(WORKSPACE, SMALLEST), JSON.stringify(ipynb(ONE_ROW), null, 1));
  writeFileSync(join(WORKSPACE, CALLED), JSON.stringify(ipynb(CELL, COMPARING, TWICE), null, 1));
  writeFileSync(join(WORKSPACE, MIXED), JSON.stringify(ipynb(CELL, AGAINST_FILE, REWRITE), null, 1));
  mkdirSync(join(WORKSPACE, ".vscode"), { recursive: true });
  writeSettings();
});

/**
 * The workspace's settings: the venv's Python the interpreter, and a restart
 * asked for done without asking whether to; `more` beside them.
 */
function writeSettings(more: Record<string, unknown> = {}): void {
  writeFileSync(
    join(WORKSPACE, ".vscode", "settings.json"),
    JSON.stringify(
      { "python.defaultInterpreterPath": PYTHON, "jupyter.askForKernelRestart": false, ...more },
      null,
      2,
    ),
  );
}

// Taken out again, so the tests after this one run with no Jupyter extension,
// as most users do, and their explorer holds none of this.
test.afterAll(() => {
  uninstallExtension("ms-toolsai.jupyter");
  rmSync(join(WORKSPACE, NOTEBOOK), { force: true });
  rmSync(join(WORKSPACE, VARIABLES), { force: true });
  rmSync(join(WORKSPACE, COMPARED), { force: true });
  rmSync(join(WORKSPACE, OUTPUT), { force: true });
  rmSync(join(WORKSPACE, SMALLEST), { force: true });
  rmSync(join(WORKSPACE, CALLED), { force: true });
  rmSync(join(WORKSPACE, MIXED), { force: true });
  rmSync(join(WORKSPACE, RAW), { force: true });
  rmSync(join(WORKSPACE, ".vscode"), { recursive: true, force: true });
  rmSync(KERNEL, { recursive: true, force: true });
});

/**
 * Run the notebook's cells — all of them, or as `run` does — in the venv's
 * kernel, and allow Captain Grid access to it when the Jupyter extension asks: the
 * status bar's check of `df`'s type is the first code Captain Grid runs there.
 *
 * The kernel the Jupyter extension starts is, one run in about eight, never
 * ready: the cell stays pending, at times under "Connecting to kernel: Waiting
 * for Jupyter Session to be idle" and at times with nothing said at all. It
 * runs in seconds when it runs at all, so a minute on, with a cell still
 * pending, the kernel is restarted and the cells run again. Anything else that
 * kept the cell from running fails.
 */
async function runNotebook(window: Page, run = () => runAll(window)): Promise<void> {
  await selectKernel(window);
  await run();
  const allow = window.getByRole("button", { name: "Allow", exact: true });
  const button = window.getByText("Open 'df' with Captain Grid", { exact: true });
  const reached = allow.or(button).first();
  try {
    await expect(reached).toBeVisible({ timeout: 60_000 * PACE });
  } catch (error) {
    if (
      !(await window
        .getByRole("listitem", { name: /^code cell, pending/ })
        .first()
        .isVisible())
    ) {
      throw error;
    }
    await restartKernel(window);
    await run();
    await expect(reached).toBeVisible({ timeout: 90_000 * PACE });
  }
  if (await allow.isVisible()) {
    await allow.click();
  }
}

/**
 * Select the venv's kernel from the picker, even where VS Code would run the
 * one it remembers from an earlier window without asking: a kernel run so is
 * only suggested, not selected, and VS Code adds the Notebook Variables view
 * only for a notebook whose kernel is selected.
 */
async function selectKernel(window: Page): Promise<void> {
  await runCommand(window, "Notebook: Select Notebook Kernel", { asks: true });
  const picker = window.locator(".quick-input-widget");
  // Offered at once to a notebook the profile has not run before, and under
  // Python Environments to one it has.
  const kernel = picker.getByRole("option", { name: new RegExp(`^${literal("kernel")}\\b`) });
  const environments = picker.getByRole("option", { name: /Python Environments/ });
  await expect(kernel.or(environments).first()).toBeVisible({ timeout: 60_000 * PACE });
  if (!(await kernel.first().isVisible())) {
    await environments.click();
  }
  await kernel.first().click();
  await expect(picker).toBeHidden();
}

/** Run every cell, from the notebook's own toolbar: the palette's command needs the editor focused. */
async function runAll(window: Page): Promise<void> {
  await window
    .getByRole("button", { name: /^Run All/ })
    .first()
    .click();
}

/** Restart the notebook's kernel, from its own toolbar, without being asked to confirm (`writeSettings`). */
async function restartKernel(window: Page): Promise<void> {
  await window
    .getByRole("button", { name: /^Restart/ })
    .first()
    .click();
}

/**
 * Every cell in view has finished running: none is pending or executing. A
 * cell is numbered as it starts, so its count alone says nothing of whether
 * it is done, and a cell still running has the kernel busy: Ctrl+Enter on it
 * is lost, and a snapshot is refused.
 */
async function expectCellsDone(window: Page): Promise<void> {
  await expect(
    window.getByRole("listitem", { name: /^code cell, (pending|executing)/ }),
  ).toHaveCount(0, { timeout: 30_000 * PACE });
}

/**
 * Run the notebook's `at`th cell alone, from its editor, as Ctrl+Enter does.
 *
 * The notebook draws only the cells in view, so a cell is found by its index
 * in the notebook rather than among those drawn; and a cell below a tall
 * output, with the panel open under it, is not drawn at all. The notebook is
 * then scrolled down until it is drawn, over the gutter of the last cell that
 * is, since an output's webview would take the wheel for itself, and a hover
 * on a cell above would scroll back up to it first. A cell above a tall
 * output is scrolled up to, as `scrollToTop` does.
 */
async function runCell(window: Page, at: number): Promise<void> {
  const cells = window.locator(".notebook-editor .code-cell-row");
  const editor = window.locator(
    `.notebook-editor .code-cell-row[data-index="${at}"] .monaco-editor`,
  );
  // Above the view, drawn or not: Playwright's own scrolling does not move
  // the notebook's list, so a click would land on whatever is over it.
  const drawn = await editor.boundingBox();
  const top = (await window.locator(".notebook-editor").first().boundingBox())?.y ?? 0;
  if (drawn ? drawn.y < top : at < Number(await cells.first().getAttribute("data-index"))) {
    await scrollToTop(window);
  }
  await expect(async () => {
    if (!(await editor.isVisible())) {
      await cells.last().hover({ position: { x: 5, y: 5 } });
      await window.mouse.wheel(0, 200);
    }
    await expect(editor).toBeVisible({ timeout: 1_000 * PACE });
  }).toPass({ timeout: 15_000 * PACE });
  await editor.click();
  await window.keyboard.press("Control+Enter");
}

/**
 * Scroll the notebook up until its first cell is in view. Over its gutter near
 * the top, with a move rather than a hover since a cell's run button may be
 * drawn there: the first cell drawn may begin above the view, and an output's
 * webview would take the wheel for itself.
 */
async function scrollToTop(window: Page): Promise<void> {
  const first = window.locator('.notebook-editor .code-cell-row[data-index="0"]');
  const editor = await window.locator(".notebook-editor").first().boundingBox();
  if (!editor) {
    throw new Error("The notebook has no editor on screen");
  }
  await expect(async () => {
    await window.mouse.move(editor.x + 15, editor.y + 60);
    await window.mouse.wheel(0, -2000);
    await expect(first).toBeInViewport({ timeout: 1_000 * PACE });
  }).toPass({ timeout: 15_000 * PACE });
}

/**
 * Open `notebook` as it is on disk: a window whose last test failed before
 * saving it leaves a backup the profile restores, older than the file, which
 * then cannot be saved. (It is dirty again at once all the same: the Jupyter
 * extension writes its kernel into the metadata.)
 *
 * And alone: the notebooks an earlier window left open are restored behind
 * it, and their cells, `[1]` and all, count as visible to the locators here.
 */
async function openNotebook(window: Page, notebook = NOTEBOOK): Promise<void> {
  await (await explorerItem(window, notebook)).click();
  await expect(window.getByRole("tab", { name: notebook })).toBeVisible();
  await runCommand(window, "View: Close Other Editors in Group");
  const dontSave = window.getByRole("button", { name: "Don't Save", exact: true });
  await expect(async () => {
    if (await dontSave.isVisible()) {
      await dontSave.click();
    }
    await expect(window.getByRole("tab", { name: /\.ipynb\b/ })).toHaveCount(1, {
      timeout: 1_000 * PACE,
    });
  }).toPass({ timeout: 15_000 * PACE });
  await runCommand(window, "File: Revert File");
  // And not run: a cell restored with its last run looks run, `[1]` and all,
  // before it has run in this window's kernel.
  // The button is disabled while there is nothing to clear.
  const clear = window.getByRole("button", { name: /^Clear All Outputs/ }).first();
  await expect(clear).toBeVisible();
  if (await clear.isEnabled()) {
    await clear.click();
  }
  await expect(window.getByText("[1]", { exact: true })).toBeHidden();
  // And at its top: VS Code puts a notebook back where an earlier test left it
  // scrolled, and draws only the cells in view, so a first cell scrolled past
  // has no `[1]` to find once it has run.
  await scrollToTop(window);
}

/** Open `df` from its cell's status bar once the notebook has run, and wait for its viewer. */
async function openDf(window: Page): Promise<void> {
  await openNotebook(window);
  await runNotebook(window);
  const button = window.getByText("Open 'df' with Captain Grid", { exact: true });
  await expect(button).toBeVisible({ timeout: 30_000 * PACE });
  await button.click();
}

/**
 * The viewer of `df` in front, titled by the variable, `notebook` and the
 * kernel's latest count, `[1]` unless `count` says otherwise, and each
 * column's name and type and every value the cell gave it.
 */
async function expectDf(window: Page, notebook = NOTEBOOK, count = 1): Promise<void> {
  await expect(
    window.getByRole("tab", { name: new RegExp(`^df · ${literal(notebook)} \\[${count}\\]`) }),
  ).toBeVisible({ timeout: 60_000 * PACE });
  const grid = activeWebview(window);
  await expect(grid.getByTestId("column-header")).toHaveCount(FRAME_COLUMNS.length);
  for (const [column, type, values] of FRAME_COLUMNS) {
    const header = grid
      .getByTestId("column-header")
      .filter({ has: grid.getByText(column, { exact: true }) });
    await expect(header).toHaveCount(1);
    await expect(header.getByText(type, { exact: true })).toBeVisible();
    for (const value of values) {
      await expect(grid.getByText(String(value), { exact: true })).toBeVisible();
    }
  }
}

/**
 * VS Code's own Notebook Variables view, off by default, turned on once
 * `notebook` has run, and shown in Run and Debug's with `df` in it.
 * `writeSettings()` turns it off again.
 *
 * VS Code adds the view once, on the setting's change while a notebook is in
 * front or on a change of the editor in front, and only if the setting is on
 * by then. It reads the settings file a while after it is written, so the
 * change can come before it has; stepping to another editor and back until
 * the view is there asks again once it has.
 */
async function showNotebookVariables(window: Page, notebook: string): Promise<void> {
  writeSettings({ "notebook.variablesView": true });
  await runCommand(window, "View: Show Run and Debug");
  const quickOpen = window.locator(".quick-input-widget");
  await expect(async () => {
    await window.keyboard.press("ControlOrMeta+P");
    await expect(quickOpen).toBeVisible();
    await window.keyboard.type("settings.json");
    await quickOpen
      .getByRole("option", { name: /^settings\.json/ })
      .first()
      .click();
    await expect(window.getByRole("tab", { name: /^settings\.json/ })).toBeVisible();
    await window.getByRole("tab", { name: new RegExp(`^${literal(notebook)}`) }).click();
    await expect(notebookVariable(window, "df")).toBeVisible({ timeout: 5_000 * PACE });
  }).toPass({ timeout: 60_000 * PACE });
}

/** A row of the Notebook Variables view, which is labelled by its variable's name and its value. */
function notebookVariable(window: Page, name: string): Locator {
  return window.getByRole("treeitem", { name: new RegExp(`\\b${name}, value `) });
}

/** The Notebook Variables view's menu on `name`, open. */
async function notebookVariableMenu(window: Page, name: string): Promise<Locator> {
  await notebookVariable(window, name).click({ button: "right" });
  const menu = window.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** The page the Jupyter extension's Variables pane draws, inside VS Code's frame for its view. */
function jupyterVariables(window: Page): FrameLocator {
  return window
    .locator(
      'iframe.webview.ready[src*="extensionId=ms-toolsai.jupyter" i][src*="purpose=webviewView"]',
    )
    .filter({ visible: true })
    .contentFrame()
    .locator("iframe#active-frame")
    .contentFrame();
}

/**
 * Save `name`, as a run left it changed: a notebook left unsaved is kept by
 * the profile over the window's close and reopened in the next test's window.
 */
async function saveNotebook(window: Page, name = NOTEBOOK): Promise<void> {
  const notebook = window.getByRole("tab", { name: new RegExp(`^${literal(name)}`) });
  await notebook.click();
  await window.keyboard.press("ControlOrMeta+S");
  await expect(notebook).not.toHaveClass(/dirty/);
}

test("a notebook's DataFrame opens in the viewer from the Notebook Variables view", async ({
  window,
}) => {
  test.setTimeout(4 * 60_000 * PACE);

  try {
    await openNotebook(window, VARIABLES);
    await runNotebook(window);
    await showNotebookVariables(window, VARIABLES);

    // An int and a string are not offered it.
    for (const name of ["rows", "label"]) {
      const menu = await notebookVariableMenu(window, name);
      await expect(menu.getByRole("menuitem").first()).toBeVisible();
      await expect(menu.getByRole("menuitem", { name: "Open with Captain Grid" })).toHaveCount(0);
      await window.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
    await choose(window, await notebookVariableMenu(window, "df"), "Open with Captain Grid");

    await expectDf(window, VARIABLES);

    await saveNotebook(window, VARIABLES);
  } finally {
    // Off again, pass or fail, for the tests after this one.
    writeSettings();
  }
});

/**
 * *Select for Compare* on `df`, a cell that changes one of its values, then
 * *Compare with Selected* on `df`: the comparison shows that one change, the
 * selected snapshot on the left, each side titled by the count it was taken
 * at. Then the kernel restarts, and the comparison's refresh ends with it.
 */
test("two snapshots of a notebook's DataFrame, either side of a cell, compare", async ({
  window,
}) => {
  test.setTimeout(4 * 60_000 * PACE);

  try {
    await openNotebook(window, COMPARED);
    await runNotebook(window, () => runCell(window, 0));
    await showNotebookVariables(window, COMPARED);

    // Nothing is selected yet, so there is nothing to compare with.
    const menu = await notebookVariableMenu(window, "df");
    await expect(
      menu.getByRole("menuitem", { name: SELECT_FOR_COMPARE, exact: true }),
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: COMPARE_WITH_SELECTED, exact: true }),
    ).toHaveCount(0);
    await choose(window, menu, SELECT_FOR_COMPARE);

    await runCell(window, 1);
    // The second cell's button too: Captain Grid's own check of `df`'s type there
    // has finished. While it runs the kernel is busy, and a snapshot is refused.
    await expect(window.getByText("[2]", { exact: true }).first()).toBeVisible({
      timeout: 30_000 * PACE,
    });
    await expect(window.getByText("Open 'df' with Captain Grid", { exact: true })).toHaveCount(2, {
      timeout: 30_000 * PACE,
    });
    await expectCellsDone(window);
    await choose(window, await notebookVariableMenu(window, "df"), COMPARE_WITH_SELECTED);

    const title = (count: number) => `df · ${COMPARED} [${count}]`;
    await expect(
      window.getByRole("tab", { name: `${title(1)} ↔ ${title(2)}`, exact: true, selected: true }),
    ).toBeVisible({ timeout: 60_000 * PACE });
    const grid = activeWebview(window);
    // The engine proposes no key for three rows, so the changed row is Oslo's
    // as it was, removed, and as it is, added; the other two are unchanged.
    await counted(grid, { changed: 0, added: 1, removed: 1 });
    // Each side named by its title, whole: a title is not split as a path is.
    for (const count of [1, 2]) {
      await expect(
        grid.getByText(new RegExp(`^\u200e?${literal(title(count))}\u200e?$`)),
      ).toBeVisible();
    }
    await expect(grid.getByText(CHANGED.before, { exact: true })).toBeVisible();
    await expect(grid.getByText(CHANGED.after, { exact: true })).toBeVisible();
    // A snapshot has no header row to set: its frame is fixed in the code (ADR-0078).
    await expect(grid.getByRole("button", { name: "Read as" })).toHaveCount(0);

    // Swap Sides (ADR-0067): each snapshot takes its title to the other side,
    // and neither becomes a path field, since neither is a file of its own.
    const titles = grid.locator(".paths .pathbox");
    await expect(titles.nth(0)).toHaveText(new RegExp(literal(title(1))));
    await grid.getByRole("button", { name: "Swap Sides" }).click();
    await expect(window.getByRole("tab", { name: `${title(2)} ↔ ${title(1)}` })).toBeVisible();
    await expect(titles.nth(0)).toHaveText(new RegExp(literal(title(2))));
    await expect(titles.nth(1)).toHaveText(new RegExp(literal(title(1))));
    await counted(grid, { changed: 0, added: 1, removed: 1 });
    await expect(grid.getByRole("combobox", { name: /file path$/ })).toHaveCount(0);

    const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
    await expect(refresh).toBeEnabled();

    // The kernel both sides were taken in restarted: the refresh is off and says why.
    await window.getByRole("tab", { name: new RegExp(`^${literal(COMPARED)}`) }).click();
    await restartKernel(window);
    await expect(window.getByText("Open 'df' with Captain Grid", { exact: true })).toHaveCount(0, {
      timeout: 30_000 * PACE,
    });
    await window.getByRole("tab", { name: new RegExp(`^${literal(title(2))} ↔`) }).click();
    await expect(grid.getByText("Session ended", { exact: true })).toBeVisible({
      timeout: 30_000 * PACE,
    });
    await expect(refresh).toBeDisabled();

    await saveNotebook(window, COMPARED);
  } finally {
    writeSettings();
  }
});

/**
 * `captain_grid.compare` in a cell opens a comparison of the two frames at
 * once, the first on the left, each side titled by its variable and the
 * cell's count, with no path field and a refresh that says to run the cell
 * again. The hook goes in after the run that starts the kernel, so the import
 * is in the second cell. Two calls in one cell open two tabs.
 */
test("a cell's captain_grid.compare opens a comparison of two frames", async ({ window }) => {
  test.setTimeout(4 * 60_000 * PACE);

  await openNotebook(window, CALLED);
  await runNotebook(window, () => runCell(window, 0));
  await expectCellsDone(window);
  await runCell(window, 1);

  const title = (name: string, count: number) => `${name} · ${CALLED} [${count}]`;
  await expect(
    window.getByRole("tab", { name: `${title("df", 2)} ↔ ${title("df_b", 2)}`, exact: true }),
  ).toBeVisible({ timeout: 60_000 * PACE });
  const grid = activeWebview(window);
  await counted(grid, { changed: 0, added: 1, removed: 1 });
  const titles = grid.locator(".paths .pathbox");
  await expect(titles.nth(0)).toHaveText(new RegExp(literal(title("df", 2))));
  await expect(titles.nth(1)).toHaveText(new RegExp(literal(title("df_b", 2))));
  await expect(grid.getByText(CHANGED.before, { exact: true })).toBeVisible();
  await expect(grid.getByText(CHANGED.after, { exact: true })).toBeVisible();
  // Each side is a snapshot: no path field to point it at a file.
  await expect(grid.getByRole("combobox", { name: /file path$/ })).toHaveCount(0);
  // Only the cell, run again, takes the frames again.
  await expect(grid.getByText("Run the cell again", { exact: true })).toBeVisible();
  await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeDisabled();

  // Two calls in one cell: two tabs.
  await window.getByRole("tab", { name: new RegExp(`^${literal(CALLED)}`) }).click();
  await runCell(window, 2);
  await expect(
    window.getByRole("tab", { name: `${title("df_b", 3)} ↔ ${title("df", 3)}`, exact: true }),
  ).toHaveCount(2, { timeout: 60_000 * PACE });

  await saveNotebook(window, CALLED);
});

/**
 * `captain_grid.compare` of a frame with a file by a relative path: the
 * frame side is a snapshot, titled read-only, and the file side is the file,
 * with its path field and the announcement when the file changes on disk. The
 * output's **Open comparison** button opens the mixed pair again.
 */
test("a cell's captain_grid.compare opens a comparison of a frame with a file", async ({
  window,
}) => {
  test.setTimeout(4 * 60_000 * PACE);

  await openNotebook(window, MIXED);
  await runNotebook(window, () => runCell(window, 0));
  await expectCellsDone(window);
  await runCell(window, 1);

  const left = `df_clean · ${MIXED} [2]`;
  await expect(window.getByRole("tab", { name: `${left} ↔ ${RAW}`, exact: true })).toBeVisible({
    timeout: 60_000 * PACE,
  });
  const grid = activeWebview(window);
  await counted(grid, { changed: 0, added: 1, removed: 1 });
  await expect(grid.locator(".paths .pathbox").nth(0)).toHaveText(new RegExp(literal(left)));
  // The file side has its path field; the frame side has none.
  await expect(grid.getByRole("combobox", { name: "Right file path", exact: true })).toHaveAttribute(
    "title",
    new RegExp(`${literal(RAW)}$`),
  );
  await expect(grid.getByRole("combobox", { name: "Left file path", exact: true })).toHaveCount(0);
  // Refresh reads the file side again. Its note says that the frame side
  // needs the cell run again.
  await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  await expect(
    grid.getByRole("group", { name: COMPARE_OUTPUT.refresh.frameAndFile("left"), exact: true }),
  ).toBeVisible();

  // Closed, and opened again from the output's button: the frame side is
  // checked as held, the file side is taken as it is.
  const tab = window.getByRole("tab", { name: `${left} ↔ ${RAW}`, exact: true });
  await expect(
    outputs(window).getByText(COMPARE_OUTPUT.line("df_clean", RAW), { exact: true }),
  ).toBeVisible({ timeout: 30_000 * PACE });
  await tab.click();
  await runCommand(window, "View: Close Editor");
  await expect(tab).toHaveCount(0);
  await outputs(window).getByRole("button", { name: COMPARE_OUTPUT.open, exact: true }).click();
  await expect(tab).toBeVisible({ timeout: 60_000 * PACE });
  await counted(grid, { changed: 0, added: 1, removed: 1 });

  // The file changes on disk: the comparison says so, as any comparison does.
  await window.getByRole("tab", { name: new RegExp(`^${literal(MIXED)}`) }).click();
  await runCell(window, 2);
  await tab.click();
  await expect(grid.getByText("Right changed", { exact: true })).toBeVisible({
    timeout: 30_000 * PACE,
  });

  await saveNotebook(window, MIXED);
});

/**
 * A `captain_grid.compare` output is one line that names both sides, with an
 * **Open comparison** button: a closed tab opens again from it. A notebook
 * opened again opens no tab by itself, and once the kernel no longer holds
 * the frames, the button gives its place to the line an output viewer shows
 * for a frame that is gone.
 *
 * The first cell runs twice, so that its output is an [[output viewer]] (the
 * first run installs the display hook). In the reopened notebook, that output
 * asks the host for its frame and says that it is gone: then the host has the
 * notebook open, and a tab that opened by itself would be there.
 */
test("a cell's compare output opens its comparison again, and a reopened notebook opens no tab", async ({
  window,
}) => {
  test.setTimeout(4 * 60_000 * PACE);

  await openNotebook(window, CALLED);
  await runNotebook(window, () => runCell(window, 0));
  await expectCellsDone(window);
  await runCell(window, 0);
  await expect(outputViewer(window).getByText("Quito", { exact: true })).toBeVisible({
    timeout: 60_000 * PACE,
  });
  await runCell(window, 1);

  const title = (name: string) => `${name} · ${CALLED} [3]`;
  const tab = window.getByRole("tab", { name: `${title("df")} ↔ ${title("df_b")}`, exact: true });
  await expect(tab).toBeVisible({ timeout: 60_000 * PACE });
  await counted(activeWebview(window), { changed: 0, added: 1, removed: 1 });
  await expect(
    outputs(window).getByText(COMPARE_OUTPUT.line("df", "df_b"), { exact: true }),
  ).toBeVisible({
    timeout: 30_000 * PACE,
  });

  // Closed, and opened again from the output's button.
  await tab.click();
  await runCommand(window, "View: Close Editor");
  await expect(tab).toHaveCount(0);
  const open = outputs(window).getByRole("button", { name: COMPARE_OUTPUT.open, exact: true });
  await open.click();
  await expect(tab).toBeVisible({ timeout: 60_000 * PACE });
  await counted(activeWebview(window), { changed: 0, added: 1, removed: 1 });

  // Restarted, saved, closed and opened again: no tab opens by itself, and
  // the button says that the frames were in a session that has ended.
  await window.getByRole("tab", { name: new RegExp(`^${literal(CALLED)}`) }).click();
  await restartKernel(window);
  await expect(window.getByText("Open 'df' with Captain Grid", { exact: true })).toBeHidden({
    timeout: 30_000 * PACE,
  });
  await saveNotebook(window, CALLED);
  await runCommand(window, "View: Close All Editors");
  await (await explorerItem(window, CALLED)).click();
  await expect(open).toBeVisible({ timeout: 30_000 * PACE });
  // No fixed wait for a tab that must not open: the host gets the notebook's
  // open before the first cell's frame asks for its rows, so a tab that opened
  // by itself is there by the time the host's reply is.
  await expect(outputViewer(window).getByText(/kernel session that has ended/)).toBeVisible({
    timeout: 60_000 * PACE,
  });
  await expect(window.getByRole("tab", { name: /↔/ })).toHaveCount(0);
  await open.click();
  await expect(outputs(window).getByText(/kernel session that has ended/)).toBeVisible({
    timeout: 60_000 * PACE,
  });
  await expect(open).toHaveCount(0);
  await expect(window.getByRole("tab", { name: /↔/ })).toHaveCount(0);

  await saveNotebook(window, CALLED);
});

test("a notebook's DataFrame opens in the viewer from the Jupyter Variables pane", async ({
  window,
}) => {
  test.setTimeout(4 * 60_000 * PACE);

  await openNotebook(window);
  await runNotebook(window);
  // The notebook's toolbar opens the pane, a webview of the Jupyter extension's.
  await window
    .getByRole("button", { name: /Jupyter Variables/ })
    .first()
    .click();
  const pane = jupyterVariables(window);
  // Captain Grid is the only viewer of a DataFrame here, so the row's button runs it without asking.
  const show = pane
    .getByRole("row")
    .filter({ has: pane.getByText("df", { exact: true }) })
    .getByRole("button", { name: "Show variable snapshot in data viewer" });
  // Now and then the pane never gets past "Loading variables", though the cell
  // has run; a run is what has it ask the kernel again.
  let count = 1;
  try {
    await show.click({ timeout: 30_000 * PACE });
  } catch (error) {
    if (!(await pane.getByText("Loading variables").isVisible())) {
      throw error;
    }
    await runCell(window, 0);
    count = 2;
    await expect(window.getByText("[2]", { exact: true }).first()).toBeVisible({
      timeout: 30_000 * PACE,
    });
    await expectCellsDone(window);
    await show.click({ timeout: 30_000 * PACE });
  }

  await expectDf(window, NOTEBOOK, count);

  await saveNotebook(window);
});

test("a notebook snapshot's refresh follows the kernel's count, and ends with the kernel", async ({
  window,
}) => {
  test.setTimeout(4 * 60_000 * PACE);

  // Opened from its cell's status bar: the variable, its notebook and count, and all of `df`.
  await openDf(window);
  await expectDf(window);
  const titled = (count: number) =>
    window.getByRole("tab", { name: new RegExp(`^df · ${literal(NOTEBOOK)} \\[${count}\\]`) });
  const grid = activeWebview(window);
  const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
  await expect(refresh).toBeEnabled();

  // Run again, the cell is the kernel's [2]; a refresh takes df as it is now, and says so.
  await window.getByRole("tab", { name: new RegExp(`^${literal(NOTEBOOK)}`) }).click();
  await window
    .getByRole("button", { name: /^Run All/ })
    .first()
    .click();
  await expect(window.getByText("[2]", { exact: true }).first()).toBeVisible({
    timeout: 30_000 * PACE,
  });
  // Numbered as it starts: a refresh while it runs is refused, the kernel busy.
  await expectCellsDone(window);
  await titled(1).click();
  // Back on the snapshot's tab, which kept its page while hidden (ADR-0060).
  await expect(grid.getByText("Lisbon", { exact: true })).toBeVisible();
  await refresh.click();
  await expect(titled(2)).toBeVisible({ timeout: 30_000 * PACE });
  await expect(grid.getByText("Lisbon", { exact: true })).toBeVisible();

  // The kernel restarted, its df is gone: the refresh is off and says why, the rows stay.
  await window.getByRole("tab", { name: new RegExp(`^${literal(NOTEBOOK)}`) }).click();
  await window
    .getByRole("button", { name: /^Restart/ })
    .first()
    .click();
  await expect(window.getByText("Open 'df' with Captain Grid", { exact: true })).toBeHidden({
    timeout: 30_000 * PACE,
  });
  await titled(2).click();
  await expect(grid.getByText("Session ended", { exact: true })).toBeVisible({
    timeout: 30_000 * PACE,
  });
  await expect(refresh).toBeDisabled();
  await expect(grid.getByText("Lisbon", { exact: true })).toBeVisible();

  await saveNotebook(window);
});

/** *Change Presentation* on the first output, choosing the type `mime` names. */
async function changePresentation(window: Page, mime: RegExp): Promise<void> {
  const toolbar = window.locator(".cell-output-toolbar").first();
  await toolbar.hover();
  await toolbar.getByRole("button").first().click();
  await window.getByText("Change Presentation").first().click();
  await window.locator(".quick-input-widget").getByRole("option", { name: mime }).click();
}

/** The notebook's own output webview, where every renderer draws. */
function outputs(window: Page): FrameLocator {
  return window
    .locator('iframe.webview.ready[src*="purpose=notebookRenderer" i]')
    .filter({ visible: true })
    .first()
    .contentFrame()
    .locator("iframe#active-frame")
    .contentFrame();
}

/** The `at`th [[output viewer]]'s page, inside the output webview. */
function outputViewer(window: Page, at = 0): FrameLocator {
  return outputs(window).locator('iframe[title="Captain Grid"]').nth(at).contentFrame();
}

/**
 * An [[output viewer]] (ADR-0052): `df` in its cell's output, drawn by
 * Captain Grid's renderer, every value there, and a filter run by its engine, with
 * neither a refresh nor *Open in tab* in its bar. The display hook is
 * installed the first time Captain Grid sees the kernel, which is after the run
 * that started it: that run's output is Jupyter's, and the next is Captain Grid's.
 */
test("a notebook's DataFrame is drawn in its cell's output by the viewer", async ({
  clipboard,
  app,
  window,
}) => {
  test.setTimeout(5 * 60_000 * PACE);

  await openNotebook(window, OUTPUT);
  await runNotebook(window);
  const drawn = outputs(window).locator('iframe[title="Captain Grid"]');
  // The run that started the kernel went ahead of the hook: its output is Jupyter's.
  await expect(window.getByText("[1]", { exact: true }).first()).toBeVisible({
    timeout: 30_000 * PACE,
  });
  await expectCellsDone(window);
  await expect(outputs(window).getByText("Lisbon").first()).toBeVisible({ timeout: 30_000 * PACE });
  await expect(drawn).toHaveCount(0);

  // Run All ran the padding too, as [2].
  await runCell(window, 0);
  await expect(window.getByText("[3]", { exact: true }).first()).toBeVisible({
    timeout: 30_000 * PACE,
  });
  await expect(drawn).toHaveCount(1, { timeout: 30_000 * PACE });
  const grid = outputViewer(window);
  await expect(grid.getByTestId("column-header")).toHaveCount(FRAME_COLUMNS.length, {
    timeout: 60_000 * PACE,
  });
  for (const [, , values] of FRAME_COLUMNS) {
    for (const value of values) {
      await expect(grid.getByText(String(value), { exact: true })).toBeVisible();
    }
  }
  // The output opens as tall as its rows need (`frameHeight`), so no row is
  // cut: what the page around the grid takes, what the notebook takes around
  // the page, and the grid's own height with all of its rows.
  const rows = FRAME_COLUMNS[0]![2].length;
  const inPage = await grid.locator("body").evaluate(() => {
    const scroll = document.querySelector<HTMLElement>('[data-testid="grid-scroll"]')!;
    return window.innerHeight - scroll.clientHeight + scroll.scrollHeight;
  });
  const aroundPage = await drawn.evaluate(
    (frame) => parseFloat(frame.parentElement!.style.height) - frame.getBoundingClientRect().height,
  );
  const needs = inPage + aroundPage;
  console.log(`An output of ${rows} rows needs ${needs}px, and opens at ${frameHeight(rows)}px`);
  expect(frameHeight(rows)).toBeGreaterThanOrEqual(needs);
  expect(frameHeight(rows)).toBeLessThan(needs + 6);

  // A wheel over a grid with nothing to scroll is the notebook's: it scrolls on.
  const firstCell = window.locator(".notebook-editor .code-cell-row").first();
  const top = async () => (await firstCell.boundingBox())?.y ?? 0;
  const before = await top();
  await outputs(window)
    .locator('iframe[title="Captain Grid"]')
    .hover({ position: { x: 300, y: 150 } });
  await window.mouse.wheel(0, 400);
  await expect.poll(top).toBeLessThan(before - 10);
  await window.mouse.wheel(0, -400);

  // The filter box is in the bar, as a viewer tab's is, and no filter row is under it (ADR-0092).
  await expect(grid.locator(".filterline")).toHaveCount(0);
  await expectInTheBar(grid, 180);

  // Ctrl+F puts the cursor in the box: the output's page reads the key, as VS
  // Code cannot bind one to an output (ADR-0093).
  const filter = grid.getByRole("textbox", { name: "Filter" });
  await grid.getByText("Lisbon", { exact: true }).click();
  await window.keyboard.press("ControlOrMeta+f");
  await expect(filter).toBeFocused();
  // The empty box shows no key; its `?` card names it, as a tab's does.
  await expect(filter.locator("..")).not.toContainText(/Ctrl\+F|⌘F/);
  await grid.getByRole("button", { name: "Filter syntax" }).hover();
  await expect(grid.locator("#filterhelp")).toContainText(/Keys: (Ctrl\+F|⌘F)\./);
  await filter.hover();

  // The engine answers a filter.
  await filter.fill("Oslo");
  await filter.press("Enter");
  await expect(grid.getByText("Lisbon", { exact: true })).toBeHidden({ timeout: 30_000 * PACE });
  await expect(grid.getByText("Oslo", { exact: true })).toBeVisible();

  // The output has the Columns page, as a viewer tab has: only the stats
  // table, with one row of stats for each column, over the rows the filter
  // lets through: Oslo's row only, so each stat is of one value.
  await pageTab(grid, "Columns").click();
  await expectStatsCounted(grid, FRAME_COLUMNS.length);
  await expectOnlyStats(grid);
  const table = statsTable(grid);
  // One distinct value, and no std dev.
  await expectStatsRow(grid, table, "visits", [
    "visits",
    "int",
    "7",
    "1",
    "–",
    "7",
    "7",
    "7.00",
    NONE_MISSING,
    "7",
    "–",
  ]);
  await expectStatsRow(grid, table, "rating", [
    "rating",
    "float",
    "3.25",
    "1",
    "–",
    "3.25",
    "3.25",
    "3.25",
    NONE_MISSING,
    "3.25",
    "–",
  ]);
  await expect(table.getByRole("row")).toHaveCount(1 + FRAME_COLUMNS.length);
  await pageTab(grid, "Rows").click();
  // Ctrl+Alt+P switches the page each way: the output's page reads it, as it
  // reads Ctrl+F. Ctrl+1 is VS Code's (the first editor group), and does not
  // change the page.
  const oslo = grid.getByRole("gridcell", { name: "Oslo", exact: true });
  await oslo.click();
  await window.keyboard.press(SWITCH_PAGE);
  await expect(statsTable(grid)).toBeVisible();
  await window.keyboard.press("ControlOrMeta+1");
  await expect(statsTable(grid)).toBeVisible();
  await pageTab(grid, "Columns").click();
  await window.keyboard.press(SWITCH_PAGE);
  await expect(statsTable(grid)).toBeHidden();
  await expect(oslo).toBeVisible();
  // The same key from the output's filter box, which it does not type into.
  const box = grid.getByRole("textbox", { name: "Filter" });
  await box.focus();
  await window.keyboard.press(SWITCH_PAGE);
  await expect(statsTable(grid)).toBeVisible();
  await box.focus();
  await window.keyboard.press(SWITCH_PAGE);
  await expect(statsTable(grid)).toBeHidden();
  await expect(box).toHaveValue("Oslo");
  await expectPageCards(window, grid);
  // Ctrl+G opens Go to column with the cursor in its search, as in a tab.
  await oslo.click();
  await window.keyboard.press("ControlOrMeta+g");
  const search = grid
    .getByRole("dialog", { name: "Go to column" })
    .getByRole("textbox", { name: "Column name" });
  await expect(search).toBeFocused();
  await search.press("Escape");
  await expect(search).toBeHidden();
  // Ctrl+S opens Save as, as in a tab. The output has no Refresh, so Ctrl+R is not read.
  await oslo.click();
  await window.keyboard.press("ControlOrMeta+s");
  const save = grid.getByRole("dialog", { name: "Save as", exact: true });
  await expect(save).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(save).toBeHidden();

  // Cmd+C copies the cell selected, from the output's own frame as from a tab's.
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await grid.getByRole("gridcell", { name: "Oslo", exact: true }).click();
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toBe("Oslo\r\n");

  // Save as is on the output as on a tab (spec *save as*, user story 44): it
  // suggests the notebook's folder and the variable's name, not the snapshot's
  // file in Captain Grid's storage, and writes the rows the filter lets through.
  await saveAsIcon(grid).click();
  await expect(savePanel(grid)).toContainText(`df.csv · in ${WORKSPACE}`);
  const saved = join(WORKSPACE, "df-saved.csv");
  rmSync(saved, { force: true });
  try {
    await saveTo(window, grid, saved, "Saved 1 row to df-saved.csv.");
    expect(readFileSync(saved, "utf8")).toBe("city,visits,rating\nOslo,7,3.25\n");
  } finally {
    rmSync(saved, { force: true });
  }

  // The output has no refresh and no *Open in tab*: the cell's own *Open 'df'
  // with Captain Grid* is how the frame reaches a tab.
  await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toHaveCount(0);
  await expect(grid.getByRole("button", { name: "Open in tab", exact: true })).toHaveCount(0);

  // The kernel restarts: the hook goes back in before anything is run, so the
  // first run after it is Captain Grid's.
  await window.getByRole("tab", { name: new RegExp(`^${literal(OUTPUT)}`) }).click();
  await restartKernel(window);
  await expect(window.getByText("Open 'df' with Captain Grid", { exact: true })).toBeHidden({
    timeout: 30_000 * PACE,
  });
  await runCell(window, 0);
  await expect(window.getByText("[1]", { exact: true }).first()).toBeVisible({
    timeout: 30_000 * PACE,
  });
  await expect(outputViewer(window).getByText("Quito", { exact: true })).toBeVisible({
    timeout: 60_000 * PACE,
  });

  // Restarted, saved, closed and reopened: the output's frame was in a session
  // that has ended, and it says so rather than drawing anything.
  await restartKernel(window);
  await expect(window.getByText("Open 'df' with Captain Grid", { exact: true })).toBeHidden({
    timeout: 30_000 * PACE,
  });
  await saveNotebook(window, OUTPUT);
  await runCommand(window, "View: Close All Editors");
  await (await explorerItem(window, OUTPUT)).click();
  await expect(outputViewer(window).getByText(/kernel session that has ended/)).toBeVisible({
    timeout: 60_000 * PACE,
  });

  await saveNotebook(window, OUTPUT);
});

/**
 * The [[no-match card]] fits an output at its least height, with no scroll: the
 * filter is cut at 1 line, and the button is in view and works. It asks of the
 * output's own frame, so the card reads as a viewer tab's does.
 */
test("the no-match card fits a notebook output at its least height", async ({ window }) => {
  test.setTimeout(4 * 60_000 * PACE);

  await openNotebook(window, SMALLEST);
  await runNotebook(window);
  await expect(window.getByText("[1]", { exact: true }).first()).toBeVisible({
    timeout: 30_000 * PACE,
  });
  await expectCellsDone(window);
  await runCell(window, 0);
  const grid = outputViewer(window);
  await expect(grid.getByTestId("column-header")).toHaveCount(2, { timeout: 60_000 * PACE });

  const filter = grid.getByRole("textbox", { name: "Filter" });
  const long = Array.from({ length: 60 }, (_, at) => `word${at}`).join(" or ");
  await filter.fill(long);
  await filter.press("Enter");
  const card = noMatchCard(grid);
  await expect(card).toContainText(/Asked of df · smallest\.ipynb \[\d+\]\./);
  await expectLongFilterCut(card, 1);
  const panel = grid.locator(".nomatchpanel");
  const { needs, has } = await panel.evaluate((node) => ({
    needs: node.scrollHeight,
    has: node.clientHeight,
  }));
  console.log(`The card's panel needs ${needs}px of ${has}px`);
  expect(needs).toBeLessThanOrEqual(has);

  await card.getByRole("button", { name: "Clear filter" }).click();
  await expect(card).toHaveCount(0);
  await expect(filter).toBeFocused();
  await expect(grid.getByText("Lisbon", { exact: true })).toBeVisible();

  await saveNotebook(window, SMALLEST);
});

/**
 * With Data Wrangler installed too, the output carries both extensions'
 * types, and which one draws it is VS Code's to choose and the user's to
 * change, with *Change Presentation* (ADR-0052). Data Wrangler is taken out
 * again, pass or fail, for whatever runs after.
 */
test("with Data Wrangler installed, the output is drawn by either, as the user chooses", async ({
  window,
}) => {
  test.setTimeout(6 * 60_000 * PACE);
  installExtension("ms-toolsai.datawrangler");
  // It draws a polars frame by converting it to pandas as it is displayed.
  const pandas = spawnSync("uv", ["pip", "install", "--python", PYTHON, "pandas", "pyarrow"], {
    encoding: "utf8",
  });
  if (pandas.status !== 0) {
    throw new Error(`installing pandas failed:\n${pandas.stdout}${pandas.stderr}`);
  }
  // Its table in the output is an experiment, off unless it is turned on,
  // and for pandas alone unless polars is turned on too.
  writeSettings({
    "dataWrangler.outputRenderer.enabled": true,
    "dataWrangler.outputRenderer.enabledTypes": { "polars.dataframe.frame.DataFrame": true },
  });
  try {
    await runCommand(window, "Developer: Reload Window");
    await openNotebook(window, OUTPUT);
    await runNotebook(window);
    await expect(window.getByText("[1]", { exact: true }).first()).toBeVisible({
      timeout: 30_000 * PACE,
    });
    await expectCellsDone(window);
    await runCell(window, 0);
    await expect(window.getByText("[3]", { exact: true }).first()).toBeVisible({
      timeout: 30_000 * PACE,
    });
    // Data Wrangler's table, since its type comes first; Captain Grid's is offered beside it.
    const drawn = outputs(window).locator('iframe[title="Captain Grid"]');
    await expect(outputs(window).getByText("per page")).toBeVisible({ timeout: 30_000 * PACE });
    await expect(drawn).toHaveCount(0);
    await changePresentation(window, /^application\/vnd\.captain-grid\.frame\.v1\+json/);
    await expect(drawn).toHaveCount(1, { timeout: 30_000 * PACE });
    await expect(outputViewer(window).getByText("Quito", { exact: true })).toBeVisible({
      timeout: 60_000 * PACE,
    });

    // The choice is remembered: the next run is drawn by Captain Grid straight away.
    await runCell(window, 0);
    await expect(window.getByText("[4]", { exact: true }).first()).toBeVisible({
      timeout: 30_000 * PACE,
    });
    await expect(outputViewer(window).getByText("Quito", { exact: true })).toBeVisible({
      timeout: 60_000 * PACE,
    });

    // And back again, for the tests after this one.
    await changePresentation(window, /^application\/vnd\.microsoft\.datawrangler/);
    await expect(drawn).toHaveCount(0, { timeout: 30_000 * PACE });
    await saveNotebook(window, OUTPUT);
  } finally {
    writeSettings();
    uninstallExtension("ms-toolsai.datawrangler");
  }
});
