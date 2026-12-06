/**
 * Which characters of a changed cell changed: the part of `Acme Metals1` that
 * is not in `Acme Metals`, and the point in `Acme Metals` where it is missing.
 *
 * Worked out in the view, over the two strings the window already carries for
 * a changed cell, so a screenful costs a screenful of short string diffs and
 * the engine is not asked anything. The diff is Myers' over graphemes, after
 * the common start and end are set aside, which is the whole diff for the
 * ordinary one-place edit.
 *
 * A cell is left marked whole — `null` here — where marking the characters
 * would say less than the whole-cell mark does:
 *
 * - **Longer than `MAX_LENGTH` graphemes** on either side. Past that a value is
 *   a sentence or a blob rather than a name or a code, and the diff's cost
 *   grows with its length; the cell's own fill already says it changed.
 * - **Sharing less than half of the longer value.** `Smith` against `Jones`, or
 *   a value against an empty cell, is a replacement, and marking every
 *   character of it says nothing the fill does not. The same rule caps the
 *   diff's work: two values that share half the longer one differ by at most
 *   the shorter one's length in edits, so the grid's search stops there.
 * - **More than `MAX_STRETCHES` changed places.** A confetti of fragments is
 *   harder to read than one mark.
 *
 * What that costs, from `make characters-cost` (2026-09-30, an M-series Mac):
 * painting a screen of 40 rows × 12 changed cells took 0.07 ms before and
 * 0.42 ms marked when each cell has one character added, and 16 ms at worst,
 * when every cell is `MAX_LENGTH` graphemes long and shares too little to be
 * marked. A scroll paints only the rows coming into view, so even that worst
 * screen adds about 0.4 ms to a frame for each of those rows. At 200 graphemes
 * the worst screen took 66 ms, which is why the limit is 100.
 *
 * A caller that shows one pair, as the value peek does, passes its own
 * `Bounds`: a longer limit, a cap on the edits the search tries, and whether a
 * pair that shares little is still marked. The grid's calls pass none and get
 * `GRID`. A caller's `edits` caps its search instead.
 *
 * No DOM, as `entries.ts` is not.
 */

/** A stretch of one side's text, and whether it changed. A changed stretch with no text is a gap: the other side has characters here. */
export type Stretch = { text: string; changed: boolean };

/** The longest value, in graphemes, whose changed characters are marked. */
export const MAX_LENGTH = 100;

/** The most places a cell may have changed in and still be marked by the character. */
export const MAX_STRETCHES = 3;

/**
 * How far the diff goes before it leaves a pair unmarked (`null`).
 *
 * - `length`: the longest value, in graphemes, on either side.
 * - `edits`: the most insertions and deletions the search tries. The work is at
 *   most the two lengths times this, and the memory its square, so a long
 *   value with a low cap stays cheap.
 * - `markAny`: whether a pair that shares less than half of the longer value, or
 *   changed in more than `MAX_STRETCHES` places, is still marked.
 */
export type Bounds = { length: number; edits: number; markAny: boolean };

/** The grid's bounds, which also hold the search to the shorter value's length. */
const GRID: Bounds = { length: MAX_LENGTH, edits: MAX_LENGTH, markAny: false };

/** One segmenter for every cell, since making one is the dear part. */
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** What changed between `left` and `right`, on each side; null where the cell is better marked whole. */
export function changedCharacters(
  left: string,
  right: string,
  bounds: Bounds = GRID,
): { left: Stretch[]; right: Stretch[] } | null {
  const a = split(left);
  const b = split(right);
  if (Math.max(a.length, b.length) > bounds.length) {
    return null;
  }
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start += 1;
  }
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end += 1;
  }
  const middle = script(
    a.slice(start, a.length - end),
    b.slice(start, b.length - end),
    bounds.markAny ? bounds.edits : Math.min(bounds.edits, a.length, b.length),
  );
  if (middle === null) {
    return null;
  }
  const ops: Op[] = [
    ...a.slice(0, start).map((text): Op => ({ kind: "same", text })),
    ...middle,
    ...a.slice(a.length - end).map((text): Op => ({ kind: "same", text })),
  ];
  return sides(ops, bounds.markAny ? null : Math.max(a.length, b.length));
}

/**
 * A value's graphemes, so an accent or an emoji is never cut in two. Printable
 * ASCII is one grapheme to a character and is split as it stands, which is most
 * cells and several times cheaper than segmenting.
 */
