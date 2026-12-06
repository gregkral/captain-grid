# A column only one file has changes no row

*Turned back on 2026-10-07: a column only one file has now changes every row both files have. See the last amendment.*

A column present on one side and absent on the other is a difference between the two files' **schemas**, not between any pair of rows. It is counted once, as an added or removed column, and it takes no part in any row's verdict: two rows that agree on every column both files have are unchanged, whatever columns only one of them carries. The cells are still drawn — the value on the side that has it, a blank opposite — because the user should see what the other file is missing; what changes is that the blank is read as the column's absence rather than as a value that differs.

**The old rule said otherwise.** It marked the cell on the side that has it, so every row of a file with an added column read as changed. That was faithful under [ADR-0005](0005-columns-align-by-position.md), where it had almost nothing to do: pairing by position meant an added column was usually the *last* slot, and the wall of red it produced was indistinguishable from the wall of red the shunted pairs were already producing.

**[ADR-0030](0030-columns-pair-by-name.md) is what makes it wrong.** Pairing by name exists to stop one added column reddening a whole file, and it does stop the shunting — but if a one-sided column still marks every row, the user who added one column is shown the same red file for the other reason, and the fix they were promised does not arrive. The reported example is the proof: `aaa.xlsx` against `bbb.xlsx` pairs cleanly under ADR-0030 and still reported ten changed rows out of ten, none of which had a changed value in any column both files have. The two decisions are one decision arriving in two places, and half of it is worth nothing.

**The information is not lost, it moves to where it belongs.** "This file gained two columns and lost one" is a statement about the pair of files, and the summary already says it, once, in a place the user reads once. Restating it on every row spends the row's own signal — the thing the user is scanning for — on a fact they have already been told, and spends it in proportion to the file's height, which has nothing to do with how important the fact is.

**Considered Options**: keep the old rule (rejected — it defeats ADR-0030 in the case ADR-0030 was written for); mark such rows with a third status, neither changed nor unchanged (rejected — the status is a verdict on a row, and inventing a value for it would ripple through the filter, the summary and the wire for a fact the summary already carries); count the one-sided column's cells as [[unimportant difference]]s, so they are visible under the minor tier but never significant (rejected — the unimportant tier is for differences a *rule* excuses, ADR-0004 and ADR-0006, and a column that is simply not there is not a difference the user might want to see excused; it would also make the minor count grow with the row count for the same reason the significant one did).

**Consequences**: a comparison of two files whose shared columns agree now reads as unchanged throughout even where the schemas differ, so the column counts in the summary are the only thing saying the files are not the same shape — which makes those counts load-bearing rather than decorative. `column-inserted-middle`, `column-order-swapped`, `key-with-inserted-column` and `kitchen-sink` change their verdicts. `column-renamed` is not among them: a rename's two one-sided columns no longer redden any row. A column the profile marks ignored was already excluded from row verdicts, so nothing about the ignored role changes; the difference is that a one-sided column no longer needs the ignored role to stop it reddening the file.

## Amendment: the blank opposite is hatched, and the column is marked as an orphan row is

The "blank opposite" was drawn as the cell of an ordinary column, and the side that had the column was painted in the removed pink with red ink, an added column included and on both sides. So a column that changed no row was the loudest thing on screen, louder than the changed cells this ADR exists to keep in view. A one-sided column is now marked as an [[orphan row]] is, for the same reason: it is there on one side only. On the side that has it, its cells and header take the added fill (right) or the removed fill (left), in the editor's ink, and the header carries the orphan's `+` or `−`. The side without it is hatched, as the missing side of an orphan row is, header included, and the hatching holds across the other side's orphan rows. A blank cell would read as an empty value; the hatching reads as no column.

## Amendment: a pair with a one-sided column opens on every row

*Withdrawn by the amendment "a one-sided column changes every row", below.*

Because a one-sided column changes no row, the differences lens hid its values on every row that did not differ for another reason, and on every row where none did. So a pair of files with a column only one of them has opens on the whole file, where every value of the column shows (ADR-0012, its amendment). No verdict changes: the rows stay unchanged, and *Hide unchanged rows* goes back to the differences.

## Amendment: an ignored one-sided column is not a difference

A one-sided column can be set to ignored, from its header. An ignored column's differences are unimportant (ADR-0004), and a one-sided column is no exception. Before, an ignored one-sided column still opened the pair on the whole file, and it kept the "no differences" panel away, so a pair that differed only in that column showed every row, all unchanged, with nothing to say why. Now only a one-sided column that is not ignored counts (`opensWhole` and `sameness`, `summary.ts`, from the columns, not from the summary's counts). `opensWhole` is gone since the last amendment; `sameness` keeps the rule. Where nothing else differs, the panel shows and names the column with the file that has it: "Differing only in columns set to ignored: region (only in the right file)." The summary still counts the column as added or removed, because it is still only in one file.

## Amendment: a one-sided column changes every row

*Ruling of 2026-10-07. This replaces the decision at the top of this ADR.*

An unchanged row is now the same in every column, as a [[quiet column]] is a column with no change in any row (ADR-0023). A column only one file has holds a value on one side and no column on the other, so every row that both files have differs in it: the row is changed, and the column is named among its changed columns. An [[orphan row]] is not counted for it, as for any column. The summary still counts the column once, as added or removed, and now also counts each row that differs in it, so its header carries a count.

The user asked for this rule: a row with any difference, from an added or a removed column included, is not an unchanged row. The reason above was that a fact about the schemas used up the signal of each row. A simpler rule is more important: *unchanged* means *nothing differs*. So `kitchen-sink` changes its verdict again, and `column-renamed` changes its verdict for the first time: we pair by name (ADR-0030), so the old and new names are a removed and an added column, and each row is changed.

A one-sided column set to ignored differs on every row too, but as an [[unimportant difference]] (ADR-0004), so it changes no row, and the "no differences" panel still names it. A column a file could not read (ADR-0042) still changes no row: it has a column on both sides, and only its values are missing.

The comparison opens on its differences again, whatever its columns (ADR-0012). There are no unchanged rows to hide where a column is one-sided, so the differences are every row both files have, and `opensWhole` is gone.
