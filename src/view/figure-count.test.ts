/**
 * When the [[selection figures]] are asked of the engine, away from the DOM.
 *
 * Each test changes the selection as a user does and reads what the engine
 * was asked and what the feet were told to show. The clock is `mock.timers`,
 * so no test waits in real time.
 */
import { test, describe, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { FIGURES_SETTLE, FigureCount, type Figured } from "./figure-count.ts";
import { QUIET } from "./late.ts";
import type { Copying } from "./selecting.ts";
import type { PaneSide } from "./grid.ts";
import type { Figures } from "../engine/questions.ts";

/** A whole column, on both sides. */
const COLUMN: Copying = { rows: undefined, columns: ["price"], side: undefined, header: true };

/** The figures the fake engine answers. */
const FIGURES: Figures = { count: 3, numbers: 3, sum: "6", mean: 2, decimals: 0 };

/** A side counted, with `FIGURES`. */
const COUNTED: Figured = { kind: "counted", figures: FIGURES };

/** A side counted since the first ask, one settle after the clock's start. */
const COUNTING: Figured = { kind: "counting", since: FIGURES_SETTLE };

/** Other figures, of a later selection. */
const OTHER: Figures = { count: 4, numbers: 4, sum: "10", mean: 2.5, decimals: 0 };

/** Each count the engine was asked, by its side, in order. */
let asked: PaneSide[];
/** How many times a count in flight was cancelled. */
let cancels: number;
/** What the feet were told to show, each time. */
let shown: Partial<Record<PaneSide, Figured>>[];
/** The selection, as `figuring` gives it. */
let wanted: Copying | undefined;
/** Each count asked, settled when a test says so. */
let answers: Array<(figures: Figures) => void>;
let count: FigureCount;

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  asked = [];
  cancels = 0;
  shown = [];
  wanted = COLUMN;
  answers = [];
  count = new FigureCount({
    wanted: () => wanted,
    sides: () => ["left", "right"],
    count: (_wanted, side) => {
      asked.push(side);
      return new Promise((settle) => answers.push((figures) => settle({ [side]: figures })));
    },
    cancel: () => (cancels += 1),
    show: (figured) => shown.push(figured),
  });
});

afterEach(() => mock.timers.reset());

/** Let the answers that settled reach the module. */
const settled = (): Promise<void> => new Promise((done) => setImmediate(done));

/** Select the column and let both sides answer `figures`. */
async function counted(figures: Figures): Promise<void> {
  count.refigure();
  mock.timers.tick(FIGURES_SETTLE);
  for (const answer of answers.slice(-2)) {
    answer(figures);
  }
  await settled();
}

/**
 * Over old figures, select the column again and let `answered` sides answer,
 * then select again: the counts still in flight are cancelled, once.
 */
async function expectCancelledAfter(answered: number): Promise<void> {
  await counted(FIGURES);
  count.refigure();
  mock.timers.tick(FIGURES_SETTLE);
  for (const answer of answers.slice(2, 2 + answered)) {
    answer(OTHER);
  }
  await settled();
  count.refigure();
  assert.equal(cancels, 1);
}

