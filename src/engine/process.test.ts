/**
 * Starting the real engine, on the interpreter this repo develops on.
 *
 * What only a real Python can say: that a file in the folder the engine starts
 * in cannot replace a module the engine imports (ADR-0104).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EngineClient } from "./client.ts";
import { DEV_PYTHON } from "./dev-python.ts";
import { engineSpawner } from "./process.ts";

describe("the engine, started in a folder that holds a polars.py", () => {
  test("imports the real polars (-P keeps the working folder off the import path)", async (t) => {
    if (!existsSync(DEV_PYTHON)) {
      return t.skip(`no interpreter at ${DEV_PYTHON} — run \`uv sync\``);
    }
    const planted = mkdtempSync(join(tmpdir(), "cg-planted-"));
    writeFileSync(join(planted, "polars.py"), "raise RuntimeError('planted')\n");
    const channels = engineSpawner(planted)(DEV_PYTHON, resolve("engine"));
    let said = "";
    const client = new EngineClient(channels, { log: (text) => (said += text) });
    // The engine answers once it has imported polars; a planted one ends it first.
    try {
      await client.request("initialize");
    } catch (failure) {
      assert.fail(`the engine did not answer: ${String(failure)}\n${said}`);
    } finally {
      channels.kill();
    }
    assert.doesNotMatch(said, /planted/);
  });
});
