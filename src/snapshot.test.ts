/**
 * Taking a [[snapshot]]: what is asked of the session it is taken in, and what
 * each answer becomes.
 *
 * The session is a fake that evaluates by answering the text the expression
 * returned, or rejects with Python's message, and says where it is. Whether the
 * expression really writes a parquet — a Series as a one-column DataFrame,
 * polars never imported into a program that had not — is Python's and
 * polars' business, and is seen by eye in a real session rather than read back
 * out of the expression's text; what is held here is which variable it is
 * asked of, where it writes, and what each answer becomes. Every kind of
 * session shares these routes and refusals, so they are held once, here; what
 * a kind of session asks of its own protocol is held beside its adapter.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  KERNEL_ACCESS_DENIED,
  KERNEL_BUSY,
  KERNEL_REMOTE,
  NO_KERNEL,
  NOT_PAUSED,
  POLARS_MISSING,
  UNSUPPORTED_VARIABLE,
  Refusal,
  SnapshotError,
  EVALUATE_FAILED,
  snapshotable,
  snapshotPair,
  takeSnapshot,
} from "./snapshot.ts";
import type { RefusalCode, SnapshotSession } from "./snapshot.ts";

/** A session at `place` (`null`: one that cannot say) whose evaluate answers `result`, and what it was asked. */
function session(result: string | Error, place: string | null = "compare.py:92") {
  const evaluated: string[] = [];
  let placed = 0;
  const at: SnapshotSession = {
    async evaluate(expression) {
      evaluated.push(expression);
      if (result instanceof Error) {
        throw result;
      }
      return result;
    },
    async place() {
      placed += 1;
      return place ?? undefined;
    },
  };
  return { at, evaluated, placed: () => placed };
}

const OP = { name: "op", evaluateName: "op" };
const PATH = "/tmp/captain-grid-snapshot-x/1.parquet";

/** The one expression evaluated. */
function only(evaluated: string[]) {
  assert.equal(evaluated.length, 1);
  return evaluated[0];
}

describe("takeSnapshot", () => {
  test("writes a polars DataFrame to the parquet it names", async () => {
    const { at, evaluated } = session("DataFrame");
    const snapshot = await takeSnapshot(at, OP, PATH);
    assert.equal(snapshot.path, PATH);
    const expression = only(evaluated);
    assert.match(expression, /\(op\)/);
    assert.ok(expression.includes(JSON.stringify(PATH)));
  });

  test("takes a polars Series too, which the expression makes a one-column frame", async () => {
    const { at, evaluated } = session("Series");
    const snapshot = await takeSnapshot(at, { name: "col", evaluateName: "df['a']" }, PATH);
    assert.equal(snapshot.path, PATH);
    assert.match(only(evaluated), /\(df\['a'\]\)/);
  });

  test("asks by the variable's evaluate name, which reaches one nested in another", async () => {
    const { at, evaluated } = session("DataFrame");
    await takeSnapshot(at, { name: "frame", evaluateName: "self.frame" }, PATH);
    assert.match(only(evaluated), /\(self\.frame\)/);
  });

  test("falls back to the variable's name when there is no evaluate name", async () => {
    const { at, evaluated } = session("DataFrame");
    await takeSnapshot(at, { name: "op" }, PATH);
    assert.match(only(evaluated), /\(op\)/);
  });

  test("is titled with the variable and where the session says it is", async () => {
    const { at } = session("DataFrame");
    assert.equal((await takeSnapshot(at, OP, PATH)).title, "op · compare.py:92");
  });

  test("is titled with the variable alone when the session cannot place it", async () => {
    const { at } = session("DataFrame", null);
    assert.equal((await takeSnapshot(at, OP, PATH)).title, "op");
  });

  test("names a variable that is neither a polars DataFrame nor a Series", async () => {
    const { at, placed } = session("unsupported:builtins.dict");
    await assert.rejects(
      takeSnapshot(at, OP, PATH),
      (failure: unknown) =>
        failure instanceof SnapshotError &&
        failure.code === UNSUPPORTED_VARIABLE &&
        /op is a builtins\.dict/.test(failure.message),
    );
    assert.equal(placed(), 0);
  });

  test("names an evaluate that fails, and says what Python said", async () => {
    const { at } = session(new Error("OSError: [Errno 28] No space left on device"));
    await assert.rejects(
      takeSnapshot(at, OP, PATH),
      (failure: unknown) =>
        failure instanceof SnapshotError &&
        failure.code === EVALUATE_FAILED &&
        failure.message.includes("op") &&
        failure.message.includes("No space left on device"),
    );
  });

  test("words a session's refusal with the variable's name, and asks nothing more", async () => {
    const { at, placed } = session(new Refusal(NOT_PAUSED));
    await assert.rejects(
      takeSnapshot(at, OP, PATH),
      (failure: unknown) =>
        failure instanceof SnapshotError &&
        failure.code === NOT_PAUSED &&
        /paused/.test(failure.message) &&
        failure.message.includes("op"),
    );
    assert.equal(placed(), 0);
  });

  test("takes a pandas DataFrame, which the expression hands to polars", async () => {
    const { at, evaluated } = session("pandas");
    const snapshot = await takeSnapshot(at, OP, PATH);
    assert.deepEqual(snapshot, { path: PATH, title: "op · compare.py:92" });
    assert.ok(only(evaluated).includes(JSON.stringify(PATH)));
  });

  test("names a pandas DataFrame in a program whose environment has no polars", async () => {
    const { at } = session("no_polars");
    await assert.rejects(
      takeSnapshot(at, OP, PATH),
      (failure: unknown) =>
        failure instanceof SnapshotError &&
        failure.code === POLARS_MISSING &&
        failure.message.includes("op") &&
        /install polars/i.test(failure.message),
    );
  });

  test("takes a LazyFrame, which the expression collects, without asking", async () => {
    const { at, evaluated } = session("collected");
    const snapshot = await takeSnapshot(at, OP, PATH);
    assert.deepEqual(snapshot, { path: PATH, title: "op · compare.py:92" });
    assert.ok(only(evaluated).includes(JSON.stringify(PATH)));
  });

  test("names a LazyFrame whose plan raises when collected", async () => {
    const { at } = session(new Error("ColumnNotFoundError: nope"));
    await assert.rejects(
      takeSnapshot(at, OP, PATH),
      (failure: unknown) =>
        failure instanceof SnapshotError &&
        failure.code === EVALUATE_FAILED &&
        failure.message.includes("ColumnNotFoundError: nope"),
    );
  });
});

