/**
 * A [[viewer]] as a tab of its own.
 *
 * A free-standing panel, as a comparison is, rather than the custom editor VS
 * Code would make for the file: a file's editor gets the breadcrumbs bar above
 * it, and no extension can take that away for its own editor alone (ADR-0038).
 * The custom editor is still registered, so *Open With…* offers the viewer, but
 * it only hands its file on to one of these and closes. The panel is opened
 * before the file has been read, which is what lets an unreadable file say why
 * *in the tab* (ADR-0018), and lets the wait and its Cancel stand there
 * too, as a comparison's do (ADR-0054); the Cancel and closing the tab both
 * stop the read in flight (ADR-0028).
 *
 * The tab owns the engine's lifetime, as a comparison's does (ADR-0011):
 * closing it closes the viewer, which kills the process.
 *
 * What passes between the grid and the engine is the relay's
 * (`viewer-relay.ts`), which an [[output viewer]] shares; the tab is the panel
 * around it, and what only a tab has — a title in the tab strip, a column to
 * be revealed in, and a close.
 */
import * as vscode from "vscode";
import type { Viewer } from "../engine/viewer.ts";
import type { Source } from "../engine/comparison.ts";
import type { SharedSetupButton, SetupProgress } from "../engine/setup.ts";
import type { Cancellation } from "../engine/supervise.ts";
import { Stop } from "../engine/supervise.ts";
import type {
  Direction,
  Explained,
  FromView,
  GridMenuItem,
  RecentPath,
  RemedyAction,
  ToView,
} from "./messages.ts";
import type { PageAsked } from "./columns-page.ts";
import { tabTitle } from "./viewer.ts";
import { ViewerRelay } from "./viewer-relay.ts";
import type { Pointing } from "./viewer-relay.ts";
import { focusActive, helpWidthAsked, tabIcon, tabOptions, tabPage } from "./panel.ts";
import type { HelpWidthMemory } from "./panel.ts";
import { keepMessage, keptViewer } from "../restore.ts";
import { textTable } from "../selection.ts";
import type { SaveHost } from "./save-flow.ts";

/**
 * What a viewer tab keeps outside itself: where a [[save as]] asks and tells,
 * and the help panel's width, which a comparison's tab keeps too (ADR-0102).
 */
export type ViewerMemory = { saves: SaveHost; helpWidth: HelpWidthMemory };

/** The view type of the panel a viewer is shown in. */
export const VIEWER_PANEL_TYPE = "captainGrid.viewerPanel";
/** What a viewer opened from the palette is called until its file is chosen. */
export const NEW_VIEWER = "Viewer";

export class ViewerTab {
  #panel: vscode.WebviewPanel;
  #assets: vscode.Uri;
  #relay: ViewerRelay;
  #closed = false;
  #closers: Array<() => void> = [];
  #changers: Array<() => void> = [];
  /** Tripped by the ghost's Cancel or by the tab closing, while the file is still opening. */
  #stop = new Stop();

  /**
   * The file the tab is of: the one it opened on, or the one its path was
   * last pointed at (ADR-0061); empty while a new viewer's is still to be
   * chosen. A [[snapshot]]'s viewer moves on from it at a refresh.
   */
  #path: string;
  /** Titled by where its [[snapshot]] was taken, so it does not come back after a reload. */
  #named: boolean;
  /** The engine memory its engine last reported, told again to a view that is rebuilt. */
  #engineMemory: number | undefined;
  /** The link the page's Reopen writes under (`reopensUnder`). */
  #linkBase = "";

  /**
   * Open a tab on the file, in `column`, before anything has read it.
   *
   * Titled with the file's name unless told otherwise: a [[snapshot]] is
   * a temp file whose name says nothing, and is titled by where it was taken.
   */
  static open(
    assets: vscode.Uri,
    memory: ViewerMemory,
    path: string,
    column: vscode.ViewColumn,
    title?: string,
  ): ViewerTab {
    const panel = vscode.window.createWebviewPanel(
      VIEWER_PANEL_TYPE,
      title ?? tabTitle(path),
      column,
      tabOptions(assets),
    );
    return new ViewerTab(panel, assets, memory, path, title !== undefined);
  }

