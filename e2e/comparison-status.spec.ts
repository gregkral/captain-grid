/** The comparison's UI tests: the status switch, the kinds menu and the difference arrows. */
import { copyFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { placePair, UNEVEN_BLOCK, longCsv } from "./files.ts";
import {
  differencesOnly,
  barStageOf,
  expectInTheBar,
  counted,
  expect,
  offTheBarsLine,
  pointSide,
  resize,
  ROOMY_BAR,
  runCommand,
  leaveEditorTab,
  statusTab,
  kindsButton,
  kindsMenu,
  kindLine,
  hasFocusRing,
  viewLit,
  standsAside,
  expectBarLook,
  expectHighContrastTabs,
  expectLitFocusRing,
  tokenInk,
  test,
  WORKSPACE,
  expectOnPage,
  pageTab,
  pickPage,
  narrowTo,
} from "./vscode.ts";
import {
  COUNTS,
  UNCHANGED,
  DIFFERENCES,
  FIRST,
  LAST,
  swapSides,
  COMPARISON_FILTER,
  compareFiltered,
  expectComparisonFiltered,
  onePriceChanged,
  compare,
  runs,
  compareFiles,
  rowIs,
  press,
  landedOn,
  numbersAre,
  box,
} from "./comparison-shared.ts";

test("a tab of the status switch shows its state by its border, fill and ink, and its card says what it shows", async ({ front, window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, { ...COUNTS, unchanged: UNCHANGED.length });
  /**
   * A comparison opens on the whole file (ADR-0074): *All* lit, every
   * unchanged row drawn among the differences, no run collapsed, and the grid at
   * row 1 rather than at the first difference.
   */
  await test.step("a comparison opens on every row, with All lit, at row 1", async () => {

    await viewLit(grid, "All");
    for (const value of UNCHANGED) {
      await expect(grid.getByText(value, { exact: true }).first()).toBeVisible();
    }
    await expect(grid.getByRole("button", { name: /rows?(:.*)?$/, expanded: false })).toHaveCount(0);
    // Row 1 of the file, A-1001, is at the top, and the cursor is on no difference.
    await expect(grid.getByTestId("grid-scroll")).toHaveJSProperty("scrollTop", 0);
    await numbersAre(grid, "A-1001", ["2", "2"]);
    await expect(grid.getByText("A-1001", { exact: true }).first()).toBeInViewport();
    await expect(grid.getByTestId("difference-cursor")).toBeHidden();
    // The differences are marked among the unchanged rows, as they are alone.
    await rowIs(grid, "A-1004", "changed");
    // One press of the cursor goes from row 1 to the first difference.
    await press(window, "Alt+F5");
    await landedOn(grid, DIFFERENCES[FIRST]);
  });
  await test.step("a tab of the status switch shows its state by its border, fill and ink, and its card says what it shows", async () => {
    const all = statusTab(grid, "All");
    const differences = statusTab(grid, "Differences");
    const card = grid.getByRole("tooltip");
    const ink = (tab: Locator) =>
      tab.evaluate((at) => [
        getComputedStyle(at).color,
        getComputedStyle(at.querySelector(".n")!).color,
      ]);

    // Lit: the ink border, the 16% ink fill and the bar's ink (ADR-0101), on the
    // word and on the count. No colour (ADR-0095).
    await viewLit(grid, "All");
    await expectBarLook(grid, all, true);
    await expectBarLook(grid, differences, false);
    await expectLitFocusRing(all);
    const full = await tokenInk(grid.locator("body"), "--vscode-foreground");
    expect(await ink(all)).toEqual([full, full]);
    await all.hover();
    await expect(card.getByText("All 10 rows", { exact: true })).toBeVisible();
    await expect(
      card.getByText("Shows each row of the two files: the differences and the unchanged rows.", {
        exact: true,
      }),
    ).toBeVisible();
    await differences.hover();
    await expect(card.getByText("6 differences", { exact: true })).toBeVisible();
    await expect(
      card.getByText("Rows that are changed, added or removed.", { exact: true }),
    ).toBeVisible();
    await expect(
      card.getByText("Shows only these rows. The unchanged rows collapse into runs.", {
        exact: true,
      }),
    ).toBeVisible();

    // Pressed, Differences is lit and All is not, at the faint ink.
    await differences.click();
    await viewLit(grid, "Differences");
    await expect(differences).toBeFocused();
    // The pointer is moved off: a tab that is not lit takes the hover fill under it.
    await grid.locator(".paths").hover();
    await expectBarLook(grid, differences, true);
    await expectBarLook(grid, all, false);
    const faint = await tokenInk(grid.locator("body"), "--ink-faint");
    expect(await ink(all)).toEqual([faint, faint]);
    // Esc shuts the card.
    await differences.hover();
    await expect(card.getByText("6 differences", { exact: true })).toBeVisible();
    await window.keyboard.press("Escape");
    await expect(card).toBeHidden();
  });
  await test.step("All shows the whole file, and Differences again the differences", async () => {
    await differencesOnly(grid);
    const all = statusTab(grid, "All");

    await all.click();
    await viewLit(grid, "All");
    await expect(all).toBeFocused();
    for (const value of UNCHANGED) {
      await expect(grid.getByText(value, { exact: true }).first()).toBeVisible();
    }
    await expect(grid.getByRole("button", { name: /rows?(:.*)?$/, expanded: false })).toHaveCount(0);

    await statusTab(grid, "Differences").click();
    await viewLit(grid, "Differences");
    for (const value of UNCHANGED) {
      await expect(grid.getByText(value, { exact: true })).toHaveCount(0);
    }
  });
  /**
   * In a high-contrast theme, dark or light, a lit tab of the status switch and
   * the lit page tab have a 1px inset outline and no fill. A tab that is not lit
   * has no outline, a dashed one under the pointer, and the focus ring when it
   * has the keyboard focus, also under the pointer. On the Columns page and under
   * a filter, the status switch stands aside: the tab that was lit loses its
   * outline (CONTEXT.md, *Status switch*). One code draws the page tab on both
   * sides, so only this side checks it (ADR-0117).
   */
  await test.step("in a high-contrast theme a lit tab of the status switch and the lit page tab are outlined, and an off one is not", async () => {
    await differencesOnly(grid);
    for (const theme of ["Default High Contrast", "Default High Contrast Light"] as const) {
      await expectHighContrastTabs(grid, theme, {
        lit: [statusTab(grid, "Differences"), pageTab(grid, "Rows")],
        off: [statusTab(grid, "All"), pageTab(grid, "Columns")],
      });
    }

    // On the Columns page the status switch stands aside: neither tab has an outline.
    await pickPage(window, grid, "Columns");
    await standsAside(grid);
    await expectHighContrastTabs(grid, "Default High Contrast", {
      lit: [pageTab(grid, "Columns")],
      off: [pageTab(grid, "Rows")],
      inert: [statusTab(grid, "All"), statusTab(grid, "Differences")],
    });
    await pickPage(window, grid, "Rows");

    // A filter in force fades the two tabs to 0.6, and they stand aside: the one
    // that was lit and the one that was not have no outline, and none under the
    // pointer, since they take no press.
    const filterBox = grid.getByRole("textbox", { name: "Filter" });
    await filterBox.pressSequentially(COMPARISON_FILTER);
    await filterBox.press("Enter");
    await standsAside(grid);
    await expectHighContrastTabs(grid, "Default High Contrast", {
      lit: [pageTab(grid, "Rows")],
      off: [pageTab(grid, "Columns")],
      inert: [statusTab(grid, "All"), statusTab(grid, "Differences")],
    });
  });
});

/**
 * The status switch is one frame with two tabs, *All* and *Differences*, then
 * a hairline and the kinds button (▾). Each tab is a 24px target that shows
 * its word and its short count, and its name and its card say the exact count
 * (ADR-0108). A count from 10,000 is short.
 */
test("the status switch is one framed row of two 24px tabs, each its word and its count", async ({
  window,
}) => {
  const left = "row-of-switches-left.csv";
  const right = "row-of-switches-right.csv";
  // 2 changed, 1 added, 0 removed and 10,268 unchanged rows. One value in
  // every row, so the id is the key.
  writeFileSync(
    join(WORKSPACE, left),
    longCsv(10_270, () => "x"),
  );
  writeFileSync(
    join(WORKSPACE, right),
    longCsv(10_271, (id) => (id <= 2 ? "y" : "x")),
  );
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const all = statusTab(grid, "All");
  await expect(all).toHaveAccessibleName("All 10,271 rows");

  const row = await grid.locator(".bar .statusswitch").evaluate((frame) =>
    [...frame.children].map((part) => {
      const box = part.getBoundingClientRect();
      return {
        is: part.getAttribute("aria-label"),
        text: (part as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
        top: Math.round(box.top),
        height: box.height,
      };
    }),
  );
  // The two tabs, then a hairline and the kinds button (▾), its glyph alone,
  // then the difference arrows' group, which stands the frame's full height.
  expect(row.map(({ is }) => is)).toEqual([
    "All 10,271 rows",
    "3 differences",
    null,
    "Kinds of difference",
    "Step through differences",
  ]);
  expect(row.map(({ text }) => text)).toEqual(["All 10.2K", "Differences 3", "", "", ""]);
  for (const { is, height, top } of row.filter(
    ({ is }) => is !== null && is !== "Step through differences",
  )) {
    expect(height, `${is}`).toBeGreaterThanOrEqual(24);
    expect(top, `${is} on the row's line`).toBe(row[0]!.top);
  }

  // The card's heading gives the exact count. The bar is built again while
  // the long file settles, which closes its cards, so the pointer goes again.
  const card = grid.getByRole("tooltip");
  await expect(async () => {
    await grid.locator(".paths").hover();
    await all.hover();
    await expect(card.getByText("All 10,271 rows", { exact: true })).toBeVisible({
      timeout: 5_000,
    });
  }).toPass();
});

test("the ▾ opens the kinds menu under Differences, which stays open after a tick and closes with Escape or a click outside", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, { ...COUNTS, unchanged: UNCHANGED.length });
  /**
   * A column count pressed shows only its rows. The status switch stands aside
   * while the count is pressed, a press on a tab changes nothing, and the
   * release is in the header. The view comes back as it was (ADR-0108).
   */
  await test.step("a column count pressed shows only its rows, and the status switch stands aside", async () => {
    // Both panes draw a column's count: the left pane's is the first.
    const count = grid.locator(".differing.changed").first();
    const orphans = grid.getByRole("rowheader", { name: /(added|removed)$/ });
    await expect(orphans).not.toHaveCount(0);

    // An orphan row is in no column's count, so none shows.
    await count.click();
    await expect(count).toHaveAttribute("aria-pressed", "true");
    await expect(orphans).toHaveCount(0);
    await standsAside(grid);
    await statusTab(grid, "Differences").click({ force: true });
    await expect(count).toHaveAttribute("aria-pressed", "true");
    await expect(orphans).toHaveCount(0);
    await standsAside(grid);

    // Released in the header, the count gives back All, as it was.
    await count.click();
    await expect(count).toHaveAttribute("aria-pressed", "false");
    await expect(orphans).not.toHaveCount(0);
    await viewLit(grid, "All");

    // Pressed while Differences is lit, the count still shows its changed rows.
    await differencesOnly(grid);
    await count.click();
    await expect(orphans).toHaveCount(0);
    await expect(grid.locator(".differing.changed").first()).toHaveAttribute("aria-pressed", "true");
    await count.click();
    await expect(orphans).not.toHaveCount(0);
    await viewLit(grid, "Differences");
  });
  /**
   * The kinds button (▾) opens the kinds menu under the left edge of
   * *Differences*: a line for each [[kind]], with its tick, its word, its exact
   * count and what it is, then the unchanged count on a line with no box. A
   * tick while *All* is lit moves the view to *Differences*, and the menu stays
   * open. Escape closes it and gives the focus back to the ▾; a click outside
   * closes it too (ADR-0108).
   */
  await test.step("the ▾ opens the kinds menu under Differences, which stays open after a tick and closes with Escape or a click outside", async () => {
    await statusTab(grid, "All").click();
    const kinds = kindsButton(grid);
    const menu = kindsMenu(grid);
    const card = grid.getByRole("tooltip");
    await expect(kinds).toHaveAttribute("aria-haspopup", "menu");
    await expect(kinds).toHaveAttribute("aria-expanded", "false");
    const [size, tabHeight] = [await box(kinds), await box(statusTab(grid, "All"))];
    expect([size.width, size.height]).toEqual([24, tabHeight.height]);
    // The bar is built again while the comparison settles, which closes its
    // cards, so the pointer goes again.
    await expect(async () => {
      await grid.locator(".paths").hover();
      await kinds.hover();
      await expect(card.getByText("Kinds of difference", { exact: true })).toBeVisible({
        timeout: 5_000,
      });
    }).toPass();
    await expect(
      card.getByText("Choose which differences the grid shows: changed, added, removed.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(card.getByText("Now: all the kinds.", { exact: true })).toBeVisible();

    await kinds.click();
    await expect(menu).toBeVisible();
    await expect(kinds).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByText("Differences to show", { exact: true })).toBeVisible();
    await expect(menu.getByRole("menuitemcheckbox")).toHaveCount(3);
    for (const [word, count, says] of [
      ["Changed", "2", "a cell is different"],
      ["Added", "1", "only in the right file"],
      ["Removed", "3", "only in the left file"],
    ] as const) {
      const line = kindLine(grid, word);
      await expect(line).toHaveAttribute("aria-checked", "true");
      await expect(line).toHaveAccessibleName(`${word} ${count} ${says}`);
    }
    // The unchanged rows: a line with no box, no focus and no press.
    const unchanged = menu.locator(".kindline.unchanged");
    await expect(unchanged).toHaveText(/^Unchanged\s*4\s*the same in the two files; under All$/);
    await expect(unchanged.locator(".box")).toHaveCount(0);
    await expect(unchanged).not.toHaveAttribute("tabindex");
    // Under the left edge of the Differences tab.
    const [tab, opened] = [await box(statusTab(grid, "Differences")), await box(menu)];
    expect(Math.abs(opened.x - tab.x)).toBeLessThanOrEqual(1);
    expect(opened.y).toBeGreaterThanOrEqual(tab.y + tab.height);

    // A tick while All is lit moves the view to Differences, and the menu stays open.
    await viewLit(grid, "All");
    await kindLine(grid, "Added").click();
    await expect(kindLine(grid, "Added")).toHaveAttribute("aria-checked", "false");
    await viewLit(grid, "Differences");
    await expect(menu).toBeVisible();
    await kindLine(grid, "Added").click();
    await expect(kindLine(grid, "Added")).toHaveAttribute("aria-checked", "true");
    await expect(menu).toBeVisible();

    // Escape closes it and gives the focus back to the ▾.
    await window.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(kinds).toBeFocused();
    await expect(kinds).toHaveAttribute("aria-expanded", "false");

    // A click outside closes it, and a second click on the ▾ does too.
    await kinds.click();
    await grid.locator(".foot").click();
    await grid.locator(".paths").click();
    await expect(menu).toBeHidden();
    await kinds.click();
    await expect(menu).toBeVisible();
    await kinds.click();
    await expect(menu).toBeHidden();
  });
  /**
   * The kinds menu by keys: Enter, Space or ↓ on the ▾ opens it with the focus
   * on the first line, ↑ and ↓ move between the three kind lines, Enter or Space
   * ticks. The Tab order is *All*, *Differences*, ▾, and the ▾ has the focus
   * ring only for keyboard focus (ADR-0108).
   */
  await test.step("the kinds menu works by keys, and the Tab order is All, Differences, ▾", async () => {
    const kinds = kindsButton(grid);
    const menu = kindsMenu(grid);

    await statusTab(grid, "All").focus();
    await window.keyboard.press("Tab");
    await expect(statusTab(grid, "Differences")).toBeFocused();
    await window.keyboard.press("Tab");
    await expect(kinds).toBeFocused();
    expect(await hasFocusRing(kinds)).toBe(true);

    await window.keyboard.press("ArrowDown");
    await expect(menu).toBeVisible();
    await expect(kindLine(grid, "Changed")).toBeFocused();
    await window.keyboard.press("ArrowDown");
    await expect(kindLine(grid, "Added")).toBeFocused();
    await window.keyboard.press("ArrowDown");
    await expect(kindLine(grid, "Removed")).toBeFocused();
    await window.keyboard.press("ArrowDown");
    await expect(kindLine(grid, "Changed")).toBeFocused();
    await window.keyboard.press("ArrowUp");
    await expect(kindLine(grid, "Removed")).toBeFocused();
    await window.keyboard.press("Space");
    await expect(kindLine(grid, "Removed")).toHaveAttribute("aria-checked", "false");
    await expect(kindLine(grid, "Removed")).toBeFocused();
    await window.keyboard.press("Enter");
    await expect(kindLine(grid, "Removed")).toHaveAttribute("aria-checked", "true");
    await expect(menu).toBeVisible();
    await window.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(kinds).toBeFocused();

    for (const key of ["Enter", "Space"]) {
      await window.keyboard.press(key);
      await expect(menu).toBeVisible();
      await expect(kindLine(grid, "Changed")).toBeFocused();
      await window.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }

    // A click opens it with no line chosen, and the focus that Escape gives back has no ring.
    await kinds.click();
    await expect(menu).toBeVisible();
    await window.keyboard.press("Escape");
    await expect(kinds).toBeFocused();
    expect(await hasFocusRing(kinds)).toBe(false);
  });
});

/**
 * A kind unticked: *Differences* shows the other kinds, and its rows collapse
 * with the unchanged rows into runs that say what they hold. The tab reads *N
 * of M* and the ▾ has a dot in the bar's ink. The choice stays while *All* is
 * lit, and through a refresh. The arrows walk the ticked kinds on
 * *Differences* and on *All*. The last kind that shows keeps its tick
 * (ADR-0108).
 */
test("a kind unticked leaves its rows in mixed runs, the tab says N of M with a dot, and the choice stays on All", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const differences = statusTab(grid, "Differences");
  const kinds = kindsButton(grid);
  const card = grid.getByRole("tooltip");
  await expect(kinds).not.toHaveClass(/\bpart\b/);

  await kinds.click();
  await kindLine(grid, "Removed").click();
  await viewLit(grid, "Differences");
  await expect(differences).toHaveAccessibleName("3 of 6 differences");
  await expect(differences).toHaveText("Differences 3 of 6", { useInnerText: true });
  await expect(kinds).toHaveClass(/\bpart\b/);
  const ink = await tokenInk(grid.locator("body"), "--vscode-foreground");
  const dot = await kinds.evaluate((at) => {
    const drawn = getComputedStyle(at, "::after");
    return [drawn.content, drawn.backgroundColor];
  });
  expect(dot).toEqual(['""', ink]);
  // The removed rows collapse: alone between two changed rows, and with the unchanged ones.
  await expect(
    runs(grid).getByRole("button", { name: "1 removed row", exact: true, expanded: false }),
  ).toHaveCount(1);
  await expect(
    runs(grid)
      .getByRole("button", { name: /^\d+ rows: 1 removed, 2 unchanged$/, expanded: false })
      .first(),
  ).toBeVisible();
  await expect(grid.getByText("Corvid Foods", { exact: true })).toHaveCount(0);

  await window.keyboard.press("Escape");
  await differences.hover();
  await expect(card.getByText("3 of 6 differences", { exact: true })).toBeVisible();
  await expect(
    card.getByText("Shows only the changed and added rows. The other rows collapse into runs.", {
      exact: true,
    }),
  ).toBeVisible();
  await kinds.hover();
  await expect(
    card.getByText("Now: only the changed and added rows.", { exact: true }),
  ).toBeVisible();

  // The arrows walk only the ticked kinds on Differences.
  await press(window, "Alt+F5");
  await landedOn(grid, DIFFERENCES[1]);
  await press(window, "Alt+F5");
  await landedOn(grid, DIFFERENCES[3]);
  await press(window, "Alt+F5");
  await landedOn(grid, DIFFERENCES[5]);

  // All keeps the choice, and its Differences tab says the same; the arrows
  // walk the ticked kinds there too, past the removed row the grid shows.
  await statusTab(grid, "All").click();
  await viewLit(grid, "All");
  await expect(differences).toHaveText("Differences 3 of 6", { useInnerText: true });
  await expect(kinds).toHaveClass(/\bpart\b/);
  await press(window, "Shift+Alt+F5");
  await landedOn(grid, DIFFERENCES[3]);

  // The choice survives a refresh.
  await grid.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  await differences.click();
  await expect(differences).toHaveAccessibleName("3 of 6 differences");

  // The last kind that shows keeps its tick, and says why.
  await kinds.click();
  await kindLine(grid, "Added").click();
  const changed = kindLine(grid, "Changed");
  await expect(changed).toHaveAccessibleName("Changed 2 stays on: one kind must show");
  await expect(changed).toHaveAttribute("aria-disabled", "true");
  await changed.click({ force: true });
  await expect(changed).toHaveAttribute("aria-checked", "true");
  await expect(differences).toHaveAccessibleName("2 of 6 differences");
});

