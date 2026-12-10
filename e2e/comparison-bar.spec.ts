/** The comparison's UI tests: the bar, the foot, the help panel, the hover cards and the layout. */
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { placePair, UNEVEN_BLOCK } from "./files.ts";
import {
  activeWebview,
  barStageOf,
  expectInTheBar,
  expectRefreshGlyph,
  barSays,
  barStep,
  expectBarWords,
  expectColumnsButtonSteps,
  counted,
  expect,
  offTheBarsLine,
  openHelp,
  expectHelpWidthRemembered,
  openLink,
  pointSide,
  resize,
  ROOMY_BAR,
  expectCountDrawn,
  expectNoCountCard,
  expectShortCount,
  noMatchCard,
  runCommand,
  statusTab,
  test,
  titleButtons,
  WORKSPACE,
  pickPage,
  statsTable,
  expectHeard,
  fieldWidth,
  narrowTo,
  expectShapeAtRightEnd,
  expectShapeStill,
  watchShape,
  expectFigureCard,
  expectFigures,
  statusWidth,
  listenToStatus,
  clearClipboard,
} from "./vscode.ts";
import { barReached } from "../src/view/room.ts";
import { SIGN_STROKES } from "../src/view/switches.ts";
import type { BarStep } from "../src/view/room.ts";
import { expectWave, inkOnScreen, inkRows } from "./pixels.ts";
import {
  COUNTS,
  WIDTH,
  swapSides,
  COMPARISON_FILTER,
  compareFiltered,
  onePriceChanged,
  hideQuiet,
  SCROLLS,
  NARROW_PANES,
  ROOMY,
  compare,
  compareFiles,
  header,
  press,
  grip,
  drag,
  even,
  type Box,
  box,
} from "./comparison-shared.ts";

