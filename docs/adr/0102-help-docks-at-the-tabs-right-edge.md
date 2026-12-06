---
Status: accepted
---

# Help docks at the tab's right edge

Supersedes the layout part of ADR-0072 (help is in the title bar). ADR-0072's help panel was 560px wide and floated over the tab's top-right corner, and a click outside it closed it. In a comparison it covered the right pane and the [[difference map]], so the user could not see what it explained, and any click in the grid closed it. **The help panel now docks at the tab's right edge, the full height of the tab, in a viewer and in a comparison. The grid gets narrower, and nothing is under the panel.**

**How it acts.** The title bar's `?`, the palette's *Captain Grid: Help* and its × open and close it. A click in the grid does not close it, and opening it does not take the focus from the grid. Esc closes it only when the focus is in the panel; in the grid, Esc keeps its grid meaning. It stays open when the page changes and after a refresh. A new tab opens without it.

**Its width.** 360px at the start. The user can drag its left edge from 280px to 560px, and the host remembers the width, as it remembers the [[pane divider]]'s split. It takes at most two fifths of the tab. In a tab narrower than about 600px it floats over the grid as before, because a dock there would leave a pane less than one column.

**What it says.** Each entry that names a thing uses that thing's term from `CONTEXT.md`, and a unit test holds the terms to the glossary. ADR-0072's *margin of differences* is the *difference map*, and its *differences only* went with ADR-0074 (a comparison opens with all four switches on).

**Considered Options**: *a narrower overlay* (rejected: it still covers part of the right pane); *a pin button on the overlay* (rejected: two modes to build and test, for nothing that the dock does not do); *a view in VS Code's secondary side bar* (rejected: a second webview, which must draw the grid's samples with the grid's CSS, and which is away from the tab it explains, as the walkthrough was in ADR-0072).
