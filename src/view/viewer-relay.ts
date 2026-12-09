/**
 * The relay between a [[viewer]]'s grid and its engine, wherever the grid is
 * drawn: a tab of its own (`viewer-panel.ts`) or a notebook cell's output, as
 * an [[output viewer]] (`notebook-outputs.ts`). One class, so the two draw the
 * same viewer rather than two that agree for now (ADR-0052).
 *
 * **The host relays and does not read.** A window arrives as the JSON string the
 * engine wrote and is posted on unchanged. The view says `ready` whenever it is
 * built — a webview kept while hidden can still be reloaded (ADR-0060) — and
 * is told the source again, or what went wrong with it.
 *
 * **Until the first read answers, the view is told what is being read** — the
 * title, the file's size, when the read started and what it is waiting on —
 * so it can stand a ghost of the grid there (`loading.ts`), and a view
 * rebuilt mid-read carries on the same clock.
 *
 * **Reading again is the host's sequencing, not the relay's.** A refresh, or a
 * sheet or source setting picked in the bar, arrives here as a press and is
 * handed on (`onRead`); whether the file has moved on disk is told to it
 * (`stale`), as is a [[snapshot]]'s session ending (`ended`), and it
 * only keeps the state so a rebuilt view can be told again.
 *
 * **A tab's path is a field the user can point elsewhere** (ADR-0061): what its
 * Enter and browse button ask is handed on (`onPointing`), as a press of the
 * refresh is, and answered with `pointed` and `picked`. A tab opened from the
 * palette stands that field alone (`choose`) until its file is chosen.
 *
 * **An engine that is not running need not be the end of it.** Where the
 * surface can bring one back — an output viewer whose engine the pool closed
 * (`output-pool.ts`) — a request that finds none waits on `revive` rather than
 * being refused, and each request is counted as the engine's `use` while it is
 * answered.
 */
import { stat } from "node:fs/promises";
import { dirname } from "node:path";
import * as vscode from "vscode";
import type { Viewer } from "../engine/viewer.ts";
import type { Source } from "../engine/comparison.ts";
import type { SharedSetupButton, SetupProgress } from "../engine/setup.ts";
import type { Explained, FromView, RecentPath, RemedyAction, ToView } from "./messages.ts";
import { TableReads } from "../stale.ts";
import { stampOf } from "../stamp.ts";
import { footFile, numbering } from "./panel.ts";
import { snapshotFile } from "./profile.ts";
import { asksGrid, revived, viewerRouter, type GridAsked, type Revival } from "./router.ts";
import { shownStem } from "./save-as.ts";
import { SaveFlow, type SaveHost, type SaveTab } from "./save-flow.ts";
import type { FootFile, ViewerRefresh } from "./viewer.ts";

/** Where the grid is drawn, as far as the relay needs it. */
export interface ViewerSurface {
  /** Post to the grid. A grid not there to hear it is not a failure. */
  tell(message: ToView): Thenable<boolean>;
  /** What the viewer is called: the tab's title, or the output's. */
  readonly title: string;
  /** Whether the surface is titled by its opener rather than by the file's name, as a [[snapshot]] is. */
  readonly named: boolean;
  /** Whether its ghost carries a Cancel: a tab's does, which closes it; an output's has no tab to close. */
  readonly cancellable?: boolean;
  /**
   * Whether its path is a field the user can point at another file: a tab's on
   * a file is (ADR-0061); a [[snapshot]]'s names a variable, and an output's
   * is its cell's.
   */
  readonly pointable?: boolean;
  /**
   * Where a [[save as]] is suggested, where it is not the file's own folder
   * and name: an output's, whose file is in Captain Grid's storage.
   */
  readonly saveTo?: SaveTab;
  /** Where a [[save as]] asks and tells, which keeps the last choice of each tab kind. */
  readonly saves: SaveHost;
}

/**
 * What a pointable viewer's path field asks of the host: a typed path read, a
 * file browsed for, or its [[recent path]]s once it has the focus.
 */
export type Pointing = {
  point(text: string): void;
  browse(): void;
  recall(): void;
  /** The user removed `path` from the field's [[recent path]]s. */
  forget(path: string): void;
};

/** The side a viewer's one pane is drawn as: the grid's first, as a comparison's left. */
const PANE = "left";

/** A new viewer's one pane while it has no file: an empty path field. */
const UNCHOSEN: FootFile = { path: "", title: "", bytes: null, editable: true };

