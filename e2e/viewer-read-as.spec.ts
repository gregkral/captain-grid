/** The viewer's UI tests: Read as, the sheet tabs and the encodings. */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { placeSheets, placeTitledTyped, placeTyped } from "./files.ts";
import {
  activeWebview,
  clearOpenSelection,
  clickPlace,
  expectPlace,
  railsAt,
  type Place,
  expect,
  explorerMenu,
  runCommand,
  test,
  resize,
  WORKSPACE,
} from "./vscode.ts";
import {
  runFilter,
  SHEETS,
} from "./viewer-shared.ts";

/**
 * A workbook's sheets as tabs in the viewer's foot: a press reads that sheet at
 * once. Each sheet keeps its own arrangement (ADR-0032, amendment of
 * 2026-11-11): nothing set on one is carried to another, though the columns of
 * each have the same names and places. A sheet that comes back has its pin,
 * hide, sort, filter and column widths as the user left them.
 */
test("a workbook's sheet tab reads its sheet, afresh the first time, and as it was left on return", async ({
  window,
}) => {
  const name = await placeSheets(window, "kept-sheets.xlsx", [
    "north=id,name,city",
    "south=id,name,city",
  ]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const tabs = grid.getByRole("tablist", { name: "Sheets" });
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  // The stylesheet's unseen bold copy of the name is not read out with it.
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAccessibleName("north");
  // The bar offers no sheet.
  await expect(grid.getByRole("button", { name: /^Sheet/ })).toHaveCount(0);
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const column = (named: string): Locator =>
    grid.getByTestId("column-header").filter({ hasText: named });

  await column("id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await column("name").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Sort Descending" }).click();
  await column("city").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await runFilter(filterBox, "name 2");
  // Make the name column wider by 120 pixels at its grip.
  const width = async (): Promise<number> => (await column("name").boundingBox())!.width;
  const narrow = await width();
  const grip = (await column("name").locator(".grip").boundingBox())!;
  await window.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await window.mouse.down();
  await window.mouse.move(grip.x + grip.width / 2 + 120, grip.y + grip.height / 2, { steps: 8 });
  await window.mouse.up();
  await expect.poll(width).toBeGreaterThan(narrow + 100);
  const wide = await width();
  await expect(column("id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(column("name").getByRole("button", { name: /is sorted descending/ })).toBeVisible();
  await expect(column("city")).toHaveCount(0);
  await expect(grid.getByText("1 of 2 rows", { exact: true })).toBeVisible();

  await tabs.getByRole("tab", { name: "south" }).click();

  await expect(tabs.getByRole("tab", { name: "south" })).toHaveAttribute("aria-selected", "true");
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "false");
  await expect(column("city")).toHaveCount(1);
  await expect(column("id").getByRole("button", { name: "Unpin id" })).toHaveCount(0);
  await expect(column("name").getByRole("button", { name: /is sorted/ })).toHaveCount(0);
  await expect(filterBox).toHaveValue("");
  expect(await width()).toBeLessThan(wide - 100);

  await tabs.getByRole("tab", { name: "north" }).click();

  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await expect(column("id").getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(column("name").getByRole("button", { name: /is sorted descending/ })).toBeVisible();
  await expect(column("city")).toHaveCount(0);
  await expect(filterBox).toHaveValue("name 2");
  await expect(grid.getByText("1 of 2 rows", { exact: true })).toBeVisible();
  expect(await width()).toBe(wide);
});

/**
 * A viewer pointed at another file is another workbook: the arrangement kept
 * for a sheet of the old file does not come back on the new file's sheet of
 * the same name (ADR-0032, amendment of 2026-11-11).
 */
test("a viewer pointed at another file forgets the arrangements of the old file's sheets", async ({
  window,
}) => {
  const name = await placeSheets(window, "forget-sheets.xlsx", ["north=id,name", "south=id,name"]);
  // The other file's sheets have the same names and an id, and a column of
  // their own to know each by.
  await placeSheets(window, "forget-other.xlsx", ["north=id,zone", "south=id,area"]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const tabs = grid.getByRole("tablist", { name: "Sheets" });
  const id = grid.getByTestId("column-header").filter({ hasText: "id" });
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await tabs.getByRole("tab", { name: "south" }).click();
  await expect(tabs.getByRole("tab", { name: "south" })).toHaveAttribute("aria-selected", "true");
  await id.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await expect(id.getByRole("button", { name: "Unpin id" })).toBeVisible();
  // South is left with its pin kept, and the other file opens on its first sheet.
  await tabs.getByRole("tab", { name: "north" }).click();
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  // Landed: north is seen for the first time, so nothing is pinned on it.
  await expect(id.getByRole("button", { name: "Unpin id" })).toHaveCount(0);

  const field = grid.getByRole("combobox", { name: "File path", exact: true });
  await field.fill(join(WORKSPACE, "forget-other.xlsx"));
  await field.press("Enter");
  await expect(grid.getByTestId("column-header").filter({ hasText: "zone" })).toHaveCount(1);
  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await tabs.getByRole("tab", { name: "south" }).click();

  await expect(tabs.getByRole("tab", { name: "south" })).toHaveAttribute("aria-selected", "true");
  await expect(grid.getByTestId("column-header").filter({ hasText: "area" })).toHaveCount(1);
  await expect(id).toHaveCount(1);
  await expect(id.getByRole("button", { name: "Unpin id" })).toHaveCount(0);
});

/** A sheet long and wide enough to scroll down and sideways: an `id` and 30 more columns, over 200 rows. */
const LONG_WIDE = `north=id,${Array.from({ length: 30 }, (_, at) => `c${at + 1}`).join(",")}@200`;

/**
 * Open `name`, a workbook of a long, wide *north* sheet and a small *south*
 * one. On north, pin `id`, and run `filter` where one is given. Scroll down
 * and sideways, and select a cell. Then go to south. Gives back the grid, its
 * sheet tabs, the pinned header and the place left on north.
 */
async function leaveNorth(
  window: Page,
  name: string,
  filter?: string,
): Promise<{ grid: FrameLocator; tabs: Locator; id: Locator; place: Place }> {
  await placeSheets(window, name, [LONG_WIDE, "south=id,name"]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  const tabs = grid.getByRole("tablist", { name: "Sheets" });
  const id = grid.getByTestId("column-header").filter({ hasText: /^id/ });
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true })).toBeVisible();
  await id.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await expect(id.getByRole("button", { name: "Unpin id" })).toBeVisible();
  if (filter !== undefined) {
    await runFilter(grid.getByRole("textbox", { name: "Filter" }), filter);
    await expect(grid.getByText("200 of 200 rows", { exact: true })).toBeVisible();
  }
  await grid.getByTestId("grid-scroll").evaluate((scroll) => {
    scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) / 2;
  });
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true })).toHaveCount(0);
  await grid
    .locator(".rail")
    .first()
    .evaluate((rail) => {
      rail.scrollLeft = 300;
    });
  await expect.poll(() => railsAt(grid)).toEqual([300]);
  const place = await clickPlace(window, grid);
  await tabs.getByRole("tab", { name: "south" }).click();
  await expect(tabs.getByRole("tab", { name: "south" })).toHaveAttribute("aria-selected", "true");
  await expect(grid.getByRole("gridcell", { name: "name 1", exact: true })).toBeVisible();
  return { grid, tabs, id, place };
}

