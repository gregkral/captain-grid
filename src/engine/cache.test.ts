/**
 * The window's [[normalised parquet]] directory: made at activation, named to
 * every engine, deleted on deactivate, and a crashed window's cleared the next
 * time the extension starts (ADR-0044).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { windowCache } from "./cache.ts";

/** A temp directory standing in for the system's, removed when the test is done. */
function scratch(t: { after(fn: () => void): void }): string {
  const root = mkdtempSync(join(tmpdir(), "captain-grid-cache-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

/** A directory some earlier window left, with a parquet in it. */
function leftBy(root: string, pid: number): string {
  const directory = join(root, `captain-grid-window-${pid}-abc123`);
  mkdirSync(directory);
  writeFileSync(join(directory, "0123-4567.parquet"), "");
  return directory;
}

describe("the window's cache", () => {
  test("is a directory of its own, named after the window's process", (t) => {
    const root = scratch(t);

    const cache = windowCache({ root, pid: 4242, alive: () => true });

    assert.equal(dirname(cache.directory), root);
    assert.match(basename(cache.directory), /^captain-grid-window-4242-/);
    assert.ok(existsSync(cache.directory));
  });

  test("is deleted, parquets and all, when the window closes", (t) => {
    const root = scratch(t);
    const cache = windowCache({ root, pid: 4242, alive: () => true });
    writeFileSync(join(cache.directory, "0123-4567.parquet"), "");

    cache.dispose();

    assert.ok(!existsSync(cache.directory));
  });

  test("clears the directory of a window that is no longer running", (t) => {
    const root = scratch(t);
    const crashed = leftBy(root, 1111);

    windowCache({ root, pid: 4242, alive: (pid) => pid !== 1111 });

    assert.ok(!existsSync(crashed));
  });

  test("leaves the directory of a window that is still running", (t) => {
    const root = scratch(t);
    const running = leftBy(root, 2222);

    windowCache({ root, pid: 4242, alive: () => true });

    assert.ok(existsSync(running));
  });

  test("leaves everything in the temp directory that is not a window's", (t) => {
    const root = scratch(t);
    // An engine's own directory, from one started with no window behind it.
    mkdirSync(join(root, "captain-grid-x7q2k9ab"));
    mkdirSync(join(root, "someone-else"));

    const cache = windowCache({ root, pid: 4242, alive: () => false });

    assert.deepEqual(
      readdirSync(root).sort(),
      ["someone-else", "captain-grid-x7q2k9ab", basename(cache.directory)].sort(),
    );
  });
});
