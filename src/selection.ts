/**
 * The explorer's selection as a pair of files, or as a refusal.
 *
 * The two-step entry point — *Select for Compare*, then *Compare with
 * Selected* — names the sides explicitly, and pays for that with a stash the
 * user has to remember making. When they have already highlighted both files
 * there is nothing left to ask them, so `captainGrid.compareSelected` skips the
 * stash and compares what is in front of it (ADR-0027).
 *
 * What it cannot ask is which file is the left one. The explorer hands its
 * selection over as an ordered list and Captain Grid takes that order at its word:
 * the first is the left [[pane]] and so the spine of the display (ADR-0007),
 * the second is the right. A user who wanted them the other way round has the
 * two-step route, which is the one that asks.
 *
 * This file is the host's own decision and not the engine's, so it lives here
 * rather than in `src/engine/`, and it is pure so that the decision is testable
 * without a window manager: `extension.ts` shows the refusal and opens the
 * pair, and neither of those is a judgement.
 */
import { basename } from "node:path";
import type { ComparisonPaths } from "./engine/comparison.ts";

/**
 * What a selection turned out to be: a pair to compare, or a sentence saying
 * why it is not one.
 *
 * A refusal carries the whole sentence rather than a code, because there is
 * nothing for a caller to branch on — every way a selection can fail to be a
 * pair ends in the same notification, and the only thing that differs is what
 * it tells the user about their own selection. This is the opposite of an
 * [[engine error]] (ADR-0018), and for the opposite reason: nobody can offer to
 * install anything in response to having selected four files.
 */
export type Pairing = { paired: ComparisonPaths } | { refused: string };

/** The route that asks which side is which, named as the user sees it. */
const TWO_STEP = "right-click one and pick Select for Compare";

/**
 * The files Captain Grid offers itself for, by the only thing a selection knows
 * about them: their extension.
 *
 * This is the same list the manifest's `when` clauses carry, and it is stated
 * twice on purpose — a clause decides whether VS Code offers the menu item at
 * all and can only ask about the file that was right-clicked, while this
 * decides what the rest of the selection is, which is the hole that leaves. A
 * clause knows only that the selection holds several items
 * (`listMultiSelection`) and cannot look inside it, so a selection that is not
 * two tabular files is a menu the clause opens and this turns down (ADR-0037).
 * The two have to agree, and this one is the more generous of them: it reads
 * `.CSV` where the clause's regex would not. The same list reads a selection
 * for [[viewer]]s (`viewing.ts`), and filters the palette's picker.
 *
 * This is the one list, and every other spelling of it is held to it: the
 * manifest's clauses and "Open with" patterns by `menus.test.ts`, and the
 * formats the engine reads by `test_readers.py`. A format is added here, and a
 * test fails wherever else it was missed.
 *
 * An extension is not a claim about what a file contains — the reader decides
 * that, and says `unsupported_format` when it cannot (ADR-0014, ADR-0017). It
 * is a claim about what the user meant by including a file in a selection, and
 * a `.txt` beside two exports was not an offer to compare it.
 */
export const TABULAR = [
  ".csv",
  ".tsv",
  ".xlsx",
  ".xlsm",
  ".xlsb",
  ".xls",
  ".ods",
  ".parquet",
  ".arrow",
  ".feather",
  ".ipc",
  ".ndjson",
  ".jsonl",
] as const;

/**
 * The [[binary table]]s: the formats that open in the viewer on a click,
 * because VS Code has no view of its own for them. The rest of `TABULAR` are
 * [[text table]]s, which open as text unless the user sets Captain Grid as
 * their editor. The manifest's default entry names this list, held to it by
 * `menus.test.ts`.
 */
export const BINARY_TABLES = [
  ".xlsx",
  ".xlsm",
  ".xlsb",
  ".xls",
  ".ods",
  ".parquet",
  ".arrow",
  ".feather",
  ".ipc",
] as const;

/**
 * The [[text table]]s: the rest of `TABULAR`. The manifest's *Open With…*
 * entry names this list, held to it by `menus.test.ts`.
 */
