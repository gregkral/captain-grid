/**
 * The [[status switch]], away from the DOM: the state after a press on a tab,
 * the statuses that a state asks of the engine, when the switch stands aside,
 * and how its tabs, a difference arrow and a [[collapsed run]] are said.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Summary } from "./messages.ts";
import {
  OPENING,
  STATUS_ORDER,
  allCard,
  allLabel,
  allSays,
  aside,
  differencesCard,
  differencesLabel,
  differencesSays,
  fromStatuses,
  KINDS_HEADING,
  KINDS_LABEL,
  kindLines,
  kindTicked,
  kindSoloed,
  kindsOff,
  kindsCard,
  kindsFoot,
  runLabel,
  STEP_ARROWS,
  columnStepCard,
  rowsOnlyCard,
  statusesAsked,
  stopsAsked,
  stepCard,
  stepWord,
  tabPressed,
  arrowsUnderlineDifferences,
  viewShown,
  type Switched,
} from "./switches.ts";

const counted: Summary = {
  unchanged: 709949,
  changed: 1204,
  added: 3,
  removed: 0,
  rows: 711156,
  added_columns: 0,
  removed_columns: 0,
  unreadable_columns: 0,
  column_differences: {},
};

/** Two files with no difference: each row is unchanged. */
const same: Summary = { ...counted, changed: 0, added: 0, removed: 0, unchanged: 3, rows: 3 };

/** The switch on *Differences*, with the three kinds ticked. */
const differing: Switched = { ...OPENING, view: "differences" };

describe("the state a comparison opens with", () => {
  test("is All, with the three kinds ticked (ADR-0074)", () => {
    assert.deepEqual(OPENING, {
      view: "all",
      ticked: ["changed", "added", "removed"],
      solo: null,
    });
  });
});

describe("a press on a tab", () => {
  test("on Differences moves the view to Differences and keeps the kinds", () => {
    assert.deepEqual(tabPressed(OPENING, "differences", counted, null), differing);
  });

  test("on All moves the view to All and keeps the kinds", () => {
    const kept: Switched = { view: "differences", ticked: ["removed"], solo: null };
    assert.deepEqual(tabPressed(kept, "all", counted, null), {
      view: "all",
      ticked: ["removed"],
      solo: null,
    });
  });

  test("forgets what a solo goes back to", () => {
    const soloed: Switched = {
      view: "differences",
      ticked: ["added"],
      solo: { kind: "added", before: ["changed", "added", "removed"] },
    };
    assert.equal(tabPressed(soloed, "all", counted, null).solo, null);
  });

  test("does nothing while the switch stands aside", () => {
    assert.deepEqual(tabPressed(OPENING, "differences", counted, "filter"), OPENING);
    assert.deepEqual(tabPressed(differing, "all", counted, "count"), differing);
    assert.deepEqual(tabPressed(OPENING, "differences", counted, "page"), OPENING);
    assert.deepEqual(tabPressed(differing, "all", counted, "page"), differing);
  });

  test("on Differences does nothing where no row is a difference", () => {
    assert.deepEqual(tabPressed(OPENING, "differences", same, null), OPENING);
  });
});

/** Rows of each kind, for the kinds menu: 1,204,556 changed, 340,112 added, 10,935,643 removed. */
const many: Summary = {
  ...counted,
  changed: 1204556,
  added: 340112,
  removed: 10935643,
  unchanged: 899412877,
};

