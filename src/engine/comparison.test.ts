/**
 * One comparison, one process, and what happens to a comparison when its
 * process dies.
 *
 * ADR-0011: "One process per comparison, and it dies with the tab... An engine
 * crash is a failed comparison the user can retry, not a broken VS Code
 * session." Both halves of that are what these tests are for, so a second live
 * comparison appears in most of them — a claim about isolation that is only
 * ever tested with one process running is not a claim about isolation.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { MemoryReport } from "./client.ts";
import { CANCELLED, ENVIRONMENT, INTERNAL, UNREADABLE_FILE } from "./errors.ts";
import { Comparisons, engineHost, pairLabel } from "./comparison.ts";
import type { Cancellation, Comparison, ComparisonWatchers, Lens } from "./comparison.ts";
import { onlyWhenTrusted } from "./environment.ts";
import type { Environment, Probe } from "./environment.ts";
import { Viewers } from "./viewer.ts";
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

/** A `Comparisons` over fake processes, and every process it has started. */
function comparisons(over: { environment?: Environment } = {}) {
  const { spawn, started, caches } = fakeSpawn();
  const logged: string[] = [];
  /** How many times an interpreter has been resolved. Not free, so worth counting. */
  const resolved = { count: 0 };
  const registry = new Comparisons({
    environment: async () => {
      resolved.count += 1;
      return over.environment ?? READY;
    },
    spawn,
    engineRoot: "/ext/engine",
    cache: WINDOW_CACHE,
    log: (text) => logged.push(text),
  });
  return { registry, started, logged, resolved, caches };
}

/** Open a pair, answering the handshake and the `open` the way an engine would. */
/** A lens with every part set, so a question can be seen to send it whole. */
const LENS: Lens = {
  statuses: ["changed", "added"],
  stops: ["added"],
  context: 2,
  sort: [{ column: "a", direction: "descending" }],
  filter: [{ column: "b", kind: "minor" }],
  filter_tree: { kind: "term", text: "harrow" },
};

async function opened(registry: Comparisons, started: ReturnType<typeof fakeEngine>[]) {
  const opening = registry.open({ left: "a.csv", right: "b.csv" });
  await tick();
  const engine = started[started.length - 1];
  engine.answer(HANDSHAKE);
  await tick();
  engine.answer({ columns: [], key: { columns: [], origin: "proposed" }, summary: {} });
  return { comparison: await opening, engine };
}

/**
 * Start a pair that has shaken hands and is waiting on `open`.
 *
 * Where `opened` answers both messages and hands back the comparison, this stops
 * one message short: the engine is live, the pair is in flight, and nothing has
 * been answered yet. That is the state a cancel arrives in.
 */
async function opening(
  registry: Comparisons,
  started: ReturnType<typeof fakeEngine>[],
  watchers: ComparisonWatchers,
) {
  const pending = registry.open({ left: "a.csv", right: "b.csv" }, watchers);
  await tick();
  const engine = started[started.length - 1];
  engine.answer(HANDSHAKE);
  await tick();
  return { pending, engine };
}

/** The answer an engine gives to `open`, which stage 1 asks nothing of. */
const OPENED = { columns: [], key: { columns: [], origin: "proposed" }, summary: {} };

describe("opening a comparison", () => {
  test("shakes hands before it names a file", async () => {
    const { registry, started } = comparisons();
    const { engine } = await opened(registry, started);
    assert.deepEqual(
      engine.asked.map((message) => message.method),
      ["initialize", "open"],
    );
  });

  test("opens the pair it was given", async () => {
    const { registry, started } = comparisons();
    const { engine } = await opened(registry, started);
    assert.deepEqual(engine.asked[1].params, { left: "a.csv", right: "b.csv", profile: {} });
  });

  test("keeps what the handshake said the environment resolved to", async () => {
    const { registry, started } = comparisons();
    const { comparison } = await opened(registry, started);
    assert.equal(comparison.versions.polars, "1.9.0");
  });

  test("starts its process on the window's cache, which the viewers share", async () => {
    const { registry, started, caches } = comparisons();
    await opened(registry, started);
    assert.deepEqual(caches, [WINDOW_CACHE]);
  });

  test("starts one process per comparison", async () => {
    const { registry, started } = comparisons();
    await opened(registry, started);
    await opened(registry, started);
    assert.equal(started.length, 2);
    assert.equal(registry.live, 2);
  });

  test("refuses to start when Captain Grid's environment could not be built", async () => {
    const { registry, started } = comparisons({
      environment: { state: "unusable", reason: "no network" },
    });
    const failed = await failure(registry.open({ left: "a.csv", right: "b.csv" }));
    assert.equal(failed.code, ENVIRONMENT);
    assert.match(failed.message, /no network/);
    assert.equal(started.length, 0, "nothing is spawned when there is nothing to spawn");
  });

  test("refuses to start on an environment missing a package, and names it", async () => {
    const { registry } = comparisons({
      environment: { state: "unusable", interpreter: "/env/bin/python", missing: ["polars"] },
    });
    const failed = await failure(registry.open({ left: "a.csv", right: "b.csv" }));
    assert.equal(failed.code, ENVIRONMENT);
    assert.deepEqual(failed.data.packages, ["polars"]);
  });

  test("refuses an engine speaking a protocol it does not speak", async () => {
    const { registry, started } = comparisons();
    const opening = registry.open({ left: "a.csv", right: "b.csv" });
    await tick();
    started[0].answer({ ...HANDSHAKE, protocol: "9.9" });
    const failed = await failure(opening);
    assert.equal(failed.code, INTERNAL);
    assert.match(failed.message, /9\.9/);
    assert.ok(started[0].killed, "an engine we cannot talk to is not left running");
  });

  test("leaves nothing running when the pair cannot be opened", async () => {
    const { registry, started } = comparisons();
    const opening = registry.open({ left: "a.csv", right: "b.csv" });
    await tick();
    started[0].answer(HANDSHAKE);
    await tick();
    started[0].die("exited with code 1");
    await failure(opening);
    assert.equal(registry.live, 0);
  });
});

