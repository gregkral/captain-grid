/**
 * The two things a [[viewer]] remembers: which sheet of a workbook the user
 * chose, and the [[header row]] of a file: a csv, a workbook or a typed file
 * (ADR-0064, ADR-0078).
 *
 * Everything else a viewer does — sort, pins, hidden columns, widths, a
 * delimiter or encoding chosen over detection — starts fresh each time it
 * opens, so a forgotten arrangement never makes a user misread a file. A sheet
 * is the exception because opening a workbook at its first sheet, when the
 * user always looks at its third, is a choice they would make again every time.
 * A header row is too, because a work file comes back with the same title
 * over its column names; the *Read as* tag says it is in force.
 *
 * Held per file path, and in `globalState` rather than `workspaceState`: a
 * viewer opens files from anywhere, and which sheet of a workbook matters is a
 * fact about the workbook rather than about the folder open when it was read.
 *
 * Nothing here imports `vscode`: the store is handed in, so what is remembered
 * is testable against a map.
 */
import type { Described, HeaderRow, Source } from "./engine/comparison.ts";
import { isHeaderRow } from "./view/profile.ts";

/** Where a remembered sheet is kept: VS Code's memento, or a map in a test. */
export type SheetStore = {
  get(key: string): unknown;
  update(key: string, value: unknown): void;
};

export class ChosenSheets {
  #store: SheetStore;

  constructor(store: SheetStore) {
    this.#store = store;
  }

  /**
   * The source to open `path` under: the sheet last chosen, or `null` for the
   * first, and the header row last read from, none, or 0. A delimiter and an
   * encoding are left to detection. A row kept while header rows counted from
   * 1 is read one row up, as a comparison's is (`PROFILE_VERSION` 4).
   */
  recall(path: string): Source {
    const sheet = this.#store.get(sheetKey(path));
    const row = this.#store.get(headerRowKey(path));
    const before = this.#store.get(fromOneKey(path));
    const kept = row === undefined && Number.isInteger(before) ? (before as number) - 1 : row;
    return {
      sheet: typeof sheet === "string" ? sheet : null,
      delimiter: null,
      encoding: null,
      header_row: keptHeaderRow(kept),
    };
  }

  /**
   * A file has been read under `source`, and `file` is what the read found.
   *
   * A header row is what the file was read from, none too, and row 0 is
   * forgotten, being where every file opens.
   *
   * What is remembered is the sheet the source named, once a read has shown the
   * workbook has it. A sheet it no longer has — renamed, deleted — is forgotten
   * rather than asked for again on every open, since the engine has already
   * fallen back to the first. A file that is not a workbook has no sheet to
   * remember, and no sheet is written for it.
   */
  settle(path: string, source: Source, file: Described): void {
    if (file.headed) {
      // Row 0 is what every file opens at, so it is not held.
      this.#store.update(headerRowKey(path), file.header_row === 0 ? undefined : file.header_row);
      this.#store.update(fromOneKey(path), undefined);
    }
    if (file.format !== "xlsx") {
      return;
    }
    const chosen = source.sheet !== null && file.missing_sheet === null ? source.sheet : undefined;
    this.#store.update(sheetKey(path), chosen);
  }

  /**
   * The header row remembered for `path` is past the end of the file, which has
   * got shorter since: forgotten, so the next open reads from row 0 (ADR-0064).
   */
  forgetHeaderRow(path: string): void {
    this.#store.update(headerRowKey(path), undefined);
    this.#store.update(fromOneKey(path), undefined);
  }
}

/**
 * The header row that was kept: a row number, or none (ADR-0084). Row 0 is
 * not kept, so where nothing is kept, or a value that is not a header row,
 * the header row is row 0.
 */
function keptHeaderRow(kept: unknown): HeaderRow {
  return isHeaderRow(kept) ? kept : 0;
}

function sheetKey(path: string): string {
  return `captainGrid.viewer.sheet:${path}`;
}

/**
 * Where a path's header row is kept, counted from 0, or `"none"`. Not `headerRow:`
 * (`fromOneKey`), which held rows counted from 1 (ADR-0064).
 */
function headerRowKey(path: string): string {
  return `captainGrid.viewer.headerRowAt:${path}`;
}

/** Where a path's header row was kept while header rows counted from 1: read once, then cleared. */
function fromOneKey(path: string): string {
  return `captainGrid.viewer.headerRow:${path}`;
}
