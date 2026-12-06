# The default view is the differences, and the whole file is one toggle away

> **Superseded in part by ADR-0074.** A comparison now opens on the whole file, with the unchanged switch on. The differences view is still one press away.

> **Amended in part.** Differences are no longer shown with context: every unchanged row collapses, the ones beside a difference included, so the differences lens shows the changed, added and removed rows, a [[collapsed run]] wherever unchanged rows fell between them, and nothing else. The decision in the title stands. The paragraph below on context, and the considered option it rejected, are the reasoning being overturned; why is at the end.

A user comparing two 500,000-row exports is not looking for 500,000 rows. They are looking for the forty that changed. **Captain Grid therefore opens on the differing rows only — changed, added and removed — with unchanged rows collapsed, and a single control that brings the whole file back.** This is the default in every comparison, not a behaviour that switches on above some row count: a tool that presents two files differently because one crossed a threshold the user cannot see is a tool whose behaviour they cannot predict.

**It is a [[lens]], with everything that implies.** Filtering to the differences never changes which rows were paired, so toggling it cannot move a row, cannot change a verdict, and cannot alter the summary. Per ADR-0011 it is a parameter to `window`, not a reason to recompute: the engine holds the finished alignment and answers a different question about it. The toggle is therefore instant at any file size, which is the property that makes it safe to default one way and let the user flip it.

**Hidden rows are counted, never merely absent.** The collapsed runs between blocks say how many rows they stand for, so the view always accounts for the whole file — in the body, beside the rows they are standing in for, where the user is already looking. The summary does not repeat that total: an accounting kept in the chrome above the panes is one nobody reads, and one number for half a million hidden rows says less than the marker sitting between the two blocks they fell between. This is the same commitment ADR-0006 makes about [[unimportant difference]]s — a tool that drops things from view without saying how many is one nobody can check — applied to the far larger population of rows that simply did not change.

**Collapsed does not mean gone: differences are shown with context.** A changed row with no rows around it is hard to read and easy to misjudge, so each block of differences carries a few unchanged rows either side, and the runs between blocks collapse into an expandable marker rather than vanishing. This is what text diff tools do, and it is why their default view is legible rather than merely short.

**What this buys, stated honestly.** It does not save reading and it does not save comparing: both files must be read in full, and every row compared, before the engine knows which rows differ. The 30-second half of ADR-0010's budget is untouched. What it saves is everything downstream of that — the rows the front end formats, ships and paints, the distance the user scrolls, and the attention they spend confirming that 490,000 rows are still identical. Against the 100ms half of the budget it is a large win, and against the user's own time it is the point of the feature.

It also makes the view's own numbers small. A [[diff]] cursor in this mode advances to the next row rather than searching for it, and a filtered view of a sparse comparison is thousands of rows where the file is hundreds of thousands. The full alignment is still retained — it is two row indices and a status per row, a few megabytes at the budget size, not the cell values — so "show all rows" costs nothing to keep available and needs no recomputation when asked for. Cell values are materialised per window either way.

