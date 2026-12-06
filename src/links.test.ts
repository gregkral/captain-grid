/**
 * What a `vscode://` link to Captain Grid asks for, which is the whole of the URI
 * handler that can be wrong: `extension.ts` only opens what this names and
 * shows what it refuses.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { linkTo, reopenLink } from "./link-to.ts";
import { readLink, type Asked } from "./links.ts";

/** The call to `asked` that opens a tab: no [[check]]. */
const tab = (asked: Asked) => ({ asked, check: false });

describe("readLink", () => {
  test("reads a comparison of the two files it names, left first", () => {
    assert.deepEqual(
      readLink("/compare", "left=%2Fdata%2Fa.xlsx&right=%2Fdata%2Fb.xlsx"),
      tab({ compare: { left: "/data/a.xlsx", right: "/data/b.xlsx" } }),
    );
  });

  test("reads a viewer on the file it names", () => {
    assert.deepEqual(
      readLink("/view", "file=%2Fdata%2Fa%20b.parquet"),
      tab({ view: "/data/a b.parquet" }),
    );
  });

  test("refuses a comparison missing a side, and names the side", () => {
    const link = readLink("/compare", "left=%2Fdata%2Fa.xlsx");
    assert.ok("refused" in link);
    assert.match(link.refused, /right/);
  });

  test("refuses a relative path, which has nothing to be relative to", () => {
    const link = readLink("/view", "file=tmp%2Fa.csv");
    assert.ok("refused" in link);
    assert.match(link.refused, /tmp\/a\.csv/);
  });

  test("refuses a path it has no route for", () => {
    const link = readLink("/diff", "left=%2Fa&right=%2Fb");
    assert.ok("refused" in link);
    assert.match(link.refused, /\/diff/);
  });

  test("reads a reply id beside either route", () => {
    const id = "0b5c1b0e-6c2b-4f1e-9f5d-2a3b4c5d6e7f";
    assert.deepEqual(readLink("/view", `file=%2Fa.csv&reply=${id}`), {
      ...tab({ view: "/a.csv" }),
      reply: id,
    });
    assert.deepEqual(readLink("/compare", `left=%2Fa.csv&right=%2Fb.csv&reply=${id}`), {
      ...tab({ compare: { left: "/a.csv", right: "/b.csv" } }),
      reply: id,
    });
  });

  test("refuses a reply that is not a UUID, which could otherwise name a path", () => {
    const link = readLink("/view", "file=%2Fa.csv&reply=..%2F..%2Fsettings");
    assert.ok("refused" in link);
    assert.match(link.refused, /reply/);
  });

  test("reads a comparison's key columns, in their order, and its sheet", () => {
    assert.deepEqual(
      readLink("/compare", "left=%2Fa.xlsx&right=%2Fb.xlsx&key=id&key=region&sheet=Q3%20Sales"),
      tab({
        compare: { left: "/a.xlsx", right: "/b.xlsx" },
        key: ["id", "region"],
        sheet: "Q3 Sales",
      }),
    );
  });

  test("reads a viewer's sheet", () => {
    assert.deepEqual(
      readLink("/view", "file=%2Fa.xlsx&sheet=Orders"),
      tab({ view: "/a.xlsx", sheet: "Orders" }),
    );
  });

  test("refuses a key on a viewer, which matches no rows", () => {
    const link = readLink("/view", "file=%2Fa.csv&key=id");
    assert.ok("refused" in link);
    assert.match(link.refused, /key/);
  });

  test("refuses an empty key or sheet, which names no column and no sheet", () => {
    for (const query of ["left=%2Fa&right=%2Fb&key=", "left=%2Fa&right=%2Fb&sheet="]) {
      const link = readLink("/compare", query);
      assert.ok("refused" in link, query);
      assert.match(link.refused, /empty/);
    }
  });

  test("reads a side at a git version: a path and a ref", () => {
    assert.deepEqual(
      readLink("/compare", "left=%2Frepo%2Fout.csv&leftRef=HEAD~1&right=%2Frepo%2Fout.csv"),
      tab({ compare: { left: "/repo/out.csv", right: "/repo/out.csv" }, refs: { left: "HEAD~1" } }),
    );
    assert.deepEqual(
      readLink("/compare", "left=%2Fa.csv&right=%2Fb.csv&rightRef=main"),
      tab({ compare: { left: "/a.csv", right: "/b.csv" }, refs: { right: "main" } }),
    );
  });

  test("refuses a ref that git could read as an option or as more than a ref", () => {
    for (const ref of ["", "--output=%2Ftmp%2Fx", "HEAD:other.csv", "HEAD%20main", "a%0Ab"]) {
      const link = readLink("/compare", `left=%2Fa.csv&leftRef=${ref}&right=%2Fa.csv`);
      assert.ok("refused" in link, ref);
      assert.match(link.refused, /ref/);
    }
  });

  test("reads a check (tab=false) beside its reply id, on either route", () => {
    const id = "0b5c1b0e-6c2b-4f1e-9f5d-2a3b4c5d6e7f";
    assert.deepEqual(readLink("/view", `file=%2Fa.csv&tab=false&reply=${id}`), {
      asked: { view: "/a.csv" },
      check: true,
      reply: id,
    });
    assert.deepEqual(
      readLink("/compare", `left=%2Fa.csv&right=%2Fb.csv&key=id&tab=false&reply=${id}`),
      {
        asked: { compare: { left: "/a.csv", right: "/b.csv" }, key: ["id"] },
        check: true,
        reply: id,
      },
    );
  });

  test("reads a check of a git version", () => {
    const id = "0b5c1b0e-6c2b-4f1e-9f5d-2a3b4c5d6e7f";
    assert.deepEqual(
      readLink("/compare", `left=%2Fa.csv&leftRef=HEAD&right=%2Fa.csv&tab=false&reply=${id}`),
      {
        asked: { compare: { left: "/a.csv", right: "/a.csv" }, refs: { left: "HEAD" } },
        check: true,
        reply: id,
      },
    );
  });

  test("refuses a check with no reply id, whose reply nobody would get", () => {
    const link = readLink("/view", "file=%2Fa.csv&tab=false");
    assert.ok("refused" in link);
    assert.match(link.refused, /no reply/);
  });

  test("refuses a tab that is not false, and a check that reopens a tab", () => {
    const id = "0b5c1b0e-6c2b-4f1e-9f5d-2a3b4c5d6e7f";
    for (const query of [
      `file=%2Fa.csv&tab=true&reply=${id}`,
      `file=%2Fa.csv&tab=false&reopen=1&reply=${id}`,
    ]) {
      const link = readLink("/view", query);
      assert.ok("refused" in link, query);
      assert.match(link.refused, /tab|reopen/);
    }
  });

  test("refuses a ref on a viewer, which opens the file on disk", () => {
    const link = readLink("/view", "file=%2Fa.csv&leftRef=HEAD");
    assert.ok("refused" in link);
    assert.match(link.refused, /ref/);
  });
});

