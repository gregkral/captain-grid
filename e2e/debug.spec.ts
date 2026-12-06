import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  activeWebview,
  E2E,
  expect,
  explorerItem,
  installExtension,
  literal,
  runCommand,
  test,
  variablesMenu,
  venvPython,
  WORKSPACE,
  PACE,
} from "./vscode.ts";

/**
 * A [[debug snapshot]]: a script that builds a polars DataFrame is debugged to a
 * breakpoint, and the DataFrame is opened from the Variables pane with *Open
 * with Captain Grid*.
 *
 * The script runs in a venv of its own under `tmp/e2e/`, with polars in it: it
 * is the user's program, not Captain Grid's environment, which the snapshot never
 * touches (`src/snapshot.ts`). Debugging it takes the Python and Python
 * Debugger extensions, from the Marketplace. Both are set up here rather than
 * in `prepare`, so a run that `GREP`s past this file does without them.
 */

const DEBUGGEE = join(E2E, "debuggee");
const PYTHON = venvPython(DEBUGGEE);
const SCRIPT = "snapshot.py";

/**
 * The DataFrame the script builds, a column of each of text, int and float,
 * and every value one no other cell holds, so each is found by its text alone.
 * Each column's values are written into the script as JSON, which Python reads
 * as the same lists.
 */
const COLUMNS: [string, string, (string | number)[]][] = [
  ["city", "text", ["Lisbon", "Oslo", "Quito"]],
  ["visits", "int", [12, 7, 31]],
  ["rating", "float", [4.5, 3.25, 4.75]],
];

/**
 * Inside a function, so `df` is a local and the Variables pane shows it
 * without expanding anything but the frame's locals; `breakpoint()` is
 * debugpy's, and stops there.
 */
const PROGRAM = `import polars as pl


def main():
    df = pl.DataFrame({
${COLUMNS.map(([column, , values]) => `        ${JSON.stringify(column)}: ${JSON.stringify(values)},`).join("\n")}
    })
    breakpoint()
    return df


main()
`;

/**
 * The line the program is paused on, which the tab's title names: debugpy stops
 * on the line after `breakpoint()`, as `pdb` does.
 */
const PAUSED_LINE = PROGRAM.split("\n").indexOf("    return df") + 1;

// The tests of this file run one after another in one worker, as `fullyParallel`
// would run the costly `beforeAll` and `afterAll` again in each worker it
// gave a test of this file to, and the venv is in one folder for all of them.
test.describe.configure({ mode: "default" });

// Two Marketplace extensions from their cache (`MARKETPLACE`), and polars installed into a new venv.
test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(5 * 60_000 * PACE);
  installExtension("ms-python.python");
  installExtension("ms-python.debugpy");
  for (const args of [
    ["venv", "--clear", DEBUGGEE],
    ["pip", "install", "--python", PYTHON, "polars"],
  ]) {
    const ran = spawnSync("uv", args, { encoding: "utf8" });
    if (ran.status !== 0) {
      throw new Error(`uv ${args.join(" ")} failed:\n${ran.stdout}${ran.stderr}`);
    }
  }
  placeProgram();
});

// The workspace is emptied once a run, so the script and its launch.json are
// taken out again rather than left in the explorer of the tests after this one.
test.afterAll(() => {
  rmSync(join(WORKSPACE, SCRIPT), { force: true });
  rmSync(join(WORKSPACE, ".vscode"), { recursive: true, force: true });
});

/**
 * The script and a launch configuration that runs it in the venv, in the
 * workspace before the window opens: a launch.json written after is not seen.
 */
function placeProgram(): void {
  writeFileSync(join(WORKSPACE, SCRIPT), PROGRAM);
  mkdirSync(join(WORKSPACE, ".vscode"), { recursive: true });
  const launch = {
    version: "0.2.0",
    configurations: [
      {
        name: "snapshot",
        type: "debugpy",
        request: "launch",
        program: join(WORKSPACE, SCRIPT),
        python: PYTHON,
        console: "internalConsole",
      },
    ],
  };
  writeFileSync(join(WORKSPACE, ".vscode", "launch.json"), JSON.stringify(launch, null, 2));
}

