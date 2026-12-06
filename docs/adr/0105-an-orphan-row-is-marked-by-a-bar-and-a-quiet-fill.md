---
Status: accepted
---

# An orphan row is marked by a bar and a quiet fill

ADR-0096 gave the number of a changed row and of an [[orphan row]] the same fill: the side's changed-cell fill, in bold. ADR-0101 then made the orphan fills in Dark Modern stronger, 1.32:1 (added) and 1.29:1 (removed), because at 1.07:1 the rows were hard to see. Together, in dark, a run of removed rows became a red block. Its numbers were the same red as the one changed cell, and its cells were nearly as strong. One red meant both "changed" and "removed", and twenty-two removed rows took the eye from the changed cell that the user came to see.

**Now the strong fill is for changed cells only.** An orphan row's number has no fill. It has a 4px bar at the pane's edge in its side's added or removed ink, and the number is in that ink at regular weight. A changed row's number keeps the changed fill in bold. This is the same in Light Modern and in Dark Modern. Each theme uses its own inks: `--added-ink` and `--removed-ink`.

**The dark fills go down.** In `body.vscode-dark`, an added row's cells go from `#20392a` (1.32:1 on the page) to `#1c3024` (1.18:1), and a removed row's from `#4a2a24` (1.29:1) to `#3c2723` (1.18:1). They keep their hue, so the cells still say added or removed when the bar is off screen. ADR-0101 rejected 1.19:1 as still faint, but at that time there was no bar. The bar and the coloured number now keep the rows easy to see. The changed cells keep their fill (1.50:1 and 1.61:1) and their ring.

**The light fills do not change** (1.08:1 and 1.07:1). Light Modern gets only the bar and the coloured number.

**High contrast does not change.** It draws no fills. A row number is boxed, solid for an orphan row and dashed for a changed row, as ADR-0096 says.

**While row numbers are off**, the [[row mark]] is the 4px stripe of ADR-0096, as before. The orphan bar is the same stripe, drawn on the number's cell.

This replaces, in ADR-0096, the rule that an orphan row's number takes the changed fill, and the rejection of *a stripe on the row number*. That stripe was rejected as too thin at speed when it was the only mark. Here the stripe comes with the number in colour and a tinted row. In ADR-0101, it replaces the dark orphan fills. In `contrast.test.ts`, a dark orphan fill is now at most 1.22:1 on the page. A changed cell's fill must be at least 1.25 times the orphan fill of its own pane. With these fills, it is 1.27 times on the left and 1.36 times on the right.

**Consequences**: on the left pane, a removed row and a changed row no longer look the same at the number. The cells of a run of orphan rows are quieter in dark, and the run is found by its bar. The run has no rule at its top or bottom. If the bar and the quiet fill are not enough, a rule at each end of a run (option C in the mockup) is the next step.

**Considered Options**: *keep ADR-0101's fills and change only the number* (rejected: the block of cells stays nearly as loud as the changed cell); *a neutral grey fill with colour only in the bar and the number* (rejected: an added row and a removed row look the same in the cells); *quiet fill, bar and a rule at each end of a run* (not now: each row would have to know if it starts or ends a run; kept for later if the rows are faint); *quieter fills with no bar* (rejected: that is ADR-0101's problem again). See `.scratch/orphan-row-bar/mockup.html`.
