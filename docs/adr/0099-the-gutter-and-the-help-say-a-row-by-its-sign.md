---
Status: accepted
---

# The gutter and the help say a row by its sign, not by its colour

> **Superseded in part by ADR-0100.** The pane divider has no `≠`, `+` or `−`, and the help no longer says "no mark in the divider". The help's signs and sentences stand.

The gutter's marks in the [[pane divider]] had the grid's colours: the `≠` split red and green, the `+` green, the `−` red (ADR-0086). The help panel showed each kind of row as a coloured sample. Since ADR-0096, the [[row mark]] at the row's number already shows the row's side colour, so the gutter's colour repeated it. The tab had too many colours, and red and green on the divider's fill were hard to see. The help samples also did not look like the grid any more: the *changed* sample split each part red and green, which the grid never does, and the orphan samples had no row number and no hatching. **Now the gutter's `≠`, `+` and `−` are in the editor's ink, bold, at the same size. The help panel's row marks are each a sign and a sentence, with no sample.**

**The gutter.** The three marks take `--vscode-foreground`, in every theme, high contrast included. They stay font glyphs at `--type-medium`, as ADR-0097 keeps the grid's row marks.

**The help.** Four entries, in the [[status switch]]es' order: `≠` changed, `+` added, `−` removed, `=` unchanged. Each sign is drawn by the switches' own function (`signPaths`, ADR-0097), so the help's signs look like the bar's. The sentence says what the grid shows: the row number and cells red on the left and green on the right, or filled on one side and hatched on the other, or not filled with no mark in the divider. The help's other samples (`≈`, staged, key, read as, not compared) stay as they are.

**What keeps its colour.** The cells, the row mark and the [[difference map]].

This replaces the gutter's `≠` in ADR-0095's *What keeps its colour*, the gutter's `≠` and the help panel's *changed* sample in ADR-0086's two-tone list, and the colour in ADR-0025's "three marks, in glyph and in colour". The rest of those ADRs stays in force.

**Consequences**: a changed row and an orphan row are told apart in the divider by the glyph only, as a reader who cannot tell red from green always did. In the high-contrast themes, the help's words "red" and "green" are not true, since those themes draw boxes and no fills; the sign still says the kind of row. With no picture, the help no longer goes out of sync when the grid's look changes.

**Considered Options**: *the muted ink* (rejected: harder to see on a fast scroll, which ADR-0096 says users already missed); *a help sample that is a true small picture of the two panes* (rejected: it keeps colour in the help and must change each time the grid changes); *colour-free words such as "filled in its side's colour"* (rejected: true in every theme, but less clear).
