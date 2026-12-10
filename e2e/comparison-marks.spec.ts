/** The comparison's UI tests: the marks of a difference: rings, fills, inks, row-number marks and column pointers. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { placeWidePair, UNEVEN_BLOCK } from "./files.ts";
import { counted, expect, resize, tokenInk, test, userSettings, WORKSPACE } from "./vscode.ts";
import {
  COUNTS,
  RED,
  GREEN,
  expectNotBold,
  expectMarkedCharacter,
  numberBeside,
  inLightModern,
  NARROW_PANES,
  ROOMY,
  UNLIT,
  compare,
  compareFiles,
  header,
  box,
} from "./comparison-shared.ts";

/**
 * The [[value peek]] marks the characters that changed between a row's two
 * values, as the grid's cell marks them, and an orphan row's one value has no
 * marks (ADR-0068).
 */
test("the value peek marks the changed characters of a changed pair", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const peek = grid.getByRole("dialog", { name: "Full value of price" });
  const sides = peek.locator(".peekside");

  await grid.getByRole("gridcell", { name: "45", exact: true }).click();
  await window.keyboard.press("Enter");
  await expect(sides).toHaveText(["Left45", "Right47.5"]);
  // 45 and 47.5 share the 4 and the 5: the left has a gap where the right has 7.
  await expect(sides.nth(0).locator(".peekedit")).toHaveClass(["peekgap peekedit"]);
  await expect(sides.nth(1).locator(".peekedit")).toHaveText(["7."]);
  await expect(peek.locator(".peeknote")).toHaveCount(0);

  // Down to A-1005, which the right file does not have.
  await window.keyboard.press("ArrowDown");
  await expect(sides).toHaveText(["Left8.75"]);
  await expect(peek.locator(".peekedit")).toHaveCount(0);
});

/** Light Modern's [[filter match]] yellow, `--find-match`. */
const FIND_MATCH_FILL = "rgb(255, 243, 176)";

/**
 * In Light Modern, a changed cell takes its side's colours, as VS Code's diff
 * editor does (ADR-0086): on the left pane a red fill and ring, with its
 * changed characters (none here: it only lacks some) in red; on the right
 * a pale green fill and ring, with its changed characters in green and bold,
 * with no fill (ADR-0110). The rest of each changed row is blank, and its
 * number is the row mark: on the changed cell's fill, in its ring's ink and
 * bold (ADR-0096). The column header's count is neutral (ADR-0095). A filter
 * match over a changed character keeps its yellow, and the character inside
 * it keeps the side's ink and bold (ADR-0110). The colours are the palette's,
 * as the spec sets them.
 */
test("in Light Modern, a changed cell is red on the left and green on the right", async ({
  window,
}) => {
  await inLightModern(
    window,
    "sides",
    {
      left: "id,name,city\n1,Acme Metals,Leeds\n2,Borel Ltd,York\n",
      right: "id,name,city\n1,Acme Metals1,Leeds\n2,Borel Ltd,York\n",
    },
    async (grid) => {
      const changed = (side: "left" | "right"): Locator =>
        grid.locator(`.pane.${side} .row .cell.diffcell`);
      const blank = (side: "left" | "right"): Locator =>
        grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({ hasText: /^Leeds$/ });
      await expect(changed("left")).toHaveText("Acme Metals");

      for (const [side, colours] of [
        ["left", RED],
        ["right", GREEN],
      ] as const) {
        await expect(changed(side), `${side} fill`).toHaveCSS("background-color", colours.fill);
        await expect(changed(side), `${side} ring`).toHaveCSS("border-right-color", colours.ink);
        await expect(changed(side), `${side} ring`).toHaveCSS("border-bottom-color", colours.ink);
        await expect(blank(side), `${side} unchanged cell`).toHaveCSS("background-color", UNLIT);
        const number = await numberBeside(grid, changed(side));
        await expect(number, `${side} row mark`).toHaveText("2");
        await expect(number, `${side} row mark`).toHaveCSS("background-color", colours.fill);
        await expect(number, `${side} row mark`).toHaveCSS("color", colours.ink);
        await expect(number, `${side} row mark`).toHaveCSS("font-weight", "700");
      }
      // The left only lost the 1: no gap mark, the usual ink and weight (ADR-0110).
      await expect(changed("left").locator(".edit")).toHaveCount(0);
      await expect(changed("left")).not.toHaveCSS("color", RED.ink);
      await expectNotBold(changed("left"));
      await expect(changed("right").locator(".edit")).toHaveText("1");
      await expectMarkedCharacter(changed("right").locator(".edit"), GREEN.ink);
      // The characters that did not change keep the usual ink and weight.
      await expect(changed("right")).not.toHaveCSS("color", GREEN.ink);
      await expectNotBold(changed("right"));

      const filterBox = grid.getByRole("textbox", { name: "Filter" });
      await filterBox.pressSequentially("metals1");
      await filterBox.press("Enter");
      const matched = changed("right").locator("mark.matched");
      await expect(matched).toHaveText("Metals1");
      await expect(matched).toHaveCSS("background-color", FIND_MATCH_FILL);
      await expectMarkedCharacter(matched.locator(".edit"), GREEN.ink, "in the match");
    },
  );
});

