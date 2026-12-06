/**
 * The order the grid draws its columns in, given what the user has pinned.
 *
 * A [[pinned column]] leaves its place in the file's column order and becomes
 * one of a run held at the left edge of both [[pane]]s, and the columns it sat
 * between close up behind it (ADR-0008). Keeping it where it was would spend
 * the width it was meant to save: a column pinned at position twelve makes the
 * eleven before it unreachable, because the pinned column is drawn over where
 * they would arrive and the grid is scrolling away underneath.
 *
 * A pin belongs to the comparison and not to one pane. Columns align by ordinal
 * position (ADR-0005) and the two panes share one [[sideways offset]]
 * (ADR-0021), so an order that differed between the sides would leave the same
 * offset showing the twelfth column on the left against the first on the right.
 * There is one order here and both panes draw it.
 *
 * Nothing reaches the [[engine]]: a pin is a [[lens]], and all of it is this
 * pure function of the layout and the keys the user clicked. No DOM, so the
 * sums that are easy to get wrong by one and hard to see wrong on screen are
 * testable the way `split.ts` and `rows.ts` are.
 */
import type { Column } from "./messages.ts";

/**
 * The grid's two runs: what is held at the edge, and what scrolls under it.
 *
 * The [[sideways offset]] applies to the second only, which is why they are
 * two lists rather than one order with a count — everything that measures the
 * scroll measures `scrolling` and nothing else.
 */
export type ColumnOrder = {
  /** The pinned columns, in the order the user asked for them. */
  pinned: Column[];
  /** The rest, in the file's own column order. */
  scrolling: Column[];
};

/**
 * The layout split into the run that stays and the run that scrolls.
 *
 * A pin naming a column the layout does not have is dropped rather than left
 * as a hole: a re-read can answer with a different set of columns (ADR-0024),
 * and a run with a gap in it would paint one file's cells under another
 * column's header.
 */
export function columnOrder(columns: readonly Column[], pins: readonly string[]): ColumnOrder {
  const held = new Set(pins);
  const byKey = new Map(columns.map((column) => [column.key, column]));
  return {
    pinned: pins.map((key) => byKey.get(key)).filter((column) => column !== undefined),
    scrolling: columns.filter((column) => !held.has(column.key)),
  };
}

/**
 * The whole layout in the order the grid paints it: the pinned run, then the rest.
 *
 * What a row is painted against, so that a cell's place in the painted row is
 * its place on screen — which is what lets the [[difference cursor]] tell a
 * difference already on screen in a pinned column from one it has to scroll to.
 */
export function drawnColumns(order: ColumnOrder): Column[] {
  return [...order.pinned, ...order.scrolling];
}

/** A column pinned, at the end of the run, or the pins unchanged if it is already there. */
export function withPin(pins: readonly string[], key: string): string[] {
  return pins.includes(key) ? [...pins] : [...pins, key];
}

/** A column back in the file's own order. */
export function withoutPin(pins: readonly string[], key: string): string[] {
  return pins.filter((pinned) => pinned !== key);
}

/**
 * Whether a pane of `viewport` pixels has room to pin a column `asked` wide.
 *
 * A user who pins ten columns into a narrow window has pinned the window shut,
 * so the pinned run is bounded: a pin that would leave less than roughly one
 * column of scrolling grid is refused rather than honoured (ADR-0008). That is
 * the same floor the [[pane divider]] enforces in `split.ts`, for the same
 * reason — a pane can be made narrow but never shut.
 *
 * Asked of the narrower of the two panes, because the pinned run is drawn in
 * both and the tighter of them is what decides whether it fits. In pixels and
 * not in columns, because a [[column width]] is the user's: `run` is the
 * pinned run as wide as it is drawn, `asked` the column being pinned at its own
 * width, and `least` the column that has to be left scrolling behind them.
 */
export function roomToPin(run: number, asked: number, viewport: number, least: number): boolean {
  return run + asked + least <= viewport;
}

/**
 * The least a [[pane]] may be narrowed to, given the pinned run in it.
 *
 * A pane can be made narrow but never shut (`split.ts`), and with columns
 * pinned the thing that must not shut is the scrolling grid behind them: the
 * pinned run is drawn whatever the pane's width, so a floor of one column
 * would let the [[pane divider]] take away the very column `roomToPin` insisted
 * on. The two meet exactly — a pin needs room for the run and a column, and
 * once it is in, the divider will not take that column back.
 */
export function leastPane(run: number, least: number): number {
  return run + least;
}