describe("cancelling a comparison while it opens", () => {
  test("stops the engine it was waiting on", async () => {
    const { registry, started } = comparisons();
    const stop = token();
    const { pending, engine } = await opening(registry, started, {
      cancellation: stop.cancellation,
    });
    stop.press();
    const failed = await failure(pending);
    assert.equal(failed.code, CANCELLED);
    assert.ok(engine.killed, "the process the user stopped waiting for is not left running");
  });

  test("fails as cancelled rather than as the departure it caused", async () => {
    const { registry, started } = comparisons();
    const stop = token();
    const { pending, engine } = await opening(registry, started, {
      cancellation: stop.cancellation,
    });
    stop.press();
    // The kill makes the client report the process gone, which is `internal`.
    // What the caller asked for is what it should be told about.
    engine.die("was stopped by SIGTERM");
    const failed = await failure(pending);
    assert.equal(failed.code, CANCELLED);
    assert.match(failed.message, /a\.csv ↔ b\.csv/);
  });

  test("keeps a diagnosis the engine had already made, cancel or no cancel", async () => {
    const { registry, started } = comparisons();
    const stop = token();
    const { pending, engine } = await opening(registry, started, {
      cancellation: stop.cancellation,
    });
    // The pair was unreadable and the user cancelled in the same breath. The
    // unreadable file is the thing they need told; `cancelled` shows nothing.
    engine.fail({
      code: -32003,
      message: "b.csv is not readable.",
      data: { code: UNREADABLE_FILE },
    });
    stop.press();
    const failed = await failure(pending);
    assert.equal(failed.code, UNREADABLE_FILE);
  });

  test("leaves the registry as it found it, and every other comparison alone", async () => {
    const { registry, started } = comparisons();
    const { engine: other } = await opened(registry, started);
    const stop = token();
    const { pending } = await opening(registry, started, { cancellation: stop.cancellation });
    stop.press();
    await failure(pending);
    assert.equal(registry.live, 1, "the cancelled pair was never registered");
    assert.ok(!other.killed, "one comparison stopping is not two comparisons stopping");
  });

  test("starts no process at all when it is cancelled before one is spawned", async () => {
    const { registry, started } = comparisons();
    const stop = token();
    stop.press();
    const failed = await failure(
      registry.open({ left: "a.csv", right: "b.csv" }, { cancellation: stop.cancellation }),
    );
    assert.equal(failed.code, CANCELLED);
    assert.equal(started.length, 0, "nothing is spawned for a pair nobody is waiting for");
  });

  test("asks nothing of the environment when it is cancelled before it starts", async () => {
    const { registry, resolved } = comparisons();
    const stop = token();
    stop.press();
    await failure(
      registry.open({ left: "a.csv", right: "b.csv" }, { cancellation: stop.cancellation }),
    );
    assert.equal(resolved.count, 0, "resolving the environment runs its interpreter, or builds it");
  });

  test("stops waiting on an environment still being built when it is cancelled", async () => {
    const started: unknown[] = [];
    const registry = new Comparisons({
      // A first build: it answers when it answers, and the cancel must not wait for it.
      environment: () => new Promise<Environment>(() => {}),
      spawn: () => {
        started.push(1);
        return fakeEngine().channels;
      },
      engineRoot: "/ext/engine",
      log: () => {},
    });
    const stop = token();
    const pending = registry.open(
      { left: "a.csv", right: "b.csv" },
      { cancellation: stop.cancellation },
    );
    await tick();
    stop.press();
    const failed = await failure(pending);
    assert.equal(failed.code, CANCELLED);
    assert.equal(started.length, 0);
    assert.equal(stop.listening, 0, "the wait lets go of the cancel it was listening to");
  });

  test("stops an engine that answered while the cancel was on its way", async () => {
    const { registry, started } = comparisons();
    const stop = token();
    const { pending, engine } = await opening(registry, started, {
      cancellation: stop.cancellation,
    });
    engine.answer(OPENED);
    // Cancelled after the answer but before `open` hands the comparison back:
    // nothing opens the tab now, so nothing else would ever close this process.
    stop.press();
    const failed = await failure(pending);
    assert.equal(failed.code, CANCELLED);
    assert.ok(engine.killed, "an engine behind a tab that never opens is still an engine");
    assert.equal(registry.live, 0);
  });

  test("closes a pair cancelled after the answer even if no listener is called", async () => {
    const { registry, started } = comparisons();
    // A `Cancellation` that sets `cancelled` and notifies nobody. The fourth
    // moment has to hold on its own, or this is a process nothing owns.
    let cancelled = false;
    const silent: Cancellation = {
      get cancelled() {
        return cancelled;
      },
      onCancel: () => () => {},
    };
    const { pending, engine } = await opening(registry, started, { cancellation: silent });
    engine.answer(OPENED);
    cancelled = true;
    const failed = await failure(pending);
    assert.equal(failed.code, CANCELLED);
    assert.ok(engine.killed);
    assert.equal(registry.live, 0);
  });

  test("lets go of the token once the pair has opened", async () => {
    const { registry, started } = comparisons();
    const stop = token();
    const { pending, engine } = await opening(registry, started, {
      cancellation: stop.cancellation,
    });
    engine.answer(OPENED);
    await pending;
    assert.equal(stop.listening, 0, "a settled open holds nothing the token can call");
  });

  test("opens exactly as it does without one when the cancel never comes", async () => {
    const { registry, started } = comparisons();
    const stop = token();
    const { pending, engine } = await opening(registry, started, {
      cancellation: stop.cancellation,
    });
    engine.answer(OPENED);
    const comparison = await pending;
    assert.ok(comparison.alive);
    assert.equal(registry.live, 1);
    assert.ok(!engine.killed);
  });

  test("does not carry the token into a retry, whose notification is gone", async () => {
    const { registry, started } = comparisons();
    const stop = token();
    const { pending, engine } = await opening(registry, started, {
      cancellation: stop.cancellation,
    });
    engine.answer(OPENED);
    const comparison = await pending;
    const retried = comparison.retry();
    await tick();
    started[1].answer(HANDSHAKE);
    await tick();
    started[1].answer(OPENED);
    await retried;
    assert.equal(stop.listening, 0, "a retry subscribes nothing to a token nobody can press");
  });
});