test("a DataFrame at a breakpoint opens in the viewer, and its refresh ends with the session", async ({
  window,
}) => {
  test.setTimeout(3 * 60_000 * PACE);

  // The script opened first, as a user does before F5: pressed on a window
  // just opened, F5 found no debugger to start and did nothing.
  await (await explorerItem(window, SCRIPT)).click();
  await expect(window.getByRole("tab", { name: SCRIPT })).toBeVisible();
  await window.keyboard.press("F5");
  // Paused, the pane shows the frame's scopes folded.
  await window.getByRole("treeitem", { name: "Locals" }).click();
  await variablesMenu(window, "df", "Open with Captain Grid");

  // Titled by the variable and where it was taken.
  await expect(
    window.getByRole("tab", { name: new RegExp(`^df · ${literal(SCRIPT)}:${PAUSED_LINE}\\b`) }),
  ).toBeVisible({ timeout: 60_000 * PACE });
  const grid = activeWebview(window);
  await expect(grid.getByTestId("column-header")).toHaveCount(COLUMNS.length);
  for (const [column, type, values] of COLUMNS) {
    const header = grid
      .getByTestId("column-header")
      .filter({ has: grid.getByText(column, { exact: true }) });
    await expect(header).toHaveCount(1);
    await expect(header.getByText(type, { exact: true })).toBeVisible();
    for (const value of values) {
      await expect(grid.getByText(String(value), { exact: true })).toBeVisible();
    }
  }
  // A snapshot has no file to open as text (ADR-0076).
  const titleBar = window.locator(".editor-group-container.active .editor-actions");
  await expect(titleBar.getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(titleBar.getByRole("button", { name: "Open as Text", exact: true })).toHaveCount(0);
  // Nor a header row to set: its frame is fixed in the code (ADR-0078).
  await expect(grid.getByRole("button", { name: "Read as" })).toHaveCount(0);
  const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
  await expect(refresh).toBeEnabled();

  await runCommand(window, "Debug: Stop");

  // Off, and saying why; the rows the snapshot holds stay on screen.
  await expect(grid.getByText("Session ended", { exact: true })).toBeVisible();
  await expect(refresh).toBeDisabled();
  await expect(grid.getByText("Lisbon", { exact: true })).toBeVisible();
});

/**
 * A snapshot's viewer is looked at between steps: the user filters it, goes
 * back to their code, and returns to find the filter still typed and in force
 * — and a refresh, which takes the snapshot again, runs it over the new one.
 * Over `visits`, `[visits] > 10` lets Lisbon's 12 and Quito's 31 through.
 */
test("a snapshot's filter outlasts going back to the code, and its refresh", async ({
  window,
}) => {
  test.setTimeout(3 * 60_000 * PACE);
  const filter = "[visits] > 10";
  await (await explorerItem(window, SCRIPT)).click();
  await expect(window.getByRole("tab", { name: SCRIPT })).toBeVisible();
  await window.keyboard.press("F5");
  await window.getByRole("treeitem", { name: "Locals" }).click();
  await variablesMenu(window, "df", "Open with Captain Grid");
  const tab = window.getByRole("tab", { name: /^df · / });
  await expect(tab).toBeVisible({ timeout: 60_000 * PACE });
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await expect(grid.getByText("Oslo", { exact: true })).toBeVisible();
  await filterBox.pressSequentially(filter);
  await filterBox.press("Enter");
  await expect(grid.getByText("2 of 3 rows", { exact: true })).toBeVisible();

  // To the script's tab, just before the viewer's, and back, by command rather
  // than by a click, which the floating debug toolbar can lie over.
  await runCommand(window, "View: Open Previous Editor");
  await expect(tab).toHaveAttribute("aria-selected", "false");
  await runCommand(window, "View: Open Next Editor");
  await expect(tab).toHaveAttribute("aria-selected", "true");

  const back = activeWebview(window);
  await expect(back.getByRole("textbox", { name: "Filter" })).toHaveValue(filter);
  await expect(back.getByText("2 of 3 rows", { exact: true })).toBeVisible();
  await expect(back.getByText("Oslo", { exact: true })).toHaveCount(0);

  await back.getByRole("button", { name: "Refresh", exact: true }).click();

  await expect(back.getByRole("textbox", { name: "Filter" })).toHaveValue(filter);
  await expect(back.getByText("2 of 3 rows", { exact: true })).toBeVisible();
  await expect(back.getByText("Lisbon", { exact: true })).toBeVisible();
  await expect(back.getByText("Oslo", { exact: true })).toHaveCount(0);
  await runCommand(window, "Debug: Stop");
});
