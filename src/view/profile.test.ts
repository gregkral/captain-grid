/**
 * The staged profile: what the controls edit, what the grid was computed from,
 * and everything the tab says about the difference between the two.
 *
 * ADR-0013: "the view can now be stale with respect to the controls, and that
 * is the whole risk of this decision". So what is held here is the wording and
 * the arithmetic of that difference — which columns are staged, what is
 * waiting, whose the key is — because that is what a user reads at rest.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Column, Described, Files, Profile } from "./messages.ts";
import {
  DELIMITERS,
  ENCODINGS,
  NO_HEADER_ROW,
  PROFILE_VERSION,
  alone,
  changes,
  changesSaid,
  exchangedSides,
  fileRow,
  headerNumber,
  headerRowSetting,
  headerRowTag,
  missingSheet,
  proposedKey,
  remembered,
  rememberedProfile,
  rememberedRecord,
  roleOf,
  rowNumbered,
  rowPlace,
  snapshotFile,
  toldFiles,
  sourceChanges,
  staged,
  withHeaderRow,
  withRole,
  withSource,
} from "./profile.ts";

/** What the strip says first when the last key is staged away. */
const LOST_KEY = "No key column: rows will pair by their content and order, not by a key.";

const APPLIED: Profile = {
  key: ["id"],
  ignored: [],
  rules: {
    whitespace: true,
    blank_kinds: true,
    date_format: true,
    case_only: false,
  },
  epsilon: 0,
  spine: "left",
  origin: "proposed",
  left: { sheet: null, delimiter: null, encoding: null, header_row: 0 },
  right: { sheet: null, delimiter: null, encoding: null, header_row: 0 },
};

/** A csv read as detection found it: comma-separated UTF-8. */
const CSV: Described = {
  format: "csv",
  sheets: [],
  sheet: null,
  missing_sheet: null,
  delimiter: ",",
  detected_delimiter: ",",
  encoding: "utf-8",
  detected_encoding: "utf-8",
  header_row: 0,
  headed: true,
  unsplit: false,
};

/** A workbook of three sheets, read at its first. */
const BOOK: Described = {
  format: "xlsx",
  sheets: ["Q1", "Q2", "Q3"],
  sheet: "Q1",
  missing_sheet: null,
  delimiter: null,
  detected_delimiter: null,
  encoding: null,
  detected_encoding: null,
  header_row: 0,
  headed: true,
  unsplit: false,
};

function column(key: string): Column {
  return {
    key,
    name: key,
    left_name: key,
    right_name: key,
    left_index: 0,
    right_index: 0,
    status: "unchanged",
    ignored: false,
    left_longest: [],
    right_longest: [],
    left_type: null,
    right_type: null,
    left_unreadable: null,
    right_unreadable: null,
  };
}

const COLUMNS = ["id", "name", "region", "amount"].map(column);

describe("a column's role", () => {
  test("is read off the two lists, and standard when it is in neither", () => {
    const profile = { ...APPLIED, ignored: ["amount"] };
    assert.equal(roleOf(profile, "id"), "key");
    assert.equal(roleOf(profile, "amount"), "ignored");
    assert.equal(roleOf(profile, "name"), "standard");
  });

  test("is one role at a time: making a key of an ignored column un-ignores it", () => {
    const next = withRole({ ...APPLIED, ignored: ["name"] }, "name", "key");
    assert.deepEqual(next.key, ["id", "name"]);
    assert.deepEqual(next.ignored, []);
  });

  test("goes back to standard by leaving both lists", () => {
    const next = withRole(APPLIED, "id", "standard");
    assert.deepEqual([next.key, next.ignored], [[], []]);
  });

  test("once touched, makes the profile the user's for good", () => {
    assert.equal(withRole(APPLIED, "name", "ignored").origin, "chosen");
  });

  test("leaves the profile it was given alone", () => {
    withRole(APPLIED, "name", "key");
    assert.deepEqual(APPLIED.key, ["id"]);
  });
});

/** The lines a list of changes reads as, without their hover. */
function lines(changed: { said: string }[]): string[] {
  return changed.map((line) => line.said);
}

