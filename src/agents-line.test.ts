/**
 * *Add Agent Instructions* (ADR-0066): which file gets the line, that it gets
 * it once, and where it is.
 */
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENTS_LINE,
  type AgentsOutcome,
  OLD_AGENTS_LINE,
  addAgentsLine,
  addAgentsLineButton,
  agentsFiles,
  agentsLineNotice,
  unsavedFile,
} from "./agents-line.ts";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "agents-line-"));
});

describe("AGENTS_LINE", () => {
  test("names the command, its help and its three subcommands", () => {
    for (const word of [
      "captain-grid --help",
      "captain-grid view",
      "captain-grid compare",
      "captain-grid changes",
    ]) {
      assert.ok(AGENTS_LINE.includes(word), word);
    }
    assert.ok(!AGENTS_LINE.includes("\n"));
  });
});

describe("agentsFiles", () => {
  const agents = () => join(folder, "AGENTS.md");
  const claude = () => join(folder, "CLAUDE.md");

  test("is AGENTS.md when neither file is there", async () => {
    assert.deepEqual(await agentsFiles(folder), [agents()]);
  });

  test("is CLAUDE.md when only it is there", async () => {
    writeFileSync(claude(), "# Notes\n");
    assert.deepEqual(await agentsFiles(folder), [claude()]);
  });

  test("is AGENTS.md when only it is there", async () => {
    writeFileSync(agents(), "# Notes\n");
    assert.deepEqual(await agentsFiles(folder), [agents()]);
  });

  test("is AGENTS.md, then CLAUDE.md, when both are there", async () => {
    writeFileSync(claude(), "");
    writeFileSync(agents(), "");
    assert.deepEqual(await agentsFiles(folder), [agents(), claude()]);
  });

  test("is only AGENTS.md when CLAUDE.md is a link to it", async () => {
    writeFileSync(agents(), "");
    symlinkSync("AGENTS.md", claude());
    assert.deepEqual(await agentsFiles(folder), [agents()]);
  });

  test("is only AGENTS.md when AGENTS.md is a link to CLAUDE.md", async () => {
    writeFileSync(claude(), "");
    symlinkSync("CLAUDE.md", agents());
    assert.deepEqual(await agentsFiles(folder), [agents()]);
  });

  for (const word of ["@AGENTS.md", "@./AGENTS.md"]) {
    test(`is only AGENTS.md when CLAUDE.md imports it with ${word}`, async () => {
      writeFileSync(agents(), "");
      writeFileSync(claude(), `# Notes\n\nRead ${word} too.\r\n`);
      assert.deepEqual(await agentsFiles(folder), [agents()]);
    });
  }

  test("finds an import at the start of a line, at the end of the file", async () => {
    writeFileSync(agents(), "");
    writeFileSync(claude(), "# Notes\n@AGENTS.md");
    assert.deepEqual(await agentsFiles(folder), [agents()]);
  });

  test("is CLAUDE.md when it imports AGENTS.md but AGENTS.md is not there", async () => {
    writeFileSync(claude(), "@AGENTS.md\n");
    assert.deepEqual(await agentsFiles(folder), [claude()]);
  });

  test("does not take a word such as foo@AGENTS.md as an import", async () => {
    writeFileSync(agents(), "");
    writeFileSync(claude(), "Mail foo@AGENTS.md or see @AGENTS.mdx.\n");
    assert.deepEqual(await agentsFiles(folder), [agents(), claude()]);
  });

  test("takes a CLAUDE.md it cannot read as one with no import, so the write says why", async () => {
    writeFileSync(agents(), "");
    mkdirSync(claude());
    assert.deepEqual(await agentsFiles(folder), [agents(), claude()]);
  });

  test("is a new AGENTS.md when only .github/copilot-instructions.md is there", async () => {
    mkdirSync(join(folder, ".github"));
    writeFileSync(join(folder, ".github", "copilot-instructions.md"), "# Copilot\n");
    assert.deepEqual(await agentsFiles(folder), [agents()]);
  });
});

describe("unsavedFile", () => {
  test("is the open path with changes that are not saved, for a file to write", async () => {
    const agents = join(folder, "AGENTS.md");
    writeFileSync(agents, "");
    assert.equal(await unsavedFile([agents], [join(folder, "x.md"), agents]), agents);
    assert.equal(await unsavedFile([agents], [join(folder, "x.md")]), undefined);
  });

  test("is the CLAUDE.md path when CLAUDE.md is a link to AGENTS.md and open under it", async () => {
    const agents = join(folder, "AGENTS.md");
    const claude = join(folder, "CLAUDE.md");
    writeFileSync(agents, "");
    symlinkSync("AGENTS.md", claude);
    assert.equal(await unsavedFile([agents], [claude]), claude);
  });

  test("is the path of a new file that is open with changes", async () => {
    const agents = join(folder, "AGENTS.md");
    assert.equal(await unsavedFile([agents], [agents]), agents);
  });
});

