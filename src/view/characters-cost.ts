/**
 * What marking the changed characters costs a screenful: `make characters-cost`.
 *
 * Paints 40 rows of 12 changed cells — a screen of nothing but changed cells —
 * as text columns, which are marked by the character, and as number columns,
 * which are not and so are what painting cost before. The unrelated 100-grapheme
 * values are the worst a cell can ask of the diff: long enough to be tried and
 * sharing too little to be marked, found only when the search runs out.
 */
import { paintRow } from "./entries.ts";
import type { Entry } from "./entries.ts";
import type { Column, ColumnType } from "./messages.ts";
import { MAX_LENGTH } from "./characters.ts";

const ROWS = 40;
const COLUMNS = 12;
const ROUNDS = 20;

/** The same letters on every run, so two runs are measuring the same work. */
let seed = 1;
function letters(length: number): string {
  let made = "";
  for (let at = 0; at < length; at += 1) {
    seed = (seed * 48271) % 2147483647;
    made += "abcdefghijklmnopqrstuvwxyz "[seed % 27];
  }
  return made;
}

function column(at: number, type: ColumnType): Column {
  return {
    key: `c${at}`,
    name: `c${at}`,
    left_name: `c${at}`,
    right_name: `c${at}`,
    left_index: at,
    right_index: at,
    status: "unchanged",
    ignored: false,
    left_longest: [],
    right_longest: [],
    left_type: type,
    right_type: type,
    left_unreadable: null,
    right_unreadable: null,
  };
}

function screen(pair: () => [string, string]): Entry[] {
  return Array.from({ length: ROWS }, (_, row) => {
    const entry: Entry = {
      position: row,
      alignment_index: row,
      sorted_index: row,
      collapsed_rows: null,
      left_index: row,
      right_index: row,
      status: "changed",
      changed_columns: [],
      minor_columns: [],
    };
    for (let at = 0; at < COLUMNS; at += 1) {
      [entry[`l:c${at}`], entry[`r:c${at}`]] = pair();
      entry.changed_columns!.push(`c${at}`);
    }
    return entry;
  });
}

function milliseconds(entries: Entry[], type: ColumnType): string {
  const columns = Array.from({ length: COLUMNS }, (_, at) => column(at, type));
  for (const entry of entries) paintRow(entry, columns);
  const start = performance.now();
  for (let round = 0; round < ROUNDS; round += 1) {
    for (const entry of entries) paintRow(entry, columns);
  }
  return ((performance.now() - start) / ROUNDS).toFixed(2);
}

const cases: Array<[string, () => [string, string]]> = [
  [
    "one character added, 20 long",
    () => {
      const value = letters(20);
      return [`${value}1`, value];
    },
  ],
  ["unrelated, 20 long", () => [letters(20), letters(20)]],
  [`unrelated, ${MAX_LENGTH} long`, () => [letters(MAX_LENGTH), letters(MAX_LENGTH)]],
];

console.log(`A screen of ${ROWS} x ${COLUMNS} changed cells, painted:`);
for (const [name, pair] of cases) {
  const entries = screen(pair);
  const before = milliseconds(entries, "integer");
  const after = milliseconds(entries, "text");
  console.log(`  ${name.padEnd(32)} ${before} ms unmarked, ${after} ms marked`);
}
