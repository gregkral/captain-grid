/**
 * What the help panel says (`help-panel.ts`), which the *Help* `?` in the
 * editor title bar opens, in a [[viewer]] and in a comparison (ADR-0072, and
 * ADR-0102 for where it sits and for its words): how to read the tab, what the
 * comparison's marks mean, and the keys. A viewer has none of the comparison's
 * marks and keys, so its panel has *Read the tab* and *Keys* only. Each
 * sentence is one STE sentence, written from its term's entry in `CONTEXT.md`.
 * Each entry says if its term is a glossary term or an explanation, and a unit
 * test holds each glossary term to a bold term in `CONTEXT.md`.
 */

import { DIFFERENCE_KEYS, TAB_KEYS, VIEW_KEYS, keysSaid } from "./keys.ts";
import type { RowStatus } from "./messages.ts";

/** What *columns not compared* is shortened to in a bar out of room, as *changed* is to `≠`. */
export const NOT_COMPARED_MARK = "⊘";

/** The panel's heading, its dialog's name, and the title bar button's tooltip after *Help*. */
export const HELP_TITLE = "Captain Grid help";

/** A mark the panel draws a sample of, in the grid's own colours and signs. */
export type Sample = "notCompared" | "key" | "unimportant" | "staged" | "readAs" | "pointer";

/** One entry: a term line, over the sentence that says what it is or does. */
export interface HelpEntry {
  term: string;
  /**
   * `glossary`: the term is a bold term of `CONTEXT.md` (or `glossary` names the
   * one it is said from), and a test holds it there. `explanation`: the entry
   * explains a part of the tab that the glossary does not name.
   */
  kind: "glossary" | "explanation";
  /** The bold term in `CONTEXT.md` that a glossary entry is said from, where `term` is a shorter form of it. */
  glossary?: string;
  says: string;
  /** A second sentence under `says`: what the grid shows for a row's status, or more that an entry does. */
  shows?: string;
  /** A row status, whose sign is drawn before the term (ADR-0099). */
  sign?: RowStatus;
  /** A sign in a sample, as the bar writes it when it is out of room. */
  mark?: string;
  sample?: Sample;
}

export interface HelpSection {
  heading: string;
  entries: HelpEntry[];
}

/**
 * The comparison's marks, from their `CONTEXT.md` entries. A row's status is
 * said by its sign and by what the grid shows, in the row order
 * (ADR-0099); each other mark has a sample. The [[column pointer]] comes after
 * the rows, because only a changed row has one.
 */
export const MARKS: readonly HelpEntry[] = [
  {
    term: "changed",
    kind: "glossary",
    glossary: "Kind",
    sign: "changed",
    says: "A row that is in the two files, with a different value in one or more cells.",
    shows: "Its row number and its changed cells are red on the left and green on the right.",
  },
  {
    term: "added",
    kind: "glossary",
    glossary: "Kind",
    sign: "added",
    says: "A row that is only in the right file.",
    shows: "Its row number and its cells are green, and the left side is hatched.",
  },
  {
    term: "removed",
    kind: "glossary",
    glossary: "Kind",
    sign: "removed",
    says: "A row that is only in the left file.",
    shows: "Its row number and its cells are red, and the right side is hatched.",
  },
  {
    term: "unchanged",
    kind: "glossary",
    glossary: "Status switch",
    sign: "unchanged",
    says: "A row that is in the two files, with no difference in the compared columns.",
    shows: "Its row number and its cells are not filled.",
  },
  {
    term: "column pointer",
    kind: "glossary",
    sample: "pointer",
    says: "An arrow in the line between the panes, on a changed row, that points to the nearest changed column off the screen.",
    shows: "Its card shows the name of the column, and a click on it goes to that column.",
  },
  {
    term: "not compared",
    kind: "glossary",
    glossary: "Summary",
    mark: NOT_COMPARED_MARK,
    sample: "notCompared",
    says: "A column that Captain Grid cannot read in a file, so the two files are not compared in it.",
  },
  {
    term: "key",
    kind: "glossary",
    glossary: "Key column(s)",
    sample: "key",
    says: "A column whose value identifies the row, so the rows of the two files match by their key and not by their order.",
  },
  {
    term: "unimportant",
    kind: "glossary",
    glossary: "Unimportant difference",
    sample: "unimportant",
    says: "A difference that you set as not important, such as spaces or capitalization, which has a quieter mark than a change.",
  },
  {
    term: "staged",
    kind: "glossary",
    glossary: "Staged change",
    sample: "staged",
    says: "A change to a key, a column role or a Read as setting that waits until you select Apply.",
  },
  {
    term: "Read as",
    kind: "glossary",
    glossary: "Source",
    sample: "readAs",
    says: "How each file is read: its header row, and the delimiter and encoding of a CSV.",
  },
];

