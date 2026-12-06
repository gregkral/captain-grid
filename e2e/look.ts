import type { Page } from "@playwright/test";
import { activeWebview, holdFigures, openLink } from "./vscode.ts";

/**
 * A look (`make ui-look`, ADR-0079): one window
 * opens a file in a viewer, or two in a comparison. It replays a user's steps
 * and writes a screenshot. Thus an agent sees the tab, and the developer's
 * own window does not change. The one-shot run is `ui-look.ts`. A spec runs
 * the same path (`look.spec.ts`).
 */

/** What a look opens: one file in a viewer, or two in a comparison, each by its absolute path. */
export type Opening = { file: string } | { left: string; right: string };

/**
 * One thing a user does, at the screenshot's pixels: in the container a
 * screenshot pixel is a CSS pixel, so a point read from the PNG needs no
 * arithmetic. A scroll goes where the pointer is: the last click, or before
 * any click the middle of the tab.
 */
export type Step =
  | { kind: "click"; x: number; y: number }
  | { kind: "hover"; x: number; y: number }
  | { kind: "wait"; ms: number }
  | { kind: "hold" }
  | { kind: "release" }
  | { kind: "scroll"; dx: number; dy: number }
  | { kind: "type"; text: string }
  | { kind: "key"; name: string }
  | { kind: "keydown" | "keyup"; name: string };

/** How far apart two screenshots of `untilStill` are. */
const STILL_STEP = 100;

/** How long `untilStill` waits for the window to stop changing, before it goes on anyway. */
const STILL_WAIT = 5_000;

/** How long a look waits for a grid before it takes the screenshot of what is there. */
const GRID_WAIT = 20_000;

/** The short key names that `make ui-key` also takes, as Playwright names them. */
const KEYS: Record<string, string> = {
  enter: "Enter",
  tab: "Tab",
  escape: "Escape",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  delete: "Backspace",
};

/**
 * The steps in `text`, separated by `;`: `click x,y`, `hover x,y`, `scroll
 * dx,dy` (a positive `dy` shows later rows, a positive `dx` later columns),
 * `type text`, `key name` (one of `KEYS`, or a Playwright key such as
 * `Control+A` or `Shift+ArrowRight`), `keydown name` and `keyup name` (a key
 * held down, which repeats after the first `keydown`, and released; a
 * `keydown` does not wait for the window to settle, so a look shows the state
 * while the key is down), `wait ms`, for a state that comes after a delay,
 * and `hold` and `release`: from `hold` on, each count of the [[selection
 * figures]] is slow until `release` lets the counts held through
 * (`holdFigures`), so a look shows the foot of a slow count on a small file.
 */
export function parseSteps(text: string): Step[] {
  return text
    .split(";")
    .map((step) => step.trim())
    .filter((step) => step !== "")
    .map((step) => {
      const [, verb = "", rest = ""] = /^(\S+)\s*(.*)$/.exec(step) ?? [];
      if (verb === "type") {
        return { kind: "type", text: rest };
      }
      if ((verb === "hold" || verb === "release") && rest === "") {
        return { kind: verb };
      }
      if (verb === "wait" && /^\d+$/.test(rest)) {
        return { kind: "wait", ms: Number(rest) };
      }
      if ((verb === "key" || verb === "keydown" || verb === "keyup") && rest !== "") {
        return { kind: verb, name: KEYS[rest.toLowerCase()] ?? rest };
      }
      const pair = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(rest);
      if (pair && (verb === "click" || verb === "hover")) {
        return { kind: verb, x: Number(pair[1]), y: Number(pair[2]) };
      }
      if (pair && verb === "scroll") {
        return { kind: "scroll", dx: Number(pair[1]), dy: Number(pair[2]) };
      }
      throw new Error(
        `"${step}" is not a step: use click x,y, hover x,y, scroll dx,dy, type text, key name, keydown name, keyup name, wait ms, hold or release, separated by ;`,
      );
    });
}

/**
 * Open `opening` in `window` by a `vscode://` link, as `captain-grid view` and
 * `captain-grid compare` do, wait for its grid, replay `steps`, and write a
 * screenshot of the window to `shot`. A tab that shows no grid, such as a file
 * that does not open, is still shot after `GRID_WAIT`: that is what an agent
 * wants to see then.
 */
export async function look(
  window: Page,
  opening: Opening,
  steps: readonly Step[],
  shot: string,
): Promise<void> {
  if ("file" in opening) {
    await openLink(window, "view", { file: opening.file });
  } else {
    await openLink(window, "compare", { left: opening.left, right: opening.right });
  }
  await activeWebview(window)
    .getByRole("grid")
    .first()
    .waitFor({ timeout: GRID_WAIT })
    .catch(() => undefined);
  await untilStill(window);
  let pointer: { x: number; y: number } | undefined;
  let held: Awaited<ReturnType<typeof holdFigures>> | undefined;
  for (const step of steps) {
    if (step.kind === "click") {
      pointer = { x: step.x, y: step.y };
      await window.mouse.click(step.x, step.y);
    } else if (step.kind === "hover") {
      pointer = { x: step.x, y: step.y };
      await window.mouse.move(step.x, step.y);
    } else if (step.kind === "hold") {
      held ??= await holdFigures(activeWebview(window));
      continue;
    } else if (step.kind === "release") {
      await held?.release();
    } else if (step.kind === "wait") {
      await window.waitForTimeout(step.ms);
      continue;
    } else if (step.kind === "scroll") {
      pointer ??= await tabMiddle(window);
      await window.mouse.move(pointer.x, pointer.y);
      await window.mouse.wheel(step.dx, step.dy);
    } else if (step.kind === "type") {
      await window.keyboard.type(step.text);
    } else if (step.kind === "keydown") {
      await window.keyboard.down(step.name);
      continue;
    } else if (step.kind === "keyup") {
      await window.keyboard.up(step.name);
    } else {
      await window.keyboard.press(step.name);
    }
    await untilStill(window);
  }
  await window.screenshot({ path: shot, animations: "disabled", caret: "hide" });
}

/**
 * Wait until the window stops changing: two screenshots `STILL_STEP` apart
 * are the same. The tab draws for a moment after its grid shows, and a click
 * in that moment was lost. A step's effect, such as a filter's rows, can also
 * take a moment to draw.
 */
async function untilStill(window: Page): Promise<void> {
  const shoot = () => window.screenshot({ animations: "disabled", caret: "hide" });
  const until = Date.now() + STILL_WAIT;
  let last = await shoot();
  while (Date.now() < until) {
    await window.waitForTimeout(STILL_STEP);
    const next = await shoot();
    if (next.equals(last)) {
      return;
    }
    last = next;
  }
}

/** The middle of the editor that holds the tab. */
async function tabMiddle(window: Page): Promise<{ x: number; y: number }> {
  const box = await window.locator(".editor-group-container.active").boundingBox();
  if (!box) {
    throw new Error("No tab is open to scroll.");
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
