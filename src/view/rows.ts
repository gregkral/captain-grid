/**
 * The rows the grid actually draws, which are the lens's rows plus the ones the
 * user has expanded.
 *
 * ADR-0012 leaves the front end with two coordinate spaces — a [[position]] in
 * what the lens shows, and a row's place in the full alignment — and
 * expanding a [[collapsed run]] in place quietly adds a third: the marker at
 * position 40 becomes the 1,200 rows it stood for, so the entry at position 41
 * is now the 1,241st thing on screen. Every question the grid asks is asked in
 * that third space, and this is the only place that knows how it maps onto the
 * other two.
 *
 * An expansion opens *under* its marker rather than replacing it, so a run of
 * `n` rows adds `n` rows to the view and the marker stays put. That is what
 * gives an opened run somewhere to be closed from: a run the user opened by
 * accident on a million-row file would otherwise have no way back. Expansions
 * are few — a user opens the ones they are reading — so they are held in one
 * array kept in position order, and a lookup is a bisection over it rather than
 * a walk over the file.
 *
 * The engine is asked for the expanded rows through the whole-file lens with the
 * same sort, where a position *is* a sorted index — the alignment index itself
 * while nothing is sorted (ADR-0012) — which is why that is the only thing an
 * expanded row needs to say about itself. Under a sort a run's rows are
 * consecutive in the sorted order and not in the alignment, so the alignment
 * index would name the wrong rows.
 */

/** What one drawn row turns out to be. */
export type Place =
  /** An entry of the lens's own window, at this position. */
  | { kind: "entry"; position: number }
  /** A row of an expanded run, named by its place in the sorted full alignment. */
  | { kind: "aligned"; sortedIndex: number };

/** One expanded run, and where it landed. */
type Expanded = {
  /** The position the marker sat at, in the lens's coordinates. */
  position: number;
  /** The first row it hid, as a sorted index, which is where its window is asked for. */
  sortedIndex: number;
  rows: number;
  /** How many rows every earlier expansion added before this one. */
  shift: number;
};

export class ViewRows {
  #total = 0;
  #expanded: Expanded[] = [];

  /** Start again on `total` entries, with nothing expanded. */
  reset(total: number): void {
    this.#total = total;
    this.#expanded = [];
  }

  /**
   * The lens turned out to have this many entries, with what is open left open.
   *
   * `reset` is the other one, and the difference is the whole point: a window
   * arriving is news about the size of the lens, and a lens changing is news
   * about which rows exist at all.
   */
  resize(total: number): void {
    this.#total = total;
  }

  /** How many rows the grid has to draw. */
  get height(): number {
    return this.#total + this.#added;
  }

  /** Whether the marker at this position has been opened. */
  expanded(position: number): boolean {
    return this.#find(position)?.position === position;
  }

  /**
   * Open the marker at `position`, showing the `rows` rows from `sortedIndex`.
   *
   * Opening one that is already open is not an error and changes nothing, so a
   * double click on the same marker is a click.
   */
  expand(position: number, sortedIndex: number, rows: number): void {
    if (rows <= 0 || this.expanded(position)) {
      return;
    }
    this.#expanded.push({ position, sortedIndex, rows, shift: 0 });
    this.#expanded.sort((one, other) => one.position - other.position);
    this.#reshift();
  }

  /**
   * The rows the opened runs show, each run as the first and last sorted index
   * it holds — the whole-file lens's own positions, which a copy asks for them by.
   */
  opened(): [number, number][] {
    return this.#expanded.map((run) => [run.sortedIndex, run.sortedIndex + run.rows - 1]);
  }

  /** Close it again, putting the marker back. */
  collapse(position: number): void {
    this.#expanded = this.#expanded.filter((run) => run.position !== position);
    this.#reshift();
  }

  /** What the grid draws at `row`, or nothing when `row` is past the end. */
  at(row: number): Place | undefined {
    if (row < 0 || row >= this.height) {
      return undefined;
    }
    const run = this.#find(row, (one) => one.position + one.shift);
    if (!run) {
      return { kind: "entry", position: row };
    }
    const start = run.position + run.shift;
    if (row === start) {
      return { kind: "entry", position: run.position };
    }
    if (row <= start + run.rows) {
      return {
        kind: "aligned",
        sortedIndex: run.sortedIndex + (row - start - 1),
      };
    }
    return { kind: "entry", position: row - (run.shift + run.rows) };
  }

  /**
   * Which lens position the row at `row` belongs to — what a seek starts from.
   *
   * A row of an opened run has no position of its own, so it answers with its
   * marker's: that run is one entry as far as the lens is concerned, and the
   * difference before or after it is the same one either way.
   */
  positionFor(row: number): number {
    const place = this.at(row);
    if (!place) {
      return 0;
    }
    return place.kind === "entry" ? place.position : this.#runAt(row).position;
  }

  /** Which row a lens position is drawn at — what a scroll to a position needs. */
  rowFor(position: number): number {
    const run = this.#find(position);
    if (!run) {
      return position;
    }
    const start = run.position + run.shift;
    return run.position === position ? start : position + run.shift + run.rows;
  }

  /** The expansion whose rows the drawn row `row` falls inside. */
  #runAt(row: number): Expanded {
    const run = this.#find(row, (one) => one.position + one.shift);
    if (!run) {
      // `at` has already said this row belongs to a run, and only a run can
      // have put it there, so there is one.
      throw new Error(`no expanded run holds row ${row}`);
    }
    return run;
  }

  get #added(): number {
    const last = this.#expanded[this.#expanded.length - 1];
    return last ? last.shift + last.rows : 0;
  }

  /** The last expansion at or before `value`, measured by `of`. */
  #find(
    value: number,
    of: (run: Expanded) => number = (run) => run.position,
  ): Expanded | undefined {
    let low = 0;
    let high = this.#expanded.length - 1;
    let found: Expanded | undefined;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (of(this.#expanded[middle]) <= value) {
        found = this.#expanded[middle];
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return found;
  }

  #reshift(): void {
    let shift = 0;
    for (const run of this.#expanded) {
      run.shift = shift;
      shift += run.rows;
    }
  }
}
