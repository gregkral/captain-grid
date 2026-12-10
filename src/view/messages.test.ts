/** The words of the tab's menus, which no UI test reads one by one (ADR-0117). */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { COLUMN_MENU } from "./messages.ts";

const SMALL_WORDS = new Set(["to", "from", "in"]);

describe("a column's ⋮ menu", () => {
  test("says each item in the Title Case of VS Code's own menus", () => {
    const items = Object.values(COLUMN_MENU).map((item) =>
      typeof item === "function" ? item(3) : item,
    );
    for (const item of items) {
      for (const word of item.split(" ")) {
        const expected = SMALL_WORDS.has(word) ? word : `${word[0]!.toUpperCase()}${word.slice(1)}`;
        assert.equal(word, expected, `"${word}" in "${item}"`);
      }
    }
  });

  test("says each item that acts on selected columns with their count", () => {
    assert.equal(COLUMN_MENU.addColumnsToKey(3), "Add 3 Columns to Key");
    assert.equal(COLUMN_MENU.stopIgnoringColumns(3), "Stop Ignoring 3 Columns");
    assert.equal(COLUMN_MENU.unpinColumns(6), "Unpin 6 Columns");
  });
});
