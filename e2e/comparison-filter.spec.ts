/** The comparison's UI tests: the filter box, its matches, its count and the no-match card. */
import { copyFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Locator } from "@playwright/test";
import { placeTallWidePair, placeGroupedPair, longCsv } from "./files.ts";
import {
  tabIntoGrid,
  barStageOf,
  expectHelpStaysAsClearComes,
  expectClearFilterKey,
  expectPastedBreaksAreSpaces,
  expectTabToTheEnd,
  expectCutFilterCard,
  expectBoxShowsAllText,
  expectClickAfterTextToTheEnd,
  expectRecalledWhole,
  expectArrowsMoveBetweenLines,
  expectBoxInTheBar,
  expectBoxGrowsWithFocus,
  expectBarHoldsWhenFocusLeaves,
  expectGroupsLeaveForBox,
  expectListUnderBox,
  expectUnderGrownBox,
  counted,
  expect,
  expectRefusedInPlace,
  pointSide,
  resize,
  ROOMY_BAR,
  expectCountDrawn,
  noMatchCard,
  runCommand,
  statusTab,
  viewLit,
  standsAside,
  test,
  WORKSPACE,
  pickPage,
  expectHeard,
  fieldWidth,
  narrowTo,
  statusWidth,
  expectLongFilterCut,
  listenToStatus,
  expectCurrentMatch,
  expectStepBelowWrappedBox,
} from "./vscode.ts";
import {
  COUNTS,
  DIFFERENCES,
  FIRST,
  swapSides,
  COMPARISON_FILTER,
  compareFiltered,
  expectComparisonFiltered,
  onePriceChanged,
  hideQuiet,
  SCROLLS,
  runs,
  compareFiles,
  header,
  press,
  landedOn,
} from "./comparison-shared.ts";

/**
 * A search term without groups finds a grouped number on each side, and the
 * mark covers the digits it matched and the comma between them (ADR-0106).
 * `viewer-filter.spec.ts` holds the same in the viewer (parity).
 */
test("a comparison's filter finds a grouped number without its groups and marks across the comma in both panes", async ({
  window,
}) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("897987");
  await filterBox.press("Enter");
  for (const side of ["left", "right"]) {
    const cell = grid.locator(`.pane.${side} .row .cell`).filter({ hasText: "897,987,987" });
    await expect(cell.locator("mark.matched")).toHaveText("897,987");
  }
});

test("a comparison's filter shows the rows either file lets through, each with its partner", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  const tabs = [statusTab(grid, "All"), statusTab(grid, "Differences")];
  for (const each of tabs) {
    await expect(each).not.toHaveAttribute("aria-disabled");
  }

  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");

  await expectComparisonFiltered(grid);
  // The switch stands aside while the filter shows every row it lets through:
  // no tab is said to be pressed. It keeps its view, which shows again below.
  await standsAside(grid);
  // No Copy as Python in a comparison: its rows are pairs.
  await expect(grid.getByRole("button", { name: /as Python$/ })).toHaveCount(0);
  // The summary is still the whole comparison's.
  await counted(grid, COUNTS);

  // Emptied, with no Enter: back on the differences, as the switch was.
  await filterBox.selectText();
  await filterBox.press("Backspace");

  for (const each of tabs) {
    await expect(each).not.toHaveAttribute("aria-disabled");
  }
  await viewLit(grid, "Differences");
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(0);
  await expect(
    runs(grid).getByRole("button", { name: "2 unchanged rows", exact: true, expanded: false }),
  ).toHaveCount(2);
});

/**
 * A comparison's bar says how many rows a filter shows, at each filter, with
 * the viewer's wording (ADR-0062, a comparison counts its filter's rows). The
 * pair has 10 aligned rows (`COUNTS`), nine of them with an id that holds `a-1`.
 * That second number stays the same whatever a status switch or a column
 * filter leaves out. `viewer-filter.spec.ts` checks the viewer's count (parity).
 */
test("a comparison's bar counts the rows a filter shows, of all the aligned rows", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await compareFiltered(window);
  const { status, said, drawn } = await listenToStatus(grid);

  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);
  // The box with the focus takes the count's room, even in a roomy bar.
  await filterBox.blur();
  await expectCountDrawn(status, "2 of 10 rows");
  await expectHeard(status, "2 of 10 rows.");
  // The running text reached the page before the count, a screen reader, and the eye.
  expect(await said()).toContain("Filtering… Esc stops it.");
  expect((await drawn()).some((text) => text.startsWith("Filtering…"))).toBe(true);

  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expectHeard(status, "No row matches the filter. 0 of 10 rows.");
  await filterBox.blur();
  await expectCountDrawn(status, "0 of 10 rows");
  await expectHeard(status, "No row matches the filter. 0 of 10 rows.");

  await filterBox.selectText();
  await filterBox.press("Backspace");
  await expect(status).toHaveText("");

  // Under Differences, which leaves rows out, the second number is the same.
  await viewLit(grid, "Differences");
  await filterBox.fill("a-1");
  await filterBox.press("Enter");
  await expectHeard(status, "9 of 10 rows.");

  // And under a column filter, which leaves out all but one row.
  const count = grid.locator(".differing.changed").first();
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await expectHeard(status, "1 of 10 rows.");
  await count.click();
  await expectHeard(status, "9 of 10 rows.");
});

