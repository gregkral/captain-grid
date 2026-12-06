# A workbook number is compared at nine decimal places

ADR-0017 reads every workbook column as text, and fastexcel writes a stored number as text rounded to nine decimal places and spelt out in full. The generated values that `make fuzz` searches found it:

| cell holds | the comparison reads | a csv or parquet of it reads |
|---|---|---|
| `1e-10` | `0` | `1e-10` |
| `1/3` | `0.333333333` | `0.3333333333333333` |
| `123456789.1234568` | `123456789.123456806` | `123456789.1234568` |
| `1e308` | all 309 digits | `1e+308` |

**We accept it.** A workbook number is compared as that text. The cost is named rather than buried: **every value under 5e-10 reads as `0`**, so a change among such values is not reported, and two numbers that differ only past the ninth place compare as the same. A large number is spelt out to every digit of its double, `1e308` as 309 of them. An xlsx compared with a csv or parquet of the same table can report a number as changed that is the same double spelt two ways. The [[viewer]] reads the workbook with fastexcel's types (ADR-0033) and shows the exact value, so the viewer and the comparison can disagree about a cell's digits.

The digits are gone before polars sees the column, so no expression can restore them: the fix needs a second read of the sheet as floats. Measured on a 200,000 x 10 sheet of numbers (2026-09-25, dev machine, best of two): the text read 0.55s, a float read 0.32s, merging the two per column in polars 0.016s. That is a read about 60% slower on every workbook, paid for by every user, to fix a case that needs values past the ninth decimal place. Business spreadsheets, the files this tool is mostly used on, rarely have any.

**Considered Options**: reading the sheet twice, as text and as floats, and merging the two per column (exact, about 60% slower); reading with fastexcel's types instead of text (exact numbers, but reverses ADR-0017 and cells that do not fit the sampled type go missing again); one text read shared by the viewer and the comparison, cast per column for the viewer (the two agree and the viewer keeps `n/a`, but both are rounded; left for later, not rejected).

**Consequences**: ticket 14 is closed as won't-fix. `generated.DISAGREE` leaves a workbook number the two spellings cannot meet on out of the cross-format agreement, as a ruling rather than a known bug. `specimens/workbook-float-digits.xlsx` keeps the rounded reading as its approved one. That makes it the tripwire: a fastexcel release that renders numbers so they round-trip, or that exposes each cell's type, fails that specimen, and that is the time to revisit this ruling.

ADR-0044 takes the third option: the viewer reads the same text, so it rounds a workbook number the same way and the two no longer disagree about a cell's digits.

ADR-0045 takes the first option as a setting, `tabdiff.exactWorkbookNumbers`, off by default. This ruling stays the default reading, and the setting is for the users who need the digits and will pay the slower read.
