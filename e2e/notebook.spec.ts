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
  expectInTheBar,
  SELECT_FOR_COMPARE,
  COMPARE_WITH_SELECTED,
} from "./vscode.ts";
import { FRAME_COLUMNS } from "./files.ts";
import { frameHeight } from "../src/renderer/height.ts";
import { COMPARE_OUTPUT } from "../src/view/messages.ts";

/**
 * A notebook's [[snapshot]] (ADR-0051) and [[output viewer]] (ADR-0052), in
 * two tests. Each test has one notebook and one kernel start, as a kernel
 * start is the costly part; each check is a step of one of the two (the UI
 * suite's budget, criterion (e)).
 *
 * - A cell that builds a polars DataFrame and ends in `df` runs, and the
 *   DataFrame opens from VS Code's Notebook Variables view. Two snapshots of
 *   it, either side of a cell that changes it, are compared. The snapshot's
 *   refresh follows the kernel's count and ends with the kernel.
 * - The DataFrame is drawn in its cell's output by the viewer. A cell
 *   compares two frames with `captain_grid.compare`, and its output opens the
 *   comparison again.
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
/** The notebook of the Notebook Variables view's test: `df`, and a cell that changes it. */
const VARIABLES = "variables.ipynb";
/** The notebook of the output viewer's test: `df`, a cell that compares it, and padding to scroll. */
const OUTPUT = "output.ipynb";

/** An int and a string beside it, which the variables views offer no snapshot of. */
const CELL = `import polars as pl

df = pl.DataFrame({
${FRAME_COLUMNS.map(([column, , values]) => `    ${JSON.stringify(column)}: ${JSON.stringify(values)},`).join("\n")}
})
rows = df.height
label = "cities"
df`;

/** A cell of nothing but comments, tall enough that the notebook scrolls past the first. */
const PADDING = Array.from({ length: 60 }, (_, at) => `# ${at}`).join("\n");

/** The one value the second cells change: Oslo's visits, 7 before it and 8 after. */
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
  writeFileSync(join(WORKSPACE, VARIABLES), JSON.stringify(ipynb(CELL, CHANGE), null, 1));
  writeFileSync(join(WORKSPACE, OUTPUT), JSON.stringify(ipynb(CELL, COMPARING, PADDING), null, 1));
  mkdirSync(join(WORKSPACE, ".vscode"), { recursive: true });
  // The venv's Python is the interpreter, and a restart is done without a
  // question. VS Code's Notebook Variables view (off by default) is on before
  // the window opens: a setting written while the window is open can be read
  // after the editor change that asks for the view (`showNotebookVariables`).
  writeFileSync(
    join(WORKSPACE, ".vscode", "settings.json"),
    JSON.stringify(
      {
        "python.defaultInterpreterPath": PYTHON,
        "jupyter.askForKernelRestart": false,
        "notebook.variablesView": true,
      },
      null,
      2,
    ),
  );
});

