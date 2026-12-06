/**
 * A [[viewer]]'s answers, as the grid draws them.
 *
 * The grid is the comparison's, drawn with one pane and none of the
 * comparison's decorations (`grid.ts`). It speaks in aligned columns and in
 * windows of aligned entries, and a viewer has neither: it has one source's
 * columns at their [[column type]]s, and rows that each carry their row number.
 * So this is where the one is read into the other — a column becomes a layout
 * column with a left side and nothing opposite, and a window's rows become
 * entries whose alignment index is the row's place in the source — and the grid
 * underneath is not taught a second vocabulary.
 *
 * Also here, what only the viewer draws: a column's type in its header, the
 * row-number column's width, the tab's title, a workbook's sheets in the foot,
 * and the bar's say over how a csv is read — its delimiter and encoding — and
 * whether the file has changed on disk since.
 *
 * No DOM, as `entries.ts` is not.
 */
import { numeral, size, statNumeral } from "./numeral.ts";
import type { Figures } from "../engine/questions.ts";
import type { Described, HeaderRow, Source } from "../engine/comparison.ts";
import type { ColumnType, ViewerColumn } from "../engine/viewer.ts";
import type { Column } from "./messages.ts";
import type { SwitchCard } from "./switches.ts";
import type { Figured, FootFigured } from "./figure-count.ts";
import type { PaneSide } from "./grid.ts";
import { LEFT_CELL } from "./entries.ts";
import type { GhostFile, Loading, Pairing } from "./loading.ts";
import type { Side } from "../stale.ts";
import type { Entry, WindowPayload } from "./entries.ts";
import { COUNTING, WHOLE_FILE } from "./messages.ts";
import {
  DELIMITERS,
  ENCODINGS,
  changesSaid,
  delimiterLabel,
  encodingLabel,
  fileRow,
  headerNumber,
  readingChanges,
  rowNumbered,
} from "./profile.ts";
import type { ChangeLine, FirstRow, Offered, SourceField } from "./profile.ts";
import type { Control } from "./reading.ts";

/** A viewer's columns as the grid's layout: each on the left, with nothing opposite. */
export function viewerColumns(columns: readonly ViewerColumn[]): Column[] {
  return columns.map((column, index) => ({
    key: column.key,
    name: column.name,
    left_name: column.name,
    right_name: null,
    left_index: index,
    right_index: null,
    status: "unchanged",
    ignored: false,
    left_longest: column.longest,
    right_longest: [],
    left_type: column.type,
    right_type: null,
    left_unreadable: column.unreadable,
    right_unreadable: null,
  }));
}

/** One row of a viewer's window, as `viewer.py` writes it. */
type ViewerEntry = { position: number; row: number } & Record<string, unknown>;

/** A viewer's window, as the engine answers `viewer/window`. */
type ViewerWindow = {
  start: number;
  total: number;
  entries: ViewerEntry[] | null;
};

/**
 * A viewer's window as the grid's entries.
 *
 * A row's number is its alignment index — the coordinate the grid already
 * keeps a row by across a lens — and its place in its one file, which is the
 * one it draws in the row-number column.
 * Its position is its sorted index, which is what the whole-file lens means by
 * one. A missing value stays `null`, which is what `paintRow` draws as *null*.
 * One pass over a screenful, which is what the view holds and all it holds.
 */
export function readViewerWindow(json: string): WindowPayload {
  const payload = JSON.parse(json) as ViewerWindow;
  const entries: Entry[] = (payload.entries ?? []).map(({ position, row, ...cells }) => {
    const entry: Entry = {
      position,
      alignment_index: row,
      sorted_index: position,
      collapsed_rows: null,
      left_index: row,
      right_index: null,
      status: null,
      changed_columns: null,
      minor_columns: null,
    };
    for (const [key, value] of Object.entries(cells)) {
      entry[LEFT_CELL + key] = value;
    }
    return entry;
  });
  return {
    start: payload.start,
    total: payload.total,
    lens: WHOLE_FILE,
    entries,
  };
}

/** What a column's header says its type is: short, because it shares a row with the ⋮. */
const TYPE_LABELS: Record<ColumnType, string> = {
  integer: "int",
  float: "float",
  date: "date",
  datetime: "datetime",
  time: "time",
  duration: "duration",
  text: "text",
  boolean: "bool",
  nested: "nested",
  other: "other",
};

