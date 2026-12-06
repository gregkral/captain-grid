/**
 * The last [[save as]] choice of each tab kind, kept for the workspace: the
 * format and the *What* choice, so that a second save is two clicks.
 *
 * Kept in `workspaceState`, as the recent paths are (`recent.ts`): a format
 * is a habit of one project's files. Nothing here imports `vscode`: the store
 * is handed in, so what is kept is testable against a map. Stored data that
 * is not a choice is read as no choice.
 */
import type { SaveFormat, SaveWhat } from "./engine/questions.ts";
import type { RecentStore } from "./recent.ts";

/** The kinds of tab that save, each with a memory of its own. */
export type SaveKind = "viewer" | "output" | "comparison";

/** The format and the *What* choice of a save. */
export type SaveChoice = { format: SaveFormat; what: SaveWhat };

/** Where the choices are kept in the store. */
const KEY = "captainGrid.saveChoices";

/** The stored record of all kinds, or an empty one. */
function record(store: RecentStore): Record<string, unknown> {
  const held: unknown = store.get(KEY);
  return typeof held === "object" && held !== null ? (held as Record<string, unknown>) : {};
}

export class SaveMemory {
  #store: RecentStore;

  constructor(store: RecentStore) {
    this.#store = store;
  }

  /** The last choice for `kind`, if one was kept. */
  last(kind: SaveKind): SaveChoice | undefined {
    const choice = record(this.#store)[kind] as Partial<SaveChoice> | null | undefined;
    return typeof choice?.format === "string" && typeof choice.what === "string"
      ? { format: choice.format, what: choice.what }
      : undefined;
  }

  /** The user saved with `choice` in a tab of `kind`. */
  keep(kind: SaveKind, choice: SaveChoice): void {
    this.#store.update(KEY, { ...record(this.#store), [kind]: choice });
  }
}
