/**
 * The cache the front end holds instead of the comparison.
 *
 * ADR-0011: "The webview cannot hold 500,000 rows and must not try." The
 * ceiling is what makes that true rather than merely intended, so the test that
 * matters most here is the one that scrolls past it and checks that something
 * was let go of.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Windows } from "./store.ts";

/** A fetch the test answers by hand, and every window it was asked for. */
function engine() {
  const asked: Array<{ start: number; count: number }> = [];
  const waiting: Array<{ settle(json: string): void; refuse(): void }> = [];
  let answered = 0;
  const settled = () => new Promise((done) => setImmediate(done));
  return {
    asked,
    fetch: (start: number, count: number) =>
      new Promise<string>((settle, reject) => {
        asked.push({ start, count });
        waiting.push({
          settle,
          refuse: () => reject(new Error("the engine went away")),
        });
      }),
    /** Answer the oldest outstanding window with the entries it asked for. */
    answer: async (total = 1000) => {
      const { start, count } = asked[answered];
      answered += 1;
      const entries = Array.from({ length: count }, (_, offset) => ({
        position: start + offset,
        alignment_index: start + offset,
        sorted_index: start + offset,
        collapsed_rows: null,
        status: "changed",
        changed_columns: [],
        minor_columns: [],
      }));
      waiting.shift()?.settle(JSON.stringify({ start, total, lens: {}, entries }));
      await settled();
    },
    /** Refuse it, the way an engine that has gone away does. */
    fail: async () => {
      answered += 1;
      waiting.shift()?.refuse();
      await settled();
    },
  };
}

describe("asking for the rows about to be painted", () => {
  test("asks in whole chunks, so two scrolls over one row ask once", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 4);
    windows.need(10, 20);
    windows.need(30, 40);
    assert.deepEqual(source.asked, [{ start: 0, count: 100 }]);
  });

  test("covers a range that spans two chunks with two windows, one after the other", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 4);
    windows.need(90, 110);
    assert.deepEqual(source.asked, [{ start: 0, count: 100 }]);
    await source.answer();
    assert.deepEqual(source.asked, [
      { start: 0, count: 100 },
      { start: 100, count: 100 },
    ]);
  });

  test("holds nothing until the answer arrives, and the entry after it", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 4);
    windows.need(0, 10);
    assert.equal(windows.entry(5), undefined);
    await source.answer();
    assert.equal(windows.entry(5)?.alignment_index, 5);
    assert.equal(windows.total, 1000);
  });

  test("tells the grid when a window lands, because it draws again then", async () => {
    const source = engine();
    let arrivals = 0;
    const windows = new Windows(source.fetch, () => (arrivals += 1), 100, 4);
    windows.need(0, 10);
    await source.answer();
    assert.equal(arrivals, 1);
  });
});

describe("the ceiling on what the view holds", () => {
  test("lets the oldest chunk go rather than growing with the file", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 2);
    for (const chunk of [0, 1, 2]) {
      windows.need(chunk * 100, chunk * 100 + 10);
      await source.answer();
    }
    assert.equal(windows.entry(5), undefined, "the first chunk was let go of");
    assert.equal(windows.entry(205)?.position, 205);
  });

  test("asks again for a chunk it has let go of", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 1);
    windows.need(0, 10);
    await source.answer();
    windows.need(100, 110);
    await source.answer();
    windows.need(0, 10);
    assert.equal(source.asked.length, 3);
  });
});

describe("a window that does not arrive", () => {
  test("leaves the chunk unheld, so scrolling back over it asks again", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 4);
    windows.need(0, 10);
    await source.fail();
    assert.equal(windows.entry(5), undefined);
    windows.need(0, 10);
    assert.equal(source.asked.length, 2);
  });
});

