/**
 * The Columns page's stats (`columns-stats.ts`): the pass that asks for each
 * column's [[column stats]] one at a time, in screen order, only while the
 * page shows, and keeps the answers until the filter or the file changes; and
 * the row the page draws for each column.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { ColumnStats } from "../engine/viewer.ts";
import type { Side } from "../stale.ts";
import {
  NONE,
  barLink,
  edge,
  farLinks,
  histogramBars,
  mirroredFarLinks,
  mirroredHistogram,
  share,
  valueLink,
  distinctWords,
  detailGroups,
  detailsPlan,
  differingPlaces,
  differingSaid,
  stepToDiffering,
  statLabel,
  StatsPass,
  widestMissingCount,
  nameSign,
  sideBySide,
  statWords,
  statsRow,
  valueWords,
  valuesGroup,
  notesGroup,
} from "./columns-stats.ts";
import type { Heard, MarkedStat, Slot, SlotDifference, StatsRow, Wanted } from "./columns-stats.ts";
import { MAX_LENGTH } from "./characters.ts";
import { STAT_KEYS, copyWords, statHeading } from "./stats-table.ts";

/** What the engine answers for a column, with whatever `given` says over nothing much. */
function answer(given: Partial<ColumnStats> = {}): ColumnStats {
  return {
    column: "0",
    type: "text",
    rows: 10,
    missing: 1,
    distinct: 3,
    common: [],
    common_other: 0,
    unique: null,
    shortest: null,
    longest: null,
    low: null,
    high: null,
    min: null,
    max: null,
    mean: null,
    median: null,
    std: null,
    q25: null,
    q75: null,
    zeros: null,
    negatives: null,
    sum: null,
    decimals: null,
    histogram: null,
    not_finite: null,
    far_below: null,
    far_above: null,
    far_low: null,
    far_high: null,
    reads_number: null,
    reads_comma_number: null,
    reads_date: null,
    reads_datetime: null,
    trues: null,
    falses: null,
    ...given,
  };
}

/** A pass over a stand-in engine: every ask held, to be answered or left hanging. */
function pass() {
  const asked: Array<{
    column: string;
    side: Side;
    settle(stats: ColumnStats): void;
    refuse(why: string): void;
  }> = [];
  let cancelled = 0;
  let changed = 0;
  const stats = new StatsPass(
    (column, side) =>
      new Promise<ColumnStats>((settle, reject) =>
        asked.push({ column, side, settle, refuse: (why) => reject(new Error(why)) }),
      ),
    () => {
      cancelled += 1;
    },
  );
  stats.onChange(() => {
    changed += 1;
  });
  return { stats, asked, cancelled: () => cancelled, changed: () => changed };
}

/** Let the answers already settled land. */
const landed = () => new Promise((settle) => setImmediate(settle));

const COLUMNS: Wanted[] = [
  { column: "a", side: "left" },
  { column: "b", side: "left" },
  { column: "c", side: "left" },
];
const ALL_ROWS = "null";
const FILTERED = '{"kind":"term","text":"paris"}';

describe("the Columns page's stats pass", () => {
  test("nothing is asked before the page asks", () => {
    const { asked } = pass();
    assert.equal(asked.length, 0);
  });

  test("it asks one column at a time, in the order given", async () => {
    const { stats, asked } = pass();
    stats.count(COLUMNS, ALL_ROWS);
    assert.deepEqual(
      asked.map(({ column }) => column),
      ["a"],
    );
    asked[0]!.settle(answer({ column: "a" }));
    await landed();
    assert.deepEqual(
      asked.map(({ column }) => column),
      ["a", "b"],
    );
    asked[1]!.settle(answer({ column: "b" }));
    await landed();
    asked[2]!.settle(answer({ column: "c" }));
    await landed();
    assert.equal(asked.length, 3);
    assert.deepEqual(stats.heard(COLUMNS[2]!), { stats: answer({ column: "c" }) });
  });

  test("a column not yet answered is still counting, and each answer is told", async () => {
    const { stats, asked, changed } = pass();
    stats.count(COLUMNS, ALL_ROWS);
    assert.equal(stats.heard(COLUMNS[0]!), undefined);
    const before = changed();
    asked[0]!.settle(answer({ column: "a" }));
    await landed();
    assert.ok(changed() > before);
    assert.equal(stats.heard(COLUMNS[1]!), undefined);
  });

  test("asked again for the same columns and filter, it does not ask twice", async () => {
    const { stats, asked } = pass();
    stats.count(COLUMNS, ALL_ROWS);
    stats.count(COLUMNS, ALL_ROWS);
    assert.equal(asked.length, 1);
  });

  test("stopped, it cancels the column in flight and asks no more", async () => {
    const { stats, asked, cancelled } = pass();
    stats.count(COLUMNS, ALL_ROWS);
    stats.stop();
    assert.equal(cancelled(), 1);
    asked[0]!.settle(answer({ column: "a" }));
    await landed();
    assert.equal(asked.length, 1);
    assert.equal(stats.heard(COLUMNS[0]!), undefined);
  });

  test("stopped with nothing in flight, it tells the engine nothing", () => {
    const { stats, cancelled } = pass();
    stats.stop();
    assert.equal(cancelled(), 0);
  });

  test("the answers are kept: counted again, it asks only for the columns not heard", async () => {
    const { stats, asked } = pass();
    stats.count(COLUMNS, ALL_ROWS);
    asked[0]!.settle(answer({ column: "a" }));
    await landed();
    stats.stop();
    stats.count(COLUMNS, ALL_ROWS);
    assert.deepEqual(
      asked.map(({ column }) => column),
      ["a", "b", "b"],
    );
    assert.deepEqual(stats.heard(COLUMNS[0]!), { stats: answer({ column: "a" }) });
  });

  test("another filter drops the answers and starts again from the first column", async () => {
    const { stats, asked, cancelled } = pass();
    stats.count(COLUMNS, ALL_ROWS);
    asked[0]!.settle(answer({ column: "a" }));
    await landed();
    stats.count(COLUMNS, FILTERED);
    assert.equal(cancelled(), 1);
    assert.equal(stats.heard(COLUMNS[0]!), undefined);
    assert.deepEqual(
      asked.map(({ column }) => column),
      ["a", "b", "a"],
    );
  });

  test("forgotten, as when the file is read again, the answers go", async () => {
    const { stats, asked } = pass();
    stats.count(COLUMNS, ALL_ROWS);
    asked[0]!.settle(answer({ column: "a" }));
    await landed();
    stats.forget();
    assert.equal(stats.heard(COLUMNS[0]!), undefined);
    stats.count(COLUMNS, ALL_ROWS);
    assert.equal(asked.at(-1)!.column, "a");
  });

  test("a column that fails is told as failed, and the pass goes on", async () => {
    const { stats, asked } = pass();
    stats.count(COLUMNS, ALL_ROWS);
    asked[0]!.refuse("unreadable");
    await landed();
    assert.deepEqual(stats.heard(COLUMNS[0]!), { failed: "unreadable" });
    assert.equal(asked[1]!.column, "b");
  });

  test("each side of a column is its own ask", async () => {
    const { stats, asked } = pass();
    const both: Wanted[] = [
      { column: "a", side: "left" },
      { column: "a", side: "right" },
    ];
    stats.count(both, ALL_ROWS);
    asked[0]!.settle(answer({ rows: 1 }));
    await landed();
    assert.deepEqual(
      asked.map(({ column, side }) => [column, side]),
      [
        ["a", "left"],
        ["a", "right"],
      ],
    );
    assert.equal(stats.heard(both[1]!), undefined);
  });
});

describe("the Missing count's slot on the Columns page", () => {
  const counted = (count: number) =>
    statsRow(
      { key: "a", name: "a", type: "text", hidden: false },
      { stats: answer({ rows: 100000, missing: count }) },
    );

  test("it is the widest count of the table, as written", () => {
    assert.equal(
      widestMissingCount([counted(0), counted(39599), counted(812), undefined]),
      "39,599",
    );
  });

  test("a row still counting or with no Missing value adds nothing, and no row gives 0", () => {
    const counting = statsRow({ key: "b", name: "b", type: "text", hidden: false }, undefined);
    assert.equal(widestMissingCount([counting, undefined]), "0");
    assert.equal(widestMissingCount([]), "0");
  });
});

