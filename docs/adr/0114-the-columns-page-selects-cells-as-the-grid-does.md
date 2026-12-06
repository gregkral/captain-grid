---
Status: accepted
---

# The Columns page selects cells as the grid does

ADR-0109 said that the [[columns page]] selects one row and nothing else, and that a copy takes that row. **That part is superseded. The Columns page's stats tables now select as the Rows page's [[grid selection]] does, by the same code, in a [[viewer]] and in a comparison alike. The [[column details]] show the row of the active cell.** The rest of ADR-0109 (the stats only on this page, the difference arrows on it, values only in the table) stays.

**What the page takes from the grid.** A click selects one cell and rings it. Shift+click and Shift+arrows select a block. A click on a stat's heading selects that stat column, and Cmd+click and Shift+click on headings add to it or make a range. The name cell is the row's header. Shift+Space and Ctrl+Space select the rows or the columns of the selected cells. Cmd+C copies as the grid copies: each stat as the table writes it, an absent stat as an empty cell, and the heading of a whole stat column or row. The selected row has no fill. Only the ring and the selected cells are drawn. A screen reader hears the cell: the file column, the stat, the value and, in a comparison, the file.

**What stays the page's own.**
- In a comparison, the selection is in one table only, as a block is in one [[pane]].
- The page's selection is apart from the Rows page's. It is held by the file column and the stat, so a pin changed on the Rows page keeps it.
- The arrows move the active cell in four directions. The details follow the active cell's row: at once on a single press, and at the key-up or 150 ms after the last move while a key is held. ← and → do not change them.
- Home and End move the active cell to the first or the last row, in the same stat column, and clear a block. The grid has no Home or End move of the active cell.
- A click on a stat's heading keeps an active cell, on its row, so the [[column details]] keep their column. The grid's header click (`clickHeader`) drops the active cell.
- Escape clears a block, a stat column or a row, and keeps the active cell. A second Escape closes the details. Enter opens and closes them.
- The page opens with the active cell on the name cell of the cursor cell's column. The difference arrows move the active cell to the next column that differs. They keep its stat column and clear any block.
- No [[selection figures]] (a sum of means says nothing) and no [[value peek]] (the details show each stat in full).

**Why.** A user could not copy one stat, or a block of stats, from the table. The only way was to select text in the details, one value at a time. The page drew the selected row as a band across the table, which the grid never does. One selection model for the whole app also means one set of keys to learn. ADR-0109 rejected the grid's selection because a cell selection and the details' column competed. That does not happen here: the active cell is always on exactly one row, and that row is the column the details show.

**Considered Options**: *cells and blocks only, without stat columns and rows* (rejected: a second set of rules, beside the grid's); *a quiet fill on the active cell's row, to say which column the details show* (rejected: it is the band this change removes, and the details' head names the column); *selection figures on the page* (rejected: they would add stats together).
