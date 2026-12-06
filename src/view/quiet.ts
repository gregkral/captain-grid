/**
 * Which [[quiet column]]s the grid leaves out, and what the chrome says about it.
 *
 * ADR-0023 names the columns nobody needs to read, counts them, and hides or
 * brings them back with one control. A comparison opens with them showing
 * (ADR-0074). A column is quiet when no row present on both sides differs in it,
 * no row is only in one file, both files have it, it is not a [[key column]]
 * and it is not pinned. An [[orphan row]] has a value in every column, so it is
 * a change in every column: a comparison with one has no quiet column.
 *
 * **The engine counts and the view decides.** The count is a fact about the
 * comparison and arrives with the summary; whether the columns show is the
 * user's choice, which the engine is never told. Nothing here reaches the
 * [[engine]], and no window is asked for differently: a hidden column's cells
 * still travel.
 *
 * **Only the button decides.** The quiet columns show as the comparison opens,
 * whatever the width (ADR-0074), and from then on it is a [[lens]] only the
 * button moves: a resize or a [[pane divider]] drag never shows or hides one.
 *
 * No DOM: `main.ts` measures the widths and draws the button.
 */
import { numeral } from "./numeral.ts";
import type { FilterNode } from "../engine/viewer.ts";
import type { Column, Summary } from "./messages.ts";

/**
 * Why the grid is showing what it shows of the columns.
 *
 * - `hiding`: the quiet columns are hidden.
 * - `showing`: the quiet columns are shown.
 * - `none`: no column is quiet, so there is nothing to hide or show.
 */
export type HidingReason = "hiding" | "showing" | "none";

/** The quiet columns left out of the grid, by key, and why; the ones hidden by hand are held apart. */
export type Hiding = { hidden: string[]; reason: HidingReason };

/**
 * The quiet columns of a layout, by key, in the file's own order.
 *
 * A column with nothing in either of its counts is absent from the summary
 * rather than present at zero, so absence is what is asked. An [[unimportant
 * difference]] still differs, so a column with only those is not quiet: hiding
 * it would hide the column the user chose to ignore without saying so.
 *
 * The engine counts a column over paired rows only. An added or removed row
 * is not in those counts, but it has a value in every column, and hiding a
 * column would hide that value. So where any row is only in one file, no
 * column is quiet.
 */
export function quietColumns(
  columns: readonly Column[],
  summary: Summary,
  keys: readonly string[],
  pins: readonly string[],
): string[] {
  if (summary.added + summary.removed > 0) {
    return [];
  }
  const exempt = new Set([...keys, ...pins]);
  return columns
    .filter(
      (column) =>
        column.status === "unchanged" &&
        column.left_unreadable === null &&
        column.right_unreadable === null &&
        !exempt.has(column.key) &&
        summary.column_differences[column.key] === undefined,
    )
    .map((column) => column.key);
}

/**
 * The quiet columns the grid may hide while `tree` is the [[filter]] in force:
 * every one but those the tree names, under a `not` too, and those `holding`,
 * where its terms matched a cell among the rows let through (ADR-0062). A row
 * is never shown for a reason the user cannot see. Without a filter, all of
 * them. This does not show a column that the user hid by hand.
 */
export function quietUnder(
  quiet: readonly string[],
  tree: FilterNode | null,
  holding: readonly string[],
): string[] {
  if (tree === null) {
    return [...quiet];
  }
  const back = new Set(holding);
  const walk = (node: FilterNode): void => {
    if (node.kind === "condition") {
      back.add(node.column);
    } else if (node.kind === "not") {
      walk(node.of);
    } else if (node.kind !== "term") {
      node.of.forEach(walk);
    }
  };
  walk(tree);
  return quiet.filter((key) => !back.has(key));
}

/** Which quiet columns are hidden: all of them, unless they are `showing`. */
export function hiding(quiet: readonly string[], showing: boolean): Hiding {
  if (quiet.length === 0) {
    return { hidden: [], reason: "none" };
  }
  return showing ? { hidden: [], reason: "showing" } : { hidden: [...quiet], reason: "hiding" };
}

/** The layout the grid draws: every column that is not hidden, in the file's order. */
export function shownColumns(columns: Column[], hidden: readonly string[]): Column[] {
  if (hidden.length === 0) {
    return columns;
  }
  const gone = new Set(hidden);
  return columns.filter((column) => !gone.has(column.key));
}

