/** The comparison's UI tests: the marks of a difference: rings, fills, inks, row-number marks and column pointers. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { placeWidePair, UNEVEN_BLOCK } from "./files.ts";
import {
  differencesOnly,
  counted,
  expect,
  resize,
  runCommand,
  statusTab,
  viewLit,
  expectBarLook,
  expectPageTabLook,
  tokenInk,
  test,
  userSettings,
  PACE,
  WORKSPACE,
} from "./vscode.ts";
import {
  expectRing,
  expectWave,
  inkAlong,
  inkIn,
  inkOnScreen,
  pngSize,
  rgbOf,
} from "./pixels.ts";
import type { InkLines, Rgb, Side } from "./pixels.ts";
import {
  COUNTS,
  SCROLLS,
  RED,
  GREEN,
  expectBold,
  expectNotBold,
  expectMarkedCharacter,
  numberBeside,
  inLightModern,
  comparePair,
  NARROW_PANES,
  ROOMY,
  UNLIT,
  background,
  compare,
  runs,
  compareFiles,
  header,
  rowIs,
  press,
  box,
} from "./comparison-shared.ts";

/**
 * A changed cell's ring is on the grid lines (ADR-0025, "one line on each
 * edge"). Two changed cells that touch share one 1px line. No ring is open on
 * a side, also at the header, at a collapsed run's bar, at a pane's edge and
 * at the pinned seam. The test counts the pixels in the changed ink across
 * each side of each ring. It counts again after the rows are drawn from the
 * bottom up, with a column pinned, and with a column selected.
 *
 *     id  a    b    c
 *     1   ≠    ≠         a block of 2×2, under the header
 *     2   ≠    ≠
 *     3–5                one collapsed run
 *     6        ≠         alone, under the run's bar
 *     7             ≠    touching row 6's b at a corner only
 *     8…  ≠              one under the other, to the end
 */
test("changed cells share one line on each edge, and every ring is closed", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const file = (side: string): string => {
    const rows = ["id,a,b,c", `1,${side}1a,${side}1b,same`, `2,${side}2a,${side}2b,same`];
    rows.push("3,same,same,same", "4,same,same,same", "5,same,same,same");
    rows.push(`6,same,${side}6b,same`, `7,same,same,${side}7c`);
    for (let row = 8; row <= 80; row += 1) {
      rows.push(`${row},${side}${row}a,same,same`);
    }
    return `${rows.join("\n")}\n`;
  };
  writeFileSync(join(WORKSPACE, "rings-left.csv"), file("L"));
  writeFileSync(join(WORKSPACE, "rings-right.csv"), file("R"));
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(
    window,
    join(WORKSPACE, "rings-left.csv"),
    join(WORKSPACE, "rings-right.csv"),
  );
  await differencesOnly(grid);
  // The switch's card closed, so it covers no cell.
  await window.keyboard.press("Escape");
  await expect(grid.getByRole("tooltip")).toBeHidden();
  const cell = (value: string): Locator =>
    grid.locator(".row .cell.diffcell").filter({ hasText: new RegExp(`^${value}$`) });
  await expect(cell("R1a")).toBeVisible();
  await expect(
    runs(grid).getByRole("button", { name: "3 unchanged rows", exact: true }),
  ).toBeVisible();
  // Each side rings its changed cells in its own ink (ADR-0086).
  const inkOf = async (value: string): Promise<Rgb> =>
    rgbOf(await cell(value).evaluate((element) => getComputedStyle(element).borderRightColor));
  const inks: Record<string, Rgb> = { L: await inkOf("L1a"), R: await inkOf("R1a") };
  const ringsClosed = async (): Promise<void> => {
    // Off the grid, so no cell is shaded under the pointer.
    await window.mouse.move(0, 0);
    for (const side of ["L", "R"]) {
      for (const value of ["1a", "1b", "2a", "2b", "6b", "7c", "8a", "9a"]) {
        await expectRing(window, cell(`${side}${value}`), inks[side]!, `${side}${value}`);
      }
    }
  };
  await ringsClosed();

  // Down to the end and back. The rows at the top are drawn again, now after
  // the rows under them.
  const body = await box(cell("R8a"));
  await window.mouse.move(body.x + 20, body.y + 10);
  await expect(async () => {
    await window.mouse.wheel(0, 1_000);
    await expect(cell("R1a")).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await expect(async () => {
    await window.mouse.wheel(0, -1_000);
    await expect(cell("R1a")).toBeVisible({ timeout: 500 });
  }).toPass();
  await ringsClosed();

  // Pinned, a is at the pane's edge and before the seam, and b is after it.
  await header(grid, "a").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin a" }).click();
  await expect(header(grid, "a").getByRole("button", { name: "Unpin a" })).toBeVisible();
  await ringsClosed();

  // Selected, b has the selection's 2px edges inside its rings.
  await header(grid, "b").click();
  await expect(cell("R1b")).toHaveClass(/\bpicked\b/);
  await ringsClosed();
});

/**
 * An [[unimportant difference]] is marked with a wavy underline in --minor, not
 * a solid line: a box says "changed" and a wave says "unimportant", so a reader
 * who cannot tell red from green tells them apart by shape (ADR-0086). The wave
 * belongs to the cell, so it runs the cell's full width, and an empty cell
 * against a missing one has it too. The grid selection and the difference
 * cursor do not cover it, and a changed row's tint is under it. The test counts
 * the pixels in --minor along each cell's bottom, in the dark, light and
 * high-contrast themes.
 */
test("an unimportant cell draws a wavy underline across its full width, in every theme", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const left = join(WORKSPACE, "wave-left.csv");
  const right = join(WORKSPACE, "wave-right.csv");
  writeFileSync(left, "id,name,note,city\n1,Leeds,x,a\n2,York,,b\n3,Hull,z,c\n");
  // Row 3 is a changed row, as its city changed, and its name is padded.
  writeFileSync(right, 'id,name,note,city\n1,Leeds ,x,a\n2,York,"",b\n3,Hull ,z,d\n');
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, left, right);
  const padded = (side: "left" | "right"): Locator =>
    grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({ hasText: /^Leeds ?$/ });
  const tinted = (side: "left" | "right"): Locator =>
    grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({ hasText: /^Hull ?$/ });
  // Row 2's note: missing on the left, empty on the right.
  const blank = (side: "left" | "right"): Locator =>
    grid
      .locator(`.pane.${side} .row`)
      .filter({ hasText: "York" })
      .locator(".cell:not(.rownumber)")
      .nth(2);
  await expect(padded("right")).toBeVisible();
  await expect(blank("left")).toHaveText("");
  await expect(blank("right")).toHaveText("");
  await rowIs(grid, "d", "changed");
  const waved = async (what: string, cell: Locator): Promise<void> => {
    await expectWave(window, cell, await inkOnScreen(window, cell, "var(--minor)"), what, 0.9);
    const shadow = await cell.evaluate((element) => getComputedStyle(element).boxShadow);
    expect(shadow, `${what}: no solid line inset at the bottom`).not.toContain(
      await tokenInk(cell, "--minor"),
    );
  };
  const allWaved = async (theme: string): Promise<void> => {
    // Off the grid, so no cell is shaded under the pointer.
    await window.mouse.move(0, 0);
    for (const side of ["left", "right"] as const) {
      await waved(`${theme}, ${side}, a padded value`, padded(side));
      await waved(`${theme}, ${side}, an empty cell against a missing one`, blank(side));
      await waved(`${theme}, ${side}, in a changed row`, tinted(side));
    }
  };
  await allWaved("dark");

  // Selected, the cell is ringed and greyed, and the wave is over both.
  await padded("left").click();
  await expect(padded("left")).toHaveClass(/\bringed\b/);
  await window.mouse.move(0, 0);
  await waved("dark, selected", padded("left"));
  await window.keyboard.press("Escape");

  // The difference cursor's outline is round the changed row, and the wave is
  // inside it.
  // Row 3 is the only changed row, so one press of the cursor goes to it.
  await press(window, "Alt+F5");
  const cursor = grid.getByTestId("difference-cursor");
  await expect(async () => {
    expect(Math.abs((await box(cursor)).y - (await box(tinted("left"))).y)).toBeLessThanOrEqual(1);
  }, "the cursor is on Hull's row").toPass({ timeout: 10_000 * PACE });
  await window.mouse.move(0, 0);
  for (const side of ["left", "right"] as const) {
    await waved(`dark, ${side}, under the difference cursor`, tinted(side));
  }

  try {
    userSettings({ "workbench.colorTheme": "Default Light Modern" });
    await expect
      .poll(() => grid.locator("body").evaluate((body) => body.classList.contains("vscode-light")))
      .toBe(true);
    await allWaved("light");
    userSettings({ "workbench.colorTheme": "Default High Contrast" });
    await expect
      .poll(() =>
        grid.locator("body").evaluate((body) => body.classList.contains("vscode-high-contrast")),
      )
      .toBe(true);
    await allWaved("high contrast");
  } finally {
    userSettings();
  }
});

