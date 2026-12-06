/** The choice the Save as panel opens with, from what the workspace remembered. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { openingChoice } from "./save-as.ts";

const FALLBACK = { format: "csv", what: "left" } as const;

describe("the opening choice", () => {
  test("nothing remembered keeps the default", () => {
    assert.deepEqual(openingChoice(undefined, ["left", "right"], FALLBACK), FALLBACK);
  });

  test("a remembered choice the tab offers is used", () => {
    const remembered = { format: "parquet", what: "right" } as const;
    assert.deepEqual(openingChoice(remembered, ["left", "right"], FALLBACK), remembered);
  });

  test("a part the tab cannot offer keeps its default", () => {
    const remembered = { format: "parquet", what: "shown" } as const;
    assert.deepEqual(openingChoice(remembered, ["left", "right"], FALLBACK), {
      format: "parquet",
      what: "left",
    });
  });
});
