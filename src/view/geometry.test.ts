/**
 * The column geometry, away from the DOM.
 *
 * The questions only this file can get wrong: *where does column N start* once
 * the columns before it are not all one width, *what width is a drag asking
 * for* when the pointer runs past either end of what a column may be, and
 * *which remembered widths come back* with a layout that has moved on — a
 * running sum and two clamps, which is where off-by-one lives.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  COLUMN,
  NARROWEST,
  around,
  ceiling,
  dragged,
  fitCeiling,
  fitted,
  geometry,
  sized,
  keptWidths,
  rememberedWidths,
  withWidth,
  withoutWidth,
  viewerCeiling,
} from "./geometry.ts";

/** Columns by key, which is all the geometry ever reads of one. */
function keyed(...keys: string[]): Array<{ key: string }> {
  return keys.map((key) => ({ key }));
}

describe("where each column sits", () => {
  test("puts every untouched column at the default width", () => {
    const laid = geometry(keyed("a", "b", "c"), {});
    assert.deepEqual(laid.widths, [COLUMN, COLUMN, COLUMN]);
    assert.deepEqual(laid.lefts, [0, COLUMN, 2 * COLUMN]);
    assert.equal(laid.total, 3 * COLUMN);
  });

  test("moves only the columns after a resized one", () => {
    const laid = geometry(keyed("a", "b", "c"), { b: 300 });
    assert.deepEqual(laid.widths, [COLUMN, 300, COLUMN]);
    assert.deepEqual(laid.lefts, [0, COLUMN, COLUMN + 300]);
    assert.equal(laid.total, 2 * COLUMN + 300);
  });

  test("finds a width by the column's key, wherever the column has moved to", () => {
    // A pinned column comes to the front and its width comes with it.
    const laid = geometry(keyed("c", "a", "b"), { c: 60 });
    assert.deepEqual(laid.lefts, [0, 60, 60 + COLUMN]);
  });

  test("is nothing wide when there are no columns", () => {
    assert.deepEqual(geometry([], { a: 300 }), {
      widths: [],
      lefts: [],
      total: 0,
    });
  });
});

describe("the width a drag is asking for", () => {
  test("follows the pointer from where the edge was grabbed", () => {
    assert.equal(dragged(COLUMN, 500, 560, 1000), COLUMN + 60);
    assert.equal(dragged(COLUMN, 500, 440, 1000), COLUMN - 60);
  });

  test("is refused below the narrow floor, so a column is never dragged shut", () => {
    assert.equal(dragged(COLUMN, 500, -5000, 1000), NARROWEST);
  });

  test("is refused above the ceiling", () => {
    assert.equal(dragged(COLUMN, 500, 5000, 1000), 1000);
  });

  test("is refused below what the column's roles need", () => {
    assert.equal(dragged(COLUMN, 500, -5000, 1000, 84), 84);
  });

  test("keeps the floor when the pane has no room above it", () => {
    // A ceiling under the floor is a pane too narrow to give the column
    // anything, and a column of no width is one the user cannot grab again.
    assert.equal(dragged(COLUMN, 500, 5000, 10), NARROWEST);
  });
});

describe("the width a column opens at", () => {
  test("is its widest value with the room the cell spends around it", () => {
    assert.equal(fitted(60, [90, 210, 130], 16, 1000), 226);
  });

  test("is decided by pixels and not by which value had the most characters", () => {
    // The engine sends `iiiii` before `WWW`; the view measured them.
    const iiiii = 20;
    const WWW = 36;
    assert.equal(fitted(0, [iiiii, WWW], 16, 1000), WWW + 16);
  });

  test("is never narrower than its header, which is already padded as drawn", () => {
    assert.equal(fitted(120, [8], 16, 1000), 120);
  });

  test("is as wide as its header when the column has no values at all", () => {
    assert.equal(fitted(120, [], 16, 1000), 120);
  });

  test("is held under the ceiling however long a value is", () => {
    assert.equal(fitted(120, [5000], 16, 1000), 1000);
  });

  test("is held at the narrow floor, however little the column holds", () => {
    assert.equal(fitted(10, [4], 16, 1000), NARROWEST);
  });

  test("keeps the floor when the pane has no room above it", () => {
    assert.equal(fitted(120, [300], 16, 10), NARROWEST);
  });

  test("is a whole number of pixels, so a value measured at a fraction is not clipped", () => {
    assert.equal(fitted(0, [100.2], 16, 1000), 117);
  });
});

describe("the room a cell spends on anything but its text", () => {
  test("is its padding and the rule down its edge", () => {
    // The grid rules every value cell down its right edge, and a fit that
    // counted only the padding left the longest value a pixel short — which a
    // cell showing an ellipsis turns into a word or two lost.
    assert.equal(
      around({
        paddingLeft: "8px",
        paddingRight: "8px",
        borderLeftWidth: "0px",
        borderRightWidth: "1px",
      }),
      17,
    );
  });

  test("is nothing where nothing stands between the cell and its text", () => {
    assert.equal(
      around({
        paddingLeft: "0px",
        paddingRight: "0px",
        borderLeftWidth: "0px",
        borderRightWidth: "0px",
      }),
      0,
    );
  });
});

