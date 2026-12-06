/**
 * The [[comparison profile]] as the tab stages it: two profiles, and what the
 * difference between them says.
 *
 * ADR-0013 makes the profile a form rather than a live control. What the tab
 * can change that moves a row — [[column role]]s, a workbook's sheet — is
 * edited in a draft and put in force in one recomputation on the user's word, because
 * setting three key columns one click at a time would pay for three comparisons
 * and show two results nobody asked for. The grid is always of the *applied*
 * profile, which is the one the engine last answered with.
 *
 * The risk that decision takes is a grid that no longer reflects the controls
 * without saying so. So the words the tab uses about the gap — which columns
 * are staged, what is waiting — are here, where a test can hold them, and
 * `main.ts` decides only where they go.
 *
 * No DOM, and nothing is ever edited in place: a staged change is a new profile,
 * so the applied one cannot be touched by a click by accident.
 */
import { columnLabel } from "./finding.ts";
import { numeral } from "./numeral.ts";
import type {
  Column,
  Described,
  DroppedRoles,
  Files,
  HeaderRow,
  Profile,
  Remembered,
  Side,
  Source,
} from "./messages.ts";

/**
 * The [[header row]] of a file whose first row is already data: none
 * (ADR-0084). The word the wire and a stored record carry (`HeaderRow`).
 */
export const NO_HEADER_ROW = "none" as const;

/**
 * Whether `kept`, read from a stored record, is a [[header row]]: a row number
 * from 0, or none (ADR-0084).
 */
export function isHeaderRow(kept: unknown): kept is HeaderRow {
  return kept === NO_HEADER_ROW || (Number.isInteger(kept) && (kept as number) >= 0);
}

/**
 * One line of what an apply changes, as the staged strip and the Applying
 * card say it: `said` on the line, and `every` change that it stands for, one
 * change to an item, for its hover. Changes of one kind share a line, so a
 * card with nine ignored columns has one line for them.
 */
export interface ChangeLine {
  said: string;
  every: string[];
  /**
   * Set on a line that says what a change will cause, not a change the user
   * made: it is said first and is not counted (a lost key, ADR-0013).
   */
  consequence?: true;
}

/** What a column is for in a comparison (ADR-0004). One of them per column. */
export type Role = "key" | "standard" | "ignored";

/** A role as the user reads it. `standard` is the engine's word, not theirs. */
const ROLE_WORDS: Record<Role, string> = {
  key: "key",
  standard: "compared",
  ignored: "ignored",
};

/** A column's role in a profile: a key, ignored, or neither. */
export function roleOf(profile: Profile, key: string): Role {
  if (profile.key.includes(key)) {
    return "key";
  }
  return profile.ignored.includes(key) ? "ignored" : "standard";
}

/**
 * The profile with one column's role changed, and the profile now the user's.
 *
 * One role at a time, so the column leaves both lists before it joins one. A
 * key joins at the end, which is the order the user built a composite key in.
 * Touching a role at all makes the key chosen rather than proposed, and for good
 * — "detection never runs again over a profile a human has touched" (ADR-0013).
 */
export function withRole(profile: Profile, key: string, role: Role): Profile {
  const others = (names: string[]) => names.filter((name) => name !== key);
  return {
    ...profile,
    key: role === "key" ? [...others(profile.key), key] : others(profile.key),
    ignored: role === "ignored" ? [...others(profile.ignored), key] : others(profile.ignored),
    origin: "chosen",
  };
}

/** A [[source]] setting a csv's *Read as* offers to override. */
export type SourceField = "delimiter" | "encoding";

/**
 * The profile with one side's delimiter or encoding chosen, or `null` to leave
 * it to detection. Nothing else moves: a key the engine proposed stays its
 * own, so the engine proposes one afresh over the side read anew (ADR-0032).
 */
export function withSource(
  profile: Profile,
  side: Side,
  field: SourceField,
  value: string | null,
): Profile {
  return { ...profile, [side]: { ...profile[side], [field]: value } };
}

/**
 * The profile with one side's [[header row]] set. Staged, as a delimiter is,
 * because new column names can change the key, the roles and the pairing
 * (ADR-0064). Set back to 0, the file's first row, it is the profile it was.
 */
