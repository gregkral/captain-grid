/**
 * The reply an agent gets back for a tab it opened (ADR-0066): version 1 of a
 * contract that later versions only add fields to.
 *
 * A comparison's reply is its [[summary]] and its key; a viewer's is the
 * file's shape. Each is built from the tab's first result, or from the
 * [[engine error]] that took its place. The `captain-grid` command adds two
 * of its own: a "reading" reply when it stops waiting, and a failure when no
 * VS Code took the link or its arguments cannot be used. Each holds counts and column names,
 * never a cell value, so a user's data does not go into the agent's context.
 *
 * A link with a `reply` id gets its reply as a file of that name in a folder
 * Captain Grid owns, which the `captain-grid` command waits for. A reply is
 * read once, so one older than `REPLY_LIFETIME` is swept away.
 *
 * Nothing here imports `vscode`, as in `links.ts`, so that `node --test` can
 * test all of it. `extension.ts` opens the tab and calls this.
 */
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { ColumnDifferences, Described, KeyOrigin, Opened } from "./engine/comparison.ts";
import {
  CANCELLED,
  EngineError,
  SHEET_NOT_FOUND,
  UNREADABLE_FILE,
  type EngineFailureCode,
} from "./engine/errors.ts";
import type { ColumnType, Viewed } from "./engine/viewer.ts";
import { versionName } from "./changes.ts";
import type { ComparisonAsked, ViewerAsked } from "./links.ts";
import type { Side } from "./stale.ts";

/** The contract's version; a later one only adds fields. */
export const REPLY_VERSION = 1;

/**
 * A comparison, counted. A column is named by its key: the name its file gives
 * it, numbered where the layout holds that name twice (ADR-0030).
 */
export type ComparisonReply = {
  version: typeof REPLY_VERSION;
  kind: "comparison";
  /** The link that opens this tab again. */
  link: string;
  summary: {
    rows: number;
    unchanged: number;
    changed: number;
    added: number;
    removed: number;
    /** How many rows differ in each column; a column with none is absent. */
    columns: Record<string, ColumnDifferences>;
    /** The columns only the right file has. */
    added_columns: string[];
    /** The columns only the left file has. */
    removed_columns: string[];
    /** The columns either file could not read, which were not compared (ADR-0042). */
    unreadable_columns: string[];
  };
  key: { columns: string[]; origin: KeyOrigin };
};

/** A viewer's file: how many rows and columns, and each column's name and [[column type]]. */
export type ViewReply = {
  version: typeof REPLY_VERSION;
  kind: "view";
  link: string;
  rows: number;
  column_count: number;
  columns: { name: string; type: ColumnType }[];
};

/**
 * A failure of the `captain-grid` command itself, not of the files: no VS Code
 * took the link, the call's arguments could not be used, or a [[check]] got
 * no reply in `CHECK_WAIT`.
 */
export type CommandErrorCode = "no_window" | "arguments" | "timeout";

/**
 * A key column the agent asked for that is not in both files. The tab opens
 * with no key, as the engine aligns it, but the agent did not get what it
 * asked for.
 */
export const KEY_NOT_FOUND = "key_not_found";

/**
 * A side at a git version that git does not hold: the file is not tracked, the
 * ref is not a version of it, or the window has not opened its repository. No
 * tab opens, since one side has nothing to read.
 */
export const NOT_IN_GIT = "not_in_git";

/**
 * A tab that did not open as asked: the engine error's code and its sentence
 * (ADR-0018), a key column the files do not both have, a side git does not
 * hold, a folder that is not trusted (ADR-0104), or the command's own code and
 * sentence.
 */
export type FailureReply = {
  version: typeof REPLY_VERSION;
  error: {
    code: EngineFailureCode | typeof KEY_NOT_FOUND | typeof NOT_IN_GIT | CommandErrorCode;
    message: string;
  };
};

/** A tab still reading when the command stopped waiting for it: the link that opens it again. */
export type ReadingReply = { version: typeof REPLY_VERSION; status: "reading"; link: string };

export type Reply = ComparisonReply | ViewReply | FailureReply | ReadingReply;

