/**
 * The extension host's half of ADR-0018's wire, held to the same four things
 * the engine's own protocol tests hold its half to.
 *
 * Framing, ids matched to responses, the error envelope and what happens when
 * the process goes away are all this layer can be wrong about. What a window
 * contains is the engine's, and asserting it here would buy a slower copy of a
 * test that already exists.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { INTERNAL, SHEET_NOT_FOUND, UNREADABLE_FILE, EngineError } from "./errors.ts";
import { EngineClient, phaseLabel } from "./client.ts";
import type { EngineChannels, MemoryReport, Progress } from "./client.ts";

/** A process that is really two arrays and a switch. */
function fakeChannels() {
  const written: string[] = [];
  const listeners: {
    stdout: Array<(chunk: string) => void>;
    stderr: Array<(chunk: string) => void>;
    exit: Array<(reason: string) => void>;
  } = { stdout: [], stderr: [], exit: [] };
  let killed = false;
  const channels: EngineChannels = {
    write: (chunk) => written.push(chunk),
    onStdout: (listener) => listeners.stdout.push(listener),
    onStderr: (listener) => listeners.stderr.push(listener),
    onExit: (listener) => listeners.exit.push(listener),
    kill: () => {
      killed = true;
    },
  };
  return {
    channels,
    written,
    get killed() {
      return killed;
    },
    stdout: (chunk: string) => listeners.stdout.forEach((listener) => listener(chunk)),
    stderr: (chunk: string) => listeners.stderr.forEach((listener) => listener(chunk)),
    exit: (reason: string) => listeners.exit.forEach((listener) => listener(reason)),
  };
}

/** A client, the log it has written, and the progress and the engine memory it has seen. */
function connected() {
  const process = fakeChannels();
  const logged: string[] = [];
  const progressed: Progress[] = [];
  const reported: MemoryReport[] = [];
  const client = new EngineClient(process.channels, {
    log: (text) => logged.push(text),
    progress: (report) => progressed.push(report),
    memory: (report) => reported.push(report),
  });
  // Not spread: `killed` is a getter, and spreading it would freeze it at the
  // value it had before anything happened.
  return Object.assign(process, { client, logged, progressed, reported });
}

/** What the client sent, as the objects it sent rather than as text. */
function sent(written: string[]): Array<Record<string, unknown>> {
  return written.map((line) => {
    assert.ok(line.endsWith("\n"), "every message is one line, newline-terminated");
    return JSON.parse(line);
  });
}

/** A promise that has settled, or the fact that it has not. */
async function settled<T>(
  promise: Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: unknown } | undefined> {
  const pending = Symbol("pending");
  const raced = await Promise.race([
    promise.then(
      (value) => ({ ok: true as const, value }),
      (error) => ({ ok: false as const, error }),
    ),
    new Promise<typeof pending>((resolve) => setImmediate(() => resolve(pending))),
  ]);
  return raced === pending ? undefined : raced;
}

