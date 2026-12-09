# Open as Text is in the viewer only

**A [[viewer]] of a [[text table]] on disk has an *Open as Text* button in the editor title bar, just left of Help (`$(go-to-file)`). It opens the file in VS Code's text editor. The comparison has no such button.** This is a known difference from the parity rule in `CLAUDE.md`.

**When it shows.** Only while the tab holds a text table (`.csv`, `.tsv`, `.ndjson`, `.jsonl`) on disk. It is hidden for a [[binary table]], because VS Code shows nothing for it as text and no user opens a workbook in the text editor. It is hidden for a [[snapshot]], an [[output viewer]] and a viewer with no file yet, because there is no file. When the path field moves the tab to another file, the button follows that file.

**Where the text opens.** In the viewer's group, as a new tab, with the viewer kept open. VS Code keeps the two as two tabs in one group: the viewer is a panel of Captain Grid's (ADR-0038), not an editor of the file, so the text editor does not replace it. The UI suite (`e2e/viewer-open.spec.ts`) holds this. If a later VS Code replaces the viewer, we accept that.

**It is not in the palette** (`"when": "false"`). The palette already has many Captain Grid commands, and the button is the only route the user asked for.

**Why the comparison has no button.** A comparison's text form is VS Code's text diff. The tab watcher (`changes.ts`, ADR-0053, ADR-0075) turns some text diffs back into comparisons, so the command would have to make an exception in it. The user can already open each file as text from the Explorer.

**Considered Options**: *a text diff button in the comparison* (rejected: see above); *a palette entry* (rejected: too many palette commands); *show it for binary tables too* (rejected: the text editor shows only "binary file, not displayed").
