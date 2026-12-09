/** The viewer's UI tests: the filter box, its matches, its count and the no-match card. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import {
  FRUIT_PARQUET,
  place,
  placeTallWidePair,
  placeGroupedPair,
  longCsv,
} from "./files.ts";
import {
  activeWebview,
  tabIntoGrid,
  expectHelpStaysAsClearComes,
  expectClearFilterKey,
  expectPastedBreaksAreSpaces,
  expectTabToTheEnd,
  expectCutFilterCard,
  expectBoxShowsAllText,
  expectClickAfterTextToTheEnd,
  expectRecalledWhole,
  expectArrowsMoveBetweenLines,
  drawnBox,
  expectInTheBar,
  expectBoxInTheBar,
  expectBoxGrowsWithFocus,
  expectBarHoldsWhenFocusLeaves,
  expectGroupsLeaveForBox,
  expectListUnderBox,
  expectUnderGrownBox,
  expect,
  explorerMenu,
  expectRefusedInPlace,
  runCommand,
  test,
  resize,
  ROOMY_BAR,
  expectCountDrawn,
  noMatchCard,
  WORKSPACE,
  listenToStatus,
  expectHeard,
  expectLongFilterCut,
  pickPage,
  expectCurrentMatch,
  expectStepBelowWrappedBox,
} from "./vscode.ts";
import {
  FILTER,
  COUNT,
  LET_THROUGH,
  HELD_BACK,
  openOrders,
  runFilter,
  expectRows,
  expectFiltered,
} from "./viewer-shared.ts";

/**
 * A search term without groups finds a grouped number, and the mark covers the
 * digits it matched and the comma between them (ADR-0106). `comparison-filter.spec.ts`
 * holds the same in each pane (parity).
 */
test("the viewer's filter finds a grouped number without its groups and marks across the comma", async ({
  window,
}) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("897987");
  await filterBox.press("Enter");
  const cell = grid.locator(".row .cell").filter({ hasText: "897,987,987" });
  await expect(cell.locator("mark.matched")).toHaveText("897,987");
  await expect(grid.locator(".row .cell").filter({ hasText: /^12$/ })).toHaveCount(0);
});

/**
 * The matches in the active cell are the current match (ADR-0113): a click on a
 * lit cell draws it in gold, and an arrow key off the cell takes the gold away.
 * `comparison-filter.spec.ts` holds the same in each pane (parity).
 */
test("the viewer draws the matches in the active cell as the current match", async ({
  window,
}) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("5");
  await filterBox.press("Enter");
  const cells = grid.locator(".row .cell");
  const first = cells.filter({ hasText: /^5\.6$/ }).locator("mark.matched");
  const second = cells.filter({ hasText: /^1,234,567$/ }).locator("mark.matched");
  // Running the filter makes no match current.
  await expectCurrentMatch(first, second, false);
  await cells.filter({ hasText: /^5\.6$/ }).click();
  await expectCurrentMatch(first, second, true);
  await grid.getByRole("grid").first().press("ArrowLeft");
  await expectCurrentMatch(first, second, false);
});

/**
 * The chevrons step the active cell through the filter's matches (ADR-0113):
 * they show only after a run, Enter and Shift+Enter in the box step once the
 * text has run, F3 and Shift+F3 step from anywhere in the tab, each step is
 * said, and ⌄ goes off at the last match. `comparison-filter.spec.ts` holds the same
 * across the two panes (parity).
 */
