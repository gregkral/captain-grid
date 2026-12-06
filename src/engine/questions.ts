/**
 * The [[grid question]]s each kind of tab answers, as one typed interface per
 * kind.
 *
 * A shared core, `GridQuestions`, that a comparison and a viewer both answer,
 * the [[column stats]] among them, and an extension per kind: a comparison adds
 * the [[difference map]], seek and tally, and a viewer adds Copy as Python,
 * which a comparison has not (ADR-0062). The engine handles implement these directly,
 * so no engine method name is a string outside them.
 *
 * Every question that takes a lens takes the whole `Lens` the grid holds. A
 * viewer cuts it down to its sort and its filter itself.
 */
import type { DifferenceMap, FilterRun, Lens, RowStatus } from "./comparison.ts";
import type { ColumnStats } from "./viewer.ts";
import type { Cancellation } from "./supervise.ts";
import type { Side } from "../stale.ts";
import type { MemoryReport } from "./client.ts";

/** Which way the difference cursor walks. The engine's own two words. */
export type Direction = "next" | "previous";

/** The engine's `tally`: how many differences sit before a position, and how many there are. */
export type Tally = { before: number; of: number };

/**
 * A cell a step through the [[filter match]]es starts from (ADR-0113): a row by
 * its position in the lens, and the cell's pane and column key; or both null
 * for the row's edge, so the row's own matches count. A viewer has one pane,
 * so its side is null.
 */
export type MatchFrom = { position: number; side: Side | null; slot: string | null };

/** A cell with a [[filter match]] that a step goes to: as `MatchFrom`, with a cell. */
export type MatchStop = { position: number; side: Side | null; slot: string };

/** The engine's `match` and `viewer/match`: the next stop, or none at the end, and whether one more follows it. */
export type MatchAnswer = { stop: MatchStop | null; more: boolean };

/**
 * Rows a copy is of, from `first` to `last` both in: alignment indices, which
 * in a viewer are its row numbers, or when `sorted` places in the order the
 * sort on screen gives, which in a viewer are among the rows its filter shows.
 */
export type CopiedRows = { sorted: boolean; first: number; last: number };

/**
 * The cells of a [[grid selection]], as a copy and the [[selection figures]]
 * ask for them: the rows in `rows`, or every row the lens shows for none, less
 * any the lens hides but for those of the runs `opened` in place; by
 * `columns`, in the order drawn; from each of `sides`. A viewer has one side
 * and no runs, so it reads neither `opened` nor `sides`.
 */
export type SelectedCells = {
  lens: Lens;
  rows: readonly CopiedRows[] | null;
  opened: readonly [number, number][];
  columns: readonly string[];
  sides: readonly Side[];
};

/** What a copy is of: the cells, side by side, under a line of their names when `header`. */
export type Copy = SelectedCells & { header: boolean };

/**
 * The [[selection figures]] of one side's cells, as `figures.py` counts them:
 * counts, a sum and a mean, never a cell's value.
 */
export type Figures = {
  /** The cells that are not empty: not missing, and not an empty text. */
  count: number;
  /** The number cells the sum and the mean are of: a float's finite ones. */
  numbers: number;
  /**
   * The sum of the number cells, in the form a column's sum has: text, every
   * digit kept, where all the columns are whole numbers, else a number.
   * `null` with no number cells, where a whole-number sum cannot be made
   * exact, and where a float sum overflows.
   */
  sum: string | number | null;
  /** The mean of the number cells; `null` with none, or where it overflows. */
  mean: number | null;
  /** The decimals the sum and the mean are written at: the most among the number columns (ADR-0103). */
  decimals: number;
};

/** The [[selection figures]] of each side asked for. */
export type SidedFigures = Partial<Record<Side, Figures>>;

/**
 * A format a [[save as]] writes: the engine's own words, which are also the
 * files' extensions.
 */
export type SaveFormat = "csv" | "xlsx" | "parquet";

/**
 * What a [[save as]] holds: in a viewer, what it shows; in a comparison, the
 * [[difference file]] of both files (`diff`), or one file's rows its pane
 * shows. The engine's own words.
 */
export type SaveWhat = "shown" | "diff" | "left" | "right";

/**
 * The grid a [[save as]] is of: the rows the lens shows and those of the
 * runs `opened` in place, by `columns`, the keys in the order drawn, a
 * hidden column left out. A viewer has no runs, so it does not read `opened`.
 */
export type SaveAsked = {
  lens: Lens;
  opened: readonly [number, number][];
  columns: readonly string[];
};

/** What one choice of a save holds: its rows, its columns, and each column written under a new name. */
export type SaveChoice = {
  rows: number;
  columns: number;
  /** Each column whose name a column before it has, and the name it is written under: `code`, `code#2`. */
  renamed: [string, string][];
  /**
   * Each column written as its text, by its written name: in the [[difference
   * file]], a column whose type is not the same in the two files. Absent for none.
   */
  as_text?: string[];
};

