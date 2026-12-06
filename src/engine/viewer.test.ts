/**
 * One [[viewer]], one process, and what happens to a viewer when its process dies.
 *
 * The comparison's promise held for the viewer (ADR-0011): each viewer is its
 * own engine, and a crash fails that tab and no other. So a second viewer is
 * live in the tests that claim isolation — a claim about isolation tested with
 * one process running is not one. How the supervision decides a cancel is
 * `comparison.test.ts`'s to hold in detail, since both open through it; here
 * only that a viewer is opened, cancelled and killed by it.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { MemoryReport } from "./client.ts";
import { CANCELLED, INTERNAL, UNREADABLE_FILE } from "./errors.ts";
import { UNSAID, Viewers } from "./viewer.ts";
import type { Lens, Source } from "./comparison.ts";
import type { FilterNode, Viewed, ViewerWatchers } from "./viewer.ts";
import {
  HANDSHAKE,
  READY,
  WINDOW_CACHE,
  failure,
  fakeEngine,
  fakeSpawn,
  tick,
  token,
} from "./testing.ts";

/** What an engine answers to `viewer/open`. */
const VIEWED: Viewed = {
  columns: [{ key: "0", name: "id", type: "integer", longest: ["10"], unreadable: null }],
  rows: 2,
  file: {
    format: "csv",
    sheets: [],
    sheet: null,
    missing_sheet: null,
    delimiter: ",",
    detected_delimiter: ",",
    encoding: "utf-8",
    detected_encoding: "utf-8",
    header_row: 0,
    headed: true,
    unsplit: false,
  },
};

/** What an engine answers to `viewer/open` once the file has been read again. */
const REREAD: Viewed = { ...VIEWED, rows: 3 };

/**
 * The whole lens the grid sends, with a comparison's fields set and no filter:
 * what the viewer must cut down to its sort and its filter tree, a null one.
 */
const LENS: Lens = {
  statuses: ["changed"],
  stops: ["changed"],
  context: 3,
  sort: [],
  filter: [{ column: "0", kind: "changed" }],
};

/** A `Viewers` over fake processes, and every process it has started. */
function viewers() {
  const { spawn, started, caches } = fakeSpawn();
  const registry = new Viewers({
    environment: async () => READY,
    spawn,
    engineRoot: "/ext/engine",
    cache: WINDOW_CACHE,
    log: () => {},
  });
  return { registry, started, caches };
}

/** Start a viewer that has shaken hands and is waiting on `viewer/open`. */
async function opening(
  registry: Viewers,
  started: ReturnType<typeof fakeEngine>[],
  path = "/data/a.csv",
  watchers: ViewerWatchers = {},
  source: Source = UNSAID,
) {
  const pending = registry.open(path, watchers, source);
  await tick();
  const engine = started[started.length - 1];
  engine.answer(HANDSHAKE);
  await tick();
  return { pending, engine };
}

/** Open a viewer, answering the handshake and `viewer/open` the way an engine would. */
async function opened(
  registry: Viewers,
  started: ReturnType<typeof fakeEngine>[],
  path = "/data/a.csv",
) {
  const { pending, engine } = await opening(registry, started, path);
  engine.answer(VIEWED);
  return { viewer: await pending, engine };
}