/**
 * One wide pair: its checks are steps. A step that takes the panes sideways is followed by a scroll back.
 */
test("a column pointer lights its row in both panes while the mouse is on it", async ({
  window,
}) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  /** The panes back at their left edge, where the column pointer shows again. */
  const scrollBack = async (): Promise<void> => {
    await grid.locator(".rail").evaluateAll((all) =>
      all.forEach((rail) => {
        rail.scrollLeft = 0;
      }),
    );
    await expect(pointerAt(grid, "right")).toBeVisible();
  };

  /**
   * While the mouse is on a [[column pointer]], its row's cells in both panes
   * take the cell hover wash (`--hovered`), so the user sees which row the arrow
   * is for. The wash goes when the mouse leaves. Another row is never lit.
   */
  await test.step("a column pointer lights its row in both panes while the mouse is on it", async () => {
    const cells = grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true });
    await expect(cells.first()).toBeVisible();
    const other = grid.getByRole("gridcell", { name: "c01-value-of-row-2", exact: true });
    const washed = (cell: Locator): Promise<string> =>
      cell.evaluate((el) => getComputedStyle(el).getPropertyValue("--mark-hover").trim());
    await expect(cells).toHaveCount(2);

    // A mouse move that the suite's window sends now and then can take the
    // mouse off the arrow, so the mouse goes off and on again until it holds.
    await expect(async () => {
      await grid.locator(".paths").hover();
      await pointerAt(grid, "right").hover();
      for (const cell of [cells.first(), cells.last()]) {
        expect(await washed(cell)).toContain("inset");
      }
    }).toPass();
    expect(await washed(other.first())).toBe("");
    expect(await washed(other.last())).toBe("");

    await grid.locator(".paths").hover();
    for (const cell of [cells.first(), cells.last()]) {
      await expect.poll(() => washed(cell)).toBe("");
    }
  });

  /**
   * A press on a [[column pointer]] that moves 3px or more is not a click, in
   * any direction (ADR-0100): one that moves only up or down does not go to the
   * column, and it leaves the split where it was.
   */
  await test.step("a press on a column pointer that moves up or down is not a click", async () => {
    const changed = grid.getByRole("gridcell", { name: "y1", exact: true });
    const pointer = pointerAt(grid, "right");
    await expect(pointer).toBeVisible();
    const split = await box(gridDivider(grid));

    const lane = await box(pointer);
    const x = lane.x + lane.width / 2;
    const y = lane.y + lane.height / 2;
    await window.mouse.move(x, y);
    await window.mouse.down();
    await window.mouse.move(x, y + 5, { steps: 3 });
    await window.mouse.up();
    // Long enough for a click to have moved the panes. A fixed wait, as nothing
    // a user sees tells that a move did not come.
    await window.waitForTimeout(500);
    await expect(changed).not.toBeInViewport();
    expect((await box(gridDivider(grid))).x).toBe(split.x);
  });

  /**
   * A press on a [[column pointer]] that has not moved is not yet a drag
   * (ADR-0100): its card stays open, its row stays lit, and the tab shows no
   * resize cursor. Its release goes to the column.
   */
  await test.step("a press on a column pointer keeps its card and its lit row until it moves", async () => {
    const cells = grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true });
    const changed = grid.getByRole("gridcell", { name: "y1", exact: true });
    const pointer = pointerAt(grid, "right");
    const washed = (cell: Locator): Promise<string> =>
      cell.evaluate((el) => getComputedStyle(el).getPropertyValue("--mark-hover").trim());
    await expectPointerCard(grid, pointer, ["c30", "Click to go to c30"]);

    await window.mouse.down();
    // Long enough for a card that was told the mouse left to close. A fixed
    // wait, as nothing a user sees tells that a close did not come.
    await window.waitForTimeout(500);
    await expect(grid.locator("#barcard")).toBeVisible();
    expect(await washed(cells.first())).toContain("inset");
    expect(await washed(cells.last())).toContain("inset");
    await expect(grid.locator("body")).not.toHaveClass(/\bdragging\b/);
    await expect(pointer).toHaveCSS("cursor", "pointer");

    await window.mouse.up();
    await expect(changed).toBeInViewport({ ratio: 1 });
    await scrollBack();
  });

  /**
   * On a changed row whose changed cell is off screen, a [[column pointer]] in
   * the [[pane divider]]'s lane for its way is a chevron in its row, over no
   * cell, and its hover card names the column and opens over the pane it points
   * to (ADR-0100). The card closes when the mouse leaves. A click takes both
   * panes sideways to it, closes the card, the pointer goes away, and the
   * selection stays where it was.
   */
  await test.step("a column pointer names an off-screen changed column and goes to it", async () => {
    const first = grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true }).first();
    await expect(first).toBeVisible();
    await first.click();
    await expect(first).toHaveClass(/\bringed\b/);

    // One pointer for both panes, to c30, in the right lane of the changed row only.
    const pointers = grid.locator(".colpointer:not([hidden]) .pointerlane:not([hidden])");
    await expect(pointers).toHaveCount(1);
    const pointer = pointerAt(grid, "right");
    await expect(pointer).toHaveText("›");
    await expectInDivider(grid, pointer, "right", first);
    const changed = grid.getByRole("gridcell", { name: "y1", exact: true });
    await expect(changed).not.toBeInViewport();

    // Its card names the column and says what a click does, opens over the
    // right pane, and closes when the mouse leaves.
    await expectPointerCard(grid, pointer, ["c30", "Click to go to c30"]);
    const divider = await box(gridDivider(grid));
    expect((await box(grid.locator("#barcard"))).x).toBeGreaterThanOrEqual(
      divider.x + divider.width - 1,
    );
    await grid.locator(".paths").hover();
    await expect(grid.locator("#barcard")).toBeHidden();

    await expectPointerCard(grid, pointer, ["c30", "Click to go to c30"]);
    await pointer.click();
    await expect(grid.locator("#barcard")).toBeHidden();
    await expect(changed).toBeInViewport({ ratio: 1 });
    await expect(pointers).toHaveCount(0);
    await expect(first).toHaveClass(/\bringed\b/);
    await expect(grid.getByTestId("difference-cursor")).toBeHidden();
    await scrollBack();
  });

  /**
   * A press on a [[column pointer]] is the divider's too (ADR-0100): one that
   * moves 3px or more drags the split and leaves the panes where they were
   * sideways. A double click on a pointer is two clicks on it: the panes go to
   * its column and the split stays. A double click on the divider where there
   * is no pointer gives an even split.
   */
  await test.step("a drag from a column pointer moves the split and not the panes", async () => {
    const first = grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true }).first();
    const changed = grid.getByRole("gridcell", { name: "y1", exact: true });
    const pointer = pointerAt(grid, "right");
    await expect(pointer).toBeVisible();
    const middle = async (): Promise<number> => {
      const held = await box(gridDivider(grid));
      return held.x + held.width / 2;
    };

    const split = await middle();
    const cellAt = (await box(first)).x;
    const lane = await box(pointer);
    const x = lane.x + lane.width / 2;
    const y = lane.y + lane.height / 2;
    await window.mouse.move(x, y);
    await window.mouse.down();
    await window.mouse.move(x - 120, y, { steps: 8 });
    await window.mouse.up();
    await expect.poll(middle).not.toBe(split);
    expect(Math.abs((await middle()) - (x - 120))).toBeLessThanOrEqual(4);
    expect((await box(first)).x).toBe(cellAt);
    await expect(changed).not.toBeInViewport();

    // A double click on the pointer goes to its column, and the split stays.
    const dragged = await middle();
    await pointer.dblclick();
    await expect(changed).toBeInViewport({ ratio: 1 });
    expect(await middle()).toBe(dragged);

    // A double click on the divider at the unchanged row, which has no pointer, gives an even split.
    const unchanged = await box(
      grid.getByRole("gridcell", { name: "c01-value-of-row-2", exact: true }).first(),
    );
    const strip = await box(gridDivider(grid));
    await window.mouse.dblclick(strip.x + strip.width / 2, unchanged.y + unchanged.height / 2);
    await expect.poll(middle).not.toBe(dragged);
    const panes = await Promise.all(
      (["left", "right"] as const).map(
        async (side) => (await box(grid.locator(`.body .pane.${side}`))).width,
      ),
    );
    expect(Math.abs(panes[0]! - panes[1]!)).toBeLessThanOrEqual(2);
  });
});
/**
 * Thirty columns keyed on c01, whose first row differs in the columns `changed`
 * names: a changed row with changed columns past both edges of a pane. The
 * other `rows - 1` rows are the same in both files.
 */