/**
 * What the one button that shows or hides the hidden columns says: its label,
 * what a bar out of room shows in place of the label (`short` at its `columns`
 * step, the bare `count` at its `icons` step), and which way a press goes.
 */
export type HidingControl = {
  label: string;
  short: string;
  count: number;
  press: "show" | "hide";
};

/**
 * The one button that shows or hides the hidden columns, or nothing.
 *
 * The button is the count (ADR-0023): its label says how many columns are
 * hidden and which way pressing it goes, so no separate note stands beside it.
 * The count is every column the grid leaves out — the quiet ones it hides and
 * the ones the user hid by hand, a column both being counted once
 * — because pressing it brings all of them back. It says *quiet* where the
 * user hid none of them by hand: *Show 47 quiet columns*. *Hidden* reads as if
 * the user hid them. The card's heading uses the same word. Only once nothing is hidden
 * does it offer to hide the quiet columns again, and it names them by what it
 * acts on — *Hide 47 quiet columns* — since none of them is hidden yet. It is
 * absent only where pressing it could change nothing on screen: no column
 * quiet and none hidden by hand. Its short form keeps the count and the
 * kind, `47 quiet` or `2 hidden`, because the kind says what the count counts.
 */
export function hidingControl(
  state: Hiding,
  quiet: number,
  byHand: readonly string[],
): HidingControl | undefined {
  const control = (press: "show" | "hide", count: number, kind: "hidden" | "quiet") => {
    const short = `${numeral(count)} ${kind}`;
    const verb = press === "show" ? "Show" : "Hide";
    return { label: `${verb} ${short} column${count === 1 ? "" : "s"}`, short, count, press };
  };
  const leftOut = new Set([...state.hidden, ...byHand]).size;
  if (leftOut > 0) {
    return control("show", leftOut, byHand.length > 0 ? "hidden" : "quiet");
  }
  if (state.reason === "showing") {
    return control("hide", quiet, "quiet");
  }
  return undefined;
}

/** What the button's hover card says: what it acts on, in plain words, and by name. */
export type HidingCard = {
  heading: string;
  says: string[];
  /** The columns a press shows or hides, named, and which of the two. */
  names: { label: "Hidden" | "Hides"; listed: string };
};

/** How many columns the card names before it counts the rest. */
const NAMED = 10;

/**
 * The button's hover card, or nothing where there is no button.
 *
 * *Quiet* is Captain Grid's own word, so the label keeps it and the card says what it
 * means, that hiding one loses nothing, and which columns a press brings back or
 * takes away — the same columns `hidingControl` counts, named by `nameOf`.
 * A card for columns hidden only by hand says nothing about quiet ones. Its
 * heading says *Hidden* where any column was hidden by hand, as the label does.
 */
export function hidingCard(
  state: Hiding,
  quiet: readonly string[],
  byHand: readonly string[],
  nameOf: (key: string) => string,
): HidingCard | undefined {
  const hidden = [...new Set([...state.hidden, ...byHand])];
  const means =
    "Quiet columns have the same values in both files, in every row. Nothing is lost by hiding them: they are still compared.";
  if (hidden.length > 0) {
    const handSaid = "Columns hidden by hand from a column's menu come back with them.";
    if (state.hidden.length > 0) {
      return {
        heading: byHand.length > 0 ? "Hidden columns" : "Quiet columns",
        says: [means, ...(byHand.length > 0 ? [handSaid] : [])],
        names: { label: "Hidden", listed: listed(hidden, nameOf) },
      };
    }
    return {
      heading: "Hidden columns",
      says: ["Hidden by hand from a column's menu. A press brings them back."],
      names: { label: "Hidden", listed: listed(hidden, nameOf) },
    };
  }
  if (state.reason === "showing") {
    return {
      heading: "Quiet columns",
      says: [means],
      names: { label: "Hides", listed: listed(quiet, nameOf) },
    };
  }
  return undefined;
}

/** Up to `NAMED` columns by name, and how many more there are. */
function listed(keys: readonly string[], nameOf: (key: string) => string): string {
  const named = keys.slice(0, NAMED).map(nameOf).join(", ");
  const more = keys.length - NAMED;
  return more > 0 ? `${named} and ${numeral(more)} more` : named;
}
