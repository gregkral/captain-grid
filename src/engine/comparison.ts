/**
 * One comparison, one engine process, and the process dying with it.
 *
 * ADR-0011 puts the 1-3 GB of a large pair in a child process rather than in
 * the extension host that also runs the user's language servers, and gets two
 * properties from that which this file exists to keep: **the process exits when
 * the comparison closes**, so a day of comparisons leaves nothing resident, and
 * **a crash fails one comparison rather than the session**, so the user loses a
 * tab and not their work. Both are true here because a `Comparison` owns
 * exactly one client and nothing is shared between two of them.
 *
 * Opening is three steps in a fixed order, and the order is ADR-0018's:
 * resolve the environment, shake hands, then name the files. Every step can
 * fail as one of the closed set's codes, and a failure at any of them leaves no
 * process running.
 *
 * Retrying is a new process over the same pair rather than a resurrection of
 * the old one. There is nothing in a dead engine worth recovering — it held the
 * frames and they went with it — so the honest retry is the one the user would
 * do by hand.
 */
import { EngineClient, SAMPLE, SAMPLING, savingTold } from "./client.ts";
import type { EngineChannels, MemoryReport, Progress } from "./client.ts";
import { describeEnvironment, resolveEnvironment } from "./environment.ts";
import type { Environment, EnvironmentSources } from "./environment.ts";
import { CANCELLED, EngineError, INTERNAL } from "./errors.ts";
import type { SpawnEngine } from "./process.ts";
import { supervise } from "./supervise.ts";
import type { Cancellation } from "./supervise.ts";
import type {
  Cancellable,
  ComparisonQuestions,
  Copy,
  Direction,
  EngineMemory,
  MatchAnswer,
  MatchFrom,
  Save,
  SaveAsked,
  SaveContents,
  SaveWritten,
  SelectedCells,
  SidedFigures,
  Tally,
} from "./questions.ts";
import type { ColumnStats, ColumnType, FilterNode } from "./viewer.ts";
import type { Side } from "../stale.ts";

export type { Cancellation };

/**
 * The protocol version this front end speaks.
 *
 * `engine/captain_grid_engine/protocol.py` states the same number, and the handshake
 * is where the two are held to it (ADR-0018). Still below one: every method
 * ADR-0011 names is here now, and the surface has not yet held still long
 * enough to spend the number that says so.
 */
export const PROTOCOL = "0.34";

/**
 * The two files a comparison is of, and what each is called when its file's
 * name would say nothing — a [[snapshot]] is a temp parquet, and is
 * named by where it was taken. Only `left` and `right` reach the engine.
 *
 * A side is `null` where it has no file: a file deleted in its change, compared
 * against nothing. The engine reads it as the other side's columns with no rows,
 * and `names` has to say what it is, since there is no file name to say it.
 * `names` can name one side only. This is a snapshot compared with a file
 * (`captain_grid.compare`): the file side has the name of its path, as any file has.
 */
export type ComparisonPaths = {
  left: string | null;
  right: string | null;
  names?: { left?: string; right?: string };
  /**
   * Which sides are [[snapshot]]s, one flag for each side. A snapshot side has
   * no *Read as* (ADR-0078) and no path field. A pair with no snapshot omits it.
   */
  snapshots?: { left: boolean; right: boolean };
  /**
   * A pair with a side at a git version, which reads temp copies (`names`),
   * as a link names it: what an [[orphaned tab]]'s Reopen opens (ADR-0081).
   */
  linked?: LinkedPair;
};

/** A pair as a `vscode://` link names it: each side's file, and the git ref of a side at a version. */
export type LinkedPair = { left: string; right: string; refs: { left?: string; right?: string } };

/** What `initialize` answers: what Captain Grid's environment resolved to. */
export type Handshake = {
  protocol: string;
  polars: string | null;
  fastexcel: string | null;
};

/**
 * The whole comparison counted, reported whatever a lens hides (ADR-0012).
 *
 * The field names are the wire's, which are `Summary`'s in `result.py`. They
 * are spelled out rather than left as a bag of numbers because a rename on one
 * side of a contract with two implementations should not read here as a zero.
 */
export type Summary = {
  unchanged: number;
  changed: number;
  added: number;
  removed: number;
  rows: number;
  /** How many columns the right file has and the left does not. */
  added_columns: number;
  removed_columns: number;
  /** How many columns either file could not read, which were not compared (ADR-0042). */
  unreadable_columns: number;
  /**
   * How many rows differ in each column, keyed by the column's key (ADR-0025).
   *
   * Over the rows present on both sides only: an [[orphan row]] differs in
   * every column trivially, and counting one would make every column look busy
   * in any comparison that added a row. A column with nothing to report is
   * absent rather than present at zero, because the mark a header carries is
   * only worth having if its absence means something.
   */
  column_differences: Record<string, ColumnDifferences>;
};

/**
 * What became of one aligned row, as the engine's `result.py` names it.
 *
 * A window's entries carry it, the [[row mark]] marks it, and the
 * [[difference map]] counts by it. One spelling for all three, because they are
 * three readings of the same fact about the [[row alignment]].
 */
export type RowStatus = "unchanged" | "changed" | "added" | "removed";

/** A row status that is one of the differences — everything but `unchanged`. */
export type DifferingStatus = Exclude<RowStatus, "unchanged">;

