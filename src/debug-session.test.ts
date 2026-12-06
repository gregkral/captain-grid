/**
 * A [[snapshot]]'s debug session: what is asked of the Debug Adapter Protocol,
 * and what comes back from it.
 *
 * The session is a fake that answers the two requests the adapter makes —
 * `evaluate` in the paused frame, `stackTrace` to say where that frame is — the
 * way debugpy answers them: an evaluate's result is the `repr` of what the
 * expression returned, and a failure is a rejection carrying Python's message.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { pausedSession } from "./debug-session.ts";
import type { Paused } from "./debug-session.ts";
import { NOT_PAUSED, Refusal } from "./snapshot.ts";

type Asked = { command: string; args: Record<string, unknown> };

/** A session paused in frame 7 of thread 1, at `compare.py:92`, whose evaluate answers `result`. */
function paused(result: string | Error, frames = [{ id: 7, line: 92, path: "/src/compare.py" }]) {
  const asked: Asked[] = [];
  const session = {
    async customRequest(command: string, args: Record<string, unknown>) {
      asked.push({ command, args });
      if (command === "evaluate") {
        if (result instanceof Error) {
          throw result;
        }
        return { result, variablesReference: 0 };
      }
      if (command === "stackTrace") {
        return {
          stackFrames: frames.map(({ id, line, path }) => ({
            id,
            name: "run",
            line,
            column: 1,
            source: { name: path.split("/").pop(), path },
          })),
        };
      }
      throw new Error(`unexpected ${command}`);
    },
  };
  const at: Paused = { session, threadId: 1, frameId: 7 };
  return { at, asked };
}

describe("pausedSession", () => {
  test("evaluates in the paused frame, in the repl's context, and reads the repr back to text", async () => {
    const { at, asked } = paused("'DataFrame'");
    assert.equal(await pausedSession(at).evaluate("(lambda v: v)(op)"), "DataFrame");
    assert.deepEqual(asked, [
      {
        command: "evaluate",
        args: { expression: "(lambda v: v)(op)", frameId: 7, context: "repl" },
      },
    ]);
  });

  test("reads a double-quoted repr back to text too", async () => {
    const { at } = paused(`"unsupported:builtins.dict"`);
    assert.equal(await pausedSession(at).evaluate("x"), "unsupported:builtins.dict");
  });

  test("rejects with Python's message when the evaluate is rejected", async () => {
    const { at } = paused(new Error("OSError: [Errno 28] No space left on device"));
    await assert.rejects(pausedSession(at).evaluate("x"), /No space left on device/);
  });

  test("refuses, asking nothing, when nothing is paused", async () => {
    await assert.rejects(
      pausedSession(undefined).evaluate("x"),
      (failure: unknown) => failure instanceof Refusal && failure.code === NOT_PAUSED,
    );
    assert.equal(await pausedSession(undefined).place(), undefined);
  });

  test("is placed at the paused frame's file and line", async () => {
    const { at, asked } = paused("'DataFrame'");
    assert.equal(await pausedSession(at).place(), "compare.py:92");
    assert.deepEqual(asked, [{ command: "stackTrace", args: { threadId: 1 } }]);
  });

  test("is placed at the frame it evaluates in, not the top one", async () => {
    const { at } = paused("'DataFrame'", [
      { id: 3, line: 10, path: "/src/inner.py" },
      { id: 7, line: 92, path: "C:\\src\\compare.py" },
    ]);
    assert.equal(await pausedSession(at).place(), "compare.py:92");
  });

  test("cannot be placed when its frame is not in the stack trace", async () => {
    const { at } = paused("'DataFrame'", []);
    assert.equal(await pausedSession(at).place(), undefined);
  });

  test("cannot be placed when the stack trace is refused", async () => {
    const session = {
      async customRequest() {
        throw new Error("not stopped");
      },
    };
    assert.equal(await pausedSession({ session, threadId: 1, frameId: 7 }).place(), undefined);
  });
});
