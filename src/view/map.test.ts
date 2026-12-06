/**
 * The difference map's geometry, away from the DOM.
 *
 * The questions only this file can get wrong: *how many bands does a rail this
 * tall ask for*, *which row is the user pointing at* when they click two thirds
 * of the way down half a million of them, and *where does the viewport box go*
 * when the screenful it stands for is a thousandth of the rail's height. Every
 * one of them is a division that rounds, and a rounding that is out by one is
 * invisible on screen and wrong at the ends — which is where a user checks it.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  alignmentAt,
  band,
  bandAt,
  bandLabel,
  drawnBand,
  bucketsFor,
  empty,
  laneFor,
  LEAST_BOX,
  MARK,
  MARGIN,
  markFor,
  statusesAt,
  viewportBoxFor,
  worthDrawing,
} from "./map.ts";
import type { DifferenceMap } from "./messages.ts";

function drawn(of: Partial<DifferenceMap>): DifferenceMap {
  const buckets = of.buckets ?? 4;
  const zero = (): number[] => Array.from({ length: buckets }, () => 0);
  const none = (): null[] => Array.from({ length: buckets }, () => null);
  return {
    buckets,
    rows: of.rows ?? 100,
    changed: of.changed ?? zero(),
    added: of.added ?? zero(),
    removed: of.removed ?? zero(),
    first: of.first ?? none(),
    last: of.last ?? none(),
  };
}

describe("how many bands a rail asks for", () => {
  test("is the rail's height in bands, so a taller window is a finer map", () => {
    assert.equal(bucketsFor(300), 100);
    assert.equal(bucketsFor(600), 200);
  });

  test("is at least one, so a rail with no height still asks a question", () => {
    // The view does not ask for a map before it knows its height, and a map of
    // no buckets is not a question the engine answers.
    assert.equal(bucketsFor(0), 1);
    assert.equal(bucketsFor(-5), 1);
  });
});

describe("where one band is drawn", () => {
  test("divides the rail evenly", () => {
    assert.deepEqual(band(0, 4, 400), { top: 0, height: 100 });
    assert.deepEqual(band(3, 4, 400), { top: 300, height: 100 });
  });

  test("leaves no gap between two bands that do not divide evenly", () => {
    // 10 bands over 303 pixels: each is 30 or 31, and the next one starts
    // exactly where the last ended. A gap here reads as a band with nothing in
    // it, which is the one thing the rail must never say by accident.
    let expected = 0;
    for (let at = 0; at < 10; at += 1) {
      const drawnBand = band(at, 10, 303);
      assert.equal(drawnBand.top, expected);
      expected = drawnBand.top + drawnBand.height;
    }
    assert.equal(expected, 303);
  });

  test("is never shorter than a pixel", () => {
    assert.equal(band(0, 400, 100).height, 1);
  });
});

describe("where a band with something in it is drawn, at least", () => {
  test("is tall enough to see and click for one row in 900,000", () => {
    // The review's case: a rail of 600 pixels asks for 200 bands, so one
    // differing row in 900,000 fell in a band three pixels tall.
    const buckets = bucketsFor(600);
    const bucket = Math.floor((450_000 / 900_000) * buckets);
    assert.equal(band(bucket, buckets, 600).height, 3);
    assert.equal(drawnBand(bucket, buckets, 600).height, LEAST_BOX);
  });

  test("is centred on the rows it holds", () => {
    // Band 40 of 100 over 300 pixels is 120–122; drawn six tall about its middle, 119–124.
    assert.deepEqual(drawnBand(40, 100, 300), { top: 119, height: LEAST_BOX });
  });

  test("keeps its own height when that is already enough", () => {
    assert.deepEqual(drawnBand(1, 4, 400), { top: 100, height: 100 });
  });

  test("stays inside the rail at both ends", () => {
    assert.deepEqual(drawnBand(0, 100, 300), { top: 0, height: LEAST_BOX });
    assert.deepEqual(drawnBand(99, 100, 300), {
      top: 300 - LEAST_BOX,
      height: LEAST_BOX,
    });
  });
});

describe("what one band has to say", () => {
  test("names the statuses it holds and no others", () => {
    const map = drawn({
      buckets: 3,
      changed: [2, 0, 0],
      added: [0, 0, 1],
      removed: [1, 0, 0],
    });
    assert.deepEqual(statusesAt(map, 0), ["changed", "removed"]);
    assert.deepEqual(statusesAt(map, 1), []);
    assert.deepEqual(statusesAt(map, 2), ["added"]);
  });

  test("says nothing about a band the map does not have", () => {
    assert.deepEqual(statusesAt(drawn({ buckets: 2 }), 7), []);
  });
});

describe("where one status's lane sits across the rail", () => {
  test("gives each of the three its own share, in the order they are drawn", () => {
    assert.deepEqual(laneFor("changed"), { left: 0, width: 100 / 3 });
    assert.deepEqual(laneFor("removed"), { left: 200 / 3, width: 100 / 3 });
  });

  test("tiles the width exactly, so the three read as one band", () => {
    const last = laneFor("removed");
    assert.equal(last.left + last.width, 100);
  });
});

describe("the row a click on the rail names", () => {
  test("is the one that part of the file holds", () => {
    assert.equal(alignmentAt(0, 400, 1000), 0);
    assert.equal(alignmentAt(200, 400, 1000), 500);
  });

  test("is the last row at the very bottom, rather than one past the end", () => {
    assert.equal(alignmentAt(400, 400, 1000), 999);
    assert.equal(alignmentAt(4000, 400, 1000), 999);
  });

  test("is the first row above the top", () => {
    assert.equal(alignmentAt(-40, 400, 1000), 0);
  });

  test("is the top of a comparison with no rows to point at", () => {
    assert.equal(alignmentAt(200, 400, 0), 0);
    assert.equal(alignmentAt(200, 0, 1000), 0);
  });
});

describe("the viewport drawn on the rail", () => {
  const unclipped = { top: 0, bottom: 0 };
  const screen = (from: number, count: number): number[] =>
    Array.from({ length: count }, (_, index) => from + index);

  test("covers the part of the alignment the user is looking at", () => {
    assert.deepEqual(viewportBoxFor(screen(0, 100), unclipped, undefined, 1000, 400, 0), {
      top: 0,
      height: 40,
    });
    assert.deepEqual(viewportBoxFor(screen(500, 100), unclipped, undefined, 1000, 400, 0), {
      top: 200,
      height: 40,
    });
  });

  test("moves with the scroll a pixel at a time, not a row or a band at a time", () => {
    // A hundred rows over four hundred pixels: half a row scrolled off is two
    // pixels, and the box follows it.
    const scrolled = viewportBoxFor(
      screen(50, 11),
      { top: 0.5, bottom: 0.5 },
      undefined,
      100,
      400,
      0,
    );
    assert.deepEqual(scrolled, { top: 202, height: 40 });
  });

  test("is the same height at every scroll position", () => {
    // A screen of 18.4 rows scrolled through one row, twenty steps at a time:
    // the box must not change size on the way.
    const heights = (from: number, rows: number): number[] =>
      Array.from({ length: 20 }, (_, step) => {
        const offset = step / 20;
        const shown = offset + 18.4 > 19 ? 20 : 19;
        const clip = { top: offset, bottom: shown - offset - 18.4 };
        return viewportBoxFor(screen(from, shown), clip, undefined, rows, 330, 0)!.height;
      });
    assert.deepEqual([...new Set(heights(4000, 10_000))], [LEAST_BOX]);
    const tall = new Set(heights(40, 200));
    assert.equal(tall.size, 1, `a screenful drew heights ${[...tall].join(", ")}`);
  });

  test("is visible even when a screenful is a thousandth of the file, centred on it", () => {
    const box = viewportBoxFor(screen(250_000, 40), unclipped, undefined, 500_000, 400, 0);
    assert.deepEqual(box, { top: 200 - LEAST_BOX / 2, height: LEAST_BOX });
  });

  test("stays inside the rail at both ends of the file, the same size as anywhere else", () => {
    assert.deepEqual(viewportBoxFor([0], unclipped, undefined, 100_000, 400, 0), {
      top: 0,
      height: LEAST_BOX,
    });
    assert.deepEqual(viewportBoxFor([99_999], unclipped, undefined, 100_000, 400, 0), {
      top: 400 - LEAST_BOX,
      height: LEAST_BOX,
    });
  });

  test("stays inside the rail when its height is a half pixel", () => {
    // Thirteen rows of two hundred over a hundred pixels is a box 6.5 tall:
    // rounded separately, top and height both went up and ran a pixel over.
    const box = viewportBoxFor(screen(187, 13), unclipped, undefined, 200, 100, 0);
    assert.ok(box && box.top + box.height <= 100, JSON.stringify(box));
  });

  test("counts a row that has not arrived as the one it will be", () => {
    // A fast scroll puts placeholders on screen before their rows: the box is
    // where the screen is, not over the few rows that happen to be in.
    const arriving = [undefined, undefined, 502, 503, undefined, 505, undefined];
    assert.deepEqual(
      viewportBoxFor(arriving, unclipped, undefined, 1000, 400, 0),
      viewportBoxFor(screen(500, 7), unclipped, undefined, 1000, 400, 0),
    );
  });

  test("is nothing when no row on screen is known, or there is no alignment", () => {
    assert.equal(viewportBoxFor([], unclipped, undefined, 1000, 400, 0), undefined);
    assert.equal(
      viewportBoxFor([undefined, undefined], unclipped, undefined, 1000, 400, 0),
      undefined,
    );
    assert.equal(viewportBoxFor(["marker"], unclipped, undefined, 1000, 400, 0), undefined);
    assert.equal(viewportBoxFor([3], unclipped, undefined, 0, 400, 0), undefined);
  });
});

describe("the viewport drawn on the rail, across the collapsed runs on screen", () => {
  // Rows 10-23, a marker for seven hundred thousand unchanged rows, then two
  // more: the user is looking at sixteen rows, not at the unclipped file.
  const split = [
    ...Array.from({ length: 14 }, (_, index) => 10 + index),
    "marker" as const,
    709_973,
    709_974,
  ];
  const rows = 904_288;
  const unclipped = { top: 0, bottom: 0 };

  test("leaves out the rows a collapsed run on screen hides", () => {
    const box = viewportBoxFor(split, unclipped, undefined, rows, 400, 0);
    assert.deepEqual(box, { top: 0, height: LEAST_BOX });
  });

  test("is over the stretch holding the row the user went to, when it is on screen", () => {
    // A click on the band at the end of the file scrolls as far as it can,
    // which leaves the stretch above it at the top of the screen: the box is
    // where the user asked to go, not where the scroll stopped.
    const box = viewportBoxFor(split, unclipped, 709_974, rows, 400, 0);
    const at = (709_974 / rows) * 400;
    assert.equal(box?.top, Math.round(at - LEAST_BOX / 2), JSON.stringify(box));
  });

  test("falls back to the top stretch when the row the user went to is off screen", () => {
    const box = viewportBoxFor(split, unclipped, 800_000, rows, 400, 0);
    assert.equal(box?.top, 0, JSON.stringify(box));
  });

  test("is over the bottom stretch once the scroll has reached the end", () => {
    // Scrolled all the way down, a scrollbar's thumb is at the bottom of its
    // track, and a box left over the rows at the top of the screen says the
    // user is near the start of a file whose end they are looking at.
    const box = viewportBoxFor(split, unclipped, undefined, rows, 400, 1);
    const at = (709_974 / rows) * 400;
    assert.equal(box?.top, Math.round(at - LEAST_BOX / 2), JSON.stringify(box));
  });

  test("moves from the top stretch to the bottom one as the scroll goes down", () => {
    // Fourteen rows above the marker and two below: the box crosses once the
    // scroll is far enough down that the line it follows is past the marker.
    const tops = [0, 0.5, 0.9, 1].map(
      (through) => viewportBoxFor(split, unclipped, undefined, rows, 400, through)!.top,
    );
    assert.deepEqual(
      tops.map((top) => top > 200),
      [false, false, true, true],
    );
  });

  test("does not guess a placeholder's row across a marker", () => {
    const box = viewportBoxFor([10, 11, "marker", undefined], unclipped, undefined, rows, 400, 0);
    assert.equal(box?.top, 0, JSON.stringify(box));
  });

  test("covers stretches too close for the rail to tell apart", () => {
    // Three hidden rows of half a million are a hundredth of a pixel, and a
    // box over only one of two touching stretches says nothing different.
    const onScreen = [
      ...Array.from({ length: 10 }, (_, index) => 1000 + index),
      "marker" as const,
      1013,
      1014,
    ];
    assert.deepEqual(
      viewportBoxFor(onScreen, unclipped, 1014, 500_000, 400, 0),
      viewportBoxFor(onScreen, unclipped, undefined, 500_000, 400, 0),
    );
  });
});

describe("the band pointed at", () => {
  test("is ruled round its mark exactly as the viewport box over the same rows is", () => {
    // A hundred bands over three hundred pixels, a thousand rows: the box over
    // the rows of band 40 and the band pointed at must be the one mark.
    const unclipped = { top: 0, bottom: 0 };
    const rows = Array.from({ length: 10 }, (_, index) => 400 + index);
    assert.deepEqual(
      drawnBand(40, 100, 300),
      viewportBoxFor(rows, unclipped, undefined, 1000, 300, 0),
    );
  });
});

describe("a map with nothing on it", () => {
  test("is what two identical files have", () => {
    assert.equal(empty(drawn({})), true);
  });

  test("is not what one difference anywhere has", () => {
    assert.equal(empty(drawn({ buckets: 3, removed: [0, 0, 1] })), false);
  });
});

describe("the band under the pointer", () => {
  // Four bands of 100 pixels each, with something only in the second.
  const map = drawn({ buckets: 4, changed: [0, 3, 0, 0] });

  test("is the band the pointer is on", () => {
    assert.equal(bandAt(map, 150, 400), 1);
  });

  test("is a band a few pixels away, so a thin band is not a pixel to aim at", () => {
    assert.equal(bandAt(map, 97, 400), 1);
    assert.equal(bandAt(map, 203, 400), 1);
  });

  test("is none on a stretch with nothing in it", () => {
    assert.equal(bandAt(map, 50, 400), undefined);
    assert.equal(bandAt(map, 350, 400), undefined);
  });

  test("is the nearer of two bands both within reach", () => {
    const thin = drawn({
      buckets: 100,
      rows: 1000,
      added: [...Array(100).keys()].map((at) => (at === 10 || at === 12 ? 1 : 0)),
    });
    // Bands 10 and 12 are 30–32 and 36–38 on a 300 pixel rail.
    assert.equal(bandAt(thin, 33, 300), 10);
    assert.equal(bandAt(thin, 35, 300), 12);
  });

  test("is the one whose rows are nearer where two marks overlap", () => {
    const next = drawn({
      buckets: 100,
      rows: 1000,
      changed: Array.from({ length: 100 }, (_, at) => (at === 40 || at === 41 ? 1 : 0)),
    });
    // Bands 40 and 41 are 120–122 and 123–125; each is drawn six tall, so
    // both drawn bands cover 122 and 123, and each pixel belongs to its own band.
    assert.equal(bandAt(next, 122, 300), 40);
    assert.equal(bandAt(next, 123, 300), 41);
  });

  test("is on a lone band's mark beyond its own rows and reach", () => {
    const lone = drawn({
      buckets: 200,
      rows: 900_000,
      changed: Array.from({ length: 200 }, (_, at) => (at === 100 ? 1 : 0)),
    });
    // Band 100 is 300–302 on a 600 pixel rail, drawn 299–304.
    assert.equal(bandAt(lone, 299 - 4, 600), 100);
    assert.equal(bandAt(lone, 304 + 4, 600), 100);
  });

  test("is none off the ends of the rail", () => {
    assert.equal(bandAt(map, -50, 400), undefined);
    assert.equal(bandAt(drawn({ buckets: 4, changed: [0, 0, 0, 1] }), 450, 400), undefined);
  });
});

describe("what a band says when it is pointed at", () => {
  test("names the rows its differences are on and how many of each kind", () => {
    const map = drawn({
      buckets: 4,
      rows: 4000,
      changed: [0, 3, 0, 0],
      added: [0, 2, 0, 0],
      removed: [0, 1, 0, 0],
      first: [null, 1203, null, null],
      last: [null, 1450, null, null],
    });
    assert.equal(bandLabel(map, 1), "Rows 1,204–1,451: 3 changed, 2 added, 1 removed");
  });

  test("names the differing rows and not every row the band covers", () => {
    // The user's own case: three rows added at the end of 904,291, in a band
    // that covers six thousand rows. The band is about the three.
    const last = <T>(value: T, rest: T): T[] => [...Array<T>(147).fill(rest), value];
    const map = drawn({
      buckets: 148,
      rows: 904_291,
      added: last(3, 0),
      first: last<number | null>(904_288, null),
      last: last<number | null>(904_290, null),
    });
    assert.equal(bandLabel(map, 147), "Rows 904,289–904,291: 3 added");
  });

  test("names one row as a row", () => {
    const map = drawn({
      buckets: 4,
      rows: 4,
      added: [0, 1, 0, 0],
      first: [null, 1, null, null],
      last: [null, 1, null, null],
    });
    assert.equal(bandLabel(map, 1), "Row 2: 1 added");
  });
});

describe("whether the map has anything to say about the rows shown", () => {
  test("is no while every shown row is on screen", () => {
    // Nine rows of twenty-two pixels in a two hundred pixel grid: there is
    // nowhere the map could take the user that they are not already looking at.
    assert.equal(worthDrawing(9 * 22, 200), false);
    assert.equal(worthDrawing(0, 200), false);
  });

  test("is yes as soon as one row is off screen", () => {
    assert.equal(worthDrawing(10 * 22, 200), true);
  });

  test("is about the rows shown, not the rows the map is over", () => {
    // The differences lens over a million rows can show three, and three fit.
    assert.equal(worthDrawing(3 * 22, 200), false);
  });
});

describe("where the mark for the last click on the rail is drawn", () => {
  test("is level with the middle of the row the click went to", () => {
    // Row 500 of 1,000 on a rail 400 pixels tall covers 200 to 200.4.
    assert.equal(markFor(500, 1000, 400), 200.2);
  });

  test("stays over its row when the rail changes height", () => {
    assert.equal(markFor(500, 1000, 800), 400.4);
  });

  test("is drawn whole at either end of the file, not clipped by the rail", () => {
    assert.equal(markFor(0, 1000, 400), MARK - MARGIN);
    assert.equal(markFor(999, 1000, 400), 400 + MARGIN - MARK);
  });

  test("is nothing on a rail or an alignment with nothing to point at", () => {
    assert.equal(markFor(0, 0, 400), undefined);
    assert.equal(markFor(0, 1000, 0), undefined);
  });
});
