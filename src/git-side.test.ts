/**
 * The read of a git side, in the worst order: VS Code answers before the git
 * extension is there.
 */
import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import { readGitSide } from "./git-side.ts";

describe("a read of a git side", () => {
  const BYTES = new Uint8Array([1, 2, 3]);
  /** As VS Code's `FileSystemError` carries its kind. */
  const failure = (code: string) => Object.assign(new Error(code), { code });
  const reads = (...answers: (Uint8Array | Error)[]) => {
    const read = mock.fn(async () => {
      const answer = answers.shift();
      if (answer instanceof Uint8Array) {
        return answer;
      }
      throw answer;
    });
    return read;
  };
  const noChange = () => ({ dispose: () => {} });

  test("reads again once the git extension is there, when its provider was not", async () => {
    const activate = mock.fn(async () => {});
    const read = reads(failure("Unavailable"), BYTES);

    const bytes = await readGitSide(read, {
      find: () => ({ activate }),
      changed: noChange,
      limitMs: 10_000,
    });

    assert.deepEqual(bytes, BYTES);
    assert.equal(activate.mock.callCount(), 1);
  });

  test("says at once that git holds nothing, with no second read", async () => {
    const read = reads(failure("FileNotFound"), BYTES);
    const find = mock.fn(() => undefined);

    await assert.rejects(readGitSide(read, { find, changed: noChange, limitMs: 10_000 }), {
      code: "FileNotFound",
    });

    assert.equal(read.mock.callCount(), 1);
    assert.equal(find.mock.callCount(), 0);
  });

  test("waits for an extension that arrives late, and reads when it does", async () => {
    const activate = mock.fn(async () => {});
    const read = reads(failure("Unavailable"), BYTES);
    let arrived = false;
    let tell = () => {};
    const dispose = mock.fn();

    const reading = readGitSide(read, {
      find: () => (arrived ? { activate } : undefined),
      changed: (listener) => {
        tell = listener;
        return { dispose };
      },
      limitMs: 10_000,
    });
    await new Promise(setImmediate);
    assert.equal(read.mock.callCount(), 1, "no second read before the extension is there");

    arrived = true;
    tell();

    assert.deepEqual(await reading, BYTES);
    assert.equal(activate.mock.callCount(), 1);
    assert.equal(dispose.mock.callCount(), 1);
  });

  test("gives up at the limit when the extension never arrives", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const read = reads(failure("Unavailable"), failure("Unavailable"));
      const dispose = mock.fn();

      const reading = readGitSide(read, {
        find: () => undefined,
        changed: () => ({ dispose }),
        limitMs: 10_000,
      });
      const refused = assert.rejects(reading, { code: "Unavailable" });
      await new Promise(setImmediate);
      mock.timers.tick(9_999);
      await new Promise(setImmediate);
      assert.equal(read.mock.callCount(), 1, "no second read before the limit");

      mock.timers.tick(1);
      await refused;
      assert.equal(read.mock.callCount(), 2);
      assert.equal(dispose.mock.callCount(), 1);
    } finally {
      mock.timers.reset();
    }
  });

  test("reads once more when the extension fails to activate", async () => {
    const read = reads(failure("Unavailable"), BYTES);
    const activate = async () => {
      throw new Error("git did not start");
    };

    const bytes = await readGitSide(read, {
      find: () => ({ activate }),
      changed: noChange,
      limitMs: 10_000,
    });

    assert.deepEqual(bytes, BYTES);
  });
});
