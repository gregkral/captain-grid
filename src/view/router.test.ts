/**
 * The host router: the [[grid question]]s a tab's grid asks, answered by the
 * tab's engine handle and told back under their ids.
 *
 * Driven as a tab drives it, with a fake handle, a fake `tell` and a fake
 * clipboard, and read by what the grid is told and what is on the clipboard.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { FilterRun, Lens } from "../engine/comparison.ts";
import type { ComparisonQuestions, ViewerQuestions } from "../engine/questions.ts";
import { CANCELLED, EngineError, INTERNAL } from "../engine/errors.ts";
import type { FromView, ToView } from "./messages.ts";
import {
  asksGrid,
  comparisonRouter,
  opened,
  revived,
  viewerRouter,
  type Asker,
  type Lease,
} from "./router.ts";

/** A lens the fake handles never read. */
const LENS = {} as Lens;

/** The [[selection figures]] a handle answers. */
const FIGURES = { count: 2, numbers: 2, sum: "3", mean: 1.5, decimals: 0 };

/** A comparison handle that answers each question with a known value, or as `fail` says. */
function comparison(fail?: unknown): ComparisonQuestions & { cancelled: string[] } {
  const answer = async <T>(value: T): Promise<T> => {
    if (fail !== undefined) {
      throw fail;
    }
    return value;
  };
  const cancelled: string[] = [];
  return {
    cancelled,
    window: (start, count) => answer(`{"start":${start},"count":${count}}`),
    locate: () => answer(7),
    filter: () =>
      answer({ left_out: { left: [], right: [] }, holding: ["a"] } as unknown as FilterRun),
    copy: () => answer("a\tb"),
    contents: () => answer({ choices: {}, excel_rows: 1_048_575 }),
    save: () => answer(0),
    cancel: (kind) => void cancelled.push(kind),
    map: () => answer({ buckets: [] } as never),
    seek: () => answer(12),
    tally: () => answer({ before: 3, of: 9 }),
    match: (from) =>
      answer({ stop: { ...from, position: from.position + 1, slot: "b" }, more: true }),
    stats: (column, side) => answer({ column, side } as never),
    figures: ({ sides }) => answer({ [sides[0]!]: FIGURES }),
  };
}

/** A viewer handle, as `comparison` is. */
function viewer(fail?: unknown): ViewerQuestions & { cancelled: string[] } {
  const answer = async <T>(value: T): Promise<T> => {
    if (fail !== undefined) {
      throw fail;
    }
    return value;
  };
  const cancelled: string[] = [];
  return {
    cancelled,
    window: () => answer("[]"),
    locate: () => answer(4),
    filter: () => answer(42),
    copy: () => answer("x\ty"),
    contents: () => answer({ choices: {}, excel_rows: 1_048_575 }),
    save: () => answer(0),
    cancel: (kind) => void cancelled.push(kind),
    stats: () => answer({ kind: "numeric" } as never),
    figures: () => answer({ left: FIGURES }),
    polars: () => answer('pl.col("a") > 1'),
    match: () => answer({ stop: null, more: false }),
  };
}

/** A tab with `handle` open, recording what it is told and what lands on its clipboard. */
function tab<Q>(current: () => Promise<Lease<Q>>, running: () => Q | undefined = () => undefined) {
  const told: ToView[] = [];
  const clipboard: string[] = [];
  const asker: Asker<Q> = {
    current,
    running,
    tell: (message) => void told.push(message),
    clipboard: async (text) => void clipboard.push(text),
  };
  return { asker, told, clipboard };
}

/** A tab whose handle is always `handle`, with no lease to release. */
function open<Q>(handle: Q) {
  return tab(
    async () => ({ handle, release: () => {} }),
    () => handle,
  );
}

