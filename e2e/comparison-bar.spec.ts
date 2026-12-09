/** The comparison's UI tests: the bar, the foot, the help panel, the hover cards and the layout. */
import {
  copyFileSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { placePair, placeSheets, UNEVEN_BLOCK } from "./files.ts";
import {
  activeWebview,
  barStageOf,
  expectInTheBar,
  expectBarLabels,
  expectPathRow,
  expectRefreshGlyph,
  barSays,
  barStep,
  barPartsGap,
  expectBarWords,
  expectColumnsButtonSteps,
  counted,
  expect,
  offTheBarsLine,
  openHelp,
  expectHelpLeavesTheGrid,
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
  ROOT,
  WORKSPACE,
  expectBarGlyphs,
  pickPage,
  statsTable,
  expectHeard,
  fieldWidth,
  narrowTo,
  expectFootDropsAverageFirst,
  expectShapeAtRightEnd,
  expectShapeStill,
  expectStripStill,
  expectEachSheetReached,
  expectNarrowFootKeepsOneTab,
  watchShape,
  watchStrip,
  expectFigureCard,
  expectFigures,
  watchFigures,
  expectFiguresCame,
  expectFiguresInEveryFrame,
  expectFiguresComeTogether,
  expectFootNeverGlitches,
  holdFigures,
  statusWidth,
  listenToStatus,
  MONTHS,
} from "./vscode.ts";
import { barReached } from "../src/view/room.ts";
import { COUNTING } from "../src/view/messages.ts";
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
  QUIET_BUTTON,
  SCROLLS,
  NARROW_PANES,
  ROOMY,
  sheetTabs,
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

/**
 * The path row is 24 px high, with 12 px text, and the editable path fields and
 * their browse buttons fit in it (spec *summary page*, user story 25).
 * `viewer-bar.spec.ts` checks the viewer's path row (parity).
 */
test("a comparison's path row is 24 px high, with 12 px text", async ({ window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectPathRow(grid);
});

/**
 * Every label in the bar is 13px: the page switch, the status switch,
 * the tools and the columns not compared alike (ADR-0094). `viewer-bar.spec.ts`
 * checks the viewer's bar (parity).
 */
test("every label in the comparison's bar is 13px", async ({ app, window }) => {
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expectBarLabels(grid);

  const left = join(WORKSPACE, "labels-unread-left.parquet");
  const right = join(WORKSPACE, "labels-unread-right.parquet");
  const specimen = join(ROOT, "engine", "tests", "specimens", "nested-bytes.parquet");
  copyFileSync(specimen, left);
  copyFileSync(specimen, right);
  // Wide enough for the bar to say the words of what it does not compare.
  await resize(app, window, ROOMY);
  const unread = await compareFiles(window, left, right);
  await expect(unread.locator(".bar .stat.notcompared .wordy")).toBeVisible();
  await expectBarLabels(unread);
});

/**
 * The comparison's bar glyphs each mean one thing, and a glyph-only control's
 * card is a heading and one sentence (spec *one bar*, stories 33 to 38). A draft
 * that reads a file otherwise puts a blue dot on *Read as*, and its card says
 * the words; a Revert takes the dot away. `viewer-bar.spec.ts` checks the viewer's
 * (parity).
 */
test("the comparison's filter box has the funnel, Read as the sliders with a dot while staged, and one card style", async ({
  front,
  window,
}) => {
  const left = join(WORKSPACE, "glyphs-left.csv");
  const right = join(WORKSPACE, "glyphs-right.csv");
  writeFileSync(left, "id,name\n1,ann\n2,bob\n");
  writeFileSync(right, "sep=,\nid;name\n1;ann\n2;bob\n");
  try {
    const grid = await compareFiles(window, left, right);
    await expect(header(grid, "id;name")).toBeVisible();
    await expectBarGlyphs(grid);
    const readAs = grid.getByRole("button", { name: "Read as", exact: true });
    const dot = readAs.locator(".stageddot");
    await expect(dot).toHaveCount(0);

    await readAs.click();
    await grid
      .getByRole("combobox", { name: "Right delimiter" })
      .selectOption({ label: "semicolon" });
    await expect(dot).toBeVisible();
    await expect(readAs).toHaveText("", { useInnerText: true });
    await readAs.hover();
    const card = grid.getByRole("tooltip").filter({ hasText: "A change is staged" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("Read as");

    await grid.getByRole("button", { name: "Revert", exact: true }).click();
    await expect(dot).toHaveCount(0);
  } finally {
    rmSync(left, { force: true });
    rmSync(right, { force: true });
  }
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
test("out of room, a comparison's count gets short, stays while Go to column drops its words, then leaves, and the status still speaks", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await compareFiltered(window);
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
 * as in the viewer (parity, `viewer-bar.spec.ts`). A file that moved still says so
 * in words, on a tag joined to the glyph.
 */
test("a comparison's Refresh is a glyph named Refresh, joined to the tag when a file has moved", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, right } = await compareFiltered(window);
  expect(await barStageOf(grid)).toBe("full");
  await expectRefreshGlyph(grid);

  writeFileSync(right, readFileSync(right));

  await expectRefreshGlyph(grid, "Right changed");
  await expect(
    grid.getByRole("group", { name: "The right file has changed on disk." }),
  ).toBeVisible();
});

/**
 * The bar's parts stand 16px apart, and the arrows end the status switch's frame, so
 * they read as one group with what they move through (ADR-0062, ADR-0094).
 */
test("a comparison's bar parts stand 16px apart, and the arrows end the status switch's frame", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid } = await compareFiltered(window);
  await grid.getByText("A-1004", { exact: true }).first().click();
  await press(window, "Alt+F5");
  await expect(grid.locator(".bar .stepper")).toBeVisible();
  const spaces = await grid.locator(".bar").evaluate((bar) => {
    const at = (selector: string): DOMRect => bar.querySelector(selector)!.getBoundingClientRect();
    const start = bar.getBoundingClientRect().left + parseFloat(getComputedStyle(bar).paddingLeft);
    return {
      // The filter has its own row (ADR-0090): the page switch starts the
      // bar, and the counts stand a part's space after it.
      switchAtStart: Math.round(at(".pageswitch").left - start),
      switchToCounts: Math.round(at(".counts").left - at(".pageswitch").right),
      // The arrows end the status switch's frame, inside its 1px border and 1px padding.
      arrowsToFrameEnd: Math.round(at(".statusswitch").right - at(".stepper").right),
    };
  });
  expect(spaces).toEqual({ switchAtStart: 0, switchToCounts: 16, arrowsToFrameEnd: 2 });
  expect(await barPartsGap(grid)).toBe(16);
});

test("a comparison's bar drops its words one group at a time, and never wraps", async ({
  front,
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const { grid } = await compareFiltered(window);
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
 * The columns button keeps its noun one step longer than the other tools
 * (ADR-0062): `3 quiet` at the `columns` step, `3` at the `icons` step, its
 * whole label always its name and, when it shows less, its card's first line.
 * The viewer's spec holds the same test.
 */
test("a comparison's columns button keeps its noun at the columns step", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await onePriceChanged(window, "quiet-steps");
  await expectColumnsButtonSteps(app, window, grid, {
    label: "Hide 3 quiet columns",
    short: "3 quiet",
    count: "3",
  });
});

test("the columns button says hidden, not quiet, once the user hides a column by hand", async ({
  app,
  window,
}) => {
  await resize(app, window, SCROLLS);
  const grid = await onePriceChanged(window, "quiet-by-hand");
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
test("a comparison opens with every column showing, and only the button hides the quiet ones", async ({
  app,
  front,
  window,
}) => {
  await resize(app, window, SCROLLS);
  const grid = await onePriceChanged(window, "quiet-open");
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
  await expect(grid.getByRole("combobox", { name: "Left file path", exact: true })).toHaveAttribute(
    "title",
    new RegExp(`${basename(other)}$`),
  );
  await expect(columns.getByRole("button", { name: "Hide 3 quiet columns" })).toBeVisible();
  await showing(true);
});

/**
 * The `?` card waits on hover as the viewer's does (parity, the
 * [[hover card]]), and the `?` has no browser tooltip there either. Esc closes
 * it, and the box keeps the focus.
 */
test("a comparison's ? card opens after a wait on hover, as the viewer's does", async ({
  front,
  window,
}) => {
  const { grid } = await compareFiltered(window);
  const help = grid.getByRole("button", { name: "Filter syntax" });
  const helpCard = grid.locator("#filterhelp");
  // The Differences tab just pressed has the focus, so its card is open. Esc
  // closes it with no carry-over, so the `?` card waits and does not open at once.
  await window.keyboard.press("Escape");
  await expect(grid.locator("#barcard")).toBeHidden();
  // The `?` shows only while the box has the focus (ADR-0092).
  await grid.getByRole("textbox", { name: "Filter" }).click();
  await expect(help).not.toHaveAttribute("title");

  await help.hover();

  await expect(helpCard).toBeHidden();
  await expect(helpCard).toBeVisible();
  await expect(help).toHaveAttribute("aria-expanded", "true");
  // Esc closes the card first, and the box keeps the focus, as in the viewer.
  await window.keyboard.press("Escape");
  await expect(helpCard).toBeHidden();
  await expect(grid.getByRole("textbox", { name: "Filter" })).toBeFocused();
});

/**
 * The status tab, arrow and quiet cards wait on hover as the `?` card does
 * (the [[hover card]]). A move to the next tab opens its card at once, and a
 * focus that a key moved opens a card at once. Esc closes a card and leaves no
 * carry-over, so the next hover waits again.
 */
test("a comparison's switch, arrow and quiet cards open after a wait on hover, and at once on the next", async ({
  front,
  window,
}) => {
  const grid = await onePriceChanged(window, "hover-wait");
  const all = statusTab(grid, "All");
  const differences = statusTab(grid, "Differences");
  const next = grid.getByRole("button", { name: "Next difference", exact: true });
  const quiet = grid.getByRole("button", { name: "Hide 3 quiet columns" });
  const barCard = grid.locator("#barcard");
  const quietCard = grid.locator("#quietcard");
  // The focus in the tab, so Esc goes to it.
  await grid.getByText("Harrow Textiles Limited", { exact: true }).first().click();

  await all.hover();
  await expect(barCard).toBeHidden();
  await expect(barCard.getByText("All 3 rows", { exact: true })).toBeVisible();
  // The next tab's card opens with no new wait.
  await differences.hover();
  await expect(barCard.getByText("1 difference", { exact: true })).toBeVisible({ timeout: 250 });
  await window.keyboard.press("Escape");
  await expect(barCard).toBeHidden();

  await next.hover();
  await expect(barCard).toBeHidden();
  await expect(barCard.getByText("Next difference", { exact: true })).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(barCard).toBeHidden();

  await quiet.hover();
  await expect(quietCard).toBeHidden();
  await expect(quietCard).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(quietCard).toBeHidden();

  // A focus that a key moved opens a tab's card with no wait.
  await all.focus();
  await window.keyboard.press("Shift+Tab");
  await window.keyboard.press("Tab");
  await expect(all).toBeFocused();
  await expect(barCard.getByText("All 3 rows", { exact: true })).toBeVisible({ timeout: 250 });
});

/**
 * *Help*, the `?` just left of the Settings gear in the editor title bar, opens
 * the help panel (ticket 31, ADR-0072): *Read the tab*, the comparison's
 * *Marks*, and its *Keys* as this platform writes them. In *Marks*, each row
 * status has its sign, in the editor's ink, and no
 * sample (ADR-0099); each other mark has a sample. The column pointer's sample
 * is a piece of the pane divider, with its `‹` and `›`.
 * The bar has no `?` of its own. Esc in the panel closes it and gives the
 * focus to the grid; the button closes it too. The viewer's spec holds the
 * viewer's panel.
 */
test("Help in the title bar opens the comparison's help panel, which Esc closes", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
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
test("the comparison's help panel floats in a narrow tab, and a click outside closes it", async ({
  app,
  window,
}) => {
  await resize(app, window, WIDTH);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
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

/**
 * The comparison's help panel docks beside the grid (ADR-0102): the right
 * pane's last column and the difference map end at its left edge, and it
 * leaves the grid to the user, as a viewer's does (parity).
 */
test("the comparison's help panel docks beside the right pane and the difference map", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const rows = (amount: number): string =>
    `id,name,amount\n${Array.from({ length: 300 }, (_, at) => `${at + 1},row${at + 1},${at === 0 ? amount : 5}`).join("\n")}\n`;
  const left = join(WORKSPACE, "help-dock-left.csv");
  const right = join(WORKSPACE, "help-dock-right.csv");
  writeFileSync(left, rows(1));
  writeFileSync(right, rows(2));
  await openLink(window, "compare", { left, right });
  const grid = activeWebview(window);
  const map = grid.locator(".maprail");
  await expect(map).toBeVisible();
  const panel = await openHelp(window, grid);
  const last = grid.getByRole("grid").nth(1).getByTestId("column-header").last();
  await expect(last).toBeVisible();
  const edge = (await panel.boundingBox())!.x;
  for (const [said, part] of [
    ["the right pane's last column", last],
    ["the difference map", map],
  ] as const) {
    const box = (await part.boundingBox())!;
    expect(box.x + box.width, `${said} ends at the panel`).toBeLessThanOrEqual(edge + 0.5);
  }
  // Its × closes it.
  await panel.getByRole("button", { name: "Close help" }).click();
  await expect(panel).toBeHidden();
  await expectHelpLeavesTheGrid(window, grid, grid.getByText("row3", { exact: true }).nth(1), 1);
});

/**
 * The comparison's help panel width is dragged at its left edge and remembered
 * in the next tab (ADR-0102), as a viewer's is (parity).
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

/**
 * At `SCROLLS` the columns do not fit, and no row present on both sides differs
 * in customer, ship_date or status. But the pair has an added row, Z-7000, and
 * three removed ones, and those rows have values in every column. So no column
 * is quiet (ADR-0023): every column shows, and there is no button to hide any.
 */
test("a comparison with added or removed rows has no quiet columns", async ({ app, window }) => {
  await resize(app, window, SCROLLS);
  const grid = await compare(window, UNEVEN_BLOCK);
  await counted(grid, COUNTS);
  await expect(header(grid, "customer")).toBeVisible();
  await expect(grid.getByText("Unrelated Trading", { exact: true })).toHaveCount(1);
  await expect(grid.getByRole("button", { name: QUIET_BUTTON })).toHaveCount(0);
});

/**
 * A block of cells is in one pane, so only that pane's foot shows its
 * [[selection figures]]; the other foot does not change (ADR-0107).
 * `viewer-bar.spec.ts` checks the viewer (parity).
 */
test("a block in one pane shows its selection figures in that pane's foot only", async ({
  window,
}) => {
  const left = join(WORKSPACE, "figures-left.csv");
  const right = join(WORKSPACE, "figures-right.csv");
  writeFileSync(left, "id,price,qty\n1,19.99,12\n2,5,4800\n3,1000,3\n");
  writeFileSync(right, "id,price,qty\n1,21,12\n2,4.5,4800\n3,999,3\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  await expect(cell("19.99")).toBeVisible();
  const feet = grid.locator(".footbox");

  await cell("19.99").click();
  await cell("1,000").click({ modifiers: ["Shift"] });
  await expect(feet.nth(0).locator(".footfigures")).toHaveText("Count3Sum1,024.99Average341.66");
  await expectFigures(feet.nth(1), "");

  await cell("4.5").click();
  await cell("999").click({ modifiers: ["Shift"] });
  await expect(feet.nth(1).locator(".footfigures")).toHaveText("Count2Sum1,003.5Average501.75");
  await expectFigures(feet.nth(0), "");
});

/**
 * Each pane's shape and size keep the right end of its foot in every painted
 * frame while the selection in the left pane goes from a block to another
 * block, to one cell, and to none with Escape; the right pane's shape does not
 * move either (ADR-0107, "The foot does not move on a selection").
 * `viewer-bar.spec.ts` checks the viewer (parity).
 */
test("a selection does not move the shape in either pane's foot", async ({ window }) => {
  const left = join(WORKSPACE, "figures-still-left.csv");
  const right = join(WORKSPACE, "figures-still-right.csv");
  writeFileSync(left, "id,price,qty\n1,19.99,12\n2,5,4800\n3,1000,3\n");
  writeFileSync(right, "id,price,qty\n1,21,12\n2,4.5,4800\n3,999,3\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await expect(cell("19.99")).toBeVisible();
  const feet = grid.locator(".footbox");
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
 * From one block to another, each pane's foot keeps its figure elements and
 * writes only the numbers that changed, no frame shows it with no figures,
 * and the other pane's foot does not change; the same figures change nothing
 * in either foot and are not said again. After a change in place, the right
 * Sum's hover card gives the new left Sum and difference. In a narrow foot, an
 * item that dropped does not come back for a frame (ADR-0107). Each block is
 * a Shift-click from one cell, or a header click, so no step selects one
 * cell. `viewer-bar.spec.ts` checks the viewer (parity).
 */
test("each pane's foot writes only the numbers that change", async ({ app, window }) => {
  await resize(app, window, 1600);
  const left = join(WORKSPACE, "figures-kept-left.csv");
  const right = join(WORKSPACE, "figures-kept-right.csv");
  writeFileSync(left, "id,price,qty,more\n1,19.99,12,4800\n2,5,4800,12\n3,1000,3,3\n");
  writeFileSync(right, "id,price,qty,more\n1,21,12,4800\n2,4.5,4800,12\n3,999,7,7\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await expect(cell("19.99")).toBeVisible();
  const feet = grid.locator(".footbox");
  // Each block is of 5 and one cell next to it.
  await cell("5").click();
  await cell("19.99").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count2Sum24.99Average12.50");

  let watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await cell("1,000").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count2Sum1,005Average502.50");
  let [shown, other] = [await watches[0]!.stop(), await watches[1]!.stop()];
  expect(shown.same, "the same figure elements").toBe(true);
  expect(shown.rebuilt, "figure elements added or removed").toEqual([]);
  expect([...shown.written].sort(), "numbers written").toEqual(["Average", "Sum"]);
  expect(shown.said).toEqual(["Count 2, Sum 1,005, Average 502.50"]);
  expectFiguresInEveryFrame(shown.frames);
  expect(other.changes, "changes to the other pane's foot").toBe(0);

  await header(grid, "price").click();
  await expectFigures(feet.nth(1), "Count3Sum1,024.5Average341.50");
  watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await header(grid, "qty").click();
  await expectFigures(feet.nth(0), "Count3Sum4,815Average1,605.00");
  await expectFigures(feet.nth(1), "Count3Sum4,819Average1,606.33");
  for (const watch of watches) {
    const watched = await watch.stop();
    expect(watched.same, "the same figure elements").toBe(true);
    expect(watched.rebuilt, "figure elements added or removed").toEqual([]);
    expect([...watched.written].sort(), "numbers written").toEqual(["Average", "Sum"]);
    expectFiguresInEveryFrame(watched.frames);
  }
  await expectFigureCard(
    grid,
    feet.nth(1).getByRole("button", { name: "Sum 4,819" }),
    "Sum of 3 number cellsLeft: 4,815 · +4Click to copy",
  );

  // The same figures from another column on each side.
  watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await header(grid, "more").click();
  await expectFiguresCame(grid);
  await expectFigures(feet.nth(1), "Count3Sum4,819Average1,606.33");
  [shown, other] = [await watches[0]!.stop(), await watches[1]!.stop()];
  for (const watched of [shown, other]) {
    expect(watched.changes, "changes to the foot").toBe(0);
    expect(watched.said, "words said again").toEqual([]);
    expectFiguresInEveryFrame(watched.frames);
  }

  // In a narrow foot, Average stays out for the same figures.
  await expectFootDropsAverageFirst(app, window, feet.nth(0), 1600);
  const watch = await watchFigures(feet.nth(0));
  await header(grid, "qty").click();
  await expectFiguresCame(grid);
  await expectFigures(feet.nth(0), "Count3Sum4,815");
  const narrow = await watch.stop();
  expect(narrow.flipped, "Average shown and hidden again").not.toContain("Average");
  for (const [at, items] of narrow.frames.entries()) {
    expect(items, `items in frame ${at}`).not.toContain("Average");
  }
  expectFiguresInEveryFrame(narrow.frames);
});

/**
 * Between two selections in the left pane, its foot does not glitch
 * (`expectFootNeverGlitches`): from a block to a block with numbers of the
 * same digits nothing moves; to a block with more digits only the figures
 * move left; to one cell the figures go, and nothing else moves. The right
 * pane's foot does not change (ADR-0107). Each block is a Shift-click from
 * one anchor, so no step selects one cell. `viewer-bar.spec.ts` checks the viewer
 * (parity).
 */
test("each pane's foot moves nothing between two selections", async ({ app, window }) => {
  await resize(app, window, 1600);
  const left = join(WORKSPACE, "figures-still-left.csv");
  const right = join(WORKSPACE, "figures-still-right.csv");
  writeFileSync(left, "id,a,b,c\n1,20,3,4000\n2,50,11,10\n");
  writeFileSync(right, "id,a,b,c\n1,21,5,4001\n2,52,13,12\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await expect(cell("20")).toBeVisible();
  const feet = grid.locator(".footbox");
  await cell("20").click();
  await cell("50").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count2Sum70Average35.00");

  const steps: [Locator, string][] = [
    // The same count of digits in each number.
    [cell("11"), "Count4Sum84Average21.00"],
    // More digits in Sum and Average.
    [cell("10"), "Count6Sum4,094Average682.33"],
  ];
  for (const [to, shown] of steps) {
    const watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
    await to.click({ modifiers: ["Shift"] });
    await expectFigures(feet.nth(0), shown);
    const [watched, other] = [await watches[0]!.stop(), await watches[1]!.stop()];
    expect(watched.same, "the same figure elements").toBe(true);
    expectFootNeverGlitches(watched.boxes);
    expect(other.changes, "changes to the other pane's foot").toBe(0);
  }

  const watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await cell("20").click();
  await expectFigures(feet.nth(0), "");
  const [watched, other] = [await watches[0]!.stop(), await watches[1]!.stop()];
  expectFootNeverGlitches(watched.boxes, ["Count", "Sum", "Average", "sigma"]);
  expect(other.changes, "changes to the other pane's foot").toBe(0);
});

/**
 * While a slow count of a whole column runs on both sides, each pane's foot
 * keeps its old figures in their place, muted once the count is late, with
 * no text and no spinner after them, until its own side's new ones come;
 * then they show in full colour. When one side's come, the other pane's foot
 * does not change. No frame shows either foot with no figures, and nothing
 * else in a foot changes (`expectFootNeverGlitches`). From a block in the
 * left pane to a whole column, the right foot, with no old figures, shows
 * none until its own come, and its hover card says *Counting…* meanwhile
 * (ADR-0107). `viewer-bar.spec.ts` checks the viewer (parity).
 */
test("each pane's foot keeps its old figures until its own side's new ones come", async ({
  window,
}) => {
  const left = join(WORKSPACE, "figures-slow-left.csv");
  const right = join(WORKSPACE, "figures-slow-right.csv");
  writeFileSync(left, "id,a,b\n1,1,10\n2,2,20\n3,3,30\n");
  writeFileSync(right, "id,a,b\n1,1,11\n2,2,21\n3,4,31\n");
  const grid = await compareFiles(window, left, right);
  const feet = grid.locator(".footbox");
  await header(grid, "a").click();
  await expectFigures(feet.nth(0), "Count3Sum6Average2.00");
  await expectFigures(feet.nth(1), "Count3Sum7Average2.33");

  const slow = await holdFigures(grid);
  const watches = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await header(grid, "b").click();
  for (const foot of [feet.nth(0), feet.nth(1)]) {
    await expect(foot.locator(".footfigure.muted")).toHaveCount(3);
  }
  await expectFigures(feet.nth(0), "Count3Sum6Average2.00");
  await expectFigures(feet.nth(1), "Count3Sum7Average2.33");

  const other = await watchFigures(feet.nth(1));
  await slow.release("left");
  await expectFigures(feet.nth(0), "Count3Sum60Average20.00");
  await expect(feet.nth(0).locator(".footfigure.muted")).toHaveCount(0);
  await expectFigures(feet.nth(1), "Count3Sum7Average2.33");
  expect((await other.stop()).changes, "changes to the other pane's foot").toBe(0);

  await slow.release("right");
  await expectFigures(feet.nth(1), "Count3Sum63Average21.00");
  await expect(feet.nth(1).locator(".footfigure.muted")).toHaveCount(0);
  for (const watch of watches) {
    const watched = await watch.stop();
    expect(watched.same, "the same figure elements").toBe(true);
    expect(watched.rebuilt, "figure elements added or removed").toEqual([]);
    expectFiguresInEveryFrame(watched.frames);
    expectFootNeverGlitches(watched.boxes);
  }

  // A block in the left pane, then a whole column: the right foot has no old figures.
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await cell("10").click();
  await expectFigures(feet.nth(1), "");
  await cell("20").click({ modifiers: ["Shift"] });
  await slow.release("left");
  await expectFigures(feet.nth(0), "Count2Sum30Average15.00");
  const [shown, empty] = [await watchFigures(feet.nth(0)), await watchFigures(feet.nth(1))];
  await header(grid, "a").click();
  await expect(feet.nth(0).locator(".footfigure.muted")).toHaveCount(3);
  await expect(async () => {
    await feet.nth(1).locator(".footsize").hover();
    await expect(grid.locator("#barcard")).toContainText(COUNTING, { timeout: 3_000 });
  }).toPass();
  await expectFigures(feet.nth(1), "");
  await slow.release("left");
  await expectFigures(feet.nth(0), "Count3Sum6Average2.00");
  await expectFigures(feet.nth(1), "");
  await slow.release("right");
  await expectFigures(feet.nth(1), "Count3Sum7Average2.33");
  expectFootNeverGlitches((await shown.stop()).boxes);
  expectFiguresComeTogether((await empty.stop()).frames);

  // While both feet are grey, the right Sum's card still gives the left Sum and the difference.
  await header(grid, "b").click();
  for (const foot of [feet.nth(0), feet.nth(1)]) {
    await expect(foot.locator(".footfigure.muted")).toHaveCount(3);
  }
  const sum = feet.nth(1).getByRole("button", { name: "Sum 7" });
  await expectFigureCard(grid, sum, "Sum of 3 number cellsLeft: 6 · +1Click to copy");
});

/**
 * In a comparison of two workbooks of 12 sheets, each pane's strip of
 * [[sheet tabs]] keeps its place and width in every painted frame while the
 * selection in the left pane goes from a block to another and to none with
 * Escape. The left strip scrolls with its arrows to each sheet beside the
 * figures, and in a narrow pane keeps one tab and its arrows (`stripRoom`).
 * `viewer-bar.spec.ts` checks the viewer (parity).
 */
test("a selection does not move or narrow either pane's sheet tabs", async ({ app, window }) => {
  await resize(app, window, 1600);
  const left = await placeSheets(window, "figures-months-left.xlsx", MONTHS);
  const right = await placeSheets(window, "figures-months-right.xlsx", [
    "January=id,name*",
    ...MONTHS.slice(1),
  ]);
  const grid = await compareFiles(window, join(WORKSPACE, left), join(WORKSPACE, right));
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true }).first();
  await expect(cell("id 1")).toBeVisible();
  const feet = grid.locator(".footbox");
  const strips = [await watchStrip(feet.nth(0)), await watchStrip(feet.nth(1))];

  await cell("id 1").click();
  await cell("name 2").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count4");
  await cell("id 1").click();
  await cell("id 2").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count2");
  await window.keyboard.press("Escape");
  await expectFigures(feet.nth(0), "");
  for (const strip of strips) {
    expectStripStill(await strip.stop());
  }

  const tabs = sheetTabs(grid, "Left");
  const before = grid.getByRole("button", { name: "Scroll left sheets left" });
  const after = grid.getByRole("button", { name: "Scroll left sheets right" });
  await expectEachSheetReached(tabs, before, after);
  await cell("id 1").click();
  await cell("name 2").click({ modifiers: ["Shift"] });
  await expectFigures(feet.nth(0), "Count4");
  await expectEachSheetReached(tabs, before, after);
  await expectNarrowFootKeepsOneTab(app, window, feet.nth(0), 1600);
});

/**
 * A column is selected on both sides, so each pane's foot shows the
 * [[selection figures]] of its own file's column, at its own decimals
 * (ADR-0107). `viewer-bar.spec.ts` checks the viewer (parity).
 */
test("a header click shows each side's selection figures in its own foot", async ({ window }) => {
  const left = join(WORKSPACE, "figures-column-left.csv");
  const right = join(WORKSPACE, "figures-column-right.csv");
  writeFileSync(left, "id,price,qty\n1,19.99,12\n2,5,4800\n3,1000,3\n");
  writeFileSync(right, "id,price,qty\n1,21,12\n2,4.5,4800\n3,999,3\n");
  const grid = await compareFiles(window, left, right);
  await expect(grid.getByRole("gridcell", { name: "19.99", exact: true })).toBeVisible();
  const feet = grid.locator(".footbox");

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

/**
 * A click on a figure puts its value on the clipboard without groups, as in a
 * viewer (`viewer-bar.spec.ts`, parity). The right Sum's hover card also gives the
 * left Sum and the difference, at the right side's decimals, with its sign.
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
  await app.evaluate(({ clipboard }) => clipboard.clear());

  await sum.click();
  await expect.poll(clipboard).toBe("1025.25");
  await expectFigureCard(grid, sum, "Sum of 3 number cellsLeft: 1,024.99 · +0.26Click to copy");
});

/**
 * A pane's foot with too little room drops whole items, Average first, and
 * keeps Sum (`footFit`). `viewer-bar.spec.ts` checks the viewer (parity).
 */
test("a narrow pane's foot drops Average and keeps Sum", async ({ app, window }) => {
  await resize(app, window, 1600);
  const left = join(WORKSPACE, "figures-narrow-left.csv");
  const right = join(WORKSPACE, "figures-narrow-right.csv");
  writeFileSync(left, "id,amount\n1,1234567.25\n2,7654321.75\n3,1111111.50\n");
  writeFileSync(right, "id,amount\n1,1234567.5\n2,7654321.5\n3,1111111.75\n");
  const grid = await compareFiles(window, left, right);
  const cell = (name: string): Locator => grid.getByRole("gridcell", { name, exact: true });
  const foot = grid.locator(".footbox").nth(0);
  await cell("1,111,111.50").click();
  await cell("1,234,567.25").click({ modifiers: ["Shift"] });
  await expect(foot.locator(".footfigures")).toHaveText(
    "Count3Sum10,000,000.50Average3,333,333.50",
  );

  await expectFootDropsAverageFirst(app, window, foot, 1600);
});

/** The editor's foreground, as the tab's body takes it, as a colour. */
function editorInk(grid: FrameLocator): Promise<string> {
  return grid.locator("body").evaluate((body) => getComputedStyle(body).color);
}

/**
 * The [[pane divider]] runs from between the two paths down to between the two
 * feet. It drags from the grid and the foot, the whole of it moving as one,
 * and never shutting a pane, and a double click there returns the split to
 * even. In the path row it is *Swap Sides* (ADR-0070): a press-and-drag there
 * does not move the split, and a double click there does not reset it.
 */
test("the pane divider drags from the foot and not from the path row", async ({
  front,
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, placed.left, placed.right);
  await counted(grid, COUNTS);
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
test("the pane divider on the Columns page is the tab's one split, under Swap Sides", async ({
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  const grid = await compareFiles(window, placed.left, placed.right);
  await counted(grid, COUNTS);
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
test("a window resize on the Columns page keeps the divider under Swap Sides, at the floor", async ({
  app,
  window,
}) => {
  const placed = await placePair(window, UNEVEN_BLOCK);
  await resize(app, window, ROOMY);
  const grid = await compareFiles(window, placed.left, placed.right);
  await counted(grid, COUNTS);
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
