/**
 * The host's side of a [[save as]], one per tab: the save dialog, the
 * progress notice with Cancel, the Saved notice, and the two refusals, for a
 * viewer, an [[output viewer]] and a comparison alike.
 *
 * **The engine writes; the host asks where and says how it went.** The panel
 * (`save-panel.ts`) asks for a save of a choice in a format; the router
 * (`router.ts`) hands it here with the tab's handle. The flow asks the user
 * where, refuses a file the tab shows, writes under the progress notice, and
 * says how it ended in a notice of VS Code's own. The panel hears only the end.
 *
 * **One save at a time per tab.** A second is refused while one runs, and the
 * offer tells the panel so (`running`), which then says why.
 *
 * Nothing here imports `vscode`: the tab hands in a `SaveHost` (`save-host.ts`)
 * and a `SaveTab`, so a test drives it with fakes. A tab with other places to
 * suggest — an output viewer's notebook folder and variable name — gives its
 * own `SaveTab`.
 */
import { resolve } from "node:path";
import { CANCELLED, EngineError, sentence } from "../engine/errors.ts";
import type {
  GridQuestions,
  SaveAsked,
  SaveContents,
  SaveFormat,
  SaveWhat,
} from "../engine/questions.ts";
import type { Cancellation } from "../engine/supervise.ts";
import type { SaveChoice, SaveKind } from "../save-memory.ts";
import type { Side } from "../stale.ts";
import {
  SAVE_RUNNING,
  failedSaid,
  ownFileSaid,
  savedName,
  savedSaid,
  savingSaid,
  writtenSaid,
  type SaveEnd,
  type SaveOffer,
} from "./save-as.ts";

/** What a save asks of VS Code. */
export type SaveHost = {
  /** Ask where to save, suggesting `path`. Nothing when the user cancels the dialog. */
  where(path: string, format: SaveFormat): PromiseLike<string | undefined>;
  /**
   * Run `work` under the progress notice titled `title`, whose Cancel trips
   * the cancellation. `work` tells the notice what to say under its title and
   * how far the save is, as a fraction of its rows.
   */
  progress<T>(
    title: string,
    work: (cancellation: Cancellation, told: SaveTold) => Promise<T>,
  ): PromiseLike<T>;
  /** The Saved notice, with *Open* and *Reveal* for `path`. */
  saved(said: string, path: string): void;
  /** A notice that says why a save did not happen. */
  failed(said: string): void;
  /** The last choice kept for a tab of `kind`, in this workspace. */
  remembered(kind: SaveKind): SaveChoice | undefined;
  /** Keep `choice` as the last one of a tab of `kind`. */
  remember(kind: SaveKind, choice: SaveChoice): void;
};

/** What a save tells its progress notice: words under the title, and how far it is. */
export type SaveTold = (said: string, fraction: number | undefined) => void;

/** What a tab tells its save flow about itself. */
export type SaveTab = {
  /** The kind of tab, which keeps its own last choice. */
  kind: SaveKind;
  /** The files the tab shows, which a save never writes over. */
  own(): readonly string[];
  /** The folder a save is suggested in. */
  folder(): string;
  /** The name each choice is suggested under, less its extension. */
  stems(): Partial<Record<SaveWhat, string>>;
  /** In a comparison, what the tab calls its two files: the [[difference file]] names each line's file so. */
  files?(): Record<Side, string>;
};

/** A tab's save flow. */
export class SaveFlow {
  readonly #host: SaveHost;
  readonly #tab: SaveTab;
  #running = false;

  constructor(host: SaveHost, tab: SaveTab) {
    this.#host = host;
    this.#tab = tab;
  }

  /** The engine's counts with what the host adds: the suggested folder and names, and whether a save runs. */
  offer(contents: SaveContents): SaveOffer {
    return {
      ...contents,
      folder: this.#tab.folder(),
      stems: this.#tab.stems(),
      running: this.#running,
      remembered: this.#host.remembered(this.#tab.kind),
    };
  }

  /**
   * Save `what` of the grid as `format` with `handle`: ask where, refuse a
   * file the tab shows, write under the progress notice, and say how it ended.
   */
  async save(
    handle: GridQuestions<unknown>,
    asked: SaveAsked,
    what: SaveWhat,
    format: SaveFormat,
  ): Promise<SaveEnd> {
    if (this.#running) {
      this.#host.failed(SAVE_RUNNING);
      return { kind: "refused", why: SAVE_RUNNING };
    }
    this.#running = true;
    try {
      const stem = this.#tab.stems()[what] ?? what;
      const path = await this.#host.where(
        resolve(this.#tab.folder(), savedName(stem, format)),
        format,
      );
      if (path === undefined) {
        return { kind: "cancelled" };
      }
      if (this.#tab.own().some((own) => resolve(own) === resolve(path))) {
        const why = ownFileSaid(path);
        this.#host.failed(why);
        return { kind: "refused", why };
      }
      const end = await this.#write(handle, {
        ...asked,
        what,
        format,
        path,
        files: this.#tab.files?.(),
      });
      // Only a save that was written is the choice to open with next time.
      if (end.kind === "saved") {
        this.#host.remember(this.#tab.kind, { format, what });
      }
      return end;
    } finally {
      this.#running = false;
    }
  }

  async #write(
    handle: GridQuestions<unknown>,
    save: Parameters<GridQuestions<unknown>["save"]>[0],
  ): Promise<SaveEnd> {
    try {
      const rows = await this.#host.progress(savingSaid(save.path), (cancellation, told) =>
        handle.save(save, cancellation, (written, fraction) =>
          told(writtenSaid(written), fraction),
        ),
      );
      this.#host.saved(savedSaid(rows, save.path), save.path);
      return { kind: "saved", rows, path: save.path };
    } catch (failure) {
      if (failure instanceof EngineError && failure.code === CANCELLED) {
        return { kind: "cancelled" };
      }
      const why = failedSaid(save.path, sentence(failure));
      this.#host.failed(why);
      return { kind: "failed", why };
    }
  }
}