test("the viewer steps through the filter's matches with the chevrons, F3 and Enter", async ({
  window,
}) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const next = grid.getByRole("button", { name: "Next match" });
  const previous = grid.getByRole("button", { name: "Previous match" });
  const said = grid.getByTestId("difference-said");
  await filterBox.pressSequentially("5");
  // Text that has not run shows the Enter key in the chevrons' place.
  await expect(next).toBeHidden();
  await filterBox.press("Enter");
  await expect(next).toBeVisible();
  const cells = grid.locator(".row .cell");
  const first = cells.filter({ hasText: /^5\.6$/ }).locator("mark.matched");
  const second = cells.filter({ hasText: /^1,234,567$/ }).locator("mark.matched");
  await expectCurrentMatch(first, second, false);
  // Enter in the box, with its text run, steps and does not run again.
  await filterBox.press("Enter");
  await expectCurrentMatch(first, second, true);
  await expect(said).toHaveText("Row 2, price, 5.6");
  await window.keyboard.press("F3");
  await expectCurrentMatch(second, first, true);
  await expect(said).toHaveText("Row 3, price, 1,234,567");
  // The last match: nothing after it.
  await expect(next).toBeDisabled();
  await filterBox.press("Shift+Enter");
  await expectCurrentMatch(first, second, true);
  await expect(next).toBeEnabled();
  await expect(previous).toBeDisabled();
  await next.click();
  await expectCurrentMatch(second, first, true);
});

/** A filter that lights no cell has no chevrons, and F3 does nothing (ADR-0113). */
test("the viewer shows no chevrons for a filter that lights no cell", async ({ window }) => {
  const { left } = await placeGroupedPair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("[price] > 3");
  await filterBox.press("Enter");
  await expect(grid.locator(".filtercount")).toHaveText(/2/);
  await expect(grid.getByRole("button", { name: "Next match" })).toBeHidden();
  await window.keyboard.press("F3");
  await expect(grid.getByTestId("difference-said")).toHaveText("");
});

/**
 * A long filter wraps over the grid's top with the focus: a step to a match
 * under its lines scrolls the match out from under them, and Enter adds no
 * line (ADR-0113). `comparison-filter.spec.ts` holds the same (parity).
 */
test("the viewer steps to a match under a wrapped filter box", async ({ window }) => {
  const { left } = await placeTallWidePair(window);
  await explorerMenu(window, left, "Open with Captain Grid");
  const grid = activeWebview(window);
  const cell = (name: string) => grid.getByRole("gridcell", { name, exact: true });
  await expect(cell("c01 r0")).toBeVisible();
  await expectStepBelowWrappedBox(grid, cell("c01 r0"), cell("c01 r29"), cell("c01 r30"));
});

test("the viewer's filter narrows the rows to those it lets through", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);

  await runFilter(filterBox, FILTER);

  await expectFiltered(grid);
});

/**
 * A viewer has no quiet columns, so the one rule of ADR-0062 it holds is that a
 * column the user hid by hand stays hidden, though the filter matched in it.
 */
test("the viewer's filter leaves a column hidden by hand hidden, though it matched there", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
  await customer.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await expect(customer).toHaveCount(0);

  await runFilter(filterBox, "zoë");

  await expect(grid.getByText("1 of 3 rows", { exact: true })).toBeVisible();
  await expect(customer).toHaveCount(0);
  // It is in the bar's tools.
  const columns = grid.getByRole("group", { name: "Tools" });
  await expect(columns.getByRole("button", { name: "Show 1 hidden column" })).toBeVisible();
});

test("emptying the viewer's filter shows every row again", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);

  // Emptied, with no Enter: an empty bar can only mean every row.
  await filterBox.selectText();
  await filterBox.press("Backspace");

  // All 3 rows, and no count: with no filter, there is nothing to count against.
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
  await expect(grid.getByText(COUNT, { exact: true })).toHaveCount(0);
});

/** The filter box's width on screen, in pixels. */
async function widthOf(box: Locator): Promise<number> {
  return (await box.boundingBox())!.width;
}

/**
 * A file with no number column says Filter rows alone in its filter box, at
 * rest and with the focus (spec *the placeholder*). `comparison-filter.spec.ts` checks
 * the example in a comparison (parity).
 */
test("the viewer's filter box of a file with no number column gives no example", async ({
  window,
}) => {
  const name = await place(window, FRUIT_PARQUET);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
  await filterBox.click();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
});

/**
 * The filter box is in the bar, after the page switch, with the count after
 * it, and no filter row is under the bar (ADR-0092). The count says nothing
 * while no filter is on. The copy icon is inside the box by the `?`, and both
 * show only with the focus. The `[` list opens under the box, over the rows.
 * `comparison-filter.spec.ts` checks the comparison's box (parity).
 */