  /**
   * Open a tab with no file yet, from the palette: its path field over an
   * empty grid, and nothing read until a file is typed or browsed for in it
   * (`chosen`).
   */
  static choose(assets: vscode.Uri, memory: ViewerMemory): ViewerTab {
    const panel = vscode.window.createWebviewPanel(
      VIEWER_PANEL_TYPE,
      NEW_VIEWER,
      vscode.ViewColumn.Active,
      tabOptions(assets),
    );
    const tab = new ViewerTab(panel, assets, memory, "", false);
    tab.#relay.choose();
    return tab;
  }

  /**
   * The tab VS Code opens again after a window reload, on the file it was of,
   * or with none when `path` is empty (ADR-0063). Nothing is read until the
   * caller asks, as for `open`.
   */
  static revive(
    panel: vscode.WebviewPanel,
    assets: vscode.Uri,
    memory: ViewerMemory,
    path: string,
  ): ViewerTab {
    panel.webview.options = tabOptions(assets);
    const tab = new ViewerTab(panel, assets, memory, path, false);
    if (path === "") {
      tab.#relay.choose();
    }
    return tab;
  }

  private constructor(
    panel: vscode.WebviewPanel,
    assets: vscode.Uri,
    memory: ViewerMemory,
    path: string,
    named: boolean,
  ) {
    this.#panel = panel;
    panel.iconPath = tabIcon(assets);
    this.#assets = assets;
    this.#path = path;
    this.#named = named;
    this.#relay = new ViewerRelay(
      {
        tell: (message: ToView) => panel.webview.postMessage(message),
        get title() {
          return panel.title;
        },
        named,
        saves: memory.saves,
        cancellable: true,
        // A tab on a file; not a snapshot's, which stands for a variable.
        pointable: !named,
      },
      path,
    );
    panel.webview.onDidReceiveMessage((message: FromView) => {
      if (message.type === "cancelOpen") {
        // The tab goes, which is what stops the engine: a cancel says nothing (ADR-0028).
        return this.dispose();
      }
      helpWidthAsked(message, memory.helpWidth, (told) => panel.webview.postMessage(told));
      if (message.type === "ready") {
        this.#keep();
        if (this.#engineMemory !== undefined) {
          void panel.webview.postMessage({
            type: "engineMemory",
            bytes: this.#engineMemory,
          } satisfies ToView);
        }
        focusActive(panel);
      }
      void this.#relay.asked(message);
    });
    panel.onDidDispose(() => {
      this.#closed = true;
      this.#stop.stop();
      this.#relay.viewer?.close();
      for (const listener of this.#closers) {
        listener();
      }
    });
    panel.onDidChangeViewState(() => {
      this.#change();
      focusActive(panel);
    });
    panel.webview.html = viewerPage(panel.webview, assets, panel.title);
  }

  /** The file the tab is of, or nothing while a new viewer's is still to be chosen. */
  get path(): string {
    return this.#path;
  }

  /** A new viewer's file has been chosen: the tab is named after it, and it is read as any viewer's is. */
  chosen(path: string): void {
    this.#path = path;
    this.#panel.title = tabTitle(path);
    this.#relay.chosen(path);
    this.#keep();
    this.#change();
  }

  /**
   * The tab is of another file now, its path pointed there (ADR-0061): named
   * after it, and opened on it from now on. Told before the read answers it.
   */
  moved(path: string): void {
    this.#path = path;
    this.#relay.path = path;
    this.#panel.title = tabTitle(path);
    this.#keep();
    this.#change();
  }

  /**
   * The [[text table]] on disk the tab holds, which *Open as Text* opens
   * (ADR-0076); nothing for a [[binary table]], a [[snapshot]] or a viewer
   * with no file yet.
   */
  get textFile(): string | undefined {
    return !this.#named && textTable(this.#path) ? this.#path : undefined;
  }

  /** The column the tab is in, where *Open as Text* opens its file. */
  get column(): vscode.ViewColumn | undefined {
    return this.#panel.viewColumn;
  }

  /** Be told when it comes to the front or leaves it, and when its file changes. */
  onChange(listener: () => void): void {
    this.#changers.push(listener);
  }

  /** Tell each `onChange` listener. */
  #change(): void {
    for (const listener of this.#changers) {
      listener();
    }
  }

  /**
   * Have the page hold back the tab's file for a window reload (ADR-0063),
   * and for its Reopen, should it be an [[orphaned tab]] (ADR-0081).
   */
  #keep(): void {
    void this.#panel.webview.postMessage(
      keepMessage(keptViewer(this.#path, this.#named), this.#linkBase),
    );
  }

  /** This host's `vscode://` link to Captain Grid, which the page's Reopen writes under (ADR-0081). */
  reopensUnder(base: string): void {
    this.#linkBase = base;
    this.#keep();
  }

  /** Be asked what the path field's Enter and browse button come to. */
  onPointing(pointing: Pointing): void {
    this.#relay.onPointing(pointing);
  }

  /** The host has done with a typed path (`ViewerRelay.pointed`). */
  pointed(refused?: string): void {
    this.#relay.pointed(refused);
  }

  /** A file picked in the browse dialog (`ViewerRelay.picked`). */
  picked(path: string): void {
    this.#relay.picked(path);
  }

  /** The [[recent path]]s the field offers (`ViewerRelay.recalled`). */
  recalled(paths: RecentPath[]): void {
    this.#relay.recalled(paths);
  }

  /**
   * The file on disk the tab shows, which a read records as a [[recent
   * path]]; nothing for a [[snapshot]] or a viewer with no file yet.
   */
  get file(): string | undefined {
    return this.#named || this.#path === "" ? undefined : this.#path;
  }

  /** Whether the user has closed it. A closed tab is nothing to open a viewer into. */
  get closed(): boolean {
    return this.#closed;
  }

  /** What the tab is called. */
  get title(): string {
    return this.#panel.title;
  }

  /** Whether it shows a [[snapshot]], titled by where it was taken. */
  get snapshot(): boolean {
    return this.#named;
  }

  /** Call the tab something else: a snapshot taken again, somewhere else in the program. */
  retitle(title: string): void {
    this.#panel.title = title;
  }

  /**
   * What the opening engine is started under: stopped by the Cancel on the
   * ghost, and by the tab closing, which are one decision (ADR-0054).
   */
  get cancellation(): Cancellation {
    return this.#stop;
  }

  /** The first read is waiting on something its heading does not say, or no longer. */
  step(step: string | undefined): void {
    this.#relay.step(step);
  }

  /** The first read waits on [[setup]], or no longer (`ViewerRelay.setup`). */
  setup(progress: SetupProgress | undefined): void {
    this.#relay.setup(progress);
  }

  /** Be told when a button on the setup card is pressed. */
  onSetupPressed(listener: (action: SharedSetupButton) => void): void {
    this.#relay.onSetupPressed(listener);
  }

  /** The viewer it is showing, once one has opened. */
  get viewer(): Viewer | undefined {
    return this.#relay.viewer;
  }

  /** Be told when the user closes it. */
  onClose(listener: () => void): void {
    this.#closers.push(listener);
  }

  /** Be told when the user asks to read the file again, and under what source if a new one. */
  onRead(listener: (source: Source | undefined) => void): void {
    this.#relay.onRead(listener);
  }

  /** Run `text` as the filter, as a link asks (`ViewerRelay.filter`). */
  filter(text: string): void {
    this.#relay.filter(text);
  }

  /** The file has moved on disk, or a read has caught up with it (`ViewerRelay.stale`). */
  stale(stale: boolean): void {
    this.#relay.stale(stale);
  }

  /** The [[snapshot]]'s session has ended (`ViewerRelay.ended`). */
  ended(): void {
    this.#relay.ended();
  }

  /** The file is being read again under another source (`ViewerRelay.rereading`). */
  rereading(source: Source): void {
    this.#relay.rereading(source);
  }

  /** A read has answered (`ViewerRelay.readAnswered`): of another file, when `swapped`. */
  readAnswered(stale: boolean, swapped = false): void {
    this.#relay.readAnswered(stale, swapped);
  }

  /**
   * Its engine has reported its [[engine memory]], which a long wait's clock
   * line says, or nothing when the setting turns the number off.
   */
  engineMemory(bytes: number | undefined): void {
    this.#engineMemory = bytes;
    void this.#panel.webview.postMessage({ type: "engineMemory", bytes } satisfies ToView);
  }

  /** Show a viewer that has opened: a first one, or a retry after a crash. */
  attach(viewer: Viewer): void {
    // Not told: the page is rebuilt, so a retry after a crash starts from a
    // grid that holds nothing of the dead engine's windows, and the rebuilt
    // page's `ready` is what tells it.
    this.#relay.attach(viewer, false);
    this.#panel.webview.html = viewerPage(this.#panel.webview, this.#assets, this.#panel.title);
  }

  /** Say what went wrong, in the tab, where the user is looking. */
  report(message: string, explained?: Explained, remedy?: (action: RemedyAction) => void): void {
    this.#relay.report(message, explained, remedy);
  }

  /** The file could not be opened (`ViewerRelay.unopened`). */
  unopened(explained: Explained, remedy: (action: RemedyAction) => void): void {
    this.#relay.unopened(explained, remedy);
  }

  /** The file is being opened again (`ViewerRelay.retrying`). */
  retrying(): void {
    this.#relay.retrying();
  }

  /** `captainGrid.rowNumbers` or `firstRowNumber` has changed (`ViewerRelay.renumber`). */
  renumber(): void {
    this.#relay.renumber();
  }

  /** Whether it is the tab in front, which a palette command acts on. */
  get active(): boolean {
    return this.#panel.active;
  }

  /** *Use Selected Row as Header*, from the palette: relayed, as a comparison's is (ADR-0064). */
  useSelectedRow(): void {
    const message: ToView = { type: "useSelectedRow" };
    void this.#panel.webview.postMessage(message);
  }

  /** An item of the grid's context menu: relayed, as a comparison's is (ADR-0068). */
  gridMenu(item: GridMenuItem): void {
    const message: ToView = { type: "gridMenu", item };
    void this.#panel.webview.postMessage(message);
  }

  /** *Help*, from the title bar or the palette: relayed, as a comparison's is (ADR-0072). */
  help(): void {
    const message: ToView = { type: "help" };
    void this.#panel.webview.postMessage(message);
  }

  /** *Save shown rows as…*, from the palette: relayed, as a comparison's is. */
  saveAs(): void {
    const message: ToView = { type: "saveAs" };
    void this.#panel.webview.postMessage(message);
  }

  /** *Focus Filter*, from its key or the palette: relayed, as a comparison's is. */
  focusFilter(): void {
    const message: ToView = { type: "focusFilter" };
    void this.#panel.webview.postMessage(message);
  }

  /** *Clear Filter*, from its key or the palette: relayed, as a comparison's is. */
  clearFilter(): void {
    const message: ToView = { type: "clearFilter" };
    void this.#panel.webview.postMessage(message);
  }

  /** *Next Match* or *Previous Match*, from F3, Shift+F3 or the palette: relayed, as a comparison's is (ADR-0113). */
  stepMatch(direction: Direction): void {
    const message: ToView = { type: "stepMatch", direction };
    void this.#panel.webview.postMessage(message);
  }

  /** *Go to Column*, from its key or the palette: relayed, as a comparison's is. */
  goToColumn(): void {
    const message: ToView = { type: "goToColumn" };
    void this.#panel.webview.postMessage(message);
  }

  /** *Read As…*, from its key or the palette: relayed, as a comparison's is. */
  readAs(): void {
    const message: ToView = { type: "readAs" };
    void this.#panel.webview.postMessage(message);
  }

  /** *Refresh*, from its key or the palette: relayed, as a comparison's is. */
  refresh(): void {
    const message: ToView = { type: "refreshPressed" };
    void this.#panel.webview.postMessage(message);
  }

  /** *Show Rows*, *Show Columns* or *Switch Page*: relayed, as a comparison's is. */
  showPage(page: PageAsked): void {
    const message: ToView = { type: "page", page };
    void this.#panel.webview.postMessage(message);
  }

  /** Bring it forward, in `column`: a file already open is not opened twice. */
  reveal(column: vscode.ViewColumn): void {
    this.#panel.reveal(column);
  }

  dispose(): void {
    this.#panel.dispose();
  }
}

/** A viewer's page in `webview`: the grid's, named the viewer's. */
function viewerPage(webview: vscode.Webview, assets: vscode.Uri, title: string): string {
  return tabPage(webview, assets, title, { grid: "viewer" });
}
