/**
 * The host's one router for the [[grid question]]s a grid asks, for a
 * comparison tab, a [[viewer]] tab and an [[output viewer]] alike (ADR-0073).
 *
 * It answers only the messages that carry an id, the two cancels, and the
 * `ping` of a waiting tab (ADR-0081), which it answers at once. What a
 * tab's lifecycle asks — ready, a read, a path, an apply, the divider — stays
 * with the tab, which hands every other message here first (`asksGrid`).
 *
 * **These things are written once, here:**
 *
 * - The reply under the question's id.
 * - The clipboard write for a copy and for Copy as Python. It is the host's
 *   clipboard, not the webview's. The webview can write only while its page
 *   has the focus, and the text comes from the engine after the press.
 * - No reply for a run the user cancelled. The grid stops waiting by itself.
 * - `failed` with the id and the failure as a sentence for each other
 *   failure, so the grid stops waiting and says why.
 *
 * **The tab keeps its own knowledge** (`current`): whether it has a handle,
 * the words of its refusal when it has none, and how it brings back a closed
 * engine. The router does not import `vscode`. The tab gives it `tell` and the
 * clipboard.
 *
 * A grid does not ask a question that its kind of tab cannot answer. A message
 * of that kind that arrives all the same gets no reply.
 */
import type {
  Cancellable,
  ComparisonQuestions,
  GridQuestions,
  ViewerQuestions,
} from "../engine/questions.ts";
import { CANCELLED, EngineError, sentence } from "../engine/errors.ts";
import type { FromView, ToView } from "./messages.ts";
import { CANCELS, type Cancel } from "./questions.ts";
import type { SaveFlow } from "./save-flow.ts";

/** What the grid asks that the router answers: a question with an id, a cancel, or a ping. */
export type GridAsked =
  | Extract<FromView, { id: number }>
  | Extract<FromView, { type: Cancel | "ping" }>;

/** The kind of run each cancel names: `CANCELS` read the other way. */
const CANCELLED_RUN = Object.fromEntries(
  Object.entries(CANCELS).map(([kind, type]) => [type, kind]),
) as Record<Cancel, Cancellable>;

/** Whether `message` cancels a run. */
function cancels(message: FromView): message is Extract<FromView, { type: Cancel }> {
  return Object.hasOwn(CANCELLED_RUN, message.type);
}

/** Whether `message` is the router's to answer, not the tab's. */
export function asksGrid(message: FromView): message is GridAsked {
  return "id" in message || cancels(message) || message.type === "ping";
}

/** A handle to ask, held while one question is answered. The router calls `release` after the reply or the failure. */
export type Lease<Q> = { handle: Q; release(): void };

/** What a tab gives the router. */
export type Asker<Q> = {
  /**
   * The handle to ask a question of, brought back first if the tab can; or a
   * throw whose words are the tab's refusal.
   */
  current(): Promise<Lease<Q>>;
  /** The handle open now, for a cancel, which brings nothing back to cancel. */
  running(): Q | undefined;
  /** Post to the grid. A grid not there to hear it is not a failure. */
  tell(message: ToView): unknown;
  /** Write the host's clipboard. */
  clipboard(text: string): PromiseLike<void>;
  /**
   * The tab's [[save as]] flow: the dialog, the notices and the refusals. A
   * tab with none refuses a save.
   */
  saving?: SaveFlow;
};

/** The words a tab with no save flow refuses a save in. */
const NO_SAVE = "This tab cannot save.";

/** The words a tab refuses a question in while it has nothing open. */
const NOTHING_OPEN = "Nothing is open yet.";

/** A comparison's `current`: its handle once it has opened, or its refusal. */
export async function opened<Q>(handle: Q | undefined): Promise<Lease<Q>> {
  if (handle === undefined) {
    throw new Error(NOTHING_OPEN);
  }
  return { handle, release: () => {} };
}

