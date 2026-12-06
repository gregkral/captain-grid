/**
 * What a screen reader is told about the grid, which draws only a [[window]] of
 * its rows and so cannot let the browser count them.
 *
 * Each pane is its own grid: the two files are two tables with their own
 * columns, and column N facing column N is a thing the layout does, not a
 * column the two share. The header is the grid's first row and every row the
 * grid scrolls through is counted after it, so a row's index is its place in
 * the whole and not in what happens to be drawn. Columns are not windowed:
 * every one is drawn in every row, so a cell's place in its row is its
 * column's. The first column is each row's header — its number, and in a
 * comparison its status too — and the file's columns follow it.
 *
 * ARIA counts from one; everything here takes the grid's own counts, from
 * nought, and gives back ARIA's.
 */
import { numeral } from "./numeral.ts";
import type { Grid, PaneSide } from "./grid.ts";
import type { RowStatus } from "./messages.ts";
import { counted, type FootFile } from "./viewer.ts";

/** The header row's `aria-rowindex`: the first. */
export const HEADER_ROW = 1;

/** The `aria-rowindex` of the grid's row `row`, which comes after the header. */
export function rowIndex(row: number): number {
  return HEADER_ROW + 1 + row;
}

/** The `aria-rowcount` of a grid scrolling through `height` rows: those and the header. */
export function rowCount(height: number): number {
  return height + 1;
}

/** The row header's column: the first. */
const HEADER_COLUMN = 1;

/** The `aria-colcount` of a pane drawing `columns` columns: those and the row header. */
export function colCount(columns: number): number {
  return columns + HEADER_COLUMN;
}

/**
 * What a row's header says: its number in the pane's own file where the grid
 * numbers its rows, or is a lone pane, and the file has the row — `inFile` is null on the side an
 * [[orphan row]] is missing from — and its status where there are two files
 * for it to have one against, unchanged included, so every row answers the
 * same question. Drawn as the [[row mark]], which a screen reader moving
 * along a row never reaches.
 */
export function rowHeader(drawn: Grid, status: RowStatus | null, inFile: number | null): string {
  const said = [
    saysNumber(drawn) && inFile !== null ? numeral(inFile) : null,
    drawn.panes.length === 2 ? (status ?? "unchanged") : null,
  ];
  return said.filter((part) => part !== null).join(", ");
}

/**
 * What heads the row headers' column: what they say, in the same order. The
 * header row has a cell over every column the rows do, or a reader pairing a
 * cell with its header by place would name every cell for the column after.
 */
export function rowHeading(drawn: Grid): string {
  const said = [saysNumber(drawn) ? "Row" : null, drawn.panes.length === 2 ? "Status" : null];
  return said.filter((part) => part !== null).join(", ");
}

/**
 * Whether a row's header says its number: where the grid numbers its rows, and
 * in one pane even where `captainGrid.rowNumbers` has taken the column away, since
 * a lone pane has no status to say and its header would otherwise say nothing.
 */
function saysNumber(drawn: Grid): boolean {
  return drawn.numbered || drawn.panes.length === 1;
}

/**
 * What a pane's grid is called: its side where there are two, its file's name,
 * the `sheet` its path row names, if any, and the file's whole shape — the
 * rows and columns the file has, which the grid's own counts cannot say once a
 * lens has collapsed some of them.
 */
export function gridLabel(
  drawn: Grid,
  side: PaneSide,
  file: FootFile | undefined,
  rows: number,
  columns: number,
  sheet?: string,
): string {
  const named = [
    drawn.panes.length === 2 ? (side === "left" ? "Left" : "Right") : null,
    file ? (file.path.split(/[\\/]/).pop() ?? file.path) : null,
  ].filter((part) => part !== null);
  const shape = `${counted(rows, "row")}, ${counted(columns, "column")}`;
  const onSheet = sheet === undefined ? "" : `sheet ${sheet}, `;
  if (named.length === 0) {
    return `${onSheet}${shape}`;
  }
  return `${named.join(": ")}, ${onSheet}${shape}`;
}

/**
 * What a screen reader is told after a step to a [[filter match]] (ADR-0113):
 * the row its pane numbers it by, and in a comparison that pane's `side`, the
 * column, and the cell's text. No place among the matches: the chevrons count
 * none.
 */
export function matchSaid(
  row: number | null,
  side: PaneSide | undefined,
  column: string,
  text: string,
): string {
  const numbered = row === null ? [] : [`Row ${numeral(row)}${side ? ` ${side}` : ""}`];
  return [...numbered, column, text].join(", ");
}

/**
 * What a screen reader is told after a step of the [[difference cursor]]: which
 * difference of how many, its status, the row each file numbers it by, and the
 * columns that differ. The arrows show no place of their own (ADR-0069), so
 * this is where a user who cannot see the grid hears it.
 */
export function differenceSaid(
  index: number,
  of: number,
  status: RowStatus,
  inFile: Record<PaneSide, number | null>,
  columns: readonly string[],
): string {
  const { left, right } = inFile;
  const rows =
    left !== null && left === right
      ? [`row ${numeral(left)}`]
      : [
          left === null ? null : `row ${numeral(left)} left`,
          right === null ? null : `row ${numeral(right)} right`,
        ];
  const more = columns.length - 1;
  const named = more > 0 ? `${columns[0]} and ${counted(more, "more column")}` : columns[0];
  const said = [`Difference ${numeral(index)} of ${numeral(of)}`, status, ...rows, named];
  return said.filter((part) => part !== null && part !== undefined).join(", ");
}
