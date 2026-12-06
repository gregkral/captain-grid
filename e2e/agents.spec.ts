import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { AGENTS_LINE, OLD_AGENTS_LINE } from "../src/agents-line.ts";
import { installTarget } from "../src/install.ts";
import type { Page } from "@playwright/test";
import { WORKSPACE, answerDialog, expect, runCommand, test } from "./vscode.ts";

/**
 * *Install 'captain-grid' Command in PATH* (ADR-0066), for an agent in a
 * terminal outside VS Code: the palette has it, and it asks first, naming the
 * file it would write, and writes nothing when the user says no. The yes is
 * not run here, since it writes into the user's own `PATH`; `install.test.ts`
 * runs what it writes.
 */
test("Install 'captain-grid' Command in PATH asks first, and on Cancel writes nothing", async ({
  window,
}) => {
  // The VS Code under test has this process's PATH and home, so the same folder.
  const { file } = await installTarget(process.platform, process.env, homedir());
  const read = () => (existsSync(file) ? readFileSync(file, "utf8") : undefined);
  const before = read();

  await runCommand(window, "Captain Grid: Install 'captain-grid' Command in PATH");
  const dialog = window.getByRole("dialog");
  await expect(dialog).toContainText(`captain-grid command to ${file}`);
  await expect(dialog).toContainText("window used last");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();

  expect(read()).toBe(before);
});

/**
 * *Add Agent Instructions* (ADR-0066): the user asks for it, so it writes the
 * line to the workspace's `AGENTS.md` with no question, shows it in the file,
 * and says so. A second run does not add it again, and it does not write under
 * changes in the editor that are not saved.
 */
test("Add Agent Instructions adds the line to AGENTS.md once, and shows it", async ({
  window,
}) => {
  const file = join(WORKSPACE, "AGENTS.md");
  rmSync(file, { force: true });
  try {
    const toasts = window.locator(".notifications-toasts");
    await runCommand(window, "Captain Grid: Add Agent Instructions");
    await expect(toasts).toContainText("added a line about the captain-grid command");
    await expect(window.getByRole("tab", { name: "AGENTS.md", selected: true })).toBeVisible();
    expect(readFileSync(file, "utf8")).toBe(`${AGENTS_LINE}\n`);

    await runCommand(window, "Captain Grid: Add Agent Instructions");
    await expect(toasts).toContainText("already has a line about the captain-grid command");
    expect(readFileSync(file, "utf8")).toBe(`${AGENTS_LINE}\n`);

    // An open AGENTS.md with changes that are not saved is not written under them.
    await window.keyboard.press("End");
    await window.keyboard.type(" mine");
    await runCommand(window, "Captain Grid: Add Agent Instructions");
    await expect(toasts).toContainText("first. Then Captain Grid can add the line");
    expect(readFileSync(file, "utf8")).toBe(`${AGENTS_LINE}\n`);
    await runCommand(window, "File: Revert File");
  } finally {
    rmSync(file, { force: true });
  }
});

/**
 * *Add Agent Instructions* replaces the exact old line (before `--no-tab`) in
 * its place, and says so. A line that the user changed stays.
 */
test("Add Agent Instructions replaces the old line in its place, and keeps a changed line", async ({
  window,
}) => {
  const file = join(WORKSPACE, "AGENTS.md");
  try {
    const toasts = window.locator(".notifications-toasts");
    writeFileSync(file, `# Agents\n\n${OLD_AGENTS_LINE}\n\nAfter\n`);
    await runCommand(window, "Captain Grid: Add Agent Instructions");
    await expect(toasts).toContainText("replaced the old line about the captain-grid command");
    expect(readFileSync(file, "utf8")).toBe(`# Agents\n\n${AGENTS_LINE}\n\nAfter\n`);
    await runCommand(window, "View: Close Editor");

    const own = `${OLD_AGENTS_LINE} Mine.`;
    writeFileSync(file, `${own}\n`);
    await runCommand(window, "Captain Grid: Add Agent Instructions");
    await expect(toasts).toContainText("already has a line about the captain-grid command");
    expect(readFileSync(file, "utf8")).toBe(`${own}\n`);
  } finally {
    rmSync(file, { force: true });
  }
});

/**
 * The tabs this run opened, from no tab: `AGENTS.md`, then `CLAUDE.md` as the
 * active tab.
 */
async function expectBothOpened(window: Page): Promise<void> {
  await expect(window.getByRole("tab", { name: /^(AGENTS|CLAUDE)\.md/ })).toHaveText([
    /AGENTS\.md/,
    /CLAUDE\.md/,
  ]);
  await expect(window.getByRole("tab", { name: "CLAUDE.md", selected: true })).toBeVisible();
}