/**
 * Where the differences are over the full alignment, in bands (ADR-0025).
 *
 * The caller names `buckets` and is told how many changed, added and removed
 * rows fall in each — one aggregation over the row statuses the engine already
 * holds, bounded by the bucket count and not by the row count, and kilobytes at
 * any file size. One list per differing status, all of the same length, because
 * a band saying only that *something happened here* would not tell a block of
 * edits from a block of inserts.
 *
 * No lens: the map's job is the shape of the file, and a map of the filtered
 * view would report that the differences are everywhere. The bands are
 * alignment indices, which is what a click on one resolves through `locate`.
 */
export type DifferenceMap = {
  buckets: number;
  /** How many rows the full alignment has, which is what the bands divide. */
  rows: number;
  /**
   * Each band's first differing row, as an alignment index: where a click on it goes.
   *
   * A band is thousands of rows of a large file and its differences can be a
   * handful anywhere inside it, so the band's own first row is not where they
   * are. `null` for a band with nothing in it.
   */
  first: (number | null)[];
  /** Each band's last differing row, so that it can say which rows it is about. */
  last: (number | null)[];
} & Record<DifferingStatus, number[]>;

/** How many rows differ in one column, split by whether the difference counts. */
export type ColumnDifferences = {
  changed: number;
  /** Rows whose difference here is an [[unimportant difference]] (ADR-0004). */
  minor: number;
};

/**
 * One column of the both-sides layout, as `columns.py` describes it.
 *
 * A window's cells are addressed by `key`, so this is what a front end joins
 * the two together on. `status` is `unchanged`, `added` or `removed` — a column
 * only one file has is a verdict on every row, not just on the header.
 */
export type Column = {
  key: string;
  name: string;
  left_name: string | null;
  right_name: string | null;
  left_index: number | null;
  right_index: number | null;
  status: "unchanged" | "added" | "removed";
  ignored: boolean;
  /**
   * The column's longest values on each side, by character count, over every
   * row of that file: what the view measures to open the column at the width
   * its content needs (ADR-0029). A handful each, cut short, and none on a side
   * that does not have the column.
   */
  left_longest: string[];
  right_longest: string[];
  /**
   * Each side's [[column type]], as a [[viewer]] of that file would say it
   * (ADR-0044), and none on a side that does not have the column. What that
   * pane's header draws and its values align by; the cells still compare by
   * [[inferred type]].
   */
  left_type: ColumnType | null;
  right_type: ColumnType | null;
  /**
   * Why each side's column could not be read, where it could not: a column with
   * no text form (ADR-0042). Such a column is not compared, so it changes no
   * row, and its cells hold nothing to draw.
   */
  left_unreadable: string | null;
  right_unreadable: string | null;
};

/**
 * The conditions of a [[filter]] each file could not be asked — a column it
 * lacks, or a value that does not read at its [[column type]] — so they failed
 * there (ADR-0062). As the tree sent them.
 */
export type LeftOut = { left: FilterNode[]; right: FilterNode[] };

/**
 * What a comparison's [[filter]] run answers (ADR-0062): the conditions each
 * file could not be asked, and the column slots, by key, in which its terms
 * matched a cell among the rows let through. No count: the bar's count comes
 * from the window's total and the [[summary]].
 */
export type FilterRun = { left_out: LeftOut; holding: string[] };

/** What the user is shown about a finished comparison, never which rows paired. */
export type Lens = {
  /**
   * The statuses whose rows show, one for each [[status switch]] that is on;
   * the rest collapse into runs, each counted by status.
   */
  statuses: RowStatus[];
  /**
   * The [[kind]]s the [[difference cursor]] stops at: the ticked kinds, on
   * *All* as on *Differences* (ADR-0108). A filter or a pressed count puts it
   * aside, as it does `statuses`.
   */
  stops: DifferingStatus[];
  /** Unchanged rows either side of each block of differences. */
  context: number;
  /**
   * The columns the rows are ordered by, first priority first; empty is the
   * alignment's own order. The engine keeps the ordering, because only it holds
   * every row.
   */
  sort: Sorted[];
  /**
   * The column counts pressed in the headers; empty is the rows of
   * `statuses`. With any, a row shows when any of them counts it, and only
   * those rows are what the lens keeps and the cursor walks.
   */
  filter: Filtered[];
  /**
   * The [[filter]] the [[filter bar]] was parsed into, or nothing for every row
   * (ADR-0040): the tree, never its text, under a name that is not the
   * [[column filter]]'s, which is `filter`, nor a viewer's alone, since
   * ADR-0062 gives a comparison one too. The grid holds one lens whichever tab
   * it is in; a viewer's host sends this on beside the sort.
   */
  filter_tree?: FilterNode | null;
};

/**
 * One column's count, pressed: the rows differing in that column, in that
 * tier. The summary's counts by status are the [[status switch]]es instead,
 * which the lens carries as its `statuses`.
 */
export type Filtered = { column: string; kind: DifferingKind };

/** The two tiers a column's count comes in: real differences, and unimportant ones. */
export type DifferingKind = "changed" | "minor";

/** Which way one column of a sort runs. The engine's own two words. */
export type SortDirection = "ascending" | "descending";

/** One column of a sort, named by its key. */
export type Sorted = { column: string; direction: SortDirection };