describe("what is staged", () => {
  test("nothing, when the draft is the profile the grid was computed from", () => {
    assert.deepEqual(changes(APPLIED, APPLIED, COLUMNS), []);
  });

  test("a touched role that ends where it started is not a change", () => {
    const draft = withRole(withRole(APPLIED, "name", "key"), "name", "standard");
    assert.deepEqual(changes(APPLIED, draft, COLUMNS), []);
  });

  test("each role change is named, in the file's column order rather than the click order", () => {
    let draft = withRole(APPLIED, "amount", "ignored");
    draft = withRole(draft, "name", "key");
    assert.deepEqual(lines(changes(APPLIED, draft, COLUMNS)), [
      "name: compared → key",
      "amount: compared → ignored",
    ]);
  });

  test("losing the last key says what the rows will pair by instead, apart from the changes", () => {
    const draft = withRole(APPLIED, "id", "standard");
    const said = changesSaid(changes(APPLIED, draft, COLUMNS));
    assert.equal(said.consequence, LOST_KEY);
    assert.equal(said.said, "id: key → compared");
  });

  test("the consequence of losing the last key is not counted as a change", () => {
    const draft = withRole(APPLIED, "id", "standard");
    assert.equal(changesSaid(changes(APPLIED, draft, COLUMNS)).count, 1);
  });

  test("with no consequence, the count is one for each changed column and each source setting", () => {
    const draft = withRole(withRole(APPLIED, "name", "ignored"), "amount", "ignored");
    const said = changesSaid([...changes(APPLIED, draft, COLUMNS), alone("Left delimiter: , → ;")]);
    assert.equal(said.consequence, undefined);
    assert.equal(said.count, 3);
  });

  test("the hover says the consequence first, then each change on a line", () => {
    const draft = withRole(withRole(APPLIED, "name", "ignored"), "id", "ignored");
    const said = changesSaid([...changes(APPLIED, draft, COLUMNS), alone("Left delimiter: , → ;")]);
    assert.deepEqual(said.every, [
      LOST_KEY,
      "id: key → ignored",
      "name: compared → ignored",
      "Left delimiter: , → ;",
    ]);
    assert.equal(said.count, 3);
  });

  test("the text the user reads puts the consequence first and leaves it out of the changes", () => {
    const draft = withRole(withRole(APPLIED, "name", "ignored"), "id", "ignored");
    const said = changesSaid(changes(APPLIED, draft, COLUMNS));
    assert.ok(said.every.join("\n").startsWith(`${LOST_KEY}\nid: key → ignored`));
    assert.ok(!said.said.includes(LOST_KEY));
    assert.equal(
      `${said.consequence} ${said.said}`,
      `${LOST_KEY} id: key → ignored · name: compared → ignored`,
    );
  });

  test("adding a key back before the apply takes the consequence away", () => {
    const draft = withRole(withRole(APPLIED, "id", "standard"), "name", "key");
    const said = changesSaid(changes(APPLIED, draft, COLUMNS));
    assert.equal(said.consequence, undefined);
    assert.equal(said.every.length, 2);
  });

  test("a column with a blank name is said by its number, as the column lists say it", () => {
    const columns = [...COLUMNS, { ...column(""), key: "4" }];
    const draft = withRole(APPLIED, "4", "ignored");
    assert.deepEqual(lines(changes(APPLIED, draft, columns)), [
      "Column 5 (no name): compared → ignored",
    ]);
  });

  test("changes of one kind share a line, with the first name and a count, and the full list as its hover", () => {
    const columns = ["id", "a", "b", "c"].map(column);
    let draft = withRole(APPLIED, "a", "ignored");
    draft = withRole(draft, "c", "ignored");
    draft = withRole(draft, "b", "ignored");
    assert.deepEqual(changes(APPLIED, draft, columns), [
      {
        said: "a and 2 more: compared → ignored",
        every: ["a: compared → ignored", "b: compared → ignored", "c: compared → ignored"],
      },
    ]);
  });

  test("changes of different kinds keep a line each, and one change of a kind shows alone", () => {
    const columns = ["id", "a", "b", "c"].map(column);
    let draft = withRole(APPLIED, "a", "ignored");
    draft = withRole(draft, "b", "key");
    draft = withRole(draft, "c", "ignored");
    draft = withRole(draft, "id", "standard");
    assert.deepEqual(changes(APPLIED, draft, columns), [
      { said: "id: key → compared", every: ["id: key → compared"] },
      {
        said: "a and 1 more: compared → ignored",
        every: ["a: compared → ignored", "c: compared → ignored"],
      },
      { said: "b: compared → key", every: ["b: compared → key"] },
    ]);
  });

  test("a column is staged when its role in the draft is not its role on screen", () => {
    const draft = withRole(APPLIED, "name", "key");
    assert.equal(staged(APPLIED, draft, "name"), true);
    assert.equal(staged(APPLIED, draft, "id"), false);
  });
});

