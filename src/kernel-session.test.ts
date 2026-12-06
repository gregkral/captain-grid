/**
 * The kernel session adapter: a [[snapshot]]'s one expression run through the
 * Jupyter extension's `executeCode`, against a fake kernel that answers each
 * piece of code the way a real one's outputs come back through the API.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execute, kernelSession } from "./kernel-session.ts";
import type { Kernel, Output } from "./kernel-session.ts";
import {
  KERNEL_ACCESS_DENIED,
  KERNEL_BUSY,
  KERNEL_REMOTE,
  NO_KERNEL,
  Refusal,
} from "./snapshot.ts";

const STDOUT = "application/vnd.code.notebook.stdout";
const ERROR = "application/vnd.code.notebook.error";
const encoder = new TextEncoder();

/** Text printed to stdout, as the API hands it back: one output per stream message. */
function printed(...chunks: string[]): Output[] {
  return chunks.map((chunk) => ({ items: [{ mime: STDOUT, data: encoder.encode(chunk) }] }));
}

/** A raise in the kernel, as the API hands it back. */
function raised(name: string, message: string): Output[] {
  const error = { name, message, stack: `${name}: ${message}\n  ...` };
  return [{ items: [{ mime: ERROR, data: encoder.encode(JSON.stringify(error)) }] }];
}

/** A kernel that answers each code by `answer`, and what it was asked; idle unless said otherwise. */
function kernel(answer: (code: string) => Output[] | Error, status = "idle") {
  const ran: string[] = [];
  const at: Kernel = {
    status,
    executeCode(code) {
      ran.push(code);
      const outputs = answer(code);
      return (async function* () {
        if (outputs instanceof Error) {
          throw outputs;
        }
        yield* outputs;
      })();
    },
  };
  return { at, ran };
}

/** A local kernel: it sees Captain Grid's folder, its latest count is 3, and `expression` prints `text`. */
function local(text: Output[] | Error) {
  return kernel((code) =>
    code.includes("isdir")
      ? printed("True")
      : code.includes("execution_count")
        ? printed("3")
        : text,
  );
}

const HERE = "/tmp/captain-grid-snapshot-x";

/** The refusal `evaluate` rejects with, by code. */
async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (failure) {
    assert.ok(failure instanceof Refusal, `not a refusal: ${failure}`);
    return failure.code;
  }
  assert.fail("evaluated");
}

describe("kernelSession", () => {
  test("reads back the text the expression printed", async () => {
    const { at, ran } = local(printed("Data", "Frame"));
    const session = kernelSession(at, "analysis.ipynb", HERE);
    assert.equal(await session.evaluate("'Data' + 'Frame'"), "DataFrame");
    assert.ok(ran.some((code) => code.includes("('Data' + 'Frame')")));
  });

  test("prints the expression's answer rather than displaying it, so `_` stays the cell's", async () => {
    const { at, ran } = local(printed("True"));
    await kernelSession(at, "analysis.ipynb", HERE).evaluate("x");
    const code = ran.find((one) => one.includes("(x)"))!;
    assert.match(code, /^print\(/);
  });

  test("becomes Python's message when the kernel raises", async () => {
    const { at } = local(raised("ZeroDivisionError", "division by zero"));
    await assert.rejects(
      kernelSession(at, "analysis.ipynb", HERE).evaluate("1/0"),
      (failure: unknown) =>
        failure instanceof Error &&
        !(failure instanceof Refusal) &&
        failure.message === "ZeroDivisionError: division by zero",
    );
  });

  test("is placed at the notebook's file name and the kernel's latest execution count", async () => {
    const { at } = local(printed(""));
    assert.equal(await kernelSession(at, "analysis.ipynb", HERE).place(), "analysis.ipynb [3]");
  });

  test("is placed at the notebook alone when the kernel cannot say its count", async () => {
    const { at } = kernel(() => raised("NameError", "get_ipython"));
    assert.equal(await kernelSession(at, "analysis.ipynb", HERE).place(), "analysis.ipynb");
  });

  test("refuses a kernel that cannot see Captain Grid's folder: it runs on another machine", async () => {
    const { at, ran } = kernel((code) =>
      code.includes("isdir") ? printed("False") : printed("DataFrame"),
    );
    const session = kernelSession(at, "analysis.ipynb", HERE);
    assert.equal(await refusal(session.evaluate("x")), KERNEL_REMOTE);
    assert.equal(ran.length, 1);
    assert.ok(ran[0].includes(JSON.stringify(HERE)));
  });

  test("asks nothing of where the kernel runs when there is no folder to write in", async () => {
    const { at, ran } = local(printed("True"));
    await kernelSession(at, "analysis.ipynb").evaluate("x");
    assert.equal(ran.length, 1);
  });

  test("refuses when access to the kernel was declined", async () => {
    const declined = Object.assign(new Error("Access to Jupyter Kernel has been revoked"), {
      name: "vscode.jupyter.apiAccessRevoked",
    });
    const { at } = kernel(() => declined);
    assert.equal(
      await refusal(kernelSession(at, "analysis.ipynb", HERE).evaluate("x")),
      KERNEL_ACCESS_DENIED,
    );
  });

  test("refuses a kernel running a cell at once, running nothing behind it", async () => {
    const { at, ran } = kernel(() => printed("True"), "busy");
    const session = kernelSession(at, "analysis.ipynb", HERE);
    assert.equal(await refusal(session.evaluate("x")), KERNEL_BUSY);
    assert.deepEqual(ran, []);
  });

  test("waits out a request of Captain Grid's own that has the kernel busy, rather than refusing", async () => {
    // An output viewer's snapshot, say, as the user asks for another.
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const at = {
      status: "busy",
      executeCode(code: string) {
        return (async function* () {
          if (code.includes("own")) {
            await gate;
            at.status = "idle";
            return;
          }
          yield* code.includes("isdir") ? printed("True") : printed("7");
        })();
      },
    };
    const own = execute(at, "own()");
    const answer = kernelSession(at, "analysis.ipynb", HERE).evaluate("x");
    release();
    await own;
    assert.equal(await answer, "7");
  });

  test("still refuses a kernel busy once Captain Grid's own request is done: the user's cell is running", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const at = {
      status: "busy",
      executeCode(code: string) {
        return (async function* () {
          if (code.includes("own")) {
            await gate;
          }
          yield* printed("True");
        })();
      },
    };
    const own = execute(at, "own()");
    const answer = refusal(kernelSession(at, "analysis.ipynb", HERE).evaluate("x"));
    release();
    await own;
    assert.equal(await answer, KERNEL_BUSY);
  });

  test("refuses when there is no kernel", async () => {
    assert.equal(
      await refusal(kernelSession(undefined, "analysis.ipynb", HERE).evaluate("x")),
      NO_KERNEL,
    );
    assert.equal(await kernelSession(undefined, "analysis.ipynb", HERE).place(), "analysis.ipynb");
  });

  test("refuses when the kernel has ended since", async () => {
    for (const message of [
      "Kernel is disposed",
      "Kernel is dead or terminating",
      "Kernel connection not available to execute 3rd party code",
    ]) {
      const { at } = kernel(() => new Error(message));
      assert.equal(
        await refusal(kernelSession(at, "analysis.ipynb", HERE).evaluate("x")),
        NO_KERNEL,
      );
    }
  });
});
