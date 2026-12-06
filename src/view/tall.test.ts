/**
 * A comparison taller than the browser will lay out, which used to stop
 * scrolling at row 762,600 with nothing on screen to say the file went on.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { nudge, tall, tallest } from "./tall.ts";

describe("the tallest body", () => {
  test("is under 2²⁴ CSS pixels on a Retina display, where the scroll was seen to stop", () => {
    assert.ok(tallest(2) < 2 ** 24);
    assert.ok(tallest(2) > 2 ** 23);
  });

  test("falls as the pixels per CSS pixel rise, which zooming in does", () => {
    assert.ok(tallest(3) < tallest(2));
    assert.equal(tallest(1), tallest(0.5));
  });
});

describe("a comparison under the ceiling", () => {
  test("scrolls in the rows' own pixels, one for one", () => {
    const scroll = tall(22_000, 600, 1_000_000);
    assert.equal(scroll.height, 22_000);
    assert.equal(scroll.stretch, 1);
    assert.equal(scroll.top(1_234), 1_234);
    assert.equal(scroll.scrollTop(1_234), 1_234);
    assert.equal(scroll.within(1_234), 1_234);
  });
});

describe("a comparison over the ceiling", () => {
  const rows = 904_291;
  const row = 22;
  const content = rows * row;
  const viewport = 1_000;
  const most = tallest(2);
  const scroll = tall(content, viewport, most);

  test("is drawn at the ceiling", () => {
    assert.equal(scroll.height, most);
    assert.ok(scroll.stretch > 1);
  });

  test("reaches the last row at the bottom of the scroller's travel", () => {
    const bottom = scroll.top(most - viewport);
    assert.equal(bottom + viewport, content);
  });

  test("starts at the first row", () => {
    assert.equal(scroll.top(0), 0);
  });

  test("holds a scroller offset past either end to the end", () => {
    assert.equal(scroll.top(-50), 0);
    assert.equal(scroll.top(most), content - viewport);
  });

  test("holds a top asked for past either end to that end", () => {
    assert.equal(scroll.within(-1_200), 0);
    assert.equal(scroll.within(content), content - viewport);
  });

  test("leaves a top between the ends where it is", () => {
    assert.equal(scroll.within(1_234), 1_234);
  });

  test("lands the last screenful at the bottom of the scroller, whatever the rounding", () => {
    for (let rows = 800_000; rows <= 3_000_000; rows += 997) {
      for (const high of [400, 613, 1_000, 1_377]) {
        const scroll = tall(rows * row, high, most);
        const end = scroll.within(Infinity);
        assert.equal(scroll.scrollTop(end), scroll.height - high, `${rows} rows in ${high}`);
      }
    }
  });

  test("puts a row asked for at or just above the top, never below it", () => {
    for (const at of [1, 500_000, 762_600, rows - 50]) {
      const want = at * row;
      const got = scroll.top(scroll.scrollTop(want));
      assert.ok(got <= want, `row ${at}: ${got} > ${want}`);
      assert.ok(want - got < scroll.stretch, `row ${at}: ${want - got} short`);
    }
  });
});

describe("a wheel or a key over a stretched scroll", () => {
  const wheel = { deltaY: 30, deltaMode: 0, ctrlKey: false };
  const key = {
    key: "PageDown",
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
  };

  test("is left to the browser under the ceiling", () => {
    assert.equal(nudge(wheel, 1, 400), undefined);
    assert.equal(nudge(key, 1, 400), undefined);
  });

  test("moves the rows by a wheel's own pixels", () => {
    assert.equal(nudge(wheel, 1.2, 400), 30);
  });

  test("leaves a pinch, and a wheel in lines, to the browser", () => {
    assert.equal(nudge({ ...wheel, ctrlKey: true }, 1.2, 400), undefined);
    assert.equal(nudge({ ...wheel, deltaMode: 1 }, 1.2, 400), undefined);
  });

  test("pages by the page the browser would have moved", () => {
    assert.equal(nudge(key, 1.2, 400), 350);
    assert.equal(nudge({ ...key, key: "PageUp" }, 1.2, 400), -350);
    assert.equal(nudge({ ...key, key: " " }, 1.2, 400), 350);
    assert.equal(nudge({ ...key, key: " ", shiftKey: true }, 1.2, 400), -350);
  });

  test("leaves every other key, and a chord, to the browser", () => {
    assert.equal(nudge({ ...key, key: "ArrowDown" }, 1.2, 400), undefined);
    assert.equal(nudge({ ...key, metaKey: true }, 1.2, 400), undefined);
  });
});
