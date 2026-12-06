/**
 * Which of a workbook's [[sheet tabs]] the strip shows, and which of its arrows
 * are enabled, from the tabs' measured widths and the room the foot leaves them.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { scrolledTo, strip, tabKey } from "./strip.ts";

const ARROW = 20;
/** Five tabs of 50 each: 250 in all. */
const FIVE = [50, 50, 50, 50, 50];

describe("the sheet tabs' strip", () => {
  test("shows every tab and no arrow when they all fit", () => {
    assert.deepEqual(strip(FIVE, ARROW, 250, 0), {
      first: 0,
      end: 5,
      arrows: false,
      before: false,
      after: false,
      squeezed: false,
    });
  });

  test("starts at the first tab when they all fit, however it was scrolled", () => {
    assert.deepEqual(strip(FIVE, ARROW, 400, 3), {
      first: 0,
      end: 5,
      arrows: false,
      before: false,
      after: false,
      squeezed: false,
    });
  });

  test("cut off, draws both arrows, the one before disabled at the first tab", () => {
    // 160 less both arrows is 120: two tabs of 50.
    assert.deepEqual(strip(FIVE, ARROW, 160, 0), {
      first: 0,
      end: 2,
      arrows: true,
      before: false,
      after: true,
      squeezed: false,
    });
  });

  test("scrolled to its middle, has both arrows enabled", () => {
    assert.deepEqual(strip(FIVE, ARROW, 160, 1), {
      first: 1,
      end: 3,
      arrows: true,
      before: true,
      after: true,
      squeezed: false,
    });
  });

  test("scrolled to its end, draws both arrows, the one after disabled", () => {
    assert.deepEqual(strip(FIVE, ARROW, 160, 3), {
      first: 3,
      end: 5,
      arrows: true,
      before: true,
      after: false,
      squeezed: false,
    });
  });

  test("keeps the same room for its tabs at each place it scrolls to", () => {
    // Different widths: 120 between the arrows holds 70 and 40, then 40 and 60, then 60 and 30.
    const widths = [70, 40, 60, 30];
    assert.deepEqual(
      [0, 1, 2].map((first) => strip(widths, ARROW, 160, first)),
      [
        { first: 0, end: 2, arrows: true, before: false, after: true, squeezed: false },
        { first: 1, end: 3, arrows: true, before: true, after: true, squeezed: false },
        { first: 2, end: 4, arrows: true, before: true, after: false, squeezed: false },
      ],
    );
  });

  test("scrolls last to where the rest fit between both arrows", () => {
    // 170 holds the last three after the arrow before alone, but not between both.
    assert.deepEqual(strip(FIVE, ARROW, 170, 2), {
      first: 2,
      end: 4,
      arrows: true,
      before: true,
      after: true,
      squeezed: false,
    });
    assert.equal(strip(FIVE, ARROW, 170, 9).first, 3);
  });

  test("never scrolls past its last tab", () => {
    assert.deepEqual(strip(FIVE, ARROW, 160, 4), strip(FIVE, ARROW, 160, 3));
    assert.deepEqual(strip(FIVE, ARROW, 160, 9), strip(FIVE, ARROW, 160, 3));
  });

  test("never scrolls before its first tab", () => {
    assert.deepEqual(strip(FIVE, ARROW, 160, -2), strip(FIVE, ARROW, 160, 0));
  });

  test("with no room for one whole tab, shows the first squeezed between both arrows", () => {
    assert.deepEqual(strip(FIVE, ARROW, 60, 0), {
      first: 0,
      end: 1,
      arrows: true,
      before: false,
      after: true,
      squeezed: true,
    });
  });

  test("with no room for one whole tab, shows the one scrolled to, squeezed", () => {
    assert.deepEqual(strip(FIVE, ARROW, 60, 2), {
      first: 2,
      end: 3,
      arrows: true,
      before: true,
      after: true,
      squeezed: true,
    });
  });

  test("with no room for one whole tab, shows the last squeezed, the arrow after disabled", () => {
    assert.deepEqual(strip(FIVE, ARROW, 60, 4), {
      first: 4,
      end: 5,
      arrows: true,
      before: true,
      after: false,
      squeezed: true,
    });
  });

  test("one sheet's tab, where it fits, with no arrows", () => {
    assert.deepEqual(strip([80], ARROW, 200, 0), {
      first: 0,
      end: 1,
      arrows: false,
      before: false,
      after: false,
      squeezed: false,
    });
  });

  test("one sheet's tab, squeezed where it does not fit, with no arrows", () => {
    assert.deepEqual(strip([80], ARROW, 40, 0), {
      first: 0,
      end: 1,
      arrows: false,
      before: false,
      after: false,
      squeezed: true,
    });
  });

  test("no sheets is no tabs", () => {
    assert.deepEqual(strip([], ARROW, 200, 0), {
      first: 0,
      end: 0,
      arrows: false,
      before: false,
      after: false,
      squeezed: false,
    });
  });
});

describe("scrolling the strip to a sheet", () => {
  test("stays where it is when the sheet is in view", () => {
    assert.equal(scrolledTo(FIVE, ARROW, 160, 1, 2), 1);
  });

  test("brings a sheet past the end into view as the last tab shown, moving as little as it can", () => {
    // From the start, the fourth tab is in view from the third on: both arrows, two tabs.
    assert.equal(scrolledTo(FIVE, ARROW, 160, 0, 3), 2);
  });

  test("brings the last sheet into view at the end", () => {
    assert.equal(scrolledTo(FIVE, ARROW, 160, 0, 4), 3);
  });

  test("brings a sheet before the start into view as the first tab shown", () => {
    assert.equal(scrolledTo(FIVE, ARROW, 160, 3, 1), 1);
  });

  test("with no room for one whole tab, scrolls to the sheet itself", () => {
    assert.equal(scrolledTo(FIVE, ARROW, 60, 0, 3), 3);
  });

  test("starts at the first tab when they all fit", () => {
    assert.equal(scrolledTo(FIVE, ARROW, 400, 3, 4), 0);
  });

  test("brings the last sheet into view where the rest fit between both arrows", () => {
    assert.equal(scrolledTo(FIVE, ARROW, 170, 0, 4), 3);
  });

  test("goes back from past the last tab", () => {
    assert.equal(scrolledTo(FIVE, ARROW, 160, 9, 4), 3);
  });
});

describe("the keys along the strip", () => {
  test("move a tab either way, stopping at the ends", () => {
    assert.equal(tabKey("ArrowRight", 1, 5), 2);
    assert.equal(tabKey("ArrowLeft", 1, 5), 0);
    assert.equal(tabKey("ArrowRight", 4, 5), 4);
    assert.equal(tabKey("ArrowLeft", 0, 5), 0);
  });

  test("go to the first and the last with Home and End", () => {
    assert.equal(tabKey("Home", 3, 5), 0);
    assert.equal(tabKey("End", 0, 5), 4);
  });

  test("leave any other key alone", () => {
    assert.equal(tabKey("Enter", 2, 5), undefined);
    assert.equal(tabKey("a", 2, 5), undefined);
  });
});
