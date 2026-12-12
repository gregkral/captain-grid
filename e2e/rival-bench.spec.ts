import { mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { Measures, mark, processes, rivalJob, shownAs, watchPids, type RivalJob } from "./rival.ts";
import {
  activeWebview,
  COMPARE_WITH_SELECTED,
  expect,
  explorerMenu,
  installExtension,
  installFiles,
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
  /** The page of the tab in front, once the tab shows it. */
  page(window: Page): Promise<FrameLocator>;
  /** The drawn cells of the data, which show once the first rows are drawn. */
  cells(page: FrameLocator): Locator;
  /** The file's last row, once it is drawn with its data. Called once the first rows are drawn. */
  lastRow(page: FrameLocator, job: RivalJob): Promise<Locator>;
  /** The element whose vertical scroll bar is dragged. */
  scroller(page: FrameLocator): Locator;
  /** How wide the scroll bar is, at the scroller's right edge, in CSS pixels. */
  bar: number;
  /**
   * Where the thumb's track starts below the scroller's top and ends above its bottom, in CSS
   * pixels: the arrow buttons, and the horizontal scroll bar at the bottom.
   */
  track: { top: number; bottom: number };
  /** Whether the bar is an overlay bar, which shows only once the scroller scrolls by the wheel. */
  overlay: boolean;
  /** The key that takes the grid to its last row (`TO_END`). */
  end: string;
  /** Give the grid the focus, so that a key goes to it, with no scroll. */
  focus(window: Page, page: FrameLocator): Promise<void>;
  /** Close the tab in front, so that the next open is a new tab. */
  close(window: Page): Promise<void>;
  /** Make the profile and the workspace ready, before the window opens. */
  before?(job: RivalJob): void;
  /**
   * Make the tool ready in the open window, not timed and not watched: what a user does once,
   * such as choosing the runtime. Each process that it starts has ended when it resolves.
   */
  ready?(job: RivalJob, window: Page, root: number): Promise<void>;
};

/**
 * The key that scrolls a page to its end: Ctrl+End on Linux and Windows. On macOS,
 * Chromium does not scroll on Ctrl+End, so the key is End, as a Mac keyboard does it.
 */
const TO_END = process.platform === "darwin" ? "End" : "Control+End";

/** The runner's time limit of `job`, in ms: what each wait is given. */
function limit(job: RivalJob): number {
  return job.seconds * 1000;
}

/** Resolve when the first of `cells` is on the screen, in at most `wait` ms. */
function firstShown(cells: Locator, wait: number): Promise<void> {
  return cells.first().waitFor({ state: "visible", timeout: wait });
}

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
      await firstShown(page.getByRole("gridcell"), wait);
    },
    page: async (window) => activeWebview(window),
    cells: (page) => page.getByRole("gridcell"),
    lastRow: async (page, job) => {
      // A cell names its column by the column's key, which its header holds too.
      const header = page.locator(".headers .cell[data-key]").filter({
        has: page.locator(".name").getByText("id", { exact: true }),
      });
      const key = await header.first().getAttribute("data-key");
      const ids = page.locator(`[role="gridcell"][data-key="${key}"]`);
      return ids.filter({ hasText: shownAs(job.last_id) });
    },
    scroller: (page) => page.getByTestId("grid-scroll"),
    // VS Code's default bar in a webview, which the tab keeps (`style.css`, on `body`).
    bar: 10,
    track: { top: 0, bottom: 0 },
    overlay: false,
    end: TO_END,
    focus: async (_window, page) => {
      await page.getByRole("gridcell").first().click();
    },
    close: (window) => runCommand(window, "View: Close Editor"),
  },
  datawrangler: {
    // The Jupyter extension starts the kernel as `python -m ipykernel_launcher --f=…`.
    watched: /ipykernel_launcher/,
    open: (window, file) => pickTimed(window, file, "Open in Data Wrangler"),
    page: wranglerGrid,
    cells: (page) => page.getByRole("gridcell"),
    // react-data-grid draws the rows that the screen shows, each with its row number
    // (`aria-rowindex`, the header's row is 1). Ctrl+End goes to the last column too, which
    // leaves the `id` column undrawn, so the last row is known by its row number, and drawn
    // once a cell of it shows a value (`title`).
    lastRow: async (page, job) =>
      page.locator(
        `[role="row"][aria-rowindex="${job.rows + 1}"] .wrangler-grid-cell-view-content[title]`,
      ),
    scroller: (page) => page.getByRole("grid"),
    // VS Code gives its webviews a `scrollbar-color` (Captain Grid's tab sets its own bar), so
    // Chromium draws its overlay bar, which shows once the grid scrolls by the wheel. On Linux
    // its thumb is 9 px wide, 8 px from the edge, with an 18 px arrow button at each end, and
    // the horizontal bar under the lower one (seen in the container). macOS's overlay bar has
    // no arrow buttons: not seen yet, so only the horizontal bar is taken off.
    bar: 14,
    track: process.platform === "linux" ? { top: 18, bottom: 32 } : { top: 0, bottom: 10 },
    overlay: true,
    // react-data-grid takes Ctrl+End to the last row on each platform (on macOS, End goes to
    // the last cell of the row).
    end: "Control+End",
    focus: async (_window, page) => {
      await page.getByRole("gridcell").first().click();
    },
    close: (window) => runCommand(window, "View: Close Editor"),
    before: (job) => {
      if (job.vsix) {
        const files = readdirSync(job.vsix).filter((name) => name.endsWith(".vsix"));
        installFiles(
          job.extensions!,
          files.map((name) => join(job.vsix!, name)),
        );
      } else {
        for (const extension of job.extensions!.split(",")) {
          installExtension(extension);
        }
      }
      // The venv is the interpreter that the Python extension offers first.
      mkdirSync(join(WORKSPACE, ".vscode"), { recursive: true });
      writeFileSync(
        join(WORKSPACE, ".vscode", "settings.json"),
        JSON.stringify({ "python.defaultInterpreterPath": job.python }, null, 2),
      );
    },
    ready: chooseRuntime,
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
test.skip(job === undefined, "make rival-bench runs it");
// A second try would open warm, and measure what the first try did not reach.
test.describe.configure({ retries: 0 });

// The worker's own profile and workspace are ready by now, and no window is open yet.
test.beforeAll(({}, testInfo) => {
  testInfo.setTimeout(10 * 60_000);
  if (job) {
    TOOLS[job.tool]?.before?.(job);
  }
});

test("rival benchmark", async ({ window, app }) => {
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
    await tool.ready?.(job!, window, root);
    await task(job!, tool, window, watch, root);
  } finally {
    pids?.stop();
  }
});

