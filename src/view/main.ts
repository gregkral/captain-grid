/**
 * The comparison tab: two virtualised panes over windows it asks the host for.
 *
 * Or one: the grid is drawn from what the page hands it (`grid.ts`) — how many
 * panes, and which of the comparison's decorations go on them. The comparison
 * is two panes and every decoration; a [[viewer]] is one pane and none, and
 * everything below that is not a decoration — the headers and their ⋮, pins,
 * hidden columns, sorts, widths, the window cache and the virtual scroll — is
 * the same grid either way. A decoration the grid lacks is never built, asked
 * for or drawn.
 *
 * This is ADR-0011's top tier and it holds a window and a scroll position,
 * nothing more. Half a million rows exist here only as a number — the height of
 * a spacer — and the rows on screen are the few dozen the engine has been asked
 * about. Which is what lets the tab open on the whole file (ADR-0074) and turn
 * to the differences alone (ADR-0012) at the same cost: the view is small
 * because the question is small.
 *
 * Eight things are load-bearing and easy to undo:
 *
 * - **Only the rows in view exist as elements.** The grid keeps the ones it has
 *   drawn in a map and adds and removes at the edges, because rebuilding a
 *   screenful of a twenty-five column pair on every scroll event is thousands
 *   of elements a frame.
 * - **The two panes move as one, sideways and downwards.** They share one
 *   horizontal offset in pixels and each side clamps it to its own width, so
 *   either scrollbar drives both and the narrower side pins at its last column
 *   rather than showing blank space (ADR-0021). Vertically there is one
 *   scroller holding both panes, so aligned rows are level by construction
 *   rather than by two scroll positions being kept in agreement — nothing the
 *   user does can knock the panes out of register. Where the split between them
 *   falls is the user's: the [[pane divider]] drags, and it is held as a share
 *   of the room rather than as a width, so a resized window keeps the split.
 * - **The pinned run sits outside the scrolling track.** A [[pinned column]]
 *   comes to the front of both panes and stays there while the rest scrolls
 *   underneath (ADR-0008), so each pane is a fixed run beside a clipping box
 *   and only the box's track is moved by the shared offset. Everything that
 *   measures the scroll — the travel, the clamp, the rails — measures the
 *   scrolling run and never the whole layout.
 * - **A window is parsed here and nowhere else.** The host relays the engine's
 *   own string (ADR-0011).
 * - **Toggling the whole-file lens keeps the user's place.** The row they were
 *   looking at is the same row either side of the toggle and its position is
 *   not, so the engine is asked where it went rather than the scroll being
 *   reset — otherwise the toggle is a jump (ADR-0012).
 * - **The difference cursor asks where to go.** It holds a position and never a
 *   list of them, so walking to a difference four hundred thousand rows down is
 *   one `seek` and one scroll — and the grid fills in behind it exactly as it
 *   does for a scroll, rather than blocking on the rows in between.
 * - **The grid is of the applied profile, and the controls edit a draft.** A
 *   role or a sheet is staged rather than recomputed per click
 *   (ADR-0013), so the two can disagree — and whenever they do the tab says so
 *   at rest: a strip over the grid naming what is waiting, and a staged rule
 *   (hatched, in the editor's ink) on every staged column's header. The draft is sent in one apply, and the grid
 *   under it stays the previous result, and stays scrollable, until the new
 *   alignment lands.
 * - **The [[difference map]] is in alignment indices and the grid is not.** The
 *   rail down the edge is the whole alignment whatever lens is on screen
 *   (ADR-0025), so the viewport box is worked out from the rows' own alignment
 *   indices and a click on it comes back through `locate`. It is asked for when
 *   the view knows its height and again when that changes — and never on a lens
 *   toggle, because nothing about a lens moves a row.
 * - **A viewer's [[filter]] is run before the grid moves onto it.** The pass
 *   over the whole source is asked for on its own (`filter`), and until it
 *   answers the grid keeps its lens and its rows, and scrolls them; Esc drops
 *   the answer. Only then does the lens change, and the grid lands at the top
 *   of what the filter let through (ADR-0040).
 * - **A sort is a lens, and the engine's.** The view holds a window and so
 *   cannot order rows; it holds the list of sorted columns, sends it with every
 *   window, seek and locate, and changes it on the click rather than staging it
 *   (ADR-0013). A sort change is a lens change, but not one that keeps the
 *   user's place: a new or changed sort lands on the first row of its order,
 *   and clearing it goes back to where the user was before it (`sortLanding`).
 */
import {
  TAB_KEYS,
  VIEW_KEYS,
  chordPressed,
  clickOf,
  keysLine,
  keysSaid,
  modifiersHeld,
  onMac,
} from "./keys.ts";
import { numeral } from "./numeral.ts";
import {
  movedByUser,
  onScreen,
  pinned,
  revealLeft,
  revealTop,
  seekFrom,
  stepTop,
  sharedColumn,
  spread,
  travel,
  openWays,
  putAt,
} from "./cursor.ts";
import {
  BORDER,
  columnMark,
  differingColumns,
  dividerPointers,
  headerOutline,
  paintRow,
  pointerCard,
  readWindow,
  revealColumn,
  rowMarked,
  voidOutline,
  type Neighbour,
  type Sideways,
} from "./entries.ts";
import {
  cellsOn,
  changeMarks,
  type ChangeMarks,
  dividers,
  foundLine,
  type FoundLine,
  type InForce,
  gridFrom,
  has,
  headerName,
  longestIn,
  paneRoom,
  POINTER_ARROWS,
  quietIn,
  numeric,
  rightAligned,
  shares,
  spellingIn,
  typeOn,
  typesIn,
  typesLabel,
} from "./grid.ts";
import type { PaneSide, Toward } from "./grid.ts";
import type { Entry, Painted, PaintedRow } from "./entries.ts";
import type { FilterNode } from "../engine/viewer.ts";
import {
  alignmentAt,
  bandAt,
  bandLabel,
  drawnBand,
  bucketsFor,
  empty,
  laneFor,
  MARGIN,
  markFor,
  statusesAt,
  viewportBoxFor,
  type ScreenRow,
  worthDrawing,
} from "./map.ts";
import { Questions, type ComparisonAsks, type ViewerAsks } from "./questions.ts";
import { SIDES } from "../stale.ts";
import { reopenLink } from "../link-to.ts";
import {
  COLUMN_MENU,
  PEEK,
  SWAP_SIDES,
  WHOLE_FILE,
  recentPathsLabel,
  recentRemoveLabel,
} from "./messages.ts";
import {
  NO_RECENT,
  recentClosed,
  recentKeyed,
  recentMarked,
  recentNarrowed,
  recentAnswered,
  recentRemoved,
  type RecentList,
} from "./recent-list.ts";
import type {
  Column,
  ColumnType,
  Described,
  HeaderRow,
  DifferenceMap,
  DifferingStatus,
  CopiedRows,
  Direction,
  DroppedRoles,
  Figures,
  FromView,
  Filtered,
  FilterRun,
  LeftOut,
  Files,
  Lens,
  Profile,
  RowStatus,
  Side,
  SortDirection,
  Source,
  StageAction,
  Summary,
  Tally,
  ToView,
  GridMenuItem,
  Ways,
} from "./messages.ts";
import {
  alone,
  changes,
  changesSaid,
  exchangedSides,
  EXCEL_FIRST_ROW,
  headerNumber,
  headerRowSetting,
  headerRowTag,
  missingSheet,
  NO_HEADER_ROW,
  SIDE_WORDS,
  proposedKey,
  remembered,
  roleOf,
  sourceChanges,
  staged,
  withHeaderRow,
  fileRow,
  rowNumbered,
  rowPlace,
  withRole,
  withSource,
} from "./profile.ts";
import type { ChangeLine, FirstRow, HeaderRowSetting, Role } from "./profile.ts";
import { control } from "./reading.ts";
import {
  PAGE_CLOCK,
  engineMemoryReported,
  ghost,
  orphanedNotice,
  orphaning,
  pairGhost,
} from "./loading.ts";
import type { Ghost } from "./loading.ts";
import type { SharedSetupButton } from "../engine/setup.ts";
import { unopened } from "./unopened.ts";
import type { Control, Reading } from "./reading.ts";
import { columnOrder, drawnColumns, leastPane, roomToPin, withPin, withoutPin } from "./order.ts";
import {
  COLUMN,
  around,
  ceiling,
  fitCeiling,
  fitted,
  dragged,
  geometry,
  keptWidths,
  sized,
  viewerCeiling,
  widthOf,
  withWidth,
  withoutWidth,
} from "./geometry.ts";
import type { Geometry, Widths } from "./geometry.ts";
import type { ColumnOrder } from "./order.ts";
import { ViewRows } from "./rows.ts";
import { RowHeights } from "./row-heights.ts";
import { filtered, keptFilter, refiltered } from "./filter.ts";
import {
  KINDS,
  OPENING,
  allCard,
  allLabel,
  allSays,
  aside,
  differencesCard,
  differencesLabel,
  differencesSays,
  KINDS_CARET,
  KINDS_HEADING,
  KINDS_LABEL,
  kindLines,
  kindSoloed,
  kindTicked,
  kindsCard,
  kindsFoot,
  kindsOff,
  runLabel,
  columnStepCard,
  rowsOnlyCard,
  signPaths,
  statusesAsked,
  stopsAsked,
  arrowsUnderlineDifferences,
  stepCard,
  stepArrowPaths,
  stepWord,
  tabPressed,
  viewShown,
  type Kind,
  type Switched,
  type Aside,
  type DifferencesSays,
  type SwitchCard,
  type TabSays,
  type View,
} from "./switches.ts";
import { keptSort, resorted, sortLanding, sortMark, sortSaid, type Landing } from "./sort.ts";
import {
  BAR_GROUPS,
  BAR_STEPS,
  barOut,
  barReached,
  barStage,
  focusWidth,
  stepsReached,
  switchForm,
} from "./room.ts";
import type { BarNeeds, BarStep } from "./room.ts";
import { EVEN, clampSplit, rememberedSplit, splitFrom } from "./split.ts";
import {
  arriving,
  columnLabel,
  cycled,
  foundSaid,
  goSideways,
  matching,
  offEdge,
  ROLE_FACE,
  spellingsOf,
  stepped,
  unhiding,
} from "./finding.ts";
import {
  saidWithNumber,
  sharedByKey,
  sharedHeaders,
  type Shared,
  type SharedHeader,
} from "./shared-names.ts";
import {
  type HidingControl,
  hiding,
  hidingCard,
  hidingControl,
  quietUnder,
  shownColumns,
} from "./quiet.ts";
import type { Hiding } from "./quiet.ts";
import {
  fileColumns,
  fileRows,
  markLabel,
  notCompared,
  notComparedLabel,
  sameness,
  unreadableLabel,
} from "./summary.ts";
import type { ColumnMark } from "./summary.ts";
import {
  PAGE_NAMES,
  PageSwitch,
  barTab,
  otherPage,
  pageSays,
  type PageChoice,
  type TabPage,
} from "./columns-page.ts";
import { ColumnsView } from "./columns-view.ts";
import { differingSaid } from "./columns-stats.ts";
import type { Differing } from "./columns-stats.ts";
import { scrolledTo, strip, tabKey } from "./strip.ts";
import { spellingLabel } from "./spelling.ts";
import { Windows } from "./store.ts";
import { nudge, tall, tallest } from "./tall.ts";
import type { Tall } from "./tall.ts";
import { sideways } from "./wheel.ts";
import { lookingFor, matched, ringMatches } from "./matches.ts";
import type { LookingFor, Part } from "./matches.ts";
import {
  type Edge,
  NOTHING,
  clickCell,
  clickHeader,
  nothingSelected,
  clickRow,
  keptColumns,
  withoutColumns,
  pickedColumn,
  activeColumn,
  bandedRow,
  markedHeader,
  pairedHeader,
  markedNumber,
  pickedRow,
  keptUnder,
  clickRight,
  selectActiveRows,
  selectionKey,
  enterGrid,
  menuColumn,
  firstKey,
  openGrid,
  copying,
  copyingRow,
  figuring,
  oneRow,
  UNSORTED,
  PLAIN,
} from "./selecting.ts";
import type { ActiveCell, CellAt, Copying, GridSelection, Pointed, RowAt } from "./selecting.ts";
import { peekOf } from "./peek.ts";
import { selectedColumnsGroup } from "./selected-columns.ts";
import type { GroupAction, GroupItem, GroupRoles } from "./selected-columns.ts";
import type { Peek, PeekSide } from "./peek.ts";
import {
  keptKeys,
  numbersWidth,
  pathParts,
  pathWords,
  readViewerWindow,
  sheetLoading,
  rereadLoading,
  waitedInTab,
  anotherSheet,
  applyPairing,
  counted as countOf,
  sourceSettings,
  unsplitNote,
  UNSPLIT_TAG,
  figureCard,
  footCard,
  footFigures,
  footFit,
  stripRoom,
  STRIP_RESERVE,
  footParts,
  figuresSaid,
  sumChangeOf,
  sizeAfter,
  sourceSize,
  tabTitle,
  tabbedSheets,
  pairedSheets,
  type FootFile,
  type SourceSetting,
  type ViewerRefresh,
  typeLabel,
  viewerColumns,
  viewerControl,
} from "./viewer.ts";
import type { FootFigure, FootItem } from "./viewer.ts";
import { FigureCount } from "./figure-count.ts";
import type { FiguresAsked, Figured, FootFigured } from "./figure-count.ts";
import {
  COMPARISON_CARD,
  compared,
  askedOf,
  leftOutSaid,
  parseFilter,
  WITH_COLUMN_FILTER,
  type FilterColumn,
} from "./filtering.ts";
import { FilterBar, noMatchCard } from "./filter-bar.ts";
import { Arrangements, type Sheets } from "./arrangements.ts";
import { HoverCards, type CardDisplay, type HoverCard } from "./hover.ts";
import { escStopsWaits, focusAgain, hoverOn, keyboardFocus } from "./hover-dom.ts";
import { typeGlyph } from "./type-glyph.ts";
import { shows, TabFocus } from "./tab-focus.ts";
import { HelpPanel } from "./help-panel.ts";
import { type GridCounts, SAVE_AS_NAME, SAVE_AS_SAYS, saveAsHolds, type Shown } from "./save-as.ts";
import { SavePanel } from "./save-panel.ts";
import type { SaveWhat } from "../engine/questions.ts";
import { NOT_COMPARED_MARK, helpSections } from "./help.ts";
import {
  button,
  closeButton,
  columnName,
  element,
  glyphIcon,
  lightLine,
  outline,
  placeToward,
  pointToActive,
  markCell,
  placeUnder,
  showIconCard,
  sideClasses,
  sidedMark,
  stretchPiece,
  text,
  typeBadge,
  WARNING_GLYPH,
} from "./dom.ts";
import {
  colCount,
  gridLabel,
  HEADER_ROW,
  rowCount,
  rowHeader,
  rowHeading,
  rowIndex,
  differenceSaid,
  matchSaid,
} from "./spoken.ts";
import { markColour } from "./mark.ts";
import {
  bothWays,
  chevrons,
  engineFrom,
  engineSought,
  lightsCells,
  rowStops,
  seekStop,
  startOf,
  stepRow,
  waysAfter,
  type StepOrder,
  type Sought,
  type Spot,
  type StepFrom,
  type Stop,
} from "./stops.ts";
import { FIGURES_SETTLE } from "./figure-count.ts";

/**
 * Set the *mark colour* (ADR-0112) for the theme in force: the theme's focus
 * colour, or the editor's ink where that colour is near a changed hue
 * (`markColour`). `style.css` reads it as `--mark-theme`. VS Code changes the
 * theme in place, by the body's class and the page's colour variables, so the
 * mark colour follows each change without a reload.
 */
function followTheme(): void {
  const set = (): void => {
    const style = getComputedStyle(document.body);
    const read = (token: string): string => style.getPropertyValue(token).trim();
    const focus = read("--vscode-focusBorder");
    if (!focus) return;
    const inks = [read("--changed-left-ink"), read("--changed-right-ink")];
    const mark = markColour(focus, inks, read("--vscode-foreground"));
    if (document.body.style.getPropertyValue("--mark-theme") !== mark) {
      document.body.style.setProperty("--mark-theme", mark);
    }
  };
  set();
  const theme = new MutationObserver(set);
  theme.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
}
followTheme();

/**
 * The grid's base row height, and its cap when a value wraps (ADR-0059): the
 * `--row` and `--row-max` of `style.css`, whose four clamped lines are what fit
 * under the cap. A column's width is the user's, and lives in `geometry.ts`.
 */
const ROW = 22;
const MAX_ROW = 72;
/** The strip between the panes, which is `--divider` in `style.css`. */
const DIVIDER = 28;
/** Rows drawn beyond the viewport, so a flick has something under it. */
const OVERSCAN = 12;
/**
 * Screens asked for above and below the viewport, as Positron does, so a small
 * move or a fast scroll finds its rows already here. Counted in pixels, so tall
 * wrapped rows (ADR-0059) count by height. Only asked for: nothing draws them.
 */
const LOOK_AHEAD = 3;

declare function acquireVsCodeApi(): {
  postMessage(message: FromView): void;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();

/**
 * The check that finds an [[orphaned tab]] (ADR-0081): while the tab waits on
 * the host, it asks whether the host is there. Not in an [[output viewer]],
 * which has no Reopen and whose host does not reply.
 */
const orphan = orphaning(
  () => vscode.postMessage({ type: "ping" }),
  () => !inOutput && waitsOnHost(),
  () => orphaned(),
  PAGE_CLOCK,
);

/**
 * The host as the tab posts to it. Each post can start a wait, so the check
 * looks again once the press is done. An orphaned tab posts nothing, since
 * nothing can answer: a press that stood a wait has it taken away again.
 */
const host = {
  postMessage(message: FromView): void {
    if (orphan.orphaned) {
      queueMicrotask(() => orphaned());
      return;
    }
    vscode.postMessage(message);
    queueMicrotask(() => orphan.check());
  },
  setState: (state: unknown): void => vscode.setState(state),
};

/**
 * The grid the page named: written before any script runs, so it is known
 * before the first element is built and never changes for the life of the tab.
 */
const named = gridFrom(document.body.dataset.grid);
/**
 * What this tab's grid draws: its panes, and the comparison's decorations it
 * has. The page's grid, less its row numbers while `captainGrid.rowNumbers` is off,
 * which the host says as the view is built and again when it changes.
 */
let shape = named;
/**
 * Whether this grid is an [[output viewer]]'s, in a notebook cell's output
 * rather than a tab of its own: the one thing it adds is a way into a tab.
 */
const inOutput = document.body.dataset.host === "output";
/**
 * The sticky header: each pane's column names, and nothing above them.
 *
 * Neither pane names its file, and nor does the chrome above the comparison:
 * the name never changes for the life of a comparison, and a row of the height
 * the grid is short of is worth more than a label the user wrote themselves
 * when they chose the two files.
 *
 * Two rows, in a comparison and a [[viewer]] alike: a 22px name and an 18px row
 * under it for the type, counts and roles, 4px apart and 2px from either edge.
 */
const HEAD = 48;
document.body.style.setProperty("--head", `${HEAD}px`);

/** The [[grid question]]s that wait on the host. `receive` gives it their answers (`questions.ts`). */
const asking = new Questions((message) => host.postMessage(message));
/** The questions this tab asks: a viewer's or a comparison's, decided once from the page's grid. */
const questions = named.viewer ? asking.viewer : asking.comparison;

/** The questions only a comparison answers: the map, seek and tally. Only a comparison's paths ask them. */
function comparison(): ComparisonAsks {
  if (questions.kind !== "comparison") {
    throw new Error("A viewer has no differences.");
  }
  return questions;
}

/** The questions only a [[viewer]] answers: Copy as Python. Only a viewer's paths ask them. */
function viewer(): ViewerAsks {
  if (questions.kind !== "viewer") {
    throw new Error("A comparison has no Copy as Python.");
  }
  return questions;
}

/** Everything the tab is looking at. */
let columns: Column[] = [];
/** How many rows a [[viewer]]'s source has. Unset on a comparison, which has a summary instead. */
let sourceRows: number | undefined;
/**
 * A [[viewer]]'s file as it was last read: its columns as the engine described
 * them, what the file offered (a workbook's sheets, a csv's detection) and the
 * [[source]] it was read under. Held so the bar can offer another reading of
 * it, and so a re-read can tell which columns are still the ones the user
 * pinned, hid, sorted or widened.
 */
let viewed: Extract<ToView, { type: "viewed" }> | undefined;
/**
 * A ghost grid, standing where the grid will be until the first read answers:
 * a [[viewer]]'s, or a comparison's with its two panes and its Cancel (ADR-0054).
 * A viewer's stands again while another sheet is read, which is another table.
 */
let ghostGrid: Ghost | undefined;
/**
 * The ghost over both panes while an apply recomputes: the rows on screen were
 * compared before the staged changes, and under headers that already say them
 * they would read as the new result. It fades in only once the apply has run
 * past the ghost's quiet delay, so a quick one never flashes it.
 */
let applyGhost: Ghost | undefined;
/**
 * Why the file, or one of the pair, could not be opened, standing where the
 * grid would be until a Retry stands the ghost again (`unopened.ts`).
 */
let unopenedPanel: HTMLElement | undefined;
/** Where a comparison's ghost split its panes, so a failure in its place splits there too. */
let ghostSplit: number | undefined;
/** What the viewer's refresh has to say, as the host says it (ADR-0024). */
let viewerRefresh: ViewerRefresh = "current";
/** Whether *Read as* — a csv's delimiter and encoding — is open. */
let optionsShown = false;
/**
 * The *Read as* setting whose "Other…" is open, its input standing beside the
 * select, and what has been typed in it: kept here, so a repaint while the user
 * types does not close it.
 */
let othering: { side: PaneSide; field: SourceSetting["field"]; typed: string } | undefined;
/**
 * The pane whose row number was last clicked: the side a row selected that
 * way is on, which the selection does not hold, for *Use selected row* (ADR-0064).
 */
let rowPane: PaneSide | undefined;

/**
 * The one row selected, by its place in its pane's file, as it was last
 * drawn: the grid draws only the rows in view, so a row scrolled away is
 * still known by this (ADR-0064).
 */
let heldRow: { alignment: number; side: PaneSide; file: number } | undefined;
/**
 * The columns the user has pinned, in the order they asked for them.
 *
 * Keys rather than columns, because the layout is replaced whole on every
 * re-read and a pin outlives one (ADR-0024): what the user pinned is a column
 * of the comparison, not the object the last window arrived with. One list for
 * both panes — a pin belongs to the comparison (ADR-0008).
 */
let pinnedKeys: string[] = [];
/**
 * The [[hidden column]]s: the columns the user hid by hand, from the column's ⋮.
 *
 * A [[lens]] held by key for the pin's reasons: it survives a re-read, a key
 * the new layout lacks goes with it, and a different pair of files is a
 * different tab that starts with nothing hidden. Counted on the quiet columns'
 * button, which brings both back (ADR-0023).
 */
let hiddenKeys: string[] = [];
/** The [[key column]]s the comparison was aligned on, which are never quiet. */
let keyColumns: string[] = [];
/**
 * The [[column role]]s the layout could not place, which the engine dropped.
 *
 * Never drawn as roles — they name no column here — and held only so the bar can
 * say why a saved key is not the key in force. The host is what writes them back.
 */
let droppedRoles: DroppedRoles = { key: [], ignored: [] };
/**
 * What each file offered and how it was read, as the comparison on screen was:
 * a workbook's sheets, a csv's delimiter and encoding. What the profile panel
 * offers, and what a [[source]] setting left to detection stands for.
 */
let files: Files | undefined;
/** Each file as its pane names it, as the comparison on screen was read. */
let feet: Record<Side, FootFile> | undefined;
/**
 * Whether this is a [[new comparison]] still choosing its files: each pane a
 * path field over an empty grid, and `feet` what each side holds so far.
 */
let choosing = false;
/**
 * The [[quiet column]]s, by key: what the grid hides unless they are showing.
 *
 * A pure function of the layout, the summary, the key and the pins, so it is
 * worked out again wherever one of those changes (ADR-0023).
 */
let quiet: string[] = [];
/**
 * Whether the quiet columns are showing.
 *
 * A comparison opens with them showing, whatever its width (ADR-0074), and
 * from then on a [[lens]] only the button moves: a resize or a divider drag
 * never shows or hides a column, which under a drag read as the grid
 * breaking. It survives a refresh and a re-read with the pins. A new pair of
 * files, or Swap Sides, is a new comparison and shows them again — as does a
 * view rebuilt by a reload, which remembers nothing, as it forgets the pins. A
 * tab hidden and shown again keeps it (ADR-0060).
 */
let showQuiet = true;
/**
 * The column slots, by key, in which the [[filter]] in force matched a cell
 * among the rows it lets through, as its run said. A quiet one among them is
 * shown while the filter is (ADR-0062).
 */
let filterHolding: readonly string[] = [];
/** What the [[filter]] in force was not asked of each file, as its run said (ADR-0062): the [[no-match card]] says so. */
let filterLeftOut: LeftOut | undefined;
/** Which quiet columns the grid is leaving out, and why, as last worked out. */
let quietHidden: Hiding = { hidden: [], reason: "none" };
/** The label the bar last gave the quiet-column button, so it is repainted only when that changes. */
let quietSaid: string | undefined;
/** The step `fitBar` last drew the bar at (`room.ts`). */
let barAt: BarStep = "full";
/**
 * The page the tab shows (`columns-page.ts`). A tab opens on Rows. The page
 * holds through a refresh and a re-read, and goes back to Rows when the files
 * change. It is not kept past a reload of the page.
 */
let page: TabPage = "rows";
/**
 * The layout as the grid draws it: the pinned run, then what scrolls under it.
 *
 * Held rather than worked out per paint, because a row asks for it once per
 * side and a screenful of a twenty-five column pair is a few thousand asks a
 * frame. It is a pure function of `columns` and `pins`, so it is recomputed
 * wherever either of those changes and nowhere else.
 */
let order: ColumnOrder = { pinned: [], scrolling: [] };
/** The layout in paint order: what a row's cells are painted against. */
let paintOrder: Column[] = [];
/**
 * The [[column width]]s the user has dragged to, by column key.
 *
 * Keys for the reason pins are keys: a width outlives the layout it was set
 * on, and follows its column to the front of the pinned run. One set for both
 * panes, so column N keeps facing column N (ADR-0005).
 */
let widths: Widths = {};
/**
 * The width each column opens at, fitted to its header and its longest values.
 *
 * Worked out when a comparison opens and never remembered (ADR-0029): a column
 * whose content is wider tomorrow opens wider tomorrow. `widths` outranks it.
 */
let fits: Widths = {};
/**
 * The narrowest each column may be drawn: the width its header's second row
 * needs, the type, the counts, the roles in force and the ⋮, so none of them
 * is ever cut off.
 * Measured again every time the header is drawn, because a pin, a role or a
 * sort put on a column widens that row after the fit was taken.
 */
let floors: Widths = {};
/** What each column is drawn at: its fit, or the width the user dragged it to, and never under its floor. */
let drawnWidths: Widths = {};
/**
 * The two runs laid out at those widths: where each column starts, and how
 * wide each run is.
 *
 * Held beside `order` and recomputed wherever it or `widths` changes, because
 * the travel, the reveal and the pinned run's bound all read it.
 */
let pinnedRun: Geometry = geometry([], {});
let scrollingRun: Geometry = geometry([], {});
/**
 * The narrowest column still scrolling, which is the cheapest pin on offer.
 *
 * What `slide` asks the pin control's resting state about: a pin some column
 * could still take is not one to grey out, and a wider one that would not fit
 * is refused out loud when it is pressed.
 */
let cheapestPin = Number.POSITIVE_INFINITY;
/**
 * The whole comparison counted, which is where each column header's count comes
 * from. Empty until a comparison opens, so a header built before one says nothing.
 */
let counted: Summary | undefined;
/** The rows the filter bar's count has room for in a comparison (`roomForCount`). */
let countRoom: number | undefined;
/**
 * The number a file's first row has, as `captainGrid.firstRowNumber` says
 * (ADR-0065): every row number, the header's, the Header row field and the
 * *Read as* tag count from it.
 */
let firstRow: FirstRow = EXCEL_FIRST_ROW;
/** Each pane's data rows, as its row-number column was last sized for them. */
let numberedRows: Record<PaneSide, number> = { left: 0, right: 0 };
/**
 * The [[lens]] on screen: whether the whole file shows, the sort, and the
 * column counts pressed. A comparison opens on the whole file (ADR-0074).
 *
 * Both survive a re-read, which is the same two files again (ADR-0024); a new
 * pair of files is a new tab, which is what clears them.
 */
let lens: Lens = WHOLE_FILE;
/**
 * The [[status switch]]'s state: the view, the ticked kinds and what a solo
 * goes back to (ADR-0108). The lens's statuses are derived from it
 * (`statusesAsked`), since the list alone cannot say which kinds are ticked
 * while *All* is lit. A comparison opens on *All* (ADR-0074).
 */
let switched: Switched = OPENING;
/**
 * What the one control says: which of the two files have moved since the pair
 * was read (ADR-0024).
 *
 * The host is what watches, so this is told rather than worked out, and it is
 * told in full every time: stale is a state and not a queue of events.
 */
let reading: Reading = { changed: [], ended: false };
/**
 * Whether a read is in flight, which is the one thing the control knows and the
 * host does not.
 *
 * The press and the answer are a round trip through the engine, and a control
 * that stayed pressable across it would have the user asking for a second read
 * of files the first one has not finished with.
 */
let busy = false;
/** The sheet a viewer was asked for and is reading: its tab is lit while it does. */
let pressedSheet: string | undefined;
/**
 * The sheet each side of a comparison is being read on, after its tab was
 * pressed: lit while it is, under its pane's ghost until it lands.
 */
const turning: Partial<Record<Side, string>> = {};
/**
 * The ghost over a comparison's pane while its sheet is read, and the sheet it
 * names: the old sheet's rows under a lit tab of another would read as that
 * sheet's (ADR-0032). The other pane is left as it was.
 */
const paneGhosts: Partial<Record<Side, { sheet: string; ghost: Ghost }>> = {};
/**
 * The sheet each side's tab was last pressed to in this view, until the host
 * says it is waiting on it: a press overtaken by another is still on its way
 * back, and lighting it, or standing its ghost, would show the wrong sheet.
 */
const pressedTurns: Partial<Record<Side, string>> = {};
/**
 * The [[comparison profile]] the grid on screen was computed from.
 *
 * The engine's answer rather than what was sent, because the engine is what
 * settles a proposed key. Undefined until a comparison opens.
 */
let applied: Profile | undefined;
/**
 * The profile the controls edit, which waits for the user's word (ADR-0013).
 *
 * Every staged change is a new profile rather than an edit of this one, so
 * throwing the draft away is taking the applied profile back.
 */
let draft: Profile | undefined;
/**
 * Whether an apply is running.
 *
 * Set on the press, so the strip answers in the same frame, and then held to
 * whatever the host says — the host is what outlives the tab being hidden.
 */
let applying = false;
/**
 * The draft as it was when it was last applied, until that apply is answered.
 *
 * The draft stays editable while an apply runs, so what lands is not always
 * what is on the controls by then: an edit made during the wait is still staged
 * on top of the alignment it was waiting for.
 */
let sent: Profile | undefined;
/**
 * Whether the banner is currently saying that a pin was refused.
 *
 * The banner is what the tab says things in, and a refusal is the only thing
 * that goes in it that is not the engine's. So which one is showing is noted:
 * a refusal is cleared by `slide` the moment the grid has room again, and a
 * failure the host reported is never cleared by a pin going in.
 */
let refused = false;
/** The files the tab holds back, and the link base, that Reopen writes from (`reopening`). */
let keep: Extract<ToView, { type: "keep" }> | undefined;
/**
 * The [[grid selection]]: the rows and columns clicked out of the grid, or a
 * block of its cells (ADR-0039).
 *
 * Drawn on each row as it is drawn and on the rows already on screen when it
 * changes, and never sent anywhere: it is the user's pointing, not a question.
 */
let selection: GridSelection = NOTHING;
/**
 * What a sheet, or a pair of sheets, was left with: every [[lens]] on it
 * (ADR-0032, amendment of 2026-11-11). The viewer and the comparison keep the
 * same record, and each takes back the parts it has.
 */
type Arrangement = {
  /** A viewer's columns as the sheet was left, which `keptKeys` checks each key against. */
  columns: Extract<ToView, { type: "viewed" }>["columns"];
  pinned: string[];
  hidden: string[];
  /**
   * The [[grid selection]]: all of it comes back with the `place`, and
   * elsewhere only its columns, as on a re-read.
   */
  selection: GridSelection;
  /**
   * Where the user was: the row at the top of the viewport and the
   * [[difference cursor]], by alignment index, and how far sideways. It
   * comes back only on the table as it was left (`unchanged`). After Swap
   * Sides it is nothing: its rows were named in the other direction.
   */
  place: Place | undefined;
  /**
   * Whether the user was on a difference. Swap Sides keeps it (ADR-0067).
   * Where the place does not come back, the cursor goes to the first difference.
   */
  stood: boolean;
  /** The sort, the pressed [[column filter]] counts and the statuses asked. */
  lens: Lens;
  /** The [[status switch]]'s state, which the lens's statuses are derived from. */
  switched: Switched;
  showQuiet: boolean;
  /** A viewer's widths. A comparison's are the host's, kept per pair of sheets. */
  widths: Widths;
  /** The text of the [[filter]] on screen or running, run again as the sheet comes back. */
  filter: string | undefined;
};
/** Where the user was on a sheet: the rows by alignment index, and how far sideways. */
type Place = { top: number; cursor: number | undefined; sideways: number };
/** The arrangements of the sheets, or pairs of sheets, the user left (`arrangements.ts`). */
const arrangements = new Arrangements<Arrangement>();
/**
 * The place of a table that came back unchanged. It waits here until the
 * filter of that table has run again (`takePlace`). It holds the lens change
 * it waits at: a lens change by the user drops it. A filter run that fails or
 * stops also drops it.
 */
let placeBack: { place: Place; relensing: number } | undefined;
/** A cell clicked since the cursor last moved: the next difference seek starts here. */
let navigationAnchor: { alignment: number } | undefined;

const rows = new ViewRows();
const rowHeights = new RowHeights();
const shown = new Windows(
  (start, count) => questions.window(start, count, lens),
  () => arrived(),
  undefined,
  undefined,
  // A viewer's rows are its source's, and arrive in its own words.
  shape.viewer ? readViewerWindow : readWindow,
);
/**
 * The full alignment in the sort on screen, which is where an expanded run reads its rows from.
 *
 * Under the whole-file lens a position is a sorted index — the alignment index
 * while nothing is sorted (ADR-0012) — so an expanded run asks this one for the
 * rows its marker named and needs no mapping.
 */
const whole = new Windows(
  (start, count) => questions.window(start, count, { ...WHOLE_FILE, sort: lens.sort }),
  () => arrived(),
);

/**
 * One pane: one file's columns, shown at the offset both panes share.
 *
 * The two panes are the same object twice, because the only thing that differs
 * between them is which file's cells go in. How far the user has pushed the
 * comparison sideways is one number for both sides (`offset`), and a pane's
 * own rail shows that number clamped to what this side has to give.
 *
 * The sideways scroll is a rail — a strip of scrollbar pinned under the panes —
 * rather than `overflow-x` on the pane itself. A pane is as tall as the whole
 * comparison, so its own horizontal scrollbar would sit half a million rows
 * below the viewport; the rail is that scrollbar, put where the user can reach
 * it. There are two of them because either side is a place the user may be
 * reading and grabbing the one under their eyes should work; both drive the
 * same offset. The pane clips and the track inside it is moved by a transform,
 * which is one element moved per side per scroll rather than a screenful of
 * rows.
 */
type Pane = {
  /** Which file's cells this pane draws. */
  side: PaneSide;
  /** This side of the sticky header: its column names. */
  head: Run;
  /** This side of the grid: its cells. */
  body: Run;
  /**
   * This side's view of the shared offset, over the scrolling run alone.
   *
   * The rail sits in a box with a pad as wide as the pinned run, so the rail
   * itself is exactly as wide as the clipping box above it. That is what keeps
   * the thumb honest: a scrollbar as wide as the whole pane would draw a thumb
   * for a viewport the pane does not have, and it would start under columns
   * that never scroll.
   */
  railBox: HTMLElement;
  /** This side of the path row: which file this side is. */
  path: HTMLElement;
  /**
   * The sheet this side is on, after the path, where the two sides are on
   * sheets of different names (`pairedSheets`); where the path is a field, in
   * the path drawn over it at rest (`drawResting`), never in its value. Empty
   * and hidden otherwise.
   */
  sheet: HTMLElement;
  /** This side of *Read as*, open: how its csv is read, where it is a csv. */
  read: HTMLElement;
  /**
   * The path as a field, where this side's file can be pointed at another
   * (`swap.ts`): built once and kept, so a repaint never takes what is being
   * typed in it. Only in the path row while `feet` says the side is editable.
   */
  field: HTMLInputElement;
  /** Why the path typed into `field` was refused, under it; empty otherwise. */
  fieldNote: HTMLElement;
  /**
   * The button that asks the host for a file in VS Code's dialog, as if its
   * path were typed in `field`; held down while the field is sent.
   */
  browse: HTMLButtonElement;
  /**
   * The path in force drawn over `field` at rest, its folder muted
   * (`drawPath`), since an input cannot ink part of its value; gone while the
   * field has the focus or holds anything else.
   */
  fieldShown: HTMLElement;
  /**
   * What Enter and Esc do, inside the field's right end while it has the
   * focus and both sides have a file (`paintHint`); the field's description.
   */
  fieldHint: HTMLElement;
  /** The field and its browse button, side by side over the note. */
  fieldRow: HTMLElement;
  /**
   * The [[recent path]]s under the field (ADR-0083): the listbox the field
   * controls as a combobox, drawn over the grid by `drawRecent`, and what it
   * offers and highlights (`recent-list.ts`).
   */
  recentBox: HTMLElement;
  recent: RecentList;
  /**
   * Where the field is: at rest, showing the path in force as the row names
   * it; being typed in, from the whole path; sent, and waiting on the host; or
   * refused, keeping what was typed beside the reason.
   */
  pointing: "rest" | "editing" | "sent" | "refused";
  /** This side of the foot: how many rows and columns its file has, and how big. */
  foot: HTMLElement;
  /**
   * The foot's shape and size, and its [[selection figures]], after the
   * [[sheet tabs]]: the items that give way when the foot has too little room
   * (`fitFoot`), under the foot's one hover card (`footCard`).
   */
  footEnd: HTMLElement;
  /** What the foot's hover card says the file is: its rows, its columns and its bytes. */
  footShape: { rows: number; columns: number; bytes: number | null };
  /** The pad that holds the rail off the row-number column, where there is one. */
  railNumbers: HTMLElement;
  railPins: HTMLElement;
  rail: HTMLElement;
  spacer: HTMLElement;
  /**
   * The [[row mark]]s' stripes, at the pane's left edge and outside the
   * scroll, while the grid draws no row numbers (ADR-0096).
   */
  stripes: HTMLElement;
};

/**
 * One row of one pane: the run that stays, and the run that scrolls under it.
 *
 * The header and the grid are the same three boxes twice, because the names
 * have to sit over the cells they name however far sideways the panes are
 * pushed. So they are one type and everything that moves a pane moves both.
 */
type Run = {
  /** The `.pane` box itself, which is what the [[pane divider]] sizes. */
  box: HTMLElement;
  /**
   * The row-number column, at the pane's very edge and outside the scroll like
   * the pinned run: a row's place in the pane's own file. Hidden where the grid
   * numbers nothing.
   */
  numbers: HTMLElement;
  /** The [[pinned column]]s, held at the edge and outside the scroll. */
  pins: HTMLElement;
  /** The clipping box the scrolling run slides inside. The grid's is the width
   * a reveal measures a column against, and the travel is measured from it. */
  clip: HTMLElement;
  /** What the shared offset actually moves. */
  track: HTMLElement;
};

const app = document.body;
const bar = element("div", "bar");
/**
 * The bar's glyphs, as 16-unit outline paths in the text's own colour, drawn
 * like the header's: one beside the label of every control in the bar, and the
 * whole of the few that are only a glyph, which say their name on hover.
 * Each is the action a press takes — an open eye shows, a closed one hides —
 * and each glyph means one thing: the magnifier is only Go to column, the
 * funnel only the filter, and the sliders only *Read as* (the gear is the
 * title bar's Captain Grid settings). A codicon's path is marked `filled`.
 */
const BAR_ICONS = {
  goto: '<circle cx="6.5" cy="6.5" r="5"/><path d="M10.2 10.2l4.3 4.3"/>',
  show: '<path d="M1.5 8s2.5-4.5 6.5-4.5 6.5 4.5 6.5 4.5-2.5 4.5-6.5 4.5S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  hide: '<path d="M1.5 6s2.5 4.5 6.5 4.5S14.5 6 14.5 6M3.9 9l-1.4 2.2M8 10.5v2.5M12.1 9l1.4 2.2"/>',
  all: '<path d="M1.5 3h13M1.5 8h13M1.5 13h13"/>',
  // Codicon's `filter`, filled: the funnel in the filter box.
  filter:
    '<path class="filled" d="M15 2v1.67l-5 4.759V14H6V8.429l-5-4.76V2h14zM7 8.429V13h2V8.429l.317-.302L14 3.669V3H2v.669l4.683 4.458.317.302z"/>',
  refresh: '<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M12.5 1.5v3h-3"/>',
  // Codicon's `settings`, filled: the sliders of *Read as*.
  sliders:
    '<path class="filled" d="M3.5 2h-1v5h1V2zm6.1 5H6.4L6 6.45v-1L6.4 5h3.2l.4.5v1l-.4.5zm-5 3H1.4L1 9.5v-1l.4-.5h3.2l.4.5v1l-.4.5zm3.9-8h-1v2h1V2zm-1 6h1v6h-1V8zm-4 3h-1v3h1v-3zm7.9 0h3.19l.4-.5v-.95l-.4-.5H11.4l-.4.5v.95l.4.5zm2.1-9h-1v6h1V2zm-1 10h1v2h-1v-2z"/>',
  help: '<circle cx="8" cy="8" r="6.5"/><path d="M6.1 6.2a1.9 1.9 0 1 1 2.7 1.7c-.5.3-.8.7-.8 1.3v.3M8 11.5v.1"/>',
};

type BarIcon = keyof typeof BAR_ICONS;

/** One of the bar's glyphs, in `currentColor`, hidden from a screen reader, which reads the label. */
function barIcon(name: BarIcon): SVGSVGElement {
  return outline(BAR_ICONS[name], "baricon");
}

/**
 * A bar control's face: its glyph, then its label. The label is also its name
 * and its hover card's heading, so a bar out of room can drop it and show the
 * glyph alone (`fitBar`).
 */
function labelled(press: HTMLElement, name: BarIcon, label: string): void {
  press.replaceChildren(barIcon(name), text("span", "barlabel", label));
  press.setAttribute("aria-label", label);
}

/** Open the bar's card under `press`, by the one card rule (`showIconCard`). */
function openIconCard(press: HTMLElement, label: string, says: readonly string[]): true {
  delete barCard.dataset.step;
  showIconCard(barCard, press, label, says);
  return true;
}

/**
 * A bar control that is its glyph alone at every step, as *Refresh* and
 * *Read as* are in both tabs (ADR-0062): its glyph already says it, so the bar
 * keeps the room for words a glyph cannot say. `label` is its name and its
 * hover card's heading; `says` is what the card says under it, by the one card
 * rule (`showIconCard`), as the Save as icon's card does: one sentence that says
 * what the control does, then a line for its state if it has one.
 */
function glyphed(
  press: HTMLElement,
  name: BarIcon,
  label: string,
  says: () => readonly string[],
): void {
  press.replaceChildren(barIcon(name));
  press.setAttribute("aria-label", label);
  press.setAttribute("aria-describedby", barCard.id);
  barHovers.push(
    hoverCard(press, {
      show: () => openIconCard(press, label, says()),
      hide: hideBarCard,
    }),
  );
}

/**
 * The quiet-column button's hover card: what *quiet* means, that nothing is
 * lost, and which columns a press shows or hides (`hidingCard`). Drawn like the
 * copy button's; the button is built again with the bar, so the card is shut
 * with every repaint and opened again by whatever points at the new one.
 */
const quietCard = element("div", "filterhelp copytip quietcard");
quietCard.hidden = true;
quietCard.setAttribute("role", "tooltip");
quietCard.id = "quietcard";
document.body.append(quietCard);
/**
 * The hover card of a tab of the [[status switch]] and of an arrow to a
 * difference: which rows a tab shows (`allCard`, `differencesCard`), or where
 * an arrow goes and its keys (`stepCard`). Drawn as the quiet-column
 * button's is. A tab's card is shut with every repaint, as that one is; an
 * arrow's card is not, because the arrows are built once.
 */
const barCard = element("div", "filterhelp copytip barcard");
barCard.hidden = true;
barCard.setAttribute("role", "tooltip");
barCard.id = "barcard";
document.body.append(barCard);
/**
 * When the switch, arrow, page and quiet cards open and close (`hover.ts`),
 * each from the tab's one set, `hoverCards`. The status switch and the quiet button
 * are built again with the bar, so a repaint stops their waits
 * (`dropBarHovers`). The arrows and the page switch are built once, and keep theirs.
 */
let barHovers: HoverCard[] = [];
const keptHovers: HoverCard[] = [];
/** The hover card of each pane's foot, by its `footEnd`: a figure's own card closes it (`paintFigures`). */
const footHovers = new WeakMap<HTMLElement, HoverCard>();
/**
 * The tab's path row: over each pane, the file that pane is of, so which file
 * is which is the first thing read and not the last. Hidden until there is a
 * file to name.
 */
const paths = element("div", "paths");
paths.hidden = true;
/**
 * The tab's foot: under each pane, as a status bar says it, how many rows and
 * columns that pane's file has and how big it is, so the bar above keeps its
 * row for what acts on the files.
 */
const foot = element("div", "foot");
/**
 * When the tab's [[hover card]]s open and close (`hover.ts`): one set for the
 * whole tab, so a card that closed a moment ago lets the next one open at once.
 */
const hoverCards = new HoverCards(PAGE_CLOCK);
/** The [[column pointer]]'s lane the mouse is on or was last on, whose card `pointerHover` opens. */
let pointerUnder: HTMLElement | undefined;

/**
 * The [[column pointer]]s' hover card, in the bar card's box and by its
 * timing, as an arrow to a difference opens its card. One for all of them,
 * because the mouse is on one pointer at a time. For the mouse only: a
 * pointer takes no focus.
 */
const pointerHover = hoverCards.card({
  show: () => {
    const lane = pointerUnder;
    if (!lane?.isConnected || lane.hidden || lane.parentElement?.hidden) {
      return false;
    }
    const toward: Toward = lane.classList.contains("left") ? "left" : "right";
    const card = pointerCard(
      toward,
      paintOrder[Number(lane.dataset.place)]?.name ?? "",
      Number(lane.dataset.more),
    );
    delete barCard.dataset.step;
    fillBarCard(card);
    placeToward(barCard, lane, toward);
    return true;
  },
  hide: hideBarCard,
});
keptHovers.push(pointerHover);

/**
 * The [[filter bar]], in the bar (`filter-bar.ts`, ADR-0092): one code for
 * both tabs, told what a viewer's has that a comparison's has not — Copy as
 * Python — and what a comparison's placeholder and card add (ADR-0062). Hidden until there are rows to filter.
 */
const filterBar = new FilterBar({
  placeholderKey: named.viewer ? "viewer" : "both",
  fullerBar: !named.viewer,
  copy: named.viewer
    ? {
        copy: async () => viewer().polars(lens),
        filtered: () => Boolean(lens.filter_tree),
      }
    : undefined,
  card: named.viewer ? undefined : COMPARISON_CARD,
  short: inOutput,
  hover: hoverCards,
  help: barIcon("help"),
  funnel: barIcon("filter"),
  barCard: { open: openIconCard, hide: hideBarCard },
  keys: keysLine(TAB_KEYS.focusFilter, onMac()),
  clearKeys: keysLine(TAB_KEYS.clearFilter, onMac()),
  run: (tree, text) => void runFilter(tree, text),
  running: () => filterRunning !== undefined,
  abandon: () => abandonFilter(),
  ran: () => filterRan(),
  step: (direction) => stepMatch(direction),
  light: (key) => {
    lightColumn(key);
    markEdges(key);
  },
});
/**
 * The Rows · Columns switch at the left end of the bar, and the Columns page
 * it shows (`columns-page.ts`): one code for the viewer, the comparison and the
 * output viewer. Built once, so a repaint of the bar keeps the same switch.
 * Each page's tab has a hover card by the one card rule: what the page shows,
 * and the key of *Switch Page*, which shows the other page (ADR-0093).
 */
const pageSwitch = new PageSwitch(
  (wanted, by) => choosePage(wanted, by),
  (tab, shows) => {
    tab.setAttribute("aria-describedby", barCard.id);
    keptHovers.push(
      hoverCard(tab, {
        show: () =>
          openIconCard(tab, PAGE_NAMES[shows], [
            pageSays(shows, shape.viewer),
            keysLine(TAB_KEYS.switchPage, onMac()),
          ]),
        hide: hideBarCard,
      }),
    );
  },
);
/** The Columns page (`columns-view.ts`), drawn from what the tab holds. */
const columnsView = new ColumnsView(
  {
    ask: (column, side) => questions.stats(column, side, lens),
    cancel: () => questions.cancel("stats"),
    kind: shape.viewer ? "viewer" : "comparison",
    ready: () => columnsReady(),
    columns: () => columns,
    pins: () => pinnedKeys,
    hidden: () => new Set([...hiddenKeys, ...quietHidden.hidden]),
    filter: () => lens.filter_tree,
    filtering: () => filterRunning !== undefined,
    // The Rows page's cursor cell: the page opens on its column (ADR-0109).
    cursorColumn: () => selection.active?.column,
    fileName: (side) => tabTitle(paneFoot(side)?.path ?? "") || SIDE_WORDS[side],
    keyboardFocus: (table) => tabFocus.keyboardFocus(table),
    // Both names of a comparison's column that the two files spell only in another case.
    caseCard: (mark, spelled) =>
      hoverCard(mark, {
        show: () => openIconCard(mark, "The names differ only in case", [spellingLabel(spelled)]),
        hide: hideBarCard,
      }),
    // The whole name, only where the cell cuts it with `…`, as the filter box's
    // card shows a cut filter. The name has no browser tooltip.
    nameCard: (named) =>
      hoverCard(named, {
        show: () => {
          if (named.scrollWidth <= named.clientWidth) {
            return false;
          }
          delete barCard.dataset.step;
          showBarCard({ heading: named.textContent ?? "", says: [] }, named);
          return true;
        },
        hide: hideBarCard,
      }),
    // No column pointers: on this page each column is a row, and none is off
    // screen sideways.
    between: () => divider("columns-divider"),
    // How many columns differ: the bar says it, and the arrows go where one does (ADR-0109).
    differ: (count) => columnsDiffered(count),
    showRows: (link) => showLinkedRows(link),
  },
  PAGE_CLOCK,
);

/**
 * A link of the [[column details]]: its conditions added to the filter with
 * `and`, and the Rows page opened on the rows (ADR-0109). The focus that was
 * on the link goes to the grid, as the page it was on is gone.
 */
function showLinkedRows(link: readonly FilterNode[]): void {
  const held = columnsView.page.contains(document.activeElement);
  filterBar.narrow(link);
  showPageKeepingFocus(held, "rows", () => panes[0]?.head.box.focus({ preventScroll: true }));
}

/**
 * Show `wanted`, the page the user chose, and give it the focus (CONTEXT.md,
 * Columns page): a click on its tab and a page command do, as the control
 * that had the focus is not on the page shown. Enter or Space on a tab with
 * [[keyboard focus]] leaves the focus on the tab. The focus given is not
 * keyboard focus: no focus ring and no hover card. On Rows, the grid that had
 * the focus last takes it, else the left grid (`TabFocus.toGrid`).
 */
function choosePage(wanted: TabPage, by: PageChoice): void {
  showPageKeepingFocus(by !== "tab-key", wanted, () =>
    wanted === "rows" ? tabFocus.toGrid() : focusColumns(),
  );
}

/** Give the focus to the Columns page: its first table, the left one in a comparison. */
function focusColumns(): void {
  columnsView.stops()[0]?.focus({ preventScroll: true });
}

/**
 * Show `wanted` (at the column `at`), and where the page left `held` the
 * focus, `give` it to the page shown, as the control that had it is gone.
 */
function showPageKeepingFocus(held: boolean, wanted: TabPage, give: () => void, at?: string): void {
  showPage(wanted, at);
  if (held) {
    give();
  }
}
/**
 * The codicon `save-as`, for the Save as icon at the bar's right end.
 */
const SAVE_AS_GLYPH =
  "M5 9.5C5 9.224 5.224 9 5.5 9H10.5C10.738 9 10.929 9.171 10.979 9.394L11.729 8.644C11.458 8.256 11.009 8 10.5 8H5.5C4.673 8 4 8.673 4 9.5V14H3C2.449 14 2 13.551 2 13V3C2 2.449 2.449 2 3 2H5V3.5C5 4.327 5.673 5 6.5 5H8.5C9.327 5 10 4.327 10 3.5V2H11.379C11.642 2 11.9 2.107 12.086 2.293L13.707 3.914C13.893 4.1 14 4.358 14 4.621V7.04C14.143 7.015 14.289 6.997 14.437 6.997C14.629 6.997 14.817 7.023 15 7.064V4.62C15 4.094 14.787 3.578 14.414 3.206L12.793 1.585C12.421 1.212 11.905 0.999001 11.379 0.999001H3C1.897 1 1 1.897 1 3V13C1 14.103 1.897 15 3 15H7.045L7.293 14H5V9.5ZM6 2H9V3.5C9 3.776 8.776 4 8.5 4H6.5C6.224 4 6 3.776 6 3.5V2ZM16 9.559C16 9.764 15.96 9.967 15.882 10.157C15.803 10.346 15.688 10.519 15.543 10.664L11.254 14.951C10.898 15.307 10.452 15.56 9.964 15.682L8.753 15.982C8.651 16.008 8.544 16.006 8.443 15.978C8.342 15.95 8.249 15.896 8.175 15.822C8.101 15.748 8.047 15.655 8.019 15.554C7.991 15.453 7.99 15.346 8.015 15.244L8.315 14.033C8.437 13.544 8.689 13.098 9.045 12.742L13.333 8.455C13.626 8.162 14.023 7.998 14.437 7.998C14.851 7.998 15.248 8.163 15.541 8.455C15.687 8.599 15.802 8.772 15.881 8.961C15.96 9.151 16 9.354 16 9.559Z";
/**
 * The Save as icon at the bar's right end, with its hover card by the one
 * card rule (`showIconCard`). It opens the [[save as]] panel under it
 * (`save-panel.ts`), the same in a viewer and a comparison.
 */
const saveAs = button("", "lensbutton saveas", () => {
  saveAsCard.hidden = true;
  savePanel.toggle(saveAs);
});
saveAs.append(glyphIcon(SAVE_AS_GLYPH));
saveAs.setAttribute("aria-label", SAVE_AS_NAME);
saveAs.setAttribute("aria-haspopup", "dialog");
saveAs.setAttribute("aria-expanded", "false");
/** The Save as panel, which the icon opens (`save-panel.ts`). */
const savePanel = new SavePanel({
  whats: named.viewer ? ["shown"] : ["diff", "left", "right"],
  asked: () => ({ lens, opened: rows.opened(), columns: drawnKeys() }),
  shown: () => saveShown(),
  contents: (asked) => questions.contents(asked),
  save: (asked, what, format) => questions.save(asked, what, format),
});
const saveAsCard = element("div", "filterhelp copytip");
saveAsCard.hidden = true;
saveAsCard.setAttribute("role", "tooltip");
saveAsCard.id = "saveastip";
document.body.append(saveAsCard);
saveAs.setAttribute("aria-describedby", saveAsCard.id);
hoverOn(
  saveAs,
  hoverCards.card({
    show: () => {
      if (savePanel.open) {
        return false;
      }
      showIconCard(saveAsCard, saveAs, "Save as", [
        SAVE_AS_SAYS,
        saveAsHolds(saveCounts()),
        keysLine(TAB_KEYS.saveShownRows, onMac()),
      ]);
      // The card's heading is "Save as"; the icon's name says it opens more.
      saveAs.setAttribute("aria-label", SAVE_AS_NAME);
      return true;
    },
    hide: () => {
      saveAsCard.hidden = true;
    },
  }),
);
filterBar.element.hidden = true;
/**
 * The help panel, which the *Help* `?` in the editor title bar opens and
 * closes (ADR-0072), docked at the tab's right edge (ADR-0102): a viewer's and
 * a comparison's, drawn by one class. When it closes with the focus in it, the
 * focus goes to the grid that had it before, or to the first grid. Its edge
 * drags as the pane divider does, and the host remembers the width.
 */
const helpPanel = new HelpPanel(
  () => helpSections(!named.viewer, onMac()),
  {
    key: () => icon("key"),
    readAs: () => barIcon("sliders"),
  },
  (from) => {
    const grids = pageGrids();
    (grids.find((box) => box === from) ?? grids[0])?.focus({ preventScroll: true });
  },
  {
    follow,
    kept: (width) => host.postMessage({ type: "helpWidth", width }),
  },
);
/**
 * Which filter run is the current one, and whether it is still running.
 *
 * A run is a round trip over the whole source; the user can press Enter again
 * inside it, or Esc. The one started last is the one wanted, so an older
 * answer — or one abandoned — is dropped rather than moving the grid.
 */
let filterRun = 0;
/** The filter being run and the text it was read from, until it answers or is abandoned. */
let filterRunning: { tree: FilterNode; text: string } | undefined;
/**
 * Whether the filter in force before a re-read is read again and waits on its
 * run. The bar still holds it, so the status switch stands aside until it
 * answers, though the lens has no filter meanwhile (`filterInForce`).
 */
let filterHeld = false;
/**
 * The text the filter on screen was read from: what a re-read reads again,
 * since a column's key is its place and the file may have moved it.
 */
let filterShown = "";
/** What the filter on screen looks for in a cell, and the tree it was worked out from. */
let lookingCached: { tree: FilterNode | null; looking: LookingFor } | undefined;
/**
 * *Read as*, open: how each csv is read, behind a button in the bar because a
 * delimiter or an encoding detection got wrong is the rare case. Drawn as a
 * row of its own under the bar, split as the panes are, so each side's
 * settings stand over that side's file.
 */
const optionsPanel = element("div", "profile");
optionsPanel.hidden = true;
/**
 * The pending state, said where the grid is (ADR-0013).
 *
 * Over the grid rather than beside the controls, because the risk staging takes
 * is a user reading rows that no longer reflect what they set — so it is at the
 * rows, at rest, and it names what is waiting rather than counting it.
 */
const stage = element("div", "stage");
stage.hidden = true;
const banner = element("div", "banner");
banner.hidden = true;
const scroll = element("div", "scroll");
// For the UI suite, which scrolls the grid to time a frame (`make scroll-cost`).
scroll.dataset.testid = "grid-scroll";
const sheet = element("div", "sheet");
const head = element("div", "head");
const body = element("div", "body");
/**
 * What is drawn across both panes rather than inside either.
 *
 * A [[collapsed run]] is one marker spanning both panes, not two markers that
 * happen to be level, and the difference cursor is one outline around a row
 * that lives in both. Neither moves when the panes scroll sideways: a marker
 * whose label had scrolled out of the split would be a run the user can no
 * longer read or open.
 */
const overlay = element("div", "overlay");
const cursorBox = element("div", "cursorbox");
// For the UI suite, which finds the row the cursor is on by where this is.
cursorBox.dataset.testid = "difference-cursor";
cursorBox.hidden = true;
overlay.append(cursorBox);
// What a step of the cursor says (`sayDifference`): heard, and not seen.
const differenceNews = element("div", "spokennews");
differenceNews.dataset.testid = "difference-said";
differenceNews.setAttribute("aria-live", "polite");
differenceNews.setAttribute("aria-atomic", "true");
document.body.append(differenceNews);
// What the [[selection figures]] say once they settle (`showFigures`): heard, and not seen.
const figuresNews = element("div", "spokennews");
figuresNews.dataset.testid = "figures-said";
figuresNews.setAttribute("aria-live", "polite");
figuresNews.setAttribute("aria-atomic", "true");
document.body.append(figuresNews);
/**
 * Where `fitWidth` measures an item of a pane's foot that the foot does not
 * show: a copy, out of sight, with the foot's type. So the foot never shows
 * and hides an item to measure it.
 */
const footMeasure = element("div", "footmeasure");
footMeasure.setAttribute("aria-hidden", "true");
footMeasure.append(element("div", "footend"));
document.body.append(footMeasure);
const rails = element("div", "rails");
/**
 * The [[difference map]]: the whole alignment drawn down the edge of the grid.
 *
 * It sits beside the vertical scroller rather than inside it, because it is as
 * tall as the window and not as tall as the comparison — the whole point of it
 * is that half a million rows fit in one screenful of rail. Hidden until a map
 * has arrived with something on it: an empty rail reads as a map that has not
 * loaded rather than as a comparison with nothing in it (ADR-0025). Hidden too
 * while every row shown is on screen, where it has nowhere to take anybody.
 */
const mapRail = element("div", "maprail");
mapRail.hidden = true;
const mapBands = element("div", "bands");
/** The viewport, drawn on the map in the alignment's own coordinates. */
const mapBox = element("div", "mapbox");
mapBox.hidden = true;
/** The band the pointer is on, ruled as `mapBox` is, round where it is drawn (`drawnBand`). */
const mapPointed = element("div", "mapbox pointedbox");
mapPointed.hidden = true;
/** Where the last click on the rail went, which stays put while the grid scrolls (`markFor`). */
const mapMark = element("div", "mapmark");
mapMark.hidden = true;
/**
 * The part of the rail right of the mark's strip, which the bands and the boxes
 * are drawn in and clipped to, so nothing on the rail is ever drawn over the mark.
 */
const mapField = element("div", "mapfield");
mapField.append(mapBands, mapBox, mapPointed);
mapRail.append(mapField, mapMark);
mapRail.addEventListener("click", (event) => void jumpTo(event));
head.addEventListener("click", (event) => headerClicked(event));
body.addEventListener("click", (event) => bodyClicked(event));
body.addEventListener("dblclick", (event) => cellDoubleClicked(event));
sheet.addEventListener("contextmenu", (event) => rightClicked(event));
// Whether a `contextmenu` comes from a menu key (`menuKeyDown`): each key sets
// it or clears it, and a pointer press clears it. Shift+F10 also fires it.
document.addEventListener("keydown", (event) => menuKeyPressed(event), true);
document.addEventListener("pointerdown", () => (menuKeyDown = false), true);
// A Shift-click on a row's number, a cell or a header is the grid's selection,
// not the browser's text selection stretched from the last click to this one;
// and a double-click in a row selects the row, not the word under the pointer.
// Not on a header's controls, which keep their own mousedown.
sheet.addEventListener("mousedown", (event) => {
  const target = event.target as Element;
  const selects = target.closest(".row[data-at], .headers .cell[data-key]");
  const doubled = event.detail > 1 && target.closest(".row[data-at]") !== null;
  if ((event.shiftKey || doubled) && selects && !target.closest("button, input, select, .grip")) {
    event.preventDefault();
  }
});
mapRail.addEventListener("pointermove", (event) => pointAt(event));
mapRail.addEventListener("pointerleave", () => unpoint());
/**
 * Where the differences in the band under the pointer are, said beside the rail.
 *
 * Drawn here rather than left to a `title`, because the band the pointer is on
 * changes without the pointer leaving the rail, and a native tooltip does not
 * follow a title that changes under it.
 */
const mapTip = element("div", "maptip");
mapTip.hidden = true;
/**
 * What a comparison with no differences says where its rows would be (`sameness`),
 * while the lens is hiding the unchanged rows — which is every row.
 */
const samePanel = element("div", "samepanel");
/**
 * What the Rows page says where a filter left no row: the [[no-match card]].
 * In the middle, so it goes with the Rows page, and before the grid in it, so
 * Tab comes to its button after the bar and before the grid.
 */
const noMatchPanel = element("div", "samepanel nomatchpanel");
/** The filter and the lines of the card on screen, so a repaint keeps its button and the focus. */
let noMatchKey: string | undefined;
/**
 * The middle of the tab: the grid, and the map down its edge.
 *
 * The row between the chrome above and the rails below, and the one thing both
 * the grid and the rail are as tall as — which is why it is what the map's
 * height is measured from. The rail is hidden on a comparison with nothing to
 * map, and a hidden element has no height to ask a question with.
 */
const middle = element("div", "middle");

/**
 * The header's glyphs, as 16-unit paths drawn in the text's own colour: outlines,
 * and a codicon's filled path where it is marked `filled`. Each fills the square
 * from about 1.5 to 14.5, so on the roles row they are as tall and as wide.
 * Defined before the panes are built, since a pane's browse button draws one.
 */
const ICONS = {
  pin: '<path d="M4 1.5h8M5.5 1.5v4.2L1.5 8.5h13L10.5 5.7V1.5M8 8.5v6"/>',
  // Codicon's `key`, filled: the outline drawn here before read as a filter funnel.
  key: '<path class="filled" d="M12 5C12 5.552 11.552 6 11 6C10.448 6 10 5.552 10 5C10 4.448 10.448 4 11 4C11.552 4 12 4.448 12 5ZM15 5.5C15 7.981 12.981 10 10.5 10H9.186L8.389 10.775C8.349 10.814 8.302 10.846 8.251 10.87L8.072 10.953C8.006 10.983 7.934 10.999 7.861 10.999H7V12.292C7 12.425 6.947 12.552 6.854 12.646L6.647 12.853C6.553 12.947 6.426 12.999 6.293 12.999H5V14.292C5 14.424 4.947 14.551 4.854 14.645L4.648 14.852C4.554 14.946 4.426 14.999 4.294 14.999H2C1.448 14.997 1 14.548 1 13.998V12.405C1 12.142 1.106 11.884 1.293 11.698L6.19 6.801C6.064 6.381 6 5.945 6 5.5C6 3.019 8.019 1 10.5 1C12.981 1 15 3.019 15 5.5ZM14 5.5C14 3.57 12.43 2 10.5 2C8.57 2 7 3.57 7 5.5C7 5.933 7.078 6.355 7.231 6.755C7.301 6.94 7.257 7.148 7.118 7.288L2 12.406V13.999H4V12.5C4 12.224 4.224 12 4.5 12H6V10.5C6 10.224 6.224 10 6.5 10H7.752L8.634 9.142C8.728 9.051 8.853 9 8.983 9H10.501C12.431 9 14.001 7.43 14.001 5.5H14Z"/>',
  skip: '<circle cx="8" cy="8" r="6.5"/><path d="M3.4 12.6l9.2-9.2"/>',
  // Codicon's `kebab-vertical`, filled: the ⋮ that opens a column's menu. Vertical, so it does not read as an ellipsis on the type.
  more: '<path class="filled" d="M9 3a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm0 5a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm0 5a1 1 0 1 1-2 0 1 1 0 0 1 2 0z"/>',
  ascending: '<path d="M8 14.5V1.5M1.5 8l6.5-6.5 6.5 6.5"/>',
  descending: '<path d="M8 1.5v13M1.5 8l6.5 6.5 6.5-6.5"/>',
  // A side's browse button, beside its path.
  folder: '<path d="M1.5 3h4.5l1.5 1.5h7v8.5h-13z"/>',
  // *Swap Sides*, on the divider between the two paths: one arrow to each side.
  swap: '<path d="M2 5.5h11.5M11 3l2.5 2.5L11 8M14 10.5H2.5M5 8l-2.5 2.5L5 13"/>',
  // Codicon's `eye-closed`, filled: Hide, in a column's ⋮ menu.
  "eye-closed":
    '<path class="filled" d="M10.1196 10.8267L14.1464 14.8536C14.3417 15.0488 14.6583 15.0488 14.8536 14.8536C15.0488 14.6583 15.0488 14.3417 14.8536 14.1464L1.85355 1.14645C1.65829 0.951184 1.34171 0.951184 1.14645 1.14645C0.951184 1.34171 0.951184 1.65829 1.14645 1.85355L4.37624 5.08334C3.90117 5.4183 3.5126 5.80026 3.19877 6.18295C2.75443 6.72477 2.46154 7.26493 2.27931 7.66977C2.18795 7.87274 2.12369 8.04329 2.08166 8.1653C2.06063 8.22636 2.03453 8.31047 2.03453 8.31047L2.01687 8.37186C2.01687 8.37186 1.94098 8.86907 2.37202 8.9833C2.63879 9.05404 2.91251 8.8948 2.98346 8.62815L2.98444 8.62471L2.99179 8.5997C2.9989 8.57616 3.01051 8.53927 3.02715 8.49095C3.06047 8.39421 3.11375 8.25227 3.19119 8.08023C3.34655 7.73507 3.59627 7.27523 3.97201 6.81706C4.26363 6.46146 4.63213 6.10494 5.09595 5.80306L6.67356 7.38067C5.9688 7.82277 5.50024 8.60667 5.50024 9.5C5.50024 10.8807 6.61953 12 8.00024 12C8.89358 12 9.67747 11.5314 10.1196 10.8267ZM9.3807 10.0878C9.15205 10.6241 8.62005 11 8.00024 11C7.17182 11 6.50024 10.3284 6.50024 9.5C6.50024 8.88019 6.87616 8.34819 7.41244 8.11955L9.3807 10.0878ZM6.31962 4.19853L7.174 5.05291C7.43366 5.01852 7.70875 5 8.00017 5C10.0445 5 11.2857 5.9115 12.0283 6.81706C12.4041 7.27523 12.6538 7.73507 12.8091 8.08023C12.8866 8.25227 12.9399 8.39421 12.9732 8.49095C12.9898 8.53927 13.0014 8.57616 13.0085 8.5997L13.0159 8.62471L13.0169 8.62815L13.0172 8.62937C13.0885 8.89555 13.3618 9.05397 13.6283 8.9833C13.8952 8.91253 14.0542 8.63878 13.9835 8.37186L13.9832 8.37069L13.9827 8.36916L13.9816 8.365L13.9781 8.35236C13.9752 8.34204 13.9711 8.328 13.9658 8.31047C13.9552 8.27541 13.9397 8.22636 13.9187 8.1653C13.8766 8.04329 13.8124 7.87274 13.721 7.66977C13.5388 7.26493 13.2459 6.72477 12.8016 6.18295C11.904 5.0885 10.3952 4 8.00017 4C7.38264 4 6.82403 4.07236 6.31962 4.19853Z"/>',
  // Codicon's `graph`, filled: Stats, in a viewer column's ⋮ menu.
  graph:
    '<path class="filled" fill-rule="evenodd" d="M12.25 15L13.75 15C14.439 15 15 14.439 15 13.75L15 2.25C15 1.561 14.439 1 13.75 1L12.25 1C11.561 1 11 1.561 11 2.25L11 13.75C11 14.439 11.561 15 12.25 15ZM12 2.25C12 2.112 12.112 2 12.25 2L13.75 2C13.888 2 14 2.112 14 2.25L14 13.75C14 13.888 13.888 14 13.75 14L12.25 14C12.112 14 12 13.888 12 13.75L12 2.25ZM8.75 15L7.25 15C6.561 15 6 14.439 6 13.75L6 6.25C6 5.561 6.561 5 7.25 5L8.75 5C9.439 5 10 5.561 10 6.25L10 13.75C10 14.439 9.439 15 8.75 15ZM7.25 6C7.112 6 7 6.112 7 6.25L7 13.75C7 13.888 7.112 14 7.25 14L8.75 14C8.888 14 9 13.888 9 13.75L9 6.25C9 6.112 8.888 6 8.75 6L7.25 6ZM3.75 15L2.25 15C1.561 15 1 14.439 1 13.75L1 8.25C1 7.561 1.561 7 2.25 7L3.75 7C4.439 7 5 7.561 5 8.25L5 13.75C5 14.439 4.439 15 3.75 15ZM2.25 8C2.112 8 2 8.112 2 8.25L2 13.75C2 13.888 2.112 14 2.25 14L3.75 14C3.888 14 4 13.888 4 13.75L4 8.25C4 8.112 3.888 8 3.75 8L2.25 8Z"/>',
};

type Icon = keyof typeof ICONS;

/**
 * What a path field with the focus says Enter and Esc do. Declared before
 * `panes`, as building them says it.
 */
const PATH_HINT = pathWords("left", shape.viewer).hint;

/** The panes, in the order they are drawn across the tab: one per side the grid draws. */
const panes = shape.panes.map((side) => buildPane(side));
head.append(
  ...across(
    panes.map((pane) => pane.head.box),
    divider,
  ),
);
/**
 * The [[column pointer]]s, in the grid's part of the [[pane divider]]
 * (ADR-0100): one box per changed row, with a left lane and a right lane, so
 * no pointer is drawn over the data. They say again what the cursor says of a
 * row's columns, and are for the mouse only: not a Tab stop, and not read
 * (ADR-0096). Only in a tab with a divider: a viewer has none.
 */
const pointerLayer = dividers(shape) > 0 ? element("div", "colpointers") : undefined;
pointerLayer?.setAttribute("aria-hidden", "true");
body.append(
  ...across(
    panes.map((pane) => pane.body.box),
    () => {
      const held = divider();
      if (pointerLayer) {
        held.append(pointerLayer);
      }
      return held;
    },
  ),
  overlay,
);
rails.append(
  ...across(
    panes.map((pane) => pane.railBox),
    divider,
  ),
);
/**
 * *Swap Sides* (ADR-0067), on the divider between the two paths (ADR-0070):
 * the button sits between the two things it exchanges. Off while the host says
 * the tab cannot exchange, which it says with `exchangeable`.
 */
const swapSides = document.createElement("button");
swapSides.type = "button";
swapSides.className = "swapsides";
swapSides.append(outline(ICONS.swap, "icon"));
swapSides.title = SWAP_SIDES;
swapSides.setAttribute("aria-label", SWAP_SIDES);
swapSides.disabled = true;
swapSides.addEventListener("click", () => {
  host.postMessage({ type: "exchange" });
  // The host may refuse it with nothing the tab sees, so the tab asks once.
  orphan.probe();
});
// A press is not the start of a drag of the divider it stands on, nor a
// double click that puts the split back to even.
swapSides.addEventListener("pointerdown", (event) => event.stopPropagation());
swapSides.addEventListener("dblclick", (event) => event.stopPropagation());

// The divider runs on through the path row and the foot, so the two paths read
// as two panes' names and each browse button stands on its own side of it. In
// the path row it is *Swap Sides*, which does not drag or reset the split.
paths.append(
  ...across(
    panes.map((pane) => pane.path),
    () => {
      const held = element("div", "divider seam");
      held.dataset.testid = "pane-divider";
      held.append(swapSides);
      return held;
    },
  ),
);
optionsPanel.append(
  ...across(
    panes.map((pane) => pane.read),
    () => divider("read-as-divider"),
  ),
);
foot.append(
  ...across(
    panes.map((pane) => pane.foot),
    divider,
  ),
);
sheet.append(head, body);
scroll.append(sheet);
middle.append(scroll, ...(has(shape, "map") ? [mapRail] : []));
// A grid of two panes draws none of itself until the comparison has opened: an
// empty grid's dividers would stand across the ghost, and a failure has no grid
// under it. Set here, before the first paint, so they never flash.
app.classList.toggle("waiting", dividers(shape) > 0);
app.append(
  bar,
  ...(shape.viewer || has(shape, "profile") ? [optionsPanel] : []),
  ...(has(shape, "profile") ? [stage] : []),
  banner,
  paths,
  middle,
  columnsView.page,
  rails,
  foot,
  ...(has(shape, "map") ? [mapTip] : []),
);
// An open list of recent paths is fixed where its field's row was drawn. The
// row moves without a resize of its field when a part above it, such as the
// banner, grows or shrinks, so the list moves with each of them.
const abovePaths = new ResizeObserver(() => panes.forEach(placeRecent));
const tabParts = Array.from(app.children);
for (const part of tabParts.slice(tabParts.indexOf(bar), tabParts.indexOf(paths) + 1)) {
  abovePaths.observe(part);
}

/** The row elements currently drawn, by the row they are drawn at. */
const drawn = new Map<number, Drawn>();
/** One row as elements: one per pane, or the one marker that spans both panes. */
type Drawn = {
  parts: HTMLElement[];
  pending: boolean;
  /** The row each pane's grid takes in, by the pane's place in `panes` (`ownRows`). */
  rows: HTMLElement[];
  /**
   * A changed row as painted, and its [[column pointer]]s' box in the
   * divider with its two lanes, made the first time one is needed and hidden
   * while it names nothing.
   */
  pointed?: { painted: PaintedRow; lanes?: PointerLanes };
  /**
   * A row with a void cell as painted, and each pane's cells in paint order,
   * which the outline round the hatching is drawn on (`outlineRow`). Absent on a
   * row with no void cell, which is not void to the rows next to it.
   */
  hatched?: { painted: PaintedRow; cells: Record<PaneSide, HTMLElement[]> };
};
let painting = false;
/**
 * How far past the scroller the rows have been carried, in pixels: nought
 * unless the comparison is taller than the browser will lay out (`tall.ts`).
 */
let lift = 0;
/** What the last wheel or page fell short by in the rows' pixels, which the next one makes up. */
let owed = 0;
/**
 * Which lens change is the current one.
 *
 * A change is two round trips to the engine, and the user can toggle again
 * inside them. The one that started last is the one the user asked for, so an
 * older one abandons rather than scrolling the grid to a position it worked out
 * under a lens nobody is looking at any more.
 */
let relensing = 0;
/**
 * The last row the user was known to be on, in the full alignment.
 *
 * Where the toggle reads its anchor from when the row at the top of the
 * viewport is still a placeholder: falling back to zero would scroll them to
 * the top of the comparison, which is the jump the whole round trip exists to
 * avoid (ADR-0012).
 */
let anchor = 0;
/**
 * Where the user was before the sort on screen, in the full alignment, for
 * clearing it to go back to (`sortLanding`). Nothing while nothing is sorted,
 * and dropped with `anchor` when the rows are read afresh.
 */
let beforeSort: number | undefined;
/**
 * The difference the cursor is on, as a [[position]] in the lens on screen.
 *
 * A position means a different row under each lens (ADR-0012), so a lens change
 * drops it and the next press starts from what the user is looking at — which
 * is where the toggle just put them.
 */
let cursor: number | undefined;
/**
 * The step of the cursor a screen reader is still to be told of: the position
 * it went to, under the lens it was found in. Said when the engine's tally at
 * the cursor comes back, which is the step's place among the differences.
 */
let toSay: { position: number; relensing: number } | undefined;
/** Where the keyboard focus goes when the tab takes it. */
const tabFocus = new TabFocus(() => panes.map((pane) => pane.head.box), keyboardFocus);

/**
 * The row the user last went to on purpose, which the map's box is drawn over
 * while it is on screen (`viewportBoxFor`): an alignment index for a click on
 * the map, `"cursor"` for a step of the [[difference cursor]], and nothing
 * until they have done either. A scroll leaves it alone: once the row is off
 * screen the box falls back to following the scroll by itself.
 */
let wentTo: number | "cursor" | undefined;
/**
 * The row the last click on the map went to, in the full alignment, for the
 * mark drawn beside it. Unlike `wentTo`, a step of the cursor does not move it:
 * it is where the user last clicked the rail, and stays there until they click
 * it again or the alignment under it changes.
 */
let mapClicked: number | undefined;
/**
 * A difference the panes have still to be scrolled sideways to.
 *
 * The vertical jump does not wait for the engine, so the row the cursor landed
 * on is usually a placeholder at the moment it lands and there is nothing yet
 * to say which column differs. The reveal is held until its window arrives,
 * which is the same frame the row itself stops being blank.
 */
let revealing: number | undefined;
/**
 * The cursor moves asked for so far, one after another.
 *
 * Each move seeks from where the one before it landed, so holding the key down
 * walks the differences rather than asking the same question repeatedly from
 * the same place and arriving one difference along.
 */
let moving: Promise<void> = Promise.resolve();
/**
 * Which ways the arrows find a difference, as the last tally said. Unset until
 * a tally has answered.
 */
let lit: Ways | undefined;
/** Which ways the host was last told the arrows go (`lightArrows`). */
let told: Ways | undefined;
/**
 * The tally last asked for. A paint that leaves the same row at the top and the
 * cursor where it was asks nothing, which is most of the paints of a scroll.
 */
let tallying: { lens: Lens; relensing: number; position: number; onCursor: boolean } | undefined;
/**
 * The steps asked for through the [[filter match]]es so far, one after
 * another, as the cursor's moves are (`moving`): each starts from the active
 * cell the one before it made.
 */
let matchStepQueue: Promise<void> = Promise.resolve();
/** Which ways the chevrons find a match, as the last answer said. Unset until one has, and on a new lens. */
let matchWays: Ways | undefined;
/**
 * The stop a step went to, under the lens it was found in, that is to become
 * the active cell on the paint that draws its row (`landMatch`): a stop far
 * down has no row to select until its window lands.
 */
let matchLanding: { stop: Stop; relensing: number } | undefined;
/** Where the chevrons last asked both ways from (`tallyMatches`): a paint that changes none of it asks nothing. */
let matchWaysAsked:
  | { relensing: number; order: Column[]; active: ActiveCell | undefined; total: number }
  | undefined;
/** The wait for the active cell to settle before the chevrons ask again. */
let matchSettle: ReturnType<typeof setTimeout> | undefined;
/**
 * The way to the previous and the next difference, at the end of the status
 * switch's frame (`statusSwitch`), so the user finds the keys where they read
 * the counts. A press goes the way the key goes (`move`), and each card says
 * that key. The previous arrow stands before the next one, side by side, with
 * nothing between them and nothing that changes width, so the next arrow does
 * not move under a pointer that presses it again and again (ADR-0069,
 * ADR-0094). Built once. Each arrow is off until the first tally answers, as
 * the keys are, and then off where the tally says that way goes nowhere. They
 * are the cursor's only arrows: the editor title bar has none (ADR-0069).
 */
const stepArrows = { previous: stepArrow("previous"), next: stepArrow("next") };
const stepper = element("div", "stepper");
stepper.setAttribute("role", "group");
stepper.setAttribute("aria-label", "Step through differences");
stepper.append(stepArrows.previous, stepArrows.next);
/** How many of the Columns page's columns differ, as the page last drew them. */
let differing: Differing = { differ: 0, of: 0 };
/**
 * What the bar says on the Columns page of a comparison: *N of M columns
 * differ* (ADR-0109). It stands in the free room after the filter box and
 * takes no room of its own (`.differslot`, `placeCount`), so nothing in the
 * bar moves when the page changes. It hides where that room is too small.
 */
const differCount = text("span", "differcount", "");
const differSlot = element("span", "differslot");
differSlot.append(differCount);
/**
 * How far sideways the comparison is pushed, in pixels, for both panes at once.
 *
 * The one place it is held. A pane's rail shows this clamped to that side's own
 * travel, and a side pinned at its end is a rail whose `scrollLeft` is less
 * than this — which is why the offset cannot be read back off the rails: the
 * pinned one would answer with its end and drag the other side back with it.
 */
let offset = 0;
/**
 * The width the panes were last slid against.
 *
 * How much room a side has to give is its columns less what its pane shows at
 * once, so it changes when the window does and at no other time.
 */
let laidOut = 0;
/**
 * Where the [[pane divider]] is: the share of the room the left pane takes.
 *
 * A fraction rather than a width, so resizing the window keeps the split the
 * user dragged to instead of the pixels it happened to be at. The host
 * remembers it between comparisons, because the webview does not survive its
 * tab being hidden.
 */
let split = EVEN;
/**
 * The [[difference map]] on the rail, and the number of bands it was drawn for.
 *
 * The map is over the full alignment, so a [[lens]] toggle leaves both alone: a
 * lens can never move a row, and the rail is in the coordinates rows do not
 * move in. What does invalidate it is a new alignment — which arrives as a
 * comparison opening — and a window that has changed height, which is a
 * different number of bands to ask for.
 */
let differenceMap: DifferenceMap | undefined;
let bandsAsked = 0;
/** The height the bands were laid out at, so a resize redraws them. */
let mapHeight = 0;
/** The band elements drawn on the rail, by bucket, so the one pointed at can be lit. */
const mapDrawn = new Map<number, HTMLElement>();
/** The bucket the pointer is on, if it is on one. */
let pointed: number | undefined;
/**
 * Which request for a map is the current one.
 *
 * A drag of the window edge asks for a map on every frame it changes height,
 * and they need not come back in order. The one asked for last is the one the
 * rail is the right size for.
 */
let mapRequest = 0;

scroll.addEventListener("scroll", () => schedule());
// Not passive: a sideways wheel over the grid is the panes' scroll, and the
// browser would otherwise spend its downward half scrolling the grid down.
scroll.addEventListener("wheel", (event) => wheeled(event), { passive: false });
window.addEventListener("resize", () => schedule());
// The Rows page applies the split again in `paint`, the Columns page here.
window.addEventListener("resize", () => {
  if (page === "columns") {
    applySplit();
  }
});
window.addEventListener("message", (event: MessageEvent<ToView>) => {
  receive(event.data);
  orphan.check();
});
document.addEventListener("keydown", (event) => keyed(event));
escStopsWaits(() => [...barHovers, ...keptHovers]);
document.addEventListener("copy", (event) => copied(event));
document.addEventListener("pointerdown", (event) => {
  // Not on a ⋮, whose own click closes the menu or moves it.
  const target = event.target as Element;
  if (columnMenu && !columnMenu.contains(target) && !target.closest?.(".more")) {
    closeColumnMenu();
  }
  // Not on the ▾, whose own click closes the menu.
  if (kindsMenu && !kindsMenu.contains(target) && !target.closest?.(".kindsbutton")) {
    closeKindsMenu();
  }
  if (peek && !peek.box.contains(target)) {
    closePeek(false);
  }
  // Not on the button that opened it, whose own click closes it.
  if (goPanel && !goPanel.contains(target) && !target.closest?.(".goto")) {
    closeGoTo();
  }
});
// A menu placed against a header is in the wrong place once anything scrolls.
document.addEventListener(
  "scroll",
  (event) => {
    closeColumnMenu();
    // Kept on its cell as the grid scrolls under it, and not moved by its own scroll.
    if (peek && selection.active && !peek.box.contains(event.target as Node)) {
      placePeek(selection.active);
    }
  },
  true,
);
window.addEventListener("resize", () => {
  closeColumnMenu();
  closeKindsMenu();
  closeGoTo();
});
window.addEventListener("blur", () => {
  closeColumnMenu();
  closeKindsMenu();
});
host.postMessage({ type: "ready" });

/** One pane, built and wired to its own rail. */
function buildPane(where: PaneSide): Pane {
  const spacer = element("div", "spacer");
  const rail = element("div", `rail ${where}`);
  rail.append(spacer);
  // A scroll box is a Tab stop of itself; this one is not (ADR-0089). The
  // pointer still drags it, and Left and Right in the grid scroll sideways.
  rail.tabIndex = -1;
  const railPins = element("div", "railpins");
  railPins.hidden = true;
  const railNumbers = element("div", "railnumbers");
  railNumbers.hidden = !shape.numbered;
  const railBox = element("div", "railbox");
  railBox.append(railNumbers, railPins, rail);
  // The stripes say again what the row's status says, so a screen reader is
  // not told it twice.
  const stripes = element("div", "stripes");
  stripes.setAttribute("aria-hidden", "true");
  const pane: Pane = {
    side: where,
    head: buildRun(where),
    body: buildRun(where),
    railBox,
    path: element("div", "pathbox"),
    sheet: element("span", "pathsheet"),
    read: element("div", "readbox"),
    ...pathField(where),
    pointing: "rest",
    recent: NO_RECENT,
    foot: element("div", "footbox"),
    footEnd: element("div", "footend"),
    footShape: { rows: 0, columns: 0, bytes: null },
    railNumbers,
    railPins,
    rail,
    spacer,
    stripes,
  };
  pane.body.box.append(stripes);
  wirePathField(pane);
  // Each pane is a grid of its own file (spoken.ts). The header and the rows
  // are two boxes, because the header stays put while the rows scroll under
  // it, so the header's box is the grid and takes the rows' box in as its own.
  pane.body.box.id = `rows-${where}`;
  pane.body.box.setAttribute("role", "rowgroup");
  pane.head.box.setAttribute("role", "grid");
  pane.head.box.setAttribute("aria-owns", pane.body.box.id);
  // One Tab stop for the whole pane. The cells take no focus: the grid points
  // at the active one (`pointAtActive`), so no focus moves as the window draws
  // and drops rows.
  pane.head.box.tabIndex = 0;
  pane.head.box.addEventListener("focus", () => enteredGrid(pane));
  pane.head.box.addEventListener("blur", () => ringGrid(pane, false));
  rail.addEventListener("scroll", () => railed(pane));
  // The foot gives way again as the window or the pane divider resizes it.
  new ResizeObserver(() => fitFoot(pane)).observe(pane.foot);
  const footHover = hoverCard(pane.footEnd, {
    show: () => {
      const { rows, columns, bytes } = pane.footShape;
      // A figure has its own card (`paintFigures`), so this one stays closed over it.
      if (pane.footEnd.querySelector(".footfigure:hover")) {
        return false;
      }
      delete barCard.dataset.step;
      showBarCard(footCard(rows, columns, bytes, figured[pane.side]), pane.footEnd);
      return true;
    },
    hide: hideBarCard,
  });
  footHovers.set(pane.footEnd, footHover);
  return pane;
}

/**
 * A side's path field, its browse button and the note under them, each
 * labelled with the side for a screen reader and the field tied to the note
 * as its error.
 */
function pathField(
  where: PaneSide,
): Pick<
  Pane,
  "field" | "fieldNote" | "browse" | "fieldShown" | "fieldHint" | "fieldRow" | "recentBox"
> {
  const field = document.createElement("input");
  field.type = "text";
  field.className = "pathfield";
  field.spellcheck = false;
  field.autocomplete = "off";
  const words = pathWords(where, shape.viewer);
  field.setAttribute("aria-label", words.label);
  // An ARIA 1.2 combobox over its recent paths; the focus stays in the field.
  const recentBox = element("div", "recentpaths");
  recentBox.id = `recent-${where}`;
  recentBox.setAttribute("role", "listbox");
  recentBox.hidden = true;
  // A click on an entry picks it and keeps the focus in the field, which a blur would close.
  recentBox.addEventListener("mousedown", (event) => event.preventDefault());
  document.body.append(recentBox);
  field.setAttribute("role", "combobox");
  field.setAttribute("aria-controls", recentBox.id);
  field.setAttribute("aria-expanded", "false");
  // Seen only in a new comparison's or a new viewer's empty pane: a field is never empty at rest otherwise.
  field.placeholder = words.placeholder;
  const fieldNote = element("div", "pathnote");
  fieldNote.id = `pathnote-${where}`;
  fieldNote.setAttribute("aria-live", "assertive");
  fieldNote.setAttribute("aria-atomic", "true");
  field.setAttribute("aria-errormessage", fieldNote.id);
  // The host's dialog, which answers with `picked`; before the field in the
  // Tab order, so a swap needs no mouse either way.
  const browse = document.createElement("button");
  browse.type = "button";
  browse.className = "pathbrowse";
  browse.append(outline(ICONS.folder, "icon"));
  browse.title = words.browse;
  browse.setAttribute("aria-label", browse.title);
  browse.addEventListener("click", () => host.postMessage({ type: "browse", side: where }));
  // The field says its path to a screen reader; this only draws it.
  const fieldShown = element("span", "pathshown");
  fieldShown.setAttribute("aria-hidden", "true");
  // Said as the field's description, so only drawn.
  const fieldHint = text("span", "pathhint", PATH_HINT);
  fieldHint.id = `pathhint-${where}`;
  fieldHint.setAttribute("aria-hidden", "true");
  const slot = element("span", "pathslot");
  slot.append(field, fieldShown, fieldHint);
  const fieldRow = element("div", "pathrow");
  fieldRow.append(browse, slot);
  return { field, fieldNote, browse, fieldShown, fieldHint, fieldRow, recentBox };
}

/**
 * A side's [[recent path]]s under its field, as `pane.recent` says, for the
 * viewer and each comparison side alike (ADR-0083): each entry its file's name
 * in full ink and its folder muted, as Quick Open draws one, a long folder cut
 * from its start so the name stays whole, the highlight told
 * to a screen reader as the field's active descendant. Drawn over the grid, as
 * wide as the field's row, since the path row clips what it holds.
 */
function drawRecent(pane: Pane): void {
  const { field, recentBox, recent } = pane;
  field.setAttribute("aria-expanded", String(recent.open));
  recentBox.hidden = !recent.open;
  if (!recent.open) {
    field.removeAttribute("aria-activedescendant");
    return recentBox.replaceChildren();
  }
  recentBox.setAttribute("aria-label", recentPathsLabel(recent.paths.length));
  recentBox.replaceChildren(
    ...recent.paths.map((entry, at) => {
      const { folder, name } = recentMarked(entry, recent.typed);
      const option = element("div", "recentpath");
      option.id = `${recentBox.id}-${at}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(at === recent.lit));
      option.title = entry.path;
      // The typed text marked where it is in the path as shown.
      const span = (className: string, parts: readonly Part[]): HTMLElement => {
        const box = element("span", className);
        box.append(...markedParts(parts));
        return box;
      };
      option.append(span("recentname", name));
      if (folder.length > 0) {
        // Marked left-to-right at both ends, as `drawPath` marks a path, so
        // the right-to-left box that cuts a long folder from its start leaves
        // its last `/` where it was written.
        const into = span("recentfolder", folder);
        into.prepend("\u200e");
        into.append("\u200e");
        option.append(into);
      }
      // The ×, drawn on the hovered entry, removes it and reads no file. It is
      // for the mouse: hidden from a screen reader, which has Shift+Delete, so
      // the entry's name stays its path.
      const remove = text("span", "recentremove", "×");
      remove.setAttribute("aria-hidden", "true");
      remove.title = recentRemoveLabel(pathParts(entry.shown).name);
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        forgetRecent(pane, recentRemoved(pane.recent, at), entry.path);
      });
      option.append(remove);
      option.addEventListener("click", () => pickRecent(pane, entry.path));
      return option;
    }),
  );
  if (recent.lit === undefined) {
    field.removeAttribute("aria-activedescendant");
  } else {
    field.setAttribute("aria-activedescendant", `${recentBox.id}-${recent.lit}`);
  }
  placeRecent(pane);
}

/** Put a side's open list of recent paths under its field's row, as wide as the row. */
function placeRecent(pane: Pane): void {
  if (!pane.recent.open) {
    return;
  }
  const row = pane.fieldRow.getBoundingClientRect();
  pane.recentBox.style.left = `${row.left}px`;
  pane.recentBox.style.top = `${row.bottom}px`;
  pane.recentBox.style.width = `${row.width}px`;
}

/** A side's list of recent paths set to `list`, and drawn. */
function setRecent(pane: Pane, list: RecentList): void {
  pane.recent = list;
  drawRecent(pane);
}

/**
 * A recent path removed by the user: the list is `list` now, and the host
 * forgets `path`, so no field offers it again until that file is read again.
 */
function forgetRecent(pane: Pane, list: RecentList, path: string): void {
  setRecent(pane, list);
  host.postMessage({ type: "forget", path });
}

/** A recent path picked: in the field, and pointed at as a typed path is. */
function pickRecent(pane: Pane, path: string): void {
  pane.field.value = path;
  sendPath(pane);
}

/**
 * The host has sent the [[recent path]]s a side's field offers: open under it,
 * if there is one, while the field still has the focus and no read it asked
 * for is in progress. Narrowed by what the user typed while the ask was out.
 */
function recentRecalled(recalled: Extract<ToView, { type: "recalled" }>): void {
  const pane = panes.find((one) => one.side === recalled.side);
  if (pane === undefined || document.activeElement !== pane.field || pane.pointing === "sent") {
    return;
  }
  setRecent(pane, recentAnswered(pane.recent, recalled.paths));
}

/**
 * What a path field does: the whole path to edit from once it has the focus,
 * Enter to point the side at what it says (ADR-0055), Esc or leaving it to put
 * the path in force back. A refused path stays for the user to correct.
 */
function wirePathField(pane: Pane): void {
  const { field } = pane;
  field.addEventListener("focus", () => {
    if (pane.pointing === "rest") {
      editPath(pane);
      field.select();
    }
    // Measured against the whole path, and a refused path given the focus back too.
    paintHint(pane);
    if (pane.pointing !== "sent") {
      // What is typed from now on narrows the answer.
      setRecent(pane, NO_RECENT);
      host.postMessage({ type: "recent", side: pane.side });
    }
  });
  field.addEventListener("blur", () => {
    setRecent(pane, recentClosed(pane.recent));
    if (pane.pointing === "editing") {
      restPathField(pane);
    }
  });
  field.addEventListener("input", () => {
    fitHint(pane);
    setRecent(pane, recentNarrowed(pane.recent, field.value));
    // What was wrong was wrong with the text as it was; it is being fixed.
    if (pane.pointing === "refused") {
      pane.pointing = "editing";
      sayUnderPath(pane, "");
    }
  });
  field.addEventListener("keydown", (event) => {
    if (recentKey(pane, event)) {
      return;
    }
    if (event.key === "Enter" && !(event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      return sendPath(pane);
    }
    if (event.key === "Escape" && pane.pointing !== "sent") {
      // The edit abandoned, and nothing else Esc does in the tab.
      event.preventDefault();
      event.stopPropagation();
      restPathField(pane);
      field.blur();
    }
  });
  // A pane narrowed or widened under the field, by the divider or the window.
  new ResizeObserver(() => {
    fitHint(pane);
    placeRecent(pane);
  }).observe(field);
}

/**
 * A key in a side's path field, as its list of recent paths takes it
 * (`recent-list.ts`): whether the list did all the key does. A key with a
 * modifier is the field's own, except Shift+Delete.
 */
function recentKey(pane: Pane, event: KeyboardEvent): boolean {
  const shifted = event.shiftKey && event.key === "Delete";
  if (event.metaKey || event.ctrlKey || event.altKey || (event.shiftKey && !shifted)) {
    return false;
  }
  const { list, does } = recentKeyed(pane.recent, shifted ? "Shift+Delete" : event.key);
  switch (does.kind) {
    case "forget":
      event.preventDefault();
      event.stopPropagation();
      forgetRecent(pane, list, does.path);
      return true;
    case "moved":
    case "closed":
      // The list's key, and nothing else the field or the tab does with it.
      event.preventDefault();
      event.stopPropagation();
      setRecent(pane, list);
      return true;
    case "pick":
      event.preventDefault();
      pickRecent(pane, does.path);
      return true;
    case "typed":
    case "restore":
    case "none":
      return false;
    default:
      return does satisfies never;
  }
}

/**
 * Whether a side's field says what Enter and Esc do: only once both sides have
 * a file, since until then Enter fills a side and compares nothing. Said as the
 * field's description whether or not there is room to draw it.
 */
function paintHint(pane: Pane): void {
  const chosen = !choosing && paneFoot(pane.side) !== undefined;
  pane.fieldRow.classList.toggle("hinted", chosen);
  if (chosen) {
    pane.field.setAttribute("aria-describedby", pane.fieldHint.id);
  } else {
    pane.field.removeAttribute("aria-describedby");
  }
  fitHint(pane);
}

/**
 * Draw a side's hint only while the field holds text and the hint fits beside
 * it, so it never lies over the path being edited. Measured on the focus, as
 * the text changes and as the field's width does; never while the field is at
 * rest.
 */
function fitHint(pane: Pane): void {
  const { field, fieldHint } = pane;
  if (document.activeElement !== field) {
    return;
  }
  // The field's padding either side (`.pathfield`), and the hint's inset (`.pathhint`).
  const room = field.clientWidth - 12;
  const fits = textWidth(field.value, field) + textWidth(PATH_HINT, fieldHint) <= room;
  pane.fieldRow.classList.toggle("cramped", field.value === "" || !fits);
}

/** One canvas for every `textWidth`, made the first time it is asked for. */
let measuring: CanvasRenderingContext2D | undefined;

/** How wide `said` is in the font `drawn` is styled with, drawn or not. */
function textWidth(said: string, drawn: Element): number {
  const style = getComputedStyle(drawn);
  measuring ??= document.createElement("canvas").getContext("2d")!;
  measuring.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return measuring.measureText(said).width;
}

/**
 * A side's field being typed in, from the whole path, since a name typed over
 * it is found beside this side's file and the row's shorter form is from the
 * workspace's folder.
 */
function editPath(pane: Pane): void {
  pane.pointing = "editing";
  drawResting(pane, undefined);
  pane.field.value = paneFoot(pane.side)?.title ?? "";
  // Set from here, the text fires neither `input` nor a resize.
  fitHint(pane);
}

/** Point a side at what its field says (ADR-0055), unless it is already waiting on the host. */
function sendPath(pane: Pane): void {
  if (pane.pointing === "sent") {
    return;
  }
  pane.pointing = "sent";
  // Not picked from twice while the read is in progress.
  setRecent(pane, recentClosed(pane.recent));
  drawResting(pane, undefined);
  pane.field.setAttribute("aria-busy", "true");
  // A file picked now would be one more path while this one is out.
  pane.browse.disabled = true;
  sayUnderPath(pane, "");
  host.postMessage({ type: "point", side: pane.side, text: pane.field.value });
}

/**
 * A file picked in a side's browse dialog: in the field, as if typed, and
 * pointed at as Enter would, so it is read or refused as a typed path is.
 */
function pathPicked(picked: Extract<ToView, { type: "picked" }>): void {
  const pane = panes.find((one) => one.side === picked.side);
  if (pane === undefined || pane.pointing === "sent") {
    return;
  }
  pane.field.value = picked.path;
  sendPath(pane);
}

/** Put the path in force back in a side's field, and take any refusal away. */
function restPathField(pane: Pane): void {
  pane.pointing = "rest";
  pane.field.removeAttribute("aria-busy");
  pane.browse.disabled = false;
  sayUnderPath(pane, "");
  pane.field.value = restingPath(paneFoot(pane.side));
  drawResting(pane, paneFoot(pane.side));
  // Described before it is next tabbed to.
  paintHint(pane);
}

/**
 * The file a pane's path names: a viewer's, once read, from what it read;
 * otherwise what the host said each side holds, chosen or opened.
 */
function paneFoot(side: PaneSide): FootFile | undefined {
  return (shape.viewer ? viewed?.foot : undefined) ?? feet?.[side];
}

/**
 * Draw the path in force over a side's field while the field is at rest, as
 * `file`; with no file, take the drawing away, as the field is being typed in
 * or is waiting on the host.
 */
function drawResting(pane: Pane, file: FootFile | undefined): void {
  const path = file?.path ?? "";
  // Drawn as a path row that is not a field is, its sheet after it.
  pane.fieldShown.replaceChildren(
    ...(path === "" ? [] : [pathText(path, true)]),
    ...(path === "" || pane.sheet.hidden ? [] : [pane.sheet]),
  );
  // An empty side keeps its placeholder, which nothing is drawn over.
  pane.fieldRow.classList.toggle("resting", path !== "");
}

/**
 * A field's path at rest, as the row names it, marked left-to-right at both
 * ends for `.pathtext`'s reason: the field gives way from its start.
 */
function restingPath(file: FootFile | undefined): string {
  return file?.path ? `\u200e${file.path}\u200e` : "";
}

/** Say why a typed path was refused under its field, or nothing. */
function sayUnderPath(pane: Pane, said: string): void {
  pane.fieldNote.textContent = said;
  pane.field.setAttribute("aria-invalid", String(said !== ""));
}

/**
 * The host has done with a path typed into a side's field: refused, and the
 * text stays beside why; or done, a new pair read or not, and the field is at
 * rest on the path in force, its focus given up.
 */
function pathAnswered(answer: Extract<ToView, { type: "pointed" }>): void {
  const pane = panes.find((one) => one.side === answer.side);
  if (pane === undefined) {
    return;
  }
  pane.field.removeAttribute("aria-busy");
  pane.browse.disabled = false;
  if (answer.refused !== undefined) {
    pane.pointing = "refused";
    sayUnderPath(pane, answer.refused);
    return pane.field.focus({ preventScroll: true });
  }
  // Enter is done with the field as Esc is.
  restPathField(pane);
  pane.field.blur();
}

/** One run: the pinned box, the clipping box, and the track that slides in it. */
function buildRun(where: PaneSide): Run {
  const track = element("div", "track");
  const clip = element("div", "clip");
  clip.append(track);
  const pins = element("div", "pins");
  // Nothing is pinned until the user asks (ADR-0008), so the run starts away.
  pins.hidden = true;
  const numbers = element("div", "numbers");
  numbers.hidden = !shape.numbered;
  const box = element("div", `pane ${where}`);
  box.append(numbers, pins, clip);
  return { box, numbers, pins, clip, track };
}

/**
 * The panes' boxes in a row, with what `between` makes set between each two.
 *
 * Nothing between them when there is one pane: a divider is the split, and one
 * pane has nothing to split.
 */
function across(boxes: HTMLElement[], between: () => HTMLElement): HTMLElement[] {
  return boxes.flatMap((box, index) => (index === 0 ? [box] : [between(), box]));
}

/**
 * The [[pane divider]]: the split itself, and the grip that moves it.
 *
 * Four of them are built — in the header, the grid, the rails and the foot —
 * because the split runs the height of the comparison and the user should be
 * able to grab it anywhere they can see it. A fifth stands in *Read as*, open,
 * under its own `testid` since it is there only while that is. A sixth,
 * `columns-divider`, stands between the Columns page's two sides. All of them
 * move the one split, so they stay in line with each other by having nothing
 * of their own. The path row's part is *Swap Sides* and does not drag
 * (ADR-0070). The grid's part holds the [[column pointer]]s (ADR-0100).
 */
function divider(testid = "pane-divider"): HTMLElement {
  const held = element("div", "divider");
  held.dataset.testid = testid;
  /**
   * Whether each of the last two presses on this divider was on a
   * [[column pointer]]: the two presses of a double click.
   */
  let onPointer: [boolean, boolean] = [false, false];
  held.addEventListener("pointerdown", (event) => {
    onPointer = [onPointer[1], grab(held, event)];
  });
  // Back to even, the way a text diff's separator does. The two panes are
  // otherwise a thing the user can only put back by eye. Not where either
  // press was on a column pointer: a double click there is two clicks on it,
  // and the first can take the pointer away before the second (ADR-0100).
  held.addEventListener("dblclick", () => {
    if (onPointer.some(Boolean)) {
      return;
    }
    setSplit(EVEN);
    remembers();
  });
  return held;
}

/**
 * How far, in pixels and in any direction, a press on the divider moves
 * before it drags the split. A press that moves less is a click: on a
 * [[column pointer]], it goes to the column (ADR-0100).
 */
const DRAG_SLOP = 3;

/**
 * The divider being dragged: both panes resize under the pointer, live, once
 * it has moved `DRAG_SLOP` pixels. A press that moves less is a click. Says
 * whether the press was on a [[column pointer]]'s lane.
 *
 * Nothing is redrawn by a drag: the measured row heights stay put and the panes
 * clip, so the whole of a resize is two flex ratios and the transform `slide`
 * puts back.
 */
function grab(held: HTMLElement, event: PointerEvent): boolean {
  const pressed = (event.target as Element).closest?.(".colpointer .pointerlane");
  let moving = false;
  follow(
    held,
    event,
    (at) => {
      closePointerCard();
      // A press that moved only up or down is not a click, and it does not
      // move the split either: the split moves once the pointer has moved
      // sideways too.
      if (!moving && Math.abs(at - event.clientX) < DRAG_SLOP) {
        return;
      }
      moving = true;
      const asked = splitFrom(
        at,
        splitRow().bounds,
        DIVIDER,
        leastPane(pinnedRun.total + numbersRoom(), COLUMN),
      );
      // Nothing when the window has no room for two panes. The divider cannot
      // move there, and the split the user dragged to in a wider window stays.
      if (asked !== undefined) {
        setSplit(asked);
      }
    },
    (dragged) => {
      if (dragged) {
        remembers();
      } else if (pressed instanceof HTMLElement) {
        pointTo(pressed);
      }
    },
    DRAG_SLOP,
  );
  return pressed instanceof HTMLElement;
}

/**
 * A drag of anything that follows the pointer sideways: the divider, or a
 * column's header edge. With a `slop`, the drag starts only once the pointer
 * has moved that many pixels in any direction; `done` is told whether it did.
 *
 * Once the drag starts, the pointer is captured, so the move and the release
 * arrive here wherever the pointer goes, and the resize cursor stays on for
 * the whole drag rather than reverting the moment the pointer leaves the few
 * pixels it started in. Not before: a press that has not moved is still on
 * what it pressed, which keeps its hover and its own cursor.
 *
 * A move is answered on the next frame rather than on the event, because a
 * trackpad sends them faster than the browser draws and the answer to two moves
 * inside one frame is the second one. The release takes the move waiting on it
 * with it: the browser hands over a batch of moves and the release together and
 * runs the frame after them, so a drop that only removed its listeners would
 * remember the frame before the one the user is looking at.
 */
function follow(
  held: HTMLElement,
  event: PointerEvent,
  moved: (x: number) => void,
  done: (dragged: boolean) => void,
  slop = 0,
): void {
  if (event.button !== 0) {
    return;
  }
  // Otherwise the browser starts selecting the header text the drag runs over.
  event.preventDefault();
  let dragging = false;
  const start = (): void => {
    dragging = true;
    held.setPointerCapture(event.pointerId);
    app.classList.add("dragging");
  };
  /** Where the pointer last was, until what follows it has been put there. */
  let at: number | undefined;
  let framed = false;
  const settle = (): void => {
    if (at !== undefined) {
      const x = at;
      at = undefined;
      moved(x);
    }
  };
  // On the window, so a move or a release before the capture is heard
  // wherever the pointer is. A captured one comes up to it from `held`.
  const drag = (move: PointerEvent): void => {
    if (move.pointerId !== event.pointerId) {
      return;
    }
    if (!dragging) {
      if (Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) < slop) {
        return;
      }
      start();
    }
    at = move.clientX;
    if (framed) {
      return;
    }
    framed = true;
    requestAnimationFrame(() => {
      framed = false;
      settle();
    });
  };
  const drop = (end: PointerEvent): void => {
    if (end.pointerId !== event.pointerId) {
      return;
    }
    window.removeEventListener("pointermove", drag);
    window.removeEventListener("pointerup", drop);
    window.removeEventListener("pointercancel", drop);
    // The capture is lost when the drag ends by any route, this one included,
    // so a drop that has already happened is one this hears about twice.
    held.removeEventListener("lostpointercapture", drop);
    settle();
    app.classList.remove("dragging");
    done(dragging);
  };
  window.addEventListener("pointermove", drag);
  window.addEventListener("pointerup", drop);
  window.addEventListener("pointercancel", drop);
  // A drag can also end without a release — the tab hidden under the pointer,
  // the capture taken away — and a resize cursor left on the whole tab with
  // nothing following it is a comparison that looks broken.
  held.addEventListener("lostpointercapture", drop);
  if (slop === 0) {
    start();
  }
}

/** Tell the host where the divider was left, so the next comparison opens there. */
function remembers(): void {
  host.postMessage({ type: "split", fraction: split });
}

/**
 * The width of the map and the scroll bar at the right of the Rows page. The
 * path row keeps this width empty at its end. The Rows page measures it.
 */
let endWidth = 0;

/**
 * The row the split divides: on the Rows page, the grid's body. On the
 * Columns page of a comparison, the path row less `endWidth`, so the divider
 * there is under *Swap Sides*. `bounds` is its place on screen, for a drag.
 * `room` is its width inside.
 */
function splitRow(): { bounds: { left: number; width: number }; room: number } {
  if (columnsSplit()) {
    const at = paths.getBoundingClientRect();
    return {
      bounds: { left: at.left, width: at.width - endWidth },
      room: paths.clientWidth - endWidth,
    };
  }
  return { bounds: body.getBoundingClientRect(), room: body.clientWidth };
}

/** Whether the split divides the Columns page: a comparison's, with its path row shown. */
function columnsSplit(): boolean {
  return page === "columns" && dividers(shape) > 0 && !paths.hidden;
}

/**
 * Put the divider at a split, and both panes at what that leaves them.
 *
 * The five rows of the comparison — the path row, the header, the grid, the
 * rails and the foot — each divide their own room by the same two ratios, so
 * the divider is one line down the tab without any of them being measured
 * against the others.
 *
 * `slide` follows every time, because how far a side can scroll is its columns
 * less what its pane now shows: widening a pane reveals more columns at the
 * offset already held, and narrowing one past its end pins it there exactly as
 * it pins when it simply has fewer columns.
 */
function setSplit(fraction: number): void {
  split = fraction;
  applySplit();
}

/**
 * The split as the window can actually give it, applied to all five rows, or
 * to the Columns page's two sides.
 *
 * What the user dragged to is held apart from what the window has room for, so
 * a window with no room for two panes splits evenly for as long as it is that
 * narrow and hands the user their own split back when it widens again. What a
 * pane needs rises with the [[pinned column]]s, because the pinned run is drawn
 * whatever the pane's width and the grid behind it is what must not shut.
 */
function applySplit(): void {
  const given = clampSplit(
    split,
    paneRoom(shape, splitRow().room, DIVIDER),
    leastPane(pinnedRun.total + numbersRoom(), COLUMN),
  );
  const parts = shares(shape, given);
  parts.forEach((share, index) => {
    const pane = panes[index]!;
    for (const part of [
      pane.path,
      pane.read,
      pane.head.box,
      pane.body.box,
      pane.railBox,
      pane.foot,
    ]) {
      part.style.flexGrow = String(share);
    }
  });
  // A collapsed run's marker is split like the panes, and there are as many of
  // them as there are runs on screen, so they read the split from here rather
  // than being walked.
  overlay.style.setProperty("--left-share", String(given));
  if (columnsSplit()) {
    // The sides end where the path row's room ends, so the divider is under
    // *Swap Sides*. The path row does not change on this page.
    const end = paths.getBoundingClientRect().right - endWidth;
    columnsView.split(parts, Math.max(columnsView.bounds().right - end, 0));
  }
  if (page !== "rows") {
    // The grid is hidden: it measures as empty, and `slide` would lose its
    // sideways scroll. The Rows page applies the split again when it shows.
    return;
  }
  // The path row and the foot run over and under the map and the scroller's
  // scrollbar as well as the grid, so they give that width up at their end:
  // split without it, each side would start that share of it off the pane, and
  // a path set at the pane's edge would miss it.
  endWidth = middle.clientWidth - scroll.clientWidth;
  const end = `${endWidth}px`;
  paths.style.paddingRight = end;
  optionsPanel.style.paddingRight = end;
  foot.style.paddingRight = end;
  placePaneGhosts();
  slide();
}

/**
 * Hide the [[quiet column]]s, or show them, as `showQuiet` says.
 *
 * Only a change is acted on: the grid is rebuilt when the set of hidden columns
 * moves, and the bar when what it says about them does.
 *
 * `rebuild` is for a change this cannot see: the columns hidden by hand move
 * none of the quiet ones, so a hide or a Show press asks for the rebuild.
 */
function rehide(rebuild = false): void {
  const next = hiding(hideable(), showQuiet);
  const before = quietHidden;
  quietHidden = next;
  // The label, not the reason alone: a pin changes how many columns the button
  // offers to hide while the reason stays the same.
  if (hidingControl(next, hideable().length, hiddenKeys)?.label !== quietSaid) {
    paintBar();
  }
  if (!rebuild && next.hidden.join("\u0000") === before.hidden.join("\u0000")) {
    return;
  }
  reorder();
  buildHead();
  redraw();
}

/**
 * The [[quiet column]]s the grid may hide: all of them, except those the [[filter]]
 * in force names or matched a cell in. The grid shows those while the filter is in force (ADR-0062).
 */
function hideable(): string[] {
  return quietUnder(quiet, lens.filter_tree ?? null, filterHolding);
}

/**
 * A rail has been dragged, so it is the one saying where the comparison is.
 *
 * Either scrollbar drives both panes (ADR-0021), so whichever the user grabbed
 * sets the shared offset and the other side follows. A rail sitting where this
 * offset already puts it is one we moved ourselves, and taking that as a drag
 * would let a pinned side write its own end back over a place the wider side
 * had reached.
 *
 * A pinned rail the user actually drags is a different thing and is obeyed:
 * its thumb is at its own end, so dragging it back can only mean the offset
 * the user is pointing at, and the wider side comes back with them.
 */
function railed(pane: Pane): void {
  if (!movedByUser(pane.rail, offset)) {
    return;
  }
  offset = pane.rail.scrollLeft;
  slide();
}

/**
 * Put both panes at the shared offset, each as far as its own width allows.
 *
 * The side with more columns, or wider ones, keeps going once the other has
 * reached its last column and pinned there. The offset itself is kept inside
 * what the wider side can reach, so a window that has just been made wider
 * cannot leave it stranded past the end of both.
 */
function slide(): void {
  // Both sides measured before either is moved: a read after a write is a
  // layout the browser has to do again, and this runs on every paint.
  const sides = panes.map((pane) => ({
    pane,
    // How far this side has to give: its scrolling columns, less the room
    // they have. The scrolling run and not the whole layout: a [[pinned
    // column]] sits outside the clipping box, so it neither adds travel nor
    // takes any (ADR-0008). The rail answers for both halves of that, because
    // its spacer is the scrolling run's width and the rail is as wide as the
    // clipping box beside it — which is why it is measured rather than
    // multiplied out, and why a [[column width]] the user drags needs no
    // change here.
    travel: travel(pane.rail),
    // Read here with the rest, because what it answers is written below: asking
    // a pane its width after the transforms have gone on would make the browser
    // lay the grid out a second time, on every frame of a sideways scroll.
    width: paneWidth(pane),
    viewport: pane.body.clip.clientWidth,
  }));
  const spreadOut = spread(
    offset,
    sides.map((side) => side.travel),
  );
  offset = spreadOut.offset;
  // Columns hidden behind the row numbers firm up their edge, in both panes at
  // once: they share one offset (ADR-0112).
  scroll.classList.toggle("right", offset > 0);
  // Rails with nothing to scroll are an empty strip under the grid: folded
  // flat rather than hidden, so they still measure the travel that unfolds them.
  rails.classList.toggle(
    "still",
    sides.every((side) => side.travel === 0),
  );
  sides.forEach(({ pane, viewport }, at) => {
    const left = spreadOut.lefts[at]!;
    shownSideways(pane.side, {
      pinned: order.pinned.length,
      offset: left,
      viewport,
      scrolling: scrollingRun,
    });
    const shift = `translateX(${-left}px)`;
    for (const run of [pane.head, pane.body]) {
      run.track.style.transform = shift;
    }
    putAt(pane.rail, left);
  });
  placeEdgeMarks();
  const tightest = Math.min(...sides.map((side) => side.width));
  const room = roomToPin(pinnedRun.total, cheapestPin, tightest, COLUMN);
  app.classList.toggle("nopin", !room);
  // A refusal clears itself the moment the grid has room again — the user
  // widening the window or dragging the divider is them answering it, and a
  // sentence still saying there is no room would be the tab lying.
  if (room && refused) {
    banner.hidden = true;
    refused = false;
  }
}

/**
 * The narrower of the two panes, which is what a pinned run has to fit inside.
 *
 * The pinned run is drawn in both panes, so the tighter of them decides whether
 * another column fits. Asked on a press, where a measurement costs nothing;
 * `slide` answers the same question from the widths it has already read.
 */
function narrowest(): number {
  return Math.min(...panes.map((pane) => paneWidth(pane)));
}

/**
 * Each pane's row-number column as wide as its own file's last row number,
 * worked out once as the file is read so it does not widen under a scroll.
 * Two files of different lengths number to different widths, and a short one
 * does not give up room to the long one's digits.
 */
function numberPanes(rows: Record<PaneSide, number>): void {
  numberedRows = rows;
  for (const pane of panes) {
    const width = `${numbersWidth(rows[pane.side], headerRowRead(pane.side), firstRow)}ch`;
    for (const part of [pane.head.box, pane.body.box, pane.railBox]) {
      part.style.setProperty("--numbers", width);
    }
  }
}

/**
 * The row-number column drawn, or taken away, as `captainGrid.rowNumbers` says, on
 * a grid that numbers its rows at all, and counted from `first`, as
 * `captainGrid.firstRowNumber` says. Nothing is read again: the header and the
 * rows on screen are drawn afresh, and every measure of a pane's room reads
 * the column's width as it now is, so the width it took goes to the columns.
 */
function numberRows(on: boolean, first: FirstRow): void {
  const numbered = named.numbered && on;
  if (numbered === shape.numbered && first === firstRow) {
    return;
  }
  shape = { ...shape, numbered };
  firstRow = first;
  numberPanes(numberedRows);
  for (const pane of panes) {
    for (const part of [pane.head.numbers, pane.body.numbers, pane.railNumbers]) {
      part.hidden = !numbered;
    }
  }
  if (columns.length === 0) {
    return;
  }
  // The Header row field, the tag on Read as and a staged header row say rows
  // by their numbers too.
  paintBar();
  paintOptions();
  paintStage();
  buildHead();
  // Fitted again, since a fit is bounded by the room a pane gives its columns.
  // The quiet columns are not: only the button shows or hides them (ADR-0074).
  fits = fit(columns);
  relayout();
  measure();
  redraw();
}

/**
 * The wider of the panes' row-number columns, which a pane's floor is raised
 * by: the numbers are always on screen, as the pinned run is, so the divider
 * must not narrow a pane to them with no grid beside them. The wider one,
 * because the floor is one for both panes.
 */
function numbersRoom(): number {
  return Math.max(...panes.map((pane) => pane.body.numbers.offsetWidth));
}

/**
 * The room a pane gives its columns: its width, less the row-number column
 * where the grid draws one — which is always on screen, as the pinned run is,
 * and so never room a column can have.
 */
function paneWidth(pane: Pane): number {
  return pane.body.box.clientWidth - pane.body.numbers.offsetWidth;
}

/**
 * A wheel anywhere over the grid: sideways moves both panes, downwards both.
 *
 * Listened for on the whole scroller rather than on each pane, because a wheel
 * means the comparison and not the half of it the pointer happens to be over —
 * and the things drawn across the split, a [[collapsed run]]'s marker and the
 * cursor's outline, sit over a pane without being inside it.
 *
 * Each event moves one axis only, the one it mostly points at (`sideways`), so
 * reading down a column does not drift sideways and reading along a row does
 * not drift down. A downwards one is left to the browser: the scroller clips
 * horizontally, so its sideways half goes nowhere. A sideways one is taken,
 * because the browser would otherwise scroll the grid by its downward half.
 */
function wheeled(event: WheelEvent): void {
  const move = sideways(event);
  if (move === undefined) {
    downwards(event);
    return;
  }
  event.preventDefault();
  offset += move;
  slide();
}

/**
 * A wheel or a page key down a comparison taller than the browser will lay
 * out, moved in the rows' own pixels (`tall.ts`). The browser would move the
 * scroller by that much, which carries the rows further, past ones the user
 * never saw.
 */
function downwards(event: WheelEvent | KeyboardEvent): void {
  const by = nudge(event, stretched().stretch, viewport());
  if (by === undefined) {
    return;
  }
  event.preventDefault();
  // The scroller only lands on whole pixels of its own, each more than one of
  // the rows', so what a small move falls short by is carried to the next
  // one — or the slow end of a trackpad's momentum would never move at all.
  // Aimed within the ends, so that shortfall is only ever the rounding: aimed
  // past one, it would be the overshoot, and at the top of the file every wheel
  // up would be owed back by the wheels down before the grid moved at all.
  const target = stretched().within(viewTop() + by + owed);
  scrollTo(target);
  owed = target - viewTop();
}

function receive(message: ToView): void {
  if (message.type === "pong") {
    return orphan.heard();
  }
  if (asking.answer(message)) {
    return;
  }
  if (message.type === "keep") {
    // Kept here for Reopen, should the tab be orphaned (ADR-0081).
    keep = message;
    // Kept by VS Code past the page, for the tab to open on after a reload (ADR-0063).
    return host.setState(message.kept);
  }
  if (message.type === "focus") {
    return tabFocus.taken();
  }
  if (message.type === "page") {
    return choosePage(message.page === "other" ? otherPage(page) : message.page, "command");
  }
  if (message.type === "cursor") {
    return go(message.direction);
  }
  if (message.type === "stepMatch") {
    return stepMatch(message.direction);
  }
  if (message.type === "engineMemory") {
    return engineMemoryReported(message.bytes);
  }
  if (message.type === "exchangeable") {
    swapSides.disabled = !message.can;
    return;
  }
  if (message.type === "applying") {
    applying = message.active;
    if (message.active) {
      // Stood already by the press, or stood again in a view rebuilt mid-apply.
      ghostApply(message.changes, message.since);
    } else {
      // Settled — landed, failed, or cancelled — so nothing that was sent is
      // on its way any more.
      sent = undefined;
      unghostApply();
    }
    paintStage();
    return paintBar();
  }
  if (message.type === "stage") {
    return staging(message.action);
  }
  if (message.type === "useSelectedRow") {
    return useSelectedRow();
  }
  if (message.type === "gridMenu") {
    return gridMenu(message.item);
  }
  if (message.type === "help") {
    return helpPanel.toggle();
  }
  if (message.type === "helpWidth") {
    helpPanel.wanted = message.width;
    return;
  }
  if (message.type === "saveAs") {
    // Not while a new tab has no file yet, where the bar has no Save as.
    if (!saveAs.isConnected) {
      return;
    }
    saveAsCard.hidden = true;
    return savePanel.show(saveAs);
  }
  if (message.type === "focusFilter") {
    return filterBar.element.hidden ? undefined : filterBar.focus();
  }
  if (message.type === "clearFilter") {
    return filterBar.element.hidden ? undefined : filterBar.clearFilter();
  }
  if (message.type === "goToColumn") {
    return goToCommand();
  }
  if (message.type === "readAs") {
    return readAsCommand();
  }
  if (message.type === "refreshPressed") {
    return refreshCommand();
  }
  if (message.type === "reading") {
    reading = {
      changed: message.changed,
      ended: message.ended,
      ...(message.frame ? { frame: message.frame } : {}),
    };
    // The wait is not ended here. A file written while the read is running
    // arrives as one of these, and releasing the control on it would hand the
    // user a press the host is going to drop — one read at a time is the rule
    // on both sides. What ends the wait is an answer: `opened`, or `failed`.
    return paintBar();
  }
  if (message.type === "loading") {
    // Late news: the host looked at the file's size while the read ran, and
    // the read may have answered first.
    // Sent again by a Retry, which takes the failure it is under away, and
    // at each step it waits on before the read starts.
    clearUnopened();
    if (viewed !== undefined) {
      return;
    }
    if (choosing) {
      // A new viewer's file chosen: from here it opens as any viewer does.
      choosing = false;
      app.classList.toggle("unchosen", choosing);
      paintBar();
    }
    if (ghostGrid === undefined) {
      ghostGrid = ghost(message, () => host.postMessage({ type: "cancelOpen" }), setupPressed);
      middle.append(ghostGrid.element);
    } else {
      ghostGrid.step(message.step);
      ghostGrid.setup(message.setup);
    }
    return;
  }
  if (message.type === "choosing") {
    // A new comparison's grid stands empty under its fields rather than hidden
    // for a ghost that is not coming yet, split by its divider already.
    choosing = true;
    feet = message.feet;
    app.classList.remove("waiting");
    app.classList.toggle("unchosen", choosing);
    setSplit(rememberedSplit(message.split));
    return paintBar();
  }
  if (message.type === "comparing") {
    // Every step the engine reaches, until the comparison opens.
    if (counted !== undefined) {
      return;
    }
    if (choosing) {
      // Both files chosen: from here it opens as any comparison does.
      choosing = false;
      app.classList.toggle("unchosen", choosing);
      app.classList.toggle("waiting", dividers(shape) > 0);
      paintBar();
      // A field with the focus now has Enter comparing.
      panes.forEach(paintHint);
    }
    ghostSplit = message.split;
    if (ghostGrid === undefined) {
      clearUnopened();
      ghostGrid = pairGhost(message, () => host.postMessage({ type: "cancelOpen" }), setupPressed);
      middle.append(ghostGrid.element);
    } else {
      ghostGrid.step(message.step);
      ghostGrid.setup(message.setup);
    }
    return;
  }
  if (message.type === "viewed") {
    unghost();
    clearUnopened();
    return view(message);
  }
  if (message.type === "filter") {
    return filterBar.run(message.text);
  }
  if (message.type === "unopened") {
    unghost();
    clearUnopened();
    unopenedPanel = unopened(
      message.explained,
      (action) => host.postMessage({ type: "remedy", action }),
      dividers(shape) > 0 ? (ghostSplit ?? 0.5) : undefined,
    );
    app.classList.add("unopened");
    middle.append(unopenedPanel);
    return;
  }
  if (message.type === "refresh") {
    viewerRefresh = message.refresh;
    return paintBar();
  }
  if (message.type === "rereading") {
    return waitOnReading(message.source, message.since);
  }
  if (message.type === "turning") {
    const pressed = pressedTurns[message.side];
    if (pressed !== undefined && pressed !== message.sheet) {
      return;
    }
    delete pressedTurns[message.side];
    turning[message.side] = message.sheet;
    busy = true;
    ghostPane(message.side, message.sheet, message.since);
    return paintBar();
  }
  if (message.type === "turned") {
    if (turning[message.side] === message.sheet) {
      delete turning[message.side];
      unghostPane(message.side);
    }
    // A sheet read cancelled for another, or with nothing to read, lands no
    // alignment to give the control back.
    if (!anyTurning()) {
      busy = false;
    }
    paintBar();
    return paintStage();
  }
  if (message.type === "rowNumbers") {
    return numberRows(message.on, message.first);
  }
  if (message.type === "pointed") {
    return pathAnswered(message);
  }
  if (message.type === "picked") {
    return pathPicked(message);
  }
  if (message.type === "recalled") {
    return recentRecalled(message);
  }
  if (message.type === "failed") {
    // The question's promise is rejected already. The banner also shows the failure.
    if (message.id === undefined) {
      // A failure with no id is the engine's rather than one request's, which
      // is the shape a refused read arrives in. The control comes back, and a
      // first read that failed stops pretending to be under way; but not while
      // another pane's sheet still waits its turn under its ghost.
      unghost();
      busy = anyTurning();
      pressedSheet = undefined;
      if (sourceRows !== undefined) {
        // A viewer's bar holds its controls down while it reads, and nothing
        // else will repaint it: the host says nothing more about a failed read.
        paintBar();
        paintOptions();
      }
    }
    if (message.explained) {
      // A read's failure over rows that stay live: said for the user, with its buttons.
      banner.replaceChildren(
        unopened(message.explained, (action) => host.postMessage({ type: "remedy", action })),
      );
      banner.classList.add("carded");
      banner.hidden = false;
      refused = false;
      return;
    }
    say(message.message, false);
    return;
  }
  unghost();
  clearUnopened();
  open(message);
}

/**
 * A comparison has opened: the chrome is what the summary says, and the grid starts.
 *
 * The read a pair opens with and every re-read after it, because a refresh is
 * `open` again on the same process (ADR-0024) and what arrives here is a new
 * [[row alignment]] either way. So everything held about the old one goes: what
 * survives is what is not a statement about the data — the [[lens]] on screen
 * and the split — and what does not survive is said so rather than pretended.
 */
function open(opened: Extract<ToView, { type: "opened" }>): void {
  columnsView.forget();
  /** Whether the user was standing on a difference before this arrived. */
  const standing = cursor !== undefined;
  app.classList.remove("waiting");
  tabFocus.drawn();
  columns = opened.columns;
  if (opened.exchanged) {
    // Swap Sides mirrors each kept pair. Its status switch and quiet columns
    // go back to the whole file, as the lens on screen does below. Its place
    // goes, as the place on screen does (ADR-0067).
    arrangements.exchange((kept) => ({
      ...kept,
      switched: OPENING,
      showQuiet: true,
      place: undefined,
    }));
  }
  // Another sheet is another table (ADR-0032): nothing set on the old one
  // goes to its columns of the same name. Each pair of sheets keeps its own
  // arrangement (`turnTo`). The re-read's rules below apply to what comes
  // back: a lens on a column that the sheet no longer has goes. The widths are
  // the host's, kept for each pair of sheets.
  const { back, place } = turnTo(
    opened.swapped,
    files && sheetsOf(files.left, files.right),
    sheetsOf(opened.files.left, opened.files.right),
    opened.unchanged,
  );
  if (opened.swapped === "sheet") {
    pinnedKeys = back?.pinned ?? [];
    hiddenKeys = back?.hidden ?? [];
    selection = back?.selection ?? keptColumns(selection, []);
    lens = { ...lens, sort: back?.lens.sort ?? [], filter: back?.lens.filter ?? [] };
  }
  // The [[status switch]] and the quiet columns survive a refresh and a
  // re-read, and go back to the whole file when the files change or change
  // sides: a new comparison opens on every row and column (ADR-0074). A pair
  // of sheets that comes back gets its own again. The statuses asked are
  // derived from it below, once the new counts are known.
  if (opened.swapped || opened.exchanged) {
    switched = back?.switched ?? OPENING;
    showQuiet = back?.showQuiet ?? true;
  }
  // New files open on their rows; a refresh, a re-read and Swap Sides keep the page.
  if (opened.swapped) {
    showPage("rows");
  }
  // A pin survives a re-read: what the user pinned is a column of the
  // comparison, and a re-read answers over the same two files (ADR-0024). A pin
  // naming a column this layout no longer has — a profile that dropped it, a
  // re-read whose columns moved — goes with it. A different pair of files is a
  // different tab and starts with nothing pinned, which is the whole of
  // "cleared when the files change" (ADR-0008).
  pinnedKeys = pinnedKeys.filter((key) => columns.some((column) => column.key === key));
  // A column hidden by hand survives a re-read for the pin's reason, and on the same terms.
  hiddenKeys = hiddenKeys.filter((key) => columns.some((column) => column.key === key));
  // A selected column survives a re-read or an apply for the pin's reason; a
  // selected row does not, since the rows are aligned afresh (ADR-0039). A
  // pair that comes back unchanged has the same alignment, so all of it stays.
  if (place === undefined) {
    selection = keptColumns(
      selection,
      columns.map((column) => column.key),
    );
  }
  // The figures are of the file as it is read now, for the selection kept.
  refigure();
  // A sort survives a re-read for the pin's reason, and loses the columns the
  // pin does. It is sent with the first window below, so nothing else is asked.
  // A filter survives for the same reason, and loses the counts the new
  // comparison no longer has, since those are the ones no header offers to release.
  // The statuses asked follow from the status switch, the new counts and the
  // counts still pressed.
  const keptCounts = keptFilter(lens.filter, opened.summary, columns);
  lens = {
    ...lens,
    sort: keptSort(lens.sort, columns),
    filter: keptCounts,
    statuses: statusesAsked(switched, opened.summary, keptCounts.length > 0),
    stops: stopsAsked(switched, opened.summary),
  };
  // The [[filter]] survives a re-read or an apply for the sort's reason: it is
  // run again over the new alignment, read again from its text against the
  // columns there are now, once the grid below has started (ADR-0062). A side
  // pointed at another file or sheet is another pair, and a question about one
  // pair is not asked of another. The bar is emptied, or gets the filter of
  // the pair of sheets that comes back.
  const refilter = opened.swapped ? back?.filter : filterRan();
  // Not drawn here: the bar is drawn below, with the filter held or not.
  filterHeld = false;
  abandonFilter();
  lens = { ...lens, filter_tree: null };
  filterHeld = refilter !== undefined;
  filterHolding = [];
  if (opened.swapped) {
    filterBar.put(refilter ?? "");
  }
  filterBar.offer(compared(columns));
  // Widths survive a re-read the same way, and come back with a reopened pair
  // from the host, which is the one that remembers them. Whichever is newer is
  // the host's copy: the view sends every width it sets as it sets it. A width
  // for a column this layout does not have is dropped, and forgotten.
  const remembered = opened.widths;
  widths = keptWidths(columns, remembered);
  if (Object.keys(widths).length !== Object.keys(remembered).length) {
    rememberWidths();
  }
  counted = opened.summary;
  keyColumns = opened.key.columns;
  droppedRoles = opened.dropped;
  files = opened.files;
  // Before anything is measured: each pane's numbers take their room from the
  // file's rows and the header row they count on from.
  numberPanes(fileRows(counted));
  feet = opened.feet;
  // A refresh answers under the profile that was already applied, and the
  // user's staged edits are still waiting on top of it; so are edits made while
  // an apply ran. Otherwise the draft starts from what landed: what was staged
  // against the old profile is now in force.
  // A side pointed at another file is a new pair, and a side put on another
  // sheet another table, and what was staged was staged against the old one:
  // it is dropped, as edits walked away from are (ADR-0013, ADR-0055,
  // ADR-0032), and said to have been. Whatever was said of the old pair goes
  // with it.
  // Sides exchanged are the same pair the other way round (ADR-0067): what was
  // staged stays staged, each side's source moved with its file. No apply runs
  // during an exchange, so nothing was sent.
  const refreshed =
    !opened.swapped && applied !== undefined && sameProfile(applied, opened.profile);
  const editedSince =
    !opened.swapped && sent !== undefined && draft !== undefined && !sameProfile(draft, sent);
  const staging = applied !== undefined && draft !== undefined && !sameProfile(applied, draft);
  const dropped = opened.swapped !== undefined && staging;
  const carried = opened.exchanged && staging && draft ? exchangedSides(draft) : undefined;
  if (opened.swapped) {
    banner.hidden = true;
    refused = false;
  }
  if (dropped) {
    say(
      opened.swapped === "sheet"
        ? "The changes staged against the sheet that was replaced were dropped."
        : "The changes staged against the file that was replaced were dropped.",
      false,
    );
  }
  applied = opened.profile;
  if (carried !== undefined) {
    draft = carried;
  } else if (draft === undefined || !(refreshed || editedSince)) {
    draft = opened.profile;
  }
  sent = undefined;
  quiet = quietIn(shape, columns, counted, keyColumns, pinnedKeys);
  // Everything showing until the grid below has been reset and fitted, and then
  // hidden as the button last left them — still inside this task, so the first
  // frame is already without the columns it hides.
  quietHidden = { hidden: [], reason: "none" };
  // Unfitted until the panes have their split, because the ceiling on a fit is
  // taken from the pane's width as the comparison opens. Nothing is painted
  // before the fit below lands: all of this is one task, and the browser draws
  // between tasks, so the first frame is already at fitted widths.
  fits = {};
  reorder();
  // An alignment arriving is the answer a press was waiting for, unless a
  // sheet pressed on the other side is still to be read.
  busy = anyTurning();
  paintBar();
  paintStage();
  buildHead();
  setSplit(rememberedSplit(opened.split));
  fits = fit(columns);
  relayout();
  measure();
  // A re-read answers a new [[row alignment]] over the same two files
  // (ADR-0024), and everything held here is of the old one: a position names a
  // different row in each, so a surviving chunk would paint rows that are not
  // there any more. A lens change in flight is abandoned for the same reason.
  relensing += 1;
  shown.clear();
  whole.clear();
  rows.reset(0);
  rowHeights.reset(0, ROW, MAX_ROW);
  clear();
  scroll.scrollTop = 0;
  anchor = 0;
  beforeSort = undefined;
  wentTo = undefined;
  // A comparison opens with its quiet columns showing, whatever the width
  // (ADR-0074); after that only the button hides them.
  rehide();
  // The [[difference cursor]] does not survive as a [[position]] and is not
  // pretended to: the row it was standing on may not exist (ADR-0024). So it is
  // dropped, and a user who was standing on a difference is put back on the
  // first one rather than left with nothing highlighted — the seek is asked
  // after the reset, so it is answered in the new alignment's own coordinates.
  // A pair of sheets that comes back was on a difference or not. If it is
  // unchanged, its cursor comes back where it was (`comeBack`).
  const stood = back === undefined ? standing : back.stood;
  cursor = undefined;
  navigationAnchor = undefined;
  revealing = undefined;
  // A new alignment is a new map, and the rail asks for its own again as soon
  // as it has been laid out — which is what also brings it back after a refresh
  // or a profile change, both of which reopen the comparison (ADR-0025).
  forgetMap();
  // The height is not known until a window says so, and a grid of no height
  // asks for nothing — so the first window is asked for rather than scrolled to.
  void shown.need(0, 1);
  schedule();
  if (stood && place === undefined) {
    move("next");
  }
  rerunFilter(refilter, compared(columns));
  comeBack(place);
}

/**
 * A [[viewer]] has opened its source: the grid starts on its columns.
 *
 * The comparison's `open` without anything a comparison has — no summary, no
 * profile, no alignment to find the user's place in again. Sent again whenever
 * the view is rebuilt (ADR-0060), and again when the file is read again — a refresh, another
 * delimiter — so the pins, hidden columns, sort, filter and widths the user set
 * survive it for as long as the column under them is the one they set them on
 * (`keptKeys`). Another sheet is another table, so nothing set on one lands on
 * whichever columns of another happen to share a name and a place. Each sheet
 * keeps its own arrangement (ADR-0032, amendment of 2026-11-11): a sheet seen
 * for the first time starts with every [[lens]] afresh, and a sheet come back
 * to gets its own back, under the same `keptKeys` rule. Nothing a viewer does
 * is remembered past the tab (the chosen sheet is the host's to remember), so
 * a forgotten arrangement never makes a user misread a file the next time.
 */
function view(next: Extract<ToView, { type: "viewed" }>): void {
  columnsView.forget();
  // Another file, or another sheet: nothing held of the table it replaces comes across.
  const another =
    next.swapped === true || (viewed !== undefined && viewed.file.sheet !== next.file.sheet);
  // Each sheet keeps its own arrangement (`turnTo`).
  const { back, place } = turnTo(
    next.swapped === true ? "file" : another ? "sheet" : undefined,
    viewed && sheetsOf(viewed.file),
    sheetsOf(next.file),
    next.unchanged,
  );
  /** What this read starts from: the arrangement on screen, the arrangement that comes back, or nothing. */
  const from = another ? back : arranged();
  // The re-read's rule applies to what comes back: a key stays only where its
  // column still has the same name.
  const kept = (keys: readonly string[]): string[] =>
    from === undefined ? [] : keptKeys(from.columns, next.columns, keys);
  viewed = next;
  // Another file opens on its rows, as a comparison's new files do (parity).
  if (next.swapped === true) {
    showPage("rows");
  }
  columns = viewerColumns(next.columns);
  sourceRows = next.rows;
  pinnedKeys = kept(from?.pinned ?? []);
  hiddenKeys = kept(from?.hidden ?? []);
  selection =
    place && back
      ? back.selection
      : keptColumns(from?.selection ?? selection, kept(next.columns.map((column) => column.key)));
  const sorts = from?.lens.sort ?? [];
  const sorted = new Set(kept(sorts.map((wanted) => wanted.column)));
  lens = {
    ...lens,
    sort: sorts.filter((wanted) => sorted.has(wanted.column)),
  };
  const sized = from?.widths ?? {};
  const widened = new Set(kept(Object.keys(sized)));
  widths = Object.fromEntries(Object.entries(sized).filter(([key]) => widened.has(key)));
  // Another table opens with its quiet columns showing, as a new comparison does (ADR-0074).
  showQuiet = from?.showQuiet ?? true;
  numberPanes({ left: next.rows, right: 0 });
  filterBar.offer(next.columns);
  // A read answered is the answer a press was waiting for, and whatever the
  // last one failed with is no longer so: the file has just been read.
  busy = false;
  pressedSheet = undefined;
  banner.hidden = true;
  refused = false;
  quietHidden = { hidden: [], reason: "none" };
  fits = {};
  reorder();
  paintBar();
  paintOptions();
  buildHead();
  setSplit(EVEN);
  fits = fit(columns);
  relayout();
  measure();
  // A filter was run over the file as it was, so it is run again over what is
  // on disk now — the one on screen, or the one the user was waiting on — and
  // the grid shows every row until it answers, as it would any run. It is read
  // again from its text, against the columns there are now: one that went is
  // said under the bar, and every row is shown. Another table empties the
  // bar, or puts back the filter of the sheet that comes back.
  const refilter = from?.filter;
  abandonFilter();
  lens = { ...lens, filter_tree: null };
  if (another) {
    filterBar.put(refilter ?? "");
  }
  // A re-read may have moved every row, so nothing held of the last one is
  // drawn: the grid starts again at the top of what is on disk now.
  relensing += 1;
  shown.clear();
  rows.reset(0);
  rowHeights.reset(0, ROW, MAX_ROW);
  clear();
  scroll.scrollTop = 0;
  anchor = 0;
  beforeSort = undefined;
  wentTo = undefined;
  rehide();
  void shown.need(0, 1);
  schedule();
  filterBar.roomForCount(next.rows);
  paintFilterCount();
  rerunFilter(refilter, next.columns);
  comeBack(place);
  // Counted again over what was read now, under the filter now on.
  columnsView.paint();
}

/** Every [[lens]] on screen, as the sheet or the pair of sheets is left with it (`arrangements.ts`). */
function arranged(): Arrangement {
  return {
    columns: viewed?.columns ?? [],
    pinned: pinnedKeys,
    hidden: hiddenKeys,
    selection,
    place: { top: topAlignmentIndex(), cursor: cursorAlignmentIndex(), sideways: offset },
    stood: cursor !== undefined,
    lens,
    switched,
    showQuiet,
    widths,
    filter: filterRan(),
  };
}

/**
 * The tab turns to another table, or reads the same table again. This keeps
 * and takes back the arrangements, the same way in the viewer and the
 * comparison (ADR-0032, amendment of 2026-11-11).
 *
 * `change` is "file" where a side shows another file. That file is another
 * workbook, so the tab forgets every kept arrangement. `change` is "sheet"
 * where a side shows another sheet. Then the tab keeps the arrangement on
 * screen for `before`, the sheets it leaves. It takes back the arrangement of
 * `now`, the sheets it turns to. A sheet that the tab did not see has none.
 *
 * The result is that arrangement, and its place where the host says the table
 * is `unchanged`.
 */
function turnTo(
  change: "file" | "sheet" | undefined,
  before: Sheets | undefined,
  now: Sheets,
  unchanged: boolean | undefined,
): { back: Arrangement | undefined; place: Place | undefined } {
  if (change === "file") {
    arrangements.forget();
  }
  if (change !== "sheet") {
    return { back: undefined, place: undefined };
  }
  if (before !== undefined) {
    arrangements.keep(before, arranged());
  }
  const back = arrangements.take(now);
  return { back, place: unchanged ? back?.place : undefined };
}

/** The sheet of each side a table was read from, as `arrangements.ts` keeps it by: a viewer's on the left. */
function sheetsOf(left: Described, right?: Described): Sheets {
  return { left: left.sheet ?? "", right: right?.sheet ?? "" };
}

/**
 * Run again, over what was read now, the filter `text` was on screen or
 * running over what was read before: read again from its text against the
 * columns `offered` now, so one that went is said under the bar, in either tab.
 */
function rerunFilter(text: string | undefined, offered: readonly FilterColumn[]): void {
  if (text === undefined) {
    return;
  }
  const parsed = parseFilter(text, offered);
  if ("error" in parsed) {
    filterBar.say(parsed.error, "wrong");
    unhold();
  } else {
    // What the last run said may not hold of what was read now: this run says its own.
    filterBar.unsay();
    void runFilter(parsed.tree, text);
  }
}

/**
 * One pane's ends: where its file is, in the path row over it, and its shape
 * and size in the foot under it, beside its file's [[sheet tabs]] where it has
 * any (`sheetStrip`). `sheet` is the sheet the path row names after the path,
 * where the two sides' sheets differ (`pairedSheets`).
 *
 * The path gives way from its start (`.pathtext`), so the file's own name is
 * the last of it to go, and the sheet after it does not give way; the whole
 * path is on the pointer.
 */
function paintEnds(
  pane: Pane,
  file: FootFile | undefined,
  rows: number,
  columns: number,
  tabs?: HTMLElement,
  sheet?: string,
): void {
  const onSheet = file ? sheet : undefined;
  pane.head.box.setAttribute(
    "aria-label",
    gridLabel(shape, pane.side, file, rows, columns, onSheet),
  );
  pane.sheet.textContent = onSheet === undefined ? "" : `\u203a ${onSheet}`;
  pane.sheet.hidden = onSheet === undefined;
  const bytes = file?.bytes ?? null;
  pane.footShape = { rows, columns, bytes };
  // The shape and the size apart, so the size can give way alone (`fitFoot`).
  const size = text("span", "footsize", sourceSize(rows, columns));
  size.dataset.fit = "shape";
  if (bytes !== null) {
    const after = text("span", "footbytes", sizeAfter(bytes));
    after.dataset.fit = "size";
    size.append(after);
  }
  // At the right end of the foot, after the figures (`footFit`).
  pane.footEnd.querySelector(".footsize")?.remove();
  pane.footEnd.append(size);
  // The same strip is kept where it is, so a tab with the focus keeps it
  // through a repaint that changed nothing of the strip.
  if (tabs && pane.foot.firstChild === tabs) {
    while (tabs.nextSibling) {
      tabs.nextSibling.remove();
    }
    pane.foot.append(pane.footEnd);
  } else {
    const was = pane.foot.contains(document.activeElement) ? document.activeElement : null;
    pane.foot.replaceChildren(...(tabs ? [tabs] : []), pane.footEnd);
    if (was) {
      focusAgain(tabs?.querySelector<HTMLElement>('[aria-selected="true"]'), was);
    }
  }
  paintFigures(pane);
  if (!file) {
    return pane.path.replaceChildren();
  }
  if (file.editable) {
    // The same field every time, so what is being typed in it survives a repaint.
    if (pane.fieldRow.parentElement !== pane.path) {
      pane.path.replaceChildren(pane.fieldRow, pane.fieldNote);
    }
    pane.field.title = file.title;
    if (pane.pointing === "rest") {
      pane.field.value = restingPath(file);
      drawResting(pane, file);
    }
    return;
  }
  // A title has no folder to mute.
  const where = pathText(file.path, !file.named);
  where.title = file.title;
  pane.path.replaceChildren(where, pane.sheet);
}

/** A path in the box that gives way from its start (`.pathtext`), drawn by `drawPath`. */
function pathText(path: string, split: boolean): HTMLElement {
  const where = element("span", "pathtext");
  drawPath(where, path, split);
  return where;
}

/**
 * A path as the row draws it, or nothing for no path: `split`, its folder
 * muted and its file's name in full ink (`pathParts`), as two spans; else
 * whole, as a title is. Marked left-to-right at both ends, so the
 * right-to-left box that puts the ellipsis at the start leaves a leading `/`
 * or `~` where it was written.
 */
function drawPath(into: HTMLElement, path: string, split: boolean): void {
  if (path === "") {
    return into.replaceChildren();
  }
  const { folder, name } = split ? pathParts(path) : { folder: "", name: path };
  const parts = [text("span", "pathname", name)];
  if (folder !== "") {
    parts.unshift(text("span", "pathfolder", folder));
  }
  into.replaceChildren("\u200e", ...parts, "\u200e");
}

/**
 * A viewer's bar: the page switch, the filter bar with its count (ADR-0092),
 * and what acts on the file; its path, over the grid; and its foot, a
 * workbook's [[sheet tabs]] and the file's size.
 *
 * The columns hidden by hand; Go to column;
 * *Read as*, holding a csv's delimiter and encoding, where there is a csv;
 * outside a notebook's output, the refresh, lit when the file has moved
 * on disk (ADR-0024); and Save as last. An output's frame is taken again by running its cell,
 * or opened in a tab from the cell's status bar or the Variables views.
 */
function paintViewerBar(): void {
  if (choosing) {
    // A new viewer: its path field over an empty grid, and nothing to act on yet.
    paintEnds(panes[0]!, paneFoot(panes[0]!.side), 0, 0);
    foot.hidden = true;
    paths.hidden = false;
    filterBar.element.hidden = true;
    fillBar(text("span", "choosing", "Choose a file to view."), filterBar.element);
    return;
  }
  const sheets = viewed ? tabbedSheets(viewed.file) : [];
  // Read at once rather than staged, as a comparison's is: a viewer has no
  // alignment to protect, and the user asked to see that sheet.
  const tabs =
    viewed && sheets.length > 0
      ? sheetStrip("Sheets", sheets, pressedSheet ?? viewed.file.sheet ?? sheets[0]!, (sheet) =>
          reread({ sheet }),
        )
      : undefined;
  // A sheet asked for is being read: no other is picked until it lands. A
  // refresh or a source setting holds the tabs too, but its tab does not turn.
  if (tabs) {
    holdStrip(tabs, busy, pressedSheet !== undefined);
  }
  paintEnds(panes[0]!, viewed?.foot, sourceRows ?? 0, columns.length, tabs);
  // The foot shows whenever there is a file to describe.
  foot.hidden = viewed === undefined;
  paths.hidden = viewed === undefined;
  dropBarHovers();
  const reading: HTMLElement[] = [];
  if (readAs(panes[0]!.side)) {
    reading.push(optionsControl());
  }
  if (!inOutput) {
    reading.push(viewerReadControl());
  }
  fillBar(
    pageSwitch.element,
    filterBar.element,
    barControls([quietButton(), goToControl(), ...reading], [saveAs]),
  );
  filterBar.element.hidden = false;
  columnsView.paint();
}

/**
 * Show `wanted`, the Rows page or the Columns page, in place of the other. The
 * bar, with the filter in it, and the path row stay. Back on Rows, the grid is laid
 * out again, as it was hidden. The Columns page opens on the column `at`, else
 * on the cursor cell's (ADR-0109).
 */
function showPage(wanted: TabPage, at?: string): void {
  page = wanted;
  // A card says what its control does on the page it opened on.
  closeBarCards();
  pageSwitch.show(page);
  app.dataset.page = page;
  if (page === "columns") {
    closeGoTo();
  } else {
    schedule();
  }
  // Nothing in the bar moves: the arrows stay and step through the columns
  // that differ, and Go to column stays, dim on the Columns page.
  lightArrows();
  placeCount();
  const go = goButton();
  if (go !== null) {
    pageGoTo(go);
  }
  // Repaint the bar, so that the status switch and an open kinds menu give the page as the reason.
  if (!shape.viewer) {
    paintBar();
  }
  columnsView.show(page === "columns", at);
  // The split stays the same, and each page divides its own room by it.
  applySplit();
  // The Columns page's selection has no figures; back on Rows, the grid's has.
  refigure();
}

/** Whether the tab holds what the Columns page counts: a viewer's file, or a counted comparison. */
function columnsReady(): boolean {
  return shape.viewer ? sourceRows !== undefined && viewed !== undefined : counted !== undefined;
}

/**
 * A file's [[sheet tabs]], as the foot draws them under its pane: the strip
 * itself, its tabs, the arrows either side, and where it is scrolled to.
 */
type SheetStrip = {
  element: HTMLElement;
  /** What it was drawn from, so a repaint that changes none of it keeps it. */
  from: string;
  tabs: HTMLButtonElement[];
  /** The lit tab: the sheet on screen. */
  lit: number;
  before: HTMLButtonElement;
  after: HTMLButtonElement;
  /** The tab the strip is scrolled to (`strip`). */
  first: number;
  /**
   * The least room the strip keeps from the foot's other items: its lit tab
   * and its arrows, or all its tabs where they take less (`fitFoot`).
   */
  least: number;
  /** All its tabs side by side, with no arrows (`stripRoom`). */
  all: number;
};

/** Each strip drawn, by its name: the viewer's one, or a comparison's left and right. */
const strips = new Map<string, SheetStrip>();

/** Each strip by its box, for the resize observer. */
const stripOf = new WeakMap<Element, SheetStrip>();

/**
 * Each strip laid out as it lands in its foot and again as the foot is
 * resized — the window, or the [[pane divider]] — with the tab that has the
 * focus, or else the lit one, brought into view.
 */
const stripResized = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const held = stripOf.get(entry.target);
    if (held) {
      const focused = held.tabs.indexOf(document.activeElement as HTMLButtonElement);
      layoutStrip(held, focused >= 0 ? focused : held.lit);
    }
  }
});

/** Codicon's chevrons, for the strip's arrows. */
const CHEVRON_LEFT = "M5.928 7.976l4.357 4.357-.618.62L5 8.284v-.618L9.667 3l.618.619-4.357 4.357z";
const CHEVRON_RIGHT =
  "M10.072 8.024L5.715 3.667l.618-.62L11 7.716v.618L6.333 13l-.618-.619 4.357-4.357z";

/**
 * A file's sheets as tabs at the left of its foot, as a spreadsheet draws them,
 * with `shown` lit; pressing another hands it to `picked`.
 *
 * An ARIA tab list named `named`, one stop for Tab: the arrow keys, Home and
 * End move the focus along it, scrolling it as they go, and Enter or Space
 * picks. Where the tabs do not all fit, a chevron at either end scrolls the
 * strip by a tab: both are there, each at a fixed end of the strip, and each
 * disabled while there are no tabs past its end (`strip`), so a click leaves
 * the arrow under the pointer. They are left out of the tab order, since the
 * keys scroll by moving the focus. A workbook of one sheet has its one tab,
 * which picks nothing.
 *
 * `lost` says the lit tab stands for a sheet the workbook has none of, in its
 * tooltip, beside a warning mark.
 *
 * Kept as it was while what it is drawn from has not changed, and scrolled,
 * when it is drawn anew, so the lit tab is in view.
 */
function sheetStrip(
  named: string,
  sheets: readonly string[],
  shown: string,
  picked: (sheet: string) => void,
  lost?: string,
): HTMLElement {
  const from = JSON.stringify([sheets, shown, lost]);
  const was = strips.get(named);
  if (was?.from === from) {
    return was.element;
  }
  if (was) {
    stripResized.unobserve(was.element);
  }
  const box = element("div", "sheetstrip");
  const list = element("div", "sheettabs");
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", named);
  const tabs = sheets.map((sheet) => {
    const lit = sheet === shown;
    const tab = button("", "sheettab", () => {
      if (sheet !== shown) {
        picked(sheet);
      }
    });
    tab.append(text("span", "sheettabname", sheet));
    // Its bold width, held by the stylesheet so lighting it moves no tab.
    tab.dataset.name = sheet;
    tab.title = sheet;
    if (lit && lost !== undefined) {
      tab.classList.add("lost");
      tab.querySelector(".sheettabname")?.prepend(glyphIcon(WARNING_GLYPH));
      tab.title = lost;
      tab.setAttribute("aria-description", lost);
    }
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(lit));
    tab.classList.toggle("on", lit);
    // The one sheet of a workbook of one says which is read, and picks nothing.
    if (sheets.length === 1) {
      tab.setAttribute("aria-disabled", "true");
    }
    return tab;
  });
  list.append(...tabs);
  const arrow = (glyph: string, label: string, step: -1 | 1): HTMLButtonElement => {
    const press = button("", "sheetarrow", () => {
      held.first += step;
      layoutStrip(held);
    });
    press.append(glyphIcon(glyph));
    press.setAttribute("aria-label", label);
    press.title = label;
    press.tabIndex = -1;
    return press;
  };
  const held: SheetStrip = {
    element: box,
    from,
    tabs,
    lit: sheets.indexOf(shown),
    before: arrow(CHEVRON_LEFT, `Scroll ${named.toLowerCase()} left`, -1),
    after: arrow(CHEVRON_RIGHT, `Scroll ${named.toLowerCase()} right`, 1),
    first: was?.first ?? 0,
    least: was?.least ?? 0,
    all: was?.all ?? 0,
  };
  box.append(held.before, list, held.after);
  // An arrow is pressed with the mouse without taking the focus from a tab.
  // A disabled arrow gets no mouse events, so the press goes through it to the box.
  box.addEventListener("mousedown", (event) => {
    if (!(event.target as Element).closest(".sheettab")) {
      event.preventDefault();
    }
  });
  list.addEventListener("keydown", (event) => {
    const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
    const to = tabKey(event.key, at, tabs.length);
    if (to === undefined || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    event.preventDefault();
    layoutStrip(held, to);
    tabs[to]?.focus({ preventScroll: true });
  });
  strips.set(named, held);
  stripOf.set(box, held);
  // Laid out once it is in the foot, when the observer first sees its width.
  stripResized.observe(box);
  return box;
}

/**
 * Give a pane's strip of [[sheet tabs]] its width from `stripRoom`, which
 * keeps room for Count and Sum, so a selection does not change it. Past that
 * width, the strip scrolls. `widest` is each item of the foot's right end,
 * and `room` is the foot's room for the strip and those items. Gives the
 * room that the strip takes with its margin, or 0 for a pane with no strip.
 */
function fitStrip(pane: Pane, widest: Partial<Record<FootItem, number>>, room: number): number {
  const strip = pane.foot.querySelector<HTMLElement>(".sheetstrip");
  const held = strip ? stripOf.get(strip) : undefined;
  if (!strip || !held) {
    return 0;
  }
  const margin = parseFloat(getComputedStyle(strip).marginRight);
  const parts = figureParts(pane);
  const kept = stripRoom({
    room: room - margin,
    widths: widest,
    reserve: parts.reserve,
    tabs: held.all,
    least: held.least,
  });
  parts.reserve = kept.reserve;
  // Whole pixels up, so tabs that all fit are not cut by a rounded width.
  const width = Math.ceil(kept.width);
  if (strip.style.width !== `${width}px`) {
    strip.style.width = `${width}px`;
  }
  return margin + width;
}

/**
 * A strip fitted to the room its foot leaves it: every tab and both arrows
 * measured, then only what `strip` chose drawn, an arrow with no tabs past its
 * end disabled, as wide as it is enabled. Scrolled first, where `toward`
 * names a tab, as little as brings it into view.
 */
function layoutStrip(held: SheetStrip, toward?: number): void {
  const { element, tabs, before, after } = held;
  if (!element.isConnected) {
    return;
  }
  before.hidden = false;
  after.hidden = false;
  for (const tab of tabs) {
    tab.hidden = false;
    tab.style.maxWidth = "";
  }
  const widths = tabs.map((tab) => tab.getBoundingClientRect().width);
  const arrow = before.getBoundingClientRect().width;
  const all = widths.reduce((total, width) => total + width, 0);
  const least = Math.min(all, (widths[Math.max(held.lit, 0)] ?? 0) + 2 * arrow);
  // A strip drawn anew for another sheet has no width yet.
  if (least !== held.least || all !== held.all || element.style.width === "") {
    held.least = least;
    held.all = all;
    // The strip gets its width again, and the foot's other items the room it leaves.
    const pane = panes.find((each) => each.foot.contains(element));
    if (pane) {
      fitFoot(pane);
    }
  }
  const room = element.getBoundingClientRect().width;
  if (toward !== undefined && toward >= 0) {
    held.first = scrolledTo(widths, arrow, room, held.first, toward);
  }
  const shown = strip(widths, arrow, room, held.first);
  held.first = shown.first;
  before.hidden = !shown.arrows;
  after.hidden = !shown.arrows;
  before.disabled = !shown.before;
  after.disabled = !shown.after;
  // The strip's one stop for Tab is the lit tab, or the first shown while the
  // lit one is scrolled out of view, since a hidden tab takes no focus.
  const stop = held.lit >= shown.first && held.lit < shown.end ? held.lit : shown.first;
  tabs.forEach((tab, at) => {
    tab.hidden = at < shown.first || at >= shown.end;
    tab.tabIndex = at === stop ? 0 : -1;
  });
  if (shown.squeezed) {
    const arrows = shown.arrows ? 2 * arrow : 0;
    tabs[shown.first]!.style.maxWidth = `${Math.max(room - arrows, 0)}px`;
  }
}

/**
 * The bar's controls at its right, the same in a viewer and a comparison
 * (ADR-0092): the tools — the columns button, Go to column, *Read as* and
 * the refresh — then one rule, then Save as last, the one action that writes
 * a file. A group with nothing in it is left out, and its rule with it. Out of
 * room, they drop their labels one group at a time, and with the focus in the
 * box, the groups leave the bar (`fitBar`).
 */
function barControls(tools: (HTMLElement | undefined)[], save: HTMLElement[]): HTMLElement {
  const controls = element("div", "barcontrols");
  const groups: [string, string, (HTMLElement | undefined)[]][] = [
    ["Tools", "bartools", tools],
    ["Save", "barsave", save],
  ];
  for (const [name, kind, members] of groups) {
    const present = members.filter((member) => member !== undefined);
    if (present.length > 0) {
      const group = element("div", `bargroup ${kind}`);
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", name);
      group.append(...present);
      controls.append(group);
    }
  }
  return controls;
}

/**
 * Put `parts` in the bar, in their order, in place of what it held. A part
 * that is in the bar already stays where it is and is not taken out, so the
 * filter box keeps its focus and its caret through a repaint (ADR-0092).
 */
function fillBar(...parts: HTMLElement[]): void {
  for (const part of Array.from(bar.children)) {
    if (!parts.includes(part as HTMLElement)) {
      part.remove();
    }
  }
  parts.forEach((part, at) => {
    if (bar.children[at] !== part) {
      bar.insertBefore(part, bar.children[at] ?? null);
    }
  });
}

/**
 * Draw the bar at the first step it has room for (`barStage`, ADR-0062): the
 * same in a viewer and a comparison, as they share the bar.
 *
 * What each step needs is measured by drawing the bar at it, before anything
 * is painted, so a bar that is out of room now still learns that it would fit
 * full. The filter box is in the bar (ADR-0092), measured at its rest width
 * (`data-measure`) and taken out of the needs, so the steps act on the whole
 * bar with the box at the width it asks: its rest width, or its focus width
 * while it is wide (`FilterBar.wide`). A key typed in the box does not change
 * the step. Past the last step, with the focus in the box, whole groups leave
 * the bar (`barOut`, `data-out`), measured as the steps are; their keys,
 * which VS Code binds, still work.
 */
function fitBar(): void {
  const style = getComputedStyle(bar);
  const gap = parseFloat(style.columnGap) || 0;
  const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  // The controls' left margin is `auto`: it takes what room is left, and needs none.
  const needOf = (part: HTMLElement): number =>
    part.matches(".barcontrols") ? part.offsetWidth : takes(part);
  // What the bar takes as it is drawn now: a part in a group that is out is not on its line.
  const drawn = (): number => {
    const parts = Array.from(bar.children).filter(
      (part): part is HTMLElement =>
        part instanceof HTMLElement && part.getClientRects().length > 0,
    );
    const frame = padding + Math.max((parts.length - 1) * gap, 0);
    return Math.ceil(parts.reduce((sum, part) => sum + needOf(part), frame));
  };
  // The step, and each step it has reached, which the style sheet reads.
  const drawAt = (step: BarStep): void => {
    bar.dataset.stage = step;
    bar.dataset.reached = stepsReached(step);
    bar.dataset.switch = switchForm(step);
  };
  const drawnAt = (step: BarStep): number => {
    drawAt(step);
    return drawn();
  };
  const drawnOut = (out: number): number => {
    bar.dataset.out = BAR_GROUPS.slice(0, out).join(" ");
    return drawn();
  };
  delete bar.dataset.out;
  bar.dataset.measure = "";
  // Nought while the box is hidden: it then asks no room.
  const rest = filterBar.field.offsetWidth;
  const needs = Object.fromEntries(
    BAR_STEPS.map((step) => [step, drawnAt(step) - rest]),
  ) as BarNeeds;
  const focus = focusWidth(bar.clientWidth);
  const shown = rest > 0;
  const stage = barStage(bar.clientWidth, needs, filterBar.wide && shown ? focus : rest);
  // Out of steps with the focus in the box, the groups leave the bar for it.
  // Where the box has its focus width at the last step, `barOut` lets no
  // group go: the bar is not measured again for it.
  const out =
    filterBar.focused && shown && stage === "icons" && needs.icons + focus > bar.clientWidth
      ? barOut(
          bar.clientWidth,
          Array.from({ length: BAR_GROUPS.length + 1 }, (_, count) => drawnOut(count) - rest),
        )
      : [];
  delete bar.dataset.measure;
  bar.style.setProperty("--focus", `${focus}px`);
  drawAt(stage);
  if (out.length > 0) {
    bar.dataset.out = out.join(" ");
  } else {
    delete bar.dataset.out;
  }
  barAt = stage;
  placeCount();
  // The step sets the box's width: its words are picked for that width.
  filterBar.fitPlaceholder();
}

/**
 * The room a part takes on the bar's line: its width and its margins. The
 * arrows' margin is negative, to stand closer to the status switch than the bar's
 * gap.
 */
function takes(part: HTMLElement): number {
  const style = getComputedStyle(part);
  return (
    part.offsetWidth + (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0)
  );
}

// The bar is fitted again when the tab is resized, and when what it holds
// changes: a label, a count, a control come or gone. Not on the step itself,
// which `fitBar` sets.
new ResizeObserver(() => fitBar()).observe(bar);
new MutationObserver(() => fitBar()).observe(bar, {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: ["hidden", "class"],
});

/**
 * *Read as*: how each csv is read, behind a button because it is rarely wanted.
 * Tagged, as a stale refresh is, where a file was read as one column because
 * nothing split it: the one reading the user has to be told about unasked.
 */
function optionsControl(): HTMLElement {
  const press = button("", "lensbutton options", () => {
    optionsShown = !optionsShown;
    paintOptions();
    paintBar();
  });
  // A comparison's draft that reads a file otherwise than what is applied: a
  // dot on the glyph, and the card says the words.
  const staged = Boolean(
    !shape.viewer &&
    files &&
    applied &&
    draft &&
    sourceChanges(applied, draft, files, firstRow).length > 0,
  );
  press.classList.toggle("staged", staged);
  press.setAttribute("aria-expanded", String(optionsShown));
  // A side read from a row other than its first says so on the button, so rows are
  // never gone without a sign (ADR-0064).
  const read = readFiles();
  const headed =
    read &&
    headerRowTag(
      read,
      firstRow,
      shape.viewer ? undefined : panes.map((pane) => SIDE_WORDS[pane.side]),
    );
  glyphed(press, "sliders", "Read as", () => [
    shape.viewer
      ? "How the file is read: its header row, delimiter and encoding."
      : "How each file is read: its header row, delimiter and encoding.",
    ...(headed ? [`${headed.title}.`] : []),
    ...(staged ? ["A change is staged: the files are read this way once applied."] : []),
    keysLine(TAB_KEYS.readAs, onMac()),
  ]);
  if (headed) {
    const tag = text("span", "headertag", headed.tag);
    tag.title = headed.title;
    press.append(tag);
  }
  if (staged) {
    const dot = element("span", "stageddot");
    dot.setAttribute("aria-hidden", "true");
    press.append(dot);
  }
  const note = panes.map((pane) => paneUnsplit(pane.side)).find((said) => said !== undefined);
  if (note === undefined) {
    return press;
  }
  const held = element("div", "reading warned");
  held.setAttribute("role", "group");
  held.setAttribute("aria-label", note);
  const tag = text("span", "readingtag", UNSPLIT_TAG);
  // On the tag, not the group: the button has its own card.
  tag.title = note;
  held.append(tag, press);
  return held;
}

/** What each pane's file was read as, in pane order, once there is a file to each. */
function readFiles(): Described[] | undefined {
  if (shape.viewer) {
    return viewed ? [viewed.file] : undefined;
  }
  const read = files;
  return read && !choosing ? panes.map((pane) => read[pane.side]) : undefined;
}

/**
 * Whether a pane's *Read as* has anything to offer: a csv's settings, or the
 * header row of a workbook or a typed file (a parquet, an Arrow file or JSON lines).
 */
function readAs(side: PaneSide): boolean {
  return paneSettings(side).length > 0 || paneHeaderRow(side) !== undefined;
}

/** Why a pane's csv is one column, as it was read: a staged delimiter has not split it yet. */
function paneUnsplit(side: PaneSide): string | undefined {
  const file = shape.viewer ? viewed?.file : choosing ? undefined : files?.[side];
  return file && unsplitNote(file);
}

/**
 * What a pane's *Read as* offers: a viewer's file as it was read, or a
 * comparison side as the draft would read it against what the grid was read
 * under, so a pick there is staged rather than read (ADR-0013, ADR-0032).
 */
function paneSettings(side: PaneSide): SourceSetting[] {
  if (shape.viewer) {
    return viewed ? sourceSettings(viewed.file, viewed.source) : [];
  }
  if (!files || !applied || !draft || choosing || !has(shape, "profile")) {
    return [];
  }
  return sourceSettings(files[side], draft[side], applied[side]);
}

/**
 * A pane's [[header row]], as its *Read as* offers it, where its file has one:
 * a viewer's as it was read, a comparison side's as the draft would read it,
 * as `paneSettings` says the others (ADR-0064).
 */
function paneHeaderRow(side: PaneSide): HeaderRowSetting | undefined {
  if (shape.viewer) {
    return viewed
      ? headerRowSetting(viewed.file, viewed.source, firstRow, viewed.source, selectedInFile(side))
      : undefined;
  }
  if (!files || !applied || !draft || choosing || !has(shape, "profile")) {
    return undefined;
  }
  return headerRowSetting(files[side], draft[side], firstRow, applied[side], selectedInFile(side));
}

/**
 * The [[header row]] a pane's file was read from: what its row numbers count
 * on from (`fileRow`). 0 for a file read from its first row, and for one with
 * no header row of its own, such as a [[snapshot]]; none for one read with none.
 */
function headerRowRead(side: PaneSide): HeaderRow {
  return (shape.viewer ? viewed?.file.header_row : files?.[side].header_row) ?? 0;
}

/**
 * The row selected on a pane's side, by its place among that pane's data rows from 0,
 * where exactly one row is selected there and the file has it: read off the
 * row as it is drawn, which is where the selection was made, or as it was
 * last drawn where it is scrolled away.
 */
function selectedInFile(side: PaneSide): number | undefined {
  const one = oneRow(selection);
  const pane = panes.find((each) => each.side === side);
  if (!one || !pane || (one.side ?? rowPane) !== side) {
    return undefined;
  }
  const drawnRow = pane.body.box.querySelector<HTMLElement>(
    `.row[data-at="${one.alignment}"][data-file]`,
  );
  if (drawnRow) {
    heldRow = { alignment: one.alignment, side, file: Number(drawnRow.dataset.file) };
    return heldRow.file;
  }
  return heldRow?.alignment === one.alignment && heldRow.side === side ? heldRow.file : undefined;
}

/**
 * A header row set in a pane's *Read as*, by its place in the file: a viewer's
 * file is read again from it at once; a comparison's side has it staged, as a
 * delimiter is. A place that is not a row of the file puts the field back.
 * None is set by the *None* checkbox (ADR-0084).
 */
function pickHeaderRow(side: PaneSide, row: HeaderRow): void {
  const now = shape.viewer ? viewed?.source.header_row : draft?.[side].header_row;
  if (row !== NO_HEADER_ROW && (!Number.isInteger(row) || row < 0)) {
    return paintOptions();
  }
  if (row === now) {
    return;
  }
  if (shape.viewer) {
    return reread({ header_row: row });
  }
  if (draft) {
    restage(withHeaderRow(draft, side, row));
  }
}

/**
 * *Use selected row*: the header row set to the row selected, on `side`, or
 * — from the palette — on the side the row was selected in. Nothing where no
 * one row is selected.
 */
function useSelectedRow(side?: PaneSide): void {
  const on = side ?? oneRow(selection)?.side ?? (shape.viewer ? panes[0]?.side : rowPane);
  const row = on && paneHeaderRow(on)?.selected;
  if (on && row !== undefined && !busy) {
    pickHeaderRow(on, row);
  }
}

/**
 * A pick in a pane's *Read as*: a viewer's file is read again under it at
 * once; a comparison's side has it staged, as a role is, for the apply.
 */
function pickSource(side: PaneSide, field: SourceSetting["field"], value: string | null): void {
  if (shape.viewer) {
    return reread({ [field]: value });
  }
  if (draft) {
    restage(withSource(draft, side, field, value));
  }
}

/**
 * *Read as*, open: each of a csv's delimiter and encoding as a select whose first
 * choice is detection's, and what detection found said beside it — so a
 * choice the user made reads as an override of it rather than as a fact about
 * the file. Each pane's over its own file; a side that is not a csv has none.
 */
function paintOptions(): void {
  const settings = panes.map((pane) => paneSettings(pane.side));
  const rows = panes.map((pane) => paneHeaderRow(pane.side));
  optionsPanel.hidden =
    !optionsShown ||
    (settings.every((each) => each.length === 0) && rows.every((row) => row === undefined));
  if (optionsPanel.hidden) {
    return;
  }
  panes.forEach((pane, index) => {
    // A header row being typed is not drawn again: it would lose what was
    // typed, its focus and its caret. Enter or leaving the field paints it.
    if (pane.read.querySelector(".rowbox:focus")) {
      return;
    }
    const note = paneUnsplit(pane.side);
    const row = rows[index];
    pane.read.replaceChildren(
      ...(row === undefined ? [] : [headerRowControl(pane.side, row)]),
      ...settings[index]!.map((setting) => settingControl(pane.side, setting)),
      ...(note === undefined ? [] : [text("p", "unsplit", note)]),
    );
  });
}

/**
 * Each pane's *Use selected row* made on or off for the selection now, and
 * nothing else in *Read as* drawn again, as a selection changes nothing else.
 */
function paintUseSelectedRow(): void {
  for (const pane of panes) {
    const use = pane.read.querySelector<HTMLButtonElement>(".usebutton");
    const setting = use && paneHeaderRow(pane.side);
    if (use && setting) {
      use.disabled = busy || setting.selected === undefined;
      use.title = setting.note;
    }
  }
}

/**
 * A pane's [[header row]] in its *Read as*: the row by the number the grid
 * draws beside it, from the first row's number (ADR-0065), set on Enter or on
 * leaving the field; *None*, a checkbox beside it, for a file with no header
 * row, under which the field holds no number (ADR-0084); and *Use selected
 * row*, on while one row of that pane's file is selected, under None too
 * (ADR-0064).
 */
function headerRowControl(side: PaneSide, setting: HeaderRowSetting): HTMLElement {
  const held = element("span", "headerrow");
  const label = element("label", setting.staged ? "staged" : "");
  const input = document.createElement("input");
  input.className = "rowbox";
  input.type = "number";
  input.min = String(setting.first);
  input.step = "1";
  input.value = setting.row === undefined ? "" : String(setting.row);
  input.disabled = busy;
  input.setAttribute(
    "aria-label",
    shape.viewer ? setting.label : `${SIDE_WORDS[side]} ${setting.label.toLowerCase()}`,
  );
  // Out of the field first, so the panel it is in can be drawn again.
  input.addEventListener("change", () => {
    input.blur();
    // An emptied field is no row, and not row 0, which `Number` reads it as;
    // nor none, which only the checkbox sets.
    const number = input.value.trim() === "" ? NaN : Number(input.value);
    pickHeaderRow(side, rowPlace(number, setting.first));
  });
  // Enter leaves the field, which sets a changed row once, by its change.
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      input.blur();
    }
  });
  if (setting.staged) {
    label.title = "Staged: read this way once applied";
  }
  label.append(text("span", "", setting.label), input);
  const noHeader = element("label", setting.staged ? "noneheader staged" : "noneheader");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.className = "nonebox";
  box.checked = setting.none;
  box.disabled = busy;
  if (!shape.viewer) {
    box.setAttribute("aria-label", `${SIDE_WORDS[side]} no header row`);
  }
  box.addEventListener("change", () => {
    // Off, the file is read from its first row, as one opened for the first time is.
    pickHeaderRow(side, box.checked ? NO_HEADER_ROW : 0);
  });
  noHeader.title = setting.staged
    ? `${setting.noneNote}. Staged: read this way once applied`
    : setting.noneNote;
  noHeader.append(box, text("span", "", setting.noneLabel));
  const use = button(setting.use, "usebutton", () => useSelectedRow(side));
  use.disabled = busy || setting.selected === undefined;
  use.title = setting.note;
  if (!shape.viewer) {
    use.setAttribute("aria-label", `${SIDE_WORDS[side]} ${setting.use.toLowerCase()}`);
  }
  held.append(label, noHeader, use);
  return held;
}

/**
 * One setting of a pane's *Read as*: its select, whose first option is what
 * detection found, so the found value is said without a word beside it.
 */
function settingControl(side: PaneSide, setting: SourceSetting): HTMLElement {
  const held = element("label", setting.staged ? "staged" : "");
  const select = document.createElement("select");
  if (!shape.viewer) {
    select.setAttribute("aria-label", `${SIDE_WORDS[side]} ${setting.label.toLowerCase()}`);
  }
  const automatic = document.createElement("option");
  automatic.value = "";
  automatic.textContent = `${setting.detected} (detected)`;
  select.append(automatic);
  for (const offered of setting.offered) {
    const shown = document.createElement("option");
    shown.value = offered.value;
    shown.textContent = offered.label;
    select.append(shown);
  }
  if (setting.other) {
    const other = document.createElement("option");
    other.value = OTHER;
    other.textContent = "Other…";
    select.append(other);
  }
  const open = othering?.side === side && othering.field === setting.field;
  select.value = open ? OTHER : (setting.chosen ?? "");
  select.disabled = busy;
  select.addEventListener("change", () => {
    if (select.value === OTHER) {
      othering = { side, field: setting.field, typed: "" };
      paintOptions();
      optionsPanel.querySelector<HTMLInputElement>(".otherbox")?.focus();
      return;
    }
    othering = undefined;
    pickSource(side, setting.field, select.value || null);
  });
  if (setting.staged) {
    held.title = "Staged: read this way once applied";
  }
  held.append(text("span", "", setting.label), select);
  if (open) {
    held.append(otherInput(side, setting));
  }
  return held;
}

/** What a *Read as* select's "Other…" option stands for: no value any setting has. */
const OTHER = "\u0000other";

/**
 * "Other…"'s input: Enter reads, or stages, what was typed, as a pick from the
 * list is; Escape puts the select back. What it takes is the engine's to
 * check, which refuses a delimiter that is not one ASCII character, or an
 * encoding Python has no text codec for, in its own words, as it does from the
 * command line.
 */
function otherInput(side: PaneSide, setting: SourceSetting): HTMLInputElement {
  const input = document.createElement("input");
  input.className = "otherbox";
  input.type = "text";
  input.spellcheck = false;
  input.value = othering?.typed ?? "";
  input.placeholder = setting.other ?? "";
  input.setAttribute(
    "aria-label",
    shape.viewer
      ? `${setting.label}, other`
      : `${SIDE_WORDS[side]} ${setting.label.toLowerCase()}, other`,
  );
  input.disabled = busy;
  input.addEventListener("input", () => {
    if (othering) {
      othering.typed = input.value;
    }
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      othering = undefined;
      pickSource(side, setting.field, input.value);
      paintOptions();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      othering = undefined;
      paintOptions();
    }
  });
  return input;
}

/**
 * Ask the host to read the viewer's file again, under its [[source]] with
 * `change` made to it — nothing changed, for a refresh.
 */
function reread(change: Partial<Source>): void {
  if (busy || !viewed) {
    return;
  }
  const source = { ...viewed.source, ...change };
  if (waitedInTab(source, viewed.source)) {
    waitOnReading(source, Date.now());
  } else {
    busy = true;
    paintBar();
    paintOptions();
  }
  host.postMessage({ type: "read", source });
}

/**
 * A comparison pane's [[sheet tabs]], where its file is a workbook: lit on the
 * sheet being read, else on the one on screen. A remembered sheet the workbook
 * has none of lights the first, which is what is compared, marked and saying
 * which sheet has gone; the pick stays remembered until another tab is pressed.
 */
function paneStrip(side: Side): HTMLElement | undefined {
  const described = files?.[side];
  const lit = litSheet(side);
  if (!described || lit === undefined) {
    return undefined;
  }
  const pressed = turning[side];
  const tabs = sheetStrip(
    `${SIDE_WORDS[side]} sheets`,
    tabbedSheets(described),
    lit,
    (sheet) => turnSheet(side, sheet),
    pressed === undefined ? missingSheet(described) : undefined,
  );
  // A refresh or another file being read holds every tab; a sheet being read
  // holds none, since another tab pressed cancels it for that one.
  holdStrip(tabs, busy && !anyTurning(), pressed !== undefined);
  return tabs;
}

/**
 * The sheet a comparison side's lit tab names: the one being read after its
 * tab was pressed, else the one on screen; nothing where the side has no
 * sheets, as a csv has none.
 */
function litSheet(side: Side): string | undefined {
  const described = files?.[side];
  const sheets = described ? tabbedSheets(described) : [];
  if (!described || sheets.length === 0) {
    return undefined;
  }
  return turning[side] ?? described.sheet ?? sheets[0]!;
}

/** Whether a side's sheet is being read, after its tab was pressed. */
function anyTurning(): boolean {
  return turning.left !== undefined || turning.right !== undefined;
}

/**
 * Read a side of the comparison on another sheet, at once (ADR-0032): its tab
 * lit while it is, and its pane under a ghost until it lands, with the apply
 * and the refresh held meanwhile. The draft is dropped once it lands.
 */
function turnSheet(side: Side, sheet: string): void {
  if (busy && !anyTurning()) {
    return;
  }
  turning[side] = sheet;
  pressedTurns[side] = sheet;
  busy = true;
  ghostPane(side, sheet, Date.now());
  paintBar();
  paintStage();
  host.postMessage({ type: "sheet", side, sheet });
}

/**
 * Stand a ghost over a side's pane, its grid and its header, while its file is
 * read on `sheet` since `since`, as a viewer's does over its grid: naming the
 * file, its size and the sheet. One already naming the sheet stays, on its own
 * clock, so the host's word that the press is under way does not start it again.
 */
function ghostPane(side: Side, sheet: string, since: number): void {
  const file = feet?.[side];
  if (!file || paneGhosts[side]?.sheet === sheet) {
    return;
  }
  unghostPane(side);
  const standing = ghost(sheetLoading(file, sheet, since), () => {});
  standing.element.classList.add("paneghost");
  paneGhosts[side] = { sheet, ghost: standing };
  middle.append(standing.element);
  placePaneGhosts();
}

/** Take a side's pane's ghost away. */
function unghostPane(side: Side): void {
  paneGhosts[side]?.ghost.remove();
  delete paneGhosts[side];
}

/** Lay each pane's ghost over its pane as the split now has it. */
function placePaneGhosts(): void {
  const within = middle.getBoundingClientRect();
  for (const pane of panes) {
    const standing = paneGhosts[pane.side];
    if (!standing) {
      continue;
    }
    const over = pane.head.box.getBoundingClientRect();
    standing.ghost.element.style.left = `${over.left - within.left}px`;
    standing.ghost.element.style.width = `${over.width}px`;
  }
}

/**
 * A strip's tabs held, or let go: `held`, while a read that is not a sheet's
 * runs, says the tabs other than the lit one are not pressable, as well as
 * showing it; `litReading`, that the lit tab's sheet is being read.
 */
function holdStrip(tabs: HTMLElement, held: boolean, litReading: boolean): void {
  tabs.classList.toggle("busy", held);
  tabs.querySelector(".sheettabs")?.setAttribute("aria-busy", String(litReading));
  tabs.querySelector(".sheettab.on")?.classList.toggle("turning", litReading);
  tabs.querySelectorAll(".sheettab:not(.on)").forEach((tab) => {
    if (held) {
      tab.setAttribute("aria-disabled", "true");
    } else {
      tab.removeAttribute("aria-disabled");
    }
  });
}

/**
 * Wait on the file read again under `source` since `since`: another of the
 * workbook's sheets, its tab lit at once and the others held until it lands,
 * or a csv's other delimiter or encoding. What is on screen was read the old
 * way, so it is not left standing as if it were the answer: the ghost the
 * first read had stands until it lands, as a comparison's apply stands one.
 */
function waitOnReading(source: Source, since: number): void {
  if (!viewed) {
    return;
  }
  busy = true;
  if (anotherSheet(source, viewed.source)) {
    pressedSheet = source.sheet;
  }
  paintBar();
  paintOptions();
  unghost();
  ghostGrid = ghost(
    rereadLoading(viewed.foot, viewed.file, viewed.source, source, since, firstRow),
    () => {},
  );
  middle.append(ghostGrid.element);
}

/**
 * What holds the refresh control, in the viewer and in the comparison: the tag
 * that names why, and the note for a screen reader; the hover card says the
 * note too (`refreshSays`). A note can come without a tag: a frame compared
 * with a file says what Refresh reads.
 */
function controlHolder(drawn: Control): HTMLElement {
  const tagged = drawn.tag ? "reading stale" : "reading";
  const held = element("div", drawn.off ? `${tagged} ended` : tagged);
  if (drawn.note) {
    held.setAttribute("role", "group");
    held.setAttribute("aria-label", drawn.note);
  }
  if (drawn.tag) {
    held.append(readingTag(drawn));
  }
  return held;
}

/**
 * The viewer's refresh: the comparison's one control over one file (ADR-0024).
 * Lit and tagged when the file has moved; pressing it reads the file again under
 * the source it was read under, and nothing is read until it is pressed.
 */
function viewerReadControl(): HTMLElement {
  const drawn = viewerControl(viewerRefresh);
  const held = controlHolder(drawn);
  const press = document.createElement("button");
  press.type = "button";
  press.className = drawn.lit ? "read lit" : "read";
  press.classList.toggle("busy", busy);
  glyphed(press, "refresh", busy ? "Reading…" : drawn.label, () => refreshSays(drawn));
  press.disabled = busy || drawn.off;
  press.addEventListener("click", () => reread({}));
  held.append(press);
  return held;
}

/**
 * The tag on a refresh that names why it is lit or off. Its sentence is its
 * tooltip, on the tag and not the group: the button has its own card.
 */
function readingTag(drawn: Control): HTMLElement {
  const tag = text("span", "readingtag", drawn.tag);
  tag.title = drawn.note;
  return tag;
}

/**
 * What a refresh's card says: what a press does, then why it is lit or off,
 * then its key, as an arrow's card says its keys when it cannot move (ADR-0093).
 */
function refreshSays(drawn: Control): string[] {
  return [
    drawn.says,
    ...(drawn.note === "" ? [] : [drawn.note]),
    keysLine(TAB_KEYS.refresh, onMac()),
  ];
}

/**
 * The chrome above the comparison, from whatever is known about it.
 *
 * Built from what there is rather than from an `opened` message: the control
 * lights when a file moves, which is a change to the bar and not to the
 * alignment under it (ADR-0024). Until the first window arrives there is no
 * summary and no lens to toggle, and the control is all the bar has.
 *
 * One row: what the comparison says on the left, and everything that acts on
 * it held together on the right. It never wraps: out of room, it drops words
 * (`fitBar`).
 */
function paintBar(): void {
  const said: HTMLElement[] = [];
  if (sourceRows !== undefined || (shape.viewer && choosing)) {
    return paintViewerBar();
  }
  // The arrows are built once and stay through a repaint, so their card stays too.
  dropBarHovers();
  const tools: (HTMLElement | undefined)[] = [];
  const save: HTMLElement[] = [];
  // Nothing to say until the files are counted, and no empty strip meanwhile.
  foot.hidden = !counted;
  paths.hidden = !(counted || choosing) || feet === undefined;
  if (choosing) {
    said.push(text("span", "choosing", "Choose a file for each side to compare them."));
    panes.forEach((pane) => paintEnds(pane, feet?.[pane.side], 0, 0));
  }
  if (counted) {
    said.push(pageSwitch.element, counts(counted));
    const each = { rows: fileRows(counted), columns: fileColumns(columns) };
    const paired = pairedSheets({ left: litSheet("left"), right: litSheet("right") });
    panes.forEach((pane) => {
      paintEnds(
        pane,
        feet?.[pane.side],
        each.rows[pane.side],
        each.columns[pane.side],
        paneStrip(pane.side),
        paired?.[pane.side],
      );
    });
    tools.push(quietButton(), goToControl());
  }
  if (panes.some((pane) => readAs(pane.side))) {
    tools.push(optionsControl());
  }
  // Nothing to read again until there is a pair.
  if (!choosing) {
    tools.push(readControl());
    save.push(saveAs);
  }
  // The filter after what the comparison says, as a viewer's (ADR-0092), once there are rows to filter.
  fillBar(
    ...said,
    filterBar.element,
    ...(counted && has(shape, "cursor") ? [differSlot] : []),
    barControls(tools, save),
  );
  filterBar.element.hidden = !counted;
  // An open kinds menu stays open over the bar drawn again, and says the new state.
  if (kindsMenu) {
    paintKindsMenu();
  }
  // Measured here and not as the comparison opens: a hidden box has no widths.
  if (counted && counted.rows !== countRoom) {
    countRoom = counted.rows;
    filterBar.roomForCount(counted.rows);
    paintFilterCount();
  }
  paintOptions();
  paintSame();
  paintNoMatch();
  columnsView.paint();
}

/**
 * Say that the files have no differences, over the rows or where they would be,
 * or take it away.
 *
 * Rows that are all unchanged leave the best news the tool can give to be
 * inferred, so a statement of it goes over them, with what was compared. A
 * comparison opens on the whole file (ADR-0074), so at the start the statement
 * is over every row. The [[status switch]] shows *All* while no row is a
 * difference (ADR-0108), so the statement is always over the rows. The headers
 * and footers stay, so the columns and files it is about are still on screen.
 */
function paintSame(): void {
  const said =
    counted && has(shape, "counts") && !lens.filter_tree
      ? sameness(counted, columns, applied?.rules ?? {})
      : undefined;
  if (said === undefined) {
    samePanel.remove();
    return;
  }
  const card = element("div", "samecard");
  card.setAttribute("role", "status");
  card.append(
    text("div", "sameheadline", said.headline),
    text("div", "samecompared", said.compared),
    ...said.why.map((why) => text("div", "samewhy", why)),
  );
  samePanel.replaceChildren(card);
  middle.append(samePanel);
}

/**
 * The [[no-match card]] over the panes, or gone, as the filter's answer says.
 *
 * Until the answer comes (no total yet) the old card stays, as old rows do, so
 * the panes do not flash. The identical-files card stands aside for any filter
 * (`paintSame`), so the two never show together.
 */
function paintNoMatch(): void {
  if (lens.filter_tree && shown.total === undefined) {
    return;
  }
  if (!lens.filter_tree || shown.total !== 0) {
    noMatchKey = undefined;
    noMatchPanel.remove();
    return;
  }
  const files = panes.flatMap((pane) => paneFoot(pane.side)?.path ?? []).map(tabTitle);
  const [first = "", second] = files;
  const lines = [
    askedOf([first, second], filterLeftOut),
    ...(lens.filter.length > 0 ? [WITH_COLUMN_FILTER] : []),
  ];
  const key = JSON.stringify([filterShown, lines]);
  if (key !== noMatchKey) {
    noMatchKey = key;
    noMatchPanel.replaceChildren(noMatchCard(filterShown, lines, () => filterBar.clear()));
    // Only when it comes: a move in the page would take the panel out and put it back.
    if (!noMatchPanel.isConnected) {
      middle.prepend(noMatchPanel);
    }
  }
}

/**
 * The one control that reads the two files, and the tag on it.
 *
 * Lit rather than merely available whenever a file has moved: a
 * [[stale comparison]] shown without saying so is one the user acts on as a
 * verdict about a file that no longer exists (ADR-0024). The side that moved is
 * a tag joined to the control rather than a sentence beside it, so it reads as
 * one thing and is narrow enough to keep the bar on one row; the sentence is
 * what the pair says on hover and to a screen reader. Pressing it is `open`
 * again on the engine that is already running, which is the host's business —
 * all that leaves here is the press. Snapshots whose session has ended
 * keep the control where it was, off and tagged with why.
 */
function readControl(): HTMLElement {
  const drawn = control(reading);
  const held = controlHolder(drawn);
  const press = document.createElement("button");
  press.type = "button";
  press.className = drawn.lit ? "read lit" : "read";
  press.classList.toggle("busy", busy);
  glyphed(press, "refresh", busy ? "Reading…" : drawn.label, () => refreshSays(drawn));
  // Not while an apply runs either: one recomputation at a time, and the one
  // already running is the one the user asked for last.
  press.disabled = busy || applying || drawn.off;
  press.addEventListener("click", () => {
    if (busy || applying || drawn.off) {
      return;
    }
    busy = true;
    paintBar();
    host.postMessage({ type: "read" });
  });
  held.append(press);
  return held;
}

/**
 * The summary, on screen and not behind anything: the [[status switch]].
 *
 * Its *All* tab counts all the aligned rows, and its *Differences* tab the
 * rows that are a difference. Another count where a file could not read a
 * column, saying it was not compared. How long each file is goes under its
 * own pane, in the foot. The rows that *Differences* leaves out are accounted
 * for where the user is looking: every [[collapsed run]] says how many rows of
 * each status it stands for (ADR-0012).
 */
function counts(summary: Summary): HTMLElement {
  const held = element("div", "counts");
  held.append(statusSwitch(summary));
  // The columns a file could not read, said once here as the pair's fact they
  // are, and named with why in the tooltip (ADR-0042). Not a filter: they
  // change no row, so there are no rows to show.
  const unread = notComparedLabel(summary, columns);
  if (unread) {
    const stat = element("div", "stat notcompared");
    // Out of room, its sign stands for its words, as a row count's does.
    stat.append(
      text("span", "k terse", NOT_COMPARED_MARK),
      text("span", "n", numeral(unread.count)),
      text("span", "k wordy", unread.label),
    );
    const said = `${numeral(unread.count)} ${unread.label}`;
    stat.title = `${said}:\n${unread.title}`;
    stat.setAttribute("role", "img");
    stat.setAttribute("aria-label", said);
    held.append(stat);
  }
  return held;
}

/**
 * The [[status switch]]: one frame with the tabs *All* and *Differences*, each
 * with its short count (ADR-0108). Each tab is drawn by the function that
 * draws a page tab (`barTab`): lit, an ink border and fill, or an outline in
 * a high-contrast theme (ADR-0101). The word and the exact count are each
 * tab's name and its card's heading.
 *
 * Where no row is a difference, the frame holds *All*, lit, and the words *No
 * differences* at full ink, which are not a button.
 *
 * The switch *stands aside* while the [[Columns page]] shows, while a
 * [[filter]] is in force, also while the filter runs again after a re-read
 * (`filterInForce`), and while a [[column filter]] count is pressed: neither
 * tab is lit, both are faint, take no press and no Tab stop, and are not said
 * to be pressed. Their state is kept for when the Rows page shows again, the
 * filter is emptied or the count released.
 */
function statusSwitch(summary: Summary): HTMLElement {
  const frame = element("div", "statusswitch");
  const standing = standingNow();
  const lit = viewShown(switched, summary);
  const says = differencesSays(switched, summary);
  // The count that the arrows underline while they have the pointer or the
  // keyboard focus (style.css, `.arrowlit`).
  frame.classList.toggle("arrowlit", arrowsUnderlineDifferences(summary, standing));
  frame.append(
    statusTab("all", allSays(summary), allLabel(summary), standing, lit, () =>
      allCard(summary, standing),
    ),
  );
  if (says.count === undefined) {
    const none = element("span", "nodifferences");
    // The full word in a wide bar, the short one from the step where the
    // counts drop their words (`switchForm`).
    none.append(text("span", "long", says.word), text("span", "short", says.short));
    none.setAttribute("aria-describedby", barCard.id);
    barHovers.push(
      hoverCard(none, {
        show: () => showSwitchCard(none, differencesCard(switched, summary, standing)),
        hide: hideBarCard,
      }),
    );
    frame.append(none);
  } else {
    frame.append(
      statusTab("differences", says, differencesLabel(switched, summary), standing, lit, () =>
        differencesCard(switched, summary, standing),
      ),
      element("span", "hair"),
      kindsButton(summary, says.part, standing),
    );
  }
  // Last in the frame, after ⌄ and behind its own rule (ADR-0069), with no
  // difference too: both arrows stay, off. The same node each paint, so its
  // card lives through a repaint.
  if (has(shape, "cursor")) {
    frame.append(stepper);
  }
  return frame;
}

/**
 * The kinds button (▾) of the [[status switch]]: a 24×24 segment after a
 * hairline, with its own Tab stop and its own card, that opens the kinds menu
 * (ADR-0108). It has a dot in the bar's ink where only a part of the kinds
 * shows (`part`). Enter, Space or ↓ open the menu with the focus on its first
 * line; a click opens it with no line chosen, as the column's ⋮ does. It keeps
 * its Tab stop while the switch stands aside, to read the menu.
 */
function kindsButton(summary: Summary, part: boolean, standing: Aside): HTMLButtonElement {
  const press = document.createElement("button");
  press.type = "button";
  press.className = "kindsbutton";
  press.classList.toggle("part", part);
  press.append(outline(KINDS_CARET, "baricon"));
  press.setAttribute("aria-label", KINDS_LABEL);
  press.setAttribute("aria-haspopup", "menu");
  markKindsButton(press);
  // Its card says what a tooltip would, and a tooltip would stand over it. No
  // card while its menu is open, which it would cover.
  press.setAttribute("aria-describedby", barCard.id);
  barHovers.push(
    hoverCard(press, {
      show: () => !kindsMenu && showSwitchCard(press, kindsCard(switched, summary, standing)),
      hide: hideBarCard,
    }),
  );
  press.addEventListener("click", (event) => {
    if (kindsMenu) {
      return closeKindsMenu();
    }
    // A click has a count; Enter or Space on the ▾ has none.
    openKindsMenu(event.detail === 0);
  });
  press.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" || modifiersHeld(event) !== "") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (kindsMenu) {
      kindsMenu.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    } else {
      openKindsMenu(true);
    }
  });
  return press;
}

/** The open kinds menu, if there is one. */
let kindsMenu: HTMLElement | undefined;

/** The kinds button `press` says whether its menu is open, and keeps its open look while it is. */
function markKindsButton(press: HTMLElement | null): void {
  press?.setAttribute("aria-expanded", String(kindsMenu !== undefined));
  press?.classList.toggle("open", kindsMenu !== undefined);
}

/** The kinds button in the bar now, if there is one. */
function kindsButtonShown(): HTMLElement | null {
  return bar.querySelector<HTMLElement>(".statusswitch .kindsbutton");
}

/**
 * The kinds menu, under the left edge of the *Differences* tab: its heading,
 * a line for each [[kind]] that ticks it, and the unchanged count on a line
 * with no box, no focus and no press (ADR-0108). It is drawn as the column's
 * ⋮ menu is, and walks its lines with the same keys (`walkMenu`). It stays open
 * after a tick: the bar is drawn again under it, and its lines change in
 * place (`paintKindsMenu`), so the focus stays on the line. Escape, a press
 * outside, or the focus leaving it closes it.
 */
function openKindsMenu(fromKeyboard: boolean): void {
  if (!counted) {
    return;
  }
  closeBarCards();
  closeColumnMenu();
  const menu = element("div", "columnmenu kindsmenu");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", KINDS_HEADING);
  menu.tabIndex = -1;
  const head = text("div", "kindshead", KINDS_HEADING);
  head.setAttribute("aria-hidden", "true");
  const foot = text("div", "kindsfoot", kindsFoot(onMac()));
  foot.setAttribute("aria-hidden", "true");
  menu.append(
    head,
    ...KINDS.map(kindLineElement),
    kindLineParts(element("div", "kindline"), "unchanged", "nobox"),
    foot,
  );
  walkMenu(menu, "button");
  // Not to the ▾, whose own click closes it.
  leftCloses(menu, closeKindsMenu, (to) => !!to?.closest?.(".kindsbutton"));
  document.body.append(menu);
  kindsMenu = menu;
  paintKindsMenu();
  markKindsButton(kindsButtonShown());
  const first = fromKeyboard ? menu.querySelector<HTMLElement>("button") : null;
  (first ?? menu).focus({ preventScroll: true });
}

/**
 * The line of the kinds menu for the kind `status`, with no words yet
 * (`paintKindsMenu`): a menu item that is ticked or not, with a tick box, the
 * kind's sign, its word, its exact count and what it says. A click ticks it,
 * and Alt with a click, Enter or Space solos it.
 */
function kindLineElement(status: Kind): HTMLElement {
  const line = kindLineParts(document.createElement("button"), status, "box");
  line.type = "button";
  line.setAttribute("role", "menuitemcheckbox");
  line.addEventListener("click", (event) => {
    // A keyboard press that clicks with Alt held is handled once by the keydown below.
    if (event.altKey && event.detail === 0) {
      return;
    }
    pressSwitch(event.altKey ? kindSoloed : kindTicked, status);
  });
  // Alt+Enter and Alt+Space solo the focused line. A held key solos once.
  line.addEventListener("keydown", (event) => {
    if (event.altKey && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      if (!event.repeat) {
        pressSwitch(kindSoloed, status);
      }
    }
  });
  return line;
}

/**
 * `line` with the parts of a kinds menu line for `status`: its box (`box`, or
 * `nobox` for the unchanged line, which has no box and is no item), its sign,
 * and its word, count and what it says, with no words yet.
 */
function kindLineParts<Line extends HTMLElement>(line: Line, status: RowStatus, box: string): Line {
  line.classList.add("kindline", status);
  line.dataset.status = status;
  const drawn = element("span", box);
  drawn.setAttribute("aria-hidden", "true");
  line.append(
    drawn,
    outline(signPaths(status), "baricon"),
    text("span", "word", ""),
    text("span", "num", ""),
    text("span", "says", ""),
  );
  return line;
}

/**
 * The kinds menu's lines said again from the switch's state and the counts,
 * in place, and the menu put under the *Differences* tab. The menu closes
 * where the tab is gone, where no row is a difference.
 */
function paintKindsMenu(): void {
  const tab = bar.querySelector<HTMLElement>(".statusswitch .statustab.differences");
  if (!kindsMenu || !counted || !tab) {
    return closeKindsMenu();
  }
  const standing = standingNow();
  // While the switch stands aside, the menu is to be read: its lines take no press, and its foot says why.
  const off = kindsOff(standing);
  kindsMenu.classList.toggle("standing", off !== null);
  kindsMenu.querySelector(".kindsfoot")!.textContent = off ?? kindsFoot(onMac());
  for (const said of kindLines(switched, counted, standing)) {
    const line = kindsMenu.querySelector<HTMLElement>(`.kindline.${said.status}`);
    if (!line) {
      continue;
    }
    line.querySelector(".word")!.textContent = said.word;
    line.querySelector(".num")!.textContent = said.count;
    line.querySelector(".says")!.textContent = said.says;
    line.classList.toggle("dim", said.dim);
    line.classList.toggle("last", standing === null && said.last && said.ticked === true);
    if (said.ticked !== null) {
      line.querySelector(".box")!.textContent = said.ticked ? "✓" : "";
      line.setAttribute("aria-checked", String(said.ticked));
      line.setAttribute("aria-label", `${said.word} ${said.count} ${said.says}`);
      // Not disabled: the keyboard still walks to it, and reads why it takes no press.
      if (said.presses) {
        line.removeAttribute("aria-disabled");
      } else {
        line.setAttribute("aria-disabled", "true");
      }
    }
  }
  placeMenu(kindsMenu, tab);
}

/** The kinds menu closed, and its ▾ said to be closed. */
function closeKindsMenu(): void {
  kindsMenu?.remove();
  kindsMenu = undefined;
  markKindsButton(kindsButtonShown());
}

/** Why the [[status switch]] stands aside now: the Columns page, a filter in force, or a pressed column count. */
function standingNow(): Aside {
  return aside({
    columns: page === "columns",
    filtering: filterInForce(),
    counting: lens.filter.length > 0,
  });
}

/**
 * A press on the [[status switch]], keeping the sort, both filters and the
 * user's place: `press` gives the state after it, for `on`, a tab
 * (`tabPressed`) or a kind (`kindTicked`, `kindSoloed`). The kinds menu stays
 * open. Nothing while nothing is counted.
 */
function pressSwitch<On>(
  press: (shown: Switched, on: On, summary: Summary, standing: Aside) => Switched,
  on: On,
): void {
  if (!counted) {
    return;
  }
  reswitch(press(switched, on, counted, standingNow()), counted);
}

/**
 * One tab of the [[status switch]], `view`: its word and its short count,
 * named `label`, lit where `lit` is its view and the switch does not stand
 * aside (`standing`). `card` gives its hover card. A press shows its view.
 */
function statusTab(
  view: View,
  says: TabSays & Pick<DifferencesSays, "of">,
  label: string,
  standing: Aside,
  lit: View,
  card: () => SwitchCard,
): HTMLElement {
  const tab = barTab(`statustab ${view}`, says.word);
  // The full word in a wide bar, the short one from the step where the counts
  // drop their words (`switchForm`). Its name and its card keep the full word.
  if (says.short !== undefined) {
    const word = tab.querySelector(".barlabel")!;
    word.classList.add("long");
    word.after(text("span", "barlabel short", says.short));
  }
  tab.append(text("span", "n", says.count ?? ""));
  // Where only a part of the kinds shows: *of M*, all the differences.
  if (says.of !== undefined) {
    tab.append(text("span", "of", `of ${says.of}`));
  }
  tab.setAttribute("aria-label", label);
  const on = standing === null && lit === view;
  tab.classList.toggle("on", on);
  tab.classList.toggle("aside", standing !== null);
  if (standing === null) {
    tab.setAttribute("aria-pressed", String(on));
  } else {
    // It takes no press, so it is no Tab stop and is not said to be pressed.
    tab.setAttribute("aria-disabled", "true");
    tab.tabIndex = -1;
  }
  // Its card says what a tooltip would, and a tooltip would stand over it.
  tab.setAttribute("aria-describedby", barCard.id);
  barHovers.push(hoverCard(tab, { show: () => showSwitchCard(tab, card()), hide: hideBarCard }));
  tab.addEventListener("click", () => {
    pressSwitch(tabPressed, view);
    focusAgain(bar.querySelector<HTMLElement>(`.statustab.${view}`), tab);
  });
  return tab;
}

/** Draw a status switch card under `anchor`. Returns false while there is nothing counted to say. */
function showSwitchCard(anchor: HTMLElement, card: SwitchCard): boolean {
  if (!counted) {
    return false;
  }
  delete barCard.dataset.step;
  showBarCard(card, anchor);
  return true;
}

/** Close the switch, arrow, page and quiet cards at once, and stop a wait for one. */
function closeBarCards(): void {
  for (const hover of [...barHovers, ...keptHovers]) {
    hover.cancel();
  }
  hideBarCard();
  hideQuietCard();
}

/** The bar card, saying `card`'s heading over its sentences, shown under `anchor`. */
function showBarCard(card: SwitchCard, anchor: HTMLElement): void {
  fillBarCard(card);
  placeUnder(barCard, anchor);
}

/** The bar card's words: `card`'s heading over its sentences. Not placed or shown. */
function fillBarCard(card: SwitchCard): void {
  barCard.replaceChildren(
    text("div", "filterhelphead", card.heading),
    ...card.says.map((said) => text("div", "copytipsays", said)),
  );
}

/** The switch or arrow card hidden. */
function hideBarCard(): void {
  barCard.hidden = true;
}

/**
 * A [[hover card]] for `press`, by the tab's timing (`hover.ts`): `display`
 * shows and hides it. While `keepOnBlur` is true, a blur leaves it open.
 */
function hoverCard(
  press: HTMLElement,
  display: CardDisplay,
  keepOnBlur?: () => boolean,
): HoverCard {
  const card = hoverCards.card(display);
  hoverOn(press, card, keepOnBlur);
  return card;
}

/**
 * The bar is built again: the status switch's and the quiet button's cards close,
 * and their waits stop, so no card opens under a control that is gone.
 */
function dropBarHovers(): void {
  for (const hover of barHovers) {
    hover.cancel();
  }
  barHovers = [];
}

/**
 * The [[status switch]] put in the state `next`: the statuses and the stops
 * that it asks of the engine where they change, and the bar drawn again.
 * Nothing where the state is the same.
 */
function reswitch(next: Switched, summary: Summary): void {
  if (next === switched) {
    return;
  }
  switched = next;
  const statuses = statusesAsked(switched, summary, lens.filter.length > 0);
  const stops = stopsAsked(switched, summary);
  if (statuses.join() !== lens.statuses.join() || stops.join() !== lens.stops.join()) {
    void relens({ ...lens, statuses, stops });
  }
  paintBar();
}

/**
 * The bar's [[lens]] button for the columns, labelled with what pressing it
 * does: the direction and what it acts on, *Show 47 quiet columns* (ADR-0023).
 *
 * A press repaints the bar, because the label is the direction, so the focus
 * is handed on to the button that replaces this one, where there still is one.
 */
function lensButton(control: HidingControl, press: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lensbutton columns";
  labelled(button, control.press, control.label);
  // Its short forms: the count and its kind at the bar's `columns` step, and
  // the count alone at the `icons` step.
  button.append(
    text("span", "barnoun", control.short),
    text("span", "barcount", numeral(control.count)),
  );
  button.addEventListener("click", () => {
    press();
    focusAgain(bar.querySelector<HTMLElement>(".lensbutton.columns"), button);
  });
  return button;
}

/**
 * The one button that shows the hidden [[quiet column]]s, or hides them again.
 *
 * Its label is the count and the direction (ADR-0023), and there is no button
 * while pressing it could change nothing on screen.
 */
function quietButton(): HTMLElement | undefined {
  const control = hidingControl(quietHidden, hideable().length, hiddenKeys);
  quietSaid = control?.label;
  if (control === undefined) {
    return undefined;
  }
  const press = lensButton(control, () => {
    if (hiddenKeys.length === 0) {
      showQuiet = quietHidden.reason === "hiding";
      rehide();
      return;
    }
    // Every hidden column comes back: the ones hidden by hand, and the quiet
    // ones too if they were hidden.
    hiddenKeys = [];
    showQuiet ||= quietHidden.reason === "hiding";
    rehide(true);
  });
  press.setAttribute("aria-describedby", quietCard.id);
  barHovers.push(hoverCard(press, { show: () => openQuietCard(press), hide: hideQuietCard }));
  return press;
}

/** The quiet-column button's card, under the button and kept inside the window. */
function openQuietCard(anchor: HTMLElement): boolean {
  const named = new Map(columns.map((column) => [column.key, column.name]));
  const card = hidingCard(quietHidden, hideable(), hiddenKeys, (key) => named.get(key) ?? key);
  if (!card) {
    return false;
  }
  // A bar out of room shows less than the button's label: the card says it.
  const short = barReached(barAt, "columns");
  const said = short ? [text("div", "quietlabel", anchor.ariaLabel ?? "")] : [];
  quietCard.replaceChildren(
    ...said,
    text("div", "filterhelphead", card.heading),
    ...card.says.map((said) => text("div", "copytipsays", said)),
    text("div", "quietnames", `${card.names.label}: ${card.names.listed}`),
  );
  placeUnder(quietCard, anchor);
  return true;
}

/** The quiet button's card hidden. */
function hideQuietCard(): void {
  quietCard.hidden = true;
}

/**
 * Each pane's own column names, at the top of its own rows, and what each column
 * has to report.
 *
 * The count is a fact about the column, which exists once in the layout however
 * differently the two files name it (ADR-0005), so both sides show the same one.
 * A column with nothing to report shows nothing at all: the marks are only worth
 * having if their absence means something (ADR-0025).
 */
function buildHead(): void {
  // Counted over the layout, not over the order on screen: pinning and hiding
  // do not change a column's number.
  const shared = sharedHeaders(columns);
  for (const pane of panes) {
    const outlined = headerOutline(paintOrder, pane.side, order.pinned.length);
    // Each run with the place in paint order it starts at, as a row's are.
    const named = (run: Column[], from: number): HTMLElement => {
      const names = element("div", "headers");
      names.append(
        ...run.map((column, index) => {
          const cell = headerCell(column, pane.side, from + index, shared.get(column.key));
          outlineCell(cell, outlined[from + index] ?? []);
          return cell;
        }),
      );
      return names;
    };
    const pinned = named(order.pinned, 0);
    const scrolling = named(order.scrolling, order.pinned.length);
    pane.head.pins.replaceChildren(pinned);
    pane.head.track.replaceChildren(scrolling);
    // Over the row headers' column, which a reader would otherwise pair with
    // the first of the file's columns.
    const corner = element("div", "said");
    corner.setAttribute("role", "columnheader");
    corner.setAttribute("aria-label", rowHeading(shape));
    (order.pinned.length ? pinned : scrolling).prepend(corner);
    // Over the row numbers, the header row's own: the numbers under it count
    // on from it, and it says which row of the file the names are (ADR-0065).
    const header = headerNumber(headerRowRead(pane.side), firstRow);
    const number = text("div", "cell rownumber", header.number);
    number.dataset.testid = `header-number-${pane.side}`;
    number.title = header.title;
    number.setAttribute("aria-hidden", "true");
    pane.head.numbers.replaceChildren(number);
    stitched(
      order.pinned.length ? [pinned, scrolling] : [scrolling],
      HEADER_ROW,
      `head-${pane.side}`,
    );
    pane.head.box.setAttribute(
      "aria-colcount",
      String(colCount(order.pinned.length + order.scrolling.length)),
    );
  }
  floors = roomFor(columns);
  relayout();
  measure();
  // Go to column says what the headers say, so it is drawn again with them:
  // counts that arrive while it is open show in it.
  redrawGoTo?.();
}

/**
 * One row of a pane's grid, drawn as `parts`: the row number, the pinned run
 * and the scrolling run are each a box of their own, because each scrolls — or
 * does not — on its own (ADR-0008). The first is the row, at `index` in the
 * whole grid, and takes the others in, so a screen reader meets one row of
 * cells, in paint order. `name` is unique to the row, and its id (`ownRows`).
 */
function stitched(parts: HTMLElement[], index: number, name: string): void {
  const [row, ...rest] = parts;
  if (!row) {
    return;
  }
  row.id = name;
  row.setAttribute("role", "row");
  row.setAttribute("aria-rowindex", String(index));
  if (rest.length === 0) {
    return;
  }
  rest.forEach((part, at) => {
    part.id = `${name}-${at}`;
    part.setAttribute("role", "none");
  });
  row.setAttribute("aria-owns", rest.map((part) => part.id).join(" "));
}

/**
 * One column's header on one side, in two rows: its name on this side, then
 * this side's [[column type]], how many rows differ in it, whether the two
 * files spell its name differently or read it as different types, and the
 * column's roles.
 *
 * The second row shows the type, the counts, then only what is in force — key,
 * skip, pin, and the sort's arrow — and the ⋮ at its right is the way to
 * change them. The name has its row to itself, so it has the column's whole
 * width; the second row is the one the column's floor is measured from, so a
 * narrow column never cuts any of it. A [[viewer]] draws the same two rows,
 * with no counts or spelling to show.
 *
 * The type word is drawn the same on either grid, and opens that side's
 * [[column stats]]. A side without the column has none.
 */
function headerCell(
  column: Column,
  side: PaneSide,
  index: number,
  shared?: SharedHeader,
): HTMLElement {
  const name = headerName(column, side);
  const cell = element("div", "cell");
  // Named, so Go to column can find this column's header in both panes (32).
  cell.dataset.key = column.key;
  // For the UI suite, which pairs a column's name with its type word by it.
  cell.dataset.testid = "column-header";
  cell.style.width = widthAt(index);
  cell.setAttribute("role", "columnheader");
  // Named for the column alone: what else the header holds is its controls,
  // each a button with a name of its own, and a reader says a column's header
  // on every step along a row. With its number, as the lists say it.
  if (name) {
    cell.setAttribute("aria-label", saidWithNumber(name, shared?.shared));
  }
  const sided = columnMark(column, side);
  if (sided) {
    cell.classList.add(sided);
  }
  markHeader(cell, column, side);
  cell.classList.toggle("numeric", rightAligned(column, side));
  const label = text("span", "name", name);
  label.title = name;
  // A name other columns share: the file's own text, then its number, faint,
  // and the tooltip says which it is and how the bar writes it.
  if (shared) {
    label.replaceChildren(text("span", "spelled", name), text("span", "nth", shared.number));
    label.classList.add("shared");
    label.title = [name, ...shared.lines].join("\n");
  }
  // What the column says of its change, as Go to column says it too. The
  // `+` or `−` shows on the side that has the column. The side without it is
  // hatched.
  const change = changeMarks(shape, counted, column);
  const marks = changeMarkFaces(
    { ...change, sided: sided === "void" ? null : change.sided },
    (mark) => countControl(column, mark),
    true,
  );
  const unread = unreadableMark(column);
  if (unread) {
    marks.push(unread);
  }
  const spelled = spellingIn(shape, column);
  if (spelled) {
    const marker = text("span", "spelling", "Aa");
    marker.title = spellingLabel(spelled);
    marks.push(marker);
  }
  // A column each file reads as a different type: said in both panes, with
  // both types in the tooltip (impeccable-review ticket 12).
  const types = typesIn(shape, column);
  if (types) {
    const said = typesLabel(types);
    const marker = text("span", "typesdiffer", "≠");
    marker.title = said;
    marker.setAttribute("role", "img");
    marker.setAttribute("aria-label", said);
    marks.push(marker);
  }
  if (applied && draft && has(shape, "profile")) {
    roleState(cell, column, name, applied, draft);
  }
  const type = typeOn(column, side);
  const typed = type ? [statsWord(column.key, type)] : [];
  const controls = element("div", "controls");
  const lit = columnControls(column, side).filter((press) => press.classList.contains("on"));
  controls.append(...typed, ...marks, ...lit, columnMenuButton(column, name, side));
  cell.append(label, controls, edge(column));
  return cell;
}

/**
 * What a viewer's header says of a column it could not read (ADR-0042), or
 * nothing. It says *unreadable*, beside the type, and why in the tooltip. A
 * comparison says *not compared* with its change marks (`changeMarkFaces`).
 */
function unreadableMark(column: Column): HTMLElement | undefined {
  if (has(shape, "counts") || column.left_unreadable === null) {
    return undefined;
  }
  const mark = text("span", "changemark unreadable", "unreadable");
  mark.title = unreadableLabel(column.left_unreadable);
  return mark;
}

/** Why a column a file could not read is drawn as it is, as this grid says it; or nothing. */
function unreadableSaid(column: Column): string | null {
  if (has(shape, "counts")) {
    const why = notCompared(column);
    return why === null ? null : `${why}.`;
  }
  return column.left_unreadable === null ? null : unreadableLabel(column.left_unreadable);
}

/**
 * The elements that draw a column's change marks, in the header's order: the
 * counts, *not compared*, then `+` or `−`. The header and Go to column both
 * draw them here, so the two always agree.
 *
 * In a comparison, *not compared* says that a file could not read the column
 * (ADR-0042). It shows in both panes: the pane that could read the column
 * shows values that would otherwise look compared.
 *
 * `count` draws one count. The header's count is a button, and Go to column's
 * count is a label. With `titled`, each mark has its tooltip. Go to column's
 * line has one tooltip for all its parts, so its marks have none.
 */
function changeMarkFaces(
  change: ChangeMarks,
  count: (mark: ColumnMark) => HTMLElement,
  titled: boolean,
): HTMLElement[] {
  const faces = change.counts.map(count);
  if (change.notCompared) {
    const mark = text("span", "unreadable", "not compared");
    if (titled) {
      mark.title = `${change.notCompared}.`;
    }
    faces.push(mark);
  }
  // The orphan row's glyph, so the column says which file has it in more than
  // its colour.
  if (change.sided) {
    faces.push(sidedMark(change.sided, titled));
  }
  for (const face of faces) {
    face.classList.add("changemark");
  }
  return faces;
}

/**
 * Draws a count in `host`: its classes, the sign of what it counts, and its
 * number. The header's count and Go to column's count both draw it here, so
 * the two show one face.
 *
 * A bare number beside a column name could be anything the column contains, so
 * the sign says it is a count of differences without a hover: `≠` for a real
 * one. The sign of the [[unimportant count]] (ADR-0004) is the wave of an
 * unimportant cell, from the one wave drawing in the style sheet
 * (`.wavesign`), in place of a sign in text (ADR-0095's amendment). The wave is
 * its own element, hidden from a screen reader: the count's name says what it
 * counts.
 */
function drawCount(host: HTMLElement, mark: ColumnMark): HTMLElement {
  host.className = `differing ${mark.kind}`;
  if (mark.kind === "minor") {
    const wave = element("span", "wavesign");
    wave.setAttribute("aria-hidden", "true");
    host.append(wave, numeral(mark.count));
  } else {
    host.append(`≠ ${numeral(mark.count)}`);
  }
  return host;
}

/**
 * One of a column's counts, which is also the way to see the rows it counts.
 *
 * A press filters to those rows and borders the number; a second press releases
 * it. Pressed counts on several columns show the rows differing in any of them.
 */
function countControl(column: Column, mark: ColumnMark): HTMLElement {
  const wanted: Filtered = { column: column.key, kind: mark.kind };
  const on = filtered(lens.filter, wanted);
  const press = document.createElement("button");
  press.type = "button";
  drawCount(press, mark);
  press.classList.toggle("on", on);
  press.setAttribute("aria-pressed", String(on));
  press.setAttribute("aria-label", markLabel(mark));
  press.title = `${markLabel(mark)}. ${on ? "Show every difference" : "Show only these rows"}`;
  press.dataset.key = column.key;
  // Both panes draw this count, so the one pressed is found again by its place
  // among them rather than by the first match, which is always the left pane's.
  const among = `.differing.${mark.kind}[data-key="${CSS.escape(column.key)}"]`;
  press.addEventListener("click", () => refilter(press, wanted, among));
  return press;
}

/**
 * A column's count pressed, and its filter put in force on the click.
 *
 * A lens change like a sort, so it is not staged and `relens` keeps the user's
 * place. While a count is pressed, the statuses asked include changed, since
 * the engine shows a count's rows only where changed is asked; the
 * [[status switch]] stands aside and keeps its state, and the release goes
 * back to it (ADR-0108).
 */
function refilter(pressed: HTMLElement, wanted: Filtered, selector: string): void {
  const which = Array.prototype.indexOf.call(document.querySelectorAll(selector), pressed);
  const filter = refiltered(lens.filter, wanted);
  const statuses = counted ? statusesAsked(switched, counted, filter.length > 0) : lens.statuses;
  void relens({ ...lens, filter, statuses });
  buildHead();
  paintBar();
  focusAgain(document.querySelectorAll<HTMLElement>(selector)[which], pressed);
}

/**
 * Every control a column's header in `side`'s pane offers, in the ⋮ menu's
 * groups when the menu does not show the selected columns' group
 * (`selectedColumnsControls`): key and skip when a profile is in hand, which change the comparison;
 * pin and hide, which change the layout; sort; and that side's stats, where
 * its file has the column. Hide is never lit, so putting it before the sort
 * leaves the header at rest as it was.
 */
function columnControlGroups(column: Column, side: PaneSide): HTMLButtonElement[][] {
  return [
    applied && draft && has(shape, "profile") ? roleControls(column, draft) : [],
    [pinControl(column), hideControl(column)],
    sortControls(column),
    typeOn(column, side) ? [statsControl(column)] : [],
  ];
}

/** Every control a column's header in `side`'s pane offers, as one run. */
function columnControls(column: Column, side: PaneSide): HTMLButtonElement[] {
  return columnControlGroups(column, side).flat();
}

/**
 * The ⋮ menu's only group when two or more columns are selected and `column`
 * is one of them: items that act on all the selected columns at once
 * (`selectedColumnsGroup`). Nothing for any other column, whose ⋮ shows its
 * own items.
 */
function selectedColumnsControls(column: Column): HTMLButtonElement[] {
  const group = selectedColumnsGroup({
    selection,
    column: column.key,
    layout: paintOrder.map((one) => one.key),
    pinned: pinnedKeys,
    // Where the one-column role items show (`columnControlGroups`).
    roles: applied && draft && has(shape, "profile") ? groupRoles(draft) : undefined,
  });
  return (group ?? []).map(groupControl);
}

/** The draft's roles for the selected columns' group, and the columns only one file has. */
function groupRoles(edited: Profile): GroupRoles {
  return {
    key: edited.key,
    ignored: edited.ignored,
    oneSided: new Map(
      columns.flatMap((one) => {
        const side = onlyIn(one);
        return side ? [[one.key, { name: one.name, side }] as const] : [];
      }),
    ),
  };
}

/** The file a column is only in, or nothing when both files have it. */
function onlyIn(column: Column): PaneSide | undefined {
  if (column.left_index === null) {
    return "right";
  }
  return column.right_index === null ? "left" : undefined;
}

/**
 * What a selected columns' item says, its glyph (the glyph of its one-column
 * item), its class, and what a press does. A Pin has the class of the
 * one-column Pin, so the menu dims it as it dims that one.
 */
const GROUP_FACE: Record<
  GroupAction,
  {
    word: (item: GroupItem) => string;
    glyph: Icon;
    className: (item: GroupItem) => string;
    run: (item: GroupItem) => void;
  }
> = {
  key: {
    word: ({ keys, undo }) =>
      undo
        ? COLUMN_MENU.removeColumnsFromKey(keys.length)
        : COLUMN_MENU.addColumnsToKey(keys.length),
    glyph: ROLE_FACE.key.glyph,
    className: () => "key",
    run: ({ keys, undo }) => restageAll(keys, undo ? "standard" : "key"),
  },
  ignore: {
    word: ({ keys, undo }) =>
      undo ? COLUMN_MENU.stopIgnoringColumns(keys.length) : COLUMN_MENU.ignoreColumns(keys.length),
    glyph: ROLE_FACE.ignored.glyph,
    className: () => "ignore",
    run: ({ keys, undo }) => restageAll(keys, undo ? "standard" : "ignored"),
  },
  pin: {
    word: ({ keys, undo }) =>
      undo ? COLUMN_MENU.unpinColumns(keys.length) : COLUMN_MENU.pinColumns(keys.length),
    glyph: "pin",
    // Dimmed before a press when the grid has no room for all of them, where
    // the one-column Pin is dimmed only when it has room for none.
    className: ({ keys, undo }) => (undo ? "pin on" : roomToPinAll(keys) ? "pin" : "pin noroom"),
    run: ({ keys, undo }) => repin(keys, undo),
  },
  hide: {
    word: ({ keys }) => COLUMN_MENU.hideColumns(keys.length),
    glyph: "eye-closed",
    className: () => "hide",
    run: ({ keys }) => hide(keys),
  },
};

/**
 * The columns `keys` given the role `given` in one restage of the draft, so
 * the change waits for Apply as one role change does (`roleControls`).
 */
function restageAll(keys: readonly string[], given: Role): void {
  if (draft) {
    restage(keys.reduce((next, key) => withRole(next, key, given), draft));
  }
}

/**
 * One item of the selected columns' group. One the user cannot press is still
 * reached from the keyboard, as a refused Pin is (`refusedPin`): it reads as
 * disabled, its tooltip says why, and a press says why out loud.
 */
function groupControl(item: GroupItem): HTMLButtonElement {
  const face = GROUP_FACE[item.action];
  const press = document.createElement("button");
  press.type = "button";
  press.className = face.className(item);
  press.dataset.label = face.word(item);
  menuGlyph.set(press, face.glyph);
  const why = item.disabled;
  if (why !== undefined) {
    press.setAttribute("aria-disabled", "true");
    press.title = why;
  }
  press.addEventListener("click", () => (why === undefined ? face.run(item) : say(why, true)));
  return press;
}

/** The open column menu, if there is one. */
let columnMenu: HTMLElement | undefined;

/**
 * The ⋮ at the right of a header's second row, which opens the column's menu.
 *
 * The menu is put on the body rather than in the header, because the header is
 * clipped to its own height and the menu is taller than what is left of it.
 */
function columnMenuButton(column: Column, name: string, side: PaneSide): HTMLElement {
  const press = document.createElement("button");
  press.type = "button";
  press.className = "more";
  // Alt+Down on the grid opens the menu; a click still does.
  press.tabIndex = -1;
  press.dataset.key = column.key;
  press.append(icon("more"));
  // Its name is still the mark it was drawn as, now that it is an icon.
  press.setAttribute("aria-label", "⋮");
  const opens = has(shape, "profile")
    ? `Key, skip, pin, sort or hide ${name}`
    : `Pin, sort, hide or count ${name}`;
  press.title = `${opens} (${keysSaid(VIEW_KEYS.columnMenu, onMac())})`;
  press.setAttribute("aria-haspopup", "menu");
  press.setAttribute("aria-expanded", "false");
  press.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = columnMenu?.dataset.key === column.key;
    closeColumnMenu();
    if (!open) {
      // A click has a count; Enter or Space on the ⋮ has none.
      openColumnMenu(column, side, press, event.detail === 0);
    }
  });
  return press;
}

/**
 * The column's controls as a menu under its ⋮, each said in words. When two
 * or more columns are selected and this column is one of them, the menu has
 * only the selected columns' group instead.
 *
 * Focus goes into it as it opens, so a ⋮ pressed from the keyboard leads
 * somewhere the keyboard can go on from (ADR-0009), and back to the ⋮ when
 * Escape closes it. A ⋮ pressed from the keyboard puts focus on the first
 * item; a click puts it on the menu itself, with no item chosen, so the first
 * Down chooses the first item, as in VS Code's own menus.
 */
function openColumnMenu(
  column: Column,
  side: PaneSide,
  anchor: HTMLElement,
  fromKeyboard: boolean,
): void {
  const menu = element("div", "columnmenu");
  menu.dataset.key = column.key;
  menu.setAttribute("role", "menu");
  menu.tabIndex = -1;
  // With the selected columns' group, the menu has only it: every item then
  // acts on all the selected columns. To act on one column, the user selects
  // only that column.
  const selectedGroup = selectedColumnsControls(column);
  const groups = selectedGroup.length > 0 ? [selectedGroup] : columnControlGroups(column, side);
  for (const group of groups.filter((group) => group.length > 0)) {
    if (menu.childElementCount > 0) {
      const rule = element("div", "rule");
      rule.setAttribute("role", "separator");
      menu.append(rule);
    }
    for (const press of group) {
      // Its glyph is the mark its action sets on the header, where the header has
      // one (a role, a pin, a sort), so the menu teaches what those marks mean.
      // Hide and Stats set no mark, so they have a glyph of their own. A screen
      // reader does not hear the glyph; it reads the words.
      const glyph = menuGlyph.get(press);
      press.replaceChildren(...(glyph ? [icon(glyph)] : []), press.dataset.label ?? press.title);
      // Every entry is a bare verb for what pressing it does — "Remove from Key",
      // "Unpin" — so none is ticked: a tick beside an action reads as the
      // state. The ⋮ already says which column, so no entry names it.
      press.removeAttribute("aria-pressed");
      // No tooltip on an item that can be pressed, as in VS Code's own menus: its
      // words say what it does, and its aria-label still names the column. One
      // that cannot be pressed keeps a tooltip that says why.
      if (refusedPin(press)) {
        press.title = NO_ROOM_TO_PIN;
      } else if (!press.disabled && press.getAttribute("aria-disabled") !== "true") {
        press.removeAttribute("title");
      }
      press.setAttribute("role", "menuitem");
      press.addEventListener("click", () => closeColumnMenu());
      menu.append(press);
    }
  }
  document.body.append(menu);
  placeMenu(menu, anchor);
  // Down and Up walk the items, past the disabled ones.
  walkMenu(menu, "button:not(:disabled)");
  leftCloses(menu, closeColumnMenu);
  columnMenu = menu;
  menuOpener = anchor;
  // Kept showing while its menu is open, when the pointer has left the header.
  anchor.classList.add("open");
  anchor.setAttribute("aria-expanded", "true");
  const first = fromKeyboard ? menu.querySelector<HTMLElement>("button:not(:disabled)") : null;
  (first ?? menu).focus({ preventScroll: true });
}

/**
 * A menu in the page put under the left edge of `anchor`, and kept on
 * screen: near the window's right edge, it opens leftward.
 */
function placeMenu(menu: HTMLElement, anchor: HTMLElement): void {
  const at = anchor.getBoundingClientRect();
  menu.style.top = `${at.bottom + 2}px`;
  menu.style.left = `${at.left}px`;
  const over = menu.getBoundingClientRect().right - window.innerWidth + 4;
  if (over > 0) {
    menu.style.left = `${Math.max(4, at.left - over)}px`;
  }
}

/**
 * Tabbing out of a menu is leaving it, as a click elsewhere is: `close` runs
 * where the focus goes out of `menu`, and not to a place that `stays` keeps.
 */
function leftCloses(
  menu: HTMLElement,
  close: () => void,
  stays: (to: Element | null) => boolean = () => false,
): void {
  menu.addEventListener("focusout", (event) => {
    const to = event.relatedTarget as Element | null;
    if (!menu.contains(to) && !stays(to)) {
      close();
    }
  });
}

/**
 * Down and Up walk a menu's items, `items` a selector of them, round from the
 * last to the first. From the menu itself, with no item chosen, Down chooses
 * the first. Enter or Space on an item is the button's own click.
 */
function walkMenu(menu: HTMLElement, items: string): void {
  menu.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    event.preventDefault();
    const each = Array.from(menu.querySelectorAll<HTMLElement>(items));
    const at = each.indexOf(document.activeElement as HTMLElement);
    each[cycled(at, each.length, event.key === "ArrowDown" ? 1 : -1)]?.focus({
      preventScroll: true,
    });
  });
}

/**
 * The glyph each column control draws before its words in the ⋮ menu. It is
 * set with the control, as an `Icon`, so a glyph with no drawing fails the
 * type check.
 */
const menuGlyph = new WeakMap<HTMLElement, Icon>();

/** Why a pin is refused: said when it is pressed, and on the menu's dimmed Pin. */
const NO_ROOM_TO_PIN = "No room to pin another column: the grid needs one left to scroll.";

/**
 * A Pin that the grid has no room for, which the menu dims: no room for any
 * column (`body.nopin`), or for all the selected columns of a group's Pin
 * (`noroom`). It is not disabled, so a press still says the refusal out loud.
 */
function refusedPin(press: HTMLElement): boolean {
  return (
    (app.classList.contains("nopin") || press.classList.contains("noroom")) &&
    press.classList.contains("pin") &&
    !press.classList.contains("on")
  );
}

/** The ⋮ the open menu came from, which Escape gives focus back to. */
let menuOpener: HTMLElement | undefined;

/** The grid that Alt+Down opened the menu from, which Escape gives focus back to instead. */
let menuGrid: HTMLElement | undefined;

/**
 * Alt+Down on a focused grid: the ⋮ menu of the active cell's column, or else
 * of the selected header, with the first item focused. Nothing when the grid
 * has neither. Whether the key was taken.
 */
function columnMenuKeyed(event: KeyboardEvent): boolean {
  const pane = focusedPane();
  // No default VS Code key takes Alt+Down from a focused webview. Checked in
  // the default keybindings of VS Code 1.143.1 (Linux, macOS and Windows): each
  // of the 13 Alt+Down bindings has a `when` that is false in a webview. They
  // need a text editor, a list, a terminal, a notebook, a quick pick, a history
  // input, a hover, a modal editor or the SCM input.
  if (
    !pane ||
    event.key !== "ArrowDown" ||
    modifiersHeld(event) !== "alt" ||
    columnMenu ||
    kindsMenu ||
    goPanel
  ) {
    return false;
  }
  const key = menuColumn(selection);
  const column = columns.find((one) => one.key === key);
  const anchor =
    key === undefined
      ? null
      : pane.head.box.querySelector<HTMLElement>(`.more[data-key="${CSS.escape(key)}"]`);
  if (!column || !anchor) {
    return false;
  }
  closeColumnMenu();
  openColumnMenu(column, pane.side, anchor, true);
  menuGrid = pane.head.box;
  return true;
}

function closeColumnMenu(): void {
  menuOpener?.classList.remove("open");
  menuOpener?.setAttribute("aria-expanded", "false");
  columnMenu?.remove();
  columnMenu = undefined;
  menuOpener = undefined;
  menuGrid = undefined;
}

/** The open Go to column search, if there is one. */
let goPanel: HTMLElement | undefined;

/**
 * The grid's offset when Go to column opened. Lighting a line scrolls the grid
 * to its column, and closing the list with no choice puts this offset back.
 * Nothing while the list is closed, and nothing once a column is chosen, which
 * keeps the new place.
 */
let goHome: number | undefined;

/**
 * The column that the lit line of an open column list names: Go to column's
 * or the filter's `[` list. The grid lights it, so the user sees which column
 * Enter will pick. Nothing while no list is open.
 */
let litColumn: string | undefined;

/**
 * Light `key`'s column in the grid, or nothing (`undefined`): its header and
 * its cells, in each pane that draws it. One function for both lists and both
 * tabs. A hidden column has no header or cells, so nothing lights for it. On
 * the side of a comparison that has no such column, the CSS keeps the void
 * cells dark.
 */
function lightColumn(key: string | undefined): void {
  if (key === litColumn) {
    return;
  }
  litColumn = key;
  markGrid();
}

/**
 * The column the filter's `[` list has lit, which `placeEdgeMarks` marks at a
 * pane's edge while it is off the screen. Nothing while the list is closed.
 */
let edgeColumn: string | undefined;

/** Each pane's edge mark, by side, made the first time one shows. */
const edgeMarks = new Map<PaneSide, HTMLElement>();

/**
 * Mark the edge of each pane past which `key`'s column is, or take the marks
 * away (`undefined`). The filter's `[` list calls it with its lit line. That
 * list does not move the grid, because the user is writing a filter, so the
 * mark names the column and points to it. Go to column scrolls instead.
 */
function markEdges(key: string | undefined): void {
  edgeColumn = key;
  placeEdgeMarks();
}

/**
 * The edge marks, again for where the panes are now: at the left or right
 * edge of each pane where the column is off the screen (`offEdge`), and in no
 * pane where it shows or is not drawn. A slide calls it, so the mark goes when
 * the user scrolls the column on the screen. The mark is not a control and
 * never takes the focus from the filter box.
 */
function placeEdgeMarks(): void {
  const key = edgeColumn;
  // The usual case, on every slide: no list open, so nothing to measure.
  if (key === undefined) {
    edgeMarks.forEach((mark) => mark.remove());
    return;
  }
  const place = paintOrder.findIndex((column) => column.key === key);
  const at = columns.findIndex((column) => column.key === key);
  // The same name in every pane, so it is drawn once and cloned into each.
  const named =
    at < 0 ? undefined : columnName(listSpellings(columns[at]), at, sharedByKey(columns).get(key));
  for (const pane of panes) {
    const edge =
      named === undefined
        ? null
        : offEdge(
            place,
            order.pinned.length,
            pinned(offset, travel(pane.rail)),
            pane.body.clip.clientWidth,
            scrollingRun,
          );
    let mark = edgeMarks.get(pane.side);
    if (edge === null || named === undefined) {
      mark?.remove();
      continue;
    }
    if (!mark) {
      mark = element("div", "edgemark");
      mark.dataset.testid = "edge-mark";
      mark.setAttribute("aria-hidden", "true");
      edgeMarks.set(pane.side, mark);
    }
    mark.classList.toggle("left", edge === "left");
    mark.classList.toggle("right", edge === "right");
    mark.replaceChildren(
      text("span", "edgearrow", edge === "left" ? "←" : "→"),
      named.cloneNode(true),
    );
    pane.head.clip.append(mark);
  }
}

/**
 * Go to column, in the bar: the way across a wide file that is not scrolling.
 *
 * On the bar rather than on a header, because the column it is for is the one
 * that is not on screen. A grid feature, so a [[viewer]] and a comparison draw
 * the same button and it does the same thing in both — which in a comparison
 * means moving both [[pane]]s, since they share one offset (ADR-0021).
 */
function goToControl(): HTMLElement | undefined {
  if (columns.length === 0) {
    return undefined;
  }
  const press = button("", "lensbutton goto", () => {
    const open = goPanel !== undefined;
    closeGoTo();
    if (!open) {
      openGoTo(press);
    }
  });
  labelled(press, "goto", GO_TO);
  press.setAttribute("aria-haspopup", "dialog");
  press.setAttribute("aria-expanded", String(goPanel !== undefined));
  press.setAttribute("aria-describedby", barCard.id);
  // By the one card rule: on the Rows page, what it does and its key
  // (ADR-0093); on the Columns page, where it works (`rowsOnlyCard`).
  barHovers.push(
    hoverCard(press, {
      show: () => {
        const card =
          page === "rows"
            ? { heading: GO_TO, says: [GO_TO_SAYS, keysLine(TAB_KEYS.goToColumn, onMac())] }
            : rowsOnlyCard(GO_TO);
        return openIconCard(press, card.heading, card.says);
      },
      hide: hideBarCard,
    }),
  );
  pageGoTo(press);
  return press;
}

/** Go to column's name: its label and its card's heading. */
const GO_TO = "Go to column";

/** What Go to column's card says under its name. */
const GO_TO_SAYS = "Finds a column by name and brings it into view.";

/** Go to column for the page on screen: on, on the Rows page; dim in its place on the Columns page. */
function pageGoTo(press: HTMLButtonElement): void {
  press.disabled = page !== "rows";
}

/**
 * *Go to Column*, from its key or the palette (ADR-0093): the search open with
 * the cursor in it, as a click opens it. Where it is open, the cursor goes back
 * to its box. On the Columns page, where the button is dim, nothing.
 */
function goToCommand(): void {
  const press = goButton();
  if (press === null || press.disabled) {
    return;
  }
  closeBarCards();
  if (goPanel === undefined) {
    return openGoTo(press);
  }
  goPanel.querySelector<HTMLInputElement>(".gotobox")?.focus({ preventScroll: true });
}

/**
 * The search, open under its button: a box to type in and the names that hold
 * what was typed.
 *
 * Every column is listed before anything is typed, hidden ones included — the
 * list is the file's columns as much as it is a search, and a [[hidden column]]
 * the user cannot see is exactly the one they are looking for (34). Placed on
 * the body and positioned like the column menu, for the same reason: the bar is
 * not tall enough to hold it.
 */
function openGoTo(anchor: HTMLElement): void {
  const panel = element("div", "gotopanel");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Go to column");
  const box = document.createElement("input");
  box.type = "text";
  box.className = "gotobox";
  box.placeholder = "Column name";
  box.setAttribute("aria-label", "Column name");
  const list = element("div", "gotolist");
  list.setAttribute("role", "listbox");
  const hits = (): HTMLElement[] => Array.from(list.querySelectorAll<HTMLElement>(".gotohit"));
  // One line is lit at a time. Enter opens the lit line. The pointer and the
  // arrow keys move the lit line, so a click and Enter open the same column.
  let lit = 0;
  // True where the pointer lit the line: Down and Up from the box then start at
  // the lit line, not above the first line.
  let pointed = false;
  // The lit line's column is lit in the grid too (`lightColumn`). With
  // `scroll`, the grid also scrolls to it where it is off the screen.
  const light = (at: number, scroll = true): void => {
    lit = at;
    lightLine(hits(), at);
    const key = hits()[at]?.dataset.key;
    lightColumn(key);
    if (scroll && key !== undefined) {
      scrollToColumn(key);
    }
  };
  // `redrawn` is a list drawn again under the user (`redrawGoTo`). It keeps the
  // lit line (by its column) and the focus. Only `scroll` moves the grid: the
  // list as it opens, or drawn again, does not.
  const repaint = (redrawn = false, scroll = !redrawn): void => {
    const litBefore = redrawn ? hits()[lit] : undefined;
    // The focus comes back to the lit line only where it was on that line.
    const was = document.activeElement;
    const focused = litBefore !== undefined && litBefore === was;
    const found = matching(columns, box.value);
    const places = new Map(columns.map((column, place) => [column.key, place]));
    const shared = sharedByKey(columns);
    list.replaceChildren(
      ...found.map((column, at) => {
        const press = button("", "gotohit", () => goToColumn(column.key));
        foundLabel(press, column, places.get(column.key) ?? 0, shared.get(column.key));
        press.setAttribute("role", "option");
        press.dataset.key = column.key;
        press.addEventListener("pointermove", () => {
          pointed = true;
          if (lit === at) {
            return;
          }
          light(at);
          // Where the arrows put the focus on a line, the focus goes to the
          // line the pointer lit. Enter there then opens the lit line too.
          if (hits().includes(document.activeElement as HTMLElement)) {
            press.focus({ preventScroll: true });
          }
        });
        return press;
      }),
    );
    if (found.length === 0) {
      list.append(text("div", "gotonone", "No column of that name"));
    }
    // New text lights the first match. A list drawn again keeps its lit line.
    const litAfter = found.findIndex((column) => column.key === litBefore?.dataset.key);
    pointed &&= litAfter >= 0;
    light(Math.max(litAfter, 0), scroll);
    if (focused && litAfter >= 0) {
      focusAgain(hits()[litAfter], was);
    }
  };
  goHome = offset;
  repaint(false, false);
  redrawGoTo = () => repaint(true);
  box.addEventListener("input", () => repaint());
  box.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      // Enter opens the lit line, so a name typed in full needs no arrow keys
      // and no mouse.
      hits()[lit]?.click();
    }
  });
  // Down and Up move the focus and the lit line. Up from the first line goes
  // back to the box. Enter on a line is the button's own click.
  panel.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    event.preventDefault();
    const all = hits();
    const focused = all.indexOf(document.activeElement as HTMLElement);
    // From the box, the arrows start at the line the pointer lit.
    const at = focused < 0 && pointed ? lit : focused;
    const to = stepped(at, all.length, event.key === "ArrowDown" ? 1 : -1);
    const target = to < 0 ? box : all[to];
    pointed = false;
    light(Math.max(to, 0));
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  });
  panel.append(box, list);
  const at = anchor.getBoundingClientRect();
  panel.style.top = `${at.bottom + 2}px`;
  panel.style.left = `${at.left}px`;
  document.body.append(panel);
  // As wide as its widest line (CSS), measured once with every column listed
  // and then fixed: typing does not change the width under the pointer.
  panel.style.width = `${Math.ceil(panel.getBoundingClientRect().width)}px`;
  // Kept on screen, as the column menu is: the bar's controls are at the right
  // edge, where a panel this wide would otherwise hang off it.
  const over = panel.getBoundingClientRect().right - window.innerWidth + 4;
  if (over > 0) {
    panel.style.left = `${Math.max(4, at.left - over)}px`;
  }
  goPanel = panel;
  box.focus({ preventScroll: true });
  anchor.setAttribute("aria-expanded", "true");
}

/**
 * The type part of a Go to column line: the header's one word, or where the
 * two files type the column differently, both (left / right) in full ink with
 * a faint slash. Empty where the column has no type, so the line keeps its
 * four parts. The line's accessible name says the type, and no part of the line
 * has a tooltip.
 */
function foundType(type: FoundLine["type"]): HTMLElement {
  if (type === null) {
    return element("span", "gototype");
  }
  if (typeof type === "string") {
    const word = typeBadge(type, "gototype");
    word.removeAttribute("title");
    return word;
  }
  const both = element("span", "gototype differ");
  both.append(
    typeLabel(type.left).label,
    text("span", "slash", " / "),
    typeLabel(type.right).label,
  );
  return both;
}

/**
 * The part of a Go to column line that shows what is in force on the column,
 * with the header's own glyphs in the header's order: the key or the skip
 * glyph (a key the engine proposed faded, as its header fades it), then the
 * pin, then the sort arrow with its priority once more than one column is
 * sorted. Empty where nothing is in force, so the line keeps its four parts.
 */
function foundInForce(inForce: InForce): HTMLElement {
  const part = element("span", "gotoinforce");
  if (inForce.role) {
    const role = element("span", inForce.proposed ? "role proposed" : "role");
    role.append(icon(ROLE_FACE[inForce.role].glyph));
    part.append(role);
  }
  if (inForce.pinned) {
    part.append(icon("pin"));
  }
  if (inForce.sort) {
    const sort = element("span", "sort");
    sort.append(icon(inForce.sort.direction), `${inForce.sort.priority ?? ""}`);
    part.append(sort);
  }
  return part;
}

/**
 * Go to column's list drawn again with the columns and counts there are now,
 * where the panel is open; set by `openGoTo`.
 */
let redrawGoTo: (() => void) | undefined;

/**
 * The spellings Go to column and the edge mark say a column by
 * (`spellingsOf`): both files' where both are drawn and spell it differently.
 */
function listSpellings(column: Column): string[] {
  const spelled = spellingIn(shape, column);
  return spellingsOf(spelled?.left ?? column.name, spelled?.right);
}

/**
 * How one column is listed, in four parts that line up down the list:
 *
 * 1. Its name, with both spellings where the two files differ, so a column
 *    found by the name on the right pane's header is shown under it.
 * 2. Its [[column type]] (`foundLine`), as the header says it. Thus `total`
 *    the text and `total` the number are different before the user chooses
 *    one. Where the two files differ, both types (`foundType`).
 * 3. Its change marks, as the header draws them (`changeMarkFaces`). A viewer
 *    has none.
 * 4. What is in force on it, as its header shows it at rest (`foundInForce`):
 *    in a comparison its role in the applied profile, never the draft; then
 *    the pin and the sort, in the viewer and the comparison.
 *
 * A name that other columns share has its number after it (`shared`).
 *
 * One function for the viewer and the comparison: the grid's shape decides
 * what there is to show. The marks are labels, not buttons: the line is the
 * one button. Its accessible name says all four in words. It has no tooltip.
 */
function foundLabel(
  press: HTMLElement,
  column: Column,
  place: number,
  shared: Shared | undefined,
): void {
  const spellings = listSpellings(column);
  const line = foundLine(shape, counted, column, { pins: pinnedKeys, sort: lens.sort, applied });
  const type = foundType(line.type);
  const status = element("span", "gotostatus");
  status.append(
    ...changeMarkFaces(line.marks, (mark) => drawCount(element("span", ""), mark), false),
  );
  press.append(columnName(spellings, place, shared), type, status, foundInForce(line.inForce));
  const said = foundSaid(columnLabel(spellings, place, shared).said, line);
  press.setAttribute("aria-label", said);
}

/**
 * A header's type word, which is also the one-click way to its column's
 * [[column stats]]: underlined when its header shows its ⋮, with the ⋮'s
 * hover fill under the pointer, and said so in its tooltip, so it looks
 * pressable when the user looks at its column
 * (look-and-feel ticket 24, impeccable-review ticket 22). A click opens the
 * Columns page at its column, with the [[column details]] open (ADR-0109).
 * It takes no width the word did not already.
 */
function statsWord(key: string, type: ColumnType): HTMLElement {
  const word = typeBadge(type, "type statsword");
  word.title = `${typeLabel(type).title} · click to show in Columns`;
  const glyph = typeGlyph(type);
  if (glyph) {
    word.prepend(glyph);
  }
  word.addEventListener("click", (event) => {
    event.stopPropagation();
    showColumnsAt(key);
  });
  return word;
}

/** *Show in Columns*, in a column's ⋮: what the type word does, for whoever looks in the menu or has the keyboard. */
function statsControl(column: Column): HTMLButtonElement {
  const press = button(COLUMN_MENU.showInColumns, "stats", () => showColumnsAt(column.key));
  press.title = COLUMN_MENU.showInColumns;
  press.dataset.label = COLUMN_MENU.showInColumns;
  menuGlyph.set(press, "graph");
  return press;
}

/**
 * The Columns page, opened at the column `key` (ADR-0109). The focus that was
 * on the grid or in the ⋮ goes to the page's first table, as the Rows page is
 * gone.
 */
function showColumnsAt(key: string): void {
  const held =
    columnMenu?.contains(document.activeElement) === true ||
    panes.some((pane) => pane.head.box === document.activeElement);
  showPageKeepingFocus(held, "columns", focusColumns, key);
}

/**
 * The search closed, and its button put back as it was.
 *
 * The button is looked up rather than remembered: the bar is repainted whenever
 * what it says changes — a read finishing, the hidden columns' count moving —
 * and the button held from opening time would by then be a detached node, whose
 * `aria-expanded` nothing reads and whose focus goes to the page.
 */
function closeGoTo(): void {
  goPanel?.remove();
  goPanel = undefined;
  redrawGoTo = undefined;
  lightColumn(undefined);
  if (goHome !== undefined) {
    offset = goHome;
    goHome = undefined;
    slide();
  }
  goButton()?.setAttribute("aria-expanded", "false");
}

/**
 * *Read As…*, from its key or the palette (ADR-0093): what a click on *Read
 * as* does. A closed panel opens, with the focus on its first field. An open
 * panel closes, and the focus goes to the button, as a click puts it there.
 * Where the bar has no *Read as*, nothing.
 */
function readAsCommand(): void {
  const press = optionsButton();
  if (press === null) {
    return;
  }
  closeBarCards();
  if (optionsShown) {
    press.click();
    optionsButton()?.focus({ preventScroll: true });
    return;
  }
  press.click();
  optionsPanel
    .querySelector<HTMLElement>("input:not(:disabled), select:not(:disabled)")
    ?.focus({ preventScroll: true });
}

/**
 * *Refresh*, from its key or the palette (ADR-0093): what a click on the bar's
 * refresh does. While it is off or reading, or where the bar has none (a
 * notebook's output), nothing.
 */
function refreshCommand(): void {
  const press = bar.querySelector<HTMLButtonElement>("button.read");
  if (press === null || press.disabled) {
    return;
  }
  closeBarCards();
  press.click();
}

/** The bar's *Read as* button as it stands now, which a repaint may have replaced. */
function optionsButton(): HTMLButtonElement | null {
  return bar.querySelector<HTMLButtonElement>(".lensbutton.options");
}

/** The bar's Go to column button as it stands now, which a repaint may have replaced. */
function goButton(): HTMLButtonElement | null {
  return bar.querySelector<HTMLButtonElement>(".lensbutton.goto");
}

/**
 * The column chosen: brought back if it was hidden, scrolled to, flashed, and
 * selected as a click on its header would select it (ADR-0039).
 *
 * The order matters — a hidden column has no place in the paint order to be
 * scrolled to, so it is unhidden first and the grid rebuilt around it, and only
 * then is the offset worked out over the layout that now holds it.
 */
function goToColumn(key: string): void {
  // Chosen, so the grid keeps the place the lit line scrolled it to.
  goHome = undefined;
  closeGoTo();
  const back = unhiding(hiddenKeys, quietHidden.hidden, key);
  if (back.hidden.length !== hiddenKeys.length || (back.quiet && !showQuiet)) {
    hiddenKeys = back.hidden;
    showQuiet ||= back.quiet;
    rehide(true);
  }
  if (!scrollToColumn(key)) {
    return;
  }
  flashColumn(key);
  reselect(
    arriving(
      selection,
      key,
      paintOrder.map((column) => column.key),
    ),
  );
}

/**
 * Scroll the grid sideways, in every pane, just far enough to show `key`'s
 * column. A column on the screen, or pinned, does not move the grid. False for
 * a hidden column, which has no place in the grid to scroll to.
 */
function scrollToColumn(key: string): boolean {
  const place = paintOrder.findIndex((column) => column.key === key);
  if (place < 0) {
    return false;
  }
  // The clipping box rather than the pane, and the narrower of the two, exactly
  // as a difference's reveal measures it: one offset has to land the column
  // inside both panes, and the pinned run is not scrolled into.
  const room = Math.min(...panes.map((pane) => pane.body.clip.clientWidth));
  offset = goSideways(place, order.pinned.length, offset, room, scrollingRun);
  slide();
  return true;
}

/**
 * The column's header, lit for a moment in both panes.
 *
 * A jump that only moved the grid leaves the user reading headers to find which
 * column they asked for (32). The class is dropped when the animation ends, so
 * a second jump to the same column flashes again rather than doing nothing.
 */
function flashColumn(key: string): void {
  const among = `.headers .cell[data-key="${CSS.escape(key)}"]`;
  document.querySelectorAll<HTMLElement>(among).forEach((cell) => {
    cell.classList.remove("found");
    // Read back, so the browser starts the animation again rather than seeing
    // a class that was never away.
    void cell.offsetWidth;
    cell.classList.add("found");
    cell.addEventListener("animationend", () => cell.classList.remove("found"), { once: true });
  });
}

/**
 * What a header says about its column's role, at rest.
 *
 * Two profiles, and the header shows both: its own class is the role *in force*,
 * because that is what the cells under it were compared under, and the toggles
 * show the *draft*, because that is what the user just clicked. Where the two
 * disagree the column is staged and carries the staged rule — which costs no
 * width, and so is the one mark ADR-0009's header can take on every column. A
 * key nobody chose is dashed, so a mis-proposal is visibly ours (ADR-0013).
 */
function roleState(
  cell: HTMLElement,
  column: Column,
  name: string,
  inForce: Profile,
  edited: Profile,
): void {
  const now = roleOf(inForce, column.key);
  cell.classList.add(`role-${now}`);
  if (staged(inForce, edited, column.key)) {
    cell.classList.add("staged");
    cell.title =
      `${name} is staged as ${roleWord(roleOf(edited, column.key))} and is still ` +
      `${roleWord(now)} in the comparison on screen. Apply to recompute.`;
  } else if (proposedKey(inForce, column.key)) {
    cell.classList.add("proposed");
    cell.title =
      `${name} is the key Captain Grid proposed: unique and filled on both sides, and ` +
      `shared between them. Nobody chose it; setting any role makes the key yours.`;
  }
}

/** A role as the header's tooltip says it. */
function roleWord(role: Role): string {
  return role === "standard"
    ? "compared normally"
    : `a ${role === "key" ? "key" : "ignored column"}`;
}

/**
 * The two role toggles in a column's header: key, and skip (ADR-0009).
 *
 * Each shows the draft, and pressing the one already lit puts the column back
 * to standard. The two are one role between them, so lighting one puts the
 * other out (ADR-0004). A lit toggle shows at rest and an unlit one on hover or
 * focus, which is the pin's rule and for the pin's reason: what is true of the
 * column is shown, what is merely possible is offered.
 *
 * Only a column both files have can be a key — a key only one side has cannot
 * join anything — so a one-sided column is offered skip alone.
 */
function roleControls(column: Column, edited: Profile): HTMLButtonElement[] {
  const role = roleOf(edited, column.key);
  const name = column.name;
  // The lit one is named for what pressing it undoes, not for the standard
  // role it leaves the column in. Its tooltip says what is `held` first: a lit
  // role is a fact about the column before it is a control.
  const offered: Array<{
    given: Role;
    word: Icon;
    held: string;
    label: [string, string];
    title: [string, string];
  }> = [
    {
      given: "ignored",
      word: ROLE_FACE.ignored.glyph,
      held: `${ROLE_FACE.ignored.word}: ${name}'s differences count as unimportant`,
      label: [COLUMN_MENU.ignore, COLUMN_MENU.stopIgnoring],
      title: [
        `Ignore ${name}: still compared, its differences count as unimportant`,
        `Stop ignoring ${name}`,
      ],
    },
  ];
  if (onlyIn(column) === undefined) {
    offered.unshift({
      given: "key",
      word: ROLE_FACE.key.glyph,
      held: `${ROLE_FACE.key.word}: rows are paired by ${name}`,
      label: [COLUMN_MENU.addToKey, COLUMN_MENU.removeFromKey],
      title: [`Add ${name} to key`, `Remove ${name} from key`],
    });
  }
  return offered.map(({ given, word, held, label, title }) => {
    const lit = role === given;
    const press = document.createElement("button");
    press.type = "button";
    press.className = lit ? `role ${word} on` : `role ${word}`;
    press.append(icon(word));
    press.dataset.label = label[Number(lit)];
    menuGlyph.set(press, word);
    press.setAttribute("aria-label", title[Number(lit)]);
    press.title = lit ? `${held}. ${title[1]}` : title[0];
    press.setAttribute("aria-pressed", String(lit));
    press.addEventListener("click", () =>
      // The draft as it is at the click, not as it was when the header was
      // built: a sheet picked since does not rebuild the header.
      restage(withRole(draft ?? edited, column.key, lit ? "standard" : given)),
    );
    return press;
  });
}

/**
 * A change to the draft: shown everywhere it shows, and nothing recomputed.
 *
 * This is the click ADR-0013 is about. The header is rebuilt because the
 * toggles and the staged rule are on it; the grid is not, because nothing
 * under it has changed yet.
 */
function restage(next: Profile): void {
  draft = next;
  buildHead();
  paintStage();
  paintBar();
}

/**
 * Everything the draft would change, named: roles and rules, then how each file is read.
 */
function waitingChanges(inForce: Profile, edited: Profile): ChangeLine[] {
  return [
    ...changes(inForce, edited, columns),
    ...(files ? sourceChanges(inForce, edited, files, firstRow).map(alone) : []),
  ];
}

/**
 * The strip over the grid: what is staged, or that it is being applied.
 *
 * Nothing at all while the draft is the profile in force, so its presence is
 * the signal. While an apply runs, under its ghost, it says the rows come
 * back when it lands and offers the one thing left to press; while changes wait it names them and
 * offers the apply, with the keys beside the buttons (ADR-0013). What the
 * changes will cause, such as a lost key, is said first, in bold, and is not counted.
 */
function paintStage(): void {
  if (!has(shape, "profile")) {
    return;
  }
  const waiting = applied && draft ? waitingChanges(applied, draft) : [];
  if (!applying && !waiting.length) {
    stage.hidden = true;
    stage.replaceChildren();
    return;
  }
  stage.hidden = false;
  stage.classList.toggle("busy", applying);
  if (applying) {
    const again = sent !== undefined && draft !== undefined && !sameProfile(draft, sent);
    stage.replaceChildren(
      text("span", "stagesaid", "Recomputing. The rows come back once the new result lands."),
      ...(again ? [button("Apply again", "apply", () => staging("apply"))] : []),
      button("Cancel", "", () => staging("cancel")),
      text("span", "keys", again ? `${applyKeys()} applies again · Esc cancels` : "Esc cancels"),
    );
    return;
  }
  const said = element("span", "stagesaid");
  if (waiting.length) {
    const { consequence, said: lines, every, count } = changesSaid(waiting);
    said.append(
      ...(consequence ? [text("b", "consequence", consequence), " "] : []),
      text("b", "", `${countOf(count, "change")} staged.`),
      ` The rows below were compared before ${count === 1 ? "it" : "them"}: `,
      text("span", "waiting", lines),
    );
    said.title = every.join("\n");
  }
  const apply = button("Apply", "apply", () => staging("apply"));
  apply.disabled = busy;
  stage.replaceChildren(
    said,
    button("Revert", "", () => staging("revert")),
    apply,
    text("span", "keys", `${applyKeys()} applies`),
  );
}

/**
 * One of the staged profile's three acts, from a button, a key or the palette.
 *
 * An apply sends the draft whole, and only when there is something in it and
 * nothing else is running; a revert takes the applied profile back and
 * recomputes nothing, because nothing had been applied; a cancel asks the host
 * to stop the apply and leaves the draft staged, because cancelling an apply is
 * not changing one's mind about what was set.
 */
function staging(action: StageAction): void {
  if (!applied || !draft || !has(shape, "profile")) {
    return;
  }
  if (action === "cancel") {
    if (applying) {
      host.postMessage({ type: "cancelApply" });
      applying = false;
      sent = undefined;
      unghostApply();
      paintStage();
      paintBar();
    }
    return;
  }
  if (!waitingChanges(applied, draft).length) {
    return;
  }
  if (action === "revert") {
    return applying ? undefined : restage(applied);
  }
  // Applying again while one runs is allowed when there is something new to
  // send: the host cancels the running one by its request id (ADR-0013), so
  // the user who staged one more column mid-wait does not have to cancel first.
  if (busy || (applying && sent !== undefined && sameProfile(draft, sent))) {
    return;
  }
  // The roles this layout could not place go back out with the draft, so what
  // the engine is asked to apply is the user's whole profile and not the part
  // of it this pair of files happens to be able to hold. The draft is reset to
  // the settled profile whenever an alignment lands (`open`), so it has never
  // held them; sending the draft alone would write a saved key away on an apply
  // the user pressed about a rule. The engine drops them again and says so
  // again, which is what the host writes back.
  const applies = waitingChanges(applied, draft);
  host.postMessage({
    type: "apply",
    profile: remembered(draft, droppedRoles),
    changes: applies,
  });
  // The draft as the user staged it, because this is what a later edit is
  // compared against to decide whether anything new is waiting.
  sent = draft;
  applying = true;
  // An apply sent again over a running one keeps the ghost already standing,
  // on its clock: taken away, the stale rows would show until a new one faded in.
  ghostApply(applies, Date.now());
  paintStage();
  paintBar();
}

/**
 * The bar's keys that a notebook's output reads itself, as VS Code cannot bind
 * a key to an output (ADR-0093): each chord, and the message its command sends
 * a tab, which the page answers as it answers the tab's.
 */
const OUTPUT_KEYS: readonly (readonly [string, ToView])[] = [
  [TAB_KEYS.focusFilter, { type: "focusFilter" }],
  [TAB_KEYS.clearFilter, { type: "clearFilter" }],
  [TAB_KEYS.switchPage, { type: "page", page: "other" }],
  [TAB_KEYS.goToColumn, { type: "goToColumn" }],
  [TAB_KEYS.readAs, { type: "readAs" }],
  [TAB_KEYS.saveShownRows, { type: "saveAs" }],
  [TAB_KEYS.nextMatch, { type: "stepMatch", direction: "next" }],
  [TAB_KEYS.previousMatch, { type: "stepMatch", direction: "previous" }],
];

/**
 * The keys the staged profile answers to, while the tab has focus.
 *
 * Bound here rather than as VS Code keybindings, because a webview hears a key
 * before the workbench does; the palette has the same three by name. The apply
 * is the platform's commit chord, which a text box does not otherwise use, and
 * escape cancels only while there is something to cancel.
 */
function keyed(event: KeyboardEvent): void {
  if (copyKeyed(event)) {
    return;
  }
  // Before anything else Escape does, so one press does not also clear the selection.
  if (event.key === "Escape" && peek) {
    event.preventDefault();
    return closePeek(true);
  }
  if (event.key === "Escape" && kindsMenu) {
    event.preventDefault();
    // Focus first, as for the ⋮ menu: a control focused after the menu left the page stays unfocused.
    kindsButtonShown()?.focus({ preventScroll: true });
    return closeKindsMenu();
  }
  if (firstKeyed(event)) {
    return event.preventDefault();
  }
  if (paneTabbed(event)) {
    return event.preventDefault();
  }
  if (peekKeyed(event)) {
    return event.preventDefault();
  }
  if (columnMenuKeyed(event)) {
    return event.preventDefault();
  }
  // First, so a key the selection takes does not also scroll a grid too tall
  // for the browser, which reads an arrow or Shift+Space as a scroll of its own.
  if (!typing(event.target) && selectionKeyed(event)) {
    return event.preventDefault();
  }
  if (!typing(event.target)) {
    downwards(event);
  }
  // The bar's keys are VS Code's in a tab (ADR-0093). A notebook's output is not
  // a tab that VS Code can bind a key to, so its page reads them.
  const asked = inOutput
    ? OUTPUT_KEYS.find(([chord]) => chordPressed(chord, event, onMac()))
    : undefined;
  if (asked !== undefined) {
    event.preventDefault();
    return receive(asked[1]);
  }
  if (event.key === "Escape" && filterRunning && event.target !== filterBar.box) {
    event.preventDefault();
    return abandonFilter();
  }
  if (event.key === "Escape" && filterBar.helpOpen) {
    event.preventDefault();
    return filterBar.closeHelp();
  }
  // Esc is the help panel's only from inside it (ADR-0102); in the grid it keeps its grid meaning.
  if (event.key === "Escape" && helpPanel.focused) {
    event.preventDefault();
    return helpPanel.close();
  }
  // An arrow's card shuts and lets the same Esc go on: the arrow was clicked
  // to move the cursor, and Esc after it puts the cursor away, as it did when
  // the arrow had a tooltip.
  if (event.key === "Escape" && !barCard.hidden && barCard.dataset.step !== undefined) {
    closeBarCards();
  }
  if (event.key === "Escape" && (!quietCard.hidden || !barCard.hidden || filterBar.cardOpen)) {
    event.preventDefault();
    closeBarCards();
    return filterBar.closeCards();
  }
  if (event.key === "Escape" && goPanel) {
    event.preventDefault();
    closeGoTo();
    return goButton()?.focus({ preventScroll: true });
  }
  if (event.key === "Escape" && columnMenu) {
    event.preventDefault();
    const back = menuGrid ?? menuOpener;
    // Focus first: a grid focused after the menu left the page stays unfocused.
    back?.focus({ preventScroll: true });
    return closeColumnMenu();
  }
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    return staging("apply");
  }
  if (event.key === "Escape" && applying) {
    event.preventDefault();
    return staging("cancel");
  }
  if (event.key === "Escape" && !inField(event.target) && selectionCleared()) {
    event.preventDefault();
  }
  if (event.key === "Escape" && !inField(event.target) && cursor !== undefined) {
    event.preventDefault();
    putCursorAway();
  }
}

/**
 * Escape: the grid's selection cleared on the Rows page, or the [[column
 * details]] closed on the Columns page (`clear`). Whether there was one to
 * clear or close.
 */
function selectionCleared(): boolean {
  if (page === "columns") {
    return columnsView.clear();
  }
  if (nothingSelected(selection)) {
    return false;
  }
  reselect(NOTHING);
  return true;
}

/**
 * Plain Enter on the active cell: the [[value peek]] opened, or closed when it
 * is open (ADR-0068). Cmd+Enter (Ctrl+Enter) stays the apply. Returns whether
 * the value peek took the key.
 */
function peekKeyed(event: KeyboardEvent): boolean {
  if (
    event.key !== "Enter" ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    typing(event.target) ||
    columnMenu ||
    kindsMenu ||
    goPanel
  ) {
    return false;
  }
  if (peek) {
    closePeek(true);
    return true;
  }
  // The Columns page's keys are its own (`columns-view.ts`).
  if (!selection.active || page !== "rows") {
    return false;
  }
  openPeek(selection.active);
  return true;
}

/**
 * Take the [[difference cursor]] off the grid: its outline goes with it. The
 * next press seeks from the top row, as it does once the user has scrolled
 * away from the cursor.
 */
function putCursorAway(): void {
  cursor = undefined;
  if (wentTo === "cursor") {
    wentTo = undefined;
  }
  paint();
}

/**
 * Whether a key belongs to what has focus rather than to the grid: a field
 * being typed in (`inField`), a control that Space presses, or a link that
 * Enter opens, as an [[orphaned tab]]'s Reopen (ADR-0081).
 */
function typing(target: EventTarget | null): boolean {
  return (
    inField(target) || (target instanceof Element && target.closest("button, a[href]") !== null)
  );
}

/**
 * Whether a key belongs to a field being typed in. A button does not use
 * Escape, so Escape on a button still clears the [[grid selection]] and puts
 * the [[difference cursor]] away, where `typing` would keep the key.
 */
function inField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest("input, textarea, select") !== null)
  );
}

/** The apply chord as this platform writes it. */
function applyKeys(): string {
  return keysSaid(VIEW_KEYS.apply, onMac());
}

/**
 * One of the bar's arrows to a difference: a 24×24 button that is its arrow
 * alone (`stepArrowPaths`), with no words at any step (ADR-0094). Its name is its
 * words, *Previous difference* or *Next difference*, and its card says them
 * and its key. Built off, until the first tally says which ways go somewhere.
 */
function stepArrow(direction: Direction): HTMLButtonElement {
  const word = stepWord(direction);
  const press = button("", `lensbutton steparrow ${direction}`, () => go(direction));
  press.disabled = true;
  press.append(outline(stepArrowPaths(direction), "baricon stepmark"));
  press.setAttribute("aria-label", word);
  // Its card says what a tooltip would, and a tooltip would stand over it.
  press.setAttribute("aria-describedby", barCard.id);
  // The underline of the count follows the pointer and the keyboard focus, not
  // a click's focus. Chromium can make `:focus-visible` match a click's focus
  // after a key press, so the arrow says by itself that the keyboard focused it.
  let pointed = false;
  press.addEventListener("pointerdown", () => {
    pointed = true;
    press.classList.remove("keyfocus");
  });
  press.addEventListener("focus", () => {
    press.classList.toggle("keyfocus", !pointed);
    pointed = false;
  });
  press.addEventListener("blur", () => press.classList.remove("keyfocus"));
  // An arrow that goes off loses the focus under the pointer: its card stays.
  const keepOnBlur = () => press.matches(":hover");
  keptHovers.push(
    hoverCard(press, { show: () => openStepCard(press, direction), hide: hideBarCard }, keepOnBlur),
  );
  return press;
}

/** An arrow's card, under that arrow and kept inside the window (`stepCard`). */
function openStepCard(anchor: HTMLButtonElement, direction: Direction): boolean {
  const card =
    page === "rows"
      ? stepCard(direction, !anchor.disabled, onMac())
      : columnStepCard(direction, !anchor.disabled, onMac());
  barCard.dataset.step = direction;
  showBarCard(card, anchor);
  return true;
}

/** Whether two profiles would compare a pair the same way. */
function sameProfile(one: Profile, other: Profile): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

/**
 * The pin in a column's header: the one thing that pins a column, ever.
 *
 * Nothing is pinned until this is clicked, and naming a [[key column]] does not
 * pin it (ADR-0008). A pin in force shows itself at rest and an unlit one only
 * on hover or on focus, which is ADR-0009's rule about the header: what is true
 * of the column is shown, what is merely possible is offered. A glyph on every
 * header of a twenty-five column export is the chrome deciding how narrow a
 * column may be drawn, which is the thing that ADR was written to prevent.
 *
 * The `⋮` that ADR puts the pin behind, with the filter and the sort, is not
 * built yet, so the pin is its own affordance until it is. It is a button
 * either way, so it is reachable from the keyboard and not from the pointer
 * alone.
 */
function pinControl(column: Column): HTMLButtonElement {
  const held = pinnedKeys.includes(column.key);
  const press = document.createElement("button");
  press.type = "button";
  press.className = held ? "pin on" : "pin";
  press.append(icon("pin"));
  press.dataset.label = held ? COLUMN_MENU.unpin : COLUMN_MENU.pin;
  menuGlyph.set(press, "pin");
  press.title = held ? `Unpin ${column.name}` : `Pin ${column.name}`;
  press.setAttribute("aria-label", press.title);
  press.setAttribute("aria-pressed", String(held));
  press.addEventListener("click", () => repin([column.key], pinnedKeys.includes(column.key)));
  return press;
}

/**
 * Columns pinned, after the columns already pinned and in the order of `keys`,
 * or unpinned when `unpin`: all of them or none, with one rebuild. A pin is
 * honoured unless it would pin the window shut.
 *
 * A pin that would leave less than roughly one column of scrolling grid is
 * refused (ADR-0008), and it is refused out loud: a control that did nothing
 * when pressed is one the user cannot tell from a broken one. Unpinning is
 * never refused — it can only give room back.
 *
 * The grid is rebuilt rather than moved, because every row on screen is drawn
 * against the column order and the order has just changed. The [[sideways
 * offset]] is left where it is and clamped by `slide`: the run that scrolls is
 * one column shorter, so a pane parked at its end comes back to the new one.
 */
function repin(keys: readonly string[], unpin: boolean): void {
  if (unpin) {
    pinnedKeys = keys.reduce(withoutPin, pinnedKeys);
  } else if (!roomToPinAll(keys)) {
    say(NO_ROOM_TO_PIN, true);
    return;
  } else {
    pinnedKeys = keys.reduce(withPin, pinnedKeys);
  }
  // A pinned column is never quiet, so a pin changes which columns are.
  quiet = quietIn(shape, columns, counted, keyColumns, pinnedKeys);
  if (refused) {
    banner.hidden = true;
    refused = false;
  }
  // Through `rehide`, because a pin changes which columns are quiet: the grid
  // may hide one more or one fewer, and the button's count moves with it. The
  // rebuild is asked for whatever it hides, since the order has changed either way.
  rehide(true);
}

/**
 * Whether the grid has room to pin the columns `keys` all together: the
 * room-to-pin rule over the sum of their widths (ADR-0008).
 */
function roomToPinAll(keys: readonly string[]): boolean {
  const asked = keys.reduce((sum, key) => sum + widthOf(drawnWidths, key), 0);
  return roomToPin(pinnedRun.total, asked, narrowest(), COLUMN);
}

/**
 * Hide column, in the ⋮ menu only: a hidden column has no header to show it on.
 *
 * Never lit, so never on the header at rest; what says a column is hidden is
 * the count on the bar's button, which is also what brings it back (ADR-0023).
 */
function hideControl(column: Column): HTMLButtonElement {
  const press = document.createElement("button");
  press.type = "button";
  press.className = "hide";
  press.dataset.label = COLUMN_MENU.hide;
  menuGlyph.set(press, "eye-closed");
  press.title = `Hide ${column.name}`;
  press.addEventListener("click", () => hide([column.key]));
  return press;
}

/**
 * Columns hidden by hand, from a ⋮, all of them or none, with one rebuild:
 * refused whole when no column would be left to scroll.
 *
 * Hiding the last column of the scrolling run would leave the pinned run with
 * no grid beside it, the floor a pin keeps (ADR-0008), so it is refused, and
 * out loud for the pin's reason. A pinned column is unpinned as it goes, since a pin on a column nobody can
 * see holds room in the pinned run for nothing. A sort or a filter on it stays
 * in force: they are the engine's, and the rows still say so. Hiding one by
 * hand never shows or hides a quiet one (ADR-0023). The hidden columns leave
 * the [[grid selection]].
 */
function hide(keys: readonly string[]): void {
  if (order.scrolling.every((column) => keys.includes(column.key))) {
    say("No room to hide another column: the grid needs one left to scroll.", true);
    return;
  }
  // Only a column on screen has a ⋮ to hide it from, so none is hidden twice.
  hiddenKeys = [...hiddenKeys, ...keys];
  if (keys.some((key) => pinnedKeys.includes(key))) {
    pinnedKeys = keys.reduce(withoutPin, pinnedKeys);
    quiet = quietIn(shape, columns, counted, keyColumns, pinnedKeys);
  }
  if (refused) {
    banner.hidden = true;
    refused = false;
  }
  selection = withoutColumns(selection, keys);
  rehide(true);
  refigure();
}

/**
 * Sort Ascending and Sort Descending, for one column (25b).
 *
 * In the ⋮ menu both are offered in words, the one in force as Clear Sort; at rest only the one in force shows,
 * as an arrow on the header's second line, with its priority once more than one
 * column is sorted — ADR-0009's rule that the lit case is shown and the unlit
 * one offered. Pressing the direction already in force clears it, from the menu
 * or from the arrow.
 */
function sortControls(column: Column): HTMLButtonElement[] {
  const mark = sortMark(lens.sort, column.key);
  const offered: Array<[SortDirection, string]> = [
    ["ascending", COLUMN_MENU.sortAscending],
    ["descending", COLUMN_MENU.sortDescending],
  ];
  return offered.map(([direction, label]) => {
    const lit = mark?.direction === direction;
    const press = document.createElement("button");
    press.type = "button";
    press.className = lit ? "sort on" : "sort";
    press.dataset.label = lit ? COLUMN_MENU.clearSort : label;
    // Its own direction, which is the sort in force when it is Clear Sort.
    menuGlyph.set(press, direction);
    if (lit && mark) {
      press.append(icon(direction), `${mark.priority ?? ""}`);
    }
    press.title =
      lit && mark
        ? `${column.name} is sorted ${sortSaid(mark)}. Press to clear.`
        : `Sort ${column.name} ${direction}`;
    press.setAttribute("aria-pressed", String(lit));
    press.addEventListener("click", () => resort(column.key, direction));
    // A column a file could not read has no values to order by (ADR-0042).
    const unread = unreadableSaid(column);
    if (unread !== null && !lit) {
      press.disabled = true;
      press.title = `${column.name} cannot be sorted. ${unread}`;
    }
    return press;
  });
}

/**
 * A sort asked for, and put in force on the click.
 *
 * Not staged: a sort cannot move a row, so it costs a window rather than a
 * recomputation (ADR-0013), and the pending strip and the profile are left
 * alone. It is a lens change like the whole-file toggle, but lands where
 * `sortLanding` says rather than on the user's place: at the start of the new
 * order, or back where they were before a sort they cleared. The header is
 * rebuilt because the arrows are on it.
 */
function resort(column: string, direction: SortDirection): void {
  const fromMenu = columnMenu !== undefined;
  const sort = resorted(lens.sort, column, direction);
  const landing = sortLanding(lens.sort, sort, topAlignmentIndex(), beforeSort);
  beforeSort = landing.held;
  void relens({ ...lens, sort }, landing.to);
  buildHead();
  // The rebuild replaced the ⋮ the menu came from; a keyboard user is put back
  // on its successor rather than dropped onto the page.
  if (fromMenu) {
    document
      .querySelector<HTMLElement>(`.more[data-key="${CSS.escape(column)}"]`)
      ?.focus({ preventScroll: true });
  }
}

/** Take a failure to open away: it is being tried again, or it has opened. */
function clearUnopened(): void {
  unopenedPanel?.remove();
  unopenedPanel = undefined;
  app.classList.remove("unopened");
}

/**
 * Stand the ghost over both panes while an apply recomputes since `since`,
 * naming both files and what it applies, with a Cancel that cancels it as the
 * strip's does. One already standing stays, on its own clock, so the host's
 * word that the press is under way does not start it again.
 */
function ghostApply(changes: readonly ChangeLine[], since: number): void {
  if (applyGhost !== undefined || feet === undefined) {
    return;
  }
  applyGhost = pairGhost(applyPairing(feet, changes, since, split), () => staging("cancel"));
  middle.append(applyGhost.element);
}

/** Take the apply's ghost away: it has landed, failed, or been cancelled. */
function unghostApply(): void {
  applyGhost?.remove();
  applyGhost = undefined;
}

/** A button pressed on the setup card, which the host carries out for every tab that waits (ADR-0080). */
function setupPressed(action: SharedSetupButton): void {
  host.postMessage({ type: "setup", action });
}

/**
 * Whether the tab waits on the host: a question, a read, an apply, a swap or
 * another sheet. The check asks the host whether it is there only meanwhile.
 */
function waitsOnHost(): boolean {
  return asking.waiting || ghostGrid !== undefined || applying || busy || anyTurning();
}

/**
 * The tab is an [[orphaned tab]] (ADR-0081): its host is gone and nothing can
 * answer. Every wait is taken away, and the rows on screen stay. The banner
 * says so, once. Called again after each press, which the tab no longer sends.
 */
function orphaned(): void {
  applying = false;
  sent = undefined;
  unghostApply();
  unghost();
  for (const side of SIDES) {
    delete turning[side];
    delete pressedTurns[side];
    unghostPane(side);
  }
  busy = false;
  pressedSheet = undefined;
  abandonFilter();
  if (!banner.classList.contains("orphaned")) {
    banner.className = "banner orphaned";
    orphanedNotice(banner, reopening());
    banner.hidden = false;
    refused = false;
  }
  paintStage();
  paintBar();
  if (sourceRows !== undefined) {
    paintOptions();
  }
}

/**
 * What an [[orphaned tab]]'s Reopen writes as it is pressed (ADR-0081): a link
 * to the tab's files, with the comparison's profile, staged or else applied,
 * and the roles this layout could not place, as an apply sends it; or with
 * the viewer's source and the text in its filter box. Nothing for a tab that
 * reopens on no files, as a snapshot's.
 */
function reopening(): (() => string) | undefined {
  if (keep === undefined || keep.reopens === null || keep.base === "") {
    return undefined;
  }
  const { base, reopens } = keep;
  return () => {
    if (shape.viewer) {
      const filter = filterBar.box.value;
      return reopenLink(base, reopens, {
        ...(viewed === undefined ? {} : { source: viewed.source }),
        ...(filter === "" ? {} : { filter }),
      });
    }
    // The draft is the applied profile where nothing is staged.
    const profile = draft ?? applied;
    return reopenLink(
      base,
      reopens,
      profile === undefined ? {} : { profile: remembered(profile, droppedRoles) },
    );
  };
}

/** Take the ghost grid away: the read has answered, one way or the other. */
function unghost(): void {
  ghostGrid?.remove();
  ghostGrid = undefined;
}

/**
 * Put something in the banner, and note whether it is ours.
 *
 * The banner is the one place the tab says things, and two kinds of thing go
 * in it: what the host reported, and the refusal above. Which one is showing
 * has to be known, because a refusal clears itself and a failure does not.
 */
function say(message: string, ours: boolean): void {
  banner.classList.remove("carded");
  banner.textContent = message;
  banner.hidden = false;
  refused = ours;
}

/** The column order again, for when the layout or the pins have changed. */
function reorder(): void {
  order = columnOrder(shownColumns(columns, [...quietHidden.hidden, ...hiddenKeys]), pinnedKeys);
  paintOrder = drawnColumns(order);
  relayout();
}

/** The two runs laid out again, for when the order or a width has changed. */
function relayout(): void {
  drawnWidths = sized(fits, widths, floors, shape.viewer ? viewerCeiling(narrowest()) : undefined);
  pinnedRun = geometry(order.pinned, drawnWidths);
  scrollingRun = geometry(order.scrolling, drawnWidths);
  cheapestPin = Math.min(...scrollingRun.widths, Number.POSITIVE_INFINITY);
}

/**
 * How wide each side's two runs are, and each column in them.
 *
 * The two sides come to the same widths, because columns align by ordinal
 * position (ADR-0005) and a [[column width]] belongs to the comparison rather
 * than to a pane. Nothing downstream assumes it: the clamp that pins a side at
 * its last column reads each rail's own width.
 *
 * A column's width is a custom property per place in paint order, which every
 * cell in that place reads — the header's and every drawn row's, in both panes.
 * That is what lets a drag follow the pointer on every frame without touching a
 * row: the rows on screen are a few hundred cells, and one property written
 * per column restyles all of them at once.
 *
 * Four widths per side besides, because the pinned run is drawn three times —
 * in the header, in the grid, and as the pad that holds the rail off it — and
 * the rail's spacer is the scrolling run's width, which is the travel that
 * rail is given.
 */
function measure(): void {
  [...pinnedRun.widths, ...scrollingRun.widths].forEach((width, index) => {
    app.style.setProperty(`--w${index}`, `${width}px`);
  });
  const scrolling = `${scrollingRun.total}px`;
  const held = `${pinnedRun.total}px`;
  const nothing = order.pinned.length === 0;
  for (const pane of panes) {
    for (const run of [pane.head, pane.body]) {
      run.track.style.width = scrolling;
      run.pins.style.width = held;
      // Hidden rather than merely empty: a run of no columns still has its
      // edge, and a hairline against nothing reads as a column that failed to
      // draw.
      run.pins.hidden = nothing;
    }
    pane.spacer.style.width = scrolling;
    // The pad that holds the rail off the pinned run, so the rail is the width
    // of the grid that actually scrolls.
    pane.railPins.style.width = held;
    pane.railPins.hidden = nothing;
  }
  // Through the split rather than straight to `slide`: the least a pane may be
  // narrowed to is its pinned run and one column, so a pin or a width that has
  // just changed changes where the [[pane divider]] may stand.
  applySplit();
}

/**
 * The width each column's content needs, measured in the grid's own font.
 *
 * Off screen and once, as the comparison opens (ADR-0029). The engine sent each
 * column's longest values over every row of both files, so the answer is the
 * same whatever [[lens]] or [[window]] the grid is showing; this turns them into
 * pixels, which only the view can do because only the view has the font. Each
 * side's header is measured as it is drawn, with its count and its pin, and
 * each value as bare text; `fitted` does the arithmetic after that.
 *
 * The cell the values are measured in is drawn inside a row, because that is
 * where the grid rules a cell down its right edge: what a fit has to buy is the
 * text and everything the cell spends `around` it, and a fit that bought only
 * the padding was a pixel short of its own longest value in every column.
 *
 * Everything is put in the document before anything is read back, so the whole
 * measurement is one layout however many columns there are.
 */
function fit(layout: Column[]): Widths {
  const probe = element("div", "probe");
  const headers = element("div", "headers");
  const cell = element("div", "cell");
  // The cell inside a row, because that is where the grid rules it down its
  // right edge, and `around` is asked what this cell spends as it is drawn.
  const row = element("div", "row");
  row.append(cell);
  probe.append(headers, row);
  const shared = sharedHeaders(columns);
  const measured = layout.map((column, index) => {
    const names = panes.map((pane) => {
      const drawn = headerCell(column, pane.side, index, shared.get(column.key));
      drawn.style.removeProperty("width");
      return drawn;
    });
    const values = longestIn(shape, column).map((value) => text("div", "value", value));
    headers.append(...names);
    cell.append(...values);
    return { column, names, values };
  });
  app.append(probe);
  const room = around(getComputedStyle(cell));
  const pane = narrowest();
  const measuredFits = Object.fromEntries(
    measured.map(({ column, names, values }) => [
      column.key,
      fitted(
        Math.max(...names.map(widthOfElement)),
        values.map(widthOfElement),
        room,
        fitCeiling(pane, order.pinned.includes(column), order.pinned.length, shape.viewer),
      ),
    ]),
  );
  probe.remove();
  return measuredFits;
}

/**
 * The width each column's second header row needs: the type, the counts, the
 * roles in force and the ⋮, with whatever the header spends `around` them
 * either side.
 *
 * Off screen, as `fit` measures, and all in the document before anything is
 * read back. The row is the same on both sides, so one side's header is enough.
 */
function roomFor(layout: Column[]): Widths {
  const probe = element("div", "probe");
  const headers = element("div", "headers");
  probe.append(headers);
  const shared = sharedHeaders(columns);
  const drawn = layout.map((column, index) => {
    const header = headerCell(column, shape.panes[0], index, shared.get(column.key));
    header.style.removeProperty("width");
    headers.append(header);
    return { column, header };
  });
  app.append(probe);
  const room = Object.fromEntries(
    drawn.map(({ column, header }) => {
      const edges = around(getComputedStyle(header));
      const controls = header.querySelector<HTMLElement>(".controls");
      return [column.key, Math.ceil((controls ? widthOfElement(controls) : 0) + edges)];
    }),
  );
  probe.remove();
  return room;
}

/** How wide an element was laid out, to the fraction of a pixel. */
function widthOfElement(held: HTMLElement): number {
  return held.getBoundingClientRect().width;
}

/** The width a place in paint order is drawn at, as a cell's style reads it. */
function widthAt(index: number): string {
  return `var(--w${index}, var(--column))`;
}

/**
 * A column's header edge: drag it to that width, double-click it back to its fit.
 *
 * Only this column changes, and the ones beside it keep their widths — the
 * room recovered from a narrow column goes where the user sends it. The width
 * follows the pointer during the drag, so the user stops when the value fits,
 * and it is remembered on release.
 *
 * The ceiling is measured once, at the grab: it is the narrower pane less the
 * rest of the pinned run and a column, and none of those move while a column
 * is being dragged.
 */
function edge(column: Column): HTMLElement {
  const grip = element("div", "grip");
  grip.title = `Drag to resize ${column.name}; double-click to fit it to its content`;
  grip.addEventListener("pointerdown", (event) => {
    const start = widthOf(drawnWidths, column.key);
    const beside = order.pinned.includes(column) ? pinnedRun.total - start : pinnedRun.total;
    // Never below where the column already is: a width remembered from a wider
    // window, or one the window has since been narrowed under, would otherwise
    // snap to the ceiling on the first pixel of a drag the user began to narrow it.
    const most = shape.viewer
      ? viewerCeiling(narrowest())
      : Math.max(ceiling(narrowest(), beside), start);
    follow(
      grip,
      event,
      (at) =>
        resize(
          withWidth(
            widths,
            column.key,
            dragged(start, event.clientX, at, most, floors[column.key]),
          ),
        ),
      rememberWidths,
    );
  });
  grip.addEventListener("dblclick", () => {
    resize(withoutWidth(widths, column.key));
    rememberWidths();
  });
  return grip;
}

/**
 * The columns at new widths, on screen.
 *
 * Nothing is redrawn: every cell reads its width from its place's property, so
 * the whole of a resize is the properties, the runs' widths, and the clamp
 * `slide` puts back — the offset is held where it is, and a side that now has
 * less to give pins at its new end.
 */
function resize(next: Widths): void {
  widths = next;
  relayout();
  measure();
  remeasureRows();
}

/** Tell the host the widths as they now are, so the pair reopens at them. */
function rememberWidths(): void {
  host.postMessage({ type: "widths", widths });
}

/**
 * The vertical scroll as it now stands: the rows' own pixels over no more of
 * them than the browser will lay out (`tall.ts`). Asked afresh each time,
 * because the row count, the window's height and the zoom all change it.
 */
function stretched(): Tall {
  return tall(rowHeights.total, viewport(), tallest(window.devicePixelRatio));
}

/** How tall the rows' part of the scroller is: what is left under the sticky header. */
function viewport(): number {
  return scroll.clientHeight - HEAD;
}

/** Where the top of the viewport is, in the rows' own pixels. */
function viewTop(): number {
  return stretched().top(scroll.scrollTop);
}

/** Scroll so the top of the viewport is `top` of the rows' own pixels. */
function scrollTo(top: number): void {
  scroll.scrollTop = stretched().scrollTop(top);
}

/** Where row `row` is drawn in the body, which is its own pixel less the stretch's `lift`. */
function topOf(row: number): string {
  return `${rowHeights.top(row) - lift}px`;
}

/** Draw once, on the next frame, however many scroll events asked for it. */
function schedule(): void {
  if (painting) {
    return;
  }
  painting = true;
  requestAnimationFrame(() => {
    painting = false;
    paint();
  });
}

/** A window landed, so what is on screen may have been waiting for it. */
function arrived(): void {
  if (shown.total !== undefined) {
    rows.resize(shown.total);
    rowHeights.resize(rows.height);
  }
  paintFilterCount();
  schedule();
}

function paint(): void {
  let span = stretched();
  // The row numbers are the grid's frame, so they run on below the last row to
  // the foot of the scroller, as the body does (ADR-0112).
  body.style.height = `${span.height}px`;
  // Before the width is read: the map takes its width from the scroller beside
  // it, and it first appears in the paint after the comparison opens. Read
  // before it, the width is the one without the map, and the panes are not
  // told they narrowed until a scroll paints again.
  showMap();
  // The rails sit outside the vertical scroller, so they are as wide as the
  // panes only once the space that scroller's own scrollbar takes is given back.
  // A resize changes what each side has to give, so where the shared offset
  // actually puts the panes changes with it. Only then: `slide` measures both
  // rails, and measuring on every frame of a downward scroll would make the
  // browser lay the grid out again for an answer that has not changed.
  if (scroll.clientWidth !== laidOut) {
    laidOut = scroll.clientWidth;
    // Through the split rather than straight to `slide`: a window narrowed to
    // less than two columns has to give the panes what there is, and the split
    // the user dragged to comes back as the window widens again.
    applySplit();
    if (shape.viewer) {
      fits = fit(columns);
      relayout();
      measure();
      remeasureRows();
      span = stretched();
      body.style.height = `${span.height}px`;
    }
  }
  const top = span.top(scroll.scrollTop);
  // Rows hidden behind the header firm up its edge (ADR-0112). Here and not on
  // the scroll event alone: each paint follows a scroll, a reset to the top or a
  // restored place, so the edge is right however the grid came to be scrolled.
  scroll.classList.toggle("down", scroll.scrollTop > 0);
  // Under the ceiling the rows sit where the scroller puts them and this is
  // nought. Over it, every scroll carries the rows further than the scroller
  // moved, so what is already drawn is moved to where it now belongs.
  // Whole pixels, so a row's text and its rules are not drawn across two.
  if (Math.round(top - scroll.scrollTop) !== lift) {
    lift = Math.round(top - scroll.scrollTop);
    for (const [row, held] of drawn) {
      for (const part of held.parts) {
        part.style.top = topOf(row);
      }
    }
  }
  skeleton(Math.min(viewport(), span.height), top);
  const range = rowHeights.range(top, viewport(), OVERSCAN);
  remember();
  request(
    rowHeights.range(top - LOOK_AHEAD * viewport(), (2 * LOOK_AHEAD + 1) * viewport(), OVERSCAN),
    rowHeights.range(top, viewport(), 0),
  );
  for (const [row, held] of drawn) {
    // A row drawn while its window was still coming is redrawn when it lands;
    // one scrolled off is dropped. Everything else stays exactly as it is.
    if (row < range.first || row >= range.last || held.pending) {
      erase(row, held);
    }
  }
  const newlyDrawn: number[] = [];
  for (let row = range.first; row < range.last; row += 1) {
    const held = draw(row);
    if (held) {
      drawn.set(row, held);
      if (!held.pending) {
        newlyDrawn.push(row);
        outlineAround(row);
      }
    }
  }
  measureRows(newlyDrawn);
  // Once, here, rather than in `draw`: a row already drawn is not redrawn, so a
  // cursor that moves onto it would otherwise never be marked.
  showCursor();
  ownRows();
  // The whole grid's rows, not the window's: a screen reader is told where in
  // the file it is, and the rows not drawn are there to scroll to.
  const height = String(rowCount(rows.height));
  for (const pane of panes) {
    if (pane.head.box.getAttribute("aria-rowcount") !== height) {
      pane.head.box.setAttribute("aria-rowcount", height);
    }
  }
  // After `showMap`, which is what decides whether the rail is there at all: the
  // rails sit outside the vertical scroller and beside the map, so they are as
  // wide as the panes only once both of those widths are given back.
  const beside = mapRail.hidden ? 0 : mapRail.offsetWidth;
  rails.style.paddingRight = `${scroll.offsetWidth - scroll.clientWidth + beside}px`;
  if (revealing !== undefined) {
    revealColumns(revealing);
  }
  if (peek && selection.active) {
    placePeek(selection.active);
  }
  landedOnOpen();
  pointAtActive();
  landMatch();
  tallyMatches();
  void tally();
}

/** Measure wrapped values and keep every pane's fragment at the same row height. */
function measureRows(indices: Iterable<number>): void {
  const top = viewTop();
  const anchor = rowHeights.at(top);
  const offset = top - rowHeights.top(anchor);
  const measuring: Array<[number, HTMLElement[]]> = [];
  let changed = false;
  for (const row of indices) {
    const held = drawn.get(row);
    if (!held || held.pending) {
      continue;
    }
    const parts = held.parts.filter((part) => part.classList.contains("row"));
    for (const part of parts) {
      part.style.removeProperty("height");
    }
    measuring.push([row, parts]);
  }
  for (const [row, parts] of measuring) {
    const height = Math.max(...parts.map((part) => part.getBoundingClientRect().height));
    changed = rowHeights.set(row, height) || changed;
  }
  if (!changed) {
    for (const [row] of measuring) {
      fitRow(row, drawn.get(row)!);
    }
    return;
  }
  const span = stretched();
  body.style.height = `${span.height}px`;
  if (anchor < rowHeights.length) {
    scrollTo(rowHeights.top(anchor) + offset);
  }
  for (const [row, held] of drawn) {
    for (const part of held.parts) {
      part.style.top = topOf(row);
    }
    fitRow(row, held);
  }
  showCursor();
  schedule();
}

/**
 * A drawn row's parts set to the height it was measured at: its fragment in
 * each pane, and its [[row mark]]'s stripes and its [[column pointer]]s, which
 * are not measured but have to stand as tall as the row they mark.
 */
function fitRow(row: number, held: Drawn): void {
  const height = `${rowHeights.height(row)}px`;
  for (const part of held.parts) {
    if (
      part.classList.contains("row") ||
      part.classList.contains("stripe") ||
      part.classList.contains("colpointer")
    ) {
      part.style.height = height;
    }
  }
}

/** Re-measure visible rows when a column resize changes how their values wrap. */
function remeasureRows(): void {
  measureRows(drawn.keys());
}

/**
 * The map, kept in step with the window it is drawn beside.
 *
 * Two different things can be out of date and they are answered differently. A
 * window of a new height wants a different number of bands, which only the
 * engine can give, so it is asked; a window of the same band count but a few
 * pixels taller only needs its bands laid out again, which is arithmetic. The
 * box follows the scroll on every paint either way, because that is the one
 * part of the rail that moves without anything else changing.
 */
function showMap(): void {
  // Nothing to map before a comparison has opened: the engine has no alignment
  // to answer from while the ghost stands (ADR-0054).
  if (!has(shape, "map") || !counted) {
    return;
  }
  const height = mapFieldHeight();
  // A paint before the browser has laid the tab out has no height to divide, and
  // the one band `bucketsFor` would floor to is not the map anybody wants: the
  // rail is asked for once the view knows its own size and not before (ADR-0025).
  if (height <= 0) {
    return;
  }
  const buckets = bucketsFor(height);
  if (buckets !== bandsAsked) {
    void askMap(buckets);
  } else if (height !== mapHeight) {
    drawBands();
  }
  // Every paint, because what decides it is the rows the lens shows and the
  // room the window gives them, and either can change without a new map.
  const map = differenceMap;
  const hidden = !map || empty(map) || !worthDrawing(rowHeights.total, viewport());
  if (hidden !== mapRail.hidden) {
    mapRail.hidden = hidden;
    unpoint();
  }
  drawBox(height);
}

/**
 * Ask the engine where the differences are, in as many bands as the rail holds.
 *
 * The number of bands is the caller's question and the engine answers it
 * exactly (ADR-0025), so this is asked once per height the window is at and not
 * once per scroll. A failure leaves the rail as it was and tries again at the
 * next resize, which is the next time the question is a different one.
 */
async function askMap(buckets: number): Promise<void> {
  bandsAsked = buckets;
  mapRequest += 1;
  const mine = mapRequest;
  let drawn: DifferenceMap;
  try {
    drawn = await comparison().map(buckets);
  } catch {
    // The banner already says what went wrong. `bandsAsked` is deliberately left
    // where it is: putting it back would have the next paint ask again, and a
    // paint happens on every frame of a scroll — so an engine that is failing
    // would be asked on every one of them. The rail tries again when the window
    // changes height, which is the next time the question is a different one.
    return;
  }
  if (mine !== mapRequest) {
    return;
  }
  differenceMap = drawn;
  drawBands();
  schedule();
}

/** Forget the map, for when the alignment under it is no longer the same one. */
function forgetMap(): void {
  differenceMap = undefined;
  bandsAsked = 0;
  mapHeight = 0;
  mapRequest += 1;
  mapBands.replaceChildren();
  mapDrawn.clear();
  mapRail.hidden = true;
  mapBox.hidden = true;
  mapClicked = undefined;
  drawMark();
  unpoint();
}

/**
 * The bands themselves: one per bucket that has something in it.
 *
 * A bucket with nothing in it draws nothing at all, which is what makes the
 * rail readable — the gaps are the unchanged stretches of the file, and they
 * are most of it in most comparisons.
 *
 * A comparison with no differences anywhere draws no rail: the tab says so in
 * words where the rows would be (`paintSame`), which is where the user is
 * looking. Whether the rail is shown at all is `showMap`'s to say, on every paint.
 */
function drawBands(): void {
  const map = differenceMap;
  // The tooltip was placed for the bands being replaced, and is placed again
  // on the pointer's next move.
  mapTip.hidden = true;
  mapDrawn.clear();
  mapHeight = mapFieldHeight();
  if (!map || empty(map)) {
    mapBands.replaceChildren();
    return;
  }
  const drawn: HTMLElement[] = [];
  for (let bucket = 0; bucket < map.buckets; bucket += 1) {
    const statuses = statusesAt(map, bucket);
    if (!statuses.length) {
      continue;
    }
    const place = drawnBand(bucket, map.buckets, mapHeight);
    const held = element("div", "band");
    held.style.top = `${place.top}px`;
    held.style.height = `${place.height}px`;
    held.append(...statuses.map(mapLane));
    held.classList.toggle("pointed", bucket === pointed);
    mapDrawn.set(bucket, held);
    drawn.push(held);
  }
  mapBands.replaceChildren(...drawn);
  rulePointed();
  drawMark();
}

/** Draw the mark for the last click on the rail, if there has been one, where its row is now. */
function drawMark(): void {
  const map = differenceMap;
  const y =
    map && mapClicked !== undefined ? markFor(mapClicked, map.rows, mapFieldHeight()) : undefined;
  mapMark.hidden = y === undefined;
  if (y !== undefined) {
    mapMark.style.transform = `translateY(${y + MARGIN}px)`;
  }
}

/**
 * How tall the stretch of the rail the bands are drawn down is: all of it but the
 * {@link MARGIN} at each end, which is kept for the viewport box's rules.
 */
function mapFieldHeight(): number {
  return Math.max(middle.clientHeight - 2 * MARGIN, 0);
}

/** How far down the bands a pointer event on the rail is, in their pixels. */
function mapY(event: MouseEvent): number {
  return event.clientY - mapRail.getBoundingClientRect().top - MARGIN;
}

/**
 * The band with something in it that a pointer event on the rail is on, if any.
 *
 * The nearest within reach rather than the pixel under the pointer (`bandAt`),
 * so a band as thin as the rail's resolution is still a thing the user can point
 * at. Hovering and clicking both ask here, so a click goes where the lit band
 * and its tooltip say.
 */
function bandUnder(event: MouseEvent): number | undefined {
  const map = differenceMap;
  if (!map || mapRail.hidden) {
    return undefined;
  }
  return bandAt(map, mapY(event), mapFieldHeight());
}

/** The pointer moved over the rail: light the band it is on and say where its differences are. */
function pointAt(event: PointerEvent): void {
  const map = differenceMap;
  const bucket = bandUnder(event);
  light(bucket);
  if (bucket === undefined || !map) {
    mapTip.hidden = true;
    return;
  }
  mapTip.textContent = bandLabel(map, bucket);
  mapTip.hidden = false;
  const rail = mapRail.getBoundingClientRect();
  const place = drawnBand(bucket, map.buckets, mapFieldHeight());
  // Level with the band and beside the rail, and kept inside the window.
  const top = rail.top + MARGIN + place.top + place.height / 2 - mapTip.offsetHeight / 2;
  mapTip.style.top = `${Math.max(Math.min(top, window.innerHeight - mapTip.offsetHeight), 0)}px`;
  mapTip.style.right = `${window.innerWidth - rail.left + 4}px`;
}

/** The pointer is on no band any more: nothing lit, nothing said. */
function unpoint(): void {
  light(undefined);
  mapTip.hidden = true;
}

/** Light the band at `bucket` as the one pointed at, and only that one. */
function light(bucket: number | undefined): void {
  if (bucket === pointed) {
    return;
  }
  if (pointed !== undefined) {
    mapDrawn.get(pointed)?.classList.remove("pointed");
  }
  if (bucket !== undefined) {
    mapDrawn.get(bucket)?.classList.add("pointed");
  }
  pointed = bucket;
  rulePointed();
}

/** Rule the band pointed at, if there is one, where it is drawn now. */
function rulePointed(): void {
  const map = differenceMap;
  mapPointed.hidden = pointed === undefined || !map;
  if (pointed === undefined || !map) {
    return;
  }
  const box = drawnBand(pointed, map.buckets, mapFieldHeight());
  mapPointed.style.transform = `translateY(${box.top + MARGIN}px)`;
  mapPointed.style.height = `${box.height}px`;
}

/**
 * One status's lane inside a band: a fixed share of the rail's width.
 *
 * The three are told apart by where they sit as well as by their colour, so a
 * reader who cannot tell the two inks apart can still see that a block of
 * inserts is not a block of edits — the same reason the kinds'
 * signs are glyphs and not tints (ADR-0025).
 */
function mapLane(status: DifferingStatus): HTMLElement {
  const held = element("div", `lane s-${status}`);
  const place = laneFor(status);
  held.style.left = `${place.left}%`;
  held.style.width = `${place.width}%`;
  return held;
}

/**
 * The viewport, drawn on the rail in the alignment's own coordinates.
 *
 * Which is why it is worked out from the rows' alignment indices rather than
 * from the scroll position: under the differences lens the grid is a few
 * thousand entries over half a million rows, and a box placed by how far down
 * the grid the user is would say they are looking at the whole file. For the
 * same reason a [[collapsed run]]'s marker on screen is not counted as the rows
 * it hides, and the box is over one side of it (`viewportBoxFor`). The scroll
 * position only chooses which side: the one as far down the screen as the
 * scroll is down the grid, as a scrollbar's thumb would say.
 *
 * Nothing under a sort: the rows on screen are then not a stretch of the file
 * but rows from anywhere in it, and a box from the first to the last of them
 * would claim a place the user is not looking at. The bands stay, in file order
 * (ADR-0025), and a click on them still lands through `locate`.
 */
function drawBox(height: number): void {
  const map = differenceMap;
  if (!map || mapRail.hidden || lens.sort.length) {
    mapBox.hidden = true;
    return;
  }
  const at = wentTo === "cursor" ? cursorAlignmentIndex() : wentTo;
  const top = viewTop();
  const first = rowHeights.at(top);
  const last = Math.max(rowHeights.at(Math.max(top + viewport() - 0.01, top)), first);
  const screen: ScreenRow[] = [];
  for (let row = first; row <= last; row += 1) {
    screen.push(screenRow(row));
  }
  const clip = {
    top: (top - rowHeights.top(first)) / rowHeights.height(first),
    bottom:
      (rowHeights.top(last) + rowHeights.height(last) - (top + viewport())) /
      rowHeights.height(last),
  };
  const scrollable = rowHeights.total - viewport();
  const through = scrollable > 0 ? top / scrollable : 0;
  const box = viewportBoxFor(screen, clip, at, map.rows, height, through);
  // A screen of rows that have not arrived yet leaves the box where it was
  // rather than taking it away: they are on their way, and a box that blinks
  // out and back on a fast scroll is the flicker this is drawn to avoid.
  if (!box) {
    return;
  }
  mapBox.hidden = false;
  mapBox.style.transform = `translateY(${box.top + MARGIN}px)`;
  mapBox.style.height = `${box.height}px`;
}

/** The `row`th row of the grid as the map sees it (`ScreenRow`). */
function screenRow(row: number): ScreenRow {
  const place = rows.at(row);
  if (!place) {
    return undefined;
  }
  const entry =
    place.kind === "aligned" ? whole.entry(place.sortedIndex) : shown.entry(place.position);
  if (!entry) {
    return undefined;
  }
  return entry.collapsed_rows == null ? entry.alignment_index : "marker";
}

/**
 * A click on the rail: go to that part of the file.
 *
 * The rail is in alignment indices and the grid is in whatever the lens shows,
 * so the click is resolved through the engine's own `locate` rather than
 * through arithmetic here (ADR-0025) — which is also what puts a click landing
 * inside a [[collapsed run]] at that run's marker, because the marker is where
 * the row it names currently is.
 *
 * The cursor is left alone. The map is the positional way to reach a
 * difference and the cursor is the ordinal one; neither is a fallback for the
 * other, and a press of *next* after a jump carries on from what is on screen.
 */
async function jumpTo(event: MouseEvent): Promise<void> {
  const map = differenceMap;
  if (!map) {
    return;
  }
  const mine = relensing;
  // A click on a band goes to its first difference, which is what its tooltip
  // named, and `bandUnder` only names a band with something in it, which is a
  // band with a first difference; anywhere else on the rail is that place in
  // the file.
  const bucket = bandUnder(event);
  const index =
    bucket === undefined
      ? alignmentAt(mapY(event), mapFieldHeight(), map.rows)
      : map.first[bucket]!;
  let position: number;
  try {
    position = await questions.locate(index, lens);
  } catch {
    // The banner already says what went wrong, and the grid has not moved.
    return;
  }
  // A position found under a lens nobody is looking at any more names the wrong
  // row, and the toggle has already put the user somewhere deliberate.
  if (mine !== relensing) {
    return;
  }
  wentTo = index;
  mapClicked = index;
  drawMark();
  // Drawn before it is scrolled, because a scroll past the end of a box the
  // browser still thinks is empty is a scroll to the top of it.
  paint();
  scrollTo(rowHeights.top(rows.rowFor(position)));
  paint();
}

/**
 * Ask for whatever the rows in view and around them need, in each of the two
 * coordinate spaces, and say which of them are on screen, so the store asks for
 * those first.
 */
function request(
  drawing: { first: number; last: number },
  screen: { first: number; last: number },
): void {
  const [entries, aligned] = spans(drawing);
  const [entriesOnScreen, alignedOnScreen] = spans(screen);
  if (entries) {
    shown.need(entries[0], entries[1], entriesOnScreen);
  }
  if (aligned) {
    whole.need(aligned[0], aligned[1], alignedOnScreen);
  }
}

/** The positions and the sorted indexes the rows `[first, last)` read from, each as a `[from, to)`. */
function spans({
  first,
  last,
}: {
  first: number;
  last: number;
}): Array<[number, number] | undefined> {
  let entries: [number, number] | undefined;
  let aligned: [number, number] | undefined;
  for (let row = first; row < last; row += 1) {
    const place = rows.at(row);
    if (!place) {
      continue;
    }
    const at = place.kind === "entry" ? place.position : place.sortedIndex;
    const span = place.kind === "entry" ? entries : aligned;
    const next: [number, number] = span
      ? [Math.min(span[0], at), Math.max(span[1], at + 1)]
      : [at, at + 1];
    if (place.kind === "entry") {
      entries = next;
    } else {
      aligned = next;
    }
  }
  return [entries, aligned];
}

/** One row, drawn into the panes it belongs in, or nothing when it is already there. */
function draw(row: number): Drawn | undefined {
  if (drawn.has(row)) {
    return undefined;
  }
  const place = rows.at(row);
  const entry = entryAt(row);
  if (!entry) {
    // A row whose window has not landed draws nothing at all and is noted as
    // waiting, so the paint that follows the window redraws it.
    return { parts: [], pending: true, rows: [] };
  }
  const painted = paintRow(entry, paintOrder);
  if (painted.collapsed !== null && place?.kind === "entry") {
    const held = marker(row, place.position, painted);
    overlay.append(held);
    // The row under the bar can be on screen already: its window can come
    // before the bar's.
    for (const part of drawn.get(row + 1)?.parts ?? []) {
      part.classList.add("nothing-above");
    }
    return { parts: [held], pending: false, rows: [held] };
  }
  const each = panes.map((pane) => paneRow(row, painted, pane));
  const held: Drawn = {
    parts: each.flat(),
    pending: false,
    rows: each.map((own) => own[0]!),
  };
  if (painted.status === "changed") {
    held.pointed = { painted };
    point(row, held);
  }
  if ([...painted.left, ...painted.right].some((cell) => cell.mark === "void")) {
    const cells = (parts: HTMLElement[]): HTMLElement[] =>
      parts.flatMap((part) => Array.from(part.querySelectorAll<HTMLElement>(".cell[data-key]")));
    const inPane: Record<PaneSide, HTMLElement[]> = { left: [], right: [] };
    panes.forEach((pane, at) => {
      inPane[pane.side] = cells(each[at]!);
    });
    held.hatched = { painted, cells: inPane };
  }
  return held;
}

/**
 * The outline round the hatching on the row at `row` and on the rows next to
 * it. A row's outline reads the rows above and below it. So a row drawn or
 * erased changes the outline of its neighbours. `draw` does the same for the
 * row under a collapsed run's bar, which it marks `nothing-above`.
 */
function outlineAround(row: number): void {
  for (const at of [row - 1, row, row + 1]) {
    outlineRow(at);
  }
}

/**
 * The outline round the hatching on one drawn row. Each side that
 * `voidOutline` names is a class of the cell's own, as the selection's block
 * edges are. A neighbour not drawn is not void. When it is drawn,
 * `outlineAround` draws this row again.
 */
function outlineRow(row: number): void {
  const hatched = drawn.get(row)?.hatched;
  if (!hatched) {
    return;
  }
  const near = (at: number): Neighbour =>
    at < 0 || at >= rows.height ? BORDER : drawn.get(at)?.hatched?.painted;
  const sides = voidOutline(hatched.painted, near(row - 1), near(row + 1), order.pinned.length);
  for (const pane of panes) {
    hatched.cells[pane.side].forEach((cell, at) => outlineCell(cell, sides[pane.side][at] ?? []));
  }
}

/** One cell given the outline's sides `edges`, each a class of its own. */
function outlineCell(cell: HTMLElement, edges: readonly Edge[]): void {
  sideClasses(cell, "void", edges);
}

/**
 * What each pane shows sideways, as `slide` last put it: what a
 * [[column pointer]] is worked out against, so no pointer measures the page.
 */
const shownAcross = new Map<PaneSide, Sideways>();
/** The frame the drawn rows' pointers are checked again in, while one is asked for. */
let repointing = 0;

/**
 * One pane's sideways view as `slide` put it. Where it moved, the drawn rows'
 * [[column pointer]]s are checked again, at most once a frame.
 */
function shownSideways(side: PaneSide, view: Sideways): void {
  const was = shownAcross.get(side);
  shownAcross.set(side, view);
  if (
    repointing ||
    (was &&
      was.pinned === view.pinned &&
      was.offset === view.offset &&
      was.viewport === view.viewport &&
      was.scrolling === view.scrolling)
  ) {
    return;
  }
  repointing = requestAnimationFrame(() => {
    repointing = 0;
    for (const [row, held] of drawn) {
      point(row, held);
    }
  });
}

/**
 * A changed row's [[column pointer]]s set for what both panes show sideways
 * (ADR-0100): in each lane, the nearest changed column past that edge in
 * either pane, which its hover card names, and a click takes both panes to
 * it. Made the first time a row needs one, then hidden and shown, so a
 * sideways scroll makes no elements.
 */
function point(row: number, held: Drawn): void {
  if (!held.pointed) {
    return;
  }
  const pointers = dividerPointers(held.pointed.painted, Object.fromEntries(shownAcross));
  let lanes = held.pointed.lanes;
  if (pointers.left === null && pointers.right === null) {
    if (lanes) {
      lanes.box.hidden = true;
      closePointerCard(lanes.box);
      unwashRowIn(lanes.box);
    }
    return;
  }
  if (!lanes) {
    lanes = pointerLanes(row);
    held.pointed.lanes = lanes;
    held.parts.push(lanes.box);
  }
  lanes.box.hidden = false;
  for (const toward of ["left", "right"] as const) {
    const lane = lanes[toward];
    const pointer = pointers[toward];
    if (pointer === null) {
      lane.hidden = true;
      closePointerCard(lane);
      unwashRowIn(lane);
      continue;
    }
    const place = String(pointer.place);
    if (lane.dataset.place !== place) {
      closePointerCard(lane);
    }
    lane.dataset.place = place;
    lane.dataset.more = String(pointer.more);
    lane.hidden = false;
  }
}

/**
 * One changed row's part of the [[pane divider]]: its box, and in it the left
 * lane and the right lane, each of which shows a [[column pointer]] or nothing.
 */
type PointerLanes = Record<Toward, HTMLElement> & { box: HTMLElement };

/**
 * One changed row's lanes in the divider, in a box as tall as its row: a left
 * lane with `‹` and a right lane with `›`, their direction and nothing else,
 * so they are the same at every pane width. A lane's hover card names the
 * column. A press on a lane is the divider's (`grab`): one that moves drags
 * the split, and one that does not goes to the column (`pointTo`).
 */
function pointerLanes(row: number): PointerLanes {
  const box = element("div", "colpointer");
  box.style.top = topOf(row);
  box.style.height = `${rowHeights.height(row)}px`;
  const drawLane = (toward: Toward): HTMLElement => {
    const held = text("span", `pointerlane ${toward}`, POINTER_ARROWS[toward]);
    held.dataset.testid = "column-pointer";
    held.hidden = true;
    held.addEventListener("mouseenter", () => {
      pointerUnder = held;
      pointerHover.enter();
      washRow(row, held);
    });
    held.addEventListener("mouseleave", () => {
      pointerHover.leave();
      unwashRow();
    });
    return held;
  };
  const lanes = { box, left: drawLane("left"), right: drawLane("right") };
  box.append(lanes.left, lanes.right);
  pointerLayer?.append(box);
  return lanes;
}

/**
 * The row whose cells in both panes wear the cell hover wash: its row
 * elements, and the [[column pointer]]'s lane under the mouse that asked for it.
 */
let washed: { rows: HTMLElement[]; lane: HTMLElement } | undefined;

/**
 * Give every cell of `row` in both panes the cell hover wash, so the user sees
 * which row the [[column pointer]]'s `lane`, under the mouse, is for.
 */
function washRow(row: number, lane: HTMLElement): void {
  unwashRow();
  const rows = (drawn.get(row)?.parts ?? []).filter((part) => part.classList.contains("row"));
  washed = { rows, lane };
  for (const part of rows) {
    part.classList.add("washed");
  }
}

/** Take the wash off the washed row. */
function unwashRow(): void {
  for (const part of washed?.rows ?? []) {
    part.classList.remove("washed");
  }
  washed = undefined;
}

/**
 * Take the wash off the washed row if its lane is in `gone`: the lane is
 * hidden, or its row is taken off.
 */
function unwashRowIn(gone: HTMLElement): void {
  if (washed && gone.contains(washed.lane)) {
    unwashRow();
  }
}

/**
 * A press on a [[column pointer]]'s lane that did not move: both panes go
 * sideways to its column with the difference cursor's reveal, and nothing
 * else moves: not the selection, not the cursor. Its card closes.
 */
function pointTo(lane: HTMLElement): void {
  closePointerCard(lane);
  if (lane.isConnected && !lane.hidden) {
    revealPainted(Number(lane.dataset.place));
  }
}

/**
 * Close the [[column pointer]]s' card and stop its wait, where it is of
 * a lane in `within` or, with no `within`, of any lane: the lane is hidden, names
 * another column, was clicked, or its row is taken off.
 */
function closePointerCard(within?: HTMLElement): void {
  if (within === undefined || (pointerUnder !== undefined && within.contains(pointerUnder))) {
    pointerHover.cancel();
    pointerUnder = undefined;
  }
}

/**
 * Whether no row above `row` shares its top grid line. This is true for the
 * first row under the header and for the first row under a [[collapsed run]]'s
 * bar. In such a row, a changed cell's ring draws its top edge inside the cell
 * (ADR-0025, "one line on each edge"), because the line above is cut off or
 * under the bar. If the bar's window comes after the row, `draw` marks the row.
 */
function nothingAbove(row: number): boolean {
  return row === 0 || isBar(row - 1);
}

/** Whether the row at `row` is a [[collapsed run]]'s bar, once its window has landed. */
function isBar(row: number): boolean {
  return rows.at(row)?.kind === "entry" && entryAt(row)?.collapsed_rows != null;
}

/** The entry the window holds for the row drawn at `row`, once its window has landed. */
function entryAt(row: number): Entry | undefined {
  const place = rows.at(row);
  return place?.kind === "entry"
    ? shown.entry(place.position)
    : place
      ? whole.entry(place.sortedIndex)
      : undefined;
}

/** The grid's empty skeleton, one block in each run of each pane that draws a row. */
let skeletons: HTMLElement[] = [];
/** The columns the skeleton was built for, so a new layout builds it again. */
let skeletonFor = "";

/**
 * The grid's empty skeleton — its row rules and column lines, and no values —
 * held still under the rows, a screenful tall, and shown wherever no row is drawn.
 *
 * A scrollbar dragged through a long file is scrolled by the browser on a
 * thread of its own, and the script that draws the rows for where the grid now
 * is runs behind it: every frame of the drag lands where no row is drawn yet,
 * and a window is a round trip besides. Without this the tab goes white for as
 * long as the thumb is moving, rules and all, and the grid seems to vanish
 * rather than to be filling in.
 *
 * So the skeleton is sticky: the browser holds it on screen however fast the
 * scrollbar moves, without asking the script, as it holds the header. A block
 * as tall as the whole grid does not do it — the browser does not paint a box
 * millions of pixels tall fast enough to keep up with the drag. A drawn row
 * stands on the page's own background over it.
 *
 * One block per run: a single row of empty cells, its column lines the cells'
 * own edges at the widths every row reads, and its row rules a background
 * repeated a row apart and moved to where the rows are. No taller than the
 * rows, so a short file is not drawn on past its last row.
 */
function skeleton(height: number, top: number): void {
  const held = order.pinned.length;
  const built = `${held}/${paintOrder.length}`;
  if (built !== skeletonFor) {
    forgetSkeleton();
    skeletonFor = built;
    skeletons = skeletonBlocks(held);
  }
  for (const block of skeletons) {
    block.style.height = `${height}px`;
    block.style.backgroundPositionY = `${-(top % ROW)}px`;
    block.classList.toggle("adaptive", rowHeights.total !== rows.height * ROW);
  }
}

/** The skeleton's blocks, put behind whatever rows each run already holds. */
function skeletonBlocks(held: number): HTMLElement[] {
  const runs: Array<[HTMLElement, number, number]> = [];
  for (const pane of panes) {
    if (shape.numbered) {
      runs.push([pane.body.numbers, 0, 0]);
    }
    if (held) {
      runs.push([pane.body.pins, 0, held]);
    }
    runs.push([pane.body.track, held, paintOrder.length]);
  }
  return runs.map(([into, from, to]) => {
    const block = element("div", "skeleton");
    block.setAttribute("aria-hidden", "true");
    for (let index = from; index < to; index += 1) {
      const cell = element("div", "cell");
      cell.style.width = widthAt(index);
      block.append(cell);
    }
    into.prepend(block);
    return block;
  });
}

/** Take the skeleton away, for a layout that has changed or a grid emptied. */
function forgetSkeleton(): void {
  for (const block of skeletons) {
    block.remove();
  }
  skeletons = [];
  skeletonFor = "";
}

/** Take a row off the screen again, wherever its parts were put. */
function erase(row: number, held: Drawn): void {
  for (const part of held.parts) {
    closePointerCard(part);
    unwashRowIn(part);
    part.remove();
  }
  drawn.delete(row);
  outlineAround(row);
}

/**
 * One row as one pane draws it: that pane's own file's cells, at that row.
 *
 * Two elements where anything is pinned, because the two runs are two boxes:
 * the pinned one sits outside the scroll and the other slides underneath it
 * (ADR-0008). The cells are already in paint order — the pinned run first — so
 * the split between them is a count and not a lookup. One element when nothing
 * is pinned, which is the ordinary comparison and the one that must not pay
 * for this.
 */
function paneRow(row: number, painted: PaintedRow, pane: Pane): HTMLElement[] {
  const cells = cellsOn(painted, pane.side);
  const held = order.pinned.length;
  // Each run with the place in paint order its first cell is at, which is
  // the width property its cells read.
  const runs: Array<[HTMLElement, typeof cells, number]> = held
    ? [
        [pane.body.pins, cells.slice(0, held), 0],
        [pane.body.track, cells.slice(held), held],
      ]
    : [[pane.body.track, cells, 0]];
  const drawnRuns = runs.map(([into, run, from]) => {
    const drawn = statusRow(row, painted);
    drawn.style.top = topOf(row);
    drawn.dataset.at = String(painted.alignmentIndex);
    drawn.dataset.sorted = String(painted.sortedIndex);
    inFileOf(drawn, painted.inFile[pane.side]);
    drawn.append(
      ...run.map((cell, index) => {
        const column = paintOrder[from + index];
        const key = column?.key ?? "";
        const number = column !== undefined && numeric(typeOn(column, pane.side));
        const box = cellBox(cell, key, painted.lit[pane.side], number);
        box.style.width = widthAt(from + index);
        box.dataset.key = key;
        box.setAttribute("role", "gridcell");
        if (cell.mark) {
          box.classList.add(cell.mark);
        }
        if (column && rightAligned(column, pane.side)) {
          box.classList.add("numeric");
        }
        if (cell.missing) {
          box.classList.add("missing");
        }
        return box;
      }),
    );
    markSelected(drawn, pane.side);
    into.append(drawn);
    return drawn;
  });
  // The row's header is its number where the grid numbers its rows. Where it
  // does not, nowhere in the pane says what the row is, so a header only a
  // screen reader finds does, ahead of the row's first cell: named rather than
  // holding the words, so the browser has no text of its own to lay out.
  const inFile = shownNumber(pane.side, painted.inFile[pane.side]);
  const header = shape.numbered
    ? text("div", "cell rownumber", inFile === null ? "" : numeral(inFile))
    : element("div", "said");
  spokenHeader(header, rowHeader(shape, painted.status, inFile));
  if (!shape.numbered) {
    drawnRuns[0]?.prepend(header);
  }
  const parts = shape.numbered ? [numbered(row, painted, pane, header), ...drawnRuns] : drawnRuns;
  stitched(parts, rowIndex(row), `row-${pane.side}-${row}`);
  if (!shape.numbered && rowMarked(painted.status, pane.side)) {
    parts.push(stripe(row, painted, pane));
  }
  return parts;
}

/**
 * The [[row mark]] where the grid draws no row numbers: a stripe at the pane's
 * left edge, outside the scroll, so it is on screen at every sideways scroll
 * (ADR-0096). Not a `row`, so it is neither measured nor read as one. Marked
 * with the row's status, because an orphan row's stripe is in its side's
 * orphan ink (ADR-0105).
 */
function stripe(row: number, painted: PaintedRow, pane: Pane): HTMLElement {
  const drawn = element("div", `stripe ${statusClass(painted)}`);
  drawn.style.top = topOf(row);
  drawn.style.height = `${rowHeights.height(row)}px`;
  drawn.dataset.at = String(painted.alignmentIndex);
  pane.stripes.append(drawn);
  return drawn;
}

/**
 * A row's box, marked with the row's status (its cells' rows for their marks,
 * its number's row for its [[row mark]]) and with whether a row above shares
 * its top line.
 */
function statusRow(row: number, painted: PaintedRow): HTMLElement {
  const drawn = element("div", `row ${statusClass(painted)}`);
  drawn.classList.toggle("nothing-above", nothingAbove(row));
  return drawn;
}

/** The class that marks a drawn row, or its stripe, with the row's status. */
function statusClass(painted: PaintedRow): string {
  return `s-${painted.status ?? "unchanged"}`;
}

/**
 * A drawn row marked with its place among the pane's file's data rows, from 0,
 * where the file has the row: what *Use selected row* reads the selected row's
 * place from (`fileRow` makes it the number drawn).
 */
function inFileOf(row: HTMLElement, inFile: number | null): void {
  if (inFile !== null) {
    row.dataset.file = String(inFile);
  }
}

/**
 * The row's place in the pane's own file, in the column held at the pane's edge: `header`, in a
 * box marked as its cells' rows are, for its [[row mark]] (ADR-0096).
 */
function numbered(row: number, painted: PaintedRow, pane: Pane, header: HTMLElement): HTMLElement {
  const number = statusRow(row, painted);
  number.style.top = topOf(row);
  number.style.height = `${rowHeights.height(row)}px`;
  number.dataset.at = String(painted.alignmentIndex);
  number.dataset.sorted = String(painted.sortedIndex);
  inFileOf(number, painted.inFile[pane.side]);
  number.append(header);
  markSelected(number, pane.side);
  pane.body.numbers.append(number);
  return number;
}

/**
 * A row's header, as a screen reader is told it: the first column, saying `said`.
 *
 * No cell says which column it is in. Every column is drawn in every row, in
 * paint order, and each row's parts are taken in in that order (`stitched`),
 * so a cell's place among its row's cells is its column's; an `aria-colindex`
 * on each would say it again, at a write per cell per frame.
 */
function spokenHeader(header: HTMLElement, said: string): void {
  header.setAttribute("role", "rowheader");
  if (header.textContent !== said) {
    header.setAttribute("aria-label", said);
  }
}

/**
 * A cell's box, holding its text with its [[filter match]]es lit, so the user
 * sees why its row is shown. Unlit where `lit` is false: the side of a
 * comparison's row the filter did not let through, drawn beside the one it did.
 * The engine says which side that is, since only it can ask a whole tree of a
 * row; where in the text a match is, is worked out here over the cells drawn,
 * which the engine would have to say for every row it let through.
 *
 * A changed text cell holds its text cut into what changed: a changed stretch
 * is marked, and a gap (where the other side has characters this one lacks)
 * draws nothing: only the value peek marks it. A match there is one ring
 * round its whole extent, with the changed stretches inside it keeping their
 * own ink (`ringMatches`). A `number` cell is a [[grouped number]], lit across
 * its commas (`LookingFor`).
 */
function cellBox(cell: Painted, key: string, lit: boolean, number: boolean): HTMLElement {
  const box = element("div", "cell");
  const looking = lit ? filterLooking() : undefined;
  const parts = looking ? matched(number ? looking.numbers : looking, key, cell) : [];
  if (cell.stretches) {
    // Its characters are cut by the diff, so it is not a whole-changed text, even
    // where none is marked (a side that only lost characters, ADR-0110).
    box.classList.add("stretched");
    box.append(
      ...ringMatches(parts, cell.stretches).map((piece) => {
        if (!("ring" in piece)) {
          return stretchPiece(piece);
        }
        const ring = element("mark", "matched");
        ring.append(...piece.ring.map(stretchPiece));
        return ring;
      }),
    );
    return box;
  }
  if (!parts.some((part) => part.hit)) {
    box.textContent = cell.text;
    return box;
  }
  box.append(...markedParts(parts));
  return box;
}

/** Text cut into `parts`, each matched part in a `mark`: a cell's filter match, a recent path's typed text. */
function markedParts(parts: readonly Part[]): Array<HTMLElement | string> {
  return parts.map((part) => (part.hit ? text("mark", "matched", part.text) : part.text));
}

/** What the filter on screen looks for, compiled once per filter rather than once per cell. */
function filterLooking(): LookingFor {
  const tree = lens.filter_tree ?? null;
  if (lookingCached?.tree !== tree) {
    lookingCached = { tree, looking: lookingFor(tree) };
  }
  return lookingCached.looking;
}

/**
 * The order the rows stand in, as the selection names it: the sort in force,
 * or the alignment's own while nothing is sorted.
 */
function rowOrder(): string {
  // A sorted position under a filter is a place among the rows it let through,
  // so a range made under one sort and filter says nothing under another.
  return lens.sort.length ? JSON.stringify([lens.sort, lens.filter_tree ?? null]) : UNSORTED;
}

/**
 * Where a drawn row stands: its alignment index, and its place in the order the
 * sort gives, through the whole-file lens — the coordinate a Shift-click range
 * made under a sort is held in.
 */
function rowAt(row: HTMLElement): RowAt {
  return {
    alignment: Number(row.dataset.at),
    sorted: Number(row.dataset.sorted),
  };
}

/** The columns' keys in the order they are drawn, which a Shift-click's range is taken in. */
function drawnKeys(): string[] {
  return paintOrder.map((column) => column.key);
}

/**
 * The rows and the columns a viewer's grid shows, for the Save as card: the
 * filter's count, and the columns on screen. None in a comparison, or while the
 * filter runs.
 */
function saveCounts(): GridCounts | undefined {
  return shape.viewer && shown.total !== undefined
    ? { rows: shown.total, columns: drawnKeys().length }
    : undefined;
}

/**
 * What the grid shows that the Save as panel names: the page, the filter as
 * typed, the pressed counts and the sort in words, and by choice the file's
 * name, its column count and its columns not drawn.
 */
function saveShown(): Shown {
  const name = (key: string) => columns.find((column) => column.key === key)?.name ?? key;
  const drawn = new Set(drawnKeys());
  const choices: [SaveWhat, (column: Column) => boolean][] = named.viewer
    ? [["shown", () => true]]
    : [
        ["diff", () => true],
        ["left", (column) => column.left_index !== null],
        ["right", (column) => column.right_index !== null],
      ];
  const by = <T>(of: (has: (column: Column) => boolean, what: SaveWhat) => T) =>
    Object.fromEntries(choices.map(([what, has]) => [what, of(has, what)]));
  return {
    page,
    total: sourceRows,
    filter: lens.filter_tree ? filterShown : undefined,
    opened: named.viewer ? undefined : rows.opened().length,
    pressed: lens.filter.map(
      (count) =>
        `the ${count.kind === "minor" ? "unimportant" : "changed"} count of ${name(count.column)}`,
    ),
    sort: lens.sort.map((sorted) => `${name(sorted.column)}, ${sorted.direction}`),
    files: by((_, what) =>
      (what === "left" || what === "right") && feet ? tabTitle(feet[what].title) : undefined,
    ),
    columns: by((has) => columns.filter(has).length),
    hidden: by((has) =>
      columns
        .filter((column) => has(column) && !drawn.has(column.key))
        .map((column) => column.name),
    ),
  };
}

/**
 * A header clicked: its column selected (ADR-0039).
 *
 * Not a click on anything the header already does — a count, a role, the ⋮,
 * the edge a width is dragged by — which each keep their own click.
 */
function headerClicked(event: MouseEvent): void {
  const target = event.target as Element;
  const cell = target.closest<HTMLElement>(".headers .cell");
  if (!cell?.dataset.key || target.closest("button, input, select, .grip, .statsword")) {
    return;
  }
  reselect(clickHeader(selection, cell.dataset.key, clickOf(event), drawnKeys()), "at once");
}

/**
 * A click in the grid's body, on a row's number or on a cell: the row or the
 * cell selected (ADR-0039). Anywhere else in a row — a [[collapsed run]]'s
 * marker, which is not a row and keeps its own click, or the space past the
 * last column — selects nothing.
 */
function bodyClicked(event: MouseEvent): void {
  const target = event.target as Element;
  const pointed = pointedAt(target);
  if (pointed?.kind === "row") {
    rowPane = paneOf(target);
    reselect(clickRow(selection, pointed.at, clickOf(event), rowOrder()), "at once");
  } else if (pointed?.kind === "cell") {
    const { at, column, side } = pointed;
    reselect(
      clickCell(selection, at, column, side, clickOf(event), drawnKeys(), rowOrder()),
      "at once",
    );
    navigationAnchor = { alignment: at.alignment };
    // The rows are owned by the grid, not inside its box, so a click on a cell
    // does not focus the grid by itself. Tab then goes on from this pane.
    panes.find((pane) => pane.side === side)?.head.box.focus({ preventScroll: true });
  }
}

/**
 * What the grid's context menu was opened on last: the cell *Show Full Value*
 * opens on, and the row *Copy Row* copies.
 */
let menuPointed: Pointed | undefined;

/**
 * A right-click on the grid, before VS Code's context menu opens (ADR-0068).
 *
 * The menu is VS Code's own: its items are the manifest's, picked by the
 * context data on the element right-clicked, which VS Code reads after this
 * handler. A value cell gets *Show Full Value*, *Copy Selection* and *Copy
 * Row*, a row's number *Copy Selection* and *Copy Row*, a header only *Copy
 * Selection*, a [[collapsed run]]'s marker no menu, and nothing on the grid
 * the webview's own Cut, Copy and Paste. A field or a button in a header keeps
 * the webview's own menu.
 *
 * A right-click outside the [[grid selection]] selects what it is on first,
 * as a click does; one inside keeps it (`clickRight`).
 *
 * Shift+F10 and the Menu key send the same event to the focused grid. They get
 * the menu of the active cell, else of the selected header, else no item.
 */
function rightClicked(event: MouseEvent): void {
  const target = event.target as Element;
  if (target.closest(".row.marker")) {
    event.preventDefault();
    return;
  }
  if (target.closest("input, textarea, select, button")) {
    sheet.dataset.vscodeContext = "{}";
    return;
  }
  // Shift+F10 and the Menu key: the event is on the grid with the focus, not
  // on a cell. It is a right-click on what the keys point at. A mouse
  // right-click on the grid box, where no cell is, is not.
  const fromKeyboard = menuKeyDown && focusedPane()?.head.box === target;
  menuKeyDown = false;
  const pointed = fromKeyboard ? keyPointed() : pointedAt(target);
  menuPointed = pointed;
  // On the grid and not on each cell, so a draw writes nothing for it: VS Code
  // reads it after this handler, from the element right-clicked up.
  sheet.dataset.vscodeContext = JSON.stringify({
    preventDefaultContextMenuItems: true,
    captainGridMenu: pointed?.kind === "cell" ? "value" : pointed?.kind,
  });
  if (!pointed || fromKeyboard) {
    return;
  }
  // A Mac selects the word under a right-click, which would be copied in
  // place of the grid selection.
  const text = document.getSelection();
  if (text && !text.isCollapsed && sheet.contains(text.anchorNode)) {
    text.removeAllRanges();
  }
  const next = clickRight(selection, pointed, drawnKeys(), rowOrder());
  if (next === selection) {
    return;
  }
  reselect(next, "at once");
  if (pointed.kind === "row") {
    rowPane = paneOf(target);
  } else if (pointed.kind === "cell") {
    navigationAnchor = { alignment: pointed.at.alignment };
  }
}

/**
 * Whether the last key pressed is a menu key (`VIEW_KEYS.cellMenu` or
 * `VIEW_KEYS.cellMenuKey`), so the `contextmenu` event that follows is from the
 * keyboard. A pointer press clears it.
 */
let menuKeyDown = false;

/** Keep `menuKeyDown` up to date as `event` goes down, and open the menu on Shift+F10. */
function menuKeyPressed(event: KeyboardEvent): void {
  const shiftF10 = event.key === "F10" && modifiersHeld(event) === "shift";
  menuKeyDown = event.key === "ContextMenu" || shiftF10;
  if (shiftF10) {
    openMenuFromKey(event);
  }
}

/**
 * Fire the focused grid's `contextmenu` for Shift+F10, under the active cell,
 * else under the selected header, else at the grid's corner.
 *
 * The browser fires `contextmenu` for the Menu key, and for Shift+F10 on
 * Windows and Linux but not on a Mac. So the view stops the browser's event
 * and fires its own, on each platform. VS Code's webview opens its menu for
 * that event too.
 */
function openMenuFromKey(event: KeyboardEvent): void {
  const box = focusedPane()?.head.box;
  if (!box) {
    return;
  }
  event.preventDefault();
  const id = box.getAttribute("aria-activedescendant");
  const column = menuColumn(selection);
  const under =
    (id && document.getElementById(id)) ||
    (column === undefined
      ? null
      : box.querySelector(`.headers .cell[data-key="${CSS.escape(column)}"]`));
  const at = (under ?? box).getBoundingClientRect();
  box.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: at.left,
      clientY: under ? at.bottom : at.top,
    }),
  );
}

/**
 * What a menu key on the focused grid is on: the active cell, else the selected
 * header (the end of a range of columns). Nothing if neither is there.
 */
function keyPointed(): Pointed | undefined {
  const { active } = selection;
  if (active) {
    return { kind: "cell", at: active.at, column: active.column, side: active.side };
  }
  const column = menuColumn(selection);
  return column === undefined ? undefined : { kind: "header", column };
}

/**
 * What on the grid `target` is: a cell, a row's number or a header; or nothing
 * a click or a menu is for. Not a header's width edge or type word, which keep
 * their own clicks.
 */
function pointedAt(target: Element): Pointed | undefined {
  const header = target.closest<HTMLElement>(".headers .cell[data-key]");
  if (header) {
    return header.dataset.key && !target.closest(".grip, .statsword")
      ? { kind: "header", column: header.dataset.key }
      : undefined;
  }
  const row = target.closest<HTMLElement>(".row[data-at]");
  if (!row?.dataset.at) {
    return undefined;
  }
  if (target.closest(".cell.rownumber")) {
    return { kind: "row", at: rowAt(row) };
  }
  const key = target.closest<HTMLElement>(".cell[data-key]")?.dataset.key;
  const side = paneOf(row);
  return key !== undefined && side
    ? { kind: "cell", at: rowAt(row), column: key, side }
    : undefined;
}

/** The pane an element of the grid's body is drawn in. */
function paneOf(drawn: Element): PaneSide | undefined {
  return panes.find((pane) => pane.body.box.contains(drawn))?.side;
}

/** An item of the grid's context menu, relayed by the host, on what was right-clicked last. */
function gridMenu(item: GridMenuItem): void {
  if (item === "showFullValue" && menuPointed?.kind === "cell") {
    openPeek(menuPointed);
  } else if (item === "copySelection") {
    copySelection(null);
  } else if (item === "copyRow" && menuPointed && menuPointed.kind !== "header") {
    copyCells(null, copyingRow(menuPointed.at, drawnKeys(), rowOrder()));
  }
}

/**
 * A cell double-clicked: its row selected, as a plain click on the row's
 * number selects it — the way to a row where the grid draws no numbers
 * (ADR-0039). The two clicks before it have selected the cell; this starts over.
 */
function cellDoubleClicked(event: MouseEvent): void {
  const target = event.target as Element;
  const row = target.closest<HTMLElement>(".row[data-at]");
  if (row?.dataset.at && target.closest(".cell[data-key]")) {
    // The two clicks before it have made the cell the active cell, which stays.
    reselect(selectActiveRows(selection, rowOrder()), "at once");
  }
}

/**
 * Cmd+C (Ctrl+C off a Mac) with something selected in the grid: its cells
 * copied, as a spreadsheet's are. Whether the key was the copy's.
 *
 * Taken on the key rather than left to the copy VS Code sends back for it,
 * which reaches a [[viewer]] in a notebook's output in the notebook's frame
 * and not in this one; and kept from VS Code, so that copy is not sent too.
 */
function copyKeyed(event: KeyboardEvent): boolean {
  const command = onMac() ? event.metaKey : event.ctrlKey;
  if (!command || event.altKey || event.shiftKey || event.key.toLowerCase() !== "c") {
    return false;
  }
  if (!copySelection(event.target)) {
    return false;
  }
  event.preventDefault();
  event.stopPropagation();
  return true;
}

/** A copy from a menu, with something selected in the grid: its cells copied, as on the key. */
function copied(event: ClipboardEvent): void {
  if (copySelection(event.target)) {
    event.preventDefault();
  }
}

/** Whether a selection copy is waiting on the engine, so a second ask for it is the same one. */
let selectionCopying = false;

/**
 * Whether Cmd+C with the focus on `target` copies a selection's cells, on
 * either page: not while a field has the focus or text is selected, which
 * copy as they always have.
 */
function copiesCells(target: EventTarget | null): boolean {
  return !inField(target) && (document.getSelection()?.isCollapsed ?? true);
}

/**
 * Put the cells the [[grid selection]] holds on the clipboard (`copyCells`).
 * On the Columns page, the stats of the page's own selection (`copyStats`).
 */
function copySelection(target: EventTarget | null): boolean {
  return page === "rows"
    ? copyCells(target, copying(selection, drawnKeys()))
    : copyStats(target, columnsView.copyText());
}

/**
 * Put the Columns page's selected cells on the clipboard: `text`, which the page
 * writes from the stats it holds (`copyText`), so no engine is asked; the host
 * writes it, as it writes the grid's cells. Whether there was a selection to
 * copy, on the same terms as `copyCells`.
 */
function copyStats(target: EventTarget | null, text: string | undefined): boolean {
  if (text === undefined || !copiesCells(target)) {
    return false;
  }
  // The banner says what went wrong.
  void questions.clipboard(text).catch(() => {});
  return true;
}

/** The rows `wanted` names, as the engine's copy and figures take them; every row shown for none. */
function copiedRows(wanted: Copying): CopiedRows[] | null {
  return (
    wanted.rows?.map((span) => ({
      sorted: span.order !== UNSORTED,
      first: span.from,
      last: span.to,
    })) ?? null
  );
}

/**
 * Put the cells `wanted` names on the clipboard, as the text Excel and
 * LibreOffice paste: the engine reads them, since the grid has only a
 * [[window]] of the rows, and the host writes them. Whether there were cells
 * to copy — none while a field has the focus or text is selected, which copy
 * as they always have. The grid selection's cells, or the one row *Copy Row*
 * copies (ADR-0068).
 */
function copyCells(target: EventTarget | null, wanted: Copying | undefined): boolean {
  if (!wanted || !copiesCells(target)) {
    return false;
  }
  if (selectionCopying) {
    return true;
  }
  selectionCopying = true;
  void questions
    .copy({
      lens,
      rows: copiedRows(wanted),
      opened: rows.opened(),
      columns: wanted.columns,
      sides: wanted.side ? [wanted.side] : panes.map((pane) => pane.side),
      header: wanted.header,
    })
    // The banner says what went wrong.
    .catch(() => {})
    .finally(() => {
      selectionCopying = false;
    });
  return true;
}

/**
 * The [[selection figures]] of the grid selection, on the Rows page: asked of
 * the engine once the selection settles, and shown in the foot of each pane as
 * its side's come (`FigureCount`). Asked with the copy's own question, less the
 * header, so the figures are of the cells a copy takes (ADR-0107). The lens,
 * the runs opened in place and the columns drawn are read when the ask goes.
 *
 * shortcut: `rows.height` counts a [[collapsed run]]'s marker as a row shown,
 * so a whole column over one row and one marker shows the figures of one
 * cell; count the data rows the lens shows if a user meets it.
 */
const figureCount = new FigureCount({
  wanted: () => (page === "rows" ? figuring(selection, drawnKeys(), rows.height) : undefined),
  sides: () => panes.map((pane) => pane.side),
  count: (wanted, side) =>
    questions.figures({
      lens,
      rows: copiedRows(wanted),
      opened: rows.opened(),
      columns: wanted.columns,
      sides: [side],
    }),
  cancel: () => questions.cancel("figures"),
  show: showFigures,
});

/** What each pane's foot shows of the figures now, by its side. */
let figured: FootFigured = {};

/** The selection, or what its figures are of, changed: count them again (`FigureCount`). */
function refigure(when: FiguresAsked = "settled"): void {
  figureCount.refigure(when);
  markFiguring();
}

/**
 * The live region that says the figures is busy while the figures of the
 * selection are still to come (`FigureCount.counting`), so a screen reader
 * waits for them. The UI suite waits on it too, where the foot does not
 * change (the same figures again).
 */
function markFiguring(): void {
  const busy = String(figureCount.counting);
  if (figuresNews.getAttribute("aria-busy") !== busy) {
    figuresNews.setAttribute("aria-busy", busy);
  }
}

/** A side's figures, where they are counted; none while they are counted or where there are none. */
function countedOf(shown: Figured | undefined): Figures | undefined {
  return shown?.kind === "counted" ? shown.figures : undefined;
}

/**
 * Show `shown` in the feet of their panes. Once no side still counts, say the
 * figures, each side's named where both have them, where they are not the
 * figures said last.
 */
function showFigures(shown: FootFigured): void {
  const was = figured;
  figured = shown;
  const written = panes.flatMap(({ side }) => {
    const figures = countedOf(shown[side]);
    return figures ? [{ side, figures: footFigures(figures) }] : [];
  });
  // The old figures a foot keeps while its side's new ones come are not said.
  const said = figureCount.counting
    ? ""
    : written
        .map(({ side, figures }) =>
          written.length > 1
            ? `${SIDE_WORDS[side]}: ${figuresSaid(figures)}`
            : figuresSaid(figures),
        )
        .join("; ");
  // Said once: figures that go keep their words, so the same figures that
  // come back are not said again.
  if (said !== "" && figuresNews.textContent !== said) {
    figuresNews.textContent = said;
  }
  markFiguring();
  for (const pane of panes) {
    if (was[pane.side] !== shown[pane.side]) {
      paintFigures(pane);
    }
  }
}

/** One figure's button in a pane's foot, made once, and the figure it shows now (`paintFigures`). */
type KeptFigure = {
  button: HTMLButtonElement;
  value: HTMLElement;
  /** What the click, the hover card and the aria label read; none while the figure is gone. */
  figure: FootFigure | undefined;
  hover: HoverCard;
};

/** The parts of a pane's foot that show its [[selection figures]], made once (`figureParts`). */
type FigureParts = {
  box: HTMLElement;
  figures: Record<FootFigure["label"], KeptFigure>;
  /** `Σ`, where no figure fits (`footFit`). */
  sigma: HTMLElement;
  /** The room the pane's strip of [[sheet tabs]] keeps for Count and Sum (`stripRoom`). */
  reserve: number;
  /** What the last `fitFoot` was chosen from (`fitFrom`): the next one skips while it is the same. */
  fitted: readonly unknown[];
};

/** The figures in the order the foot shows them, left to right. */
const FIGURE_LABELS: readonly FootFigure["label"][] = ["Count", "Sum", "Average"];

/** Each pane's kept figure parts (`figureParts`). */
const figurePartsOf = new WeakMap<Pane, FigureParts>();

/**
 * A pane's figure parts, made the first time and kept after: the buttons of
 * Count, Sum and Average and their words, and `Σ`, all hidden
 * until there is a figure. Directly to the left of the shape.
 */
function figureParts(pane: Pane): FigureParts {
  const made = figurePartsOf.get(pane);
  if (made) {
    return made;
  }
  const figures = Object.fromEntries(
    FIGURE_LABELS.map((label) => [label, figureButton(pane, label)]),
  ) as Record<FootFigure["label"], KeptFigure>;
  const parts: FigureParts = {
    box: element("span", "footfigures"),
    figures,
    sigma: element("span", "footsigma"),
    reserve: STRIP_RESERVE,
    fitted: [],
  };
  parts.box.append(...FIGURE_LABELS.map((label) => figures[label].button));
  for (const part of [parts.box, parts.sigma]) {
    part.hidden = true;
  }
  pane.footEnd.prepend(parts.box, parts.sigma);
  figurePartsOf.set(pane, parts);
  return parts;
}

/**
 * Make a kept part of the foot the item `fit` of `footFit`, which `fitFoot`
 * shows or hides; or, with no `fit`, take it out of the items, hidden. Each
 * write is only of what changed, so the foot does not change for nothing.
 */
function fitAs(part: HTMLElement, fit: FootItem | "sigma" | undefined): void {
  if (fit === undefined) {
    part.removeAttribute("data-fit");
    if (!part.hidden) {
      part.hidden = true;
    }
  } else if (part.dataset.fit !== fit) {
    part.dataset.fit = fit;
  }
}

/**
 * The [[selection figures]] in a pane's foot, directly to the left of the
 * shape, where they are of its side, muted in their place where the count of
 * the new ones is late, as `footParts` gives them. A count draws no text and
 * no spinner, so a wait moves nothing. The shape keeps the right end, so a
 * selection does not move it (ADR-0107). `Σ` stands for the figures where
 * none fits (`fitFoot`), so in a narrow foot the size and the shape go first,
 * and nothing overlaps.
 *
 * The parts are made once (`figureParts`). A new set of figures writes only
 * the number of a figure whose number changed, and shows or hides a figure
 * that came or went, so the foot does not flash (ADR-0107).
 */
function paintFigures(pane: Pane): void {
  const parts = figureParts(pane);
  const shown = figured[pane.side];
  const drawn = footParts(shown);
  for (const label of FIGURE_LABELS) {
    const kept = parts.figures[label];
    const part = drawn.find((each) => "figure" in each && each.fit === label);
    const figure = part && "figure" in part ? part.figure : undefined;
    if (!figure) {
      if (kept.figure) {
        kept.hover.cancel();
      }
      kept.figure = undefined;
      fitAs(kept.button, undefined);
      continue;
    }
    kept.figure = figure;
    if (kept.value.textContent !== figure.value) {
      kept.value.textContent = figure.value;
      kept.button.setAttribute("aria-label", `${label} ${figure.value}`);
    }
    // Old figures whose new ones are late: the class changes only when the state does.
    kept.button.classList.toggle("muted", part !== undefined && "muted" in part);
    fitAs(kept.button, label);
  }
  const sigma = drawn.find((part) => "sigma" in part);
  if (sigma && parts.sigma.textContent !== sigma.sigma) {
    parts.sigma.textContent = sigma.sigma;
  }
  fitAs(parts.sigma, sigma ? "sigma" : undefined);
  const none = drawn.length === 0;
  if (parts.box.hidden !== none) {
    parts.box.hidden = none;
  }
  fitFoot(pane);
}

/**
 * One of the [[selection figures]] in a pane's foot, made once: a button that
 * puts its value on the clipboard, without groups, through the host as a copy
 * of cells does. Its own hover card says what it is of and that a click copies
 * it; the right Sum's card also gives the left Sum and the difference, where
 * the left foot shows a Sum (`sumChange`). Over a figure, the foot's own card
 * closes. The click and the card read the figure the button shows when they
 * are used.
 */
function figureButton(pane: Pane, label: FootFigure["label"]): KeptFigure {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "footfigure";
  const value = text("span", "figurevalue", "");
  button.append(text("span", "figurelabel", label), value);
  const kept: Omit<KeptFigure, "hover"> = { button, value, figure: undefined };
  button.addEventListener("click", () => {
    if (kept.figure) {
      // The banner says what went wrong.
      void questions.clipboard(kept.figure.copied).catch(() => {});
    }
  });
  const footHover = footHovers.get(pane.footEnd);
  button.addEventListener("mouseenter", () => footHover?.leave());
  button.addEventListener("mouseleave", () => footHover?.enter());
  const hover = hoverCard(button, {
    show: () => {
      const written = kept.figure;
      if (!written) {
        return false;
      }
      const change = label === "Sum" ? sumChangeOf(figured, pane.side) : undefined;
      delete barCard.dataset.step;
      showBarCard(figureCard(written, change), button);
      return true;
    },
    hide: hideBarCard,
  });
  return Object.assign(kept, { hover });
}

/**
 * The width of an item of a pane's foot alone, less the items inside it (the
 * size is inside the shape's box). Measured where it is when the foot draws
 * it, else as a copy out of sight (`footMeasure`), so the foot never shows and
 * hides an item to measure it.
 */
function fitWidth(part: HTMLElement): number {
  if (part.getClientRects().length > 0) {
    let width = part.getBoundingClientRect().width;
    for (const inner of Array.from(part.querySelectorAll<HTMLElement>("[data-fit]"))) {
      width -= inner.getBoundingClientRect().width;
    }
    return width;
  }
  const copy = part.cloneNode(true) as HTMLElement;
  copy.hidden = false;
  for (const inner of Array.from(copy.querySelectorAll("[data-fit]"))) {
    inner.remove();
  }
  footMeasure.firstElementChild!.replaceChildren(copy);
  const width = copy.getBoundingClientRect().width;
  copy.remove();
  return width;
}

/**
 * What a pane's foot fits from: its room, its strip of [[sheet tabs]], and each
 * item with what sets its width. The same list means the same fit (`fitFoot`).
 */
function fitFrom(pane: Pane, parts: readonly HTMLElement[]): unknown[] {
  const strip = pane.foot.querySelector<HTMLElement>(".sheetstrip");
  const held = strip ? stripOf.get(strip) : undefined;
  return [
    pane.foot.clientWidth,
    strip,
    held?.least,
    held?.all,
    strip?.style.width,
    ...parts.flatMap((part) => [part, part.dataset.fit, part.className, part.textContent]),
  ];
}

/**
 * Give a pane's foot the items that fit (`footFit`): each one measured whole
 * (`fitWidth`), in the room the foot has less the strip of [[sheet tabs]]
 * (`fitStrip`). It runs as the room or an item changes, before the screen
 * paints. It stops at once when the room, the strip, the set of items and
 * their words are the same as at its last run. So a selection with the same
 * digits measures nothing. It sets `hidden` only on an item whose place
 * changed, so an item that drops goes once and does not flash (ADR-0107).
 */
function fitFoot(pane: Pane): void {
  const kept = figureParts(pane);
  const parts = Array.from(pane.footEnd.querySelectorAll<HTMLElement>("[data-fit]"));
  const from = fitFrom(pane, parts);
  if (from.length === kept.fitted.length && from.every((each, at) => each === kept.fitted[at])) {
    return;
  }
  const widths: Partial<Record<FootItem, number>> = {};
  let sigma = 0;
  for (const part of parts) {
    const width = fitWidth(part);
    if (part.dataset.fit === "sigma") {
      sigma = width;
    } else {
      widths[part.dataset.fit as FootItem] = width;
    }
  }
  const end = getComputedStyle(pane.footEnd);
  const room = pane.foot.clientWidth - parseFloat(end.paddingLeft) - parseFloat(end.paddingRight);
  const fit = footFit(widths, sigma, room - fitStrip(pane, widths, room));
  for (const part of parts) {
    const item = part.dataset.fit;
    const hidden = item === "sigma" ? !fit.sigma : !fit.shown.includes(item as FootItem);
    if (part.hidden !== hidden) {
      part.hidden = hidden;
    }
  }
  // Read after the strip got its width, so the next run sees the same.
  kept.fitted = fitFrom(pane, parts);
}

/**
 * The open [[value peek]], and what had the focus before it took it, which it
 * gives back when a key closes it.
 */
let peek: { box: HTMLElement; opener: Element | null } | undefined;

/**
 * The [[value peek]] (ADR-0068): the full text of the active cell, over the
 * grid. One drawing for a [[viewer]] and a comparison alike. A comparison shows
 * each side of the row that has a value, left above right, with the characters
 * that changed marked, or a line that says the pair is too long to mark.
 *
 * It reads the [[window]] the row was drawn from, and never asks the [[engine]].
 * Nothing when the active cell's row is not drawn.
 */
function openPeek(active: ActiveCell): void {
  const shown = peekCells(active);
  const column = paintOrder.find((each) => each.key === active.column);
  if (!shown || !column) {
    return closePeek(false);
  }
  const { sides, tooLong } = shown;
  const box = peek?.box ?? element("div", "peek");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", PEEK.dialog(column.name));
  box.tabIndex = -1;
  // A rebuild removes the close button. Where it had the focus, the peek takes the focus.
  const focusInside =
    peek !== undefined && box.contains(document.activeElement) && document.activeElement !== box;
  box.replaceChildren(
    peekHead(column.name),
    ...sides.map((side) => peekSide(side, sides.length > 1 || !shape.viewer)),
  );
  if (focusInside) {
    box.focus({ preventScroll: true });
  }
  if (tooLong) {
    box.append(text("div", "peeknote", PEEK.tooLong));
  }
  box.scrollTop = 0;
  if (!peek) {
    peek = { box, opener: document.activeElement };
    document.body.append(box);
    box.focus({ preventScroll: true });
  }
  placePeek(active);
}

/**
 * The value peek's head: the column's name, the key that closes it, and a close
 * button, so a user who did not open it by key sees how to close it.
 */
function peekHead(name: string): HTMLElement {
  const shut = closeButton("peekclose", PEEK.closeButton, () => closePeek(true));
  shut.setAttribute("aria-keyshortcuts", "Escape");
  const head = element("div", "peekhead");
  head.append(
    text("span", "peekcolumn", name),
    text("span", "peekkeys", PEEK.closeKey(keysSaid(VIEW_KEYS.close, onMac()))),
    shut,
  );
  return head;
}

/** One side's value, named for its side where the tab has two. */
function peekSide(side: PeekSide, named: boolean): HTMLElement {
  const held = element("div", `peekside ${side.side}`);
  if (named) {
    held.append(text("div", "peekname", PEEK.sides[side.side]));
  }
  const value = element("div", "peektext");
  side.lines.forEach((line, at) => {
    if (at > 0) {
      value.append("\n");
    }
    for (const piece of line) {
      const edit = piece.changed ? " peekedit" : "";
      if (piece.kind === "text" && !piece.changed) {
        value.append(piece.text);
      } else if (piece.kind === "text") {
        value.append(text("span", "peekedit", piece.text));
      } else if (piece.kind === "empty") {
        // Drawn by the stylesheet, so a copy of the text does not take it.
        const empty = element("span", "peekempty");
        empty.dataset.word = PEEK.empty;
        value.append(empty);
      } else {
        value.append(text("span", `peek${piece.kind}${edit}`, piece.text));
      }
    }
  });
  held.append(value);
  return held;
}

/**
 * The cells of the active cell's row, each side's, as the grid drew them; or
 * nothing where the row is not drawn or its window has gone.
 */
function peekCells(active: ActiveCell): Peek | undefined {
  const at = String(active.at.alignment);
  const found = [...drawn].find(([, held]) => held.rows.some((part) => part.dataset.at === at));
  const entry = found && entryAt(found[0]);
  const index = paintOrder.findIndex((column) => column.key === active.column);
  if (!entry || index < 0) {
    return undefined;
  }
  const painted = paintRow(entry, paintOrder);
  const column = paintOrder[index]!;
  return peekOf(
    panes.map(({ side }) => ({
      side,
      cell: painted[side][index]!,
      type: typeOn(column, side),
    })),
  );
}

/**
 * The value peek put under the active cell, or over it where there is no room
 * below, and kept inside the tab. Hidden while the cell is not drawn, so it
 * does not stand over rows it is not for.
 */
function placePeek(active: ActiveCell): void {
  const box = peek?.box;
  const pane = panes.find((each) => each.side === active.side);
  const cell = pane?.body.box.querySelector(
    `.row[data-at="${active.at.alignment}"] .cell[data-key="${CSS.escape(active.column)}"]`,
  );
  if (!box) {
    return;
  }
  box.style.visibility = cell ? "" : "hidden";
  if (!cell) {
    return;
  }
  const at = cell.getBoundingClientRect();
  const size = box.getBoundingClientRect();
  const below = at.bottom + 2 + size.height <= window.innerHeight - 4;
  const top = below ? at.bottom + 2 : at.top - 2 - size.height;
  box.style.top = `${Math.max(4, top)}px`;
  box.style.left = `${Math.max(4, Math.min(at.left, window.innerWidth - 4 - size.width))}px`;
}

/**
 * Close the value peek. The focus goes back to where it was before, where a
 * key closed it or the value peek still held the focus; a click outside takes
 * the focus to what it clicked.
 */
function closePeek(refocus: boolean): void {
  if (!peek) {
    return;
  }
  const { box, opener } = peek;
  const held = box.contains(document.activeElement);
  peek = undefined;
  box.remove();
  if ((refocus || held) && opener instanceof HTMLElement && opener.isConnected) {
    opener.focus({ preventScroll: true });
  }
}

/**
 * A key the [[grid selection]] answers (`selectionKey`), on the page that
 * shows: the Rows page's grid here, the Columns page's stats tables in
 * `columns-view.ts`. Whether the key was the selection's, so the page does
 * not also scroll by it.
 */
function selectionKeyed(event: KeyboardEvent): boolean {
  if (columnMenu || kindsMenu || goPanel) {
    return false;
  }
  // The Columns page's own selection and its keys (`columns-view.ts`).
  if (page === "columns") {
    return columnsView.keyed(event);
  }
  return selectionKey(event, {
    selection,
    layout: drawnKeys(),
    order: rowOrder(),
    beside: (at, side, step) => drawnBeside(at.alignment, side, step),
    // The active cell is off screen and the focus is in its grid: the first
    // arrow brings it back, as a spreadsheet does, so a screen reader is not
    // left pointing at nothing. Else, off screen or beyond the window that has
    // landed, the key scrolls as ever.
    lost: (from) => from.kind === "cell" && gridFocused(from.side) && revealActive(from),
    reselect,
    reveal: (to, column) => {
      if (column !== undefined) {
        revealPainted(column);
      }
      if (to === undefined) {
        return;
      }
      const top = viewTop();
      const step = stepTop(rowHeights.top(to.row), top, viewport(), rowHeights.height(to.row));
      // Left alone when the row is on screen: a stretched scroll set to where it
      // already is can round a pixel away from it.
      if (step !== top) {
        scrollTo(step);
      }
    },
  });
}

/**
 * The row drawn `step` rows from the drawn row at alignment index `alignment`,
 * in the pane `side` or either: where it is drawn and where it stands. A
 * [[collapsed run]]'s marker is not a row and is stepped over. Nothing when the
 * row is not drawn, or the one to go to has not landed yet; the row itself when
 * it is the first or the last there is.
 */
function drawnBeside(
  alignment: number,
  side: PaneSide | undefined,
  step: number,
): { row: number; at: RowAt } | undefined {
  const box = panes.find((pane) => pane.side === side)?.body.box;
  const rowOf = (held: Drawn): HTMLElement | undefined =>
    held.parts.find(
      (part) => part.matches(".row[data-at]") && (box === undefined || box.contains(part)),
    );
  const here = [...drawn].find(([, held]) => rowOf(held)?.dataset.at === String(alignment));
  if (!here) {
    return undefined;
  }
  let found = here;
  if (step !== 0) {
    for (let next = here[0] + step; next >= 0 && next < rows.height; next += step) {
      const there = drawn.get(next);
      if (!there || there.pending) {
        return undefined;
      }
      if (rowOf(there)) {
        found = [next, there];
        break;
      }
    }
  }
  const part = rowOf(found[1]);
  return part && { row: found[0], at: rowAt(part) };
}

/**
 * The grid in `pane` has taken the focus. From [[keyboard focus]] (Tab or
 * Shift+Tab), it gets an active cell to point at (`enterGrid`) and VS Code's
 * focus ring on it (`ringGrid`). A click has already selected what it was on,
 * and a click on a header selects a column, so a focus from the mouse changes
 * nothing. A focus that the tab gives (`TabFocus.taken`) selects no cell and
 * draws no ring. The exception is the tab's first focus, as on open
 * (`openedGrid`), which selects a cell but draws no ring.
 */
function enteredGrid(pane: Pane): void {
  if (tabFocus.fresh(pane.head.box)) {
    return openedGrid(pane);
  }
  if (!tabFocus.keyboardFocus(pane.head.box)) {
    return;
  }
  ringGrid(pane, true);
  const next = enterGrid(
    selection,
    pane.side,
    activeHere(pane),
    firstSeen(pane),
    drawnKeys(),
    rowOrder(),
  );
  if (next !== selection) {
    reselect(next);
  }
}

/**
 * Draw VS Code's focus ring on the grid in `pane` while it has [[keyboard
 * focus]], or take it off: on the active cell, or on the grid box while it
 * points at no cell (`unpointed`). Else the active cell has only the
 * selection's ring, as after a click.
 */
function ringGrid(pane: Pane, on: boolean): void {
  pane.head.box.classList.toggle("focused", on);
  pane.body.box.classList.toggle("focused", on);
}

/**
 * The grid in `pane` has taken the focus as the tab opened. Its first cell seen
 * becomes the active cell (`openGrid`). While no cell is drawn in the pane, it
 * waits for the first rows to land (`TabFocus.awaitRows`).
 */
function openedGrid(pane: Pane): void {
  const first = firstSeen(pane);
  if (first === undefined && nothingSelected(selection)) {
    tabFocus.awaitRows(pane.head.box);
  }
  const next = openGrid(selection, pane.side, first, drawnKeys(), rowOrder());
  if (next !== selection) {
    reselect(next);
  }
}

/**
 * Rows have landed. A grid that took the focus as the tab opened, before any
 * cell was drawn, selects its first cell seen now (`openedGrid`). It does this
 * only while it still has the focus and nothing is selected, and only when the
 * user did not click or press a key since the open (`TabFocus.rowsLanded`).
 */
function landedOnOpen(): void {
  const grid = tabFocus.rowsLanded();
  const pane = panes.find((each) => each.head.box === grid);
  if (pane !== undefined && nothingSelected(selection)) {
    openedGrid(pane);
  }
}

/**
 * The first arrow, Enter or Space on a focused grid with nothing selected, as
 * after Escape. The first cell that the user sees becomes the active cell
 * (`firstKey`). The key does nothing more. Returns whether it took the key.
 */
function firstKeyed(event: KeyboardEvent): boolean {
  const pane = focusedPane();
  if (pane === undefined || event.target !== pane.head.box) {
    return false;
  }
  const next = firstKey(selection, event, pane.side, firstSeen(pane), drawnKeys(), rowOrder());
  if (next === undefined) {
    return false;
  }
  reselect(next);
  return true;
}

/**
 * Tab goes round inside the tab (ADR-0089), in a viewer and a comparison alike.
 * The browser's order goes through the bar, with the filter box in it, and the
 * path row to the grid (ADR-0092). Tab on the left grid of a comparison goes to the right
 * grid, and Shift+Tab on the right grid goes back. Tab on the last grid goes to
 * the tab's first stop, which is the bar's first control, and Shift+Tab on that
 * stop goes to the last grid. The grid's focus handler (`enteredGrid`) keeps its
 * active cell, or moves the active cell to the same row and column as the other
 * grid's. Any other Tab keeps the browser's order. Returns whether it took the
 * key.
 */
function paneTabbed(event: KeyboardEvent): boolean {
  if (event.key !== "Tab" || !["", "shift"].includes(modifiersHeld(event))) {
    return false;
  }
  const grids = pageGrids();
  const first = firstStop();
  const at = event.target instanceof HTMLElement ? grids.indexOf(event.target) : -1;
  // The left grid's Shift+Tab goes back through the path row, as the browser goes.
  let to: HTMLElement | undefined;
  if (event.target === first) {
    to = event.shiftKey ? grids.at(-1) : undefined;
  } else if (at !== -1) {
    to = event.shiftKey ? grids[at - 1] : (grids[at + 1] ?? first);
  }
  to?.focus({ preventScroll: true });
  return to !== undefined;
}

/**
 * The grids of the page that shows, left first, each one Tab stop: a pane's
 * grid on the Rows page, a stats table on the Columns page, which stands in
 * the grid's place in the Tab ring (ADR-0089). The open [[column details]]
 * have no Tab stop.
 */
function pageGrids(): HTMLElement[] {
  const grids = page === "columns" ? columnsView.stops() : panes.map((pane) => pane.head.box);
  return grids.filter(shows);
}

/**
 * The tab's first stop for Tab: the first control that shows over the grid, in
 * the bar or the path row, in the page's order.
 */
function firstStop(): HTMLElement | undefined {
  const parts = Array.from(app.children);
  return parts
    .slice(0, parts.indexOf(middle))
    .flatMap((part) =>
      Array.from(part.querySelectorAll<HTMLElement>("button, input, textarea, select, [tabindex]")),
    )
    .find((stop) => stop.tabIndex >= 0 && !stop.matches(":disabled") && shows(stop));
}

/** The pane whose grid has the focus, if any. */
function focusedPane(): Pane | undefined {
  return panes.find((pane) => pane.head.box === document.activeElement);
}

/** Whether the grid on `side` has the focus. */
function gridFocused(side: PaneSide): boolean {
  return focusedPane()?.side === side;
}

/** Whether `pane` draws the active cell's row and column, in a row its file has. */
function activeHere(pane: Pane): boolean {
  const { active } = selection;
  return (
    active !== undefined &&
    pane.body.box.querySelector(
      `.row[data-at="${active.at.alignment}"][data-file] .cell[data-key="${CSS.escape(active.column)}"]`,
    ) !== null
  );
}

/**
 * The first cell the user sees in `pane`: in the first row drawn whole from
 * the top of the viewport that the pane's file has, which steps over a
 * [[collapsed run]]'s marker and the void side of an [[orphan row]]; in the
 * first column of paint order that is in view, a [[pinned column]] first.
 * Nothing while no such row has landed.
 */
function firstSeen(pane: Pane): CellAt | undefined {
  const top = viewTop();
  const shownFrom = pane.body.clip.getBoundingClientRect().left;
  const rowsSeen = [...drawn]
    .filter(
      ([row, held]) =>
        !held.pending &&
        rowHeights.top(row) >= top &&
        rowHeights.top(row) + rowHeights.height(row) <= top + viewport(),
    )
    .sort(([one], [other]) => one - other);
  for (const [, held] of rowsSeen) {
    const runs = held.parts.filter(
      (part) => part.matches(".row[data-at][data-file]") && pane.body.box.contains(part),
    );
    const cells = runs.flatMap((run) =>
      Array.from(run.querySelectorAll<HTMLElement>(".cell[data-key]")),
    );
    const cell =
      cells.find(
        (each) =>
          pane.body.pins.contains(each) || each.getBoundingClientRect().left >= shownFrom - 1,
      ) ?? cells[0];
    if (cell && runs[0]) {
      return { at: rowAt(runs[0]), column: cell.dataset.key ?? "" };
    }
  }
  return undefined;
}

/**
 * Point each pane's grid at its active cell (`pointToActive`): the ringed cell, with
 * an id of its row and column. A paint sets one id per pane, never one per
 * cell. A cell not drawn has no element to point at, until it is drawn again.
 */
function pointAtActive(): void {
  const { active } = selection;
  for (const pane of panes) {
    const cell =
      (active?.side === pane.side && pane.body.box.querySelector<HTMLElement>(".cell.ringed")) ||
      undefined;
    const id = active
      ? `cell-${pane.side}-${active.at.alignment}-${drawnKeys().indexOf(active.column)}`
      : "";
    pointToActive(pane.head.box, cell, id);
  }
}

/**
 * Scroll the active cell back into view, down and sideways, as a spreadsheet
 * does on an arrow while it is off screen. Whether there was an active cell
 * not drawn to bring back; the row is then found by the engine, so a row the
 * lens has since hidden brings nothing back.
 */
function revealActive(active: ActiveCell): boolean {
  if (drawnBeside(active.at.alignment, active.side, 0)) {
    return false;
  }
  const mine = relensing;
  void questions.locate(active.at.alignment, lens).then(
    (position) => {
      // Not when the user has moved to another cell since.
      const now = selection.active;
      if (
        mine !== relensing ||
        now?.side !== active.side ||
        now.column !== active.column ||
        now.at.alignment !== active.at.alignment
      ) {
        return;
      }
      const row = rows.rowFor(position);
      const top = viewTop();
      const reveal = revealTop(rowHeights.top(row), top, viewport(), rowHeights.height(row));
      if (reveal !== top) {
        scrollTo(reveal);
      }
      revealPainted(drawnKeys().indexOf(active.column));
      paint();
    },
    // The banner already says what went wrong, and the grid has not moved.
    () => undefined,
  );
  return true;
}

/**
 * Tell a screen reader where a step of the cursor went: which difference of
 * how many (`tally`'s answer at the cursor), the row and the columns that
 * differ, read off the row's [[window]].
 *
 * shortcut: says nothing where the row's window has not landed by the time the
 * tally does, which a step that scrolls far can meet; to upgrade, say it on
 * the paint that draws the row.
 */
function sayDifference(position: number, answer: Tally): void {
  const entry = shown.entry(position);
  if (!entry) {
    return;
  }
  const painted = paintRow(entry, paintOrder);
  const { status } = painted;
  if (status === null) {
    return;
  }
  const shared = sharedByKey(columns);
  const differs = differingColumns(painted).flatMap((place) => {
    const column = paintOrder[place];
    const at = columns.findIndex((each) => each.key === column?.key);
    return column ? [columnLabel(listSpellings(column), at, shared.get(column.key)).said] : [];
  });
  const inFile = {
    left: shownNumber("left", painted.inFile.left),
    right: shownNumber("right", painted.inFile.right),
  };
  // Emptied first, so the same words twice are said twice.
  differenceNews.textContent = "";
  requestAnimationFrame(() => {
    differenceNews.textContent = differenceSaid(
      answer.before + 1,
      answer.of,
      status,
      inFile,
      differs,
    );
  });
}

/**
 * The number a pane draws for a row, from its place `at` in the side's file:
 * counted on from the [[header row]] the file was read from. None where the
 * file has no such row.
 */
function shownNumber(side: PaneSide, at: number | null): number | null {
  return at === null ? null : rowNumbered(fileRow(headerRowRead(side), at), firstRow);
}

/**
 * A new selection, drawn on what is on screen.
 *
 * The rows are marked where they are rather than redrawn: a selection changes
 * nothing about what a row holds or where it is.
 *
 * The figures of a selection that a click makes are asked `"at once"`;
 * a key's waits for the settle (`FigureCount.refigure`).
 */
function reselect(next: GridSelection, when: FiguresAsked = "settled"): void {
  selection = next;
  navigationAnchor = undefined;
  // The value peek follows the active cell, and goes with it.
  if (peek && next.active) {
    openPeek(next.active);
  } else if (peek) {
    closePeek(false);
  }
  // *Use selected row* is on only while one row is selected.
  if (optionsShown) {
    paintUseSelectedRow();
  }
  markGrid();
  pointAtActive();
  refigure(when);
}

/** The headers and rows on screen, marked again where they are (`markHeader`, `markSelected`). */
function markGrid(): void {
  markHeaders();
  for (const pane of panes) {
    for (const row of Array.from(pane.body.box.querySelectorAll<HTMLElement>(".row[data-at]"))) {
      markSelected(row, pane.side);
    }
  }
}

/**
 * The headers drawn, marked with what the selection holds of them: a column
 * selected, and the column of the ringed cell, which shows its ⋮ (ADR-0009).
 */
function markHeaders(): void {
  const byKey = new Map(columns.map((column) => [column.key, column]));
  for (const pane of panes) {
    const cells = pane.head.box.querySelectorAll<HTMLElement>(".headers .cell[data-key]");
    for (const cell of Array.from(cells)) {
      const column = byKey.get(cell.dataset.key ?? "");
      if (column) {
        markHeader(cell, column, pane.side);
      }
    }
  }
}

/**
 * One header in the pane `side`, marked with what the selection holds of its
 * column, and at the grid's edge where the active cell or a range is in it
 * (`markedHeader`, ADR-0112). In a comparison, the header of the same column
 * slot in the other pane is `paired` (`pairedHeader`) where this pane has the
 * column: a column only one file has puts no mark in the other pane.
 */
function markHeader(cell: HTMLElement, column: Column, side: PaneSide): void {
  const key = column.key;
  cell.classList.toggle("picked", pickedColumn(selection, key));
  cell.classList.toggle("active", activeColumn(selection, key));
  cell.classList.toggle("placemark", markedHeader(selection, key, side));
  cell.classList.toggle(
    "paired",
    columnMark(column, side) !== "void" && pairedHeader(selection, key, side),
  );
  cell.classList.toggle("litcolumn", key === litColumn);
}

/**
 * One drawn row, and the cells in it, marked with what the selection holds of
 * them. At the grid's edge (ADR-0112): its number where the active cell or a
 * range is on it (`placemark`, and `placerun` in a range), and the band across its
 * values on the active cell's row (`banded`).
 */
function markSelected(row: HTMLElement, side: PaneSide): void {
  const at = rowAt(row);
  const order = rowOrder();
  row.classList.toggle("picked", pickedRow(selection, at, order));
  const edge = markedNumber(selection, at, side, order);
  row.classList.toggle("placemark", edge !== undefined);
  row.classList.toggle("placerun", edge === "run");
  row.classList.toggle("banded", bandedRow(selection, at));
  for (const cell of Array.from(row.querySelectorAll<HTMLElement>(".cell[data-key]"))) {
    const key = cell.dataset.key ?? "";
    markCell(cell, selection, at, key, side, order);
    cell.classList.toggle("litcolumn", key === litColumn);
  }
}

/**
 * A collapsed run: what it hides, and the way to open and close it in place.
 *
 * One marker across both panes rather than one per pane — the run is a fact
 * about the [[row alignment]], not about either file — and opening it opens
 * both panes, because the rows it stands for are aligned rows. It says so in
 * each pane, though: a band labelled only on the left leaves the right pane a
 * blank row, which reads as a row missing from that file rather than as the
 * same rows skipped in both. The gutter between the halves is left to the
 * divider, which is still the thing the user drags there.
 */
function marker(row: number, position: number, painted: PaintedRow): HTMLElement {
  const hidden = painted.collapsed ?? 0;
  const open = rows.expanded(position);
  const held = element("div", "row marker");
  held.style.top = topOf(row);
  held.style.height = `${rowHeights.height(row)}px`;
  const toggle = (): void => {
    // A run opened or closed changes how tall the grid is, and so how far a
    // stretched scroll carries the rows: the place is held in the rows' own
    // pixels, or opening a run far down the file moves the user off it.
    const at = viewTop();
    const before = rows.height;
    if (open) {
      rows.collapse(position);
    } else {
      rows.expand(position, painted.sortedIndex, hidden);
    }
    // The run's rows go in, or come out, just under its marker: the heights
    // measured below it move with the rows they were measured on.
    rowHeights.splice(row + 1, rows.height - before);
    redraw();
    scrollTo(at);
    // A run opened in place is in the figures, and a closed one is out.
    refigure();
  };
  const said = runLabel(hidden, painted.holds);
  // A row of the first pane's grid, which takes it in (`ownRows`): one cell
  // across every column, holding the one control.
  held.id = `run-${row}`;
  held.setAttribute("role", "row");
  held.setAttribute("aria-rowindex", String(rowIndex(row)));
  // Once: named from what it holds, the row says its label twice.
  held.setAttribute("aria-label", said);
  const halves = panes.map(({ side }, index) => {
    const half = element("div", `half ${side}`);
    const control = document.createElement("button");
    control.type = "button";
    // One chevron, turned by the stylesheet from `aria-expanded`, so open and
    // closed are the same mark pointing two ways rather than two glyphs.
    const chevron = text("span", "chevron", "⌄");
    chevron.setAttribute("aria-hidden", "true");
    control.append(chevron, said);
    // Said without the chevron, whose state `aria-expanded` says instead.
    control.setAttribute("aria-label", said);
    control.setAttribute("aria-expanded", String(open));
    // The half is what is pressed, so the band opens the run anywhere along
    // it; the button inside is how the keyboard reaches it.
    half.addEventListener("click", toggle);
    // One run, one control: every copy after the first is the same one said
    // again, not a second thing to tab through or to hear read out.
    if (index > 0) {
      control.tabIndex = -1;
      half.setAttribute("aria-hidden", "true");
    } else {
      half.setAttribute("role", "gridcell");
      half.setAttribute("aria-colspan", String(colCount(paintOrder.length)));
    }
    half.append(control);
    return half;
  });
  held.append(...across(halves, () => element("div", "gap")));
  return held;
}

/**
 * The rows on screen, taken into each pane's grid top to bottom.
 *
 * A reader goes through a grid's rows in the order it holds them, and the DOM
 * has them in the order they were drawn — a scroll upwards draws its rows
 * after the ones below them — and a [[collapsed run]]'s marker is drawn over
 * both panes rather than in either. So each grid takes in its rows by name,
 * in their order, and the first takes in the markers too: a run is one run,
 * and the second pane's half of it is the same control said again.
 */
function ownRows(): void {
  const ordered = [...drawn.entries()].sort(([one], [other]) => one - other);
  panes.forEach((pane, index) => {
    const owned = ordered
      .map(([, held]) => held.rows[index]?.id)
      .filter((id) => id)
      .join(" ");
    if (pane.body.box.getAttribute("aria-owns") !== owned) {
      pane.body.box.setAttribute("aria-owns", owned);
    }
  });
}

/**
 * Walk to the next or previous difference, however far away it is.
 *
 * The engine is asked where the difference is and the grid is scrolled there;
 * the rows in between are never asked for, which is why this costs the same at
 * row 400,000 as at row 4. The window the cursor lands in is asked for by the
 * paint that follows the scroll, exactly as it would be for a drag of the
 * scrollbar — so the view draws placeholders and fills them in rather than
 * waiting on the engine before it moves.
 *
 * Nothing that way leaves the cursor where it is. That is the cursor stopping
 * cleanly at the first and the last difference rather than wrapping round to
 * the other end of a file the user has not finished reading.
 */
function move(direction: Direction): void {
  if (!has(shape, "cursor")) {
    return;
  }
  // Nothing here rejects, but a chain that ever did would swallow every press
  // after it — and a keybinding that quietly stops working is unfindable.
  moving = moving.then(() => step(direction)).catch(() => undefined);
}

/** One move: ask where the difference is, then put the grid on it. */
async function step(direction: Direction): Promise<void> {
  const mine = relensing;
  const anchor = navigationAnchor;
  let position: number | undefined;
  if (anchor) {
    try {
      position = await questions.locate(anchor.alignment, lens);
    } catch {
      // The banner already says what went wrong, and the cursor has not moved.
      return;
    }
  }
  if (mine !== relensing) {
    return;
  }
  const from = seekFrom(position ?? here(), rows.positionFor(rowHeights.at(viewTop())), direction);
  let found: number | null;
  try {
    found = await comparison().seek(from, direction, lens);
  } catch {
    // The banner already says what went wrong, and the cursor has not moved.
    return;
  }
  // A position found under a lens nobody is looking at any more names the wrong
  // row, and the toggle has already put the user where they should be.
  if (mine !== relensing || found === null) {
    return;
  }
  if (navigationAnchor === anchor) {
    navigationAnchor = undefined;
  }
  cursor = found;
  wentTo = "cursor";
  revealing = found;
  toSay = { position: found, relensing: mine };
  const row = rows.rowFor(found);
  const top = viewTop();
  const reveal = revealTop(rowHeights.top(row), top, viewport(), rowHeights.height(row));
  // Left alone when the row is already on screen: a stretched scroll set to
  // where it already is can round a pixel away from it.
  if (reveal !== top) {
    scrollTo(reveal);
  }
  paint();
}

/**
 * Bring the difference into view sideways, in both panes with one move.
 *
 * The panes share one offset (ADR-0021), so the two sides' answers become one
 * before anything moves: the further column wins, which is what reveals a
 * difference sitting beyond the narrower side's last column on the side that
 * holds it. The void side of an [[orphan row]] has no column to ask for and
 * does not hold the move back.
 *
 * Nothing to do until the row's window has landed, so this is called again on
 * every paint until it has — and given up the moment the user scrolls off the
 * cursor, because a window that arrives late would otherwise drag both panes
 * sideways towards a difference they stopped looking at some time ago.
 */
function revealColumns(position: number): void {
  if (here() === undefined) {
    revealing = undefined;
    return;
  }
  const entry = shown.entry(position);
  if (!entry) {
    return;
  }
  revealing = undefined;
  const painted = paintRow(entry, paintOrder);
  const column = panes
    .map((pane) => revealColumn(painted, pane.side))
    .reduce<number | undefined>((one, other) => sharedColumn(one, other), undefined);
  if (column !== undefined) {
    revealPainted(column);
  }
}

/** Bring the column at `column` of paint order into view sideways, in both panes with one move. */
function revealPainted(column: number): void {
  // A column in a [[pinned column]]'s run is already on screen and needs no
  // sideways move at all (ADR-0008): the cells are in paint order, so a column
  // inside the pinned run is one the reveal has nothing to do about.
  if (column < order.pinned.length) {
    return;
  }
  // The narrower viewport of the two, because one offset has to land the column
  // inside both panes and the tighter of them is what decides that. The
  // clipping box rather than the pane: the pinned run is not scrolled into.
  const viewport = Math.min(...panes.map((pane) => pane.body.clip.clientWidth));
  offset = revealLeft(column - order.pinned.length, offset, viewport, scrollingRun);
  slide();
}

/**
 * The cursor, while the user can still see it.
 *
 * Scrolling away from the cursor by hand is leaving it: the next press should
 * carry on from what is on screen, not jump back to a difference the user has
 * scrolled past.
 */
function here(): number | undefined {
  if (cursor === undefined) {
    return undefined;
  }
  const row = rows.rowFor(cursor);
  return onScreen(rowHeights.top(row), viewTop(), viewport(), rowHeights.height(row))
    ? cursor
    : undefined;
}

/**
 * Light the arrows that find a difference, asking the engine only when the
 * answer could have changed.
 *
 * Asked after every paint, which is every step of the cursor, scroll, click on
 * the map and lens toggle. The tally is taken where the next press would seek
 * from — the cursor while it is on screen, the top row when it is not
 * (`seekFrom`) — so which arrows are lit never disagrees with what a press
 * does. The engine counts (ADR-0011): the view holds no list of where the
 * differences are to count them from.
 */
async function tally(): Promise<void> {
  if (!has(shape, "cursor") || !counted) {
    return;
  }
  const cursorHere = here();
  const position = cursorHere ?? rows.positionFor(rowHeights.at(viewTop()));
  const asked = {
    lens,
    relensing,
    position,
    onCursor: cursorHere !== undefined,
  };
  if (
    tallying &&
    tallying.lens === asked.lens &&
    tallying.relensing === asked.relensing &&
    tallying.position === asked.position &&
    tallying.onCursor === asked.onCursor
  ) {
    return;
  }
  tallying = asked;
  let answer: Tally;
  try {
    answer = await comparison().tally(position, lens);
  } catch {
    // The banner already says what went wrong, and the arrows stay as they were.
    // Forgotten, so the next paint asks again rather than taking this place as answered.
    if (tallying === asked) {
      tallying = undefined;
    }
    return;
  }
  // The user has moved on since, and the tally asked for where they are now
  // is the one to show.
  if (tallying !== asked) {
    return;
  }
  if (asked.onCursor && toSay?.position === position && toSay.relensing === asked.relensing) {
    toSay = undefined;
    sayDifference(position, answer);
  }
  lit = openWays(answer, asked.onCursor);
  lightArrows();
}

/**
 * A difference arrow, or its key: on the Rows page the [[difference cursor]]
 * moves, and on the Columns page the active cell goes to the next or the
 * previous column that differs (ADR-0114).
 */
function go(direction: Direction): void {
  if (page === "columns") {
    columnsView.step(direction);
  } else {
    move(direction);
  }
}

/**
 * A chevron, F3 or Enter in the box: the active cell to the next or the
 * previous [[filter match]] (ADR-0113). Only on the Rows page, and only while
 * the chevrons show: a filter that lights no cell has no step.
 */
function stepMatch(direction: Direction): void {
  if (page !== "rows" || !matchChevrons().shown) {
    return;
  }
  // Nothing here rejects, but a chain that ever did would swallow every step after it.
  matchStepQueue = matchStepQueue.then(() => matchStep(direction)).catch(() => undefined);
}

/** The chevrons as they are now: shown while the filter on screen lights cells and no run is in flight. */
function matchChevrons(): ReturnType<typeof chevrons> {
  const lights = page === "rows" && lightsCells(lens.filter_tree ?? null);
  return chevrons(lights, filterRunning === undefined, matchWays);
}

/** The chevrons painted in the filter bar, as they are now. */
function paintChevrons(): void {
  filterBar.paintSteps(matchChevrons());
}

/** The order a row is read in for a step: the panes, and the keys of the columns drawn. */
function stepOrder(): StepOrder {
  return { sides: shape.panes, keys: drawnKeys() };
}

/** Where a step starts from `active` (`startOf`), with every column's key in screen order, hidden ones too. */
function stepStart(active: StepFrom | undefined, direction: Direction): StepFrom | undefined {
  const everyKey = drawnColumns(columnOrder(columns, pinnedKeys)).map((column) => column.key);
  return startOf(active, direction, shown.total ?? 0, stepOrder(), everyKey);
}

/**
 * One step: find the stop from the active cell, then put the grid on it. At
 * the end, nothing moves and the chevron goes off. The answer's *more* puts
 * the chevron that way off at once, where it is known.
 */
async function matchStep(direction: Direction): Promise<void> {
  const mine = relensing;
  const from = stepStart(await activeFrom(), direction);
  if (mine !== relensing || !from) {
    return;
  }
  let sought: Sought;
  try {
    sought = await seekMatch(from, direction);
  } catch {
    // The banner already says what went wrong, and the active cell has not moved.
    return;
  }
  if (mine !== relensing) {
    return;
  }
  matchWays = waysAfter(matchWays, direction, sought);
  paintChevrons();
  if (sought.stop === null) {
    return;
  }
  matchLanding = { stop: sought.stop, relensing: mine };
  const row = rows.rowFor(sought.stop.position);
  const top = viewTop();
  const height = rowHeights.height(row);
  const reveal = revealTop(rowHeights.top(row), top, viewport(), height, underBox());
  // Left alone when the row is already on screen, as a step of the cursor leaves it.
  if (reveal !== top) {
    scrollTo(reveal);
  }
  paint();
}

/**
 * How much of the rows' viewport the filter box covers: the lines a long
 * filter wraps onto with the focus are drawn over the grid's top
 * (`FilterBar.#fit`). Nought for a box of one line, which is in the bar.
 */
function underBox(): number {
  const rowsTop = scroll.getBoundingClientRect().top + HEAD;
  return Math.max(filterBar.field.getBoundingClientRect().bottom - rowsTop, 0);
}

/**
 * The stop from `from` in `direction` (`seekStop`): in the rows the webview
 * holds, and past them asked of the engine (`match`, `viewer/match`).
 */
function seekMatch(from: StepFrom, direction: Direction): Promise<Sought> {
  const reading = stepOrder();
  return seekStop(from, direction, shown.total ?? 0, heldStops, reading, async (asked) =>
    engineSought(
      await questions.match(engineFrom(asked, shape.viewer), direction, reading.keys, lens),
      shape.panes[0],
    ),
  );
}

/**
 * The stops of the row at `position`, in reading order, by the rule the grid
 * lights cells with (`cellBox`): nothing for a row the webview does not hold,
 * and none in a [[collapsed run]]'s marker.
 */
function heldStops(position: number): Spot[] | undefined {
  const entry = shown.entry(position);
  if (!entry) {
    return undefined;
  }
  const painted = paintRow(entry, paintOrder);
  if (painted.collapsed !== null) {
    return [];
  }
  const cells = Object.fromEntries(
    shape.panes.map((side) => [
      side,
      cellsOn(painted, side).map((cell, at) => {
        const column = paintOrder[at];
        return {
          text: cell.text,
          missing: cell.missing,
          number: column !== undefined && numeric(typeOn(column, side)),
        };
      }),
    ]),
  );
  return rowStops(filterLooking(), stepRow(stepOrder(), cells, painted.lit));
}

/**
 * Where a step starts: the active cell, as a position in the lens and its
 * cell, which can be in a column the user hid (`stepStart` steps beside it).
 * Nothing where there is no active cell, or the filter hides its row. A drawn
 * row is read off the grid; a row not drawn is asked of the engine, and the
 * entry at the place it gives is fetched to tell whether the row is shown
 * there: `locate` gives a near place for a row the lens hides.
 */
async function activeFrom(): Promise<StepFrom | undefined> {
  const active = selection.active;
  if (!active) {
    return undefined;
  }
  const spot = { side: active.side, key: active.column };
  const drawnRow = drawnBeside(active.at.alignment, active.side, 0);
  if (drawnRow) {
    const place = rows.at(drawnRow.row);
    // A row of an opened run is not an entry of the lens: the step starts at its marker's edge.
    return place?.kind === "entry"
      ? { position: place.position, spot }
      : { position: rows.positionFor(drawnRow.row), spot: null };
  }
  let position: number;
  try {
    position = await questions.locate(active.at.alignment, lens);
    await shown.need(position, position + 1);
  } catch {
    return undefined;
  }
  return shown.entry(position)?.alignment_index === active.at.alignment
    ? { position, spot }
    : undefined;
}

/**
 * The stop a step went to, made the active cell once its row is drawn: the
 * selection moves to it, *Next difference* seeks from its row
 * (`navigationAnchor`), the panes go across to its column, and a screen reader
 * hears the row, the column and the text (`sayMatch`).
 */
function landMatch(): void {
  if (!matchLanding) {
    return;
  }
  if (matchLanding.relensing !== relensing) {
    matchLanding = undefined;
    return;
  }
  const entry = shown.entry(matchLanding.stop.position);
  if (!entry) {
    return;
  }
  const { spot } = matchLanding.stop;
  matchLanding = undefined;
  const painted = paintRow(entry, paintOrder);
  const at = { alignment: painted.alignmentIndex, sorted: painted.sortedIndex };
  reselect(
    clickCell(selection, at, spot.key, spot.side, PLAIN, drawnKeys(), rowOrder()),
    "at once",
  );
  navigationAnchor = { alignment: at.alignment };
  revealPainted(drawnKeys().indexOf(spot.key));
  sayMatch(painted, spot);
}

/**
 * Tell a screen reader where a step went, through the cursor's own live
 * region (`differenceNews`): the row its pane numbers it by, the column and
 * the cell's text (`matchSaid`).
 */
function sayMatch(painted: PaintedRow, spot: Spot): void {
  const place = drawnKeys().indexOf(spot.key);
  const column = paintOrder[place];
  const cell = cellsOn(painted, spot.side)[place];
  if (!column || !cell) {
    return;
  }
  const at = columns.findIndex((each) => each.key === column.key);
  const said = columnLabel(listSpellings(column), at, sharedByKey(columns).get(column.key)).said;
  const row = shownNumber(spot.side, painted.inFile[spot.side]);
  // Emptied first, so the same words twice are said twice.
  differenceNews.textContent = "";
  requestAnimationFrame(() => {
    differenceNews.textContent = matchSaid(
      row,
      shape.viewer ? undefined : spot.side,
      said,
      cell.text,
    );
  });
}

/**
 * The chevrons painted, and asked again both ways once the active cell
 * settles after a change: a click, an arrow key, a page key or a step. Until
 * the answer, they stay as they were. A new lens forgets the last answer.
 */
function tallyMatches(): void {
  const asked = {
    relensing,
    order: paintOrder,
    active: selection.active,
    total: shown.total ?? -1,
  };
  if (matchWaysAsked?.relensing !== relensing) {
    matchWays = undefined;
  }
  const state = matchChevrons();
  filterBar.paintSteps(state);
  const same =
    matchWaysAsked !== undefined &&
    (Object.keys(asked) as (keyof typeof asked)[]).every(
      (name) => matchWaysAsked?.[name] === asked[name],
    );
  if (!state.shown || shown.total === undefined || same) {
    return;
  }
  matchWaysAsked = asked;
  clearTimeout(matchSettle);
  matchSettle = setTimeout(() => void askMatchWays(asked), FIGURES_SETTLE);
}

/** Which ways a step finds a match from the active cell, both asked (`bothWays`): the chevrons on or off. */
async function askMatchWays(asked: typeof matchWaysAsked): Promise<void> {
  const stale = () => matchWaysAsked !== asked;
  const ways = await bothWays(await activeFrom(), stepStart, seekMatch, stale);
  // Where a seek failed, the banner already says what went wrong, and the chevrons stay as they were.
  if (ways === undefined || stale()) {
    return;
  }
  matchWays = ways;
  paintChevrons();
}

/**
 * The Columns page has drawn, and `count` of its columns differ: the bar says
 * it, and the arrows go both ways where one differs, since they go round at
 * the ends.
 */
function columnsDiffered(count: Differing): void {
  if (count.differ === differing.differ && count.of === differing.of) {
    return;
  }
  differing = count;
  differCount.textContent = differingSaid(count);
  lightArrows();
  placeCount();
}

/**
 * Show the bar's count of the columns that differ, after the filter box, only
 * on the Columns page, and only where it has room before the controls at the
 * right. It takes no room in the bar, so it moves nothing.
 */
function placeCount(): void {
  if (!differSlot.isConnected) {
    return;
  }
  const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
  const end = bar.querySelector(".barcontrols")?.getBoundingClientRect().left ?? Infinity;
  const room = end - differSlot.getBoundingClientRect().left - 2 * gap;
  const shown = page === "columns" && differing.of > 0 && differCount.offsetWidth <= room;
  differCount.style.visibility = shown ? "visible" : "hidden";
}

/**
 * The arrows on or off, and the host told which ways their keys go: on the
 * Columns page, both ways where a column differs, as they go round there;
 * else the ways the last tally said. An open arrow card says it again.
 */
function lightArrows(): void {
  const columnsWay = differing.differ > 0;
  const now =
    page === "columns"
      ? { previous: columnsWay, next: columnsWay }
      : (lit ?? { previous: false, next: false });
  stepArrows.previous.disabled = !now.previous;
  stepArrows.next.disabled = !now.next;
  const step = barCard.hidden ? undefined : (barCard.dataset.step as Direction | undefined);
  if (step) {
    openStepCard(stepArrows[step], step);
  }
  if (!told || told.previous !== now.previous || told.next !== now.next) {
    told = now;
    host.postMessage({ type: "ways", previous: now.previous, next: now.next });
  }
}

/** Put the outline on the row the cursor is on, across both panes. */
function showCursor(): void {
  if (cursor === undefined) {
    cursorBox.hidden = true;
    return;
  }
  cursorBox.hidden = false;
  const row = rows.rowFor(cursor);
  cursorBox.style.top = topOf(row);
  cursorBox.style.height = `${rowHeights.height(row)}px`;
}

/** The text of the filter running, or else of the one on screen; nothing while there is neither. */
function filterRan(): string | undefined {
  return filterRunning?.text ?? (lens.filter_tree ? filterShown : undefined);
}

/**
 * Run a filter, and move the grid onto it once the engine has.
 *
 * An empty bar is every row again, which needs no run. Otherwise the engine
 * runs the filter first, and the grid moves onto it only once it has answered
 * — so the rows on screen stay, and scroll, until then. It lands under the
 * sort in force when it answers, which the user may have changed meanwhile.
 */
async function runFilter(tree: FilterNode | null, text: string): Promise<void> {
  abandonFilter();
  if (tree === null) {
    return moveOntoFilter(null, "");
  }
  filterRun += 1;
  const mine = filterRun;
  filterRunning = { tree, text };
  paintFilterCount();
  columnsView.count();
  let ran = true;
  let answer: Partial<FilterRun> | undefined;
  try {
    answer = await questions.filter({ ...lens, filter_tree: tree });
  } catch {
    // The banner says what went wrong; the grid is still on the lens it had.
    ran = false;
  }
  if (mine !== filterRun) {
    return;
  }
  filterRunning = undefined;
  if (ran) {
    moveOntoFilter(tree, text, answer);
    // A comparison's conditions a file could not be asked fail there, which
    // the bar says, so the user knows that part is about one file (ADR-0062).
    const said = answer?.left_out && leftOutSaid(answer.left_out, compared(columns));
    if (said !== undefined) {
      filterBar.say(said, "hint");
    }
    return;
  }
  // The filter failed, so the table is not as the user left it: its place stays away.
  placeBack = undefined;
  paintFilterCount();
  unhold();
}

/** Stop waiting on the filter run in flight, if there is one, and tell the engine to stop too. */
function abandonFilter(): void {
  if (!filterRunning) {
    return;
  }
  filterRun += 1;
  filterRunning = undefined;
  // The place that waits for this run does not land on the next run.
  placeBack = undefined;
  questions.cancel("filter");
  paintFilterCount();
  columnsView.count();
  unhold();
}

/** The filter read again after a re-read is no longer held: the status switch takes presses again. */
function unhold(): void {
  if (!filterHeld) {
    return;
  }
  filterHeld = false;
  paintBar();
}

/**
 * Whether the bar's [[filter]] is in force for the status switch: run, or
 * read again after a re-read and waiting on its run (`filterHeld`).
 */
function filterInForce(): boolean {
  return Boolean(lens.filter_tree) || filterHeld;
}

/**
 * The grid onto a filter the engine has run: at the top of what it let through.
 *
 * Not `relens`, which keeps the user's place: the row they were on may not be
 * among the ones let through, and a new question is read from its first answer.
 * The selection's rows are held by their numbers in the source, so they stay
 * selected, shown or not; a range made under a sort goes, as it does when the
 * sort changes (ADR-0039). The quiet columns `holding` a match come back with
 * it, and an emptied bar hides them again (ADR-0062). A table that came back
 * unchanged then goes to its place (`takePlace`).
 */
function moveOntoFilter(tree: FilterNode | null, text: string, answer?: Partial<FilterRun>): void {
  const back = takePlace();
  relensing += 1;
  lens = { ...lens, filter_tree: tree };
  filterHeld = false;
  filterHolding = answer?.holding ?? [];
  filterLeftOut = answer?.left_out;
  columnsView.paint();
  filterShown = text;
  selection = keptUnder(selection, rowOrder());
  // The header is not built again, so the ringed cell's column is marked here.
  markHeaders();
  // The figures follow the rows the filter lets through.
  refigure();
  cursor = undefined;
  revealing = undefined;
  shown.clear();
  whole.clear();
  rows.reset(0);
  rowHeights.reset(0, ROW, MAX_ROW);
  clear();
  scroll.scrollTop = 0;
  anchor = 0;
  wentTo = undefined;
  paintFilterCount();
  if (sourceRows === undefined) {
    // A comparison's status switch stands aside under a filter, and its identical-files
    // card stands aside for it (ADR-0062).
    rehide();
    paintBar();
  }
  void shown.need(0, 1);
  schedule();
  if (back !== undefined) {
    void landOn(back);
  }
}

/**
 * Move the grid to `place`, the place of a table that came back unchanged
 * (ADR-0032, amendment of 2026-11-11). First the row at the top of the
 * viewport and the [[difference cursor]] go back. Then, when the rows are
 * drawn and the panes have their widths, the panes go sideways. This comes
 * after a reset that removed the cursor. Thus a place with no cursor gets no
 * cursor.
 */
async function landOn(place: Place): Promise<void> {
  if (await relens(lens, place.top, place.cursor)) {
    offset = place.sideways;
    slide();
  }
}

/**
 * Take the place that waits for the filter (`placeBack`), so that it lands
 * only once. It is nothing if the user changed a lens since it was set. The
 * table and its lenses are as the user left them. Thus `relens` finds its rows
 * by their alignment index (ADR-0032, amendment of 2026-11-11).
 */
function takePlace(): Place | undefined {
  const back = placeBack;
  placeBack = undefined;
  return back?.relensing === relensing ? back.place : undefined;
}

/**
 * Move to `place`, the place of a table that came back unchanged, if there is
 * one. Move now, or after the filter that runs again lands (`moveOntoFilter`).
 */
function comeBack(place: Place | undefined): void {
  placeBack = place && filterRunning !== undefined ? { place, relensing } : undefined;
  if (place !== undefined && placeBack === undefined) {
    void landOn(place);
  }
}

/**
 * What the filter bar says: running, so many rows of all there are, or nothing
 * without a filter. All there are is the source's rows in a viewer, and all the
 * aligned rows in a comparison, which the [[summary]] counts whatever a lens
 * leaves out, so the number stays the same while the user works (ADR-0062).
 * The [[no-match card]] goes by the same answer.
 */
function paintFilterCount(): void {
  const rows = sourceRows ?? counted?.rows;
  if (lens.filter_tree && shown.total !== undefined && rows !== undefined) {
    filterBar.paint({ shown: shown.total, rows });
  } else {
    filterBar.paint();
  }
  paintNoMatch();
  // A run starts or ends here, and the chevrons show only after it ends.
  paintChevrons();
}

/**
 * Put a new lens on screen, by default without losing the user's place.
 *
 * The row at the top of the viewport is named in the full alignment, the engine
 * is asked where that row sits under the new lens, and the grid is scrolled
 * there. A caller that means the grid to land elsewhere names the row in `to`,
 * or the top, as a sort does (`sortLanding`). The [[difference cursor]] is
 * found again where it is, or where `at` names it (`landOn`). Expansions
 * go with the lens that made them: a marker is a thing the differences lens
 * produced, and the whole-file lens has none.
 *
 * Sideways is the user's and stays theirs: the toggle changes which rows are
 * shown, and the columns the panes are parked on are not one of the things it
 * has an opinion about.
 *
 * The result is true when the grid landed, and false when a later lens change
 * replaced this one.
 */
async function relens(
  next: Lens,
  to: Landing = topAlignmentIndex(),
  at: number | undefined = cursorAlignmentIndex(),
): Promise<boolean> {
  relensing += 1;
  const mine = relensing;
  lens = next;
  // A range made under another sort no longer says which rows it held (ADR-0039).
  selection = keptUnder(selection, rowOrder());
  // The figures follow the rows the lens shows.
  refigure();
  cursor = undefined;
  revealing = undefined;
  shown.clear();
  whole.clear();
  rows.reset(0);
  rowHeights.reset(0, ROW, MAX_ROW);
  clear();
  let position = 0;
  let moved: number | undefined;
  try {
    // The two rows are located together: one round trip rather than two, and
    // the cursor arrives with the place it belongs beside.
    [position, moved] = await Promise.all([
      to === "top" ? Promise.resolve(0) : questions.locate(to, next),
      at === undefined ? Promise.resolve(undefined) : questions.locate(at, next),
    ]);
  } catch {
    // The banner already says what went wrong. The top of the comparison is
    // the honest fallback, and it is where a fresh one opens.
  }
  if (mine !== relensing) {
    return false;
  }
  cursor = moved;
  await shown.need(position, position + 1);
  if (mine !== relensing) {
    return false;
  }
  rows.resize(shown.total ?? 0);
  rowHeights.resize(rows.height);
  // The grid is drawn before it is scrolled, because a scroll past the end of
  // a box the browser still thinks is empty is a scroll to the top of it.
  paint();
  scrollTo(rowHeights.top(rows.rowFor(position)));
  paint();
  return true;
}

/**
 * Where the cursor is, in the coordinates that survive a lens change.
 *
 * A position means nothing under the other lens (ADR-0012), so the cursor
 * travels as an alignment index and is located again on the far side. Nothing
 * when the row it names is not loaded, which is the cursor being dropped rather
 * than carried to a row it no longer names.
 */
function cursorAlignmentIndex(): number | undefined {
  return cursor === undefined ? undefined : shown.entry(cursor)?.alignment_index;
}

/** Where the user is, in the coordinates that survive a lens change. */
function topAlignmentIndex(): number {
  remember();
  return anchor;
}

/** Note the row at the top of the viewport, whenever it is one we can name. */
function remember(): void {
  const place = rows.at(rowHeights.at(viewTop()));
  if (!place) {
    return;
  }
  const entry =
    place.kind === "aligned" ? whole.entry(place.sortedIndex) : shown.entry(place.position);
  if (entry) {
    anchor = entry.alignment_index;
  }
}

/** Everything on screen again, for when the row space itself has changed. */
function redraw(): void {
  clear();
  paint();
}

/** Every drawn row taken off both panes and the overlay, the cursor left in place. */
function clear(): void {
  drawn.clear();
  closePointerCard();
  unwashRow();
  forgetSkeleton();
  for (const pane of panes) {
    pane.body.track.replaceChildren();
    pane.body.pins.replaceChildren();
    pane.body.numbers.replaceChildren();
    pane.stripes.replaceChildren();
  }
  pointerLayer?.replaceChildren();
  overlay.replaceChildren(cursorBox);
}

/**
 * One of the header's glyphs, in `currentColor`: black on a light theme, light
 * on a dark one, and the staged ink on a staged column, with no rule of its own.
 */
function icon(name: Icon): SVGSVGElement {
  return outline(ICONS[name], "icon");
}