describe("a tick on a kind", () => {
  test("unticks a ticked kind and keeps the others", () => {
    const next = kindTicked(differing, "added", many, null);
    assert.deepEqual(next, { view: "differences", ticked: ["changed", "removed"], solo: null });
  });

  test("ticks an unticked kind, in the row order", () => {
    const one: Switched = { ...differing, ticked: ["removed"] };
    assert.deepEqual(kindTicked(one, "changed", many, null).ticked, ["changed", "removed"]);
  });

  test("while All is lit moves the view to Differences", () => {
    assert.equal(kindTicked(OPENING, "added", many, null).view, "differences");
  });

  test("forgets what a solo goes back to", () => {
    const soloed: Switched = {
      view: "differences",
      ticked: ["added"],
      solo: { kind: "added", before: ["changed", "added", "removed"] },
    };
    assert.equal(kindTicked(soloed, "changed", many, null).solo, null);
  });

  test("on the last ticked kind that has rows does nothing", () => {
    const one: Switched = { ...differing, ticked: ["removed"] };
    assert.equal(kindTicked(one, "removed", many, null), one);
    // Removed has no row in `counted`, so changed is the last kind that shows.
    const two: Switched = { ...differing, ticked: ["changed", "removed"] };
    assert.equal(kindTicked(two, "changed", counted, null), two);
  });

  test("on a kind with no row does nothing, and the kind keeps its tick", () => {
    assert.equal(kindTicked(differing, "removed", counted, null), differing);
  });

  test("does nothing while the switch stands aside", () => {
    assert.equal(kindTicked(differing, "added", many, "filter"), differing);
    assert.equal(kindTicked(differing, "added", many, "count"), differing);
    assert.equal(kindTicked(differing, "added", many, "page"), differing);
  });
});

describe("the view the grid shows", () => {
  test("is the kept view", () => {
    assert.equal(viewShown(OPENING, counted), "all");
    assert.equal(viewShown(differing, counted), "differences");
  });

  test("is All where no row is a difference, whatever the kept view", () => {
    assert.equal(viewShown(differing, same), "all");
  });
});

describe("the kinds the difference cursor stops at", () => {
  const all: Switched = OPENING;
  test("are the three kinds where the three are ticked, on All and on Differences", () => {
    assert.deepEqual(stopsAsked(all, many), ["changed", "added", "removed"]);
    assert.deepEqual(stopsAsked(differing, many), ["changed", "added", "removed"]);
  });

  test("are the ticked kinds on All, as on Differences, in the row order", () => {
    const ticked: Switched["ticked"] = ["removed", "changed"];
    assert.deepEqual(stopsAsked({ ...all, ticked }, many), ["changed", "removed"]);
    assert.deepEqual(stopsAsked({ ...differing, ticked }, many), ["changed", "removed"]);
  });

  test("are the one kind where one is ticked or a solo shows it", () => {
    assert.deepEqual(stopsAsked({ ...all, ticked: ["added"] }, many), ["added"]);
    const solo = kindSoloed(differing, "removed", many, null);
    assert.deepEqual(stopsAsked(solo, many), ["removed"]);
    assert.deepEqual(stopsAsked(tabPressed(solo, "all", many, null), many), ["removed"]);
  });

  test("are the three kinds where no ticked kind has rows, as Differences asks", () => {
    assert.deepEqual(stopsAsked({ ...all, ticked: ["removed"] }, counted), [
      "changed",
      "added",
      "removed",
    ]);
  });
});

describe("the statuses asked of the engine", () => {
  test("on All are the four", () => {
    assert.deepEqual(statusesAsked(OPENING, counted, false), [
      "changed",
      "added",
      "removed",
      "unchanged",
    ]);
  });

  test("on Differences are the ticked kinds, in the row order", () => {
    assert.deepEqual(statusesAsked(differing, counted, false), ["changed", "added", "removed"]);
    const two: Switched = { ...differing, ticked: ["removed", "added"] };
    assert.deepEqual(statusesAsked(two, counted, false), ["added", "removed"]);
  });

  test("are the four where no row is a difference, whatever the kept view", () => {
    assert.deepEqual(statusesAsked(differing, same, false), [
      "changed",
      "added",
      "removed",
      "unchanged",
    ]);
  });

  test("include changed while a column count is pressed, whatever the kept state", () => {
    const removed: Switched = { ...differing, ticked: ["removed"] };
    assert.deepEqual(statusesAsked(removed, many, true), ["changed", "removed"]);
    assert.deepEqual(statusesAsked(OPENING, counted, true), [
      "changed",
      "added",
      "removed",
      "unchanged",
    ]);
  });
});

