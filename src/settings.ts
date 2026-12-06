/**
 * The [[rule]]s and [[epsilon]] as the user's settings hold them.
 *
 * They were staged in the tab beside the roles, but unlike a role they say
 * nothing about the columns of one pair: whether capitalization matters is how
 * a user compares, not a fact about two files. So they are VS Code settings,
 * read as a comparison opens and whenever they change, and they win over
 * whatever a pair remembered.
 *
 * No `vscode` here: what is read is handed in, so a test can hold it.
 */
import type { Profile, Unowned } from "./engine/comparison.ts";
import { EXCEL_FIRST_ROW, FIRST_ROWS, type FirstRow } from "./view/profile.ts";

/** What the settings decide about a comparison. */
export type Comparing = Pick<Profile, "rules" | "epsilon">;

/**
 * Each setting under `captainGrid.`, the engine's name for what it sets, and what
 * the tab calls it.
 *
 * The defaults are `profile.py`'s, which is what the manifest declares too.
 */
export const SETTINGS = {
  rules: [
    {
      name: "unimportant.surroundingSpaces",
      rule: "whitespace",
      fallback: true,
      said: "surrounding spaces",
    },
    {
      name: "unimportant.emptyAgainstMissing",
      rule: "blank_kinds",
      fallback: true,
      said: "empty against missing",
    },
    {
      name: "unimportant.dateFormat",
      rule: "date_format",
      fallback: true,
      said: "date format",
    },
    {
      name: "unimportant.capitalization",
      rule: "case_only",
      fallback: false,
      said: "capitalization",
    },
  ],
  epsilon: "numberTolerance",
} as const;

/**
 * Each setting that has a new name, old name to new. "Epsilon" is a word many
 * users do not know, so the settings show "Number Tolerance". STE uses American
 * spelling, so the settings show "Capitalization", not "Capitalisation".
 *
 * The old name stays in the manifest, marked as deprecated, because VS Code
 * then hides it unless it is set, and lets the extension remove it (`moves`).
 */
export const RENAMED = {
  epsilon: SETTINGS.epsilon,
  "unimportant.capitalisation": "unimportant.capitalization",
} as const;

/** Where a setting is set, as `WorkspaceConfiguration.inspect` says it. */
type Scoped = { globalValue?: unknown; workspaceValue?: unknown };

/**
 * A value to move from an old name to a new one in one scope. Without
 * `value`, the new name is already set there, so that value stays and the old
 * one is only removed.
 */
export type Move = {
  from: string;
  to: string;
  scope: "global" | "workspace";
  value?: unknown;
};

/** Whether a setting is set in any scope the user writes. */
const isSet = (held: Scoped | undefined): boolean =>
  held?.globalValue !== undefined || held?.workspaceValue !== undefined;

/**
 * A `get` that reads a renamed setting under its old name while only the old
 * name is set: before the move ends, or when the move fails. The new name
 * always has a value, its default, so `get` alone cannot see this.
 */
export function readingOldNames(
  get: (name: string) => unknown,
  inspect: (name: string) => Scoped | undefined,
): (name: string) => unknown {
  const oldName = new Map<string, string>(Object.entries(RENAMED).map(([from, to]) => [to, from]));
  return (name) => {
    const from = oldName.get(name);
    return from !== undefined && !isSet(inspect(name)) && isSet(inspect(from))
      ? get(from)
      : get(name);
  };
}

/**
 * What to move so that a user who set a renamed setting keeps their value.
 * A value set under the new name wins: it is the newer decision.
 */
export function moves(inspect: (name: string) => Scoped | undefined): Move[] {
  const found: Move[] = [];
  for (const [from, to] of Object.entries(RENAMED)) {
    const old = inspect(from);
    const now = inspect(to);
    for (const scope of ["global", "workspace"] as const) {
      const value = old?.[`${scope}Value`];
      if (value === undefined) {
        continue;
      }
      found.push(
        now?.[`${scope}Value`] === undefined ? { from, to, scope, value } : { from, to, scope },
      );
    }
  }
  return found;
}