describe("the widest a column may be fitted", () => {
  test("is the drag's ceiling for a column that scrolls", () => {
    assert.equal(fitCeiling(1000, false, 3), ceiling(1000, 0));
  });

  test("is shared across the pinned run, so the run still leaves a column of grid", () => {
    assert.equal(fitCeiling(1000, true, 2), Math.floor((1000 - COLUMN) / 2));
    assert.ok(2 * fitCeiling(1000, true, 2) <= 1000 - COLUMN);
  });

  test("a viewer fits any one column to at most half its available grid width", () => {
    assert.equal(fitCeiling(1000, false, 0, true), 500);
    assert.equal(fitCeiling(1000, true, 3, true), 500);
  });
});

describe("the width a column is drawn at", () => {
  test("is the fitted width for a column the user has not sized", () => {
    assert.deepEqual(geometry(keyed("a", "b"), sized({ a: 60, b: 90 }, {})).widths, [60, 90]);
  });

  test("is the width the user dragged to, whatever the fit says", () => {
    assert.deepEqual(sized({ a: 60, b: 90 }, { b: 300 }), { a: 60, b: 300 });
  });

  test("is the fitted width again once the user's width is forgotten", () => {
    const fits = { a: 60 };
    assert.deepEqual(sized(fits, withoutWidth({ a: 300 }, "a")), { a: 60 });
  });

  test("is the default for a column with no fit and no width", () => {
    assert.deepEqual(geometry(keyed("a"), sized({}, {})).widths, [COLUMN]);
  });

  test("is never narrower than its header's roles and ⋮ need, whatever the fit", () => {
    // A pin put on a column fitted to a short name widens it to show the pin.
    assert.deepEqual(sized({ a: 60, b: 90 }, {}, { a: 84 }), { a: 84, b: 90 });
  });

  test("is never narrower than its roles need, whatever the user dragged to", () => {
    assert.deepEqual(sized({}, { a: 50 }, { a: 84 }), { a: 84 });
  });

  test("keeps a width already wide enough for its roles", () => {
    assert.deepEqual(sized({ a: 60 }, { a: 300 }, { a: 84 }), { a: 300 });
  });

  test("holds the default above a floor for a column with no fit and no width", () => {
    assert.deepEqual(geometry(keyed("a"), sized({}, {}, { a: 84 })).widths, [COLUMN]);
  });

  test("caps a remembered width at the viewer maximum, unless its header needs more", () => {
    assert.deepEqual(sized({ a: 60, b: 90 }, { b: 900 }, { a: 40 }, 500), {
      a: 60,
      b: 500,
    });
    assert.deepEqual(sized({}, { a: 900 }, { a: 520 }, 500), { a: 520 });
  });
});

describe("the widest a column may be", () => {
  test("leaves roughly one column of grid beside it", () => {
    assert.equal(ceiling(1000, 0), 1000 - COLUMN);
  });

  test("leaves that column beside the rest of the pinned run too", () => {
    assert.equal(ceiling(1000, 200), 1000 - 200 - COLUMN);
  });

  test("gives a viewer column at most half the available grid width", () => {
    assert.equal(viewerCeiling(1001), 500);
  });
});

describe("setting and clearing a width", () => {
  test("sets that column's width and no other's", () => {
    assert.deepEqual(withWidth({ a: 60 }, "b", 300), { a: 60, b: 300 });
  });

  test("returns a column to the default by forgetting it", () => {
    assert.deepEqual(withoutWidth({ a: 60, b: 300 }, "b"), { a: 60 });
  });

  test("never changes the widths it was given", () => {
    const held = { a: 60 };
    withWidth(held, "a", 90);
    withoutWidth(held, "a");
    assert.deepEqual(held, { a: 60 });
  });
});

describe("the widths that come back with a layout", () => {
  test("keeps a width for a column the layout still has", () => {
    assert.deepEqual(keptWidths(keyed("a", "b"), { b: 300 }), { b: 300 });
  });

  test("drops a width for a column the layout does not have", () => {
    assert.deepEqual(keptWidths(keyed("a", "b"), { b: 300, gone: 90 }), {
      b: 300,
    });
  });
});

describe("the widths the host remembered", () => {
  test("are the ones the user last dragged to", () => {
    assert.deepEqual(rememberedWidths({ a: 60, b: 300 }), { a: 60, b: 300 });
  });

  test("are none when nothing has been remembered", () => {
    assert.deepEqual(rememberedWidths(undefined), {});
    assert.deepEqual(rememberedWidths(null), {});
    assert.deepEqual(rememberedWidths([300]), {});
    assert.deepEqual(rememberedWidths("a"), {});
  });

  test("skip a malformed width rather than drawing a column shut", () => {
    assert.deepEqual(
      rememberedWidths({
        a: 60,
        b: "300",
        c: Number.NaN,
        d: 0,
        e: -4,
        f: Infinity,
      }),
      { a: 60 },
    );
  });

  test("hold a width under the floor at the floor", () => {
    assert.deepEqual(rememberedWidths({ a: 3 }), { a: NARROWEST });
  });
});
