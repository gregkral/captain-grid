---
Status: accepted
---

# A typed file has a header row too

ADR-0064 gave a csv and a workbook sheet a [[header row]], and said the parquet, Arrow and JSON lines readers do not have it, because they store their own column names. A user's parquet can still have its real names in a data row: a parquet written from a workbook with a title row has the title as its names and the real header as its first row. **Every file has a header row now, and *Read as* shows for every file.** That consequence of ADR-0064 is replaced.

**The stored names are row 1.** The tab draws a typed file's stored names as its header, so they are row 1, and the first data row is 2, as for a csv (ADR-0065). Header row 2 takes the first data row's values as the column names. The stored names and every row above the new header are not read, as the rows above a csv's header are not read.

**The rows below keep the types the file stores.** A string column of numbers under the new header stays text. The file states its types, and the viewer reads the types polars gives (ADR-0033). To read the rows again for a new type would be a second reader that guesses over the file.

**A cell becomes a name by its text form**, as display and copy give it: a number or a date as its text, a struct or a list as JSON. A null, or a column with no text form such as binary, takes the rule a csv's empty header cell takes. Names that are the same follow the rules for shared column names.

**It is set and kept as for a workbook.** In a [[viewer]] it is read at once and remembered per path. In a comparison it is staged and applied in the [[comparison profile]] (ADR-0013, ADR-0032). *Use Selected Row as Header* sets it. The CLI's `--left-header-row` and `--right-header-row` apply. The `H2` tag shows on the button. For a typed file, *Read as* holds the header row field only. A header row past the file's end refuses the file by name.

**Considered Options**: *keep ADR-0064's consequence* (rejected — the stored names can be wrong, and the user has no other fix in the tab); *read the rows under the new header again for new types* (rejected — see above); *count the stored names as row 0, outside the rows* (rejected — the tab draws them as row 1, and the number beside a row must be the number that makes it the header row).

**Consequences**: a [[snapshot]] (a debugger variable or a notebook output) still has no header row and no *Read as*. It is not a file, it has no path to remember the setting against, and its frame can be fixed in the code that makes it.