/**
 * On *All*, with *added* not ticked, the down arrow goes past an added row
 * that shows in the grid, and is off at the last difference of the ticked
 * kinds. A tick changes the set at the next press, and the arrows' state
 * follows it (ADR-0108, its amendment).
 */
test("on All with added not ticked, the down arrow goes past an added row", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const kinds = kindsButton(grid);
  const next = grid.getByRole("button", { name: "Next difference", exact: true });
  await kinds.click();
  await kindLine(grid, "Added").click();
  await window.keyboard.press("Escape");
  await statusTab(grid, "All").click();
  await viewLit(grid, "All");
  // The added row shows in the grid, after the last removed row.
  await expect(grid.getByText("Z-7000", { exact: true }).first()).toBeAttached();
  for (const at of [FIRST, 1, 2, 3, 4]) {
    await next.click();
    await landedOn(grid, DIFFERENCES[at]);
  }
  // The added row is no stop, so the down arrow is off at the last removed row.
  await expect(next).toBeDisabled();
  // Added ticked again: the arrow goes on, and goes to the added row.
  await kinds.click();
  await kindLine(grid, "Added").click();
  await window.keyboard.press("Escape");
  await statusTab(grid, "All").click();
  await viewLit(grid, "All");
  await expect(next).toBeEnabled();
  await next.click();
  await landedOn(grid, DIFFERENCES[LAST]);
});

