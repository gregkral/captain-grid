---
Status: accepted
---

# The status switches are drawn as the page switch

> **Superseded in part by ADR-0101.** Outside high contrast, a switch that is on and a lit page tab have an ink border and an ink fill, and a switch that is off has faint ink and a regular count. The rest of this decision stands.

With no colour (ADR-0095), each [[status switch]] said its state two times: a switch that was on had its square filled in the editor's ink and also had the fill of a pressed control. The four filled squares were the heaviest marks in the bar, and the switches did not look like the page switch (*Rows* · *Columns*) beside them, which says its state with the pressed fill only. **Now a status switch is drawn as a tab of the page switch is. Its mark is its sign alone, with no square. A switch that is on has the pressed fill and the bar's ink. A switch that is off has no fill and muted ink.**

**The sign.** ≠ + − = are drawn as the bar's other glyphs are (the page icons and the difference arrows): 14px, a 1.3 stroke, round caps. The grid's row marks keep their own drawing.

**The ink.** A switch that is off has the muted ink of a page tab that is off. It does not get a fainter tone of its own. A switch whose count is 0 stays at full ink, with no fill, and takes no press (ADR-0094).

**High contrast.** A high-contrast theme draws no fills, so the pressed fill cannot say *on* there. A switch that is on, and a page tab that is on, have a 1px outline in the theme's active contrast border, as a lit sheet tab has. The page tab had no high-contrast rule before, so this changes it too, in the same change.

**What stays.** The one frame and the hairline before unchanged, the 24px targets, the bold count of a difference that is not 0, the hover fill on a switch that is off, and the fade to 0.6 while a [[filter]] is in force.

This replaces the parts of ADR-0095 that fill the square of a switch that is on and say that on and off are told apart by fill against outline, and the sentence of ADR-0094 that gives a switch that is on its filled mark. The rest of both ADRs stays in force.

**Consequences**: on and off are told apart by the pressed fill and the ink, not by a shape. In a light theme the pressed fill is pale, so the difference is quieter than before. A switch that is off and a switch whose count is 0 differ only by 80% against full ink. The hover card and the accessible name still say the state.

**Considered Options**: *keep the square, drop the pressed fill* (rejected: one signal, but still the heavy squares, and unlike the page switch); *an ink underline under a switch that is on* (rejected: it reads as tabs, where one is selected, not as switches, where many are on); *separate chips with an ink border* (rejected: wider, and four boxes in place of one frame); *a switch that is on filled with ink* (rejected: the strongest marks in the bar, next to the grid's colour); *a dot before the sign* (rejected: one more mark to read); *a fainter ink for off, at 55%* (rejected: the page switch uses the muted ink, and parity asks for the same).

## Amended 2026-11-08: a switch stands aside while it takes no press for a filter or a count

A switch now *stands aside* while a [[filter]] is in force, and added, removed and unchanged stand aside while a [[column filter]] count is pressed. A switch that stands aside is drawn neither on nor off: no fill, faint ink and the fade to 0.6, also when its count is 0. In high contrast it has no outline, and its count is not bold, also when it is on. So a switch that is on keeps its outline only while it takes presses, and a switch whose count is 0 is at full ink only while nothing makes it stand aside. See the *Status switch* entry in `CONTEXT.md`.
