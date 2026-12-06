/**
 * The state behind the one control, and the burst of writes it has to absorb.
 *
 * ADR-0024: "a save that writes a file in several passes will announce more than
 * once, so the announcement is a state and not a queue of events — stale is
 * stale, however many writes made it so."
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Described, HeaderRow } from "./engine/comparison.ts";
import { FileStaleness, SIDES, Staleness, TableReads, Writes, type Stamp } from "./stale.ts";

describe("staleness", () => {
  test("a fresh comparison is of what is on disk", () => {
    const staleness = new Staleness();
    assert.equal(staleness.stale, false);
    assert.deepEqual(staleness.sides, []);
  });

  test("the first write to a side is news, and names it", () => {
    const staleness = new Staleness();
    assert.equal(staleness.moved("right"), true);
    assert.equal(staleness.stale, true);
    assert.deepEqual(staleness.sides, ["right"]);
  });

  test("an exchange puts each moved file's mark on its new side, and stays stale", () => {
    const staleness = new Staleness();
    staleness.moved("right");
    staleness.exchange();
    assert.deepEqual(staleness.sides, ["left"]);
    assert.equal(staleness.moved("left"), false, "the file that moved is still the one marked");
  });

  test("a burst of writes to one side announces once", () => {
    const staleness = new Staleness();
    const news = [staleness.moved("left"), staleness.moved("left"), staleness.moved("left")];
    assert.deepEqual(news, [true, false, false]);
    assert.deepEqual(staleness.sides, ["left"]);
  });

  test("each side is its own announcement, in the order the panes read", () => {
    const staleness = new Staleness();
    assert.equal(staleness.moved("right"), true);
    assert.equal(staleness.moved("left"), true);
    assert.deepEqual(staleness.sides, ["left", "right"]);
  });

  test("a read settles the sides it covered", () => {
    const staleness = new Staleness();
    staleness.moved("left");
    staleness.moved("right");
    staleness.settle(["left", "right"]);
    assert.equal(staleness.stale, false);
  });

  test("a write that landed while the read ran survives it", () => {
    const staleness = new Staleness();
    staleness.moved("left");
    const reading = staleness.sides;
    // The right file is written while the left is being converted.
    staleness.moved("right");
    staleness.settle(reading);
    assert.deepEqual(staleness.sides, ["right"]);
  });

  test("settling a side that never moved is not an error", () => {
    const staleness = new Staleness();
    staleness.settle(SIDES);
    assert.equal(staleness.stale, false);
  });
});

describe("one file's staleness, as a viewer holds it", () => {
  test("a fresh viewer is of what is on disk", () => {
    assert.equal(new FileStaleness().stale, false);
  });

  test("the first write is news and a burst after it is not", () => {
    const staleness = new FileStaleness();
    const news = [staleness.moved(), staleness.moved(), staleness.moved()];
    assert.deepEqual(news, [true, false, false]);
    assert.equal(staleness.stale, true);
  });

  test("a read settles the writes that came before it began", () => {
    const staleness = new FileStaleness();
    staleness.moved();
    const settle = staleness.reading();
    settle();
    assert.equal(staleness.stale, false);
    assert.equal(staleness.moved(), true);
  });

  test("a write that landed while the read ran survives it", () => {
    const staleness = new FileStaleness();
    staleness.moved();
    const settle = staleness.reading();
    // Written again while the first write was being converted.
    staleness.moved();
    settle();
    assert.equal(staleness.stale, true);
  });

  test("a read that began before a write does not settle it, even answering after", () => {
    const staleness = new FileStaleness();
    const settle = staleness.reading();
    staleness.moved();
    settle();
    assert.equal(staleness.stale, true);
  });

  test("a viewer moved onto another file forgets every write to the one it left", () => {
    const staleness = new FileStaleness();
    const settle = staleness.reading();
    staleness.moved();
    staleness.forget();
    settle();
    assert.equal(staleness.stale, false);
    assert.equal(staleness.moved(), true);
  });
});

describe("which of a watcher's events are writes", () => {
  const read = { modified: 1_000, size: 4_096 };

  test("an event over a file that has not moved is not a write", () => {
    // Windows reports the engine reading the file, as its access time moves.
    const writes = new Writes(read);
    assert.equal(writes.landed({ ...read }), false);
  });

  test("a newer modification time is a write", () => {
    const writes = new Writes(read);
    assert.equal(writes.landed({ ...read, modified: 2_000 }), true);
  });

  test("a new size is a write, whatever the clock says", () => {
    const writes = new Writes(read);
    assert.equal(writes.landed({ ...read, size: 8_192 }), true);
  });

  test("a burst of events for one write is one write", () => {
    const writes = new Writes(read);
    const written = { modified: 2_000, size: 8_192 };
    assert.deepEqual([writes.landed(written), writes.landed({ ...written })], [true, false]);
  });

  test("a deleted file is a write, and so is one made again where it was", () => {
    const writes = new Writes(read);
    assert.deepEqual([writes.landed(undefined), writes.landed(undefined)], [true, false]);
    assert.equal(writes.landed({ ...read }), true);
  });

  test("a file that was not there when watched is written by being made", () => {
    const writes = new Writes(undefined);
    assert.equal(writes.landed(read), true);
  });
});

describe("whether a table read again is the table the tab last read", () => {
  /** A sheet as a read describes it: only what tells one read from another is filled in. */
  const sheet = (name: string, header_row: HeaderRow = 0): Described => ({
    format: "xlsx",
    sheets: ["orders", "customers"],
    sheet: name,
    header_row,
    headed: true,
    missing_sheet: null,
    delimiter: null,
    detected_delimiter: null,
    encoding: null,
    detected_encoding: null,
    unsplit: false,
  });
  /** The files on a disk the test writes to: a stamp by path, `null` where one cannot be stat'd. */
  const disk = (): { stamps: Map<string, Stamp | null>; reads: TableReads } => {
    const stamps = new Map<string, Stamp | null>([["/book.xlsx", { modified: 1, size: 10 }]]);
    return { stamps, reads: new TableReads((path) => stamps.get(path)) };
  };

  test("a sheet the tab never read is not the same table", () => {
    const { reads } = disk();
    assert.equal(reads.sameAsLast(["/book.xlsx"], [sheet("orders")], false), false);
  });

  test("a sheet read again over a file that has not moved is the same table", () => {
    const { reads } = disk();
    reads.note(["/book.xlsx"], [sheet("orders")], false);
    reads.note(["/book.xlsx"], [sheet("customers")], false);
    assert.equal(reads.sameAsLast(["/book.xlsx"], [sheet("orders")], false), true);
  });

  test("a file written since the sheet was last read is another table", () => {
    const { stamps, reads } = disk();
    reads.note(["/book.xlsx"], [sheet("orders")], false);
    stamps.set("/book.xlsx", { modified: 2, size: 10 });
    assert.equal(reads.sameAsLast(["/book.xlsx"], [sheet("orders")], false), false);
    assert.equal(
      reads.sameAsLast(["/book.xlsx"], [sheet("orders")], false),
      true,
      "the new read is the last",
    );
  });

  test("a sheet read another way, from another header row, is another table", () => {
    const { reads } = disk();
    reads.note(["/book.xlsx"], [sheet("orders")], false);
    assert.equal(reads.sameAsLast(["/book.xlsx"], [sheet("orders", 2)], false), false);
  });

  test("a read a write landed during, or of a file that cannot be stat'd, is not known", () => {
    const { stamps, reads } = disk();
    reads.note(["/book.xlsx"], [sheet("orders")], true);
    assert.equal(reads.sameAsLast(["/book.xlsx"], [sheet("orders")], false), false);
    stamps.set("/book.xlsx", null);
    reads.note(["/book.xlsx"], [sheet("orders")], false);
    stamps.set("/book.xlsx", { modified: 1, size: 10 });
    assert.equal(reads.sameAsLast(["/book.xlsx"], [sheet("orders")], false), false);
  });

  test("a pair is the same only while neither file moved, and a side with no file has not", () => {
    const { stamps, reads } = disk();
    stamps.set("/other.xlsx", { modified: 5, size: 20 });
    const pair = (): boolean =>
      reads.sameAsLast(["/book.xlsx", "/other.xlsx"], [sheet("orders"), sheet("customers")], false);
    assert.equal(pair(), false, "the first read");
    assert.equal(pair(), true);
    stamps.set("/other.xlsx", { modified: 6, size: 20 });
    assert.equal(pair(), false);
    reads.note(["/book.xlsx", null], [sheet("orders"), sheet("orders")], false);
    assert.equal(
      reads.sameAsLast(["/book.xlsx", null], [sheet("orders"), sheet("orders")], false),
      true,
    );
  });

  test("the same sheet of another file is another table", () => {
    const { stamps, reads } = disk();
    stamps.set("/other.xlsx", { modified: 1, size: 10 });
    reads.note(["/book.xlsx"], [sheet("orders")], false);
    assert.equal(reads.sameAsLast(["/other.xlsx"], [sheet("orders")], false), false);
  });
});