describe("addAgentsLine", () => {
  test("writes a new file with the line", async () => {
    const file = join(folder, "AGENTS.md");
    assert.deepEqual(await addAgentsLine(file), { outcome: "added", line: 0 });
    assert.equal(readFileSync(file, "utf8"), `${AGENTS_LINE}\n`);
  });

  test("adds the line after a blank line at the end, and keeps what was there", async () => {
    const file = join(folder, "CLAUDE.md");
    writeFileSync(file, "# Notes\n\nUse uv.");
    assert.deepEqual(await addAgentsLine(file), { outcome: "added", line: 4 });
    assert.equal(readFileSync(file, "utf8"), `# Notes\n\nUse uv.\n\n${AGENTS_LINE}\n`);
  });

  test("keeps the file's CRLF line ends", async () => {
    const file = join(folder, "AGENTS.md");
    writeFileSync(file, "# Notes\r\n");
    assert.deepEqual(await addAgentsLine(file), { outcome: "added", line: 2 });
    assert.equal(readFileSync(file, "utf8"), `# Notes\r\n\r\n${AGENTS_LINE}\r\n`);
  });

  test("says where the line is in a file with mixed line ends", async () => {
    const file = join(folder, "AGENTS.md");
    writeFileSync(file, "# Notes\r\none\ntwo\r\n");
    assert.deepEqual(await addAgentsLine(file), { outcome: "added", line: 4 });
  });

  test("does not add the line twice, and says where it is", async () => {
    const file = join(folder, "AGENTS.md");
    await addAgentsLine(file);
    const once = readFileSync(file, "utf8");
    assert.deepEqual(await addAgentsLine(file), { outcome: "had", line: 0 });
    assert.equal(readFileSync(file, "utf8"), once);
  });

  test("replaces the exact old line in its place, and keeps the file's line ends", async () => {
    const file = join(folder, "AGENTS.md");
    writeFileSync(file, `# Notes\r\n${OLD_AGENTS_LINE}\r\nAfter\r\n`);
    assert.deepEqual(await addAgentsLine(file), { outcome: "replaced", line: 1 });
    assert.equal(readFileSync(file, "utf8"), `# Notes\r\n${AGENTS_LINE}\r\nAfter\r\n`);
    assert.deepEqual(await addAgentsLine(file), { outcome: "had", line: 1 });
  });

  test("tells agents about --no-tab, and the old line did not", () => {
    assert.ok(AGENTS_LINE.includes("--no-tab"));
    assert.ok(!OLD_AGENTS_LINE.includes("--no-tab"));
  });

  test("keeps a line the user changed from the old line", async () => {
    const file = join(folder, "AGENTS.md");
    const own = OLD_AGENTS_LINE.replace("Parquet", "Feather");
    writeFileSync(file, `${own}\n`);
    assert.deepEqual(await addAgentsLine(file), { outcome: "had", line: 0 });
    assert.equal(readFileSync(file, "utf8"), `${own}\n`);
  });

  test("finds a line the user changed by its mention of captain-grid --help", async () => {
    const file = join(folder, "AGENTS.md");
    writeFileSync(file, "# Notes\n- My own words. Run `captain-grid --help`.\n");
    assert.deepEqual(await addAgentsLine(file), { outcome: "had", line: 1 });
  });
});

describe("notices", () => {
  test("the button names each file it writes, by name only", () => {
    assert.equal(addAgentsLineButton([join(folder, "CLAUDE.md")]), "Add to CLAUDE.md");
    assert.equal(
      addAgentsLineButton([join(folder, "AGENTS.md"), join(folder, "CLAUDE.md")]),
      "Add to AGENTS.md and CLAUDE.md",
    );
  });

  const agents = (outcome: AgentsOutcome) => ({ file: "/w/AGENTS.md", outcome });
  const claude = (outcome: AgentsOutcome) => ({ file: "/w/CLAUDE.md", outcome });

  test("with one file, say whether the line was added or was there", () => {
    assert.equal(
      agentsLineNotice([agents("added")]),
      "Captain Grid added a line about the captain-grid command to /w/AGENTS.md, so that agents learn about it.",
    );
    assert.equal(
      agentsLineNotice([agents("had")]),
      "/w/AGENTS.md already has a line about the captain-grid command.",
    );
  });

  test("says that the old line was replaced", () => {
    assert.equal(
      agentsLineNotice([agents("replaced")]),
      "Captain Grid replaced the old line about the captain-grid command in /w/AGENTS.md with the new line, so that agents learn about --no-tab.",
    );
    assert.equal(
      agentsLineNotice([agents("replaced"), claude("had")]),
      "Captain Grid replaced the old line about the captain-grid command in /w/AGENTS.md with the new line, so that agents learn about --no-tab. /w/CLAUDE.md already has it.",
    );
  });

  test("with two files, name each file", () => {
    assert.equal(
      agentsLineNotice([agents("added"), claude("added")]),
      "Captain Grid added a line about the captain-grid command to /w/AGENTS.md and /w/CLAUDE.md, so that agents learn about it.",
    );
    assert.equal(
      agentsLineNotice([agents("had"), claude("added")]),
      "Captain Grid added a line about the captain-grid command to /w/CLAUDE.md. /w/AGENTS.md already has it.",
    );
    assert.equal(
      agentsLineNotice([agents("had"), claude("had")]),
      "/w/AGENTS.md and /w/CLAUDE.md already have a line about the captain-grid command.",
    );
  });
});

test("the README shows the same line, for a user who copies it by hand", () => {
  const readme = readFileSync("README.md", "utf8");
  assert.ok(readme.includes(`\n${AGENTS_LINE}\n`));
});
