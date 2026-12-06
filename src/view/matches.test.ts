/**
 * What a [[filter]] highlights in a drawn cell: the text its [[search term]]s
 * and `~` conditions matched there, so the user sees why a row is shown.
 *
 * The rule is the engine's, said again over the cells on screen: case ignored,
 * over the drawn text, a search term in any column and a `~` only in its own.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { FilterNode, FilterValue, Operator } from "../engine/viewer.ts";
import type { Stretch } from "./characters.ts";
import { lookingFor, matched, ringMatches } from "./matches.ts";

const term = (text: string): FilterNode => ({ kind: "term", text });
const and = (...of: FilterNode[]): FilterNode => ({ kind: "and", of });
const or = (...of: FilterNode[]): FilterNode => ({ kind: "or", of });
const not = (of: FilterNode): FilterNode => ({ kind: "not", of });
const when = (column: string, op: Operator, value: FilterValue): FilterNode => ({
  kind: "condition",
  column,
  op,
  value,
});

/** The cell's text with each matched stretch in brackets, which reads at a glance. */
function marked(
  tree: FilterNode | null,
  key: string,
  text: string,
  missing = false,
  number = false,
): string {
  const looking = lookingFor(tree);
  return matched(number ? looking.numbers : looking, key, { text, missing })
    .map((part) => (part.hit ? `[${part.text}]` : part.text))
    .join("");
}

describe("a filter's matches in a cell", () => {
  test("a search term is lit wherever it is, case ignored", () => {
    assert.equal(marked(term("york"), "0", "New York, york"), "New [York], [york]");
  });

  test("several terms in one cell are each lit", () => {
    assert.equal(
      marked(or(term("new"), and(term("york"), term("city"))), "0", "new york city"),
      "[new] [york] [city]",
    );
  });

  test("overlapping matches are one stretch", () => {
    assert.equal(marked(or(term("new yo"), term("york")), "0", "a new york"), "a [new york]");
    assert.equal(marked(term("aa"), "0", "baaab"), "b[aaa]b");
    assert.equal(marked(or(term("ab"), term("cd")), "0", "abcd"), "[abcd]");
  });

  test("a term is taken literally, not as a pattern", () => {
    assert.equal(marked(term("a.c"), "0", "abc a.c"), "abc [a.c]");
    assert.equal(marked(term("2025-12-(9)/x"), "0", "on 2025-12-(9)/x"), "on [2025-12-(9)/x]");
  });

  test("a ~ condition is lit in its own column only", () => {
    const tree = when("2", "~", "99");
    assert.equal(marked(tree, "2", "199"), "1[99]");
    assert.equal(marked(tree, "3", "199"), "199");
  });

  test("a = condition lights nothing", () => {
    assert.equal(marked(when("2", "=", "199"), "2", "199"), "199");
    assert.equal(marked(when("2", ">", 5), "2", "199"), "199");
  });

  test("a term under not lights nothing, since it is why a row is absent", () => {
    assert.equal(marked(and(term("new"), not(term("york"))), "0", "new york"), "[new] york");
    assert.equal(marked(not(not(term("york"))), "0", "new york"), "new [york]");
  });

  test("a character past the first plane is looked for once, and found again beside itself", () => {
    assert.equal(marked(term("😀"), "0", "a😀😀b"), "a[😀😀]b");
  });

  test("a number cell is lit over the digits a term without groups matched, and the comma between", () => {
    assert.equal(marked(term("100123"), "0", "4,100,123.5", false, true), "4,[100,123].5");
    assert.equal(marked(term("01,1"), "0", "4,201,100", false, true), "4,2[01,1]00");
    assert.equal(marked(when("1", "~", "23.5"), "1", "1,123.5", false, true), "1,1[23.5]");
  });

  test("a number cell is lit over its grouped text as it is drawn", () => {
    assert.equal(marked(term("100,123"), "0", "100,123", false, true), "[100,123]");
    assert.equal(marked(term("1,000"), "0", "1,000,123", false, true), "[1,000],123");
  });

  test("a text cell is lit only where it holds the term as written", () => {
    assert.equal(marked(term("100123"), "0", "100,123"), "100,123");
    assert.equal(marked(term("3,2"), "0", "3,2"), "[3,2]");
  });

  test("a missing value lights nothing, though it is drawn as a word", () => {
    assert.equal(marked(term("null"), "0", "null", true), "null");
    assert.equal(marked(term("null"), "0", "null"), "[null]");
  });

  test("an empty ~ lights nothing", () => {
    assert.equal(marked(when("2", "~", ""), "2", "199"), "199");
  });

  test("no filter lights nothing", () => {
    assert.deepEqual(matched(lookingFor(null), "0", { text: "abc", missing: false }), [
      { text: "abc", hit: false },
    ]);
  });

  test("a folded letter keeps its place in the text", () => {
    assert.equal(
      marked(term("straße"), "0", "Die STRASSE, die Straße"),
      "Die STRASSE, die [Straße]",
    );
    assert.equal(marked(term("é"), "0", "CAFÉ"), "CAF[É]");
  });
});