/**
 * A kind with no row is a dim line that says *no row*, takes no press and
 * keeps its tick, and it does not make the count a part (ADR-0108).
 */
test("a kind with no row is a dim line in the kinds menu that takes no press", async ({
  window,
}) => {
  const grid = await onePriceChanged(window, "kinds-no-row");
  await counted(grid, { changed: 1, added: 0, removed: 0, unchanged: 2 });
  await kindsButton(grid).click();
  for (const word of ["Added", "Removed"] as const) {
    const line = kindLine(grid, word);
    await expect(line).toHaveAccessibleName(`${word} 0 no row`);
    await expect(line).toHaveAttribute("aria-disabled", "true");
    await expect(line).toHaveAttribute("aria-checked", "true");
    expect(
      Number(await line.locator(".word").evaluate((at) => getComputedStyle(at).opacity)),
    ).toBeLessThan(1);
    await line.click({ force: true });
    await expect(line).toHaveAttribute("aria-checked", "true");
  }
  await viewLit(grid, "All");
  await expect(kindLine(grid, "Changed")).toHaveAccessibleName(
    "Changed 1 stays on: one kind must show",
  );
  await expect(kindsButton(grid)).not.toHaveClass(/\bpart\b/);
  await expect(statusTab(grid, "Differences")).toHaveAccessibleName("1 difference");
});

