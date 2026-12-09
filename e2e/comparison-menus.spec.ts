/** The comparison's UI tests: Go to column, the column menu, the profile (key and ignored columns) and the bar's keys. */
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import {
  placePair,
  placeSharedNames,
  placeWideSharedNames,
  placeWidePair,
  placeUnnamedPair,
  REPEATED_KEY,
  UNEVEN_BLOCK,
} from "./files.ts";
import {
  activeWebview,
  expectNoChangeMarks,
  sharedNamesHeaded,
  sharedNamesListed,
  edgeMarked,
  goToScrollsToLit,
  goToShowsPinAndSort,
  hiddenLineLightsNothing,
  expectMark,
  columnMenuTarget,
  columnMenuItems,
  glyphOf,
  PIN_REFUSED_WIDTH,
  selectableColumns,
  selectThreeColumns,
  expectSelectedColumnsGroup,
  expectSelectedColumnsPinRefused,
  typeWordLook,
  counted,
  expect,
  focusRing,
  literal,
  expectNotOrphaned,
  pointSide,
  resize,
  runCommand,
  viewLit,
  test,
  ROOT,
  WORKSPACE,
  expectPageKeys,
  expectGoToKey,
  expectReadKeys,
} from "./vscode.ts";
import type { Counts } from "./vscode.ts";
import type { Side } from "./pixels.ts";
import {
  COUNTS,
  WIDTH,
  swapSides,
  QUIET_BUTTON,
  SLOW_ROWS,
  ROOMY,
  watchPaneGhosts,
  UNLIT,
  background,
  compare,
  compareFiles,
  header,
  roleToggle,
  rowIs,
} from "./comparison-shared.ts";

/**
 * Ctrl+Alt+P (⌥⌘P on a Mac) shows the comparison's other page, and each page's
 * tab has a hover card that names its key (ADR-0093). `viewer-menus.spec.ts` checks
 * the viewer's (parity).
 */
test("Ctrl+Alt+P switches the comparison's page, Ctrl+1 does not, and each page's card names the key", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectPageKeys(
    window,
    grid,
    grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first(),
  );
});

/**
 * Ctrl+G (⌘G) opens the comparison's Go to column with the cursor in its
 * search, and its card names the key; on the Columns page the key does nothing
 * (ADR-0093). `viewer-menus.spec.ts` checks the viewer's (parity).
 */
test("Ctrl+G opens the comparison's Go to column, and its card names the key", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectGoToKey(
    window,
    grid,
    grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first(),
  );
});

/**
 * Ctrl+E (⌘E) opens the comparison's *Read as*, Ctrl+R (⌘R) reads a changed
 * file again, and Ctrl+S (⌘S) opens Save as; each card names its key
 * (ADR-0093). `viewer-menus.spec.ts` checks the viewer's (parity).
 */
test("Ctrl+E, Ctrl+R and Ctrl+S work the comparison's Read as, Refresh and Save as, and their cards name the keys", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  await expectReadKeys(
    window,
    grid,
    grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first(),
    () => writeFileSync(right, readFileSync(right)),
    "Right changed",
  );
});

/**
 * An ignored column's differences are unimportant (ADR-0004), and a column only
 * one file has is no exception (ADR-0031). So once `region` is set to ignored,
 * the files have no differences: the panel says so, over the rows, and names
 * the column. With the unchanged rows hidden, it stands in their place.
 */
test("a column only one file has, set to ignored, leaves files with no differences", async ({
  window,
}) => {
  const left = join(WORKSPACE, "ignored-column-left.csv");
  const right = join(WORKSPACE, "ignored-column-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name,region\n1,ann,north\n2,bob,south\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "north", exact: true })).toBeVisible();

  await header(grid, "region").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore region:/ }).click();
  await grid.getByRole("button", { name: "Apply", exact: true }).click();

  await expect(grid.getByText("These files have no differences")).toBeVisible();
  await expect(
    grid.getByText("Differing only in columns set to ignored: region (only in the right file)."),
  ).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "bob", exact: true }).first()).toBeVisible();
  // No row is a difference: the status switch shows All, lit, and the words
  // No differences, which are not a button (ADR-0108).
  await counted(grid, { changed: 0, added: 0, removed: 0, unchanged: 2 });
  await viewLit(grid, "All");
});

/**
 * The key changed from the header (ADR-0004): staged and not applied, then
 * reverted, then staged again and applied (ADR-0013), and finally applied back
 * to the key it opened on. Revert drops a draft and recomputes nothing, so it is
 * tried on the staged change; an applied one is undone by applying again.
 *
 * `repeated-key-uneven` opens keyed on the `qty` the engine proposes, which
 * pairs its rows as the unkeyed comparison does
 * (`repeated-key-uneven.json`). Keyed on `order_id` instead, the three
 * `A-1001` rows on the left pair with the two on the right by order of
 * occurrence (`repeated-key-uneven.key=order_id.json`), and the one left over
 * moves from the middle to the last:
 *
 *                             opened, on qty   keyed on order_id
 *     A-1001  qty 9   4.2     unchanged        unchanged
 *     A-1001  qty 3   19.99   removed          changed, against qty 5 7.5
 *     A-1001  qty 5   7.5     unchanged        removed
 *     A-1002                  unchanged        unchanged
 *     A-1003                  unchanged        unchanged
 *
 * `qty` is taken off as the key as well as `order_id` put on: a key is added
 * to the keys in force, and `qty` and `order_id` together pair as `qty` does.
 * The same two role changes, the other way round, give the opened rows back.
 */
const OPENED: Counts = { changed: 0, added: 0, removed: 1 };

const KEYED: Counts = { changed: 1, added: 0, removed: 1 };

/**
 * The middle `A-1001` row, the one the key re-pairs, by its `qty`, which no
 * other cell on either side holds. By `qty` because that column is drawn under
 * both keys: the key first, then a column that differs.
 */
const MIDDLE_ROW = "3";

/** What the strip over the grid says while the two role changes wait. */
const STAGED = "2 changes staged.";

test("a key is staged, reverted, and applied", async ({ app, window }) => {
  await resize(app, window, WIDTH);
  const grid = await compare(window, REPEATED_KEY);
  await counted(grid, OPENED);
  // A row is removed, so no column is quiet and every column shows (ADR-0023).
  // So order_id's header is there to set its role from.
  await expect(grid.getByRole("button", { name: QUIET_BUTTON })).toHaveCount(0);
  await rowIs(grid, MIDDLE_ROW, "removed");
  await expect(roleToggle(grid, "Remove qty from key")).toBeVisible();

  const settled = async (): Promise<void> => {
    await expect(grid.getByText(STAGED)).toBeHidden();
    await expect(grid.getByText(/^Recomputing\./)).toBeHidden();
  };

  // Staged: the headers say so and the rows do not. What is on screen is still
  // the comparison it opened on, and nothing has been recomputed.
  await rekey(grid, "qty", "order_id");
  await expect(roleToggle(grid, "Remove order_id from key")).toBeVisible();
  await expect(roleToggle(grid, "Remove qty from key")).toHaveCount(0);
  await counted(grid, OPENED);
  await rowIs(grid, MIDDLE_ROW, "removed");

  // Reverted: the draft is dropped, qty is the key again, and the rows are the
  // ones it opened on.
  await grid.getByRole("button", { name: "Revert", exact: true }).click();
  await settled();
  await expect(roleToggle(grid, "Remove qty from key")).toBeVisible();
  await expect(roleToggle(grid, "Remove order_id from key")).toHaveCount(0);
  await counted(grid, OPENED);
  await rowIs(grid, MIDDLE_ROW, "removed");

  // Applied: the rows pair on order_id.
  await rekey(grid, "qty", "order_id");
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await settled();
  await expect(roleToggle(grid, "Remove order_id from key")).toBeVisible();
  await expect(roleToggle(grid, "Remove qty from key")).toHaveCount(0);
  await counted(grid, KEYED);
  await rowIs(grid, MIDDLE_ROW, "changed");

  // And applied back: keyed on qty again, by the user's word now rather than
  // the engine's, the rows are the ones it opened on.
  await rekey(grid, "order_id", "qty");
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await settled();
  await expect(roleToggle(grid, "Remove qty from key")).toBeVisible();
  await expect(roleToggle(grid, "Remove order_id from key")).toHaveCount(0);
  await counted(grid, OPENED);
  await rowIs(grid, MIDDLE_ROW, "removed");
});

