/**
 * The keys the tab names in its tooltips, written as each platform writes them.
 * The manifest binds the same chords; `menus.test.ts` holds the two together.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { VIEW_KEYS, chordPressed, keysLine, keysSaid, modifiersHeld } from "./keys.ts";
import { columnMenuTitle } from "./messages.ts";

describe("a chord as the tab says it", () => {
  test("is a line of a card, the same in each card", () => {
    assert.equal(keysLine("ctrl+f", true), "Keys: ⌘F.");
    assert.equal(keysLine("ctrl+f", false), "Keys: Ctrl+F.");
  });

  test("is written as glyphs on a Mac, Shift before Option", () => {
    assert.equal(keysSaid("alt+f5", true), "⌥F5");
    assert.equal(keysSaid("shift+alt+f5", true), "⇧⌥F5");
    assert.equal(keysSaid("ctrl+enter", true), "⌘↵");
  });

  test("is written as words joined by + elsewhere", () => {
    assert.equal(keysSaid("alt+f5", false), "Alt+F5");
    assert.equal(keysSaid("shift+alt+f5", false), "Shift+Alt+F5");
    assert.equal(keysSaid("ctrl+enter", false), "Ctrl+Enter");
  });

  test("puts the modifiers in VS Code's order, whatever order the chord has", () => {
    assert.equal(keysSaid("alt+shift+f5", false), "Shift+Alt+F5");
    assert.equal(keysSaid("alt+shift+f5", true), "⇧⌥F5");
  });

  test("writes the Control key as Control on a Mac, where ctrl is Cmd", () => {
    assert.equal(keysSaid("control+space", true), "⌃Space");
    assert.equal(keysSaid("control+space", false), "Ctrl+Space");
    assert.equal(keysSaid("ctrl+c", true), "⌘C");
  });

  test("names Space, Esc and the arrows", () => {
    assert.equal(keysSaid("shift+space", false), "Shift+Space");
    assert.equal(keysSaid("escape", true), "Esc");
    assert.equal(keysSaid("shift+arrows", true), "⇧↑↓←→");
    assert.equal(keysSaid("shift+arrows", false), "Shift+Arrow keys");
    assert.equal(keysSaid("tab", true), "Tab");
    assert.equal(keysSaid("tab", false), "Tab");
  });
});

describe("a column's ⋮ tooltip", () => {
  test("names what its menu does, and the key that opens the same menu, on each platform", () => {
    const mac = keysSaid(VIEW_KEYS.columnMenu, true);
    const other = keysSaid(VIEW_KEYS.columnMenu, false);
    assert.equal(columnMenuTitle("price", false, mac), "Pin, sort, hide or count price (⌥↓)");
    assert.equal(
      columnMenuTitle("price", false, other),
      "Pin, sort, hide or count price (Alt+Down)",
    );
  });

  test("offers the profile's roles where the tab has a profile, as a comparison does", () => {
    assert.equal(
      columnMenuTitle("price", true, "Alt+Down"),
      "Key, skip, pin, sort or hide price (Alt+Down)",
    );
  });
});

describe("the modifiers a key press holds", () => {
  const press = (held: {
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  }) => ({
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...held,
  });

  test("are none for a plain key", () => {
    assert.equal(modifiersHeld(press({})), "");
  });

  test("are written in one order, whatever is held", () => {
    assert.equal(modifiersHeld(press({ altKey: true })), "alt");
    assert.equal(modifiersHeld(press({ shiftKey: true })), "shift");
    assert.equal(modifiersHeld(press({ shiftKey: true, altKey: true })), "alt+shift");
    assert.equal(
      modifiersHeld(press({ shiftKey: true, metaKey: true, ctrlKey: true, altKey: true })),
      "ctrl+meta+alt+shift",
    );
  });
});

describe("a key press read as a chord", () => {
  const press = (
    key: string,
    held: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>>,
    code = `Key${key.toUpperCase()}`,
  ) => ({
    key,
    code,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...held,
  });

  test("is Cmd on a Mac and Ctrl elsewhere, as VS Code binds ctrl", () => {
    assert.ok(chordPressed("ctrl+f", press("f", { metaKey: true }), true));
    assert.ok(!chordPressed("ctrl+f", press("f", { ctrlKey: true }), true));
    assert.ok(chordPressed("ctrl+f", press("f", { ctrlKey: true }), false));
    assert.ok(!chordPressed("ctrl+f", press("f", { metaKey: true }), false));
  });

  test("is not taken with an extra modifier, or with Caps Lock's capital", () => {
    assert.ok(!chordPressed("ctrl+f", press("f", { ctrlKey: true, shiftKey: true }), false));
    assert.ok(chordPressed("ctrl+f", press("F", { ctrlKey: true }), false));
  });

  test("with Option on a Mac, is read from the key's place, as Option+F types ƒ", () => {
    const optionF = press("ƒ", { metaKey: true, altKey: true }, "KeyF");
    assert.ok(chordPressed("ctrl+alt+f", optionF, true));
    assert.ok(!chordPressed("ctrl+f", optionF, true));
    assert.ok(!chordPressed("ctrl+alt+g", optionF, true));
    assert.ok(chordPressed("ctrl+alt+f", press("f", { ctrlKey: true, altKey: true }), false));
  });

  test("with no Alt, is read from the letter, so another layout's F is F", () => {
    // A layout that puts its F in the place of QWERTY's G, and its G in the place of F.
    assert.ok(!chordPressed("ctrl+f", press("g", { ctrlKey: true }, "KeyF"), false));
    assert.ok(chordPressed("ctrl+f", press("f", { ctrlKey: true }, "KeyG"), false));
  });
});