/** One entry of *Read the tab*, and whether only a comparison has it. */
interface ReadEntry extends HelpEntry {
  comparisonOnly?: true;
}

/**
 * How to read the tab, in the order of the tab from the top: the panes and how
 * their rows match, the bar's controls, the grid's parts, the right edge, the
 * foot, then the Columns page. A viewer has the entries that are not
 * `comparisonOnly`, so its are the comparison's less those (parity).
 */
const READ_THE_TAB: readonly ReadEntry[] = [
  {
    term: "Pane",
    kind: "glossary",
    comparisonOnly: true,
    says: "Each pane shows one file, with its path at the top, and the right file is compared to the left file.",
  },
  {
    term: "Pane divider",
    kind: "glossary",
    comparisonOnly: true,
    says: "Drag the line between the panes to give one file more room, and double-click it to split the room evenly.",
  },
  {
    term: "Rows matched by key",
    kind: "explanation",
    comparisonOnly: true,
    says: "When a column is the key, a row matches the row in the other file that has the same key value.",
  },
  {
    term: "Rows matched by order",
    kind: "explanation",
    comparisonOnly: true,
    says: "When there is no key, the rows that are the same in the two files match first, and the other rows match in their order.",
  },
  {
    term: "Status switch",
    kind: "glossary",
    comparisonOnly: true,
    says: "All shows each row of the two files, and at the start All is lit.",
    shows:
      "Differences shows only the changed, added and removed rows, and the unchanged rows collapse into runs.",
  },
  {
    term: "Kinds menu",
    kind: "glossary",
    glossary: "Kind",
    comparisonOnly: true,
    says: "The ▾ after Differences opens a menu, where you tick the kinds of difference that Differences shows.",
    shows:
      "Each line gives the exact count of its kind, and the last line gives the unchanged rows.",
  },
  {
    term: "Filter",
    kind: "glossary",
    says: "Type a filter in the box in the bar to see only the rows it lets through, and its ? shows how to write one.",
  },
  {
    term: "Quiet column",
    kind: "glossary",
    comparisonOnly: true,
    says: "A column with no differences, which the button in the bar hides or shows.",
  },
  {
    term: "Row number",
    kind: "explanation",
    says: "The number at the left of a row shows where the row is in the file.",
  },
  {
    term: "Column header",
    kind: "explanation",
    says: "The header shows the name and the type of the column, and its ⋮ menu sorts, pins and hides the column.",
    shows:
      "With two or more columns selected, a selected column's ⋮ menu acts only on all of them; to act on one, select only that column.",
  },
  {
    term: "Column filter",
    kind: "glossary",
    comparisonOnly: true,
    says: "Press a count in a column header to see only the rows that differ in that column.",
  },
  {
    term: "Collapsed run",
    kind: "glossary",
    comparisonOnly: true,
    says: "A line in the grid that stands for the rows that Differences or a column filter leaves out, and a click on it shows them.",
  },
  {
    term: "Column stats",
    kind: "glossary",
    says: "Click a column's type, or Show in Columns in its ⋮ menu, to open the Columns page at that column.",
    shows:
      "There you see how many values are missing or distinct, the most common values and the notes, and a number's range, mean, median and spread.",
  },
  {
    term: "Difference map",
    kind: "glossary",
    comparisonOnly: true,
    says: "The strip at the right edge shows where the differences are in the files, and a click on it goes there.",
  },
  {
    term: "Sheet tabs",
    kind: "glossary",
    says: "The tabs at the foot of a workbook name its sheets, and a click on one reads that sheet.",
  },
  {
    term: "Columns page",
    kind: "glossary",
    says: "The second page shows the column stats of each column of each file, and the details of the selected column.",
    shows:
      "A histogram bar, a common value or a far values link in the details adds its condition to the filter and opens the Rows page.",
  },
];

/** The entries of *Read the tab* for a viewer or a comparison. */
function readTheTab(comparison: boolean): HelpEntry[] {
  return READ_THE_TAB.filter((entry) => comparison || !entry.comparisonOnly).map(
    ({ comparisonOnly: _only, ...entry }) => entry,
  );
}

