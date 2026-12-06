/**
 * A window as the grid paints it: the engine's rows turned into cells and marks.
 *
 * The engine has already decided every verdict and formatted every cell as the
 * string to display (ADR-0011), so nothing here re-infers a type or re-judges a
 * difference. What is left is a presentation question the engine has no opinion
 * about: which of the cells in a changed row are the changed ones, which side of
 * an [[orphan row]] has nothing to draw, and how a [[collapsed run]] says how
 * many rows it stands for.
 *
 * One rule matters most here and it is easy to lose: an unchanged cell carries
 * no mark of its own even when its row has a difference in it. A wide file with
 * one bad column reads as one column of marks rather than as a wall (ADR-0003);
 * what says that a row differs is its [[row mark]], drawn at its number from
 * its status (ADR-0096).
 *
 * No DOM: this turns data into a description of a row, and `main.ts` turns that
 * into elements.
 */
import { changedCharacters } from "./characters.ts";
import type { Stretch } from "./characters.ts";
import type { PaneSide, Toward } from "./grid.ts";
import { numeric, unreadableOn } from "./grid.ts";
import { COLUMN_POINTER, type Column, type Lens, type RowStatus } from "./messages.ts";
import type { Geometry } from "./geometry.ts";
import type { RunCounts, SwitchCard } from "./switches.ts";
import { EDGES, type Edge } from "./selecting.ts";

export type { RowStatus };

/** How a window names one side's cells. A column key is unique, so a prefix is enough. */
export const LEFT_CELL = "l:";
export const RIGHT_CELL = "r:";

/** One entry of a window: an aligned row, or a marker standing for a run of them. */
export type Entry = {
  position: number;
  /** Where this row sits in the full alignment, whatever a lens hides (ADR-0012). */
  alignment_index: number;
  /**
   * Where this row sits in the full alignment as the lens's sort orders it: its
   * position under the whole-file lens with the same sort, and the alignment
   * index itself while nothing is sorted. On a marker, where its rows start.
   */
  sorted_index: number;
  /** Set only on a marker, and then it is how many rows the marker hides. */
  collapsed_rows: number | null;
  /** Set only on a marker: its rows counted by status, null for a status it does not hold. */
  collapsed_statuses?: RunCounts | null;
  /** The row's place in the left file, from nought; null where it has none there, and on a marker. */
  left_index: number | null;
  /** The row's place in the right file, as `left_index` is in the left. */
  right_index: number | null;
  status: RowStatus | null;
  changed_columns: string[] | null;
  minor_columns: string[] | null;
  /**
   * Whether the [[filter]] in force lets this row's left row through: set only
   * while a comparison is filtered, so a pane lights only its own side's matches.
   */
  left_matched?: boolean | null;
  /** Whether it lets the right row through, as `left_matched` says of the left. */
  right_matched?: boolean | null;
} & Record<string, unknown>;

/** A window as the engine answered it, once the view has parsed it. */
export type WindowPayload = {
  start: number;
  /** How many entries the lens has in all — the scroll extent. */
  total: number;
  lens: Lens;
  entries: Entry[];
};

/**
 * One cell, ready to draw: what it says and what it is marked as.
 *
 * `missing` is a value the source does not have, which a [[viewer]] draws as a
 * dimmed *null* so it is never mistaken for the empty string beside it. A
 * comparison's cells are never missing: its engine has already painted the
 * absence as the blank it compares it as.
 *
 * `stretches` is a changed text cell's text again, cut into what changed and what
 * did not, over the cell's own changed fill; absent where the cell is marked
 * whole (`characters.ts` says when).
 */
export type Painted = {
  text: string;
  mark: CellMark;
  missing: boolean;
  stretches?: Stretch[];
};

/** What a missing value is drawn as. Polars' own word for it, as the REPL prints one. */
export const MISSING = "null";

/**
 * What a cell is marked as, at most one thing.
 *
 * `void` is the side of an orphan row that has no row to show, or the side of
 * a column only one file has that lacks it — hatched, and never a placeholder
 * value, because the blank a comparison distinguishes is not a blank a grid
 * can draw. `addedcol` and `removedcol` are that column on the side that has
 * it, marked as an orphan row is: added on the right, removed on the left.
 */
