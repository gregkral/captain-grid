/**
 * Building the [[managed environment]]: Captain Grid's own Python, made by `uv`.
 *
 * ADR-0034 gives Captain Grid a private environment holding one pinned CPython and
 * the shipped lock, and nothing else. It lives in the extension's global
 * storage — one per machine, because it is Captain Grid's and has nothing to do with
 * the folder that happens to be open — and building it is two `uv` runs: create
 * the environment on the pinned Python, which `uv` fetches as a standalone
 * CPython when the machine has none, then install the lock into it exactly.
 *
 * `install.ts` is the shape this follows, for the same three reasons written in
 * its header. The tool is run by its own path, the pinned `uv` that `uv.ts`
 * downloads into the same storage (ADR-0035), rather than trusted to `PATH`. Each command is spelled out before it runs,
 * because changing what is on someone's disk without saying how is not
 * something they can weigh. And everything `uv` writes streams to the log,
 * because no network, a proxy, a read-only storage directory or a platform with
 * no wheel is each legible in uv's own words and in nobody else's.
 *
 * **Nothing is half-built where the environment goes.** The build happens in a
 * staging directory beside it, and only a staging copy that `uv` finished and
 * the probe then read as the pinned Python carrying every package the engine
 * imports is moved into place. The probe asks only whether each package is
 * there: which version is `uv pip sync`'s to get right, because installing a
 * lock exactly is what it does. A build that fails, or is cancelled, removes its staging
 * copy, and the half-downloaded Python a killed `uv` leaves in its own temporary
 * directory; one killed with the whole extension host leaves both behind, and
 * neither trips the next build — `uv venv --clear` starts staging again from
 * nothing, and uv ignores what it did not finish downloading. The Python `uv` fetches
 * is kept under the same storage rather than in `uv`'s shared directory, so the
 * user's own `uv python uninstall` cannot pull it out from under the
 * environment, and `--managed-python` means a system Python of the same minor is
 * never what the environment stands on.
 *
 * **The environment is a cache of the pins, and says which.** A build writes
 * the pin set it was made from into the staging copy last, so the stamp moves
 * into place with the environment and is never there without it. On the way
 * in, `inspectEnvironment` compares that stamp with the pins this Captain Grid
 * ships: a Captain Grid updated to a newer polars finds its old environment stale
 * and builds again, rather than running on a polars it was not tested against.
 * An environment with no stamp is one this Captain Grid cannot vouch for, and is
 * built again too. The stamp lives in the environment rather than in workspace
 * state, because it is a fact about what is on the disk.
 *
 * Like the rest of `src/engine/`, this does not import `vscode`: the disk, the
 * process and the probe are handed in, which is what lets every way a build
 * ends be exercised without downloading a Python.
 */
import { access, readFile, rename, rm, writeFile } from "node:fs/promises";
import { posix, win32 } from "node:path";
import { list } from "./environment.ts";
import type { Probe } from "./environment.ts";
import { spellArgv } from "./streaming.ts";
import type { RunStreaming } from "./streaming.ts";
import type { ReportStep } from "./setup.ts";
import type { Cancellation } from "./supervise.ts";

/** Where the managed environment and everything it needs lives, under one storage directory. */
export type ManagedLayout = {
  /** The environment the engine runs in, present only once it is whole. */
  environment: string;
  /** Where a build happens, moved to `environment` when it has finished. */
  staging: string;
  /** The staging copy's interpreter, which the build installs into and checks. */
  staged: string;
  /** Where `uv` puts the standalone CPython it fetches. */
  pythons: string;
  /** Where `uv` writes a Python download before it is whole, left behind if uv is killed. */
  downloading: string;
  /** The environment's interpreter. */
  interpreter: string;
  /** The pin set the environment was built from, written by the build that made it. */
  stamp: string;
  /** Where the build writes the stamp, so that it moves into place with the environment. */
  stagedStamp: string;
  /** Held while a build runs, so that two windows never build at once (`provision.ts`). */
  buildLock: string;
};

