/**
 * What a tab holds back for a window reload, and what a reloaded tab is
 * opened on: a tab on files comes back, a snapshot's or a copied version's
 * does not (ADR-0063).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { kept, keptComparison, keptViewer, reopenedComparison } from "./restore.ts";

describe("what a viewer holds back", () => {
  test("a viewer on a file comes back on that file", () => {
    assert.deepEqual(keptViewer("/work/orders.csv", false), {
      kind: "viewer",
      path: "/work/orders.csv",
    });
  });

  test("a new viewer still choosing comes back empty", () => {
    assert.deepEqual(keptViewer("", false), { kind: "newViewer" });
  });

  test("a snapshot's viewer does not come back", () => {
    assert.equal(keptViewer("/tmp/captain-grid-snap/1.parquet", true), null);
  });
});

describe("what a comparison holds back", () => {
  test("a comparison of two files comes back on them", () => {
    assert.deepEqual(keptComparison({ left: "/work/v2.xlsx", right: "/work/v3.xlsx" }), {
      kind: "comparison",
      left: "/work/v2.xlsx",
      right: "/work/v3.xlsx",
    });
  });

  test("a new comparison still choosing comes back empty", () => {
    assert.deepEqual(keptComparison({ left: null, right: null }), { kind: "newComparison" });
  });

  test("a comparison of snapshots does not come back", () => {
    const names = { left: "df · run.py:10", right: "lf · run.py:14" };
    assert.equal(keptComparison({ left: "/tmp/a.parquet", right: "/tmp/b.parquet", names }), null);
  });

  test("a comparison of a deleted file against nothing does not come back", () => {
    const names = { left: "v2", right: "v2 (Deleted)" };
    assert.equal(keptComparison({ left: "/tmp/left-v2.csv", right: null, names }), null);
  });
});

describe("what an orphaned comparison's Reopen opens", () => {
  test("a comparison of two files reopens on them, as a reload does", () => {
    const paths = { left: "/work/v2.xlsx", right: "/work/v3.xlsx" };
    assert.deepEqual(reopenedComparison(paths), keptComparison(paths));
  });

  test("a pair with a side at a git version reopens on its file at that version", () => {
    const linked = { left: "/work/v3.csv", right: "/work/v3.csv", refs: { left: "HEAD" } };
    const names = { left: "v3.csv (HEAD)", right: "v3.csv" };
    assert.deepEqual(
      reopenedComparison({ left: "/tmp/left-v3.csv", right: "/work/v3.csv", names, linked }),
      { kind: "comparison", ...linked },
    );
  });

  test("a comparison of snapshots has no Reopen", () => {
    const names = { left: "df · run.py:10", right: "lf · run.py:14" };
    assert.equal(
      reopenedComparison({ left: "/tmp/a.parquet", right: "/tmp/b.parquet", names }),
      null,
    );
  });
});

describe("what a reloaded tab is opened on", () => {
  test("each record a tab holds back reads back as itself", () => {
    for (const record of [
      { kind: "viewer", path: "/work/orders.csv" },
      { kind: "newViewer" },
      { kind: "comparison", left: "/work/v2.xlsx", right: "/work/v3.xlsx" },
      { kind: "newComparison" },
    ]) {
      assert.deepEqual(kept(JSON.parse(JSON.stringify(record))), record);
    }
  });

  test("nothing held back, or something malformed, is nothing to open", () => {
    for (const state of [
      undefined,
      null,
      "viewer",
      {},
      { kind: "viewer" },
      { kind: "viewer", path: "" },
      { kind: "comparison", left: "/a.csv" },
      { kind: "comparison", left: "/a.csv", right: 3 },
      { kind: "snapshot", path: "/a.csv" },
    ]) {
      assert.equal(kept(state), undefined, JSON.stringify(state));
    }
  });
});