export type CellMark =
  | ""
  | "void"
  | "addedcol"
  | "removedcol"
  | "unreadable"
  | "diffcell"
  | "minorcell";

/**
 * What a cell of a column its file could not read is drawn as (ADR-0042): not
 * blank, which would say the file has nothing there, and not missing either.
 */
export const UNREADABLE = "unreadable";

/** One entry, ready to draw. */
export type PaintedRow = {
  status: RowStatus | null;
  /** The rows this marker stands for; null on a real row. */
  collapsed: number | null;
  /** The marker's rows counted by status; null on a real row. */
  holds: RunCounts | null;
  alignmentIndex: number;
  /** Where an opened marker's rows are asked for, through the whole-file lens and the sort. */
  sortedIndex: number;
  /**
   * The row's place in each side's file, which that side's pane numbers it by:
   * null on the side an [[orphan row]] is missing from, and on a marker.
   */
  inFile: Record<PaneSide, number | null>;
  /**
   * Whether each side lights its [[filter match]]es: false on a partner the
   * filter did not let through, which is drawn beside the row that matched.
   */
  lit: Record<PaneSide, boolean>;
  left: Painted[];
  right: Painted[];
};

/** A window's JSON as the entries it holds. The view is the only tier that parses one. */
export function readWindow(json: string): WindowPayload {
  const payload = JSON.parse(json) as WindowPayload;
  return { ...payload, entries: payload.entries ?? [] };
}

/**
 * One entry as both sides' cells.
 *
 * The changed and minor column keys become sets once per row rather than once
 * per cell, because a wide file asks this question column-count times a row and
 * the answer does not change between them.
 */
export function paintRow(entry: Entry, columns: Column[]): PaintedRow {
  const collapsed = entry.collapsed_rows ?? null;
  if (collapsed !== null) {
    return {
      status: null,
      collapsed,
      holds: entry.collapsed_statuses ?? null,
      alignmentIndex: entry.alignment_index,
      sortedIndex: entry.sorted_index,
      inFile: { left: null, right: null },
      lit: { left: false, right: false },
      left: [],
      right: [],
    };
  }
  const changed = new Set(entry.changed_columns ?? []);
  const minor = new Set(entry.minor_columns ?? []);
  const paint = (column: Column, side: typeof LEFT_CELL | typeof RIGHT_CELL): Painted => {
    const cell = mark(entry.status, column, side, changed, minor);
    const value = entry[side + column.key];
    // A side with no row has nothing to draw, whatever the window carried for
    // it: the blank a comparison distinguishes is not a blank a grid can draw.
    if (cell === "void") {
      return { text: "", mark: cell, missing: false };
    }
    const missing = value === null;
    // Said rather than blank where the file has a value nobody could read; a
    // viewer's missing value is still drawn missing (ADR-0042).
    if (unreadableOn(column, side === LEFT_CELL ? "left" : "right") !== null && !missing) {
      return {
        text: UNREADABLE,
        mark: cell === "" ? "unreadable" : cell,
        missing: false,
      };
    }
    return {
      text: missing ? MISSING : String(value ?? ""),
      mark: cell,
      missing,
    };
  };
  const left = columns.map((column) => paint(column, LEFT_CELL));
  const right = columns.map((column) => paint(column, RIGHT_CELL));
  columns.forEach((column, at) => {
    if (changed.has(column.key) && markedByCharacter(column)) {
      markCharacters(left[at], right[at]);
    }
  });
  return {
    status: entry.status,
    collapsed: null,
    holds: null,
    alignmentIndex: entry.alignment_index,
    sortedIndex: entry.sorted_index,
    inFile: {
      left: entry.left_index ?? null,
      right: entry.right_index ?? null,
    },
    lit: { left: entry.left_matched ?? true, right: entry.right_matched ?? true },
    left,
    right,
  };
}

/** The grid's own outer border, as a row's neighbour: the outline draws no line there. */
export const BORDER = "border";

/**
 * The row drawn next to a painted row, above or below it: a painted row (a
 * [[collapsed run]]'s bar has no cells, so it is not void), `undefined` where
 * that row's window has not arrived, which is not void either, or `BORDER` at
 * the grid's own outer border.
 */
