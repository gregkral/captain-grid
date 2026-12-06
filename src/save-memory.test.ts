/** The remembered [[save as]] choices, against a map that stands in for VS Code's memento. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { SaveMemory } from "./save-memory.ts";

function store(start?: unknown) {
  const held = new Map<string, unknown>();
  if (start !== undefined) {
    held.set("captainGrid.saveChoices", start);
  }
  return {
    get: (key: string) => held.get(key),
    update: (key: string, value: unknown) => void held.set(key, value),
  };
}

describe("the remembered save choices", () => {
  test("an empty store remembers nothing", () => {
    assert.equal(new SaveMemory(store()).last("viewer"), undefined);
  });

  test("each tab kind keeps its own choice", () => {
    const memory = new SaveMemory(store());
    memory.keep("viewer", { format: "parquet", what: "shown" });
    memory.keep("comparison", { format: "csv", what: "left" });
    assert.deepEqual(memory.last("viewer"), { format: "parquet", what: "shown" });
    assert.deepEqual(memory.last("comparison"), { format: "csv", what: "left" });
    assert.equal(memory.last("output"), undefined);
  });

  test("stored data that is not a choice is read as none", () => {
    assert.equal(new SaveMemory(store("junk")).last("viewer"), undefined);
    assert.equal(new SaveMemory(store({ viewer: { format: 3 } })).last("viewer"), undefined);
    assert.equal(new SaveMemory(store({ viewer: null })).last("viewer"), undefined);
  });
});