/**
 * In a high-contrast theme, each boxed mark is drawn on the grid lines, as a
 * changed cell's ring is (ADR-0025, "one line on each edge"). Where two marks
 * share an edge, the stronger one is drawn: the ring, then the orphan's solid
 * line, then the changed row's dashed line, then the grid line. The test
 * counts the lines in each ink along each shared edge, in two comparisons.
 * Then it pins the one-sided column and counts the lines along each side of
 * its cell.
 *
 *     id  a    b             id  a    b    c (right only)
 *     1                      1                  every row changed,
 *     2   ≠        changed   2        ≠         by its c
 *     3            removed   3
 *     4            removed
 *     5        ≠   changed
 *     6
 *     7   ≠        changed
 *     8
 */
test("in a high-contrast theme, marks that touch share one line, and the stronger one is drawn", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY);
  const write = (name: string, lines: string[]): string => {
    const path = join(WORKSPACE, name);
    writeFileSync(path, `${lines.join("\n")}\n`);
    return path;
  };
  const rows = (side: string, ids: number[]): string[] => [
    "id,a,b",
    ...ids.map((id) => {
      const a = id === 2 || id === 7 ? `${side}${id}a` : `${id}a`;
      const b = id === 5 ? `${side}${id}b` : `${id}b`;
      return `${id},${a},${b}`;
    }),
  ];
  const rowsLeft = write("marks-left.csv", rows("L", [1, 2, 3, 4, 5, 6, 7, 8]));
  const rowsRight = write("marks-right.csv", rows("R", [1, 2, 5, 6, 7, 8]));
  const columnLeft = write("column-left.csv", ["id,a,b", "1,1a,1b", "2,2a,L2b", "3,3a,3b"]);
  const columnRight = write("column-right.csv", [
    "id,a,b,c",
    "1,1a,1b,1c",
    "2,2a,R2b,2c",
    "3,3a,3b,3c",
  ]);
  await runCommand(window, "Refresh Explorer");
  const grid = await compareFiles(window, rowsLeft, rowsRight);
  await viewLit(grid, "All");
  userSettings({ "workbench.colorTheme": "Default High Contrast" });
  try {
    const cell = (side: "left" | "right", value: string): Locator =>
      grid
        .locator(`.pane.${side} .row .cell:not(.rownumber)`)
        .filter({ hasText: new RegExp(`^${value}$`) });
    await expect(cell("left", "8a")).toBeVisible();
    await expect
      .poll(() =>
        cell("left", "8a").evaluate(() => document.body.classList.contains("vscode-high-contrast")),
      )
      .toBe(true);
    const inkOf = (css: string): Promise<Rgb> => inkOnScreen(window, cell("left", "1a"), css);
    const inks = {
      changed: await inkOf("var(--changed-ink)"),
      removed: await inkOf("var(--removed-ink)"),
      added: await inkOf("var(--added-ink)"),
      grid: await inkOf("var(--vscode-editorWidget-border)"),
    };
    // Off the grid, so no cell is shaded under the pointer, and any card
    // closed, so it covers no cell.
    await window.mouse.move(0, 0);
    await window.keyboard.press("Escape");
    await expect(grid.getByRole("tooltip")).toBeHidden();
    const along = (at: Locator, side: Side, ink: keyof typeof inks): Promise<InkLines> =>
      inkAlong(window, at, side, inks[ink]);
    const oneLine = { solid: 1, touched: 1 };

    // Two removed rows: one line between them, and their ends on the pane's edge.
    expect(await along(cell("left", "3a"), "bottom", "removed"), "between rows 3 and 4").toEqual(
      oneLine,
    );
    expect(await along(cell("left", "3"), "left", "removed"), "at the pane's edge").toEqual(
      oneLine,
    );
    // A changed cell next to a removed row: the ring, not the orphan's line.
    expect(await along(cell("left", "3a"), "top", "changed"), "under L2a").toEqual(oneLine);
    expect((await along(cell("left", "3a"), "top", "removed")).touched, "under L2a").toBe(0);
    expect(await along(cell("left", "4b"), "bottom", "changed"), "over L5b").toEqual(oneLine);
    expect((await along(cell("left", "4b"), "bottom", "removed")).touched, "over L5b").toBe(0);
    // A changed row next to a removed row: the orphan's line, not the dashed one.
    expect(await along(cell("left", "3b"), "top", "removed"), "under row 2").toEqual(oneLine);
    expect((await along(cell("left", "3b"), "top", "changed")).touched, "under row 2").toBe(0);
    expect(await along(cell("left", "4a"), "bottom", "removed"), "over row 5").toEqual(oneLine);
    expect((await along(cell("left", "4a"), "bottom", "changed")).touched, "over row 5").toBe(0);
    // A changed row next to a plain row: the dashed line, on the grid line.
    for (const side of ["top", "bottom"] as const) {
      expect((await along(cell("left", "7b"), side, "changed")).touched, `row 7's ${side}`).toBe(1);
      expect((await along(cell("left", "7b"), side, "grid")).solid, `row 7's ${side}`).toBe(0);
    }
    // The row marks (ADR-0096): no fill, a box in the changed colour, dashed
    // for a changed row and solid for a removed one.
    const box = async (value: string): Promise<{ fill: string; style: string; ink: string }> =>
      (await numberBeside(grid, cell("left", value))).evaluate((number) => {
        const line = getComputedStyle(number.closest(".row")!, "::after");
        return {
          fill: getComputedStyle(number).backgroundColor,
          style: line.borderTopStyle,
          ink: line.borderTopColor,
        };
      });
    const changedInk = await tokenInk(cell("left", "1a"), "--changed-ink");
    expect(await box("7b"), "row 7's number").toEqual({
      fill: UNLIT,
      style: "dashed",
      ink: changedInk,
    });
    expect(await box("3a"), "row 3's number").toEqual({
      fill: UNLIT,
      style: "solid",
      ink: changedInk,
    });
    // A changed character stays turned over in the contrast border, not bold (ADR-0110).
    const turned = cell("left", "L2a").locator(".edit");
    await expect(turned).toHaveText("L");
    await expect(cell("left", "L2a").locator(".gap"), "no gap mark in a cell").toHaveCount(0);
    await expect(turned).toHaveCSS("background-color", changedInk);
    await expect(turned).toHaveCSS("-webkit-text-stroke-width", "0px");

    await runCommand(window, "View: Close Editor");
    const column = await compareFiles(window, columnLeft, columnRight);
    const added = (value: string): Locator =>
      column.locator(".pane.right .row .cell").filter({ hasText: new RegExp(`^${value}$`) });
    await expect(added("3c")).toBeVisible();
    await window.mouse.move(0, 0);
    // The added column: one line between its cells, down the column, over the
    // changed rows' dashed lines.
    for (const value of ["1c", "2c"]) {
      expect(await along(added(value), "bottom", "added"), `under ${value}`).toEqual(oneLine);
      expect((await along(added(value), "bottom", "changed")).touched, `under ${value}`).toBe(0);
    }
    // A changed cell beside the added column: the ring.
    expect(await along(added("2c"), "left", "changed"), "beside R2b").toEqual(oneLine);
    expect((await along(added("2c"), "left", "added")).touched, "beside R2b").toBe(0);

    // Pinned, the added column is at the pane's edge and before the seam: each
    // side is still one line. Under the header, the header's cell is boxed on
    // its own, as a row is beside a collapsed run's bar.
    await header(column, "c").getByRole("button", { name: "⋮" }).click();
    await column.getByRole("menuitem", { name: "Pin c" }).click();
    await expect(header(column, "c").getByRole("button", { name: "Unpin c" })).toBeVisible();
    await window.mouse.move(0, 0);
    for (const side of ["right", "bottom", "left"] as const) {
      expect(await along(added("1c"), side, "added"), `1c's ${side}, pinned`).toEqual(oneLine);
    }
  } finally {
    userSettings();
  }
});