/**
 * A solo on a line of the kinds menu shows that kind alone and moves the view
 * to *Differences*; the same solo again goes back to the kinds from before;
 * a solo after a plain tick goes back to what the tick left. The menu stays
 * open. Alt+click on a tab or the ▾ is a plain press. The menu's foot says the
 * solo (ADR-0108).
 */
test("a solo on a kinds menu line shows one kind alone, by mouse and by keys, and the same again goes back", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const differences = statusTab(grid, "Differences");
  const kinds = kindsButton(grid);
  const menu = kindsMenu(grid);
  const ticks = async (): Promise<string[]> =>
    Promise.all(
      (["Changed", "Added", "Removed"] as const).map(
        async (word) => (await kindLine(grid, word).getAttribute("aria-checked")) ?? "",
      ),
    );

  // The foot says the solo, with the keys of the platform.
  await kinds.click();
  await expect(menu.locator(".kindsfoot")).toHaveText(
    /^(Alt\+Click, Alt\+Enter or Alt\+Space|\u2325Click, \u2325\u21b5 or \u2325Space) shows one kind alone, and the same again goes back\.$/,
  );

  // The mouse: Alt+click shows Removed alone, with the menu open.
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  await viewLit(grid, "Differences");
  expect(await ticks()).toEqual(["false", "false", "true"]);
  await expect(differences).toHaveAccessibleName("3 of 6 differences");
  await expect(menu).toBeVisible();
  // The same again goes back to the three kinds.
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "true", "true"]);
  await expect(differences).toHaveAccessibleName("6 differences");
  await expect(menu).toBeVisible();

  // A solo on another kind after a solo: its second press goes back to the set from before the first.
  await kindLine(grid, "Added").click({ modifiers: ["Alt"], force: true });
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["false", "false", "true"]);
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "true", "true"]);

  // A plain tick forgets the set from before; a solo after it goes back to what the tick left.
  await kindLine(grid, "Added").click({ modifiers: ["Alt"], force: true });
  await kindLine(grid, "Changed").click();
  expect(await ticks()).toEqual(["true", "true", "false"]);
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["false", "false", "true"]);
  await kindLine(grid, "Removed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "true", "false"]);

  // A solo on the one ticked kind works, and goes back to itself.
  await kindLine(grid, "Added").click();
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await kindLine(grid, "Changed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await kindLine(grid, "Changed").click({ modifiers: ["Alt"], force: true });
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await expect(differences).toHaveAccessibleName("2 of 6 differences");

  // The keys: Alt+Enter and Alt+Space on the focused line, and a held key solos once.
  await kindLine(grid, "Added").focus();
  await window.keyboard.press("Alt+Enter");
  await expect(kindLine(grid, "Added")).toBeFocused();
  expect(await ticks()).toEqual(["false", "true", "false"]);
  await window.keyboard.press("Alt+Enter");
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await kindLine(grid, "Removed").focus();
  await window.keyboard.press("Alt+Space");
  expect(await ticks()).toEqual(["false", "false", "true"]);
  await window.keyboard.press("Alt+Space");
  expect(await ticks()).toEqual(["true", "false", "false"]);
  await kindLine(grid, "Added").focus();
  await window.keyboard.down("Alt");
  await window.keyboard.down("Enter");
  await window.keyboard.down("Enter");
  await window.keyboard.up("Enter");
  await window.keyboard.up("Alt");
  expect(await ticks()).toEqual(["false", "true", "false"]);
  await expect(menu).toBeVisible();

  // Alt+click on a tab or the ▾ is a plain press.
  await window.keyboard.press("Escape");
  await statusTab(grid, "All").click({ modifiers: ["Alt"] });
  await viewLit(grid, "All");
  await differences.click({ modifiers: ["Alt"] });
  await viewLit(grid, "Differences");
  await kinds.click({ modifiers: ["Alt"] });
  await expect(menu).toBeVisible();
  await expect(kinds).toHaveAttribute("aria-expanded", "true");
});

