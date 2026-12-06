/**
 * Which characters of a changed cell changed, and when a cell is better left
 * marked whole.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { MAX_LENGTH, MAX_STRETCHES, changedCharacters } from "./characters.ts";
import type { Bounds, Stretch } from "./characters.ts";

/** A side's stretches as a string, each changed stretch in brackets and a gap as `[]`. */
function spelled(stretches: Stretch[]): string {
  return stretches.map((each) => (each.changed ? `[${each.text}]` : each.text)).join("");
}

function marked(left: string, right: string, bounds?: Bounds): [string, string] | null {
  const found = changedCharacters(left, right, bounds);
  return found && [spelled(found.left), spelled(found.right)];
}

describe("changedCharacters", () => {
  test("a character added at the end is marked on one side and a gap on the other", () => {
    assert.deepEqual(marked("Acme Metals1", "Acme Metals"), ["Acme Metals[1]", "Acme Metals[]"]);
  });

  test("a character inserted in the middle is a gap on the side without it", () => {
    assert.deepEqual(marked("colour", "color"), ["colo[u]r", "colo[]r"]);
  });

  test("replaced characters are marked on both sides", () => {
    assert.deepEqual(marked("2024-01-05", "2024-02-05"), ["2024-0[1]-05", "2024-0[2]-05"]);
  });

  test("two separate changes are two stretches", () => {
    assert.deepEqual(marked("2024-01-05", "2024-02-15"), ["2024-0[1]-[0]5", "2024-0[2]-[1]5"]);
  });

  test("a grouped number's changed digits are marked in the grouped text the grid draws", () => {
    assert.deepEqual(marked("1,234,567", "1,234,568"), ["1,234,56[7]", "1,234,56[8]"]);
  });

  test("a changed space is marked, since it is what differs", () => {
    assert.deepEqual(marked("Acme ", "Acme"), ["Acme[ ]", "Acme[]"]);
  });

  test("a value added to an empty cell is left marked whole", () => {
    assert.equal(changedCharacters("", "new"), null);
    assert.equal(changedCharacters("old", ""), null);
  });

  test("values that share little are left marked whole", () => {
    assert.equal(changedCharacters("Smith", "Jones"), null);
    assert.equal(changedCharacters("abc", "xbz"), null);
  });

  test("more changed stretches than the limit are left marked whole", () => {
    const left = "a1b2c3d4e5f6g7h8";
    const right = "a9b2c9d4e9f6g9h8";
    assert.ok(MAX_STRETCHES < 4);
    assert.equal(changedCharacters(left, right), null);
  });

  test("a long value is left marked whole", () => {
    const long = "x".repeat(MAX_LENGTH);
    assert.notEqual(changedCharacters(long, `${long.slice(1)}y`), null);
    assert.equal(changedCharacters(`${long}z`, `${long}y`), null);
  });

  test("a character is a grapheme, so an accent or an emoji is never cut in two", () => {
    assert.deepEqual(marked("café", "cafe"), ["caf[é]", "caf[e]"]);
    assert.deepEqual(marked("go 👍🏽", "go 👍"), ["go [👍🏽]", "go [👍]"]);
  });

  test("two values that draw alike have nothing to mark", () => {
    assert.equal(changedCharacters("2024-01-05", "2024-01-05"), null);
  });

  test("a plain value against one with an accent is compared grapheme by grapheme", () => {
    assert.deepEqual(marked("Cafe Noir", "Café Noir"), ["Caf[e] Noir", "Caf[é] Noir"]);
  });

  test("the unchanged text on each side reads back as that side's value", () => {
    const found = changedCharacters("The quick brown fox", "The quack brown fax");
    assert.ok(found);
    assert.equal(found.left.map((each) => each.text).join(""), "The quick brown fox");
    assert.equal(found.right.map((each) => each.text).join(""), "The quack brown fax");
    assert.deepEqual(
      [spelled(found.left), spelled(found.right)],
      ["The qu[i]ck brown f[o]x", "The qu[a]ck brown f[a]x"],
    );
  });
});

describe("changedCharacters with the caller's bounds", () => {
  /** Bounds as a value peek asks for them: long values, and every pair marked that the cap allows. */
  const wide: Bounds = { length: 10_000, edits: 200, markAny: true };

  /** The same letters on every run, so a failure can be run again. */
  function letters(length: number, seed: number): string {
    let made = "";
    for (let at = 0; at < length; at += 1) {
      seed = (seed * 48271) % 2147483647;
      made += "abcdefghijklmnopqrstuvwxyz "[seed % 27];
    }
    return made;
  }

  test("a one-place edit in a value of 10,000 characters is marked", () => {
    const start = letters(5_000, 1);
    const end = letters(4_998, 2);
    const found = changedCharacters(`${start}x${end}`, `${start}yz${end}`, wide);
    assert.ok(found);
    assert.deepEqual(
      found.left.map((each) => each.changed),
      [false, true, false],
    );
    assert.equal(found.left[1].text, "x");
    assert.equal(found.right[1].text, "yz");
    assert.equal(found.left[0].text, start);
  });

  test("a pair that shares little is marked when the caller asks", () => {
    assert.deepEqual(marked("Smith", "Jones", wide), ["[Smith]", "[Jones]"]);
    assert.deepEqual(marked("abc", "xbz", wide), ["[a]b[c]", "[x]b[z]"]);
  });

  test("a value against an empty one is marked when the caller asks", () => {
    assert.deepEqual(marked("", "new", wide), ["[]", "[new]"]);
  });

  test("more changed places than the grid marks are marked when the caller asks", () => {
    assert.deepEqual(marked("a1b2c3d4e5", "a9b2c9d4e9", wide), [
      "a[1]b2c[3]d4e[5]",
      "a[9]b2c[9]d4e[9]",
    ]);
  });

  test("a pair over the caller's length is not marked", () => {
    const long = "x".repeat(10_000);
    assert.equal(changedCharacters(`${long}a`, `${long}b`, wide), null);
    assert.notEqual(changedCharacters(`${long.slice(1)}a`, `${long.slice(1)}b`, wide), null);
  });

  test("a pair past the edit cap is not marked", () => {
    assert.equal(changedCharacters(letters(10_000, 3), letters(10_000, 4), wide), null);
  });

  test("a pair with more edits than the grid allows is marked in full", () => {
    const left = letters(2_000, 5);
    const right = `${left.slice(0, 500)}${letters(150, 6)}${left.slice(500)}`;
    const found = changedCharacters(left, right, wide);
    assert.ok(found);
    assert.equal(found.left.map((each) => each.text).join(""), left);
    assert.equal(found.right.map((each) => each.text).join(""), right);
  });

  test("an unchanged pair has nothing to mark", () => {
    assert.equal(changedCharacters("same", "same", wide), null);
  });
});
