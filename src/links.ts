/**
 * A `vscode://` link to Captain Grid, read as the tab it asks for.
 *
 * The palette's *Compare Two Files* asked for each side through an open dialog,
 * which is the right question for a person and the slow one for a script: the
 * UI tests drove two dialogs by keystroke, with a pause after each. A link
 * names both files up front —
 * `vscode://<publisher>.captain-grid/compare?left=/abs/a.xlsx&right=/abs/b.xlsx`,
 * or `/view?file=/abs/a.csv` — and `code --open-url` hands it to the window
 * last used (ADR-0046). The left file is the left [[pane]] (ADR-0007); a
 * `/view` link opens a [[viewer]].
 *
 * Paths must be absolute: the link comes from outside the window and carries
 * no working directory for a relative one to mean anything against. This is
 * pure so that the reading is testable; `extension.ts` opens what it names.
 * `linkTo` (`link-to.ts`) writes the link a reply gives back, and
 * `scripts/ui/link.mjs` writes the links the Makefile's `ui-*` targets open.
 *
 * A link can also carry a `reply` id, for an agent that wants the tab's
 * summary back (ADR-0066): `reply.ts` writes it to a file of that name. Only a
 * UUID is taken, so a link from a web page can never name where that goes.
 *
 * An agent can also name the key columns of a comparison (`key`, once per
 * column) and the sheet of a workbook (`sheet`, both sides of a comparison).
 * The tab opens with them, as a person's choice (ADR-0013); all else is
 * proposed as for a person.
 *
 * A side of a comparison can be a path at a git version (`leftRef`,
 * `rightRef`), read as *Open Changes* reads one (ADR-0053), because an agent
 * often overwrites the file it would compare against.
 *
 * A link can also carry everything a person sets in a tab, so that a tab can
 * be opened again without loss (ADR-0081): a comparison's whole [[comparison
 * profile]] (`profile`, as JSON), and a viewer's [[source]] (`source`, as
 * JSON) and [[filter]] text (`filter`). The profile holds the key and each
 * side's sheet, so a link that carries one takes no `key` and no `sheet`;
 * nor does a viewer's source take a `sheet`.
 *
 * A link with `tab=false` and a `reply` id is a [[check]] (ADR-0066,
 * amendment *a check gets the reply and opens no tab*): the agent gets the
 * reply, and no tab opens. A check with no `reply` id is refused, because
 * nobody would get its reply, and a web page could make Captain Grid read
 * files where nobody sees it.
 *
 * Such a link from an [[orphaned tab]]'s Reopen also carries `reopen=1`, so
 * that the host closes the orphaned tab once the new one opens (ADR-0081). A
 * Reopen link that names nothing more opens a new empty tab, as the orphaned
 * tab was one.
 */
import { isAbsolute } from "node:path";
import type { Profile, Source } from "./engine/comparison.ts";
import { SETTINGS } from "./settings.ts";
import { SIDES, type Side } from "./stale.ts";
import { linkedProfile, linkedSource } from "./view/profile.ts";

/**
 * The tab a link opens: a comparison of two files, or a viewer on one, with
 * the key columns and the sheet an agent asked for, if it asked.
 */
export type Asked = ComparisonAsked | ViewerAsked;

/**
 * What a link can ask of a tab beyond its files: the key columns of a
 * comparison and the sheet, which an agent names, or a comparison's whole
 * profile, which a tab opened again carries (ADR-0081).
 */
export type AgentOptions = { key?: string[]; sheet?: string; profile?: Profile };

/**
 * A comparison of two files, with the key columns and the sheet an agent asked
 * for. A side with a ref in `refs` is that file as git holds it at that ref.
 */
export type ComparisonAsked = {
  compare: { left: string; right: string };
  refs?: Partial<Record<Side, string>>;
} & AgentOptions;

/**
 * A viewer on one file, with the sheet an agent asked for, or the whole
 * source and the filter text of a tab opened again (ADR-0081).
 */
export type ViewerAsked = { view: string; source?: Source; filter?: string } & Pick<
  AgentOptions,
  "sheet"
>;

/**
 * What an agent asks for, and whether it is a [[check]] (`check`), which gets
 * the reply and opens no tab. The command, Copilot's tools and a link each
 * read a call in this shape.
 */
export type Call = { asked: Asked; check: boolean };

/**
 * What a link asks for, with the id its reply goes to, or the sentence saying
 * why it asks for nothing. A Reopen link (`reopen`) can also ask for a new
 * empty tab (`choosing`).
 */
export type Link =
  | (Call & { reply?: string; reopen?: true })
  | { choosing: "compare" | "view"; reopen: true }
  | { refused: string };

/** A UUID, in either case: the only reply id a link may carry. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A ref git reads as one ref and nothing more: not an option (a leading `-`,
 * which a link from a web page could use to make git write a file), and with
 * no `:` or space, which would name another file or another argument.
 */
const REF = /^[^-\s:][^\s:]*$/;

/** Whether `ref` is one a link can carry: a ref git reads as one ref and nothing more. */
export function isRef(ref: string): boolean {
  return REF.test(ref);
}