/**
 * A staged change has no colour (ADR-0095's amendment), so it is not taken for
 * an unimportant difference, whose wavy underline is amber. A staged header and the
 * strip over the grid draw a hatched rule in the editor's ink on their left
 * edge, their text in that ink, and no fill.
 */
test("a staged header and the staged strip are drawn with an ink hatch and no amber", async ({
  app,
  window,
}) => {
  await resize(app, window, WIDTH);
  const grid = await compare(window, REPEATED_KEY);
  await counted(grid, OPENED);
  await rekey(grid, "qty", "order_id");

  const ink = await grid.locator("body").evaluate((el) => getComputedStyle(el).color);
  const look = (el: Element) => {
    const style = getComputedStyle(el);
    return {
      fill: style.backgroundColor,
      hatch: style.backgroundImage,
      rule: style.backgroundSize,
      text: style.color,
    };
  };
  const staged = await header(grid, "order_id").evaluate(look);
  const apply = grid.getByRole("button", { name: "Apply", exact: true });
  const strip = await apply.locator("..").evaluate(look);
  for (const [what, drawn, width] of [
    ["the staged header", staged, "3px"],
    ["the staged strip", strip, "4px"],
  ] as const) {
    expect(drawn.fill, `${what} has no fill`).toBe("rgba(0, 0, 0, 0)");
    expect(drawn.hatch, `${what} is hatched`).toMatch(/^repeating-linear-gradient\(/);
    expect(drawn.hatch, `${what}'s hatch is in the ink`).toContain(ink);
    expect(drawn.rule, `${what}'s hatch is a rule ${width} wide`).toBe(`${width} 100%`);
    expect(drawn.text, `${what}'s text is the ink`).toBe(ink);
  }
  await expect(header(grid, "order_id").getByText("order_id", { exact: true })).toHaveCSS(
    "color",
    ink,
  );
  const unstaged = await header(grid, "price").evaluate(look);
  expect(unstaged.hatch, "a header that is not staged is not hatched").toBe("none");
});

/** What the strip says first while the last key is staged away. */
const LOST_KEY = "No key column: rows will pair by their content and order, not by a key.";

const LOST_KEY_PATTERN = literal(LOST_KEY);

/**
 * Removing the only key changes how every row pairs, so the strip says that
 * first, and counts only the one edit the user made. A key added back before
 * the apply takes the warning away (ADR-0013).
 */
test("removing the only key says the consequence first, and counts one change", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const grid = await compare(window, REPEATED_KEY);
  await counted(grid, OPENED);
  const strip = grid.locator(".stagesaid");

  await roleToggle(grid, "Remove qty from key").click();
  await expect(strip).toContainText("1 change staged.");
  expect(await strip.textContent()).toMatch(new RegExp(`^${LOST_KEY_PATTERN} 1 change staged\\. `));
  expect(await strip.getAttribute("title")).toMatch(
    new RegExp(`^${LOST_KEY_PATTERN}\\nqty: key → `),
  );

  await header(grid, "order_id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Add order_id to key" }).click();
  await expect(grid.getByText(STAGED)).toBeVisible();
  await expect(strip).not.toContainText(LOST_KEY);

  // In a narrow tab the text wraps to a second line, the whole consequence
  // stays inside it, and the buttons stay at the right end of the strip.
  await grid.getByRole("button", { name: "Revert", exact: true }).click();
  await resize(app, window, 1000);
  await roleToggle(grid, "Remove qty from key").click();
  await expect(strip).toContainText("1 change staged.");
  const fit = await strip.evaluate((el) => {
    const said = el.getBoundingClientRect();
    const rects = [...el.querySelector(".consequence")!.getClientRects()];
    const line = rects[0]!.height;
    const apply = el.parentElement!.querySelector("button.apply")!.getBoundingClientRect();
    const keys = el.parentElement!.querySelector(".keys")!.getBoundingClientRect();
    return {
      lines: Math.round(said.height / line),
      cut: Math.max(...rects.map((r) => r.bottom)) - said.bottom,
      overflows: el.scrollWidth > el.clientWidth,
      buttonsRight: apply.left >= said.right,
      keysRight: keys.left >= said.right,
    };
  });
  expect(fit.lines, "the text wraps to two lines").toBe(2);
  expect(fit.cut, "the consequence is not cut").toBeLessThanOrEqual(0.5);
  expect(fit.overflows).toBe(false);
  expect(fit.buttonsRight, "the buttons stay at the right").toBe(true);
  expect(fit.keysRight, "the key hint stays at the right").toBe(true);
});

/**
 * An apply is waited on under a ghost over both panes, their headers included,
 * since the rows on screen were compared before the changes the headers
 * already show. Its card says it is applying, names both files and what is
 * applied, and offers a Cancel; it is gone once the new rows land.
 */
test("an apply stands a ghost over both panes until its rows land", async ({ app, window }) => {
  await resize(app, window, WIDTH);
  const grid = await compare(window, REPEATED_KEY);
  await counted(grid, OPENED);
  await rekey(grid, "qty", "order_id");
  const ghosts = await watchPaneGhosts(grid);

  await grid.getByRole("button", { name: "Apply", exact: true }).click();

  await counted(grid, KEYED);
  await expect(grid.getByRole("status", { name: /^Applying/ })).toHaveCount(0);
  // The host answered the check while the apply ran (ADR-0081).
  await expectNotOrphaned(grid);
  const ghosted = await ghosts();
  expect(ghosted).toHaveLength(1);
  const seen = ghosted[0]!;
  const [heading, files, step, clock] = seen.card;
  expect(heading).toBe("Applying");
  expect(files).toMatch(/^Left.*-left\.xlsx · .*Right.*-right\.xlsx · /);
  expect(step).toContain("order_id");
  expect(step).toContain("qty");
  expect(clock).toMatch(/^\d\d:\d\d$/);
  expect(seen.cancel).toBe(true);
  expect(seen.over).toEqual({ left: true, right: true });
});

/**
 * The apply's ghost carries its Cancel: pressed, the ghost goes, the rows it
 * opened on are the ones in force, and the changes are still staged, since
 * cancelling an apply is not changing one's mind about what was set. A view
 * rebuilt mid-apply stands the ghost again, naming what is applied, on the
 * press's clock; a rebuilt view holds no draft, so its Cancel leaves nothing
 * staged. On a pair big enough that the apply is still running by then,
 * and still running at 2 s, when the clock line says the engine memory.
 */
