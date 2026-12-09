/**
 * The comparison as an editor tab, and the relay between it and the engine.
 *
 * A normal editor tab rather than a panel or a side view: two files being
 * compared is a document the user opens, splits, drags to another group and
 * closes, and VS Code already knows how to do all of that with an editor.
 *
 * The tab owns the engine's lifetime. ADR-0011 asks for one process per
 * comparison that dies with the tab, and this is where that becomes true:
 * closing the tab closes the comparison, which kills the process. Nothing else
 * holds one open.
 *
 * **The host relays and does not read.** A window arrives as the JSON string
 * the engine wrote and is posted on unchanged (ADR-0011). The only messages
 * this file understands are the ones in `messages.ts`, and windows are not
 * among the ones it looks inside.
 *
 * A webview is kept while its tab is hidden (ADR-0060) but can still be
 * rebuilt — reloaded, or its tab moved to another window — so the view says
 * `ready` and is told what the comparison opened as, rather than being told
 * once and expected to remember. The engine is what remembers.
 *
 * **The tab opens before the comparison does** (ADR-0054). Until the engine
 * answers, the tab is told what is being compared and which step it is on, and
 * stands a ghost of the grid with a Cancel; the Cancel and closing the tab are
 * one decision, and both kill the opening engine (ADR-0028).
 *
 * **A [[new comparison]] opens before it has a pair.** Until both sides are
 * chosen the tab is titled *New Comparison*, starts no engine and remembers
 * nothing; each pane is a path field and a browse button, whose answers the
 * host decides (`swap.ts`). Once both are chosen it is told its pair and opens
 * as any comparison does.
 */
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import * as vscode from "vscode";
import type { Comparison, ComparisonPaths } from "../engine/comparison.ts";
import type { SharedSetupButton, SetupProgress } from "../engine/setup.ts";
import type { Reading } from "./reading.ts";
import { Stop } from "../engine/supervise.ts";
import type { Cancellation } from "../engine/supervise.ts";
import { frameWithFile, pairLabel } from "../engine/comparison.ts";
import { CANCELLED, EngineError, sentence } from "../engine/errors.ts";
import { SIDES, TableReads, type Side } from "../stale.ts";
import { stampOf } from "../stamp.ts";
import { asksGrid, comparisonRouter, opened } from "./router.ts";
import type {
  Direction,
  Explained,
  RemedyAction,
  FromView,
  GridMenuItem,
  Profile,
  StageAction,
  ToView,
  Ways,
} from "./messages.ts";
import { SWAP_SIDES, type RecentPath } from "./messages.ts";
import type { PageAsked } from "./columns-page.ts";
import { rememberedWidths } from "./geometry.ts";
import { alone, remembered, toldFiles } from "./profile.ts";
import type { ChangeLine } from "./profile.ts";
import { sheetsRead, type PairMemory } from "../memory.ts";
import { rememberedSplit } from "./split.ts";
import { keepMessage, keptComparison, reopenedComparison } from "../restore.ts";
import { shownPath, tabTitle, type FootFile } from "./viewer.ts";
import { differenceStem, shownStem } from "./save-as.ts";
import { SaveFlow, type SaveHost } from "./save-flow.ts";
import { firstRow, rowNumbers, sameSettings } from "../settings.ts";
import { exchange, swappable, type Chosen, type Exchanging } from "../swap.ts";
import type { Comparing } from "../settings.ts";

/** The view type a comparison tab is registered under. */
export const VIEW_TYPE = "captainGrid.comparison";

/** What a [[new comparison]] is titled until both its files are chosen. */
export const NEW_COMPARISON = "New Comparison";

/** What a new comparison's tab asks the host while it chooses its files. */
export type Choice = {
  /** The user typed a path into a side's field and pressed Enter. */
  point(side: Side, text: string): void;
  /** The user pressed a side's browse button. */
  browse(side: Side): void;
};

/**
 * Where the [[pane divider]] was left, kept somewhere a closed tab cannot take
 * with it.
 *
 * The webview is kept while its tab is hidden (`tabOptions`) but torn down
 * when it is closed, so the split has to be held outside it for the user to
 * find the one they were reading at when they open the pair again. One value
 * rather than one per pair: the split is a fact about the window the user is
 * reading in, not about the two files.
 */
export type SplitMemory = {
  read(): unknown;
  write(fraction: number): void;
};

/**
 * Where the user last left the help panel's width (ADR-0102), kept beside the
 * split and for the same reason: the width is a fact about the window the user
 * reads in. A viewer's tab and a comparison's tab keep the one value.
 */
export type HelpWidthMemory = {
  read(): unknown;
  write(width: number): void;
};

/**
 * What a tab's host does with the help panel's width, for a viewer and a
 * comparison alike (parity): tell it to a view that is built (`ready`), and
 * keep the width the view sends when the user lets go of the panel's edge. A
 * value that is not a positive number is no memory; the view holds the rest to
 * its limits (`helpDock`).
 */
export function helpWidthAsked(
  message: FromView,
  memory: HelpWidthMemory,
  tell: (message: ToView) => unknown,
): void {
  if (message.type !== "ready" && message.type !== "helpWidth") {
    return;
  }
  const width = message.type === "helpWidth" ? message.width : memory.read();
  if (typeof width !== "number" || !Number.isFinite(width) || width <= 0) {
    return;
  }
  if (message.type === "ready") {
    tell({ type: "helpWidth", width });
  } else {
    memory.write(width);
  }
}

/**
 * What a comparison tab remembers outside itself, and the [[rule]]s and
 * [[epsilon]] the user's settings hold now (`settings.ts`), which every apply
 * is made under whatever the view sent.
 *
 * `pairs` holds the [[column width]]s the user set and the [[comparison
 * profile]] they last applied, per pair of paths and of sheets (`memory.ts`):
 * a width or a role is a fact about a column of these two tables, and says
 * nothing about the next pair, or the next sheet. The profile is written on
 * apply and never on edit (ADR-0013), so a set of staged changes the user
 * walked away from leaves nothing behind.
 */
