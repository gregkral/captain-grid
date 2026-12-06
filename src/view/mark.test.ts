import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { markColour } from "./mark.ts";

/** The shipped neutral ink that stands in for a focus colour near a changed hue. */
const neutral = "#3b3b3b";

describe("the mark colour in the default themes", () => {
  test("Light Modern's focus colour is the mark colour", () => {
    assert.equal(markColour("#005fb8", ["#a3221b", "#106429"], neutral), "#005fb8");
  });

  test("Dark Modern's focus colour is the mark colour", () => {
    assert.equal(markColour("#0078d4", ["#ff9c8f", "#6ee7a0"], neutral), "#0078d4");
  });
});

describe("a focus colour near a changed hue gives the neutral ink", () => {
  const dark = ["#ff9c8f", "#6ee7a0"];

  test("a green accent", () => {
    assert.equal(markColour("#2ea043", dark, neutral), neutral);
  });

  test("a red accent", () => {
    assert.equal(markColour("#f14c4c", dark, neutral), neutral);
  });

  test("an orange accent", () => {
    assert.equal(markColour("#f38518", dark, neutral), neutral);
  });

  test("the accent is read in rgb() as VS Code can write it", () => {
    assert.equal(markColour("rgb(46, 160, 67)", dark, neutral), neutral);
  });
});

describe("the 40° edge", () => {
  const ink = ["oklch(0.7 0.15 30)"];

  test("39° from a changed ink is near", () => {
    assert.equal(markColour("oklch(0.6 0.15 69)", ink, neutral), neutral);
  });

  test("41° from a changed ink is not near", () => {
    assert.equal(markColour("oklch(0.6 0.15 71)", ink, neutral), "oklch(0.6 0.15 71)");
  });

  test("the hue goes round past 360°", () => {
    assert.equal(markColour("oklch(0.6 0.15 355)", ink, neutral), neutral);
  });
});

describe("a focus colour with no hue", () => {
  test("a grey near a changed hue stays the mark colour", () => {
    assert.equal(
      markColour("oklch(0.6 0.04 30)", ["oklch(0.7 0.15 30)"], neutral),
      "oklch(0.6 0.04 30)",
    );
  });

  test("a colour that cannot be read stays the mark colour", () => {
    assert.equal(markColour("Highlight", ["#ff9c8f"], neutral), "Highlight");
  });
});
