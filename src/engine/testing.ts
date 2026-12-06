/**
 * An engine process a test drives by hand, and the few things every suite about
 * one needs beside it: a cancel the test presses itself, a failure read as the
 * failure it is, and a turn of the event loop.
 *
 * Shared by the comparison's suite and the viewer's, because both are claims
 * about one process per tab and the fake is the same process either way.
 */
import assert from "node:assert/strict";
import { PROTOCOL } from "./comparison.ts";
import type { EngineChannels } from "./client.ts";
import type { SpawnEngine } from "./process.ts";
import type { Environment } from "./environment.ts";
import { EngineError } from "./errors.ts";
import type { Cancellation } from "./supervise.ts";

export const READY: Environment = {
  state: "ready",
  interpreter: "/storage/environment/bin/python",
  version: { major: 3, minor: 14, micro: 1 },
  packages: { polars: "1.44.2", fastexcel: "0.21.0" },
};

/** A process the test drives by hand, and the answers it has been asked for. */
export function fakeEngine() {
  let stdout = (_chunk: string) => {};
  let stderr = (_chunk: string) => {};
  let exit = (_reason: string) => {};
  const asked: Array<{ id: number; method: string; params?: Record<string, unknown> }> = [];
  let killed = false;
  const channels: EngineChannels = {
    write: (chunk) => {
      for (const line of chunk.split("\n").filter(Boolean)) {
        asked.push(JSON.parse(line));
      }
    },
    onStdout: (listener) => {
      stdout = listener;
    },
    onStderr: (listener) => {
      stderr = listener;
    },
    onExit: (listener) => {
      exit = listener;
    },
    kill: () => {
      killed = true;
    },
  };
  const engine = {
    channels,
    asked,
    get killed() {
      return killed;
    },
    /** Answer whatever is outstanding, oldest first, with `result`. */
    answer: (result: unknown) =>
      stdout(`${JSON.stringify({ jsonrpc: "2.0", id: engine.next(), result })}\n`),
    next: () => asked[answered++]?.id ?? 0,
    /** Refuse whatever is outstanding, the way the engine refuses a bad pair. */
    fail: (error: unknown) =>
      stdout(`${JSON.stringify({ jsonrpc: "2.0", id: engine.next(), error })}\n`),
    /** Write one raw line, for the framings `JSON.stringify` cannot produce. */
    say: (line: string) => stdout(`${line}\n`),
    log: (text: string) => stderr(text),
    die: (reason: string) => exit(reason),
  };
  let answered = 0;
  return engine;
}

/** The window's cache directory a suite's host names to every engine. */
export const WINDOW_CACHE = "/tmp/captain-grid-window-4242-abc";

/** Starting fake engines: every one started, and the cache directory each was given. */
export function fakeSpawn() {
  const started: ReturnType<typeof fakeEngine>[] = [];
  const caches: Array<string | undefined> = [];
  const spawn: SpawnEngine = (_interpreter, _engineRoot, cache) => {
    caches.push(cache);
    const engine = fakeEngine();
    started.push(engine);
    return engine.channels;
  };
  return { spawn, started, caches };
}

/** A handshake the engine would give from a healthy environment. */
export const HANDSHAKE = {
  protocol: PROTOCOL,
  polars: "1.9.0",
  fastexcel: "0.12.0",
};

export const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A cancellation the test presses itself, as the progress notification would. */
export function token() {
  let cancelled = false;
  const listeners = new Set<() => void>();
  const cancellation: Cancellation = {
    get cancelled() {
      return cancelled;
    },
    onCancel: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    cancellation,
    /** How many listeners are still subscribed. Zero once `open` has settled. */
    get listening() {
      return listeners.size;
    },
    press: () => {
      cancelled = true;
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

/** Whatever `promise` rejected with, as the failure it is. */
export async function failure(promise: Promise<unknown>): Promise<EngineError> {
  const caught = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );
  assert.ok(caught instanceof EngineError, `expected an EngineError, got ${caught}`);
  return caught;
}
