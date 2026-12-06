/**
 * One [[viewer]], one engine process, and the process dying with it.
 *
 * The comparison's promise (ADR-0011), kept the same way for a different
 * question: a viewer owns exactly one client and nothing is shared between two
 * of them, so **the process exits when the viewer closes** and **a crash fails
 * one viewer rather than the session**. It opens as a comparison does — resolve
 * the environment, shake hands, name the file (ADR-0018) — under the same
 * supervision (`supervise.ts`), and it is cancelled while opening by killing its
 * process (ADR-0028).
 *
 * What it asks is its own: `viewer/open` names one file and answers with its
 * columns at their [[column type]]s and its row count (ADR-0044), and
 * `viewer/window` answers a screenful in a [[sort]]'s order, relayed as the
 * text the engine wrote, and `viewer/locate` says where a row went under one.
 * Both carry the [[filter]] too, as the tree the webview parsed from the
 * [[filter bar]] (ADR-0040), and `viewer/filter` runs one: the pass over the
 * whole source a filter costs, asked on its own so it can be abandoned.
 * `viewer/polars` answers one as the polars code that runs it, and
 * `viewer/stats` counts one column's [[column stats]] under one — asked on its
 * own for the same reason, and only ever the latest.
 *
 * **Reading the file again is `viewer/open` again on the same process**, as a
 * comparison's refresh is `open` again (ADR-0024): under the [[source]] it was
 * read under, or under a new one — another sheet, a delimiter or an encoding
 * the user chose over detection. A read that fails leaves the engine holding
 * what it had, so the viewer keeps its answer and its source too.
 */
import { EngineClient, SAMPLE, SAMPLING, savingTold } from "./client.ts";
import type { EngineChannels, MemoryReport, Progress } from "./client.ts";
import type { Described, EngineHost, Handshake, Lens, Sorted, Source } from "./comparison.ts";
import { shakeHands } from "./comparison.ts";
import { CANCELLED, EngineError, INTERNAL } from "./errors.ts";
import type {
  Cancellable,
  Copy,
  Direction,
  EngineMemory,
  Figures,
  MatchAnswer,
  MatchFrom,
  Save,
  SaveAsked,
  SaveContents,
  SaveWritten,
  SelectedCells,
  SidedFigures,
  ViewerQuestions,
} from "./questions.ts";
import { supervise } from "./supervise.ts";
import type { Cancellation } from "./supervise.ts";
import type { Side } from "../stale.ts";

/**
 * The one type a viewer holds a whole column as (ADR-0044), as the engine
 * names it. `other` is whatever polars holds that none of the rest describes.
 */
export type ColumnType =
  | "integer"
  | "float"
  | "date"
  | "datetime"
  | "time"
  | "duration"
  | "text"
  | "boolean"
  | "nested"
  | "other";

/** One column of the source, as `viewer.py` describes it. */
export type ViewerColumn = {
  /** What a window names the column's cells by. */
  key: string;
  name: string;
  type: ColumnType;
  /** Its longest values as the grid draws them, which its width opens fitted to (ADR-0029). */
  longest: string[];
  /** Why it has no text form, where it has none: its every cell is drawn unreadable (ADR-0042). */
  unreadable: string | null;
};

/**
 * A [[filter]] as the webview parses it from the [[filter bar]], and as the
 * engine receives it: the tree, never the text (ADR-0040). A `term` is a
 * [[search term]]; `and` and `or` hold two or more nodes, `not` one. A
 * `condition` names its column by key, and its value is already read at the
 * column's [[column type]]: a number, a boolean, a date as `2025-12-09`, a date
 * and time as `2025-12-09T10:30:00`, text, or `null` for missing.
 */
export type FilterNode =
  | { kind: "term"; text: string }
  | { kind: "condition"; column: string; op: Operator; value: FilterValue }
  | { kind: "and" | "or"; of: FilterNode[] }
  | { kind: "not"; of: FilterNode };

/** How a column condition compares: `~` is contains, ignoring case, in the drawn text. */
export type Operator = "=" | "!=" | ">" | ">=" | "<" | "<=" | "~";

/** A condition's value, at its column's type. */
export type FilterValue = number | boolean | string | null;

/** A value, and how many of the rows counted hold it. */
export type Counted = { value: string; count: number };

/**
 * How a column's values are distributed between its min and its max: twenty
 * counts at most, and the edges between them, one more — numbers, or dates as
 * polars prints them. The inner edges are short (`_breaks` in
 * `column_stats.py`), and the bars are counted at them: the first holds its
 * low edge, and each holds its high edge. One bar from a value to itself when
 * the column holds one value.
 */
