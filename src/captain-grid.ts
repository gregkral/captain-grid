/**
 * The `captain-grid` command: an agent in a shell opens a Captain Grid tab and
 * gets the tab's reply as JSON on stdout (ADR-0066).
 *
 * It makes each path absolute against its working directory, builds the
 * `vscode://` link with a fresh `reply` id (`links.ts`), and gives the link to
 * the host's own CLI, which sends it to the window of the terminal it runs in.
 * Then it waits for the extension to write the reply (`reply.ts`), prints it
 * and deletes it.
 *
 * The extension bundles this to `dist/captain-grid.js`, and a shim it writes
 * (`shim.ts`) runs it with the host's own executable as Node. The shim gives
 * the settings below, so this needs no `vscode` import and no user Node.
 * The extension's tests run it with `node` and a fake CLI.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { isRef, type Call } from "./links.ts";
import { linkTo } from "./link-to.ts";
import {
  CHECK_WAIT,
  WAIT,
  checkTimeout,
  commandFailure,
  readingReply,
  type Reply,
} from "./reply.ts";
import { SETTINGS, readSettings } from "./shim.ts";

/** How long to wait for the reply, in milliseconds, in place of `WAIT` and `CHECK_WAIT`: for the tests only. */
const TEST_WAIT = "CAPTAIN_GRID_WAIT";

/** How often it looks for the reply file. */
const POLL = 100;

const HELP = `captain-grid: open a tabular file in Captain Grid in VS Code, and get its summary as JSON.

Usage:
  captain-grid view <path> [--sheet <name>] [--no-tab]
      Open a viewer on one file (.csv, .tsv, .xlsx, .xls, .ods, .parquet, .arrow, .jsonl, ...).
  captain-grid compare <left> <right> [--key <column> ...] [--sheet <name>] [--no-tab]
      Open a comparison of two files. <left> is the old file, <right> the new one.
  captain-grid changes <path> [--ref <ref>] [--key <column> ...] [--sheet <name>] [--no-tab]
      Open a comparison of a file as git holds it at a ref (HEAD if you give
      no --ref), on the left, with the file on disk, on the right. Use it to
      show what you changed in a file that git tracks; you need no copy of the
      old file. The left side is named as source control names it: out.csv (HEAD).
  captain-grid --help
      Show this help.

Options:
  --key <column>   A key column: rows with the same key are matched. Give it
                   once for each column of a key of more than one column. If
                   you give no key, Captain Grid proposes one; the reply says
                   which ("origin": "proposed"). Give --key when the proposed
                   key is wrong. The reply then says "origin": "chosen".
  --sheet <name>   The sheet of a workbook to open, on both sides of a
                   comparison. If you give no sheet, the first sheet opens.
  --ref <ref>      For changes only: the git version to compare against, such
                   as HEAD~1, a branch or a commit hash. The default is HEAD.
  --no-tab         A check: you get the same JSON, and no tab opens. Use it
                   for your own checks. Open a tab only when the user must
                   see the file or the change. A check waits up to 10
                   minutes for the read, then fails with timeout. It never
                   gives a reading reply. The JSON's link opens a tab, so you
                   can give it to the user.

A path can be relative to the current folder. The tab opens in the VS Code
window of this terminal. The user sees the tab; the command prints one JSON
object on stdout. The JSON holds counts and column names, never a cell value.

JSON:
  Every reply has "version": 1. A later version only adds fields.
  view:      {"version":1, "kind":"view", "link", "rows", "column_count",
              "columns":[{"name", "type"}]}
  compare:   {"version":1, "kind":"comparison", "link",
              "summary":{"rows", "unchanged", "changed", "added", "removed",
                         "columns":{<column>: {"changed", ...}},
                         "added_columns", "removed_columns", "unreadable_columns"},
              "key":{"columns", "origin": "proposed" | "chosen"}}
  reading:   {"version":1, "status":"reading", "link"}
             No reply came in 30 seconds. The files can still be in reading,
             or VS Code can still ask the user to let Captain Grid open the
             link. Give the user the link. A check (--no-tab) never gives it.
  failure:   {"version":1, "error":{"code", "message"}}
             Tell the user the message. Codes: unreadable_file,
             unsupported_format, sheet_not_found, environment, cancelled,
             internal (from the engine), key_not_found (a --key column is not
             in both files; the tab opens with no key), not_in_git (git does
             not hold the file at the ref; no tab opens: copy the old file and
             use compare), untrusted_folder (the folder is not trusted: ask
             the user to trust it, then try again), no_window (no VS Code took
             the link), timeout (a check got no reply in 10 minutes),
             arguments (this call is wrong).

Exit codes:
  0  a reply or a reading reply. The files can differ; that is not a failure.
  1  a failure: the file could not be read, the sheet or a key column is not
     there, git does not hold the file at the ref, the folder is not trusted,
     no VS Code window took the link, or a check got no reply in time.
  2  the arguments cannot be used. Run captain-grid --help.
`;

/**
 * What the command does with its arguments: show the help, make a call (open
 * a tab, or a [[check]]), or refuse.
 */
type Arguments = { help: true } | Call | { wrong: string };

