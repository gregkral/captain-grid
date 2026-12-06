---
Status: accepted
---

# The bar's controls are 24px targets in one row

The [[status switch]]es stood in a 2×2 grid, and the difference arrows stood one over the other, all on 16px lines (ADR-0069). Each was under WCAG 2.2's 24px target (SC 2.5.8). The switches also read as a legend, not as controls: a mark, a word and a number, with no edge (impeccable critique, 2026-10-27). **Now the switches are one row in one frame: changed, added and removed, a hairline, then unchanged. Each switch is a 24px target that shows its mark and its count, and no word. The arrows are two 24×24 glyph buttons side by side, with no words and no rings. Every label in the bar is 13px, in a [[viewer]] and a comparison alike.**

**The frame.** The switches have one border, drawn as the page switch's is. A switch that is on has its filled mark and the fill of a pressed control. A switch that is off has an outlined mark and no fill. The frame changes only what the user sees: each switch is still its own Tab stop, and Alt+click, Alt+Enter and Alt+Space still show one status alone.

**No words.** One row with words did not fit: it needed about 100px more than the 2×2 grid, and the bar dropped words at about 950px instead of about 720px. Without words, the row is narrower than the 2×2 grid was. The word is in each switch's [[hover card]] and accessible name, and the card's heading gives the exact count. The signs ≠ + − = and the status colours are the grid's row marks, so the user sees them in the grid too.

**Short counts.** A count from 10,000 is short: K, M or B with at most three digits (`10.2K` for 10,268, `12.4M` for 12,480,311). It is cut, never rounded up, so it never says more rows than there are. Below 10,000 a count is exact. The viewer's count after the filter box uses the same form, drawn by the same function. The [[collapsed run]] markers stay exact.

**A count of nought.** A switch whose count is 0 is drawn off, at full ink, and takes no press. It was faded to 0.6, which read as broken. An arrow that is off at the first or the last difference is still faded, as a disabled button is in VS Code.

**Room steps** (ADR-0062). The `arrows` step drops nothing now, and the `icons` step drops nothing from the switches. Both keep their places, so the steps keep their names, as `readas` does.

**Consequences**: the switches never drop a word, because they have none. A new user must hover a switch to learn its word. This is the cost that ADR-0069 did not accept for the arrows, and it is accepted here: the signs and colours repeat the grid's marks, and the counts stay at every width.

**Considered Options**: *one row with words, count first* (`7 changed`; rejected: the bar dropped its words about 230px sooner); *keep the 2×2 grid on 16px lines* (rejected: under the 24px target, and it read as a legend); *words that drop as a room step* (rejected: one more step and a state that changes as the tab is resized, for words that the cards already give); *full counts at every width* (rejected: a count of millions made the widest switch).

## Amended 2026-11-08: a switch stands aside while it takes no press for a filter or a count

A switch now *stands aside* while a [[filter]] is in force, and added, removed and unchanged stand aside while a [[column filter]] count is pressed. A switch that stands aside has no border, no fill and faint ink, also when its count is 0, and it is faded to 0.6. So a switch whose count is 0 is at full ink only while nothing makes it stand aside. See the *Status switch* entry in `CONTEXT.md`.
