/**
 * The sort the user has built from the column headers (25b).
 *
 * A sort is a [[lens]]: it reorders what the user is shown and never re-pairs a
 * row, so it applies on the click rather than waiting for Apply, and it is not
 * part of the [[comparison profile]] (ADR-0013). The ordering is the engine's —
 * the view only ever holds a window — so what lives here is the list itself:
 * which columns, which way, and in what priority the user asked for them.
 *
 * No DOM: `main.ts` turns a mark into a header.
 */
import type { Column, SortDirection, Sorted } from "./messages.ts";

/** What a sorted column's header shows on its second line, at rest (ADR-0009). */
export type SortMark = {
  direction: SortDirection;
  /** Its place in the sort, from 1; absent while it is the only sorted column. */
  priority: number | undefined;
  /** How many columns are sorted, which the header's words say after the priority. */
  of: number;
};

/**
 * The sort after a press on Sort Ascending or Sort Descending for `column`.
 *
 * The direction a column is already sorted in clears it, and the gap closes; the
 * other direction turns it round where it stands; an unsorted column is appended
 * at the next priority.
 */
export function resorted(
  sort: readonly Sorted[],
  column: string,
  direction: SortDirection,
): Sorted[] {
  const held = sort.find((sorted) => sorted.column === column);
  if (!held) {
    return [...sort, { column, direction }];
  }
  if (held.direction === direction) {
    return sort.filter((sorted) => sorted.column !== column);
  }
  return sort.map((sorted) => (sorted.column === column ? { column, direction } : sorted));
}

/**
 * Where the grid goes when the sort changes, and the place held for its clearing.
 *
 * `to` is an alignment index to find again, or the first row of the new order.
 * A new or changed sort shows the start of its order: keeping the user's place
 * would leave the grid on whatever row was on top, now somewhere down the sorted
 * order, so the sort would seem to start part way. The place the user was on
 * before any sort is held, in alignment indices, and clearing the sort goes back
 * there; with none held — a sort that came over a re-read — the row on top stays.
 */
export type SortLanding = { to: Landing; held: number | undefined };

/** A row to land the grid on, as an alignment index, or the first row of the order on screen. */
export type Landing = number | "top";

/**
 * The landing for a change from sort `was` to sort `now`, with `here` the row at
 * the top of the viewport and `held` the place kept from before the sort.
 */
export function sortLanding(
  was: readonly Sorted[],
  now: readonly Sorted[],
  here: number,
  held: number | undefined,
): SortLanding {
  if (now.length) {
    return { to: "top", held: was.length ? held : here };
  }
  return { to: held ?? here, held: undefined };
}

/** What `column`'s header says about the sort, or nothing when it is not sorted. */
export function sortMark(sort: readonly Sorted[], column: string): SortMark | undefined {
  const at = sort.findIndex((sorted) => sorted.column === column);
  if (at < 0) {
    return undefined;
  }
  const direction = sort[at].direction;
  return {
    direction,
    priority: sort.length > 1 ? at + 1 : undefined,
    of: sort.length,
  };
}

/**
 * How a column is sorted, in the header's words after "sorted": its direction,
 * then its place among the `of` sorted columns where it has one.
 */
export function sortSaid(mark: SortMark): string {
  return mark.direction + (mark.priority ? `, ${mark.priority} of ${mark.of}` : "");
}

/**
 * The sort a re-read keeps: the columns the new layout still has.
 *
 * A sort survives a refresh as a pin does (ADR-0024), and a column the layout no
 * longer has goes with it rather than being sent to an engine that would refuse
 * to sort by it.
 */
export function keptSort(sort: readonly Sorted[], columns: readonly Column[]): Sorted[] {
  return sort.filter((sorted) => columns.some((column) => column.key === sorted.column));
}
