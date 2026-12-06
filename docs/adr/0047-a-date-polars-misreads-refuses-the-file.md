---
Status: accepted
---

# A date polars misreads refuses the file

Two kinds of parquet date do not read as themselves.

**INT96 timestamps.** Spark, Hive and Impala write a timestamp as INT96, and polars reads one at nanoseconds, where a timestamp holds only 1677 to 2262. Every value outside that range reads as the same `2262-04-11 23:47:16.854775807`. Spark's `9999-12-31`, its `0001-01-01` and the year 290000 then compare equal to each other. That is a silent wrong answer.

**Dates past chrono's years.** A date, or a timestamp at ms or µs, before -262143 or after +262142 has no text polars can give it. polars panics trying, and the panic is not an `Exception`.

**Either one refuses the file, by name, on both paths.** The message says which column holds it. That is the option ADR-0042 turned down for a column with no text form, and it is taken here for three reasons:

- **It is a question about values.** ADR-0042 marks a column by its dtype, so the column is unreadable in every file that stores it that way, whatever the file holds. Here the dtype is fine, and only some values are wrong. Marking a column by its values would make one file's column readable and another's not.
- **It cannot be told apart in the reading.** A misread INT96 comes back as a real timestamp, not a missing one. Reading the rest of the column would compare it, and marking the whole column would hide the values that did read.
- **Nothing can read them.** polars has no option to read INT96 at microseconds, and pyarrow is not in the environment (ADR-0034).

**Which columns are INT96 is asked of the footer.** polars reports an INT96 column and an INT64 one at nanoseconds as the same dtype. An INT64 timestamp can really hold that last nanosecond: pandas' `Timestamp.max` does. So `footer.layout` reads the footer's schema itself, in Thrift's compact protocol. Only a column stored as INT96 is refused for holding the last nanosecond, which INT96 would also reject if it held that instant for real.

**Considered options:**

- Refuse every nanosecond timestamp at `2**63 - 1`. This needs no footer parse, but it refuses pandas' own files.
- Mark the column unreadable, as ADR-0042 does. This fails for the reasons above.
- Read INT96 through pyarrow. This fails ADR-0034, since pyarrow publishes no win_arm64 wheel.

**Consequences:**

- A Spark table with a `9999-12-31` sentinel does not open until polars can read INT96 at another unit.
- Every read of a parquet makes one pass over its date columns: 7 ms over a million rows of six columns.
- The footer parse is code Captain Grid owns. It reads only the start of the footer, the version and the schema, and skips every other field by its wire type.

Builds on ADR-0018 and ADR-0042.
