---
Status: accepted
---

# A list in a legacy layout refuses the file

parquet-format's LIST annotation came after writers had laid lists out their own ways, and the format still asks readers to take them: a repeated field on its own, a repeated primitive under a LIST group, a repeated group that is itself the list. polars 1.44 reads each without an error and wrong. parquet-avro's list of lists `[[1, 2], [3, 4]]` reads as two empty lists; parquet-rs's repeated fields read every list empty, one as missing; a repeated group inside an optional one reads as no rows at all. Every path reads the same wrong thing, so nothing downstream can notice it.

**A column that stores a repeated field anywhere but where the standard puts one refuses the file, by name, on both paths.** The standard's place is a group, the one child of a LIST group, holding its element, or of a MAP group, holding a key and a value. A LIST's group named `array` or `<list>_tuple` is not it, however many fields it holds: the format's backward-compatibility rules make that group the element itself. The message names the first such column. It is ADR-0047's answer for the same reasons: what reads back is a real value, an empty list or no rows, so marking the column (ADR-0042) would still show it; and nothing else in the environment reads the file (ADR-0034).

**Which columns are legacy is asked of the footer** (`footer.layout`), which ADR-0047's footer read now also answers: each schema element's repetition and its converted and logical annotations. polars' schema cannot say it, since it reads the three layouts as ordinary lists.

**The rule was checked against parquet-testing.** Of its 71 files at the vendored commit, it picks out exactly the three polars misreads and none of the ten others that store a list or a map, among them Impala's and Presto's, and lists and maps nested three deep. pyarrow's lists, named `element` or `item`, read.

**Considered options:**

- Wait for polars. A file then reads wrong until it does.
- Refuse only a repeated field with no LIST annotation above it. parquet-avro's two-level list has one, and reads wrong.
- Read the layouts ourselves. That is a parquet decoder, which polars is.

**Consequences:**

- A file with a two-level list that polars happens to read right is refused too. None is known.
- When polars reads these layouts, the refusal and this ADR go, and the three specimens' `apart_from` with them.

Builds on ADR-0042 and ADR-0047.
