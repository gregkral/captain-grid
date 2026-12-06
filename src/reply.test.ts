/**
 * The reply an agent gets back (ADR-0066): what each first result of a tab
 * becomes as version 1 of the contract, and where its file is written and
 * swept from.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Column, Described, Opened } from "./engine/comparison.ts";
import {
  CODES,
  EngineError,
  UNREADABLE_FILE,
  CANCELLED,
  SHEET_NOT_FOUND,
} from "./engine/errors.ts";
import { untrustedFolder } from "./engine/environment.ts";
import type { Viewed } from "./engine/viewer.ts";
import {
  compared,
  comparisonReply,
  failureReply,
  notInGit,
  REPLY_LIFETIME,
  sweepReplies,
  viewed,
  viewReply,
  writeReply,
} from "./reply.ts";

const LINK = "vscode://gregkral.captain-grid/compare?left=%252Fa.csv&right=%252Fb.csv";

/** A column of the both-sides layout, holding the cell values a reply must never carry. */
function column(key: string, more: Partial<Column> = {}): Column {
  return {
    key,
    name: key,
    left_name: key,
    right_name: key,
    left_index: 0,
    right_index: 0,
    status: "unchanged",
    ignored: false,
    left_longest: ["SECRET-LEFT"],
    right_longest: ["SECRET-RIGHT"],
    left_type: "text",
    right_type: "text",
    left_unreadable: null,
    right_unreadable: null,
    ...more,
  };
}

function opened(more: Partial<Opened> = {}): Opened {
  return {
    columns: [
      column("id"),
      column("price"),
      column("note", { status: "added", left_name: null, left_index: null, left_type: null }),
      column("old", { status: "removed", right_name: null, right_index: null, right_type: null }),
      column("blob", { left_unreadable: "a binary column has no text form" }),
    ],
    key: { columns: ["id"], origin: "proposed" },
    summary: {
      unchanged: 7,
      changed: 2,
      added: 1,
      removed: 3,
      rows: 13,
      added_columns: 1,
      removed_columns: 1,
      unreadable_columns: 1,
      column_differences: { price: { changed: 2, minor: 1 } },
    },
    profile: {} as Opened["profile"],
    dropped: { key: [], ignored: [] },
    files: {} as Opened["files"],
    ...more,
  };
}

const VIEWED: Viewed = {
  columns: [
    { key: "c0", name: "id", type: "integer", longest: ["SECRET-1"], unreadable: null },
    { key: "c1", name: "city", type: "text", longest: ["SECRET-Köln"], unreadable: null },
  ],
  rows: 42,
  file: {} as Viewed["file"],
};

describe("comparisonReply", () => {
  test("carries the summary's counts, each column's counts, and the key with its origin", () => {
    assert.deepEqual(comparisonReply(LINK, opened()), {
      version: 1,
      kind: "comparison",
      link: LINK,
      summary: {
        rows: 13,
        unchanged: 7,
        changed: 2,
        added: 1,
        removed: 3,
        columns: { price: { changed: 2, minor: 1 } },
        added_columns: ["note"],
        removed_columns: ["old"],
        unreadable_columns: ["blob"],
      },
      key: { columns: ["id"], origin: "proposed" },
    });
  });

  test("says a key the user chose was chosen", () => {
    const reply = comparisonReply(LINK, opened({ key: { columns: ["id"], origin: "chosen" } }));
    assert.deepEqual(reply.key, { columns: ["id"], origin: "chosen" });
  });

  test("names a column unreadable on the right side only", () => {
    const reply = comparisonReply(
      LINK,
      opened({ columns: [column("id"), column("raw", { right_unreadable: "no text form" })] }),
    );
    assert.deepEqual(reply.summary.unreadable_columns, ["raw"]);
  });

  test("holds no cell value", () => {
    assert.doesNotMatch(JSON.stringify(comparisonReply(LINK, opened())), /SECRET/);
  });
});

describe("viewReply", () => {
  test("carries the row and column counts and each column's name and type", () => {
    assert.deepEqual(viewReply(LINK, VIEWED), {
      version: 1,
      kind: "view",
      link: LINK,
      rows: 42,
      column_count: 2,
      columns: [
        { name: "id", type: "integer" },
        { name: "city", type: "text" },
      ],
    });
  });

  test("holds no cell value", () => {
    assert.doesNotMatch(JSON.stringify(viewReply(LINK, VIEWED)), /SECRET/);
  });
});

describe("failureReply", () => {
  for (const code of CODES) {
    test(`carries ${code} and the engine's sentence`, () => {
      const failure = new EngineError(code, "Captain Grid cannot read a.csv.", {
        fingerprint: { error: "SECRET" },
      });
      assert.deepEqual(failureReply(failure), {
        version: 1,
        error: { code, message: "Captain Grid cannot read a.csv." },
      });
    });
  }
});

describe("a first read", () => {
  test("that read the files is the tab's reply", () => {
    assert.deepEqual(compared(LINK, { read: opened() }), comparisonReply(LINK, opened()));
    assert.deepEqual(viewed(LINK, { read: VIEWED }), viewReply(LINK, VIEWED));
  });

  test("that failed is the failure", () => {
    const failure = new EngineError(UNREADABLE_FILE, "Captain Grid cannot read a.csv.");
    assert.deepEqual(viewed(LINK, { failed: failure }), failureReply(failure));
  });

  test("in a folder that is not trusted carries its code and sentence, and nothing else", () => {
    const failure = untrustedFolder();
    const expected = {
      version: 1,
      error: {
        code: "untrusted_folder",
        message:
          "This folder is not trusted. Ask the user to trust it (Manage Workspace Trust), then try again.",
      },
    };
    assert.deepEqual(viewed(LINK, { failed: failure }), expected);
    assert.deepEqual(compared(LINK, { failed: failure }), expected);
  });

  test("of a tab closed first is a cancel, in both kinds of tab", () => {
    for (const reply of [compared(LINK, { closed: true }), viewed(LINK, { closed: true })]) {
      assert.ok("error" in reply);
      assert.equal(reply.error.code, CANCELLED);
    }
  });
});

