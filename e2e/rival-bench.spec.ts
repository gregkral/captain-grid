import { rmSync, symlinkSync } from "node:fs";
import { basename, join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { Measures, mark, processes, rivalJob, shownAs, watchPids, type RivalJob } from "./rival.ts";
import {
  activeWebview,
  COMPARE_WITH_SELECTED,
  expect,
  explorerMenu,
  openExplorerMenu,
  runCommand,
  SELECT_FOR_COMPARE,
  statusTab,
  test,
  WORKSPACE,
} from "./vscode.ts";

/**
 * The VS Code contenders of the [[rival benchmark]] (ADR-0119): one tool in the real VS Code,
 * timed as a user waits for it. `make rival-bench` runs it, one job at a time, and gives the
 * job in `RIVAL_JOB` (`rival.ts`). Skipped without it, so the UI suite never pays for it.
 *
 * Not a check: nothing here fails on a number. Each wait is given the runner's time limit,
 * and each time is written as soon as it is measured, so a job that the runner stops at its
 * limit keeps what it reached. A time that is not there was not reached.
 *
 * To add a tool, add a `Tool` to `TOOLS`. To add a task, add it to `TASKS`.
 */

/** One tool, as the tasks drive it. */
type Tool = {
  /** The command line of the process that the runner watches: the engine, or a kernel. */
  watched: RegExp;
  /** Open `file`, which the explorer shows, as a user does. Resolve with the moment of the click. */
  open(window: Page, file: string): Promise<number>;
  /**
   * Compare `right` against `left`, which the explorer shows, as a user does. Resolve with the
   * moment of the click that starts the comparison. A tool with no comparison has none.
   */
  compare?(window: Page, left: string, right: string): Promise<number>;
  /** Resolve when the comparison in `page` has drawn its first differences. */
  differences?(page: FrameLocator, wait: number): Promise<void>;
  /** The page of the tab in front. */
  page(window: Page): FrameLocator;
  /** The drawn cells of the data, which show once the first rows are drawn. */
  cells(page: FrameLocator): Locator;
  /** The drawn cells of the `id` column, once the first rows are drawn. */
  idCells(page: FrameLocator): Promise<Locator>;
  /** The element whose vertical scroll bar is dragged. */
  scroller(page: FrameLocator): Locator;
  /** How wide the scroll bar is, at the scroller's right edge, in CSS pixels. */
  bar: number;
  /** Give the grid the focus, so that a key goes to it, with no scroll. */
  focus(window: Page, page: FrameLocator): Promise<void>;
  /** Close the tab in front, so that the next open is a new tab. */
  close(window: Page): Promise<void>;
};

const TOOLS: Record<string, Tool> = {
  "captain-grid": {
    watched: /-m captain_grid_engine$/,
    open: (window, file) => pickTimed(window, file, "Open with Captain Grid"),
    compare: async (window, left, right) => {
      // The two-step route: the left file is selected first, as it is not timed.
      await explorerMenu(window, left, SELECT_FOR_COMPARE);
      return pickTimed(window, right, COMPARE_WITH_SELECTED);
    },
    differences: async (page, wait) => {
      // The tab opens on the whole file (ADR-0074). The comparison is done when the status
      // switch counts its differences, and the first rows are drawn when a data cell shows.
      await expect(statusTab(page, "Differences")).toBeVisible({ timeout: wait });
      await page.getByRole("gridcell").first().waitFor({ state: "visible", timeout: wait });
    },
    page: activeWebview,
    cells: (page) => page.getByRole("gridcell"),
    idCells: async (page) => {
      // A cell names its column by the column's key, which its header holds too.
      const header = page.locator(".headers .cell[data-key]").filter({
        has: page.locator(".name").getByText("id", { exact: true }),
      });
      const key = await header.first().getAttribute("data-key");
      return page.locator(`[role="gridcell"][data-key="${key}"]`);
    },
    scroller: (page) => page.getByTestId("grid-scroll"),
    // VS Code's default bar in a webview, which the tab keeps (`style.css`, on `body`).
    bar: 10,
    focus: async (_window, page) => {
      await page.getByRole("gridcell").first().click();
    },
    close: (window) => runCommand(window, "View: Close Editor"),
  },
};

/**
 * What the tool is timed doing. Each writes its measures as it goes, and calls `watch` when
 * the runner is to start watching the tool's processes: what ended before is not counted.
 * `root` is VS Code's main process, which the tool's processes run under.
 */
type Task = (
  job: RivalJob,
  tool: Tool,
  window: Page,
  watch: () => void,
  root: number,
) => Promise<void>;

const TASKS: Record<string, Task> = {
  open: openAndScroll,
  warm: warmOpen,
  compare: compareTwo,
};

/** How long the memory is left with no input after the first rows, before it is read. */
const IDLE_MS = 10_000;

const job = rivalJob();

// Before any window opens, so the UI suite pays nothing for it.
test.skip(job === undefined, "make rival-bench HOST=1 runs it");
// A second try would open warm, and measure what the first try did not reach.
test.describe.configure({ retries: 0 });

test("rival bench", async ({ window, app }) => {
  const { tool: name, task: named } = job!;
  const tool = TOOLS[name];
  const task = TASKS[named];
  if (!tool || !task) {
    throw new Error(`No tool ${name} or no task ${named} in rival-bench.spec.ts.`);
  }
  // The runner stops the job at its limit: four waits of it is room to spare.
  test.setTimeout((4 * job!.seconds + 120) * 1000);
  const root = app.process().pid!;
  let pids: { stop: () => void } | undefined;
  try {
    const watch = () => {
      pids ??= watchPids(job!, root, tool.watched);
    };
    await task(job!, tool, window, watch, root);
  } finally {
    pids?.stop();
  }
});

/**
 * *Open and scroll*: a cold open of `a` to its first rows, the memory after 10 s of no input,
 * a drag of the scroll bar thumb to the bottom until the last row's `id` is drawn, then
 * the key to the end from the top until the same (`TO_END`).
 *
 * The open is cold: the window is new, and so is its cache of [[normalised parquet]]s
 * (`cache.ts`, one folder for each window, ADR-0044).
 */
/**
 * The key that scrolls a page to its end: Ctrl+End on Linux and Windows. On macOS,
 * Chromium does not scroll on Ctrl+End, so the key is End, as a Mac keyboard does it.
 */
const TO_END = process.platform === "darwin" ? "End" : "Control+End";

async function openAndScroll(
  job: RivalJob,
  tool: Tool,
  window: Page,
  watch: () => void,
): Promise<void> {
  const measures = new Measures(job.measures);
  const wait = job.seconds * 1000;
  const file = await placed(window, job.left);
  watch();
  const page = await firstRows(job, tool, window, file, measures);

  const ids = await tool.idCells(page);
  const last = ids.filter({ hasText: shownAs(job.last_id) });
  const dragged = await dragToBottom(window, tool.scroller(page), tool.bar);
  await last.first().waitFor({ state: "visible", timeout: wait });
  measures.took("last_row_drag", dragged, Date.now());

  await tool.scroller(page).evaluate((scroller) => {
    scroller.scrollTop = 0;
  });
  await expect(last).toHaveCount(0, { timeout: wait });
  await ids.first().waitFor({ state: "visible", timeout: wait });
  await tool.focus(window, page);
  const pressed = Date.now();
  await window.keyboard.press(TO_END);
  await last.first().waitFor({ state: "visible", timeout: wait });
  measures.took("last_row_end", pressed, Date.now());
}

/**
 * *Compare two files*: `a` and `b` compared in the tab, timed from the click that starts the
 * comparison to the first differences drawn (`first_differences`, which the table reads).
 * The window is new, so its cache of [[normalised parquet]]s is empty: the comparison is cold.
 * The engine's process tree is watched from before the click.
 */
async function compareTwo(
  job: RivalJob,
  tool: Tool,
  window: Page,
  watch: () => void,
): Promise<void> {
  if (!tool.compare || !tool.differences) {
    throw new Error(`${job.tool} has no comparison in rival-bench.spec.ts.`);
  }
  const wait = job.seconds * 1000;
  const left = await placed(window, job.left);
  const right = await placed(window, job.right);
  watch();
  const clicked = await tool.compare(window, left, right);
  await tool.differences(tool.page(window), wait);
  new Measures(job.measures).took("first_differences", clicked, Date.now());
}

/**
 * The warm open, a contender of its own (`<name>-warm`): `a` is opened once and closed, not
 * timed and not watched, and then opened again in a new tab of the same window, whose cache
 * now holds it. Timed to the first rows, with the memory 10 s after them.
 */
async function warmOpen(
  job: RivalJob,
  tool: Tool,
  window: Page,
  watch: () => void,
  root: number,
): Promise<void> {
  const wait = job.seconds * 1000;
  const file = await placed(window, job.left);
  await tool.open(window, file);
  await tool.cells(tool.page(window)).first().waitFor({ state: "visible", timeout: wait });
  await tool.close(window);
  // The first tab's process ends before the runner watches, so its memory is not counted.
  await expect
    .poll(() => processes(root, tool.watched), {
      timeout: wait,
      message: "the first tab's process ends",
    })
    .toEqual([]);
  watch();
  await firstRows(job, tool, window, file, new Measures(job.measures));
}

/**
 * Open `file` and time it to the first rows (`first_rows`), then leave it 10 s with no input
 * and mark the memory (`idle`). Resolve with the tab's page.
 */
async function firstRows(
  job: RivalJob,
  tool: Tool,
  window: Page,
  file: string,
  measures: Measures,
): Promise<FrameLocator> {
  const clicked = await tool.open(window, file);
  const page = tool.page(window);
  await tool
    .cells(page)
    .first()
    .waitFor({ state: "visible", timeout: job.seconds * 1000 });
  measures.took("first_rows", clicked, Date.now());
  await window.waitForTimeout(IDLE_MS);
  mark(job, "idle");
  // The runner reads the memory at its next sample, a tenth of a second from now.
  await window.waitForTimeout(500);
  return page;
}

/**
 * Put `file` in the workspace as a link, so that the explorer shows it with no copy of a
 * file of millions of rows. Resolve with its name in the explorer.
 */
async function placed(window: Page, file: string): Promise<string> {
  const name = basename(file);
  const link = join(WORKSPACE, name);
  rmSync(link, { force: true });
  symlinkSync(file, link);
  await runCommand(window, "Refresh Explorer");
  return name;
}

/**
 * Right-click `file` in the explorer and take `item` from its menu, with the Enter of a
 * focused item, as `choose` in `vscode.ts` does. Resolve with the moment of the Enter.
 */
async function pickTimed(window: Page, file: string, item: string): Promise<number> {
  const menu = await openExplorerMenu(window, file);
  const choice = menu.getByRole("menuitem", { name: item, exact: true });
  await choice.hover();
  await expect(choice).toBeFocused();
  const at = Date.now();
  await window.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  return at;
}

/**
 * Drag the thumb of `scroller`'s vertical scroll bar, which is at the top, down to the bottom
 * of the bar, and let go. Resolve with the moment of the press.
 */
async function dragToBottom(window: Page, scroller: Locator, bar: number): Promise<number> {
  const box = await scroller.boundingBox();
  if (!box) {
    throw new Error("The scroller is not on the screen.");
  }
  const x = box.x + box.width - bar / 2;
  await window.mouse.move(x, box.y + 3);
  const at = Date.now();
  await window.mouse.down();
  // To the bar's last pixel and not past it: past the tab's frame, the frame lost the drag,
  // and the thumb stopped 2% short of the end (seen in the container).
  await window.mouse.move(x, box.y + box.height - 1, { steps: 20 });
  await window.mouse.up();
  return at;
}
