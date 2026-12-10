/** The viewer's UI tests: the bar, the foot, the help panel, the hover cards and the layout. */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { place, SHARED_ROWS_CSV } from "./files.ts";
import {
  activeWebview,
  barStageOf,
  expectInTheBar,
  expectRefreshGlyph,
  barSays,
  expectBarWords,
  expect,
  explorerMenu,
  offTheBarsLine,
  openHelp,
  openLink,
  runCommand,
  test,
  resize,
  ROOMY_BAR,
  WORKSPACE,
  pageTab,
  listenToStatus,
  statusWidth,
} from "./vscode.ts";
import { barReached } from "../src/view/room.ts";
import type { BarStep } from "../src/view/room.ts";
import {
  FILTER,
  COUNT,
  openOrders,
  runFilter,
} from "./viewer-shared.ts";

/**
 * *Help* in the title bar opens the same panel as a comparison's (ADR-0072),
 * drawn by one class: *Read the tab* and *Keys*, without the comparison's
 * *Marks* and its difference keys. Esc closes it.
 */
test("Help in the title bar opens the viewer's help panel, without the comparison's marks", async ({
  window,
}) => {
  const name = await place(window, SHARED_ROWS_CSV);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByTestId("column-header").first()).toBeVisible();
  const panel = await openHelp(window, grid);
  await expect(panel.getByRole("heading")).toHaveText(["Read the tab", "Keys"]);
  await expect(panel.locator(".helpsample, .helprowsign")).toHaveCount(0);
  // The viewer's Read the tab has the entries of both tabs, and none that only a comparison has.
  const named = panel.locator(".helpterm .helpword");
  for (const term of ["Columns page", "Column stats", "Sheet tabs"]) {
    await expect(named.getByText(term, { exact: true }), term).toBeVisible();
  }
  for (const term of [
    "Pane divider",
    "Quiet column",
    "Column filter",
    "Collapsed run",
    "Difference map",
  ]) {
    await expect(named.getByText(term, { exact: true }), term).toHaveCount(0);
  }
  await expect(panel.locator(".helpword").getByText(/^(⌘C|Ctrl\+C)$/)).toBeVisible();
  await expect(panel.locator(".helpword").getByText(/F5$/)).toHaveCount(0);
  // The viewer has no status switch, so no solo key.
  await expect(panel.locator(".helpword").getByText(/Click$/)).toHaveCount(0);
  await panel.locator(".helptitle").click();
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  // The palette's Captain Grid: Help opens it too.
  await runCommand(window, "Captain Grid: Help");
  await expect(panel).toBeVisible();
});

/**
 * A click on a column's header gives the [[selection figures]] of every row
 * the lens shows, not only those the grid holds (ADR-0107); a filter leaves
 * its rows out. `comparison-bar.spec.ts` checks the comparison. One code draws
 * the foot on both sides, so the other foot tests are on that side only
 * (ADR-0117). This test stays for the viewer's own engine question.
 */
test("a header click in a viewer shows the figures of the whole column", async ({ window }) => {
  const file = join(WORKSPACE, "figures-column.csv");
  const rows = Array.from({ length: 2000 }, (_, at) => `${at + 1},${at + 1}`);
  writeFileSync(file, `id,n\n${rows.join("\n")}\n`);
  await openLink(window, "view", { file });
  const grid = activeWebview(window);
  const figures = grid.locator(".footbox .footfigures");
  await expect(grid.getByRole("gridcell", { name: "1", exact: true }).first()).toBeVisible();

  await grid.getByTestId("column-header").getByText("n", { exact: true }).click();
  await expect(figures).toHaveText("Count2,000Sum2,001,000Average1,000.50");
  await expect(grid.getByTestId("figures-said")).toHaveText(
    "Count 2,000, Sum 2,001,000, Average 1,000.50",
  );
});

/**
 * *Refresh* is a glyph at every step, its word kept as its name and card,
 * as in a comparison (parity, `comparison-bar.spec.ts`). A file that moved still
 * says so in words, on a tag joined to the glyph.
 */
