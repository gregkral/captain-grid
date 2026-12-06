/**
 * The [[grid selection]]: the rows and columns the user has clicked out of the
 * grid, or the cells.
 *
 * A spreadsheet's rules, after Data Wrangler's (ADR-0039). A click on a header
 * selects that column, a click on a row's number selects that row, and a click
 * on a cell selects that cell alone and rings it; each starts over, so a cell
 * clicked is how a selection goes away. Cmd-click (Ctrl off a Mac) on a header
 * or a row's number adds to what is selected, or takes back out what already
 * was — and it does so for rows and columns together, where Data Wrangler keeps
 * them apart, so two columns and three rows can be selected at once. Shift-click
 * selects everything between the header or row number clicked and the last one
 * clicked without Shift, starting over or, with Cmd too, adding to what is
 * selected. Shift-click on a cell selects the block of cells between it and the
 * last cell clicked without Shift, in the same pane. Cmd on a cell makes no
 * difference, so one block at most is selected, and cells are never selected
 * together with rows or columns. Each kind draws its ranges from a cell, a row
 * or a column of its own kind only.
 *
 * The keyboard works as Excel's does, from the active cell: the cell clicked,
 * or the one a block was started from, which is the one ringed. An arrow
 * selects the cell beside it, as a click there would, and Shift with an arrow
 * moves a block's far corner, or a range of rows' or columns' far end, as a
 * Shift-click there would. Which cell or row is beside another is the grid's
 * to say, so the moves are clicks the page makes; what is here is where each
 * move starts.
 * Shift+Space and Ctrl+Space select the rows and the columns of the cells
 * selected, and keep the active cell, so the arrows carry on from it.
 *
 * A column is held by its key, which both panes share. A row is held by where
 * it stands in an order, and the rows are held as spans of that order rather
 * than as rows, because the grid only ever has a [[window]] of the rows between
 * a range's two ends — and a Shift-click from the first row of a million-row
 * file to its last has to cost what a click costs. A span made while nothing is
 * sorted is of alignment indices, which is the order the grid then draws in
 * whatever the [[lens]], and is the row's identity whatever the sort, so it
 * holds under any sort. A span made under a sort is of that sort's order, and
 * holds only while that sort does. A row clicked on its own is a span of one
 * alignment index, and so holds under every sort. The cells are held as a
 * block, a span of rows by the columns in it, in one pane, held as a range of
 * rows is; a cell clicked on its own is a block of one. Nothing here reaches
 * the engine.
 */
import type { PaneSide } from "./grid.ts";
import { modifiersHeld } from "./keys.ts";
import type { Modifiers } from "./keys.ts";

/** The order of a grid while nothing is sorted: the alignment's own. */
export const UNSORTED = "";

/**
 * Where a row stands: its alignment index, and its place in the order the
 * current sort gives, which is its alignment index while nothing is sorted.
 */
export type RowAt = { alignment: number; sorted: number };

/** A cell: the row it stands on (`RowAt`), and its column's key. */
export type CellAt = { at: RowAt; column: string };

/**
 * The rows from `from` to `to`, both included, in `order`: alignment indices
 * when it is `UNSORTED`, and places in that sort's order otherwise.
 */
export type RowSpan = { order: string; from: number; to: number };

/**
 * The cells selected: the rows of `rows` by `columns`, in the pane `side`,
 * ringed at `start` — the cell the block was started from, where it stood and
 * the order it was clicked in, which a Shift-click on a cell draws the block from.
 */
export type CellBlock = {
  side: PaneSide;
  rows: RowSpan;
  columns: readonly string[];
  start: { at: RowAt; column: string; order: string };
  /** The corner across from `start`, which Shift with an arrow moves. */
  end: CellAt;
};

/** The cell the keyboard moves from, which is ringed: Excel's active cell. */
export type ActiveCell = { at: RowAt; column: string; side: PaneSide };

/** The keys a click was made with: Cmd (Ctrl off a Mac) adds, Shift extends. */
export type Click = { adding: boolean; extending: boolean };

/** A click with neither key held: it starts over. */
export const PLAIN: Click = { adding: false, extending: false };