describe("whether the switch stands aside", () => {
  test("is so on the Columns page", () => {
    assert.equal(aside({ columns: true, filtering: false, counting: false }), "page");
  });

  test("is so for a filter in force", () => {
    assert.equal(aside({ columns: false, filtering: true, counting: false }), "filter");
  });

  test("is so for a pressed column count", () => {
    assert.equal(aside({ columns: false, filtering: false, counting: true }), "count");
  });

  test("names the page before a filter and a count", () => {
    assert.equal(aside({ columns: true, filtering: true, counting: true }), "page");
    assert.equal(aside({ columns: true, filtering: true, counting: false }), "page");
    assert.equal(aside({ columns: true, filtering: false, counting: true }), "page");
  });

  test("names the filter before a count", () => {
    assert.equal(aside({ columns: false, filtering: true, counting: true }), "filter");
  });

  test("is not so on the Rows page with no filter and no pressed count", () => {
    assert.equal(aside({ columns: false, filtering: false, counting: false }), null);
  });
});

describe("a list of statuses from before the status switch", () => {
  test("with unchanged in it is All, with the kinds in the list ticked", () => {
    assert.deepEqual(fromStatuses(["added", "unchanged"]), {
      view: "all",
      ticked: ["added"],
      solo: null,
    });
  });

  test("without unchanged is Differences, with the kinds in the list ticked", () => {
    assert.deepEqual(fromStatuses(["removed", "changed"]), {
      view: "differences",
      ticked: ["changed", "removed"],
      solo: null,
    });
  });

  test("with no kind in it ticks the three kinds", () => {
    assert.deepEqual(fromStatuses(["unchanged"]), OPENING);
    assert.deepEqual(fromStatuses([]), { ...OPENING, view: "differences" });
  });
});

describe("what the All tab says", () => {
  test("is its word and the short count of all the aligned rows", () => {
    assert.deepEqual(allSays(counted), { word: "All", count: "711K" });
    assert.deepEqual(allSays(same), { word: "All", count: "3" });
  });

  test("in full is the word and the exact count, its name and its card's heading", () => {
    assert.equal(allLabel(counted), "All 711,156 rows");
    assert.equal(allLabel({ ...same, unchanged: 1 }), "All 1 row");
    assert.equal(allCard(counted, null).heading, allLabel(counted));
  });
});

describe("what the Differences tab says", () => {
  test("is its word and the short count of the changed, added and removed rows", () => {
    assert.deepEqual(differencesSays(differing, counted), {
      word: "Differences",
      short: "Diffs",
      count: "1,207",
      part: false,
    });
    const many = { ...counted, changed: 12480311 };
    assert.deepEqual(differencesSays(OPENING, many), {
      word: "Differences",
      short: "Diffs",
      count: "12.4M",
      part: false,
    });
  });

  test("is the same while All is lit", () => {
    assert.deepEqual(differencesSays(OPENING, counted), differencesSays(differing, counted));
  });

  test("is No differences, with no count, where no row is a difference", () => {
    assert.deepEqual(differencesSays(OPENING, same), {
      word: "No differences",
      short: "No diffs",
      part: false,
    });
  });

  test("in full is the exact count and the word, its name and its card's heading", () => {
    assert.equal(differencesLabel(differing, counted), "1,207 differences");
    assert.equal(differencesLabel(differing, { ...same, added: 1 }), "1 difference");
    assert.equal(differencesCard(differing, counted, null).heading, "1,207 differences");
  });
});

