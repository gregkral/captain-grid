---
Status: accepted
---

# The column pointers are in the pane divider, and it has no marks

The [[column pointer]]s were small chevrons at each pane's left and right edges, drawn over the cells there (ADR-0096). They sometimes hid the data that the user was reading. The [[pane divider]] was 14px and carried the gutter's `≠`, `+` and `−` (ADR-0025, ADR-0099), but the [[row mark]] at the row's number now says what kind of row it is. **Now the divider is 28px wide and has no marks. In a changed row, it has two lanes: the left lane shows `‹` and the right lane shows `›` when a changed column is off screen in that direction in either pane.**

**Why lanes by direction.** The two panes scroll sideways together, so one pair of arrows serves both. The lane's side is the arrow's direction, so the user does not have to read where the arrow is and where it points as two facts. A lane names the changed column off screen in its direction that is nearest the edge in either pane. Its card counts the others in that direction over both panes. The rules for what a pointer can name do not change.

**Target.** Each lane is as tall as its row and 14px wide: 14×22, more than the old 18×18 chip and less than ADR-0094's 24px. The pointer has an equivalent keyboard path, the [[difference cursor]], so WCAG 2.5.8's exception applies. A 32px divider (16×22 lanes) was not worth 2px more from each pane.

**Drag.** The divider still drags from anywhere in the grid rows, also from an arrow: a press that moves 3px or more drags the split, and a press that moves less is a click. A double click on an arrow is two clicks and does not reset the split. A double click where there is no arrow resets it.

**Look.** The arrow is in the editor's ink, with no box. On hover the lane takes the toolbar hover fill, the row lights in both panes with the cell hover wash, and the card opens over the pane the arrow points to. In high contrast, the hovered lane takes the contrast border. No colour: colour is for the grid's data (ADR-0095).

**Swap Sides.** In the path row, the divider is the *Swap Sides* button (ADR-0070). At 28px it is the full width of the divider, so it needs no overlap over the panes.

This replaces the pointer's place, size, grey chip, 20px scrollbar offset and high-contrast outline in ADR-0096, the gutter's marks in ADR-0099 and ADR-0025, and the help sentence "no mark in the divider" in ADR-0099. The rest of those ADRs stays in force.

**Help.** The help panel's *Marks* names the column pointer after the four row signs, with a sample: a piece of the divider with its `‹` and `›`. A viewer's panel does not, because a viewer has no divider (parity: the two differ here only).

**Consequences**: each pane is 7px narrower. The divider no longer tells an orphan row from a changed row: the hatched void on the other side and the row mark do that. Two pointers of one row are never drawn over the data.

**Considered Options**: *lanes by pane*, each showing that pane's nearest pointer (rejected: the left lane can show `›`, and a pane with changes off both edges shows one arrow only); *one full-width button per row*, pointing to the nearest change in either direction (rejected: it hides the other direction, and its arrow flips while the user scrolls); *a muted or key-cap arrow* (rejected: harder to see on a fast scroll, as ADR-0099 found). See `.scratch/swap-sides/mockup-central-bar.html`.
