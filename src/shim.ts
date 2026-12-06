/**
 * The shim that puts the `captain-grid` command on `PATH` (ADR-0066).
 *
 * The command is `dist/captain-grid.js`. The shim runs it with the host's own
 * executable as Node (`ELECTRON_RUN_AS_NODE=1`), as VS Code's own `bin/code`
 * runs its CLI, so the user needs no Node. The shim also gives the command its
 * settings. They are the host's executable, the host's `out/cli.js`, the
 * folder for replies, and the link's base. A fork has its own executable, CLI
 * and link base.
 *
 * `extension.ts` writes the shim into the extension's own storage at each
 * start, because the settings change when VS Code or Captain Grid is updated,
 * and adds that folder to `PATH` in VS Code's terminals. Nothing here imports
 * `vscode`, so that `node --test` can run the shim it writes.
 */
import { chmod, mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { commandFailure } from "./reply.ts";

/** What the shim gives the command. */
export type ShimSettings = {
  /** The executable that runs as Node: the command, and the CLI it calls. */
  host: string;
  /** The command: `dist/captain-grid.js`. */
  script: string;
  /** The host's CLI, `out/cli.js` under its app root. */
  cli: string;
  /** Where the extension writes a link's reply (`reply.ts`). */
  replies: string;
  /** The start of a link to this extension, as this host spells it (`links.ts`). */
  linkBase: string;
};

/** The settings the command reads, by the environment variable each is given in. */
export const SETTINGS = {
  host: "CAPTAIN_GRID_HOST",
  cli: "CAPTAIN_GRID_CLI",
  replies: "CAPTAIN_GRID_REPLIES",
  linkBase: "CAPTAIN_GRID_LINK_BASE",
} as const;

/** The settings a shim gave in `env`, or nothing if one is not there. */
export function readSettings(env: NodeJS.ProcessEnv): Omit<ShimSettings, "script"> | undefined {
  const { host, cli, replies, linkBase } = SETTINGS;
  const read = {
    host: env[host],
    cli: env[cli],
    replies: env[replies],
    linkBase: env[linkBase],
  };
  return Object.values(read).every(Boolean) ? (read as Omit<ShimSettings, "script">) : undefined;
}

/**
 * What a shim prints when the command it runs is gone: Captain Grid was
 * uninstalled, and VS Code kept its storage. It is one line of JSON with no
 * character that sh or cmd reads as special, except the " and : that echo
 * prints as they are.
 */
export const GONE = JSON.stringify(
  commandFailure(
    "no_window",
    "Captain Grid is not installed in VS Code any more. Install it again, " +
      "or delete this captain-grid command.",
  ),
);

/** The settings as the environment variables the shim sets. */
function variables(settings: ShimSettings): [string, string][] {
  return [
    ...Object.entries(SETTINGS).map(([setting, name]): [string, string] => [
      name,
      settings[setting as keyof typeof SETTINGS],
    ]),
    ["ELECTRON_RUN_AS_NODE", "1"],
  ];
}

/** A POSIX sh shim, for macOS and Linux. */
export function shellShim(settings: ShimSettings): string {
  // In single quotes, sh reads every character as it is but the quote itself.
  const quoted = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;
  return [
    "#!/bin/sh",
    "# Captain Grid's captain-grid command (ADR-0066). Captain Grid writes this file again at each start.",
    ...variables(settings).map(([name, value]) => `export ${name}=${quoted(value)}`),
    // As bin/code does: the user's NODE_OPTIONS are not for the host run as Node.
    'export VSCODE_NODE_OPTIONS="$NODE_OPTIONS"',
    "unset NODE_OPTIONS",
    `[ -f ${quoted(settings.script)} ] || { echo ${quoted(GONE)}; exit 1; }`,
    `exec ${quoted(settings.host)} ${quoted(settings.script)} "$@"`,
    "",
  ].join("\n");
}

/** A `.cmd` shim, for Windows; PowerShell runs it too. */
export function windowsShim(settings: ShimSettings): string {
  // In a .cmd file, % starts a variable, and %% is one %. A Windows path holds no ".
  const escaped = (value: string) => value.replaceAll("%", "%%");
  return [
    "@echo off",
    "rem Captain Grid's captain-grid command (ADR-0066). Captain Grid writes this file again at each start.",
    "setlocal",
    ...variables(settings).map(([name, value]) => `set "${name}=${escaped(value)}"`),
    // As bin/code.cmd does: the user's NODE_OPTIONS are not for the host run as Node.
    'set "VSCODE_NODE_OPTIONS=%NODE_OPTIONS%"',
    "set NODE_OPTIONS=",
    // A ")" in a path would end a block in parentheses, so the check jumps instead.
    `if not exist "${escaped(settings.script)}" goto gone`,
    `"%CAPTAIN_GRID_HOST%" "${escaped(settings.script)}" %*`,
    "exit /b %ERRORLEVEL%",
    ":gone",
    `echo ${GONE}`,
    "exit /b 1",
    "",
  ].join("\r\n");
}

/** The shim's file name on `platform`: Windows finds a command by its extension. */
export function shimName(platform: NodeJS.Platform): string {
  return platform === "win32" ? "captain-grid.cmd" : "captain-grid";
}

/** Write the shim for `platform` into `folder`. */
export async function installShim(
  folder: string,
  settings: ShimSettings,
  platform: NodeJS.Platform,
): Promise<void> {
  const text = platform === "win32" ? windowsShim(settings) : shellShim(settings);
  await writeRunnable(join(folder, shimName(platform)), text);
}

/**
 * Write `text` to `file`, runnable and whole. It goes to a temporary name
 * first, then it is renamed over an old one. So a terminal never runs half of one.
 */
export async function writeRunnable(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.partial`, text);
  await chmod(`${file}.partial`, 0o755);
  await rename(`${file}.partial`, file);
}

/**
 * The executable that runs as Node for the command and the CLI.
 *
 * On Windows and Linux the extension host runs from the app's own executable.
 * On macOS it runs from a helper app, and the CLI would start the helper as
 * the app, so it is the bundle's executable, which `Info.plist` names (`Code`,
 * or a fork's own name). Without that name, it is the extension host's own.
 */
export function hostExecutable(
  platform: NodeJS.Platform,
  execPath: string,
  appRoot: string,
  infoPlist: string | undefined,
): string {
  const named = infoPlist?.match(/<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/);
  return platform === "darwin" && named ? join(appRoot, "..", "..", "MacOS", named[1]) : execPath;
}