export type GridSelection = {
  readonly rows: readonly RowSpan[];
  readonly columns: ReadonlySet<string>;
  /** Never held together with rows or columns. */
  readonly cells: CellBlock | undefined;
  /** The row a Shift-click draws its range from, and the order it was clicked in. */
  readonly rowStart: { at: RowAt; order: string } | undefined;
  /** The column a Shift-click draws its range from. */
  readonly columnStart: string | undefined;
  /**
   * The column a range of columns ends at, across from `columnStart`, which
   * Shift with an arrow moves.
   */
  readonly columnEnd: string | undefined;
  /** The row a range of rows ends at, across from `rowStart`, which Shift with an arrow moves. */
  readonly rowEnd: RowAt | undefined;
  /** The ringed cell the keys move from; only ever held beside a selection it is in or made. */
  readonly active: ActiveCell | undefined;
};

/** Nothing selected: how every grid opens. */
export const NOTHING: GridSelection = {
  rows: [],
  columns: new Set(),
  cells: undefined,
  rowStart: undefined,
  columnStart: undefined,
  columnEnd: undefined,
  rowEnd: undefined,
  active: undefined,
};

/**
 * A column's header clicked: that column alone; with Cmd the column put in or
 * taken out beside the rows and columns selected; with Shift every column of
 * `layout` — the columns in the order they are drawn — between it and the last
 * header clicked without Shift.
 */
export function clickHeader(
  selected: GridSelection,
  column: string,
  click: Click,
  layout: readonly string[],
): GridSelection {
  const from = selected.columnStart === undefined ? -1 : layout.indexOf(selected.columnStart);
  const to = layout.indexOf(column);
  if (click.extending && from >= 0 && to >= 0) {
    const range = layout.slice(Math.min(from, to), Math.max(from, to) + 1);
    if (click.adding) {
      return {
        ...selected,
        columns: new Set([...selected.columns, ...range]),
        cells: undefined,
        columnEnd: column,
        active: undefined,
      };
    }
    return {
      ...NOTHING,
      columns: new Set(range),
      columnStart: selected.columnStart,
      columnEnd: column,
    };
  }
  if (!click.adding) {
    return {
      ...NOTHING,
      columns: new Set([column]),
      columnStart: column,
      columnEnd: column,
    };
  }
  const columns = new Set(selected.columns);
  if (!columns.delete(column)) {
    columns.add(column);
  }
  return {
    ...selected,
    columns,
    cells: undefined,
    columnStart: column,
    columnEnd: column,
    active: undefined,
  };
}

/**
 * A row's number clicked, while the grid is in `order`: that row alone; with
 * Cmd the row put in or taken out beside the rows and columns selected; with
 * Shift every row between it and the last row clicked without Shift — which may
 * be a row a Cmd-click has just taken out, as it is in Finder. A range needs
 * that row's place in the order in force, so one clicked under another sort
 * draws none, and the click is taken as if Shift were not held.
 */
export function clickRow(
  selected: GridSelection,
  at: RowAt,
  click: Click,
  order: string,
): GridSelection {
  const start = selected.rowStart;
  if (click.extending && start && start.order === order) {
    const range = spanBetween(start.at, at, order);
    if (click.adding) {
      return {
        ...selected,
        rows: [...selected.rows, range],
        cells: undefined,
        rowEnd: at,
        active: undefined,
      };
    }
    return { ...NOTHING, rows: [range], rowStart: start, rowEnd: at };
  }
  const one = only(at);
  const rowStart = { at, order };
  if (!click.adding) {
    return { ...NOTHING, rows: [one], rowStart, rowEnd: at };
  }
  const rows = pickedRow(selected, at, order)
    ? selected.rows.flatMap((span) => without(span, at, order))
    : [...selected.rows, one];
  return {
    ...selected,
    rows,
    cells: undefined,
    rowStart,
    rowEnd: at,
    active: undefined,
  };
}

/**
 * A cell clicked in the pane `side`, while the grid is in `order`: that cell
 * alone, ringed, and no row or column — nor where a range of either would
 * start. With Shift, the block with it and the last cell clicked without Shift
 * at opposite corners: the rows between them in `order`, by the columns of
 * `layout` — the columns in the order they are drawn — between them, ringed
 * still at that first cell. A block is drawn in one pane, from a column still
 * drawn, and in the order its first cell was clicked in — or in the
 * alignment's, which places every row whatever the sort it was clicked under —
 * so a Shift-click without such a cell to start from is taken as if Shift were
 * not held. Cmd held makes no difference, so only one
 * block of cells is ever selected.
 */