test("an apply's ghost cancels it, and stands again in a view rebuilt mid-apply", async ({
  app,
  window,
}) => {
  test.setTimeout(120_000);
  await resize(app, window, ROOMY);
  const lines = Array.from({ length: SLOW_ROWS }, (_, row) => `${row},${row * 2}`);
  const csv = `id,n\n${lines.join("\n")}\n`;
  writeFileSync(join(WORKSPACE, "slow-left.csv"), csv);
  writeFileSync(join(WORKSPACE, "slow-right.csv"), csv);
  const grid = await compareFiles(
    window,
    join(WORKSPACE, "slow-left.csv"),
    join(WORKSPACE, "slow-right.csv"),
  );
  await expect(grid.getByText("These files have no differences")).toBeVisible({
    timeout: 60_000,
  });
  // `n` is proposed, `id` being a row counter (ADR-0013); the user keys on `id`.
  await rekey(grid, "n", "id");
  const apply = grid.getByRole("button", { name: "Apply", exact: true });
  const ghost = grid.getByRole("status", { name: /^Applying/ });

  await apply.click();
  await expect(ghost).toBeVisible();
  await expect(ghost).toContainText("id: compared → key");
  await ghost.getByRole("button", { name: "Cancel" }).click();

  await expect(ghost).toHaveCount(0);
  await expect(grid.getByText(STAGED)).toBeVisible();
  await expect(roleToggle(grid, "Remove id from key")).toBeVisible();
  await expect(grid.getByText("These files have no differences")).toBeVisible();

  await apply.click();
  const pressed = Date.now();
  await expect(ghost).toBeVisible();
  // Reloaded rather than hidden: a hidden tab keeps its page (ADR-0060).
  await runCommand(window, "Developer: Reload Webviews");
  const rebuilt = activeWebview(window).getByRole("status", { name: /^Applying/ });
  await expect(rebuilt).toBeVisible();
  await expect(rebuilt).toContainText("id: compared → key");
  // Read once, not retried: a clock started afresh by the rebuild reads behind the press.
  // From 2 s the line also says the engine memory, after the time (ADR-0098).
  const [, minutes, seconds] = /^(\d+):(\d+)/
    .exec((await rebuilt.locator(".ghostclock").textContent())!)!
    .map(Number);
  const waited = Math.floor((Date.now() - pressed) / 1000);
  expect(minutes! * 60 + seconds!).toBeGreaterThanOrEqual(waited - 1);
  // A wait of 2 s says the engine memory, in the status bar's format.
  await expect(rebuilt.locator(".ghostclock")).toHaveText(
    /^\d+:\d+ · engine (\d{1,3} MB|\d+\.\d GB)$/,
  );
  await rebuilt.getByRole("button", { name: "Cancel" }).click();

  await expect(rebuilt).toHaveCount(0);
  await expect(grid.getByText(/^Recomputing\./)).toBeHidden();
  await expect(roleToggle(grid, "Remove n from key")).toBeVisible();
});

/**
 * The Applying card names a column with no name by its number, as the column
 * lists do, and puts changes of one kind on one line with a count. The full
 * list is the line's hover. The pair is big, so the apply still runs when the
 * test reads the card.
 */
test("the Applying card names a blank column by its number and puts ignores on one line", async ({
  app,
  window,
}) => {
  test.setTimeout(120_000);
  await resize(app, window, ROOMY);
  // `id` is proposed as the key; the first row differs in every other column,
  // so none of them is quiet and each header shows (ADR-0023).
  const rest = Array.from(
    { length: SLOW_ROWS },
    (_, n) => `${n * 2 + 2},${n % 5},${n % 7},${n % 3}`,
  );
  const csv = (first: string): string => `id,,a,b\n${first}\n${rest.join("\n")}\n`;
  writeFileSync(join(WORKSPACE, "blank-left.csv"), csv("0,0,0,0"));
  writeFileSync(join(WORKSPACE, "blank-right.csv"), csv("0,9,8,8"));
  const grid = await compareFiles(
    window,
    join(WORKSPACE, "blank-left.csv"),
    join(WORKSPACE, "blank-right.csv"),
  );
  await expect(header(grid, "b")).toBeVisible({ timeout: 60_000 });

  await grid.getByTestId("column-header").nth(1).getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore / }).click();
  for (const column of ["a", "b"]) {
    await header(grid, column).getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: `Ignore ${column}:`, exact: false }).click();
  }
  const grouped = "Column 2 (no name) and 2 more: compared → ignored";
  await expect(grid.getByText("3 changes staged.")).toBeVisible();
  await expect(grid.getByText(grouped)).toBeVisible();

  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  const ghost = grid.getByRole("status", { name: /^Applying/ });
  await expect(ghost).toBeVisible();
  const step = ghost.getByText(grouped);
  await expect(step).toBeVisible();
  await expect(step).toHaveAttribute(
    "title",
    [
      "Column 2 (no name): compared → ignored",
      "a: compared → ignored",
      "b: compared → ignored",
    ].join("\n"),
  );
});

/**
 * *Swap Sides* is off while the tab cannot exchange (ADR-0067, ADR-0070): not
 * drawn in a new comparison with no pair yet, nor while the pair opens; off
 * while an apply runs. It is on once the rows have landed, and again once the
 * apply is cancelled. On a pair big enough that the open and the apply take
 * seconds.
 */
test("Swap Sides is off while the tab opens and while an apply runs", async ({ app, window }) => {
  test.setTimeout(120_000);
  await resize(app, window, ROOMY);
  const lines = Array.from({ length: SLOW_ROWS }, (_, row) => `${row},${row * 2}`);
  const csv = `id,n\n${lines.join("\n")}\n`;
  writeFileSync(join(WORKSPACE, "slow-left.csv"), csv);
  writeFileSync(join(WORKSPACE, "slow-right.csv"), csv);

  await runCommand(window, "Captain Grid: New Comparison");
  const grid = activeWebview(window);
  const button = swapSides(grid);
  await expect(grid.getByRole("combobox", { name: "Left file path", exact: true })).toBeVisible();
  await expect(button).toBeHidden();
  await pointSide(grid, "Left", join(WORKSPACE, "slow-left.csv"));
  await pointSide(grid, "Right", join(WORKSPACE, "slow-right.csv"));
  await expect(grid.getByRole("status", { name: /^Comparing/ })).toBeVisible();
  await expect(button).toBeHidden();
  await expect(grid.getByText("These files have no differences")).toBeVisible({
    timeout: 60_000,
  });
  await expect(button).toBeEnabled();

  await rekey(grid, "n", "id");
  const ghost = grid.getByRole("status", { name: /^Applying/ });
  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(ghost).toBeVisible();
  await expect(button).toBeDisabled();
  await ghost.getByRole("button", { name: "Cancel" }).click();
  await expect(ghost).toHaveCount(0);
  await expect(button).toBeEnabled();
});

/**
 * A selected cell's column shows its ⋮ with no hover, and no other column
 * does, as in the viewer (ADR-0009). The ⋮ is a 20x20 target, and it opens the menu.
 */
test("the comparison shows a selected cell's column ⋮ with no hover", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expect.poll(async () => (await columnMenuTarget(header(grid, "price"))).shown).toBe(false);

  await grid.getByRole("gridcell", { name: "45", exact: true }).click();

  await expect.poll(async () => (await columnMenuTarget(header(grid, "price"))).shown).toBe(true);
  expect((await columnMenuTarget(header(grid, "customer"))).shown).toBe(false);
  const target = await columnMenuTarget(header(grid, "price"));
  expect(target.across).toBeGreaterThanOrEqual(20);
  expect(target.down).toBeGreaterThanOrEqual(20);
  await header(grid, "price").getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menuitem").first()).toHaveText("Add to Key");
});

