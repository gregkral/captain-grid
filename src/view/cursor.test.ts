/**
 * The difference cursor's arithmetic, away from the DOM and the engine.
 *
 * The questions only this file can get wrong: *where does a seek start from*
 * when the user has not moved the cursor yet, *how far does the grid scroll* to
 * put a difference on screen, and *how much of the shared sideways offset does
 * each pane take* when one side runs out of columns before the other. The
 * engine settles which row is next (`Comparison.seek`); nothing here re-decides
 * that.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  movedByUser,
  onScreen,
  pinned,
  putAt,
  spread,
  travel,
  revealLeft,
  revealTop,
  stepTop,
  seekFrom,
  sharedColumn,
  openWays,
} from "./cursor.ts";
import { geometry } from "./geometry.ts";

/** `count` columns keyed `c0`, `c1`, … */
function keys(count: number): Array<{ key: string }> {
  return Array.from({ length: count }, (_, index) => ({ key: `c${index}` }));
}

describe("which ways an arrow finds a difference", () => {
  test("with the cursor on screen, both ways between the first and the last", () => {
    assert.deepEqual(openWays({ before: 2, of: 26 }, true), { previous: true, next: true });
  });

  test("has nothing before the first difference and nothing after the last", () => {
    // The cursor stops rather than wrapping (ADR-0012), so the arrow that
    // would wrap is the one that is off.
    assert.deepEqual(openWays({ before: 0, of: 26 }, true), { previous: false, next: true });
    assert.deepEqual(openWays({ before: 25, of: 26 }, true), { previous: true, next: false });
  });

  test("without the cursor on screen, next goes to the difference at the top", () => {
    // A click on the map puts a band's first difference at the top of the
    // screen, and next goes to it.
    assert.deepEqual(openWays({ before: 2, of: 26 }, false), { previous: true, next: true });
  });

  test("scrolled past the last difference, only previous is left", () => {
    assert.deepEqual(openWays({ before: 26, of: 26 }, false), { previous: true, next: false });
  });

  test("scrolled above the first difference, can only go forward", () => {
    assert.deepEqual(openWays({ before: 0, of: 26 }, false), { previous: false, next: true });
  });

  test("with no differences at all, goes nowhere", () => {
    assert.deepEqual(openWays({ before: 0, of: 0 }, false), { previous: false, next: false });
  });
});

describe("where a seek starts from", () => {
  test("is the cursor itself once the user has moved it", () => {
    assert.equal(seekFrom(7, 100, "next"), 7);
    assert.equal(seekFrom(7, 100, "previous"), 7);
  });

  test("finds a difference sitting at the top of the viewport, going forward", () => {
    // `seek` is exclusive, so starting at the top row would skip it — and the
    // row the user is looking at is the one they mean by "the next one".
    assert.equal(seekFrom(undefined, 40, "next"), 39);
  });

  test("finds the last difference above the viewport, going back", () => {
    assert.equal(seekFrom(undefined, 40, "previous"), 40);
  });

  test("starts before the first row when the grid is at the top", () => {
    assert.equal(seekFrom(undefined, 0, "next"), -1);
  });
});

describe("scrolling a row stepped onto into view", () => {
  test("leaves the grid alone when the row is already on screen", () => {
    assert.equal(stepTop(12 * 24, 200, 240, 24), 200);
  });

  test("scrolls just far enough to show a row under the bottom edge", () => {
    // Row 18 runs 432..456 and the viewport ends at 440: it moves up 16 pixels.
    assert.equal(stepTop(18 * 24, 200, 240, 24), 456 - 240);
  });

  test("puts a row above the viewport at its top", () => {
    assert.equal(stepTop(7 * 24, 200, 240, 24), 7 * 24);
  });
});

describe("scrolling a difference into view", () => {
  test("leaves the grid alone when the row is already on screen", () => {
    assert.equal(revealTop(12 * 24, 200, 240, 24), 200);
  });

  test("counts a row hidden under the bottom edge as off screen", () => {
    // Row 18 runs 432..456; the viewport ends at 440, so its last eight pixels
    // are under the edge. Scrolling to it is a scroll, not a no-op.
    assert.equal(revealTop(18 * 24, 200, 240, 24), 18 * 24 - 72);
  });

  test("puts a row far below the viewport a third of the way down", () => {
    assert.equal(revealTop(1000 * 24, 0, 240, 24), 1000 * 24 - 72);
  });

  test("never scrolls past the top of the comparison", () => {
    assert.equal(revealTop(1 * 24, 2400, 240, 24), 0);
  });

  test("counts a row under the wrapped filter box as off screen", () => {
    // The box covers the top 60px: 200..260. Row 9 runs 216..240, under it.
    // It lands a third of the way down the 180px left under the box: 52px down.
    assert.equal(revealTop(9 * 24, 200, 240, 24, 60), 9 * 24 - 60 - 52);
  });

  test("leaves the grid alone for a row whole below the wrapped box", () => {
    assert.equal(revealTop(12 * 24, 200, 240, 24, 60), 200);
  });
});

describe("whether a row is on screen", () => {
  test("a row drawn whole inside the viewport is", () => {
    assert.equal(onScreen(12 * 24, 200, 240, 24), true);
  });

  test("a row clipped by the bottom edge is not", () => {
    assert.equal(onScreen(18 * 24, 200, 240, 24), false);
  });

  test("a row above the top edge is not", () => {
    assert.equal(onScreen(7 * 24, 200, 240, 24), false);
  });

  test("the row flush with the top edge is", () => {
    assert.equal(onScreen(10 * 24, 240, 240, 24), true);
  });
});