describe("a column's row on the Columns page", () => {
  test("still counting, it holds only the column's name and type", () => {
    const row = statsRow({ key: "a", name: "price", type: "float", hidden: false }, undefined);
    assert.deepEqual(row, {
      key: "a",
      name: "price",
      type: "float",
      hidden: false,
      counting: true,
    });
  });

  test("a number: missing with its share, distinct, min, max and its bars", () => {
    const histogram = { counts: [1, 0, 2], edges: [0, 1, 2, 3] };
    const row = statsRow(
      { key: "a", name: "price", type: "float", hidden: false },
      {
        stats: answer({
          type: "float",
          rows: 400,
          missing: 3,
          distinct: 12,
          low: "-7",
          high: "1234.5",
          min: -7,
          max: 1234.5,
          mean: 1234.56789012,
          median: 1200.25,
          std: 12.3456,
          q25: 3.25,
          q75: 900.5,
          zeros: 0,
          negatives: 1,
          sum: 493827.156048,
          decimals: 3,
          histogram,
          common: [{ value: "3.25", count: 2 }],
        }),
      },
    );
    assert.deepEqual(row, {
      key: "a",
      name: "price",
      type: "float",
      hidden: false,
      counting: false,
      rows: 400,
      missing: { count: 3, share: "<1%", part: 0.0075 },
      distinct: { count: 12, unique: false },
      min: "-7.000",
      max: "1,234.500",
      mean: "1,234.568",
      sum: "493,827.156",
      length: null,
      median: "1,200.250",
      std: "12.346",
      q25: "3.250",
      q75: "900.500",
      zeros: "0",
      negatives: "1",
      common: [{ value: "3.25", count: 2 }],
      raw: {
        min: -7,
        max: 1234.5,
        mean: 1234.56789012,
        sum: 493827.156048,
        median: 1200.25,
        std: 12.3456,
        q25: 3.25,
        q75: 900.5,
        decimals: 3,
        far_below: null,
        far_above: null,
        far_low: null,
        far_high: null,
        not_finite: null,
      },
      histogram,
      notes: [],
    });
  });

  test("a number's mean is at the column's decimals, at least 2, with digit grouping", () => {
    const mean = (
      value: number | null,
      decimals: number | null,
      type: "integer" | "float" | "text" = "float",
    ) =>
      statsRow(
        { key: "a", name: "n", type, hidden: false },
        { stats: answer({ type, mean: value, decimals }) },
      ).mean;
    assert.equal(mean(5058190.43, 2), "5,058,190.43");
    assert.equal(mean(12.5, 0, "integer"), "12.50");
    assert.equal(mean(0.1 + 0.2, 6), "0.300000");
    assert.equal(mean(null, null, "text"), null);
  });

  test("a number's sum: a float's at the column's decimals, an integer's in every digit", () => {
    const sum = (
      value: number | string | null,
      decimals: number | null,
      type: "integer" | "float" | "text",
    ) =>
      statsRow(
        { key: "a", name: "n", type, hidden: false },
        { stats: answer({ type, sum: value, decimals }) },
      ).sum;
    assert.equal(sum(1234567.89, 2, "float"), "1,234,567.89");
    assert.equal(sum(1.2345678901234567e20, 0, "float"), "123,456,789,012,346,000,000");
    assert.equal(sum("18446744073709551617", 0, "integer"), "18,446,744,073,709,551,617");
    assert.equal(sum("-9007199254740993", 0, "integer"), "-9,007,199,254,740,993");
    assert.equal(sum(null, null, "text"), null);
  });

  test("a row writes its min, max, mean, median and sum at the column's decimals, with grouping", () => {
    const column = { key: "a", name: "n", hidden: false };
    const said = (stats: ColumnStats) => {
      const row = statsRow({ ...column, type: stats.type }, { stats });
      return [row.min, row.max, row.mean, row.median, row.sum];
    };
    assert.deepEqual(
      said(
        answer({
          type: "float",
          min: 0.5,
          max: 3000000.23,
          mean: 2469.13578,
          median: 1234.5,
          sum: 1234567.89,
          decimals: 2,
        }),
      ),
      ["0.50", "3,000,000.23", "2,469.14", "1,234.50", "1,234,567.89"],
    );
    assert.deepEqual(
      said(
        answer({
          type: "integer",
          min: "-3",
          max: "9223372036854775807",
          mean: 12.5,
          median: 7.5,
          sum: "18446744073709551617",
          decimals: 0,
        }),
      ),
      ["-3", "9,223,372,036,854,775,807", "12.50", "7.5", "18,446,744,073,709,551,617"],
    );
  });

  test("a row keeps its raw min, max, mean, sum, median, std dev and quantiles, its far counts and its decimals", () => {
    const row = statsRow(
      { key: "a", name: "n", type: "float", hidden: false },
      {
        stats: answer({
          type: "float",
          low: "0.5",
          high: "9",
          min: 0.5,
          max: 9,
          mean: 1.5,
          median: 1,
          std: 0.5,
          q25: 0.75,
          q75: 2.25,
          sum: 3,
          decimals: 1,
        }),
      },
    );
    assert.deepEqual(row.raw, {
      min: 0.5,
      max: 9,
      mean: 1.5,
      sum: 3,
      median: 1,
      std: 0.5,
      q25: 0.75,
      q75: 2.25,
      decimals: 1,
      far_below: null,
      far_above: null,
      far_low: null,
      far_high: null,
      not_finite: null,
    });
  });

  test("a number's min and max are written as its sum is", () => {
    const limits = (given: Partial<ColumnStats>) => {
      const row = statsRow(
        { key: "a", name: "n", type: given.type ?? "float", hidden: false },
        { stats: answer(given) },
      );
      return [row.min, row.max];
    };
    assert.deepEqual(limits({ type: "integer", min: "10276", max: "52803226", decimals: 0 }), [
      "10,276",
      "52,803,226",
    ]);
    assert.deepEqual(limits({ type: "float", min: 0.5, max: 3000000.23, decimals: 2 }), [
      "0.50",
      "3,000,000.23",
    ]);
    assert.deepEqual(
      limits({
        type: "integer",
        min: "-9223372036854775808",
        max: "9223372036854775807",
        decimals: 0,
      }),
      ["-9,223,372,036,854,775,808", "9,223,372,036,854,775,807"],
    );
    assert.deepEqual(
      limits({ type: "float", min: "-1.50", max: "12345678901234567890.25", decimals: 2 }),
      ["-1.50", "12,345,678,901,234,567,890.25"],
    );
  });

  test("a float's min, max and sum have the same decimals, and its mean at least 2", () => {
    const row = statsRow(
      { key: "a", name: "n", type: "float", hidden: false },
      { stats: answer({ type: "float", min: 0.5, max: 3, mean: 1.75, sum: 3.5, decimals: 1 }) },
    );
    assert.deepEqual([row.min, row.max, row.sum, row.mean], ["0.5", "3.0", "3.5", "1.75"]);
  });

  test("a date's min and max stay as the grid draws them", () => {
    const row = statsRow(
      { key: "a", name: "day", type: "date", hidden: false },
      { stats: answer({ type: "date", low: "2024-01-01", high: "2024-12-31" }) },
    );
    assert.deepEqual([row.min, row.max], ["2024-01-01", "2024-12-31"]);
  });

  test("a float column that overflows has its min and max, and a dash for the rest", () => {
    const row = statsRow(
      { key: "a", name: "n", type: "float", hidden: false },
      {
        stats: answer({
          type: "float",
          low: "-1.7e+308",
          high: "1.7e+308",
          min: -1.7e308,
          max: 1.7e308,
          decimals: 0,
        }),
      },
    );
    assert.equal(row.counting, false);
    assert.equal(row.min, `-170${",000".repeat(102)}`);
    assert.equal(row.max, `170${",000".repeat(102)}`);
    assert.equal(valueWords(row.mean), NONE);
    assert.equal(valueWords(row.sum), NONE);
    assert.equal(row.histogram, null);
  });

  test("a counting row and a failed row have no mean or sum to say", () => {
    const column = { key: "a", name: "n", type: "float" as const, hidden: false };
    for (const stat of ["mean", "sum"]) {
      assert.equal(stat in statsRow(column, undefined), false);
      assert.equal(stat in statsRow(column, { failed: "x" }), false);
    }
  });

  test("a column of any type is all unique where the engine says no two values are alike", () => {
    for (const type of ["integer", "float", "date", "text", "boolean"] as const) {
      const row = statsRow(
        { key: "a", name: "id", type, hidden: false },
        { stats: answer({ type, rows: 3, missing: 0, distinct: 3, unique: true }) },
      );
      assert.deepEqual(row.distinct, { count: 3, unique: true }, type);
      assert.equal(distinctWords(row), "all unique", type);
    }
  });

  test("a column the engine does not call unique says its count", () => {
    const row = statsRow(
      { key: "a", name: "id", type: "integer", hidden: false },
      { stats: answer({ type: "integer", rows: 1, missing: 0, distinct: 1, unique: false }) },
    );
    assert.deepEqual(row.distinct, { count: 1, unique: false });
    assert.equal(distinctWords(row), "1");
  });

  test("a text's length is its shortest to its longest, or one number where they are equal", () => {
    const length = (shortest: number | null, longest: number | null) =>
      statsRow(
        { key: "a", name: "code", type: "text", hidden: false },
        { stats: answer({ shortest, longest }) },
      ).length;
    assert.equal(length(3, 7), "3–7");
    assert.equal(length(10, 10), "10");
    assert.equal(length(0, 1234), "0–1,234");
    assert.equal(length(null, null), null);
  });

  test("a number's median is at the column's decimals, a whole column's with its half", () => {
    const median = (value: number | null, decimals: number) =>
      statsRow(
        { key: "a", name: "n", type: "float", hidden: false },
        { stats: answer({ type: "float", median: value, decimals }) },
      ).median;
    assert.equal(median(1234.5, 2), "1,234.50");
    assert.equal(median(5138.5, 0), "5,138.5");
    assert.equal(median(60, 0), "60");
    assert.equal(median(null, 2), null);
  });

  test("a date's median is written as the grid draws it, as its min and max are", () => {
    const row = statsRow(
      { key: "a", name: "day", type: "date", hidden: false },
      {
        stats: answer({
          type: "date",
          low: "2026-04-02",
          high: "2026-08-20",
          median: "2026-06-14",
        }),
      },
    );
    assert.equal(row.median, "2026-06-14");
  });

  test("a number's std dev is at the column's decimals, at least 2, with digit grouping", () => {
    const std = (value: number | null, decimals: number) =>
      statsRow(
        { key: "a", name: "n", type: "float", hidden: false },
        { stats: answer({ type: "float", std: value, decimals }) },
      ).std;
    assert.equal(std(2966.5712, 0), "2,966.57");
    assert.equal(std(0.0912, 1), "0.09");
    assert.equal(std(4.10987, 3), "4.110");
    assert.equal(std(null, 2), null);
  });

  test("a stat that does not apply is a dash; a count of zero is 0", () => {
    const row = statsRow(
      { key: "a", name: "code", type: "text", hidden: false },
      { stats: answer({ rows: 3, missing: 0, distinct: 0 }) },
    );
    assert.deepEqual(
      (["sum", "distinct", "mean", "missing", "median", "std"] as const).map(
        (stat) => statWords(row, stat).words,
      ),
      [NONE, "0", NONE, "0", NONE, NONE],
    );
  });

  test("text: no distribution, its min and max in text order, and its missing", () => {
    const row = statsRow(
      { key: "a", name: "status", type: "text", hidden: false },
      {
        stats: answer({
          rows: 10,
          missing: 2,
          distinct: 3,
          low: "held",
          high: "shipped",
          common: [
            { value: "shipped", count: 6 },
            { value: "open", count: 1 },
          ],
        }),
      },
    );
    assert.equal(row.histogram, null);
    assert.deepEqual([row.min, row.max], ["held", "shipped"]);
    assert.deepEqual(row.missing, { count: 2, share: "20%", part: 0.2 });
  });

  test("a boolean: no distribution, and its trues and falses as its values, more first", () => {
    const row = statsRow(
      { key: "a", name: "paid", type: "boolean", hidden: false },
      { stats: answer({ type: "boolean", rows: 4, missing: 0, distinct: 2, trues: 1, falses: 3 }) },
    );
    assert.equal(row.histogram, null);
    assert.deepEqual(row.common, [
      { value: "false", count: 3 },
      { value: "true", count: 1 },
    ]);
  });

  test("a number's 25% and 75% quantiles are at its decimals, a whole column's with up to 2", () => {
    const quartiles = (q25: number | null, q75: number | null, decimals: number) => {
      const row = statsRow(
        { key: "a", name: "n", type: "float", hidden: false },
        { stats: answer({ type: "float", q25, q75, decimals }) },
      );
      return [row.q25, row.q75];
    };
    assert.deepEqual(quartiles(2569.75, 7707.25, 0), ["2,569.75", "7,707.25"]);
    assert.deepEqual(quartiles(31, 90.5, 0), ["31", "90.5"]);
    assert.deepEqual(quartiles(9.6, 15.2, 1), ["9.6", "15.2"]);
    assert.deepEqual(quartiles(null, null, 2), [null, null]);
  });

  test("a date's quantiles are written as the grid draws them", () => {
    const row = statsRow(
      { key: "a", name: "day", type: "date", hidden: false },
      { stats: answer({ type: "date", q25: "2026-05-11", q75: "2026-07-18" }) },
    );
    assert.deepEqual([row.q25, row.q75], ["2026-05-11", "2026-07-18"]);
  });

  test("a number's zeros and negatives are counts with digit grouping; any other type's a dash", () => {
    const number = statsRow(
      { key: "a", name: "n", type: "integer", hidden: false },
      { stats: answer({ type: "integer", zeros: 2104, negatives: 0 }) },
    );
    assert.deepEqual(
      [statWords(number, "zeros").words, statWords(number, "negatives").words],
      ["2,104", "0"],
    );
    const text = statsRow(
      { key: "a", name: "t", type: "text", hidden: false },
      { stats: answer() },
    );
    assert.deepEqual(
      (["zeros", "negatives", "q25", "q75"] as const).map((stat) => statWords(text, stat).words),
      [NONE, NONE, NONE, NONE],
    );
  });

  test("no missing value says 0%", () => {
    const row = statsRow(
      { key: "a", name: "id", type: "integer", hidden: false },
      { stats: answer({ type: "integer", rows: 3, missing: 0, distinct: 3 }) },
    );
    assert.deepEqual(row.missing, { count: 0, share: "0%", part: 0 });
  });

  test("a column whose stats failed says why", () => {
    const row = statsRow(
      { key: "a", name: "blob", type: "nested", hidden: true },
      { failed: "unreadable" },
    );
    assert.deepEqual(row, {
      key: "a",
      name: "blob",
      type: "nested",
      hidden: true,
      counting: false,
      failed: "unreadable",
    });
  });
});