describe("whose the key is", () => {
  test("a proposed key is marked as one on its column", () => {
    assert.equal(proposedKey(APPLIED, "id"), true);
    assert.equal(proposedKey(APPLIED, "name"), false);
  });

  test("a key the user chose is not", () => {
    const chosen: Profile = {
      ...APPLIED,
      key: ["id", "region"],
      origin: "chosen",
    };
    assert.equal(proposedKey(chosen, "id"), false);
  });
});

describe("what is written back for a pair", () => {
  test("carries the roles this layout could not place", () => {
    // Dropped from the comparison, and not from the user's decision: the file
    // that renamed the column can rename it back, and an apply the user pressed
    // about a rule must not take their key with it.
    const written = remembered({ ...APPLIED, key: ["id"] }, { key: ["price"], ignored: ["gone"] });
    assert.deepEqual(written.key, ["id", "price"]);
    assert.deepEqual(written.ignored, ["gone"]);
  });

  test("is what was applied when the layout placed everything", () => {
    assert.deepEqual(remembered(APPLIED, { key: [], ignored: [] }), APPLIED);
  });

  test("keeps the rest of the profile as it was applied", () => {
    const written = remembered({ ...APPLIED, epsilon: 0.5 }, { key: ["price"], ignored: [] });
    assert.equal(written.epsilon, 0.5);
    assert.equal(written.origin, APPLIED.origin);
  });
});

describe("a remembered profile", () => {
  test("comes back as it was written", () => {
    assert.deepEqual(rememberedProfile(rememberedRecord(APPLIED)), APPLIED);
  });

  test("is nothing when nothing was written, or what was written is not a profile", () => {
    assert.equal(rememberedProfile(undefined), undefined);
    assert.equal(
      rememberedProfile(rememberedRecord({ ...APPLIED, key: "id" } as never)),
      undefined,
    );
    assert.equal(
      rememberedProfile(rememberedRecord({ ...APPLIED, origin: "guessed" } as never)),
      undefined,
    );
    assert.equal(rememberedProfile(rememberedRecord({ ...APPLIED, epsilon: -1 })), undefined);
  });

  test("keeps an epsilon the user applied, zero or not", () => {
    assert.equal(rememberedProfile(rememberedRecord({ ...APPLIED, epsilon: 0 }))?.epsilon, 0);
    assert.equal(rememberedProfile(rememberedRecord({ ...APPLIED, epsilon: 0.5 }))?.epsilon, 0.5);
  });

  test("drops the epsilon of a record written before the store was versioned", () => {
    // Version 1 wrote a zero because zero was the default of its day, not
    // because anybody asked for exact equality. The roles are somebody's
    // decision and survive; the epsilon goes, and the engine defaults it.
    const written = { ...APPLIED, epsilon: 0, key: ["id"], ignored: ["note"] };

    const read = rememberedProfile(written);

    assert.deepEqual(read?.key, ["id"]);
    assert.deepEqual(read?.ignored, ["note"]);
    assert.equal("epsilon" in (read ?? {}), false);
  });

  test("keeps the epsilon of a record written before profiles were kept per sheet", () => {
    // Version 3 changed where a profile is kept, not what it means.
    assert.equal(
      rememberedProfile({ version: 2, profile: { ...APPLIED, epsilon: 0 } })?.epsilon,
      0,
    );
  });

  test("is nothing when a versioned record holds no profile", () => {
    assert.equal(rememberedProfile({ version: 2 }), undefined);
    assert.equal(rememberedProfile({ version: 2, profile: null }), undefined);
  });
});

