/**
 * The windows the view is holding, and the ones it is about to ask for.
 *
 * The front end never holds the data (ADR-0011): it holds the rows it is about
 * to paint and forgets the rest. So this is a cache with a ceiling on it rather
 * than a copy of the comparison — a fixed number of fixed-size chunks, oldest
 * dropped, which is what keeps a scroll through half a million rows bounded in
 * the webview as well as in the engine.
 *
 * Chunks are aligned to their own size so that two scrolls over the same rows
 * ask for the same window rather than for two overlapping ones, and so that a
 * chunk already in flight is recognised as such instead of asked for twice.
 *
 * One of these per [[lens]]: the differences the comparison opened on, and the
 * full alignment that expanding a [[collapsed run]] reads from. They cannot
 * share, because a position means a different row in each.
 *
 * One window is in flight at a time, and one waiting its turn is forgotten
 * as soon as a scroll no longer wants it. The engine answers one
 * request after another, and a thumb dragged down the scrollbar wants a new
 * window on every frame: asked for as wanted, each of them goes into the
 * engine's queue, and the rows where the user lets go are drawn only once
 * every place the thumb passed through has been answered — the grid stays
 * blank for as long as that queue takes to drain. Held to one, it is never
 * more than one window behind.
 *
 * The rows on screen come first. A jump lands on rows that no chunk holds. A
 * whole chunk takes longer to read and send than the few rows on screen. So
 * when the screen is not held, the store first asks for a window of the screen
 * alone. This window need not line up with the chunks. The store asks for the
 * chunks around the screen only after that window lands. Only the last screen
 * to land is held beside the chunks.
 *
 * Then the rows around the screen. The paint asks for a few screens above and
 * below it (`LOOK_AHEAD` in `main.ts`), so a small move or a fast scroll after a jump finds its rows
 * already here. The chunks nearest the screen are asked for first, and of two
 * as near, the one in the direction of the last scroll.
 *
 * shortcut: the chunks ask again for the screen's rows, a screenful more of
 * JSON on each jump, so that the chunks stay aligned; upgrade if the race
 * (`make scroll-race`) shows that this extra screenful costs time.
 */
import { readWindow } from "./entries.ts";
import type { Entry, WindowPayload } from "./entries.ts";

/** How many entries one request asks for. A screenful is tens; this is a scroll. */
export const CHUNK = 200;

/**
 * How many chunks to hold. Twenty screenfuls either side of where the user is:
 * the screens the paint asks for (`LOOK_AHEAD` in `main.ts`) span a few chunks, so the ceiling never
 * lets go of a chunk the screen or its look-ahead still wants.
 */
export const HELD = 24;

/**
 * How many windows may be in flight at once. One, as in Positron: a window
 * waiting its turn is replaced by a newer scroll, so where the thumb stops is
 * at most one window behind. A screen's window goes first, and the chunks wait
 * until it lands.
 */
export const FLIGHT = 1;

/** Asking the engine, through the host, for `count` entries from `start`. */
export type Fetch = (start: number, count: number) => Promise<string>;

/**
 * A window's JSON as the grid's entries. A comparison's is already in that
 * shape; a [[viewer]]'s is read into it (`viewer.ts`).
 */
export type Read = (json: string) => WindowPayload;

export class Windows {
  #fetch: Fetch;
  #chunk: number;
  #held: number;
  #read: Read;
  #chunks = new Map<number, Entry[]>();
  #asking = new Map<number, Promise<void>>();
  #flight: number;
  /** How many of this generation's windows are in flight, which is what `#flight` caps. */
  #flying = 0;
  /**
   * The chunks the last `need` wanted that are not yet asked for, each with
   * what lets its waiters go — when it is asked for, or when it is forgotten.
   */
  #waiting = new Map<number, { asked: Promise<void>; go: (asking: Promise<void>) => void }>();
  /** The last screen's window to land, held beside the chunks until the next one. */
  #screen: { start: number; entries: Entry[] } | undefined;
  /** The screens' windows in flight. While any is, or one waits, the chunks wait behind it. */
  #screens = new Set<{ from: number; to: number }>();
  /** Where the last screen started, and whether the scroll that brought it went down. */
  #lastScreen = 0;
  #scrolledDown = true;
  /** The screen the last `need` wanted, when it is not yet asked for. */
  #screenWaiting:
    | {
        from: number;
        to: number;
        asked: Promise<void>;
        go: (asking: Promise<void>) => void;
      }
    | undefined;
  /**
   * Which set of answers is current, so a stale one can be recognised.
   *
   * A lens change clears the store while windows asked under the old lens are
   * still in flight, and one of those landing would say the wrong thing about
   * both the entries and the extent — a position means a different row in each
   * lens (ADR-0012). So a window that outlived its clear is dropped.
   */
  #generation = 0;
  #arrived: () => void;

  /** How many entries this lens has in all. Unknown until the first answer. */
  total: number | undefined;