/**
 * A type word has no underline, and its ⋮ is in its ink, as in the viewer
 * (parity); its tooltip says the type in full and that a click shows the
 * column on the Columns page (impeccable-review ticket 22, ADR-0109).
 */
test("the comparison's type words have no underline, and the ⋮ is in their ink", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const word = await typeWordLook(header(grid, "customer"));
  expect(word.underline).toBe("none");
  expect(word.title).toBe("text column · click to show in Columns");
  expect(word.moreInk).toBe(word.ink);
});

/**
 * A click on a column's ⋮ opens its menu with no item chosen, so the first
 * Down chooses the first item. Down and Up walk the menu, and wrap at its
 * ends; Enter does what the item says, as in the viewer (parity).
 */
test("the comparison's column menu takes Down, Up and Enter", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const focused = grid.locator("[role=menuitem]:focus");

  await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menu")).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(focused).toHaveText("Add to Key");
  await expect(focused).toHaveCSS("outline-style", "none");
  await window.keyboard.press("ArrowUp");
  await expect(focused).toHaveText("Show in Columns");
  await window.keyboard.press("ArrowDown");
  await expect(focused).toHaveText("Add to Key");
  for (let step = 0; step < 4; step++) {
    await window.keyboard.press("ArrowDown");
  }
  await expect(focused).toHaveText("Sort Ascending");
  await window.keyboard.press("Enter");

  await expect(grid.getByRole("menu")).toHaveCount(0);
  await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menuitem").filter({ hasText: "Clear Sort" })).toBeVisible();
});

/**
 * A column each file reads as a different type has a mark on its header in
 * both panes, which says both types in its tooltip and to a screen reader. A
 * column of one type on both sides has none (impeccable-review ticket 12).
 */
test("the comparison marks a column whose type differs between the files", async ({ window }) => {
  const left = join(WORKSPACE, "types-differ-left.csv");
  const right = join(WORKSPACE, "types-differ-right.csv");
  writeFileSync(left, "id,price,name\n1,abc,ann\n2,2.5,bob\n");
  writeFileSync(right, "id,price,name\n1,1.5,ann\n2,2.5,bob\n");
  const grid = await compareFiles(window, left, right);
  const said =
    "The files have different types for this column: text on the left, float on the right";

  const marks = grid.getByRole("img", { name: said, exact: true });
  await expect(marks).toHaveCount(2);
  await expect(marks.first()).toBeVisible();
  await expect(marks.last()).toBeVisible();
  await expect(marks.first()).toHaveAttribute("title", said);
  await expect(header(grid, "price").locator(".typesdiffer")).toHaveCount(1);
  await expect(header(grid, "name").locator(".typesdiffer")).toHaveCount(0);
  await expect(header(grid, "id").locator(".typesdiffer")).toHaveCount(0);

  // A circle, so its one glyph is at the centre, not to one side of a pill.
  const box = await marks.first().boundingBox();
  expect(box?.width).toBe(box?.height);
});

/**
 * A column's ⋮ menu says its items in the Title Case of VS Code's own menus,
 * the same words as the viewer's (parity), with the roles a comparison adds,
 * and so does an item that undoes a role, a pin or a sort.
 */
test("the comparison's column menu says its items in Title Case", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const items = grid.getByRole("menuitem");

  await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  await expect(items).toHaveText([
    "Add to Key",
    "Ignore",
    "Pin",
    "Hide",
    "Sort Ascending",
    "Sort Descending",
    "Show in Columns",
  ]);
  const choose = async (item: RegExp | string): Promise<void> => {
    await grid.getByRole("menuitem", { name: item }).click();
    await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  };
  await grid.getByRole("menuitem", { name: "Sort Ascending" }).click();
  await header(grid, "customer").getByRole("button", { name: "⋮" }).click();
  await choose("Pin customer");
  await choose(/^Ignore customer/);

  await expect(items).toHaveText([
    "Add to Key",
    "Stop Ignoring",
    "Unpin",
    "Hide",
    "Clear Sort",
    "Sort Descending",
    "Show in Columns",
  ]);
  await choose("Add customer to key");
  await expect(items.first()).toHaveText("Remove from Key");
});

/**
 * Every item of a column's ⋮ menu has a glyph in front of its words, silent to
 * a screen reader, as in the viewer (parity). An item that undoes a role, a pin
 * or a sort draws its action's glyph: the header's key, skip mark, pin and arrow.
 */
test("the comparison's column menu draws a glyph before every item", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const more = header(grid, "customer").getByRole("button", { name: "⋮" });
  const choose = async (item: RegExp | string): Promise<void> => {
    await grid.getByRole("menuitem", { name: item }).click();
    await more.click();
  };

  await more.click();
  const before = await columnMenuItems(grid);
  await choose("Sort Ascending");
  await choose("Pin customer");
  await choose(/^Ignore customer/);
  const after = await columnMenuItems(grid);
  await choose("Add customer to key");
  const keyed = await columnMenuItems(grid);

  for (const item of [...before, ...after, ...keyed]) {
    expect(item.glyph, item.text).not.toBe("");
  }
  expect(new Set(before.map((item) => item.glyph)).size).toBe(before.length);
  expect(glyphOf(after, "Stop Ignoring")).toBe(glyphOf(before, "Ignore"));
  expect(glyphOf(after, "Unpin")).toBe(glyphOf(before, "Pin"));
  expect(glyphOf(after, "Clear Sort")).toBe(glyphOf(before, "Sort Ascending"));
  expect(glyphOf(keyed, "Remove from Key")).toBe(glyphOf(before, "Add to Key"));
  await expect(grid.getByRole("menuitem", { name: "Remove customer from key" })).toHaveText(
    "Remove from Key",
  );
});

/**
 * The marks of the comparison keep their tooltips and show no help cursor.
 * The marks that a user cannot press keep the normal pointer: the spelling
 * mark, the mark that the types differ, the sided mark, the *not compared*
 * mark and the bar's stat of the columns not compared. The column type word
 * opens the column stats, so it keeps the hand. `viewer-menus.spec.ts` checks the
 * viewer's marks (parity).
 */
test("the comparison's marks keep the normal pointer", async ({ app, window }) => {
  const left = join(WORKSPACE, "marks-left.csv");
  const right = join(WORKSPACE, "marks-right.csv");
  writeFileSync(left, "id,NAME,price\n1,ann,abc\n2,bob,2.5\n");
  writeFileSync(right, "id,name,price,discount\n1,ann,1.5,0\n2,bob,2.5,5\n");
  const grid = await compareFiles(window, left, right);
  await expectMark("the spelling mark", grid.locator(".headers .spelling").first());
  await expectMark("the types differ mark", header(grid, "price").locator(".typesdiffer").first());
  await expectMark("the type word", header(grid, "id").locator(".type").first(), "pointer");
  await expectMark("the sided mark", grid.locator(".headers .sidedmark").first());

  const unreadLeft = join(WORKSPACE, "marks-unread-left.parquet");
  const unreadRight = join(WORKSPACE, "marks-unread-right.parquet");
  const specimen = join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet");
  copyFileSync(specimen, unreadLeft);
  copyFileSync(specimen, unreadRight);
  // Wide enough for the bar to show the stat of what it does not compare.
  await resize(app, window, ROOMY);
  const unread = await compareFiles(window, unreadLeft, unreadRight);
  await expectMark(
    "the not compared mark",
    header(unread, "blobs").locator(".changemark.unreadable").first(),
  );
  await expectMark("the not compared stat", unread.locator(".bar .stat.notcompared"));
});