/** A [[column type]] as its header draws it, and as its tooltip says it in full. */
export function typeLabel(type: ColumnType): { label: string; title: string } {
  return { label: TYPE_LABELS[type] ?? type, title: `${type} column` };
}

/**
 * How wide the row-number column is, in characters: the widest number it will
 * draw, and a character either side: the last row's, or the header's, which
 * is wider where it is -1 over a 0. Worked out from the file's row count and
 * header row once, as it is read, so the column does not widen under the user
 * as they scroll.
 */
export function numbersWidth(rows: number, headerRow: HeaderRow, first: FirstRow): number {
  const last = numeral(rowNumbered(fileRow(headerRow, rows - 1), first)).length;
  return Math.max(headerNumber(headerRow, first).number.length, last) + 2;
}

/**
 * What a foot says about a file: its rows by its columns, bare as a
 * spreadsheet's shape is said, and how big it is on disk where that could be
 * measured — not a folder of partitions, whose own size says nothing about the
 * table in it.
 */
export function sourceSize(rows: number, columns: number, bytes: number | null = null): string {
  const shape = `${numeral(rows)} × ${numeral(columns)}`;
  return bytes === null ? shape : `${shape}${sizeAfter(bytes)}`;
}

/** The size as the foot writes it after the shape, so the foot can drop it alone (`footFit`). */
export function sizeAfter(bytes: number): string {
  return ` · ${size(bytes)}`;
}

/**
 * One of the [[selection figures]] as a pane's foot writes it: its word, its
 * number, the number a click puts on the clipboard (`copied`), and for Sum and
 * Average, how many number cells it is of.
 */
export type FootFigure = {
  label: "Count" | "Sum" | "Average";
  value: string;
  copied: string;
  of?: number;
};

/**
 * A figure as a click copies it: as the foot writes it, less the thousands
 * groups, so a spreadsheet in any locale reads it as a number. The tab writes
 * every number in one format (`numeral.ts`), where a comma is only a group
 * and the decimal mark is a point.
 */
function figure(label: FootFigure["label"], value: string, of?: number): FootFigure {
  const copied = value.replaceAll(",", "");
  return of === undefined ? { label, value, copied } : { label, value, copied, of };
}

/**
 * The [[selection figures]] as a pane's foot writes them, in their order:
 * Count, Sum and Average. The viewer and the comparison draw them by this one
 * function (parity). Sum and Average are written as the [[column stats]]
 * write a sum and a mean: grouped (ADR-0106), at the given decimals, a mean
 * with at least 2 (ADR-0103). With no number cells there is Count only, and a
 * Sum or an Average that is `null` is not written.
 */
export function footFigures(figures: Figures): FootFigure[] {
  const written: FootFigure[] = [figure("Count", numeral(figures.count))];
  if (figures.numbers === 0) {
    return written;
  }
  const sum = statNumeral(figures.sum, figures.decimals, "sum");
  if (sum !== null) {
    written.push(figure("Sum", sum, figures.numbers));
  }
  const mean = statNumeral(figures.mean, figures.decimals, "mean");
  if (mean !== null) {
    written.push(figure("Average", mean, figures.numbers));
  }
  return written;
}

/**
 * A part of the right end of a pane's foot, with the item of `footFit` it is:
 * a figure, grey where `muted`; or `Σ`.
 */
export type FootPart =
  | { fit: FootFigure["label"]; figure: FootFigure; muted?: true }
  | { fit: "sigma"; sigma: string };

/**
 * The parts of the right end of a pane's foot, for its side's figures, and
 * `Σ`, the stand-in that `footFit` shows where no figure fits. Old figures
 * whose new ones are late show muted, in their place. A count adds no text
 * and no spinner, so a wait moves nothing: a side with no old figures shows
 * none until they come (ADR-0107). The viewer and the comparison draw them by
 * this one function (parity).
 */
export function footParts(figured: Figured | undefined): FootPart[] {
  if (!figured || figured.kind === "counting") {
    return [];
  }
  const muted = figured.kind === "muted" ? { muted: true as const } : {};
  return [
    ...footFigures(figured.figures).map((figure) => ({ fit: figure.label, figure, ...muted })),
    { fit: "sigma", sigma: "Σ" },
  ];
}

/**
 * The figures a side's foot shows: counted, or the old ones muted while the
 * new ones are late. None while a side with no old figures is counted.
 */
