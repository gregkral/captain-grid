import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Locks across the workers of one run, for what the whole machine shares
 * (ADR-0077): the clipboard, and the front window.
 *
 * A lock is a folder under `folder`, made whole with its holder's process id
 * in it and then renamed into place, which only one worker can do. A lock
 * whose holder has died, such as a worker the run stopped, is taken back.
 *
 * The locks are only for a screen that all workers share (`shared`): a real
 * one, as in `make test-e2e-mac` and on Windows. In the container each worker
 * has its own virtual display, with its own front window and its own X
 * clipboard, so there no lock is taken and nothing waits (ADR-0118).
 */
export class Locks {
  readonly #folder: string;
  readonly #shared: boolean;

  constructor(folder: string, shared: boolean) {
    this.#folder = folder;
    this.#shared = shared;
  }

  /** Wait until `name` is free, take it, and give back what frees it. */
  async hold(name: string): Promise<() => void> {
    if (!this.#shared) {
      return () => {};
    }
    const path = join(this.#folder, name);
    while (!this.#take(path)) {
      await pause();
    }
    return () => rmSync(path, { recursive: true, force: true });
  }

  /**
   * Take the front: no other worker holds it, and no window of another worker
   * is opening, nor opens until it is freed (`opening`). A new window comes in
   * front of the others, and Chromium then tells the page under the pointer
   * that the mouse left it.
   */
  async holdFront(): Promise<() => void> {
    if (!this.#shared) {
      return () => {};
    }
    const free = await this.hold("front");
    while (this.#others(join(this.#folder, "opening")).length > 0) {
      await pause();
    }
    return free;
  }

  /**
   * Run `open` once no other worker holds the front, and keep the front from
   * being taken until it is done. Many workers may open at once.
   */
  async opening<T>(open: () => Promise<T>): Promise<T> {
    if (!this.#shared) {
      return open();
    }
    const front = join(this.#folder, "front");
    const mine = join(this.#folder, "opening", String(process.pid));
    mkdirSync(join(this.#folder, "opening"), { recursive: true });
    for (;;) {
      if (!this.#heldByOther(front)) {
        writeFileSync(mine, "");
        // The front may have been taken between the look and the write; then
        // its holder may not have seen this one, so step back and wait.
        if (!this.#heldByOther(front)) {
          break;
        }
        rmSync(mine, { force: true });
      }
      await pause();
    }
    try {
      return await open();
    } finally {
      rmSync(mine, { force: true });
    }
  }

  /** Take the lock at `path`, if it is free or its holder is dead. */
  #take(path: string): boolean {
    mkdirSync(this.#folder, { recursive: true });
    const draft = `${path}.${process.pid}`;
    rmSync(draft, { recursive: true, force: true });
    mkdirSync(draft);
    writeFileSync(join(draft, "pid"), String(process.pid));
    try {
      renameSync(draft, path);
      return true;
    } catch {
      rmSync(draft, { recursive: true, force: true });
      const holder = holderOf(path);
      if (holder !== undefined && !alive(holder)) {
        rmSync(path, { recursive: true, force: true });
      }
      return false;
    }
  }

  /** Whether a live process other than this one holds the lock at `path`. */
  #heldByOther(path: string): boolean {
    const holder = holderOf(path);
    return holder !== undefined && holder !== process.pid && alive(holder);
  }

  /** The live processes other than this one that have a file in `folder`. */
  #others(folder: string): number[] {
    let names: string[];
    try {
      names = readdirSync(folder);
    } catch {
      return [];
    }
    return names.map(Number).filter((pid) => pid !== process.pid && alive(pid));
  }
}

/** The process that holds the lock at `path`, or undefined when there is none. */
function holderOf(path: string): number | undefined {
  try {
    return Number(readFileSync(join(path, "pid"), "utf8"));
  } catch {
    return undefined;
  }
}

/** Whether the process `pid` still runs. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // It runs, as another user's.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function pause(): Promise<void> {
  return new Promise((done) => setTimeout(done, 50));
}
