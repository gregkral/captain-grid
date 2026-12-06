# A vscode:// link opens a comparison or a viewer

The UI tests opened a comparison by typing **Captain Grid: Compare Two Files** into the palette and then each path into a macOS open dialog, with a fixed pause after every keystroke. That took about ten seconds, and a missed dialog put the paths into the wrong field. **Captain Grid now registers a URI handler: `vscode://gregkral.captain-grid/compare?left=…&right=…` compares the two files, and `/view?file=…` opens a viewer. `make ui-compare` and `make ui-view` open these links with `code --open-url`, and the tab lands in about a second.** `src/links.ts` reads a link; `scripts/ui/link.mjs` writes one.

**Paths must be absolute.** A link comes from outside the window and carries no working directory, so a relative path has nothing to be relative to. A link Captain Grid cannot read is refused with a sentence, as a bad selection is (ADR-0027).

**Each value is percent-encoded twice.** VS Code's `Uri` decodes the query once before the handler sees it, so a path holding `&`, `+` or `%` would otherwise split or change.

**Considered Options**: *drive the dialogs with shorter pauses* (rejected: the pauses are there because the dialog sometimes opens late, and a shorter pause just fails more often); *a command taking the paths as arguments* (rejected: VS Code's CLI cannot run a command with arguments, so it still needs the palette); *a handler only in development builds* (rejected: the tests run the installed `.vsix`, which is the build that ships).

**Consequences**: The handler ships, so any page or app can offer a link that opens local files in Captain Grid. VS Code asks the user before an extension opens a link, and Captain Grid only reads, so a link can show a file but never change one. Ticking "Do not ask me again" once stores the extension id in VS Code's global storage (`extensionUrlHandler.confirmedExtensions`), so reloads and restarts do not bring the prompt back. A new machine, or a new publisher id, asks again. The link's authority is the extension id, so it follows `package.json`'s publisher once that is set.