/** What a surface that can bring an engine back gives: an [[output viewer]]'s (`output-pool.ts`). */
export type Revival<Q> = {
  /** A handle for a question that found none, or nothing if there cannot be one. */
  revive(): Promise<Q | undefined>;
  /** Start one question's use of the handle. The function it returns ends that use. */
  use(handle: Q): () => void;
};

/**
 * A [[viewer]]'s `current`. It gives `handle`, or else the handle that
 * `revival` brings back. The lease is the revival's `use`. If there is no
 * handle, it refuses with the words of `failure`, or "Nothing is open yet."
 * It reads `failure` after the revival, because a failed revival can set it.
 */
export async function revived<Q>(
  handle: Q | undefined,
  revival: Revival<Q> | undefined,
  failure: () => string | undefined,
): Promise<Lease<Q>> {
  const asked = handle ?? (await revival?.revive());
  if (asked === undefined) {
    throw new Error(failure() ?? NOTHING_OPEN);
  }
  return { handle: asked, release: revival?.use(asked) ?? (() => {}) };
}

/** A comparison's router: what its grid asks, answered by `asker`'s handle. */
export function comparisonRouter(
  asker: Asker<ComparisonQuestions>,
): (message: GridAsked) => Promise<void> {
  return (message) => {
    if (message.type === "polars") {
      // A viewer's question: a comparison has no Copy as Python (ADR-0062).
      // Before it opens, it refuses it as it refuses each question. After, it
      // gets no reply.
      return ask(asker, message.id, async () => undefined);
    }
    if (message.type === "map") {
      return ask(asker, message.id, async (comparison) => ({
        type: "map",
        id: message.id,
        map: await comparison.map(message.buckets),
      }));
    }
    if (message.type === "seek") {
      return ask(asker, message.id, async (comparison) => ({
        type: "found",
        id: message.id,
        position: await comparison.seek(message.position, message.direction, message.lens),
      }));
    }
    if (message.type === "tally") {
      return ask(asker, message.id, async (comparison) => ({
        type: "tallied",
        id: message.id,
        tally: await comparison.tally(message.position, message.lens),
      }));
    }
    if (message.type === "filter") {
      return ask(asker, message.id, async (comparison) => {
        // Answered with no count: the bar's count reads the window's total (ADR-0062).
        const { left_out, holding } = await comparison.filter(message.lens);
        return { type: "filtered", id: message.id, rows: null, left_out, holding };
      });
    }
    return shared(asker, message);
  };
}

/** A [[viewer]]'s router, as `comparisonRouter` is. */
export function viewerRouter(asker: Asker<ViewerQuestions>): (message: GridAsked) => Promise<void> {
  return (message) => {
    if (message.type === "map" || message.type === "seek" || message.type === "tally") {
      // A comparison's alone: a viewer has no differences to walk.
      return Promise.resolve();
    }
    if (message.type === "polars") {
      return ask(asker, message.id, async (viewer) => {
        await asker.clipboard(await viewer.polars(message.lens));
        return { type: "copied", id: message.id };
      });
    }
    if (message.type === "filter") {
      return ask(asker, message.id, async (viewer) => ({
        type: "filtered",
        id: message.id,
        rows: await viewer.filter(message.lens),
      }));
    }
    return shared(asker, message);
  };
}

/**
 * The questions both kinds of tab answer the same way: a window, a position,
 * a step to a [[filter match]], a copy, the [[selection figures]], a column's stats, a [[save as]], the cancels, the ping, and the
 * grid's own text for the clipboard.
 */