/**
 * A sheet that comes back unchanged on disk is where the user left it: the
 * rows they read, as far sideways, with their cell selected (ADR-0032,
 * amendment of 2026-11-11). Its filter runs again first, and the place lands
 * after it.
 */
test("a viewer's sheet that comes back unchanged is at the place it was left", async ({
  window,
}) => {
  const { grid, tabs, id, place } = await leaveNorth(window, "place-sheets.xlsx", "id");

  await tabs.getByRole("tab", { name: "north" }).click();

  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await expect(id.getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(grid.getByRole("textbox", { name: "Filter" })).toHaveValue("id");
  await expect(grid.getByText("200 of 200 rows", { exact: true })).toBeVisible();
  await expectPlace(window, grid, place);
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true })).toHaveCount(0);
});

/**
 * A sheet whose file was written while the user was on another sheet comes
 * back with its lenses, and its place follows the refresh rule: the grid is
 * at its first row, and a selected row is not kept (ADR-0024, ADR-0039).
 */
test("a viewer's sheet changed on disk while away keeps its lenses and starts at its top", async ({
  window,
}) => {
  const { grid, tabs, id, place } = await leaveNorth(window, "moved-sheets.xlsx");
  // Written again, so the file has moved, though it holds the same rows.
  await placeSheets(window, "moved-sheets.xlsx", [LONG_WIDE, "south=id,name"]);

  await tabs.getByRole("tab", { name: "north" }).click();

  await expect(tabs.getByRole("tab", { name: "north" })).toHaveAttribute("aria-selected", "true");
  await expect(id.getByRole("button", { name: "Unpin id" })).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "id 1", exact: true })).toBeInViewport();
  await grid.getByTestId("grid-scroll").evaluate((scroll) => {
    scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) / 2;
  });
  const cell = grid.getByRole("gridcell", { name: place.row, exact: true }).first();
  await expect(cell).toBeVisible();
  await window.mouse.move(0, 0);
  await expect
    .poll(() => cell.evaluate((element) => getComputedStyle(element).boxShadow))
    .not.toBe(place.marks);
});

/** What a viewer's page looked like as a ghost was added to it, recorded by `watchGhosts`. */
type Ghosted = {
  /** The card's lines: its heading, its step and its clock. */
  card: string[];
  cancel: boolean;
  /** The lit sheet tab, and the ones said to be not pressable. */
  lit: string[];
  held: string[];
  /** Whether the ghost is what is drawn where the column header is. */
  overHeader: boolean;
};

/**
 * Record each ghost added to the viewer's page from now on, and the page around
 * it at that moment: the read it stands for may land before any assertion
 * could look, so the page watches for itself.
 */
