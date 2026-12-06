---
Status: accepted
---

# The column stats are only on the Columns page

The [[column stats]] were in two places: a popover on the Rows page, opened from a column's type or its `⋮`, and the table of the [[columns page]]. The two showed different stats in different forms, and each new stat had to be drawn two times. **Now the column stats are only on the Columns page: a table with one row for each column, and under it the [[column details]] of the selected column. The popover is gone, in the [[viewer]] and in the comparison.** A click on a column's type on the Rows page, or *Show in Columns* in its `⋮`, opens the Columns page at that column.

**One row is selected, and nothing else.** (Superseded by ADR-0114: the page now selects cells as the grid does.) A click, a double-click or ↑ ↓ Home End selects a row (one column of the file), and the column details show it. No cell, stat column or block can be selected on this page, and Ctrl+C copies the selected row of the table that has the focus. The column details are text that the user can select, so one value can be copied from there. The page opens on the column of the cursor cell, with the column details open. A row of the table does not open the Rows page. A bar of a histogram, a common value or a note's count of far values in the column details does: it adds its condition to the [[filter]] (AND) and opens the Rows page.

**The difference arrows work on this page.** The arrows, Alt+F5 and Shift+Alt+F5 go to the next or the previous column that differs, and the bar says how many columns differ. [[Go to column]] stays dim on this page, and the [[status switch]] stands aside, as before.

**The table holds values only.** Notes ("3 values are far above the rest", "reads as number") and the distribution are in the column details. The table has no Distribution column. A changed stat is drawn as a changed cell of the Rows page (ADR-0086): its fill, its border, and the characters that changed turned over by the same rule, so none are turned over where the two values share less than half of the longer one. Before this change, the Columns page turned the whole value over in that case. There is no other mark.

**What this drops.** A user on the Rows page can no longer read a column's stats without a change of page. The Columns page can no longer select a cell, a stat column or a block, and a copy of one stat over all columns is gone. The text patterns of the popover are gone. Before this change, the arrows were dim on the Columns page, and a double-click or Enter on a column's name opened the Rows page there. Now Enter opens or closes the column details.

**Considered Options**: *keep the popover beside the page* (rejected: two drawings of each stat, and they did not agree); *keep the grid's selection on the page* (rejected: a click must choose the column that the column details show, and a cell selection made the two compete); *a Distribution column in the table* (rejected: the column details show it larger, with one histogram for each file); *a double-click on a row opens the Rows page at that column* (rejected: a click and a double-click both only select, so the user cannot leave the page by accident).