describe("a stat's copy text on the Columns page", () => {
  /** Each stat of `row` as Cmd+C copies it, in the order of the table's columns. */
  const copied = (row: StatsRow | undefined) => STAT_KEYS.map((key) => copyWords(row, key));

  test("each stat is copied as it is written; a dash gives an empty cell", () => {
    const row = statsRow(
      { key: "a", name: "price", type: "float", hidden: true },
      {
        stats: answer({
          type: "float",
          rows: 104_000,
          missing: 39_599,
          distinct: 10_276,
          min: 0.5,
          max: 10_276,
          mean: 5138.5,
          median: 5138.5,
          std: 2966.5712,
          sum: null,
          decimals: 2,
          histogram: { counts: [1, 2], edges: [0, 1, 2] },
        }),
      },
    );
    assert.deepEqual(copied(row), [
      "price",
      "float",
      "",
      "10,276",
      "",
      "0.50",
      "10,276.00",
      "5,138.50",
      "39,599 (38%)",
      "5,138.50",
      "2,966.57",
    ]);
  });

  test("the copy is in the table's order", () => {
    assert.deepEqual(STAT_KEYS.map(statHeading), [
      "Column",
      "Type",
      "Sum",
      "Distinct",
      "Length",
      "Min",
      "Max",
      "Mean",
      "Missing",
      "Median",
      "Std dev",
    ]);
  });

  test("all unique and a length are copied as written", () => {
    const row = statsRow(
      { key: "a", name: "id", type: "text", hidden: false },
      {
        stats: answer({
          rows: 3,
          missing: 0,
          distinct: 3,
          unique: true,
          shortest: 3,
          longest: 7,
        }),
      },
    );
    assert.deepEqual(copied(row), [
      "id",
      "text",
      "",
      "all unique",
      "3–7",
      "",
      "",
      "",
      "0 (0%)",
      "",
      "",
    ]);
  });

  test("a stat still counting, and a slot the side does not have, give empty cells", () => {
    const row = statsRow({ key: "a", name: "price", type: "float", hidden: false }, undefined);
    assert.deepEqual(copied(row), ["price", "float", ...Array<string>(9).fill("")]);
    assert.deepEqual(copied(undefined), Array<string>(11).fill(""));
  });

  test("a row whose stats failed gives why in its first stat cell, where the page writes it", () => {
    const row = statsRow(
      { key: "a", name: "blob", type: "nested", hidden: false },
      { failed: "x" },
    );
    assert.deepEqual(copied(row), ["blob", "nested", "x", ...Array<string>(8).fill("")]);
  });
});

describe("a stat's written text on the Columns page", () => {
  test("each marked stat gives the text its cell writes; Missing gives its count, then its share", () => {
    const row = statsRow(
      { key: "a", name: "price", type: "float", hidden: false },
      {
        stats: answer({
          type: "float",
          rows: 104_000,
          missing: 39_599,
          distinct: 3,
          min: 0.5,
          max: null,
          decimals: 2,
        }),
      },
    );
    assert.deepEqual(
      (["type", "missing", "distinct", "min", "max"] as const).map((stat) => statWords(row, stat)),
      [
        { words: "float" },
        { words: "39,599", share: "38%" },
        { words: "3" },
        { words: "0.50" },
        { words: NONE },
      ],
    );
  });
});

