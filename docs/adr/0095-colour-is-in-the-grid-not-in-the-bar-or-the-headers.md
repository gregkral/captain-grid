---
Status: accepted
---

# Colour is in the grid, not in the bar or the headers

The comparison's bar and column headers had the grid's colours: each [[status switch]] that was on filled its square in its status's colour (changed split red and green, added green, removed red), and a column header's changed count was red on the left [[pane]] and green on the right (ADR-0086). With the [[difference map]] and the grid, the top of the tab had many coloured marks, and it did not look like the [[viewer]], whose bar and headers have no colour. **Now a comparison has colour only in the grid and in the difference map. The bar and the column headers take the editor's neutral ink, in a viewer and a comparison alike.**

**The status switches.** All four squares are neutral. On: the square is filled in the editor's foreground, its symbol cut out in the background, and the switch has the fill of a pressed control. Off: the square is outlined, the switch has no fill, and the text is muted. On and off are told apart by fill against outline, never by hue.

**The column header counts.** The changed count is a neutral pill, as the [[unimportant difference]]'s count beside it is, on both panes. A pressed count is bordered in the editor's ink, not in its side's colour.

**The unimportant difference's `≈` count** is neutral too: its underline and its pressed border take the editor's ink, not amber. The underline is kept, so `≈` is still told from `≠` by its shape.

**The `+` or `−` of a column only one file has** is in the editor's ink on its header, on its Go to column line and in the filter's `[` list.

**Go to column's `≠` chip** is neutral too, since it lists columns as the headers do.

**What keeps its colour.** The grid — cells, row tints, the gutter's `≠` — and the difference map, which is a picture of the grid's rows, as VS Code's overview ruler is a picture of the text. The help panel's *changed* sample keeps its two tones, since it explains the grid's colours.

**The high-contrast themes** follow the same rule: the bar and the headers take the theme's foreground.

This replaces the parts of ADR-0086 that make the *changed* switch's square and Go to column's chip two-tone and that give a header's changed count and its pressed border its side's colour, and ADR-0094's "the signs and colours repeat the grid's marks": the signs still repeat them, the colours do not. The rest of both ADRs stays in force.

**Consequences**: the bar no longer works as a colour legend for the grid; the symbols ≠ + − = and the hover cards do that. A count's side is told by its pane, not by its hue.

**Considered Options**: *keep the colours* (rejected — the tab looked busy, and the comparison did not match the viewer); *neutral switches but coloured header counts* (rejected — the header is a header in the viewer too, and parity asks that it reads the same); *a neutral difference map* (rejected — it draws where the coloured rows are, and in grey it would no longer match them).

**Amendment (staged and the Columns page)**: two more places took the grid's colours, and now take the editor's ink.

*The staged profile* (ADR-0013) was amber: a fill, a rule and ink on a column header, on the draft notice, on the profile form's fields and on the help sample. Amber is also the wavy underline of an [[unimportant difference]] on a cell, and the two were one hue family. A [[staged change]] now has no colour: a hatched rule in ink on its left edge, a dashed ink outline where a box had a border, the text in the editor's ink, and no fill. The hatch says "not in force yet" by its shape, as `≈` is told from `≠` by its shape. The Apply button keeps VS Code's button colour. The cell's unimportant wavy underline keeps its amber, since it is in the grid. Here the viewer and the comparison differ: a [[viewer]] has no [[comparison profile]], so it never draws a staged surface. Thus the staged hatch has a UI test in the comparison only. The Columns page has a test on each side.

*The [[columns page]]* drew "all unique" in the added green and the missing bar in the removed red. In a diff tool, green on the right pane reads as "added". Now "all unique" is in the editor's ink with a ✓ in front, and the missing bar is the foreground at 45% on a 14% track.

*Considered*: staged in violet (rejected — a hue that means nothing now would come to mean something only by being learned, and the high-contrast themes draw no fills, where a texture still works).

**Amendment (2026-11-08): the unimportant count's sign is a wave.** The [[unimportant count]] showed `≈ 8` with the wavy underline of an unimportant cell under it, in the editor's ink. A user could not read it. The chip is 17px high, the digits end at about 12.7px, and the wave ran from 10px to 14px, so the wave went through the digits. The `≈` sign is wavy too, so three wavy lines lay on top of each other. The count's row in the header has no room to put the wave lower.

*The sign.* The wave takes the place of the `≈` sign. The count shows a 15px wave, then its numeral, and the two do not touch. The wave is the one drawing of an unimportant cell's mark in `style.css`, in the count's text ink. A 10px wave read as the letter "m", so the wave has 3 periods. The count is still told from the changed count by its shape: a wave against `≠`.

*The pill.* The count takes the changed count's neutral pill. With no fill, the two counts did not read as counts of one kind. Now they have the same fill, height and pressed border. On Go to column's lit line, the unimportant count acts as the changed count does: its opaque pill stays, and its text and its wave are in the editor's ink, because the selection's ink fails contrast on the pill in the light theme.

This replaces "The underline is kept, so `≈` is still told from `≠` by its shape" above. The other ADRs that name the `≈` count stay as history.

## Amendment: the mark colour is in the headers (ADR-0112)

This ADR keeps the *difference* hues (red, green, amber) out of the bar and the headers. It does not keep out the theme's focus colour. **The active cell's column header takes a tint of the mark colour, a 2px rule of it below, and its type glyph in it (ADR-0112). In a comparison, the paired column in the other [[pane]] takes a 1px line of it and no tint.** The mark colour falls back to the neutral ink where it is near a changed hue, so a header never shows a colour that says "changed".
