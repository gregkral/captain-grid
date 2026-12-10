/** The comparison's UI tests: opening a file, the paths, the links, a reload, the drawing of cells and the rest. */
import { randomUUID } from "node:crypto";
import { copyFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import {
  placePair,
  placeWrappedTextPair,
  UNEVEN_BLOCK,
  WRAPPED_FOUR,
  WRAPPED_SEVEN,
} from "./files.ts";
import {
  activeWebview,
  answerDialog,
  differencesOnly,
  counted,
  expect,
  gridTree,
  linkReply,
  literal,
  openLink,
  pointSide,
  resize,
  runCommand,
  statusTab,
  test,
  engineMemoryItem,
  ENGINE_MEMORY,
  titleButtons,
  userSettings,
  PACE,
  WORKSPACE,
  numbersOffTheirLines,
} from "./vscode.ts";
import {
  COUNTS,
  WIDTH,
  swapSides,
  changedInGit,
  sheetTabs,
  watchPaneGhosts,
  compare,
  runs,
  compareFiles,
  drag,
  even,
  numbersBeside,
  numbersAre,
  box,
} from "./comparison-shared.ts";

/** Each of `lines` is a line of `tree`, each below the one before it. */
function inOrder(tree: string, lines: string[]): void {
  const held = tree.split("\n").map((line) => line.trim());
  let from = 0;
  for (const line of lines) {
    const at = held.indexOf(line, from);
    expect(at, `${line}, after line ${from}, in\n${tree}`).toBeGreaterThanOrEqual(0);
    from = at + 1;
  }
}

test("comparison wraps long text to the same bounded row height in both panes", async ({
  window,
}) => {
  const { left, right } = await placeWrappedTextPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));

  await test.step("comparison wraps long text to the same bounded row height in both panes", async () => {
    const fourLines = grid.getByText(WRAPPED_FOUR, { exact: true });
    const otherFourLines = grid.getByText("red\ngreen\nblue\nblack", { exact: true });
    const sevenLines = grid.getByText(WRAPPED_SEVEN, { exact: true });
    const otherSevenLines = grid.getByText("R1\nR2\nR3\nR4\nR5\nR6\nR7", { exact: true });
    const tail = grid.getByText("tail", { exact: true });
    const otherTail = grid.getByText("end", { exact: true });

    await expect(fourLines).toBeVisible();
    await expect(otherFourLines).toBeVisible();
    await expect(sevenLines).toBeVisible();
    await expect(otherSevenLines).toBeVisible();
    await expect(tail).toBeVisible();
    await expect(otherTail).toBeVisible();
    const expanded = (await fourLines.boundingBox())!.height;
    const capped = (await sevenLines.boundingBox())!;
    expect(expanded).toBeGreaterThan(22);
    expect(expanded).toBeLessThanOrEqual(72);
    expect(capped.height).toBe(expanded);
    expect((await otherFourLines.boundingBox())!.height).toBe(expanded);
    expect((await otherSevenLines.boundingBox())!.height).toBe(capped.height);
    expect((await tail.boundingBox())!.y).toBeGreaterThanOrEqual(capped.y + capped.height);
    expect((await otherTail.boundingBox())!.y).toBeGreaterThanOrEqual(capped.y + capped.height);
  });

  /**
   * With `captainGrid.showEngineMemory` off, the engine memory is not in the
   * status bar. On again, it comes back for the tab in front without a reload,
   * as a viewer's (ADR-0098). Before the setting goes off, the item shows the
   * comparison's [[engine memory]] while the comparison is in front.
   */
  await test.step("the setting hides a comparison's engine memory, and shows it again", async () => {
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

/** What a filled path field says while it has the focus. */
const PATH_HINT = "Enter to compare · Esc to cancel";

/**
 * *Swap Sides* is on the divider between the two paths (ADR-0070), and not in
 * the editor title bar. A press [[exchange]]s the sides (ADR-0067): the old
 * right file is on the left, the counts are of the new direction, so what was
 * removed is added, and the ghost an apply stands is over both panes while it
 * runs. A second press, from the palette, gives the first order back. The
 * viewer's spec holds that a viewer has no such button.
 */
test("Swap Sides puts the right file on the left and counts the other direction", async ({
  front,
  app,
  window,
}) => {
  await resize(app, window, WIDTH);
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  const leftField = grid.getByRole("combobox", { name: "Left file path", exact: true });
  const rightField = grid.getByRole("combobox", { name: "Right file path", exact: true });
  await expect(leftField).toHaveAttribute("title", new RegExp(`${basename(left)}$`));

  const exchangeButton = swapSides(grid);
  await expect(exchangeButton).toBeEnabled();
  await expect(
    titleButtons(window).and(window.getByRole("button", { name: "Swap Sides" })),
  ).toHaveCount(0);
  // The seam between the two paths is the button: right of the left side's
  // path, left of the right side's browse button, 28×24, the full height of
  // the path row, and its edges the grid divider's at an even and at an
  // uneven split (ADR-0070).
  const at = await box(exchangeButton);
  const field = await box(leftField);
  const browse = await box(grid.getByRole("button", { name: "Browse for the right file" }));
  expect(at.x).toBeGreaterThanOrEqual(field.x + field.width);
  expect(at.x + at.width).toBeLessThanOrEqual(browse.x);
  expect(Math.abs(at.y + at.height / 2 - (browse.y + browse.height / 2))).toBeLessThan(2);
  const segments = grid.getByTestId("pane-divider");
  const seamIsTheDivider = async () => {
    const [button, row, split] = await Promise.all(
      [exchangeButton, segments.first(), segments.nth(2)].map(box),
    );
    expect(button.width).toBe(28);
    expect(button.height).toBe(24);
    expect(button.y).toBe(row.y);
    expect(button.height).toBe(row.height);
    expect(Math.abs(button.x - split.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(button.x + button.width - (split.x + split.width))).toBeLessThanOrEqual(0.5);
  };
  await expect(seamIsTheDivider).toPass();
  // From the left path, Tab goes to the seam.
  await leftField.focus();
  await window.keyboard.press("Tab");
  await expect(exchangeButton).toBeFocused();
  await drag(window, segments.last(), -97);
  await expect(seamIsTheDivider).toPass();
  // A hover lights the whole button, in the toolbar's hover fill.
  const look = () => exchangeButton.evaluate((element) => getComputedStyle(element).background);
  const resting = await look();
  await exchangeButton.hover();
  await expect.poll(look).not.toBe(resting);
  await even(segments.last());

  const ghosts = await watchPaneGhosts(grid);
  await exchangeButton.click();
  await counted(grid, { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added });
  await expect(leftField).toHaveAttribute("title", new RegExp(`${basename(right)}$`));
  await expect(rightField).toHaveAttribute("title", new RegExp(`${basename(left)}$`));
  // Each file side can still be pointed at another file.
  for (const side of ["left", "right"]) {
    await expect(grid.getByRole("button", { name: `Browse for the ${side} file` })).toBeEnabled();
  }
  await expect(leftField).toBeEditable();
  const ghosted = await ghosts();
  expect(ghosted).toHaveLength(1);
  expect(ghosted[0]!.card[2]).toBe("Swap Sides");
  expect(ghosted[0]!.over).toEqual({ left: true, right: true });

  await runCommand(window, "Captain Grid: Swap Sides");
  await counted(grid, COUNTS);
  await expect(leftField).toHaveAttribute("title", new RegExp(`${basename(left)}$`));
  await expect(rightField).toHaveAttribute("title", new RegExp(`${basename(right)}$`));
});

/**
 * A `/compare` link with `tab=false`, as `captain-grid compare --no-tab` sends:
 * a [[check]] (ADR-0066, amendment *a check gets the reply and opens no
 * tab*). Its reply is the tab call's, and no tab opens. With a tab of the pair
 * open behind another tab, a check leaves both as they are: the tab in front
 * stays in front. A key column the files do not have is only a
 * `key_not_found` reply. One link code serves a viewer's check too, so only
 * this side checks it (ADR-0117).
 */
test("a link with tab=false writes the comparison's reply and opens no tab", async ({ window }) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const pairTab = window.getByRole("tab", { name: `${basename(left)} ↔ ${basename(right)}` });
  const id = randomUUID();

  await openLink(window, "compare", { left, right, tab: "false", reply: id });

  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      kind: "comparison",
      link: expect.not.stringContaining("tab="),
      summary: {
        rows: 10,
        unchanged: 4,
        changed: 2,
        added: 1,
        removed: 3,
        columns: { price: { changed: 1, minor: 0 }, qty: { changed: 1, minor: 0 } },
        added_columns: [],
        removed_columns: [],
        unreadable_columns: [],
      },
      key: { columns: ["order_id"], origin: "proposed" },
    });
  await expect(pairTab).toHaveCount(0);

  // A tab of the pair, and a viewer of the left file in front of it.
  await openLink(window, "compare", { left, right });
  await counted(activeWebview(window), COUNTS);
  await openLink(window, "view", { file: left });
  const inFront = window.getByRole("tab", { name: basename(left), exact: true });
  await expect(inFront).toHaveAttribute("aria-selected", "true");

  const again = randomUUID();
  await openLink(window, "compare", { left, right, tab: "false", reply: again });
  await expect
    .poll(() => linkReply(again), { timeout: 15_000 * PACE })
    .toMatchObject({ kind: "comparison", summary: { changed: 2 } });
  const missing = randomUUID();
  await openLink(window, "compare", { left, right, key: "region", tab: "false", reply: missing });
  await expect
    .poll(() => linkReply(missing), { timeout: 15_000 * PACE })
    .toMatchObject({ version: 1, error: { code: "key_not_found" } });

  await expect(inFront).toHaveAttribute("aria-selected", "true");
  await expect(pairTab).toHaveCount(1);
  await expect(pairTab).toHaveAttribute("aria-selected", "false");
});

/**
 * A `/compare` link with a side at a git version, as `captain-grid changes`
 * sends (ADR-0066): the left side is the file as git holds it at `HEAD`, read
 * through the git extension and named as source control names it, and the
 * right is the file on disk, which the test overwrites. The UI suite runs with
 * git off, so this test turns it on, over a repository of its own in a folder
 * of the workspace, which git finds by its scan.
 */
test("a link with a side at a git version compares the file at HEAD with the file on disk, or says git holds none", async ({
  window,
}) => {
  const { repo, file, right } = await changedInGit(window);
  userSettings({ "git.enabled": true });
  try {
    const id = randomUUID();
    await openLink(window, "compare", { left: file, leftRef: "HEAD", right: file, reply: id });

    await expect(
      window.getByRole("tab", { name: "orders.xlsx (HEAD) ↔ orders.xlsx", selected: true }),
    ).toBeVisible({ timeout: 30_000 * PACE });
    await counted(activeWebview(window), COUNTS);
    await expect
      .poll(() => linkReply(id), { timeout: 15_000 * PACE })
      .toMatchObject({
        version: 1,
        kind: "comparison",
        link: expect.stringContaining("&leftRef=HEAD&"),
        summary: { rows: 10, unchanged: 4, changed: 2, added: 1, removed: 3 },
        key: { columns: ["order_id"], origin: "proposed" },
      });

    // Swap Sides (ADR-0067): the committed side takes its title, its read-only
    // state and its sheet to the right, and the file on disk comes to the left.
    const grid = activeWebview(window);
    const sheets = async () => ({
      left: await sheetTabs(grid, "Left").getByRole("tab", { selected: true }).textContent(),
      right: await sheetTabs(grid, "Right").getByRole("tab", { selected: true }).textContent(),
    });
    const before = await sheets();
    await swapSides(grid).click();
    await expect(
      window.getByRole("tab", { name: "orders.xlsx ↔ orders.xlsx (HEAD)", selected: true }),
    ).toBeVisible();
    await counted(grid, { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added });
    await expect(grid.getByRole("combobox", { name: /file path$/ })).toHaveCount(0);
    await expect(grid.locator(".paths .pathbox").nth(1)).toHaveText(/orders\.xlsx \(HEAD\)/);
    expect(await sheets()).toEqual({ left: before.right, right: before.left });

    // A file git does not track opens no tab, and its reply says why.
    const untracked = join(repo, "new.xlsx");
    copyFileSync(right, untracked);
    const failed = randomUUID();
    await openLink(window, "compare", {
      left: untracked,
      leftRef: "HEAD",
      right: untracked,
      reply: failed,
    });
    await expect
      .poll(() => linkReply(failed), { timeout: 15_000 * PACE })
      .toMatchObject({
        version: 1,
        error: {
          code: "not_in_git",
          message: expect.stringMatching(/^git holds no new\.xlsx at HEAD\./),
        },
      });
    await expect(window.getByRole("tab", { name: /^new\.xlsx/ })).toHaveCount(0);
  } finally {
    userSettings();
  }
});

/** A click on the changed `orders.xlsx` in the Source Control view: VS Code's *Open Changes*. */
async function openChanges(window: Page): Promise<void> {
  await runCommand(window, "Source Control: Focus on Changes View");
  const change = window
    .locator(".part.sidebar")
    .getByRole("treeitem", { name: /orders\.xlsx/ })
    .first();
  await expect(change).toBeVisible({ timeout: 30_000 * PACE });
  // On the file's icon, at the row's left. The row's middle, in the narrow
  // side bar, is under the row's Open File action, which shows on the hover:
  // a click there opened a viewer of the file and not its changes.
  await change.locator(".monaco-icon-label").click({ position: { x: 8, y: 8 } });
}

/**
 * *Open Changes* on a [[binary table]] with no setting (ADR-0075): Captain
 * Grid is the file's default editor, so its changes open as a comparison of
 * the version in the index against the file on disk, and VS Code's diff,
 * which would show nothing, closes.
 *
 * VS Code before 1.130 draws the diff with the custom editor instead, one side
 * at a time (`diffSide`). Run there with `CODE=` (a VS Code 1.105 app
 * bundle), the same test holds that no viewer opens for either side.
 */
test("Open Changes on a changed xlsx with no setting opens a comparison", async ({ window }) => {
  await changedInGit(window);
  userSettings({ "git.enabled": true });
  try {
    await openChanges(window);
    await expect(
      window.getByRole("tab", { name: "orders.xlsx (Index) ↔ orders.xlsx", selected: true }),
    ).toBeVisible({ timeout: 30_000 * PACE });
    await counted(activeWebview(window), COUNTS);
    await expect(window.getByRole("tab", { name: /Working Tree/ })).toHaveCount(0);
    // One comparison and no viewer, on VS Code before 1.130 too (CODE=).
    await expect(window.locator(".tabs-container").getByRole("tab")).toHaveCount(1);
  } finally {
    userSettings();
  }
});

test("a screen reader reads each pane as a grid of the whole file", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);

  /**
   * In each pane, a number column's type word ends where its name and its values
   * end, the header row's number sits at the bottom right of the header on the
   * type words' line, and a row's number is on the line of the row's values. One
   * code draws the header and the row numbers in a viewer too, so only this
   * side checks it (ADR-0117).
   */
  await test.step("each pane's numbers sit on the lines of the names and values beside them", async () => {
    const inLine = { type: 1, header: 2, headerRight: 1, row: 1 };
    for (const [side, value] of [
      ["left", "12"],
      ["right", "15"],
    ] as const) {
      const off = await numbersOffTheirLines(grid, side, "qty", value);
      for (const [part, most] of Object.entries(inLine)) {
        expect(off[part as keyof typeof off], `${side} ${part}`).toBeLessThanOrEqual(most);
      }
    }
  });

  /**
   * `captainGrid.rowNumbers` turned off takes the row-number column from both panes
   * of a comparison already open, and its width goes to the columns; each row
   * keeps a header a screen reader names by its status. Turned on again, each
   * pane numbers its rows by its own file once more.
   */
  await test.step("turning the row numbers off and on redraws an open comparison", async () => {
    await numbersAre(grid, "A-1004", ["5", "4"]);
    const value = grid.getByText("A-1004", { exact: true }).first();
    const numbered = (await box(value)).x;

    try {
      userSettings({ "captainGrid.rowNumbers": false });
      await expect(grid.getByRole("rowheader", { name: "5, changed", exact: true })).toHaveCount(
        0,
        {
          timeout: 10_000 * PACE,
        },
      );
      expect((await box(value)).x).toBeLessThan(numbered);
      await expect(
        grid.getByRole("rowheader", { name: "changed", exact: true }).first(),
      ).toBeAttached();
      await expect(grid.getByRole("columnheader", { name: "Status", exact: true })).toHaveCount(2);
    } finally {
      userSettings();
    }
    await numbersAre(grid, "A-1004", ["5", "4"]);
    expect((await box(value)).x).toBe(numbered);
  });

  /**
   * Each pane is a grid a screen reader can read: named for its side and its
   * file's whole shape, counting every row the lens has rather than the ones
   * drawn, and each row headed by its number in that pane's file and its status;
   * by its status alone on the side an orphan row is missing from.
   *
   * On the differences of `big-uneven-block`, the lens is eight rows: the
   * run of A-1001 and A-1002, the five rows from A-1003 to A-1007, the run of
   * A-1008 and A-1009, and Z-7000. ARIA counts the header as its row 1, so
   * A-1004 is its row 4: `aria-rowindex`, not the number drawn.
   */
  await test.step("a screen reader reads each pane as a grid of the whole file", async () => {
    await differencesOnly(grid);
    const left = grid.getByRole("grid", { name: /^Left: .*-left\.xlsx, \d+ rows, \d+ columns$/ });
    const right = grid.getByRole("grid", {
      name: /^Right: .*-right\.xlsx, \d+ rows, \d+ columns$/,
    });
    await expect(left).toHaveAttribute("aria-rowcount", "9");
    await expect(right).toHaveAttribute("aria-rowcount", "9");

    // As a screen reader is given it. The header names each column by its name
    // alone, over the statuses' column first, so the header over a cell is the
    // one in its place; each row starts with its status; a run is one cell; and
    // the rows are in the grid's order, the runs among them, on each side.
    const tree = await gridTree(window, grid);
    inOrder(tree, [
      'grid "Left: big-uneven-block-left.xlsx, 9 rows, 6 columns"',
      'columnheader "Row, Status"',
      'columnheader "order_id"',
      'columnheader "customer"',
      'row "2 unchanged rows"',
      'gridcell "2 unchanged rows"',
      'rowheader "4, removed"',
      'gridcell "A-1003"',
      'rowheader "5, changed"',
      'gridcell "A-1004"',
      'gridcell "Dunmore Bros"',
      'gridcell "45"',
      'row "2 unchanged rows"',
      'rowheader "added"',
      'grid "Right: big-uneven-block-right.xlsx, 7 rows, 6 columns"',
      'columnheader "Row, Status"',
      'rowheader "4, changed"',
      'gridcell "A-1004"',
      'gridcell "47.5"',
      'rowheader "6, added"',
      'gridcell "Z-7000"',
    ]);

    // Each row stands where it does in the whole lens. The row is its number's
    // box, which takes its cells in, so it is found by its header: A-1004's on the left.
    const row = grid.getByRole("row").filter({
      has: grid.getByRole("rowheader", { name: "5, changed", exact: true }),
    });
    await expect(row.first()).toHaveAttribute("aria-rowindex", "4");
    const run = grid.getByRole("row").filter({
      has: grid.getByRole("button", { name: "2 unchanged rows", exact: true, expanded: false }),
    });
    await expect(run.first()).toHaveAttribute("aria-rowindex", "2");
  });

  /**
   * Each pane numbers a row by its own file, from 1 as Excel counts, the header
   * row being row 1 (`big-uneven-block`), its number over the row numbers: the
   * left file is in `order_id` order and the right is not, since its Z-7000 is
   * its fifth data row and the key join draws it last.
   *
   *              left  right
   *     header    1     1
   *     A-1001    2     2
   *     A-1003    4           removed
   *     A-1004    5     4     changed
   *     A-1008    9     7
   *     A-1009    10    8
   *     Z-7000          6     added
   *
   * A side with no row shows no number, and a collapsed run's marker none at all.
   */
  await test.step("each pane numbers its rows by its own file", async () => {
    await expect(grid.getByTestId("header-number-left")).toHaveText("1");
    await expect(grid.getByTestId("header-number-right")).toHaveText("1");
    await numbersAre(grid, "A-1003", ["4", ""]);
    await numbersAre(grid, "A-1004", ["5", "4"]);
    await numbersAre(grid, "Z-7000", ["", "6"]);
    const run = runs(grid).getByRole("button", { name: "2 unchanged rows", exact: true }).first();
    expect(await numbersBeside(grid, run)).toEqual([]);

    await statusTab(grid, "All").click();
    await numbersAre(grid, "A-1001", ["2", "2"]);
    await numbersAre(grid, "A-1008", ["9", "7"]);
    await numbersAre(grid, "A-1009", ["10", "8"]);
    await numbersAre(grid, "Z-7000", ["", "6"]);
  });

  /**
   * `captainGrid.firstRowNumber` set by a developer counts an open comparison's
   * rows from that number in both panes (ADR-0065), as a viewer's: the headers'
   * numbers, the rows', the Header row fields and the staged change, with
   * nothing compared again.
   */
  await test.step("the first row's number set to -1 counts an open comparison's rows from it", async () => {
    await numbersAre(grid, "A-1004", ["5", "4"]);
    // A header row staged under the default count, and said again under the new one.
    await grid.getByRole("button", { name: "Read as" }).click();
    const row = grid.getByRole("spinbutton", { name: "Left header row" });
    await expect(row).toHaveValue("1");
    await row.fill("2");
    await row.press("Enter");
    await expect(grid.getByText("Left header row: 1 → 2")).toBeVisible();

    try {
      userSettings({ "captainGrid.firstRowNumber": -1 });
      await expect(grid.getByTestId("header-number-left")).toHaveText("-1", {
        timeout: 10_000 * PACE,
      });
      await expect(grid.getByTestId("header-number-right")).toHaveText("-1");
      await numbersAre(grid, "A-1004", ["3", "2"]);
      await counted(grid, COUNTS);
      await expect(grid.getByText("Left header row: -1 → 0")).toBeVisible();
      await expect(row).toHaveValue("0");
      await expect(row).toHaveAttribute("min", "-1");
      await grid.getByRole("button", { name: "Revert", exact: true }).click();
    } finally {
      userSettings();
    }
    await numbersAre(grid, "A-1004", ["5", "4"]);
  });
});