export type Histogram = { counts: number[]; edges: Array<number | string> };

/**
 * One column's [[column stats]] over the rows the [[filter]] lets through, as
 * `column_stats.py` counts them. Counts, never shares: the Columns page works
 * those out against `rows`. What a column type does not have is empty or `null`.
 */
export type ColumnStats = {
  /** The column's key. */
  column: string;
  type: ColumnType;
  /** How many rows were counted: those the filter let through. */
  rows: number;
  missing: number;
  /** Different values, a missing one not among them; `null` for a nested column. */
  distinct: number | null;
  /**
   * A text, number or date column's five most common values, most common
   * first, and the rest of its values; none if `unique`. A number's are of
   * the values its mean is of. Each value as the grid draws it.
   */
  common: Counted[];
  common_other: number;
  /** Whether the column holds more than one value and none twice; `null` for a nested column. */
  unique: boolean | null;
  /** A text column's shortest and longest value, in characters; `null` for any other type, or with no values. */
  shortest: number | null;
  longest: number | null;
  /**
   * A number's, a date's or a text's min and max value, as the grid draws
   * them; a float's finite ones, and a text's in the order of its characters' code points.
   */
  low: string | null;
  high: string | null;
  /**
   * A number column's min and max value in the form its sum has (ADR-0103's
   * amendment): a whole number's or a Decimal's as text, every digit kept, and
   * a float's finite ones as numbers. `null` with no values, and for any other
   * type, whose min and max are `low` and `high` only.
   */
  min: string | number | null;
  max: string | number | null;
  /**
   * A number column's mean and median, of the values its histogram bins; `null` for
   * any other type, and for a float's that overflows (`column_stats.py` has why).
   * A date's or a datetime's median is a value of its type, as the grid draws it.
   */
  mean: number | null;
  median: number | string | null;
  /**
   * A number column's sample std dev (n − 1), of the same values as its mean;
   * `null` for any other type, with fewer than two values, or where it overflows.
   */
  std: number | null;
  /**
   * A number column's 25% and 75% quantiles, of the same values as its mean,
   * on a straight line between two values as its median is; `null` with no
   * values. A date's or a datetime's are values of its type, as the grid draws
   * them. `null` for any other type.
   */
  q25: number | string | null;
  q75: number | string | null;
  /** How many of a number column's values (those its mean is of) are zero, and below zero; `null` for any other type. */
  zeros: number | null;
  negatives: number | null;
  /**
   * A number column's sum, of the same values as its mean; `null` for any other type,
   * and where the column has no such values, as its mean is.
   * An integer's comes as text, every digit kept, since a JSON number loses digits
   * past 2^53, or as `null` where a 128-bit column's sum cannot be made exact;
   * a float's is a number, or `null` where it overflows (`column_stats.py` has why).
   */
  sum: string | number | null;
  /**
   * The decimals a number column's mean and float sum are written at, counted over
   * the same values as its mean (ADR-0103). An integer has 0, a Decimal its scale,
   * and a float the fewest that hold every value. It caps at 6, which float noise
   * gets. `null` for any other type.
   */
  decimals: number | null;
  /** A ranged column's bars; `null` with no values, or with a range past what a float holds. */
  histogram: Histogram | null;
  /** A float column's NaN and infinities, which its range and histogram leave out; `null` for any other type. */
  not_finite: number | null;
  /**
   * How many of a number column's values (those its mean is of) are below
   * Q1 − 3 × IQR, and above Q3 + 3 × IQR; `null` for any other type.
   */
  far_below: number | null;
  far_above: number | null;
  /**
   * A number column's two fences, which `far_below` and `far_above` count
   * past: Q1 − 3 × IQR rounded down and Q3 + 3 × IQR rounded up, to two
   * figures of 3 × IQR, so they are written short. `null` for any other type,
   * or with no values.
   */
  far_low: number | null;
  far_high: number | null;
  /**
   * How many of a text column's values read as a number with a decimal point,
   * a number with a decimal comma, a date and a datetime, by the rules its
   * column type is found by; `null` for any other type. The view decides
   * what share is enough to say so.
   */
  reads_number: number | null;
  reads_comma_number: number | null;
  reads_date: number | null;
  reads_datetime: number | null;
  /** A boolean column's trues and falses. */
  trues: number | null;
  falses: number | null;
};

