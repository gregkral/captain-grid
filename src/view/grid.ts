/**
 * What the grid is asked to draw: how many [[pane]]s, and which of the
 * comparison's decorations go on it.
 *
 * The grid — headers with their ⋮, pins, hidden columns, sort arrows, fitted
 * and dragged widths, the [[window]] cache and the virtual scroll — is the same
 * whatever it is showing. A comparison draws it twice, one [[pane]] per file,
 * and hangs its own answers about the [[row alignment]] off it: the
 * [[difference cursor]], the [[difference map]], each
 * column's counts, the [[quiet column]]s and the staged [[comparison
 * profile]]. A [[viewer]] draws it once and hangs none of that on it.
 *
 * So the grid is handed a configuration rather than forked: `main.ts` builds a
 * pane per side named here and asks `has` before drawing a decoration, and a
 * one-pane grid with nothing on it is a value of this type, not a second grid.
 * The page names which one it wants (`gridFrom`), and a page that names none is
 * a comparison, which is every tab there was before there was a choice.
 *
 * Also here, the few answers that change with the number of panes — how the
 * room is shared, which side's names, values and cells a pane draws — so the
 * difference between one pane and two is tested rather than read off a screen.
 * No DOM, as `order.ts` and `geometry.ts` are not.
 */
import type { ColumnType } from "../engine/viewer.ts";
import type { Column, Profile, Sorted, Summary } from "./messages.ts";
import type { Painted, PaintedRow } from "./entries.ts";
import { quietColumns } from "./quiet.ts";
import { columnMarks, notCompared } from "./summary.ts";
import type { ColumnMark, SidedStatus } from "./summary.ts";
import { proposedKey, roleOf } from "./profile.ts";
import type { Role } from "./profile.ts";
import { sortMark } from "./sort.ts";
import type { SortMark } from "./sort.ts";
import { spelling } from "./spelling.ts";
import type { Spelling } from "./spelling.ts";

/** Which file a pane draws: a comparison's two, or a viewer's one, which is the left. */
export type PaneSide = "left" | "right";

/**
 * Which way a [[column pointer]] points: its lane in the [[pane divider]], and
 * the pane its hover card opens over (ADR-0100).
 */
export type Toward = "left" | "right";

/** Each [[column pointer]]'s arrow, as its lane and the help panel's sample draw it. */
export const POINTER_ARROWS: Record<Toward, string> = { left: "‹", right: "›" };

/**
 * What a comparison draws on the grid that a grid does not need.
 *
 * - `cursor`: the [[difference cursor]]'s outline, and the walk that moves it.
 * - `map`: the [[difference map]] down the grid's edge.
 * - `counts`: each column header's counts of differing rows.
 * - `quiet`: the [[quiet column]]s, and the button that hides or shows them (ADR-0074).
 * - `profile`: the staged [[comparison profile]] — the sheet pickers in the bar,
 *   the strip over the grid, and the key and skip on each header.
 */
export type Decoration = "cursor" | "map" | "counts" | "quiet" | "profile";

export const DECORATIONS: readonly Decoration[] = ["cursor", "map", "counts", "quiet", "profile"];

/**
 * The panes, in the order they are drawn across the tab: one, or a pair with a
 * [[pane divider]] between them. Nothing draws three, so nothing can ask for it.
 */
export type Panes = readonly [PaneSide] | readonly [PaneSide, PaneSide];

/**
 * What the grid itself offers that is not the same on every grid, which is not
 * a decoration: it says nothing about a [[row alignment]].
 *
 * - `viewer`: the [[viewer]]'s own offers — its rows read as its source's, its
 *   options panel, and its [[filter]], which Cmd-F opens.
 * - `numbered`: each row carries its row number, in a column of its own at the
 *   pane's left edge — the row's place in that pane's own file, so a
 *   comparison's two panes number an aligned pair each by its own side.
 */
export type Offers = { viewer: boolean; numbered: boolean };

export type Grid = {
  panes: Panes;
  decorations: ReadonlySet<Decoration>;
} & Offers;

/** A grid of these panes with these decorations, without the viewer's offers or row numbers unless it says. */
export function grid(
  panes: Panes,
  decorations: readonly Decoration[],
  offers: Partial<Offers> = {},
): Grid {
  return {
    panes,
    decorations: new Set(decorations),
    viewer: offers.viewer ?? false,
    numbered: offers.numbered ?? false,
  };
}

/** Two files, side by side, each row numbered, with everything the comparison says about them. */
export const COMPARISON: Grid = grid(["left", "right"], DECORATIONS, {
  numbered: true,
});

