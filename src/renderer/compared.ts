/**
 * What a cell's `captain_grid.compare` output shows in the notebook renderer.
 * It shows a line that names both sides, and an **Open comparison** button.
 * The button asks the host to open the comparison again, from the frames that
 * the kernel holds and from the files of the file sides. When the host says
 * that the kernel no longer holds a frame, the line from the host replaces
 * the button. Outside VS Code nothing can ask the host, so there is no button.
 *
 * The output is text that a notebook file carried. This module reads it only
 * for the names that it shows, as text. The host checks it before it acts.
 */
import { COMPARE_OUTPUT } from "../view/messages.ts";
import { sideName } from "../output-types.ts";
import type { Side } from "../stale.ts";

/** What the output shows: its line, and the button or the line in its place. */
export type ComparedCard = { line: string; button?: string; gone?: string };

/** The card of `output`. `asks`: the host can be asked. `gone`: the host said that the frames are gone. */
export function comparedCard(
  output: unknown,
  state: { asks: boolean; gone?: string },
): ComparedCard {
  const sides = (output ?? {}) as Partial<Record<Side, unknown>>;
  const line = COMPARE_OUTPUT.line(sideName(sides.left, "left"), sideName(sides.right, "right"));
  if (state.gone !== undefined) {
    return { line, gone: state.gone };
  }
  return state.asks ? { line, button: COMPARE_OUTPUT.open } : { line };
}
