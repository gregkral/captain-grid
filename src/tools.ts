/**
 * Copilot's language-model tools (ADR-0066): `view`, `compare` and
 * `compare_changes`, which open a Captain Grid tab for an agent in Copilot
 * agent mode and give it back the tab's reply (`reply.ts`).
 *
 * A tool takes the same tab as the `captain-grid` command (`captain-grid.ts`)
 * and the link (`links.ts`), and gets the same version 1 reply. It calls the
 * extension's core directly, with no link and no reply file. A relative path
 * is relative to the first workspace folder, because Copilot works in that
 * folder. The input comes from a model, which can break the manifest's schema,
 * so this checks each field.
 *
 * Nothing here imports `vscode`, so that `node --test` can test all of it.
 * `extension.ts` registers the tools and opens what this names.
 */
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { versionName } from "./changes.ts";
import { isRef, type Call } from "./links.ts";
import { type Cancellation, Stop } from "./engine/supervise.ts";
import { CHECK_WAIT, WAIT, checkTimeout, readingReply, type Reply } from "./reply.ts";
import { SIDES } from "./stale.ts";

/** The tools, by the names the manifest gives them under `languageModelTools`. */
export const TOOLS = ["view", "compare", "compare_changes"] as const;

export type Tool = (typeof TOOLS)[number];

/** A tool's name in the manifest: Captain Grid's own, so that it does not take another tool's name. */
export function toolName(tool: Tool): string {
  return `captain-grid_${tool}`;
}

/**
 * The call a tool's `input` makes: the tab it asks for, and whether it is a
 * [[check]] (`tab` is false); or the sentence saying why it asks for nothing.
 */
export function readToolInput(
  tool: Tool,
  input: unknown,
  folder: string | undefined,
): Call | { wrong: string } {
  if (typeof input !== "object" || input === null) {
    return { wrong: "The input is not an object." };
  }
  const fields = input as Record<string, unknown>;
  const path = (name: string): string | { wrong: string } => {
    const value = fields[name];
    if (typeof value !== "string" || value === "") {
      return { wrong: `There is no ${name}: give the path of a file.` };
    }
    if (isAbsolute(value)) {
      return value;
    }
    return folder === undefined
      ? {
          wrong:
            `${name} is ${value}, a relative path, and no workspace folder is open ` +
            "for it to be relative to. Give an absolute path.",
        }
      : resolve(folder, value);
  };
  const { key, sheet, ref, tab } = fields;
  if (tab !== undefined && typeof tab !== "boolean") {
    return { wrong: "tab is not true or false." };
  }
  const check = tab === false;
  if (
    key !== undefined &&
    (!Array.isArray(key) || !key.every((column) => typeof column === "string" && column !== ""))
  ) {
    return { wrong: "key is not a list of column names." };
  }
  if (sheet !== undefined && (typeof sheet !== "string" || sheet === "")) {
    return { wrong: "sheet is not the name of a sheet." };
  }
  if (tool === "view" && key !== undefined) {
    return { wrong: "view takes no key; only a comparison has one." };
  }
  if (tool !== "compare_changes" && ref !== undefined) {
    return { wrong: `${tool} takes no ref; only compare_changes reads a git version.` };
  }
  const options = {
    ...(key !== undefined && key.length > 0 ? { key: key as string[] } : {}),
    ...(sheet === undefined ? {} : { sheet }),
  };
  switch (tool) {
    case "view": {
      const view = path("path");
      return typeof view === "string" ? { asked: { view, ...options }, check } : view;
    }
    case "compare": {
      const left = path("left");
      if (typeof left !== "string") {
        return left;
      }
      const right = path("right");
      return typeof right === "string"
        ? { asked: { compare: { left, right }, ...options }, check }
        : right;
    }
    case "compare_changes": {
      const changed = path("path");
      if (typeof changed !== "string") {
        return changed;
      }
      if (ref !== undefined && (typeof ref !== "string" || !isRef(ref))) {
        return { wrong: `ref ${String(ref)} is not a git ref.` };
      }
      return {
        asked: {
          compare: { left: changed, right: changed },
          refs: { left: ref ?? "HEAD" },
          ...options,
        },
        check,
      };
    }
  }
}

/**
 * The question Copilot asks before a tool makes the call to `asked`, and what
 * it shows while the tool runs (`invocation`), each naming its files:
 * relative to the workspace `folder` where they are in it, and a git side as
 * source control names it, `out.csv (HEAD)`. For a [[check]] (`check`), both
 * say that no tab opens.
 */
export function confirmation(
  { asked, check }: Call,
  folder: string | undefined,
): { title: string; message: string; invocation: string } {
  const shown = (path: string, ref?: string) => {
    const inside = folder === undefined ? undefined : relative(folder, path);
    const named =
      inside === undefined || inside.startsWith("..") || isAbsolute(inside) ? path : inside;
    if (ref === undefined) {
      return named;
    }
    const where = dirname(named);
    return where === "." ? versionName(named, ref) : join(where, versionName(named, ref));
  };
  // For each kind: the words of a tab, and the words of a check before "with Captain Grid".
  const words = (() => {
    if ("view" in asked) {
      const file = shown(asked.view);
      return {
        title: "Open in Captain Grid",
        ask: `Open ${file} in a Captain Grid viewer?`,
        doing: `Opening ${file} in Captain Grid`,
        read: `Read ${file}`,
        reading: `Reading ${file}`,
      };
    }
    const [left, right] = SIDES.map((side) => shown(asked.compare[side], asked.refs?.[side]));
    const pair = `${left} with ${right}`;
    return {
      title: "Compare in Captain Grid",
      ask: `Compare ${pair} in Captain Grid?`,
      doing: `Comparing ${pair} in Captain Grid`,
      read: `Compare ${pair}`,
      reading: `Comparing ${pair}`,
    };
  })();
  return check
    ? {
        title: "Check in Captain Grid",
        message: `${words.read} with Captain Grid? No tab opens.`,
        invocation: `${words.reading} with Captain Grid, no tab`,
      }
    : { title: words.title, message: words.ask, invocation: words.doing };
}

/**
 * `reply`, if it comes within `wait`; else a "reading" reply with the `link`
 * that opens the tab again, so that a large file does not block the chat. The
 * tab keeps reading.
 */
export async function withinWait(reply: Promise<Reply>, link: string, wait = WAIT): Promise<Reply> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Reply>((done) => {
    timer = setTimeout(() => done(readingReply(link)), wait);
  });
  try {
    return await Promise.race([reply, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The reply of a [[check]] that `run` starts, if it comes within `wait` (10
 * minutes); else the `timeout` failure, as the command gives. When the reply
 * is late, the cancellation that `run` got is stopped, so that the engine
 * stops its read and releases the files. A check never gets a "reading"
 * reply: it has no tab that keeps reading.
 */
export async function checkWithin(
  run: (cancellation: Cancellation) => Promise<Reply>,
  wait = CHECK_WAIT,
): Promise<Reply> {
  const stop = new Stop();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Reply>((done) => {
    timer = setTimeout(() => {
      stop.stop();
      done(checkTimeout());
    }, wait);
  });
  try {
    return await Promise.race([run(stop), late]);
  } finally {
    clearTimeout(timer);
  }
}
