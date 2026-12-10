/**
 * The [[filter bar]]'s parser: the text the user typed, as the tree the engine runs.
 *
 * Held here because the webview is where the text is parsed (ADR-0040): the
 * engine is handed the tree and never sees what was typed, so how a run of
 * words, a quote, a keyword and a parenthesis read is decided in this module
 * and nowhere else. An error says where it is, so the bar can point at it.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type {
  ColumnType,
  FilterNode,
  FilterValue,
  Operator,
  ViewerColumn,
} from "../engine/viewer.ts";
import type { Column } from "../engine/comparison.ts";
import {
  closing,
  COMPARISON_CARD,
  compared,
  copyTip,
  askedOf,
  filterCount,
  filterCountName,
  filterFraction,
  filterSaid,
  FILTER_HELP,
  FILTER_HELP_FOOT,
  FILTER_HELP_SHORT,
  FILTER_HELP_SHORT_FOOT,
  FILTERING,
  FILTERING_SHORT,
  countSayings,
  fractionSayings,
  exampled,
  placeholderExample,
  placeholderForms,
  fittingForm,
  inserting,
  leftOutSaid,
  narrowed,
  parseFilter,
  picking,
  picklist,
  unbroken,
  unrun,
  WITH_COLUMN_FILTER,
  writable,
  written,
} from "./filtering.ts";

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

const column = (key: string, name: string, type: ViewerColumn["type"]): ViewerColumn => ({
  key,
  name,
  type,
  longest: [],
  unreadable: null,
});

/** A file's columns, one of each type the bar reads a value at, and two sharing a name. */
const COLUMNS: ViewerColumn[] = [
  column("0", "cost", "float"),
  column("1", "qty", "integer"),
  column("2", "issue", "text"),
  column("3", "is_feasible", "boolean"),
  column("4", "end_date", "date"),
  column("5", "at", "datetime"),
  column("6", "a]b", "text"),
  column("7", "issue", "integer"),
  column("8", "tags", "nested"),
  column("9", "starts", "time"),
  column("10", "order id", "integer"),
];

function tree(text: string): FilterNode | null {
  const parsed = parseFilter(text, COLUMNS);
  if ("error" in parsed) {
    assert.fail(`${text} did not parse: ${parsed.error} at ${parsed.at}`);
  }
  return parsed.tree;
}

function error(text: string): { error: string; at: number } {
  const parsed = parseFilter(text, COLUMNS);
  if (!("error" in parsed)) {
    assert.fail(`${text} parsed, as ${JSON.stringify(parsed.tree)}`);
  }
  return parsed;
}

describe("a search term", () => {
  test("is a word", () => {
    assert.deepEqual(tree("harrow"), term("harrow"));
  });

  test("is a run of words up to the next keyword, one space between them", () => {
    assert.deepEqual(tree("  new   york or atlanta "), or(term("new york"), term("atlanta")));
  });

  test("holds a keyword when it is quoted, spaces and all", () => {
    assert.deepEqual(tree('"rock and  roll"'), term("rock and  roll"));
    assert.deepEqual(tree("'rock or roll'"), term("rock or roll"));
  });

  test("runs on across a quote beside its words", () => {
    assert.deepEqual(tree('live "rock and roll" band'), term("live rock and roll band"));
  });

  test("keeps an apostrophe inside a word as part of the word", () => {
    assert.deepEqual(tree("don't panic"), term("don't panic"));
  });

  test("is not a keyword when a keyword is only part of the word", () => {
    assert.deepEqual(tree("android notes oregon"), term("android notes oregon"));
  });

  test("stops at a parenthesis", () => {
    assert.deepEqual(tree("(green)and(rose)"), and(term("green"), term("rose")));
  });
});

describe("keywords", () => {
  test("are read in any case", () => {
    assert.deepEqual(
      tree("roses AND orange And caca"),
      and(term("roses"), term("orange"), term("caca")),
    );
    assert.deepEqual(tree("NOT harrow Or rose"), or(not(term("harrow")), term("rose")));
  });

  test("bind not tightest, then and, then or", () => {
    assert.deepEqual(tree("a or b and c"), or(term("a"), and(term("b"), term("c"))));
    assert.deepEqual(tree("a and b or c"), or(and(term("a"), term("b")), term("c")));
    assert.deepEqual(tree("not a and b"), and(not(term("a")), term("b")));
    assert.deepEqual(tree("not not a"), not(not(term("a"))));
  });

  test("give way to parentheses", () => {
    assert.deepEqual(
      tree("(green and rose) or fillet"),
      or(and(term("green"), term("rose")), term("fillet")),
    );
    assert.deepEqual(tree("a and (b or c)"), and(term("a"), or(term("b"), term("c"))));
    assert.deepEqual(tree("not (a or b)"), not(or(term("a"), term("b"))));
    assert.deepEqual(tree("((a))"), term("a"));
  });
});

describe("an empty bar", () => {
  test("is no filter at all", () => {
    assert.equal(tree(""), null);
    assert.equal(tree("   "), null);
  });
});

