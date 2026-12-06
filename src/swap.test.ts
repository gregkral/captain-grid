/**
 * The swap decision: a comparison's side pointed at the path the user typed.
 *
 * Asked about a pair, a side and a text, with what is on disk and what is
 * remembered handed in, and read by what it answers: the new pair and the
 * profile it starts with, the path in force kept, or a refusal's words.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { ComparisonPaths, Described, Profile } from "./engine/comparison.ts";
import {
  browsing,
  browsingNew,
  browsingViewer,
  choose,
  exchange,
  paired,
  pointViewer,
  swap,
  swappable,
  switchSheet,
} from "./swap.ts";
import { TABULAR } from "./selection.ts";
import { rememberedProfile } from "./view/profile.ts";
import type { Choosing, Exchanging, OnDisk, Pointing, Switching, Viewing } from "./swap.ts";

const PAIR: ComparisonPaths = { left: "/work/orders/v2.xlsx", right: "/work/orders/v3.xlsx" };

/** What is on disk: these files, and the folders that hold them. */
function disk(...files: string[]): (path: string) => OnDisk {
  return (path) => {
    if (files.includes(path)) {
      return "file";
    }
    return files.some((file) => file.startsWith(`${path}/`)) ? "folder" : "missing";
  };
}

/** A profile as the host keeps one for a pair. */
const KEPT = {
  version: 2,
  profile: {
    key: ["id"],
    ignored: ["note"],
    rules: { case_only: true },
    epsilon: 0,
    spine: "left",
    origin: "chosen",
  },
};

/** The profile the comparison on screen is under: a key the user chose, and a column ignored. */
const IN_FORCE: Profile = {
  key: ["order"],
  ignored: ["stamp"],
  rules: { trim: true },
  epsilon: 0.5,
  spine: "right",
  origin: "chosen",
  left: { sheet: "Orders", delimiter: null, encoding: null, header_row: 0 },
  right: { sheet: null, delimiter: ";", encoding: "latin-1", header_row: 0 },
};

/** IN_FORCE as the new pair starts with it, swapping the right side: without that side's source. */
const { right: _right, ...CARRIED } = IN_FORCE;

/** Ask the decision, with the pair above and v4 beside it unless said otherwise. */
function asked(over: Partial<Pointing>) {
  return swap({
    paths: PAIR,
    side: "right",
    text: "",
    onDisk: disk("/work/orders/v2.xlsx", "/work/orders/v3.xlsx", "/work/orders/v4.xlsx"),
    inForce: IN_FORCE,
    dropped: { key: [], ignored: [] },
    remembered: () => undefined,
    home: "/home/me",
    ...over,
  });
}

describe("pointing a side at a typed path", () => {
  test("a name is found beside that side's current file", () => {
    assert.deepEqual(asked({ text: "v4.xlsx" }), {
      kind: "swapped",
      paths: { left: "/work/orders/v2.xlsx", right: "/work/orders/v4.xlsx" },
      profile: CARRIED,
    });
  });

  test("a relative path is found from that side's folder, and not the other's", () => {
    const pair = { left: "/work/a/v2.xlsx", right: "/work/b/v3.xlsx" };
    const answer = asked({
      paths: pair,
      side: "left",
      text: "../b/v3.xlsx",
      onDisk: disk("/work/a/v2.xlsx", "/work/b/v3.xlsx"),
    });
    assert.deepEqual(answer.kind === "swapped" && answer.paths, {
      left: "/work/b/v3.xlsx",
      right: "/work/b/v3.xlsx",
    });
  });

  test("an absolute path is taken as it is", () => {
    const answer = asked({ text: "/elsewhere/v9.csv", onDisk: disk("/elsewhere/v9.csv") });
    assert.deepEqual(answer.kind === "swapped" && answer.paths.right, "/elsewhere/v9.csv");
  });

  test("a path from home is found from home", () => {
    const answer = asked({ text: "~/v9.csv", onDisk: disk("/home/me/v9.csv") });
    assert.deepEqual(answer.kind === "swapped" && answer.paths.right, "/home/me/v9.csv");
  });

  test("a pasted path keeps nothing of the quotes or spaces around it", () => {
    const answer = asked({ text: `  "/work/orders/v4.xlsx" ` });
    assert.deepEqual(answer.kind === "swapped" && answer.paths.right, "/work/orders/v4.xlsx");
  });

  test("the same file on both sides is a pair like any other", () => {
    const answer = asked({ text: "v2.xlsx" });
    assert.deepEqual(answer.kind === "swapped" && answer.paths, {
      left: "/work/orders/v2.xlsx",
      right: "/work/orders/v2.xlsx",
    });
  });
});