/**
 * A side's path field offers the files read before in the workspace, newest
 * first, in a list under it (ADR-0083), as a viewer's does: the file on the
 * other side too, and not the file this side shows. ↓ highlights, and Enter
 * reads the highlighted file on this side as a typed path is read.
 */
test("a side's path field offers recent paths, the other side's file too", async ({
  front,
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const third = join(WORKSPACE, `recent-${basename(placed.right)}`);
  copyFileSync(placed.right, third);
  try {
    const grid = await compareFiles(window, placed.left, placed.right);
    await counted(grid, COUNTS);
    const field = grid.getByRole("combobox", { name: "Left file path", exact: true });
    await pointSide(grid, "Left", third);
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(third))}$`));

    // Newest first: the other side's file, then the file this side showed
    // before. The file this side shows now is not offered.
    await field.click();
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    await expect(list).toBeVisible();
    await expect(field).toHaveAttribute("aria-expanded", "true");
    const entries = list.getByRole("option");
    await expect(entries.nth(0)).toContainText(basename(placed.right));
    await expect(entries.nth(1)).toContainText(basename(placed.left));
    await expect(
      list.getByRole("option", { name: new RegExp(literal(basename(third))) }),
    ).toHaveCount(0);
    await expect(list.getByRole("option", { selected: true })).toHaveCount(0);

    // ↓ twice to the earlier file, and Enter reads it on this side.
    await window.keyboard.press("ArrowDown");
    await window.keyboard.press("ArrowDown");
    await expect(entries.nth(1)).toHaveAttribute("aria-selected", "true");
    await window.keyboard.press("Enter");
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(placed.left))}$`));
    await counted(grid, COUNTS);
    await expect(list).toBeHidden();
  } finally {
    rmSync(third, { force: true });
  }
});

