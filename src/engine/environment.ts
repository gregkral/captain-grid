/**
 * Whether Captain Grid's Python environment can run the engine, and if not, why.
 *
 * The interpreter is the [[managed environment]]'s — Captain Grid's own, built by
 * `uv` under the extension's storage (ADR-0034) — and never a `python3` guessed
 * at on `PATH`, nor the user's own selection. Where it comes from is
 * `EnvironmentSources.activeInterpreter`, which finds the environment or
 * builds it (`provision.ts`); this file only classifies what it was handed.
 *
 * There are two states, because there is one thing to do about every way it
 * can fail: build it. The environment has the version written down and the
 * packages installed by being built, so a Python too old or a package missing
 * is not the user's to fix — the one is not asked about at all, and the other
 * is damage. Damage is repaired rather than reported: an environment that is
 * there and does not run, or runs without a package, is built again once
 * (`EnvironmentSources.repair`), because there is nothing for the user to do
 * about it and the rebuild is the same work the first build was. Only an
 * environment the rebuild could not make whole is said to the user.
 *
 * Nothing here spawns anything. What an interpreter turns out to be is a
 * `Probe`, and where a probe comes from is `probe.ts`'s question — which is
 * what lets every state above be exercised without an interpreter in that
 * state existing on the machine running the tests.
 */
import { ENVIRONMENT, EngineError, UNTRUSTED_FOLDER } from "./errors.ts";
import { PINNED_PACKAGES } from "./pins.ts";

/**
 * What the engine imports and the environment it runs in has to carry.
 *
 * The engine itself ships with the extension and runs off `PYTHONPATH`, so it
 * is never on this list: an environment holds the engine's dependencies, not
 * the engine. The names and their versions are `pins.ts`, which `make lock`
 * writes from the lock the `.vsix` ships (ADR-0034), so there is no second copy
 * here to fall out of step with it; `make lock-check` fails when `pins.ts` has.
 */
export const REQUIRED_PACKAGES = Object.keys(
  PINNED_PACKAGES,
) as readonly (keyof typeof PINNED_PACKAGES)[];

export type PythonVersion = { major: number; minor: number; micro: number };

/** What running an interpreter told us about it. */
export type Probe = {
  version: PythonVersion;
  /** Which of `REQUIRED_PACKAGES` it cannot import, in that order. */
  missing: string[];
  /** The installed version of each of `REQUIRED_PACKAGES` it has. */
  packages: Readonly<Record<string, string>>;
};

/**
 * An interpreter the engine can run in, or the reason it cannot.
 *
 * `unusable` covers no environment built, one that could not be built —
 * `reason` says why, in `describeBuilt`'s words — one built that will not run,
 * and one that runs without a package it was built with, which `missing`
 * names. All four leave the user one thing to do, which is have Captain Grid build
 * it, and splitting them would be a distinction with one action behind it; the
 * sentence is what differs.
 */
export type Environment =
  | {
      state: "ready";
      interpreter: string;
      version: PythonVersion;
      packages: Readonly<Record<string, string>>;
    }
  | { state: "unusable"; interpreter?: string; reason?: string; missing?: string[] };

/** Where an interpreter comes from, and what running it says — both injected. */
export type EnvironmentSources = {
  /**
   * The managed environment's interpreter, built first if there is none — or
   * why it could not be built, or nothing at all.
   */
  activeInterpreter: () => Promise<Located>;
  /** Build the environment again over one that is there and `broken`, and answer as `activeInterpreter` does. */
  repair: (broken: Environment) => Promise<Located>;
  probe: (interpreter: string) => Promise<Probe | undefined>;
};

/** An interpreter, why there is none, or nothing at all. */
type Located = string | { reason: string } | undefined;

/** The failure of an opening in a folder that is not trusted: what an agent reads (`reply.ts`). */
export function untrustedFolder(): EngineError {
  return new EngineError(
    UNTRUSTED_FOLDER,
    "This folder is not trusted. Ask the user to trust it (Manage Workspace Trust), then try again.",
  );
}

