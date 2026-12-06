/**
 * The Columns page as the tab runs it: its [[column stats]], drawn from what
 * the tab holds. One code for the viewer, the comparison and the output viewer
 * (parity). `main.ts` keeps only the wiring: it says when the page shows, what
 * the tab holds (`ColumnsHost`), and when that changes.
 *
 * - The stats are asked one column at a time in screen order, only while the
 *   page shows, over the rows the filter lets through (`columns-stats.ts`).
 *   They are kept until the filter or the file changes. A cell with no value
 *   yet shows its pending mark: that is the only sign of the wait.
 * - A viewer has one stats table; a comparison has two, one for each file,
 *   side by side by column slot (`stats-table.ts`). Before the tab holds its
 *   file or its comparison, each table shows its header row and no rows.
 * - A comparison's two tables give each stat column the width of the wider of
 *   its two sides, so a stat is at the same x on both. They scroll down
 *   together, and share one sideways offset, as the Rows page's panes do (ADR-0021, amendment *the Columns page
 *   shares the offset too*). The offset is this page's own, apart from the
 *   Rows page's.
 * - The page selects cells as the grid does, by the grid's own rules
 *   (`selecting.ts`, ADR-0114): a click selects one cell and rings it,
 *   Shift+click and Shift+arrows a block, a click on a stat's heading that
 *   stat column, and Shift+Space and Ctrl+Space the rows or the stat columns
 *   of the selected cells. Each stats row is a row at its place on the page,
 *   the stat keys are the layout (`STAT_KEYS`), and the table's side is the
 *   pane. The active cell stays while stat columns or rows are selected, so
 *   the [[column details]] always have a row to show. The selection is
 *   the page's own, apart from the Rows page's [[grid selection]]. The page
 *   also holds the active cell's file column by its key, so a pin changed on
 *   the Rows page, which moves the rows, keeps it. In a comparison the
 *   selection is in one table only.
 * - The [[column details]] of the active cell's row are under the tables, one
 *   panel across both sides of a comparison (`column-details.ts`).
 */
import type { ColumnStats, FilterNode } from "../engine/viewer.ts";
import type { Column } from "./messages.ts";
import type { Side } from "../stale.ts";
import type { Spelling } from "./spelling.ts";
import { element, markCell, pointToActive } from "./dom.ts";
import { typeOn, headerName } from "./grid.ts";
import { clickOf, modifiersHeld } from "./keys.ts";
import { columnOrder, drawnColumns } from "./order.ts";
import { SIDE_WORDS } from "./profile.ts";
import {
  NAME_KEY,
  STAT_KEYS,
  StatsTable,
  absentSays,
  cellSays,
  copyWords,
  statHeading,
} from "./stats-table.ts";
import {
  NOTHING,
  PLAIN,
  UNSORTED,
  clickCell,
  clickHeader,
  copying,
  nothingSelected,
  pickedCell,
  pickedColumn,
  pickedRow,
  ranged,
  ringedCell,
  sameActive,
  selectionKey,
} from "./selecting.ts";
import type { Click, GridSelection, RowAt } from "./selecting.ts";
import type { Clock } from "./loading.ts";
import { columnsPage } from "./columns-page.ts";
import { ColumnDetails } from "./column-details.ts";
import { movedByUser, putAt, spread, travel } from "./cursor.ts";
import {
  StatsPass,
  differingPlaces,
  sideBySide,
  statsRow,
  stepToDiffering,
} from "./columns-stats.ts";
import type { Direction } from "./messages.ts";
import type {
  Differing,
  RowColumn,
  RowsLink,
  SideBySide,
  Slot,
  SlotDifference,
  StatsRow,
} from "./columns-stats.ts";

/** How long after the last repeated move the column details show the active cell's column, if no key-up comes. */
const REPEAT_WAIT_MS = 150;

