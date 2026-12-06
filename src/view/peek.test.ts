/**
 * What a [[value peek]] draws for one cell, or for the two sides of a
 * comparison's row.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { layOut, peekOf } from "./peek.ts";
import type { PeekLine } from "./peek.ts";
import type { Painted } from "./entries.ts";
import type { ColumnType } from "../engine/viewer.ts";

/**
 * A line as a string: a marked space in `{}`, a marked line break as `↵`, a
 * word in `<>`, a changed piece in `[]`, and a gap as an empty `[]`.
 */
function spelled(lines: PeekLine[]): string[] {
  return lines.map((line) =>
    line
      .map((piece) => {
        const drawn = ((): string => {
          switch (piece.kind) {
            case "space":
              return `{${piece.text}}`;
            case "break":
              return "↵";
            case "word":
              return `<${piece.text}>`;
            case "empty":
              return "<>";
            default:
              return piece.text;
          }
        })();
        return piece.changed ? `[${drawn}]` : drawn;
      })
      .join(""),
  );
}

/** The sides of a comparison's changed row, each spelled, and whether it was too long to mark. */
function pair(
  left: string,
  right: string,
  type: ColumnType = "text",
): [string[], string[], boolean] {
  const { sides, tooLong } = peekOf([
    { side: "left", cell: cell(left, { mark: "diffcell" }), type },
    { side: "right", cell: cell(right, { mark: "diffcell" }), type },
  ]);
  return [spelled(sides[0]!.lines), spelled(sides[1]!.lines), tooLong];
}

/** The same letters on every run, so a failure can be run again. */
function letters(length: number, seed: number): string {
  let made = "";
  for (let at = 0; at < length; at += 1) {
    seed = (seed * 48271) % 2147483647;
    made += "abcdefghijklmnopqrstuvwxyz "[seed % 27];
  }
  return made;
}

function cell(text: string, more: Partial<Painted> = {}): Painted {
  return { text, mark: "", missing: false, ...more };
}

/** The lines a viewer's one cell draws. */
function one(text: string, more: Partial<Painted> = {}, type: ColumnType = "text"): string[] {
  const [side] = peekOf([{ side: "left", cell: cell(text, more), type }]).sides;
  return spelled(side!.lines);
}

describe("peekOf", () => {
  test("a short value is one line, unmarked", () => {
    assert.deepEqual(one("alice"), ["alice"]);
  });

  test("line breaks are kept, one line each", () => {
    assert.deepEqual(one("first\nsecond\r\nthird"), ["first", "second", "third"]);
  });

  test("leading and trailing spaces and tabs are marked, and inner ones are not", () => {
    assert.deepEqual(one("  a b\t"), ["{  }a b{\t}"]);
  });

  test("a line break in the leading or trailing whitespace is marked, and one inside is not", () => {
    assert.deepEqual(one("\nnote\nmore \n"), ["↵", "note", "more{ }↵", ""]);
  });

  test("a value of whitespace alone is marked whole", () => {
    assert.deepEqual(one(" \t "), ["{ \t }"]);
  });

  test("an empty value says it is empty", () => {
    assert.deepEqual(one(""), ["<>"]);
  });

  test("a missing value is the word the grid draws, not text to lay out", () => {
    assert.deepEqual(one("null", { missing: true }), ["<null>"]);
  });

  test("an unreadable value is the word the grid draws", () => {
    assert.deepEqual(one("unreadable", { mark: "unreadable" }), ["<unreadable>"]);
  });

  test("a nested column's JSON is laid out over lines", () => {
    assert.deepEqual(one('{"a":[1,2],"b":{}}', {}, "nested"), [
      "{",
      '  "a": [',
      "    1,",
      "    2",
      "  ],",
      '  "b": {}',
      "}",
    ]);
  });

  test("a number column's value is shown without the groups the grid draws", () => {
    const [side] = peekOf([{ side: "left", cell: cell("-1,234,567.5"), type: "integer" }]).sides;
    assert.deepEqual(spelled(side!.lines), ["-1234567.5"]);
  });

  test("a text column's commas are kept", () => {
    assert.deepEqual(one("1,234"), ["1,234"]);
  });

  test("a changed number's digits are marked in its value without groups", () => {
    const { sides } = peekOf([
      { side: "left", cell: cell("1,234,567", { mark: "diffcell" }), type: "integer" },
      { side: "right", cell: cell("1,234,568", { mark: "diffcell" }), type: "integer" },
    ]);
    assert.deepEqual(
      sides.map((each) => spelled(each.lines)),
      [["123456[7]"], ["123456[8]"]],
    );
  });

  test("a text column's JSON-like value is shown as it is", () => {
    assert.deepEqual(one('{"a":1}'), ['{"a":1}']);
  });

  test("a comparison's row shows both sides, left above right", () => {
    const { sides } = peekOf([
      { side: "left", cell: cell("bob", { mark: "diffcell" }), type: "text" },
      { side: "right", cell: cell("bobby", { mark: "diffcell" }), type: "text" },
    ]);
    assert.deepEqual(
      sides.map((each) => each.side),
      ["left", "right"],
    );
  });

  test("an orphan row's cell shows its one value, not the empty other side", () => {
    const { sides } = peekOf([
      { side: "left", cell: cell("", { mark: "void" }), type: "text" },
      { side: "right", cell: cell("carol", { mark: "" }), type: "text" },
    ]);
    assert.deepEqual(
      sides.map((each) => [each.side, spelled(each.lines)]),
      [["right", ["carol"]]],
    );
  });

  test("a column only one side has shows that side's value alone", () => {
    const { sides } = peekOf([
      { side: "left", cell: cell("old note", { mark: "removedcol" }), type: "text" },
      { side: "right", cell: cell("", { mark: "void" }), type: "text" },
    ]);
    assert.deepEqual(
      sides.map((each) => [each.side, spelled(each.lines)]),
      [["left", ["old note"]]],
    );
  });

  test("an empty side of a pair says it is empty", () => {
    const { sides } = peekOf([
      { side: "left", cell: cell("", { mark: "diffcell" }), type: "text" },
      { side: "right", cell: cell("x", { mark: "diffcell" }), type: "text" },
    ]);
    assert.deepEqual(
      sides.map((each) => spelled(each.lines)),
      [["<>"], ["[x]"]],
    );
  });
});

