/**
 * What a [[value peek]] draws: the full text of one cell, or of the two sides
 * of a comparison's row, as it is held (ADR-0068).
 *
 * As it is held means three things the grid's cell does not show. Line breaks
 * are kept, one line each. Whitespace at the start or the end of a value is
 * marked, since a hidden space is often what makes two values differ. And a
 * [[nested column]]'s JSON is laid out over lines, so its structure reads.
 *
 * In a comparison, the characters that changed between a changed row's two
 * values are marked as well, by the character diff the grid's cells use, with
 * the value peek's own `BOUNDS`.
 *
 * A loop over the characters of one value, not over a column, so ADR-0015 does
 * not apply. No DOM: `main.ts` draws what this returns.
 */
import { changedCharacters } from "./characters.ts";
import type { Bounds, Stretch } from "./characters.ts";
import type { Painted } from "./entries.ts";
import type { ColumnType } from "../engine/viewer.ts";
import { numeric } from "./grid.ts";
import type { PaneSide } from "./grid.ts";

/**
 * How far the value peek marks a pair: values of up to 10,000 characters, a pair
 * that shares little still marked, and at most 1,000 edits. At that cap the
 * worst pair of 10,000 graphemes takes 3.5 ms and 4 MB to give up; 2,000 edits
 * took 13 ms.
 */
const BOUNDS: Bounds = { length: 10_000, edits: 1_000, markAny: true };

/**
 * One stretch of a line. `space` is whitespace at the start or end of the
 * value; `break` is a line break there or a changed one, which has no text of
 * its own to mark; `gap` is the point where the other side has characters this
 * one lacks; `word` stands for a value that is not text (*null*, *unreadable*),
 * and `empty` for the empty string. `changed` is a character the other side
 * does not have.
 */
export type PeekPiece = {
  text: string;
  kind: "text" | "space" | "break" | "gap" | "word" | "empty";
  changed: boolean;
};

export type PeekLine = PeekPiece[];

/** One side's value, ready to draw. */
export type PeekSide = { side: PaneSide; lines: PeekLine[] };

/**
 * One cell of the row the value peek is for, as the grid drew it, and its
 * column's type on that side: a nested column's JSON is laid out, and a number,
 * which the grid draws grouped (ADR-0106), is shown without its groups.
 */
export type PeekCell = { side: PaneSide; cell: Painted; type: ColumnType | null };

/**
 * What the value peek draws: each side's lines, and whether a changed pair was
 * too long, or changed too much, to mark here.
 */
export type Peek = { sides: PeekSide[]; tooLong: boolean };

/**
 * Each side that has a value, in the order given: left above right. The side an
 * [[orphan row]] is missing from, or a column only one side has, is left out,
 * so the value peek never shows an empty other side.
 *
 * A pair the engine calls changed, both sides text, has its changed characters
 * marked. Past `BOUNDS` both sides are shown unmarked, and `tooLong` says so.
 */
export function peekOf(cells: readonly PeekCell[]): Peek {
  const shown = cells
    .filter(({ cell }) => cell.mark !== "void")
    .map(({ side, cell, type }) => ({
      side,
      cell,
      text: cell.missing || cell.mark === "unreadable" ? cell.text : held(cell.text, type),
    }));
  const [left, right] = shown;
  const paired =
    shown.length === 2 &&
    shown.every(({ cell }) => cell.mark === "diffcell" && !cell.missing) &&
    left!.text !== right!.text;
  // Counted in code units first, so a value of megabytes is not cut into
  // graphemes only to be found too long.
  const short = shown.every(({ text }) => text.length <= BOUNDS.length);
  const stretches = paired && short ? changedCharacters(left!.text, right!.text, BOUNDS) : null;
  return {
    sides: shown.map(({ side, cell, text }, at) => ({
      side,
      lines: peekLines(cell, text, stretches && (at === 0 ? stretches.left : stretches.right)),
    })),
    tooLong: paired && stretches === null,
  };
}

/**
 * A drawn value as it is held: a nested column's JSON laid out, and a number
 * without the groups the grid draws. The engine groups only a number column's
 * text, and that text has no comma of its own, so each comma is a group's.
 */