export function clickCell(
  selected: GridSelection,
  at: RowAt,
  column: string,
  side: PaneSide,
  click: Click,
  layout: readonly string[],
  order: string,
): GridSelection {
  const start = selected.cells?.start;
  const from = start === undefined ? -1 : layout.indexOf(start.column);
  const to = layout.indexOf(column);
  if (
    click.extending &&
    start &&
    selected.cells?.side === side &&
    (start.order === order || order === UNSORTED) &&
    from >= 0 &&
    to >= 0
  ) {
    const columns = layout.slice(Math.min(from, to), Math.max(from, to) + 1);
    const rows = spanBetween(start.at, at, order);
    return {
      ...NOTHING,
      cells: { side, rows, columns, start, end: { at, column } },
      active: { at: start.at, column: start.column, side },
    };
  }
  const one = {
    side,
    rows: only(at),
    columns: [column],
    start: { at, column, order },
  };
  return {
    ...NOTHING,
    cells: { ...one, end: { at, column } },
    active: { at, column, side },
  };
}

/** What a right-click is on: a cell, a row's number or a header. */
export type Pointed =
  | { kind: "cell"; at: RowAt; column: string; side: PaneSide }
  | { kind: "row"; at: RowAt }
  | { kind: "header"; column: string };

/**
 * A right-click, before the context menu opens (ADR-0068): as Excel does, a
 * right-click inside the selection keeps it, and one outside selects what it is
 * on, as a plain click does. A cell is inside when its row, its column or the
 * cell is selected; a row's number when its row is; a header when its column is.
 */
export function clickRight(
  selected: GridSelection,
  pointed: Pointed,
  layout: readonly string[],
  order: string,
): GridSelection {
  if (pointed.kind === "header") {
    return pickedColumn(selected, pointed.column)
      ? selected
      : clickHeader(selected, pointed.column, PLAIN, layout);
  }
  if (pickedRow(selected, pointed.at, order)) {
    return selected;
  }
  if (pointed.kind === "row") {
    return clickRow(selected, pointed.at, PLAIN, order);
  }
  const { at, column, side } = pointed;
  return pickedColumn(selected, column) || pickedCell(selected, at, column, side, order)
    ? selected
    : clickCell(selected, at, column, side, PLAIN, layout, order);
}

/** Where a move of the keyboard's starts: a cell, or the far end of a range of rows or columns. */
export type Moving =
  | ({ kind: "cell" } & ActiveCell)
  | { kind: "rows"; at: RowAt }
  | { kind: "columns"; column: string };

/**
 * Where an arrow moves from, an arrow `along` the rows (Up and Down) or the
 * columns (Left and Right): the active cell, or with Shift the far corner of
 * the block of cells selected, or the far end of the range of rows or of
 * columns selected — the one the arrow goes along, where both are. An arrow
 * across the only range there is has that range to move, and grows nothing,
 * as in Excel. Nothing when there is nothing to move, as after a click on a
 * header without Shift.
 */
export function movingFrom(
  selected: GridSelection,
  extending: boolean,
  along: "rows" | "columns",
): Moving | undefined {
  const { cells, active } = selected;
  if (extending && cells) {
    return {
      kind: "cell",
      at: cells.end.at,
      column: cells.end.column,
      side: cells.side,
    };
  }
  const rowEnd = selected.rows.length > 0 ? selected.rowEnd : undefined;
  const columnEnd = selected.columns.size > 0 ? selected.columnEnd : undefined;
  if (extending && columnEnd !== undefined && (along === "columns" || rowEnd === undefined)) {
    return { kind: "columns", column: columnEnd };
  }
  if (extending && rowEnd !== undefined) {
    return { kind: "rows", at: rowEnd };
  }
  return active && { kind: "cell", ...active };
}

/**
 * The selection as a pane's grid on `side` takes the focus from the keyboard,
 * so an arrow has a cell to move from. As it is while its active cell is in
 * that pane and drawn (`here`). The same row and column on this side while it
 * is in the other pane and this pane draws that cell, so Tab between the panes
 * reads the old value and then the new. Else a plain click on `first`, the
 * first cell the user sees in that pane. Rows or columns selected with no
 * active cell stay: Shift with an arrow already moves them.
 */
