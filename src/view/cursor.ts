/**
 * Walking the differences from the keyboard, rather than hunting for them.
 *
 * The cursor asks the engine where to go and never holds a list of where the
 * differences are (ADR-0011). That is what lets it jump to the four hundred
 * thousandth row of a comparison as cheaply as to the next one: `seek` is a
 * bisection over positions the lens's plan already knows, and the grid that
 * lands there is the same virtualised grid a scroll would have produced.
 *
 * A cursor is a [[position]], so it lives in the coordinates of the lens the
 * user is looking at and means nothing under the other one (ADR-0012). The sums
 * here are the ones that are easy to get wrong by one and hard to see wrong on
 * screen, so they are separated from the DOM and tested.
 */
import type { Geometry } from "./geometry.ts";
import type { Direction, Tally, Ways } from "./messages.ts";

/**
 * The position a seek starts from, given where the cursor is and what is on screen.
 *
 * `seek` is exclusive at both ends, which is what makes repeated presses walk
 * rather than stick. With no cursor the user means the viewport, and exclusive
 * is why the two directions do not start from the same place: forward starts
 * one above the top row, so a difference sitting at the top is found rather
 * than stepped over, and back starts at the top row, so the search is for a
 * difference strictly above what is on screen.
 */
export function seekFrom(cursor: number | undefined, top: number, direction: Direction): number {
  if (cursor !== undefined) {
    return cursor;
  }
  return direction === "next" ? top - 1 : top;
}

/**
 * Which ways a press of an arrow finds a difference, given a tally taken where
 * the next press seeks from.
 *
 * The cursor stops at the first and the last rather than wrapping (ADR-0012),
 * so those are the arrows that are off. With the cursor on screen the tally is
 * taken at the cursor, which is a difference, so a press of *next* finds one
 * only when it is not the last. Without it, a press seeks from the viewport
 * (`seekFrom`), and the tally is taken at the top row: *next* finds one while
 * any difference is at or below it.
 */
export function openWays(tally: Tally, onCursor: boolean): Ways {
  const { before, of } = tally;
  return { previous: before > 0, next: onCursor ? before + 1 < of : before < of };
}

/**
 * Whether a row, `top` pixels down and `rowHeight` tall, is drawn whole inside
 * the viewport.
 *
 * Two things ask: a reveal, which leaves a visible row alone, and a seek, which
 * trusts the cursor only while the user can still see it. A cursor scrolled off
 * screen is a place the user has left, and seeking from it would answer a press
 * of *next* by jumping backwards to wherever they were last — which is the
 * hunting the cursor exists to remove.
 */
export function onScreen(
  top: number,
  scrollTop: number,
  viewport: number,
  rowHeight: number,
): boolean {
  return top >= scrollTop && top + rowHeight <= scrollTop + viewport;
}

/**
 * Where the grid scrolls to put a row on screen, or where it already is.
 *
 * A row that is fully visible is not scrolled to at all — pressing next through
 * a block of differences should move the highlight, not the page. One that is
 * not lands a third of the way down, so the rows around the difference are
 * visible above as well as below it.
 *
 * `covered` is how much of the viewport's top a wrapped filter box covers
 * (`underBox` in `main.ts`): a row under it is not on screen, and the third is of
 * the part below it.
 */
export function revealTop(
  top: number,
  scrollTop: number,
  viewport: number,
  rowHeight: number,
  covered = 0,
): number {
  if (onScreen(top, scrollTop + covered, viewport - covered, rowHeight)) {
    return scrollTop;
  }
  const above = covered + Math.max(Math.floor((viewport - covered - rowHeight) / 3), 0);
  return Math.max(top - above, 0);
}

/**
 * Where the grid scrolls to put a row the keyboard has stepped onto on screen.
 *
 * Unlike a difference, the row is next to one on screen, so the grid moves as a
 * spreadsheet's does as an arrow walks off its edge: just far enough to show
 * the row whole at that edge, and not at all while it is already in view.
 */
export function stepTop(
  top: number,
  scrollTop: number,
  viewport: number,
  rowHeight: number,
): number {
  if (top < scrollTop) {
    return top;
  }
  return Math.max(scrollTop, top + rowHeight - viewport);
}