export type Neighbour = PaintedRow | typeof BORDER | undefined;

/** A cell as the outline reads it: its mark alone. */
type Marked = { mark: CellMark };

/**
 * The outline round the hatching. For each side of the comparison, it gives
 * the sides of each cell of the row, in paint order, that get the line.
 *
 * A side of a void cell gets the line where the cell next to it is not void.
 * So a block of hatching is outlined once round its outside, never through it.
 * A block is a run of void rows, a void column, or the two crossing.
 *
 * Above and below are the rows drawn next to this row. Left and right are the
 * cells before and after it in the painted row, which leaves out hidden
 * columns. At the grid's outer border no line is drawn. The function reads the
 * cells' marks alone.
 *
 * The first `pinned` cells are the [[pinned column]]s. The right of the last
 * of them gets the line where it is void, whatever cell is next to it. Any
 * column can stand beside the seam when the grid is scrolled sideways. The
 * seam's own line is a faint grey, and it does not show where the hatching ends.
 */
export function voidOutline(
  row: PaintedRow,
  above: Neighbour,
  below: Neighbour,
  pinned = 0,
): Record<PaneSide, Edge[][]> {
  const near = (next: Neighbour, side: PaneSide): readonly Marked[] | null =>
    next === BORDER ? null : (next?.[side] ?? []);
  return {
    left: outlined(row.left, near(above, "left"), near(below, "left"), pinned),
    right: outlined(row.right, near(above, "right"), near(below, "right"), pinned),
  };
}

/**
 * The sides of a void column's header cells that get the outline, in paint
 * order: left and right by the same rule as a row's cells (`voidOutline`),
 * and never top or bottom.
 */
export function headerOutline(columns: readonly Column[], side: PaneSide, pinned = 0): Edge[][] {
  return outlined(
    columns.map((column) => ({ mark: columnMark(column, side) })),
    null,
    null,
    pinned,
  );
}

/**
 * The outline's sides of one side's cells, given the cells above and below
 * them: `null` is the grid's outer border, where no line is drawn. The first
 * `pinned` cells are the pinned run.
 */
function outlined(
  cells: readonly Marked[],
  above: readonly Marked[] | null,
  below: readonly Marked[] | null,
  pinned: number,
): Edge[][] {
  const hatched = (near: readonly Marked[] | null, at: number): boolean =>
    near === null || near[at]?.mark === "void";
  return cells.map((cell, at) => {
    if (cell.mark !== "void") {
      return [];
    }
    const open: Record<Edge, boolean> = {
      top: !hatched(above, at),
      bottom: !hatched(below, at),
      left: at > 0 && !hatched(cells, at - 1),
      right: at < cells.length - 1 && (at === pinned - 1 || !hatched(cells, at + 1)),
    };
    return EDGES.filter((edge) => open[edge]);
  });
}

/**
 * Whether a changed cell of this column is marked by the character. A number
 * is not: `1000` against `999` changes every digit, and how much it changed is
 * what a number is read for. A date is: it is drawn as ISO text whose fields
 * stand in fixed places, so `2024-0[1]-05` says which field moved at a glance.
 * Nor is a column either file could not read, which has no value on that side
 * to compare.
 */
function markedByCharacter(column: Column): boolean {
  return (
    !numeric(column.left_type) &&
    !numeric(column.right_type) &&
    unreadableOn(column, "left") === null &&
    unreadableOn(column, "right") === null
  );
}

/** A changed cell's two sides, each given what changed in it, where that is worth drawing. */
function markCharacters(left: Painted, right: Painted): void {
  if (left.mark !== "diffcell" || right.mark !== "diffcell" || left.missing || right.missing) {
    return;
  }
  const stretches = changedCharacters(left.text, right.text);
  if (stretches) {
    left.stretches = stretches.left;
    right.stretches = stretches.right;
  }
}

/**
 * The places in paint order of the columns whose values differ on a row, which
 * a step of the [[difference cursor]] names to a screen reader. Not an
 * [[unimportant difference]], which does not make a row changed, and not a
 * column only one file has, which every row of the file carries.
 */