export function withHeaderRow(profile: Profile, side: Side, row: HeaderRow): Profile {
  return { ...profile, [side]: { ...profile[side], header_row: row } };
}

/**
 * The profile of the pair the other way round (ADR-0067): each side's
 * [[source]] goes with its file to the other side, and the roles stay, because
 * they name columns and the columns are the same. Spelt in the same order, so
 * a draft exchanged twice compares equal to what it was.
 */
export function exchangedSides(profile: Profile): Profile {
  return { ...profile, left: profile.right, right: profile.left };
}

/**
 * The number the grid gives a file's first row, as `captainGrid.firstRowNumber`
 * sets it (ADR-0065): 1 as Excel counts, by default; 0, the row's place in its
 * file as the engine counts; or -1, so that under a header in the first row
 * the data rows count from 0, as a DataFrame's index does.
 */
export type FirstRow = -1 | 0 | 1;

/** The numbers a first row can have. */
export const FIRST_ROWS: readonly FirstRow[] = [-1, 0, 1];

/** The number a first row has unless a developer sets another: 1, as Excel counts. */
export const EXCEL_FIRST_ROW: FirstRow = 1;

/**
 * The number the grid gives the row at `place` in its file, from 0. The
 * engine, the protocol and a profile count rows by place; only what the tab
 * shows counts from `first` (ADR-0065).
 */
export function rowNumbered(place: number, first: FirstRow): number {
  return place + first;
}

/** The place in its file, from 0, of the row the grid numbers `numbered`: `rowNumbered` undone. */
export function rowPlace(numbered: number, first: FirstRow): number {
  return numbered - first;
}

/** What the hover text says of a file read with no header row. */
const NO_HEADER_ROW_SAID = "No header row";

/**
 * A [[header row]] by the number the grid draws beside it (`rowNumbered`), or
 * nothing with none (ADR-0084).
 */
function headerRowNumbered(row: HeaderRow, first: FirstRow): number | undefined {
  return row === NO_HEADER_ROW ? undefined : rowNumbered(row, first);
}

/** A [[header row]]'s number as text (`headerRowNumbered`), or nothing with none. */
function headerRowNumeral(row: HeaderRow, first: FirstRow): string | undefined {
  const numbered = headerRowNumbered(row, first);
  return numbered === undefined ? undefined : numeral(numbered);
}

/** What the hover text of a header row other than a file's first adds. */
const ROWS_ABOVE = "the rows above it are not read";

/** The [[header row]] as a side's *Read as* offers it: a field, and *Use selected row* beside it. */
export type HeaderRowSetting = {
  label: string;
  /** The row the field holds, by its number: the row the source asks for; nothing under none. */
  row: number | undefined;
  /** Whether the source asks for no header row: the *None* checkbox beside the field (ADR-0084). */
  none: boolean;
  /** What the *None* checkbox says. */
  noneLabel: string;
  /** What the *None* checkbox's hover text says it does. */
  noneNote: string;
  /** The number of the file's first row: the lowest the field takes. */
  first: FirstRow;
  /** Whether the row is staged: a comparison's draft reads it otherwise than what is applied. */
  staged: boolean;
  /** What the button says. */
  use: string;
  /** The header row *Use selected row* sets, by its place in the file, or nothing where it is off. */
  selected: number | undefined;
  /** What the button's hover text says it does, or why it is off. */
  note: string;
};

/**
 * A side's [[header row]], as *Read as* offers it, for a file the engine says
 * has one: a csv, a workbook, or a typed file (a parquet, an Arrow file or
 * JSON lines); nothing for another, such as a [[snapshot]] (ADR-0064, ADR-0078).
 *
 * `picked` is the row selected on that side, by its place among the data
 * rows, from 0, read under the header row `file` was read from. What it sets
 * is that row's place in the file (`fileRow`); what the field and the note
 * say is the number the grid draws beside it (`rowNumbered`). One function for
 * the viewer and each side of a comparison, as `sourceSettings` is: a viewer's
 * `source` is what it read; a comparison's is the draft's, and `applied` is
 * what the grid was read under.
 */