export type Memory = {
  split: SplitMemory;
  helpWidth: HelpWidthMemory;
  pairs: PairMemory;
  settings: () => Comparing;
  /** Where a [[save as]] asks and tells, which keeps the last choice of each tab kind. */
  saves: SaveHost;
};

export class ComparisonTab {
  #panel: vscode.WebviewPanel;
  /** The comparison it is showing: nothing until the engine has answered once. */
  #comparison: Comparison | undefined;
  /** Where the grid's [[grid question]]s are answered (ADR-0073). */
  #router: ReturnType<typeof comparisonRouter>;
  /** The pair it was asked to compare, which names it before anything has been read. */
  #paths: ComparisonPaths;
  /** The link the page's Reopen writes under (`reopensUnder`). */
  #linkBase = "";
  /** Tripped by Cancel or by the tab closing, while the comparison is still opening. */
  #stop = new Stop();
  /** When the comparison was asked for, which the ghost's clock counts from. */
  #since = Date.now();
  /** The step the opening engine is on, as the ghost says it. */
  #step = "Starting";
  /** The [[setup]] the opening waits on, which the ghost's card shows. */
  #setup: SetupProgress | undefined;
  /** What the buttons on the setup card do. */
  #setupPressed: (action: SharedSetupButton) => void = () => {};
  /** Why the pair could not be opened, held so a rebuilt view still says it. */
  #unopened: Explained | undefined;
  /** What the buttons under `#unopened` do. */
  #remedy: (action: RemedyAction) => void = () => {};
  #assets: vscode.Uri;
  #memory: Memory;
  #closed = false;
  /**
   * The sides that have moved on disk since the pair was read (ADR-0024).
   *
   * Held here rather than in the webview because the webview can be rebuilt
   * (ADR-0060): a comparison that went stale before a reload has to still be
   * saying so after it.
   */
  #changed: Side[] = [];
  /** Snapshots that cannot be taken again, and why: the control is off, for good (ADR-0024). */
  #ended: Reading["ended"] = false;
  /**
   * The pair the tab opened on, which widths and a profile are remembered
   * under: a comparison of [[snapshot]]s moves on to new files at each
   * refresh, and what the user set on it stays with the tab.
   */
  #openedOn: ComparisonPaths;
  /** Each pair of sheets as at the last read by this tab, so the view is told when a read finds it unchanged. */
  #reads = new TableReads(stampOf);
  #readers: Array<() => void> = [];
  #pointers: Array<(side: Side, text: string) => void> = [];
  #sheeters: Array<(side: Side, sheet: string) => void> = [];
  /**
   * When the latest apply was asked for, and what the view said it applies,
   * held for the reason `#turning` is: a view rebuilt while it recomputes
   * stands its ghost again on the same clock. Read only while one runs.
   */
  #lastApply: { since: number; changes: ChangeLine[] } = { since: 0, changes: [] };
  /**
   * The sheet each side is being read on, after its tab was pressed, and since
   * when, held for the reason `#changed` is: a view rebuilt while it reads
   * lights that tab and stands its pane's ghost on the same clock.
   */
  #turning: Partial<Record<Side, { sheet: string; since: number }>> = {};
  #browsers: Array<(side: Side) => void> = [];
  #recallers: Array<(side: Side) => void> = [];
  #forgetters: Array<(path: string) => void> = [];
  #exchangers: Array<() => void> = [];
  /**
   * The split this tab's panes were last drawn at or dragged to. The split in
   * memory is one for the window, and a drag in another tab changes it.
   */
  #split: number | undefined;
  /** Each file as its pane names it, measured when the alignment on screen was read. */
  #feet: Record<Side, FootFile> | undefined;
  /**
   * Which ways the [[difference cursor]] can go, as the view last said.
   *
   * Held here for the reason `#changed` is: the webview can be rebuilt, and
   * the arrows have to be right the moment it is.
   * Nowhere until the view says otherwise, which is what a tab still reading is.
   */
  #ways: Ways = { previous: false, next: false };
  #standers: Array<(ways: Ways, canExchange: boolean) => void> = [];
  /** Who is told when it comes to the front or leaves it. */
  #fronters: Array<() => void> = [];
  /** The engine memory its engine last reported, told again to a view that is rebuilt. */
  #engineMemory: number | undefined;
  /**
   * What a [[new comparison]]'s sides hold while it chooses its files, and
   * nothing once it has a pair, or for a tab opened on one.
   */
  #chosen: Chosen | undefined;
  #choice: Choice | undefined;

  /**
   * Open a tab on a pair before anything has read it (ADR-0054): the caller
   * starts the comparison under `cancellation` and hands it over with `opened`.
   */
  static open(assets: vscode.Uri, paths: ComparisonPaths, memory: Memory): ComparisonTab {
    const panel = vscode.window.createWebviewPanel(
      VIEW_TYPE,
      pairLabel(paths),
      vscode.ViewColumn.Active,
      tabOptions(assets),
    );
    return new ComparisonTab(panel, assets, paths, memory);
  }

  /**
   * Open a [[new comparison]]: a tab with neither file chosen, which starts
   * nothing until `paired` hands it both.
   */
  static choose(assets: vscode.Uri, memory: Memory): ComparisonTab {
    const panel = vscode.window.createWebviewPanel(
      VIEW_TYPE,
      NEW_COMPARISON,
      vscode.ViewColumn.Active,
      tabOptions(assets),
    );
    return new ComparisonTab(panel, assets, { left: null, right: null }, memory, {});
  }

  /**
   * The tab VS Code opens again after a window reload, on the pair it was of,
   * or choosing its files when both sides are empty (ADR-0063). Nothing is
   * read until the caller asks, as for `open`.
   */
  static revive(
    panel: vscode.WebviewPanel,
    assets: vscode.Uri,
    paths: ComparisonPaths,
    memory: Memory,
  ): ComparisonTab {
    panel.webview.options = tabOptions(assets);
    const choosing = paths.left === null && paths.right === null;
    return new ComparisonTab(panel, assets, paths, memory, choosing ? {} : undefined);
  }

