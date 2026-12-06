/**
 * Columns that share a name, told apart by their number: `category #1`,
 * `category #2`.
 *
 * A file can have two columns with the same name. The filter already writes
 * the second as `[category#2]`. The lists, the bar's text, the narrowing and
 * the header all take the number from `sharedNames`, so they cannot disagree.
 *
 * No DOM.
 */

import { numeral } from "./numeral.ts";

/** A column's place among the columns that share its exact name: the nth of so many. */
export type Shared = { n: number; of: number };

/**
 * Each column's number among the columns that share its exact name, counted
 * from the left, or `null` where no other column has the name.
 *
 * `columns` are in the layout's order: a viewer's file order, or a
 * comparison's [[column slot]]s, a slot that only one file has included. Each
 * is counted by `name`, the layout's name (the left file's, or the right's for
 * a slot only the right has). Pinning and hiding do not change the order,
 * because the number is part of how the filter names a column.
 *
 * Names are compared as exact text, as the filter's `#n` compares them. A
 * blank name is counted too, because the filter writes the second blank
 * column as `[#2]`. The lists do not show its number (`columnLabel`).
 */
export function sharedNames(columns: readonly { name: string }[]): (Shared | null)[] {
  const counts = new Map<string, number>();
  for (const { name } of columns) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return columns.map(({ name }) => {
    const of = counts.get(name) ?? 0;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return of > 1 ? { n, of } : null;
  });
}

/**
 * `sharedNames` by each column's key: the one shape every list, the bar and
 * the header read a number from. A column whose name no other column has is
 * not in it.
 */
export function sharedByKey(
  columns: readonly { key: string; name: string }[],
): Map<string, Shared> {
  const numbers = sharedNames(columns);
  return new Map(
    columns.flatMap((column, at) => {
      const shared = numbers[at];
      return shared ? [[column.key, shared] as const] : [];
    }),
  );
}

/**
 * The right file's spelling of a column, and nothing where the right file does
 * not have it. The filter's `#n` and the lists' narrowing both count by it.
 *
 * Two shapes give it. A comparison's [[column slot]] has `right_name`, `null`
 * where only the left file has it. The filter's own column has `right_name`
 * only where it differs from `name`, and `only` for a slot one file has. A
 * viewer's column has neither: its one file is its right spelling too.
 */
export function rightSpelling(column: {
  name: string;
  right_name?: string | null;
  only?: "left" | "right";
}): string | undefined {
  if (column.only === "left" || column.right_name === null) {
    return undefined;
  }
  return column.right_name ?? column.name;
}

/** `#2`, as the lists and the bar show a column's number. */
export function numberMark(shared: Shared): string {
  return `#${numeral(shared.n)}`;
}

/**
 * A column's name as a screen reader hears it: with its number where other
 * columns share the name, `category number 2`. The lists and the header both
 * say it so.
 */
export function saidWithNumber(name: string, shared: Shared | undefined): string {
  return shared ? `${name} number ${numeral(shared.n)}` : name;
}

/**
 * A column as the bar writes it: bracketed, its `]`s doubled, and its number
 * after the name where other columns share it (`[category#2]`). `written` and
 * the header's tooltip both write a column so.
 *
 * The number is plain digits, not a `numeral`: the bar's text is what the
 * parser reads back, and its `#n` takes digits only. Thus the 1,001st column
 * of a name is `[name#1001]`.
 */
export function writtenAs(name: string, shared: Shared | undefined): string {
  return bracketing(shared ? `${name}#${shared.n}` : name);
}

/** A name in brackets, each `]` in it doubled. */
export function bracketing(name: string): string {
  return `[${name.replaceAll("]", "]]")}]`;
}

/** What a column's header says of a name that other columns share (`sharedHeaders`). */
export type SharedHeader = { shared: Shared; number: string; lines: [string, string] };

/**
 * What each column's header says of a name that other columns share
 * (`sharedNames`), by the column's key: its number `shared`, the faint
 * `number` after the name, and the two `lines` the tooltip adds. No entry
 * where no other column has the name, or where the name is blank: a header
 * with no name has no name to tell apart. `columns` are in the layout's order,
 * so both panes of a comparison draw the same for a slot.
 */
export function sharedHeaders(
  columns: readonly { key: string; name: string }[],
): Map<string, SharedHeader> {
  const numbers = sharedByKey(columns);
  const headers = new Map<string, SharedHeader>();
  for (const { key, name } of columns) {
    const shared = numbers.get(key);
    if (!shared || name.trim() === "") {
      continue;
    }
    headers.set(key, {
      shared,
      number: numberMark(shared),
      lines: [
        `${ordinal(shared.n)} of ${numeral(shared.of)} columns named ${name}.`,
        `The filter writes ${writtenAs(name, shared)}.`,
      ],
    });
  }
  return headers;
}

/** `1st`, `2nd`, `3rd`, `4th`, … `11th`, `12th`, `13th`, … `21st`. */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const last = n % 10;
  const suffix = teen ? "th" : last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th";
  return `${numeral(n)}${suffix}`;
}
