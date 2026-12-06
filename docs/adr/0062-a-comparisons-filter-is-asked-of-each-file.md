---
Status: accepted
---

# A comparison's filter is asked of each file, and shows a row either file lets through

ADR-0040 made the [[filter]] a [[viewer]] word: a comparison narrowed its rows only by the [[column filter]], which asks which rows differ, never what they hold. In use that left a comparison of a million rows with no way to find order 12 but scrolling, and broke parity (CLAUDE.md): the same bar did something in one tab and was missing from the other. **A comparison now has the viewer's [[filter bar]], the same expression language and the same parser, and the whole expression is asked of each file's rows on their own: an aligned row is shown when its left row passes or its right row does, and it is drawn with its partner, unlit.**

**Per side, not per condition.** `[id] = 12 and [status] = shipped` asked condition by condition across the pair would show a row whose left is `12` and whose right is `shipped` — a row neither file has. Asked of each side, every row shown is one a file really holds, which is what the user can go and check. An [[orphan row]] is asked on its one side.

**One bar for two files whose columns need not agree.** A condition on a column only one file has, or one that does not read at a side's [[column type]] (`[price] > 5` where the left's `price` is text), fails on that side and is still asked of the other; the rest of the expression is asked of both, so a [[search term]] beside it still searches both files. The bar says which condition was left out on which side. Only a condition that reads on neither side is refused. Refusing the whole filter would make one file's stray `n/a` (ADR-0044) stop the user searching the other; skipping the whole side would quietly stop a word search reaching a file.

**While a filter is in force, the rows it does not let through are absent, not collapsed.** This departs from ADR-0012, where the view accounts for every row by [[collapsed run]]s. A search is a question about particular rows: a screen of runs saying *4,000 unchanged rows* between the three answers reads as a search that failed, and a matching row hidden in a run because it happens not to differ is an answer withheld. So every row the filter lets through is drawn, changed or not, and differences-only stands aside until the bar is emptied, which goes back to the lens the user was on. The rows button is off meanwhile, and so are the [[summary]]'s *changed*, *added* and *removed* counts: a press made before is set aside and is back when the bar is emptied. A pressed column count still joins the filter, so *order 12's rows that differ in price* can be asked. At first the summary counts stayed on and joined the filter too. But beside a filter, a status button read as part of it and made the bar harder to read. A column's count asks the narrower question, which is the one worth asking. The [[summary]], the column counts and the [[difference map]] stay over the whole comparison — they are facts about the pair, and a map of the matches would put differences where there are none. The [[difference cursor]] walks only the rows let through.

**A quiet column holding a match is shown.** A [[quiet column]] is hidden by the layout, not by the user, so a row shown because of a value in it would be shown for a reason the user cannot see. One the filter names, or in which it matched a cell among the rows it lets through, is shown while the filter is in force and hidden again when the bar is emptied. A [[hidden column]] the user hid by hand stays hidden: they said they did not want to read it. This holds in the viewer too.

**Where the two differ, and why.**
- ~~*No count in a comparison.*~~ Reversed: see the amendment *a comparison counts its filter's rows*.
- *No [[copy as Python]] in a comparison.* No line of Python reproduces an alignment, and two lines filtering each file would read as the view on screen when they are not.

