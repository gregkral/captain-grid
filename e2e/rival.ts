/**
 * What a VS Code contender of the [[rival benchmark]] (ADR-0119) tells the runner, and how it
 * finds the process the runner watches. No Playwright here, so that `node --test` runs it.
 *
 * The runner (`scripts/rival_bench.py`, through `scripts/rival_vscode.py`) writes a job file and
 * names it in `RIVAL_JOB`. The spec (`rival-bench.spec.ts`) reads it, and writes back through
 * three files in the job's folder: the times it measured, the pids to watch, and the marks at
 * which the runner reads the memory.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";

/** One job, as `rival_vscode.py` writes it. */
export type RivalJob = {
  /** The tool that the spec drives: `captain-grid` or `datawrangler`. */
  tool: string;
  /** What the tool does: `open` (open and scroll), and later `compare`. */
  task: string;
  rows: number;
  format: string;
  /** The base file `a`, which `open` opens. */
  left: string;
  /** The near copy `b`. */
  right: string;
  /** The `id` of the file's last row, which a scroll to the end must draw. */
  last_id: number;
  /** The time limit, which each wait of the spec is given. */
  seconds: number;
  /** Where the measured times go (`Job.measures`). */
  measures: string;
  /** Where the pids to watch go, one on each line (`Job.pids`). */
  pids: string;
  /** Where a mark goes, one name on each line (`Job.marks`). */
  marks: string;
  /** False when the open ends after the memory 10 s after the first rows (`Job.scroll`). */
  scroll?: boolean;
  /** Data Wrangler's Python: the venv's interpreter, which its kernel runs on. */
  python?: string;
  /** Data Wrangler's Marketplace extensions, each `id@version`, between commas. */
  extensions?: string;
  /** In the rival image, the folder of the .vsix files of those extensions and of what they
   * depend on, which the image downloaded. The spec installs these in place of the pins. */
  vsix?: string;
};

/** The job the runner gave, or nothing when the spec runs in the UI suite. */
export function rivalJob(): RivalJob | undefined {
  const path = process.env.RIVAL_JOB;
  return path ? (JSON.parse(readFileSync(path, "utf8")) as RivalJob) : undefined;
}

/**
 * The times measured so far, written again after each one, so that a job the runner stops
 * keeps what it measured. Seconds, rounded to the millisecond.
 */
export class Measures {
  readonly #path: string;
  readonly #seconds: Record<string, number> = {};

  constructor(path: string) {
    this.#path = path;
  }

  /** Record `name` as the time from `from` to `to`, both `Date.now()`. */
  took(name: string, from: number, to: number): void {
    this.#seconds[name] = Math.round(to - from) / 1000;
    const pending = `${this.#path}.pending`;
    writeFileSync(pending, JSON.stringify({ seconds: this.#seconds }, null, 2));
    renameSync(pending, this.#path);
  }
}

/** Tell the runner to read the memory now, under `name` (`memory_gb.<name>`). */
export function mark(job: RivalJob, name: string): void {
  appendFileSync(job.marks, `${name}\n`);
}

/**
 * The pids under `root`, in a listing of `ps -A -o pid=,ppid=,command=`, whose command matches
 * `command`. A match under a match is not given: the runner watches each pid's whole tree.
 */
export function descendants(listing: string, root: number, command: RegExp): number[] {
  const children = new Map<number, { pid: number; command: string }[]>();
  for (const line of listing.split("\n")) {
    const parts = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (!parts) {
      continue;
    }
    const [, pid, parent, said] = parts;
    const under = children.get(Number(parent)) ?? [];
    under.push({ pid: Number(pid), command: said!.trim() });
    children.set(Number(parent), under);
  }
  const found: number[] = [];
  const pending = [...(children.get(root) ?? [])];
  while (pending.length > 0) {
    const next = pending.shift()!;
    if (command.test(next.command)) {
      found.push(next.pid);
    } else {
      pending.push(...(children.get(next.pid) ?? []));
    }
  }
  return found.sort((one, other) => one - other);
}

/** The processes under `root` now whose command matches `command` (`descendants`). */
export function processes(root: number, command: RegExp): number[] {
  const listed = spawnSync("ps", ["-A", "-o", "pid=,ppid=,command="], { encoding: "utf8" });
  return descendants(listed.stdout ?? "", root, command);
}

/** How often `watchPids` looks for a new process. */
const LOOK_MS = 100;

/**
 * Give the runner each process under `root` whose command matches `command`, as it starts:
 * such as the engine that a tab starts, or the kernel that Data Wrangler starts. It looks
 * until it is stopped. A pid that ends stays in the file, and the runner counts it as nothing.
 */
export function watchPids(job: RivalJob, root: number, command: RegExp): { stop: () => void } {
  const given = new Set<number>();
  const look = () => {
    for (const pid of processes(root, command)) {
      if (!given.has(pid)) {
        given.add(pid);
        appendFileSync(job.pids, `${pid}\n`);
      }
    }
  };
  look();
  const timer = setInterval(look, LOOK_MS);
  return { stop: () => clearInterval(timer) };
}

/**
 * The `id` as a grid can show it: its digits, with or without a group separator between
 * them, and nothing else in the cell.
 */
export function shownAs(id: number): RegExp {
  const digits = String(id).split("");
  const groups = digits.map((digit, at) =>
    (digits.length - at) % 3 === 0 && at > 0 ? `[,.'\\s\\u00a0\\u202f]?${digit}` : digit,
  );
  return new RegExp(`^\\s*${groups.join("")}\\s*$`);
}
