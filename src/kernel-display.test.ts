/**
 * The [[output viewer]]'s side of the kernel: what an output carries, read
 * back as untrusted text, and the Python the host sends — run for real, in the
 * dev environment's Python, against a stand-in for IPython's shell, since a
 * string of Python is only right if Python agrees.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { COMPARE_MIME, FRAME_MIME } from "./output-types.ts";
import { comparedCard } from "./renderer/compared.ts";
import {
  compareOutput,
  comparedPaths,
  frameOutput,
  heldExpression,
  heldFrames,
  hookVersion,
  install,
  installing,
  stateExpression,
} from "./kernel-display.ts";
import type { FrameOutput } from "./kernel-display.ts";
import type { Kernel, Output } from "./kernel-session.ts";

const SOURCE = readFileSync("engine/captain_grid_engine/kernel_display.py", "utf8");
/** A folder this machine has, as Captain Grid's probe is. */
const HERE = process.cwd();

/** IPython's shell as far as the hook goes, under the name the kernel's namespace has it. */
const SHELL = `
import types
_shell = types.SimpleNamespace(
    display_formatter=types.SimpleNamespace(formatters={'text/plain': None}),
    execution_count=4,
)
get_ipython = lambda: _shell
`;

/** Run `code` after the stand-in shell in the dev environment's Python, and answer what it printed. */
function python(...code: string[]): string {
  const ran = spawnSync("uv", ["run", "--quiet", "python", "-c", [SHELL, ...code].join("\n")], {
    encoding: "utf8",
  });
  assert.equal(ran.status, 0, ran.stderr);
  return ran.stdout;
}

const DISPLAYED = `_said = _shell.display_formatter.formatters[${JSON.stringify(FRAME_MIME)}](__import__('polars').DataFrame({'a': [1, 2]}))`;