  private constructor(
    panel: vscode.WebviewPanel,
    assets: vscode.Uri,
    paths: ComparisonPaths,
    memory: Memory,
    chosen?: Chosen,
  ) {
    this.#panel = panel;
    panel.iconPath = tabIcon(assets);
    this.#chosen = chosen;
    this.#assets = assets;
    this.#paths = paths;
    this.#memory = memory;
    this.#router = comparisonRouter({
      current: () => opened(this.#open()),
      running: () => this.#open(),
      tell: (message) => this.#tell(message),
      clipboard: (text) => vscode.env.clipboard.writeText(text),
      // The difference file is suggested as `<left>-vs-<right>`, one table as
      // `<file>.shown`, in the left file's folder.
      saving: new SaveFlow(memory.saves, {
        kind: "comparison",
        own: () => SIDES.flatMap((side) => this.#paths[side] ?? []),
        // With no file yet, the home folder itself.
        folder: () => {
          const path = this.#paths.left ?? this.#paths.right;
          return path === null ? homedir() : dirname(path);
        },
        stems: () => {
          const { left, right } = this.#savedFiles();
          return {
            diff: differenceStem(left, right),
            left: shownStem(left),
            right: shownStem(right),
          };
        },
        files: () => {
          const { left, right } = this.#savedFiles();
          return { left: tabTitle(left), right: tabTitle(right) };
        },
      }),
    });
    this.#openedOn = paths;
    panel.webview.onDidReceiveMessage((message: FromView) => void this.#asked(message));
    // Closing the tab is what stops the engine. Everything the comparison held
    // goes with the process, which is the whole of ADR-0011's memory promise;
    // an engine still opening is killed by the stop (ADR-0028).
    panel.onDidDispose(() => {
      this.#closed = true;
      this.#stop.stop();
      this.#comparison?.close();
    });
    // The arrows are one pair for the whole window, so whichever tab comes to
    // the front says what they are.
    panel.onDidChangeViewState(() => {
      if (panel.active) {
        this.#stand();
      }
      for (const listener of this.#fronters) {
        listener();
      }
      focusActive(panel);
    });
    panel.webview.html = this.#html();
  }

  /**
   * What the opening engine is started under: stopped by the Cancel in the
   * tab, and by the tab closing, which are one decision (ADR-0054).
   */
  get cancellation(): Cancellation {
    return this.#stop;
  }

  /** What a new comparison's sides hold while it chooses; nothing once it has a pair. */
  get chosen(): Chosen | undefined {
    return this.#chosen;
  }

  /** Be asked what a new comparison's path fields and browse buttons come to. */
  onChoosing(choice: Choice): void {
    this.#choice = choice;
  }

  /** A side of a new comparison has been chosen, with the other still to choose. */
  chose(chosen: Chosen): void {
    this.#chosen = chosen;
    void this.#choosing();
  }

  /**
   * A new comparison has both its files: it is a comparison of them from now,
   * named after them, and the caller opens it as any other (ADR-0054).
   */
  paired(paths: ComparisonPaths): void {
    this.#chosen = undefined;
    this.#paths = paths;
    this.#openedOn = paths;
    this.#since = Date.now();
    this.#panel.title = pairLabel(paths);
    this.#keep();
    void this.#comparing();
  }

  /** The opening engine has reached another step: say it on the ghost. */
  step(step: string): void {
    // The steps of a later read or apply are its own notification's, not a ghost's.
    if (this.#comparison !== undefined) {
      return;
    }
    this.#step = step;
    void this.#comparing();
  }

  /**
   * The opening waits on [[setup]], which has moved: show it on the ghost.
   * Nothing, once setup is done: the ghost is the comparison's again.
   */
  setup(progress: SetupProgress | undefined): void {
    if (this.#comparison !== undefined || progress === this.#setup) {
      return;
    }
    this.#setup = progress;
    void this.#comparing();
  }

  /** Be told when a button on the setup card is pressed. */
  onSetupPressed(listener: (action: SharedSetupButton) => void): void {
    this.#setupPressed = listener;
  }

  /**
   * The comparison has answered: show it. Settings changed while it opened
   * are applied now, as they would have been to a tab already open.
   */
  opened(comparison: Comparison): void {
    this.#hold(comparison);
    this.#unopened = undefined;
    // The state of the control first, as at `ready`: a frame compared with a
    // file has a note on it from the start.
    void this.#tell(this.#reading());
    void this.#opened();
    this.reapplySettings();
  }

  /**
   * Show `comparison` from now on, and say whether it can be exchanged each
   * time it starts or stops a read or a recomputation.
   */
  #hold(comparison: Comparison): void {
    this.#comparison = comparison;
    comparison.onBusy(() => {
      if (this.#comparison === comparison) {
        this.#stand();
      }
    });
    this.#stand();
  }

  /**
   * Whether *Swap Sides* can be pressed (ADR-0067): only while the tab holds
   * an open comparison on a live engine, and nothing reads or recomputes. Not
   * while it opens, nor on a [[new comparison]] with no pair yet, nor after a
   * crash took the engine. An [[engine error]] that leaves the alignment live,
   * such as a refresh of a deleted file, does not turn it off. A stale
   * comparison can be exchanged: the tables held are compared, and no file is
   * read.
   */
  get canExchange(): boolean {
    const comparison = this.#comparison;
    return (
      !this.#closed &&
      this.#chosen === undefined &&
      comparison !== undefined &&
      comparison.alive &&
      !comparison.applying &&
      !comparison.reading
    );
  }

  /** Whether the user has closed it. A closed tab is nothing to reopen into. */
  get closed(): boolean {
    return this.#closed;
  }

  /** What the tab is called: its two files, as the tab strip shows them. */
  get title(): string {
    return this.#panel.title;
  }

  /** Whether this is the tab the user is in, which is the one a keybinding means. */
  get active(): boolean {
    return this.#panel.active;
  }

  /**
   * Walk the differences: the keybinding arriving in the tab that has focus.
   *
   * Which difference that is is the view's question, because only the view
   * knows where the user is and under which lens — the host relays the
   * direction and nothing else.
   *
   * The tab is given the focus as well: the command can come from the palette,
   * which leaves the focus outside the tab, where the Esc that puts the cursor
   * away never reaches the grid.
   */
  moveCursor(direction: Direction): void {
    this.#panel.reveal(undefined, false);
    // No differences to walk while the ghost stands (ADR-0054).
    if (this.#comparison === undefined) {
      return;
    }
    void this.#tell({ type: "cursor", direction });
  }