test("the viewer's filter box is in the bar, with no filter row, the copy icon in it and the count after it", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await expect(grid.locator(".filterline")).toHaveCount(0);
  const count = grid.locator(".filterbar").getByRole("status");
  await expect(count).toHaveText("");

  // The `[` list under the box, over the rows and not over the bar.
  await filterBox.click();
  await filterBox.pressSequentially("[cu");
  await expectListUnderBox(grid, filterBox);
  await filterBox.press("Escape");
  await filterBox.fill("");
  await filterBox.blur();

  await expectBoxInTheBar(
    grid,
    filterBox,
    "Filter rows, as [id] > 10",
    FILTER,
    true,
  );
  await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();
  await expectInTheBar(grid, 280);
});

/**
 * With the focus, the viewer's filter box grows, the tools drop their words to
 * give it the room, and the count stays (ADR-0092). Esc and Tab give the words
 * back, a click on Go to column lands there, and text not run keeps the box
 * wide. `comparison-filter.spec.ts` checks the same (parity).
 */
test("the viewer's filter box grows with the focus, the tools drop their words, and the count stays", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  const count = grid.getByText(COUNT, { exact: true });
  await expect(count).toBeVisible();
  await filterBox.blur();

  await expectBoxGrowsWithFocus(app, window, grid, filterBox, count, FILTER);
  await expect(count).toBeVisible();
});

/**
 * A focus that leaves the viewer's tab, to VS Code's tab strip or to the
 * Explorer, changes nothing in the filter bar; a click on a cell back in the
 * tab gives the room back, and the `[` picklist closes as the focus leaves.
 * The filter is `FILTER` eight times, so that it wraps in the focused box.
 * `comparison-filter.spec.ts` checks the same (parity).
 */
test("the viewer's filter bar holds when the focus leaves the tab", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);
  await filterBox.fill(Array(8).fill(FILTER).join(" or "));
  await filterBox.press("Enter");
  await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();

  await expectBarHoldsWhenFocusLeaves(
    window,
    grid,
    grid.getByRole("gridcell", { name: LET_THROUGH[0], exact: true }),
  );
});

/**
 * Out of room steps with the focus in the viewer's filter box, the groups
 * leave the bar one at a time, the tools first, and come back when the box
 * loses the focus. The count stays (ADR-0092). `comparison-filter.spec.ts` checks the
 * same, and Alt+F5 there (parity): a viewer's groups have no keys.
 */
test("out of room, the viewer's bar lets its groups go for the focused filter box, and the count stays", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  const count = grid.getByText(COUNT, { exact: true });
  await expect(count).toBeVisible();
  await filterBox.blur();

  await expectGroupsLeaveForBox(app, window, grid, filterBox, count);
  await expect(count).toBeVisible();
});

/**
 * The `?` is inside the filter box at its right edge, and the × comes in to its
 * left. The copy icon is inside the box too, by the `?` (ADR-0092). The count is
 * about the result, not the text, and stays after the box. `comparison-filter.spec.ts`
 * checks the `?` and × there (parity).
 */
test("the viewer's ? stays at the filter box's right edge while you type, and the × comes in to its left", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectHelpStaysAsClearComes(grid, filterBox, FILTER);

  await filterBox.press("Enter");
  await expectFiltered(grid);
  const field = (await drawnBox(filterBox).boundingBox())!;
  const copy = (await grid.getByRole("button", { name: /as Python$/ }).boundingBox())!;
  const mark = (await grid.getByRole("button", { name: "Filter syntax" }).boundingBox())!;
  const count = (await grid.getByText(COUNT, { exact: true }).boundingBox())!;
  expect(copy.x).toBeGreaterThan(field.x);
  expect(copy.x + copy.width).toBeLessThanOrEqual(mark.x);
  expect(count.x).toBeGreaterThanOrEqual(field.x + field.width);

  // The help card opens from the ? in the box, held by a click, and Esc closes
  // it and gives the focus back to the ?.
  const help = grid.getByRole("button", { name: "Filter syntax" });
  await help.click();
  await expect(grid.locator("#filterhelp")).toBeVisible();
  await expect(help).toHaveAttribute("aria-expanded", "true");
  await window.keyboard.press("Escape");
  await expect(grid.locator("#filterhelp")).toBeHidden();
  await expect(help).toBeFocused();
});