describe("a comparison's grid questions", () => {
  test("each is answered under its own id with its reply", async () => {
    const { asker, told } = open(comparison());
    const answer = comparisonRouter(asker);
    await answer({ type: "window", id: 1, start: 0, count: 2, lens: LENS });
    await answer({ type: "locate", id: 2, alignment_index: 5, lens: LENS });
    await answer({ type: "map", id: 3, buckets: 10 });
    await answer({ type: "seek", id: 4, position: 0, direction: "next", lens: LENS });
    await answer({ type: "tally", id: 5, position: 0, lens: LENS });
    await answer({ type: "stats", id: 6, column: "a", side: "right", lens: LENS });
    await answer({
      type: "figures",
      id: 7,
      lens: LENS,
      rows: null,
      opened: [],
      columns: ["a"],
      sides: ["right"],
    });
    assert.deepEqual(told, [
      { type: "window", id: 1, json: '{"start":0,"count":2}' },
      { type: "position", id: 2, position: 7 },
      { type: "map", id: 3, map: { buckets: [] } },
      { type: "found", id: 4, position: 12 },
      { type: "tallied", id: 5, tally: { before: 3, of: 9 } },
      { type: "stats", id: 6, stats: { column: "a", side: "right" } },
      { type: "figures", id: 7, figures: { right: FIGURES } },
    ]);
  });

  test("a step to the next filter match is answered with the stop (ADR-0113)", async () => {
    const { asker, told } = open(comparison());
    const from = { position: 3, side: "left", slot: "a" } as const;
    await comparisonRouter(asker)({
      type: "match",
      id: 9,
      from,
      direction: "next",
      shown: ["a", "b"],
      lens: LENS,
    });
    assert.deepEqual(told, [
      { type: "matched", id: 9, answer: { stop: { ...from, position: 4, slot: "b" }, more: true } },
    ]);
  });
});

describe("the check whether the host is there", () => {
  test("is answered at once in both tabs, with no engine and nothing open", async () => {
    for (const route of [comparisonRouter, viewerRouter] as const) {
      const { asker, told } = tab<never>(() => new Promise(() => {}));
      assert.equal(asksGrid({ type: "ping" }), true);
      await route(asker)({ type: "ping" });
      assert.deepEqual(told, [{ type: "pong" }]);
    }
  });
});

describe("the filter's answer", () => {
  test("a comparison's has no row count, and the rows left out and holding", async () => {
    const { asker, told } = open(comparison());
    await comparisonRouter(asker)({ type: "filter", id: 8, lens: LENS });
    assert.deepEqual(told, [
      { type: "filtered", id: 8, rows: null, left_out: { left: [], right: [] }, holding: ["a"] },
    ]);
  });

  test("a viewer's has its row count", async () => {
    const { asker, told } = open(viewer());
    await viewerRouter(asker)({ type: "filter", id: 8, lens: LENS });
    assert.deepEqual(told, [{ type: "filtered", id: 8, rows: 42 }]);
  });
});

describe("a viewer's grid questions", () => {
  test("each is answered under its own id with its reply", async () => {
    const { asker, told } = open(viewer());
    const answer = viewerRouter(asker);
    await answer({ type: "window", id: 1, start: 0, count: 2, lens: LENS });
    await answer({ type: "locate", id: 2, alignment_index: 5, lens: LENS });
    await answer({ type: "stats", id: 3, column: "a", side: "left", lens: LENS });
    assert.deepEqual(told, [
      { type: "window", id: 1, json: "[]" },
      { type: "position", id: 2, position: 4 },
      { type: "stats", id: 3, stats: { kind: "numeric" } },
    ]);
  });

  test("a step to the next filter match is answered, also at the end (ADR-0113)", async () => {
    const { asker, told } = open(viewer());
    await viewerRouter(asker)({
      type: "match",
      id: 4,
      from: { position: 0, side: null, slot: null },
      direction: "previous",
      shown: ["a"],
      lens: LENS,
    });
    assert.deepEqual(told, [{ type: "matched", id: 4, answer: { stop: null, more: false } }]);
  });
});