  /** Be told when it comes to the front or leaves it. */
  onFront(listener: () => void): void {
    this.#fronters.push(listener);
  }

  /**
   * Its engine has reported its [[engine memory]], which a long wait's clock
   * line says, or nothing when the setting turns the number off.
   */
  engineMemory(bytes: number | undefined): void {
    this.#engineMemory = bytes;
    void this.#tell({ type: "engineMemory", bytes });
  }

  /**
   * Be told which ways the cursor can go, and whether the sides can be
   * exchanged (`canExchange`): whenever either may have changed, and whenever
   * this tab comes to the front.
   */
  onStanding(listener: (ways: Ways, canExchange: boolean) => void): void {
    this.#standers.push(listener);
  }

  #stand(): void {
    for (const listener of this.#standers) {
      listener(this.#ways, this.canExchange);
    }
    // The page's own *Swap Sides* button, on the path row (ADR-0070).
    void this.#tell({ type: "exchangeable", can: this.canExchange });
  }

  /**
   * One of the staged profile's commands, from the keyboard or the palette.
   *
   * Relayed rather than acted on, for the cursor's reason: the draft is the
   * view's, so only the view knows what applying it would send.
   */
  stage(action: StageAction): void {
    void this.#tell({ type: "stage", action });
  }

  /**
   * *Use Selected Row as Header*, from the palette: relayed, as `stage` is,
   * since only the view knows which row is selected (ADR-0064).
   */
  useSelectedRow(): void {
    void this.#tell({ type: "useSelectedRow" });
  }

  /**
   * An item of the grid's context menu: relayed, since only the view knows
   * what was right-clicked (ADR-0068).
   */
  gridMenu(item: GridMenuItem): void {
    void this.#tell({ type: "gridMenu", item });
  }

  /** *Help*, from the title bar or the palette: relayed, because the help panel is the view's (ADR-0072). */
  help(): void {
    void this.#tell({ type: "help" });
  }

  /** *Clear Filter*, from its key or the palette: relayed, because the filter bar is the view's. */
  clearFilter(): void {
    void this.#tell({ type: "clearFilter" });
  }

  /** *Next Match* or *Previous Match*, from F3, Shift+F3 or the palette: relayed, because the filter bar is the view's (ADR-0113). */
  stepMatch(direction: Direction): void {
    void this.#tell({ type: "stepMatch", direction });
  }

  /** *Save shown rows as…*, from the palette: relayed, because the Save as panel is the view's. */
  saveAs(): void {
    void this.#tell({ type: "saveAs" });
  }

  /** *Focus Filter*, from its key or the palette: relayed, because the filter box is the view's. */
  focusFilter(): void {
    void this.#tell({ type: "focusFilter" });
  }

  /** *Go to Column*, from its key or the palette: relayed, because Go to column is the view's. */
  goToColumn(): void {
    void this.#tell({ type: "goToColumn" });
  }

  /** *Read As…*, from its key or the palette: relayed, because *Read as* is the view's. */
  readAs(): void {
    void this.#tell({ type: "readAs" });
  }

  /** *Refresh*, from its key or the palette: relayed, as a click on the view's control reads again. */
  refresh(): void {
    void this.#tell({ type: "refreshPressed" });
  }

  /** *Show Rows*, *Show Columns* or *Switch Page*: relayed, because the pages are the view's. */
  showPage(page: PageAsked): void {
    void this.#tell({ type: "page", page });
  }

  /**
   * The settings have changed: compare again under them, unless the
   * comparison on screen already is. The roles and sources stay as applied,
   * and the roles this layout could not place go back out with them, as they
   * do from the view.
   *
   * Not while an apply runs: sending another would cancel the user's, and the
   * one in flight is asked afresh when it lands.
   */
  reapplySettings(): void {
    const comparison = this.#comparison;
    if (this.#closed || comparison === undefined || comparison.applying) {
      return;
    }
    const { profile, dropped } = comparison.opened;
    const settings = this.#memory.settings();
    if (sameSettings(profile, settings)) {
      return;
    }
    void this.#apply(remembered(profile, dropped));
  }

  /** `captainGrid.rowNumbers` or `firstRowNumber` has changed: the grid draws its row numbers again, or stops, without reading again. */
  renumber(): void {
    void this.#tell(numbering());
  }

  /** The comparison it is showing, which a crash retry replaces; nothing while it opens. */
  get comparison(): Comparison | undefined {
    return this.#comparison;
  }

  /** Be told that the user pressed the control, which is the one thing that reads. */
  onRead(listener: () => void): void {
    this.#readers.push(listener);
  }

  /** Be told that the user typed a path into a side's field and pressed Enter. */
  onPoint(listener: (side: Side, text: string) => void): void {
    this.#pointers.push(listener);
  }

  /** Be told that the user pressed a side's sheet tab. */
  onSheet(listener: (side: Side, sheet: string) => void): void {
    this.#sheeters.push(listener);
  }

  /**
   * The pair the tab opened on, which the profile and widths are remembered
   * under (`#openedOn`).
   */
  get openedOn(): ComparisonPaths {
    return this.#openedOn;
  }

  /** A side's sheet tab was pressed: its sheet is waited on, and then read. */
  turning(side: Side, sheet: string): void {
    const since = Date.now();
    this.#turning[side] = { sheet, since };
    void this.#tell({ type: "turning", side, sheet, since });
  }

  /**
   * The host has done with a side's sheet tab pressed, whatever it came to: the
   * view stops waiting on it, and lights the sheet on screen again if it was
   * not read.
   */
  turned(side: Side, sheet: string): void {
    if (this.#turning[side]?.sheet === sheet) {
      delete this.#turning[side];
    }
    void this.#tell({ type: "turned", side, sheet });
  }

  /**
   * Be told that an exchange has landed: what the host holds per side, such
   * as a watcher or a snapshot's session, goes to the other side.
   */
  onExchanged(listener: () => void): void {
    this.#exchangers.push(listener);
  }