describe("reading a pair again", () => {
  test("a refresh is `open` again on the process that is already running", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const reading = comparison.read();
    await tick();
    engine.answer(OPENED);
    await reading;
    assert.equal(started.length, 1, "a refresh spawned a second engine");
    assert.deepEqual(
      engine.asked.map((message) => message.method),
      ["initialize", "open", "open"],
    );
  });

  test("it asks under the same profile the pair was opened with", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const reading = comparison.read();
    await tick();
    engine.answer(OPENED);
    await reading;
    assert.deepEqual(engine.asked[2].params, { left: "a.csv", right: "b.csv", profile: {} });
  });

  test("what comes back replaces what the comparison was showing", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const reading = comparison.read();
    await tick();
    engine.answer({ ...OPENED, summary: { changed: 4 } });
    await reading;
    assert.deepEqual(comparison.opened.summary, { changed: 4 });
  });

  test("its phases go to the notification that asked for it, not the one that opened", async () => {
    const { registry, started } = comparisons();
    const opening: string[] = [];
    const pending = registry.open(
      { left: "a.csv", right: "b.csv" },
      { progress: (report) => opening.push(report.phase) },
    );
    await tick();
    const engine = started[0];
    engine.answer(HANDSHAKE);
    await tick();
    engine.answer(OPENED);
    const comparison = await pending;

    const refreshing: string[] = [];
    const reading = comparison.read((report) => refreshing.push(report.phase));
    await tick();
    engine.say(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "progress",
        params: { id: engine.asked[2].id, phase: "reading-left" },
      }),
    );
    engine.answer(OPENED);
    await reading;
    assert.deepEqual(refreshing, ["reading-left"]);
    assert.deepEqual(opening, [], "the closed notification was reported into");
  });

  test("a read can name another pair, which the comparison is from then on", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const next = { left: "a2.parquet", right: "b2.parquet", names: { left: "a", right: "b" } };
    const reading = comparison.read(undefined, next);
    await tick();
    engine.answer(OPENED);
    await reading;
    assert.deepEqual(engine.asked[2].params, {
      left: "a2.parquet",
      right: "b2.parquet",
      profile: {},
    });
    assert.deepEqual(comparison.paths, next);
  });

  test("a read of another pair that fails leaves the comparison the pair it was", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const reading = comparison.read(undefined, { left: "a2.parquet", right: "b2.parquet" });
    await tick();
    engine.fail({
      code: -32003,
      message: "no",
      data: { code: UNREADABLE_FILE, path: "a2.parquet" },
    });
    await failure(reading);
    assert.deepEqual(comparison.paths, { left: "a.csv", right: "b.csv" });
  });

  test("a side pointed at another file is `open` again with that side's path changed", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const fresh = { rules: { case_only: false }, epsilon: 0 };
    const reading = comparison.read(undefined, { left: "a.csv", right: "c.csv" }, fresh);
    await tick();
    engine.answer(OPENED);
    await reading;
    assert.equal(started.length, 1, "pointing a side elsewhere spawned a second engine");
    assert.deepEqual(engine.asked[2].params, { left: "a.csv", right: "c.csv", profile: fresh });
    assert.deepEqual(comparison.paths, { left: "a.csv", right: "c.csv" });
    // And the new pair is what a refresh reads from then on, under what it opened with.
    const refreshing = comparison.read();
    await tick();
    engine.answer(OPENED);
    await refreshing;
    assert.deepEqual(engine.asked[3].params, { left: "a.csv", right: "c.csv", profile: fresh });
  });

  test("a new file that cannot be read leaves the old pair answering, as it was", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const reading = comparison.read(
      undefined,
      { left: "a.csv", right: "c.csv" },
      { rules: {}, epsilon: 1 },
    );
    await tick();
    engine.fail({
      code: -32003,
      message: "c.csv could not be read",
      data: { code: UNREADABLE_FILE, path: "c.csv" },
    });
    const failed = await failure(reading);
    assert.equal(failed.code, UNREADABLE_FILE);
    assert.equal(comparison.alive, true);
    assert.deepEqual(comparison.paths, { left: "a.csv", right: "b.csv" });
    const refreshing = comparison.read();
    await tick();
    engine.answer(OPENED);
    await refreshing;
    assert.deepEqual(engine.asked[3].params, { left: "a.csv", right: "b.csv", profile: {} });
  });

  test("a read that is cancelled keeps the pair and the profile it was", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const fresh = { rules: {}, epsilon: 1 };
    const reading = comparison.read(undefined, { left: "a.csv", right: "c.csv" }, fresh);
    await tick();
    const id = engine.asked[2].id;
    comparison.cancelRead();
    assert.deepEqual(engine.asked[3], { jsonrpc: "2.0", method: "cancel", params: { id } });
    engine.say(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code: -32006, message: "cancelled", data: { code: CANCELLED } },
      }),
    );
    assert.equal((await failure(reading)).code, CANCELLED);
    assert.deepEqual(comparison.paths, { left: "a.csv", right: "b.csv" });

    const refreshing = comparison.read();
    await tick();
    engine.say(JSON.stringify({ jsonrpc: "2.0", id: engine.asked[4].id, result: OPENED }));
    await refreshing;
    assert.deepEqual(engine.asked[4].params, { left: "a.csv", right: "b.csv", profile: {} });
  });

  test("cancelling a read with none in flight sends nothing", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    comparison.cancelRead();
    assert.equal(engine.asked.length, 2);
  });

  test("a file deleted between the announcement and the press comes back named", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const reading = comparison.read();
    await tick();
    engine.fail({
      code: -32003,
      message: "a.csv could not be read: there is no file at a.csv",
      data: { code: UNREADABLE_FILE, path: "a.csv" },
    });
    const failed = await failure(reading);
    assert.equal(failed.code, UNREADABLE_FILE);
    assert.equal(comparison.alive, true, "a failed re-read took the engine with it");
  });
});