/** Whether the key column was the user's decision or the engine's proposal. */
export type KeyOrigin = "proposed" | "chosen";

/**
 * The [[comparison profile]] as the wire carries it (ADR-0013).
 *
 * Roles as two lists of column keys, because a column has one role and the
 * engine derives both lists from it (ADR-0004); a column in neither is
 * `standard`. `origin` is whose the key is: `proposed` keeps a key the engine
 * picked marked as one, `chosen` is a profile a person has touched — so nothing
 * is proposed over it even where it names no key at all. A profile with no
 * `origin` is a pair nobody has configured, and the engine proposes.
 */
export type Profile = {
  key: string[];
  ignored: string[];
  /** Each [[rule]] by the engine's own name for it, on or off. */
  rules: Record<string, boolean>;
  epsilon: number;
  spine: string;
  origin: KeyOrigin;
  /** How the left file is read. */
  left: Source;
  /** How the right file is read. */
  right: Source;
};

/**
 * How one side's file is read (a [[source]]): which sheet of a workbook, a
 * csv's delimiter and encoding, and the [[header row]] of either. `null` is
 * "work it out" — the first sheet, and whatever detection finds. A field that
 * does not apply to the file's format is carried and ignored.
 */
export type Source = {
  sheet: string | null;
  delimiter: string | null;
  encoding: string | null;
  /**
   * The row of a file that holds the column names, counted from 0, or
   * `"none"`, where every row is data; nothing guesses it. A typed file's
   * stored names are row 0 (ADR-0064, ADR-0078, ADR-0084).
   */
  header_row: HeaderRow;
};

/**
 * A [[header row]]: a row number counted from 0, or `"none"`, a file whose
 * every row is data (ADR-0084). The word and not a null, since a null on the
 * wire and in a stored record already means row 0. `NO_HEADER_ROW` in
 * `profile.ts` is the word.
 */
export type HeaderRow = number | "none";

/**
 * What reading one file found out, and what it did about its [[source]].
 *
 * Detection is reported even where the user overrode it, because an override
 * only reads as one beside what it overrode.
 */
export type Described = {
  /** `csv`, `xlsx` or `parquet`: which of the fields below mean anything. */
  format: string;
  /** A workbook's sheets, in its own order. */
  sheets: string[];
  /** The sheet that was read. */
  sheet: string | null;
  /** The [[header row]] the file was read from, counted from 0, or none (ADR-0064, ADR-0078, ADR-0084). */
  header_row: HeaderRow;
  /**
   * Whether the file has a [[header row]] *Read as* can set: a csv, a workbook,
   * or a typed file (a parquet, an Arrow file or JSON lines). The engine says
   * it of a [[snapshot]] too, and the tab masks it (`snapshotFile`). Not said by
   * `format`, since every typed file says `parquet`.
   */
  headed: boolean;
  /** A sheet the source named that the workbook has none of; the first was read instead. */
  missing_sheet: string | null;
  delimiter: string | null;
  detected_delimiter: string | null;
  encoding: string | null;
  detected_encoding: string | null;
  /**
   * Whether a csv was read as one column because no delimiter Captain Grid reads
   * split it, though its rows look split: by more than one character, or by
   * width. Never where the user chose the delimiter.
   */
  unsplit: boolean;
};

/** What each side's file offered, and how it was read. */
export type Files = { left: Described; right: Described };

/**
 * A [[comparison profile]] as a pair is opened under one, which need not say
 * everything an applied one does.
 *
 * A profile the host remembered outlives the version of Captain Grid that wrote it,
 * and a field whose meaning has moved since is left out rather than carried:
 * absent is a real answer on the wire, and the engine compares at its own
 * default where the profile says nothing (ADR-0006).
 */
export type Remembered = Omit<Profile, "epsilon" | "left" | "right"> & {
  epsilon?: number;
  left?: Source;
  right?: Source;
};

/**
 * A profile with no word on whose the key is: what a new pair carries from one
 * whose key the engine proposed (`swap.ts`), the key left out, so the engine
 * proposes again over the roles that stay.
 */
export type Unowned = Omit<Remembered, "origin">;

/**
 * What a pair is opened under: what it remembered or carried, or — a pair
 * nobody has configured — only the [[rule]]s and [[epsilon]] the user's
 * settings hold. Without an `origin` nothing says whose the key is, so the
 * engine proposes one.
 */
export type Opening =
  | Remembered
  | Unowned
  | Pick<Profile, "rules" | "epsilon">
  | Record<string, never>;

/** Roles a layout could not place, in the two lists a [[comparison profile]] holds them as. */
export type DroppedRoles = { key: string[]; ignored: string[] };

/** What `open` and `profile` answer — kilobytes, whatever the file size (ADR-0011). */
export type Opened = {
  columns: Column[];
  key: { columns: string[]; origin: KeyOrigin };
  summary: Summary;
  /** The profile this alignment was made under, as the engine settled it. */
  profile: Profile;
  /**
   * The [[column role]]s the layout could not place, by the key they named.
   *
   * A profile is remembered per pair of paths and outlives the layout it was
   * written against, so a saved key can name a column this comparison does not
   * have — the file that grew a second `price` renames the column the key named
   * (ADR-0030). The engine drops those roles from what it aligns by and reports
   * them here, and the host writes them back beside the settled ones, so a role
   * is dropped from the comparison and never from the user's decision.
   */
  dropped: DroppedRoles;
  /** What each file offered — a workbook's sheets, a csv's delimiter and encoding — and what was used. */
  files: Files;
};

