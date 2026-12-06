---
Status: accepted
---

# A cell's full value is asked for, not hovered

A value can be wider than its column, or longer than the four lines a row may grow to (ADR-0059). The user must be able to read all of it (TODO). **A [[value peek]] shows the full text of one cell over the grid. It opens from "Show Full Value" on VS Code's own context menu, and from Enter on the active cell. Escape, Enter, its close button or a click outside closes it. Its head shows the key that closes it, "Esc closes", so a user who opened it with the mouse sees the key too.**

**Why not a tooltip.** A tooltip opens on every pause of the pointer, it cannot be scrolled or selected, and it closes when the pointer moves to read it. A long value is exactly what it shows badly.

**Why not double-click.** A double-click on a cell already selects its row ([[grid selection]]). Users have learned that, so it stays.

**Why VS Code's context menu, and not one we draw.** It looks and works as every other right-click in VS Code does, and it can hold more items later. It holds three now: "Show Full Value", "Copy Selection" and "Copy Row". A right-click outside the selection first selects the cell, as Excel does. A row number gives "Copy Selection" and "Copy Row", and a header only "Copy Selection". A [[collapsed run]] marker gives no menu.

**On every cell, not only clipped ones.** To know which cells are clipped, the view must measure each drawn cell, on every scroll. That makes scrolling slower, and an action that is sometimes missing is harder to learn.

**It reads the [[window]], never the [[engine]].** The window already holds each cell's full text, so opening a value peek costs no request, and nothing is added to the open path ADR-0010 guards.

**In a comparison it shows both sides.** The two values are shown one above the other, with the changed characters marked. The view marks them in JS. This is one pair of strings, not a column, so ADR-0015 does not apply. Over 10,000 characters on either side the view does not mark them, because a character diff of that size can stop the tab. It shows both values unmarked and points to the editor. "Open in editor" opens a read-only document, and in a comparison VS Code's diff of the two sides.

**The [[output viewer]] differs.** VS Code's context menu does not reach a notebook output, so there the value peek opens only from Enter. "Open in editor" works there, because the renderer can send messages to the host.

**Considered Options**: *a tooltip* (rejected, see above); *double-click* (rejected: it selects the row); *a fixed value bar, as Excel's formula bar* (rejected: it always takes vertical space); *a context menu drawn by the view* (rejected: it would look unlike VS Code, and it would be one more control to keep at parity); *removing the four-line limit for one row* (rejected: one tall row pushes the rows around it off screen and does not help a wide value).