/** `profile.py`'s `DEFAULT_EPSILON`: the tolerance a comparison nobody has configured carries. */
const DEFAULT_EPSILON = 0.00001;

/**
 * What the settings say, each value checked rather than trusted.
 *
 * `settings.json` is the user's to edit by hand, so a value that is not one is
 * the default rather than a comparison the engine refuses to open.
 */
export function comparing(get: (name: string) => unknown): Comparing {
  const rules: Record<string, boolean> = {};
  for (const { name, rule, fallback } of SETTINGS.rules) {
    const held = get(name);
    rules[rule] = typeof held === "boolean" ? held : fallback;
  }
  const epsilon = get(SETTINGS.epsilon);
  return {
    rules,
    epsilon:
      typeof epsilon === "number" && Number.isFinite(epsilon) && epsilon >= 0
        ? epsilon
        : DEFAULT_EPSILON,
  };
}

/**
 * The setting that reads a workbook's numbers to every digit (ADR-0045).
 *
 * Unlike the rules it is about reading a file, not comparing two, so it is not
 * part of a profile: it is named to each engine as it starts, which is when a
 * file is read, and a tab already open keeps the reading it has.
 */
export const EXACT_NUMBERS_SETTING = "exactWorkbookNumbers";

/** The environment variable the engine reads it from (`reader.py`'s `EXACT_NUMBERS`). */
const EXACT_NUMBERS_VARIABLE = "CAPTAIN_GRID_EXACT_WORKBOOK_NUMBERS";

/**
 * What the reading settings add to an engine's environment. Off, the default,
 * is said as plainly as on, so that the variable left in the shell VS Code was
 * started from cannot turn it on behind the setting.
 */
export function reading(get: (name: string) => unknown): Record<string, string> {
  return {
    [EXACT_NUMBERS_VARIABLE]: get(EXACT_NUMBERS_SETTING) === true ? "1" : "0",
  };
}

/**
 * The setting that draws each row's number in a column at the grid's left
 * edge. It is about how a grid is drawn, not what is read or compared, so it
 * goes to every grid Captain Grid draws — viewer, comparison and output viewer —
 * and reaches the ones already open as it changes.
 */
export const ROW_NUMBERS_SETTING = "rowNumbers";

/** Whether the grids number their rows: on unless the user has turned it off. */
export function rowNumbers(get: (name: string) => unknown): boolean {
  return get(ROW_NUMBERS_SETTING) !== false;
}

/**
 * The setting that says which number a file's first row has (ADR-0065). It is
 * about how a grid is drawn, as `rowNumbers` is, so it goes where that goes.
 */
export const FIRST_ROW_SETTING = "firstRowNumber";

/** The number of a file's first row: what the setting says, where it is -1, 0 or 1, else 1, as Excel counts. */
export function firstRow(get: (name: string) => unknown): FirstRow {
  const set = get(FIRST_ROW_SETTING);
  return FIRST_ROWS.find((first) => first === set) ?? EXCEL_FIRST_ROW;
}

/**
 * A pair's profile as it opens: what it remembered or carried, with the
 * settings' rules and epsilon over it. A pair nobody configured is the settings
 * alone, which says nothing about whose the key is, so the engine still
 * proposes one.
 */
export function underSettings<Kept extends Unowned>(
  kept: Kept | undefined,
  settings: Comparing,
): Kept | Comparing {
  return kept ? { ...kept, ...settings } : settings;
}

/**
 * Whether a comparison is already under these settings: every rule they set
 * the same way, and the same epsilon. A rule the settings do not name is the
 * engine's business, not a change.
 */
export function sameSettings(under: Comparing, settings: Comparing): boolean {
  return (
    under.epsilon === settings.epsilon &&
    Object.entries(settings.rules).every(([rule, on]) => under.rules[rule] === on)
  );
}