/**
 * When a filter leaves no row, a card over both panes names the filter and both
 * files, and the bar's status says the result, once. The card has no status role,
 * and hides the filter from a screen reader. *Clear filter* comes after the bar
 * and before the grid, acts as the × does, and puts the focus in the box.
 * `viewer-filter.spec.ts` checks the same (parity).
 */
test("a comparison's filter with no match shows the no-match card, and Clear filter takes it away", async ({
  window,
}) => {
  const { grid, filterBox, left, right } = await compareFiltered(window);
  const { status, said } = await listenToStatus(grid);
  await filterBox.fill("no such word");
  await filterBox.press("Enter");

  const card = noMatchCard(grid);
  await expect(card).toContainText("No row matches no such word");
  await expect(card).toContainText(
    `Asked of both files: ${basename(left)} and ${basename(right)}.`,
  );
  await expect(card.getByText("no such word")).toHaveAttribute("aria-hidden", "true");
  await expect(card).not.toHaveAttribute("role");
  await expectHeard(status, "No row matches the filter. 0 of 10 rows.");
  const result = (await said()).filter((text) => text.includes("No row matches"));
  expect(result).toHaveLength(1);

  await tabIntoGrid(window, grid, 0, { rows: false });

  await card.getByRole("button", { name: "Clear filter" }).click();
  await expect(card).toHaveCount(0);
  await expect(filterBox).toBeFocused();
  await expect(filterBox).toHaveValue("");
  await expect(status).toHaveText("");
});

/**
 * The old card stays until the next answer comes, so the panes do not flash, and
 * goes when a filter finds rows. It is on the Rows page only.
 */
test("the no-match card stays until the answer comes, goes with rows, and is on the Rows page only", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  const card = noMatchCard(grid);
  await expect(card).toContainText("no such word");

  const removed = grid.locator(".middle").evaluate((middle) => {
    const gone = { times: 0 };
    new MutationObserver((changes) => {
      gone.times += changes.flatMap((each) => Array.from(each.removedNodes)).length;
    }).observe(middle, { childList: true });
    Object.assign(middle, { gone });
  });
  await removed;
  await filterBox.fill("nothing at all");
  await filterBox.press("Enter");
  await expect(card).toContainText("nothing at all");
  const times = await grid
    .locator(".middle")
    .evaluate((middle) => (middle as unknown as { gone: { times: number } }).gone.times);
  expect(times).toBe(0);

  await pickPage(window, grid, "Columns");
  await expect(card).toBeHidden();
  await pickPage(window, grid, "Rows");
  await expect(card).toBeVisible();

  await filterBox.fill(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);
  await expect(card).toHaveCount(0);
});

/**
 * A very long filter stops at 3 lines with `…`, and the button stays in view.
 * The whole filter stays in the box. `viewer-filter.spec.ts` checks the same (parity).
 */
test("a comparison's no-match card cuts a long filter at 3 lines, and its button stays in view", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  const long = Array.from({ length: 60 }, (_, at) => `word${at}`).join(" or ");
  await filterBox.fill(long);
  await filterBox.press("Enter");
  await expectLongFilterCut(noMatchCard(grid));
  await expect(filterBox).toHaveValue(long);
});

/**
 * Part of the filter was not asked of a file (ADR-0062): the card does not say
 * that both files were asked, and the hint under the box still names each
 * condition left out.
 */
test("the no-match card says which file was not asked all of the filter", async ({ window }) => {
  const left = join(WORKSPACE, "nomatch-part-left.csv");
  const right = join(WORKSPACE, "nomatch-part-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,channel\n1,ann,web\n2,bob,mail\n");
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const card = noMatchCard(grid);

  const asked = async (filter: string, line: string, hint: string): Promise<void> => {
    await filterBox.fill(filter);
    await filterBox.press("Enter");
    await expect(card).toContainText(line);
    await expect(grid.getByText(hint, { exact: true })).toBeVisible();
  };

  await asked(
    "[channel] = none",
    "Not all of it was asked of the left file.",
    "Not asked of the left file: [channel] = none.",
  );
  await asked(
    "[region] = none",
    "Not all of it was asked of the right file.",
    "Not asked of the right file: [region] = none.",
  );
  await asked(
    "[region] = none and [channel] = none",
    "Not all of it was asked of each file.",
    "Not asked of the left file: [channel] = none. Not asked of the right file: [region] = none.",
  );
  // The hint keeps its place with the focus gone from the box.
  await card.getByRole("button", { name: "Clear filter" }).focus();
  await expect(grid.locator("#filternote")).toContainText("Not asked of the right file");

  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expect(card).toContainText(
    `Asked of both files: ${basename(left)} and ${basename(right)}.`,
  );
});

