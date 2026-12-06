/**
 * Running a real process and reading it as it writes, over `node` itself.
 *
 * Two things only a real process can say: that what is added to the
 * environment reaches it, and that cancelling stops it rather than waiting it
 * out — a build that has been cancelled but is still downloading has not been.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { streamingRunner } from "./streaming.ts";
import type { Cancellation } from "./supervise.ts";

const runStreaming = streamingRunner(tmpdir());

describe("runStreaming", () => {
  test("streams what the command writes and answers with its exit code", async () => {
    const lines: string[] = [];
    const code = await runStreaming(
      process.execPath,
      ["-e", "console.log('one'); console.error('two'); process.exit(3)"],
      (text) => lines.push(text),
    );
    assert.equal(code, 3);
    assert.deepEqual([...lines].sort(), ["one", "two"]);
  });

  test("starts the command in the working folder it was given", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "cg-work-")));
    const lines: string[] = [];
    await streamingRunner(folder)(
      process.execPath,
      ["-e", "process.stdout.write(process.cwd())"],
      (text) => lines.push(text),
    );
    assert.deepEqual(lines, [folder]);
  });

  test("a line written in pieces arrives as one line", async () => {
    const lines: string[] = [];
    await runStreaming(
      process.execPath,
      [
        "-e",
        "process.stderr.write('Using '); setTimeout(() => process.stderr.write('CPython 3.14.7\\nlast'), 50)",
      ],
      (text) => lines.push(text),
    );
    assert.deepEqual(lines, ["Using CPython 3.14.7", "last"]);
  });

  test("adds to the environment rather than replacing it", async () => {
    const lines: string[] = [];
    await runStreaming(
      process.execPath,
      // `process.stdout.write` and not `console.log`, which colours a boolean
      // when the shell running the tests sets FORCE_COLOR.
      [
        "-e",
        "process.stdout.write(`${process.env.CAPTAIN_GRID_PROBE} ${Boolean(process.env.PATH)}\\n`)",
      ],
      (text) => lines.push(text),
      { env: { CAPTAIN_GRID_PROBE: "here" } },
    );
    assert.deepEqual(lines, ["here true"]);
  });

  test("cancelling stops a command that would otherwise never finish", async () => {
    let cancel = () => {};
    const cancellation: Cancellation = {
      cancelled: false,
      onCancel(listener) {
        cancel = listener;
        return () => {};
      },
    };
    const lines: string[] = [];
    const finished = runStreaming(
      process.execPath,
      ["-e", "console.log('started'); setInterval(() => {}, 1000)"],
      (text) => {
        lines.push(text);
        cancel();
      },
      { cancellation },
    );
    assert.equal(await finished, null);
    assert.deepEqual(lines, ["started"]);
  });

  test("a command cancelled before it starts does not run on", async () => {
    const cancellation: Cancellation = { cancelled: true, onCancel: () => () => {} };
    const code = await runStreaming(
      process.execPath,
      ["-e", "setInterval(() => {}, 1000)"],
      () => {},
      { cancellation },
    );
    assert.equal(code, null);
  });
});
