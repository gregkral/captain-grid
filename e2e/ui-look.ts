import { resolve } from "node:path";
import { look, parseSteps, type Opening } from "./look.ts";
import { resize, test, useTheme } from "./vscode.ts";

/**
 * The one-shot look of `make ui-look` (`look.ts`), run as the `look` project:
 * `FILE=`, or `LEFT=` and `RIGHT=`, as paths the container sees, `STEPS=`, and
 * `LOOK_SHOT=`, where the screenshot goes; `THEME=`, a colour theme by its name
 * (`Default Light Modern`), and `WIDTH=`, the window's width in pixels, where
 * set. The window is the suite's own fixture, on its own copy of the profile,
 * so each look starts as a test does.
 */
const { FILE, LEFT, RIGHT, STEPS, LOOK_SHOT, THEME, WIDTH } = process.env;

// Read as the file loads, so that a mistake stops the look before any window opens.
if (!LOOK_SHOT) {
  throw new Error("LOOK_SHOT is not set; take a look with make ui-look.");
}
const shot = LOOK_SHOT;
const opening = openingOf();
const steps = parseSteps(STEPS ?? "");

function openingOf(): Opening {
  if (FILE && !LEFT && !RIGHT) {
    return { file: resolve(FILE) };
  }
  if (LEFT && RIGHT && !FILE) {
    return { left: resolve(LEFT), right: resolve(RIGHT) };
  }
  throw new Error("Give FILE= for a viewer, or LEFT= and RIGHT= for a comparison.");
}

test("look", async ({ app, window }) => {
  if (THEME) {
    // A name that is not a theme changes nothing, and the look stops here.
    await useTheme(
      window,
      THEME,
      `THEME='${THEME}' did not change the colour theme. Give the name that the workbench.colorTheme setting takes, and no THEME for the theme the window opens in.`,
    );
  }
  if (WIDTH) {
    await resize(app, window, Number(WIDTH));
  }
  await look(window, opening, steps, shot);
});