export function enterGrid(
  selected: GridSelection,
  side: PaneSide,
  here: boolean,
  first: CellAt | undefined,
  layout: readonly string[],
  order: string,
): GridSelection {
  const { active } = selected;
  if (active && here) {
    return active.side === side
      ? selected
      : clickCell(NOTHING, active.at, active.column, side, PLAIN, layout, order);
  }
  if (!first || (!active && !nothingSelected(selected))) {
    return selected;
  }
  return clickCell(NOTHING, first.at, first.column, side, PLAIN, layout, order);
}

/**
 * The selection as the grid on `side` takes the focus when the tab opens: a
 * plain click on `first`, the first cell that the user sees in that pane, so a
 * cell is active with no key pressed (`enterGrid`). The selection does not
 * change when something is selected already. It also does not change when no
 * cell is drawn to start from.
 */
export function openGrid(
  selected: GridSelection,
  side: PaneSide,
  first: CellAt | undefined,
  layout: readonly string[],
  order: string,
): GridSelection {
  return nothingSelected(selected)
    ? enterGrid(selected, side, false, first, layout, order)
    : selected;
}

/** The keys that start the keyboard's work on a grid with no active cell. */
const STARTING_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", " "]);

/**
 * The selection after the first key on a focused grid with nothing selected, as
 * after Escape.
 *
 * The grid on `side` has no active cell and nothing selected. An arrow, Enter
 * or Space makes `first` the active cell (`enterGrid`). `first` is the first
 * cell that the user sees. The key does nothing more: Enter opens no value
 * peek, and an arrow moves no further.
 *
 * Nothing in other cases. Then the key does its usual work. These cases are:
 * another key, an active cell, selected rows or columns, or no drawn cell.
 */
export function firstKey(
  selected: GridSelection,
  press: { key: string } & Modifiers,
  side: PaneSide,
  first: CellAt | undefined,
  layout: readonly string[],
  order: string,
): GridSelection | undefined {
  // Shift does not stop it: Shift with an arrow starts as an arrow does.
  if (
    !STARTING_KEYS.has(press.key) ||
    !["", "shift"].includes(modifiersHeld(press)) ||
    selected.active
  ) {
    return undefined;
  }
  const next = enterGrid(selected, side, false, first, layout, order);
  return next === selected ? undefined : next;
}

/**
 * The range of rows selected grown or shrunk to end at `at`, as Shift with an
 * arrow does: a Shift-click on that row's number, which keeps the active cell
 * and the columns selected beside the rows.
 */
export function extendRows(selected: GridSelection, at: RowAt, order: string): GridSelection {
  const { rows, rowStart, rowEnd } = clickRow(
    selected,
    at,
    { adding: false, extending: true },
    order,
  );
  return { ...selected, rows, rowStart, rowEnd };
}

/**
 * The range of columns selected grown or shrunk to end at `column`, as Shift
 * with an arrow does: a Shift-click on that column's header, which keeps the
 * active cell and the rows selected beside the columns.
 */
export function extendColumns(
  selected: GridSelection,
  column: string,
  layout: readonly string[],
): GridSelection {
  const extended = { adding: false, extending: true };
  const { columns, columnStart, columnEnd } = clickHeader(selected, column, extended, layout);
  return { ...selected, columns, columnStart, columnEnd };
}

/**
 * Shift+Space: the rows of the cells selected, as a plain click on the number of
 * the active cell's row would select it, or a Shift-click from it the rows of a
 * block. The active cell stays, so the arrows carry on from it.
 */
export function selectActiveRows(selected: GridSelection, order: string): GridSelection {
  const { cells, active } = selected;
  if (!active) {
    return selected;
  }
  if (!cells) {
    return { ...clickRow(NOTHING, active.at, PLAIN, order), active };
  }
  const rowStart = { at: cells.start.at, order: cells.start.order };
  return {
    ...NOTHING,
    rows: [cells.rows],
    rowStart,
    rowEnd: cells.end.at,
    active,
  };
}

/**
 * Ctrl+Space: the columns of the cells selected, as a click on each header
 * would: their range starts at the active cell's column and ends at the far
 * corner's, so a Shift-click on another header draws it from the one and Shift
 * with an arrow moves the other. The active cell stays.
 */
export function selectActiveColumns(selected: GridSelection): GridSelection {
  const { cells, active } = selected;
  if (!active) {
    return selected;
  }
  const columns = cells ? cells.columns : [active.column];
  const columnStart = cells ? cells.start.column : active.column;
  const columnEnd = cells ? cells.end.column : active.column;
  return {
    ...NOTHING,
    columns: new Set(columns),
    columnStart,
    columnEnd,
    active,
  };
}

