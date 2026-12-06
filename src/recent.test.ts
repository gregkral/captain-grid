/**
 * The [[recent path]]s a workspace keeps, against a map that stands in for
 * VS Code's memento, and what a path field is offered from them.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { KEPT, RecentPaths, offered } from "./recent.ts";

function store(start?: unknown) {
  const held = new Map<string, unknown>();
  const memento = {
    held,
    get: (key: string) => held.get(key),
    update: (key: string, value: unknown) => {
      held.set(key, value);
    },
  };
  if (start !== undefined) {
    held.set("captainGrid.recentPaths", start);
  }
  return memento;
}

describe("the recent paths", () => {
  test("an empty store lists nothing", () => {
    assert.deepEqual(new RecentPaths(store()).list(), []);
  });

  test("a path read is listed, newest first", () => {
    const recent = new RecentPaths(store());
    recent.record("/data/a.csv");
    recent.record("/data/b.csv");
    assert.deepEqual(recent.list(), ["/data/b.csv", "/data/a.csv"]);
  });

  test("a path read again moves to the top and is listed once", () => {
    const recent = new RecentPaths(store());
    recent.record("/data/a.csv");
    recent.record("/data/b.csv");
    recent.record("/data/a.csv");
    assert.deepEqual(recent.list(), ["/data/a.csv", "/data/b.csv"]);
  });

  test("only the ten newest are kept", () => {
    const recent = new RecentPaths(store());
    for (let at = 1; at <= 12; at += 1) {
      recent.record(`/data/${at}.csv`);
    }
    assert.equal(KEPT, 10);
    assert.equal(recent.list().length, 10);
    assert.equal(recent.list()[0], "/data/12.csv");
    assert.equal(recent.list()[9], "/data/3.csv");
  });

  test("a removed path is not listed", () => {
    const recent = new RecentPaths(store());
    recent.record("/data/a.csv");
    recent.record("/data/b.csv");
    recent.remove("/data/a.csv");
    assert.deepEqual(recent.list(), ["/data/b.csv"]);
  });

  test("what is listed is kept in the store, for the next window on the workspace", () => {
    const held = store();
    new RecentPaths(held).record("/data/a.csv");
    assert.deepEqual(new RecentPaths(held).list(), ["/data/a.csv"]);
  });

  test("bad stored data lists nothing, and a bad entry in a list is passed over", () => {
    assert.deepEqual(new RecentPaths(store("/data/a.csv")).list(), []);
    assert.deepEqual(new RecentPaths(store({ a: 1 })).list(), []);
    assert.deepEqual(new RecentPaths(store(["/data/a.csv", 3, "", null, "/data/a.csv"])).list(), [
      "/data/a.csv",
    ]);
  });

  test("a record over bad stored data starts a good list", () => {
    const recent = new RecentPaths(store(42));
    recent.record("/data/a.csv");
    assert.deepEqual(recent.list(), ["/data/a.csv"]);
  });
});

describe("what a path field is offered", () => {
  const shown = (path: string) => path.replace("/work/", "");
  const all = (_path: string) => true;

  test("each path in full and as shown, newest first", () => {
    assert.deepEqual(offered(["/work/b.csv", "/work/a.csv"], undefined, all, shown), [
      { path: "/work/b.csv", shown: "b.csv" },
      { path: "/work/a.csv", shown: "a.csv" },
    ]);
  });

  test("not the file the field shows now", () => {
    assert.deepEqual(offered(["/work/b.csv", "/work/a.csv"], "/work/b.csv", all, shown), [
      { path: "/work/a.csv", shown: "a.csv" },
    ]);
  });

  test("not a path whose file is gone", () => {
    const there = (path: string) => path !== "/work/gone.csv";
    assert.deepEqual(offered(["/work/gone.csv", "/work/a.csv"], undefined, there, shown), [
      { path: "/work/a.csv", shown: "a.csv" },
    ]);
  });

  test("a gone path stays in the store, and is offered again when its file comes back", () => {
    const recent = new RecentPaths(store());
    recent.record("/work/export.csv");
    assert.deepEqual(
      offered(recent.list(), undefined, () => false, shown),
      [],
    );
    assert.deepEqual(offered(recent.list(), undefined, all, shown), [
      { path: "/work/export.csv", shown: "export.csv" },
    ]);
  });
});