describe("a comparison's two stats tables, side by side", () => {
  const price = (type: "float" | "text") => ({ key: "p", name: "price", type, hidden: false });
  const city = { key: "c", name: "city", type: "text" as const, hidden: false };
  const note = { key: "n", name: "note", type: "text" as const, hidden: false };
  const SLOTS: Slot[] = [
    { left: city, right: city },
    { left: note, right: undefined },
  ];
  const nothing = (): Heard | undefined => undefined;
  /** No column is ignored. */
  const NOTHING_IGNORED: ReadonlySet<string> = new Set();
  /** The marks of `stats`, each of the changed weight. */
  const changedMarks = (...stats: MarkedStat[]) =>
    Object.fromEntries(stats.map((stat) => [stat, { weight: "changed" }]));
  /** `slot` with each mark's weight only, for the tests that read which stats are marked. */
  const weighed = (slot: SlotDifference): SlotDifference => ({
    kind: slot.kind,
    marks: Object.fromEntries(
      Object.entries(slot.marks).map(([stat, mark]) => [stat, { weight: mark.weight }]),
    ),
  });
  /** A stretch the two sides share, and one that changed (a gap where it has no text). */
  const same = (text: string) => ({ text, changed: false });
  const turned = (text: string) => ({ text, changed: true });
  const floats = {
    left: { ...city, type: "float" as const },
    right: { ...city, type: "float" as const },
  };

  test("a changed stat marks only the characters that changed, on each side", () => {
    const sides = sideBySide(
      [floats],
      ({ side }) => ({
        stats: answer({ type: "float", decimals: 2, mean: side === "left" ? 5138.97 : 5138.94 }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots[0]!.marks.mean, {
      weight: "changed",
      stretches: {
        left: [same("5,138.9"), turned("7")],
        right: [same("5,138.9"), turned("4")],
      },
    });
  });

  test("where one side lacks characters, its changed stretch is a gap", () => {
    const sides = sideBySide(
      [floats],
      ({ side }) => ({
        stats: answer({ type: "float", decimals: 2, mean: side === "left" ? 12.5 : 2.5 }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots[0]!.marks.mean?.stretches, {
      left: [turned("1"), same("2.50")],
      right: [turned(""), same("2.50")],
    });
  });

  test("two stats that share less than half, as the Rows page's rule says, mark nothing", () => {
    const sides = sideBySide(
      [floats],
      ({ side }) => ({
        stats: answer({ type: "float", missing: 0, rows: 5, distinct: side === "left" ? 5 : 4 }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots[0]!.marks.distinct, { weight: "changed" });
    const replaced = sideBySide(
      [{ left: city, right: city }],
      ({ side }) => ({ stats: answer({ min: side === "left" ? "pending" : "held" }) }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(replaced.slots[0]!.marks.min, { weight: "changed" });
    const many = sideBySide(
      [floats],
      ({ side }) => ({
        stats: answer({ type: "float", decimals: 0, sum: side === "left" ? 907_568_409 : 620_713 }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(many.slots[0]!.marks.sum, { weight: "changed" });
  });

  test("a type not the same is marked by the same rule", () => {
    const dated = { key: "d", name: "day", hidden: false };
    const sides = sideBySide(
      [{ left: { ...dated, type: "date" }, right: { ...dated, type: "datetime" } }],
      nothing,
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots[0]!.marks.type!.stretches, {
      left: [same("date"), turned("")],
      right: [same("date"), turned("time")],
    });
    const replaced = sideBySide(
      [{ left: price("text"), right: price("float") }],
      nothing,
      NOTHING_IGNORED,
    );
    assert.deepEqual(replaced.slots[0]!.marks.type, { weight: "changed" });
  });

  test("an ignored column's marks are minor, with no characters marked", () => {
    const heard = ({ side }: { side: "left" | "right" }) => ({
      stats: answer({ type: "float", missing: 0, rows: 5, distinct: side === "left" ? 5 : 4 }),
    });
    const slot = { left: price("float"), right: price("float") };
    assert.equal(sideBySide([slot], heard, NOTHING_IGNORED).slots[0]!.kind, "changed");
    const sides = sideBySide([slot], heard, new Set(["p"]));
    assert.deepEqual(sides.slots[0], { kind: "same", marks: { distinct: { weight: "minor" } } });
  });

  test("a stat past the grid's length is marked with no characters marked", () => {
    const long = (first: string) => first + "a".repeat(MAX_LENGTH);
    const sides = sideBySide(
      [{ left: city, right: city }],
      ({ side }) => ({
        stats: answer({ min: long(side === "left" ? "a" : "b") }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots[0]!.marks.min, { weight: "changed" });
  });

  test("a Missing count not the same marks its share, and not a count that shares nothing", () => {
    const sides = sideBySide(
      [{ left: city, right: city }],
      ({ side }) => ({
        stats: answer({ missing: side === "left" ? 0 : 3 }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots[0]!.marks.missing, {
      weight: "changed",
      shareStretches: { left: [turned(""), same("0%")], right: [turned("3"), same("0%")] },
      shareChanged: true,
    });
  });

  test("a Missing share that shares nothing with the other side is changed, with no characters", () => {
    const sides = sideBySide(
      [{ left: city, right: city }],
      ({ side }) => ({
        stats: answer({ rows: 100, missing: side === "left" ? 12 : 34 }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots[0]!.marks.missing, { weight: "changed", shareChanged: true });
  });

  test("a Missing share the same on both sides is not marked", () => {
    const sides = sideBySide(
      [{ left: city, right: city }],
      ({ side }) => ({
        stats: answer({ rows: 100_000, missing: side === "left" ? 1 : 2 }),
      }),
      NOTHING_IGNORED,
    );
    assert.equal(sides.slots[0]!.marks.missing?.shareStretches, undefined);
    assert.equal(sides.slots[0]!.marks.missing?.shareChanged, undefined);
  });

  test("a column only one file has is an empty row on the other side", () => {
    const sides = sideBySide(SLOTS, nothing, NOTHING_IGNORED);
    assert.deepEqual(
      sides.left.map((row) => row?.name),
      ["city", "note"],
    );
    assert.deepEqual(
      sides.right.map((row) => row?.name),
      ["city", undefined],
    );
  });

  test("each slot's left side is asked, then its right; a side without the column is not asked", () => {
    assert.deepEqual(sideBySide(SLOTS, nothing, NOTHING_IGNORED).wanted, [
      { column: "c", side: "left" },
      { column: "c", side: "right" },
      { column: "n", side: "left" },
    ]);
  });

  test("a slot with a stat not the same is changed, its stat of the changed weight", () => {
    const sides = sideBySide(
      [{ left: city, right: city }],
      ({ side }) => ({
        stats: answer({ distinct: side === "left" ? 3 : 4 }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed), [
      { kind: "changed", marks: { distinct: { weight: "changed" } } },
    ]);
  });

  test("a slot whose type only is not the same is changed", () => {
    const sides = sideBySide(
      [{ left: price("text"), right: price("float") }],
      () => ({
        stats: answer(),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed), [
      { kind: "changed", marks: { type: { weight: "changed" } } },
    ]);
  });

  test("a slot with the same stats on both sides is the same and marks nothing", () => {
    const sides = sideBySide(
      [{ left: city, right: city }],
      () => ({ stats: answer() }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed), [{ kind: "same", marks: {} }]);
  });

  test("a Missing count not the same is marked", () => {
    const sides = sideBySide(
      [{ left: city, right: city }],
      ({ side }) => ({
        stats: answer({ missing: side === "left" ? 0 : 3 }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed), [
      { kind: "changed", marks: { missing: { weight: "changed" } } },
    ]);
  });

  test("a Missing count the same of other row counts is not marked, though its share is not", () => {
    const sides = sideBySide(
      [{ left: city, right: city }],
      ({ side }) => ({
        stats: answer({ missing: 1, rows: side === "left" ? 10 : 20 }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed)[0]!.marks, changedMarks());
  });

  test("a paired column with two names that are not the same marks nothing", () => {
    const sides = sideBySide(
      [{ left: city, right: { ...city, name: "town" } }],
      () => ({
        stats: answer(),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed), [{ kind: "same", marks: {} }]);
  });

  test("two names that differ only in case take Aa, with both names; a remapped pair does not", () => {
    const named = (left: string, right: string) =>
      sideBySide(
        [{ left: { ...city, name: left }, right: { ...city, name: right } }],
        () => ({ stats: answer() }),
        NOTHING_IGNORED,
      ).slots[0]!;
    assert.deepEqual(named("CUSTOMER", "customer"), {
      kind: "same",
      marks: {},
      spelled: { left: "CUSTOMER", right: "customer" },
    });
    assert.equal(named("city", "town").spelled, undefined);
    assert.equal(named("city", "city").spelled, undefined);
    assert.equal(named(" city", "city").spelled, undefined);
  });

  test("a type not the same is marked while both sides still count", () => {
    const sides = sideBySide(
      [{ left: price("text"), right: price("float") }],
      nothing,
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed)[0]!.marks, changedMarks("type"));
  });

  test("distinct, min and max not the same are marked once both sides are heard", () => {
    const left = answer({ type: "integer", distinct: 4, low: "1", high: "9", min: "1", max: "9" });
    const right = answer({
      type: "integer",
      distinct: 4,
      low: "0",
      high: "12",
      min: "0",
      max: "12",
    });
    const slot = {
      left: { ...city, type: "integer" as const },
      right: { ...city, type: "integer" as const },
    };
    const sides = sideBySide(
      [slot],
      ({ side }) => ({ stats: side === "left" ? left : right }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed)[0]!.marks, changedMarks("min", "max"));
    const fewer = sideBySide(
      [slot],
      ({ side }) => ({
        stats: side === "left" ? left : { ...left, distinct: 3 },
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(fewer.slots.map(weighed)[0]!.marks, changedMarks("distinct"));
  });

  test("a mean not the same is marked, an equal one is not", () => {
    const slot = {
      left: { ...city, type: "float" as const },
      right: { ...city, type: "float" as const },
    };
    const means = (left: number, right: number) =>
      sideBySide(
        [slot],
        ({ side }) => ({
          stats: answer({ type: "float", mean: side === "left" ? left : right }),
        }),
        NOTHING_IGNORED,
      ).slots.map(weighed)[0]!.marks;
    assert.deepEqual(means(2.5, 2.5), changedMarks());
    assert.deepEqual(means(2.5, 3), changedMarks("mean"));
  });

  test("a length, a median and a std dev not the same are marked, equal ones are not", () => {
    const marks = (
      type: "text" | "float" | "date",
      left: Partial<ColumnStats>,
      right: Partial<ColumnStats>,
    ) =>
      sideBySide(
        [{ left: { ...city, type }, right: { ...city, type } }],
        ({ side }) => ({
          stats: answer({
            type,
            decimals: type === "float" ? 2 : null,
            ...(side === "left" ? left : right),
          }),
        }),
        NOTHING_IGNORED,
      ).slots.map(weighed)[0]!.marks;
    const text = { shortest: 3, longest: 7 };
    assert.deepEqual(marks("text", text, text), changedMarks());
    assert.deepEqual(marks("text", text, { shortest: 3, longest: 8 }), changedMarks("length"));
    const spread = { median: 5.5, std: 2.5 };
    assert.deepEqual(marks("float", spread, spread), changedMarks());
    assert.deepEqual(
      marks("float", spread, { median: 5.25, std: 2.75 }),
      changedMarks("median", "std"),
    );
    // At 2 decimals, a std dev that differs past them is the same as written.
    assert.deepEqual(marks("float", { std: 2.501 }, { std: 2.502 }), changedMarks());
    assert.deepEqual(
      marks("date", { median: "2026-06-14" }, { median: "2026-06-15" }),
      changedMarks("median"),
    );
  });

  test("quantiles, zeros and negatives not the same are marked, equal ones are not", () => {
    const marks = (
      type: "float" | "date",
      left: Partial<ColumnStats>,
      right: Partial<ColumnStats>,
    ) =>
      sideBySide(
        [{ left: { ...city, type }, right: { ...city, type } }],
        ({ side }) => ({
          stats: answer({
            type,
            decimals: type === "float" ? 2 : null,
            ...(side === "left" ? left : right),
          }),
        }),
        NOTHING_IGNORED,
      ).slots.map(weighed)[0]!;
    const counts = { q25: 1.5, q75: 9.25, zeros: 3, negatives: 0 };
    assert.deepEqual(marks("float", counts, counts), { kind: "same", marks: {} });
    assert.deepEqual(marks("float", counts, { q25: 1.5, q75: 9.5, zeros: 4, negatives: 1 }), {
      kind: "changed",
      marks: changedMarks("zeros", "negatives", "q75"),
    });
    assert.deepEqual(
      marks("date", { q25: "2026-05-11" }, { q25: "2026-05-12" }).marks,
      changedMarks("q25"),
    );
  });

  test("a changed length is marked by the Rows page's rule", () => {
    const sides = sideBySide(
      [{ left: city, right: city }],
      ({ side }) => ({ stats: answer({ shortest: 3, longest: side === "left" ? 17 : 18 }) }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots[0]!.marks.length?.stretches, {
      left: [same("3–1"), turned("7")],
      right: [same("3–1"), turned("8")],
    });
  });

  test("a sum not the same is marked, an equal one is not", () => {
    const slot = {
      left: { ...city, type: "integer" as const },
      right: { ...city, type: "integer" as const },
    };
    const sums = (left: string, right: string) =>
      sideBySide(
        [slot],
        ({ side }) => ({
          stats: answer({ type: "integer", sum: side === "left" ? left : right }),
        }),
        NOTHING_IGNORED,
      ).slots.map(weighed)[0]!.marks;
    assert.deepEqual(sums("9007199254740993", "9007199254740993"), changedMarks());
    assert.deepEqual(sums("9007199254740993", "9007199254740992"), changedMarks("sum"));
  });

  describe("a mean or a sum is marked by its value, at the fewer decimals of the two sides", () => {
    type Asked = Partial<Pick<ColumnStats, "mean" | "sum" | "decimals">>;
    /** The marks of one float column whose two files answer `left` and `right`. */
    const marks = (left: Asked, right: Asked) => {
      const column = { ...city, type: "float" as const };
      return sideBySide(
        [{ left: column, right: column }],
        ({ side }) => ({
          stats: answer({ type: "float", ...(side === "left" ? left : right) }),
        }),
        NOTHING_IGNORED,
      ).slots.map(weighed)[0]!.marks;
    };

    test("float sums that differ in the decimals the user sees are marked", () => {
      const left = { sum: 1234567.89, decimals: 2 };
      assert.deepEqual(marks(left, { sum: 1234567.49, decimals: 2 }), changedMarks("sum"));
    });

    test("the same mean at 2 decimals and at 3 is not marked", () => {
      assert.deepEqual(
        marks({ mean: 1.5, decimals: 2 }, { mean: 1.5, decimals: 3 }),
        changedMarks(),
      );
    });

    test("the same float sum at 1 decimal and at 2 is not marked", () => {
      assert.deepEqual(marks({ sum: 1.5, decimals: 1 }, { sum: 1.5, decimals: 2 }), changedMarks());
    });

    test("a mean is compared at its minimum of 2 decimals, also where both columns have fewer", () => {
      assert.deepEqual(
        marks({ mean: 1.5, decimals: 0 }, { mean: 1.504, decimals: 1 }),
        changedMarks(),
      );
      assert.deepEqual(
        marks({ mean: 1.5, decimals: 0 }, { mean: 1.51, decimals: 1 }),
        changedMarks("mean"),
      );
    });

    test("a difference smaller than the fewer decimals is not marked, a larger one is", () => {
      assert.deepEqual(
        marks({ mean: 1.5, decimals: 2 }, { mean: 1.504, decimals: 3 }),
        changedMarks(),
      );
      assert.deepEqual(
        marks({ mean: 1.5, decimals: 2 }, { mean: 1.51, decimals: 3 }),
        changedMarks("mean"),
      );
    });

    test("float sums that differ only in the last bit are not marked", () => {
      assert.notEqual(0.1 + 0.2, 0.3);
      assert.deepEqual(
        marks({ sum: 0.1 + 0.2, decimals: 1 }, { sum: 0.3, decimals: 2 }),
        changedMarks(),
      );
      const next = 1.2345678901234567e20 * (1 + Number.EPSILON);
      assert.deepEqual(
        marks({ sum: 1.2345678901234567e20, decimals: 0 }, { sum: next, decimals: 0 }),
        changedMarks(),
      );
    });

    test("a last bit on a rounding edge does not mark a mean", () => {
      assert.notEqual(2.675, 2.6750000000000003);
      assert.deepEqual(
        marks({ mean: 2.675, decimals: 2 }, { mean: 2.6750000000000003, decimals: 2 }),
        changedMarks(),
      );
    });

    test("a side with no mean or sum against one with a value is marked", () => {
      assert.deepEqual(
        marks({ mean: null, sum: null, decimals: 2 }, { mean: 1, sum: 1, decimals: 2 }),
        changedMarks("mean", "sum"),
      );
    });

    test("two sides with no mean or sum are not marked", () => {
      assert.deepEqual(marks({ mean: null, sum: null }, { mean: null, sum: null }), changedMarks());
    });

    test("a whole-number sum against a float sum is compared at the float's decimals", () => {
      const [integer, float] = [
        { ...city, type: "integer" as const },
        { ...city, type: "float" as const },
      ];
      const sums = (digits: string, right: number, decimals: number) =>
        sideBySide(
          [{ left: integer, right: float }],
          ({ side }) => ({
            stats:
              side === "left"
                ? answer({ type: "integer", sum: digits, decimals: 0 })
                : answer({ type: "float", sum: right, decimals }),
          }),
          NOTHING_IGNORED,
        ).slots.map(weighed)[0]!.marks;
      assert.deepEqual(sums("3", 3, 0), changedMarks("type"));
      assert.deepEqual(sums("3", 3, 2), changedMarks("type"));
      assert.deepEqual(sums("3", 3.25, 2), changedMarks("type", "sum"));
      assert.deepEqual(sums("1234567", 1234567, 2), changedMarks("type"));
      // Past 2^53 the digits stay exact: as JS numbers these two are one value.
      assert.deepEqual(sums("9007199254740993", 9007199254740992, 0), changedMarks("type", "sum"));
    });

    test("a float sum against a whole-number sum is the same on either side", () => {
      const [integer, float] = [
        { ...city, type: "integer" as const },
        { ...city, type: "float" as const },
      ];
      const sums = (left: number) =>
        sideBySide(
          [{ left: float, right: integer }],
          ({ side }) => ({
            stats:
              side === "left"
                ? answer({ type: "float", sum: left, decimals: 2 })
                : answer({ type: "integer", sum: "3", decimals: 0 }),
          }),
          NOTHING_IGNORED,
        ).slots.map(weighed)[0]!.marks;
      assert.deepEqual(sums(3), changedMarks("type"));
      assert.deepEqual(sums(3.25), changedMarks("type", "sum"));
    });
  });

  describe("a min or a max is marked where the two raw values are not equal", () => {
    type Limits = Pick<ColumnStats, "type" | "min" | "max" | "decimals">;
    /** The marks of one column whose two files answer `left` and `right`. */
    const marks = (left: Limits, right: Limits) =>
      sideBySide(
        [{ left: { ...city, type: left.type }, right: { ...city, type: right.type } }],
        ({ side }) => ({ stats: answer(side === "left" ? left : right) }),
        NOTHING_IGNORED,
      ).slots.map(weighed)[0]!.marks;
    const float = (min: number, max: number, decimals: number): Limits => ({
      type: "float",
      min,
      max,
      decimals,
    });
    const digits = (min: string, max: string, decimals = 0): Limits => ({
      type: "integer",
      min,
      max,
      decimals,
    });

    test("one float at 1 decimal and at 2 is not marked", () => {
      assert.deepEqual(marks(float(1.5, 2, 1), float(1.5, 2, 2)), changedMarks());
    });

    test("a whole number beside a float is compared by value", () => {
      assert.deepEqual(marks(digits("3", "9"), float(3, 9, 2)), changedMarks("type"));
      assert.deepEqual(marks(float(3, 9, 2), digits("3", "9")), changedMarks("type"));
      assert.deepEqual(marks(digits("3", "9"), float(3.25, 9, 2)), changedMarks("type", "min"));
      // Past 2^53 the digits stay exact: as JS numbers these two are one value.
      assert.deepEqual(
        marks(digits("1", "9007199254740993"), float(1, 9007199254740992, 0)),
        changedMarks("type", "max"),
      );
    });

    test("a Decimal's digits at another scale are one value", () => {
      const decimal = (min: string, max: string, decimals: number): Limits => ({
        ...digits(min, max, decimals),
        type: "float",
      });
      assert.deepEqual(marks(decimal("1.50", "2.00", 2), decimal("1.5", "2", 1)), changedMarks());
      assert.deepEqual(marks(decimal("1.50", "2.00", 2), float(1.5, 2, 1)), changedMarks());
      assert.deepEqual(marks(decimal("-0.10", "2.00", 2), float(-0.1, 2, 1)), changedMarks());
      assert.deepEqual(
        marks(decimal("1.50", "2.00", 2), decimal("1.51", "2", 2)),
        changedMarks("min"),
      );
    });

    test("unequal values are marked, though they are written alike", () => {
      assert.deepEqual(marks(float(1.5, 2, 1), float(1.5, 2.04, 1)), changedMarks("max"));
      assert.deepEqual(marks(digits("1", "9"), digits("0", "12")), changedMarks("min", "max"));
    });

    test("a date's min and max are compared as drawn", () => {
      const day = (low: string): Limits & Pick<ColumnStats, "low" | "high"> => ({
        type: "date",
        min: null,
        max: null,
        decimals: null,
        low,
        high: "2024-12-31",
      });
      assert.deepEqual(marks(day("2024-01-01"), day("2024-01-01")), changedMarks());
      assert.deepEqual(marks(day("2024-01-01"), day("2024-01-02")), changedMarks("min"));
    });
  });

  test("all unique on both sides is not marked, though the counts are not the same", () => {
    const slot = {
      left: { ...city, type: "integer" as const },
      right: { ...city, type: "integer" as const },
    };
    const sides = sideBySide(
      [slot],
      ({ side }) => ({
        stats: answer({
          type: "integer",
          missing: 0,
          rows: side === "left" ? 4 : 5,
          distinct: side === "left" ? 4 : 5,
          unique: true,
        }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed)[0]!.marks, changedMarks());
  });

  test("all unique on one side only is marked", () => {
    const slot = {
      left: { ...city, type: "integer" as const },
      right: { ...city, type: "integer" as const },
    };
    const sides = sideBySide(
      [slot],
      ({ side }) => ({
        stats: answer({
          type: "integer",
          missing: 0,
          rows: 5,
          distinct: side === "left" ? 5 : 4,
          unique: side === "left",
        }),
      }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed)[0]!.marks, changedMarks("distinct"));
  });

  test("the same stats on both sides are not marked", () => {
    const sides = sideBySide(
      [{ left: city, right: city }],
      () => ({ stats: answer() }),
      NOTHING_IGNORED,
    );
    assert.deepEqual(sides.slots.map(weighed)[0]!.marks, changedMarks());
  });

  test("a side still counting or failed marks no stat but the type", () => {
    const heard = ({ side }: Wanted): Heard | undefined =>
      side === "left" ? { stats: answer({ distinct: 9 }) } : undefined;
    assert.deepEqual(
      sideBySide([{ left: city, right: city }], heard, NOTHING_IGNORED).slots.map(weighed)[0]!
        .marks,
      changedMarks(),
    );
    const failed = ({ side }: Wanted): Heard =>
      side === "left" ? { stats: answer({ distinct: 9 }) } : { failed: "no" };
    assert.deepEqual(
      sideBySide([{ left: city, right: city }], failed, NOTHING_IGNORED).slots.map(weighed)[0]!
        .marks,
      changedMarks(),
    );
  });

  test("a slot still counting with a type difference is a changed slot at once", () => {
    const slot: Slot = { left: price("float"), right: price("text") };
    assert.deepEqual(sideBySide([slot], nothing, NOTHING_IGNORED).slots.map(weighed)[0], {
      kind: "changed",
      marks: changedMarks("type"),
    });
  });

  test("a column whose values differ only in their shares differs: one rule for the table, the details, the count and the arrows", () => {
    const done = { key: "d", name: "done", type: "boolean" as const, hidden: false };
    const flags = (trues: number) =>
      answer({ type: "boolean", rows: 10, missing: 0, distinct: 2, trues, falses: 10 - trues });
    const heard = ({ side }: Wanted): Heard => ({ stats: flags(side === "left" ? 7 : 4) });
    const slots = sideBySide([{ left: done, right: done }], heard, NOTHING_IGNORED).slots;
    assert.deepEqual(slots, [{ kind: "changed", marks: {}, values: "changed" }]);
    assert.deepEqual(differingPlaces(slots), [0]);
    // An ignored column's values that differ are minor, and it does not differ.
    const ignored = sideBySide([{ left: done, right: done }], heard, new Set(["d"])).slots;
    assert.deepEqual(ignored, [{ kind: "same", marks: {}, values: "minor" }]);
  });

  test("an added column's name has + before it, a removed column's −, and any other none", () => {
    const signs = sideBySide(
      [...SLOTS, { left: undefined, right: price("float") }],
      () => ({ stats: answer() }),
      NOTHING_IGNORED,
    ).slots.map(({ kind }) => nameSign(kind));
    assert.deepEqual(signs, ["", "−", "+"]);
    assert.equal(nameSign("changed"), "");
  });

  test("a column only the right file has is an added slot, one only the left file has a removed slot", () => {
    const sides = sideBySide(SLOTS, () => ({ stats: answer() }), NOTHING_IGNORED);
    assert.deepEqual(sides.slots[1], { kind: "removed", marks: {} });
    const added: Slot = { left: undefined, right: price("float") };
    assert.deepEqual(sideBySide([added], nothing, NOTHING_IGNORED).slots[0], {
      kind: "added",
      marks: {},
    });
  });
});

describe("the column details of the selected column", () => {
  const groups = (type: ColumnStats["type"]) =>
    detailGroups(type).map(({ title, stats }) => `${title}: ${stats.map(statLabel).join(", ")}`);

  test("a number column has its counts and sum, then its range and spread, six stats each", () => {
    for (const type of ["integer", "float"] as const) {
      assert.deepEqual(groups(type), [
        "Counts and sum: Distinct, Missing, Zeros, Negative, Sum, Mean",
        "Range and spread: Min, 25%, Median, 75%, Max, Std dev",
      ]);
    }
  });

  test("a date column has its counts, then its range with its quartiles in order", () => {
    for (const type of ["date", "datetime"] as const) {
      assert.deepEqual(groups(type), [
        "Counts: Distinct, Missing",
        "Range: Min, 25%, Median, 75%, Max",
      ]);
    }
  });

  test("a text column has its counts with its length, then its text order", () => {
    assert.deepEqual(groups("text"), ["Counts: Distinct, Missing, Length", "Text order: Min, Max"]);
  });

  test("a time or a duration has its counts, then its range; a boolean its counts only", () => {
    for (const type of ["time", "duration"] as const) {
      assert.deepEqual(groups(type), ["Counts: Distinct, Missing", "Range: Min, Max"]);
    }
    assert.deepEqual(groups("boolean"), ["Counts: Distinct, Missing"]);
  });
});

describe("the columns that differ, which the arrows and Alt+F5 step through", () => {
  const slot = (kind: SlotDifference["kind"]): SlotDifference => ({ kind, marks: {} });
  // An ignored column's stats that differ are minor: its slot stays `same`.
  const SLOTS = [slot("same"), slot("changed"), slot("same"), slot("added"), slot("removed")];

  test("they are the changed, added and removed columns, in screen order", () => {
    assert.deepEqual(differingPlaces(SLOTS), [1, 3, 4]);
    assert.deepEqual(differingPlaces([slot("same")]), []);
  });

  test("next goes to the first column that differs after the selected row", () => {
    assert.equal(stepToDiffering([1, 3, 4], 0, "next"), 1);
    assert.equal(stepToDiffering([1, 3, 4], 1, "next"), 3);
    assert.equal(stepToDiffering([1, 3, 4], 2, "next"), 3);
  });

  test("previous goes to the last column that differs before the selected row", () => {
    assert.equal(stepToDiffering([1, 3, 4], 4, "previous"), 3);
    assert.equal(stepToDiffering([1, 3, 4], 2, "previous"), 1);
  });

  test("each way goes round at the end", () => {
    assert.equal(stepToDiffering([1, 3, 4], 4, "next"), 1);
    assert.equal(stepToDiffering([1, 3, 4], 1, "previous"), 4);
    assert.equal(stepToDiffering([1, 3, 4], 0, "previous"), 4);
  });

  test("with no row selected, next goes to the first and previous to the last", () => {
    assert.equal(stepToDiffering([1, 3, 4], -1, "next"), 1);
    assert.equal(stepToDiffering([1, 3, 4], -1, "previous"), 4);
  });

  test("the bar says how many columns differ, of all the columns, with digit grouping", () => {
    assert.equal(differingSaid({ differ: 3, of: 12 }), "3 of 12 columns differ");
    assert.equal(differingSaid({ differ: 1, of: 1_204 }), "1 of 1,204 columns differs");
    assert.equal(differingSaid({ differ: 0, of: 1 }), "0 of 1 column differs");
  });

  test("with no column that differs, there is nowhere to go", () => {
    assert.equal(stepToDiffering([], 2, "next"), undefined);
    assert.equal(stepToDiffering([], 2, "previous"), undefined);
  });
});

describe("the picture and the groups of the column details, in order", () => {
  const column = (type: ColumnStats["type"]) => ({ key: "c", name: "c", type, hidden: false });
  const row = (type: ColumnStats["type"], given: Partial<ColumnStats>) =>
    statsRow(column(type), { stats: answer({ type, ...given }) });
  const counted = (...pairs: Array<[string, number]>) =>
    pairs.map(([value, count]) => ({ value, count }));
  const BARS = { counts: [3, 2], edges: [0, 5, 10] };
  /**
   * The plan said as its groups' titles, in order: the picture first (with the
   * sides it draws a histogram for, or its words), then the stats, then a
   * number's values.
   */
  const said = (plan: ReturnType<typeof detailsPlan>) => [
    ...(plan.picture === undefined
      ? []
      : "histograms" in plan.picture
        ? [
            `Histogram: ${plan.picture.histograms.join(", ")}`,
            ...plan.picture.said.map(({ side, words }) => `${side}: ${words}`),
          ]
        : [
            "lines" in plan.picture.values
              ? `${plan.picture.values.title}: ${plan.picture.values.lines.length} lines`
              : `${plan.picture.values.title}: ${plan.picture.values.said.map(({ words }) => words).join(" ")}`,
            ...plan.picture.said.map(({ side, words }) => `${side}: ${words}`),
          ]),
    ...plan.groups.map(({ title }) => title),
    ...(plan.values === undefined
      ? []
      : [`${plan.values.title}: ${plan.values.lines.length} lines`]),
  ];
  const viewer = (one: StatsRow) => said(detailsPlan({ sides: ["left"], rows: { left: one } }));
  const both = (left: StatsRow | undefined, right: StatsRow | undefined) =>
    said(detailsPlan({ sides: ["left", "right"], rows: { left, right } }));

  test("a number's picture is its histogram, and it lists no values where none has 5% of the rows", () => {
    const weights = row("float", {
      rows: 1000,
      missing: 0,
      distinct: 480,
      common: counted(["12.4", 49], ["3.1", 2]),
      histogram: BARS,
    });
    assert.deepEqual(viewer(weights), ["Histogram: left", "Counts and sum", "Range and spread"]);
  });

  test("a number whose top value has 5% of the rows lists its values after its range", () => {
    const discounts = row("float", {
      rows: 1000,
      missing: 0,
      distinct: 21,
      common: counted(["0.00", 50], ["0.05", 21]),
      histogram: BARS,
    });
    assert.deepEqual(viewer(discounts), [
      "Histogram: left",
      "Counts and sum",
      "Range and spread",
      "Top 2 of 21 values: 2 lines",
    ]);
  });

  test("a date's picture is its histogram, and its values follow the number's rule", () => {
    const days = row("date", {
      rows: 100,
      missing: 0,
      distinct: 60,
      common: counted(["2024-01-02", 4]),
      histogram: { counts: [3, 2], edges: ["2024-01-01", "2024-02-01", "2024-03-01"] },
    });
    assert.deepEqual(viewer(days), ["Histogram: left", "Counts", "Range"]);
  });

  test("a text, a boolean, a time and a duration have their most common values first", () => {
    const listed = { rows: 10, missing: 0, distinct: 2, common: counted(["a", 6], ["b", 4]) };
    assert.deepEqual(viewer(row("text", listed)), ["Values: 2 lines", "Counts", "Text order"]);
    assert.deepEqual(viewer(row("time", listed)), ["Values: 2 lines", "Counts", "Range"]);
    assert.deepEqual(viewer(row("duration", listed)), ["Values: 2 lines", "Counts", "Range"]);
    assert.deepEqual(
      viewer(row("boolean", { rows: 10, missing: 0, distinct: 2, trues: 3, falses: 7 })),
      ["Values: 2 lines", "Counts"],
    );
  });

  test("a text column with a value in one row only, or with no values, says so in its first group", () => {
    assert.deepEqual(viewer(row("text", { rows: 3, missing: 0, distinct: 3, unique: true })), [
      "Values: Each value is in one row only.",
      "Counts",
      "Text order",
    ]);
    assert.deepEqual(viewer(row("text", { rows: 3, missing: 3, distinct: 0 })), [
      "Values: This column has no values.",
      "Counts",
      "Text order",
    ]);
  });

  test("a number with no values says so in its first group, where its histogram would be", () => {
    assert.deepEqual(viewer(row("integer", { rows: 3, missing: 3, distinct: 0 })), [
      "Values: This column has no values.",
      "Counts and sum",
      "Range and spread",
    ]);
  });

  test("a column still counting has its groups and no picture", () => {
    assert.deepEqual(viewer(statsRow(column("integer"), undefined)), [
      "Counts and sum",
      "Range and spread",
    ]);
  });

  test("a comparison has the groups and the picture of the first file that has the column", () => {
    const text = row("text", {
      rows: 10,
      missing: 0,
      distinct: 2,
      common: counted(["1", 6], ["2", 4]),
    });
    const number = row("integer", {
      rows: 10,
      missing: 0,
      distinct: 2,
      common: counted(["1", 6], ["2", 4]),
      histogram: BARS,
    });
    assert.deepEqual(both(text, number), ["Values: 2 lines", "Counts", "Text order"]);
    assert.deepEqual(both(undefined, number), [
      "Histogram: right",
      "Counts and sum",
      "Range and spread",
      "Values: 2 lines",
    ]);
  });

  test("in a comparison, a file with no list says why under the other file's values", () => {
    const listed = row("text", {
      rows: 10,
      missing: 0,
      distinct: 2,
      common: counted(["a", 6], ["b", 4]),
    });
    const empty = row("text", { rows: 4, missing: 4, distinct: 0 });
    const unique = row("text", { rows: 4, missing: 0, distinct: 4, unique: true });
    assert.deepEqual(both(empty, listed), [
      "Values: 2 lines",
      "left: This column has no values.",
      "Counts",
      "Text order",
    ]);
    assert.deepEqual(both(listed, unique), [
      "Values: 2 lines",
      "right: Each value is in one row only.",
      "Counts",
      "Text order",
    ]);
  });

  test("in a comparison, a file with no values says so beside the other file's histogram", () => {
    const number = row("integer", { rows: 10, missing: 0, distinct: 9, histogram: BARS });
    const empty = row("integer", { rows: 4, missing: 4, distinct: 0 });
    assert.deepEqual(both(empty, number), [
      "Histogram: right",
      "left: This column has no values.",
      "Counts and sum",
      "Range and spread",
    ]);
  });
});

describe("the Values group of the column details", () => {
  const column = (type: ColumnStats["type"]) => ({ key: "c", name: "c", type, hidden: false });
  /** The row of a column of `type` on one side, from what the engine said. */
  const row = (type: ColumnStats["type"], given: Partial<ColumnStats>) =>
    statsRow(column(type), { stats: answer({ type, ...given }) });
  const viewer = (one: StatsRow) => valuesGroup({ sides: ["left"], rows: { left: one } });
  const both = (left: StatsRow | undefined, right: StatsRow | undefined) =>
    valuesGroup({ sides: ["left", "right"], rows: { left, right } });
  const counted = (...pairs: Array<[string, number]>) =>
    pairs.map(([value, count]) => ({ value, count }));
  /** Each line as its value, its ≠, and what each side says, left first. */
  const lines = (group: ReturnType<typeof valuesGroup>) =>
    group && "lines" in group
      ? group.lines.map((line) => [
          line.value,
          line.differs,
          ...(["left", "right"] as const).flatMap((side) => {
            const cell = line.cells[side];
            if (cell === undefined) {
              return [];
            }
            return "absent" in cell
              ? [cell.absent]
              : [`${cell.share}${cell.tag ? ` ${cell.tag}` : ""}`];
          }),
        ])
      : group;

  test("more values than five are headed Top 5 of N values, each with its share of all rows", () => {
    const group = viewer(
      row("text", {
        rows: 100,
        missing: 10,
        distinct: 12,
        common: counted(["DE", 31], ["FR", 22], ["IT", 14], ["ES", 9], ["NL", 8]),
      }),
    );
    assert.equal(group?.title, "Top 5 of 12 values");
    assert.deepEqual(lines(group), [
      ["DE", false, "31%"],
      ["FR", false, "22%"],
      ["IT", false, "14%"],
      ["ES", false, "9%"],
      ["NL", false, "8%"],
    ]);
    assert.deepEqual(group && "lines" in group && group.lines[0]!.cells.left, {
      share: "31%",
      part: 0.31,
    });
  });

  test("all the values are headed Values", () => {
    const group = viewer(
      row("text", { rows: 10, missing: 0, distinct: 2, common: counted(["a", 5], ["b", 5]) }),
    );
    assert.equal(group?.title, "Values");
  });

  test("a boolean lists true and false with their shares", () => {
    const group = viewer(
      row("boolean", { rows: 100, missing: 0, distinct: 2, trues: 12, falses: 88 }),
    );
    assert.equal(group?.title, "Values");
    assert.deepEqual(lines(group), [
      ["false", false, "88%"],
      ["true", false, "12%"],
    ]);
  });

  test("a number lists its values only where its top value has at least 5% of the rows, and says nothing else", () => {
    const weights = row("float", {
      rows: 1000,
      missing: 0,
      distinct: 480,
      common: counted(["12.4", 49], ["3.1", 2]),
    });
    assert.equal(viewer(weights), undefined);
    const discounts = row("float", {
      rows: 1000,
      missing: 0,
      distinct: 21,
      common: counted(["0.00", 50], ["0.05", 21]),
    });
    assert.equal(viewer(discounts)?.title, "Top 2 of 21 values");
  });

  test("a column of all different values says each is in one row only, where its values are its picture", () => {
    for (const type of ["integer", "date"] as const) {
      assert.equal(
        viewer(row(type, { rows: 3, missing: 0, distinct: 3, unique: true })),
        undefined,
      );
    }
    for (const type of ["text", "time"] as const) {
      assert.deepEqual(viewer(row(type, { rows: 3, missing: 0, distinct: 3, unique: true })), {
        title: "Values",
        said: [{ words: "Each value is in one row only." }],
      });
    }
  });

  test("a column with no values says so; a nested column and a row still counting have no Values group", () => {
    for (const type of ["text", "integer"] as const) {
      assert.deepEqual(viewer(row(type, { rows: 3, missing: 3, distinct: 0 })), {
        title: "Values",
        said: [{ words: "This column has no values." }],
      });
    }
    assert.equal(viewer(row("text", { rows: 0, missing: 0, distinct: 0 })), undefined);
    assert.equal(viewer(row("nested", { rows: 3, missing: 0, distinct: null })), undefined);
    assert.equal(viewer(statsRow(column("text"), undefined)), undefined);
  });

  test("in a comparison of two complete lists, a value one file only has is added or removed", () => {
    const group = both(
      row("text", {
        rows: 10,
        missing: 0,
        distinct: 3,
        common: counted(["shipped", 7], ["pending", 2], ["returned", 1]),
      }),
      row("text", {
        rows: 10,
        missing: 0,
        distinct: 3,
        common: counted(["shipped", 7], ["pending", 2], ["held", 1]),
      }),
    );
    assert.equal(group?.title, "Values");
    assert.deepEqual(lines(group), [
      ["shipped", false, "70%", "70%"],
      ["pending", false, "20%", "20%"],
      ["returned", true, "10% removed", "not in file"],
      ["held", true, "not in file", "10% added"],
    ]);
  });

  test("in a comparison of lists that are not complete, a value below one list's top is not marked", () => {
    const group = both(
      row("text", { rows: 100, missing: 0, distinct: 9, common: counted(["a", 40], ["b", 20]) }),
      row("text", { rows: 100, missing: 0, distinct: 9, common: counted(["a", 30], ["c", 20]) }),
    );
    assert.deepEqual(lines(group), [
      ["a", true, "40%", "30%"],
      ["b", false, "20%", "below top 2"],
      ["c", false, "below top 2", "20%"],
    ]);
  });

  test("in a comparison where one list only is complete, the title says what each file lists", () => {
    const group = both(
      row("text", { rows: 10, missing: 0, distinct: 2, common: counted(["a", 5], ["b", 5]) }),
      row("text", { rows: 10, missing: 0, distinct: 9, common: counted(["a", 2], ["c", 1]) }),
    );
    assert.equal(group?.title, "All 2 values and top 2 of 9");
  });

  test("in a comparison of two lists that are not complete, the title is true of every line it heads", () => {
    const five = (...values: string[]) =>
      counted(...values.map((value): [string, number] => [value, 10]));
    const left = row("text", {
      rows: 100,
      missing: 0,
      distinct: 12,
      common: five("a", "b", "c", "d", "e"),
    });
    const right = row("text", {
      rows: 100,
      missing: 0,
      distinct: 30,
      common: five("f", "g", "h", "i", "j"),
    });
    const group = both(left, right);
    // Ten lines: the top 5 of each file, not cut.
    assert.equal(group && "lines" in group && group.lines.length, 10);
    assert.equal(group?.title, "Top 5 of 12 values and top 5 of 30");
    assert.equal(both(left, left)?.title, "Top 5 of 12 values in each file");
  });

  test("in a comparison, a column only one file has lists its values on its side only", () => {
    const group = both(
      undefined,
      row("text", { rows: 4, missing: 0, distinct: 1, common: counted(["x", 4]) }),
    );
    assert.deepEqual(lines(group), [["x", false, "100%"]]);
  });

  test("in a comparison where neither lists its values, the same words are said once, else for each file", () => {
    const unique = row("text", { rows: 3, missing: 0, distinct: 3, unique: true });
    assert.deepEqual(both(unique, unique), {
      title: "Values",
      said: [{ words: "Each value is in one row only." }],
    });
    const empty = row("text", { rows: 3, missing: 3, distinct: 0 });
    assert.deepEqual(both(unique, empty), {
      title: "Values",
      said: [
        { side: "left", words: "Each value is in one row only." },
        { side: "right", words: "This column has no values." },
      ],
    });
  });
});

describe("the Notes group of the column details", () => {
  const column = (type: ColumnStats["type"]) => ({ key: "c", name: "c", type, hidden: false });
  /** The row of a column of `type` on one side, from what the engine said. */
  const row = (type: ColumnStats["type"], given: Partial<ColumnStats>) =>
    statsRow(column(type), { stats: answer({ type, ...given }) });
  const files = { left: "a.csv", right: "b.csv" };
  const viewer = (one: StatsRow) => notesGroup({ sides: ["left"], rows: { left: one }, files });
  const both = (left: StatsRow | undefined, right: StatsRow | undefined) =>
    notesGroup({ sides: ["left", "right"], rows: { left, right }, files });
  const when = (op: ">" | "<", value: number) => ({
    kind: "condition" as const,
    column: "c",
    op,
    value,
  });
  /** A text column of 1,000 values, none missing, of which `reads` read as numbers or dates. */
  const text = (reads: Partial<ColumnStats>) =>
    row("text", {
      rows: 1000,
      missing: 0,
      distinct: 900,
      reads_number: 0,
      reads_comma_number: 0,
      reads_date: 0,
      reads_datetime: 0,
      ...reads,
    });

  test("far values above say how many, and how they move the mean against the median", () => {
    const qty = row("integer", {
      rows: 10000,
      missing: 0,
      distinct: 122,
      mean: 88319.2345,
      median: 60,
      decimals: 0,
      far_below: 0,
      far_above: 3,
      far_high: 150,
    });
    // The count is a link to the far rows, with the conditions of the far link at the axis.
    assert.deepEqual(viewer(qty), [
      {
        words:
          "3 values are far above the rest. They move the mean to 88,319.23, but the median is 60.",
        link: {
          said: "3 values",
          rest: " are far above the rest. They move the mean to 88,319.23, but the median is 60.",
          title: "3 far above: show rows",
          conditions: [when(">", 150)],
        },
      },
    ]);
  });

  test("one far value below says it in the singular, and each way has its note", () => {
    const qty = row("float", {
      rows: 10,
      missing: 0,
      distinct: 10,
      mean: 4.2,
      median: 5.5,
      decimals: 1,
      far_below: 1,
      far_above: 2,
      far_low: 1.5,
      far_high: 9.5,
    });
    assert.deepEqual(viewer(qty), [
      {
        words: "1 value is far below the rest. It moves the mean to 4.20, but the median is 5.5.",
        link: {
          said: "1 value",
          rest: " is far below the rest. It moves the mean to 4.20, but the median is 5.5.",
          title: "1 far below: show rows",
          conditions: [when("<", 1.5)],
        },
      },
      {
        words:
          "2 values are far above the rest. They move the mean to 4.20, but the median is 5.5.",
        link: {
          said: "2 values",
          rest: " are far above the rest. They move the mean to 4.20, but the median is 5.5.",
          title: "2 far above: show rows",
          conditions: [when(">", 9.5)],
        },
      },
    ]);
  });

  test("no far value says nothing", () => {
    const qty = row("integer", {
      rows: 10,
      missing: 0,
      mean: 3,
      median: 3,
      decimals: 0,
      far_below: 0,
      far_above: 0,
    });
    assert.deepEqual(viewer(qty), []);
  });

  test("a text column of numbers with a decimal comma says its share and how many do not", () => {
    const price = text({ rows: 10000, reads_comma_number: 9960, reads_number: 120 });
    assert.deepEqual(viewer(price), [
      { words: "99.6% of the values read as numbers with a decimal comma. 40 do not." },
    ]);
    assert.equal(price.readsAs, "number");
  });

  test("a text column of all dates says it with their form, and one of numbers says numbers", () => {
    assert.deepEqual(viewer(text({ reads_date: 1000 })), [
      { words: "All values read as dates (YYYY-MM-DD)." },
    ]);
    assert.deepEqual(viewer(text({ reads_datetime: 1000 })), [
      { words: "All values read as datetimes (YYYY-MM-DD HH:MM:SS)." },
    ]);
    assert.deepEqual(viewer(text({ reads_number: 999, reads_comma_number: 990 })), [
      { words: "99.9% of the values read as numbers. 1 does not." },
    ]);
    assert.equal(text({ reads_datetime: 1000 }).readsAs, "datetime");
  });

  test("a text column reads as a type from 95% of its present values, and not below", () => {
    // 76 of the 80 values present: 95%.
    const at = row("text", { rows: 100, missing: 20, reads_date: 76 });
    assert.deepEqual(viewer(at), [
      { words: "95% of the values read as dates (YYYY-MM-DD). 4 do not." },
    ]);
    assert.equal(at.readsAs, "date");
    const below = row("text", { rows: 100, missing: 20, reads_date: 75 });
    assert.deepEqual(viewer(below), []);
    assert.equal(below.readsAs, undefined);
  });

  test("a column of one value in every row names it", () => {
    const region = row("text", {
      rows: 5,
      missing: 0,
      distinct: 1,
      common: [{ value: "EU", count: 5 }],
    });
    assert.deepEqual(viewer(region), [{ words: "One value in every row: “EU”." }]);
    const gaps = row("text", {
      rows: 5,
      missing: 1,
      distinct: 1,
      common: [{ value: "EU", count: 4 }],
    });
    assert.deepEqual(viewer(gaps), []);
  });

  test("a column with no values has no note: its first group says so", () => {
    assert.deepEqual(viewer(row("text", { rows: 5, missing: 5, distinct: 0 })), []);
    assert.deepEqual(viewer(row("text", { rows: 0, missing: 0, distinct: 0 })), []);
  });

  test("a float column with NaN or infinities says how many, and that the range leaves them out", () => {
    assert.deepEqual(viewer(row("float", { rows: 100, missing: 0, not_finite: 12 })), [
      { words: "12 values are NaN or infinite. The range and the histogram leave them out." },
    ]);
    assert.deepEqual(viewer(row("float", { rows: 100, missing: 0, not_finite: 1 })), [
      { words: "1 value is NaN or infinite. The range and the histogram leave them out." },
    ]);
    assert.deepEqual(viewer(row("float", { rows: 100, missing: 0, not_finite: 0 })), []);
  });

  test("a row still counting or failed has no notes", () => {
    assert.deepEqual(viewer(statsRow(column("text"), undefined)), []);
    assert.deepEqual(viewer(statsRow(column("text"), { failed: "no" })), []);
  });

  test("in a comparison, a note both files have is said once, and any other names its file", () => {
    const nan = row("float", { rows: 100, missing: 0, not_finite: 12 });
    assert.deepEqual(both(nan, nan), [
      { words: "12 values are NaN or infinite. The range and the histogram leave them out." },
    ]);
    const fewer = row("float", { rows: 100, missing: 0, not_finite: 2 });
    assert.deepEqual(both(nan, fewer), [
      {
        side: "left",
        words: "12 values are NaN or infinite. The range and the histogram leave them out.",
      },
      {
        side: "right",
        words: "2 values are NaN or infinite. The range and the histogram leave them out.",
      },
    ]);
    assert.deepEqual(both(undefined, nan), [
      {
        side: "right",
        words: "12 values are NaN or infinite. The range and the histogram leave them out.",
      },
    ]);
  });

  test("in a comparison, a far note of both files past one fence is said once, with one link", () => {
    const far = (high: number) =>
      row("integer", {
        rows: 10,
        missing: 0,
        mean: 20,
        median: 5,
        decimals: 0,
        far_below: 0,
        far_above: 1,
        far_high: high,
      });
    const said = "1 value is far above the rest. It moves the mean to 20.00, but the median is 5.";
    const link = (title: string, high: number) => ({
      said: "1 value",
      rest: " is far above the rest. It moves the mean to 20.00, but the median is 5.",
      title,
      conditions: [when(">", high)],
    });
    assert.deepEqual(both(far(12), far(12)), [
      { words: said, link: link("1 far above: show rows", 12) },
    ]);
    // Past another fence, the same words are each file's note: its link names its file.
    assert.deepEqual(both(far(12), far(14)), [
      { side: "left", words: said, link: link("1 far above in a.csv: show rows", 12) },
      { side: "right", words: said, link: link("1 far above in b.csv: show rows", 14) },
    ]);
  });
});

/**
 * The links of the column details to the rows (ADR-0109): the conditions a
 * histogram bar, a common value and the far values add to the filter.
 */
describe("the links of the column details to the rows", () => {
  const column = (type: ColumnStats["type"]) => ({ key: "c", name: "c", type, hidden: false });
  const row = (type: ColumnStats["type"], given: Partial<ColumnStats>) =>
    statsRow(column(type), { stats: answer({ type, ...given }) });
  const when = (op: "=" | ">" | ">=" | "<" | "<=", value: number | string) => ({
    kind: "condition" as const,
    column: "c",
    op,
    value,
  });
  // Polars' bins: the first holds its low edge, and each holds its high edge.
  const bars = row("float", {
    histogram: { counts: [3, 2, 2], edges: [0, 2.5, 5, 7.5] },
  });

  test("a bar is past its low edge to its high edge; the end bars need only their inner edge", () => {
    // No value is below the min or above the max, so the first and the last bar say one edge.
    assert.deepEqual(barLink(bars, 0), [when("<=", 2.5)]);
    assert.deepEqual(barLink(bars, 1), [when(">", 2.5), when("<=", 5)]);
    assert.deepEqual(barLink(bars, 2), [when(">", 5)]);
    assert.equal(barLink(bars, 3), undefined);
  });

  test("a float with NaN or infinities keeps them out of its end bars: they stop at the min and the max", () => {
    const held = row("float", {
      histogram: { counts: [3, 2, 2], edges: [0.25, 2.5, 5, 7.75] },
      not_finite: 2,
    });
    assert.deepEqual(barLink(held, 0), [when(">=", 0.25), when("<=", 2.5)]);
    assert.deepEqual(barLink(held, 2), [when(">", 5), when("<=", 7.75)]);
  });

  test("far values past the ends keep out of the end bars: each says both its edges", () => {
    // The engine bins a number between its fences, so far values are below the first edge and above the last.
    const far = row("integer", {
      histogram: { counts: [3, 2, 2], edges: [10, 12.5, 15, 17] },
      far_low: -4,
      far_high: 32,
      far_below: 1,
      far_above: 2,
    });
    assert.deepEqual(barLink(far, 0), [when(">=", 10), when("<=", 12.5)]);
    assert.deepEqual(barLink(far, 1), [when(">", 12.5), when("<=", 15)]);
    assert.deepEqual(barLink(far, 2), [when(">", 15), when("<=", 17)]);
    const above = row("integer", {
      histogram: { counts: [3, 2], edges: [10, 12.5, 15] },
      far_below: 0,
      far_above: 2,
    });
    assert.deepEqual(barLink(above, 0), [when("<=", 12.5)]);
    assert.deepEqual(barLink(above, 1), [when(">", 12.5), when("<=", 15)]);
  });

  test("a bar's link writes its edges as its hover card says them", () => {
    const long = row("float", {
      histogram: { counts: [1, 1, 1], edges: [0.1234567, 55.75, 61.5, 98.7654321] },
    });
    const titles = histogramBars(long.histogram!, 100, 10).map((bar) => bar.title);
    assert.deepEqual(titles, [
      "0.1234567 – 55.75: 1 row",
      "55.75 – 61.5: 1 row",
      "61.5 – 98.7654321: 1 row",
    ]);
    assert.deepEqual(barLink(long, 1), [when(">", 55.75), when("<=", 61.5)]);
  });

  test("a datetime's bar is said as the filter reads it, without its zone", () => {
    const moments = row("datetime", {
      histogram: {
        counts: [1, 1, 1],
        edges: [
          "2024-01-01 00:00:00 CET",
          "2024-01-02 00:00:00 CET",
          "2024-01-03 00:00:00 CET",
          "2024-01-04 00:00:00 CET",
        ],
      },
    });
    assert.deepEqual(barLink(moments, 1), [
      when(">", "2024-01-02 00:00:00"),
      when("<=", "2024-01-03 00:00:00"),
    ]);
  });

  test("the one bar of a column of one value is that value", () => {
    const one = row("integer", { histogram: { counts: [9], edges: [4, 4] } });
    assert.deepEqual(barLink(one, 0), [when("=", 4)]);
  });

  test("a date's bars are between its edges as the grid draws them", () => {
    const days = row("date", {
      histogram: { counts: [1, 1], edges: ["2024-01-01", "2024-01-05", "2024-01-09"] },
    });
    assert.deepEqual(barLink(days, 1), [when(">", "2024-01-05")]);
    assert.deepEqual(barLink(days, 0), [when("<=", "2024-01-05")]);
  });

  test("a common value is = that value, at its column's type", () => {
    assert.deepEqual(valueLink(row("integer", {}), "12"), [when("=", 12)]);
    assert.deepEqual(valueLink(row("float", {}), "-0.5"), [when("=", -0.5)]);
    assert.deepEqual(valueLink(row("text", {}), "007"), [when("=", "007")]);
    assert.deepEqual(valueLink(row("boolean", {}), "true"), [when("=", "true")]);
    assert.deepEqual(valueLink(row("text", {}), ""), [when("=", "")]);
  });

  test("a value the filter cannot say has no link", () => {
    assert.equal(valueLink(row("text", {}), `it's "x"`), undefined);
    assert.equal(valueLink(row("text", {}), "two\nlines"), undefined);
    // Past 2^53 a whole number is another number to the filter.
    assert.equal(valueLink(row("integer", {}), "12345678901234567890"), undefined);
  });

  test("the far values are past the fences the engine counted them at", () => {
    // The engine rounds the fences Q1 − 3 × IQR and Q3 + 3 × IQR outward, short.
    const far = row("integer", {
      q25: 10,
      q75: 20,
      far_below: 1,
      far_above: 3,
      far_low: -21,
      far_high: 51,
      min: "-90",
      max: "900",
    });
    assert.deepEqual(farLinks(far), [
      {
        way: "below",
        label: "‹ 1 far below",
        title: "1 far below: show rows",
        conditions: [when("<", -21)],
      },
      {
        way: "above",
        label: "3 far above ›",
        title: "3 far above: show rows",
        conditions: [when(">", 51)],
      },
    ]);
  });

  test("no far value has no link", () => {
    assert.deepEqual(
      farLinks(row("integer", { far_low: 1, far_high: 2, far_below: 0, far_above: 0 })),
      [],
    );
    assert.deepEqual(farLinks(row("text", {})), []);
  });

  test("a float with NaN or infinities keeps them out: the far values stop at the min and the max", () => {
    const far = row("float", {
      far_low: -2,
      far_high: 5,
      far_below: 2,
      far_above: 1,
      min: -40.5,
      max: 99,
      not_finite: 4,
    });
    assert.deepEqual(
      farLinks(far).map(({ conditions }) => conditions),
      [
        [when("<", -2), when(">=", -40.5)],
        [when(">", 5), when("<=", 99)],
      ],
    );
  });
});

describe("a share", () => {
  test("is a whole percent, and a sliver is said as one", () => {
    assert.equal(share(61, 100), "61%");
    assert.equal(share(1, 1000), "<1%");
    assert.equal(share(999, 1000), ">99%");
    assert.equal(share(0, 100), "0%");
    assert.equal(share(0, 0), "—");
  });
});

describe("the histogram", () => {
  const HISTOGRAM = { counts: [4, 0, 2, 1], edges: [0, 2.5, 5, 7.5, 10] };

  test("draws one bar per bin", () => {
    assert.equal(histogramBars(HISTOGRAM, 200, 40).length, 4);
  });

  test("scaled to the tallest, side by side across the width", () => {
    const bars = histogramBars(HISTOGRAM, 200, 40);
    assert.deepEqual(
      bars.map((bar) => bar.height),
      [40, 0, 20, 10],
    );
    assert.deepEqual(
      bars.map((bar) => bar.x),
      [0, 50, 100, 150],
    );
    assert.ok(bars.every((bar) => bar.y + bar.height === 40));
  });

  test("a bar's tooltip gives its range and its count", () => {
    const bars = histogramBars(HISTOGRAM, 200, 40);
    assert.equal(bars[0]!.title, "0 – 2.5: 4 rows");
    assert.equal(bars[3]!.title, "7.5 – 10: 1 row");
  });

  test("a date's edges are said as dates", () => {
    const bars = histogramBars({ counts: [3], edges: ["2024-01-01", "2024-01-21"] }, 100, 10);
    assert.equal(bars[0]!.title, "2024-01-01 – 2024-01-21: 3 rows");
  });

  test("a column of one value is one bar, said as that value", () => {
    const bars = histogramBars({ counts: [7], edges: [7, 7] }, 100, 10);
    assert.equal(bars.length, 1);
    assert.equal(bars[0]!.width, 100);
    assert.equal(bars[0]!.title, "7: 7 rows");
  });

  test("an edge is said in full, as the link writes it: never cut or rounded", () => {
    // The engine sends the inner edges short; the two ends are the min and the max values.
    assert.equal(edge(1234567.5), "1234567.5");
    assert.equal(edge(-98765432.1), "-98765432.1");
    assert.equal(edge(12.3456789), "12.3456789");
    assert.equal(edge("2024-01-01"), "2024-01-01");
  });
});

/**
 * A comparison's histogram (ADR-0111): the two files' bars mirrored at the
 * same edges, the left file's up and the right file's down, each bar as high
 * as its share of its file's rows in the histogram, on one scale.
 */
describe("a comparison's mirrored histogram", () => {
  const column = { key: "c", name: "c", type: "integer" as const, hidden: false };
  const row = (given: Partial<ColumnStats>) =>
    statsRow(column, { stats: answer({ type: "integer", ...given }) });
  const files = { left: "a.csv", right: "b.csv" };
  const both: Side[] = ["left", "right"];
  const when = (op: "<" | ">" | ">=" | "<=", value: number) => ({
    kind: "condition" as const,
    column: "c",
    op,
    value,
  });
  const EDGES = [0, 5, 10, 15, 20];
  // A small file of 4 rows beside a large one of 4,000 of the same shape.
  const small = row({ histogram: { counts: [2, 1, 1, 0], edges: EDGES } });
  const large = row({ histogram: { counts: [2000, 1000, 1000, 0], edges: EDGES } });
  const heights = (bars: { height: number }[]) => bars.map((bar) => bar.height);

  test("each bar is its share of its file's rows, on one scale: a small file's bars are as high as a large one's", () => {
    const drawn = mirroredHistogram(
      { sides: both, rows: { left: small, right: large }, files },
      200,
      40,
    );
    assert.equal(drawn?.shared, true);
    const [up, down] = drawn!.halves;
    assert.equal(up!.side, "left");
    assert.equal(down!.side, "right");
    assert.deepEqual(heights(up!.bars), [40, 20, 20, 0]);
    assert.deepEqual(heights(down!.bars), [40, 20, 20, 0]);
    // The left file's bars stand on the axis; the right file's hang from it.
    assert.ok(up!.bars.every((bar) => bar.y + bar.height === 40));
    assert.ok(down!.bars.every((bar) => bar.y === 0));
  });

  test("the largest share of the two files is the full height", () => {
    const even = row({ histogram: { counts: [1, 1, 1, 1], edges: EDGES } });
    const drawn = mirroredHistogram(
      { sides: both, rows: { left: small, right: even }, files },
      200,
      40,
    );
    // The left's first bar holds half its rows; the right's each hold a quarter.
    assert.deepEqual(heights(drawn!.halves[0]!.bars), [40, 20, 20, 0]);
    assert.deepEqual(heights(drawn!.halves[1]!.bars), [20, 20, 20, 20]);
  });

  test("a bar's hover text says each file's count", () => {
    const drawn = mirroredHistogram(
      { sides: both, rows: { left: small, right: large }, files },
      200,
      40,
    );
    const title = "0 – 5: a.csv 2 rows · b.csv 2,000 rows";
    assert.equal(drawn!.halves[0]!.bars[0]!.title, title);
    assert.equal(drawn!.halves[1]!.bars[0]!.title, title);
  });

  test("where the edges are not the same, each side that has bars is drawn alone in its half", () => {
    const other = row({ histogram: { counts: [1, 1], edges: [100, 150, 200] } });
    const drawn = mirroredHistogram(
      { sides: both, rows: { left: small, right: other }, files },
      200,
      40,
    );
    assert.equal(drawn?.shared, false);
    assert.equal(drawn!.halves[0]!.bars[0]!.title, "0 – 5: 2 rows");
    assert.equal(drawn!.halves[1]!.bars[0]!.title, "100 – 150: 1 row");
    const one = mirroredHistogram({ sides: both, rows: { right: large }, files }, 200, 40);
    assert.equal(one?.shared, false);
    assert.deepEqual(
      one!.halves.map((half) => half.side),
      ["right"],
    );
    assert.ok(one!.halves[0]!.bars.every((bar) => bar.y === 0));
    const none = mirroredHistogram({ sides: both, rows: { left: row({}) }, files }, 200, 40);
    assert.equal(none, undefined);
  });

  test("a bar's link keeps out the far values of either file", () => {
    const far = row({
      histogram: { counts: [3, 1, 0, 0], edges: EDGES },
      far_below: 2,
      far_low: -10,
    });
    // The left has no far value, but the right's are below the first edge, so the first bar says both.
    assert.deepEqual(barLink(small, 0, far), [when(">=", 0), when("<=", 5)]);
    assert.deepEqual(barLink(small, 0), [when("<=", 5)]);
  });

  const fars = (given: Partial<ColumnStats>) =>
    row({ q25: 1, q75: 2, far_low: -21, far_high: 51, far_below: 0, far_above: 0, ...given });

  test("one far link where the two files have the same count past the same fence", () => {
    const rows = { left: fars({ far_above: 3 }), right: fars({ far_above: 3 }) };
    assert.deepEqual(mirroredFarLinks({ sides: both, rows, files }), [
      {
        way: "above",
        label: "3 far above ›",
        title: "3 far above: show rows",
        conditions: [when(">", 51)],
      },
    ]);
  });

  test("a far link for each file, with its square, where the count or the fence is not the same", () => {
    const rows = {
      left: fars({ far_above: 3 }),
      right: fars({ far_above: 2, far_high: 60, far_below: 1 }),
    };
    assert.deepEqual(mirroredFarLinks({ sides: both, rows, files }), [
      {
        way: "below",
        side: "right",
        label: "‹ 1 far below",
        title: "1 far below in b.csv: show rows",
        conditions: [when("<", -21)],
      },
      {
        way: "above",
        side: "left",
        label: "3 far above ›",
        title: "3 far above in a.csv: show rows",
        conditions: [when(">", 51)],
      },
      {
        way: "above",
        side: "right",
        label: "2 far above ›",
        title: "2 far above in b.csv: show rows",
        conditions: [when(">", 60)],
      },
    ]);
  });

  test("a viewer's far links name no file", () => {
    const rows = { left: fars({ far_above: 3 }) };
    assert.deepEqual(mirroredFarLinks({ sides: ["left"], rows, files }), farLinks(rows.left));
  });
});