/**
 * The × on a hovered recent path removes it with a click and reads no file
 * (spec stories 21–23). The workspace's store forgets it, so the other
 * side's field does not offer it on its next focus either.
 */
test("a side's recent path is removed with its ×", async ({ front, window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const third = join(WORKSPACE, `removed-${basename(placed.right)}`);
  copyFileSync(placed.right, third);
  try {
    const grid = await compareFiles(window, placed.left, placed.right);
    await counted(grid, COUNTS);
    const left = grid.getByRole("combobox", { name: "Left file path", exact: true });
    const right = grid.getByRole("combobox", { name: "Right file path", exact: true });
    await pointSide(grid, "Left", third);
    await expect(left).toHaveAttribute("title", new RegExp(`${literal(basename(third))}$`));

    await left.click();
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    await expect(list).toBeVisible();
    const earlier = list.getByRole("option", { name: new RegExp(literal(basename(placed.left))) });
    await expect(earlier).toHaveCount(1);
    await earlier.hover();
    await earlier.getByTitle(`Remove ${basename(placed.left)} from recent paths`).click();
    await expect(earlier).toHaveCount(0);
    await expect(list.getByRole("option").first()).toContainText(basename(placed.right));
    // The click read no file: the side still shows the file it showed.
    await expect(left).toHaveAttribute("title", new RegExp(`${literal(basename(third))}$`));
    await expect(left).toBeFocused();

    // The other side's field, on its next focus, does not offer it.
    await window.keyboard.press("Escape");
    await window.keyboard.press("Escape");
    await right.click();
    await expect(list.getByRole("option").first()).toContainText(basename(third));
    await expect(earlier).toHaveCount(0);
    await window.keyboard.press("Escape");
    await window.keyboard.press("Escape");
    await expect(right).not.toBeFocused();
  } finally {
    rmSync(third, { force: true });
  }
});

/**
 * *Captain Grid: New Comparison* from the palette: a tab with neither file chosen,
 * each side typed or browsed for in it, and nothing read until both are.
 *
 * The left side is typed relative, which an empty side finds from the
 * workspace folder; the right is browsed for, and the dialog opens there too.
 * A filled side emptied with Enter has its file put back, since it cannot be
 * emptied. Once both are chosen the tab is a comparison like any other, named
 * after its pair.
 */
test("a new comparison chooses both files in its tab", async ({ window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const left = basename(placed.left);
  await runCommand(window, "Captain Grid: New Comparison");
  const tab = window.getByRole("tab", { name: "New Comparison", exact: true, selected: true });
  await expect(tab).toBeVisible();
  const grid = activeWebview(window);
  const leftField = grid.getByRole("combobox", { name: "Left file path", exact: true });
  const rightField = grid.getByRole("combobox", { name: "Right file path", exact: true });
  await expect(leftField).toHaveValue("");
  await expect(rightField).toHaveValue("");
  // An empty side has its placeholder, and no word of Enter comparing.
  await leftField.focus();
  await expect(leftField).toHaveAttribute("placeholder", "Type a path or browse for the left file");
  await expect(leftField).not.toHaveAccessibleDescription(PATH_HINT);
  await expect(grid.getByText(PATH_HINT, { exact: true }).filter({ visible: true })).toHaveCount(0);
  // The divider already splits the empty grid evenly, in the path row and
  // down the grid, with no row-number gutter beside it to read as a second
  // one; the right field starts past it. A taller or shorter grid keeps it.
  const segments = grid.getByTestId("pane-divider");
  await emptySplit(grid, leftField, rightField);
  await runCommand(window, "View: Toggle Panel Visibility");
  await emptySplit(grid, leftField, rightField);
  await runCommand(window, "View: Toggle Panel Visibility");

  // One side chosen: named in its field, and nothing compared.
  await pointSide(grid, "Left", left);
  await leftField.blur();
  await expect(leftField).toHaveValue(`\u200e${left}\u200e`);
  await expect(tab).toBeVisible();
  await expect(grid.getByText(/\bchanged\b/i)).toHaveCount(0);
  // Enter there only fills the side again while the other is empty.
  await leftField.focus();
  await expect(leftField).not.toHaveAccessibleDescription(PATH_HINT);
  await leftField.blur();
  // And with one side chosen.
  await emptySplit(grid, leftField, rightField);

  // Emptied, it is filled again.
  await pointSide(grid, "Left", "");
  await leftField.blur();
  await expect(leftField).toHaveValue(`\u200e${left}\u200e`);

  // Browsed for from the workspace folder: the comparison opens, named after the pair.
  await grid.getByRole("button", { name: "Browse for the right file", exact: true }).click();
  const dialog = window.locator(".quick-input-widget");
  await expect(dialog.getByRole("textbox")).toHaveValue(
    new RegExp(`^${literal(WORKSPACE)}[\\\\/]?$`, "i"),
  );
  await answerDialog(window, "Compare on the right", placed.right);
  await expect(
    window.getByRole("tab", {
      name: `${left} ↔ ${basename(placed.right)}`,
      exact: true,
      selected: true,
    }),
  ).toBeVisible();
  await counted(grid, COUNTS);
  await expect(grid.getByRole("rowheader").first()).toBeVisible();
  // The whole of it with the grid, the path row's and the foot's included;
  // the rails' is there too, folded flat while nothing scrolls sideways.
  await expect(segments).toHaveCount(5);
  for (const drawn of [0, 1, 2, 4]) {
    await expect(segments.nth(drawn)).toBeVisible();
  }
});

/**
 * A new comparison's empty grid split as an open one is: the divider standing
 * in the path row and down the whole grid, the two sides even beside it, the
 * right field past it, and no row-number gutter, which with no rows to number
 * would stand beside the divider as a second, wider one.
 */
async function emptySplit(grid: FrameLocator, leftField: Locator, rightField: Locator) {
  const [path, , down] = await grid.getByTestId("pane-divider").all();
  await expect(path!).toBeVisible();
  await expect(down!).toBeVisible();
  // The gutters have no role or text of their own to be found by.
  await expect(grid.locator(".numbers").filter({ visible: true })).toHaveCount(0);
  await expect(async () => {
    const [split, grown, left, right] = await Promise.all(
      [path!, down!, leftField, rightField].map(box),
    );
    expect(Math.abs(grown!.x - split!.x)).toBeLessThanOrEqual(1);
    expect(grown!.height).toBeGreaterThan(100);
    expect(Math.abs(left!.width - right!.width)).toBeLessThanOrEqual(1);
    expect(right!.x).toBeGreaterThanOrEqual(split!.x + split!.width);
  }).toPass();
}

/**
 * A comparison of two files, and a new comparison still choosing its files,
 * come back after the window reloads (ADR-0063): the pair compared again, the
 * new one empty.
 */
test("a comparison comes back after the window reloads", async ({ window }) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  await counted(await compareFiles(window, left, right), COUNTS);
  // The pair first: with two tabs still choosing, the second's paths can go
  // to the first while it opens. And the palette from the pair's tab: a tab
  // still choosing keeps F1.
  await runCommand(window, "Captain Grid: New Comparison");
  await expect(activeWebview(window).getByText(/^Choose a file for each side/)).toBeVisible();
  const pair = `${basename(left)} ↔ ${basename(right)}`;
  await window.getByRole("tab", { name: pair, exact: true }).click();
  await counted(activeWebview(window), COUNTS);

  await runCommand(window, "Developer: Reload Window");

  const fresh = window.getByRole("tab", { name: "New Comparison", exact: true });
  await fresh.click();
  const chooser = activeWebview(window);
  await expect(chooser.getByRole("combobox", { name: "Left file path", exact: true })).toHaveValue(
    "",
  );
  await expect(chooser.getByRole("combobox", { name: "Right file path", exact: true })).toHaveValue(
    "",
  );
  await window.getByRole("tab", { name: pair, exact: true }).click();
  await counted(activeWebview(window), COUNTS);
});
