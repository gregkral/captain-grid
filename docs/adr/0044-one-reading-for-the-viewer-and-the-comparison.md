# One reading for the viewer and the comparison, with each column's type found from its text

**Supersedes [ADR-0033](0033-the-viewer-reads-the-types-polars-gives.md).** ADR-0033 had the [[viewer]] read each source with the dtypes polars gives it, while the comparison read text, and called the disagreement deliberate. In use it read as drift. The same workbook showed `price` as text in the viewer and compared it as numbers. A `n/a` at row 1,001 was a missing value in the viewer and a value in the comparison. And the comparison could not say what type a column was at all. **So a file is now read one way, whichever of the two opens it, and a comparison's header shows each side's [[column type]] the way the viewer's does.**

## How a column's type is found

- **Parquet**, including a debug snapshot: the dtype the file stores, as before. The comparison still compares its all-text rewrite (ADR-0020).
- **CSV and workbook**: read as text into the [[normalised parquet]] (ADR-0017, ADR-0020), then each column takes the first of boolean, integer, float, date, datetime and time that **every non-blank value reads as, exactly as written**, and is text otherwise. Boolean is `true`/`false` in any case. Numbers use a decimal point. Dates and datetimes are ISO, and a workbook's `2025-08-05 00:00:00` column is a date when every time is midnight. `44,5`, `1,234`, `$5`, `(5.00)` and `03/08/2026` keep a column text, as do a padded `" 12 "` and a leading zero like `017`. Reading `017` as `17` would lose the zero, and the padding is not a number.

**Strict, not a threshold.** One `n/a` in a million rows keeps the column text. That is ADR-0017's argument carried over to the viewer: nothing in the file disappears, and a column with a stray value says so by being text. A list of null tokens (`n/a`, `NA`, `-`) that count as blank was considered and left for later.

**Ruled out on a sample, proven on the whole column.** Each candidate type is tried against the first 1,000 rows, and only the ones left are checked over every value. The sample can only rule a type out, never accept one, so the answer is the answer the whole-column check gives, and a script asserted that on both files below. Each check is a polars expression over the column (ADR-0015).

**The type is what the column is held and shown as, never how it compares.** A comparison still compares each pair of cells by [[inferred type]] (ADR-0006), so `007` and `7` are still the same cell even though `007` makes its column text. If the type decided the comparison, whether `1.0` and `1` matched would depend on whether some other row of the column said `n/a`. Each [[pane]] shows its own side's type, so the two sides of one column can differ, and that is how a mismatch shows. In a comparison the type is a label and opens no stats.

> **Amended.** Each pane of a comparison now opens its own file's [[column stats]], from the type and from `⋮`, as a viewer does. The stats count that file's rows that the filter lets through; the status switches do not change them. The sentence above about a label no longer applies.

## The parquet is shared by every engine in a VS Code window

ADR-0020 kept the normalised parquets in one temp directory per engine process, and a viewer and a comparison are separate processes (ADR-0038). So viewing a workbook and then comparing it read the workbook twice. **The directory is now one per VS Code window**: the extension makes it, passes it to every engine it starts, and deletes it when the window closes. Directories left behind by a window that crashed are cleared the next time the extension starts. The key is unchanged (path, inode, modification time, change time, size), and so is ADR-0020's rule that a parquet is never deleted while something may scan it. Now nothing is deleted before the window closes. Two engines converting the same file at once both do the work and the atomic move keeps one. That is wasted work, not a wrong answer, and not worth a lock. Keeping the cache across restarts, capped by size, was considered: it would make tomorrow's first open cheap, but it leaves copies of the user's data on disk after VS Code closes. It is left for later.

The viewer keeps a typed parquet of its own, cast from the text one, so the [[copy as polars]] code stays one `scan_parquet(...)` rather than a line of casts per column.

## The cost

Measured on 2026-09-25 on the dev machine, the second of two runs (the first was about a quarter slower across the board):

| file | viewer, before → after | comparison, one side, before → after |
|---|---|---|
| `biga.xlsx`, 904,288 x 54 | 11.2s → 14.5s | 14.2s → 14.4s |
| `csv big.csv`, 2,712,864 x 54 | 0.62s → 1.6s | 0.70s → 1.3s |

Re-measured once built (2026-09-25, same machine, a cold cache): the viewer opens `biga.xlsx` in 14.1s and `csv big.csv` in 1.4s, finding the types costs 0.11s and 0.33s, and a comparison that follows reads neither file again.

The viewer's workbook read is the one real cost: calamine's text read is slower than its typed read, and the viewer now pays for it. Finding the types costs 0.21s on the workbook and 0.59s on the csv. Whichever of the viewer and the comparison opens a file second pays well under a second for it.

**What the viewer gives up**: a workbook number is rounded to nine decimal places, as the comparison's already is (ADR-0043), so `1e-10` shows as `0`. That was ADR-0043's option left open, "one text read shared by the viewer and the comparison, cast per column for the viewer", and it is taken here. ADR-0045's setting gives the digits back to both at once, since they share the reading. **What it gains**: `n/a` is a value and not a missing cell, and a column fastexcel sampled wrong gets the type every value supports. `price` in `biga.xlsx` was text and is now a float.

**Considered Options**: keeping ADR-0033 (two readers, disagreement by design; rejected, above); comparing by column type (rejected, above); a threshold for how many values must fit (rejected: it is fastexcel's silent loss, chosen on purpose); trimming padding before the cast (rejected: `" 12 "` is not a number as written); a cache per process (rejected: the viewer and the comparison never share it); a cache across restarts (left for later).