/** A comparison's first result, as its reply. */
export function comparisonReply(link: string, opened: Opened): ComparisonReply {
  const { summary, columns } = opened;
  const keysWhere = (holds: (column: Opened["columns"][number]) => boolean) =>
    columns.filter(holds).map((column) => column.key);
  return {
    version: REPLY_VERSION,
    kind: "comparison",
    link,
    summary: {
      rows: summary.rows,
      unchanged: summary.unchanged,
      changed: summary.changed,
      added: summary.added,
      removed: summary.removed,
      columns: summary.column_differences,
      added_columns: keysWhere((column) => column.status === "added"),
      removed_columns: keysWhere((column) => column.status === "removed"),
      unreadable_columns: keysWhere(
        (column) => column.left_unreadable !== null || column.right_unreadable !== null,
      ),
    },
    key: { columns: opened.key.columns, origin: opened.key.origin },
  };
}

/** A viewer's first result, as its reply. */
export function viewReply(link: string, viewed: Viewed): ViewReply {
  return {
    version: REPLY_VERSION,
    kind: "view",
    link,
    rows: viewed.rows,
    column_count: viewed.columns.length,
    columns: viewed.columns.map(({ name, type }) => ({ name, type })),
  };
}

/** A failure to open, as its reply: the code and the sentence, and nothing else the engine sent. */
export function failureReply(failure: EngineError): FailureReply {
  return { version: REPLY_VERSION, error: { code: failure.code, message: failure.message } };
}

/** The command's own failure, as its reply. */
export function commandFailure(code: CommandErrorCode, message: string): FailureReply {
  return { version: REPLY_VERSION, error: { code, message } };
}

/**
 * The failure for a side at `ref` of the file at `path` that git does not
 * hold. The same sentence tells the user, so it does not name the command.
 */
export function notInGit(path: string, ref: string): FailureReply {
  const name = basename(path);
  return {
    version: REPLY_VERSION,
    error: {
      code: NOT_IN_GIT,
      message:
        `git holds no ${name} at ${ref}. Git does not track the file, ${ref} is not ` +
        "a version of it, or this VS Code window has not opened its repository. " +
        `Copy the old file, and compare the copy with ${name} instead.`,
    },
  };
}

/** A tab the command stopped waiting for, as its reply. */
export function readingReply(link: string): ReadingReply {
  return { version: REPLY_VERSION, status: "reading", link };
}

/**
 * What a tab's first read came to: what it read, the engine error in its
 * place, or nothing, for a tab the user closed before the engine answered.
 */
export type FirstRead<T> = { read: T } | { failed: EngineError } | { closed: true };

/**
 * A comparison's first read, as its reply. Where the agent `asked` for a
 * sheet a workbook does not have, or a key column the files do not both have,
 * it is a failure that says so, although the tab opened.
 */
export function compared(link: string, first: FirstRead<Opened>, asked?: ComparisonAsked): Reply {
  if (!("read" in first)) {
    return notRead(first);
  }
  const { files, dropped } = first.read;
  const name = (side: Side) => {
    const ref = asked?.refs?.[side];
    const path = asked?.compare[side] ?? "";
    return ref === undefined ? basename(path) : versionName(path, ref);
  };
  const noSheet =
    asked?.sheet === undefined
      ? undefined
      : (notOnSheet(name("left"), files.left, asked.sheet) ??
        notOnSheet(name("right"), files.right, asked.sheet));
  if (noSheet) {
    return noSheet;
  }
  if (asked?.key !== undefined && dropped.key.length > 0) {
    return keyNotFound(dropped.key, name("left"), name("right"));
  }
  return comparisonReply(link, first.read);
}

/**
 * A viewer's first read, as its reply; a failure where the agent `asked` for
 * a sheet the workbook does not have.
 */
export function viewed(link: string, first: FirstRead<Viewed>, asked?: ViewerAsked): Reply {
  if (!("read" in first)) {
    return notRead(first);
  }
  const noSheet =
    asked?.sheet === undefined
      ? undefined
      : notOnSheet(basename(asked.view), first.read.file, asked.sheet);
  return noSheet ?? viewReply(link, first.read);
}

