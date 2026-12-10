import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { SHARED_ROWS_CSV, place } from "./files.ts";
import { prepareFromPackage } from "./prepare.ts";
import {
  activeWebview,
  expect,
  explorerMenu,
  openLink,
  PACE,
  runCommand,
  STORAGE,
  test as base,
  userKeybindings,
  WORKSPACE,
} from "./vscode.ts";

/**
 * `test`, with a retry that starts from nothing, as the first try did: the
 * first try built the environment, so a retry on that profile cannot see a
 * fresh install. Before the window opens, the retry makes the profile and the
 * workspace anew and installs the same .vsix (`prepareFromPackage`, as the run's
 * global setup does).
 */
const test = base.extend<{ fromNothing: void }>({
  fromNothing: [
    async ({}, use, testInfo) => {
      if (testInfo.retry > 0) {
        prepareFromPackage(false);
      }
      await use();
    },
    { auto: true },
  ],
});

// uv, then Python, then the lock's packages, all downloaded into an empty profile.
test.setTimeout(10 * 60_000 * PACE);

/** How long setup may take in the container: the downloads, from nothing. */
const SETUP = 9 * 60_000 * PACE;

/**
 * Setup starts as Captain Grid starts, with no click. The status bar says so
 * while it runs. On a fresh install the setup tab opens by itself, with the
 * setup card. A viewer and a comparison opened while setup runs each show
 * the setup card in their tab. The card names their files, and there is no
 * notification. Each tab opens when setup is done. Then the setup tab says
 * Ready (ADR-0080). The tabs opened before Ready do not close it.
 *
 * On the Ready card, Open a File… and Compare Two Files… open their tabs in
 * its group. Close closes it. Any Captain Grid tab that opens after Ready
 * closes it, from its card or from the Explorer. This one test holds the
 * viewer and the comparison to parity.
 *
 * Setup in the container can end before the test looks. It can also end
 * before a tab shows its card (the 300 ms quiet rule). Then the test holds
 * only that the environment is there with no click, and that the file opens.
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

  // Whether setup still ran before the first tab opened, and after the last.
  const runningBeforeOpen = await status.isVisible();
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
  const runningAfterOpen = await status.isVisible();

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
  // Tabs opened while setup runs do not close the setup tab: it is still
  // there at Ready. When setup ended before they opened, they closed it.
  // When setup ended between the two, either can be true. But there is
  // never more than one setup tab.
  if (runningAfterOpen) {
    await expect(setupTab).toBeVisible();
  } else if (!runningBeforeOpen) {
    await expect(setupTab).toHaveCount(0);
  } else {
    expect(await setupTab.count(), "one setup tab at most").toBeLessThanOrEqual(1);
  }
  // The status-bar item is gone after Ready, and the palette does not show
  // *showSetup*, so a key shows the setup tab, or opens it again.
  userKeybindings([{ key: SHOW_SETUP_KEY, command: "captainGrid.showSetup" }]);
  try {
    // It says Ready, with no Cancel: what the user can do now, and its three
    // buttons, Open a File… the primary one.
    const done = await reopenSetupTab(window, setupTab);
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
    // The user opened it, so Open a File… takes the focus: Enter opens a file.
    await expect(done.getByRole("button", { name: "Open a File…", exact: true })).toBeFocused();
    // After Ready, the setup tab has done its work: each Captain Grid tab that
    // opens now opens in its group and closes it. Compare Two Files… first.
    const group = await groupOf(window, setupTab);
    await done.getByRole("button", { name: "Compare Two Files…", exact: true }).click();
    await expect(group.getByRole("tab", { name: /^New Comparison/ })).toBeVisible();
    await expect(setupTab).toHaveCount(0);
    // Open a File… opens an empty Viewer in the setup tab's group.
    let again = await reopenSetupTab(window, setupTab);
    const viewerGroup = await groupOf(window, setupTab);
    await again.getByRole("button", { name: "Open a File…", exact: true }).click();
    await expect(viewerGroup.getByRole("tab", { name: /^Viewer/ })).toBeVisible();
    await expect(setupTab).toHaveCount(0);
    // Close closes it.
    again = await reopenSetupTab(window, setupTab);
    // A click just after the tab opens again can land before VS Code has put
    // the tab's page in place, and then it does nothing (seen in 3 runs):
    // click again until the tab is gone.
    await expect(async () => {
      await again
        .getByRole("button", { name: "Close", exact: true })
        .click({ timeout: 2_000 * PACE });
      await expect(setupTab).toHaveCount(0, { timeout: 2_000 * PACE });
    }).toPass({ timeout: 15_000 * PACE });
    // A viewer opened from the Explorer closes it too.
    await runCommand(window, "Refresh Explorer");
    await reopenSetupTab(window, setupTab);
    await explorerMenu(window, "setup-old.csv", "Open with Captain Grid");
    // Its viewer, not the comparison of setup-old.csv and setup-new.csv.
    await expect(window.getByRole("tab", { name: /^setup-old\.csv(?!.*setup-new)/ })).toBeVisible();
    await expect(setupTab).toHaveCount(0);
  } finally {
    // The other workers copy this profile: leave it with no keybindings.
    userKeybindings();
  }
});

/** A key that runs *showSetup*: no other command and no tab takes it. */
const SHOW_SETUP_KEY = "ctrl+alt+shift+f12";
/** The same key, as Playwright spells it. */
const SHOW_SETUP_PRESS = "Control+Alt+Shift+F12";

/**
 * Open the setup tab again by its key, wait for its Ready card in the tab in
 * front, and answer with its page.
 */
async function reopenSetupTab(window: Page, setupTab: Locator): Promise<FrameLocator> {
  // VS Code can read the keybindings file late, and then a press does
  // nothing: press again until the Ready card is in front. The setup tab can
  // be open behind another tab, so that it is visible does not show that the
  // key worked.
  const page = activeWebview(window);
  await expect(async () => {
    await window.keyboard.press(SHOW_SETUP_PRESS);
    await expect(setupTab).toBeVisible({ timeout: 2_000 * PACE });
    await expect(page.getByText("Captain Grid is ready", { exact: true })).toBeVisible({
      timeout: 2_000 * PACE,
    });
  }).toPass({ timeout: 30_000 * PACE });
  return page;
}

/** The editor group that holds `tab`, by its place, so it is found after the tab is gone. */
async function groupOf(window: Page, tab: Locator): Promise<Locator> {
  const groups = window.locator(".editor-group-container");
  const held = await tab.elementHandle();
  const index = await groups.evaluateAll(
    (all, inside) => all.findIndex((group) => group.contains(inside)),
    held,
  );
  expect(index, "the tab is in an editor group").toBeGreaterThanOrEqual(0);
  return groups.nth(index);
}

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
