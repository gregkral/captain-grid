/** The viewer's UI tests: the filter box, its matches, its count and the no-match card. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { placeGroupedPair } from "./files.ts";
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
  noMatchCard,
  WORKSPACE,
  listenToStatus,
  expectHeard,
  expectLongFilterCut,
  pickPage,
  expectCurrentMatch,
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
 * The chevrons step the active cell through the filter's matches (ADR-0113):
 * they show only after a run, Enter and Shift+Enter in the box step once the
 * text has run, F3 and Shift+F3 step from anywhere in the tab, each step is
 * said, and ⌄ goes off at the last match. `comparison-filter.spec.ts` holds
 * the same across the two panes (parity): each side asks its own host for the
 * next match.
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

/**
 * The viewer's filter bar over one open workbook, each old test a step. A step
 * leaves the bar at rest (`atRest`): no filter, every row, the focus off the box.
 * The one bar draws it on both sides, so only this side checks it (ADR-0117);
 * `comparison-filter.spec.ts` checks what differs (parity).
 */
async function atRest(grid: FrameLocator, filterBox: Locator): Promise<void> {
  if ((await filterBox.inputValue()) !== "") {
    await filterBox.selectText();
    await filterBox.press("Backspace");
  }
  await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
  await filterBox.blur();
}

/**
 * The filter box is in the bar, after the page switch, with the count after
 * it, and no filter row is under the bar (ADR-0092). The count says nothing
 * while no filter is on. The copy icon is inside the box by the `?`, and both
 * show only with the focus. The `[` list opens under the box, over the rows.
 * `comparison-filter.spec.ts` checks the comparison's box (parity).
 */
