/**
 * A file that could not be opened, said in words the user can act on.
 *
 * The engine names every failure by its code and says what went wrong in the
 * reader's own words (ADR-0018): `calamine error: Xlsx error: Zip error…`, with
 * the path in it. That is what a report needs and not what a user can act on,
 * so the tab leads with a headline for the kind of failure — damaged, not
 * there, encrypted, a format Captain Grid does not read — and what to try, and
 * keeps the reader's words folded under *Details*.
 *
 * Branches on the code and the data beside it, never on the sentence: the
 * sentence is the reader's, and a polars that rewords it would move a file
 * from one headline to another.
 *
 * Nothing here imports `vscode`: the tab draws what this says, and the host
 * does what the pressed remedy asks.
 */
import type { ComparisonPaths } from "./engine/comparison.ts";
import {
  type EngineError,
  ENVIRONMENT,
  SHEET_NOT_FOUND,
  UNREADABLE_FILE,
  UNSUPPORTED_FORMAT,
  UNTRUSTED_FOLDER,
} from "./engine/errors.ts";
import { fingerprintOf } from "./report.ts";
import type { Side } from "./stale.ts";
import { TRUST_FOLDER, UNTRUSTED_ADVICE, UNTRUSTED_HEADLINE } from "./view/messages.ts";

/** What a button under a failure does: the host's to carry out. */
export type RemedyAction = "retry" | "rebuild" | "report" | "log" | "trust";

/** One button under a failure: what it does, and what it says. */
export interface Remedy {
  action: RemedyAction;
  label: string;
}

/** A failure to open, as the tab says it. */
export interface Explained {
  /** The kind of failure, in plain words, naming the file. */
  headline: string;
  /** What the user can do about it. */
  advice: string;
  /** What the reader said, for anyone reporting it: folded away, never the headline. */
  details: string;
  /** In a comparison, the side whose file it was; nothing where it was neither, or a viewer. */
  side?: Side;
  /** The buttons under it, the one most worth pressing first. */
  remedies: Remedy[];
}

/** Where the failure happened: a comparison's pair, or a viewer's name for its file. */
export interface Opening {
  paths?: ComparisonPaths;
  /** What the file is called where the path says nothing, as a snapshot's temp file does. */
  name?: string;
  /**
   * Whether a Retry reads the file from its first row: an open under a [[header row]]
   * that was remembered, not just set, so there is no *Read as* to change it
   * in (ADR-0064).
   */
  fromFirstRow?: boolean;
}

const RETRY: Remedy = { action: "retry", label: "Retry" };
const REPORT: Remedy = { action: "report", label: "Report this file" };
const LOG: Remedy = { action: "log", label: "Show Log" };

const WORKBOOKS = [".xlsx", ".xlsm", ".xlsb", ".xls", ".ods"];
const DELIMITED = new Set([".csv", ".tsv"]);
/** What a file that should be a structure of its own is really: what "not really a …" names. */
const STRUCTURED: Record<string, string> = {
  ...Object.fromEntries(WORKBOOKS.map((extension) => [extension, "workbook"])),
  ".parquet": "parquet file",
  ".arrow": "Arrow file",
  ".feather": "Arrow file",
  ".ipc": "Arrow file",
};

/**
 * Explain `failure`, which happened while `opening`. A cancel is not the
 * caller's to explain: the user knows what they pressed (ADR-0028).
 */