/** What the page asks of the tab. It reads the tab each time it draws. */
export type ColumnsHost = {
  /** A viewer's tab, with one stats table, or a comparison's, with two. It does not change. */
  readonly kind: "viewer" | "comparison";
  /** Whether the tab holds its file, or its comparison is counted. Before, the tables have no rows. */
  ready(): boolean;
  /** One column's stats of one side, under the filter on screen. */
  ask(column: string, side: Side): Promise<ColumnStats>;
  /** Cancel the stats ask in flight. */
  cancel(): void;
  /** The columns in the file's own order. A hidden column keeps its place. */
  columns(): readonly Column[];
  /** The keys of the pinned columns, in the order of the pinned run. The page lists them first. */
  pins(): readonly string[];
  /** The keys of the columns hidden from the Rows page, by hand or quietly. */
  hidden(): ReadonlySet<string>;
  /** The filter on screen, or nothing when no filter is on. */
  filter(): FilterNode | null | undefined;
  /** Whether a filter runs, whose rows the stats are to count. */
  filtering(): boolean;
  /** The key of the cursor cell's column on the Rows page, or nothing where there is none. */
  cursorColumn(): string | undefined;
  /** The name of the file of `side`, which the [[column details]] of a comparison say. */
  fileName(side: Side): string;
  /** Whether the stats `table` takes [[keyboard focus]] now: Tab or Shift+Tab moved it (`TabFocus`). */
  keyboardFocus(table: HTMLElement): boolean;
  /** The [[hover card]] of a column's name `named`, with the whole name, only where its cell cuts it. */
  nameCard(named: HTMLElement): void;
  /** The [[hover card]] of the mark *Aa* `mark`, by a comparison's name that differs only in case: both names. */
  caseCard(mark: HTMLElement, spelled: Spelling): void;
  /**
   * The [[pane divider]] between a comparison's two sides. The page asks for
   * it only in a comparison. The tab owns the split (`split`).
   */
  between(): HTMLElement;
  /**
   * How many of the page's columns differ (`differ`) of all its columns
   * (`of`), each time the page draws: the bar says it, and the arrows go on
   * where one differs. A viewer's columns never differ.
   */
  differ(count: Differing): void;
  /**
   * A link of the [[column details]] (a bar, a value or the far values): add
   * its conditions to the filter with `and`, and open the Rows page (ADR-0109).
   */
  showRows(link: RowsLink): void;
};

/** One stats table of the page, of its `side`, in a part that scrolls it. A viewer's one table is `left`. */
type SidePart = { side: Side; table: StatsTable; part: HTMLElement };