describe("an error", () => {
  test("points at a parenthesis that is never closed", () => {
    assert.deepEqual(error("a and (b or c"), {
      error: "This ( is never closed.",
      at: 6,
    });
  });

  test("points at a parenthesis that closes nothing", () => {
    assert.deepEqual(error("a or b) and c"), {
      error: "This ) closes nothing.",
      at: 6,
    });
  });

  test("points at a keyword with nothing after it", () => {
    assert.deepEqual(error("roses and"), {
      error: "Nothing comes after “and”.",
      at: 6,
    });
    assert.deepEqual(error("roses or or rose"), {
      error: "Nothing comes after “or”.",
      at: 6,
    });
    assert.deepEqual(error("(a and) or b"), {
      error: "Nothing comes after “and”.",
      at: 3,
    });
    assert.deepEqual(error("a and not"), {
      error: "Nothing comes after “not”.",
      at: 6,
    });
  });

  test("points at a keyword with nothing before it", () => {
    assert.deepEqual(error("and roses"), {
      error: "Nothing comes before “and”.",
      at: 0,
    });
    assert.deepEqual(error("(OR a)"), {
      error: "Nothing comes before “or”.",
      at: 1,
    });
  });

  test("points at parentheses with nothing in them", () => {
    assert.deepEqual(error("a or ()"), {
      error: "These parentheses hold nothing.",
      at: 5,
    });
  });

  test("points at a quote that is never closed", () => {
    assert.deepEqual(error('a or "rock and'), {
      error: 'This " is never closed.',
      at: 5,
    });
  });

  test("points at a quote with nothing in it", () => {
    assert.deepEqual(error('a or ""'), {
      error: "This quote holds nothing.",
      at: 5,
    });
  });

  test("points at two things with no keyword between them", () => {
    assert.deepEqual(error("(a) b"), {
      error: "Put “and” or “or” before this.",
      at: 4,
    });
    assert.deepEqual(error("a (b)"), {
      error: "Put “and” or “or” before this.",
      at: 2,
    });
  });
});

describe("the no-match card", () => {
  test("says which file a viewer asked", () => {
    assert.equal(askedOf(["a.xlsx"]), "Asked of a.xlsx.");
  });

  test("says that a comparison asked both files", () => {
    assert.equal(askedOf(["a.xlsx", "b.xlsx"]), "Asked of both files: a.xlsx and b.xlsx.");
  });

  test("does not say both files where nothing was left out", () => {
    assert.equal(
      askedOf(["a.xlsx", "b.xlsx"], { left: [], right: [] }),
      "Asked of both files: a.xlsx and b.xlsx.",
    );
  });

  test("says which file was not asked all of it", () => {
    const region = when("region", "=", "EU");
    assert.equal(
      askedOf(["a.xlsx", "b.xlsx"], { left: [region], right: [] }),
      "Not all of it was asked of the left file.",
    );
    assert.equal(
      askedOf(["a.xlsx", "b.xlsx"], { left: [], right: [region] }),
      "Not all of it was asked of the right file.",
    );
  });

  test("says each file where conditions were left out on both sides", () => {
    assert.equal(
      askedOf(["a.xlsx", "b.xlsx"], {
        left: [when("region", "=", "EU")],
        right: [when("channel", "=", "web")],
      }),
      "Not all of it was asked of each file.",
    );
  });

  test("says that the column filter is on", () => {
    assert.equal(WITH_COLUMN_FILTER, "With the column filter on.");
  });
});

describe("the count", () => {
  test("is said in a sentence, with the exact numbers", () => {
    assert.equal(filterSaid(6, 12), "6 of 12 rows.");
    assert.equal(filterSaid(2_183_808, 21_702_944), "2,183,808 of 21,702,944 rows.");
  });

  test("says at zero that no row matches", () => {
    assert.equal(filterSaid(0, 12), "No row matches the filter. 0 of 12 rows.");
    assert.equal(filterSaid(0, 1), "No row matches the filter. 0 of 1 row.");
    assert.equal(filterSaid(0, 0), "No row matches the filter. 0 of 0 rows.");
  });

  test("says how many of all the rows the filter lets through", () => {
    assert.equal(filterCount(9_999, 9_999), "9,999 of 9,999 rows");
    assert.equal(filterCount(0, 1), "0 of 1 row");
    assert.equal(filterCount(0, 12), "0 of 12 rows");
    assert.equal(filterCount(6, 12), "6 of 12 rows");
    assert.equal(filterCount(0, 0), "0 of 0 rows");
  });

  test("is short from 10,000, and its name gives the exact numbers", () => {
    assert.equal(filterCount(2_183_808, 21_702_944), "2.18M of 21.7M rows");
    assert.equal(filterCountName(2_183_808, 21_702_944), "2,183,808 of 21,702,944 rows");
  });

  test("has a short form: its two numbers with / and no word, each short from 10,000", () => {
    assert.equal(filterFraction(6, 12), "6/12");
    assert.equal(filterFraction(1_204, 904_288), "1,204/904K");
    assert.equal(filterFraction(0, 12), "0/12");
  });

  test("keeps its exact whole name while it draws its short form", () => {
    assert.equal(filterCountName(1_204, 904_288), "1,204 of 904,288 rows");
    assert.equal(filterCountName(0, 12), "0 of 12 rows");
  });

  test("has room kept for the longest its short form can say of the file", () => {
    assert.deepEqual(fractionSayings(3), ["3/3", FILTERING_SHORT]);
    assert.deepEqual(fractionSayings(21_702_944), [
      "21.7M/21.7M",
      "9,999/21.7M",
      "99.9K/21.7M",
      "999K/21.7M",
      "9.99M/21.7M",
      FILTERING_SHORT,
    ]);
  });

  test("has room kept for the longest it can say of the file, so the box never narrows for it", () => {
    assert.deepEqual(countSayings(3), ["3 of 3 rows", FILTERING]);
    assert.deepEqual(countSayings(21_702_944), [
      "21.7M of 21.7M rows",
      "9,999 of 21.7M rows",
      "99.9K of 21.7M rows",
      "999K of 21.7M rows",
      "9.99M of 21.7M rows",
      FILTERING,
    ]);
  });
});

describe("text not yet run", () => {
  test("is text in the box other than the filter on screen or running", () => {
    assert.equal(unrun("glenn", ""), true);
    assert.equal(unrun("glenn or ada", "glenn"), true);
  });

  test("is not the filter that ran, nor an empty box, which runs itself", () => {
    assert.equal(unrun("glenn", "glenn"), false);
    assert.equal(unrun("glenn  ", "glenn"), false);
    assert.equal(unrun("   ", ""), false);
    assert.equal(unrun("", "glenn"), false);
  });
});

