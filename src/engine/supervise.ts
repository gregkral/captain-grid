/**
 * Starting one engine process for one tab, under the caller's cancellation.
 *
 * A comparison and a [[viewer]] are different questions asked of the same kind
 * of process, and they open the same way: resolve the environment, spawn, shake
 * hands, name the file (ADR-0018) — each step able to fail as one of the closed
 * set's codes, and a failure at any of them leaving no process running. What
 * this holds is the part of that which is about the process rather than the
 * question: when a cancel is honoured, and what it turns into.
 *
 * **Cancelling an opening tab kills its process** (ADR-0028). There is nothing
 * yet to keep live, so the blunt stop is also the complete one. It can arrive at
 * four moments, and each is handled where it lands: before the environment is
 * asked (so a caller that has changed its mind pays for nothing), while it is
 * being asked (so a first build of the environment is not waited out), after it has
 * answered (so no process is started at all), while the process is starting (a
 * kill), and after it has answered (a close, so no process outlives a tab that
 * is never going to open).
 */
import { environmentError } from "./environment.ts";
import type { Environment } from "./environment.ts";
import { EngineError, INTERNAL } from "./errors.ts";

/**
 * A caller's ability to stop a tab before it has finished opening.
 *
 * Shaped like VS Code's own `CancellationToken` so that the host's adapter is
 * three lines, and described structurally rather than imported because the
 * process lifecycle is the half of `src/engine/` that is testable without
 * VS Code.
 */
export type Cancellation = {
  readonly cancelled: boolean;
  /** Be told when the caller wants to stop. Answers with the way to stop listening. */
  onCancel(listener: () => void): () => void;
};

/**
 * A `Cancellation` the caller trips by hand: a comparison tab's Cancel, or the
 * tab closing, while its engine is still opening (ADR-0054).
 *
 * `cancelled` is set before anyone is told, which `supervise` already allows
 * for, and it is told once however many times it is tripped.
 */
export class Stop implements Cancellation {
  #cancelled = false;
  #listeners = new Set<() => void>();

  get cancelled(): boolean {
    return this.#cancelled;
  }

  onCancel(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  stop(): void {
    if (this.#cancelled) {
      return;
    }
    this.#cancelled = true;
    for (const listener of [...this.#listeners]) {
      listener();
    }
  }
}

/** One tab's engine, from the outside: something that starts on an interpreter and can be stopped. */
export type Supervised = {
  start(interpreter: string): Promise<void>;
  close(): void;
};

/**
 * Start what `make` builds on Captain Grid's environment, or fail as `stopped`.
 *
 * Nothing is returned until `start` has answered, so a caller that registers
 * what comes back registers nothing for a tab that failed to open.
 */
export async function supervise<T extends Supervised>(
  environment: () => Promise<Environment>,
  cancellation: Cancellation | undefined,
  make: () => T,
  stopped: () => EngineError,
): Promise<T> {
  // Before anything is asked of the world. Resolving the environment runs its
  // interpreter, which is not free, and a caller that has already changed its
  // mind should not pay for it.
  if (cancellation?.cancelled) {
    throw stopped();
  }
  // Raced against the cancel, because resolving can be a first build of the
  // managed environment, minutes long on a slow network: a caller that stops
  // waiting stops now, and the build carries on for whoever else needs it.
  const resolved = await unlessCancelled(environment(), cancellation);
  if (!resolved) {
    throw stopped();
  }
  if (resolved.state !== "ready") {
    throw environmentError(resolved);
  }
  // The environment is awaited, so this is the second of the four moments a
  // cancel can arrive at — and the last one where honouring it means starting
  // no process at all.
  if (cancellation?.cancelled) {
    throw stopped();
  }
  const started = make();
  // The third moment, and the only one that is not a check: while `start` is
  // in flight nothing here is running, so the stop has to arrive as a call.
  let killed = false;
  const listening = cancellation?.onCancel(() => {
    killed = true;
    started.close();
  });
  try {
    await started.start(resolved.interpreter);
    // The fourth: the engine answered and the caller changed its mind while
    // the answer was on its way. Closing here is what keeps a process from
    // outliving a tab that is never going to open — and it is said outright
    // rather than left to the listener above, because a `Cancellation` that
    // sets `cancelled` before it notifies would otherwise leak a process.
    if (cancellation?.cancelled) {
      started.close();
      throw stopped();
    }
  } catch (failure) {
    // Only the departure our own kill caused becomes `cancelled`. A failure
    // the engine had already diagnosed — a file it cannot read, a protocol it
    // does not speak — is something the user needs to be told even though they
    // stopped waiting, and relabelling it would post it into the one branch
    // that shows nothing. `start` has closed the tab's engine by the time we
    // are here either way, and closing twice is not an error.
    throw killed && departed(failure) ? stopped() : failure;
  } finally {
    listening?.();
  }
  return started;
}

/**
 * Whether a failure is the engine going away rather than the engine complaining.
 *
 * `EngineClient` reports a process that has gone as `internal`, which is the
 * shape a kill arrives in. Every other code in the closed set is a diagnosis
 * somebody made about the files or the environment (ADR-0018), and a diagnosis
 * survives the cancel that raced it.
 */
function departed(failure: unknown): boolean {
  return failure instanceof EngineError && failure.code === INTERNAL;
}

/** What `pending` answers, or nothing as soon as `cancellation` is pressed. */
async function unlessCancelled<T>(
  pending: Promise<T>,
  cancellation: Cancellation | undefined,
): Promise<T | undefined> {
  if (!cancellation) {
    return pending;
  }
  let stopListening: (() => void) | undefined;
  const pressed = new Promise<undefined>((resolve) => {
    stopListening = cancellation.onCancel(() => resolve(undefined));
  });
  try {
    return await Promise.race([pending, pressed]);
  } finally {
    stopListening?.();
  }
}
