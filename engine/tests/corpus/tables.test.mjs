/**
 * The exported tables are what the generator says they are.
 *
 * `fixtures.mjs` states each fixture as a base table plus a JavaScript closure
 * that edits it, which is a shape only Node can evaluate. `tables/` is that
 * closure's answer, written down so the Python engine can read the corpus's
 * questions without a JavaScript runtime in the way. Two copies of one truth
 * rot unless something says so, and this is the something: it rebuilds every
 * table from the generator and fails on any byte of drift.
 *
 * When it fails because a fixture was deliberately changed, the fix is to run
 * `npm run corpus:export` and commit what it writes.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURES } from "./fixtures.mjs";
import { TABLES_DIR, readTable, tableFileName, tableJson } from "./tables.mjs";

const committed = () =>
  readdirSync(TABLES_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();

describe("the committed tables match the generator", () => {
  for (const fixture of FIXTURES) {
    test(fixture.id, () => {
      const file = tableFileName(fixture);
      const path = join(TABLES_DIR, file);
      const fix = "run `npm run corpus:export` and commit the result";
      // Checked rather than left to throw, so that a newly added fixture gets
      // the same instruction as a drifted one instead of an ENOENT stack.
      assert.ok(existsSync(path), `${file} has never been exported — ${fix}`);
      assert.equal(
        readFileSync(path, "utf8"),
        tableJson(fixture),
        `${file} has drifted from fixtures.mjs — ${fix}`,
      );
    });
  }

  test("no table is exported for a fixture that no longer exists", () => {
    assert.deepEqual(committed(), FIXTURES.map(tableFileName).sort());
  });
});

/**
 * The two round-trip hazards the export exists to survive, asserted on the
 * committed bytes rather than on the objects in memory — the file is what
 * Python reads, so the file is what has to hold.
 */
describe("the export loses nothing on its way through JSON", () => {
  test("an exact double stays itself", () => {
    const { left, right } = readTable("float-precision");
    assert.equal(left.rows[0][1], 19.99);
    assert.equal(right.rows[0][1], 19.990000000000002);
    assert.notEqual(left.rows[0][1], right.rows[0][1]);
    assert.equal(right.rows[1][2], 0.30000000000000004);
  });

  test("NFC and NFD are not folded together", () => {
    // Spelled in escapes: the two forms render identically, so a literal here
    // would be a test whose point is invisible and whose fixture is one
    // editor's normalisation away from being deleted by accident.
    const NFC = "Caf\u00e9 Noir";
    const NFD = "Cafe\u0301 Noir";
    const { left, right } = readTable("unicode-normalisation");
    assert.equal(left.rows[0][1], NFC);
    assert.equal(right.rows[0][1], NFD);
    assert.notEqual(NFC, NFD);
    assert.equal(NFD.normalize("NFC"), NFC);
  });

  test("a blanked cell stays null rather than becoming empty text", () => {
    const { right } = readTable("kitchen-sink");
    assert.ok(right.rows.some((r) => r.includes(null)));
  });
});