describe("a pasted line break", () => {
  test("is a space, so the words on each side stay two words", () => {
    assert.equal(unbroken("rock\nroll"), "rock roll");
  });

  test("is one space for each run of breaks, of either kind", () => {
    assert.equal(unbroken("rock\n\n\nroll"), "rock roll");
    assert.equal(unbroken("rock\r\nroll"), "rock roll");
    assert.equal(unbroken("rock\r\n\r\nroll\rjazz"), "rock roll jazz");
  });

  test("is a space inside quotes too", () => {
    assert.equal(unbroken('"rock\r\nroll"'), '"rock roll"');
  });

  test("leaves a text with no break as it is", () => {
    assert.equal(unbroken("[qty] > 3  and  rock"), "[qty] > 3  and  rock");
  });
});

describe("a column condition", () => {
  test("names its column in brackets, by key", () => {
    assert.deepEqual(tree("[cost] > 32.32"), when("0", ">", 32.32));
    assert.deepEqual(tree("[order id] = 5"), when("10", "=", 5));
  });

  test("takes every operator, with or without spaces around it", () => {
    for (const op of ["=", "!=", ">", ">=", "<", "<="] as const) {
      assert.deepEqual(tree(`[qty] ${op} 5`), when("1", op, 5));
      assert.deepEqual(tree(`[qty]${op}5`), when("1", op, 5));
    }
    assert.deepEqual(tree("[issue] ~ test"), when("2", "~", "test"));
  });

  test("writes a ] in a name as ]]", () => {
    assert.deepEqual(tree("[a]]b] = x"), when("6", "=", "x"));
  });

  test("names the second of two columns sharing a name with #2", () => {
    assert.deepEqual(tree("[issue] = 5"), when("2", "=", "5"));
    assert.deepEqual(tree("[issue#2] = 5"), when("7", "=", 5));
  });

  test("names the first of two columns sharing a name with #1, or with no number", () => {
    assert.deepEqual(tree("[issue#1] = 5"), when("2", "=", "5"));
    assert.deepEqual(tree("[issue] = 5"), tree("[issue#1] = 5"));
  });

  test("a column whose own name is category#2 wins over the second category", () => {
    const columns = [
      column("0", "category", "text"),
      column("1", "category", "text"),
      column("2", "category#2", "integer"),
    ];
    assert.deepEqual(parseFilter("[category#2] = 5", columns), {
      tree: when("2", "=", 5),
    });
    assert.deepEqual(parseFilter("[category#1] = 5", columns), {
      tree: when("0", "=", "5"),
    });
  });

  test("mixes with search terms and keywords", () => {
    assert.deepEqual(
      tree("calamansi and [end_date] > 2025-12-9"),
      and(term("calamansi"), when("4", ">", "2025-12-09")),
    );
    assert.deepEqual(
      tree("not [qty] = 5 or ([cost]<1)"),
      or(not(when("1", "=", 5)), when("0", "<", 1)),
    );
  });

  test("tests for missing with = null and != null, in any case, on any column", () => {
    assert.deepEqual(tree("[qty] = null"), when("1", "=", null));
    assert.deepEqual(tree("[tags] != NULL"), when("8", "!=", null));
  });

  test("reads a quoted null as the word", () => {
    assert.deepEqual(tree('[issue] = "null"'), when("2", "=", "null"));
  });

  test("reads ~ as text on any column, as the grid draws it", () => {
    assert.deepEqual(tree("[qty] ~ 99"), when("1", "~", "99"));
    assert.deepEqual(tree("[tags] ~ rose"), when("8", "~", "rose"));
  });

  test("reads !~ as not containing: the ~ condition under a not", () => {
    assert.deepEqual(tree("[issue] !~ Glenn"), not(when("2", "~", "Glenn")));
    assert.deepEqual(tree("[issue]!~Glenn"), not(when("2", "~", "Glenn")));
    assert.deepEqual(
      tree("not [issue] !~ a and [qty] !~ 9"),
      and(not(not(when("2", "~", "a"))), not(when("1", "~", "9"))),
    );
  });

  test("leaves !~ in a search term a word", () => {
    assert.deepEqual(tree("a!~b"), term("a!~b"));
  });
});