/**
 * The status switch as the user left it survives a refresh, and a new comparison
 * opens on the whole file again: after Swap Sides, and after a side is pointed
 * at another file (ADR-0074).
 */
test("the status switch survives a refresh, and Swap Sides or another file opens on every row again", async ({
  window,
}) => {
  const { left, right } = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, left, right);
  await counted(grid, COUNTS);
  const unchangedRun = runs(grid).getByRole("button", {
    name: "2 unchanged rows",
    exact: true,
    expanded: false,
  });

  await differencesOnly(grid);
  await grid.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  await viewLit(grid, "Differences");
  await expect(unchangedRun).toHaveCount(2);

  await swapSides(grid).click();
  await counted(grid, { changed: COUNTS.changed, added: COUNTS.removed, removed: COUNTS.added });
  await viewLit(grid, "All");
  await expect(unchangedRun).toHaveCount(0);
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(2);

  // The left side, which holds the right file since the swap, pointed at a
  // copy of it: the same differences, in a new comparison.
  await differencesOnly(grid);
  const other = right.replace(/\.xlsx$/, "-other.xlsx");
  copyFileSync(right, other);
  await pointSide(grid, "Left", other);
  await expect(grid.getByRole("combobox", { name: "Left file path", exact: true })).toHaveAttribute(
    "title",
    new RegExp(`${basename(other)}$`),
  );
  await viewLit(grid, "All");
  await expect(unchangedRun).toHaveCount(0);
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(2);
});

/**
 * Two files that are the same open on every row, under the "no differences"
 * panel. The status switch holds *All*, lit, and the words *No differences*,
 * which are not a button, and the difference arrows are dim (ADR-0108).
 */
test("two identical files open on every row, and the status switch says No differences", async ({
  window,
}) => {
  const left = join(WORKSPACE, "identical-left.csv");
  const right = join(WORKSPACE, "identical-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n3,cy\n");
  writeFileSync(right, "id,name\n1,ann\n2,bob\n3,cy\n");
  const grid = await compareFiles(window, left, right);
  await counted(grid, { changed: 0, added: 0, removed: 0, unchanged: 3 });

  await viewLit(grid, "All");
  await expect(grid.getByText("These files have no differences")).toBeVisible();
  const bob = grid.getByRole("gridcell", { name: "bob", exact: true }).first();
  await expect(bob).toBeVisible();
  await expect(
    grid.getByRole("status").getByRole("button", { name: "Show unchanged rows" }),
  ).toHaveCount(0);
  const words = grid.locator(".bar .statusswitch .nodifferences");
  await expect(words).toHaveText("No differences", { useInnerText: true });
  await expect(words).toHaveCSS("opacity", "1");
  // No hairline, no ▾ and no menu.
  await expect(kindsButton(grid)).toHaveCount(0);
  await expect(grid.locator(".bar .statusswitch .hair")).toHaveCount(0);
  for (const name of ["Previous difference", "Next difference"]) {
    await expect(grid.getByRole("button", { name, exact: true })).toBeDisabled();
  }

  // A press on All, or on the words, changes nothing.
  await statusTab(grid, "All").click();
  await words.click();
  await viewLit(grid, "All");
  await expect(bob).toBeVisible();

  // On the Columns page, All stands aside as in a comparison with differences.
  await pickPage(window, grid, "Columns");
  const all = statusTab(grid, "All");
  await expect(all).not.toHaveAttribute("aria-pressed");
  await expect(all).toHaveAttribute("aria-disabled", "true");
  await expect(all).not.toHaveClass(/\bon\b/);
  await expect(words).toHaveText("No differences", { useInnerText: true });
  await pickPage(window, grid, "Rows");
  await viewLit(grid, "All");
});