/** Everything a comparison needs from the world outside it, all injectable. */
export type EngineHost = {
  /**
   * Captain Grid's environment, re-asked per comparison: it can be built, rebuilt
   * or damaged between one and the next.
   */
  environment: () => Promise<Environment>;
  spawn: SpawnEngine;
  /** The directory holding `captain_grid_engine`, put on the interpreter's path. */
  engineRoot: string;
  /**
   * The window's [[normalised parquet]] directory, named to every engine the
   * window starts so that none converts a file another already has (ADR-0044).
   */
  cache?: string;
  /** Where the engine's stderr goes. An output channel, in the extension. */
  log(text: string): void;
};

/** What a caller wants told to it while a comparison is opening or running. */
export type ComparisonWatchers = {
  progress?(report: Progress): void;
  /**
   * How the caller says it has changed its mind, while `open` is still in flight.
   *
   * It travels beside `progress` because it belongs to the same moment: the two
   * are what a progress notification is made of, one reporting and one acting.
   */
  cancellation?: Cancellation;
  /**
   * The engine has shaken hands, and the pair is still to answer: its
   * [[engine memory]] can be sampled from now, so a long comparison can say
   * it (ADR-0098). Told again for the engine a retry starts.
   */
  started?(engine: EngineMemory): void;
};

/** The default host: Captain Grid's own environment, the real child process. */
export function engineHost(
  sources: EnvironmentSources,
  spawn: SpawnEngine,
  engineRoot: string,
  cache: string | undefined,
  log: (text: string) => void,
): EngineHost {
  // What the log last said the environment is: said again only when it changes,
  // so the answer to "which polars is this on" is there without a line per tab.
  let said: string | undefined;
  return {
    environment: async () => {
      const environment = await resolveEnvironment(sources);
      if (environment.state === "ready") {
        const sentence = describeEnvironment(environment);
        if (sentence !== said) {
          said = sentence;
          log(sentence);
        }
      }
      return environment;
    },
    spawn,
    engineRoot,
    cache,
    log,
  };
}

/**
 * Every comparison that is open, and the promise that none outlives the window.
 *
 * The registry exists so that "the engine exits when the comparison closes" has
 * somewhere to also mean "and when VS Code does": a comparison removes itself
 * when it closes or when its process dies, and `dispose` closes what is left.
 */
export class Comparisons {
  #host: EngineHost;
  #live = new Set<Comparison>();

  constructor(host: EngineHost) {
    this.#host = host;
  }

  /** How many engines are running right now. */
  get live(): number {
    return this.#live.size;
  }

