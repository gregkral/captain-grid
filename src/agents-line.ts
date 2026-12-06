/**
 * *Add Agent Instructions* (ADR-0066): one line about the `captain-grid`
 * command in each of the workspace's `AGENTS.md` and `CLAUDE.md`, so that each
 * agent in a terminal learns that it is there. Captain Grid writes it only
 * when the user asks, from the palette or from the button on the notice after
 * *Install 'captain-grid' Command in PATH*. It never asks the user about it first.
 * Copilot needs no line: its tools (`tools.ts`) tell it.
 * Nothing here imports `vscode`, so that `node --test` can run it.
 */
import { access, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

/** The line before `--no-tab` (ADR-0080). Kept only to find it, and to replace it with `AGENTS_LINE`. */
export const OLD_AGENTS_LINE =
  "- To show the user a tabular file (CSV, Excel, Parquet and more), run " +
  "`captain-grid view <file>`. To show what changed, run `captain-grid compare <old> <new>`, " +
  "or `captain-grid changes <file>` to compare with git's HEAD. Each opens a Captain Grid tab " +
  "in VS Code and prints a JSON summary with counts and column names, never a cell value. " +
  "See `captain-grid --help`.";

/** The line. It names the command, its help, its three subcommands and `--no-tab`. */
export const AGENTS_LINE =
  "- To show the user a tabular file (CSV, Excel, Parquet and more), run " +
  "`captain-grid view <file>`. To show what changed, run `captain-grid compare <old> <new>`, " +
  "or `captain-grid changes <file>` to compare with git's HEAD. Each opens a Captain Grid tab " +
  "in VS Code and prints a JSON summary with counts and column names, never a cell value. " +
  "For your own checks, add `--no-tab`: you get the same JSON and no tab opens. " +
  "Open a tab only when the user must see the file or the change. " +
  "See `captain-grid --help`.";

/** What finds the line, also after the user changed its words. */
const MARK = "captain-grid --help";

/** How `CLAUDE.md` imports `AGENTS.md` for Claude Code: the word `@AGENTS.md` or `@./AGENTS.md`. */
const IMPORT = /(?<=^|\s)@(\.\/)?AGENTS\.md(?=\s|$)/m;

/**
 * The files for the line in `folder`, `AGENTS.md` first: each of `AGENTS.md`
 * and `CLAUDE.md` that is there, else a new `AGENTS.md` (ADR-0066, amendment
 * *the line goes to each file an agent reads*).
 */
export async function agentsFiles(folder: string): Promise<string[]> {
  const agents = join(folder, "AGENTS.md");
  const claude = join(folder, "CLAUDE.md");
  const hasAgents = await exists(agents);
  if (!(await exists(claude))) {
    return [agents];
  }
  if (!hasAgents) {
    return [claude];
  }
  // A link in either direction is one real file, and an import makes Claude
  // Code read `AGENTS.md` too: write only through `AGENTS.md`. A `CLAUDE.md`
  // that cannot be read has no import here: its write then says why it failed.
  const [realAgents, realClaude] = await Promise.all([real(agents), real(claude)]);
  const text = await readFile(claude, "utf8").catch(() => "");
  if (realAgents === realClaude || IMPORT.test(text)) {
    return [agents];
  }
  return [agents, claude];
}

/** The real path of `file`, through each link, or `file` itself when it is not there. */
async function real(file: string): Promise<string> {
  return realpath(file).catch(() => file);
}

/**
 * The first of the `open` paths with changes that are not saved that is one of
 * `files`, also through a link: Captain Grid must not write under those changes.
 */
export async function unsavedFile(files: string[], open: string[]): Promise<string | undefined> {
  const targets = new Set(await Promise.all(files.map(real)));
  const reals = await Promise.all(open.map(real));
  return open.find((_, at) => targets.has(reals[at]));
}

async function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  );
}

/**
 * What Captain Grid did to a file: added the line, replaced the old line, or
 * nothing, because the file had a line (`had`).
 */
export type AgentsOutcome = "added" | "replaced" | "had";

/** What Captain Grid did to a file, and where the line is in the file, from 0. */
export type AgentsLine = { outcome: AgentsOutcome; line: number };

/**
 * Add the line at the end of `file`, after a blank line, unless the file
 * already has a line. The exact old line is replaced in its place; a line with
 * other words stays.
 */
export async function addAgentsLine(file: string): Promise<AgentsLine> {
  const text = await readFile(file, "utf8").catch((failure: NodeJS.ErrnoException) => {
    if (failure.code === "ENOENT") {
      return "";
    }
    throw failure;
  });
  const lines = text.split(/\r?\n/);
  const found = lines.findIndex((each) => each.includes(MARK));
  if (found !== -1) {
    if (lines[found] !== OLD_AGENTS_LINE) {
      return { outcome: "had", line: found };
    }
    // Split on the line ends, keeping them, so that only the line changes.
    const parts = text.split(/(\r?\n)/);
    parts[found * 2] = AGENTS_LINE;
    await writeFile(file, parts.join(""));
    return { outcome: "replaced", line: found };
  }
  const end = text.includes("\r\n") ? "\r\n" : "\n";
  const body = text.replace(/(\r?\n)+$/, "");
  const before = body === "" ? "" : `${body}${end}${end}`;
  await writeFile(file, `${before}${AGENTS_LINE}${end}`);
  // A file can mix line ends, so count lines as the search above does.
  return { outcome: "added", line: before === "" ? 0 : before.split(/\r?\n/).length - 1 };
}

/** "A and B": the files a notice or a button names, as one list in words. */
const listInWords = (files: string[]) =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(files);

/** The button on the notice after *Install 'captain-grid' Command in PATH*: each file it writes. */
export function addAgentsLineButton(files: string[]): string {
  return `Add to ${listInWords(files.map((file) => basename(file)))}`;
}

/**
 * What Captain Grid says once it ran: for each file, whether it got the line,
 * had the old line replaced, or had a line.
 */
export function agentsLineNotice(results: { file: string; outcome: AgentsOutcome }[]): string {
  const files = (outcome: AgentsOutcome) =>
    results.filter((each) => each.outcome === outcome).map((each) => each.file);
  const added = files("added");
  const replaced = files("replaced");
  const had = files("had");
  const sentences: string[] = [];
  if (added.length > 0) {
    const to = `Captain Grid added a line about the captain-grid command to ${listInWords(added)}`;
    sentences.push(
      added.length === results.length ? `${to}, so that agents learn about it.` : `${to}.`,
    );
  }
  if (replaced.length > 0) {
    sentences.push(
      `Captain Grid replaced the old line about the captain-grid command in ${listInWords(replaced)} with the new line, so that agents learn about --no-tab.`,
    );
  }
  if (had.length > 0) {
    const verb = had.length === 1 ? "has" : "have";
    sentences.push(
      added.length + replaced.length === 0
        ? `${listInWords(had)} already ${verb} a line about the captain-grid command.`
        : `${listInWords(had)} already ${verb} it.`,
    );
  }
  return sentences.join(" ");
}

/** What Captain Grid says when `file` is open with changes that are not saved. */
export function agentsFileNotSaved(file: string): string {
  return `Save ${file} first. Then Captain Grid can add the line about the captain-grid command.`;
}

/** What Captain Grid says when no folder is open. */
export const NO_FOLDER =
  "Open a folder first. Captain Grid adds the line to the folder's AGENTS.md or CLAUDE.md.";

/** What Captain Grid says when it could not write the line. */
export function notAdded(file: string, why: string): string {
  return `Captain Grid could not add the line to ${file}: ${why}`;
}