**Considered Options**: *per condition across the pair* (rejected — above); *refuse a filter that does not read on both sides* (rejected — above); *keep the collapsed runs under a filter* (rejected — above, and first chosen, then reversed in the same discussion once a matching row was seen hidden); *switch to the whole-file lens on running a filter* (rejected — it changed a lens the user had not touched, where standing aside gives it back); *a count of pairs* (rejected, then chosen by the amendment *a comparison counts its filter's rows*); *a count of rows per side* (rejected — it needs a new answer from the engine); *the summary counts left on to join the filter* (first chosen, then reversed — above); *a separate search box over the column filter* (rejected — two languages for one job, as ADR-0040 rejected chips beside the bar).

**Consequences**: the bar is narrow at rest in both tabs and widens while it has the focus or holds text, and when the bar runs out of room its controls drop their labels for their icons, in both tabs. The bar never wraps. One function, `barStage` in `room.ts`, picks the stage from the room the bar measures. The stages are: full, with the counts' words and the controls' labels; `terse`, where the counts drop their words for their short forms, all at once (*3 changed* becomes `≠3`, *2 columns not compared* becomes `⊘ 2`, and *3 of 26* becomes `3/26`) and the controls keep their labels; then `icons`, every control's icon alone, the counts still short. The counts' words go first because they are worth less room than the controls' labels: each row beside the panes wears the same sign as its count, so `≠3` is learned from the grid, but a control's icon alone says nothing until it is hovered. At first the row counts showed only their signs at every stage, to save room, and said their words only in the tooltip; that read as code to a new user, so they now say their words while the bar has room. Only a comparison has the `terse` stage, because a viewer's bar has no counts to shorten: a viewer goes from full to icons. A wider bar never shows fewer words than a narrower one. Each word stays its count's or its control's tooltip and accessible name. Out of room at its last stage, the filter box goes down from its rest width to its least, 120px. The `[` picklist offers each [[column slot]] once, naming both spellings and both types where the sides differ. A [[filter match]] is drawn over a changed cell's marks, ringing the whole match while changed characters keep their own ink. Which side of a row the filter let through is said by the engine, as `left_matched` and `right_matched` on each entry of a filtered window: the webview cannot ask a whole tree of a row, so without them it would light a partner that only holds a term.

## Amendment: the status switches at each stage of the bar

The four [[status switch]]es took the place of the row counts. Each switch's mark holds its status's sign at every stage, so a switch has no short form to drop to at `terse`: it keeps its mark, its label and its count there. At `icons`, a switch drops its label too and keeps its mark and its count, and its hover card says the label. `barStage` measures the counts at all three stages for this.

## Amendment: no cursor position in the bar

The bar no longer says *3 of 26*, so `terse` has no `3/26` (ADR-0069, its last amendment). The difference arrows have the same width at every stage, so `fitBar` counts them as fixed width, as it counts the padding and the gaps.

## Amendment: the bar drops its labels one group at a time

The bar went from `full` to `icons` in one step: at one pixel too narrow, every label went at once. In a comparison with a long filter and a quiet-column button, this happened at a normal tab width (980px on a laptop). Now the bar drops its words in steps, one group at a time, and the least needed words go first. A comparison's steps are:

1. the filter's count leaves the bar, with a filter on (`count`). A comparison's bar is fuller than a viewer's, so the count goes before any control drops its words. Its text stays in the status for a screen reader (see the amendment *a comparison counts its filter's rows*);
2. the difference arrows' words (*Previous difference*, *Next difference*) go, and the rings stay, one over the other (ADR-0069);
3. the counts go to their short forms (`terse`);
4. *Read as* keeps only its glyph;
5. *Go to column* keeps only its glyph;
6. *Hide N quiet columns* keeps its glyph and a count;
7. the status switches drop their labels, and out of room there, the filter box goes to its least width (`icons`).

A viewer has no arrows and no status counts, and it keeps its filter count, so its steps are 4, 5, 6 (its columns button, for the columns hidden by hand) and then the filter box, in the same order. A step that changes nothing in a tab is not one of its steps. One function picks the step for both tabs, by the same rule as before: the first step that fits. The rule that a wider bar never shows fewer words than a narrower one stays. This replaces "all at once, so the bar never looks half collapsed": a group keeps its glyphs and its rule, so a bar with some groups as glyphs reads as a bar made short, not as a bar that is broken.

The full bar is also narrower. The filter's `?` is inside the box at its right edge, as VS Code's find widget holds its buttons. The × comes in to its left while the box holds text, so the `?` does not move. A viewer's copy icon is inside the box too, at the left of the `?` (ADR-0092), and the count stays outside the box. Refresh is a glyph at every stage, in both tabs. *Refresh* is its tooltip and its accessible name, and a moved file's tag still says why to press it. The space between the bar's parts is 16px, not 24px. The space inside a group is less than 16px, so the groups still read as groups.

**Considered**: keep all-at-once and only make the full bar narrower (icons-only mode comes later, but it is still a cliff); a `…` overflow menu for the controls (a control that the user uses often goes out of sight, and a menu is one more press).

## Amendment: the columns button keeps its noun one step longer

At the `columns` step (6 in the list above, 8 in `room.ts`), the columns button kept only its glyph and a count, `3`. A bare count does not say what it counts. Now, at the `columns` step, the button keeps its glyph, its count and the kind of column: `3 quiet` or `1 hidden`. Only at the last step (`icons`) does it keep its glyph and the count alone. At each step where the button does not show its whole label, its hover card's first line is the whole label (*Hide 3 quiet columns*). The accessible name is the whole label at every step. This is the same in a viewer and a comparison, which draw the button by one function.