describe("the hook installed", () => {
  test("prints the session's id and answers a displayed frame with what an output carries", () => {
    const printed = python(
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print()",
      DISPLAYED,
      "import json; print(json.dumps(_said))",
    );
    const [session, said] = printed.trim().split("\n");
    const output = frameOutput(JSON.parse(said));
    assert.ok(output);
    assert.equal(output.session, session);
    assert.deepEqual(
      [output.kind, output.rows, output.columns, output.count],
      ["polars.DataFrame", 2, 1, 4],
    );
  });

  test("leaves nothing among the user's variables", () => {
    const printed = python(
      "_before = set(globals())",
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print(); print(sorted(set(globals()) - _before - {'_before'}))",
    );
    assert.equal(printed.trim().split("\n")[1], "[]");
  });

  test("a second install of the same version keeps the session and what it holds", () => {
    const printed = python(
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print()",
      DISPLAYED,
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print()",
      `print(_said['id'] in __import__('sys').modules['_captain_grid_display']._held)`,
    );
    const [first, second, held] = printed.trim().split("\n");
    assert.equal(first, second);
    assert.equal(held, "True");
  });

  test("puts nothing in a kernel that cannot see the probe, which is on another machine", () => {
    const printed = python(
      installing(SOURCE, hookVersion(SOURCE), "/no/such/folder/of/tabdiffs"),
      "print()",
      "print(list(_shell.display_formatter.formatters))",
    );
    assert.deepEqual(printed.trim().split("\n"), ["remote", "['text/plain']"]);
  });

  test("answers nothing for a kernel on another machine", async () => {
    const kernel: Kernel = {
      status: "idle",
      executeCode: () =>
        (async function* () {
          yield* [
            {
              items: [
                {
                  mime: "application/vnd.code.notebook.stdout",
                  data: new TextEncoder().encode("remote"),
                },
              ],
            },
          ];
        })(),
    };
    assert.equal(await install(kernel, SOURCE, "/elsewhere"), undefined);
  });

  test("a newer version replaces the module, and with it the session", () => {
    const newer = SOURCE.replace(/^VERSION = \d+$/m, "VERSION = 999");
    const printed = python(
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print()",
      installing(newer, hookVersion(newer), HERE),
    );
    const [first, second] = printed.trim().split("\n");
    assert.notEqual(first, second);
  });

  test("the held frame is reached by its expression, and its state says where it is", () => {
    const output: FrameOutput = {
      id: "aa",
      session: "bb",
      kind: "polars.DataFrame",
      rows: 2,
      columns: 1,
      count: 4,
    };
    // Displayed under an id and a session this test knows beforehand.
    const printed = python(
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print()",
      "_m = __import__('sys').modules['_captain_grid_display']",
      "_m.SESSION = 'bb'",
      "_m._held['aa'] = __import__('polars').DataFrame({'a': [1, 2]})",
      `print(${stateExpression(output)})`,
      `print(${stateExpression({ ...output, id: "cc" })})`,
      `print(${stateExpression({ ...output, session: "dd" })})`,
      `print(${heldExpression(output)}.shape)`,
    );
    assert.deepEqual(printed.trim().split("\n").slice(1), ["held", "gone", "ended", "(2, 1)"]);
  });

  test("a kernel with no hook says the output's session has ended", () => {
    const output: FrameOutput = {
      id: "ab",
      session: "cd",
      kind: "polars.DataFrame",
      rows: 1,
      columns: 1,
      count: 1,
    };
    assert.equal(python(`print(${stateExpression(output)})`).trim(), "ended");
  });

  test("without frames it takes the formatter out, leaves the others, and keeps compare", () => {
    const printed = python(
      installing(SOURCE, hookVersion(SOURCE), HERE, false),
      "print()",
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print()",
      installing(SOURCE, hookVersion(SOURCE), HERE, false),
      "print()",
      "print(list(_shell.display_formatter.formatters))",
      "import captain_grid; print(captain_grid.compare.__name__)",
    );
    assert.deepEqual(printed.trim().split("\n").slice(3), ["['text/plain']", "compare"]);
  });

  test("lets `import captain_grid` find compare, which displays a comparison the host reads", () => {
    // IPython's `display`, as far as compare goes: it prints the bundle's JSON.
    const display = [
      "import sys, types, json",
      "_ipython = types.ModuleType('IPython'); _display = types.ModuleType('IPython.display')",
      "_display.display = lambda bundle, raw=False: print(json.dumps(bundle))",
      "sys.modules['IPython'] = _ipython; sys.modules['IPython.display'] = _display",
    ].join("\n");
    const printed = python(
      display,
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print()",
      "import captain_grid, polars as pl",
      "df_a = pl.DataFrame({'a': [1]})",
      "captain_grid.compare(df_a, df_a.head(0))",
    );
    const [session, shown] = printed.trim().split("\n");
    const bundle = JSON.parse(shown) as Record<string, unknown>;
    assert.equal(bundle["text/plain"], "Compared df_a with right.");
    // The plain-text line of the hook agrees with the line that the renderer draws.
    assert.equal(bundle["text/plain"], comparedCard(bundle[COMPARE_MIME], { asks: true }).line);
    const output = compareOutput(bundle[COMPARE_MIME]);
    assert.ok(output);
    assert.equal(output.session, session);
    assert.equal(output.count, 4);
    assert.ok("frame" in output.left && "frame" in output.right);
    assert.deepEqual(
      [output.left.name, output.left.kind, output.right.name],
      ["df_a", "polars.DataFrame", null],
    );
  });

  test("lets compare take a frame and a relative path, which the host reads as a mixed pair", () => {
    const display = [
      "import sys, types, json",
      "_ipython = types.ModuleType('IPython'); _display = types.ModuleType('IPython.display')",
      "_display.display = lambda bundle, raw=False: print(json.dumps(bundle))",
      "sys.modules['IPython'] = _ipython; sys.modules['IPython.display'] = _display",
    ].join("\n");
    const printed = python(
      display,
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print()",
      "import captain_grid, polars as pl",
      "df_clean = pl.DataFrame({'a': [1]})",
      "captain_grid.compare(df_clean, 'package.json')",
    );
    const bundle = JSON.parse(printed.trim().split("\n")[1]) as Record<string, unknown>;
    assert.equal(bundle["text/plain"], "Compared df_clean with package.json.");
    assert.equal(bundle["text/plain"], comparedCard(bundle[COMPARE_MIME], { asks: true }).line);
    const output = compareOutput(bundle[COMPARE_MIME]);
    assert.ok(output);
    assert.deepEqual(output.right, { path: `${HERE}/package.json` });
    assert.deepEqual(comparedPaths(output, { left: "/t/1.parquet" }, "analysis.ipynb [4]"), {
      left: "/t/1.parquet",
      right: `${HERE}/package.json`,
      names: { left: "df_clean · analysis.ipynb [4]" },
      snapshots: { left: true, right: false },
    });
  });
});

