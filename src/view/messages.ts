/**
 * What the tab and the extension host say to each other.
 *
 * Two tiers of ADR-0011's three meet here, and the contract between them is
 * deliberately narrower than the engine's own: the view asks for a window and
 * for where a row went, and it is told what a comparison opened as. Everything
 * else — the interpreter, the profile, the process — is the host's business and
 * never crosses.
 *
 * A window travels as `json`, the string the engine wrote, because the host has
 * no use for its contents and cloning it parsed across `postMessage` measured
 * 28 times the cost of the string it came from (ADR-0011). The view is the only
 * tier that ever parses one.
 *
 * Nothing here imports `vscode` or touches the DOM: both ends read this file.
 */
import type { Kept } from "../restore.ts";
import type {
  Column,
  ColumnDifferences,
  Described,
  DifferenceMap,
  DifferingKind,
  DifferingStatus,
  DroppedRoles,
  Files,
  Filtered,
  KeyOrigin,
  FilterRun,
  HeaderRow,
  LeftOut,
  Lens,
  Profile,
  Remembered,
  RowStatus,
  SortDirection,
  Sorted,
  Source,
  Summary,
} from "../engine/comparison.ts";
import type {
  CopiedRows,
  Direction,
  Figures,
  MatchAnswer,
  MatchFrom,
  SaveFormat,
  SaveWhat,
  SidedFigures,
  Tally,
} from "../engine/questions.ts";
import type { SetupButton, SetupProgress, SharedSetupButton } from "../engine/setup.ts";
import type { ColumnStats, ColumnType, ViewerColumn } from "../engine/viewer.ts";
import type { Explained, RemedyAction } from "../explain.ts";
import type { Side } from "../stale.ts";
import type { Widths } from "./geometry.ts";
import type { Toward } from "./grid.ts";
import type { Loading, Pairing } from "./loading.ts";
import type { ChangeLine, FirstRow } from "./profile.ts";
import type { Reading } from "./reading.ts";
import type { SaveEnd, SaveOffer } from "./save-as.ts";
import type { PageAsked } from "./columns-page.ts";
import type { FootFile, ViewerRefresh } from "./viewer.ts";

/** The grid a [[save as]] is of, as the wire carries it (`SaveAsked`). */
export type SaveAsk = { lens: Lens; opened: [number, number][]; columns: string[] };

export type {
  Explained,
  Figures,
  SidedFigures,
  RemedyAction,
  Column,
  ColumnStats,
  ColumnType,
  ColumnDifferences,
  CopiedRows,
  Described,
  DifferenceMap,
  DifferingKind,
  DifferingStatus,
  Direction,
  DroppedRoles,
  Files,
  Filtered,
  FilterRun,
  HeaderRow,
  LeftOut,
  Lens,
  Profile,
  Remembered,
  RowStatus,
  Side,
  SortDirection,
  Sorted,
  Source,
  Summary,
  Tally,
  ViewerColumn,
  Widths,
};

/**
 * The words of the [[filter bar]]'s box when it is empty. At rest the box
 * says `viewer` in each tab. With the focus, a viewer says `viewer` and a
 * comparison says `both`. The file's own `example` (`[qty] > 10`) follows the
 * words where the file has a number column for one. `short` is the last and
 * shortest form in both tabs, where `viewer` does not fit. The box says the
 * longest form that fits whole (`fittingForm`), and never cuts one.
 */
export const FILTER_PLACEHOLDER = {
  viewer: "Filter rows",
  both: "Filter rows in both files",
  short: "Filter",
  example: (condition: string): string => `, as ${condition}`,
};

/**
 * What the comparison tab's button that [[exchange]]s the sides is called
 * (ADR-0067): its tooltip, its title in the palette, and what the ghost says
 * while it runs. The name other diff tools give it.
 */
export const SWAP_SIDES = "Swap Sides";

/**
 * The words of a `captain_grid.compare` call (ADR-0085).
 *
 * `line` and `open` are what the notebook renderer draws in the cell output.
 * The line names the two sides: by the variable, by the file name, or by the
 * side (`left`, `right`). `line` is the source of these words. The hook
 * writes the same line as plain text for other front ends, and
 * `kernel-display.test.ts` checks that the two agree.
 *
 * `taking` is the step on the tab's ghost while the cell runs and the
 * snapshots are written. `frame` names a frame side that no variable is.
 * `stopped` is the failure when Captain Grid stops before the snapshots
 * are taken. `refresh` is what the refresh control says about frame sides.
 */