  /** Be told that the user pressed a side's browse button. */
  onBrowse(listener: (side: Side) => void): void {
    this.#browsers.push(listener);
  }

  /** A file was picked in a side's dialog: the view points that side at it. */
  picked(side: Side, path: string): void {
    void this.#tell({ type: "picked", side, path });
  }

  /**
   * Be told that a side's path field got the focus and asks for its
   * [[recent path]]s, in a new comparison as in one that has opened.
   */
  onRecent(listener: (side: Side) => void): void {
    this.#recallers.push(listener);
  }

  /** The [[recent path]]s a side's field offers, as `onRecent` asked. */
  recalled(side: Side, paths: RecentPath[]): void {
    void this.#tell({ type: "recalled", side, paths });
  }

  /** The file a side shows now, chosen or opened, or nothing. */
  shows(side: Side): string | undefined {
    return (this.#comparison?.paths[side] ?? this.#chosen?.[side]) || undefined;
  }

  /**
   * Be told that the user removed a [[recent path]] from a side's field, in a
   * new comparison as in one that has opened.
   */
  onForget(listener: (path: string) => void): void {
    this.#forgetters.push(listener);
  }

  #recall(side: Side): void {
    for (const listener of [...this.#recallers]) {
      listener(side);
    }
  }

  /** Each file as a save names it: the name the tab gives it, or its path. */
  #savedFiles(): Record<Side, string> {
    return {
      left: this.#paths.names?.left ?? this.#paths.left ?? "left",
      right: this.#paths.names?.right ?? this.#paths.right ?? "right",
    };
  }

  #forget(path: string): void {
    for (const listener of [...this.#forgetters]) {
      listener(path);
    }
  }