describe("what the Differences tab says in a narrow bar", () => {
  test("is Diffs and its count for all the kinds", () => {
    const says = differencesSays(differing, counted);
    assert.deepEqual([says.short, says.count, says.of], ["Diffs", "1,207", undefined]);
  });

  test("is Diffs and its count of M for a part of the kinds, and the of M part can go alone", () => {
    const says = differencesSays({ ...differing, ticked: ["changed", "added"] }, many);
    assert.deepEqual(
      [says.short, says.count, says.of, says.part],
      ["Diffs", "1.54M", "12.4M", true],
    );
  });

  test("is Diffs and the count of one kind alone, of all the differences", () => {
    const says = differencesSays({ ...differing, ticked: ["removed"] }, many);
    assert.deepEqual([says.short, says.count, says.of], ["Diffs", "10.9M", "12.4M"]);
  });

  test("is No diffs where no row is a difference", () => {
    assert.equal(differencesSays(OPENING, same).short, "No diffs");
  });

  test("keeps Differences in full and the exact counts in its name and its card", () => {
    const one: Switched = { ...differing, ticked: ["removed"] };
    assert.equal(differencesLabel(one, many), "10,935,643 of 12,480,311 differences");
    assert.equal(differencesCard(differing, counted, null).heading, "1,207 differences");
    assert.equal(differencesCard(OPENING, same, null).heading, "No differences");
  });
});

describe("what the Differences tab says for a part of the kinds", () => {
  test("with all the kinds ticked has no of part", () => {
    assert.deepEqual(differencesSays(differing, many), {
      word: "Differences",
      short: "Diffs",
      count: "12.4M",
      part: false,
    });
  });

  test("with one kind ticked is its rows of all the differences", () => {
    const one: Switched = { ...differing, ticked: ["removed"] };
    assert.deepEqual(differencesSays(one, many), {
      word: "Differences",
      short: "Diffs",
      count: "10.9M",
      of: "12.4M",
      part: true,
    });
    assert.equal(differencesLabel(one, many), "10,935,643 of 12,480,311 differences");
  });

  test("with two kinds of three ticked is their rows of all the differences", () => {
    const two: Switched = { ...differing, ticked: ["changed", "added"] };
    assert.deepEqual(differencesSays(two, many), {
      word: "Differences",
      short: "Diffs",
      count: "1.54M",
      of: "12.4M",
      part: true,
    });
  });

  test("is the same while All is lit", () => {
    const one: Switched = { ...OPENING, ticked: ["removed"] };
    assert.deepEqual(
      differencesSays(one, many),
      differencesSays({ ...one, view: "differences" }, many),
    );
  });

  test("is not a part where only a kind with no row is unticked", () => {
    const two: Switched = { ...differing, ticked: ["changed", "added"] };
    assert.equal(differencesSays(two, counted).part, false);
    assert.equal(differencesLabel(two, counted), "1,207 differences");
  });

  test("is all the kinds where no ticked kind has rows", () => {
    const gone: Switched = { ...differing, ticked: ["removed"] };
    assert.equal(differencesSays(gone, counted).count, "1,207");
    assert.deepEqual(statusesAsked(gone, counted, false), ["changed", "added", "removed"]);
  });

  test("has a card that says which kinds show", () => {
    const one: Switched = { ...differing, ticked: ["removed"] };
    assert.deepEqual(differencesCard(one, many, null), {
      heading: "10,935,643 of 12,480,311 differences",
      says: [
        "Shows only the removed rows. The other rows collapse into runs.",
        "Choose the kinds from the ▾.",
      ],
    });
    const two: Switched = { ...differing, ticked: ["changed", "added"] };
    assert.equal(
      differencesCard(two, many, null).says[0],
      "Shows only the changed and added rows. The other rows collapse into runs.",
    );
  });
});