test("the viewer's filter box is in the bar, with no filter row, the copy icon in it and the count after it", async ({
  app,
  clipboard,
  front,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);

  await test.step("the viewer's filter box is in the bar, with no filter row, the copy icon in it and the count after it", async () => {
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

    await expectBoxInTheBar(grid, filterBox, "Filter rows, as [id] > 10", FILTER, true);
    await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();
    await expectInTheBar(grid, 280);
  });

  /**
   * With the focus, the viewer's filter box grows, the tools drop their words to
   * give it the room, and the count stays (ADR-0092). Esc and Tab give the words
   * back, a click on Go to column lands there, and text not run keeps the box
   * wide. `comparison-filter.spec.ts` checks the same (parity): the two bars
   * hold different groups.
   */
  await test.step("the viewer's filter box grows with the focus, the tools drop their words, and the count stays", async () => {
    await atRest(grid, filterBox);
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
   */
  await test.step("the viewer's filter bar holds when the focus leaves the tab", async () => {
    await atRest(grid, filterBox);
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
   * loses the focus. The count stays (ADR-0092). `comparison-filter.spec.ts`
   * checks the same, and Alt+F5 there (parity): a viewer's groups have no keys.
   */
  await test.step("out of room, the viewer's bar lets its groups go for the focused filter box, and the count stays", async () => {
    await atRest(grid, filterBox);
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
   * about the result, not the text, and stays after the box.
   */
  await test.step("the viewer's ? stays at the filter box's right edge while you type, and the × comes in to its left", async () => {
    await atRest(grid, filterBox);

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

  await test.step("the copy icon puts the file, and the filter on screen, on the clipboard as Python", async () => {
    await atRest(grid, filterBox);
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
});

/**
 * What the viewer's filter box does with its text, over one workbook: Tab and
 * Ctrl+F, a pasted break, the hover card, a click, the arrows, the cards under
 * the grown box, and, last, the window's width (a resize stays).
 */
test("Tab into the viewer's filter box puts the caret at the end, and Ctrl+F selects all", async ({
  app,
  front,
  window,
}) => {
  const { grid, filterBox } = await openOrders(window);
  const zoe = grid.getByText("Zoë", { exact: true });
  const long =
    "zoë or renée or françois or [price] > 3 or [customer] contains acme or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains metals or [price] > 40 or [price] < 7 or [customer] contains tools or zelda";

  /**
   * Tab into the viewer's filter box puts the caret at the end of a long filter,
   * which the box cuts while it does not have the focus, and Ctrl+F selects all
   * of it. `comparison-filter.spec.ts` checks the same (parity): the stop after
   * the box differs, a viewer's copy icon or the `?`.
   */
  await test.step("Tab into the viewer's filter box puts the caret at the end, and Ctrl+F selects all", async () => {
    await expectTabToTheEnd(filterBox, long, zoe);
  });

  /**
   * A pasted line break is a space, and Enter runs the filter and adds no line:
   * the box's lines come only from wrapping.
   */
  await test.step("a line break pasted into the viewer's filter box is a space, and Enter adds no line", async () => {
    await atRest(grid, filterBox);
    await expectPastedBreaksAreSpaces(filterBox, "[price]\r\n>\n\n3", FILTER);
    await expectFiltered(grid);
  });

  /**
   * Without the focus, a filter that the viewer's filter box cuts with `…` shows
   * whole in a hover card; a filter the box shows whole has none, and nor does
   * the box with the focus.
   */
  await test.step("a hover card shows a filter that the viewer's filter box cuts, and only then", async () => {
    await atRest(grid, filterBox);
    await expectCutFilterCard(grid, filterBox, "zoë", long, zoe);
  });

  /**
   * A click after the text of a filter the viewer's box was left with puts the
   * caret at its end, and a recalled filter shows whole, the caret at its end.
   */
  await test.step("a click after the viewer's filter puts the caret at the end, and a recalled filter shows whole", async () => {
    await atRest(grid, filterBox);
    await expectClickAfterTextToTheEnd(filterBox, "zoë or [price] > 3", zoe);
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
   */
  await test.step("↑ and ↓ move between the lines of the viewer's filter box, and recall on its first and last line", async () => {
    await atRest(grid, filterBox);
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
   * viewer's grown filter box: the box never covers them.
   */
  await test.step("the [ list, the ? card and the error note stay under the viewer's grown filter box", async () => {
    await atRest(grid, filterBox);
    await expectUnderGrownBox(
      grid,
      filterBox,
      Array.from({ length: 6 }, (_, n) => `word${n}`).join(" or "),
    );
  });

  /**
   * While the viewer's filter box has the focus, all of its text is in view: it
   * wraps over the grid, up to six lines. Left, it is one line again. The tab
   * is made wide (a resize stays), so this step is the last.
   */
  await test.step("the viewer's filter box shows all of its text while it has the focus", async () => {
    await atRest(grid, filterBox);
    await resize(app, window, ROOMY_BAR);
    await expectBoxShowsAllText(
      grid,
      filterBox,
      Array.from({ length: 160 }, (_, n) => `word${n}`).join(" "),
      zoe,
    );
  });
});

/**
 * The viewer's rows and its filter's answers over one workbook: emptying, the
 * ×, Clear Filter, a filter that does not parse, the no-match card, a column
 * hidden by hand, and, last, the window's width (a resize stays).
 */
test("emptying the viewer's filter shows every row again", async ({ app, window }) => {
  const { grid, filterBox, name } = await openOrders(window);

  await test.step("emptying the viewer's filter shows every row again", async () => {
    await runFilter(filterBox, FILTER);
    await expectFiltered(grid);

    // Emptied, with no Enter: an empty bar can only mean every row.
    await filterBox.selectText();
    await filterBox.press("Backspace");

    // All 3 rows, and no count: with no filter, there is nothing to count against.
    await expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []);
    await expect(grid.getByText(COUNT, { exact: true })).toHaveCount(0);
  });

  await test.step("the viewer's filter box's clear button empties it and shows every row again", async () => {
    await atRest(grid, filterBox);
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

  /** *Clear Filter* from the key: the × without the mouse. */
  await test.step("Clear Filter in the viewer empties the box from the grid, the box and a bar control, and its cards say the key", async () => {
    await atRest(grid, filterBox);
    await expectClearFilterKey(window, grid, {
      filterBox,
      cell: grid.getByText("Zoë", { exact: true }),
      filter: FILTER,
      filtered: () => expectFiltered(grid),
      all: () => expectRows(grid, [...LET_THROUGH, ...HELD_BACK], []),
    });
  });

  await test.step("a filter that does not parse is refused, the grid keeps its rows, and its bar does not move", async () => {
    await atRest(grid, filterBox);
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
   * Rows page only.
   */
  await test.step("a viewer's filter with no match shows the no-match card, and Clear filter takes it away", async () => {
    await atRest(grid, filterBox);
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

  /** A very long filter stops at 3 lines with `…`, and the button stays in view. */
  await test.step("a viewer's no-match card cuts a long filter at 3 lines, and its button stays in view", async () => {
    await atRest(grid, filterBox);
    const long = Array.from({ length: 60 }, (_, at) => `word${at}`).join(" or ");
    await filterBox.fill(long);
    await filterBox.press("Enter");
    await expectLongFilterCut(noMatchCard(grid));
    await expect(filterBox).toHaveValue(long);
  });

  /**
   * A viewer has no quiet columns, so the one rule of ADR-0062 it holds is that a
   * column the user hid by hand stays hidden, though the filter matched in it.
   * The column is shown again at the end of the step.
   */
  await test.step("the viewer's filter leaves a column hidden by hand hidden, though it matched there", async () => {
    await atRest(grid, filterBox);
    const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
    await customer.getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
    await expect(customer).toHaveCount(0);

    await runFilter(filterBox, "zoë");

    await expect(grid.getByText("1 of 3 rows", { exact: true })).toBeVisible();
    await expect(customer).toHaveCount(0);
    // It is in the bar's tools.
    const columns = grid.getByRole("group", { name: "Tools" });
    const show = columns.getByRole("button", { name: "Show 1 hidden column" });
    await expect(show).toBeVisible();
    await show.click();
    await expect(customer).toHaveCount(1);
  });

  /**
   * The empty filter box says the longest form of its words that fits whole, and
   * never a cut one: at 500px, where *Filter rows* does not fit, it says *Filter*
   * right after a resize, and again after the focus leaves.
   * The side bar's width changes from run to run, and at 720px the tab can be
   * wide enough for *Filter rows*. It says *Filter rows* again when the tab
   * gets wider, and it gives the example again when the focus widens the box,
   * with no reload. Its accessible name stays *Filter* at each width. The
   * window's width stays, so this step is the last.
   */
  await test.step("the viewer's empty filter box never cuts its words, at a narrow tab and after a resize", async () => {
    await atRest(grid, filterBox);
    await resize(app, window, 500);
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
