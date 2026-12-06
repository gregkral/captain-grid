/**
 * Whether a [[column slot]]'s two headers are spelled differently.
 *
 * [[Column alignment]] pairs two columns whose names are equal after trimming
 * surrounding whitespace and folding case (ADR-0030), so `CUSTOMER` faces
 * `customer` and each grid draws its own file's text. That the two files spell
 * the column differently can itself be the difference the user is looking for,
 * so a header says so. Informational only: the pairing, the row verdicts and
 * the [[summary]] are untouched.
 *
 * No DOM: `main.ts` decides where the marker goes.
 */
import type { Column } from "./messages.ts";

/** The two spellings of one column slot's header, one per file. */
export type Spelling = { left: string; right: string };

/**
 * The slot's two spellings when they are not identical text, and `null`
 * otherwise — including for a column only one file has, which has no second
 * spelling to differ from.
 *
 * Any two different names are taken as differing only by case and whitespace,
 * because pairing by name is the only way two columns meet today. A [[column
 * remap]] would pair names that differ otherwise, and would need saying apart.
 */
export function spelling(column: Pick<Column, "left_name" | "right_name">): Spelling | null {
  const { left_name: left, right_name: right } = column;
  if (left === null || right === null || left === right) {
    return null;
  }
  return { left, right };
}

/**
 * The marker's tooltip. Each spelling is quoted, because surrounding whitespace
 * is one of the two ways they can differ and unquoted it cannot be seen.
 */
export function spellingLabel(spelled: Spelling): string {
  return (
    `Spelled "${spelled.left}" on the left and "${spelled.right}" on the right: ` +
    "matched ignoring case and surrounding whitespace"
  );
}
