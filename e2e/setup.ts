import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { SHARED_ROWS_CSV, place } from "./files.ts";
import {
  activeWebview,
  expect,
  explorerMenu,
  openLink,
  PACE,
  STORAGE,
  test,
  WORKSPACE,
} from "./vscode.ts";

// uv, then Python, then the lock's packages, all downloaded into an empty profile.
test.setTimeout(10 * 60_000 * PACE);

/** How long setup may take in the container: the downloads, from nothing. */
const SETUP = 9 * 60_000 * PACE;

/**
 * Setup starts as Captain Grid starts, with no click, and the status bar says
 * so while it runs. On a fresh install the setup tab opens by itself, with
 * the setup card. A viewer and a comparison opened while setup runs each
 * show the setup card in their tab, with their files' names and no
 * notification, and each opens when setup is done, and the setup tab then
 * says Ready (ADR-0080), with Open a File…, Compare Two Files… and Close,
 * which open their tabs in its group or close it. This one test holds the viewer and the comparison to
 * parity. Setup in the container can end before the test looks, or before a
 * tab shows its card (the 300 ms quiet rule): the test then holds only that
 * the environment is there with no click, and that the file opens.
 */
test("setup starts with no click and opens the setup tab, and a file opened during it shows the setup card, and then opens", async ({
  window,
}) => {
  const stamp = join(STORAGE, "environment", "captain-grid-pins.json");
  expect(existsSync(stamp), "the profile starts with no environment").toBe(false);
  // Nothing clicked yet: the setup tab opens by itself, with its card.
  const setupTab = window.getByRole("tab", { name: /Captain Grid Setup/ });
  await expect(setupTab).toBeVisible({ timeout: 60_000 * PACE });
  const setupPage = activeWebview(window);
  const running = setupPage
    .locator(".setup")
    .filter({ hasText: "Setting up Captain Grid" })
    .filter({
      has: setupPage.getByText("You can open a file now. It opens when setup is done.", {
        exact: true,
      }),
    });
  const ready = setupPage.locator(".setup").filter({ hasText: "Captain Grid is ready" });
  await expect(running.or(ready).first()).toBeVisible({ timeout: 60_000 * PACE });
  // It opened by itself, so it took no focus: no button on its card has it.
  const focused = await setupPage
    .locator(".setup")
    .first()
    .evaluate((card) => card.ownerDocument.activeElement?.tagName);
  expect(focused).not.toBe("BUTTON");
  // The status-bar item says setup runs, or it is done.
  const status = window
    .locator("#workbench\\.parts\\.statusbar")
    .getByText("Captain Grid: setting up", { exact: true });
  await expect
    .poll(async () => (await status.isVisible()) || existsSync(stamp), { timeout: SETUP })
    .toBe(true);
  const file = await place(window, SHARED_ROWS_CSV);
  const left = join(WORKSPACE, "setup-old.csv");
  const right = join(WORKSPACE, "setup-new.csv");
  writeFileSync(left, "id,who\n1,ann\n2,bob\n");
  writeFileSync(right, "id,who\n1,ann\n2,bea\n");

  await explorerMenu(window, file, "Open with Captain Grid");
  const viewer = activeWebview(window);
  await cardOrGrid(
    window,
    viewer,
    "shared-rows.csv opens when setup is done.",
    viewer.getByText("name", { exact: true }).first(),
  );

  await openLink(window, "compare", { left, right });
  const pair = activeWebview(window);
  await cardOrGrid(
    window,
    pair,
    "setup-old.csv and setup-new.csv open when setup is done.",
    pair.getByText("bea", { exact: true }),
  );

  // Both open when setup is done, with no second click.
  await expect(pair.getByText("bea", { exact: true })).toBeVisible({ timeout: SETUP });
  await window.getByRole("tab", { name: /shared-rows\.csv/ }).click();
  const shown = activeWebview(window);
  await expect(shown.getByText("name", { exact: true }).first()).toBeVisible({ timeout: SETUP });
  for (const header of ["id", "amount"]) {
    await expect(shown.getByText(header, { exact: true }).first()).toBeVisible();
  }
  await expect(shown.getByText("alice", { exact: true })).toBeVisible();
  await expect(shown.getByText("10", { exact: true })).toBeVisible();
  expect(existsSync(stamp)).toBe(true);
  // Setup ended, and its status-bar item went with it.
  await expect(status).not.toBeVisible();
  // The setup tab is still there, and says Ready, with no Cancel: what the
  // user can do now, and its three buttons, Open a File… the primary one.
  await setupTab.click();
  const done = activeWebview(window);
  await expect(done.getByText("Captain Grid is ready", { exact: true })).toBeVisible();
  await expect(
    done.getByText("You can now open a file or compare two files.", { exact: true }),
  ).toBeVisible();
  await expect(done.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  // The clock stopped and says how long setup took.
  await expect(done.locator(".setupclock")).toHaveText(/^Done in (\d+ min )?\d+ s$/);
  await expect(done.locator(".setupbuttons button")).toHaveText([
    "Open a File…",
    "Compare Two Files…",
    "Close",
  ]);
  await expect(done.getByRole("button", { name: "Open a File…", exact: true })).toHaveClass(
    /primary/,
  );
  // Each button opens its tab in the setup tab's group, as its command does.
  const group = window.locator(".editor-group-container").filter({ has: setupTab });
  await done.getByRole("button", { name: "Open a File…", exact: true }).click();
  await expect(group.getByRole("tab", { name: /^Viewer/ })).toBeVisible();
  await setupTab.click();
  await activeWebview(window)
    .getByRole("button", { name: "Compare Two Files…", exact: true })
    .click();
  await expect(group.getByRole("tab", { name: /^New Comparison/ })).toBeVisible();
  // Close closes the setup tab.
  await setupTab.click();
  await activeWebview(window).getByRole("button", { name: "Close", exact: true }).click();
  await expect(setupTab).toHaveCount(0);
});

/**
 * Wait for the tab's setup card, naming its files as `waits` says, or for
 * `opened`, its grid, when setup ended before the card showed. Either way,
 * no notification says setup.
 */
async function cardOrGrid(
  window: Page,
  tab: FrameLocator,
  waits: string,
  opened: Locator,
): Promise<void> {
  // The heading, the file line and Cancel, on one card.
  const card = tab
    .locator(".setup")
    .filter({ hasText: "Setting up Captain Grid" })
    .filter({ has: tab.getByText(waits, { exact: true }) })
    .filter({ has: tab.getByRole("button", { name: "Cancel", exact: true }) });
  await expect(card.or(opened).first()).toBeVisible({ timeout: 60_000 * PACE });
  await noSetupNotification(window);
}

/** No notification says setup: the tabs and the status bar say it (ADR-0080). */
async function noSetupNotification(window: Page): Promise<void> {
  await expect(
    window.locator(".notification-toast").filter({ hasText: /Captain Grid/ }),
  ).toHaveCount(0);
}
