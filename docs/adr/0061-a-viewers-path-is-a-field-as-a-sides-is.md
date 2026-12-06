---
Status: accepted
---

# A viewer's path is a field, as a comparison side's is

The `editable-paths` spec left *changing a viewer's file from its tab* out of scope: a [[viewer]] showed its path read-only, and opening another file was the explorer's job. That broke parity (CLAUDE.md). In a comparison a user types or browses for a file and the tab follows it (ADR-0055); in a viewer the same row looked the same and did nothing. **A viewer's path is now the same field, drawn by the same code: a path typed in it is read when the user presses Enter, or a file picked in its browse dialog is read, in the same tab and on the engine already running, and the tab is named after the new file.**

**The rules are a comparison side's** (`swap.ts`, `pointViewer`). A relative path is found beside the file on screen, `~` is home, pasted quotes go. A path with nothing at it, a folder, or a file Captain Grid does not read is refused in words under the field, with what was typed kept, over the file still on screen. A file that exists and cannot be read is the [[engine error]] a refresh's is, and the old file stays live. The browse dialog opens where the file on screen is.

**Nothing of the old file comes across.** A comparison carries its [[column role]]s to a new pair because a key the user chose is worth keeping for the next version of a file. A viewer has no roles. What it has — the [[filter]], [[sort]], [[grid selection]], [[pinned column]]s, [[hidden column]]s and [[column width]]s — names columns of the file that has gone. A filter re-run on a different file that happens to share a column name would narrow the rows without the user asking. So the grid starts afresh, as it does on another sheet. Nor is the [[source]] carried: the new file is read as detection finds it, on the sheet chosen for it last. Its watch moves to it, and what the old file had announced is forgotten.

**Two tabs may show one file.** Opening from the explorer still brings forward a tab already on the file, judged by the file each tab shows now. A tab pointed at a file another tab shows reads it too: the user asked for this tab to show it.

**A side with no file stays read-only.** A [[snapshot]]'s viewer stands for a variable and an [[output viewer]] for its cell, so neither has a field, as a snapshot side in a comparison has none.

**The palette's way in is a viewer with no file yet.** *Captain Grid: Viewer* opens a tab titled *Viewer*: its path field over an empty grid, nothing read until a file is chosen, a relative path found from the first workspace folder. It mirrors the [[new comparison]], and it replaces *Open with Captain Grid…*'s dialog under the same command id, so a keybinding on that one still works.

**Considered Options**: *keep the viewer read-only* (rejected — the parity rule); *carry the filter text where its columns exist* (rejected — above); *bring forward another tab already on the file* (rejected — the tab the user typed into is the one they asked to see it in); *keep the dialog and add the empty tab beside it* (rejected — two palette entries for one thing).

**Consequences**: a viewer's `viewed` can be marked `swapped`, and its view asks `point` and `browse` as a comparison's does, answered with `pointed` and `picked`. A swap waits on no read in flight: it is refused in words until that read lands, since one engine answers one `viewer/open` at a time.
