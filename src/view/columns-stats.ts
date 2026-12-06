/**
 * The Columns page's [[column stats]], without the DOM: the pass that asks for
 * them, and the row the page draws for each column.
 *
 * **The pass asks one column at a time, in the order it is given** (screen
 * order), and only once the page asks it to: nothing is counted before the
 * page opens. A tab's engine runs one stats pass at a time, and a new ask
 * cancels the one before, so the next column is asked only when the last one
 * has answered.
 *
 * **The answers are kept until the filter or the file changes.** `stop` (the
 * page left, or a filter running) cancels the column in flight and keeps what
 * was heard, so the page comes back at once. Another filter drops
 * every answer, and so does `forget` (the file read again).
 *
 * **A column is asked for one side**: a viewer's one pane, or one file of a
 * comparison, whose two sides are two asks of the same pass.
 */
import type {
  ColumnStats,
  ColumnType,
  Counted,
  FilterNode,
  FilterValue,
  Histogram,
  Operator,
} from "../engine/viewer.ts";
import { writable } from "./filtering.ts";
import type { Side } from "../stale.ts";
import { numeral, statNumeral } from "./numeral.ts";
import type { ComputedStat } from "./numeral.ts";
import { changedCharacters } from "./characters.ts";
import type { Stretch } from "./characters.ts";
import type { Spelling } from "./spelling.ts";
import type { Direction } from "./messages.ts";
import { typeLabel } from "./viewer.ts";
import { numeric } from "./grid.ts";

/** A column of one side, whose stats the page wants. */
export type Wanted = { column: string; side: Side };

/** What a column's ask came to: its stats, or why it has none. */
export type Heard = { stats: ColumnStats } | { failed: string };

/**
 * The asking loop of the Columns page. `ask` is the request for one column's
 * stats of one side under the filter on screen; `cancel` stops the one in flight.
 */
export class StatsPass {
  readonly #ask: (column: string, side: Side) => Promise<ColumnStats>;
  readonly #cancel: () => void;
  /** What each side's columns came to, by column key, in the order they landed. */
  readonly #heard: Record<Side, Map<string, Heard>> = { left: new Map(), right: new Map() };
  #listeners: Array<() => void> = [];
  /** The filter the answers were counted under, as `lensKey`'s filter part says it. */
  #filter: string | undefined;
  #wanted: readonly Wanted[] = [];
  /** The column asked for and not yet answered. */
  #asking: Wanted | undefined;
  /** How many passes have begun: an answer from an older one is dropped. */
  #run = 0;

  constructor(ask: (column: string, side: Side) => Promise<ColumnStats>, cancel: () => void) {
    this.#ask = ask;
    this.#cancel = cancel;
  }

  /** Be told whenever an answer lands, or the answers go. */
  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  /** What the column's ask came to, or nothing while it is still to count. */
  heard(wanted: Wanted): Heard | undefined {
    return this.#heard[wanted.side].get(wanted.column);
  }

  /**
   * Count the stats of `wanted`, in that order, under `filter`. The answers
   * held for the same filter stay, and only the columns not heard are asked.
   * Called again with the same, it carries on and asks nothing twice.
   */
  count(wanted: readonly Wanted[], filter: string): void {
    if (filter !== this.#filter) {
      this.#halt();
      this.#clear();
      this.#filter = filter;
      this.#changed();
    }
    this.#wanted = wanted;
    if (this.#asking === undefined) {
      this.#next(this.#run);
    }
  }

  /**
   * Ask no more for now, and cancel the column in flight: the page is left, or
   * a filter runs and the page counts again under it. What was heard is kept.
   */
  stop(): void {
    this.#halt();
    this.#wanted = [];
  }

  /** Drop every answer, and stop: the file is read again. */
  forget(): void {
    this.stop();
    this.#filter = undefined;
    if (this.#heard.left.size + this.#heard.right.size > 0) {
      this.#clear();
      this.#changed();
    }
  }

  #halt(): void {
    this.#run += 1;
    if (this.#asking !== undefined) {
      this.#asking = undefined;
      this.#cancel();
    }
  }

  #clear(): void {
    this.#heard.left.clear();
    this.#heard.right.clear();
  }

  /** Ask for the first column wanted and not heard, then the next when it answers. */
  #next(run: number): void {
    const wanted = this.#wanted.find((one) => this.heard(one) === undefined);
    if (wanted === undefined) {
      return;
    }
    this.#asking = wanted;
    this.#ask(wanted.column, wanted.side).then(
      (stats) => this.#land(run, wanted, { stats }),
      (failure: unknown) =>
        this.#land(run, wanted, {
          failed: failure instanceof Error ? failure.message : String(failure),
        }),
    );
  }

  #land(run: number, { column, side }: Wanted, heard: Heard): void {
    if (run !== this.#run) {
      return;
    }
    this.#asking = undefined;
    this.#heard[side].set(column, heard);
    this.#changed();
    this.#next(run);
  }

  #changed(): void {
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

/** The column a row is about, as the page knows it before any stats land. */
export type RowColumn = {
  key: string;
  name: string;
  type: ColumnType;
  /** Hidden from the Rows page: listed all the same, dim, since the page describes the file. */
  hidden: boolean;
};

/**
 * One row of the Columns page's stats table: what the page draws. Only the
 * name and type while `counting`.
 */
export type StatsRow = RowColumn & {
  counting: boolean;
  /** Why it has no stats, where the ask failed. */
  failed?: string;
  /** The rows counted: those the filter lets through. */
  rows?: number;
  /** How many are missing, said as a share of the rows counted, and that share from 0 to 1 for its bar. */
  missing?: { count: number; share: string; part: number };
  /** How many different values, and whether every value is held once; `null` for a nested column. */
  distinct?: { count: number; unique: boolean } | null;
  /** A number's min and max, written as its sum is; any other type's as the grid draws them. */
  min?: string | null;
  max?: string | null;
  /** A number's mean, written at the column's decimals (ADR-0103); `null` for any other type, or with no values. */
  mean?: string | null;
  /** A number's sum, written with digit grouping, an integer's in every digit; `null` where the mean is. */
  sum?: string | null;
  /** A text's shortest to its longest value in characters (`3–7`), or one number where they are equal; else `null`. */
  length?: string | null;
  /** A number's median at the column's decimals; a date's or a datetime's as the grid draws it; else `null`. */
  median?: string | null;
  /** A number's sample std dev, written as its mean is; `null` for any other type, or with fewer than two values. */
  std?: string | null;
  /** A number's 25% quantile, written as its median is; a date's as the grid draws it; else `null`. */
  q25?: string | null;
  /** A number's 75% quantile, written as `q25` is. */
  q75?: string | null;
  /** How many of a number's values are zero, with digit grouping; `null` for any other type. */
  zeros?: string | null;
  /** How many of a number's values are below zero, with digit grouping; `null` for any other type. */
  negatives?: string | null;
  /**
   * The most common values and their counts, most first: the engine's five,
   * or a boolean's true and false. None where every value is in one row only.
   */
  common?: readonly Counted[];
  /**
   * A number's min, max, mean, sum, median, std dev and quantiles as the
   * engine sent them, and the column's decimals: what is written is rounded.
   */
  raw?: Pick<
    ColumnStats,
    | "min"
    | "max"
    | "mean"
    | "sum"
    | "median"
    | "std"
    | "q25"
    | "q75"
    | "decimals"
    | "far_below"
    | "far_above"
    | "far_low"
    | "far_high"
    | "not_finite"
  >;
  /** A number's or a date's bars, as the engine counted them; `null` for any other type, or with no values. */
  histogram?: Histogram | null;
  /** What stands out in the column, as the Notes group says it, in order (`columnNotes`). */
  notes?: readonly ColumnNote[];
  /** The type at least 95% of a text column's present values read as, which the head says. */
  readsAs?: ReadsAs;
};

