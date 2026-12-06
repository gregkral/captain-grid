/**
 * Which of a workbook's [[sheet tabs]] the foot shows, and which of its arrows.
 *
 * The strip is drawn as a spreadsheet draws its own: a run of whole tabs from
 * the one it is scrolled to, between a chevron at either end. While the tabs do
 * not all fit, both chevrons are there, each at a fixed end of the strip, and
 * each disabled while there are no tabs past its end, so a click on an arrow
 * leaves it under the pointer. The DOM measures each tab and the room the foot
 * leaves after the file's size; these choose from what it measured, with no DOM.
 */

/** What the strip draws: tabs `first` up to but not including `end`, and its arrows. */
export type Strip = {
  first: number;
  end: number;
  /** Whether both arrows are drawn: the tabs do not all fit. */
  arrows: boolean;
  /** Whether the arrow before the tabs is enabled: there are tabs before `first`. */
  before: boolean;
  /** Whether the arrow after the tabs is enabled: there are tabs from `end` on. */
  after: boolean;
  /** Whether the one tab shown is narrower than it measures, there being no room for it whole. */
  squeezed: boolean;
};

/**
 * The strip of tabs `widths` wide in `room`, scrolled to `first`, each arrow
 * `arrow` wide.
 *
 * Tabs that all fit are all shown, from the first, with no arrows. A
 * workbook's one tab has no arrows too, and is squeezed where it does not fit.
 * Otherwise both arrows take their room, the same at each place. The strip
 * starts at `first`, but not before the first tab and not after the last place
 * it can scroll to: the first tab from which the rest fit between the arrows.
 * It shows as many whole tabs as fit between the arrows. Where not one whole
 * tab fits, the one at `first` is shown squeezed, so the strip always shows a
 * tab.
 */
export function strip(
  widths: readonly number[],
  arrow: number,
  room: number,
  first: number,
): Strip {
  const count = widths.length;
  if (count === 0) {
    return { first: 0, end: 0, arrows: false, before: false, after: false, squeezed: false };
  }
  if (sum(widths, 0, count) <= room || count === 1) {
    return {
      first: 0,
      end: count,
      arrows: false,
      before: false,
      after: false,
      squeezed: count === 1 && widths[0]! > room,
    };
  }
  const between = room - 2 * arrow;
  const start = Math.max(0, Math.min(first, lastFirst(widths, between)));
  let left = between;
  let end = start;
  while (end < count && widths[end]! <= left) {
    left -= widths[end]!;
    end += 1;
  }
  const squeezed = end === start;
  if (squeezed) {
    end = start + 1;
  }
  return { first: start, end, arrows: true, before: start > 0, after: end < count, squeezed };
}

/**
 * Where the strip is scrolled to so that `sheet` is in view, moving it from
 * `first` as little as it can: not at all where the sheet is already shown, to
 * the sheet itself where it is before the strip's start, and to the nearest
 * place that shows it where it is past the strip's end.
 */
export function scrolledTo(
  widths: readonly number[],
  arrow: number,
  room: number,
  first: number,
  sheet: number,
): number {
  const now = strip(widths, arrow, room, first);
  if (sheet < now.first) {
    return strip(widths, arrow, room, sheet).first;
  }
  let at = now.first;
  while (sheet >= strip(widths, arrow, room, at).end) {
    at += 1;
  }
  return strip(widths, arrow, room, at).first;
}

/** The furthest the strip scrolls: the first tab from which the rest fit in `between`, or else the last. */
function lastFirst(widths: readonly number[], between: number): number {
  let at = widths.length - 1;
  while (at > 0 && sum(widths, at - 1, widths.length) <= between) {
    at -= 1;
  }
  return at;
}

/** The widths of tabs `from` up to but not including `to`, side by side. */
function sum(widths: readonly number[], from: number, to: number): number {
  let total = 0;
  for (let at = from; at < to; at += 1) {
    total += widths[at]!;
  }
  return total;
}

/**
 * The tab a key moves the focus to along a strip of `count` from `at`, as an
 * ARIA tab list answers it: the arrows a tab, stopping at either end; Home and
 * End to the first and the last. Nothing for any other key.
 */
export function tabKey(key: string, at: number, count: number): number | undefined {
  switch (key) {
    case "ArrowLeft":
      return Math.max(at - 1, 0);
    case "ArrowRight":
      return Math.min(at + 1, count - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return undefined;
  }
}