/** The Columns page of one tab. */
export class ColumnsView {
  /** The page, which `main.ts` places in the tab. */
  readonly page: HTMLElement = columnsPage();
  readonly #host: ColumnsHost;
  readonly #pass: StatsPass;
  /** The page's stats tables, left first: a viewer's one, or a comparison's two, one for each file. */
  readonly #parts: readonly SidePart[];
  /** A comparison's two sides beside each other, with the divider between them. */
  readonly #pair = element("div", "columnssides");
  #shown = false;
  /**
   * A comparison's sideways offset on this page, in pixels. It is held apart
   * from both scrollbars, as the Rows page's is (`pinned` in `cursor.ts`):
   * a side stopped at its end does not pull the wider side back to it.
   */
  #offset = 0;
  /**
   * The key of the file column on the active cell's row: the column the
   * [[column details]] show. Nothing until the page has a row. A key that the
   * file no longer has gives way to the first row.
   */
  #activeColumn: string | undefined;
  /**
   * The page's selection, by the grid's rules (`selecting.ts`): each row at
   * its place on the page, the stat keys as the layout, the table's side as
   * the pane. The Rows page's selection is `main.ts`'s, and neither changes
   * the other. It always has an active cell while the page has a row.
   */
  #selection: GridSelection = NOTHING;
  /** The cursor cell's column on the Rows page when the page showed last. While it stays, a show keeps the selection. */
  #cursor: string | undefined;
  /** Whether the [[column details]] are open. They open each time the page shows. */
  #open = true;
  /**
   * The wait after a repeated move, while the [[column details]] keep the
   * column they show: when it ends, they show the active cell's column, as a
   * key-up shows it. Nothing when no wait is pending. It is set only while a
   * held key moves the row, so a lost key-up cannot leave the panel on the
   * wrong column.
   */
  #repeatWait: unknown;
  readonly #clock: Clock;
  /** The side of the table that had the focus last: the one that takes the focus back when the details close. */
  #focusSide: Side = "left";
  /** The key of each row's file column, by its place on the page, as the last draw laid them. */
  #rowKeys: readonly string[] = [];
  /** The rows each table drew last, by their place on the page: what a copy reads. */
  #drawn: Record<Side, readonly (StatsRow | undefined)[]> = { left: [], right: [] };
  /** A comparison's slots as the last draw laid them, by their place on the page. */
  #slots: readonly SlotDifference[] = [];
  /** The places of the columns that differ, as the last draw laid them (`differingPlaces`). */
  #differing: readonly number[] = [];
  readonly #details = new ColumnDetails(
    () => this.#close(),
    (link) => this.#host.showRows(link),
  );
  /** What a move of the selection says to assistive technology: heard, and not seen. */
  readonly #news = element("div", "spokennews");

  constructor(host: ColumnsHost, clock: Clock) {
    this.#host = host;
    this.#clock = clock;
    this.#pass = new StatsPass(
      (column, side) => host.ask(column, side),
      () => host.cancel(),
    );
    this.#pass.onChange(() => this.#draw());
    this.#news.setAttribute("aria-live", "polite");
    this.#news.setAttribute("aria-atomic", "true");
    if (host.kind === "viewer") {
      this.#parts = [this.#sidePart("left", "Column stats", element("div", "columnstablepart"))];
      this.#parts[0]!.part.addEventListener("scroll", () => this.#edge());
      this.page.append(this.#parts[0]!.part, this.#details.element, this.#news);
      return;
    }
    const [left, right] = (["left", "right"] as const).map((side) =>
      this.#sidePart(
        side,
        `${SIDE_WORDS[side]} file's column stats`,
        // Left or right by its place, as a pane is: after Swap Sides the left is still red.
        element("section", `columnssidepart ${side}`),
      ),
    ) as [SidePart, SidePart];
    this.#parts = [left, right];
    this.#pair.append(left.part, host.between(), right.part);
    // Each side scrolls inside its part (style.css), and down and sideways
    // together with the other, so a slot still faces its partner.
    for (const [from, to] of [
      [left.part, right.part],
      [right.part, left.part],
    ]) {
      from.addEventListener("scroll", () => {
        to.scrollTop = from.scrollTop;
        this.#edge();
        this.#scrolled(from);
      });
    }
    this.page.append(this.#pair, this.#details.element, this.#news);
  }

  /** The key of the file column on the active cell's row, or nothing while the page has no row. */
  get activeColumn(): string | undefined {
    return this.#activeColumn;
  }

  /**
   * The page's Tab stops, in order: each stats table, in the place the grid
   * has on the Rows page in the tab's Tab ring (ADR-0089). The [[column details]]
   * have no Tab stop.
   */
  stops(): HTMLElement[] {
    return this.#parts.map(({ table }) => table.element);
  }

  /**
   * A key on a stats table with the focus: the arrows, Shift with an arrow,
   * Shift+Space and Ctrl+Space change the selection as they change it in the
   * grid (`selectionKey`), Home and End move the active cell to the first or
   * the last row in its stat column, and Enter opens or closes the [[column
   * details]]. Any other key, and a key on another element, is not the page's.
   * Whether the key was the page's, so the tab does not also scroll by it.
   */
  keyed(event: KeyboardEvent): boolean {
    const focused = this.#parts.find(({ table }) => table.element === event.target);
    const held = modifiersHeld(event);
    if (!focused || (held !== "" && !SELECTION_KEYS.has(event.key))) {
      return false;
    }
    this.#focusSide = focused.side;
    if (held === "" && event.key === "Enter") {
      this.#open = !this.#open;
      this.#mark();
      return true;
    }
    const count = this.#rowKeys.length;
    const ends = held === "" ? { Home: 0, End: count - 1 }[event.key] : undefined;
    if (count === 0) {
      return ends !== undefined || ARROW_KEYS.has(event.key);
    }
    // The keys move from the table that has the focus.
    this.#enter(focused.side);
    // A key that repeats moves the row only; the details show the column at the key-up.
    const moved = { repeat: event.repeat };
    if (ends !== undefined) {
      this.#select(this.#cellAt(ends, this.#stat(), focused.side), { ...moved, reveal: true });
      return true;
    }
    return selectionKey(event, {
      selection: this.#selection,
      layout: STAT_KEYS,
      order: UNSORTED,
      beside: (at, _side, step) => ({
        at: rowAt(Math.min(Math.max(at.alignment + step, 0), count - 1)),
      }),
      lost: () => true,
      reselect: (next) => this.#select(next, moved),
      // Shift with an arrow brings the block's moved corner into view, not the active cell.
      reveal: (row, column, side) =>
        this.#reveal(
          row?.at.alignment ?? this.#place(),
          column === undefined ? undefined : STAT_KEYS[column],
          side ?? this.#selection.active?.side,
        ),
    });
  }

  /**
   * The arrows, Alt+F5 and Shift+Alt+F5 on this page: the active cell goes
   * to the next or the previous column that differs, going round at the
   * ends, in its stat column and its table, and the [[column details]]
   * follow (ADR-0114). Nothing where no column differs, as in a viewer.
   */
  step(direction: Direction): void {
    const to = stepToDiffering(this.#differing, this.#place(), direction);
    if (to !== undefined) {
      const side = this.#selection.active?.side ?? "left";
      this.#select(this.#cellAt(to, this.#stat(), side), { reveal: true });
    }
  }

  /**
   * Escape: a block, stat columns or rows cleared to the active cell alone,
   * which the [[column details]] still show. With only the active cell
   * selected, the details closed. Whether there was one to clear or close.
   */
  clear(): boolean {
    const active = this.#selection.active;
    if (active !== undefined && !this.#alone()) {
      this.#select(this.#cellAt(active.at.alignment, active.column, active.side));
      return true;
    }
    if (!this.#open || this.#details.element.hidden) {
      return false;
    }
    this.#close();
    return true;
  }

  /** Close the [[column details]]: Escape, or their ✕. */
  closeDetails(): void {
    this.#close();
  }

  /**
   * The selection as Cmd+C copies it: the text Excel and LibreOffice paste
   * (`tabSeparated`). The grid's rule (`copying`) says which rows, which stat
   * columns, which table and whether a line of headings comes first. Each
   * cell is the stat as the table writes it (`copyWords`): a stat with no
   * value, and each cell of a row that file does not have, is empty. Nothing
   * while the page has no row.
   */
  copyText(): string | undefined {
    const wanted = copying(this.#selection, STAT_KEYS);
    if (wanted === undefined) {
      return undefined;
    }
    const drawn = this.#drawn[wanted.side ?? this.#selection.active?.side ?? "left"];
    const places =
      wanted.rows?.flatMap(({ from, to }) =>
        Array.from({ length: to - from + 1 }, (_, at) => from + at),
      ) ?? this.#rowKeys.map((_, at) => at);
    return tabSeparated([
      ...(wanted.header ? [wanted.columns.map(statHeading)] : []),
      ...places.map((place) => wanted.columns.map((key) => copyWords(drawn[place], key))),
    ]);
  }

  /** Where a comparison's two sides are on screen, with their end room. */
  bounds(): DOMRect {
    return this.#pair.getBoundingClientRect();
  }

  /**
   * Give a comparison's two sides their `shares` of the room, left then right,
   * and keep `end` pixels empty after the right side. The tab calculates both.
   */
  split(shares: readonly number[], end: number): void {
    this.#parts.forEach(({ part }, at) => (part.style.flexGrow = String(shares[at])));
    this.#pair.style.paddingRight = `${end}px`;
    this.#slide();
  }

  /**
   * Show the page, or hide it. Shown, it is drawn and counts; hidden, it asks
   * no more. What was heard is kept. Each time it shows, the [[column
   * details]] open, and the active cell goes to the name cell of the column
   * `at` (a type click or *Show in Columns* on the Rows page), else of the
   * cursor cell's column where the cursor cell moved to another column since
   * the page showed last (ADR-0114). Else the selection stays as the user
   * left it: a change to the Rows page and back keeps it.
   */
  show(shown: boolean, at?: string): void {
    this.#shown = shown;
    this.page.hidden = !shown;
    if (shown) {
      const cursor = this.#host.cursorColumn();
      const column = at ?? (cursor === this.#cursor ? undefined : cursor);
      this.#cursor = cursor;
      if (column !== undefined) {
        // `#settle` puts the active cell on this column's name cell.
        this.#activeColumn = column;
        this.#selection = NOTHING;
      }
      this.#open = true;
      this.paint();
      this.#reveal();
    } else {
      this.#pass.stop();
      this.#cancelRepeatWait();
    }
  }

  /** Draw the stats from what the tab holds, while the page shows. */
  paint(): void {
    if (!this.#shown) {
      return;
    }
    this.count();
    this.#draw();
  }

  /**
   * Ask for the stats, or stop asking: they are counted while the page shows,
   * and not while a filter runs, whose rows they are to count. A viewer's
   * columns, or a comparison's slots, each side of a slot in turn.
   */
  count(): void {
    if (!this.#shown || !this.#host.ready() || this.#host.filtering()) {
      this.#pass.stop();
    } else {
      const wanted =
        this.#host.kind === "viewer"
          ? this.#laid().map((column) => ({ column: column.key, side: "left" as const }))
          : this.#comparisonRows(this.#laid()).wanted;
      this.#pass.count(wanted, JSON.stringify(this.#host.filter() ?? null));
    }
  }

  /**
   * Drop every answer, and stop: the file is read again. The active cell
   * stays on its column where the file still has it; else it goes to the
   * first row.
   */
  forget(): void {
    this.#pass.forget();
  }

  /**
   * The stats, drawn again from what the pass has heard: one row a column, a
   * row still counting with its pending marks. A viewer's one table, or a
   * comparison's two, side by side by column slot, a stat that differs marked.
   * Before the tab holds its file or its comparison, the header rows only.
   */
  #draw(): void {
    if (!this.#shown) {
      return;
    }
    const columns = this.#host.ready() ? this.#laid() : [];
    const before = this.#rowKeys;
    if (this.#host.kind === "viewer") {
      const rows = this.#viewerRows(columns);
      this.#parts[0]!.table.draw(rows);
      this.#drawn = { left: rows, right: [] };
      this.#rowKeys = rows.map((row) => row.key);
      this.#differing = [];
      this.#settle(before);
      this.#edge();
      this.#host.differ({ differ: 0, of: rows.length });
      return;
    }
    const sides = this.#comparisonRows(columns);
    for (const { side, table } of this.#parts) {
      table.draw(sides[side], sides.slots);
    }
    this.#drawn = { left: sides.left, right: sides.right };
    this.#slots = sides.slots;
    this.#rowKeys = columns.map((column) => column.key);
    this.#differing = differingPlaces(sides.slots);
    this.#settle(before);
    this.#match();
    this.#slide();
    this.#edge();
    this.#host.differ({ differ: this.#differing.length, of: columns.length });
  }

  /**
   * Keep the selection right after a draw. `before` are the row keys of the
   * last draw. If the active cell's column is not on the page (no row yet,
   * or the file changed), the active cell goes to the first row's name cell.
   * If the rows changed order (a pin on the Rows page), the active cell goes
   * with its column and keeps its stat column and table. A block, stat columns
   * or rows are then cleared, because they would now mean other columns.
   */
  #settle(before: readonly string[]): void {
    const reordered =
      before.length !== this.#rowKeys.length ||
      before.some((key, place) => this.#rowKeys[place] !== key);
    if (this.#place() < 0 && this.#rowKeys.length > 0) {
      this.#activeColumn = this.#rowKeys[0];
      this.#selection = NOTHING;
      this.#say();
    }
    const place = this.#place();
    const active = this.#selection.active;
    if (place < 0) {
      this.#selection = NOTHING;
    } else if (active?.at.alignment !== place || (reordered && !this.#alone())) {
      this.#selection = this.#cellAt(place, active?.column ?? NAME_KEY, active?.side ?? "left");
    }
    this.#mark();
  }

  /** The columns of the file as the page lists them: the pinned run, then the rest, as the Rows page draws them. */
  #laid(): readonly Column[] {
    return drawnColumns(columnOrder(this.#host.columns(), this.#host.pins()));
  }

  /** The active cell's row's place on the page, or -1 while the page has no row. */
  #place(): number {
    return this.#activeColumn === undefined ? -1 : this.#rowKeys.indexOf(this.#activeColumn);
  }

  /** The active cell's stat column, or the name column while there is none. */
  #stat(): string {
    return this.#selection.active?.column ?? NAME_KEY;
  }

  /** Whether the selection is the active cell alone: no block, stat column or row beside it. */
  #alone(): boolean {
    return this.#selection.cells !== undefined && !ranged(this.#selection.cells);
  }

  /** The selection of the one cell of the stat `stat` on the row at `place`, in the table of `side`. */
  #cellAt(place: number, stat: string, side: Side): GridSelection {
    return clickCell(NOTHING, rowAt(place), stat, side, PLAIN, STAT_KEYS, UNSORTED);
  }

  /**
   * The table of `side` takes the keys while the active cell is in the other
   * table: the active cell goes to this table, on the same row and stat, as
   * Tab between the panes moves it in the grid (`enterGrid`). The row does not
   * change, so the [[column details]] stay as they are.
   */
  #enter(side: Side): void {
    const active = this.#selection.active;
    if (active !== undefined && active.side !== side) {
      this.#selection = this.#cellAt(active.at.alignment, active.column, side);
      this.#markCells();
      this.#say();
    }
  }

  /**
   * Hold the selection `next`. With `open`, open the [[column details]]. With
   * `reveal`, bring the active cell into view. Say a move to another cell to
   * assistive technology. The details follow a move to another row at once.
   * With `repeat` (a held key) and the details open, they wait for the key-up,
   * or for `REPEAT_WAIT_MS` after the last move. A held key along one row does
   * not end that wait.
   */
  #select(
    next: GridSelection,
    how: { open?: boolean; repeat?: boolean; reveal?: boolean } = {},
  ): void {
    const before = this.#activeColumn;
    const was = this.#selection.active;
    this.#selection = next;
    if (next.active !== undefined) {
      this.#activeColumn = this.#rowKeys[next.active.at.alignment] ?? this.#activeColumn;
    }
    this.#open ||= how.open === true;
    const moved = before !== this.#activeColumn;
    if (how.repeat && this.#open) {
      this.#markCells();
      if (moved) {
        this.#waitToSettle();
      }
    } else {
      // The details draw nothing again for the row they show (`ColumnDetails.draw`).
      this.#mark();
    }
    if (!sameActive(next.active, was)) {
      this.#say();
    }
    if (how.reveal) {
      this.#reveal();
    }
  }

  /** Close the [[column details]]. The focus in them goes back to the table that had it last. */
  #close(): void {
    const held = this.#details.element.contains(document.activeElement);
    this.#open = false;
    this.#mark();
    if (held) {
      this.#tableOf(this.#focusSide).element.focus({ preventScroll: true });
    }
  }

  /**
   * Say the active cell: its file column, its stat's heading and its value,
   * and in a comparison its side. In the empty row of a column that this file
   * does not have, say the file that has it.
   */
  #say(): void {
    const active = this.#selection.active;
    const place = this.#place();
    const otherSide = active?.side === "left" ? "right" : "left";
    const row = active && this.#drawn[active.side][place];
    const other = active && this.#drawn[otherSide][place];
    this.#news.textContent =
      active === undefined
        ? ""
        : row !== undefined
          ? cellSays(row, active.column, this.#host.kind === "viewer" ? undefined : active.side)
          : other !== undefined
            ? absentSays(other, active.column, active.side, this.#host.fileName(otherSide))
            : "";
  }

  /**
   * The rule under the [[fixed heading]] is firmer while rows are hidden
   * behind it (`down`, as the Rows grid's is, ADR-0112). Set from each part's
   * scroll top, on a scroll and after each draw, so it is right however the
   * table came to be scrolled: a reset to the top or a kept place too.
   */
  #edge(): void {
    for (const { part } of this.#parts) {
      part.classList.toggle("down", part.scrollTop > 0);
    }
  }

  /**
   * Scroll each table so a cell is in view, clear of the [[fixed heading]]:
   * down, below the header row, the row at `place`, and sideways, right of the
   * stuck names, the cell of the stat `stat` in the table of `cellSide`. By
   * default, the active cell. A comparison's two tables scroll down together,
   * and sideways by their shared offset.
   */
  #reveal(
    place = this.#place(),
    stat = this.#selection.active?.column,
    cellSide = this.#selection.active?.side,
  ): void {
    for (const { side, table, part } of this.#parts) {
      const corner = table.headings[0];
      const row = table.rows()[place];
      if (!corner || !row) {
        continue;
      }
      // Each box read before the scroll is written: a read after a write lays the page out again.
      const box = part.getBoundingClientRect();
      const head = corner.getBoundingClientRect();
      const line = row.getBoundingClientRect();
      const target = cellSide === side && stat !== undefined ? cellOf(row, stat) : undefined;
      const across = stat === NAME_KEY ? undefined : target?.getBoundingClientRect();
      const bottom = box.top + part.clientHeight;
      if (line.top < head.bottom) {
        part.scrollTop -= head.bottom - line.top;
      } else if (line.bottom > bottom) {
        part.scrollTop += Math.min(line.bottom - bottom, line.top - head.bottom);
      }
      if (across === undefined) {
        continue;
      }
      const right = box.left + part.clientWidth;
      const shift =
        across.left < head.right
          ? across.left - head.right
          : across.right > right
            ? Math.min(across.right - right, across.left - head.right)
            : 0;
      if (shift !== 0 && this.#host.kind === "viewer") {
        part.scrollLeft += shift;
      } else if (shift !== 0) {
        this.#offset = part.scrollLeft + shift;
        this.#slide();
      }
    }
    this.#edge();
  }

  /**
   * Each table drawn with the selection, and the [[column details]] of the
   * active cell's row while they are open. A pending wait for the details
   * ends.
   */
  #mark(): void {
    this.#markCells();
    this.#cancelRepeatWait();
    this.#drawDetails();
  }

  /**
   * Draw the selection in each table, by the grid's rules (`markCell`). The
   * [[column details]] do not change. Only the table of the active cell draws
   * the selection, because stat columns and rows have no side of their own.
   * That table points a screen reader at its active cell, as the grid does.
   * The other table points at no cell.
   */
  #markCells(): void {
    const active = this.#selection.active;
    for (const { side, table } of this.#parts) {
      const selection = active?.side === side ? this.#selection : NOTHING;
      for (const heading of table.headings) {
        heading.classList.toggle("picked", pickedColumn(selection, heading.dataset.key ?? ""));
      }
      table.rows().forEach((row, place) => {
        row.classList.toggle("picked", pickedRow(selection, rowAt(place), UNSORTED));
        (Array.from(row.children) as HTMLElement[]).forEach((cell, at) => {
          // A cell that spans stats is marked as the one of them that is active, else selected.
          const keys = statKeys(cell, at);
          const key =
            keys.find((one) => ringedCell(selection, place, one, side)) ??
            keys.find((one) => pickedCell(selection, rowAt(place), one, side, UNSORTED)) ??
            keys.find((one) => pickedColumn(selection, one)) ??
            keys[0]!;
          markCell(cell, selection, rowAt(place), key, side, UNSORTED);
        });
      });
      const ringed =
        active?.side === side
          ? cellOf(table.rows()[active.at.alignment], active.column)
          : undefined;
      pointToActive(
        table.element,
        ringed,
        `stats-${side}-${active?.at.alignment}-${active?.column}`,
      );
    }
  }

  /** The [[column details]] drawn for the active cell's row, or closed. */
  #drawDetails(): void {
    const place = this.#place();
    this.#details.draw(
      this.#open && place >= 0
        ? {
            sides: this.#parts.map(({ side }) => side),
            rows: { left: this.#drawn.left[place], right: this.#drawn.right[place] },
            slot: this.#host.kind === "viewer" ? undefined : this.#slots[place],
            files: { left: this.#host.fileName("left"), right: this.#host.fileName("right") },
          }
        : undefined,
    );
  }

  /** Start the wait after a repeated move, and end the one before it. */
  #waitToSettle(): void {
    this.#cancelRepeatWait();
    this.#repeatWait = this.#clock.setTimeout(() => this.#settleDetails(), REPEAT_WAIT_MS);
  }

  /** End the wait after a repeated move, if one is pending. */
  #cancelRepeatWait(): void {
    if (this.#repeatWait !== undefined) {
      this.#clock.clearTimeout(this.#repeatWait);
      this.#repeatWait = undefined;
    }
  }

  /** After a repeated move, at the key-up or at the end of the wait: show the details of the active cell's column. */
  #settleDetails(): void {
    if (this.#repeatWait !== undefined) {
      this.#mark();
    }
  }

  /** The table of `side`. A viewer's one table is `left`. */
  #tableOf(side: Side): StatsTable {
    return (this.#parts.find((one) => one.side === side) ?? this.#parts[0]!).table;
  }

  /**
   * A click or a double-click on a cell of the table of `side`, as the grid
   * reads it (`clickCell`). It selects and rings that cell, or with Shift the
   * block from the active cell, in this table only. It opens the [[column
   * details]]. A click on a stat's heading goes to `#heading`. A double-click
   * on a heading does nothing more, so Cmd does not remove what its first
   * click added.
   */
  #clicked(event: MouseEvent, side: Side): void {
    const cell = (event.target as Element | null)?.closest?.("td, th") as HTMLElement | null;
    const row = cell?.parentElement;
    const section = row?.parentElement?.tagName;
    if (cell && section === "THEAD") {
      if (event.type === "click") {
        this.#heading(cell.dataset.key ?? NAME_KEY, side, clickOf(event));
      }
      return;
    }
    const place = Number(row?.dataset.at);
    if (!cell || !row || section !== "TBODY" || this.#rowKeys[place] === undefined) {
      return;
    }
    this.#focusSide = side;
    const stat = statKey(cell, Array.from(row.children).indexOf(cell));
    // Cmd on a cell makes no difference, as in the grid.
    const click = { adding: false, extending: event.shiftKey };
    this.#select(clickCell(this.#selection, rowAt(place), stat, side, click, STAT_KEYS, UNSORTED), {
      open: true,
    });
  }

  /**
   * A click with the keys `click` on the heading of `stat` in the table of
   * `side`. It selects the stat columns as the grid's header click does
   * (`clickHeader`). The active cell stays on its row, so the [[column
   * details]] do not change. It goes to this table. It stays in its stat
   * column if that column is still selected. Else it goes to `stat`, else to
   * the first selected stat column. When Cmd+click removes the last stat
   * column, only the active cell stays selected.
   */
  #heading(stat: string, side: Side, click: Click): void {
    const place = this.#place();
    if (place < 0) {
      return;
    }
    this.#focusSide = side;
    const next = clickHeader(this.#selection, stat, click, STAT_KEYS);
    const column = [this.#stat(), stat, ...STAT_KEYS].find((key) => next.columns.has(key));
    this.#select(
      column === undefined || nothingSelected(next)
        ? this.#cellAt(place, this.#stat(), side)
        : { ...next, active: { at: rowAt(place), column, side } },
    );
  }

  /**
   * Make each stat column of a comparison's two tables as wide as the wider of
   * its two sides, so a stat is at the same x on both. The widths of both
   * tables are removed first, then both are measured, then both are set: a
   * read after a write makes the browser lay the page out again, so this
   * order makes one draw cause one layout.
   */
  #match(): void {
    const tables = this.#parts.map(({ table }) => table);
    for (const table of tables) {
      table.unwiden();
    }
    const [left, right] = tables.map((table) => table.widths());
    const widths = left!.map((width, at) => Math.max(width, right![at] ?? 0));
    for (const table of tables) {
      table.widen(widths);
    }
  }

  /**
   * A comparison's side has scrolled. Its sideways scroll sets the shared
   * offset only when the user moved it (`movedByUser` in `cursor.ts`). A
   * side held at its end that the user drags back is obeyed, and the other
   * side comes back too.
   */
  #scrolled(part: HTMLElement): void {
    if (!this.#shown || !movedByUser(part, this.#offset)) {
      return;
    }
    this.#offset = part.scrollLeft;
    this.#slide();
  }

  /**
   * Put a comparison's two sides at the shared offset, each as far as its own
   * width allows. The offset itself is kept inside what the wider side can
   * reach. While the page is hidden its sides measure as empty, so the offset
   * is kept as it is, and put back when the page shows again.
   */
  #slide(): void {
    if (!this.#shown || this.#host.kind === "viewer") {
      return;
    }
    // Both sides measured before either is moved: a read after a write makes
    // the browser lay the page out again.
    const parts = this.#parts.map(({ part }) => part);
    const { offset, lefts } = spread(this.#offset, parts.map(travel));
    this.#offset = offset;
    parts.forEach((part, at) => putAt(part, lefts[at]!));
  }

  /** A viewer's stats rows, one for each column. */
  #viewerRows(columns: readonly Column[]): StatsRow[] {
    const hidden = this.#host.hidden();
    return columns.flatMap((column) => {
      const named = rowColumn(column, "left", hidden);
      return named === undefined
        ? []
        : [statsRow(named, this.#pass.heard({ column: column.key, side: "left" }))];
    });
  }

  /** A comparison's stats rows by column slot, with the marks of the stats that differ. */
  #comparisonRows(columns: readonly Column[]): SideBySide {
    const hidden = this.#host.hidden();
    const slots: Slot[] = columns.map((column) => ({
      left: rowColumn(column, "left", hidden),
      right: rowColumn(column, "right", hidden),
    }));
    const ignored = new Set(columns.filter((column) => column.ignored).map(({ key }) => key));
    return sideBySide(slots, (wanted) => this.#pass.heard(wanted), ignored);
  }

  /** The stats table of `side`, called `name`, in the part `part` that scrolls it. */
  #sidePart(side: Side, name: string, part: HTMLElement): SidePart {
    const table = this.#statsTable(name, side);
    part.append(table.element);
    return { side, table, part };
  }

  /** A stats table called `name`, whose clicks select on `side`. */
  #statsTable(name: string, side: Side): StatsTable {
    const table = new StatsTable(
      name,
      side,
      (named) => this.#host.nameCard(named),
      (mark, spelled) => this.#host.caseCard(mark, spelled),
    );
    // One Tab stop for the whole table, as a pane's grid is: the cells take
    // no focus, and the table points at the active one (`pointToActive`).
    table.element.tabIndex = 0;
    table.element.addEventListener("focus", () => {
      this.#focusSide = side;
      // The keyboard's place is drawn only from [[keyboard focus]], as the grid's is.
      const keyboard = this.#host.keyboardFocus(table.element);
      table.element.classList.toggle("focused", keyboard);
      // Tab to a comparison's other table takes the active cell with it, as in the grid.
      if (keyboard) {
        this.#enter(side);
      }
    });
    table.element.addEventListener("blur", () => table.element.classList.remove("focused"));
    // A double-click does what a click does: it cannot leave the page (ADR-0109).
    table.element.addEventListener("click", (event) => this.#clicked(event, side));
    table.element.addEventListener("dblclick", (event) => this.#clicked(event, side));
    table.element.addEventListener("keyup", () => this.#settleDetails());
    return table;
  }
}

/** The keys an arrow on a table with no row still takes, so the tab does not scroll by them. */
const ARROW_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

/**
 * The keys the selection takes with a modifier held (`selectionKey`): Shift
 * with an arrow, Shift+Space and Ctrl+Space. That rule says which modifiers
 * it takes with each.
 */
const SELECTION_KEYS: ReadonlySet<string> = new Set([...ARROW_KEYS, " "]);

/** Where the stats row at `place` stands: the page has no sort, so both indices are its place. */
function rowAt(place: number): RowAt {
  return { alignment: place, sorted: place };
}

/**
 * The stat key (`STAT_KEYS`) of `cell`, the cell at `at` in its row: its
 * `data-key`, or, in the empty row of a slot this side does not have, its place.
 */
function statKey(cell: HTMLElement, at: number): string {
  return cell.dataset.key ?? STAT_KEYS[at] ?? NAME_KEY;
}

/**
 * The stat keys of `cell`, the cell at `at` in its row: its own key, and the
 * keys of the stats after it that it spans. A failed row draws one cell across
 * its stats (`colspan`, `stats-table.ts`).
 */
function statKeys(cell: HTMLElement, at: number): readonly string[] {
  const from = STAT_KEYS.indexOf(statKey(cell, at));
  return STAT_KEYS.slice(from, from + Number(cell.getAttribute("colspan") ?? 1));
}

/** The cell of `row` that holds the stat `key`, or nothing where there is no `row`. */
function cellOf(row: HTMLElement | undefined, key: string): HTMLElement | undefined {
  return row === undefined
    ? undefined
    : (Array.from(row.children) as HTMLElement[]).find((cell, at) =>
        statKeys(cell, at).includes(key),
      );
}

/** A column as one side's stats table names it, or nothing where that side does not have it. */
function rowColumn(column: Column, side: Side, hidden: ReadonlySet<string>): RowColumn | undefined {
  const type = typeOn(column, side);
  return type === null
    ? undefined
    : { key: column.key, name: headerName(column, side), type, hidden: hidden.has(column.key) };
}

/**
 * `lines` as the text Excel and LibreOffice paste, as the engine writes the
 * grid's copy (`tab_separated` in `copying.py`): a tab between the cells of a
 * line, a carriage return and a line feed after each line, and a cell that
 * holds a tab, a line break or a double quote in double quotes, each double
 * quote doubled. With no cells in a line, nothing, as the engine's.
 *
 * shortcut: a copy of the engine's rule, not a call to it, because the page
 * holds the stats and the engine does not; when the grid's copy form changes,
 * change this too, or send the stats to the engine to write.
 */
function tabSeparated(lines: readonly (readonly string[])[]): string {
  if (lines.every((line) => line.length === 0)) {
    return "";
  }
  const quoted = (cell: string) =>
    /[\t\r\n"]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
  return lines.map((line) => `${line.map(quoted).join("\t")}\r\n`).join("");
}