async function watchGhosts(grid: FrameLocator): Promise<() => Promise<Ghosted[]>> {
  await grid.locator("body").evaluate(() => {
    const seen: Ghosted[] = [];
    Object.assign(window, { ghosted: seen });
    const named = (selector: string): string[] =>
      [...document.querySelectorAll<HTMLElement>(selector)].map((tab) => tab.dataset.name ?? "");
    new MutationObserver((records) => {
      for (const node of records.flatMap((record) => [...record.addedNodes])) {
        if (!(node instanceof HTMLElement) || !node.classList.contains("ghost")) {
          continue;
        }
        const header = document
          .querySelector("[data-testid=column-header]")!
          .getBoundingClientRect();
        const there = document.elementFromPoint(
          header.left + header.width / 2,
          header.top + header.height / 2,
        );
        seen.push({
          card: [...node.querySelectorAll<HTMLElement>(".ghostread > div")]
            .filter((line) => !line.hidden)
            .map((line) => line.textContent ?? ""),
          cancel: node.querySelector(".ghostcancel") !== null,
          lit: named(".sheettab.on"),
          held: named('.sheettab[aria-disabled="true"]'),
          overHeader: there !== null && node.contains(there),
        });
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  return () =>
    grid.locator("body").evaluate(() => (window as unknown as { ghosted: Ghosted[] }).ghosted);
}

test("a workbook's sheet tab stands the ghost until its sheet lands", async ({ window }) => {
  const name = await placeSheets(window, "ghost-sheets.xlsx", SHEETS.slice(0, 3));
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("on north region", { exact: true })).toBeVisible();

  /**
   * Another sheet is waited on as the first was: its tab lit at once, the others
   * held, and the first read's ghost over the grid and its header, naming the
   * file and the sheet, and gone once the sheet is on screen.
   */
  await test.step("a workbook's sheet tab stands the ghost until its sheet lands", async () => {
    const ghosts = await watchGhosts(grid);

    await grid.getByRole("tab", { name: "south region" }).click();

    await expect(grid.getByText("on south region", { exact: true })).toBeVisible();
    await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
    const ghosted = await ghosts();
    expect(ghosted).toHaveLength(1);
    const seen = ghosted[0]!;
    const [heading, step, clock] = seen.card;
    expect([heading, step]).toEqual([`Reading ${name}`, "Sheet: south region"]);
    expect(clock).toMatch(/^\d+(\.\d)? (B|KB) · \d\d:\d\d$/);
    expect(seen.cancel).toBe(false);
    expect(seen.lit).toEqual(["south region"]);
    expect(seen.held).toEqual(["north region", "east region"]);
    expect(seen.overHeader).toBe(true);
    await expect(grid.getByRole("tab", { name: "north region" })).not.toHaveAttribute(
      "aria-disabled",
    );
  });

  /**
   * A sheet that cannot be read takes its ghost away and leaves the sheet it was
   * pressed from: its rows, its tab lit, and the failure said over them.
   */
  await test.step("a workbook's sheet that fails to read leaves the sheet before it", async () => {
    // The first step left the viewer on the south sheet: back on north, then the file goes.
    await grid.getByRole("tab", { name: "north region" }).click();
    await expect(grid.getByText("on north region", { exact: true })).toBeVisible();
    await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
    // No workbook any more, though the name is the same.
    writeFileSync(join(WORKSPACE, name), "not a workbook");

    await grid.getByRole("tab", { name: "south region" }).click();

    await expect(grid.getByRole("button", { name: "Show Log" })).toBeVisible();
    await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
    await expect(grid.getByText("on north region", { exact: true })).toBeVisible();
    await expect(grid.getByRole("tab", { name: "north region" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(grid.getByRole("tab", { name: "south region" })).not.toHaveAttribute(
      "aria-disabled",
    );
  });
});

/**
 * A csv read another way is waited on as a comparison's apply is: the first
 * read's ghost over the grid and its header, naming the file and the change
 * from what was read to what will be, and gone once the rows land read anew.
 */
test("a csv's Read as stands the ghost until its file lands read the new way", async ({
  window,
}) => {
  const name = "ghost-semicolons.csv";
  writeFileSync(join(WORKSPACE, name), "id;name\n1;ann\n2;bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    const ghosts = await watchGhosts(grid);

    await grid.getByRole("button", { name: "Read as" }).click();
    await grid.getByRole("combobox", { name: "Delimiter" }).selectOption({ label: "comma" });

    await expect(grid.getByText("1;ann", { exact: true })).toBeVisible();
    await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
    const ghosted = await ghosts();
    expect(ghosted).toHaveLength(1);
    const seen = ghosted[0]!;
    const [heading, step, clock] = seen.card;
    expect([heading, step]).toEqual([`Reading ${name}`, "Delimiter: semicolon (detected) → comma"]);
    expect(clock).toMatch(/^\d+(\.\d)? (B|KB) · \d\d:\d\d$/);
    expect(seen.cancel).toBe(false);
    expect(seen.overHeader).toBe(true);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A csv no delimiter splits is read as one column, and *Read as* says so: a tag
 * on the button, and the sentence over the file's settings. A delimiter the
 * user picks is no longer detection's to have missed, so the notice goes.
 * One *Read as* draws the tag and the sentence on both sides, each pane's over
 * its own file, so only this side checks it (ADR-0117).
 */
test("a csv no delimiter splits says it was read as one column", async ({ window }) => {
  const name = "double-colon.csv";
  writeFileSync(join(WORKSPACE, name), "id::name\n1::ann\n2::bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("1::ann", { exact: true })).toBeVisible();
    const tag = grid.getByText("One column", { exact: true });
    await expect(tag).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const notice = grid.getByText(/read as one column.*fixed-width file are not read/);
    await expect(notice).toBeVisible();

    await grid.getByRole("combobox", { name: "Delimiter" }).selectOption({ label: "semicolon" });
    await expect(grid.getByRole("combobox", { name: "Delimiter" })).toHaveValue(";");
    await expect(notice).toBeHidden();
    await expect(tag).toBeHidden();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * "Other…" takes a delimiter outside the four: typed and entered, the file is
 * read again split by it, and the select says the character. One that is not
 * one ASCII character is refused in Captain Grid's words, and the grid read before
 * stays on screen.
 */
test("a delimiter typed into Other… re-splits the grid, and one it cannot read is refused", async ({
  window,
}) => {
  const name = "caret.csv";
  writeFileSync(join(WORKSPACE, name), "id^name\n1^ann\n2^bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("1^ann", { exact: true })).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const delimiter = grid.getByRole("combobox", { name: "Delimiter" });
    await delimiter.selectOption({ label: "Other…" });
    const other = grid.getByRole("textbox", { name: "Delimiter, other" });
    await other.fill("^");
    await other.press("Enter");
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await expect(grid.getByText("1^ann", { exact: true })).toBeHidden();
    await expect(delimiter.locator("option:checked")).toHaveText("^");

    await delimiter.selectOption({ label: "Other…" });
    await other.fill("::");
    await other.press("Enter");
    await expect(grid.getByText("caret.csv cannot be read with that delimiter")).toBeVisible();
    await expect(grid.getByText(/A delimiter is one ASCII character/).first()).toBeVisible();
    await expect(grid.getByRole("status", { name: /^Reading/ })).toHaveCount(0);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * The encodings beyond detection's: one from the list reads a character only
 * it has, and "Other…" takes any codec Python knows. A name Python does not
 * know is refused in Captain Grid's words, and the grid read before stays.
 * One *Read as* draws it on both sides, and the comparison's stage and apply
 * of an "Other…" pick are checked with a delimiter, so only this side checks
 * an encoding (ADR-0117).
 */
test("an encoding chosen from the list or typed into Other… reads its characters", async ({
  window,
}) => {
  const name = "central.csv";
  // Windows-1250's ř, which detection's Windows-1252 reads as ø.
  writeFileSync(join(WORKSPACE, name), Buffer.from("id,name\n1,Dvo\xf8\xe1k\n", "latin1"));
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("Dvoøák", { exact: true })).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const encoding = grid.getByRole("combobox", { name: "Encoding" });
    await expect(encoding.locator("option").first()).toHaveText("Windows-1252 (detected)");
    await encoding.selectOption({ label: "Windows-1250" });
    await expect(grid.getByText("Dvořák", { exact: true })).toBeVisible();

    await encoding.selectOption({ label: "Other…" });
    const other = grid.getByRole("textbox", { name: "Encoding, other" });
    await expect(other).toBeFocused();
    await other.fill("cp1250");
    await other.press("Enter");
    await expect(encoding.locator("option:checked")).toHaveText("cp1250");
    await expect(grid.getByText("Dvořák", { exact: true })).toBeVisible();

    await encoding.selectOption({ label: "Other…" });
    await other.fill("klingon");
    await other.press("Enter");
    await expect(grid.getByText("central.csv cannot be read with that encoding")).toBeVisible();
    await expect(grid.getByText(/An encoding is a text codec Python knows/).first()).toBeVisible();
    await expect(grid.getByText("Dvořák", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A csv with a title over its column names is read from the header row set in
 * *Read as* (ADR-0064): at once, the rows above it gone, the button tagged
 * with the row, the header's own number over the row numbers, and the row
 * remembered for the file's next open. Rows count from 1, as Excel counts
 * (ADR-0065).
 */
test("a csv's header row set in Read as reads its names from that row, and is remembered", async ({
  window,
}) => {
  const name = "titled-viewer.csv";
  writeFileSync(join(WORKSPACE, name), "Sales report,\nexported Monday,\nid,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    const readAs = grid.getByRole("button", { name: "Read as" });
    await expect(readAs.getByText(/^H\d/)).toHaveCount(0);
    // Row 1 is the header row, and says so over the numbers; the first data row is row 2.
    const header = grid.getByTestId("header-number-left");
    await expect(header).toHaveText("1");
    await expect(header).toHaveAttribute("title", "Header row 1");
    await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toBeVisible();

    await readAs.click();
    const row = grid.getByRole("spinbutton", { name: "Header row" });
    await expect(row).toHaveValue("1");
    await row.fill("3");
    await row.press("Enter");
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(grid.getByText("exported Monday", { exact: true })).toBeHidden();
    // The rows keep their numbers in the file: ann's row is row 4, under header row 3.
    await expect(header).toHaveText("3");
    await expect(header).toHaveAttribute("title", "Header row 3: the rows above it are not read");
    await expect(grid.getByRole("rowheader", { name: "4", exact: true })).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "2", exact: true })).toHaveCount(0);
    const tag = readAs.getByText("H3", { exact: true });
    await expect(tag).toBeVisible();
    await expect(tag).toHaveAttribute("title", "Header row 3: the rows above it are not read");

    // Remembered for the file: opened again, it is read from row 3, and says so.
    await runCommand(window, "View: Close Editor");
    await explorerMenu(window, name, "Open with Captain Grid");
    const reopened = activeWebview(window);
    await expect(reopened.getByText("ann", { exact: true })).toBeVisible();
    await expect(reopened.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(reopened.getByText("H3", { exact: true })).toBeVisible();

    // Set back to 1, which is the undo: the title is the names again, and the tag goes.
    await reopened.getByRole("button", { name: "Read as" }).click();
    const again = reopened.getByRole("spinbutton", { name: "Header row" });
    await expect(again).toHaveValue("3");
    await again.fill("1");
    await again.press("Enter");
    await expect(reopened.getByText("Sales report", { exact: true })).toBeVisible();
    await expect(reopened.getByText("H3", { exact: true })).toHaveCount(0);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A csv with no column names is read with *None* in *Read as* (ADR-0084): at
 * once, its first row is data numbered 1, its columns are named by their place,
 * the button is tagged `H–`, nothing is over the row numbers, and None is
 * remembered for the file's next open. *Use selected row* stays on, and turns
 * None off.
 */
test("a csv read with no header row in Read as has every row as data, and is remembered", async ({
  window,
}) => {
  const name = "bare-viewer.csv";
  writeFileSync(join(WORKSPACE, name), "1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    const readAs = grid.getByRole("button", { name: "Read as" });

    await readAs.click();
    const none = grid.getByRole("checkbox", { name: "None" });
    await expect(none).not.toBeChecked();
    await none.check();
    await expect(grid.getByText("column 1", { exact: true })).toBeVisible();
    await expect(grid.getByText("column 2", { exact: true })).toBeVisible();
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    // The first row is data, numbered 1, and nothing is over the row numbers.
    await expect(grid.getByRole("rowheader", { name: "1", exact: true })).toBeVisible();
    const header = grid.getByTestId("header-number-left");
    await expect(header).toHaveText("");
    await expect(header).toHaveAttribute("title", "No header row");
    await expect(grid.getByRole("spinbutton", { name: "Header row" })).toHaveValue("");
    const tag = readAs.getByText("H–", { exact: true });
    await expect(tag).toBeVisible();
    await expect(tag).toHaveAttribute("title", "No header row");
    await expect(grid.getByRole("button", { name: "Use selected row" })).toBeVisible();

    // Remembered for the file: opened again, it is read with no header row, and says so.
    await runCommand(window, "View: Close Editor");
    await explorerMenu(window, name, "Open with Captain Grid");
    const reopened = activeWebview(window);
    await expect(reopened.getByText("column 1", { exact: true })).toBeVisible();
    await expect(reopened.getByText("H–", { exact: true })).toBeVisible();

    // Off again, the first row is the names, and the tag goes.
    await reopened.getByRole("button", { name: "Read as" }).click();
    const again = reopened.getByRole("checkbox", { name: "None" });
    await expect(again).toBeChecked();
    await again.uncheck();
    await expect(reopened.getByText("ann", { exact: true })).toBeVisible();
    await expect(reopened.getByText("H–", { exact: true })).toHaveCount(0);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A parquet read with *None* in *Read as* (ADR-0084): its stored names are data
 * row 1, its columns are named by their place, and its integer column is read
 * as text, which the None hover text says.
 * The engine reads each kind of file by one code on both sides, and the
 * comparison's stage and apply are checked on csv sides, so only this side
 * checks this kind (ADR-0117).
 */
test("a parquet read with no header row has its stored names as row 1, and its columns as text", async ({
  window,
}) => {
  const name = await placeTyped(
    window,
    "bare-viewer.parquet",
    "{'id': [7, 8], 'name': ['ann', 'bob']}",
  );
  try {
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    const column = (named: string): Locator =>
      grid.getByTestId("column-header").filter({ has: grid.getByText(named, { exact: true }) });
    await expect(column("id").getByText("int", { exact: true })).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    const none = grid.getByRole("checkbox", { name: "None" });
    await expect(none.locator("xpath=..")).toHaveAttribute(
      "title",
      /read the columns that are not text as text, so the stored names fit in row 1$/,
    );
    await none.check();
    await expect(column("column 1").getByText("text", { exact: true })).toBeVisible();
    await expect(column("column 2").getByText("text", { exact: true })).toBeVisible();
    await expect(grid.getByRole("gridcell", { name: "id", exact: true })).toBeVisible();
    await expect(grid.getByRole("gridcell", { name: "7", exact: true })).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "1", exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * *Use selected row* sets the header row to the row selected, by the number the
 * grid draws beside it: on with one row selected, off with none; and the
 * palette's *Use Selected Row as Header* does the same.
 */
test("Use selected row reads the names from the row selected, from the button or the palette", async ({
  window,
}) => {
  const name = "selected-header.csv";
  writeFileSync(join(WORKSPACE, name), "Sales report,\nid,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    await clearOpenSelection(window, grid);
    await grid.getByRole("button", { name: "Read as" }).click();
    const use = grid.getByRole("button", { name: "Use selected row" });
    await expect(use).toBeDisabled();

    // One cell of the real header, which the grid numbers row 2.
    await grid.getByRole("gridcell", { name: "name", exact: true }).click();
    await expect(use).toBeEnabled();
    await expect(use).toHaveAttribute(
      "title",
      "Read the column names from row 2, the row selected",
    );
    await use.click();
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
    const row = grid.getByRole("spinbutton", { name: "Header row" });
    await expect(row).toHaveValue("2");

    // Back to 1, then the same from the palette, the row picked by its number.
    await row.fill("1");
    await row.press("Enter");
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    await grid.getByRole("rowheader", { name: "2", exact: true }).click();
    await runCommand(window, "Captain Grid: Use Selected Row as Header");
    await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(row).toHaveValue("2");

    // Row 1 again, so the next run opens the file with nothing remembered.
    await row.fill("1");
    await row.press("Enter");
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * *Use selected row* under *None* (ADR-0084): it turns None off and reads the
 * names from the row selected, by the number the grid draws beside it.
 */
test("Use selected row under no header row turns None off and reads the names from that row", async ({
  window,
}) => {
  const name = "bare-selected.csv";
  writeFileSync(join(WORKSPACE, name), "id,name\n1,ann\n2,bob\n");
  try {
    await runCommand(window, "Refresh Explorer");
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await grid.getByRole("button", { name: "Read as" }).click();
    const none = grid.getByRole("checkbox", { name: "None" });
    await none.check();
    await expect(grid.getByText("column 1", { exact: true })).toBeVisible();

    // The names are data row 1 now: select it, and use it.
    await grid.getByRole("gridcell", { name: "id", exact: true }).click();
    const use = grid.getByRole("button", { name: "Use selected row" });
    await expect(use).toBeEnabled();
    await use.click();
    await expect(none).not.toBeChecked();
    await expect(grid.getByRole("spinbutton", { name: "Header row" })).toHaveValue("1");
    await expect(grid.getByText("column 1", { exact: true })).toBeHidden();
    await expect(grid.getByRole("gridcell", { name: "id", exact: true })).toHaveCount(0);
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A workbook's *Read as* holds its header row alone, which is read as a
 * csv's is; a header row past the file's end is refused by the setting's
 * name, the grid read before stays, and the field can still be changed.
 * The engine reads each kind of file by one code on both sides, and the
 * comparison's stage and apply are checked on csv sides, so only this side
 * checks this kind (ADR-0117).
 */
test("a workbook's Read as has only its header row, and one past the end is refused", async ({
  window,
}) => {
  const name = await placeSheets(window, "titled-viewer.xlsx", ["orders=id,qty"]);
  try {
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("id 1", { exact: true })).toBeVisible();

    await grid.getByRole("button", { name: "Read as" }).click();
    await expect(grid.getByRole("combobox", { name: /^(Delimiter|Encoding)/ })).toHaveCount(0);
    const row = grid.getByRole("spinbutton", { name: "Header row" });
    await row.fill("2");
    await row.press("Enter");
    await expect(grid.getByText("id 2", { exact: true })).toBeVisible();
    await expect(grid.getByText("id", { exact: true })).toBeHidden();
    await expect(grid.getByText("H2", { exact: true })).toBeVisible();

    await row.fill("50");
    await row.press("Enter");
    await expect(grid.getByText(`${name} cannot be read with that header row`)).toBeVisible();
    await expect(grid.getByText(/header row is set past its last row/).first()).toBeVisible();
    await expect(grid.getByText("id 2", { exact: true })).toBeVisible();
    await expect(row).toBeEnabled();
    await row.fill("1");
    await row.press("Enter");
    await expect(grid.getByText("id", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A workbook's sheet read with *None* in *Read as* (ADR-0084): its first row is
 * data, numbered 1, and the columns are named by their place.
 * The engine reads each kind of file by one code on both sides, and the
 * comparison's stage and apply are checked on csv sides, so only this side
 * checks this kind (ADR-0117).
 */
test("a workbook's sheet read with no header row has every row as data", async ({ window }) => {
  const name = await placeSheets(window, "bare-viewer.xlsx", ["orders=id,qty"]);
  try {
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("id 1", { exact: true })).toBeVisible();

    const readAs = grid.getByRole("button", { name: "Read as" });
    await readAs.click();
    await grid.getByRole("checkbox", { name: "None" }).check();
    await expect(grid.getByText("column 1", { exact: true })).toBeVisible();
    await expect(grid.getByText("column 2", { exact: true })).toBeVisible();
    // The names the sheet had are data now, on row 1.
    await expect(grid.getByText("id", { exact: true })).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "1", exact: true })).toBeVisible();
    await expect(grid.getByTestId("header-number-left")).toHaveAttribute("title", "No header row");
    await expect(readAs.getByText("H–", { exact: true })).toBeVisible();
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * A parquet's *Read as* holds only its header row, as a workbook's does
 * (ADR-0078). Its stored names are row 1; header row 2 takes the names from
 * the first data row, which *Use selected row* sets too, tags the button and
 * is remembered for the file's next open.
 * The engine reads each kind of file by one code on both sides, and the
 * comparison's stage and apply are checked on csv sides, so only this side
 * checks this kind (ADR-0117).
 */
test("a parquet's Read as has only its header row, which reads its names from that row", async ({
  window,
}) => {
  const name = await placeTitledTyped(window, "titled-viewer.parquet");
  try {
    await explorerMenu(window, name, "Open with Captain Grid");
    const grid = activeWebview(window);
    await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    const readAs = grid.getByRole("button", { name: "Read as" });
    await readAs.click();
    await expect(grid.getByRole("combobox", { name: /^(Delimiter|Encoding)/ })).toHaveCount(0);
    const row = grid.getByRole("spinbutton", { name: "Header row" });
    await expect(row).toHaveValue("1");

    // The real names are the row the grid numbers 2.
    await grid.getByRole("gridcell", { name: "name", exact: true }).click();
    await grid.getByRole("button", { name: "Use selected row" }).click();
    await expect(grid.getByText("ann", { exact: true })).toBeVisible();
    await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(row).toHaveValue("2");
    await expect(readAs.getByText("H2", { exact: true })).toBeVisible();

    // Remembered for the file: opened again, it is read from row 2.
    await runCommand(window, "View: Close Editor");
    await explorerMenu(window, name, "Open with Captain Grid");
    const reopened = activeWebview(window);
    await expect(reopened.getByText("ann", { exact: true })).toBeVisible();
    await expect(reopened.getByText("Sales report", { exact: true })).toBeHidden();
    await expect(reopened.getByText("H2", { exact: true })).toBeVisible();

    // Set back to 1: the stored names are the names again, and the tag goes.
    await reopened.getByRole("button", { name: "Read as" }).click();
    const again = reopened.getByRole("spinbutton", { name: "Header row" });
    await again.fill("1");
    await again.press("Enter");
    await expect(reopened.getByText("Sales report", { exact: true })).toBeVisible();
    await expect(reopened.getByText("H2", { exact: true })).toHaveCount(0);
  } finally {
    rmSync(join(WORKSPACE, name), { force: true });
  }
});

/**
 * An Arrow file's and JSON lines' *Read as* hold only their header row, as a
 * parquet's does. Each is read through the typed copy the cache keeps. The
 * palette's *Use Selected Row as Header* on the row the grid numbers 2 takes
 * the names from it, and the first data row is then numbered 3 (ADR-0078).
 * The engine reads each kind of file by one code on both sides, and the
 * comparison's stage and apply are checked on csv sides, so only this side
 * checks this kind (ADR-0117).
 */
for (const [kind, file] of [
  ["an Arrow file's", "titled-viewer.arrow"],
  ["JSON lines'", "titled-viewer.jsonl"],
] as const) {
  test(`${kind} Read as has only its header row, which reads its names from that row`, async ({
    window,
  }) => {
    const name = await placeTitledTyped(window, file);
    try {
      await explorerMenu(window, name, "Open with Captain Grid");
      const grid = activeWebview(window);
      await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
      const readAs = grid.getByRole("button", { name: "Read as" });
      await readAs.click();
      await expect(grid.getByRole("combobox", { name: /^(Delimiter|Encoding)/ })).toHaveCount(0);
      const row = grid.getByRole("spinbutton", { name: "Header row" });
      await expect(row).toHaveValue("1");

      await grid.getByRole("rowheader", { name: "2", exact: true }).click();
      await runCommand(window, "Captain Grid: Use Selected Row as Header");
      await expect(row).toHaveValue("2");
      await expect(grid.getByRole("columnheader", { name: "name", exact: true })).toBeVisible();
      await expect(grid.getByText("Sales report", { exact: true })).toBeHidden();
      await expect(readAs.getByText("H2", { exact: true })).toBeVisible();
      // Its two data rows are numbered 3 and 4, under the header row 2.
      await expect(grid.getByRole("rowheader")).toHaveText(["3", "4"]);

      // Row 1 again, so the next run opens the file with nothing remembered.
      await row.fill("1");
      await row.press("Enter");
      await expect(grid.getByText("Sales report", { exact: true })).toBeVisible();
    } finally {
      rmSync(join(WORKSPACE, name), { force: true });
    }
  });
}

/**
 * A narrow window's sheet tabs: an arrow at either end, each where it was after
 * each press, each press a tab further, and the arrow at an end with no tabs
 * past it disabled; and the keyboard, which moves along the strip and scrolls
 * it as it goes. One strip draws it in each pane of a comparison too, so only
 * this side checks it (ADR-0117).
 */
test("a workbook's sheet tabs scroll by their arrows and by the keyboard", async ({
  app,
  window,
}) => {
  await resize(app, window, 1000);
  // A workbook of its own, so no other test's remembered sheet opens it.
  const name = await placeSheets(window, "narrow-sheets.xlsx", SHEETS);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("on north region", { exact: true })).toBeVisible();
  const tabs = grid.getByRole("tablist", { name: "Sheets" });
  const shown = tabs.getByRole("tab").first();
  const before = grid.getByRole("button", { name: "Scroll sheets left" });
  const after = grid.getByRole("button", { name: "Scroll sheets right" });
  const last = tabs.getByRole("tab", { name: "far region" });

  await expect(after).toBeEnabled();
  await expect(before).toBeVisible();
  await expect(before).toBeDisabled();
  await expect(last).toBeHidden();
  const beforeBox = await before.boundingBox();
  const afterBox = await after.boundingBox();
  const shownLeft = (await shown.boundingBox())?.x;

  // Each press a tab further, both arrows and the first tab shown where they were.
  let press = 0;
  while (press < SHEETS.length && (await after.isEnabled())) {
    await after.click();
    press += 1;
    await expect(shown).toHaveAccessibleName(SHEETS[press]!);
    expect(await after.boundingBox()).toEqual(afterBox);
    expect(await before.boundingBox()).toEqual(beforeBox);
    expect((await shown.boundingBox())?.x).toBe(shownLeft);
  }
  await expect(after).toBeVisible();
  await expect(after).toBeDisabled();
  await expect(before).toBeEnabled();
  await expect(last).toBeVisible();
  // A press on the disabled arrow moves nothing, and leaves the focus on its tab.
  await last.focus();
  await after.click({ force: true });
  await expect(shown).toHaveAccessibleName(SHEETS[press]!);
  await expect(last).toBeFocused();

  // The keyboard: Home goes to the first, scrolling back to it; End to the
  // last; the arrows a tab along; Enter reads the one with the focus.
  await last.focus();
  await window.keyboard.press("Home");
  await expect(tabs.getByRole("tab", { name: "north region" })).toBeFocused();
  await expect(before).toBeDisabled();
  await window.keyboard.press("End");
  await expect(last).toBeFocused();
  await expect(after).toBeDisabled();
  await window.keyboard.press("ArrowLeft");
  await expect(tabs.getByRole("tab", { name: "outer region" })).toBeFocused();
  await window.keyboard.press("Home");
  await expect(tabs.getByRole("tab", { name: "north region" })).toBeFocused();
  await expect(before).toBeDisabled();
  await window.keyboard.press("ArrowRight");
  await window.keyboard.press("ArrowRight");
  await window.keyboard.press("Enter");
  await expect(grid.getByText("on east region", { exact: true })).toBeVisible();
  await expect(tabs.getByRole("tab", { name: "east region" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(tabs.getByRole("tab", { name: "east region" })).toBeFocused();
});

/** The sheet tabs' arrows come and go together as the window is narrowed and widened again. */
test("a workbook's sheet tabs' arrows follow the window's width", async ({ app, window }) => {
  await resize(app, window, 1000);
  const name = await placeSheets(window, "three-sheets.xlsx", SHEETS.slice(0, 3));
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("on north region", { exact: true })).toBeVisible();
  const before = grid.getByRole("button", { name: "Scroll sheets left" });
  const after = grid.getByRole("button", { name: "Scroll sheets right" });
  await expect(grid.getByRole("tab", { name: "east region" })).toBeVisible();
  await expect(before).toBeHidden();
  await expect(after).toBeHidden();

  await resize(app, window, 600);
  await expect(before).toBeVisible();
  await expect(after).toBeVisible();

  await resize(app, window, 1000);
  await expect(before).toBeHidden();
  await expect(after).toBeHidden();
  await expect(grid.getByRole("tab", { name: "east region" })).toBeVisible();
});

/** A workbook of one sheet has its one tab, which says which sheet is read and picks nothing. */
test("a workbook of one sheet shows its one tab", async ({ window }) => {
  const name = await placeSheets(window, "one-sheet.xlsx", ["only"]);
  await explorerMenu(window, name, "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByText("on only", { exact: true })).toBeVisible();
  const only = grid.getByRole("tablist", { name: "Sheets" }).getByRole("tab");
  await expect(only).toHaveText("only");
  await expect(only).toHaveAttribute("aria-selected", "true");
  await expect(only).toHaveAttribute("aria-disabled", "true");
});
