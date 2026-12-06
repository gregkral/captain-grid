# The viewer's filter is typed into one bar, not picked per column

*Extended by [ADR-0062](0062-a-comparisons-filter-is-asked-of-each-file.md): the filter is no longer the viewer's alone.*

The viewer spec planned its [[filter]] the way Data Wrangler has it: a popover from each column's `⋮` offering the conditions that fit the column's type, one filter per column, ANDed, shown as chips. **We replaced it before building it with a single [[filter bar]] under the header, where the whole filter is typed as one expression and run on Enter** — [[search term]]s that match any cell (`harrow`), column conditions (`[cost] > 32.32`), `and`/`or`/`not` and parentheses. Emptying the bar needs no Enter: the moment it holds nothing, every row is shown again and any run in flight is stopped, since an empty bar can only mean one thing and costs no pass over the file. The users are developers: typing `(green and rose) or [end_date] > 2025-12-9` is faster than three popovers, and it says things the popovers could not — an OR across columns, and a search of every cell. There is no second way to filter: two sources of truth would each need to explain the other.

The text is parsed in the webview, which already knows every column's name and [[column type]], so errors and the `[` column picklist need no round trip; what reaches the engine is the parsed tree, never the text, and the engine builds one polars expression from it and checks the types again (ADR-0015). A value is read at its column's type whether or not it is quoted, so `'true'` and `true` are the same boolean; an ordering comparison on a text column is refused rather than compared alphabetically, because `2025-12-9` sorts after `2025-12-10` as text.

Measured on 2026-09-23, a 21,702,944-row x 6-column csv read through its typed parquet, searching for `harrow`:

| whole-row search | time |
|---|---|
| `concat_str` of every column, lowercased, `contains` | 3.32s |
| `any_horizontal` of each column lowercased then `contains` | 3.58s |
| `any_horizontal` of each column `contains("(?i)…")` | 1.42s |
| the same over only the columns whose type can hold the term | **0.24s** |
| `[qty] > 5 and [status] = shipped` | 0.02s |

So a search term is an `any_horizontal` of a case-insensitive regex per column, skipping columns whose drawn text cannot contain it (an integer column for `harrow`): the cost was the casting of numbers to text, not the matching. Since the filter could be copied as polars (viewer ticket 19), the columns drawn alike are asked together, `pl.col("a", "b").cast(pl.String).str.contains(…)`, which reads as one line and measured the same: 0.22s against 0.23s on the same file (2026-09-24). Concatenating the row was the slowest, allocated a row-wide string per row, and could match across a cell boundary.

**Considered Options**: the per-column popovers and chips of the original spec (slower to use, AND only, no whole-row search); both, with chips ANDed to the bar (two sources of truth); a SQL box over polars' `SQLContext` (no whole-row search, and SQL's quoting is heavier than `[name]` for the common case); parsing in the engine (a round trip per keystroke for errors and completion).