describe("how each file is read", () => {
  const files: Files = { left: BOOK, right: CSV };

  test("nothing is staged while both sides read as they did", () => {
    assert.deepEqual(sourceChanges(APPLIED, APPLIED, files, 1), []);
  });

  test("a delimiter and an encoding are named in words, and detection says so", () => {
    const draft = {
      ...APPLIED,
      right: { ...APPLIED.right, delimiter: ";", encoding: "windows-1252" },
    };
    assert.deepEqual(sourceChanges(APPLIED, draft, files, 1), [
      "Right delimiter: comma (detected) → semicolon",
      "Right encoding: UTF-8 (detected) → Windows-1252",
    ]);
  });

  test("a delimiter chosen through Other… is said as itself, and a space as a word", () => {
    const said = (delimiter: string) =>
      sourceChanges(APPLIED, withSource(APPLIED, "right", "delimiter", delimiter), files, 1);
    assert.deepEqual(said("^"), ["Right delimiter: comma (detected) → ^"]);
    assert.deepEqual(said(" "), ["Right delimiter: comma (detected) → space"]);
  });

  test("an encoding chosen through Other… is said as itself, and an offered one by name", () => {
    const said = (encoding: string) =>
      sourceChanges(APPLIED, withSource(APPLIED, "right", "encoding", encoding), files, 1);
    assert.deepEqual(said("cp437"), ["Right encoding: UTF-8 (detected) → cp437"]);
    assert.deepEqual(said("shift-jis"), ["Right encoding: UTF-8 (detected) → Shift-JIS"]);
  });

  test("one side's setting is chosen, and the other side and the roles are left as they are", () => {
    const draft = withSource(APPLIED, "right", "delimiter", ";");
    assert.deepEqual(draft.right, { sheet: null, delimiter: ";", encoding: null, header_row: 0 });
    assert.deepEqual(draft.left, APPLIED.left);
    assert.deepEqual(draft.key, APPLIED.key);
    assert.equal(draft.origin, "proposed", "a new reading leaves a proposed key the engine's");
  });

  test("a setting put back to detection is left to it", () => {
    const chosen = withSource(APPLIED, "left", "encoding", "windows-1252");
    assert.deepEqual(withSource(chosen, "left", "encoding", null), APPLIED);
  });

  test("every delimiter and encoding the engine reads is offered, in words", () => {
    assert.deepEqual(
      DELIMITERS.map((offered) => offered.value),
      [",", ";", "\t", "|"],
    );
    assert.deepEqual(
      ENCODINGS.map((offered) => offered.value),
      [
        "utf-8",
        "windows-1252",
        "windows-1250",
        "latin-1",
        "iso-8859-2",
        "utf-16",
        "shift-jis",
        "gb18030",
        "mac-roman",
      ],
    );
  });
});

describe("an exchange", () => {
  test("each side's source goes to the other side, and the roles stay", () => {
    const draft = withRole(
      withHeaderRow(withSource(APPLIED, "left", "delimiter", ";"), "right", 2),
      "region",
      "ignored",
    );
    const exchanged = exchangedSides(draft);
    assert.deepEqual(exchanged.left, draft.right);
    assert.deepEqual(exchanged.right, draft.left);
    assert.deepEqual(exchanged.ignored, ["region"]);
    assert.deepEqual(exchanged.key, draft.key);
    assert.equal(exchanged.origin, draft.origin);
  });

  test("two exchanges give back the same profile, spelt the same", () => {
    const draft = withSource(APPLIED, "right", "encoding", "windows-1252");
    assert.equal(JSON.stringify(exchangedSides(exchangedSides(draft))), JSON.stringify(draft));
  });
});