describe("opening a viewer", () => {
  test("shakes hands, then names the one file", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    assert.deepEqual(
      engine.asked.map((message) => message.method),
      ["initialize", "viewer/open"],
    );
    assert.deepEqual(engine.asked[1].params, { path: "/data/a.csv", source: UNSAID });
    assert.deepEqual(viewer.opened, VIEWED);
  });

  test("starts its process on the window's cache, which the comparisons share", async () => {
    const { registry, started, caches } = viewers();
    await opened(registry, started);
    assert.deepEqual(caches, [WINDOW_CACHE]);
  });

  test("starts one process per viewer", async () => {
    const { registry, started } = viewers();
    await opened(registry, started, "/data/a.csv");
    await opened(registry, started, "/data/b.parquet");
    assert.equal(started.length, 2);
    assert.equal(registry.live, 2);
  });

  test("leaves nothing running when the file cannot be read, and says why", async () => {
    const { registry, started } = viewers();
    const { pending, engine } = await opening(registry, started);
    engine.fail({
      code: -32003,
      message: "a.csv could not be read: it is not a csv",
      data: { code: UNREADABLE_FILE },
    });
    const failed = await failure(pending);
    assert.equal(failed.code, UNREADABLE_FILE);
    assert.match(failed.message, /it is not a csv/);
    assert.ok(engine.killed);
    assert.equal(registry.live, 0);
  });

  test("asks for a window by start and count, and relays the text", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const asking = viewer.window(200, 200, LENS);
    engine.say('{"jsonrpc":"2.0","id":3,"result":{"start":200,"total":2,"entries":[]}}');
    assert.equal(await asking, '{"start":200,"total":2,"entries":[]}');
    assert.equal(engine.asked[2].method, "viewer/window");
    assert.deepEqual(engine.asked[2].params, {
      start: 200,
      count: 200,
      lens: { sort: [], filter_tree: null },
    });
  });

  test("asks for a window under the sort it is given", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const sort = [{ column: "0", direction: "descending" as const }];
    const asking = viewer.window(0, 200, { ...LENS, sort });
    engine.say('{"jsonrpc":"2.0","id":3,"result":{"start":0,"total":2,"entries":[]}}');
    await asking;
    assert.deepEqual(engine.asked[2].params, {
      start: 0,
      count: 200,
      lens: { sort, filter_tree: null },
    });
  });

  test("locates a row under a sort, and answers its position", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const sort = [{ column: "0", direction: "ascending" as const }];
    const asking = viewer.locate(1, { ...LENS, sort });
    engine.answer({ position: 0 });
    assert.equal(await asking, 0);
    assert.equal(engine.asked[2].method, "viewer/locate");
    assert.deepEqual(engine.asked[2].params, { row: 1, lens: { sort, filter_tree: null } });
  });

  test("asks for the next match from a row's edge, and answers the stop with no side (ADR-0113)", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const asking = viewer.match({ position: 0, side: null, slot: null }, "previous", ["1"], LENS);
    engine.answer({ stop: { position: 4, slot: "1" }, more: true });
    assert.deepEqual(await asking, { stop: { position: 4, side: null, slot: "1" }, more: true });
    assert.equal(engine.asked[2].method, "viewer/match");
    assert.deepEqual(engine.asked[2].params, {
      position: 0,
      slot: null,
      direction: "previous",
      shown: ["1"],
      lens: { sort: [], filter_tree: null },
    });
  });
});

