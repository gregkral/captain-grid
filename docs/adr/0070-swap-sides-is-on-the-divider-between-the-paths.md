---
Status: accepted
---

# Swap Sides is on the divider between the paths

ADR-0067 put *Swap Sides* at the left of the editor title bar. After ADR-0069 took the difference arrows out of the title bar, the button stood there alone, next to the settings gear: an icon with no context, far from the two paths that it exchanges. **The button is on the [[pane divider]], in the path row, between the left path and the right path. The editor title bar does not have it.** The palette command stays.

**Why the divider.** The button acts on the two paths, so it is between them. The user reads the file names there, and the result shows at the same point: the names change place. The `⇄` glyph between two file names needs no label. A [[viewer]] has one path and no divider, so it has no button; the exception to parity in ADR-0067 is now visible.

**Why not the tab's bar.** The bar already holds the filter, the counts, the difference arrows, *Go to column*, the column and row lenses, *Read as* and *Refresh*, and it goes to shorter stages when it is narrow (ADR-0062). Its *Files* group would be the next best place, but the button would take room from a bar that is often out of room.

**How it looks and acts.** In the path row, the divider is the button: all of that part of the divider can be pressed. It is the full width of the 28px divider (ADR-0100) and the 24px height of the path row, so it is a 28×24 target (ADR-0094), and its centre is on the grid divider's at every split. Its edges are darker than the divider's (45% of the theme's text ink), its `⇄` glyph is 16px, it takes the toolbar's hover fill over all of it, and its focus ring is inside it. It uses no colour, because colour is for the grid's data (ADR-0095). Its tooltip and name are *Swap Sides*. A press on it does not drag the divider, and a double click does not put the split back to even: the divider drags, and resets, from the grid rows only. Each side's browse button is before its path field, so on the right side it is next to the button; the viewer's is in the same place, drawn by the same code. The button is off in the same states as ADR-0067's: the host sends `exchangeable` whenever `canExchange` can have changed, and again to a rebuilt page. The button is not drawn while a new comparison chooses its files, or while the pair opens, as the divider is not.

**Consequences**: the page sends `exchange` and the host runs the same `exchange()` as the command. The command has no icon, because no menu draws it, and keeps its `enablement` (`captainGrid.canExchange`) for the palette. The UI suite presses the button in the tab.

**Considered Options**: *keep it in the title bar* (rejected, see above); *the bar's Files group* (rejected, see above); *both places* (rejected for ADR-0069's reason: two controls that do one thing take room twice); *a knob of the divider's own fill and edge, with the divider draggable over and under it* (the first design; replaced, because users did not see it as a button: it read as part of the divider or as a drag handle).
