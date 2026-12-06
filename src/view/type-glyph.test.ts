/** Which column types have a glyph, and which share one. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { glyphShape } from "./type-glyph.ts";

test("each type of the seven shapes has a glyph", () => {
  for (const type of [
    "text",
    "integer",
    "float",
    "date",
    "datetime",
    "time",
    "boolean",
    "nested",
  ] as const) {
    assert.match(glyphShape(type) ?? "", /^<(path|rect|circle)/, type);
  }
});

test("integer and float share one glyph, and the others differ", () => {
  assert.equal(glyphShape("integer"), glyphShape("float"));
  const shapes = (
    ["text", "integer", "date", "datetime", "time", "boolean", "nested"] as const
  ).map(glyphShape);
  assert.equal(new Set(shapes).size, shapes.length);
});

test("a type with no drawn glyph has none", () => {
  assert.equal(glyphShape("duration"), undefined);
  assert.equal(glyphShape("other"), undefined);
});