test("a comparison's bar drops its words one group at a time, and never wraps", async ({
  app,
  front,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox, right } = await compareFiltered(window);
  await test.step("a comparison's bar drops its words one group at a time, and never wraps", async () => {
    const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
    const differences = statusTab(grid, "Differences");
    const differenceCount = COUNTS.changed + COUNTS.added + COUNTS.removed;
    const said = `Differences ${differenceCount}`;
    // The cursor on the first difference: the arrows say no place at any stage.
    await grid.getByText("A-1004", { exact: true }).first().click();
    await press(window, "Alt+F5");
    await expect(grid.getByTestId("difference-cursor")).toBeVisible();
    await expect(refresh).toHaveText("", { useInnerText: true });
    expect(await barStageOf(grid)).toBe("full");
    // Each tab says its word and its count (ADR-0108).
    await expect(differences).toHaveText(said, { useInnerText: true });
    const filterBox = grid.getByRole("textbox", { name: "Filter" });

    // Narrowed a step at a time: the steps come in order, each group's words go
    // from its step on, and the bar is one line at each.
    let width = ROOMY_BAR;
    let stage: BarStep = "full";
    const seen: BarStep[] = [stage];
    let arrowAt: number | undefined;
    while (stage !== "icons") {
      width -= 12;
      expect(width, "the bar reaches its last stage").toBeGreaterThan(400);
      await resize(app, window, width);
      // Read in one go, as the tab may lay the bar out again a moment after the window.
      const drawn = await grid.locator(".bar").evaluate((bar) => {
        const said = (selector: string): string =>
          (bar.querySelector<HTMLElement>(selector)?.innerText ?? "").trim();
        return {
          stage: bar.dataset.stage,
          refresh: said('[aria-label="Refresh"]'),
          differences: said(".statustab.differences").replace(/\s+/g, " "),
          // The switch's frame inside the bar's padding: the bar is no taller for it.
          switchesIn: (() => {
            const box = bar.querySelector(".statusswitch")!.getBoundingClientRect();
            const at = bar.getBoundingClientRect();
            const style = getComputedStyle(bar);
            return (
              box.top >= at.top + parseFloat(style.paddingTop) - 3 &&
              box.bottom <= at.bottom - parseFloat(style.paddingBottom) + 3
            );
          })(),
          // The words drawn: the other form of each is in the tab too, not drawn.
          words: [...bar.querySelectorAll<HTMLElement>(".statustab .barlabel")]
            .filter((word) => word.getClientRects().length > 0)
            .map((word) => word.innerText.trim()),
          arrows: [...bar.querySelectorAll<HTMLElement>(".stepper .steparrow")].map(
            (arrow) =>
              `${arrow.innerText.trim()}|${arrow.querySelector("svg.stepmark") ? "icon" : ""}`,
          ),
          // The two arrows side by side, each 24×24.
          sideBySide: (() => {
            const [up, down] = [...bar.querySelectorAll(".stepper .steparrow")].map((arrow) =>
              arrow.getBoundingClientRect(),
            );
            return (
              [up!, down!].every((box) => box.width === 24 && box.height === 24) &&
              up!.top === down!.top &&
              up!.right <= down!.left
            );
          })(),
          // Where the next arrow is, from the switch: it does not move from step to step.
          arrowAt: (() => {
            const arrow = bar.querySelector(".stepper .steparrow.next")!;
            const switches = bar.querySelector(".statusswitch")!;
            return Math.round(
              arrow.getBoundingClientRect().left - switches.getBoundingClientRect().right,
            );
          })(),
        };
      });
      arrowAt ??= drawn.arrowAt;
      expect(drawn.arrowAt, `the next arrow in place at ${width}px`).toBe(arrowAt);
      // At each step, the two arrows beside the counts, side by side, each its
      // glyph alone, with no place said between them (ADR-0094).
      expect(drawn.arrows, `the arrows at ${width}px`).toEqual(["|icon", "|icon"]);
      expect(drawn.sideBySide, `the arrows side by side at ${width}px`).toBe(true);
      // At each stage, the tabs keep a word: *Diffs* from the step where the
      // counts drop their words (ADR-0108).
      const short = barReached(barStep(drawn.stage), "terse");
      expect(drawn.words, `the tabs' words at ${width}px`).toEqual([
        "All",
        short ? "Diffs" : "Differences",
      ]);
      expect(drawn.switchesIn, `the switch in the bar at ${width}px`).toBe(true);
      // Refresh is its glyph alone at every step.
      expect(drawn.refresh, `Refresh at ${width}px`).toBe("");
      // At each step, the Differences tab keeps a word and its count.
      expect(drawn.differences, `the Differences tab at ${width}px`).toBe(
        short ? `Diffs ${differenceCount}` : said,
      );
      const says = await barSays(grid);
      if (says.stage === drawn.stage) {
        // These files have no columns button (see below).
        expectBarWords(says, undefined, `at ${width}px`);
      }
      const now = barStep(drawn.stage);
      expect(barReached(now, stage), `${now} after ${stage}, at ${width}px`).toBe(true);
      expect(await offTheBarsLine(grid), `at ${width}px`).toBeLessThan(4);
      if (now !== stage) {
        seen.push(now);
      }
      stage = now;
    }
    // The page switch's words go first. The arrows have no words, so `arrows`
    // saves no room and the bar skips it (ADR-0094). At `terse` the status
    // switch says *Diffs*. These files have no hidden column, so no columns
    // button, and the bar skips `columns`. Read as is its glyph alone at every
    // step, so `readas` saves no room either.
    expect(seen).toEqual(["full", "pages", "terse", "goto", "icons"]);
    // At the last step every label is gone, each kept as its control's name and
    // tooltip or card, and the arrows' cards still say where they go; the counts stay
    // short, and each switch keeps only its mark and its count, its card saying
    // its label.
    await expect(refresh).toHaveText("", { useInnerText: true });
    await expect(refresh).not.toHaveAttribute("title");
    for (const name of ["Previous difference", "Next difference"]) {
      const arrow = grid.getByRole("button", { name, exact: true });
      await expect(arrow).toBeVisible();
      await expect(arrow).toHaveText("", { useInnerText: true });
    }
    await expect(grid.locator(".bar .stepper")).toHaveText("", { useInnerText: true });
    // The glyph alone, its card still says its words and its key.
    await grid.getByRole("button", { name: "Next difference", exact: true }).hover();
    const arrowCard = grid.locator("#barcard");
    await expect(arrowCard.getByText("Next difference", { exact: true })).toBeVisible();
    await expect(arrowCard.getByText(/^Keys: /)).toBeVisible();
    // The keys still go, at the last step as at full.
    await press(window, "Alt+F5");
    await expect(grid.getByTestId("difference-cursor")).toBeVisible();
    await grid.locator(".paths").hover();
    await expect(differences).toHaveText(`Diffs ${differenceCount}`, { useInnerText: true });
    await differences.hover();
    await expect(
      grid.getByRole("tooltip").getByText(`${differenceCount} differences`, { exact: true }),
    ).toBeVisible();
    await grid.locator(".paths").hover();
    await counted(grid, COUNTS);
    await expect(refresh).toBeVisible();

    // The steps act on the whole bar, the filter box in it (ADR-0092): at the
    // last step, the box narrows to the room left, and does not cover the tools.
    await expectInTheBar(grid);
    await filterBox.click();
    await expectInTheBar(grid);
    expect(await offTheBarsLine(grid)).toBeLessThan(4);
    // The arrows scrolled the key column out of view at this width: no cell of it to click.
    await filterBox.blur();

    // The room back, the labels and words back.
    await resize(app, window, ROOMY_BAR);
    await expect.poll(() => barStageOf(grid)).toBe("full");
    await expect(refresh).toHaveText("", { useInnerText: true });
    await expect(differences).toHaveText(said, { useInnerText: true });
  });
  /**
   * A comparison's count is the answer to a filter, so a bar out of room first
   * makes it short, and lets it go late (ADR-0062, the count gets short first
   * and leaves late): at `fraction` it is `2/10`, and its hover card says
   * `2 of 10 rows`; it stays while *Go to column* keeps only its glyph, and
   * leaves at `countout`, before the columns button drops its label. The status
   * still says the whole count and the no-match sentence, the box keeps its
   * width, and the count comes back with the room. A viewer keeps its count
   * (`viewer-bar.spec.ts`).
   */
  await test.step("out of room, a comparison's count gets short, stays while Go to column drops its words, then leaves, and the status still speaks", async () => {
    const { status } = await listenToStatus(grid);
    await filterBox.pressSequentially(COMPARISON_FILTER);
    await filterBox.press("Enter");
    await filterBox.blur();
    await expect.poll(() => barStageOf(grid)).toBe("full");
    await expectNoCountCard(grid, status, "2 of 10 rows");
    const box = await fieldWidth(grid);

    let width = await narrowTo(app, window, grid, "fraction", ROOMY_BAR);
    expect((await barSays(grid)).goTo).toBe("Go to column");
    await expectShortCount(grid, status, "2/10", "2 of 10 rows");
    await expectHeard(status, "2 of 10 rows.");

    width = await narrowTo(app, window, grid, "goto", width);
    expect((await barSays(grid)).goTo).toBe("");
    await expectCountDrawn(status, "2/10");

    width = await narrowTo(app, window, grid, "countout", width);
    expect((await barSays(grid)).goTo).toBe("");
    expect(await statusWidth(status)).toBe(1);
    expect(await fieldWidth(grid)).toBe(box);
    await expectHeard(status, "2 of 10 rows.");

    await filterBox.fill("no such word");
    await filterBox.press("Enter");
    await expect(noMatchCard(grid)).toBeVisible();
    await expectHeard(status, "No row matches the filter. 0 of 10 rows.");
    await filterBox.blur();
    await expect.poll(() => barStageOf(grid)).toBe("countout");
    expect(await statusWidth(status)).toBe(1);

    // A little wider, the count is back: at `goto`, not at a later step.
    do {
      width += 12;
      expect(width, "the count comes back").toBeLessThan(ROOMY_BAR);
      await resize(app, window, width);
    } while ((await barSays(grid)).stage === "countout");
    expect((await barSays(grid)).stage).toBe("goto");
    await expectCountDrawn(status, "0/10");

    await resize(app, window, ROOMY_BAR);
    await expect.poll(() => barStageOf(grid)).toBe("full");
    await expectCountDrawn(status, "0 of 10 rows");
  });
  /**
   * *Refresh* is a glyph at every step, its word kept as its name and card,
   * as in the viewer. One function draws it on both sides, so only this side
   * checks it (ADR-0117). A file that moved still says so in words, on a tag
   * joined to the glyph.
   */
  await test.step("a comparison's Refresh is a glyph named Refresh, joined to the tag when a file has moved", async () => {
    expect(await barStageOf(grid)).toBe("full");
    await expectRefreshGlyph(grid);

    writeFileSync(right, readFileSync(right));

    await expectRefreshGlyph(grid, "Right changed");
    await expect(
      grid.getByRole("group", { name: "The right file has changed on disk." }),
    ).toBeVisible();
  });
});

