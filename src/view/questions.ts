/**
 * The grid's side of the [[grid question]]s: one typed object that asks the
 * host and settles each answer by its id (ADR-0073).
 *
 * It owns the id counter and the questions that wait on an answer. `main.ts`
 * asks through it and builds no message with an id, and its `receive` gives
 * each message here first (`answer`). An answer whose id is not waiting is
 * dropped, so an answer that arrives after a reload is not a failure.
 *
 * A tab asks one kind's questions, decided once from its grid: a comparison's
 * (`comparison`) or a [[viewer]]'s (`viewer`). The wire is the host router's
 * (`router.ts`) and does not change.
 *
 * Nothing here touches the DOM, so a test drives it with a fake `postMessage`.
 */
import type { FilterRun } from "../engine/comparison.ts";
import type {
  Cancellable,
  ComparisonQuestions,
  GridQuestions,
  SaveAsked,
  SaveFormat,
  SaveWhat,
  ViewerQuestions,
} from "../engine/questions.ts";
import type { FromView, ToView } from "./messages.ts";
import type { SaveEnd, SaveOffer } from "./save-as.ts";

/** `F` with its answer `T`: the same arguments, a different promise. */
type Settles<F, T> = F extends (...args: infer A) => unknown ? (...args: A) => Promise<T> : never;

/**
 * The host's questions `Q` as the grid asks them. A copy and Copy as Python
 * settle with nothing, because the host writes its own clipboard. A filter run
 * settles with what a comparison's answer has, which a viewer's has not: the
 * conditions each file could not be asked and the columns a term matched in.
 * What a [[save as]] would hold settles with the host's offer beside it, and
 * a save is asked with no path, since the host asks the user where, and
 * settles with how it ended. `clipboard` asks no engine: the host writes the
 * grid's own text, and it settles with nothing.
 */
type Asked<Q> = {
  [K in Exclude<keyof Q, "save">]: K extends "copy" | "polars"
    ? Settles<Q[K], void>
    : K extends "filter"
      ? Settles<Q[K], Partial<FilterRun>>
      : K extends "contents"
        ? Settles<Q[K], SaveOffer>
        : Q[K];
} & {
  save(asked: SaveAsked, what: SaveWhat, format: SaveFormat): Promise<SaveEnd>;
  clipboard(text: string): Promise<void>;
};

/** What the grid asks in a comparison tab. */
export type ComparisonAsks = Asked<ComparisonQuestions> & { kind: "comparison" };
/** What the grid asks in a [[viewer]] tab. */
export type ViewerAsks = Asked<ViewerQuestions> & { kind: "viewer" };

/** The message that cancels each kind of run: the one list of the cancels. */
export const CANCELS = {
  filter: "cancelFilter",
  stats: "cancelStats",
  figures: "cancelFigures",
} as const satisfies Record<Cancellable, FromView["type"]>;

/** A message that cancels a run of one kind. */
export type Cancel = (typeof CANCELS)[Cancellable];

/**
 * What each answer settles its question with, by the answer's type. The one
 * list of the answers: a type that is not here is the tab's.
 */
const SETTLED = {
  // Text to the window cache, which is the only place that parses it (ADR-0011).
  window: (message) => message.json,
  position: (message) => message.position,
  found: (message) => message.position,
  tallied: (message) => message.tally,
  matched: (message) => message.answer,
  map: (message) => message.map,
  filtered: (message) => ({ left_out: message.left_out, holding: message.holding }),
  copied: () => undefined,
  stats: (message) => message.stats,
  figures: (message) => message.figures,
  contents: (message) => message.offer,
  saved: (message) => message.end,
} satisfies { [T in ToView["type"]]?: (message: Extract<ToView, { type: T }>) => unknown };

/** A message that answers a question: it settles the question asked under its id. */
export type Answer = Extract<ToView, { type: keyof typeof SETTLED }>;

/** A question waiting on its answer. */
type Waiting = { settle(value: unknown): void; refuse(why: string): void };

