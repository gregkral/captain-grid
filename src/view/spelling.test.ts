/**
 * Whether a [[column slot]]'s two headers are spelled differently.
 *
 * [[Column alignment]] pairs names equal after trimming and folding case
 * (ADR-0030), so the one thing to get wrong is which slots say so: a slot whose
 * two headers are the same text says nothing, and neither does a column only
 * one file has, which has no second spelling to differ from.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spelling, spellingLabel } from "./spelling.ts";

const slot = (left_name: string | null, right_name: string | null) => ({
  left_name,
  right_name,
});

describe("whether a column slot's headers are spelled differently", () => {
  test("says so when they differ by case", () => {
    assert.deepEqual(spelling(slot("CUSTOMER", "customer")), {
      left: "CUSTOMER",
      right: "customer",
    });
  });

  test("says so when they differ by surrounding whitespace", () => {
    assert.deepEqual(spelling(slot(" status", "status")), {
      left: " status",
      right: "status",
    });
  });

  test("says nothing when they are the same text", () => {
    assert.equal(spelling(slot("status", "status")), null);
  });

  test("says nothing of a column only the left file has", () => {
    assert.equal(spelling(slot("status", null)), null);
  });

  test("says nothing of a column only the right file has", () => {
    assert.equal(spelling(slot(null, "status")), null);
  });
});

describe("the spelling said in words", () => {
  test("names both spellings, quoted so surrounding whitespace shows", () => {
    assert.equal(
      spellingLabel({ left: "GREG ", right: "greg" }),
      'Spelled "GREG " on the left and "greg" on the right: ' +
        "matched ignoring case and surrounding whitespace",
    );
  });
});