/** The row of `column`, from what its ask came to (`undefined` while it counts). */
export function statsRow(column: RowColumn, heard: Heard | undefined): StatsRow {
  if (heard === undefined) {
    return { ...column, counting: true };
  }
  if ("failed" in heard) {
    return { ...column, counting: false, failed: heard.failed };
  }
  const { stats } = heard;
  const mean = statNumeral(stats.mean, stats.decimals, "mean");
  // A date's median comes as the grid draws it; a number's is written at its decimals.
  const median =
    typeof stats.median === "string"
      ? stats.median
      : statNumeral(stats.median, stats.decimals, "median");
  const reads = readsAs(stats);
  return {
    ...column,
    counting: false,
    rows: stats.rows,
    missing: {
      count: stats.missing,
      share: share(stats.missing, stats.rows),
      part: stats.rows === 0 ? 0 : stats.missing / stats.rows,
    },
    distinct:
      stats.distinct === null ? null : { count: stats.distinct, unique: stats.unique === true },
    min: limitNumeral(stats, "min"),
    max: limitNumeral(stats, "max"),
    mean,
    sum: statNumeral(stats.sum, stats.decimals, "sum"),
    length: lengthWords(stats.shortest, stats.longest),
    median,
    std: statNumeral(stats.std, stats.decimals, "std"),
    q25: quantileWords(stats.q25, stats.decimals, "q25"),
    q75: quantileWords(stats.q75, stats.decimals, "q75"),
    zeros: stats.zeros === null ? null : numeral(stats.zeros),
    negatives: stats.negatives === null ? null : numeral(stats.negatives),
    common: common(stats),
    raw: {
      min: stats.min,
      max: stats.max,
      mean: stats.mean,
      sum: stats.sum,
      median: stats.median,
      std: stats.std,
      q25: stats.q25,
      q75: stats.q75,
      decimals: stats.decimals,
      far_below: stats.far_below,
      far_above: stats.far_above,
      far_low: stats.far_low,
      far_high: stats.far_high,
      not_finite: stats.not_finite,
    },
    histogram: stats.histogram,
    notes: columnNotes(stats, { mean, median, reads }),
    ...(reads && { readsAs: reads.as }),
  };
}

/** The way of far values from the rest: below the lower fence, or above the upper fence. */
export type FarWay = "below" | "above";

/** The two ways of far values, below first: the order of their notes and links. */
const FAR_WAYS: readonly FarWay[] = ["below", "above"];

/**
 * One note of a column (`columnNotes`): its words, and, for a note of far
 * values, their way, the count its words start with (`said`, `3 values`), and
 * the words after that count (`rest`).
 */
export type ColumnNote = { words: string; far?: { way: FarWay; said: string; rest: string } };

/** A type a text column's values can read as, which its notes and its head say. */
export type ReadsAs = "number" | "date" | "datetime";

/**
 * The percent of a text column's present values that must read as one type
 * for the column details to say it reads as that type. The engine counts; the
 * view decides.
 */
const READS_AS_PERCENT = 95;

/** What a text column reads as: the type, how many of its values read as it, and with a decimal comma. */
type Reading = { as: ReadsAs; count: number; comma: boolean };

/**
 * The first of number, date and datetime that at least `READS_AS_PERCENT` of
 * a text column's present values read as, or nothing. A number is read with
 * the decimal comma where more values read so than with the point.
 */
function readsAs(stats: ColumnStats): Reading | undefined {
  const present = stats.rows - stats.missing;
  if (present === 0) {
    return undefined;
  }
  const point = stats.reads_number ?? 0;
  const commas = stats.reads_comma_number ?? 0;
  const readings: Reading[] = [
    { as: "number", count: Math.max(point, commas), comma: commas > point },
    { as: "date", count: stats.reads_date ?? 0, comma: false },
    { as: "datetime", count: stats.reads_datetime ?? 0, comma: false },
  ];
  return readings.find(({ count }) => count * 100 >= READS_AS_PERCENT * present);
}

/** What a note calls the values of each type that a text column reads as. */
const READS_WORDS: Record<ReadsAs, string> = {
  number: "numbers",
  date: "dates (YYYY-MM-DD)",
  datetime: "datetimes (YYYY-MM-DD HH:MM:SS)",
};

/**
 * The notes of a column, in order: its far values below and above, what a
 * text reads as, one value in every row, and a float's NaN and infinities. A
 * column with no values has no note: its first group says so (`valuesOf`).
 * `mean`, `median` and `reads` are as the row writes them.
 */
function columnNotes(
  stats: ColumnStats,
  { mean, median, reads }: { mean: string | null; median: string | null; reads?: Reading },
): ColumnNote[] {
  const notes: ColumnNote[] = [];
  for (const way of FAR_WAYS) {
    const count = stats[`far_${way}`];
    if (count) {
      notes.push(farNote(count, way, mean, median));
    }
  }
  if (reads) {
    notes.push({ words: readsNote(reads, stats.rows - stats.missing) });
  }
  const only = common(stats)[0];
  if (stats.rows > 0 && stats.missing === 0 && stats.distinct === 1 && only) {
    notes.push({ words: `One value in every row: “${only.value}”.` });
  }
  if (stats.not_finite) {
    const values = stats.not_finite === 1 ? "value is" : "values are";
    notes.push({
      words: `${numeral(stats.not_finite)} ${values} NaN or infinite. The range and the histogram leave them out.`,
    });
  }
  return notes;
}

/**
 * A note of `count` far values, below or above, and how they move the mean
 * against the median. Its words start with the count (`3 values`), which the
 * Notes group makes a link to the far rows (`notesGroup`).
 */
function farNote(
  count: number,
  way: FarWay,
  mean: string | null,
  median: string | null,
): ColumnNote {
  const one = count === 1;
  const values = `${numeral(count)} ${one ? "value" : "values"}`;
  const far = ` ${one ? "is" : "are"} far ${way} the rest.`;
  const rest =
    mean === null || median === null
      ? far
      : `${far} ${one ? "It moves" : "They move"} the mean to ${mean}, but the median is ${median}.`;
  return { words: `${values}${rest}`, far: { way, said: values, rest } };
}

/**
 * The note of what a text column reads as: *All values …*, or the share, cut
 * down to one decimal so that it never says 100% or rises to the threshold,
 * and how many do not.
 */
