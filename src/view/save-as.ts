/**
 * [[Save as]]: the words and the facts the panel (`save-panel.ts`) and the
 * host's flow (`save-flow.ts`) share, in the viewer and the comparison alike.
 *
 * **The file holds what the grid shows, as data.** The panel says what goes
 * in before the user saves, from the counts the engine gives (`SaveContents`)
 * and what the grid has on screen (`Shown`). It never counts rows itself.
 *
 * Nothing here touches the DOM or imports `vscode`: both ends read this file.
 * A new format is one entry in `SAVE_FORMATS`; a new *What* choice is one key
 * of `SaveWhat`, one label in `choiceLabel` and its lines in `goesIn`.
 */
import type { RowStatus } from "../engine/comparison.ts";
import type { SaveContents, SaveFormat, SaveWhat } from "../engine/questions.ts";
import type { SaveChoice } from "../save-memory.ts";
import { numeral } from "./numeral.ts";
import type { TabPage } from "./columns-page.ts";
import { counted, tabTitle } from "./viewer.ts";

/** Each format a save writes, in the order the panel offers them, with its label. */
export const SAVE_FORMATS: readonly { format: SaveFormat; label: string }[] = [
  { format: "csv", label: "CSV" },
  { format: "xlsx", label: "Excel" },
  { format: "parquet", label: "Parquet" },
];

/** Excel, the one format with a row limit. */
export const EXCEL: SaveFormat = "xlsx";

/** The format a choice falls to when Excel cannot hold its rows. */
export const EXCEL_FALLBACK: SaveFormat = "parquet";

/** Whether Excel can hold `rows` data rows, by the limit the engine gives with its counts. */
export function excelHolds(rows: number, contents: SaveContents): boolean {
  return rows <= contents.excel_rows;
}

/**
 * The note under the formats when Excel is struck through: why, and what to
 * do. A comparison that shows the unchanged rows says to press *Differences*; any
 * other save says to narrow the rows with the filter.
 */
export function excelRefusedSaid(rows: number, contents: SaveContents, what: SaveWhat): string {
  const unchangedOn = what !== "shown" && contents.switched_off?.unchanged === undefined;
  const narrow = unchangedOn ? "Press Differences" : "Narrow the rows with a filter";
  return `Excel holds ${numeral(contents.excel_rows)} rows on a sheet; this is ${numeral(rows)}. ${narrow}, or save as CSV or Parquet.`;
}

/** The Save as icon's name for a screen reader: it opens a panel, so it ends in `…`. */
export const SAVE_AS_NAME = "Save as…";

/** What the Save as icon's hover card says under its heading. */
export const SAVE_AS_SAYS = `Saves the rows and columns the grid shows to a new file, as ${saidAsList(
  SAVE_FORMATS.map((each) => each.label),
)}. The panel says what goes in before you save.`;

/** The rows and the columns a viewer's grid shows. */
export type GridCounts = { rows: number; columns: number };

/**
 * The rows and the columns a grid shows, for the Save as card: in a viewer,
 * `rows` (the filter's count) and `columns()` (the columns on screen). None in
 * a comparison, or in a viewer while its filter runs (`rows` not yet counted).
 * `columns` is called only when there is a count to give.
 */
export function gridCounts(
  viewer: boolean,
  rows: number | undefined,
  columns: () => number,
): GridCounts | undefined {
  return viewer && rows !== undefined ? { rows, columns: columns() } : undefined;
}

/**
 * The Save as card's line for what the file holds: in a viewer, the rows and
 * the columns the grid shows. A comparison gives no count: its rows are pairs,
 * and their number answers nothing (ADR-0062); the panel counts each choice.
 * A viewer gives none while its filter runs.
 */
export function saveAsHolds(counts: GridCounts | undefined): string {
  if (counts === undefined) {
    return "What the grid shows.";
  }
  return `${counted(counts.rows, "row")} × ${counted(counts.columns, "column")}, as the grid shows them.`;
}

