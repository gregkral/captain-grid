/**
 * The [[recent path]]s of a workspace: the files read in a [[viewer]] or on a
 * comparison side, which a path field offers under it (ADR-0083).
 *
 * Kept in `workspaceState`, not `globalState`: a path shows as a [[pane]]
 * shows it, from the workspace folder, so another project's paths are noise.
 * The ten newest are kept, newest first, and a path read again moves to the
 * top. Nothing here checks the disk: a gone file stays, since an export that
 * is written again comes back at the same path. `offered` hides it.
 *
 * Nothing here imports `vscode`: the store is handed in, as the chosen-sheets
 * store is (`sheets.ts`), so what is kept is testable against a map.
 */
import type { RecentPath } from "./view/messages.ts";

/** How many paths a workspace keeps. */
export const KEPT = 10;

/** Where the list is kept in the store. */
const KEY = "captainGrid.recentPaths";

/** Where the recent paths are kept: VS Code's memento, or a map in a test. */
export type RecentStore = {
  get(key: string): unknown;
  update(key: string, value: unknown): void;
};

export class RecentPaths {
  #store: RecentStore;

  constructor(store: RecentStore) {
    this.#store = store;
  }

  /** The paths kept, newest first. Stored data that is not a list of paths is read as no list. */
  list(): string[] {
    const held = this.#store.get(KEY);
    if (!Array.isArray(held)) {
      return [];
    }
    const paths = held.filter((one): one is string => typeof one === "string" && one !== "");
    return [...new Set(paths)].slice(0, KEPT);
  }

  /** A file at `path` was read: it goes to the top, and the oldest past ten goes. */
  record(path: string): void {
    this.#keep([path, ...this.list().filter((one) => one !== path)]);
  }

  /** The user removed `path` from the list. */
  remove(path: string): void {
    this.#keep(this.list().filter((one) => one !== path));
  }

  #keep(paths: string[]): void {
    this.#store.update(KEY, paths.slice(0, KEPT));
  }
}

/**
 * What a path field is offered from `paths`, newest first: each path in full
 * and as the pane shows it (`shown`). Not `current`, the file the field shows
 * now, and not a path whose file is gone (`isFile`).
 */
export function offered(
  paths: readonly string[],
  current: string | undefined,
  isFile: (path: string) => boolean,
  shown: (path: string) => string,
): RecentPath[] {
  return paths
    .filter((path) => path !== current && isFile(path))
    .map((path) => ({ path, shown: shown(path) }));
}