/** What `viewer/open` answers — kilobytes, whatever the file's size (ADR-0011). */
export type Viewed = {
  columns: ViewerColumn[];
  /** How many rows the source has. */
  rows: number;
  /** What the file offered — a workbook's sheets, a csv's delimiter — and what was used. */
  file: Described;
};

/** What a caller wants told to it while a viewer is opening. */
export type ViewerWatchers = {
  progress?(report: Progress): void;
  cancellation?: Cancellation;
  /**
   * The engine has shaken hands, and the read is still to answer: its
   * [[engine memory]] can be sampled from now, so a long read can say it
   * (ADR-0098). Told again for the engine a retry starts.
   */
  started?(engine: EngineMemory): void;
};

/**
 * Every viewer that is open, and the promise that none outlives the window.
 *
 * Beside `Comparisons` rather than inside it: a viewer is not a comparison with
 * one side, and the two registries share the supervision rather than the type.
 */
export class Viewers {
  #host: EngineHost;
  #live = new Set<Viewer>();

  constructor(host: EngineHost) {
    this.#host = host;
  }

  /** How many viewer engines are running right now. */
  get live(): number {
    return this.#live.size;
  }

  /** Start an engine, name it the file and how to read it, and answer with the open viewer. */
  async open(
    path: string,
    watchers: ViewerWatchers = {},
    source: Source = UNSAID,
  ): Promise<Viewer> {
    const viewer = await supervise(
      this.#host.environment,
      watchers.cancellation,
      () => new Viewer(this, this.#host, path, watchers, source),
      () => stopped(path),
    );
    this.#live.add(viewer);
    return viewer;
  }

  /** Close every viewer still open. What the extension does on the way out. */
  dispose(): void {
    for (const viewer of [...this.#live]) {
      viewer.close();
    }
  }

  /** A viewer is no longer running, however it stopped. */
  forget(viewer: Viewer): void {
    this.#live.delete(viewer);
  }
}

export class Viewer implements ViewerQuestions, EngineMemory {
  #registry: Viewers;
  #host: EngineHost;
  #watchers: ViewerWatchers;
  #client: EngineClient | undefined;
  #crashListeners: Array<(reason: string) => void> = [];
  #memoryListeners: Array<(report: MemoryReport) => void> = [];
  #closing = false;
  /**
   * The filter run, the stats pass and the count of the [[selection figures]]
   * in flight, by the request id each went out under: what a cancel names
   * (ADR-0018). Only the latest of each is held, as an apply's is.
   */
  #running: Partial<Record<Latest, number>> = {};

  /** The file this viewer is of: the one it opened on, or the last it was moved onto by a read. */
  path: string;
  /** How the file is read: what the user chose over detection, or nothing. */
  source: Source;
  /** What the engine's environment turned out to be. Set by `start`. */
  versions!: Handshake;
  /** The source's columns and row count, as it opened. Set by `start`. */
  opened!: Viewed;

  constructor(
    registry: Viewers,
    host: EngineHost,
    path: string,
    watchers: ViewerWatchers,
    source: Source,
  ) {
    this.#registry = registry;
    this.#host = host;
    this.path = path;
    this.#watchers = watchers;
    this.source = source;
  }

  /** Spawn, shake hands and open the file. Leaves nothing running if any of it fails. */
  async start(interpreter: string): Promise<void> {
    const channels: EngineChannels = this.#host.spawn(
      interpreter,
      this.#host.engineRoot,
      this.#host.cache,
    );
    const client = new EngineClient(channels, {
      log: (text) => this.#log(text),
      progress: (report) => this.#watchers.progress?.(report),
      memory: (report) => this.#memoryListeners.forEach((listener) => listener(report)),
      exit: (reason) => this.#processEnded(reason),
    });
    this.#client = client;
    try {
      this.versions = await shakeHands(client);
      this.#watchers.started?.(this);
      this.opened = await client.request<Viewed>("viewer/open", {
        path: this.path,
        source: this.source,
      });
    } catch (failure) {
      this.close();
      throw failure;
    }
  }

  /**
   * Read the file again on the engine already running, under `source`.
   *
   * What the refresh asks, and a sheet or a source setting changed: the one
   * question the viewer opened with, asked of what is on disk now. Only an
   * answer replaces what was open and the source it was read under; a failure
   * leaves both, as it leaves the engine's (ADR-0024).
   *
   * A [[snapshot]]'s refresh is a new file rather than the old one
   * rewritten, since the engine scans a parquet in place and one overwritten
   * under a scroll is half a file; so a read can name `path`, and an answer
   * moves the viewer onto it.
   */
  async read(source: Source = this.source, path: string = this.path): Promise<Viewed> {
    const opened = await this.#live().request<Viewed>("viewer/open", { path, source });
    this.opened = opened;
    this.source = source;
    this.path = path;
    return opened;
  }

  /**
   * A screenful of rows from `start`, as the text the engine wrote.
   *
   * Relayed rather than read, as a comparison's window is: the host has no use
   * for its contents and cloning it parsed across `postMessage` measured 28
   * times the cost of the string (ADR-0011).
   */
  window(start: number, count: number, lens: Lens): Promise<string> {
    return this.#live().requestRaw("viewer/window", { start, count, lens: cut(lens) });
  }

  /**
   * Where the source's row `row` sits under the lens's sort and filter: what
   * keeps the user's place when the sort changes, as a comparison's `locate`
   * does across a lens.
   */
  async locate(row: number, lens: Lens): Promise<number> {
    const found = await this.#live().request<{ position: number }>("viewer/locate", {
      row,
      lens: cut(lens),
    });
    return found.position;
  }

  /**
   * The next or the previous cell with a [[filter match]] from `from`, of the
   * columns `shown` (ADR-0113). A viewer has one pane: the side is not sent,
   * and the stop has none.
   */
  async match(
    from: MatchFrom,
    direction: Direction,
    shown: readonly string[],
    lens: Lens,
  ): Promise<MatchAnswer> {
    const answer = await this.#live().request<{
      stop: { position: number; slot: string } | null;
      more: boolean;
    }>("viewer/match", {
      position: from.position,
      slot: from.slot,
      direction,
      shown,
      lens: cut(lens),
    });
    return { stop: answer.stop && { ...answer.stop, side: null }, more: answer.more };
  }

  /**
   * Run the lens's filter under its sort, and answer how many rows it lets
   * through.
   *
   * The engine holds what it matched, so the windows asked under this lens
   * afterwards are a screenful each; while it runs, the windows of the lens
   * on screen are still answered (ADR-0040). A run already in flight is
   * cancelled by its id first, since only the latest is wanted.
   */
  async filter(lens: Lens): Promise<number> {
    const answer = await this.#latest<{ rows: number }>("viewer/filter", { lens: cut(lens) });
    return answer.rows;
  }

  /**
   * The [[column stats]] of the column `column`, over the rows the lens's
   * filter lets through: a pass over the column, asked only when the user
   * asks. Stats already counting for another column or lens are cancelled
   * first, since the Columns page asks one column at a time. A viewer has one
   * side, so `side` says nothing to it.
   */
  stats(column: string, _side: Side, lens: Lens): Promise<ColumnStats> {
    return this.#latest<ColumnStats>("viewer/stats", {
      column,
      lens: { filter_tree: cut(lens).filter_tree },
    });
  }

  /** Ask `method`, cancelling the one of it still in flight: only the latest answer is wanted. */
  async #latest<T>(method: Latest, params: Record<string, unknown>): Promise<T> {
    this.#cancel(method);
    const started = this.#live().start<T>(method, params);
    this.#running[method] = started.id;
    try {
      return await started.answer;
    } finally {
      if (this.#running[method] === started.id) {
        delete this.#running[method];
      }
    }
  }

  /**
   * The cells of `columns` in the rows of `rows` — spans of row numbers, or of
   * places in the sort's order where `sorted` — that the filter lets through,
   * or in every row it does for none: the text a spreadsheet pastes, a tab
   * between cells and a line a row, under a line of the columns' names when
   * `header`. A viewer has one side and no runs, so `sides` and `opened` say
   * nothing to it.
   */
  async copy({ lens, rows, columns, header }: Copy): Promise<string> {
    const answer = await this.#live().request<{ text: string }>("viewer/copy", {
      rows,
      columns,
      header,
      lens: cut(lens),
    });
    return answer.text;
  }

  /**
   * The [[selection figures]] of the cells a copy of the same selection takes,
   * as the figures of each of `sides`: a viewer has one file, so each side
   * asked is of it, and no side asked has none. A count already in flight is
   * cancelled first, since only the latest is wanted.
   */
  async figures({ lens, rows, columns, sides }: SelectedCells): Promise<SidedFigures> {
    const answer = await this.#latest<{ figures: Figures }>("viewer/figures", {
      rows,
      columns,
      lens: cut(lens),
    });
    return Object.fromEntries(sides.map((side) => [side, answer.figures]));
  }

  /** What a [[save as]] of the rows the lens shows would hold, by `columns`. */
  contents({ lens, columns }: SaveAsked): Promise<SaveContents> {
    return this.#live().request<SaveContents>("viewer/contents", { columns, lens: cut(lens) });
  }

  /**
   * Write the rows the lens shows, by `columns`, to `path` as `format`, and
   * answer how many went in. A viewer has no runs, so `opened` says nothing to it.
   */
  async save(
    { lens, columns, what, format, path }: Save,
    cancellation?: Cancellation,
    written?: SaveWritten,
  ): Promise<number> {
    const answer = await this.#live().cancellable<{ rows: number }>(
      "viewer/save",
      { what, format, path, columns, lens: cut(lens) },
      cancellation,
      savingTold(written),
    );
    return answer.rows;
  }

  /**
   * The lens's filter as the polars code the engine runs it by:
   * `pl.scan_parquet` of the parquet it scans, `.filter` of the expression,
   * collected and printed. What Copy as Python copies.
   */
  async polars(lens: Lens): Promise<string> {
    const answer = await this.#live().request<{ code: string }>("viewer/polars", {
      lens: { filter_tree: cut(lens).filter_tree },
    });
    return answer.code;
  }

  /**
   * Abandon the filter run, the stats pass or the count of the figures in
   * flight, if there is one: the bar was emptied, the Columns page was left or
   * moved on, or the selection has changed.
   */
  cancel(kind: Cancellable): void {
    this.#cancel(LATEST[kind]);
  }

  #cancel(method: Latest): void {
    const id = this.#running[method];
    if (id === undefined) {
      return;
    }
    this.#client?.notify("cancel", { id });
    delete this.#running[method];
  }

  #live(): EngineClient {
    if (!this.#client) {
      throw new EngineError(INTERNAL, "The Captain Grid engine is not running.");
    }
    return this.#client;
  }

  /** Whether the engine is still there. */
  get alive(): boolean {
    return this.#client?.alive ?? false;
  }

  /** Be told when the engine dies of its own accord, and how. */
  onCrash(listener: (reason: string) => void): void {
    this.#crashListeners.push(listener);
  }

  sampling(on: boolean): void {
    this.#client?.notify(SAMPLING, { on });
  }

  sample(): void {
    this.#client?.notify(SAMPLE);
  }

  onMemory(listener: (report: MemoryReport) => void): void {
    this.#memoryListeners.push(listener);
  }

  /** Stop the engine. Closing an already-closed viewer is not an error. */
  close(): void {
    this.#closing = true;
    this.#client?.dispose();
    this.#registry.forget(this);
  }

  /** The same file again, on a new process: a crashed engine took the source with it. */
  retry(): Promise<Viewer> {
    this.close();
    const { cancellation: _stale, ...watchers } = this.#watchers;
    return this.#registry.open(this.path, watchers, this.source);
  }

  /** The process ended without being asked to. That is a crash. */
  #processEnded(reason: string): void {
    this.#registry.forget(this);
    if (this.#closing) {
      return;
    }
    for (const listener of this.#crashListeners) {
      listener(reason);
    }
  }

  /** The engine's stderr, labelled with the file it is about, since one channel holds every engine's. */
  #log(text: string): void {
    for (const line of text.split(/\r?\n/)) {
      if (line) {
        this.#host.log(`[${basename(this.path)}] ${line}`);
      }
    }
  }
}

/** The requests of which only the latest is wanted, and so cancel the one before. */
type Latest = "viewer/filter" | "viewer/stats" | "viewer/figures";

/** The viewer's own method for each kind of run a cancel names. */
const LATEST: Record<Cancellable, Latest> = {
  filter: "viewer/filter",
  stats: "viewer/stats",
  figures: "viewer/figures",
};

/**
 * The grid's whole lens cut down to what a viewer's is: its sort and its
 * filter tree. The statuses, the context and the column counts are a
 * comparison's alone.
 */
function cut(lens: Lens): { sort: readonly Sorted[]; filter_tree: FilterNode | null } {
  return { sort: lens.sort, filter_tree: lens.filter_tree ?? null };
}

/** A [[source]] that says nothing: the first sheet, and whatever a csv is detected as. */
export const UNSAID: Source = { sheet: null, delimiter: null, encoding: null, header_row: 0 };

/** A viewer the caller stopped before it had finished opening (ADR-0028). */
function stopped(path: string): EngineError {
  return new EngineError(CANCELLED, `Captain Grid stopped opening ${basename(path)}.`, { path });
}

/** The last segment of a path, whichever separator the platform wrote it with. */
export function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}