/** The grid a save is of, as the wire carries it: arrays it can clone. */
function wired(asked: SaveAsked): Extract<FromView, { type: "contents" }>["asked"] {
  return { lens: asked.lens, opened: [...asked.opened], columns: [...asked.columns] };
}

export class Questions {
  /** The questions waiting on the host, by the id they will be answered under. */
  readonly #pending = new Map<number, Waiting>();
  #next = 1;
  readonly #post: (message: FromView) => void;

  constructor(post: (message: FromView) => void) {
    this.#post = post;
  }

  /** Whether a question waits on its answer. */
  get waiting(): boolean {
    return this.#pending.size > 0;
  }

  /** What a comparison answers. */
  readonly comparison: ComparisonAsks = {
    kind: "comparison",
    ...this.#shared(),
    map: (buckets) => this.#ask((id) => ({ type: "map", id, buckets })),
    seek: (position, direction, lens) =>
      this.#ask((id) => ({ type: "seek", id, position, direction, lens })),
    tally: (position, lens) => this.#ask((id) => ({ type: "tally", id, position, lens })),
  };

  /** What a [[viewer]] answers. */
  readonly viewer: ViewerAsks = {
    kind: "viewer",
    ...this.#shared(),
    polars: (lens) => this.#ask((id) => ({ type: "polars", id, lens })),
  };

  /**
   * Settle the question that `message` answers. Return true when `message` is
   * an answer. A `failed` with an id rejects its question with its words, and
   * returns false: the tab also shows it on the banner.
   */
  answer(message: ToView): message is Answer {
    if (message.type === "failed") {
      if (message.id !== undefined) {
        this.#take(message.id)?.refuse(message.message);
      }
      return false;
    }
    if (!Object.hasOwn(SETTLED, message.type)) {
      return false;
    }
    const answer = message as Answer;
    const settled = SETTLED[answer.type] as (message: Answer) => unknown;
    this.#take(answer.id)?.settle(settled(answer));
    return true;
  }

  /** The questions both kinds answer. */
  #shared(): Asked<GridQuestions<unknown>> {
    return {
      window: (start, count, lens) =>
        this.#ask((id) => ({ type: "window", id, start, count, lens })),
      locate: (index, lens) =>
        this.#ask((id) => ({ type: "locate", id, alignment_index: index, lens })),
      match: (from, direction, shown, lens) =>
        this.#ask((id) => ({ type: "match", id, from, direction, shown: [...shown], lens })),
      stats: (column, side, lens) => this.#ask((id) => ({ type: "stats", id, column, side, lens })),
      filter: (lens) => this.#ask((id) => ({ type: "filter", id, lens })),
      copy: (asked) =>
        this.#ask((id) => ({
          type: "copy",
          id,
          ...asked,
          rows: asked.rows && [...asked.rows],
          opened: [...asked.opened],
          columns: [...asked.columns],
          sides: [...asked.sides],
        })),
      figures: (asked) =>
        this.#ask((id) => ({
          type: "figures",
          id,
          lens: asked.lens,
          rows: asked.rows && [...asked.rows],
          opened: [...asked.opened],
          columns: [...asked.columns],
          sides: [...asked.sides],
        })),
      clipboard: (text) => this.#ask((id) => ({ type: "clipboard", id, text })),
      contents: (asked) => this.#ask((id) => ({ type: "contents", id, asked: wired(asked) })),
      save: (asked, what, format) =>
        this.#ask((id) => ({ type: "save", id, asked: wired(asked), what, format })),
      cancel: (kind) => this.#post({ type: CANCELS[kind] }),
    };
  }

  /** The waiting question under `id`, no longer waiting. */
  #take(id: number): Waiting | undefined {
    const waiting = this.#pending.get(id);
    this.#pending.delete(id);
    return waiting;
  }

  /** Ask the host something and settle when it answers. */
  #ask<T>(message: (id: number) => FromView): Promise<T> {
    const id = this.#next;
    this.#next += 1;
    return new Promise<T>((settle, reject) => {
      this.#pending.set(id, {
        settle: settle as (value: unknown) => void,
        refuse: (why) => reject(new Error(why)),
      });
      this.#post(message(id));
    });
  }
}