describe("a condition's value", () => {
  test("is a number on a number column, quoted or not", () => {
    assert.deepEqual(tree("[cost] = 32.32"), when("0", "=", 32.32));
    assert.deepEqual(tree("[cost] = -5"), when("0", "=", -5));
    assert.deepEqual(tree("[qty] = 1e6"), when("1", "=", 1_000_000));
    assert.deepEqual(tree("[qty] = 1_000"), when("1", "=", 1000));
    assert.deepEqual(tree("[qty] = '7'"), when("1", "=", 7));
  });

  test("is refused on a number column when it is not a number", () => {
    assert.deepEqual(error("[qty] = 1,000"), {
      error: "qty holds numbers: write “1,000” without commas.",
      at: 8,
    });
    assert.deepEqual(error("[qty] > abc"), {
      error: "qty holds numbers, and “abc” is not one.",
      at: 8,
    });
    assert.equal(error("[qty] = 1__0").error, "qty holds numbers, and “1__0” is not one.");
  });

  test("is refused when it is a whole number too long to compare exactly", () => {
    assert.equal(
      error("[qty] = 12345678901234567891").error,
      "qty holds numbers, and “12345678901234567891” is too long to compare exactly.",
    );
  });

  test("is a boolean on a boolean column, in any case", () => {
    for (const [said, value] of [
      ["true", true],
      ["FALSE", false],
      ["Yes", true],
      ["no", false],
      ["1", true],
      ["0", false],
      ['"true"', true],
    ] as const) {
      assert.deepEqual(tree(`[is_feasible] = ${said}`), when("3", "=", value));
    }
  });

  test("is refused on a boolean column when it is not one", () => {
    assert.deepEqual(error("[is_feasible] = maybe"), {
      error: "is_feasible holds true or false, and “maybe” is neither.",
      at: 16,
    });
  });

  test("is a date on a date column, written with or without a leading nought", () => {
    assert.deepEqual(tree("[end_date] = 2025-12-09"), when("4", "=", "2025-12-09"));
    assert.deepEqual(tree("[end_date] >= 2025-1-9"), when("4", ">=", "2025-01-09"));
  });

  test("is refused on a date column in any other form", () => {
    for (const said of ["2025/12/09", "9-12-2025", "2025-02-30", "'2025-12-09 10:00'", "today"]) {
      assert.match(error(`[end_date] = ${said}`).error, /^end_date holds dates like 2025-12-09, /);
    }
  });

  test("is a day or an exact time on a datetime column", () => {
    assert.deepEqual(tree("[at] = 2025-12-9"), when("5", "=", "2025-12-09"));
    assert.deepEqual(tree("[at] > '2025-12-9 8:30'"), when("5", ">", "2025-12-09T08:30:00"));
    assert.deepEqual(tree("[at] < 2025-12-09T08:30:15.5"), when("5", "<", "2025-12-09T08:30:15.5"));
  });

  test("is refused on a datetime column when it is neither", () => {
    assert.match(error("[at] = '2025-12-09 25:00'").error, /^at holds dates and times like /);
    assert.match(error("[at] = noon").error, /^at holds dates and times like /);
  });

  test("is text on a text column, as written", () => {
    assert.deepEqual(tree("[issue] = 007"), when("2", "=", "007"));
    assert.deepEqual(tree("[issue] = 'test of'"), when("2", "=", "test of"));
    assert.deepEqual(tree('[issue] = "rock and roll"'), when("2", "=", "rock and roll"));
    assert.deepEqual(tree('[issue] = ""'), when("2", "=", ""));
  });
});

describe("a condition refused", () => {
  test("orders only a number or a date", () => {
    assert.deepEqual(error("[issue] > b"), {
      error: "issue is text; “>” needs a number or date column.",
      at: 8,
    });
    assert.equal(
      error("[is_feasible] <= 1").error,
      "is_feasible is boolean; “<=” needs a number or date column.",
    );
  });

  test("compares a time or a nested column only with ~ and null", () => {
    assert.equal(
      error("[starts] = 10:00").error,
      "starts is time; “=” needs a number, date, boolean or text column.",
    );
  });

  test("orders nothing by null", () => {
    assert.deepEqual(error("[qty] > null"), {
      error: "Only = and != test for null.",
      at: 8,
    });
    assert.deepEqual(error("[qty] !~ null"), {
      error: "Only = and != test for null.",
      at: 9,
    });
  });

  test("names a column there is", () => {
    assert.deepEqual(error("a or [nope] = 5"), {
      error: "No column is named “nope”.",
      at: 5,
    });
    assert.equal(error("[issue#3] = 5").error, "No column is named “issue#3”.");
  });

  test("closes its bracket", () => {
    assert.deepEqual(error("a or [qty = 5"), {
      error: "This [ is never closed.",
      at: 5,
    });
  });

  test("has a name in its brackets", () => {
    assert.deepEqual(error("[] = 5"), {
      error: "These brackets hold no column name.",
      at: 0,
    });
  });

  test("has an operator", () => {
    assert.deepEqual(error("[qty] 5"), {
      error: "Put = != > >= < <= ~ or !~ after [qty].",
      at: 0,
    });
    assert.deepEqual(error("harrow and [qty]"), {
      error: "Put = != > >= < <= ~ or !~ after [qty].",
      at: 11,
    });
  });

  test("has a value", () => {
    assert.deepEqual(error("[qty] >"), {
      error: "Nothing comes after “>”.",
      at: 6,
    });
    assert.deepEqual(error("[qty] !~"), {
      error: "Nothing comes after “!~”.",
      at: 6,
    });
    assert.deepEqual(error("[qty] > and a"), {
      error: "Nothing comes after “>”.",
      at: 6,
    });
    assert.deepEqual(error("([qty] >)"), {
      error: "Nothing comes after “>”.",
      at: 7,
    });
  });

  test("has one word as its value unless it is quoted", () => {
    assert.deepEqual(error("[issue] = new york"), {
      error: "Put “and” or “or” before this, or quote a value that has spaces.",
      at: 14,
    });
  });
});

describe("a bare phrase that looks like a condition", () => {
  test("is searched for, with a hint that a column is named in brackets", () => {
    assert.deepEqual(parseFilter("qty > 5", COLUMNS), {
      tree: term("qty > 5"),
      hint: "Did you mean [qty]?",
    });
    assert.deepEqual(parseFilter("harrow or qty>5", COLUMNS), {
      tree: or(term("harrow"), term("qty>5")),
      hint: "Did you mean [qty]?",
    });
    assert.equal(
      (parseFilter("order id = 3", COLUMNS) as { hint?: string }).hint,
      "Did you mean [order id]?",
    );
  });

  test("hints at a column named partway through the phrase", () => {
    assert.equal(
      (parseFilter("calamansi qty > 5", COLUMNS) as { hint?: string }).hint,
      "Did you mean [qty]?",
    );
  });

  test("hints nothing without a value after the operator, or inside a word", () => {
    assert.deepEqual(parseFilter("qty >", COLUMNS), { tree: term("qty >") });
    assert.deepEqual(parseFilter("bqty > 5", COLUMNS), {
      tree: term("bqty > 5"),
    });
  });

  test("hints nothing when its first word is no column, or when it is quoted", () => {
    assert.deepEqual(parseFilter("quantity > 5", COLUMNS), {
      tree: term("quantity > 5"),
    });
    assert.deepEqual(parseFilter('"qty > 5"', COLUMNS), {
      tree: term("qty > 5"),
    });
    assert.deepEqual(parseFilter("qty", COLUMNS), { tree: term("qty") });
  });
});

