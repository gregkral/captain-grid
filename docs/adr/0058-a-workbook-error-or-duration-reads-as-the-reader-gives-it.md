---
Status: accepted
---

# A workbook error or duration reads as the reader gives it

Two kinds of workbook cell do not read as themselves, and Captain Grid takes each as the workbook reader gives it rather than refusing the file.

**Error cells read as empty.** A cell holding an error, such as `#N/A` or `#DIV/0!`, reads as an empty cell in viewers and comparisons. Two different errors compare as the same, and an error against an empty cell shows no difference. The workbook reader reports these cells only through pyarrow, which the [[managed environment]] leaves out because pyarrow has no Windows on Arm build (ADR-0034). Errors newer than Excel 2010, such as `#SPILL!` and `#CALC!`, read as their text.

**Duration cells read as dates.** A cell holding elapsed time, formatted like `[hh]:mm:ss`, reads as a date counted from the workbook's first day: `255:10:10` reads as `1900-01-10 15:10:10`. A workbook saved in the 1904 date system, as Excel for Mac once did by default, counts from 1904 instead, so the same duration reads as `1904-01-11 15:10:10`, and two workbooks that differ only in their date system show that cell as changed. The workbook reader gives a duration the same value as a date, so Captain Grid cannot tell the two apart. Dates themselves read the same in both systems.

The README lists both as known limitations.
