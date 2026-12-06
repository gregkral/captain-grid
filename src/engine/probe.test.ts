/**
 * The probe, over a fake interpreter and over the real one this repo develops on.
 *
 * What only this layer can be wrong about is the shape it hands upward: every
 * way an interpreter can refuse to answer has to arrive as one absent answer,
 * because `resolveEnvironment` turns exactly that into "build the environment
 * again". Which state a Probe lands in is `environment.test.ts`'s.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEV_PYTHON } from "./dev-python.ts";
import {
  PROBE_SOURCE,
  PROBE_TIMEOUT_MS,
  commandRunner,
  probeInterpreter,
  readProbe,
} from "./probe.ts";
import type { Run } from "./probe.ts";

const runCommand = commandRunner(PROBE_TIMEOUT_MS, tmpdir());

/** A `Run` that answers with exactly what it was built with. */
function answering(stdout: string, code = 0): Run {
  return async () => ({ code, stdout, stderr: "" });
}

describe("probeInterpreter", () => {
  test("reads the version, the missing packages and the versions of the rest", async () => {
    const probe = await probeInterpreter(
      "python",
      answering(
        '{"version": [3, 12, 1], "missing": ["fastexcel"], "packages": {"polars": "1.44.2"}}',
      ),
    );
    assert.deepEqual(probe, {
      version: { major: 3, minor: 12, micro: 1 },
      missing: ["fastexcel"],
      packages: { polars: "1.44.2" },
    });
  });

  test("runs the program on the interpreter it was given", async () => {
    const calls: Array<[string, string[]]> = [];
    await probeInterpreter("/opt/py/bin/python", async (command, args) => {
      calls.push([command, args]);
      return {
        code: 0,
        stdout: '{"version": [3, 12, 1], "missing": [], "packages": {}}',
        stderr: "",
      };
    });
    assert.deepEqual(calls, [["/opt/py/bin/python", ["-P", "-c", PROBE_SOURCE]]]);
  });

  test("answers with nothing when the interpreter cannot be run at all", async () => {
    const probe = await probeInterpreter("python", async () => {
      throw new Error("ENOENT");
    });
    assert.equal(probe, undefined);
  });

  test("answers with nothing when the interpreter exits non-zero", async () => {
    assert.equal(await probeInterpreter("python", answering("", 1)), undefined);
  });

  test("answers with nothing when what came back is not the probe's own output", async () => {
    assert.equal(await probeInterpreter("python", answering("Python 3.12.1\n")), undefined);
  });
});

describe("readProbe", () => {
  test("rejects JSON that is the wrong shape rather than half-reading it", () => {
    for (const written of [
      "null",
      "[]",
      '{"version": [3, 12]}',
      '{"version": ["3"]}',
      '{"version": [3, 12, 1], "missing": [], "packages": {"polars": 1}}',
    ]) {
      assert.equal(readProbe(written), undefined, written);
    }
  });

  test("accepts a version with more parts than it reads", () => {
    // `sys.version_info` is five long; the program sends three and a future
    // one sending all five must not read as unrunnable.
    const probe = readProbe('{"version": [3, 12, 1, "final", 0], "missing": [], "packages": {}}');
    assert.deepEqual(probe?.version, { major: 3, minor: 12, micro: 1 });
  });
});

describe("the probe program, run on a real interpreter", () => {
  test("says what this repo's own environment is", async (t) => {
    if (!existsSync(DEV_PYTHON)) {
      return t.skip(`no interpreter at ${DEV_PYTHON} — run \`uv sync\``);
    }
    const probe = await probeInterpreter(DEV_PYTHON, runCommand);
    assert.ok(probe, "the development interpreter answered the probe");
    assert.equal(probe.version.major, 3);
    assert.deepEqual(probe.missing, [], "the development environment has every package");
    assert.match(probe.packages.polars ?? "", /^\d+\.\d+/, "and says which polars it is");
  });
});

describe("the probe, in a folder that holds a file named like a module it imports", () => {
  test("still imports the real modules (-P keeps the working folder off the import path)", async (t) => {
    if (!existsSync(DEV_PYTHON)) {
      return t.skip(`no interpreter at ${DEV_PYTHON} — run \`uv sync\``);
    }
    const planted = mkdtempSync(join(tmpdir(), "cg-planted-"));
    for (const name of ["polars.py", "json.py"]) {
      writeFileSync(join(planted, name), "raise RuntimeError('planted')\n");
    }
    const probe = await probeInterpreter(DEV_PYTHON, commandRunner(PROBE_TIMEOUT_MS, planted));
    assert.ok(probe, "the probe answered although the folder holds a polars.py and a json.py");
    assert.match(probe.packages.polars ?? "", /^\d+\.\d+/);
  });

  test("starts the command in the working folder it was given", async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "cg-work-")));
    const ran = await commandRunner(PROBE_TIMEOUT_MS, folder)(process.execPath, [
      "-e",
      "process.stdout.write(process.cwd())",
    ]);
    assert.equal(ran.stdout, folder);
  });
});

/**
 * `runCommand` over real processes: Node itself, run with a script, so the
 * same program is there on every platform. A failure that printed nothing
 * still has to say how it ended, since that line is all the user sees of it.
 */
describe("runCommand, over a real process", () => {
  const node = (script: string): [string, string[]] => [process.execPath, ["-e", script]];

  test("answers with what the command printed when it worked", async () => {
    const ran = await runCommand(...node("process.stdout.write('uv 0.12.10')"));
    assert.deepEqual(ran, { code: 0, stdout: "uv 0.12.10", stderr: "" });
  });

  test("keeps what a failing command said on stderr", async () => {
    const ran = await runCommand(...node("process.stderr.write('broken'); process.exit(2)"));
    assert.equal(ran.code, 2);
    assert.equal(ran.stderr, "broken");
  });

  test("says what code a command that failed silently exited with", async () => {
    const ran = await runCommand(...node("process.exit(3)"));
    assert.equal(ran.code, 3);
    assert.equal(ran.stderr, "exited with code 3");
  });

  test("counts a line of whitespace on stderr as silence", async () => {
    const ran = await runCommand(...node("process.stderr.write('\\r\\n'); process.exit(4)"));
    assert.equal(ran.stderr, "exited with code 4");
  });

  test("says that a command that hung was stopped, and after how long", async () => {
    const ran = await commandRunner(300, tmpdir())(...node("setTimeout(() => {}, 10_000)"));
    assert.notEqual(ran.code, 0);
    assert.equal(ran.stderr, "did not answer within 0.3 seconds, so it was stopped");
  });

  test("says why a command that is not there did not start", async () => {
    const ran = await runCommand("/nowhere/uv", ["--version"]);
    assert.notEqual(ran.code, 0);
    assert.match(ran.stderr, /ENOENT/);
  });
});
