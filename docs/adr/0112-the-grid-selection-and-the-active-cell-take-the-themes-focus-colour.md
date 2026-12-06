---
Status: accepted
---

# The grid selection and the active cell take the theme's focus colour

The [[grid selection]] was the editor's ink at a share, never a hue: a grey fill and a grey 2px edge. ADR-0086 kept blue out of the cells because blue said selection and focus in VS Code. A grey selection did not read as one, and the eye could not find the active cell's row and column at the grid's edges. **Now the grid selection, the active cell's ring and the marks at the grid's edges take one *mark colour*: the theme's focus colour (`focusBorder`), as a list's selection does in VS Code and as a spreadsheet does.** Blue still does not say "changed", so it is free for the selection.

**The marks.** A selection's edge and the active cell's ring are 2px of the mark colour, and the fill under the selection is a tint of it. The active cell's row takes a faint band of it across the values, in both panes of a comparison, but not over an [[orphan row]] or a missing side. The active row's number takes a tint, full ink and a 3px bar at the gutter's left edge, in the pane that has the active cell only. The active column's header takes a tint, a 2px rule below it and its type glyph in the mark colour (this amends ADR-0095). In a comparison, the column in the same [[column slot]] in the other pane takes a 1px line of the mark colour on its header's rule and no tint, so that pane does not look selected; it follows a [[column remap]], and a column only one file has puts no mark in the other pane. A changed cell keeps its fill, ink and ring; a changed row's number keeps its fill and ink, and the bar alone marks it.

**One mark colour for all marks of "where you are".** The [[difference cursor]] (ADR-0025), the sheet tab's line and the pointed band of the [[difference map]] take the same mark colour. The difference cursor is told from the selection by its shape: a full row across both panes, with no fill.

**The ring is the selection's, not the focus ring.** It is drawn after a click too. The [[keyboard focus]] outline of the grid as a whole is not changed.

**A user's theme can make the focus colour green, red or orange.** Where the focus colour's OKLCH hue is within 40° of a changed ink of the theme, and its chroma is over 0.05, the mark colour is the shipped neutral ink. A unit test gives the rule the shipped themes and a green, a red and an orange accent, and a contrast test keeps the mark colour apart from the changed ink in each theme.

**A high-contrast theme's focus colour is its changed ink** (orange), so there the marks are white shapes: the ring, the selection's edge, the bar, and a 2px box round the active column's header. The paired column in the other pane takes a 1px solid inner box, because a dashed line means "changed" in that theme. The rules and fills stay as shipped.

**What this costs.** The selection now has a hue that a theme chooses, so the contrast tests need new pairs: the bar on the changed fills, the ink on the gutter's tint, the ring on the dark band, and the paired line on the header's fill at 3:1. Two boxes of one colour can be on one row (the difference cursor and the active cell).

**Considered Options**: *keep the grey selection* (rejected: it does not read as a selection, and the edges do not say where the active cell is); *a fixed blue of our own* (rejected: it does not follow the user's theme, as VS Code's lists do); *the raw focus colour with no fallback* (rejected: a green or red accent then says "changed"); *a separate colour for the difference cursor* (rejected: two colours for "where you are" is one too many; the shape tells them apart).
