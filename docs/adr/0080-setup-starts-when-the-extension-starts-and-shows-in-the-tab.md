---
Status: accepted
---

# Setup starts when the extension starts, and shows in the tab

Amends ADR-0034 (Captain Grid brings its own Python), which says "the first comparison on a fresh install is what builds it".

On a fresh install, the [[managed environment]] downloads about 120 MB (`SETUP_DOWNLOAD_MB`, on the largest platform) and takes from a few seconds to a few minutes. When the build started only at the user's first click, the first file they opened waited on all of it. The only news about the wait was a notification in the bottom-right corner and one grey line on the tab. A new user who sees a file not open can think that the app is broken, and uninstall it. **Now [[setup]] starts as soon as the extension activates and finds the environment absent or stale. After a fresh install, a setup tab opens once and shows the setup card. A tab opened during setup shows the same card in its centre. Setup no longer uses a notification.**

**Why start before the click.** A shorter wait is better than a better message about the wait. Install from the Extensions view, or from `code --install-extension` into an open window, activates Captain Grid at once (`onStartupFinished`), so on a fast machine setup ends before the first click.

**Why a tab opens by itself.** The user has just clicked Install, so a tab at that time answers what they did. It is not an interruption. It shows that the app works before they open a file. An update does not open the tab: that user knows the app, and the status bar says that setup runs.

**Which kind, from what is on disk.** An `absent` environment means a fresh install. A `stale` one means an update. No flag is kept in storage. An environment that is still absent at the next start, because setup failed or VS Code closed during it, opens the setup tab again, because Captain Grid cannot open a file without setup.

**Considered options:**

- *Build on the first click, with a better card in the tab.* It is less work and downloads nothing for a user who never opens a file. But every new user waits on the full download at the time they most want the file. Rejected.
- *A notification at install.* It is the bottom-right corner that this change removes. Rejected.
- *Build at activation, with only a status-bar item.* It is easy to miss, and the user cannot see why their file waits. Kept only for updates.

**Consequences:**

- Captain Grid downloads about 120 MB before the user asks for anything. The log says each command before it runs, as ADR-0034 requires.
- A user who is offline at every start sees the setup tab, with its failure and Retry, at every start until setup succeeds.