const COPY = {
  type: "copy",
  id: 6,
  lens: LENS,
  rows: null,
  opened: [],
  columns: ["a", "b"],
  sides: ["left"],
  header: false,
} satisfies FromView;

describe("the clipboard", () => {
  test("a comparison's copy writes the handle's text, then replies copied", async () => {
    const { asker, told, clipboard } = open(comparison());
    await comparisonRouter(asker)(COPY);
    assert.deepEqual(clipboard, ["a\tb"]);
    assert.deepEqual(told, [{ type: "copied", id: 6 }]);
  });

  test("a viewer's copy and Copy as Python write the handle's text, then reply copied", async () => {
    const { asker, told, clipboard } = open(viewer());
    const answer = viewerRouter(asker);
    await answer(COPY);
    await answer({ type: "polars", id: 7, lens: LENS });
    assert.deepEqual(clipboard, ["x\ty", 'pl.col("a") > 1']);
    assert.deepEqual(told, [
      { type: "copied", id: 6 },
      { type: "copied", id: 7 },
    ]);
  });

  test("text the grid wrote itself goes on the clipboard as it is, with no engine asked", async () => {
    for (const route of [comparisonRouter, viewerRouter] as const) {
      const { asker, told, clipboard } = tab<never>(() => Promise.reject(new Error("no engine")));
      await route(asker)({ type: "clipboard", id: 8, text: "Min\r\n0.5\r\n" });
      assert.deepEqual(clipboard, ["Min\r\n0.5\r\n"]);
      assert.deepEqual(told, [{ type: "copied", id: 8 }]);
    }
  });

  test("nothing is replied copied until the clipboard has the text", async () => {
    const { asker, told } = open(viewer());
    asker.clipboard = async () => {
      assert.deepEqual(told, []);
    };
    await viewerRouter(asker)(COPY);
    assert.deepEqual(told, [{ type: "copied", id: 6 }]);
  });
});

describe("a failure", () => {
  test("a cancelled engine error gets no reply", async () => {
    const { asker, told } = open(viewer(new EngineError(CANCELLED, "Cancelled.")));
    await viewerRouter(asker)({ type: "filter", id: 9, lens: LENS });
    const other = open(comparison(new EngineError(CANCELLED, "Cancelled.")));
    await comparisonRouter(other.asker)({ type: "filter", id: 9, lens: LENS });
    assert.deepEqual([...told, ...other.told], []);
  });

  test("any other is replied failed with the id and the failure as a sentence", async () => {
    const { asker, told } = open(comparison(new EngineError(INTERNAL, "The engine fell over.")));
    await comparisonRouter(asker)({ type: "tally", id: 10, position: 0, lens: LENS });
    const other = open(viewer(new Error("No such column.")));
    await viewerRouter(other.asker)({
      type: "stats",
      id: 11,
      column: "z",
      side: "left",
      lens: LENS,
    });
    assert.deepEqual(
      [...told, ...other.told],
      [
        { type: "failed", id: 10, message: "The engine fell over." },
        { type: "failed", id: 11, message: "No such column." },
      ],
    );
  });

  test("a copy that failed writes nothing to the clipboard", async () => {
    const { asker, told, clipboard } = open(comparison(new Error("Too many rows.")));
    await comparisonRouter(asker)(COPY);
    assert.deepEqual(clipboard, []);
    assert.deepEqual(told, [{ type: "failed", id: 6, message: "Too many rows." }]);
  });
});