function shownOf(figured: Figured | undefined): Figures | undefined {
  return figured && figured.kind !== "counting" ? figured.figures : undefined;
}

/**
 * What the hover card of `side`'s Sum adds (`sumChange`): on the right side,
 * the left Sum and the difference, of the figures the two feet show, also
 * while they are muted. Nothing on the left side.
 */
export function sumChangeOf(figured: FootFigured, side: PaneSide): SumChange | undefined {
  const right = shownOf(figured.right);
  return side === "right" && right ? sumChange(shownOf(figured.left), right) : undefined;
}

/** The left Sum and how much the right Sum differs from it, as the right Sum's hover card says them. */
export type SumChange = { left: string; change: string };

/**
 * In a comparison, the left side's Sum and the right Sum less it, both at the
 * right side's decimals, the difference with its sign: what the right Sum's
 * hover card adds (`figureCard`). Two whole-number Sums, which come as their
 * digits, differ by every digit. A Sum over a float or a Decimal column comes
 * as a float, as the column stats' sum does, so a difference with one is of
 * two floats. Nothing where either side has no Sum shown: still counting,
 * failed, no number cells, or `null`.
 */
export function sumChange(left: Figures | undefined, right: Figures): SumChange | undefined {
  if (!left || left.numbers === 0 || right.numbers === 0) {
    return undefined;
  }
  if (left.sum === null || right.sum === null) {
    return undefined;
  }
  const change =
    typeof left.sum === "string" && typeof right.sum === "string"
      ? digitsChange(left.sum, right.sum)
      : Number(right.sum) - Number(left.sum);
  const written = statNumeral(change, right.decimals, "sum");
  const more = !written.startsWith("-") && /[1-9]/.test(written);
  return {
    left: statNumeral(left.sum, right.decimals, "sum"),
    change: more ? `+${written}` : written,
  };
}