/**
 * The fixture the engine's step is checked against too (`test_filter_match.py`,
 * ADR-0113): a table, filters, and the cells each lights. If the two rules
 * drift apart, one of the two tests fails.
 */
type Shared = {
  columns: Array<{ name: string; type: string }>;
  drawn: Array<Array<string | null>>;
  filters: Array<{
    about: string;
    tree: FilterNode;
    passing: number[];
    lit: Array<[number, string]>;
  }>;
};

const SHARED = JSON.parse(readFileSync("engine/tests/filter-matches.json", "utf8")) as Shared;

describe("the cells the shared fixture lights", () => {
  for (const filter of SHARED.filters) {
    test(filter.about, () => {
      const looking = lookingFor(filter.tree);
      const lit: Array<[number, string]> = [];
      for (const row of filter.passing) {
        SHARED.columns.forEach((column, at) => {
          const key = String(at);
          const text = SHARED.drawn[row][at];
          const number = column.type === "integer" || column.type === "float";
          const cell = { text: text ?? "", missing: text === null };
          if (matched(number ? looking.numbers : looking, key, cell).some((part) => part.hit)) {
            lit.push([row, key]);
          }
        });
      }
      assert.deepEqual(lit, filter.lit);
    });
  }
});

/**
 * A changed cell's text with its changed stretches in braces, a gap as `{}`,
 * and each ringed match in brackets around what it takes in.
 */
function ringedText(looking: string, stretches: Stretch[]): string {
  const text = stretches.map((each) => each.text).join("");
  const parts = matched(lookingFor(term(looking)), "0", { text, missing: false });
  const said = (each: Stretch): string => (each.changed ? `{${each.text}}` : each.text);
  return ringMatches(parts, stretches)
    .map((piece) => ("ring" in piece ? `[${piece.ring.map(said).join("")}]` : said(piece)))
    .join("");
}

const same = (text: string): Stretch => ({ text, changed: false });
const edit = (text: string): Stretch => ({ text, changed: true });

describe("a match over a changed cell's changed characters", () => {
  test("a match taking in changed characters is one ring, the changed run kept inside it", () => {
    assert.equal(ringedText("metals1", [same("Acme Metals"), edit("1")]), "Acme [Metals{1}]");
  });

  test("a match fully inside a changed stretch is ringed round that part of it", () => {
    assert.equal(ringedText("or", [same("New "), edit("York")]), "New {Y}[{or}]{k}");
  });

  test("a match fully outside the changed stretches is ringed as an unchanged cell's is", () => {
    assert.equal(ringedText("acme", [same("Acme Metals"), edit("1")]), "[Acme] Metals{1}");
  });

  test("a match straddling the start of a changed stretch rings both sides of the edge", () => {
    assert.equal(ringedText("w y", [same("New "), edit("York")]), "Ne[w {Y}]{ork}");
  });

  test("a match over several changed stretches is still one ring", () => {
    assert.equal(
      ringedText("b-c-d", [same("a"), edit("b"), same("-c-"), edit("d"), same("e")]),
      "a[{b}-c-{d}]e",
    );
  });

  test("a gap inside a match stays inside its ring", () => {
    assert.equal(ringedText("acme", [same("Ac"), edit(""), same("me")]), "[Ac{}me]");
  });

  test("a gap at a match's edge stays outside its ring", () => {
    assert.equal(ringedText("acme", [same("Acme"), edit(""), same(" Ltd")]), "[Acme]{} Ltd");
    assert.equal(ringedText("ltd", [same("Acme "), edit(""), same("Ltd")]), "Acme {}[Ltd]");
  });

  test("two matches are two rings", () => {
    assert.equal(ringedText("a", [same("ab"), edit("a")]), "[a]b[{a}]");
  });

  test("no match leaves the stretches as they were", () => {
    const stretches = [same("Acme"), edit("1")];
    assert.deepEqual(
      ringMatches(
        matched(lookingFor(term("zzz")), "0", { text: "Acme1", missing: false }),
        stretches,
      ),
      stretches,
    );
  });
});
