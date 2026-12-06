/**
 * The step through a [[filter]]'s [[filter match]]es in the rows the webview
 * holds (ADR-0113): which cells of a row are stops, in what order, where a
 * step starts, and when a chevron is off.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { FilterNode } from "../engine/viewer.ts";
import { lookingFor } from "./matches.ts";
import {
  bothWays,
  chevrons,
  engineFrom,
  engineSought,
  stepRow,
  lightsCells,
  rowStops,
  seekHeld,
  seekStop,
  startOf,
  waysAfter,
  type Sought,
  type HeldRow,
  type StepOrder,
  type Spot,
} from "./stops.ts";

const term = (text: string): FilterNode => ({ kind: "term", text });
const not = (of: FilterNode): FilterNode => ({ kind: "not", of });
const like = (column: string, value: string): FilterNode => ({
  kind: "condition",
  column,
  op: "~",
  value,
});
const more = (column: string, value: number): FilterNode => ({
  kind: "condition",
  column,
  op: ">",
  value,
});

/** A viewer's reading order: one pane, the shown columns `a`, `b`, `c`. */
const VIEWER: StepOrder = { sides: ["left"], keys: ["a", "b", "c"] };
/** A comparison's: the left pane's cells, then the right's. */
const PAIR: StepOrder = { sides: ["left", "right"], keys: ["a", "b", "c"] };

/** A row of a viewer, its cells' texts in the shown columns' order. */
function viewerRow(...texts: string[]): HeldRow {
  return stepRow(VIEWER, { left: texts.map((text) => ({ text, missing: false, number: false })) });
}

/** The stops of `row` under `tree`, as `side:key`. */
function stopsOf(tree: FilterNode, row: HeldRow): string[] {
  return rowStops(lookingFor(tree), row).map((spot) => `${spot.side}:${spot.key}`);
}

describe("whether a filter lights cells, so the chevrons show", () => {
  test("a search term and a `~` light cells", () => {
    assert.ok(lightsCells(term("corvid")));
    assert.ok(lightsCells(like("3", "34")));
  });

  test("a whole-value condition, a term under `not`, and no filter light none", () => {
    assert.ok(!lightsCells(more("3", 3)));
    assert.ok(!lightsCells(not(term("corvid"))));
    assert.ok(!lightsCells(null));
  });
});

describe("the stops in a held row", () => {
  test("are the cells with a match, across the row in the shown columns' order", () => {
    assert.deepEqual(stopsOf(term("corvid"), viewerRow("Corvid", "x", "via corvid")), [
      "left:a",
      "left:c",
    ]);
  });

  test("count a cell with two matches once", () => {
    assert.deepEqual(stopsOf(term("o"), viewerRow("x", "foo", "y")), ["left:b"]);
  });

  test("leave out a column that is not shown", () => {
    const hidden: StepOrder = { sides: ["left"], keys: ["a", "c"] };
    const row = stepRow(hidden, {
      left: ["corvid", "corvid"].map((text) => ({ text, missing: false, number: false })),
    });
    assert.deepEqual(stopsOf(term("corvid"), row), ["left:a", "left:c"]);
  });

  test("in a comparison, are the left pane's, then the right pane's", () => {
    const cells = (...texts: string[]) =>
      texts.map((text) => ({ text, missing: false, number: false }));
    const row = stepRow(PAIR, { left: cells("x", "", "ee"), right: cells("ee", "x", "") });
    assert.deepEqual(stopsOf(term("ee"), row), ["left:c", "right:a"]);
  });

  test("leave out the side of a comparison's row that the filter did not let through", () => {
    const cells = (...texts: string[]) =>
      texts.map((text) => ({ text, missing: false, number: false }));
    const row = stepRow(
      PAIR,
      { left: cells("ee", "", ""), right: cells("ee", "", "") },
      { left: true, right: false },
    );
    assert.deepEqual(stopsOf(term("ee"), row), ["left:a"]);
  });

  test("find a grouped number without its groups, and never a missing value", () => {
    const row = stepRow(VIEWER, {
      left: [
        { text: "1,234", missing: false, number: true },
        { text: "null", missing: true, number: false },
        { text: "1234", missing: false, number: false },
      ],
    });
    assert.deepEqual(stopsOf(term("1234"), row), ["left:a", "left:c"]);
    assert.deepEqual(stopsOf(term("null"), row), []);
  });
});