export class ViewerRelay {
  #surface: ViewerSurface;
  #revival: Revival<Viewer> | undefined;
  /** Where the grid's [[grid question]]s are answered (ADR-0073). */
  #router: (message: GridAsked) => Promise<void>;
  #viewer: Viewer | undefined;
  /** What went wrong, held so a grid rebuilt still says it. */
  #failure: string | undefined;
  /** What went wrong said for the user, where a read failed (`explain.ts`). */
  #explained: Explained | undefined;
  /** Why the file could not be opened, held so a grid rebuilt still says it. */
  #unopened: Explained | undefined;
  /** What the buttons under `#unopened` do. */
  #remedy: (action: RemedyAction) => void = () => {};
  #readers: Array<(source: Source | undefined) => void> = [];
  /** What the refresh has to say: the file as read, moved on disk, or its session ended (ADR-0024). */
  #refresh: ViewerRefresh = "current";
  /** When the relay was made, which is when its first read started. */
  #since = Date.now();
  /** What the first read is waiting on that the ghost's heading does not say. */
  #step: string | undefined;
  /** The [[setup]] the first read waits on, which the ghost's card shows. */
  #setup: SetupProgress | undefined;
  /** What the buttons on the setup card do. */
  #setupPressed: (action: SharedSetupButton) => void = () => {};
  /** The file's size, looked at once; nothing when it cannot be, which the read will say. */
  #bytes: Promise<number | undefined> | undefined;
  /** The file as its pane names it, measured when what is on screen was read. */
  #foot: FootFile | undefined;
  /** A read under another source, and since when, held so a grid rebuilt meanwhile stands its ghost again. */
  #rereading: Omit<Extract<ToView, { type: "rereading" }>, "type"> | undefined;
  /** What was last opened, kept past the engine that opened it. */
  #opened: Omit<Extract<ToView, { type: "viewed" }>, "type" | "foot"> | undefined;
  /** A link's [[filter]] text, held until a grid that shows the rows is told it (`filter`). */
  #filter: string | undefined;
  /** Each sheet as at the last read by this viewer, so the grid is told when a read finds it unchanged. */
  #reads = new TableReads(stampOf);

  #path: string;
  /** Whether a grid has asked yet, so a path that lands later is told as loading. */
  #asked = false;
  /** Whether the viewer is still waiting for its file to be chosen, as one opened from the palette is. */
  #choosing = false;
  /** What the path field's Enter and browse button ask, once the host has said. */
  #pointing: Pointing | undefined;

  constructor(surface: ViewerSurface, path: string, revival?: Revival<Viewer>) {
    this.#surface = surface;
    this.#path = path;
    this.#revival = revival;
    this.#router = viewerRouter({
      current: () => revived(this.#viewer, this.#revival, () => this.#failure),
      running: () => this.#viewer,
      tell: (message) => this.#surface.tell(message),
      clipboard: (text) => vscode.env.clipboard.writeText(text),
      saving: new SaveFlow(surface.saves, surface.saveTo ?? this.#saveTo()),
    });
  }

