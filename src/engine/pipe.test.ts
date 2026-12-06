/**
 * The whole pipe, once, over the real engine and two real files.
 *
 * Everything else in this directory runs against a process that is two arrays
 * and a switch, which is what makes framing and lifetime testable at all. What
 * that cannot tell us is whether the two ends of ADR-0018 actually agree — the
 * protocol version, the parameter names, the shape of a window — and that is
 * the one thing stage 1 exists to prove: "the risk here is not that the
 * comparison semantics are wrong but that the three-tier architecture has never
 * carried real data end to end."
 *
 * So this is one test, it asserts shape and never a verdict, and it skips when
 * the repo's own interpreter is not there.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Comparisons, engineHost } from "./comparison.ts";
import type { EngineChannels } from "./client.ts";
import type { Lens } from "./comparison.ts";
import { DEV_PYTHON } from "./dev-python.ts";
import { commandRunner, PROBE_TIMEOUT_MS, probeInterpreter } from "./probe.ts";
import { engineSpawner } from "./process.ts";

const PYTHON = DEV_PYTHON;
const ENGINE_ROOT = resolve("engine");

/** Two small CSVs that differ in one cell, written where the engine can read them. */
function pair(): { left: string; right: string } {
  const directory = mkdtempSync(join(tmpdir(), "captain-grid-pipe-"));
  const left = join(directory, "left.csv");
  const right = join(directory, "right.csv");
  writeFileSync(left, "id,name,amount\n1,Ann,10\n2,Bo,20\n3,Cy,30\n");
  writeFileSync(right, "id,name,amount\n1,Ann,10\n2,Bo,25\n3,Cy,30\n");
  return { left, right };
}

/** A registry over real engines, keeping hold of every process it started. */
function realEngines(log: (text: string) => void, cache?: string) {
  const started: EngineChannels[] = [];
  const registry = new Comparisons(
    engineHost(
      {
        activeInterpreter: async () => PYTHON,
        repair: async () => PYTHON,
        probe: (interpreter) =>
          probeInterpreter(interpreter, commandRunner(PROBE_TIMEOUT_MS, tmpdir())),
      },
      (interpreter, root, given) => {
        const channels = engineSpawner(tmpdir())(interpreter, root, given);
        started.push(channels);
        return channels;
      },
      ENGINE_ROOT,
      cache,
      log,
    ),
  );
  return { registry, started };
}

/** Every row, collapsing nothing: the lens a window is asked under here. */
const EVERY_ROW: Lens = {
  statuses: ["changed", "added", "removed", "unchanged"],
  stops: ["changed", "added", "removed"],
  context: 0,
  sort: [],
  filter: [],
};

describe("the extension host talking to the real engine", () => {
  test("shakes hands, opens two CSVs and pulls a window", async (t) => {
    if (!existsSync(PYTHON)) {
      return t.skip(`no interpreter at ${PYTHON} — run \`uv sync\``);
    }
    const { registry } = realEngines(() => {});

    const phases: string[] = [];
    const comparison = await registry.open(pair(), {
      progress: (report) => phases.push(report.phase),
    });
    try {
      assert.ok(comparison.versions.polars, "the engine reported the polars it resolved");
      assert.ok(Array.isArray(comparison.opened.columns));
      assert.ok(phases.length > 0, "opening reported the phase it was in");

      const window = JSON.parse(await comparison.window(0, 10, EVERY_ROW)) as {
        start: number;
        total: number;
        entries: unknown;
      };
      assert.equal(window.start, 0);
      assert.equal(typeof window.total, "number");
      assert.ok(window.entries, "the window carried its rows");
    } finally {
      comparison.close();
      registry.dispose();
    }
    assert.equal(registry.live, 0, "the process exits when the comparison closes");
  });
});

describe("a real engine in a window", () => {
  test("converts into the window's directory, and leaves it there when it exits", async (t) => {
    if (!existsSync(PYTHON)) {
      return t.skip(`no interpreter at ${PYTHON} — run \`uv sync\``);
    }
    const cache = mkdtempSync(join(tmpdir(), "captain-grid-pipe-window-"));
    t.after(() => rmSync(cache, { recursive: true, force: true }));
    const { registry } = realEngines(() => {}, cache);

    const comparison = await registry.open(pair());
    comparison.close();
    registry.dispose();
    await new Promise((settle) => setTimeout(settle, 500));

    const parquets = readdirSync(cache).filter((name) => name.endsWith(".parquet"));
    assert.equal(parquets.length, 2, "one parquet a side, in the directory the window named");
  });
});

describe("a real engine that dies", () => {
  test("fails its own comparison, and the pair can be compared again", async (t) => {
    if (!existsSync(PYTHON)) {
      return t.skip(`no interpreter at ${PYTHON} — run \`uv sync\``);
    }
    const { registry, started } = realEngines(() => {});
    const paths = pair();
    const comparison = await registry.open(paths);
    const crashes: string[] = [];
    comparison.onCrash((reason) => crashes.push(reason));

    started[0].kill();
    await new Promise((settle) => setTimeout(settle, 500));
    assert.equal(crashes.length, 1, "the comparison was told its engine had gone");
    assert.equal(comparison.alive, false);
    assert.equal(registry.live, 0);

    const retried = await comparison.retry();
    try {
      const window = JSON.parse(await retried.window(0, 10, EVERY_ROW)) as { total: number };
      assert.equal(typeof window.total, "number", "the retry answers where the crashed one cannot");
    } finally {
      registry.dispose();
    }
  });
});
