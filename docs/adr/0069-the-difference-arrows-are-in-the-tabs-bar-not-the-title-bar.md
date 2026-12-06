---
Status: accepted
---

# The difference arrows are in the tab's bar, not the editor title bar

The [[difference cursor]] had two pairs of arrows: one in the editor title bar, next to the settings gear, and one in the tab's bar, beside the counts (issue 15 of the impeccable review). **The comparison tab's bar has the only arrows. The editor title bar has no difference arrows.** Alt+F5, Shift+Alt+F5 and the palette commands stay.

**Why the bar.** The user reads the counts and *3 of 26* there, so the way to the next difference is where they look. The bar's arrows name their keys in their hover cards, drawn and opened as a status switch's card is, so the user also learns the keys there.

**Why not both.** Two pairs that do the same thing take room twice, and the title bar's pair was far from the counts that it moves through. The title bar now holds *Swap Sides* and the settings gear.

**Consequences**: the commands keep their `enablement` (`captainGrid.hasNextDifference`, `captainGrid.hasPreviousDifference`), so a key and a palette entry are off where the bar's arrow is off. The commands have no icon, because no menu draws them. The page cannot read the manifest, so the chords that the cards name are held once in `src/view/keys.ts`, and `src/menus.test.ts` holds the manifest's keybindings to them.

**Considered Options**: *keep both pairs* (rejected, see above); *only the title bar's pair* (rejected: far from the counts, which is the problem issue 15 is about).

## Amendment: no position text between the arrows

The bar no longer says *3 of 26* (or `3/26` in a narrow bar) between the two arrows. The text appeared only when the cursor came on screen, and then it pushed the down arrow to the right, under the pointer of a user who presses it again and again. Each change of its width (*9 of 26* → *10 of 26*) moved the arrow again. Users did not use the number. Now the two arrows stand side by side at all times, and the down arrow does not move. The engine's `tally` stays: it decides which arrow is off at the first and the last difference, and so the `enablement` of Alt+F5 and Shift+Alt+F5. The [[viewer]] has no difference cursor (ADR-0062), so parity does not change.

## Amendment: the arrows have words, one over the other

The two arrows were glyphs only. A new user did not know what they were, because every other control in the bar has a word. Now the bar shows *↑ Previous* over *↓ Next*, the words VS Code's diff editor uses. They stand on 16px lines, as the status switches do, so the bar is no taller. Both arrows are as wide as the wider one, and no word changes, so the down arrow still does not move under the pointer. At the bar's last stage (`icons`, ADR-0062) the words go with the controls' labels, and the glyphs stay. The accessible names stay *Previous difference* and *Next difference*, and the cards still say the keys. A card opens under the two arrows, not under one, so the previous arrow's card does not cover the next arrow. Each arrow is now 16px high, under WCAG 2.2's 24px target. This is the trade the status switches accepted for the same lines; the keys are not affected. Considered: a *Differences* word after the pair (it reads as a heading for the counts), a bordered pair with the key in it (the widest, and the only bordered control in the bar), and a small caption over the pair (9.5px text is hard to read).

## Amendment: the words say *difference*, and each arrow has a ring

*Previous* and *Next* alone did not say what they go to. Now the bar shows *Previous difference* over *Next difference*, the same as the accessible names and the cards' headings (`stepWord`). At the bar's last stage the two thin arrows stood alone, one over the other, beside the switches' filled marks, and did not look like a control. Now each arrow is in a 14px ring (`stepMarkPaths`), as each switch's sign is in a 14px square. The ring is round because a press goes somewhere and holds no state; a square is a switch. The arrows stand 12px after the switches, as the switches' second column stands after the first, so at the last stage the bar shows three columns of marks. The arrow's box has its centre at the ring's centre, and `src/view/switches.test.ts` holds it there. Nothing changes width, so the down arrow still does not move under the pointer. Considered: the two glyphs side by side at the last stage (a change of shape between stages), the pair in one shaded well (the only control with a fill at rest), and an arrow that points to a blue bar (the changed colour on a control that also goes to added and removed rows).

## Amendment: the arrows' words go first

When the bar is short of room, the arrows' words are the first words that it drops (ADR-0062, its last amendment). They go before the counts' short forms and before any control's label. The rings stay beside the counts that they move through, and each arrow's hover card still says its words and its key, so the arrows lose less than any other label would. The rings stay one over the other, in the same place, so the down arrow does not move under the pointer.

## Amendment: the arrows are 24px glyph buttons side by side

ADR-0094 (the bar's controls are 24px targets in one row) replaces the words, the rings and the 16px lines of the amendments above. The arrows are two 24×24 glyph buttons, side by side. Each has its own hover card, with its words and its key. The down arrow still does not move under the pointer.

## Amendment: the arrows are at the end of the status switch's frame, and the count lights with them

The arrows stood 6px after the [[status switch]], outside its frame, and nothing tied them to the differences they go through. **Now they are at the end of the switch's frame, after ⌄ and a rule from the frame's top edge to its bottom edge, in a group of their own named *Step through differences*.** The place is the same with *All* lit and with *Differences* lit, so it does not say that the arrows work in one view only. **While the pointer or the keyboard focus is on an arrow, the *Differences* count is underlined**, in both views: the link shows at the moment of use. Only the first number is underlined when some kinds are not ticked. Nothing is underlined under a [[filter]], under a pressed [[column filter]] count or on the [[columns page]], where the tab's count is not what the arrows go through. A focus from a click and the keys Alt+F5 and Shift+Alt+F5 underline nothing. The cards keep their headings, with no count. In high contrast the underline takes the theme's active contrast border, as a lit tab does. While the tabs stand aside the arrows keep full ink, because they still go somewhere. With no difference both arrows stay, off. In a narrow bar the arrows and their rule go first. The down arrow still does not move under the pointer.

**Considered Options**: *the arrows as the tail of the Differences tab* (rejected: with *All* lit they sit in a tab that is off and can look off, and with *Differences* lit the ring holds them, so they seem to belong to that view only); *a bracket round Differences and the arrows* (rejected: at rest it ties the arrows to a count they do not go through under a filter, a pressed count or on the Columns page, and it puts a frame inside a frame); *Next difference, of 26 in the card heading* (rejected: a position number, which this ADR removed, and false in the same states).