/**
 * A pasted line break is a space, and Enter runs the filter and adds no line:
 * the box's lines come only from wrapping. `comparison-filter.spec.ts` checks the same
 * (parity).
 */
test("a line break pasted into the viewer's filter box is a space, and Enter adds no line", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectPastedBreaksAreSpaces(filterBox, "[price]\r\n>\n\n3", FILTER);

  await expectFiltered(grid);
});

/**
 * Tab into the viewer's filter box puts the caret at the end of a long filter,
 * which the box cuts while it does not have the focus, and Ctrl+F selects all
 * of it. `comparison-filter.spec.ts` checks the same (parity).
 */
test("Tab into the viewer's filter box puts the caret at the end, and Ctrl+F selects all", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectTabToTheEnd(
    grid,
    filterBox,
    "zoë or renée or françois or [price] > 3 or [customer] contains acme or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains metals or [price] > 40 or [price] < 7 or [customer] contains tools or zelda",
    grid.getByText("Zoë", { exact: true }),
  );
});

/**
 * Without the focus, a filter that the viewer's filter box cuts with `…` shows
 * whole in a hover card; a filter the box shows whole has none, and nor does
 * the box with the focus. `comparison-filter.spec.ts` checks the same (parity).
 */
test("a hover card shows a filter that the viewer's filter box cuts, and only then", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectCutFilterCard(
    grid,
    filterBox,
    "zoë",
    "zoë or renée or françois or [price] > 3 or [customer] contains acme or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains metals or [price] > 40 or [price] < 7 or [customer] contains tools or zelda",
    grid.getByText("Zoë", { exact: true }),
  );
});

/**
 * While the viewer's filter box has the focus, all of its text is in view: it
 * wraps over the grid, up to six lines. Left, it is
 * one line again. `comparison-filter.spec.ts` checks the same (parity).
 */
test("the viewer's filter box shows all of its text while it has the focus", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await openOrders(window);

  await expectBoxShowsAllText(
    grid,
    filterBox,
    Array.from({ length: 160 }, (_, n) => `word${n}`).join(" "),
    grid.getByText("Zoë", { exact: true }),
  );
});

/**
 * A click after the text of a filter the viewer's box was left with puts the
 * caret at its end, and a recalled filter shows whole, the caret at its end.
 * `comparison-filter.spec.ts` checks the same (parity).
 */
test("a click after the viewer's filter puts the caret at the end, and a recalled filter shows whole", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectClickAfterTextToTheEnd(
    filterBox,
    "zoë or [price] > 3",
    grid.getByText("Zoë", { exact: true }),
  );
  await expectRecalledWhole(
    filterBox,
    Array.from({ length: 12 }, (_, n) => `w${n}`).join(" or "),
    FILTER,
  );
});

/**
 * In a wrapped filter, ↑ and ↓ move the caret between its lines, and step to
 * an older or a newer filter only on the first or the last line. A one-line
 * filter steps as before, and the `[` list keeps its own ↑ and ↓.
 * `comparison-filter.spec.ts` checks the same (parity).
 */
test("↑ and ↓ move between the lines of the viewer's filter box, and recall on its first and last line", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectArrowsMoveBetweenLines(
    grid,
    filterBox,
    "zoë",
    Array.from({ length: 100 }, (_, n) => `w${n}`).join(" or "),
    FILTER,
  );
});

/**
 * The `[` list, the `?` card and the error note open under the bottom of the
 * viewer's grown filter box: the box never covers them. `comparison-filter.spec.ts`
 * checks the same (parity).
 */