/**
 * A ⋮ menu item that can be pressed has no tooltip, as in the viewer (parity)
 * and in VS Code's own menus. One that cannot be pressed keeps a tooltip that
 * says why: a sort on a column a file could not read, or a pin with no room.
 * Each item keeps its name for a screen reader, and the header's controls at
 * rest keep their tooltips.
 */
test("the comparison's column menu has a tooltip only on an item it refuses", async ({
  app,
  window,
}) => {
  const left = join(WORKSPACE, "menu-unread-left.parquet");
  const right = join(WORKSPACE, "menu-unread-right.parquet");
  const specimen = join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet");
  copyFileSync(specimen, left);
  copyFileSync(specimen, right);
  const grid = await compareFiles(window, left, right);
  await expect(header(grid, "blobs")).toContainText("not compared");
  const more = header(grid, "blobs").getByRole("button", { name: "⋮" });

  await more.click();
  const drawn = await columnMenuItems(grid);

  expect(drawn.filter((item) => item.disabled).map((item) => item.text)).toEqual([
    "Sort Ascending",
    "Sort Descending",
  ]);
  for (const item of drawn) {
    if (item.disabled) {
      expect(item.tooltip, item.text).toMatch(/^blobs cannot be sorted\. \S/);
    } else {
      expect(item.tooltip, item.text).toBeNull();
    }
  }
  await grid.getByRole("menuitem", { name: "Pin blobs" }).click();
  await expect(header(grid, "blobs").getByRole("button", { name: "Unpin blobs" })).toHaveAttribute(
    "title",
    "Unpin blobs",
  );

  await resize(app, window, PIN_REFUSED_WIDTH);
  // From the keyboard: in so narrow a pane, the divider covers id's ⋮. Try
  // again until the menu shows, as in the viewer: just after the resize, a
  // press can open no menu.
  await expect(async () => {
    await header(grid, "id").getByRole("button", { name: "⋮" }).focus();
    await window.keyboard.press("Enter");
    await expect(grid.getByRole("menuitem", { name: /^Pin / })).toHaveAttribute(
      "title",
      "No room to pin another column: the grid needs one left to scroll.",
      { timeout: 2_000 },
    );
  }).toPass();
});

/**
 * With several columns selected, the ⋮ of one of them has only a group that
 * acts on all of them at once: it adds them to the key or ignores them, and it
 * pins or hides them; the ⋮ of a column that is not selected has its own
 * items. The viewer does the same (parity).
 */
test("the comparison pins and hides the selected columns from the ⋮ of one of them", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const grid = await compareSelectable(window, "selected-columns");

  await expectSelectedColumnsGroup(window, grid, true);
});

/**
 * Add 3 Columns to Key stages three keys in one change, which wait for Apply as
 * a single key does, with the columns kept selected. The key the engine
 * proposed (`id`) stays in the key. Keyed on three columns whose every value
 * changed, each row is removed on the left and added on the right. Then
 * Ignore 3 Columns stages the same three key columns as ignored.
 */
test("the comparison adds the selected columns to the key, and ignores them, from the ⋮ of one of them", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const grid = await compareSelectable(window, "selected-columns-key");
  await counted(grid, { changed: 3, added: 0, removed: 0 });
  await expect(roleToggle(grid, "Remove id from key")).toHaveCount(1);
  await selectThreeColumns(grid);

  await header(grid, "charlie").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Add 3 Columns to Key" }).click();
  await expect(grid.getByText("3 changes staged.")).toBeVisible();
  for (const name of ["bravo", "charlie", "echo"]) {
    await expect(roleToggle(grid, `Remove ${name} from key`)).toHaveCount(1);
    await expect(header(grid, name)).toHaveClass(/\bpicked\b/);
  }
  await counted(grid, { changed: 3, added: 0, removed: 0 });

  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await counted(grid, { changed: 0, added: 3, removed: 3 });
  await expect(grid.getByText(/staged\.$/)).toBeHidden();
  await expect(roleToggle(grid, "Remove id from key")).toHaveCount(1);

  await header(grid, "charlie").getByRole("button", { name: "⋮" }).click();
  await expect(grid.getByRole("menuitem").first()).toHaveText("Remove 3 Columns from Key");
  await grid.getByRole("menuitem", { name: "Ignore 3 Columns" }).click();
  await expect(grid.getByText("3 changes staged.")).toBeVisible();
  for (const name of ["bravo", "charlie", "echo"]) {
    await expect(roleToggle(grid, `Stop ignoring ${name}`)).toHaveCount(1);
    await expect(header(grid, name)).toHaveClass(/\bpicked\b/);
  }
});

/**
 * A selected column that only one file has cannot be a key column: the key
 * item shows the full count but cannot be pressed, and its tooltip names that
 * column. The keyboard still reaches it, and a press says why. The other items
 * still act on all the selected columns.
 */
test("the comparison cannot add a one-sided selected column to the key", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = join(WORKSPACE, "selected-columns-lone-left.csv");
  const right = join(WORKSPACE, "selected-columns-lone-right.csv");
  writeFileSync(left, selectableColumns());
  // The right file without echo, its last column.
  writeFileSync(right, selectableColumns(true).replace(/,[^,\n]*$/gm, ""));
  const grid = await compareFiles(window, left, right);
  await selectThreeColumns(grid);
  const why = "echo is only in the left file, so it cannot be a key column.";

  // The keyboard still reaches it, as it reaches a refused Pin, and a press
  // says why out loud and stages nothing.
  await window.keyboard.press("Alt+ArrowDown");
  await expect(grid.locator("[role=menuitem]:focus")).toHaveText("Add 3 Columns to Key");
  await window.keyboard.press("Enter");
  await expect(grid.getByText(why, { exact: true })).toBeVisible();
  await expect(grid.getByText(/staged\.$/)).toHaveCount(0);

  await header(grid, "charlie").getByRole("button", { name: "⋮" }).click();
  const key = grid.getByRole("menuitem", { name: "Add 3 Columns to Key" });
  await expect(key).toBeDisabled();
  await expect(key).toHaveAttribute("title", why);
  await expect(grid.getByRole("menuitem", { name: "Ignore 3 Columns" })).toBeEnabled();
  await expect(grid.getByRole("menuitem", { name: "Hide 3 Columns" })).toBeEnabled();
});

/** A pin of the selected columns with no room for all of them pins none, as in the viewer (parity). */
test("the comparison refuses a pin of the selected columns whole", async ({ app, window }) => {
  const grid = await compareSelectable(window, "selected-columns-refused");

  await expectSelectedColumnsPinRefused(app, window, grid);
});

/** A comparison of two `selectableColumns` files that differ in every column but the id. */
async function compareSelectable(window: Page, name: string): Promise<FrameLocator> {
  const left = join(WORKSPACE, `${name}-left.csv`);
  const right = join(WORKSPACE, `${name}-right.csv`);
  writeFileSync(left, selectableColumns());
  writeFileSync(right, selectableColumns(true));
  return compareFiles(window, left, right);
}

