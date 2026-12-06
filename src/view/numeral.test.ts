/**
 * Every count and row number in the tab is written one way, whatever the
 * user's system locale is (`numeral.ts`).
 */
import { describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { numeral, shortCount, size, statNumeral } from "./numeral.ts";
import { runLabel } from "./switches.ts";
import { markLabel } from "./summary.ts";
import { headerNumber } from "./profile.ts";

/** Runs `body` as on a French Mac: a number written without a locale gets French spaces. */
function inFrench(body: () => void): void {
  const own = Number.prototype.toLocaleString;
  const french = mock.method(
    Number.prototype,
    "toLocaleString",
    function (this: number, locales?: Intl.LocalesArgument, options?: Intl.NumberFormatOptions) {
      return own.call(this, locales ?? "fr-FR", options);
    },
  );
  try {
    body();
  } finally {
    french.mock.restore();
  }
}

test("a numeral marks its thousands with commas", () => {
  assert.equal(numeral(0), "0");
  assert.equal(numeral(709949), "709,949");
  assert.equal(numeral(1234567), "1,234,567");
});

describe("a mean, a median or a sum, written at the column's decimals", () => {
  test("a float sum has the column's decimals and digit grouping", () => {
    assert.equal(statNumeral(1234567.89, 2, "sum"), "1,234,567.89");
    assert.equal(statNumeral(1234567.5, 2, "sum"), "1,234,567.50");
    assert.equal(statNumeral(1234567, 0, "sum"), "1,234,567");
  });

  test("a mean has the column's decimals, but at least 2", () => {
    assert.equal(statNumeral(12.5, 0, "mean"), "12.50");
    assert.equal(statNumeral(1234.5, 1, "mean"), "1,234.50");
    assert.equal(statNumeral(1.5, 3, "mean"), "1.500");
  });

  test("float noise goes at the cap of 6 decimals", () => {
    assert.equal(statNumeral(0.1 + 0.2, 6, "sum"), "0.300000");
    assert.equal(statNumeral(0.1 + 0.2, 6, "mean"), "0.300000");
  });

  test("a whole-number sum is exact in every digit, past any JS number", () => {
    assert.equal(statNumeral("6", 0, "sum"), "6");
    assert.equal(statNumeral("408868845616", 0, "sum"), "408,868,845,616");
    assert.equal(statNumeral("9007199254740993", 0, "sum"), "9,007,199,254,740,993");
    assert.equal(statNumeral("-9007199254740993", 0, "sum"), "-9,007,199,254,740,993");
    assert.equal(
      statNumeral("170141183460469231731687303715884105727", 0, "sum"),
      "170,141,183,460,469,231,731,687,303,715,884,105,727",
    );
  });

  test("a float keeps at most 15 significant digits, with zeros after them", () => {
    assert.equal(statNumeral(1.234567890123457e17, 0, "sum"), "123,456,789,012,346,000");
    assert.equal(statNumeral(1.2345678901234567e20, 0, "sum"), "123,456,789,012,346,000,000");
    assert.equal(
      statNumeral(1.234567890123457e25, 2, "sum"),
      "12,345,678,901,234,600,000,000,000.00",
    );
    assert.equal(statNumeral(12345678901234.56, 2, "sum"), "12,345,678,901,234.60");
  });

  test("a value that rounds to nothing has no minus sign", () => {
    assert.equal(statNumeral(-0.001, 0, "mean"), "0.00");
    assert.equal(statNumeral(-0, 2, "sum"), "0.00");
    assert.equal(statNumeral(-0.25, 0, "mean"), "-0.25");
    assert.equal(statNumeral(-0.001, 2, "median"), "0.00");
    assert.equal(statNumeral(-0, 0, "median"), "0");
  });

  test("a median is written at the column's decimals, with a half where a whole column needs it", () => {
    assert.equal(statNumeral(452145, 0, "median"), "452,145");
    assert.equal(statNumeral(452144.5, 0, "median"), "452,144.5");
    assert.equal(statNumeral(1234.5, 2, "median"), "1,234.50");
    assert.equal(statNumeral(5, 2, "median"), "5.00");
    assert.equal(statNumeral(0.1 + 0.2, 6, "median"), "0.300000");
  });

  test("a stat that is absent stays absent", () => {
    assert.equal(statNumeral(null, 2, "sum"), null);
    assert.equal(statNumeral(undefined, undefined, "mean"), undefined);
  });

  test("it does not take the system's locale", () => {
    inFrench(() => {
      assert.equal(statNumeral(1234567.89, 2, "sum"), "1,234,567.89");
    });
  });
});

describe("a min or a max, written as the sum is", () => {
  test("an integer's has grouping and no decimals", () => {
    assert.equal(statNumeral("10276", 0, "min"), "10,276");
    assert.equal(statNumeral("-42", 0, "max"), "-42");
  });

  test("a float's has the column's decimals, as its sum has, with no minimum of 2", () => {
    assert.equal(statNumeral(0.5, 2, "min"), "0.50");
    assert.equal(statNumeral(3000000.23, 2, "max"), "3,000,000.23");
    assert.equal(statNumeral(3, 0, "max"), "3");
    assert.equal(statNumeral(-0.001, 2, "min"), "0.00");
  });

  test("an Int64 limit value keeps every digit", () => {
    assert.equal(statNumeral("9223372036854775807", 0, "max"), "9,223,372,036,854,775,807");
    assert.equal(statNumeral("-9223372036854775808", 0, "min"), "-9,223,372,036,854,775,808");
  });

  test("a Decimal's keeps every digit, its fraction as it comes", () => {
    assert.equal(statNumeral("12345678901234567890.25", 2, "max"), "12,345,678,901,234,567,890.25");
    assert.equal(statNumeral("-1.50", 2, "min"), "-1.50");
    assert.equal(statNumeral("-0.50", 2, "min"), "-0.50");
    assert.equal(statNumeral("0.000", 3, "min"), "0.000");
  });
});

describe("the short count in the bar", () => {
  test("is exact below 10,000", () => {
    assert.equal(shortCount(0), "0");
    assert.equal(shortCount(9_999), "9,999");
  });

  test("from 10,000 is K, M or B with at most three digits, trailing zeros dropped", () => {
    assert.equal(shortCount(10_000), "10K");
    assert.equal(shortCount(10_268), "10.2K");
    assert.equal(shortCount(268_000), "268K");
    assert.equal(shortCount(1_000_000), "1M");
    assert.equal(shortCount(12_480_311), "12.4M");
    assert.equal(shortCount(1_234_567_890), "1.23B");
  });

  test("is cut and never rounded up, so it never says more rows than there are", () => {
    assert.equal(shortCount(99_999), "99.9K");
    assert.equal(shortCount(999_999), "999K");
    assert.equal(shortCount(9_999_950), "9.99M");
  });
});

test("under a French locale, an unchanged-row band and a row number use the same format", () => {
  inFrench(() => {
    // The locale's own way, which the tab does not take.
    assert.notEqual((709949).toLocaleString(), "709,949");
    assert.equal(runLabel(709949, { unchanged: 709949 }), "709,949 unchanged rows");
    assert.equal(headerNumber(709973, 1).number, "709,974");
    assert.equal(markLabel({ kind: "changed", count: 4096 }), "4,096 rows differ in this column");
  });
});

test("no webview file writes a number other than through numeral", () => {
  const dir = "src/view";
  const writers = readdirSync(dir)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && name !== "numeral.ts")
    .filter((name) =>
      /toLocaleString\(|NumberFormat\(/.test(readFileSync(`${dir}/${name}`, "utf8")),
    );
  assert.deepEqual(writers, []);
});

describe("the file's size while it is read", () => {
  test("a few hundred bytes are counted as bytes", () => {
    assert.equal(size(512), "512 B");
  });

  test("kilobytes and megabytes carry one decimal", () => {
    assert.equal(size(2_048), "2.0 KB");
    assert.equal(size(24_793_192), "23.6 MB");
  });

  test("a workbook past a gigabyte is said in gigabytes", () => {
    assert.equal(size(1_610_612_736), "1.5 GB");
  });

  test("a unit is not stretched to 1024 of itself", () => {
    assert.equal(size(1_048_575), "1.0 MB");
  });
});