describe("a comparison output, read back", () => {
  const good = {
    id: "0a1b",
    session: "2c3d",
    count: 7,
    left: { frame: "4e5f", kind: "polars.LazyFrame", name: "df_before" },
    right: { frame: "6a7b", kind: "pandas.Series", name: null },
  };

  test("is taken as it is when it is well formed", () => {
    assert.deepEqual(compareOutput(good), good);
    assert.deepEqual(compareOutput({ ...good, count: null }), {
      ...good,
      count: null,
    });
  });

  test("is nothing when any of it is not what the hook writes", () => {
    for (const bad of [
      null,
      "text",
      { ...good, id: "'); import os; ('" },
      { ...good, session: 7 },
      { ...good, count: 1.5 },
      { ...good, left: undefined },
      { ...good, left: { ...good.left, frame: "x')" } },
      { ...good, right: { ...good.right, kind: "numpy.ndarray" } },
      { ...good, right: { ...good.right, name: "a\nb" } },
      { ...good, right: { ...good.right, name: "x".repeat(300) } },
    ]) {
      assert.equal(compareOutput(bad), undefined, JSON.stringify(bad));
    }
  });

  test("names each side by its variable and where it was taken, or by the side it is", () => {
    const output = compareOutput(good);
    assert.ok(output);
    assert.deepEqual(
      comparedPaths(output, { left: "/t/1.parquet", right: "/t/2.parquet" }, "analysis.ipynb [7]"),
      {
        left: "/t/1.parquet",
        right: "/t/2.parquet",
        names: {
          left: "df_before · analysis.ipynb [7]",
          right: "right · analysis.ipynb [7]",
        },
        snapshots: { left: true, right: true },
      },
    );
  });

  test("takes a file side as its absolute path, on either side", () => {
    const mixed = { ...good, right: { path: "/work/data/raw.parquet" } };
    assert.deepEqual(compareOutput(mixed), mixed);
    const files = {
      ...good,
      left: { path: "/a.csv" },
      right: { path: "/b.csv" },
    };
    assert.deepEqual(compareOutput(files), files);
  });

  test("is nothing when a file side is not an absolute path", () => {
    for (const path of ["data/raw.parquet", "", 7, null, "/a\0b", `/${"x".repeat(5000)}`]) {
      const bad = { ...good, right: { path } };
      assert.equal(compareOutput(bad), undefined, JSON.stringify(bad));
    }
  });

  test("a frame and a file: the frame side is a snapshot named by its variable, the file side a file", () => {
    const output = compareOutput({
      ...good,
      right: { path: "/work/data/raw.parquet" },
    });
    assert.ok(output);
    assert.deepEqual(comparedPaths(output, { left: "/t/1.parquet" }, "analysis.ipynb [7]"), {
      left: "/t/1.parquet",
      right: "/work/data/raw.parquet",
      names: { left: "df_before · analysis.ipynb [7]" },
      snapshots: { left: true, right: false },
    });
  });

  test("a file and a frame keep that order", () => {
    const output = compareOutput({
      ...good,
      left: { path: "/work/data/raw.parquet" },
    });
    assert.ok(output);
    assert.deepEqual(comparedPaths(output, { right: "/t/2.parquet" }, "analysis.ipynb [7]"), {
      left: "/work/data/raw.parquet",
      right: "/t/2.parquet",
      names: { right: "right · analysis.ipynb [7]" },
      snapshots: { left: false, right: true },
    });
  });

  test("two files are a comparison of two files, with no snapshot and no name", () => {
    const output = compareOutput({
      ...good,
      left: { path: "/a.csv" },
      right: { path: "/b.csv" },
    });
    assert.ok(output);
    assert.deepEqual(comparedPaths(output, {}, "analysis.ipynb [7]"), {
      left: "/a.csv",
      right: "/b.csv",
    });
  });

  test("to open again, the kernel must hold each frame side's frame, and nothing for a file side", () => {
    const frames = compareOutput(good);
    const mixed = compareOutput({ ...good, left: { path: "/work/data/raw.parquet" } });
    const files = compareOutput({ ...good, left: { path: "/a.csv" }, right: { path: "/b.csv" } });
    assert.ok(frames && mixed && files);
    assert.deepEqual(heldFrames(frames), [
      { id: "4e5f", session: "2c3d" },
      { id: "6a7b", session: "2c3d" },
    ]);
    assert.deepEqual(heldFrames(mixed), [{ id: "6a7b", session: "2c3d" }]);
    assert.deepEqual(heldFrames(files), []);
  });

  test("each side's frame is reached by its expression, as an output's is", () => {
    const output = compareOutput(good);
    assert.ok(output);
    const printed = python(
      installing(SOURCE, hookVersion(SOURCE), HERE),
      "print()",
      "_m = __import__('sys').modules['_captain_grid_display']",
      "_m.SESSION = '2c3d'",
      "_m._held['4e5f'] = __import__('polars').DataFrame({'a': [1, 2]})",
      `print(${heldExpression({ id: good.left.frame, session: output.session })}.shape)`,
    );
    assert.equal(printed.trim().split("\n")[1], "(2, 1)");
  });
});

