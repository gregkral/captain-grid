---
Status: accepted
---

# A number cell is drawn with its thousands grouped

**Amends [ADR-0057](0057-a-csvs-decimal-separator-is-the-files-found-by-a-vote.md) and [ADR-0017](0017-the-reader-hands-text-to-the-comparison.md).** The grid drew each cell as the text the file holds, so `897987987` showed with no groups and was hard to read. **In a [[viewer]] and in a comparison, a cell of an integer, float or Decimal [[column type]] is now drawn as a [[grouped number]]: `897,987,987`, `34,878,758,984.8`.** The format is the one `numeral.ts` already uses for every number the tab writes: `,` between groups and `.` before the decimals, whatever the file or the system locale uses. So a European csv's `1.234,5` is drawn `1,234.5`.

**Each value keeps its own decimals.** `5.6` is drawn `5.6`, and `12` in a float column is drawn `12`. A viewer reads `12` as the float `12.0`, so its grid takes off a whole float's `.0` (`-0.0` is drawn `-0`); its copy and its [[value peek]] still give `12.0`, and a Decimal keeps its scale's places. No zeros are added to align a column. A value in exponent form (`1e-10`) is drawn as it is held, because `1e+308` in full is 309 digits. A missing value, `NaN`, `inf` and `-inf` are drawn as before. A minus sign comes before the groups: `-1,234.5`.

**Every integer column is grouped, also a key or a year.** `2026` is drawn `2,026`. One rule the user can see is better than exceptions the user cannot see. If years become a problem, an exception can come later.

**A text column is not grouped,** also where it holds numbers. A text column can hold `3,2` and `5.6` together, and no one format is safe for both.

**What is not grouped.** Cmd+C copies the value without groups (ADR-0056), so a spreadsheet in any locale reads it back as a number. The [[value peek]] shows the value as it is held (ADR-0068). The [[filter]]'s conditions work on values and do not change.

**What follows the drawn text.** The [[column width]] fit measures the grouped text, so a number column gets wider by its commas. In a comparison, the character diff of a changed cell (`characters.ts`) marks the grouped text, so the mark agrees with the screen. A [[search term]] finds a grouped number in its grouped text and in its text without groups: `100123` and `100,123` both find `100,123`, and the mark covers the digits it matched.

**Considered Options**: *pad each value to the column's decimals*, as ADR-0103 does for stats (rejected: the user asked for the decimals each value has); *the file's own separators* (rejected: the tab uses one number format everywhere, and a mixed comparison would draw the same number two ways); *no groups for a key column or for years* (rejected: above); *search the grouped text only* (rejected: an ID pasted from elsewhere has no commas and would stop being found); *copy the grouped text* (rejected: a European spreadsheet reads `1,234.5` as text or as the wrong number).

**Consequences**: ADR-0057's "the grid draws `44,5`" no longer holds for a number column: the grid draws `44.5`, and the copy is still `44,5`. The viewer and the comparison draw a cell from one shared function, with a UI test on each side.
