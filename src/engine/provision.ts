/**
 * The [[managed environment]]'s interpreter, found or built, once however many ask.
 *
 * `managed.ts` knows how to build the environment; this knows when. The engine
 * runs on nothing else (ADR-0034), so the first comparison on a fresh install
 * is the first thing that needs it, and building it then is what makes that
 * comparison possible at all. Every later one finds it on disk and builds
 * nothing — unless what is on disk was built from other pins than the ones this
 * Captain Grid ships (`inspectEnvironment`), which is an environment for some other
 * Captain Grid and is built again the same way.
 *
 * **One build, however many ask.** Two comparisons started together must not
 * build two environments: both would stage into the same directory, and one's
 * `uv venv --clear` would wipe the other's half-made environment. Within one
 * window, `Provisioner` holds the build in progress and everyone who asks while
 * it runs waits on it. Across windows — `globalStorageUri` is shared by every
 * window on the machine — `holdLock` holds a file beside the environment for as
 * long as a build runs, and a window that finds it held waits, then looks again
 * for the environment the other window has just built.
 *
 * Like the rest of `src/engine/`, this does not import `vscode`: the disk, the
 * lock and the build are handed in.
 */
import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { CANCELLED, EngineError } from "./errors.ts";
import { describeBuilt } from "./managed.ts";
import type { Built, Inspected } from "./managed.ts";
import type { SetupEnd, SetupEvent } from "./setup.ts";
import type { Cancellation } from "./supervise.ts";

/** An environment the engine can be started on, found or just built — or why there is none. */
export type Provided = { state: "present"; interpreter: string } | Built;

/** What provisioning asks of the machine, so a test can answer instead. */
export type ProvisionSources = {
  /** The environment on disk, against the pins this Captain Grid ships. */
  inspect: () => Promise<Inspected>;
  /**
   * Hold the build lock, telling `waiting` who has it if that means waiting.
   * Answers with the way to let go, or nothing if the wait was cancelled.
   */
  lock: (
    waiting: (holder: string) => void,
    cancellation?: Cancellation,
  ) => Promise<(() => Promise<void>) | undefined>;
  build: (cancellation?: Cancellation) => Promise<Built>;
};

export type ProvisionOptions = {
  /** Build even over an environment already there: what the build command asks for. */
  rebuild?: boolean;
  log?: (text: string) => void;
  /** Hears the setup begin, its wait for another window, and how it ended. */
  report?: (event: SetupEvent) => void;
  cancellation?: Cancellation;
};

/**
 * The environment at `interpreter`, built under the lock if it is not there.
 *
 * Whether it is there is asked again once the lock is held, because the wait
 * for the lock is a wait for another window's build, and what that build made
 * is what this one would have. It is also asked before the lock, for the kind
 * of setup: an `absent` environment is a fresh install, any other an update.
 * `report` hears that kind first and how the setup ended last; a throw ends
 * it with no report, for the caller to say.
 */
export async function provision(
  interpreter: string,
  sources: ProvisionSources,
  { rebuild = false, log, report, cancellation }: ProvisionOptions = {},
): Promise<Provided> {
  report?.({ kind: (await sources.inspect()).state === "absent" ? "fresh" : "update" });
  const provided = await provideLocked(interpreter, sources, rebuild, log, report, cancellation);
  report?.({ end: endOf(provided) });
  return provided;
}

/** `provision` between the setup's kind and its end. */
async function provideLocked(
  interpreter: string,
  sources: ProvisionSources,
  rebuild: boolean,
  log: ProvisionOptions["log"],
  report: ProvisionOptions["report"],
  cancellation: Cancellation | undefined,
): Promise<Provided> {
  let waited = false;
  const release = await sources.lock((holder) => {
    waited = true;
    report?.({ step: "waiting", state: "now" });
    log?.(`Waiting for ${holder}, which is building Captain Grid's Python environment.`);
  }, cancellation);
  if (!release) {
    return { state: "cancelled" };
  }
  if (waited) {
    report?.({ step: "waiting", state: "done" });
  }
  try {
    if (!rebuild) {
      const found = await sources.inspect();
      if (found.state === "current") {
        return { state: "present", interpreter };
      }
      if (found.state === "stale") {
        log?.(found.why);
      }
    }
    return await sources.build(cancellation);
  } finally {
    await release();
  }
}

/** How a setup ended, from what provisioning gave. */
function endOf(provided: Provided): SetupEnd {
  if (provided.state === "failed") {
    const { reason, offline } = provided;
    return { state: "failed", reason, ...(offline ? { offline } : {}) };
  }
  return provided.state === "cancelled" ? { state: "stopped" } : { state: "ready" };
}

/**
 * One window's way in to the environment, which never runs two builds at once.
 *
 * `run` is a whole provisioning, lock and setup progress included, and is only
 * called when nothing is already running: anyone who asks while it runs is
 * handed the same promise. Asking for the interpreter finds the environment
 * on disk without running anything, unless a build is in progress, in which
 * case what is on disk is about to be replaced and the build is what to wait
 * for.
 */
