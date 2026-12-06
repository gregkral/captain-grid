/**
 * *Install 'captain-grid' Command in PATH* (ADR-0066): the `captain-grid`
 * command for a terminal outside VS Code.
 *
 * The file it writes is a small forwarder to the shim in the extension's own
 * storage (`shim.ts`), not a copy of it. The extension writes that shim again
 * at each start, with the paths of the VS Code and Captain Grid it runs in.
 * An update does not move the shim, so the installed command keeps working.
 * Nothing here imports `vscode`, so that `node --test` can run what it writes.
 */
import { access, constants } from "node:fs/promises";
import { posix, win32 } from "node:path";
import { GONE, shimName, writeRunnable } from "./shim.ts";

/** Where the command goes, and whether a terminal finds it there. */
export type Target = {
  folder: string;
  file: string;
  /** Whether `folder` is on the user's `PATH`. */
  onPath: boolean;
};

/** The folder on macOS and Linux that is on `PATH` by default, where the user may not write. */
const SHARED = "/usr/local/bin";

/**
 * Where the command goes for `platform`. On macOS and Linux it is
 * `/usr/local/bin` if the user may write there, else `~/.local/bin`. On
 * Windows it is the user's `WindowsApps` folder, which Windows puts on the
 * user's `PATH`.
 */
export async function installTarget(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string,
  writable: (folder: string) => Promise<boolean> = mayWrite,
): Promise<Target> {
  const windows = platform === "win32";
  const path = windows ? win32 : posix;
  const folder = windows
    ? path.join(env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"), "Microsoft", "WindowsApps")
    : (await writable(SHARED))
      ? SHARED
      : path.join(home, ".local", "bin");
  // Windows names it Path, and compares folders with no regard to case.
  const same = (one: string) =>
    windows ? one.toLowerCase() === folder.toLowerCase() : one === folder;
  const onPath = (env.PATH ?? env.Path ?? "")
    .split(path.delimiter)
    .map((entry) => entry.replace(/[\\/]+$/, ""))
    .some(same);
  return { folder, file: path.join(folder, shimName(platform)), onPath };
}

/** Whether the user may write into `folder`, which must be there. */
async function mayWrite(folder: string): Promise<boolean> {
  return access(folder, constants.W_OK).then(
    () => true,
    () => false,
  );
}

/** The forwarder for `platform`: it runs `shim`, the extension's own, with every argument. */
export function forwarder(platform: NodeJS.Platform, shim: string): string {
  if (platform === "win32") {
    // In a .cmd file, % starts a variable, and %% is one %. A Windows path holds no ".
    const escaped = shim.replaceAll("%", "%%");
    return [
      "@echo off",
      "rem Captain Grid's captain-grid command, for a terminal outside VS Code (ADR-0066).",
      "rem It runs the one Captain Grid keeps in VS Code. Delete this file to remove it.",
      // A ")" in a path would end a block in parentheses, so the check jumps instead.
      `if not exist "${escaped}" goto gone`,
      // With no `call`, the shim takes over, and its exit code is this one's.
      `"${escaped}" %*`,
      ":gone",
      `echo ${GONE}`,
      "exit /b 1",
      "",
    ].join("\r\n");
  }
  const quoted = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;
  return [
    "#!/bin/sh",
    "# Captain Grid's captain-grid command, for a terminal outside VS Code (ADR-0066).",
    "# It runs the one Captain Grid keeps in VS Code. Delete this file to remove it.",
    `shim=${quoted(shim)}`,
    `[ -x "$shim" ] || { echo ${quoted(GONE)}; exit 1; }`,
    'exec "$shim" "$@"',
    "",
  ].join("\n");
}

/** Write the forwarder to `shim` at `target`, over an old one. */
export async function installCommand(
  target: Target,
  shim: string,
  platform: NodeJS.Platform,
): Promise<void> {
  await writeRunnable(target.file, forwarder(platform, shim));
}

/** What Captain Grid asks before it writes. */
export function installQuestion(target: Target): string {
  return (
    `Captain Grid will write the captain-grid command to ${target.file}, so that an ` +
    "agent in a terminal outside VS Code can open a Captain Grid tab. The tab opens " +
    "in the VS Code window used last."
  );
}

/** What Captain Grid says once it wrote the command. */
export function installed(target: Target): string {
  return target.onPath
    ? `Captain Grid wrote the captain-grid command to ${target.file}. Open a new terminal to use it.`
    : `Captain Grid wrote the captain-grid command to ${target.file}, but ${target.folder} ` +
        "is not on PATH. Add it to PATH, then open a new terminal.";
}

/** What Captain Grid says when it could not write the command. */
export function notInstalled(target: Target, why: string): string {
  return `Captain Grid could not write the captain-grid command to ${target.file}: ${why}`;
}
