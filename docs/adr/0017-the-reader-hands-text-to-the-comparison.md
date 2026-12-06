# The reader hands text to the comparison, and the display shows the normalised value

ADR-0014 left one decision open on purpose: an `.xlsx` has no representation for a row of entirely empty cells, the declared range and the stored cells disagree, and *"the choice belongs to whoever writes that code, as a choice, not as whatever the library happens to do."* This is that code. Three rulings, all measured against `pl.read_excel(engine="calamine")` and `fastexcel` 0.21.0 before being taken.

## The reader believes the cells, not the declared range

Measured on hand-built workbooks where `dimension` declares more rows than are stored:

| file shape | what calamine returns |
|---|---|
| range `A1:F7`, cells stored to row 6 | 5 data rows — the trailing blank is gone |
| interior row absent, range covers it | 5 rows, **the gap collapses and rows below shift up** |
| interior row present as `<row r="4"/>`, no cells | 5 rows, gap collapses |
| interior row with six empty inline strings | 6 rows, **the blank row is preserved** |

**We accept this.** It drops a trailing blank row that no cell stores, as ADR-0014's reader believes the cells. That is the case ADR-0014's `trailing-blank-row` fixture was about, and `pl.read_excel` exposes no route to the declared range at all — honouring it means a second, hand-rolled sheet reader living beside polars for one format.

**The cost is named rather than buried, because it is not the trailing case.** An interior row with no stored cells does not become a row of blanks; it *vanishes and shifts every row beneath it up by one*, which is visible in the alignment and not merely in the rendering. A row Excel has actually touched stores cells and survives; a row that was never written does not exist to be read. This does not contradict ADR-0014 — a blank row is still data, and a blank row that is *in the file* is still compared like any other — it settles what "in the file" means.

**The corpus cannot catch this and must not be assumed to.** Under the corpus export the fixtures are JSON tables that never touch a reader, so the reader needs its own tests, built from real workbooks, asserting each row of the table above.

## Every column is read as text

`fastexcel` samples the first 1,000 rows to infer a column dtype, and **silently destroys the values that do not fit it**. Measured on a 1,201-row sheet whose numeric column holds `"n/a"` in the last row:

```
pl.read_excel(engine="calamine")     -> amount: i64, last value: null   <- "n/a" gone
load_sheet(schema_sample_rows=None)  -> amount: f64, last value: null   <- still gone
load_sheet(dtypes="string")          -> amount: str, last value: "n/a"  <- preserved
```

For a diff tool that is the worst available failure: two files that both say `n/a` compare as two blanks, a real change to that cell disappears, and it is invisible on every fixture because it needs a thousand rows to fire. **So every column is read as `String`, on every format.** ADR-0006 infers type per *value* rather than per column, so the comparison wants text in and does its own inference — a native dtype would only be re-parsed. The one risk this appeared to carry does not exist: `dtypes="string"` still resolves a date-formatted cell through its number format, returning `2025-08-05 00:00:00` rather than the serial `45874`.

## The window shows the normalised value

ADR-0011 has `window` return every cell "already formatted as the string to display". Reading as text loses the workbook's number format, so a cell Excel shows as `8/5/2025` arrives as `2025-08-05 00:00:00` and one shown as `£5.00` arrives as `5`. **We display the normalised value.** It is what the corpus snapshots record — they hold `"5"` for `5.00` and `"3.2"` for `3.20` — and it is consistent with ADR-0006's ruling that `007` and `7` hold no difference to report: a tool that compares by inferred type and then renders by stored format would show the user two cells that look different and are declared the same. Carrying per-cell style through the engine to avoid that buys nothing the comparison can use. A date with no time component drops its `00:00:00`, or every date column in every file gains six characters of noise.

**Considered Options**: reconstructing the declared range by reading the sheet XML alongside polars (rejected — a second Excel reader for one edge, against a library that has no hook for it); keeping native dtypes and accepting the sampling risk (rejected — silent value destruction at row 1,001, undetectable by any fixture we have); `dtype_coercion="strict"` so a mixed column raises rather than nulls (rejected as the answer, though it is the honest fallback if reading as text ever proves too slow — it turns a real user's file into an error, and a diff tool that refuses a file is ADR-0010's rejected option); preserving the workbook's number format for display (rejected — it needs a style table threaded through the whole engine, and it puts the rendering at odds with the comparison).

**Consequences**: ADR-0014's open question is closed. The reader gets its own test suite over real workbooks, separate from the corpus, and the four-row table above is its specification. Reading every column as text at 500,000 x 25 is now measured against ADR-0010's budget, since the 3.5s-per-side figure in ADR-0011 was taken with native dtypes: **3.3s a side as text against 2.3s natively, 1.42x** — the workbook read alone, both ways, interleaved with the fastest of two kept — taken by `make budget` on 2026-09-11 and re-takeable there. A second a side, of a thirty-second budget — the ruling is affordable, and reading is not what misses that budget. The comparison is (ADR-0010). And the readers' work loses its carried-over open decision and gains the reader test suite in its place.

Reading as text rounds a workbook number to nine decimal places; ADR-0043 accepts that, and ADR-0045 adds a setting that reads the sheet again as floats to restore the digits.

A legacy `.xls` and a macro-enabled `.xlsm` are read by the same calamine path and held to the same rulings, an `.xlsm`'s macros neither run nor read: the LibreOffice specimens save one sheet as all three, and they read alike, the row with nothing stored gone from each (`engine/tests/test_libreoffice.py`). So is a binary `.xlsb`, which LibreOffice cannot save: calamine's own, vendored beside the `.xlsx` of the same sheet, read alike, the row with nothing stored gone from both (`engine/tests/test_vendored.py`).

LibreOffice's own `.ods` is read by the same path too, and saved from the same sheet it reads as the `.xlsx` does, the row with nothing stored gone, apart from one thing: **its dates.** An `.xlsx` stores a date as a serial number under a date format, which calamine renders as an instant, `2024-01-15 00:00:00`; an `.ods` stores the day itself, `office:date-value="2024-01-15"`, and calamine renders that as written, `2024-01-15`. **We keep the divergence rather than settle it in the reader.** Reading as text leaves nothing to tell an `.ods` date cell from a text cell holding the same ten characters, and giving the date cells a midnight would take a second read of the whole sheet (measured: only a `dtypes="date"` read tells them apart), for a difference the rest of the engine already reads through. Both are a `date` [[column type]] (ADR-0044), the window drops the midnight from both, and ADR-0006's date and time formatting rule, which ships enabled, holds them the same day: an `.ods` compared with its own `.xlsx` has each date as an [[unimportant difference]] and no row changed. With that rule off, each is a change, as a csv's bare date against a workbook's is. The specimens' `date` divergence names both (`engine/tests/examine.py`), and `test_libreoffice.py` holds the comparison to it.
