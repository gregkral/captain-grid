/**
 * Loads the recorded snapshots that sit next to this file.
 *
 * Reading a directory needs `import.meta.dirname`, and the corpus is `.mjs` — a
 * module both Node and tsc agree is ESM — so a `.ts` test, which tsc reads as
 * CommonJS under this package's settings, imports the snapshots from here.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dirname, "snapshots");

/** Every snapshot, sorted by filename, each tagged with the file it came from. */
export const SNAPSHOTS = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((file) => ({ file, ...JSON.parse(readFileSync(join(DIR, file), "utf8")) }));
