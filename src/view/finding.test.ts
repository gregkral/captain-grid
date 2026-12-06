/**
 * Finding a column by name: which names a query names, what has to come back
 * into view before the column can be shown, and where the panes move to.
 *
 * The three answers are separate because they fail separately: a match list
 * that is right but in the wrong order sends the user to column 180's namesake,
 * a column found while hidden has to be unhidden before it has anywhere to be
 * scrolled to, and a target measured over the whole layout rather than the
 * scrolling run lands a column behind the [[pinned column]]s. A fourth: the
 * column arrived at is selected, as a click on its header would select it, so
 * it stays marked after the flash and goes the way a selected column goes.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  arriving,
  columnLabel,
  cycled,
  foundSaid,
  goSideways,
  matching,
  offEdge,
  stepped,
  unhiding,
} from "./finding.ts";
import type { Geometry } from "./geometry.ts";
import { NO_MARKS, NOTHING_IN_FORCE } from "./grid.ts";
import {
  NOTHING,
  PLAIN,
  clickCell,
  clickHeader,
  clickRow,
  pickedCell,
  pickedColumn,
  pickedRow,
  UNSORTED,
} from "./selecting.ts";

const named = (...names: string[]) => names.map((name) => ({ key: name, name }));
const keys = (found: ReadonlyArray<{ key: string }>) => found.map((column) => column.key);

describe("the columns a query names", () => {
  test("matches a substring anywhere in the name", () => {
    assert.deepEqual(keys(matching(named("order_id", "customer", "shipped"), "id")), ["order_id"]);
  });

  test("ignores case on both sides", () => {
    assert.deepEqual(keys(matching(named("CustomerID", "total"), "custid")), []);
    assert.deepEqual(keys(matching(named("CustomerID", "total"), "MERid")), ["CustomerID"]);
  });

  test("offers every column when nothing is typed", () => {
    assert.deepEqual(keys(matching(named("a", "b"), "")), ["a", "b"]);
  });

  test("a name, # and a number keeps that column of each shared name that holds the name", () => {
    const columns = [
      { key: "a", name: "category" },
      { key: "b", name: "text" },
      { key: "c", name: "category" },
      { key: "d", name: "subcategory" },
      { key: "e", name: "subcategory" },
    ];
    assert.deepEqual(keys(matching(columns, "cat#2")), ["c", "e"]);
    assert.deepEqual(keys(matching(columns, "category#1")), ["a", "d"]);
    assert.deepEqual(keys(matching(columns, "category #2")), ["c", "e"]);
    assert.deepEqual(keys(matching(columns, "cat#3")), []);
  });

  test("a name and # alone keeps all the columns that hold the name", () => {
    const columns = named("category", "text", "category", "cat_id");
    assert.deepEqual(
      keys(
        matching(
          columns.map((c, at) => ({ ...c, key: `${at}` })),
          "cat#",
        ),
      ),
      ["0", "2", "3"],
    );
  });

  test("a name that holds # and a number is still found by that text", () => {
    assert.deepEqual(keys(matching(named("category#2", "category"), "category#2")), ["category#2"]);
  });

  test("#n counts the slot's number, found by the right file's spelling too", () => {
    const columns = [
      { key: "a", name: "Category", left_name: "Category", right_name: "category" },
      { key: "b", name: "Category", left_name: "Category", right_name: "category" },
    ];
    assert.deepEqual(keys(matching(columns, "category#2")), ["b"]);
  });

  test("#n counts by the right file's spelling, as the filter's #n does", () => {
    // The left file says `category` and `Category`, the right file `category`
    // twice: the second slot is `[category#2]` by its right spelling.
    const columns = [
      { key: "a", name: "category", left_name: "category", right_name: "category" },
      { key: "b", name: "Category", left_name: "Category", right_name: "category" },
    ];
    assert.deepEqual(keys(matching(columns, "category#2")), ["b"]);
    assert.deepEqual(keys(matching(columns, "cat#1")), ["a"]);
  });

  test("a slot only the left file has is not counted by the right file's spelling", () => {
    const columns = [
      { key: "a", name: "category", left_name: "category", right_name: null },
      { key: "b", name: "Category", left_name: "Category", right_name: "category" },
      { key: "c", name: "CATEGORY", left_name: null, right_name: "category" },
    ];
    assert.deepEqual(keys(matching(columns, "category#2")), ["c"]);
  });

  test("the filter's own columns count by the right file's spelling too", () => {
    // As `compared` gives them: a right spelling only where it differs, and
    // `only` for a slot one file has.
    const columns = [
      { key: "a", name: "category", only: "left" as const },
      { key: "b", name: "Category", right_name: "category" },
      { key: "c", name: "CATEGORY", right_name: "category" },
    ];
    assert.deepEqual(keys(matching(columns, "category#2")), ["c"]);
  });

  test("offers every column when only whitespace is typed", () => {
    assert.deepEqual(keys(matching(named("a", "b"), "  ")), ["a", "b"]);
  });

  test("puts a name that starts with the query before one that merely holds it", () => {
    const columns = named("customer_id", "id", "paid_id");
    assert.deepEqual(keys(matching(columns, "id")), ["id", "paid_id", "customer_id"]);
  });

  test("keeps the layout's own order where the match falls in the same place", () => {
    assert.deepEqual(keys(matching(named("id_b", "id_a"), "id")), ["id_b", "id_a"]);
  });

  test("finds a column by the right file's own spelling, which that pane draws", () => {
    const columns = [{ key: "cust_id", name: "cust_id", right_name: "Customer ID" }];
    assert.deepEqual(keys(matching(columns, "customer")), ["cust_id"]);
  });

  test("finds a column by the left file's own spelling", () => {
    const columns = [{ key: "cust_id", name: "Customer ID", left_name: "cust_id" }];
    assert.deepEqual(keys(matching(columns, "cust_")), ["cust_id"]);
  });

  test("offers a column once however many of its spellings match", () => {
    const columns = [{ key: "id", name: "id", left_name: "id", right_name: "id" }];
    assert.deepEqual(keys(matching(columns, "id")), ["id"]);
  });

  test("places a column by its nearest spelling, since it is one column", () => {
    const columns = [
      { key: "a", name: "order_id", right_name: "order_id" },
      { key: "b", name: "customer_id", right_name: "id" },
    ];
    assert.deepEqual(keys(matching(columns, "id")), ["b", "a"]);
  });

  test("passes over a column a file does not have, which has no second spelling", () => {
    const columns = [{ key: "notes", name: "notes", left_name: "notes", right_name: null }];
    assert.deepEqual(keys(matching(columns, "customer")), []);
  });
});

describe("what choosing a column asks to come back", () => {
  test("leaves a column that is already drawn alone", () => {
    assert.deepEqual(unhiding(["notes"], ["total"], "customer"), {
      hidden: ["notes"],
      quiet: false,
    });
  });

  test("drops a column hidden by hand from the hidden ones", () => {
    assert.deepEqual(unhiding(["notes", "total"], [], "notes"), {
      hidden: ["total"],
      quiet: false,
    });
  });

  test("asks for the quiet columns when the column is one of them", () => {
    assert.deepEqual(unhiding(["notes"], ["total"], "total"), {
      hidden: ["notes"],
      quiet: true,
    });
  });

  test("asks for both when a column is hidden by hand and quiet", () => {
    assert.deepEqual(unhiding(["total"], ["total"], "total"), {
      hidden: [],
      quiet: true,
    });
  });
});

describe("where the panes move to show the column", () => {
  const laid: Geometry = {
    widths: [100, 100, 100],
    lefts: [0, 100, 200],
    total: 300,
  };

  test("does not move for a pinned column, which is already at the edge", () => {
    assert.equal(goSideways(1, 2, 250, 150, laid), 250);
  });

  test("measures the target past the pinned run rather than over the whole layout", () => {
    // Drawn place 2 is the scrolling run's first column, whose left edge is 0.
    assert.equal(goSideways(2, 2, 250, 150, laid), 0);
  });

  test("brings a column off the right edge flush with it", () => {
    assert.equal(goSideways(2, 0, 0, 150, laid), 150);
  });

  test("leaves the panes where they are when the column is already whole on screen", () => {
    assert.equal(goSideways(1, 0, 100, 150, laid), 100);
  });

  test("shows a column wider than the pane at its own start", () => {
    const wide: Geometry = { widths: [400], lefts: [0], total: 400 };
    assert.equal(goSideways(0, 0, 300, 150, wide), 0);
  });
});

describe("which edge of a pane a column off the screen is past", () => {
  const laid: Geometry = {
    widths: [100, 100, 100],
    lefts: [0, 100, 200],
    total: 300,
  };

  test("is the right edge for a column past the pane's right side", () => {
    assert.equal(offEdge(2, 0, 0, 150, laid), "right");
  });

  test("is the left edge for a column scrolled past the pane's left side", () => {
    assert.equal(offEdge(0, 0, 150, 150, laid), "left");
  });

  test("is no edge for a column that shows, even in part", () => {
    assert.equal(offEdge(1, 0, 0, 150, laid), null);
    assert.equal(offEdge(0, 0, 50, 150, laid), null);
  });

  test("is no edge for a pinned column, which never scrolls away", () => {
    assert.equal(offEdge(0, 1, 250, 150, laid), null);
  });

  test("measures past the pinned run", () => {
    // Drawn place 3 is the scrolling run's last column, from 200 to 300.
    assert.equal(offEdge(3, 1, 0, 150, laid), "right");
  });

  test("is no edge for a column that is not drawn, as a hidden one", () => {
    assert.equal(offEdge(-1, 0, 0, 150, laid), null);
  });
});

describe("what choosing a column leaves selected", () => {
  const layout = ["id", "customer", "total", "notes"];

  test("selects the column, as a click on its header does", () => {
    const selected = arriving(NOTHING, "total", layout);
    assert.deepEqual([...selected.columns], ["total"]);
  });

  test("starts over, dropping the rows and columns selected before", () => {
    const before = clickRow(
      clickHeader(NOTHING, "id", PLAIN, layout),
      { alignment: 4, sorted: 4 },
      { adding: true, extending: false },
      "",
    );
    const selected = arriving(before, "notes", layout);
    assert.equal(pickedColumn(selected, "id"), false);
    assert.equal(pickedRow(selected, { alignment: 4, sorted: 4 }, ""), false);
  });

  test("drops the cell selected, as a click on a header does", () => {
    const row = { alignment: 4, sorted: 4 };
    const selected = arriving(
      clickCell(NOTHING, row, "id", "left", PLAIN, layout, UNSORTED),
      "notes",
      layout,
    );
    assert.equal(pickedCell(selected, row, "id", "left", ""), false);
  });

  test("is where a Shift-click on another header draws its range from", () => {
    const selected = arriving(NOTHING, "customer", layout);
    const extended = clickHeader(selected, "notes", { adding: false, extending: true }, layout);
    assert.deepEqual([...extended.columns], ["customer", "total", "notes"]);
  });

  test("goes when a cell is clicked, as a selected column does", () => {
    const selected = arriving(NOTHING, "total", layout);
    const clicked = clickCell(
      selected,
      { alignment: 0, sorted: 0 },
      "id",
      "left",
      PLAIN,
      layout,
      UNSORTED,
    );
    assert.equal(pickedColumn(clicked, "total"), false);
  });
});

describe("the arrow keys over the list", () => {
  test("Down from the box goes to the first name", () => {
    assert.equal(stepped(-1, 3, 1), 0);
  });
  test("Down goes to the next name, and stays on the last", () => {
    assert.equal(stepped(0, 3, 1), 1);
    assert.equal(stepped(2, 3, 1), 2);
  });
  test("Up goes to the name before, and from the first back to the box", () => {
    assert.equal(stepped(2, 3, -1), 1);
    assert.equal(stepped(0, 3, -1), -1);
    assert.equal(stepped(-1, 3, -1), -1);
  });
  test("an empty list keeps the box", () => {
    assert.equal(stepped(-1, 0, 1), -1);
  });
});

describe("the arrow keys over a column menu", () => {
  test("Down goes to the next item, and from the last to the first", () => {
    assert.equal(cycled(0, 3, 1), 1);
    assert.equal(cycled(2, 3, 1), 0);
  });
  test("Up goes to the item before, and from the first to the last", () => {
    assert.equal(cycled(2, 3, -1), 1);
    assert.equal(cycled(0, 3, -1), 2);
  });
  test("with no item focused, Down goes to the first and Up to the last", () => {
    assert.equal(cycled(-1, 3, 1), 0);
    assert.equal(cycled(-1, 3, -1), 2);
  });
});

describe("a column the file gives no name", () => {
  test("a named column is listed by its name", () => {
    assert.deepEqual(columnLabel(["price"], 3), {
      text: "price",
      unnamed: false,
      number: null,
      said: "price",
    });
  });
  test("two spellings are listed side by side", () => {
    assert.deepEqual(columnLabel(["price", "PRICE"], 3), {
      text: "price / PRICE",
      unnamed: false,
      number: null,
      said: "price / PRICE",
    });
  });
  test("an unnamed column is listed by its place, counted from 1", () => {
    assert.deepEqual(columnLabel([""], 7), {
      text: "Column 8 (no name)",
      unnamed: true,
      number: null,
      said: "Column 8 (no name)",
    });
  });
  test("two unnamed columns are told apart", () => {
    assert.notEqual(columnLabel([""], 7).text, columnLabel([""], 8).text);
  });
  test("a name of spaces alone is no name", () => {
    assert.equal(columnLabel(["  "], 0).text, "Column 1 (no name)");
    assert.equal(columnLabel(["  "], 0).unnamed, true);
  });
  test("two blank spellings are one column with no name", () => {
    assert.equal(columnLabel(["", " "], 1).text, "Column 2 (no name)");
  });
});

describe("a column that shares its name", () => {
  test("is listed by its name and its number, which a screen reader hears", () => {
    assert.deepEqual(columnLabel(["category"], 4, { n: 2, of: 2 }), {
      text: "category",
      unnamed: false,
      number: "#2",
      said: "category number 2",
    });
  });
  test("with two spellings, the number comes after both", () => {
    const label = columnLabel(["Category", "category"], 0, { n: 1, of: 2 });
    assert.equal(label.text, "Category / category");
    assert.equal(label.number, "#1");
  });
  test("an unnamed column keeps its place and gets no number", () => {
    const label = columnLabel([""], 2, { n: 1, of: 2 });
    assert.equal(label.text, "Column 3 (no name)");
    assert.equal(label.number, null);
    assert.equal(label.said, "Column 3 (no name)");
  });
});

describe("what a Go to column line says in words", () => {
  test("a column with no change says its name and type", () => {
    assert.equal(
      foundSaid("price", { type: "float", marks: NO_MARKS, inForce: NOTHING_IN_FORCE }),
      "price, float column",
    );
  });

  test("a column the two files type differently says both types, left then right", () => {
    assert.equal(
      foundSaid("amount", {
        type: { left: "integer", right: "text" },
        marks: NO_MARKS,
        inForce: NOTHING_IN_FORCE,
      }),
      "amount, integer on the left, text on the right",
    );
  });

  test("a changed column says its counts as its header's tooltips do", () => {
    const marks = {
      ...NO_MARKS,
      counts: [
        { count: 6161, kind: "changed" as const },
        { count: 1, kind: "minor" as const },
      ],
    };
    assert.equal(
      foundSaid("price", { type: "float", marks, inForce: NOTHING_IN_FORCE }),
      "price, float column. 6,161 rows differ in this column. 1 row differs unimportantly in this column",
    );
  });

  test("a column only one file has says which, after its counts and why it was not compared", () => {
    const marks = {
      counts: [{ count: 3, kind: "changed" as const }],
      sided: "added" as const,
      notCompared: "Not compared: in the right file, bytes in a nested column",
    };
    assert.equal(
      foundSaid("greg2", { type: null, marks, inForce: NOTHING_IN_FORCE }),
      "greg2. 3 rows differ in this column. Not compared: in the right file, bytes in a nested column. Only the right file has this column",
    );
  });

  test("a pinned and sorted column says so after its change marks, pin first", () => {
    const marks = { ...NO_MARKS, counts: [{ count: 2, kind: "changed" as const }] };
    const sort = { direction: "ascending" as const, priority: undefined, of: 1 };
    assert.equal(
      foundSaid("price", {
        type: "float",
        marks,
        inForce: { ...NOTHING_IN_FORCE, pinned: true, sort },
      }),
      "price, float column. 2 rows differ in this column. Pinned. Sorted ascending",
    );
  });

  test("a column sorted with others says its place in the sort, as its header does", () => {
    const sort = { direction: "descending" as const, priority: 2, of: 3 };
    assert.equal(
      foundSaid("price", {
        type: "float",
        marks: NO_MARKS,
        inForce: { ...NOTHING_IN_FORCE, sort },
      }),
      "price, float column. Sorted descending, 2 of 3",
    );
  });

  test("a key column says it is the key after its change marks, before its pin and sort", () => {
    const marks = { ...NO_MARKS, counts: [{ count: 2, kind: "changed" as const }] };
    const sort = { direction: "ascending" as const, priority: undefined, of: 1 };
    const inForce = { role: "key" as const, proposed: false, pinned: true, sort };
    assert.equal(
      foundSaid("id", { type: "integer", marks, inForce }),
      "id, integer column. 2 rows differ in this column. Key. Pinned. Sorted ascending",
    );
  });

  test("a key the engine proposed is said as proposed", () => {
    const inForce = { ...NOTHING_IN_FORCE, role: "key" as const, proposed: true };
    assert.equal(
      foundSaid("id", { type: "integer", marks: NO_MARKS, inForce }),
      "id, integer column. Proposed key",
    );
  });

  test("an ignored column says it is ignored", () => {
    const inForce = { ...NOTHING_IN_FORCE, role: "ignored" as const };
    assert.equal(
      foundSaid("note", { type: "text", marks: NO_MARKS, inForce }),
      "note, text column. Ignored",
    );
  });
});