/** Read the arguments against `cwd`. */
function readCall(args: string[], cwd: string): Arguments {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: {
        help: { type: "boolean", short: "h" },
        key: { type: "string", multiple: true },
        "no-tab": { type: "boolean" },
        ref: { type: "string" },
        sheet: { type: "string" },
      },
      allowPositionals: true,
    });
  } catch (failure) {
    return { wrong: (failure as Error).message };
  }
  const { help, key, ref, sheet } = parsed.values;
  const check = parsed.values["no-tab"] ?? false;
  if (help) {
    return { help: true };
  }
  if (key?.includes("") || sheet === "") {
    return { wrong: `--${sheet === "" ? "sheet" : "key"} is empty.` };
  }
  const options = sheet === undefined ? {} : { sheet };
  const [subcommand, ...paths] = parsed.positionals;
  const absolute = paths.map((path) => resolve(cwd, path));
  if (ref !== undefined && subcommand !== "changes") {
    return { wrong: "Only changes takes --ref." };
  }
  switch (subcommand) {
    case "view":
      if (key !== undefined) {
        return { wrong: "view takes no --key; only compare has a key." };
      }
      return absolute.length === 1
        ? { asked: { view: absolute[0], ...options }, check }
        : { wrong: `view takes one path, not ${absolute.length}.` };
    case "compare":
      return absolute.length === 2
        ? {
            asked: {
              compare: { left: absolute[0], right: absolute[1] },
              ...(key === undefined ? {} : { key }),
              ...options,
            },
            check,
          }
        : { wrong: `compare takes two paths, <left> and <right>, not ${absolute.length}.` };
    case "changes": {
      if (absolute.length !== 1) {
        return { wrong: `changes takes one path, not ${absolute.length}.` };
      }
      if (ref !== undefined && !isRef(ref)) {
        return { wrong: `--ref ${ref} is not a git ref.` };
      }
      return {
        asked: {
          compare: { left: absolute[0], right: absolute[0] },
          refs: { left: ref ?? "HEAD" },
          ...(key === undefined ? {} : { key }),
          ...options,
        },
        check,
      };
    }
    case undefined:
      return { wrong: "There is no subcommand. Use view, compare or changes." };
    default:
      return { wrong: `There is no subcommand ${subcommand}. Use view, compare or changes.` };
  }
}

/** Run the command; the exit code is what it gives back. */
async function main(): Promise<number> {
  const call = readCall(process.argv.slice(2), process.cwd());
  if ("help" in call) {
    process.stdout.write(HELP);
    return 0;
  }
  if ("wrong" in call) {
    return print(commandFailure("arguments", `${call.wrong} Run captain-grid --help.`), 2);
  }
  const settings = readSettings(process.env);
  if (settings === undefined) {
    return noWindow(
      "captain-grid was started without its settings. Run it from a VS Code terminal.",
    );
  }
  const { host, cli, replies, linkBase } = settings;
  if (!existsSync(cli)) {
    return noWindow(
      `There is no VS Code CLI at ${cli}. Open VS Code again, so that Captain Grid ` +
        "can find its CLI, then try again. In a remote window (SSH, WSL or a container), " +
        "captain-grid does not work.",
    );
  }
  const id = randomUUID();
  const { asked, check } = call;
  const failed = await openLink(host, cli, linkTo(linkBase, call, id));
  if (failed !== undefined) {
    return noWindow(
      `VS Code's CLI could not open the link (${failed}). Open a VS Code window, ` +
        "and let Captain Grid open links when VS Code asks, then try again.",
    );
  }
  const reply = await waitForReply(
    join(replies, `${id}.json`),
    Number(process.env[TEST_WAIT]) || (check ? CHECK_WAIT : WAIT),
  );
  if (reply !== undefined) {
    return print(reply, "error" in reply ? 1 : 0);
  }
  return check
    ? print(checkTimeout("VS Code can still ask the user to let Captain Grid open the link"), 1)
    : print(readingReply(linkTo(linkBase, { asked, check: false })), 0);
}

/** Print a `no_window` failure, and give back its exit code. */
function noWindow(message: string): number {
  return print(commandFailure("no_window", message), 1);
}

/**
 * Give `link` to the host's CLI, run as Node as VS Code's own `bin/code` runs
 * it. What comes back is nothing if the CLI took the link, or why it did not.
 * The shim's settings are not passed on, so a VS Code that the CLI starts does
 * not get them.
 */
function openLink(host: string, cli: string, link: string): Promise<string | undefined> {
  const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  for (const name of [...Object.values(SETTINGS), TEST_WAIT]) {
    delete env[name];
  }
  return new Promise((done) => {
    const child = spawn(host, [cli, "--open-url", link], { env, stdio: "ignore" });
    child.on("error", (failure) => done(failure.message));
    child.on("exit", (code, signal) =>
      done(code === 0 ? undefined : code === null ? `stopped by ${signal}` : `exit ${code}`),
    );
  });
}

/** The reply at `path`, read once and deleted, or nothing if it is not there within `wait`. */
async function waitForReply(path: string, wait: number): Promise<Reply | undefined> {
  const until = Date.now() + wait;
  for (;;) {
    // The extension renames the reply into place whole, so a file found is a whole one.
    const text = await readFile(path, "utf8").catch(() => undefined);
    if (text !== undefined) {
      await rm(path, { force: true });
      try {
        return JSON.parse(text) as Reply;
      } catch {
        return {
          version: 1,
          error: {
            code: "internal",
            message: `Captain Grid wrote a reply that is not JSON: ${path}.`,
          },
        };
      }
    }
    if (Date.now() >= until) {
      return undefined;
    }
    await new Promise((later) => setTimeout(later, POLL));
  }
}

/** Print `reply` as one line of JSON, and give back `code`. */
function print(reply: Reply, code: number): number {
  process.stdout.write(`${JSON.stringify(reply)}\n`);
  return code;
}

void main().then((code) => {
  process.exitCode = code;
});
