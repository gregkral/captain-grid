import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Page } from "@playwright/test";
import {
  TRUST_FOLDER,
  UNTRUSTED_ADVICE,
  UNTRUSTED_HEADLINE,
} from "../src/view/messages.ts";
import { FRUIT_PARQUET, place } from "./files.ts";
import {
  activeWebview,
  counted,
  expect,
  explorerItem,
  linkReply,
  openLink,
  PACE,
  statusTab,
  STORAGE,
  test,
  WORKSPACE,
} from "./vscode.ts";

/**
 * An untrusted folder (ADR-0104): the suite's second launch mode, with
 * workspace trust on and the folder not trusted. Captain Grid runs, each tab
 * that would read a file opens and says so on the failure card the viewer and
 * the comparison share, and an agent gets `untrusted_folder` at once.
 */
test.use({ untrusted: true });

/** What an agent reads in a folder that is not trusted. */
const REFUSED = {
  version: 1,
  error: {
    code: "untrusted_folder",
    message:
      "This folder is not trusted. Ask the user to trust it (Manage Workspace Trust), then try again.",
  },
};

/** The reply of the link with this `reply` id comes at once, and it says `untrusted_folder`. */
async function expectRefused(id: string): Promise<void> {
  await expect.poll(() => linkReply(id), { timeout: 15_000 * PACE }).toEqual(REFUSED);
}

/** The tab in front shows the notice, with its two buttons, and no others. */
async function expectNotice(grid: FrameLocator): Promise<void> {
  const card = grid.getByRole("alert");
  await expect(card).toContainText(UNTRUSTED_HEADLINE);
  await expect(card).toContainText(UNTRUSTED_ADVICE);
  await expect(card.getByRole("button")).toHaveText([TRUST_FOLDER, "Show Log"]);
}

/** Write a pair of CSV files into the workspace, and give back where each is. */
function writePair(name: string): { left: string; right: string } {
  const left = join(WORKSPACE, `${name}-old.csv`);
  const right = join(WORKSPACE, `${name}-new.csv`);
  writeFileSync(left, "id,who\n1,ann\n2,bob\n");
  writeFileSync(right, "id,who\n1,ann\n2,bea\n");
  return { left, right };
}

/** Open `file` from the explorer, as a user does: a click, which Captain Grid's custom editor takes. */
async function openFromExplorer(window: Page, file: string): Promise<void> {
  await (await explorerItem(window, file)).click();
}

/** The status bar's item that says the window is in Restricted Mode. */
const restricted = (window: Page) =>
  window.locator(".statusbar-item", { hasText: "Restricted Mode" });

/** The tab in front has its grid in place of the notice: the viewer's, of the fruit file. */
async function expectFruitGrid(grid: FrameLocator, name: string): Promise<void> {
  await expect(grid.getByRole("grid", { name: `${name}, 1,000 rows, 1 column` })).toBeVisible({
    timeout: 60_000 * PACE,
  });
  await expect(grid.getByRole("alert")).toHaveCount(0);
}

/** The tab in front has its grid in place of the notice: a comparison of one changed row. */
async function expectChangedRow(grid: FrameLocator): Promise<void> {
  await expect(statusTab(grid, "Differences")).toHaveAccessibleName("1 difference", {
    timeout: 60_000 * PACE,
  });
  await counted(grid, { changed: 1, added: 0, removed: 0 });
  await expect(grid.getByRole("alert")).toHaveCount(0);
}

/** VS Code's own trust page, drawn as a modal editor, so it has no tab to look for. */
const trustPage = (window: Page) => window.getByText("You are in Restricted Mode", { exact: true });

/** Trust Folder… on the tab in front, to VS Code's own trust page. */
async function openTrustPage(window: Page, grid: FrameLocator): Promise<void> {
  await grid.getByRole("button", { name: TRUST_FOLDER, exact: true }).click();
  await expect(trustPage(window)).toBeVisible();
}

