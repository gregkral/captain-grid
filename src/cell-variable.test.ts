/**
 * The variable a notebook cell ends in: the bare name on its last line, as
 * Data Wrangler reads it, or nothing.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { cellVariable } from "./cell-variable.ts";

describe("cellVariable", () => {
  const cases: [string, string, string | undefined][] = [
    ["a bare name", "df", "df"],
    ["a bare name with trailing spaces", "df  ", "df"],
    ["a name after statements on the same line", "x = 1; df", "df"],
    ["a name before a trailing blank line", "df = load()\ndf\n\n", "df"],
    ["a method call", "df.head()", undefined],
    ["an index", "df[0]", undefined],
    ["a call with the name as its argument", "print(df)", undefined],
    ["a comment", "# df", undefined],
    [
      "the last line of a multi-line cell",
      "import polars as pl\ndf = pl.DataFrame()\nframe",
      "frame",
    ],
    ["a multi-line cell ending in an assignment", "df = load()\ny = df", undefined],
    ["an empty cell", "", undefined],
    ["a blank cell", "  \n\n", undefined],
    ["a non-identifier", "1df", undefined],
    ["a keyword", "None", undefined],
    ["a name with a trailing semicolon, which hides the output", "df;", undefined],
    ["a name with underscores and digits", "_df_2", "_df_2"],
    ["an indented name, inside a block", "if x:\n    df", undefined],
    ["Windows line endings", "df = load()\r\ndf\r\n", "df"],
  ];
  for (const [what, text, name] of cases) {
    test(`${what}: ${JSON.stringify(text)} → ${name ?? "nothing"}`, () => {
      assert.equal(cellVariable(text), name);
    });
  }
});
