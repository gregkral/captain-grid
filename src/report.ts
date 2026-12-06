/**
 * *Report this file*: a file that failed to open, turned into a GitHub issue the
 * user can send without sending their data.
 *
 * The engine's `unreadable_file` carries a fingerprint of the file's structure
 * (`engine/captain_grid_engine/fingerprint.py`) — who wrote it, its sheets or its
 * schema, how a csv was detected — and never a cell value, a header or the path.
 * This turns it into the issue's text and the URL that opens it pre-filled. The
 * user sees that text whole before the browser opens, and it is the text the
 * URL carries: where the URL has to be cut to fit, it is cut before it is shown.
 *
 * Nothing here imports `vscode`: asking the user and opening the browser are
 * `extension.ts`'s, and what is left is the part worth testing on its own.
 */
import { type EngineError, UNREADABLE_FILE } from "./engine/errors.ts";

/** What the engine could read of a file that failed to open, as `fingerprint.py` writes it. */
export interface Fingerprint {
  extension: string;
  /** In bytes; null where the file is not there to measure. */
  size: number | null;
  /** The reader's error, with the file's path and name taken out. */
  error: string;
  /** Polars' and fastexcel's versions; Captain Grid's comes from the `Reporter`. */
  versions: Record<string, string | null>;
  workbook?: {
    application: string | null;
    version: string | null;
    sheets: string[] | null;
    /** How it is encrypted, where it is; see `Encryption`. Absent from an older engine. */
    encryption?: Encryption | null;
  };
  parquet?: { created_by: string | null; schema: string[][] | null };
  arrow?: { schema: string[][] | null };
  csv?: { encoding: string | null; delimiter: string | null; fields: number[] | null };
}

/**
 * How a workbook the engine refused is encrypted (`engine/captain_grid_engine/encryption.py`):
 * a sensitivity label only Office can open, a password, or neither of those.
 * Carried as the `unreadable_file` error's `encryption`, for the extension to
 * branch on rather than on the sentence (ADR-0018).
 */
export type Encryption = "rights_management" | "password" | "unknown";

/**
 * The longest URL an issue is opened with.
 *
 * GitHub refuses a request line much past 8 KB; a little under it leaves room
 * for what a browser adds.
 */
export const MAX_URL = 8000;

/** The columns and dtypes a parquet's or an Arrow file's fingerprint names; nothing for any other file. */
function schemaOf({ parquet, arrow }: Fingerprint): { schema: string[][] | null } | undefined {
  return parquet ?? arrow;
}

/**
 * The fingerprint a failure carries, where it is one the user can report.
 *
 * An encrypted workbook is not: Captain Grid read it correctly as a file it cannot
 * open, and its message already says what to do.
 */
export function fingerprintOf(failure: EngineError): Fingerprint | undefined {
  const fingerprint = failure.data.fingerprint;
  return failure.code === UNREADABLE_FILE &&
    failure.data.encryption === undefined &&
    typeof fingerprint === "object" &&
    fingerprint
    ? (fingerprint as Fingerprint)
    : undefined;
}

/** Who a report comes from: the repository it is sent to, and Captain Grid's version. */
export interface Reporter {
  repository: string;
  version: string;
}

/** The reporter a package manifest names: its repository's web address, and its version. */
export function reporterOf(manifest: { repository: { url: unknown }; version: unknown }): Reporter {
  return {
    repository: String(manifest.repository.url).replace(/\.git$/, ""),
    version: String(manifest.version),
  };
}

/**
 * The issue a fingerprint becomes: its text, and the URL that opens it on the
 * reporter's `repository`'s new-issue page.
 *
 * Held to `MAX_URL` by trimming a parquet's or an Arrow file's schema first — the columns kept
 * from the left, and how many went said — since it is the one part that grows
 * with the file. A report still too long without it is cut at the end, which
 * says so.
 */
export function issue(
  { repository, version }: Reporter,
  fingerprint: Fingerprint,
): { url: string; body: string } {
  const title = `Captain Grid could not read a ${fingerprint.extension} file`;
  const opening = (text: string) =>
    `${repository}/issues/new?${new URLSearchParams({ title, body: text }).toString()}`;
  const schema = schemaOf(fingerprint)?.schema ?? [];
  const kept = mostThatFits(
    schema.length,
    (count) => opening(body(fingerprint, version, count)).length <= MAX_URL,
  );
  const whole = body(fingerprint, version, Math.max(kept, 0));
  if (kept >= 0) {
    return { url: opening(whole), body: whole };
  }
  const cut = (length: number) => `${whole.slice(0, length)}\n\n…(trimmed to fit a URL)`;
  const fits = mostThatFits(whole.length, (length) => opening(cut(length)).length <= MAX_URL);
  const trimmed = cut(Math.max(fits, 0));
  return { url: opening(trimmed), body: trimmed };
}

/** The largest `n` from 0 to `most` that `fits`, which holds up to some `n` and not past it; -1 where none does. */
function mostThatFits(most: number, fits: (n: number) => boolean): number {
  let low = -1;
  let high = most;
  while (low < high) {
    const middle = Math.ceil((low + high + 1) / 2);
    if (fits(middle)) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/** The issue's text, from Captain Grid at `version`, with the first `columns` of its schema. */
function body(fingerprint: Fingerprint, version: string, columns: number): string {
  const { versions } = fingerprint;
  const lines = [
    "A file Captain Grid could not read, reported from the extension. What is below is the " +
      "file's structure: no cell value, header or path from it.",
    "",
    `- Extension: ${fingerprint.extension}`,
    `- Size: ${fingerprint.size === null ? UNKNOWN : `${fingerprint.size} bytes`}`,
    `- Error: ${fingerprint.error}`,
  ];
  const { workbook, parquet, csv } = fingerprint;
  if (workbook) {
    lines.push(
      `- Written by: ${known(workbook.application)} ${workbook.version ?? ""}`.trimEnd(),
      `- Sheets: ${workbook.sheets ? workbook.sheets.join(", ") : UNKNOWN}`,
    );
  }
  if (csv) {
    lines.push(
      `- Encoding: ${known(csv.encoding)}`,
      `- Delimiter: ${csv.delimiter === null ? UNKNOWN : (DELIMITERS[csv.delimiter] ?? JSON.stringify(csv.delimiter))}`,
      `- Fields in the first lines: ${csv.fields ? csv.fields.join(", ") : UNKNOWN}`,
    );
  }
  if (parquet) {
    lines.push(`- Written by: ${known(parquet.created_by)}`);
  }
  lines.push(
    `- Captain Grid ${version}, polars ${known(versions.polars)}, ` +
      `fastexcel ${known(versions.fastexcel)}`,
  );
  const described = schemaOf(fingerprint);
  if (described) {
    const schema = described.schema;
    lines.push("", "Schema:", "");
    if (!schema) {
      lines.push(UNKNOWN);
    } else {
      lines.push(...schema.slice(0, columns).map(([name, dtype]) => `- ${name}: ${dtype}`));
      if (columns < schema.length) {
        lines.push(`- … and ${schema.length - columns} more columns`);
      }
    }
  }
  return lines.join("\n");
}

/** What the report says where the file would not. */
const UNKNOWN = "unknown";

/** `value`, or `UNKNOWN` where the fingerprint has none. */
function known(value: string | null | undefined): string {
  return value ?? UNKNOWN;
}

/** A delimiter by name, since a tab or a space is invisible in the report. */
const DELIMITERS: Record<string, string> = {
  ",": "comma",
  ";": "semicolon",
  "\t": "tab",
  "|": "pipe",
};