describe("the kinds menu", () => {
  test("is headed Differences to show, on a button named Kinds of difference", () => {
    assert.equal(KINDS_HEADING, "Differences to show");
    assert.equal(KINDS_LABEL, "Kinds of difference");
  });

  test("has a line for each kind with its tick, word, exact count and what it is, then the unchanged rows", () => {
    assert.deepEqual(kindLines(differing, many, null), [
      {
        status: "changed",
        word: "Changed",
        count: "1,204,556",
        ticked: true,
        says: "a cell is different",
        presses: true,
        dim: false,
        last: false,
      },
      {
        status: "added",
        word: "Added",
        count: "340,112",
        ticked: true,
        says: "only in the right file",
        presses: true,
        dim: false,
        last: false,
      },
      {
        status: "removed",
        word: "Removed",
        count: "10,935,643",
        ticked: true,
        says: "only in the left file",
        presses: true,
        dim: false,
        last: false,
      },
      {
        status: "unchanged",
        word: "Unchanged",
        count: "899,412,877",
        ticked: null,
        says: "the same in the two files; under All",
        presses: false,
        dim: false,
        last: false,
      },
    ]);
  });

  test("says that the last ticked kind stays on, and it takes no press", () => {
    const one: Switched = { ...differing, ticked: ["removed"] };
    const [changed, , removed] = kindLines(one, many, null);
    assert.deepEqual([changed!.ticked, changed!.presses, changed!.last], [false, true, false]);
    assert.deepEqual(
      [removed!.ticked, removed!.says, removed!.presses, removed!.last],
      [true, "stays on: one kind must show", false, true],
    );
  });

  test("dims a kind with no row, which says so, takes no press and keeps its tick", () => {
    const removed = kindLines(differing, counted, null)[2]!;
    assert.deepEqual(
      [removed.ticked, removed.says, removed.presses, removed.dim],
      [true, "no row", false, true],
    );
  });

  test("gives the ▾ a card that says what it does and which kinds show now", () => {
    assert.deepEqual(kindsCard(differing, many, null), {
      heading: "Kinds of difference",
      says: [
        "Choose which differences the grid shows: changed, added, removed.",
        "Now: all the kinds.",
      ],
    });
    const two: Switched = { ...OPENING, ticked: ["changed", "added"] };
    assert.equal(kindsCard(two, many, null).says[1], "Now: only the changed and added rows.");
  });

  test("while the switch stands aside keeps the ticks and the exact counts, and no line takes a press", () => {
    const two: Switched = { ...OPENING, ticked: ["changed", "added"] };
    for (const standing of ["page", "filter", "count"] as const) {
      const lines = kindLines(two, many, standing);
      assert.deepEqual(
        lines.map((line) => [line.status, line.ticked, line.count, line.presses]),
        [
          ["changed", true, "1,204,556", false],
          ["added", true, "340,112", false],
          ["removed", false, "10,935,643", false],
          ["unchanged", null, "899,412,877", false],
        ],
      );
      assert.deepEqual(
        lines,
        kindLines(two, many, null).map((line) => ({ ...line, presses: false })),
      );
    }
  });

  test("gives a foot that says why the lines take no press only while the switch stands aside", () => {
    assert.equal(kindsOff(null), null);
    assert.equal(kindsOff("filter"), "Off while a filter is in force");
    assert.equal(kindsOff("count"), "Off while a column count is pressed");
    assert.equal(kindsOff("page"), "On the Rows page");
  });

  test("gives the ▾ a card that says that the counts are over the whole comparison while the switch stands aside", () => {
    const whole =
      "The counts are over the whole comparison, not over the rows that the grid shows.";
    assert.equal(kindsCard(differing, many, null).says.includes(whole), false);
    for (const standing of ["filter", "count"] as const) {
      const card = kindsCard(differing, many, standing);
      assert.equal(card.heading, "Kinds of difference");
      assert.equal(card.says.at(-1), whole);
      assert.equal(card.says[1], "Now: all the kinds.");
    }
  });

  test("gives the ▾ on the Columns page its card with no line on the whole comparison", () => {
    assert.deepEqual(kindsCard(differing, many, "page"), kindsCard(differing, many, null));
  });
});

