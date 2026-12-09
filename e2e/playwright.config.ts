import { join } from "node:path";
import { defineConfig } from "@playwright/test";
import { E2E, hasEnvironment, LOOK, PACE, SLOW } from "./vscode.ts";

/**
 * The UI suite (ADR-0050, ADR-0077, ADR-0079): VS Code in the container
 * (`make test-e2e`) or the installed one (`make test-e2e-mac`), in `WORKERS=`
 * windows at once: unless set, 4 on macOS and on Linux (the suite's
 * container), and 1 on Windows until its runner is checked with more.
 *
 * `setup` is a new user's first use, which builds the managed environment in
 * the profile; it runs alone first, as every other test depends on it, and
 * `REUSE=1` runs them with `--no-deps` over the profile the last run left.
 * Each worker of `ui` then takes its own copy of that profile and its own
 * workspace (`ownFolders` in vscode.ts), so its tests spread over the
 * workers one by one (`fullyParallel`), and each still gets a new window.
 *
 * A look (`LOOK=1`) runs the `look` project in place of `ui`: one window, on a
 * worker's copy of the last profile. It depends on the setup test only when
 * that profile has no environment yet, and it writes no report, so the last
 * run's report stays.
 */
export default defineConfig<object, { ownProfile: boolean }>({
  testDir: ".",
  outputDir: join(E2E, "results"),
  workers: Number(process.env.WORKERS) || (process.platform === "win32" ? 1 : 4),
  fullyParallel: true,
  forbidOnly: true,
  // A failed test runs once more, and only that retry records its trace and
  // video (the window fixture in vscode.ts): a pass records nothing, so the
  // run spends no time on files it would delete. A test that fails and then
  // passes shows as flaky in the report. `KEEP=1` records every try.
  retries: 1,
  // A window opens, types and waits for a webview; a minute is generous for
  // anything but the environment build, which sets its own. `SLOW=` pauses
  // before every action, so a watched run gets five; a test that sets its own
  // keeps it, and those minutes leave room for a watched run as they are.
  // `PACE` stretches both on a CI runner.
  timeout: (SLOW ? 300_000 : 60_000) * PACE,
  expect: { timeout: 15_000 * PACE },
  reporter: LOOK
    ? [["list"]]
    : [
        ["list"],
        ["html", { outputFolder: join(E2E, "report"), open: "never" }],
        ["./timing-reporter.ts"],
      ],
  globalSetup: "./prepare.ts",
  projects: [
    { name: "setup", testMatch: /setup\.ts$/, use: { ownProfile: false } },
    LOOK
      ? {
          name: "look",
          testMatch: /ui-look\.ts$/,
          dependencies: hasEnvironment() ? [] : ["setup"],
          retries: 0,
        }
      : { name: "ui", testMatch: /\.spec\.ts$/, dependencies: ["setup"] },
  ],
});