/** Rows by position, each a row's stops; a position not here is not held. */
function heldRows(rows: Record<number, Spot[]>): (position: number) => Spot[] | undefined {
  return (position) => rows[position];
}

const at = (key: string, side: Spot["side"] = "left"): Spot => ({ side, key });

describe("a step through the held rows", () => {
  const rows = heldRows({ 0: [at("b")], 1: [], 2: [at("a"), at("c")], 3: [] });

  test("goes to the next stop in the same row, after the cell it starts from", () => {
    assert.deepEqual(seekHeld({ position: 2, spot: at("a") }, "next", 4, rows, VIEWER), {
      found: { position: 2, spot: at("c") },
    });
  });

  test("starts after a cell that is not a stop, and goes down the rows", () => {
    assert.deepEqual(seekHeld({ position: 0, spot: at("c") }, "next", 4, rows, VIEWER), {
      found: { position: 2, spot: at("a") },
    });
  });

  test("goes back across the row and up", () => {
    assert.deepEqual(seekHeld({ position: 2, spot: at("a") }, "previous", 4, rows, VIEWER), {
      found: { position: 0, spot: at("b") },
    });
    assert.deepEqual(seekHeld({ position: 3, spot: at("a") }, "previous", 4, rows, VIEWER), {
      found: { position: 2, spot: at("c") },
    });
  });

  test("from the edge of a row, counts the row's own stops", () => {
    assert.deepEqual(seekHeld({ position: 0, spot: null }, "next", 4, rows, VIEWER), {
      found: { position: 0, spot: at("b") },
    });
    assert.deepEqual(seekHeld({ position: 3, spot: null }, "previous", 4, rows, VIEWER), {
      found: { position: 2, spot: at("c") },
    });
  });

  test("in a comparison, goes from the left pane to the right pane of the same row", () => {
    const pair = heldRows({ 5: [at("c"), at("a", "right")] });
    assert.deepEqual(seekHeld({ position: 5, spot: at("c") }, "next", 6, pair, PAIR), {
      found: { position: 5, spot: at("a", "right") },
    });
    assert.deepEqual(seekHeld({ position: 5, spot: at("a", "right") }, "previous", 6, pair, PAIR), {
      found: { position: 5, spot: at("c") },
    });
  });

  test("ends at the first and the last stop, and does not wrap", () => {
    assert.deepEqual(seekHeld({ position: 2, spot: at("c") }, "next", 4, rows, VIEWER), {
      end: true,
    });
    assert.deepEqual(seekHeld({ position: 0, spot: at("b") }, "previous", 4, rows, VIEWER), {
      end: true,
    });
  });

  test("asks the engine from the first row that is not held", () => {
    const some = heldRows({ 10: [], 11: [] });
    assert.deepEqual(seekHeld({ position: 10, spot: at("a") }, "next", 100, some, VIEWER), {
      ask: { position: 12, spot: null },
    });
    assert.deepEqual(seekHeld({ position: 10, spot: at("a") }, "previous", 100, some, VIEWER), {
      ask: { position: 9, spot: null },
    });
  });

  test("asks the engine from the cell itself where its own row is not held", () => {
    assert.deepEqual(seekHeld({ position: 50, spot: at("b") }, "next", 100, rows, VIEWER), {
      ask: { position: 50, spot: at("b") },
    });
  });

  test("asks the engine past as many held rows as it walks", () => {
    const many = (position: number) => (position < 1000 ? [] : undefined);
    assert.deepEqual(seekHeld({ position: 0, spot: null }, "next", 2000, many, VIEWER, 10), {
      ask: { position: 10, spot: null },
    });
  });
});

