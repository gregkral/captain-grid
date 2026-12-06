/**
 * The extension host's end of the engine's wire: JSON-RPC 2.0, newline-delimited.
 *
 * ADR-0018 fixes the format and `engine/captain_grid_engine/protocol.py` is the
 * other end of it. This one is thin for the same reason that one is: it frames
 * messages, matches ids to answers, turns an error object back into an
 * `EngineError` a caller can branch on, and knows what to do when the process
 * on the far side stops existing. It holds no comparison logic and never reads
 * a window — the host relays that string to the webview, because cloning a
 * parsed object across `postMessage` measured 28 times the cost of the string
 * it came from (ADR-0011).
 *
 * **stdout is the protocol and stderr is the log.** Nothing here parses stderr;
 * it goes to the output channel whole, which is what makes an engine traceback
 * something a user can send us (ADR-0011). A stdout line that is not a message
 * follows it there rather than taking the session down: the engine promises not
 * to write one, and a broken promise is a thing to read, not to crash on.
 *
 * The pipes are behind `EngineChannels` rather than a `ChildProcess` so that
 * every framing case above — half a message, two messages, an answer that never
 * comes because the process died — is a test rather than a race.
 */
import { CANCELLED, EngineError, INTERNAL, asCode } from "./errors.ts";
import type { Cancellation } from "./supervise.ts";

/** The JSON-RPC version every message carries. */
export const VERSION = "2.0";

/** The notification a request's phases are sent in (ADR-0018). */
export const PROGRESS = "progress";

/** The notification the [[engine memory]] is sent in, in bytes, while sampling is on (ADR-0098). */
export const MEMORY = "memory";

/** The notification that turns the engine's sampling of its [[engine memory]] on or off. */
export const SAMPLING = "sampling";

/** The notification that asks the engine for one report of its [[engine memory]], now. */
export const SAMPLE = "sample";

/** The engine's [[engine memory]] now and the most since it started, in bytes. */
export type MemoryReport = { bytes: number; peak: number };

/**
 * A phase of a long `open`, and a fraction only where one is honest. A save
 * also says the rows it has written so far.
 */
export type Progress = { id: number; phase: string; fraction?: number; rows?: number };

/**
 * What each of ADR-0018's phases is called where the user reads it.
 *
 * A phase and never a percentage: calamine decodes a sheet in one opaque call,
 * so a bar across the read would be invented, and the user's question is
 * whether Captain Grid is working rather than how far through it is.
 */
export const PHASE_LABELS: Record<string, string> = {
  "reading-left": "Reading the left file",
  "reading-right": "Reading the right file",
  aligning: "Matching rows",
  indexing: "Finding the differences",
  reading: "Reading the file",
};

/** A phase as the user reads it, falling back to the wire's own word. */
export function phaseLabel(phase: string): string {
  return PHASE_LABELS[phase] ?? phase;
}

/** A save's progress, as `written` is told it: the rows written so far and their fraction. */
export function savingTold(
  written: ((rows: number, fraction: number | undefined) => void) | undefined,
): ((report: Progress) => void) | undefined {
  return (
    written &&
    ((report) => {
      if (report.rows !== undefined) {
        written(report.rows, report.fraction);
      }
    })
  );
}

/** A running engine reduced to what talking to it needs. */
export type EngineChannels = {
  /** Write to its stdin. Chunks, not lines — the client frames. */
  write(chunk: string): void;
  onStdout(listener: (chunk: string) => void): void;
  onStderr(listener: (chunk: string) => void): void;
  /** It ended, however it ended, said the way a message can say it. */
  onExit(listener: (reason: string) => void): void;
  kill(): void;
};

/** Where a client's two out-of-band streams go. */
export type EngineWatchers = {
  /** The engine's stderr, and one line for each recomputation (`TIMED`). */
  log(text: string): void;
  progress?(report: Progress): void;
  /** The engine's [[engine memory]] now, and its peak. */
  memory?(report: MemoryReport): void;
  /**
   * The process ended. Whether that is a crash or a closing tab is the
   * caller's to know — this layer only knows that it happened, and says so
   * once however it happened.
   */
  exit?(reason: string): void;
};