const WHOLE_COMPARISON =
  "Its count is over the whole comparison, not over the rows that the grid shows.";

describe("the card of the All tab", () => {
  test("says what it shows", () => {
    assert.deepEqual(allCard(counted, null), {
      heading: "All 711,156 rows",
      says: ["Shows each row of the two files: the differences and the unchanged rows."],
    });
  });

  test("says why it takes no press under a filter, and that its count is over the whole comparison", () => {
    assert.deepEqual(allCard(counted, "filter").says, [
      "Shows each row of the two files: the differences and the unchanged rows.",
      "Off while a filter is in force. The filter shows all the rows that it lets through.",
      WHOLE_COMPARISON,
    ]);
  });

  test("says why it takes no press under a pressed column count, and how to release it", () => {
    assert.deepEqual(allCard(counted, "count").says, [
      "Shows each row of the two files: the differences and the unchanged rows.",
      "Off while a column count is pressed. The count shows only the rows that it counts.",
      "Press the count again to release it.",
      WHOLE_COMPARISON,
    ]);
  });

  test("says on the Columns page that it works on the Rows page, as the arrows do", () => {
    assert.deepEqual(allCard(counted, "page"), {
      heading: "All 711,156 rows",
      says: [
        "Shows each row of the two files: the differences and the unchanged rows.",
        "On the Rows page.",
      ],
    });
  });
});

describe("the card of the Differences tab", () => {
  test("says which rows it shows, and that the others collapse into runs", () => {
    assert.deepEqual(differencesCard(OPENING, counted, null), {
      heading: "1,207 differences",
      says: [
        "Rows that are changed, added or removed.",
        "Shows only these rows. The unchanged rows collapse into runs.",
      ],
    });
  });

  test("says why it takes no press while the switch stands aside", () => {
    const shows = [
      "Rows that are changed, added or removed.",
      "Shows only these rows. The unchanged rows collapse into runs.",
    ];
    assert.deepEqual(differencesCard(differing, counted, "filter").says, [
      ...shows,
      "Off while a filter is in force. The filter shows all the rows that it lets through.",
      WHOLE_COMPARISON,
    ]);
    assert.deepEqual(differencesCard(differing, counted, "count").says, [
      ...shows,
      "Off while a column count is pressed. The count shows only the rows that it counts.",
      "Press the count again to release it.",
      WHOLE_COMPARISON,
    ]);
  });

  test("says on the Columns page that it works on the Rows page, as the arrows do", () => {
    assert.deepEqual(differencesCard(differing, counted, "page"), {
      heading: "1,207 differences",
      says: [
        "Rows that are changed, added or removed.",
        "Shows only these rows. The unchanged rows collapse into runs.",
        "On the Rows page.",
      ],
    });
  });

  test("says No differences, and that the files have the same rows, where no row is a difference", () => {
    assert.deepEqual(differencesCard(OPENING, same, null), {
      heading: "No differences",
      says: [
        "No row is changed, added or removed.",
        "The two files have the same 3 rows in the compared columns.",
      ],
    });
  });
});

describe("a difference arrow's card", () => {
  test("names the arrow, what a press does and its keys", () => {
    assert.deepEqual(stepCard("next", true, false), {
      heading: "Next difference",
      says: ["Go to the next difference.", "Keys: Alt+F5."],
    });
    assert.deepEqual(stepCard("previous", true, true), {
      heading: "Previous difference",
      says: ["Go to the previous difference.", "Keys: ⇧⌥F5."],
    });
  });

  test("tells why an arrow that goes nowhere takes no press", () => {
    assert.deepEqual(stepCard("next", false, false).says, [
      "There is no difference after the cursor.",
      "Keys: Alt+F5.",
    ]);
    assert.deepEqual(
      stepCard("previous", false, false).says[0],
      "There is no difference before the cursor.",
    );
  });
});

