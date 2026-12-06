/**
 * Which step a bar is drawn at, from the room it has and what each step needs,
 * away from the DOM: the rule that decides when each group's words go and come
 * back, in a viewer's bar and in a comparison's.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  BAR_STEPS,
  FOCUS_LEAST,
  barOut,
  barReached,
  barStage,
  focusWidth,
  stepsReached,
  switchForm,
} from "./room.ts";

/** The empty filter box at rest (ADR-0092). */
const REST = 180;

/**
 * A comparison's bar, as `fitBar` measures it at each step, less the filter
 * box: each step saves some room, but `arrows` and `readas`, since the arrows
 * and *Read as* are their glyphs alone at every step (ADR-0094). With the box
 * at rest, it needs 180px more. A filter is on, so `fraction` saves the 20px
 * between the count's whole form and its short form, and `countout` saves the
 * 40px of the short form.
 */
const COMPARISON = {
  full: 920,
  fraction: 900,
  pages: 870,
  arrows: 870,
  terse: 770,
  readas: 770,
  goto: 660,
  countout: 600,
  columns: 520,
  icons: 360,
};

/**
 * The same comparison with no filter on: its count takes no room, so
 * `fraction` needs what `full` needs, and `countout` what `goto` needs.
 */
const NO_FILTER = {
  full: 860,
  fraction: 860,
  pages: 810,
  arrows: 810,
  terse: 710,
  readas: 710,
  goto: 600,
  countout: 600,
  columns: 520,
  icons: 360,
};

/**
 * A viewer's bar with a filter on: its count gets short at `fraction`, and it
 * stays, so the `countout` step needs what `goto` needs. It has no columns not compared, so the `terse` step needs what `pages`
 * needs, and `arrows` and `readas` too, as in a comparison.
 */
const VIEWER = {
  full: 720,
  fraction: 705,
  pages: 700,
  arrows: 700,
  terse: 700,
  readas: 700,
  goto: 610,
  countout: 610,
  columns: 530,
  icons: 520,
};

describe("a comparison's bar", () => {
  test("is drawn full while everything fits", () => {
    assert.equal(barStage(1200, COMPARISON, REST), "full");
  });

  test("is drawn at a step when it fits to the pixel, and at the next a pixel short", () => {
    assert.equal(barStage(1100, COMPARISON, REST), "full");
    assert.equal(barStage(1099, COMPARISON, REST), "fraction");
    assert.equal(barStage(1080, COMPARISON, REST), "fraction");
    assert.equal(barStage(1079, COMPARISON, REST), "pages");
    assert.equal(barStage(1050, COMPARISON, REST), "pages");
    assert.equal(barStage(1049, COMPARISON, REST), "terse");
    assert.equal(barStage(950, COMPARISON, REST), "terse");
    assert.equal(barStage(949, COMPARISON, REST), "goto");
    assert.equal(barStage(840, COMPARISON, REST), "goto");
    assert.equal(barStage(839, COMPARISON, REST), "countout");
    assert.equal(barStage(780, COMPARISON, REST), "countout");
    assert.equal(barStage(779, COMPARISON, REST), "columns");
  });

  test("drops its groups' words in order as the room gets less", () => {
    assert.deepEqual(
      [1100, 1080, 1050, 950, 840, 780, 700, 600].map((room) => barStage(room, COMPARISON, REST)),
      ["full", "fraction", "pages", "terse", "goto", "countout", "columns", "icons"],
    );
  });

  test("stays at its last step when even that does not fit", () => {
    assert.equal(barStage(200, COMPARISON, REST), "icons");
  });

  test("never shows fewer words in a wider bar than in a narrower one", () => {
    for (let room = 100; room < 1300; room += 1) {
      const wider = BAR_STEPS.indexOf(barStage(room + 1, COMPARISON, REST));
      assert.ok(wider <= BAR_STEPS.indexOf(barStage(room, COMPARISON, REST)), `at ${room}px`);
    }
  });

  test("shortens the filter's count before any control drops its words", () => {
    const stages = [];
    for (let room = 1300; room > 100; room -= 1) {
      stages.push(barStage(room, COMPARISON, REST));
    }
    assert.equal([...new Set(stages)][1], "fraction");
  });

  test("lets the filter's count go after Go to column keeps its glyph, and before the columns button drops its label", () => {
    const stages = [];
    for (let room = 1300; room > 100; room -= 1) {
      stages.push(barStage(room, COMPARISON, REST));
    }
    assert.deepEqual(
      [...new Set(stages)],
      ["full", "fraction", "pages", "terse", "goto", "countout", "columns", "icons"],
    );
  });

  test("with no filter on has no count to shorten or let go: it never stops at the fraction or countout step", () => {
    for (let room = 100; room < 1300; room += 1) {
      for (const box of [REST, focusWidth(room)]) {
        const stage = barStage(room, NO_FILTER, box);
        assert.ok(!["fraction", "countout"].includes(stage), `${stage} at ${room}px`);
      }
    }
    assert.equal(barStage(1040, NO_FILTER, REST), "full");
    assert.equal(barStage(1039, NO_FILTER, REST), "pages");
    assert.equal(barStage(780, NO_FILTER, REST), "goto");
    assert.equal(barStage(779, NO_FILTER, REST), "columns");
  });

  test("skips the short counts when they save no room", () => {
    // Every column is compared: the status switch has no short form.
    const allCompared = { ...COMPARISON, terse: COMPARISON.pages, readas: COMPARISON.pages };
    assert.equal(barStage(999, allCompared, REST), "goto");
  });

  test("never stops at the arrows or Read as, which are their glyphs alone at every step", () => {
    for (let room = 100; room < 1300; room += 1) {
      for (const box of [REST, focusWidth(room)]) {
        const stage = barStage(room, COMPARISON, box);
        assert.ok(!["arrows", "readas"].includes(stage), `${stage} at ${room}px`);
      }
    }
  });

  test("comes back to full as soon as there is room again", () => {
    assert.equal(barStage(600, COMPARISON, REST), "icons");
    assert.equal(barStage(1100, COMPARISON, REST), "full");
  });
});