function shared<Q extends GridQuestions<unknown>>(
  asker: Asker<Q>,
  message: Extract<
    GridAsked,
    {
      type:
        | "window"
        | "locate"
        | "match"
        | "copy"
        | "figures"
        | "stats"
        | "contents"
        | "save"
        | Cancel
        | "ping"
        | "clipboard";
    }
  >,
): Promise<void> {
  if (message.type === "clipboard") {
    return written(asker, message.id, message.text);
  }
  if (message.type === "ping") {
    // At once and with no engine work, so a long recomputation does not delay it (ADR-0081).
    asker.tell({ type: "pong" });
    return Promise.resolve();
  }
  if (cancels(message)) {
    asker.running()?.cancel(CANCELLED_RUN[message.type]);
    return Promise.resolve();
  }
  if (message.type === "stats") {
    return ask(asker, message.id, async (handle) => ({
      type: "stats",
      id: message.id,
      stats: await handle.stats(message.column, message.side, message.lens),
    }));
  }
  if (message.type === "figures") {
    return ask(asker, message.id, async (handle) => ({
      type: "figures",
      id: message.id,
      figures: await handle.figures(message),
    }));
  }
  if (message.type === "window") {
    return ask(asker, message.id, async (handle) => ({
      type: "window",
      id: message.id,
      json: await handle.window(message.start, message.count, message.lens),
    }));
  }
  if (message.type === "locate") {
    // The grid keeps a row by its alignment index, which in a viewer is the
    // row's number in the source (`viewer.ts`).
    return ask(asker, message.id, async (handle) => ({
      type: "position",
      id: message.id,
      position: await handle.locate(message.alignment_index, message.lens),
    }));
  }
  if (message.type === "match") {
    return ask(asker, message.id, async (handle) => ({
      type: "matched",
      id: message.id,
      answer: await handle.match(message.from, message.direction, message.shown, message.lens),
    }));
  }
  if (message.type === "contents" || message.type === "save") {
    return saved(asker, message);
  }
  return ask(asker, message.id, async (handle) => {
    await asker.clipboard(await handle.copy(message));
    return { type: "copied", id: message.id };
  });
}

/**
 * The grid's own `text` put on the clipboard, then `copied` told under `id`,
 * or `failed` with why. No handle is leased: no engine is asked.
 */
async function written<Q>(asker: Asker<Q>, id: number, text: string): Promise<void> {
  try {
    await asker.clipboard(text);
  } catch (failure) {
    return void asker.tell({ type: "failed", id, message: sentence(failure) });
  }
  asker.tell({ type: "copied", id });
}

/**
 * A [[save as]]: what it would hold, or the save itself, which the tab's flow
 * runs and says the end of. The lease stays until the save ends, so an engine
 * that can be closed is not closed under it.
 */
function saved<Q extends GridQuestions<unknown>>(
  asker: Asker<Q>,
  message: Extract<GridAsked, { type: "contents" | "save" }>,
): Promise<void> {
  return ask(asker, message.id, async (handle) => {
    const flow = asker.saving;
    if (!flow) {
      throw new Error(NO_SAVE);
    }
    if (message.type === "contents") {
      return {
        type: "contents",
        id: message.id,
        offer: flow.offer(await handle.contents(message.asked)),
      };
    }
    return {
      type: "saved",
      id: message.id,
      end: await flow.save(handle, message.asked, message.what, message.format),
    };
  });
}

/**
 * Ask the tab's handle, and tell the grid the reply under `id`. No reply is
 * told when `reply` gives none. The lease stays until the reply or the failure.
 */
async function ask<Q>(
  asker: Asker<Q>,
  id: number,
  reply: (handle: Q) => Promise<ToView | undefined>,
): Promise<void> {
  let lease: Lease<Q>;
  try {
    lease = await asker.current();
  } catch (failure) {
    return void asker.tell({ type: "failed", id, message: sentence(failure) });
  }
  try {
    const told = await reply(lease.handle);
    if (told !== undefined) {
      asker.tell(told);
    }
  } catch (failure) {
    if (failure instanceof EngineError && failure.code === CANCELLED) {
      // The user cancelled a filter run or a stats pass. They know what they
      // did, and the grid has stopped waiting, so nothing is said.
      return;
    }
    asker.tell({ type: "failed", id, message: sentence(failure) });
  } finally {
    lease.release();
  }
}