## Amendment: a comparison counts its filter's rows

This reverses *No count in a comparison*, above. That choice said that a number of pairs answers nothing the user asked. A filter that matches nothing showed that it does: with no count, two blank panes looked the same as a wait or a fault, and a screen reader said nothing. The user asks one thing: did the filter find rows?

A comparison's bar now has the viewer's count, for example `6 of 12 rows`. The first number is the rows shown. The second is all the aligned rows, whatever a [[status switch]] or a [[column filter]] leaves out. So the second number stays the same while the user works. It is not a count per file, because that needs a new answer from the engine and two places to read.

The count is the first thing to leave a comparison's bar when room runs out. Its text stays in the status for a screen reader. At a usual tab (about 1110px) with a filter on, the count can be out of view, and only the status says it. The box with the focus also takes that room in a wider tab. This is accepted, because the room would otherwise come from the controls' words, which the user needs more.

While a filter runs, only the count leaves. At a step past `full`, the bar draws *Filtering…* after the box, off the bar's line, and the status keeps the whole sentence *Filtering… Esc stops it.* The whole sentence cannot fit: with the focus in the box, a usual tab has about 54px free. Off the line, the short form changes no step and does not rewrap the box. Where less room is free, it covers the tools for the run, and a click goes through it. A viewer keeps the count's room, so it always draws the whole sentence.

The status is in the page in both tabs at all times, also with nothing to say, because a live region must be there before its text comes. A viewer keeps the count's room at all times. A comparison keeps it only while a filter is on or running: its bar is fuller, and the room would take the controls' words from each comparison with no filter.

Under a filter the statuses stand aside, so a [[status switch]] cannot hide a match, and the [[no-match card]] needs no line for it.

The [[no-match card]] says *Asked of both files* only when both were asked all of the filter. Otherwise it says *Not all of it was asked of the left file.* (or *right*, or *each file*), and the hint under the box names the conditions. The hint can run to the tab's edge and not to 560px as an error can, because it names conditions on two files, and a second line covers the column names.

## Amendment: the count gets short first and leaves late

This reverses one paragraph of the amendment *a comparison counts its filter's rows*: "The count is the first thing to leave a comparison's bar … This is accepted." At a usual laptop tab (about 1,100px, with the Explorer open) and a filter on, the bar showed no count. The dimmed status switches kept their whole-file counts, and the user could read them as the filter's result. "How many rows match?" is the first question after a filter, so the count is worth more room than *Go to column*'s words.

The count now has a short form, `1,204/904K` for `1,204 of 904K rows`. It is the first thing to change when the bar has less room, in both tabs. Earlier this ADR removed `3/26`, because a bare fraction does not say what it counts. This fraction is accepted, because it sits after the filter box, and its hover card says the whole count (`1,204 of 904,288 rows`), as the hover card of each control that drops its words does. Its accessible name and the status stay the whole sentence. The numbers shorten from 10,000, as before.

A comparison's count leaves the bar only after *Go to column* keeps only its glyph, and before the columns button drops its label. A viewer's count never leaves. The steps in `room.ts` are now: `full`, `fraction` (the count is short), `pages`, `arrows`, `terse`, `readas`, `goto`, `countout` (a comparison's count leaves), `columns`, `icons`. In a viewer, `fraction` is a step, and `countout` changes nothing, so it is never the answer. The steps are the same with the focus in the box and without it.

While a filter runs, only `full` draws the whole sentence *Filtering… Esc stops it.* From `fraction` on, the bar draws *Filtering…* in the count's room, in both tabs. After `countout`, a comparison draws it after the box, off the bar's line, as before. The status keeps the whole sentence.

To give the room back, the box with the focus is smaller: 36% of the bar, from 288 to 468px (it was 40%, from 320 to 520px), in both tabs. The box's least width with the focus (`FOCUS_LEAST`, 280px) does not change.

The dimmed status switches under a filter can still be read as the filter's result. This amendment does not change them.

**Considered**: *the count in the pane foot* (it never leaves, but it is far from the box, a count in the left foot reads as the left file's, and the viewer's count must move too); *the count takes the place of the status switches under a filter* (it also stops the misread, but the user cannot see the whole-file differences while filtering, and the count is left of the box in one tab and right of it in the other); *a comparison's count never leaves* (the room at the narrowest steps must then come from the columns button's noun and from `barOut` sooner); *`1,204 of 904K` as the short form* (about 35px wider).
