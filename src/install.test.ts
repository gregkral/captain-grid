/**
 * *Install 'captain-grid' Command in PATH* (ADR-0066): which folder it writes
 * to, what the file it writes runs, and what it tells the user.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { forwarder, installCommand, installed, installQuestion, installTarget } from "./install.ts";

const writable = (folders: string[]) => async (folder: string) => folders.includes(folder);

describe("installTarget", () => {
  test("on macOS and Linux is /usr/local/bin where the user may write there", async () => {
    const target = await installTarget(
      "darwin",
      { PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin" },
      "/home/a",
      writable(["/usr/local/bin"]),
    );
    assert.deepEqual(target, {
      folder: "/usr/local/bin",
      file: "/usr/local/bin/captain-grid",
      onPath: true,
    });
  });

  test("else ~/.local/bin, and says when that is not on PATH", async () => {
    const off = await installTarget("linux", { PATH: "/usr/bin" }, "/home/a", writable([]));
    assert.deepEqual(off, {
      folder: "/home/a/.local/bin",
      file: "/home/a/.local/bin/captain-grid",
      onPath: false,
    });
    const on = await installTarget(
      "linux",
      { PATH: "/usr/bin:/home/a/.local/bin/" },
      "/home/a",
      writable([]),
    );
    assert.equal(on.onPath, true);
  });

  test("on Windows is the user's WindowsApps folder, which is on the user's PATH", async () => {
    const target = await installTarget(
      "win32",
      {
        LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local",
        Path: "C:\\Windows;c:\\users\\a\\appdata\\local\\microsoft\\windowsapps\\",
      },
      "C:\\Users\\a",
      writable([]),
    );
    assert.equal(
      target.folder,
      win32.join("C:\\Users\\a\\AppData\\Local", "Microsoft", "WindowsApps"),
    );
    assert.equal(target.file, win32.join(target.folder, "captain-grid.cmd"));
    assert.equal(target.onPath, true);
  });
});

describe("installCommand", () => {
  /** A stand-in for the shim in the extension's storage: it prints its arguments, and exits 3. */
  function fakeShim(dir: string): string {
    const shim = join(dir, "storage", "captain-grid");
    mkdirSync(join(dir, "storage"));
    writeFileSync(shim, `#!/bin/sh\nprintf '%s|' "$@"\nexit 3\n`, { mode: 0o755 });
    return shim;
  }

  function run(file: string, args: string[]): Promise<{ stdout: string; code: number }> {
    return new Promise((done) =>
      execFile(file, args, (failure, stdout) =>
        done({ stdout, code: failure === null ? 0 : Number(failure.code) }),
      ),
    );
  }

  test(
    "writes a command that runs the extension's shim with every argument and its exit code",
    { skip: process.platform === "win32" },
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "captain-grid-install-"));
      const shim = fakeShim(dir);
      const folder = join(dir, "it's a bin");
      const target = { folder, file: join(folder, "captain-grid"), onPath: true };
      await installCommand(target, shim, "darwin");
      assert.equal(statSync(target.file).mode & 0o111, 0o111);
      assert.deepEqual(await run(target.file, ["view", "a b & c.csv"]), {
        stdout: "view|a b & c.csv|",
        code: 3,
      });
    },
  );

  test(
    "run again, replaces the old command and leaves nothing else",
    { skip: process.platform === "win32" },
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "captain-grid-install-"));
      const shim = fakeShim(dir);
      const folder = join(dir, "bin");
      const target = { folder, file: join(folder, "captain-grid"), onPath: true };
      await installCommand(target, join(dir, "old"), "linux");
      await installCommand(target, shim, "linux");
      assert.deepEqual(readdirSync(folder), ["captain-grid"]);
      assert.equal((await run(target.file, ["--help"])).stdout, "--help|");
    },
  );

  test(
    "when the extension's shim is gone, prints a no_window failure and exits 1",
    { skip: process.platform === "win32" },
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "captain-grid-install-"));
      const shim = fakeShim(dir);
      const target = { folder: dir, file: join(dir, "captain-grid"), onPath: true };
      await installCommand(target, shim, "linux");
      rmSync(shim);
      const { stdout, code } = await run(target.file, ["view", "a.csv"]);
      assert.equal(code, 1);
      const reply = JSON.parse(stdout);
      assert.equal(reply.version, 1);
      assert.equal(reply.error.code, "no_window");
    },
  );
});

describe("forwarder", () => {
  test("on Windows, runs the shim with every argument, a % in its path doubled", () => {
    const text = forwarder("win32", "C:\\Users\\a\\100% (x86)\\captain-grid.cmd");
    assert.match(text, /^@echo off\r\n/);
    assert.ok(text.includes(`"C:\\Users\\a\\100%% (x86)\\captain-grid.cmd" %*`));
    assert.ok(!text.includes("100% "));
    // A ")" in a path would end a parenthesised block, so the check jumps instead.
    assert.ok(!/\(\s*echo/.test(text));
  });
});

describe("notices", () => {
  const target = { folder: "/home/a/.local/bin", file: "/home/a/.local/bin/captain-grid" };

  test("the question names the file it writes and where the tab opens", () => {
    const question = installQuestion({ ...target, onPath: true });
    assert.ok(question.includes("/home/a/.local/bin/captain-grid"));
    assert.ok(question.includes("window used last"));
  });

  test("the notice says when the folder is not on PATH", () => {
    assert.ok(!installed({ ...target, onPath: true }).includes("not on PATH"));
    assert.ok(
      installed({ ...target, onPath: false }).includes("/home/a/.local/bin is not on PATH"),
    );
  });
});
