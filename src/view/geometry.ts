/**
 * Where each column sits across a pane, now that columns are not all one width.
 *
 * A [[column width]] is the user's: they drag a column's header edge and that
 * column takes the width they drag it to, and the columns beside it do not
 * move. A width belongs to the comparison and not to one [[pane]], for the
 * reasons a [[pinned column]] does — columns align by ordinal position
 * (ADR-0005) and the two panes share one [[sideways offset]] (ADR-0021), so a
 * width set on one side only would leave the same offset showing different
 * columns on the two. There is one geometry here and both panes draw it.
 *
 * This is the one thing in the view that changes shape. A column's left edge
 * was `index * COLUMN` and is now a running sum, and everything that measured
 * the layout by multiplying — each rail's travel, the sideways reveal, the
 * pinned run's bound — reads it from here instead.
 *
 * A column the user has not sized opens at the width its content needs
 * (ADR-0029): the widest of its header and its longest values, which the engine
 * found over every row of both files and the view measured in the grid's font.
 * The measuring needs the DOM and is `main.ts`'s; what is done with the pixels
 * afterwards — the padding, the header, the clamps, and a dragged width
 * outranking the fit — is here.
 *
 * Nothing reaches the [[engine]]: a width is a [[lens]], and all of it is these
 * pure functions of the column keys, the fitted widths and the widths the user
 * dragged to. No DOM, so the sums are testable the way `split.ts` and `rows.ts`
 * are.
 */

/**
 * The width a column is drawn at when nothing has fitted it. `--column` in
 * `style.css`.
 *
 * Also the "one column of grid" that the ceiling, the pinned run and the
 * [[pane divider]] each leave room for, which is a measure of room rather than
 * of any one column.
 */
export const COLUMN = 148;

/**
 * The narrowest a column may be dragged: an ellipsis and the edge to grab it by.
 *
 * Well under `COLUMN`, because narrowing is half of what a width is for — a
 * `flag` column spending 148 pixels on `Y` is the room the user is recovering.
 * Not zero, because a column dragged shut has no edge left to drag it open by.
 */
export const NARROWEST = 40;

/**
 * The widths the user has set, by column key.
 *
 * By key rather than by position, so a column that moves — to the front of the
 * pinned run, or elsewhere in a re-read — still finds its width. A column
 * absent here is at its fitted width: untouched is not stored, so returning a
 * column to its fit is forgetting it. The fitted widths are the same shape and
 * are never stored at all.
 */
export type Widths = Readonly<Record<string, number>>;

/**
 * What a cell spends on anything but its text: its padding, and its borders.
 *
 * Taken from the cell as the grid draws it rather than written down here,
 * because a rule down a column's edge is a stylesheet's business and a fit that
 * knew only about padding was a pixel short of every longest value — which a
 * cell that ellipsises does not show as a pixel, but as the word it drops to
 * make room for the `…`.
 */
export function around(cell: Edges): number {
  return (
    parseFloat(cell.paddingLeft) +
    parseFloat(cell.paddingRight) +
    parseFloat(cell.borderLeftWidth) +
    parseFloat(cell.borderRightWidth)
  );
}

/** As much of a cell's computed style as `around` reads. */
export type Edges = {
  paddingLeft: string;
  paddingRight: string;
  borderLeftWidth: string;
  borderRightWidth: string;
};

/**
 * The width a column opens at, from what its content measured in pixels.
 *
 * `header` is the column's header as drawn — name, count, controls and its own
 * padding — and `values` are its longest values measured as bare text, so the
 * room `around` a value cell goes on those and not on the header. A value with
 * more characters is not always wider (`WWW` against `iiiii`), which is why
 * there are several and the widest in pixels wins. A column with no values is
 * as wide as its header.
 *
 * Held between `NARROWEST` and `most`, which is the same pair of clamps a drag
 * is held between, and rounded up so a value measured at a fraction of a pixel
 * is not ellipsised by that fraction.
 */
export function fitted(
  header: number,
  values: readonly number[],
  room: number,
  most: number,
): number {
  const widest = Math.max(header, ...values.map((value) => value + room));
  return Math.max(Math.min(Math.ceil(widest), most), NARROWEST);
}

/**
 * The widths the columns are drawn at: fitted, except where the user dragged,
 * and never narrower than the column's floor.
 *
 * A width the user set is their answer, and a measurement never undoes it
 * (ADR-0029). A column in neither is at `COLUMN`.
 *
 * `floors` are what each header's second row needs to be seen whole — the
 * type, the counts, the key, skip, pin and sort in force and the ⋮ beside
 * them — measured whenever the
 * header is drawn again. They outrank both the fit, which was measured before
 * a pin or a role was put on, and a dragged width: a role in force that cannot
 * be seen, or a ⋮ cut off, is a column the user cannot change back.
 */