/**
 * *Open and scroll*: a cold open of `a` to its first rows, the memory after 10 s of no input,
 * a drag of the scroll bar thumb to the bottom until the last row is drawn, then the key to
 * the end (`Tool.end`) from the top until the same. A grid that grows as it is scrolled is
 * dragged, or given the key, again each time it grows (`toTheEnd`), and its time holds each
 * drag. The key comes after the drag, so it finds the rows that the drag loaded.
 *
 * A job with `scroll: false` ends after the memory (`RIVAL_SCROLL_ROWS` in `rival_bench.py`).
 *
 * The open is cold: the window is new, and so is its cache of [[normalised parquet]]s
 * (`cache.ts`, one folder for each window, ADR-0044).
 */
async function openAndScroll(
  job: RivalJob,
  tool: Tool,
  window: Page,
  watch: () => void,
): Promise<void> {
  const measures = new Measures(job.measures);
  const wait = limit(job);
  const file = await placed(window, job.left);
  watch();
  const page = await firstRows(job, tool, window, file, measures);
  if (job.scroll === false) {
    return;
  }

  const last = await tool.lastRow(page, job);
  const scroller = tool.scroller(page);
  const drag = () => dragToBottom(window, scroller, tool);
  const dragged = await toTheEnd(window, last, scroller, drag, wait);
  measures.took("last_row_drag", dragged, Date.now());

  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(last).toHaveCount(0, { timeout: wait });
  await firstShown(tool.cells(page), wait);
  await tool.focus(window, page);
  const end = async () => {
    const at = Date.now();
    await window.keyboard.press(tool.end);
    return at;
  };
  const pressed = await toTheEnd(window, last, scroller, end, wait);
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
  const wait = limit(job);
  const left = await placed(window, job.left);
  const right = await placed(window, job.right);
  watch();
  const clicked = await tool.compare(window, left, right);
  await tool.differences(await tool.page(window), wait);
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
  const wait = limit(job);
  const file = await placed(window, job.left);
  await tool.open(window, file);
  await firstShown(tool.cells(await tool.page(window)), wait);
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
  const page = await tool.page(window);
  await firstShown(tool.cells(page), limit(job));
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
 * Do `act` (a drag, a key), and do it again each time the scroller's content grows, until
 * `last` is drawn. Resolve with the moment of the first act. A grid that loads its rows a part
 * at a time (Data Wrangler) grows under a scroll to its end, and a user scrolls to the end
 * again. A grid that has all its rows (Captain Grid) does not grow, and is not scrolled again.
 * Fail at `wait`.
 */
async function toTheEnd(
  window: Page,
  last: Locator,
  scroller: Locator,
  act: () => Promise<number>,
  wait: number,
): Promise<number> {
  const until = Date.now() + wait;
  const length = () => scroller.evaluate((element) => element.scrollHeight);
  let was = await length();
  const first = await act();
  while (!(await last.first().isVisible())) {
    if (Date.now() > until) {
      throw new Error(`The last row was not drawn in ${wait / 1000} s.`);
    }
    const now = await length();
    if (now > was) {
      was = now;
      await act();
    } else {
      await window.waitForTimeout(POLL_MS);
    }
  }
  return first;
}

/** How often `toTheEnd` looks again. */
const POLL_MS = 50;

/** How long the pointer rests on the scroll bar before the press: an overlay bar shows on hover. */
const HOVER_MS = 300;

/**
 * Drag the thumb of `scroller`'s vertical scroll bar from where it is down to the bottom of the
 * bar, and let go. Resolve with the moment of the press.
 */
async function dragToBottom(
  window: Page,
  scroller: Locator,
  { bar, track, overlay }: Pick<Tool, "bar" | "track" | "overlay">,
): Promise<number> {
  const box = await scroller.boundingBox();
  if (!box) {
    throw new Error("The scroller is not on the screen.");
  }
  const x = box.x + box.width - bar / 2;
  const top = await scroller.evaluate((element) => element.scrollTop);
  if (overlay) {
    // An overlay bar shows when the grid scrolls by the wheel, not by a script: a wheel of
    // one pixel at the bar, and then the scroll is put back.
    await window.mouse.move(x, box.y + box.height / 2);
    await window.mouse.wheel(0, 1);
    await window.waitForTimeout(FRAME_MS);
    await scroller.evaluate((element, was) => {
      element.scrollTop = was;
    }, top);
  }
  const { height, length } = await scroller.evaluate((element) => ({
    height: element.clientHeight,
    length: element.scrollHeight,
  }));
  // Near the top of the thumb, where the scroll puts it on its track: a press lower in the
  // thumb leaves the thumb short of the end at the drag's last pixel.
  const room = box.height - track.top - track.bottom;
  const thumb = Math.max((height / length) * room, MIN_THUMB);
  const y = box.y + track.top + (top / Math.max(length - height, 1)) * (room - thumb) + THUMB_IN;
  await window.mouse.move(x, y);
  await window.waitForTimeout(HOVER_MS);
  const at = Date.now();
  await window.mouse.down();
  // To the bar's last pixel and not past it: past the tab's frame, the frame lost the drag,
  // and the thumb stopped 2% short of the end (seen in the container).
  await window.mouse.move(x, box.y + box.height - 1, { steps: 20 });
  await window.mouse.up();
  return at;
}

/** The shortest a thumb is drawn, in CSS pixels, however long the content (17 px, seen on Linux). */
const MIN_THUMB = 17;

/** How far below the thumb's top the press is, in CSS pixels. */
const THUMB_IN = 3;

/** A frame and more, at 60 frames a second. */
const FRAME_MS = 50;

/**
 * The page of Data Wrangler's grid. Its tab opens four more webviews of Data Wrangler (the
 * operations, the summary, the cleaning steps, the code preview), all visible at once, so the
 * grid's is found by the script it loads, and then named by its webview's id.
 */
async function wranglerGrid(window: Page): Promise<FrameLocator> {
  let id: string | undefined;
  await expect
    .poll(
      async () => {
        for (const frame of window.frames()) {
          const grid = frame.locator('script[src*="dataWranglerGrid.bundle.js"]');
          if (frame.url().includes("/fake.html?") && (await grid.count().catch(() => 0)) > 0) {
            id = new URL(frame.url()).searchParams.get("id") ?? undefined;
            return id;
          }
        }
        return undefined;
      },
      { timeout: limit(job!), intervals: [50], message: "Data Wrangler's grid" },
    )
    .toBeTruthy();
  return window
    .locator(`iframe.webview.ready[name="${id}"]`)
    .contentFrame()
    .locator("iframe#active-frame")
    .contentFrame();
}

/** A file of a few rows, which Data Wrangler opens to choose its runtime. */
const FIRST = "rival-first.csv";

/**
 * Data Wrangler asks for its runtime at its first open, and keeps the answer for the next opens
 * (`globalState`, in the worker's copy of the profile, so each job asks once). So a file of a few rows is opened first, the local Python interpreter and
 * then the venv's kernel are chosen, and the tab is closed. Its kernel ends with the tab.
 */
async function chooseRuntime(job: RivalJob, window: Page, root: number): Promise<void> {
  const wait = limit(job);
  writeFileSync(join(WORKSPACE, FIRST), "id,name\n1,one\n2,two\n");
  await runCommand(window, "Refresh Explorer");
  await pickTimed(window, FIRST, "Open in Data Wrangler");
  const page = await TOOLS.datawrangler!.page(window);
  const pick = window.locator(".quick-input-widget");
  await page.getByRole("button", { name: "Connect to runtime" }).click({ timeout: wait });
  await pick.getByRole("option", { name: /Connect using local Python interpreter/ }).click();
  // Each kernel the Jupyter extension found, with its interpreter's path.
  await pick.getByRole("option").filter({ hasText: job.python! }).first().click({ timeout: wait });
  await firstShown(page.getByRole("gridcell"), wait);
  // Data Wrangler keeps the runtime once it has found pandas in it, which its status bar then
  // shows; a tab closed before then leaves nothing kept, and the next open asks again.
  await expect(window.locator(".statusbar-item").filter({ hasText: /^Pandas \d/ })).toBeVisible({
    timeout: wait,
  });
  await TOOLS.datawrangler!.close(window);
  await expect
    .poll(() => processes(root, TOOLS.datawrangler!.watched), { timeout: wait })
    .toEqual([]);
}