function readsNote({ as, count, comma }: Reading, present: number): string {
  const what = `${READS_WORDS[as]}${comma ? " with a decimal comma" : ""}`;
  if (count === present) {
    return `All values read as ${what}.`;
  }
  const percent = Math.floor((count * 1000) / present) / 10;
  const rest = present - count;
  return `${percent}% of the values read as ${what}. ${numeral(rest)} ${rest === 1 ? "does" : "do"} not.`;
}

/** A quantile: a date's as the grid draws it, a number's at the column's decimals. */
function quantileWords(
  value: number | string | null,
  decimals: number | null,
  stat: "q25" | "q75",
): string | null {
  return typeof value === "string" ? value : statNumeral(value, decimals, stat);
}

/** The most common values: the engine's, or a boolean's true and false that it holds, more first. */
function common(stats: ColumnStats): readonly Counted[] {
  if (stats.trues === null || stats.falses === null || stats.unique) {
    return stats.common;
  }
  const both = [
    { value: "false", count: stats.falses },
    { value: "true", count: stats.trues },
  ];
  return both.filter(({ count }) => count > 0).sort((one, other) => other.count - one.count);
}

/** A text's length: `3–7`, or one number where the shortest and the longest are equal. */
function lengthWords(shortest: number | null, longest: number | null): string | null {
  if (shortest === null || longest === null) {
    return null;
  }
  return shortest === longest ? numeral(shortest) : `${numeral(shortest)}–${numeral(longest)}`;
}

/**
 * One column slot of a comparison, as the grid pairs the columns: the column
 * on each side, or `undefined` on the side whose file does not have it. Both
 * sides carry the slot's key.
 */
export type Slot = { left: RowColumn | undefined; right: RowColumn | undefined };

/**
 * The stats that are one value of the column, written in a right-aligned
 * cell, each with its heading. A new value stat is one more entry here, one
 * more field of `StatsRow`, and a place in `TABLE_STATS` (or in
 * `DETAIL_ONLY_STATS`, where only the column details show it). `differs` compares a
 * min and a max by value (`limitDiffers`). A stat worked out from the values,
 * as a mean is, also needs a `ComputedStat`, so that `differs` sends it to
 * `computedDiffers`.
 */
export const NUMBER_STATS = {
  sum: "Sum",
  min: "Min",
  max: "Max",
  mean: "Mean",
  median: "Median",
  std: "Std dev",
  q25: "25%",
  q75: "75%",
} as const;

/** One of `NUMBER_STATS`. */
export type NumberStat = keyof typeof NUMBER_STATS;

/** A count of a number's values that the column details show: its zeros and its negatives. */
export type CountStat = "zeros" | "negatives";

/** A stat a comparison marks where the two sides differ. */
export type MarkedStat = "type" | "missing" | "distinct" | "length" | NumberStat | CountStat;

/**
 * The stats of the table, after the column's name, in the order it draws
 * them: what a user reads first is at the left, and the wide Missing and the
 * specialist Median and Std dev at the right.
 */
export const TABLE_STATS: readonly MarkedStat[] = [
  "type",
  "sum",
  "distinct",
  "length",
  "min",
  "max",
  "mean",
  "missing",
  "median",
  "std",
];

/** The stats the column details show and the table does not: a comparison marks them too. */
const DETAIL_ONLY_STATS: readonly MarkedStat[] = ["zeros", "negatives", "q25", "q75"];

/**
 * What a slot of a comparison is: the same in the two files, a column both
 * files have with a stat that is not the same, or a column only the right file
 * has (`added`) or only the left (`removed`).
 */
export type SlotKind = "same" | "changed" | "added" | "removed";

/**
 * What a column's name has before it, as the Rows page's orphan rows say
 * their kind without colour (ADR-0105): `+` where only the right file has the
 * column, `−` where only the left file has it, and nothing otherwise.
 */
export function nameSign(kind: SlotKind): "+" | "−" | "" {
  return kind === "added" ? "+" : kind === "removed" ? "−" : "";
}

/**
 * How much a marked stat's difference counts: `changed` as a changed cell of
 * the Rows page, `minor` as an unimportant difference (an ignored column's).
 */
export type Weight = "changed" | "minor";

/** A text's changed stretches on each side, from the Rows page's character rule (`changedCharacters`). */
export type Turned = Record<Side, Stretch[]>;

/**
 * One marked stat of a slot, and the characters of its text that changed on
 * each side. No `stretches` where the Rows page marks a cell whole (past the
 * grid's length, sharing less than half of the longer text, or changed in too
 * many places): the stat keeps its fill and border, and all of its text is
 * marked. Missing writes two texts: `stretches` is its count's, and
 * `shareStretches` its share's. `shareChanged` says that the share is not the
 * same, with or without its characters.
 */
export type StatMark = {
  weight: Weight;
  stretches?: Turned;
  shareStretches?: Turned;
  shareChanged?: true;
};

/**
 * What a slot of a comparison is, and its stats that are not the same in the
 * two files, each with its mark. The tables draw it and decide nothing.
 */
export type SlotDifference = {
  kind: SlotKind;
  marks: Partial<Record<MarkedStat, StatMark>>;
  /**
   * How much the Values group's difference counts, where a line of it differs
   * (`valuesGroup`): `changed`, or `minor` for an ignored column. A column
   * whose values differ is a column that differs, as one with a marked stat is.
   */
  values?: Weight;
  /** The two names, where they differ only in case: the name takes the mark *Aa*. */
  spelled?: Spelling;
};

/** The two stats tables of a comparison, row by row by slot, and the asks that fill them. */
export type SideBySide = {
  /** Each slot's left row, `undefined` where the left file does not have the column. */
  left: (StatsRow | undefined)[];
  right: (StatsRow | undefined)[];
  /** Each slot's left side, then its right, where the side has the column. */
  wanted: Wanted[];
  /** What each slot is, and its marks, at the slot's place in `left` and `right`. */
  slots: SlotDifference[];
};

/**
 * A comparison's two stats tables, placed by column slot, from what each
 * side's ask came to: a column only one file has is an empty row on the other
 * side, and is asked of its own file only. `ignored` holds the keys of the
 * ignored columns, whose differences are minor.
 */
export function sideBySide(
  slots: readonly Slot[],
  heard: (wanted: Wanted) => Heard | undefined,
  ignored: ReadonlySet<string>,
): SideBySide {
  const sides: SideBySide = { left: [], right: [], wanted: [], slots: [] };
  for (const slot of slots) {
    for (const side of ["left", "right"] as const) {
      const column = slot[side];
      if (column === undefined) {
        sides[side].push(undefined);
        continue;
      }
      const wanted: Wanted = { column: column.key, side };
      sides.wanted.push(wanted);
      sides[side].push(statsRow(column, heard(wanted)));
    }
    const key = (slot.left ?? slot.right)?.key;
    sides.slots.push(
      difference(sides.left.at(-1), sides.right.at(-1), key !== undefined && ignored.has(key)),
    );
  }
  return sides;
}

/**
 * The places of the columns that differ, in screen order: a column with a
 * stat or a value share that differs (a line the column details draw with
 * `≠`), or a column that only one file has. The arrows and
 * Alt+F5 step through them, and the bar counts them (ADR-0109). An ignored
 * column's slot stays `same`, so it is not one of them.
 */