  /**
   * Start an engine, hand it the pair, and answer with the open comparison.
   *
   * Nothing is registered until `open` has answered, so a pair that fails to
   * open leaves the registry exactly as it found it.
   */
  async open(
    paths: ComparisonPaths,
    watchers: ComparisonWatchers = {},
    profile: Opening = {},
  ): Promise<Comparison> {
    const comparison = await supervise(
      this.#host.environment,
      watchers.cancellation,
      () => new Comparison(this, this.#host, paths, watchers, profile),
      () => stopped(paths),
    );
    this.#live.add(comparison);
    return comparison;
  }

  /** Close every comparison still open. What the extension does on the way out. */
  dispose(): void {
    for (const comparison of [...this.#live]) {
      comparison.close();
    }
  }

  /** A comparison is no longer running, however it stopped. */
  forget(comparison: Comparison): void {
    this.#live.delete(comparison);
  }
}

export class Comparison implements ComparisonQuestions, EngineMemory {
  #registry: Comparisons;
  #host: EngineHost;
  #watchers: ComparisonWatchers;
  #client: EngineClient | undefined;
  #crashListeners: Array<(reason: string) => void> = [];
  #memoryListeners: Array<(report: MemoryReport) => void> = [];
  #busyListeners: Array<() => void> = [];
  #closing = false;

  #paths: ComparisonPaths;
  /** What the engine's environment turned out to be. Set by `start`. */
  versions!: Handshake;
  /**
   * The column layout, the key and the summary of the last read.
   *
   * Set by `start`, which reads every pair as it opens (ADR-0024). Replaced
   * wholesale by a re-read: what comes back is a new alignment over the same
   * profile.
   */
  opened!: Opened;
  /**
   * The profile every read of this pair is made under.
   *
   * Held here rather than passed in by whoever asks for a read, because a
   * refresh is the same comparison again and not a new one: "what the user gets
   * back is a new alignment over the same profile, with the same [[key column]]s
   * and the same [[rule]]s" (ADR-0024). The last profile the user applied, or
   * the one remembered for the pair; one with no `origin` — the settings'
   * rules and epsilon alone — is a pair nobody has configured, which the
   * engine proposes a key for.
   */
  #profile: Opening;
  /**
   * The apply in flight, by the request id it went out under.
   *
   * The id is what a cancel names (ADR-0018). Only the latest apply is held: an
   * earlier one has already been cancelled, and its answer — `cancelled`, or a
   * result that beat the cancel to the engine — is its own caller's to handle.
   */
  #applying: number | undefined;
  /** The read in flight, by the request id a cancel names, as `#applying` is. */
  #reading: number | undefined;
  /**
   * The [[filter]] run and the stats pass in flight, by the request id a
   * cancel names, as `#applying` is.
   */
  #running: Partial<Record<Cancellable, number>> = {};
  /**
   * The counts of the [[selection figures]] in flight, by request id. A
   * selection of rows or columns asks each side apart, so that each foot fills
   * when its own side is done: more than one can be in flight, and a cancel
   * names each.
   */
  #figuring = new Set<number>();
  /**
   * Where progress goes while a read is in flight.
   *
   * A read has its own notification each time it is asked for — the one that
   * opened the pair is long closed by the time the user presses refresh — so
   * this is swapped for the duration rather than fixed when the client is built.
   */
  #progress: ((report: Progress) => void) | undefined;

  constructor(
    registry: Comparisons,
    host: EngineHost,
    paths: ComparisonPaths,
    watchers: ComparisonWatchers,
    profile: Opening,
  ) {
    this.#registry = registry;
    this.#host = host;
    this.#paths = paths;
    this.#watchers = watchers;
    this.#progress = watchers.progress;
    this.#profile = profile;
  }

  /** The pair as last read. A comparison of [[snapshot]]s moves on from it at a refresh. */
  get paths(): ComparisonPaths {
    return this.#paths;
  }

  /**
   * Spawn, shake hands and read the pair.
   *
   * Every pair, whatever its size: the user asked for these two files, and
   * asking them again whether they meant it is a second question they did not
   * ask (ADR-0024). Leaves nothing running if any of it fails.
   */
  async start(interpreter: string): Promise<void> {
    const channels: EngineChannels = this.#host.spawn(
      interpreter,
      this.#host.engineRoot,
      this.#host.cache,
    );
    const client = new EngineClient(channels, {
      log: (text) => this.#log(text),
      progress: (report) => this.#progress?.(report),
      memory: (report) => this.#memoryListeners.forEach((listener) => listener(report)),
      exit: (reason) => this.#processEnded(reason),
    });
    this.#client = client;
    try {
      this.versions = await shakeHands(client);
      this.#watchers.started?.(this);
      await this.read();
    } catch (failure) {
      this.close();
      throw failure;
    }
  }

  /**
   * Read both files and compare them, on the process that is already running.
   *
   * The read `start` does and every re-read the user asks for, because they are
   * one question asked twice (ADR-0024). Nothing is spawned: the process already
   * exists, already holds the profile, and the [[normalised parquet]] cache is
   * keyed by each source's path, modification time and size (ADR-0020), so the
   * side that did not change is not converted again and the side that did is
   * converted once.
   *
   * A read that fails leaves the previous alignment live — the engine keeps the
   * comparison it had on a failed `open` — so a file deleted between the
   * announcement and the press is an [[engine error]] over a view that still
   * shows what it showed before.
   *
   * `paths` is another pair to read in this one's place: a comparison of
   * [[snapshot]]s is refreshed by taking both again, into new files, since
   * the engine is still scanning the old ones while it reads. The comparison is
   * of the new pair once the read answers, and of the old one if it fails.
   *
   * `profile` is what another pair opens under: a side pointed at another file
   * is a new pair, which starts with what is remembered for it or with nothing
   * (`swap.ts`), and is read under that from then on. A read that fails keeps
   * the profile, as it keeps the pair, and so does one cancelled (`cancelRead`).
   */
  async read(
    progress?: (report: Progress) => void,
    paths: ComparisonPaths = this.paths,
    profile: Opening = this.#profile,
  ): Promise<Opened> {
    if (!this.#client) {
      throw new EngineError(INTERNAL, "The Captain Grid engine is not running.");
    }
    this.#progress = progress ?? this.#watchers.progress;
    const started = this.#client.start<Opened>("open", {
      left: paths.left,
      right: paths.right,
      profile,
    });
    this.#reading = started.id;
    this.#busyChanged();
    try {
      this.opened = await started.answer;
      this.#paths = paths;
      this.#profile = profile;
      return this.opened;
    } finally {
      if (this.#reading === started.id) {
        this.#reading = undefined;
        this.#busyChanged();
      }
      this.#progress = this.#watchers.progress;
    }
  }

  /**
   * Stop the read in flight, if there is one: a request, as `cancelApply` is,
   * so the read rejects with `cancelled` and the comparison stays what it was.
   * Another sheet's tab pressed while one is read cancels it for that one.
   */
  cancelRead(): void {
    if (this.#reading === undefined) {
      return;
    }
    this.#client?.notify("cancel", { id: this.#reading });
    this.#reading = undefined;
    this.#busyChanged();
  }

  /**
   * Recompute the comparison under a profile the user applied (ADR-0013).
   *
   * `profile` on the engine that is already running, over the two tables it
   * already holds: an apply is not a re-read, so a file that has moved on disk
   * stays announced rather than being read behind the user's back (ADR-0024).
   *
   * An apply already in flight is cancelled by its request id before this one
   * goes out, so the engine abandons the older recomputation at its next phase
   * boundary rather than finishing work nobody is waiting for. While either
   * runs, the previous alignment is live and every window is answered from it.
   *
   * Rejects with `cancelled` when the user cancels it, and the comparison is then
   * exactly what it was: the same alignment, and the same profile for the next
   * refresh to read under.
   *
   * An `Opening` rather than a whole profile, for a side put on another sheet
   * that nothing is remembered for: with no word on whose the key is, the
   * engine proposes one, as it does for a pair opened for the first time.
   */
  async apply(profile: Opening): Promise<Opened> {
    if (!this.#client) {
      throw new EngineError(INTERNAL, "The Captain Grid engine is not running.");
    }
    this.cancelApply();
    const started = this.#client.start<Opened>("profile", { profile });
    this.#applying = started.id;
    this.#busyChanged();
    try {
      this.opened = await started.answer;
      this.#profile = profile;
      return this.opened;
    } finally {
      if (this.#applying === started.id) {
        this.#applying = undefined;
        this.#busyChanged();
      }
    }
  }

  /**
   * Compare the two tables the engine holds again, in the other direction
   * (ADR-0067): `exchange` on the process that is already running. No file is
   * read again.
   *
   * A recomputation as an apply is: it goes out under `#applying`, so
   * `cancelApply` stops it, and a cancelled or failed one leaves the pair and
   * the profile as they were. The caller asks for it only while nothing else
   * recomputes or reads: an exchange does not cancel an apply. Once it lands,
   * each side's path and name is on the other side, and so is each side's
   * [[source]] in the profile a refresh reads under. A profile that said
   * nothing of whose the key is takes the one the engine settled, so a refresh
   * does not propose a key afresh for the new order.
   */
  async exchange(): Promise<Opened> {
    if (!this.#client) {
      throw new EngineError(INTERNAL, "The Captain Grid engine is not running.");
    }
    const started = this.#client.start<Opened>("exchange", {});
    this.#applying = started.id;
    this.#busyChanged();
    try {
      this.opened = await started.answer;
      this.#paths = exchanged(this.#paths);
      const held = this.#profile;
      this.#profile = "origin" in held ? exchangedProfile(held as Remembered) : this.opened.profile;
      return this.opened;
    } finally {
      if (this.#applying === started.id) {
        this.#applying = undefined;
        this.#busyChanged();
      }
    }
  }

  /** Whether a read is running that nobody has cancelled. */
  get reading(): boolean {
    return this.#reading !== undefined;
  }

  /** Whether an apply is running that nobody has cancelled. */
  get applying(): boolean {
    return this.#applying !== undefined;
  }

  /**
   * Stop the apply in flight, if there is one.
   *
   * A request, not a kill: the engine unwinds at its next phase boundary and
   * the alignment on screen stays live, which is the whole difference between
   * this and cancelling a comparison that is still opening (ADR-0028).
   */
  cancelApply(): void {
    if (this.#applying === undefined) {
      return;
    }
    this.#client?.notify("cancel", { id: this.#applying });
    this.#applying = undefined;
    this.#busyChanged();
  }

  /**
   * Run the [[filter]] in `lens`, the pass over both files it costs, and
   * answer once the engine holds what it lets through (ADR-0062). While it
   * runs, the windows of the lens on screen are still answered. A run already
   * in flight is cancelled by its id first, since only the latest is wanted,
   * as a viewer's is. What comes back is the conditions each file could not
   * be asked, and the columns its terms matched a cell in. No count comes
   * back: the bar's count comes from the window's total and the [[summary]].
   */
  filter(lens: Lens): Promise<FilterRun> {
    return this.#latest<FilterRun>("filter", { lens });
  }

  /**
   * The [[column stats]] of `side`'s file in the column slot `column`, over
   * that file's rows the lens's filter lets through: what one side of the Columns page
   * shows. Only the filter goes: the status switches choose aligned rows, not
   * a file's rows. Stats already counting are cancelled first, as a viewer's
   * are.
   */
  stats(column: string, side: Side, lens: Lens): Promise<ColumnStats> {
    return this.#latest<ColumnStats>("stats", {
      column,
      side,
      lens: { filter_tree: lens.filter_tree ?? null },
    });
  }

  /** Ask `kind`, cancelling the one of it still in flight: only the latest answer is wanted. */
  async #latest<T>(kind: Cancellable, params: Record<string, unknown>): Promise<T> {
    this.cancel(kind);
    if (!this.#client) {
      throw new EngineError(INTERNAL, "The Captain Grid engine is not running.");
    }
    const started = this.#client.start<T>(kind, params);
    this.#running[kind] = started.id;
    try {
      return await started.answer;
    } finally {
      if (this.#running[kind] === started.id) {
        delete this.#running[kind];
      }
    }
  }

  /**
   * Abandon the filter run or the stats pass in flight, if there is one: the
   * bar was emptied or run again, or the Columns page was left or moved on. Of
   * the figures, every count in flight: the selection has changed.
   */
  cancel(kind: Cancellable): void {
    if (kind === "figures") {
      for (const id of this.#figuring) {
        this.#client?.notify("cancel", { id });
      }
      return this.#figuring.clear();
    }
    const id = this.#running[kind];
    if (id === undefined) {
      return;
    }
    this.#client?.notify("cancel", { id });
    delete this.#running[kind];
  }

  /**
   * A screenful of rows from `start` under `lens`, as the JSON text the engine
   * wrote: relayed rather than read, because the host has no use for its
   * contents and cloning it parsed across `postMessage` measured 28 times the
   * cost of the string (ADR-0011).
   */
  window(start: number, count: number, lens: Lens): Promise<string> {
    return this.#relay("window", { start, count, lens });
  }

  /** Where the row at alignment index `index` sits under `lens`. */
  async locate(index: number, lens: Lens): Promise<number> {
    const found = await this.#request<{ position: number }>("locate", {
      alignment_index: index,
      lens,
    });
    return found.position;
  }

  /** The cells a copy is of, as the text a spreadsheet pastes. */
  async copy({ lens, rows, opened, columns, sides, header }: Copy): Promise<string> {
    const copied = await this.#request<{ text: string }>("copy", {
      lens,
      rows,
      opened,
      columns,
      sides,
      header,
    });
    return copied.text;
  }

  /**
   * The [[selection figures]] of each of `sides`, of the cells a copy of them
   * takes. A count in flight for another side is left to run: the view cancels
   * the counts of a selection it has left (`cancel("figures")`).
   */
  async figures({ lens, rows, opened, columns, sides }: SelectedCells): Promise<SidedFigures> {
    if (!this.#client) {
      throw new EngineError(INTERNAL, "The Captain Grid engine is not running.");
    }
    const started = this.#client.start<{ figures: SidedFigures }>("figures", {
      lens,
      rows,
      opened,
      columns,
      sides,
    });
    this.#figuring.add(started.id);
    try {
      return (await started.answer).figures;
    } finally {
      this.#figuring.delete(started.id);
    }
  }

  /** What a [[save as]] of each file would hold, and the rows of each status the lens shows. */
  contents({ lens, opened, columns }: SaveAsked): Promise<SaveContents> {
    return this.#request<SaveContents>("contents", { lens, opened, columns });
  }

  /**
   * Write the [[difference file]], or one file's rows its pane shows, to
   * `path` as `format`, and answer how many rows went in.
   */
  async save(
    { lens, opened, columns, what, format, path, files }: Save,
    cancellation?: Cancellation,
    written?: SaveWritten,
  ): Promise<number> {
    if (!this.#client) {
      throw new EngineError(INTERNAL, "The Captain Grid engine is not running.");
    }
    const answer = await this.#client.cancellable<{ rows: number }>(
      "save",
      { what, format, path, lens, opened, columns, files },
      cancellation,
      savingTold(written),
    );
    return answer.rows;
  }

  /**
   * Where the differences are over the full alignment, in `buckets` bands
   * (ADR-0025). Kilobytes at any file size, so it is read like any other
   * small answer rather than relayed as text the way a window is.
   */
  map(buckets: number): Promise<DifferenceMap> {
    return this.#request<DifferenceMap>("map", { buckets });
  }

  /**
   * The next or the previous difference from `position` under `lens`. Nothing
   * that way is an answer rather than a failure: it is the cursor stopping at
   * the first or the last difference.
   */
  async seek(position: number, direction: Direction, lens: Lens): Promise<number | null> {
    const sought = await this.#request<{ position: number | null }>("seek", {
      position,
      direction,
      lens,
    });
    return sought.position;
  }

  /** How many differences sit before `position` under `lens`, and how many there are. */
  tally(position: number, lens: Lens): Promise<Tally> {
    return this.#request<Tally>("tally", { position, lens });
  }

  /**
   * The next or the previous cell with a [[filter match]] from `from`, of the
   * column slots `shown`, in either file (ADR-0113). Nothing that way is an
   * answer rather than a failure, as a seek's is.
   */
  match(
    from: MatchFrom,
    direction: Direction,
    shown: readonly string[],
    lens: Lens,
  ): Promise<MatchAnswer> {
    return this.#request<MatchAnswer>("match", { ...from, direction, shown, lens });
  }

  /** Ask the engine something. Fails rather than hangs if it has gone away. */
  #request<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    if (!this.#client) {
      throw new EngineError(INTERNAL, "The Captain Grid engine is not running.");
    }
    return this.#client.request<T>(method, params);
  }

  /** Ask the engine something whose answer is relayed as the text it wrote, rather than read. */
  #relay(method: string, params?: Record<string, unknown>): Promise<string> {
    if (!this.#client) {
      throw new EngineError(INTERNAL, "The Captain Grid engine is not running.");
    }
    return this.#client.requestRaw(method, params);
  }

  /** Whether the engine is still there. */
  get alive(): boolean {
    return this.#client?.alive ?? false;
  }

  /**
   * Be told when a read, an apply or an exchange starts or stops, so a
   * front end can say whether the comparison can take another (`reading`,
   * `applying`). A cancel says so at once: it does not wait for the engine.
   */
  onBusy(listener: () => void): void {
    this.#busyListeners.push(listener);
  }

  #busyChanged(): void {
    for (const listener of [...this.#busyListeners]) {
      listener();
    }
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

  /** Stop the engine. Closing an already-closed comparison is not an error. */
  close(): void {
    this.#closing = true;
    this.#client?.dispose();
    this.#registry.forget(this);
  }

  /**
   * The same pair again, on a new process.
   *
   * A crashed engine took the frames with it, so there is nothing to resume;
   * what the user wants is the comparison they asked for, and this is that
   * request made again on their behalf.
   */
  retry(): Promise<Comparison> {
    this.close();
    // Without the cancellation: it belonged to the tab while the pair opened
    // (ADR-0054), and that tab is past opening. A retry is offered from an
    // error message, so what it would carry is a Cancel nobody can press.
    const { cancellation: _stale, ...watchers } = this.#watchers;
    return this.#registry.open(this.paths, watchers, this.#profile);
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

  /**
   * The engine's stderr, labelled with the pair it is about.
   *
   * One output channel holds every engine's output, so a line that does not say
   * which comparison wrote it is a line nobody can act on.
   */
  #log(text: string): void {
    for (const line of text.split(/\r?\n/)) {
      if (line) {
        this.#host.log(`[${pairLabel(this.paths)}] ${line}`);
      }
    }
  }
}