/**
 * A long hint for two files uses the room to the tab's edge and stays on one
 * line where the tab has the room, so it does not cover the column names.
 */
test("a long hint of what was left out stays on one line, over no column name", async ({
  window,
}) => {
  const left = join(WORKSPACE, "nomatch-hint-left.csv");
  const right = join(WORKSPACE, "nomatch-hint-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,channel\n1,ann,web\n2,bob,mail\n");
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.fill("[region] = northern-europe and [channel] = web-and-telephone-orders");
  await filterBox.press("Enter");

  const note = grid.locator("#filternote");
  await expect(note).toContainText("Not asked of the right file");
  await note.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const lines = await note.evaluate((node) => {
    const style = getComputedStyle(node);
    const edges = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    return (node.clientHeight - edges) / parseFloat(style.fontSize);
  });
  expect(lines).toBeLessThan(1.5);
  await expect(note).toBeInViewport({ ratio: 1 });
  const under = (await note.boundingBox())!;
  const name = (await grid.getByTestId("column-header").first().boundingBox())!;
  expect(under.y + under.height).toBeLessThanOrEqual(name.y + 1);
});

/**
 * For each time a run said *Filtering…* in the tab since the listen
 * (`listenToStatus`), whether it was drawn off the bar's line, after the box.
 */
async function runsOffLine(listen: {
  drawn: () => Promise<string[]>;
  offLine: () => Promise<boolean[]>;
}): Promise<boolean[]> {
  const drawn = await listen.drawn();
  const offLine = await listen.offLine();
  return offLine.filter((_, at) => drawn[at]!.startsWith("Filtering…"));
}

/**
 * Before `countout`, a run draws its text in the count's room, as a viewer
 * does: the whole sentence at `full`, and *Filtering…* alone from `fraction`
 * on. At `countout` and after, the count is out of the bar, so *Filtering…*
 * is drawn after the box, off the bar's line, and takes no room from it. The
 * status says the whole sentence at every step (ADR-0062).
 */
test("the bar draws Filtering… off its line only where the count has left it", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await compareFiltered(window);
  // A filter on keeps the count's room, so each step below is the one a run is drawn at.
  await filterBox.fill(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectHeard(grid.locator(".filterbar").getByRole("status"), "2 of 10 rows.");
  // Text not run keeps the box at its focus width, so the step stays as it is when Enter runs it.
  await filterBox.fill("a-1");
  const width = await narrowTo(app, window, grid, "goto", ROOMY_BAR);
  let listen = await listenToStatus(grid);
  await filterBox.press("Enter");
  await expectHeard(listen.status, "9 of 10 rows.");
  expect(await listen.said()).toContain("Filtering… Esc stops it.");
  expect(await runsOffLine(listen)).toEqual([false]);
  // In the count's room, *Filtering…* alone: the rest of the sentence is said, not drawn.
  const runs = (await listen.drawn()).filter((text) => text.startsWith("Filtering…"));
  expect(runs.length).toBeGreaterThan(0);
  expect(new Set(runs)).toEqual(new Set(["Filtering…"]));
  await expectCountDrawn(listen.status, "9/10");

  await filterBox.fill(COMPARISON_FILTER);
  await narrowTo(app, window, grid, "countout", width);
  const box = await fieldWidth(grid);
  listen = await listenToStatus(grid);
  await filterBox.press("Enter");
  await expectHeard(listen.status, "2 of 10 rows.");
  expect(await listen.said()).toContain("Filtering… Esc stops it.");
  expect(await runsOffLine(listen)).toEqual([true]);
  expect(await statusWidth(listen.status)).toBe(1);
  expect(await fieldWidth(grid)).toBe(box);
});

/**
 * The note under the box keeps the `--left` measured when it was said. The
 * count is at the right of the box, so its going does not move the box, and a
 * hint said before or at the `countout` step ends inside the tab.
 */
test("a long hint ends inside the tab while the count is out of the bar", async ({
  app,
  window,
}) => {
  const left = join(WORKSPACE, "narrow-hint-left.csv");
  const right = join(WORKSPACE, "narrow-hint-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,channel\n1,ann,web\n2,bob,mail\n");
  await resize(app, window, ROOMY_BAR);
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.fill("[region] = north and [channel] = web");
  await filterBox.press("Enter");
  const note = grid.locator("#filternote");
  await expect(note).toContainText("Not asked of the right file");
  await filterBox.blur();
  await narrowTo(app, window, grid, "countout", ROOMY_BAR);
  await expect(note).toBeInViewport({ ratio: 1 });

  // Said again with the focus in the box, where the bar is at a later step.
  await filterBox.fill("[region] = northern-europe and [channel] = web-and-telephone-orders");
  await filterBox.press("Enter");
  await expect(note).toContainText("northern-europe");
  await filterBox.blur();
  await expect.poll(() => barStageOf(grid)).toBe("countout");
  await expect(note).toBeInViewport({ ratio: 1 });
});