export const COMPARE_OUTPUT = {
  line: (left: string, right: string): string => `Compared ${left} with ${right}.`,
  open: "Open comparison",
  taking: "Taking the snapshots",
  frame: (side: "left" | "right"): string => `the ${side} frame`,
  stopped: "Captain Grid stopped before the comparison's snapshots were taken.",
  refresh: {
    /** Both sides are frames: the control is off. */
    frames: {
      tag: "Run the cell again",
      note: "These are the frames as the cell compared them, so Captain Grid cannot take them again. Run the cell again to compare them as they are now.",
    },
    /** One side is a frame and the other is a file: the control reads the file only. */
    frameAndFile: (frame: "left" | "right"): string => {
      const file = frame === "left" ? "right" : "left";
      return `Refresh reads the ${file} file again. The ${frame} side is the frame as the cell compared it: run the cell again to take it again.`;
    },
  },
} as const;

/**
 * What a cell output says when the kernel no longer holds its frames, in
 * place of its rows or of its **Open comparison** button. `state` tells why:
 * the kernel let go of them (`gone`), or the kernel session ended (`ended`).
 * `of` tells which output: an [[output viewer]] or a `captain_grid.compare`
 * output. Both tell the user to run the cell again.
 */
export function unheld(state: "gone" | "ended", of: "output" | "comparison" = "output"): string {
  if (of === "comparison") {
    return state === "gone"
      ? "The kernel no longer holds the frames of this comparison: it keeps the last 16 frames that captain_grid.compare got. Run the cell again to compare them in Captain Grid."
      : "This comparison was made in a kernel session that has ended, so its frames are gone. Run the cell again to compare them in Captain Grid.";
  }
  return state === "gone"
    ? "The kernel no longer holds this output's frame: it keeps the last 16 displayed. Run the cell again to view it in Captain Grid."
    : "This output was displayed in a kernel session that has ended, so its frame is gone. Run the cell again to view it in Captain Grid.";
}

/**
 * A [[recent path]] a path field offers (ADR-0083): the file in full, which
 * `point` is sent with, and the path as the [[pane]] shows it.
 */
export type RecentPath = { path: string; shown: string };

/** The name of the list of [[recent path]]s under a path field, with its count, for a screen reader. */
export function recentPathsLabel(count: number): string {
  return `${count} recent ${count === 1 ? "path" : "paths"}`;
}

/** What the × on a recent path does, named by its file `name`: its tooltip. */
export function recentRemoveLabel(name: string): string {
  return `Remove ${name} from recent paths`;
}

/**
 * What an [[orphaned tab]] says on its banner (ADR-0081): the same words in a
 * [[viewer]] and a comparison.
 */
export const ORPHANED =
  "Captain Grid restarted, so this tab no longer answers. Reopen it to continue.";

/** The button beside `ORPHANED` that opens the tab again, in the same place (ADR-0081). */
export const REOPEN = "Reopen";

/** The headline of the failure card in a folder that is not trusted (ADR-0104). */
export const UNTRUSTED_HEADLINE = "This folder is not trusted";

/** What that card says under `UNTRUSTED_HEADLINE`. */
export const UNTRUSTED_ADVICE =
  "Captain Grid does not read files in a folder that is not trusted. Trust the folder, and the file opens.";

/** That card's button, which opens VS Code's own trust page. */
export const TRUST_FOLDER = "Trust Folder…";

/**
 * The items of VS Code's context menu on the grid (ADR-0068), as the manifest
 * names them: the same words in a [[viewer]] and a comparison.
 */
export const GRID_MENU = {
  showFullValue: "Show Full Value",
  copySelection: "Copy Selection",
  copyRow: "Copy Row",
} as const;

/**
 * The items of a column's ⋮ menu, in the Title Case of VS Code's own menus:
 * the same words in a [[viewer]] and a comparison. A role, a pin or a sort
 * in force is offered as the item that undoes it. The items that act on all
 * the selected columns at once say how many columns they change.
 */