describe("applying a profile", () => {
  /** A profile as the view sends one: roles, rules, epsilon, and whose the key is. */
  const PROFILE = {
    key: ["id"],
    ignored: ["note"],
    rules: { case_only: true },
    epsilon: 0,
    spine: "left",
    origin: "chosen" as const,
    left: { sheet: null, delimiter: null, encoding: null },
    right: { sheet: null, delimiter: null, encoding: null },
  };

  test("is `profile` on the process that is already running, not `open`", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const applying = comparison.apply(PROFILE);
    await tick();
    engine.answer({ ...OPENED, profile: PROFILE });
    await applying;
    assert.equal(started.length, 1);
    assert.deepEqual(engine.asked[2], {
      jsonrpc: "2.0",
      id: engine.asked[2].id,
      method: "profile",
      params: { profile: PROFILE },
    });
  });

  test("what comes back replaces what the comparison was showing", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const applying = comparison.apply(PROFILE);
    await tick();
    engine.answer({ ...OPENED, summary: { changed: 9 }, profile: PROFILE });
    await applying;
    assert.deepEqual(comparison.opened.summary, { changed: 9 });
  });

  test("a refresh after it reads under the profile that was applied", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const applying = comparison.apply(PROFILE);
    await tick();
    engine.answer({ ...OPENED, profile: PROFILE });
    await applying;
    const reading = comparison.read();
    await tick();
    engine.answer(OPENED);
    await reading;
    assert.deepEqual(engine.asked[3].params, { left: "a.csv", right: "b.csv", profile: PROFILE });
  });

  test("a pair opens under the profile it was last applied with", async () => {
    const { registry, started } = comparisons();
    const pending = registry.open({ left: "a.csv", right: "b.csv" }, {}, PROFILE);
    await tick();
    started[0].answer(HANDSHAKE);
    await tick();
    started[0].answer(OPENED);
    await pending;
    assert.deepEqual(started[0].asked[1].params, {
      left: "a.csv",
      right: "b.csv",
      profile: PROFILE,
    });
  });

  test("an apply that is cancelled keeps the profile the comparison was showing", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const applying = comparison.apply(PROFILE);
    await tick();
    const id = engine.asked[2].id;
    assert.equal(comparison.applying, true);
    comparison.cancelApply();
    assert.deepEqual(engine.asked[3], { jsonrpc: "2.0", method: "cancel", params: { id } });
    engine.say(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code: -32006, message: "cancelled", data: { code: CANCELLED } },
      }),
    );
    assert.equal((await failure(applying)).code, CANCELLED);
    assert.equal(comparison.applying, false);

    const reading = comparison.read();
    await tick();
    engine.say(JSON.stringify({ jsonrpc: "2.0", id: engine.asked[4].id, result: OPENED }));
    await reading;
    assert.deepEqual(engine.asked[4].params, { left: "a.csv", right: "b.csv", profile: {} });
  });

  test("applying again cancels the recomputation in flight, by its request id", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const first = comparison.apply(PROFILE);
    void first.catch(() => undefined);
    await tick();
    const second = comparison.apply({ ...PROFILE, key: [] });
    await tick();
    assert.deepEqual(
      engine.asked.slice(2).map((message) => [message.method, message.params]),
      [
        ["profile", { profile: PROFILE }],
        ["cancel", { id: engine.asked[2].id }],
        ["profile", { profile: { ...PROFILE, key: [] } }],
      ],
    );
    engine.say(JSON.stringify({ jsonrpc: "2.0", id: engine.asked[4].id, result: OPENED }));
    await second;
    assert.equal(comparison.applying, false, "the first one's answer is still owed");
  });

  test("cancelling with nothing in flight sends nothing", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    comparison.cancelApply();
    assert.equal(engine.asked.length, 2);
  });
});