  /**
   * The host has done with a path typed into `side`'s field: the field shows
   * the path in force again, unless `refused` says why the typed one could
   * not be compared, which keeps what was typed for the user to correct.
   */
  pointed(side: Side, refused?: string): void {
    void this.#tell({
      type: "pointed",
      side,
      ...(refused === undefined ? {} : { refused }),
    });
  }

  /**
   * A side has been read from another file: the tab is of the new pair now.
   *
   * Its title names it, and the widths and the profile it remembers are kept
   * under it, since a different pair of files is a different comparison. What
   * the view had staged against the old pair is dropped there (ADR-0055).
   * `changed` is what is stale under it, as a read's is.
   */
  swapped(changed: Side[]): void {
    const comparison = this.#comparison;
    if (comparison === undefined) {
      return;
    }
    this.#paths = comparison.paths;
    this.#openedOn = comparison.paths;
    this.#changed = changed;
    this.#panel.title = pairLabel(comparison.paths);
    this.#keep();
    void this.#tell(this.#reading());
    void this.#opened(true, "file");
  }

  /**
   * A side has been read on another sheet: the pair is the same, and is of
   * another table on that side (ADR-0032). The widths come from what is kept
   * for the new pair of sheets, and what the view had staged is dropped there.
   * `changed` is what is stale under it, as a read's is.
   */
  sheetRead(changed: Side[]): void {
    this.#changed = changed;
    void this.#tell(this.#reading());
    void this.#opened(true, "sheet");
  }

  /**
   * A side has moved on disk: light the control and name it.
   *
   * The sides rather than the event, because stale is a state and a save that
   * writes a file in several passes must announce once (ADR-0024). Which of the
   * writes were news is settled before this is called.
   */
  stale(changed: Side[]): void {
    this.#changed = changed;
    void this.#tell(this.#reading());
  }

  /**
   * A read has answered: the new alignment, and what is still stale under it.
   *
   * It announces a read rather than performing one — the reading itself is
   * `extension.ts`'s, because what it needs is a progress notification, the
   * watcher's state and somewhere to put a failure, none of which is the tab's.
   *
   * `changed` is what moved while the read was running, which is normally
   * nothing. The view is told the alignment and the control's state separately
   * because the two are separate facts — one is what you are looking at, the
   * other is whether it is still what is on disk.
   */
  readAnswered(changed: Side[]): void {
    this.#changed = changed;
    if (this.#comparison === undefined) {
      return;
    }
    // A comparison of snapshots has read two new ones, each named where it was taken.
    this.#panel.title = pairLabel(this.#comparison.paths);
    void this.#opened();
    void this.#tell(this.#reading());
  }

  /**
   * The [[snapshot]]s cannot be taken again. `why` tells why: their session
   * has ended, or they are frames that a cell compared. Turn the control off,
   * and say why on it. What is on screen stays, as the snapshots it was read from.
   */
  ended(why: Exclude<Reading["ended"], false> = "session"): void {
    this.#ended = why;
    void this.#tell(this.#reading());
  }

  /** Be told when the user closes it, so the extension can forget it. */
  onClose(listener: () => void): void {
    this.#panel.onDidDispose(listener);
  }

  /** The same pair on a new process, after a crash. The tab itself survives. */
  attach(comparison: Comparison): void {
    // Nowhere to go until the new view has tallied the new process's alignment.
    this.#ways = { previous: false, next: false };
    this.#hold(comparison);
    this.#panel.webview.html = this.#html();
  }

  /**
   * Say what went wrong where the user is looking, and give the control back.
   *
   * A read that failed — a file deleted between the announcement and the press
   * — leaves the previous alignment live and the control lit, because the user
   * asked to re-read and that is when they find out (ADR-0024). So the state
   * follows the sentence: it is what releases the control they are holding down.
   */
  report(message: string, explained?: Explained, remedy?: (action: RemedyAction) => void): void {
    if (remedy) {
      this.#remedy = remedy;
    }
    void this.#tell({
      type: "failed",
      message,
      ...(explained ? { explained } : {}),
    });
    void this.#tell(this.#reading());
    // A crash is reported here, and its engine is gone.
    this.#stand();
  }

  /**
   * The pair could not be opened: say why in the tab, in place of the grid,
   * with the buttons that `remedy` carries out. Nothing is said in a
   * notification as well: the tab is where the user is looking.
   */
  unopened(explained: Explained, remedy: (action: RemedyAction) => void): void {
    this.#unopened = explained;
    this.#remedy = remedy;
    void this.#tell({ type: "unopened", explained });
  }

  /** The pair is being opened again, after `unopened`: the ghost stands again, on a new clock. */
  retrying(): void {
    this.#unopened = undefined;
    this.#since = Date.now();
    this.#step = "Starting";
    this.#setup = undefined;
    void this.#comparing();
  }

  dispose(): void {
    this.#panel.dispose();
  }

  /** The comparison a grid question is asked of: none while it chooses its files or is still opening. */
  #open(): Comparison | undefined {
    return this.#chosen === undefined ? this.#comparison : undefined;
  }

  async #asked(message: FromView): Promise<void> {
    if (asksGrid(message)) {
      return this.#router(message);
    }
    // In every state of the tab, as the viewer's tab does.
    helpWidthAsked(message, this.#memory.helpWidth, (told) => this.#tell(told));
    if (message.type === "cancelOpen") {
      // The tab goes, which is what stops the engine: a cancel says nothing (ADR-0028).
      return this.dispose();
    }
    if (message.type === "remedy") {
      return this.#remedy(message.action);
    }
    if (message.type === "setup") {
      return this.#setupPressed(message.action);
    }
    if (message.type === "ready") {
      // Before anything is drawn, so the grid is built with the column or without it.
      void this.#tell(numbering());
      if (this.#engineMemory !== undefined) {
        void this.#tell({ type: "engineMemory", bytes: this.#engineMemory });
      }
      this.#keep();
      this.#stand();
      focusActive(this.#panel);
    }
    if (this.#chosen !== undefined) {
      return this.#askedChoosing(message);
    }
    const comparison = this.#comparison;
    if (comparison === undefined) {
      // Opening: the ghost, or what stopped it. Nothing else can be answered yet.
      if (message.type === "ready") {
        void (this.#unopened === undefined
          ? this.#comparing()
          : this.#tell({ type: "unopened", explained: this.#unopened }));
      }
      return;
    }
    if (message.type === "ready") {
      // The control's state first, so a tab that went stale while it was
      // hidden is saying so by the time the alignment lands (ADR-0024).
      void this.#tell(this.#reading());
      void this.#opened(false);
      // After the alignment, for the apply's reason: a view rebuilt while a
      // sheet reads lights its tab and stands its ghost again.
      for (const side of SIDES) {
        const turning = this.#turning[side];
        if (turning) {
          void this.#tell({ type: "turning", side, ...turning });
        }
      }
      // After the alignment, which resets the view's draft: a view rebuilt
      // mid-apply is still waiting on it, and has to say so.
      return void this.#applying();
    }
    if (message.type === "apply") {
      return this.#apply(message.profile, message.changes);
    }
    if (message.type === "cancelApply") {
      comparison.cancelApply();
      return void this.#applying();
    }
    if (message.type === "read") {
      // Not answered here. Reading is the host's sequencing — a progress
      // notification, the watcher's state, and what to do when it fails — and
      // this is only where the press arrives.
      for (const listener of [...this.#readers]) {
        listener();
      }
      return;
    }
    if (message.type === "point") {
      // Not answered here, for a read's reason: what is on disk, what is
      // remembered and the progress are the host's sequencing.
      for (const listener of [...this.#pointers]) {
        listener(message.side, message.text);
      }
      return;
    }
    if (message.type === "sheet") {
      // Not answered here, for a path's reason: what is remembered for the
      // pair of sheets and the read's sequencing are the host's.
      for (const listener of [...this.#sheeters]) {
        listener(message.side, message.sheet);
      }
      return;
    }
    if (message.type === "exchange") {
      return this.exchange();
    }
    if (message.type === "browse") {
      // The dialog is the host's, as `showOpenDialog`.
      for (const listener of [...this.#browsers]) {
        listener(message.side);
      }
      return;
    }
    if (message.type === "recent") {
      return this.#recall(message.side);
    }
    if (message.type === "forget") {
      return this.#forget(message.path);
    }
    if (message.type === "ways") {
      this.#ways = { previous: message.previous, next: message.next };
      return this.#stand();
    }
    if (message.type === "split") {
      // Nothing is answered: the view has already moved the divider, and this
      // is only so the next comparison opens where this one was left.
      this.#split = rememberedSplit(message.fraction);
      return this.#memory.split.write(this.#split);
    }
    if (message.type === "widths") {
      // Remembered, as the split is, and nothing is answered: the view has
      // already drawn the column at the width it was dragged to.
      const files = comparison.opened.files;
      return this.#memory.pairs.resize(
        this.#openedOn,
        sheetsRead(files),
        files,
        rememberedWidths(message.widths),
      );
    }
  }

  /**
   * A new comparison choosing its files: its path fields, its browse buttons
   * and the divider are all it has. No widths or profile are written, since
   * there is no pair to write them under.
   */
  #askedChoosing(message: FromView): void {
    if (message.type === "ready") {
      return void this.#choosing();
    }
    if (message.type === "point") {
      return this.#choice?.point(message.side, message.text);
    }
    if (message.type === "browse") {
      return this.#choice?.browse(message.side);
    }
    if (message.type === "recent") {
      return this.#recall(message.side);
    }
    if (message.type === "forget") {
      return this.#forget(message.path);
    }
    if (message.type === "split") {
      return this.#memory.split.write(rememberedSplit(message.fraction));
    }
  }

  /** What a new comparison's panes say while it chooses: each side's file, or none yet. */
  #choosing(): Thenable<boolean> {
    const chosen = this.#chosen ?? {};
    const foot = (side: Side): FootFile => {
      const path = chosen[side];
      return {
        ...(path === undefined ? { path: "", title: "", bytes: null } : footFile(path)),
        editable: true,
      };
    };
    return this.#tell({
      type: "choosing",
      feet: { left: foot("left"), right: foot("right") },
      split: rememberedSplit(this.#memory.split.read()),
    });
  }

  /**
   * Recompute under the profile the user applied, and remember it once it lands.
   *
   * Written only when the engine has answered: a cancelled or failed apply
   * leaves the pair remembered as it was, exactly as it leaves the alignment
   * (ADR-0013). An apply that lost its race with a cancel — the engine had
   * already adopted it when the cancel arrived — is still an alignment the
   * engine is now answering windows from, so it is shown like any other.
   *
   * A cancel is the one failure that says nothing: the user knows what they
   * pressed, and the rows they were reading are still the right ones.
   */
  async #apply(profile: Profile, changes: ChangeLine[] = []): Promise<void> {
    const comparison = this.#comparison;
    if (comparison === undefined) {
      return;
    }
    this.#lastApply = { since: Date.now(), changes };
    const applying = comparison.apply({
      ...profile,
      ...this.#memory.settings(),
    });
    void this.#applying();
    try {
      await applying;
    } catch (failure) {
      if (!(failure instanceof EngineError && failure.code === CANCELLED)) {
        void this.#tell({ type: "failed", message: sentence(failure) });
      }
      return void this.#applying();
    }
    // What the engine settled on rather than what was sent: that is what the
    // grid now shows, and what the next open should ask for again. Plus the
    // roles the layout could not place, which the engine dropped from the
    // comparison and nobody dropped from the user's decision: writing the
    // settled profile alone would lose a key to a file that renamed its
    // columns, on an apply the user pressed about something else.
    const { files } = comparison.opened;
    this.#memory.pairs.remember(
      this.#openedOn,
      sheetsRead(files),
      files,
      remembered(comparison.opened.profile, comparison.opened.dropped),
    );
    void this.#opened();
    void this.#applying();
    // The settings may have moved while it ran, and were held off meanwhile.
    this.reapplySettings();
  }

  /**
   * *Swap Sides*: compare the two tables held again, in the other direction
   * (ADR-0067). The view waits on it under the apply's ghost, and Cancel stops
   * it as it stops an apply. Once it lands, the tab is of the pair the other
   * way round: its title, its path row and its rows.
   *
   * Nothing while the tab opens, reads, or while an apply or an exchange
   * runs: a second press does not queue a second exchange.
   */
  async exchange(): Promise<void> {
    const comparison = this.#comparison;
    if (this.#closed || comparison === undefined || comparison.applying || comparison.reading) {
      return;
    }
    this.#lastApply = { since: Date.now(), changes: [alone(SWAP_SIDES)] };
    const before = comparison.opened;
    const held: Exchanging = {
      paths: this.#openedOn,
      // With the roles the layout could not place, as an apply remembers it.
      applied: remembered(before.profile, before.dropped),
      widths: rememberedWidths(
        this.#memory.pairs.widths(this.#openedOn, sheetsRead(before.files), before.files),
      ),
      split: this.#split ?? rememberedSplit(this.#memory.split.read()),
    };
    const exchanging = comparison.exchange();
    void this.#applying();
    try {
      await exchanging;
    } catch (failure) {
      if (!(failure instanceof EngineError && failure.code === CANCELLED)) {
        void this.#tell({ type: "failed", message: sentence(failure) });
      }
      return void this.#applying();
    }
    // Each file takes its share of the room and its column widths to its new
    // side. They are written to memory, so `#opened` sends them to the view.
    const after = exchange(held);
    const files = comparison.opened.files;
    this.#paths = comparison.paths;
    this.#openedOn = after.paths;
    this.#memory.split.write(after.split);
    this.#memory.pairs.exchanged(
      this.#openedOn,
      sheetsRead(files),
      files,
      after.applied,
      after.widths,
    );
    this.#panel.title = pairLabel(comparison.paths);
    this.#keep();
    for (const listener of [...this.#exchangers]) {
      listener();
    }
    void this.#opened(true, "exchanged");
    void this.#applying();
    // The settings may have moved while it ran, and were held off meanwhile.
    this.reapplySettings();
  }

  /** Whether an apply is running, as the view is told it, and since when. */
  #applying(): Thenable<boolean> {
    const active = this.#comparison?.applying ?? false;
    return this.#tell(
      active ? { type: "applying", active, ...this.#lastApply } : { type: "applying", active },
    );
  }

  /** What the ghost says while the comparison opens: both files, the step, and since when. */
  #comparing(): Thenable<boolean> {
    const { left, right, names } = this.#paths;
    const file = (path: string | null, name?: string) => {
      const foot = footFile(path, name);
      return {
        title: foot.path,
        ...(foot.bytes === null ? {} : { bytes: foot.bytes }),
      };
    };
    return this.#tell({
      type: "comparing",
      left: file(left, names?.left),
      right: file(right, names?.right),
      step: this.#step,
      since: this.#since,
      split: this.#drawnSplit(),
      ...(this.#setup ? { setup: this.#setup } : {}),
    });
  }

  /**
   * The alignment the comparison is showing, which a read replaces wholesale.
   *
   * The files are measured again only when `read` says the alignment is new: a
   * view rebuilt tells the size the rows were counted at, not what the file
   * has grown to on disk since, which the control is what says.
   *
   * `change` says the alignment is of another table on one side, a side
   * pointed at another file or put on another sheet, so the view drops what it
   * had staged against the old one; or of the same pair `exchanged`, so the
   * view moves what it had staged to the other side.
   */
  #opened(read = true, change?: "file" | "sheet" | "exchanged"): Thenable<boolean> {
    const comparison = this.#comparison;
    if (comparison === undefined) {
      return Promise.resolve(false);
    }
    const opened = comparison.opened;
    const paths = comparison.paths;
    if (read || this.#feet === undefined) {
      const foot = (side: Side) => ({
        ...footFile(paths[side], paths.names?.[side]),
        editable: swappable(paths, side),
      });
      this.#feet = { left: foot("left"), right: foot("right") };
    }
    const feet = this.#feet;
    // Only a read can find the table unchanged. A rebuilt view is told what it showed.
    const unchanged =
      read &&
      this.#reads.sameAsLast(
        [paths.left, paths.right],
        [opened.files.left, opened.files.right],
        this.#changed.length > 0,
      );
    return this.#tell({
      type: "opened",
      columns: opened.columns,
      key: opened.key,
      summary: opened.summary,
      profile: opened.profile,
      dropped: opened.dropped,
      files: toldFiles(comparison.paths, opened.files),
      split: this.#drawnSplit(),
      widths: rememberedWidths(
        this.#memory.pairs.widths(this.#openedOn, sheetsRead(opened.files), opened.files),
      ),
      feet,
      ...(change === "exchanged" ? { exchanged: true } : change ? { swapped: change } : {}),
      ...(unchanged ? { unchanged } : {}),
    });
  }

  /** The split in memory, which the panes are drawn at now. */
  #drawnSplit(): number {
    this.#split = rememberedSplit(this.#memory.split.read());
    return this.#split;
  }

  /** What the one control says, in full, every time any of it changes. */
  #reading(): ToView {
    const frame = frameWithFile(this.#paths);
    return {
      type: "reading",
      changed: this.#changed,
      ended: this.#ended,
      ...(frame ? { frame } : {}),
    };
  }

  /**
   * Have the page hold back the tab's pair for a window reload (ADR-0063),
   * and for its Reopen, should it be an [[orphaned tab]] (ADR-0081).
   */
  #keep(): void {
    const paths = this.#paths;
    void this.#tell(keepMessage(keptComparison(paths), this.#linkBase, reopenedComparison(paths)));
  }

  /** This host's `vscode://` link to Captain Grid, which the page's Reopen writes under (ADR-0081). */
  reopensUnder(base: string): void {
    this.#linkBase = base;
    this.#keep();
  }

  #tell(message: ToView): Thenable<boolean> {
    return this.#panel.webview.postMessage(message);
  }

  #html(): string {
    return tabPage(
      this.#panel.webview,
      this.#assets,
      this.#chosen ? NEW_COMPARISON : pairLabel(this.#comparison?.paths ?? this.#paths),
    );
  }
}