/**
 * Ask a new engine what it is, and refuse one that does not speak our protocol.
 *
 * The first thing asked of every process, before any file is named, because a
 * missing package and an unreadable file are different failures (ADR-0018).
 */
export async function shakeHands(client: EngineClient): Promise<Handshake> {
  const versions = await client.request<Handshake>("initialize");
  if (!speaksOurProtocol(versions.protocol)) {
    throw new EngineError(
      INTERNAL,
      `The Captain Grid engine speaks protocol ${versions.protocol} and this extension ` +
        `speaks ${PROTOCOL}. Update the extension.`,
      { protocol: versions.protocol, expected: PROTOCOL },
    );
  }
  return versions;
}

/**
 * Whether an engine's protocol version is one this front end can talk to.
 *
 * Below 1.0 every release is allowed to break the contract, so the minor has to
 * match too — which is the point of publishing 0.1 rather than 1.0 over a
 * surface that is still growing.
 */
export function speaksOurProtocol(theirs: string): boolean {
  const [ourMajor, ourMinor] = PROTOCOL.split(".");
  const [theirMajor, theirMinor] = String(theirs).split(".");
  if (theirMajor !== ourMajor) {
    return false;
  }
  return ourMajor !== "0" || theirMinor === ourMinor;
}

/**
 * A comparison the caller stopped before it had finished opening (ADR-0028).
 *
 * `cancelled` rather than the `internal` a killed process would otherwise
 * produce: the code is the part a front end branches on (ADR-0018), and "the
 * engine was stopped by SIGTERM" describes the mechanism of a decision the user
 * made rather than the decision.
 */