describe("a scroll faster than the engine answers", () => {
  test("has no more than a few windows in flight, and the rest wait their turn", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8, undefined, 2);
    windows.need(0, 300);
    assert.deepEqual(
      source.asked.map(({ start }) => start),
      [0, 100],
    );
    await source.answer();
    assert.deepEqual(
      source.asked.map(({ start }) => start),
      [0, 100, 200],
    );
  });

  test("never asks for a window the scroll left before its turn came", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8, undefined, 1);
    windows.need(0, 10);
    // A thumb dragged down the file: each frame wants somewhere further on.
    windows.need(1000, 1010);
    windows.need(2000, 2010);
    windows.need(3000, 3010);
    await source.answer(10_000);
    assert.deepEqual(
      source.asked.map(({ start }) => start),
      [0, 3000],
    );
  });

  test("lets go of whoever was waiting on a window it will no longer ask for", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8, undefined, 1);
    windows.need(0, 10);
    let done = false;
    void windows.need(1000, 1010).then(() => (done = true));
    windows.need(2000, 2010);
    await new Promise((settle) => setImmediate(settle));
    assert.equal(done, true);
  });

  test("asks for a new lens's window at once, whatever the old lens still has in flight", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8, undefined, 1);
    windows.need(0, 10);
    windows.clear();
    windows.need(500, 510);
    assert.deepEqual(
      source.asked.map(({ start }) => start),
      [0, 500],
    );
  });
});

describe("the rows on screen before the rows around them", () => {
  test("asks for the screen's rows alone first, and the chunks around them after", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8);
    windows.need(4980, 5060, [4992, 5032]);
    assert.deepEqual(source.asked, [{ start: 4992, count: 40 }]);
    await source.answer(10_000);
    assert.equal(windows.entry(5000)?.position, 5000, "the screen shows before its chunk lands");
    await source.answer(10_000);
    assert.deepEqual(source.asked.slice(1), [
      { start: 4900, count: 100 },
      { start: 5000, count: 100 },
    ]);
  });

  test("asks for nothing when the screen's rows are held", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8);
    windows.need(0, 100);
    await source.answer();
    windows.need(10, 60, [20, 50]);
    assert.equal(source.asked.length, 1);
  });

  test("asks for the screen alone when the last screen holds it, not again", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8, undefined, 1);
    windows.need(4980, 5060, [4992, 5032]);
    await source.answer(10_000);
    // The chunks are on their way, so a scroll over the same screen asks for nothing more.
    windows.need(4980, 5060, [4992, 5032]);
    assert.deepEqual(
      source.asked.map(({ start, count }) => [start, count]),
      [
        [4992, 40],
        [4900, 100],
      ],
    );
  });

  test("two scrolls over the same rows ask for them once while the first is in flight", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8);
    windows.need(4980, 5060, [4992, 5032]);
    windows.need(4985, 5065, [4997, 5037]);
    assert.deepEqual(source.asked, [{ start: 4992, count: 40 }]);
  });

  test("asks for no row past the end of a file shorter than the screen", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8);
    windows.need(0, 1);
    await source.answer(530);
    windows.need(488, 540, [500, 540]);
    assert.deepEqual(source.asked[1], { start: 500, count: 30 });
  });

  test("a screen waiting for room goes before the chunks waiting with it", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8, undefined, 1);
    windows.need(0, 10);
    windows.need(4980, 5060, [4992, 5032]);
    await source.answer(10_000);
    assert.deepEqual(
      source.asked.map(({ start }) => start),
      [0, 4992],
    );
  });

  test("a jump forgets the screen it left before it was asked for", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 8, undefined, 1);
    windows.need(0, 10);
    let done = false;
    void windows.need(4980, 5060, [4992, 5032]).then(() => (done = true));
    windows.need(7980, 8060, [7992, 8032]);
    await source.answer(10_000);
    assert.equal(done, true);
    assert.deepEqual(
      source.asked.map(({ start }) => start),
      [0, 7992],
    );
  });

  test("holds no more chunks than its ceiling while it jumps", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 2);
    for (const at of [1000, 3000, 5000, 7000]) {
      windows.need(at - 12, at + 52, [at, at + 40]);
      while (windows.entry(at - 12) === undefined || windows.entry(at + 51) === undefined) {
        await source.answer(10_000);
      }
    }
    const held = [988, 2988, 4988, 6988].filter((at) => windows.entry(at) !== undefined);
    assert.deepEqual(held, [6988]);
  });
});