/**
 * One source, looked at: one pane with the viewer's offers, each row numbered,
 * and nothing the comparison hangs on it.
 */
export const VIEWER: Grid = grid(["left"], [], {
  viewer: true,
  numbered: true,
});

/**
 * The grid a page asked for, by the name it gave (`data-grid` on its body).
 *
 * Anything but `viewer` is the comparison, so a page written before there was
 * a choice — every comparison tab — draws what it always drew.
 */
export function gridFrom(named: string | undefined): Grid {
  return named === "viewer" ? VIEWER : COMPARISON;
}

/** Whether the grid draws a decoration. */
export function has(drawn: Grid, decoration: Decoration): boolean {
  return drawn.decorations.has(decoration);
}

/** How many [[pane divider]]s the grid draws: one between each pair of panes. */
export function dividers(drawn: Grid): number {
  return drawn.panes.length - 1;
}

/** The room the panes share out of `width`, once each divider has taken its own. */
export function paneRoom(drawn: Grid, width: number, divider: number): number {
  return width - dividers(drawn) * divider;
}

/**
 * Each pane's share of the room, in pane order, given the split the divider is at.
 *
 * One pane has no divider to be at, and takes the whole room whatever the split
 * held for a comparison says.
 */
export function shares(drawn: Grid, split: number): number[] {
  return drawn.panes.length === 1 ? [1] : [split, 1 - split];
}

/** A column's name as one side's header says it, or the layout's where that side lacks it. */
export function headerName(column: Column, side: PaneSide): string {
  return (side === "left" ? column.left_name : column.right_name) ?? column.name;
}

/**
 * A column's [[column type]] as one side's header draws it, or none where that
 * side does not have the column: each pane says its own file's, so a column
 * that is an int on the left and text on the right says both. A click on it
 * opens that side's [[column stats]], in a viewer and in each pane of a
 * comparison.
 */
export function typeOn(column: Column, side: PaneSide): ColumnType | null {
  return side === "left" ? column.left_type : column.right_type;
}

/**
 * Why one side's file could not read a column (ADR-0042), or `null` where it
 * could: that side has no value of it to draw, count or compare.
 */
export function unreadableOn(column: Column, side: PaneSide): string | null {
  return side === "left" ? column.left_unreadable : column.right_unreadable;
}

/**
 * Whether one side's pane draws a column's values against its right edge: where
 * that side's [[column type]] is a number, as a [[viewer]] of the same file
 * does. Each pane asks of its own side, so a column that is an integer on the left
 * and text on the right aligns differently in each; a `44,5` column is text, so
 * it does not. How a column is drawn, never what differs (ADR-0006).
 */
export function rightAligned(column: Column, side: PaneSide): boolean {
  return numeric(typeOn(column, side));
}

/** Whether a [[column type]] is a number. */
export function numeric(type: ColumnType | null): boolean {
  return type === "integer" || type === "float";
}

/** One row's cells as one side's pane draws them. */
export function cellsOn(row: PaintedRow, side: PaneSide): Painted[] {
  return side === "left" ? row.left : row.right;
}

/** The longest values a column is fitted to: those of every side the grid draws (ADR-0029). */
export function longestIn(drawn: Grid, column: Column): string[] {
  return drawn.panes.flatMap((side) =>
    side === "left" ? column.left_longest : column.right_longest,
  );
}

/** A column's counts of differing rows, where the grid draws them and a summary has them. */
export function countsIn(drawn: Grid, summary: Summary | undefined, column: Column): ColumnMark[] {
  return has(drawn, "counts") && summary ? columnMarks(summary, column) : [];
}

/**
 * What a column's header says of its change, and what the Go to column list
 * says of it: one answer, so the two can never differ.
 *
 * - `counts`: the changed count and the unimportant count (`countsIn`),
 *   drawn by `drawCount` (in `main.ts`) and said by `markLabel`.
 * - `sided`: the file that alone has the column, drawn as `+` (added, the
 *   right) or `−` (removed, the left). A one-sided column changes every row
 *   (ADR-0031), so it can have counts too.
 * - `notCompared`: why a file could not read the column (ADR-0042), which the
 *   header says as *not compared*; `null` where both files could. It has no
 *   full stop (`notCompared` in `summary.ts`).
 *
 * Each can show with the others, in this order. A viewer has no change to
 * say, so its columns get `NO_MARKS`: its header says *unreadable* on its own.
 * So does a comparison's column before the summary arrives, and a column with
 * no difference.
 */
export type ChangeMarks = {
  counts: ColumnMark[];
  sided: SidedStatus | null;
  notCompared: string | null;
};

/** A column with no change to say. */
export const NO_MARKS: ChangeMarks = { counts: [], sided: null, notCompared: null };