/**
 * How far one side actually moves, given the offset the two panes share.
 *
 * The panes share one offset in pixels and each side clamps it to its own
 * width (ADR-0021), so the side with more columns, or wider ones, keeps
 * scrolling once the other has reached its last column and pinned there. The
 * narrower side is never dragged past its own end and never shows blank space
 * beyond it.
 *
 * The shared offset is held apart from either side's scrollbar, which is what
 * makes the way back clean: the wider side walking back from an offset the
 * narrower one could never reach leaves that one at its end until the offset
 * drops below it, and picks it up at exactly the pixel it left. A pinned side
 * that wrote its own clamped position back into the shared offset would lose
 * the wider side's place on the first pass and drift on every one after it.
 */
export function pinned(offset: number, travel: number): number {
  return Math.max(Math.min(offset, travel), 0);
}

/**
 * Whether a side's sideways scroll, `scrollLeft`, is already at `left`, the
 * place the shared offset puts it (`pinned`).
 *
 * Asked before a side's scroll is believed and before one is written to, so it
 * is the one place the tolerance lives. A pixel of it, because `scrollLeft`
 * comes back rounded or fractionally off what it was given at some zoom
 * levels, and a pixel of sideways scroll is a fifth of a character.
 */
function atOffset(scrollLeft: number, left: number): boolean {
  return Math.abs(scrollLeft - left) < 1;
}

/**
 * A box that scrolls sideways under a shared offset: a Rows page pane's rail,
 * or a Columns page side (ADR-0021).
 */
export type Sideways = {
  scrollLeft: number;
  readonly scrollWidth: number;
  readonly clientWidth: number;
};

/** How far a side can scroll sideways: its content's width, less its room. */
export function travel(side: Sideways): number {
  return Math.max(side.scrollWidth - side.clientWidth, 0);
}

/**
 * The shared offset kept inside what the wider side can reach, and the place
 * it puts each side (`pinned`), in the order of `travels`.
 *
 * Kept inside the wider side's travel, so a window that has just been made
 * wider cannot leave the offset past the end of both sides.
 */
export function spread(
  offset: number,
  travels: readonly number[],
): { offset: number; lefts: number[] } {
  const kept = pinned(offset, Math.max(...travels));
  return { offset: kept, lefts: travels.map((each) => pinned(kept, each)) };
}

/**
 * Whether the user moved a side's sideways scroll: it is not at the place the
 * shared offset puts it. A side at that place was moved by `putAt`, or is
 * held at its end, and taking that as a move would let a side held at its end
 * write its end over a place the wider side had reached.
 */
export function movedByUser(side: Sideways, offset: number): boolean {
  return !atOffset(side.scrollLeft, pinned(offset, travel(side)));
}

/**
 * Put a side at `left`, only when it is somewhere else, so a side the user is
 * dragging is not written to mid-drag.
 */
export function putAt(side: Sideways, left: number): void {
  if (!atOffset(side.scrollLeft, left)) {
    side.scrollLeft = left;
  }
}

/**
 * Where the panes scroll sideways to put a column on screen, or where they are.
 *
 * The two panes share one horizontal offset (ADR-0021), so this is asked once
 * and answered in pixels for both sides; `pinned` then holds whichever side
 * runs out of columns first at its own end.
 *
 * A column already whole on screen does not move the pane at all, for the same
 * reason a visible row does not move it vertically — walking a block of
 * differences should move the highlight, not the page. One off the right edge
 * lands flush with that edge rather than jumping to the left one, so the
 * columns the user was reading stay where they were. One wider than the pane
 * can be shown at only one of its edges, and the left is the one that carries
 * the column's own start.
 *
 * A column's edges are read from the scrolling run's geometry rather than
 * multiplied out, because a [[column width]] is the user's and the columns
 * before this one need not be the default width.
 */
export function revealLeft(
  column: number,
  scrollLeft: number,
  viewport: number,
  laid: Geometry,
): number {
  const left = laid.lefts[column] ?? 0;
  const right = left + (laid.widths[column] ?? 0);
  if (left < scrollLeft) {
    return Math.max(left, 0);
  }
  if (right > scrollLeft + viewport) {
    return pinned(left, right - viewport);
  }
  return scrollLeft;
}

/**
 * The column one shared sideways move reveals, given what each side asked for.
 *
 * One offset moves both panes, so the two sides' answers become one. The
 * further column wins: columns align by ordinal position (ADR-0005), so the
 * two sides normally name the same one, and where they do not, the further is
 * the one the narrower side does not hold — revealing it is the only way the
 * side that does hold it is shown at all.
 */
export function sharedColumn(
  left: number | undefined,
  right: number | undefined,
): number | undefined {
  if (left === undefined) {
    return right;
  }
  if (right === undefined) {
    return left;
  }
  return Math.max(left, right);
}