export function differingColumns(row: PaintedRow): number[] {
  return row.left
    .map((_, place) => place)
    .filter(
      (place) => row.left[place]?.mark === "diffcell" || row.right[place]?.mark === "diffcell",
    );
}

/**
 * The column one [[pane]] asks for, when the cursor lands on this row.
 *
 * Each side answers for itself — the first cell of that side that actually
 * differs — and the two answers become the one move the panes share
 * (ADR-0021), because a difference may sit in a column one side does not hold.
 * A one-sided column is not an answer while the row differs elsewhere: it is
 * marked on every row of the file, so aiming at it would drag the panes to the
 * same column whatever difference the cursor is on. Where it is the row's only
 * difference (ADR-0031), the side that has it shows it.
 *
 * An [[orphan row]] has no differing cell to aim at, and the two sides answer
 * differently there. The side holding the row *is* the difference, so it is
 * shown from its first column; the void side has nothing to show at all and
 * asks for nothing.
 */
export function revealColumn(row: PaintedRow, side: "left" | "right"): number | undefined {
  const cells = side === "left" ? row.left : row.right;
  const differs = cells.findIndex((cell) => cell.mark === "diffcell" || cell.mark === "minorcell");
  if (differs !== -1) {
    return differs;
  }
  if (row.status === "changed") {
    const sided = cells.findIndex((cell) => cell.mark === "addedcol" || cell.mark === "removedcol");
    return sided === -1 ? undefined : sided;
  }
  if (row.status === "added") {
    return side === "right" ? 0 : undefined;
  }
  if (row.status === "removed") {
    return side === "left" ? 0 : undefined;
  }
  return undefined;
}

/**
 * What a [[column pointer]] names: a column by its place in paint order, and
 * how many more changed columns are past the same edge, in either pane.
 */
export type ColumnPointer = { place: number; more: number };

/** What a pane shows sideways: its pinned run, its own offset, and the scrolling run's room and layout. */
export type Sideways = {
  pinned: number;
  offset: number;
  viewport: number;
  scrolling: Geometry;
};

/**
 * The [[column pointer]]s of one row, in the [[pane divider]]'s two lanes
 * (ADR-0100): for each way, the changed column past that edge of a pane that
 * is nearest the edge in either pane, and how many other changed columns are
 * past that edge in either pane, each counted once. Null where no pane has one.
 * `views` has what each pane shows sideways.
 *
 * The changed columns are the row's `differingColumns`, so an unimportant
 * difference is never named, and a [[hidden column]] is not in paint order at
 * all. A column only one file has is named only where it is the row's only
 * difference, on the side that has it, as `revealColumn` shows it (ADR-0031),
 * and never an unimportant difference in its place. A
 * [[pinned column]] is always on screen. An [[orphan row]] differs in every
 * column, so it has no pointer.
 *
 * A column is past an edge while its middle is: less than half of it shows.
 * The middle and not the overlap, so a column wider than the pane that fills it
 * is on screen. Not `offEdge`, which counts a column on screen while any of it
 * shows: a thin edge of a cell is not enough to see a change by.
 */
export function dividerPointers(
  row: PaintedRow,
  views: Partial<Record<PaneSide, Sideways>>,
): Record<Toward, ColumnPointer | null> {
  if (row.status !== "changed") {
    return { left: null, right: null };
  }
  const differs = differingColumns(row);
  /** Each way's columns past the edge, by place, with how far past the nearest pane's edge. */
  const past = { left: new Map<number, number>(), right: new Map<number, number>() };
  for (const side of ["left", "right"] as const) {
    const view = views[side];
    if (!view) {
      continue;
    }
    const cells = side === "left" ? row.left : row.right;
    const sided =
      differs.length === 0
        ? cells.findIndex((cell) => cell.mark === "addedcol" || cell.mark === "removedcol")
        : -1;
    for (const place of sided === -1 ? differs : [sided]) {
      const column = place - view.pinned;
      if (column < 0) {
        continue;
      }
      const middle = (view.scrolling.lefts[column] ?? 0) + (view.scrolling.widths[column] ?? 0) / 2;
      const way =
        middle < view.offset ? "left" : middle > view.offset + view.viewport ? "right" : null;
      if (way !== null) {
        const gap = way === "left" ? view.offset - middle : middle - view.offset - view.viewport;
        past[way].set(place, Math.min(gap, past[way].get(place) ?? gap));
      }
    }
  }
  const nearest = (found: Map<number, number>): ColumnPointer | null => {
    let named: [number, number] | undefined;
    for (const [place, gap] of found) {
      if (named === undefined || gap < named[1]) {
        named = [place, gap];
      }
    }
    return named === undefined ? null : { place: named[0], more: found.size - 1 };
  };
  return { left: nearest(past.left), right: nearest(past.right) };
}

