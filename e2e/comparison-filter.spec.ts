/** The comparison's UI tests: the filter box, its matches, its count and the no-match card. */
import { copyFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { placeTallWidePair, placeGroupedPair, longCsv } from "./files.ts";
import {
  barStageOf,
  drawnBox,
  expectTabToTheEnd,
  expectBoxInTheBar,
  expectBoxGrowsWithFocus,
  expectGroupsLeaveForBox,
  expectListUnderBox,
  counted,
  expect,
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
 * screen reader hears the exact numbers. One filter bar draws the count on both
 * sides, so only this side checks it (ADR-0117).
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
 * A long filter wraps over the grid's top with the focus: a step to a match
 * under its lines scrolls the match out from under them, and Enter adds no
 * line (ADR-0113). The step goes from the right pane to the left pane of the
 * next row. One code scrolls the match into view on both sides, so only this
 * side checks it (ADR-0117).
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
 * The filter over the one grouped pair, each old test a step. The text typed
 * in a step is replaced in the next: `filterBox.selectText()` first.
 * One code marks the matches on both sides, so only this side checks it (ADR-0117).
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

  /**
   * A search term without groups finds a grouped number on each side, and the
   * mark covers the digits it matched and the comma between them (ADR-0106).
   */
  await test.step("a comparison's filter finds a grouped number without its groups and marks across the comma in both panes", async () => {
    await filterBox.pressSequentially("897987");
    await filterBox.press("Enter");
    for (const side of ["left", "right"]) {
      const cell = grid.locator(`.pane.${side} .row .cell`).filter({ hasText: "897,987,987" });
      await expect(cell.locator("mark.matched")).toHaveText("897,987");
    }
  });

  /** A filter that lights no cell has no chevrons, and F3 does nothing (ADR-0113). */
  await test.step("a comparison shows no chevrons for a filter that lights no cell", async () => {
    await filterBox.selectText();
    await filterBox.pressSequentially("[price] > 3");
    await filterBox.press("Enter");
    await expect(grid.locator(".filtercount")).toHaveText(/2/);
    await expect(next).toBeHidden();
    await window.keyboard.press("F3");
    await expect(said).toHaveText("");
  });

  /**
   * The chevrons step the active cell through the filter's matches (ADR-0113),
   * across a row from the left pane to the right, then down. `viewer-filter.spec.ts`
   * holds the same in the viewer (parity).
   */
  await test.step("a comparison steps through the filter's matches with the chevrons, F3 and Enter, left pane first", async () => {
    await filterBox.selectText();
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

  /**
   * The matches in the active cell are the current match (ADR-0113), in the pane
   * the cell is in.
   */
  await test.step("a comparison draws the matches in the active cell as the current match, in either pane", async () => {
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
});

/**
 * Back to the comparison's rest: no filter (the switch is on Differences
 * again), the focus off the box.
 */
async function atRest(grid: FrameLocator, filterBox: Locator): Promise<void> {
  if ((await filterBox.inputValue()) !== "") {
    await filterBox.selectText();
    await filterBox.press("Backspace");
  }
  await filterBox.blur();
  await viewLit(grid, "Differences");
}

/**
 * One comparison of `compareFiltered`'s pair, each old test a step. Each step
 * leaves the bar at rest (`atRest`); the exchange of the sides, last, is put
 * back at its end.
 */
test("a comparison's filter shows the rows either file lets through, each with its partner", async ({
  app,
  front,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);

  await test.step("a comparison's filter shows the rows either file lets through, each with its partner", async () => {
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
   * The filter box is in the bar, after the status switches and the arrows, and
   * no filter row is under the bar (ADR-0092). It has no copy icon, and its
   * status says nothing until a filter runs. With the focus, its placeholder says
   * that it filters both files. The `[` list opens under the box, over the
   * rows. `viewer-filter.spec.ts` checks the viewer's box (parity).
   */
  await test.step("a comparison's filter box is in the bar, with no filter row, the box alone", async () => {
    await atRest(grid, filterBox);
    await expect(grid.locator(".filterline")).toHaveCount(0);
    await expect(grid.locator(".filterbar").getByRole("status")).toHaveText("");

    // The `[` list under the box, over the rows and not over the bar.
    await filterBox.click();
    await filterBox.pressSequentially("[cu");
    await expectListUnderBox(grid, filterBox);
    await filterBox.press("Escape");
    await filterBox.fill("");
    await filterBox.blur();
    // The box has left its focus width before its width at rest is measured.
    await expect
      .poll(async () => Math.round((await drawnBox(filterBox).boundingBox())!.width))
      .toBe(180);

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
  await test.step("a comparison's filter box grows with the focus, the tools drop their words, and the status switch stays", async () => {
    await atRest(grid, filterBox);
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
   * Out of room steps with the focus in a comparison's filter box, the groups
   * leave the bar one at a time, the arrows first, and come back when the box
   * loses the focus. The status switch stays, and Alt+F5 still walks the
   * differences while the arrows are out (ADR-0092), as in the viewer (parity,
   * `viewer-filter.spec.ts`).
   */
  await test.step("out of room, a comparison's bar lets its groups go for the focused filter box, and Alt+F5 still works", async () => {
    await atRest(grid, filterBox);
    const wide = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getSize()[0]!);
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
    // The window is as wide as it was, for the steps after this one.
    await resize(app, window, wide);
  });

  /**
   * Tab into a comparison's filter box puts the caret at the end of a long
   * filter, which the box cuts while it does not have the focus, and Ctrl+F
   * selects all of it, as in the viewer (parity, `viewer-filter.spec.ts`): the
   * stop after the box differs, a viewer's copy icon or the `?`.
   */
  await test.step("Tab into a comparison's filter box puts the caret at the end, and Ctrl+F selects all", async () => {
    await atRest(grid, filterBox);
    await expectTabToTheEnd(
      filterBox,
      "acme or 47.5 or [customer] contains metals or [price] > 3 or [price] < 100 or glenn or ada or ben or carla or dmitri or [customer] contains tools or [price] > 40 or [price] < 7 or zoë or renée or françois or zelda",
      grid.getByText("A-1004", { exact: true }).first(),
    );
  });

  await test.step("a comparison's filter card says a row of either file lets a row through", async () => {
    await atRest(grid, filterBox);
    // The pointer off the editor's tab, and VS Code's hover for the tab's title
    // gone: it is drawn over the ?, inside the box under the tab.
    await window.mouse.move(0, 0);
    await expect(window.locator(".monaco-hover")).toBeHidden();
    // The `?` shows only while the box has the focus (ADR-0092).
    await filterBox.focus();

    await grid.getByRole("button", { name: "Filter syntax" }).hover();

    await expect(grid.getByText(/row of either file matches/)).toBeVisible();
  });

  /**
   * A filter in force survives an exchange (ADR-0067), because it names columns:
   * it is asked of each file in the new direction (ADR-0062), and lets the same
   * two rows through, now with the counts of the new direction. The sides are
   * exchanged back at the end.
   */
  await test.step("a comparison's filter survives an exchange of its sides", async () => {
    await atRest(grid, filterBox);
    await filterBox.pressSequentially(COMPARISON_FILTER);
    await filterBox.press("Enter");
    await expectComparisonFiltered(grid);

    await swapSides(grid).click();

    await counted(grid, { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added });
    await expect(filterBox).toHaveValue(COMPARISON_FILTER);
    await expectComparisonFiltered(grid);

    await swapSides(grid).click();
    await counted(grid, COUNTS);
  });
});

/**
 * The comparison's bar, and its filter's answers, over a second run of
 * `compareFiltered`'s pair: the side that matched, the no-match card, the count,
 * the *Filtering…* text, and, last, a refresh and a new right file. The window is
 * made wide (ROOMY_BAR) in the count's step and kept so.
 */
test("a comparison's bar counts the rows a filter shows, of all the aligned rows", async ({
  app,
  window,
}) => {
  const { grid, filterBox, right } = await compareFiltered(window);

  await test.step("a comparison's filter lights the side that matched and not its partner", async () => {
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
   * The old card stays until the next answer comes, so the panes do not flash, and
   * goes when a filter finds rows. It is on the Rows page only.
   */
  await test.step("the no-match card stays until the answer comes, goes with rows, and is on the Rows page only", async () => {
    await atRest(grid, filterBox);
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
   * A comparison's bar says how many rows a filter shows, at each filter, with
   * the viewer's wording (ADR-0062, a comparison counts its filter's rows). The
   * pair has 10 aligned rows (`COUNTS`), nine of them with an id that holds `a-1`.
   * That second number stays the same whatever a status switch or a column
   * filter leaves out. `viewer-filter.spec.ts` checks the viewer's count (parity).
   */
  await test.step("a comparison's bar counts the rows a filter shows, of all the aligned rows", async () => {
    await atRest(grid, filterBox);
    await resize(app, window, ROOMY_BAR);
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
   * Before `countout`, a run draws its text in the count's room, as a viewer
   * does: the whole sentence at `full`, and *Filtering…* alone from `fraction`
   * on. At `countout` and after, the count is out of the bar, so *Filtering…*
   * is drawn after the box, off the bar's line, and takes no room from it. The
   * status says the whole sentence at every step (ADR-0062). The window is made
   * wide again at the end of the step.
   */
  await test.step("the bar draws Filtering… off its line only where the count has left it", async () => {
    await atRest(grid, filterBox);
    await resize(app, window, ROOMY_BAR);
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

    await resize(app, window, ROOMY_BAR);
  });

  /**
   * The comparison's file pointed at another changes it: the filter goes. The
   * pair is changed here, so this step is the last.
   */
  await test.step("a comparison's filter survives a refresh and goes when a side is another file", async () => {
    await atRest(grid, filterBox);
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
    await expect(grid.getByRole("button", { name: /rows?(:.*)?$/, expanded: false })).toHaveCount(
      0,
    );
  });
});

/**
 * The files `id,name,region` and `id,name,channel`, each old test a step: a
 * filter part of which was not asked of a file, and a long hint at a narrow
 * tab. The window is narrowed in the last step.
 */
test("the no-match card says which file was not asked all of the filter", async ({
  app,
  window,
}) => {
  const left = join(WORKSPACE, "nomatch-part-left.csv");
  const right = join(WORKSPACE, "nomatch-part-right.csv");
  writeFileSync(left, "id,name,region\n1,ann,north\n2,bob,south\n");
  writeFileSync(right, "id,name,channel\n1,ann,web\n2,bob,mail\n");
  const grid = await compareFiles(window, left, right);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const card = noMatchCard(grid);

  /**
   * Part of the filter was not asked of a file (ADR-0062): the card does not say
   * that both files were asked, and the hint under the box still names each
   * condition left out.
   */
  await test.step("the no-match card says which file was not asked all of the filter", async () => {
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
   * The note under the box keeps the `--left` measured when it was said. The
   * count is at the right of the box, so its going does not move the box, and a
   * hint said before or at the `countout` step ends inside the tab.
   */
  await test.step("a long hint ends inside the tab while the count is out of the bar", async () => {
    await resize(app, window, ROOMY_BAR);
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
});
