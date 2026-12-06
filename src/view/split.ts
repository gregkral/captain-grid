/**
 * Where the [[pane divider]] puts the split between the two [[pane]]s.
 *
 * The divider is a [[lens]] in the sense that matters: it changes how much of
 * each file the user is shown and can never move a row. So it is a fraction —
 * how much of the room the two panes share goes to the left one — rather than
 * a width in pixels, which is what makes it survive a resize of the window as
 * the same split rather than as the same number of pixels.
 *
 * The sums are the ones that are easy to get wrong by one and hard to see wrong
 * on screen, so they are separated from the DOM and tested. Nothing here knows
 * how wide a column is: the caller holds that, and passes it as the least a
 * pane may be reduced to.
 */

/** The split a comparison opens at, and the one a double-click returns to. */
export const EVEN = 0.5;

/**
 * The split held inside what both panes need, given the room they share.
 *
 * A pane can be made narrow but never shut, so each side keeps at least
 * `least` — roughly one column. A window with no room for two of those has
 * nothing to give either side and is split evenly: halving what there is beats
 * handing one pane a column and the other whatever is left.
 */
export function clampSplit(fraction: number, room: number, least: number): number {
  if (!Number.isFinite(fraction) || room <= 0) {
    return EVEN;
  }
  const floor = Math.min(least, room / 2) / room;
  return Math.min(Math.max(fraction, floor), 1 - floor);
}

/**
 * The split a pointer at `x` is asking for, as a fraction of the shared room.
 *
 * The divider belongs to neither file and so belongs to neither pane's share:
 * the room is what is left of the split once it is taken out. The pointer holds
 * the middle of the divider rather than its leading edge, so the strip stays
 * under the finger that grabbed it for the whole drag.
 *
 * Nothing at all when the window has no room for two columns, rather than the
 * even split it would have to be drawn at. A drag in a window that narrow can
 * only move the divider nowhere, and answering `EVEN` would have the user
 * overwrite the split they dragged to earlier with one they cannot even see.
 */
export function splitFrom(
  x: number,
  bounds: { left: number; width: number },
  divider: number,
  least: number,
): number | undefined {
  const room = bounds.width - divider;
  if (room <= 0 || room <= 2 * least) {
    return undefined;
  }
  return clampSplit((x - bounds.left - divider / 2) / room, room, least);
}

/**
 * The split a comparison reopens at, given whatever was remembered for it.
 *
 * The host stores what the view last sent and reads it back on the next
 * comparison, so this is the one place that decides whether what came back is
 * usable. Anything that is not a fraction with both panes still open is no
 * memory at all, and an even split is what a comparison with no memory opens at.
 */
export function rememberedSplit(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value >= 1) {
    return EVEN;
  }
  return value;
}