**Considered Options**: showing the whole file by default, as a spreadsheet does (rejected — the 500,000-row file is precisely the case Captain Grid exists for, and opening it scrolled to the top of half a million unchanged rows makes the user do the tool's job); switching to differences-only above a row-count threshold (rejected — same file, same user, different behaviour, with nothing on screen explaining why); differences-only with no context rows and no counts (rejected — short but unreadable, and it hides the size of what it is hiding); collapsing unchanged runs but keeping them in the scroll extent (a reasonable middle, and what the expandable markers amount to in practice).

**Consequences**: the front end's row addressing has two coordinate spaces — the position in the filtered view and the row's place in the full alignment — and every feature that names a row (the difference cursor, "go to row", a saved position, the sort) has to be explicit about which one it means. Toggling the lens has to preserve the user's place across that mapping, or the toggle becomes a jump. `window` gains the filter and the context-row count as parameters, and `seek` has to answer in whichever space the caller is working in. And the collapsed-run markers are a place where the row count and the diff count are shown together, which makes them the natural home for the honest reporting ADR-0006 and this ADR both ask for.

## Amendment: no context rows

The view opened with three unchanged rows either side of each block, and in use they read as rows the collapsing had missed rather than as a frame around a change. A user looking at a marker that says *194,293 unchanged rows* and then at three more unchanged rows below it has every reason to ask why those were not in the count. The effect is worst where context means least: [[orphan row]]s from the right file gather at the end (ADR-0019), so the rows standing "around" them were just the left file's last three rows, which are not neighbours of anything.

The argument for context was that a change with nothing around it is hard to read. That was answered by something built after this ADR: a collapsed run opens in place, under its marker, and closes again (`rows.ts`), so the rows around a difference are one press away, and only for the differences the user wants them for. The [[column filter]] already showed its rows with no context, for the same reason: a count says how many rows it shows, and any row beside them reads as one the count forgot. The differences lens now keeps the same promise. Every row it shows is a difference, and every unchanged row is in a run that says how many there are.

The window keeps `context` as a parameter, defaulting to none everywhere, the command line included. The command line still accepts `--context`, because a printout has no run to open, so asking for context is the only way it has of showing the rows around a change.

## Amendment: a sort starts at the top of its order

The place this ADR asks a lens change to keep is a place in the same rows seen another way, and for the differences toggle that is what the user wants: the row they were reading is still where they look. A [[sort]] is the one lens for which it is not. The row at the top of the viewport goes wherever it sorts, so keeping it left the grid part way down the new order, and a sort by City opened on *East Leonard* with the *A*s above it, out of sight, reading as a sort that started at *E*. A new or changed sort therefore lands on the first row of its order, as a [[filter]] lands at the top of what it let through (ADR-0040). Clearing the sort is a return rather than a new question, so it goes back to the row the user was on before the first sort, held in alignment indices for the purpose (`sortLanding`). Every other lens change keeps the user's place as before.

## Amendment: a pair whose columns differ opens on every row

*Withdrawn on 2026-10-07: a column only one file has now changes every row (ADR-0031, its last amendment), so the differences already show every value of it, and every pair opens on its differences.*

A column only one file has changes no row (ADR-0031), but it is a difference, and its values are on every row. The differences lens showed them only on the rows that differed for another reason. Where no row differed, it showed one [[collapsed run]] under a header that had no cells, and the "no differences" panel did not come, because the files do differ. Where some rows differed, the new column showed only on those rows, which made the column look nearly empty.

So a pair of files whose columns differ — one added or removed column or more — opens on the whole file (`opensWhole`, `summary.ts`). The whole file is the only view that shows both kinds of difference together. The changed rows keep their marks, the [[difference map]] and the [[difference cursor]] still find them, and *Hide unchanged rows* is one press. A pair with the same columns opens on the differences, as before. So does a pair whose one-sided columns are all set to ignored (ADR-0031, its amendment).

This is not the threshold this ADR rejects. It does not depend on a row count, and the reason is on screen: the summary counts the added and removed columns. The tool makes this choice each time a comparison arrives — the first read, a re-read, an apply — because an apply can make the columns agree (a side read again at the right delimiter is one). Once the user shows or hides the unchanged rows, or presses a count, the choice is theirs, and a re-read keeps it. A side pointed at another file is another pair, and the tool chooses again.

## Amendment: the toggle is four status switches

**The decision in the title stands; the control changes.** The bar had two controls for one question, *which rows do I see*. The summary counts (*1 changed · 3 added · 22 removed*) were a [[column filter]]: with none pressed every difference showed, and a press showed *only* that status. *Show all rows* was a separate button on the right. So the counts looked like labels and showed no state, and the unchanged rows had no count in the bar at all.

Now there are four [[status switch]]es — changed, added, removed and unchanged — each with its count, and each includes its status's rows. A comparison opens with the first three on and unchanged off, which is the differences, as before. Unchanged on as well is the whole file, so *Show all rows* and *Hide unchanged rows* go.

- The rows of a switch that is off collapse into [[collapsed run]]s, which name each status they hold. This keeps "never merely absent". With every switch off, the whole file is one run.
- A pressed column count narrows the rows present on both sides: while any is pressed, those shown are exactly the rows the pressed counts count, changed or unchanged (an `≈` count counts rows that differ only in unimportant ways, whose status is unchanged). A press while changed is off turns it on, and turning changed off releases every pressed count.
- Alt+click on a switch shows that status alone, because otherwise "only the removed rows" takes two presses where one count did before.
- The [[difference cursor]] walks the changed, added and removed rows shown, never the unchanged ones.

**The viewer has no status switches.** A viewer's rows have no status, so there is nothing for a switch to include. This is the parity difference `CLAUDE.md` asks an ADR to record.

**Considered options**: keep the counts as "show only these" and mark the pressed state more clearly (rejected — still two controls for one question, and no count for the unchanged rows); a segmented `Differences | All rows` beside the counts (rejected for the same reason); refuse to turn off the last switch that is on (rejected — a press that does nothing reads as a broken control, and one run says what happened).

## Amended 2026-10-13: a column count shows only its rows

A pressed column count left the added and removed switches in force. So a press on a count of 1 showed that row and every [[orphan row]] too, and the user read the orphans as rows that the count forgot. An orphan row is in no column's count, so it does not belong in what a count shows.

**A pressed count now shows only the rows that it counts, whatever the switches.** The engine applies this, so it also holds while a [[filter]] is in force. The orphan rows collapse into runs that say how many they are.

**While a count is pressed, the added, removed and unchanged switches take no press and keep their state.** This is what the switches do while a filter is in force (ADR-0062). None of the three can add a row, so a press would do nothing. When the count is released, their state is in force again, with nothing to remember. Changed still takes a press, because turning it off releases every count. No switch takes a solo, which would change nothing on screen.

**Considered options**: turn added and removed off on the first press and turn them on again on the last release (rejected — the switches must then remember a set, which a refresh that drops the counts or changed turned off can lose, and under a filter the engine ignores the switches, so the orphans still showed there); have the engine leave out the orphans with the switches still pressable (rejected — a press on added would do nothing).