export function differingPlaces(slots: readonly SlotDifference[]): number[] {
  return slots.flatMap((slot, at) => (slot.kind === "same" ? [] : [at]));
}

/** How many of the Columns page's columns differ (`differ`), of all its columns (`of`). */
export type Differing = { differ: number; of: number };

/** What the bar says on the Columns page of a comparison: `3 of 12 columns differ`. */
export function differingSaid({ differ, of }: Differing): string {
  const columns = of === 1 ? "column" : "columns";
  const verb = differ === 1 || of === 1 ? "differs" : "differ";
  return `${numeral(differ)} of ${numeral(of)} ${columns} ${verb}`;
}

/**
 * The place an arrow goes to from the selected row's place `here` (-1 for no
 * row): the next or the previous of the `places` that differ, going round at
 * the ends. Nothing where no column differs.
 */
export function stepToDiffering(
  places: readonly number[],
  here: number,
  direction: Direction,
): number | undefined {
  if (direction === "next") {
    return places.find((at) => at > here) ?? places[0];
  }
  return [...places].reverse().find((at) => at < here) ?? places.at(-1);
}

/** The mark of an ignored column's stat that differs: minor, with no characters marked. */
const MINOR: StatMark = { weight: "minor" };

/**
 * What a slot is, from its two rows. A slot with one side only marks nothing:
 * it is added if the right file has it, removed if the left file has it. Two
 * names that differ only in case are said (`spelled`). A slot whose Values
 * group differs (`values`) is changed too. The marks of an ignored column are
 * minor, with no characters marked, and make no row mark: the slot stays
 * `same`.
 */
function difference(
  left: StatsRow | undefined,
  right: StatsRow | undefined,
  ignored: boolean,
): SlotDifference {
  if (left === undefined || right === undefined) {
    return { kind: left === undefined ? "added" : "removed", marks: {} };
  }
  const stats = differs(left, right);
  const values = valuesDiffer(left, right);
  return {
    kind: (stats.length === 0 && !values) || ignored ? "same" : "changed",
    marks: Object.fromEntries(
      stats.map((stat) => [stat, ignored ? MINOR : statMark(left, right, stat)]),
    ),
    ...(values && { values: ignored ? "minor" : "changed" }),
    ...(caseOnly(left.name, right.name) && { spelled: { left: left.name, right: right.name } }),
  };
}

/** Whether a line of the two files' Values group differs: the column details draw it with `≠`. */
function valuesDiffer(left: StatsRow, right: StatsRow): boolean {
  const values = valuesGroup({ sides: ["left", "right"], rows: { left, right } });
  return values !== undefined && "lines" in values && values.lines.some((line) => line.differs);
}

/**
 * Whether two names differ only in case: equal after case is folded, and not
 * before. Two names that differ otherwise (a remapped pair, or a space at an
 * end) are not marked. Folded as the engine's `casefold` pairs names, as near
 * as JavaScript can: upper case, then lower, so `ß` and `SS` are one.
 */
function caseOnly(left: string, right: string): boolean {
  const folded = (name: string) => name.toUpperCase().toLowerCase();
  return left !== right && folded(left) === folded(right);
}

/** A changed stat's mark, with the characters of each text it writes that changed. */
function statMark(left: StatsRow, right: StatsRow, stat: MarkedStat): StatMark {
  const leftSaid = statWords(left, stat);
  const rightSaid = statWords(right, stat);
  const stretches = changedCharacters(leftSaid.words, rightSaid.words) ?? undefined;
  const [leftShare, rightShare] = [leftSaid.share, rightSaid.share];
  const shareChanged =
    leftShare !== undefined && rightShare !== undefined && leftShare !== rightShare;
  const shareStretches = shareChanged
    ? (changedCharacters(leftShare, rightShare) ?? undefined)
    : undefined;
  return {
    weight: "changed",
    ...(stretches && { stretches }),
    ...(shareStretches && { shareStretches }),
    ...(shareChanged && { shareChanged }),
  };
}

/**
 * The text a stat's cell writes: the one source of the text that the table
 * draws, that Cmd+C copies and whose changed characters a comparison turns
 * over, so the three always agree. Missing writes its count, then its
 * `share`. A stat with no value writes `NONE`.
 */
export function statWords(row: StatsRow, stat: MarkedStat): { words: string; share?: string } {
  if (stat === "type") {
    return { words: typeLabel(row.type).label };
  }
  if (stat === "missing") {
    const said = missingWords(row);
    return said ? { words: said.count, share: said.share } : { words: NONE };
  }
  return { words: stat === "distinct" ? distinctWords(row) : valueWords(row[stat]) };
}

/**
 * The stats of one slot that are not the same in the two files: the type at
 * once, the others when both sides have their stats. Missing is compared by
 * its count: its share follows from the rows counted.
 */
function differs(left: StatsRow, right: StatsRow): MarkedStat[] {
  const marked: MarkedStat[] = left.type === right.type ? [] : ["type"];
  if (left.rows === undefined || right.rows === undefined) {
    return marked;
  }
  for (const stat of [...TABLE_STATS, ...DETAIL_ONLY_STATS]) {
    if (stat !== "type" && statDiffers(left, right, stat)) {
      marked.push(stat);
    }
  }
  return marked;
}

/**
 * Whether `stat` is not the same on the two sides, both heard: Missing by its
 * count, Distinct, Length, Zeros and Negative as written, a min and a max by
 * value, and a stat worked out from the values at the fewer decimals of the
 * two sides.
 */
function statDiffers(left: StatsRow, right: StatsRow, stat: Exclude<MarkedStat, "type">): boolean {
  if (stat === "missing") {
    return left.missing?.count !== right.missing?.count;
  }
  if (stat === "distinct" || stat === "length" || stat === "zeros" || stat === "negatives") {
    return statWords(left, stat).words !== statWords(right, stat).words;
  }
  if (stat === "min" || stat === "max") {
    return limitDiffers(left, right, stat);
  }
  return computedDiffers(left, right, stat);
}

/**
 * Whether a min or a max differs (ADR-0103's amendment): a number's where the
 * two raw values are not equal, any other type's where the drawn text is not.
 * The written text of a number is not compared: at each side's own decimals,
 * `1.5` and `1.50` are one value. A min and a max are values of the column,
 * not worked out, so no rounding is applied.
 */
function limitDiffers(left: StatsRow, right: StatsRow, stat: "min" | "max"): boolean {
  const leftValue = left.raw?.[stat];
  const rightValue = right.raw?.[stat];
  if (
    leftValue === null ||
    leftValue === undefined ||
    rightValue === null ||
    rightValue === undefined
  ) {
    return left[stat] !== right[stat];
  }
  return !sameValue(leftValue, rightValue);
}

/**
 * Whether two numbers as the engine sends them are one value: a float as a
 * number, a whole number or a Decimal as its digits. Digits are compared as
 * text with the zeros at the end of a fraction dropped, so they keep every
 * digit. A whole float beside digits is compared in every digit too, as a
 * BigInt. Any other float beside digits is compared as JS numbers: the
 * digits are read to the nearest float, which is all a float can tell apart.
 */
