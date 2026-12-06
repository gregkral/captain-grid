---
Status: accepted
---

# Save as writes Excel through xlsxwriter

[[Save as]] writes CSV, Parquet and Excel. Polars writes CSV and Parquet by itself, but it writes Excel only through `xlsxwriter`. Until now `xlsxwriter` was only in the `dev` group, for the tests that write workbooks. **`xlsxwriter` is now a runtime dependency of the engine, pinned in the [[managed environment]] (ADR-0034) beside polars and fastexcel.**

**Why xlsxwriter.** It is pure Python, it has no dependencies of its own, and polars' `write_excel` uses it. It also gives what the [[difference file]] needs in Excel: the tab's colours as conditional formats on `_change` and `_columns`, a frozen first row and column filters. Conditional formats are a few rules for the whole sheet. A format on each cell is slow and large at a million rows.

**Considered Options**: *no Excel* (rejected — a user who saves a table often wants to open it in Excel, and CSV loses the types); *openpyxl* (rejected — polars does not write through it, and it is slower on large sheets).

**Consequences**: the managed environment is a little larger, and one more package moves with the pins. Excel is refused for more rows than a sheet holds (1,048,576 with the header), in a viewer and a comparison alike, and the panel says why and what to do. Excel can still read files with fastexcel only; reading does not change.