/**
 * The layout under `storage` on `platform`, joined in that platform's own
 * separators rather than the host's, so that the layout a test asks of one
 * platform is that platform's wherever the test runs.
 */
export function managedLayout(storage: string, platform: string = process.platform): ManagedLayout {
  const { join } = pathOn(platform);
  const environment = join(storage, "environment");
  const staging = join(storage, "environment.building");
  return {
    environment,
    staging,
    staged: interpreterIn(staging, platform),
    pythons: join(storage, "python"),
    downloading: join(storage, "python", ".temp"),
    interpreter: interpreterIn(environment, platform),
    stamp: join(environment, STAMP),
    stagedStamp: join(staging, STAMP),
    buildLock: join(storage, "environment.lock"),
  };
}

/** The stamp's name inside an environment, beside `bin` and `lib`, where uv puts nothing of its own. */
const STAMP = "captain-grid-pins.json";

/** An environment's interpreter, which Windows keeps somewhere else. */
function interpreterIn(environment: string, platform: string): string {
  const { join } = pathOn(platform);
  return platform === "win32"
    ? join(environment, "Scripts", "python.exe")
    : join(environment, "bin", "python");
}

/** `node:path` as `platform` joins paths, which need not be how the host does. */
function pathOn(platform: string): typeof posix {
  return platform === "win32" ? win32 : posix;
}

/** What the environment is built on and holds: `pins.ts`, as `make lock` wrote it. */
export type Pins = { python: string; packages: Readonly<Record<string, string>> };

/** Everything a build needs to know, none of which it looks up for itself. */
export type BuildPlan = {
  /** The `uv` to build with, which `obtainUv` has already put in place and proved runs. */
  uv: string;
  layout: ManagedLayout;
  /** The shipped `pylock.engine.toml`. */
  lock: string;
  pins: Pins;
};

/** One command a build runs, and what it is for in the words progress shows. */
export type Step = {
  /** The setup step this command does. */
  name: "python" | "engine";
  label: string;
  /** What the step fetches when it is not already on the machine, named for a user who has no network. */
  downloads: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
};

/**
 * The two commands a build runs, in order.
 *
 * uv runs with the user's own configuration, because a proxy or a package
 * mirror is set there and a build that ignored it could not download anything.
 * The one setting that is overridden is `UV_PYTHON_DOWNLOADS`: a user who told
 * their own uv never to fetch a Python meant their projects, and fetching one
 * is the whole of what Captain Grid needs on a machine that has none.
 *
 * `--relocatable` because the environment is made under one name and moved to
 * another, and the only part of it that remembers its own path is what that
 * flag makes relative. `--preview-features pylock` because uv still calls
 * installing from a `pylock.toml` experimental and says so on every run, which
 * the user would otherwise read as something going wrong. `--only-binary :all:`
 * because the lock still lists each package's sdist beside its wheels, and a
 * platform with no wheel should fail saying so rather than try to compile
 * polars.
 */
export function buildSteps({ uv, layout, lock, pins }: BuildPlan): Step[] {
  const named = Object.entries(pins.packages).map(([name, version]) => `${name} ${version}`);
  return [
    {
      name: "python",
      label: `Creating an environment on Python ${pins.python}`,
      downloads: `Python ${pins.python}`,
      command: uv,
      args: [
        "venv",
        "--python",
        pins.python,
        "--managed-python",
        "--relocatable",
        "--clear",
        layout.staging,
      ],
      env: { UV_PYTHON_INSTALL_DIR: layout.pythons, UV_PYTHON_DOWNLOADS: "automatic" },
    },
    {
      name: "engine",
      label: `Installing ${named.join(", ")}`,
      downloads: list(named),
      command: uv,
      args: [
        "pip",
        "sync",
        "--preview-features",
        "pylock",
        "--python",
        layout.staged,
        "--only-binary",
        ":all:",
        lock,
      ],
    },
  ];
}

