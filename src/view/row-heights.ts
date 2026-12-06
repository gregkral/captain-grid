/**
 * How tall each row of the virtual grid is, and so where each one starts (ADR-0059).
 *
 * A row is `base` pixels until it has been drawn and measured, and never more
 * than `most`. Only what a measured row adds over `base` is stored, in an
 * indexed sum, so a row's top is a logarithm's worth of additions over half a
 * million rows rather than a walk down all of them.
 */
export class RowHeights {
  #base = 0;
  #most = 0;
  /** Each row's measured height, or 0 for one still at `base`. */
  #values = new Float64Array();
  /** The indexed sum of what each measured row adds over `base`. */
  #tree = new Float64Array();

  /** `rows` rows, all at `base`, none to be measured taller than `most`. */
  reset(rows: number, base: number, most: number): void {
    this.#base = base;
    this.#most = most;
    this.#values = new Float64Array(rows);
    this.#tree = new Float64Array(rows + 1);
  }

  /** The grid grown or shrunk at its end, the rows still in it keeping their heights. */
  resize(rows: number): void {
    if (rows === this.#values.length) {
      return;
    }
    const values = new Float64Array(rows);
    values.set(this.#values.subarray(0, rows));
    this.#rebuild(values);
  }

  /**
   * `count` rows put in at `row`, or taken out from it when `count` is negative:
   * a run opened or closed. The rows after it keep the heights they were
   * measured at, at their new places.
   */
  splice(row: number, count: number): void {
    if (count === 0) {
      return;
    }
    const at = Math.min(Math.max(row, 0), this.length);
    const kept = count < 0 ? Math.min(at - count, this.length) : at;
    const values = new Float64Array(Math.max(this.length + count, at));
    values.set(this.#values.subarray(0, at));
    values.set(this.#values.subarray(kept), Math.max(at + count, at));
    this.#rebuild(values);
  }

  get length(): number {
    return this.#values.length;
  }

  get total(): number {
    return this.top(this.length);
  }

  height(row: number): number {
    return this.#values[row] || this.#base;
  }

  /** The pixel `row` starts at: every row above it, measured or not. */
  top(row: number): number {
    let index = Math.min(Math.max(row, 0), this.length);
    let total = index * this.#base;
    while (index > 0) {
      total += this.#tree[index]!;
      index -= index & -index;
    }
    return total;
  }

  /** The row containing `pixel`, clamped to the grid's first and last rows. */
  at(pixel: number): number {
    if (this.length === 0 || pixel <= 0) {
      return 0;
    }
    if (pixel >= this.total) {
      return this.length - 1;
    }
    let index = 0;
    let sum = 0;
    let bit = 1;
    while (bit << 1 <= this.length) {
      bit <<= 1;
    }
    for (; bit !== 0; bit >>= 1) {
      const next = index + bit;
      if (next <= this.length && next * this.#base + sum + this.#tree[next]! <= pixel) {
        index = next;
        sum += this.#tree[next]!;
      }
    }
    return Math.min(index, this.length - 1);
  }

  /** Measure `row` at `height`, held between `base` and `most`; whether that changed it. */
  set(row: number, height: number): boolean {
    if (row < 0 || row >= this.length) {
      return false;
    }
    const next = Math.max(this.#base, Math.min(Math.ceil(height), this.#most));
    const previous = this.height(row);
    if (previous === next) {
      return false;
    }
    this.#values[row] = next;
    this.#add(row, next - previous);
    return true;
  }

  /** The rows a viewport `top` pixels down covers, with `overscan` either side. */
  range(top: number, viewport: number, overscan: number): { first: number; last: number } {
    if (this.length === 0) {
      return { first: 0, last: 0 };
    }
    const first = Math.max(this.at(top) - overscan, 0);
    const last = Math.min(this.at(top + viewport) + 1 + overscan, this.length);
    return { first, last: Math.max(first, last) };
  }

  #rebuild(values: Float64Array<ArrayBuffer>): void {
    this.#values = values;
    this.#tree = new Float64Array(values.length + 1);
    for (let row = 0; row < values.length; row += 1) {
      if (values[row]) {
        this.#add(row, values[row]! - this.#base);
      }
    }
  }

  #add(row: number, delta: number): void {
    if (delta === 0) {
      return;
    }
    for (let index = row + 1; index < this.#tree.length; index += index & -index) {
      this.#tree[index] += delta;
    }
  }
}