describe("a match chevron's card, the difference arrows' card with the word match (ADR-0113)", () => {
  test("names the chevron, what a press does and its keys", () => {
    assert.deepEqual(stepCard("next", true, false, "match"), {
      heading: "Next match",
      says: ["Go to the next match.", "Keys: F3."],
    });
    assert.deepEqual(stepCard("previous", true, true, "match"), {
      heading: "Previous match",
      says: ["Go to the previous match.", "Keys: ⇧F3."],
    });
  });

  test("tells why a chevron at the end takes no press", () => {
    assert.deepEqual(stepCard("next", false, false, "match").says, [
      "There is no match after the cursor.",
      "Keys: F3.",
    ]);
    assert.equal(
      stepCard("previous", false, false, "match").says[0],
      "There is no match before the cursor.",
    );
  });
});

describe("a difference arrow's card on the Columns page", () => {
  test("says that a press goes to the next or the previous column that differs", () => {
    assert.deepEqual(columnStepCard("next", true, false), {
      heading: "Next difference",
      says: ["Go to the next column that differs.", "Keys: Alt+F5."],
    });
    assert.deepEqual(columnStepCard("previous", true, true), {
      heading: "Previous difference",
      says: ["Go to the previous column that differs.", "Keys: ⇧⌥F5."],
    });
  });

  test("tells why an arrow takes no press where no column differs", () => {
    assert.deepEqual(columnStepCard("next", false, false).says, [
      "No column differs.",
      "Keys: Alt+F5.",
    ]);
  });
});

describe("the card of a bar control that is only for the Rows page", () => {
  test("names the control and says where it works", () => {
    assert.deepEqual(rowsOnlyCard("Go to column"), {
      heading: "Go to column",
      says: ["On the Rows page."],
    });
  });
});