export const COLUMN_MENU = {
  addToKey: "Add to Key",
  removeFromKey: "Remove from Key",
  ignore: "Ignore",
  stopIgnoring: "Stop Ignoring",
  pin: "Pin",
  unpin: "Unpin",
  hide: "Hide",
  sortAscending: "Sort Ascending",
  sortDescending: "Sort Descending",
  clearSort: "Clear Sort",
  showInColumns: "Show in Columns",
  addColumnsToKey: (count: number): string => `Add ${count} Columns to Key`,
  removeColumnsFromKey: (count: number): string => `Remove ${count} Columns from Key`,
  ignoreColumns: (count: number): string => `Ignore ${count} Columns`,
  stopIgnoringColumns: (count: number): string => `Stop Ignoring ${count} Columns`,
  pinColumns: (count: number): string => `Pin ${count} Columns`,
  unpinColumns: (count: number): string => `Unpin ${count} Columns`,
  hideColumns: (count: number): string => `Hide ${count} Columns`,
} as const;

/**
 * The tooltip of a column's ⋮: what its menu does to the column `name`, and
 * `keys`, the key that opens the same menu. A tab with a profile (a
 * comparison) offers the profile's roles too.
 */
export function columnMenuTitle(name: string, profile: boolean, keys: string): string {
  const opens = profile ? "Key, skip, pin, sort or hide" : "Pin, sort, hide or count";
  return `${opens} ${name} (${keys})`;
}

/** An item of the grid's context menu, as the host relays it to the view. */
export type GridMenuItem = keyof typeof GRID_MENU;

/**
 * What the [[value peek]] says (ADR-0068): the dialog's name, read out for the
 * column it is open on, its close button's name, the key that closes it, the
 * name over each side's value in a comparison, and the line under a changed
 * pair too long to mark here.
 */
export const PEEK = {
  dialog: (column: string): string => `Full value of ${column}`,
  closeButton: "Close full value",
  closeKey: (key: string): string => `${key} closes`,
  sides: { left: "Left", right: "Right" },
  empty: "empty",
  tooLong: "Too long to mark the changes here. Open in editor shows them.",
} as const;

/**
 * What a pane's foot's hover card says while its side's [[selection figures]]
 * are counted and the foot shows no old figures (ADR-0107).
 */
export const COUNTING = "Counting…";

/**
 * What a [[column pointer]]'s hover card says under the column's name
 * (ADR-0096): how many more changed columns are past the same edge, and
 * where a click goes.
 */
export const COLUMN_POINTER = {
  more: (more: number, toward: Toward): string =>
    `and ${more} more changed ${more === 1 ? "column" : "columns"} to the ${toward}`,
  click: (column: string): string => `Click to go to ${column}`,
} as const;

/**
 * Every row, collapsing nothing — and so the full alignment's own coordinates.
 * The lens a comparison opens on (ADR-0074).
 */
export const WHOLE_FILE: Lens = {
  statuses: ["changed", "added", "removed", "unchanged"],
  stops: ["changed", "added", "removed"],
  context: 0,
  sort: [],
  filter: [],
};

/**
 * Which ways the difference cursor can still go: what turns its commands and
 * keys on. The view's to say, since only it knows where the user is.
 */
export type Ways = { previous: boolean; next: boolean };

/**
 * What the staged profile's three keyboard commands ask for (ADR-0013): put the
 * staged changes in force, throw them away, or cancel an apply that is running.
 */
export type StageAction = "apply" | "revert" | "cancel";