/**
 * A column only one file has differs on every row both files have (ADR-0031),
 * so no row is unchanged. The comparison opens on its differences (ADR-0012),
 * and they are every row, with every value of the column. No row is
 * unchanged, so the unchanged switch is disabled.
 */
test("a column only one file has changes every row", async ({ window }) => {
  const left = join(WORKSPACE, "new-column-left.csv");
  const right = join(WORKSPACE, "new-column-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n3,cy\n");
  writeFileSync(right, "id,name,region\n1,ann,north\n2,bob,south\n3,cy,east\n");
  const grid = await compareFiles(window, left, right);

  for (const region of ["north", "south", "east"]) {
    await expect(grid.getByRole("gridcell", { name: region, exact: true })).toBeVisible();
  }
  await counted(grid, { changed: 3, added: 0, removed: 0, unchanged: 0 });
  await viewLit(grid, "All");
});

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

/** How many lines the text of `cell` is drawn on. */
function linesOf(cell: Locator): Promise<number> {
  return cell.evaluate((held) => {
    const range = document.createRange();
    range.selectNodeContents(held);
    return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
  });
}

/**
 * In Light Modern, the value peek's changed marks take their side's colour as
 * the cells do (ADR-0086): the gap the left value has in red, the characters
 * the right value changed in green and bold, with no fill (ADR-0110).
 */
test("the value peek draws each side's changed characters in that side's colour", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const peek = grid.getByRole("dialog", { name: "Full value of price" });
  await grid.getByRole("gridcell", { name: "45", exact: true }).click();
  await window.keyboard.press("Enter");
  await expect(peek).toBeFocused();

  const leftInk = await tokenInk(peek.locator(".peekside.left"), "--changed-ink");
  const rightInk = await tokenInk(peek.locator(".peekside.right"), "--changed-ink");
  expect(leftInk).not.toBe(rightInk);

  const gap = peek.locator(".peekside.left .peekedit");
  const edit = peek.locator(".peekside.right .peekedit");
  expect(await gap.evaluate((el) => getComputedStyle(el).boxShadow)).toContain(leftInk);
  await expectMarkedCharacter(edit, rightInk);
});

/**
 * A changed cell is the strongest mark (ADR-0025's ring amendment): ringed in
 * the changed ink, a shape no orphan row's cell has, on a pale fill that is not
 * weaker than an orphan row's (ADR-0110).
 */
test("a changed cell is ringed in the changed ink, on a fill not weaker than an orphan row's", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  const changed = grid.getByRole("gridcell", { name: "45", exact: true });
  const removed = grid.getByRole("gridcell", { name: "A-1003", exact: true });

  const changedMark = await markOf(changed);
  expect(changedMark.right).toBe(changedMark.changedInk);
  expect(changedMark.bottom).toBe(changedMark.changedInk);

  const removedMark = await markOf(removed);
  expect(removedMark.right).not.toBe(removedMark.changedInk);
  expect(removedMark.bottom).not.toBe(removedMark.changedInk);
  expect(removedMark.fillOnPage).toBeGreaterThan(1);
  expect(removedMark.fillOnPage).toBeLessThanOrEqual(changedMark.fillOnPage);
});

/**
 * In Dark Modern, a removed row's cells and an added row's cells have the fills
 * that show them against the page (ADR-0105): `#3c2723` and `#1c3024`.
 */
test("in a dark theme, a removed row and an added row have the ADR-0105 fills", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expect(grid.locator("body")).toHaveClass(/\bvscode-dark\b/);
  const cell = (side: "left" | "right", status: "removed" | "added"): Locator =>
    grid.locator(`.pane.${side} .row.s-${status} .cell:not(.rownumber):not(.void)`).first();
  await expect(cell("left", "removed")).toHaveCSS("background-color", "rgb(60, 39, 35)");
  await expect(cell("right", "added")).toHaveCSS("background-color", "rgb(28, 48, 36)");
});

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
 * A side that only lost characters (`Iver Chemical` against `Iver Chemicals`)
 * keeps the usual ink and weight and draws no gap mark (ADR-0110); its fill and
 * ring stay, and the other side shows the extra character in its ink and bold.
 * A cell where both sides changed characters keeps them marked on both sides.
 */
