/**
 * The filter the user builds by pressing the counts in the headers.
 *
 * A filter is a [[lens]]: it narrows what the user is shown and never re-pairs a
 * row, so it applies on the click, as a sort does (ADR-0013). Which rows it
 * keeps is the engine's — the view only ever holds a window — so what lives
 * here is the list itself: which counts are pressed. Several pressed counts show
 * the rows any of them counts, and each tier of a column's count is its own
 * filter (ADR-0004). The summary's counts by status are the [[status
 * switch]]'s instead (`switches.ts`).
 *
 * No DOM: `main.ts` turns a pressed count into a bordered one.
 */
import type { Column, Filtered, Summary } from "./messages.ts";
import { columnMarks } from "./summary.ts";

/** The filter after a press on `pressed`: added when it was not in force, released when it was. */
export function refiltered(filter: readonly Filtered[], pressed: Filtered): Filtered[] {
  return filtered(filter, pressed)
    ? filter.filter((wanted) => !filtered([wanted], pressed))
    : [...filter, pressed];
}

/** Whether the count `pressed` names is pressed. */
export function filtered(filter: readonly Filtered[], pressed: Filtered): boolean {
  return filter.some((wanted) => wanted.column === pressed.column && wanted.kind === pressed.kind);
}

/**
 * The filter a re-read keeps: the counts the new comparison still has.
 *
 * A filter survives a refresh as a sort does (ADR-0024), and a count that is no
 * longer on any header goes with it, because a pressed count nobody can see is
 * one nobody can release. Which counts a header has is `columnMarks`' to say,
 * so a column that has since been ignored lets go of its count too.
 */
export function keptFilter(
  filter: readonly Filtered[],
  summary: Summary,
  columns: readonly Pick<Column, "key" | "ignored">[],
): Filtered[] {
  return filter.filter((wanted) => {
    const column = columns.find((each) => each.key === wanted.column);
    return (
      column !== undefined && columnMarks(summary, column).some((mark) => mark.kind === wanted.kind)
    );
  });
}