test("a comparison's bar has 24px arrows beside its counts that walk the differences, side by side", async ({ app, front, window }) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await test.step("a comparison's bar has 24px arrows beside its counts that walk the differences, side by side", async () => {
    const mac = process.platform === "darwin";
    const previous = grid.getByRole("button", { name: "Previous difference", exact: true });
    const next = grid.getByRole("button", { name: "Next difference", exact: true });
    /** Where the down arrow is: it must not move as the cursor comes, goes or moves (ADR-0069). */
    const nextAt = async (): Promise<string> => {
      const box = (await next.boundingBox())!;
      return `${box.x},${box.y}`;
    };

    // Beside the counts, before the cursor is used: the two arrows, ↑ then ↓,
    // each a 24×24 glyph with no words, and nothing between them (ADR-0094).
    const stepper = grid.locator(".bar .stepper");
    await expect(stepper).toBeVisible();
    // In the status switch's frame, last, after ⌄, as a group of its own (ADR-0069).
    await expect(grid.locator(".bar .statusswitch > .stepper:last-child")).toHaveCount(1);
    await expect(grid.locator(".bar .counts + .stepper")).toHaveCount(0);
    await expect(
      grid.getByRole("group", { name: "Step through differences", exact: true }),
    ).toHaveCount(1);
    await expect(kindsButton(grid).locator("xpath=following-sibling::*[1]")).toHaveClass(
      /\bstepper\b/,
    );
    // The rule is the arrows' own left border, from the frame's top edge to its bottom edge.
    const rule = await stepper.evaluate((arrows) => {
      const frame = arrows.closest(".statusswitch")!.getBoundingClientRect();
      const at = arrows.getBoundingClientRect();
      return {
        border: getComputedStyle(arrows).borderLeftWidth,
        above: Math.round(at.top - frame.top),
        below: Math.round(frame.bottom - at.bottom),
      };
    });
    // The frame's own 1px border is the edge.
    expect(rule).toEqual({ border: "1px", above: 1, below: 1 });
    await expect(stepper.locator("> *")).toHaveCount(2);
    await expect(stepper).toHaveText("", { useInnerText: true });
    await expect(stepper.locator(".steparrow > svg.stepmark")).toHaveCount(2);
    const [up, down] = [(await previous.boundingBox())!, (await next.boundingBox())!];
    for (const box of [up, down]) {
      expect([box.width, box.height]).toEqual([24, 24]);
    }
    expect(up.y).toBe(down.y);
    expect(up.x + up.width).toBeLessThanOrEqual(down.x);
    const nextX = await nextAt();
    // Each arrow has a card as a switch has, after the same wait and with no
    // native tooltip: its name, where it goes and its key as this platform writes it.
    const card = grid.getByRole("tooltip");
    await expect(next).not.toHaveAttribute("title");
    await next.hover();
    await expect(card.getByText("Next difference", { exact: true })).toBeVisible();
    await expect(card.getByText("Go to the next difference.", { exact: true })).toBeVisible();
    await expect(card.getByText(mac ? "Keys: ⌥F5." : "Keys: Alt+F5.", { exact: true })).toBeVisible();
    await previous.hover();
    await expect(card.getByText("Previous difference", { exact: true })).toBeVisible();
    await expect(
      card.getByText("There is no difference before the cursor.", { exact: true }),
    ).toBeVisible();
    await expect(
      card.getByText(mac ? "Keys: ⇧⌥F5." : "Keys: Shift+Alt+F5.", { exact: true }),
    ).toBeVisible();
    // Each arrow's card opens under that arrow.
    const under = async (arrow: Locator): Promise<void> => {
      const [at, opened] = [(await arrow.boundingBox())!, (await card.boundingBox())!];
      expect(opened.y).toBeGreaterThanOrEqual(at.y + at.height);
      expect(opened.x).toBeLessThanOrEqual(at.x);
      expect(opened.x + opened.width).toBeGreaterThanOrEqual(at.x + at.width);
    };
    await under(previous);
    await next.hover();
    await expect(card.getByText("Next difference", { exact: true })).toBeVisible();
    await under(next);
    await grid.locator(".paths").hover();
    await expect(card).toBeHidden();

    // A click on next goes where Alt+F5 goes, and the arrow stays where it was.
    await next.click();
    await landedOn(grid, DIFFERENCES[FIRST]);
    await expect(stepper).toHaveText("", { useInnerText: true });
    expect(await nextAt()).toBe(nextX);
    // At the first, there is no way back, and that arrow is faded; there is a way on.
    await expect(previous).toBeDisabled();
    await expect(previous).toHaveCSS("opacity", "0.6");
    await expect(next).toHaveCSS("opacity", "1");
    await expect(next).toBeEnabled();
    await next.click();
    await landedOn(grid, DIFFERENCES[FIRST + 1]);
    expect(await nextAt()).toBe(nextX);
    await expect(previous).toBeEnabled();
    await previous.click();
    await landedOn(grid, DIFFERENCES[FIRST]);
    await expect(previous).toBeDisabled();
    // On to the last: there is a way back, and no way on.
    for (let at = FIRST + 1; at <= LAST; at++) {
      await next.click();
      await landedOn(grid, DIFFERENCES[at]);
    }
    await expect(next).toBeDisabled();
    // The card under the pointer says the arrow went off.
    await expect(
      card.getByText("There is no difference after the cursor.", { exact: true }),
    ).toBeVisible();
    expect(await nextAt()).toBe(nextX);
    await expect(previous).toBeEnabled();
    expect(await offTheBarsLine(grid)).toBeLessThan(4);

    // Escape puts the cursor away, though the focus is still on the arrow just
    // clicked, and the next click starts again at the first difference.
    await previous.click();
    await previous.click();
    await next.click();
    await landedOn(grid, DIFFERENCES[LAST - 1]);
    await expect(next).toBeFocused();
    // The Tab order in the frame: All, Differences, ⌄, ↑, ↓.
    await statusTab(grid, "All").focus();
    for (const stop of [statusTab(grid, "Differences"), kindsButton(grid), previous, next]) {
      await window.keyboard.press("Tab");
      await expect(stop).toBeFocused();
    }
    await window.keyboard.press("Escape");
    await expect(grid.getByTestId("difference-cursor")).toBeHidden();
    expect(await nextAt()).toBe(nextX);
    await next.click();
    await landedOn(grid, DIFFERENCES[FIRST]);
  });
  /**
   * The count of the Differences tab lights with the arrows (ADR-0069): its first
   * number is underlined while the pointer is on an arrow, with All lit and with
   * Differences lit. A click's focus does not keep it, and a filter takes it away.
   */
  await test.step("the Differences count is underlined while the pointer is on an arrow", async () => {
    await grid.getByText("A-1001", { exact: true }).first().click();
    const next = grid.getByRole("button", { name: "Next difference", exact: true });
    const number = statusTab(grid, "Differences").locator(".n");
    const of = statusTab(grid, "Differences").locator(".of");
    const underlined = (): Promise<void> => expect(number).toHaveCSS("text-decoration-line", "underline");
    const plain = (): Promise<void> => expect(number).toHaveCSS("text-decoration-line", "none");

    await plain();
    const before = await grid.locator(".bar .statusswitch").boundingBox();
    // With All lit.
    await viewLit(grid, "All");
    await next.hover();
    await underlined();
    // Nothing in the bar moves, and the underline is 2px, 4px off.
    expect(await grid.locator(".bar .statusswitch").boundingBox()).toEqual(before);
    await expect(number).toHaveCSS("text-decoration-thickness", "2px");
    await expect(number).toHaveCSS("text-underline-offset", "4px");
    if ((await of.count()) > 0) {
      await expect(of).toHaveCSS("text-decoration-line", "none");
    }
    await grid.locator(".paths").hover();
    await plain();
    // With Differences lit.
    await differencesOnly(grid);
    await next.hover();
    await underlined();
    // A click moves the pointer away: the focus the click gave does not keep it.
    await next.click();
    await grid.locator(".paths").hover();
    await expect(next).toBeFocused();
    await plain();
    // Under a filter, the arrows go through other rows: nothing is underlined.
    const filterBox = grid.getByRole("textbox", { name: "Filter" });
    await filterBox.pressSequentially(COMPARISON_FILTER);
    await filterBox.press("Enter");
    await standsAside(grid);
    await next.hover();
    await plain();
    // The filter is emptied, so the next step sees the switch as it was.
    await filterBox.fill("");
    await filterBox.press("Enter");
    await expect(statusTab(grid, "Differences")).not.toHaveCSS("opacity", "0.6");
  });
  /**
   * In a narrow tab, the status switch gets narrower in two steps (ADR-0108):
   * *Differences* becomes *Diffs* where the counts drop their words, and at the
   * last step the *of M* part goes, and the dot on the ▾ stays. *All*, the two
   * counts and the ▾ stay, also with the focus in the filter box, when the other
   * groups leave the bar. The names and the cards keep the full word and the
   * exact counts, and a wider tab gives the long forms back. A comparison with
   * no difference says *No diffs*.
   */
  await test.step("in a narrow tab, the status switch says Diffs, then drops its of M part, and never leaves the bar", async () => {
    const all = statusTab(grid, "All");
    const differences = statusTab(grid, "Differences");
    const kinds = kindsButton(grid);
    const card = grid.getByRole("tooltip");
    await kinds.click();
    await kindLine(grid, "Removed").click();
    await window.keyboard.press("Escape");
    await expect(differences).toHaveText("Differences 3 of 6", { useInnerText: true });

    /** The switch at a step: its words as drawn, its names, its dot, and its card. */
    const expectSwitch = async (says: string): Promise<void> => {
      await expect(differences).toHaveText(says, { useInnerText: true });
      await expect(all).toHaveText("All 10", { useInnerText: true });
      await expect(differences).toHaveAccessibleName("3 of 6 differences");
      await expect(all).toHaveAccessibleName("All 10 rows");
      await expect(kinds).toBeVisible();
      await expect(kinds).toHaveClass(/\bpart\b/);
      // The bar is laid out again a moment after the window, which closes its
      // cards, so the pointer goes again.
      await expect(async () => {
        await grid.locator(".paths").hover();
        await differences.hover();
        await expect(card.getByText("3 of 6 differences", { exact: true })).toBeVisible({
          timeout: 5_000,
        });
      }).toPass();
      await grid.locator(".paths").hover();
      await expectInTheBar(grid);
      expect(await offTheBarsLine(grid)).toBeLessThan(4);
    };

    // The counts drop their words: Diffs, with its of M part.
    await narrowTo(app, window, grid, "terse", ROOMY_BAR);
    await expectSwitch("Diffs 3 of 6");
    // The last step: no of M part, and the dot stays.
    const least = await narrowTo(app, window, grid, "icons", ROOMY_BAR);
    await expectSwitch("Diffs 3");
    // With the focus in the box, the other groups leave the bar, and the switch stays.
    await grid.getByRole("textbox", { name: "Filter" }).focus();
    await expect(grid.locator(".bar")).toHaveAttribute("data-out", /arrows/);
    await expect(differences).toHaveText("Diffs 3", { useInnerText: true });
    await expect(all).toBeVisible();
    await expect(kinds).toBeVisible();
    await grid.getByRole("textbox", { name: "Filter" }).blur();
    expect(least).toBeGreaterThan(300);

    // A wider tab gives the long forms back.
    await resize(app, window, ROOMY_BAR);
    await expect.poll(() => barStageOf(grid)).toBe("full");
    await expectSwitch("Differences 3 of 6");

    // No difference: No diffs where the counts drop their words.
    const left = join(WORKSPACE, "narrow-same-left.csv");
    const right = join(WORKSPACE, "narrow-same-right.csv");
    writeFileSync(left, "id,name\n1,ann\n2,bob\n3,cy\n");
    writeFileSync(right, "id,name\n1,ann\n2,bob\n3,cy\n");
    const same = await compareFiles(window, left, right);
    await counted(same, { changed: 0, added: 0, removed: 0, unchanged: 3 });
    const words = same.locator(".bar .statusswitch .nodifferences");
    await expect(words).toHaveText("No differences", { useInnerText: true });
    await narrowTo(app, window, same, "terse", ROOMY_BAR);
    await expect(words).toHaveText("No diffs", { useInnerText: true });
    await narrowTo(app, window, same, "icons", ROOMY_BAR);
    await expect(words).toHaveText("No diffs", { useInnerText: true });
    await words.hover();
    await expect(
      same.getByRole("tooltip").getByText("No differences", { exact: true }),
    ).toBeVisible();
  });
});

