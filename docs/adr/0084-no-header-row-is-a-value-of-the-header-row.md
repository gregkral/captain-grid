---
Status: accepted
---

# No header row is a value of the header row

Some files have no column names: their first row is already data. A user can move the [[header row]] down (ADR-0064, ADR-0078), but cannot say that no row holds names. **The header row is now a row number or *none*. It is one setting with two kinds of value, not a second "has header" flag.** A flag beside the number could say "no header, header row 4", which has no meaning.

**With none, every row is data.** The first row is numbered as the first row (ADR-0065). In a workbook, the first row is the sheet's row 1 and not its first stored cell: the empty rows above that cell are data rows, so each row's number is its Excel row. An empty row below it is dropped, as ADR-0017 says, and the columns are named by their place: `column 1`, `column 2` and on. The count starts at 1 whatever `captainGrid.firstRowNumber` says, since a name is kept in profiles, rules and filters, and a display setting must not change it.

**A typed file can have none too.** A parquet, Arrow or JSON lines file stores its names outside its rows (ADR-0078). With none, the stored names become data row 1. A name is text, so every column whose type is not text becomes text by its text form, as display and copy give it. Text columns stay as they are. A column of nested bytes has no text form, so it keeps its type, and its data row 1 is missing. This is not the type guess ADR-0078 rejected: it does not read new types from the rows, and the same file always gives the same columns. Only the columns that cannot hold their name could become text, but that choice is made from the names (`qty` would go to text, `42` would stay int), so it is rejected. The *Read as* hover text says that the columns become text.

**In the tab, none is a *None* checkbox beside the Header row field**, in the [[viewer]] and the comparison alike. With it on, the field shows no number, and the `H` tag on *Read as* is `H–`. *Use selected row* stays on: it turns none off and sets the selected row as the header row. No new palette command is added: the checkbox is reached by the keyboard, and *Use Selected Row as Header* has a command only because it acts on the selection.

**The CLI takes `none`.** `--left-header-row none` and `--right-header-row none`. 0 is still refused, since the CLI counts from 1.

**In a comparison, columns still pair by name.** One side with none and the other with names pairs no column, and every column is one-sided. The user sets none on both sides. Pairing by place for this case only would be a second pairing rule.

**Considered Options**: *a separate "has header" setting* (rejected — see above); *a number that means none, such as 0* (rejected — 0 and -1 are real row numbers under `captainGrid.firstRowNumber`); *an empty field means none* (rejected — unclear, and easy to do by accident); *none for a csv and a workbook only* (rejected — a typed file can change its header row, so it can have none too); *count `column 0` from the row number setting* (rejected — see above); *a palette command for none* (rejected — see above).

**Consequences**: on a typed file with none, sort, filters and [[rule]]s work on the columns as text.