test("the [ list, the ? card and the error note stay under the viewer's grown filter box", async ({
  front,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectUnderGrownBox(
    grid,
    filterBox,
    Array.from({ length: 6 }, (_, n) => `word${n}`).join(" or "),
  );
});

test("the viewer's count is shown whole beside a filter that ran", async ({ window }) => {
  const { grid, filterBox } = await openOrders(window);

  await runFilter(filterBox, FILTER);
  await grid.getByText("Zoë", { exact: true }).click();

  const count = grid.getByText(COUNT, { exact: true });
  await expect(count).toBeVisible();
  const [drawn, needed] = await count.evaluate((said) => [said.clientWidth, said.scrollWidth]);
  expect(drawn).toBeGreaterThanOrEqual(needed);
  // Beside the box, on its line.
  const box = (await filterBox.boundingBox())!;
  const at = (await count.boundingBox())!;
  expect(at.x).toBeGreaterThanOrEqual(box.x + box.width);
  expect(Math.abs(at.y + at.height / 2 - (box.y + box.height / 2))).toBeLessThan(4);
});

/** *Clear Filter* from the key: the × without the mouse (`comparison-filter.spec.ts` checks it there, parity). */
test("Clear Filter in the viewer empties the box from the grid, the box and a bar control, and its cards say the key", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await expectClearFilterKey(window, grid, {
    filterBox,
    cell: grid.getByText("Zoë", { exact: true }),
    filter: FILTER,
    filtered: () => expectFiltered(grid),
    all: () => expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []),
  });
});

test("the viewer's filter box's clear button empties it and shows every row again", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const clear = grid.getByRole("button", { name: "Clear filter" });
  // Nothing to clear in an empty box, so no ×.
  await expect(clear).toBeHidden();
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);

  await clear.click();

  await expect(filterBox).toHaveValue("");
  // The caret stays in the box, to type the next filter.
  await expect(filterBox).toBeFocused();
  await expect(clear).toBeHidden();
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
  await expect(grid.getByText(COUNT, { exact: true })).toHaveCount(0);
});

test("the copy icon puts the file, and the filter on screen, on the clipboard as Python", async ({
  clipboard,
  front,
  app,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const copy = grid.getByRole("button", { name: /as Python$/ });
  await app.evaluate(({ clipboard }) => clipboard.clear());

  // It shows only while the box has the focus (ADR-0092).
  await expect(copy).toBeHidden();
  await filterBox.focus();
  // With no filter, it is named for the file, and its card says so, since the button is only an icon.
  await expect(copy).toHaveAccessibleName("Copy file as Python");
  await copy.hover();
  await expect(grid.getByRole("tooltip")).toContainText("Copy file as Python");

  // A press copies the scan of the file alone.
  await copy.click();
  await expect.poll(clipboard).toContain("pl.scan_parquet(");
  expect(await clipboard()).toContain("# orders.xlsx, as Captain Grid read it into its cache");
  expect(await clipboard()).not.toContain(".filter(");

  // With a filter, it is named for the filter, and copies the rows it lets through.
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);
  await expect(copy).toHaveAccessibleName("Copy filter as Python");
  // The icon does not move when the count shows, so the pointer leaves it and comes back.
  await filterBox.hover();
  await copy.hover();
  await expect(grid.getByRole("tooltip")).toContainText("Copy filter as Python");
  await copy.click();
  await expect.poll(clipboard).toContain(".filter(");
  expect(await clipboard()).toContain('"price"');
});

test("a filter that does not parse is refused, the grid keeps its rows, and its bar does not move", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  await runFilter(filterBox, FILTER);
  await expectFiltered(grid);

  await expectRefusedInPlace(grid, filterBox, "[price] >", "Nothing comes after “>”.");
  await expectFiltered(grid);
});

/**
 * When a filter leaves no row, a card over the pane names the filter and the
 * file, and the bar's status says the result, once. The card has no status role,
 * and hides the filter from a screen reader. *Clear filter* comes after the bar
 * and before the grid, acts as the × does, and puts the focus in the box. On the
 * Rows page only. `comparison-filter.spec.ts` checks the same (parity).
 */
