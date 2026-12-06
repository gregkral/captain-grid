# The key is proposed rather than guessed, and profile edits take effect when the user says so

Two things have to be true of a comparison the user has not configured yet. It has to be useful before they touch anything, and configuring it must not charge them a full recomputation per click. **So Captain Grid proposes a [[key column]] when it opens a file pair, and every subsequent change to the [[comparison profile]] is staged until the user applies it.**

## The proposal: the leftmost column that can actually be a key

Defaulting to "the first column" would be right most of the time and confidently wrong the rest, and a wrong key is not a cosmetic failure — it pairs unrelated rows and reports differences that do not exist. **The engine therefore checks rather than assumes: the proposed key is the leftmost column whose values are unique and non-null on _both_ sides.** If no column qualifies, none is proposed and [[row alignment]] falls back to sequence alignment, which is the honest answer rather than a key that would mis-pair.

This is affordable, which is why it is the rule. `n_unique` and `null_count` across all twenty-five columns on both sides of a 500,000-row pair is **50 ms** — one vectorised pass per side, no loop, invisible next to the seconds the read already costs.

**It is a proposal, and it says so.** The UI names the column it picked and the fact that it picked it, because a key that appears from nowhere is indistinguishable to the user from one they set. Once the user changes it, their choice is theirs: the [[comparison profile]] persists per file pair, and detection never runs again over a profile a human has touched.

**Removing every [[key column]] is a supported choice, not an error.** The proposal exists to put the common case on the fast path, not to make keyed comparison compulsory: a user who clears the roles gets sequence alignment, which is what the majority of the corpus exercises and what ADR-0001 and ADR-0007 are largely about. Two files with no column that identifies a row are exactly the case a diff tool has to handle, and ADR-0010 already refuses to let Captain Grid decline a file it finds inconvenient. What the engine owes the user in that state is honesty rather than obstruction: it says that it is comparing by content, shows progress while it does, and stays cancellable — the explicit degradation ADR-0010 asks for, rather than a dialog demanding a key before anything can be seen.

**Only single columns are proposed.** A composite key is a combinatorial search and a judgement about meaning, so the user builds those. Detection exists to make the first screen useful, not to be clever.

## Staged edits: the profile is a form, not a live control

A [[key column]] change re-pairs every row, which at the budget size means seconds of work. Setting three key columns one click at a time would pay that three times and show the user two intermediate results they never asked for. **So changes to the comparison are collected and applied on the user's word, in one recomputation.**

**The line between what is staged and what is live is one this project has already drawn twice.** Anything that is part of the *comparison* — [[column role]]s, [[rule]]s, [[epsilon]], [[column remap]]s — is staged, because it can move a row. Anything that is a [[lens]] — sort, filter, freeze, show-unimportant, the differences-only default of ADR-0012 — applies immediately, because by definition it cannot, and per ADR-0011 it is a parameter to `window` rather than a recomputation. That is the same split ADR-0006 makes between rules and lenses, and the same one ADR-0009 uses to decide which controls sit on the header and which hide behind the `⋮`.

**This does not cost a sixth control per column.** ADR-0009's constraint is about *header* width — a hundred and twenty glyphs competing with twenty-four column names — and the apply affordance is not a header control. There is one of it, for the whole comparison, wherever comparison-level state already lives. What the header gains is not a control but a *state*: a column staged as a key looks different from a column that is one. That is the same principle ADR-0009 already applies to lenses — a change in force shows itself at rest, without hovering — extended to a change that is pending.

**It is uniform, with no fast path for small files.** A comparison that applies instantly below some row count and waits for a click above it behaves differently on two files the user cannot tell apart, which is the reasoning ADR-0012 uses to refuse a size threshold for the default view. The staging is cheap and predictable; a spurious click on a small file is a smaller cost than an unpredictable interface.

A recomputation already in flight when the user applies again is cancelled by request id, which ADR-0011's protocol carries for exactly this.