describe("one window in flight, and three screens around the screen", () => {
  /** What the paint asks for when a screen of 40 rows starts at `at`: three screens either side. */
  const around = (at: number): [number, number, [number, number]] => [
    Math.max(at - 120, 0),
    at + 160,
    [at, at + 40],
  ];

  test("a drag through many places asks for the first and the last place only", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 24);
    for (const at of [1000, 3000, 5000, 7000]) {
      windows.need(...around(at));
    }
    assert.deepEqual(source.asked, [{ start: 1000, count: 40 }]);
    await source.answer(10_000);
    assert.deepEqual(source.asked.slice(1), [{ start: 7000, count: 40 }]);
    for (let answered = 0; answered < 5; answered += 1) {
      await source.answer(10_000);
    }
    assert.deepEqual(
      source.asked.slice(2).map(({ start }) => start),
      [7000, 7100, 6900, 6800],
    );
  });

  test("asks for the look-ahead after the screen lands, nearest first, downward first", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 24);
    windows.need(...around(5000));
    assert.deepEqual(source.asked, [{ start: 5000, count: 40 }]);
    for (let answered = 0; answered < 5; answered += 1) {
      await source.answer(10_000);
    }
    assert.deepEqual(
      source.asked.map(({ start }) => start),
      [5000, 5000, 5100, 4900, 4800],
    );
  });

  test("after a scroll up, asks for the rows above before the rows below", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 24);
    windows.need(...around(9000));
    while (windows.entry(8880) === undefined || windows.entry(9159) === undefined) {
      await source.answer(10_000);
    }
    const before = source.asked.length;
    windows.need(...around(5000));
    for (let answered = 0; answered < 5; answered += 1) {
      await source.answer(10_000);
    }
    assert.deepEqual(
      source.asked.slice(before).map(({ start }) => start),
      [5000, 5000, 4900, 5100, 4800],
    );
  });

  test("forgets a look-ahead window a scroll no longer wants, and lets its waiters go", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 24);
    let done = false;
    void windows.need(...around(5000)).then(() => (done = true));
    windows.need(4900, 5180, [5020, 5060]);
    for (let answered = 0; answered < 4; answered += 1) {
      await source.answer(10_000);
    }
    assert.equal(done, true);
    assert.ok(
      !source.asked.some(({ start }) => start === 4800),
      "the chunk above was never asked for",
    );
  });

  test("asks for no row past the end of a file shorter than the look-ahead", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 24);
    windows.need(0, 1);
    await source.answer(130);
    windows.need(0, 160, [0, 40]);
    await source.answer(130);
    assert.deepEqual(source.asked, [
      { start: 0, count: 100 },
      { start: 100, count: 30 },
    ]);
  });

  test("asks for no row past the end when the first window says where the end is", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 24);
    windows.need(0, 300, [0, 40]);
    for (let answered = 0; answered < 3; answered += 1) {
      await source.answer(130);
    }
    assert.deepEqual(source.asked, [
      { start: 0, count: 40 },
      { start: 0, count: 100 },
      { start: 100, count: 30 },
    ]);
  });

  test("holds no more chunks than its ceiling during a long scroll", async () => {
    const source = engine();
    const windows = new Windows(source.fetch, () => {}, 100, 5);
    for (let at = 0; at < 3000; at += 40) {
      windows.need(...around(at));
      while (source.asked.length > 0 && windows.entry(at + 159) === undefined) {
        await source.answer(10_000);
      }
    }
    const held = Array.from({ length: 31 }, (_, chunk) => chunk * 100).filter(
      (start) => windows.entry(start) !== undefined,
    );
    assert.ok(held.length <= 5, `held ${held.length} chunks`);
  });
});