test("in Light Modern, a cell whose side only lost characters has no gap mark", async ({
  window,
}) => {
  await inLightModern(
    window,
    "lost",
    {
      left: "id,name,city\n1,Iver Chemical,Leeds\n",
      right: "id,name,city\n1,Iver Chemicals,Leads\n",
    },
    async (grid) => {
      const changed = (side: "left" | "right", text: RegExp): Locator =>
        grid.locator(`.pane.${side} .row .cell.diffcell`).filter({ hasText: text });
      const left = changed("left", /^Iver Chemical$/);
      const right = changed("right", /^Iver Chemicals$/);
      await expect(left.locator(".gap")).toHaveCount(0);
      await expect(left.locator(".edit")).toHaveCount(0);
      await expect(left).not.toHaveCSS("color", RED.ink);
      await expectNotBold(left);
      await expect(left).toHaveCSS("background-color", RED.fill);
      await expect(left).toHaveCSS("border-right-color", RED.ink);
      await expect(right.locator(".edit")).toHaveText("s");
      await expectMarkedCharacter(right.locator(".edit"), GREEN.ink);
      for (const [side, colours] of [
        ["left", RED],
        ["right", GREEN],
      ] as const) {
        const city = changed(side, /^Le[ae]ds$/);
        await expect(city.locator(".gap"), `${side} city`).toHaveCount(0);
        await expectMarkedCharacter(city.locator(".edit"), colours.ink, `${side} city`);
      }
    },
  );
});

/**
 * A changed value that the character diff leaves whole (`pending` against
 * `hh`, which share nothing) has no marked character. All of its text is in
 * its side's ink and bold (ADR-0110); a value that is not changed is not.
 */
test("in Light Modern, a changed cell that stays whole is all in its side's ink and bold", async ({
  window,
}) => {
  await inLightModern(
    window,
    "whole-cell",
    {
      left: "id,status\n1,pending\n2,same\n",
      right: "id,status\n1,hh\n2,same\n",
    },
    async (grid) => {
      for (const [side, text, colours] of [
        ["left", "pending", RED],
        ["right", "hh", GREEN],
      ] as const) {
        const whole = grid
          .locator(`.pane.${side} .row .cell:not(.rownumber)`)
          .filter({ hasText: new RegExp(`^${text}$`) });
        await expect(whole.locator(".edit"), `${side} marks`).toHaveCount(0);
        await expect(whole, `${side} ink`).toHaveCSS("color", colours.ink);
        await expectBold(whole, `${side} weight`);
      }
      const same = grid.locator(".pane.left .row .cell").filter({ hasText: /^same$/ });
      await expectNotBold(same);
    },
  );
});

/**
 * A changed value as wide as its column (its column's longest value) stays on
 * one line: the bold does not make it wider, so it does not wrap (ADR-0110).
 * Here `Acme Metals1` with its bold `1`, and `907,568,409`, which changed
 * whole and is all bold.
 */
test("a changed value as wide as its column stays on one line", async ({ window }) => {
  const grid = await comparePair(window, "near-width", {
      // Only `id` is unique, so it is the key that pairs the rows.
      left: "id,co,n\n1,Acme Metals,5\n2,Borel Ltd,620713\n3,Corin,5\n4,Corin,6\n",
      right: "id,co,n\n1,Acme Metals1,5\n2,Borel Ltd,907568409\n3,Corin,5\n4,Corin,6\n",
  });
  for (const value of ["Acme Metals1", "907,568,409"]) {
    const changed = grid
      .locator(".pane.right .row .cell.diffcell")
      .filter({ hasText: new RegExp(`^${value}$`) });
    await expectBold(value === "907,568,409" ? changed : changed.locator(".edit"), value);
    expect(await linesOf(changed), value).toBe(1);
  }
});

/**
 * The [[row mark]] (ADR-0096): a changed row's number on both panes takes its
 * pane's changed-cell fill and ink, bold. An orphan row's cells keep their
 * orphan fill, and its number has the bar of the next test (ADR-0105). The
 * side without the row has no number and no mark, and an unchanged row's
 * number is plain. Selected, a marked number is not greyed.
 */
test("a changed row is marked at its numbers, and the side without an orphan row has no number", async ({
  window,
}) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await window.mouse.move(0, 0);
  const cell = (side: "left" | "right", value: string): Locator =>
    grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({
      hasText: new RegExp(`^${value}$`),
    });
  const marked = async (number: Locator, side: "left" | "right", what: string): Promise<void> => {
    await expect(number, what).toHaveCSS("background-color", await tokenInk(number, "--changed"));
    await expect(number, what).toHaveCSS("color", await tokenInk(number, `--changed-${side}-ink`));
    await expect(number, what).toHaveCSS("font-weight", "700");
  };

  // A changed row: marked on both panes, its unchanged cells blank.
  for (const side of ["left", "right"] as const) {
    await marked(await numberBeside(grid, cell(side, "Dunmore Bros")), side, `A-1004, ${side}`);
    await expect(cell(side, "Dunmore Bros"), `A-1004's name, ${side}`).toHaveCSS(
      "background-color",
      UNLIT,
    );
  }
  // A removed row: on the left, its cells in the orphan fill; on the right, no
  // number and no mark.
  const removed = cell("left", "Corvid Foods");
  expect(await background(removed)).not.toBe(UNLIT);
  const gap = await removed.evaluate((found) => found.closest(".row")!.getAttribute("data-at"));
  const missing = grid.locator(`.pane.right .numbers .row[data-at="${gap}"] .rownumber`);
  await expect(missing).toHaveText("");
  expect(await background(missing)).not.toBe(await tokenInk(missing, "--changed"));
  await expect(missing).toHaveCSS("font-weight", "400");
  // An added row: on the right, its cells in the orphan fill.
  const added = cell("right", "Unrelated Trading");
  expect(await background(added)).not.toBe(UNLIT);
  // An unchanged row: a plain number.
  const plain = await numberBeside(grid, cell("left", "Acme Metals"));
  await expect(plain).toHaveCSS("font-weight", "400");
  expect(await background(plain)).not.toBe(await tokenInk(plain, "--changed"));

  // Selected, the changed row's number keeps its mark and takes no grey.
  const number = await numberBeside(grid, cell("left", "Dunmore Bros"));
  await number.click();
  await expect(grid.locator(".pane.left .track .row.picked")).toHaveCount(1);
  await marked(number, "left", "A-1004, selected");
  await expect(number).toHaveCSS("box-shadow", "none");
});

/**
 * In Dark Modern and in Light Modern, an orphan row's number has no fill
 * (ADR-0105): it is in its side's orphan ink, regular, with a 4px bar in that
 * ink at its left edge. The removed row's on the left pane, the added row's on
 * the right. On the same grid, a changed row's number keeps the changed fill,
 * the changed ink and bold, so red or green at the number means "changed" only
 * when it is filled. Selected, an orphan row's number keeps its bar and takes
 * no grey, as a changed row's number does.
 *
 *     id  name                 id  name
 *     1   Acme                 1   Acme
 *     2   Borel     changed    2   Borel1
 *     3   Corvid    removed
 *                   added      4   Zeta
 */