/**
 * What a [[save as]] of the grid would hold, by choice, as the engine counts
 * it. In a comparison, also the rows of each status the lens shows, and the
 * rows each [[status switch]] that is off keeps out.
 */
export type SaveContents = {
  choices: Partial<Record<SaveWhat, SaveChoice>>;
  /** The most data rows the engine writes to an Excel sheet. */
  excel_rows: number;
  statuses?: Record<RowStatus, number>;
  switched_off?: Partial<Record<RowStatus, number>>;
};

/**
 * A [[save as]] to write: what, as which format, to which path. A comparison
 * also gives the names the tab calls its two files, which the [[difference
 * file]]'s `_file` column names each line by.
 */
export type Save = SaveAsked & {
  what: SaveWhat;
  format: SaveFormat;
  path: string;
  files?: Record<Side, string>;
};

/** Told, as a save runs, the rows written so far and their fraction of the rows it holds. */
export type SaveWritten = (rows: number, fraction: number | undefined) => void;

/**
 * The questions whose run only the latest is wanted of, and so can be
 * cancelled: the filter run, the stats pass and the count of the [[selection
 * figures]]. A comparison's engine names the three methods by these words.
 */
export type Cancellable = "filter" | "stats" | "figures";

/**
 * What both kinds of tab answer. `Run` is what a filter run answers: a
 * comparison's is the conditions each file could not be asked, a viewer's is
 * a row count.
 */
export interface GridQuestions<Run> {
  /**
   * A screenful of rows from `start` under `lens`, as the JSON text the engine
   * wrote: the host has no use for its contents (ADR-0011).
   */
  window(start: number, count: number, lens: Lens): Promise<string>;
  /** Where the row at alignment index `index` sits under `lens`. In a viewer, the index is the row's number. */
  locate(index: number, lens: Lens): Promise<number>;
  /** Run the lens's [[filter]], the pass over the whole source it costs. Only the latest run is wanted. */
  filter(lens: Lens): Promise<Run>;
  /**
   * The next or the previous cell with a [[filter match]] from `from` under
   * `lens`, of the column slots `shown` in screen order (ADR-0113). Asked only
   * after the filter's run has ended: the run finds what a step bisects.
   */
  match(
    from: MatchFrom,
    direction: Direction,
    shown: readonly string[],
    lens: Lens,
  ): Promise<MatchAnswer>;
  /** The cells a copy is of, as the text a spreadsheet pastes. */
  copy(asked: Copy): Promise<string>;
  /** The [[selection figures]] of each of `asked.sides`, of the cells a copy of them takes. */
  figures(asked: SelectedCells): Promise<SidedFigures>;
  /**
   * The [[column stats]] of `column` in `side`'s file, over the rows the
   * lens's filter lets through there: one pane's. A viewer has one side, so
   * it does not read `side`.
   */
  stats(column: string, side: Side, lens: Lens): Promise<ColumnStats>;
  /** What a [[save as]] of the grid would hold, by choice. */
  contents(asked: SaveAsked): Promise<SaveContents>;
  /**
   * Write a [[save as]] and answer how many rows went in. Tripping
   * `cancellation` stops it, and no file is left at the path.
   */
  save(asked: Save, cancellation?: Cancellation, written?: SaveWritten): Promise<number>;
  /** Abandon the run of `kind` in flight, if there is one. Nothing is sent when none is. */
  cancel(kind: Cancellable): void;
}

/**
 * What both kinds of tab's engine reports beside the questions: its [[engine
 * memory]] (ADR-0098). The host says which engine samples, because only the
 * active tab's does.
 */
export interface EngineMemory {
  /** Turn the engine's sampling on or off. Nothing is sent to an engine that has gone. */
  sampling(on: boolean): void;
  /** Ask the engine for one report now, without turning sampling on. */
  sample(): void;
  /** Be told the engine memory and its peak each time the engine reports them. */
  onMemory(listener: (report: MemoryReport) => void): void;
}

/** What a comparison answers. */
export interface ComparisonQuestions extends GridQuestions<FilterRun> {
  /** Where the differences are over the full alignment, in `buckets` bands (ADR-0025). */
  map(buckets: number): Promise<DifferenceMap>;
  /** The next or the previous difference from `position` under `lens`, or nothing at the end. */
  seek(position: number, direction: Direction, lens: Lens): Promise<number | null>;
  /** How many differences sit before `position` under `lens`, and how many there are. */
  tally(position: number, lens: Lens): Promise<Tally>;
}

/** What a [[viewer]] answers. */
export interface ViewerQuestions extends GridQuestions<number> {
  /** The lens's filter as the polars code the engine runs it by: what Copy as Python copies. */
  polars(lens: Lens): Promise<string>;
}
