/**
 * The DOM side of a [[hover card]]: the listeners that tell a card
 * (`hover.ts`) what the user did. The viewer and the comparison both use it,
 * so each card listens the same way in both (CLAUDE.md's parity rule).
 */
import type { HoverCard } from "./hover.ts";

/** The keys that move the focus from control to control: Tab, the arrow keys, Home and End. */
const FOCUS_KEYS = new Set([
  "Tab",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
]);

/**
 * The key in `FOCUS_KEYS` whose keydown runs now. It stays set until the next
 * task, after the browser has moved the focus for it.
 */
let movedBy: string | undefined;
window.addEventListener(
  "keydown",
  (event) => {
    if (FOCUS_KEYS.has(event.key)) {
      movedBy = event.key;
      setTimeout(() => (movedBy = undefined));
    }
  },
  { capture: true },
);

/**
 * A control that the focus comes to with no key in `FOCUS_KEYS` is marked
 * `given`: the tab gave it the focus with code (Escape or a close gives the
 * focus back, the tab takes the focus again), or a click did. The browser's
 * `:focus-visible` rings a control that code focuses after a key press, so
 * the style sheet draws VS Code's focus ring only on a control that is not
 * `given`: one that [[keyboard focus]] came to. A new panel gets the rule
 * with no work of its own.
 */
window.addEventListener(
  "focusin",
  (event) => {
    if (event.target instanceof HTMLElement) {
      event.target.classList.toggle("given", movedBy === undefined);
    }
  },
  { capture: true },
);

/**
 * Give the focus to `control`, which a repaint drew in place of `was`, the
 * control that had the focus. It keeps the kind of focus `was` had: after
 * [[keyboard focus]] and a press of Enter or Space, the ring stays; after a
 * click, or focus that the tab gave, none comes.
 */
export function focusAgain(control: HTMLElement | null | undefined, was: Element | null): void {
  control?.focus({ preventScroll: true });
  if (control && was instanceof HTMLElement && control === document.activeElement) {
    control.classList.toggle("given", was.classList.contains("given"));
  }
}

/**
 * The key that moved the focus that comes now, or nothing. A focus with no
 * key is one that the tab gives back: Esc or a close focuses a control again,
 * or the tab takes the focus again after the save dialog. Thus a new panel
 * gets the rule with no work of its own.
 */
export function focusKey(): string | undefined {
  return movedBy;
}

/**
 * Whether the focus that comes now is [[keyboard focus]]: Tab or Shift+Tab
 * moved it. Focus that the tab gives, a click, and a key pressed in a grid
 * that has the focus are not.
 */
export function keyboardFocus(): boolean {
  return movedBy === "Tab";
}

/**
 * Let `control` tell `card` when the pointer comes and goes and when the focus
 * comes and goes, and whether a key moved the focus. While `keepOnBlur` is
 * true, a blur leaves the card open.
 */
export function hoverOn(
  control: HTMLElement,
  card: HoverCard,
  keepOnBlur: () => boolean = () => false,
): void {
  control.addEventListener("mouseenter", () => card.enter());
  control.addEventListener("mouseleave", () => card.leave());
  control.addEventListener("focus", () => card.focus(focusKey() !== undefined));
  control.addEventListener("blur", () => keepOnBlur() || card.blur());
}

/**
 * Esc stops the running wait of each of `cards`, so no card opens after it.
 * An open card stays open: the tab's own Esc closes it and goes no further.
 * The listener captures, so it runs before the tab's own Esc.
 */
export function escStopsWaits(cards: () => Iterable<HoverCard | undefined>): void {
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape") {
        return;
      }
      for (const card of cards()) {
        card?.stopWait();
      }
    },
    { capture: true },
  );
}