/** The way each arrow moves: rows down, columns right. */
export const ARROWS: Readonly<Record<string, { rows: number; columns: number }>> = {
  ArrowUp: { rows: -1, columns: 0 },
  ArrowDown: { rows: 1, columns: 0 },
  ArrowLeft: { rows: 0, columns: -1 },
  ArrowRight: { rows: 0, columns: 1 },
};

/**
 * What a key needs of the grid whose selection it moves (`selectionKey`): a
 * pane's grid on the Rows page, or a stats table on the Columns page. `Row` is
 * a row as that grid finds it: where it stands (`at`), and what the grid needs
 * to scroll to it.
 */
export type KeyedGrid<Row extends { at: RowAt }> = {
  selection: GridSelection;
  /** The keys of the columns, in their order on screen. */
  layout: readonly string[];
  /** The order the rows stand in. */
  order: string;
  /**
   * The row `step` rows from the row at `at`, in the pane `side` or in either:
   * the row itself at the first or the last row. Nothing where it is not drawn.
   */
  beside(at: RowAt, side: PaneSide | undefined, step: number): Row | undefined;
  /** `beside` gave no row to move to from `from`: whether the key is still the selection's. */
  lost(from: Moving): boolean;
  /** Hold and draw the selection `next`. */
  reselect(next: GridSelection): void;
  /** Bring into view `row` and the column at `column` of `layout`, each where given, in the pane `side`. */
  reveal(row: Row | undefined, column: number | undefined, side: PaneSide | undefined): void;
};

/**
 * A key the [[grid selection]] answers, as Excel's do: an arrow selects the
 * cell beside the active one, Shift with an arrow grows the block, or the
 * range of rows or of columns selected, Shift+Space selects the rows of the
 * cells selected and Ctrl+Space their columns — Ctrl on every platform, as in
 * Excel (ADR-0039). The grid and the Columns page give their keys to this one
 * rule, each with its own steps and scrolls (`grid`). Whether the key was the
 * selection's, so the page does not also scroll by it.
 */
export function selectionKey<Row extends { at: RowAt }>(
  press: { key: string } & Modifiers,
  grid: KeyedGrid<Row>,
): boolean {
  const { selection, layout, order } = grid;
  if (press.altKey || press.metaKey) {
    return false;
  }
  if (press.key === " " && press.shiftKey !== press.ctrlKey && selection.active) {
    grid.reselect(
      press.shiftKey ? selectActiveRows(selection, order) : selectActiveColumns(selection),
    );
    return true;
  }
  const arrow = ARROWS[press.key];
  const along = arrow?.rows === 0 ? "columns" : "rows";
  const from = arrow && !press.ctrlKey ? movingFrom(selection, press.shiftKey, along) : undefined;
  if (!arrow || !from) {
    return false;
  }
  if (from.kind === "columns") {
    const here = layout.indexOf(from.column);
    const column = here + arrow.columns;
    // Up or Down over columns alone, or at the grid's edge, grows nothing.
    if (arrow.columns !== 0 && here >= 0 && column >= 0 && column < layout.length) {
      grid.reselect(extendColumns(selection, layout[column], layout));
      grid.reveal(undefined, column, undefined);
    }
    return true;
  }
  const side = from.kind === "cell" ? from.side : undefined;
  const to = grid.beside(from.at, side, arrow.rows);
  if (!to) {
    return grid.lost(from);
  }
  if (from.kind === "rows") {
    if (arrow.rows !== 0) {
      grid.reselect(extendRows(selection, to.at, order));
    }
    grid.reveal(to, undefined, undefined);
    return true;
  }
  const column = layout.indexOf(from.column) + arrow.columns;
  if (column < 0 || column >= layout.length) {
    return true;
  }
  const click = { adding: false, extending: press.shiftKey };
  grid.reselect(clickCell(selection, to.at, layout[column], from.side, click, layout, order));
  grid.reveal(to, column, from.side);
  return true;
}

/** A row on its own: a span of one alignment index, which holds under every sort. */
function only(at: RowAt): RowSpan {
  return { order: UNSORTED, from: at.alignment, to: at.alignment };
}