export function headerRowSetting(
  file: Described,
  source: Source,
  first: FirstRow,
  applied: Source = source,
  picked?: number,
): HeaderRowSetting | undefined {
  if (!file.headed) {
    return undefined;
  }
  const selected = picked === undefined ? undefined : fileRow(file.header_row, picked);
  const asked = source.header_row;
  return {
    label: "Header row",
    row: headerRowNumbered(asked, first),
    none: asked === NO_HEADER_ROW,
    noneLabel: "None",
    // Every typed file (a parquet, an Arrow file or JSON lines) says `parquet`.
    // Its stored names are text in row 1, so its columns that are not text
    // are read as text (ADR-0084).
    noneNote:
      file.format === "parquet"
        ? `${NO_HEADER_ROW_SAID}: read every row as data, name the columns column 1, column 2 ` +
          "and on, and read the columns that are not text as text, so the stored names fit in row 1"
        : `${NO_HEADER_ROW_SAID}: read every row as data, and name the columns column 1, column 2 and on`,
    first,
    staged: source.header_row !== applied.header_row,
    use: "Use selected row",
    selected,
    note:
      selected === undefined
        ? "Select one row of this file to read its column names from it"
        : `Read the column names from row ${numeral(rowNumbered(selected, first))}, the row selected`,
  };
}

/**
 * A [[snapshot]]'s file as the tab is told it: with no [[header row]], so no
 * *Read as*. The engine reads a snapshot as the parquet it is written to, and
 * says it has a header row; a snapshot's frame is fixed in the code that makes
 * it (ADR-0078). One function for the viewer's tab and a comparison of
 * snapshots.
 */
export function snapshotFile(file: Described): Described {
  return { ...file, headed: false };
}

/** A comparison's files as the tab is told them: each [[snapshot]] side as `snapshotFile` says. */
export function toldFiles(paths: { snapshots?: Record<Side, boolean> }, files: Files): Files {
  const told = (side: Side) => (paths.snapshots?.[side] ? snapshotFile(files[side]) : files[side]);
  return { left: told("left"), right: told("right") };
}

/**
 * The place in its file, from 0, of the data row at `index` among a file's data
 * rows, read under `headerRow`. The header row is a row of the file too, at
 * place 0 unless *Read as* sets another, so the first data row is at place 1.
 * `rowNumbered` makes it the number the grid draws and the Header row field
 * takes (ADR-0064, ADR-0065). A file with no header row of its own, such as a
 * [[snapshot]], reads as one with its header row at place 0. With none, every
 * row is data, so the first data row is at place 0 (ADR-0084).
 */
export function fileRow(headerRow: HeaderRow, index: number): number {
  return (headerRow === NO_HEADER_ROW ? 0 : headerRow + 1) + index;
}

/**
 * What the row-number column says over the rows: the [[header row]]'s own
 * number, so the user sees which row of the file the column names are, and the
 * numbers under it count on from it. Its hover text says it is the header
 * row, and, where it is not the file's first, that the rows above it are not
 * read (ADR-0065). Nothing with no header row, so no number points to a header
 * that is not there (ADR-0084).
 */
export function headerNumber(place: HeaderRow, first: FirstRow): { number: string; title: string } {
  const number = headerRowNumeral(place, first);
  if (number === undefined) {
    return { number: "", title: NO_HEADER_ROW_SAID };
  }
  const title = `Header row ${number}`;
  return { number, title: place === 0 ? title : `${title}: ${ROWS_ABOVE}` };
}

/**
 * The tag on the *Read as* button while a side was read from a [[header row]]
 * other than its first row, so rows are never gone without a sign (ADR-0064):
 * `H4`, or one per pane in pane order, `H4 · H1`, by the numbers the grid
 * draws, with the hover text in full; `H–` for a file with no header row
 * (ADR-0084). `who` names each pane in a comparison; a viewer has one file,
 * and names none.
 */
export function headerRowTag(
  files: readonly Described[],
  first: FirstRow,
  who?: readonly string[],
): { tag: string; title: string } | undefined {
  if (files.every((file) => file.header_row === 0)) {
    return undefined;
  }
  const numbers = files.map((file) => headerRowNumeral(file.header_row, first));
  const tag = numbers.map((row) => `H${row ?? "–"}`).join(" · ");
  if (!who) {
    const title =
      numbers[0] === undefined ? NO_HEADER_ROW_SAID : `Header row ${numbers[0]}: ${ROWS_ABOVE}`;
    return { tag, title };
  }
  const title = numbers
    .map(
      (row, index) =>
        `${who[index]} file: ${row === undefined ? NO_HEADER_ROW_SAID.toLowerCase() : `header row ${row}`}`,
    )
    .join(" · ");
  return { tag, title };
}