describe("a cancel", () => {
  test("cancels the open handle's run of its kind, and replies nothing", async () => {
    const handle = viewer();
    const { asker, told } = open(handle);
    const answer = viewerRouter(asker);
    await answer({ type: "cancelFilter" });
    await answer({ type: "cancelStats" });
    await answer({ type: "cancelFigures" });
    assert.deepEqual(handle.cancelled, ["filter", "stats", "figures"]);
    assert.deepEqual(told, []);
  });

  test("brings nothing back to cancel", async () => {
    let asked = false;
    const { asker, told } = tab<ViewerQuestions>(async () => {
      asked = true;
      return { handle: viewer(), release: () => {} };
    });
    await viewerRouter(asker)({ type: "cancelFilter" });
    assert.equal(asked, false);
    assert.deepEqual(told, []);
  });

  test("a comparison's cancels its stats pass, its filter run and its figures as a viewer's does", async () => {
    const handle = comparison();
    const { asker, told } = open(handle);
    await comparisonRouter(asker)({ type: "cancelStats" });
    await comparisonRouter(asker)({ type: "cancelFilter" });
    await comparisonRouter(asker)({ type: "cancelFigures" });
    assert.deepEqual(handle.cancelled, ["stats", "filter", "figures"]);
    assert.deepEqual(told, []);
  });
});

describe("which messages are the router's", () => {
  test("a question with an id and the three cancels are; the lifecycle is the tab's", () => {
    assert.equal(asksGrid({ type: "map", id: 1, buckets: 4 }), true);
    assert.equal(asksGrid({ type: "cancelFilter" }), true);
    assert.equal(asksGrid({ type: "cancelStats" }), true);
    assert.equal(asksGrid({ type: "cancelFigures" }), true);
    assert.equal(asksGrid({ type: "ready" }), false);
    assert.equal(asksGrid({ type: "exchange" }), false);
    assert.equal(asksGrid({ type: "split", fraction: 0.5 }), false);
  });
});

describe("a tab with no handle", () => {
  test("a comparison not open yet refuses with Nothing is open yet.", async () => {
    const { asker, told } = tab<ComparisonQuestions>(() => opened<ComparisonQuestions>(undefined));
    await comparisonRouter(asker)({ type: "window", id: 1, start: 0, count: 2, lens: LENS });
    assert.deepEqual(told, [{ type: "failed", id: 1, message: "Nothing is open yet." }]);
  });

  test("a viewer refuses with its last failure", async () => {
    const { asker, told } = tab<ViewerQuestions>(() =>
      revived<ViewerQuestions>(undefined, undefined, () => "The file is gone."),
    );
    await viewerRouter(asker)({ type: "stats", id: 2, column: "a", side: "left", lens: LENS });
    assert.deepEqual(told, [{ type: "failed", id: 2, message: "The file is gone." }]);
  });

  test("a viewer with no failure refuses with Nothing is open yet.", async () => {
    const { asker, told } = tab<ViewerQuestions>(() =>
      revived<ViewerQuestions>(undefined, undefined, () => undefined),
    );
    await viewerRouter(asker)({ type: "polars", id: 3, lens: LENS });
    assert.deepEqual(told, [{ type: "failed", id: 3, message: "Nothing is open yet." }]);
  });

  test("a viewer that cannot be brought back refuses as one with no handle", async () => {
    const revival = { revive: async () => undefined, use: () => () => {} };
    const { asker, told } = tab<ViewerQuestions>(() =>
      revived<ViewerQuestions>(undefined, revival, () => undefined),
    );
    await viewerRouter(asker)({ type: "locate", id: 4, alignment_index: 0, lens: LENS });
    assert.deepEqual(told, [{ type: "failed", id: 4, message: "Nothing is open yet." }]);
  });

  test("a viewer whose revival says what went wrong refuses in those words", async () => {
    let failure: string | undefined;
    const revival = {
      revive: async () => {
        failure = "The snapshot could not be read.";
        return undefined;
      },
      use: () => () => {},
    };
    const { asker, told } = tab<ViewerQuestions>(() =>
      revived<ViewerQuestions>(undefined, revival, () => failure),
    );
    await viewerRouter(asker)({
      type: "copy",
      id: 6,
      lens: LENS,
      rows: null,
      opened: [],
      columns: [],
      sides: [],
      header: false,
    });
    assert.deepEqual(told, [{ type: "failed", id: 6, message: "The snapshot could not be read." }]);
  });

  test("a revival that fails is replied failed with its sentence", async () => {
    const revival = {
      revive: async (): Promise<ViewerQuestions | undefined> => {
        throw new Error("The kernel has gone.");
      },
      use: () => () => {},
    };
    const { asker, told } = tab<ViewerQuestions>(() =>
      revived<ViewerQuestions>(undefined, revival, () => undefined),
    );
    await viewerRouter(asker)({ type: "filter", id: 5, lens: LENS });
    assert.deepEqual(told, [{ type: "failed", id: 5, message: "The kernel has gone." }]);
  });
});

