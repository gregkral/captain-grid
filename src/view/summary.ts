/**
 * What the [[summary]] says that is not already one of its numbers, and what
 * one column's header makes of the number it does hold.
 *
 * The [[summary]] the engine sends is about the [[row alignment]]: how many
 * rows changed, how many are on one side only, how many pairs there are
 * altogether. It never states either file's own row count, which is the number
 * the user asks for first — *how long is each of these files*.
 *
 * That count is part of the summary as CONTEXT.md defines it, and it is not on
 * the wire, so one of the two has to give. It is derived here rather than added
 * to the engine's `Summary` because the counts already on the wire determine it
 * exactly: a row present on both sides belongs to both files and an [[orphan
 * row]] to one, so there is nothing to measure and nothing a second source
 * could disagree with. If the engine ever reports it, this goes.
 *
 * No DOM: `main.ts` decides where these numbers go.
 */
import { numeral } from "./numeral.ts";
import { SETTINGS } from "../settings.ts";
import { counted } from "./viewer.ts";
import type { Column, ColumnDifferences, DifferingKind, Profile, Summary } from "./messages.ts";

/** A count for each compared file, in its own right: its rows, or its columns. */
export type FileRows = { left: number; right: number };

/**
 * Each file's own row count, from the alignment it took part in.
 *
 * A row present on both sides is a row of both files however it was judged, so
 * the unchanged and the changed count on both. An [[orphan row]] counts on the
 * side it exists on and nowhere else: a removed row is the left file's, an
 * added row is the right file's.
 */
export function fileRows(summary: Summary): FileRows {
  const both = summary.unchanged + summary.changed;
  return { left: both + summary.removed, right: both + summary.added };
}

/**
 * Each file's own column count, from the layout that set them side by side: a
 * column is a file's where it has a place in that file.
 */
export function fileColumns(
  layout: readonly { left_index: number | null; right_index: number | null }[],
): FileRows {
  return {
    left: layout.filter((column) => column.left_index !== null).length,
    right: layout.filter((column) => column.right_index !== null).length,
  };
}

/** What a comparison with no differences says in place of its rows. */
export type Sameness = {
  headline: string;
  /** What was compared: the rows and columns, which is what the answer is about. */
  compared: string;
  /** Why the files are the same where it took more than equal cells, one sentence each. */
  why: string[];
};

/** The parts of a column that say which files have it, and whether it counts. */
type Sided = Pick<Column, "left_name" | "right_name" | "ignored">;

/** Whether only one file has the column. */
function oneSided(column: Sided): boolean {
  return column.left_name === null || column.right_name === null;
}

/**
 * Whether the columns differ: whether a column only one file has is not set
 * to ignored. Such a column changes every row both files have (ADR-0031). So
 * the files differ even where they have no row in common. An ignored column's differences are
 * unimportant (ADR-0004), and a column only one file has is no exception.
 */
function columnsDiffer(columns: readonly Sided[]): boolean {
  return columns.some((column) => oneSided(column) && !column.ignored);
}

/**
 * What a comparison says when it has nothing to report, or nothing where it does.
 *
 * Two identical files are the best news the tool can give, and three zeros
 * leave it to be inferred. So the tab says it, with what it is about — the rows
 * and columns compared — and with what made the files the same where equal
 * cells were not all of it, since *the same* under a [[rule]] is worth saying:
 * an [[unimportant difference]] still differs, a column set to `ignored` is not
 * counted, and a column no file could read was not compared. The rules are
 * named only beside the differences they made unimportant; where no cell
 * differed at all, which rules were on changed nothing.
 *
 * With no changed row every count left is an unimportant one, so a column's
 * `minor` is all it holds.
 */
export function sameness(
  summary: Summary,
  columns: readonly Column[],
  rules: Profile["rules"],
): Sameness | undefined {
  const differs = summary.changed + summary.added + summary.removed > 0 || columnsDiffer(columns);
  if (differs) {
    return undefined;
  }
  const differing = (ignored: boolean) =>
    columns
      .filter((column) => column.ignored === ignored)
      .flatMap((column) => {
        if (oneSided(column)) {
          const file = column.left_name === null ? "right" : "left";
          return [`${column.name} (only in the ${file} file)`];
        }
        const count = summary.column_differences[column.key]?.minor ?? 0;
        return count > 0 ? [`${column.name} in ${counted(count, "row")}`] : [];
      });
  const unimportant = differing(false);
  const ignored = differing(true);
  const inForce = SETTINGS.rules.filter(({ rule }) => rules[rule]).map(({ said }) => said);
  const unread = columns
    .filter((column) => column.left_unreadable !== null || column.right_unreadable !== null)
    .map((column) => column.name);
  const why: string[] = [];
  if (unimportant.length > 0) {
    why.push(`Differing only in ways the rules make unimportant: ${unimportant.join(", ")}.`);
    if (inForce.length > 0) {
      why.push(`Rules in force: ${inForce.join(", ")}.`);
    }
  }
  if (ignored.length > 0) {
    why.push(`Differing only in columns set to ignored: ${ignored.join(", ")}.`);
  }
  if (unread.length > 0) {
    const them = unread.length === 1 ? "it" : "them";
    why.push(`Not compared, because a file could not read ${them}: ${unread.join(", ")}.`);
  }
  return {
    headline: "These files have no differences",
    compared: `${counted(summary.rows, "row")} × ${counted(columns.length, "column")} compared.`,
    why,
  };
}

