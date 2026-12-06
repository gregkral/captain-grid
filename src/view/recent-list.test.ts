/**
 * The list of [[recent path]]s under a path field, and what each key does in
 * the field while it is there (ADR-0083).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  NO_RECENT,
  recentKeyed,
  recentMarked,
  recentNarrowed,
  recentAnswered,
  recentOffered,
  recentRemoved,
  type RecentList,
} from "./recent-list.ts";

const a = { path: "/work/a.csv", shown: "a.csv" };
const b = { path: "/work/b.csv", shown: "b.csv" };
const c = { path: "/work/c.csv", shown: "c.csv" };

/** The list after `keys`, pressed from `list`, and what the last key does. */
function pressed(list: RecentList, ...keys: string[]) {
  let now = list;
  let does: ReturnType<typeof recentKeyed>["does"] = { kind: "none" };
  for (const key of keys) {
    ({ list: now, does } = recentKeyed(now, key));
  }
  return { list: now, does };
}

describe("a path field's recent paths", () => {
  test("open with paths to offer, and nothing highlighted", () => {
    const list = recentOffered([a, b]);
    assert.equal(list.open, true);
    assert.equal(list.lit, undefined);
  });

  test("closed with no path to offer", () => {
    assert.equal(recentOffered([]).open, false);
  });

  test("Enter with nothing highlighted reads the typed text", () => {
    assert.deepEqual(pressed(recentOffered([a, b]), "Enter").does, { kind: "typed" });
    assert.deepEqual(pressed(NO_RECENT, "Enter").does, { kind: "typed" });
  });

  test("↓ highlights the first entry, then steps down, and stops at the last", () => {
    const list = recentOffered([a, b, c]);
    assert.equal(pressed(list, "ArrowDown").list.lit, 0);
    assert.equal(pressed(list, "ArrowDown", "ArrowDown").list.lit, 1);
    assert.equal(pressed(list, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown").list.lit, 2);
  });

  test("↑ steps up and stops at the first", () => {
    const list = recentOffered([a, b, c]);
    assert.equal(pressed(list, "ArrowDown", "ArrowDown", "ArrowUp").list.lit, 0);
    assert.equal(pressed(list, "ArrowDown", "ArrowUp").list.lit, 0);
  });

  test("↑ with nothing highlighted highlights the last entry", () => {
    assert.equal(pressed(recentOffered([a, b, c]), "ArrowUp").list.lit, 2);
  });

  test("an arrow is the field's own when the list is closed", () => {
    assert.deepEqual(pressed(NO_RECENT, "ArrowDown").does, { kind: "none" });
  });

  test("Enter on a highlight reads that path in full", () => {
    assert.deepEqual(pressed(recentOffered([a, b]), "ArrowDown", "ArrowDown", "Enter").does, {
      kind: "pick",
      path: "/work/b.csv",
    });
  });

  test("the first Esc closes the list, and the second puts back the path in force", () => {
    const first = pressed(recentOffered([a, b]), "ArrowDown", "Escape");
    assert.deepEqual(first.does, { kind: "closed" });
    assert.equal(first.list.open, false);
    assert.deepEqual(pressed(first.list, "Escape").does, { kind: "restore" });
  });

  test("Enter after the list is closed reads the typed text, not the old highlight", () => {
    assert.deepEqual(pressed(recentOffered([a, b]), "ArrowDown", "Escape", "Enter").does, {
      kind: "typed",
    });
  });

  test("Tab picks nothing", () => {
    assert.deepEqual(pressed(recentOffered([a, b]), "ArrowDown", "Tab").does, { kind: "none" });
  });
});

describe("typing in a path field narrows its recent paths", () => {
  const sales = { path: "/work/data/Sales.csv", shown: "data/Sales.csv" };
  const stock = { path: "/work/data/stock.csv", shown: "data/stock.csv" };
  const notes = { path: "/home/u/notes.xlsx", shown: "~/notes.xlsx" };
  const all = recentOffered([sales, stock, notes]);

  test("keeps only the paths as shown that hold the text, with no case match", () => {
    assert.deepEqual(recentNarrowed(all, "SAL").paths, [sales]);
    assert.deepEqual(recentNarrowed(all, "data/s").paths, [sales, stock]);
  });

  test("matches the path as shown, not the full path", () => {
    assert.deepEqual(recentNarrowed(all, "home").paths, []);
    assert.deepEqual(recentNarrowed(all, "~/").paths, [notes]);
  });

  test("is a plain substring, not a fuzzy match", () => {
    assert.deepEqual(recentNarrowed(all, "dsc").paths, []);
    assert.deepEqual(recentNarrowed(all, ".").paths, [sales, stock, notes]);
  });

  test("clears the highlight, so Enter reads the typed text", () => {
    const lit = pressed(all, "ArrowDown").list;
    const typed = recentNarrowed(lit, "s");
    assert.equal(typed.lit, undefined);
    assert.deepEqual(pressed(typed, "Enter").does, { kind: "typed" });
  });

  test("steps the highlight over the recentNarrowed paths only", () => {
    assert.deepEqual(
      pressed(recentNarrowed(all, "stock"), "ArrowDown", "ArrowDown", "Enter").does,
      {
        kind: "pick",
        path: "/work/data/stock.csv",
      },
    );
  });

  test("closes the list when nothing matches, and Enter reads the typed text", () => {
    const none = recentNarrowed(all, "zzz");
    assert.equal(none.open, false);
    assert.deepEqual(pressed(none, "ArrowDown").does, { kind: "none" });
    assert.deepEqual(pressed(none, "Enter").does, { kind: "typed" });
  });

  test("opens the list again when the text matches again", () => {
    const again = recentNarrowed(recentNarrowed(all, "zzz"), "no");
    assert.equal(again.open, true);
    assert.deepEqual(again.paths, [notes]);
  });

  test("with no text, offers every path", () => {
    assert.deepEqual(recentNarrowed(recentNarrowed(all, "sal"), "").paths, [sales, stock, notes]);
  });

  test("the host's answer is narrowed by what was typed before it came", () => {
    const typed = recentNarrowed(NO_RECENT, "sal");
    const answered = recentAnswered(typed, [sales, stock, notes]);
    assert.deepEqual(answered.paths, [sales]);
    assert.equal(answered.typed, "sal");
    assert.equal(answered.open, true);
    assert.deepEqual(recentNarrowed(answered, "sto").paths, [stock]);
  });

  test("the host's answer offers every path when nothing was typed before it came", () => {
    assert.deepEqual(recentAnswered(NO_RECENT, [sales, stock, notes]), all);
  });

  test("an empty offer stays closed, whatever is typed", () => {
    assert.equal(recentNarrowed(recentOffered([]), "a").open, false);
  });
});

describe("the matched part of a recent path", () => {
  const entry = { path: "/work/data/Sales.csv", shown: "data/Sales.csv" };

  test("is recentMarked in its name", () => {
    assert.deepEqual(recentMarked(entry, "sal"), {
      name: [
        { text: "Sal", hit: true },
        { text: "es.csv", hit: false },
      ],
      folder: [{ text: "data/", hit: false }],
    });
  });

  test("is recentMarked across its folder and its name", () => {
    assert.deepEqual(recentMarked(entry, "A/S"), {
      name: [
        { text: "S", hit: true },
        { text: "ales.csv", hit: false },
      ],
      folder: [
        { text: "dat", hit: false },
        { text: "a/", hit: true },
      ],
    });
  });

  test("is nothing with no text", () => {
    assert.deepEqual(recentMarked(entry, ""), {
      name: [{ text: "Sales.csv", hit: false }],
      folder: [{ text: "data/", hit: false }],
    });
  });

  test("leaves an entry with no folder with no folder", () => {
    assert.deepEqual(recentMarked({ path: "/a.csv", shown: "a.csv" }, "a").folder, []);
  });

  test("Shift+Delete removes the highlighted entry and names its path", () => {
    const { list, does } = pressed(
      recentOffered([a, b, c]),
      "ArrowDown",
      "ArrowDown",
      "Shift+Delete",
    );
    assert.deepEqual(does, { kind: "forget", path: "/work/b.csv" });
    assert.deepEqual(list.paths, [a, c]);
    assert.equal(list.open, true);
  });

  test("Shift+Delete with no highlight does nothing to the list", () => {
    const list = recentOffered([a, b]);
    assert.deepEqual(pressed(list, "Shift+Delete"), { list, does: { kind: "none" } });
    assert.deepEqual(pressed(NO_RECENT, "Shift+Delete").does, { kind: "none" });
  });

  test("Delete and Backspace are the field's own, with a highlight too", () => {
    const lit = pressed(recentOffered([a, b]), "ArrowDown").list;
    assert.deepEqual(pressed(lit, "Delete"), { list: lit, does: { kind: "none" } });
    assert.deepEqual(pressed(lit, "Backspace"), { list: lit, does: { kind: "none" } });
  });

  test("after a removal the highlight is on the next entry", () => {
    const list = pressed(recentOffered([a, b, c]), "ArrowDown", "Shift+Delete").list;
    assert.deepEqual(list.paths, [b, c]);
    assert.equal(list.lit, 0);
  });

  test("after the last entry is recentRemoved the highlight is on the one before", () => {
    const list = pressed(recentOffered([a, b, c]), "ArrowUp", "Shift+Delete").list;
    assert.deepEqual(list.paths, [a, b]);
    assert.equal(list.lit, 1);
  });

  test("the list closes when its one entry is recentRemoved", () => {
    const list = pressed(recentOffered([a]), "ArrowDown", "Shift+Delete").list;
    assert.deepEqual(list.paths, []);
    assert.equal(list.open, false);
    assert.equal(list.lit, undefined);
  });

  test("an entry recentRemoved by its × keeps the highlight on the entry it was on", () => {
    const lit = pressed(recentOffered([a, b, c]), "ArrowDown", "ArrowDown", "ArrowDown").list;
    assert.deepEqual(recentRemoved(lit, 0), { ...lit, offered: [b, c], paths: [b, c], lit: 1 });
    assert.deepEqual(recentRemoved(lit, 2), { ...lit, offered: [a, b], paths: [a, b], lit: 1 });
    const none = recentOffered([a, b]);
    assert.deepEqual(recentRemoved(none, 1), { ...none, offered: [a], paths: [a], lit: undefined });
  });

  test("a recentRemoved path does not come back as the text is typed again", () => {
    const shown = recentNarrowed(recentOffered([a, b, c]), "b");
    const gone = pressed(shown, "ArrowDown", "Shift+Delete").list;
    assert.equal(gone.open, false);
    assert.deepEqual(recentNarrowed(gone, "").paths, [a, c]);
  });
});
