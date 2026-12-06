/**
 * The [[filter match]]es in the cells on screen: the text a [[filter]]'s
 * [[search term]]s and `~` conditions matched, so the user sees why a row is shown.
 *
 * The engine decides which rows the filter lets through and never says where
 * in a row it looked; this says it again over only the cells drawn, from the
 * tree the webview already holds, by the engine's own rule — case ignored,
 * over the drawn text, taken literally, a missing value never — so a search
 * term is looked for in every column and a `~` only in its own. A condition of
 * any other operator matches a whole value rather than text within it, so it
 * lights nothing, and neither does anything under a `not`, which is why a row
 * is not there.
 *
 * A number cell is drawn as a [[grouped number]], and the engine finds it by
 * that text and by its text without groups (ADR-0106). So in a number cell a
 * term without a `,` is also lit across the commas between its digits:
 * `100123` lights all of `100,123`.
 *
 * No DOM, as `filtering.ts` is not.
 */
import type { FilterNode } from "../engine/viewer.ts";
import type { Stretch } from "./characters.ts";
import type { Painted } from "./entries.ts";

/** The patterns a filter looks for: in every column, and in one column by its key. */
export type Patterns = {
  everywhere: RegExp[];
  within: ReadonlyMap<string, RegExp[]>;
};

/** What a filter looks for in a cell, and in a number cell, which is drawn grouped. */
export type LookingFor = Patterns & { numbers: Patterns };

/** A stretch of a cell's text, and whether the filter matched it. */
export type Part = { text: string; hit: boolean };

/**
 * A piece of a changed cell as it is drawn: a stretch of its text, or a match
 * ringed whole round the stretches it takes in.
 */
export type Piece = Stretch | { ring: Stretch[] };

/** What `tree` looks for in a cell, each pattern compiled once for every cell it is tried on. */
export function lookingFor(tree: FilterNode | null): LookingFor {
  return { ...patterns(tree, pattern), numbers: patterns(tree, numberPattern) };
}

/** What `tree` looks for in a cell, each text made a pattern by `compiled`. */
function patterns(tree: FilterNode | null, compiled: (text: string) => RegExp): Patterns {
  const everywhere: RegExp[] = [];
  const within = new Map<string, RegExp[]>();
  // Under a `not`, a match is why a row is absent, not why it is shown.
  const walk = (node: FilterNode, negated: boolean): void => {
    if (node.kind === "not") {
      walk(node.of, !negated);
    } else if (node.kind === "term") {
      if (!negated) {
        everywhere.push(compiled(node.text));
      }
    } else if (node.kind === "condition") {
      if (!negated && node.op === "~" && typeof node.value === "string" && node.value !== "") {
        within.set(node.column, [...(within.get(node.column) ?? []), compiled(node.value)]);
      }
    } else {
      for (const each of node.of) {
        walk(each, negated);
      }
    }
  };
  if (tree !== null) {
    walk(tree, false);
  }
  return { everywhere, within };
}

/**
 * A cell's text in the column keyed `key`, cut into what `looking` matched and
 * what it did not. Overlapping matches — two terms, or one term twice as `aa`
 * in `aaa` — are one stretch. A missing value is drawn as polars' word for it,
 * which is not a value, so nothing in it is matched. A number cell, one of an
 * integer or float column, is looked in by a `LookingFor`'s `numbers`.
 */
export function matched(
  looking: Patterns,
  key: string,
  cell: Pick<Painted, "text" | "missing">,
): Part[] {
  const { text } = cell;
  const tried = cell.missing ? [] : [...looking.everywhere, ...(looking.within.get(key) ?? [])];
  const spans: Array<[number, number]> = [];
  for (const sought of tried) {
    sought.lastIndex = 0;
    for (let found = sought.exec(text); found !== null; found = sought.exec(text)) {
      spans.push([found.index, found.index + found[0].length]);
      // One character on, so a match overlapping this one is found too: a
      // whole character, since with `u` an index inside a surrogate pair is
      // moved back to its start and the same match found again forever.
      sought.lastIndex = found.index + (text.codePointAt(found.index)! > 0xffff ? 2 : 1);
    }
  }
  spans.sort((one, other) => one[0] - other[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of spans) {
    const last = merged.at(-1);
    if (last !== undefined && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  const parts: Part[] = [];
  let at = 0;
  for (const [start, end] of merged) {
    if (start > at) {
      parts.push({ text: text.slice(at, start), hit: false });
    }
    parts.push({ text: text.slice(start, end), hit: true });
    at = end;
  }
  if (at < text.length || parts.length === 0) {
    parts.push({ text: text.slice(at), hit: false });
  }
  return parts;
}

/**
 * A changed cell's `stretches` with its matched `parts` ringed: each match one
 * ring round its whole extent, the changed stretches inside it kept, so the
 * cell says both why its row is shown and what changed. The two cut the same
 * text, `parts` from `matched`. A gap is a point between characters, inside a
 * ring only where the match runs on past it on both sides.
 */
export function ringMatches(parts: Part[], stretches: Stretch[]): Piece[] {
  const spans: Array<[number, number]> = [];
  let at = 0;
  for (const part of parts) {
    if (part.hit) {
      spans.push([at, at + part.text.length]);
    }
    at += part.text.length;
  }
  if (spans.length === 0) {
    return stretches;
  }
  const pieces: Piece[] = [];
  let ring: Stretch[] | null = null;
  let span = 0;
  at = 0;
  const put = (stretch: Stretch, inside: boolean): void => {
    if (!inside) {
      ring = null;
      pieces.push(stretch);
    } else if (ring === null) {
      ring = [stretch];
      pieces.push({ ring });
    } else {
      ring.push(stretch);
    }
  };
  // The first span that does not end at or before `at`, or undefined past the last.
  const next = (): [number, number] | undefined => {
    while (span < spans.length && spans[span][1] <= at) {
      span += 1;
    }
    return spans[span];
  };
  for (const stretch of stretches) {
    const from = at;
    const end = at + stretch.text.length;
    if (stretch.text === "") {
      put(stretch, (next()?.[0] ?? at) < at);
      continue;
    }
    // Cut at every edge of a span that falls inside the stretch.
    while (at < end) {
      const [start, stop] = next() ?? [end, end];
      const inside = start <= at;
      const upTo = Math.min(end, inside ? stop : start);
      put({ text: stretch.text.slice(at - from, upTo - from), changed: stretch.changed }, inside);
      at = upTo;
    }
  }
  return pieces;
}

/** `text` looked for literally with case ignored, as the engine's `(?i)` and escaped term. */
export function pattern(text: string): RegExp {
  return new RegExp(escaped(text), "giu");
}

/**
 * `text` looked for in a [[grouped number]]: as `pattern`, and a term without a
 * `,` also across a comma between two of its digits, which finds in the
 * grouped text what the engine finds in the text without groups. A term with
 * a `,` is looked for as typed, as the engine looks for it.
 */
function numberPattern(text: string): RegExp {
  const literal = escaped(text);
  return new RegExp(
    text.includes(",") ? literal : literal.replace(/(?<=[0-9])(?=[0-9])/g, ",?"),
    "giu",
  );
}

/** `text` with each character a regular expression reads as syntax escaped, so all of it is literal. */
function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}
