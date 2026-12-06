/**
 * Copilot's tools, as an agent calls them: the input it gives, read as the
 * tab it asks for or refused with a sentence; the confirmation that names
 * the files; and the wait that becomes a "reading" reply. `extension.ts`
 * only opens what this names.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Cancellation } from "./engine/supervise.ts";
import { readingReply, type Reply } from "./reply.ts";
import { TOOLS, checkWithin, confirmation, readToolInput, toolName, withinWait } from "./tools.ts";

const folder = "/work";

describe("readToolInput", () => {
  test("reads view as a viewer on the file, relative to the workspace folder", () => {
    assert.deepEqual(readToolInput("view", { path: "out/a.csv" }, folder), {
      asked: { view: "/work/out/a.csv" },
      check: false,
    });
  });

  test("keeps an absolute path as it is", () => {
    assert.deepEqual(readToolInput("view", { path: "/data/a.csv", sheet: "Q1" }, folder), {
      asked: { view: "/data/a.csv", sheet: "Q1" },
      check: false,
    });
  });

  test("reads compare as a comparison, left first, with its key columns and sheet", () => {
    assert.deepEqual(
      readToolInput(
        "compare",
        { left: "old.xlsx", right: "/data/new.xlsx", key: ["id", "date"], sheet: "Sales" },
        folder,
      ),
      {
        asked: {
          compare: { left: "/work/old.xlsx", right: "/data/new.xlsx" },
          key: ["id", "date"],
          sheet: "Sales",
        },
        check: false,
      },
    );
  });

  test("reads compare_changes as the file at HEAD on the left and on disk on the right", () => {
    assert.deepEqual(readToolInput("compare_changes", { path: "out.csv" }, folder), {
      asked: {
        compare: { left: "/work/out.csv", right: "/work/out.csv" },
        refs: { left: "HEAD" },
      },
      check: false,
    });
  });

  test("reads compare_changes at the ref it is given", () => {
    assert.deepEqual(
      readToolInput("compare_changes", { path: "out.csv", ref: "HEAD~1", key: ["id"] }, folder),
      {
        asked: {
          compare: { left: "/work/out.csv", right: "/work/out.csv" },
          refs: { left: "HEAD~1" },
          key: ["id"],
        },
        check: false,
      },
    );
  });

  test("refuses a ref git could read as an option", () => {
    const read = readToolInput("compare_changes", { path: "out.csv", ref: "--output=x" }, folder);
    assert.ok("wrong" in read);
    assert.match(read.wrong, /--output=x/);
  });

  test("refuses a relative path with no workspace folder to be relative to", () => {
    const read = readToolInput("view", { path: "a.csv" }, undefined);
    assert.ok("wrong" in read);
    assert.match(read.wrong, /a\.csv/);
  });

  test("takes an absolute path with no workspace folder", () => {
    assert.deepEqual(readToolInput("view", { path: "/data/a.csv" }, undefined), {
      asked: { view: "/data/a.csv" },
      check: false,
    });
  });

  test("refuses a missing or empty path, and names it", () => {
    for (const input of [{}, { left: "a.csv" }, { left: "a.csv", right: "" }]) {
      const read = readToolInput("compare", input, folder);
      assert.ok("wrong" in read);
      assert.match(read.wrong, input.left === undefined ? /left/ : /right/);
    }
  });

  test("refuses an empty key column or sheet, and input of the wrong type", () => {
    for (const input of [
      { left: "a.csv", right: "b.csv", key: [""] },
      { left: "a.csv", right: "b.csv", key: "id" },
      { left: "a.csv", right: "b.csv", sheet: "" },
      { left: "a.csv", right: "b.csv", sheet: 3 },
    ]) {
      assert.ok("wrong" in readToolInput("compare", input, folder), JSON.stringify(input));
    }
    assert.ok("wrong" in readToolInput("view", "a.csv", folder));
  });

  test("refuses a key on view, which has no key", () => {
    const read = readToolInput("view", { path: "a.csv", key: ["id"] }, folder);
    assert.ok("wrong" in read);
    assert.match(read.wrong, /key/);
  });

  test("refuses a ref on view and compare, which read only the files on disk", () => {
    for (const [tool, input] of [
      ["view", { path: "a.csv", ref: "HEAD" }],
      ["compare", { left: "a.csv", right: "b.csv", ref: "HEAD" }],
    ] as const) {
      const read = readToolInput(tool, input, folder);
      assert.ok("wrong" in read);
      assert.match(read.wrong, /ref/);
    }
  });

  test("treats an empty key list as no key, which lets Captain Grid propose one", () => {
    assert.deepEqual(readToolInput("compare", { left: "a.csv", right: "b.csv", key: [] }, folder), {
      asked: { compare: { left: "/work/a.csv", right: "/work/b.csv" } },
      check: false,
    });
  });
});

describe("the tab input", () => {
  test("is true when missing: the read is no check", () => {
    for (const input of [{ path: "a.csv" }, { path: "a.csv", tab: true }]) {
      assert.deepEqual(readToolInput("view", input, folder), {
        asked: { view: "/work/a.csv" },
        check: false,
      });
    }
  });

  test("false makes each tool a check, with the same asked tab", () => {
    assert.deepEqual(readToolInput("view", { path: "a.csv", tab: false }, folder), {
      asked: { view: "/work/a.csv" },
      check: true,
    });
    assert.deepEqual(
      readToolInput("compare", { left: "a.csv", right: "b.csv", tab: false }, folder),
      { asked: { compare: { left: "/work/a.csv", right: "/work/b.csv" } }, check: true },
    );
    assert.deepEqual(readToolInput("compare_changes", { path: "a.csv", tab: false }, folder), {
      asked: {
        compare: { left: "/work/a.csv", right: "/work/a.csv" },
        refs: { left: "HEAD" },
      },
      check: true,
    });
  });

  test("refuses a tab that is not a boolean", () => {
    const read = readToolInput("view", { path: "a.csv", tab: "no" }, folder);
    assert.ok("wrong" in read);
    assert.match(read.wrong, /tab/);
  });

  test("the confirmation of a check says that no tab opens", () => {
    for (const asked of [
      { view: "/work/a.csv" },
      { compare: { left: "/work/a.csv", right: "/work/b.csv" } },
    ]) {
      const { message, invocation } = confirmation({ asked, check: true }, folder);
      assert.match(message, /no tab opens/i);
      assert.match(invocation, /no tab/i);
      assert.doesNotMatch(confirmation({ asked, check: false }, folder).message, /no tab/i);
    }
  });

  test("the manifest gives each tool a tab input, and says when to set it to false", () => {
    const manifest = JSON.parse(readFileSync("package.json", "utf8"));
    for (const tool of manifest.contributes.languageModelTools) {
      assert.equal(tool.inputSchema.properties.tab.type, "boolean");
      assert.ok(!tool.inputSchema.required.includes("tab"));
      assert.match(tool.modelDescription, /\btab\b.*false/);
      assert.match(tool.modelDescription, /only when the user must see/);
      assert.match(tool.modelDescription, /10 minutes/);
      assert.match(tool.modelDescription, /timeout/);
    }
  });
});

describe("checkWithin", () => {
  test("gives the reply that comes in time, and does not stop its read", async () => {
    const reply: Reply = { version: 1, error: { code: "cancelled", message: "Closed." } };
    let given: Cancellation | undefined;
    const got = await checkWithin((cancellation) => {
      given = cancellation;
      return Promise.resolve(reply);
    }, 1000);
    assert.deepEqual(got, reply);
    assert.equal(given?.cancelled, false);
  });

  test("gives the timeout failure, not a reading reply, when the reply is late", async () => {
    const reply = await checkWithin(() => new Promise<Reply>(() => {}), 10);
    assert.ok("error" in reply);
    assert.equal(reply.error.code, "timeout");
    assert.match(reply.error.message, /10 minutes/);
  });

  test("stops the read when the reply is late, so that the engine releases the files", async () => {
    let given: Cancellation | undefined;
    await checkWithin((cancellation) => {
      given = cancellation;
      return new Promise<Reply>(() => {});
    }, 10);
    assert.equal(given?.cancelled, true);
  });
});

describe("confirmation", () => {
  test("names the file a viewer opens, relative to the workspace folder", () => {
    const { title, message, invocation } = confirmation(
      { asked: { view: "/work/out/a.csv" }, check: false },
      folder,
    );
    assert.match(title, /Captain Grid/);
    assert.match(message, /out\/a\.csv/);
    assert.match(invocation, /out\/a\.csv/);
    assert.doesNotMatch(message, /\/work/);
  });

  test("names both files of a comparison, and a file outside the folder in full", () => {
    const { message } = confirmation(
      { asked: { compare: { left: "/data/old.csv", right: "/work/new.csv" } }, check: false },
      folder,
    );
    assert.match(message, /\/data\/old\.csv/);
    assert.match(message, /new\.csv/);
  });

  test("names a git side as source control names it", () => {
    const { message } = confirmation(
      {
        asked: {
          compare: { left: "/work/out.csv", right: "/work/out.csv" },
          refs: { left: "HEAD" },
        },
        check: false,
      },
      folder,
    );
    assert.match(message, /out\.csv \(HEAD\)/);
  });
});

describe("withinWait", () => {
  const link = "vscode://gregkral.captain-grid/view?file=%252Fa.csv";

  test("gives the reply that comes in time", async () => {
    const reply: Reply = { version: 1, error: { code: "cancelled", message: "Closed." } };
    assert.deepEqual(await withinWait(Promise.resolve(reply), link, 1000), reply);
  });

  test("gives a reading reply with the link when the reply does not come in time", async () => {
    const never = new Promise<Reply>(() => {});
    assert.deepEqual(await withinWait(never, link, 10), readingReply(link));
  });
});

test("the manifest contributes each tool by the name the extension registers", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  assert.deepEqual(
    manifest.contributes.languageModelTools.map((tool: { name: string }) => tool.name),
    TOOLS.map(toolName),
  );
});

test("the manifest does not expose a tool by a built-in tool's name", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const references = manifest.contributes.languageModelTools.map(
    (tool: { toolReferenceName: string }) => tool.toolReferenceName,
  );
  assert.deepEqual(references, TOOLS.map(toolName));
});
