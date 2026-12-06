/**
 * The number of a column among the columns that share its name: what the lists,
 * the bar and the header all show as `#n`, so they cannot disagree.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { numberMark, saidWithNumber, sharedHeaders, sharedNames } from "./shared-names.ts";

const named = (...names: string[]) => names.map((name) => ({ name }));

describe("the number of a column that shares its name", () => {
  test("a name that no other column has gets no number", () => {
    assert.deepEqual(sharedNames(named("id", "category", "text")), [null, null, null]);
  });

  test("columns that share a name are counted from the left", () => {
    assert.deepEqual(sharedNames(named("category", "text", "category")), [
      { n: 1, of: 2 },
      null,
      { n: 2, of: 2 },
    ]);
  });

  test("names are compared as exact text", () => {
    assert.deepEqual(sharedNames(named("category", "Category", "category ")), [null, null, null]);
  });

  test("a slot that only one file has counts too", () => {
    // Two `category` columns on the left and three on the right: three slots,
    // the third only in the right file, each named by the file that has it.
    const slots = [
      { name: "category", left_name: "category", right_name: "category" },
      { name: "category", left_name: "category", right_name: "category" },
      { name: "category", left_name: null, right_name: "category" },
    ];
    assert.deepEqual(sharedNames(slots), [
      { n: 1, of: 3 },
      { n: 2, of: 3 },
      { n: 3, of: 3 },
    ]);
  });

  test("a number for a person is written as the tab writes every number", () => {
    assert.equal(numberMark({ n: 1234, of: 1234 }), "#1,234");
    assert.equal(saidWithNumber("x", { n: 1234, of: 1234 }), "x number 1,234");
    assert.equal(saidWithNumber("x", undefined), "x");
  });

  test("blank names are counted as their exact text, as the filter's #n counts them", () => {
    assert.deepEqual(sharedNames(named("", "id", "", " ")), [
      { n: 1, of: 2 },
      null,
      { n: 2, of: 2 },
      null,
    ]);
  });
});

describe("what a header says of a name it shares", () => {
  const keyed = (...names: string[]) => names.map((name, at) => ({ key: String(at), name }));

  test("says the number of a shared name and how the bar writes it", () => {
    const headers = sharedHeaders(keyed("cost", "issue", "qty", "issue"));
    assert.deepEqual(headers.get("3"), {
      shared: { n: 2, of: 2 },
      number: "#2",
      lines: ["2nd of 2 columns named issue.", "The filter writes [issue#2]."],
    });
    assert.deepEqual(headers.get("1")?.lines, [
      "1st of 2 columns named issue.",
      "The filter writes [issue#1].",
    ]);
    assert.equal(headers.get("0"), undefined);
  });

  test("writes a name with a ] as the bar does", () => {
    const headers = sharedHeaders(keyed("a]b", "a]b"));
    assert.equal(headers.get("1")?.lines[1], "The filter writes [a]]b#2].");
  });

  test("counts on past the third, and says nothing of a blank name", () => {
    const many = sharedHeaders(keyed(...Array.from({ length: 14 }, () => "x")));
    const ordinals = [...many.values()].map((each) => each.lines[0].split(" ")[0]);
    assert.deepEqual(ordinals, [
      "1st",
      "2nd",
      "3rd",
      "4th",
      "5th",
      "6th",
      "7th",
      "8th",
      "9th",
      "10th",
      "11th",
      "12th",
      "13th",
      "14th",
    ]);
    assert.equal(sharedHeaders(keyed("", "a", "")).size, 0);
  });

  test("writes its numbers for a person as the tab does, and for the bar as digits", () => {
    const many = sharedHeaders(keyed(...Array.from({ length: 1001 }, () => "x")));
    assert.deepEqual(many.get("1000"), {
      shared: { n: 1001, of: 1001 },
      number: "#1,001",
      lines: ["1,001st of 1,001 columns named x.", "The filter writes [x#1001]."],
    });
  });
});
