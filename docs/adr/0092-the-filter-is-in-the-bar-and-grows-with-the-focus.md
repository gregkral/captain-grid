---
Status: accepted
---

# The filter is in the bar and grows with the focus

ADR-0090 gave the [[filter bar]] a row of its own under the bar. That row took 34 px from the grid in every tab. In a notebook's [[output viewer]], which is short, this was a large part of the grid. At rest the row was mostly empty: a user without a filter saw a wide, empty box. **The filter box is in the bar again, in a [[viewer]], an output viewer and a comparison alike. The tab has two rows above the grid: the bar and the path row.** One function still draws the box for each tab (`filter-bar.ts`).

**One order in both tabs**, from left to right: the page switch; what the user sees (a comparison's [[status switch]]es and difference arrows, and nothing in a viewer); the filter box, with the count after it (a comparison's too, since ADR-0062's amendment *a comparison counts its filter's rows*); free room; the tools (the columns button, Go to column, *Read as*, the refresh); one rule; [[save as]] last. The tabs differ only in the second group.

**At rest the box is small**: 180 px empty, with the funnel and *Filter rows* (the key that focuses it was a dim hint here; ADR-0093 moves it to the `?` card); 280 px with a filter on, the filter cut with `…`, the ×, a blue border and a light blue fill. It narrows only at the bar's last room step (ADR-0062), to about 140 px, and further in a tab too narrow for that, so that it never covers a control. The `?` and [[copy as python]] show only while the box has the focus, inside the box. **With the focus, the box grows**: it asks for 36% of the bar, from 288 to 468 px, at least 280 px (it was 40%, from 320 to 520 px; ADR-0062, amendment *the count gets short first and leaves late*).

**The two risks that ADR-0090 saw, and the answers**:

- *The box covers the controls at its right while the user types.* It does not cover them: the other controls drop their words by the room steps that a narrow tab already uses (ADR-0062), so the box gets its room from words, not from controls. When the steps run out, whole groups leave the bar one at a time, in this order: the difference arrows, the tools, Save as, the page switch. The status switches and a viewer's count never leave, so the user sees the filter work. A comparison's count leaves earlier, at the `countout` room step, after *Go to column* drops its words (ADR-0062, amendment *the count gets short first and leaves late*); the box and the status switches still show the filter work. The keys of a group that is out still work.
- *At rest the box is too narrow to show a filter.* Its hover card shows the whole filter, and the blue border and fill say that a filter is on, also when its text is cut.

**The pointer-up rule.** When the box loses the focus, the bar gives back the words and the groups on the pointer-up, not on the mouse-down that blurred the box, so a click lands on the control the user pointed at. Esc and Tab give them back at once. While the box holds text that is not run, it keeps its focus width, also without the focus, so the bar does not jump and lose what the user typed.

**Considered Options**: *the filter row of ADR-0090* (rejected — it takes 34 px of the grid for a box that is mostly empty); *the box takes the whole bar while it has the focus* (rejected — the status switches' counts go out of sight, and the user does not see the filter work); *the viewer's count next to the page switch* (rejected — the count says what the filter lets through, so it stays by the box).

**Consequences**: the grid gets the filter row's 34 px back in each tab. The bar's tools (the columns button, *Go to column*, *Read as*, *Refresh*) are one group, named *Tools* for screen readers, and *Save as* is a group of its own, *Save*, after the one rule. This replaces ADR-0023's *Columns* group, which held the columns button alone. The room steps act on the whole bar, with the box at the width it asks: its rest width, or its focus width while it has the focus or holds text that is not run (`room.ts`). Copy as Python needs a focus in the box first: a click, Tab or Ctrl+F. The `[` list, the `?` card and the error note open under the box, over the grid.

## Amendment (2026-11-10): the bar holds while the focus is out of the tab

The pointer-up rule did not see a focus that leaves the tab: a click on VS Code's empty tab strip, a trip to the Explorer, or a switch to another app. The tab never sees the pointer-up of that press, so the bar gave back its words at once. Then VS Code gave the focus back to the tab and to the box, and the bar grew again: one jump for each click on the tab strip.

**A focus that leaves the tab changes nothing in the bar.** The box keeps its width, its height, its colours and its placeholder, and the `?` and [[copy as python]] stay shown, until the focus is in the tab again. Then the box gets the focus back and nothing moves; or the focus goes to another place in the tab, and the bar gives back its words by the rules above: on the pointer-up of a press, at once for a focus that a key moved. Esc still gives them back at once. The `[` list and a column's `⋮` menu close when the focus leaves, as before: their keys do not reach them from another editor.

**What tells a focus that leaves the tab** is the focus itself: it goes to no element, with no press down. A script's blur in the tab does the same, so the bar reads the focus once more on the next frame, and gives back its words if the tab still has the focus.

## Amendment (2026-11-22): the empty box says *Filter* where *Filter rows* does not fit

The empty box at rest says *Filter rows*, or *Filter* alone where *Filter rows* does not fit whole. It never cuts a word.