**Considered Options**: taking the first column as the key unconditionally (rejected — 50 ms buys certainty, and the failure mode without it is silent mis-pairing); choosing the key by column *name* — `id`, `key`, `_id` (rejected — it guesses intent from spelling, and a name heuristic that fires on the wrong column is harder for the user to predict than "leftmost one that works"); proposing composite keys by searching column combinations (rejected as combinatorial, and as a judgement the user is better placed to make); applying every profile change immediately (rejected — it is the behaviour that makes setting a second key column cost as much as the first one did); an explicit "live update" toggle the user can enable (deferred — worth revisiting if the apply click proves annoying in practice, but two modes is a worse first answer than one predictable one).

**Consequences**: the view can now be stale with respect to the controls, and that is the whole risk of this decision — if a user cannot tell that what they are looking at no longer reflects what they have set, the staging has made things worse rather than better. Pending state has to be unmistakable at rest, and the apply affordance has to be reachable from the keyboard as well as the mouse, since ADR-0009 already puts three of five column controls behind a menu. The proposed key needs its own resting representation too, distinguishable from a key the user chose, or the two become the same thing in the user's mind and a mis-proposal becomes their mistake instead of ours. The [[comparison profile]] is written on apply, not on edit, so an abandoned set of staged changes leaves nothing behind. And the corpus is unaffected: its snapshots state their sessions explicitly (ADR-0003), so nothing in the recorded answers depends on what Captain Grid would have proposed.

## Amendment: what "unique and non-null" turned out to mean

Implementing the proposal (ticket 04) showed that the check as written above
would let through exactly the column it exists to reject, so two clauses are
tightened here rather than quietly diverged from in the code.

**Uniqueness is counted on the join key, not on the cell text.** `n_unique` over
raw text says a column holding `007` and `7` has two distinct values. The join
does not: ADR-0006 makes those one value, `compare` joins on `values.key_token`,
and with the whitespace rule on `A` and `A ` collapse the same way. A column
that passes a raw count and then collapses at join time is the silent mis-pairing
this decision was written to prevent, so the proposal counts the same token the
join will use. Every normalisation only merges values, so the check is strictly
stricter than the one described above, never looser. It costs a little more per
column than a bare `n_unique` and stays inside the one vectorised pass per side
the 50 ms was measured on.

**A qualifying column must be non-blank, not merely non-null.** A cell holding
the empty string identifies a row no better than a missing cell, and the engine
already treats the two as one kind of thing (`values.BLANK`). `null_count`
becomes a count of blank cells.

**The proposal never removes a key.** "Detection never runs again over a profile
a human has touched" is implemented as `propose_key` returning such a profile
unchanged, and a profile is marked `proposed` only when this actually named a
key — so a profile never claims the engine picked something it did not.

## Amendment: leftmost was the tie-break, not the rule

Running the proposal over real exports (ticket 29) showed that "the leftmost
column that can be a key" answers a question next to the one that matters.
Unique and non-blank is a statement about **one** file. A key is a statement
about **two**.

**A candidate must share values with the other side, or it is not proposed at
all.** A per-file surrogate id, an export timestamp, a line number written down
the side after rows shifted — each is unique and filled on the left and unique
and filled on the right, and holds not one value in common with its opposite
number. The rule as written above accepted the leftmost of those, the join
matched nothing, and every row on both sides came back an orphan. That is the
silent mis-pairing this decision exists to prevent, arriving by the one route
the check was not looking down, so overlap — the share of the smaller file whose
key token appears on the other side — is now the first question asked of a
qualifier, and zero is a veto rather than a low score.

**The proposed key is the leftmost qualifier that both joins and looks like an
identifier**, where joining means at least half the smaller file pairs up and
looking like one means UUIDs or whole numbers. Where a file has no such column
the remaining qualifiers are ranked — strong overlap before weak, then the shape
ladder, then leftmost — and the best is proposed. So the old rule is still the
answer wherever nothing distinguishes two candidates, and the one behavioural
break is that a column which qualifies but does not join, or joins but is a date
or a float, can now lose to one further right.

