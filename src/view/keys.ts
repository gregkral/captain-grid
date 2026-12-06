/**
 * The keys the tab names in its tooltips, written as each platform writes them.
 *
 * The page cannot read the manifest, so the chords it binds are held here once,
 * and `menus.test.ts` holds the manifest to them: a rebind that misses one
 * fails a test, not a tooltip.
 */
import type { Direction } from "./messages.ts";
import type { Click } from "./selecting.ts";

/** The chord that moves the [[difference cursor]] each way, as the manifest writes it. */
export const DIFFERENCE_KEYS: Record<Direction, string> = {
  next: "alt+f5",
  previous: "shift+alt+f5",
};

/**
 * The chords the manifest binds to the bar's commands in a Captain Grid tab
 * (ADR-0093), by the command's id after `captainGrid.`. VS Code reads these
 * keys, not the page, except in a notebook's output, which is not a tab: its
 * page reads the keys of the controls it has (`OUTPUT_KEYS` in `main.ts`).
 * The manifest writes each with `cmd` for a Mac.
 */
export const TAB_KEYS = {
  focusFilter: "ctrl+f",
  clearFilter: "ctrl+alt+f",
  switchPage: "ctrl+alt+p",
  goToColumn: "ctrl+g",
  readAs: "ctrl+e",
  refresh: "ctrl+r",
  saveShownRows: "ctrl+s",
  /** The match chevrons of the filter bar (ADR-0113): VS Code's find keys, the same on a Mac. */
  nextMatch: "f3",
  previousMatch: "shift+f3",
} as const;

/** The chord that steps through the [[filter match]]es each way (ADR-0113). */
export const MATCH_KEYS: Record<Direction, string> = {
  next: TAB_KEYS.nextMatch,
  previous: TAB_KEYS.previousMatch,
};

/**
 * The keys the view binds itself, as the manifest would write them, and held
 * here so that the help panel says the keys the view answers. `ctrl` is Cmd on
 * a Mac, as the view reads it; `control` is the Control key on every platform.
 */
export const VIEW_KEYS = {
  /** Into a pane's grid, which then has an active cell for the arrows to move. */
  grid: "tab",
  /** The ⋮ menu of the column of the active cell, or of the selected header. */
  columnMenu: "alt+down",
  /**
   * The right-click menu of the active cell, or of the selected header: the
   * grid's `contextmenu` (`rightClicked`), which the view fires for Shift+F10
   * (a Mac browser does not) and the browser fires for the Menu key.
   */
  cellMenu: "shift+f10",
  cellMenuKey: "contextmenu",
  apply: "ctrl+enter",
  rows: "shift+space",
  columns: "control+space",
  extend: "shift+arrows",
  copy: "ctrl+c",
  close: "escape",
  /** Show a [[kind]] alone, on a line of the kinds menu: with the mouse, and with the keyboard on a line that has the focus. */
  solo: "alt+click",
  soloKey: "alt+enter",
} as const;

/**
 * The other key that shows a focused kind alone. The menu's foot names it, but
 * the help panel does not: Windows and some Linux desktops take Alt+Space for
 * the window menu before the tab can see it.
 */
export const SOLO_SPACE = "alt+space";

/** The modifier keys of a key press, as the browser gives them. */
export type Modifiers = Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/**
 * The modifiers that `press` holds, in one order and joined by `+`: `""` for
 * none, `"alt"` for Alt alone, `"alt+shift"` for both. A key handler compares
 * this to the one set it takes, so a press with an extra modifier is not
 * taken.
 */
export function modifiersHeld(press: Modifiers): string {
  const held: [boolean, string][] = [
    [press.ctrlKey, "ctrl"],
    [press.metaKey, "meta"],
    [press.altKey, "alt"],
    [press.shiftKey, "shift"],
  ];
  return held
    .filter(([on]) => on)
    .map(([, name]) => name)
    .join("+");
}