/**
 * With a column count pressed, the column filter can be why no row is left, so
 * the card says it is on. *Clear filter* does only what it says: the count stays
 * pressed, and shows its rows.
 */
test("the no-match card says that the column filter is on, and Clear filter leaves it on", async ({
  window,
}) => {
  const left = join(WORKSPACE, "nomatch-column-left.csv");
  const right = join(WORKSPACE, "nomatch-column-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "id,name\n1,ann\n2,rob\n");
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const card = noMatchCard(grid);
  const count = grid.locator(".differing.changed").first();

  await filterBox.fill("ann");
  await filterBox.press("Enter");
  await expect(grid.getByRole("gridcell", { name: "ann", exact: true })).toHaveCount(2);
  await expect(card).toHaveCount(0);

  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await expect(card).toContainText("With the column filter on.");
  await expect(card).toContainText("Asked of both files");

  await card.getByRole("button", { name: "Clear filter" }).click();
  await expect(card).toHaveCount(0);
  await expect(filterBox).toHaveValue("");
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await expect(grid.getByRole("gridcell", { name: "rob", exact: true })).toHaveCount(1);
  await expect(grid.getByRole("gridcell", { name: "ann", exact: true })).toHaveCount(0);

  // With no column filter on, the card has no such line.
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "false");
  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expect(card).toContainText("no such word");
  await expect(card).not.toContainText("column filter");
});

/** The identical-files card and the no-match card never show together. */
test("two identical files show one card under a filter with no match", async ({ window }) => {
  const left = join(WORKSPACE, "nomatch-identical-left.csv");
  const right = join(WORKSPACE, "nomatch-identical-right.csv");
  writeFileSync(left, "id,name\n1,a\n2,b\n");
  writeFileSync(right, "id,name\n1,a\n2,b\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.locator(".samecard")).toHaveCount(1);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.fill("no such word");
  await filterBox.press("Enter");
  await expect(noMatchCard(grid)).toBeVisible();
  await expect(grid.locator(".samecard")).toHaveCount(1);

  await noMatchCard(grid).getByRole("button", { name: "Clear filter" }).click();
  await expect(noMatchCard(grid)).toHaveCount(0);
  await expect(grid.locator(".samecard")).toHaveCount(1);
});

/**
 * From 10,000 a comparison's count is short, as the status switch's is, and a
 * screen reader hears the exact numbers. `viewer-filter.spec.ts` checks the same.
 */
test("a comparison's filter count is short from 10,000, and exact to a screen reader", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const left = "short-count-left.csv";
  const right = "short-count-right.csv";
  writeFileSync(
    join(WORKSPACE, left),
    longCsv(12_345, () => "x"),
  );
  writeFileSync(
    join(WORKSPACE, right),
    longCsv(12_345, (id) => (id <= 2 ? "y" : "x")),
  );
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  await expect(statusTab(grid, "All")).toHaveAccessibleName("All 12,345 rows");
  await expect(statusTab(grid, "All")).toHaveText("All12.3K");

  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.fill("[id] <= 10268");
  await filterBox.press("Enter");

  const status = grid.locator(".filterbar").getByRole("status");
  await filterBox.blur();
  await expectCountDrawn(status, "10.2K of 12.3K rows");
  await expect(status).toMatchAriaSnapshot("- status: 10,268 of 12,345 rows.");
});

/**
 * The filter box is in the bar, after the status switches and the arrows, and
 * no filter row is under the bar (ADR-0092). It has no copy icon, and its
 * status says nothing until a filter runs. With the focus, its placeholder says
 * that it filters both files. The `[` list opens under the box, over the
 * rows. `viewer-filter.spec.ts` checks the viewer's box (parity).
 */
test("a comparison's filter box is in the bar, with no filter row, the box alone", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await expect(grid.locator(".filterline")).toHaveCount(0);
  await expect(grid.locator(".filterbar").getByRole("status")).toHaveText("");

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
    "Filter rows in both files, as [qty] > 10",
    COMPARISON_FILTER,
    false,
  );
  await expectComparisonFiltered(grid);
});

/**
 * With the focus, a comparison's filter box grows, the tools drop their words
 * to give it the room, and the status switch stays (ADR-0092), as in the
 * viewer (parity, `viewer-filter.spec.ts`).
 */