/**
 * `source`, with the trust gate of the engine in front of it (ADR-0104): the
 * viewer's and the comparison's openings both ask here before they spawn, and
 * setup does not, so a folder that is not trusted starts no engine and setup
 * still runs. `trusted` is injected, because nothing here imports `vscode`.
 *
 * This gate stops an engine. `compareVersions` in `extension.ts` has a second
 * check, because a comparison at a version reads through VS Code before it asks
 * for an engine.
 */
export function onlyWhenTrusted(
  trusted: () => boolean,
  source: EnvironmentSources["activeInterpreter"],
): EnvironmentSources["activeInterpreter"] {
  return async () => {
    if (!trusted()) {
      throw untrustedFolder();
    }
    return source();
  };
}

/**
 * Captain Grid's environment, classified into the one state that describes it —
 * repaired first, once, if it is there and broken.
 */
export async function resolveEnvironment(sources: EnvironmentSources): Promise<Environment> {
  const found = await classify(await sources.activeInterpreter(), sources.probe);
  if (found.state === "unusable" && found.interpreter) {
    return classify(await sources.repair(found), sources.probe);
  }
  return found;
}

/** What an interpreter, or the lack of one, turns out to be. */
async function classify(
  interpreter: Located,
  probe: EnvironmentSources["probe"],
): Promise<Environment> {
  if (!interpreter) {
    return { state: "unusable" };
  }
  if (typeof interpreter !== "string") {
    return { state: "unusable", reason: interpreter.reason };
  }
  const probed = await probe(interpreter);
  if (!probed) {
    return { state: "unusable", interpreter };
  }
  if (probed.missing.length > 0) {
    return { state: "unusable", interpreter, missing: probed.missing };
  }
  return { state: "ready", interpreter, version: probed.version, packages: probed.packages };
}

/**
 * The state as the wire says it: `environment`, the code ADR-0034 asked for,
 * whatever is wrong with it, because nothing about it is the user's
 * interpreter. `interpreter` is there when a build is, which is what makes the
 * offer a Rebuild rather than a Retry.
 */
export function environmentError(environment: Environment): EngineError {
  const unusable = environment.state === "unusable" ? environment : undefined;
  return new EngineError(ENVIRONMENT, describeEnvironment(environment), {
    interpreter: environment.interpreter,
    reason: unusable?.reason,
    packages: unusable?.missing,
  });
}

/**
 * The state as a sentence, naming what Captain Grid has and what it needs.
 *
 * Every one of them is about Captain Grid's environment, not the user's: there is
 * no interpreter for them to select and nothing for them to install, and a
 * sentence that suggested otherwise would send them to fix the wrong thing.
 */
export function describeEnvironment(environment: Environment): string {
  switch (environment.state) {
    case "ready": {
      const packages = Object.entries(environment.packages).map(
        ([name, version]) => `${name} ${version}`,
      );
      const using = packages.length ? ` with ${list(packages)}` : "";
      return `Captain Grid is using Python ${spell(environment.version)}${using}, at ${environment.interpreter}.`;
    }
    case "unusable":
      if (environment.interpreter) {
        return `${describeDamage(environment)} Build it again to repair it.`;
      }
      return environment.reason
        ? // `describeBuilt`'s sentence, so the notification says what the log did.
          `Could not build Captain Grid's Python environment: ${environment.reason}`
        : "Captain Grid's Python environment has not been built yet.";
  }
}

/**
 * What is wrong with an environment that is there, without what to do about
 * it: the log's line when Captain Grid is about to repair it on its own.
 */
export function describeDamage(environment: Environment): string {
  const at = `Captain Grid's Python environment at ${environment.interpreter}`;
  if (environment.state === "unusable" && environment.missing) {
    return `${at} is missing ${list(environment.missing)}.`;
  }
  return `${at} does not run.`;
}

/** `3.11.0`, the way a user reads a Python version. */
function spell(version: PythonVersion): string {
  return `${version.major}.${version.minor}.${version.micro}`;
}

/** `polars and fastexcel` — a sentence, not a JSON array. */
export function list(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