/**
 * Go to column, a list with a box to type in above it: VS Code's focus ring
 * on the box, not the browser's in the system's accent, and one lit line at a
 * time, which Enter opens. The pointer and the arrow keys move the lit line,
 * and typing lights the first match again.
 */
test("Go to column lights the name Enter takes, under VS Code's focus ring", async ({
  front,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  await expect(box).toBeFocused();
  const ring = await focusRing(box);
  expect(ring.outline).toBe(ring.focus);
  expect(ring.width).toBe("1px");

  const options = panel.getByRole("option");
  await expect(options.first()).toContainText("order_id");
  expect(await background(options.first())).not.toBe(UNLIT);
  expect(await background(options.nth(1))).toBe(UNLIT);

  // The pointer moves the lit line: the first match is not lit beside it.
  await options.nth(1).hover();
  expect(await background(options.nth(1))).not.toBe(UNLIT);
  expect(await background(options.first())).toBe(UNLIT);

  // Down goes on from the lit line. A line the arrows reach wears the box's
  // ring, not the browser's orange, and becomes the lit line.
  await box.press("ArrowDown");
  await expect(options.nth(2)).toBeFocused();
  expect(await focusRing(options.nth(2))).toEqual(ring);
  expect(await background(options.nth(2))).not.toBe(UNLIT);
  expect(await background(options.nth(1))).toBe(UNLIT);
  await box.focus();

  await box.fill("pri");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("price");
  expect(await background(options.first())).not.toBe(UNLIT);
  await box.press("Enter");
  await expect(panel).toBeHidden();
});

/**
 * Enter in Go to column's box takes the name the pointer lit, so a click and
 * Enter take the same column.
 */
test("Go to column's Enter takes the name under the pointer", async ({
  clipboard,
  front,
  app,
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const options = panel.getByRole("option");
  await expect(options.nth(1)).toContainText("customer");
  await options.nth(1).hover();
  await expect(box).toBeFocused();
  await box.press("Enter");
  await expect(panel).toBeHidden();
  // The column taken is selected: a copy is its values under its name.
  await app.evaluate(({ clipboard }) => clipboard.clear());
  await window.keyboard.press("ControlOrMeta+c");
  await expect.poll(clipboard).toMatch(/^customer\b/);
});

test("Go to column's names are walked with Down and Up, and Enter takes one", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const options = panel.getByRole("option");
  await expect(box).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(options.first()).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toBeFocused();
  await window.keyboard.press("ArrowUp");
  await window.keyboard.press("ArrowUp");
  await expect(box).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await window.keyboard.press("Enter");
  await expect(panel).toBeHidden();
});

/**
 * A column with no name is listed by its place in Go to column and in the
 * filter's `[` list, as tall as a named one, and two of them are told apart.
 */
test("a column with no name is listed by its place", async ({ window }) => {
  const { left, right } = await placeUnnamedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("button", { name: "Go to column" })).toBeVisible();
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator => panel.getByRole("option", { name: column });
  await expect(option("Column 2 (no name)")).toBeVisible();
  await expect(option("Column 4 (no name)")).toBeVisible();
  const named = await option("id").boundingBox();
  const unnamed = await option("Column 2 (no name)").boundingBox();
  expect(unnamed?.height).toBe(named?.height);
  await option("Column 4 (no name)").click();
  await expect(panel).toBeHidden();

  const filter = grid.getByRole("textbox", { name: "Filter" });
  await filter.click();
  await filter.pressSequentially("[");
  const columns = grid.getByRole("listbox", { name: "Columns" });
  await expect(columns.getByRole("option", { name: "Column 2 (no name)" })).toBeVisible();
  await expect(columns.getByRole("option", { name: "Column 4 (no name)" })).toBeVisible();
});

/**
 * Two `category` columns on the left and three on the right are three slots,
 * `#1` to `#3`, in both lists and in the bar (`sharedNamesListed`). The third
 * is only in the right file, and Go to column marks it so.
 */
test("columns that share a name have their number in both lists and in the bar", async ({
  window,
}) => {
  const { left, right } = await placeSharedNames(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "big", exact: true })).toBeVisible();
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  await expect(
    panel.getByRole("option", { name: /^category number 3,.*Only the right file has this column/ }),
  ).toBeVisible();
  await panel.getByRole("textbox", { name: "Column name" }).press("Escape");
  await sharedNamesListed(grid, 3);
});

/**
 * The filter's `[` list marks the slot only the right file has, with the mark
 * Go to column draws for it, and says so to a screen reader. The slots both
 * files have get no mark.
 */
test("the filter's [ list marks a column only one file has, as Go to column does", async ({
  window,
}) => {
  const { left, right } = await placeSharedNames(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "big", exact: true })).toBeVisible();
  const third = (list: Locator): Locator =>
    list.getByRole("option", { name: /^category number 3,.*Only the right file has this column/ });

  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const glyph = await third(panel).locator(".sidedmark").textContent();
  expect(glyph).toBeTruthy();
  await panel.getByRole("textbox", { name: "Column name" }).press("Escape");

  const filter = grid.getByRole("textbox", { name: "Filter" });
  const columns = grid.getByRole("listbox", { name: "Columns" });
  await filter.click();
  await filter.pressSequentially("[");
  await expect(third(columns).locator(".sidedmark")).toHaveText(glyph!);
  for (const n of [1, 2]) {
    const line = columns.getByRole("option", { name: new RegExp(`^category number ${n},`) });
    await expect(line).not.toHaveAccessibleName(/Only the/);
    await expect(line.locator(".sidedmark")).toHaveCount(0);
  }
  await filter.press("Escape");
});

/**
 * Both panes draw the same `#n` and tooltip for a slot, the third included,
 * which only the right file has (`sharedNamesHeaded`).
 */
test("the header of a column that shares a name shows its number and says it", async ({
  window,
}) => {
  const { left, right } = await placeSharedNames(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "big", exact: true })).toBeVisible();
  await sharedNamesHeaded(grid, 3, 2);
});

/**
 * The filter's `[` list does not move the grid: a lit column off the screen
 * has a mark at the edge of each pane, which names it (`edgeMarked`).
 */
test("the filter's [ list marks the edge for a lit column off the screen", async ({ window }) => {
  const { left, right } = await placeWideSharedNames(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(grid.getByRole("gridcell", { name: "fruit", exact: true }).first()).toBeVisible();
  await edgeMarked(grid, 2);
});

/** A column name longer than any panel is wide. */
const LONG_NAME =
  "quarterly_revenue_adjusted_for_regional_currency_fluctuations_and_returns_net_of_discounts_and_shipping";

/**
 * Two files whose columns show each change mark: `price` changed, `qty` with no
 * difference, `old` only on the left, `new` only on the right, and a long name.
 */
async function compareMarked(window: Page): Promise<FrameLocator> {
  const left = join(WORKSPACE, "marks-left.csv");
  const right = join(WORKSPACE, "marks-right.csv");
  writeFileSync(left, `id,price,qty,old,${LONG_NAME}\n1,10,5,a,1\n2,20,6,b,2\n3,30,7,c,3\n`);
  writeFileSync(right, `id,price,qty,new,${LONG_NAME}\n1,11,5,x,1\n2,21,6,y,9\n3,30,7,z,8\n`);
  return compareFiles(window, left, right);
}

/**
 * Each line of Go to column shows its column's change marks, the same as its
 * header: the counts, `+` for a column only the right file has and `−` for one
 * only the left file has, and nothing for a column with no difference. The
 * line says them in words to a screen reader.
 */
test("Go to column shows each column's change marks, as its header does", async ({ window }) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });

  await expect(option("price")).toContainText("≠ 2");
  await expect(option("price")).toHaveAccessibleName(/2 rows differ in this column/);
  await expectNoChangeMarks(option("qty"));
  await expect(option("new")).toContainText("+");
  await expect(option("new")).toHaveAccessibleName(/Only the right file has this column/);
  await expect(option("old")).toContainText("−");
  await expect(option("old")).toHaveAccessibleName(/Only the left file has this column/);
  // The type is said beside the name.
  await expect(option("qty")).toHaveAccessibleName(/^qty, integer column$/);
  // The name says it all; no line has a tooltip.
  await expect(panel.locator("[title]")).toHaveCount(0);
});

