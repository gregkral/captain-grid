/**
 * The help panel's text (impeccable-review ticket 31, ADR-0072): each term the
 * tab uses, each mark of a comparison, and each key, said in one short STE
 * sentence; and a viewer's panel without the comparison's marks and keys.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DIFFERENCE_KEYS, TAB_KEYS, VIEW_KEYS, keysSaid } from "./keys.ts";
import { MARKS, NOT_COMPARED_MARK, helpSections } from "./help.ts";
import { STATUS_ORDER } from "./switches.ts";

const terms = (comparison: boolean, heading: string, mac = false) =>
  helpSections(comparison, mac)
    .find((section) => section.heading === heading)
    ?.entries.map((entry) => entry.term);

describe("the help panel's sections", () => {
  test("in a comparison: Read the tab, Marks and Keys", () => {
    assert.deepEqual(
      helpSections(true, false).map((section) => section.heading),
      ["Read the tab", "Marks", "Keys"],
    );
  });

  test("in a viewer: Read the tab and Keys, without the comparison's marks", () => {
    assert.deepEqual(
      helpSections(false, false).map((section) => section.heading),
      ["Read the tab", "Keys"],
    );
  });

  test("a viewer's are the comparison's, less what only a comparison has (parity)", () => {
    for (const heading of ["Read the tab", "Keys"]) {
      const viewer = terms(false, heading)!;
      const comparison = terms(true, heading)!;
      assert.deepEqual(
        comparison.filter((term) => viewer.includes(term)),
        viewer,
        heading,
      );
    }
  });

  test("a viewer's do not say left, right, key, difference or staged", () => {
    for (const { entries } of helpSections(false, false)) {
      for (const { term, says } of entries) {
        assert.doesNotMatch(
          `${term} ${says}`,
          /\b(left file|right file|key column|difference|staged)\b/i,
          term,
        );
      }
    }
  });
});

describe("the comparison's marks", () => {
  test("says each mark a first-time user meets in a comparison, the rows in the row order", () => {
    assert.deepEqual(
      MARKS.map((mark) => mark.term),
      [
        "changed",
        "added",
        "removed",
        "unchanged",
        "column pointer",
        "not compared",
        "key",
        "unimportant",
        "staged",
        "Read as",
      ],
    );
    assert.deepEqual(
      MARKS.slice(0, STATUS_ORDER.length).map((mark) => mark.term),
      STATUS_ORDER,
    );
  });

  test("says a row by its status's sign and what the grid shows, with no sample", () => {
    const rows = Object.fromEntries(MARKS.map((entry) => [entry.term, entry]));
    for (const status of STATUS_ORDER) {
      assert.equal(rows[status].sign, status, status);
      assert.equal(rows[status].sample, undefined, status);
      assert.equal(rows[status].mark, undefined, status);
    }
    assert.deepEqual(
      STATUS_ORDER.map((status) => [rows[status].says, rows[status].shows]),
      [
        [
          "A row that is in the two files, with a different value in one or more cells.",
          "Its row number and its changed cells are red on the left and green on the right.",
        ],
        [
          "A row that is only in the right file.",
          "Its row number and its cells are green, and the left side is hatched.",
        ],
        [
          "A row that is only in the left file.",
          "Its row number and its cells are red, and the right side is hatched.",
        ],
        [
          "A row that is in the two files, with no difference in the compared columns.",
          "Its row number and its cells are not filled.",
        ],
      ],
    );
  });

  test("draws a sample of each mark that has no sign of a row", () => {
    for (const { term, sample, sign } of MARKS) {
      assert.ok(sign ? !sample : sample, term);
    }
    const marks = Object.fromEntries(MARKS.map((entry) => [entry.term, entry.mark]));
    assert.equal(marks["not compared"], NOT_COMPARED_MARK);
  });
});

describe("the column pointer", () => {
  test("says where the arrow is, what it points to, and what its card and a click do", () => {
    const pointer = MARKS.find((entry) => entry.term === "column pointer")!;
    assert.equal(pointer.sample, "pointer");
    assert.deepEqual(
      [pointer.says, pointer.shows],
      [
        "An arrow in the line between the panes, on a changed row, that points to the nearest changed column off the screen.",
        "Its card shows the name of the column, and a click on it goes to that column.",
      ],
    );
  });

  test("is only in a comparison's panel, because a viewer has no pane divider", () => {
    const said = (comparison: boolean) =>
      helpSections(comparison, false).flatMap((section) => section.entries.map((e) => e.term));
    assert.ok(said(true).includes("column pointer"));
    assert.ok(!said(false).includes("column pointer"));
  });
});

describe("how to read a comparison", () => {
  test("names the status switch and its two tabs, and no longer four switches", () => {
    const said = helpSections(true, false)
      .flatMap((section) => section.entries)
      .map(({ term, says, shows }) => `${term}: ${says} ${shows ?? ""}`.trim());
    assert.ok(
      said.includes(
        "Status switch: All shows each row of the two files, and at the start All is lit. Differences shows only the changed, added and removed rows, and the unchanged rows collapse into runs.",
      ),
    );
    assert.ok(
      said.includes(
        "Kinds menu: The ▾ after Differences opens a menu, where you tick the kinds of difference that Differences shows. Each line gives the exact count of its kind, and the last line gives the unchanged rows.",
      ),
    );
    assert.ok(
      !said.some((entry) =>
        /show all rows|hide unchanged rows|differences only|four switches/i.test(entry),
      ),
    );
  });
});

const CONTEXT = readFileSync("CONTEXT.md", "utf8");
const glossaryTerms = new Set(
  [...CONTEXT.matchAll(/^\*\*([^*]+)\*\*:/gm)].map((match) => match[1].toLowerCase()),
);
const entriesOf = (comparison: boolean) =>
  helpSections(comparison, false).flatMap((section) => section.entries);

describe("the glossary's terms", () => {
  test("each entry marked as a glossary term is a bold term in CONTEXT.md", () => {
    const marked = entriesOf(true).filter((entry) => entry.kind === "glossary");
    assert.ok(marked.length >= 20);
    for (const entry of marked) {
      const term = entry.glossary ?? entry.term;
      assert.ok(glossaryTerms.has(term.toLowerCase()), `${term} is not in CONTEXT.md`);
    }
  });

  test("the marks are all glossary terms", () => {
    for (const mark of MARKS) assert.equal(mark.kind, "glossary", mark.term);
  });

  test("each entry says if its term is a glossary term or an explanation", () => {
    for (const entry of [...entriesOf(true), ...entriesOf(false)]) {
      assert.ok(["glossary", "explanation"].includes(entry.kind), entry.term);
    }
  });

  test("the strip at the right edge is the Difference map, and the old words are gone", () => {
    const comparison = terms(true, "Read the tab")!;
    assert.ok(comparison.includes("Difference map"));
    for (const old of ["Margin of differences", "Left file and right file", "Status switches"]) {
      assert.ok(!comparison.includes(old), old);
    }
    assert.ok(comparison.includes("Pane") && comparison.includes("Status switch"));
  });
});

describe("the entries for each part of the tab", () => {
  const both = ["Columns page", "Column stats", "Sheet tabs"];
  const comparisonOnly = ["Collapsed run", "Column filter", "Pane divider", "Quiet column"];

  test("a comparison has all seven new entries", () => {
    const said = terms(true, "Read the tab")!;
    for (const term of [...both, ...comparisonOnly]) assert.ok(said.includes(term), term);
  });

  test("a viewer has the three of both tabs and none that only a comparison has", () => {
    const said = terms(false, "Read the tab")!;
    for (const term of both) assert.ok(said.includes(term), term);
    for (const term of comparisonOnly) assert.ok(!said.includes(term), term);
  });

  test("follow the tab from the top: panes, bar, grid, right edge, foot, Columns page", () => {
    const said = terms(true, "Read the tab")!;
    const at = (term: string) => said.indexOf(term);
    assert.ok(at("Pane") < at("Status switch"));
    assert.ok(at("Status switch") < at("Column header"));
    assert.ok(at("Column header") < at("Difference map"));
    assert.ok(at("Difference map") < at("Sheet tabs"));
    assert.equal(said.at(-1), "Columns page");
  });

  test("the Column stats entry says that a type click or Show in Columns opens the Columns page at the column", () => {
    const entry = entriesOf(false).find((one) => one.term === "Column stats")!;
    assert.match(entry.says, /click a column's type/i);
    assert.match(entry.says, /Show in Columns/);
    assert.match(entry.says, /Columns page at that column/);
    assert.doesNotMatch(`${entry.says} ${entry.shows ?? ""}`, /popover/i);
  });

  test("the Columns page entry says that a bar, a value or the far values link in the details shows its rows", () => {
    const entry = entriesOf(false).find((one) => one.term === "Columns page")!;
    assert.match(entry.shows ?? "", /bar.*value.*far values link.*Rows page/);
  });
});

describe("the Columns page's keys", () => {
  for (const comparison of [true, false]) {
    for (const mac of [true, false]) {
      const said = new Set(
        helpSections(comparison, mac)
          .find((section) => section.heading === "Keys")!
          .entries.map(({ term, says }) => `${term}: ${says}`),
      );
      const tab = comparison ? "a comparison" : "a viewer";

      test(`say ← → ↑ ↓ Home End, Enter and Esc, in ${tab}${mac ? " on a Mac" : ""}`, () => {
        assert.ok(
          said.has(
            "← → ↑ ↓ Home End: On the Columns page, move the active cell one cell, or to the first or the last column of the file.",
          ),
        );
        assert.ok(
          said.has(
            "Enter: On the Columns page, open or close the details of the active cell's column; Esc first clears a larger selection, then closes them.",
          ),
        );
      });

      test(`say the copy key copies the selected cells there, in ${tab}${mac ? " on a Mac" : ""}`, () => {
        assert.ok(
          said.has(
            `${keysSaid(VIEW_KEYS.copy, mac)}: Copy the selected cells, on either page, to paste in a spreadsheet.`,
          ),
        );
      });
    }
  }
});

describe("the keys", () => {
  test("in a comparison, name the solo on a line of the kinds menu", () => {
    const said = new Set(
      helpSections(true, false)
        .find((section) => section.heading === "Keys")!
        .entries.map(({ term, says }) => `${term}: ${says}`),
    );
    assert.ok(
      said.has(
        "Alt+Click: On a line of the kinds menu, show only that kind, and do it again to go back to the kinds as they were.",
      ),
    );
    assert.ok(
      said.has(
        "Alt+Enter: On the line of the kinds menu that has the focus, show only that kind, and do it again to go back.",
      ),
    );
  });

  test("say that the difference keys go through the ticked kinds, on All and on Differences", () => {
    const said = new Set(
      helpSections(true, false)
        .find((section) => section.heading === "Keys")!
        .entries.map(({ term, says }) => `${term}: ${says}`),
    );
    assert.ok(
      said.has(
        "Alt+F5: Go to the next difference of the ticked kinds, with All or Differences lit; on the Columns page, to the next column that differs.",
      ),
    );
    assert.ok(
      said.has(
        "Shift+Alt+F5: Go to the previous difference of the ticked kinds, with All or Differences lit; on the Columns page, to the previous column that differs.",
      ),
    );
  });

  test("say the difference keys the manifest binds, as the platform writes them", () => {
    for (const mac of [true, false]) {
      const keys = terms(true, "Keys", mac)!;
      assert.equal(keys[0], keysSaid(DIFFERENCE_KEYS.next, mac));
      assert.equal(keys[1], keysSaid(DIFFERENCE_KEYS.previous, mac));
    }
  });

  test("say each key the view binds itself, in a comparison", () => {
    const keys = terms(true, "Keys", true)!;
    for (const chord of Object.values(VIEW_KEYS)) {
      assert.ok(keys.includes(keysSaid(chord, true)), chord);
    }
  });

  test("say each key the manifest binds on the tab, in a viewer and in a comparison", () => {
    for (const comparison of [true, false]) {
      for (const mac of [true, false]) {
        const keys = terms(comparison, "Keys", mac)!;
        for (const chord of Object.values(TAB_KEYS)) {
          assert.ok(keys.includes(keysSaid(chord, mac)), chord);
        }
      }
    }
  });

  test("say the page key on one line, and no Ctrl+1 or Ctrl+2", () => {
    for (const comparison of [true, false]) {
      for (const mac of [true, false]) {
        const said = helpSections(comparison, mac)
          .find((section) => section.heading === "Keys")!
          .entries.map(({ term, says }) => `${term}: ${says}`);
        const pageKey = keysSaid(TAB_KEYS.switchPage, mac);
        // The difference keys, the copy and the Columns page's own keys say what they
        // do on the Columns page; they do not change the page.
        const steps = [DIFFERENCE_KEYS.next, DIFFERENCE_KEYS.previous, VIEW_KEYS.copy].map(
          (chord) => `${keysSaid(chord, mac)}: `,
        );
        assert.deepEqual(
          said.filter(
            (line) =>
              /Rows page|Columns page|Change the page/.test(line) &&
              !steps.some((step) => line.startsWith(step)) &&
              !/: On the Columns page, /.test(line),
          ),
          [`${pageKey}: Change the page: Rows or Columns.`],
        );
        assert.ok(!said.some((line) => /(Ctrl\+|⌘)[12]\b/.test(line)));
      }
    }
  });

  test("in a viewer, not the difference keys or the apply", () => {
    const keys = terms(false, "Keys")!;
    assert.ok(!keys.includes(keysSaid(DIFFERENCE_KEYS.next, false)));
    assert.ok(!keys.includes(keysSaid(VIEW_KEYS.apply, false)));
    assert.ok(keys.includes(keysSaid(VIEW_KEYS.copy, false)));
  });

  test("say how to move into the grid, in a viewer and in a comparison", () => {
    for (const comparison of [true, false]) {
      const said = helpSections(comparison, false)
        .find((section) => section.heading === "Keys")!
        .entries.map(({ term, says }) => `${term}: ${says}`);
      assert.ok(
        said.includes(
          "Tab: Move into the grid, where the arrow keys select a cell and Enter shows its full value.",
        ),
      );
    }
  });

  test("say Alt+Down opens the column menu, in a viewer and in a comparison", () => {
    for (const comparison of [true, false]) {
      for (const [mac, term] of [
        [false, "Alt+Down"],
        [true, "⌥↓"],
      ] as const) {
        const said = helpSections(comparison, mac)
          .find((section) => section.heading === "Keys")!
          .entries.map((entry) => `${entry.term}: ${entry.says}`);
        assert.ok(
          said.includes(`${term}: Open the ⋮ menu of the column of the selected cell or header.`),
          term,
        );
      }
    }
  });

  test("say Shift+F10 and the Menu key open the cell's menu, in a viewer and in a comparison", () => {
    for (const comparison of [true, false]) {
      for (const term of ["Shift+F10", "Menu"]) {
        assert.ok(terms(comparison, "Keys", false)!.includes(term), term);
      }
      for (const term of ["⇧F10", "Menu"]) {
        assert.ok(terms(comparison, "Keys", true)!.includes(term), term);
      }
    }
  });

  test("say Esc closes this help only from inside it, in a viewer and in a comparison", () => {
    for (const comparison of [true, false]) {
      const said = helpSections(comparison, false)
        .find((section) => section.heading === "Keys")!
        .entries.map(({ term, says }) => `${term}: ${says}`);
      assert.ok(
        said.includes(
          "Esc: Close a card or a menu, or clear the selection; when the focus is in this help, close this help.",
        ),
      );
    }
  });

  test("are written as a Mac writes them on a Mac", () => {
    assert.ok(terms(true, "Keys", true)!.includes("⌘C"));
    assert.ok(terms(true, "Keys", false)!.includes("Ctrl+C"));
  });
});

describe("the Column header entry", () => {
  test("says what its ⋮ does, that it acts only on all the selected columns, and how to act on one, in a viewer and a comparison", () => {
    for (const comparison of [false, true]) {
      const entry = helpSections(comparison, false)
        .flatMap((section) => section.entries)
        .find((one) => one.term === "Column header");
      assert.deepEqual(entry && [entry.says, entry.shows], [
        "The header shows the name and the type of the column, and its ⋮ menu sorts, pins and hides the column.",
        "With two or more columns selected, a selected column's ⋮ menu acts only on all of them; to act on one, select only that column.",
      ]);
    }
  });
});

describe("each sentence", () => {
  const every = [...helpSections(true, false), ...helpSections(false, false)]
    .flatMap((section) => section.entries)
    .flatMap(({ term, says, shows }) => [
      { term, says },
      ...(shows === undefined ? [] : [{ term, says: shows }]),
    ]);

  test("is one sentence", () => {
    for (const { term, says } of every) {
      assert.match(says, /^[A-Z].*\.$/, term);
      assert.doesNotMatch(says.slice(0, -1), /[.!]\s/, `${term}: more than one sentence`);
    }
  });

  test("is short, as STE asks, and fits two lines of a 560px panel", () => {
    for (const { term, says } of every) {
      assert.ok(says.split(/\s+/).length <= 25, `${term}: ${says}`);
      assert.ok(says.length <= 140, `${term}: ${says.length} characters`);
    }
  });
});