describe("a session's refusal", () => {
  const cases: [string, string, RegExp][] = [
    [NO_KERNEL, "no kernel", /no running kernel/i],
    [KERNEL_BUSY, "a kernel running a cell", /running a cell/],
    [KERNEL_REMOTE, "a kernel on another machine", /another machine/],
    [KERNEL_ACCESS_DENIED, "access to kernels declined", /Manage Access To Jupyter Kernels/],
  ];
  for (const [code, what, sentence] of cases) {
    test(`words ${what} with the variable's name`, async () => {
      const { at } = session(new Refusal(code as RefusalCode));
      await assert.rejects(
        takeSnapshot(at, OP, PATH),
        (failure: unknown) =>
          failure instanceof SnapshotError &&
          failure.code === code &&
          sentence.test(failure.message) &&
          failure.message.includes("op"),
      );
    });
  }
});

describe("snapshotable", () => {
  test("is a variable a snapshot is taken of, when the session says so", async () => {
    const { at, evaluated } = session("True");
    assert.equal(await snapshotable(at, "df"), true);
    assert.match(only(evaluated), /\(df\)/);
  });

  test("asks without writing, and imports nothing", async () => {
    const { at, evaluated } = session("True");
    await snapshotable(at, "df");
    assert.doesNotMatch(only(evaluated), /write_parquet|__import__\('polars'\)|importlib/);
  });

  test("is not one the session says is something else", async () => {
    assert.equal(await snapshotable(session("False").at, "n"), false);
  });

  test("is not one the session lacks", async () => {
    assert.equal(await snapshotable(session(new Error("NameError: df")).at, "df"), false);
  });

  test("passes on a session's refusal, which is not an answer about the variable", async () => {
    await assert.rejects(
      snapshotable(session(new Refusal(KERNEL_ACCESS_DENIED)).at, "df"),
      (failure: unknown) => failure instanceof Refusal && failure.code === KERNEL_ACCESS_DENIED,
    );
  });
});

describe("snapshotPair", () => {
  test("compares the snapshot selected first as the left side, each named by its title, and says they are snapshots", () => {
    const selected = { path: "/tmp/a/1.parquet", title: "df · run.py:10" };
    const taken = { path: "/tmp/b/1.parquet", title: "lf · run.py:14" };
    assert.deepEqual(snapshotPair(selected, taken), {
      left: "/tmp/a/1.parquet",
      right: "/tmp/b/1.parquet",
      names: { left: "df · run.py:10", right: "lf · run.py:14" },
      snapshots: { left: true, right: true },
    });
  });
});