  /** Where a viewer on a file suggests a save: `<file>.shown` in the file's folder. */
  #saveTo(): SaveTab {
    return {
      kind: "viewer",
      own: () => [this.#path],
      folder: () => dirname(this.#path),
      stems: () => ({ shown: shownStem(this.#path) }),
    };
  }

  /** The file the viewer was opened on, or will be: nothing yet, for an output whose snapshot is still being taken. */
  get path(): string {
    return this.#path;
  }

  /** A path that lands after the grid asked is measured then, and its size told while it loads. */
  set path(path: string) {
    if (path === this.#path) {
      return;
    }
    this.#path = path;
    this.#bytes = undefined;
    if (this.#asked) {
      void this.#loading();
    }
  }

  /**
   * Stand an empty path field until a file is chosen (`chosen`): nothing is
   * read, and no ghost stands, since nothing is being read yet.
   */
  choose(): void {
    this.#choosing = true;
    if (this.#asked) {
      this.#tellChoosing();
    }
  }

  /** The file has been chosen: the ghost stands for it, on a clock started now, until it is read. */
  chosen(path: string): void {
    this.#choosing = false;
    this.#since = Date.now();
    this.#path = path;
    this.#bytes = undefined;
    if (this.#asked) {
      void this.#loading();
    }
  }

  /** Be asked what the path field's Enter and browse button come to: the last asked is the one answered. */
  onPointing(pointing: Pointing): void {
    this.#pointing = pointing;
  }

  /** The host has done with a typed path: read, kept or `refused` in words under the field. */
  pointed(refused?: string): void {
    void this.#surface.tell({
      type: "pointed",
      side: PANE,
      ...(refused === undefined ? {} : { refused }),
    });
  }

  /** A file picked in the browse dialog, which the field points at as a typed path. */
  picked(path: string): void {
    void this.#surface.tell({ type: "picked", side: PANE, path });
  }

  /** The [[recent path]]s the field offers, as `recall` asked. */
  recalled(paths: RecentPath[]): void {
    void this.#surface.tell({ type: "recalled", side: PANE, paths });
  }

  /**
   * Tell the grid it has no file yet: its one pane an empty field. Sent as a
   * comparison's sides are, both feet named, the second drawn by no pane.
   */
  #tellChoosing(): void {
    void this.#surface.tell({
      type: "choosing",
      feet: { left: UNCHOSEN, right: UNCHOSEN },
      split: 0.5,
    });
  }

  /** `captainGrid.rowNumbers` or `firstRowNumber` has changed: the grid draws its row numbers again, or stops, without reading again. */
  renumber(): void {
    void this.#surface.tell(numbering());
  }

  /** The viewer it is relaying to, while one is open. */
  get viewer(): Viewer | undefined {
    return this.#viewer;
  }

  /** Be told when the user asks to read the file again, and under what source if a new one. */
  onRead(listener: (source: Source | undefined) => void): void {
    this.#readers.push(listener);
  }

  /**
   * The file has moved on disk, or a read has caught up with it: light the
   * refresh or not. Nothing, once the session has ended: that is for good.
   */
  stale(stale: boolean): void {
    if (this.#refresh === "ended") {
      return;
    }
    this.#setRefresh(stale ? "changed" : "current");
  }

  /**
   * The [[snapshot]]'s session has ended: turn the refresh off, and say
   * so on it. What is on screen stays, as the snapshot it was.
   */
  ended(): void {
    this.#setRefresh("ended");
  }

  #setRefresh(refresh: ViewerRefresh): void {
    this.#refresh = refresh;
    void this.#surface.tell({ type: "refresh", refresh });
  }

  /**
   * The file is being read again under `source`: another sheet, or another
   * delimiter or encoding. The grid that asked for it stood its own ghost;
   * this is held only for one rebuilt before it lands.
   */
  rereading(source: Source): void {
    this.#rereading = { source, since: Date.now() };
  }

  /**
   * A read has answered: the file as it is now, and whether it has moved again
   * since. `swapped` when it is another file than the one on screen, which the
   * grid takes nothing across to.
   */
  readAnswered(stale: boolean, swapped = false): void {
    this.#rereading = undefined;
    this.#failure = undefined;
    this.#explained = undefined;
    const viewer = this.#viewer;
    const unchanged =
      viewer !== undefined && this.#reads.sameAsLast([viewer.path], [viewer.opened.file], stale);
    this.#viewed(true, swapped, unchanged);
    this.stale(stale);
  }

  /**
   * Relay to `viewer` from now on. `told` says whether the grid is to be told
   * what it opened: a first open, or one after a crash whose grid was rebuilt.
   * An engine brought back for a grid that already drew its rows tells it
   * nothing, since the rows it drew are the same file's.
   */
  attach(viewer: Viewer | undefined, told = true): void {
    this.#viewer = viewer;
    if (!viewer) {
      return;
    }
    this.#failure = undefined;
    this.#explained = undefined;
    this.#unopened = undefined;
    // An open is a read too. Keep it, so that a later read of this sheet can find it unchanged.
    this.#reads.note([viewer.path], [viewer.opened.file], false);
    if (told) {
      this.#viewed();
    }
  }

  /**
   * Run `text` as the [[filter]], as a link asks (ADR-0081): at once where the
   * grid shows rows, else as soon as it is told what was opened.
   */
  filter(text: string): void {
    this.#filter = text;
    if (this.#asked && this.#opened && this.#foot) {
      this.#tellFilter();
    }
  }

  /** Tell the grid the filter a link asked for, once. */
  #tellFilter(): void {
    const text = this.#filter;
    if (text === undefined) {
      return;
    }
    this.#filter = undefined;
    void this.#surface.tell({ type: "filter", text });
  }

  /** Say what went wrong, in the grid, where the user is looking. */
  report(message: string, explained?: Explained, remedy?: (action: RemedyAction) => void): void {
    this.#rereading = undefined;
    this.#failure = message;
    this.#explained = explained;
    if (remedy) {
      this.#remedy = remedy;
    }
    void this.#surface.tell({
      type: "failed",
      message,
      ...(explained ? { explained } : {}),
    });
  }

  /**
   * The file could not be opened: say why in the grid's place, with the
   * buttons that `remedy` carries out (`explain.ts`).
   */
  unopened(explained: Explained, remedy: (action: RemedyAction) => void): void {
    this.#unopened = explained;
    this.#remedy = remedy;
    void this.#surface.tell({ type: "unopened", explained });
  }

  /** The file is being opened again, after `unopened`: the ghost stands again, on a new clock. */
  retrying(): void {
    this.#unopened = undefined;
    this.#failure = undefined;
    this.#explained = undefined;
    this.#since = Date.now();
    this.#step = undefined;
    this.#setup = undefined;
    void this.#loading();
  }

  /** The first read is waiting on something else, or no longer: say it on the ghost. */
  step(step: string | undefined): void {
    if (step === this.#step) {
      return;
    }
    this.#step = step;
    if (this.#asked) {
      void this.#loading();
    }
  }

  /**
   * The first read waits on [[setup]], which has moved: show it on the ghost.
   * Nothing, once setup is done: the ghost is the read's again.
   */
  setup(progress: SetupProgress | undefined): void {
    if (progress === this.#setup) {
      return;
    }
    this.#setup = progress;
    if (this.#asked) {
      void this.#loading();
    }
  }

  /** Be told when a button on the setup card is pressed. */
  onSetupPressed(listener: (action: SharedSetupButton) => void): void {
    this.#setupPressed = listener;
  }

  /** What the grid asked. Anything the relay does not answer is the surface's. */
  async asked(message: FromView): Promise<void> {
    if (asksGrid(message)) {
      return this.#router(message);
    }
    if (message.type === "ready") {
      this.#asked = true;
      // Before anything is drawn, so the grid is built with the column or without it.
      void this.#surface.tell(numbering());
      if (this.#choosing) {
        return this.#tellChoosing();
      }
      void this.#loading();
      this.#viewed(false);
      void this.#surface.tell({ type: "refresh", refresh: this.#refresh });
      if (this.#unopened !== undefined) {
        void this.#surface.tell({
          type: "unopened",
          explained: this.#unopened,
        });
      } else if (this.#failure !== undefined) {
        const explained = this.#explained;
        void this.#surface.tell({
          type: "failed",
          message: this.#failure,
          ...(explained ? { explained } : {}),
        });
      } else if (this.#rereading !== undefined) {
        // Over the rows just told, which are the reading it is leaving.
        void this.#surface.tell({ type: "rereading", ...this.#rereading });
      }
      return;
    }
    if (message.type === "remedy") {
      return this.#remedy(message.action);
    }
    if (message.type === "setup") {
      return this.#setupPressed(message.action);
    }
    if (message.type === "point") {
      return this.#pointing ? this.#pointing.point(message.text) : this.pointed();
    }
    if (message.type === "browse") {
      return this.#pointing?.browse();
    }
    if (message.type === "recent") {
      return this.#pointing?.recall();
    }
    if (message.type === "forget") {
      return this.#pointing?.forget(message.path);
    }
    if (message.type === "read") {
      for (const listener of [...this.#readers]) {
        listener(message.source);
      }
      return;
    }
    // Widths and the split are not remembered for a viewer: it starts fresh
    // each time, so a forgotten arrangement never misleads. Nothing else a
    // viewer's grid sends has an answer.
  }

  /** Tell the view what is being read, while nothing has been yet and nothing has gone wrong. */
  async #loading(): Promise<void> {
    if (this.#path) {
      this.#bytes ??= stat(this.#path).then(
        (found) => found.size,
        () => undefined,
      );
    }
    const bytes = await this.#bytes;
    if (
      this.#choosing ||
      this.#viewer ||
      this.#foot ||
      this.#failure !== undefined ||
      this.#unopened !== undefined
    ) {
      return;
    }
    void this.#surface.tell({
      type: "loading",
      title: this.#surface.title,
      bytes,
      since: this.#since,
      step: this.#step,
      cancellable: this.#surface.cancellable ?? false,
      ...(this.#setup ? { setup: this.#setup } : {}),
    });
  }

  /**
   * Tell the view what is open, if anything is.
   *
   * The file is measured again only after a read (`read`): a grid rebuilt
   * tells the size the rows were counted at, as the comparison does. An
   * output whose engine the pool has closed is still told what it opened:
   * nothing about the file has changed since.
   *
   * `unchanged` says that the table is the same as at the last read of that
   * sheet by this viewer (`TableReads`).
   */
  #viewed(read = true, swapped = false, unchanged = false): void {
    const viewer = this.#viewer;
    if (viewer) {
      const { columns, rows, file } = viewer.opened;
      if (read || this.#foot === undefined) {
        // A [[snapshot]] is a temp file, named by the title it was given.
        const foot = footFile(viewer.path, this.#surface.named ? this.#surface.title : undefined);
        this.#foot = this.#surface.pointable ? { ...foot, editable: true } : foot;
      }
      // A named surface is a [[snapshot]]'s, which has no *Read as*. Only a
      // snapshot sets `named`: a tab opened on a snapshot (`ViewerTab.open`
      // with its title) and a notebook output, which draws a snapshot.
      const shownFile = this.#surface.named ? snapshotFile(file) : file;
      this.#opened = { columns, rows, file: shownFile, source: viewer.source };
    }
    if (!this.#opened || !this.#foot) {
      return;
    }
    void this.#surface.tell({
      type: "viewed",
      ...this.#opened,
      foot: this.#foot,
      ...(swapped ? { swapped } : {}),
      ...(unchanged ? { unchanged } : {}),
    });
    if (this.#asked) {
      this.#tellFilter();
    }
  }
}