describe("what a new pair starts with", () => {
  test("a pair never compared carries the roles in force, the key the user chose among them", () => {
    const answer = asked({ text: "v4.xlsx" });
    assert.deepEqual(answer.kind === "swapped" && answer.profile, CARRIED);
  });

  test("how the swapped side was read is not carried, and how the other side is read is", () => {
    const answer = asked({ side: "left", text: "v4.xlsx" });
    const { left: _left, ...carried } = IN_FORCE;
    assert.deepEqual(answer.kind === "swapped" && answer.profile, carried);
  });

  test("a role the old layout could not place is carried, as an apply would remember it", () => {
    const answer = asked({ text: "v4.xlsx", dropped: { key: ["region"], ignored: ["memo"] } });
    assert.deepEqual(answer.kind === "swapped" && answer.profile, {
      ...CARRIED,
      key: ["order", "region"],
      ignored: ["stamp", "memo"],
    });
  });

  test("a chosen key the old layout dropped whole is carried, not taken for a choice of none", () => {
    const keyless: Profile = { ...IN_FORCE, key: [] };
    const answer = asked({
      text: "v4.xlsx",
      inForce: keyless,
      dropped: { key: ["order"], ignored: [] },
    });
    assert.deepEqual(answer.kind === "swapped" && answer.profile, CARRIED);
  });

  test("a key the engine proposed is not carried, so it is proposed again for the new pair", () => {
    const proposed: Profile = { ...IN_FORCE, origin: "proposed" };
    const answer = asked({ text: "v4.xlsx", inForce: proposed });
    // No `origin` is a pair nobody has chosen a key for, which the engine proposes one for.
    assert.deepEqual(answer.kind === "swapped" && answer.profile, {
      key: [],
      ignored: ["stamp"],
      rules: { trim: true },
      epsilon: 0.5,
      spine: "right",
      left: { sheet: "Orders", delimiter: null, encoding: null, header_row: 0 },
    });
  });

  test("a chosen absence of any key is carried as the choice it is", () => {
    const keyless: Profile = { ...IN_FORCE, key: [] };
    const answer = asked({ text: "v4.xlsx", inForce: keyless });
    assert.deepEqual(answer.kind === "swapped" && answer.profile, { ...CARRIED, key: [] });
  });

  test("a pair compared before starts with the profile remembered for it, not the roles in force", () => {
    const asks: ComparisonPaths[] = [];
    const answer = asked({
      text: "v4.xlsx",
      remembered: (paths) => {
        asks.push(paths);
        return paths.right === "/work/orders/v4.xlsx" ? rememberedProfile(KEPT) : undefined;
      },
    });
    assert.deepEqual(answer.kind === "swapped" && answer.profile, KEPT.profile);
    assert.deepEqual(asks, [{ left: "/work/orders/v2.xlsx", right: "/work/orders/v4.xlsx" }]);
  });

  test("what was remembered for the old pair is not what the new one starts with", () => {
    const answer = asked({
      text: "v4.xlsx",
      remembered: (paths) => (paths.right === PAIR.right ? rememberedProfile(KEPT) : undefined),
    });
    assert.deepEqual(answer.kind === "swapped" && answer.profile, CARRIED);
  });
});

describe("keeping the path in force", () => {
  test("an empty field puts the path in force back", () => {
    assert.deepEqual(asked({ text: "" }), { kind: "kept" });
    assert.deepEqual(asked({ text: "   " }), { kind: "kept" });
  });

  test("the path already in force is nothing to read again", () => {
    assert.deepEqual(asked({ text: "/work/orders/v3.xlsx" }), { kind: "kept" });
    assert.deepEqual(asked({ text: "./v3.xlsx" }), { kind: "kept" });
  });
});

