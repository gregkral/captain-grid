/**
 * How tall an [[output viewer]] opens: its rows, up to `ROWS` of them, and the
 * viewer's chrome around them (`CHROME`). Never so short that a column's menu
 * or the filter's help card has no room to open in, and the user can drag it
 * taller from its corner.
 *
 * Worked out before anything is drawn, from the row count the output carries,
 * so the notebook lays out once rather than jumping when the grid arrives.
 */

/** One row: the grid's `ROW`. */
const ROW = 22;
/**
 * All of an output's height but its rows: the bar, the path row, the header,
 * the foot, a sideways scrollbar, and what the notebook takes around the page.
 * The filter box is in the bar (ADR-0092). Measured in a notebook
 * (`e2e/notebook.spec.ts`).
 */
const CHROME = 185;
/** The most rows an output opens showing; more are a scroll away. */
const ROWS = 12;
/** The least an output opens at. */
const LEAST = 220;

export function frameHeight(rows: number): number {
  const shown = Number.isFinite(rows) ? Math.min(Math.max(Math.floor(rows), 0), ROWS) : 0;
  return Math.max(CHROME + shown * ROW, LEAST);
}