describe("where a step starts", () => {
  /** Each column in screen order, `h` hidden between `a` and `b`. */
  const EVERY = ["a", "h", "b", "c"];

  test("from the active cell in a row the filter shows", () => {
    const active = { position: 7, spot: at("b") };
    assert.deepEqual(startOf(active, "next", 20, VIEWER, EVERY), active);
    assert.deepEqual(startOf(active, "previous", 20, VIEWER, EVERY), active);
  });

  test("from the top for ⌄ and from the bottom for ⌃, with no active cell to start from", () => {
    assert.deepEqual(startOf(undefined, "next", 20, VIEWER, EVERY), { position: 0, spot: null });
    assert.deepEqual(startOf(undefined, "previous", 20, VIEWER, EVERY), {
      position: 19,
      spot: null,
    });
  });

  test("nowhere, when the filter shows no row", () => {
    assert.equal(startOf(undefined, "next", 0, VIEWER, EVERY), undefined);
  });

  test("in a hidden column, from the shown cell before it for ⌄ and after it for ⌃", () => {
    const active = { position: 7, spot: at("h") };
    assert.deepEqual(startOf(active, "next", 20, VIEWER, EVERY), { position: 7, spot: at("a") });
    assert.deepEqual(startOf(active, "previous", 20, VIEWER, EVERY), {
      position: 7,
      spot: at("b"),
    });
  });

  test("in a hidden first column, from the row's edge for ⌄", () => {
    const active = { position: 7, spot: at("h") };
    const every = ["h", "a", "b", "c"];
    assert.deepEqual(startOf(active, "next", 20, VIEWER, every), { position: 7, spot: null });
    assert.deepEqual(startOf(active, "previous", 20, VIEWER, every), {
      position: 7,
      spot: at("a"),
    });
  });

  test("in a comparison's hidden column, from the other pane's near end where its own has none", () => {
    const right = { position: 7, spot: at("h", "right") };
    const every = ["h", "a", "b", "c"];
    assert.deepEqual(startOf(right, "next", 20, PAIR, every), { position: 7, spot: at("c") });
    const left = { position: 7, spot: at("h") };
    const last = ["a", "b", "c", "h"];
    assert.deepEqual(startOf(left, "previous", 20, PAIR, last), {
      position: 7,
      spot: at("a", "right"),
    });
  });

  test("a step from a hidden column goes to no cell on the wrong side of it", () => {
    // Row 2 has stops at `a` and `c`; `h`, hidden, sits between `a` and `b`.
    const rows = heldRows({ 2: [at("a"), at("c")] });
    const active = { position: 2, spot: at("h") };
    const down = startOf(active, "next", 3, VIEWER, EVERY)!;
    assert.deepEqual(seekHeld(down, "next", 3, rows, VIEWER), {
      found: { position: 2, spot: at("c") },
    });
    const up = startOf(active, "previous", 3, VIEWER, EVERY)!;
    assert.deepEqual(seekHeld(up, "previous", 3, rows, VIEWER), {
      found: { position: 2, spot: at("a") },
    });
  });
});

describe("a step, held rows first and the engine after", () => {
  const rows = heldRows({ 0: [at("b")], 1: [], 2: [at("a")] });
  const never = (): Promise<Sought> => Promise.reject(new Error("the engine was asked"));

  test("finds a held stop with no engine call, and knows one more follows", async () => {
    assert.deepEqual(await seekStop({ position: 0, spot: null }, "next", 3, rows, VIEWER, never), {
      stop: { position: 0, spot: at("b") },
      more: true,
    });
  });

  test("says no more follows at the last stop, and nothing at the end", async () => {
    assert.deepEqual(await seekStop({ position: 1, spot: null }, "next", 3, rows, VIEWER, never), {
      stop: { position: 2, spot: at("a") },
      more: false,
    });
    assert.deepEqual(
      await seekStop({ position: 2, spot: at("a") }, "next", 3, rows, VIEWER, never),
      { stop: null, more: false },
    );
  });

  test("does not know whether more follows a held stop at the end of the held rows", async () => {
    const some = heldRows({ 0: [at("b")] });
    assert.deepEqual(await seekStop({ position: 0, spot: null }, "next", 9, some, VIEWER, never), {
      stop: { position: 0, spot: at("b") },
      more: undefined,
    });
  });

  test("asks the engine from where the held rows end", async () => {
    const asked: unknown[] = [];
    const engine = (from: unknown): Promise<Sought> => {
      asked.push(from);
      return Promise.resolve({ stop: { position: 40, spot: at("c") }, more: false });
    };
    const some = heldRows({ 0: [] });
    assert.deepEqual(
      await seekStop({ position: 0, spot: null }, "next", 99, some, VIEWER, engine),
      {
        stop: { position: 40, spot: at("c") },
        more: false,
      },
    );
    assert.deepEqual(asked, [{ position: 1, spot: null }]);
  });
});

