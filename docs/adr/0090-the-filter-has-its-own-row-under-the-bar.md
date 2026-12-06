---
Status: superseded by ADR-0092
---

# The filter has its own row under the bar

The [[filter bar]] was a box at the left of the bar, 172 px wide at rest. The bar now also holds the Rows · Summary switch and the [[save as]] icon. In a comparison it also holds the four [[status switch]]es and the difference arrows. With all of these, the box and the arrows lost their words first. **The filter now has its own row under the bar, the full width of the tab, in a [[viewer]], an [[output viewer]] and a comparison alike.** One function draws the row for all of them. In a viewer, [[copy as python]] and the count stay at the right of the box, in today's order.

**Why a row, not more room in the bar.** The filter is the one control the user types into, and a filter with two conditions is wider than any room the bar has. In its own row the text stays on one line, and the `[` column list opens over the rows, not over the bar. The room steps (ADR-0062) now act on the first row only, so a narrow tab drops the words of the buttons, not the room to type.

**Why in both tabs.** The viewer's bar has room for the box. But the filter at two places in one app breaks parity, and the user must look for it again when they change tab.

**Considered Options**: *the box stays in the bar and gets wider with the focus* (rejected — it covers the controls at its right while the user types, and at rest it is still too narrow to show a filter); *a filter row in the comparison only* (rejected — parity, see above).

**Consequences**: the grid is one row shorter in both tabs. The row is 34 px, and the path row goes from 28 px to 24 px, so the grid loses 30 px. In a notebook's output, where the height is small, measure the cost before the change ships. The row stays on the [[summary page]], because the column stats there count the rows the filter lets through.