describe("refusing a path", () => {
  test("a path with nothing at it is refused, naming where it looked", () => {
    assert.deepEqual(asked({ text: "v5.xlsx" }), {
      kind: "refused",
      reason: "There is no file at /work/orders/v5.xlsx.",
    });
  });

  test("a folder is refused, and told to name a file in it", () => {
    assert.deepEqual(asked({ text: "/work" }), {
      kind: "refused",
      reason: "/work is a folder. Type the path of a file in it.",
    });
  });

  test("a file Captain Grid does not read is refused, and told what it does read", () => {
    const answer = asked({ text: "notes.txt", onDisk: disk("/work/orders/notes.txt") });
    assert.equal(answer.kind, "refused");
    assert.match(
      answer.kind === "refused" ? answer.reason : "",
      /^Captain Grid does not read \.txt files\. It reads \.csv, \.tsv, .*\.parquet/,
    );
  });

  test("a file with no extension is refused the same way", () => {
    const answer = asked({ text: "README", onDisk: disk("/work/orders/README") });
    assert.match(
      answer.kind === "refused" ? answer.reason : "",
      /^Captain Grid does not read files with no extension\. It reads \.csv/,
    );
  });

  test("a side with no file of its own is refused, whatever was typed", () => {
    for (const paths of [
      { ...PAIR, names: { left: "orders (HEAD)", right: "v3.xlsx" } },
      { left: "/work/orders/v2.xlsx", right: null, names: { left: "v2", right: "v2 (Deleted)" } },
    ]) {
      assert.deepEqual(asked({ paths, text: "v4.xlsx" }), {
        kind: "refused",
        reason: "This side is not a file on disk, so it cannot be pointed at another.",
      });
    }
  });
});

describe("which sides can be pointed elsewhere", () => {
  test("both sides of a pair of files", () => {
    assert.equal(swappable(PAIR, "left"), true);
    assert.equal(swappable(PAIR, "right"), true);
  });

  test("neither side of a pair named for where it was taken", () => {
    // Snapshots, and both sides of *Open Changes*, are named rather than pathed.
    const named = { ...PAIR, names: { left: "df (frame 3)", right: "df (frame 9)" } };
    assert.equal(swappable(named, "left"), false);
    assert.equal(swappable(named, "right"), false);
  });

  test("not a side with no file", () => {
    assert.equal(swappable({ left: null, right: "/work/v3.xlsx" }, "left"), false);
  });

  test("the file side of a snapshot and a file, but not the snapshot side", () => {
    const mixed: ComparisonPaths = {
      left: "/tmp/cg/df-1.parquet",
      right: "/work/orders/raw.parquet",
      names: { left: "df · orders.ipynb [7]", right: "raw.parquet" },
      snapshots: { left: true, right: false },
    };
    assert.equal(swappable(mixed, "left"), false);
    assert.equal(swappable(mixed, "right"), true);
  });
});

describe("browsing for a side's file", () => {
  test("starts in the folder of that side's file", () => {
    assert.equal(browsing(PAIR, "right")?.from, "/work/orders");
    assert.equal(browsing({ ...PAIR, left: "/elsewhere/v1.csv" }, "left")?.from, "/elsewhere");
  });

  test("asks for one file, named for its side", () => {
    const asked = browsing(PAIR, "left");
    assert.equal(asked?.canSelectMany, false);
    assert.equal(asked?.title, "Compare on the left");
    assert.equal(browsing(PAIR, "right")?.title, "Compare on the right");
  });

  test("offers the files Captain Grid reads first, and every file after", () => {
    // Every file too, so a file picked that Captain Grid does not read is refused in
    // words, as a typed one is, rather than being unpickable without a reason.
    const filters = browsing(PAIR, "right")?.filters;
    assert.deepEqual(Object.values(filters ?? {}), [
      TABULAR.map((extension) => extension.slice(1)),
      ["*"],
    ]);
  });

  test("is not offered on a side that cannot be pointed elsewhere", () => {
    const named = { ...PAIR, names: { left: "df (frame 3)", right: "df (frame 9)" } };
    assert.equal(browsing(named, "left"), undefined);
    assert.equal(browsing({ left: null, right: "/work/v3.xlsx" }, "left"), undefined);
  });
});

/** Ask what choosing a side of a new comparison comes to, from a workspace at /work. */
function chosenFor(over: Partial<Choosing>) {
  return choose({
    chosen: {},
    side: "left",
    text: "",
    onDisk: disk("/work/orders/v2.xlsx", "/work/orders/v3.xlsx", "/work/orders/notes.txt"),
    workspace: "/work",
    home: "/home/me",
    ...over,
  });
}

