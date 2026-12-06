/**
 * The way into a [[viewer]] that takes more than the one file right-clicked:
 * a selection of many. The palette's way in is a viewer with no file yet,
 * chosen in its tab (`swap.ts`).
 *
 * Every viewer is its own engine process, so a selection is not only a list of
 * tabs but a count of processes, and the count is what the user is asked about
 * when it is large. Which paths those are is read from the selection as
 * ADR-0027 reads one for a comparison: the tabular files in it, and nothing
 * else — a folder or a readme dragged into the highlight was not a request.
 *
 * Pure over what VS Code does, like `selection.ts`: `extension.ts` hands in the
 * question box and the opener, neither of which is a decision.
 */
import { tabular } from "./selection.ts";

/** How many viewers open without asking; one more than this asks first. */
const OPEN_WITHOUT_ASKING = 5;

/** What opening a selection needs from the window: a yes-or-no question, and the tabs. */
export interface Opening {
  confirm(question: string): Promise<boolean>;
  open(paths: readonly string[]): Promise<void>;
}

/**
 * Open a viewer on each tabular file in the selection, asking first above
 * `OPEN_WITHOUT_ASKING`.
 *
 * Repeats collapse, since a file highlighted twice is one tab. Declining opens
 * none rather than the first five: a user who selected forty by mistake meant
 * none of them, and five picked by position would be a guess.
 */
export async function viewSelection(paths: readonly string[], opening: Opening): Promise<void> {
  const files = [...new Set(paths)].filter(tabular);
  if (files.length === 0) {
    return;
  }
  if (
    files.length > OPEN_WITHOUT_ASKING &&
    !(await opening.confirm(`Open ${files.length} viewers?`))
  ) {
    return;
  }
  return opening.open(files);
}
