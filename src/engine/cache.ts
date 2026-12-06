/**
 * The directory a VS Code window keeps its [[normalised parquet]]s in (ADR-0044).
 *
 * One per window rather than one per engine process, so a viewer and a
 * comparison of the same file convert it once between them. The extension makes
 * it at activation and names it to every engine it starts; the engine never
 * deletes a directory it was given (`cache.py`). It goes when the extension
 * deactivates, which is when the window closes.
 *
 * A window that crashed never deactivates, so its directory is left behind.
 * Each is named after the extension host's pid, and a directory whose pid is no
 * longer running is cleared the next time any window starts. A pid reused by an
 * unrelated process keeps its directory a while longer, which costs disk and not
 * correctness: a window never reads another window's directory.
 */
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What a window's directory is called: the pid it belongs to, then what `mkdtemp` adds. */
const PREFIX = "captain-grid-window-";
const NAMED = /^captain-grid-window-(\d+)-/;

/** The window's directory, and how it is let go of. */
export type WindowCache = {
  readonly directory: string;
  dispose(): void;
};

/** Where to look and who is asking, so a test can stand in for the machine. */
export type WindowCacheOptions = {
  /** The temp directory the windows' directories sit in. */
  root?: string;
  /** This window's extension host. */
  pid?: number;
  /** Whether a process is still running. */
  alive?: (pid: number) => boolean;
};

/** Make this window's directory, clearing any a window that is no longer running left behind. */
export function windowCache(options: WindowCacheOptions = {}): WindowCache {
  const { root = tmpdir(), pid = process.pid, alive = running } = options;
  sweep(root, alive);
  const directory = mkdtempSync(join(root, `${PREFIX}${pid}-`));
  return { directory, dispose: () => remove(directory) };
}

/** Clear what windows that are no longer running left in `root`. */
function sweep(root: string, alive: (pid: number) => boolean): void {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    // A temp directory that cannot be listed may still take a directory of
    // this window's own, and tidying up is not worth going without one.
    return;
  }
  for (const name of names) {
    const owner = NAMED.exec(name);
    if (owner && !alive(Number(owner[1]))) {
      remove(join(root, name));
    }
  }
}

/**
 * Removed as far as it can be. On Windows an engine still holding a parquet
 * open keeps it from going; what is left is the next start's to clear.
 */
function remove(directory: string): void {
  try {
    rmSync(directory, { recursive: true, force: true });
  } catch {
    // Derived data, and cleared again at the next activation that finds it.
  }
}

/** Signal 0 asks whether a process exists without touching it; EPERM means it does. */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (failure) {
    return (failure as NodeJS.ErrnoException).code === "EPERM";
  }
}