describe("the header row", () => {
  const files: Files = { left: BOOK, right: CSV };

  test("is staged on one side, named by the numbers the grid gives the rows", () => {
    const draft = withHeaderRow(APPLIED, "left", 3);
    assert.equal(draft.left.header_row, 3);
    assert.deepEqual(draft.right, APPLIED.right);
    assert.equal(draft.origin, "proposed", "a new reading leaves a proposed key the engine's");
    assert.deepEqual(sourceChanges(APPLIED, draft, files, 1), ["Left header row: 1 → 4"]);
    assert.deepEqual(sourceChanges(APPLIED, draft, files, 0), ["Left header row: 0 → 3"]);
    assert.deepEqual(sourceChanges(APPLIED, draft, files, -1), ["Left header row: -1 → 2"]);
  });

  test("set back to the first row is the undo", () => {
    assert.deepEqual(withHeaderRow(withHeaderRow(APPLIED, "right", 3), "right", 0), APPLIED);
  });

  test("is offered for every file the engine says has one, a parquet too, and for no other", () => {
    const parquet: Described = { ...CSV, format: "parquet", delimiter: null, encoding: null };
    assert.ok(headerRowSetting(CSV, APPLIED.right, 1));
    assert.ok(headerRowSetting(BOOK, APPLIED.left, 1));
    assert.ok(headerRowSetting(parquet, APPLIED.right, 1));
    assert.equal(headerRowSetting({ ...parquet, headed: false }, APPLIED.right, 1), undefined);
  });

  test("is not offered for a snapshot, though it is a parquet read from a path", () => {
    const parquet: Described = { ...CSV, format: "parquet", delimiter: null, encoding: null };
    assert.equal(headerRowSetting(snapshotFile(parquet), APPLIED.right, 1), undefined);
    assert.deepEqual(snapshotFile(parquet), { ...parquet, headed: false });
  });

  test("is not offered on the snapshot side of a snapshot and a file, and is on the file side", () => {
    const parquet: Described = { ...CSV, format: "parquet", delimiter: null, encoding: null };
    const told = toldFiles(
      { snapshots: { left: true, right: false } },
      { left: parquet, right: CSV },
    );
    assert.equal(headerRowSetting(told.left, APPLIED.left, 1), undefined);
    assert.ok(headerRowSetting(told.right, APPLIED.right, 1));
  });

  test("says the row the source asks for by its number, and that it is staged where it differs from the one applied", () => {
    const asked = { ...APPLIED.right, header_row: 3 };
    const setting = headerRowSetting(CSV, asked, 1, APPLIED.right);
    assert.equal(setting?.row, 4);
    assert.equal(setting?.first, 1);
    assert.equal(setting?.staged, true);
    assert.equal(headerRowSetting(CSV, asked, 0, APPLIED.right)?.row, 3);
    assert.equal(headerRowSetting(CSV, asked, -1, APPLIED.right)?.first, -1);
    assert.equal(headerRowSetting(CSV, APPLIED.right, 1)?.staged, false);
  });

  test("from a selected row is that row's place in the file, counted from 0", () => {
    // Data row 0 is the row under the header row the file was read from.
    assert.equal(headerRowSetting(CSV, APPLIED.right, 1, APPLIED.right, 0)?.selected, 1);
    assert.equal(headerRowSetting(CSV, APPLIED.right, 1, APPLIED.right, 1)?.selected, 2);
    const read = { ...CSV, header_row: 3 };
    assert.equal(
      headerRowSetting(read, { ...APPLIED.right, header_row: 3 }, 1, undefined, 4)?.selected,
      8,
    );
    assert.equal(headerRowSetting(CSV, APPLIED.right, 1)?.selected, undefined);
  });

  test("from a selected row of a typed file is that row's place, and the row under it is numbered one more", () => {
    // A parquet's stored names are row 1, so its first data row is numbered 2.
    const parquet: Described = { ...CSV, format: "parquet", delimiter: null, encoding: null };
    const setting = headerRowSetting(parquet, APPLIED.right, 1, APPLIED.right, 0);
    assert.equal(setting?.selected, 1);
    assert.equal(setting?.note, "Read the column names from row 2, the row selected");
    // Read from header row 2, its first data row is numbered 3.
    assert.equal(rowNumbered(fileRow(1, 0), 1), 3);
  });

  test("says of None on a typed file that its columns that are not text are read as text", () => {
    const parquet: Described = { ...CSV, format: "parquet", delimiter: null, encoding: null };
    assert.equal(
      headerRowSetting(parquet, APPLIED.right, 1)?.noneNote,
      "No header row: read every row as data, name the columns column 1, column 2 and on, " +
        "and read the columns that are not text as text, so the stored names fit in row 1",
    );
    assert.equal(
      headerRowSetting(CSV, APPLIED.right, 1)?.noneNote,
      "No header row: read every row as data, and name the columns column 1, column 2 and on",
    );
  });

  test("says what Use selected row does by the number the grid draws beside the row, or why it is off", () => {
    assert.equal(
      headerRowSetting(CSV, APPLIED.right, 1, APPLIED.right, 1)?.note,
      "Read the column names from row 3, the row selected",
    );
    assert.equal(
      headerRowSetting(CSV, APPLIED.right, -1, APPLIED.right, 1)?.note,
      "Read the column names from row 1, the row selected",
    );
    assert.equal(
      headerRowSetting(CSV, APPLIED.right, 1)?.note,
      "Select one row of this file to read its column names from it",
    );
  });

  test("tags Read as only while a side was read from a row other than its first, by the row's number", () => {
    assert.equal(headerRowTag([CSV], 1), undefined);
    assert.equal(headerRowTag([CSV, BOOK], 1), undefined);
    assert.deepEqual(headerRowTag([{ ...CSV, header_row: 3 }], 1), {
      tag: "H4",
      title: "Header row 4: the rows above it are not read",
    });
    assert.deepEqual(headerRowTag([{ ...BOOK, header_row: 3 }, CSV], 1, ["Left", "Right"]), {
      tag: "H4 · H1",
      title: "Left file: header row 4 · Right file: header row 1",
    });
    assert.deepEqual(headerRowTag([{ ...BOOK, header_row: 3 }, CSV], 0, ["Left", "Right"]), {
      tag: "H3 · H0",
      title: "Left file: header row 3 · Right file: header row 0",
    });
  });

  test("none is staged, and the field holds no number", () => {
    const draft = withHeaderRow(APPLIED, "left", NO_HEADER_ROW);
    assert.equal(draft.left.header_row, "none");
    const setting = headerRowSetting(BOOK, draft.left, 1, APPLIED.left);
    assert.equal(setting?.none, true);
    assert.equal(setting?.row, undefined);
    assert.equal(setting?.staged, true);
    assert.equal(headerRowSetting(BOOK, APPLIED.left, 1)?.none, false);
    assert.deepEqual(sourceChanges(APPLIED, draft, files, 1), ["Left header row: 1 → none"]);
    assert.deepEqual(sourceChanges(draft, APPLIED, files, 0), ["Left header row: none → 0"]);
  });

  test("Use selected row stays on under none, and sets the row selected by its place", () => {
    // Under none the first data row is the file's first row, at place 0.
    const read = { ...CSV, header_row: NO_HEADER_ROW };
    const bare = { ...APPLIED.right, header_row: NO_HEADER_ROW };
    const setting = headerRowSetting(read, bare, 1, bare, 0);
    assert.equal(setting?.selected, 0);
    assert.equal(setting?.note, "Read the column names from row 1, the row selected");
    assert.equal(
      headerRowSetting(read, bare, 0, bare, 2)?.note,
      "Read the column names from row 2, the row selected",
    );
  });

  test("under none, a data row's place is its index, so the first row has the first number", () => {
    for (const first of [-1, 0, 1] as const) {
      assert.equal(rowNumbered(fileRow(NO_HEADER_ROW, 0), first), first);
      assert.equal(rowNumbered(fileRow(NO_HEADER_ROW, 4), first), 4 + first);
    }
  });

  test("tags Read as H– under none, alone and one per pane", () => {
    const bare = { ...CSV, header_row: NO_HEADER_ROW };
    assert.deepEqual(headerRowTag([bare], 1), { tag: "H–", title: "No header row" });
    assert.deepEqual(headerRowTag([bare, CSV], 1, ["Left", "Right"]), {
      tag: "H– · H1",
      title: "Left file: no header row · Right file: header row 1",
    });
  });

  test("over the row numbers is nothing under none", () => {
    for (const first of [-1, 0, 1] as const) {
      assert.deepEqual(headerNumber(NO_HEADER_ROW, first), { number: "", title: "No header row" });
    }
  });

  test("is numbered over the row numbers, and says it is the header row", () => {
    assert.deepEqual(headerNumber(0, 1), { number: "1", title: "Header row 1" });
    assert.deepEqual(headerNumber(0, -1), { number: "-1", title: "Header row -1" });
    assert.deepEqual(headerNumber(1_233, 1), {
      number: "1,234",
      title: "Header row 1,234: the rows above it are not read",
    });
  });

  test("a row's number is its place in its file and the number of the first row", () => {
    assert.equal(rowNumbered(0, 1), 1, "as Excel counts, the default");
    assert.equal(rowNumbered(0, 0), 0);
    assert.equal(rowNumbered(0, -1), -1, "so the data rows under it count from 0");
    assert.equal(rowNumbered(8, 1), 9);
  });

  test("a number typed is the place of the row the grid numbers so", () => {
    for (const first of [-1, 0, 1] as const) {
      assert.equal(rowPlace(rowNumbered(5, first), first), 5);
    }
    assert.equal(rowPlace(1, 1), 0);
  });
});

