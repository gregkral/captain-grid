/**
 * The list of [[recent path]]s under a path field, and what each key does in
 * the field while the list is there (ADR-0083).
 *
 * The field stays free text. Nothing is highlighted until ↓ or ↑, so Enter on
 * a typed path reads that path. The highlight stops at the first and last
 * entries and never changes what the field says. With the list open, the
 * first Esc closes it and does nothing else; with it closed, Esc puts back
 * the path in force, as before. Tab picks nothing. Typing clears the
 * highlight and narrows the list to the paths that hold the typed text: a
 * plain substring with no case match, on the path as shown, as the filter
 * looks for a search term (`matches.ts`). With no match the list closes.
 * Shift+Delete removes the highlighted entry; Delete and Backspace stay the
 * field's own, so they only edit its text.
 *
 * The viewer and each comparison side use this one module, so the keys do
 * the same in both (the parity rule). No DOM, as `history.ts` is not.
 */
import { matched, pattern, type Part } from "./matches.ts";
import type { RecentPath } from "./messages.ts";
import { pathParts } from "./viewer.ts";

export type RecentList = {
  /** Every path the host offered, newest first. */
  readonly offered: readonly RecentPath[];
  /** What the user typed since the list was offered, which narrows it. */
  readonly typed: string;
  /** The paths offered that hold the typed text: the entries drawn. */
  readonly paths: readonly RecentPath[];
  /** Whether the list is drawn under the field. */
  readonly open: boolean;
  /** Which entry is highlighted, or nothing. */
  readonly lit: number | undefined;
};

/** What a key in the field comes to. */
export type RecentDoes =
  /** Read what the field says, as before. */
  | { kind: "typed" }
  /** Read this path, an entry picked. */
  | { kind: "pick"; path: string }
  /** The list closed, and nothing else. */
  | { kind: "closed" }
  /** The highlight moved. */
  | { kind: "moved" }
  /** The highlighted entry was removed: the host forgets this path. */
  | { kind: "forget"; path: string }
  /** Put back the path in force and leave the field, as Esc did before. */
  | { kind: "restore" }
  /** Nothing of the list's: the key is the field's own. */
  | { kind: "none" };

export const NO_RECENT: RecentList = recentOffered([]);

/** The list as the host sent `paths`: open only when there is a path to offer. */
export function recentOffered(paths: readonly RecentPath[]): RecentList {
  return { offered: paths, typed: "", paths, open: paths.length > 0, lit: undefined };
}

/**
 * The list as the host sent `paths` to a field that had `list`: narrowed by
 * what the user typed while the ask was out, so the list matches the field.
 */
export function recentAnswered(list: RecentList, paths: readonly RecentPath[]): RecentList {
  return recentNarrowed(recentOffered(paths), list.typed);
}

/** The list closed: the field lost the focus, or a read is in progress. */
export function recentClosed(list: RecentList): RecentList {
  return { ...list, open: false, lit: undefined };
}

/**
 * The list once the user has typed `typed`: only the paths offered that hold
 * it, open while there is one, and the highlight gone, so Enter reads the text.
 */
export function recentNarrowed(list: RecentList, typed: string): RecentList {
  const looked = pattern(typed);
  const paths = list.offered.filter((entry) => entry.shown.search(looked) !== -1);
  return { ...list, typed, paths, open: paths.length > 0, lit: undefined };
}

/**
 * An entry's name and folder, each cut into what `typed` matched and what it
 * did not. A match that runs over the last `/` is marked on both sides of it.
 */
export function recentMarked(entry: RecentPath, typed: string): { name: Part[]; folder: Part[] } {
  const looking = { everywhere: typed === "" ? [] : [pattern(typed)], within: new Map() };
  const parts = matched(looking, "", { text: entry.shown, missing: false });
  const { folder } = pathParts(entry.shown);
  const name: Part[] = [];
  const before: Part[] = [];
  let at = 0;
  for (const part of parts) {
    const cut = Math.min(Math.max(folder.length - at, 0), part.text.length);
    if (cut > 0) {
      before.push({ text: part.text.slice(0, cut), hit: part.hit });
    }
    if (cut < part.text.length) {
      name.push({ text: part.text.slice(cut), hit: part.hit });
    }
    at += part.text.length;
  }
  return { name, folder: before };
}

/**
 * The list with the entry `at` removed. A highlight on it goes to the next
 * entry, or to the one before at the end; a highlight on another entry stays
 * on that entry. The list closes when no entry is left. The path goes from
 * the paths offered too, so more typing does not bring it back.
 */
export function recentRemoved(list: RecentList, at: number): RecentList {
  const gone = list.paths[at];
  const offered = list.offered.filter((entry) => entry !== gone);
  const paths = list.paths.filter((_, one) => one !== at);
  if (paths.length === 0) {
    return { ...list, offered, paths, open: false, lit: undefined };
  }
  const { lit } = list;
  const moved =
    lit === undefined || lit < at ? lit : lit === at ? Math.min(at, paths.length - 1) : lit - 1;
  return { ...list, offered, paths, lit: moved };
}

/**
 * The list after `key` in the field, and what the key comes to. Shift+Delete
 * is named `"Shift+Delete"`; no other key with a modifier is sent here.
 */
export function recentKeyed(list: RecentList, key: string): { list: RecentList; does: RecentDoes } {
  const last = list.paths.length - 1;
  if (key === "Shift+Delete") {
    const lit = list.open && list.lit !== undefined ? list.lit : undefined;
    const entry = lit === undefined ? undefined : list.paths[lit];
    return lit !== undefined && entry
      ? { list: recentRemoved(list, lit), does: { kind: "forget", path: entry.path } }
      : { list, does: { kind: "none" } };
  }
  if (key === "Enter") {
    const lit = list.open && list.lit !== undefined ? list.paths[list.lit] : undefined;
    return {
      list: recentClosed(list),
      does: lit ? { kind: "pick", path: lit.path } : { kind: "typed" },
    };
  }
  if (key === "Escape") {
    return list.open
      ? { list: recentClosed(list), does: { kind: "closed" } }
      : { list, does: { kind: "restore" } };
  }
  if (!list.open || (key !== "ArrowDown" && key !== "ArrowUp")) {
    return { list, does: { kind: "none" } };
  }
  const lit =
    key === "ArrowDown"
      ? Math.min((list.lit ?? -1) + 1, last)
      : Math.max((list.lit ?? last + 1) - 1, 0);
  return { list: { ...list, lit }, does: { kind: "moved" } };
}