/**
 * What a [[column pointer]]'s hover card says (ADR-0096): the column's name in
 * full, then how many more changed columns are past the same edge and where a
 * click goes, or only where a click goes. The pointer itself is only its way.
 */
export function pointerCard(toward: Toward, name: string, more: number): SwitchCard {
  const click = COLUMN_POINTER.click(name);
  return {
    heading: name,
    says: [more > 0 ? `${COLUMN_POINTER.more(more, toward)} \u00b7 ${click}` : click],
  };
}

/**
 * The sign of a row's status: what a column only one file has draws, and the
 * sign of each [[kind]] (ADR-0099). Three signs and not one: the sign says what happened, and not
 * only that something did (ADR-0025). The [[pane divider]] draws no sign: the
 * [[row mark]] says the kind of row (ADR-0100).
 *
 * An unchanged row has no sign here; the help panel draws `=` for it (`signPaths`).
 */
const SIGNS: Record<RowStatus, string> = {
  unchanged: "",
  changed: "\u2260",
  added: "+",
  removed: "\u2212",
};

/** The sign of a row status, and the empty string for an unchanged row or a collapsed run. */
export function statusSign(status: RowStatus | null): string {
  return status === null ? "" : SIGNS[status];
}

/**
 * Whether one side draws the row's [[row mark]] (ADR-0096): both sides of a
 * changed row, and the side that has an [[orphan row]]. A row with only
 * unimportant differences is unchanged, and is not marked.
 */
export function rowMarked(status: RowStatus | null, side: PaneSide): boolean {
  return status === "changed" || status === (side === "right" ? "added" : "removed");
}

/** What a column only one file has is marked as, on one side. */
type SidedMark = Extract<CellMark, "" | "void" | "addedcol" | "removedcol">;

/**
 * What a column only one file has is marked as on one side, header and cells
 * alike, and nothing for a column both files have.
 *
 * It changes every row both files have (ADR-0031), and it is drawn down the
 * whole column rather than in the header alone: the mark is what says the
 * column is absent on the other side, which is a fact about every cell of it.
 * Marked as an [[orphan row]] is, so an added column reads as added and not as
 * the loudest thing on screen: its fill on the side that has it, and the
 * hatching on the side that does not.
 */
export function columnMark(column: Column, side: PaneSide): SidedMark {
  if (column.status === "unchanged") {
    return "";
  }
  const has = column.status === "added" ? "right" : "left";
  if (side !== has) {
    return "void";
  }
  return column.status === "added" ? "addedcol" : "removedcol";
}

/** Which of a row's cells carries a mark, in the order the marks outrank each other. */
function mark(
  status: RowStatus | null,
  column: Column,
  side: typeof LEFT_CELL | typeof RIGHT_CELL,
  changed: Set<string>,
  minor: Set<string>,
): CellMark {
  // Nothing on this side to show, which outranks everything a cell could say.
  if (status === (side === LEFT_CELL ? "added" : "removed")) {
    return "void";
  }
  // A column only one file has differs on every row (ADR-0031), so its mark
  // comes first: it is the one fact about every row of it.
  const sided = columnMark(column, side === LEFT_CELL ? "left" : "right");
  if (sided) {
    return sided;
  }
  if (changed.has(column.key)) {
    return "diffcell";
  }
  // An ignored column's cells carry no mark at all: its header's role says it
  // once, and a difference the user declared they are not comparing marked
  // down the column is the column not being ignored (ADR-0004).
  if (column.ignored) {
    return "";
  }
  // An unimportant difference being ignored: not shouted, not hidden either.
  return minor.has(column.key) ? "minorcell" : "";
}
