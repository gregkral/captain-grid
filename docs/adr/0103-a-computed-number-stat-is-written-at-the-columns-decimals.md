---
Status: accepted
---

# A computed number stat is written at the column's decimals, and a comparison marks it at the fewer decimals of the two sides

A float sum and a mean were written with 6 significant digits, and the comparison marked a difference by comparing that text. Sums of 1234567.89 and 1234567.49 were both written `1234568`, with no mark: a false "same". **The engine now sends each number column's decimals with its stats. A float sum is written at those decimals, and a mean at those decimals but at least 2. Both have digit grouping and keep at most 15 significant digits (ADR-0006). A comparison marks a mean or a float sum where the two raw values, each rounded to the fewer decimals of the two sides, are not equal.**

**The column's decimals.** A Decimal column's scale, capped at 6. A Float64 or Float32 column's lowest *d* from 0 to 6 at which every finite value is a whole number of 10⁻ᵈ. Float noise (`0.30000000000000004`) gives the cap, 6. An integer column has 0.

**What stays as it is.** Min and max are values of the column, written as the grid writes them, with no padding and no grouping. An integer sum is exact and is compared as written. The number tolerance (epsilon) is for cells and is not used here.

**Considered Options**: *compare the raw values exactly* (rejected: two float sums added in a different order differ in the last bit, so a mark shows where the user sees no difference); *compare the written text* (rejected: `1.50` and `1.500` are the same value and get a mark); *mark a float sum ≈* (rejected: at the column's decimals the sum is as exact as the data, so a ≈ on every float sum tells the user nothing).

**Consequences**: Two means that differ by less than half of the last decimal shown get no mark. They also look the same on screen, so the mark and the screen agree.

**Amendment (2026-11-10): min and max are written as the sum is.** Min and max were written as the grid writes a value, with no grouping and no padding. So one row showed `10276` beside `52,803,226`, and `0.5` beside `12,410.07`. **A number column's min and max are now written at the column's decimals, with digit grouping, as a float sum is. A comparison marks a min or a max where the two raw values are not equal.** The written text is not compared: at each side's own decimals, `1.5` and `1.50` are one value and would get a mark. Min and max are values of the column and are not computed, so an exact comparison is correct, with no rounding to the fewer decimals. A date's, a time's or a text's min and max stay as the grid writes them.