describe("scrolling a difference into view sideways", () => {
  /** `count` columns all at the default width. */
  const even = (count: number) => geometry(keys(count), {});

  test("leaves a side alone when the column is already whole on screen", () => {
    assert.equal(revealLeft(2, 148, 600, even(12)), 148);
  });

  test("brings a column off the right edge to the right edge", () => {
    // Column 9 runs 1332..1480; the pane shows 296..888, so it lands flush
    // with the right edge rather than jumping the column to the left one.
    assert.equal(revealLeft(9, 296, 592, even(12)), 10 * 148 - 592);
  });

  test("brings a column off the left edge to the left edge", () => {
    assert.equal(revealLeft(1, 600, 592, even(12)), 148);
  });

  test("left-aligns a column wider than the pane", () => {
    assert.equal(revealLeft(3, 0, 100, even(12)), 3 * 148);
  });

  test("never scrolls past the first column", () => {
    assert.equal(revealLeft(0, 900, 592, even(12)), 0);
  });

  test("finds a column's edges through the widths before it", () => {
    // c0 is 40 wide and c1 is 400, so c2 runs 440..588 and c3 588..736.
    const mixed = geometry(keys(6), { c0: 40, c1: 400 });
    assert.equal(revealLeft(2, 0, 500, mixed), 588 - 500);
    assert.equal(revealLeft(3, 0, 500, mixed), 736 - 500);
    assert.equal(revealLeft(1, 300, 500, mixed), 40);
    assert.equal(revealLeft(2, 300, 500, mixed), 300);
  });

  test("brings a widened column off the right edge to the right edge while it fits", () => {
    const wide = geometry(keys(4), { c2: 450 });
    // c2 runs 296..746 in a pane of 500 showing 0..500.
    assert.equal(revealLeft(2, 0, 500, wide), 746 - 500);
  });
});

describe("the offset the two panes share", () => {
  test("is the offset itself while both sides have that much to give", () => {
    assert.equal(pinned(600, 1200), 600);
  });

  test("pins a side at its own end rather than showing blank space beyond it", () => {
    assert.equal(pinned(3000, 1000), 1000);
  });

  test("is the end itself for the side that is exactly at it", () => {
    assert.equal(pinned(1000, 1000), 1000);
  });

  test("brings a pinned side off its end at the offset it left, and no sooner", () => {
    // The offset is held apart from either side, so the wider side walking back
    // from 3000 leaves the narrower one at 1000 until it drops below that.
    assert.equal(pinned(1200, 1000), 1000);
    assert.equal(pinned(900, 1000), 900);
  });

  test("never scrolls a side with nothing to scroll", () => {
    assert.equal(pinned(800, 0), 0);
    assert.equal(pinned(-40, 1000), 0);
  });
});

describe("two sides that share one sideways offset", () => {
  /** A side that scrolls sideways, at `scrollLeft`. */
  function side(scrollLeft: number, scrollWidth = 3000, clientWidth = 1000) {
    return { scrollLeft, scrollWidth, clientWidth };
  }

  test("a side's travel is its content's width, less its room", () => {
    assert.equal(travel(side(0, 3000, 1000)), 2000);
  });

  test("a side whose content fits its room has no travel", () => {
    assert.equal(travel(side(0, 800, 1000)), 0);
  });

  test("keeps the offset inside what the wider side can reach", () => {
    assert.deepEqual(spread(5000, [2000, 600]), { offset: 2000, lefts: [2000, 600] });
  });

  test("holds the narrower side at its end while the wider side moves further", () => {
    assert.deepEqual(spread(1200, [2000, 600]), { offset: 1200, lefts: [1200, 600] });
  });

  test("a side at the place the offset puts it was not moved by the user", () => {
    assert.equal(movedByUser(side(1200), 1200), false);
  });

  test("a side held at its end was not moved by the user", () => {
    assert.equal(movedByUser(side(600, 1600, 1000), 1200), false);
  });

  test("a side away from the place the offset puts it was moved by the user", () => {
    assert.equal(movedByUser(side(400, 1600, 1000), 1200), true);
  });

  test("moves a side that is somewhere else to its place", () => {
    const one = side(100);
    putAt(one, 700);
    assert.equal(one.scrollLeft, 700);
  });

  test("does not write to a side that is already at its place", () => {
    // A side the user is dragging is not written to mid-drag.
    const one = side(700.4);
    putAt(one, 700);
    assert.equal(one.scrollLeft, 700.4);
  });
});

describe("the column one shared move reveals", () => {
  test("is the column when only one side holds the difference", () => {
    assert.equal(sharedColumn(4, undefined), 4);
    assert.equal(sharedColumn(undefined, 4), 4);
  });

  test("is the column both sides name, when they name the same one", () => {
    assert.equal(sharedColumn(9, 9), 9);
  });

  test("is the further of the two, so the side that holds it is the one revealed", () => {
    assert.equal(sharedColumn(2, 40), 40);
  });

  test("is nothing when neither side has a column to aim at", () => {
    assert.equal(sharedColumn(undefined, undefined), undefined);
  });
});