function placeSpreadPair(changed: string[], rows = 2): { left: string; right: string } {
  const names = Array.from({ length: 30 }, (_, at) => `c${String(at + 1).padStart(2, "0")}`);
  const row = (id: number, differ: string[]): string =>
    names
      .map((name) => (differ.includes(name) ? `${name}-new` : `${name}-value-of-row-${id}`))
      .join(",");
  const header = names.join(",");
  const left = join(WORKSPACE, "spread-left.csv");
  const right = join(WORKSPACE, "spread-right.csv");
  const same = Array.from({ length: rows - 1 }, (_, at) => `${row(at + 2, [])}\n`).join("");
  writeFileSync(left, `${header}\n${row(1, [])}\n${same}`);
  writeFileSync(right, `${header}\n${row(1, changed)}\n${same}`);
  return { left, right };
}

/** The grid's part of the [[pane divider]], which holds the [[column pointer]]s. */
function gridDivider(grid: FrameLocator): Locator {
  return grid.locator('.body > [data-testid="pane-divider"]');
}

/** The [[column pointer]] in the divider's lane for `way`, while it shows. */
function pointerAt(grid: FrameLocator, way: "left" | "right"): Locator {
  return grid
    .locator(`.colpointer:not([hidden]) .pointerlane.${way}:not([hidden])`)
    .and(grid.getByTestId("column-pointer"));
}

