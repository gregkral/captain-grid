/**
 * The fixture catalogue: every alignment case the corpus asks about, defined
 * once as a base table plus the edits that make the right-hand file. Each one
 * names the question it exists to answer, so a recorded answer that changes
 * points at a decision rather than a mystery.
 *
 * `export.mjs` writes each fixture's two tables to `tables/`, and
 * `make corpus-record` records the engine's answer for each one in
 * `snapshots/`, where a person reviews it (ADR-0003).
 *
 * A `note` says why the recorded answer is the right one where that is not
 * obvious from the question: one text for every session, or one per session.
 * It is for the reader; no test reads it.
 */

const ORDERS = {
  columns: ["order_id", "customer", "qty", "price", "ship_date", "status"],
  rows: [
    ["A-1001", "Acme Metals",     3,  19.99, "2026-08-03", "shipped"],
    ["A-1002", "Borel Ltd",       1,   5.00, "2026-08-03", "shipped"],
    ["A-1003", "Corvid Foods",    7,  12.50, "2026-08-04", "shipped"],
    ["A-1004", "Dunmore Bros",    2,  45.00, "2026-08-04", "pending"],
    ["A-1005", "Eastly Group",    5,   8.75, "2026-08-05", "shipped"],
    ["A-1006", "Fenwick Supply", 12,   3.20, "2026-08-05", "shipped"],
    ["A-1007", "Glenn & Sons",    1,  99.00, "2026-08-06", "cancelled"],
    ["A-1008", "Harrow Textiles", 4,  27.40, "2026-08-06", "shipped"],
    ["A-1009", "Iver Chemical",   9,  15.05, "2026-08-07", "pending"],
    ["A-1010", "Jessop Freight",  2,  61.00, "2026-08-07", "shipped"],
  ],
};

/** Why a lenient session's row reads unchanged; several fixtures ask it. */
const LENIENT_NOTE =
  "A row whose only difference is in an unimportant column reads unchanged and carries the "
  + "small marker in the gutter. The pairing and the cells are the same as when the column "
  + "counts; only the row's status changes.";

/** Why a keyed session's rows follow the left file; several fixtures ask it. */
const SPINE_NOTE =
  "The left file's own row order is the spine (ADR-0007), so an orphan or an oddly-keyed "
  + "row stays where the left file puts it. Nothing is sorted by its key.";

const at = (rows, id) => rows.find((r) => r[0] === id);
const drop = (rows, id) => rows.splice(rows.findIndex((r) => r[0] === id), 1)[0];

