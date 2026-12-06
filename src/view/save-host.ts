/**
 * The `SaveHost` a tab's save flow (`save-flow.ts`) runs on: VS Code's own
 * save dialog, progress notice and notices, the same for every tab.
 *
 * *Open* opens the new file in a Captain Grid viewer, through the command the
 * explorer's *Open with Captain Grid* runs, so it is the viewer every other
 * route opens. *Reveal* is VS Code's own `revealFileInOS`, named as the
 * system names it.
 */
import * as vscode from "vscode";
import type { SaveFormat } from "../engine/questions.ts";
import type { SaveHost } from "./save-flow.ts";
import { SAVE_FORMATS } from "./save-as.ts";
import type { SaveMemory } from "../save-memory.ts";

/** What *Reveal* is called on this system, as VS Code's own menus call it. */
export function revealLabel(platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") {
    return "Reveal in Finder";
  }
  return platform === "win32" ? "Reveal in File Explorer" : "Open Containing Folder";
}

/** The label of `format` in the save dialog's file types. */
function formatLabel(format: SaveFormat): string {
  return SAVE_FORMATS.find((each) => each.format === format)?.label ?? format;
}

/**
 * The host every tab's save flow runs on, which keeps the last choices in
 * `memory`: the extension makes one, and hands it to each tab it opens.
 */
export const vscodeSaveHost = (memory: SaveMemory): SaveHost => ({
  where: async (path, format) => {
    const chosen = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path),
      filters: { [formatLabel(format)]: [format] },
      saveLabel: "Save",
      title: "Save as",
    });
    return chosen?.fsPath;
  },
  progress: (title, work) =>
    vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title, cancellable: true },
      (progress, token) => {
        // VS Code's bar moves by increments, in percent; the engine says where it is.
        let at = 0;
        return work(
          {
            get cancelled() {
              return token.isCancellationRequested;
            },
            onCancel: (listener) => {
              const listening = token.onCancellationRequested(listener);
              return () => listening.dispose();
            },
          },
          (message, fraction) => {
            const to = fraction === undefined ? at : Math.max(at, fraction * 100);
            progress.report({ message, increment: to - at });
            at = to;
          },
        );
      },
    ),
  saved: (said, path) => {
    const reveal = revealLabel();
    void vscode.window.showInformationMessage(said, "Open", reveal).then((pressed) => {
      const uri = vscode.Uri.file(path);
      if (pressed === "Open") {
        void vscode.commands.executeCommand("captainGrid.openViewer", uri);
      } else if (pressed === reveal) {
        void vscode.commands.executeCommand("revealFileInOS", uri);
      }
    });
  },
  failed: (said) => void vscode.window.showErrorMessage(said),
  remembered: (kind) => memory.last(kind),
  remember: (kind, choice) => memory.keep(kind, choice),
});