/** Close VS Code's trust page by its button: an Escape stays in a tab's page, which keeps the focus. */
async function closeTrustPage(window: Page): Promise<void> {
  const close = window.getByRole("button", { name: /^Close Modal Editor/ });
  await close.click();
  await expect(close).toHaveCount(0);
}

/**
 * Trust the folder on VS Code's own page, and close the page, with a mark on the
 * window that a reload takes away. Gives back whether the mark is still there.
 */
async function trustFolder(window: Page, grid: FrameLocator): Promise<() => Promise<boolean>> {
  await window.evaluate(() => {
    (globalThis as { sameWindow?: boolean }).sameWindow = true;
  });
  await openTrustPage(window, grid);
  await window.getByRole("button", { name: "Trust", exact: true }).click();
  await expect(restricted(window)).toHaveCount(0);
  await closeTrustPage(window);
  return () => window.evaluate(() => (globalThis as { sameWindow?: boolean }).sameWindow === true);
}

test("when the folder is trusted, each tab with the notice loads, in the same window", async ({
  window,
}) => {
  const file = await place(window, FRUIT_PARQUET);
  await openFromExplorer(window, file);
  await expectNotice(activeWebview(window));

  const { left, right } = writePair("loads");
  await openLink(window, "compare", { left, right });
  await expect(window.getByRole("tab", { name: /loads-old\.csv/, selected: true })).toBeVisible();
  await expectNotice(activeWebview(window));

  // A tab closed before trust is not opened again.
  await openLink(window, "view", { file: right });
  await expect(window.getByRole("tab", { name: "loads-new.csv", selected: true })).toBeVisible();
  await expectNotice(activeWebview(window));
  await window
    .getByRole("tab", { name: "loads-new.csv", selected: true })
    .getByRole("button", { name: /^Close/ })
    .click();
  await expect(window.getByRole("tab", { name: "loads-new.csv", exact: true })).toHaveCount(0);

  const sameWindow = await trustFolder(window, activeWebview(window));

  // The tab in front loads with no click, and the tab behind it loads too.
  await expectChangedRow(activeWebview(window));
  await window.getByRole("tab", { name: file }).click();
  await expectFruitGrid(activeWebview(window), file);

  await expect(window.getByRole("tab", { name: "loads-new.csv", exact: true })).toHaveCount(0);
  await expect(window.locator(".tabs-container").getByRole("tab")).toHaveCount(2);
  expect(await sameWindow(), "VS Code did not reload the window").toBe(true);
});

/**
 * Rows in the file of the second view: the link came 1.1 s after trust and
 * the reply 6 s after it, in a run alone; 8 s beside three other workers.
 */
const SECOND_VIEW_ROWS = 6_000_000;

/**
 * A viewer's second link while the load after trust still reads: the reply is
 * the file's, not the old failure. The read must last longer than the link
 * takes to arrive, so the file is big. It is not bigger: the
 * engine's read of 24,000,000 rows took 3.8 GB, and the container's memory
 * is shared by every worker, so the system stopped the engine (SIGKILL).
 */
test("a second view of a tab that still loads after trust replies with the file", async ({
  window,
}) => {
  test.setTimeout(180_000 * PACE);
  const path = join(WORKSPACE, "second-view.csv");
  writeFileSync(path, "id,n,label\n");
  const part = 1_000_000;
  for (let first = 0; first < SECOND_VIEW_ROWS; first += part) {
    const lines = Array.from({ length: part }, (_, at) => `${first + at},${at},r${at}`);
    appendFileSync(path, `${lines.join("\n")}\n`);
  }
  const before = randomUUID();
  await openLink(window, "view", { file: path, reply: before });
  await expectRefused(before);
  await expectNotice(activeWebview(window));

  await openTrustPage(window, activeWebview(window));
  await window.getByRole("button", { name: "Trust", exact: true }).click();
  await expect(restricted(window)).toHaveCount(0);
  const after = randomUUID();
  await openLink(window, "view", { file: path, reply: after });
  await expect.poll(() => linkReply(after), { timeout: 120_000 * PACE }).toBeDefined();
  expect(linkReply(after)).toMatchObject({ version: 1, rows: SECOND_VIEW_ROWS });
  rmSync(path);
});

