/**
 * The Captain Grid mark: a table that wears a captain's cap. The table is the
 * file; the cap is the captain. The cap's peak hangs over the table's top row.
 *
 * The table and the cap fill the square, so that the mark reads at 16px in an
 * editor tab: at that size a mark is known by its mass and its two colours, not
 * by detail.
 *
 * One drawing on a 16-unit square, in the same two colours in every place and
 * theme. `scripts/logo.ts` writes the extension icon and the editor tab's icon
 * from it, so neither can drift from the other.
 *
 * Each shape is a polygon or a band: the curves are cut into short lines here,
 * so that the SVG and the PNG, which `scripts/logo.ts` draws without a browser,
 * draw the same points.
 */

export type Point = readonly [number, number];

/** The table. Mid-tone, so it reads on a light page and a dark one. */
export const LOGO_BODY = "#2f80ed";
/** The cap. */
export const LOGO_ACCENT = "#f2a900";

/** The gap between the cap and the table, measured from the cap's edge. */
export const CAP_GAP = 0.8;

/** The lines between the table's columns: where each starts on the x axis. */
export const COLUMN_LINES = [5.1, 10.1] as const;
/** The line between the table's two rows: where it starts on the y axis. */
export const ROW_LINE = 11;
/** How wide a line between cells is. */
export const GRID_LINE = 0.9;

const STEPS = 16;

/** A quadratic curve from `from` to `to`, as points after `from`. */
function curve(from: Point, control: Point, to: Point): Point[] {
  return Array.from({ length: STEPS }, (_, i) => {
    const t = (i + 1) / STEPS;
    const u = 1 - t;
    return [
      u * u * from[0] + 2 * u * t * control[0] + t * t * to[0],
      u * u * from[1] + 2 * u * t * control[1] + t * t * to[1],
    ] as const;
  });
}

/** A quarter circle about `centre`, from `start` radians, as points. */
function corner(centre: Point, radius: number, start: number): Point[] {
  return Array.from({ length: STEPS / 2 + 1 }, (_, i) => {
    const angle = start + (i / (STEPS / 2)) * (Math.PI / 2);
    return [centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle)] as const;
  });
}

/** A rectangle with round corners, clockwise from the top left. */
function roundRect(
  left: number,
  top: number,
  right: number,
  bottom: number,
  radius: number,
): Point[] {
  return [
    ...corner([left + radius, top + radius], radius, Math.PI),
    ...corner([right - radius, top + radius], radius, -Math.PI / 2),
    ...corner([right - radius, bottom - radius], radius, 0),
    ...corner([left + radius, bottom - radius], radius, Math.PI / 2),
  ];
}

/** The table, under the cap. */
export const LOGO_TABLE: readonly Point[] = roundRect(0.4, 6.8, 15.6, 15.6, 2.2);

/** The cap's crown: wide and curved at the top, narrow at the band. */
export const LOGO_CROWN: readonly Point[] = [
  [0.5, 2.9],
  ...curve([0.5, 2.9], [8, -0.5], [15.5, 2.9]),
  [12.9, 5.6],
  [3.1, 5.6],
];

/** The cap's peak, over the table's top row. The last curve stops short of its end, which is the first point. */
export const LOGO_PEAK: readonly Point[] = [
  [3.1, 6.3],
  [12.9, 6.3],
  ...curve([12.9, 6.3], [12.3, 9], [8, 9]),
  ...curve([8, 9], [3.7, 9], [3.1, 6.3]).slice(0, -1),
];

/** True where a point falls on a line between the table's cells. */
export const onGridLine = (x: number, y: number): boolean =>
  COLUMN_LINES.some((from) => x >= from && x < from + GRID_LINE) ||
  (y >= ROW_LINE && y < ROW_LINE + GRID_LINE);

const path = (points: readonly Point[]): string =>
  "M" + points.map(([x, y]) => `${+x.toFixed(3)} ${+y.toFixed(3)}`).join("L") + "Z";

/** The mark as a whole SVG file. */
export function logoFile(): string {
  const cap = path(LOGO_CROWN) + path(LOGO_PEAK);
  const lines =
    COLUMN_LINES.map((at) => `<rect x="${at}" width="${GRID_LINE}" height="16" fill="#000"/>`).join(
      "",
    ) + `<rect y="${ROW_LINE}" width="16" height="${GRID_LINE}" fill="#000"/>`;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16">' +
    `<mask id="cells"><rect width="16" height="16" fill="#fff"/>${lines}<path d="${cap}" fill="#000" stroke="#000" stroke-width="${2 * CAP_GAP}" stroke-linejoin="round"/></mask>` +
    `<path d="${path(LOGO_TABLE)}" fill="${LOGO_BODY}" mask="url(#cells)"/>` +
    `<path d="${cap}" fill="${LOGO_ACCENT}"/>` +
    "</svg>\n"
  );
}