describe("EngineClient framing", () => {
  test("sends one newline-terminated JSON-RPC line per request", async () => {
    const engine = connected();
    void engine.client.request("window", { start: 0, count: 100 });
    assert.deepEqual(sent(engine.written), [
      { jsonrpc: "2.0", id: 1, method: "window", params: { start: 0, count: 100 } },
    ]);
  });

  test("says which id a request went out under, so it can be cancelled by it", () => {
    const engine = connected();
    void engine.client.request("initialize");
    const started = engine.client.start("profile", { profile: {} });
    void started.answer.catch(() => undefined);
    assert.equal(started.id, 2);
    assert.equal(sent(engine.written)[1].id, 2);
  });

  test("sends a notification with no id, and waits on no answer to it", async () => {
    const engine = connected();
    engine.client.notify("cancel", { id: 7 });
    assert.deepEqual(sent(engine.written), [
      { jsonrpc: "2.0", method: "cancel", params: { id: 7 } },
    ]);
  });

  test("sends nothing to a process that has gone", () => {
    const engine = connected();
    engine.client.dispose();
    engine.client.notify("cancel", { id: 1 });
    assert.deepEqual(engine.written, []);
  });

  test("gives every request its own id", () => {
    const engine = connected();
    void engine.client.request("initialize");
    void engine.client.request("window");
    assert.deepEqual(
      sent(engine.written).map((message) => message.id),
      [1, 2],
    );
  });

  test("reads a response that arrives split across chunks", async () => {
    const engine = connected();
    const answer = engine.client.request<{ protocol: string }>("initialize");
    engine.stdout('{"jsonrpc":"2.0","id":1,"resu');
    assert.equal(await settled(answer), undefined, "half a line is not a message");
    engine.stdout('lt":{"protocol":"0.1"}}\n');
    assert.deepEqual(await answer, { protocol: "0.1" });
  });

  test("reads two responses that arrive in one chunk", async () => {
    const engine = connected();
    const first = engine.client.request<number>("seek");
    const second = engine.client.request<number>("seek");
    engine.stdout('{"jsonrpc":"2.0","id":1,"result":10}\n{"jsonrpc":"2.0","id":2,"result":20}\n');
    assert.deepEqual([await first, await second], [10, 20]);
  });

  test("answers each request from its own id, whatever order they come back in", async () => {
    const engine = connected();
    const first = engine.client.request<string>("window");
    const second = engine.client.request<string>("window");
    engine.stdout('{"jsonrpc":"2.0","id":2,"result":"second"}\n');
    engine.stdout('{"jsonrpc":"2.0","id":1,"result":"first"}\n');
    assert.deepEqual([await first, await second], ["first", "second"]);
  });

  test("logs a stdout line that is not a message rather than dying on it", async () => {
    const engine = connected();
    const answer = engine.client.request("initialize");
    engine.stdout("Traceback (most recent call last):\n");
    engine.stdout('{"jsonrpc":"2.0","id":1,"result":null}\n');
    assert.equal(await answer, null);
    assert.ok(engine.logged.some((line) => line.includes("Traceback")));
  });
});

describe("EngineClient error envelope", () => {
  test("rejects with the domain code the engine put in data, not the numeric one", async () => {
    const engine = connected();
    const answer = engine.client.request("open");
    engine.stdout(
      '{"jsonrpc":"2.0","id":1,"error":{"code":-32003,"message":"cannot read a.csv",' +
        '"data":{"code":"unreadable_file","path":"a.csv"}}}\n',
    );
    const failure = await answer.then(
      () => undefined,
      (error: unknown) => error,
    );
    assert.ok(failure instanceof EngineError);
    assert.equal(failure.code, UNREADABLE_FILE);
    assert.equal(failure.message, "cannot read a.csv");
    assert.equal(failure.data.path, "a.csv");
  });

  test("keeps the machine-readable half a front end acts on", async () => {
    const engine = connected();
    const answer = engine.client.request("open");
    engine.stdout(
      '{"jsonrpc":"2.0","id":1,"error":{"code":-32005,"message":"no Totals",' +
        '"data":{"code":"sheet_not_found","sheets":["Summary","Detail"]}}}\n',
    );
    const failure = (await answer.catch((error) => error)) as EngineError;
    assert.equal(failure.code, SHEET_NOT_FOUND);
    assert.deepEqual(failure.data.sheets, ["Summary", "Detail"]);
  });

  test("calls an error with no domain code internal rather than inventing one", async () => {
    const engine = connected();
    const answer = engine.client.request("open");
    engine.stdout('{"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"no method"}}\n');
    const failure = (await answer.catch((error) => error)) as EngineError;
    assert.equal(failure.code, INTERNAL);
    assert.equal(failure.message, "no method");
  });
});