  constructor(
    fetch: Fetch,
    arrived: () => void,
    chunk = CHUNK,
    held = HELD,
    read: Read = readWindow,
    flight = FLIGHT,
  ) {
    this.#fetch = fetch;
    this.#flight = flight;
    this.#arrived = arrived;
    this.#chunk = chunk;
    this.#held = held;
    this.#read = read;
  }

  /** The entry at `position`, or nothing while it is still on its way. */
  entry(position: number): Entry | undefined {
    const chunk = this.#chunks.get(Math.floor(position / this.#chunk));
    return chunk?.[position % this.#chunk] ?? this.#screen?.entries[position - this.#screen.start];
  }

  /**
   * Make sure the entries in `[from, to)` are here or on their way.
   *
   * Called on every scroll, so it must be cheap when there is nothing to do:
   * the common case is two map lookups and no request at all. The promise is
   * for the one caller that has to wait — a lens change, which cannot place the
   * user until it knows how tall the new lens is.
   *
   * Each call says what is wanted now, so a chunk an earlier call left waiting
   * that this one does not want is forgotten, and its waiters let go of as a
   * window that failed lets them go: with the chunk unheld.
   *
   * `screen` is the part of `[from, to)` on screen, from the paint. When its
   * rows are neither held nor on their way, a window of the screen alone is
   * asked for first, and the chunks wait until it lands. The chunks go in
   * line nearest the screen first, in the direction of the last scroll first.
   */
  need(from: number, to: number, screen?: [number, number]): Promise<void> {
    const first = Math.floor(Math.max(from, 0) / this.#chunk);
    const last = Math.floor(Math.max(this.#end(to) - 1, 0) / this.#chunk);
    if (screen && screen[0] !== this.#lastScreen) {
      this.#scrolledDown = screen[0] > this.#lastScreen;
      this.#lastScreen = screen[0];
    }
    for (const [chunk, waiting] of this.#waiting) {
      if (chunk < first || chunk > last) {
        this.#waiting.delete(chunk);
        waiting.go(Promise.resolve());
      }
    }
    const asking: Array<Promise<void>> = [];
    const wanted = screen && this.#wanted(screen[0], screen[1]);
    const waiting = this.#screenWaiting;
    if (waiting && (wanted?.[0] !== waiting.from || wanted[1] !== waiting.to)) {
      this.#screenWaiting = undefined;
      waiting.go(Promise.resolve());
    }
    if (wanted) {
      asking.push(this.#screenWaiting?.asked ?? this.#queueScreen(wanted[0], wanted[1]));
    }
    for (const chunk of this.#order(first, last, screen)) {
      if (this.#chunks.has(chunk)) {
        continue;
      }
      const waiting = this.#waiting.get(chunk);
      if (waiting) {
        // To the back of the line, so the line is in this call's order.
        this.#waiting.delete(chunk);
        this.#waiting.set(chunk, waiting);
      }
      asking.push(this.#asking.get(chunk) ?? waiting?.asked ?? this.#queue(chunk));
    }
    return Promise.all(asking).then(() => undefined);
  }

  /**
   * The chunks `first` to `last`, nearest the `screen` first, and of two as
   * near, the one in the direction of the last scroll. Without a screen, in order.
   */
  #order(first: number, last: number, screen?: [number, number]): number[] {
    const chunks = Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
    if (!screen) {
      return chunks;
    }
    const top = Math.floor(screen[0] / this.#chunk);
    const bottom = Math.floor(Math.max(screen[1] - 1, 0) / this.#chunk);
    const away = (chunk: number): number =>
      chunk < top ? top - chunk : chunk > bottom ? chunk - bottom : 0;
    const behind = (chunk: number): number => (chunk < top === this.#scrolledDown ? 1 : 0);
    return chunks.sort((a, b) => away(a) - away(b) || behind(a) - behind(b) || a - b);
  }

  /** Forget everything held, for when the answers would no longer be the same. */
  clear(): void {
    this.#chunks.clear();
    this.#asking.clear();
    for (const waiting of this.#waiting.values()) {
      waiting.go(Promise.resolve());
    }
    this.#waiting.clear();
    this.#screen = undefined;
    this.#screens.clear();
    this.#screenWaiting?.go(Promise.resolve());
    this.#screenWaiting = undefined;
    // What the old lens has in flight is still answered, and dropped when it is;
    // the new lens's first window is not made to wait behind it.
    this.#flying = 0;
    this.total = undefined;
    // A position means another row in the new lens, so the last screen says nothing.
    this.#lastScreen = 0;
    this.#scrolledDown = true;
    this.#generation += 1;
  }

  /**
   * The screen `[from, to)`, cut to the end of the file, when it needs a
   * window of its own: some of its rows are in no chunk held or on its way,
   * the last screen to land does not hold them all, and no screen's window in
   * flight already asks for any of them.
   */
  #wanted(from: number, to: number): [number, number] | undefined {
    const end = this.#end(to);
    if (from >= end) {
      return undefined;
    }
    const first = Math.floor(from / this.#chunk);
    const last = Math.floor((end - 1) / this.#chunk);
    let coming = true;
    for (let chunk = first; chunk <= last; chunk += 1) {
      coming &&= this.#chunks.has(chunk) || this.#asking.has(chunk);
    }
    const held = this.#screen;
    if (coming || (held && held.start <= from && end <= held.start + held.entries.length)) {
      return undefined;
    }
    for (const flying of this.#screens) {
      if (flying.from < end && from < flying.to) {
        return undefined;
      }
    }
    return [from, end];
  }

  /** `to`, cut to the end of the file once the first window has said where that is. */
  #end(to: number): number {
    return Math.min(to, this.total ?? to);
  }

  /** While a screen's window is in flight or waits, the chunks wait behind it. */
  #behind(): boolean {
    return this.#screens.size > 0 || this.#screenWaiting !== undefined;
  }

  /** Ask for the screen `[from, to)` now if there is room in flight, or put it first in line. */
  #queueScreen(from: number, to: number): Promise<void> {
    if (this.#flying < this.#flight) {
      return this.#askScreen(from, to);
    }
    const [asked, go] = this.#line();
    this.#screenWaiting = { from, to, asked, go };
    return asked;
  }

  /** Ask for `chunk` now if there is room in flight and no screen ahead of it, or put it in line. */
  #queue(chunk: number): Promise<void> {
    if (this.#flying < this.#flight && !this.#behind()) {
      return this.#ask(chunk);
    }
    const [asked, go] = this.#line();
    this.#waiting.set(chunk, { asked, go });
    return asked;
  }

  /** A place in line: settled once what `go` is given settles. */
  #line(): [Promise<void>, (asking: Promise<void>) => void] {
    let go: (asking: Promise<void>) => void = () => {};
    const asked = new Promise<void>((settle) => {
      go = (asking) => void asking.then(settle);
    });
    return [asked, go];
  }

  /** Ask for whatever is waiting, the screen first, for as long as there is room in flight. */
  #next(): void {
    const screen = this.#screenWaiting;
    if (screen && this.#flying < this.#flight) {
      this.#screenWaiting = undefined;
      screen.go(this.#askScreen(screen.from, screen.to));
    }
    if (this.#behind()) {
      return;
    }
    for (const [chunk, waiting] of this.#waiting) {
      if (this.#flying >= this.#flight) {
        return;
      }
      this.#waiting.delete(chunk);
      // Put in line before the first window said where the file ends.
      waiting.go(chunk * this.#chunk < this.#end(Infinity) ? this.#ask(chunk) : Promise.resolve());
    }
  }

  #askScreen(from: number, to: number): Promise<void> {
    const screen = { from, to };
    this.#screens.add(screen);
    return this.#load(
      from,
      to - from,
      (entries) => (this.#screen = { start: from, entries }),
      () => this.#screens.delete(screen),
    );
  }

  #ask(chunk: number): Promise<void> {
    const start = chunk * this.#chunk;
    const asking = this.#load(
      start,
      this.#end(start + this.#chunk) - start,
      (entries) => this.#hold(chunk, entries),
      // Its own registration only. A `clear` emptied the map and may have put
      // a live request under this key since, and unregistering that one would
      // have the store ask for the same window a second time.
      () => this.#asking.delete(chunk),
    );
    this.#asking.set(chunk, asking);
    return asking;
  }

  /**
   * Fetch `count` entries from `start`, and `keep` them. When the window
   * settles, call `done` and free its place in flight. After a `clear`, do
   * neither: the window belongs to the old lens.
   */
  async #load(
    start: number,
    count: number,
    keep: (entries: Entry[]) => void,
    done: () => void,
  ): Promise<void> {
    const generation = this.#generation;
    this.#flying += 1;
    let json: string | undefined;
    try {
      json = await this.#fetch(start, count);
    } catch {
      // The host says what went wrong where the user can read it. Here the
      // rows simply stay unheld, so scrolling back over them asks again.
    }
    try {
      if (json !== undefined && generation === this.#generation) {
        const window = this.#read(json);
        this.total = window.total;
        keep(window.entries);
        this.#arrived();
      }
    } finally {
      // After the total is known, so what is asked for next stops at the end.
      if (generation === this.#generation) {
        done();
        this.#flying -= 1;
        this.#next();
      }
    }
  }

  #hold(chunk: number, entries: Entry[]): void {
    this.#chunks.set(chunk, entries);
    // A scroll that has moved on has left the oldest chunks behind it, and the
    // insertion order of a Map is the order they were asked for.
    while (this.#chunks.size > this.#held) {
      const oldest = this.#chunks.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.#chunks.delete(oldest);
    }
  }
}