/**
 * A comparison's Go to column shows the pin and the sort in force on each
 * column, as a viewer's does (`goToShowsPinAndSort`).
 */
test("Go to column shows each column's pin and sort, as its header does", async ({ window }) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  // `old` has nothing in force: `id` is the key, so its line shows the key glyph.
  await goToShowsPinAndSort(grid, (column) => header(grid, column), "price", "qty", "old");
});

/**
 * A comparison's Go to column shows each column's role in force with its
 * header's glyph, first in the role part: the key (faded while the engine
 * proposed it) and the skip glyph of an ignored column. A role only staged
 * shows nothing until it is applied. An ignored name is not struck through.
 * The line says the role in words.
 */
test("Go to column shows the key and the ignored columns, as their headers do", async ({
  window,
}) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  const glyphs = (place: Locator): Promise<string[]> =>
    place.locator("svg").evaluateAll((svgs) => svgs.map((svg) => svg.innerHTML));
  const opacity = (place: Locator): Promise<string> =>
    place.locator("svg").evaluate((svg) => getComputedStyle(svg).opacity);
  const key = roleToggle(grid, "Remove id from key");
  // The engine proposed `id`: unique and filled on both sides.
  await expect(header(grid, "id")).toHaveClass(/\bproposed\b/);
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const line = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  const open = async (): Promise<void> => {
    await grid.getByRole("button", { name: "Go to column" }).click();
    await expect(panel).toBeVisible();
  };
  const close = async (): Promise<void> => {
    await panel.press("Escape");
    await expect(panel).toBeHidden();
  };

  await open();
  expect(await glyphs(line("id")), "the header's key glyph").toEqual(await glyphs(key));
  await expect(line("id")).toHaveAccessibleName(/^id, integer column\. Proposed key$/);
  expect(await opacity(line("id")), "faded as the header fades it").toBe("0.6");
  expect(await glyphs(line("qty"))).toEqual([]);
  await close();

  // Staged and not applied: the header's toggle is lit, the line shows nothing.
  await header(grid, "qty").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: /^Ignore qty:/ }).click();
  const skip = roleToggle(grid, "Stop ignoring qty");
  await expect(skip).toBeVisible();
  await open();
  expect(await glyphs(line("qty")), "a staged role is not in force").toEqual([]);
  await expect(line("qty")).not.toHaveAccessibleName(/Ignored/);
  await close();

  await grid.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(grid.getByText(/staged\.$/)).toBeHidden();
  await expect(grid.getByText(/^Recomputing\./)).toBeHidden();
  await open();
  expect(await glyphs(line("qty")), "the header's skip glyph").toEqual(await glyphs(skip));
  await expect(line("qty")).toHaveAccessibleName(/^qty, integer column\. Ignored$/);
  const name = line("qty").locator(".gotoname");
  expect(await name.evaluate((part) => getComputedStyle(part).textDecorationLine)).toBe("none");
  // A role set by the user makes the key theirs, no longer proposed.
  await expect(line("id")).toHaveAccessibleName(/^id, integer column\. Key$/);
  expect(await opacity(line("id"))).toBe("1");
  await expect(panel.locator("[title]")).toHaveCount(0);
});

/**
 * `compareMarked`'s two files, and `lit`, which waits until the grid lights one
 * column (none for "") in the panes that have it, and leaves the headers and
 * cells of every other column of `among` (all of them by default) as they were
 * at rest. A column only one file has is lit on that side only.
 */
async function compareLighting(window: Page): Promise<{
  grid: FrameLocator;
  lit: (column: string, among?: string[]) => Promise<void>;
}> {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  const parts = (side: Side): Locator =>
    grid.locator(`.pane.${side} [data-testid="column-header"], .pane.${side} .row[data-at] .cell`);
  const has: Record<string, Side[]> = {
    id: ["left", "right"],
    price: ["left", "right"],
    qty: ["left", "right"],
    old: ["left"],
    new: ["right"],
  };
  // Each column's headers and cells in a pane, by the name its header says in
  // either pane: the looks of each, in order.
  const shadows = (side: Side): Promise<Record<string, string[]>> =>
    parts(side).evaluateAll((cells) => {
      const byColumn: Record<string, string[]> = {};
      for (const cell of cells) {
        const key = (cell as HTMLElement).dataset.key ?? "";
        const names = document.querySelectorAll(
          `.headers .cell[data-key="${CSS.escape(key)}"] .name`,
        );
        const column = [...names].map((name) => name.textContent ?? "").find(Boolean) ?? "";
        (byColumn[column] ??= []).push(getComputedStyle(cell).boxShadow);
      }
      return byColumn;
    });
  // The pointer away from the cells, whose shade under it is not the light.
  const away = (): Promise<void> => grid.getByRole("button", { name: "Go to column" }).hover();
  await away();
  const rest = { left: await shadows("left"), right: await shadows("right") };
  const lit = async (column: string, among = Object.keys(has)): Promise<void> => {
    await away();
    for (const side of ["left", "right"] as const) {
      const looks = (byColumn: Record<string, string[]>, lighting: boolean) =>
        among.map((key) =>
          (byColumn[key] ?? []).map((marks, at) =>
            key === column &&
            has[key]?.includes(side) &&
            (!lighting || marks !== rest[side][key][at])
              ? "lit"
              : marks,
          ),
        );
      await expect
        .poll(async () => looks(await shadows(side), true))
        .toEqual(looks(rest[side], false));
    }
  };
  return { grid, lit };
}

/**
 * The line lit in Go to column lights its column in both panes, and a column
 * only one file has on that file's side. Closing the list takes the light away.
 */
test("Go to column's lit line lights its column in both panes", async ({ window }) => {
  const { grid, lit } = await compareLighting(window);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  await lit("id");
  await option("price").hover();
  await lit("price");
  await panel.getByRole("textbox", { name: "Column name" }).press("ArrowDown");
  await lit("qty");
  await option("old").hover();
  await lit("old");
  await option("new").hover();
  await lit("new");
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await lit("");
});

/**
 * A hidden column has no place in either pane to light: its line in Go to
 * column lights nothing and does not bring it back. Enter still brings it
 * back, as in a viewer (`hiddenLineLightsNothing`).
 */
test("Go to column's lit line for a hidden column lights nothing", async ({ window }) => {
  const { grid, lit } = await compareLighting(window);
  const qty = grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText("qty", { exact: true }) });
  await hiddenLineLightsNothing(grid, "qty", qty, () => lit("", ["id", "price", "old", "new"]));
});

/**
 * Go to column scrolls both panes to a lit column that is off the screen, and
 * puts them back if the user leaves without choosing, as in a viewer
 * (`goToScrollsToLit`).
 */
