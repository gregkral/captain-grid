# A viewer is a panel of its own, not the file's editor

> **Amended by [ADR-0063](0063-a-tab-on-files-comes-back-after-a-reload.md).** A viewer on a file now comes back when the window reloads, as a comparison does.

> **Amended by [ADR-0075](0075-a-binary-table-opens-in-captain-grid-by-default.md).** The custom editor is not only for *Open With…* now: it is the default editor of a binary table, under a second view type for the text tables.

The [[viewer]] was a read-only custom editor on the file, chosen because VS Code then makes the tab itself: titled with the file's name and its path on hover, offered under *Open With…*, and brought forward instead of opened twice. **A viewer is now a free-standing webview panel, as a comparison is. The custom editor is still registered, but only so that *Open With…* offers the viewer. VS Code's editor for the file hands the file to a viewer panel and then closes.**

**A file's editor has VS Code's breadcrumbs bar above it** (`tmp › mida.xlsx`, with the editor picker at its right). Everywhere else it takes a row away from the grid and says nothing the tab title does not already say (reported 2026-09-23). Breadcrumbs are a workbench setting, and no extension can turn them off for its own editor alone. A panel that is not a file's editor never gets them. Data Wrangler shows that this is possible: it registers a custom editor for *Open With…*, closes it on arrival and shows its own panel, and its tab has no breadcrumbs.

**Considered Options**: *leave it to the user's `breadcrumbs.enabled`* (rejected: it hides breadcrumbs in every editor to fix one); *set `breadcrumbs.enabled: false` in the manifest's `configurationDefaults`* (rejected: an extension should not change every editor in the window); *drop the custom editor entirely* (rejected: *Open With…* and *Configure default editor* are how a user makes Captain Grid the way a spreadsheet opens).

**Consequences**: The tab's hover shows the file's name and not its path, because a panel cannot set a tooltip. Captain Grid now keeps a file from being opened twice itself, by path. A viewer opened through *Open With…* briefly makes VS Code's own tab before it closes. A viewer is not preview-mode, so it is not replaced by the next file opened.