function stopped(paths: ComparisonPaths): EngineError {
  return new EngineError(CANCELLED, `Captain Grid stopped comparing ${pairLabel(paths)}.`, {
    left: paths.left,
    right: paths.right,
  });
}

/** The same pair with each side, and the name it goes by, on the other side (ADR-0067). */
export function exchanged(paths: ComparisonPaths): ComparisonPaths {
  return {
    left: paths.right,
    right: paths.left,
    ...(paths.names ? { names: exchangedNames(paths.names) } : {}),
    ...(paths.snapshots
      ? {
          snapshots: {
            left: paths.snapshots.right,
            right: paths.snapshots.left,
          },
        }
      : {}),
    ...(paths.linked ? { linked: exchangedPair(paths.linked) } : {}),
  };
}

/** Each side's name on the other side, and no name where a side had none. */
function exchangedNames(names: NonNullable<ComparisonPaths["names"]>): ComparisonPaths["names"] {
  return {
    ...(names.right === undefined ? {} : { left: names.right }),
    ...(names.left === undefined ? {} : { right: names.left }),
  };
}

/** A linked pair with each file and its ref on the other side. */
function exchangedPair({ left, right, refs }: LinkedPair): LinkedPair {
  const exchangedRefs: LinkedPair["refs"] = {};
  if (refs.right !== undefined) {
    exchangedRefs.left = refs.right;
  }
  if (refs.left !== undefined) {
    exchangedRefs.right = refs.left;
  }
  return { left: right, right: left, refs: exchangedRefs };
}

