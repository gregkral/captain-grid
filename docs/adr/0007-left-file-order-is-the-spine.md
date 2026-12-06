# The left file's row order is the spine, even under a key

Output rows follow the left file's own order on disk, with the right file's orphans slotted in around them. A diff tool often does not do this: with a key column set, it sorts both sides by key value. We choose the left file's order because a diff that silently reorders the user's file underneath them is harder to read than one that does not, and the user came to Captain Grid to see what changed in *their* file, not to be handed a sorted copy of it.

**It is a default, not a law.** `orderSpine` takes `left` (the default) or `key` (key order), because a user who thinks in key order — reconciling two exports of the same table against a reference — is not wrong, and there is no reason to make them read the file our way. The setting only exists once a key is set; without one there is no key order to follow.

**The claim that only the order changes is verified, not asserted.** `engine/tests/test_keyed_alignment.py` compares every keyed snapshot again with the key as its order spine, and asserts that it gives the same rows in another order. If a row got another status or other changed columns under the key order, a real difference would hide behind a change of order, and the suite would fail.

Key order has two details worth writing down. It sorts by key **value**, not by the key's text, so a numeric key runs 7 before 1000 where string comparison runs 1000 first. And a **blank key sorts first**, where our user-facing sort puts blanks last — the two orders are for different purposes.

**Consequences**: this is what makes [[orphan row]] placement a real question. Under key sorting an orphan has one obvious home — wherever its key sorts — but a left-order spine has nowhere the right file's orphans belong, which is why the engine carries an `orphanPlacement` rule at all. Under `orderSpine: "key"` that rule is unused: nothing is placed, everything sorts.