describe("choosing a side of a new comparison", () => {
  test("a relative path in an empty side is found from the first workspace folder", () => {
    assert.deepEqual(chosenFor({ text: "orders/v2.xlsx" }), {
      kind: "chosen",
      chosen: { left: "/work/orders/v2.xlsx" },
    });
  });

  test("a relative path with no workspace folder open is refused in words", () => {
    assert.deepEqual(chosenFor({ text: "orders/v2.xlsx", workspace: undefined }), {
      kind: "refused",
      reason: "No folder is open to find orders/v2.xlsx from. Type the whole path.",
    });
  });

  test("an absolute path, or one from home, is taken as it is", () => {
    assert.deepEqual(chosenFor({ text: "/work/orders/v3.xlsx", workspace: undefined }), {
      kind: "chosen",
      chosen: { left: "/work/orders/v3.xlsx" },
    });
    const home = disk("/home/me/v1.csv");
    assert.deepEqual(chosenFor({ text: "~/v1.csv", onDisk: home }), {
      kind: "chosen",
      chosen: { left: "/home/me/v1.csv" },
    });
  });

  test("a chosen side keeps the other side's choice", () => {
    assert.deepEqual(
      chosenFor({
        chosen: { left: "/work/orders/v2.xlsx" },
        side: "right",
        text: "orders/v3.xlsx",
      }),
      { kind: "chosen", chosen: { left: "/work/orders/v2.xlsx", right: "/work/orders/v3.xlsx" } },
    );
  });

  test("a filled side found again from the folder of its file", () => {
    assert.deepEqual(chosenFor({ chosen: { left: "/work/orders/v2.xlsx" }, text: "v3.xlsx" }), {
      kind: "chosen",
      chosen: { left: "/work/orders/v3.xlsx" },
    });
  });

  test("an empty field keeps the side as it was: empty stays empty, and filled stays filled", () => {
    assert.deepEqual(chosenFor({ text: "  " }), { kind: "kept" });
    assert.deepEqual(chosenFor({ chosen: { left: "/work/orders/v2.xlsx" }, text: "" }), {
      kind: "kept",
    });
  });

  test("the file already chosen is kept", () => {
    assert.deepEqual(
      chosenFor({ chosen: { left: "/work/orders/v2.xlsx" }, text: "/work/orders/v2.xlsx" }),
      { kind: "kept" },
    );
  });

  test("the same file may be chosen on both sides", () => {
    assert.deepEqual(
      chosenFor({
        chosen: { left: "/work/orders/v2.xlsx" },
        side: "right",
        text: "orders/v2.xlsx",
      }),
      { kind: "chosen", chosen: { left: "/work/orders/v2.xlsx", right: "/work/orders/v2.xlsx" } },
    );
  });

  test("a missing path, a folder or a file Captain Grid does not read is refused as a swap is", () => {
    assert.deepEqual(chosenFor({ text: "orders/v9.xlsx" }), {
      kind: "refused",
      reason: "There is no file at /work/orders/v9.xlsx.",
    });
    assert.deepEqual(chosenFor({ text: "orders" }), {
      kind: "refused",
      reason: "/work/orders is a folder. Type the path of a file in it.",
    });
    const refused = chosenFor({ text: "orders/notes.txt" });
    assert.equal(refused.kind, "refused");
    assert.match(
      refused.kind === "refused" ? refused.reason : "",
      /^Captain Grid does not read \.txt files\./,
    );
  });
});

describe("a new comparison's pair", () => {
  test("is none until both sides are chosen", () => {
    assert.equal(paired({}), undefined);
    assert.equal(paired({ left: "/work/v2.xlsx" }), undefined);
    assert.equal(paired({ right: "/work/v3.xlsx" }), undefined);
  });

  test("is the two files once both are", () => {
    assert.deepEqual(paired({ left: "/work/v2.xlsx", right: "/work/v3.xlsx" }), {
      left: "/work/v2.xlsx",
      right: "/work/v3.xlsx",
    });
  });
});

describe("browsing for a side of a new comparison", () => {
  test("starts in the first workspace folder while the side is empty", () => {
    assert.equal(browsingNew({}, "left", "/work", "/home/me").from, "/work");
  });

  test("starts at home with no workspace folder open", () => {
    assert.equal(browsingNew({}, "right", undefined, "/home/me").from, "/home/me");
  });

  test("starts in the folder of the side's file once it has one", () => {
    const chosen = { left: "/elsewhere/v1.csv" };
    assert.equal(browsingNew(chosen, "left", "/work", "/home/me").from, "/elsewhere");
    assert.equal(browsingNew(chosen, "right", "/work", "/home/me").from, "/work");
  });

  test("asks for one file, named for its side, as a swap's dialog does", () => {
    const { from: _from, ...asked } = browsingNew({}, "right", "/work", "/home/me");
    const { from: _swapFrom, ...swapped } = browsing(PAIR, "right")!;
    assert.deepEqual(asked, swapped);
  });
});