/** A column's change marks on this grid, with this summary or none yet. */
export function changeMarks(
  drawn: Grid,
  summary: Summary | undefined,
  column: Column,
): ChangeMarks {
  if (!has(drawn, "counts")) {
    return NO_MARKS;
  }
  return {
    counts: countsIn(drawn, summary, column),
    sided: column.status === "added" || column.status === "removed" ? column.status : null,
    notCompared: notCompared(column),
  };
}

/**
 * What one line of Go to column shows after a column's name: its [[column
 * type]] and its change marks (`changeMarks`), the same as its header's.
 *
 * The type is one word where the sides agree: a viewer's one side's, or a
 * comparison's left file's, or the right file's for a column only that file
 * has. Where the two files type it differently it is both, left and right, the
 * same pair the header's type mark (≠) says (`typesIn`). A column a file could
 * not read has no such mark, and has the one word its header draws.
 */
export type FoundLine = {
  type: ColumnType | TypeDifference | null;
  marks: ChangeMarks;
  inForce: InForce;
};

/**
 * What is in force on a column, as its header's roles row shows it at rest:
 * its [[column role]] (`key` or `ignored`, else null) and whether the engine
 * proposed that key, then the pin, then the sort arrow with its priority
 * (`sortMark`).
 */
export type InForce = {
  role: Exclude<Role, "standard"> | null;
  proposed: boolean;
  pinned: boolean;
  sort: SortMark | undefined;
};

/** A column with nothing in force. */
export const NOTHING_IN_FORCE: InForce = {
  role: null,
  proposed: false,
  pinned: false,
  sort: undefined,
};

/**
 * What the grid holds in force for its columns: the pinned keys, the sort,
 * and in a comparison the applied profile. Never the draft: a role only
 * staged is not in force, and the header's staged rule already says it.
 */
export type Held = { pins: readonly string[]; sort: readonly Sorted[]; applied?: Profile };

/** A grid with nothing pinned and no sort. */
export const NOTHING_HELD: Held = { pins: [], sort: [] };

/**
 * A column's Go to column line on this grid, with this summary or none yet,
 * and what the grid holds in force.
 */
export function foundLine(
  drawn: Grid,
  summary: Summary | undefined,
  column: Column,
  held: Held,
): FoundLine {
  const one = drawn.panes.map((side) => typeOn(column, side)).find((type) => type !== null);
  const type = typesIn(drawn, column) ?? one ?? null;
  // A viewer has no column roles, whatever profile it is given.
  const applied = has(drawn, "profile") ? held.applied : undefined;
  const role = applied ? roleOf(applied, column.key) : "standard";
  const inForce = {
    role: role === "standard" ? null : role,
    proposed: applied !== undefined && proposedKey(applied, column.key),
    pinned: held.pins.includes(column.key),
    sort: sortMark(held.sort, column.key),
  };
  return { type, marks: changeMarks(drawn, summary, column), inForce };
}

/** How the two files spell a column's name differently, where both files are drawn. */
export function spellingIn(drawn: Grid, column: Column): Spelling | null {
  return drawn.panes.length === 2 ? spelling(column) : null;
}

/** A column's [[column type]] on each side, where the two are not the same. */
export type TypeDifference = { left: ColumnType; right: ColumnType };

/**
 * A column's two [[column type]]s where the files read it as different types,
 * and both files are drawn: a `price` that is text on the left and a float on
 * the right can be why its cells differ (impeccable-review ticket 12). `null`
 * where the types are the same, a side does not have the column, or a file
 * could not read it: its header says *not compared* (ADR-0042), so a
 * difference of type would explain nothing.
 */
export function typesIn(drawn: Grid, column: Column): TypeDifference | null {
  const { left_type: left, right_type: right } = column;
  const unread = column.left_unreadable !== null || column.right_unreadable !== null;
  if (drawn.panes.length !== 2 || left === null || right === null || left === right || unread) {
    return null;
  }
  return { left, right };
}

/** What a header's mark says of a column whose type differs, in its tooltip and to a screen reader. */
export function typesLabel(types: TypeDifference): string {
  return `The files have different types for this column: ${types.left} on the left, ${types.right} on the right`;
}

/**
 * The [[quiet column]]s, by key: none on a grid without them, or before a
 * summary has said which columns differ.
 */
export function quietIn(
  drawn: Grid,
  columns: readonly Column[],
  summary: Summary | undefined,
  keys: readonly string[],
  pins: readonly string[],
): string[] {
  return has(drawn, "quiet") && summary ? quietColumns(columns, summary, keys, pins) : [];
}
