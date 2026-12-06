---
Status: accepted
---

# A column with no text form does not sink the file

A parquet column that polars cannot cast to text — a duration, bytes that are not text — used to make the whole file an `unreadable_file`, on the grounds that nobody had chosen a rendering for it. **Both have a standard one, and it is now chosen: a duration reads as ISO 8601 (`PT1H30M`), binary as lowercase hex.** Anything still without a text form after that does not fail the file either: that column alone is marked unreadable and every other column is read and compared. One column nobody asked about was the likeliest reason a real file would not open at all, and refusing the file to be honest about one column was honest about the wrong thing.

**Binary is hex whatever its bytes are.** Old writers — Impala, parquet-mr before the UTF8 annotation — stored strings as binary with no annotation, and those now read as hex: `abc` is `616263`. Reading a binary column as text wherever every value happens to decode was considered and not taken: one byte that is not UTF-8 would turn every cell of its column to hex, so two files a byte apart would differ in every row, and what a column reads as would turn on its content rather than on what its footer says it is. The [[viewer]] already drew such a column as hex, so the comparison now agrees with it. A setting like Spark's `spark.sql.parquet.binaryAsString`, to read a file's binary as text, is left for when someone asks.

**A time reads as polars prints it** (`12:30:05.000250`, `01:02:03.500`, whole seconds as `12:30:05`). It has a cast to text, but the cast writes whole seconds, so two files that differ only in a time's fraction compared as the same.

**What is still without one is bytes inside a [[nested column]]**: JSON has no bytes, and polars 1.44's `struct.json_encode` panics on them rather than choosing a spelling. Whether a column has a text form is asked of its dtype, which the footer states, never of its values. Such a column reads as missing on the comparison's path and is left out of every row's verdict, the [[row alignment]] and the [[key proposal]]; the [[summary]] counts it and each header says *not compared*, with which file and why. The [[viewer]] holds it as stored and draws each cell *unreadable*, its stats count what is missing and say why, and its sort is offered but not pressable. Giving nested bytes a text form of their own — hex inside the JSON — would need a rendering per nested shape and is left for when someone asks.

**Considered Options**: keep refusing the file and name the column and its type in the reason (honest, and still a tool that does not open the user's file); render every such column through a generic `repr` (a rendering nobody chose, which is what the old rule objected to, and one that changes with the library version).

**Consequences**: a marked column needs a way to be shown as unreadable in both the comparison and the [[viewer]], and it compares as neither equal nor changed. The [[viewer]] draws a duration in the same form, `PT1H30M` where it drew `1h 30m`, so the two read it alike and its search finds `pt1h` rather than `1h`. Builds on ADR-0017 and ADR-0026.
