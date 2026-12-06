/**
 * The `captain-grid` command (ADR-0066), run as an agent runs it: a process
 * with arguments, a working directory and the shim's settings, against a fake
 * VS Code CLI that records the link and writes the reply the extension would.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readLink } from "./links.ts";

const COMMAND = resolve("src", "captain-grid.ts");
const BASE = "vscode://gregkral.captain-grid";

/**
 * A stand-in for VS Code's `out/cli.js`: it records its arguments, and as
 * `FAKE_CLI` says, writes a reply for the link's id, writes none, or fails.
 */
const FAKE_CLI = `
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const [flag, link] = process.argv.slice(2);
writeFileSync(process.env.FAKE_RECORD, JSON.stringify({
  flag, link, runAsNode: process.env.ELECTRON_RUN_AS_NODE,
  leaked: Object.keys(process.env).filter((name) => name.startsWith("CAPTAIN_GRID_")),
}));
const id = new URL(link).searchParams.get("reply");
const write = (reply) => {
  mkdirSync(process.env.FAKE_REPLIES, { recursive: true });
  writeFileSync(join(process.env.FAKE_REPLIES, id + ".json"), JSON.stringify(reply));
};
switch (process.env.FAKE_CLI) {
  case "comparison":
    write({ version: 1, kind: "comparison", link: "the link", summary: { changed: 2 }, key: { columns: ["id"], origin: "proposed" } });
    break;
  case "failure":
    write({ version: 1, error: { code: "unreadable_file", message: "Captain Grid could not read a.csv." } });
    break;
  case "no_key":
    write({ version: 1, error: { code: "key_not_found", message: "The key column sku is not in both a.csv and b.csv." } });
    break;
  case "not_in_git":
    write({ version: 1, error: { code: "not_in_git", message: "git holds no new.csv at HEAD." } });
    break;
  case "refused":
    process.exit(3);
}
`;

type Ran = { code: number; stdout: string; stderr: string; record?: Record<string, unknown> };

/** Run the command with `args`, the fake CLI behaving as `fake`, in a fresh folder unless `overrides` name another, or another CLI. */
function run(args: string[], fake: string, overrides: { cwd?: string; cli?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "captain-grid-command-"));
  const cli = join(dir, "cli.mjs");
  writeFileSync(cli, FAKE_CLI);
  const replies = join(dir, "replies");
  const record = join(dir, "record.json");
  return new Promise<Ran & { replies: string }>((resolve) => {
    execFile(
      process.execPath,
      [COMMAND, ...args],
      {
        cwd: overrides.cwd ?? dir,
        env: {
          ...process.env,
          CAPTAIN_GRID_HOST: process.execPath,
          CAPTAIN_GRID_CLI: overrides.cli ?? cli,
          CAPTAIN_GRID_REPLIES: replies,
          CAPTAIN_GRID_LINK_BASE: BASE,
          CAPTAIN_GRID_WAIT: "1500",
          FAKE_CLI: fake,
          FAKE_REPLIES: replies,
          FAKE_RECORD: record,
        },
      },
      (failure, stdout, stderr) => {
        resolve({
          code: failure ? Number(failure.code) : 0,
          stdout,
          stderr,
          record: existsSync(record) ? JSON.parse(readFileSync(record, "utf8")) : undefined,
          replies,
        });
      },
    );
  });
}

/** The link as the extension reads it: VS Code's `Uri` decodes the query once. */
function asRead(link: string) {
  const url = new URL(link);
  return readLink(url.pathname, decodeURIComponent(url.search.slice(1)));
}

