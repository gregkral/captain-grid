---
Status: accepted
---

# A text value may grow its row

Long values wrap inside their cell, and the row grows to the tallest cell in
either pane, up to four lines. Longer values are clipped at that limit. Both
panes share the resulting row height, so a comparison's left and right values
stay aligned.

The virtual grid starts unseen rows at its 22px minimum and keeps measured
height deltas in an indexed sum. When a row arrives, the view measures all its
pane fragments, updates their shared height, and keeps the row at the top of
the viewport anchored as the rows below it move. Unseen rows remain estimates
until drawn; the scrollbar's total extent therefore becomes more accurate as
the user reads the file. The empty grid stops drawing repeated horizontal
rules once a row has grown, since a fixed repeat cannot represent variable
heights.

This does not reverse ADR-0008's rejection of stacking the two files in one
cell: comparison panes remain side by side, and one row height is shared across
both.