/** A choice the panel offers for a [[source]] setting: the engine's value, and the user's word. */
export type Offered = { value: string; label: string };

/** The delimiters the engine detects between, and reads. `reader.py`'s `DELIMITERS`. */
export const DELIMITERS: readonly Offered[] = [
  { value: ",", label: "comma" },
  { value: ";", label: "semicolon" },
  { value: "\t", label: "tab" },
  { value: "|", label: "pipe" },
];

/**
 * The encodings the bar offers a csv in, by the names Python's codecs know;
 * "Other…" takes any other text codec Python knows, which the engine checks
 * (`reader.py`'s `_refused_encoding`).
 */
export const ENCODINGS: readonly Offered[] = [
  { value: "utf-8", label: "UTF-8" },
  { value: "windows-1252", label: "Windows-1252" },
  { value: "windows-1250", label: "Windows-1250" },
  { value: "latin-1", label: "Latin-1" },
  { value: "iso-8859-2", label: "ISO-8859-2" },
  { value: "utf-16", label: "UTF-16" },
  { value: "shift-jis", label: "Shift-JIS" },
  { value: "gb18030", label: "GB18030" },
  { value: "mac-roman", label: "Mac Roman" },
];

/** A value as the user reads it, or the value itself where nothing names it. */
export function offeredLabel(offered: readonly Offered[], value: string | null): string {
  return offered.find((choice) => choice.value === value)?.label ?? value ?? "";
}

/**
 * A delimiter as the user reads it: the four by name, and any other one
 * character as itself — "Other…" takes any — but a space, which drawn as
 * itself is nothing at all, and a control character, said by its code point.
 */
export function delimiterLabel(value: string | null): string {
  if (value === " ") {
    return "space";
  }
  const code = value?.length === 1 ? value.charCodeAt(0) : 0x20;
  return (code < 0x20 || code === 0x7f) && value !== "\t"
    ? `U+${code.toString(16).toUpperCase().padStart(4, "0")}`
    : offeredLabel(DELIMITERS, value);
}

/** An encoding as the user reads it: one the engine offers by name, any other as itself. */
export function encodingLabel(value: string | null): string {
  return offeredLabel(ENCODINGS, value);
}

export const SIDE_WORDS: Record<Side, string> = { left: "Left", right: "Right" };

/** A delimiter or encoding in words: the one chosen, or what detection found and that it did. */
function detectedWord(
  label: (value: string | null) => string,
  value: string | null,
  detected: string | null,
): string {
  return value === null ? `${label(detected)} (detected)` : label(value);
}

/**
 * The staged [[source]] edits, named as the role changes are: each
 * side's delimiter, encoding and header row that the draft reads differently, from what it
 * is now to what it will be. `files` is what the comparison on screen was read
 * as, which is what a setting left to detection stands for. A sheet is never
 * staged: its tab reads it at once (ADR-0032).
 */
export function sourceChanges(
  applied: Profile,
  draft: Profile,
  files: Files,
  first: FirstRow,
): string[] {
  return (["left", "right"] as const).flatMap((side) =>
    readingChanges(applied[side], draft[side], files[side], first, SIDE_WORDS[side]),
  );
}

/**
 * One file's delimiter, encoding and header row that `now` reads differently from `was`,
 * in words, from what it was to what it will be: `described` is what the file
 * was read as, which is what a setting left to detection stands for. `who`
 * names the side in a comparison; a [[viewer]] has one file, and names none.
 * One wording for both, so a viewer's ghost and a comparison's strip say a
 * change the same way.
 */