/** A profile with each side's [[source]] on the other side; the roles stay (ADR-0067). */
export function exchangedProfile<Held extends Remembered>(profile: Held): Held {
  const { left, right, ...roles } = profile;
  return {
    ...roles,
    ...(right ? { left: right } : {}),
    ...(left ? { right: left } : {}),
  } as Held;
}

/**
 * The pair as a message or a log line names it.
 *
 * Two file names and never two paths: a notification has room for one line, and
 * the halves of a pair are told apart by their names far more often than by the
 * directories they sit in.
 */
export function pairLabel(paths: ComparisonPaths): string {
  const name = (side: "left" | "right") => paths.names?.[side] ?? basename(paths[side]);
  return `${name("left")} ↔ ${name("right")}`;
}

/** The path of the first [[snapshot]] side of `paths`, or nothing for a pair with no snapshot. */
export function snapshotPath(paths: ComparisonPaths): string | undefined {
  const side = (["left", "right"] as const).find((one) => paths.snapshots?.[one]);
  return side === undefined ? undefined : (paths[side] ?? undefined);
}

/**
 * The one [[snapshot]] side of a pair whose other side is a file, or nothing.
 * Only `captain_grid.compare` makes such a pair: a frame and a file (ADR-0085).
 */
export function frameWithFile(paths: ComparisonPaths): "left" | "right" | undefined {
  const { snapshots } = paths;
  if (!snapshots || snapshots.left === snapshots.right) {
    return undefined;
  }
  return snapshots.left ? "left" : "right";
}

/** The last segment of a path, whichever separator the platform wrote it with. */
export function basename(path: string | null): string {
  if (path === null) {
    return "nothing";
  }
  return path.split(/[\\/]/).pop() || path;
}
