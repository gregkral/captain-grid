---
Status: accepted
---

# Exchanging the sides compares again, it does not mirror

Users of a diff tool expect to put the right side on the left (a diff tool usually calls it *Swap Sides*). **A comparison tab has a *Swap Sides* button, at the left of its editor title bar. It [[exchange]]s the sides: the engine compares the two tables it holds again, with the old right file on the left.** No file is read again. (It was left of the previous-difference arrow until ADR-0069 moved the arrows to the tab's bar.) (ADR-0070 moved the button onto the [[pane divider]] in the path row. The editor title bar no longer has it.)

**Why not only mirror the screen.** Left and right are not equal. The left file's row order is the spine (ADR-0007), the right file's orphans are placed around it (ADR-0019), and *added* and *removed* are read from left to right. A mirror would show rows in the right file's order, and the colours would have to be inverted. The result would not be what opening the pair in that order gives. A comparison again gives that result, and it costs one alignment, as an apply does (ADR-0013). While it runs, both panes stand as a ghost, as during an apply.

**Each side takes what is its own.** A side's title, its [[source]], its sheet, its column widths and whether it can be pointed at another file go with it. So a [[snapshot]] or the committed side of *Open Changes* can be exchanged. The [[pane divider]] gives each file the share of the room it had. The applied [[comparison profile]] comes across: its roles name columns, and the columns are the same. When the exchange lands, the host writes it for the new order, as an apply writes it, and replaces a record that order had. ADR-0055 takes a remembered record first when a side is pointed at another file. It does not apply here: that rule is for a new pair of files, and an exchange keeps the same two files. A staged draft stays staged. Sort, filter, pinned and hidden columns stay, because they name columns. The [[difference cursor]] and the scroll go back to where an apply leaves them, because the rows pair again.

**The order is the tab's, not the pair's.** After a reload the tab comes back in the order it showed (ADR-0063). A comparison opened again from the explorer uses the order it is opened in.

**The button is disabled while the tab cannot compare**: while it opens, while an apply or an exchange runs, and after an [[engine error]] that took the engine. A second press does not queue an exchange. A [[stale comparison]] can be exchanged and stays stale, because the tables held are what is compared.

**The [[viewer]] has no such button.** This is a departure from the parity rule (`CLAUDE.md`, *Viewer and comparison*): a viewer has one side, so there is nothing to exchange.

**Considered Options**: *mirror the screen* (rejected — above); *open a new tab with the files read in the other order* (rejected — reads both files again for a result the engine can give from what it holds, and leaves the user with two tabs); *take B,A's remembered profile when it has one* (rejected — the user's roles would change under them); *keep one record for A,B and B,A* (rejected — needs a migration of the store for a case the write on exchange already covers).

**Consequences**: the engine takes a request to compare its held tables in the other direction. The host sets a context key, `captainGrid.canExchange`, while the tab can exchange, because a button in the editor title bar cannot read the page's state. The command's `enablement` reads it, so the button is grey, not hidden. An [[engine error]] that leaves the alignment live, such as a refresh of a deleted file, does not turn it off: the tables held can still be compared. An engine that has crashed turns it off until a retry. The command is also in the palette for the comparison tab, with no default key. The UI suite gets a test for the button, for each kind of side, and for the disabled states.