test("a comparison's filter box grows with the focus, the tools drop their words, and the status switch stays", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectBoxGrowsWithFocus(
    app,
    window,
    grid,
    filterBox,
    grid.locator(".bar .statusswitch"),
    "",
  );
  await counted(grid, COUNTS);
});

/**
 * A focus that leaves a comparison's tab, to VS Code's tab strip or to the
 * Explorer, changes nothing in the filter bar; a click on a cell back in the
 * tab gives the room back, and the `[` picklist closes as the focus leaves.
 * The filter is `COMPARISON_FILTER` eight times, so that it wraps in the
 * focused box. The same as in the viewer (parity, `viewer-filter.spec.ts`).
 */
test("a comparison's filter bar holds when the focus leaves the tab", async ({ window }) => {
  const { grid, filterBox } = await compareFiltered(window);
  await filterBox.fill(Array(8).fill(COMPARISON_FILTER).join(" or "));
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);

  await expectBarHoldsWhenFocusLeaves(
    window,
    grid,
    grid.getByRole("gridcell", { name: "Acme Metals", exact: true }).first(),
  );
});

/**
 * Out of room steps with the focus in a comparison's filter box, the groups
 * leave the bar one at a time, the arrows first, and come back when the box
 * loses the focus. The status switch stays, and Alt+F5 still walks the
 * differences while the arrows are out (ADR-0092), as in the viewer (parity,
 * `viewer-filter.spec.ts`).
 */
test("out of room, a comparison's bar lets its groups go for the focused filter box, and Alt+F5 still works", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectGroupsLeaveForBox(
    app,
    window,
    grid,
    filterBox,
    grid.locator(".bar .statusswitch"),
    async () => {
      await press(window, "Alt+F5");
      await landedOn(grid, DIFFERENCES[FIRST]);
    },
  );
  await counted(grid, COUNTS);
});

/** *Clear Filter* from the key: the × without the mouse (`viewer-filter.spec.ts` checks it there, parity). */
test("Clear Filter in a comparison empties the box from the grid, the box and a bar control, and its cards say the key", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectClearFilterKey(window, grid, {
    filterBox,
    cell: grid.getByText("A-1004", { exact: true }).first(),
    filter: COMPARISON_FILTER,
    filtered: () => expectComparisonFiltered(grid),
    all: () => expect(grid.getByText("A-1003", { exact: true }).first()).toBeVisible(),
  });
});

/**
 * The `?` is inside the filter box at its right edge, and the × comes in to its
 * left, as in the viewer (parity, `viewer-filter.spec.ts`).
 */
test("a comparison's ? stays at the filter box's right edge while you type, and the × comes in to its left", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectHelpStaysAsClearComes(grid, filterBox, COMPARISON_FILTER);
});

/**
 * A pasted line break is a space, and Enter runs the filter and adds no line,
 * as in the viewer (parity, `viewer-filter.spec.ts`).
 */
test("a line break pasted into a comparison's filter box is a space, and Enter adds no line", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectPastedBreaksAreSpaces(filterBox, "acme\r\nor\n\n47.5", COMPARISON_FILTER);

  await expectComparisonFiltered(grid);
});

/**
 * Tab into a comparison's filter box puts the caret at the end of a long
 * filter, which the box cuts while it does not have the focus, and Ctrl+F
 * selects all of it, as in the viewer (parity, `viewer-filter.spec.ts`).
 */
test("Tab into a comparison's filter box puts the caret at the end, and Ctrl+F selects all", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectTabToTheEnd(
    grid,
    filterBox,
    "acme or 47.5 or [customer] contains metals or [price] > 3 or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains tools or [price] > 40 or [price] < 7 or zoë or renée or françois or zelda",
    grid.getByText("A-1004", { exact: true }).first(),
  );
});

/**
 * Without the focus, a filter that a comparison's filter box cuts with `…`
 * shows whole in a hover card; a filter the box shows whole has none, and nor
 * does the box with the focus, as in the viewer (parity, `viewer-filter.spec.ts`).
 */
test("a hover card shows a filter that a comparison's filter box cuts, and only then", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectCutFilterCard(
    grid,
    filterBox,
    "acme",
    "acme or 47.5 or [customer] contains metals or [price] > 3 or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains tools or [price] > 40 or [price] < 7 or zoë or renée or françois or zelda",
    grid.getByText("A-1004", { exact: true }).first(),
  );
});

/**
 * While a comparison's filter box has the focus, all of its text is in view,
 * as in the viewer (parity, `viewer-filter.spec.ts`).
 */
test("a comparison's filter box shows all of its text while it has the focus", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await compareFiltered(window);

  await expectBoxShowsAllText(
    grid,
    filterBox,
    Array.from({ length: 160 }, (_, n) => `word${n}`).join(" "),
    grid.getByText("A-1004", { exact: true }).first(),
  );
});

/**
 * A click after the text puts the caret at its end, and a recalled filter
 * shows whole, as in the viewer (parity, `viewer-filter.spec.ts`).
 */