describe("exchanging the sides", () => {
  const PROFILE = {
    key: ["id"],
    ignored: [],
    rules: { case_only: true },
    epsilon: 0,
    spine: "left",
    origin: "chosen" as const,
    left: { sheet: "A", delimiter: null, encoding: null, header_row: 0 },
    right: { sheet: "B", delimiter: null, encoding: null, header_row: 0 },
  };
  const EXCHANGED = { ...PROFILE, left: PROFILE.right, right: PROFILE.left };

  test("is `exchange` on the process that is already running, and names no file", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const exchanging = comparison.exchange();
    await tick();
    assert.equal(comparison.applying, true, "it is a recomputation, as an apply is");
    engine.answer({ ...OPENED, profile: EXCHANGED });
    await exchanging;
    assert.equal(started.length, 1);
    assert.equal(engine.asked[2].method, "exchange");
    assert.deepEqual(engine.asked[2].params, {});
    assert.equal(comparison.applying, false);
  });

  test("once it lands, the pair is the other way round, names and all", async () => {
    const { registry, started } = comparisons();
    const pending = registry.open({
      left: "/t/a",
      right: "/t/b",
      names: { left: "x @ 1", right: "y @ 2" },
    });
    await tick();
    started[0].answer(HANDSHAKE);
    await tick();
    started[0].answer(OPENED);
    const comparison = await pending;
    const exchanging = comparison.exchange();
    await tick();
    started[0].answer({ ...OPENED, profile: EXCHANGED });
    await exchanging;
    assert.deepEqual(comparison.paths, {
      left: "/t/b",
      right: "/t/a",
      names: { left: "y @ 2", right: "x @ 1" },
    });
  });

  test("a refresh after it reads the pair the other way, each source with its file", async () => {
    const { registry, started } = comparisons();
    const pending = registry.open({ left: "a.csv", right: "b.csv" }, {}, PROFILE);
    await tick();
    started[0].answer(HANDSHAKE);
    await tick();
    started[0].answer({ ...OPENED, profile: PROFILE });
    const comparison = await pending;
    const exchanging = comparison.exchange();
    await tick();
    started[0].answer({ ...OPENED, profile: EXCHANGED });
    await exchanging;
    const reading = comparison.read();
    await tick();
    started[0].answer(OPENED);
    await reading;
    assert.deepEqual(started[0].asked[3].params, {
      left: "b.csv",
      right: "a.csv",
      profile: EXCHANGED,
    });
  });

  test("a refresh after it keeps a proposed key, rather than proposing one afresh", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const proposed = { ...EXCHANGED, origin: "proposed" as const };
    const exchanging = comparison.exchange();
    await tick();
    engine.answer({ ...OPENED, profile: proposed });
    await exchanging;
    const reading = comparison.read();
    await tick();
    engine.answer(OPENED);
    await reading;
    assert.deepEqual(engine.asked[3].params, { left: "b.csv", right: "a.csv", profile: proposed });
  });

  test("a cancelled exchange leaves the pair as it was", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const exchanging = comparison.exchange();
    await tick();
    const id = engine.asked[2].id;
    comparison.cancelApply();
    assert.deepEqual(engine.asked[3], { jsonrpc: "2.0", method: "cancel", params: { id } });
    engine.say(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code: -32006, message: "cancelled", data: { code: CANCELLED } },
      }),
    );
    assert.equal((await failure(exchanging)).code, CANCELLED);
    assert.deepEqual(comparison.paths, { left: "a.csv", right: "b.csv" });
  });
});

describe("saying when it is busy", () => {
  /** What `reading` and `applying` were each time the comparison said it changed. */
  function watched(comparison: Pick<Comparison, "reading" | "applying" | "onBusy">) {
    const said: string[] = [];
    comparison.onBusy(() =>
      said.push(
        `${comparison.reading ? "reading" : ""}${comparison.applying ? "applying" : ""}` || "idle",
      ),
    );
    return said;
  }

  test("a read, an apply and an exchange each say when they start and when they end", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const said = watched(comparison);

    const reading = comparison.read();
    await tick();
    engine.answer(OPENED);
    await reading;
    const applying = comparison.apply({});
    await tick();
    engine.answer(OPENED);
    await applying;
    const exchanging = comparison.exchange();
    await tick();
    engine.answer(OPENED);
    await exchanging;

    assert.deepEqual(said, ["reading", "idle", "applying", "idle", "applying", "idle"]);
  });

  test("a cancel says so at once, before the engine answers", async () => {
    const { registry, started } = comparisons();
    const { comparison } = await opened(registry, started);
    const said = watched(comparison);
    void comparison.exchange().catch(() => undefined);
    await tick();
    comparison.cancelApply();
    void comparison.read().catch(() => undefined);
    await tick();
    comparison.cancelRead();
    assert.deepEqual(said, ["applying", "idle", "reading", "idle"]);
  });
});

describe("closing a comparison", () => {
  test("stops the process it started", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    comparison.close();
    assert.ok(engine.killed);
    assert.equal(registry.live, 0);
  });

  test("stops every process when the extension goes away", async () => {
    const { registry, started } = comparisons();
    await opened(registry, started);
    await opened(registry, started);
    registry.dispose();
    assert.deepEqual(
      started.map((engine) => engine.killed),
      [true, true],
    );
  });

  test("closing twice is not an error", async () => {
    const { registry, started } = comparisons();
    const { comparison } = await opened(registry, started);
    comparison.close();
    comparison.close();
    assert.equal(registry.live, 0);
  });
});

