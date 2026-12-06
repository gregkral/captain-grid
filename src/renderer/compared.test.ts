/** What a cell's `captain_grid.compare` output shows: its line, and its button or why there is none. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { comparedCard } from "./compared.ts";

const output = {
  id: "a1",
  session: "b2",
  count: 7,
  left: { frame: "c3", kind: "polars.DataFrame", name: "df_before" },
  right: { frame: "d4", kind: "pandas.DataFrame", name: "df_after" },
};

test("names both sides by their variables, with a button that opens the comparison", () => {
  assert.deepEqual(comparedCard(output, { asks: true }), {
    line: "Compared df_before with df_after.",
    button: "Open comparison",
  });
});

test("names a side that no variable was by the side it is", () => {
  const unnamed = {
    ...output,
    left: { ...output.left, name: null },
    right: { ...output.right, name: null },
  };
  assert.equal(comparedCard(unnamed, { asks: true }).line, "Compared left with right.");
});

test("names a file side by its file's name", () => {
  const files = {
    ...output,
    left: { path: "/home/ana/data/raw.parquet" },
    right: { path: "C:\\data\\clean.csv" },
  };
  assert.equal(comparedCard(files, { asks: true }).line, "Compared raw.parquet with clean.csv.");
});

test("puts the line the kernel gave in place of the button once the frames are gone", () => {
  const gone = "The kernel no longer holds this output's frame.";
  assert.deepEqual(comparedCard(output, { asks: true, gone }), {
    line: "Compared df_before with df_after.",
    gone,
  });
});

test("has no button where it cannot ask the host: outside VS Code", () => {
  assert.deepEqual(comparedCard(output, { asks: false }), {
    line: "Compared df_before with df_after.",
  });
});

test("still says what it can of an output that is not what the hook writes", () => {
  assert.equal(comparedCard(null, { asks: true }).line, "Compared left with right.");
  assert.equal(
    comparedCard({ left: { name: 3 }, right: "x" }, { asks: true }).line,
    "Compared left with right.",
  );
});
