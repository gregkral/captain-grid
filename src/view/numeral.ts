/**
 * How the tab writes a count or a row number: `709,949`.
 *
 * The viewer and the comparison use this one format, whatever the user's
 * system locale is. Thus a band of unchanged rows, a row number and a file's
 * shape on one screen read alike. Every number the tab writes for a person
 * comes from here, and `numeral.test.ts` holds that no file writes one another
 * way. A file's size is here too, as the ghost's card and the foot say it.
 */

const FORMAT = new Intl.NumberFormat("en-US");

/** A count or a row number, its thousands marked with commas. */
export function numeral(value: number): string {
  return FORMAT.format(value);
}

/** The most digits of a float that are written as they are: ADR-0006's 15. Zeros come after them. */
const FLOAT_DIGITS = 15;

/** The format at each number of decimals a mean, a median or a sum can have: `column_stats.py` caps them at 6. */
const AT_DECIMALS = Array.from(
  { length: 7 },
  (_, decimals) =>
    new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }),
);

/** A whole-number column's median: whole, or a half where it falls between two values. */
const HALF = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** A whole-number column's 25% or 75% quantile: whole, or with the quarter where it falls between two values. */
const QUARTER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/**
 * The stats the Columns page writes with `statNumeral` and compares as
 * written: a mean, a sum, a median, a std dev and the 25% and 75% quantiles.
 * A min and a max are not among them: they are values of the column,
 * compared by value.
 */
export type ComputedStat = "mean" | "sum" | "median" | "std" | "q25" | "q75";

/**
 * Every stat `statNumeral` writes: a `ComputedStat`, and a number column's
 * min and max (ADR-0103's amendment).
 */
export type WrittenStat = ComputedStat | "min" | "max";

/**
 * The format for `stat` at `decimals`. A mean and a std dev have at least 2
 * decimals. A median of a whole-number column has a half where it has one,
 * and a 25% or 75% quantile its quarter. Any other stat has the column's decimals.
 */
function formatOf(stat: WrittenStat, decimals: number | null | undefined): Intl.NumberFormat {
  const places = decimals ?? 0;
  if (stat === "mean" || stat === "std") {
    return AT_DECIMALS[Math.max(places, 2)]!;
  }
  if ((stat === "q25" || stat === "q75") && places === 0) {
    return QUARTER;
  }
  return stat === "median" && places === 0 ? HALF : AT_DECIMALS[places]!;
}

/**
 * A number column's min, max, mean, median, std dev or sum, as the Columns
 * page and its [[column details]] write it (ADR-0103). A float is at the column's
 * `decimals`. A mean and a std dev have at least 2 decimals. A median of whole
 * numbers has a half where it has one. Each has its thousands marked.
 *
 * A whole number or a Decimal comes as its digits. The whole part is grouped
 * as a BigInt and a Decimal's fraction is kept as it comes, so the value never
 * passes through a JS number and keeps every digit. A float keeps at most 15
 * significant digits. A value that rounds to zero has no minus sign. A stat
 * that is absent stays absent.
 */
export function statNumeral(
  value: number | string,
  decimals: number | null | undefined,
  stat: WrittenStat,
): string;
export function statNumeral<T extends null | undefined>(
  value: number | string | T,
  decimals: number | null | undefined,
  stat: WrittenStat,
): string | T;
export function statNumeral<T extends null | undefined>(
  value: number | string | T,
  decimals: number | null | undefined,
  stat: WrittenStat,
): string | T {
  if (value === null || value === undefined) {
    return value as T;
  }
  if (typeof value === "string") {
    return digitsNumeral(value);
  }
  const rounded = Number(value.toPrecision(FLOAT_DIGITS));
  return formatOf(stat, decimals)
    .format(rounded)
    .replace(/^-(?=[0.,]*$)/, "");
}

/**
 * Digits as the engine sends them (`-1234.50`), grouped: the sign and the
 * fraction are kept apart, so `-0.50` keeps its sign.
 */
function digitsNumeral(digits: string): string {
  const [, sign, whole, fraction] = /^(-?)(\d+)(\.\d+)?$/.exec(digits) ?? [];
  if (whole === undefined) {
    return digits;
  }
  return `${sign}${FORMAT.format(BigInt(whole))}${fraction ?? ""}`;
}

/** The short count's units, largest first, each with the power of ten it stands for. */
const SHORT = [
  ["B", 9],
  ["M", 6],
  ["K", 3],
] as const;

/**
 * A count as the bar writes it: exact below 10,000 (`9,999`), and from there
 * K, M or B with at most three digits (`10.2K`, `9.99M`). The digits are cut,
 * never rounded up, so the bar never says more rows than there are.
 *
 * shortcut: from a thousand billion, B has four digits or more (`1000B`). No
 * file the tab opens has that many rows. Add a unit if one can.
 */
export function shortCount(value: number): string {
  const unit = value < 10_000 ? undefined : SHORT.find(([, power]) => value >= 10 ** power);
  if (unit === undefined) {
    return numeral(value);
  }
  const [letter, power] = unit;
  const whole = String(Math.trunc(value / 10 ** power)).length;
  const decimals = Math.max(0, 3 - whole);
  const digits = String(Math.trunc(value / 10 ** (power - decimals)));
  const fraction = digits.slice(whole).replace(/0+$/, "");
  return `${digits.slice(0, whole)}${fraction === "" ? "" : `.${fraction}`}${letter}`;
}

const UNITS = ["KB", "MB", "GB", "TB"];

/** A file's size as a person says it: `512 B`, `23.6 MB`. */
export function size(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  let value = bytes / 1024;
  let unit = 0;
  // By what is printed, so a size a hair under a megabyte is not `1024.0 KB`.
  while (Number(value.toFixed(1)) >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${UNITS[unit]}`;
}