function sameValue(left: string | number, right: string | number): boolean {
  if (typeof left === "number" && typeof right === "number") {
    return left === right;
  }
  if (typeof left === "string" && typeof right === "string") {
    return plainDigits(left) === plainDigits(right);
  }
  const [digits, float] =
    typeof left === "string" ? [left, right as number] : [right as string, left];
  return Number.isInteger(float)
    ? plainDigits(digits) === BigInt(float).toString()
    : Number(digits) === float;
}

/** Digits with no zeros at the end of a fraction, and no point or sign where nothing is left. */
function plainDigits(digits: string): string {
  const plain = digits.includes(".") ? digits.replace(/\.?0+$/, "") : digits;
  return plain === "-0" ? "0" : plain;
}

/**
 * Whether a mean, a sum, a median or a std dev differs (ADR-0103). Two floats
 * are written at the fewer decimals of the two sides, so `1.50` and `1.500` are
 * one value. `statNumeral` applies the minimum of 2 of a mean and a std dev and
 * the limit of 15 significant digits, so a difference in the last bit gets no
 * mark. The number tolerance is not used. Any other pair is compared as
 * written, a date's median as the grid draws it and a whole-number sum at the
 * decimals of a float on the other side (`writtenBeside`): 3 and 3.00 are one
 * value, and 3 and 3.25 are not.
 */
function computedDiffers(left: StatsRow, right: StatsRow, stat: ComputedStat): boolean {
  const leftValue = left.raw?.[stat];
  const rightValue = right.raw?.[stat];
  if (typeof leftValue !== "number" || typeof rightValue !== "number") {
    return writtenBeside(left, right, stat) !== writtenBeside(right, left, stat);
  }
  const decimals = Math.min(left.raw?.decimals ?? 0, right.raw?.decimals ?? 0);
  return statNumeral(leftValue, decimals, stat) !== statNumeral(rightValue, decimals, stat);
}

/**
 * A row's stat as written, for a comparison with `other`. Whole-number digits
 * beside a float get that float's decimals, as text, so they keep every digit.
 */
function writtenBeside(
  row: StatsRow,
  other: StatsRow,
  stat: ComputedStat,
): string | null | undefined {
  const decimals = other.raw?.decimals;
  return typeof row.raw?.[stat] === "string" && typeof other.raw?.[stat] === "number" && decimals
    ? `${row[stat]}.${"0".repeat(decimals)}`
    : row[stat];
}

/** Each marked stat's name, as the table's heading and the column details' line say it. */
const STAT_LABELS: Record<MarkedStat, string> = {
  type: "Type",
  missing: "Missing",
  distinct: "Distinct",
  length: "Length",
  zeros: "Zeros",
  negatives: "Negative",
  ...NUMBER_STATS,
};

/** The name of `stat`, as the page says it. */
export function statLabel(stat: MarkedStat): string {
  return STAT_LABELS[stat];
}

/** One group of the [[column details]]: its title, and its stats in order. */
/**
 * A group of stats of the [[column details]]: its title, its stats, and its
 * kind, which gives its width: the counts, the range, or a text's order.
 */
export type DetailGroup = {
  title: string;
  stats: readonly MarkedStat[];
  kind: "counts" | "range" | "order";
};

/** The counts every column has: Distinct and Missing first, at the same place for each type. */
const COUNTS: DetailGroup = { title: "Counts", stats: ["distinct", "missing"], kind: "counts" };

/**
 * The groups of stats of the [[column details]] of a column of `type`, in
 * order, after its picture (`detailsPlan`) and before a number's values: the
 * counts, then the range. A number has two groups of six: its counts and sum,
 * and its range and spread; a date its counts, and its range with its
 * quartiles; a text its counts with its length, and its text order; a time
 * or a duration its counts and its range; a boolean its counts only.
 */
export function detailGroups(type: ColumnType): DetailGroup[] {
  if (numeric(type)) {
    return [
      {
        title: "Counts and sum",
        stats: ["distinct", "missing", "zeros", "negatives", "sum", "mean"],
        kind: "counts",
      },
      {
        title: "Range and spread",
        stats: ["min", "q25", "median", "q75", "max", "std"],
        kind: "range",
      },
    ];
  }
  if (type === "date" || type === "datetime") {
    return [
      COUNTS,
      { title: "Range", stats: ["min", "q25", "median", "q75", "max"], kind: "range" },
    ];
  }
  if (type === "time" || type === "duration") {
    return [COUNTS, { title: "Range", stats: ["min", "max"], kind: "range" }];
  }
  if (type === "text") {
    return [
      { title: "Counts", stats: ["distinct", "missing", "length"], kind: "counts" },
      { title: "Text order", stats: ["min", "max"], kind: "order" },
    ];
  }
  return [COUNTS];
}

/** The share of all rows the top value of a number must have for its values to be listed. */
const LISTED_SHARE = 0.05;

/** One file's share of a listed value: its share of all rows, and that share from 0 to 1 for its bar. */
export type ValueShare = {
  share: string;
  part: number;
  /** In a comparison of two complete lists: the value only this file has. */
  tag?: "added" | "removed";
};

/** Why a file's cell of a listed value is empty: `not in file`, or `below top 5`. */
export type ValueAbsent = { absent: string };

/** One line of the Values group: a value, and what each file that has the column says of it. */
export type ValueLine = {
  value: string;
  /** In a comparison: the two files do not say the same of it. */
  differs: boolean;
  cells: Partial<Record<Side, ValueShare | ValueAbsent>>;
};

/**
 * Words of a group of the column details: what the Values group says where no
 * file lists its values, or a note. `side` names the file where the two differ.
 */
export type ValuesSaid = { side?: Side; words: string };

/**
 * A note's link to the rows: the count its words start with (`said`, `3
 * values`), the words after it (`rest`), the hover text, and the conditions
 * of the far link at the histogram's axis (`farLinks`), so the two show the
 * same rows.
 */
export type NoteLink = { said: string; rest: string; title: string; conditions: RowsLink };

/** A note of the Notes group: its words, named by its file where `side` is given, and its link. */
export type NoteSaid = ValuesSaid & { link?: NoteLink };

/**
 * The Notes group of the column on each of `sides`: first the notes every file
 * has, said once, then each file's other notes, named by its file, the left
 * file's first. A note of far values has its count as a link to them; a note
 * is said once only where its link is the same in each file too, and the
 * link of a file's own note names its file in its hover text. Empty where
 * there is nothing to note.
 */
export function notesGroup({ sides, rows, files }: SidesOf): NoteSaid[] {
  const notes = (side: Side, file?: string): NoteSaid[] => {
    const row = rows[side];
    return (row?.notes ?? []).map(({ words, far }) => {
      const link = far && row && farLinks(row, file).find(({ way }) => way === far.way);
      return link
        ? {
            words,
            link: {
              said: far.said,
              rest: far.rest,
              title: link.title,
              conditions: link.conditions,
            },
          }
        : { words };
    });
  };
  const once = (note: NoteSaid) =>
    sides.every((side) => notes(side).some((other) => same(other, note)));
  const first = sides[0];
  return [
    ...(first === undefined ? [] : notes(first).filter(once)),
    ...sides.flatMap((side) => {
      const named = notes(side, files[side]);
      return notes(side).flatMap((note, at) => (once(note) ? [] : [{ side, ...named[at]! }]));
    }),
  ];
}

