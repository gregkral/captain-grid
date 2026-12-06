---
Status: accepted
---

# The status switch is All and Differences, with a kinds menu

The bar of a comparison had four status switches: changed, added, removed and unchanged, each a sign and a count (ADR-0097, ADR-0101). The first question of a user is "all the rows, or only the differences", and four signs did not say it: the view of the differences was "unchanged off", which users did not find (ADR-0074). **Now there is one [[status switch]]: a frame with two tabs, *All* and *Differences*, and, after a hairline, a kinds button (▾) that opens the kinds menu. The menu ticks which [[kind]]s (changed, added, removed) the *Differences* tab shows.**

**The two tabs.** *All* shows each aligned row, and a comparison opens on it (ADR-0074). *Differences* shows the rows of the ticked kinds, and the other rows collapse into runs (ADR-0012). Each tab has a short count. With a part of the kinds ticked, the tab keeps its name and reads *Differences 10.9M of 12.4M*, and the kinds button has a dot.

**The choice of kinds stays while *All* is lit.** The *Differences* tab thus always says what a press on it shows, and *All* never destroys a choice. A tick in the menu while *All* is lit moves the view to *Differences*.

**The kinds menu.** One line for each kind: a tick box, the sign, the word, the exact count. A last line gives the unchanged count, for information only, so the menu accounts for each row. The last ticked kind takes no press, because one kind must show. A kind with no row is a dim line that takes no press. Alt+click on a line (Alt+Enter or Alt+Space with the focus) shows that kind alone, and the same again goes back. The menu stays open after a press. Escape or a press outside closes it.

**No difference.** The frame shows *All*, lit, and the words *No differences*. There is no kinds button.

**Standing aside.** While a [[filter]] is in force or a [[column filter]] count is pressed, the two tabs stand aside: they are not drawn lit, they take no press, and they keep their state. The kinds menu still opens, to be read: its counts are over the whole comparison, its lines take no press, and it says why. Before this change, the changed switch stayed live under a pressed count, and off released each count. Now the pressed count in the header is the one release.

**A narrow bar.** First *Differences* becomes *Diffs* (and *No differences* becomes *No diffs*), at the room step where the bar's other controls drop their words (ADR-0062). At the last room step the *of M* part goes, and the dot stays. *All*, the counts and the kinds button never go, and the switch never leaves the bar (ADR-0092). The hover cards and the accessible names always give the full word and the exact counts.

**The difference cursor** walks the differences that the grid shows: all three kinds on *All*, the ticked kinds on *Differences*.

**Why *All* has a count.** The count after the filter box also gives the total, but a comparison's count leaves a narrow bar (ADR-0092), and the switch does not. The cost is about 40px and, in a wide bar, one number shown two times.

**What this drops.** The four switches gave 16 states, and this switch gives 8. Each state that shows unchanged rows and hides a kind is gone, and also unchanged rows alone and all four off. The bar no longer shows the count of each kind: it shows their sum, and the menu shows each one. One kind alone is two presses (▾, then Alt+click), where it was one. No key is bound to the switch in this change.

This replaces the parts of ADR-0097 and ADR-0101 that draw four switches, their signs, the hairline before unchanged and the switch whose count is 0. The drawing of a lit tab (ink border, ink fill, the outline in high contrast) and of standing aside stays, and now applies to the two tabs.

**Considered Options**: *keep the four switches* (rejected: users did not find the view of the differences); *the tab takes the kind's word, as "Removed 10.9M"* (rejected: the tab changes its name, and two kinds need the *of* form anyway); *no count on All* (rejected: the count after the filter box leaves a narrow bar); *a press on the last tick goes to All* (rejected: one line would do two different things); *a press on All resets the kinds* (rejected: it destroys a choice); *the kinds button stands aside too* (rejected: the user could not see the count of each kind under a filter); *the "of M" part goes before the word* (rejected: the short word loses no information, the part does).

**Consequences**: a user who wants only the unchanged rows, for example for [[save as]], cannot get them. With counts pressed on several columns, the user releases each one, where one press on changed released all. The help panel, the hover cards and the UI suite change with the control.

## Amendment: the arrows go through the ticked kinds on both tabs

The [[difference cursor]] went through all three kinds on *All* and the ticked kinds on *Differences*. With some kinds not ticked, the arrows on *All* thus went through more rows than the *Differences* count said, and the bar could not show which count the arrows go through. **Now the arrows go through the rows of the ticked kinds on both tabs.** The kinds menu says what a difference is; the tabs say only whether the other rows show. The cost: on *All*, a row of a kind that is not ticked shows in the grid, and the arrows go past it. Considered: *keep all three kinds on All* (rejected: then no count in the bar is what the arrows go through, and ADR-0069's underline cannot point to one).