/** A key the tab answers: the chord, as the platform writes it, and what it does. */
function key(chord: string, says: string, mac: boolean): HelpEntry {
  return { term: keysSaid(chord, mac), kind: "explanation", says };
}

/** The keys of the grid, in a viewer and in a comparison. */
function gridKeys(mac: boolean): HelpEntry[] {
  return [
    key(
      VIEW_KEYS.grid,
      "Move into the grid, where the arrow keys select a cell and Enter shows its full value.",
      mac,
    ),
    key(VIEW_KEYS.columnMenu, "Open the ⋮ menu of the column of the selected cell or header.", mac),
    key(VIEW_KEYS.cellMenu, "Open the right-click menu of the selected cell.", mac),
    key(
      VIEW_KEYS.cellMenuKey,
      "Open the right-click menu of the selected cell, on a keyboard with a Menu key.",
      mac,
    ),
    key(TAB_KEYS.focusFilter, "Put the cursor in the filter box.", mac),
    key(TAB_KEYS.clearFilter, "Clear the filter: empty the box and show every row.", mac),
    key(TAB_KEYS.nextMatch, "Go to the next cell that the filter's words match.", mac),
    key(TAB_KEYS.previousMatch, "Go to the previous cell that the filter's words match.", mac),
    key(TAB_KEYS.switchPage, "Change the page: Rows or Columns.", mac),
    key(TAB_KEYS.goToColumn, "Open Go to column, to find a column by name.", mac),
    key(TAB_KEYS.readAs, "Open or close Read as: the header row, delimiter and encoding.", mac),
    key(TAB_KEYS.refresh, "Refresh: read the data again.", mac),
    key(TAB_KEYS.saveShownRows, "Open Save as, to save what the grid shows to a new file.", mac),
    key(VIEW_KEYS.extend, "Make the selection larger by one cell, row or column.", mac),
    key(VIEW_KEYS.rows, "Select the rows of the selected cells.", mac),
    key(VIEW_KEYS.columns, "Select the columns of the selected cells.", mac),
    key(VIEW_KEYS.copy, "Copy the selected cells, on either page, to paste in a spreadsheet.", mac),
    key(
      VIEW_KEYS.close,
      "Close a card or a menu, or clear the selection; when the focus is in this help, close this help.",
      mac,
    ),
    ...COLUMNS_PAGE_KEYS,
  ];
}

/**
 * The keys of the Columns page's table (ADR-0109), which the page answers
 * itself, the same on every platform: they are not chords of `keys.ts`.
 */
const COLUMNS_PAGE_KEYS: readonly HelpEntry[] = [
  {
    term: "← → ↑ ↓ Home End",
    kind: "explanation",
    says: "On the Columns page, move the active cell one cell, or to the first or the last column of the file.",
  },
  {
    term: "Enter",
    kind: "explanation",
    says: "On the Columns page, open or close the details of the active cell's column; Esc first clears a larger selection, then closes them.",
  },
];

/** The comparison's own keys: to each difference, and the apply. */
function comparisonKeys(mac: boolean): HelpEntry[] {
  return [
    key(
      DIFFERENCE_KEYS.next,
      "Go to the next difference of the ticked kinds, with All or Differences lit; on the Columns page, to the next column that differs.",
      mac,
    ),
    key(
      DIFFERENCE_KEYS.previous,
      "Go to the previous difference of the ticked kinds, with All or Differences lit; on the Columns page, to the previous column that differs.",
      mac,
    ),
    key(VIEW_KEYS.apply, "Apply the staged changes.", mac),
    key(
      VIEW_KEYS.solo,
      "On a line of the kinds menu, show only that kind, and do it again to go back to the kinds as they were.",
      mac,
    ),
    key(
      VIEW_KEYS.soloKey,
      "On the line of the kinds menu that has the focus, show only that kind, and do it again to go back.",
      mac,
    ),
  ];
}

/**
 * The panel's sections for a viewer or a comparison, with each key as `mac`
 * says the platform writes it. The one function draws both tabs' panels, so
 * what a viewer says is what a comparison says (parity).
 */
export function helpSections(comparison: boolean, mac: boolean): HelpSection[] {
  if (!comparison) {
    return [
      { heading: "Read the tab", entries: readTheTab(false) },
      { heading: "Keys", entries: gridKeys(mac) },
    ];
  }
  return [
    { heading: "Read the tab", entries: readTheTab(true) },
    { heading: "Marks", entries: [...MARKS] },
    { heading: "Keys", entries: [...comparisonKeys(mac), ...gridKeys(mac)] },
  ];
}
