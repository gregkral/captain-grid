/** Types for `snapshots.mjs`. The JSON shape is what `make corpus-record` writes (ADR-0003). */

export interface Snapshot {
  /** The snapshot's own filename, which is the label the suite reports under. */
  file: string;
  /** The `id` of the fixture in `fixtures.mjs` this was recorded over. */
  fixture: string;
  title: string;
  question: string;
  format: "xlsx" | "csv";
  /** The session the fixture is compared under: "defaults", "key=order_id", "lenient" and so on. */
  session: string;
  keyColumns?: string[];
  /** Columns marked unimportant in the session; the `ignored` role. */
  insigColumns?: string[];
  /** The engine's answer, one entry per row of the comparison. A cell is null where it is blank. */
  rows: {
    status: string;
    changedColumns: string[];
    left: (string | null)[] | null;
    right: (string | null)[] | null;
  }[];
}

export declare const SNAPSHOTS: Snapshot[];
