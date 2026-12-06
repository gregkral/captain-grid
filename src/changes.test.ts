/**
 * Which of VS Code's diffs Captain Grid takes as a comparison, and what it names
 * each side: all of the decision behind *Open Changes* on a tabular file, with
 * none of the tab closing or file copying that `extension.ts` does with it.
 */
import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import {
  DiffSides,
  deletedFile,
  diffSide,
  linkedPair,
  takenDiff,
  versionName,
  type DiffSide,
} from "./changes.ts";

const FILE = "/repo/data/orders.xlsx";
const CSV = "/repo/data/orders.csv";
const VIEWER = { "*.xlsx": "captainGrid.viewer", "*.csv": "captainGrid.viewer" };

function file(path: string): DiffSide {
  return { scheme: "file", path, query: "" };
}

function git(path: string, ref: string): DiffSide {
  return { scheme: "git", path, query: JSON.stringify({ path, ref }) };
}

describe("takenDiff", () => {
  test("takes a working tree's changes: the index on the left, the file itself on the right", () => {
    assert.deepEqual(takenDiff(git(FILE, "~"), file(FILE), VIEWER), {
      left: { name: "orders.xlsx (Index)", copied: true },
      right: { name: "orders.xlsx", copied: false },
    });
  });

  test("takes a staged file's changes, HEAD against the index", () => {
    assert.deepEqual(takenDiff(git(FILE, "HEAD"), git(FILE, ""), VIEWER), {
      left: { name: "orders.xlsx (HEAD)", copied: true },
      right: { name: "orders.xlsx (Index)", copied: true },
    });
  });

  test("names a commit by its short hash", () => {
    const hash = "45db898c0ffee1234567890abcdef1234567890a";
    assert.deepEqual(takenDiff(git(FILE, `${hash}^`), git(FILE, hash), VIEWER), {
      left: { name: "orders.xlsx (45db898^)", copied: true },
      right: { name: "orders.xlsx (45db898)", copied: true },
    });
  });

  test("takes two files on disk, each by its own name", () => {
    assert.deepEqual(takenDiff(file("/a/left.csv"), file("/b/right.csv"), VIEWER), {
      left: { name: "left.csv", copied: false },
      right: { name: "right.csv", copied: false },
    });
  });

  test("takes a binary table that no setting names", () => {
    assert.ok(takenDiff(git(FILE, "~"), file(FILE), undefined));
    assert.ok(takenDiff(git(FILE, "~"), file(FILE), { "*.csv": "jupyter-data-wrangler" }));
    const parquet = "/repo/out.parquet";
    assert.ok(takenDiff(git(parquet, "HEAD"), file(parquet), {}));
  });

  test("leaves a text table that no setting names to VS Code", () => {
    assert.equal(takenDiff(git(CSV, "~"), file(CSV), undefined), undefined);
    assert.equal(
      takenDiff(git(CSV, "~"), file(CSV), { "*.xlsx": "captainGrid.viewer" }),
      undefined,
    );
  });

  test("takes a text table that a setting makes Captain Grid's", () => {
    assert.ok(takenDiff(git(CSV, "~"), file(CSV), { "*.csv": "captainGrid.viewer" }));
    assert.ok(takenDiff(git(CSV, "~"), file(CSV), { "*.csv": "captainGrid.textTableViewer" }));
  });

  test("takes a binary table that a setting names either of Captain Grid's view types for", () => {
    assert.ok(takenDiff(git(FILE, "~"), file(FILE), { "*.xlsx": "captainGrid.viewer" }));
    assert.ok(takenDiff(git(FILE, "~"), file(FILE), { "*.xlsx": "captainGrid.textTableViewer" }));
  });

  test("leaves a binary table another editor was made the editor of to VS Code", () => {
    const wrangler = { "*.xlsx": "jupyter-data-wrangler" };
    assert.equal(takenDiff(git(FILE, "~"), file(FILE), wrangler), undefined);
  });

  test("leaves a binary table set to open as text to VS Code", () => {
    assert.equal(takenDiff(git(FILE, "~"), file(FILE), { "*.xlsx": "default" }), undefined);
    assert.equal(takenDiff(git(FILE, "~"), file(FILE), { "**/data/*.xlsx": "default" }), undefined);
  });

  test("leaves a file that is not tabular, whatever its association says", () => {
    const everything = { "*": "captainGrid.viewer" };
    assert.equal(takenDiff(git("/repo/a.ts", "~"), file("/repo/a.ts"), everything), undefined);
  });

  test("reads the association the way VS Code does: by name, or by path when it has a slash", () => {
    assert.ok(takenDiff(git(CSV, "~"), file(CSV), { "{*.tsv,*.csv}": "captainGrid.viewer" }));
    assert.ok(takenDiff(git(CSV, "~"), file(CSV), { "**/data/*.csv": "captainGrid.viewer" }));
    assert.equal(
      takenDiff(git(CSV, "~"), file(CSV), { "**/other/*.csv": "captainGrid.viewer" }),
      undefined,
    );
    assert.ok(takenDiff(git(CSV, "~"), file(CSV), { "orders.cs?": "captainGrid.viewer" }));
  });

  test("matches an association whatever the case of the file's name", () => {
    const upper = "/repo/ORDERS.CSV";
    assert.ok(takenDiff(git(upper, "~"), file(upper), VIEWER));
    const binary = "/repo/ORDERS.XLSX";
    assert.equal(takenDiff(git(binary, "~"), file(binary), { "*.xlsx": "default" }), undefined);
  });
});

