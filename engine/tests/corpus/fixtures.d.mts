/**
 * Types for `fixtures.mjs`, which stays plain JS so it can be read as data.
 *
 * The cell type is declared here rather than imported from `src/core`: the
 * corpus outlives the TypeScript engine, which ADR-0011 replaces.
 */

/** What a fixture can put in a cell — JSON's scalars, and nothing else. */
export type CorpusValue = string | number | boolean | null;

export interface FixtureTable {
  columns: string[];
  rows: CorpusValue[][];
}

export interface Fixture {
  id: string;
  title: string;
  question: string;
  /** The file format the fixture was written in; xlsx where it is not set. */
  format?: "xlsx" | "csv";
  /** Why the recorded answer is right, where the question does not say: one text, or one per session. */
  note?: string | Record<string, string>;
  base: FixtureTable;
  right(rows: CorpusValue[][]): {
    rows: CorpusValue[][];
    columns?: string[];
    extraColumn?: [string, (i: number) => CorpusValue];
  } | void;
}

export declare const FIXTURES: Fixture[];
export declare function build(fixture: Fixture): { left: FixtureTable; right: FixtureTable };