describe("what an output carries, read back", () => {
  const good = {
    id: "0a1b",
    session: "2c3d",
    kind: "pandas.Series",
    rows: 3,
    columns: 1,
    count: null,
  };

  test("is taken as it is when it is well formed", () => {
    assert.deepEqual(frameOutput(good), good);
    assert.deepEqual(frameOutput({ ...good, count: undefined }), good);
  });

  test("is nothing when any of it is not what the hook writes", () => {
    for (const bad of [
      null,
      "text",
      { ...good, id: "'); import os; ('" },
      { ...good, session: 7 },
      { ...good, kind: "numpy.ndarray" },
      { ...good, rows: -0.5 },
      { ...good, columns: "1" },
      { ...good, count: 1.5 },
    ]) {
      assert.equal(frameOutput(bad), undefined, JSON.stringify(bad));
    }
  });
});

describe("installing in a kernel", () => {
  const encoder = new TextEncoder();
  const printed = (text: string): Output[] => [
    {
      items: [
        {
          mime: "application/vnd.code.notebook.stdout",
          data: encoder.encode(text),
        },
      ],
    },
  ];

  test("answers the session's id the kernel printed", async () => {
    const kernel: Kernel = {
      status: "idle",
      executeCode: () =>
        (async function* () {
          yield* printed("9f8e");
        })(),
    };
    assert.equal(await install(kernel, SOURCE, HERE), "9f8e");
  });

  test("fails, naming what it printed, when the kernel printed anything else", async () => {
    const kernel: Kernel = {
      status: "idle",
      executeCode: () =>
        (async function* () {
          yield* printed("NameError");
        })(),
    };
    await assert.rejects(install(kernel, SOURCE, HERE), /did not install: NameError/);
  });
});
