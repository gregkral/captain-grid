/**
 * The stamp of a file on disk, which `Writes` and `TableReads` compare
 * (`stale.ts`). Only the host reads the disk, so this is a module of its own:
 * the webview imports `stale.ts` and must not import `node:fs`.
 */
import { statSync } from "node:fs";
import type { Stamp } from "./stale.ts";

/**
 * The file at `path` now: `undefined` when there is no file there, and `null`
 * when there is one that cannot be stat'd.
 */
export function stampOf(path: string): Stamp | null {
  try {
    const held = statSync(path, { throwIfNoEntry: false });
    return held && { modified: held.mtimeMs, size: held.size };
  } catch {
    return null;
  }
}