describe("a remembered sheet that has gone", () => {
  test("is said on its side, with the sheet compared instead", () => {
    assert.equal(
      missingSheet({ ...BOOK, missing_sheet: "Summary" }),
      "No sheet called Summary, so Q1 is compared",
    );
    assert.equal(missingSheet(BOOK), undefined);
    assert.equal(missingSheet(CSV), undefined);
  });
});

describe("a remembered source", () => {
  test("comes back as it was written", () => {
    const kept = rememberedProfile(
      rememberedRecord({ ...APPLIED, right: { ...APPLIED.right, delimiter: ";" } }),
    );
    assert.equal(kept?.right?.delimiter, ";");
  });

  test("keeps a delimiter chosen through Other…", () => {
    for (const delimiter of ["^", " ", ":"]) {
      const kept = rememberedProfile(
        rememberedRecord({ ...APPLIED, right: { ...APPLIED.right, delimiter } }),
      );
      assert.equal(kept?.right?.delimiter, delimiter);
    }
  });

  test("keeps an encoding chosen through Other…", () => {
    for (const encoding of ["cp437", "koi8-r", "shift-jis"]) {
      const kept = rememberedProfile(
        rememberedRecord({ ...APPLIED, right: { ...APPLIED.right, encoding } }),
      );
      assert.equal(kept?.right?.encoding, encoding);
    }
  });

  test("is absent from a profile written before sources existed, which still reads", () => {
    const { left: _left, right: _right, ...older } = APPLIED;
    const kept = rememberedProfile(rememberedRecord(older as Profile));
    assert.ok(kept);
    assert.equal(kept.left, undefined);
  });

  test("that the engine would refuse is dropped, rather than failing the pair's open", () => {
    for (const left of [
      { sheet: null, delimiter: ";;", encoding: null, header_row: 0 },
      { sheet: null, delimiter: "§", encoding: null, header_row: 0 },
      { sheet: null, delimiter: '"', encoding: null, header_row: 0 },
      { sheet: null, delimiter: null, encoding: "", header_row: 0 },
    ]) {
      const kept = rememberedProfile({
        version: PROFILE_VERSION,
        profile: { ...APPLIED, left },
      });
      assert.ok(kept);
      assert.equal(kept.left, undefined);
    }
  });

  test("keeps its header row, and one written before header rows existed reads from row 0", () => {
    const kept = rememberedProfile(
      rememberedRecord({
        ...APPLIED,
        left: { ...APPLIED.left, header_row: 3 },
      }),
    );
    assert.equal(kept?.left?.header_row, 3);
    const { header_row: _row, ...older } = APPLIED.right;
    const before = rememberedProfile({
      version: PROFILE_VERSION,
      profile: { ...APPLIED, right: older },
    });
    assert.equal(before?.right?.header_row, 0);
    const unsaid = rememberedProfile({
      version: PROFILE_VERSION,
      profile: { ...APPLIED, right: { ...older, delimiter: ";", header_row: null } },
    });
    assert.deepEqual(unsaid?.right, { ...APPLIED.right, delimiter: ";", header_row: 0 });
  });

  test("keeps no header row, which is not read back as row 0", () => {
    const record = rememberedRecord({
      ...APPLIED,
      left: { ...APPLIED.left, header_row: NO_HEADER_ROW },
    });
    assert.equal(JSON.parse(JSON.stringify(record)).profile.left.header_row, "none");
    assert.equal(rememberedProfile(record)?.left?.header_row, NO_HEADER_ROW);
  });

  test("written while header rows counted from 1 is read one row up", () => {
    for (const [then, now] of [
      [1, 0],
      [3, 2],
    ]) {
      const kept = rememberedProfile({
        version: 3,
        profile: { ...APPLIED, left: { ...APPLIED.left, header_row: then } },
      });
      assert.equal(kept?.left?.header_row, now);
    }
  });

  test("with a header row that is not a row number from 0 is dropped", () => {
    for (const header_row of [-1, -2, 1.5, "3", "None"]) {
      const kept = rememberedProfile({
        version: PROFILE_VERSION,
        profile: { ...APPLIED, left: { ...APPLIED.left, header_row } },
      });
      assert.ok(kept);
      assert.equal(kept.left, undefined);
    }
  });

  test("that does not read is dropped, and the rest of the profile kept", () => {
    const kept = rememberedProfile({
      version: PROFILE_VERSION,
      profile: { ...APPLIED, left: { sheet: 3 } },
    });
    assert.ok(kept);
    assert.equal(kept.left, undefined);
    assert.deepEqual(kept.key, ["id"]);
  });
});