test("a click after a comparison's filter puts the caret at the end, and a recalled filter shows whole", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectClickAfterTextToTheEnd(
    filterBox,
    COMPARISON_FILTER,
    grid.getByText("A-1004", { exact: true }).first(),
  );
  await expectRecalledWhole(
    filterBox,
    Array.from({ length: 12 }, (_, n) => `w${n}`).join(" or "),
    COMPARISON_FILTER,
  );
});

/**
 * In a wrapped filter, ↑ and ↓ move the caret between its lines, and step to
 * an older or a newer filter only on the first or the last line. A one-line
 * filter steps as before, and the `[` list keeps its own ↑ and ↓. This is
 * the same as in the viewer (parity, `viewer-filter.spec.ts`).
 */
test("↑ and ↓ move between the lines of a comparison's filter box, and recall on its first and last line", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectArrowsMoveBetweenLines(
    grid,
    filterBox,
    "acme",
    Array.from({ length: 100 }, (_, n) => `w${n}`).join(" or "),
    COMPARISON_FILTER,
  );
});

/**
 * The `[` list, the `?` card and the error note open under the bottom of a
 * comparison's grown filter box, as in the viewer (parity, `viewer-filter.spec.ts`).
 */
test("the [ list, the ? card and the error note stay under a comparison's grown filter box", async ({
  front,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectUnderGrownBox(
    grid,
    filterBox,
    Array.from({ length: 6 }, (_, n) => `word${n}`).join(" or "),
  );
});

test("a comparison's filter lights the side that matched and not its partner", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  // Both files have A-1004, but only the right one's price is 47.5: the right
  // row passes and the left one does not, though it holds `a-1004` too.
  await filterBox.pressSequentially("a-1004 and 47.5");
  await filterBox.press("Enter");

  const cell = (side: string, text: string): Locator =>
    grid.locator(`.pane.${side} .row .cell`).filter({ hasText: text });
  await expect(cell("right", "A-1004").locator("mark.matched")).toHaveText("A-1004");
  await expect(cell("right", "47.5").locator("mark.matched")).toHaveText("47.5");
  await expect(cell("left", "A-1004")).toHaveCount(1);
  await expect(cell("left", "A-1004").locator("mark.matched")).toHaveCount(0);
});

/**
 * The matches in the active cell are the current match (ADR-0113), in the pane
 * the cell is in. `viewer-filter.spec.ts` holds the same in the viewer (parity).
 */
test("a comparison draws the matches in the active cell as the current match, in either pane", async ({
  window,
}) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await filterBox.pressSequentially("5");
  await filterBox.press("Enter");
  for (const [side, name] of [
    ["left", "Left"],
    ["right", "Right"],
  ]) {
    const cells = grid.locator(`.pane.${side} .row .cell`);
    const first = cells.filter({ hasText: /^5\.6$/ }).locator("mark.matched");
    const second = cells.filter({ hasText: /^1,234,567$/ }).locator("mark.matched");
    await cells.filter({ hasText: /^5\.6$/ }).click();
    await expectCurrentMatch(first, second, true);
    await grid.getByRole("grid", { name: new RegExp(`^${name}: `) }).press("ArrowLeft");
    await expectCurrentMatch(first, second, false);
  }
});

/**
 * The chevrons step the active cell through the filter's matches (ADR-0113),
 * across a row from the left pane to the right, then down. `viewer-filter.spec.ts`
 * holds the same in the viewer (parity).
 */
test("a comparison steps through the filter's matches with the chevrons, F3 and Enter, left pane first", async ({
  window,
}) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const next = grid.getByRole("button", { name: "Next match" });
  const previous = grid.getByRole("button", { name: "Previous match" });
  const said = grid.getByTestId("difference-said");
  await filterBox.pressSequentially("5");
  await expect(next).toBeHidden();
  await filterBox.press("Enter");
  await expect(next).toBeVisible();
  const lit = (side: string, value: RegExp) =>
    grid.locator(`.pane.${side} .row .cell`).filter({ hasText: value }).locator("mark.matched");
  const stops = [
    lit("left", /^5\.6$/),
    lit("right", /^5\.6$/),
    lit("left", /^1,234,567$/),
    lit("right", /^1,234,567$/),
  ];
  await expectCurrentMatch(stops[0], stops[3], false);
  await filterBox.press("Enter");
  await expectCurrentMatch(stops[0], stops[3], true);
  await expect(said).toHaveText("Row 2 left, price, 5.6");
  await window.keyboard.press("F3");
  await expectCurrentMatch(stops[1], stops[0], true);
  await expect(said).toHaveText("Row 2 right, price, 5.6");
  await window.keyboard.press("F3");
  await expectCurrentMatch(stops[2], stops[1], true);
  await next.click();
  await expectCurrentMatch(stops[3], stops[2], true);
  await expect(next).toBeDisabled();
  await filterBox.press("Shift+Enter");
  await expectCurrentMatch(stops[2], stops[3], true);
  await window.keyboard.press("Shift+F3");
  await expectCurrentMatch(stops[1], stops[2], true);
  await expect(next).toBeEnabled();
  await previous.click();
  await expectCurrentMatch(stops[0], stops[1], true);
  await expect(previous).toBeDisabled();
});