describe("deletedFile", () => {
  test("takes the version git kept of a file gone from disk as a comparison against nothing", () => {
    assert.deepEqual(deletedFile(git(FILE, "HEAD"), false), {
      left: { name: "orders.xlsx (HEAD)", copied: true },
      right: "orders.xlsx (Deleted)",
    });
  });

  test("leaves a version of a file still on disk to be viewed", () => {
    assert.equal(deletedFile(git(FILE, "HEAD"), true), undefined);
  });

  test("leaves a file on disk, and anything that is not git's, to be viewed", () => {
    assert.equal(deletedFile(file(FILE), false), undefined);
    assert.equal(deletedFile({ scheme: "vscode-remote", path: FILE, query: "" }, false), undefined);
  });
});

describe("linkedPair", () => {
  test("names a file against its version as a link does: the file twice, and the version's ref", () => {
    assert.deepEqual(linkedPair({ left: git(FILE, "HEAD"), right: file(FILE) }), {
      left: FILE,
      right: FILE,
      refs: { left: "HEAD" },
    });
    assert.deepEqual(linkedPair({ left: git(FILE, "~"), right: git(CSV, "HEAD~1") }), {
      left: FILE,
      right: CSV,
      refs: { left: "~", right: "HEAD~1" },
    });
  });

  test("names nothing for a side a link cannot carry: no side, another scheme, or a ref git could misread", () => {
    assert.equal(linkedPair({ left: git(FILE, "HEAD"), right: undefined }), undefined);
    const remote = { scheme: "vscode-remote", path: FILE, query: "" };
    assert.equal(linkedPair({ left: remote, right: file(FILE) }), undefined);
    assert.equal(linkedPair({ left: git(FILE, ""), right: file(FILE) }), undefined);
    assert.equal(linkedPair({ left: git(FILE, "-o"), right: file(FILE) }), undefined);
  });
});

describe("versionName", () => {
  test("names a file at a version as source control does", () => {
    assert.equal(versionName(FILE, "HEAD"), "orders.xlsx (HEAD)");
    assert.equal(versionName(FILE, "HEAD~2"), "orders.xlsx (HEAD~2)");
    assert.equal(versionName(FILE, "~"), "orders.xlsx (Index)");
    assert.equal(
      versionName(FILE, "0123456789abcdef0123456789abcdef01234567"),
      "orders.xlsx (0123456)",
    );
  });
});

