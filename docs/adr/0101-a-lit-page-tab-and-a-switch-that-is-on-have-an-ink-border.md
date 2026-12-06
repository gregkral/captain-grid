---
Status: accepted
---

# A lit page tab and a switch that is on have an ink border

> **Superseded in part by ADR-0105.** The dark orphan fills are now `#1c3024` and `#3c2723` (1.18:1), with a bar at the row number. The rules for the switches stand.

ADR-0097 drew each [[status switch]] as a tab of the page switch is: the pressed fill for on, no fill and muted ink for off. In Dark Modern, `toolbar.activeBackground` is only a little lighter than the bar, so on and off differed almost only by ink. The lit page tab (*Rows* · *Columns*) had the same problem. **Now a lit page tab and a switch that is on have a 1px border in the bar's ink at 70%, a fill of the bar's ink at 16%, the bar's ink, and a heavier glyph (a 1.8 stroke). A page tab or a switch that is off has no border and no fill, faint ink and a regular count.** It is the same in every theme but high contrast, in a [[viewer]] and in a comparison.

**What stays from ADR-0097.** The switches are drawn as the page switch: each group in its one frame, with the hairline before unchanged. A count is never struck through when its switch is off, since it stays true. A switch whose count is 0 is at full ink and takes no press. The fade to 0.6 while a [[filter]] is in force stays.

**High contrast does not change.** There a lit tab and a switch that is on keep the 1px outline in the theme's active contrast border, with no fill, no ink border and the 1.3 stroke. A control that is off keeps the muted ink, and the count of a difference that is not 0 stays bold when its switch is off.

**Orphan rows in dark.** In `body.vscode-dark`, an added row's fill goes from `#1b281f` (1.08:1 on the page) to `#20392a` (1.32:1), and a removed row's from `#2e2220` (1.07:1) to `#4a2a24` (1.29:1). At 1.07:1 the rows were hard to see. A changed cell keeps the strongest fill (1.50:1 and 1.61:1) and its ring, so with 22 removed rows beside one changed cell, the eye still goes to the cell. Light themes do not change.

Outside high contrast, this replaces the parts of ADR-0097 that give a switch that is on the pressed fill, that give a switch that is off the muted ink, and that keep the bold count of a difference when its switch is off. In Dark Modern only, it also replaces two rules of ADR-0025 that `contrast.test.ts` holds: an orphan fill is now at most 1.33:1 on the page (was 1.09:1), and a changed cell's fill is at least 1.15 times the orphan fill of its own pane (was 1.3 times either orphan fill). With R2 the cell is 1.16 times on the left and 1.22 times on the right. ADR-0025 found that fill alone lost to the area of many orphan rows; the ring, which came after, is what now keeps the cell first. Light themes keep both rules.

**Consequences**: a lit page tab and a switch that is on look the same. The page switch's one lit tab and the switches' many lit ones show which is a tab group and which are toggles. A switch that is off and one whose count is 0 still differ only by ink, as in ADR-0097. The fill is drawn from the theme's ink, not from a VS Code toolbar token, so a theme cannot make it faint again.

**Considered Options**: *separate switches with no frame, off dashed* (rejected: the bar's look changes most, and a dashed page tab says it can be on with the other); *the critique's struck count for off* (rejected: a strike says removed or wrong, and the count is still true); *VS Code's option toggle, blue* (rejected: colour in the bar, ADR-0095, and the blue is the filter box's); *an ink underline under the lit page tab* (rejected by the user for one look in both groups); *orphan fills at 1.19:1* (rejected: still faint in dark).

## Amended 2026-11-08: a switch stands aside while it takes no press for a filter or a count

A switch now *stands aside* while a [[filter]] is in force, and added, removed and unchanged stand aside while a [[column filter]] count is pressed. A switch that stands aside is drawn neither on nor off: no border, no fill, faint ink and a regular count, faded to 0.6, also when its count is 0 and in high contrast, where it has no outline. So the lit look, the high-contrast outline and the full ink of a count of 0 apply only to a switch that does not stand aside. See the *Status switch* entry in `CONTEXT.md`.
