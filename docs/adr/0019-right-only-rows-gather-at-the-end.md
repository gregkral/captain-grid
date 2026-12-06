# A row that exists only on the right is placed at the end

ADR-0007 makes the left file's row order the spine of the display, which leaves one thing undecided: where a right-only row goes, since the left file has no position for it. The row alignment work carried two candidates and no ruling — `anchored`, which places the row after whichever row preceded it on the right, and `end`, which gathers every right-only row at the bottom. The engine defaulted to `end`, the prototype to `auto`: anchor when the two files agree on ordering for 80% or more of matched rows, park at the bottom otherwise. **It is `end`.**

**`auto` puts a hidden threshold between two files the user cannot tell apart.** A pair at 81% agreement and a pair at 79% would lay out differently with nothing on screen to explain it. ADR-0012 rejected a row-count threshold for the default view on that argument and ADR-0013 rejected a fast path for small files on it; this is the same shape a third time, and the reasoning does not get weaker by repetition.

**`end` also cannot imply an ordering the file does not have**, which is ADR-0007's actual point. Anchoring a right-only row next to a left row asserts a position for it that the spine never gave it, and does so most confidently in exactly the case — both sides reordered — where it is least likely to be right.

**Considered Options**: `anchored` unconditionally (rejected — it reads well when the two files are in near-identical order and invents a position when they are not, and the second case is the one where the user is relying on the tool); `auto` (rejected as above, and it was the prototype's default, so this ADR is a reversal rather than a confirmation).

**Consequences**: a comparison where the right file has many added rows shows them as a block at the bottom rather than distributed through the table, which is the honest rendering and the less pretty one. `orphanPlacement` remains as a setting for a user who wants `anchored`; what changes is that there is a decided default and a reason for it.
