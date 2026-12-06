---
Status: accepted; its layout (the floating panel, and a click outside that closes it) is superseded by ADR-0102
---

# Help is in the title bar, for the viewer and the comparison

Supersedes ADR-0071. ADR-0071 put a `?` at the right end of the comparison's bar. Its card used the filter card's two columns and opened near the window's right edge, so each sentence wrapped into 6 to 9 lines and the card went past the bottom of the tab. **A *Help* command with a `?` icon is in the editor title bar, just left of the Settings gear, in a viewer and in a comparison, and in the palette as *Captain Grid: Help*. It opens one help panel (`help-panel.ts`).** The comparison's bar has no `?`. The filter's own `?` stays, because it is about the filter box.

**The panel.** It drops from the tab's top-right corner, under the title bar's button. It is 560px wide, and the tab's width less a gutter in a narrow tab. It uses VS Code's widget colours, border and shadow, so it looks like part of the editor. Its header, *Captain Grid help*, has a close button, and its body scrolls under the header. Each entry is a term line above its sentence, so a sentence has the full width and wraps to two lines at most.

**What it says** (`help.ts`). *Read the tab*: the two files, how rows match by key or by order, *differences only*, the margin of differences, and the row number, header and filter that every grid has. *Marks*: changed, added, removed, not compared, key, unimportant, staged and Read as, each with a sample in the grid's own colours and signs, and its `CONTEXT.md` sentence in STE. *Keys*: each chord as the platform writes it. The difference keys are `DIFFERENCE_KEYS`, which `menus.test.ts` holds to the manifest; the keys the view binds itself are `VIEW_KEYS`.

**How it acts.** The title bar's button opens and closes it. Esc closes it and gives the focus back to the grid. A click outside closes it. It does not open on hover: the panel is too large to show by accident. It fades in, with no fade under reduced motion.

**Why the viewer has help too (parity).** ADR-0071 gave a viewer no card, because a viewer has none of the comparison's words. But a viewer has a grid, a filter and keys, and a first-time user needs those as much. One class draws the panel for both tabs; a viewer's has *Read the tab* and *Keys* only, without the comparison's marks and its difference and apply keys.

**Considered Options**: *a wider card in the bar* (rejected: the bar's right end is near the window's edge, and a card under the bar has less height than the tab); *VS Code's walkthrough* (rejected: it opens in a different editor, away from the marks it explains).