describe("the [ picklist", () => {
  test("opens on an unclosed [, narrowed by what follows it", () => {
    assert.deepEqual(picking("[", 1), { from: 0, query: "" });
    assert.deepEqual(picking("harrow and [en", 14), { from: 11, query: "en" });
    assert.deepEqual(picking("[a]]", 4), { from: 0, query: "a]" });
    assert.deepEqual(picking("[order i", 8), { from: 0, query: "order i" });
  });

  test("is read up to the caret", () => {
    assert.deepEqual(picking("[qu and b", 3), { from: 0, query: "qu" });
  });

  test("opens past a mistake earlier in the text", () => {
    assert.deepEqual(picking('"" [q', 5), { from: 3, query: "q" });
    assert.deepEqual(picking("[] and [q", 9), { from: 7, query: "q" });
  });

  test("lists the columns holding what was typed, nearest first, with their types", () => {
    const listed = picklist(COLUMNS, "a and [iss", 10);
    assert.deepEqual(listed?.at, { from: 6, query: "iss" });
    assert.deepEqual(
      listed?.choices.map((each) => [each.key, each.type]),
      [
        ["2", "text"],
        ["7", "integer"],
      ],
    );
    assert.deepEqual(
      picklist(COLUMNS, "[", 1)?.choices.map((each) => each.name),
      COLUMNS.map((each) => each.name),
    );
  });

  test("lists nothing where no column holds what was typed", () => {
    assert.equal(picklist(COLUMNS, "[zzz", 4), undefined);
    assert.equal(picklist(COLUMNS, "zzz", 3), undefined);
  });

  test("stays shut outside an unclosed [", () => {
    assert.equal(picking("harrow", 6), undefined);
    assert.equal(picking("[qty] ", 6), undefined);
    assert.equal(picking("'[qty'", 5), undefined);
    assert.equal(picking("a[b", 3), undefined);
  });

  test("writes a column as the parser reads it back", () => {
    assert.equal(written(COLUMNS[0], COLUMNS), "[cost]");
    assert.equal(written(COLUMNS[6], COLUMNS), "[a]]b]");
    assert.equal(written(COLUMNS[2], COLUMNS), "[issue#1]");
    assert.equal(written(COLUMNS[7], COLUMNS), "[issue#2]");
  });

  test("inserts the chosen column and a space, the caret past them", () => {
    assert.deepEqual(inserting("harrow and [en", 14, { from: 11, query: "en" }, "[end_date]"), {
      text: "harrow and [end_date] ",
      caret: 22,
    });
  });

  test("replaces the whole name the caret is inside, with one space after it", () => {
    assert.deepEqual(inserting("[qu] > 5", 3, { from: 0, query: "qu" }, "[qty]"), {
      text: "[qty] > 5",
      caret: 6,
    });
    assert.deepEqual(inserting("[qu and b", 3, { from: 0, query: "qu" }, "[qty]"), {
      text: "[qty] and b",
      caret: 6,
    });
  });
});

describe("a ] after a column's name", () => {
  test("puts the [ it forgot before the name, the caret after the ]", () => {
    assert.deepEqual(closing("qty", 3, COLUMNS), { text: "[qty]", caret: 5 });
    assert.deepEqual(closing("glenn or qty > 5", 12, COLUMNS), {
      text: "glenn or [qty] > 5",
      caret: 14,
    });
    assert.deepEqual(closing("(qty", 4, COLUMNS), { text: "([qty]", caret: 6 });
  });

  test("spells the column as the bar does, whatever case it was typed in", () => {
    assert.deepEqual(closing("QTY", 3, COLUMNS), { text: "[qty]", caret: 5 });
  });

  test("writes the name as the parser reads it back: its ]s doubled, the first of a shared name", () => {
    assert.deepEqual(closing("a]b", 3, COLUMNS), { text: "[a]]b]", caret: 6 });
    assert.deepEqual(closing("issue", 5, COLUMNS), {
      text: "[issue#1]",
      caret: 9,
    });
  });

  test("takes the column spelled as typed over one that differs only in case", () => {
    const ids = [column("0", "ID", "integer"), column("1", "id", "integer")];
    assert.deepEqual(closing("id", 2, ids), { text: "[id]", caret: 4 });
    assert.deepEqual(closing("ID", 2, ids), { text: "[ID]", caret: 4 });
  });

  test("takes the longest name the text ends with, spaces and all", () => {
    const orders = [column("0", "id", "integer"), column("1", "order id", "integer")];
    assert.deepEqual(closing("order id", 8, orders), {
      text: "[order id]",
      caret: 10,
    });
    assert.deepEqual(closing("big order id", 12, orders), {
      text: "big [order id]",
      caret: 14,
    });
  });

  test("is nothing where no whole column's name ends at the caret", () => {
    assert.equal(closing("harrow", 6, COLUMNS), undefined);
    assert.equal(closing("hqty", 4, COLUMNS), undefined);
    assert.equal(closing("qt", 2, COLUMNS), undefined);
    assert.equal(closing("", 0, COLUMNS), undefined);
  });

  test("is nothing inside a [ or a quote, where the ] is only typed", () => {
    assert.equal(closing("[qty", 4, COLUMNS), undefined);
    assert.equal(closing('"qty', 4, COLUMNS), undefined);
    assert.equal(closing("'glenn qty", 10, COLUMNS), undefined);
  });
});