test("an orphan row's number has a bar in its side's ink, and a changed row's number its fill", async ({
  window,
}) => {
  const files = {
    left: "id,name\n1,Acme\n2,Borel\n3,Corvid\n",
    right: "id,name\n1,Acme\n2,Borel1\n4,Zeta\n",
  };
  const check = async (grid: FrameLocator, theme: string): Promise<void> => {
    const cell = (side: "left" | "right", value: string): Locator =>
      grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({
        hasText: new RegExp(`^${value}$`),
      });
    const barred = async (number: Locator, status: string, what: string): Promise<void> => {
      const ink = await tokenInk(number, `--${status}-ink`);
      await expect(number, what).toHaveCSS("background-color", UNLIT);
      await expect(number, what).toHaveCSS("color", ink);
      await expect(number, what).toHaveCSS("font-weight", "400");
      await expect(number, what).toHaveCSS("box-shadow", `${ink} 4px 0px 0px 0px inset`);
    };
    await expect(cell("left", "Corvid")).toBeVisible();
    await window.mouse.move(0, 0);
    for (const [side, value, status] of [
      ["left", "Corvid", "removed"],
      ["right", "Zeta", "added"],
    ] as const) {
      await barred(
        await numberBeside(grid, cell(side, value)),
        status,
        `${theme}, the ${status} row's number`,
      );
    }
    for (const side of ["left", "right"] as const) {
      const what = `${theme}, the changed row's number, ${side}`;
      const number = await numberBeside(grid, cell(side, side === "left" ? "Borel" : "Borel1"));
      await expect(number, what).toHaveCSS("background-color", await tokenInk(number, "--changed"));
      await expect(number, what).toHaveCSS(
        "color",
        await tokenInk(number, `--changed-${side}-ink`),
      );
      await expect(number, what).toHaveCSS("font-weight", "700");
      await expect(number, what).toHaveCSS("box-shadow", "none");
    }
    // Selected, the removed row's number keeps its bar and takes no grey.
    const removed = await numberBeside(grid, cell("left", "Corvid"));
    await removed.click();
    await expect(grid.locator(".pane.left .track .row.picked")).toHaveCount(1);
    await barred(removed, "removed", `${theme}, the removed row's number, selected`);
  };

  const grid = await comparePair(window, "bar", files);
  await expect(grid.locator("body")).toHaveClass(/\bvscode-dark\b/);
  await check(grid, "Dark Modern");
  await runCommand(window, "View: Close Editor");
  await inLightModern(window, "bar", files, (light) => check(light, "Light Modern"));
});

/**
 * With `captainGrid.rowNumbers` off, the [[row mark]] is a 4px stripe at the
 * pane's left edge (ADR-0096): on both panes of a changed row, in the side's
 * changed ink; on the side that has an orphan row, in its side's orphan ink,
 * in Dark Modern and in Light Modern, the same as the bar on its number
 * (ADR-0105); and on no unchanged row. A sideways scroll does not move it. In
 * a high-contrast theme every stripe, an orphan row's too, is in the theme's
 * changed colour. Turned on again, the numbers take the mark back, and a
 * sideways scroll does not move an orphan row's bar.
 */
test("with the row numbers off, a changed, an added and a removed row are marked by a stripe", async ({
  app,
  window,
}) => {
  await resize(app, window, SCROLLS);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await window.mouse.move(0, 0);
  const cell = (side: "left" | "right", value: string): Locator =>
    grid.locator(`.pane.${side} .row .cell:not(.rownumber)`).filter({
      hasText: new RegExp(`^${value}$`),
    });
  // The stripe on `side` in the row of the cell holding `value` on `from`.
  const stripeBeside = async (
    side: "left" | "right",
    value: string,
    from = side,
  ): Promise<Locator> => {
    const at = await cell(from, value)
      .first()
      .evaluate((found) => found.closest(".row")!.getAttribute("data-at"));
    return grid.locator(`.pane.${side} .stripes .stripe[data-at="${at}"]`);
  };
  const striped = async (
    stripe: Locator,
    side: "left" | "right",
    what: string,
    ink = `--changed-${side}-ink`,
  ): Promise<void> => {
    await expect(stripe, what).toHaveCSS("background-color", await tokenInk(stripe, ink));
    expect((await box(stripe)).width, what).toBe(4);
    const pane = await box(grid.locator(`.body .pane.${side}`));
    expect((await box(stripe)).x, what).toBe(pane.x);
  };
  // The removed row's stripe on the left and the added row's on the right, in
  // `removed` and `added`: their orphan inks where the theme draws fills.
  const orphansStriped = async (
    theme: string,
    removed = "--removed-ink",
    added = "--added-ink",
  ): Promise<void> => {
    await striped(
      await stripeBeside("left", "Corvid Foods"),
      "left",
      `${theme}, A-1003, left`,
      removed,
    );
    await striped(
      await stripeBeside("right", "Unrelated Trading"),
      "right",
      `${theme}, Z-7000, right`,
      added,
    );
  };
  // The row numbers still off, the theme `theme`, once the tab's body has `drawn`.
  const themed = async (theme: string, drawn: string): Promise<void> => {
    userSettings({ "captainGrid.rowNumbers": false, "workbench.colorTheme": theme });
    await expect
      .poll(() =>
        grid.locator("body").evaluate((body, want) => body.classList.contains(want), drawn),
      )
      .toBe(true);
  };

  try {
    userSettings({ "captainGrid.rowNumbers": false });
    await expect(grid.locator(".pane .stripes .stripe").first()).toBeAttached({
      timeout: 10_000 * PACE,
    });
    for (const side of ["left", "right"] as const) {
      await striped(await stripeBeside(side, "Dunmore Bros"), side, `A-1004, ${side}`);
    }
    await orphansStriped("Dark Modern");
    await expect(await stripeBeside("right", "Corvid Foods", "left"), "A-1003, right").toHaveCount(
      0,
    );
    await expect(
      await stripeBeside("left", "Unrelated Trading", "right"),
      "Z-7000, left",
    ).toHaveCount(0);
    for (const side of ["left", "right"] as const) {
      await expect(await stripeBeside(side, "Acme Metals"), `A-1001, ${side}`).toHaveCount(0);
    }

    // Scrolled sideways, the stripe stays at the pane's edge.
    const stripe = await stripeBeside("left", "Dunmore Bros");
    const scrolling = cell("left", "Dunmore Bros");
    const before = {
      stripe: await box(stripe),
      slid: (await box(scrolling)).x,
    };
    await window.mouse.move(before.stripe.x + 200, before.stripe.y);
    await window.mouse.wheel(300, 0);
    await expect.poll(async () => (await box(scrolling)).x).toBeLessThan(before.slid - 50);
    expect((await box(stripe)).x).toBe(before.stripe.x);

    // In Light Modern, an orphan row's stripe is in its side's orphan ink too.
    await themed("Default Light Modern", "vscode-light");
    await orphansStriped("Light Modern");

    // In a high-contrast theme, every stripe is in the theme's changed colour,
    // an orphan row's too.
    await themed("Default High Contrast", "vscode-high-contrast");
    const contrast = "--vscode-contrastActiveBorder";
    await expect(stripe).toHaveCSS("background-color", await tokenInk(stripe, contrast));
    await orphansStriped("High Contrast", contrast, contrast);
  } finally {
    userSettings();
  }
  // Turned on again, the stripes go and the number is the mark once more.
  await expect(grid.locator(".pane .stripes .stripe")).toHaveCount(0, {
    timeout: 10_000 * PACE,
  });
  const number = await numberBeside(grid, cell("left", "Dunmore Bros"));
  await expect(number).toHaveCSS("font-weight", "700");

  // Scrolled to the right above, and then back to the left, the removed row's
  // number has its bar at the pane's edge (ADR-0105).
  const bar = await numberBeside(grid, cell("left", "Corvid Foods"));
  const ink = await tokenInk(bar, "--removed-ink");
  const edge = (await box(grid.locator(".body .pane.left"))).x;
  const slid = (await box(cell("left", "Corvid Foods"))).x;
  const atEdge = async (scrolled: string): Promise<void> => {
    await expect(bar, scrolled).toHaveCSS("box-shadow", `${ink} 4px 0px 0px 0px inset`);
    expect((await box(bar)).x, scrolled).toBe(edge);
  };
  await atEdge("scrolled to the right");
  await window.mouse.wheel(-300, 0);
  await expect.poll(async () => (await box(cell("left", "Corvid Foods"))).x).toBeGreaterThan(slid);
  await atEdge("scrolled back to the left");
});