export const FIXTURES = [
  {
    id: "kitchen-sink",
    title: "One of every diff type at once",
    question: "Does the whole catalogue of diff types survive being in the same file together?",
    base: ORDERS,
    right(rows) {
      at(rows, "A-1003")[3] = 13.75;              // changed number
      at(rows, "A-1004")[5] = "shipped";          // changed string
      at(rows, "A-1002")[1] = "Borel Limited";    // near-miss row
      at(rows, "A-1009")[2] = 10;                 // changed integer
      at(rows, "A-1006")[3] = 3.2000001;          // epsilon bait
      at(rows, "A-1010")[3] = null;               // blanked cell
      rows.splice(2, 0, ["A-1099", "New Vendor Co", 4, 30.0, "2026-08-04", "pending"]);
      drop(rows, "A-1007");                       // removed row
      rows.push(drop(rows, "A-1001"));            // moved row, data untouched
      return { rows, extraColumn: ["channel", (i) => ["web", "edi", "phone"][i % 3]] };
    },
  },
  {
    id: "insert-and-edit",
    title: "An insert and an edit in one block",
    question: "Inside a block, do edited rows pair by position or by best match?",
    base: ORDERS,
    right(rows) {
      rows.splice(2, 0, ["A-1099", "New Vendor Co", 4, 30.0, "2026-08-04", "pending"]);
      at(rows, "A-1003")[3] = 13.75;
      return { rows };
    },
  },
  {
    id: "kitchen-sink-no-new-column",
    title: "The kitchen sink, minus the added column",
    question: "Does a one-sided column change the row ALIGNMENT, or only the verdicts? Same edits, no channel column.",
    note: {
      "lenient_no_key": LENIENT_NOTE,
      "lenient": LENIENT_NOTE,
    },
    base: ORDERS,
    right(rows) {
      at(rows, "A-1003")[3] = 13.75;
      at(rows, "A-1004")[5] = "shipped";
      at(rows, "A-1002")[1] = "Borel Limited";
      at(rows, "A-1009")[2] = 10;
      at(rows, "A-1006")[3] = 3.2000001;
      at(rows, "A-1010")[3] = null;
      rows.splice(2, 0, ["A-1099", "New Vendor Co", 4, 30.0, "2026-08-04", "pending"]);
      drop(rows, "A-1007");
      rows.push(drop(rows, "A-1001"));
      return { rows };
    },
  },
  {
    id: "block-edit-then-insert",
    title: "In a 1-vs-2 block, the edited row comes first",
    question: "Which right row does the lone left row pair with - the first, or the one it resembles?",
    base: ORDERS,
    right(rows) {
      at(rows, "A-1003")[3] = 13.75;
      rows.splice(3, 0, ["A-1099", "New Vendor Co", 4, 30.0, "2026-08-04", "pending"]);
      return { rows };
    },
  },
  {
    id: "block-two-left-one-right",
    title: "Two left rows, one right row",
    question: "A deleted row and an edited row in one block - which of the two does the survivor pair with?",
    base: ORDERS,
    right(rows) {
      drop(rows, "A-1003");
      at(rows, "A-1004")[1] = "Dunmore Brothers";
      return { rows };
    },
  },
  {
    id: "reorder-only",
    title: "Reordered, nothing changed",
    question: "With no key, does a pure move read as one moved row or as a delete plus an add?",
    base: ORDERS,
    right(rows) {
      rows.push(drop(rows, "A-1002"));
      return { rows };
    },
  },
  {
    id: "unrelated-swap",
    title: "A delete and an add in the same slot",
    question: "Where is the bar for 'these two rows are the same row, edited'? Is a wholly unrelated row paired?",
    base: ORDERS,
    right(rows) {
      const i = rows.findIndex((r) => r[0] === "A-1005");
      rows.splice(i, 1, ["Z-7000", "Unrelated Trading", 88, 1.05, "2026-08-05", "pending"]);
      return { rows };
    },
  },
  {
    id: "near-miss",
    title: "A row that shares most of its cells",
    question: "One cell edited in a row that no longer hashes the same - paired, or shattered?",
    note: {
      "lenient_no_key": LENIENT_NOTE,
      "lenient": LENIENT_NOTE,
    },
    base: ORDERS,
    right(rows) {
      at(rows, "A-1002")[1] = "Borel Limited";
      at(rows, "A-1008")[3] = null;
      return { rows };
    },
  },
  {
    id: "narrow-file",
    title: "The same near-miss, two columns wide",
    question: "Does the pairing bar move with the file's width, as a percentage would?",
    base: { columns: ["order_id", "customer"], rows: ORDERS.rows.map((r) => r.slice(0, 2)) },
    right(rows) {
      at(rows, "A-1002")[1] = "Borel Limited";
      rows.splice(2, 0, ["A-1099", "New Vendor Co"]);
      return { rows };
    },
  },
  {
    id: "column-order-swapped",
    title: "Same columns, different order",
    question: "Do columns align by name or by position? Our design says name.",
    base: ORDERS,
    right(rows) {
      at(rows, "A-1003")[3] = 13.75;
      // customer and qty trade places; every column name still exists on both sides.
      return { rows: rows.map((r) => [r[0], r[2], r[1], r[3], r[4], r[5]]),
               columns: ["order_id", "qty", "customer", "price", "ship_date", "status"] };
    },
  },
  {
    id: "column-renamed",
    title: "A column was renamed",
    question: "Add plus remove, or do the values that line up pair the columns? Decides whether a column remap must be manual.",
    base: ORDERS,
    right(rows) {
      return { rows, columns: ["order_id", "client_name", "qty", "price", "ship_date", "status"] };
    },
  },
  {
    id: "column-inserted-middle",
    title: "A new column in the middle, not at the end",
    question: "Aligned by position, every column after the insert shifts. Aligned by name, nothing after it changes.",
    base: ORDERS,
    right(rows) {
      return {
        rows: rows.map((r) => [r[0], r[1], "web", ...r.slice(2)]),
        columns: ["order_id", "customer", "channel", "qty", "price", "ship_date", "status"],
      };
    },
  },
  {
    id: "case-only",
    title: "Case differs, nothing else",
    question: "Is the text comparison case-sensitive by default? Our design says it is.",
    format: "csv",
    base: { columns: ["order_id", "customer"], rows: [["A-1001", "Acme Metals"], ["A-1002", "Borel Ltd"]] },
    right(rows) { rows[0][1] = "ACME METALS"; return { rows }; },
  },
  {
    id: "whitespace-only",
    title: "Padding differs, nothing else",
    question: "Is padding trimmed before comparing? Our design says no automatic trim.",
    format: "csv",
    base: { columns: ["order_id", "customer"], rows: [["A-1001", "Acme Metals"], ["A-1002", "Borel Ltd"]] },
    right(rows) { rows[0][1] = "  Acme Metals  "; return { rows }; },
  },
  {
    id: "blank-kinds",
    title: "Empty string against a missing value",
    question: "Are the different kinds of blank distinct? Our design says they are.",
    format: "csv",
    base: { columns: ["order_id", "customer", "note"], rows: [["A-1001", "Acme Metals", "ok"], ["A-1002", "Borel Ltd", ""]] },
    right(rows) { rows[0][2] = ""; return { rows }; },
  },
  {
    id: "value-formatting",
    title: "The same values, written differently",
    question: "Which of these are equal with no rule on - 007 vs 7, 5.00 vs 5, padded whitespace, case?",
    format: "csv",
    base: {
      columns: ["order_id", "customer", "qty", "price", "flag"],
      rows: [
        ["A-1001", "Acme Metals", "7",   "5.00",  "TRUE"],
        ["A-1002", "Borel Ltd",   "007", "12.50", "true"],
        ["A-1003", "Corvid Foods","10",  "0.30",  "TRUE"],
        ["A-1004", "Dunmore Bros","2",   "45",    "FALSE"],
      ],
    },
    right(rows) {
      rows[0][2] = "007";          // leading zeros against a plain integer
      rows[1][3] = "12.5";         // trailing zero dropped
      rows[2][1] = " Corvid Foods "; // padded with spaces
      rows[3][4] = "false";        // case only
      return { rows };
    },
  },
  {
    id: "moved-block",
    title: "Three consecutive rows moved together",
    question: "Does a moved run read as one block, or as three separate deletes and three adds?",
    base: ORDERS,
    right(rows) {
      const block = rows.splice(1, 3);
      rows.splice(6, 0, ...block);
      return { rows };
    },
  },
  {
    id: "no-survivors",
    title: "Every row edited",
    question: "With no identical row anywhere, the whole file is one block. Does the alignment still hold together?",
    base: ORDERS,
    right(rows) {
      rows.forEach((r) => { r[3] = Number((r[3] + 1).toFixed(2)); });
      return { rows };
    },
  },
  {
    id: "empty-right",
    title: "The right file has a header and nothing else",
    question: "Every row removed. An edge case that should be dull - confirm it is.",
    base: ORDERS,
    right() { return { rows: [] }; },
  },
  {
    id: "left-unsorted",
    title: "The left file is not in key order",
    question: "With a key set, does the LEFT file's own row order stay the spine, or are both sides sorted by key?",
    note: {
      "key=order_id":
        "The left file's own row order is the spine (ADR-0007): a diff that reorders the user's "
        + "file is harder to read than one that does not.",
      default:
        "A tie in the pairing rule. The file is compared against its own reverse, so only one row "
        + "can anchor and the two blocks around it have no similarity. More than one pairing scores "
        + "the same under 'fewest orphans, then highest total similarity, no crossing pairs', and "
        + "the recorded one is the engine's tie-break. Nothing a user can see depends on it.",
    },
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice().reverse() },
    right(rows) {
      at(rows, "A-1003")[3] = 13.75;
      return { rows: rows.slice().reverse() };
    },
  },
  {
    id: "duplicate-keys",
    title: "The key value repeats",
    question: "With order_id as the key, do the two A-1001 rows pair by order of occurrence?",
    base: {
      columns: ORDERS.columns,
      rows: [["A-1001", "Acme Metals", 9, 4.20, "2026-08-01", "shipped"], ...ORDERS.rows],
    },
    right(rows) {
      rows[0][3] = 4.25;
      return { rows };
    },
  },

  // --------------------------------------------------------------------------
  // Added after the value and column rulings of 2026-09-07 (ADR-0005, 0006,
  // 0007). Each of these attacks a boundary those decisions created rather than
  // a case we already know the answer to.
  // --------------------------------------------------------------------------

  {
    id: "numeric-keys",
    title: "The key column holds numbers written two ways",
    question: "ADR-0006 infers types per value, and the key join hashes those values. So does the join match key 007 to key 7? If not, inference stops at the key column.",
    base: {
      columns: ORDERS.columns,
      rows: [
        ["007",   "Acme Metals",     3,  19.99, "2026-08-03", "shipped"],
        ["0042",  "Borel Ltd",       1,   5.00, "2026-08-03", "shipped"],
        ["10",    "Corvid Foods",    7,  12.50, "2026-08-04", "shipped"],
        ["1e3",   "Dunmore Bros",    2,  45.00, "2026-08-04", "pending"],
        ["5.0",   "Eastly Group",    5,   8.75, "2026-08-05", "shipped"],
      ],
    },
    right(rows) {
      rows[0][0] = 7;      // 007 -> 7
      rows[1][0] = 42;     // 0042 -> 42
      rows[3][0] = 1000;   // 1e3 -> 1000
      rows[4][0] = 5;      // 5.0 -> 5
      rows[2][3] = 13.75;  // and one genuine edit on the row whose key never moved
      return { rows };
    },
  },
  {
    id: "key-padding-and-case",
    title: "The key column differs only by padding or case",
    question: "ADR-0006 trims but stays case-sensitive. Does the key join inherit both? Padding should still match and case should not - if either fails, the join needs its own comparison rules.",
    note: {
      "key=order_id": SPINE_NOTE,
    },
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice(0, 5) },
    right(rows) {
      rows[0][0] = "  A-1001  ";  // padded: should still be the same key
      rows[1][0] = "a-1002";      // lower case: should NOT be
      rows[3][3] = 46.00;         // an edit on an untouched key, as a control
      return { rows };
    },
  },
  {
    id: "blank-keys",
    title: "Some rows have no key value at all",
    question: "Real exports leave the key empty. Do two blank-keyed rows join to each other, join in order of occurrence like any repeated key, or fall out as orphans on both sides?",
    note: {
      "key=order_id+ship_date": SPINE_NOTE,
      "key=order_id": SPINE_NOTE,
    },
    base: {
      columns: ORDERS.columns,
      rows: [
        ["A-1001", "Acme Metals",     3,  19.99, "2026-08-03", "shipped"],
        ["",       "Borel Ltd",       1,   5.00, "2026-08-03", "shipped"],
        ["A-1003", "Corvid Foods",    7,  12.50, "2026-08-04", "shipped"],
        ["",       "Dunmore Bros",    2,  45.00, "2026-08-04", "pending"],
        ["A-1005", "Eastly Group",    5,   8.75, "2026-08-05", "shipped"],
      ],
    },
    right(rows) {
      rows[1][3] = 5.50;   // an edit on the first blank-keyed row
      rows[3][2] = 3;      // and on the second
      return { rows };
    },
  },
  {
    id: "crossing-move",
    title: "Two rows trade places, and one of them is edited",
    question: "ADR-0001 says pairs may not cross, because the left file's order is the spine. This is the smallest case where honouring that costs something: the crossing pairing is the one a human would draw.",
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice(0, 6) },
    right(rows) {
      const a = rows[2], b = rows[3];
      rows[2] = b; rows[3] = a;
      rows[3][3] = 13.75;  // the row that moved down also changed
      return { rows };
    },
  },
  {
    id: "move-and-edit",
    title: "One row both moved and changed",
    question: "moved-block moves rows that are otherwise untouched, so their content hash survives and the LCS finds them. Edit the row as well and that anchor is gone. Is it still the same row somewhere else, or a delete and an unrelated add?",
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice(0, 6) },
    right(rows) {
      const moved = drop(rows, "A-1002");
      moved[3] = 5.50;
      rows.push(moved);
      return { rows };
    },
  },
  {
    id: "trailing-blank-row",
    title: "The right file ends with an empty row",
    question: "Almost every hand-saved export has one. Is it a data row made entirely of blanks, or is it dropped before comparing?",
    note: "A row of blanks is data wherever it sits (ADR-0014), so it reads as an added row.",
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice(0, 5) },
    right(rows) {
      rows.push([null, null, null, null, null, null]);
      return { rows };
    },
  },
  {
    id: "duplicate-column-names",
    title: "Two columns share a name",
    question: "The report names a difference by its column, so two columns called amount collide in the output. Are they kept apart, and is the right one named as changed?",
    base: {
      columns: ["order_id", "customer", "amount", "amount", "status"],
      rows: [
        ["A-1001", "Acme Metals",   19.99, 23.99, "shipped"],
        ["A-1002", "Borel Ltd",      5.00,  6.00, "shipped"],
        ["A-1003", "Corvid Foods",  12.50, 15.00, "shipped"],
        ["A-1004", "Dunmore Bros",  45.00, 54.00, "pending"],
      ],
    },
    right(rows) {
      rows[1][2] = 5.50;   // the first amount
      rows[2][3] = 15.75;  // the second amount
      rows[3][2] = 46.00;  // and both on one row
      rows[3][3] = 55.20;
      return { rows };
    },
  },
  {
    id: "big-uneven-block",
    title: "Five rows on the left, three on the right, in one block",
    question: "Every block fixture so far is 1-vs-2 or 2-vs-1, where 'fewest orphans then highest similarity' has almost no room to choose. Five against three has ten order-preserving pairings, so this is the first fixture that can actually tell the rule apart from a lucky guess.",
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice(0, 9) },
    right(rows) {
      // Keep A-1001, A-1002 and the last two rows as anchors; replace the five
      // rows between them with three, two of which strongly resemble a
      // particular left row and one of which resembles nothing.
      const head = rows.slice(0, 2);
      const tail = rows.slice(7);
      const likeA1004 = ["A-1004", "Dunmore Bros",  2, 47.50, "2026-08-04", "pending"];
      const likeA1006 = ["A-1006", "Fenwick Supply", 15, 3.20, "2026-08-05", "shipped"];
      const stranger  = ["Z-7000", "Unrelated Trading", 88, 1.05, "2026-01-01", "cancelled"];
      return { rows: [...head, likeA1004, likeA1006, stranger, ...tail] };
    },
  },
  {
    id: "date-formats",
    title: "The same date, written two ways",
    question: "ADR-0006 infers numbers and booleans and stops there. With no rule on, are 2026-08-03 and 03/08/2026 one date or a difference?",
    format: "csv",
    base: {
      columns: ["order_id", "ship_date", "created_at"],
      rows: [
        ["A-1001", "2026-08-03", "2026-08-01 09:30"],
        ["A-1002", "2026-08-03", "2026-08-01 09:31"],
        ["A-1003", "2026-08-04", "2026-08-02 14:05"],
      ],
    },
    right(rows) {
      rows[0][1] = "03/08/2026";           // same day, different notation
      rows[1][1] = "2026-08-03T00:00:00";  // same day, ISO with a time of midnight
      rows[2][2] = "2026-08-02 14:05:00";  // same instant, seconds spelled out
      return { rows };
    },
  },
  {
    id: "accounting-numbers",
    title: "Numbers with separators, currency and brackets",
    question: "The boundaries of ADR-0006's numeric inference. A finance export writes 1,234.50 and (5.00) and $19.99. With no rule on, is a thousands separator a difference?",
    format: "csv",
    base: {
      columns: ["order_id", "net", "adjustment", "gross"],
      rows: [
        ["A-1001", "1,234.50", "(5.00)",  "$19.99"],
        ["A-1002", "2,000",    "(12.75)", "$5.00"],
        ["A-1003", "845.20",   "0.00",    "$12.50"],
      ],
    },
    right(rows) {
      rows[0][1] = "1234.5";   // separator dropped, same number
      rows[0][2] = "-5";       // brackets are how accountants write a negative
      rows[1][1] = "2000.00";  // separator dropped and trailing zeros added
      rows[2][3] = "12.50";    // currency symbol dropped
      return { rows };
    },
  },

  // --------------------------------------------------------------------------
  // Added 2026-09-07 (second pass), after the three-tier value model. These aim
  // at the two findings still open and at four rulings we made with no evidence
  // at all.
  // --------------------------------------------------------------------------
  {
    id: "quoted-padding",
    title: "Padded values, inside quotes, in a CSV",
    question: "whitespace-only puts its padding in an UNQUOTED csv field, where a csv reader can strip it before comparing. Quoted, no reader can. With no rule on, is padding inside quotes a difference?",
    format: "csv",
    quotePadded: true,
    base: {
      columns: ["order_id", "customer"],
      rows: [["A-1001", "Acme Metals"], ["A-1002", "Borel Ltd"]],
    },
    right(rows) {
      rows[0][1] = "  Acme Metals  ";
      return { rows };
    },
  },
  {
    id: "blank-row-middle",
    title: "A row of blanks in the middle of the file",
    question: "The other half of trailing-blank-row. Is a row of blanks between two data rows an added row, or dropped wherever it sits?",
    note: {
      "key=order_id": SPINE_NOTE,
    },
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice(0, 5) },
    right(rows) {
      rows.splice(2, 0, [null, null, null, null, null, null]);
      return { rows };
    },
  },
  {
    id: "trailing-blank-row-csv",
    title: "The right file ends with an empty row, in a CSV",
    question: "Same question as trailing-blank-row, in the format where the row is unambiguously in the file: a csv line of bare commas cannot be optimised away by a used range the way an xlsx row can.",
    format: "csv",
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice(0, 5) },
    right(rows) {
      rows.push([null, null, null, null, null, null]);
      return { rows };
    },
  },
  {
    id: "date-formats-xlsx",
    title: "The same date written two ways, in a workbook",
    question: "date-formats, in a workbook. Date equality ships as a rule the user can switch off rather than as a value identity, so with no rule on, are these the same?",
    base: {
      columns: ["order_id", "ship_date", "created_at"],
      rows: [
        ["A-1001", "2026-08-03", "2026-08-01 09:30"],
        ["A-1002", "2026-08-03", "2026-08-01 09:31"],
        ["A-1003", "2026-08-04", "2026-08-02 14:05"],
      ],
    },
    right(rows) {
      rows[0][1] = "2026-08-03T00:00:00";  // same instant, ISO with a time
      rows[1][1] = "03/08/2026";           // same instant, ambiguous locale
      rows[2][2] = "2026-08-02 14:05:00";  // same instant, seconds spelled out
      return { rows };
    },
  },
  {
    id: "unicode-normalisation",
    title: "The same accented name, composed two ways",
    question: "A macOS export writes Café decomposed and a Windows one writes Café composed. They are the same word and they render identically, so a difference here is one the user cannot see and cannot act on. Is the text normalised before comparing, or is it a difference with no rule on?",
    base: {
      columns: ["order_id", "customer"],
      rows: [["A-1001", "Café Noir"], ["A-1002", "Borel Ltd"]],
    },
    right(rows) {
      rows[0][1] = "Café Noir";
      return { rows };
    },
  },
  {
    id: "float-precision",
    title: "Numbers that differ below what anyone displays",
    question: "Two tools compute the same total and one of them lands on 19.990000000000002. The cells display identically. Is the stored double compared, or what it shows?",
    base: {
      columns: ["order_id", "total", "rate"],
      rows: [["A-1001", 19.99, 0.3], ["A-1002", 45.0, 0.3], ["A-1003", 12.5, 0.7]],
    },
    right(rows) {
      rows[0][1] = 19.990000000000002;   // 19.99 reached by a different float path
      rows[1][2] = 0.30000000000000004;  // the canonical 0.1 + 0.2
      rows[2][1] = 12.500000001;         // big enough to see if you look - a control
      return { rows };
    },
  },
  {
    id: "repeated-key-uneven",
    title: "A key repeats three times on the left and twice on the right",
    question: "duplicate-keys established that repeated keys pair by order of occurrence, but with equal counts on both sides there is only one way to do it. Three against two forces a choice: which of the three left rows is left over?",
    base: {
      columns: ORDERS.columns,
      rows: [
        ["A-1001", "Acme Metals", 9, 4.20, "2026-08-01", "shipped"],
        ["A-1001", "Acme Metals", 3, 19.99, "2026-08-03", "shipped"],
        ["A-1001", "Acme Metals", 5, 7.50, "2026-08-04", "pending"],
        ...ORDERS.rows.slice(1, 3),
      ],
    },
    right(rows) {
      rows.splice(1, 1);      // drop the middle of the three
      return { rows };
    },
  },
  {
    id: "key-with-inserted-column",
    title: "A column is inserted before the key column",
    question: "Someone adds a row-number column at the front, so order_id sits at index 0 on the left and index 1 on the right. Position alignment would pair left[0] with right[0], and the key column would hold different data on each side. Does the key follow the position or the name?",
    note: {
      "key=order_id": SPINE_NOTE,
    },
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice(0, 5) },
    right(rows) {
      return {
        columns: ["row_no", ...ORDERS.columns],
        rows: rows.map((r, i) => [i + 1, ...r]),
      };
    },
  },
  {
    id: "identical-files",
    title: "The two files are the same file",
    question: "The control nobody writes. Is every row listed as unchanged, or is nothing listed at all? The summary counts identical rows, so an empty table would read as five missing rows rather than five matching ones.",
    base: { columns: ORDERS.columns, rows: ORDERS.rows.slice(0, 5) },
    right(rows) { return { rows }; },
  },
  {
    id: "unimportant-and-pairing",
    title: "The only evidence about which rows pair sits in an unimportant column",
    question: "Does a column marked unimportant still count when the comparison decides WHICH rows to pair? Two left rows meet one right row in a block, and the right row resembles the second left row on customer and status - both marked unimportant in the `lenient_no_key` session - while matching neither on any column that counts. Paired with the second row, unimportance is a reporting rule and the column still carries evidence; paired with the first, the column is out of the pairing entirely, which is what ADR-0004 has us doing.",
    base: {
      columns: ORDERS.columns,
      rows: [
        ["A-1001", "Acme Metals", 3, 19.99, "2026-08-03", "shipped"],
        ["A-4001", "Zenith Works", 1, 10.00, "2026-08-06", "shipped"],
        ["A-4002", "Borel Ltd",    2, 20.00, "2026-08-07", "pending"],
        ["A-1002", "Corvid Foods", 7, 12.50, "2026-08-04", "shipped"],
      ],
    },
    right(rows) {
      // One row where the block was two. It matches neither left row on any
      // column that counts, and matches the SECOND on both that do not.
      rows.splice(1, 2, ["A-4003", "Borel Ltd", 9, 99.00, "2026-08-19", "pending"]);
      return { rows };
    },
  },
];

/** Left and right tables for one fixture, as plain {columns, rows}. */
export function build(fixture) {
  const left = {
    columns: fixture.base.columns.slice(),
    rows: fixture.base.rows.map((r) => r.slice()),
  };
  const result = fixture.right(fixture.base.rows.map((r) => r.slice())) || {};
  const right = { columns: result.columns ? result.columns.slice() : fixture.base.columns.slice(), rows: result.rows };
  if (result.extraColumn) {
    const [name, valueAt] = result.extraColumn;
    right.columns.push(name);
    right.rows.forEach((r, i) => r.push(valueAt(i)));
  }
  return { left, right };
}