/**
 * A tab's page in `webview`: `script` and the grid's stylesheet from
 * `assets`, admitted by a per-load nonce and nothing else. `grid` names the
 * grid the page draws (`gridFrom`); a comparison's names none.
 */
export function tabPage(
  webview: vscode.Webview,
  assets: vscode.Uri,
  title: string,
  { script = "webview.js", grid }: { script?: string; grid?: string } = {},
): string {
  const source = webview.asWebviewUri(vscode.Uri.joinPath(assets, script));
  const style = webview.asWebviewUri(vscode.Uri.joinPath(assets, "webview.css"));
  const nonce = randomNonce();
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="stylesheet" href="${style}" />
<title>${escape(title)}</title>
</head>
<body${grid === undefined ? "" : ` data-grid="${grid}"`}>
<script nonce="${nonce}" src="${source}"></script>
</body>
</html>`;
}

/** A file name as text inside markup. File names are not ours to trust. */
function escape(text: string): string {
  return text.replace(/[&<>"']/g, (one) => `&#${one.charCodeAt(0)};`);
}

/**
 * A file as its pane names it, measured now: a read may have followed the file
 * on disk to a new size.
 *
 * Measured in step, one `stat` a side, so what the view is told keeps the order
 * it was told in rather than overtaking or trailing the messages around it.
 *
 * `name` stands in for the path where the path says nothing — a [[debug
 * snapshot]]'s temp file, named by where it was taken.
 */