/** The link's path and query, as VS Code's `Uri` splits them. */
export function readLink(path: string, query: string): Link {
  const params = new URLSearchParams(query);
  const reply = params.get("reply");
  if (reply !== null && !UUID.test(reply)) {
    return { refused: `Captain Grid: the link's reply, ${reply}, is not a UUID.` };
  }
  const reopen = params.get("reopen");
  if (reopen !== null && reopen !== "1") {
    return { refused: `Captain Grid: the link's reopen, ${reopen}, is not 1.` };
  }
  const tab = params.get("tab");
  if (tab !== null && tab !== "false") {
    return { refused: `Captain Grid: the link's tab, ${tab}, is not false.` };
  }
  if (tab !== null && reply === null) {
    return {
      refused: "Captain Grid: the link opens no tab and has no reply id, so it does nothing.",
    };
  }
  if (tab !== null && reopen !== null) {
    return { refused: "Captain Grid: the link opens no tab, so it reopens none." };
  }
  if (reopen !== null && [...params.keys()].length === 1 && ROUTES.has(path)) {
    return { choosing: path === "/compare" ? "compare" : "view", reopen: true };
  }
  const asked = readAsked(path, params);
  if ("refused" in asked) {
    return asked;
  }
  return {
    asked,
    check: tab !== null,
    ...(reply === null ? {} : { reply }),
    ...(reopen === null ? {} : { reopen: true as const }),
  };
}

/** The engine's names of its [[rule]]s: those that a setting turns on or off (`settings.ts`). */
const RULES: ReadonlySet<string> = new Set(SETTINGS.rules.map(({ rule }) => rule));

/** The paths a link can have. */
const ROUTES = new Set(["/compare", "/view"]);

/** The tab a link's path and parameters ask for. */
function readAsked(path: string, params: URLSearchParams): Asked | { refused: string } {
  const absolutePath = (name: string): string | { refused: string } => {
    const value = params.get(name);
    if (!value) {
      return { refused: `Captain Grid: the link names no ${name} file.` };
    }
    if (!isAbsolute(value)) {
      return {
        refused: `Captain Grid: the link's ${name} file, ${value}, is not an absolute path.`,
      };
    }
    return value;
  };
  const key = params.getAll("key");
  const sheet = params.get("sheet");
  if (key.includes("") || sheet === "") {
    return { refused: `Captain Grid: the link's ${sheet === "" ? "sheet" : "key"} is empty.` };
  }
  const options = sheet === null ? {} : { sheet };
  const profile = jsonParam(params, "profile", linkedProfile);
  const source = jsonParam(params, "source", linkedSource);
  if (profile !== undefined && "refused" in profile) {
    return profile;
  }
  // As the engine's `profile.py` refuses a rule it does not have.
  const unknown = Object.keys(profile?.read.rules ?? {}).find((rule) => !RULES.has(rule));
  if (unknown !== undefined) {
    return {
      refused: `Captain Grid: the link's profile has the rule ${unknown}, which Captain Grid does not have.`,
    };
  }
  if (source !== undefined && "refused" in source) {
    return source;
  }
  const filter = params.get("filter");
  const refs: Partial<Record<Side, string>> = {};
  for (const side of SIDES) {
    const ref = params.get(`${side}Ref`);
    if (ref === null) {
      continue;
    }
    if (!isRef(ref)) {
      return { refused: `Captain Grid: the link's ${side}Ref, ${ref}, is not a git ref.` };
    }
    refs[side] = ref;
  }
  const versioned = Object.keys(refs).length > 0;
  switch (path) {
    case "/compare": {
      const left = absolutePath("left");
      if (typeof left !== "string") {
        return left;
      }
      const right = absolutePath("right");
      if (typeof right !== "string") {
        return right;
      }
      if (source !== undefined || filter !== null) {
        const what = source !== undefined ? "source" : "filter";
        return {
          refused: `Captain Grid: a /compare link takes no ${what}; only a viewer has one.`,
        };
      }
      if (profile !== undefined && (key.length > 0 || sheet !== null)) {
        const what = key.length > 0 ? "key" : "sheet";
        return {
          refused: `Captain Grid: the link's profile holds the ${what}, so the link takes no other.`,
        };
      }
      return {
        compare: { left, right },
        ...(versioned ? { refs } : {}),
        ...(key.length > 0 ? { key } : {}),
        ...options,
        ...(profile === undefined ? {} : { profile: profile.read }),
      };
    }
    case "/view": {
      if (key.length > 0) {
        return { refused: "Captain Grid: a /view link takes no key; only a comparison has one." };
      }
      if (versioned) {
        return { refused: "Captain Grid: a /view link takes no ref; it opens the file on disk." };
      }
      if (profile !== undefined) {
        return {
          refused: "Captain Grid: a /view link takes no profile; only a comparison has one.",
        };
      }
      if (source !== undefined && sheet !== null) {
        return {
          refused: "Captain Grid: the link's source holds the sheet, so the link takes no other.",
        };
      }
      const viewed = absolutePath("file");
      return typeof viewed === "string"
        ? {
            view: viewed,
            ...options,
            ...(source === undefined ? {} : { source: source.read }),
            ...(filter === null ? {} : { filter }),
          }
        : viewed;
    }
    default:
      return { refused: `Captain Grid: there is nothing at ${path}; try /compare or /view.` };
  }
}

/**
 * The parameter `name` read as JSON and checked by `check`: nothing where the
 * link does not carry it, and a sentence where it carries one that does not read.
 */
function jsonParam<T>(
  params: URLSearchParams,
  name: string,
  check: (value: unknown) => T | undefined,
): { read: T } | { refused: string } | undefined {
  const text = params.get(name);
  if (text === null) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { refused: `Captain Grid: the link's ${name} is not JSON.` };
  }
  const read = check(value);
  return read === undefined
    ? { refused: `Captain Grid: the link's ${name} is not one Captain Grid can read.` }
    : { read };
}