describe("a viewer's bar", () => {
  test("keeps its filter count: it never stops at the countout step", () => {
    for (let room = 100; room < 1000; room += 1) {
      for (const box of [REST, focusWidth(room)]) {
        assert.notEqual(barStage(room, VIEWER, box), "countout", `at ${room}px`);
      }
    }
  });

  test("never stops at the arrows or the counts, which it does not have", () => {
    for (let room = 100; room < 1000; room += 1) {
      assert.ok(!["arrows", "terse"].includes(barStage(room, VIEWER, REST)), `at ${room}px`);
    }
  });

  test("never stops at Read as, which is its glyph alone at every step", () => {
    for (let room = 100; room < 1000; room += 1) {
      assert.notEqual(barStage(room, VIEWER, REST), "readas", `at ${room}px`);
    }
  });

  test("shortens its filter count first, as a comparison does", () => {
    assert.equal(barStage(900, VIEWER, REST), "full");
    assert.equal(barStage(899, VIEWER, REST), "fraction");
    assert.equal(barStage(885, VIEWER, REST), "fraction");
  });

  test("with no filter on has no count to shorten: it never stops at the fraction step", () => {
    const noFilter = { ...VIEWER, fraction: VIEWER.full };
    for (let room = 100; room < 1000; room += 1) {
      for (const box of [REST, focusWidth(room)]) {
        assert.notEqual(barStage(room, noFilter, box), "fraction", `at ${room}px`);
      }
    }
  });

  test("drops the page switch's words after the count gets short, then goes to Go to column's glyph a pixel short", () => {
    assert.equal(barStage(884, VIEWER, REST), "pages");
    assert.equal(barStage(880, VIEWER, REST), "pages");
    assert.equal(barStage(879, VIEWER, REST), "goto");
  });

  test("drops its groups' words in the comparison's order", () => {
    assert.deepEqual(
      [900, 885, 880, 790, 710, 700].map((room) => barStage(room, VIEWER, REST)),
      ["full", "fraction", "pages", "goto", "columns", "icons"],
    );
  });
});

describe("the filter box's width with the focus", () => {
  test("is 288px in a small bar, where 36% of it is less", () => {
    assert.deepEqual(
      [600, 800].map((bar) => focusWidth(bar)),
      [288, 288],
    );
  });

  test("is 36% of a usual bar", () => {
    assert.deepEqual(
      [1000, 1200].map((bar) => focusWidth(bar)),
      [360, 432],
    );
  });

  test("is 468px in a wide bar, where 36% of it is more", () => {
    assert.deepEqual(
      [1300, 1600].map((bar) => focusWidth(bar)),
      [468, 468],
    );
  });

  test("is never less than the least the box has with the focus", () => {
    assert.ok(focusWidth(0) >= FOCUS_LEAST);
  });
});

describe("a bar whose filter box has the focus", () => {
  test("drops words that it shows with the box at rest, at the same width", () => {
    assert.equal(barStage(1100, COMPARISON, REST), "full");
    assert.equal(barStage(1100, COMPARISON, focusWidth(1100)), "goto");
    assert.equal(barStage(1000, VIEWER, REST), "full");
    assert.equal(barStage(1000, VIEWER, focusWidth(1000)), "goto");
  });

  test("drops its groups' words by the same steps as a narrow tab", () => {
    assert.deepEqual(
      [1400, 1380, 1350, 1250, 1100, 950, 850, 700].map((room) =>
        barStage(room, COMPARISON, focusWidth(room)),
      ),
      ["full", "fraction", "pages", "terse", "goto", "countout", "columns", "icons"],
    );
  });

  test("never shows fewer words in a wider bar than in a narrower one", () => {
    for (const needs of [COMPARISON, VIEWER]) {
      for (let room = 100; room < 2000; room += 1) {
        const wider = BAR_STEPS.indexOf(barStage(room + 1, needs, focusWidth(room + 1)));
        const narrower = BAR_STEPS.indexOf(barStage(room, needs, focusWidth(room)));
        assert.ok(wider <= narrower, `at ${room}px`);
      }
    }
  });
});