/** The host telling the view something. */
export type ToView =
  | {
      type: "opened";
      columns: Column[];
      key: { columns: string[]; origin: KeyOrigin };
      summary: Summary;
      /**
       * Where the [[pane divider]] goes: the fraction of the room the left
       * pane takes. Travels with the comparison because the host is what
       * remembers it — a webview can be rebuilt (ADR-0060), so the view is
       * told the split rather than expected to have kept it.
       */
      split: number;
      /**
       * The [[column width]]s the user dragged to in this comparison, by
       * column key. Remembered by the host where the split is, and for the
       * same reason; possibly naming columns this layout no longer has, which
       * the view drops.
       */
      widths: Widths;
      /**
       * The [[comparison profile]] this alignment was made under, as the engine
       * settled it — a proposed key included. What the view's draft is staged
       * against, and what it is reset to whenever an alignment arrives.
       */
      profile: Profile;
      /**
       * The [[column role]]s this layout could not place, which the host writes
       * back beside the settled ones. Not the view's to draw as roles — they
       * name no column here — but what lets the bar say *why* there is no key
       * in force rather than leaving the fallback to be inferred.
       */
      dropped: DroppedRoles;
      /**
       * What each file offered and how it was read: a workbook's sheets, a
       * csv's delimiter and encoding, detected or chosen. What the profile
       * panel offers the user to change.
       */
      files: Files;
      /** Each file as its pane names it: where it is, over its grid, and how big, in its foot. */
      feet: Record<Side, FootFile>;
      /**
       * That this alignment is of another table on one side: a side pointed at
       * another `file` (ADR-0055), or put on another `sheet` (ADR-0032). What
       * was staged against the old one is dropped, and said to have been. On
       * another sheet the lenses are those the pair of sheets was left with,
       * or afresh where it was not seen yet (ADR-0032, amendment of
       * 2026-11-11). Absent on every other `opened`.
       */
      swapped?: "file" | "sheet";
      /**
       * That this alignment is of the same pair the other way round: the sides
       * were [[exchange]]d (ADR-0067). A staged draft stays staged, with each
       * side's [[source]] moved to the other side. Absent on every other `opened`.
       */
      exchanged?: true;
      /**
       * That the table is the same as at the last read of this pair of sheets
       * by this tab (`TableReads`). Neither file changed, and the tab read
       * each the same way. Then the pair of sheets also gets its place back:
       * the scroll, the [[grid selection]] and the [[difference cursor]]
       * (ADR-0032, amendment of 2026-11-11). Absent where a file changed,
       * where the tab did not read the pair before, and on a rebuilt view.
       */
      unchanged?: true;
    }
  /**
   * A side's sheet is being read, after its tab was pressed at `since`: its
   * tab is lit, and its pane stands a ghost until it lands. Told again to a
   * view rebuilt while it reads, which has to light the same tab and stand the
   * ghost on the same clock.
   */
  | { type: "turning"; side: Side; sheet: string; since: number }
  /**
   * The host has done with a side's sheet tab pressed: read and landed, in the
   * `opened` before this, or failed, cancelled for another, or nothing to read.
   */
  | { type: "turned"; side: Side; sheet: string }
  /**
   * The host has done with a path typed into a side's field. The field shows
   * the path in force again — the new one, when it was read — unless the
   * typed path was `refused`, which says why under the field and keeps the
   * text for the user to correct.
   */
  | { type: "pointed"; side: Side; refused?: string }
  /**
   * A file picked in the dialog a side's browse button opened: the view puts
   * its path in that side's field and points the side at it, as Enter on a
   * typed path does, so it is read and refused the same way. Not sent when
   * the dialog is cancelled.
   */
  | { type: "picked"; side: Side; path: string }
  /**
   * The [[recent path]]s a side's field offers, answered to `recent`: newest
   * first, without a path whose file is gone and without the file the side
   * shows now (ADR-0083).
   */
  | { type: "recalled"; side: Side; paths: RecentPath[] }
  /**
   * Whether an apply is running. The host's to say, because the host is what
   * outlives a view rebuilt mid-recomputation. While one is, when it was asked
   * for and what the view said it applies — none, for one the settings asked
   * for — so a rebuilt view stands its ghost again on the same clock.
   */
  | { type: "applying"; active: false }
  | { type: "applying"; active: true; since: number; changes: ChangeLine[] }
  /** One of the staged profile's commands, run from the palette. */
  | { type: "stage"; action: StageAction }
  /** *Use Selected Row as Header*, run from the palette: what the button in *Read as* does (ADR-0064). */
  | { type: "useSelectedRow" }
  /** An item of the grid's context menu, chosen on what was right-clicked last (ADR-0068). */
  | { type: "gridMenu"; item: GridMenuItem }
  /** *Help*, from the editor title bar or the palette: the help panel opened, or closed when open (ADR-0072). */
  | { type: "help" }
  /**
   * The help panel's width the user last left it at, in any tab (ADR-0102),
   * told when the view is built. Not told while nothing is remembered.
   */
  | { type: "helpWidth"; width: number }
  /** *Save shown rows as…*, from the palette: the Save as panel opened, as the icon opens it. */
  | { type: "saveAs" }
  /** *Focus Filter*, from its key or the palette: the cursor in the filter box, its text selected (ADR-0093). */
  | { type: "focusFilter" }
  /** *Clear Filter*, from its key or the palette: the × of the filter bar, with no move of the focus. */
  | { type: "clearFilter" }
  /** *Go to Column*, from its key or the palette: its search opened, the cursor in it, on the Rows page only (ADR-0093). */
  | { type: "goToColumn" }
  /** *Read As…*, from its key or the palette: the *Read as* panel opened, or closed where it is open, as a click on its button does, where the tab has it (ADR-0093). */
  | { type: "readAs" }
  /**
   * *Refresh*, from its key or the palette: what a click on *Refresh* does, while
   * it is on (ADR-0093). Not `refresh`, which is a viewer's refresh answered.
   */
  | { type: "refreshPressed" }
  | { type: "window"; id: number; json: string }
  | { type: "position"; id: number; position: number }
  /**
   * A filter run answered: how many of the source's rows it lets through, in a
   * [[viewer]]. A comparison's run sends no count, as its first window says the
   * rows shown; it sends the conditions each file could not be asked, and the
   * column slots its terms matched a cell in among the rows let through (ADR-0062).
   */
  | {
      type: "filtered";
      id: number;
      rows: number | null;
      left_out?: LeftOut;
      holding?: string[];
    }
  /** A [[viewer]]'s filter is on the clipboard as polars code, or the [[grid selection]]'s cells are. */
  | { type: "copied"; id: number }
  /** What a [[save as]] would hold, by choice, and where the host suggests it goes. */
  | { type: "contents"; id: number; offer: SaveOffer }
  /** A [[save as]] asked for has ended: saved, cancelled, refused or failed. The host said it. */
  | { type: "saved"; id: number; end: SaveEnd }
  /** One column's [[column stats]], as asked. */
  | { type: "stats"; id: number; stats: ColumnStats }
  /** The [[selection figures]] of each side asked, as asked. */
  | { type: "figures"; id: number; figures: SidedFigures }
  /** Where the differences are, over the full alignment, in the bands asked for. */
  | { type: "map"; id: number; map: DifferenceMap }
  /** A seek answered. `position` is absent when there was no difference that way. */
  | { type: "found"; id: number; position: number | null }
  /** A tally answered: where a position stands among the differences. */
  | { type: "tallied"; id: number; tally: Tally }
  /** A step to a [[filter match]] answered: the stop, or none at the end, and whether one more follows (ADR-0113). */
  | { type: "matched"; id: number; answer: MatchAnswer }
  /**
   * *Next Match* or *Previous Match*, from F3, Shift+F3 or the palette: the
   * filter bar's chevron that way, while it shows (ADR-0113).
   */
  | { type: "stepMatch"; direction: Direction }
  /** The user pressed the keybinding. Which difference that is, the view works out. */
  | { type: "cursor"; direction: Direction }
  /**
   * Whether *Swap Sides* can be pressed now (ADR-0067, ADR-0070): sent whenever
   * that may have changed, and again to a rebuilt view.
   */
  | { type: "exchangeable"; can: boolean }
  /**
   * What the one control says: a state, and never a queue of events (ADR-0024).
   *
   * Sent whenever any of it changes — a side written, a read answered, a read
   * refused — and always in full, so a burst of writes that the host has already
   * reduced to one announcement cannot arrive here as three.
   */
  | ({ type: "reading" } & Reading)
  /**
   * A [[viewer]] has opened its source: its columns at their [[column type]]s,
   * and how many rows there are. Sent again whenever the view is rebuilt, as
   * `opened` is, because a rebuilt webview remembers nothing (ADR-0060).
   */
  | {
      type: "viewed";
      columns: ViewerColumn[];
      rows: number;
      /** What the file offered — a workbook's sheets, a csv's detection — and what was used. */
      file: Described;
      /** How it was asked to be read: the sheet, delimiter and encoding the user chose, or none. */
      source: Source;
      /** The file as its pane names it: where it is, over its grid, and how big, in its foot. */
      foot: FootFile;
      /**
       * That this is another file than the one on screen: the viewer's path
       * pointed elsewhere. Nothing held of the old file comes across — its
       * filter, sort, selection, pins, hidden columns and widths all go.
       * Absent on every other `viewed`.
       */
      swapped?: true;
      /**
       * That the table is the same as at the last read of this sheet by this
       * tab (`TableReads`). The file did not change, and the tab read it the
       * same way. Then the sheet also gets its place back: the scroll and the
       * [[grid selection]] (ADR-0032, amendment of 2026-11-11). Absent where
       * the file changed, where the tab did not read the sheet before, and on
       * a rebuilt view.
       */
      unchanged?: true;
    }
  /**
   * A [[viewer]]'s file is being read and has not answered yet: what the ghost
   * grid names (`loading.ts`). Sent whenever the tab is built before the read
   * has answered, with the time the host started it, so the clock carries on,
   * and again at each step it waits on before the read starts.
   */
  | ({ type: "loading" } & Loading)
  /**
   * A comparison has been asked for and has not answered yet: what its ghost
   * names (`loading.ts`). Sent when the view is built, and again at every step
   * the engine reaches, until `opened` or `failed` (ADR-0054).
   */
  | ({ type: "comparing" } & Pairing)
  /**
   * The tab's [[engine memory]], in bytes: sent with each report its engine
   * makes, and again to a view that is rebuilt. Only a wait's clock line
   * says it, once the wait has lasted 2 s (`loading.ts`, ADR-0098). No bytes
   * when the setting `captainGrid.showEngineMemory` goes off: the line says
   * no number from then.
   */
  | { type: "engineMemory"; bytes?: number }
  /**
   * A [[new comparison]] still choosing its files: each side's path field over
   * an empty grid, a side not yet chosen with an empty path. Sent when the
   * view is built and whenever a side is chosen, until both are and it is
   * `comparing`. A [[viewer]] opened from the palette is told it too, for its
   * one pane, until its file is chosen and it is `loading`.
   */
  | {
      type: "choosing";
      feet: Record<Side, FootFile>;
      /** Where the [[pane divider]] was left. */
      split: number;
    }
  /**
   * What a [[viewer]]'s refresh has to say: whether its file has moved on disk
   * since it was read, or a [[snapshot]]'s session has ended. A state
   * and never a queue of events, as the comparison's `reading` is (ADR-0024).
   */
  | { type: "refresh"; refresh: ViewerRefresh }
  /**
   * Type this [[filter]] text into a [[viewer]]'s bar and run it, as Enter
   * does: the filter of a tab opened again by its link (ADR-0081). Sent once,
   * after the `viewed` it applies to.
   */
  | { type: "filter"; text: string }
  /**
   * A viewer is reading its file again under `source` — another of its
   * workbook's sheets, or a csv's other delimiter or encoding: sent to a view
   * rebuilt while it does, after the rows it is leaving, so it stands the
   * ghost, and lights the tab, the view it replaced did, on the same clock.
   */
  | { type: "rereading"; source: Source; since: number }
  /**
   * A request failed, or the engine did. `id` is absent when it was the engine.
   * `explained` is a read's failure said for the user (`explain.ts`): shown in
   * place of `message`, with its buttons, over the rows that stay live.
   */
  | { type: "failed"; id?: number; message: string; explained?: Explained }
  /**
   * The file, or one of the pair, could not be opened: said in the tab in
   * place of the grid, with the buttons that act on it (`explain.ts`). Sent
   * again whenever the view is built, until a retry opens it.
   */
  | { type: "unopened"; explained: Explained }
  /**
   * `captainGrid.rowNumbers`: whether the grid draws its row-number column; and
   * `captainGrid.firstRowNumber`: the number a file's first row has (ADR-0065).
   * Sent as the view is built and again whenever either setting changes, so a
   * tab already open follows them without reading anything again.
   */
  | { type: "rowNumbers"; on: boolean; first: FirstRow }
  /**
   * What the page holds back for a window reload, in VS Code's state for it:
   * the tab's files, or nothing for a tab that does not come back (ADR-0063).
   * Sent as the view is built and again whenever the tab's files change.
   * Also what an [[orphaned tab]]'s Reopen opens (`reopens`), by a link
   * under `base`, this host's `vscode://` link to Captain Grid (ADR-0081): the
   * same, but for a pair with a side at a git version, which reopens by its
   * ref. A tab that reopens on nothing has no Reopen (`keepMessage`).
   */
  | { type: "keep"; kept: Kept | null; reopens: Kept | null; base: string }
  /**
   * The tab is the active one: the page takes the keyboard focus where it
   * does not have it (`focusActive`).
   */
  | { type: "focus" }
  /**
   * Show the Rows page or the Columns page (`columns-page.ts`), for the tab in
   * front: *Show Rows* and *Show Columns*, or *Switch Page* for the other page.
   */
  | { type: "page"; page: PageAsked }
  /** The reply to `ping`: the host is there. Sent at once, with no engine work (ADR-0081). */
  | { type: "pong" };