/**
 * The head of an answer, up to the point where its result begins.
 *
 * A window's rows are relayed to the webview as the string the engine wrote,
 * never as a parsed object (ADR-0011), and this is what makes that possible on
 * a wire where the result sits inside an envelope: match the envelope's head
 * and the result is the rest of the line, less its closing brace. The spacing
 * is loose because the two ends serialise with different defaults, and a
 * mismatch is not a failure — it falls back to parsing and re-encoding, which
 * is correct and merely slower.
 */
const ANSWER = /^\s*\{\s*"jsonrpc"\s*:\s*"2\.0"\s*,\s*"id"\s*:\s*(\d+)\s*,\s*"result"\s*:/;

/**
 * The recomputations: the requests that the log times, one line each (spec
 * "orphaned tab", ADR-0081). An open, an apply, a swap, a filter, and the
 * viewer's open and filter. A screen of rows and the other small requests
 * get no line, so the log stays readable while the user scrolls.
 */
const TIMED = new Set(["open", "profile", "exchange", "filter", "viewer/open", "viewer/filter"]);

/** One request that has gone out and not yet come back. */
type Pending = {
  resolve(result: unknown): void;
  reject(failure: EngineError): void;
};

export class EngineClient {
  #channels: EngineChannels;
  #watchers: EngineWatchers;
  #pending = new Map<number, Pending>();
  #buffer = "";
  #nextId = 1;
  #gone: string | undefined;
  /** Requests whose answer this layer hands on as text rather than reading. */
  #relayed = new Set<number>();
  /** Requests whose own progress goes to their caller, not to the watcher. */
  #told = new Map<number, (report: Progress) => void>();

  #clock: () => number;

  /** `clock` gives the time in ms for the log's durations. A test gives its own. */
  constructor(
    channels: EngineChannels,
    watchers: EngineWatchers,
    clock: () => number = () => performance.now(),
  ) {
    this.#channels = channels;
    this.#watchers = watchers;
    this.#clock = clock;
    channels.onStdout((chunk) => this.#receive(chunk));
    channels.onStderr((chunk) => watchers.log(chunk));
    channels.onExit((reason) => this.#end(reason));
  }

  /** Whether the process is still there to be asked anything. */
  get alive(): boolean {
    return this.#gone === undefined;
  }

  /**
   * Ask the engine something, and settle when it answers.
   *
   * A request to a process that has gone away fails immediately rather than
   * waiting for an answer that cannot arrive: an engine crash is one failed
   * comparison the user can retry (ADR-0011), and a comparison that hangs is
   * not one they can.
   */
  request<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    return this.start<T>(method, params).answer;
  }

  /**
   * Ask the engine something, and keep the id it went out under.
   *
   * The id is how a request is cancelled (ADR-0018), so a caller that may
   * change its mind needs it before the answer arrives rather than with it.
   */
  start<T>(method: string, params?: Record<string, unknown>): { id: number; answer: Promise<T> } {
    const id = this.#nextId;
    this.#nextId += 1;
    if (this.#gone !== undefined) {
      return { id, answer: Promise.reject(this.#departed(this.#gone)) };
    }
    const answer = new Promise<T>((resolve, reject) => {
      this.#pending.set(id, { resolve: resolve as (result: unknown) => void, reject });
      this.#channels.write(
        `${JSON.stringify({ jsonrpc: VERSION, id, method, ...(params ? { params } : {}) })}\n`,
      );
    });
    return { id, answer: TIMED.has(method) ? this.#timed(method, id, answer) : answer };
  }

  /**
   * `answer`, with one log line when it settles: the method, the id, how it
   * ended and how long it took. The line holds no params and no result, so
   * no cell value and no column name. A failure says only its code.
   */
  #timed<T>(method: string, id: number, answer: Promise<T>): Promise<T> {
    const started = this.#clock();
    const say = (end: string) =>
      this.#watchers.log(
        `${method} #${id} ${end} after ${Math.round(this.#clock() - started)} ms\n`,
      );
    return answer.then(
      (result) => {
        say("ended");
        return result;
      },
      (failure: unknown) => {
        const code = failure instanceof EngineError ? failure.code : INTERNAL;
        say(code === CANCELLED ? "was cancelled" : `failed (${code})`);
        throw failure;
      },
    );
  }

  /**
   * Ask the engine something that `cancellation` can stop: a cancel by its id
   * when it is tripped, and none once the answer is in. Its progress goes to
   * `progress`, where one is given, until the answer is in.
   */
  async cancellable<T>(
    method: string,
    params: Record<string, unknown>,
    cancellation: Cancellation | undefined,
    progress?: (report: Progress) => void,
  ): Promise<T> {
    const started = this.start<T>(method, params);
    if (progress) {
      this.#told.set(started.id, progress);
    }
    const cancel = () => this.notify("cancel", { id: started.id });
    if (cancellation?.cancelled) {
      cancel();
    }
    const stop = cancellation?.onCancel(cancel);
    try {
      return await started.answer;
    } finally {
      stop?.();
      this.#told.delete(started.id);
    }
  }

  /**
   * Tell the engine something it answers with nothing: `cancel`, `sampling` and `sample`.
   *
   * Nothing is written to a process that has gone, because there is nobody to
   * tell and nothing waiting to be released.
   */
  notify(method: string, params?: Record<string, unknown>): void {
    if (this.#gone !== undefined) {
      return;
    }
    this.#channels.write(`${JSON.stringify({ jsonrpc: VERSION, method, params })}\n`);
  }

  /**
   * Ask for something this layer relays rather than reads, and get it as JSON text.
   *
   * A window is the only such answer: it is the one message whose size grows
   * with what the user is looking at, and the host has no use for its contents
   * — cloning it parsed across `postMessage` measured 28 times the cost of the
   * string it came from (ADR-0011). So it is never parsed here.
   */
  requestRaw(method: string, params?: Record<string, unknown>): Promise<string> {
    const id = this.#nextId;
    this.#relayed.add(id);
    return this.request<string>(method, params).finally(() => this.#relayed.delete(id));
  }

  /** Stop the engine. One process per comparison, and it dies with the tab. */
  dispose(reason = "the comparison was closed"): void {
    if (this.#gone !== undefined) {
      return;
    }
    this.#channels.kill();
    this.#end(reason);
  }

  /** Chunks in, whole lines out. A message is a line; a line may be split. */
  #receive(chunk: string): void {
    this.#buffer += chunk;
    let newline = this.#buffer.indexOf("\n");
    while (newline >= 0) {
      const line = this.#buffer.slice(0, newline);
      this.#buffer = this.#buffer.slice(newline + 1);
      if (line.trim()) {
        this.#dispatch(line);
      }
      newline = this.#buffer.indexOf("\n");
    }
  }

  #dispatch(line: string): void {
    if (this.#relay(line)) {
      return;
    }
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      // The engine promises to write nothing but protocol JSON to stdout. A
      // broken promise is worth reading, so it goes where a user can read it.
      return this.#watchers.log(line.endsWith("\n") ? line : `${line}\n`);
    }
    if (typeof message !== "object" || message === null) {
      return this.#watchers.log(`${line}\n`);
    }
    const { id, method, result, error } = message as {
      id?: unknown;
      method?: unknown;
      result?: unknown;
      error?: unknown;
    };
    if (typeof method === "string") {
      return this.#notify(method, message as { params?: unknown });
    }
    if (typeof id !== "number") {
      return this.#watchers.log(`${line}\n`);
    }
    const waiting = this.#pending.get(id);
    if (!waiting) {
      // An answer to a request nobody is waiting for — a cancelled one, or a
      // second answer to the same id. Neither is worth failing a comparison.
      return this.#watchers.log(`unexpected answer to request ${id}\n`);
    }
    this.#pending.delete(id);
    const relayed = this.#relayed.delete(id);
    if (error !== undefined) {
      return waiting.reject(fromEnvelope(error));
    }
    // A relayed answer that took this path — an envelope written in an order
    // `ANSWER` does not recognise — is still owed a string by its caller.
    waiting.resolve(relayed ? JSON.stringify(result ?? null) : (result ?? null));
  }

  /**
   * Hand a relayed answer on as the text the engine wrote, without reading it.
   *
   * `false` when this is not one, which is every message but a window's answer.
   */
  #relay(line: string): boolean {
    const head = ANSWER.exec(line);
    if (!head) {
      return false;
    }
    const id = Number(head[1]);
    const waiting = this.#relayed.has(id) ? this.#pending.get(id) : undefined;
    if (!waiting) {
      return false;
    }
    const rest = line.slice(head[0].length).trim();
    if (!rest.endsWith("}")) {
      return false;
    }
    this.#pending.delete(id);
    this.#relayed.delete(id);
    waiting.resolve(rest.slice(0, -1).trim());
    return true;
  }

  #notify(method: string, message: { params?: unknown }): void {
    if (method === MEMORY) {
      return this.#memoryReported(message.params);
    }
    if (method !== PROGRESS) {
      return this.#watchers.log(`unknown notification ${method}\n`);
    }
    const params = (message.params ?? {}) as {
      id?: unknown;
      phase?: unknown;
      fraction?: unknown;
      rows?: unknown;
    };
    if (typeof params.id !== "number" || typeof params.phase !== "string") {
      return this.#watchers.log(`malformed progress notification\n`);
    }
    const report: Progress = {
      id: params.id,
      phase: params.phase,
      ...(typeof params.fraction === "number" ? { fraction: params.fraction } : {}),
      ...(typeof params.rows === "number" ? { rows: params.rows } : {}),
    };
    const told = this.#told.get(params.id);
    if (told) {
      return told(report);
    }
    this.#watchers.progress?.(report);
  }

  #memoryReported(params: unknown): void {
    const { bytes, peak } = (params ?? {}) as { bytes?: unknown; peak?: unknown };
    if (typeof bytes !== "number" || typeof peak !== "number") {
      return this.#watchers.log(`malformed memory notification\n`);
    }
    this.#watchers.memory?.({ bytes, peak });
  }

  /** The process is gone; nothing in flight can be answered any more. */
  #end(reason: string): void {
    if (this.#gone !== undefined) {
      return;
    }
    this.#gone = reason;
    const waiting = [...this.#pending.values()];
    this.#pending.clear();
    for (const one of waiting) {
      one.reject(this.#departed(reason));
    }
    this.#watchers.exit?.(reason);
  }

  #departed(reason: string): EngineError {
    return new EngineError(INTERNAL, `The Captain Grid engine ${reason}.`, { reason });
  }
}

/**
 * A JSON-RPC error object as the failure a front end branches on.
 *
 * The numeric code carries the transport and the domain code in `data` carries
 * the meaning, so it is the domain code that is read here and `-32603` that is
 * discarded (ADR-0018). Anything without one is `internal`, which is what the
 * closed set says to do with a failure that is none of its members.
 */
function fromEnvelope(error: unknown): EngineError {
  if (typeof error !== "object" || error === null) {
    return new EngineError(INTERNAL, "The Captain Grid engine failed without saying how.");
  }
  const { message, data } = error as { message?: unknown; data?: unknown };
  const detail = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  return new EngineError(
    asCode(detail.code),
    typeof message === "string" && message ? message : "The Captain Grid engine failed.",
    detail,
  );
}