/** `words` as a list in a sentence: `a`, `a or b`, `a, b or c`. */
function saidAsList(words: readonly string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`;
}

/**
 * What the host adds to the engine's counts for the panel: the folder and the
 * file name each choice is suggested under, less its extension, and whether a
 * save of this tab is running.
 */
export type SaveOffer = SaveContents & {
  folder: string;
  stems: Partial<Record<SaveWhat, string>>;
  running: boolean;
  /** The last choice the user saved with in this kind of tab, if any. */
  remembered?: SaveChoice;
};

/**
 * The choice the panel opens with: `remembered`, less a part this tab cannot
 * offer (a *What* choice it has not, a format not in `SAVE_FORMATS`), which
 * keeps its default. A remembered Excel above the row limit falls to Parquet
 * when the panel draws (`SavePanel.#draw`).
 */
export function openingChoice(
  remembered: SaveChoice | undefined,
  whats: readonly SaveWhat[],
  fallback: SaveChoice,
): SaveChoice {
  return {
    format: SAVE_FORMATS.some((each) => each.format === remembered?.format)
      ? (remembered?.format ?? fallback.format)
      : fallback.format,
    what: remembered && whats.includes(remembered.what) ? remembered.what : fallback.what,
  };
}

/** How a save the panel asked for ended. The host has said it to the user in its own notice. */
export type SaveEnd =
  | { kind: "saved"; rows: number; path: string }
  | { kind: "cancelled" }
  | { kind: "refused"; why: string }
  | { kind: "failed"; why: string };

/** Why a second save is refused while one runs: what the panel and the host both say. */
export const SAVE_RUNNING =
  "A save is running in this tab. Wait for it to end, or cancel it in its notice.";

/** The file name a save of `stem` as `format` is suggested under. */
export function savedName(stem: string, format: SaveFormat): string {
  return `${stem}.${format}`;
}

/** The stem one table of `path` is suggested under: `<file>.shown`, the file's name less its extension. */
export function shownStem(path: string): string {
  return `${bare(path)}.shown`;
}

/** The stem the [[difference file]] of `left` and `right` is suggested under: `<left>-vs-<right>`. */
export function differenceStem(left: string, right: string): string {
  return `${bare(left)}-vs-${bare(right)}`;
}

/** The name of the file at `path`, less its extension. */
function bare(path: string): string {
  const name = tabTitle(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** What the progress notice says while a save to `path` runs. */
export function savingSaid(path: string): string {
  return `Captain Grid: saving ${tabTitle(path)}`;
}

/** What the progress notice says under its title as a save runs: the rows written so far. */
export function writtenSaid(rows: number): string {
  return `${counted(rows, "row")} written`;
}

/** What the Saved notice says: how many rows went to which file. */
export function savedSaid(rows: number, path: string): string {
  return `Saved ${counted(rows, "row")} to ${tabTitle(path)}.`;
}

/** What a save that failed says, with why in the engine's plain words. */
export function failedSaid(path: string, why: string): string {
  return `Captain Grid could not save ${tabTitle(path)}. ${why}`;
}

/** What a save onto a file the tab shows says. */
export function ownFileSaid(path: string): string {
  return `${tabTitle(path)} is a file this tab shows, and Save as never writes over it. Choose another name.`;
}

/**
 * What the grid shows that the panel names, beside the engine's counts:
 * the page, the filter as typed, each pressed column count in words, the
 * sort in words, and by choice the file's name, its column count and the names
 * of its columns not drawn.
 */
export type Shown = {
  page: TabPage;
  /** The rows the file has in all, in a viewer. */
  total?: number;
  /** The [[filter]] as the user typed it, when one is on. */
  filter?: string;
  /** In a comparison, how many [[collapsed run]]s are opened in place. */
  opened?: number;
  /** Each pressed column count, as `the changed count of price`. */
  pressed: string[];
  /** Each column of the sort, first first, as `price, descending`. */
  sort: string[];
  /** Each choice's file, by its name. */
  files: Partial<Record<SaveWhat, string>>;
  /** How many columns each choice's file has. */
  columns: Partial<Record<SaveWhat, number>>;
  /** The names of each choice's columns that the grid does not draw. */
  hidden: Partial<Record<SaveWhat, string[]>>;
};

/** One line of the panel's *What goes in*: something kept in, or something that stays out. */
export type Line = { kept: boolean; text: string; aside?: string };

/** The label of a *What* choice in a comparison. */
export function choiceLabel(what: SaveWhat, shown: Shown): string {
  if (what === "diff") {
    return "Both tables, as one difference file";
  }
  return what === "shown" ? "What the grid shows" : `${shown.files[what] ?? what} only`;
}

/** The statuses whose rows each choice of a comparison has, in the order the bar names them. */
const IN_FILE: Partial<Record<SaveWhat, readonly RowStatus[]>> = {
  diff: ["changed", "added", "removed", "unchanged"],
  left: ["changed", "removed", "unchanged"],
  right: ["changed", "added", "unchanged"],
};

/** The [[difference file]]'s own columns, which come first in it. */
const DIFFERENCE_COLUMNS = "_change, _file and _columns";

/**
 * The most columns of one kind (hidden, held as text, renamed) the panel
 * gives a line each. More are counted and named on one line.
 */
const NAMED_ONE_BY_ONE = 3;

/**
 * The lines for `items`: a line each by `each` up to `NAMED_ONE_BY_ONE`, else
 * the one line `all` gives. The panel's list wraps a long line, never cuts it.
 */
function namedLines<T>(
  items: readonly T[],
  kept: boolean,
  each: (item: T) => string,
  all: () => string,
): Line[] {
  return items.length > NAMED_ONE_BY_ONE
    ? [{ kept, text: all() }]
    : items.map((item) => ({ kept, text: each(item) }));
}

/**
 * What goes in a save of `what`, line by line: the page, the rows and what
 * keeps rows out, the columns and what stays out, the order, and each column
 * written under a new name, a column of one kind to a line up to three and
 * one line for more. Nothing for a choice the engine did not count.
 */
export function goesIn(shown: Shown, contents: SaveContents, what: SaveWhat): Line[] {
  const choice = contents.choices[what];
  if (!choice) {
    return [];
  }
  const lines: Line[] = [];
  if (shown.page === "columns") {
    lines.push({ kept: true, text: "The rows on the Rows page, not the Columns page's stats" });
  }
  lines.push(...rowLines(shown, contents, what, choice.rows));
  const columns = shown.columns[what];
  const hidden = shown.hidden[what] ?? [];
  lines.push({
    kept: true,
    text:
      what === "diff"
        ? `${counted(choice.columns, "column")}, with ${DIFFERENCE_COLUMNS} first`
        : columns === undefined || columns === choice.columns
          ? `All ${counted(choice.columns, "column")}, in the order on screen`
          : `${numeral(choice.columns)} of ${counted(columns, "column")}, in the order on screen`,
  });
  lines.push(
    ...namedLines(
      hidden,
      false,
      (name) => `${name} is hidden, so it stays out`,
      () => `${numeral(hidden.length)} hidden columns stay out: ${hidden.join(", ")}`,
    ),
  );
  lines.push({
    kept: true,
    text:
      shown.sort.length === 0
        ? "In the file's own order"
        : `Sorted by ${shown.sort.join(", then by ")}`,
  });
  const asText = choice.as_text ?? [];
  lines.push(
    ...namedLines(
      asText,
      true,
      (name) => `${name} is text here: its type is not the same in the two files`,
      () =>
        `${numeral(asText.length)} columns are text here, as their type is not the same in the two files: ${asText.join(", ")}`,
    ),
  );
  const repeated = [...new Set(choice.renamed.map(([name]) => name))];
  lines.push(
    ...namedLines(
      choice.renamed,
      true,
      ([name, written]) => `A second ${name} is written as ${written}`,
      () =>
        `${numeral(choice.renamed.length)} columns repeat an earlier name and get #2, #3…: ${repeated.join(", ")}`,
    ),
  );
  return lines;
}

/** The lines on the rows: how many go in, and what keeps the others out. */
function rowLines(shown: Shown, contents: SaveContents, what: SaveWhat, rows: number): Line[] {
  const lines: Line[] = [];
  const filter = shown.filter ? `· the filter ${shown.filter}` : undefined;
  if (what === "shown") {
    const all = shown.total === undefined || (shown.total === rows && !filter);
    lines.push({
      kept: true,
      text: all
        ? `All ${counted(rows, "row")}`
        : `${numeral(rows)} of ${counted(shown.total ?? rows, "row")}`,
      aside: filter,
    });
    return lines;
  }
  const statuses = IN_FILE[what] ?? [];
  const had = statuses.filter((status) => (contents.statuses?.[status] ?? 0) > 0);
  const parts = had.map((status) => `${numeral(contents.statuses?.[status] ?? 0)} ${status}`);
  const pairs = had.reduce((sum, status) => sum + (contents.statuses?.[status] ?? 0), 0);
  lines.push({
    kept: true,
    text:
      what === "diff"
        ? `${counted(pairs, "row pair")}, a pair on two lines, the left file's row first`
        : `${counted(rows, "row")} of ${shown.files[what] ?? what}`,
    aside: parts.length > 0 ? `· ${parts.join(", ")}` : undefined,
  });
  for (const status of statuses) {
    const out = contents.switched_off?.[status] ?? 0;
    if (out > 0) {
      lines.push({
        kept: false,
        text: `${counted(out, `${status} row`)} ${out === 1 ? "stays" : "stay"} out: the switch is off`,
      });
    }
  }
  if (shown.opened) {
    lines.push({
      kept: true,
      text: `The rows of the ${counted(shown.opened, "run")} opened in place`,
    });
  }
  if (shown.filter) {
    lines.push({ kept: true, text: `Only the rows the filter ${shown.filter} lets through` });
  }
  for (const pressed of shown.pressed) {
    lines.push({ kept: true, text: `Only the rows ${pressed} holds` });
  }
  return lines;
}