describe("linkTo", () => {
  const base = "vscode://gregkral.captain-grid";

  test("writes each value encoded twice, so readLink reads it back after VS Code decodes it once", () => {
    const path = "/data/a & b+c 100%.csv";
    const link = linkTo(base, tab({ view: path }));
    assert.equal(link, `${base}/view?file=${encodeURIComponent(encodeURIComponent(path))}`);
    const query = decodeURIComponent(link.slice(link.indexOf("?") + 1));
    assert.deepEqual(readLink("/view", query), tab({ view: path }));
  });

  test("writes a comparison's two sides, left first, and no reply", () => {
    assert.equal(
      linkTo(base, tab({ compare: { left: "/a.csv", right: "/b.csv" } })),
      `${base}/compare?left=%252Fa.csv&right=%252Fb.csv`,
    );
  });

  test("writes the reply id last, so readLink reads it back", () => {
    const id = "0b5c1b0e-6c2b-4f1e-9f5d-2a3b4c5d6e7f";
    const link = linkTo(base, tab({ view: "/a.csv" }), id);
    const query = decodeURIComponent(link.slice(link.indexOf("?") + 1));
    assert.deepEqual(readLink("/view", query), { ...tab({ view: "/a.csv" }), reply: id });
  });

  test("writes tab=false for a check, so readLink reads it back", () => {
    const id = "0b5c1b0e-6c2b-4f1e-9f5d-2a3b4c5d6e7f";
    const call = { asked: { view: "/a.csv" }, check: true };
    const link = linkTo(base, call, id);
    const query = decodeURIComponent(link.slice(link.indexOf("?") + 1));
    assert.deepEqual(readLink("/view", query), { ...call, reply: id });
  });

  test("writes no tab=false in the link of a check's reply, which opens a tab", () => {
    const id = "0b5c1b0e-6c2b-4f1e-9f5d-2a3b4c5d6e7f";
    const read = readLink("/compare", `left=%2Fa.csv&right=%2Fb.csv&tab=false&reply=${id}`);
    assert.ok("asked" in read);
    assert.equal(linkTo(base, tab(read.asked)), `${base}/compare?left=%252Fa.csv&right=%252Fb.csv`);
  });

  test("writes each key column and the sheet, so readLink reads them back", () => {
    const asked = {
      compare: { left: "/a.xlsx", right: "/b.xlsx" },
      key: ["id", "a&b=c"],
      sheet: "Q3 100%",
    };
    const link = linkTo(base, tab(asked));
    const query = decodeURIComponent(link.slice(link.indexOf("?") + 1));
    assert.deepEqual(readLink("/compare", query), tab(asked));
  });

  test("writes a side's ref, so readLink reads it back", () => {
    const asked = {
      compare: { left: "/repo/out 1%.csv", right: "/repo/out 1%.csv" },
      refs: { left: "HEAD~1" },
      key: ["id"],
    };
    const link = linkTo(base, tab(asked));
    const query = decodeURIComponent(link.slice(link.indexOf("?") + 1));
    assert.deepEqual(readLink("/compare", query), tab(asked));
  });

  /** A whole profile, as a tab holds one: two ignored columns, a rule, each side's source. */
  const profile = {
    key: [],
    ignored: ["note & 100%", ""],
    rules: { case_only: true },
    epsilon: 0.01,
    spine: "right",
    origin: "chosen" as const,
    left: { sheet: "Q3", delimiter: null, encoding: null, header_row: 0 },
    right: { sheet: null, delimiter: ";", encoding: "latin-1", header_row: 2 },
  };

  /** What `readLink` reads of `link`, after VS Code decodes its query once. */
  const readBack = (link: string) => {
    const url = new URL(link);
    return readLink(url.pathname, decodeURIComponent(url.search.slice(1)));
  };

  test("writes a whole profile, so readLink reads it back the same", () => {
    const asked = {
      compare: { left: "/a.csv", right: "/b.csv" },
      refs: { left: "HEAD" },
      profile,
    };
    assert.deepEqual(readBack(linkTo(base, tab(asked))), tab(asked));
  });

  test("writes a viewer's source and filter, so readLink reads them back the same", () => {
    const asked = {
      view: "/a.csv",
      source: { sheet: null, delimiter: "|", encoding: "utf-16", header_row: 3 },
      filter: "[name] = 'a&b' or 100%",
    };
    assert.deepEqual(readBack(linkTo(base, tab(asked))), tab(asked));
  });

  test("writes an orphaned comparison's Reopen with its pair and profile, so readLink reads it back", () => {
    const kept = { kind: "comparison" as const, left: "/a 1%.csv", right: "/b.csv" };
    assert.deepEqual(readBack(reopenLink(base, kept, { profile })), {
      ...tab({ compare: { left: "/a 1%.csv", right: "/b.csv" }, profile }),
      reopen: true,
    });
  });

  test("writes the Reopen of a comparison with a side at a git version with that side's ref", () => {
    const kept = {
      kind: "comparison" as const,
      left: "/a.csv",
      right: "/a.csv",
      refs: { left: "HEAD~1" },
    };
    assert.deepEqual(readBack(reopenLink(base, kept, { profile })), {
      ...tab({ compare: { left: "/a.csv", right: "/a.csv" }, refs: { left: "HEAD~1" }, profile }),
      reopen: true,
    });
  });

  test("writes an orphaned viewer's Reopen with its source and filter, so readLink reads it back", () => {
    const source = { sheet: "Q3", delimiter: null, encoding: null, header_row: 1 };
    const kept = { kind: "viewer" as const, path: "/a.xlsx" };
    assert.deepEqual(readBack(reopenLink(base, kept, { source, filter: "[a] > 1" })), {
      ...tab({ view: "/a.xlsx", source, filter: "[a] > 1" }),
      reopen: true,
    });
  });

  test("writes the Reopen of a tab with no files yet as a new empty tab", () => {
    assert.deepEqual(readBack(reopenLink(base, { kind: "newComparison" }, {})), {
      choosing: "compare",
      reopen: true,
    });
    assert.deepEqual(readBack(reopenLink(base, { kind: "newViewer" }, {})), {
      choosing: "view",
      reopen: true,
    });
  });

  test("refuses a reopen that is not 1", () => {
    const link = readLink("/compare", "reopen=yes");
    assert.ok("refused" in link);
    assert.match(link.refused, /reopen/);
  });
});