/** A workbook read on `sheet`, or on its first sheet where it has no sheet called `missing`. */
function workbook(sheet: string, missing: string | null = null): Described {
  return {
    format: "xlsx",
    sheets: ["Orders", "Customers"],
    sheet,
    missing_sheet: missing,
    delimiter: null,
    detected_delimiter: null,
    encoding: null,
    detected_encoding: null,
    header_row: 0,
    headed: true,
    unsplit: false,
  };
}

describe("what an agent asked for", () => {
  const PAIR = { left: "/data/old.xlsx", right: "/data/new.xlsx" };

  test("is the reply, where the comparison has the key and the sheet asked for", () => {
    const read = opened({
      key: { columns: ["id"], origin: "chosen" },
      files: { left: workbook("Customers"), right: workbook("Customers") },
    });
    const asked = { compare: PAIR, key: ["id"], sheet: "Customers" };
    assert.deepEqual(compared(LINK, { read }, asked), comparisonReply(LINK, read));
  });

  test("is a failure naming each key column the files do not both have", () => {
    const read = opened({ dropped: { key: ["sku", "region"], ignored: [] } });
    const reply = compared(LINK, { read }, { compare: PAIR, key: ["id", "sku", "region"] });
    assert.ok("error" in reply);
    assert.equal(reply.error.code, "key_not_found");
    assert.match(reply.error.message, /sku and region/);
    assert.match(reply.error.message, /old\.xlsx and new\.xlsx/);
  });

  test("is a failure in the engine's words where a workbook has no such sheet", () => {
    const read = opened({
      files: { left: workbook("Customers"), right: workbook("Orders", "Customers") },
    });
    const reply = compared(LINK, { read }, { compare: PAIR, sheet: "Customers" });
    assert.deepEqual(reply, {
      version: 1,
      error: {
        code: SHEET_NOT_FOUND,
        message: "new.xlsx has no sheet called Customers. It has Orders, Customers.",
      },
    });
  });

  test("is a failure where a viewer's workbook has no such sheet", () => {
    const read = { ...VIEWED, file: workbook("Orders", "Q3") };
    const reply = viewed(LINK, { read }, { view: "/data/book.xlsx", sheet: "Q3" });
    assert.ok("error" in reply);
    assert.equal(reply.error.code, SHEET_NOT_FOUND);
    assert.match(reply.error.message, /^book\.xlsx has no sheet called Q3\./);
  });

  test("is a failure where a viewer already open on another sheet could not read the one asked for", () => {
    const read = { ...VIEWED, file: workbook("Orders") };
    const reply = viewed(LINK, { read }, { view: "/data/book.xlsx", sheet: "Customers" });
    assert.ok("error" in reply);
    assert.equal(reply.error.code, UNREADABLE_FILE);
    assert.match(reply.error.message, /sheet Customers of book\.xlsx\. The tab shows Orders/);
  });

  test("names a side at a git version as source control does", () => {
    const read = opened({ dropped: { key: ["sku"], ignored: [] } });
    const asked = {
      compare: { left: "/repo/out.csv", right: "/repo/out.csv" },
      refs: { left: "HEAD" },
      key: ["sku"],
    };
    const reply = compared(LINK, { read }, asked);
    assert.ok("error" in reply);
    assert.match(reply.error.message, /not in both out\.csv \(HEAD\) and out\.csv,/);
  });

  test("is a failure that says so where git holds no such file at the ref", () => {
    const reply = notInGit("/repo/out.csv", "HEAD~3");
    assert.equal(reply.version, 1);
    assert.equal(reply.error.code, "not_in_git");
    assert.match(reply.error.message, /^git holds no out\.csv at HEAD~3\./);
    assert.match(reply.error.message, /compare/);
  });

  test("is not a failure where a sheet remembered by the user, not asked for, has gone", () => {
    const read = { ...VIEWED, file: workbook("Orders", "Q3") };
    assert.deepEqual(viewed(LINK, { read }, { view: "/data/book.xlsx" }), viewReply(LINK, read));
  });
});

describe("writeReply", () => {
  test("writes the reply as JSON to a file named by its id, the folder made if need be", async () => {
    const folder = join(mkdtempSync(join(tmpdir(), "replies-")), "replies");
    const id = "0b5c1b0e-6c2b-4f1e-9f5d-2a3b4c5d6e7f";
    await writeReply(folder, id, viewReply(LINK, VIEWED));
    assert.deepEqual(readdirSync(folder), [`${id}.json`]);
    assert.deepEqual(
      JSON.parse(readFileSync(join(folder, `${id}.json`), "utf8")),
      viewReply(LINK, VIEWED),
    );
  });
});

describe("sweepReplies", () => {
  test("deletes the replies older than their lifetime and keeps the rest", async () => {
    const folder = mkdtempSync(join(tmpdir(), "replies-"));
    const now = Date.now();
    writeFileSync(join(folder, "old.json"), "{}");
    writeFileSync(join(folder, "new.json"), "{}");
    const old = (now - REPLY_LIFETIME - 1000) / 1000;
    utimesSync(join(folder, "old.json"), old, old);
    await sweepReplies(folder, now);
    assert.deepEqual(readdirSync(folder), ["new.json"]);
  });

  test("does nothing where no reply was ever written", async () => {
    await sweepReplies(join(tmpdir(), "no-such-replies-folder"), Date.now());
  });
});