describe("the ways after a step", () => {
  const stop = { position: 3, spot: at("a") };

  test("put that way off where no stop was found", () => {
    assert.deepEqual(waysAfter(undefined, "next", { stop: null, more: false }), {
      previous: true,
      next: false,
    });
  });

  test("put that way as the answer's more says, and leave it where nobody said", () => {
    const ways = { previous: false, next: true };
    assert.deepEqual(waysAfter(ways, "next", { stop, more: false }), {
      previous: false,
      next: false,
    });
    assert.deepEqual(waysAfter(ways, "previous", { stop, more: true }), {
      previous: true,
      next: true,
    });
    assert.deepEqual(waysAfter(ways, "next", { stop, more: undefined }), ways);
  });
});

describe("both ways from the active cell", () => {
  const startFor = (_: unknown, direction: string) => ({
    position: direction === "next" ? 0 : 9,
    spot: null,
  });

  test("are each on where a stop lies that way", async () => {
    const seek = (_: unknown, direction: string): Promise<Sought> =>
      Promise.resolve({
        stop: direction === "next" ? { position: 1, spot: at("a") } : null,
        more: false,
      });
    assert.deepEqual(await bothWays(undefined, startFor, seek, () => false), {
      previous: false,
      next: true,
    });
  });

  test("are nothing where the question went out of date, or a seek failed", async () => {
    const found = (): Promise<Sought> => Promise.resolve({ stop: null, more: false });
    assert.equal(await bothWays(undefined, startFor, found, () => true), undefined);
    const failed = (): Promise<Sought> => Promise.reject(new Error("refused"));
    assert.equal(await bothWays(undefined, startFor, failed, () => false), undefined);
  });
});

describe("the chevrons", () => {
  test("show only after a run of a filter that lights cells, with its text in the box", () => {
    const ways = { previous: true, next: true };
    assert.equal(chevrons(true, true, ways).shown, true);
    assert.equal(chevrons(false, true, ways).shown, false);
    assert.equal(chevrons(true, false, ways).shown, false);
  });

  test("are each off where no stop lies that way", () => {
    assert.deepEqual(chevrons(true, true, { previous: true, next: false }), {
      shown: true,
      previous: true,
      next: false,
    });
  });

  test("are both on until the first answer comes", () => {
    assert.deepEqual(chevrons(true, true, undefined), { shown: true, previous: true, next: true });
  });
});

describe("the engine's step, as the tab asks and reads it", () => {
  test("a viewer names no side, and a comparison names the cell's side or none at a row's edge", () => {
    const from = { position: 4, spot: at("b", "right") };
    assert.deepEqual(engineFrom(from, true), { position: 4, side: null, slot: "b" });
    assert.deepEqual(engineFrom(from, false), { position: 4, side: "right", slot: "b" });
    assert.deepEqual(engineFrom({ position: 4, spot: null }, false), {
      position: 4,
      side: null,
      slot: null,
    });
  });

  test("a viewer's stop is in its one pane, and no stop is the end", () => {
    const answer = { stop: { position: 9, side: null, slot: "c" }, more: true };
    assert.deepEqual(engineSought(answer, "left"), {
      stop: { position: 9, spot: at("c") },
      more: true,
    });
    assert.deepEqual(engineSought({ stop: null, more: false }, "left"), {
      stop: null,
      more: false,
    });
  });
});