/**
 * The failure for the workbook called `name` not read on `sheet`, or nothing
 * if it was, or if it is not a workbook.
 *
 * A workbook with no sheet of that name is said in the engine's own words
 * (`cli.py`). The engine reads the first sheet then, which is right for a
 * sheet the user picked last month; but an agent that names a sheet must know
 * it did not get it. A viewer already open on another sheet that could not
 * read this one still shows the other sheet, and its tab says why.
 */
function notOnSheet(name: string, file: Described, sheet: string): FailureReply | undefined {
  if (file.missing_sheet !== null) {
    return failureReply(
      new EngineError(
        SHEET_NOT_FOUND,
        `${name} has no sheet called ${file.missing_sheet}. It has ${file.sheets.join(", ")}.`,
      ),
    );
  }
  if (file.format !== "xlsx" || file.sheet === sheet) {
    return undefined;
  }
  return failureReply(
    new EngineError(
      UNREADABLE_FILE,
      `Captain Grid could not read the sheet ${sheet} of ${name}. ` +
        `The tab shows ${file.sheet ?? "another sheet"}, and says why.`,
    ),
  );
}

/** The failure for key `columns` that are not in both the `left` and the `right` file. */
function keyNotFound(columns: string[], left: string, right: string): FailureReply {
  const named =
    columns.length === 1
      ? `The key column ${columns[0]} is`
      : `The key columns ${columns.slice(0, -1).join(", ")} and ${columns.at(-1)} are`;
  return {
    version: REPLY_VERSION,
    error: {
      code: KEY_NOT_FOUND,
      message:
        `${named} not in both ${left} and ${right}, ` +
        "so the rows were not matched by it. Use a column that both files have.",
    },
  };
}

/** A first read that read nothing, as a failure; a closed tab is the cancel it was (ADR-0028). */
function notRead(first: { failed: EngineError } | { closed: true }): FailureReply {
  return failureReply(
    "failed" in first
      ? first.failed
      : new EngineError(CANCELLED, "The tab was closed before its files were read."),
  );
}

/**
 * How long an agent waits for a tab's reply before it gets a "reading" reply,
 * in milliseconds: the `captain-grid` command and Copilot's tools alike.
 */
export const WAIT = 30_000;

/**
 * How long an agent waits for a [[check]]'s reply, in milliseconds. A check
 * has no tab for the user to open later, so it waits for the whole read, and
 * then fails with `timeout`; it never gets a "reading" reply.
 */
export const CHECK_WAIT = 10 * 60_000;

/**
 * The `timeout` failure of a [[check]] that got no reply in `CHECK_WAIT`.
 * `orElse` is one more cause, which only the command knows: VS Code can
 * still ask the user to let Captain Grid open the link.
 */
export function checkTimeout(orElse?: string): FailureReply {
  const causes = orElse === undefined ? "" : `, or ${orElse}`;
  return commandFailure(
    "timeout",
    `Captain Grid did not finish the check in ${CHECK_WAIT / 60_000} minutes. ` +
      `The files can be very large${causes}. Tell the user.`,
  );
}

/** How long a reply is kept for the command to read. The command waits much less. */
export const REPLY_LIFETIME = 60 * 60 * 1000;

/**
 * Write `reply` to `<id>.json` in `folder`, whole or not at all: to a
 * temporary name first, then renamed, so a reader never finds half of it.
 */
export async function writeReply(folder: string, id: string, reply: Reply): Promise<void> {
  await mkdir(folder, { recursive: true });
  const written = join(folder, `${id}.json`);
  await writeFile(`${written}.partial`, JSON.stringify(reply));
  await rename(`${written}.partial`, written);
}

/** Delete each reply in `folder` written more than `REPLY_LIFETIME` before `now`. */
export async function sweepReplies(folder: string, now: number): Promise<void> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch {
    return;
  }
  await Promise.all(
    names.map(async (name) => {
      const path = join(folder, name);
      // Another window can delete the file first. Then there is nothing to do.
      const written = await stat(path).catch(() => undefined);
      if (written && now - written.mtimeMs > REPLY_LIFETIME) {
        await rm(path, { force: true });
      }
    }),
  );
}