/**
 * On a changed row whose changed cell is off screen, a [[column pointer]] in
 * the [[pane divider]]'s lane for its way is a chevron in its row, over no
 * cell, and its hover card names the column and opens over the pane it points
 * to (ADR-0100). The card closes when the mouse leaves. A click takes both
 * panes sideways to it, closes the card, the pointer goes away, and the
 * selection stays where it was.
 */
test("a column pointer names an off-screen changed column and goes to it", async ({ window }) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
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
});

/**
 * While the mouse is on a [[column pointer]], its row's cells in both panes
 * take the cell hover wash (`--hovered`), so the user sees which row the arrow
 * is for. The wash goes when the mouse leaves. Another row is never lit.
 */
test("a column pointer lights its row in both panes while the mouse is on it", async ({
  window,
}) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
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
 * A press on a [[column pointer]] is the divider's too (ADR-0100): one that
 * moves 3px or more drags the split and leaves the panes where they were
 * sideways. A double click on a pointer is two clicks on it: the panes go to
 * its column and the split stays. A double click on the divider where there
 * is no pointer gives an even split.
 */
test("a drag from a column pointer moves the split and not the panes", async ({ window }) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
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

/**
 * A press on a [[column pointer]] that has not moved is not yet a drag
 * (ADR-0100): its card stays open, its row stays lit, and the tab shows no
 * resize cursor. Its release goes to the column.
 */
test("a press on a column pointer keeps its card and its lit row until it moves", async ({
  window,
}) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const cells = grid.getByRole("gridcell", { name: "c01-value-of-row-1", exact: true });
  const changed = grid.getByRole("gridcell", { name: "y1", exact: true });
  const pointer = pointerAt(grid, "right");
  const washed = (cell: Locator): Promise<string> =>
    cell.evaluate((el) => getComputedStyle(el).getPropertyValue("--mark-hover").trim());
  await expectPointerCard(grid, pointer, ["c30", "Click to go to c30"]);

  await window.mouse.down();
  // Long enough for a card that was told the mouse left to close.
  await window.waitForTimeout(500);
  await expect(grid.locator("#barcard")).toBeVisible();
  expect(await washed(cells.first())).toContain("inset");
  expect(await washed(cells.last())).toContain("inset");
  await expect(grid.locator("body")).not.toHaveClass(/\bdragging\b/);
  await expect(pointer).toHaveCSS("cursor", "pointer");

  await window.mouse.up();
  await expect(changed).toBeInViewport({ ratio: 1 });
});

/**
 * A press on a [[column pointer]] that moves 3px or more is not a click, in
 * any direction (ADR-0100): one that moves only up or down does not go to the
 * column, and it leaves the split where it was.
 */
test("a press on a column pointer that moves up or down is not a click", async ({ window }) => {
  const { left, right } = await placeWidePair(window);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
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
  // Long enough for a click to have moved the panes.
  await window.waitForTimeout(500);
  await expect(changed).not.toBeInViewport();
  expect((await box(gridDivider(grid))).x).toBe(split.x);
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
 * A row with changed columns off screen on both sides shows both arrows, each
 * in its own lane of that row's part of the divider (ADR-0100).
 */
test("a row with changes off both sides shows both arrows", async ({ app, window }) => {
  await resize(app, window, ROOMY);
  const { left, right } = placeSpreadPair(["c02", "c15", "c30"]);
  const grid = await compareFiles(window, left, right);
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
test("in a narrow pane, the column pointers are the same chevrons", async ({ app, window }) => {
  await resize(app, window, NARROW_PANES);
  const { left, right } = placeSpreadPair(["c02", "c15", "c30"]);
  const grid = await compareFiles(window, left, right);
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

/**
 * The header covers the [[column pointer]] of a row under it. A pointer whose
 * row is half under the header is cut at the header's lower edge, and its
 * part below still takes the mouse.
 */
test("the header covers the column pointer of a row under it", async ({ window }) => {
  const { left, right } = placeSpreadPair(["c30"], 60);
  const grid = await compareFiles(window, left, right);
  await expect(pointerAt(grid, "right")).toBeVisible();
  /** Scrolled down by `rows` rows: what the mouse finds above and below the header's lower edge. */
  const scrolled = (rows: number) =>
    grid.getByTestId("grid-scroll").evaluate(async (scroll, rows) => {
      const height = document
        .querySelector<HTMLElement>(".body .row")!
        .getBoundingClientRect().height;
      scroll.scrollTop = Math.round(rows * height);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const lane = document.querySelector<HTMLElement>(
        ".colpointer:not([hidden]) .pointerlane.right:not([hidden])",
      )!;
      const head = document.querySelector(".head")!.getBoundingClientRect();
      const box = lane.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const finds = (y: number): boolean => lane.contains(document.elementFromPoint(x, y));
      return {
        over: box.top < head.bottom,
        above: finds(Math.max(box.top, head.top) + 1),
        below: box.bottom > head.bottom + 2 && finds(head.bottom + 2),
      };
    }, rows);
  // Half under: the header covers the top of the pointer, and the rest still shows.
  expect(await scrolled(0.5)).toEqual({ over: true, above: false, below: true });
  // Fully under: the header covers all of it.
  expect(await scrolled(2)).toEqual({ over: true, above: false, below: false });
});

/**
 * In Light Modern, a column's `≠` count, its pressed border and the mark of a
 * column only one file has are neutral (ADR-0095): the count is one pill on
 * both panes, a pressed count is bordered in the editor's ink, and the `+` of
 * a one-sided column is in the editor's ink on its header, in Go to column and
 * in the filter's `[` list. The unimportant count has the same pill, with the
 * wave of an unimportant cell as its sign, in the editor's ink and clear of
 * its digits. Go to column's `≠` chip on the lit line has no gradient and its
 * text stays readable, and its unimportant count keeps its pill, its ink and
 * its wave there.
 */
test("in Light Modern, the column counts, pressed borders and one-sided marks are neutral", async ({
  window,
}) => {
  await inLightModern(
    window,
    "pressed",
    {
      left: "id,name,city\n1,Acme Metals,Leeds\n2,Borel Ltd,York\n",
      right: "id,name,city,extra\n1,Acme Metals1,Leeds ,x\n2,Borel Ltd,York,y\n",
    },
    async (grid) => {
      const ink = await tokenInk(grid.locator("body"), "--vscode-foreground");
      const count = (side: "left" | "right"): Locator =>
        grid.locator(`.pane.${side} .headers .differing.changed[data-key="name"]`);
      await expect(count("left")).toBeVisible();
      await expect(count("right")).toBeVisible();
      const look = (side: "left" | "right"): Promise<string[]> =>
        count(side).evaluate((el) => {
          const style = getComputedStyle(el);
          return [style.backgroundColor, style.color];
        });
      const left = await look("left");
      expect(left, "both panes' ≠ counts are one pill").toEqual(await look("right"));
      expect(left[1], "its text is the foreground").toBe(ink);
      expect([RED.fill, GREEN.fill], "its fill is neither side's").not.toContain(left[0]);

      await count("left").click();
      for (const side of ["left", "right"] as const) {
        await expect(count(side), `${side} count pressed`).toHaveClass(/\bon\b/);
        for (const edge of ["top", "right", "bottom", "left"]) {
          await expect(count(side), `${side} ${edge} border`).toHaveCSS(
            `border-${edge}-color`,
            ink,
          );
        }
      }
      await count("left").click();
      await expect(count("left")).not.toHaveClass(/\bon\b/);

      await expect(grid.locator(".headers .sidedmark").first(), "the + on the header").toHaveCSS(
        "color",
        ink,
      );

      const filter = grid.getByRole("textbox", { name: "Filter" });
      await filter.click();
      await filter.pressSequentially("[");
      const listed = grid.getByRole("listbox", { name: "Columns" });
      await expect(listed.locator(".sidedmark").first(), "the + in the filter's [ list").toHaveCSS(
        "color",
        ink,
      );
      await filter.press("Escape");
      await expect(listed).toBeHidden();

      await grid.getByRole("button", { name: "Go to column" }).click();
      const dialog = grid.getByRole("dialog", { name: "Go to column" });
      await expect(dialog.locator(".sidedmark").first(), "the + in Go to column").toHaveCSS(
        "color",
        ink,
      );
      await dialog.getByRole("textbox", { name: "Column name" }).fill("name");
      const chip = dialog.locator(".gotohit.picked .differing.changed");
      await expect(chip, "Go to column's chip on the lit line").toBeVisible();
      await expect(chip, "no gradient").toHaveCSS("background-image", "none");
      await expect(chip, "its text is not transparent").toHaveCSS("color", ink);
      const [fill, text] = await chip.evaluate((el) => [
        getComputedStyle(el).backgroundColor,
        getComputedStyle(el).color,
      ]);
      expect(fill, "its fill is opaque").not.toContain("/");
      // Computed colours come as `rgb(…)` or `color(srgb …)`, in 0-255 or 0-1.
      const luminance = (colour: string): number => {
        const unit = colour.startsWith("color(");
        const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => {
          const level = unit ? Number(part) : Number(part) / 255;
          return level <= 0.03928 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [light, dark] = [luminance(fill), luminance(text)].sort((a, b) => b - a);
      expect((light + 0.05) / (dark + 0.05), "its text is readable on its fill").toBeGreaterThan(
        4.5,
      );
      await window.keyboard.press("Escape");

      // A trailing space is an unimportant difference: the header has an
      // unimportant count, whose sign is the wave of an unimportant cell.
      const minor = grid.locator('.pane.left .headers .differing.minor[data-key="city"]');
      const sign = minor.locator(".wavesign");
      await expect(minor).toBeVisible();
      // A count says what it counts to a screen reader, not only its text.
      await expect(
        grid
          .getByRole("button", { name: "1 row differs unimportantly in this column", exact: true })
          .first(),
        "the unimportant count's name",
      ).toBeVisible();
      await expect(
        grid.getByRole("button", { name: "2 rows differ in this column", exact: true }).first(),
        "the changed count's name",
      ).toBeVisible();
      await expect(minor, "the unimportant count's ink is not amber").toHaveCSS("color", ink);
      await expect(minor, "the unimportant count's text is its numeral alone").toHaveText("1");
      await expect(sign, "the sign is hidden from a screen reader").toHaveAttribute(
        "aria-hidden",
        "true",
      );
      // One kind of count: the same pill as the changed count.
      const changed = grid.locator('.pane.left .headers .differing.changed[data-key="name"]');
      const pill = (at: Locator): Promise<[string, number]> =>
        at.evaluate((el) => [
          getComputedStyle(el).backgroundColor,
          el.getBoundingClientRect().height,
        ]);
      expect(await pill(minor), "the same fill and height as the changed count").toEqual(
        await pill(changed),
      );
      const waved = async (count: Locator, what: string): Promise<void> => {
        const drawn = count.locator(".wavesign");
        const onScreen = await inkOnScreen(window, drawn, ink);
        await expectWave(window, drawn, onScreen, `${what} in the editor's ink`, 0.6);
        expect(
          await count.evaluate((el) => getComputedStyle(el).boxShadow),
          `${what}: no solid line`,
        ).toBe("none");
        // The wave is beside the digits, not under them: with the digits'
        // glyphs made clear, no ink of the wave is in the digits' box. The box
        // is inside the count's border, which is in the ink when pressed.
        const host = (await count.boundingBox())!;
        const digits = await count.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el.lastChild!);
          const outer = el.getBoundingClientRect();
          const text = range.getBoundingClientRect();
          const top = Math.max(text.top, outer.top + 1);
          const bottom = Math.min(text.bottom, outer.bottom - 1);
          return {
            x: text.left - outer.left,
            y: top - outer.top,
            width: text.width,
            height: bottom - top,
          };
        });
        const clip = {
          x: host.x + digits.x,
          y: host.y + digits.y,
          width: digits.width,
          height: digits.height,
        };
        const inkOnDigits = async (): Promise<number> => {
          const png = await window.screenshot({ clip });
          return inkIn(png, { x: 0, y: 0, ...pngSize(png) }, onScreen);
        };
        expect(await inkOnDigits(), `${what}: the box holds the digits`).toBeGreaterThan(0);
        await count.evaluate((el) =>
          (el as HTMLElement).style.setProperty("-webkit-text-fill-color", "transparent"),
        );
        try {
          expect(await inkOnDigits(), `${what}: no ink of the wave on the digits`).toBe(0);
        } finally {
          await count.evaluate((el) =>
            (el as HTMLElement).style.removeProperty("-webkit-text-fill-color"),
          );
        }
      };
      await window.mouse.move(0, 0);
      await waved(minor, "the unimportant count");
      await minor.click();
      await expect(minor).toHaveClass(/\bon\b/);
      await window.mouse.move(0, 0);
      await waved(minor, "the pressed unimportant count");
      for (const edge of ["top", "right", "bottom", "left"]) {
        await expect(minor, `pressed unimportant count's ${edge} border`).toHaveCSS(
          `border-${edge}-color`,
          ink,
        );
      }
      const countFill = (await pill(changed))[0];
      await minor.click();
      await expect(minor).not.toHaveClass(/\bon\b/);

      // Go to column shows the same sign. On the lit line the chip keeps its
      // pill and the editor's ink, as the changed chip does, and has no solid
      // underline.
      await grid.getByRole("button", { name: "Go to column" }).click();
      await dialog.getByRole("textbox", { name: "Column name" }).fill("city");
      const litMinor = dialog.locator(".gotohit.picked .differing.minor");
      await expect(litMinor, "Go to column's unimportant count on the lit line").toBeVisible();
      await expect(litMinor, "its text is its numeral alone").toHaveText("1");
      await expect(litMinor, "the editor's ink").toHaveCSS("color", ink);
      await expect(litMinor, "the neutral pill").toHaveCSS("background-color", countFill);
      await waved(litMinor, "Go to column's lit unimportant count");
      await window.keyboard.press("Escape");
    },
  );
});

/**
 * In Light Modern, the two tabs of the status switch share one neutral ink
 * (ADR-0095, ADR-0101, ADR-0108): the lit tab has the ink border and fill of
 * the lit page tab and the editor's foreground, and the other tab no border,
 * no fill and the faint ink. No red or green.
 */
test("in Light Modern, the tabs of the status switch share one neutral ink", async ({ window }) => {
  await inLightModern(
    window,
    "neutral",
    {
      left: "id,name\n1,Acme\n2,Borel\n3,Cato\n",
      right: "id,name\n1,Acme1\n3,Cato\n4,Dyer\n",
    },
    async (grid) => {
      await expectBarLook(grid, statusTab(grid, "All"), true);
      await expectBarLook(grid, statusTab(grid, "Differences"), false);
      await expectPageTabLook(grid, "Rows");
      await statusTab(grid, "Differences").click();
      // The pointer is moved off: a tab that is not lit takes the hover fill under it.
      await grid.locator(".paths").hover();
      await expectBarLook(grid, statusTab(grid, "Differences"), true);
      await expectBarLook(grid, statusTab(grid, "All"), false);
    },
  );
});

/**
 * In Light Modern, a mark that stands for both sides is drawn in both sides'
 * inks, red then green (ADR-0086): the map's changed lane, split on its
 * diagonal. The map's viewport box stays in the editor's ink, which is neither.
 * The pane divider has no ≠, + or − (ADR-0100): the row mark at the row's
 * number says the kind of row.
 */
test("in Light Modern, a mark for both sides is red and green, and the divider has no ≠, + or −", async ({
  window,
}) => {
  // Long enough for the map; the changed row first. Each orphan has a row the
  // two files share on each side of it, so it pairs with no row of the other
  // file.
  const rows = (city: string, orphan: string, after: number): string => {
    const same = Array.from({ length: 200 }, (_, at) => `${at + 1},row ${at + 1},York`);
    return [
      "id,name,city",
      `0,Acme Metals,${city}`,
      ...same.slice(0, after),
      orphan,
      ...same.slice(after),
    ].join("\n");
  };
  await inLightModern(
    window,
    "both",
    {
      left: rows("Leeds", "300,Only Left,Ely", 1),
      right: rows("Hull", "301,Only Right,Ely", 2),
    },
    async (grid) => {
      await expect(grid.getByRole("rowheader", { name: /(^|, )changed$/ })).toHaveCount(2);
      // The colours a mark's background paints, in their order.
      const painted = (mark: Locator): Promise<string[]> =>
        mark.evaluate(
          (element) => getComputedStyle(element).backgroundImage.match(/rgb\([^)]*\)/g) ?? [],
        );

      const lane = grid.locator(".lane.s-changed").first();
      await expect(lane).toBeAttached();
      expect(await painted(lane), "the map's changed lane").toEqual([RED.ink, GREEN.ink]);
      const mapBox = grid.locator(".mapbox").first();
      const boxInk = await mapBox.evaluate((element) => getComputedStyle(element).outlineColor);
      expect([RED.ink, GREEN.ink], "the viewport box is neither side's ink").not.toContain(boxInk);

      // The unchanged rows collapsed, so the three rows are all in view, each
      // with its row mark, and the divider beside them says nothing.
      await differencesOnly(grid);
      for (const status of ["changed", "added", "removed"]) {
        await expect(
          grid.getByRole("rowheader", { name: new RegExp(`(^|, )${status}$`) }).first(),
          `the ${status} row`,
        ).toBeVisible();
      }
      for (const segment of await grid.getByTestId("pane-divider").all()) {
        const drawn = await segment.evaluate((element) => {
          const said = [element, ...element.querySelectorAll("*")].flatMap((each) => [
            getComputedStyle(each, "::before").content,
            getComputedStyle(each, "::after").content,
          ]);
          return `${element.textContent ?? ""} ${said.join(" ")}`;
        });
        expect(drawn, "the divider's text").not.toMatch(/[≠+−]/);
      }
      // A collapsed run's marker meets the 28px divider, no gap and no overlap.
      const gap = await box(grid.locator(".row.marker .gap").first());
      const split = await box(grid.getByTestId("pane-divider").nth(2));
      expect(gap.width, "the run's gap").toBe(28);
      expect(Math.abs(gap.x - split.x), "the run's gap, over the divider").toBeLessThanOrEqual(0.5);
    },
  );
});

/**
 * The colours of `cell`'s right and bottom grid lines, the changed ink as a
 * colour, and the WCAG contrast of the cell's fill with the page, as
 * `getComputedStyle` says them. A ring's right and bottom edges are its cell's
 * own grid lines (ADR-0025, "one line on each edge"). The test "changed cells
 * share one line on each edge, and every ring is closed" counts all four
 * edges on the screen.
 */
async function markOf(cell: Locator): Promise<{
  right: string;
  bottom: string;
  changedInk: string;
  fillOnPage: number;
}> {
  const changedInk = await tokenInk(cell, "--changed-ink");
  // In the page, so the luminance is written here again: contrast.test.ts has it
  // too, but code run in the webview cannot import it.
  return cell.evaluate((element, ink) => {
    const luminance = (colour: string): number => {
      const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => {
        const s = Number(part) / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [fill, page] = [
      luminance(getComputedStyle(element).backgroundColor),
      luminance(getComputedStyle(document.body).backgroundColor),
    ].sort((a, b) => b - a);
    const drawn = getComputedStyle(element);
    return {
      right: drawn.borderRightColor,
      bottom: drawn.borderBottomColor,
      changedInk: ink,
      fillOnPage: (fill + 0.05) / (page + 0.05),
    };
  }, changedInk);
}