/** A filter that lights no cell has no chevrons, and F3 does nothing (ADR-0113). */
test("a comparison shows no chevrons for a filter that lights no cell", async ({ window }) => {
  const { left, right } = await placeGroupedPair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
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
 * line (ADR-0113). The step goes from the right pane to the left pane of the
 * next row. `viewer-filter.spec.ts` holds the same (parity).
 */
test("a comparison steps to a match under a wrapped filter box", async ({ window }) => {
  const { left, right } = await placeTallWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const cell = (side: string, name: string) =>
    grid.locator(`.pane.${side}`).getByRole("gridcell", { name, exact: true });
  await expect(cell("left", "c01 r0")).toBeVisible();
  await expectStepBelowWrappedBox(
    grid,
    cell("left", "c01 r0"),
    cell("right", "c01 r29"),
    cell("left", "c01 r30"),
  );
});

/**
 * `onePriceChanged` has three quiet columns, customer, ship_date and status,
 * hidden here by the button. `harrow` is only in a customer, Harrow Textiles,
 * and the condition names status, so both come back while the filter is in
 * force (ADR-0062); ship_date stays hidden, and the button counts it alone.
 */
test("a comparison's filter shows the quiet columns it matched in or names, until it is emptied", async ({
  app,
  window,
}) => {
  await resize(app, window, SCROLLS);
  const grid = await onePriceChanged(window, "quiet-filter");
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await hideQuiet(grid, 3);
  for (const quiet of ["customer", "ship_date", "status"]) {
    await expect(header(grid, quiet)).toHaveCount(0);
  }

  await filterBox.pressSequentially("harrow or [status] = cancelled");
  await filterBox.press("Enter");
  // The filter box keeps its focus width while it has the focus, and the Tools
  // group can leave the bar at `SCROLLS` (ADR-0092): the grid takes the focus back.
  const leftGrid = grid.getByRole("grid", { name: /^Left: / });
  await leftGrid.focus();

  await expect(grid.getByRole("button", { name: "Show 1 quiet column" })).toBeVisible();
  await expect(header(grid, "customer")).toBeVisible();
  await expect(header(grid, "status")).toBeVisible();
  await expect(header(grid, "ship_date")).toHaveCount(0);
  await expect(
    grid.locator(".pane.left .row .cell mark.matched").filter({ hasText: "Harrow" }),
  ).toBeVisible();

  await filterBox.selectText();
  await filterBox.press("Backspace");
  // The empty filter box has the focus again, so the Tools group leaves the
  // bar (ADR-0092): the grid takes the focus back.
  await leftGrid.focus();

  await expect(grid.getByRole("button", { name: "Show 3 quiet columns" })).toBeVisible();
  for (const quiet of ["customer", "ship_date", "status"]) {
    await expect(header(grid, quiet)).toHaveCount(0);
  }
});

test("a comparison's filter card says a row of either file lets a row through", async ({
  front,
  window,
}) => {
  const { grid } = await compareFiltered(window);
  // The pointer off the editor's tab, and VS Code's hover for the tab's title
  // gone: it is drawn over the ?, inside the box under the tab.
  await window.mouse.move(0, 0);
  await expect(window.locator(".monaco-hover")).toBeHidden();
  // The `?` shows only while the box has the focus (ADR-0092).
  await grid.getByRole("textbox", { name: "Filter" }).focus();

  await grid.getByRole("button", { name: "Filter syntax" }).hover();

  await expect(grid.getByText(/row of either file matches/)).toBeVisible();
});

test("a filter that does not parse is refused in a comparison, and its bar does not move", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await expectRefusedInPlace(grid, filterBox, "[price] >", "Nothing comes after “>”.");
  await counted(grid, COUNTS);
});

test("Ctrl+F in a comparison puts the focus in its filter box", async ({ window }) => {
  const { grid, filterBox } = await compareFiltered(window);

  await grid.getByText("A-1004", { exact: true }).first().click();
  await window.keyboard.press("ControlOrMeta+f");

  await expect(filterBox).toBeFocused();
});

test("a comparison's filter survives a refresh and goes when a side is another file", async ({
  window,
}) => {
  const { grid, filterBox, right } = await compareFiltered(window);
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);

  // The filter runs again after the re-read. Until it answers, the bar still
  // holds it, so no tab of the status switch is said to be pressed or takes a press.
  await grid.locator("body").evaluate((body) => {
    const shown: string[] = [];
    Object.assign(window, { shown });
    new MutationObserver(() => {
      for (const press of body.querySelectorAll<HTMLButtonElement>(".bar .statustab")) {
        if (press.hasAttribute("aria-pressed") || !press.hasAttribute("aria-disabled")) {
          shown.push(press.getAttribute("aria-label") ?? "");
        }
      }
    }).observe(body, { subtree: true, childList: true, attributes: true });
  });
  await grid.getByRole("button", { name: "Refresh" }).click();

  await expect(grid.getByRole("button", { name: "Refresh" })).toBeEnabled();
  await expect(filterBox).toHaveValue(COMPARISON_FILTER);
  await expectComparisonFiltered(grid);
  await standsAside(grid);
  expect(
    await grid.locator("body").evaluate(() => (window as unknown as { shown: string[] }).shown),
  ).toEqual([]);

  const other = right.replace(/\.xlsx$/, "-copy.xlsx");
  copyFileSync(right, other);
  await pointSide(grid, "Right", other);

  // A new comparison: no filter, and every row, with All lit (ADR-0074).
  await expect(filterBox).toHaveValue("");
  await viewLit(grid, "All");
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(2);
  await expect(grid.getByRole("button", { name: /rows?(:.*)?$/, expanded: false })).toHaveCount(0);
});