describe("when an engine crashes", () => {
  test("fails that comparison and leaves the other one answering", async () => {
    const { registry, started } = comparisons();
    const first = await opened(registry, started);
    const second = await opened(registry, started);

    const asking = first.comparison.window(0, 100, LENS);
    first.engine.die("exited with code 1");
    assert.equal((await failure(asking)).code, INTERNAL);

    const surviving = second.comparison.seek(0, "next", LENS);
    second.engine.answer({ position: 42 });
    assert.equal(await surviving, 42);
    assert.equal(registry.live, 1, "only the crashed comparison is gone");
  });

  test("tells whoever is watching, naming how the process ended", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const heard: string[] = [];
    comparison.onCrash((reason) => heard.push(reason));
    engine.die("was stopped by SIGKILL");
    assert.deepEqual(heard, ["was stopped by SIGKILL"]);
  });

  test("says nothing about a crash when the user closed it", async () => {
    const { registry, started } = comparisons();
    const { comparison } = await opened(registry, started);
    const heard: string[] = [];
    comparison.onCrash((reason) => heard.push(reason));
    comparison.close();
    assert.deepEqual(heard, [], "a comparison the user closed did not crash");
  });

  test("can be retried, which is a new process over the same pair", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    engine.die("exited with code 1");

    const retrying = comparison.retry();
    await tick();
    started[1].answer(HANDSHAKE);
    await tick();
    started[1].answer({ columns: [], key: { columns: [], origin: "proposed" }, summary: {} });
    const retried = await retrying;
    assert.deepEqual(retried.paths, { left: "a.csv", right: "b.csv" });
    assert.equal(registry.live, 1);
  });
});

describe("a relayed answer", () => {
  /**
   * The window path, which the host routes and never reads (ADR-0011).
   *
   * What makes that testable at this layer is that a relayed answer arrives as
   * the text the engine wrote: an object here would mean the host had parsed
   * one, whatever the comment above it said.
   */
  test("comes back as the text the engine wrote, not as an object", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.window(0, 2, LENS);
    await tick();
    engine.say(
      `{"jsonrpc":"2.0","id":${engine.next()},"result":{"start":0,"entries":[{"l:a":"1"}]}}`,
    );
    assert.equal(await asking, '{"start":0,"entries":[{"l:a":"1"}]}');
  });

  test("survives the spacing Python's own encoder writes", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.window(0, 2, LENS);
    await tick();
    engine.say(`{"jsonrpc": "2.0", "id": ${engine.next()}, "result": {"start": 0}}`);
    assert.equal(await asking, '{"start": 0}');
  });

  test("is still a string when the envelope is written in another order", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.window(0, 2, LENS);
    await tick();
    engine.say(`{"result":{"start":7},"id":${engine.next()},"jsonrpc":"2.0"}`);
    assert.equal(await asking, '{"start":7}');
  });

  test("fails as the failure it is rather than as a string", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.window(0, 2, LENS);
    await tick();
    engine.say(
      `{"jsonrpc":"2.0","id":${engine.next()},"error":{"code":-32603,"message":"no comparison",` +
        `"data":{"code":"internal"}}}`,
    );
    assert.equal((await failure(asking)).code, INTERNAL);
  });

  test("is asked by start and count under the whole lens", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.window(40, 2, LENS);
    await tick();
    engine.say(`{"jsonrpc":"2.0","id":${engine.next()},"result":{"start":40}}`);
    await asking;
    assert.equal(engine.asked[2].method, "window");
    assert.deepEqual(engine.asked[2].params, { start: 40, count: 2, lens: LENS });
  });
});

describe("a grid question", () => {
  test("locate answers the position, parsed, so only windows are relayed", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.locate(4, LENS);
    await tick();
    engine.answer({ position: 2 });
    assert.equal(await asking, 2);
    assert.equal(engine.asked[2].method, "locate");
    assert.deepEqual(engine.asked[2].params, { alignment_index: 4, lens: LENS });
  });

  test("a copy answers the text, asked with every part of the copy", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const rows = [{ sorted: false, first: 2, last: 5 }];
    const asking = comparison.copy({
      lens: LENS,
      rows,
      opened: [[3, 4]],
      columns: ["a", "b"],
      sides: ["left", "right"],
      header: false,
    });
    await tick();
    engine.answer({ text: "1\t2\n" });
    assert.equal(await asking, "1\t2\n");
    assert.equal(engine.asked[2].method, "copy");
    assert.deepEqual(engine.asked[2].params, {
      lens: LENS,
      rows,
      opened: [[3, 4]],
      columns: ["a", "b"],
      sides: ["left", "right"],
      header: false,
    });
  });

  test("the selection figures are asked as a copy is, less the header, for each side", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const rows = [{ sorted: false, first: 2, last: 5 }];
    const asking = comparison.figures({
      lens: LENS,
      rows,
      opened: [[3, 4]],
      columns: ["a"],
      sides: ["right"],
    });
    await tick();
    const right = { count: 4, numbers: 4, sum: "10", mean: 2.5, decimals: 0 };
    engine.answer({ figures: { right } });
    assert.deepEqual(await asking, { right });
    assert.equal(engine.asked[2].method, "figures");
    assert.deepEqual(engine.asked[2].params, {
      lens: LENS,
      rows,
      opened: [[3, 4]],
      columns: ["a"],
      sides: ["right"],
    });
  });

  test("the map is asked by its bucket count alone", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const drawn = {
      buckets: 1,
      rows: 3,
      first: [0],
      last: [2],
      changed: [1],
      added: [1],
      removed: [0],
    };
    const asking = comparison.map(1);
    await tick();
    engine.answer(drawn);
    assert.deepEqual(await asking, drawn);
    assert.equal(engine.asked[2].method, "map");
    assert.deepEqual(engine.asked[2].params, { buckets: 1 });
  });

  test("a seek answers the position, or nothing at the last difference", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.seek(7, "previous", LENS);
    await tick();
    engine.answer({ position: null });
    assert.equal(await asking, null);
    assert.equal(engine.asked[2].method, "seek");
    assert.deepEqual(engine.asked[2].params, { position: 7, direction: "previous", lens: LENS });
  });

  test("a match step answers the next stop and whether one more follows (ADR-0113)", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const from = { position: 7, side: "right" as const, slot: "2" };
    const asking = comparison.match(from, "next", ["0", "2"], LENS);
    await tick();
    const stop = { position: 9, side: "left", slot: "0" };
    engine.answer({ stop, more: false });
    assert.deepEqual(await asking, { stop, more: false });
    assert.equal(engine.asked[2].method, "match");
    assert.deepEqual(engine.asked[2].params, {
      position: 7,
      side: "right",
      slot: "2",
      direction: "next",
      shown: ["0", "2"],
      lens: LENS,
    });
  });

  test("a tally answers the differences before a position and of them all", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.tally(7, LENS);
    await tick();
    engine.answer({ before: 3, of: 9 });
    assert.deepEqual(await asking, { before: 3, of: 9 });
    assert.equal(engine.asked[2].method, "tally");
    assert.deepEqual(engine.asked[2].params, { position: 7, lens: LENS });
  });
});