**The shape ladder is UUID, integer, text, row counter, date, float.** A UUID is
minted to identify a row and nothing else; an integer is the other thing
identifiers are made of; free text is unremarkable but harmless. A date
identifies an export or an event rather than a row, and a float is fragile
because ADR-0006 compares numbers to fifteen significant digits, so two files
can round one key apart and stop pairing. A **row counter** — at least three
consecutive whole numbers in file order, the same on both sides — sits between
text and date. It is a perfect key today and a poor one tomorrow, because
inserting a row into a renumbering counter shifts everything below it and the
comparison reports a file that changed everywhere; but a snapshot cannot tell a
renumbering counter from a gapless primary key, so it is stepped over rather
than refused. One ladder rather than a demotion above the shape: a tier of its
own would sort a gapless primary key below *any* other strongly overlapping
column, a money total included, and keying an export on its amounts is a worse
answer than keying it on numbers that might shift. Three numbers is the floor
because two in ascending order are a coin toss, and a short extract should not
lose its key to whatever text sits beside it merely because its ids happen to be
adjacent.

**Shape is evidence in the data, not a heuristic about names.** Picking a key
because its header says `id` stays rejected for the reason given above — it
guesses intent from spelling and fires on the wrong column in a way the user
cannot predict. Reading the *values* is a different thing, and it is consulted
only between candidates that have already qualified and already overlap, where
the alternative was an arbitrary choice.

**Near-keys are deferred.** A proposed key is still all-or-nothing unique.
Tolerating a handful of duplicates changes what a keyed join means for row
alignment — it is no longer one row against one row — and that is a decision
about the comparison rather than about the proposal.

**It stays affordable, which is still why it is the rule.** Measured on this
machine (2026-09-15) over a 900,000 x 50 frame: the qualifying `select` costs
17-27 ms for eight columns as it did, 76-83 ms with every shape answer added,
and the overlap count is a `semi` join over the two token columns at 6-10 ms for
one candidate and 30 ms for four gathered into one `collect_all`. Only
qualifiers are joined, so the number of joins is the number of columns that
could be a key rather than the width of the file. End to end through the reader
(2026-09-16) on a 904,288 x 54 `.xlsx` pair the whole proposal went from 0.88s
to 0.98s and named the same column; a pair where nothing qualifies did not move,
because there is nothing to count the overlap of.

**Taking the leftmost settled column rather than the best in the file is the
price of that.** A rank that was a total order over every column would have to
stage the whole width of every file before it could answer — measured at 2.9s
against 0.98s on that same pair — and what it would buy is preferring a UUID at
column forty to a unique integer id at column two, which is not a better key.
The stopping rule is a property of one column and the candidates are visited in
column order, so the answer does not depend on how the walk was batched; a test
holds it steady at four batch sizes.

## Amendment (2026-10-04): an apply is waited on under a ghost

An apply was waited on over the rows it was replacing, with the strip saying
they were the previous result. On a large pair a key change takes seconds to
tens of seconds, and for all of it the headers already show the new key over
rows paired by the old one: the same mismatch ADR-0032 settled for a sheet
read, where the old sheet's rows under a lit tab of another read as that
sheet's. **So an apply stands the ghost a first read has (ADR-0054) over both
[[pane]]s, their headers included**, with a card saying *Applying*, naming
both files and what is applied, the time since the press, and a Cancel; the
strip keeps its Cancel and *Esc cancels*. It fades in only after the ghost's
quiet delay, so a quick apply never flashes it, and goes when the new rows
land, when the apply fails (the rows in force come back, with the failure said
over them), or when it is cancelled. The host holds when the apply was pressed
and what it applies, so a view rebuilt mid-apply stands it again on the same
clock. An apply the settings ask for stands it too, saying it is recomputing.