/** Each kind of tab, opened in front with its notice: the viewer and the comparison read the same. */
const KINDS = {
  viewer: async (window: Page) => {
    await openFromExplorer(window, await place(window, FRUIT_PARQUET));
  },
  comparison: async (window: Page) => {
    await openLink(window, "compare", writePair("kind"));
    await expect(window.getByRole("tab", { name: /kind-old\.csv/, selected: true })).toBeVisible();
  },
};

for (const [kind, open] of Object.entries(KINDS)) {
  test(`a user who closes the trust page without trusting keeps the notice: ${kind}`, async ({
    window,
  }) => {
    await open(window);
    const grid = activeWebview(window);
    await expectNotice(grid);
    await openTrustPage(window, grid);
    await closeTrustPage(window);
    await expect(restricted(window)).toBeVisible();
    await expectNotice(activeWebview(window));
  });

  test(`Trust Folder… is reached by keyboard and opens VS Code's own trust page: ${kind}`, async ({
    window,
  }) => {
    await open(window);
    const grid = activeWebview(window);
    await expectNotice(grid);

    // Into the page, at the card's headline: the next stop is the card's first button.
    await grid.getByText(UNTRUSTED_HEADLINE).click();
    await window.keyboard.press("Tab");
    const trust = grid.getByRole("button", { name: TRUST_FOLDER, exact: true });
    await expect(trust).toBeFocused();
    await window.keyboard.press("Enter");
    await expect(trustPage(window)).toBeVisible();
  });
}

/** A repository of its own in a folder of the workspace: `orders.csv` committed, then changed on disk. */
function changedInGit(): string {
  const repo = join(WORKSPACE, "repo");
  rmSync(repo, { recursive: true, force: true });
  mkdirSync(repo);
  const file = join(repo, "orders.csv");
  writeFileSync(file, "id,who\n1,ann\n2,bob\n");
  for (const args of [
    ["init", "--quiet"],
    ["add", "orders.csv"],
    ["-c", "user.name=e2e", "-c", "user.email=e2e@example.com", "commit", "--quiet", "-m", "old"],
  ]) {
    execFileSync("git", args, { cwd: repo });
  }
  writeFileSync(file, "id,who\n1,ann\n2,bea\n");
  return file;
}

/** A comparison at `ref` shows the notice, and after trust git holds nothing there. */
async function expectNothingInGitAfterTrust(window: Page, ref: string): Promise<void> {
  const file = changedInGit();
  const id = randomUUID();
  await openLink(window, "compare", { left: file, leftRef: ref, right: file, reply: id });
  await expectRefused(id);
  const tab = window.getByRole("tab", { name: `orders.csv (${ref}) ↔ orders.csv` });
  await expect(tab).toBeVisible();
  await expectNotice(activeWebview(window));

  await trustFolder(window, activeWebview(window));

  await expect(tab).toHaveCount(0, { timeout: 30_000 * PACE });
  await expect(window.getByText(`git holds no orders.csv at ${ref}.`).first()).toBeVisible();
}

/**
 * `captain-grid changes` before trust (spec stories 13, 16): its tab shows the
 * notice, and after trust it reads the git side, whichever of the tab and the
 * git extension comes first (`readGitSide`). The suite turns git off, so these
 * tests turn it on.
 */
test.describe(() => {
  test.use({ settings: { "git.enabled": true } });

  test("a comparison at a git ref shows the notice, and reads git when the folder is trusted", async ({
    window,
  }) => {
    const file = changedInGit();
    const id = randomUUID();
    await openLink(window, "compare", { left: file, leftRef: "HEAD", right: file, reply: id });
    await expectRefused(id);
    const tab = window.getByRole("tab", { name: "orders.csv (HEAD) ↔ orders.csv", selected: true });
    await expect(tab).toBeVisible();
    await expectNotice(activeWebview(window));

    const sameWindow = await trustFolder(window, activeWebview(window));

    await expect(tab).toBeVisible();
    await expectChangedRow(activeWebview(window));
    expect(await sameWindow(), "VS Code did not reload the window").toBe(true);
  });

  test("a comparison at a ref git does not hold closes after trust, and says so", async ({
    window,
  }) => {
    await expectNothingInGitAfterTrust(window, "no-such-ref");
  });
});

