/** The comparison's UI tests: the status switch, the kinds menu and the difference arrows. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { UNEVEN_BLOCK } from "./files.ts";
import {
  differencesOnly,
  counted,
  expect,
  offTheBarsLine,
  resize,
  ROOMY_BAR,
  leaveEditorTab,
  statusTab,
  kindsButton,
  kindsMenu,
  kindLine,
  hasFocusRing,
  viewLit,
  standsAside,
  expectBarLook,
  expectLitFocusRing,
  tokenInk,
  test,
  WORKSPACE,
  expectOnPage,
  pageTab,
  pickPage,
} from "./vscode.ts";
import {
  COUNTS,
  UNCHANGED,
  DIFFERENCES,
  FIRST,
  LAST,
  COMPARISON_FILTER,
  compareFiltered,
  compare,
  runs,
  compareFiles,
  rowIs,
  press,
  landedOn,
  numbersAre,
  box,
} from "./comparison-shared.ts";

test("a tab of the status switch shows its state by its border, fill and ink, and its card says what it shows", async ({
  front,
  window,
}) => {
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
    await expect(grid.getByRole("button", { name: /rows?(:.*)?$/, expanded: false })).toHaveCount(
      0,
    );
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
    await expect(grid.getByRole("button", { name: /rows?(:.*)?$/, expanded: false })).toHaveCount(
      0,
    );

    await statusTab(grid, "Differences").click();
    await viewLit(grid, "Differences");
    for (const value of UNCHANGED) {
      await expect(grid.getByText(value, { exact: true })).toHaveCount(0);
    }
  });
});

test("the ▾ opens the kinds menu under Differences, which stays open after a tick and closes with Escape or a click outside", async ({
  window,
}) => {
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
    await expect(grid.locator(".differing.changed").first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );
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

test("a comparison's bar has 24px arrows beside its counts that walk the differences, side by side", async ({
  app,
  front,
  window,
}) => {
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
    await expect(
      card.getByText(mac ? "Keys: ⌥F5." : "Keys: Alt+F5.", { exact: true }),
    ).toBeVisible();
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
    const underlined = (): Promise<void> =>
      expect(number).toHaveCSS("text-decoration-line", "underline");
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