test("a comparison's switch, arrow and quiet cards open after a wait on hover, and at once on the next", async ({
  app,
  front,
  window,
}) => {
  const grid = await onePriceChanged(window, "quiet-open");
  /**
   * The columns button keeps its noun one step longer than the other tools
   * (ADR-0062): `3 quiet` at the `columns` step, `3` at the `icons` step, its
   * whole label always its name and, when it shows less, its card's first line.
   * One code draws the button on both sides, so only this side checks it
   * (ADR-0117).
   */
  await test.step("a comparison's columns button keeps its noun at the columns step", async () => {
    await resize(app, window, ROOMY_BAR);
    await expectColumnsButtonSteps(app, window, grid, {
      label: "Hide 3 quiet columns",
      short: "3 quiet",
      count: "3",
    });
  });
  await test.step("the columns button says hidden, not quiet, once the user hides a column by hand", async () => {
    await resize(app, window, SCROLLS);
    const columns = grid.getByRole("group", { name: "Tools" });
    await hideQuiet(grid, 3);

    await header(grid, "price").getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();

    await expect(columns.getByRole("button", { name: "Show 4 hidden columns" })).toBeVisible();
    await columns.getByRole("button", { name: "Show 4 hidden columns" }).click();
    await expect(header(grid, "price")).toBeVisible();
    await expect(columns.getByRole("button", { name: "Hide 3 quiet columns" })).toBeVisible();
  });
  /**
   * A comparison opens with every column showing, also where they do not fit the
   * narrower pane (ADR-0074). Only the button hides the quiet ones: a resize, a
   * [[pane divider]] drag and a refresh keep them as it left them. Swap Sides
   * and another file in a side are a new comparison, which shows them again.
   */
  await test.step("a comparison opens with every column showing, and only the button hides the quiet ones", async () => {
    await resize(app, window, SCROLLS);
    const columns = grid.getByRole("group", { name: "Tools" });
    const quiet = ["customer", "ship_date", "status"];
    const showing = async (shown: boolean): Promise<void> => {
      for (const key of quiet) {
        await expect(header(grid, key)).toHaveCount(shown ? 1 : 0);
      }
    };
    // The columns are wider than the narrower pane, and still all show.
    await expect(header(grid, "price")).toHaveCount(1);
    await showing(true);
    await expect(columns.getByRole("button", { name: "Hide 3 quiet columns" })).toBeVisible();

    await hideQuiet(grid, 3);
    await showing(false);

    await resize(app, window, 1600);
    await resize(app, window, SCROLLS);
    await drag(window, grid.getByTestId("pane-divider").last(), 200);
    await grid.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(grid.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
    await expect(columns.getByRole("button", { name: "Show 3 quiet columns" })).toBeVisible();
    await showing(false);

    await swapSides(grid).click();
    await expect(columns.getByRole("button", { name: "Hide 3 quiet columns" })).toBeVisible();
    await showing(true);

    // The left side, which holds the right file since the swap, pointed at a
    // copy of it: the same differences, in a new comparison.
    await hideQuiet(grid, 3);
    const other = join(WORKSPACE, "quiet-open-other.csv");
    copyFileSync(join(WORKSPACE, "quiet-open-right.csv"), other);
    await pointSide(grid, "Left", other);
    await expect(
      grid.getByRole("combobox", { name: "Left file path", exact: true }),
    ).toHaveAttribute("title", new RegExp(`${basename(other)}$`));
    await expect(columns.getByRole("button", { name: "Hide 3 quiet columns" })).toBeVisible();
    await showing(true);
  });
});

test("Help in the title bar opens the comparison's help panel, which Esc closes", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  /**
   * *Help*, the `?` just left of the Settings gear in the editor title bar, opens
   * the help panel (ticket 31, ADR-0072): *Read the tab*, the comparison's
   * *Marks*, and its *Keys* as this platform writes them. In *Marks*, each row
   * status has its sign, in the editor's ink, and no
   * sample (ADR-0099); each other mark has a sample. The column pointer's sample
   * is a piece of the pane divider, with its `‹` and `›`.
   * The bar has no `?` of its own. Esc in the panel closes it and gives the
   * focus to the grid; the button closes it too. One class draws the panel on both sides, and
   * `help.test.ts` holds the viewer's sections (ADR-0117).
   */
  await test.step("Help in the title bar opens the comparison's help panel, which Esc closes", async () => {
    await expect(grid.locator(".bar .wordsbutton")).toHaveCount(0);
    await expect(grid.getByRole("button", { name: "Comparison words" })).toHaveCount(0);

    const panel = await openHelp(window, grid);
    await expect(panel.getByRole("heading")).toHaveText(["Read the tab", "Marks", "Keys"]);
    for (const said of [
      "changed",
      "added",
      "removed",
      "unchanged",
      "column pointer",
      "not compared",
      "key",
      "unimportant",
      "staged",
      "Read as",
    ]) {
      await expect(panel.locator(".helpword").getByText(said, { exact: true })).toBeVisible();
    }
    await expect(panel.locator(".helpsample")).toHaveCount(6);
    // The unimportant sample draws the grid's wave in amber, with no solid line.
    const sample = panel.locator(".helpsample.unimportant span");
    await sample.scrollIntoViewIfNeeded();
    const waveInk = await inkOnScreen(window, sample, "var(--minor)");
    await expectWave(window, sample, waveInk, "the sample", 0.6);
    expect(await sample.evaluate((el) => getComputedStyle(el).boxShadow), "no solid line").toBe(
      "none",
    );
    // The wave is under the digits, and does not go through them.
    const digitInk = await sample.evaluate((el) => getComputedStyle(el).color);
    const wave = await inkRows(window, sample, waveInk);
    const digits = await inkRows(window, sample, await inkOnScreen(window, sample, digitInk));
    expect(digits.last, "the digits are drawn").toBeGreaterThanOrEqual(0);
    expect(wave.first, "the wave starts under the digits").toBeGreaterThan(digits.last);
    // The column pointer's sample: a piece of the divider with its two arrows.
    await expect(panel.locator(".helpsample.pointer .helpdivider span")).toHaveText(["‹", "›"]);
    await expect(
      panel.getByText(/points to the nearest changed column off the screen\.$/),
    ).toBeVisible();
    await expect(panel.getByText(/only in the right file/)).toBeVisible();
    const statuses = ["changed", "added", "removed", "unchanged"] as const;
    const signed = panel.locator(".helpterm:has(.helprowsign)");
    await expect(signed.locator(".helpword")).toHaveText([...statuses]);
    const ink = await editorInk(grid);
    for (const [at, status] of statuses.entries()) {
      const drawn = signed.nth(at).locator(".helprowsign");
      await expect(drawn.locator("path"), `${status}: its sign`).toHaveAttribute(
        "d",
        SIGN_STROKES[status],
      );
      await expect(drawn, `${status}: in the editor's ink`).toHaveCSS("color", ink);
    }
    await expect(
      panel.getByText("Its row number and its cells are not filled.", { exact: true }),
    ).toBeVisible();
    // Each part of the tab is named by its glossary term (ADR-0102).
    const named = panel.locator(".helpterm .helpword");
    for (const term of [
      "Pane",
      "Pane divider",
      "Status switch",
      "Quiet column",
      "Column filter",
      "Collapsed run",
      "Column stats",
      "Difference map",
      "Sheet tabs",
      "Columns page",
    ]) {
      await expect(named.getByText(term, { exact: true }), term).toBeVisible();
    }
    await expect(panel.getByText(/Margin of differences|Status switches/)).toHaveCount(0);
    // A type click or Show in Columns opens the Columns page at the column (ADR-0109).
    await expect(
      panel.getByText(
        "Click a column's type, or Show in Columns in its ⋮ menu, to open the Columns page at that column.",
      ),
    ).toBeVisible();
    // The status switch: All and Differences (ADR-0108).
    await expect(panel.getByText(/at the start All is lit\.$/)).toBeVisible();
    await expect(
      panel.getByText(/^Differences shows only the changed, added and removed rows/),
    ).toBeVisible();
    await expect(panel.getByText(/Show all rows|Hide unchanged rows|four switches/)).toHaveCount(0);
    await expect(panel.locator(".helpword").getByText(/^(⌥F5|Alt\+F5)$/)).toBeVisible();
    await expect(panel.locator(".helpword").getByText(/^(⌘C|Ctrl\+C)$/)).toBeVisible();

    // Esc in it closes it, and the focus is on the grid, not in the panel.
    await panel.locator(".helptitle").click();
    await window.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(grid.getByRole("grid").first()).toBeFocused();

    // The title bar's button closes it too.
    await openHelp(window, grid);
    await titleButtons(window)
      .and(window.getByRole("button", { name: "Help", exact: true }))
      .click();
    await expect(panel).toBeHidden();
  });
  /**
   * In a narrow tab, the help panel floats (ADR-0102): it is the tab's full
   * width less a gutter, and stays inside it. It covers the grid, so a click
   * outside it closes it.
   */
  await test.step("the comparison's help panel floats in a narrow tab, and a click outside closes it", async () => {
    await resize(app, window, WIDTH);
    const panel = await openHelp(window, grid);
    const fits = await panel.evaluate((box) => {
      const at = box.getBoundingClientRect();
      return at.left >= 0 && at.right <= innerWidth && at.bottom <= innerHeight;
    });
    expect(fits).toBe(true);
    // The panel covers nearly all of a tab this narrow, so the press goes to the bar.
    await grid.locator(".bar").dispatchEvent("pointerdown");
    await expect(panel).toBeHidden();
  });
});

