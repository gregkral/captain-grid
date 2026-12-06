#!/usr/bin/env node
/**
 * Rebuilds `tables/` from `fixtures.mjs`. Run it after adding, renaming or
 * removing a fixture, then commit what it writes; `tables.test.mjs` fails
 * until you do.
 *
 * It writes the whole directory rather than adding to it, so that renaming a
 * fixture leaves no orphan table behind — an orphan fails the same check, and
 * a fix-it instruction that does not fix that case is worse than none.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES } from "./fixtures.mjs";
import { TABLES_DIR, tableFileName, tableJson } from "./tables.mjs";

mkdirSync(TABLES_DIR, { recursive: true });

const wanted = new Set(FIXTURES.map(tableFileName));
const orphans = readdirSync(TABLES_DIR).filter((f) => f.endsWith(".json") && !wanted.has(f));
for (const file of orphans) rmSync(join(TABLES_DIR, file));

for (const fixture of FIXTURES) {
  writeFileSync(join(TABLES_DIR, tableFileName(fixture)), tableJson(fixture), "utf8");
}

console.log(
  `wrote ${FIXTURES.length} fixture tables to ${TABLES_DIR}` +
    (orphans.length ? `, removing ${orphans.length} orphan: ${orphans.join(", ")}` : ""),
);
