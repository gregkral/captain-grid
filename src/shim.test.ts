/**
 * The shims that put `captain-grid` on `PATH` (ADR-0066): what each one runs,
 * with which settings, and that a path with quotes, spaces or `%` survives.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostExecutable, installShim, shellShim, windowsShim, type ShimSettings } from "./shim.ts";

/** A script standing in for `dist/captain-grid.js`: it prints what it was given. */
const ECHO = `console.log(JSON.stringify({
  args: process.argv.slice(2),
  runAsNode: process.env.ELECTRON_RUN_AS_NODE,
  cli: process.env.CAPTAIN_GRID_CLI,
  replies: process.env.CAPTAIN_GRID_REPLIES,
  linkBase: process.env.CAPTAIN_GRID_LINK_BASE,
  nodeOptions: process.env.NODE_OPTIONS,
}));`;

function settings(dir: string): ShimSettings {
  const script = join(dir, "it's here 100%", "captain-grid.js");
  return {
    host: process.execPath,
    script,
    cli: "/Applications/Visual Studio Code.app/Contents/Resources/app/out/cli.js",
    replies: "/home/o'neil/Application Support/Code/replies",
    linkBase: "vscode://gregkral.captain-grid",
  };
}

describe("shellShim", () => {
  test(
    "runs the script with the host as Node, its settings and the caller's arguments, and no NODE_OPTIONS",
    { skip: process.platform === "win32" },
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "captain-grid-shim-"));
      const given = settings(dir);
      const bin = join(dir, "bin");
      await installShim(bin, given, "darwin");
      mkdirSync(join(dir, "it's here 100%"));
      writeFileSync(given.script, ECHO);
      const stdout = await new Promise<string>((done, fail) =>
        execFile(
          join(bin, "captain-grid"),
          ["view", "a b & c.csv"],
          { env: { ...process.env, NODE_OPTIONS: "--no-warnings" } },
          (failure, out) => (failure ? fail(failure) : done(out)),
        ),
      );
      assert.deepEqual(JSON.parse(stdout), {
        args: ["view", "a b & c.csv"],
        runAsNode: "1",
        cli: given.cli,
        replies: given.replies,
        linkBase: given.linkBase,
      });
    },
  );

  test(
    "when its script is gone, as after an uninstall, prints a no_window failure and exits 1",
    { skip: process.platform === "win32" },
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "captain-grid-shim-"));
      await installShim(dir, settings(dir), "linux");
      const { stdout, code } = await new Promise<{
        stdout: string;
        code: number;
      }>((done) =>
        execFile(join(dir, "captain-grid"), ["view", "a.csv"], (failure, out) =>
          done({
            stdout: out,
            code: failure === null ? 0 : Number(failure.code),
          }),
        ),
      );
      assert.equal(code, 1);
      assert.equal(JSON.parse(stdout).error.code, "no_window");
    },
  );

  test("is a POSIX sh script", () => {
    assert.match(shellShim(settings("/tmp")), /^#!\/bin\/sh\n/);
  });
});

describe("windowsShim", () => {
  const text = windowsShim({
    ...settings("C:\\Users\\a"),
    script: "C:\\Users\\a\\it's here 100%\\captain-grid.js",
  });

  test("sets each setting and runs the host on the script with every argument", () => {
    assert.match(text, /^@echo off\r\n/);
    assert.ok(text.includes('set "ELECTRON_RUN_AS_NODE=1"'));
    assert.ok(
      text.includes(`"%CAPTAIN_GRID_HOST%" "C:\\Users\\a\\it's here 100%%\\captain-grid.js" %*`),
    );
    assert.ok(text.includes("exit /b %ERRORLEVEL%"));
  });

  test("when its script is gone, prints a no_window failure and exits 1", () => {
    assert.ok(
      text.includes(`if not exist "C:\\Users\\a\\it's here 100%%\\captain-grid.js" goto gone`),
    );
    assert.match(
      text,
      /:gone\r\necho \{"version":1,"error":\{"code":"no_window",.*\r\nexit \/b 1\r\n$/,
    );
  });

  test("doubles a % in a path, which cmd would read as a variable", () => {
    assert.ok(text.includes("100%%\\captain-grid.js"));
    assert.ok(!text.includes("100%\\"));
  });
});

describe("installShim", () => {
  test("writes only the platform's shim, runnable, and writes it again over an old one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "captain-grid-install-"));
    await installShim(dir, settings(dir), "linux");
    await installShim(dir, settings(dir), "linux");
    assert.deepEqual(readdirSync(dir), ["captain-grid"]);
    assert.equal(statSync(join(dir, "captain-grid")).mode & 0o111, 0o111);

    const windows = mkdtempSync(join(tmpdir(), "captain-grid-install-"));
    await installShim(windows, settings(windows), "win32");
    assert.deepEqual(readdirSync(windows), ["captain-grid.cmd"]);
  });
});

describe("hostExecutable", () => {
  const plist = `<?xml version="1.0"?><plist><dict>
    <key>CFBundleDisplayName</key><string>Code</string>
    <key>CFBundleExecutable</key>
    <string>Cursor</string>
  </dict></plist>`;

  test("on macOS is the app's own executable, which the bundle's Info.plist names", () => {
    assert.equal(
      hostExecutable(
        "darwin",
        "/A.app/Contents/Frameworks/Helper (Plugin)",
        "/A.app/Contents/Resources/app",
        plist,
      ),
      "/A.app/Contents/MacOS/Cursor",
    );
  });

  test("on macOS with no name in Info.plist, and elsewhere, is the extension host's own", () => {
    assert.equal(
      hostExecutable("darwin", "/helper", "/A.app/Contents/Resources/app", "<plist/>"),
      "/helper",
    );
    assert.equal(
      hostExecutable("linux", "/usr/share/code/code", "/usr/share/code/resources/app", undefined),
      "/usr/share/code/code",
    );
  });
});
