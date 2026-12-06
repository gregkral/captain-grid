import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FRUIT_PARQUET } from "./files.ts";
import { look, parseSteps } from "./look.ts";
import { inkIn, pngSize, rgbOf } from "./pixels.ts";
import { activeWebview, expect, ROOT, test } from "./vscode.ts";

/**
 * `make ui-look`'s path (`look.ts`): a specimen opened in a viewer, a scroll
 * and a click replayed at the screenshot's pixels, and the screenshot
 * written. The PNG is the window's size and shows the grid's text where the
 * grid draws it, after the scroll.
 */
test("a look opens a file, replays a scroll and a click, and writes the screenshot", async ({
  window,
}, testInfo) => {
  const file = join(ROOT, "engine", "tests", "specimens", FRUIT_PARQUET);
  const shot = testInfo.outputPath("look.png");
  // A first look, with no steps, to read where the filter box is.
  await look(window, { file }, [], shot);
  const grid = activeWebview(window);
  const first = grid.getByRole("gridcell", { name: "apple_banana_mango0", exact: true });
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  await expect(first).toBeInViewport();
  await expect(filterBox).not.toBeFocused();
  const at = (await filterBox.boundingBox())!;
  const x = Math.round(at.x + at.width / 2);
  const y = Math.round(at.y + at.height / 2);

  // The same link again brings the open tab in front. The scroll goes to the
  // middle of the tab, as no click came before it.
  await look(window, { file }, parseSteps(`scroll 0,600; click ${x},${y}`), shot);

  await expect(first).not.toBeInViewport();
  await expect(filterBox).toBeFocused();
  const png = readFileSync(shot);
  expect(pngSize(png)).toEqual(
    await window.evaluate(() => ({ width: innerWidth, height: innerHeight })),
  );
  // The grid draws some rows past the screen: the middle one drawn is on it.
  const cells = grid.getByRole("gridcell", { name: /^apple_banana_mango/ });
  const cell = cells.nth(Math.floor((await cells.count()) / 2));
  await expect(cell).toBeInViewport();
  const ink = rgbOf(await cell.evaluate((element) => getComputedStyle(element).color));
  expect(inkIn(png, (await cell.boundingBox())!, ink)).toBeGreaterThan(0);
});