describe("EngineClient notifications", () => {
  test("hands a progress notification to the watcher without answering anything", async () => {
    const engine = connected();
    const answer = engine.client.request("open");
    engine.stdout(
      '{"jsonrpc":"2.0","method":"progress","params":{"id":1,"phase":"reading-left"}}\n',
    );
    assert.deepEqual(engine.progressed, [{ id: 1, phase: "reading-left" }]);
    assert.equal(await settled(answer), undefined, "progress is not an answer");
  });

  test("carries a fraction when the phase has one", () => {
    const engine = connected();
    engine.stdout(
      '{"jsonrpc":"2.0","method":"progress","params":{"id":1,"phase":"aligning","fraction":0.5}}\n',
    );
    assert.deepEqual(engine.progressed, [{ id: 1, phase: "aligning", fraction: 0.5 }]);
  });

  test("hands a request's own progress, with its rows, to that request alone", async () => {
    const engine = connected();
    const told: Progress[] = [];
    const answer = engine.client.cancellable("save", {}, undefined, (report) => told.push(report));
    engine.stdout(
      '{"jsonrpc":"2.0","method":"progress","params":{"id":1,"phase":"saving","rows":5,"fraction":0.5}}\n',
    );
    assert.deepEqual(told, [{ id: 1, phase: "saving", rows: 5, fraction: 0.5 }]);
    assert.deepEqual(engine.progressed, [], "not the tab's opening progress");
    engine.stdout('{"jsonrpc":"2.0","id":1,"result":{"rows":10}}\n');
    await answer;
    engine.stdout('{"jsonrpc":"2.0","method":"progress","params":{"id":1,"phase":"saving"}}\n');
    assert.equal(told.length, 1, "nothing after the answer");
  });

  test("hands the engine memory to the watcher without answering anything", async () => {
    const engine = connected();
    const answer = engine.client.request("viewer/open");
    engine.stdout(
      '{"jsonrpc":"2.0","method":"memory","params":{"bytes":412000000,"peak":1600000000}}\n',
    );
    assert.deepEqual(engine.reported, [{ bytes: 412000000, peak: 1600000000 }]);
    assert.equal(await settled(answer), undefined, "the engine memory is not an answer");
  });

  test("logs an engine memory notification with no bytes or no peak, and hands nothing on", () => {
    const engine = connected();
    engine.stdout('{"jsonrpc":"2.0","method":"memory","params":{"bytes":"412","peak":412}}\n');
    engine.stdout('{"jsonrpc":"2.0","method":"memory","params":{"bytes":412}}\n');
    assert.deepEqual(engine.reported, []);
    assert.deepEqual(engine.logged, [
      "malformed memory notification\n",
      "malformed memory notification\n",
    ]);
  });

  test("sends everything the engine wrote to stderr to the log", () => {
    const engine = connected();
    engine.stderr("captain-grid-engine: open: MemoryError()\n");
    assert.deepEqual(engine.logged, ["captain-grid-engine: open: MemoryError()\n"]);
  });
});

describe("EngineClient when the process goes away", () => {
  test("fails every request in flight, naming how the process ended", async () => {
    const engine = connected();
    const first = engine.client.request("open");
    const second = engine.client.request("window");
    engine.exit("exited with code 1");
    for (const answer of [first, second]) {
      const failure = (await answer.catch((error) => error)) as EngineError;
      assert.equal(failure.code, INTERNAL);
      assert.match(failure.message, /exited with code 1/);
    }
  });

  test("fails a later request rather than leaving it waiting for a dead process", async () => {
    const engine = connected();
    engine.exit("exited with code 1");
    const failure = (await engine.client.request("window").catch((error) => error)) as EngineError;
    assert.equal(failure.code, INTERNAL);
  });

  test("kills the process and fails what was in flight when it is disposed", async () => {
    const engine = connected();
    const answer = engine.client.request("open");
    engine.client.dispose();
    assert.ok(engine.killed);
    const failure = (await answer.catch((error) => error)) as EngineError;
    assert.equal(failure.code, INTERNAL);
  });

  test("does not write to a process it has already disposed", () => {
    const engine = connected();
    engine.client.dispose();
    void engine.client.request("window").catch(() => undefined);
    assert.deepEqual(engine.written, []);
  });
});

