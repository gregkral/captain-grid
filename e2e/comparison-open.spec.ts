/** The comparison's UI tests: opening a file, the paths, the links, a reload, the drawing of cells and the rest. */
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import {
  LICENSE_TXT,
  EACH_TYPE_COLUMNS,
  EACH_TYPE_FRAME,
  place,
  placePair,
  placeSheets,
  placeTyped,
  placeTallWidePair,
  placeMidnightPair,
  placeGroupedPair,
  placeWrappedTextPair,
  UNEVEN_BLOCK,
  WRAPPED_FOUR,
  WRAPPED_SEVEN,
  longCsv,
} from "./files.ts";
import {
  expectEachTypeShape,
  typeGlyphShapes,
  activeWebview,
  scrollBarsAtRest,
  edgesFirmWhileHidden,
  answerDialog,
  differencesOnly,
  expectRecentCutAndHovered,
  counted,
  expect,
  gridTree,
  linkReply,
  literal,
  expectUnopenedCard,
  openLink,
  pointSide,
  resize,
  runCommand,
  statusTab,
  tokenInk,
  test,
  tabIconOf,
  engineMemoryItem,
  ENGINE_MEMORY,
  titleButtons,
  userSettings,
  PACE,
  WORKSPACE,
  numbersOffTheirLines,
  expectDayFitted,
  pickPage,
  statsTable,
  statsTableRow,
} from "./vscode.ts";
import {
  COUNTS,
  WIDTH,
  swapSides,
  changedInGit,
  paneHeader,
  SCROLLS,
  TABLES,
  ROOMY,
  sheetTabs,
  lit,
  watchPaneGhosts,
  compare,
  runs,
  compareFiles,
  header,
  roleToggle,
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

test("a comparison opens a date column fitted to its day, without the midnight", async ({
  window,
}) => {
  const { left, right } = await placeMidnightPair(window);
  await expectDayFitted(await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right)));
});

test("a comparison draws a number cell with its thousands grouped in both panes", async ({
  window,
}) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByText("897,987,987", { exact: true })).toHaveCount(2);
  // A whole number in a float column has no `.0`, as in the viewer (parity).
  await expect(grid.getByText("1,234,567", { exact: true })).toHaveCount(2);
});