export function footFile(path: string | null, name?: string): FootFile {
  if (path === null) {
    // A side with no file, as a deleted file's is: its name, and no size.
    return { path: name ?? "", title: name ?? "", bytes: null, named: true };
  }
  const found = statSync(path, { throwIfNoEntry: false });
  const bytes = found?.isFile() ? found.size : null;
  if (name !== undefined) {
    return { path: name, title: name, bytes, named: true };
  }
  return {
    path: shownPath(path, vscode.workspace.asRelativePath(path), homedir()),
    title: path,
    bytes,
  };
}

/** A per-load nonce, so the content policy admits our script and nothing else. */
function randomNonce(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length: 32 }, () =>
    alphabet.charAt(Math.floor(Math.random() * alphabet.length)),
  ).join("");
}

/**
 * What `captainGrid.rowNumbers` and `captainGrid.firstRowNumber` say to a grid,
 * read afresh: every grid Captain Grid draws is told them.
 */
export function numbering(): ToView {
  const get = (name: string) => vscode.workspace.getConfiguration("captainGrid").get(name);
  return { type: "rowNumbers", on: rowNumbers(get), first: firstRow(get) };
}

/**
 * The editor tab's icon: the Captain Grid mark, in the same colours as the
 * extension's icon and in every theme. The same in a viewer and a comparison.
 * `make logo` writes it from `logo.ts`; `assets` is `dist/`, and it is in
 * `media/` beside it.
 */
export function tabIcon(assets: vscode.Uri): vscode.Uri {
  return vscode.Uri.joinPath(assets, "..", "media", "tab.svg");
}

/**
 * Tell the page of a comparison's or a [[viewer]]'s tab to take the keyboard
 * focus while the tab is the active one: as its page is ready, and as it
 * becomes active. VS Code focuses a new tab before its page has loaded, and
 * that focus is lost, so without this nothing has the focus on open. The
 * page does nothing where it has the focus already.
 */
export function focusActive(panel: vscode.WebviewPanel): void {
  if (panel.active) {
    void panel.webview.postMessage({ type: "focus" } satisfies ToView);
  }
}

/**
 * How a comparison's or a [[viewer]]'s tab is made: scripted, reading only the
 * grid's own assets, and kept while hidden.
 *
 * Kept, rather than torn down and rebuilt on `ready` from what the host holds,
 * because what a user has set in the tab is mostly the view's own — a filter
 * typed, a selection, a sort, pins, where they had scrolled — and a tab behind
 * another is one they are coming back to: a debug session stepped in the code
 * beside a viewer of its DataFrame, then the viewer looked at again. The cost
 * is a page held in memory per hidden tab; the rows stay in the engine.
 */
export function tabOptions(assets: vscode.Uri): vscode.WebviewPanelOptions & vscode.WebviewOptions {
  return { enableScripts: true, localResourceRoots: [assets], retainContextWhenHidden: true };
}