/** With git turned off, no provider ever comes, and that is also nothing there. */
test("a comparison at a git ref with git turned off closes after trust, and says so", async ({
  window,
}) => {
  await expectNothingInGitAfterTrust(window, "HEAD");
});

test("a viewer and a comparison each show the notice, so the custom editor opens before trust", async ({
  window,
}) => {
  await expect(restricted(window)).toBeVisible();

  const file = await place(window, FRUIT_PARQUET);
  await openFromExplorer(window, file);
  // Selected: the custom editor's own tab stands behind it until it closes.
  await expect(window.getByRole("tab", { name: file, selected: true })).toBeVisible();
  await expectNotice(activeWebview(window));

  const { left, right } = writePair("untrusted");
  await openLink(window, "compare", { left, right });
  await expect(window.getByRole("tab", { name: /untrusted-old\.csv/ })).toBeVisible();
  await expectNotice(activeWebview(window));
});

test("an agent's call fails at once with untrusted_folder, and its tab stays", async ({
  window,
}) => {
  const { left, right } = writePair("agent");
  const compared = randomUUID();
  await openLink(window, "compare", { left, right, reply: compared });
  await expectRefused(compared);
  await expectNotice(activeWebview(window));

  const viewed = randomUUID();
  await openLink(window, "view", { file: left, reply: viewed });
  await expectRefused(viewed);
  await expectNotice(activeWebview(window));

  // `captain-grid changes`: git does not run here, and that is not `not_in_git`.
  const changes = randomUUID();
  await openLink(window, "compare", { left, leftRef: "HEAD", right: left, reply: changes });
  await expectRefused(changes);
  await expect(
    window.getByRole("tab", { name: "agent-old.csv (HEAD) ↔ agent-old.csv", selected: true }),
  ).toBeVisible();
  await expectNotice(activeWebview(window));
});

/**
 * A [[check]] (`tab=false`) in a folder that is not trusted: the reply is
 * `untrusted_folder` at once, as a tab call's is, and no tab opens.
 */
test("an agent's check fails at once with untrusted_folder, and opens no tab", async ({
  window,
}) => {
  const { left, right } = writePair("check");
  const compared = randomUUID();
  await openLink(window, "compare", { left, right, tab: "false", reply: compared });
  await expectRefused(compared);

  const viewed = randomUUID();
  await openLink(window, "view", { file: left, tab: "false", reply: viewed });
  await expectRefused(viewed);

  // A git version: the check is refused before git is read.
  const versioned = randomUUID();
  await openLink(window, "compare", {
    left,
    leftRef: "HEAD",
    right: left,
    tab: "false",
    reply: versioned,
  });
  await expectRefused(versioned);

  await expect(window.getByRole("tab", { name: /check-old\.csv/ })).toHaveCount(0);
});

/**
 * Setup is not gated: with no environment, it starts as Captain Grid starts,
 * with no click, and a file opened meanwhile shows the notice with no wait.
 */
test.describe(() => {
  // uv, Python and the packages come from this profile's cache and its storage.
  test.setTimeout(5 * 60_000 * PACE);

  test.beforeEach(() => {
    rmSync(join(STORAGE, "environment"), { recursive: true, force: true });
  });

  test("setup runs as usual", async ({ window }) => {
    await expect(window.getByRole("tab", { name: /Captain Grid Setup/ })).toBeVisible({
      timeout: 60_000 * PACE,
    });
    const file = await place(window, FRUIT_PARQUET);
    await openFromExplorer(window, file);
    await expectNotice(activeWebview(window));
    await expect
      .poll(() => existsSync(join(STORAGE, "environment", "captain-grid-pins.json")), {
        timeout: 4 * 60_000 * PACE,
      })
      .toBe(true);
    await expectNotice(activeWebview(window));
  });
});
