/**
 * The corpus's questions, written down.
 *
 * `fixtures.mjs` states each fixture as a base table plus a closure that edits
 * it into the right-hand file. That is compact to write and impossible to read
 * from anything but Node, so the two tables it produces are exported to
 * `tables/` and committed — which is what lets the Python engine answer the
 * corpus's questions without a JavaScript runtime in the way (ADR-0011). The
 * fixture's title, question and format go with its tables, because the
 * snapshots that `make corpus-record` writes repeat them (ADR-0003).
 *
 * The generator stays the source of truth. `tables.test.mjs` rebuilds every
 * file here and fails on any drift, and `npm run corpus:export` is how a new
 * fixture gets its tables without anyone hand-writing JSON.
 *
 * Cell values are exported as JSON's own scalars: string, number, or null.
 * Note for the Python side that every number here began life as a JavaScript
 * double, where 45 and 45.0 are one value, so JSON.stringify writes `45` for
 * both — an integer in the file means an integer-valued double, not an int.
 * Values needing more precision keep every digit: `19.990000000000002` is
 * written in full and parses back to the same double.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "./fixtures.mjs";

export const TABLES_DIR = join(import.meta.dirname, "tables");

/** Where one fixture's two tables are committed, relative to `TABLES_DIR`. */
export const tableFileName = (fixture) => `${fixture.id}.json`;

/**
 * One fixture's two tables, as the exact bytes committed for it.
 *
 * Byte-exact rather than deep-equal so that the check catches a reformatting
 * as loudly as it catches a changed cell: a diff nobody can see in the test
 * output is one that lands in review as noise.
 */
export function tableJson(fixture) {
  const { left, right } = build(fixture);
  const { id, title, question, format = "xlsx" } = fixture;
  return `${JSON.stringify({ fixture: id, title, question, format, left, right }, null, 2)}\n`;
}

/** One fixture's committed tables, parsed. */
export const readTable = (id) => JSON.parse(readFileSync(join(TABLES_DIR, `${id}.json`), "utf8"));
