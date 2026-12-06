---
Status: accepted
---

# A hidden tab keeps its page

A comparison's or a [[viewer]]'s tab is made with `retainContextWhenHidden`
(`tabOptions` in `src/view/panel.ts`), so putting it behind another tab and
bringing it back finds the page as it was left: a [[filter]] typed and in force,
the [[grid selection]], the [[sort]], [[pinned column]]s, [[hidden column]]s,
[[column width]]s, the [[quiet column]]s' state and the scroll.

Until now VS Code tore the page down whenever its tab was hidden, and the host
rebuilt it on `ready` from what it held: the file or the pair, the split, the
staleness, a read or an apply under way. Everything the user had set in the
view itself was lost — ADR-0023 already noted it cost the pins. That cost was
paid most where the viewer is most used: a [[snapshot]] of a DataFrame looked
at between steps of a debug session, where every step is a trip to the code's
tab and back, and every return found the filter gone.

Keeping the webview costs memory per hidden tab: its document and the
[[window]]s the grid holds, never the file, which stays in the engine. Saving the view's state through
`setState` and restoring it on `ready` was the alternative; it would keep only
what was written down for it, and every lens added later would be lost on a
hide until someone remembered to add it there too.

A page can still be rebuilt — *Developer: Reload Webviews*, a tab moved to
another window, a viewer's retry after its engine crashed — so the host keeps
telling a view that says `ready` what is open, as before. Such a view starts
every [[lens]] afresh.

A refresh does not rebuild the page. A viewer re-read on its refresh, a
snapshot's included, keeps its filter text and runs it again over the new rows
(`view` in `src/view/main.ts`), so a user stepping through a program can refresh
a filtered snapshot and stay filtered.