export const TEXT_TABLES = [".csv", ".tsv", ".ndjson", ".jsonl"] as const;

/** Whether a path is a [[binary table]], which opens in the viewer by default. */
export function binaryTable(path: string): boolean {
  return hasExtension(path, BINARY_TABLES);
}

/** Whether a path is a [[text table]], which *Open as Text* opens (ADR-0076). */
export function textTable(path: string): boolean {
  return hasExtension(path, TEXT_TABLES);
}

/**
 * The viewer's custom editor, for the binary tables, at `priority: "default"`.
 * Users' `workbench.editorAssociations` already name it, for any format.
 */
export const VIEWER_TYPE = "captainGrid.viewer";

/**
 * The same viewer's custom editor for the text tables, at `priority: "option"`.
 *
 * A second view type because VS Code keeps only the first `customEditors`
 * entry of a view type, so one cannot hold two priorities. A setting that
 * names `captainGrid.viewer` for a text table still opens the viewer: VS Code
 * matches an editor that a setting names, whatever its own patterns are
 * (ADR-0075).
 */
export const TEXT_TABLE_VIEWER_TYPE = "captainGrid.textTableViewer";

/** Whether a selected path is one Captain Grid offers itself for, to compare or to view. */
export function tabular(path: string): boolean {
  return hasExtension(path, TABULAR);
}

/** Whether a path ends in one of `extensions`, whatever its case. */
function hasExtension(path: string, extensions: readonly string[]): boolean {
  const lowered = path.toLowerCase();
  return extensions.some((extension) => lowered.endsWith(extension));
}

/**
 * Pair the selection, or refuse it and say what the user selected.
 *
 * Repeats collapse first, because a selection holding one file twice is a
 * selection of one file and should be refused as one rather than opened as a
 * comparison of a file against itself. That comparison is worth having — it is
 * how a user checks the tool is honest before relying on it — but it is asked
 * for by naming the same file twice, not by clicking it once.
 *
 * What is left after that is the tabular files, and only they are candidates: a
 * selection is usually made by dragging or by holding a modifier down a tree
 * that also holds folders and readmes, so the two exports inside it are the
 * pair the user meant. This is not the same as picking two out of five
 * spreadsheets, which is a guess and is refused — nothing is chosen here, the
 * selection is only read for the files Captain Grid can be about.
 */
export function pairSelection(paths: readonly string[]): Pairing {
  const distinct = [...new Set(paths)];
  const pair = distinct.filter(tabular);
  if (pair.length === 2) {
    return { paired: { left: pair[0], right: pair[1] } };
  }
  return { refused: `${why(pair, distinct.length)} Select two, or ${TWO_STEP}.` };
}

/**
 * What the user's own selection was, in a sentence, so that a refusal is about
 * what they did rather than about what Captain Grid wanted.
 *
 * Three states and not one, because *you selected four*, *one of those is a
 * folder* and *you selected one* are different mistakes, and a user told the
 * wrong one of them looks for the wrong fix. Every one of them reaches the user:
 * the menu offers the command on any multi-selection (ADR-0037), and only this
 * can tell a pair from four spreadsheets.
 *
 * Too many is answered with the files' names, because the explorer keeps the
 * active editor's file selected, often scrolled out of sight, and a Cmd-click
 * adds to it: a user who clicked two can hold three, and a count alone does not
 * say which one they did not mean.
 */
function why(pair: readonly string[], selected: number): string {
  const pairable = pair.length;
  const unreadable = selected - pairable;
  if (unreadable > 0) {
    return (
      `Captain Grid compares CSV, Excel and Parquet files, and ` +
      `${unreadable} of the ${selected} selected ${unreadable === 1 ? "is" : "are"} not one.`
    );
  }
  if (pairable > 2) {
    const names = pair.map((path) => basename(path)).join(", ");
    return `Captain Grid compares two files at a time, and ${pairable} are selected: ${names}.`;
  }
  return "Captain Grid compares two files.";
}
