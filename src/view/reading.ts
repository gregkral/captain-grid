/**
 * What the one control says about the two files it would read again.
 *
 * Every comparison is read as it opens, whatever its size — the user asked for
 * these two files and the answer is the comparison, not a second question about
 * whether they meant it (ADR-0024). So the control has one job: read these two
 * files again, and say when there is a reason to.
 *
 * It is lit rather than merely available whenever a file has moved, because a
 * [[stale comparison]] shown without saying so is worse than either
 * alternative: the user acts on a verdict about a file that no longer exists.
 * A comparison that is of what is on disk still carries the control, unlit — a
 * re-read is always the user's to ask for.
 *
 * The side that moved is named twice: in a tag short enough to sit on the
 * control itself, so the announcement is part of what the user would press and
 * never pushes the bar onto a second row, and in a sentence the tag carries for
 * whoever hovers or reads it aloud.
 *
 * A comparison of two [[snapshot]]s reads them again by taking them
 * again, in the session each was taken in; once either session ends the
 * control stays where it was, turned off and tagged with why (ADR-0024), as a
 * snapshot's viewer's is. A comparison of two frames that a cell compared
 * (`captain_grid.compare`) has its control off from the start, because only
 * the cell, run again, takes them again. A frame that a cell compared with a
 * file keeps the control on. The control reads the file again, and its note
 * says that the frame side needs the cell run again (ADR-0085).
 *
 * Separated from the DOM because the words are the whole of what this puts on
 * screen and the wording is what a test can hold to.
 */
import type { Side } from "../stale.ts";
import { COMPARE_OUTPUT } from "./messages.ts";

/** The state of the two files, as the host reports it to the view. */
export type Reading = {
  /** The sides that have moved on disk since the pair was read. */
  changed: Side[];
  /**
   * Snapshots that cannot be taken again, for good, and why. `session`: a
   * session that they were taken in has ended. `cell`: they are frames that a
   * cell compared (`captain_grid.compare`), and only the cell takes them again.
   */
  ended: false | "session" | "cell";
  /**
   * The side that is a frame a cell compared, where the other side is a file.
   * Refresh reads only the file again.
   */
  frame?: Side;
};

/**
 * The control as it is drawn: a word, the sentence its hover card says, the
 * tag on it naming the side that moved, the sentence the tag stands for,
 * whether it is lit, and whether it is off.
 */
export type Control = {
  label: string;
  says: string;
  tag: string;
  note: string;
  lit: boolean;
  off: boolean;
};

/**
 * What to put on the control and the tag on it.
 *
 * The word on it never changes — one control, one job — so what a file moving
 * changes is the light and the tag on it, and never what the user is about to
 * press.
 */
export function control(state: Reading): Control {
  if (state.ended) {
    return { label: "Refresh", says: SAYS, ...ENDED[state.ended] };
  }
  const moved = state.changed.length > 0;
  const notes = [
    ...(moved ? [changedNote(state.changed)] : []),
    ...(state.frame ? [COMPARE_OUTPUT.refresh.frameAndFile(state.frame)] : []),
  ];
  return {
    label: "Refresh",
    says: state.frame ? saysFile(state.frame) : SAYS,
    tag: moved ? changedTag(state.changed) : "",
    note: notes.join(" "),
    lit: moved,
    off: false,
  };
}

/** What the control's hover card says it does. */
const SAYS = "Reads both files again.";

/** What the hover card says where the `frame` side is a frame a cell compared: only the file is read again. */
function saysFile(frame: Side): string {
  return `Reads the ${frame === "left" ? "right" : "left"} file again.`;
}

/** What snapshots that cannot be taken again put on the control, by why they cannot. */
const ENDED = {
  session: {
    tag: "Session ended",
    note: "A session these snapshots were taken in has ended (a debug session, or a kernel restarted or shut down), so they cannot be taken again.",
    lit: false,
    off: true,
  },
  cell: { ...COMPARE_OUTPUT.refresh.frames, lit: false, off: true },
};

/** Which side moved, in the few words the control has room for. */
function changedTag(changed: Side[]): string {
  if (changed.length > 1) {
    return "Both changed";
  }
  return changed[0] === "left" ? "Left changed" : "Right changed";
}

/** Which side moved, as the sentence the tag stands for. */
function changedNote(changed: Side[]): string {
  if (changed.length > 1) {
    return "Both files have changed on disk.";
  }
  return `The ${changed[0]} file has changed on disk.`;
}