describe("the copy button's card", () => {
  test("says it copies the Python code that reads the file, and names no library", () => {
    for (const filtered of [false, true]) {
      const { heading, body } = copyTip(filtered);
      assert.match(heading, /Python/);
      assert.match(body, /Python code that reads this file/);
      assert.doesNotMatch(`${heading} ${body}`, /polars/i);
    }
  });

  test("says the filter on screen goes with it, while there is one", () => {
    assert.match(copyTip(true).body, /keeps the rows the filter lets through/);
    assert.doesNotMatch(copyTip(false).body, /keeps the rows/);
  });

  test("says a filter would go with it, while there is none", () => {
    assert.match(copyTip(false).body, /Run a filter/);
  });

  test("is headed by what a press copies now: the filter, or the file alone", () => {
    assert.equal(copyTip(true).heading, "Copy filter as Python");
    assert.equal(copyTip(false).heading, "Copy file as Python");
  });
});

describe("the filter bar's help", () => {
  const said = FILTER_HELP.flatMap((group) => group.rows.flat()).join("\n");

  test("says every operator, keyword and null", () => {
    for (const each of [
      "=",
      "!=",
      ">",
      ">=",
      "<",
      "<=",
      "~",
      "!~",
      "and",
      "or",
      "not",
      "(",
      ")",
      "null",
    ]) {
      assert.ok(said.includes(each), `${each} is not in the help`);
    }
  });

  test("says how to pick a column and how to bracket one typed bare", () => {
    assert.match(FILTER_HELP_FOOT, /Type \[ to pick a column/);
    assert.match(FILTER_HELP_FOOT, /\] after a name to bracket it/);
  });

  test("names F3 and Shift+F3, the keys that step through the matches", () => {
    assert.match(FILTER_HELP_FOOT, /F3 goes to the next match/);
    assert.match(FILTER_HELP_FOOT, /Shift\+F3 to the previous/);
  });

  test("gives examples that parse", () => {
    const orders = [column("0", "customer", "text"), column("1", "qty", "integer")];
    for (const group of FILTER_HELP) {
      for (const [example] of group.rows) {
        assert.ok(!("error" in parseFilter(example, orders)), `${example} does not parse`);
      }
    }
  });
});

describe("the help's examples, in the open file's own columns", () => {
  const all = (): string[] => [
    ...FILTER_HELP.flatMap((group) => group.rows.map(([example]) => example)),
    ...FILTER_HELP_SHORT.flatMap((line) => line.examples),
  ];

  test("name its first text and number columns in place of customer and qty", () => {
    const file = [
      column("0", "when", "date"),
      column("1", "city", "text"),
      column("2", "stock", "integer"),
      column("3", "town", "text"),
    ];
    assert.equal(exampled("[customer] ~ glenn", file), "[city] ~ glenn");
    assert.equal(exampled("glenn or [qty] > 5", file), "glenn or [stock] > 5");
    for (const example of all().map((each) => exampled(each, file))) {
      assert.doesNotMatch(example, /customer|qty/);
      assert.ok(!("error" in parseFilter(example, file)), `${example} does not parse`);
    }
  });

  test("keep customer and qty where the file has no column of the kind", () => {
    const file = [column("0", "when", "date"), column("1", "price", "float")];
    assert.equal(exampled("[customer] ~ glenn", file), "[customer] ~ glenn");
    assert.equal(exampled("[qty] = null", file), "[price] = null");
    assert.equal(exampled("[qty] > 5", []), "[qty] > 5");
  });

  test("swap the two at once, so a text column called qty is not swapped again", () => {
    const file = [column("0", "qty", "text"), column("1", "n", "integer")];
    assert.equal(exampled("[customer] ~ glenn or [qty] > 5", file), "[qty] ~ glenn or [n] > 5");
  });

  test("spell a column as the bar does, and pass over a name too long to read in the card", () => {
    const file = [
      column("0", "the customer's full name as written on the order", "text"),
      column("1", "a]b", "text"),
    ];
    assert.equal(exampled("[customer] ~ glenn", file), "[a]]b] ~ glenn");
  });

  test("write a shared name with its #n", () => {
    const file = [column("0", "category", "text"), column("1", "category", "integer")];
    assert.equal(
      exampled("[customer] ~ glenn or [qty] > 5", file),
      "[category#1] ~ glenn or [category#2] > 5",
    );
  });
});

describe("the filter box's placeholder example", () => {
  test("tests the first number column, spelled as the bar spells it", () => {
    const file = [
      column("0", "city", "text"),
      column("1", "stock", "float"),
      column("2", "n", "integer"),
    ];
    assert.equal(placeholderExample(file), "[stock] > 10");
  });

  test("is nothing where the file has no number column", () => {
    assert.equal(placeholderExample([column("0", "city", "text")]), undefined);
    assert.equal(placeholderExample([]), undefined);
  });
});

describe("the filter box's placeholder that fits whole", () => {
  const eight = (text: string): number => text.length * 8;

  test("a viewer, and a comparison at rest, try the example and then the bare words", () => {
    assert.deepEqual(placeholderForms("viewer", "[qty] > 10"), [
      "Filter rows, as [qty] > 10",
      "Filter rows",
      "Filter",
    ]);
  });

  test("a comparison with the focus tries the words for both files between", () => {
    assert.deepEqual(placeholderForms("both", "[qty] > 10"), [
      "Filter rows in both files, as [qty] > 10",
      "Filter rows in both files",
      "Filter rows",
      "Filter",
    ]);
  });

  test("a file with no number column has the same forms without the example", () => {
    assert.deepEqual(placeholderForms("viewer", undefined), ["Filter rows", "Filter"]);
    assert.deepEqual(placeholderForms("both", undefined), [
      "Filter rows in both files",
      "Filter rows",
      "Filter",
    ]);
  });

  test("a viewer of a file with no number column says Filter rows alone, at rest and with the focus", () => {
    const forms = placeholderForms("viewer", placeholderExample([column("0", "city", "text")]));
    assert.equal(fittingForm(forms, 100 * 8, eight), "Filter rows");
  });

  test("takes the longest form that fits whole, at the edge widths", () => {
    const forms = placeholderForms("both", "[qty] > 10");
    assert.equal(fittingForm(forms, 40 * 8, eight), forms[0]);
    assert.equal(fittingForm(forms, 40 * 8 - 1, eight), forms[1]);
    assert.equal(fittingForm(forms, 25 * 8, eight), forms[1]);
    assert.equal(fittingForm(forms, 25 * 8 - 1, eight), forms[2]);
    assert.equal(fittingForm(forms, 11 * 8 - 1, eight), "Filter");
  });

  test("never cuts: the last form stays where no form fits", () => {
    const forms = placeholderForms("both", "[qty] > 10");
    assert.equal(fittingForm(forms, 0, eight), "Filter");
  });
});

