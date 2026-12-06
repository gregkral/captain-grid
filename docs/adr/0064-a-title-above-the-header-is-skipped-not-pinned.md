---
Status: accepted
---

# A title above the header is skipped by the reader, not pinned in the grid

A user's work files often have a title or a note on row 1 or 2, and the column names on row 2 or 3. The first request was to pin that row at the top of the grid, as a [[pinned column]] is pinned. **We do not pin rows. The [[header row]] is part of a side's [[source]]: the user says which row holds the column names, and the reader does not read the rows above it.**

**A pinned row would show the names and fix nothing else.** The grid takes the names from the first row. With a title there, [[column alignment]] pairs the title's cells by name, the real header is a data row that is sorted, filtered, counted and compared, and a title with no delimiter can make detection read the whole csv as one column. All three come from the reader, so the fix is in the reader.

**Nothing guesses the header row.** It is the file's first row until the user changes it. A title row and a header row are both a row of text, and a wrong guess would drop data rows without a sign.

**It is a source setting in every way.** It is per side, since the two files of a comparison need not have the same title. In a comparison it is staged and applied as the delimiter is (ADR-0013, ADR-0032), because new names can change the key, the roles and the column pairing. In a [[viewer]] it is read at once and remembered per file path, as the sheet is, because a work file comes back with the same layout. It is set in *Read as*, which a workbook now has too, with this one setting. It is set by its number, or from a selected row with *Use selected row*. While it is not 0 on a side, the *Read as* button carries a small tag (`H3`, or `H3 · H0` in a comparison), so rows are never gone without a sign.

(2026-10-08, ADR-0065) The tab now numbers rows from 1, as Excel does, or from the number `captainGrid.firstRowNumber` sets. The CLI's `--left-header-row` and `--right-header-row` count from 1 too. The engine, the protocol and the profile still count the setting by place from 0, as below. The numbers and tags below (`H3 · H0`) are the tab's numbers from before ADR-0065.

**It counts rows from 0, as the grid numbers them, and not text lines.** A quoted csv value can hold a line break. An Excel `sep=` first line is not a row, so it is not counted. A row's number in the grid is its row in its file, from 0, with the header row counted: under header row 0 the first data row is 1, and under header row 2 it is 3. So the number drawn beside a row is the number that makes it the header row.

(2026-10-08) This replaces a first version that counted the header row from 1, as Excel does, while the grid numbered the data rows from 0. Then the first data row showed 0 under header row 1, and the number in the field did not match the numbers in the grid. A profile remembered under that count is read one row up (`PROFILE_VERSION` 4), and a viewer's remembered row, which only that version wrote, is not read.

**Detection reads only from the header row on.** The rows the user said to skip do not vote for the delimiter, the encoding or the decimal separator.

**A header row past the file's end refuses the file by name**, as a chosen delimiter or encoding that fails does. The setting stays, so the user can change it.

**Considered Options**: *a pinned row, as a [[lens]]* (rejected, for the reasons above; a row kept in view for another reason, such as a totals row, is a separate feature if it is ever asked for); *pick the row from the empty corner over the row numbers* (rejected — the corner is not drawn when `captainGrid.rowNumbers` is off, and it needs a picking mode); *a field in the bar* (rejected — the bar has no room, and *Read as* is where the other source settings are); *detect the header row* (rejected — see above); *count the header row from 1, as Excel does* (the first version, replaced — see above); *rename Read as to Options* (rejected — the header row is how a file is read, and "Options" says less).

**Consequences**: the parquet, Arrow and JSON lines readers and a [[snapshot]] do not have it, because they store their own column names.

(2026-10-16, ADR-0078) The parquet, Arrow and JSON lines readers now have a header row too: their stored names are row 1, and a later row's values can be the names. A [[snapshot]] still does not have it.