// Taken out again, so the tests after this one run with no Jupyter extension,
// as most users do, and their explorer holds none of this.
test.afterAll(() => {
  uninstallExtension("ms-toolsai.jupyter");
  rmSync(join(WORKSPACE, VARIABLES), { force: true });
  rmSync(join(WORKSPACE, OUTPUT), { force: true });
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

/** Restart the notebook's kernel, from its own toolbar, without being asked to confirm (the settings). */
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
async function openNotebook(window: Page, notebook: string): Promise<void> {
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

/** The tab of the notebook `name`, which a click puts in front. */
function notebookTab(window: Page, name: string): Locator {
  return window.getByRole("tab", { name: new RegExp(`^${literal(name)}`) });
}

/**
 * The viewer of `df` in front, titled by the variable, `notebook` and the
 * kernel's latest count, `[1]` unless `count` says otherwise, and each
 * column's name and type and every value the cell gave it.
 */
async function expectDf(window: Page, notebook: string, count = 1): Promise<void> {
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
 * VS Code's own Notebook Variables view, shown in Run and Debug's with `df`
 * in it, once `notebook`'s first cell has run as the kernel's `[1]`. It gives
 * the kernel's count when `df` is there: `[1]`, or more where the cell had to
 * run again.
 *
 * VS Code adds the view on a change of the editor in front, and only for a
 * notebook whose kernel is selected: a step to a text editor and back asks
 * again where it is not there yet.
 *
 * The Jupyter extension keeps the variables it read for each count of the
 * kernel (`provideVariables`, version 2025.9). Where its first read for a
 * count gets no variables (a read during the cell's run, when the count is
 * already 1 and `df` is not set), the view stays empty for that count: a
 * refresh, or a step to another notebook and back, reads the same empty list.
 * Only a new count reads again. This made the test flaky in two full runs of
 * the UI suite and two `GREP` runs. So where `df` is not in the view, the
 * cell runs again.
 */
async function showNotebookVariables(window: Page, notebook: string): Promise<number> {
  await runCommand(window, "View: Show Run and Debug");
  const quickOpen = window.locator(".quick-input-widget");
  const view = window.getByRole("tree", { name: "Notebook Variables" });
  let count = 1;
  await expect(async () => {
    if (!(await view.isVisible())) {
      await window.keyboard.press("ControlOrMeta+P");
      await expect(quickOpen).toBeVisible();
      await window.keyboard.insertText("settings.json");
      await quickOpen
        .getByRole("option", { name: /^settings\.json/ })
        .first()
        .click();
      await expect(window.getByRole("tab", { name: /^settings\.json/ })).toBeVisible();
      await notebookTab(window, notebook).click();
    }
    try {
      await expect(notebookVariable(window, "df")).toBeVisible({ timeout: 5_000 * PACE });
    } catch (error) {
      if (await view.isVisible()) {
        count += 1;
        await runCell(window, 0);
        await expect(window.getByText(`[${count}]`, { exact: true }).first()).toBeVisible({
          timeout: 30_000 * PACE,
        });
        await expectCellsDone(window);
      }
      throw error;
    }
  }).toPass({ timeout: 60_000 * PACE });
  return count;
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

/**
 * Save `name`, as a run left it changed: a notebook left unsaved is kept by
 * the profile over the window's close and reopened in the next test's window.
 */
async function saveNotebook(window: Page, name: string): Promise<void> {
  const notebook = notebookTab(window, name);
  await notebook.click();
  await window.keyboard.press("ControlOrMeta+S");
  await expect(notebook).not.toHaveClass(/dirty/);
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

/** The `at`th [[output viewer]]'s page, inside the output webview; -1 is the last. */
function outputViewer(window: Page, at = 0): FrameLocator {
  return outputs(window).locator('iframe[title="Captain Grid"]').nth(at).contentFrame();
}

/**
 * One kernel, and each check a step: `df` opens from the Notebook Variables
 * view; a snapshot selected before a cell that changes it compares with one
 * taken after; and a snapshot's refresh follows the kernel's count, then
 * ends with the kernel, as the comparison's does.
 */
test("a notebook's DataFrame opens in the viewer from the Notebook Variables view", async ({
  window,
}) => {
  test.setTimeout(4 * 60_000 * PACE);
  const title = (count: number) => `df · ${VARIABLES} [${count}]`;
  /** The comparison's title, `left` and `right` the counts of its sides. */
  const pair = (left: number, right: number) => `${title(left)} ↔ ${title(right)}`;
  // A viewer's tab, and not the comparison's, whose title begins with a viewer's.
  const viewerTab = (count: number) =>
    window.getByRole("tab", { name: new RegExp(`^${literal(title(count))}(?! ↔)`) });

  await openNotebook(window, VARIABLES);
  await runNotebook(window, () => runCell(window, 0));
  const first = await showNotebookVariables(window, VARIABLES);
  const second = first + 1;

  await test.step("a notebook's DataFrame opens in the viewer from the Notebook Variables view", async () => {
    // An int and a string are not offered it.
    for (const name of ["rows", "label"]) {
      const menu = await notebookVariableMenu(window, name);
      await expect(menu.getByRole("menuitem").first()).toBeVisible();
      await expect(menu.getByRole("menuitem", { name: "Open with Captain Grid" })).toHaveCount(0);
      await window.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
    await choose(window, await notebookVariableMenu(window, "df"), "Open with Captain Grid");
    await expectDf(window, VARIABLES, first);
  });

  /**
   * *Select for Compare* on `df`, a cell that changes one of its values, then
   * *Compare with Selected* on `df`: the comparison shows that one change, the
   * selected snapshot on the left, each side titled by the count it was taken at.
   */
  await test.step("two snapshots of a notebook's DataFrame, either side of a cell, compare", async () => {
    // The view shows the variables of the notebook in front.
    await notebookTab(window, VARIABLES).click();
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
    await expect(window.getByText(`[${second}]`, { exact: true }).first()).toBeVisible({
      timeout: 30_000 * PACE,
    });
    await expect(window.getByText("Open 'df' with Captain Grid", { exact: true })).toHaveCount(2, {
      timeout: 30_000 * PACE,
    });
    await expectCellsDone(window);
    // And the second cell's output viewer (the last) has its rows: it asks the kernel for
    // them, and while it asks the kernel is busy and the snapshot is refused
    // ("the notebook's kernel is running a cell"). No cell runs then.
    await expect(outputViewer(window, -1).getByText(CHANGED.after, { exact: true })).toBeVisible({
      timeout: 60_000 * PACE,
    });
    await choose(window, await notebookVariableMenu(window, "df"), COMPARE_WITH_SELECTED);

    await expect(
      window.getByRole("tab", { name: pair(first, second), exact: true, selected: true }),
    ).toBeVisible({ timeout: 60_000 * PACE });
    const grid = activeWebview(window);
    // The engine proposes no key for three rows, so the changed row is Oslo's
    // as it was, removed, and as it is, added; the other two are unchanged.
    await counted(grid, { changed: 0, added: 1, removed: 1 });
    // Each side named by its title, whole: a title is not split as a path is.
    for (const count of [first, second]) {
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
    await expect(titles.nth(0)).toHaveText(new RegExp(literal(title(first))));
    await grid.getByRole("button", { name: "Swap Sides" }).click();
    await expect(window.getByRole("tab", { name: pair(second, first) })).toBeVisible();
    await expect(titles.nth(0)).toHaveText(new RegExp(literal(title(second))));
    await expect(titles.nth(1)).toHaveText(new RegExp(literal(title(first))));
    await counted(grid, { changed: 0, added: 1, removed: 1 });
    await expect(grid.getByRole("combobox", { name: /file path$/ })).toHaveCount(0);
    await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  });

  await test.step("a notebook snapshot's refresh follows the kernel's count, and ends with the kernel", async () => {
    // The viewer of the first snapshot, which kept its page while hidden (ADR-0060):
    // the second cell made the kernel's count one more, and a refresh takes df as it is
    // now, and says so.
    await viewerTab(first).click();
    const grid = activeWebview(window);
    const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
    await expect(grid.getByText("Lisbon", { exact: true })).toBeVisible();
    await refresh.click();
    await expect(viewerTab(second)).toBeVisible({ timeout: 30_000 * PACE });
    await expect(grid.getByText(CHANGED.after, { exact: true })).toBeVisible();

    // The kernel restarted, its df is gone: the refresh is off and says why,
    // the rows stay. The comparison's refresh ends with it too.
    await notebookTab(window, VARIABLES).click();
    await restartKernel(window);
    await expect(window.getByText("Open 'df' with Captain Grid", { exact: true })).toHaveCount(0, {
      timeout: 30_000 * PACE,
    });
    await viewerTab(second).click();
    await expect(grid.getByText("Session ended", { exact: true })).toBeVisible({
      timeout: 30_000 * PACE,
    });
    await expect(refresh).toBeDisabled();
    await expect(grid.getByText("Lisbon", { exact: true })).toBeVisible();
    await window.getByRole("tab", { name: pair(second, first), exact: true }).click();
    await expect(grid.getByText("Session ended", { exact: true })).toBeVisible({
      timeout: 30_000 * PACE,
    });
    await expect(refresh).toBeDisabled();
  });

  await saveNotebook(window, VARIABLES);
});

/**
 * One kernel, and each check a step: `df` is drawn in its cell's output by
 * the viewer; a cell's `captain_grid.compare` opens a comparison of two
 * frames; and that cell's output opens the comparison again, until the
 * kernel no longer holds the frames.
 *
 * The display hook is installed the first time Captain Grid sees the kernel,
 * which is after the run that started it: that run's output is Jupyter's, and
 * the next is Captain Grid's. The `captain_grid` import works only after it too.
 */
test("a notebook's DataFrame is drawn in its cell's output by the viewer", async ({
  clipboard,
  app,
  window,
}) => {
  test.setTimeout(5 * 60_000 * PACE);

  await openNotebook(window, OUTPUT);
  await runNotebook(window, () => runCell(window, 0));
  const drawn = outputs(window).locator('iframe[title="Captain Grid"]');
  // The run that started the kernel went ahead of the hook: its output is Jupyter's.
  await expect(window.getByText("[1]", { exact: true }).first()).toBeVisible({
    timeout: 30_000 * PACE,
  });
  await expectCellsDone(window);
  await expect(outputs(window).getByText("Lisbon").first()).toBeVisible({ timeout: 30_000 * PACE });
  await expect(drawn).toHaveCount(0);
  await runCell(window, 0);
  await expect(window.getByText("[2]", { exact: true }).first()).toBeVisible({
    timeout: 30_000 * PACE,
  });
  await expect(drawn).toHaveCount(1, { timeout: 30_000 * PACE });

  /**
   * An [[output viewer]] (ADR-0052): every value of `df`, a height that cuts
   * no row, the keys its own page reads, a filter run by its engine, a copy and
   * Save as, and neither a refresh nor *Open in tab* in its bar.
   */
  await test.step("a notebook's DataFrame is drawn in its cell's output by the viewer", async () => {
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
      (frame) =>
        parseFloat(frame.parentElement!.style.height) - frame.getBoundingClientRect().height,
    );
    const needs = inPage + aroundPage;
    console.log(`An output of ${rows} rows needs ${needs}px, and opens at ${frameHeight(rows)}px`);
    expect(frameHeight(rows)).toBeGreaterThanOrEqual(needs);
    expect(frameHeight(rows)).toBeLessThan(needs + 6);

    // A wheel over a grid with nothing to scroll is the notebook's: it scrolls on.
    const firstCell = window.locator(".notebook-editor .code-cell-row").first();
    const top = async () => (await firstCell.boundingBox())?.y ?? 0;
    const before = await top();
    await drawn.hover({ position: { x: 300, y: 150 } });
    await window.mouse.wheel(0, 400);
    await expect.poll(top).toBeLessThan(before - 10);
    await window.mouse.wheel(0, -400);

    // The filter box is in the bar, as a viewer tab's is, and no filter row is under it (ADR-0092).
    await expect(grid.locator(".filterline")).toHaveCount(0);
    await expectInTheBar(grid, 180);

    // Ctrl+F puts the cursor in the box: the output's page reads the key, as VS
    // Code cannot bind one to an output (ADR-0093). The page reads the bar's
    // other keys from the same list (`OUTPUT_KEYS`).
    const filter = grid.getByRole("textbox", { name: "Filter" });
    await grid.getByText("Lisbon", { exact: true }).click();
    await window.keyboard.press("ControlOrMeta+f");
    await expect(filter).toBeFocused();

    // The engine answers a filter.
    await filter.fill("Oslo");
    await filter.press("Enter");
    await expect(grid.getByText("Lisbon", { exact: true })).toBeHidden({ timeout: 30_000 * PACE });
    await expect(grid.getByText("Oslo", { exact: true })).toBeVisible();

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
  });

  const title = (name: string) => `${name} · ${OUTPUT} [3]`;
  const tab = window.getByRole("tab", { name: `${title("df")} ↔ ${title("df_b")}`, exact: true });

  /**
   * `captain_grid.compare` in a cell opens a comparison of the two frames at
   * once, the first on the left, each side titled by its variable and the
   * cell's count, with no path field and a refresh that says to run the cell
   * again.
   */
  await test.step("a cell's captain_grid.compare opens a comparison of two frames", async () => {
    await notebookTab(window, OUTPUT).click();
    await runCell(window, 1);
    await expect(tab).toBeVisible({ timeout: 60_000 * PACE });
    const grid = activeWebview(window);
    await counted(grid, { changed: 0, added: 1, removed: 1 });
    const titles = grid.locator(".paths .pathbox");
    await expect(titles.nth(0)).toHaveText(new RegExp(literal(title("df"))));
    await expect(titles.nth(1)).toHaveText(new RegExp(literal(title("df_b"))));
    await expect(grid.getByText(CHANGED.before, { exact: true })).toBeVisible();
    await expect(grid.getByText(CHANGED.after, { exact: true })).toBeVisible();
    // Each side is a snapshot: no path field to point it at a file.
    await expect(grid.getByRole("combobox", { name: /file path$/ })).toHaveCount(0);
    // Only the cell, run again, takes the frames again.
    await expect(grid.getByText("Run the cell again", { exact: true })).toBeVisible();
    await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeDisabled();
  });

  /**
   * A `captain_grid.compare` output is one line that names both sides, with an
   * **Open comparison** button: a closed tab opens again from it. A notebook
   * opened again opens no tab by itself, and once the kernel no longer holds
   * the frames, the button gives its place to the line an output viewer shows
   * for a frame that is gone.
   *
   * In the reopened notebook, the first cell's output viewer asks the host for
   * its frame and says that it is gone: then the host has the notebook open,
   * and a tab that opened by itself would be there.
   */
  await test.step("a cell's compare output opens its comparison again, and a reopened notebook opens no tab", async () => {
    await expect(
      outputs(window).getByText(COMPARE_OUTPUT.line("df", "df_b"), { exact: true }),
    ).toBeVisible({ timeout: 30_000 * PACE });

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
    await notebookTab(window, OUTPUT).click();
    await restartKernel(window);
    await expect(window.getByText("Open 'df' with Captain Grid", { exact: true })).toBeHidden({
      timeout: 30_000 * PACE,
    });
    await saveNotebook(window, OUTPUT);
    await runCommand(window, "View: Close All Editors");
    await (await explorerItem(window, OUTPUT)).click();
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
  });

  await saveNotebook(window, OUTPUT);
});
