/**
 * A read of a side that only the git extension can read, in a window where that
 * extension may not be there yet (ADR-0104). The wait is here, and not in the
 * pure `changes.ts`, because it holds a timer.
 */

/**
 * How long a read waits for the git extension.
 *
 * shortcut: an extension that takes longer than this reads as `not_in_git`, and a
 * VS Code with the git extension turned off waits this long; upgrade when VS Code
 * says that an extension is turned off.
 */
export const GIT_ARRIVES_MS = 10_000;

type GitExtension = { activate: () => Thenable<unknown> };

/** What `readGitSide` needs to know of the git extension. */
export type GitArrival = {
  find: () => GitExtension | undefined;
  changed: (listener: () => void) => { dispose: () => void };
  limitMs: number;
};

/**
 * The bytes that `read` gets from git. A failure of the last read goes to the caller.
 *
 * VS Code answers `Unavailable` when no provider has the `git` scheme: it does
 * not wait for an extension it has not registered yet. So the read that follows
 * trust can come before the git extension does. Git is then asked once more,
 * when the extension is there.
 */
export async function readGitSide(
  read: () => Thenable<Uint8Array>,
  git: GitArrival,
): Promise<Uint8Array> {
  try {
    return await read();
  } catch (failure) {
    if ((failure as { code?: unknown }).code !== "Unavailable") {
      throw failure;
    }
    // An extension that fails to start is no reason to skip the read: the read says what is wrong.
    await Promise.resolve((await waitForGit(git))?.activate()).catch(() => {});
    return read();
  }
}

/** The git extension, when it is there, or nothing at the limit. */
function waitForGit(git: GitArrival): Promise<GitExtension | undefined> {
  return new Promise((resolve) => {
    const settle = (extension: GitExtension | undefined) => {
      clearTimeout(limit);
      change.dispose();
      resolve(extension);
    };
    const settleIfThere = () => {
      const found = git.find();
      if (found) {
        settle(found);
      }
    };
    const limit = setTimeout(() => settle(undefined), git.limitMs);
    const change = git.changed(settleIfThere);
    settleIfThere();
  });
}