test("Go to column scrolls both panes to a lit column off the screen", async ({ window }) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(
    grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true }).first(),
  ).toBeVisible();
  await goToScrollsToLit(grid);
});

/**
 * The line lit in the filter's `[` list lights its column in both panes, as
 * Go to column does. Closing the list takes the light away.
 */
test("the filter's [ list lights the lit line's column in both panes", async ({ window }) => {
  const { grid, lit } = await compareLighting(window);
  const filter = grid.getByRole("textbox", { name: "Filter" });
  const columns = grid.getByRole("listbox", { name: "Columns" });
  await filter.click();
  await filter.pressSequentially("[");
  await lit("id");
  await filter.press("ArrowDown");
  await lit("price");
  await columns.getByRole("option", { name: /^new\b/ }).hover();
  await lit("new");
  await expect(filter).toBeFocused();
  await filter.press("Escape");
  await expect(columns).toBeHidden();
  await lit("");
});

/**
 * A long name ends in `…` and gives way, so its count stays whole; the
 * tooltip has the full name. The panel fits its widest line up to 640px, and
 * keeps that width while the user types.
 */
test("Go to column cuts a long name, not its count, and keeps its width", async ({ window }) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const line = panel.getByRole("option", { name: new RegExp(`^${LONG_NAME}`) });
  await expect(line).toContainText("≠ 2");
  await expect(line).not.toHaveAttribute("title");
  const drawn = await line.evaluate((hit) => {
    const name = hit.querySelector<HTMLElement>(".gotoname .spelled")!;
    const count = [...hit.querySelectorAll<HTMLElement>("span")].find((span) =>
      span.textContent?.startsWith("≠"),
    )!;
    return {
      cut: name.scrollWidth > name.clientWidth,
      count: count.getBoundingClientRect().right,
      line: hit.getBoundingClientRect().right,
      countWhole: count.scrollWidth <= count.clientWidth,
    };
  });
  expect(drawn.cut, "the long name is cut").toBe(true);
  expect(drawn.countWhole, "the count is whole").toBe(true);
  expect(drawn.count).toBeLessThanOrEqual(drawn.line);

  const width = (await panel.boundingBox())!.width;
  expect(width).toBeGreaterThanOrEqual(320);
  expect(width).toBeLessThanOrEqual(640);
  await panel.getByRole("textbox", { name: "Column name" }).fill("qt");
  await expect(panel.getByRole("option")).toHaveCount(1);
  expect((await panel.boundingBox())!.width).toBe(width);
});

/**
 * Go to column says a column's two types, left / right, where the files type
 * it differently: the same pair as the header's type mark. A column with one
 * type on both sides shows one word, and a column only one file has shows
 * that file's type.
 */
test("Go to column shows both types of a column the files type differently", async ({ window }) => {
  const left = join(WORKSPACE, "goto-types-left.csv");
  const right = join(WORKSPACE, "goto-types-right.csv");
  writeFileSync(left, "id,price,qty\n1,10,5\n2,20,6\n");
  writeFileSync(right, "id,price,qty,note\n1,abc,5,x\n2,20,6,y\n");
  const grid = await compareFiles(window, left, right);
  await expect(header(grid, "price").locator(".typesdiffer")).toHaveCount(1);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });

  await expect(option("price")).toHaveText(/^price\s*int \/ text\b/, { useInnerText: true });
  await expect(option("price")).toHaveAccessibleName(
    /^price, integer on the left, text on the right\b/,
  );
  await expect(option("qty")).toHaveText(/^qty\s*int$/, { useInnerText: true });
  await expect(option("note")).toHaveAccessibleName(/^note, text column\b/);
  await expect(option("note")).toContainText("+");
});

/** A tab 360px wide or less drops the type from Go to column and keeps the marks. */
test("Go to column in a narrow tab hides the type and keeps the marks", async ({ app, window }) => {
  await resize(app, window, 400);
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  const tab = await grid.locator("body").evaluate((body) => body.clientWidth);
  expect(tab, "the tab is narrow").toBeLessThanOrEqual(360);
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });

  await expect(option("price")).toHaveText(/^price\s*≠ 2$/, { useInnerText: true });
  await expect(option("new")).toHaveText(/^new\s*≠ 3\s*\+$/, { useInnerText: true });
  // The marks are on the tab, not past its right edge.
  const right = await option("price").evaluate(
    (hit) => hit.querySelector(".gotostatus")!.getBoundingClientRect().right,
  );
  expect(right).toBeLessThanOrEqual(tab);
  // The words still say the type.
  await expect(option("qty")).toHaveAccessibleName(/^qty, integer column$/);
});

/**
 * A comparison that opens again while Go to column is open (here, its sides
 * swapped) draws the list again with the new marks, and keeps the typed text
 * and the lit line.
 */
test("Go to column draws new marks while it is open, and keeps what was typed", async ({
  front,
  window,
}) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  await box.fill("e");
  const options = panel.getByRole("option");
  const line = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  await expect(line("new")).toContainText("+");
  await line("new").hover();
  await expect(line("new")).toHaveAttribute("aria-selected", "true");

  await runCommand(window, "Captain Grid: Swap Sides");
  await expect(line("new")).toContainText("−");
  await expect(line("new")).toHaveAccessibleName(/Only the left file has this column/);
  await expect(panel).toBeVisible();
  await expect(box).toHaveValue("e");
  await expect(line("new")).toHaveAttribute("aria-selected", "true");
  await expect(options.and(panel.locator("[aria-selected=true]"))).toHaveCount(1);
});

/**
 * Down from the box starts at the line the pointer lit, not at the first line:
 * the arrows and the pointer move the same lit line.
 */
test("Go to column's Down goes on from the line the pointer lit", async ({ front, window }) => {
  const grid = await compareMarked(window);
  await expect(header(grid, "price")).toContainText("≠ 2");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const options = panel.getByRole("option");
  await options.nth(3).hover();
  await expect(options.nth(3)).toHaveAttribute("aria-selected", "true");
  await expect(box).toBeFocused();
  await box.press("ArrowDown");
  await expect(options.nth(4)).toBeFocused();
  await expect(options.nth(4)).toHaveAttribute("aria-selected", "true");
  await expect(panel.locator("[aria-selected=true]")).toHaveCount(1);
});

/**
 * A column a file could not read (ADR-0042) says *not compared* in Go to
 * column, as its header does, and why in words.
 */
test("Go to column says not compared for a column a file could not read", async ({ window }) => {
  const left = join(WORKSPACE, "goto-unread-left.parquet");
  const right = join(WORKSPACE, "goto-unread-right.parquet");
  const specimen = join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet");
  copyFileSync(specimen, left);
  copyFileSync(specimen, right);
  const grid = await compareFiles(window, left, right);
  await expect(header(grid, "blobs")).toContainText("not compared");
  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const option = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  await expect(option("blobs")).toContainText("not compared");
  await expect(option("blobs")).toHaveAccessibleName(/Not compared: in both files, it holds bytes/);
  await expect(option("amount")).not.toContainText("not compared");
});

/**
 * Make `to` the key in place of `from`, from their headers: `to` from its ⋮,
 * where a role not in force is offered, and `from` from the key toggle lit on
 * its header. Staged, and so said over the grid.
 */
async function rekey(grid: FrameLocator, from: string, to: string): Promise<void> {
  await header(grid, to).getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: `Add ${to} to key` }).click();
  await roleToggle(grid, `Remove ${from} from key`).click();
  await expect(grid.getByText(STAGED)).toBeVisible();
}