/**
 * The keyboard gives the same underline (ADR-0069): Tab onto an arrow lights
 * the Differences count. A click's focus, then Alt+F5 from the grid, does not.
 */
test("the Differences count is underlined while an arrow has keyboard focus, not after a click", async ({
  front,
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const next = grid.getByRole("button", { name: "Next difference", exact: true });
  const number = statusTab(grid, "Differences").locator(".n");
  await grid.locator(".paths").hover();
  await expect(number).toHaveCSS("text-decoration-line", "none");

  // Tab from the Differences tab until an arrow has the focus.
  await statusTab(grid, "Differences").focus();
  for (let tabs = 0; tabs < 6 && !(await grid.locator(".steparrow:focus").count()); tabs += 1) {
    await window.keyboard.press("Tab");
  }
  await expect(grid.locator(".steparrow:focus")).toHaveCount(1);
  await expect(number).toHaveCSS("text-decoration-line", "underline");

  // Click, move the pointer away, press the difference key: nothing is underlined.
  await next.click();
  await grid.locator(".paths").hover();
  await expect(next).toBeFocused();
  await press(window, "Alt+F5");
  await expect(number).toHaveCSS("text-decoration-line", "none");
});

test("a comparison's status switch stands aside while a filter is in force, and keeps its view", async ({
  front,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await viewLit(grid, "Differences");

  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");

  // The switch stands aside: Acme Metals is unchanged and still let through.
  await expectComparisonFiltered(grid);
  await standsAside(grid);
  // A tab's card says why it takes no press. The switch is at the bar's left,
  // under the editor's tab, whose VS Code hover can cover it: the pointer
  // goes out of the tab to the workbench first, and that hover closes.
  await leaveEditorTab(window);
  await statusTab(grid, "All").hover();
  await expect(
    grid.getByRole("tooltip").getByText(/^Off while a filter is in force\./),
  ).toBeVisible();
  await expect(
    grid
      .getByRole("tooltip")
      .getByText("Its count is over the whole comparison, not over the rows that the grid shows.", {
        exact: true,
      }),
  ).toBeVisible();
  // A press while it stands aside changes nothing.
  await statusTab(grid, "All").click({ force: true });
  await expectComparisonFiltered(grid);
  await standsAside(grid);

  await filterBox.selectText();
  await filterBox.press("Backspace");

  await viewLit(grid, "Differences");
  await expect(grid.getByText("Acme Metals", { exact: true })).toHaveCount(0);
});

/**
 * The kinds menu, read while the switch stands aside: it opens with the mouse
 * and with the keys, shows the kept ticks and the exact counts, takes no press
 * and says why in its foot, and its card says that the counts are over the
 * whole comparison (ADR-0108). `unticked` names the kinds that were unticked
 * before (none, by default). On the Columns page the card has no such line
 * (`whole: false`), since no grid rows show there.
 */
async function expectKindsMenuRead(
  grid: FrameLocator,
  foot: string,
  { unticked = [], whole = true }: { unticked?: readonly string[]; whole?: boolean } = {},
): Promise<void> {
  const kinds = kindsButton(grid);
  const menu = kindsMenu(grid);
  await expect(kinds).not.toHaveAttribute("tabindex", "-1");
  await kinds.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByText(foot, { exact: true })).toBeVisible();
  for (const word of ["Changed", "Added", "Removed"] as const) {
    const line = kindLine(grid, word);
    const ticked = String(!unticked.includes(word));
    await expect(line).toHaveAttribute("aria-disabled", "true");
    await expect(line).toHaveAttribute("aria-checked", ticked);
    await expect(line.locator(".num")).toHaveText(/^[\d,]+$/);
    await line.click({ force: true });
    await expect(line).toHaveAttribute("aria-checked", ticked);
    // A line that takes no press gets no hover fill under the pointer.
    await line.hover({ force: true });
    expect(await fill(line)).toBe(NO_FILL);
  }
  // The tabs stay aside, and the menu stays open and unchanged after the presses.
  await standsAside(grid);
  await expect(menu).toBeVisible();
  // Escape closes it and gives the focus back; Enter on the ▾ opens it again.
  await kinds.focus();
  await window_press(grid, "Escape");
  await expect(menu).toHaveCount(0);
  await kinds.press("Enter");
  await expect(menu).toBeVisible();
  await expect(menu.getByText(foot, { exact: true })).toBeVisible();
  await kinds.press("Escape");
  await expect(menu).toHaveCount(0);
  // Its card says that the counts are over the whole comparison. The pointer
  // leaves the ▾ first, so that it enters it again.
  await grid.locator(".bar").hover({ position: { x: 600, y: 4 } });
  await kinds.hover();
  const line = grid
    .getByRole("tooltip")
    .getByText("The counts are over the whole comparison, not over the rows that the grid shows.", {
      exact: true,
    });
  if (whole) {
    await expect(line).toBeVisible();
  } else {
    await expect(grid.getByRole("tooltip")).toBeVisible();
    await expect(line).toHaveCount(0);
  }
}

/** The computed background colour of `target`. */
async function fill(target: Locator): Promise<string> {
  return target.evaluate((node) => getComputedStyle(node).backgroundColor);
}

/** The computed background colour of an element with no fill. */
const NO_FILL = "rgba(0, 0, 0, 0)";

/** Press `key` on the focused element of `grid`. */
async function window_press(grid: FrameLocator, key: string): Promise<void> {
  await grid.locator("body").press(key);
}

test("the kinds menu can be read while a filter is in force, takes no press, and takes presses again when the filter is emptied", async ({
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await viewLit(grid, "Differences");
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await expectComparisonFiltered(grid);
  await standsAside(grid);
  await expectKindsMenuRead(grid, "Off while a filter is in force");

  await filterBox.selectText();
  await filterBox.press("Backspace");
  await viewLit(grid, "Differences");
  // The kept ticks are the ones in force, and a press counts again.
  await kindsButton(grid).click();
  await expect(kindsMenu(grid).getByText("Off while a filter is in force")).toBeHidden();
  const removed = kindLine(grid, "Removed");
  await expect(removed).not.toHaveAttribute("aria-disabled", "true");
  // A line that takes a press gets the hover fill again.
  await removed.hover();
  await expect.poll(() => fill(removed)).not.toBe(NO_FILL);
  await removed.click();
  await expect(removed).toHaveAttribute("aria-checked", "false");
  await expect(kindsButton(grid)).toHaveClass(/\bpart\b/);
});

/**
 * A click on the ▾ right after typing in the filter box, with no Enter and the
 * focus still in the box, opens the kinds menu as any click on the ▾ does: in
 * a wide bar, and in a bar so narrow that the box takes the room of the
 * switch's words while it has the focus.
 */
test("a click on the ▾ right after typing in the filter box opens the kinds menu", async ({
  app,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  await viewLit(grid, "Differences");
  for (const narrow of [false, true]) {
    if (narrow) {
      // The box empty and with no focus, so that it is at its rest width.
      await filterBox.fill("");
      await kindsButton(grid).focus();
      await narrowTo(app, window, grid, "pages", ROOMY_BAR);
    }
    await filterBox.pressSequentially(COMPARISON_FILTER);
    await expect(filterBox).toBeFocused();
    await kindsButton(grid).click();
    await expect(kindsMenu(grid)).toBeVisible();
    await expect(kindsButton(grid)).toHaveAttribute("aria-expanded", "true");
    await window.keyboard.press("Escape");
    await expect(kindsMenu(grid)).toHaveCount(0);
  }
});

test("the kinds menu can be read while a column count is pressed, takes no press, and takes presses again when the count is released", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const count = grid.locator(".differing.changed").first();
  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "true");
  await standsAside(grid);
  await expectKindsMenuRead(grid, "Off while a column count is pressed");

  await count.click();
  await expect(count).toHaveAttribute("aria-pressed", "false");
  await kindsButton(grid).click();
  await expect(kindsMenu(grid).getByText("Off while a column count is pressed")).toBeHidden();
  const removed = kindLine(grid, "Removed");
  await expect(removed).not.toHaveAttribute("aria-disabled", "true");
  await removed.click();
  await expect(removed).toHaveAttribute("aria-checked", "false");
});

/**
 * The kinds menu on the Columns page: it reads as under a filter, with the foot
 * *On the Rows page*, and a solo (Alt + press) on a line changes nothing.
 */
async function expectKindsMenuOnColumns(grid: FrameLocator): Promise<void> {
  await expectKindsMenuRead(grid, "On the Rows page", { unticked: ["Removed"], whole: false });
  await kindsButton(grid).click();
  await kindLine(grid, "Added").click({ force: true, modifiers: ["Alt"] });
  await expect(kindLine(grid, "Changed")).toHaveAttribute("aria-checked", "true");
  await expect(kindLine(grid, "Added")).toHaveAttribute("aria-checked", "true");
  await expect(kindLine(grid, "Removed")).toHaveAttribute("aria-checked", "false");
  await window_press(grid, "Escape");
  await expect(kindsMenu(grid)).toHaveCount(0);
}

/**
 * On the Columns page the status switch stands aside, as under a filter: its
 * tabs are faint and take no press, its card says *On the Rows page.*, and its
 * kinds menu can be read. Back on Rows, the kept view is in force. The page is
 * the reason given before a filter.
 */
test("a comparison's status switch stands aside on the Columns page, and keeps its view", async ({
  front,
  window,
}) => {
  const { grid, filterBox } = await compareFiltered(window);
  const rows = grid.getByTestId("grid-scroll").getByText("Acme Metals", { exact: true }).first();
  // Differences with only the changed and added kinds: A-1003 is removed.
  await kindsButton(grid).click();
  await kindLine(grid, "Removed").click();
  await window_press(grid, "Escape");
  await viewLit(grid, "Differences");
  await expect(grid.getByText("A-1003", { exact: true })).toHaveCount(0);

  await pickPage(window, grid, "Columns");
  await expectOnPage(grid, "Columns", rows);
  await standsAside(grid);
  await statusTab(grid, "All").click({ force: true });
  await standsAside(grid);
  // A tab's card says what it shows, then where it works.
  await leaveEditorTab(window);
  await statusTab(grid, "Differences").hover();
  const card = grid.getByRole("tooltip");
  await expect(card.getByText("On the Rows page.", { exact: true })).toBeVisible();
  await expect(card.getByText(/over the whole comparison/)).toHaveCount(0);
  await expectKindsMenuOnColumns(grid);

  // The ▾ stays a Tab stop, and Tab skips the two tabs that stand aside.
  await pageTab(grid, "Columns").focus();
  await window.keyboard.press("Tab");
  await expect(kindsButton(grid)).toBeFocused();

  await pickPage(window, grid, "Rows");
  await viewLit(grid, "Differences");
  await expect(kindsButton(grid)).toHaveClass(/\bpart\b/);
  await expect(grid.getByText("Z-7000", { exact: true }).first()).toBeVisible();
  await expect(grid.getByText("A-1003", { exact: true })).toHaveCount(0);

  // With a filter in force, the page is the reason on the Columns page.
  await filterBox.pressSequentially(COMPARISON_FILTER);
  await filterBox.press("Enter");
  await standsAside(grid);
  await pickPage(window, grid, "Columns");
  await expectKindsMenuOnColumns(grid);
  await pickPage(window, grid, "Rows");
  await kindsButton(grid).click();
  await expect(
    kindsMenu(grid).getByText("Off while a filter is in force", { exact: true }),
  ).toBeVisible();
});