describe("captain-grid", () => {
  test("--help names each subcommand, the JSON and the exit codes", async () => {
    const ran = await run(["--help"], "comparison");
    assert.equal(ran.code, 0);
    for (const words of [
      "view <path>",
      "compare <left> <right>",
      "changes <path>",
      "--ref <ref>",
      "not_in_git",
      "--key <column>",
      "--sheet <name>",
      "key_not_found",
      "--no-tab",
      "10 minutes",
      "timeout",
      '"version"',
      "Exit codes",
    ]) {
      assert.ok(ran.stdout.includes(words), `--help says ${words}`);
    }
    assert.equal(ran.record, undefined);
  });

  test("compare prints the reply, exits 0 although the files differ, and deletes the reply file", async () => {
    const ran = await run(["compare", "/data/a.csv", "/data/b.csv"], "comparison");
    assert.equal(ran.code, 0, ran.stderr);
    const reply = JSON.parse(ran.stdout);
    assert.equal(reply.kind, "comparison");
    assert.equal(reply.summary.changed, 2);
    assert.equal(ran.record?.flag, "--open-url");
    assert.equal(ran.record?.runAsNode, "1");
    assert.deepEqual(ran.record?.leaked, []);
    const read = asRead(ran.record?.link as string);
    assert.ok("asked" in read && "compare" in read.asked);
    assert.deepEqual(read.asked.compare, { left: "/data/a.csv", right: "/data/b.csv" });
    assert.match(read.reply ?? "", /^[0-9a-f-]{36}$/);
    assert.ok(!existsSync(join(ran.replies, `${read.reply}.json`)));
  });

  test("view makes a relative path absolute against the working directory", async () => {
    // The real path, since a process sees its working directory with links resolved.
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), "captain-grid-cwd-")));
    mkdirSync(join(cwd, "out"));
    const ran = await run(["view", "out/a.csv"], "comparison", { cwd });
    assert.equal(ran.code, 0, ran.stderr);
    const read = asRead(ran.record?.link as string);
    assert.ok("asked" in read && "view" in read.asked);
    assert.equal(read.asked.view, join(cwd, "out", "a.csv"));
  });

  test("a path with spaces, &, + and % arrives unchanged", async () => {
    const path = "/data/q1 & q2+total 100%.csv";
    const ran = await run(["view", path], "comparison");
    const read = asRead(ran.record?.link as string);
    assert.ok("asked" in read && "view" in read.asked);
    assert.equal(read.asked.view, path);
  });

  test("compare gives each --key, in order, and --sheet to the link", async () => {
    const ran = await run(
      ["compare", "/a.xlsx", "/b.xlsx", "--key", "id", "--sheet", "Q3 & Q4", "--key", "region"],
      "comparison",
    );
    assert.equal(ran.code, 0, ran.stderr);
    const { reply: _, ...read } = asRead(ran.record?.link as string) as { reply?: string };
    assert.deepEqual(read, {
      asked: {
        compare: { left: "/a.xlsx", right: "/b.xlsx" },
        key: ["id", "region"],
        sheet: "Q3 & Q4",
      },
      check: false,
    });
  });

  test("changes compares the file at HEAD, on the left, with the file on disk", async () => {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), "captain-grid-cwd-")));
    const ran = await run(["changes", "out.csv"], "comparison", { cwd });
    assert.equal(ran.code, 0, ran.stderr);
    const { reply: _, ...read } = asRead(ran.record?.link as string) as { reply?: string };
    const path = join(cwd, "out.csv");
    assert.deepEqual(read, {
      asked: { compare: { left: path, right: path }, refs: { left: "HEAD" } },
      check: false,
    });
  });

  test("changes gives --ref, each --key and --sheet to the link", async () => {
    const ran = await run(
      ["changes", "/repo/out.xlsx", "--ref", "main~2", "--key", "id", "--sheet", "Q3"],
      "comparison",
    );
    assert.equal(ran.code, 0, ran.stderr);
    const { reply: _, ...read } = asRead(ran.record?.link as string) as { reply?: string };
    assert.deepEqual(read, {
      asked: {
        compare: { left: "/repo/out.xlsx", right: "/repo/out.xlsx" },
        refs: { left: "main~2" },
        key: ["id"],
        sheet: "Q3",
      },
      check: false,
    });
  });

  test("changes --no-tab puts tab=false with the ref in the link, with each --key and --sheet", async () => {
    const ran = await run(
      ["changes", "/repo/out.xlsx", "--ref", "main~2", "--no-tab", "--key", "id", "--sheet", "Q3"],
      "comparison",
    );
    assert.equal(ran.code, 0, ran.stderr);
    const { reply: _, ...read } = asRead(ran.record?.link as string) as { reply?: string };
    assert.deepEqual(read, {
      asked: {
        compare: { left: "/repo/out.xlsx", right: "/repo/out.xlsx" },
        refs: { left: "main~2" },
        key: ["id"],
        sheet: "Q3",
      },
      check: true,
    });
  });

  test("a file git does not hold at the ref prints its failure and exits 1", async () => {
    const ran = await run(["changes", "/repo/new.csv"], "not_in_git");
    assert.equal(ran.code, 1);
    assert.equal(JSON.parse(ran.stdout).error.code, "not_in_git");
  });

  test("view gives --sheet to the link", async () => {
    const ran = await run(["view", "/a.xlsx", "--sheet", "Orders"], "comparison");
    const read = asRead(ran.record?.link as string);
    assert.ok("asked" in read && "view" in read.asked);
    assert.equal(read.asked.sheet, "Orders");
  });

  test("a key column the files do not both have prints its failure and exits 1", async () => {
    const ran = await run(["compare", "/a.csv", "/b.csv", "--key", "sku"], "no_key");
    assert.equal(ran.code, 1);
    assert.equal(JSON.parse(ran.stdout).error.code, "key_not_found");
  });

  test("a failure the engine names prints its reply and exits 1", async () => {
    const ran = await run(["view", "/data/a.csv"], "failure");
    assert.equal(ran.code, 1);
    assert.equal(JSON.parse(ran.stdout).error.code, "unreadable_file");
  });

  test("no reply in time prints a reading reply with the link, and exits 0", async () => {
    const ran = await run(["compare", "/data/a.csv", "/data/b.csv"], "silent");
    assert.equal(ran.code, 0, ran.stderr);
    const reply = JSON.parse(ran.stdout);
    assert.deepEqual(reply, {
      version: 1,
      status: "reading",
      link: `${BASE}/compare?left=%252Fdata%252Fa.csv&right=%252Fdata%252Fb.csv`,
    });
  });

  test("--no-tab puts tab=false in the link of view and compare, with each --key and --sheet", async () => {
    const viewed = await run(["view", "/a.xlsx", "--sheet", "Orders", "--no-tab"], "comparison");
    assert.equal(viewed.code, 0, viewed.stderr);
    const { reply: _, ...view } = asRead(viewed.record?.link as string) as { reply?: string };
    assert.deepEqual(view, { asked: { view: "/a.xlsx", sheet: "Orders" }, check: true });

    const ran = await run(
      ["compare", "/a.xlsx", "/b.xlsx", "--no-tab", "--key", "id", "--sheet", "Q3"],
      "comparison",
    );
    assert.equal(ran.code, 0, ran.stderr);
    assert.equal(JSON.parse(ran.stdout).kind, "comparison");
    const { reply: __, ...read } = asRead(ran.record?.link as string) as { reply?: string };
    assert.deepEqual(read, {
      asked: { compare: { left: "/a.xlsx", right: "/b.xlsx" }, key: ["id"], sheet: "Q3" },
      check: true,
    });
  });

  test("a check with no reply in time prints a timeout failure, not a reading reply, and exits 1", async () => {
    const ran = await run(["compare", "/data/a.csv", "/data/b.csv", "--no-tab"], "silent");
    assert.equal(ran.code, 1, ran.stderr);
    const reply = JSON.parse(ran.stdout);
    assert.equal(reply.error.code, "timeout");
    assert.match(reply.error.message, /10 minutes.*open the link/);
    assert.equal(reply.status, undefined);
  });

  for (const [why, args] of [
    ["no subcommand", []],
    ["an unknown subcommand", ["diff", "a.csv", "b.csv"]],
    ["one side of a comparison", ["compare", "a.csv"]],
    ["an unknown option", ["view", "a.csv", "--colour"]],
    ["a key for a viewer", ["view", "a.csv", "--key", "id"]],
    ["an empty key", ["compare", "a.csv", "b.csv", "--key", ""]],
    ["an empty sheet", ["view", "a.xlsx", "--sheet", ""]],
    ["two paths for changes", ["changes", "a.csv", "b.csv"]],
    ["a ref for a comparison of two files", ["compare", "a.csv", "b.csv", "--ref", "HEAD"]],
    ["a ref that is an option", ["changes", "a.csv", "--ref=--output=x"]],
    ["a ref that names a file", ["changes", "a.csv", "--ref", "HEAD:b.csv"]],
  ] as const) {
    test(`${why} prints an arguments failure and exits 2`, async () => {
      const ran = await run([...args], "comparison");
      assert.equal(ran.code, 2);
      assert.equal(JSON.parse(ran.stdout).error.code, "arguments");
      assert.equal(ran.record, undefined);
    });
  }

  test("a CLI that refuses the link prints a no_window failure and exits 1", async () => {
    const ran = await run(["view", "/data/a.csv"], "refused");
    assert.equal(ran.code, 1);
    const { error } = JSON.parse(ran.stdout);
    assert.equal(error.code, "no_window");
    assert.match(error.message, /VS Code window/);
  });

  test("no CLI at all prints a no_window failure that names where it looked, and exits 1", async () => {
    const ran = await run(["view", "/data/a.csv"], "comparison", { cli: "/nowhere/cli.js" });
    assert.equal(ran.code, 1);
    const { error } = JSON.parse(ran.stdout);
    assert.equal(error.code, "no_window");
    assert.match(error.message, /\/nowhere\/cli\.js/);
  });
});