/** One mark a column header carries: how many rows differ, and in which tier. */
export type ColumnMark = {
  count: number;
  /** `minor` is the [[unimportant difference]]s, which are counted while ignored. */
  kind: DifferingKind;
};

/**
 * What one column's header says about itself, and nothing where it has nothing.
 *
 * A cell's colour answers *did this change* for the cells on screen, and a
 * twenty-five column file is one where the cell that changed usually is not. So
 * the header says how many rows differ in the column, which is what turns
 * twenty-five columns to scan into three (ADR-0025).
 *
 * **A column with nothing to report shows nothing.** The mark is only worth
 * having if its absence means something, so a count of zero is no mark rather
 * than a nought — which is also how it reaches here: the engine leaves a column
 * with nothing to say out of the summary altogether.
 *
 * An [[unimportant difference]] is its own mark rather than folded into the
 * first: a column that differs only in padding still differs in those rows,
 * and saying so under the same number as a real difference would report it as
 * busy with edits (ADR-0004).
 *
 * **An ignored column shows neither.** Its header's role already says the
 * column is not compared, and a count of how much it differs is the column
 * being compared after all; the rows are still counted in the summary, which
 * is what decides a [[quiet column]].
 */
export function columnMarks(
  summary: Summary,
  column: Pick<Column, "key" | "ignored">,
): ColumnMark[] {
  const counted: ColumnDifferences | undefined = summary.column_differences[column.key];
  if (!counted || column.ignored) {
    return [];
  }
  const marks: ColumnMark[] = [
    { count: counted.changed, kind: "changed" },
    { count: counted.minor, kind: "minor" },
  ];
  return marks.filter((mark) => mark.count > 0);
}

/**
 * One mark said in words, for the header's tooltip.
 *
 * The number is what the mark shows and this is what it means, because a bare
 * number beside a column name could be anything the column contains. The
 * unimportant tier says so in the sentence rather than only in its colour.
 */
export function markLabel(mark: ColumnMark): string {
  const rows = mark.count === 1 ? "row differs" : "rows differ";
  const tier = mark.kind === "minor" ? " unimportantly" : "";
  return `${numeral(mark.count)} ${rows}${tier} in this column`;
}

/** The file that alone has a column: `added` the right, `removed` the left. */
export type SidedStatus = "added" | "removed";

/** What the `+` or `−` of a column only one file has says, in its tooltip and to a screen reader. */
export function sidedLabel(side: SidedStatus): string {
  return `Only the ${side === "added" ? "right" : "left"} file has this column`;
}

/**
 * Why a column was not compared, where a file could not read it (ADR-0042), or
 * nothing where both could: the header's say, on both sides. It has no full
 * stop, so a sentence can join it: the header's tooltip ends it, and Go to
 * column's words go on after it.
 *
 * Which file is part of the answer, because the pane beside the one that says
 * *unreadable* has values in the column and would otherwise look compared.
 */
export function notCompared(
  column: Pick<Column, "left_unreadable" | "right_unreadable">,
): string | null {
  const { left_unreadable: left, right_unreadable: right } = column;
  const reason = left ?? right;
  if (reason === null) {
    return null;
  }
  const where = left === null ? "the right file" : right === null ? "the left file" : "both files";
  return `Not compared: in ${where}, ${reason}`;
}

/**
 * The bar's word for the columns that were not compared, and the tooltip naming
 * each with why; nothing where every column was.
 *
 * Said once in the bar, as the columns only one file has are: it is a fact
 * about the pair of files, and no row's verdict carries it (ADR-0042).
 */
export function notComparedLabel(
  summary: Summary,
  columns: readonly Pick<
    Column,
    "name" | "left_name" | "right_name" | "left_unreadable" | "right_unreadable"
  >[],
): { count: number; label: string; title: string } | null {
  const count = summary.unreadable_columns;
  if (count === 0) {
    return null;
  }
  const named = columns.flatMap((column) => {
    // Only the columns both files have: one only one file has is counted as that.
    const why =
      column.left_name !== null && column.right_name !== null ? notCompared(column) : null;
    return why === null ? [] : [`${column.name}. ${why}.`];
  });
  return {
    count,
    label: `${count === 1 ? "column" : "columns"} not compared`,
    title: named.join("\n"),
  };
}

/** Why a [[viewer]]'s column is drawn unreadable in every cell (ADR-0042). */
export function unreadableLabel(reason: string): string {
  return `Unreadable: ${reason}.`;
}