test("a viewer's filter with no match shows the no-match card, and Clear filter takes it away", async ({
  window,
}) => {
  const { grid, filterBox, name } = await openOrders(window);
  const { status, said } = await listenToStatus(grid);
  await runFilter(filterBox, "no such word");

  const card = noMatchCard(grid);
  await expect(card).toContainText("No row matches no such word");
  await expect(card).toContainText(`Asked of ${name}.`);
  await expect(card.getByText("no such word")).toHaveAttribute("aria-hidden", "true");
  await expect(card).not.toHaveAttribute("role");
  await expectHeard(status, "No row matches the filter. 0 of 3 rows.");
  const result = (await said()).filter((text) => text.includes("No row matches"));
  expect(result).toHaveLength(1);

  await tabIntoGrid(window, grid, 0, { rows: false });

  await pickPage(window, grid, "Columns");
  await expect(card).toBeHidden();
  await pickPage(window, grid, "Rows");

  await card.getByRole("button", { name: "Clear filter" }).click();
  await expect(card).toHaveCount(0);
  await expect(filterBox).toBeFocused();
  await expect(filterBox).toHaveValue("");
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
});

/** A very long filter stops at 3 lines with `…`, and the button stays in view (parity). */
test("a viewer's no-match card cuts a long filter at 3 lines, and its button stays in view", async ({
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const long = Array.from({ length: 60 }, (_, at) => `word${at}`).join(" or ");
  await filterBox.fill(long);
  await filterBox.press("Enter");
  await expectLongFilterCut(noMatchCard(grid));
  await expect(filterBox).toHaveValue(long);
});

/** An empty file gets the same card, and `0 of 0 rows`. */
test("an empty file gets the no-match card and 0 of 0 rows", async ({ window }) => {
  const name = "nomatch-empty.csv";
  writeFileSync(join(WORKSPACE, name), "id,name\n");
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("grid", { name: `${name}, 0 rows, 2 columns` })).toBeVisible();
  await runFilter(grid.getByRole("textbox", { name: "Filter" }), "no such word");
  await expect(noMatchCard(grid)).toContainText(`Asked of ${name}.`);
  await expect(grid.getByText("0 of 0 rows", { exact: true })).toBeVisible();
});

/**
 * From 10,000 the filter's count is short, cut and never rounded up, and a
 * screen reader hears the exact numbers (ADR-0094, short counts).
 */
test("the viewer's filter count is short from 10,000, and exact to a screen reader", async ({
  window,
}) => {
  const name = "short-count.csv";
  writeFileSync(join(WORKSPACE, name), longCsv(12_345));
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByRole("grid", { name: `${name}, 12,345 rows, 2 columns` })).toBeVisible();

  await runFilter(grid.getByRole("textbox", { name: "Filter" }), "[id] <= 10268");

  const status = grid.locator(".filterbar").getByRole("status");
  await expectCountDrawn(status, "10.2K of 12.3K rows");
  await expect(status).toMatchAriaSnapshot("- status: 10,268 of 12,345 rows.");
});

/**
 * The empty filter box says the longest form of its words that fits whole, and
 * never a cut one: at 500px, where *Filter rows* does not fit, it says *Filter*
 * right after the tab opens, with no resize, and again after the focus leaves.
 * The side bar's width changes from run to run, and at 720px the tab can be
 * wide enough for *Filter rows*. It says *Filter rows* again when the tab
 * gets wider, and it gives the example again when the focus widens the box,
 * with no reload. Its accessible name stays *Filter* at each width.
 * `comparison-filter.spec.ts` checks the comparison's box (parity).
 */
test("the viewer's empty filter box never cuts its words, at a narrow tab and after a resize", async ({
  app,
  window,
}) => {
  await resize(app, window, 500);
  const { grid, filterBox } = await openOrders(window);
  await expect(filterBox).toHaveAttribute("placeholder", "Filter");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await filterBox.focus();
  await expect(filterBox).toHaveAttribute("placeholder", /^Filter rows(, as \[id\] > 10)?$/);
  await filterBox.blur();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter");
  await resize(app, window, 1000);
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await resize(app, window, ROOMY_BAR);
  await filterBox.focus();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows, as [id] > 10");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await resize(app, window, 720);
  await expect(filterBox).toHaveAttribute("placeholder", /^Filter rows(, as \[id\] > 10)?$/);
  await expect(grid.locator(".filterbox")).toBeVisible();
});