/**
 * Check that `pointer`, a [[column pointer]], is in the grid's divider, in
 * the half for its `way`, as tall as the row of `cell` and level with it, and
 * over no cell of either pane (ADR-0100).
 */
async function expectInDivider(
  grid: FrameLocator,
  pointer: Locator,
  way: "left" | "right",
  cell: Locator,
): Promise<void> {
  const lane = await box(pointer);
  const divider = await box(gridDivider(grid));
  const half = divider.x + divider.width / 2;
  expect(lane.x).toBeGreaterThanOrEqual(divider.x);
  expect(lane.x + lane.width).toBeLessThanOrEqual(divider.x + divider.width);
  if (way === "left") {
    expect(lane.x + lane.width).toBeLessThanOrEqual(half + 1);
  } else {
    expect(lane.x).toBeGreaterThanOrEqual(half - 1);
  }
  const row = await box(
    cell.locator("xpath=ancestor::div[contains(concat(' ', @class, ' '), ' row ')][1]"),
  );
  expect(Math.abs(lane.y - row.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(lane.height - row.height)).toBeLessThanOrEqual(1);
  const leftPane = await box(grid.locator(".body .pane.left"));
  const rightPane = await box(grid.locator(".body .pane.right"));
  expect(leftPane.x + leftPane.width).toBeLessThanOrEqual(lane.x);
  expect(rightPane.x).toBeGreaterThanOrEqual(lane.x + lane.width);
}

/**
 * Hover `pointer`, a [[column pointer]], until its hover card opens, and check
 * that the card says `lines`, its heading first. A mouse move that the UI
 * suite's window sends now and then can take the mouse off the chevron during
 * the wait, so the mouse goes off and on again, as the switch cards' tests do.
 */
async function expectPointerCard(
  grid: FrameLocator,
  pointer: Locator,
  lines: string[],
): Promise<void> {
  const card = grid.locator("#barcard");
  await expect(async () => {
    await grid.locator(".paths").hover();
    await pointer.hover();
    await expect(card).toBeVisible({ timeout: 5_000 });
    await expect(card.locator(".filterhelphead, .copytipsays")).toHaveText(lines, { timeout: 500 });
  }).toPass();
}

/**
 * With c02 pinned, a [[column pointer]] never names a pinned column: c03,
 * scrolled behind the run, is past the left edge; c02, changed but pinned, is
 * never named (ADR-0096). The left lane's card opens over the left pane.
 */
test("a column pointer never names a pinned column", async ({ app, window }) => {
  await resize(app, window, ROOMY);
  const { left, right } = placeSpreadPair(["c02", "c03", "c15", "c30"]);
  const grid = await compareFiles(window, left, right);
  await header(grid, "c02").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin c02" }).click();
  await expect(header(grid, "c02").getByRole("button", { name: "Unpin c02" })).toBeVisible();

  await expect(pointerAt(grid, "right")).toHaveText("›");
  await expect(pointerAt(grid, "left")).toHaveCount(0);
  await expectPointerCard(grid, pointerAt(grid, "right"), [
    "c15",
    "and 1 more changed column to the right · Click to go to c15",
  ]);
  await pointerAt(grid, "right").click();

  // At c15: c03 is behind the pinned run, so past the left edge, and c30 past the right.
  await expect(pointerAt(grid, "left")).toHaveText("‹");
  await expect(pointerAt(grid, "right")).toHaveText("›");
  await expectPointerCard(grid, pointerAt(grid, "left"), ["c03", "Click to go to c03"]);
  const divider = await box(gridDivider(grid));
  const card = await box(grid.locator("#barcard"));
  expect(card.x + card.width).toBeLessThanOrEqual(divider.x + 1);
  await expectPointerCard(grid, pointerAt(grid, "right"), ["c30", "Click to go to c30"]);
});

/**
 * One spread pair: its checks are steps. The step that sets a theme comes last.
 */
test("a row with changes off both sides shows both arrows", async ({ app, window }) => {
  await resize(app, window, ROOMY);
  const { left, right } = placeSpreadPair(["c02", "c15", "c30"]);
  const grid = await compareFiles(window, left, right);

  /**
   * A row with changed columns off screen on both sides shows both arrows, each
   * in its own lane of that row's part of the divider (ADR-0100).
   */
  await test.step("a row with changes off both sides shows both arrows", async () => {
    await expect(pointerAt(grid, "right")).toBeVisible();
    await expect(pointerAt(grid, "left")).toHaveCount(0);
    await expect(async () => {
      await pointerAt(grid, "right").click();
      await expect(pointerAt(grid, "left")).toBeVisible({ timeout: 500 });
    }).toPass();
    const row = grid.getByRole("gridcell", { name: "c15-new", exact: true });
    await expectInDivider(grid, pointerAt(grid, "left"), "left", row);
    await expectInDivider(grid, pointerAt(grid, "right"), "right", row);
  });

  /**
   * A narrow pane shows the same chevrons, `‹` and `›`, as a wide one, and the
   * two do not overlap. A pointer is in the editor's ink with no box at rest. In
   * a high-contrast theme the hovered lane has no fill and the theme's contrast
   * border (ADR-0100).
   */
  await test.step("in a narrow pane, the column pointers are the same chevrons, in the editor's ink at rest, and with the contrast border on hover in a high-contrast theme", async () => {
    await resize(app, window, NARROW_PANES);
    await expect(pointerAt(grid, "right")).toHaveText("›");
    // Each click goes to the nearest change past the right edge, until one is past the left too.
    await expect(async () => {
      await pointerAt(grid, "right").click();
      await expect(pointerAt(grid, "left")).toBeVisible({ timeout: 500 });
    }).toPass();
    await expect(pointerAt(grid, "left")).toHaveText("‹");
    await expect(pointerAt(grid, "right")).toHaveText("›");
    const start = await box(pointerAt(grid, "left"));
    const end = await box(pointerAt(grid, "right"));
    expect(start.x + start.width).toBeLessThanOrEqual(end.x);

    // At rest: the editor's ink, no fill, no border.
    await grid.locator(".paths").hover();
    const pointer = pointerAt(grid, "right");
    await expect(pointer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(pointer).toHaveCSS("border-top-style", "none");
    await expect(pointer).toHaveCSS("color", await tokenInk(pointer, "--vscode-foreground"));

    // In a high-contrast theme, the hovered lane has no fill and the contrast border.
    try {
      userSettings({ "workbench.colorTheme": "Default High Contrast" });
      await expect
        .poll(() =>
          grid.locator("body").evaluate((body) => body.classList.contains("vscode-high-contrast")),
        )
        .toBe(true);
      await pointer.hover();
      await expect(pointer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(pointer).toHaveCSS("outline-style", "solid");
      await expect(pointer).toHaveCSS(
        "outline-color",
        await tokenInk(pointer, "--vscode-contrastBorder"),
      );
    } finally {
      userSettings();
    }
  });
});