/**
 * *Add Agent Instructions* (ADR-0066, amendment *the line goes to each file an
 * agent reads*): with both files, each gets the line, `AGENTS.md` opens first
 * and `CLAUDE.md` last as the active tab, and one notice names both files. A
 * second run writes neither file, and opens both again.
 */
test("Add Agent Instructions adds the line to AGENTS.md and CLAUDE.md, and names both", async ({
  window,
}) => {
  const agents = join(WORKSPACE, "AGENTS.md");
  const claude = join(WORKSPACE, "CLAUDE.md");
  writeFileSync(agents, "# Agents\n");
  writeFileSync(claude, "# Claude\n");
  try {
    const toasts = window.locator(".notifications-toasts");
    await runCommand(window, "View: Close All Editors");
    await runCommand(window, "Captain Grid: Add Agent Instructions");
    await expect(toasts).toContainText(
      `added a line about the captain-grid command to ${agents} and ${claude}`,
    );
    await expectBothOpened(window);
    expect(readFileSync(agents, "utf8")).toBe(`# Agents\n\n${AGENTS_LINE}\n`);
    expect(readFileSync(claude, "utf8")).toBe(`# Claude\n\n${AGENTS_LINE}\n`);

    await runCommand(window, "View: Close All Editors");
    await runCommand(window, "Captain Grid: Add Agent Instructions");
    await expect(toasts).toContainText(
      `${agents} and ${claude} already have a line about the captain-grid command`,
    );
    await expectBothOpened(window);
    expect(readFileSync(agents, "utf8")).toBe(`# Agents\n\n${AGENTS_LINE}\n`);
    expect(readFileSync(claude, "utf8")).toBe(`# Claude\n\n${AGENTS_LINE}\n`);
  } finally {
    rmSync(agents, { force: true });
    rmSync(claude, { force: true });
  }
});

/**
 * *Add Agent Instructions*: a `CLAUDE.md` that is a link to `AGENTS.md`, open
 * with changes that are not saved under its own path, is not written under
 * those changes through `AGENTS.md`.
 */
test("Add Agent Instructions does not write under changes in a CLAUDE.md that links to AGENTS.md", async ({
  window,
}) => {
  const agents = join(WORKSPACE, "AGENTS.md");
  const claude = join(WORKSPACE, "CLAUDE.md");
  writeFileSync(agents, "# Agents\n");
  symlinkSync("AGENTS.md", claude);
  try {
    await runCommand(window, "View: Close All Editors");
    await runCommand(window, "File: Open File...", { asks: true });
    await answerDialog(window, "Open File", claude);
    await expect(window.getByRole("tab", { name: "CLAUDE.md", selected: true })).toBeVisible();
    await window.keyboard.press("ControlOrMeta+End");
    await window.keyboard.type("mine");
    await runCommand(window, "Captain Grid: Add Agent Instructions");
    await expect(window.locator(".notifications-toasts")).toContainText(
      `Save ${claude} first. Then Captain Grid can add the line`,
    );
    expect(readFileSync(agents, "utf8")).toBe("# Agents\n");
    await runCommand(window, "File: Revert File");
  } finally {
    rmSync(claude, { force: true });
    rmSync(agents, { force: true });
  }
});

/**
 * *Add Agent Instructions*: when the write to `CLAUDE.md` fails after the
 * write to `AGENTS.md` worked, the line in `AGENTS.md` stays and opens, and
 * the error names `CLAUDE.md`. A folder named `CLAUDE.md` makes the write fail.
 */
test("Add Agent Instructions keeps the line in AGENTS.md when CLAUDE.md fails, and names it", async ({
  window,
}) => {
  const agents = join(WORKSPACE, "AGENTS.md");
  const claude = join(WORKSPACE, "CLAUDE.md");
  writeFileSync(agents, "# Agents\n");
  mkdirSync(claude);
  try {
    await runCommand(window, "View: Close All Editors");
    await runCommand(window, "Captain Grid: Add Agent Instructions");
    await expect(window.locator(".notifications-toasts")).toContainText(
      `Captain Grid could not add the line to ${claude}`,
    );
    await expect(window.getByRole("tab", { name: "AGENTS.md", selected: true })).toBeVisible();
    expect(readFileSync(agents, "utf8")).toBe(`# Agents\n\n${AGENTS_LINE}\n`);
  } finally {
    rmSync(agents, { force: true });
    rmSync(claude, { force: true, recursive: true });
  }
});