describe("a filter", () => {
  const FILTER: FilterNode = {
    kind: "or",
    of: [
      { kind: "term", text: "new york" },
      { kind: "not", of: { kind: "term", text: "atlanta" } },
    ],
  };

  test("travels in the lens of a window, beside the sort, as its tree", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const asking = viewer.window(0, 200, { ...LENS, filter_tree: FILTER });
    engine.say('{"jsonrpc":"2.0","id":3,"result":{"start":0,"total":1,"entries":[]}}');
    await asking;
    assert.deepEqual(engine.asked[2].params, {
      start: 0,
      count: 200,
      lens: { sort: [], filter_tree: FILTER },
    });
  });

  test("travels in the lens of a locate", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const asking = viewer.locate(4, { ...LENS, filter_tree: FILTER });
    engine.answer({ position: 1 });
    assert.equal(await asking, 1);
    assert.deepEqual(engine.asked[2].params, { row: 4, lens: { sort: [], filter_tree: FILTER } });
  });

  test("is run on its own, and answers how many rows it lets through", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const sort = [{ column: "0", direction: "ascending" as const }];
    const running = viewer.filter({ ...LENS, sort, filter_tree: FILTER });
    engine.answer({ rows: 12 });
    assert.equal(await running, 12);
    assert.equal(engine.asked[2].method, "viewer/filter");
    assert.deepEqual(engine.asked[2].params, { lens: { sort, filter_tree: FILTER } });
  });

  test("a run started over one still running cancels the first by its id", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    void viewer.filter({ ...LENS, filter_tree: FILTER }).catch(() => {});
    void viewer.filter({ ...LENS, filter_tree: { kind: "term", text: "harrow" } });
    const first = engine.asked[2].id;
    assert.deepEqual(engine.asked[3], {
      jsonrpc: "2.0",
      method: "cancel",
      params: { id: first },
    });
    assert.equal(engine.asked[4].method, "viewer/filter");
  });

  test("is asked for as the polars code that runs it", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const asking = viewer.polars({ ...LENS, filter_tree: FILTER });
    engine.answer({ code: "import polars as pl\n" });
    assert.equal(await asking, "import polars as pl\n");
    assert.equal(engine.asked[2].method, "viewer/polars");
    assert.deepEqual(engine.asked[2].params, { lens: { filter_tree: FILTER } });
  });

  test("a column's stats are asked under the filter, for that column alone", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const asking = viewer.stats("2", "left", { ...LENS, filter_tree: FILTER });
    engine.answer({ column: "2", rows: 3 });
    assert.deepEqual(await asking, { column: "2", rows: 3 });
    assert.equal(engine.asked[2].method, "viewer/stats");
    assert.deepEqual(engine.asked[2].params, { column: "2", lens: { filter_tree: FILTER } });
  });

  test("stats asked over stats still counting cancel the first by its id", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    void viewer.stats("0", "left", LENS).catch(() => {});
    void viewer.stats("1", "left", LENS);
    assert.deepEqual(engine.asked[3], {
      jsonrpc: "2.0",
      method: "cancel",
      params: { id: engine.asked[2].id },
    });
    assert.equal(engine.asked[4].method, "viewer/stats");
  });

  test("stats abandoned are cancelled by their id, and a filter run is left running", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    void viewer.filter({ ...LENS, filter_tree: FILTER }).catch(() => {});
    void viewer.stats("0", "left", LENS).catch(() => {});
    viewer.cancel("stats");
    assert.deepEqual(engine.asked[4], {
      jsonrpc: "2.0",
      method: "cancel",
      params: { id: engine.asked[3].id },
    });
    viewer.cancel("stats");
    assert.equal(engine.asked.length, 5);
  });

  test("a copy is asked under the sort and the filter, for the rows and columns given", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const sort = [{ column: "1", direction: "ascending" as const }];
    const rows = [{ sorted: true, first: 0, last: 4 }];
    const asking = viewer.copy({
      lens: { ...LENS, sort, filter_tree: FILTER },
      rows,
      opened: [],
      columns: ["0", "2"],
      sides: ["left"],
      header: true,
    });
    engine.answer({ text: "a\tb\n" });
    assert.equal(await asking, "a\tb\n");
    assert.equal(engine.asked[2].method, "viewer/copy");
    assert.deepEqual(engine.asked[2].params, {
      rows,
      columns: ["0", "2"],
      header: true,
      lens: { sort, filter_tree: FILTER },
    });
  });

  test("the selection figures are asked as a copy is, and answered as its one side's", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const sort = [{ column: "1", direction: "ascending" as const }];
    const rows = [{ sorted: true, first: 0, last: 4 }];
    const asking = viewer.figures({
      lens: { ...LENS, sort, filter_tree: FILTER },
      rows,
      opened: [],
      columns: ["0", "2"],
      sides: ["left"],
    });
    const figures = { count: 2, numbers: 1, sum: 1.5, mean: 1.5, decimals: 1 };
    engine.answer({ figures });
    assert.deepEqual(await asking, { left: figures });
    assert.equal(engine.asked[2].method, "viewer/figures");
    assert.deepEqual(engine.asked[2].params, {
      rows,
      columns: ["0", "2"],
      lens: { sort, filter_tree: FILTER },
    });
  });

  test("a run abandoned is cancelled by its id, and nothing is sent when none is running", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    viewer.cancel("filter");
    assert.equal(engine.asked.length, 2);
    void viewer.filter({ ...LENS, filter_tree: FILTER }).catch(() => {});
    viewer.cancel("filter");
    assert.deepEqual(engine.asked[3].params, { id: engine.asked[2].id });
    viewer.cancel("filter");
    assert.equal(engine.asked.length, 4);
  });
});

