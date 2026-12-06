---
Status: accepted
---

# A changed character is coloured, not turned over

The strong fill of a changed cell and its turned-over characters (light text on a dark box, ADR-0086) were loud, and the user wanted the quieter look of Beyond Compare. **So a changed value has a pale fill of its side's colour, keeps its 1px ring, and the characters that changed are in the side's ink and bold. They are no longer turned over.** Red stays on the left and green on the right (ADR-0086); Beyond Compare's red on both sides was rejected.

The fills are the mockup's (`.scratch/pale-highlights/mockup.html`, *Proposed*, ring on): Light Modern `#fde7e4` and `#dff3e4`, Dark Modern `#45231f` and `#1b3a26`. The inks do not change.

**One rule in each place that marks changed characters**: a grid cell, a stat on the Columns page, a value in the column details, the value peek and the help panel's *changed* sample. A value with no characters in common with the other side (`pending` / `hh`) is all in the side's ink and bold. The gap mark (a 1px bar where the other side has characters this side lacks) stays. Bold is the cue that is not colour, so a reader who cannot tell red from green still sees which characters changed. The bold is a thin stroke round each character (`-webkit-text-stroke`), not a heavier font weight: bold glyphs are wider, and in a grid cell a value as wide as its column wrapped to a second line. The stroke does not make the text wider, so a value that fits on one line of its column in the usual weight stays on one line. The stroke reaches a fraction of a pixel past each character, so a value near its column's width can be cut 1 or 2 px earlier; column widths are not measured again. The high-contrast themes keep the old weight. In the value peek, a changed space at the start or end of a value keeps its tint, in the side's ink.

**The ring, not the fill, keeps a changed cell first.** A pale fill cannot be much stronger than an [[orphan row]]'s quiet fill: in Dark Modern, on the left, the two are about the same (1.00:1 against each other). So `contrast.test.ts` no longer holds a changed cell's fill at 1.30 (Light) or 1.25 (Dark) times an orphan's. It holds only that the cell's fill is not weaker than the orphan's, and that the ring is 3:1 or more on the fill. The ring, the [[row mark]]'s bold number and the orphan row's 4px bar keep the two apart.

A [[filter match]] over a changed character keeps its yellow fill and gold ring, and the side's ink on that yellow is held at 4.5:1. If an ink fails, it is darker on the match fill only.

**The high-contrast themes do not change**: they draw no fills, and their changed characters stay turned over in the contrast border colour.

This supersedes, in ADR-0086 and its 2026-11-11 amendment, "turned over" and the fill strengths. The rest of ADR-0086 stays in force.

**Considered Options**: *keep the strong fill* (rejected — too loud); *pale fill with no ring* (rejected — a single changed cell was hard to find among orphan rows, the reason ADR-0025 added the ring); *pale fill and quieter orphan fills to keep the 1.3 rule* (rejected — ADR-0105 made the dark orphan fills stronger because the rows were hard to see); *Beyond Compare as it is, red on both sides and lilac orphans* (rejected — ADR-0086's reason for red and green stands).

## Amendment: no chip in the column details, and the gap bar only in the value peek

**A value that differs in the [[column details]] has no fill, no ring and no padding.** Its changed characters are in the side's ink and bold, as everywhere, and the `≠` in the row says that the row differs. The small box round the value moved its digits 4px left of the plain values in the same column, and the boxes of the two sides touched. Without the box, all the values in a column end at the same edge.

**A stat that differs on the Columns page has its fill and ring on the grid lines**, by the Rows page's rule (ADR-0025): two stats that differ and touch share one line. Before, the ring was 1px inside the cell, so the boxes had gaps between them and did not meet the grid.

**The gap bar is drawn only in the [[value peek]].** In a grid cell, a stat or a value of the column details, it looked like a text cursor. Beyond Compare draws no such mark. A side that only lost characters (`Iver Chemical` against `Iver Chemicals`) keeps its usual ink: its fill and ring mark it, and the other side shows the extra characters in its ink and bold. It is not drawn as a whole-changed value, because that would say every character changed. The same rule applies in the high-contrast themes: which characters are marked is one rule, and only the colours change from one theme to the next.

**Considered Options**: *a fill and ring on the whole details cell, with the same padding on every value* (rejected — the columns still need more space, and the `≠` already marks the row); *remove the gap bar from the peek too* (rejected — the peek has room for it, and there the bar shows where characters went); *draw a side that only lost characters as a whole-changed value* (rejected — it says that characters changed that did not).
