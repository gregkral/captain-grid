/**
 * What a snapshot command was handed, read as a variable and the kind of
 * session it belongs to (ADR-0051). The command is the same whichever menu
 * ran it, so the shape of its argument is all that tells them apart:
 *
 * - the debugger's Variables pane hands `{ sessionId, container, variable }`,
 *   a DAP variable in a debug session;
 * - VS Code's Notebook Variables view hands `{ source, name, type, expression,
 *   … }`, `source` the notebook's URI as text (VS Code 1.139), and the cell's
 *   status bar hands the same shape;
 * - the Jupyter extension's Variables pane hands its own variable, `{ name,
 *   type, fileName, … }`, `fileName` the notebook's URI after a trip through
 *   its webview, so a plain object with a `path` — or a path, or nothing, for
 *   the notebook in front (the Jupyter extension 2025.9, and Data Wrangler
 *   1.24 reads it so).
 *
 * Pure, so it does not import `vscode`: a notebook is named as it was handed,
 * and the host finds it.
 */
import type { Variable } from "./snapshot.ts";

/** A notebook as a command names it: by its URI, by its file's path, or not at all — the one in front. */
export type NotebookReference = { uri: string } | { path: string } | Record<string, never>;

/** A variable a snapshot command was handed: a debug session's, or a notebook's. */
export type ClickedVariable =
  | { kind: "debug"; sessionId: string | undefined; variable: Variable }
  | { kind: "notebook"; notebook: NotebookReference; variable: Variable };

/** The variable `clicked` is, and where it is from; nothing if it is not one. */
export function clickedVariable(clicked: unknown): ClickedVariable | undefined {
  if (!isRecord(clicked)) {
    return undefined;
  }
  if ("variable" in clicked) {
    const { variable, sessionId } = clicked;
    return isRecord(variable) && named(variable)
      ? { kind: "debug", sessionId: text(sessionId), variable }
      : undefined;
  }
  if (!named(clicked)) {
    return undefined;
  }
  if (typeof clicked.source === "string") {
    return {
      kind: "notebook",
      notebook: { uri: clicked.source },
      variable: { name: clicked.name, evaluateName: text(clicked.expression) },
    };
  }
  const { fileName } = clicked;
  const path =
    typeof fileName === "string" ? fileName : isRecord(fileName) ? text(fileName.path) : undefined;
  return { kind: "notebook", notebook: path ? { path } : {}, variable: { name: clicked.name } };
}

/** Whether `value` is an object whose fields can be read. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Whether `value` has a name to take a snapshot by. */
function named<T extends Record<string, unknown>>(value: T): value is T & { name: string } {
  return typeof value.name === "string" && value.name !== "";
}

/** `value` if it is a string; nothing otherwise. */
function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