/** Whether the tab runs on a Mac, where Cmd stands for Ctrl and keys are written as glyphs. */
export function onMac(): boolean {
  return /Mac/.test(navigator.platform);
}

/**
 * The keys a click was made with: Cmd (Ctrl off a Mac) adds to the selection
 * rather than starting over, and Shift extends it from the last thing clicked.
 * The grid and the Columns page read a click by this one rule.
 */
export function clickOf(event: Pick<MouseEvent, "metaKey" | "ctrlKey" | "shiftKey">): Click {
  return {
    adding: onMac() ? event.metaKey : event.ctrlKey,
    extending: event.shiftKey,
  };
}

/**
 * Whether `press` is `chord`, as the manifest writes it, and with no other
 * modifier: on a Mac, `ctrl` is Cmd, as VS Code binds it. The key is read from
 * its letter, so the F of each keyboard layout is F. With Alt held, it is read
 * from its place (`code`) instead: on a Mac, Option changes the letter, and
 * Cmd+Option+F gives the key "ƒ".
 */
export function chordPressed(
  chord: string,
  press: Modifiers & Pick<KeyboardEvent, "key" | "code">,
  mac: boolean,
): boolean {
  const keys = chord.split("+");
  const last = keys[keys.length - 1];
  const held = keys.slice(0, -1).map((key) => (mac && key === "ctrl" ? "meta" : key));
  const place = /^\d$/.test(last) ? `Digit${last}` : `Key${last.toUpperCase()}`;
  const key = press.altKey ? press.code === place : press.key.toLowerCase() === last;
  return key && modifiersHeld(press) === held.join("+");
}

/** Each modifier as a Mac writes it, in the order a Mac writes them. */
const MAC: [string, string][] = [
  ["control", "⌃"],
  ["shift", "⇧"],
  ["alt", "⌥"],
  ["cmd", "⌘"],
];

/** Each modifier as Windows and Linux write it, in the order they write them. */
const WORDS: [string, string][] = [
  ["ctrl", "Ctrl"],
  ["control", "Ctrl"],
  ["shift", "Shift"],
  ["alt", "Alt"],
];

/** A key that is not a modifier and not a letter or F-key, as each platform writes it. */
const NAMED: Record<string, { mac: string; words: string }> = {
  enter: { mac: "↵", words: "Enter" },
  space: { mac: "Space", words: "Space" },
  escape: { mac: "Esc", words: "Esc" },
  tab: { mac: "Tab", words: "Tab" },
  down: { mac: "↓", words: "Down" },
  contextmenu: { mac: "Menu", words: "Menu" },
  arrows: { mac: "↑↓←→", words: "Arrow keys" },
  click: { mac: "Click", words: "Click" },
};

/** A key that is not a modifier. */
function keySaid(key: string, mac: boolean): string {
  const named = NAMED[key];
  if (named) {
    return mac ? named.mac : named.words;
  }
  return key.toUpperCase();
}

/**
 * A manifest chord as the platform writes it: `shift+alt+f5` is `⇧⌥F5` on a
 * Mac and `Shift+Alt+F5` elsewhere. On a Mac, `ctrl` is `⌘`, as VS Code binds it.
 */
export function keysSaid(chord: string, mac: boolean): string {
  const keys = chord.split("+").map((key) => (mac && key === "ctrl" ? "cmd" : key));
  const last = keys[keys.length - 1];
  const held = new Set(keys.slice(0, -1));
  if (mac) {
    const glyphs = MAC.filter(([key]) => held.has(key)).map(([, glyph]) => glyph);
    return glyphs.join("") + keySaid(last, true);
  }
  const words = WORDS.filter(([key]) => held.has(key)).map(([, word]) => word);
  return [...words, keySaid(last, false)].join("+");
}

/** The line of a control's card that names its key, as the platform writes it. */
export function keysLine(chord: string, mac: boolean): string {
  return `Keys: ${keysSaid(chord, mac)}.`;
}