/**
 * A step as the user would have typed it, its environment variables first.
 *
 * A setting is quoted in its value and not as a whole: `"NAME=a b"` is a shell
 * looking for a program of that name, where `NAME="a b"` is the setting.
 */
export function spellStep(step: Step): string {
  const assignments = Object.entries(step.env ?? {}).map(
    ([name, value]) => `${name}=${spellArgv([value])}`,
  );
  return [...assignments, spellArgv([step.command, ...step.args])].join(" ");
}

/** What a build asks of the machine, so a test can answer instead. */
export type BuildSources = {
  run: RunStreaming;
  remove: (path: string) => Promise<void>;
  write: (path: string, text: string) => Promise<void>;
  /** Put `staged` where `environment` is, keeping the old one if that fails. */
  replace: (staged: string, environment: string) => Promise<void>;
  /** What an interpreter turns out to be: `probe.ts`'s `probeInterpreter`. */
  probe: (interpreter: string) => Promise<Probe | undefined>;
};

/**
 * The real disk. Directories cannot be swapped in one step, so `replace` moves
 * the old environment aside first and back again if the new one will not go
 * in: the moment with no environment at all is two renames long, and a rebuild
 * that fails to land leaves the one that worked.
 */
export const DISK: Omit<BuildSources, "run" | "probe"> = {
  remove: (path) => rm(path, { recursive: true, force: true }),
  write: (path, text) => writeFile(path, text),
  replace: async (staged, environment) => {
    const retired = `${environment}.old`;
    await rm(retired, { recursive: true, force: true });
    const had = await rename(environment, retired).then(
      () => true,
      (failure: NodeJS.ErrnoException) => {
        if (failure.code === "ENOENT") {
          return false;
        }
        throw failure;
      },
    );
    try {
      await rename(staged, environment);
    } catch (failure) {
      if (had) {
        await rename(retired, environment);
      }
      throw failure;
    }
    await rm(retired, { recursive: true, force: true });
  },
};

export type Built =
  | { state: "built"; interpreter: string; version: Probe["version"] }
  /** `offline`: it could not reach the internet to download what it needs. */
  | { state: "failed"; reason: string; offline?: true }
  | { state: "cancelled" };

/** How a build ended, in the sentence both the log and a notification say it with. */
export function describeBuilt(built: Built): string {
  if (built.state === "built") {
    const { major, minor, micro } = built.version;
    return `Built Captain Grid's Python environment: Python ${major}.${minor}.${micro} at ${built.interpreter}`;
  }
  if (built.state === "failed") {
    return `Could not build Captain Grid's Python environment: ${built.reason}`;
  }
  return "Canceled building Captain Grid's Python environment.";
}

/**
 * What uv says that is not for this environment's user: nobody activates it,
 * the engine is started on its interpreter by path, so uv's closing advice to
 * `source …/bin/activate` would be the one line in the log to act on and wrong.
 */
const ACTIVATE_ADVICE = /^Activate with:/;

/**
 * How uv says a request never reached the server: reqwest's words for a
 * connection refused, a name that did not resolve, a proxy that did not answer
 * or a timeout, and the same whether uv was fetching Python or a wheel. A
 * server that answered with an error (a 404, a mirror refusing) says something
 * else, and is not a network the user has to go and find.
 */
const UNREACHABLE = /error sending request for url/;

/**
 * Build the environment, or say in a sentence why it could not be built.
 *
 * `log` gets a line where the build begins, each command before it runs,
 * everything `uv` writes while it does, and a closing line with a mark that
 * says how it ended — uv's own output runs to dozens of lines, and the one
 * that matters must not read as more of it. `report` gets the Python step and
 * then the data engine step, each as it starts and ends: done, or failed where
 * the build stopped. It gets no bytes: when uv does not write to a terminal, it
 * says the size of each download as it starts and nothing more. An environment
 * already in place is replaced only by one that has been built and checked, so
 * a failed rebuild leaves the old one working.
 */
