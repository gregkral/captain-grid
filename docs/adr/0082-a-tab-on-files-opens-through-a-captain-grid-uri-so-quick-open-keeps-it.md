---
Status: accepted
---

# A tab on files opens through a `captain-grid:` URI, so Quick Open keeps it

A user closes a [[viewer]] or a comparison, and then cannot get it back from Quick Open. VS Code's history keeps editors by their URI, and a Captain Grid tab is a webview panel with no URI (ADR-0038). A [[binary table]] is the exception: its own custom editor opens first, hands the file to a viewer panel and closes, and the file's URI stays in history. **Every tab on files now opens through a URI on a `captain-grid:` scheme: `captain-grid:/view?path=…` for a viewer, `captain-grid:/compare?left=…&right=…` for a comparison. A custom editor on that scheme opens the panel and closes, as a binary table's editor does. VS Code keeps the URI as a [[recent entry]], over a restart, and opens it again when it is picked.**

**The tabs stay panels.** ADR-0038 holds: no breadcrumbs, and Captain Grid still brings an open tab forward rather than opening a second one. The URI only opens the tab.

**One entry for each file, and one for each ordered pair.** VS Code's history merges items with the same URI. A comparison with its sides swapped has a different URI, so it is a different entry.

**Only files on disk get an entry.** A [[snapshot]] and a version git holds (ADR-0053) have no path that opens them again, so their tabs open without a URI, as before.

**A viewer opened by a file's own editor gets no `captain-grid:` URI.** The file's URI is in history already, and a second entry for the same file says nothing more.

**Picking an entry does what any other way of opening the files does.** An open tab is brought forward and not read again. A file gone since is said in the tab (ADR-0018). Captain Grid cannot remove an entry from history.

**Considered Options**: *add entries with `_workbench.addToRecentlyOpened`, for File > Open Recent* (rejected — a private command that any VS Code release can change, and it opens a file in its default editor, which for a text table is not the viewer); *make the viewer and the comparison custom editors again* (rejected — the breadcrumbs ADR-0038 removed come back); *a Captain Grid list of recent tabs of its own* (rejected — a second place to look, where the user already looks in Quick Open); *one entry for each tab* (rejected — VS Code merges entries by URI, and Captain Grid never has two viewers on one file).

**Consequences**: the manifest adds a custom editor for the `captain-grid:` scheme, and a read-only file system provider for the scheme so VS Code can open its URIs. File > Open Recent does not show these entries. Whether VS Code keeps a closed `captain-grid:` editor in Quick Open over a restart is proved first, by a UI test on a viewer, before the comparison is done.
