/**
 * The [[engine memory]] of the active Captain Grid tab, as an item in VS
 * Code's status bar (ADR-0098): `$(pulse) 412 MB`.
 *
 * Nothing here imports `vscode`, so that `node --test` can run it.
 */
import type { EngineMemory } from "./engine/questions.ts";
import type { MemoryReport } from "./engine/client.ts";

/** Bytes in 1 MB, as Activity Monitor and Task Manager count them. */
const MB = 1_000_000;

/**
 * The engine memory as the user reads it: whole MB below 1,000 MB, else GB
 * with one decimal. Rounded, not cut as a count of rows is: it is a measure.
 */
export function engineMemory(bytes: number): string {
  const mb = Math.round(bytes / MB);
  if (mb < 1000) {
    return `${mb} MB`;
  }
  // In tenths of a GB, so that the rounding is not toFixed's binary one.
  return `${(Math.round(bytes / (100 * MB)) / 10).toFixed(1)} GB`;
}

/** What a tab is, as its line in the hover card shows it with an icon. */
export type TabKind = "viewer" | "comparison" | "snapshot";

/** A tab's kind and the title its editor tab shows now. */
export type Titled = { kind: TabKind; title: string };

/** The most lines for tabs in the hover card; the rest are one line. */
const LINES = 5;

/** The longest title in the hover card; a longer one is cut in the middle. */
const TITLE = 32;

/** The icon of each kind of tab, on its line in the hover card. */
const ICONS: Record<TabKind, string> = {
  viewer: "$(table)",
  comparison: "$(diff)",
  snapshot: "$(debug)",
};

/**
 * What the status bar item shows, or nothing when it hides. The tooltip is
 * Markdown, with theme icons and no HTML.
 */
export type Shown = { text: string; tooltip: string; label: string } | undefined;

/** A tab's engine and the last engine memory it reported, if any. */
type Held = { engine: EngineMemory; report?: MemoryReport };

/**
 * The status bar item, drawn from the active tab and each tab's engine.
 *
 * A tab is any object: a viewer's or a comparison's, as the host holds it,
 * which it names with its kind and title.
 * The item shows only for a tab whose engine has reported, so it hides while
 * setup runs, while a tab has no file yet, after its engine ends, and on a
 * system where the engine cannot measure its memory.
 *
 * Its hover card also gives the total of all open tabs. Their engines do not
 * sample, so each is asked for one report when the tab in front changes, and
 * the total is not older than that change.
 *
 * With `captainGrid.showEngineMemory` off, the item hides and no engine
 * samples or is asked for a sample, so a hidden number costs nothing.
 */
export class EngineMemoryItem<Tab extends object> {
  #draw: (shown: Shown) => void;
  #titled: (tab: Tab) => Titled;
  #held = new Map<Tab, Held>();
  #front: Tab | undefined;
  /** The one engine told to sample: the tab in front's. */
  #sampling: EngineMemory | undefined;
  #on: boolean;

  /**
   * `draw` is given what the item shows each time it may have changed.
   * `titled` gives a tab's kind and title; it is asked at each draw, so a
   * changed title shows at the next one. `on` is the setting
   * `captainGrid.showEngineMemory` at the start.
   */
  constructor(draw: (shown: Shown) => void, titled: (tab: Tab) => Titled, on = true) {
    this.#draw = draw;
    this.#titled = titled;
    this.#on = on;
  }

  /** Whether the setting shows the engine memory, which the wait line also obeys. */
  get on(): boolean {
    return this.#on;
  }

  /**
   * The setting `captainGrid.showEngineMemory` has changed. Off forgets every
   * report, so that a number from before the change does not come back. On
   * again starts the tab in front's engine, and asks the others for one
   * sample, as a change of tab does.
   */
  settingChanged(on: boolean): void {
    if (on === this.#on) {
      return;
    }
    this.#on = on;
    for (const held of this.#held.values()) {
      held.report = undefined;
    }
    if (on && this.#front !== undefined) {
      this.#sampleOthers(this.#front);
    }
    this.#settle();
  }

  /** `tab` holds `engine` from now: its first engine, or a new one after a crash. */
  held(tab: Tab, engine: EngineMemory): void {
    const held: Held = { engine };
    this.#held.set(tab, held);
    engine.onMemory((report) => {
      // An engine the tab no longer holds has nothing to say for it, and a
      // report sent before the setting went off is not shown.
      if (this.#held.get(tab) !== held || !this.#on) {
        return;
      }
      held.report = report;
      // Any tab's report can change the total in the hover card.
      this.#show();
    });
    if (this.#on && this.#front !== undefined && tab !== this.#front) {
      // It does not sample, and the total counts it.
      engine.sample();
    }
    this.#settle();
  }

