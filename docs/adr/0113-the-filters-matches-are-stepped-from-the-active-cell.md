---
Status: accepted
---

# The filter's matches are stepped from the active cell

A [[filter]] lit its [[filter match]]es, but the user had to scroll to find them. A match can be 400,000 rows down, past the rows the webview holds. **Now two chevrons in the [[filter bar]], before the ×, and F3 and Shift+F3 step the active cell to the next or the previous cell that holds a match. The active cell is the cursor. The [[engine]] seeks the next cell.**

**When the chevrons show.** Only while a run filter has a [[search term]] or a `~` condition that is not under `not`. These are the only parts that light a cell. With a filter that lights no cell, there are no chevrons and F3 does nothing. A term under two `not`s lights again, because two `not`s cancel: the webview (`matches.ts`) always read it so, and the engine now reads it so too. This also changes *holding* (the columns where the terms matched a cell): a term under two `not`s now counts there.

**The active cell is the cursor.** No other state holds the place. The matches in the active cell are the *current match*, in full gold. A click or an arrow key that moves the active cell also moves the current match. A step moves the [[grid selection]] with it, so Cmd+C copies the cell. This is not what the [[difference cursor]] does: it leaves the selection where it was. A match is a cell, and the user wants to act on that cell. A difference is a row. After a step, *Next difference* seeks from that row, as it does after a click.

**What a stop is.** A stop is a drawn cell, in a shown row, with at least one match. The order is across the row (the left [[pane]], then the right), then down. A cell with two matches is one stop. A column that the user hid is not a stop. A [[quiet column]] that the filter shows is a stop. A step starts from the active cell. With no active cell, or when the filter hides its row, the next match starts from the top and the previous match from the bottom. When the user hid the active cell's column, the step starts where that column would be, so it goes to no cell on the wrong side of the active cell. It stops at the ends and does not wrap. There the chevron is off, as the difference arrows are.

**The engine seeks.** The webview keeps lighting the cells on screen. The engine finds the next stop by the same rule, which `filtering.py` already applies to the drawn text. The tab sends the row, the side, the column slot and the columns that are shown. The engine sends back the next stop, and whether one more is after it, so the chevron knows when to be off. A step inside the rows the webview holds needs no engine call: the webview reads those rows by the same rule as it lights them (`stops.ts`), up to 400 rows from the start. Past them, it asks the engine from the row where they end. When the active cell moves another way, the tab asks again, both ways, once the active cell settles. A test on one shared fixture checks that the webview and the engine find the same cells.

**No position text.** The chevrons have no *3 of 1,204*: ADR-0094 keeps a position out of the bar. *1,204* counts rows, not cells. A count of the cells would also be a full pass over the file. Each step tells a screen reader the row, the column and the cell's text.

**Keys.** F3 and Shift+F3 are the palette commands *Next Match* and *Previous Match*. They are bound with the `when` clause of ADR-0093, and the output viewer reads them itself. In the box, when its text has already run, Enter goes to the next match and Shift+Enter to the previous one, as in VS Code's find widget. When the text has changed, Enter runs it, as before.

**Size.** Each chevron is a 24px-wide target as high as the box (ADR-0094). The chevrons stay on the box's first line when the box wraps, and a narrow box cuts its text before it loses them. A box with the focus that has less than 96px of room for its text keeps one line and does not wrap: wrapped lines that narrow hold a few letters each, and the user could not read them.

**The empty box never cuts its words.** In the same change, the placeholder shows the longest form that fits whole: *Filter rows in both files, as [qty] > 10*, then *Filter rows in both files*, then *Filter rows*. The short grammar form for a file with no number column goes. The `?` card keeps the grammar and the examples.

**Considered Options**: *a match cursor apart from the active cell* (rejected: two places that say "you are here"); *the engine sends match spans in each window, and the webview stops lighting by itself* (rejected for now: one rule, but a larger change to the window protocol, ADR-0011); *a position, as VS Code's find widget shows* (rejected: see above); *wrapping at the end* (rejected: the difference cursor does not wrap); *the shafted arrows ↑ ↓* (rejected: these are the difference arrows; chevrons are VS Code's find widget's).