describe("a filter run", () => {
  test("answers what each file could not be asked, and the columns it held in", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.filter(LENS);
    await tick();
    engine.answer({ left_out: { left: [], right: [] }, holding: ["a"] });
    assert.deepEqual(await asking, { left_out: { left: [], right: [] }, holding: ["a"] });
    assert.equal(engine.asked[2].method, "filter");
    assert.deepEqual(engine.asked[2].params, { lens: LENS });
  });

  test("a run started over one still running cancels the first by its id", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    void comparison.filter(LENS).catch(() => {});
    void comparison.filter(LENS).catch(() => {});
    assert.deepEqual(engine.asked[3], {
      jsonrpc: "2.0",
      method: "cancel",
      params: { id: engine.asked[2].id },
    });
    assert.equal(engine.asked[4].method, "filter");
  });

  test("a run abandoned is cancelled by its id, and nothing is sent when none is running", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    comparison.cancel("filter");
    assert.equal(engine.asked.length, 2);
    void comparison.filter(LENS).catch(() => {});
    comparison.cancel("stats");
    assert.equal(engine.asked.length, 3, "no stats pass is running to cancel");
    comparison.cancel("filter");
    assert.deepEqual(engine.asked[3].params, { id: engine.asked[2].id });
    comparison.cancel("filter");
    assert.equal(engine.asked.length, 4);
  });
});

describe("a column's stats", () => {
  const FILTER = { kind: "term", text: "bob" } as const;

  test("are asked of one side, under the filter alone", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.stats("2", "right", { ...LENS, filter_tree: FILTER });
    engine.answer({ column: "2", rows: 3 });
    assert.deepEqual(await asking, { column: "2", rows: 3 });
    assert.equal(engine.asked[2].method, "stats");
    assert.deepEqual(engine.asked[2].params, {
      column: "2",
      side: "right",
      lens: { filter_tree: FILTER },
    });
  });

  test("asked over stats still counting cancel the first by its id", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    void comparison.stats("0", "left", LENS).catch(() => {});
    void comparison.stats("0", "right", LENS);
    assert.deepEqual(engine.asked[3], {
      jsonrpc: "2.0",
      method: "cancel",
      params: { id: engine.asked[2].id },
    });
    assert.equal(engine.asked[4].method, "stats");
  });

  test("abandoned are cancelled by their id, and a filter run is left running", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    void comparison.filter(LENS).catch(() => {});
    void comparison.stats("0", "left", LENS).catch(() => {});
    comparison.cancel("stats");
    assert.deepEqual(engine.asked[4], {
      jsonrpc: "2.0",
      method: "cancel",
      params: { id: engine.asked[3].id },
    });
    comparison.cancel("stats");
    assert.equal(engine.asked.length, 5);
  });
});

describe("the selection figures", () => {
  const ASKED = { lens: LENS, rows: null, opened: [], columns: ["a"] };

  test("of both sides, asked one side at a time, are cancelled together, each by its id", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    void comparison.figures({ ...ASKED, sides: ["left"] }).catch(() => {});
    void comparison.figures({ ...ASKED, sides: ["right"] }).catch(() => {});
    assert.deepEqual(
      engine.asked.slice(2).map((message) => message.method),
      ["figures", "figures"],
      "a side's count does not cancel the other side's",
    );
    comparison.cancel("figures");
    assert.deepEqual(
      engine.asked.slice(4).map((message) => [message.method, message.params]),
      [
        ["cancel", { id: engine.asked[2].id }],
        ["cancel", { id: engine.asked[3].id }],
      ],
    );
    comparison.cancel("figures");
    assert.equal(engine.asked.length, 6);
  });

  test("answered are not cancelled", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const asking = comparison.figures({ ...ASKED, sides: ["left"] });
    await tick();
    engine.answer({
      figures: { left: { count: 1, numbers: 0, sum: null, mean: null, decimals: 0 } },
    });
    await asking;
    comparison.cancel("figures");
    assert.equal(engine.asked.length, 3);
  });
});