function split(text: string): string[] {
  return /^[\x20-\x7e]*$/.test(text)
    ? text.split("")
    : Array.from(graphemes.segment(text), (each) => each.segment);
}

/**
 * Room for every step's reach at the grid's limit: step `d` holds `2d + 1`
 * diagonals from `d²`, and the steps up to `MAX_LENGTH` fill
 * `(MAX_LENGTH + 1)²`. A step past that gets its own array, so a caller's
 * higher cap costs only the steps its pair takes.
 */
const TRACE = new Int32Array((MAX_LENGTH + 1) ** 2);

/** One step of an edit script: a grapheme both sides have, or one only the left or only the right has. */
type Op = { kind: "same" | "left" | "right"; text: string };

/**
 * Myers' shortest edit script from `a` to `b`, or null when it takes more than
 * `limit` insertions and deletions.
 */
function script(a: string[], b: string[], limit: number): Op[] | null {
  const n = a.length;
  const m = b.length;
  // Every grapheme one side has over the other is an edit, whatever else is.
  if (Math.abs(n - m) > limit) {
    return null;
  }
  const offset = limit + 1;
  const reach = new Int32Array(2 * limit + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= limit; d += 1) {
    // Only the diagonals step `d` can read, which is all the walk back needs,
    // held in one buffer for every cell rather than an array a step.
    trace.push(
      d <= MAX_LENGTH ? TRACE.subarray(d * d, d * d + 2 * d + 1) : new Int32Array(2 * d + 1),
    );
    trace[d].set(reach.subarray(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && reach[offset + k - 1] < reach[offset + k + 1])
          ? reach[offset + k + 1]
          : reach[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      reach[offset + k] = x;
      if (x >= n && y >= m) {
        return backtrack(a, b, trace);
      }
    }
  }
  return null;
}

/** The script Myers' search found, read back from the furthest reach it recorded at each step. */
function backtrack(a: string[], b: string[], trace: Int32Array[]): Op[] {
  const ops: Op[] = [];
  let x = a.length;
  let y = b.length;
  for (let d = trace.length - 1; d >= 0; d -= 1) {
    // Step `d`'s reach, held from diagonal `-d`. Step 0 came from the start.
    const reach = trace[d];
    const k = x - y;
    const before = k === -d || (k !== d && reach[d + k - 1] < reach[d + k + 1]) ? k + 1 : k - 1;
    const fromX = d === 0 ? 0 : reach[d + before];
    const fromY = d === 0 ? 0 : fromX - before;
    while (x > fromX && y > fromY) {
      x -= 1;
      y -= 1;
      ops.push({ kind: "same", text: a[x] });
    }
    if (d > 0) {
      if (x === fromX) {
        y -= 1;
        ops.push({ kind: "right", text: b[y] });
      } else {
        x -= 1;
        ops.push({ kind: "left", text: a[x] });
      }
    }
  }
  return ops.reverse();
}

/**
 * The script as what each side draws. A run of edits is one changed place: what
 * the left lost is marked on the left and what the right gained on the right,
 * and a side with nothing in the run gets a gap where the other has text.
 *
 * `longer` is the longer value's length: the shared graphemes must be half of
 * it, and the changes in no more than `MAX_STRETCHES` places. Null marks any pair.
 */
function sides(ops: Op[], longer: number | null): { left: Stretch[]; right: Stretch[] } | null {
  const left: Stretch[] = [];
  const right: Stretch[] = [];
  let places = 0;
  let shared = 0;
  let at = 0;
  while (at < ops.length) {
    if (ops[at].kind === "same") {
      let text = "";
      while (at < ops.length && ops[at].kind === "same") {
        text += ops[at].text;
        shared += 1;
        at += 1;
      }
      left.push({ text, changed: false });
      right.push({ text, changed: false });
      continue;
    }
    let lost = "";
    let gained = "";
    while (at < ops.length && ops[at].kind !== "same") {
      if (ops[at].kind === "left") {
        lost += ops[at].text;
      } else {
        gained += ops[at].text;
      }
      at += 1;
    }
    left.push({ text: lost, changed: true });
    right.push({ text: gained, changed: true });
    places += 1;
  }
  // No place at all where the engine called the cell changed: two values that
  // draw alike, as a date and the text spelling it, so there is nothing to mark.
  if (places === 0 || (longer !== null && (places > MAX_STRETCHES || shared * 2 < longer))) {
    return null;
  }
  return { left, right };
}
