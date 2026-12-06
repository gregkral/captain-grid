---
Status: accepted
---

# A path field offers recent paths

A user who points a [[viewer]] or a comparison side at another file types or browses for it (ADR-0055, ADR-0061), even when it is a file they read a minute ago. **A path field now offers its [[recent path]]s in a list under it: the list opens when the field gets the focus, if there is a path to offer, and typing narrows it. ↓ and ↑ move a highlight, Enter reads the highlighted path, and with no highlight Enter reads what was typed, as before.**

**This is not the list ADR-0082 rejected.** ADR-0082 refused a Captain Grid list of recent tabs, because Quick Open is where a user looks to reopen a tab. A recent path does not reopen a tab: it fills a field the user is already in, the way the [[filter bar]]'s history does. Quick Open stays the way to reopen a tab. VS Code gives an extension no way to read Quick Open's history, so the list is Captain Grid's own.

**The field stays free text.** The highlight never changes what the field says, and nothing is highlighted until the user presses ↓ or ↑, so Enter on a typed path reads that path. A typed path that no recent path holds closes the list. Tab does not pick. The first Esc closes the list, and the second puts the path in force back, as Esc does now.

**One list, kept per workspace.** The viewer and both sides share it (the parity rule), so a side also offers the other side's file. Paths show as a [[pane]] shows its path — relative to the workspace folder, or from `~` or the root — so another project's list is noise. Ten paths, newest first; matching is a plain substring with no case on the path as shown, so the user can predict it. Shift+Delete or the entry's × removes it; Delete edits the text, as in any field.

**A gone file is hidden, not forgotten.** An export that is written again comes back at the same path.

**Considered Options**: *read Quick Open's history* (rejected — no API); *a list for all windows* (rejected — above); *fuzzy matching* (rejected — the user cannot predict it); *copy the highlighted path into the field* (rejected — the user loses what they typed); *show a gone file dimmed* (rejected — an entry that can only be refused is noise).

**Consequences**: the host keeps the list in `workspaceState` and sends it to the view, which draws it by one function for the viewer and the comparison, with a UI test on each side. The field is an ARIA combobox.
