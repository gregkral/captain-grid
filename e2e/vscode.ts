import { spawnSync } from "node:child_process";
import {
  existsSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import {
  _electron,
  test as base,
  expect,
  type CDPSession,
  type ElectronApplication,
  type Frame,
  type FrameLocator,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import type { PageChoice } from "../src/view/columns-page.ts";
import { HOVER_WAIT } from "../src/view/hover.ts";
import { BAR_GROUPS, BAR_STEPS, FOCUS_LEAST, barReached } from "../src/view/room.ts";
import type { BarStep } from "../src/view/room.ts";
import { ORPHANED, REOPEN } from "../src/view/messages.ts";
import { QUIET } from "../src/view/late.ts";
import { shortCount } from "../src/view/numeral.ts";
import { Locks } from "./locks.ts";
import { inkAcross, inkOnScreen } from "./pixels.ts";

/**
 * The installed VS Code, on a profile of its own, over an empty workspace
 * (ADR-0050).
 *
 * Everything a run writes is under `tmp/e2e/`: the profile (its user data, its
 * extensions, the storage VS Code keeps across profiles, and uv's cache, so
 * that the environment really is built from nothing), the workspace the tests
 * copy their files into, the Marketplace extensions kept between runs
 * (`MARKETPLACE`), the report, and each test's trace, screenshot and video.
 * The user's own VS Code is never touched. In a worktree the profile is
 * in the system's temporary folder instead (`PROFILE`).
 */

export const ROOT = resolve(__dirname, "..");
export const E2E = join(ROOT, "tmp", "e2e");
/** The locks a test takes for what the machine shares (`clipboard`, `front`). */
const LOCKS_FOLDER = join(E2E, "locks");
const LOCKS = new Locks(LOCKS_FOLDER);
/**
 * The longest path macOS lets a Unix socket have. VS Code puts its main socket
 * in the user data folder, as `<version>-main.sock`, and does not start when
 * that path is longer.
 */
const SOCKET_ROOM = 103;
/** The socket's name with a long version, to measure the folder against. */
const SOCKET = "1.999.99-main.sock";
/** A worker's copy of the profile is beside it, with this after its name (`ownFolders`). */
const WORKER_SUFFIX = "-99";

/**
 * The profile: under `tmp/e2e/` when VS Code's socket fits there, as it does in
 * the main checkout. A worktree's path is deeper, so there the profile goes to
 * a short folder in the system's temporary folder, one for each checkout.
 * `E2E_PROFILE` puts it where it says. Each worker's copy, `<profile>-<index>`,
 * must fit too.
 */
export const PROFILE = profileFolder();

function profileFolder(): string {
  const chosen = process.env.E2E_PROFILE;
  if (chosen) {
    return resolve(chosen);
  }
  const here = join(E2E, "profile");
  if (join(here + WORKER_SUFFIX, "data", SOCKET).length <= SOCKET_ROOM) {
    return here;
  }
  const checkout = createHash("sha256").update(ROOT).digest("hex").slice(0, 8);
  const short = join(tmpdir(), `cg-e2e-${checkout}`);
  if (join(short + WORKER_SUFFIX, "data", SOCKET).length > SOCKET_ROOM) {
    throw new Error(
      `VS Code's socket path is too long under ${short}; set E2E_PROFILE to a shorter folder.`,
    );
  }
  return short;
}
/**
 * The folders that a window, the CLI and a test read and write, in the
 * profile and workspace that `useFolders` last named: at first `PROFILE` and
 * the run's `workspace`, which `prepare` and the setup test use, and in a
 * worker of the `ui` project that worker's own copies (`ownFolders`). They are
 * `let`, so a spec must read them as a test runs, not as the spec loads.
 */
let DATA = "";
let USER = "";
/** Each workspace's `workspaceState`, in a folder named for the workspace. */
let WORKSPACE_STATE = "";
/** What VS Code remembers for the whole profile, such as the side bar's width. */
let GLOBAL_STATE = "";
/** What VS Code remembers in the profile's shared data folder, such as the folders the user trusted. */
let SHARED_STATE = "";
let UV_CACHE = "";
let PROFILE_ARGS: string[] = [];
export let WORKSPACE = "";
/** Where Captain Grid keeps the managed environment in this profile (ADR-0034). */
export let STORAGE = "";

/** Read and write `profile` and `workspace` from now on. */
function useFolders(profile: string, workspace: string): void {
  DATA = join(profile, "data");
  USER = join(DATA, "User");
  WORKSPACE_STATE = join(USER, "workspaceStorage");
  GLOBAL_STATE = join(USER, "globalStorage", "state.vscdb");
  SHARED_STATE = join(profile, "shared", "sharedStorage", "state.vscdb");
  UV_CACHE = join(profile, "uv-cache");
  PROFILE_ARGS = [
    `--user-data-dir=${DATA}`,
    `--extensions-dir=${join(profile, "extensions")}`,
    `--shared-data-dir=${join(profile, "shared")}`,
  ];
  WORKSPACE = workspace;
  STORAGE = join(USER, "globalStorage", EXTENSION_ID.toLowerCase());
}

/**
 * Give this worker its own copy of the whole profile, as the setup test or the
 * last run left it (user data with the managed environment, extensions, uv's
 * cache), and its own empty workspace, both named by its parallel index. A
 * test in one worker then never sees another worker's settings, extensions,
 * tabs or files. On macOS the copy is an APFS clone, which takes almost no
 * time and no disk; elsewhere it is a plain copy.
 */
function ownFolders(index: number): void {
  const profile = `${PROFILE}-${index}`;
  const workspace = join(E2E, "workers", String(index), "workspace");
  rmSync(profile, { recursive: true, force: true });
  rmSync(workspace, { recursive: true, force: true });
  copyTree(PROFILE, profile);
  mkdirSync(workspace, { recursive: true });
  useFolders(profile, workspace);
}

/** Copy the folder `from` to `to`: an APFS clone on macOS (`cp -c`), a plain copy elsewhere. */
function copyTree(from: string, to: string): void {
  if (process.platform !== "darwin") {
    cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    return;
  }
  const ran = spawnSync("cp", ["-cR", from, to], { encoding: "utf8" });
  if (ran.status !== 0) {
    throw new Error(`Copying the profile ${from} to ${to} failed:\n${ran.stderr}`);
  }
}

/**
 * The VS Code to run: on macOS its app bundle, on Windows the folder its
 * `Code.exe` is in, on Linux the folder its `code` is in. `CODE=` names
 * another, such as Insiders; unset, it is where each platform's installer puts
 * VS Code: the user install on Windows, and the .deb's folder on Linux, as the
 * suite's container installs it (`e2e/container/`).
 */
const CODE = process.env.CODE || defaultCode();

function defaultCode(): string {
  if (process.platform === "win32") {
    return join(
      process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"),
      "Programs",
      "Microsoft VS Code",
    );
  }
  return process.platform === "linux" ? "/usr/share/code" : "/Applications/Visual Studio Code.app";
}

/**
 * How many times longer than on a developer's machine anything may take: 3 on
 * a CI runner (`CI`, which GitHub Actions sets), whose two cores took more than
 * the 30 seconds a test allowed to restart a Jupyter kernel; 1 elsewhere. Every timeout scales by it: the config's,
 * the window's, and each one a test sets itself, which a spec writes as
 * `30_000 * PACE`.
 */
export const PACE = process.env.CI ? 3 : 1;

/** `SLOW=` milliseconds of pause before each click, hover and key, to watch a run (`slowDown`). */
export const SLOW = Number(process.env.SLOW) || 0;

/** `KEEP=1`: every try records its trace and video, a pass too, for the report. */
const KEEP = Boolean(process.env.KEEP);

const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

/** Captain Grid's id, `publisher.name`, as VS Code names the extension a webview belongs to. */
const EXTENSION_ID = `${manifest.publisher}.${manifest.name}`;

useFolders(PROFILE, join(E2E, "workspace"));

/**
 * The profile's settings: nothing that opens on its own, nothing that asks,
 * and menus and dialogs drawn by the workbench rather than by macOS, which
 * is what lets Playwright see the explorer's context menu, a browse button's
 * open dialog and an extension's modal question, such as the
 * Jupyter extension's asking to allow Captain Grid access to its kernels, at all.
 */
const SETTINGS = {
  "window.menuStyle": "custom",
  "window.dialogStyle": "custom",
  "files.simpleDialog.enable": true,
  "window.titleBarStyle": "custom",
  // Linux and Windows: a released Alt, as in an Alt+click, moves the focus to
  // the menu bar. macOS has no such thing, so the suite turns it off.
  "window.customMenuBarAltFocus": false,
  "window.restoreWindows": "none",
  "workbench.startupEditor": "none",
  "workbench.tips.enabled": false,
  "workbench.secondarySideBar.defaultVisibility": "hidden",
  "security.workspace.trust.enabled": false,
  "update.mode": "none",
  "extensions.autoUpdate": false,
  "extensions.autoCheckUpdates": false,
  "extensions.ignoreRecommendations": true,
  "telemetry.telemetryLevel": "off",
  "chat.disableAIFeatures": true,
  "git.enabled": false,
};

/**
 * The second launch mode's settings (`untrusted`, ADR-0104): workspace trust is
 * on, and nothing asks, so the folder opens in Restricted Mode until a test
 * trusts it. Every other test keeps trust turned off.
 */
const UNTRUSTED_SETTINGS = {
  "security.workspace.trust.enabled": true,
  "security.workspace.trust.startupPrompt": "never",
};

/**
 * The executable VS Code runs as: inside the bundle, as the bundle itself
 * names it, on Windows the one `.exe` in the folder that is not its
 * uninstaller, and on Linux `code` in the folder.
 */
function executable(): string {
  if (process.platform === "linux") {
    return join(CODE, "code");
  }
  if (process.platform === "win32") {
    const exe = readdirSync(CODE).find((name) => /\.exe$/i.test(name) && !/^unins/i.test(name));
    if (!exe) {
      throw new Error(`${CODE} is not a VS Code folder with an .exe in it; set CODE= to one.`);
    }
    return join(CODE, exe);
  }
  const plist = readFileSync(join(CODE, "Contents", "Info.plist"), "utf8");
  const name = /<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1];
  if (!name) {
    throw new Error(`${CODE} is not an app bundle with an executable; set CODE= to one.`);
  }
  return join(CODE, "Contents", "MacOS", name);
}

/**
 * VS Code's own CLI, which the executable runs as node: in the bundle's
 * `Resources` on macOS, in `resources` beside `code` on Linux, and on Windows
 * in `resources`, which a recent install keeps in a folder named for its
 * commit, beside `Code.exe`.
 */
function cli(): string {
  const script = ["resources", "app", "out", "cli.js"];
  if (process.platform === "linux") {
    return join(CODE, ...script);
  }
  if (process.platform !== "win32") {
    return join(CODE, "Contents", "Resources", "app", "out", "cli.js");
  }
  const found = ["", ...readdirSync(CODE)]
    .map((folder) => join(CODE, folder, ...script))
    .find((path) => existsSync(path));
  if (!found) {
    throw new Error(`${CODE} has no ${join(...script)}, nor a folder with one; set CODE= to one.`);
  }
  return found;
}

/** The Python of the venv at `venv`: `Scripts\python.exe` on Windows, `bin/python` elsewhere. */
export function venvPython(venv: string): string {
  return process.platform === "win32"
    ? join(venv, "Scripts", "python.exe")
    : join(venv, "bin", "python");
}

/**
 * This process's environment, less what would reach back into the VS Code the
 * suite was started from: run from its terminal, `VSCODE_IPC_HOOK_CLI` would
 * hand the install to that window, and `ELECTRON_RUN_AS_NODE` would start the
 * window as node.
 */
function environment(): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !name.startsWith("VSCODE_") && !name.startsWith("ELECTRON_")) {
      clean[name] = value;
    }
  }
  delete clean.NODE_OPTIONS;
  return { ...clean, UV_CACHE_DIR: UV_CACHE };
}

/**
 * Ready the profile and the workspace for a run: an empty workspace always, a
 * profile from nothing unless `reuse`, and the .vsix installed into it either way,
 * so a run with `REUSE=1` still runs the code just packaged.
 */
export function prepare(vsix: string, reuse: boolean): void {
  // A lock that a stopped run left.
  rmSync(LOCKS_FOLDER, { recursive: true, force: true });
  rmSync(WORKSPACE, { recursive: true, force: true });
  mkdirSync(WORKSPACE, { recursive: true });
  if (!reuse) {
    rmSync(PROFILE, { recursive: true, force: true });
  } else if (!hasEnvironment()) {
    // The setup test is skipped, so nothing else would build it.
    throw new Error("REUSE=1 needs the environment a previous run built; run once without it.");
  }
  mkdirSync(USER, { recursive: true });
  userSettings();
  installExtension(vsix);
}

/** A look (`make ui-look`, `look.ts`), not the suite: `LOOK=1`. */
export const LOOK = Boolean(process.env.LOOK);

/** Whether the profile has the managed environment that the setup test builds. */
export function hasEnvironment(): boolean {
  return existsSync(join(STORAGE, "environment"));
}

/**
 * The profile's user settings, with `more` over them: VS Code reads the file
 * again as it changes, so a tab already open hears the change. Called with
 * nothing, the profile's own settings come back.
 */
export function userSettings(more: Record<string, unknown> = {}): void {
  writeFileSync(join(USER, "settings.json"), JSON.stringify({ ...SETTINGS, ...more }, null, 2));
}

/**
 * The profile's user keybindings: `bindings`, or none when called with
 * nothing. VS Code reads the file again as it changes. A test uses it to run
 * a command that the palette does not show.
 */
export function userKeybindings(bindings: { key: string; command: string }[] = []): void {
  writeFileSync(join(USER, "keybindings.json"), JSON.stringify(bindings, null, 2));
}

/**
 * Put the window in the colour theme `theme` by the user settings, and wait
 * until the workbench's `vscode-theme-…` class changes. A window just opened
 * can miss a write of the settings file, and then stays in its theme: seen in
 * a container run, where the window was still dark after 15 s. So the file is
 * written again until the class changes. A window open for longer has not
 * been seen to miss one, so the checks that change the theme with a tab
 * already open write it once. A tab's webview takes the theme after the
 * workbench: wait for its body's class too. `message` says why the wait
 * failed. `userSettings()` puts the theme back.
 */
export async function useTheme(window: Page, theme: string, message?: string): Promise<void> {
  const themeClass = async () =>
    (await window.locator(".monaco-workbench").getAttribute("class"))
      ?.split(" ")
      .find((name) => name.startsWith("vscode-theme-"));
  const before = await themeClass();
  await expect(async () => {
    userSettings({ "workbench.colorTheme": theme });
    await expect.poll(themeClass, { timeout: 3_000 * PACE, message }).not.toBe(before);
  }).toPass({ timeout: 30_000 * PACE });
}

/**
 * Install an extension into the throwaway profile with VS Code's own CLI: a
 * .vsix by its path, or a Marketplace extension by its id, from the .vsix
 * files that the Marketplace cache keeps for it (`MARKETPLACE`). Forced, so
 * the .vsix just packaged replaces the one a reused profile holds.
 */
export function installExtension(extension: string): void {
  if (extension.endsWith(".vsix")) {
    extensionsCli(`Installing ${extension}`, ["--install-extension", extension, "--force"]);
    return;
  }
  // For each .vsix, the CLI looks up what it depends on in the Marketplace and
  // downloads it again. With no network it does not, and every file the
  // extension needs is given here, so this call is cut from the network.
  const files = marketplaceFiles(extension).flatMap((vsix) => ["--install-extension", vsix]);
  extensionsCli(`Installing ${extension}`, [...files, "--force"], OFFLINE);
}

/**
 * The Marketplace extensions that the notebook and debug tests install, kept
 * between runs: one folder for each id, with the .vsix files that its install
 * into an empty profile downloaded (the extension and what it depends on), and
 * a `downloaded` stamp. A run without `REUSE` empties the profile, not this
 * folder, and each profile installs from here. The Python and Jupyter
 * extensions are built for each platform, so each platform and architecture
 * has its own cache, such as `marketplace/linux-arm64`.
 */
export const MARKETPLACE = join(E2E, "marketplace", `${process.platform}-${process.arch}`);

/** How old an extension's cache can be before it is downloaded again, so that new versions get tested. */
const MARKETPLACE_AGE = 7 * 24 * 60 * 60_000;

/** A proxy that is not there, which cuts the CLI from the network. */
const NO_NETWORK = "http://127.0.0.1:9";
const OFFLINE = {
  HTTP_PROXY: NO_NETWORK,
  HTTPS_PROXY: NO_NETWORK,
  http_proxy: NO_NETWORK,
  https_proxy: NO_NETWORK,
  NO_PROXY: "",
  no_proxy: "",
};

/**
 * The .vsix files of the Marketplace extension `id`. They are downloaded first
 * when the cache has none, or when they are more than 7 days old.
 */
function marketplaceFiles(id: string): string[] {
  const folder = join(MARKETPLACE, id);
  if (!fresh(folder)) {
    download(id, folder);
  }
  return readdirSync(folder)
    .filter((name) => name.endsWith(".vsix"))
    .map((name) => join(folder, name));
}

/** Whether the cache `folder` was downloaded, and less than 7 days ago. */
function fresh(folder: string): boolean {
  const stamp = join(folder, "downloaded");
  return existsSync(stamp) && Date.now() - statSync(stamp).mtimeMs <= MARKETPLACE_AGE;
}

/**
 * Install `id` from the Marketplace into a profile of its own, and keep as
 * `folder` the .vsix files that the CLI downloaded for it (into
 * `CachedExtensionVSIXs`, with no file extension). The new folder is made
 * beside the old one and then moved into its place, so a run that stops
 * halfway keeps the old cache.
 */
function download(id: string, folder: string): void {
  mkdirSync(MARKETPLACE, { recursive: true });
  const scratch = mkdtempSync(join(MARKETPLACE, `.${id}-`));
  try {
    const data = join(scratch, "data");
    const ran = spawnSync(
      executable(),
      [
        cli(),
        `--user-data-dir=${data}`,
        `--extensions-dir=${join(scratch, "extensions")}`,
        "--install-extension",
        id,
      ],
      {
        env: { ...environment(), ELECTRON_RUN_AS_NODE: "1" },
        encoding: "utf8",
      },
    );
    const downloaded = join(data, "CachedExtensionVSIXs");
    const names = existsSync(downloaded)
      ? readdirSync(downloaded).filter((name) => !name.startsWith("."))
      : [];
    if (ran.status !== 0 || names.length === 0) {
      throw new Error(
        `Downloading ${id} from the Marketplace failed. The notebook and debug tests need ` +
          `the network when ${folder} is missing or more than 7 days old.\n${ran.stdout}${ran.stderr}`,
      );
    }
    const files = join(scratch, "vsix");
    mkdirSync(files);
    for (const name of names) {
      renameSync(join(downloaded, name), join(files, `${name}.vsix`));
    }
    writeFileSync(join(files, "downloaded"), new Date().toISOString());
    // Two workers can download the same id at once. The one that ends second
    // keeps the first one's cache, which a worker may already install from.
    if (fresh(folder)) {
      return;
    }
    rmSync(folder, { recursive: true, force: true });
    renameSync(files, folder);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Take an extension, by its id, out of the throwaway profile again. */
export function uninstallExtension(extension: string): void {
  extensionsCli(`Uninstalling ${extension}`, ["--uninstall-extension", extension]);
}

/**
 * VS Code's CLI over the throwaway profile, run with `args`, and with `env`
 * over the suite's environment; `doing` is what a failure says failed.
 */
function extensionsCli(doing: string, args: string[], env: Record<string, string> = {}): void {
  const ran = spawnSync(executable(), [cli(), ...PROFILE_ARGS, ...args], {
    env: { ...environment(), ...env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
  });
  if (ran.status !== 0) {
    throw new Error(`${doing} failed:\n${ran.stdout}${ran.stderr}`);
  }
}

/**
 * The window over the workspace, once the workbench is drawn.
 *
 * Its video, when `video` names a file, is a screencast started from here
 * rather than Playwright's `recordVideo`, under which a fresh profile's first
 * window stayed blank.
 */
async function launch(
  video: string | undefined,
  lang: string | undefined,
  untrusted: boolean,
): Promise<{ app: ElectronApplication; window: Page }> {
  // What VS Code remembered about the workspace goes before each window: the
  // tabs the last test left open, which would come back behind this one's
  // (ADR-0063), and a comparison's applied profile, which under `REUSE=1` or
  // in a later test must not be this one's. It also keeps a reused profile
  // from gaining a folder every run.
  rmSync(WORKSPACE_STATE, { recursive: true, force: true });
  forgetGlobalState();
  // A new window comes in front, so none opens while a test holds the front.
  return LOCKS.opening(() => launchWindow(video, lang, untrusted));
}

/**
 * The switches that VS Code gets on Linux, for a window and for the CLI when
 * the CLI starts one (`--open-url`). VS Code uses no keyring. Chromium uses no
 * sandbox, because the suite's container cannot give it one. Scroll bars are
 * drawn over the page, as on macOS: Linux's own scroll bars take room from
 * the page, and the tests that measure a narrow tab or pane expect what macOS
 * draws.
 */
const LINUX_ARGS =
  process.platform === "linux"
    ? ["--password-store=basic", "--no-sandbox", "--enable-features=OverlayScrollbar"]
    : [];

/**
 * The environment that gives a window the locale `lang` on Linux. Chromium
 * there takes the page's locale, which `toLocaleString` writes in, from
 * `LANG`, and not from `--lang` alone as on macOS.
 */
function localeEnvironment(lang: string | undefined): Record<string, string> {
  if (lang === undefined || process.platform !== "linux") {
    return {};
  }
  const locale = `${lang.replace("-", "_")}.UTF-8`;
  return { LANG: locale, LC_ALL: locale };
}

/** `launch`, once no test holds the front. */
async function launchWindow(
  video: string | undefined,
  lang: string | undefined,
  untrusted: boolean,
): Promise<{ app: ElectronApplication; window: Page }> {
  const app = await _electron.launch({
    executablePath: executable(),
    args: [
      ...PROFILE_ARGS,
      "--new-window",
      "--skip-welcome",
      "--skip-release-notes",
      ...(untrusted ? [] : ["--disable-workspace-trust"]),
      "--use-mock-keychain",
      ...LINUX_ARGS,
      // As a URI: a bare path, after the switches Playwright puts first, opens an empty window.
      `--folder-uri=${pathToFileURL(WORKSPACE).href}`,
      // Chromium's locale, which a number written without one takes.
      ...(lang === undefined ? [] : [`--lang=${lang}`]),
    ],
    env: { ...environment(), ...localeEnvironment(lang) },
  });
  try {
    const window = await app.firstWindow();
    keepFocused(window);
    // Playwright's own default for an action, scaled.
    app.context().setDefaultTimeout(30_000 * PACE);
    await window.locator(".monaco-workbench").waitFor();
    await fillScreen(app, window);
    if (video !== undefined) {
      await window.screencast.start({ path: video });
    }
    if (SLOW) {
      slowDown(window);
    }
    return { app, window };
  } catch (failure) {
    await close(app);
    throw failure;
  }
}

/**
 * Keep each webview of `window` focused when another window comes in front of
 * it, as the workbench page around them already is.
 *
 * In a parallel run a new window of another worker takes the front from this
 * one. Playwright keeps a page focused when its window goes behind (CDP's
 * focus emulation), but only the page it drives: a webview runs in a process
 * of its own, and it lost its focus, so its focused field left its long form
 * and a typed path was lost. This sets the same emulation on each webview's
 * process, as soon as its frame navigates.
 *
 * What it cannot stop: as the new window comes in front, Chromium tells the
 * page under the pointer that the mouse left it. A test that waits on a hover,
 * or drags, asks for `front`, which lets no other window open while it runs.
 */
function keepFocused(window: Page): void {
  const emulate = async (frame: Frame) => {
    try {
      // Only a frame in a process of its own has a session of its own; the
      // others throw, and the page's emulation already reaches them. A frame
      // can change its process as it navigates, so each navigation sets it.
      const session = await window.context().newCDPSession(frame);
      await session.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    } catch {
      // Not a process of its own, or gone with its window.
    }
  };
  window.on("frameattached", (frame) => void emulate(frame));
  window.on("framenavigated", (frame) => void emulate(frame));
}

/**
 * Forget what the last window left in the profile's global state, so that each
 * window starts as a new profile's does: the sizes of the side bar, the panel
 * and the secondary side bar, and Captain Grid's own `globalState` (the split
 * of a comparison, the sheet chosen for each workbook). VS Code keeps these
 * for the whole profile, not for the workspace.
 *
 * A test that `resize`s the window narrow shrinks the side bar to its least
 * width, 170 pixels, and before this every later window opened with it. In a
 * side bar that narrow, a click on the middle of a change in Source Control
 * hit the change's Open File button, and the Open Changes tests failed in a
 * full run. A test that drags the divider gave its split to every later
 * comparison, and a pane was then too narrow for its sheet tabs, to pin a
 * column or to right-click a cell in.
 *
 * VS Code keeps an extension's `globalState` as one row of `state.vscdb`,
 * keyed by the extension's id. The managed environment is in files next to
 * it, and stays.
 *
 * VS Code keeps the folders the user trusted as one row of the state database
 * in the shared data folder. Without this, a test that trusts the workspace
 * (ADR-0104) makes the next `untrusted` test on its worker start trusted.
 */
function forgetGlobalState(): void {
  forgetRows(
    GLOBAL_STATE,
    "key IN ('workbench.sideBar.size', 'workbench.panel.size', 'workbench.auxiliaryBar.size')" +
      " OR key LIKE 'workbench.%.lastNonMaximized%' OR lower(key) = lower(?)",
    EXTENSION_ID,
  );
  forgetRows(SHARED_STATE, "key = 'content.trust.model.key'");
}

/** Delete from the state database at `file`, if it is there yet, each row that `where` picks. */
function forgetRows(file: string, where: string, ...values: string[]): void {
  if (!existsSync(file)) {
    return;
  }
  const state = new DatabaseSync(file);
  try {
    state.prepare(`DELETE FROM ItemTable WHERE ${where}`).run(...values);
  } finally {
    state.close();
  }
}

/** Whether `slowDown` has already reached the Locator class, which every window shares. */
let locatorsSlowed = false;

/**
 * Pause `SLOW` milliseconds before each thing the window is made to do: a
 * locator's action (click, hover, fill, key and the like), and a key or mouse
 * event of its own; and type a tenth of that apart, key by key, so a typed
 * command is seen being typed. By hand, because Playwright's `slowMo` does not
 * reach an Electron app: a run timed with it took as long as one without. Only
 * the locator, keyboard and mouse are reached, which is all the suite acts
 * through; an action taken on the page itself, such as `window.click`, is not.
 */
function slowDown(window: Page): void {
  const pause = () => new Promise((done) => setTimeout(done, SLOW));
  const pauseBefore = (target: object, names: string[]) => {
    const methods = target as Record<string, (...args: unknown[]) => Promise<unknown>>;
    for (const name of names) {
      const act = methods[name];
      methods[name] = async function (this: unknown, ...args: unknown[]) {
        await pause();
        // `type` and `pressSequentially` take (text, options): a delay of
        // their own, unless the caller gave one.
        if (name === "type" || name === "pressSequentially") {
          args[1] = { delay: SLOW / 10, ...(args[1] as object | undefined) };
        }
        return act.apply(this, args);
      };
    }
  };
  if (!locatorsSlowed) {
    locatorsSlowed = true;
    pauseBefore(Object.getPrototypeOf(window.locator("body")), [
      "click",
      "dblclick",
      "hover",
      "fill",
      "press",
      "pressSequentially",
      "check",
      "uncheck",
      "selectOption",
    ]);
  }
  pauseBefore(window.keyboard, ["press", "type", "insertText"]);
  // Not `dblclick`, which clicks through `click` and would pause twice.
  pauseBefore(window.mouse, ["click", "wheel"]);
}

/**
 * `test`, with the VS Code window as a fixture: launched for each test and
 * closed after it, pass or fail. A first try records no trace and no video,
 * as a pass would delete them: a failure leaves only its screenshot, and the
 * config's one retry runs it again with its trace (screenshots and snapshots)
 * and screencast, kept in the report whether the retry fails or passes, as a
 * flaky test. `KEEP=1` records every try and keeps it, a pass too. `app` is
 * the same launch, for what only Electron can do to the window, such as resize
 * it. `lang`, set by `test.use`, is the locale the window runs in, as on a Mac
 * set to that language; unset, the machine's own. `settings`, set by
 * `test.use`, are user settings written before the window opens and taken
 * back after the test: for a setting that the test's first action reads, as a
 * click in the explorer reads `workbench.editorAssociations`. VS Code reads a
 * file written while its window is open only some time later. `untrusted`, set
 * by `test.use`, is the second launch mode: workspace trust on and the folder
 * not trusted (ADR-0104). Every other test keeps trust turned off.
 *
 * Each worker of the `ui` project first takes its own copy of the profile and
 * its own workspace (`ownFolders`), before any hook or test of it runs.
 * `ownProfile`, set for a project in the config, is false for the setup test,
 * which builds the managed environment in `PROFILE` itself for the copies.
 *
 * Two fixtures take a lock across the workers for what the whole machine
 * shares, held for the whole test (ADR-0077). A test asks for one by name, and
 * a test that asks for neither takes no lock:
 *
 * - `clipboard`: for a test that reads or writes the clipboard, so that no
 *   other such test writes it meanwhile. It reads the clipboard's text.
 * - `front`: for a test that waits on a hover, such as a hover card's wait or
 *   the line the pointer lit, or that drags, such as the pane divider or a
 *   column's grip. Its window is brought in front, and no other worker opens a
 *   window until it ends: a new window in front tells the page under the
 *   pointer that the mouse left it (`keepFocused`), and a drag loses its
 *   pointer capture and stops where it was.
 */
export const test = base.extend<
  {
    lang: string | undefined;
    settings: Record<string, unknown>;
    untrusted: boolean;
    launched: { app: ElectronApplication; window: Page };
    window: Page;
    app: ElectronApplication;
    clipboard: () => Promise<string>;
    front: void;
  },
  { ownProfile: boolean; folders: void }
>({
  ownProfile: [true, { scope: "worker", option: true }],
  folders: [
    async ({ ownProfile }, use, workerInfo) => {
      if (ownProfile) {
        ownFolders(workerInfo.parallelIndex);
      }
      await use();
    },
    { scope: "worker", auto: true },
  ],
  lang: [undefined, { option: true }],
  settings: [{}, { option: true }],
  untrusted: [false, { option: true }],
  launched: async ({ lang, settings, untrusted }, use, testInfo) => {
    const set = untrusted || Object.keys(settings).length > 0;
    if (set) {
      userSettings({ ...(untrusted ? UNTRUSTED_SETTINGS : {}), ...settings });
    }
    try {
      await launchedWith(lang, untrusted, use, testInfo);
    } finally {
      if (set) {
        userSettings();
      }
    }
  },
  window: async ({ launched }, use) => use(launched.window),
  app: async ({ launched }, use) => use(launched.app),
  clipboard: async ({ app }, use) => {
    const free = await LOCKS.hold("clipboard");
    try {
      await use(() => app.evaluate(({ clipboard }) => clipboard.readText()));
    } finally {
      free();
    }
  },
  front: async ({ app }, use) => {
    const free = await LOCKS.holdFront();
    try {
      await toFront(app);
      await use();
    } finally {
      free();
    }
  },
});

/**
 * Bring the test's window in front of every other window, and wait until
 * macOS has made it the focused one.
 */
async function toFront(app: ElectronApplication): Promise<void> {
  await expect
    .poll(() =>
      app.evaluate(({ app: electron, BrowserWindow }) => {
        const [only] = BrowserWindow.getAllWindows();
        if (!only.isFocused()) {
          electron.focus({ steal: true });
          only.focus();
        }
        return only.isFocused();
      }),
    )
    .toBe(true);
}

/** The `launched` fixture: the window, from its launch to its close. */
async function launchedWith(
  lang: string | undefined,
  untrusted: boolean,
  use: (launched: { app: ElectronApplication; window: Page }) => Promise<void>,
  testInfo: TestInfo,
): Promise<void> {
  const recorded = KEEP || testInfo.retry > 0;
  const video = testInfo.outputPath("video.webm");
  const { app, window } = await launch(recorded ? video : undefined, lang, untrusted);
  if (recorded) {
    await app.context().tracing.start({ screenshots: true, snapshots: true });
  }
  try {
    await use({ app, window });
  } finally {
    const failed = testInfo.status !== testInfo.expectedStatus;
    // Each kept on its own, so a window that has crashed or hung costs only
    // what it can no longer give, and is closed whatever happened.
    const screenshot = testInfo.outputPath("failure.png");
    const trace = testInfo.outputPath("trace.zip");
    if (failed) {
      await window.screenshot({ path: screenshot }).catch(() => undefined);
    }
    if (recorded) {
      await app
        .context()
        .tracing.stop({ path: trace })
        .catch(() => undefined);
      await window.screencast.stop().catch(() => undefined);
    }
    await close(app);
    if (failed && existsSync(screenshot)) {
      await testInfo.attach("screenshot", {
        path: screenshot,
        contentType: "image/png",
      });
    }
    if (existsSync(trace)) {
      await testInfo.attach("trace", {
        path: trace,
        contentType: "application/zip",
      });
    }
    if (existsSync(video)) {
      await testInfo.attach("video", {
        path: video,
        contentType: "video/webm",
      });
    }
  }
}

/**
 * Make the window the whole of the screen it is on, less the menu bar and the
 * Dock: all of it in view, and each test's window the same size whatever the
 * last one was. VS Code opens a window at the size the profile's last window
 * closed at, which after a test that `resize`s it is a narrow one.
 */
async function fillScreen(app: ElectronApplication, window: Page): Promise<void> {
  const width = await app.evaluate(({ BrowserWindow, screen }) => {
    const [only] = BrowserWindow.getAllWindows();
    const { workArea } = screen.getDisplayMatching(only.getBounds());
    only.unmaximize();
    only.setBounds(workArea);
    return only.getContentBounds().width;
  });
  await expect.poll(() => window.evaluate(() => innerWidth)).toBe(width);
}

/**
 * Make the window `width` pixels wide, and `height` pixels high where given,
 * and wait for the workbench to have laid itself out again.
 */
export async function resize(
  app: ElectronApplication,
  window: Page,
  width: number,
  height?: number,
): Promise<void> {
  // Up to a multiple of 4, a whole number of device pixels at any scaling in
  // quarters: at 125%, 593 pixels came back 594 and the wait below never ended.
  width = Math.ceil(width / 4) * 4;
  const innerBefore = await window.evaluate(() => innerHeight);
  const outerBefore = await app.evaluate(
    ({ BrowserWindow }, [wide, high]) => {
      const [only] = BrowserWindow.getAllWindows();
      const outer = only.getSize()[1];
      only.unmaximize();
      only.setSize(wide, high ?? outer);
      return outer;
    },
    [width, height] as const,
  );
  await expect.poll(() => window.evaluate(() => innerWidth)).toBe(width);
  if (height !== undefined) {
    // The window's frame does not change: the page gets what the window gets.
    const inner = innerBefore + height - outerBefore;
    await expect.poll(() => window.evaluate(() => innerHeight)).toBe(inner);
  }
}

/** Close the window, and kill it if it will not go: nothing is left open behind a run. */
async function close(app: ElectronApplication): Promise<void> {
  const closed = app.close().then(() => true);
  const waited = new Promise<boolean>((done) => setTimeout(() => done(false), 10_000));
  if (!(await Promise.race([closed, waited]))) {
    app.process().kill("SIGKILL");
  }
}

/**
 * Open a `vscode://` link to Captain Grid in the window (ADR-0046), as an
 * agent's `captain-grid` command does: by VS Code's CLI, each value encoded
 * twice, and VS Code's question whether Captain Grid may open it answered
 * Open. *Do not ask me again* is left unticked, so each test is asked.
 */
export async function openLink(
  window: Page,
  route: "view" | "compare",
  params: Record<string, string>,
): Promise<void> {
  const query = Object.entries(params)
    .map(([name, value]) => `${name}=${encodeURIComponent(encodeURIComponent(value))}`)
    .join("&");
  const link = `vscode://${EXTENSION_ID.toLowerCase()}/${route}?${query}`;
  extensionsCli(`Opening ${link}`, ["--open-url", link, ...LINUX_ARGS]);
  await window.getByRole("dialog").getByRole("button", { name: "Open", exact: true }).click();
}

/** The reply Captain Grid wrote for a link's `reply` id (ADR-0066), or nothing yet. */
export function linkReply(id: string): unknown {
  const path = join(STORAGE, "replies", `${id}.json`);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
}

/**
 * Run a command from the palette by its title as the palette shows it, typed as
 * a user types it, and taken by that title: the palette can rank another
 * command above it, as it puts "Debug: Start Debugging and Stop on Entry"
 * above "Debug: Stop". A command that `asks` for something answers in the
 * same box the palette was, so the box is left open for whatever answers it.
 */
export async function runCommand(
  window: Page,
  title: string,
  { asks = false }: { asks?: boolean } = {},
): Promise<void> {
  const palette = window.locator(".quick-input-widget");
  // Named by its title, then what follows it: its keybinding, or "similar commands".
  const named = new RegExp(`^${literal(title)}(, |$)`);
  // An F1 while a tab's page takes the focus can be lost, so F1 again until
  // the palette opens. In a parallel run, another worker's new window in front
  // can take the focus from the palette, which then closes, or loses some of
  // what was typed. So a try that does not find the command closes the palette
  // and starts again.
  let tries = 0;
  await expect(async () => {
    if (tries++ > 0 && (await palette.isVisible())) {
      await window.keyboard.press("Escape");
    }
    await expect(async () => {
      if (!(await palette.isVisible())) {
        await window.keyboard.press("F1");
      }
      await expect(palette).toBeVisible({ timeout: 2_000 * PACE });
    }).toPass({ timeout: 15_000 * PACE });
    // Into the box the palette focuses, after the `>` it opens with.
    await window.keyboard.type(title);
    await palette.getByRole("option", { name: named }).click({ timeout: 5_000 * PACE });
  }).toPass({ timeout: 30_000 * PACE });
  if (!asks) {
    await expect(palette).toBeHidden();
  }
}

/** How a filter match is drawn: its fill and its edge, as the browser computes them. */
async function matchDraw(mark: Locator): Promise<string> {
  return mark.evaluate((each) => {
    const style = getComputedStyle(each);
    return `${style.backgroundColor} ${style.boxShadow}`;
  });
}

/**
 * Whether the filter match `mark` is drawn as the current match (ADR-0113),
 * against `other`, a match outside the active cell. Both tabs use it (parity).
 */
export async function expectCurrentMatch(
  mark: Locator,
  other: Locator,
  current: boolean,
): Promise<void> {
  await expect
    .poll(async () => (await matchDraw(mark)) !== (await matchDraw(other)))
    .toBe(current);
}

/**
 * A filter long enough to wrap onto more than six lines over the grid, run on
 * `placeTallWidePair`'s files: every row passes, and its stops are the `c01`
 * cells, as no other term matches a cell.
 */
const LONG_FILTER = `[c01] ~ "c01 r" or ${Array.from(
  { length: 14 },
  (_, at) => `"no such text ${at}"`,
).join(" or ")}`;

/**
 * A step to a [[filter match]] under the lines of a long filter, with the
 * focus in the box: Enter steps and adds no line, the grid scrolls the stop
 * out from under the box, and Shift+Enter goes back (ADR-0113). `start` is
 * the cell the step starts from, and `stop` the cell after it in reading
 * order, a row down. Both tabs use it (parity).
 */
export async function expectStepBelowWrappedBox(
  grid: FrameLocator,
  first: Locator,
  start: Locator,
  stop: Locator,
): Promise<void> {
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const field = grid.locator(".filterfield");
  // The top of the rows, under the header: where the first row is drawn at the scroll's top.
  const rowsTop = (await first.boundingBox())!.y;
  // In the tab's own type, the six lines end over the path line and the
  // header, above the first row. A larger type, as a larger UI font makes,
  // takes them down over the rows.
  await field.evaluate((drawn) => drawn.style.setProperty("font-size", "24px"));
  await filterBox.fill(LONG_FILTER);
  await filterBox.press("Enter");
  await expect(grid.getByRole("button", { name: "Next match" })).toBeVisible();
  await start.click();
  await filterBox.focus();
  // Wrapped onto its lines over the grid.
  await expect.poll(async () => (await field.boundingBox())!.height).toBeGreaterThan(90);
  const fieldBottom = async (): Promise<number> => {
    const box = (await field.boundingBox())!;
    return box.y + box.height;
  };
  // The stop's row the second on screen, whole, and under the box's lines.
  const height = (await stop.boundingBox())!.height;
  const under = rowsTop + height;
  const by = (await stop.boundingBox())!.y - under;
  await grid.locator(".scroll").first().evaluate((scroll, down) => scroll.scrollBy(0, down), by);
  await expect.poll(async () => Math.abs((await stop.boundingBox())!.y - under)).toBeLessThan(1.5);
  expect(under + height).toBeLessThan(await fieldBottom());
  const stopMark = stop.locator("mark.matched");
  const startMark = start.locator("mark.matched");
  await filterBox.press("Enter");
  await expectCurrentMatch(stopMark, startMark, true);
  await expect(filterBox).toHaveValue(LONG_FILTER);
  await expect(filterBox).toBeFocused();
  expect((await field.boundingBox())!.height).toBeGreaterThan(90);
  await expect
    .poll(async () => (await stop.boundingBox())!.y)
    .toBeGreaterThanOrEqual(await fieldBottom());
  await filterBox.press("Shift+Enter");
  await expectCurrentMatch(startMark, stopMark, true);
  await expect(filterBox).toHaveValue(LONG_FILTER);
}

/** `text` as a regular expression that matches it and nothing else. */
export function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Answer an open dialog, the workbench's own (`files.simpleDialog.enable`), with
 * `path`: typed over the folder it starts in, as a user types it.
 *
 * The dialog reads what is typed some time after the box shows it: it lists
 * the path's folder, then puts the file's row in focus. An Enter before that
 * accepts the folder it was at, with "Please select a file.", and the dialog
 * stays open. So Enter waits for the file's row.
 */
export async function answerDialog(window: Page, title: string, path: string): Promise<void> {
  const dialog = window.locator(".quick-input-widget");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(title);
  await window.keyboard.press("ControlOrMeta+A");
  await window.keyboard.type(path);
  await expect(dialog.getByRole("textbox")).toHaveValue(path);
  await expect(dialog.locator(".monaco-list-row.focused")).toHaveAttribute(
    "aria-label",
    basename(path),
  );
  await window.keyboard.press("Enter");
  // Gone, or a second dialog in the same box: its title, either way.
  await expect(dialog.getByText(title, { exact: true })).toBeHidden();
}

/**
 * Point a comparison's side at `path` by typing it into the side's field and
 * pressing Enter, as a user does in a *New Comparison* or to swap a file.
 */
export async function pointSide(
  grid: FrameLocator,
  side: "Left" | "Right",
  path: string,
): Promise<void> {
  const field = grid.getByRole("combobox", {
    name: `${side} file path`,
    exact: true,
  });
  await field.fill(path);
  await field.press("Enter");
}

/**
 * A [[recent path]] whose folder is too long for its list (ADR-0083), as the
 * viewer and each comparison side draw it: the name is whole, and the folder
 * gives way from its start, so its last `/` stays beside the name. The mouse
 * on the entry shows the hover's fill and does not highlight it, so Enter
 * still reads what `field` holds.
 */
export async function expectRecentCutAndHovered(
  entry: Locator,
  field: Locator,
  name: string,
  folder: string,
): Promise<void> {
  const named = entry.getByText(name, { exact: true });
  const folded = entry.getByText(new RegExp(`${literal(folder)}[\\\\/]\u200e?$`));
  await expect(named).toBeVisible();
  const drawn = (await entry.boundingBox())!;
  const whole = (await named.boundingBox())!;
  expect(whole.x).toBeGreaterThanOrEqual(drawn.x);
  expect(whole.x + whole.width).toBeLessThanOrEqual(drawn.x + drawn.width + 1);
  // The folder's first character is cut off, and its last is in view. The
  // folder is text and the typed text's marks, between two direction marks.
  const ends = await folded.evaluate((span) => {
    const walk = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walk.nextNode()) {
      if (walk.currentNode.textContent!.replaceAll("‎", "") !== "") {
        texts.push(walk.currentNode as Text);
      }
    }
    const at = (text: Text, from: number) => {
      const range = document.createRange();
      range.setStart(text, from);
      range.setEnd(text, from + 1);
      return range.getBoundingClientRect();
    };
    const [first, last] = [texts[0], texts.at(-1)!];
    const box = span.getBoundingClientRect();
    return {
      first: at(first, 0).left - box.left,
      last: box.right - at(last, last.textContent!.length - 1).right,
    };
  });
  expect(ends.first).toBeLessThan(0);
  expect(ends.last).toBeGreaterThanOrEqual(-1);

  const fill = () => entry.evaluate((option) => getComputedStyle(option).backgroundColor);
  const resting = await fill();
  await entry.hover();
  await expect.poll(fill).not.toBe(resting);
  await expect(entry).toHaveAttribute("aria-selected", "false");
  await expect(field).not.toHaveAttribute("aria-activedescendant");
  await expect(field).toBeFocused();
}

/**
 * `file`'s row in the explorer, all of it in view. The explorer draws only the
 * rows in view. The tests' files stay in the workspace for the whole run, and
 * one window cannot hold all of them, so a file late in the list has no row
 * yet. This scrolls the list to its top, then down a few rows at a time, as a
 * user does, until the row is in view.
 */
export async function explorerItem(window: Page, file: string): Promise<Locator> {
  const tree = window.getByRole("tree", { name: "Files Explorer" });
  const item = tree.getByRole("treeitem", { name: file, exact: true });
  await expect(async () => {
    await tree.hover();
    await window.mouse.wheel(0, -100_000);
    // Each turn waits for the list to draw the last scroll; one that moves
    // nothing is the end of the list.
    let last = "";
    for (;;) {
      // boundingBox waits for a row that is not drawn, so ask isVisible first.
      const at = (await item.isVisible()) ? await item.boundingBox({ timeout: 1_000 }) : null;
      const inside = await tree.boundingBox();
      if (at && inside && at.y >= inside.y && at.y + at.height <= inside.y + inside.height) {
        return;
      }
      const bottom = (await tree.getByRole("treeitem").last().textContent()) ?? "";
      if (bottom === last) {
        throw new Error(`${file} is not all in view at any place in the explorer`);
      }
      last = bottom;
      await window.mouse.wheel(0, 100);
      await window.evaluate(() => new Promise(requestAnimationFrame));
    }
  }).toPass({ timeout: 15_000 * PACE });
  return item;
}

/**
 * Right-click `file` in the explorer, and give back the menu that opens. A
 * right-click can open no menu: seen once in a container run, in a test that
 * held the front, with no cause found. So right-click again until it opens.
 */
export async function openExplorerMenu(window: Page, file: string): Promise<Locator> {
  const menu = window.getByRole("menu");
  await expect(async () => {
    if (!(await menu.isVisible())) {
      await (await explorerItem(window, file)).click({ button: "right" });
    }
    await expect(menu).toBeVisible({ timeout: 2_000 * PACE });
  }).toPass({ timeout: 15_000 * PACE });
  return menu;
}

/** Right-click `file` in the explorer and choose `item` from its menu. */
export async function explorerMenu(window: Page, file: string, item: string): Promise<void> {
  await choose(window, await openExplorerMenu(window, file), item);
}

/**
 * Right-click `variable` in the debugger's Variables pane, where the program is
 * paused, and choose `item` from its menu.
 */
export async function variablesMenu(window: Page, variable: string, item: string): Promise<void> {
  // The pane labels a row by its name and its value: `df, value shape: (3, 3)`.
  await window
    .getByRole("treeitem", {
      name: new RegExp(`^${literal(variable)}, value `),
    })
    .click({ button: "right" });
  const menu = window.getByRole("menu");
  await expect(menu).toBeVisible();
  await choose(window, menu, item);
}

/**
 * Right-click `target` in a Captain Grid tab, and give back VS Code's context
 * menu that opens (ADR-0068).
 */
export async function openGridMenu(window: Page, target: Locator): Promise<Locator> {
  await target.click({ button: "right" });
  const menu = window.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

/**
 * Take `item` from a Captain Grid tab's context menu. Stepped to with the Down
 * arrow, since the menu opens under the pointer, and a hover from there does
 * not always move the focus to the item.
 */
export async function chooseOnGrid(window: Page, menu: Locator, item: string): Promise<void> {
  const choice = menu.getByRole("menuitem", { name: item, exact: true });
  await expect(async () => {
    await window.keyboard.press("ArrowDown");
    await expect(choice).toBeFocused({ timeout: 500 });
  }).toPass({ timeout: 15_000 * PACE });
  await window.keyboard.press("Enter");
}

/** The names of the items on the workbench menu that is open, once it shows `count` of them. */
export async function menuItems(menu: Locator, count: number): Promise<string[]> {
  const items = menu.getByRole("menuitem");
  await expect(items).toHaveCount(count);
  return (await items.allInnerTexts()).map((item) => item.trim());
}

/** Take `item` from the workbench menu that is open. */
export async function choose(window: Page, menu: Locator, item: string): Promise<void> {
  const choice = menu.getByRole("menuitem", { name: item, exact: true });
  // Pointed at, which focuses it, and taken with Enter: a click on a workbench
  // menu that Playwright sends is dropped, where the keyboard is not. In a
  // parallel run, another worker's new window in front tells the menu that
  // the mouse left (`keepFocused`), and the item loses its focus: so point at
  // it again, first at its middle and then each time at another spot near its
  // start, as a move to the same spot is no move.
  // The item can lose its focus between the look and the Enter too, and the
  // Enter is then lost with the menu still open: so point and Enter again
  // until the menu closes.
  let tries = 0;
  await expect(async () => {
    // An Enter that the menu took late: it is closed, and done.
    if (tries > 0 && !(await menu.isVisible())) {
      return;
    }
    await choice.hover(tries++ === 0 ? {} : { position: { x: 4 + 4 * (tries % 8), y: 4 } });
    await expect(choice).toBeFocused({ timeout: 1_000 });
    await window.keyboard.press("Enter");
    await expect(menu).toBeHidden({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 * PACE });
}

/**
 * The webview of the tab in front: VS Code's outer frame, which only the tab
 * in front leaves visible, and the page Captain Grid draws inside it. Captain Grid's by
 * the extension its URL names, since a notebook's outputs are a webview too,
 * and one that stays visible behind the tab in front.
 */
export function activeWebview(window: Page): FrameLocator {
  return window
    .locator(`iframe.webview.ready[src*="extensionId=${EXTENSION_ID}" i]`)
    .filter({ visible: true })
    .contentFrame()
    .locator("iframe#active-frame")
    .contentFrame();
}

/** The [[no-match card]] of a tab, by the button only it has. */
export function noMatchCard(grid: FrameLocator): Locator {
  return grid
    .locator(".samecard")
    .filter({ has: grid.getByRole("button", { name: "Clear filter" }) });
}

/**
 * A [[no-match card]] with a long filter: the headline holds at most `most`
 * lines and ends with `…`, and the card's button is on screen.
 */
export async function expectLongFilterCut(card: Locator, most = 3): Promise<void> {
  const headline = card.locator(".sameheadline");
  await expect(headline).toBeVisible();
  const { height, lineHeight, cut } = await headline.evaluate((node) => ({
    height: node.clientHeight,
    lineHeight: Number.parseFloat(getComputedStyle(node).lineHeight),
    cut: node.scrollHeight > node.clientHeight,
  }));
  expect(cut).toBe(true);
  expect(height).toBeLessThanOrEqual(Math.ceil(lineHeight * most));
  await expect(card.getByRole("button", { name: "Clear filter" })).toBeInViewport({ ratio: 1 });
}

/**
 * What a screen reader hears from the filter bar's `status` now. Its drawn
 * count is hidden from a screen reader, so `toHaveText` sees both forms.
 */
export async function expectHeard(status: Locator, said: string): Promise<void> {
  await expect(status).toMatchAriaSnapshot(`- status: ${JSON.stringify(said)}`);
}

/**
 * `count` is really drawn in the filter bar's `status`, in the form the bar
 * draws at its step now: the whole count at `full`, its short form from
 * `fraction` on (`room.ts`). `toBeVisible` alone passes on a count out of the
 * bar, or on the whole form a short count keeps for a screen reader, each
 * 1px wide and clipped.
 */
export async function expectCountDrawn(status: Locator, count: string): Promise<void> {
  await expect.poll(() => countDrawn(status)).toBe(count);
}

/** The text the filter bar's status draws now, of its parts wider than 1px; nothing while it is out of the bar. */
function countDrawn(status: Locator): Promise<string> {
  return status.evaluate((node) =>
    node.getBoundingClientRect().width <= 1
      ? ""
      : Array.from(node.children)
          .filter((part) => part.getBoundingClientRect().width > 1)
          .map((part) => part.textContent)
          .join(""),
  );
}

/**
 * See the filter count drawn in its short form, `fraction`, and the bar's
 * hover card on it, the card of the controls that drop their words, say the
 * exact whole count, `exact` (ADR-0062, the count gets short first). The
 * viewer and the comparison draw it the same way.
 */
export async function expectShortCount(
  grid: FrameLocator,
  status: Locator,
  fraction: string,
  exact: string,
): Promise<void> {
  await expectCountDrawn(status, fraction);
  const card = await hoverCardOf(grid, status, exact);
  await expect(card).toHaveId("barcard");
  await grid.locator(".middle").hover({ position: { x: 40, y: 40 } });
  await expect(card).toBeHidden();
}

/**
 * See that the whole count, drawn at the bar's `full` step, opens no card:
 * the count says it all.
 */
export async function expectNoCountCard(
  grid: FrameLocator,
  status: Locator,
  exact: string,
): Promise<void> {
  await expectCountDrawn(status, exact);
  await status.hover();
  // A card that does not open sends no event: only a wait past the hover wait proves it.
  await expectNoCardPastTheWait(grid, grid.getByRole("tooltip").filter({ hasText: exact }));
  await grid.locator(".middle").hover({ position: { x: 40, y: 40 } });
}

/**
 * See that `at` shows no change mark: no count, `+` or `−`. The sign of the
 * unimportant count is a wave and not text, so a count is also looked for by
 * its element.
 */
export async function expectNoChangeMarks(at: Locator): Promise<void> {
  await expect(at, "no change mark in text").not.toContainText(/[≠≈+−]/);
  await expect(at.locator(".differing"), "no count").toHaveCount(0);
}

/**
 * The filter bar's status, listened to from now on, each text a screen reader
 * has heard from it since, and each text drawn in the tab: what a run says is
 * gone by the next look at the page. `offLine` says, for each drawn text, if
 * it was drawn after the box, off the bar's line, where a comparison's count
 * has left the bar (`room.ts`, `countout`). A second listen starts the lists again.
 */
export async function listenToStatus(grid: FrameLocator): Promise<{
  status: Locator;
  said: () => Promise<string[]>;
  drawn: () => Promise<string[]>;
  offLine: () => Promise<boolean[]>;
}> {
  const status = grid.locator(".filterbar").getByRole("status");
  const listening = status.evaluate((node) => {
    const said: string[] = [];
    const drawn: string[] = [];
    const offLine: boolean[] = [];
    const heard = (): string =>
      Array.from(node.querySelectorAll(":scope > :not([aria-hidden])"))
        .map((part) => part.textContent)
        .join("");
    // A part out of the bar is 1px wide and clipped.
    const seen = (): string =>
      Array.from(node.children)
        .filter((part) => {
          const { width, right } = part.getBoundingClientRect();
          return width > 1 && right <= innerWidth;
        })
        .map((part) => part.textContent)
        .join("");
    new MutationObserver(() => {
      said.push(heard());
      drawn.push(seen());
      offLine.push(getComputedStyle(node).position === "absolute");
    }).observe(node, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    Object.assign(node, { said, drawn, offLine });
  });
  await listening;
  return {
    status,
    said: () => status.evaluate((node) => (node as unknown as { said: string[] }).said),
    drawn: () => status.evaluate((node) => (node as unknown as { drawn: string[] }).drawn),
    offLine: () => status.evaluate((node) => (node as unknown as { offLine: boolean[] }).offLine),
  };
}

/** The name of an element: its label, else its title, else its text. */
function nameOf(el: Element): string {
  return (
    el.getAttribute("aria-label") ??
    el.getAttribute("title") ??
    (el.textContent?.trim() || el.tagName.toLowerCase())
  );
}

/** The name of the element that has the focus. */
async function focusedName(grid: FrameLocator): Promise<string> {
  return grid.locator(":focus").evaluate(nameOf);
}

/** The names of the elements of `found` that show, in the order of the page. */
async function namesShown(found: Locator): Promise<string[]> {
  const names: string[] = [];
  for (const one of await found.filter({ visible: true }).all()) {
    names.push(await one.evaluate(nameOf));
  }
  return names;
}

/**
 * The stops that Tab goes to round the tab, in order, from the bar's first
 * control to the grid: the bar, in its order, with the filter box in it, then
 * the path row (ADR-0089, ADR-0092). Tab from the box goes to a viewer's copy
 * icon, then to the `?`, which show while one of them has the focus. The stops
 * that change with the data are not in this list (`barStops`). A longer path
 * to the grid, or a ⋮ button back in the Tab order, fails a test that expects
 * these stops.
 */
export const STOPS_TO_GRID = {
  viewer: [
    "Rows",
    "Filter",
    "Copy file as Python",
    "Filter syntax",
    "Go to column",
    "Read as",
    "Refresh",
    "Save as…",
    "Browse for a file",
    "File path",
  ],
  comparison: [
    "Rows",
    "Next difference",
    "Filter",
    "Filter syntax",
    "Go to column",
    "Read as",
    "Refresh",
    "Save as…",
    "Browse for the left file",
    "Left file path",
    "Swap Sides",
    "Browse for the right file",
    "Right file path",
  ],
};

/** Whether the grid shows rows: false for an empty file, or a filter that matches none. */
type GridRows = { rows?: boolean };

/** The fixed stops that are disabled buttons while the grid shows no rows (`barStops`). */
const OFF_WITH_NO_ROWS = ["Next difference"];

/**
 * Each stop from the bar's first control to the grid, in order, for the tab
 * that shows now. The fixed stops come from `STOPS_TO_GRID`. The first is the
 * page switch's lit page, "Rows". Two kinds of stops change with the data, so
 * this reads them from the page:
 *
 * - The status tabs that take a press (for example "All 3 rows"), then the
 *   kinds button, where there is a difference. They come after the page
 *   switch in a comparison's bar.
 * - The button for the quiet columns (for example "Hide 2 quiet columns").
 *   It comes before "Go to column", first of the tools.
 *
 * With `rows` false, the grid shows no rows, so there is no difference to go
 * to: "Next difference" is disabled, and is not a stop (`OFF_WITH_NO_ROWS`).
 * Any other disabled fixed stop fails the test. With a [[no-match card]] on
 * screen, its "Clear filter" is the last stop before the grid.
 *
 * shortcut: the page gives the names of these stops, so a switch or a button
 * that shows and must not, shows here too and does not fail; upgrade when a
 * test must hold the count of switches, with fixtures whose switches are
 * known.
 */
async function barStops(grid: FrameLocator, { rows = true }: GridRows = {}): Promise<string[]> {
  const comparison = (await grid.getByRole("grid").count()) === 2;
  const fixed = STOPS_TO_GRID[comparison ? "comparison" : "viewer"];
  const switches = await namesShown(
    grid.locator(".statustab:not([aria-disabled]), .statusswitch .kindsbutton"),
  );
  const quiet = await namesShown(grid.locator("button.lensbutton.columns"));
  const card = await namesShown(grid.locator(".nomatchpanel button"));
  const off = rows ? [] : OFF_WITH_NO_ROWS.filter((stop) => fixed.includes(stop));
  for (const stop of off) {
    await expect(grid.getByRole("button", { name: stop, exact: true })).toBeDisabled();
  }
  const stops = fixed.flatMap((stop) => {
    if (off.includes(stop)) {
      return [];
    }
    if (stop === "Go to column") {
      return [...quiet, stop];
    }
    // A card means that a filter is on, which the copy icon's name then says.
    if (stop === "Copy file as Python" && card.length > 0) {
      return ["Copy filter as Python"];
    }
    return [stop];
  });
  const [page, ...rest] = stops;
  return [page!, ...switches, ...rest, ...card];
}

/** Each stop after the Filter box to the grid, in order (`barStops`). */
async function stopsAfterFilter(grid: FrameLocator, rows: GridRows = {}): Promise<string[]> {
  const stops = await barStops(grid, rows);
  return stops.slice(stops.indexOf("Filter") + 1);
}

/**
 * Press Tab from the Filter box, as a keyboard user does, to the grid of the
 * pane `nth` from the left. Check each stop on the way (`stopsAfterFilter`).
 * After the last stop, the next Tab goes to the left grid. One more Tab goes to
 * the right grid. An extra stop fails. `rows` is false when the grid shows no
 * rows.
 */
export async function tabIntoGrid(
  window: Page,
  grid: FrameLocator,
  nth = 0,
  { rows = true }: GridRows = {},
): Promise<void> {
  await grid.getByRole("textbox", { name: "Filter" }).focus();
  const expected = await stopsAfterFilter(grid, { rows });
  const stops: string[] = [];
  for (let press = 0; press < expected.length; press++) {
    await window.keyboard.press("Tab");
    stops.push(await focusedName(grid));
  }
  expect(stops).toEqual(expected);
  await window.keyboard.press("Tab");
  await expect(grid.getByRole("grid").nth(0)).toBeFocused();
  if (nth === 1) {
    await window.keyboard.press("Tab");
    await expect(grid.getByRole("grid").nth(1)).toBeFocused();
  }
}

/**
 * The grid of the pane `nth` has the focus as the tab opens, and `first`, the
 * first cell the user sees, is the active cell with no key pressed: the grid
 * points a screen reader at it. ArrowDown goes to `below`, and Enter opens the
 * value peek of the active cell at once. With the selection cleared, the first
 * arrow, or Enter, starts on `first` and does nothing more.
 */
export async function expectFirstKeyStarts(
  window: Page,
  grid: FrameLocator,
  first: string,
  below: string,
  nth = 0,
): Promise<void> {
  const peek = grid.getByRole("dialog", { name: /^Full value of / });
  await expect(grid.getByRole("grid").nth(nth)).toBeFocused();
  await expect.poll(() => pointedAt(grid, nth)).toBe(first);
  await window.keyboard.press("Enter");
  await expect(peek).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(peek).toHaveCount(0);
  await expect(grid.getByRole("grid").nth(nth)).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => pointedAt(grid, nth)).toBe(below);
  await window.keyboard.press("Escape");
  await expect.poll(() => pointedAt(grid, nth)).toBeNull();
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => pointedAt(grid, nth)).toBe(first);
  await window.keyboard.press("Escape");
  await expect.poll(() => pointedAt(grid, nth)).toBeNull();
  await window.keyboard.press("Enter");
  await expect.poll(() => pointedAt(grid, nth)).toBe(first);
  await expect(peek).toHaveCount(0);
}

/**
 * Clear the selection that the tab opens with, so that the test sees the grid
 * at rest, with nothing selected. On open the grid has the focus, and the first
 * cell seen is the active cell; Escape on the grid clears it.
 */
export async function clearOpenSelection(window: Page, grid: FrameLocator): Promise<void> {
  await expect.poll(() => pointedAt(grid)).not.toBeNull();
  await window.keyboard.press("Escape");
  await expect.poll(() => pointedAt(grid)).toBeNull();
}

/**
 * A tab opens with no cell to select, as on a file with no rows: the left grid
 * has the focus, and no grid has an active cell. The same in a viewer and in a
 * comparison (parity).
 */
export async function expectOpensOnNoCell(grid: FrameLocator): Promise<void> {
  const grids = grid.getByRole("grid");
  await expect(grids.nth(0)).toBeFocused();
  for (let nth = 0; nth < (await grids.count()); nth++) {
    expect(await pointedAt(grid, nth)).toBeNull();
  }
}

/**
 * Shift+Tab in the Filter box while its `[` picklist is open is the
 * picklist's key, as Tab is: it puts in the column lit, the list closes, and
 * the focus stays in the box. The cycle round the tab (ADR-0089) does not take
 * it to the grid. The same in a viewer and in a comparison (parity).
 */
export async function expectPicklistKeepsShiftTab(window: Page, grid: FrameLocator): Promise<void> {
  const filter = grid.getByRole("textbox", { name: "Filter" });
  const columns = grid.getByRole("listbox", { name: "Columns" });
  await filter.click();
  await filter.fill("");
  await filter.pressSequentially("[");
  await expect(columns).toBeVisible();
  await window.keyboard.press("Shift+Tab");
  await expect(columns).toHaveCount(0);
  await expect(filter).toBeFocused();
  await expect(filter).toHaveValue(/^\[[^\]]+\] $/);
  await filter.fill("");
}

/**
 * The selection on the grid of the pane `nth` cleared with Escape, and then
 * the first ArrowDown, which makes the first cell seen the active cell and
 * moves no further (`expectFirstKeyStarts`). The grid takes the focus from
 * the code, so no click selects a cell.
 */
export async function firstKeyAgain(window: Page, grid: FrameLocator, nth: number): Promise<void> {
  await grid.getByRole("grid").nth(nth).focus();
  await window.keyboard.press("Escape");
  await expect.poll(() => pointedAt(grid, nth)).toBeNull();
  await window.keyboard.press("ArrowDown");
}

/**
 * The first cell seen, which the tab opens on and which the first key after
 * Escape selects, is the top-left cell that the user sees in the pane `nth`.
 * A [[pinned column]] counts as the first column. A grid scrolled down starts
 * on its first row in full view, and not on row 1, and the view does not move.
 * Row `n` has `${prefix}${n}` in `column`, which is not the first column, and
 * there are more rows than a screenful. The same in a viewer and in a
 * comparison (parity).
 */
export async function expectFirstSeenPinnedAndScrolled(
  window: Page,
  grid: FrameLocator,
  column: string,
  prefix: string,
  nth = 0,
): Promise<void> {
  const cell = (row: number): Locator =>
    grid.getByRole("gridcell", { name: `${prefix}${row}`, exact: true }).nth(nth);
  const header = grid.getByTestId("column-header").filter({ hasText: column }).first();
  await header.getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: `Pin ${column}` }).click();
  await firstKeyAgain(window, grid, nth);
  await expect.poll(() => pointedAt(grid, nth)).toBe(`${prefix}1`);

  // A wheel over the rows to the end, where the grid can scroll no further.
  const tops = (): Promise<Record<string, number>> =>
    grid.getByRole("gridcell").evaluateAll((cells, starts) => {
      const found: Record<string, number> = {};
      for (const each of cells) {
        const text = each.textContent ?? "";
        if (text.startsWith(starts) && !(text in found)) {
          found[text] = each.getBoundingClientRect().top;
        }
      }
      return found;
    }, prefix);
  await cell(1).hover();
  await expect(async () => {
    await window.mouse.wheel(0, 100_000);
    expect(Object.keys(await tops())).not.toContain(`${prefix}1`);
    expect(await tops()).toEqual(await tops());
  }).toPass({ timeout: 15_000 * PACE });
  const before = await tops();
  await firstKeyAgain(window, grid, nth);
  await expect.poll(() => pointedAt(grid, nth)).not.toBeNull();
  const pointed = (await pointedAt(grid, nth))!;
  const row = Number(pointed.slice(prefix.length));
  expect(row).toBeGreaterThan(1);
  expect((await tops())[pointed]).toBe(before[pointed]);
  // The row above is cut by the header, or not drawn.
  const under = (await header.boundingBox())!;
  const above = before[`${prefix}${row - 1}`];
  expect(above === undefined || above < under.y + under.height).toBe(true);
  await expect(cell(row)).toBeInViewport({ ratio: 1 });
}

/**
 * Leave the tab for the explorer, and come back with Ctrl+1 (Cmd+1 on macOS),
 * as a keyboard user does.
 */
async function leaveAndComeBack(window: Page, grid: FrameLocator): Promise<void> {
  await runCommand(window, "View: Show Explorer");
  await expect.poll(() => grid.locator("body").evaluate(() => document.hasFocus())).toBe(false);
  await window.keyboard.press("ControlOrMeta+1");
}

/** The focus goes back to the Filter box when the user leaves the tab and comes back. */
export async function expectFocusComesBack(window: Page, grid: FrameLocator): Promise<void> {
  const filter = grid.getByRole("textbox", { name: "Filter" });
  await filter.focus();
  await leaveAndComeBack(window, grid);
  await expect(filter).toBeFocused();
}

/**
 * The focus goes back to where it was when the user leaves the tab and comes
 * back. The grid of the pane `nth` has the focus and an active cell. It gets
 * the focus back, and keeps its active cell. A ⋮ menu closes as the user
 * leaves, so its grid gets the focus back. The help panel, with the focus put
 * in it by a click, stays open and gets the focus back. The same in a viewer
 * and in a comparison (parity).
 */
export async function expectFocusComesBackToGridMenuAndHelp(
  window: Page,
  grid: FrameLocator,
  nth = 0,
): Promise<void> {
  const table = grid.getByRole("grid").nth(nth);
  await expect(table).toBeFocused();
  const active = await pointedAt(grid, nth);
  expect(active).not.toBeNull();
  await leaveAndComeBack(window, grid);
  await expect(table).toBeFocused();
  expect(await pointedAt(grid, nth)).toBe(active);

  const menu = grid.getByRole("menu");
  await window.keyboard.press("Alt+ArrowDown");
  await expect(grid.locator("[role=menuitem]:focus")).toBeVisible();
  await leaveAndComeBack(window, grid);
  await expect(menu).toHaveCount(0);
  await expect(table).toBeFocused();

  const panel = await openHelp(window, grid);
  await panel.locator(".helptitle").click();
  await expect.poll(() => panel.evaluate((box) => box.contains(document.activeElement))).toBe(true);
  await leaveAndComeBack(window, grid);
  await expect(panel).toBeVisible();
  await expect.poll(() => panel.evaluate((box) => box.contains(document.activeElement))).toBe(true);
  await expect.poll(() => grid.locator("body").evaluate(() => document.hasFocus())).toBe(true);
}

/**
 * Shift+F10 and the Menu key on the grid of the pane `nth`, which has an active
 * cell: the right-click menu of that cell opens (Show Full Value, Copy
 * Selection, Copy Row), and Show Full Value opens the value peek on it.
 * Shift+F10 gives one `contextmenu`, the view's own and not the browser's: a
 * Mac browser fires none for it. The same in a viewer and in a comparison
 * (parity).
 */
export async function menuKeysOpenCellMenu(
  window: Page,
  grid: FrameLocator,
  nth = 0,
): Promise<void> {
  const table = grid.getByRole("grid").nth(nth);
  await expect(table).toBeFocused();
  const menu = window.getByRole("menu");
  // Whether each `contextmenu` on the grid's page is the browser's (trusted).
  await table.evaluate((box) => {
    const fired: boolean[] = [];
    box.dataset.menusFired = "[]";
    box.ownerDocument.addEventListener(
      "contextmenu",
      (event) => {
        fired.push(event.isTrusted);
        box.dataset.menusFired = JSON.stringify(fired);
      },
      { capture: true },
    );
  });
  await window.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  expect(JSON.parse((await table.getAttribute("data-menus-fired")) ?? "")).toEqual([false]);
  await window.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await table.focus();
  for (const key of ["Shift+F10", "ContextMenu"]) {
    await window.keyboard.press(key);
    await expect(menu).toBeVisible();
    expect(await menuItems(menu, 3)).toEqual(["Show Full Value", "Copy Selection", "Copy Row"]);
    await window.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    // Escape may leave the focus outside the tab: back to the grid for the next key.
    await table.focus();
  }
  await window.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await chooseOnGrid(window, menu, "Show Full Value");
  await expect(grid.getByRole("dialog", { name: /^Full value of / })).toBeVisible();
}

/** Which Captain Grid menu the grid asks VS Code for (ADR-0068), if any. */
async function gridMenuAsked(grid: FrameLocator): Promise<string | undefined> {
  const context = await grid
    .locator(".sheet")
    .evaluate((sheet) => (sheet as HTMLElement).dataset.vscodeContext ?? "{}");
  return (JSON.parse(context) as { captainGridMenu?: string }).captainGridMenu;
}

/**
 * The menu keys on the grid of the pane `nth`, and a mouse right-click on it.
 *
 * - A selected header and no active cell: Shift+F10 opens the header's menu.
 * - No active cell and no selected header: Shift+F10 asks for no Captain Grid
 *   menu.
 * - An active cell: a mouse right-click on the grid's box, not on a cell, asks
 *   for no Captain Grid menu, as before the menu keys. It is not a menu key.
 *
 * The same in a viewer and in a comparison (parity).
 */
export async function menuKeysFollowSelection(
  window: Page,
  grid: FrameLocator,
  column: string,
  nth = 0,
): Promise<void> {
  const table = grid.getByRole("grid").nth(nth);
  const menu = window.getByRole("menu");

  await table.getByTestId("column-header").getByText(column, { exact: true }).click();
  await expect(table).toBeFocused();
  await window.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  expect(await menuItems(menu, 1)).toEqual(["Copy Selection"]);
  expect(await gridMenuAsked(grid)).toBe("header");
  await window.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await table.focus();
  await window.keyboard.press("Escape");
  await expect.poll(() => pointedAt(grid, nth)).toBeNull();
  await window.keyboard.press("Shift+F10");
  await expect.poll(() => gridMenuAsked(grid)).toBeUndefined();
  const copy = window.getByRole("menuitem", { name: "Copy Selection", exact: true });
  await expect(copy).toHaveCount(0);
  await window.keyboard.press("Escape");

  await table.focus();
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => pointedAt(grid, nth)).not.toBeNull();
  await window.keyboard.press("Shift+F10");
  await expect.poll(() => gridMenuAsked(grid)).toBe("value");
  await window.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await table.focus();
  // A mouse right-click on the grid's own box, not on a cell. The cells and
  // headers cover the whole box, so the test sends the mouse's events to it.
  await table.dispatchEvent("pointerdown", { button: 2 });
  await table.dispatchEvent("contextmenu", { button: 2 });
  await expect.poll(() => gridMenuAsked(grid)).toBeUndefined();
  await window.keyboard.press("Escape");
}

/**
 * The text of the cell the grid of the pane `nth` points a screen reader at
 * (`aria-activedescendant`), or null where it points at none.
 */
export async function pointedAt(grid: FrameLocator, nth = 0): Promise<string | null> {
  const id = await grid.getByRole("grid").nth(nth).getAttribute("aria-activedescendant");
  return id === null ? null : grid.locator(`[id="${id}"]`).textContent();
}

/**
 * The `category` columns of `placeSharedNames`, `count` of them, as Go to
 * column and the filter's `[` list show them: each with a faint `#n` that a
 * screen reader hears with the name, and `text`, which no other column shares,
 * with none. Typing `cat#2` leaves one line and `cat#` leaves them all.
 * Picking `#1` and `#2` writes them so in the bar, and the filter on
 * `[category#2]` keeps the rows of the second column. The same in a viewer and
 * in a comparison.
 */
export async function sharedNamesListed(grid: FrameLocator, count: number): Promise<void> {
  const category = (list: Locator, n: number): Locator =>
    list.getByRole("option", { name: new RegExp(`^category number ${n},`) });
  const numbered = async (list: Locator): Promise<void> => {
    for (let n = 1; n <= count; n += 1) {
      await expect(category(list, n).locator(".nth")).toHaveText(`#${n}`);
    }
    const nth = category(list, 1).locator(".nth");
    const spelled = category(list, 1).locator(".spelled");
    const ink = (part: Locator): Promise<string> =>
      part.evaluate((element) => getComputedStyle(element).color);
    expect(await ink(nth), "the number is faint").not.toBe(await ink(spelled));
    await expect(list.getByRole("option", { name: /^text,/ }).locator(".nth")).toHaveCount(0);
  };

  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  await numbered(panel);
  await box.fill("cat#2");
  await expect(panel.getByRole("option")).toHaveCount(1);
  await expect(category(panel, 2)).toBeVisible();
  await box.fill("cat#");
  await expect(panel.getByRole("option")).toHaveCount(count);
  await box.press("Escape");
  await expect(panel).toBeHidden();

  const filter = grid.getByRole("textbox", { name: "Filter" });
  const columns = grid.getByRole("listbox", { name: "Columns" });
  await filter.click();
  await filter.pressSequentially("[");
  await numbered(columns);
  await filter.pressSequentially("cat#2");
  await expect(columns.getByRole("option")).toHaveCount(1);
  await expect(category(columns, 2)).toBeVisible();
  await filter.press("Backspace");
  await expect(columns.getByRole("option")).toHaveCount(count);
  await category(columns, 1).click();
  await expect(filter).toHaveValue("[category#1] ");
  await filter.fill("");
  await filter.pressSequentially("[cat");
  await category(columns, 2).click();
  await expect(filter).toHaveValue("[category#2] ");
  await filter.pressSequentially("= red");
  await filter.press("Enter");
  await expect(
    grid.getByRole("gridcell", { name: "apple pie", exact: true }).first(),
  ).toBeVisible();
  await expect(grid.getByRole("gridcell", { name: "carrot soup", exact: true })).toHaveCount(0);
}

/**
 * A hidden column has no place in the grid to light: its line in Go to column
 * lights nothing (`dark` waits until no other column is lit) and does not
 * bring it back. Enter still brings it back. `header` finds the column's
 * header in every pane. The same in a viewer and in a comparison.
 */
export async function hiddenLineLightsNothing(
  grid: FrameLocator,
  column: string,
  header: Locator,
  dark: () => Promise<void>,
): Promise<void> {
  await header.first().getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await expect(header).toHaveCount(0);

  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const line = panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  await line.hover();
  await expect(line).toHaveAttribute("aria-selected", "true");
  await expect(header).toHaveCount(0);
  await dark();
  await panel.getByRole("textbox", { name: "Column name" }).press("Enter");
  await expect(panel).toBeHidden();
  await expect(header.first()).toBeVisible();
}

/**
 * Go to column shows what is in force on each column as its header shows it
 * at rest: the header's own pin glyph, then its sort arrow with its priority
 * once more than one column is sorted. The line says them in words after its
 * change marks. A line with nothing in force shows and says none. A pin or a
 * sort made while the list is open shows on its line at once. `header` finds
 * a column's header (the first, where panes have one each). The same in a
 * viewer and in a comparison.
 */
export async function goToShowsPinAndSort(
  grid: FrameLocator,
  header: (column: string) => Locator,
  first: string,
  second: string,
  quiet: string,
): Promise<void> {
  const menu = async (column: string, item: string): Promise<void> => {
    await header(column).getByRole("button", { name: "⋮" }).click();
    await grid.getByRole("menuitem", { name: item, exact: true }).click();
  };
  await menu(first, `Pin ${first}`);
  await menu(first, "Sort Ascending");
  await menu(second, "Sort Descending");
  const pin = header(first).getByRole("button", { name: `Unpin ${first}` });
  // Found by its tooltip: its priority is its name.
  const ascending = header(first).getByTitle(/is sorted ascending, 1 of 2/);
  const descending = header(second).getByTitle(/is sorted descending, 2 of 2/);
  await expect(descending).toBeVisible();
  const glyphs = (place: Locator): Promise<string[]> =>
    place.locator("svg").evaluateAll((svgs) => svgs.map((svg) => svg.innerHTML));
  const headerGlyphs = [...(await glyphs(pin)), ...(await glyphs(ascending))];

  await grid.getByRole("button", { name: "Go to column" }).click();
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const line = (column: string): Locator =>
    panel.getByRole("option", { name: new RegExp(`^${column}\\b`) });
  expect(await glyphs(line(first)), "the header's pin, then its arrow").toEqual(headerGlyphs);
  expect(await glyphs(line(second))).toEqual(await glyphs(descending));
  await expect(line(first)).toHaveText(/1$/, { useInnerText: true });
  await expect(line(second)).toHaveText(/2$/, { useInnerText: true });
  await expect(line(first)).toHaveAccessibleName(/\. Pinned\. Sorted ascending, 1 of 2$/);
  await expect(line(second)).toHaveAccessibleName(/\. Sorted descending, 2 of 2$/);
  await expect(line(quiet)).not.toHaveAccessibleName(/Pinned|Sorted/);
  expect(await glyphs(line(quiet))).toEqual([]);
  await expect(panel.locator("[title]")).toHaveCount(0);

  // Made from the keyboard, so the list stays open: a press away closes it.
  await descending.press("Enter");
  await expect(line(first)).toHaveAccessibleName(/\. Pinned\. Sorted ascending$/);
  await expect(line(second)).not.toHaveAccessibleName(/Sorted/);
  await header(second).getByRole("button", { name: "⋮" }).press("Enter");
  await grid.getByRole("menuitem", { name: `Pin ${second}`, exact: true }).press("Enter");
  await expect(line(second)).toHaveAccessibleName(/\. Pinned$/);
  expect(await glyphs(line(second))).toEqual(await glyphs(pin));
  await expect(panel).toBeVisible();
}

/**
 * Go to column on `placeWidePair`'s columns, `c01` to `c30`, the same in a
 * viewer and in a comparison. Lighting a line whose column is off the screen
 * scrolls the grid to it, and lighting one on the screen does not move the
 * grid. Escape, or a click away, puts the grid back where it was when the list
 * opened. Enter keeps the new place. A hidden column's line does not move the
 * grid. In a comparison, every pane keeps the one offset.
 */
export async function goToScrollsToLit(grid: FrameLocator): Promise<void> {
  const header = (column: string): Locator =>
    grid
      .getByTestId("column-header")
      .filter({ has: grid.getByText(column, { exact: true }) })
      .first();
  // The one offset the panes share, read from each pane's scrollbar.
  const offset = async (): Promise<number> => {
    const all = await grid
      .locator(".rail")
      .evaluateAll((rails) => rails.map((rail) => Math.round(rail.scrollLeft)));
    expect(new Set(all).size, `one offset in every pane: ${all.join(", ")}`).toBe(1);
    return all[0];
  };
  const at = (expected: number): Promise<void> => expect.poll(offset).toBe(expected);
  const goTo = grid.getByRole("button", { name: "Go to column" });
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const box = panel.getByRole("textbox", { name: "Column name" });
  const option = (column: string): Locator => panel.getByRole("option", { name: column });
  await expect(header("c01")).toBeInViewport();
  await expect(header("c30")).not.toBeInViewport();
  await at(0);

  await goTo.click();
  // The first line is lit when the list opens, and the grid stays.
  await expect(option("c01")).toHaveAttribute("aria-selected", "true");
  await option("c02").hover();
  await expect(option("c02")).toHaveAttribute("aria-selected", "true");
  await at(0);
  await option("c30").hover();
  await expect.poll(offset).toBeGreaterThan(0);
  await expect(header("c30")).toBeInViewport();
  await box.press("Escape");
  await expect(panel).toBeHidden();
  await at(0);

  await goTo.click();
  await option("c30").hover();
  await expect.poll(offset).toBeGreaterThan(0);
  // A click away, in the filter box, which the list does not cover.
  await grid.getByRole("textbox", { name: "Filter" }).click();
  await expect(panel).toBeHidden();
  await at(0);

  await goTo.click();
  await box.fill("c30");
  await expect(header("c30")).toBeInViewport();
  await box.press("Enter");
  await expect(panel).toBeHidden();
  const far = await offset();
  expect(far).toBeGreaterThan(0);
  await expect(header("c30")).toBeInViewport();

  await header("c29").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await expect(header("c29")).toHaveCount(0);
  const hidden = await offset();
  await goTo.click();
  await option("c29").hover();
  await expect(option("c29")).toHaveAttribute("aria-selected", "true");
  await at(hidden);
  await box.press("Escape");
  await at(hidden);
}

/**
 * The headers of the `category` columns of `placeSharedNames`, `count` of
 * them, in each of `panes` panes: each keeps the file's text, with a faint
 * `#n` after it that a screen reader hears with the name, and a tooltip that
 * says which of how many it is and how the bar writes it. `text`, which no
 * other column shares, has no `#n`. Pinning the second and hiding the first
 * does not change any number. The same in a viewer and in a comparison.
 */
export async function sharedNamesHeaded(
  grid: FrameLocator,
  count: number,
  panes: number,
): Promise<void> {
  const ordinals = ["1st", "2nd", "3rd"];
  const header = (n: number): Locator =>
    grid.getByRole("columnheader", { name: `category number ${n}`, exact: true });
  const headed = async (numbers: number[]): Promise<void> => {
    for (const n of numbers) {
      await expect(header(n)).toHaveCount(panes);
      for (const each of await header(n).all()) {
        await expect(each.locator(".name .spelled")).toHaveText("category");
        await expect(each.locator(".name .nth")).toHaveText(`#${n}`);
        await expect(each.locator(".name")).toHaveAttribute(
          "title",
          `category\n${ordinals[n - 1]} of ${count} columns named category.\nThe filter writes [category#${n}].`,
        );
      }
    }
    const first = header(numbers[0]).first();
    const ink = (part: Locator): Promise<string> =>
      part.evaluate((element) => getComputedStyle(element).color);
    expect(await ink(first.locator(".nth")), "the number is faint").not.toBe(
      await ink(first.locator(".spelled")),
    );
    const text = grid.getByRole("columnheader", { name: "text", exact: true });
    await expect(text).toHaveCount(panes);
    await expect(text.locator(".nth")).toHaveCount(0);
  };
  const all = Array.from({ length: count }, (_, at) => at + 1);

  await headed(all);
  await header(2).first().getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin category" }).click();
  await expect(header(2).first().getByRole("button", { name: "Unpin category" })).toBeVisible();
  await headed(all);
  await header(1).first().getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await expect(header(1)).toHaveCount(0);
  await headed(all.slice(1));
}

/**
 * On `placeTallWidePair`, the vertical scroller and the rail under each of the
 * `panes` have something to scroll to, and each uses the tab's own scroll bar
 * style: its computed `scrollbar-color` is `auto`. VS Code sets
 * `scrollbar-color` on the webview's root, and Chromium then draws the
 * system's scroll bar in place of the `::-webkit-scrollbar` style. On a Mac
 * with a trackpad, that bar shows only while the user scrolls. This suite
 * runs on Linux, where the bar shows at rest either way, so it checks the cause.
 */
export async function scrollBarsAtRest(grid: FrameLocator, panes: number): Promise<void> {
  const scroller = grid.locator(".scroll");
  const rails = grid.locator(".rail");
  await expect(rails).toHaveCount(panes);
  const bars = async (): Promise<{ overflows: boolean; color: string }[]> => [
    await scroller.evaluate((element) => ({
      overflows: element.scrollHeight > element.clientHeight,
      color: getComputedStyle(element).scrollbarColor,
    })),
    ...(await rails.evaluateAll((all) =>
      all.map((element) => ({
        overflows: element.scrollWidth > element.clientWidth,
        color: getComputedStyle(element).scrollbarColor,
      })),
    )),
  ];
  expect(await bars()).toEqual(Array(panes + 1).fill({ overflows: true, color: "auto" }));
}

/**
 * On `placeTallWidePair`, the rule below the header and the rule beside the row
 * numbers are firmer while cells are hidden behind them (ADR-0112): the
 * header's after a scroll down, the gutter's after a scroll right, in each of
 * the `panes` at once, since the panes share one scroll. A scroll back takes
 * each away.
 */
export async function edgesFirmWhileHidden(grid: FrameLocator, panes: number): Promise<void> {
  const scroller = grid.getByTestId("grid-scroll");
  const rails = grid.locator(".rail");
  await expect(rails).toHaveCount(panes);
  const edges = async (): Promise<{ head: string[]; gutter: string[] }> => ({
    head: await grid
      .locator(".head .clip .headers")
      .evaluateAll((all) =>
        // Not the active cell's column, whose rule is in the mark colour.
        all.map(
          (headers) =>
            getComputedStyle(headers.querySelector(".cell:not(.placemark)")!).borderBottomColor,
        ),
      ),
    gutter: await grid
      .locator(".body .numbers")
      .evaluateAll((all) => all.map((numbers) => getComputedStyle(numbers).borderRightColor)),
  });
  const rest = await edges();
  expect(rest.head).toHaveLength(panes);
  expect(rest.gutter).toHaveLength(panes);
  // Firm in each pane: one colour, not the one at rest.
  const firm = (now: string[], before: string[]): boolean =>
    new Set(now).size === 1 && now.every((colour, at) => colour !== before[at]);

  await scroller.evaluate((scroll) => {
    scroll.scrollTop = 200;
  });
  await expect.poll(async () => firm((await edges()).head, rest.head)).toBe(true);
  expect((await edges()).gutter).toEqual(rest.gutter);

  await rails.first().evaluate((rail) => {
    rail.scrollLeft = 200;
  });
  await expect.poll(async () => firm((await edges()).gutter, rest.gutter)).toBe(true);
  const both = await edges();
  expect(both.gutter).toEqual(both.head);

  await scroller.evaluate((scroll) => {
    scroll.scrollTop = 0;
  });
  await rails.first().evaluate((rail) => {
    rail.scrollLeft = 0;
  });
  await expect.poll(edges).toEqual(rest);
}

/**
 * Where a user left the rows of a sheet: the row in the middle of the grid,
 * named by its `id` cell (`sheets.py`), which they clicked; the marks that
 * cell wears for it; and how far sideways each pane was.
 */
export type Place = { row: string; marks: string; sideways: number[] };

/**
 * Click the `id` cell nearest the middle of the grid, in the first pane, and
 * give back the place the user is at (`Place`). The `id` column is pinned, so
 * the cell is on screen however far sideways the grid is.
 */
export async function clickPlace(window: Page, grid: FrameLocator): Promise<Place> {
  const row = await grid.getByTestId("grid-scroll").evaluate((scroll) => {
    const box = scroll.getBoundingClientRect();
    const middle = (box.top + box.bottom) / 2;
    const away = (cell: Element): number => {
      const at = cell.getBoundingClientRect();
      return Math.abs((at.top + at.bottom) / 2 - middle);
    };
    const cells = [...scroll.querySelectorAll('[role="gridcell"]')].filter((cell) =>
      /^id \d+$/.test(cell.textContent ?? ""),
    );
    cells.sort((one, other) => away(one) - away(other));
    return cells[0]?.textContent ?? "";
  });
  const cell = grid.getByRole("gridcell", { name: row, exact: true }).first();
  const rest = await cell.evaluate((element) => getComputedStyle(element).boxShadow);
  await cell.click();
  // Off the cell, so what it wears is the selection and not the pointer's shade.
  await window.mouse.move(0, 0, { steps: 10 });
  await expect
    .poll(() => cell.evaluate((element) => getComputedStyle(element).boxShadow))
    .not.toBe(rest);
  return {
    row,
    marks: await cell.evaluate((element) => getComputedStyle(element).boxShadow),
    sideways: await railsAt(grid),
  };
}

/** How far sideways each pane's rail is, left first, rounded to the pixel. */
export function railsAt(grid: FrameLocator): Promise<number[]> {
  return grid
    .locator(".rail")
    .evaluateAll((all) => all.map((rail) => Math.round(rail.scrollLeft)));
}

/**
 * The grid is at `place` again: its row on screen, its cell selected, and
 * each pane as far sideways as it was.
 */
export async function expectPlace(window: Page, grid: FrameLocator, place: Place): Promise<void> {
  const cell = grid.getByRole("gridcell", { name: place.row, exact: true }).first();
  await expect(cell).toBeInViewport({ ratio: 1 });
  await window.mouse.move(0, 0);
  await expect
    .poll(() => cell.evaluate((element) => getComputedStyle(element).boxShadow))
    .toBe(place.marks);
  await expect.poll(() => railsAt(grid)).toEqual(place.sideways);
}

/**
 * The filter's `[` list on `placeWideSharedNames`: the grid does not move, and
 * each of the `panes` where the lit line's column is off the screen shows a
 * mark at that edge, with the column's name and its `#n`. The mark goes when
 * the column comes on the screen or the list closes. The focus stays in the
 * filter box. A hidden column shows no mark. The same in a viewer (1 pane) and
 * in a comparison (2 panes).
 */
export async function edgeMarked(grid: FrameLocator, panes: number): Promise<void> {
  const marks = grid.getByTestId("edge-mark");
  const filter = grid.getByRole("textbox", { name: "Filter" });
  const columns = grid.getByRole("listbox", { name: "Columns" });
  const lit = columns.locator("[aria-selected=true]");
  const header = (name: string): Locator =>
    grid.getByTestId("column-header").filter({ has: grid.getByText(name, { exact: true }) });
  const rail = grid.locator(".rail").first();
  const scrolled = (to: "start" | "end"): Promise<unknown> =>
    rail.evaluate(
      (element, end) => (element.scrollLeft = end ? element.scrollWidth : 0),
      to === "end",
    );
  // Each mark's edge: the side of its pane that it is nearer to.
  const edges = (): Promise<string[]> =>
    marks.evaluateAll((all) =>
      all.map((mark) => {
        const pane = mark.closest(".pane")!.getBoundingClientRect();
        const box = mark.getBoundingClientRect();
        return box.left - pane.left < pane.right - box.right ? "left" : "right";
      }),
    );
  const marked = async (edge: string, n: number): Promise<void> => {
    await expect(marks).toHaveCount(panes);
    for (const mark of await marks.all()) {
      await expect(mark).toBeVisible();
      await expect(mark.locator(".spelled")).toHaveText("category");
      await expect(mark.locator(".nth")).toHaveText(`#${n}`);
    }
    expect(await edges()).toEqual(Array(panes).fill(edge));
  };

  const before = (await header("id").first().boundingBox())!.x;
  await filter.click();
  await filter.pressSequentially("[");
  await expect(lit).toHaveAccessibleName(/^id\b/);
  await expect(marks).toHaveCount(0);
  await filter.pressSequentially("cat#2");
  await expect(lit).toHaveAccessibleName(/^category number 2,/);
  await marked("right", 2);
  // The grid did not move, and the typing goes on in the filter box.
  expect((await header("id").first().boundingBox())!.x).toBe(before);
  await expect(filter).toBeFocused();
  await filter.press("Backspace");
  await expect(lit).toHaveAccessibleName(/^category number 1,/);
  await expect(marks).toHaveCount(0);
  await filter.press("ArrowDown");
  await marked("right", 2);
  await filter.press("Escape");
  await expect(columns).toBeHidden();
  await expect(marks).toHaveCount(0);

  // Scrolled to the end, the first `category` is off the left edge. The mark
  // goes when the user scrolls its column back on the screen.
  await scrolled("end");
  await filter.fill("");
  await filter.pressSequentially("[cat#1");
  await marked("left", 1);
  await expect(filter).toBeFocused();
  await scrolled("start");
  await expect(marks).toHaveCount(0);
  await scrolled("end");
  await marked("left", 1);
  await filter.press("Escape");
  await expect(marks).toHaveCount(0);

  // A hidden column has no place in the grid, and no mark.
  await header("category").last().getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Hide", exact: true }).click();
  await scrolled("start");
  await expect(header("category")).toHaveCount(panes);
  await filter.fill("");
  await filter.pressSequentially("[cat#2");
  await expect(lit).toHaveAccessibleName(/^category number 2,/);
  await expect(marks).toHaveCount(0);
  await filter.press("Escape");
}

/**
 * The grids in `grid`'s page as Chromium gives them to a screen reader: one
 * line per grid, row and cell, indented under what holds it, as
 * `role "name"`, with the containers a reader skips left out.
 *
 * Chromium's own tree rather than Playwright's snapshot, which walks the DOM
 * and adds what `aria-owns` takes in after it; Chromium moves an owned element
 * to where the owner puts it, and the grid's rows are ordered that way.
 */
export async function gridTree(window: Page, grid: FrameLocator): Promise<string> {
  const frame = await (await grid.owner().elementHandle())?.contentFrame();
  if (!frame) {
    throw new Error("The webview has no frame");
  }
  // The webview's outer page runs in a process of its own and the tab's page
  // inside it does not, so the session is the outer page's, asked about its
  // one child frame.
  let outer: Frame | null = frame;
  let session: CDPSession | undefined;
  while (!session && outer) {
    try {
      session = await window.context().newCDPSession(outer);
    } catch {
      outer = outer.parentFrame();
    }
  }
  if (!session) {
    throw new Error("No CDP session reaches the webview");
  }
  type Tree = { frame: { id: string }; childFrames?: Tree[] };
  const { frameTree } = (await session.send("Page.getFrameTree")) as {
    frameTree: Tree;
  };
  const frameId = outer === frame ? frameTree.frame.id : frameTree.childFrames?.[0]?.frame.id;
  type Node = {
    nodeId: string;
    ignored: boolean;
    role?: { value: string };
    name?: { value: string };
    childIds?: string[];
  };
  const { nodes } = (await session.send("Accessibility.getFullAXTree", {
    frameId,
  })) as {
    nodes: Node[];
  };
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const lines: string[] = [];
  const walk = (id: string, depth: number): void => {
    const node = byId.get(id);
    if (!node) {
      return;
    }
    const role = node.role?.value ?? "";
    const said = !node.ignored && GRID_ROLES.has(role);
    if (said) {
      lines.push(`${"  ".repeat(depth)}${role} "${node.name?.value ?? ""}"`);
    }
    for (const child of node.childIds ?? []) {
      walk(child, said ? depth + 1 : depth);
    }
  };
  if (nodes[0]) {
    walk(nodes[0].nodeId, 0);
  }
  await session.detach();
  return lines.join("\n");
}

const GRID_ROLES = new Set(["grid", "row", "rowheader", "columnheader", "gridcell"]);

/** A comparison's rows by status; the unchanged ones are checked only where they are given. */
export type Counts = {
  changed: number;
  added: number;
  removed: number;
  unchanged?: number;
};

/** A tab of the [[status switch]] (ADR-0108). */
export type StatusView = "All" | "Differences";

/**
 * The [[status switch]] counts `counts`. *Differences* is named for the exact
 * count of the changed, added and removed rows, and shows its word and that
 * count; where no row is a difference, the frame says *No differences*, which
 * is not a button. *All* is named for the exact count of all the rows, where
 * `counts` gives the unchanged ones. The counts here are below 10,000, so the
 * count shown is exact.
 */
export async function counted(grid: FrameLocator, counts: Counts): Promise<void> {
  const exact = (count: number): string => count.toLocaleString("en-US");
  const differences = counts.changed + counts.added + counts.removed;
  const all = statusTab(grid, "All");
  if (counts.unchanged === undefined) {
    await expect(all).toBeVisible();
  } else {
    const rows = differences + counts.unchanged;
    await expect(all).toHaveAccessibleName(`All ${exact(rows)} ${rows === 1 ? "row" : "rows"}`);
    await expect(all).toHaveText(`All${shortCount(rows)}`);
  }
  if (differences === 0) {
    const frame = grid.locator(".bar .statusswitch");
    await expect(frame.getByText("No differences", { exact: true })).toBeVisible();
    // *All*, then the two arrows, off.
    await expect(frame.getByRole("button")).toHaveCount(3);
    return;
  }
  const tab = statusTab(grid, "Differences");
  await expect(tab).toHaveAccessibleName(
    `${exact(differences)} ${differences === 1 ? "difference" : "differences"}`,
  );
  // Read as drawn: *Differences*, or *Diffs* in a narrow bar (`switchForm`).
  await expect(tab).toHaveText(
    new RegExp(`^(Differences|Diffs)\\s+${shortCount(differences).replace(".", "\\.")}$`),
    { useInnerText: true },
  );
}

/** The [[status switch]]'s tab `view`, whatever its count. */
export function statusTab(grid: FrameLocator, view: StatusView): Locator {
  return grid.locator(".bar .statusswitch").getByRole("button", {
    name: view === "All" ? /^All [\d,]+ rows?$/ : /^[\d,]+ (of [\d,]+ )?differences?$/,
  });
}

/** The kinds button (▾) of the [[status switch]], which opens the kinds menu (ADR-0108). */
export function kindsButton(grid: FrameLocator): Locator {
  return grid
    .locator(".bar .statusswitch")
    .getByRole("button", { name: "Kinds of difference", exact: true });
}

/** The kinds menu, while it is open. */
export function kindsMenu(grid: FrameLocator): Locator {
  return grid.getByRole("menu", { name: "Differences to show", exact: true });
}

/** The line of the kinds menu for the [[kind]] `word`. */
export function kindLine(grid: FrameLocator, word: "Changed" | "Added" | "Removed"): Locator {
  return kindsMenu(grid).getByRole("menuitemcheckbox", { name: new RegExp(`^${word} `) });
}

/**
 * The [[status switch]] has `view` lit, and only that tab: it is said to be
 * pressed, and the other tab, where there is one, is said not to be. A
 * comparison opens on *All* (ADR-0074).
 */
export async function viewLit(grid: FrameLocator, view: StatusView): Promise<void> {
  await expect(statusTab(grid, view)).toHaveAttribute("aria-pressed", "true");
  await expect(grid.locator(".bar .statusswitch .on")).toHaveCount(1);
  await expect(grid.locator('.bar .statusswitch [aria-pressed="true"]')).toHaveCount(1);
  await expect(statusTab(grid, view)).toHaveClass(/\bon\b/);
}

/**
 * The [[status switch]] stands aside, on the [[Columns page]], under a
 * [[filter]] or a pressed [[column filter]] count: neither tab is lit or said
 * to be pressed, both are faint, take no press and are no Tab stop (ADR-0108).
 */
export async function standsAside(grid: FrameLocator): Promise<void> {
  for (const view of ["All", "Differences"] as const) {
    const tab = statusTab(grid, view);
    await expect(tab).not.toHaveAttribute("aria-pressed");
    await expect(tab).toHaveAttribute("aria-disabled", "true");
    await expect(tab).toHaveAttribute("tabindex", "-1");
    await expect(tab).not.toHaveClass(/\bon\b/);
    await expect(tab).toHaveCSS("opacity", "0.6");
  }
  await expectArrowsNotFaded(grid);
}

/**
 * The difference arrows are at full ink while the switch stands aside: an arrow
 * is dim only where it is off, and so is no part that holds it.
 */
export async function expectArrowsNotFaded(grid: FrameLocator): Promise<void> {
  const stepper = grid.locator(".bar .stepper");
  await expect(stepper).toHaveCSS("opacity", "1");
  for (const name of ["Previous difference", "Next difference"]) {
    const arrow = stepper.getByRole("button", { name, exact: true });
    await expect(arrow).toHaveCSS("opacity", (await arrow.isDisabled()) ? "0.6" : "1");
  }
}

/**
 * The colour of the token `token` as `element`'s own pane, side of the value
 * peek or side of the Columns page sets it (ADR-0086), else as the page sets
 * it. Pass
 * `--vscode-foreground` for the editor's ink, which no pane changes (ADR-0095).
 */
export function tokenInk(element: Locator, token: string): Promise<string> {
  return element.evaluate((found, name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    (found.closest(".pane, .peekside, .columnssidepart") ?? document.body).append(probe);
    const ink = getComputedStyle(probe).color;
    probe.remove();
    return ink;
  }, token);
}

/**
 * Give `tab` the [[keyboard focus]]: the page fires the keydown of a Tab as the
 * focus comes, so it is not a focus the tab gives (`given`), and Shift after it
 * makes it `:focus-visible`.
 */
async function giveKeyboardFocus(tab: Locator): Promise<void> {
  await tab.evaluate((at: HTMLElement) => {
    at.blur();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    at.focus();
  });
  await tab.press("Shift");
}

/**
 * What the tabs of the status switch and the page tabs look like in the
 * high-contrast theme `theme` (ADR-0097, ADR-0108). A lit one has a 1px solid
 * inset outline in the contrast active border and no fill. An off one has no
 * outline, a dashed inset one in the same colour while the pointer is on it,
 * and VS Code's focus ring when it has the keyboard focus, with the pointer on
 * it or not. An inert one (a tab that stands aside) has no outline, with the
 * pointer on it or not. None has the lit look of ADR-0101: no inset border and
 * the 1.3 stroke, the full ink when lit and else the muted ink, and a bold
 * count. `lit` holds one or more. Sets the theme, and puts it back.
 */
export async function expectHighContrastTabs(
  grid: FrameLocator,
  theme: "Default High Contrast" | "Default High Contrast Light",
  { lit, off = [], inert = [] }: { lit: Locator[]; off?: Locator[]; inert?: Locator[] },
): Promise<void> {
  const light = theme.endsWith("Light");
  userSettings({ "workbench.colorTheme": theme });
  try {
    // A light high-contrast theme has both classes, so the page waits for
    // both to match: a dark one after a light one is not read too early.
    await expect
      .poll(() =>
        grid
          .locator("body")
          .evaluate((b) => [
            b.classList.contains("vscode-high-contrast"),
            b.classList.contains("vscode-high-contrast-light"),
          ]),
      )
      .toEqual([true, light]);
    const border = await tokenInk(grid.locator("body"), "--vscode-contrastActiveBorder");
    const focus = await tokenInk(grid.locator("body"), "--vscode-focusBorder");
    const full = await tokenInk(grid.locator("body"), "--vscode-foreground");
    const muted = await tokenInk(grid.locator("body"), "--ink-muted");
    // What ADR-0101 leaves as it was here. A page tab has no count.
    const expectNoLitLook = async (tab: Locator, ink: string): Promise<void> => {
      const stroke = await strokeOf(tab, "1.3px");
      await expect.poll(() => barLook(tab)).toMatchObject({ border: "none", ink, stroke });
      // A tab of the status switch has its count in bold, lit or not.
      const count = tab.locator(".n");
      if ((await count.count()) === 0) return;
      await expect(count).toHaveCSS("font-weight", "600");
    };
    // The outline and the fill, read at one time, with whether the pointer and
    // the keyboard focus are on the tab.
    const look = (tab: Locator) =>
      tab.evaluate((at) => {
        const style = getComputedStyle(at);
        return {
          hover: at.matches(":hover"),
          focus: at.matches(":focus-visible"),
          outline: [
            style.outlineStyle,
            style.outlineWidth,
            style.outlineOffset,
            style.outlineColor,
          ],
          fill: style.backgroundColor,
        };
      });
    const outline = (style: string, colour: string) => [style, "1px", "-1px", colour];
    const none = "rgba(0, 0, 0, 0)";
    // The bar can be built again when the theme changes, which takes the
    // pointer and the focus off the old tab: each step is done again until it holds.
    for (const tab of lit) {
      await expect
        .poll(() => look(tab))
        .toMatchObject({ outline: outline("solid", border), fill: none });
      await expectNoLitLook(tab, full);
    }
    // The pointer rests on a lit tab, so it has left the others inside the frame.
    const away = (): Promise<void> => lit[0]!.hover();
    for (const tab of off) {
      await away();
      await expect(tab).toHaveCSS("outline-style", "none");
      await expectNoLitLook(tab, muted);
      await expect(async () => {
        await tab.hover();
        expect(await look(tab)).toEqual({
          hover: true,
          focus: false,
          outline: outline("dashed", border),
          fill: none,
        });
      }).toPass();
      // The keyboard focus, with the pointer still on it: the focus ring wins.
      await expect(async () => {
        await tab.hover();
        await giveKeyboardFocus(tab);
        expect(await look(tab)).toEqual({
          hover: true,
          focus: true,
          outline: outline("solid", focus),
          fill: none,
        });
      }).toPass();
      await tab.blur();
    }
    for (const tab of inert) {
      await away();
      await expect(tab).toHaveCSS("outline-style", "none");
      await expectNoLitLook(tab, muted);
      await expect(async () => {
        await tab.hover();
        const {
          hover,
          outline: [style],
        } = await look(tab);
        expect({ hover, style }).toEqual({ hover: true, style: "none" });
      }).toPass();
    }
  } finally {
    userSettings();
  }
}

/**
 * Press *Differences*, for the view of the differences: the unchanged rows
 * collapse into runs. A comparison opens on *All* (ADR-0074).
 */
export async function differencesOnly(grid: FrameLocator): Promise<void> {
  await statusTab(grid, "Differences").click();
  await viewLit(grid, "Differences");
}

export { expect };

/** The editor title bar's buttons for the tab in front, left to right. */
export function titleButtons(window: Page): Locator {
  return window.locator(".editor-group-container.active .editor-actions").getByRole("button");
}

/** The narrowest tab where the help panel docks (`helpDock`, ADR-0102). */
export const HELP_DOCK_FLOOR = 760;

/**
 * The help panel (ADR-0072), opened from the title bar's *Help* `?`, just left
 * of the Settings gear, in a viewer and in a comparison alike. Checks that the
 * opening leaves the focus where it was. In a tab `HELP_DOCK_FLOOR` wide or
 * more, it docks at the tab's right edge, the full height of the tab, `wide`
 * (the width the user last dragged it to, 360px at the start) or two fifths of
 * the tab, and the grid ends at its left edge (ADR-0102). In a narrower tab, it drops from the tab's top-right corner,
 * 560px wide or the tab's width less a gutter, and no sentence in it wraps to
 * more than two lines.
 */
export async function openHelp(window: Page, grid: FrameLocator, wide = 360): Promise<Locator> {
  const buttons = await titleButtons(window).evaluateAll((all) =>
    all.map((one) => one.getAttribute("aria-label")),
  );
  expect(buttons.indexOf("Settings")).toBe(buttons.indexOf("Help") + 1);
  await titleButtons(window)
    .and(window.getByRole("button", { name: "Help", exact: true }))
    .click();
  const panel = grid.getByRole("dialog", { name: "Captain Grid help" });
  await expect(panel).toBeVisible();
  const placed = await panel.evaluate((box) => {
    const at = box.getBoundingClientRect();
    const tallest = Math.max(
      ...Array.from(box.querySelectorAll(".helpsays")).map((says) => {
        const lines =
          says.getBoundingClientRect().height / parseFloat(getComputedStyle(says).lineHeight);
        return Math.round(lines * 10) / 10;
      }),
    );
    const gridEnds = document.querySelector("[data-testid=grid-scroll]")!.getBoundingClientRect();
    return {
      top: at.top,
      right: innerWidth - at.right,
      bottom: innerHeight - at.bottom,
      left: at.left,
      width: at.width,
      room: innerWidth,
      gridRight: gridEnds.right,
      held: box.contains(document.activeElement),
      tallest,
    };
  });
  expect(placed.held, "the opening does not move the focus into the panel").toBe(false);
  if (placed.room >= HELP_DOCK_FLOOR) {
    expect(Math.abs(placed.top), "docked at the tab's top").toBeLessThan(1);
    expect(Math.abs(placed.right), "docked at the tab's right edge").toBeLessThan(1);
    expect(Math.abs(placed.bottom), "docked to the tab's bottom").toBeLessThan(1);
    expect(Math.abs(placed.width - Math.min(wide, Math.floor((placed.room * 2) / 5)))).toBeLessThan(
      2,
    );
    expect(placed.gridRight, "the grid ends at the panel").toBeLessThanOrEqual(placed.left + 0.5);
    return panel;
  }
  expect(placed.top).toBeLessThan(8);
  expect(placed.right).toBeGreaterThanOrEqual(0);
  expect(placed.right).toBeLessThan(8);
  expect(Math.abs(placed.width - Math.min(560, placed.room - 8))).toBeLessThan(2);
  if (placed.width >= 558) {
    expect(placed.tallest).toBeLessThanOrEqual(2);
  }
  return panel;
}

/**
 * The help panel, docked (ADR-0102), leaves the grid to the user: a click on
 * `cell` in the grid of the pane `nth` selects it and leaves the panel open.
 * Esc in the grid does not close the panel. The panel stays open on the Columns
 * page and back on the Rows page. Esc with the focus in the panel closes it,
 * and the grid has the focus. The same in a viewer and in a comparison (parity).
 */
export async function expectHelpLeavesTheGrid(
  window: Page,
  grid: FrameLocator,
  cell: Locator,
  nth = 0,
): Promise<void> {
  const table = grid.getByRole("grid").nth(nth);
  const panel = await openHelp(window, grid);
  const said = await cell.textContent();
  await cell.click();
  await expect(panel).toBeVisible();
  await expect.poll(() => pointedAt(grid, nth)).toBe(said);
  await expect(table).toBeFocused();

  await window.keyboard.press("Escape");
  await expect(panel).toBeVisible();

  await pageTab(grid, "Columns").click();
  await expect(columnsPage(grid)).toBeVisible();
  await expect(panel).toBeVisible();
  await pageTab(grid, "Rows").click();
  await expect(panel).toBeVisible();

  await cell.click();
  await expect(table).toBeFocused();
  await panel.locator(".helptitle").click();
  await expect.poll(() => panel.evaluate((box) => box.contains(document.activeElement))).toBe(true);
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(table).toBeFocused();
}

/**
 * The docked help panel's left edge drags its width, live, from 280px to 560px
 * and to two fifths of the tab, and the host remembers the width where the user
 * lets go (ADR-0102): in the tab that `reopen` closes and opens again, the
 * panel opens at the dragged width. A double-click on the edge returns it to
 * 360px, which the host remembers too, so the next test opens it at 360px. The
 * same in a viewer and in a comparison (parity).
 */
export async function expectHelpWidthRemembered(
  window: Page,
  grid: FrameLocator,
  reopen: () => Promise<FrameLocator>,
): Promise<void> {
  const panel = await openHelp(window, grid);
  const cap = Math.floor((await panel.evaluate(() => innerWidth)) * 0.4);
  const width = async (): Promise<number> => (await panel.boundingBox())!.width;
  const near = async (wanted: number): Promise<void> => {
    await expect.poll(async () => Math.abs((await width()) - wanted)).toBeLessThan(3);
  };
  const edge = panel.getByTestId("help-edge");
  const drag = async (by: number, during?: () => Promise<void>): Promise<void> => {
    const at = (await edge.boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    await window.mouse.move(x, y);
    await window.mouse.down();
    await window.mouse.move(x + by, y, { steps: 8 });
    await during?.();
    await window.mouse.up();
  };

  // Live: the panel is wider before the user lets go.
  const wanted = Math.min(440, cap);
  await drag(360 - wanted, () => near(wanted));
  // Held to 560px and to two fifths of the tab, and to 280px.
  await drag(-800);
  await near(Math.min(560, cap));
  await drag(400);
  await near(280);
  await drag(280 - wanted);
  await near(wanted);
  const dragged = Math.round(await width());

  const again = await reopen();
  const reopened = await openHelp(window, again, dragged);
  await reopened.getByTestId("help-edge").dblclick();
  await expect
    .poll(async () => Math.abs((await reopened.boundingBox())!.width - Math.min(360, cap)))
    .toBeLessThan(2);
  await reopened.getByRole("button", { name: "Close help" }).click();
  await expect(reopened).toBeHidden();
}

/**
 * How far the bar's controls and its counts are off one line, in pixels: the
 * most any of their middles is from the bar's own (ADR-0062). The pair of
 * arrows counts as one, as the switches' grid does. The filter has its own row
 * under the bar (ADR-0090), and is not one of them.
 */
export function offTheBarsLine(grid: FrameLocator): Promise<number> {
  return grid.locator(".bar").evaluate((bar) => {
    const middle = (part: Element): number => {
      const at = part.getBoundingClientRect();
      return at.top + at.height / 2;
    };
    const parts = Array.from(bar.querySelectorAll(".barcontrols button, .counts > *, .stepper"));
    const shown = parts.filter((part) => part.getClientRects().length > 0);
    return Math.max(0, ...shown.map((part) => Math.abs(middle(part) - middle(bar))));
  });
}

/**
 * Where each of the bar's buttons and boxes is drawn, the filter box's among
 * them (ADR-0092), and how tall the bar is, in pixels.
 */
function barLayout(grid: FrameLocator): Promise<number[][]> {
  return grid.locator("body").evaluate((body) => {
    const rows = [body.querySelector(".bar")!];
    const parts = rows
      .flatMap((row) => Array.from(row.querySelectorAll("button, input, .filterfield")))
      .filter((part) => part.getClientRects().length > 0);
    return [
      rows.map((row) => row.getBoundingClientRect().height),
      ...parts.map((part) => {
        const at = part.getBoundingClientRect();
        return [at.left, at.top, at.width, at.height];
      }),
    ];
  });
}

/**
 * Run `filter`, which does not parse, and see `error` said under the box, all
 * of it on screen and tied to the box as its error, with the bar's controls
 * where they were before it showed: the note is drawn over the grid, not in
 * the bar. The viewer and the comparison draw it by the one filter bar.
 */
export async function expectRefusedInPlace(
  grid: FrameLocator,
  filterBox: Locator,
  filter: string,
  error: string,
): Promise<void> {
  await filterBox.selectText();
  await filterBox.pressSequentially(filter);
  const before = await barLayout(grid);
  await filterBox.press("Enter");

  const note = grid.getByText(error, { exact: true });
  await expect(note).toBeVisible();
  await expect(note).toBeInViewport({ ratio: 1 });
  await expect(filterBox).toHaveAccessibleErrorMessage(error);
  expect(await barLayout(grid)).toEqual(before);
}

/**
 * See that the date column `day` of `placeMidnightPair` opens as wide as the
 * column `text`, whose days are as long as the day the grid draws: not as wide
 * as the midnight the file wrote, nine characters more (ADR-0029, ADR-0017).
 * In a comparison, it looks at the left pane's columns. A midnight adds about
 * 60 px, so a difference under 12 px is the same width.
 */
export async function expectDayFitted(grid: FrameLocator): Promise<void> {
  const header = (name: string): Locator =>
    grid
      .getByTestId("column-header")
      .filter({ has: grid.getByText(name, { exact: true }) })
      .first();
  await expect(grid.getByText("2025-08-05", { exact: true }).first()).toBeVisible();
  const [day, text] = [(await header("day").boundingBox())!, (await header("text").boundingBox())!];
  expect(Math.abs(day.width - text.width)).toBeLessThan(12);
}

/**
 * The filter box as the user sees it: drawn around the text field and its
 * buttons. The text field ends where the buttons begin.
 */
export function drawnBox(filterBox: Locator): Locator {
  return filterBox.locator("..");
}

/**
 * See that `button` is inside the filter box, at its right edge, on the box's
 * line, as VS Code's find widget holds its buttons (ADR-0062).
 */
export async function expectAtRightEdge(button: Locator, filterBox: Locator): Promise<void> {
  const drawn = drawnBox(filterBox);
  const [field, at] = [(await drawn.boundingBox())!, (await button.boundingBox())!];
  expect(at.x).toBeGreaterThan(field.x);
  expect(at.x + at.width).toBeLessThanOrEqual(field.x + field.width);
  expect(field.x + field.width - (at.x + at.width)).toBeLessThan(6);
  expect(Math.abs(at.y + at.height / 2 - (field.y + field.height / 2))).toBeLessThan(4);
}

/**
 * Type `filter` into the empty filter box, and see the `?` stay inside the box
 * at its right edge while the × comes in to its left, and the text stop before
 * both. The viewer and the comparison draw them by the one filter bar.
 */
export async function expectHelpStaysAsClearComes(
  grid: FrameLocator,
  filterBox: Locator,
  filter: string,
): Promise<void> {
  const help = grid.getByRole("button", { name: "Filter syntax" });
  const clear = grid.getByRole("button", { name: "Clear filter" });
  await filterBox.click();
  await expect(clear).toBeHidden();
  await expectAtRightEdge(help, filterBox);
  const drawn = drawnBox(filterBox);
  const [rest, before] = [(await drawn.boundingBox())!, (await help.boundingBox())!];

  await filterBox.pressSequentially(filter);

  await expect(clear).toBeVisible();
  await expectAtRightEdge(help, filterBox);
  // The ? does not move as the × comes: only the box's own width may move it.
  const [field, after, cross] = [
    (await drawn.boundingBox())!,
    (await help.boundingBox())!,
    (await clear.boundingBox())!,
  ];
  const gap = (box: { x: number; width: number }, button: { x: number; width: number }): number =>
    box.x + box.width - (button.x + button.width);
  expect(gap(field, after)).toBeCloseTo(gap(rest, before));
  expect(after.width).toBeCloseTo(before.width);
  expect(after.y).toBeCloseTo(before.y);
  // The × is to the ?'s left, inside the box, on its line.
  expect(cross.x).toBeGreaterThan(field.x);
  expect(cross.x + cross.width).toBeLessThanOrEqual(after.x);
  expect(Math.abs(cross.y + cross.height / 2 - (after.y + after.height / 2))).toBeLessThan(4);
  // The text stops before the × and the ?.
  const textEnds = await filterBox.evaluate((box) => {
    const style = getComputedStyle(box);
    const at = box.getBoundingClientRect();
    return at.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
  });
  expect(textEnds).toBeLessThanOrEqual(cross.x);
}

/**
 * *Clear Filter* (Cmd+Option+F, Ctrl+Alt+F): from the grid it does the work of
 * the ×, also on text that was not run, and does not move the focus; with an
 * empty box and no filter it changes nothing; from the box and from a bar
 * control it empties it too, and the focus stays there. The `?` card and the
 * ×'s card show its key. The viewer and the comparison draw the box by the
 * one filter bar.
 */
export async function expectClearFilterKey(
  window: Page,
  grid: FrameLocator,
  tab: {
    /** The tab's filter box. */
    filterBox: Locator;
    /** A cell of the grid, which a click gives the focus. */
    cell: Locator;
    /** A filter that lets some rows through and holds others back. */
    filter: string;
    /** Wait for the rows of `filter`. */
    filtered: () => Promise<void>;
    /** Wait for every row. */
    all: () => Promise<void>;
  },
): Promise<void> {
  const { filterBox, cell, filter, filtered, all } = tab;
  const clearKey = "ControlOrMeta+Alt+f";
  const onGrid = grid.locator(":focus");
  // Nothing to clear: the key changes nothing.
  await cell.click();
  await window.keyboard.press(clearKey);
  await expect(filterBox).toHaveValue("");
  await all();
  await expect(filterBox).not.toBeFocused();

  // A filter that ran: the box empties, every row shows, the focus stays on the grid.
  await filterBox.selectText();
  await filterBox.pressSequentially(filter);
  await filterBox.press("Enter");
  await filtered();
  await cell.click();
  await window.keyboard.press(clearKey);
  await expect(filterBox).toHaveValue("");
  await all();
  await expect(filterBox).not.toBeFocused();
  await expect(onGrid).toHaveCount(1);

  // Text that was not run is emptied too.
  await filterBox.focus();
  await filterBox.pressSequentially("[never");
  await cell.click();
  await window.keyboard.press(clearKey);
  await expect(filterBox).toHaveValue("");
  await expect(filterBox).not.toBeFocused();

  // From the box: it empties, and the caret stays where it was.
  await filterBox.selectText();
  await filterBox.pressSequentially(filter);
  await filterBox.press("Enter");
  await filtered();
  await window.keyboard.press(clearKey);
  await expect(filterBox).toHaveValue("");
  await all();
  await expect(filterBox).toBeFocused();

  // The cards say the key.
  const keys = /Keys: (Ctrl\+Alt\+F|⌥⌘F)\./;
  await grid.getByRole("button", { name: "Filter syntax" }).hover();
  await expect(grid.locator("#filterhelp")).toContainText(keys);
  await filterBox.pressSequentially(filter);
  const clear = grid.getByRole("button", { name: "Clear filter" });
  // The × comes in as the text is typed: a hover as it comes can miss it, so hover again.
  await expect(async () => {
    await filterBox.hover();
    await clear.hover();
    await expect(grid.locator("#cleartip")).toContainText(keys, { timeout: 3000 });
  }).toPass();

  // From a bar control, the Rows page tab: it empties, and the focus stays on the control.
  await filterBox.press("Enter");
  await filtered();
  const rows = pageTab(grid, "Rows");
  await rows.focus();
  await window.keyboard.press(clearKey);
  await expect(filterBox).toHaveValue("");
  await all();
  await expect(rows).toBeFocused();
}

/**
 * Put `broken`, `filter` with line breaks in it, into the empty filter box as a
 * paste does, and see each run of breaks read as one space, the box still one
 * line; then Enter, which runs it and adds no line. The viewer and the
 * comparison draw the box by the one filter bar.
 */
export async function expectPastedBreaksAreSpaces(
  filterBox: Locator,
  broken: string,
  filter: string,
): Promise<void> {
  await filterBox.focus();
  const height = (await filterBox.boundingBox())!.height;

  await filterBox.page().keyboard.insertText(broken);

  await expect(filterBox).toHaveValue(filter);
  expect((await filterBox.boundingBox())!.height).toBe(height);
  await filterBox.press("Enter");
  await expect(filterBox).toHaveValue(filter);
  expect((await filterBox.boundingBox())!.height).toBe(height);
}

/** Where the filter box's selection starts and ends: the caret, where the two are one. */
function selectionOf(filterBox: Locator): Promise<[number, number]> {
  return filterBox.evaluate((box: HTMLTextAreaElement) => [box.selectionStart, box.selectionEnd]);
}

/** Put `text` into the filter box as typing puts it: the box gets an input event. */
function putText(filterBox: Locator, text: string): Promise<void> {
  return filterBox.evaluate((box: HTMLTextAreaElement, text) => {
    box.value = text;
    box.dispatchEvent(new Event("input"));
  }, text);
}

/** How tall the filter box's text is, in pixels: its lines, without its padding. */
function textHeight(filterBox: Locator): Promise<number> {
  return filterBox.evaluate((box: HTMLTextAreaElement) => {
    const style = getComputedStyle(box);
    return box.scrollHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  });
}

/** Whether the box draws `text` on one line, cut with an ellipsis at its end. */
function cutWithEllipsis(filterBox: Locator, text: string): Promise<boolean> {
  return drawnBox(filterBox).evaluate(
    (drawn, text) =>
      Array.from(drawn.children).some(
        (part) =>
          part instanceof HTMLElement &&
          part.textContent === text &&
          part.checkVisibility() &&
          getComputedStyle(part).textOverflow === "ellipsis" &&
          part.scrollWidth > part.clientWidth,
      ),
    text,
  );
}

/**
 * Leave the filter box with `long` in it, a filter wider than the box, the
 * caret at its start, and see it cut: back at its start, its end out of view.
 * Tab back into it puts the caret at the end, the end in view; Ctrl+F from the
 * grid's `cell` selects all of it. After a Tab somewhere else, a click on a
 * word puts the caret at that word, not at the end. The viewer and the
 * comparison draw the box by the one filter bar.
 */
export async function expectTabToTheEnd(
  grid: FrameLocator,
  filterBox: Locator,
  long: string,
  cell: Locator,
): Promise<void> {
  await filterBox.fill(long);
  await filterBox.press("Home");
  await cell.click();
  await expect(filterBox).not.toBeFocused();
  const view = async (): Promise<{
    start: number;
    end: number;
    scrolled: number;
    cut: boolean;
  }> => {
    const [start, end] = await selectionOf(filterBox);
    const scroll = await filterBox.evaluate((box: HTMLTextAreaElement) => ({
      scrolled: box.scrollLeft,
      cut: box.scrollLeft + box.clientWidth < box.scrollWidth - 1,
    }));
    return { start, end, ...scroll };
  };
  const left = await view();
  expect(left.scrolled).toBe(0);
  expect(left.cut).toBe(true);
  expect(await cutWithEllipsis(filterBox, long)).toBe(true);

  // Back from the next stop after the box: a viewer's copy icon, or the ?. They
  // show only while the box or one of them has the focus, so the focus goes
  // there from the box, which keeps its caret at the start.
  await filterBox.focus();
  await filterBox.page().keyboard.press("Tab");
  await expect(filterBox).not.toBeFocused();
  await filterBox.page().keyboard.press("Shift+Tab");

  await expect(filterBox).toBeFocused();
  await expect.poll(view).toMatchObject({ start: long.length, end: long.length, cut: false });

  await cell.click();
  await filterBox.page().keyboard.press("ControlOrMeta+f");

  await expect(filterBox).toBeFocused();
  await expect.poll(view).toMatchObject({ start: 0, end: long.length });

  // A Tab in the grid, then a click on the second word: the caret is at that
  // word. The key is sent to the cell and does not move the focus. A real Tab
  // can take the focus out of the webview, and VS Code's hover then covers the box.
  await cell.click();
  await cell.dispatchEvent("keydown", { key: "Tab", bubbles: true });
  await expect(filterBox).not.toBeFocused();
  const [from, to] = [long.indexOf(" ") + 1, long.indexOf(" ", long.indexOf(" ") + 1)];
  const word = await drawnBox(filterBox).evaluate(
    (drawn, { text, from, to }) => {
      const box = drawn.querySelector("textarea")!.getBoundingClientRect();
      const line = Array.from(drawn.children).find(
        (part) => part.textContent === text && part.checkVisibility(),
      )!;
      const range = document.createRange();
      range.setStart(line.firstChild!, from);
      range.setEnd(line.firstChild!, to);
      const at = range.getBoundingClientRect();
      return { x: at.left + at.width / 2 - box.left, y: at.top + at.height / 2 - box.top };
    },
    { text: long, from, to },
  );

  await filterBox.click({ position: word });

  const [start, end] = await selectionOf(filterBox);
  expect(start).toBe(end);
  expect(start).toBeGreaterThanOrEqual(from);
  expect(start).toBeLessThanOrEqual(to);
}

/**
 * See the filter box's [[hover card]] for a cut filter. Without the focus,
 * pointing at the box with `long` in it, a filter wider than the box, opens a
 * card with the whole filter after the hover wait. The card closes on Esc and
 * as the pointer leaves. With `short` in it, which the box shows whole, or while the
 * box has the focus, there is no card. The box has no browser tooltip. `cell`
 * is a cell of the grid, to take the pointer and the focus off the box. The
 * viewer and the comparison draw the box by the one filter bar.
 */
export async function expectCutFilterCard(
  grid: FrameLocator,
  filterBox: Locator,
  short: string,
  long: string,
  cell: Locator,
): Promise<void> {
  const whole = (filter: string): Locator =>
    grid.getByRole("tooltip").getByText(filter, { exact: true });
  await expect(filterBox).not.toHaveAttribute("title");

  await filterBox.fill(short);
  await cell.click();
  await filterBox.hover();
  await waitPastTheHoverWait(grid);
  await expect(whole(short)).toBeHidden();

  await filterBox.fill(long);
  await cell.click();
  await filterBox.hover();
  await expect(whole(long)).toBeHidden();
  // A resize of the tab stops the wait, as for each bar card: a new window can
  // still be laid out. The pointer then comes onto the box again.
  await expect(async () => {
    await cell.hover();
    await filterBox.hover();
    await expect(whole(long)).toBeVisible({ timeout: HOVER_WAIT + 1500 });
  }).toPass();
  // Esc closes the card, as it closes the copy card.
  await filterBox.page().keyboard.press("Escape");
  await expect(whole(long)).toBeHidden();
  await expect(async () => {
    await cell.hover();
    await filterBox.hover();
    await expect(whole(long)).toBeVisible({ timeout: HOVER_WAIT + 1500 });
  }).toPass();
  await cell.hover();
  await expect(whole(long)).toBeHidden();

  await filterBox.click();
  await cell.hover();
  await waitPastTheHoverWait(grid);
  await filterBox.hover();
  await waitPastTheHoverWait(grid);
  await expect(whole(long)).toBeHidden();
}

/**
 * Where the bar's buttons are, how tall the bar is, and where the grid's top
 * is, in pixels: what must not move while the filter box grows.
 */
function stillParts(grid: FrameLocator): Promise<number[][]> {
  return grid.locator("body").evaluate((body) => {
    const bar = body.querySelector(".bar")!;
    const header = body.querySelector('[role="columnheader"]')!;
    const buttons = Array.from(bar.querySelectorAll("button")).filter(
      (part) => part.getClientRects().length > 0,
    );
    return [
      [bar.getBoundingClientRect().height, header.getBoundingClientRect().top],
      ...buttons.map((part) => {
        const at = part.getBoundingClientRect();
        return [at.left, at.top, at.width, at.height];
      }),
    ];
  });
}

/**
 * What the filter box shows of its text. `height` is the box's height, in
 * pixels. `over` is how many pixels of the text are out of view, above or
 * below. `wider` says whether the text is wider than the box.
 */
function boxView(filterBox: Locator): Promise<{ height: number; over: number; wider: boolean }> {
  return filterBox.evaluate((box: HTMLTextAreaElement) => {
    const at = box.getBoundingClientRect();
    return {
      height: at.height,
      over: box.scrollHeight - box.clientHeight,
      wider: box.scrollWidth > box.clientWidth + 1,
    };
  });
}

/**
 * See the filter box in the tab's bar, in the bar's one order (ADR-0092): on
 * the bar's line, after the page switch and a comparison's arrows, with a
 * viewer's count after it, and before the tools. No row is between the bar and
 * the path row. `width` is the box's width at rest, where the test knows it:
 * 180px empty, 280px with a filter on. The viewer and the comparison draw the
 * box by the one filter bar.
 */
export async function expectInTheBar(grid: FrameLocator, width?: number): Promise<void> {
  const placed = await grid.locator("body").evaluate((body) => {
    const at = (selector: string): DOMRect => body.querySelector(selector)!.getBoundingClientRect();
    const shown = (selector: string): DOMRect[] =>
      Array.from(body.querySelectorAll(selector))
        .filter((part) => part.getClientRects().length > 0)
        .map((part) => part.getBoundingClientRect());
    const [bar, box] = [at(".bar"), at(".filterfield")];
    return {
      onTheLine: box.top >= bar.top && box.bottom <= bar.bottom,
      afterSeen: shown(".bar > .pageswitch, .bar .stepper").every(
        (seen) => seen.right <= box.left,
      ),
      // A comparison's count out of the bar is 1px wide, read and not seen (`room.ts`).
      countAfter: shown(".filtercount").every(
        (count) => count.width <= 1 || count.left >= box.right,
      ),
      beforeTools: box.right <= at(".barcontrols").left,
      // An output viewer may show no path row (`frameHeight`).
      overPaths: shown(".paths").map((row) => Math.round(row.top - bar.bottom))[0] ?? 0,
      width: Math.round(box.width),
    };
  });
  expect(placed).toEqual({
    onTheLine: true,
    afterSeen: true,
    countAfter: true,
    beforeTools: true,
    overPaths: 0,
    width: width ?? placed.width,
  });
}

/**
 * See the filter box in the bar at rest, with the focus, and with a filter on
 * (ADR-0092). At rest the empty box is 180px, says *Filter rows*, as the file's example where it has a number column, and no key
 * (ADR-0093), and shows no `?` and no copy icon. With the focus, it says
 * `focused`, and the `?` (and a viewer's copy icon, by its left) shows inside
 * it, whose card names the key that puts the focus in the box; Tab goes from
 * the box to the copy icon where there is one, else to the `?`. With `filter`
 * on, it is 280px, blue, and the filter stays in it. The viewer and the
 * comparison draw the box by the one filter bar.
 */
export async function expectBoxInTheBar(
  grid: FrameLocator,
  filterBox: Locator,
  focused: string,
  filter: string,
  copies: boolean,
  resting = "Filter rows",
): Promise<void> {
  const help = grid.getByRole("button", { name: "Filter syntax" });
  const copy = grid.getByRole("button", { name: /as Python$/ });
  await expectInTheBar(grid, 180);
  await expect(filterBox).toHaveAttribute("placeholder", resting);
  await expect(drawnBox(filterBox).locator("svg").first()).toBeVisible();
  await expect(drawnBox(filterBox)).not.toContainText(/Ctrl\+F|⌘F/);
  await expect(help).toBeHidden();
  await expect(copy).toBeHidden();
  const rest = await looks(drawnBox(filterBox));

  await filterBox.focus();
  await expect(filterBox).toHaveAttribute("placeholder", focused);
  await expectAtRightEdge(help, filterBox);
  await help.hover();
  await expect(grid.locator("#filterhelp")).toContainText(/Keys: (Ctrl\+F|⌘F)\./);
  await filterBox.hover();
  await expect(grid.locator("#filterhelp")).toBeHidden();
  if (copies) {
    await expect(copy).toBeVisible();
    const [at, by] = [(await copy.boundingBox())!, (await help.boundingBox())!];
    expect(at.x + at.width).toBeLessThanOrEqual(by.x);
    expect(at.x).toBeGreaterThan((await drawnBox(filterBox).boundingBox())!.x);
  } else {
    await expect(copy).toHaveCount(0);
  }
  await filterBox.press("Tab");
  // The focus is still in the box's group, so the icons stay.
  await expect(copies ? copy : help).toBeFocused();
  await expect(help).toBeVisible();
  await filterBox.focus();

  await filterBox.fill(filter);
  await filterBox.press("Enter");
  await filterBox.blur();
  await expect(help).toBeHidden();
  await expectInTheBar(grid, 280);
  await expect(filterBox).toHaveValue(filter);
  const on = await looks(drawnBox(filterBox));
  expect(on.border).not.toBe(rest.border);
  expect(on.fill).not.toBe(rest.fill);
}

/** What `part` wears: its border's and its fill's colour. */
function looks(part: Locator): Promise<{ border: string; fill: string }> {
  return part.evaluate((at) => {
    const style = getComputedStyle(at);
    return { border: style.borderTopColor, fill: style.backgroundColor };
  });
}

/**
 * See the `[` list open under the filter box in the bar, over the rows
 * (ADR-0092). The viewer and the comparison draw it by the one filter bar.
 */
export async function expectListUnderBox(grid: FrameLocator, filterBox: Locator): Promise<void> {
  const list = grid.getByRole("listbox", { name: "Columns" });
  await expect(list).toBeVisible();
  const [at, box] = [(await list.boundingBox())!, (await drawnBox(filterBox).boundingBox())!];
  expect(at.y).toBeGreaterThanOrEqual(box.y + box.height);
  // At the text's left.
  expect(Math.abs(at.x - (await filterBox.boundingBox())!.x)).toBeLessThan(2);
}

/**
 * See the path row 24px tall with 12px text, and each path, field and button
 * in it inside the row (`.pathbox`). Each pane's row starts as far from its
 * pane's edge as the bar's first control starts from the tab's
 * (`--chrome-inset`), so the first path row starts on the page switch's line:
 * a side that can be pointed elsewhere at its browse button's glyph, which is
 * before its field, and a read-only side at its path's text. The viewer and the
 * comparison draw the path row by one code.
 */
export async function expectPathRow(grid: FrameLocator): Promise<void> {
  const starts: number[] = [];
  for (const box of await grid.locator(".paths .pathbox").all()) {
    starts.push(await box.evaluate(pathTextStart));
  }
  const boxes = await grid.locator(".paths .pathbox").evaluateAll((all) =>
    all.map((box) => {
      const at = box.getBoundingClientRect();
      const parts = Array.from(box.querySelectorAll("input, button, .pathtext")).filter(
        (part) => part.getClientRects().length > 0,
      );
      return {
        height: Math.round(at.height),
        text: getComputedStyle(box).fontSize,
        outside: parts.filter((part) => {
          const it = part.getBoundingClientRect();
          return it.top < at.top - 0.5 || it.bottom > at.bottom + 0.5;
        }).length,
        left: at.left,
      };
    }),
  );
  const insets = boxes.map((box, at) => Math.round(starts[at]! - box.left));
  const inset = await grid
    .locator(".bar")
    .evaluate((bar) => Math.round(parseFloat(getComputedStyle(bar).paddingLeft)));
  expect(boxes.length).toBeGreaterThan(0);
  boxes.forEach(({ left, ...box }, at) => {
    expect({ ...box, inset: Math.round(starts[at]! - left) }).toEqual({
      height: 24,
      text: "12px",
      outside: 0,
      inset,
    });
  });
}

/**
 * Where the path text of a `.pathbox` starts: its browse button's glyph, which
 * is before the field, or else the text of the read-only path (after its border
 * and padding). It runs in the tab, so it uses nothing from outside it.
 */
function pathTextStart(box: HTMLElement): number {
  const glyph = box.querySelector(".pathbrowse .icon");
  if (glyph) return glyph.getBoundingClientRect().left;
  const path = box.querySelector<HTMLElement>(".pathtext, .pathfield")!;
  const style = getComputedStyle(path);
  return (
    path.getBoundingClientRect().left +
    parseFloat(style.borderLeftWidth) +
    parseFloat(style.paddingLeft)
  );
}

/**
 * The path box above the stats part `scrolled`: the one that holds the part's
 * middle. It runs in the tab, so it uses nothing from outside it.
 */
function pathBoxOf(scrolled: HTMLElement): HTMLElement {
  const inside = scrolled.getBoundingClientRect();
  const middle = inside.left + scrolled.clientLeft + scrolled.clientWidth / 2;
  return [...document.querySelectorAll<HTMLElement>(".paths .pathbox")].find((each) => {
    const at = each.getBoundingClientRect();
    return at.left <= middle && at.right > middle;
  })!;
}

/**
 * See a mark that the tab says: shown, with a tooltip, and with `cursor` under
 * the pointer, never the help cursor. A mark that a user cannot press keeps
 * the normal pointer (`auto`). The viewer and the comparison check their marks
 * with this one function (parity).
 */
export async function expectMark(what: string, mark: Locator, cursor = "auto"): Promise<void> {
  await expect(mark, what).toBeVisible();
  await expect(mark, what).toHaveCSS("cursor", cursor);
  await expect(mark, what).toHaveAttribute("title", /\S/);
}

/**
 * See every label in the bar at 13px: each shown part with its own text, and
 * each field. The bar has one label size, so it does not read as two toolbars
 * put together (ADR-0094). The viewer and the comparison draw the bar by the
 * same rules.
 */
export async function expectBarLabels(grid: FrameLocator): Promise<void> {
  const labels = await grid.locator(".bar").evaluate((bar) =>
    Array.from(bar.querySelectorAll<HTMLElement>("*"))
      .filter(
        (part) =>
          part.getClientRects().length > 0 &&
          part.offsetWidth > 1 &&
          (part.matches("input, textarea") ||
            Array.from(part.childNodes).some(
              (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
            )),
      )
      .map((part) => ({
        label: part.textContent!.trim() || part.className,
        size: getComputedStyle(part).fontSize,
      })),
  );
  expect(labels.length).toBeGreaterThan(0);
  expect(labels.filter((label) => label.size !== "13px")).toEqual([]);
}

/**
 * Put `long`, a filter of more than six lines in the box, into the filter box a
 * word at a time, and see the box show all of its text while it has the focus.
 * The viewer and the comparison draw it by the one filter bar.
 *
 * - The box is in the bar (`expectInTheBar`).
 * - The box wraps the text onto as many lines as it needs, up to six, all of the
 *   text in view. Past six lines, it scrolls inside itself, the end in view.
 * - The bar's buttons, its height and the grid's top do not move.
 * - The × and the ? stay at the box's top right, right of all of the text.
 * - Left by a click on `cell`, by Esc and by the ×, the box is one line again,
 *   cut with `…`.
 */
export async function expectBoxShowsAllText(
  grid: FrameLocator,
  filterBox: Locator,
  long: string,
  cell: Locator,
): Promise<void> {
  await filterBox.click();
  await filterBox.fill("a");
  const one = await boxView(filterBox);
  // The first line, where the buttons are, on the page.
  const first = (await filterBox.boundingBox())!;
  const still = await stillParts(grid);
  await expectInTheBar(grid);

  // Each word put in, as typing puts it, and the box's height after it.
  const words = long.split(" ");
  const typed: { height: number; over: number }[] = [];
  for (let at = 0; at < words.length; at += 1) {
    await putText(filterBox, words.slice(0, at + 1).join(" "));
    typed.push(await boxView(filterBox));
  }
  const heights = [...new Set(typed.map(({ height }) => height))];
  expect(heights[0]).toBe(one.height);
  expect(heights).toHaveLength(6);
  const line = heights[1] - heights[0];
  heights.forEach((height, at) => expect(height).toBeCloseTo(one.height + at * line, 0));
  // All of the text in view up to six lines; past them, the box scrolls.
  for (const { height, over } of typed.filter(({ height }) => height < heights[5])) {
    expect({ height, over: Math.max(over, 1) }).toEqual({ height, over: 1 });
  }
  expect(typed.at(-1)!.over).toBeGreaterThan(line);

  await filterBox.press("End");
  await filterBox.pressSequentially(" z");

  await expect(filterBox).toHaveValue(`${long} z`);
  const grown = await boxView(filterBox);
  expect(grown.height).toBe(heights[5]);
  expect(grown.wider).toBe(false);
  // The end, where the caret is, in view.
  // The browser scrolls the caret's line into view, not the padding under it.
  const ended = await filterBox.evaluate(
    (box: HTMLTextAreaElement) =>
      box.scrollTop + box.clientHeight >=
      box.scrollHeight - parseFloat(getComputedStyle(box).paddingBottom) - 1,
  );
  expect(ended).toBe(true);
  expect(await stillParts(grid)).toEqual(still);
  const help = grid.getByRole("button", { name: "Filter syntax" });
  const clear = grid.getByRole("button", { name: "Clear filter" });
  const text = (await filterBox.boundingBox())!;
  for (const button of [help, clear]) {
    const at = (await button.boundingBox())!;
    expect(at.x).toBeGreaterThanOrEqual(text.x + text.width);
    expect(at.y + at.height / 2).toBeCloseTo(first.y + first.height / 2, 0);
  }

  // Left by a click, the box is one line, cut with `…`.
  await cell.click();
  await expect(filterBox).not.toBeFocused();
  expect((await boxView(filterBox)).height).toBe(one.height);
  expect(await cutWithEllipsis(filterBox, `${long} z`)).toBe(true);
  // By Esc.
  await filterBox.click();
  await expect.poll(async () => (await boxView(filterBox)).height).toBe(heights[5]);
  await filterBox.press("Escape");
  await expect(filterBox).not.toBeFocused();
  expect((await boxView(filterBox)).height).toBe(one.height);
  // By the ×, which empties it.
  await filterBox.click();
  await expect.poll(async () => (await boxView(filterBox)).height).toBe(heights[5]);
  await clear.click();
  await expect(filterBox).toHaveValue("");
  expect((await boxView(filterBox)).height).toBe(one.height);
}

/**
 * Run `filter`, which the box holds whole on one line, leave the box by a click
 * on `cell`, then click after the text: the caret is at the end, and what is
 * typed goes there. The viewer and the comparison draw the box by the one
 * filter bar.
 */
export async function expectClickAfterTextToTheEnd(
  filterBox: Locator,
  filter: string,
  cell: Locator,
): Promise<void> {
  await filterBox.fill(filter);
  await filterBox.press("Enter");
  await cell.click();
  await expect(filterBox).not.toBeFocused();
  // How far in from the box's left edge the text ends, as the box draws it
  // without the focus, and how wide and tall the box is.
  const { ends, width, height } = await drawnBox(filterBox).evaluate((drawn, text) => {
    const box = drawn.querySelector("textarea")!.getBoundingClientRect();
    const line = Array.from(drawn.children).find(
      (part) => part.textContent === text && part.checkVisibility(),
    )!;
    const range = document.createRange();
    range.selectNodeContents(line);
    return {
      ends: range.getBoundingClientRect().right - box.left,
      width: box.width,
      height: box.height,
    };
  }, filter);
  expect(ends).toBeLessThan(width - 20);

  await filterBox.click({ position: { x: (ends + width) / 2, y: height / 2 } });
  await filterBox.pressSequentially(" z");

  await expect(filterBox).toHaveValue(`${filter} z`);
}

/**
 * Run `long`, a filter of more than one line in the box, then `short`, and
 * recall `long` with ↑: the box shows it whole, the caret at its end. The
 * viewer and the comparison draw the box by the one filter bar.
 */
export async function expectRecalledWhole(
  filterBox: Locator,
  long: string,
  short: string,
): Promise<void> {
  await filterBox.click();
  for (const filter of [long, short]) {
    await filterBox.fill(filter);
    await filterBox.press("Enter");
  }
  const one = await boxView(filterBox);

  await filterBox.press("ArrowUp");

  await expect(filterBox).toHaveValue(long);
  const shown = await boxView(filterBox);
  expect(shown.height).toBeGreaterThan(one.height);
  expect(shown.over).toBeLessThanOrEqual(1);
  expect(shown.wider).toBe(false);
  expect(await selectionOf(filterBox)).toEqual([long.length, long.length]);
}

/** How far `part`'s top is below the filter box's bottom, in pixels: less than 0 where the box covers it. */
async function belowBox(part: Locator, filterBox: Locator): Promise<number> {
  const [at, box] = [(await part.boundingBox())!, (await filterBox.boundingBox())!];
  return at.y - (box.y + box.height);
}

/** The colours the drawn filter box says an error in. */
function invalidLook(filterBox: Locator): Promise<string[]> {
  return drawnBox(filterBox).evaluate((drawn) => {
    const style = getComputedStyle(drawn);
    return [style.borderColor, style.outlineColor];
  });
}

/**
 * With `long`, a filter of a few lines, in the filter box, see that what opens
 * under the box opens under its bottom: the box never covers it. The viewer and
 * the comparison draw them by the one filter bar.
 *
 * - The `[` list opens under the bottom of the grown box, and moves down with
 *   it when the box grows while the list is open.
 * - The `?` card opens under the bottom of the grown box.
 * - The note that says what is wrong is under the bottom of the grown box, the
 *   caret goes to the error, and the box looks invalid as a one-line box does.
 */
export async function expectUnderGrownBox(
  grid: FrameLocator,
  filterBox: Locator,
  long: string,
): Promise<void> {
  // How a wrong filter on one line looks.
  await filterBox.click();
  await filterBox.fill("a or b) and c");
  await filterBox.press("Enter");
  await expect(filterBox).toHaveAttribute("aria-invalid", "true");
  const one = (await filterBox.boundingBox())!.height;
  const wrong = await invalidLook(filterBox);

  // The [ list.
  await filterBox.fill(`${long} or [`);
  const columns = grid.getByRole("listbox", { name: "Columns" });
  await expect(columns).toBeVisible();
  const grown = (await filterBox.boundingBox())!.height;
  expect(grown).toBeGreaterThan(one);
  expect(await belowBox(columns, filterBox)).toBeGreaterThanOrEqual(0);
  // More text put in before the [, as typing puts it: the box grows, and the list stays open.
  await putText(filterBox, `${long} ${long} or [`);
  await expect.poll(async () => (await filterBox.boundingBox())!.height).toBeGreaterThan(grown);
  await expect(columns).toBeVisible();
  expect(await belowBox(columns, filterBox)).toBeGreaterThanOrEqual(0);
  await filterBox.press("Escape");
  await expect(columns).toBeHidden();

  // The ? card.
  await filterBox.fill(long);
  await expect(filterBox).toBeFocused();
  expect((await filterBox.boundingBox())!.height).toBeGreaterThan(one);
  await grid.getByRole("button", { name: "Filter syntax" }).hover();
  const card = grid.locator("#filterhelp");
  await expect(card).toBeVisible();
  expect(await belowBox(card, filterBox)).toBeGreaterThanOrEqual(0);
  await filterBox.hover();
  await expect(card).toBeHidden();

  // The note, for a ) that closes nothing after the first `long`.
  await filterBox.fill(`${long} ) ${long}`);
  await filterBox.press("Enter");
  const note = grid.getByText("This ) closes nothing.");
  await expect(note).toBeVisible();
  expect((await filterBox.boundingBox())!.height).toBeGreaterThan(one);
  // The note's border is on the box's bottom edge.
  expect(await belowBox(note, filterBox)).toBeGreaterThanOrEqual(-1);
  expect(await selectionOf(filterBox)).toEqual([long.length + 1, long.length + 1]);
  await expect(filterBox).toHaveAttribute("aria-invalid", "true");
  expect(await invalidLook(filterBox)).toEqual(wrong);
}

/**
 * Run `older`, `long` and `short` in that order, `older` and `short` one line
 * and `long` three lines or more while the box has the focus, then step back
 * through them with ↑ and ↓. The viewer and the comparison draw the box by the
 * one filter bar.
 *
 * - A one-line filter steps with ↑ and ↓ as before.
 * - In `long`, ↑ and ↓ move the caret a line up or down and recall nothing,
 *   until the caret is on the first line (↑ recalls `older`) or on the last
 *   line (↓ recalls `short`).
 * - While the `[` list is open, ↑ and ↓ move in the list, on any line.
 */
export async function expectArrowsMoveBetweenLines(
  grid: FrameLocator,
  filterBox: Locator,
  older: string,
  long: string,
  short: string,
): Promise<void> {
  // The keys alone: no click, which a hover card of VS Code's can be over.
  await filterBox.focus();
  for (const filter of [older, long, short]) {
    await filterBox.fill(filter);
    await filterBox.press("Enter");
  }
  const caret = (): Promise<number> =>
    filterBox.evaluate((box: HTMLTextAreaElement) => box.selectionStart);
  // How tall a line is, from the one-line box, and how many lines `long` takes.
  const line = await textHeight(filterBox);

  // From the one-line `short`, ↑ recalls `long`, the caret at its end, on its last line.
  await filterBox.press("ArrowUp");
  await expect(filterBox).toHaveValue(long);
  const lines = Math.round((await textHeight(filterBox)) / line);
  expect(lines).toBeGreaterThanOrEqual(3);
  expect(await caret()).toBe(long.length);

  // Up a line at a time, to the first line, and nothing recalled.
  let at = long.length;
  for (let step = 1; step < lines; step += 1) {
    await filterBox.press("ArrowUp");
    await expect(filterBox).toHaveValue(long);
    const up = await caret();
    expect(up).toBeLessThan(at);
    at = up;
  }
  // On the first line, ↑ recalls the older filter.
  await filterBox.press("ArrowUp");
  await expect(filterBox).toHaveValue(older);
  // From the one-line `older`, ↓ recalls `long`, the caret at its end.
  await filterBox.press("ArrowDown");
  await expect(filterBox).toHaveValue(long);
  expect(await caret()).toBe(long.length);

  // From the start, down a line at a time, to the last line, and nothing recalled.
  await filterBox.evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(0, 0));
  at = 0;
  for (let step = 1; step < lines; step += 1) {
    await filterBox.press("ArrowDown");
    await expect(filterBox).toHaveValue(long);
    const down = await caret();
    expect(down).toBeGreaterThan(at);
    at = down;
  }
  // On the last line, ↓ recalls the newer filter.
  await filterBox.press("ArrowDown");
  await expect(filterBox).toHaveValue(short);

  // The `[` list, opened at the end of `long`, takes ↑ and ↓ for itself.
  await filterBox.press("ArrowUp");
  await expect(filterBox).toHaveValue(long);
  await filterBox.press("End");
  await filterBox.pressSequentially(" [");
  const columns = grid.getByRole("listbox", { name: "Columns" });
  const lit = columns.locator('[aria-selected="true"]');
  await expect(columns).toBeVisible();
  const first = await lit.getAttribute("aria-label");
  await filterBox.press("ArrowUp");
  await expect(lit).not.toHaveAttribute("aria-label", first!);
  await filterBox.press("ArrowDown");
  await expect(lit).toHaveAttribute("aria-label", first!);
  await expect(filterBox).toHaveValue(`${long} [`);
  await filterBox.press("Escape");
  await expect(columns).toBeHidden();
}

/**
 * See that *Refresh* is its glyph alone, at the bar's step now, with *Refresh*
 * as its name and its hover card's heading, and no browser tooltip (ADR-0062). With `tag`, a file has moved: the
 * tag says `tag` in words and is joined to the glyph as one pill, the tag's
 * right edge on the glyph's left edge, the two the same height. The viewer and
 * the comparison draw it the same way.
 */
export async function expectRefreshGlyph(grid: FrameLocator, tag?: string): Promise<void> {
  const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
  await expect(refresh).toBeVisible();
  await expect(refresh).toHaveText("", { useInnerText: true });
  await expect(refresh).not.toHaveAttribute("title");
  await expect(refresh).toHaveAttribute("aria-describedby", "barcard");
  await expect(refresh.locator(".baricon")).toBeVisible();
  if (tag === undefined) {
    return;
  }
  const said = grid.locator(".bar .readingtag");
  await expect(said).toHaveText(tag, { useInnerText: true });
  const [left, right] = [(await said.boundingBox())!, (await refresh.boundingBox())!];
  expect(Math.abs(left.x + left.width - right.x)).toBeLessThan(1);
  expect(left.y).toBeCloseTo(right.y, 0);
  expect(left.height).toBeCloseTo(right.height, 0);
}

/** A window wide enough for every label and word in a tab's bar. */
export const ROOMY_BAR = 1600;

/**
 * The image an editor tab draws as its icon: the first `background-image` url on
 * the tab or under it, its own or its `::before`'s, whose url names the file.
 * VS Code shows a custom editor's tab before the extension resolves it and sets
 * the icon, so ask for the mark with `expect.poll`, not once.
 */
export function tabIconOf(tab: Locator): Promise<string> {
  return tab.evaluate((root) => {
    for (const each of [root, ...Array.from(root.querySelectorAll("*"))]) {
      for (const image of [
        getComputedStyle(each).backgroundImage,
        getComputedStyle(each, "::before").backgroundImage,
      ]) {
        if (image.includes("url(")) {
          return image;
        }
      }
    }
    return "none";
  });
}

/**
 * The [[engine memory]] item in VS Code's status bar (ADR-0098), found by its
 * accessible name, only in the right-side group: on the left, it is not found.
 */
export function engineMemoryItem(window: Page): Locator {
  return window
    .locator("#workbench\\.parts\\.statusbar .right-items")
    .getByRole("button", { name: /^Captain Grid engine memory / });
}

/** What the engine memory item says after its icon: whole MB, or GB with one decimal. */
export const ENGINE_MEMORY = /(^|\s)(\d{1,3} MB|\d+\.\d GB)$/;

/** `value`, the bar's `data-stage`, as a step of the bar (`room.ts`); a test fails on anything else. */
export function barStep(value: string | undefined): BarStep {
  const step = BAR_STEPS.find((known) => known === value);
  if (step === undefined) {
    throw new Error(`not a step of the bar: ${value}`);
  }
  return step;
}

/**
 * The space the bar keeps between its parts, in pixels, as its style says it:
 * the same in the viewer and in a comparison (ADR-0062).
 */
export function barPartsGap(grid: FrameLocator): Promise<number> {
  return grid.locator(".bar").evaluate((bar) => parseFloat(getComputedStyle(bar).columnGap));
}

/** The bar's step (`room.ts`, `BAR_STEPS`): from `full` to `icons`. */
export function barStageOf(grid: FrameLocator): Promise<string | null> {
  return grid.locator(".bar").getAttribute("data-stage");
}

/**
 * What each group of the bar says now, read in one go, as the tab may lay the
 * bar out again a moment after the window: its step, and the words of the
 * page switch, the arrows, *Go to column* and the columns button. A
 * group the bar does not hold says `undefined`.
 */
export type BarSays = {
  stage: BarStep;
  pages: string | undefined;
  arrows: string | undefined;
  goTo: string | undefined;
  columns: string | undefined;
};

/** What each group of the bar says now (`BarSays`). */
export async function barSays(grid: FrameLocator): Promise<BarSays> {
  const says = await grid.locator(".bar").evaluate((bar) => {
    const said = (selector: string): string | undefined => {
      const part = bar.querySelector<HTMLElement>(selector);
      return part === null ? undefined : part.innerText.trim();
    };
    return {
      stage: bar.dataset.stage,
      pages: said('[role="tablist"]'),
      arrows: said(".stepper"),
      goTo: said(".lensbutton.goto"),
      columns: said(".lensbutton.columns"),
    };
  });
  return { ...says, stage: barStep(says.stage) };
}

/**
 * The step from which each group's words are gone (`room.ts`): the bar drops
 * them one group at a time, the page switch's first. The arrows have no words
 * at any step (ADR-0094).
 */
const WORDS_GO_AT: Record<"pages" | "goTo" | "columns", BarStep> = {
  pages: "pages",
  goTo: "goto",
  columns: "columns",
};

/**
 * What the columns button says: its whole `label` while it has room, its
 * `short` label (`3 quiet`, `1 hidden`) at the `columns` step, and its `count`
 * at the `icons` step.
 */
export type ColumnsWords = { label: string; short: string; count: string };

/**
 * Check that the bar shows each group's words before that group's step, and
 * not from it on: the page switch's icons alone, *Go to column*'s glyph alone,
 * and the columns button's short label, then at `icons` its count. The arrows
 * are their glyphs alone at every step.
 */
export function expectBarWords(says: BarSays, columns: ColumnsWords | undefined, at: string): void {
  const shown = (group: keyof typeof WORDS_GO_AT): boolean =>
    !barReached(says.stage, WORDS_GO_AT[group]);
  const words: Record<keyof typeof WORDS_GO_AT, [string | undefined, string, string]> = {
    pages: [says.pages, "Rows\nColumns", ""],
    goTo: [says.goTo, "Go to column", ""],
    columns: [
      says.columns,
      columns?.label ?? "",
      (says.stage === "icons" ? columns?.count : columns?.short) ?? "",
    ],
  };
  for (const [group, [now, full, short]] of Object.entries(words)) {
    if (now !== undefined) {
      const expected = shown(group as keyof typeof WORDS_GO_AT) ? full : short;
      expect(now, `${group} at ${says.stage}, ${at}`).toBe(expected);
    }
  }
  if (says.arrows !== undefined) {
    expect(says.arrows, `arrows at ${says.stage}, ${at}`).toBe("");
  }
}

/**
 * Narrow the window from `from` 20 px at a time until the foot `foot` has no
 * room for Average, the first of its [[selection figures]] to give way, and
 * check what it keeps then: Count and Sum, the shape and the size (`footFit`).
 * The viewer and the comparison both use it (parity).
 */
export async function expectFootDropsAverageFirst(
  app: ElectronApplication,
  window: Page,
  foot: Locator,
  from: number,
): Promise<void> {
  const item = (fit: string): Locator => foot.locator(`[data-fit="${fit}"]`);
  await expect(item("Average")).toBeVisible();
  let width = from;
  while (await item("Average").isVisible()) {
    width -= 20;
    expect(width, "the foot drops Average").toBeGreaterThan(300);
    await resize(app, window, width);
  }
  for (const kept of ["shape", "size", "Count", "Sum"]) {
    await expect(item(kept), `${kept} at ${width}px`).toBeVisible();
  }
  await expect(foot.locator(".footsigma")).toBeHidden();
}

/** A workbook of 12 sheets, the first with two columns and two rows, so a block has figures. */
export const MONTHS = [
  "January=id,name",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A function the page calls in each painted frame, which `stop` ends (`everyFrame`). */
type EveryFrame = (read: () => void) => { stop: () => void };

/**
 * Put `everyFrame` in the page of `foot`: it calls `read` in each painted
 * frame (`requestAnimationFrame`) from now on, until `stop`. So a test sees a
 * jump that is gone by its next look at the page. `watchBox` and
 * `watchFigures` both record with it.
 */
async function withEveryFrame(foot: Locator): Promise<void> {
  await foot.evaluate(() => {
    const everyFrame: EveryFrame = (read) => {
      let watching = true;
      const frame = (): void => {
        read();
        if (watching) {
          requestAnimationFrame(frame);
        }
      };
      requestAnimationFrame(frame);
      return {
        stop: () => {
          watching = false;
        },
      };
    };
    Object.assign(window, { everyFrame });
  });
}

/** A box's left and right edge, as `watchBox` records it. */
type Edges = { left: number; right: number };

/**
 * The box of the shape in the foot `foot` (`.footsize`), recorded in each
 * painted frame from now on (`watchBox`). The viewer and the comparison both
 * use it (parity).
 */
export function watchShape(foot: Locator): Promise<{ stop: () => Promise<Edges[]> }> {
  return watchBox(foot, ".footsize");
}

/**
 * The box of the strip of [[sheet tabs]] in the foot `foot` (`.sheetstrip`),
 * recorded in each painted frame from now on (`watchBox`). The viewer and the
 * comparison both use it (parity).
 */
export function watchStrip(foot: Locator): Promise<{ stop: () => Promise<Edges[]> }> {
  return watchBox(foot, ".sheetstrip");
}

/**
 * The box of `selector` in the foot `foot`, recorded in each painted frame
 * from now on (`everyFrame`). `stop` ends the recording and gives one box for
 * each frame.
 */
async function watchBox(
  foot: Locator,
  selector: string,
): Promise<{ stop: () => Promise<Edges[]> }> {
  const key = `watched ${selector}`;
  await withEveryFrame(foot);
  await foot.evaluate(
    (box, [selector, key]) => {
      const boxes: Edges[] = [];
      const { everyFrame } = window as unknown as { everyFrame: EveryFrame };
      const { stop } = everyFrame(() => {
        const watched = box.querySelector(selector);
        if (watched) {
          const { left, right } = watched.getBoundingClientRect();
          boxes.push({ left, right });
        }
      });
      Object.assign(box, { [key]: { boxes, stop } });
    },
    [selector, key] as const,
  );
  type Watch = { boxes: Edges[]; stop: () => void };
  return {
    stop: () =>
      foot.evaluate((box, key) => {
        const held = (box as unknown as Record<string, Watch>)[key]!;
        held.stop();
        return held.boxes;
      }, key),
  };
}

/**
 * The arrows of a strip of [[sheet tabs]] scroll it to its last tab and back,
 * and each tab shows on the way.
 */
export async function expectEachSheetReached(
  tabs: Locator,
  before: Locator,
  after: Locator,
): Promise<void> {
  const names = await tabs.getByRole("tab", { includeHidden: true }).allTextContents();
  const seen = new Set<string>();
  const look = async (): Promise<void> => {
    for (const tab of await tabs.getByRole("tab").all()) {
      if (await tab.isVisible()) {
        seen.add((await tab.textContent()) ?? "");
      }
    }
  };
  await expect(after).toBeEnabled();
  await look();
  while (await after.isEnabled()) {
    await after.click();
    await look();
  }
  expect([...seen].sort(), "each sheet reached").toEqual([...names].sort());
  while (await before.isEnabled()) {
    await before.click();
  }
  await expect(tabs.getByRole("tab").first()).toBeVisible();
}

/**
 * Narrow the window from `from` 40 px at a time, with figures in the foot
 * `foot`: at each width the strip shows a tab and both its arrows, and the
 * foot drops its items in order, the size, then Count, then the shape
 * (`footFit`), until `Σ` stands for the figures or the window is at its least
 * width, 400 px. By then the size has gone. The viewer and the comparison both
 * use it (parity).
 */
export async function expectNarrowFootKeepsOneTab(
  app: ElectronApplication,
  window: Page,
  foot: Locator,
  from: number,
): Promise<void> {
  const shows = (fit: string): Promise<boolean> =>
    foot.locator(`[data-fit="${fit}"]`).isVisible();
  for (let width = from; width >= 400; width -= 40) {
    await resize(app, window, width);
    const at = `at ${width}px`;
    await expect(foot.locator(".sheettab:visible").first(), at).toBeVisible();
    await expect(foot.locator(".sheetarrow:visible"), at).toHaveCount(2);
    const size = await shows("size");
    const count = await shows("Count");
    const shape = await shows("shape");
    expect(!size || count, `Count stays while the size shows, ${at}`).toBe(true);
    expect(!count || shape, `the shape stays while Count shows, ${at}`).toBe(true);
    if (!shape) {
      await expect(foot.locator(".footsigma"), at).toBeVisible();
      return;
    }
  }
  expect(await shows("size"), "the size at 400px").toBe(false);
}

/**
 * The shape of the foot `foot` is at its right end, and the figures, where
 * they show, are directly to its left (ADR-0107). The viewer and the
 * comparison both use it (parity).
 */
export async function expectShapeAtRightEnd(foot: Locator): Promise<void> {
  const box = (await foot.boundingBox())!;
  const shape = (await foot.locator(".footsize").boundingBox())!;
  expect(box.x + box.width - (shape.x + shape.width), "room after the shape").toBeLessThan(2);
  const figures = foot.locator(".footfigures");
  if (await figures.isVisible()) {
    const shown = (await figures.boundingBox())!;
    const between = Math.abs(shape.x - (shown.x + shown.width));
    expect(between, "room between the figures and the shape").toBeLessThan(1);
  }
}

/** Each frame `watchShape` recorded had the shape at the same place: a selection did not move it. */
export function expectShapeStill(boxes: readonly Edges[]): void {
  expectStill(boxes, "the shape's box");
}

/**
 * Each frame `watchStrip` recorded had the strip of [[sheet tabs]] at the same
 * place and width: a selection did not move it or make it narrower.
 */
export function expectStripStill(boxes: readonly Edges[]): void {
  expectStill(boxes, "the sheet strip's box");
}

/** Each of `boxes`, one for each frame, is the same as the first. */
function expectStill(boxes: readonly Edges[], named: string): void {
  expect(boxes.length, "frames recorded").toBeGreaterThan(1);
  for (const [at, each] of boxes.entries()) {
    expect(each, `${named} in frame ${at}`).toEqual(boxes[0]);
  }
}

/**
 * The foot `foot` shows `shown` of its [[selection figures]]: the text of the
 * figures it shows, and "" where it shows none. The foot keeps
 * a figure that goes, hidden, so the text is not read from the whole box.
 * The viewer and the comparison both use it (parity).
 */
export async function expectFigures(foot: Locator, shown: string): Promise<void> {
  await expect
    .poll(() =>
      foot.evaluate((box) => {
        const figures = box.querySelector<HTMLElement>(".footfigures");
        if (!figures || figures.getClientRects().length === 0) {
          return "";
        }
        return Array.from(figures.children)
          .filter((part) => part.getClientRects().length > 0)
          .map((part) => part.textContent)
          .join("");
      }),
    )
    .toBe(shown);
}

/** What `watchFigures` saw in a foot, and in the live region that says the figures. */
export type FiguresWatched = {
  /** Whether the foot has the same figure elements as when the watch began. */
  same: boolean;
  /** The figure whose number was written, once for each write. */
  written: string[];
  /** The figure elements added to or removed from the foot. */
  rebuilt: string[];
  /** How many changes the foot had. */
  changes: number;
  /** The item (`data-fit`) whose `hidden` was set or taken off, once for each. */
  flipped: string[];
  /** The items of the foot shown in each painted frame. */
  frames: string[][];
  /** The box, text and colour of each item of the foot, in each painted frame. */
  boxes: FootFrame[];
  /** Each text the live region took. */
  said: string[];
};

/** An item of the foot as `watchFigures` saw it in one frame. */
type FootSeen = Edges & { text: string; color: string };

/**
 * The items of the foot shown in one painted frame, by name (`data-fit`, and
 * `strip` for the strip of [[sheet tabs]]), and when the frame was, in ms
 * after the watch began.
 */
export type FootFrame = { at: number; items: Record<string, FootSeen> };

/**
 * Watch the foot `foot` from now on: its figure elements (the buttons, their
 * words and numbers, and `Σ`), each change to it (`MutationObserver`), the
 * items shown in each painted frame (`requestAnimationFrame`), with the box,
 * text and colour of each (each figure, `Σ`, the shape, the size and the
 * strip of [[sheet tabs]]), and the live
 * region that says the figures. `stop` ends the watch. The viewer and the
 * comparison both use it (parity).
 */
export async function watchFigures(
  foot: Locator,
): Promise<{ stop: () => Promise<FiguresWatched> }> {
  await withEveryFrame(foot);
  await foot.evaluate((box) => {
    const kept = ".footfigures, .footfigure, .footsigma, .figurelabel, .figurevalue";
    const elements = Array.from(box.querySelectorAll(kept));
    const nameOf = (part: Element): string =>
      part.closest(".footfigure")?.querySelector(".figurelabel")?.textContent ?? part.className;
    const watched = {
      written: [] as string[],
      rebuilt: [] as string[],
      changes: 0,
      flipped: [] as string[],
      frames: [] as string[][],
      said: [] as string[],
    };
    const changed = new MutationObserver((records) => {
      for (const record of records) {
        watched.changes += 1;
        const target =
          record.target instanceof Element ? record.target : record.target.parentElement;
        if (target?.closest(".figurevalue")) {
          watched.written.push(nameOf(target));
        }
        if (record.attributeName === "hidden" && target instanceof HTMLElement) {
          watched.flipped.push(
            target.closest(".footfigure") ? nameOf(target) : (target.dataset.fit ?? target.className),
          );
        }
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node instanceof Element && (node.matches(kept) || node.querySelector(kept))) {
            watched.rebuilt.push(node.className);
          }
        }
      }
    });
    changed.observe(box, { subtree: true, childList: true, characterData: true, attributes: true });
    const region = document.querySelector('[data-testid="figures-said"]')!;
    const heard = new MutationObserver(() => watched.said.push(region.textContent ?? ""));
    heard.observe(region, { subtree: true, childList: true, characterData: true });
    const { everyFrame } = window as unknown as { everyFrame: EveryFrame };
    const began = performance.now();
    const boxes: FootFrame[] = [];
    const frames = everyFrame(() => {
      const shown = Array.from(box.querySelectorAll<HTMLElement>("[data-fit], .sheetstrip")).filter(
        (part) => part.getClientRects().length > 0,
      );
      watched.frames.push(shown.flatMap((part) => (part.dataset.fit ? [part.dataset.fit] : [])));
      const items: Record<string, FootSeen> = {};
      for (const part of shown) {
        const { left, right } = part.getBoundingClientRect();
        // The number's own colour, where the item is a figure.
        const inked = part.querySelector(".figurevalue") ?? part;
        items[part.dataset.fit ?? "strip"] = {
          left,
          right,
          text: part.dataset.fit === "shape" ? "" : (part.textContent ?? ""),
          color: getComputedStyle(inked).color,
        };
      }
      boxes.push({ at: performance.now() - began, items });
    });
    Object.assign(box, {
      stopFigures: () => {
        frames.stop();
        changed.disconnect();
        heard.disconnect();
        const now = Array.from(box.querySelectorAll(kept));
        const same =
          now.length === elements.length && now.every((each, at) => each === elements[at]);
        return { same, ...watched, boxes };
      },
    });
  });
  return {
    stop: () =>
      foot.evaluate((box) =>
        (box as unknown as { stopFigures: () => FiguresWatched }).stopFigures(),
      ),
  };
}

/**
 * Each frame `watchFigures` recorded showed a figure, or `Σ` for them: from
 * one block to another, the foot never went empty. The viewer and the
 * comparison both use it (parity).
 */
export function expectFiguresInEveryFrame(frames: readonly string[][]): void {
  expect(frames.length, "frames recorded").toBeGreaterThan(1);
  const figures = ["Count", "Sum", "Average", "sigma"];
  for (const [at, items] of frames.entries()) {
    expect(
      items.some((item) => figures.includes(item)),
      `figures in frame ${at}: ${items}`,
    ).toBe(true);
  }
}

/**
 * Each frame `watchFigures` recorded of a foot that had no figures showed
 * Count, Sum and Average all together, or none of them: they come in one
 * step, never one at a time (ADR-0107). The viewer and the comparison both
 * use it (parity).
 */
export function expectFiguresComeTogether(frames: readonly string[][]): void {
  for (const [at, items] of frames.entries()) {
    const figures = items.filter((item) => item !== "shape" && item !== "size");
    expect([[], ["Count", "Sum", "Average"]], `figures in frame ${at}`).toContainEqual(figures);
  }
}

/**
 * In the frames `watchFigures` recorded between two selections, the foot did
 * not glitch (ADR-0107, "The foot does not move on a selection"):
 *
 * - no item came or went, except that an item in `leaves` went once, and did
 *   not come back;
 * - no item changed its box, except where a figure got a different count of
 *   characters: then that figure and the items to its left moved, and no item
 *   to its right;
 * - no colour changed, except that a figure went grey, `QUIET` ms or more after
 *   the watch began, and all the figures went back to their colour in one
 *   frame, when the new figures came.
 *
 * The viewer and the comparison both use it (parity).
 */
export function expectFootNeverGlitches(
  boxes: readonly FootFrame[],
  leaves: readonly string[] = [],
): void {
  expect(boxes.length, "frames recorded").toBeGreaterThan(1);
  const first = boxes[0]!.items;
  const moved = (from: FootSeen, to: FootSeen, edge: "left" | "right"): boolean =>
    Math.abs(from[edge] - to[edge]) > 0.5;
  for (let at = 1; at < boxes.length; at += 1) {
    const was = boxes[at - 1]!.items;
    const { items: now, at: when } = boxes[at]!;
    const frame = `frame ${at}, at ${Math.round(when)} ms`;
    for (const name of Object.keys(now)) {
      expect(name in first, `${name} came in ${frame}`).toBe(true);
    }
    for (const name of Object.keys(first)) {
      if (!leaves.includes(name)) {
        expect(name in now, `${name} went in ${frame}`).toBe(true);
      } else if (!(name in was)) {
        expect(name in now, `${name} came back in ${frame}`).toBe(false);
      }
    }
    const grew = Object.keys(now).filter(
      (name) => name in was && was[name]!.text.length !== now[name]!.text.length,
    );
    for (const name of Object.keys(now).filter((each) => each in was)) {
      const [from, to] = [was[name]!, now[name]!];
      const toRight = grew.some((other) => other !== name && was[other]!.left >= from.right - 0.5);
      expect(moved(from, to, "right") && !toRight, `${name}'s right edge moved in ${frame}`).toBe(
        false,
      );
      const may = toRight || grew.includes(name);
      expect(moved(from, to, "left") && !may, `${name}'s left edge moved in ${frame}`).toBe(false);
      if (from.color !== to.color) {
        if (to.color === first[name]?.color) {
          // The new figures come in one step: none stays grey.
          const grey = Object.keys(now).filter((each) => now[each]!.color !== first[each]?.color);
          expect(grey, `figures still grey when ${name} got its colour back, ${frame}`).toEqual([]);
        } else {
          expect(when, `${name} changed its colour early, in ${frame}`).toBeGreaterThanOrEqual(QUIET);
        }
      }
    }
  }
}

/**
 * The [[selection figures]] of the selection have come: the live region that
 * says them is no longer busy. Where the same figures come again, nothing in
 * the foot changes, so a test waits on this.
 */
export async function expectFiguresCame(grid: FrameLocator): Promise<void> {
  await expect(grid.getByTestId("figures-said")).toHaveAttribute("aria-busy", "false");
}

/**
 * Make each count of [[selection figures]] slow in the tab of `grid` from now
 * on: each answer of the engine waits until `release` lets the answers held
 * for one side (or for every side) through, once one has come. VS Code's
 * webview frame hands each message of the host to the page with the page's
 * `postMessage`, so the hold wraps it, before the page hears the answer. It
 * lasts as long as the page.
 */
export async function holdFigures(
  grid: FrameLocator,
): Promise<{ release: (side?: "left" | "right") => Promise<void> }> {
  await grid.locator("body").evaluate(() => {
    type Held = { message: { type?: string; figures?: Record<string, unknown> }; rest: unknown[] };
    let held: Held[] = [];
    const deliver = window.postMessage.bind(window) as (...args: unknown[]) => void;
    Object.assign(window, {
      postMessage: (message: Held["message"], ...rest: unknown[]): void => {
        if (message?.type === "figures") {
          held.push({ message, rest });
        } else {
          deliver(message, ...rest);
        }
      },
      releaseFigures: (side: string | null): number => {
        const going = held.filter(
          ({ message }) => side === null || side in (message.figures ?? {}),
        );
        held = held.filter((each) => !going.includes(each));
        for (const { message, rest } of going) {
          deliver(message, ...rest);
        }
        return going.length;
      },
    });
  });
  return {
    release: async (side) => {
      await expect
        .poll(() =>
          grid
            .locator("body")
            .evaluate(
              (_, side) =>
                (
                  window as unknown as { releaseFigures: (side: string | null) => number }
                ).releaseFigures(side),
              side ?? null,
            ),
        )
        .toBeGreaterThan(0);
    },
  };
}

/**
 * The hover card of a figure in a pane's foot says `says`. The pointer comes
 * onto the figure from a foot's shape each try: when the figures are painted again
 * under a pointer that stays (a late answer), the new button had no hover.
 */
export async function expectFigureCard(
  grid: FrameLocator,
  figure: Locator,
  says: string,
): Promise<void> {
  await expect(async () => {
    await grid.locator(".footsize").first().hover();
    await figure.hover();
    await expect(grid.locator("#barcard")).toHaveText(says, { timeout: 3_000 });
  }).toPass();
}

/**
 * Narrow the window from `from` 12 px at a time until the bar is at `step`, and
 * give that width. A test fails if the bar goes past `step`.
 */
export async function narrowTo(
  app: ElectronApplication,
  window: Page,
  grid: FrameLocator,
  step: BarStep,
  from: number,
): Promise<number> {
  let width = from;
  await resize(app, window, width);
  for (;;) {
    const now = (await barSays(grid)).stage;
    if (now === step) {
      return width;
    }
    expect(barReached(now, step), `${now} before ${step}, at ${width}px`).toBe(false);
    width -= 12;
    expect(width, `the bar reaches ${step}`).toBeGreaterThan(300);
    await resize(app, window, width);
  }
}

/**
 * The filter status's drawn width, to the pixel: 1 while the count is out of
 * the bar (`room.ts`), read by a screen reader and not seen.
 */
export function statusWidth(status: Locator): Promise<number> {
  return status.evaluate((node) => Math.round(node.getBoundingClientRect().width));
}

/** The filter box's drawn width in the bar, to the pixel. */
export function fieldWidth(grid: FrameLocator): Promise<number> {
  return grid.locator(".filterfield").evaluate((field) => Math.round(field.offsetWidth));
}

/**
 * See the filter box grow with the focus, the same in a viewer and a
 * comparison (ADR-0092): it asks for 36% of the bar, from 288 to 468px, and
 * the other controls drop their words by the room steps to give it the room
 * (`room.ts`), not covered. `stays` (the viewer's count, a comparison's status
 * switches) stays in the bar. Esc, or Tab out of the box, gives the words
 * back at once. A click on Go to column while the box has the focus lands on
 * Go to column, as the bar gives the words back on the pointer-up. While the
 * box holds text that is not run, it keeps its focus width, also without the
 * focus. The box holds the filter `ran`, run, or nothing.
 */
export async function expectBoxGrowsWithFocus(
  app: ElectronApplication,
  window: Page,
  grid: FrameLocator,
  filterBox: Locator,
  stays: Locator,
  ran: string,
): Promise<void> {
  const goTo = grid.getByRole("button", { name: "Go to column", exact: true });
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const worded = (): Promise<void> =>
    expect(goTo).toHaveText("Go to column", { useInnerText: true });
  await resize(app, window, ROOMY_BAR);
  const rest = await fieldWidth(grid);
  await filterBox.focus();
  // 36% of the bar, which is from 288 to 468px in a roomy tab.
  const bar = await grid.locator(".bar").evaluate((at) => at.clientWidth);
  expect(bar * 0.36).toBeGreaterThan(288);
  expect(bar * 0.36).toBeLessThan(468);
  await expect.poll(() => fieldWidth(grid)).toBe(Math.round(bar * 0.36));
  await filterBox.press("Escape");
  await expect.poll(() => fieldWidth(grid)).toBe(rest);

  // About the last width at which Go to column keeps its words with the box at
  // rest. The bar is fitted a frame after the window, so it can be a step late.
  // A step of 4px, the least `resize` gives, is less than the box can grow.
  let width = await narrowTo(app, window, grid, "goto", ROOMY_BAR);
  do {
    width += 4;
    expect(width, "Go to column gets its words back").toBeLessThan(ROOMY_BAR);
    await resize(app, window, width);
  } while ((await barSays(grid)).goTo !== "Go to column");
  await worded();
  const atRest = (await barSays(grid)).stage;

  await filterBox.focus();
  await expect(goTo).toHaveText("", { useInnerText: true });
  const focused = await barSays(grid);
  expect(barReached(focused.stage, "goto"), `${focused.stage} with the focus`).toBe(true);
  expectBarWords(focused, undefined, "with the focus");
  await expect(stays).toBeVisible();
  expect(await offTheBarsLine(grid)).toBeLessThan(4);
  await expectInTheBar(grid);
  expect(await fieldWidth(grid)).toBeGreaterThan(rest);

  // Esc gives the words back at once.
  await filterBox.press("Escape");
  await expect(filterBox).not.toBeFocused();
  await worded();
  expect((await barSays(grid)).stage).toBe(atRest);

  // Ctrl+F grows it too, and Tab out of the box, past its icons, gives the words back.
  await window.keyboard.press("ControlOrMeta+f");
  await expect(filterBox).toBeFocused();
  await expect(goTo).toHaveText("", { useInnerText: true });
  const inBox = (): Promise<boolean> =>
    grid.locator(".filterbar").evaluate((bar) => bar.contains(document.activeElement));
  while (await inBox()) {
    await window.keyboard.press("Tab");
  }
  await worded();

  // A click on Go to column, while the box has the focus, lands on Go to
  // column: the mouse-down blurs the box, and the bar waits for the pointer-up.
  await filterBox.focus();
  await expect(goTo).toHaveText("", { useInnerText: true });
  await goTo.hover();
  await window.mouse.down();
  await expect(filterBox).not.toBeFocused();
  await grid
    .locator("body")
    .evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  await expect(goTo).toHaveText("", { useInnerText: true });
  await window.mouse.up();
  await expect(panel).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await worded();

  // Text not run keeps the focus width after a blur; run or gone, the box is at rest.
  await filterBox.focus();
  await filterBox.fill(`${ran} zz`);
  await filterBox.blur();
  await expect(goTo).toHaveText("", { useInnerText: true });
  expect(await fieldWidth(grid)).toBeGreaterThan(rest);
  await filterBox.fill(ran);
  await filterBox.press("Escape");
  await worded();
  expect(await fieldWidth(grid)).toBe(rest);
}

/**
 * Start to keep each size the filter box is drawn at, as `width×height`, so
 * that a jump that comes and goes is seen. `drawnSizes` gives them.
 */
function watchBoxSize(grid: FrameLocator): Promise<void> {
  return grid.locator(".filterfield").evaluate((field) => {
    const sizes: string[] = [];
    (globalThis as { boxSizes?: string[] }).boxSizes = sizes;
    new ResizeObserver(() =>
      sizes.push(`${Math.round(field.offsetWidth)}×${Math.round(field.offsetHeight)}`),
    ).observe(field);
  });
}

/** The sizes the filter box was drawn at since `watchBoxSize`, and its size now. */
function drawnSizes(grid: FrameLocator): Promise<string[]> {
  return grid
    .locator(".filterfield")
    .evaluate((field) => [
      ...((globalThis as { boxSizes?: string[] }).boxSizes ?? []),
      `${Math.round(field.offsetWidth)}×${Math.round(field.offsetHeight)}`,
    ]);
}

/**
 * How the filter box is drawn now: its size, the colours of its edge, its
 * fill, its funnel and its text, its placeholder, and how far its text is
 * scrolled.
 */
function boxLook(grid: FrameLocator): Promise<Record<string, string>> {
  return grid.locator(".filterfield").evaluate((field) => {
    const box = field.querySelector("textarea")!;
    const drawn = getComputedStyle(field);
    return {
      size: `${Math.round(field.offsetWidth)}×${Math.round(field.offsetHeight)}`,
      edge: `${drawn.borderColor} ${drawn.outlineStyle} ${drawn.outlineColor}`,
      fill: drawn.backgroundColor,
      funnel: getComputedStyle(field.querySelector(".filterfunnel")!).color,
      text: getComputedStyle(box).color,
      placeholder: box.placeholder,
      scrolled: `${box.scrollLeft} ${box.scrollTop}`,
    };
  });
}

/**
 * See the filter bar hold when the focus leaves the tab, the same in a viewer
 * and a comparison (parity). A filter is run, long enough to wrap in the box,
 * and the focus is in the box. A click on the empty part of VS Code's tab
 * strip, and a trip to the Explorer and back with Ctrl+1, change nothing in
 * the bar: the box keeps its size, its colours, its placeholder and its
 * scroll, and its `?` and (in a viewer) copy icon stay shown, while the focus
 * is away and when it is back in the box. Then a click on `cell`, a grid cell
 * of the first pane, selects the cell, and the bar gives the room back after
 * the click. The `[` picklist, open when the focus leaves the tab, is closed.
 */
export async function expectBarHoldsWhenFocusLeaves(
  window: Page,
  grid: FrameLocator,
  cell: Locator,
): Promise<void> {
  const filterBox = grid.getByRole("textbox", { name: "Filter" });
  const help = grid.getByRole("button", { name: "Filter syntax" });
  const copy = grid.getByRole("button", { name: "Copy filter as Python" });
  const columns = grid.getByRole("listbox", { name: "Columns" });
  const hasCopy = (await copy.count()) > 0;
  const tabHasFocus = (): Promise<boolean> =>
    grid.locator("body").evaluate(() => document.hasFocus());
  await filterBox.blur();
  await expect(help).toBeHidden();
  const rest = await fieldWidth(grid);
  const restLook = await boxLook(grid);
  await filterBox.click();
  await expect.poll(() => fieldWidth(grid)).toBeGreaterThan(rest);
  const look = await boxLook(grid);
  const says = await barSays(grid);
  expect(look.size, "the filter wraps in the focused box").not.toBe(restLook.size);
  expect(look.fill, "the focused box is drawn as focused").not.toBe(restLook.fill);
  const held = async (at: string): Promise<void> => {
    expect(new Set(await drawnSizes(grid)), `the box's sizes, ${at}`).toEqual(new Set([look.size]));
    expect(await boxLook(grid), `how the box is drawn, ${at}`).toEqual(look);
    await expect(help, at).toBeVisible();
    if (hasCopy) {
      await expect(copy, at).toBeVisible();
    }
    expect(await barSays(grid), at).toEqual(says);
  };

  // A click on the empty part of VS Code's tab strip, right of the last tab.
  await watchBoxSize(grid);
  const strip = (await window.locator(".tabs-container").boundingBox())!;
  const last = (await window.locator(".tabs-container").getByRole("tab").last().boundingBox())!;
  const x = last.x + last.width + 40;
  expect(x, "room right of the last tab").toBeLessThan(strip.x + strip.width);
  await window.mouse.click(x, strip.y + strip.height / 2);
  await held("after a click on the tab strip");
  await expect.poll(tabHasFocus).toBe(true);
  await expect(filterBox).toBeFocused();
  await held("with the focus back from the tab strip");

  // To the Explorer, and back with Ctrl+1.
  await runCommand(window, "View: Show Explorer");
  await expect.poll(tabHasFocus).toBe(false);
  await held("with the focus in the Explorer");
  await window.keyboard.press("ControlOrMeta+1");
  await expect(filterBox).toBeFocused();
  await held("with the focus back from the Explorer");

  // Back in the tab, a click on a cell lands on it, and the room comes back after it.
  await cell.click();
  await expect.poll(() => fieldWidth(grid)).toBe(rest);
  await expect(help).toBeHidden();
  await expect.poll(() => boxLook(grid), "the box at rest again").toEqual(restLook);
  expect(await pointedAt(grid)).toBe(await cell.textContent());

  // The `[` picklist closes as the focus leaves the tab.
  await filterBox.click();
  await filterBox.press("End");
  await filterBox.pressSequentially(" and [");
  await expect(columns).toBeVisible();
  await runCommand(window, "View: Show Explorer");
  await expect.poll(tabHasFocus).toBe(false);
  await expect(columns).toHaveCount(0);
  await window.keyboard.press("ControlOrMeta+1");
  await expect(filterBox).toBeFocused();
  await expect(columns).toHaveCount(0);
}

/** The groups out of the bar now (`room.ts`, `barOut`), in the bar's `data-out`. */
async function groupsOut(grid: FrameLocator): Promise<string[]> {
  const out = await grid.locator(".bar").getAttribute("data-out");
  return out === null ? [] : out.split(" ");
}

/**
 * See whole groups leave the bar for the filter box with the focus when the
 * room steps run out, the same in a viewer and a comparison (ADR-0092). The
 * tab narrows from the `icons` step. The groups leave one at a time, in this
 * order: the arrows, the tools, Save as, the page switch. The box keeps at
 * least 280px while a group can still go. `stays` (the viewer's count, a
 * comparison's status switches) never leaves. `keysWork`, called with all the
 * groups out, checks that a key of a group that is out still works: a
 * comparison's Alt+F5. A viewer's groups have no keys. Esc, Tab out of the
 * box, and a click outside the box each give the groups back.
 */
export async function expectGroupsLeaveForBox(
  app: ElectronApplication,
  window: Page,
  grid: FrameLocator,
  filterBox: Locator,
  stays: Locator,
  keysWork?: () => Promise<void>,
): Promise<void> {
  const pages = grid.locator(".pageswitch");
  const saveAs = grid.getByRole("button", { name: "Save as…", exact: true });
  const comeBack = async (): Promise<void> => {
    await expect.poll(() => groupsOut(grid)).toEqual([]);
    await expect(pages).toBeVisible();
    await expect(saveAs).toBeVisible();
  };
  let width = await narrowTo(app, window, grid, "icons", ROOMY_BAR);
  await filterBox.focus();
  let before: string[] = [];
  for (;;) {
    // The bar is fitted a frame after the window.
    await grid
      .locator("body")
      .evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      );
    const now = await groupsOut(grid);
    expect(now, `in order, at ${width}px`).toEqual(BAR_GROUPS.filter((each) => now.includes(each)));
    expect(now.slice(0, before.length), `the same groups out, and more, at ${width}px`).toEqual(
      before,
    );
    if (!now.includes("pages")) {
      expect(await fieldWidth(grid), `the box at ${width}px`).toBeGreaterThanOrEqual(FOCUS_LEAST);
    }
    await expect(stays).toBeVisible();
    await expectInTheBar(grid);
    if (now.includes("pages")) {
      break;
    }
    before = now;
    width -= 16;
    expect(width, "every group leaves").toBeGreaterThan(400);
    await resize(app, window, width);
  }
  await expect(pages).toBeHidden();
  await expect(saveAs).toBeHidden();
  await keysWork?.();
  await expect(filterBox).toBeFocused();

  await filterBox.press("Escape");
  await comeBack();
  await filterBox.focus();
  await expect.poll(() => groupsOut(grid)).toContain("pages");
  const inBox = (): Promise<boolean> =>
    grid.locator(".filterbar").evaluate((bar) => bar.contains(document.activeElement));
  while (await inBox()) {
    await window.keyboard.press("Tab");
  }
  await comeBack();
  await filterBox.focus();
  await expect.poll(() => groupsOut(grid)).toContain("pages");
  // The bar's free room at its right, where the tools were: nothing there takes the focus.
  const drawn = (await grid.locator(".bar").boundingBox())!;
  await grid.locator(".bar").click({ position: { x: drawn.width - 8, y: drawn.height / 2 } });
  await expect(filterBox).not.toBeFocused();
  await comeBack();
}

/**
 * Check what the columns button says as the bar runs out of room, the same in
 * the viewer and in a comparison: at the `columns` step its short label
 * (`3 quiet`, `1 hidden`), at the `icons` step its count, and at each its whole
 * label as its name and as its hover card's first line.
 */
export async function expectColumnsButtonSteps(
  app: ElectronApplication,
  window: Page,
  grid: FrameLocator,
  columns: ColumnsWords,
): Promise<void> {
  const button = grid.getByRole("button", { name: columns.label, exact: true });
  const card = grid.locator("#quietcard");
  let width = ROOMY_BAR;
  for (const [step, says] of [
    ["full", columns.label],
    ["columns", columns.short],
    ["icons", columns.count],
  ] as const) {
    width = await narrowTo(app, window, grid, step, width);
    await expect(button, `at ${step}`).toHaveText(says, { useInnerText: true });
    await button.hover();
    await expect(card, `at ${step}`).toBeVisible();
    const first = card.locator(":scope > :first-child");
    if (step === "full") {
      // The button says its whole label, so the card does not say it again.
      await expect(first).not.toHaveText(columns.label);
    } else {
      await expect(first, `at ${step}`).toHaveText(columns.label);
    }
    await grid.locator(".paths").hover();
    await expect(card).toBeHidden();
  }
}

/** A computed colour in a box shadow: `rgb(…)`, `rgba(…)` or `color(srgb …)`. */
const SHADOW_COLOUR = String.raw`((?:rgba?|color)\([^)]*\))`;

/** The colour of the active cell's 2px ring, as `getComputedStyle` says it, or "" for none. */
function ringOf(cell: Locator): Promise<string> {
  return cell.evaluate(
    (at, colour) =>
      new RegExp(`${colour} 0px 0px 0px 2px inset`).exec(getComputedStyle(at).boxShadow)?.[1] ?? "",
    SHADOW_COLOUR,
  );
}

/**
 * The red, green and blue (0 to 255) and the alpha (0 to 1) of a computed
 * colour, which comes as `rgb(…)` in 0-255 or `color(srgb …)` in 0-1.
 */
function channels(colour: string): number[] {
  const unit = colour.startsWith("color(");
  const [r, g, b, a] = (colour.match(/[\d.]+/g) ?? []).map(Number);
  return [...[r, g, b].map((c) => (unit ? c! * 255 : c!)), a ?? 1];
}

/**
 * The [[grid selection]] is drawn in the *mark colour* (ADR-0112). A click on
 * `cell` rings it in 2px, and a Shift+click on `other` edges the block and
 * tints it, in the theme's focus colour: a blue in Dark Modern. Each of
 * `marks` (a lit sheet tab's line, the difference cursor) is drawn in the same
 * colour, in its CSS `property`. A theme whose focus colour is green, near the
 * added ink, draws the marks grey, and a high-contrast theme draws them in its
 * own ink, white. Each theme comes in place, with no reload of the tab.
 */
export async function expectSelectionInMarkColour(
  window: Page,
  cell: Locator,
  other: Locator,
  marks: [Locator, string][] = [],
): Promise<void> {
  await cell.click();
  await other.click({ modifiers: ["Shift"] });
  // Off the grid, so no cell is shaded under the pointer.
  await window.mouse.move(0, 0);
  await expect(cell).toHaveClass(/\bringed\b/);
  await expect(other).toHaveClass(/\binblock\b/);
  const markedLike = async (ring: string): Promise<void> => {
    const shadow = await other.evaluate((at) => getComputedStyle(at).boxShadow);
    expect(shadow, "the block's edge").toContain(`${ring} 0px`);
    // The tint: a layer that fills the cell, in the ring's colour let through.
    const [r, g, b] = channels(ring);
    const tints = [...shadow.matchAll(new RegExp(`${SHADOW_COLOUR} 0px 0px 0px (\\d+)px inset`, "g"))]
      .filter(([, , spread]) => Number(spread) > 100)
      .map(([, colour]) => channels(colour!));
    expect(
      tints.some(([tr, tg, tb, ta]) =>
        [tr! - r!, tg! - g!, tb! - b!].every((d) => Math.abs(d) <= 1) && ta! > 0 && ta! < 1,
      ),
      `the block's tint in ${shadow}`,
    ).toBe(true);
    for (const [mark, property] of marks) {
      await expect(mark, `${property} is the mark colour`).toHaveCSS(property, ring);
    }
  };

  const blue = (ring: string): boolean => {
    const [r, g, b] = channels(ring);
    return b! > r! + 60 && b! > g!;
  };
  await expect.poll(async () => blue(await ringOf(cell)), "the ring is the focus blue").toBe(true);
  await markedLike(await ringOf(cell));

  try {
    userSettings({ "workbench.colorCustomizations": { focusBorder: "#2ea043" } });
    const grey = (ring: string): boolean => {
      const [r, g, b] = channels(ring);
      return ring !== "" && Math.max(r!, g!, b!) - Math.min(r!, g!, b!) <= 8;
    };
    await expect.poll(async () => grey(await ringOf(cell)), "a green focus colour is grey").toBe(true);
    await markedLike(await ringOf(cell));

    userSettings({ "workbench.colorTheme": "Default High Contrast" });
    const white = (ring: string): boolean =>
      ring !== "" && channels(ring).slice(0, 3).every((c) => c > 254);
    await expect.poll(async () => white(await ringOf(cell)), "high contrast is white").toBe(true);
    await markedLike(await ringOf(cell));
  } finally {
    userSettings();
  }
  await expect.poll(async () => blue(await ringOf(cell)), "back to the focus blue").toBe(true);
}

/**
 * A cell's shadow layers, read with the band across the active cell's row
 * (ADR-0112) taken off: what the selection or the pointer lays on the cell
 * itself. For `Locator.evaluate`; the band comes back at once, before a paint.
 */
export function withoutRowBand(element: Element): string {
  const { style } = element as HTMLElement;
  style.setProperty("--mark-band", "0 0 transparent");
  const shadow = getComputedStyle(element).boxShadow;
  style.removeProperty("--mark-band");
  return shadow;
}

/**
 * The marks at the grid's edges (ADR-0112): the row numbers and the column
 * names that `grid` marks, in the order drawn, and whether the gutter draws
 * them as one run (a rule of the mark colour at its right edge too).
 */
async function edgeMarks(
  grid: FrameLocator,
): Promise<{ rows: string[]; columns: string[]; run: boolean }> {
  return {
    rows: await grid.locator(".numbers .row.placemark .cell.rownumber").allTextContents(),
    columns: await grid.locator(".headers .cell.placemark .name").allTextContents(),
    run: (await grid.locator(".numbers .row.placerun").count()) > 0,
  };
}

/**
 * The grid marks the active cell's row and column at its two edges (ADR-0112):
 * the row numbers `rows` and the headers `columns`, and no others, with the
 * gutter's bar and the header's rule in the colour of the active cell's ring.
 * A range's rows are one `run` in the gutter. With no row or column given,
 * nothing is marked.
 */
export async function expectEdgeMarks(
  grid: FrameLocator,
  rows: string[],
  columns: string[],
  run = false,
): Promise<void> {
  await expect.poll(() => edgeMarks(grid)).toEqual({ rows, columns, run });
  if (rows.length === 0) return;
  const ring = await ringOf(grid.locator(".row .cell.ringed"));
  expect(ring, "the active cell's ring").not.toBe("");
  for (const row of await grid.locator(".numbers .row.placemark").all()) {
    const bar = await row.evaluate((at) => {
      const drawn = getComputedStyle(at, "::before");
      return [drawn.borderLeftWidth, drawn.borderLeftColor];
    });
    expect(bar, "the gutter's bar").toEqual(["3px", ring]);
  }
  for (const header of await grid.locator(".headers .cell.placemark").all()) {
    await expect(header, "the header's rule").toHaveCSS("border-bottom-color", ring);
  }
}

/**
 * In a high-contrast theme the marks at the grid's edges are white shapes
 * (ADR-0112): the gutter's bar, and a 2px box round the active column's header
 * in place of its tint and rule.
 */
export async function expectEdgeMarksInHighContrast(grid: FrameLocator): Promise<void> {
  const header = grid.locator(".headers .cell.placemark").first();
  const row = grid.locator(".numbers .row.placemark").first();
  try {
    userSettings({ "workbench.colorTheme": "Default High Contrast" });
    await expect
      .poll(() => header.evaluate((at) => getComputedStyle(at).boxShadow), "the header's box")
      .toContain("rgb(255, 255, 255) 0px 0px 0px 2px inset");
    const bar = await row.evaluate((at) => getComputedStyle(at, "::before").borderLeftColor);
    expect(bar, "the gutter's bar").toBe("rgb(255, 255, 255)");
  } finally {
    userSettings();
  }
}

/**
 * The paired headers in a comparison (ADR-0112): the column names that the
 * pane `side` marks because the other pane has the active cell or a range in
 * the same column slot. Each has a 1px line of the active cell's ring colour
 * on its rule, no tint, and its name in the same ink as the marked header's.
 * With no name given, the pane marks no paired header.
 */
export async function expectPairedHeaders(
  grid: FrameLocator,
  side: "left" | "right",
  columns: string[],
): Promise<void> {
  const paired = grid.locator(`.pane.${side} .headers .cell.paired`);
  await expect.poll(() => paired.locator(".name").allTextContents()).toEqual(columns);
  if (columns.length === 0) return;
  const ring = await ringOf(grid.locator(".row .cell.ringed"));
  const ink = await grid
    .locator(".headers .cell.placemark .name")
    .first()
    .evaluate((at) => getComputedStyle(at).color);
  for (const header of await paired.all()) {
    const shadow = await header.evaluate((at) => getComputedStyle(at).boxShadow);
    expect(shadow, "the paired line").toContain(`${ring} 0px -1px 0px 0px inset`);
    const fills = [...shadow.matchAll(new RegExp(`${SHADOW_COLOUR} 0px 0px 0px \\d{3,}px inset`, "g"))];
    expect(
      fills.every(([, colour]) => /^rgba\(0, 0, 0, 0\)$|\/ 0\)$/.test(colour!)),
      `no tint on the paired header in ${shadow}`,
    ).toBe(true);
    await expect(header.locator(".name"), "the paired name's ink").toHaveCSS("color", ink);
  }
}

/**
 * In a high-contrast theme the paired header in the other pane (ADR-0112) has
 * a 1px solid inner box of white, and not a dashed line, which says "changed"
 * there.
 */
export async function expectPairedHeaderInHighContrast(header: Locator): Promise<void> {
  try {
    userSettings({ "workbench.colorTheme": "Default High Contrast" });
    await expect
      .poll(() => header.evaluate((at) => getComputedStyle(at).boxShadow), "the paired box")
      .toContain("rgb(255, 255, 255) 0px 0px 0px 1px inset");
  } finally {
    userSettings();
  }
}

/**
 * Whether the band across the active cell's row (ADR-0112) is drawn on `cell`:
 * a fill layer of a colour that shows, which goes when the band is taken off.
 */
export async function bandShows(cell: Locator): Promise<boolean> {
  const fills = (shadow: string): string[] =>
    [...shadow.matchAll(new RegExp(`${SHADOW_COLOUR} 0px 0px 0px \\d{3,}px inset`, "g"))]
      .map(([, colour]) => colour!)
      .filter((colour) => !/^rgba\(0, 0, 0, 0\)$|\/ 0\)$/.test(colour));
  const drawn = await cell.evaluate((at) => getComputedStyle(at).boxShadow);
  const bare = await cell.evaluate(withoutRowBand);
  return fills(drawn).length > fills(bare).length;
}

/**
 * The outline `target` (or its `part`, such as `::before`) wears, and VS
 * Code's focus colour, as `getComputedStyle` says them.
 */
export function focusRing(
  target: Locator,
  part: string | null = null,
): Promise<{ outline: string; width: string; style: string; focus: string }> {
  return target.evaluate((element, part) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--vscode-focusBorder)";
    document.body.append(probe);
    const focus = getComputedStyle(probe).color;
    probe.remove();
    const drawn = getComputedStyle(element, part);
    return {
      outline: drawn.outlineColor,
      width: drawn.outlineWidth,
      style: drawn.outlineStyle,
      focus,
    };
  }, part);
}

/**
 * Whether `target` has VS Code's focus ring: an outline in the focus colour, on
 * it or on its `::before`, where a header's ⋮ draws its ring.
 */
export async function hasFocusRing(target: Locator): Promise<boolean> {
  for (const part of [null, "::before"]) {
    const ring = await focusRing(target, part);
    if (ring.style !== "none" && ring.width !== "0px" && ring.outline === ring.focus) {
      return true;
    }
  }
  return false;
}

/**
 * When Escape closes a column's ⋮ menu, the tab gives the focus back with no
 * focus ring: to the ⋮ when a click opened the menu, and to the grid of the
 * pane `nth` when Alt+Down opened it. The focus goes where it went before.
 * Then a bar control that Tab reaches still has the ring. The grid of the
 * pane `nth` is the last grid. Row `n` has `${prefix}${n}` in a column. The
 * same in a viewer and in a comparison (parity).
 */
export async function expectNoRingWhereEscapeGivesFocus(
  window: Page,
  grid: FrameLocator,
  prefix: string,
  nth = 0,
): Promise<void> {
  const table = grid.getByRole("grid").nth(nth);
  const focused = grid.locator(":focus");
  const more = table.getByRole("button", { name: "⋮" }).first();
  const menu = grid.getByRole("menu");

  // A click on the ⋮, and Escape: the focus goes back to the ⋮.
  await more.click();
  await expect(menu).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  expect(await hasFocusRing(more)).toBe(false);

  // Alt+Down on the grid, and Escape: the focus goes back to the grid.
  await grid
    .getByRole("gridcell", { name: `${prefix}2`, exact: true })
    .nth(nth)
    .click();
  await window.keyboard.press("Alt+ArrowDown");
  await expect(grid.locator("[role=menuitem]:focus")).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(table).toBeFocused();
  expect(await hasFocusRing(table)).toBe(false);
  const active = grid.locator(`[id="${await table.getAttribute("aria-activedescendant")}"]`);
  expect(await hasFocusRing(active)).toBe(false);

  // Tab from the last grid to the tab's first stop, the bar's Rows page tab.
  await window.keyboard.press("Tab");
  await expect(table).not.toBeFocused();
  await expect(focused).toHaveRole("tab");
  await expect.poll(() => hasFocusRing(focused)).toBe(true);
}

/**
 * VS Code's focus ring shows on the grid of the pane `nth` only for [[keyboard
 * focus]], which Tab or Shift+Tab moves. On open, the active cell has only the
 * selection's ring, and a scroll that takes it out of view draws no frame on
 * the grid box. A click on a cell and the arrows keep it so. After Tab into
 * the grid (and on to the right one when `nth` is 1), and after Shift+Tab
 * back into it from the tab's first stop, the active cell has the focus ring,
 * and it stays after an arrow. Scrolled out of view, the grid box, which then
 * points at no cell, has it. The grid of the pane `nth` is the last grid. Row
 * `n` has `${prefix}${n}` in a column, and there are more rows than a
 * screenful. The same in a viewer and in a comparison (parity).
 */
export async function expectRingOnlyOnKeyboardFocus(
  window: Page,
  grid: FrameLocator,
  prefix: string,
  nth = 0,
): Promise<void> {
  const grids = grid.getByRole("grid");
  const cell = (row: number, pane: number): Locator =>
    grid.getByRole("gridcell", { name: `${prefix}${row}`, exact: true }).nth(pane);
  /** The active cell that the grid of the pane `pane` points at. */
  const active = async (pane: number): Promise<Locator> => {
    const table = grids.nth(pane);
    await expect.poll(() => table.getAttribute("aria-activedescendant")).not.toBeNull();
    return grid.locator(`[id="${await table.getAttribute("aria-activedescendant")}"]`);
  };
  /** A wheel over the rows of the pane `pane` to the end, so its active cell is not drawn. */
  const scrollAway = async (pane: number): Promise<void> => {
    await cell(2, pane).hover();
    await expect(async () => {
      await window.mouse.wheel(0, 100_000);
      expect(await grids.nth(pane).getAttribute("aria-activedescendant")).toBeNull();
    }).toPass({ timeout: 15_000 * PACE });
  };
  /** The wheel back to the top, so the first rows are drawn. */
  const scrollBack = async (): Promise<void> => {
    await expect(async () => {
      await window.mouse.wheel(0, -100_000);
      await expect(cell(2, nth)).toBeInViewport({ timeout: 500 });
    }).toPass({ timeout: 15_000 * PACE });
  };

  // On open, the left grid has the focus, and its active cell only the selection's ring.
  await expect(grids.nth(0)).toBeFocused();
  expect(await hasFocusRing(await active(0))).toBe(false);
  await scrollAway(0);
  await expect(grids.nth(0)).toBeFocused();
  expect(await hasFocusRing(grids.nth(0))).toBe(false);
  await scrollBack();

  // A click on a cell, and an arrow.
  await cell(2, nth).click();
  await expect(grids.nth(nth)).toBeFocused();
  expect(await hasFocusRing(await active(nth))).toBe(false);
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => pointedAt(grid, nth)).toBe(`${prefix}3`);
  expect(await hasFocusRing(await active(nth))).toBe(false);

  // Tab into the grid, and an arrow.
  await tabIntoGrid(window, grid, nth);
  await expect.poll(async () => hasFocusRing(await active(nth))).toBe(true);
  await window.keyboard.press("ArrowDown");
  await expect.poll(async () => hasFocusRing(await active(nth))).toBe(true);
  expect(await hasFocusRing(grids.nth(nth))).toBe(false);

  // Tab out of the last grid to the tab's first stop, and Shift+Tab back in.
  await window.keyboard.press("Tab");
  await expect(grids.nth(nth)).not.toBeFocused();
  await window.keyboard.press("Shift+Tab");
  await expect(grids.nth(nth)).toBeFocused();
  await expect.poll(async () => hasFocusRing(await active(nth))).toBe(true);

  // The grid that points at no cell has the ring itself.
  await scrollAway(nth);
  await expect(grids.nth(nth)).toBeFocused();
  await expect.poll(() => hasFocusRing(grids.nth(nth))).toBe(true);
}

/**
 * How a column header's ⋮ is drawn: whether it shows, and the pixels across and
 * down its middle that a pointer hits it on, which reach past the box its row
 * keeps for it (ADR-0009). The viewer and the comparison draw it alike.
 */
export function columnMenuTarget(
  header: Locator,
): Promise<{ shown: boolean; across: number; down: number }> {
  return header.getByRole("button", { name: "⋮" }).evaluate((element) => {
    const box = element.getBoundingClientRect();
    const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const hits = (x: number, y: number): boolean => {
      const hit = document.elementFromPoint(x, y);
      return hit !== null && element.contains(hit);
    };
    let across = 0;
    let down = 0;
    for (let step = -16; step <= 16; step += 1) {
      across += hits(middle.x + step + 0.5, middle.y) ? 1 : 0;
      down += hits(middle.x, middle.y + step + 0.5) ? 1 : 0;
    }
    return { shown: getComputedStyle(element).opacity === "1", across, down };
  });
}

/** One item of an open column menu, as a sighted user, a screen reader and a pointer meet it. */
export interface ColumnMenuItem {
  /** Its words. */
  text: string;
  /** The glyph in front of its words that a screen reader does not hear, empty when it has none. Two items that draw the same glyph give the same `glyph`. */
  glyph: string;
  /** Its hover tooltip, `null` when it has none. */
  tooltip: string | null;
  /** Whether it cannot be pressed. */
  disabled: boolean;
}

/** The open column menu's items, in order. The viewer and the comparison draw the menu alike. */
export function columnMenuItems(grid: FrameLocator): Promise<ColumnMenuItem[]> {
  return grid.getByRole("menu").evaluate((menu) =>
    Array.from(menu.querySelectorAll<HTMLButtonElement>("[role=menuitem]"), (item) => ({
      text: item.textContent ?? "",
      glyph: item.querySelector('svg[aria-hidden="true"]')?.innerHTML ?? "",
      tooltip: item.getAttribute("title"),
      disabled: item.disabled,
    })),
  );
}

/** The glyph of the item with these words, empty when no item has them. */
export function glyphOf(items: ColumnMenuItem[], text: string): string {
  return items.find((item) => item.text === text)?.glyph ?? "";
}

/** A window so narrow that a second pinned column would leave no grid to scroll. */
export const PIN_REFUSED_WIDTH = 500;

/**
 * A file for the selected columns' group in the ⋮ menu: an `id` and five
 * named columns, each value about as wide as a column. `changed` gives
 * every value but the id a new word, so a comparison shows every column.
 */
export function selectableColumns(changed = false): string {
  const names = ["alpha", "bravo", "charlie", "delta", "echo"];
  const rows = [1, 2, 3].map((id) =>
    [id, ...names.map((name) => `${name}-${changed ? "new" : "old"}-value-${id}`)].join(","),
  );
  return `${["id", ...names].join(",")}\n${rows.join("\n")}\n`;
}

/** The header of the column `name`: the first one, which in a comparison is in the left pane. */
function selectableHeader(grid: FrameLocator, name: string): Locator {
  return grid
    .getByTestId("column-header")
    .filter({ has: grid.getByText(name, { exact: true }) })
    .first();
}

/** The names of the columns, in the order the grid draws them, each once. */
async function drawnOrder(grid: FrameLocator): Promise<string[]> {
  const names = await grid
    .getByTestId("column-header")
    .evaluateAll((cells) => cells.map((cell) => cell.getAttribute("aria-label") ?? ""));
  return [...new Set(names)];
}

/** Bravo, charlie and echo selected from their headers (`selectableColumns`), in this order. */
export async function selectThreeColumns(grid: FrameLocator): Promise<void> {
  const header = (name: string) => selectableHeader(grid, name);
  await header("bravo").getByText("bravo", { exact: true }).click();
  await header("charlie")
    .getByText("charlie", { exact: true })
    .click({ modifiers: ["ControlOrMeta"] });
  await header("echo")
    .getByText("echo", { exact: true })
    .click({ modifiers: ["ControlOrMeta"] });
}

/**
 * Bravo, charlie and echo selected from their headers (`selectableColumns`),
 * and their ⋮ group used: the ⋮ of a selected column has only the group (no
 * rule, no Sort, no Stats, no one-column item), with its words and glyphs;
 * Alt+Down and the arrows on it; Pin and Unpin in screen order with the
 * columns kept selected; Hide. The ⋮ of delta, which is not selected, has its
 * own items and no group. The viewer and the comparison do the same (parity);
 * where `roles` are offered (a comparison), the group starts with the key and
 * the ignore items.
 */
export async function expectSelectedColumnsGroup(
  window: Page,
  grid: FrameLocator,
  roles = false,
): Promise<void> {
  const header = (name: string) => selectableHeader(grid, name);
  const more = (name: string) => header(name).getByRole("button", { name: "⋮" });
  const focused = grid.locator("[role=menuitem]:focus");
  const before = ["id", "alpha", "bravo", "charlie", "delta", "echo"];
  // Each group item, with the words of its one-column item.
  const pairs = [
    ...(roles
      ? [
          ["Add 3 Columns to Key", "Add to Key"],
          ["Ignore 3 Columns", "Ignore"],
        ]
      : []),
    ["Pin 3 Columns", "Pin"],
    ["Hide 3 Columns", "Hide"],
  ] as const;
  const group = pairs.map(([groupWords]) => groupWords);
  await expect.poll(() => drawnOrder(grid)).toEqual(before);

  await selectThreeColumns(grid);

  await window.keyboard.press("Alt+ArrowDown");
  await expect(focused).toHaveText(group[0]!);
  for (const words of group.slice(1)) {
    await window.keyboard.press("ArrowDown");
    await expect(focused).toHaveText(words);
  }
  // Down from the last item wraps to the first, and Up wraps back: the group
  // is the whole menu.
  await window.keyboard.press("ArrowDown");
  await expect(focused).toHaveText(group[0]!);
  await window.keyboard.press("ArrowUp");
  await expect(focused).toHaveText(group.at(-1)!);
  await window.keyboard.press("Escape");
  await expect(grid.getByRole("menu")).toHaveCount(0);

  await more("delta").click();
  const own = await columnMenuItems(grid);
  const ownWords = own.map((item) => item.text);
  expect(ownWords).toEqual(
    expect.arrayContaining([...pairs.map(([, oneWords]) => oneWords), "Sort Ascending"]),
  );
  // No group item ("Pin 3 Columns"); "Show in Columns" is a one-column item.
  expect(ownWords.filter((text) => /\b\d+ Columns\b/.test(text))).toEqual([]);
  await window.keyboard.press("Escape");

  await more("charlie").click();
  const items = await columnMenuItems(grid);
  expect(items.map((item) => item.text)).toEqual(group);
  await expect(grid.getByRole("menu").getByRole("separator")).toHaveCount(0);
  // Each item has the glyph of its one-column item, from the ⋮ of delta.
  for (const [groupWords, oneWords] of pairs) {
    expect(glyphOf(own, oneWords)).not.toBe("");
    expect(glyphOf(items, groupWords)).toBe(glyphOf(own, oneWords));
  }
  await grid.getByRole("menuitem", { name: "Pin 3 Columns" }).click();

  await expect
    .poll(() => drawnOrder(grid))
    .toEqual(["bravo", "charlie", "echo", "id", "alpha", "delta"]);
  for (const name of ["bravo", "charlie", "echo"]) {
    await expect(header(name)).toHaveClass(/\bpicked\b/);
  }
  await more("charlie").click();
  await grid.getByRole("menuitem", { name: "Unpin 3 Columns" }).click();
  await expect.poll(() => drawnOrder(grid)).toEqual(before);
  await expect(header("echo")).toHaveClass(/\bpicked\b/);

  await more("charlie").click();
  await grid.getByRole("menuitem", { name: "Hide 3 Columns" }).click();
  await expect.poll(() => drawnOrder(grid)).toEqual(["id", "alpha", "delta"]);
  await expect(grid.getByRole("button", { name: "Show 3 hidden columns" })).toBeVisible();
}

/**
 * Pin 6 Columns dimmed before a press and refused whole while there is room
 * for one column but not for all; then Pin 2 Columns refused whole in a window
 * with room for none of them. Each says the words a single refused pin says,
 * and nothing is pinned. The viewer and the
 * comparison do the same (parity).
 */
export async function expectSelectedColumnsPinRefused(
  app: ElectronApplication,
  window: Page,
  grid: FrameLocator,
): Promise<void> {
  const header = (name: string) => selectableHeader(grid, name);
  const refusal = "No room to pin another column: the grid needs one left to scroll.";
  const before = ["id", "alpha", "bravo", "charlie", "delta", "echo"];
  // Room to pin one column, but not all six: the group's Pin is dimmed before
  // a press, as the single Pin is when it has no room, and a press pins none.
  // A wide window has room to pin all six columns of a viewer.
  await resize(app, window, 900);
  await header("id").getByText("id", { exact: true }).click();
  await header("echo")
    .getByText("echo", { exact: true })
    .click({ modifiers: ["Shift"] });
  await header("charlie").getByRole("button", { name: "⋮" }).click();
  const all = grid.getByRole("menuitem", { name: "Pin 6 Columns" });
  await expect(all).toHaveAttribute("title", refusal);
  await expect(all).toHaveCSS("opacity", "0.35");
  await all.click();
  await expect(grid.getByText(refusal, { exact: true })).toBeVisible();
  expect(await drawnOrder(grid)).toEqual(before);

  // A pin that goes in takes the refusal away. All six columns are still
  // selected, so the ⋮ of id has only the group: a plain click on its header
  // selects only id, and its ⋮ then has its own items.
  await header("id").getByText("id", { exact: true }).click();
  await header("id").getByRole("button", { name: "⋮" }).click();
  await grid.getByRole("menuitem", { name: "Pin id" }).click();
  await expect(grid.getByText(refusal, { exact: true })).toBeHidden();
  await header("bravo").getByText("bravo", { exact: true }).click();
  await header("charlie")
    .getByText("charlie", { exact: true })
    .click({ modifiers: ["ControlOrMeta"] });

  await resize(app, window, PIN_REFUSED_WIDTH);
  // From the keyboard, as the single refused pin is checked: so narrow a tab
  // can put the ⋮ past its edge. Try again until the menu shows, dimmed as the
  // grid has no room left: just after the resize, a press can open no menu.
  // A comparison's group starts with the key and the ignore items, so the
  // pin is found by its words.
  const pin = grid.getByRole("menuitem", { name: "Pin 2 Columns" });
  await expect(async () => {
    await header("bravo").getByRole("button", { name: "⋮" }).focus();
    await window.keyboard.press("Enter");
    await pin.focus({ timeout: 2_000 });
    await expect(pin).toHaveAttribute("title", refusal, { timeout: 2_000 });
    // In the same try: a late rebuild after the resize can close the menu.
    await pin.press("Enter", { timeout: 2_000 });
    await expect(grid.getByText(refusal, { exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass();

  expect(await drawnOrder(grid)).toEqual(before);
}

/**
 * How a column header's type word is drawn beside its ⋮: its underline, its
 * tooltip, and the ink of each at rest. The viewer and the comparison draw
 * them alike (impeccable-review ticket 22).
 */
export function typeWordLook(
  header: Locator,
): Promise<{ underline: string; title: string; ink: string; moreInk: string }> {
  return header.evaluate((cell) => {
    const word = cell.querySelector<HTMLElement>(".type")!;
    const more = cell.querySelector<HTMLElement>(".more")!;
    return {
      underline: getComputedStyle(word).textDecorationLine,
      title: word.title,
      ink: getComputedStyle(word).color,
      moreInk: getComputedStyle(more).color,
    };
  });
}

/**
 * How far, in pixels, the numbers in a pane's grid are off the lines they sit
 * on: the end of a numeric `column`'s type row (its type word, or a count after
 * it) from its name's right edge; the header row's number from the type word's
 * line and from the right edge of the row numbers under it; and the number of
 * the row that shows `value` (in `column`) from that value's first line.
 */
export function numbersOffTheirLines(
  grid: FrameLocator,
  side: "left" | "right",
  column: string,
  value: string,
): Promise<{ type: number; header: number; headerRight: number; row: number }> {
  return grid.locator("body").evaluate(
    (body, [side, column, value]) => {
      const pane = (part: string): Element[] =>
        Array.from(body.querySelectorAll(`.pane.${side} ${part}`));
      const text = (element: Element): DOMRect => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect();
      };
      const middle = (at: DOMRect): number => at.top + at.height / 2;
      const cell = pane(".headers .cell").find(
        (header) => header.querySelector(".name")?.textContent === column,
      )!;
      const name = text(cell.querySelector(".name")!);
      const type = text(cell.querySelector(".type")!);
      const ends = Array.from(cell.querySelectorAll(".controls > :not(.more)"))
        .map((part) => part.getBoundingClientRect().right)
        .reduce((most, right) => Math.max(most, right), -Infinity);
      const numbered = text(body.querySelector(`[data-testid="header-number-${side}"]`)!);
      const shown = pane(".row .cell:not(.rownumber)").find(
        (shown) => shown.textContent === value,
      )!;
      const at = text(shown);
      const number = pane(".numbers .row .rownumber")
        .map(text)
        .find((number) => Math.abs(middle(number) - middle(at)) < at.height);
      return {
        type: Math.abs(ends - name.right),
        header: Math.abs(middle(numbered) - middle(type)),
        headerRight: Math.abs(numbered.right - (number?.right ?? Infinity)),
        row: Math.abs((number?.top ?? Infinity) - at.top),
      };
    },
    [side, column, value],
  );
}

/**
 * The card a file that could not be opened stands in the tab (`unopened.ts`),
 * saying `headline`: a 1px edge on all four sides, and the error icon before
 * the headline.
 */
export async function expectUnopenedCard(grid: FrameLocator, headline: string): Promise<void> {
  const card = grid.getByRole("alert").filter({ hasText: headline });
  await expect(card).toBeVisible({ timeout: 15_000 * PACE });
  const edges = await card.evaluate((element) => {
    const style = getComputedStyle(element);
    return [
      style.borderTopWidth,
      style.borderRightWidth,
      style.borderBottomWidth,
      style.borderLeftWidth,
    ];
  });
  expect(edges).toEqual(["1px", "1px", "1px", "1px"]);
  await expect(card.locator(".unopenedheadline svg.unopenedicon")).toBeVisible();
}

/**
 * The stops around the grids of a tab with `panes` panes; `rows` is false when
 * the grid shows no rows. From the left grid, Shift+Tab goes back to the path
 * row's last control. In a comparison the right grid is one Tab from the left
 * one, and Shift+Tab goes back. Tab goes round inside the tab (ADR-0089): Tab
 * on the last grid goes to the bar's first control, then through the bar to the
 * Filter box, and Shift+Tab from the bar's first control goes back to that grid
 * with its active cell kept. With `tabIntoGrid`, which checks each stop from
 * the Filter box to the grid, this checks the whole cycle, so no stop is a ⋮
 * button or the sideways rail. F6, a VS Code key, still takes the focus out of
 * the tab.
 */
export async function expectStopsAroundGrid(
  window: Page,
  grid: FrameLocator,
  panes: number,
  { rows = true }: GridRows = {},
): Promise<void> {
  const grids = grid.getByRole("grid");
  const last = grids.nth(panes - 1);
  const stops = await barStops(grid, { rows });
  const first = async (): Promise<void> => expect(await focusedName(grid)).toBe(stops[0]);
  await tabIntoGrid(window, grid, 0, { rows });
  await window.keyboard.press("Shift+Tab");
  expect(await focusedName(grid)).toBe(stops.at(-1));
  await window.keyboard.press("Tab");
  await expect(grids.nth(0)).toBeFocused();
  if (panes === 2) {
    await window.keyboard.press("Tab");
    await expect(grids.nth(1)).toBeFocused();
    await window.keyboard.press("Shift+Tab");
    await expect(grids.nth(0)).toBeFocused();
    await window.keyboard.press("Tab");
    await expect(grids.nth(1)).toBeFocused();
  }
  // Off the first cell seen, so that the check below sees the cell kept.
  await window.keyboard.press("ArrowDown");
  const kept = await pointedAt(grid, panes - 1);
  expect(kept === null).toBe(!rows);
  await window.keyboard.press("Tab");
  await expect(first).toPass();
  await window.keyboard.press("Shift+Tab");
  await expect(last).toBeFocused();
  expect(await pointedAt(grid, panes - 1)).toBe(kept);
  await window.keyboard.press("Tab");
  await expect(first).toPass();
  // On through the bar to the Filter box.
  const between = stops.slice(1, stops.indexOf("Filter") + 1);
  const toFilter: string[] = [];
  for (let press = 0; press < between.length; press++) {
    await window.keyboard.press("Tab");
    toFilter.push(await focusedName(grid));
  }
  expect(toFilter).toEqual(between);
  // A scroll box takes the focus by itself, so the rail must refuse it.
  const rails = await grid
    .locator(".rail")
    .evaluateAll((all) => all.map((rail) => (rail as HTMLElement).tabIndex));
  expect(rails).toEqual(Array<number>(panes).fill(-1));
  // VS Code goes to the part after the one it last saw focused, which can be
  // the part before the editor, so F6 can need a second press to leave.
  const away = async (): Promise<void> => {
    await window.keyboard.press("F6");
    expect(await grid.locator("body").evaluate(() => document.hasFocus())).toBe(false);
  };
  await expect(away).toPass({ intervals: [500], timeout: 5_000 * PACE });
}

/** A tab's two pages, as its page switch names them (CONTEXT.md, Columns page). */
export type TabPage = "Rows" | "Columns";

/** The page switch at the left end of the bar: a tab list named "Page". */
export function pageSwitch(grid: FrameLocator): Locator {
  return grid.getByRole("tablist", { name: "Page", exact: true });
}

/** One page's tab on the page switch. */
export function pageTab(grid: FrameLocator, page: TabPage): Locator {
  return pageSwitch(grid).getByRole("tab", { name: page, exact: true });
}

/**
 * What a bar control (a page tab, a tab of the status switch) looks like
 * (ADR-0101): its inset border and fill, its ink, and the stroke of its glyph,
 * or `NO_GLYPH` for a control that has none.
 */
type BarLook = { border: string; fill: string; ink: string; stroke: string };

/** The look `control` has now. */
async function barLook(control: Locator): Promise<BarLook> {
  return control.evaluate((at, noGlyph) => {
    const style = getComputedStyle(at);
    const glyph = at.querySelector("svg.baricon path");
    return {
      border: style.boxShadow,
      fill: style.backgroundColor,
      ink: style.color,
      stroke: glyph ? getComputedStyle(glyph).strokeWidth : noGlyph,
    };
  }, NO_GLYPH);
}

/** The stroke of a bar control with no glyph, as the tabs of the status switch are. */
const NO_GLYPH = "no glyph";

/** The stroke `width` of `control`'s glyph, or `NO_GLYPH` where it has none. */
async function strokeOf(control: Locator, width: string): Promise<string> {
  const glyphs = await control.locator("svg.baricon path").count();
  return glyphs > 0 ? width : NO_GLYPH;
}

/**
 * What a lit page tab and a lit tab of the status switch show (`lit`), or what a control
 * that is off shows. It is built in the page from the editor's ink by the
 * numbers of the ADR (70% border, 16% fill), so the test does not take them
 * from the stylesheet.
 */
async function expectedBarLook(
  grid: FrameLocator,
  control: Locator,
  lit: boolean,
): Promise<BarLook> {
  const ink = await tokenInk(grid.locator("body"), lit ? "--vscode-foreground" : "--ink-faint");
  if (!lit) {
    return {
      border: "none",
      fill: "rgba(0, 0, 0, 0)",
      ink,
      stroke: await strokeOf(control, "1.3px"),
    };
  }
  const mixed = await control.evaluate((at) => {
    const probe = document.createElement("span");
    probe.style.backgroundColor =
      "color-mix(in srgb, var(--vscode-foreground, CanvasText) 16%, transparent)";
    probe.style.boxShadow =
      "inset 0 0 0 1px color-mix(in srgb, var(--vscode-foreground, CanvasText) 70%, transparent)";
    at.append(probe);
    const style = getComputedStyle(probe);
    const found = { border: style.boxShadow, fill: style.backgroundColor };
    probe.remove();
    return found;
  });
  return { ...mixed, ink, stroke: await strokeOf(control, "1.8px") };
}

/** `control` has the look of one that is lit or on (`lit`), or of one that is off. */
export async function expectBarLook(
  grid: FrameLocator,
  control: Locator,
  lit: boolean,
): Promise<void> {
  expect(await barLook(control)).toEqual(await expectedBarLook(grid, control, lit));
}

/** A lit `control` keeps VS Code's focus ring over its ink border under the keyboard focus. */
export async function expectLitFocusRing(control: Locator): Promise<void> {
  await expect(async () => {
    await giveKeyboardFocus(control);
    expect(await hasFocusRing(control)).toBe(true);
  }).toPass();
  await control.blur();
}

/**
 * The lit page tab has the look of a switch that is on, and its focus ring. The
 * other tab has neither border nor fill.
 */
export async function expectPageTabLook(grid: FrameLocator, lit: TabPage): Promise<void> {
  const other: TabPage = lit === "Rows" ? "Columns" : "Rows";
  await expectBarLook(grid, pageTab(grid, lit), true);
  await expectBarLook(grid, pageTab(grid, other), false);
  await expectLitFocusRing(pageTab(grid, lit));
}

/** The Columns page, while it shows. */
export function columnsPage(grid: FrameLocator): Locator {
  return grid.getByRole("tabpanel", { name: "Columns", exact: true });
}

/**
 * Rest the pointer on the empty part of the Columns page, under its tables, so no
 * cell is shaded by it. A move out of the webview is not always heard there.
 */
export async function pointerOffStats(window: Page, grid: FrameLocator): Promise<void> {
  const page = (await columnsPage(grid).boundingBox())!;
  await window.mouse.move(page.x + 20, page.y + page.height - 10, { steps: 5 });
}

/**
 * A Columns page's stats table: one row for each column, under a header row
 * of `STATS_HEADINGS`. `name` picks
 * a comparison's side; a viewer has one table.
 */
export function statsTable(grid: FrameLocator, name = "Column stats"): Locator {
  return columnsPage(grid).getByRole("grid", { name, exact: true });
}

/**
 * See the header row of a stats `table`, its Column corner included, on the
 * Rows grid's frame fill and not on the page's, and its rule under it 1px
 * (`columns-header-frame`). The grid's fill is read from its header, which a
 * hidden page still has. A viewer and a comparison both call this (parity).
 * The check that the names' fill is not the frame fill holds in the suite's
 * default themes only: a high-contrast theme may give both the same fill.
 */
export async function expectStatsHeadOnFrame(grid: FrameLocator, table: Locator): Promise<void> {
  const fill = (locator: Locator) =>
    locator.evaluate((one) => getComputedStyle(one).backgroundColor);
  const frame = await fill(grid.locator(".head").first());
  expect(frame).not.toBe("rgba(0, 0, 0, 0)");
  const heads = table.getByRole("columnheader");
  for (const at of [0, 1, (await heads.count()) - 1]) {
    expect(await fill(heads.nth(at)), `header cell ${at}`).toBe(frame);
  }
  // The column name cells stay on the page's background.
  const page = await fill(table.getByRole("row").nth(1).getByRole("gridcell").first());
  expect(page).not.toBe(frame);
  await expect(heads.first()).toHaveCSS("border-bottom-width", "1px");
}

/** A column's name, as the name cell of a stats `table` says it. */
function statsName(table: Locator, column: string): Locator {
  return table.locator(".statsnamed").getByText(column, { exact: true });
}

/**
 * See a column's name on a stats `table` cut at 240px with `…`, its cell no
 * wider than 240px, and its whole name in a [[hover card]] after the hover
 * wait, with no browser tooltip. The name `short`, which the cell shows
 * whole, has no card. The viewer and the comparison draw the names by the one
 * stats table.
 */
export async function expectNameCut(
  grid: FrameLocator,
  table: Locator,
  name: string,
  short: string,
): Promise<void> {
  const named = statsName(table, name);
  await expect(named).not.toHaveAttribute("title");
  const seen = await named.evaluate((said) => ({
    cut: said.scrollWidth > said.clientWidth,
    ellipsis: getComputedStyle(said).textOverflow,
    cell: said.closest("td")!.getBoundingClientRect().width,
  }));
  expect(seen.cut).toBe(true);
  expect(seen.ellipsis).toBe("ellipsis");
  expect(seen.cell).toBeLessThanOrEqual(240);

  const card = (said: string): Locator =>
    grid.getByRole("tooltip").getByText(said, { exact: true });
  const whole = statsName(table, short);
  await whole.hover();
  await waitPastTheHoverWait(grid);
  await expect(card(short)).toBeHidden();
  await expect(async () => {
    await whole.hover();
    await named.hover();
    await expect(card(name)).toBeVisible({ timeout: HOVER_WAIT + 1500 });
  }).toPass();
  await whole.hover();
  await expect(card(name)).toBeHidden();
}

/** The row of the column called `column` in a stats `table`, found by its name. */
export function statsTableRow(grid: FrameLocator, table: Locator, column: string): Locator {
  // `has` is looked for inside each row, so it is built from the frame, not from `table`.
  return table.getByRole("row").filter({
    has: grid.locator(".statsnamed").getByText(column, { exact: true }),
  });
}

/** The cell of the stat `heading` (`Column` for the name) in the row of the column `column` in a stats `table`. */
export async function statsCell(
  grid: FrameLocator,
  table: Locator,
  column: string,
  heading: string,
): Promise<Locator> {
  const headings = await table.getByRole("columnheader").allInnerTexts();
  return statsTableRow(grid, table, column).getByRole("gridcell").nth(headings.indexOf(heading));
}

/**
 * What a stats `table` draws as selected (ADR-0114): its selected cells, in
 * the table's order, and its ringed cell, or `null` where it rings none. Each
 * cell is said `column/Heading`: the name of its row's file column, and its
 * stat's heading (`Column` for the name cell). A row of a column that this
 * table's file does not have is said `row N`, by its place.
 */
export function statsSelected(
  table: Locator,
): Promise<{ cells: string[]; ringed: string | null }> {
  return table.evaluate((element) => {
    const headings = [...element.querySelectorAll("thead th")].map((th) => th.textContent ?? "");
    const said = (cell: Element): string => {
      const row = cell.parentElement as HTMLElement;
      const name =
        row.querySelector(".statsnamed")?.textContent ?? `row ${row.dataset.at ?? ""}`;
      return `${name}/${headings[[...row.children].indexOf(cell)] ?? ""}`;
    };
    const ringed = element.querySelector("tbody td.ringed");
    return {
      cells: [...element.querySelectorAll("tbody td.inblock")].map(said),
      ringed: ringed === null ? null : said(ringed),
    };
  });
}

/** One stats cell `cell` (`column/Heading`) selected and ringed, as `statsSelected` says it. */
export function oneStatsCell(cell: string): { cells: string[]; ringed: string } {
  return { cells: [cell], ringed: cell };
}

/** No stats cell selected or ringed, as `statsSelected` says it: the table of a comparison without the selection. */
export const NO_STATS_CELL = { cells: [], ringed: null };

/**
 * The [[column details]] of the Columns page: the region named for the
 * selected column `column`, or for any column.
 */
export function columnDetails(grid: FrameLocator, column?: string): Locator {
  return columnsPage(grid).getByRole("region", {
    name: column === undefined ? /^Details of the column / : `Details of the column ${column}`,
    exact: column !== undefined,
  });
}

/**
 * See the [[column details]] `details` of a column whose picture is its most
 * common values (a text, a boolean, a time or a duration): they are the first
 * group, each a link to its rows, and the stats `groups` follow (ADR-0111).
 */
export async function expectValuesFirst(details: Locator, groups: string[]): Promise<void> {
  await expect(details.getByRole("heading")).toHaveText([
    /^(Values|Top \d+ of [\d,]+ values)/,
    ...groups,
    "Notes",
  ]);
  const first = details.locator(".detailsgroup").first();
  await expect(first.locator(".detailsvaluename").first().getByRole("button")).toBeVisible();
  await expect(first.locator(".statsmissbar").first()).toBeAttached();
}

/**
 * See the [[column details]] `details` of a column with no values in any
 * file: the first group says so, once, and no note says it again (ADR-0111).
 */
export async function expectNoValuesSaidFirst(details: Locator): Promise<void> {
  const first = details.locator(".detailsgroup").first();
  await expect(first.getByRole("heading")).toHaveText("Values");
  await expect(first).toContainText("This column has no values.");
  await expect(details.getByText("This column has no values.")).toHaveCount(1);
  await expect(details.locator(".detailsnote")).toHaveCount(0);
}

/**
 * A file of 40 rows with a column of each kind the [[column details]] draw
 * (ADR-0111): `n` a number with one far value, `name` a text whose least
 * value is too long for its group, `day` a date, `done` a boolean, and
 * `legacy` with no values. `names` are `name`'s values, most rows first; a
 * comparison gives the right file other names, so the two files' top 5
 * values are 10 lines, more than their group has.
 */
export function frameCsv(
  names: readonly string[] = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"],
): string {
  const counts = [8, 8, 8, 6, 6, 2];
  const named = [
    ...names.flatMap((name, at) => Array<string>(counts[at]!).fill(name)),
    ...Array<string>(2).fill(FRAME_LONG),
  ];
  return [
    "id,n,name,day,done,legacy",
    ...named.map((name, at) => {
      const day = new Date(Date.UTC(2026, 0, at + 1)).toISOString().slice(0, 10);
      return `${at + 1},${at === 39 ? 1000 : at + 1},${name},${day},${at % 2 === 0},`;
    }),
  ].join("\n");
}

/** The least value of `frameCsv`'s `name`: longer than its group, so it is cut with `…`. */
export const FRAME_LONG = "a value far too long for its group in the column details of a tab";

/**
 * The widths of the groups of the [[column details]], their rule and gap
 * included, for a viewer and for a comparison: those of the mockup (spec
 * *column-details-frame*).
 */
export const FRAME_WIDTHS = {
  viewer: { height: 136, picture: 265, counts: 167, range: 177, textOrder: 317 },
  comparison: { height: 151, picture: 277, counts: 251, range: 247, textOrder: 317 },
} as const;

/**
 * See the [[column details]] of a tab open on `frameCsv` be one frame
 * (ADR-0111), as `widths` says it for a viewer or a comparison: for a
 * number, a text, a date, a boolean and an empty column, the panel has one
 * height, the stats tables' bottom does not move, the counts group starts at
 * one x, and each group has its width. In a narrow tab the height stays, the
 * groups scroll sideways and the head stays in view, and a click on the
 * head's *1 note* brings the Notes group into view, the focus kept; in a short tab the
 * table keeps its header and 3 rows, and the panel is cut at its bottom.
 * `table` is the stats table whose rows are clicked. The viewer and the
 * comparison use it alike (parity).
 */
export async function expectOneFrame(
  app: ElectronApplication,
  window: Page,
  grid: FrameLocator,
  table: Locator,
  widths: (typeof FRAME_WIDTHS)[keyof typeof FRAME_WIDTHS],
): Promise<void> {
  const groupWidth = (details: Locator, title: RegExp) =>
    details
      .locator(".detailsgroup", { has: grid.getByRole("heading", { name: title }) })
      .evaluate((group) => Math.round(group.getBoundingClientRect().width));
  const measures: string[] = [];
  for (const column of ["n", "name", "day", "done", "legacy"]) {
    await (await statsCell(grid, table, column, "Column")).click();
    const details = columnDetails(grid, column);
    await expect(details).toBeVisible();
    const box = (await details.boundingBox())!;
    expect(Math.round(box.height), `the height for ${column}`).toBe(widths.height);
    const counts = (await details
      .locator(".detailsgroup", { has: grid.getByRole("heading", { name: /^Counts/ }) })
      .boundingBox())!;
    // The panel's top is the tables' bottom.
    measures.push(`top ${Math.round(box.y)}, counts at ${Math.round(counts.x - box.x)}`);
    expect(Math.round(counts.width), `the counts' width for ${column}`).toBe(widths.counts);
    // The first group, the picture, is the first in the line, at its width.
    const picture = (await details.locator(".detailsgroup").first().boundingBox())!;
    expect(Math.round(picture.width), `the picture's width for ${column}`).toBe(widths.picture);
  }
  expect(new Set(measures).size, measures.join("; ")).toBe(1);
  expect(await groupWidth(columnDetails(grid, "legacy"), /^Text order/)).toBe(widths.textOrder);
  await (await statsCell(grid, table, "n", "Column")).click();
  expect(await groupWidth(columnDetails(grid, "n"), /^Range and spread/)).toBe(widths.range);

  // A narrow tab: the same height, and the groups scroll sideways under the head.
  await resize(app, window, 760);
  const details = columnDetails(grid, "n");
  const groups = details.locator(".detailsgroups");
  expect(Math.round((await details.boundingBox())!.height)).toBe(widths.height);
  await expect
    .poll(() => groups.evaluate((line) => line.scrollWidth > line.clientWidth))
    .toBe(true);
  // The head's count of the notes: a click brings the Notes group into view, and the focus stays.
  const notes = details.locator(".detailsgroup.detailsnotes");
  await expect(notes).not.toBeInViewport({ ratio: 1 });
  const count = details.locator(".detailshead").getByRole("button", { name: "1 note" });
  await expect(count).toHaveAttribute("tabindex", "-1");
  const focusedNow = () => table.evaluate(() => document.activeElement?.outerHTML.slice(0, 80));
  const focused = await focusedNow();
  await count.click();
  await expect.poll(() => groups.evaluate((line) => line.scrollLeft)).toBeGreaterThan(0);
  await expect(notes).toBeInViewport({ ratio: 1 });
  expect(await focusedNow()).toBe(focused);
  await expect(details.getByRole("button", { name: "Close the details" })).toBeInViewport();
  await expect(details.locator(".detailshead")).toContainText("n");
  expect(Math.round((await details.boundingBox())!.height)).toBe(widths.height);

  // A short tab: the table keeps its header and 3 rows; the panel is cut at its bottom.
  await resize(app, window, 1200, 340);
  await expect
    .poll(async () => Math.round((await details.boundingBox())!.height))
    .toBeLessThan(widths.height);
  const rows = table.getByRole("row");
  // The bottom of the part the table scrolls in, less its sideways bar.
  const bottom = await table.evaluate((element) => {
    const part = element.parentElement!;
    return part.getBoundingClientRect().top + part.clientHeight;
  });
  for (const at of [0, 1, 2, 3]) {
    const row = await rows.nth(at).evaluate((element) => element.getBoundingClientRect().bottom);
    expect(row, `row ${at} in view`).toBeLessThanOrEqual(bottom + 1);
  }
}

/**
 * See a `cell` of the [[column details]] hold `value` cut with `…` (its text
 * wider than its cell), its hover text say all of it, and a selection of the
 * cell give all of it, as a copy does (ADR-0111).
 */
export async function expectCutWhole(cell: Locator, value: string): Promise<void> {
  await expect(cell).toHaveAttribute("title", value);
  await expect(cell).toHaveCSS("text-overflow", "ellipsis");
  expect(await cell.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  const selected = await cell.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const said = selection.toString();
    selection.removeAllRanges();
    return said;
  });
  expect(selected).toBe(value);
}

/**
 * See the values of a comparison's [[column details]] `details`, more lines
 * than their group has, scroll down in their group, under the two files'
 * names, which stay (ADR-0111).
 */
export async function expectValuesScrollDown(details: Locator): Promise<void> {
  const body = details.locator(".detailsgroup").first().locator(".detailsgroupbody");
  expect(await body.evaluate((part) => part.scrollHeight > part.clientHeight)).toBe(true);
  await body.evaluate((part) => part.scrollTo({ top: part.scrollHeight }));
  await expect.poll(() => body.evaluate((part) => part.scrollTop)).toBeGreaterThan(0);
  const names = body.locator("thead th").last();
  const [line, under] = await Promise.all([names.boundingBox(), body.boundingBox()]);
  expect(Math.round(line!.y)).toBe(Math.round(under!.y));
}

/**
 * Click the cell of `heading` in the row of the column `column` in a stats
 * `table`, and see that cell alone selected and ringed in that table, no cell
 * in the other tables of `tables`, and the [[column details]] of that column
 * shown: at once, in the first frame after the click, with no blink.
 */
export async function expectClickShows(
  grid: FrameLocator,
  tables: readonly Locator[],
  table: Locator,
  column: string,
  heading: string,
): Promise<void> {
  await (await statsCell(grid, table, column, heading)).click();
  await expect(columnDetails(grid, column)).toBeVisible({ timeout: 1000 });
  for (const each of tables) {
    await expect
      .poll(() => statsSelected(each))
      .toEqual(each === table ? oneStatsCell(`${column}/${heading}`) : NO_STATS_CELL);
  }
}

/**
 * Press ↓ once in the stats `table` that holds the active cell, and see the
 * active cell go to the next row in its stat column, in that table only, and
 * the [[column details]] of that row's column shown at once (ADR-0114).
 */
export async function expectDownShows(
  window: Page,
  grid: FrameLocator,
  tables: readonly Locator[],
  table: Locator,
): Promise<void> {
  const { ringed } = await statsSelected(table);
  expect(ringed).not.toBeNull();
  const [column, heading] = ringed!.split("/") as [string, string];
  const next = await statsTableRow(grid, table, column).evaluate(
    (row) => row.nextElementSibling?.querySelector(".statsnamed")?.textContent ?? "",
  );
  await window.keyboard.press("ArrowDown");
  await expect(columnDetails(grid, next)).toBeVisible({ timeout: 1000 });
  for (const each of tables) {
    await expect
      .poll(() => statsSelected(each))
      .toEqual(each === table ? oneStatsCell(`${next}/${heading}`) : NO_STATS_CELL);
  }
}

/**
 * On a Columns page of a file with the columns `id,price,qty,note` (a
 * viewer's one stats table, or a comparison's two, in `tables`), in the stats
 * `table` (ADR-0114):
 *
 * - A click on price's Min, then a Shift+click on qty's Max, selects the block
 *   between them, with the grid's block edges, in that table only. The ring
 *   stays on price's Min, and the [[column details]] on price.
 * - A click on the heading Mean selects that stat column, in that table
 *   only, and the details stay on price.
 * - Escape clears the stat column to the active cell; the details stay.
 */
export async function expectStatsBlock(
  window: Page,
  grid: FrameLocator,
  tables: readonly Locator[],
  table: Locator,
): Promise<void> {
  await (await statsCell(grid, table, "price", "Min")).click();
  await expect(columnDetails(grid, "price")).toBeVisible();
  await (await statsCell(grid, table, "qty", "Max")).click({ modifiers: ["Shift"] });
  const block = {
    cells: ["price/Min", "price/Max", "qty/Min", "qty/Max"],
    ringed: "price/Min",
  };
  for (const each of tables) {
    await expect.poll(() => statsSelected(each)).toEqual(each === table ? block : NO_STATS_CELL);
  }
  await expect(columnDetails(grid, "price")).toBeVisible();
  // The block's outer edges, as the grid draws them: the top left corner has two.
  await expect(await statsCell(grid, table, "price", "Min")).toHaveClass(/edge-top/);
  await expect(await statsCell(grid, table, "price", "Min")).toHaveClass(/edge-left/);
  await expect(await statsCell(grid, table, "qty", "Max")).toHaveClass(/edge-bottom/);

  await table.getByRole("columnheader", { name: "Mean", exact: true }).click();
  for (const each of tables) {
    await expect(each.locator("th.picked")).toHaveText(each === table ? ["Mean"] : []);
    await expect(each.locator("td.picked")).toHaveCount(each === table ? 4 : 0);
  }
  await expect(columnDetails(grid, "price")).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(table.locator(".picked")).toHaveCount(0);
  await expect.poll(() => statsSelected(table)).toEqual(oneStatsCell("price/Mean"));
  await expect(columnDetails(grid, "price")).toBeVisible();
}

/**
 * Click `link`, a link of the [[column details]] (a bar, a value or the far
 * values), and see the Rows page open with the filter box holding `filter`
 * and the bar's status saying `count` (ADR-0109). The viewer and the
 * comparison use it alike (parity).
 */
export async function expectLinkShowsRows(
  grid: FrameLocator,
  link: Locator,
  filter: string | RegExp,
  count: string,
): Promise<void> {
  await link.click();
  await expect(pageTab(grid, "Rows")).toHaveAttribute("aria-selected", "true");
  await expect(columnsPage(grid)).toBeHidden();
  await expect(grid.getByRole("textbox", { name: "Filter" })).toHaveValue(filter);
  await expect(grid.locator(".filterbar").getByRole("status")).toContainText(count);
}

/**
 * What `expectFarAndBarLinks` sees of `NOTES_CSV`'s column `n`: the histogram
 * whose axis is checked (by its file, or the only one), the axis's two ends,
 * the far link's hover text, and the histogram whose last bar is clicked, with
 * that bar's hover text and the filter its link writes.
 */
export type FarAndBar = {
  axisOf?: string;
  ends: [string, string];
  farTitle: string;
  barOf?: string;
  lastBar: string;
  lastFilter: string;
};

/** A viewer of `NOTES_CSV`: its histogram holds 1 to 19, and 1000 is far above. */
export const VIEWER_FAR_AND_BAR: FarAndBar = {
  ends: ["1", "191 far above ›"],
  farTitle: "1 far above: show rows",
  lastBar: "18.1 – 19: 1 row",
  lastFilter: "[n] > 18.1 and [n] <= 19",
};

/**
 * A comparison of `NOTES_CSV` (left) with the file whose 1000 is 20 (right):
 * the two share the edges 1 to 20 (ADR-0111), only the left file has a far
 * value, so its link has the left file's square, and the right file's last
 * bar, which hangs below the axis, holds its 20.
 */
export const COMPARISON_FAR_AND_BAR: FarAndBar = {
  axisOf: "far-links-left.csv",
  ends: ["1", "201 far above ›"],
  farTitle: "1 far above in far-links-left.csv: show rows",
  barOf: "far-links-right.csv",
  lastBar: "19.05 – 20: far-links-left.csv 0 rows · far-links-right.csv 1 row",
  lastFilter: "[n] > 19.05 and [n] <= 20",
};

/**
 * See the histogram of `NOTES_CSV`'s column `n` hold the values between its
 * fences, with the far value's count at the high end of its axis; and see
 * the far link and the last bar's link each open the Rows page with the rows
 * they count (ADR-0111), as `said` says them. `open` clears the filter and
 * opens the column details of `n`; `count` is what the bar's status says for
 * 1 row. The viewer and the comparison use it alike (parity).
 */
export async function expectFarAndBarLinks(
  grid: FrameLocator,
  open: () => Promise<unknown>,
  count: string,
  said: FarAndBar,
): Promise<void> {
  // The axis is after the histogram, among its siblings.
  await open();
  const ends = detailsHistogram(grid, said.axisOf)
    .locator("xpath=following-sibling::div[contains(@class, 'detailsends')]")
    .locator(".detailsend");
  await expect(ends).toHaveText(said.ends);
  const far = ends.last().getByRole("button", { name: "1 far above ›" });
  await expect(far).toHaveAttribute("title", said.farTitle);
  await expectLinkShowsRows(grid, far, "[n] > 44", count);
  // The count in the far note is a link to the same rows.
  await open();
  const note = columnDetails(grid, "n")
    .locator(".detailsnote")
    .getByRole("button", { name: "1 value", exact: true });
  await expect(note).toHaveAttribute("title", said.farTitle);
  await expectLinkShowsRows(grid, note, "[n] > 44", count);
  await open();
  const last = detailsHistogram(grid, said.barOf).locator("rect").last();
  await expect(last.locator("title")).toHaveText(said.lastBar);
  await expectLinkShowsRows(grid, last, said.lastFilter, count);
}

/**
 * What `expectQtyFarLinks` sees of the column `qty` of the mockup's files
 * (`CD_NOTES_LEFT`, `CD_NOTES_RIGHT`): the two ends of the axis, and the
 * status of the Rows page after each far link, with the link's filter.
 */
export type QtyFarLinks = {
  ends: [string, string];
  below?: { title: string; count: string };
  above: { title: string; count: string };
};

/**
 * See the axis of `qty`'s histogram say its two ends and the far counts at
 * them, and see each far link open the Rows page with the far rows: `[qty] <
 * -160` below and `[qty] > 270` above (ADR-0111). `open` clears the filter
 * and opens the column details of `qty`. The viewer and the comparison use it
 * alike (parity).
 */
export async function expectQtyFarLinks(
  grid: FrameLocator,
  open: () => Promise<unknown>,
  said: QtyFarLinks,
): Promise<void> {
  // The axis is after the histograms, among their siblings: a comparison's left one is the first.
  const ends = async () => {
    await open();
    return detailsHistogram(grid)
      .first()
      .locator("xpath=following-sibling::div[contains(@class, 'detailsends')]")
      .locator(".detailsend");
  };
  const atAbove = await ends();
  await expect(atAbove).toHaveText(said.ends);
  const above = atAbove.last().getByRole("button", { name: "3 far above ›" });
  await expect(above).toHaveAttribute("title", said.above.title);
  await expectLinkShowsRows(grid, above, "[qty] > 270", said.above.count);
  if (said.below !== undefined) {
    const below = (await ends()).first().getByRole("button", { name: "‹ 1 far below" });
    await expect(below).toHaveAttribute("title", said.below.title);
    await expectLinkShowsRows(grid, below, "[qty] < -160", said.below.count);
  }
}

/** The histogram of the column details on the side whose file is `file`, or the only one. */
export function detailsHistogram(grid: FrameLocator, file?: string): Locator {
  return columnDetails(grid).getByRole("group", {
    name: file === undefined ? /^Histogram of / : new RegExp(`^Histogram of .* in ${file.replaceAll(".", "\\.")}$`),
  });
}

/**
 * A file of eight rows whose column `n` has a zero twice, one negative and
 * five values in all, so the column details show every group of a number
 * and all its values (`-2, 0, 0, 4, 4, 4, 6, 10`).
 */
export const NUMBER_DETAILS_CSV = "id,n\n1,0\n2,-2\n3,4\n4,4\n5,4\n6,10\n7,6\n8,0\n";

/**
 * A float column `huge` whose numbers are 31 digits long, with commas: a
 * page that cuts a number cuts these (story 21).
 */
export const LONG_NUMBERS_CSV =
  "id,huge\n1,1000000000000000000000000000000.25\n2,2000000000000000000000000000000.25\n";

/** What the Columns page says of `LONG_NUMBERS_CSV`'s column `huge`, by stat. */
export const LONG_NUMBERS_SAID = {
  Sum: "3,000,000,000,000,000,000,000,000,000,000",
  Min: "1,000,000,000,000,000,000,000,000,000,000",
  Max: "2,000,000,000,000,000,000,000,000,000,000",
  Mean: "1,500,000,000,000,000,000,000,000,000,000.00",
  Median: "1,500,000,000,000,000,000,000,000,000,000",
} as const;

/**
 * See each of `said`'s long numbers of the column `column` whole in its cell
 * of each of the stats `tables`: its cell holds all of its text, with no
 * `…`. In its line of the [[column details]] on each side, a group of a fixed
 * width (ADR-0111), the number is cut with `…`, and its hover text and a copy
 * give all of it (`expectCutWhole`).
 */
export async function expectNumbersWhole(
  grid: FrameLocator,
  tables: readonly Locator[],
  column: string,
  said: Record<string, string>,
): Promise<void> {
  const whole = (cells: Locator) =>
    cells.evaluateAll((all) =>
      all.map((cell) => {
        const box = cell.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(cell);
        const text = range.getBoundingClientRect();
        return (
          !(cell.textContent ?? "").includes("…") &&
          cell.scrollWidth <= cell.clientWidth + 1 &&
          text.left >= box.left - 0.5 &&
          text.right <= box.right + 0.5
        );
      }),
    );
  for (const [stat, text] of Object.entries(said)) {
    for (const table of tables) {
      const cell = await statsCell(grid, table, column, stat);
      await expect(cell).toHaveText(text);
      expect(await whole(cell), `${stat} in the table`).toEqual([true]);
    }
    const values = columnDetails(grid, column)
      .locator("tr", { has: grid.getByRole("rowheader", { name: stat, exact: true }) })
      .locator("td.detailsvalue");
    await expect(values).toHaveText(tables.map(() => text));
    for (const value of await values.all()) {
      await expectCutWhole(value, text);
    }
  }
}

/**
 * A file of 20 rows whose columns each give one note in the column details:
 * `n` is 1 to 19 and one far value (1000); `price` is 19 numbers with a
 * decimal comma and one `n/a`, so 95% read as numbers; and `region` is `EU`
 * in every row. `legacy` has no values: its first group says so, with no note.
 */
export const NOTES_CSV = [
  "id,n,price,region,legacy",
  ...Array.from({ length: 19 }, (_, at) => `${at + 1},${at + 1},"${at + 1},5",EU,`),
  "20,1000,n/a,EU,",
].join("\n");

/**
 * A file of 40 columns, `c01` to `c40`, with three rows: its stats table is
 * taller than the page. All are number columns but `c03`, a text column, whose
 * column details are not as high as the others' (they have no histogram).
 */
export const TALL_STATS_CSV = [
  Array.from({ length: 40 }, (_, at) => `c${String(at + 1).padStart(2, "0")}`).join(","),
  ...[1, 2, 3].map((row) =>
    Array.from({ length: 40 }, (_, at) => (at === 2 ? `t${row}` : row * (at + 1))).join(","),
  ),
].join("\n");

/** The name of the row that a stats `table` points a screen reader at, or nothing. */
async function statsPointedAt(grid: FrameLocator, table: Locator): Promise<string | null> {
  const id = await table.getAttribute("aria-activedescendant");
  return id === null ? null : grid.locator(`[id="${id}"]`).textContent();
}

/**
 * See the selected row of a stats `table`, by its name, in view and not under
 * the fixed heading: below the header row and above the part's bottom edge.
 */
async function expectClearOfHeading(grid: FrameLocator, table: Locator, column: string): Promise<void> {
  const cell = await statsCell(grid, table, column, "Column");
  await expect
    .poll(() =>
      cell.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const head = element.closest("table")!.querySelector("th")!.getBoundingClientRect();
        const part = element.closest("table")!.parentElement!;
        const bottom = part.getBoundingClientRect().top + part.clientHeight;
        return box.top >= head.bottom - 1 && box.bottom <= bottom + 1;
      }),
    )
    .toBe(true);
}

/**
 * Select on the Columns page of a tab open on `TALL_STATS_CSV` with the
 * keyboard only, in each of its stats `tables` (a viewer's one, a
 * comparison's two, left first), as ADR-0114 says:
 *
 * - The page opens on its first row, with the column details open: the tab
 *   has no cursor cell.
 * - Tab from the Filter box goes on to the first table, which points a
 *   screen reader at the active cell.
 * - ↑ ↓ Home End move the active cell, which is never under the fixed
 *   heading, and the column details follow it.
 * - Enter closes and opens the column details; Escape closes them.
 * - A held ↓ moves the active cell over a text column and leaves the column
 *   details on their column, until the key is up.
 * - In a comparison, Tab goes to the other table and takes the active cell
 *   there, on the same row.
 * - The column details take no Tab stop: Tab from the last table goes round to
 *   the bar's first control, and never leaves the tab; Shift+Tab comes back.
 *   A click on the ✕ of the details leaves the focus on the table.
 *
 * The viewer and the comparison draw the page by the one stats table class.
 */
export async function expectStatsKeys(
  window: Page,
  grid: FrameLocator,
  tables: readonly Locator[],
): Promise<void> {
  const first = tables[0]!;
  const last = tables.at(-1)!;
  await expect(statsTableRow(grid, first, "c40")).toBeVisible();
  // The page opens with the active cell on the first row's name cell, in the first table only.
  for (const table of tables) {
    await expect
      .poll(() => statsSelected(table))
      .toEqual(table === first ? oneStatsCell("c01/Column") : NO_STATS_CELL);
  }
  await expect(columnDetails(grid, "c01")).toBeVisible();
  await grid.getByRole("textbox", { name: "Filter" }).focus();
  await expect(async () => {
    await window.keyboard.press("Tab");
    await expect(first).toBeFocused({ timeout: 200 });
  }).toPass();
  await expect.poll(() => statsPointedAt(grid, first)).toBe("c01");

  await window.keyboard.press("ArrowDown");
  await expect.poll(() => statsSelected(first)).toEqual(oneStatsCell("c02/Column"));
  await expect(columnDetails(grid, "c02")).toBeVisible();
  await expect.poll(() => statsPointedAt(grid, first)).toBe("c02");
  await window.keyboard.press("Enter");
  await expect(columnDetails(grid)).toBeHidden();
  await window.keyboard.press("Enter");
  await expect(columnDetails(grid, "c02")).toBeVisible();

  if (tables.length === 2) {
    await window.keyboard.press("Tab");
    await expect(last).toBeFocused();
    // Tab takes the active cell to the other table, on the same row, as in the grid.
    await expect.poll(() => statsSelected(first)).toEqual(NO_STATS_CELL);
    await expect.poll(() => statsSelected(last)).toEqual(oneStatsCell("c02/Column"));
    await expect(columnDetails(grid, "c02")).toBeVisible();
    await expect.poll(() => statsPointedAt(grid, last)).toBe("c02");
    await window.keyboard.press("Shift+Tab");
    await expect(first).toBeFocused();
    await window.keyboard.press("Tab");
  }
  // The column details are not in the Tab order: from the last table, Tab goes
  // to the bar's first control, and Shift+Tab comes back. The focus stays in the tab.
  await expectTabOverDetails(window, grid, last);
  // The panel closed: the same order.
  await window.keyboard.press("Enter");
  await expect(columnDetails(grid)).toBeHidden();
  await expectTabOverDetails(window, grid, last);
  await window.keyboard.press("Enter");
  await expect(columnDetails(grid, "c02")).toBeVisible();
  // A click on the panel's ✕ closes it and leaves the focus on the table.
  await columnDetails(grid).getByRole("button", { name: "Close the details" }).click();
  await expect(columnDetails(grid)).toBeHidden();
  await expect(last).toBeFocused();
  await window.keyboard.press("Tab");
  await expect(pageTab(grid, "Columns")).toBeFocused();
  await window.keyboard.press("Shift+Tab");
  await expect(last).toBeFocused();
  await window.keyboard.press("Enter");
  await expect(columnDetails(grid, "c02")).toBeVisible();

  await window.keyboard.press("End");
  await expect.poll(() => statsPointedAt(grid, last)).toBe("c40");
  await expect(columnDetails(grid, "c40")).toBeVisible();
  await expectClearOfHeading(grid, last, "c40");
  await window.keyboard.press("Home");
  await expect.poll(() => statsPointedAt(grid, last)).toBe("c01");
  await expectClearOfHeading(grid, last, "c01");
  // A held ↓: the first key-down is a press, so the column details show c02;
  // the key-downs with `repeat` set (Playwright sets it while the key stays
  // down) move the active cell over c03, a text column, on to c05, and the
  // column details keep c02 until the key is up.
  await window.keyboard.down("ArrowDown");
  await expect(columnDetails(grid, "c02")).toBeVisible();
  for (let repeat = 0; repeat < 3; repeat++) {
    await window.keyboard.down("ArrowDown");
  }
  await expect.poll(() => statsPointedAt(grid, last)).toBe("c05");
  await expect(columnDetails(grid, "c02")).toBeVisible();
  await window.keyboard.up("ArrowDown");
  await expect(columnDetails(grid, "c05")).toBeVisible();
  await expect(columnDetails(grid, "c02")).toBeHidden();
  await window.keyboard.press("Home");
  await expect.poll(() => statsPointedAt(grid, last)).toBe("c01");
  for (let step = 0; step < 39; step++) {
    await window.keyboard.press("ArrowDown");
  }
  await expect.poll(() => statsPointedAt(grid, last)).toBe("c40");
  await expectClearOfHeading(grid, last, "c40");
  await window.keyboard.press("ArrowUp");
  await expect.poll(() => statsPointedAt(grid, last)).toBe("c39");

  // Escape closes the column details, and the page stays.
  await window.keyboard.press("Escape");
  await expect(columnDetails(grid)).toBeHidden();
  await expect(pageTab(grid, "Columns")).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => statsSelected(last)).toEqual(oneStatsCell("c39/Column"));
}

/** The marks drawn over a cell: its shadow, which holds each mark of the selection and the pointer's shade. */
export function cellMarks(cell: Locator): Promise<string> {
  return cell.evaluate((element) => getComputedStyle(element).boxShadow);
}

/**
 * See Tab from the table `last` go to the bar's first control, the lit page
 * tab, and Shift+Tab go back, and that the column details never get the focus.
 */
async function expectTabOverDetails(
  window: Page,
  grid: FrameLocator,
  last: Locator,
): Promise<void> {
  await expect(last).toBeFocused();
  await window.keyboard.press("Tab");
  await expect(pageTab(grid, "Columns")).toBeFocused();
  await expect(grid.locator(":focus")).toHaveCount(1);
  await expect(columnDetails(grid).locator(":focus")).toHaveCount(0);
  await window.keyboard.press("Shift+Tab");
  await expect(last).toBeFocused();
}

/**
 * See the Columns page's stats tables fit the tab's width: the page does not
 * scroll sideways, and each table's part (a viewer's one, a comparison's two
 * side by side, top to top) ends inside the page. A table wider than its part
 * scrolls inside it, and scrolled to its end, its last column is in view.
 * Says whether some part had to scroll.
 */
export async function expectStatsFit(grid: FrameLocator): Promise<boolean> {
  const fit = await grid.locator(".columnspage").evaluate((page) => {
    const parts = [...page.querySelectorAll<HTMLElement>(".columnssidepart, .columnstablepart")];
    const right = page.getBoundingClientRect().right;
    return {
      pageScrolls: page.scrollWidth > page.clientWidth,
      parts: parts.length,
      outside: parts.filter((part) => part.getBoundingClientRect().right > right + 0.5).length,
      tops: [...new Set(parts.map((part) => Math.round(part.getBoundingClientRect().top)))].length,
      apart: parts.every(
        (part, at) =>
          at === 0 ||
          part.getBoundingClientRect().left >= parts[at - 1]!.getBoundingClientRect().right - 0.5,
      ),
      scrolls: parts.some((part) => part.scrollWidth > part.clientWidth),
      // Each part scrolled to its end: its table's last heading in view.
      lastInView: parts.every((part) => {
        part.scrollLeft = part.scrollWidth;
        const last = part.querySelector("th:last-child")!.getBoundingClientRect();
        const inView = last.right <= part.getBoundingClientRect().right + 0.5;
        part.scrollLeft = 0;
        return inView;
      }),
    };
  });
  expect(fit.parts).toBeGreaterThan(0);
  expect(fit).toEqual({
    pageScrolls: false,
    parts: fit.parts,
    outside: 0,
    tops: 1,
    apart: true,
    scrolls: fit.scrolls,
    lastInView: true,
  });
  return fit.scrolls;
}

/**
 * A CSV file with `count` columns, `c1` to `c{count}`, and two rows: its
 * stats table is taller than the Columns page and, in a narrow tab, wider.
 * Both of `c1`'s cells are `first`, so its distribution shows it; every other cell is `b`.
 */
/**
 * A number long enough to make the Min, Max, Mean and Sum of its column wide on
 * the Columns page: wider than a common half of the tab, with `manyColumnsCsv`.
 */
export const LONG_NUMBER = "123456789012345.678";

export function manyColumnsCsv(count: number, first = "a long enough value"): string {
  const names = Array.from({ length: count }, (_, at) => `c${at + 1}`);
  const row = names.map((_, at) => (at === 0 ? first : "b"));
  return [names, row, row].map((row) => row.join(",")).join("\n");
}

/**
 * A CSV file with a column `full` that has no blank cell, `some` with 10 blank
 * cells of 12 and `none` with 12 of 12: their Missing counts are `0`, `10` and
 * `12`, of different lengths, and their shares `0%`, `83%` and `100%`.
 */
export function missingCountsCsv(): string {
  const rows = Array.from({ length: 12 }, (_, at) => `${at},${at < 2 ? "x" : ""},`);
  return ["full,some,none", ...rows].join("\n");
}

/**
 * See each stats table of the Columns page line its Missing up: every bar
 * starts at one x, and every share ends at one x (a table sizes its own
 * slots). `tables` is how many tables the page holds: a viewer's one, a
 * comparison's two. The counts differ in length, and end at one x too.
 */
export async function expectMissingAligned(grid: FrameLocator, tables: number): Promise<void> {
  const page = columnsPage(grid);
  await expect(page.getByRole("grid")).toHaveCount(tables);
  const edges = await page.getByRole("grid").evaluateAll((all) =>
    all.map((table) => ({
      bars: [...table.querySelectorAll(".statsmissbar")].map((bar) =>
        Math.round(bar.getBoundingClientRect().left * 10),
      ),
      shares: [...table.querySelectorAll(".statsmissshare")].map((share) =>
        Math.round(share.getBoundingClientRect().right * 10),
      ),
      counts: [...table.querySelectorAll(".statsmisscount")].map((count) => ({
        length: count.textContent!.length,
        right: Math.round(count.getBoundingClientRect().right * 10),
      })),
    })),
  );
  for (const { bars, shares, counts } of edges) {
    expect(bars.length).toBeGreaterThan(1);
    expect(new Set(bars).size).toBe(1);
    expect(new Set(shares).size).toBe(1);
    expect(new Set(counts.map((count) => count.right)).size).toBe(1);
    expect(new Set(counts.map((count) => count.length)).size).toBeGreaterThan(1);
  }
}

/**
 * See the Missing heading of each stats table of the Columns page right-aligned,
 * above the share, as a number's heading is. `tables` is how many tables the
 * page holds: a viewer's one, a comparison's two.
 */
export async function expectMissingHeadingRight(grid: FrameLocator, tables: number): Promise<void> {
  const page = columnsPage(grid);
  await expect(page.getByRole("grid")).toHaveCount(tables);
  // Exact: a comparison's column details have the file names as headings, and a file name can hold the word.
  const heads = page.getByRole("columnheader", { name: "Missing", exact: true });
  await expect(heads).toHaveCount(tables);
  for (let at = 0; at < tables; at++) {
    await expect(heads.nth(at)).toHaveCSS("text-align", "right");
  }
}

/** The parts of a Columns page that each hold a stats table: a viewer's one, a comparison's two. */
const STATS_PARTS = ".columnssidepart, .columnstablepart";

/**
 * See a stats table taller than the Columns page scroll inside its part, so
 * the part's sideways scroll bar is in view with the page at its top: a mouse
 * with only a wheel reaches it without scrolling to the page's end. Scrolled
 * down to its end, every part is at its end: a comparison's two parts scroll
 * down together, so a slot still faces its partner, also where only one of
 * them scrolls sideways. Gives which parts scroll sideways.
 */
export async function expectStatsScrollInView(grid: FrameLocator): Promise<boolean[]> {
  const page = grid.locator(".columnspage");
  const parts = page.locator(STATS_PARTS);
  const placed = await page.evaluate((drawn, selector) => {
    drawn.scrollTop = 0;
    const bottom = drawn.getBoundingClientRect().bottom;
    return [...drawn.querySelectorAll<HTMLElement>(selector)].map((part) => ({
      inView: part.getBoundingClientRect().bottom <= bottom + 0.5,
      sideways: part.scrollWidth > part.clientWidth,
      down: part.scrollHeight > part.clientHeight,
    }));
  }, STATS_PARTS);
  expect(placed.length).toBeGreaterThan(0);
  expect(placed.every((part) => part.inView && part.down)).toBe(true);
  expect(placed.some((part) => part.sideways)).toBe(true);
  await parts.first().evaluate((part) => {
    part.scrollTop = part.scrollHeight;
  });
  const ends = (): Promise<{ atEnd: boolean; top: number }[]> =>
    parts.evaluateAll((all) =>
      all.map((part) => ({
        atEnd: part.scrollTop + part.clientHeight >= part.scrollHeight - 1,
        top: Math.round(part.scrollTop),
      })),
    );
  await expect.poll(async () => (await ends()).every((part) => part.atEnd)).toBe(true);
  expect(new Set((await ends()).map((part) => part.top)).size).toBe(1);
  // Each part keeps the same room, whether or not it scrolls sideways.
  const rooms = await parts.evaluateAll((all) => all.map((part) => part.clientHeight));
  expect(new Set(rooms).size).toBe(1);
  return placed.map((part) => part.sideways);
}

/** Where a stats part's stuck cells are after a scroll down and right, as `expectFixedHeading` reads them. */
type Stuck = {
  /** The top of the header cell at the part's middle, less the part's inside top. */
  headTop: number;
  /** The COLUMN header cell's left and top, less the part's inside left and top. */
  corner: { left: number; top: number };
  /** Each body row's column-name cell's left, less the part's inside left. */
  names: number[];
  /** The index of the header cell at the part's middle. */
  heading: number;
  /** Whether a point in that header cell, the corner and a name cell finds that cell, not one under it. */
  onTop: boolean[];
  /** The alpha of each stuck cell's background: 1 is opaque. */
  alphas: number[];
  /**
   * Where the text of the COLUMN header cell and of each column-name cell
   * starts, less where the path above the table starts: its browse button's
   * glyph, or else its text.
   */
  fromPath: number[];
  /** Each part's scroll down and scroll right. */
  scrolls: { top: number; left: number }[];
};

/**
 * See each stats table's fixed heading, frozen at B2 (spec *columns page*,
 * stories 10 to 15; spec *fixed heading stays*): each part in turn is scrolled
 * down and right. Its header row's top is then at the part's top, and each
 * row's column-name cell and the COLUMN header cell have the same left as
 * before the scroll, at the part's left edge, so no cell that scrolls shows
 * at their left. Their text starts at the x of the path above the table. The
 * stuck cells are opaque and on top of the cells that scroll under them, and
 * the header's bottom rule, the column name's rule and the stuck column's right
 * rule still draw. In a comparison the other part scrolls down and sideways
 * with it. Every part must be wider and taller than its room. Seen in the dark
 * theme the suite starts in, then in Light Modern; the theme is reset after.
 */
export async function expectFixedHeading(window: Page, grid: FrameLocator): Promise<void> {
  await fixedHeadingIn(window, grid);
  userSettings({ "workbench.colorTheme": "Default Light Modern" });
  try {
    await expect
      .poll(() => grid.locator("body").evaluate((body) => body.classList.contains("vscode-light")))
      .toBe(true);
    await fixedHeadingIn(window, grid);
  } finally {
    userSettings();
  }
}

/**
 * Where the stuck cells of the stats part `scrolled` are now (`Stuck`), with
 * `pathStart` the left of the path text above it (`pathTextStart`). It runs in
 * the tab, so it uses nothing from outside it.
 */
function stuckIn(scrolled: HTMLElement, pathStart: number): Stuck {
  const inside = scrolled.getBoundingClientRect();
  const top = inside.top + scrolled.clientTop;
  const left = inside.left + scrolled.clientLeft;
  const corner = scrolled.querySelector<HTMLElement>("thead th")!;
  const middle = left + scrolled.clientWidth / 2;
  const headings = [...scrolled.querySelectorAll<HTMLElement>("thead th")];
  const heading = headings.find(
    (cell) =>
      cell.getBoundingClientRect().left <= middle && cell.getBoundingClientRect().right > middle,
  )!;
  const names = [...scrolled.querySelectorAll<HTMLElement>("tbody tr > td:first-child")];
  const name = names[6]!;
  const finds = (cell: HTMLElement, x = cell.getBoundingClientRect().left + 4): boolean => {
    const box = cell.getBoundingClientRect();
    const hit = document.elementFromPoint(x, box.top + box.height / 2);
    return hit !== null && cell.contains(hit);
  };
  const alpha = (cell: HTMLElement): number => {
    const parts = getComputedStyle(cell)
      .backgroundColor.match(/[\d.]+/g)!
      .map(Number);
    return parts.length === 4 ? parts[3]! : 1;
  };
  return {
    headTop: Math.round(heading.getBoundingClientRect().top - top),
    corner: {
      left: Math.round(corner.getBoundingClientRect().left - left),
      top: Math.round(corner.getBoundingClientRect().top - top),
    },
    names: names.map((cell) => Math.round(cell.getBoundingClientRect().left - left)),
    heading: headings.indexOf(heading),
    onTop: [finds(heading, middle), finds(corner), finds(name)],
    alphas: [corner, heading, name].map(alpha),
    fromPath: [corner, ...names].map((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return Math.round(range.getBoundingClientRect().left - pathStart);
    }),
    scrolls: [...document.querySelectorAll<HTMLElement>(".columnssidepart, .columnstablepart")].map(
      (each) => ({ top: Math.round(each.scrollTop), left: Math.round(each.scrollLeft) }),
    ),
  };
}

/** `expectFixedHeading` in the theme the tab has now. */
async function fixedHeadingIn(window: Page, grid: FrameLocator): Promise<void> {
  const parts = grid.locator(STATS_PARTS);
  const count = await parts.count();
  expect(count).toBeGreaterThan(0);
  for (let at = 0; at < count; at += 1) {
    const part = parts.nth(at);
    // Half a row past a row's edge, so no rule of a row under the header is
    // near the header's rule.
    await parts.evaluateAll(async (all) => {
      for (const each of all) {
        each.scrollTop = 0;
        each.scrollLeft = 0;
      }
      // The scroll events of the reset come first: each copies its part's top to the other.
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    });
    const pathBox = await part.evaluateHandle(pathBoxOf);
    const pathStart = await pathBox.evaluate(pathTextStart);
    const read = (): Promise<Stuck> => part.evaluate(stuckIn, pathStart);
    const before = await read();
    await parts.evaluateAll((all, at) => {
      const scrolled = all[at]!;
      const row = scrolled.querySelector("tbody tr")!.getBoundingClientRect().height;
      scrolled.scrollTop = Math.round(3.5 * row);
      scrolled.scrollLeft = 120;
    }, at);
    // A comparison's other part follows on the next scroll event, down and
    // sideways: the two parts share one sideways offset (ADR-0021).
    await expect
      .poll(async () => {
        const scrolls = (await read()).scrolls;
        return [
          new Set(scrolls.map((each) => each.top)).size,
          new Set(scrolls.map((each) => each.left)).size,
        ];
      })
      .toEqual([1, 1]);
    const stuck = await read();
    expect(stuck.scrolls[at]!.top).toBeGreaterThan(0);
    expect(stuck.scrolls[at]!.left).toBeGreaterThan(0);
    expect(stuck.headTop).toBe(0);
    // At the part's left edge, before the scroll and after it.
    expect(before.corner.left).toBe(0);
    expect(before.names.every((left) => left === 0)).toBe(true);
    expect(stuck.corner).toEqual({ left: 0, top: 0 });
    expect(stuck.names).toEqual(before.names);
    // The text starts at the x of the path above the table.
    expect(before.fromPath.every((x) => x === 0)).toBe(true);
    expect(stuck.fromPath).toEqual(before.fromPath);
    expect(stuck.onTop).toEqual([true, true, true]);
    expect(stuck.alphas).toEqual([1, 1, 1]);
    // The rules: the header's bottom one, a stuck column name's bottom one,
    // and the right one of the stuck column, which the cells scroll under.
    const corner = part.locator("thead th").first();
    const name = part.locator("tbody tr > td:first-child").nth(6);
    // Each cell's rule is read in its own colour: the header row is on the
    // grid's frame rules, and the name cells keep the panel's border.
    const inkOf = async (cell: Locator, edge: "borderBottomColor" | "borderRightColor") =>
      inkOnScreen(window, cell, await cell.evaluate((one, prop) => getComputedStyle(one)[prop], edge));
    const heading = part.locator("thead th").nth(stuck.heading);
    expect(
      await inkAcross(window, heading, "bottom", await inkOf(heading, "borderBottomColor")),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await inkAcross(window, name, "bottom", await inkOf(name, "borderBottomColor")),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await inkAcross(window, name, "right", await inkOf(name, "borderRightColor")),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await inkAcross(window, corner, "right", await inkOf(corner, "borderRightColor")),
    ).toBeGreaterThanOrEqual(1);
  }
}

/**
 * Narrow the window from `ROOMY_BAR` 12 pixels at a time, to the bar's first
 * step, and see the page switch drop its words there, before the tools drop
 * theirs (spec *summary page*, user story 10, ADR-0062): the switch its icons
 * alone, each tab named by its tooltip, and every other group's words still on
 * the bar. The viewer and the comparison step the bar by one code (`room.ts`).
 */
export async function expectSwitchWordsGoFirst(
  app: ElectronApplication,
  window: Page,
  grid: FrameLocator,
): Promise<void> {
  await resize(app, window, ROOMY_BAR);
  await expect.poll(() => barStageOf(grid)).toBe("full");
  let width = ROOMY_BAR;
  let says = await barSays(grid);
  while (says.stage === "full") {
    width -= 12;
    expect(width, "the bar leaves its full step").toBeGreaterThan(300);
    await resize(app, window, width);
    says = await barSays(grid);
  }
  expect(says.stage, `at ${width}px`).toBe("pages");
  expect(says.pages).toBe("");
  expectBarWords(says, says.columns, `at ${width}px`);
  for (const page of ["Rows", "Columns"] as const) {
    await expect(pageTab(grid, page)).toBeVisible();
    await expect(pageTab(grid, page)).not.toHaveAttribute("title");
  }
}

/** A stats row's Missing where no value is missing, as the user reads it: the count, then 0%. */
export const NONE_MISSING = /^0\s*0%$/;

/** A stats table's headings, in order, as Cmd+C copies them: one line, a tab between each. */
export const STATS_HEADINGS = [
  "Column",
  "Type",
  "Sum",
  "Distinct",
  "Length",
  "Min",
  "Max",
  "Mean",
  "Missing",
  "Median",
  "Std dev",
].join("\t");

/**
 * See a stats table's row say `cells`: the column's name, type, sum,
 * distinct, length, min, max, mean, missing, median and std dev, each as the
 * user reads it.
 */
export async function expectStatsRow(
  grid: FrameLocator,
  table: Locator,
  column: string,
  cells: readonly (string | RegExp)[],
): Promise<void> {
  await expect(statsTableRow(grid, table, column).getByRole("gridcell")).toHaveText([...cells], {
    useInnerText: true,
  });
}

/**
 * See the Columns page shown at the column `column`, as a type click or *Show
 * in Columns* opens it (ADR-0114): the page's tab lit, the active cell on the
 * name cell of `column` in the first of `tables`, and its [[column details]] open.
 */
export async function expectShownInColumns(
  grid: FrameLocator,
  tables: readonly Locator[],
  column: string,
): Promise<void> {
  await expect(pageTab(grid, "Columns")).toHaveAttribute("aria-selected", "true");
  // The active cell is on the column's name cell, in the first table only.
  for (const table of tables) {
    await expect
      .poll(() => statsSelected(table))
      .toEqual(table === tables[0] ? oneStatsCell(`${column}/Column`) : NO_STATS_CELL);
  }
  await expect(columnDetails(grid, column)).toBeVisible();
}

/**
 * See every stats row of the Columns page counted: `columns` rows have their
 * stats (a comparison counts both sides), and no row shows its pending marks.
 * The page has no progress line, so this is how a check waits for the stats.
 */
export async function expectStatsCounted(grid: FrameLocator, columns: number): Promise<void> {
  const page = columnsPage(grid);
  await expect(page.locator('tbody tr[aria-busy="false"]')).toHaveCount(columns);
  await expect(page.locator('tr[aria-busy="true"]')).toHaveCount(0);
}

/**
 * See the Columns page hold only its stats tables and the column details, in
 * a viewer as in a comparison: its first content is a stats table's header
 * row, and it has no heading but the column details' groups, no facts, no
 * counts band, no side names, no counted or progress line and no copy buttons.
 */
export async function expectOnlyStats(grid: FrameLocator): Promise<void> {
  const page = columnsPage(grid);
  await expect(page).toHaveText(/^\s*Column\s+Type\s+Sum\s+Distinct/i, { useInnerText: true });
  // The only headings are the groups of the column details.
  await expect(page.getByRole("heading")).toHaveCount(
    await page.getByRole("region").getByRole("heading").count(),
  );
  await expect(page.getByRole("list")).toHaveCount(0);
  await expect(page.getByText(/counted|rows? differ|Matched by|Rules:|· stats of/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Copy|Show the rows)/ })).toHaveCount(0);
  await expect(page.getByTestId(/^(facts|counted|progress|copied)$/)).toHaveCount(0);
  const tops = await page
    .getByRole("grid")
    .evaluateAll((tables) => tables.map((table) => Math.round(table.getBoundingClientRect().top)));
  const top = await page.evaluate((drawn) => Math.round(drawn.getBoundingClientRect().top));
  expect(tops.length).toBeGreaterThan(0);
  expect(new Set([top, ...tops]).size).toBe(1);
}

/**
 * See the tab on `page`: its tab on the switch is selected and the other is
 * not, and the Columns page shows only while it is on. The filter row stays on
 * both pages. `rows` is a cell the Rows page shows.
 */
export async function expectOnPage(
  grid: FrameLocator,
  page: TabPage,
  rows: Locator,
): Promise<void> {
  const other: TabPage = page === "Rows" ? "Columns" : "Rows";
  await expect(pageTab(grid, page)).toHaveAttribute("aria-selected", "true");
  await expect(pageTab(grid, other)).toHaveAttribute("aria-selected", "false");
  if (page === "Columns") {
    await expect(columnsPage(grid)).toBeVisible();
    await expect(rows).toBeHidden();
  } else {
    await expect(columnsPage(grid)).toBeHidden();
    await expect(rows).toBeVisible();
  }
  await expect(grid.getByRole("textbox", { name: "Filter" })).toBeVisible();
}

/** Each control in the bar, by its name: where it is, and whether it is off. */
async function barControlsNow(grid: FrameLocator): Promise<Record<string, string>> {
  return grid.locator(".bar").evaluate((bar) =>
    Object.fromEntries(
      Array.from(bar.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input"))
        .filter((control) => control.getClientRects().length > 0)
        .map((control) => {
          const box = control.getBoundingClientRect();
          const name = control.getAttribute("aria-label") ?? control.textContent ?? "";
          return [name, `${Math.round(box.x)},${Math.round(box.width)} off=${control.disabled}`];
        }),
    ),
  );
}

/**
 * Change from the Rows page to the Columns page and back, and see that nothing
 * in the bar moves (spec *one bar*, stories 45 to 47). On the Columns page, the
 * controls `rowsOnly` names are dim in their place, with the hover card *On the
 * Rows page*; the controls `stepping` names (the difference arrows) stay in
 * their place, and can go on or off, as they step through other things on that
 * page; every other control is as it was on the Rows page. Back on Rows, all
 * are as they were. `rows` is a cell the Rows page shows. The viewer and the
 * comparison draw the bar by one function (parity).
 */
export async function expectBarStaysOnColumns(
  window: Page,
  grid: FrameLocator,
  rows: Locator,
  rowsOnly: readonly string[],
  stepping: readonly string[] = [],
): Promise<void> {
  // Where each control is, and whether it is off, less the off of `stepping`.
  const barNow = async (): Promise<Record<string, string>> =>
    Object.fromEntries(
      Object.entries(await barControlsNow(grid)).map(([name, at]) => [
        name,
        stepping.includes(name) ? at.replace(/ off=\w+$/, "") : at,
      ]),
    );
  const onRows = await barNow();
  for (const name of rowsOnly) {
    expect(Object.keys(onRows), `${name} in the bar`).toContain(name);
  }
  expect(onRows["Go to column"], "Go to column on the Rows page").toMatch(/off=false$/);
  await pickPage(window, grid, "Columns");
  await expectOnPage(grid, "Columns", rows);
  const dimmed = Object.fromEntries(
    Object.entries(onRows).map(([name, at]) => [
      name,
      rowsOnly.includes(name) ? at.replace(/off=\w+$/, "off=true") : at,
    ]),
  );
  // The Columns tab is now the lit one, which is not a move.
  const unlit = (controls: Record<string, string>): Record<string, string> =>
    Object.fromEntries(
      Object.entries(controls).filter(([name]) => name !== "Rows" && name !== "Columns"),
    );
  await expect.poll(async () => unlit(await barNow())).toEqual(unlit(dimmed));
  const card = grid.getByRole("tooltip");
  for (const name of rowsOnly) {
    const control = grid.locator(".bar").getByRole("button", { name, exact: true });
    await expect(control).not.toHaveAttribute("title");
    // The page as it lays out can stop the card's wait, as a resize does for
    // each bar card: the pointer then comes onto the control again.
    await expect(async () => {
      await pageTab(grid, "Columns").hover();
      await control.hover();
      await expect(card.getByText(name, { exact: true })).toBeVisible({
        timeout: HOVER_WAIT + 1500,
      });
    }).toPass();
    await expect(card.getByText("On the Rows page.", { exact: true })).toBeVisible();
    // A press does nothing: the page stays, and Go to column opens no panel.
    await control.click({ force: true });
    await expectOnPage(grid, "Columns", rows);
    await expect(grid.getByRole("dialog", { name })).toHaveCount(0);
  }
  await pickPage(window, grid, "Rows");
  await expectOnPage(grid, "Rows", rows);
  await expect.poll(async () => unlit(await barNow())).toEqual(unlit(onRows));
}

/**
 * Click `page`'s tab on the page switch. The switch is at the bar's left, under
 * the editor's tab, whose VS Code hover can cover it (`leaveEditorTab`).
 */
export async function pickPage(window: Page, grid: FrameLocator, page: TabPage): Promise<void> {
  await leaveEditorTab(window);
  await pageTab(grid, page).click();
}

/**
 * Move the pointer out of the editor's tab, and wait until its VS Code hover
 * closes. The pointer goes to the left end of the side bar's title, where
 * nothing has a hover. At the middle of the side bar, the pointer can be on
 * an Explorer file. The path hover of that file then stays open.
 */
export async function leaveEditorTab(window: Page): Promise<void> {
  await window.locator(".part.sidebar > .title").hover({ position: { x: 4, y: 4 } });
  await expect(window.locator(".context-view .hover-contents")).toBeHidden();
}

/**
 * See the page switch at the left end of the bar, with its two pages, Rows
 * selected, and one Tab stop. Then move between the pages by keys, as a
 * keyboard user does: the arrow keys move the focus along the switch, and Enter
 * or Space shows the page that has the focus, and the focus stays on its tab.
 * The tab is left on Rows. The viewer and the comparison draw the switch by
 * one function (parity).
 */
export async function expectPageSwitchKeys(
  window: Page,
  grid: FrameLocator,
  rows: Locator,
): Promise<void> {
  const placed = await grid.locator(".bar").evaluate((bar) => {
    const first = bar.firstElementChild!;
    const style = getComputedStyle(bar);
    return {
      first: first.getAttribute("role"),
      inset: Math.round(
        first.getBoundingClientRect().left -
          bar.getBoundingClientRect().left -
          parseFloat(style.paddingLeft),
      ),
    };
  });
  expect(placed).toEqual({ first: "tablist", inset: 0 });
  await expect(pageSwitch(grid).getByRole("tab")).toHaveText(["Rows", "Columns"], {
    useInnerText: true,
  });
  await expectOnPage(grid, "Rows", rows);
  await expect(pageTab(grid, "Rows")).toHaveAttribute("tabindex", "0");
  await expect(pageTab(grid, "Columns")).toHaveAttribute("tabindex", "-1");

  await pageTab(grid, "Rows").focus();
  await window.keyboard.press("ArrowRight");
  await expect(pageTab(grid, "Columns")).toBeFocused();
  // The focus moved, and the page did not.
  await expectOnPage(grid, "Rows", rows);
  await window.keyboard.press("Enter");
  await expectOnPage(grid, "Columns", rows);
  await expect(pageTab(grid, "Columns")).toBeFocused();
  await window.keyboard.press("ArrowLeft");
  await expect(pageTab(grid, "Rows")).toBeFocused();
  await window.keyboard.press("Space");
  await expectOnPage(grid, "Rows", rows);
  await expect(pageTab(grid, "Rows")).toBeFocused();
}

/**
 * How a test chooses a page that then gets the focus (`PageChoice`): a click
 * on its tab (`pointer`), or the *Switch Page* key (`command`).
 */
export type PageChoiceBy = Exclude<PageChoice, "tab-key">;

/** Each way that gives the chosen page the focus, for one test of each. */
export const PAGE_CHOICES: readonly PageChoiceBy[] = ["pointer", "command"];

/**
 * Open `TALL_STATS_CSV` in a viewer from the explorer's menu, and give the
 * tab when its grid shows.
 */
export async function openTallStats(window: Page): Promise<FrameLocator> {
  writeFileSync(join(WORKSPACE, "tall-stats.csv"), TALL_STATS_CSV);
  await runCommand(window, "Refresh Explorer");
  await explorerMenu(window, "tall-stats.csv", "Open with Captain Grid");
  const grid = activeWebview(window);
  await expect(grid.getByTestId("column-header").filter({ hasText: "c01" })).toBeVisible();
  return grid;
}

/**
 * A page chosen `by` a click on its tab or a page command gets the focus
 * (CONTEXT.md, Columns page). That focus is not [[keyboard focus]]: no focus
 * ring, and no hover card opens. The tab is open on `TALL_STATS_CSV`, on each
 * side in a comparison. A click on the cell `1` of the grid `nth`, and ↓, make
 * `2` its active cell. On Columns, the left stats table of `tables` takes the
 * focus, and ↓ moves the selected row of each table. Back on Rows, the grid
 * `nth` takes the focus with `2` still its active cell, and ↓ moves it to `3`.
 * The viewer and the comparison show a page by one route (parity).
 */
export async function expectPageChoiceFocus(
  window: Page,
  grid: FrameLocator,
  tables: readonly Locator[],
  { nth = 0, by = "pointer" }: { nth?: number; by?: PageChoiceBy } = {},
): Promise<void> {
  const choose = async (page: TabPage): Promise<void> => {
    if (by === "command") {
      await window.keyboard.press(SWITCH_PAGE);
    } else {
      await pickPage(window, grid, page);
      // The pointer goes, so a card that opens is the focus's own.
      await leaveEditorTab(window);
    }
    await expectNoCardPastTheWait(grid, grid.getByRole("tooltip"));
  };
  const box = grid.getByRole("grid").nth(nth);
  await grid.getByRole("gridcell", { name: "1", exact: true }).nth(nth).click();
  await expect.poll(() => pointedAt(grid, nth)).toBe("1");
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => pointedAt(grid, nth)).toBe("2");
  await leaveEditorTab(window);

  await choose("Columns");
  await expect(tables[0]!).toBeFocused();
  await expect(tables[0]!).not.toHaveClass(/\bfocused\b/);
  for (const table of tables) {
    await expect
      .poll(() => statsSelected(table))
      .toEqual(table === tables[0] ? oneStatsCell("c01/Column") : NO_STATS_CELL);
  }
  await window.keyboard.press("ArrowDown");
  for (const table of tables) {
    await expect
      .poll(() => statsSelected(table))
      .toEqual(table === tables[0] ? oneStatsCell("c02/Column") : NO_STATS_CELL);
  }

  await choose("Rows");
  await expect(box).toBeFocused();
  await expect(box).not.toHaveClass(/\bfocused\b/);
  await expect.poll(() => pointedAt(grid, nth)).toBe("2");
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => pointedAt(grid, nth)).toBe("3");
}

/**
 * Back on Rows by a click on its tab, a grid with no active cell makes the
 * first cell seen its active cell, as on open, so ↓ moves from it at once.
 * The tab is open on `TALL_STATS_CSV`, and the left grid has the focus with
 * no active cell (`clearOpenSelection`). The same in a viewer and in a
 * comparison (parity).
 */
export async function expectRowsClickStartsFresh(window: Page, grid: FrameLocator): Promise<void> {
  await pickPage(window, grid, "Columns");
  await pickPage(window, grid, "Rows");
  await expect(grid.getByRole("grid").nth(0)).toBeFocused();
  await expect.poll(() => pointedAt(grid)).toBe("1");
  await window.keyboard.press("ArrowDown");
  await expect.poll(() => pointedAt(grid)).toBe("2");
}

/** *Switch Page*'s key (ADR-0093): Ctrl+Alt+P, ⌥⌘P on a Mac. */
export const SWITCH_PAGE = "ControlOrMeta+Alt+p";

/** A card's words for *Switch Page*'s key, as Linux and Windows or a Mac write it. */
const SWITCH_PAGE_SAID = /Keys: (Ctrl\+Alt\+P|⌥⌘P)\./;

/**
 * See the pages' key and cards (ADR-0093): Ctrl+Alt+P (⌥⌘P) shows the other
 * page, each way, from the grid and from the filter box, which a key of the
 * tab does not type into. Ctrl+1 (⌘1) is VS Code's again: it does not change
 * the page. Each page's tab has a hover card by the one card rule that names
 * the key, no browser tooltip, and its name as before. `rows` is a cell of the
 * grid, which a click gives the focus. The viewer and the comparison bind the
 * key and draw the cards by one code (parity).
 */
export async function expectPageKeys(
  window: Page,
  grid: FrameLocator,
  rows: Locator,
): Promise<void> {
  await rows.click();
  await window.keyboard.press(SWITCH_PAGE);
  await expectOnPage(grid, "Columns", rows);
  // The old key of the Rows page focuses the first editor group, where the tab is.
  await window.keyboard.press("ControlOrMeta+1");
  await expectOnPage(grid, "Columns", rows);
  await window.keyboard.press(SWITCH_PAGE);
  await expectOnPage(grid, "Rows", rows);
  const box = grid.getByRole("textbox", { name: "Filter" });
  for (const page of ["Columns", "Rows"] as const) {
    await box.focus();
    await window.keyboard.press(SWITCH_PAGE);
    await expectOnPage(grid, page, rows);
    await expect(box).toHaveValue("");
  }
  await expectPageCards(window, grid);
}

/**
 * Each page's tab has a hover card by the one card rule that names the key of
 * *Switch Page*, no browser tooltip, and its name as before: in a tab and in a
 * notebook's output, drawn by one code (parity).
 */
export async function expectPageCards(window: Page, grid: FrameLocator): Promise<void> {
  for (const page of ["Rows", "Columns"] as const) {
    const tab = pageTab(grid, page);
    await expect(tab).not.toHaveAttribute("title");
    // The switch is under the editor's tab, whose VS Code hover can cover it.
    await leaveEditorTab(window);
    const card = await hoverCardOf(grid, tab, page);
    await expect(card).toContainText(/Shows the (rows|stats) of /);
    await expect(card).toContainText(SWITCH_PAGE_SAID);
    await expect(tab).toHaveAccessibleName(page);
  }
}

/**
 * See Go to column's key and card (ADR-0093): Ctrl+G (⌘G) opens its search
 * with the cursor in it, from the grid and from the filter box, which the key
 * does not type into. On the Columns page, where Go to column is dim, the key
 * opens nothing. Its hover card by the one card rule names the key, with no
 * browser tooltip. `rows` is a cell of the grid, which a click gives the
 * focus. The viewer and the comparison draw it by one code (parity).
 */
export async function expectGoToKey(
  window: Page,
  grid: FrameLocator,
  rows: Locator,
): Promise<void> {
  const goTo = grid.getByRole("button", { name: "Go to column", exact: true });
  const panel = grid.getByRole("dialog", { name: "Go to column" });
  const search = panel.getByRole("textbox", { name: "Column name" });
  await rows.click();
  await window.keyboard.press("ControlOrMeta+g");
  await expect(search).toBeFocused();
  await search.press("Escape");
  await expect(panel).toBeHidden();
  const box = grid.getByRole("textbox", { name: "Filter" });
  await box.focus();
  await window.keyboard.press("ControlOrMeta+g");
  await expect(search).toBeFocused();
  await expect(box).toHaveValue("");
  await search.press("Escape");
  await expect(panel).toBeHidden();

  await expect(goTo).not.toHaveAttribute("title");
  const card = await hoverCardOf(grid, goTo, "Go to column");
  await expect(card).toContainText("Finds a column by name and brings it into view.");
  await expect(card).toContainText(/Keys: (Ctrl\+G|⌘G)\./);
  await expect(goTo).toHaveAccessibleName("Go to column");

  await pickPage(window, grid, "Columns");
  await expectOnPage(grid, "Columns", rows);
  // The Columns tab, just clicked, has the focus.
  await window.keyboard.press("ControlOrMeta+g");
  await expectOnPage(grid, "Columns", rows);
  await expect(panel).toHaveCount(0);
  await pickPage(window, grid, "Rows");
  await expectOnPage(grid, "Rows", rows);
}

/**
 * See the keys of *Read as*, *Refresh* and Save as (ADR-0093), each as a click
 * does. Ctrl+E (⌘E) opens *Read as* with the focus in it. A second press
 * closes it, as a second click does. Ctrl+R (⌘R) reads again a file that
 * `touch` has changed, so the tag `tag` goes. Ctrl+S (⌘S), from the filter
 * box, opens the Save as panel. Each control's hover card names its key. `rows` is a cell of the
 * grid, which a click gives the focus. The viewer and the comparison draw it
 * by one code (parity).
 */
export async function expectReadKeys(
  window: Page,
  grid: FrameLocator,
  rows: Locator,
  touch: () => void,
  tag: string,
): Promise<void> {
  const readAs = grid.getByRole("button", { name: "Read as", exact: true });
  const options = grid.locator(".profile");
  await rows.click();
  await window.keyboard.press("ControlOrMeta+e");
  await expect(options).toBeVisible();
  await expect(readAs).toHaveAttribute("aria-expanded", "true");
  await expect(options.locator(":focus")).toHaveCount(1);
  // The second press, from the field it focused, closes it.
  await window.keyboard.press("ControlOrMeta+e");
  await expect(options).toBeHidden();
  await expect(readAs).toHaveAttribute("aria-expanded", "false");
  await expect(readAs).toBeFocused();
  // And from the grid, as from the field.
  await rows.click();
  await window.keyboard.press("ControlOrMeta+e");
  await expect(options).toBeVisible();
  await expect(options.locator(":focus")).toHaveCount(1);
  await rows.click();
  await window.keyboard.press("ControlOrMeta+e");
  await expect(options).toBeHidden();
  const readCard = await hoverCardOf(grid, readAs, "Read as");
  await expect(readCard).toContainText(/Keys: (Ctrl\+E|⌘E)\./);

  const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
  const said = grid.locator(".bar .readingtag");
  touch();
  await expect(said).toHaveText(tag, { useInnerText: true });
  const refreshCard = await hoverCardOf(grid, refresh, "Refresh");
  await expect(refreshCard).toContainText(/Keys: (Ctrl\+R|⌘R)\./);
  await rows.click();
  await window.keyboard.press("ControlOrMeta+r");
  await expect(said).toHaveCount(0);
  await expect(refresh).toBeEnabled();

  const panel = savePanel(grid);
  const saveCard = await hoverCardOf(grid, saveAsIcon(grid), "Save as");
  await expect(saveCard).toContainText(/Keys: (Ctrl\+S|⌘S)\./);
  const box = grid.getByRole("textbox", { name: "Filter" });
  await box.focus();
  await window.keyboard.press("ControlOrMeta+s");
  await expect(panel).toBeVisible();
  await expect(box).toHaveValue("");
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
}

/** The Save as icon at the bar's right end, by its name for a screen reader. */
export function saveAsIcon(grid: FrameLocator): Locator {
  return grid.getByRole("button", { name: "Save as…", exact: true });
}

/** The Save as icon's hover card. */
function saveAsCard(grid: FrameLocator): Locator {
  return grid.getByRole("tooltip").filter({ hasText: "Save as" });
}

/** The Save as panel the icon opens. */
export function savePanel(grid: FrameLocator): Locator {
  return grid.getByRole("dialog", { name: "Save as", exact: true });
}

/** The Save as panel's *What goes in* list. */
function saveLines(grid: FrameLocator): Locator {
  return savePanel(grid).getByRole("list", { name: "What goes in" });
}

/** The fade at the bottom of the Save as panel's list, which shows while more is below. */
function saveFade(grid: FrameLocator): Locator {
  return savePanel(grid).locator(".savefade");
}

/** Tab once from the last *Format* choice of the open Save as panel. */
async function tabFromFormat(window: Page, grid: FrameLocator): Promise<void> {
  await savePanel(grid).getByRole("radio", { checked: true }).last().focus();
  await window.keyboard.press("Tab");
}

/**
 * See that the open Save as panel's list is longer than about six lines, and
 * stops there (spec *the Save as panel stays short*, user stories 9–19): it
 * scrolls inside the panel, *Save…* is in view, the fade shows until the keys
 * scroll it to its end, and Tab stops on it. In a tab shorter than the panel,
 * the panel stops at the tab's bottom, and *Save…* is still in view.
 */
export async function expectSaveListCut(
  app: ElectronApplication,
  window: Page,
  grid: FrameLocator,
): Promise<void> {
  const panel = savePanel(grid);
  const lines = saveLines(grid);
  const save = panel.getByRole("button", { name: "Save…" });
  await expect(lines).not.toContainText("Counting…");
  const list = await lines.evaluate((ul) => ({
    cut: ul.scrollHeight > ul.clientHeight,
    height: ul.clientHeight,
    // The shortest line is one line high.
    line: Math.min(...Array.from(ul.children, (each) => each.getBoundingClientRect().height)),
  }));
  expect(list.cut, "the list scrolls inside the panel").toBe(true);
  expect(list.height / list.line, "the list stops at about six lines").toBeGreaterThan(5.5);
  expect(list.height / list.line, "the list stops at about six lines").toBeLessThan(7.5);
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(saveFade(grid)).toBeVisible();

  const scrolled = () => lines.evaluate((ul) => ul.scrollTop);
  await tabFromFormat(window, grid);
  await expect(lines).toBeFocused();
  await window.keyboard.press("ArrowDown");
  await expect.poll(scrolled).toBeGreaterThan(0);
  await window.keyboard.press("PageDown");
  await window.keyboard.press("End");
  await expect(saveFade(grid)).toBeHidden();
  await window.keyboard.press("Home");
  await expect(saveFade(grid)).toBeVisible();

  // A tab whose bottom cuts the list at half its height: shorter than the panel,
  // but tall enough for the panel's other parts. The 4 is the gap the panel
  // keeps to the tab's bottom.
  const tooTall = await panel.evaluate(
    (box, listHeight) => box.getBoundingClientRect().bottom - listHeight / 2 + 4 - innerHeight,
    list.height,
  );
  expect(tooTall, "the panel fits the full tab").toBeLessThan(0);
  const [width, height] = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getSize(),
  );
  await resize(app, window, width, height + Math.floor(tooTall));
  await expect(panel).toBeVisible();
  await expect
    .poll(() => panel.evaluate((box) => box.getBoundingClientRect().bottom <= innerHeight))
    .toBe(true);
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => lines.evaluate((ul, before) => ul.clientHeight < before, list.height))
    .toBe(true);
}

/**
 * See that the open Save as panel's list fits: no fade, no empty space under
 * its lines, and Tab goes from *Format* past it to *Cancel* (spec *the Save as
 * panel stays short*, user stories 16, 19).
 */
export async function expectSaveListFits(window: Page, grid: FrameLocator): Promise<void> {
  const lines = saveLines(grid);
  await expect(lines).not.toContainText("Counting…");
  expect(await lines.evaluate((list) => list.scrollHeight - list.clientHeight)).toBe(0);
  await expect(saveFade(grid)).toBeHidden();
  await tabFromFormat(window, grid);
  await expect(savePanel(grid).getByRole("button", { name: "Cancel" })).toBeFocused();
}

/**
 * Point at `control` until its hover card, headed `heading`, shows, and give
 * the card: the tab may draw the bar again under the pointer, which closes it.
 */
async function hoverCardOf(
  grid: FrameLocator,
  control: Locator,
  heading: string,
): Promise<Locator> {
  const card = grid.getByRole("tooltip").filter({ has: grid.getByText(heading, { exact: true }) });
  await expect(async () => {
    await grid.locator(".middle").hover({ position: { x: 40, y: 40 } });
    await control.hover();
    await expect(card).toBeVisible({ timeout: (HOVER_WAIT + 1500) * PACE });
  }).toPass();
  return card;
}

/**
 * See that each of the bar's glyphs means one thing (spec *one bar*, stories
 * 33 to 38): the funnel in the filter box, at rest and with the focus, and on
 * nothing else; the magnifier on Go to column only; *Read as* its sliders
 * alone, with its label as its name; and the cards of *Read as* and *Refresh*
 * by the one card rule, a heading and one sentence of what each does, with no
 * browser tooltip.
 */
export async function expectBarGlyphs(grid: FrameLocator): Promise<void> {
  const box = grid.getByRole("textbox", { name: "Filter" });
  const funnel = grid.locator(".filterfield .filterfunnel");
  await expect(funnel).toBeVisible();
  await box.focus();
  await expect(funnel).toBeVisible();
  await box.blur();
  const readAs = grid.getByRole("button", { name: "Read as", exact: true });
  await expect(readAs).toHaveText("", { useInnerText: true });
  await expect(readAs).not.toHaveAttribute("title");
  // Each glyph drawn once in the bar and the filter box: none stands for two controls.
  const drawn = await grid.locator("body").evaluate(() => {
    const paths = (svg: Element | null | undefined): string => svg?.innerHTML ?? "";
    const funnelPaths = paths(document.querySelector(".filterfunnel"));
    const gotoPaths = paths(document.querySelector(".lensbutton.goto svg"));
    const readPaths = paths(document.querySelector(".lensbutton.options svg"));
    const all = [...document.querySelectorAll(".bar svg")].map(paths);
    const times = (wanted: string): number => all.filter((one) => one === wanted).length;
    return {
      distinct: new Set([funnelPaths, gotoPaths, readPaths]).size,
      funnel: times(funnelPaths),
      goto: times(gotoPaths),
    };
  });
  expect(drawn).toEqual({ distinct: 3, funnel: 1, goto: 1 });

  const readCard = await hoverCardOf(grid, readAs, "Read as");
  await expect(readCard).toContainText(/How (the|each) file is read/);
  await expect(readAs).toHaveAccessibleName("Read as");
  const refresh = grid.getByRole("button", { name: "Refresh", exact: true });
  await expect(refresh).not.toHaveAttribute("title");
  const refreshCard = await hoverCardOf(grid, refresh, "Refresh");
  await expect(refreshCard).toContainText(/Reads (the file|both files) again\./);
}

/**
 * See the Save as icon drawn after the bar's last control, in the bar's ink, with its card
 * *Save as* on a hover, and the panel open under it on a click, with its
 * formats, what goes in and *Save…*.
 */
export async function expectSaveAsIcon(grid: FrameLocator): Promise<void> {
  const icon = saveAsIcon(grid);
  await expect(icon).toBeVisible();
  const after = await grid.locator(".bar").evaluate((bar) => {
    const save = bar.querySelector<HTMLElement>(".saveas")!;
    const refresh = bar.querySelector<HTMLElement>('[aria-label="Refresh"]')!;
    return save.getBoundingClientRect().left - refresh.getBoundingClientRect().right;
  });
  expect(after).toBeGreaterThanOrEqual(0);
  // The glyph is in the bar's ink, not SVG's default black, which a dark
  // theme does not show.
  const inks = await icon.evaluate((button) => ({
    glyph: getComputedStyle(button.querySelector("path")!).fill,
    button: getComputedStyle(button).color,
  }));
  expect(inks.glyph).toBe(inks.button);
  const card = saveAsCard(grid);
  // A bar drawn again under the pointer closes the card: point at the icon anew.
  await expect(async () => {
    await grid.locator(".middle").hover({ position: { x: 40, y: 40 } });
    await icon.hover();
    await expect(card).toBeVisible({ timeout: (HOVER_WAIT + 1500) * PACE });
  }).toPass();
  await expect(card).toContainText("Saves the rows and columns the grid shows to a new file");
  // At the bar's right end the card keeps its full width, up to its 320 px
  // limit, and moves in to stay inside the tab (spec *one bar*, story 48).
  const placed = await card.evaluate((drawn) => ({
    width: drawn.getBoundingClientRect().width,
    right: drawn.getBoundingClientRect().right,
    tab: window.innerWidth,
  }));
  expect(placed.width).toBeGreaterThan(300);
  expect(placed.right).toBeLessThanOrEqual(placed.tab);
  await expect(icon).toHaveAccessibleName("Save as…");
  await icon.click();
  const panel = savePanel(grid);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("radiogroup", { name: "Format" })).toBeVisible();
  await expect(panel.getByRole("radio", { name: "CSV" })).toBeChecked();
  await expect(panel.getByRole("button", { name: "Save…" })).toBeEnabled();
  await expect(card).toBeHidden();
  const at = (await icon.boundingBox())!;
  const box = (await panel.boundingBox())!;
  const under = box.y - (at.y + at.height);
  expect(under).toBeGreaterThanOrEqual(0);
  // Its right edge at the icon's: the icon is at the bar's right end.
  expect(Math.abs(box.x + box.width - (at.x + at.width))).toBeLessThan(8);
  expect(under).toBeLessThan(12);
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel).toBeHidden();
  // The focus goes back to the icon, and opens no card (story 52).
  await expect(icon).toBeFocused();
  await expectNoCardPastTheWait(grid, card);
}

/**
 * Wait longer than the hover wait (`HOVER_WAIT`, 1000 ms), so a card that
 * would open has opened.
 */
function waitPastTheHoverWait(grid: FrameLocator): Promise<void> {
  return grid
    .owner()
    .page()
    .waitForTimeout(HOVER_WAIT + 400);
}

/** See that `card` stays hidden past the hover wait. */
async function expectNoCardPastTheWait(grid: FrameLocator, card: Locator): Promise<void> {
  await waitPastTheHoverWait(grid);
  await expect(card).toBeHidden();
}

/**
 * See the Save as icon's card say what the file holds (spec *one bar*, stories
 * 43 and 44): `holds` is its line for that, the counts in a viewer and *What the
 * grid shows.* in a comparison. Each hover draws the card anew from what the
 * grid shows now. Gives the card.
 */
export async function expectSaveAsHolds(grid: FrameLocator, holds: string): Promise<Locator> {
  let card: Locator | undefined;
  await expect(async () => {
    card = await hoverCardOf(grid, saveAsIcon(grid), "Save as");
    await expect(card).toContainText(holds, { timeout: 500 });
  }).toPass();
  return card!;
}

/**
 * See the Save as panel work by keys and close as a popover does: Enter on the
 * icon opens it on its first choice, Tab goes on to the format, an arrow key
 * moves the choice, Escape
 * closes it and gives the focus back to the icon, and a click outside closes it.
 */
export async function expectSaveAsKeys(window: Page, grid: FrameLocator): Promise<void> {
  const icon = saveAsIcon(grid);
  const panel = savePanel(grid);
  const card = saveAsCard(grid);
  // Tab onto the icon opens its card at once (story 55).
  await grid.getByRole("button", { name: "Refresh", exact: true }).focus();
  await window.keyboard.press("Tab");
  await expect(icon).toBeFocused();
  await expect(card).toBeVisible({ timeout: 250 * PACE });
  await window.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  await expect(panel.locator("input:checked").first()).toBeFocused();
  // A comparison's panel starts on its *What* choice; Tab goes on to the format.
  if ((await panel.getByRole("radiogroup").count()) > 1) {
    await window.keyboard.press("Tab");
  }
  await expect(panel.getByRole("radio", { name: "CSV" })).toBeFocused();
  await window.keyboard.press("ArrowRight");
  await expect(panel.getByRole("radio", { name: "Excel" })).toBeChecked();
  await expect(panel).toContainText(".xlsx · in ");
  await window.keyboard.press("ArrowRight");
  await expect(panel.getByRole("radio", { name: "Parquet" })).toBeChecked();
  await expect(panel).toContainText(".parquet · in ");
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(icon).toBeFocused();
  // Esc gives the focus back to the icon, and opens no card (story 52).
  await expectNoCardPastTheWait(grid, card);
  await window.keyboard.press("Space");
  await expect(panel).toBeVisible();
  await grid.locator(".middle").click({ position: { x: 40, y: 40 } });
  await expect(panel).toBeHidden();
}

/**
 * Save from the open Save as panel to `path`, typed into the workbench's own
 * save dialog (`files.simpleDialog.enable`) over the name it suggests, and see
 * the Saved notice say `said`.
 */
export async function saveTo(
  window: Page,
  grid: FrameLocator,
  path: string,
  said: string,
): Promise<void> {
  await savePanel(grid).getByRole("button", { name: "Save…" }).click();
  await expect(savePanel(grid)).toBeHidden();
  await answerSaveDialog(window, path);
  await expect(savedNotice(window, said)).toBeVisible({ timeout: 30_000 * PACE });
  // Neither Save nor the tab that takes the focus again after the dialog opens
  // the Save as card (stories 51 and 54).
  await expectNoCardPastTheWait(grid, saveAsCard(grid));
}

/**
 * Type `path` into the workbench's own save dialog (`files.simpleDialog.enable`)
 * over the name it suggests, and accept it. Where a file is at `path`, the
 * dialog asks whether to replace it, and the answer is yes.
 */
export async function answerSaveDialog(window: Page, path: string): Promise<void> {
  const dialog = window.locator(".quick-input-widget");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Save as");
  const box = dialog.getByRole("textbox");
  await expect(async () => {
    await box.fill(path);
    await expect(box).toHaveValue(path, { timeout: 2_000 * PACE });
    await box.press("Enter");
    const replace = window.getByRole("button", { name: "Replace", exact: true });
    await expect(dialog.or(replace)).toBeVisible({ timeout: 2_000 * PACE });
    if (await replace.isVisible()) {
      await replace.click();
    }
    await expect(dialog).toBeHidden({ timeout: 2_000 * PACE });
  }).toPass({ timeout: 20_000 * PACE });
}

/** What *Reveal* is called in the Saved notice on this system, as VS Code's own menus call it. */
const REVEAL =
  process.platform === "darwin"
    ? "Reveal in Finder"
    : process.platform === "win32"
      ? "Reveal in File Explorer"
      : "Open Containing Folder";

/**
 * See the Saved notice that says `said` offer *Open* and *Reveal* by this
 * system's name for it, and *Reveal* close it. Used by both specs (parity).
 */
export async function expectRevealed(window: Page, said: string): Promise<void> {
  const notice = savedNotice(window, said);
  await expect(notice.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  await notice.getByRole("button", { name: REVEAL, exact: true }).click();
  await expect(notice).toBeHidden();
}

/**
 * VS Code's time for an information notice (`NotificationsToasts.PURGE_TIMEOUT`,
 * 10 seconds): it hides the notice after this time, but not while the pointer
 * is on it or the window does not have the focus.
 */
const NOTICE_TIME = 10_000;

/**
 * See the Saved notice that says `said` keep *Open* and *Reveal* and stay
 * past VS Code's time while the pointer is on it, then go away after that
 * time with the pointer away from it (spec *one bar*, stories 57 to 59). Used
 * by both specs (parity).
 */
export async function expectSavedNoticeGoes(window: Page, said: string): Promise<void> {
  const notice = savedNotice(window, said);
  const reveal = notice.getByRole("button", { name: REVEAL, exact: true });
  await expect(notice.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  await expect(reveal).toBeVisible();
  await notice.hover();
  // Not scaled by PACE: VS Code's own clock runs this time, at the same speed on any machine.
  await window.waitForTimeout(NOTICE_TIME + 2_000);
  await expect(notice).toBeVisible();
  await expect(reveal).toBeVisible();
  await window.mouse.move(1, 1);
  await expect(notice).toBeHidden({ timeout: (NOTICE_TIME + 5_000) * PACE });
}

/**
 * See a save onto `path`, the file the tab shows, refused with why in a
 * notice, and the file as it was. `format` is the format of `path`, so that
 * the dialog adds no extension to it. The dialog's own replace question is
 * answered yes: the refusal is Captain Grid's. Used by both specs (parity).
 */
export async function expectOwnFileRefused(
  window: Page,
  grid: FrameLocator,
  path: string,
  format: "CSV" | "Excel",
): Promise<void> {
  const before = readFileSync(path);
  await saveAsIcon(grid).click();
  await savePanel(grid).getByRole("radio", { name: format, exact: true }).check();
  await savePanel(grid).getByRole("button", { name: "Save…" }).click();
  await answerSaveDialog(window, path);
  await expect(
    savedNotice(
      window,
      `${basename(path)} is a file this tab shows, and Save as never writes over it. Choose another name.`,
    ),
  ).toBeVisible({ timeout: 30_000 * PACE });
  expect(readFileSync(path).equals(before)).toBe(true);
}

/**
 * Start a save long enough to watch, as Excel to `path`: its progress notice
 * says the rows written, a second save is refused while it runs and the panel
 * says why, and Cancel in the notice stops it and leaves no file, whole or
 * part. `what` is the choice to save, in a comparison. Used by both specs (parity).
 */
export async function expectLongSaveCancelled(
  window: Page,
  grid: FrameLocator,
  path: string,
  what?: string,
): Promise<void> {
  const panel = savePanel(grid);
  rmSync(path, { force: true });
  await saveAsIcon(grid).click();
  if (what !== undefined) {
    await panel.getByRole("radio", { name: what }).check();
  }
  await panel.getByRole("radio", { name: "Excel" }).check();
  await panel.getByRole("button", { name: "Save…" }).click();
  await answerSaveDialog(window, path);
  const notice = savedNotice(window, `Captain Grid: saving ${basename(path)}`);
  await expect(notice).toBeVisible({ timeout: 10_000 * PACE });
  await expect(notice).toContainText(/[\d,]+ rows written/, { timeout: 30_000 * PACE });
  // A second save is refused while this one runs, and the panel says why.
  await saveAsIcon(grid).click();
  await expect(panel).toContainText(
    "A save is running in this tab. Wait for it to end, or cancel it in its notice.",
  );
  await expect(panel.getByRole("button", { name: "Save…" })).toBeDisabled();
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel).toBeHidden();
  await notice.hover();
  await notice.getByRole("button", { name: "Cancel" }).click();
  await expect(notice).toBeHidden({ timeout: 60_000 * PACE });
  await expect(savedNotice(window, "Saved ")).toHaveCount(0);
  // The notice closes at once; the engine removes its part when its write stops.
  await expect
    .poll(() => readdirSync(dirname(path)).filter((name) => name.endsWith(".part")), {
      timeout: 60_000 * PACE,
    })
    .toEqual([]);
  expect(existsSync(path)).toBe(false);
  // The tab saves again once the save has ended.
  await saveAsIcon(grid).click();
  await expect(panel.getByRole("button", { name: "Save…" })).toBeEnabled();
  await panel.getByRole("button", { name: "Cancel" }).click();
}

/**
 * See the panel open on Parquet, Excel struck through, where the last choice
 * the workspace kept is Excel and the tab has more rows than a sheet holds.
 * Used by both specs (parity).
 */
export async function expectRememberedExcelFalls(grid: FrameLocator): Promise<void> {
  const panel = savePanel(grid);
  await saveAsIcon(grid).click();
  await expect(panel.getByRole("radio", { name: "Excel" })).toBeDisabled();
  await expect(panel.getByRole("radio", { name: "Parquet", exact: true })).toBeChecked();
  await expect(panel).toContainText("Excel holds 1,048,575 rows on a sheet; this is 1,048,576.");
  await panel.getByRole("button", { name: "Cancel" }).click();
}

/** The VS Code notice that says `said`. */
export function savedNotice(window: Page, said: string): Locator {
  return window.locator(".notification-toast").filter({ hasText: said });
}

/**
 * The palette's *Save shown rows as…* opens the active tab's Save as panel,
 * Ctrl+S opens it too and writes nothing of itself (ADR-0093), and the
 * panel remembers the last format and *What* choice for the tab's kind. The
 * choice is made as Parquet and `what` (a comparison's side), saved to `path`;
 * then `reopen` gives a second tab of the same kind, whose panel opens on that
 * choice. Used by both specs (parity).
 */
export async function expectSaveAsCommand(
  window: Page,
  grid: FrameLocator,
  path: string,
  reopen: () => Promise<FrameLocator>,
  what?: string,
): Promise<void> {
  const panel = savePanel(grid);
  const folder = dirname(path);
  const before = readdirSync(folder).sort();
  // Ctrl+S opens the panel (ADR-0093), and no dialog, and writes no file.
  await grid.locator(".middle").click({ position: { x: 40, y: 40 } });
  await window.keyboard.press("ControlOrMeta+S");
  await expect(panel).toBeVisible();
  await window.waitForTimeout(1_000 * PACE);
  await expect(window.locator(".quick-input-widget")).toBeHidden();
  expect(readdirSync(folder).sort()).toEqual(before);
  await window.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  await runCommand(window, "Captain Grid: Save Shown Rows As…");
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("radio", { name: "CSV", exact: true })).toBeChecked();
  await panel.getByRole("radio", { name: "Parquet", exact: true }).check();
  if (what !== undefined) {
    await panel.getByRole("radio", { name: what }).check();
  }
  rmSync(path, { force: true });
  try {
    await saveTo(window, grid, path, "Saved ");
    const second = await reopen();
    await runCommand(window, "Captain Grid: Save Shown Rows As…");
    const again = savePanel(second);
    await expect(again).toBeVisible();
    await expect(again.getByRole("radio", { name: "Parquet", exact: true })).toBeChecked();
    if (what !== undefined) {
      await expect(again.getByRole("radio", { name: what })).toBeChecked();
    }
    await again.getByRole("button", { name: "Cancel" }).click();
  } finally {
    rmSync(path, { force: true });
  }
}

/**
 * Restart VS Code's extension host, and not the window, as an extension's
 * install or update does: each Captain Grid tab open now is an [[orphaned
 * tab]] (ADR-0081). The tab finds out by itself, whenever the old host goes.
 */
export async function restartExtensionHost(window: Page): Promise<void> {
  await runCommand(window, "Developer: Restart Extension Host");
}

/**
 * The tab says that it no longer answers, as a status, within a few seconds
 * of the wait that found it out (ADR-0081).
 */
export async function expectOrphaned(grid: FrameLocator): Promise<void> {
  await expect(grid.getByRole("status").filter({ hasText: ORPHANED })).toBeVisible({
    timeout: 10_000 * PACE,
  });
}

/** The tab does not say that it no longer answers. */
export async function expectNotOrphaned(grid: FrameLocator): Promise<void> {
  await expect(grid.getByText(ORPHANED)).toHaveCount(0);
}

/**
 * Press the orphaned tab's Reopen as a keyboard user does: a link, so a stop
 * for Tab, pressed with Enter (ADR-0081).
 */
export async function pressReopen(window: Page, grid: FrameLocator): Promise<void> {
  const reopen = grid.getByRole("link", { name: REOPEN, exact: true });
  await expect(reopen).toHaveJSProperty("tabIndex", 0);
  await reopen.press("Enter");
  // VS Code asks whether Captain Grid may open the link, as for any link (`openLink`).
  await window.getByRole("dialog").getByRole("button", { name: "Open", exact: true }).click();
}

/** The editor tabs' names, in their order along the tab bar. */
export function editorTabs(window: Page): Promise<string[]> {
  return window
    .locator(".tabs-container")
    .getByRole("tab")
    .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("aria-label") ?? ""));
}

/** The ink of an element and of a probe set to the CSS token `--mark`, for what the mark colour is on this theme. */
export async function inkAndMark(glyph: Locator): Promise<{ ink: string; mark: string }> {
  return glyph.evaluate((one) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--mark)";
    document.body.append(probe);
    const mark = getComputedStyle(probe).color;
    probe.remove();
    return { ink: getComputedStyle(one).color, mark };
  });
}

/**
 * Each of `words` (a type word, in a header or in a stats table) has one glyph,
 * hidden from a screen reader and 12px wide. Give back each glyph's shape, so
 * the caller checks which types share one.
 */
export async function typeGlyphShapes(words: Locator[]): Promise<string[]> {
  const shapes: string[] = [];
  for (const word of words) {
    const glyph = word.locator("svg.typeglyph");
    await expect(glyph).toHaveCount(1);
    await expect(glyph).toHaveAttribute("aria-hidden", "true");
    expect((await glyph.boundingBox())?.width).toBe(12);
    shapes.push(await glyph.innerHTML());
  }
  return shapes;
}

/** The eight columns of `EACH_TYPE_FRAME` show seven different shapes, and `int` and `float` the same one. */
export function expectEachTypeShape(shapes: string[]): void {
  expect(shapes).toHaveLength(8);
  expect(shapes[1]).toBe(shapes[2]);
  expect(new Set(shapes).size).toBe(7);
}
