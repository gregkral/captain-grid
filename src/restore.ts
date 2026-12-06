/**
 * What a tab holds back for a window reload, and what it comes back as
 * (ADR-0063).
 *
 * A webview's page is gone when the window reloads, but VS Code keeps what
 * the page last gave `setState` and hands it to the extension to open the tab
 * again. A tab on files gives the record of them; a tab still choosing its
 * files gives that it is one; a [[snapshot]]'s tab, or a comparison of a
 * version git held, gives nothing, since the session or the temp copy it
 * reads ends with the window. Such a pair has its sides named (`names`).
 * No pair of files has them. `swappable` reads them by the same rule.
 *
 * An [[orphaned tab]]'s Reopen opens the same record by a link (ADR-0081).
 * A comparison of a version git held reopens too: the link names the file
 * and the ref, and the new host reads the version again (`reopenedComparison`).
 *
 * The viewer and the comparison draw their record here, so the two come back
 * by one rule.
 */
import type { ComparisonPaths, LinkedPair } from "./engine/comparison.ts";
import type { ToView } from "./view/messages.ts";

/** What a reloaded tab is opened on, or an orphaned tab is reopened on. */
export type Kept =
  | { kind: "viewer"; path: string }
  | { kind: "newViewer" }
  | { kind: "comparison"; left: string; right: string; refs?: LinkedPair["refs"] }
  | { kind: "newComparison" };

/**
 * What a tab tells its page: `kept`, to hold back for a window reload, and
 * `reopens`, what its Reopen opens by a link under `base` should it be an
 * [[orphaned tab]] (ADR-0081). The comparison and the viewer alike.
 */
export function keepMessage(kept: Kept | null, base: string, reopens: Kept | null = kept): ToView {
  return { type: "keep", kept, reopens, base };
}

/**
 * What a viewer tab holds back: its file, or that it is still choosing one
 * (`path` empty). Nothing for a snapshot's, which is `named` by where it
 * was taken.
 */
export function keptViewer(path: string, named: boolean): Kept | null {
  if (named) {
    return null;
  }
  return path === "" ? { kind: "newViewer" } : { kind: "viewer", path };
}

/**
 * What a comparison tab holds back: its two files, or that it is still
 * choosing them. Nothing for a pair whose sides are named, or that has a side
 * with nothing in it.
 */
export function keptComparison(paths: ComparisonPaths): Kept | null {
  const { left, right } = paths;
  if (paths.names !== undefined) {
    return null;
  }
  if (left === null && right === null) {
    return { kind: "newComparison" };
  }
  return left === null || right === null ? null : { kind: "comparison", left, right };
}

/**
 * What an [[orphaned tab]]'s Reopen opens a comparison on (ADR-0081): what a
 * reload opens it on, or a pair with a side at a git version by its files and
 * refs (`linked`). Nothing for a snapshot's pair, which ends with its session.
 */
export function reopenedComparison(paths: ComparisonPaths): Kept | null {
  return paths.linked ? { kind: "comparison", ...paths.linked } : keptComparison(paths);
}

/**
 * What VS Code handed back for a reloaded tab, read as a record, or nothing
 * to open: no record, or one an older build wrote in another shape.
 */
export function kept(state: unknown): Kept | undefined {
  if (typeof state !== "object" || state === null) {
    return undefined;
  }
  const held = state as Record<string, unknown>;
  const path = (key: string) => typeof held[key] === "string" && held[key] !== "";
  switch (held.kind) {
    case "viewer":
      return path("path") ? { kind: "viewer", path: held.path as string } : undefined;
    case "comparison":
      return path("left") && path("right")
        ? { kind: "comparison", left: held.left as string, right: held.right as string }
        : undefined;
    case "newViewer":
    case "newComparison":
      return { kind: held.kind };
    default:
      return undefined;
  }
}