  /** `tab`'s engine has ended or crashed, or the tab has closed. */
  ended(tab: Tab): void {
    // Not told to stop: its process has gone, or goes with its tab.
    if (this.#sampling === this.#held.get(tab)?.engine) {
      this.#sampling = undefined;
    }
    this.#held.delete(tab);
    this.#settle();
  }

  /** The Captain Grid tab in front, or nothing when the active editor is not one. */
  inFront(tab: Tab | undefined): void {
    if (this.#on && tab !== undefined && tab !== this.#front) {
      this.#sampleOthers(tab);
    }
    this.#front = tab;
    this.#settle();
  }

  /** Ask every engine but `front`'s for one report, so that the total is new. */
  #sampleOthers(front: Tab): void {
    for (const [other, held] of this.#held) {
      if (other !== front) {
        held.engine.sample();
      }
    }
  }

  /**
   * Only the tab in front's engine samples, and none while the setting is
   * off: the one before stops, and the new one starts, which reads its memory
   * at once.
   */
  #settle(): void {
    const engine = this.#on ? this.#front && this.#held.get(this.#front)?.engine : undefined;
    if (engine !== this.#sampling) {
      this.#sampling?.sampling(false);
      engine?.sampling(true);
      this.#sampling = engine;
    }
    this.#show();
  }

  #show(): void {
    const front = this.#front;
    const report = front && this.#held.get(front)?.report;
    if (front === undefined || report === undefined) {
      return this.#draw(undefined);
    }
    // The others, from the largest: a heavy tab is near the top.
    const others = [...this.#held]
      .flatMap(([tab, held]) =>
        held.report && tab !== front ? [{ tab, bytes: held.report.bytes }] : [],
      )
      .sort((one, two) => two.bytes - one.bytes);
    const sum = (some: typeof others) => some.reduce((all, each) => all + each.bytes, 0);
    const total = report.bytes + sum(others);
    const more = others.slice(LINES - 1);
    const number = engineMemory(report.bytes);
    this.#draw({
      text: `$(pulse) ${number}`,
      tooltip: [
        `**Engine memory** · ${count(others.length + 1, "tab")} · ${engineMemory(total)}`,
        "",
        "---",
        "",
        "| | | |",
        "|:-|:-|-:|",
        this.#line(front, report.bytes, true),
        ...others.slice(0, LINES - 1).map((each) => this.#line(each.tab, each.bytes, false)),
        ...(more.length > 0
          ? [
              `| | *${more.length} more ${more.length === 1 ? "tab" : "tabs"}* | *${engineMemory(sum(more))}* |`,
            ]
          : []),
        "",
        "---",
        "",
        `*This tab's peak: ${engineMemory(report.peak)}. Updated every 2 s.*`,
      ].join("\n"),
      label: `Captain Grid engine memory ${number}`,
    });
  }

  /** A tab's line in the hover card's table: bold for the tab in front. */
  #line(tab: Tab, bytes: number, front: boolean): string {
    const { kind, title } = this.#titled(tab);
    const bold = (text: string) => (front ? `**${text}**` : text);
    return `| ${ICONS[kind]} | ${bold(markdown(cut(title)))} | ${bold(engineMemory(bytes))} |`;
  }
}

/** `1 tab`, `3 tabs`, `2 more tabs`. */
function count(many: number, noun: string): string {
  return `${many} ${noun}${many === 1 ? "" : "s"}`;
}

/**
 * A title of at most 32 characters: a longer one is cut in the middle with
 * `…`, so its end, with the file's extension, stays. In code points, so a
 * character is not cut in two.
 */
function cut(title: string): string {
  const characters = [...title];
  if (characters.length <= TITLE) {
    return title;
  }
  const head = Math.floor((TITLE - 1) / 2);
  return `${characters.slice(0, head).join("")}…${characters.slice(head + 1 - TITLE).join("")}`;
}

/**
 * A title as Markdown text, shown as it is. A file name can have any text in
 * it, so each ASCII punctuation mark is escaped: `*`, `_`, `|` (a table's
 * cell edge), `[`, `<` and the rest are not read as syntax. `(` is not
 * escaped, as VS Code keeps an icon as text only when it is written `\$(`;
 * with `[` escaped, a `(` cannot start a link.
 */
function markdown(text: string): string {
  return text.replace(/[!-'*-/:-@[-`{-~)]/g, "\\$&");
}