export async function buildEnvironment(
  plan: BuildPlan,
  sources: BuildSources,
  log: (text: string) => void,
  report: ReportStep,
  cancellation?: Cancellation,
): Promise<Built> {
  log("── Building Captain Grid's Python environment ──");
  const built = await attempt(plan, sources, log, report, cancellation);
  log(`${built.state === "built" ? "✔" : "✘"} ${describeBuilt(built)}`);
  return built;
}

/**
 * The build between its opening and closing lines, which hands back how it
 * ended rather than throwing, so that every way it ends gets a closing line.
 */
async function attempt(
  plan: BuildPlan,
  sources: BuildSources,
  log: (text: string) => void,
  report: ReportStep,
  cancellation?: Cancellation,
): Promise<Built> {
  const { layout, pins } = plan;
  let unreachable = false;
  const relay = (line: string) => {
    unreachable ||= UNREACHABLE.test(line);
    if (!ACTIVATE_ADVICE.test(line)) {
      log(line);
    }
  };
  /** The step that runs now, which is the one that failed if the build fails. */
  let current: Step["name"] = "python";
  // What a build that stops leaves behind is cleared, and clearing it cannot
  // change how the build ended: a cancel that cannot tidy up is still a cancel,
  // and the leftovers are ones the next build does not trip over.
  const abandon = async (built: Built): Promise<Built> => {
    if (built.state === "failed") {
      report({ step: current, state: "failed" });
    }
    for (const path of [layout.staging, layout.downloading]) {
      await sources.remove(path).catch((failure: unknown) => {
        log(`Could not clear ${path}: ${failure instanceof Error ? failure.message : failure}`);
      });
    }
    return built;
  };
  const cancelled = () => abandon({ state: "cancelled" });

  for (const step of buildSteps(plan)) {
    if (cancellation?.cancelled) {
      return cancelled();
    }
    // A step that got through despite a failed request says nothing about the next one.
    unreachable = false;
    current = step.name;
    report({ step: step.name, state: "now" });
    log(`$ ${spellStep(step)}`);
    let code: number | null;
    try {
      code = await sources.run(step.command, step.args, relay, { env: step.env, cancellation });
    } catch (failure) {
      const said = failure instanceof Error ? failure.message : String(failure);
      return abandon({ state: "failed", reason: `uv could not be started: ${said}.` });
    }
    if (cancellation?.cancelled) {
      return cancelled();
    }
    if (code !== 0 && unreachable) {
      // The one failure with something for the user to do that is not ours:
      // what Captain Grid needs, and that it could not get it.
      return abandon({
        state: "failed",
        reason:
          `it needs to download ${step.downloads} and could not reach the internet to do it. ` +
          "Connect to a network, or set up a proxy uv can use, and try again. The log has what uv said.",
        offline: true,
      });
    }
    if (code !== 0) {
      return abandon({
        state: "failed",
        reason: `uv exited with code ${code} while ${lowerFirst(step.label)}. The log has what uv said.`,
      });
    }
    // The data engine step ends only when what uv built has passed its check.
    if (step.name === "python") {
      report({ step: "python", state: "done" });
    }
  }

  report({ step: "engine", state: "now", checking: true });
  const probe = await sources.probe(layout.staged);
  if (cancellation?.cancelled) {
    return cancelled();
  }
  if (!probe) {
    return abandon({
      state: "failed",
      reason: "uv built an environment whose Python does not run.",
    });
  }
  const wrong = misbuilt(probe, pins);
  if (wrong) {
    return abandon({ state: "failed", reason: `uv built an environment that ${wrong}.` });
  }
  try {
    // Last into staging, so that a stamp is only ever beside a whole environment.
    await sources.write(layout.stagedStamp, stampOf(pins));
    await sources.replace(layout.staging, layout.environment);
  } catch (failure) {
    const said = failure instanceof Error ? failure.message : String(failure);
    return abandon({
      state: "failed",
      reason: `the environment could not be moved into place: ${said}.`,
    });
  }
  report({ step: "engine", state: "done" });
  return { state: "built", interpreter: layout.interpreter, version: probe.version };
}