describe("the filter bar's short help, in a notebook's output", () => {
  const said = FILTER_HELP_SHORT.flatMap((line) => line.examples).join("\n");

  test("is a line each for searching, testing a column and combining", () => {
    assert.deepEqual(
      FILTER_HELP_SHORT.map((line) => line.label),
      ["Search", "Column", "Combine"],
    );
  });

  test("shows a condition, a quote, null, and each keyword and parenthesis", () => {
    for (const each of ["[qty] >", "~", '"', "null", "and", "or", "not", "(", ")"]) {
      assert.ok(said.includes(each), `${each} is not in the short help`);
    }
  });

  test("gives examples that parse", () => {
    const orders = [column("0", "customer", "text"), column("1", "qty", "integer")];
    for (const example of FILTER_HELP_SHORT.flatMap((line) => line.examples)) {
      assert.ok(!("error" in parseFilter(example, orders)), `${example} does not parse`);
    }
  });

  test("says how to pick a column, and where the whole grammar is", () => {
    assert.match(FILTER_HELP_SHORT_FOOT, /Type \[ to pick a column/);
    assert.match(FILTER_HELP_SHORT_FOOT, /Captain Grid tab/);
  });

  test("names F3, the key that steps through the matches", () => {
    assert.match(FILTER_HELP_SHORT_FOOT, /F3 goes to the next match/);
  });
});

describe("a comparison's columns, as its filter bar offers them (ADR-0062)", () => {
  const column = (key: string, left: string | null, right: string | null): Column => ({
    key,
    name: left ?? right ?? "",
    left_name: left,
    right_name: right,
    left_index: left === null ? null : 0,
    right_index: right === null ? null : 0,
    status: left === null ? "added" : right === null ? "removed" : "unchanged",
    ignored: false,
    left_longest: [],
    right_longest: [],
    left_type: left === null ? null : "integer",
    right_type: right === null ? null : "integer",
    left_unreadable: null,
    right_unreadable: null,
  });

  const typed = (key: string, left: ColumnType | null, right: ColumnType | null): Column => ({
    ...column(key, left && key, right && key),
    left_type: left,
    right_type: right,
  });

  test("each column both files have is offered once, by its key, its left name and its left type", () => {
    assert.deepEqual(compared([column("id", "id", "id"), column("qty", "qty", "qty")]), [
      { key: "id", name: "id", type: "integer" },
      { key: "qty", name: "qty", type: "integer" },
    ]);
  });

  test("a column only one file has is offered under that file's name, marked as its", () => {
    assert.deepEqual(compared([column("gone", "gone", null), column("new", null, "new")]), [
      { key: "gone", name: "gone", type: "integer", only: "left" },
      { key: "new", name: "new", type: "integer", only: "right" },
    ]);
  });

  test("a column spelt or typed differently on the right says the right's too", () => {
    assert.deepEqual(
      compared([column("k1", "CUSTOMER", "customer"), typed("price", "text", "float")]),
      [
        {
          key: "k1",
          name: "CUSTOMER",
          type: "integer",
          right_name: "customer",
        },
        { key: "price", name: "price", type: "text", right_type: "float" },
      ],
    );
  });

  test("the text names an offered column by either spelling and runs on its key", () => {
    const offered = compared([column("k1", "id", "ID")]);
    const wanted = {
      tree: { kind: "condition", column: "k1", op: "=", value: 12 },
    };
    assert.deepEqual(parseFilter("[id] = 12", offered), wanted);
    assert.deepEqual(parseFilter("[ID] = 12", offered), wanted);
  });

  test("a column only one file has is named as any other", () => {
    const parsed = parseFilter("[discount] > 0", compared([column("discount", null, "discount")]));
    assert.deepEqual(parsed, { tree: when("discount", ">", 0) });
  });

  test("the picklist finds a column by either spelling", () => {
    const offered = compared([column("k1", "CUSTOMER", "client"), column("k2", "qty", "qty")]);
    assert.deepEqual(
      picklist(offered, "[cli", 4)?.choices.map((each) => each.key),
      ["k1"],
    );
  });

  test("columns sharing a name are written with #n, and read back to their own key", () => {
    const offered = compared([
      column("price", "price", "price"),
      column("price (2)", "price", "price"),
    ]);
    assert.equal(written(offered[0], offered), "[price#1]");
    assert.equal(written(offered[1], offered), "[price#2]");
    assert.deepEqual(parseFilter("[price#2] = 1", offered), {
      tree: when("price (2)", "=", 1),
    });
  });

  test("#n counts slots that only one file has", () => {
    // Two `category` columns on the left, three on the right.
    const offered = compared([
      column("c1", "category", "category"),
      column("c2", "category", "category"),
      column("c3", null, "category"),
    ]);
    assert.equal(written(offered[2], offered), "[category#3]");
    assert.deepEqual(parseFilter("[category#3] = 1", offered), {
      tree: when("c3", "=", 1),
    });
  });

  test("#n counts by the right file's spelling too", () => {
    // The left spells both `Category`, the right `category`.
    const offered = compared([
      column("c1", "Category", "category"),
      column("c2", "Category", "category"),
    ]);
    assert.deepEqual(parseFilter("[category#2] = 1", offered), {
      tree: when("c2", "=", 1),
    });
    assert.deepEqual(parseFilter("[category] = 1", offered), {
      tree: when("c1", "=", 1),
    });
  });

  test("a value reads at the right's type where it does not read at the left's", () => {
    const offered = compared([typed("price", "text", "float")]);
    assert.deepEqual(parseFilter("[price] > 5", offered), {
      tree: when("price", ">", 5),
    });
    assert.deepEqual(parseFilter("[price] = lots", offered), {
      tree: when("price", "=", "lots"),
    });
  });

  test("a value that reads at neither side's type is refused in the left's words", () => {
    const parsed = parseFilter("[flag] = lots", compared([typed("flag", "boolean", "integer")]));
    assert.ok("error" in parsed);
    assert.match(parsed.error, /flag holds true or false/);
  });

  test("the card's examples name only columns both files have at one type", () => {
    const offered = compared([
      column("new", null, "new"),
      typed("price", "text", "float"),
      typed("cost", "float", "float"),
    ]);
    assert.equal(exampled("[qty] > 5", offered), "[cost] > 5");
    assert.equal(exampled("[customer] ~ glenn", offered), "[customer] ~ glenn");
  });

  test("what a run left out is said by side, each condition as the bar writes it", () => {
    const offered = compared([
      column("discount", null, "discount"),
      typed("price", "text", "float"),
    ]);
    const said = leftOutSaid(
      {
        left: [when("discount", ">", 0), when("price", "=", "a lot")],
        right: [],
      },
      offered,
    );
    assert.equal(said, 'Not asked of the left file: [discount] > 0, [price] = "a lot".');
    assert.equal(
      leftOutSaid({ left: [], right: [when("price", "=", null)] }, offered),
      "Not asked of the right file: [price] = null.",
    );
    assert.equal(
      leftOutSaid({ left: [when("price", "=", 'say "hi"')], right: [] }, offered),
      `Not asked of the left file: [price] = 'say "hi"'.`,
    );
    assert.equal(leftOutSaid({ left: [], right: [] }, offered), undefined);
  });

  test("what was left out writes a shared name with its #n", () => {
    const offered = compared([
      column("c1", "category", "category"),
      column("c2", "category", null),
    ]);
    assert.equal(
      leftOutSaid({ left: [], right: [when("c2", "=", 1)] }, offered),
      "Not asked of the right file: [category#2] = 1.",
    );
  });

  test("the card says a row is shown when either file's row matches", () => {
    assert.match(COMPARISON_CARD, /either file/);
  });
});

/**
 * A link of the [[column details]] adds its conditions to the filter in force
 * with `and`, so the user's filter stays (ADR-0109). The text it gives is
 * what the bar shows, and it reads back as the filter it means.
 */
describe("a link's conditions added to the filter", () => {
  test("with no filter in force, the conditions are the filter", () => {
    const text = narrowed("", [when("1", ">", 2.5), when("1", "<=", 5)], COLUMNS);
    assert.equal(text, "[qty] > 2.5 and [qty] <= 5");
    assert.deepEqual(tree(text), and(when("1", ">", 2.5), when("1", "<=", 5)));
  });

  test("a filter in force stays, before the conditions, with and", () => {
    assert.equal(narrowed("glenn", [when("2", "=", "EU")], COLUMNS), "glenn and [issue#1] = EU");
    assert.equal(
      narrowed("[qty] > 1 and not ada", [when("0", "<", -3)], COLUMNS),
      "[qty] > 1 and not ada and [cost] < -3",
    );
  });

  test("a filter of or is put in parentheses, so the and holds over all of it", () => {
    const text = narrowed("glenn or ada", [when("0", ">=", 1)], COLUMNS);
    assert.equal(text, "(glenn or ada) and [cost] >= 1");
    assert.deepEqual(tree(text), and(or(term("glenn"), term("ada")), when("0", ">=", 1)));
  });

  test("a value is quoted where a bare word would read as something else", () => {
    for (const [value, said] of [
      ["New York", '[issue#1] = "New York"'],
      ["or", '[issue#1] = "or"'],
      ["null", '[issue#1] = "null"'],
      ["", '[issue#1] = ""'],
      ["[x]", '[issue#1] = "[x]"'],
      ['say "hi"', `[issue#1] = 'say "hi"'`],
    ] as const) {
      const text = narrowed("", [when("2", "=", value)], COLUMNS);
      assert.equal(text, said);
      assert.deepEqual(tree(text), when("2", "=", value));
    }
  });

  test("a date and time is quoted, and reads back at its type", () => {
    const text = narrowed("", [when("5", ">", "2024-01-01 12:00:00")], COLUMNS);
    assert.equal(text, '[at] > "2024-01-01 12:00:00"');
    assert.deepEqual(tree(text), when("5", ">", "2024-01-01T12:00:00"));
  });

  test("a whole number past 2^53 is written with an exponent, which the bar reads back", () => {
    const text = narrowed("", [when("0", ">", 1e17)], COLUMNS);
    assert.equal(text, "[cost] > 1e+17");
    assert.deepEqual(tree(text), when("0", ">", 1e17));
  });

  test("a value the bar cannot write is not writable", () => {
    assert.equal(writable("plain"), true);
    assert.equal(writable(12.5), true);
    assert.equal(writable(`it's "x"`), false);
    assert.equal(writable("two\nlines"), false);
    assert.equal(writable(Number.NaN), false);
  });
});