/**
 * What a comparison's bar needs at its last step, less the box, with none of
 * its groups out, then with the arrows out, then the tools too, then Save as,
 * then the page switch.
 */
const COMPARISON_OUT = [420, 380, 270, 230, 170];

/** A viewer's: it has no arrows, so the arrows out save no room. */
const VIEWER_OUT = [520, 520, 410, 370, 310];

describe("a bar whose filter box has the focus and is out of steps", () => {
  test("keeps all of its groups while the box has its least", () => {
    assert.deepEqual(barOut(700, COMPARISON_OUT), []);
    assert.deepEqual(barOut(420 + FOCUS_LEAST, COMPARISON_OUT), []);
  });

  test("lets its groups go one at a time: the arrows, the tools, Save as, the page switch", () => {
    assert.deepEqual(
      [700, 699, 660, 659, 550, 549, 510, 509, 400].map((room) => barOut(room, COMPARISON_OUT)),
      [
        [],
        ["arrows"],
        ["arrows"],
        ["arrows", "tools"],
        ["arrows", "tools"],
        ["arrows", "tools", "save"],
        ["arrows", "tools", "save"],
        ["arrows", "tools", "save", "pages"],
        ["arrows", "tools", "save", "pages"],
      ],
    );
  });

  test("gives the box at least 280px when its groups' going can", () => {
    for (let room = 450; room < 1000; room += 1) {
      const out = barOut(room, COMPARISON_OUT).length;
      assert.ok(room - COMPARISON_OUT[out]! >= FOCUS_LEAST, `at ${room}px`);
    }
  });

  test("never has more groups out in a wider bar than in a narrower one", () => {
    for (const needs of [COMPARISON_OUT, VIEWER_OUT]) {
      for (let room = 100; room < 1000; room += 1) {
        assert.ok(barOut(room + 1, needs).length <= barOut(room, needs).length, `at ${room}px`);
      }
    }
  });

  test("in a viewer, which has no arrows, lets the tools go first", () => {
    assert.deepEqual(barOut(800, VIEWER_OUT), []);
    assert.deepEqual(barOut(799, VIEWER_OUT), ["tools"]);
    assert.deepEqual(barOut(650, VIEWER_OUT), ["tools", "save"]);
    assert.deepEqual(barOut(589, VIEWER_OUT), ["tools", "save", "pages"]);
  });

  test("keeps all of its groups before it is laid out", () => {
    assert.deepEqual(barOut(0, COMPARISON_OUT), []);
  });
});

describe("whether a bar has reached a step", () => {
  test("is true at that step and at every narrower one, and false before it", () => {
    assert.deepEqual(
      BAR_STEPS.map((step) => barReached(step, "columns")),
      [false, false, false, false, false, false, false, false, true, true],
    );
  });

  test("names, for the style sheet, each step the bar has reached", () => {
    assert.equal(stepsReached("full"), "full");
    assert.equal(stepsReached("pages"), "full fraction pages");
    assert.equal(
      stepsReached("icons"),
      "full fraction pages arrows terse readas goto countout columns icons",
    );
  });
});

describe("the status switch in a narrow bar", () => {
  test("says Differences in full until the counts drop their words", () => {
    assert.deepEqual(
      (["full", "fraction", "pages", "arrows"] as const).map((step) => switchForm(step)),
      ["full", "full", "full", "full"],
    );
  });

  test("says Diffs from the step where the counts drop their words, and keeps its of M part", () => {
    assert.deepEqual(
      (["terse", "readas", "goto", "countout", "columns"] as const).map((step) => switchForm(step)),
      ["short", "short", "short", "short", "short"],
    );
  });

  test("drops its of M part only at the last step", () => {
    assert.equal(switchForm("icons"), "least");
  });

  test("takes the terse step for Diffs where every column is compared", () => {
    // Diffs saves 60px at `terse`, though no count of columns not compared has a short form.
    const diffs = { ...NO_FILTER, terse: 750, readas: 750, goto: 640, countout: 640 };
    assert.equal(barStage(990, diffs, REST), "pages");
    assert.equal(barStage(930, diffs, REST), "terse");
  });

  test("takes the last step where only the of M part gives the room", () => {
    // Dropping *of 12.4M* saves 40px at `icons`.
    const ofM = { ...NO_FILTER, columns: 520, icons: 480 };
    assert.equal(barStage(700, ofM, REST), "columns");
    assert.equal(barStage(690, ofM, REST), "icons");
  });
});

describe("before the bar is laid out", () => {
  test("is drawn full while it has no room to measure", () => {
    // A hidden tab measures nought: the words are not dropped for it.
    assert.equal(barStage(0, COMPARISON, REST), "full");
  });
});
