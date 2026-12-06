---
Status: accepted
---

# A tab on files comes back after a window reload

Before this, every [[viewer]] and comparison tab closed when the window reloaded. ADR-0038 said so only as a side effect, and a user found it with *Developer: Reload Window* and asked if it was a bug. VS Code's own text and diff tabs come back, so a Captain Grid tab that does not looks broken. **A tab on files now comes back after a reload, on the same files. A tab still choosing its files comes back empty. A tab whose files end with the window does not come back.**

**What the tab gives VS Code to keep is its files, nothing more.** The page gives `setState` a small record (`restore.ts`): a viewer's file, a comparison's two files, or that the tab is a new viewer or a new comparison. The host sends it as the page is built and again when the files change — a viewer's path pointed elsewhere (ADR-0061), a comparison's side swapped (ADR-0055). After the reload VS Code gives the record to the extension's `WebviewPanelSerializer`, which opens the tab as a tab just opened is. The rest — widths, the applied [[comparison profile]], the split, a viewer's sheet — was kept by the host already, and comes back by that route. The [[filter]], [[sort]] and [[grid selection]] do not come back: they were the page's, and the page is new.

**A tab whose files are a [[snapshot]] or a copy of a version git held does not come back.** Its debug session or kernel ends with the window, and its temp files are removed then. Such a tab is the one whose sides are named rather than read from their path (`names`), or a viewer titled by where its snapshot was taken. It gives no record, and VS Code's tab for it is closed when it is revived.

**A revived tab reads its files only once it is shown.** A window that comes back with ten tabs starts one engine, for the tab in front, and one more for each tab the user opens.

**A file gone since the reload is said in the tab**, as any file that cannot be read is (ADR-0018).

**Considered Options**: *keep tabs closed on a reload, and say why* (rejected — users expect tabs to come back); *also bring back a snapshot's tab, its refresh turned off* (rejected — it would show a variable the user cannot see again, and its temp file has gone); *keep the record in `workspaceState`* (rejected — VS Code's own state for a webview goes with its tab, so a tab closed by hand leaves nothing behind).

**Consequences**: the view has a `keep` message, which it gives to `setState`. The manifest adds `onWebviewPanel:` activation events for both tab types. The UI suite clears the workspace's state before each window, so a test's tabs do not come back in the next test's window.
