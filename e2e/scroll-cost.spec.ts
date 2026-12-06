import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { activeWebview, expect, pointSide, runCommand, test, WORKSPACE } from "./vscode.ts";

/**
 * What a frame of downward scrolling costs the comparison tab: `make scroll-cost`.
 *
 * Not a check — nothing here can fail on a number, which moves with the
 * machine — but the measurement a change to how a row is drawn is held to.
 * Skipped unless `SCROLL_COST=1`, so the suite does not pay for it.
 *
 * Two files of 2,000 rows and 25 columns, every row changed in one column, so
 * the whole file the tab opens on (ADR-0074) is every row, the view of the
 * differences is the same rows, and no run is collapsed. The
 * grid is scrolled a screen at a time, so each frame draws a screenful of new
 * rows in both panes, and timed from the frame's start to after the layout it
 * forces: the grid's own paint, and the browser laying out what it drew. The
 * first pass fetches the windows and is not counted.
 */
const ROWS = 2_000;
const COLUMNS = 25;
const STEPS = 40;
const PASSES = 4;

test("scroll cost", async ({ window }) => {
  test.skip(!process.env.SCROLL_COST, "SCROLL_COST=1 to measure");
  const left = join(WORKSPACE, "scroll-cost-left.csv");
  const right = join(WORKSPACE, "scroll-cost-right.csv");
  writeFileSync(left, table(0));
  writeFileSync(right, table(1));
  await runCommand(window, "Captain Grid: New Comparison");
  const grid = activeWebview(window);
  await pointSide(grid, "Left", left);
  await pointSide(grid, "Right", right);
  await expect(grid.getByText("r0c1", { exact: true }).first()).toBeVisible();

  const costs = await grid.getByTestId("grid-scroll").evaluate(
    async (scroll, [steps, passes]) => {
      const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));
      const counted: number[] = [];
      for (let pass = 0; pass < passes; pass += 1) {
        scroll.scrollTop = 0;
        await frame();
        await frame();
        for (let step = 1; step <= steps; step += 1) {
          scroll.scrollTop = step * scroll.clientHeight;
          // Now rather than when the browser gets round to it, so the grid's
          // paint is the frame callback ahead of the one timing it.
          scroll.dispatchEvent(new Event("scroll"));
          const cost = await new Promise<number>((done) =>
            requestAnimationFrame((start) => {
              void document.body.offsetHeight;
              done(performance.now() - start);
            }),
          );
          if (pass > 0) {
            counted.push(cost);
          }
          // Room for a window still coming to land before the next screen.
          await new Promise((done) => setTimeout(done, 50));
        }
      }
      return counted;
    },
    [STEPS, PASSES],
  );
  costs.sort((one, other) => one - other);
  const at = (share: number): string => costs[Math.floor(share * (costs.length - 1))]!.toFixed(2);
  console.log(
    `scroll cost over ${costs.length} frames, ms: median ${at(0.5)}, p90 ${at(0.9)}, max ${at(1)}`,
  );
});

/** A csv whose every row differs from the other side's in its last column. */
function table(side: number): string {
  const header = Array.from({ length: COLUMNS }, (_, column) => `c${column}`).join(",");
  const rows = Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLUMNS }, (_, column) =>
      column === 0
        ? String(row)
        : column === COLUMNS - 1
          ? String(row * 2 + side)
          : `r${row}c${column}`,
    ).join(","),
  );
  return [header, ...rows].join("\n") + "\n";
}