test("the viewer's Refresh is a glyph named Refresh, joined to the tag when the file has moved", async ({
  app,
  window,
}) => {
  await resize(app, window, ROOMY_BAR);
  const name = "refresh-glyph.csv";
  writeFileSync(join(WORKSPACE, name), "id,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    expect(await barStageOf(grid)).toBe("full");
    await expectRefreshGlyph(grid);

    writeFileSync(join(WORKSPACE, name), "id,name\n1,ann\n2,bob\n3,cy\n");

    await expectRefreshGlyph(grid, "Changed");
    await expect(grid.getByRole("group", { name: "The file has changed on disk." })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

test("the viewer's bar drops its words one group at a time, as a comparison's does, and gets them back", async ({ app, clipboard, front, window }) => {
  await resize(app, window, ROOMY_BAR);
  const { grid, filterBox } = await openOrders(window);
  /**
   * The filter bar's [[hover card]]s, and the quiet button's, open after a short
   * wait on hover, and at once on the focus. The `?` has its card only, and no
   * browser tooltip. One code draws these cards on both sides, so only this side
   * checks the `?` card (ADR-0117).
   */
  await test.step("the viewer's copy, ? and quiet cards open after a wait on hover, and at once on a focus that Tab moves", async () => {
    const copy = grid.getByRole("button", { name: /as Python$/ });
    const help = grid.getByRole("button", { name: "Filter syntax" });
    const copyCard = grid.locator("#copytip");
    const helpCard = grid.locator("#filterhelp");
    const quiet = grid.getByRole("button", { name: "Show 1 hidden column" });
    const quietCard = grid.locator("#quietcard");

    // The quiet button's card, which a column hidden by hand brings, waits too.
    const customer = grid.getByTestId("column-header").filter({ hasText: "customer" });
    await customer.getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
    // The focus in the tab, so Esc goes to it.
    await grid.getByText("Köln", { exact: true }).click();
    await quiet.hover();
    await expect(quietCard).toBeHidden();
    await expect(quietCard).toBeVisible();
    // Esc closes it, and leaves no carry-over that opens the next card at once.
    await window.keyboard.press("Escape");
    await expect(quietCard).toBeHidden();

    // The copy icon and the `?` show only while the box has the focus (ADR-0092).
    await filterBox.focus();
    await copy.hover();
    await expect(copyCard).toBeHidden();
    await expect(copyCard).toBeVisible();
    // The icon's name for a screen reader is the card's heading.
    await expect(copyCard.locator(".filterhelphead")).toHaveText(
      (await copy.getAttribute("aria-label")) ?? "",
    );
    // Esc closes the card first, and the box keeps the focus, so the icons stay.
    await window.keyboard.press("Escape");
    await expect(copyCard).toBeHidden();
    await expect(filterBox).toBeFocused();

    await expect(help).not.toHaveAttribute("title");
    await help.hover();
    await expect(helpCard).toBeHidden();
    await expect(helpCard).toBeVisible();
    await expect(help).toHaveAttribute("aria-expanded", "true");

    // Tab onto the icon opens the copy card with no wait.
    await filterBox.focus();
    await window.keyboard.press("Tab");
    await expect(copy).toBeFocused();
    await expect(copyCard).toBeVisible({ timeout: 250 });

    // A press still says that the copy worked.
    await copy.click();
    await expect(copyCard).toContainText("Copied to the clipboard.");
  });
  await test.step("the viewer's bar drops its words one group at a time, as a comparison's does, and gets them back", async () => {
    await grid.getByText("Köln", { exact: true }).click();
    await expect.poll(() => barStageOf(grid)).toBe("full");
    // A column hidden by hand brings the columns button.
    const columns = grid.getByRole("button", { name: "Show 1 hidden column", exact: true });
    const readAs = grid.getByRole("button", { name: "Read as", exact: true });
    const goTo = grid.getByRole("button", { name: "Go to column", exact: true });
    const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
    await expect(columns).toHaveText("Show 1 hidden column", { useInnerText: true });
    await expect(goTo).toHaveText("Go to column", { useInnerText: true });
    await expect(refresh).toHaveText("", { useInnerText: true });
    expect(await barStageOf(grid)).toBe("full");

    // Narrowed a step at a time: the viewer's steps come in the comparison's
    // order, without the arrows and the counts it does not have, each group's
    // words gone from its step on, and the bar one line at each.
    let width = ROOMY_BAR;
    let stage: BarStep = "full";
    const seen: BarStep[] = [stage];
    while (stage !== "icons") {
      width -= 12;
      expect(width, "the bar reaches its last step").toBeGreaterThan(300);
      await resize(app, window, width);
      const says = await barSays(grid);
      expectBarWords(
        says,
        { label: "Show 1 hidden column", short: "1 hidden", count: "1" },
        `at ${width}px`,
      );
      expect(barReached(says.stage, stage), `${says.stage} after ${stage}, at ${width}px`).toBe(true);
      expect(await offTheBarsLine(grid), `at ${width}px`).toBeLessThan(4);
      if (says.stage !== stage) {
        seen.push(says.stage);
      }
      stage = says.stage;
    }
    // The page switch drops its words first, before the tools drop theirs.
    // Read as is its glyph alone at every step, so `readas` saves no room.
    expect(seen).toEqual(["full", "pages", "goto", "columns", "icons"]);
    // Each control its glyph alone (the columns button its count), its label
    // kept as its name and its tooltip or card.
    for (const control of [readAs, goTo, refresh]) {
      await expect(control).toBeVisible();
      await expect(control).toHaveText("", { useInnerText: true });
    }
    for (const page of ["Rows", "Columns"] as const) {
      await expect(pageTab(grid, page)).toHaveText("", { useInnerText: true });
      await expect(pageTab(grid, page)).not.toHaveAttribute("title");
    }
    await expect(columns).toHaveText("1", { useInnerText: true });
    // Read as, Go to column and Refresh have a hover card, and no browser tooltip as well.
    await expect(readAs).not.toHaveAttribute("title");
    await expect(goTo).not.toHaveAttribute("title");
    await expect(refresh).not.toHaveAttribute("title");
    await columns.hover();
    await expect(
      grid.locator("#quietcard").getByText("Show 1 hidden column", { exact: true }),
    ).toBeVisible();
    await grid.locator(".paths").hover();
    // Narrower still, it stays at its last step, and the filter box, in the bar,
    // narrows to the room left, and does not cover the tools (ADR-0092).
    await resize(app, window, width - 100);
    await expect.poll(() => barStageOf(grid)).toBe("icons");
    expect(await offTheBarsLine(grid)).toBeLessThan(4);
    await expectInTheBar(grid);

    await resize(app, window, ROOMY_BAR);
    await expect(goTo).toHaveText("Go to column", { useInnerText: true });
    await expect(refresh).toHaveText("", { useInnerText: true });
    expect(await offTheBarsLine(grid)).toBeLessThan(4);
  });
  /**
   * A viewer's bar is not as full as a comparison's, so its count stays at each
   * step of the bar (ADR-0062). `comparison-bar.spec.ts` checks that a comparison's
   * leaves at `countout`, the one difference between the two.
   */
  await test.step("out of room, a viewer's count stays in the bar", async () => {
    const { status } = await listenToStatus(grid);
    await runFilter(filterBox, FILTER);
    await expect(grid.getByText(COUNT, { exact: true })).toBeVisible();
    await filterBox.blur();
    await expect.poll(() => barStageOf(grid)).toBe("full");

    let width = ROOMY_BAR;
    let stage = "full";
    while (stage !== "icons") {
      width -= 24;
      expect(width, "the bar reaches its last step").toBeGreaterThan(300);
      await resize(app, window, width);
      stage = (await barSays(grid)).stage;
      expect(stage).not.toBe("countout");
      // Drawn, whole or short (`2/3`, about 20px), and not out of the bar, where it is 1px.
      expect(await statusWidth(status), `at ${stage}`).toBeGreaterThan(10);
    }
  });
});
