/**
 * Building the managed environment, over a fake `uv` and a fake disk.
 *
 * What this layer can be wrong about is order and leftovers: the command is
 * shown before it runs, the environment only appears once it is whole, and a
 * build that fails or is cancelled leaves nothing a later one trips over. What
 * `uv` itself does with the arguments is uv's business, and a real build is
 * tens of megabytes of download, so it is not run here.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  DISK,
  buildEnvironment,
  buildSteps,
  inspectEnvironment,
  managedLayout,
  readStamp,
  spellStep,
  stampOf,
} from "./managed.ts";
import type { BuildSources, Built } from "./managed.ts";
import type { StepEvent } from "./setup.ts";
import type { Cancellation } from "./supervise.ts";
import type { Probe } from "./environment.ts";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const UV = "/storage/uv/0.12.10/uv";
const LOCK = "/ext/pylock.engine.toml";
const PINS = { python: "3.14", packages: { polars: "1.44.2", fastexcel: "0.21.0" } };
const LAYOUT = managedLayout("/storage", "darwin");
const HEALTHY: Probe = {
  version: { major: 3, minor: 14, micro: 7 },
  missing: [],
  packages: PINS.packages,
};

/** A switch the test flips, shaped like the host's token. */
function switchable(): Cancellation & { cancel(): void } {
  const listeners = new Set<() => void>();
  let cancelled = false;
  return {
    get cancelled() {
      return cancelled;
    },
    onCancel(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    cancel() {
      cancelled = true;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

/** Everything a build asks of the world, written down as it is asked. */
function recording(overrides: Partial<BuildSources> = {}) {
  const events: string[] = [];
  const sources: BuildSources = {
    run: async (command, args, onOutput) => {
      events.push(`run ${[command, ...args].join(" ")}`);
      onOutput(`uv said ${args[0]}`);
      return 0;
    },
    remove: async (path) => void events.push(`remove ${path}`),
    write: async (path) => void events.push(`write ${path}`),
    replace: async (from, to) => void events.push(`replace ${to} with ${from}`),
    probe: async (interpreter) => {
      events.push(`probe ${interpreter}`);
      return HEALTHY;
    },
    ...overrides,
  };
  return { events, sources };
}

function build(sources: BuildSources, cancellation?: Cancellation) {
  const logged: string[] = [];
  const reported: StepEvent[] = [];
  const built = buildEnvironment(
    { uv: UV, layout: LAYOUT, lock: LOCK, pins: PINS },
    sources,
    (text) => logged.push(text),
    (event) => reported.push(event),
    cancellation,
  );
  return { built, logged, reported };
}

/** Each reported step as `python now`, with `checking` when it says so. */
function steps(reported: StepEvent[]): string[] {
  return reported.map(({ step, state, checking }) =>
    [step, state, ...(checking ? ["checking"] : [])].join(" "),
  );
}

/** Why a build failed, or nothing if it did not. */
function reasonOf(built: Built): string {
  return built.state === "failed" ? built.reason : "";
}

/** Whether a failed build says it could not reach the internet. */
function offline(built: Built): boolean {
  return built.state === "failed" && built.offline === true;
}

describe("managedLayout", () => {
  test("keeps the environment, its staging copy and the Python it is built on apart", () => {
    assert.deepEqual(LAYOUT, {
      environment: "/storage/environment",
      staging: "/storage/environment.building",
      staged: "/storage/environment.building/bin/python",
      pythons: "/storage/python",
      downloading: "/storage/python/.temp",
      interpreter: "/storage/environment/bin/python",
      stamp: "/storage/environment/captain-grid-pins.json",
      stagedStamp: "/storage/environment.building/captain-grid-pins.json",
      buildLock: "/storage/environment.lock",
    });
  });

  test("finds the interpreter under Scripts on Windows", () => {
    assert.match(managedLayout("C:\\storage", "win32").interpreter, /Scripts[\\/]python\.exe$/);
  });
});

describe("buildSteps", () => {
  const [create, install] = buildSteps({ uv: UV, layout: LAYOUT, lock: LOCK, pins: PINS });

  test("creates the environment in staging, on the pinned Python, fetched into storage", () => {
    assert.equal(create.command, UV);
    assert.deepEqual(create.args, [
      "venv",
      "--python",
      "3.14",
      "--managed-python",
      "--relocatable",
      "--clear",
      LAYOUT.staging,
    ]);
    assert.deepEqual(create.env, {
      UV_PYTHON_INSTALL_DIR: LAYOUT.pythons,
      UV_PYTHON_DOWNLOADS: "automatic",
    });
  });

  test("installs exactly the shipped lock, from wheels only, into the staging interpreter", () => {
    assert.equal(install.command, UV);
    assert.deepEqual(install.args, [
      "pip",
      "sync",
      "--preview-features",
      "pylock",
      "--python",
      "/storage/environment.building/bin/python",
      "--only-binary",
      ":all:",
      LOCK,
    ]);
  });

  test("says what each step is for, in the words a progress notification shows", () => {
    assert.equal(create.label, "Creating an environment on Python 3.14");
    assert.equal(install.label, "Installing polars 1.44.2, fastexcel 0.21.0");
  });
});

describe("spellStep", () => {
  test("spells the step as it would be typed, environment first", () => {
    const [create] = buildSteps({ uv: UV, layout: LAYOUT, lock: LOCK, pins: PINS });
    assert.equal(
      spellStep(create),
      "UV_PYTHON_INSTALL_DIR=/storage/python UV_PYTHON_DOWNLOADS=automatic /storage/uv/0.12.10/uv venv --python 3.14 --managed-python " +
        "--relocatable --clear /storage/environment.building",
    );
  });

  test("quotes only the value of a setting with a space in it, so a shell still reads it as one", () => {
    const [create] = buildSteps({
      uv: UV,
      layout: managedLayout("/Application Support/captain-grid", "darwin"),
      lock: LOCK,
      pins: PINS,
    });
    assert.match(
      spellStep(create),
      /^UV_PYTHON_INSTALL_DIR="\/Application Support\/captain-grid\/python" /,
    );
  });

  test("quotes a path with a space in it", () => {
    const [, install] = buildSteps({
      uv: UV,
      layout: managedLayout("/Application Support/captain-grid", "darwin"),
      lock: LOCK,
      pins: PINS,
    });
    assert.match(
      spellStep(install),
      /"\/Application Support\/captain-grid\/environment\.building\/bin\/python"/,
    );
  });
});

describe("buildEnvironment", () => {
  test("builds in staging, checks it, and only then puts it where the environment goes", async () => {
    const { events, sources } = recording();
    const { built } = build(sources);
    assert.deepEqual(await built, {
      state: "built",
      interpreter: LAYOUT.interpreter,
      version: HEALTHY.version,
    });
    assert.deepEqual(events, [
      `run ${UV} venv --python 3.14 --managed-python --relocatable --clear ${LAYOUT.staging}`,
      `run ${UV} pip sync --preview-features pylock --python ${LAYOUT.staging}/bin/python --only-binary :all: ${LOCK}`,
      `probe ${LAYOUT.staging}/bin/python`,
      `write ${LAYOUT.stagedStamp}`,
      `replace ${LAYOUT.environment} with ${LAYOUT.staging}`,
    ]);
  });

  test("stamps the staging copy with the pins that built it, so the stamp moves in with it", async () => {
    const written: [string, string][] = [];
    const { sources } = recording({ write: async (path, text) => void written.push([path, text]) });
    await build(sources).built;
    assert.deepEqual(written, [[LAYOUT.stagedStamp, stampOf(PINS)]]);
    assert.deepEqual(readStamp(written[0][1]), PINS);
  });

  test("a stamp that cannot be written is a failure, and nothing is moved into place", async () => {
    const { events, sources } = recording({
      write: async () => {
        throw new Error("ENOSPC: no space left on device");
      },
    });
    const result = await build(sources).built;
    assert.equal(result.state, "failed");
    assert.match(reasonOf(result), /ENOSPC/);
    assert.ok(!events.some((event) => event.startsWith("replace")));
  });

  test("with no network, says what it was downloading and that it could not", async () => {
    const { sources } = recording({
      run: async (_command, args, onOutput) => {
        if (args[0] !== "venv") {
          return 0;
        }
        onOutput("error: Request failed after 3 retries in 9.4s");
        onOutput("  Caused by: Failed to download https://github.com/astral-sh/cpython.tar.gz");
        onOutput(
          "  Caused by: error sending request for url (https://github.com/astral-sh/cpython.tar.gz)",
        );
        onOutput("  Caused by: Connection refused (os error 61)");
        return 2;
      },
    });
    const built = await build(sources).built;
    const reason = reasonOf(built);
    assert.match(reason, /needs to download Python 3\.14/);
    assert.match(reason, /could not reach/);
    assert.doesNotMatch(reason, /exited with code/);
    assert.equal(offline(built), true);
  });

  test("with no network while installing, names the packages it could not download", async () => {
    const { sources } = recording({
      run: async (_command, args, onOutput) => {
        if (args[0] !== "pip") {
          return 0;
        }
        onOutput("  × Failed to download `polars==1.44.2`");
        onOutput("  ├─▶ error sending request for url");
        return 1;
      },
    });
    const reason = reasonOf(await build(sources).built);
    assert.match(reason, /needs to download polars 1\.44\.2 and fastexcel 0\.21\.0/);
  });

  test("a failed request in a step that succeeded does not name the next step's failure", async () => {
    const { sources } = recording({
      run: async (_command, args, onOutput) => {
        if (args[0] === "venv") {
          onOutput("warning: error sending request for url (retried)");
          return 0;
        }
        return 1;
      },
    });
    const built = await build(sources).built;
    assert.match(reasonOf(built), /uv exited with code 1/);
    assert.equal(offline(built), false);
  });

  test("a failure that is not the network is uv's exit, not a network sentence", async () => {
    const { sources } = recording({
      run: async (_command, _args, onOutput) => {
        onOutput("error: No solution found: no wheel for this platform");
        return 1;
      },
    });
    const built = await build(sources).built;
    assert.match(reasonOf(built), /uv exited with code 1/);
    assert.equal(offline(built), false);
  });

  test("hands uv the storage directory to fetch Python into", async () => {
    const environments: (Record<string, string> | undefined)[] = [];
    const { sources } = recording({
      run: async (_command, _args, _onOutput, options) => {
        environments.push(options?.env);
        return 0;
      },
    });
    await build(sources).built;
    assert.deepEqual(environments[0], {
      UV_PYTHON_INSTALL_DIR: LAYOUT.pythons,
      UV_PYTHON_DOWNLOADS: "automatic",
    });
  });

  test("logs each command before running it, and uv's own words after", async () => {
    const { sources } = recording();
    const { built, logged } = build(sources);
    await built;
    assert.match(
      logged[1],
      /^\$ UV_PYTHON_INSTALL_DIR=\S+ UV_PYTHON_DOWNLOADS=automatic \/storage\/uv\/0\.12\.10\/uv venv /,
    );
    assert.equal(logged[2], "uv said venv");
    assert.match(logged[3], /^\$ \/storage\/uv\/0\.12\.10\/uv pip sync /);
    assert.equal(logged[4], "uv said pip");
  });

  test("the log says where a build begins and how it ended", async () => {
    const { sources } = recording();
    const { built, logged } = build(sources);
    await built;
    assert.equal(logged[0], "── Building Captain Grid's Python environment ──");
    assert.equal(
      logged.at(-1),
      `✔ Built Captain Grid's Python environment: Python 3.14.7 at ${LAYOUT.interpreter}`,
    );
  });

  test("a failed build ends the log saying so, and why", async () => {
    const { sources } = recording({ run: async () => 1 });
    const { built, logged } = build(sources);
    await built;
    assert.match(
      logged.at(-1) ?? "",
      /^✘ Could not build Captain Grid's Python environment: uv exited with code 1 /,
    );
  });

  test("a cancelled build ends the log saying so", async () => {
    const cancellation = switchable();
    cancellation.cancel();
    const { sources } = recording();
    const { built, logged } = build(sources, cancellation);
    await built;
    assert.equal(logged.at(-1), "✘ Canceled building Captain Grid's Python environment.");
  });

  test("a build that cannot be moved into place still ends the log, and clears staging", async () => {
    const { events, sources } = recording({
      replace: async () => {
        throw new Error("EACCES: permission denied");
      },
    });
    const { built, logged } = build(sources);
    const result = await built;
    assert.equal(result.state, "failed");
    assert.match(logged.at(-1) ?? "", /^✘ Could not build .*EACCES/);
    assert.deepEqual(events.slice(-2), [
      `remove ${LAYOUT.staging}`,
      `remove ${LAYOUT.downloading}`,
    ]);
  });

  test("leaves out uv's advice to activate an environment nobody activates", async () => {
    const { sources } = recording({
      run: async (_command, _args, onOutput) => {
        onOutput("Creating virtual environment at: /storage/environment.building");
        onOutput("Activate with: source 'storage/environment.building/bin/activate'");
        return 0;
      },
    });
    const { built, logged } = build(sources);
    await built;
    assert.ok(logged.some((line) => line.startsWith("Creating virtual environment")));
    assert.ok(!logged.some((line) => line.startsWith("Activate with")));
  });

  test("reports the Python step and then the data engine step, each now and then done", async () => {
    const { sources } = recording();
    const { built, reported } = build(sources);
    await built;
    assert.deepEqual(steps(reported), [
      "python now",
      "python done",
      "engine now",
      "engine now checking",
      "engine done",
    ]);
  });

  test("reports no bytes for the Python and package downloads, which uv does not count in a pipe", async () => {
    const { sources } = recording();
    const { built, reported } = build(sources);
    await built;
    assert.ok(
      reported.every(({ received, total }) => received === undefined && total === undefined),
    );
  });

  test("a step that fails is reported failed, and no later step starts", async () => {
    const { sources } = recording({ run: async (_, args) => (args[0] === "venv" ? 1 : 0) });
    const { built, reported } = build(sources);
    await built;
    assert.deepEqual(steps(reported), ["python now", "python failed"]);
  });

  test("an environment that fails its check fails the data engine step", async () => {
    const { sources } = recording({ probe: async () => undefined });
    const { built, reported } = build(sources);
    await built;
    assert.deepEqual(steps(reported).slice(-2), ["engine now checking", "engine failed"]);
  });

  test("a cancelled step is not reported failed", async () => {
    const cancellation = switchable();
    const { sources } = recording({
      run: async () => {
        cancellation.cancel();
        return null;
      },
    });
    const { built, reported } = build(sources, cancellation);
    await built;
    assert.deepEqual(steps(reported), ["python now"]);
  });

  test("a failing step stops the build, clears staging, and leaves the environment alone", async () => {
    const { events, sources } = recording({
      run: async (command, args) => {
        events.push(`run ${[command, ...args].join(" ")}`);
        return args[0] === "pip" ? 2 : 0;
      },
    });
    const { built } = build(sources);
    const result = await built;
    assert.equal(result.state, "failed");
    assert.match(
      reasonOf(result),
      /uv exited with code 2 while installing polars 1\.44\.2, fastexcel 0\.21\.0/,
    );
    assert.deepEqual(events.slice(2), [`remove ${LAYOUT.staging}`, `remove ${LAYOUT.downloading}`]);
  });

  test("a uv that cannot be started is a failure that says so", async () => {
    const { events, sources } = recording({
      run: async () => {
        throw new Error("spawn EACCES");
      },
    });
    const result = await build(sources).built;
    assert.equal(result.state, "failed");
    assert.match(reasonOf(result), /uv could not be started: spawn EACCES/);
    assert.deepEqual(events, [`remove ${LAYOUT.staging}`, `remove ${LAYOUT.downloading}`]);
  });

  test("an environment that does not carry the pins is a failure, not a success", async () => {
    const { events, sources } = recording({
      probe: async () => ({ ...HEALTHY, missing: ["fastexcel"] }),
    });
    const result = await build(sources).built;
    assert.equal(result.state, "failed");
    assert.match(reasonOf(result), /fastexcel/);
    assert.ok(!events.some((event) => event.startsWith("replace")));
    assert.deepEqual(events.slice(-2), [
      `remove ${LAYOUT.staging}`,
      `remove ${LAYOUT.downloading}`,
    ]);
  });

  test("an environment on another Python than the pin is a failure", async () => {
    const { sources } = recording({
      probe: async () => ({ ...HEALTHY, version: { major: 3, minor: 13, micro: 1 } }),
    });
    const result = await build(sources).built;
    assert.equal(result.state, "failed");
    assert.match(reasonOf(result), /3\.13\.1.*3\.14/);
  });

  test("an interpreter that does not run is a failure", async () => {
    const { sources } = recording({ probe: async () => undefined });
    const result = await build(sources).built;
    assert.equal(result.state, "failed");
  });

  test("cancelling mid-step stops uv, runs nothing more, and clears staging", async () => {
    const cancellation = switchable();
    const handed: (Cancellation | undefined)[] = [];
    const { events, sources } = recording({
      run: async (command, args, _onOutput, options) => {
        events.push(`run ${[command, ...args].join(" ")}`);
        handed.push(options?.cancellation);
        cancellation.cancel();
        // What a killed uv answers with: no exit code, because a signal stopped it.
        return null;
      },
    });
    const result = await build(sources, cancellation).built;
    assert.deepEqual(result, { state: "cancelled" });
    assert.equal(handed[0], cancellation);
    assert.deepEqual(events.slice(1), [`remove ${LAYOUT.staging}`, `remove ${LAYOUT.downloading}`]);
  });

  test("a build cancelled before it starts runs nothing", async () => {
    const cancellation = switchable();
    cancellation.cancel();
    const { events, sources } = recording();
    const result = await build(sources, cancellation).built;
    assert.deepEqual(result, { state: "cancelled" });
    assert.ok(!events.some((event) => event.startsWith("run")));
  });

  test("cancelling after uv has finished still leaves the old environment in place", async () => {
    const cancellation = switchable();
    const { events, sources } = recording({
      probe: async () => {
        cancellation.cancel();
        return HEALTHY;
      },
    });
    const result = await build(sources, cancellation).built;
    assert.deepEqual(result, { state: "cancelled" });
    assert.deepEqual(events.slice(-2), [
      `remove ${LAYOUT.staging}`,
      `remove ${LAYOUT.downloading}`,
    ]);
  });

  test("a staging copy that cannot be cleared away does not turn a cancel into a failure", async () => {
    const cancellation = switchable();
    cancellation.cancel();
    const { sources } = recording({
      remove: async () => {
        throw new Error("EACCES: permission denied");
      },
    });
    const { built, logged } = build(sources, cancellation);
    assert.deepEqual(await built, { state: "cancelled" });
    assert.ok(logged.some((line) => line.includes("EACCES")));
  });
});

describe("inspectEnvironment", () => {
  /** A disk holding exactly these files. */
  function disk(files: Record<string, string>) {
    return {
      read: async (path: string) => files[path],
      exists: async (path: string) => path in files,
    };
  }

  test("is current when the stamp is the pins this Captain Grid ships", async () => {
    const found = await inspectEnvironment(
      LAYOUT,
      PINS,
      disk({ [LAYOUT.interpreter]: "", [LAYOUT.stamp]: stampOf(PINS) }),
    );
    assert.deepEqual(found, { state: "current" });
  });

  test("is absent when nothing has been built", async () => {
    assert.deepEqual(await inspectEnvironment(LAYOUT, PINS, disk({})), { state: "absent" });
  });

  test("is stale when a different pin set built it, and says what moved", async () => {
    const older = { python: "3.14", packages: { polars: "1.43.0", fastexcel: "0.21.0" } };
    const found = await inspectEnvironment(
      LAYOUT,
      PINS,
      disk({ [LAYOUT.interpreter]: "", [LAYOUT.stamp]: stampOf(older) }),
    );
    assert.equal(found.state, "stale");
    assert.match(found.state === "stale" ? found.why : "", /polars 1\.43\.0.*polars 1\.44\.2/);
    assert.doesNotMatch(found.state === "stale" ? found.why : "", /fastexcel/);
  });

  test("is stale when the Python pin moved", async () => {
    const older = { ...PINS, python: "3.13" };
    const found = await inspectEnvironment(
      LAYOUT,
      PINS,
      disk({ [LAYOUT.interpreter]: "", [LAYOUT.stamp]: stampOf(older) }),
    );
    assert.equal(found.state, "stale");
    assert.match(found.state === "stale" ? found.why : "", /Python 3\.13.*Python 3\.14/);
  });

  test("is stale when an environment is there with no stamp, or one it cannot read", async () => {
    for (const stamp of [undefined, "not json", "{}"]) {
      const files: Record<string, string> = { [LAYOUT.interpreter]: "" };
      if (stamp !== undefined) {
        files[LAYOUT.stamp] = stamp;
      }
      const found = await inspectEnvironment(LAYOUT, PINS, disk(files));
      assert.equal(found.state, "stale", String(stamp));
    }
  });
});

describe("DISK.replace", () => {
  function storage() {
    const root = mkdtempSync(join(tmpdir(), "captain-grid-managed-"));
    const staged = join(root, "environment.building");
    mkdirSync(staged);
    writeFileSync(join(staged, "marker"), "new");
    return { root, staged, environment: join(root, "environment") };
  }

  test("puts the staging copy where the environment goes when there is none yet", async () => {
    const { root, staged, environment } = storage();
    await DISK.replace(staged, environment);
    assert.equal(readFileSync(join(environment, "marker"), "utf8"), "new");
    assert.ok(!existsSync(staged));
    assert.ok(!existsSync(join(root, "environment.old")));
  });

  test("replaces an environment already there, and leaves nothing of the old one", async () => {
    const { root, staged, environment } = storage();
    mkdirSync(environment);
    writeFileSync(join(environment, "marker"), "old");
    await DISK.replace(staged, environment);
    assert.equal(readFileSync(join(environment, "marker"), "utf8"), "new");
    assert.ok(!existsSync(join(root, "environment.old")));
  });

  test("keeps the old environment when the new one cannot be moved in", async () => {
    const { root, environment } = storage();
    mkdirSync(environment);
    writeFileSync(join(environment, "marker"), "old");
    await assert.rejects(DISK.replace(join(root, "nowhere"), environment));
    assert.equal(readFileSync(join(environment, "marker"), "utf8"), "old");
  });
});