describe("the selection figures", () => {
  test("abandoned are cancelled by their id, and nothing is sent when none is counting", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    viewer.cancel("figures");
    assert.equal(engine.asked.length, 2);
    const asked = { lens: LENS, rows: null, opened: [], columns: ["0"], sides: ["left" as const] };
    void viewer.figures(asked).catch(() => {});
    viewer.cancel("figures");
    assert.deepEqual(engine.asked[3].params, { id: engine.asked[2].id });
    viewer.cancel("figures");
    assert.equal(engine.asked.length, 4);
  });
});

describe("reading the file again", () => {
  test("opens under the source it is given", async () => {
    const { registry, started } = viewers();
    const source = { sheet: "Q2", delimiter: null, encoding: null, header_row: 0 };
    const { pending, engine } = await opening(registry, started, "/data/a.xlsx", {}, source);
    engine.answer(VIEWED);
    const viewer = await pending;
    assert.deepEqual(engine.asked[1].params, { path: "/data/a.xlsx", source });
    assert.deepEqual(viewer.source, source);
  });

  test("a refresh asks the same process again, under the same source", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const reading = viewer.read();
    engine.answer(REREAD);
    assert.deepEqual(await reading, REREAD);
    assert.equal(started.length, 1);
    assert.equal(engine.asked[2].method, "viewer/open");
    assert.deepEqual(engine.asked[2].params, { path: "/data/a.csv", source: UNSAID });
    assert.deepEqual(viewer.opened, REREAD);
  });

  test("a read under a new source keeps that source for the next one", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const semicolons = { sheet: null, delimiter: ";", encoding: null, header_row: 0 };
    const reading = viewer.read(semicolons);
    engine.answer(REREAD);
    await reading;
    assert.deepEqual(viewer.source, semicolons);
    const again = viewer.read();
    engine.answer(REREAD);
    await again;
    assert.deepEqual(engine.asked[3].params, { path: "/data/a.csv", source: semicolons });
  });

  test("a read of another file moves the viewer onto it, as a fresh snapshot does", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const reading = viewer.read(UNSAID, "/tmp/snapshot/2.parquet");
    engine.answer(REREAD);
    await reading;
    assert.equal(started.length, 1);
    assert.deepEqual(engine.asked[2].params, { path: "/tmp/snapshot/2.parquet", source: UNSAID });
    assert.equal(viewer.path, "/tmp/snapshot/2.parquet");
  });

  test("a read of another file that fails stays on the one it had", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const reading = viewer.read(UNSAID, "/tmp/snapshot/2.parquet");
    engine.fail({ code: -32003, message: "no file", data: { code: UNREADABLE_FILE } });
    await failure(reading);
    assert.equal(viewer.path, "/data/a.csv");
  });

  test("a read that fails keeps what was open, and the source it was open under", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const reading = viewer.read({ sheet: null, delimiter: ";", encoding: null, header_row: 0 });
    engine.fail({
      code: -32003,
      message: "a.csv could not be read: there is no file",
      data: { code: UNREADABLE_FILE },
    });
    assert.equal((await failure(reading)).code, UNREADABLE_FILE);
    assert.deepEqual(viewer.opened, VIEWED);
    assert.deepEqual(viewer.source, UNSAID);
    assert.equal(engine.killed, false);
  });
});

describe("a viewer's engine memory", () => {
  test("is sampled while the host says so, by a notification", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    viewer.sampling(true);
    viewer.sampling(false);
    assert.deepEqual(engine.asked.slice(2), [
      { jsonrpc: "2.0", method: "sampling", params: { on: true } },
      { jsonrpc: "2.0", method: "sampling", params: { on: false } },
    ]);
  });

  test("is asked for one sample, by a notification", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    viewer.sample();
    assert.deepEqual(engine.asked.slice(2), [{ jsonrpc: "2.0", method: "sample" }]);
  });

  test("is told to each listener as the engine reports it", async () => {
    const { registry, started } = viewers();
    const { viewer, engine } = await opened(registry, started);
    const told: MemoryReport[] = [];
    viewer.onMemory((report) => told.push(report));
    engine.say('{"jsonrpc":"2.0","method":"memory","params":{"bytes":412000000,"peak":412000000}}');
    assert.deepEqual(told, [{ bytes: 412000000, peak: 412000000 }]);
  });

  test("is told while the file is read, from an engine handed over before the open answers", async () => {
    const { registry, started } = viewers();
    const told: MemoryReport[] = [];
    const { engine } = await opening(registry, started, "/data/a.csv", {
      started: (memory) => memory.onMemory((report) => told.push(report)),
    });
    engine.say('{"jsonrpc":"2.0","method":"memory","params":{"bytes":412000000,"peak":412000000}}');
    assert.deepEqual(told, [{ bytes: 412000000, peak: 412000000 }]);
  });
});

