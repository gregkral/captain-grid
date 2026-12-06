---
Status: accepted
---

# Each bar control has a VS Code key

Before this change, only the difference arrows had keys that VS Code binds (Alt+F5, Shift+Alt+F5, ADR-0069). The page read Ctrl+F itself, and the other bar controls had no key. **Now each of these bar controls has a key: a palette command that `package.json` binds only while the focus is in a Captain Grid tab. The page does not read the keys itself.** This is the same in a [[viewer]], an [[output viewer]] and a comparison.

| Control | Key (Ctrl is ⌘ on a Mac) |
|---|---|
| Filter box | Ctrl+F |
| Rows and Columns pages | Ctrl+Alt+P |
| [[Go to column]] | Ctrl+G |
| *Read as* | Ctrl+E |
| *Refresh* | Ctrl+R |
| [[Save as]] | Ctrl+S |

**Simple keys are more important than keys with a meaning.** Each key is one modifier and one letter or digit, except Ctrl+Alt+F and Ctrl+Alt+P, which have two modifiers (see the amendment below). A letter that would have a meaning was not always free: R is *Refresh*, so *Read as* is E, and C is copy, so the pages were 1 and 2 (until the amendment below). The [[hover card]] of each control and the Help panel name the key, so the user does not need to guess it.

**While the focus is in a Captain Grid tab, these keys replace VS Code keys. In a side bar (the Explorer, Search), the panel (the terminal, Problems) or the secondary side bar (the chat), they do not. There, each key does what VS Code does with it.** The `when` clause of each key is: a Captain Grid tab is in front, and `!sideBarFocus && !panelFocus && !auxiliaryBarFocus`. VS Code has no context key for the focus in a webview. These three keys are VS Code's own, and they are true at once, with no message from the page. The palette's `when` has no focus term. The open palette has the focus itself, so a focus term would hide the commands. The keys are: Ctrl+G (*Go to Line* on Windows and Linux), Ctrl+E (a second *Quick Open* key on Windows and Linux; Ctrl+P still works), Ctrl+R (*Open Recent* on Windows and Linux) and Ctrl+S (*Save*, which does nothing in the tab). On a Mac, ⌘G and ⌘E are editor keys that do nothing in the tab.

**Ctrl+E opens and closes *Read as*.** A second press closes the open panel, as a second click on its button does, and the focus goes to that button. The palette's *Read As…* does the same, because it is the same command.

**The filter box no longer shows its key.** The empty box shows the funnel and *Filter rows* only. The box's `?` card and the Help panel name Ctrl+F.

**A notebook's [[output viewer]] reads the keys itself.** A `when` clause can name a tab, but not one output of a notebook, so a VS Code key cannot reach the output viewer. Its page reads the keys of the controls it has (Ctrl+F, Ctrl+Alt+F, Ctrl+Alt+P, Ctrl+G, Ctrl+E and Ctrl+S; it has no *Refresh*), and only there, and answers each as it answers the command in a tab. Its cards name the keys, as a tab's do.

**Amended 2026-11-01: one key switches the page, and Ctrl+1 and Ctrl+2 are VS Code's again.** Before, Ctrl+1 showed the Rows page and Ctrl+2 showed the Columns page. Now Ctrl+Alt+P (⌥⌘P on a Mac), the key of the new command *Switch Page*, shows the page that is not shown now. The reasons:

- Ctrl+1 and Ctrl+2 move the focus between editor groups. They are how a user goes out of a split, for example from a comparison to a source file next to it. The tab does nothing with the focus of a group, but the keys are not free: with them bound, the user cannot leave the tab by these keys.
- There are only two pages, so one key that toggles is enough.
- The key has two modifiers, as *Clear Filter* (Ctrl+Alt+F) has. Ctrl+Alt+P is free in VS Code's default keys on Mac, Windows and Linux while the focus is in a Captain Grid tab. On a Mac, VS Code uses ⌥⌘P only in a text editor's Find, the Search view and the Keyboard Shortcuts editor.
- On a keyboard layout where AltGr+P types a character, this keystroke in the filter box switches the page and types nothing. We accept this risk, as for Ctrl+Alt+F.

*Show Rows* and *Show Columns* stay as commands, with no default key and not in the palette (their palette `when` is `false`). A user can bind a key to each in VS Code's Keyboard Shortcuts editor, and a key that a user bound before continues to work. The [[hover card]] of each tab of the page switch, and the Help panel, name the key of *Switch Page*. Ctrl+G, Ctrl+E and Ctrl+R do not change: on Windows and Linux they replace commands that do nothing in a grid (*Go to Line*), that have a second key (*Quick Open*, Ctrl+P), or that work again when the focus is out of the tab (*Open Recent*).

**Considered Options**: *keys that the page reads*, as Ctrl+F was, with plain letters such as `g` when no text field has the focus (rejected — they are not in the palette, and the user cannot change them in VS Code's Keyboard Shortcuts editor); *two modifiers, such as Ctrl+Shift+1 and Ctrl+Shift+R, to keep VS Code's keys* (rejected — harder to press and to remember; also, Ctrl+Shift+R means "hard reload" in a browser); *Ctrl+, for Read as* (rejected — it opens VS Code's settings, and Captain Grid has its own *Settings* gear); *Ctrl+Shift+S for Save as* (rejected — Ctrl+S is simpler, and *Save* does nothing in the tab); *a context key that the page sets on focus and blur* (rejected — it comes through a message, so a key pressed just after Ctrl+Tab can go to the wrong place). At the 2026-11-01 amendment: *move G, E and R too* (rejected — they replace commands that do nothing in a grid, have a second key, or work out of the tab); *Ctrl+Alt+1 and Ctrl+Alt+2* (rejected — VS Code puts its editor-layout keys on digits with modifiers); *no key for the pages* (rejected — each bar control has a key); *keep Show Rows and Show Columns in the palette* (rejected — three page commands for two pages; they stay bindable).

**Consequences**: there are new commands *Focus Filter*, *Clear Filter* (Ctrl+Alt+F, the × of the filter bar), *Go to Column*, *Read As…* and *Refresh*. The existing *Save Shown Rows As…* gets a key. Since the 2026-11-01 amendment, the new *Switch Page* has the page key, and *Show Rows* and *Show Columns* have no default key. As ADR-0069 says, `src/view/keys.ts` holds the chords, and `src/menus.test.ts` checks that the manifest uses the same chords. Where its control can be off, a command keeps an `enablement`, or the page ignores its message (as *Go to Column* does on the Columns page), so a key does nothing when its control is off. The *Rows*, *Columns* and *Go to column* controls get a hover card in place of a browser tooltip.