describe("diffSide", () => {
  const drawn = { kind: "unknown", label: "orders.xlsx (Working Tree)" } as const;

  test("a side of a diff that a custom editor draws is one: its tab has no input and names the file", () => {
    assert.equal(diffSide(git(FILE, "~"), drawn), true);
    assert.equal(diffSide(file(FILE), drawn), true);
    const selected = { kind: "unknown", label: "orders.xlsx ↔ orders.csv" } as const;
    assert.equal(diffSide(file(CSV), selected), true);
  });

  test("a tab with no input that does not name the file is not one: Settings, Welcome", () => {
    assert.equal(diffSide(file(FILE), { kind: "unknown", label: "Settings" }), false);
    assert.equal(diffSide(file(FILE), { kind: "unknown", label: "Welcome" }), false);
    assert.equal(diffSide(file(CSV), drawn), false);
  });

  test("a side of a diff whose tab names its sides is one", () => {
    const tab = { kind: "diff", original: git(FILE, "~"), modified: file(FILE) } as const;
    assert.equal(diffSide(file(FILE), tab), true);
    assert.equal(diffSide(git(FILE, "~"), tab), true);
  });

  test("a file that is not in the diff its tab names is not one", () => {
    const tab = { kind: "diff", original: git(FILE, "~"), modified: file(FILE) } as const;
    assert.equal(diffSide(file(CSV), tab), false);
  });

  test("a document opened on its own is not one", () => {
    assert.equal(diffSide(file(FILE), { kind: "file", uri: file(FILE) }), false);
    assert.equal(diffSide(git(FILE, "HEAD"), { kind: "file", uri: git(FILE, "HEAD") }), false);
  });

  test("a document with no tab yet is not one", () => {
    assert.equal(diffSide(file(FILE), undefined), false);
  });
});

describe("DiffSides", () => {
  const TAB = "1\u0000orders.xlsx (Working Tree)";

  function sides() {
    mock.timers.enable({ apis: ["setTimeout"] });
    const alone: DiffSide[] = [];
    return { pairs: new DiffSides<DiffSide>((side) => alone.push(side), 3000), alone };
  }

  test("pairs the second side of a diff with the first", (t) => {
    t.after(() => mock.timers.reset());
    const { pairs, alone } = sides();
    assert.equal(pairs.drawn(TAB, git(FILE, "~")), undefined);
    assert.deepEqual(pairs.drawn(TAB, file(FILE)), { first: git(FILE, "~"), shown: false });
    mock.timers.tick(5000);
    assert.deepEqual(alone, []);
  });

  test("shows a file on disk that waits alone, but never a version git holds", (t) => {
    t.after(() => mock.timers.reset());
    const { pairs, alone } = sides();
    pairs.drawn("a", file(FILE));
    pairs.drawn("b", git(CSV, "~"));
    mock.timers.tick(3000);
    assert.deepEqual(alone, [file(FILE)]);
  });

  test("a late second side gets its first side, and says whether that was shown", (t) => {
    t.after(() => mock.timers.reset());
    const { pairs, alone } = sides();
    pairs.drawn("a", file(CSV));
    pairs.drawn("b", git(FILE, "~"));
    mock.timers.tick(3000);
    assert.deepEqual(pairs.drawn("a", file(FILE)), { first: file(CSV), shown: true });
    assert.deepEqual(pairs.drawn("b", file(FILE)), { first: git(FILE, "~"), shown: false });
    mock.timers.tick(5000);
    assert.deepEqual(alone, [file(CSV)]);
  });

  test("the same side again is a new diff under the same tab name", (t) => {
    t.after(() => mock.timers.reset());
    const { pairs } = sides();
    pairs.drawn(TAB, git(FILE, "~"));
    mock.timers.tick(3000);
    assert.equal(pairs.drawn(TAB, git(FILE, "~")), undefined);
    assert.deepEqual(pairs.drawn(TAB, file(FILE)), { first: git(FILE, "~"), shown: false });
  });

  test("shows nothing after it is disposed", (t) => {
    t.after(() => mock.timers.reset());
    const { pairs, alone } = sides();
    pairs.drawn(TAB, file(FILE));
    pairs.dispose();
    mock.timers.tick(5000);
    assert.deepEqual(alone, []);
  });
});