describe("a difference arrow's mark", () => {
  /** Every point an arrow's strokes go through, from its absolute `M` and `L` commands. */
  const points = (path: string): [number, number][] =>
    [...path.matchAll(/[ML]\s*([\d.]+)[ ,]([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

  /** The centre of the 16-unit square that a mark is drawn on. */
  const CENTRE = 8;

  for (const direction of ["previous", "next"] as const) {
    test(`has the ${direction} arrow at the centre of its square`, () => {
      const at = points(STEP_ARROWS[direction]);
      const xs = at.map(([x]) => x);
      const ys = at.map(([, y]) => y);
      assert.equal((Math.min(...xs) + Math.max(...xs)) / 2, CENTRE);
      assert.equal((Math.min(...ys) + Math.max(...ys)) / 2, CENTRE);
    });
  }

  test("says what the arrow goes to, as its card does", () => {
    assert.equal(stepWord("previous"), "Previous difference");
    assert.equal(stepWord("next"), "Next difference");
    assert.equal(stepCard("next", true, false).heading, stepWord("next"));
  });
});

describe("the row order", () => {
  test("is the three kinds, then unchanged", () => {
    assert.deepEqual(STATUS_ORDER, ["changed", "added", "removed", "unchanged"]);
  });
});

describe("how a collapsed run is said", () => {
  test("names the one status it holds", () => {
    assert.equal(runLabel(709949, { unchanged: 709949 }), "709,949 unchanged rows");
    assert.equal(runLabel(3, { removed: 3, changed: null }), "3 removed rows");
  });

  test("says one row", () => {
    assert.equal(runLabel(1, { added: 1 }), "1 added row");
  });

  test("names each status of a mix, in the row order", () => {
    assert.equal(runLabel(12, { unchanged: 9, removed: 3 }), "12 rows: 3 removed, 9 unchanged");
    assert.equal(
      runLabel(10, { unchanged: 5, added: 1, changed: 2, removed: 2 }),
      "10 rows: 2 changed, 1 added, 2 removed, 5 unchanged",
    );
  });

  test("says its rows alone where the counts are not known", () => {
    assert.equal(runLabel(4, null), "4 rows");
  });
});

describe("a solo on a kind", () => {
  const ALL: Switched["ticked"] = ["changed", "added", "removed"];

  test("ticks that kind, unticks the others and moves the view to Differences", () => {
    const next = kindSoloed(OPENING, "added", many, null);
    assert.deepEqual(next, {
      view: "differences",
      ticked: ["added"],
      solo: { kind: "added", before: ALL },
    });
  });

  test("the same solo again goes back to the kinds from before", () => {
    const first = kindSoloed(OPENING, "added", many, null);
    const back = kindSoloed(first, "added", many, null);
    assert.deepEqual(back, { view: "differences", ticked: ALL, solo: null });
  });

  test("a solo on another kind keeps the set from before, and its second press goes back to it", () => {
    const first = kindSoloed(OPENING, "added", many, null);
    const other = kindSoloed(first, "removed", many, null);
    assert.deepEqual(other.ticked, ["removed"]);
    assert.deepEqual(other.solo, { kind: "removed", before: ALL });
    assert.deepEqual(kindSoloed(other, "removed", many, null).ticked, ALL);
  });

  test("after a plain tick forgets the set from before and goes back to what the tick left", () => {
    const soloed = kindSoloed(OPENING, "added", many, null);
    const ticked = kindTicked(soloed, "changed", many, null);
    assert.equal(ticked.solo, null);
    const again = kindSoloed(ticked, "removed", many, null);
    assert.deepEqual(again.solo, { kind: "removed", before: ["changed", "added"] });
    assert.deepEqual(kindSoloed(again, "removed", many, null).ticked, ["changed", "added"]);
  });

  test("after a press on a tab forgets the set from before", () => {
    const soloed = kindSoloed(OPENING, "added", many, null);
    const pressed = tabPressed(soloed, "all", many, null);
    assert.deepEqual(kindSoloed(pressed, "removed", many, null).solo, {
      kind: "removed",
      before: ["added"],
    });
  });

  test("on the one ticked kind works: the last tick does not stop it", () => {
    const one: Switched = { view: "differences", ticked: ["removed"], solo: null };
    const next = kindSoloed(one, "removed", many, null);
    assert.deepEqual(next.ticked, ["removed"]);
    assert.deepEqual(next.solo, { kind: "removed", before: ["removed"] });
    assert.deepEqual(kindSoloed(next, "removed", many, null), {
      view: "differences",
      ticked: ["removed"],
      solo: null,
    });
  });

  test("takes no press on a kind with no row, nor while the switch stands aside", () => {
    // Removed has no row in `counted`.
    assert.equal(kindSoloed(OPENING, "removed", counted, null), OPENING);
    assert.equal(kindSoloed(OPENING, "added", many, "filter"), OPENING);
    assert.equal(kindSoloed(OPENING, "added", many, "count"), OPENING);
    assert.equal(kindSoloed(OPENING, "added", many, "page"), OPENING);
  });
});

describe("the foot of the kinds menu", () => {
  test("says the solo, and that the same again goes back, with the keys of the platform", () => {
    assert.equal(
      kindsFoot(false),
      "Alt+Click, Alt+Enter or Alt+Space shows one kind alone, and the same again goes back.",
    );
    assert.equal(
      kindsFoot(true),
      "\u2325Click, \u2325\u21b5 or \u2325Space shows one kind alone, and the same again goes back.",
    );
  });
});

describe("what the difference arrows underline", () => {
  test("is the Differences count on the Rows page with no filter and no pressed count", () => {
    assert.equal(arrowsUnderlineDifferences(counted, null), true);
    assert.equal(arrowsUnderlineDifferences(many, null), true);
  });

  test("is nothing under a filter, with a pressed count, or on the Columns page", () => {
    for (const standing of ["filter", "count", "page"] as const) {
      assert.equal(arrowsUnderlineDifferences(counted, standing), false);
    }
  });

  test("is nothing where no row is a difference", () => {
    assert.equal(arrowsUnderlineDifferences(same, null), false);
  });
});