describe("a comparison's engine memory", () => {
  test("is sampled while the host says so, by a notification", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    comparison.sampling(true);
    comparison.sampling(false);
    assert.deepEqual(engine.asked.slice(2), [
      { jsonrpc: "2.0", method: "sampling", params: { on: true } },
      { jsonrpc: "2.0", method: "sampling", params: { on: false } },
    ]);
  });

  test("is asked for one sample, by a notification", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    comparison.sample();
    assert.deepEqual(engine.asked.slice(2), [{ jsonrpc: "2.0", method: "sample" }]);
  });

  test("is told to each listener as the engine reports it", async () => {
    const { registry, started } = comparisons();
    const { comparison, engine } = await opened(registry, started);
    const told: MemoryReport[] = [];
    comparison.onMemory((report) => told.push(report));
    engine.say('{"jsonrpc":"2.0","method":"memory","params":{"bytes":412000000,"peak":412000000}}');
    assert.deepEqual(told, [{ bytes: 412000000, peak: 412000000 }]);
  });

  test("is told while the pair still opens, from an engine handed over before the open answers", async () => {
    const { registry, started } = comparisons();
    const told: MemoryReport[] = [];
    const { engine } = await opening(registry, started, {
      started: (memory) => memory.onMemory((report) => told.push(report)),
    });
    engine.say('{"jsonrpc":"2.0","method":"memory","params":{"bytes":412000000,"peak":412000000}}');
    assert.deepEqual(told, [{ bytes: 412000000, peak: 412000000 }]);
  });
});

describe("the engine's own output", () => {
  test("goes to the log, naming which comparison wrote it", async () => {
    const { registry, started, logged } = comparisons();
    const { engine } = await opened(registry, started);
    // The open wrote its own line, with its duration, before this.
    const before = logged.length;
    engine.log("captain-grid-engine: open: MemoryError()\n");
    assert.equal(logged.length, before + 1);
    assert.match(logged[before], /MemoryError/);
    assert.match(logged[before], /a\.csv/, "a log with two engines in it says which one spoke");
  });
});

describe("the engine host", () => {
  const probe: Probe = {
    version: { major: 3, minor: 14, micro: 7 },
    missing: [],
    packages: { polars: "1.44.2", fastexcel: "0.21.0" },
  };

  test("says in the log which Python and which polars it runs on, once while that holds", async () => {
    const logged: string[] = [];
    let interpreter = "/storage/environment/bin/python";
    const host = engineHost(
      {
        activeInterpreter: async () => interpreter,
        repair: async () => interpreter,
        probe: async () => probe,
      },
      () => fakeEngine().channels,
      "/ext/engine",
      WINDOW_CACHE,
      (text) => logged.push(text),
    );
    await host.environment();
    await host.environment();
    assert.deepEqual(logged, [
      "Captain Grid is using Python 3.14.7 with polars 1.44.2 and fastexcel 0.21.0, at /storage/environment/bin/python.",
    ]);
    interpreter = "/elsewhere/bin/python";
    await host.environment();
    assert.equal(logged.length, 2);
  });
});

describe("a folder that is not trusted", () => {
  const probe: Probe = {
    version: { major: 3, minor: 14, micro: 7 },
    missing: [],
    packages: { polars: "1.44.2" },
  };

  /** A host over fake processes whose environment source is gated by `trusted`, and what it did. */
  function gated(trusted: boolean) {
    const { spawn, started } = fakeSpawn();
    const asked = { interpreter: 0, probe: 0 };
    const host = engineHost(
      {
        activeInterpreter: onlyWhenTrusted(
          () => trusted,
          async () => {
            asked.interpreter += 1;
            return "/env/bin/python";
          },
        ),
        repair: async () => "/env/bin/python",
        probe: async () => {
          asked.probe += 1;
          return probe;
        },
      },
      spawn,
      "/ext/engine",
      WINDOW_CACHE,
      () => {},
    );
    return { host, started, asked };
  }

  test("fails a comparison at once with untrusted_folder, and starts nothing", async () => {
    const { host, started, asked } = gated(false);
    const refused = await failure(new Comparisons(host).open({ left: "a.csv", right: "b.csv" }));
    assert.equal(refused.code, "untrusted_folder");
    assert.equal(
      refused.message,
      "This folder is not trusted. Ask the user to trust it (Manage Workspace Trust), then try again.",
    );
    assert.equal(started.length, 0);
    assert.deepEqual(asked, { interpreter: 0, probe: 0 });
  });

  test("fails a viewer the same way, and starts nothing", async () => {
    const { host, started, asked } = gated(false);
    const refused = await failure(new Viewers(host).open("/data/a.csv"));
    assert.equal(refused.code, "untrusted_folder");
    assert.equal(started.length, 0);
    assert.deepEqual(asked, { interpreter: 0, probe: 0 });
  });

  test("a trusted folder opens a comparison as before", async () => {
    const { host, started } = gated(true);
    const { engine } = await opened(new Comparisons(host), started);
    assert.deepEqual(
      engine.asked.map((message) => message.method),
      ["initialize", "open"],
    );
  });

  test("a trusted folder opens a viewer as before", async () => {
    const { host, started } = gated(true);
    const pending = new Viewers(host).open("/data/a.csv");
    await tick();
    const [engine] = started;
    engine.answer(HANDSHAKE);
    await tick();
    assert.deepEqual(
      engine.asked.map((message) => message.method),
      ["initialize", "viewer/open"],
    );
    engine.answer({
      columns: [],
      rows: 0,
      file: {},
    });
    await pending;
  });
});

describe("a pair's label", () => {
  test("is the two file names", () => {
    assert.equal(
      pairLabel({ left: "/a/orders.csv", right: "/b/orders.xlsx" }),
      "orders.csv ↔ orders.xlsx",
    );
  });

  test("is the names a pair is given in place of its files', which say nothing", () => {
    assert.equal(
      pairLabel({
        left: "/tmp/captain-grid-snapshot-x/1.parquet",
        right: "/tmp/captain-grid-snapshot-x/2.parquet",
        names: { left: "df · run.py:10", right: "lf · run.py:14" },
      }),
      "df · run.py:10 ↔ lf · run.py:14",
    );
  });
});
