---
Status: superseded by ADR-0072
---

# The comparison's words have a help card in its bar

The filter has a `?` card for its grammar. The comparison had no help for its own words: *changed*, *added*, *removed* and their signs `≠ + −`, *not compared* (`⊘`), *key*, *unimportant*, *staged* and *Read as*. A first-time user saw these words and had no place to learn them. **A `?` at the right end of a comparison's bar opens a card, *Comparison words*, that gives each word with its sign and one STE sentence from its `CONTEXT.md` entry** (`words.ts`).

**How it acts.** As the filter's `?` does: the card opens while the pointer is on the `?`, and a click holds it open until the `?` is clicked again, a click falls outside it, or Esc. Esc also gives the focus back to the `?`. The card is drawn with the filter card's styles, and is kept inside the window, because it opens at the bar's right end.

**Why the right end.** The card is about the whole comparison, not one control, so it is not in a group of controls. The filter's `?` is beside the filter box, so the two `?`s are apart and each is near what it explains.

**Why a viewer has none (parity exception).** A viewer has none of these words: no counts, no key, no unimportant difference, nothing staged. A card of words that the tab does not use is noise. The viewer's UI spec holds that it has no *Comparison words* button.

**Consequences**: the `?` shows when the files are counted, as the counts do: before that, the bar has none of the words. It is in the bar's line, so `fitBar` counts its width as fixed. The bar's stages (ADR-0062) do not change it: it is an icon at every stage.