/** What the head of the [[column details]] says of `count` notes: `1 note`, `2 notes`, or nothing. */
export function notesCount(count: number): string | undefined {
  return count === 0 ? undefined : `${numeral(count)} ${count === 1 ? "note" : "notes"}`;
}

/**
 * The conditions that a link of the [[column details]] adds to the filter
 * (ADR-0109), each on the row's column: a bar's range, a value's `=`, or a
 * fence. A number is a number; a date or a value is text, as the grid draws it.
 */
export type RowsLink = FilterNode[];

/** One condition of a link on the column `key`. */
function condition(key: string, op: Operator, value: FilterValue): FilterNode {
  return { kind: "condition", column: key, op, value };
}

/**
 * The rows of the bar `at` of the row's histogram, as the engine counted them
 * (`_breaks` in `column_stats.py`): the first bar holds its low edge, and each
 * bar holds its high edge. The edges are the texts the bar's hover card says,
 * and the engine counted at them, so the link lets through the bar's count.
 * Where no value is past an end, the end bar says only its inner edge. Far
 * values past an end (a number is binned between its fences, ADR-0111), and a
 * float's NaN or infinities, make the end bar say its outer edge too, to keep
 * them out. In a comparison the two files' bars share their edges, and the
 * filter asks the link of each file (ADR-0062), so `beside`, the other file's
 * row, keeps its far values out too. The one bar of a column of one value is
 * that value. Nothing where there is no such bar.
 */
export function barLink(row: StatsRow, at: number, beside?: StatsRow): RowsLink | undefined {
  const edges = row.histogram?.edges;
  const [low, high] = [edges?.[at], edges?.[at + 1]];
  if (edges === undefined || low === undefined || high === undefined) {
    return undefined;
  }
  const said = (value: number | string) => (row.type === "datetime" ? unzoned(value) : value);
  if (low === high) {
    return [condition(row.key, "=", said(low))];
  }
  const past = (way: FarWay) =>
    [row, beside].some((one) => Boolean(one?.raw?.not_finite) || Boolean(one?.raw?.[`far_${way}`]));
  const [below, above] = FAR_WAYS.map(past);
  return [
    ...(at > 0 || below ? [condition(row.key, at === 0 ? ">=" : ">", said(low))] : []),
    ...(at < edges.length - 2 || above ? [condition(row.key, "<=", said(high))] : []),
  ];
}

/**
 * A datetime as the filter reads it: as the grid draws it, without the zone
 * the grid writes after it. The filter takes a date and time to be in the
 * column's own zone, as the grid draws it.
 */
function unzoned(value: number | string): number | string {
  return typeof value === "string" ? value.replace(/ [^\d\s][^\s]*$/, "") : value;
}

/**
 * The rows that hold the common value `value`, as the grid draws it: `=` at
 * the column's type, a number as a number. Nothing where the filter cannot
 * say it (`writable`), or where a whole number is past 2^53, which the filter
 * cannot compare exactly.
 */
export function valueLink(row: StatsRow, value: string): RowsLink | undefined {
  const number = numeric(row.type);
  const said = number ? Number(value) : value;
  const exact = !(number && /^[+-]?\d+$/.test(value) && !Number.isSafeInteger(said));
  return exact && writable(said) ? [condition(row.key, "=", said)] : undefined;
}

/**
 * A link to a number column's far values on one side: the way they are, what
 * it says at its end of the histogram's axis (`‹ 1 far below`), its hover
 * text, and its conditions.
 */
export type FarLink = {
  way: FarWay;
  /** In a comparison, the file whose far values these are, where the two files' differ. */
  side?: Side;
  label: string;
  title: string;
  conditions: RowsLink;
};

/**
 * The links to the far values of a number column, below then above, where
 * it has any: past the fences the engine counted them at (`far_low` and
 * `far_high`), so the link lets through the rows counted. A float with NaN
 * or infinities stops at its min or max, since the filter counts NaN above
 * every number. The label points to its end of the axis. `file` is the name
 * of the row's file, which the hover text says where a comparison has a link
 * for each file.
 */
export function farLinks(row: StatsRow, file?: string): FarLink[] {
  const { far_low, far_high, far_below, far_above, not_finite, min, max } = row.raw ?? {};
  const bounded = (op: Operator, end: unknown): RowsLink =>
    not_finite && typeof end === "number" ? [condition(row.key, op, end)] : [];
  const inFile = file === undefined ? "" : ` in ${file}`;
  const links: FarLink[] = [];
  if (far_below && typeof far_low === "number") {
    const said = `${numeral(far_below)} far below`;
    links.push({
      way: "below",
      label: `‹ ${said}`,
      title: `${said}${inFile}: show rows`,
      conditions: [condition(row.key, "<", far_low), ...bounded(">=", min)],
    });
  }
  if (far_above && typeof far_high === "number") {
    const said = `${numeral(far_above)} far above`;
    links.push({
      way: "above",
      label: `${said} ›`,
      title: `${said}${inFile}: show rows`,
      conditions: [condition(row.key, ">", far_high), ...bounded("<=", max)],
    });
  }
  return links;
}

/**
 * The Values group of the [[column details]]: the most common values, with
 * their share of all rows, or words that say why there is no list.
 */
export type ValuesGroup = ValuesListed | { title: string; said: ValuesSaid[] };

/** The Values group where a file lists its values: one line for each value. */
export type ValuesListed = { title: string; lines: ValueLine[] };

/**
 * The first group of the [[column details]], the picture of the column: the
 * histogram of each of `histograms`, or the most common values (`values`),
 * with their words where no file lists them. `said` holds the words of each
 * other file, where one file has a histogram or a list: why it has none.
 */
export type DetailsPicture =
  | { histograms: readonly Side[]; said: ValuesSaid[] }
  | { values: ValuesGroup; said: ValuesSaid[] };

/**
 * The groups of the [[column details]], in order: the picture (none while
 * the column counts), the stats (`detailGroups`), then a number's or a date's
 * most common values.
 */
export type DetailsPlan = {
  picture?: DetailsPicture;
  groups: DetailGroup[];
  values?: ValuesListed;
};

/**
 * The groups of the column details of the column on each of `sides`, all of
 * them from the type of the first file that has the column, as a comparison's
 * stats are. The picture is the histogram for a number, a date or a datetime
 * where a file has one, and the values for each other type, or for a column
 * with no values in any file (`valuesGroup`, which says so). The values
 * follow the range only after a histogram, and only where a file lists them.
 */
export function detailsPlan(of: Omit<SidesOf, "files">): DetailsPlan {
  const shown = firstRow(of);
  if (shown === undefined) {
    return { groups: [] };
  }
  const groups = detailGroups(shown.type);
  const values = valuesGroup(of);
  const histogram = histogramFirst(shown.type);
  const histograms = of.sides.filter((side) => of.rows[side]?.histogram);
  /** The words of each side that has neither a histogram nor a list, where another side has one. */
  const said = (drawn: boolean): ValuesSaid[] =>
    !drawn
      ? []
      : of.sides.flatMap((side) => {
          const one = histograms.includes(side) ? undefined : valuesOf(of.rows[side], histogram);
          return one !== undefined && "said" in one ? [{ side, words: one.said }] : [];
        });
  if (!histogram || histograms.length === 0) {
    return {
      ...(values && { picture: { values, said: said("lines" in values) } }),
      groups,
    };
  }
  return {
    picture: { histograms, said: said(true) },
    groups,
    ...(values && "lines" in values && { values }),
  };
}