describe("peekOf marks the changed characters of a pair", () => {
  test("a changed pair has its changed stretches marked on both sides", () => {
    assert.deepEqual(pair("bob", "bobby"), [["bob[]"], ["bob[by]"], false]);
    assert.deepEqual(pair("Smith", "Jones"), [["[Smith]"], ["[Jones]"], false]);
  });

  test("an unchanged pair has no marks", () => {
    const { sides, tooLong } = peekOf([
      { side: "left", cell: cell("same", { mark: "" }), type: "text" },
      { side: "right", cell: cell("same", { mark: "" }), type: "text" },
    ]);
    assert.deepEqual(
      sides.map((each) => spelled(each.lines)),
      [["same"], ["same"]],
    );
    assert.equal(tooLong, false);
  });

  test("a pair the engine calls changed that draws alike has no marks", () => {
    assert.deepEqual(pair("2024-01-01", "2024-01-01"), [["2024-01-01"], ["2024-01-01"], false]);
  });

  test("a missing side is not marked against the other", () => {
    const { sides, tooLong } = peekOf([
      { side: "left", cell: cell("null", { mark: "diffcell", missing: true }), type: "text" },
      { side: "right", cell: cell("x", { mark: "diffcell" }), type: "text" },
    ]);
    assert.deepEqual(
      sides.map((each) => spelled(each.lines)),
      [["<null>"], ["x"]],
    );
    assert.equal(tooLong, false);
  });

  test("a mark keeps the whitespace and the lines it falls on", () => {
    assert.deepEqual(pair("a\nb ", "a\nc"), [["a", "[b][{ }]"], ["a", "[c]"], false]);
    assert.deepEqual(pair("one\ntwo", "one two"), [["one[↵]", "two"], ["one[ ]two"], false]);
  });

  test("a nested column's pair is marked on its laid-out lines", () => {
    assert.deepEqual(pair('{"a":1}', '{"a":2}', "nested"), [
      ["{", '  "a": [1]', "}"],
      ["{", '  "a": [2]', "}"],
      false,
    ]);
  });

  test("a one-place edit in a long value is marked at that place alone", () => {
    const start = letters(4_000, 1);
    const end = letters(4_000, 2);
    const [left, right, tooLong] = pair(`${start}x${end}`, `${start}yz${end}`);
    assert.deepEqual([left, right], [[`${start}[x]${end}`], [`${start}[yz]${end}`]]);
    assert.equal(tooLong, false);
  });

  test("a pair over 10,000 characters on either side is shown unmarked, too long to mark", () => {
    const long = "x".repeat(10_000);
    assert.deepEqual(pair(`${long}a`, `${long}b`), [[`${long}a`], [`${long}b`], true]);
  });

  test("a pair past the edit cap is shown unmarked, too long to mark", () => {
    const left = letters(10_000, 3);
    const right = letters(10_000, 4);
    assert.deepEqual(pair(left, right), [[left], [right], true]);
  });
});

describe("layOut", () => {
  test("a string holding brackets, commas and escaped quotes is left as it is", () => {
    assert.equal(layOut('["a,[b]","c\\"d:"]'), '[\n  "a,[b]",\n  "c\\"d:"\n]');
  });

  test("a number too large for a double keeps every digit", () => {
    assert.equal(layOut("[12345678901234567890]"), "[\n  12345678901234567890\n]");
  });

  test("text that is not JSON is shown as it is", () => {
    assert.equal(layOut("[1,2"), "[1,2");
    assert.equal(layOut("1]"), "1]");
  });

  test("a scalar is shown as it is", () => {
    assert.equal(layOut('"plain"'), '"plain"');
  });
});