/**
 * A filter in force survives an exchange (ADR-0067), because it names columns:
 * it is asked of each file in the new direction (ADR-0062), and lets the same
 * two rows through, now with the counts of the new direction.
 */
test("a comparison's filter survives an exchange of its sides", async ({ window }) => {
  const { grid, filterBox } = await compareFiltered(window);
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);

  await swapSides(grid).click();

  await counted(grid, { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added });
  await expect(filterBox).toHaveValue(COMPARISON_FILTER);
  await expectComparisonFiltered(grid);
});

/**
 * Columns the two files disagree on (ADR-0062). The `[` picklist offers a
 * column spelt differently on each side once, under both spellings. A condition
 * on a column only the right file has is asked of the right file and fails on
 * the left, so the row comes with its left partner, and the bar says the left
 * file was not asked it.
 */
test("a comparison's filter on a column one file lacks shows that file's rows and says so", async ({
  window,
}) => {
  const left = join(WORKSPACE, "one-sided-left.csv");
  const right = join(WORKSPACE, "one-sided-right.csv");
  writeFileSync(left, "id,NAME\n1,ann\n2,bob\n3,cy\n");
  writeFileSync(right, "id,name,discount\n1,ann,0\n2,bob,5\n3,cy,0\n");
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });

  await filterBox.pressSequentially("[nam");
  await expect(grid.getByRole("option", { name: /^NAME \/ name/ })).toBeVisible();
  await filterBox.press("Escape");
  await filterBox.fill("");

  await filterBox.pressSequentially("[discount] > 0");
  await filterBox.press("Enter");

  await expect(grid.getByRole("gridcell", { name: "bob", exact: true })).toHaveCount(2);
  await expect(grid.getByRole("gridcell", { name: "ann", exact: true })).toHaveCount(0);
  await expect(grid.getByRole("gridcell", { name: "cy", exact: true })).toHaveCount(0);
  await expect(grid.getByText("Not asked of the left file: [discount] > 0.")).toBeVisible();
});

/**
 * The empty filter box says the longest form of its words that fits whole, and
 * never a cut one: at 720px, where *Filter rows* does not fit, it says *Filter*
 * at rest, right after the tab opens, with no resize. With the focus there it
 * says *Filter rows*, not *in both files* cut. With the focus, the groups leave
 * the bar for the box (ADR-0092), so even at the narrowest tab VS Code allows,
 * the box has room for *Filter rows*: it does not drop to *Filter* with the
 * focus, and no test checks that. At 1,110px it says *Filter rows* at rest.
 * Its accessible name stays *Filter* at each width.
 * `viewer-filter.spec.ts` checks the viewer's box (parity).
 */
test("a comparison's empty filter box never cuts its words, at rest and with the focus", async ({
  app,
  window,
}) => {
  await resize(app, window, 720);
  const { filterBox } = await compareFiltered(window);
  await expect(filterBox).toHaveAttribute("placeholder", "Filter");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await filterBox.focus();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
  await filterBox.blur();
  await expect(filterBox).toHaveAttribute("placeholder", "Filter");
  await resize(app, window, 1110);
  await expect(filterBox).toHaveAttribute("placeholder", "Filter rows");
  await expect(filterBox).toHaveAccessibleName("Filter");
  await resize(app, window, ROOMY_BAR);
  await filterBox.focus();
  await expect(filterBox).toHaveAttribute(
    "placeholder",
    /^Filter rows in both files(, as \[qty\] > 10)?$/,
  );
  await expect(filterBox).toHaveAccessibleName("Filter");
});
