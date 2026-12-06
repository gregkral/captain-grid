/**
 * What an interpreter actually is, asked of the interpreter itself.
 *
 * `provision.ts` can say where Captain Grid's environment lives; only running it can
 * say whether it runs, and whether polars is still in it. So this is one short
 * program, run once per comparison start and once after every build, whose
 * whole output is the JSON `resolveEnvironment` classifies. It is deliberately
 * a separate spawn from the engine's own start: ADR-0018 keeps the
 * environment's failures away from a comparison's, because "detecting them
 * while opening a 500,000-row workbook conflates a broken install with a
 * broken file".
 *
 * It imports nothing but the standard library, so a damaged environment
 * answers with what it lacks rather than with an import error. What it has it
 * answers with too, by version, which is what the log says when asked "which
 * polars is this running on" — a support question that should not need the user
 * to open a Python.
 */
import { execFile } from "node:child_process";
import type { ExecFileException } from "node:child_process";
import { REQUIRED_PACKAGES } from "./environment.ts";
import { describeExit } from "./process.ts";
import type { Probe } from "./environment.ts";

/** How long an interpreter gets to answer before it counts as unrunnable. */
export const PROBE_TIMEOUT_MS = 15_000;

/**
 * The program the interpreter runs, built from the one list of packages.
 *
 * `find_spec` asks whether a package is installed rather than whether it
 * imports, which is cheap where importing polars is not. A package that is
 * present and broken therefore reads as present here, and fails when the engine
 * itself imports it — where the traceback lands in the output channel, which is
 * what an output channel is for. A version is read from the installed
 * distribution's metadata, for the same reason: without importing it.
 */
export const PROBE_SOURCE = [
  "import json, sys, importlib.util, importlib.metadata",
  `names = ${JSON.stringify([...REQUIRED_PACKAGES])}`,
  "missing = []",
  "packages = {}",
  "for name in names:",
  "    try:",
  "        found = importlib.util.find_spec(name) is not None",
  "    except Exception:",
  "        found = False",
  "    if not found:",
  "        missing.append(name)",
  "        continue",
  "    try:",
  "        packages[name] = importlib.metadata.version(name)",
  "    except Exception:",
  "        pass",
  "sys.stdout.write(json.dumps({",
  '    "version": list(sys.version_info[:3]), "missing": missing, "packages": packages,',
  "}))",
].join("\n");

/** Running a command to completion and keeping what it wrote. */
export type Run = (
  command: string,
  args: string[],
) => Promise<{ code: number | null; stdout: string; stderr: string }>;

/**
 * What `interpreter` is, or nothing at all if it could not be run.
 *
 * Nothing is the honest answer to every way running it can fail — not on the
 * disk, not executable, not a Python, hung — because they are one state to the
 * user and one message: build the environment again.
 */
export async function probeInterpreter(interpreter: string, run: Run): Promise<Probe | undefined> {
  let finished;
  try {
    finished = await run(interpreter, ["-P", "-c", PROBE_SOURCE]);
  } catch {
    return undefined;
  }
  if (finished.code !== 0) {
    return undefined;
  }
  return readProbe(finished.stdout);
}

/** The probe's own output, or nothing if it is not what the probe writes. */
export function readProbe(stdout: string): Probe | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const { version, missing, packages } = parsed as {
    version?: unknown;
    missing?: unknown;
    packages?: unknown;
  };
  // Three parts, and only three: `sys.version_info` is five long and its last
  // two are a release level and a serial, so a program that one day sends the
  // whole tuple must still read here rather than read as unrunnable.
  if (!Array.isArray(version) || !version.slice(0, 3).every(isNumber) || version.length < 3) {
    return undefined;
  }
  if (!Array.isArray(missing) || !missing.every((name) => typeof name === "string")) {
    return undefined;
  }
  if (
    typeof packages !== "object" ||
    packages === null ||
    !Object.values(packages).every((found) => typeof found === "string")
  ) {
    return undefined;
  }
  return {
    version: { major: version[0], minor: version[1], micro: version[2] },
    missing: missing as string[],
    packages: packages as Record<string, string>,
  };
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * The real thing: run it, wait for it, and never let it hang the extension. What
 * it runs stops after `timeoutMs`.
 *
 * Every way running it can fail — not found, not executable, a non-zero exit,
 * the timeout — is one answer here, so the exit code only has to say whether it
 * worked. What a failure said on stderr is what `uv.ts` shows the user; one
 * that said nothing, or only whitespace, says instead how it ended, because a
 * uv.exe on a Windows runner that failed with "no output" left nothing to go on.
 *
 * `cwd` is the folder the command starts in: the extension's own, never a
 * workspace (ADR-0104).
 */
export function commandRunner(timeoutMs: number, cwd: string): Run {
  return (command, args) =>
    new Promise((resolve) => {
      const failed = (failure: ExecFileException, stdout = "", stderr = "") =>
        resolve({
          code: typeof failure.code === "number" ? failure.code : 1,
          stdout,
          stderr: stderr.trim() ? stderr : howItEnded(failure, timeoutMs),
        });
      try {
        execFile(
          command,
          args,
          { timeout: timeoutMs, windowsHide: true, cwd },
          (failure, stdout, stderr) =>
            failure ? failed(failure, stdout, stderr) : resolve({ code: 0, stdout, stderr }),
        );
      } catch (failure) {
        // `execFile` throws rather than calls back for some of them: a file
        // that is not a program at all (`ENOEXEC`) is one.
        failed(failure as ExecFileException);
      }
    });
}

/** How a command that printed nothing of use failed, from `execFile`'s error. */
function howItEnded(failure: ExecFileException, timeoutMs: number): string {
  // The timeout kills it, and only the timeout: nothing else here does.
  if (failure.killed) {
    return `did not answer within ${timeoutMs / 1000} seconds, so it was stopped`;
  }
  if (typeof failure.code === "number" || failure.signal) {
    return describeExit(
      typeof failure.code === "number" ? failure.code : null,
      failure.signal ?? null,
    );
  }
  // It never started: the error's own words, `spawn … ENOENT` and the like.
  return failure.message;
}
