/**
 * The two cell output types that Captain Grid's display hook writes and its
 * notebook renderer draws (ADR-0052, ADR-0085), and how a side of a compare
 * output is named.
 *
 * The host and the renderer both read this module. So it imports nothing
 * that needs Node or `vscode`.
 */
import { basename } from "./engine/comparison.ts";
import type { Side } from "./stale.ts";

/** The output type of a displayed frame: an [[output viewer]]. */
export const FRAME_MIME = "application/vnd.captain-grid.frame.v1+json";

/** The output type of a `captain_grid.compare` call: two sides, each a held frame or a file. */
export const COMPARE_MIME = "application/vnd.captain-grid.compare.v1+json";

/** A frame side of a compare output: the frame that the kernel holds, and the variable that is it. */
export type FrameSide = {
  /** The id that the kernel holds the frame under, as it holds the frame of an output. */
  frame: string;
  kind:
    | "polars.DataFrame"
    | "polars.Series"
    | "pandas.DataFrame"
    | "pandas.Series"
    | "polars.LazyFrame";
  /** The variable of the caller that is the frame, or nothing for an expression. */
  name: string | null;
};

/** A file side of a compare output: the absolute path that the kernel made. */
export type FileSide = { path: string };

/** One side of a compare output: a frame that the kernel holds, or a file. */
export type CompareSide = FrameSide | FileSide;

/** Whether `side` is a frame side. Anything else is a file side. */
export function isFrame(side: CompareSide): side is FrameSide {
  return "frame" in side;
}

/**
 * The name of a side of a compare output: its variable, its file name, or
 * the side (`left`, `right`). The renderer gives it the text of a notebook
 * file, which it has not checked, so it takes anything.
 */
export function sideName(side: unknown, which: Side): string {
  const { name, path } = (side ?? {}) as { name?: unknown; path?: unknown };
  if (typeof name === "string" && name) {
    return name;
  }
  if (typeof path === "string" && path) {
    return basename(path);
  }
  return which;
}