test("comparison wraps long text to the same bounded row height in both panes", async ({
  window,
}) => {
  const { left, right } = await placeWrappedTextPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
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
 * A comparison's editor tab shows the Captain Grid mark as its icon, as a
 * viewer's does.
 */
test("a comparison's editor tab shows the Captain Grid mark", async ({ window }) => {
  const { left, right } = await placeWrappedTextPair(window);
  await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const tab = window.getByRole("tab", { name: `${left} ↔ ${right}`, selected: true });
  await expect.poll(() => tabIconOf(tab)).toMatch(/media\/tab\.svg/);
});

/**
 * A run opened beside a wrapped row: the run's rows go in under its marker, the
 * wrapped row below keeps its height and its row mark stands as tall as it,
 * and the last row, pushed down, is still drawn.
 */
test("opening a run beside a wrapped row keeps the rows below it drawn at their heights", async ({
  window,
}) => {
  const left = "wrapped-run-left.csv";
  const right = "wrapped-run-right.csv";
  writeFileSync(
    join(WORKSPACE, left),
    `id,description\n1,before\n2,same\n3,alike\n4,"${WRAPPED_FOUR}"\n5,tail\n`,
  );
  writeFileSync(
    join(WORKSPACE, right),
    `id,description\n1,after\n2,same\n3,alike\n4,"red\ngreen\nblue\nblack"\n5,end\n`,
  );
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await differencesOnly(grid);
  // The cell as the pane draws it, which is where its height is.
  const wrapped = grid.locator(".track .row .cell").filter({ hasText: "fourth" });
  await expect(wrapped).toBeVisible();
  const tall = (await wrapped.boundingBox())!.height;
  expect(tall).toBeGreaterThan(22);

  await runs(grid).getByRole("button", { name: "2 unchanged rows", exact: true }).click();
  await expect(grid.getByText("alike", { exact: true }).first()).toBeVisible();
  await expect(grid.getByText("tail", { exact: true })).toBeVisible();
  await expect(grid.getByText("end", { exact: true })).toBeVisible();
  const row = (await wrapped.boundingBox())!;
  expect(row.height).toBe(tall);
  expect((await grid.getByText("tail", { exact: true }).boundingBox())!.y).toBeGreaterThanOrEqual(
    row.y + row.height,
  );
  // The row mark of the wrapped row: the row number drawn level with it.
  const marks = await Promise.all(
    (await grid.locator(".numbers .row").all()).map(async (mark) => (await mark.boundingBox())!),
  );
  const level = marks.find((mark) => Math.abs(mark.y - row.y) < 1);
  expect(level?.height).toBe(tall);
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
 * The *Swap Sides* seam's focus ring is inside the seam, so the path row's
 * edges do not cut it. In a high-contrast theme, its two edges are the
 * theme's contrast border (ADR-0070).
 */
test("the Swap Sides seam has its focus ring inside it and the contrast border in high contrast", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  const seam = swapSides(grid);
  await expect(seam).toBeEnabled();

  // From the left path, Tab goes to the seam, with the keyboard's focus ring inside it.
  await grid.getByRole("combobox", { name: "Left file path", exact: true }).focus();
  await window.keyboard.press("Tab");
  await expect(seam).toBeFocused();
  await expect(seam).toHaveCSS("outline-style", "solid");
  await expect(seam).toHaveCSS("outline-offset", "-2px");
  await expect(seam).toHaveCSS("outline-color", await tokenInk(seam, "--vscode-focusBorder"));

  try {
    userSettings({ "workbench.colorTheme": "Default High Contrast" });
    await expect
      .poll(() =>
        grid.locator("body").evaluate((body) => body.classList.contains("vscode-high-contrast")),
      )
      .toBe(true);
    const border = await tokenInk(seam, "--vscode-contrastBorder");
    await expect(seam).toHaveCSS("border-left-color", border);
    await expect(seam).toHaveCSS("border-right-color", border);
  } finally {
    userSettings();
  }
});

/**
 * A `/compare` link with a `reply` id, as an agent's `captain-grid compare`
 * sends (ADR-0066): the comparison opens as any other does, and its reply is
 * the summary and the key the engine proposed — no cell value — written under
 * that id. The counts are the pair's, as `COUNTS` above has them; the viewer's
 * spec of the same name holds the other side to parity.
 */
test("a link with a reply id opens the comparison and writes its reply", async ({ window }) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const id = randomUUID();

  await openLink(window, "compare", { left, right, reply: id });

  await counted(activeWebview(window), COUNTS);
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      kind: "comparison",
      link: expect.stringContaining(`/compare?left=`),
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
});

/**
 * A `/compare` link with `tab=false`, as `captain-grid compare --no-tab` sends:
 * a [[check]] (ADR-0066, amendment *a check gets the reply and opens no
 * tab*). Its reply is the tab call's, and no tab opens. With a tab of the pair
 * open behind another tab, a check leaves both as they are: the tab in front
 * stays in front. A key column the files do not have is only a
 * `key_not_found` reply. The viewer's spec of the same name holds the other
 * side to parity.
 */
test("a link with tab=false writes the comparison's reply and opens no tab", async ({
  window,
}) => {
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

/**
 * A [[check]] of a git version, as `captain-grid changes --no-tab` sends
 * (ADR-0066, amendment *a check gets the reply and opens no tab*): the left
 * side is read through the git extension, as for a tab, and the reply is the
 * tab call's, with the git version in its link and no `tab=false`. No tab
 * opens. A file that git does not track gives `not_in_git`, as a tab call
 * does, and opens no tab either.
 */
test("a link with tab=false and a side at a git version writes the reply and opens no tab", async ({
  window,
}) => {
  const { repo, file, right } = await changedInGit(window);
  userSettings({ "git.enabled": true });
  try {
    const id = randomUUID();
    await openLink(window, "compare", {
      left: file,
      leftRef: "HEAD",
      right: file,
      tab: "false",
      reply: id,
    });
    await expect
      .poll(() => linkReply(id), { timeout: 30_000 * PACE })
      .toMatchObject({
        version: 1,
        kind: "comparison",
        link: expect.stringMatching(/&leftRef=HEAD&(?!.*tab=)/),
        summary: { rows: 10, unchanged: 4, changed: 2, added: 1, removed: 3 },
        key: { columns: ["order_id"], origin: "proposed" },
      });
    await expect(window.getByRole("tab", { name: /orders\.xlsx/ })).toHaveCount(0);

    const untracked = join(repo, "new.xlsx");
    copyFileSync(right, untracked);
    const failed = randomUUID();
    await openLink(window, "compare", {
      left: untracked,
      leftRef: "HEAD",
      right: untracked,
      tab: "false",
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
    await expect(window.getByRole("tab", { name: /new\.xlsx/ })).toHaveCount(0);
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
  await change.click();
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

/**
 * A user who has set `.xlsx` to open as text: the setting wins over the
 * default, and Captain Grid takes no comparison (ADR-0075).
 *
 * The viewer that this test waits for is VS Code's fallback, not Captain
 * Grid taking the diff. VS Code's own diff of a binary file does not stay a
 * text diff. VS Code 1.140 and later replace it with the first editor other
 * than text that matches the modified side (`getBinaryDiffFallbackEditor`).
 * VS Code does not read the setting for this, and that editor is the viewer
 * of the file on disk. So the test waits for that viewer. By then the tab
 * watcher has had VS Code's diff tab, and the test finds no comparison.
 *
 * Soon after a window opens, VS Code can take its text editor in place of the
 * viewer, which then says the file is binary. Seen in the container's runs:
 * VS Code does not yet know the viewer when it picks. That fallback ends the
 * diff tab too, so the test takes either one.
 */
test("Open Changes on a changed xlsx set to open as text opens no comparison, only VS Code's binary fallback", async ({
  window,
}) => {
  await changedInGit(window);
  userSettings({
    "git.enabled": true,
    "workbench.editorAssociations": { "*.xlsx": "default" },
  });
  try {
    await openChanges(window);
    const tab = window.getByRole("tab", { name: /^orders\.xlsx/, selected: true });
    await expect(tab).toBeVisible({ timeout: 30_000 * PACE });
    const viewer = activeWebview(window)
      .getByTestId("column-header")
      .filter({ hasText: "customer" });
    const binary = window.getByText(
      /^The file is not displayed in the text editor because it is either binary/,
    );
    await expect.poll(async () => (await viewer.count()) + (await binary.count())).toBe(1);
    await expect(window.getByRole("tab", { name: /↔/ })).toHaveCount(0);
    await expect(window.locator(".tabs-container").getByRole("tab")).toHaveCount(1);
  } finally {
    userSettings();
  }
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
test("a screen reader reads each pane as a grid of the whole file", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await differencesOnly(grid);

  const left = grid.getByRole("grid", { name: /^Left: .*-left\.xlsx, \d+ rows, \d+ columns$/ });
  const right = grid.getByRole("grid", { name: /^Right: .*-right\.xlsx, \d+ rows, \d+ columns$/ });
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
test("each pane numbers its rows by its own file", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await differencesOnly(grid);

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
 * In each pane, a number column's type word ends where its name and its values
 * end, the header row's number sits at the bottom right of the header on the
 * type words' line, and a row's number is on the line of the row's values, as
 * in a viewer.
 */
test("each pane's numbers sit on the lines of the names and values beside them", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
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
test("turning the row numbers off and on redraws an open comparison", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await numbersAre(grid, "A-1004", ["5", "4"]);
  const value = grid.getByText("A-1004", { exact: true }).first();
  const numbered = (await box(value)).x;

  try {
    userSettings({ "captainGrid.rowNumbers": false });
    await expect(grid.getByRole("rowheader", { name: "5, changed", exact: true })).toHaveCount(0, {
      timeout: 10_000 * PACE,
    });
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
 * `captainGrid.firstRowNumber` set by a developer counts an open comparison's
 * rows from that number in both panes (ADR-0065), as a viewer's: the headers'
 * numbers, the rows', the Header row fields and the staged change, with
 * nothing compared again.
 */
test("the first row's number set to -1 counts an open comparison's rows from it", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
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

test("the row numbers stay put when the grid scrolls sideways", async ({ app, window }) => {
  await resize(app, window, SCROLLS);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await header(grid, "order_id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin order_id" }).click();

  const numbers = grid.getByRole("rowheader", { name: "5, changed", exact: true }).first();
  const pinned = grid.getByText("A-1004", { exact: true }).first();
  const scrolling = grid.getByText("Dunmore Bros", { exact: true }).first();
  await expect(numbers).toBeVisible();
  const before = { numbers: await box(numbers), pinned: await box(pinned) };
  expect(before.numbers.x + before.numbers.width).toBeLessThanOrEqual(before.pinned.x + 1);
  const slid = (await box(scrolling)).x;

  await window.mouse.move(before.pinned.x + 200, before.pinned.y);
  await window.mouse.wheel(300, 0);
  await expect.poll(async () => (await box(scrolling)).x).toBeLessThan(slid - 50);
  expect((await box(numbers)).x).toBe(before.numbers.x);
  expect((await box(pinned)).x).toBe(before.pinned.x);
});

/**
 * A side's browse button: VS Code's own dialog, opened in the folder of that
 * side's file, whose pick is pointed at as a typed path is (ADR-0055).
 *
 * The right file is moved into a folder of its own first, so the dialog
 * opening there is told apart from its opening in the workspace. Cancelled, it
 * changes nothing. A file Captain Grid does not read is refused under the field,
 * the pick kept in it, over the comparison still live. And the left file
 * picked for the right side is a pair of one file, which differs nowhere, under
 * a tab named for it.
 *
 * Windows hands paths back from a dialog with the drive letter lower-cased, so
 * a path read back from one is matched without regard to case.
 */
test("a side is browsed for in VS Code's dialog", async ({ window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const later = join(WORKSPACE, "later");
  const right = join(later, basename(placed.right));
  mkdirSync(later, { recursive: true });
  renameSync(placed.right, right);
  const unread = join(WORKSPACE, await place(window, LICENSE_TXT));
  try {
    const grid = await compareFiles(window, placed.left, right);
    await counted(grid, COUNTS);

    const browse = grid.getByRole("button", { name: "Browse for the right file", exact: true });
    const field = grid.getByRole("combobox", { name: "Right file path", exact: true });
    const dialog = window.locator(".quick-input-widget");
    const title = "Compare on the right";
    await expect(
      grid.getByRole("button", { name: "Browse for the left file", exact: true }),
    ).toBeVisible();
    // Before its field: left of it, and first in the Tab order.
    const browseBox = (await browse.boundingBox())!;
    const fieldBox = (await field.boundingBox())!;
    expect(browseBox.x + browseBox.width).toBeLessThanOrEqual(fieldBox.x);
    await browse.focus();
    await window.keyboard.press("Tab");
    await expect(field).toBeFocused();

    // Opened where the right file is, and cancelled: the path in force is
    // still the one in `later`.
    await browse.click();
    await expect(dialog).toContainText(title);
    await expect(dialog.getByRole("textbox")).toHaveValue(
      new RegExp(`^${literal(later)}[\\\\/]?$`, "i"),
    );
    await window.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(field).toHaveValue(
      new RegExp(`^\u200e(.*[\\\\/])?later[\\\\/]${literal(basename(right))}\u200e$`),
    );

    // A file Captain Grid does not read: refused in words under this field, the
    // pick kept to correct, over the comparison it had.
    await browse.click();
    await answerDialog(window, title, unread);
    await expect(field).toHaveAccessibleErrorMessage(/^Captain Grid does not read \.txt files\./);
    await expect(field).toHaveValue(new RegExp(`^${literal(unread)}$`, "i"));
    await counted(grid, COUNTS);

    // The left file on the right too: the right pane is of it, retitled, and
    // nothing differs.
    await browse.click();
    await answerDialog(window, title, placed.left);
    const name = basename(placed.left);
    await expect(
      window.getByRole("tab", { name: `${name} ↔ ${name}`, exact: true, selected: true }),
    ).toBeVisible();
    await expect(
      grid.getByRole("grid", { name: new RegExp(`^Right: ${literal(name)}, `) }),
    ).toBeVisible();
    await counted(grid, { changed: 0, added: 0, removed: 0 });
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
  } finally {
    // Its explorer is the workspace's, which the tests after this one read.
    rmSync(later, { recursive: true, force: true });
    rmSync(unread, { force: true });
  }
});

/**
 * At rest a path is drawn with its folder set apart from its file's name, the
 * name last and the last of it to give way in a narrow pane. Once the field
 * has the focus it is the whole path to edit, and Esc puts the drawing back.
 * A file at the workspace's root has no folder to set apart. The field is
 * named for its side throughout.
 */
test("a path's folder is set apart from its file's name", async ({ front, window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const folder = "a-folder-named-at-some-length";
  const nested = join(WORKSPACE, folder);
  const right = join(nested, basename(placed.right));
  mkdirSync(nested, { recursive: true });
  renameSync(placed.right, right);
  try {
    const grid = await compareFiles(window, placed.left, right);
    await counted(grid, COUNTS);
    const field = grid.getByRole("combobox", { name: "Right file path", exact: true });
    const shownFolder = grid.getByText(new RegExp(`^${literal(folder)}[\\\\/]$`));
    const shownName = grid.getByText(basename(right), { exact: true });
    await expect(shownFolder).toBeVisible();
    await expect(shownName).toBeVisible();
    expect((await box(shownName)).x).toBeGreaterThan((await box(shownFolder)).x);
    // At the root, the whole of it is the name, with no folder drawn before it.
    const leftName = grid.getByText(basename(placed.left), { exact: true });
    await expect(leftName).toBeVisible();
    await expect(leftName.locator("..")).toHaveText(
      new RegExp(`^\u200e?${literal(basename(placed.left))}\u200e?$`),
    );

    // The whole path to edit, and nothing drawn over it.
    await field.focus();
    await expect(field).toHaveValue(right);
    await expect(shownFolder).toBeHidden();
    // The first Esc closes the recent paths under the field, the second leaves it.
    await expect(grid.getByRole("listbox", { name: /recent paths?$/ })).toBeVisible();
    await window.keyboard.press("Escape");
    await window.keyboard.press("Escape");
    await expect(shownFolder).toBeVisible();
    await expect(field).not.toBeFocused();

    // The right pane narrower than the path and wider than the name: the
    // folder gives way, and the name is whole. From even, as a split is
    // remembered across comparisons.
    const divider = grid.getByTestId("pane-divider").last();
    await even(divider);
    await drag(window, divider, 280);
    await expect(async () => {
      const drawn = await box(shownName.locator(".."));
      const named = await box(shownName);
      expect((await box(shownFolder)).x).toBeLessThan(drawn.x);
      expect(named.x).toBeGreaterThanOrEqual(drawn.x);
      expect(named.x + named.width).toBeLessThanOrEqual(drawn.x + drawn.width + 1);
    }).toPass();
  } finally {
    rmSync(nested, { recursive: true, force: true });
  }
});

/**
 * In a narrow side, a recent path with a long folder keeps its file's name
 * whole and gives way from the folder's start, as in a viewer (ADR-0083). The
 * mouse on an entry does not highlight it, so Enter after it still reads the
 * typed path.
 */
test("a narrow side's recent path keeps its name whole, and the mouse does not highlight it", async ({
  front,
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const name = basename(placed.left);
  const segments = Array.from({ length: 3 }, (_, at) => `exports-${at}-kept-for-a-long-time`);
  const folder = join(WORKSPACE, ...segments);
  mkdirSync(folder, { recursive: true });
  copyFileSync(placed.left, join(folder, name));
  try {
    const grid = await compareFiles(window, placed.left, placed.right);
    await counted(grid, COUNTS);
    const field = grid.getByRole("combobox", { name: "Right file path", exact: true });
    await pointSide(grid, "Right", join(folder, name));
    await expect(field).toHaveAttribute("title", new RegExp(literal(segments[2])));
    await pointSide(grid, "Right", placed.right);
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(placed.right))}$`));

    // The right side narrow, from even, as a split is remembered.
    const divider = grid.getByTestId("pane-divider").last();
    await even(divider);
    await drag(window, divider, 280);

    // The file in the long folder is offered, and the typed name keeps it there.
    await field.click();
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    await expect(list).toBeVisible();
    await field.fill(name);
    const entry = list.getByRole("option", { name: new RegExp(literal(segments[2])) });
    await expectRecentCutAndHovered(entry, field, name, segments[2]);

    // Enter reads the typed path, the left side's file, on this side.
    await window.keyboard.press("Enter");
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(name)}$`));
    await expect(field).not.toHaveAttribute("title", new RegExp(literal(segments[2])));
  } finally {
    rmSync(join(WORKSPACE, segments[0]), { recursive: true, force: true });
  }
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
 * Typing in a side's path field narrows its recent paths to those that hold
 * the text, with no case match, the matched part marked, as a viewer's does
 * (ADR-0083). With no match the list closes; text that matches again opens it.
 */
test("typing in a side's path field narrows its recent paths", async ({ front, window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const third = join(WORKSPACE, `recent-${basename(placed.right)}`);
  copyFileSync(placed.right, third);
  try {
    const grid = await compareFiles(window, placed.left, placed.right);
    await counted(grid, COUNTS);
    const field = grid.getByRole("combobox", { name: "Left file path", exact: true });
    await pointSide(grid, "Left", third);
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(third))}$`));

    await field.click();
    const list = grid.getByRole("listbox", { name: /recent paths?$/ });
    const right = list.getByRole("option", { name: new RegExp(literal(basename(placed.right))) });
    const left = list.getByRole("option", { name: new RegExp(literal(basename(placed.left))) });
    await expect(right).toHaveCount(1);
    await window.keyboard.type("LEFT");
    await expect(right).toHaveCount(0);
    await expect(left.locator("mark")).toHaveText("left");

    // No match closes the list; text that matches again opens it again.
    await window.keyboard.type("zzz");
    await expect(list).toBeHidden();
    await expect(field).toHaveAttribute("aria-expanded", "false");
    for (let at = 0; at < 3; at++) {
      await window.keyboard.press("Backspace");
    }
    await expect(left).toBeVisible();

    await window.keyboard.press("ArrowDown");
    await expect(left).toHaveAttribute("aria-selected", "true");
    await window.keyboard.press("Enter");
    await expect(field).toHaveAttribute("title", new RegExp(`${literal(basename(placed.left))}$`));
    await counted(grid, COUNTS);
  } finally {
    rmSync(third, { force: true });
  }
});

/**
 * A path field with the focus says what Enter and Esc do, at its right end
 * and as its description, and says nothing at rest. In a pane too narrow for
 * it beside the path it gives way, and is still the field's description. A
 * refused path keeps its own line under the field, as the field's error.
 */
test("a focused path says what Enter and Esc do", async ({ front, window }) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, placed.left, placed.right);
  await counted(grid, COUNTS);
  const field = grid.getByRole("combobox", { name: "Right file path", exact: true });
  const hint = grid.getByText(PATH_HINT, { exact: true }).filter({ visible: true });
  const divider = grid.getByTestId("pane-divider").last();
  await expect(hint).toHaveCount(0);

  // The side bar closed and the right pane as wide as it goes, so the hint has
  // room beside the path, also beside the long path of a git worktree's
  // workspace.
  await runCommand(window, "View: Close Primary Side Bar");
  await expect(divider).toBeVisible();
  await even(divider);
  await drag(window, divider, -800);
  const panes = [
    grid.getByRole("grid", { name: /^Left: / }),
    grid.getByRole("grid", { name: /^Right: / }),
  ];
  await expect(async () => {
    expect((await box(panes[1]!)).width).toBeGreaterThan((await box(panes[0]!)).width);
  }).toPass();
  await field.focus();
  await expect(field).toHaveAccessibleDescription(PATH_HINT);
  await expect(hint).toBeVisible();
  // Inside the field's right end, clear of the path typed in it.
  const fieldBox = await box(field);
  const hintBox = await box(hint);
  expect(hintBox.x + hintBox.width).toBeLessThanOrEqual(fieldBox.x + fieldBox.width);
  expect(hintBox.x).toBeGreaterThan(fieldBox.x + fieldBox.width / 2);
  // The first Esc closes the recent paths under the field, the second leaves it.
  await expect(grid.getByRole("listbox", { name: /recent paths?$/ })).toBeVisible();
  await window.keyboard.press("Escape");
  await window.keyboard.press("Escape");
  await expect(hint).toHaveCount(0);

  // Compared: Enter is done with the field as Esc is, the path back at rest.
  await field.focus();
  await field.fill(placed.right);
  await window.keyboard.press("Enter");
  await expect(field).not.toBeFocused();
  await expect(field).toHaveValue(`‎${basename(placed.right)}‎`);
  await expect(hint).toHaveCount(0);
  await counted(grid, COUNTS);

  // Refused: the refusal under the field is its error, the hint still its description.
  await field.focus();
  await field.fill(join(WORKSPACE, "no-such-file.xlsx"));
  await window.keyboard.press("Enter");
  await expect(field).toHaveAccessibleErrorMessage(/./);
  await expect(field).toHaveAccessibleDescription(PATH_HINT);
  await window.keyboard.press("Escape");

  // The right pane as narrow as it goes: no room, so no hint, though it is
  // still what the field is described by.
  await drag(window, divider, 800);
  await field.focus();
  await expect(field).toHaveAccessibleDescription(PATH_HINT);
  await expect(hint).toHaveCount(0);
  await window.keyboard.press("Escape");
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
 * The vertical scroll bar and the rail under each side are drawn at rest on a
 * Mac too: all three use the tab's own scroll bar style (`scrollBarsAtRest`).
 */
test("the scroll bars use the tab's own style", async ({ window }) => {
  const { left, right } = await placeTallWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "c01 r0", exact: true }).first()).toBeVisible();
  await scrollBarsAtRest(grid, 2);
});

/**
 * The panes share one scroll, so both take one state: the header's edge is
 * firmer in both after a scroll down, the row numbers' edge in both after a
 * scroll right, and a scroll back takes each away (ADR-0112).
 */
test("both panes' header and row-number edges are firmer while cells are hidden behind them", async ({
  window,
}) => {
  const { left, right } = await placeTallWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "c01 r0", exact: true }).first()).toBeVisible();
  await edgesFirmWhileHidden(grid, 2);
});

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

/**
 * A tab whose sides were exchanged comes back in the exchanged order after the
 * window reloads (ADR-0067, ADR-0063): the order is the tab's, so the restore
 * record is sent again when the exchange lands.
 */
test("an exchanged comparison comes back in the exchanged order after the window reloads", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  const exchangedCounts = { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added };
  await swapSides(grid).click();
  await counted(grid, exchangedCounts);
  const pair = `${basename(right)} ↔ ${basename(left)}`;
  await expect(window.getByRole("tab", { name: pair, exact: true })).toBeVisible();

  await runCommand(window, "Developer: Reload Window");

  await window.getByRole("tab", { name: pair, exact: true }).click();
  const back = activeWebview(window);
  await counted(back, exchangedCounts);
  await expect(back.getByRole("combobox", { name: "Left file path", exact: true })).toHaveAttribute(
    "title",
    new RegExp(`${basename(right)}$`),
  );
});

/**
 * A `/compare` link with a `key` and a `sheet`, as `captain-grid compare
 * --key name --sheet customers` sends (ADR-0066): the comparison opens on that
 * sheet of each workbook, with that key, and its reply says the key was
 * chosen. A key column the files do not have is a `key_not_found` reply that
 * names it, and a sheet they do not have is the engine's `sheet_not_found`. The viewer's spec of a link's sheet holds the other side to parity.
 */
test("a link's key and sheet open the comparison on them, and the reply says the key was chosen", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = join(WORKSPACE, await placeSheets(window, "agent-left.xlsx", TABLES));
  const right = join(WORKSPACE, await placeSheets(window, "agent-right.xlsx", TABLES));
  const id = randomUUID();

  await openLink(window, "compare", { left, right, key: "name", sheet: "customers", reply: id });

  const grid = activeWebview(window);
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await lit(grid, "Left", "customers");
  await lit(grid, "Right", "customers");
  await expect(roleToggle(grid, "Remove name from key")).toBeVisible();
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toMatchObject({
      kind: "comparison",
      link: expect.stringContaining("&key=name&sheet=customers"),
      key: { columns: ["name"], origin: "chosen" },
    });

  const missing = randomUUID();
  await openLink(window, "compare", { left, right, key: "region", reply: missing });
  await expect
    .poll(() => linkReply(missing), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      error: {
        code: "key_not_found",
        message: expect.stringContaining("The key column region is not in both agent-left.xlsx"),
      },
    });

  const noSheet = randomUUID();
  await openLink(window, "compare", { left, right, sheet: "suppliers", reply: noSheet });
  await expect
    .poll(() => linkReply(noSheet), { timeout: 15_000 * PACE })
    .toEqual({
      version: 1,
      error: {
        code: "sheet_not_found",
        message: "agent-left.xlsx has no sheet called suppliers. It has orders, customers.",
      },
    });
});

/**
 * A `/compare` link with a whole `profile`, as Reopen sends (ADR-0081): the
 * comparison opens with the two columns the profile ignores set to ignored,
 * and as a person's choice, so the engine proposes no key over it (ADR-0013)
 * though `id` would be its proposal. The viewer's spec of a link's filter
 * holds the other side to parity.
 */
test("a link's profile opens the comparison with its ignored columns and no key proposed", async ({
  window,
}) => {
  const left = join(WORKSPACE, "linked-profile-left.csv");
  const right = join(WORKSPACE, "linked-profile-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,region\n1,anne,east\n2,rob,west\n");
  const source = { sheet: null, delimiter: null, encoding: null, header_row: 0 };
  const profile = {
    key: [],
    ignored: ["name", "region"],
    rules: {},
    epsilon: 0,
    spine: "left",
    origin: "chosen",
    left: source,
    right: source,
  };
  const id = randomUUID();

  await openLink(window, "compare", { left, right, profile: JSON.stringify(profile), reply: id });

  const grid = activeWebview(window);
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await expect(
    grid.getByText("Differing only in columns set to ignored: name in 2 rows, region in 2 rows."),
  ).toBeVisible();
  await expect
    .poll(() => linkReply(id), { timeout: 15_000 * PACE })
    .toMatchObject({
      kind: "comparison",
      link: expect.stringContaining("&profile="),
      key: { columns: [], origin: "chosen" },
    });
});

test.describe("on a French Mac", () => {
  test.use({ lang: "fr-FR" });

  /**
   * The tab writes every count and row number one way. The window's own locale
   * would write `1 498`, but a run of unchanged rows and a row's number read as
   * the viewer's do (`numeral.ts`).
   */
  test("the comparison writes its counts and row numbers as 1,501", async ({ window }) => {
    const [left, right] = ["french-long-left.csv", "french-long-right.csv"];
    writeFileSync(join(WORKSPACE, left), longCsv(1500));
    // The first and the last row changed, and the 1,498 between them not.
    writeFileSync(
      join(WORKSPACE, right),
      longCsv(1500, (id) => (id === 1 || id === 1500 ? `w${id}` : `v${id}`)),
    );
    await runCommand(window, "Refresh Explorer");
    const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
    await differencesOnly(grid);
    // The window's own way, which the tab does not take.
    expect(await grid.locator("body").evaluate(() => (1501).toLocaleString())).not.toBe("1,501");

    await expect(
      runs(grid).getByRole("button", { name: "1,498 unchanged rows", exact: true }).first(),
    ).toBeVisible();
    // The last row's number, on each side.
    await expect(grid.locator(".rownumber").getByText("1,501", { exact: true })).toHaveCount(2);
  });
});

/**
 * A side that cannot be opened stands the same card as a viewer's, in its own
 * pane: its edge even all round, and the error icon before its headline.
 */
test("a comparison's side that cannot be opened stands an error card with its icon", async ({
  window,
}) => {
  const left = join(WORKSPACE, "damaged-left.xlsx");
  const right = join(WORKSPACE, "damaged-right.csv");
  writeFileSync(left, "this is not a workbook");
  writeFileSync(right, "id,name\n1,ann\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expectUnopenedCard(grid, "damaged-left.xlsx is damaged");
    await expect(grid.getByRole("alert").getByText("Left file", { exact: true })).toBeVisible();
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
});

/**
 * A thumb dragged far down a long comparison: the rows where it stops show
 * their values on each side, though no window of them was read before.
 */
test("a jump far down a long comparison shows the values of the rows it lands on", async ({
  window,
}) => {
  const left = "long-left.csv";
  const right = "long-right.csv";
  writeFileSync(join(WORKSPACE, left), longCsv(50_000));
  writeFileSync(
    join(WORKSPACE, right),
    longCsv(50_000, (id) => `w${id}`),
  );
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "w1", exact: true })).toBeVisible();

  await grid.getByTestId("grid-scroll").evaluate((scroll) => {
    scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) * 0.8;
  });

  await expect(
    grid.getByRole("gridcell", { name: /^v(3[6-9]|4[0-4])\d{3}$/ }).first(),
  ).toBeVisible();
  await expect(
    grid.getByRole("gridcell", { name: /^w(3[6-9]|4[0-4])\d{3}$/ }).first(),
  ).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "w1", exact: true })).toHaveCount(0);
  await expect(
    grid.getByRole("grid", { name: `Right: ${right}, 50,000 rows, 2 columns` }),
  ).toBeVisible();
});

/**
 * While a comparison is in front, VS Code's status bar shows its [[engine
 * memory]], as a viewer's (ADR-0098).
 */
test("a comparison shows its engine memory in the status bar", async ({ window }) => {
  const { left, right } = await placeWrappedTextPair(window);
  await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY);
});

/**
 * With `captainGrid.showEngineMemory` off, the engine memory is not in the
 * status bar. On again, it comes back for the tab in front without a reload,
 * as a viewer's (ADR-0098).
 */
test("the setting hides a comparison's engine memory, and shows it again", async ({ window }) => {
  const { left, right } = await placeWrappedTextPair(window);
  await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY);
  try {
    userSettings({ "captainGrid.showEngineMemory": false });
    await expect(engineMemoryItem(window)).toHaveCount(0, { timeout: 10_000 * PACE });
  } finally {
    userSettings();
  }
  await expect(engineMemoryItem(window)).toHaveText(ENGINE_MEMORY, { timeout: 10_000 * PACE });
});

/**
 * In each pane of a comparison, and on each side of the Columns page, each
 * column type has its glyph before its type word, as in a viewer (parity).
 */
test("a comparison draws a glyph before each column's type word, in each pane and on the Columns page", async ({
  window,
}) => {
  const left = await placeTyped(window, "each-type-left.parquet", EACH_TYPE_FRAME);
  const right = await placeTyped(window, "each-type-right.parquet", EACH_TYPE_FRAME);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  for (const side of ["left", "right"] as const) {
    await expect(paneHeader(grid, "nested", side)).toBeVisible();
    expectEachTypeShape(
      await typeGlyphShapes(
        EACH_TYPE_COLUMNS.map((column) => paneHeader(grid, column, side).locator(".statsword")),
      ),
    );
  }

  await pickPage(window, grid, "Columns");
  for (const name of ["Left file's column stats", "Right file's column stats"]) {
    const table = statsTable(grid, name);
    expectEachTypeShape(
      await typeGlyphShapes(
        EACH_TYPE_COLUMNS.map((column) =>
          statsTableRow(grid, table, column).locator(".statstypeword"),
        ),
      ),
    );
  }
});