/**
 * The comparison's help panel width is dragged at its left edge and remembered
 * in the next tab (ADR-0102). One code draws and keeps the width on both
 * sides, so only this side checks it (ADR-0117).
 */
test("the comparison's help panel width is dragged and remembered in the next tab", async ({
  app,
  front,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const left = join(WORKSPACE, "help-width-left.csv");
  const right = join(WORKSPACE, "help-width-right.csv");
  writeFileSync(left, "id,name\n1,a\n2,b\n");
  writeFileSync(right, "id,name\n1,a\n2,c\n");
  const open = async (): Promise<FrameLocator> => {
    await openLink(window, "compare", { left, right });
    const grid = activeWebview(window);
    await expect(grid.getByTestId("column-header").first()).toBeVisible();
    return grid;
  };
  const grid = await open();
  await expectHelpWidthRemembered(window, grid, async () => {
    await runCommand(window, "View: Close Editor");
    return open();
  });
});

test("a block in one pane shows its selection figures in that pane's foot only", async ({
  window,
}) => {
  const left = join(WORKSPACE, "figures-left.csv");
  const right = join(WORKSPACE, "figures-right.csv");
  writeFileSync(left, "id,price,qty\n1,19.99,12\n2,5,4800\n3,1000,3\n");
  writeFileSync(right, "id,price,qty\n1,21,12\n2,4.5,4800\n3,999,3\n");
  const grid = await compareFiles(window, left, right);
  const feet = grid.locator(".footbox");
  /**
   * A block of cells is in one pane, so only that pane's foot shows its
   * [[selection figures]]; the other foot does not change (ADR-0107).
   * One code draws the foot on both sides, so only this side checks it
   * (ADR-0117).
   */
  await test.step("a block in one pane shows its selection figures in that pane's foot only", async () => {
    const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
    await expect(cell("19.99")).toBeVisible();

    await cell("19.99").click();
    await cell("1,000").click({ modifiers: ["Shift"] });
    await expect(feet.nth(0).locator(".footfigures")).toHaveText("Count3Sum1,024.99Average341.66");
    await expectFigures(feet.nth(1), "");

    await cell("4.5").click();
    await cell("999").click({ modifiers: ["Shift"] });
    await expect(feet.nth(1).locator(".footfigures")).toHaveText("Count2Sum1,003.5Average501.75");
    await expectFigures(feet.nth(0), "");
    await window.keyboard.press("Escape");
  });
  /**
   * Each pane's shape and size keep the right end of its foot in every painted
   * frame while the selection in the left pane goes from a block to another
   * block, to one cell, and to none with Escape; the right pane's shape does not
   * move either (ADR-0107, "The foot does not move on a selection").
   * One code draws the foot on both sides, so only this side checks it
   * (ADR-0117).
   */
  await test.step("a selection does not move the shape in either pane's foot", async () => {
    const cell = (name: string): Locator =>
      grid.getByRole("gridcell", { name, exact: true }).first();
    await expect(cell("19.99")).toBeVisible();
    await expectShapeAtRightEnd(feet.nth(0));
    await expectShapeAtRightEnd(feet.nth(1));
    const shapes = [await watchShape(feet.nth(0)), await watchShape(feet.nth(1))];

    await cell("19.99").click();
    await cell("1,000").click({ modifiers: ["Shift"] });
    await expectFigures(feet.nth(0), "Count3Sum1,024.99Average341.66");
    await expectShapeAtRightEnd(feet.nth(0));
    await cell("12").click();
    await cell("4,800").click({ modifiers: ["Shift"] });
    await expectFigures(feet.nth(0), "Count2Sum4,812Average2,406.00");
    await expectShapeAtRightEnd(feet.nth(0));
    await cell("19.99").click();
    await expectFigures(feet.nth(0), "");
    await cell("1,000").click({ modifiers: ["Shift"] });
    await expectFigures(feet.nth(0), "Count3Sum1,024.99Average341.66");
    await window.keyboard.press("Escape");
    await expectFigures(feet.nth(0), "");

    for (const shape of shapes) {
      expectShapeStill(await shape.stop());
    }
    await expectFigures(feet.nth(1), "");
  });
  /**
   * A column is selected on both sides, so each pane's foot shows the
   * [[selection figures]] of its own file's column, at its own decimals
   * (ADR-0107). `viewer-bar.spec.ts` checks the viewer (parity).
   */
  await test.step("a header click shows each side's selection figures in its own foot", async () => {
    await expect(grid.getByRole("gridcell", { name: "19.99", exact: true })).toBeVisible();

    await header(grid, "price").click();
    await expect(feet.nth(0).locator(".footfigures")).toHaveText("Count3Sum1,024.99Average341.66");
    await expect(feet.nth(1).locator(".footfigures")).toHaveText("Count3Sum1,024.5Average341.50");
    await expect(grid.getByTestId("figures-said")).toHaveText(
      "Left: Count 3, Sum 1,024.99, Average 341.66; Right: Count 3, Sum 1,024.5, Average 341.50",
    );

    await window.keyboard.press("Escape");
    await expectFigures(feet.nth(0), "");
    await expectFigures(feet.nth(1), "");
  });
});

/**
 * A click on a figure puts its value on the clipboard without groups, so a
 * spreadsheet in any locale reads it as a number. Each figure is a button, which
 * a key presses too. The right Sum's hover card also gives the left Sum and the
 * difference, at the right side's decimals, with its sign. One code draws the foot on both sides, so only this side checks it
 * (ADR-0117).
 */
test("a click on the right Sum copies it, and its hover card gives the difference to the left", async ({
  clipboard,
  app,
  window,
}) => {
  const left = join(WORKSPACE, "figures-change-left.csv");
  const right = join(WORKSPACE, "figures-change-right.csv");
  writeFileSync(left, "id,price\n1,19.99\n2,5.00\n3,1000.00\n");
  writeFileSync(right, "id,price\n1,21.50\n2,4.50\n3,999.25\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "19.99", exact: true })).toBeVisible();
  const feet = grid.locator(".footbox");

  await header(grid, "price").click();
  await expect(feet.nth(0).locator(".footfigures")).toHaveText("Count3Sum1,024.99Average341.66");
  const sum = feet.nth(1).getByRole("button", { name: "Sum 1,025.25" });
  await expect(sum).toBeVisible();
  await clearClipboard(app);

  await sum.click();
  await expect.poll(clipboard).toBe("1025.25");
  await expectFigureCard(grid, sum, "Sum of 3 number cellsLeft: 1,024.99 · +0.26Click to copy");

  await feet.nth(1).getByRole("button", { name: "Average 341.75" }).press("Enter");
  await expect.poll(clipboard).toBe("341.75");
});

/** The editor's foreground, as the tab's body takes it, as a colour. */
function editorInk(grid: FrameLocator): Promise<string> {
  return grid.locator("body").evaluate((body) => getComputedStyle(body).color);
}

test("the pane divider drags from the foot and not from the path row", async ({
  app,
  front,
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, placed.left, placed.right);
  await counted(grid, COUNTS);
  /**
   * The [[pane divider]] runs from between the two paths down to between the two
   * feet. It drags from the grid and the foot, the whole of it moving as one,
   * and never shutting a pane, and a double click there returns the split to
   * even. In the path row it is *Swap Sides* (ADR-0070): a press-and-drag there
   * does not move the split, and a double click there does not reset it.
   */
  await test.step("the pane divider drags from the foot and not from the path row", async () => {
    const segments = grid.getByTestId("pane-divider");
    await expect(segments).toHaveCount(5);
    const top = segments.first();
    const bottom = segments.last();
    const left = grid.getByRole("grid", { name: /^Left: / });
    const right = grid.getByRole("grid", { name: /^Right: / });

    // The top of it stands between the two paths, the bottom of it under the rails.
    const leftField = grid.getByRole("combobox", { name: "Left file path", exact: true });
    const field = await box(leftField);
    const topBox = await box(top);
    expect(topBox.y).toBeLessThanOrEqual(field.y);
    expect(topBox.y + topBox.height).toBeGreaterThanOrEqual(field.y + field.height);
    expect(topBox.x).toBeGreaterThanOrEqual(field.x + field.width);
    // 28px wide from the path row to the foot (ADR-0100).
    for (const segment of await segments.all()) {
      expect((await box(segment)).width).toBe(28);
    }
    // And out of the Tab order: the left browse button goes on to its own field.
    await grid.getByRole("button", { name: "Browse for the left file", exact: true }).focus();
    await window.keyboard.press("Tab");
    await expect(leftField).toBeFocused();
    // A hover changes the cursor, not the fill.
    const look = () =>
      bottom.evaluate((element) => {
        const style = getComputedStyle(element);
        return { fill: style.backgroundColor, cursor: style.cursor };
      });
    const resting = await look();
    await bottom.hover();
    expect(await look()).toEqual(resting);
    expect(resting.cursor).toBe("col-resize");

    // The path row's part is *Swap Sides*: a press-and-drag that starts on it
    // leaves the split where it was, and so does a double click on it.
    const middleOf = async (segment: Locator) => {
      const held = await box(segment);
      return held.x + held.width / 2;
    };
    await even(bottom);
    const split = await middleOf(bottom);
    await drag(window, top, -120);
    expect(await middleOf(bottom)).toBe(split);
    const moved = await drag(window, bottom, -120);
    await expect.poll(() => middleOf(top)).not.toBe(split);
    expect(Math.abs((await middleOf(top)) - moved)).toBeLessThanOrEqual(4);
    // A double click is two presses of *Swap Sides*: an exchange mirrors the
    // split (ADR-0067), and nothing puts it back to even.
    await top.dblclick({ position: grip(await box(top)) });
    await expect(swapSides(grid)).toBeEnabled();
    expect(Math.abs((await box(left)).width - (await box(right)).width)).toBeGreaterThan(200);

    for (const [segment, by] of [
      [bottom, 160],
      [segments.nth(2), -80],
    ] as const) {
      const at = await drag(window, segment, by);
      // The whole divider is where the pointer left it, within the pixels its
      // split rounds to, and in one line down the tab.
      const middles = await Promise.all(
        (await segments.all()).map(async (each) => {
          const held = await box(each);
          return held.x + held.width / 2;
        }),
      );
      for (const middle of middles) {
        expect(Math.abs(middle - at)).toBeLessThanOrEqual(4);
        expect(Math.abs(middle - middles[0]!)).toBeLessThanOrEqual(1);
      }
    }

    // Never past the floor: a pane can be made narrow, not shut. Dragged to the
    // pane's far edge, not past it: a pointer that leaves the tab is a drag the
    // tab never hears the end of, and the split would stay where it was.
    for (const [segment, pane, other, edge] of [
      [bottom, left, right, (at: Box) => at.x + 2],
      [bottom, right, left, (at: Box) => at.x + at.width - 2],
    ] as const) {
      const before = await box(pane);
      const otherBefore = await box(other);
      const start = await box(segment);
      await drag(window, segment, edge(before) - (start.x + start.width / 2));
      await expect(async () => {
        // It moved: the other pane took what this one gave up.
        expect((await box(pane)).width).toBeLessThan(before.width - 100);
        expect((await box(other)).width).toBeGreaterThan(otherBefore.width + 100);
      }).toPass();
      expect((await box(pane)).width).toBeGreaterThan(100);
    }

    for (const segment of [segments.nth(2), bottom]) {
      await drag(window, segment, -200);
      await even(segment);
      await expect(async () => {
        expect(Math.abs((await box(left)).width - (await box(right)).width)).toBeLessThanOrEqual(1);
      }).toPass();
    }
  });
  /**
   * On the Columns page, the [[pane divider]] is under *Swap Sides*, between the
   * two stats tables. It drags and double-clicks as on the Rows page. The tab has
   * one split for both pages. The divider has no column pointers and no Tab stop.
   */
  await test.step("the pane divider on the Columns page is the tab's one split, under Swap Sides", async () => {
    const foot = grid.getByTestId("pane-divider").last();
    const top = grid.getByTestId("pane-divider").first();
    const leftGrid = grid.getByRole("grid", { name: /^Left: / });
    const rightGrid = grid.getByRole("grid", { name: /^Right: / });
    const middleOf = async (segment: Locator) => {
      const held = await box(segment);
      return held.x + held.width / 2;
    };
    await even(foot);

    await pickPage(window, grid, "Columns");
    const divider = grid.getByTestId("columns-divider");
    const leftTable = statsTable(grid, "Left file's column stats");
    const rightTable = statsTable(grid, "Right file's column stats");
    await expect(divider).toBeVisible();
    // 28px wide, in one line with *Swap Sides*, the left table before it and the
    // right one after it. A table wider than its side scrolls inside the part
    // that holds it, so the left one is seen up to that part's end.
    const inLine = async () => {
      const held = await box(divider);
      expect(held.width).toBe(28);
      expect(Math.abs((await middleOf(divider)) - (await middleOf(top)))).toBeLessThanOrEqual(1);
      const leftAt = await box(leftTable.locator(".."));
      const rightAt = await box(rightTable);
      expect(leftAt.x + leftAt.width).toBeLessThanOrEqual(held.x + 1);
      expect(rightAt.x).toBeGreaterThanOrEqual(held.x + held.width - 1);
    };
    await expect(inLine).toPass();
    // The divider runs down between the tables, not only beside their header.
    expect((await box(divider)).height).toBeGreaterThan((await box(top)).height * 4);
    // No column pointers on this page, the Rows page's cursor and look, and no Tab stop.
    await expect(divider.locator(".colpointers, .colpointer")).toHaveCount(0);
    const look = (segment: Locator) =>
      segment.evaluate((element) => {
        const style = getComputedStyle(element);
        return { fill: style.backgroundColor, cursor: style.cursor, tab: element.tabIndex };
      });
    expect(await look(divider)).toEqual(await look(foot));

    // A drag moves the path row's part with it, live on this page.
    const moved = await drag(window, divider, 160);
    await expect(async () => {
      expect(Math.abs((await middleOf(top)) - moved)).toBeLessThanOrEqual(4);
      await inLine();
    }).toPass();
    // The tab has one split: back on the Rows page, the grid's divider is there too.
    await pickPage(window, grid, "Rows");
    await expect(async () => {
      expect(Math.abs((await middleOf(foot)) - moved)).toBeLessThanOrEqual(4);
    }).toPass();
    // And a drag on the Rows page moves the Columns page's divider.
    const back = await drag(window, foot, -240);
    await pickPage(window, grid, "Columns");
    await expect(async () => {
      expect(Math.abs((await middleOf(divider)) - back)).toBeLessThanOrEqual(4);
      await inLine();
    }).toPass();

    // A double click makes the split even, on both pages.
    await even(divider);
    const evenAt = await middleOf(divider);
    await expect(inLine).toPass();
    await pickPage(window, grid, "Rows");
    await expect(async () => {
      expect(Math.abs((await middleOf(foot)) - evenAt)).toBeLessThanOrEqual(1);
      expect(
        Math.abs((await box(leftGrid)).width - (await box(rightGrid)).width),
      ).toBeLessThanOrEqual(1);
    }).toPass();
  });
  /**
   * A window resize on the Columns page applies the split again: the divider
   * stays under *Swap Sides*, and the narrow side keeps the same floor as on
   * the Rows page.
   */
  await test.step("a window resize on the Columns page keeps the divider under Swap Sides, at the floor", async () => {
    await resize(app, window, ROOMY);
    const top = grid.getByTestId("pane-divider").first();
    await pickPage(window, grid, "Columns");
    const divider = grid.getByTestId("columns-divider");
    const leftSide = statsTable(grid, "Left file's column stats").locator("..");
    await expect(divider).toBeVisible();
    const middleOf = async (segment: Locator) => {
      const held = await box(segment);
      return held.x + held.width / 2;
    };
    const inLine = async () => {
      expect(Math.abs((await middleOf(divider)) - (await middleOf(top)))).toBeLessThanOrEqual(1);
    };
    // As far left as the divider goes: the left side is at the floor.
    await drag(window, divider, -2000);
    await expect(inLine).toPass();
    const floor = (await box(leftSide)).width;

    // Narrower, in two steps: after each, the left side keeps the floor and
    // does not shrink with the window.
    for (const width of [ROOMY - 300, NARROW_PANES]) {
      await resize(app, window, width);
      await expect(async () => {
        expect(Math.abs((await box(leftSide)).width - floor)).toBeLessThanOrEqual(1);
        await inLine();
      }).toPass();
    }
  });
});