/** The view asking the host something. Every ask carries the id its answer will. */
export type FromView =
  | { type: "ready" }
  /**
   * "Are you there?", asked every 2 s while the tab waits on the host. With no
   * reply in 3 s, the tab is an [[orphaned tab]] (ADR-0081, `orphaning`).
   */
  | { type: "ping" }
  /**
   * The user pressed Cancel on a comparison or a viewer that has not answered
   * yet: kill its engine and close the tab, saying nothing (ADR-0028, ADR-0054).
   */
  | { type: "cancelOpen" }
  /** The user pressed one of the buttons under a failure to open (`unopened`). */
  | { type: "remedy"; action: RemedyAction }
  /**
   * The user pressed a button on the setup card: stop the one shared [[setup]],
   * start it again for every tab that waits on it, or show the log (ADR-0080).
   */
  | { type: "setup"; action: SharedSetupButton }
  /**
   * The user pressed the control: read both files and compare them.
   *
   * The same question the comparison already answered once as it opened, asked
   * again of what is on disk now (ADR-0024). Nothing is answered under an id —
   * what comes back is an `opened` and a fresh `reading`, or a `failed` —
   * because a read is the whole tab changing rather than one asked-for answer
   * arriving.
   */
  | {
      type: "read";
      /**
       * A [[viewer]]'s only: read it under this [[source]] instead — another
       * sheet, a delimiter or encoding chosen over detection. Absent is the
       * source it was read under, which is what a refresh asks.
       */
      source?: Source;
    }
  /**
   * The user applied the staged profile: recompute under it, once (ADR-0013).
   *
   * Answered like a read, with an `opened` — or with nothing, when the user
   * cancels it, because the alignment on screen is still the right one — and
   * the `applying` state either side of it. Waited on under a ghost over both
   * panes, since the rows on screen are not what the controls now say.
   */
  | {
      type: "apply";
      profile: Profile;
      /** What it changes, as the strip named it, for the ghost to say while it runs. */
      changes: ChangeLine[];
    }
  /**
   * The user typed or pasted a path into a side's field and pressed Enter:
   * compare that file on that side in place of the one there, read at once
   * (ADR-0055). Answered with `pointed`, after an `opened` of the new pair
   * when it was read. A [[viewer]]'s field asks the same of its one pane,
   * answered after a `viewed` of the new file (ADR-0061).
   */
  | { type: "point"; side: Side; text: string }
  /**
   * The user pressed a side's [[sheet tabs|sheet tab]]: read that sheet on that
   * side, at once (ADR-0032's 2026-10-03 amendment). Answered with `turned`,
   * after an `opened` of the new sheet when it was read. A press on the side
   * whose sheet is still being read cancels that read for this one.
   */
  | { type: "sheet"; side: Side; sheet: string }
  /**
   * The user pressed a side's browse button: open VS Code's file dialog for
   * it. Answered with `picked` when a file is picked, and nothing otherwise.
   */
  | { type: "browse"; side: Side }
  /**
   * A side's path field got the focus: send the [[recent path]]s it offers.
   * Answered with `recalled`. A path picked from them is sent as `point`.
   */
  | { type: "recent"; side: Side }
  /**
   * The user removed `path` from a side's [[recent path]]s: the host forgets
   * it, so no field offers it again until that file is read again. Nothing is
   * answered: the view has already taken it from the open list.
   */
  | { type: "forget"; path: string }
  /** The user pressed *Swap Sides*: [[exchange]] the sides (ADR-0067, ADR-0070). */
  | { type: "exchange" }
  /** Stop the apply that is running. The alignment on screen stays. */
  | { type: "cancelApply" }
  | { type: "window"; id: number; start: number; count: number; lens: Lens }
  | { type: "locate"; id: number; alignment_index: number; lens: Lens }
  /**
   * Run the lens's [[filter]], the pass over the whole source it costs — over
   * each file, in a comparison (ADR-0062) — and, in a viewer, say how many rows
   * it lets through (ADR-0040). Asked before the grid moves onto the lens, so
   * the rows on screen stay scrollable while it runs.
   */
  | { type: "filter"; id: number; lens: Lens }
  /**
   * A [[viewer]]'s only: put the lens's [[filter]] on the clipboard as the polars
   * code the engine runs it by. Answered with `copied` once it is there.
   */
  | { type: "polars"; id: number; lens: Lens }
  /**
   * Put the cells the [[grid selection]] holds on the clipboard, as the text a
   * spreadsheet pastes: the rows in `rows`, or every row the lens shows for
   * none, less any the lens hides but for those of the runs `opened` in place;
   * by `columns`, in the order drawn; from each of `sides`, side by side; under
   * a line of their names when `header`. A viewer has one side and no runs.
   * Answered with `copied` once it is there.
   */
  | {
      type: "copy";
      id: number;
      lens: Lens;
      rows: CopiedRows[] | null;
      opened: [number, number][];
      columns: string[];
      sides: Side[];
      header: boolean;
    }
  /**
   * The [[selection figures]] of the cells a copy of the same selection
   * takes, from each of `sides`: a copy's question, less the header.
   * Answered with `figures`.
   */
  | {
      type: "figures";
      id: number;
      lens: Lens;
      rows: CopiedRows[] | null;
      opened: [number, number][];
      columns: string[];
      sides: Side[];
    }
  /**
   * Put `text` on the clipboard as it is: the Columns page's selection, which
   * the grid writes itself from the stats it holds. No engine is asked.
   * Answered with `copied` once it is there.
   */
  | { type: "clipboard"; id: number; text: string }
  /**
   * What a [[save as]] of the grid would hold: the rows the lens shows and
   * those of the runs `opened` in place, by `columns` in the order drawn.
   * Answered with `contents`.
   */
  | { type: "contents"; id: number; asked: SaveAsk }
  /**
   * Save the grid as `format`: the host asks where, writes, and says how it
   * ended in its own notice. Answered with `saved` when it ends.
   */
  | { type: "save"; id: number; asked: SaveAsk; what: SaveWhat; format: SaveFormat }
  /** The filter run in flight is abandoned. Nothing is answered. */
  | { type: "cancelFilter" }
  /**
   * The [[column stats]] of one column in `side`'s file, over the rows the
   * lens's [[filter]] lets through there: one pane's. A viewer has one side.
   * Asked on a click and never on a hover; answered with `stats`.
   */
  | { type: "stats"; id: number; column: string; side: Side; lens: Lens }
  /** The stats pass in flight is abandoned. Nothing is answered. */
  | { type: "cancelStats" }
  /** The counts of the [[selection figures]] in flight are abandoned. Nothing is answered. */
  | { type: "cancelFigures" }
  /**
   * How many bands the rail has room for. No lens: the map is always over the
   * full alignment, and the bucket count is a question about the alignment
   * rather than about the height of the window asking it (ADR-0025).
   */
  | { type: "map"; id: number; buckets: number }
  | {
      type: "seek";
      id: number;
      position: number;
      direction: Direction;
      lens: Lens;
    }
  /** How many differences sit before `position` under the lens, and how many there are. */
  | { type: "tally"; id: number; position: number; lens: Lens }
  /**
   * The next or the previous cell with a [[filter match]] from `from`, of the
   * column slots `shown` in screen order (ADR-0113): a viewer's and a
   * comparison's. Answered with `matched`.
   */
  | {
      type: "match";
      id: number;
      from: MatchFrom;
      direction: Direction;
      shown: string[];
      lens: Lens;
    }
  /**
   * Which ways the cursor can still go, whenever that changes: on the Columns
   * page, both where a column differs (ADR-0109). Nothing is answered: the
   * host turns the cursor's commands and keys on by it.
   */
  | ({ type: "ways" } & Ways)
  /** The user has let go of the divider. Nothing is answered; it is remembered. */
  | { type: "split"; fraction: number }
  /**
   * The user has let go of the help panel's edge, or double-clicked it
   * (ADR-0102). Nothing is answered; it is remembered, as the split is.
   */
  | { type: "helpWidth"; width: number }
  /**
   * The user has let go of a column's header edge, or double-clicked it. The
   * widths in full, so the host holds a state rather than replaying edits.
   */
  | { type: "widths"; widths: Widths };

/**
 * What the host tells the [[setup tab]]: the one current setup's progress,
 * when the page is built and at each event, until the tab closes (ADR-0080);
 * and to put the focus on the card's first button, when the user opened or
 * showed the tab. A tab that opened by itself does not take the focus.
 */
export type ToSetupTab = { type: "setup"; progress: SetupProgress } | { type: "focus" };

/**
 * What the setup tab asks: its progress, as its page is built, and the
 * buttons pressed on its card. A file tab's card sends the shared buttons
 * the same way. Open, compare and close come only from the setup tab.
 */
export type FromSetupTab =
  | Extract<FromView, { type: "ready" }>
  | { type: "setup"; action: SetupButton };