/** What one file says in the Values group: its list, or why it has none. */
type ValuesOf = { listed: readonly Counted[]; row: StatsRow } | { said: string };

/** What the first group says of a column with rows and no values. */
const NO_VALUES = "This column has no values.";

/**
 * Whether the picture of a column of `type` is its histogram (a number's, a
 * date's or a datetime's), so that its values are a group after its range,
 * listed only where the top value has `LISTED_SHARE` of the rows.
 */
function histogramFirst(type: ColumnType): boolean {
  return numeric(type) || type === "date" || type === "datetime";
}

/**
 * One file's values, where the picture is its values or its histogram
 * (`histogram`): none while it counts, or with no value stats; why there is
 * no list, where it has rows and no values, or where every value is in one
 * row only and the picture is the values; none where the picture is the
 * histogram and no value has `LISTED_SHARE` of the rows; else its list.
 */
function valuesOf(row: StatsRow | undefined, histogram: boolean): ValuesOf | undefined {
  if (row?.rows === undefined) {
    return undefined;
  }
  if (row.rows > 0 && row.missing?.count === row.rows) {
    return { said: NO_VALUES };
  }
  if (!row.distinct) {
    return undefined;
  }
  if (row.distinct.unique) {
    return histogram ? undefined : { said: "Each value is in one row only." };
  }
  const top = row.common?.[0];
  if (top === undefined || (histogram && top.count < LISTED_SHARE * row.rows)) {
    return undefined;
  }
  return { listed: row.common ?? [], row };
}

/** Whether a file's list holds all its values, so a value not in it is not in the file. */
function complete(of: ValuesOf | undefined): boolean {
  return of !== undefined && "listed" in of && of.listed.length === of.row.distinct?.count;
}

/**
 * The Values group of the column on each of `sides`, one value column for
 * each file; nothing where no file has a value to say. The type of the first
 * file that has the column decides the rule for each file (`valuesOf`). The
 * title says what each file lists (`valuesTitle`). In a
 * comparison, a value's line differs where its two shares are not written the
 * same, or, where both lists are complete, where one file only has it; that
 * value is then *added* or *removed*.
 */
export function valuesGroup({ sides, rows }: Omit<SidesOf, "files">): ValuesGroup | undefined {
  const shown = firstRow({ sides, rows });
  const histogram = shown !== undefined && histogramFirst(shown.type);
  const of = Object.fromEntries(
    sides.map((side) => [side, valuesOf(rows[side], histogram)]),
  ) as Partial<Record<Side, ValuesOf>>;
  const lists = sides.flatMap((side) => {
    const one = of[side];
    return one !== undefined && "listed" in one ? [one] : [];
  });
  if (lists.length === 0) {
    const said = sides.flatMap((side) => {
      const one = of[side];
      return one !== undefined && "said" in one ? [{ side, words: one.said }] : [];
    });
    if (said.length === 0) {
      return undefined;
    }
    const once = said.every(({ words }) => words === said[0]!.words);
    return {
      title: "Values",
      said: once ? [{ words: said[0]!.words }] : said,
    };
  }
  const all = sides.length > 1 && sides.every((side) => complete(of[side]));
  const values = [...new Set(lists.flatMap(({ listed }) => listed.map(({ value }) => value)))];
  return {
    title: valuesTitle(lists),
    lines: values.map((value) => valueLine(value, sides, rows, of, all)),
  };
}

/**
 * The Values group's title, true of every line under it: *Values* where each
 * list is complete; else what each file lists, left first, as *Top 5 of 12
 * values*, *Top 5 of 12 values in each file*, *Top 5 of 12 values and top 5
 * of 30* or *All 2 values and top 2 of 9*.
 */
function valuesTitle(lists: readonly { listed: readonly Counted[]; row: StatsRow }[]): string {
  if (lists.every(complete)) {
    return "Values";
  }
  const said = lists.map((one) =>
    complete(one)
      ? `all ${numeral(one.listed.length)}`
      : `top ${numeral(one.listed.length)} of ${numeral(one.row.distinct?.count ?? 0)}`,
  );
  const [first, second] = said;
  const lead = first!.charAt(0).toUpperCase() + first!.slice(1);
  if (second === undefined) {
    return `${lead} values`;
  }
  return second === first ? `${lead} values in each file` : `${lead} values and ${second}`;
}

/** One value's line: each file's share of it, or why it has none, and whether the two differ. */
function valueLine(
  value: string,
  sides: readonly Side[],
  rows: Partial<Record<Side, StatsRow>>,
  of: Partial<Record<Side, ValuesOf>>,
  all: boolean,
): ValueLine {
  const cells: ValueLine["cells"] = {};
  for (const side of sides) {
    const one = of[side];
    const total = rows[side]?.rows;
    // A file with no list (still counting, or with words in place of one) has an empty cell.
    if (one === undefined || !("listed" in one) || total === undefined) {
      continue;
    }
    const count = one.listed.find((listed) => listed.value === value)?.count;
    cells[side] =
      count === undefined
        ? { absent: complete(one) ? "not in file" : `below top ${numeral(one.listed.length)}` }
        : { share: share(count, total), part: total === 0 ? 0 : count / total };
  }
  const [left, right] = [cells.left, cells.right];
  let differs = false;
  if (sides.length > 1 && left !== undefined && right !== undefined) {
    if ("share" in left && "share" in right) {
      differs = left.share !== right.share;
    } else if (all) {
      differs = true;
      const only = "share" in left ? left : right;
      if ("share" in only) {
        only.tag = only === left ? "removed" : "added";
      }
    }
  }
  return { value, differs, cells };
}

/** What a stat with no value says on the page. */
export const NONE = "–";

/** A stat's value as the page says it: the value, or that there is none. */
export function valueWords(value: string | null | undefined): string {
  return value ?? NONE;
}

/**
 * Distinct as the page says it: *all unique*, the count, or that
 * there is none (a nested column). *All unique* says no count, so a
 * comparison does not mark two sides that both say it.
 */
export function distinctWords(row: StatsRow): string {
  if (!row.distinct) {
    return NONE;
  }
  return row.distinct.unique ? "all unique" : numeral(row.distinct.count);
}

/** Missing as the page says it: the count, and its share of the rows counted. */
export function missingWords(row: StatsRow): { count: string; share: string } | undefined {
  return row.missing && { count: numeral(row.missing.count), share: row.missing.share };
}

/**
 * The widest Missing count of a table, as written (`39,599`), which sizes the
 * count's slot: in tabular digits, the longest count is the widest. `0` when
 * no row has one. A row still counting, a row with no Missing value and an
 * absent slot add nothing.
 */
