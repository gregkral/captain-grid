# A comparison opens on the whole file

**A comparison opens with every row and every column showing.** All four [[status switch]]es are on, unchanged included, and every [[quiet column]] shows, whatever the width. The grid opens at row 1. This replaces the opening state of ADR-0012 (the differences, with unchanged rows collapsed) and of ADR-0023 (quiet columns hidden where the columns do not fit). The controls do not change: turning the unchanged switch off gives the view of the differences, and *Hide N quiet columns* hides the quiet columns.

**Why.** Users did not understand that rows and columns were missing at the start. They did not see that a press on the unchanged switch brings the rows back. Better words did not fix this (ADR-0023, the amendment on *quiet*). A view that opens on the whole file is what a user expects from a spreadsheet, and nothing is missing until the user hides it.

- **Every way of opening a comparison does this**: the explorer, Open Changes (ADR-0053), `captain-grid compare` and `changes`, a vscode link (ADR-0046), a notebook snapshot, a new path in a side and Swap Sides. Each is a new comparison.
- **The user's choice stays.** After the user moves a switch or the columns button, a refresh and a re-read keep it, as before.
- **Row 1, not the first difference.** If the grid opens part way down the file, it looks like the file starts there. The [[difference cursor]] and the [[difference map]] go to the first difference with one press.
- **Identical files still show the "no differences" panel**, now over all their rows.
- **No width test at open.** Hiding is not decided by the width any more, so `opensShowing` and `bringsForward` in `src/view/quiet.ts` go. `quietColumns` stays, because the button shows its count.
- **The engine's text printout does not change.** `cli.py` prints the differences, with `--context`, because a printout has no switch to press.

**Considered options**: keep the differences default and explain it better (rejected — the *quiet* wording was already this, and users were still confused); a setting to choose the opening view (rejected for now — it doubles the opening states to test, and no user asked for it; it can come later); show all rows but keep quiet columns hidden (rejected — the same confusion, for columns).

**Consequences**: a large comparison now opens on many unchanged rows, and the user does what ADR-0012 did for them: turn off unchanged, or use the difference cursor. The opening is still one fixed state, not a threshold on a row count or a width, which keeps ADR-0012's rule that the same files always open the same way.