describe("the selection figures", () => {
  test("are asked once the selection holds still, each side apart", () => {
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE - 1);
    assert.deepEqual(asked, []);
    mock.timers.tick(1);
    assert.deepEqual(asked, ["left", "right"]);
  });

  test("are asked once for Shift and an arrow held, of the selection it stops on", () => {
    for (let repeat = 0; repeat < 20; repeat += 1) {
      count.refigure();
      mock.timers.tick(FIGURES_SETTLE / 5);
    }
    assert.deepEqual(asked, []);
    mock.timers.tick(FIGURES_SETTLE);
    assert.deepEqual(asked, ["left", "right"]);
  });

  test("are asked at once for a final selection, with no settle", () => {
    count.refigure("at once");
    assert.deepEqual(asked, ["left", "right"]);
    mock.timers.tick(FIGURES_SETTLE);
    assert.deepEqual(asked, ["left", "right"]);
  });

  test("are asked once, after the settle, for a selection that is not final", () => {
    count.refigure("settled");
    assert.deepEqual(asked, []);
    mock.timers.tick(FIGURES_SETTLE);
    assert.deepEqual(asked, ["left", "right"]);
    mock.timers.tick(FIGURES_SETTLE * 3);
    assert.deepEqual(asked, ["left", "right"]);
  });

  test("are not asked at once by a final selection that has no figures", () => {
    wanted = undefined;
    count.refigure("at once");
    assert.deepEqual(asked, []);
  });

  test("drop the answer for a selection that a final one replaced", async () => {
    count.refigure("at once");
    count.refigure("at once");
    answers[0]!(FIGURES);
    answers[1]!(FIGURES);
    await settled();
    assert.deepEqual(shown.at(-1), {
      left: { kind: "counting", since: Date.now() },
      right: { kind: "counting", since: Date.now() },
    });
  });

  test("show each side as counting since the ask, then its figures as they come", async () => {
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    const since = Date.now();
    assert.deepEqual(shown.at(-1), {
      left: { kind: "counting", since },
      right: { kind: "counting", since },
    });
    answers[1]!(FIGURES);
    await settled();
    assert.deepEqual(shown.at(-1), {
      left: { kind: "counting", since },
      right: { kind: "counted", figures: FIGURES },
    });
  });

  test("of the selection before go muted only once the count is late", async () => {
    await counted(FIGURES);
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    const since = Date.now();
    mock.timers.tick(QUIET - 1);
    assert.deepEqual(shown.at(-1), { left: COUNTED, right: COUNTED });
    mock.timers.tick(1);
    const muted: Figured = { kind: "muted", figures: FIGURES, since };
    assert.deepEqual(shown.at(-1), { left: muted, right: muted });
    answers[2]!(OTHER);
    await settled();
    assert.deepEqual(shown.at(-1), { left: { kind: "counted", figures: OTHER }, right: muted });
    assert.equal(count.counting, true);
    answers[3]!(OTHER);
    await settled();
    assert.equal(count.counting, false);
  });

  test("of a slow count show in full colour again on a new selection, until its count is late", async () => {
    await counted(FIGURES);
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    mock.timers.tick(QUIET);
    assert.equal(shown.at(-1)?.left?.kind, "muted");
    count.refigure();
    assert.deepEqual(shown.at(-1), { left: COUNTED, right: COUNTED });
    mock.timers.tick(FIGURES_SETTLE);
    const since = Date.now();
    mock.timers.tick(QUIET - 1);
    assert.deepEqual(shown.at(-1), { left: COUNTED, right: COUNTED });
    mock.timers.tick(1);
    const muted: Figured = { kind: "muted", figures: FIGURES, since };
    assert.deepEqual(shown.at(-1), { left: muted, right: muted });
  });

  test("of a side still counting restart their wait on a new selection", () => {
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    mock.timers.tick(QUIET);
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    const since = Date.now();
    assert.deepEqual(shown.at(-1), {
      left: { kind: "counting", since },
      right: { kind: "counting", since },
    });
  });

  test("of a fast count replace the old ones with no muted step", async () => {
    await counted(FIGURES);
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    answers[2]!(OTHER);
    answers[3]!(OTHER);
    await settled();
    mock.timers.tick(QUIET);
    assert.deepEqual(
      shown.flatMap((each) => Object.values(each)).filter((side) => side.kind === "muted"),
      [],
    );
    assert.deepEqual(shown.at(-1), {
      left: { kind: "counted", figures: OTHER },
      right: { kind: "counted", figures: OTHER },
    });
  });

  test("of a selection the user has left are cancelled, and their answer dropped", async () => {
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    count.refigure();
    assert.equal(cancels, 1);
    answers[0]!(FIGURES);
    await settled();
    assert.deepEqual(shown.at(-1), { left: COUNTING, right: COUNTING });
  });

  test("of a selection the user has left are cancelled also while the old figures show", async () => {
    await expectCancelledAfter(0);
    answers[3]!(OTHER);
    await settled();
    assert.deepEqual(shown.at(-1), { left: COUNTED, right: COUNTED });
  });

  test("of a side still counted are cancelled after the other side's came", async () => {
    await expectCancelledAfter(1);
  });

  test("of the selection before stay until the new ones come", async () => {
    await counted(FIGURES);
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    assert.deepEqual(shown.at(-1), {
      left: { kind: "counted", figures: FIGURES },
      right: { kind: "counted", figures: FIGURES },
    });
    answers[2]!(OTHER);
    await settled();
    assert.deepEqual(shown.at(-1), {
      left: { kind: "counted", figures: OTHER },
      right: { kind: "counted", figures: FIGURES },
    });
  });

  test("are still to come from the change of selection until the last side's answer", async () => {
    count.refigure();
    assert.equal(count.counting, true);
    mock.timers.tick(FIGURES_SETTLE);
    answers[0]!(FIGURES);
    answers[1]!(FIGURES);
    await settled();
    assert.equal(count.counting, false);
    count.refigure();
    wanted = undefined;
    count.refigure();
    assert.equal(count.counting, false);
  });

  test("go at once for one cell, no selection or Escape", async () => {
    await counted(FIGURES);
    wanted = undefined;
    count.refigure();
    assert.deepEqual(shown.at(-1), {});
  });

  test("go at once from a pane the new block is not in", async () => {
    await counted(FIGURES);
    wanted = { ...COLUMN, side: "left" };
    count.refigure();
    assert.deepEqual(shown.at(-1), { left: COUNTED });
  });

  test("of a side with none before show it as counting, beside the other side's old ones", async () => {
    wanted = { ...COLUMN, side: "left" };
    await counted(FIGURES);
    wanted = COLUMN;
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    assert.deepEqual(shown.at(-1), {
      left: COUNTED,
      right: { kind: "counting", since: Date.now() },
    });
  });

  test("are not asked for a selection of one cell", () => {
    wanted = undefined;
    count.refigure();
    mock.timers.tick(FIGURES_SETTLE);
    assert.deepEqual(asked, []);
  });
});