/** How a finished build is not what the pins asked for, or nothing if it is. */
function misbuilt(probe: Probe, pins: Pins): string | undefined {
  const { major, minor, micro } = probe.version;
  const version = `${major}.${minor}.${micro}`;
  if (!`${version}.`.startsWith(`${pins.python}.`)) {
    return `runs Python ${version} rather than ${pins.python}`;
  }
  if (probe.missing.length) {
    return `is missing ${probe.missing.join(", ")}`;
  }
  return undefined;
}

/** What the build writes into the environment, and `inspectEnvironment` reads back. */
export function stampOf(pins: Pins): string {
  return `${JSON.stringify({ python: pins.python, packages: pins.packages }, null, 2)}\n`;
}

/** The pins a stamp names, or nothing if it is not a stamp. */
export function readStamp(text: string): Pins | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const { python, packages } = parsed as { python?: unknown; packages?: unknown };
  if (typeof python !== "string" || typeof packages !== "object" || packages === null) {
    return undefined;
  }
  if (!Object.values(packages).every((version) => typeof version === "string")) {
    return undefined;
  }
  return { python, packages: packages as Record<string, string> };
}

/**
 * Whether the environment on disk is the one these pins build.
 *
 * `stale` carries why, in a sentence for the log: which pins moved, so that
 * "which polars was this running on" has an answer after the rebuild too.
 */
export type Inspected =
  | { state: "current" }
  | { state: "absent" }
  | { state: "stale"; why: string };

/** What inspecting the environment asks of the disk. */
export type InspectSources = {
  read: (path: string) => Promise<string | undefined>;
  exists: (path: string) => Promise<boolean>;
};

export const INSPECT_DISK: InspectSources = {
  read: (path) => readFile(path, "utf8").catch(() => undefined),
  exists: (path) =>
    access(path).then(
      () => true,
      () => false,
    ),
};

/**
 * The environment on disk, against the pins this Captain Grid ships.
 *
 * Only the stamp is read: whether the environment runs is the probe's question,
 * asked when an engine is about to start on it, and one that is stamped and
 * broken is repaired there. An interpreter with no stamp beside it is an
 * environment an earlier Captain Grid built, or one damaged past saying what it is,
 * and either way not one to run on.
 */
export async function inspectEnvironment(
  layout: ManagedLayout,
  pins: Pins,
  sources: InspectSources,
): Promise<Inspected> {
  const text = await sources.read(layout.stamp);
  const stamped = text === undefined ? undefined : readStamp(text);
  if (!stamped) {
    if (text === undefined && !(await sources.exists(layout.interpreter))) {
      return { state: "absent" };
    }
    return {
      state: "stale",
      why: `Captain Grid's Python environment at ${layout.environment} does not say what it was built from, so Captain Grid is building it again.`,
    };
  }
  const moved = changes(stamped, pins);
  if (!moved.length) {
    return { state: "current" };
  }
  return {
    state: "stale",
    why: `Captain Grid's Python environment was built with ${list(moved.map(([was]) => was))}, and this Captain Grid runs on ${list(moved.map(([, now]) => now))}, so Captain Grid is building it again.`,
  };
}

/** Each pin that differs, as it was and as it is: `["polars 1.43.0", "polars 1.44.2"]`. */
function changes(stamped: Pins, pins: Pins): [string, string][] {
  const moved: [string, string][] = [];
  if (stamped.python !== pins.python) {
    moved.push([`Python ${stamped.python}`, `Python ${pins.python}`]);
  }
  const names = new Set([...Object.keys(stamped.packages), ...Object.keys(pins.packages)]);
  for (const name of names) {
    const was = stamped.packages[name];
    const now = pins.packages[name];
    if (was !== now) {
      moved.push([was ? `${name} ${was}` : `no ${name}`, now ? `${name} ${now}` : `no ${name}`]);
    }
  }
  return moved;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