describe("cancelling a viewer while it opens", () => {
  test("kills the engine it was waiting on and fails as cancelled", async () => {
    const { registry, started } = viewers();
    const stop = token();
    const { pending, engine } = await opening(registry, started, "/data/a.csv", {
      cancellation: stop.cancellation,
    });
    stop.press();
    engine.die("was stopped by SIGTERM");
    const failed = await failure(pending);
    assert.equal(failed.code, CANCELLED);
    assert.match(failed.message, /a\.csv/);
    assert.ok(engine.killed);
    assert.equal(registry.live, 0);
  });

  test("leaves every other viewer alone", async () => {
    const { registry, started } = viewers();
    const other = await opened(registry, started, "/data/b.csv");
    const stop = token();
    const { pending } = await opening(registry, started, "/data/a.csv", {
      cancellation: stop.cancellation,
    });
    stop.press();
    await failure(pending);
    assert.equal(other.engine.killed, false);
    assert.equal(registry.live, 1);
  });
});

describe("two viewers", () => {
  test("a crash fails only its own viewer, and the other keeps answering", async () => {
    const { registry, started } = viewers();
    const first = await opened(registry, started, "/data/a.csv");
    const second = await opened(registry, started, "/data/b.csv");
    const heard: string[] = [];
    first.viewer.onCrash((reason) => heard.push(`a: ${reason}`));
    second.viewer.onCrash((reason) => heard.push(`b: ${reason}`));

    const asking = first.viewer.window(0, 200, LENS);
    first.engine.die("exited with code 1");
    assert.equal((await failure(asking)).code, INTERNAL);

    const surviving = second.viewer.window(0, 200, LENS);
    second.engine.say('{"jsonrpc":"2.0","id":3,"result":{"start":0,"total":2,"entries":[]}}');
    assert.match(await surviving, /"total":2/);
    assert.deepEqual(heard, ["a: exited with code 1"]);
    assert.equal(registry.live, 1);
  });

  test("closing one stops its process and no other", async () => {
    const { registry, started } = viewers();
    const first = await opened(registry, started, "/data/a.csv");
    const second = await opened(registry, started, "/data/b.csv");
    first.viewer.close();
    assert.ok(first.engine.killed);
    assert.equal(second.engine.killed, false);
    assert.equal(registry.live, 1);
  });

  test("the extension going away stops them all", async () => {
    const { registry, started } = viewers();
    await opened(registry, started, "/data/a.csv");
    await opened(registry, started, "/data/b.csv");
    registry.dispose();
    assert.deepEqual(
      started.map((engine) => engine.killed),
      [true, true],
    );
  });
});

describe("after a crash", () => {
  test("says nothing when it was the user who closed it", async () => {
    const { registry, started } = viewers();
    const { viewer } = await opened(registry, started);
    const heard: string[] = [];
    viewer.onCrash((reason) => heard.push(reason));
    viewer.close();
    assert.deepEqual(heard, []);
  });

  test("a retry is a new process over the same file, under the same source", async () => {
    const { registry, started } = viewers();
    const source = { sheet: "Q2", delimiter: null, encoding: null, header_row: 0 };
    const { pending, engine } = await opening(registry, started, "/data/a.csv", {}, source);
    engine.answer(VIEWED);
    const viewer = await pending;
    engine.die("exited with code 1");

    const retrying = viewer.retry();
    await tick();
    started[1].answer(HANDSHAKE);
    await tick();
    started[1].answer(VIEWED);
    const retried = await retrying;
    assert.equal(retried.path, "/data/a.csv");
    assert.deepEqual(started[1].asked[1].params, { path: "/data/a.csv", source });
    assert.equal(registry.live, 1);
  });
});