/** A viewer pointed at `text`: one on `v2.xlsx` unless told otherwise. */
function viewedFor(over: Partial<Viewing>) {
  return pointViewer({
    current: "/work/orders/v2.xlsx",
    text: "",
    onDisk: disk("/work/orders/v2.xlsx", "/work/orders/v3.xlsx", "/work/orders/notes.txt"),
    workspace: "/work",
    home: "/home/me",
    ...over,
  });
}

describe("pointing a viewer at a typed path", () => {
  test("a name is found beside the file on screen", () => {
    assert.deepEqual(viewedFor({ text: "v3.xlsx" }), {
      kind: "chosen",
      path: "/work/orders/v3.xlsx",
    });
  });

  test("a relative path in a viewer with no file yet is found from the first workspace folder", () => {
    assert.deepEqual(viewedFor({ current: undefined, text: "orders/v3.xlsx" }), {
      kind: "chosen",
      path: "/work/orders/v3.xlsx",
    });
  });

  test("a relative path with no file and no workspace folder is refused in words", () => {
    assert.deepEqual(viewedFor({ current: undefined, text: "v3.xlsx", workspace: undefined }), {
      kind: "refused",
      reason: "No folder is open to find v3.xlsx from. Type the whole path.",
    });
  });

  test("an absolute path, or one from home, is taken as it is, and pasted quotes go", () => {
    assert.deepEqual(viewedFor({ current: undefined, text: ' "/work/orders/v3.xlsx" ' }), {
      kind: "chosen",
      path: "/work/orders/v3.xlsx",
    });
    assert.deepEqual(viewedFor({ text: "~/v1.csv", onDisk: disk("/home/me/v1.csv") }), {
      kind: "chosen",
      path: "/home/me/v1.csv",
    });
  });

  test("an empty field, or the file already on screen, reads nothing", () => {
    assert.deepEqual(viewedFor({ text: " " }), { kind: "kept" });
    assert.deepEqual(viewedFor({ current: undefined, text: "" }), { kind: "kept" });
    assert.deepEqual(viewedFor({ text: "v2.xlsx" }), { kind: "kept" });
  });

  test("a missing path, a folder or a file Captain Grid does not read is refused as a swap is", () => {
    assert.deepEqual(viewedFor({ text: "v9.xlsx" }), {
      kind: "refused",
      reason: "There is no file at /work/orders/v9.xlsx.",
    });
    assert.deepEqual(viewedFor({ text: ".." }), {
      kind: "refused",
      reason: "/work is a folder. Type the path of a file in it.",
    });
    const refused = viewedFor({ text: "notes.txt" });
    assert.match(
      refused.kind === "refused" ? refused.reason : "",
      /^Captain Grid does not read \.txt files\./,
    );
  });
});

describe("browsing for a viewer's file", () => {
  test("starts in the folder of the file on screen", () => {
    assert.equal(browsingViewer("/elsewhere/v1.csv", "/work", "/home/me").from, "/elsewhere");
  });

  test("starts in the first workspace folder with no file yet, and at home with none open", () => {
    assert.equal(browsingViewer(undefined, "/work", "/home/me").from, "/work");
    assert.equal(browsingViewer(undefined, undefined, "/home/me").from, "/home/me");
  });

  test("asks for one file to view, offering the files Captain Grid reads first", () => {
    const { from: _from, ...asked } = browsingViewer(undefined, "/work", "/home/me");
    const { from: _swapFrom, ...swapped } = browsing(PAIR, "left")!;
    assert.deepEqual(asked, { ...swapped, title: "View a file" });
  });
});

