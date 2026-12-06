/**
 * The grid's height, held under the tallest box the browser will lay out.
 *
 * Chromium lays a page out in whole device pixels counted in a 32-bit integer
 * with six bits of fraction, so no box is taller than 2²⁵ of them — 2²⁴ CSS
 * pixels on a Retina display, which at 22 pixels a row is 762,600 rows. A body
 * sized past that is quietly cut short there, and every row after it is
 * unreachable: the scroller stops, and nothing says why.
 *
 * So a comparison taller than the ceiling is scrolled in two coordinates. The
 * scroller is given the ceiling and no more, and its offset is stretched onto
 * the rows' own pixels, top to top and bottom to bottom, so its full travel is
 * the full file. Rows are still drawn at their own pixel, less however far the
 * stretch has carried the rows past the scroller — which is why a drawn row has
 * to be moved again whenever the scroller does. Under the ceiling the two
 * coordinates are one and nothing moves: a file within ADR-0010's budget scrolls
 * exactly as it did.
 *
 * A stretched scroller moves the rows further than it moves itself, so a wheel
 * or a page key is applied in the rows' pixels by `main.ts` rather than left to
 * the browser, which would carry it past rows the user never saw — a fifth of
 * every page at 900,000 rows. `nudge` says which of them are.
 *
 * No DOM: `main.ts` reads the scroller and applies the answers.
 */

/** Chromium's largest layout size, in device pixels. */
const LAYOUT = 2 ** 25;
/**
 * Room left under it: the sticky header sits in the same box as the body, and
 * a box at the very edge of what can be laid out is not one to trust.
 */
const SPARE = 2 ** 20;

/** The tallest the body may be, in CSS pixels, at this device pixel ratio. */
export function tallest(devicePixelRatio: number): number {
  return Math.floor((LAYOUT - SPARE) / Math.max(devicePixelRatio, 1));
}

/**
 * How far a wheel or a key moves the rows, in their own pixels, when the scroll
 * is stretched; `undefined` where the browser's own scroll is left alone.
 *
 * Left alone: anything under the ceiling, where the two are the same; a wheel
 * counted in lines or pages rather than pixels; a pinch, which Chromium sends
 * as a wheel with the control key held and which is a zoom and not a scroll;
 * and every key but a page, whose error is a pixel or two a press.
 */
export function nudge(input: Nudge, stretch: number, viewport: number): number | undefined {
  if (stretch === 1) {
    return undefined;
  }
  if ("deltaY" in input) {
    return input.deltaMode === 0 && !input.ctrlKey ? input.deltaY : undefined;
  }
  if (input.metaKey || input.ctrlKey || input.altKey) {
    return undefined;
  }
  // Chromium's own page is seven-eighths of the viewport, so a page here is the
  // one the user would have had under the ceiling.
  const page = Math.floor(viewport * PAGE);
  if (input.key === "PageDown" || (input.key === " " && !input.shiftKey)) {
    return page;
  }
  if (input.key === "PageUp" || (input.key === " " && input.shiftKey)) {
    return -page;
  }
  return undefined;
}

/** The share of the viewport a page key moves, as Chromium pages. */
const PAGE = 0.875;

/** The parts of a wheel or a key press `nudge` reads. */
export type Nudge =
  | Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">
  | Pick<KeyboardEvent, "key" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey">;

export type Tall = {
  /** How tall the body is drawn, which is what the scroller travels over. */
  height: number;
  /** How many of the rows' pixels one of the scroller's stands for; 1 under the ceiling. */
  stretch: number;
  /** Where the viewport's top is in the rows' own pixels, for a scroller at `scrollTop`. */
  top(scrollTop: number): number;
  /**
   * The scroller offset that puts the viewport's top at `top` in the rows' pixels.
   *
   * Rounded down, because the browser rounds what it is given: the top read
   * back is then at or above the one asked for, never below it, so a row put on
   * screen is not left a pixel under its top edge.
   */
  scrollTop(top: number): number;
  /**
   * `top` held to where the viewport's top can be: between the first row and
   * the last screenful.
   */
  within(top: number): number;
};

/**
 * The scroll over `content` pixels of rows, in a viewport of `viewport`, with
 * the body no taller than `tallestBody`.
 */
export function tall(content: number, viewport: number, tallestBody: number): Tall {
  const within = (top: number) => Math.min(Math.max(top, 0), Math.max(content - viewport, 0));
  if (content <= tallestBody || tallestBody <= viewport) {
    return {
      height: content,
      stretch: 1,
      top: (at) => at,
      scrollTop: (top) => top,
      within,
    };
  }
  const travel = tallestBody - viewport;
  const stretch = (content - viewport) / travel;
  return {
    height: tallestBody,
    stretch,
    top: (at) => Math.min(Math.max(at, 0), travel) * stretch,
    // The last screenful is the end of the travel outright: dividing it by the
    // stretch can come back a hair under `travel`, which the floor would make a
    // whole scroller pixel short of the bottom.
    scrollTop: (top) =>
      top >= content - viewport ? travel : Math.floor(Math.min(Math.max(top / stretch, 0), travel)),
    within,
  };
}