function held(drawn: string, type: ColumnType | null): string {
  if (type === "nested") {
    return layOut(drawn);
  }
  // shortcut: every comma is taken as a group's, which is wrong for a number
  // drawn with a comma decimal; when ADR-0057's comma decimal is grouped, take
  // the value from the engine without groups instead.
  return numeric(type) ? drawn.replaceAll(",", "") : drawn;
}

/** One value's lines, its changed stretches marked where it has them. */
function peekLines(cell: Painted, text: string, stretches: Stretch[] | null): PeekLine[] {
  if (cell.missing || cell.mark === "unreadable") {
    return [[{ text, kind: "word", changed: false }]];
  }
  if (text === "") {
    return [[{ text: "", kind: "empty", changed: false }]];
  }
  return marked(text, stretches ?? []);
}

/**
 * The text cut into lines, its leading and trailing whitespace marked, and the
 * `stretches` the character diff found changed.
 */
function marked(value: string, stretches: readonly Stretch[]): PeekLine[] {
  const lead = /^\s*/.exec(value)![0].length;
  // A value of whitespace alone is all lead.
  const trail = Math.max(lead, value.length - /\s*$/.exec(value)![0].length);
  // Each code unit's change, and the points where the other side has more.
  const changed = new Uint8Array(value.length);
  const gaps = new Set<number>();
  let offset = 0;
  for (const stretch of stretches) {
    if (stretch.changed && stretch.text === "") {
      gaps.add(offset);
    } else if (stretch.changed) {
      changed.fill(1, offset, offset + stretch.text.length);
    }
    offset += stretch.text.length;
  }
  const kind = (at: number): "space" | "text" => (at < lead || at >= trail ? "space" : "text");
  const lines: PeekLine[] = [];
  const breaks = /\r\n|\r|\n/g;
  let start = 0;
  for (;;) {
    const found = breaks.exec(value);
    const end = found ? found.index : value.length;
    const line: PeekLine = [];
    // One piece for each run of code units alike in kind and in change.
    let from = start;
    for (let at = start; at <= end; at += 1) {
      const differs =
        at === end || gaps.has(at) || kind(at) !== kind(from) || changed[at] !== changed[from];
      if (differs && at > from) {
        line.push({ text: value.slice(from, at), kind: kind(from), changed: changed[from] === 1 });
        from = at;
      }
      if (gaps.has(at)) {
        line.push({ text: "", kind: "gap", changed: true });
      }
    }
    if (found && (end < lead || end >= trail || changed[end] === 1)) {
      line.push({ text: "", kind: "break", changed: changed[end] === 1 });
    }
    lines.push(line);
    if (!found) {
      return lines;
    }
    start = end + found[0].length;
  }
}

/**
 * JSON laid out over lines, two spaces a level, its tokens kept as written.
 *
 * Not `JSON.parse` and `JSON.stringify`: a number past a double's precision
 * would come back with other digits, and the value peek shows what the file
 * holds. Text that is not JSON is given back as it is.
 */
export function layOut(json: string): string {
  let out = "";
  let depth = 0;
  let quoted = false;
  const line = (): string => "\n" + "  ".repeat(depth);
  for (let at = 0; at < json.length; at += 1) {
    const char = json[at]!;
    if (quoted) {
      out += char;
      if (char === "\\") {
        at += 1;
        out += json[at] ?? "";
      } else if (char === '"') {
        quoted = false;
      }
      continue;
    }
    if (/\s/.test(char)) {
      continue;
    }
    if (char === "{" || char === "[") {
      let next = at + 1;
      while (next < json.length && /\s/.test(json[next]!)) {
        next += 1;
      }
      // An empty object or list stays on its line.
      if (json[next] === (char === "{" ? "}" : "]")) {
        out += json[at]! + json[next]!;
        at = next;
        continue;
      }
      depth += 1;
      out += char + line();
    } else if (char === "}" || char === "]") {
      depth -= 1;
      if (depth < 0) {
        return json;
      }
      out += line() + char;
    } else if (char === ",") {
      out += "," + line();
    } else if (char === ":") {
      out += ": ";
    } else {
      out += char;
      quoted = char === '"';
    }
  }
  return quoted || depth !== 0 ? json : out;
}
