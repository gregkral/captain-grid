# The viewer reads the types polars gives, and the comparison still reads text

> **Superseded by [ADR-0044](0044-one-reading-for-the-viewer-and-the-comparison.md).** The viewer and the comparison now read a file the same way: a csv or a workbook as text, each column then typed by the first type every value reads as, strictly. The disagreement defended below read as drift in use. This ADR stays as the record of the reasoning being overturned.

ADR-0017 reads every column as text because the comparison needs it: [[inferred type]] is decided per value, so `007` and `7` are the same cell, and a column dtype sampled from the first rows would have destroyed the values that do not fit it. The [[viewer]] asks a different question. Its [[filter]]s, its stats and the type shown in a column's header all need *one type per column*, and a column of text cannot answer "dates between X and Y". **So the viewer reads each source with the dtypes polars gives it, and the comparison keeps ADR-0017 unchanged.** Two readers of the same file disagreeing about what a column is: deliberate, not drift.

## Per source

- **Parquet**, including a debug snapshot: the dtype stored in the file, exact. Scanned in place, not rewritten (ADR-0020's all-text rewrite is the comparison's).
- **CSV**: polars' default inference over the first 100 rows, with `try_parse_dates=True`. When a later value does not fit, polars *raises and names the column* (`could not parse 'n/a' as dtype i64 at column 'id'`); that column is overridden to `String` and the read retried. Retries are bounded by the column count, never the row count.
- **XLSX**: fastexcel's inference, trusted as it stands.

Measured on 2026-09-19, a 5,000,000-row x 6-column csv (249 MB), read to parquet:

| read | time |
|---|---|
| all text (the comparison's path) | 0.18s |
| inferred from 100 rows, dates parsed | 0.17s |
| inferred from the whole file | 3.07s |
| inferred from the whole file, dates parsed | 28.63s |
| `n/a` in the last row, 100 rows | raises in 0.16s, naming the column |

Whole-file inference would have been correct in one pass and was rejected on these numbers; the optimistic read reaches the same types, and pays a retry only on a file that needs one.

## The cost we accept

ADR-0017 measured fastexcel on a 1,201-row sheet with `"n/a"` in the last row of a numeric column: the column comes back `f64` and the value comes back `null`, even with `schema_sample_rows=None`. **In the viewer that cell shows as missing and counts toward Missing.** Accepted: the viewer shows what polars makes of the file, and a second Excel type inferrer beside polars (reading as text and casting each column ourselves) was judged not worth owning for this edge. A csv loses nothing this way; only a workbook can.

**Considered Options**: whole-file csv inference (correct, 18x-170x slower on the measured file); reading xlsx as text and casting column by column in polars (keeps `n/a`, at the price of our own inference rules); a viewer over the comparison's all-text tables (no typed filters or stats at all).