/** `to` less `from`, two Sums as their digits (`-1234`, or with a fraction `-1234.50`), with every digit kept. */
function digitsChange(from: string, to: string): string {
  const places = Math.max(...[from, to].map((digits) => digits.split(".")[1]?.length ?? 0));
  const scaled = (digits: string): bigint => {
    const [whole, fraction = ""] = digits.split(".");
    return BigInt(`${whole}${fraction.padEnd(places, "0")}`);
  };
  const change = scaled(to) - scaled(from);
  const sign = change < 0n ? "-" : "";
  const digits = (change < 0n ? -change : change).toString().padStart(places + 1, "0");
  return places === 0
    ? `${sign}${digits}`
    : `${sign}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

/** What each figure's hover card says a click does. */
const CLICK_TO_COPY = "Click to copy";

/**
 * A figure's own hover card: what it is of, and that a click copies it. The
 * right Sum of a comparison also gives the left Sum and the difference
 * (`sumChange`), where both sides show one.
 */
export function figureCard(written: FootFigure, change?: SumChange): SwitchCard {
  const heading =
    written.of === undefined
      ? `${written.label} of the cells that are not empty`
      : `${written.label} of ${counted(written.of, "number cell")}`;
  const says = change ? [`Left: ${change.left} · ${change.change}`] : [];
  return { heading, says: [...says, CLICK_TO_COPY] };
}

/** The selection figures as a screen reader is told them, once they settle: one line. */
export function figuresSaid(written: readonly FootFigure[]): string {
  return written.map(({ label, value }) => `${label} ${value}`).join(", ");
}

/** An item of a pane's foot that gives way when the foot has too little room. */
export type FootItem = "shape" | "size" | FootFigure["label"];

/**
 * The order of the foot's items from left to right, after the [[sheet tabs]]
 * at its left end: the figures, then the shape and the size at its right end,
 * where a selection does not move them (ADR-0107).
 */
const FOOT_ITEMS: readonly FootItem[] = ["Count", "Sum", "Average", "shape", "size"];

/** The order in which the foot drops its items. Sum stays to the end. */
const FOOT_DROPS: readonly FootItem[] = ["Average", "size", "Count", "shape", "Sum"];

/** What a pane's foot shows: the items that fit, in their order, and whether it shows `Σ`. */
export type FootFit = { shown: FootItem[]; sigma: boolean };

/**
 * The items of a pane's foot that fit in `room`, where `widths` gives each
 * item the foot has, and `sigma` the width of `Σ`. The viewer and the
 * comparison choose by this one function (parity).
 *
 * The foot drops whole items, and never cuts a number with "…": first
 * Average, then the size, then Count, then the shape. Sum stays to the end.
 * When no figure is left, `Σ` stands for them, so they are one hover away (the
 * foot's hover card, `footCard`). With no figures, the foot keeps the shape and
 * the size, as it did before the figures.
 */
export function footFit(
  widths: Partial<Record<FootItem, number>>,
  sigma: number,
  room: number,
): FootFit {
  const has = (item: FootItem): boolean => widths[item] !== undefined;
  let shown = FOOT_ITEMS.filter(has);
  const figured = shown.some((item) => isFigure(item));
  const fit = (): FootFit => ({ shown, sigma: figured && !shown.some((item) => isFigure(item)) });
  for (const drop of figured ? FOOT_DROPS.filter(has) : []) {
    const now = fit();
    const need = now.shown.reduce((total, item) => total + widths[item]!, now.sigma ? sigma : 0);
    if (need <= room) {
      return now;
    }
    shown = shown.filter((item) => item !== drop);
  }
  return fit();
}

/**
 * The room a pane keeps for Count and Sum before it showed any: an estimate
 * of the two, each with its padding, at a few digits (ADR-0107).
 *
 * shortcut: a fixed px estimate, not a measure of the font, so the first Sum
 * wider than it takes room from the strip once; measure Count and Sum at a
 * typical width in the tab's font if a user sees the strip change.
 */
export const STRIP_RESERVE = 170;

/** What `stripRoom` reads from a pane's foot, each in px. */
export type StripFoot = {
  /** The foot's width less the strip's margin and the padding of the right end. */
  room: number;
  /** Each item of the right end, measured whole, as `footFit` takes them. */
  widths: Partial<Record<FootItem, number>>;
  /** The room this pane kept for Count and Sum until now: `STRIP_RESERVE` at first. */
  reserve: number;
  /** All the strip's tabs side by side, with no arrows. */
  tabs: number;
  /** The strip's lit tab and its arrows, or all its tabs where they take less. */
  least: number;
};

/**
 * The width of a pane's strip of [[sheet tabs]], and the room it keeps for
 * Count and Sum. The viewer and the comparison use this one function (parity).
 *
 * The strip takes the foot's room less the shape, the size and the reserve,
 * and no more than its tabs take. The reserve is the widest that Count and
 * Sum took in this pane, and at least `STRIP_RESERVE`. So the strip does not
 * change when the figures come or go: only a Sum wider than any before takes
 * room from it, once. Below its lit tab and its arrows, the strip keeps those,
 * and the figures give way (`footFit`).
 */
export function stripRoom(foot: StripFoot): { width: number; reserve: number } {
  const { widths } = foot;
  const reserve = Math.max(foot.reserve, (widths.Count ?? 0) + (widths.Sum ?? 0));
  const free = foot.room - (widths.shape ?? 0) - (widths.size ?? 0) - reserve;
  return { width: Math.max(foot.least, Math.min(foot.tabs, free)), reserve };
}

/** Whether `item` is one of the [[selection figures]]. */
function isFigure(item: FootItem): boolean {
  return item !== "shape" && item !== "size";
}

/**
 * The foot's hover card: the shape and the size as its heading, and under it
 * each [[selection figures]] in words, with how many number cells the Sum and
 * the Average are of. It says every figure, also the ones the foot dropped
 * (`footFit`), and the muted ones while the new ones are late. While a side
 * with no old figures is counted, the foot shows none, and the card says that
 * they are counted (`COUNTING`).
 */
export function footCard(
  rows: number,
  columns: number,
  bytes: number | null,
  figured?: Figured,
): SwitchCard {
  const shape = shapeWords(rows, columns);
  const heading = bytes === null ? shape : `${shape}${sizeAfter(bytes)}`;
  if (figured?.kind === "counting") {
    return { heading, says: [COUNTING] };
  }
  const shown = shownOf(figured);
  const written = shown ? footFigures(shown) : [];
  const says = written.map(({ label, value, of }) =>
    of === undefined
      ? `${label} ${value}: the cells that are not empty`
      : `${label} ${value}, of ${counted(of, "number cell")}`,
  );
  return { heading, says };
}

/** The foot's shape spelled out, for its tooltip: which number is the rows. */
export function shapeWords(rows: number, columns: number): string {
  return `${counted(rows, "row")} × ${counted(columns, "column")}`;
}

/**
 * The file a pane names, in the path row over it, and how big it is, which its
 * foot says.
 *
 * `path` is what is drawn and `title` what the pointer is told, which is the
 * whole path where `path` is short of it.
 */
export interface FootFile {
  path: string;
  title: string;
  bytes: number | null;
  /**
   * A comparison's only: whether the path is a field the user can point at
   * another file (`swap.ts`), whose text, when they do, starts as `title`.
   */
  editable?: boolean;
  /**
   * Whether `path` is a title rather than a path — a [[snapshot]]'s, the
   * committed side's, a deleted file's empty side's — which the path row draws
   * whole, not split at its folder.
   */
  named?: boolean;
}

/**
 * A path as a pane names it: from the workspace's folder, which is where the
 * user thinks of their files as being, when `relative` says the file is in
 * one; from home, as `~`, when it is not; in full outside that.
 *
 * `relative` is VS Code's `asRelativePath`, which hands back the path it was
 * given when no workspace folder holds it.
 */
export function shownPath(path: string, relative: string, home: string): string {
  if (relative !== path) {
    return relative;
  }
  const under = path.slice(home.length);
  return home !== "" && path.startsWith(home) && /^[\\/]/.test(under) ? `~${under}` : path;
}

/** A count and the word for what it counts, made plural where it is not one. */
export function counted(count: number, word: string): string {
  return `${numeral(count)} ${count === 1 ? word : `${word}s`}`;
}

/**
 * The tab's title: the file's name.
 *
 * The name alone, because tabs are narrow and several viewers are told apart by
 * name far more often than by folder.
 */
export function tabTitle(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/**
 * What a viewer's ghost says while another of its workbook's sheets is read:
 * the file by its name, as the tab and the first read's ghost name it, and the
 * sheet as the step. Not cancellable, since the ghost's Cancel closes the tab,
 * and the sheet on screen before is a press of its tab away.
 */
export function sheetLoading(
  file: Pick<FootFile, "title" | "bytes">,
  sheet: string,
  since: number,
): Loading {
  return {
    ...ghostFile(file),
    since,
    step: `Sheet: ${sheet}`,
    cancellable: false,
  };
}

/**
 * What a viewer's ghost says while its file is read again under `wanted`,
 * from the table read under `shown`: another sheet as its tab's ghost says it,
 * else each setting *Read as* changed, as a comparison's apply ghost says it.
 * Not cancellable, as another sheet's is not.
 */
export function rereadLoading(
  file: Pick<FootFile, "title" | "bytes">,
  described: Described,
  shown: Source,
  wanted: Source,
  since: number,
  first: FirstRow,
): Loading {
  if (anotherSheet(wanted, shown)) {
    return sheetLoading(file, wanted.sheet, since);
  }
  return {
    ...ghostFile(file),
    since,
    step: readingChanges(shown, wanted, described, first).join(" · "),
    cancellable: false,
  };
}

/** A file as a ghost's card names it: by its name, as the tab does, and its size where it was measured. */
function ghostFile(file: Pick<FootFile, "title" | "bytes">): GhostFile {
  return {
    title: tabTitle(file.title),
    ...(file.bytes === null ? {} : { bytes: file.bytes }),
  };
}

/**
 * What a comparison's ghost says while an apply is recomputed. It says that
 * it is applying, and it names both files as the tab names them. Its step is
 * what is applied, with what the changes cause first, as the staged strip says
 * it. For an apply the settings asked for, which names no change, the step says
 * that it is recomputing. Split where the panes are, since the grid that lands
 * is drawn where it was.
 */
export function applyPairing(
  feet: Record<Side, Pick<FootFile, "title" | "bytes">>,
  changes: readonly ChangeLine[],
  since: number,
  split: number,
): Pairing {
  const files = { heading: "Applying", left: ghostFile(feet.left), right: ghostFile(feet.right) };
  if (!changes.length) {
    return { ...files, step: "Recomputing the comparison", since, split };
  }
  const { consequence, said, every } = changesSaid(changes);
  const step = consequence ? `${consequence} ${said}` : said;
  return { ...files, step, hover: every.join("\n"), since, split };
}

/**
 * Whether a viewer's read under `source`, from the table read under `shown`, is
 * waited on in its tab, under the ghost, rather than in VS Code's notification:
 * another sheet is another table, and under another delimiter, encoding or
 * header row the rows on screen were read the old way, as a comparison's are before an apply
 * lands; a refresh reads the same table again and keeps its rows there
 * (ADR-0032).
 */
export function waitedInTab(source: Source | undefined, shown: Source): source is Source {
  if (source === undefined) {
    return false;
  }
  return (
    anotherSheet(source, shown) ||
    source.delimiter !== shown.delimiter ||
    source.encoding !== shown.encoding ||
    source.header_row !== shown.header_row
  );
}

/** Whether `source` names a sheet other than the one `shown` was read on. */
export function anotherSheet(source: Source, shown: Source): source is Source & { sheet: string } {
  return source.sheet != null && source.sheet !== shown.sheet;
}

/** What a pane's path field says: its name, its placeholder, its browse button's, and what Enter does. */
export type PathWords = { label: string; placeholder: string; browse: string; hint: string };

/**
 * What a pane's path field says, in a comparison or a [[viewer]]: one field
 * drawn by both, so it is worded here for both. A comparison's names its side,
 * since there are two and Enter compares; a viewer's has one pane, and Enter
 * opens the file in it.
 */
export function pathWords(side: Side, viewer: boolean): PathWords {
  if (viewer) {
    return {
      label: "File path",
      placeholder: "Type a path or browse for a file",
      browse: "Browse for a file",
      hint: "Enter to open · Esc to cancel",
    };
  }
  return {
    label: `${side === "left" ? "Left" : "Right"} file path`,
    placeholder: `Type a path or browse for the ${side} file`,
    browse: `Browse for the ${side} file`,
    hint: "Enter to compare · Esc to cancel",
  };
}

/**
 * A path as the path row draws it at rest: its folder, up to and including the
 * last `/` or `\`, muted, and its file's name in full ink, since the name is
 * what the user is checking. A path with no separator is all name.
 */
export function pathParts(path: string): { folder: string; name: string } {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1;
  return { folder: path.slice(0, cut), name: path.slice(cut) };
}

/**
 * The sheets the comparison's path rows name, one for each side, where both
 * sides are on a sheet and the names differ; else nothing. Two sheets of one
 * name read as the same sheet, and a csv has none, so there is no pair to say.
 * The viewer has one sheet, named by its lit tab, so it names none.
 */
export function pairedSheets(lit: {
  left?: string | undefined;
  right?: string | undefined;
}): { left: string; right: string } | undefined {
  const { left, right } = lit;
  return left !== undefined && right !== undefined && left !== right ? { left, right } : undefined;
}

/**
 * The sheets the foot draws as [[sheet tabs]]: every one of a workbook's, a
 * hidden one too, and the one of a workbook of one sheet, which says which
 * sheet is read. A csv, a parquet and a [[snapshot]] have none.
 */
export function tabbedSheets(file: Described): string[] {
  return file.format === "xlsx" ? file.sheets : [];
}

/** One of a csv's delimiter and encoding, as the bar's *Read as* offers it. */
export type SourceSetting = {
  field: SourceField;
  label: string;
  /** Every value the engine reads it as, but the detected one unless chosen. */
  offered: readonly Offered[];
  /**
   * What "Other…", offered beside them, takes in its input for a value the
   * list does not hold, as its placeholder says it; nothing where it is not
   * offered.
   */
  other?: string;
  /** What the user chose over detection, or `null` where it is left to detection. */
  chosen: string | null;
  /** What detection found, in the user's words, reported whatever was then used. */
  detected: string;
  /** Whether the choice is staged: a comparison's draft reads it otherwise than what is applied. */
  staged: boolean;
};

/**
 * A csv's delimiter and encoding, as *Read as* offers them to override.
 *
 * Detected as the comparison's [[source]] is, and the detected value is the
 * choice's first option, said as the staged strip says it — "comma
 * (detected)" — so an override is still offered beside what it overrode. A
 * workbook and a typed file (a parquet, an Arrow file or JSON lines) have neither.
 *
 * One list for both bars: a viewer's, whose `source` is what it read and whose
 * pick reads at once, and each side of a comparison's, whose `source` is the
 * draft's and `applied` what the grid was read under, so a setting that
 * differs is staged (ADR-0013).
 */
export function sourceSettings(
  file: Described,
  source: Source,
  applied: Source = source,
): SourceSetting[] {
  if (file.format !== "csv") {
    return [];
  }
  const settings: Omit<SourceSetting, "staged">[] = [
    {
      field: "delimiter",
      label: "Delimiter",
      offered: overriding(DELIMITERS, file.detected_delimiter, source.delimiter, delimiterLabel),
      other: "one character",
      chosen: source.delimiter,
      detected: delimiterLabel(file.detected_delimiter),
    },
    {
      field: "encoding",
      label: "Encoding",
      offered: overriding(ENCODINGS, file.detected_encoding, source.encoding, encodingLabel),
      other: "codec, e.g. cp437",
      chosen: source.encoding,
      detected: encodingLabel(file.detected_encoding),
    },
  ];
  return settings.map((setting) => ({
    ...setting,
    staged: source[setting.field] !== applied[setting.field],
  }));
}

/** What the bar's *Read as* is tagged with where a side was read as one column. */
export const UNSPLIT_TAG = "One column";

/**
 * Why a csv is one column, where no delimiter Captain Grid reads split it (`unsplit`).
 *
 * Read rather than refused — a genuine one-column file is a file — but said,
 * so the user knows detection found nothing rather than that the file is one
 * column, and that there is no setting to look for where the file is split by
 * more than one character or laid out by width.
 */
export function unsplitNote(file: Described): string | undefined {
  return file.unsplit
    ? "No delimiter split every row the same way, so this file was read as one column. " +
        "A delimiter of more than one character and a fixed-width file are not read."
    : undefined;
}

/**
 * The values a setting offers over detection: all but the detected one, which
 * its first option already reads — kept where it is what was chosen, so the
 * choice still shows, as is one chosen through "Other…", after the list, said
 * by `label`.
 */
function overriding(
  offered: readonly Offered[],
  detected: string | null,
  chosen: string | null,
  label: (value: string) => string,
): readonly Offered[] {
  const kept = offered.filter((choice) => choice.value !== detected || choice.value === chosen);
  return chosen === null || offered.some((choice) => choice.value === chosen)
    ? kept
    : [...kept, { value: chosen, label: label(chosen) }];
}

/**
 * What a viewer's refresh has to say: nothing has moved, the file has moved on
 * disk, or — a [[snapshot]]'s alone — the session it was taken in
 * has ended, so there is nothing left to take it again from.
 */
export type ViewerRefresh = "current" | "changed" | "ended";

/**
 * The bar's refresh, whether it is lit, and whether it can be pressed (ADR-0024).
 *
 * The comparison's one control with one file behind it: the word never
 * changes, and a file that moved on disk lights it and tags it, rather than
 * the viewer reading it again by itself and moving the rows under the user.
 * A snapshot whose session has ended keeps the control where it was, turned
 * off and tagged with why, rather than taking it away or letting a press
 * find out.
 */
export function viewerControl(refresh: ViewerRefresh): Control {
  return { label: "Refresh", says: "Reads the file again.", ...SAID[refresh] };
}

/** What each state puts on the control, beside the word that never changes. */
const SAID: Record<ViewerRefresh, Omit<Control, "label" | "says">> = {
  current: { tag: "", note: "", lit: false, off: false },
  changed: {
    tag: "Changed",
    note: "The file has changed on disk.",
    lit: true,
    off: false,
  },
  ended: {
    tag: "Session ended",
    note: "The session this snapshot was taken in has ended (a debug session, or a kernel restarted or shut down), so it cannot be taken again.",
    lit: false,
    off: true,
  },
};

/**
 * Which of `keys` still name the same column once the file has been read again.
 *
 * A viewer's column key is the column's place in the source, so a read that
 * moved the columns — another delimiter, a file rewritten — would carry a pin,
 * a hide, a sort or a width over to whatever column now sits there. A key is
 * kept only where the column at it is still called what it was: a refresh of
 * the same file keeps everything. Another sheet is another table, so nothing
 * is kept across one. A sheet that comes back is asked this against the
 * columns it had when the user left it (ADR-0032, amendment of 2026-11-11).
 */
export function keptKeys(
  before: readonly ViewerColumn[],
  after: readonly ViewerColumn[],
  keys: readonly string[],
): string[] {
  const was = new Map(before.map((column) => [column.key, column.name]));
  const now = new Map(after.map((column) => [column.key, column.name]));
  return keys.filter((key) => was.has(key) && was.get(key) === now.get(key));
}