describe("phaseLabel", () => {
  test("names every phase the engine sends", () => {
    for (const phase of ["reading-left", "reading-right", "aligning", "indexing"]) {
      assert.notEqual(phaseLabel(phase), phase, `${phase} has a name a user would read`);
    }
  });

  test("shows a phase it does not know rather than hiding it", () => {
    assert.equal(phaseLabel("collecting"), "collecting");
  });
});

describe("EngineClient recomputation log", () => {
  /** A client on a clock the test moves, and the lines it logged. */
  function timed() {
    let now = 1000;
    const process = fakeChannels();
    const logged: string[] = [];
    const client = new EngineClient(
      process.channels,
      { log: (text) => logged.push(text) },
      () => now,
    );
    return Object.assign(process, {
      client,
      logged,
      wait: (ms: number) => {
        now += ms;
      },
    });
  }

  test("says the method, the id and the duration of an apply that lands", async () => {
    const engine = timed();
    const answer = engine.client.request("profile", { profile: { columns: ["secret_name"] } });
    engine.wait(2500);
    engine.stdout('{"jsonrpc":"2.0","id":1,"result":{"rows":[["secret_cell"]]}}\n');
    await answer;
    assert.deepEqual(engine.logged, ["profile #1 ended after 2500 ms\n"]);
  });

  test("says the code of an apply that fails, and not its message", async () => {
    const engine = timed();
    const answer = engine.client.request("profile", { profile: {} });
    engine.wait(40);
    engine.stdout(
      '{"jsonrpc":"2.0","id":1,"error":{"code":-32003,"message":"no column secret_name",' +
        '"data":{"code":"unreadable_file","column":"secret_name"}}}\n',
    );
    await assert.rejects(answer);
    assert.deepEqual(engine.logged, ["profile #1 failed (unreadable_file) after 40 ms\n"]);
  });

  test("says that an apply was cancelled", async () => {
    const engine = timed();
    const started = engine.client.start("profile", { profile: {} });
    engine.client.notify("cancel", { id: started.id });
    engine.wait(7);
    engine.stdout(
      '{"jsonrpc":"2.0","id":1,"error":{"code":-32008,"message":"cancelled",' +
        '"data":{"code":"cancelled"}}}\n',
    );
    await assert.rejects(started.answer);
    assert.deepEqual(engine.logged, ["profile #1 was cancelled after 7 ms\n"]);
  });

  test("times each recomputation: open, swap, filter, and the viewer's open and filter", async () => {
    const engine = timed();
    const methods = ["open", "exchange", "filter", "viewer/open", "viewer/filter"];
    const answers = methods.map((method) => engine.client.request(method));
    engine.stdout(
      methods.map((_, at) => `{"jsonrpc":"2.0","id":${at + 1},"result":null}\n`).join(""),
    );
    await Promise.all(answers);
    assert.deepEqual(engine.logged, [
      "open #1 ended after 0 ms\n",
      "exchange #2 ended after 0 ms\n",
      "filter #3 ended after 0 ms\n",
      "viewer/open #4 ended after 0 ms\n",
      "viewer/filter #5 ended after 0 ms\n",
    ]);
  });

  test("writes no line for a screen of rows or another small request", async () => {
    const engine = timed();
    const window = engine.client.requestRaw("window", { start: 0, count: 50 });
    const viewed = engine.client.requestRaw("viewer/window", { start: 0, count: 50 });
    const sought = engine.client.request("seek");
    engine.stdout(
      '{"jsonrpc":"2.0","id":1,"result":[]}\n{"jsonrpc":"2.0","id":2,"result":[]}\n' +
        '{"jsonrpc":"2.0","id":3,"result":{"position":4}}\n',
    );
    await Promise.all([window, viewed, sought]);
    assert.deepEqual(engine.logged, []);
  });
});