describe("putting a side on another sheet", () => {
  /** A workbook of three sheets, read on `sheet`, or on the first for a pick it has none of. */
  function book(sheet: string, missing: string | null = null): Described {
    return {
      format: "xlsx",
      sheets: ["Orders", "Customers", "Notes"],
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

  const CSV: Described = {
    format: "csv",
    sheets: [],
    sheet: null,
    missing_sheet: null,
    delimiter: ";",
    detected_delimiter: ";",
    encoding: null,
    detected_encoding: "utf-8",
    header_row: 0,
    headed: true,
    unsplit: false,
  };

  /** Both sides on Orders, under a key the user chose there. */
  const ON_ORDERS: Profile = {
    ...IN_FORCE,
    left: { sheet: "Orders", delimiter: null, encoding: null, header_row: 0 },
    right: { sheet: "Orders", delimiter: null, encoding: null, header_row: 0 },
  };

  /** Ask the decision, the left side pressed to Customers unless said otherwise. */
  function switched(over: Partial<Switching>) {
    return switchSheet({
      inForce: ON_ORDERS,
      files: { left: book("Orders"), right: book("Orders") },
      side: "left",
      sheet: "Customers",
      remembered: () => undefined,
      ...over,
    });
  }

  test("a pair of sheets nothing is kept for starts with no roles, so the engine proposes a key", () => {
    assert.deepEqual(switched({}), {
      kind: "switched",
      profile: {
        key: [],
        ignored: [],
        rules: ON_ORDERS.rules,
        spine: "left",
        left: { sheet: "Customers", delimiter: null, encoding: null, header_row: 0 },
        right: ON_ORDERS.right,
      },
    });
  });

  test("a pair of sheets compared before starts with what was kept for it", () => {
    const asks: unknown[] = [];
    const answer = switched({
      remembered: (sheets) => {
        asks.push(sheets);
        return sheets.left === "Customers" ? KEPT : undefined;
      },
    });
    assert.deepEqual(answer, {
      kind: "switched",
      profile: {
        ...KEPT.profile,
        left: { sheet: "Customers", delimiter: null, encoding: null, header_row: 0 },
        right: ON_ORDERS.right,
      },
    });
    assert.deepEqual(asks, [{ left: "Customers", right: "Orders" }]);
  });

  test("the other side is read as it is, and a csv keeps its delimiter", () => {
    const inForce: Profile = {
      ...ON_ORDERS,
      right: { sheet: null, delimiter: ";", encoding: "latin-1", header_row: 0 },
    };
    const answer = switched({ inForce, files: { left: book("Orders"), right: CSV } });
    assert.deepEqual(answer.kind === "switched" && answer.profile.right, inForce.right);
  });

  test("the sheet on screen, or one the workbook has none of, reads nothing", () => {
    assert.deepEqual(switched({ sheet: "Orders" }), { kind: "kept" });
    assert.deepEqual(switched({ sheet: "Summary" }), { kind: "kept" });
    assert.deepEqual(switched({ files: { left: CSV, right: book("Orders") } }), { kind: "kept" });
  });

  test("a remembered sheet that has gone is kept until another tab is pressed", () => {
    const files = { left: book("Orders", "Summary"), right: book("Orders") };
    // The first sheet's tab, lit for the pick that has gone, is the one on screen.
    assert.deepEqual(switched({ files, sheet: "Orders" }), { kind: "kept" });
    const asks: unknown[] = [];
    switched({ files, remembered: (sheets) => void asks.push(sheets) });
    assert.deepEqual(asks, [{ left: "Customers", right: "Orders" }]);
  });

  test("the pair of sheets is asked by what the other side's source named, where it has gone", () => {
    const files = { left: book("Orders"), right: book("Orders", "Summary") };
    const asks: unknown[] = [];
    switched({ files, remembered: (sheets) => void asks.push(sheets) });
    assert.deepEqual(asks, [{ left: "Customers", right: "Summary" }]);
  });
});

describe("exchanging the sides", () => {
  /** A workbook on the left on its second sheet, a csv on the right with its own delimiter. */
  const APPLIED: Profile = {
    ...IN_FORCE,
    origin: "proposed",
    left: { sheet: "Orders", delimiter: null, encoding: null, header_row: 2 },
    right: { sheet: null, delimiter: ";", encoding: "latin-1", header_row: 0 },
  };
  const WIDTHS = { order: 220, stamp: 60 };

  /** Ask the decision about PAIR under APPLIED, unless said otherwise. */
  function exchangedTab(over: Partial<Exchanging> = {}) {
    return exchange({ paths: PAIR, applied: APPLIED, widths: WIDTHS, split: 0.25, ...over });
  }

  test("a file pair puts each path, source and sheet on the other side", () => {
    const answer = exchangedTab();
    assert.deepEqual(answer.paths, { left: PAIR.right, right: PAIR.left });
    assert.deepEqual(answer.applied.left, APPLIED.right);
    assert.deepEqual(answer.applied.right, APPLIED.left);
    assert.equal(answer.applied.right.sheet, "Orders", "the workbook keeps its sheet");
  });

  test("each file keeps its share of the room, and the columns their widths", () => {
    const answer = exchangedTab();
    assert.equal(answer.split, 0.75);
    assert.deepEqual(answer.widths, WIDTHS);
  });

  test("the roles stay, and a proposed key stays proposed, a chosen one chosen", () => {
    const { left: _left, right: _right, ...roles } = exchangedTab().applied;
    const { left: _l, right: _r, ...before } = APPLIED;
    assert.deepEqual(roles, before);
    const chosen = { ...APPLIED, origin: "chosen" as const };
    assert.equal(exchangedTab({ applied: chosen }).applied.origin, "chosen");
  });

  test("the profile to remember for the new order is the one in force, on its new sides", () => {
    // The decision gets no remembered record, so the result cannot come from one (ADR-0067).
    assert.deepEqual(exchangedTab().applied, {
      ...APPLIED,
      left: APPLIED.right,
      right: APPLIED.left,
    });
  });

  test("both sides that can be pointed elsewhere still can", () => {
    const { paths } = exchangedTab();
    assert.equal(swappable(paths, "left"), true);
    assert.equal(swappable(paths, "right"), true);
  });

  test("a snapshot pair keeps each title on its own side, and stays read-only", () => {
    const snapshots: ComparisonPaths = {
      left: "/tmp/cg/df-1.parquet",
      right: "/tmp/cg/df-2.parquet",
      names: { left: "df · orders.ipynb [1]", right: "df · orders.ipynb [2]" },
    };
    const { paths } = exchangedTab({ paths: snapshots });
    assert.deepEqual(paths, {
      left: "/tmp/cg/df-2.parquet",
      right: "/tmp/cg/df-1.parquet",
      names: { left: "df · orders.ipynb [2]", right: "df · orders.ipynb [1]" },
    });
    assert.equal(swappable(paths, "left"), false);
    assert.equal(swappable(paths, "right"), false);
  });

  test("a snapshot and a file each keep whether it is a snapshot, on its new side", () => {
    const mixed: ComparisonPaths = {
      left: "/tmp/cg/df-1.parquet",
      right: "/work/orders/raw.parquet",
      names: { left: "df · orders.ipynb [7]", right: "raw.parquet" },
      snapshots: { left: true, right: false },
    };
    const { paths } = exchangedTab({ paths: mixed });
    assert.deepEqual(paths.snapshots, { left: false, right: true });
    assert.equal(swappable(paths, "left"), true);
    assert.equal(swappable(paths, "right"), false);
  });

  test("a pair with a side at a git version takes the version's ref to its new side, for Reopen", () => {
    const versions: ComparisonPaths = {
      left: "/tmp/cg/left-v3.csv",
      right: "/work/orders/v3.csv",
      names: { left: "v3.csv (HEAD)", right: "v3.csv" },
      linked: { left: "/work/orders/v3.csv", right: "/work/orders/v3.csv", refs: { left: "HEAD" } },
    };
    assert.deepEqual(exchangedTab({ paths: versions }).paths.linked, {
      left: "/work/orders/v3.csv",
      right: "/work/orders/v3.csv",
      refs: { right: "HEAD" },
    });
  });

  test("the committed side of Open Changes and a deleted file's side keep their titles", () => {
    const changes: ComparisonPaths = {
      left: null,
      right: "/work/orders/v3.csv",
      names: { left: "v3.csv (deleted)", right: "v3.csv (HEAD)" },
    };
    const { paths } = exchangedTab({ paths: changes });
    assert.deepEqual(paths, {
      left: "/work/orders/v3.csv",
      right: null,
      names: { left: "v3.csv (HEAD)", right: "v3.csv (deleted)" },
    });
    assert.equal(swappable(paths, "left"), false);
    assert.equal(swappable(paths, "right"), false);
  });

  test("exchanging twice gives the tab back as it was", () => {
    const once = exchangedTab();
    assert.deepEqual(exchange(once), {
      paths: PAIR,
      applied: APPLIED,
      widths: WIDTHS,
      split: 0.25,
    });
  });
});