export class Provisioner {
  #interpreter: string;
  #current: () => Promise<boolean>;
  #run: (rebuild: boolean) => Promise<Provided>;
  #running: Promise<Provided> | undefined;

  constructor(
    interpreter: string,
    current: () => Promise<boolean>,
    run: (rebuild: boolean) => Promise<Provided>,
  ) {
    this.#interpreter = interpreter;
    this.#current = current;
    this.#run = run;
  }

  /** Whether a build is running in this window now. */
  get building(): boolean {
    return this.#running !== undefined;
  }

  /** The environment to start an engine on, building it first if there is none. */
  async interpreter(): Promise<Provided> {
    if (this.#running) {
      return this.#running;
    }
    if (await this.#current()) {
      return { state: "present", interpreter: this.#interpreter };
    }
    // Asked again after the await: a second caller that also found nothing
    // must join the first one's build, not start its own.
    return this.#running ?? this.#start(false);
  }

  /** Build now, over whatever is there — or join the build already running. */
  build(): Promise<Provided> {
    return this.#running ?? this.#start(true);
  }

  #start(rebuild: boolean): Promise<Provided> {
    const running = this.#run(rebuild).finally(() => {
      this.#running = undefined;
    });
    this.#running = running;
    return running;
  }
}

/**
 * What `EnvironmentSources.activeInterpreter` answers with, from how provisioning ended.
 *
 * A cancel is the user's, and a comparison waiting on the build ends on it the
 * way one cancelled while opening does (ADR-0028): as `cancelled`, which says
 * nothing. A failure is its reason, for `describeEnvironment` to say.
 */
export function located(provided: Provided): string | { reason: string } {
  if (provided.state === "cancelled") {
    throw new EngineError(CANCELLED, describeBuilt(provided));
  }
  if (provided.state === "failed") {
    return { reason: provided.reason };
  }
  return provided.interpreter;
}

/** How often a window waiting on another's build looks again. */
const LOCK_POLL_MS = 500;

/**
 * Hold the lock file at `path` for one build, across every window on the machine.
 *
 * The file holds the pid of the extension host that took it, and is made in
 * one step with that pid already inside — written beside it and hard-linked
 * into place, since a link fails where the name is taken — so nobody ever
 * reads a lock with no holder in it. A holder that has died, which a window
 * killed mid-build leaves behind, is taken over rather than waited for; two
 * windows taking over the same dead lock in the same instant could both come
 * away holding it, which is the one race left, and needs a dead window and two
 * live ones asking within milliseconds of each other. A pid
 * reused by some other process since would be waited on until cancelled; the
 * log names the file, and the pid, so that is a lock someone can find.
 *
 * Answers with the way to let go, or nothing if `cancellation` stopped the wait.
 */
export async function holdLock(
  path: string,
  waiting: (holder: string) => void,
  cancellation?: Cancellation,
  pollMs: number = LOCK_POLL_MS,
): Promise<(() => Promise<void>) | undefined> {
  await mkdir(dirname(path), { recursive: true });
  const mine = `${path}.${process.pid}.${randomUUID()}`;
  await writeFile(mine, String(process.pid));
  let said = false;
  try {
    for (;;) {
      if (cancellation?.cancelled) {
        return undefined;
      }
      try {
        await link(mine, path);
        return () => release(path);
      } catch (failure) {
        if ((failure as NodeJS.ErrnoException).code !== "EEXIST") {
          throw failure;
        }
      }
      const held = await readFile(path, "utf8").catch((failure: NodeJS.ErrnoException) => {
        if (failure.code === "ENOENT") {
          return undefined;
        }
        throw failure;
      });
      // Let go of since the link was tried: try again, and remove nothing, since
      // whoever took it in the meantime is alive.
      if (held === undefined) {
        continue;
      }
      const holder = Number.parseInt(held, 10);
      if (!alive(holder)) {
        await rm(path, { force: true });
        continue;
      }
      if (!said) {
        said = true;
        waiting(`the VS Code window with process ${holder} (it holds ${path})`);
      }
      await pause(pollMs, cancellation);
    }
  } finally {
    await rm(mine, { force: true });
  }
}

/**
 * Let go of the lock, if it is still this process's: one taken over as dead
 * by a window that thought so wrongly is that window's now, not ours to remove.
 */
async function release(path: string): Promise<void> {
  const held = await readFile(path, "utf8").catch(() => undefined);
  if (held === String(process.pid)) {
    await rm(path, { force: true });
  }
}

/** Whether a pid is a running process. Signal 0 asks without sending anything. */
function alive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (failure) {
    // EPERM is a process that is there and not ours to signal.
    return (failure as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Wait `ms`, or less if the wait is cancelled first. */
function pause(ms: number, cancellation?: Cancellation): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    const stop = cancellation?.onCancel(done);
    function done() {
      clearTimeout(timer);
      stop?.();
      resolve();
    }
  });
}