export function explain(failure: EngineError, opening: Opening): Explained {
  const path = typeof failure.data.path === "string" ? failure.data.path : undefined;
  const side = sideOf(path, opening.paths);
  const name = (side && opening.paths?.names?.[side]) ?? opening.name ?? (path && lastPart(path));
  /** What a sentence that has to name the file calls it, where nothing names it. */
  const called = name ?? "The file";
  const reason = typeof failure.data.reason === "string" ? failure.data.reason : failure.message;
  /** What every file's failure says besides its headline, advice and buttons. */
  const said = { details: reason, ...(side ? { side } : {}) };

  if (failure.code === UNTRUSTED_FOLDER) {
    return {
      headline: UNTRUSTED_HEADLINE,
      advice: UNTRUSTED_ADVICE,
      // Its sentence is for the agent, and no file reader failed: no Details.
      details: "",
      remedies: [{ action: "trust", label: TRUST_FOLDER }, LOG],
    };
  }
  if (failure.code === ENVIRONMENT) {
    const label = failure.data.interpreter ? "Rebuild Environment" : "Build Environment";
    return {
      headline: "Captain Grid's Python environment is not ready",
      advice:
        "Captain Grid reads files in a Python environment of its own, and this one could not be " +
        "built or does not run. Build it again, and the file is opened once it is ready.",
      details: failure.message,
      remedies: [{ action: "rebuild", label }, LOG],
    };
  }
  if (failure.code === UNSUPPORTED_FORMAT) {
    const extension = typeof failure.data.extension === "string" ? failure.data.extension : "";
    const supported = Array.isArray(failure.data.supported)
      ? (failure.data.supported as string[])
      : [];
    return {
      headline: extension
        ? `Captain Grid does not read ${extension} files`
        : `Captain Grid does not read ${name ?? "this file"}`,
      advice: supported.length ? `It reads ${listed(supported)} files.` : "",
      ...said,
      details: failure.message,
      remedies: [LOG],
    };
  }
  if (failure.code === SHEET_NOT_FOUND) {
    return {
      headline: `${name ?? "The workbook"} has no sheet by that name`,
      advice: "Ask for one of the sheets it has, or check the name for a typo.",
      ...said,
      details: failure.message,
      // The same name asked again finds the same sheets.
      remedies: [LOG],
    };
  }
  if (failure.code !== UNREADABLE_FILE) {
    return {
      headline: `Captain Grid could not open ${name ?? "this"}`,
      advice:
        "The file is not at fault: something went wrong in Captain Grid or on this machine. " +
        "Try again; if it fails the same way, the details and the log say what went wrong.",
      ...said,
      details: failure.message,
      remedies: [RETRY, LOG],
    };
  }
  if (failure.data.missing === true) {
    return {
      headline: `${called} is not there`,
      advice:
        "It may have been moved, renamed or deleted since it was opened. Open it again " +
        "from where it is now.",
      ...said,
      remedies: [RETRY, LOG],
    };
  }
  if (failure.data.refused === "header_row" && opening.fromFirstRow) {
    // A header row remembered from last time, past the end of a file that has
    // since got shorter: a Retry reads it from its first row, and *Read as* is there again.
    return {
      headline: `${called} cannot be read from the header row set for it`,
      advice: `${reason.charAt(0).toUpperCase()}${reason.slice(1)}. Retry reads it from the first row.`,
      ...said,
      remedies: [RETRY, LOG],
    };
  }
  if (typeof failure.data.refused === "string") {
    // A [[source]] setting the reader will not read with: the file is not at
    // fault, and the same setting asked again is refused again.
    return {
      headline: `${called} cannot be read with that ${failure.data.refused.replaceAll("_", " ")}`,
      advice: `${reason.charAt(0).toUpperCase()}${reason.slice(1)}. Choose another in Read as.`,
      ...said,
      remedies: [LOG],
    };
  }
  const encrypted = encryption(failure.data.encryption, called);
  if (encrypted) {
    return { ...encrypted, ...said, remedies: [RETRY, LOG] };
  }
  const reportable = fingerprintOf(failure) !== undefined;
  const extension = extensionOf(path ?? "");
  const kind = STRUCTURED[extension];
  const format = DELIMITED.has(extension) ? "a CSV file" : undefined;
  return {
    headline: kind
      ? `${called} is damaged, or is not really a ${kind}`
      : `${called} could not be read${format ? ` as ${format}` : ""}`,
    advice:
      "If it opens in the application that made it, save a fresh copy from there and open " +
      "that. If it was downloaded or copied, it may have been cut short: fetch it again." +
      (reportable
        ? " If it should open as it is, Report this file sends us its structure and never its contents."
        : ""),
    ...said,
    remedies: reportable ? [RETRY, REPORT, LOG] : [RETRY, LOG],
  };
}

/** The headline and advice for a workbook encrypted as `kind`, or nothing where it is not. */
function encryption(
  kind: unknown,
  name: string,
): Pick<Explained, "headline" | "advice"> | undefined {
  if (kind === "password") {
    return {
      headline: `${name} is protected with a password`,
      advice:
        "Captain Grid cannot open an encrypted workbook. In Excel, clear the password under " +
        "File › Info › Protect Workbook › Encrypt with Password, save a copy, and open that copy.",
    };
  }
  if (kind === "rights_management") {
    return {
      headline: `${name} is protected by a sensitivity label`,
      advice:
        "Only Microsoft Office can open it. In Excel, change its label to one without " +
        "encryption, or copy the sheet into a new workbook, and open that copy.",
    };
  }
  if (typeof kind === "string") {
    return {
      headline: `${name} is encrypted`,
      advice:
        "Captain Grid cannot open an encrypted workbook. In Excel, save a copy without " +
        "encryption, and open that copy.",
    };
  }
  return undefined;
}

/** Which side of `paths` the failed `path` is, if either. */
function sideOf(path: string | undefined, paths: ComparisonPaths | undefined): Side | undefined {
  if (path === undefined || paths === undefined) {
    return undefined;
  }
  if (paths.left === path) {
    return "left";
  }
  return paths.right === path ? "right" : undefined;
}

/** A path's last part, whichever separator it was written with. */
function lastPart(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** A path's extension, lower-cased with its dot: `.xlsx`; nothing where it has none. */
function extensionOf(path: string): string {
  const last = lastPart(path);
  const dot = last.lastIndexOf(".");
  return dot > 0 ? last.slice(dot).toLowerCase() : "";
}

/** `a`, `a and b`, `a, b and c`. */
function listed(items: string[]): string {
  return items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