describe("readLink, of a profile", () => {
  const whole = {
    key: ["id"],
    ignored: [],
    rules: {},
    epsilon: 0,
    spine: "left",
    origin: "chosen",
    left: { sheet: null, delimiter: null, encoding: null, header_row: 0 },
    right: { sheet: null, delimiter: null, encoding: null, header_row: 0 },
  };
  /** A comparison link whose profile parameter is `text`, as VS Code hands it over. */
  const withProfile = (text: string, extra = "") =>
    readLink(
      "/compare",
      `left=%2Fa.csv&right=%2Fb.csv&profile=${encodeURIComponent(text)}${extra}`,
    );

  test("reads a whole profile", () => {
    assert.deepEqual(
      withProfile(JSON.stringify(whole)),
      tab({ compare: { left: "/a.csv", right: "/b.csv" }, profile: whole } as Asked),
    );
  });

  test("refuses a profile it cannot read, with a sentence", () => {
    const unreadable = [
      "not json",
      "[]",
      ...[
        { ...whole, key: "id" },
        { ...whole, epsilon: -1 },
        { ...whole, origin: "guessed" },
        { ...whole, rules: { case_only: "yes" } },
        { ...whole, left: undefined },
        { ...whole, right: { ...whole.right, delimiter: "ab" } },
        { ...whole, right: { ...whole.right, header_row: -1 } },
      ].map((profile) => JSON.stringify(profile)),
    ];
    for (const text of unreadable) {
      const read = withProfile(text);
      assert.ok("refused" in read, text);
      assert.match(read.refused, /^Captain Grid: the link's profile .+\.$/);
    }
  });

  test("refuses a profile with a rule the engine does not have, and names the rule", () => {
    const read = withProfile(JSON.stringify({ ...whole, rules: { trim: true } }));
    assert.ok("refused" in read);
    assert.match(read.refused, /^Captain Grid: the link's profile .*\btrim\b.*\.$/);
  });

  test("refuses a profile beside a key or a sheet, which the profile holds", () => {
    for (const extra of ["&key=id", "&sheet=Q3"]) {
      const read = withProfile(JSON.stringify(whole), extra);
      assert.ok("refused" in read, extra);
      assert.match(read.refused, /profile/);
    }
  });

  test("refuses a profile on a viewer, which compares nothing", () => {
    const read = readLink(
      "/view",
      `file=%2Fa.csv&profile=${encodeURIComponent(JSON.stringify(whole))}`,
    );
    assert.ok("refused" in read);
    assert.match(read.refused, /profile/);
  });
});

describe("readLink, of a viewer's source and filter", () => {
  test("refuses a source it cannot read, with a sentence", () => {
    for (const source of ["{", "[]", '{"sheet":1}', '{"delimiter":"ab"}']) {
      const read = readLink("/view", `file=%2Fa.csv&source=${encodeURIComponent(source)}`);
      assert.ok("refused" in read, source);
      assert.match(read.refused, /^Captain Grid: the link's source .+\.$/);
    }
  });

  test("refuses a source beside a sheet, which the source holds", () => {
    const source = { sheet: "A", delimiter: null, encoding: null, header_row: 0 };
    const read = readLink(
      "/view",
      `file=%2Fa.csv&sheet=B&source=${encodeURIComponent(JSON.stringify(source))}`,
    );
    assert.ok("refused" in read);
    assert.match(read.refused, /source/);
  });

  test("refuses a source or a filter on a comparison, whose profile holds its sources", () => {
    for (const extra of ["&filter=x", `&source=${encodeURIComponent("{}")}`]) {
      const read = readLink("/compare", `left=%2Fa.csv&right=%2Fb.csv${extra}`);
      assert.ok("refused" in read, extra);
    }
  });
});