/** The span from one row to another, whichever is first, in `order`. */
function spanBetween(one: RowAt, other: RowAt, order: string): RowSpan {
  const [a, b] = order === UNSORTED ? [one.alignment, other.alignment] : [one.sorted, other.sorted];
  return { order, from: Math.min(a, b), to: Math.max(a, b) };
}

/** Where a row stands in the order a span is of, or nothing when that order is not in force. */
function placeIn(span: RowSpan, at: RowAt, order: string): number | undefined {
  if (span.order === UNSORTED) {
    return at.alignment;
  }
  return span.order === order ? at.sorted : undefined;
}

/** Whether a place in a span's order lies in it; nothing when that order is not in force. */
function contains(span: RowSpan, place: number | undefined): boolean {
  return place !== undefined && place >= span.from && place <= span.to;
}

/** A span with one row taken out of it: itself, the two pieces either side, or nothing. */
function without(span: RowSpan, at: RowAt, order: string): RowSpan[] {
  const place = placeIn(span, at, order);
  if (place === undefined || !contains(span, place)) {
    return [span];
  }
  return [
    { ...span, to: place - 1 },
    { ...span, from: place + 1 },
  ].filter((piece) => piece.from <= piece.to);
}

/**
 * The one row selected, by its alignment index, and the pane it was picked in
 * where the selection holds one: a cell's, or the active cell's under a row a
 * double-click selected. A row's number clicked holds no pane, so the grid
 * says which it was in. Nothing where more or less than one row, or a column,
 * is selected. What *Use selected row* sets the [[header row]] from (ADR-0064).
 */
export function oneRow(
  selected: GridSelection,
): { alignment: number; side: PaneSide | undefined } | undefined {
  const { cells, rows, columns } = selected;
  if (cells) {
    return cells.rows.from === cells.rows.to
      ? { alignment: cells.end.at.alignment, side: cells.side }
      : undefined;
  }
  const span = rows[0];
  if (rows.length !== 1 || columns.size > 0 || !span || span.from !== span.to) {
    return undefined;
  }
  // A span in a sort's order holds places in it: the row is the end that stands there.
  const alignment =
    span.order === UNSORTED
      ? span.from
      : [selected.rowStart?.at, selected.rowEnd].find((end) => end?.sorted === span.from)
          ?.alignment;
  return alignment === undefined ? undefined : { alignment, side: selected.active?.side };
}

/** Whether nothing is selected, so Escape has nothing to clear. */
export function nothingSelected(selected: GridSelection): boolean {
  return selected.rows.length === 0 && selected.columns.size === 0 && selected.cells === undefined;
}

/** Whether a row, standing where it does in `order`, is in any span selected. */
export function pickedRow(selected: GridSelection, at: RowAt, order: string): boolean {
  return selected.rows.some((span) => contains(span, placeIn(span, at, order)));
}

export function pickedColumn(selected: GridSelection, column: string): boolean {
  return selected.columns.has(column);
}

/**
 * The column that a menu key on the grid is for: the active cell's column,
 * else the selected header (the end of a range of columns). Nothing when
 * neither is there, also when `columnEnd` names a header no longer selected.
 */
export function menuColumn(selected: GridSelection): string | undefined {
  if (selected.active) {
    return selected.active.column;
  }
  const end = selected.columnEnd;
  return end !== undefined && selected.columns.has(end) ? end : undefined;
}

/**
 * Whether `column` holds the ringed cell: the column whose ⋮ shows with no
 * hover (ADR-0009), so the menu of the column the user is in is in sight.
 */
export function activeColumn(selected: GridSelection, column: string): boolean {
  return selected.active?.column === column;
}

/** Whether a cell, its row standing where it does in `order`, is in the block of cells selected. */
export function pickedCell(
  selected: GridSelection,
  at: RowAt,
  column: string,
  side: PaneSide,
  order: string,
): boolean {
  const cells = selected.cells;
  return (
    cells !== undefined &&
    cells.side === side &&
    cells.columns.includes(column) &&
    contains(cells.rows, placeIn(cells.rows, at, order))
  );
}

/**
 * What a copy of the selection holds: the rows, by the columns, from a pane or
 * from both side by side, under a header line or not. The cells themselves are
 * the engine's to read, since the grid only ever has a [[window]] of them.
 */
export type Copying = {
  /** Spans as the selection holds them; every row the lens shows for none. */
  rows: readonly RowSpan[] | undefined;
  /** In the order drawn. */
  columns: string[];
  /** A block's pane; none for rows and columns, which are selected on both. */
  side: PaneSide | undefined;
  /** Whole rows and columns are headed by their names; a block of cells, as Excel copies one, is not. */
  header: boolean;
};