describe("a viewer's question asked of a comparison", () => {
  test("is refused with Nothing is open yet. before the comparison opens", async () => {
    const { asker, told } = tab<ComparisonQuestions>(() => opened<ComparisonQuestions>(undefined));
    const answer = comparisonRouter(asker);
    await answer({ type: "polars", id: 1, lens: LENS });
    assert.deepEqual(told, [{ type: "failed", id: 1, message: "Nothing is open yet." }]);
  });

  test("gets no reply once it has opened", async () => {
    const { asker, told, clipboard } = open(comparison());
    const answer = comparisonRouter(asker);
    await answer({ type: "polars", id: 1, lens: LENS });
    assert.deepEqual(told, []);
    assert.deepEqual(clipboard, []);
  });
});

describe("a revived viewer's lease", () => {
  /** An output viewer whose engine was closed, brought back as `handle`, counting its leases. */
  function output(handle: ViewerQuestions) {
    const leases = { taken: 0, released: 0 };
    const revival = {
      revive: async () => handle,
      use: () => {
        leases.taken += 1;
        return () => void (leases.released += 1);
      },
    };
    return { leases, current: () => revived<ViewerQuestions>(undefined, revival, () => undefined) };
  }

  test("is released after a success, once the answer is told", async () => {
    const { leases, current } = output(viewer());
    const { asker, told } = tab(current);
    asker.tell = (message) => {
      assert.deepEqual(leases, { taken: 1, released: 0 });
      told.push(message);
    };
    await viewerRouter(asker)({ type: "filter", id: 1, lens: LENS });
    assert.deepEqual(told, [{ type: "filtered", id: 1, rows: 42 }]);
    assert.deepEqual(leases, { taken: 1, released: 1 });
  });

  test("is released after a failure", async () => {
    const { leases, current } = output(viewer(new Error("No such column.")));
    const { asker, told } = tab(current);
    await viewerRouter(asker)({ type: "stats", id: 2, column: "z", side: "left", lens: LENS });
    assert.deepEqual(told, [{ type: "failed", id: 2, message: "No such column." }]);
    assert.deepEqual(leases, { taken: 1, released: 1 });
  });

  test("is released after a cancelled run", async () => {
    const { leases, current } = output(viewer(new EngineError(CANCELLED, "Cancelled.")));
    await viewerRouter(tab(current).asker)({ type: "filter", id: 3, lens: LENS });
    assert.deepEqual(leases, { taken: 1, released: 1 });
  });

  test("is taken for a viewer still open, which is not brought back", async () => {
    const handle = viewer();
    let revivals = 0;
    const leases = { taken: 0, released: 0 };
    const revival = {
      revive: async () => {
        revivals += 1;
        return handle;
      },
      use: () => {
        leases.taken += 1;
        return () => void (leases.released += 1);
      },
    };
    const { asker } = tab(() => revived<ViewerQuestions>(handle, revival, () => undefined));
    await viewerRouter(asker)({ type: "window", id: 4, start: 0, count: 1, lens: LENS });
    assert.equal(revivals, 0);
    assert.deepEqual(leases, { taken: 1, released: 1 });
  });
});
