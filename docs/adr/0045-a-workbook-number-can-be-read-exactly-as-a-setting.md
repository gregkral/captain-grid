# A workbook number can be read exactly, as a setting that is off

**Amends [ADR-0043](0043-a-workbook-number-is-compared-at-nine-places.md).** ADR-0043 accepted that a workbook number reads rounded to nine decimal places, because the fix costs every user a slower read. That is still the default. **`tabdiff.exactWorkbookNumbers` turns the fix on, for the users whose workbooks hold numbers past the ninth decimal place.** It is off by default, because every user would pay for it and business spreadsheets rarely need it.

## The limitation

fastexcel, which is polars' `calamine` engine, renders a stored number as text rounded to nine decimal places and spelt out in full. ADR-0017 reads every workbook column as text, so `1e-10` reads as `0`, `1/3` as `0.333333333`, and two numbers that differ only past the ninth place read as the same. The digits are lost inside fastexcel, before polars sees the column, so no expression can put them back.

**It is a workbook problem only.** A csv is text already, and its cells are read as the characters the file holds. A parquet float is cast to text by polars, which writes the shortest text that reads back as the same double. Neither goes through fastexcel's rendering. An `.xls`, an `.xlsm`, an `.xlsb` and an `.ods` do, and the setting applies to them too, in a viewer and a comparison alike.

## What the setting does

With it on, the sheet is read twice: as text, as before, and a second time as floats. Then, per column and in one polars expression (ADR-0015), a cell whose text reads as a number other than its float takes the float's own text, the shortest that round-trips: `1e-10`, `0.3333333333333333`. Every other cell keeps its text:

- A number the text already holds exactly keeps calamine's spelling, so `5` stays `5` and its column stays an integer column (ADR-0044). So does a long spelling of an exact double: `1e308` as 309 digits, `123456789.1234568` as `123456789.123456806`. They read back as the double the cell stores. Rewriting them would need to know that the cell held a number and not text, and neither read says.
- A text cell the float read turns into a number, like `007` or `0.1000000001`, reads as that same number from its text, so it keeps its text as written.
- A date, a boolean and text that is not a number read as no float, and keep their text. ADR-0017's `n/a` and date rulings are unchanged.

polars drops a row that is empty to a read, and a header row or a row of dates is empty to the float read. So neither read drops rows, the two line up cell for cell, and the merged frame drops the rows the text read alone would have dropped.

**The setting reaches the engine as an environment variable** (`TABDIFF_EXACT_WORKBOOK_NUMBERS`), set as each engine starts, because the engine reads a file when it starts. A viewer or a comparison already open keeps the reading it has. Only one opened after the change reads the other way. The window's engines share one cache (ADR-0044), and two of them can have been started either side of a change, so for a workbook the setting is part of the parquet's name, and an exact reading and a rounded one are two parquets.

**Epsilon still applies.** A comparison compares numbers to fifteen significant digits (ADR-0006) and within `tabdiff.epsilon`, which defaults to `0.00001` (ADR-0041). With only this setting on, `1e-10` and `2e-10` read exactly and show in the viewer, but they still compare as equal. A user who wants differences that small reported lowers epsilon too, and the setting's description says so.

## The cost

Measured on a 200,000 x 10 sheet of floats (2026-09-26, dev machine, two runs each): the text read took 0.68s and 0.70s, and the exact read took 1.08s and 1.09s, **about 57% slower**. That agrees with ADR-0043's estimate. With the setting off, nothing extra runs and the parquet names are the same as before, so users who leave it off pay nothing.

## Review this periodically

This setting works around a limitation that fastexcel could remove, by rendering a number as text that round-trips or by exposing each cell's type. **Check it whenever polars or fastexcel is upgraded (`pyproject.toml`, ADR-0034), and at least once a release.** `specimens/workbook-float-digits.xlsx` is the tripwire: its approved reading is the rounded one, so a fastexcel that stops rounding fails that specimen. When that happens, the default read is exact for free, and this setting, `_exact_sheet` in `reader.py` and the `generated.DISAGREE` mask for workbooks should all be removed.

**Considered Options**: on by default (exact for everyone, but every workbook opens about 60% slower, for a case ADR-0043 judged rare); a setting per comparison, carried in the profile beside the sheet (it is about how the user's workbooks are, not about one pair, and ADR-0041 moved settings like that out of the tab); replacing every numeric cell with the float's text, not only those that lost digits (it would turn an integer column into floats and rewrite a text cell like `0.10`, since neither read says which cells were text); re-reading the open tabs when the setting changes (left for later; reopening does it).

**Consequences**: ticket 14 is done, as a setting. The cross-format property of ticket 02 and the specimens still run on the default reading, so `generated.DISAGREE` stays. `test_readers.py` holds the exact reading to the specimen's stored doubles, and holds the rest of the workbook to its text.