export function widestMissingCount(rows: readonly (StatsRow | undefined)[]): string {
  return rows.reduce((widest, row) => {
    const count = row === undefined ? undefined : missingWords(row)?.count;
    return count !== undefined && count.length > widest.length ? count : widest;
  }, "0");
}

/** `count` of `rows` as a whole percent, with a sliver at either end said as one. */
export function share(count: number, rows: number): string {
  if (rows === 0) {
    return "—";
  }
  const percent = (count / rows) * 100;
  if (count > 0 && percent < 1) {
    return "<1%";
  }
  if (count < rows && percent > 99) {
    return ">99%";
  }
  return `${Math.round(percent)}%`;
}

/**
 * A column's min or max as the Columns page writes it. A number column's
 * comes in the form of its sum, and `statNumeral` writes it at the column's
 * decimals with grouping, as it writes the sum (ADR-0103's amendment). Any
 * other type's is `low` or `high`, as the grid draws it.
 */
export function limitNumeral(
  stats: ColumnStats | null | undefined,
  limit: "min" | "max",
): string | null | undefined {
  const value = stats?.[limit];
  if (value === null || value === undefined) {
    return limit === "min" ? stats?.low : stats?.high;
  }
  return statNumeral(value, stats?.decimals, limit);
}

/** One bar of a histogram, in the SVG's own units, with the tooltip it carries. */
export type Bar = {
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
};

/**
 * A histogram's bars in a box `width` by `height`: one per bin, side by side,
 * standing on the bottom edge. A bar is as high as its share of the rows in
 * the histogram, and the share `tallest` is the full height: by default the
 * largest share of its own bars, so the tallest bar is the full height. Each
 * is titled with the range it counts and how many rows fall in it.
 */
export function histogramBars(
  histogram: Histogram,
  width: number,
  height: number,
  tallest = largestShare(histogram),
): Bar[] {
  const { counts } = histogram;
  const each = width / Math.max(counts.length, 1);
  return shares(histogram).map((part, at) => {
    const tall = tallest === 0 ? 0 : (part / tallest) * height;
    return {
      x: at * each,
      y: height - tall,
      width: each,
      height: tall,
      title: `${barRange(histogram, at)}: ${rowCount(counts[at] ?? 0)}`,
    };
  });
}

/** Each bar's share of the rows in the histogram, from 0 to 1; all 0 where it holds none. */
function shares({ counts }: Histogram): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  return counts.map((count) => (total === 0 ? 0 : count / total));
}

/** The largest share of the rows that one bar of the histogram holds. */
function largestShare(histogram: Histogram): number {
  return Math.max(0, ...shares(histogram));
}

/** The range the bar `at` counts, as its hover text says it: one value where its edges are one. */
function barRange({ edges }: Histogram, at: number): string {
  const from = edge(edges[at]);
  const to = edge(edges[at + 1]);
  return from === to ? from : `${from} – ${to}`;
}

/** A count of rows, as a bar's hover text says it: `1 row`, `2,000 rows`. */
function rowCount(count: number): string {
  return `${numeral(count)} ${count === 1 ? "row" : "rows"}`;
}

/** The sides of a column, their rows, and their files' names: what a comparison's panel draws. */
export type SidesOf = {
  sides: readonly Side[];
  rows: Partial<Record<Side, StatsRow>>;
  files: Record<Side, string>;
};

/**
 * The row of the first of `sides` whose file has the column: the one whose
 * type the [[column details]] take, as a comparison's stats do.
 */
export function firstRow({ sides, rows }: Omit<SidesOf, "files">): StatsRow | undefined {
  return sides.map((side) => rows[side]).find((row) => row !== undefined);
}

/** Whether `side`'s histogram bars hang from the axis: those of a comparison's right file. */
export function hangs(sides: readonly Side[], side: Side): boolean {
  return sides.length > 1 && side === sides[1];
}

/** Whether two values of the same plain data (no functions, keys in one order) are the same. */
function same(one: unknown, other: unknown): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

/** One side's half of a comparison's histogram: its bars, the left file's up and the right's down. */
export type HistogramHalf = { side: Side; row: StatsRow; bars: Bar[] };

/**
 * The histogram of a comparison (ADR-0111), or of a viewer: each side's bars
 * in its half, the left file's standing on the axis and the right file's
 * hanging from it. `shared` where the two sides have the same edges (the
 * engine bins the two at shared edges): one axis is then under both, and a
 * bar's hover text says each file's count. Else each side that has bars is
 * drawn alone, on its own edges, in its half. On one scale: a bar is as high
 * as its share of its file's rows, and the largest share of the two files is
 * the full height, so a small file beside a large one has bars that can be
 * seen. Nothing where no side has bars.
 */
export function mirroredHistogram(
  { sides, rows, files }: SidesOf,
  width: number,
  height: number,
): { shared: boolean; halves: HistogramHalf[] } | undefined {
  const drawn = sides.flatMap((side) => {
    const row = rows[side];
    return row?.histogram ? [{ side, row, histogram: row.histogram }] : [];
  });
  if (drawn.length === 0) {
    return undefined;
  }
  const [first, second] = drawn;
  const shared = second !== undefined && same(first!.histogram.edges, second.histogram.edges);
  const tallest = Math.max(...drawn.map(({ histogram }) => largestShare(histogram)));
  const halves = drawn.map(({ side, row, histogram }) => {
    const bars = histogramBars(histogram, width, height, tallest).map((bar, at) => ({
      ...bar,
      y: hangs(sides, side) ? 0 : bar.y,
      title: shared
        ? `${barRange(histogram, at)}: ${drawn
            .map((one) => `${files[one.side]} ${rowCount(one.histogram.counts[at] ?? 0)}`)
            .join(" · ")}`
        : bar.title,
    }));
    return { side, row, bars };
  });
  return { shared, halves };
}

/**
 * The far links of the column on each of `sides`, below then above
 * (`farLinks`). In a comparison, one link where the two files have the same
 * count past the same fence; else each file's link, with its `side` for its
 * square and its file named in its hover text. A viewer's name no file.
 */
export function mirroredFarLinks({ sides, rows, files }: SidesOf): FarLink[] {
  return FAR_WAYS.flatMap((way) => {
    const found = sides.flatMap((side) => {
      const row = rows[side];
      const link = row && farLinks(row).find((one) => one.way === way);
      return row && link ? [{ side, row, link }] : [];
    });
    const [first, second] = found;
    if (sides.length === 1 || (first && second && same(first.link, second.link))) {
      return first === undefined ? [] : [first.link];
    }
    return found.flatMap(({ side, row }) =>
      farLinks(row, files[side])
        .filter((link) => link.way === way)
        .map((link) => ({ ...link, side })),
    );
  });
}

/**
 * A histogram's edge, as the [[column details]] say it: as the engine sent it,
 * which is what a bar's link writes (`barLink`). The engine sends the inner
 * edges short (`_breaks` in `column_stats.py`), and the two ends are values
 * of the column (a number's lowest and highest between its fences, else the
 * min and the max), which are never cut. A min, a max, a mean, a median and
 * a sum do not use this function, but `statNumeral`.
 */
export function edge(value: number | string | undefined): string {
  return value === undefined ? "" : String(value);
}
