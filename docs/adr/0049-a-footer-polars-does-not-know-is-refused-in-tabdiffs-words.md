---
Status: accepted
---

# A footer polars does not know is refused in Captain Grid's words

polars reads a parquet's footer with its own Thrift reader. That reader is stricter than the format. It refuses a union variant newer than it, such as parquet-format #584's column order for INT96 or a logical type a reader is meant to ignore. It also refuses a field an old writer left out or wrote with its own meaning. polars 1.44 refuses all three vendored specimens that do this as "File out of specification", which is also its sentence for a damaged footer. The user cannot tell a file they should report upstream from one they should fetch again.

**Such a file is still refused, on both paths, but in Captain Grid's words when its footer is well formed Thrift.** The message says polars' parquet reader does not accept the footer, gives polars' detail in brackets, and says this is most likely a part of the format newer than that reader, or one the writer set down its own way, rather than damage. A footer that is not well formed keeps polars' sentence.

**Well formed is asked of the footer** (`footer.well_formed`), only once polars has refused it: every field's wire type and length must fit, ending where the footer says it ends. A truncated footer, and most damage, fail this check. A bit flip that moves a field to another id does not. That is why the message says "most likely": over 400 single-bit flips in a footer, about half left it well formed.

**Considered options:**

- Wait for polars. The file is refused either way, and until then the user reads a sentence that tells them nothing.
- Rewrite the footer without what polars does not know, and hand polars the result. A parquet opens in the viewer where it is (ADR-0044), and this would copy it or hold it in memory. Captain Grid would also be deciding what an unknown field means, which is the parquet reader's job.
- Match polars' sentence alone. That is the same sentence for damage.

**Consequences:**

- When polars reads a newer footer, the file reads and its specimen's approved reading changes. That is an approval, not a regression.
- A footer damaged but still well formed gets the "most likely not damage" sentence.
- Not yet reported to polars.

Builds on ADR-0044, ADR-0047 and ADR-0048.