export function readingChanges(
  was: Source,
  now: Source,
  described: Described,
  first: FirstRow,
  who?: string,
): string[] {
  const named = (field: string) => (who ? `${who} ${field}` : capitalised(field));
  const said: string[] = [];
  if (was.delimiter !== now.delimiter) {
    const detected = described.detected_delimiter;
    said.push(
      `${named("delimiter")}: ${detectedWord(delimiterLabel, was.delimiter, detected)} → ${detectedWord(delimiterLabel, now.delimiter, detected)}`,
    );
  }
  if (was.encoding !== now.encoding) {
    const detected = described.detected_encoding;
    said.push(
      `${named("encoding")}: ${detectedWord(encodingLabel, was.encoding, detected)} → ${detectedWord(encodingLabel, now.encoding, detected)}`,
    );
  }
  if (was.header_row !== now.header_row) {
    const [from, to] = [was.header_row, now.header_row].map(
      (row) => headerRowNumeral(row, first) ?? NO_HEADER_ROW,
    );
    said.push(`${named("header row")}: ${from} → ${to}`);
  }
  return said;
}

/** A word with its first letter in capitals, to open a sentence. */
function capitalised(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * A remembered sheet pick this side's workbook could not honour, with what is
 * compared instead, or nothing where it was honoured.
 *
 * A renamed tab does not make a remembered pair unopenable — the first sheet is
 * read — but a comparison of a sheet the user did not pick is exactly the kind
 * of fallback that has to say so, for the reason a dropped key does (ADR-0013).
 * The [[sheet tabs]] say it on the first sheet's tab, which is lit for it.
 */
export function missingSheet(described: Described): string | undefined {
  if (described.missing_sheet === null) {
    return undefined;
  }
  return `No sheet called ${described.missing_sheet}, so ${described.sheet ?? ""} is compared`;
}

/** What losing the last key causes: rows pair without a key (ADR-0016, one unkeyed algorithm). */
const LOST_KEY = "No key column: rows will pair by their content and order, not by a key.";

/**
 * What is waiting, named rather than counted.
 *
 * "3 staged changes" does not tell a user about to pay seconds for a
 * recomputation what they are paying for. Roles come in the file's own column
 * order rather than the order they were clicked in, because the list is read
 * against the header above it.
 *
 * Changes of one kind and one move share a line: the first column's name,
 * and how many more (`ChangeLine`). A column with no name is said by its
 * number, as the column lists say it (`columnLabel`). A named column is said
 * by the layout's name only, not by the spelling of each file.
 *
 * Losing the last key is said out loud as well as the role change that did it:
 * it changes the algorithm rather than a parameter of it, and it is a supported
 * choice that the user should see the consequence of before the apply rather
 * than after (ADR-0013). That line is a consequence, not a change: it is
 * marked so, and `changesSaid` says it first and does not count it.
 */
export function changes(applied: Profile, draft: Profile, columns: Column[]): ChangeLine[] {
  const moves = new Map<string, string[]>();
  columns.forEach((column, place) => {
    const was = roleOf(applied, column.key);
    const now = roleOf(draft, column.key);
    if (was !== now) {
      const move = `${ROLE_WORDS[was]} → ${ROLE_WORDS[now]}`;
      const names = moves.get(move) ?? [];
      names.push(columnLabel([column.name], place).text);
      moves.set(move, names);
    }
  });
  const said = [...moves].map(([move, names]): ChangeLine => {
    const more = names.length > 1 ? ` and ${numeral(names.length - 1)} more` : "";
    return { said: `${names[0]}${more}: ${move}`, every: names.map((name) => `${name}: ${move}`) };
  });
  if (applied.key.length > 0 && draft.key.length === 0) {
    said.push({ ...alone(LOST_KEY), consequence: true });
  }
  return said;
}

/** A change that has a line of its own. */
export function alone(said: string): ChangeLine {
  return { said, every: [said] };
}

/** Lines of changes as one text, as `changesSaid` gives them. */
export interface ChangesSaid {
  /** What the changes will cause, said first, or nothing where they cause nothing to warn of. */
  consequence?: string;
  /** The change lines, between dots. */
  said: string;
  /** The consequence, then every change, one to an item, for the hover. */
  every: string[];
  /** How many changes the user made: the consequence is not one. */
  count: number;
}

/**
 * Lines of changes as one text: the one consequence apart, which the callers
 * put first; the change lines, between dots; every item, one to a line, for
 * the hover; and the count of changes. The staged strip puts the consequence
 * in bold before the count. The Applying card puts it before the changes in
 * its step. Both say their changes with this.
 */
export function changesSaid(lines: readonly ChangeLine[]): ChangesSaid {
  const consequence = lines.find((line) => line.consequence);
  const every = lines.filter((line) => !line.consequence).flatMap((line) => line.every);
  return {
    ...(consequence ? { consequence: consequence.said } : {}),
    said: lines
      .filter((line) => !line.consequence)
      .map((line) => line.said)
      .join(" · "),
    every: [...(consequence?.every ?? []), ...every],
    count: every.length,
  };
}

/**
 * Whether a column's role is staged: set in the draft, and not yet in force.
 *
 * What the header's staged rule is drawn from, so the answer to *which column
 * did I just change* is on the column rather than only in a list (ADR-0013).
 */
export function staged(applied: Profile, draft: Profile, key: string): boolean {
  return roleOf(applied, key) !== roleOf(draft, key);
}

/**
 * Whether a column is a key the engine proposed rather than one anyone chose.
 *
 * Asked of the applied profile: a proposal is a fact about the comparison on
 * screen, and a mis-proposal the user cannot tell from their own decision is one
 * they will read as their own mistake (ADR-0013).
 */
export function proposedKey(applied: Profile, key: string): boolean {
  return applied.origin === "proposed" && applied.key.includes(key);
}

/**
 * The store's own version, written beside every profile the host keeps.
 *
 * It exists because a stored field can stop meaning what it meant. Version 1
 * was written when the [[epsilon]] shipped at zero, so every profile of that
 * age holds a zero that is the old default rather than a user who asked for
 * exact equality — and the two are different answers the engine now tells
 * apart. Bumping the key would answer that by forgetting the whole profile,
 * and a [[column role]] is a decision nobody can reconstruct; the version
 * forgets the one field whose meaning moved and keeps the rest.
 *
 * Version 3 is when the host began keeping a profile per pair of sheets as
 * well as of paths (`memory.ts`). The profile itself means what version 2's
 * did, so a record of either keeps its epsilon.
 *
 * Version 4 is when the [[header row]] began to count from 0, as the grid
 * numbers rows, and not from 1 (ADR-0064). A version 3 record that holds one
 * is read one row up, so its 1, the old first row, is the first row still.
 */
export const PROFILE_VERSION = 4;

/**
 * A profile as the host's store holds one: what was applied, and which version
 * of the store wrote it.
 */
export type RememberedRecord = { version: number; profile: Profile };

/** What the host writes for a pair: the applied profile, stamped with the store's version. */
export function rememberedRecord(profile: Profile): RememberedRecord {
  return { version: PROFILE_VERSION, profile };
}

/**
 * A profile the host kept for a pair, or nothing when what it kept is not one.
 *
 * The host's store is the user's workspace state and outlives any version of
 * this extension, so what comes back is checked rather than trusted: a profile
 * that does not read is a pair opened as though nobody had configured it, which
 * is the one thing that cannot mis-pair a row.
 *
 * A record from before the store was versioned is read for everything but its
 * epsilon, which meant the default of its day and would otherwise hold a pair
 * at exact equality the user never asked for.
 */
export function rememberedProfile(kept: unknown): Remembered | undefined {
  if (typeof kept !== "object" || kept === null) {
    return undefined;
  }
  const record = kept as Record<string, unknown>;
  const stamped =
    typeof record.version === "number" &&
    record.version >= 2 &&
    record.version <= PROFILE_VERSION &&
    typeof record.profile === "object";
  const held = (stamped ? record.profile : record) as Record<string, unknown>;
  if (held === null) {
    return undefined;
  }
  const names = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((name) => typeof name === "string");
  const rules = held.rules as Record<string, unknown> | null;
  if (
    !names(held.key) ||
    !names(held.ignored) ||
    typeof rules !== "object" ||
    rules === null ||
    !Object.values(rules).every((on) => typeof on === "boolean") ||
    typeof held.epsilon !== "number" ||
    !(held.epsilon >= 0) ||
    typeof held.spine !== "string" ||
    (held.origin !== "proposed" && held.origin !== "chosen")
  ) {
    return undefined;
  }
  const fromOne = stamped && (record.version as number) < 4;
  const left = rememberedSource(held.left, fromOne);
  const right = rememberedSource(held.right, fromOne);
  return {
    key: held.key,
    ignored: held.ignored,
    rules: rules as Record<string, boolean>,
    ...(stamped ? { epsilon: held.epsilon } : {}),
    spine: held.spine,
    origin: held.origin,
    ...(left ? { left } : {}),
    ...(right ? { right } : {}),
  };
}

/**
 * A whole profile as a `vscode://` link carries one (ADR-0081), or nothing
 * when it is not one. It is read as a record of this store's version is, but
 * nothing in it may be dropped: a link says what to open, so a side whose
 * source does not read makes the whole profile unreadable.
 */
export function linkedProfile(carried: unknown): Profile | undefined {
  const read = rememberedProfile({ version: PROFILE_VERSION, profile: carried });
  return read?.epsilon !== undefined && read.left && read.right
    ? { ...read, epsilon: read.epsilon, left: read.left, right: read.right }
    : undefined;
}

/** A viewer's [[source]] as a `vscode://` link carries one (ADR-0081), or nothing when it is not one. */
export function linkedSource(carried: unknown): Source | undefined {
  return rememberedSource(carried, false);
}

/**
 * Whether the engine splits a csv on `delimiter`: one ASCII character, but a
 * quote or a line end (`reader.py`'s `_refused_delimiter`).
 */
function readsAsDelimiter(delimiter: string): boolean {
  return delimiter.length === 1 && delimiter.charCodeAt(0) < 0x80 && !'"\r\n'.includes(delimiter);
}

/**
 * A side's remembered [[source]], or nothing when it does not read as one.
 *
 * Unlike a role, a source is cheap to lose — the worst of it is the first sheet
 * and a detected delimiter — so one that does not read costs itself rather than
 * the whole profile. A record from before sources existed has none, which is
 * the same answer.
 */
function rememberedSource(kept: unknown, fromOne: boolean): Source | undefined {
  if (typeof kept !== "object" || kept === null || Array.isArray(kept)) {
    return undefined;
  }
  const record = kept as Record<string, unknown>;
  const field = (name: string): string | null | undefined => {
    const value = record[name] ?? null;
    return value === null || typeof value === "string" ? value : undefined;
  };
  const sheet = field("sheet");
  const delimiter = field("delimiter");
  const encoding = field("encoding");
  // Absent in a record written before header rows existed, which read from the first row;
  // counted from 1 in one written before version 4.
  const held = record.header_row ?? null;
  const header_row = held === null ? 0 : fromOne && typeof held === "number" ? held - 1 : held;
  // The engine refuses a delimiter that is not one ASCII character and an encoding it
  // does not read, and it refuses the whole open with it: so a stored value it
  // would refuse is dropped here, where dropping it costs only itself. Which
  // codecs Python knows is the engine's to say, so an encoding is held only to
  // being one.
  if (
    sheet === undefined ||
    delimiter === undefined ||
    encoding === undefined ||
    (delimiter !== null && !readsAsDelimiter(delimiter)) ||
    (encoding !== null && encoding.trim() === "") ||
    !isHeaderRow(header_row)
  ) {
    return undefined;
  }
  return { sheet, delimiter, encoding, header_row };
}

/**
 * The profile to remember for a pair: what the comparison used, plus what it
 * could not place.
 *
 * A [[column role]] naming a column the layout does not have is dropped from
 * the comparison, so nothing is drawn as being in force that the rows did not
 * pair by. Dropping it from the *memory* would be a much larger claim: the
 * file that grew a second `price` renamed the column the saved key named, and
 * it can lose it again. A user who then changes a rule and presses Apply would
 * otherwise lose a key they never touched, silently, to a write they asked for
 * about something else. So the dropped roles go back in exactly as they came
 * out, and come back into force by themselves once the layout holds their
 * column again.
 *
 * They can never collide with what was applied: the engine drops precisely the
 * roles naming no column of this layout, and everything applied names one.
 */
export function remembered(applied: Profile, dropped: DroppedRoles): Profile {
  return {
    ...applied,
    key: [...applied.key, ...dropped.key],
    ignored: [...applied.ignored, ...dropped.ignored],
  };
}
