/**
 * Starting the engine: the one place a real child process is named.
 *
 * The engine ships inside the extension and runs on Captain Grid's own managed
 * environment (ADR-0034), so the module is put on `PYTHONPATH` and run with
 * `-m` rather than installed. That is why `environment.ts` asks that
 * environment for polars and never for `captain-grid-engine`: the packages are what
 * the environment is built from, the engine is what the extension brings.
 *
 * Everything above this file talks to `EngineChannels`, which is four
 * functions, so the framing and lifetime rules in `client.ts` are testable
 * without a Python on the machine running the tests.
 */
import { spawn } from "node:child_process";
import { delimiter } from "node:path";
import type { EngineChannels } from "./client.ts";

/** What `python -m` is pointed at. `__main__.py` is its stdio entry point. */
export const ENGINE_MODULE = "captain_grid_engine";

/** The environment variable an engine reads its window's cache directory from (`cache.py`). */
export const CACHE_VARIABLE = "CAPTAIN_GRID_CACHE";

/**
 * Starting an engine, so that a caller can be handed a fake one. `cache` is the
 * window's [[normalised parquet]] directory (`cache.ts`); an engine given none
 * keeps one of its own. `variables` are added to its environment: the reading
 * settings (`settings.ts`'s `reading`).
 */
export type SpawnEngine = (
  interpreter: string,
  engineRoot: string,
  cache?: string,
  variables?: Record<string, string>,
) => EngineChannels;

/**
 * Run the engine on `interpreter`, with `engineRoot` on its import path.
 *
 * `-u` because a pipe is not a terminal: Python would otherwise buffer what the
 * engine writes, and a progress notification that arrives with the answer it
 * was reporting progress towards is not progress.
 *
 * `-P` keeps the current folder off the import path, so no file in a workspace
 * can replace a module the engine imports; `-I` would do it too, but would drop
 * the `PYTHONPATH` that puts the engine there. `cwd` is the extension's own
 * folder, never a workspace (ADR-0104).
 */
export const engineSpawner =
  (cwd: string): SpawnEngine =>
  (interpreter, engineRoot, cache, variables = {}) => {
    const inherited = process.env.PYTHONPATH;
    const child = spawn(interpreter, ["-P", "-u", "-m", ENGINE_MODULE], {
      cwd,
      env: {
        ...process.env,
        PYTHONPATH: inherited ? `${engineRoot}${delimiter}${inherited}` : engineRoot,
        ...(cache === undefined ? {} : { [CACHE_VARIABLE]: cache }),
        ...variables,
        // The wire is JSON and JSON is UTF-8. A Windows console default of cp1252
        // would mangle any header that is not ASCII on its way back.
        PYTHONIOENCODING: "utf-8",
      },
      windowsHide: true,
    });
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    // Writing to the stdin of a process that has just died raises EPIPE on the
    // stream, and an unhandled stream error takes the extension host with it —
    // which is the one thing ADR-0011 promises a crashed engine cannot do. It is
    // swallowed rather than reported because the exit that caused it is already
    // on its way, carrying the reason, and EPIPE only restates it.
    child.stdin?.on("error", () => {});
    return {
      write: (chunk) => child.stdin?.write(chunk),
      onStdout: (listener) => void child.stdout?.on("data", (chunk: string) => listener(chunk)),
      onStderr: (listener) => void child.stderr?.on("data", (chunk: string) => listener(chunk)),
      onExit: (listener) => {
        // Both, because either can be the end: `error` fires instead of `exit`
        // when the interpreter could not be started at all.
        child.once("error", (failure: Error) =>
          listener(`could not be started: ${failure.message}`),
        );
        child.once("exit", (code, signal) => listener(describeExit(code, signal)));
      },
      kill: () => void child.kill(),
    };
  };

/** How a process ended, in words a message can carry to the user. */
export function describeExit(code: number | null, signal: NodeJS.Signals | null): string {
  if (signal) {
    return `was stopped by ${signal}`;
  }
  return code === 0 ? "exited" : `exited with code ${code}`;
}
