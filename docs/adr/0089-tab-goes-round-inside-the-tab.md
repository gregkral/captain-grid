---
Status: accepted
---

# Tab goes round inside the tab

**Amended again: the column details are not in the Tab order.** On the [[columns page]], Tab goes from the last stats table — the right one in a comparison — to the bar's first control. The [[column details]] panel under the table has no Tab stop: not its close button, not a histogram, not a link to the rows. The pointer does all of these. Enter and Escape in the table open and close the panel. **Why:** the keyboard user works in the table, and a Tab through the panel's many stops was a long way back to the bar. **Consequence:** a keyboard user cannot choose a histogram bar or press a link to the rows. The table shows the same values. A key that moves the focus into the panel was rejected for now; a later change can add one if users ask for it.

**Amended in part.** The Filter box has its own row under the bar now (ADR-0090), so it is no longer the tab's first stop. **Tab goes through the bar, then the filter row, then the path row, to the grid. From the last grid, Tab goes to the bar's first control, and Shift+Tab from that control goes back to the last grid.** The focus still stays in the tab, and the reasons below still hold. The original decision follows.

A keyboard user in the grid pressed Tab and the focus went to the sideways scroll bar under the panes, then out of the webview. **Tab now goes round inside a [[viewer]] or a comparison: from the last grid — the right one in a comparison — Tab goes to the Filter box, and Shift+Tab from the Filter box goes to that grid.** The sideways scroll bar is not a Tab stop; Left and Right in the grid scroll sideways.

**Why the focus stays in.** The grid is where the keyboard user works, and the bar is where they change what the grid shows. Out of the webview, Tab goes into the VS Code workbench, and the way back is long. VS Code's own text editor keeps Tab too, as it types a tab there. The user leaves the tab with the keys VS Code gives for this: Ctrl+Tab, F6, or Ctrl+M (Toggle Tab Key Moves Focus).

**Considered Options**: *Tab leaves the webview after the last grid* (rejected — the user loses the tab after one press, and the path back to the Filter box goes through the workbench).

**Consequences**: a reader can see this as a keyboard trap (WCAG 2.1.2). It is not one, because VS Code's keys always take the focus out. The viewer and the comparison go round in the same way, also when a grid has no rows.