export function sized(fits: Widths, widths: Widths, floors: Widths = {}, most?: number): Widths {
  const drawn: Record<string, number> = { ...fits, ...widths };
  for (const [key, floor] of Object.entries(floors)) {
    drawn[key] = Math.max(widthOf(drawn, key), floor);
  }
  if (most !== undefined) {
    for (const key of Object.keys(drawn)) {
      const floor = floors[key] ?? NARROWEST;
      drawn[key] = Math.min(drawn[key]!, Math.max(most, floor));
    }
  }
  return drawn;
}

/** The width a column is drawn at: the one it was sized to, or the default. */
export function widthOf(widths: Widths, key: string): number {
  return widths[key] ?? COLUMN;
}

/** A run of columns laid out: each one's width and left edge, and the whole. */
export type Geometry = {
  widths: number[];
  /** Each column's left edge, from the start of its run. */
  lefts: number[];
  /** The run's width, which is where the last column ends. */
  total: number;
};

/** A run of columns laid out end to end, each at its own width. */
export function geometry(columns: ReadonlyArray<{ key: string }>, widths: Widths): Geometry {
  const laid: Geometry = { widths: [], lefts: [], total: 0 };
  for (const column of columns) {
    const width = widthOf(widths, column.key);
    laid.widths.push(width);
    laid.lefts.push(laid.total);
    laid.total += width;
  }
  return laid;
}

/**
 * The widest a column may be, in a pane of `pane` pixels.
 *
 * Roughly one column of scrolling grid is left beside it, so one column cannot
 * take the whole comparison — the floor the [[pane divider]] and the pinned
 * run already keep (ADR-0008), for the same reason. `beside` is the rest of the
 * pinned run, which is drawn whatever the pane's width: nothing for a column
 * that scrolls, whose clipping box is the pane less that whole run.
 */
export function ceiling(pane: number, beside: number): number {
  return pane - beside - COLUMN;
}

/**
 * The widest a column may be fitted, in a pane of `pane` pixels.
 *
 * A column that scrolls has the drag's ceiling. A [[pinned column]] shares it
 * with the rest of the pinned run, because every pinned column is fitted at once
 * and none of them knows yet how wide the others will be. Split evenly, the
 * run as a whole still leaves the column of grid the pane must keep (ADR-0008).
 */
export function fitCeiling(pane: number, pinned: boolean, pins: number, viewer = false): number {
  if (viewer) {
    return viewerCeiling(pane);
  }
  const most = ceiling(pane, 0);
  return pinned ? Math.floor(most / Math.max(pins, 1)) : most;
}

/** Half the grid room, the widest a viewer's one pane gives any one column. */
export function viewerCeiling(pane: number): number {
  return Math.floor(pane / 2);
}

/**
 * The width a drag is asking for: where it started, moved by the pointer.
 *
 * Relative to where the edge was grabbed rather than to where the column
 * starts, so the edge stays under the pointer from the first pixel instead of
 * jumping to it. Held between the floor and `most`, and at the floor when a
 * pane is too narrow to offer anything above it. The floor is `NARROWEST`, or
 * `least` where the column's roles need more (see `sized`).
 */
export function dragged(
  start: number,
  from: number,
  to: number,
  most: number,
  least: number = NARROWEST,
): number {
  return Math.max(Math.min(start + to - from, most), least, NARROWEST);
}

/** The widths with one column set. */
export function withWidth(widths: Widths, key: string, width: number): Widths {
  return { ...widths, [key]: width };
}

/** The widths with one column's forgotten, which puts it back at its fitted width. */
export function withoutWidth(widths: Widths, key: string): Widths {
  const { [key]: _gone, ...rest } = widths;
  return rest;
}

/**
 * The widths a new layout keeps: those of the columns it still has.
 *
 * A re-read can answer with a different set of columns (ADR-0024), and a width
 * held for a column that has gone would come back to a different column that
 * happened to take its key.
 */
export function keptWidths(columns: ReadonlyArray<{ key: string }>, widths: Widths): Widths {
  return Object.fromEntries(
    columns.flatMap((column) =>
      widths[column.key] === undefined ? [] : [[column.key, widths[column.key]]],
    ),
  );
}

/**
 * The widths a comparison reopens with, given whatever the host remembered.
 *
 * The one place that decides whether what came back is usable, as
 * `rememberedSplit` is for the divider. A width that is not a positive number
 * is no memory of that column at all; one under the floor is held at it.
 */
export function rememberedWidths(value: unknown): Widths {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, width]) =>
      typeof width === "number" && Number.isFinite(width) && width > 0
        ? [[key, Math.max(width, NARROWEST)]]
        : [],
    ),
  );
}