/**
 * The selection as a copy asks for it, given the columns of `layout` — those
 * drawn, in the order drawn. A block of cells is its own cells still drawn. Rows are copied
 * across every column drawn and columns over every row shown, and where both
 * are selected, the cells where they cross. Nothing when nothing is selected,
 * or when no column selected is drawn.
 */
export function copying(selected: GridSelection, layout: readonly string[]): Copying | undefined {
  const { cells } = selected;
  // Through the layout, so a column hidden or moved since it was selected is
  // copied as it is drawn now.
  const picked = cells ? new Set(cells.columns) : selected.columns;
  const columns = picked.size > 0 ? layout.filter((key) => picked.has(key)) : [...layout];
  if (nothingSelected(selected) || columns.length === 0) {
    return undefined;
  }
  if (cells) {
    return { rows: [cells.rows], columns, side: cells.side, header: false };
  }
  const rows = selected.rows.length > 0 ? selected.rows : undefined;
  return { rows, columns, side: undefined, header: true };
}

/**
 * What the [[selection figures]] are of: the cells a copy of the selection
 * takes, so the two are always of the same cells (ADR-0107). A block of two or
 * more cells, in its pane; whole rows and columns, and the cells where they
 * cross, on both sides. Nothing for one cell, as in Excel, and nothing while
 * nothing is selected.
 *
 * One cell is found from the cells the selection covers, not from its shape:
 * a whole column is over the `shown` rows the lens shows, so in a file of one
 * row it is one cell too.
 */
export function figuring(
  selected: GridSelection,
  layout: readonly string[],
  shown: number,
): Copying | undefined {
  const wanted = copying(selected, layout);
  if (!wanted) {
    return undefined;
  }
  const rows = wanted.rows?.reduce((total, span) => total + span.to - span.from + 1, 0) ?? shown;
  return rows * wanted.columns.length < 2 ? undefined : wanted;
}

/**
 * What *Copy Row* copies (ADR-0068): the row right-clicked, as a selection of
 * that one row copies (ADR-0056), whatever the grid selection holds.
 */
export function copyingRow(
  at: RowAt,
  layout: readonly string[],
  order: string,
): Copying | undefined {
  return copying(clickRow(NOTHING, at, PLAIN, order), layout);
}

/** The four sides of a cell. */
export const EDGES = ["top", "bottom", "left", "right"] as const;

/** One side of a cell. The selection's block edge and the hatching's outline use it. */
export type Edge = (typeof EDGES)[number];

/**
 * The sides of a cell on the outside of the block of cells selected: the top
 * of the block's first row and the bottom of its last, in the order the block
 * is of, and the left of its first column and the right of its last.
 */
export function blockEdges(
  selected: GridSelection,
  at: RowAt,
  column: string,
  side: PaneSide,
  order: string,
): Edge[] {
  const cells = selected.cells;
  if (cells === undefined || !pickedCell(selected, at, column, side, order)) {
    return [];
  }
  const place = placeIn(cells.rows, at, order);
  const outside: Record<Edge, boolean> = {
    top: place === cells.rows.from,
    bottom: place === cells.rows.to,
    left: column === cells.columns[0],
    right: column === cells.columns.at(-1),
  };
  return EDGES.filter((edge) => outside[edge]);
}

/** Whether a cell is the active cell, which is ringed: the one clicked, or a block's first. */
export function ringedCell(
  selected: GridSelection,
  row: number,
  column: string,
  side: PaneSide,
): boolean {
  return isCell(selected.active, row, column, side);
}

/** Whether `a` and `b` are the same cell: the same row, column and pane. Two nothings are the same. */
export function sameActive(a: ActiveCell | undefined, b: ActiveCell | undefined): boolean {
  return b === undefined ? a === undefined : isCell(a, b.at.alignment, b.column, b.side);
}

/**
 * Whether `active` is the cell at the row `row`, the column `column` and the
 * pane `side`. It makes no object: the grid asks it for each cell it draws.
 */
function isCell(
  active: ActiveCell | undefined,
  row: number,
  column: string,
  side: PaneSide,
): boolean {
  return (
    active !== undefined &&
    active.side === side &&
    active.at.alignment === row &&
    active.column === column
  );
}

