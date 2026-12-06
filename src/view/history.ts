/**
 * A [[viewer]] tab's recent filters, which ↑ and ↓ step through in the [[filter bar]].
 *
 * As a shell's history is: each filter run is held, the newest last, and a
 * filter run again moves to the newest rather than being held twice. A run is
 * held as it is asked, whatever the engine answers: one refused, or abandoned
 * with Esc, is the one most likely to want another go. ↑ steps
 * back to older runs and ↓ forward again; past the newest is what was in the
 * box when stepping began, so a half-typed filter is never lost to a look back.
 * A run already in the box — which it is, straight after running it — is passed
 * over, so the first ↑ always shows something new. Typing, or running, ends the
 * stepping, and the next ↑ starts again from the newest.
 *
 * The tab's own, and held as long as its filter is: a viewer starts fresh each
 * time (the viewer spec, story 61).
 *
 * No DOM, as `filtering.ts` is not.
 */

/** How many runs a tab holds. */
export const HELD = 50;

export type FilterHistory = {
  /** The filters run, oldest first. */
  readonly runs: readonly string[];
  /** Which run the box shows; `runs.length` when it shows what was typed. */
  readonly at: number;
  /** What was in the box when stepping began, which ↓ past the newest brings back. */
  readonly draft: string;
};

export const NO_HISTORY: FilterHistory = { runs: [], at: 0, draft: "" };

/** The history once `text` has been run: held as the newest, and the stepping over. */
export function afterRun(history: FilterHistory, text: string): FilterHistory {
  const run = text.trim();
  const runs = run === "" ? history.runs : [...history.runs.filter((one) => one !== run), run];
  const held = runs.slice(-HELD);
  return { runs: held, at: held.length, draft: "" };
}

/** The history once the user has typed: whatever was stepped to is now theirs. */
export function typed(history: FilterHistory): FilterHistory {
  return { ...history, at: history.runs.length, draft: "" };
}

/**
 * One step back (`-1`, ↑) or forward (`1`, ↓) from the box holding `box`: what
 * the box shows next, or nothing where there is nowhere to go.
 */
export function stepped(
  history: FilterHistory,
  box: string,
  step: -1 | 1,
): { history: FilterHistory; text: string } | undefined {
  const { runs } = history;
  const draft = history.at === runs.length ? box : history.draft;
  let at = history.at + step;
  // What the box already says is not a step.
  while (at >= 0 && at < runs.length && runs[at] === box.trim()) {
    at += step;
  }
  if (at < 0 || at > runs.length || (at === runs.length && history.at === runs.length)) {
    return undefined;
  }
  return {
    history: { runs, at, draft },
    text: at === runs.length ? draft : runs[at],
  };
}