/** Whether a block of more than one cell is selected: a range, which the edges mark as a run. */
export function ranged(cells: CellBlock | undefined): cells is CellBlock {
  return cells !== undefined && (cells.rows.from !== cells.rows.to || cells.columns.length > 1);
}

/**
 * How a row's number in the pane `side` is marked at the grid's edge (ADR-0112):
 * `"run"` in a range's rows, which the gutter draws as one run; `"active"` on
 * the active cell's row; else nothing. Only in the pane that has the selection.
 */
export function markedNumber(
  selected: GridSelection,
  at: RowAt,
  side: PaneSide,
  order: string,
): "run" | "active" | undefined {
  const cells = selected.cells;
  if (ranged(cells)) {
    return cells.side === side && contains(cells.rows, placeIn(cells.rows, at, order))
      ? "run"
      : undefined;
  }
  const active = selected.active;
  return active?.side === side && active.at.alignment === at.alignment ? "active" : undefined;
}

/**
 * Whether a column's header in the pane `side` is marked at the grid's edge
 * (ADR-0112): each column of a range, else the active cell's column. Only in the
 * pane that has the selection.
 */
export function markedHeader(selected: GridSelection, column: string, side: PaneSide): boolean {
  const cells = selected.cells;
  if (ranged(cells)) {
    return cells.side === side && cells.columns.includes(column);
  }
  return selected.active?.side === side && selected.active.column === column;
}

/**
 * Whether a column's header in the pane `side` is the paired header of a
 * column that the other pane marks (`markedHeader`, ADR-0112): the same
 * [[column slot]], so the same key. A column only one file has is not in this
 * pane, and the caller gives it no mark.
 */
export function pairedHeader(selected: GridSelection, column: string, side: PaneSide): boolean {
  return markedHeader(selected, column, side === "left" ? "right" : "left");
}

/**
 * Whether a row takes the faint band across its values (ADR-0112): the active
 * cell's row, in both panes, while no range is selected.
 */
export function bandedRow(selected: GridSelection, at: RowAt): boolean {
  return !ranged(selected.cells) && selected.active?.at.alignment === at.alignment;
}

/**
 * The selection once the grid is sorted into `order`: every span that is not
 * of that order and not of alignment indices goes, since nothing then says
 * which rows it held, and a block of cells with it. The spans of alignment
 * indices — every row or cell clicked on its own, and every range made while
 * nothing was sorted — stay.
 */
export function keptUnder(selected: GridSelection, order: string): GridSelection {
  const holds = (span: RowSpan): boolean => span.order === UNSORTED || span.order === order;
  const rows = selected.rows.filter(holds);
  const cells = selected.cells && holds(selected.cells.rows) ? selected.cells : undefined;
  if (rows.length === selected.rows.length && cells === selected.cells) {
    return selected;
  }
  const kept = { ...selected, rows, cells };
  // The active cell goes with the last of what it was in.
  return nothingSelected(kept) ? { ...kept, active: undefined } : kept;
}

/**
 * The selection with the columns `keys` taken out, as they are hidden: a hidden
 * column has no header to be selected on. The rows and the other columns stay.
 * A range of columns does not start or end at a hidden column.
 */
export function withoutColumns(selected: GridSelection, keys: readonly string[]): GridSelection {
  const gone = new Set(keys);
  const kept = (key: string | undefined): string | undefined =>
    key !== undefined && !gone.has(key) ? key : undefined;
  return {
    ...selected,
    columns: new Set([...selected.columns].filter((key) => !gone.has(key))),
    columnStart: kept(selected.columnStart),
    columnEnd: kept(selected.columnEnd),
  };
}

/**
 * The selection over a source read again, or a profile applied: the columns
 * it still has, and no rows or cells. A column is the same column by its key across
 * either, as a pin is; a row is not, since either aligns the rows afresh and an
 * alignment index may now be a different row.
 */
export function keptColumns(selected: GridSelection, keys: readonly string[]): GridSelection {
  const present = new Set(keys);
  const columns = [...selected.columns].filter((key) => present.has(key));
  const kept = (key: string | undefined): string | undefined =>
    key !== undefined && present.has(key) ? key : undefined;
  return {
    ...NOTHING,
    columns: new Set(columns),
    columnStart: kept(selected.columnStart),
    columnEnd: kept(selected.columnEnd),
  };
}
