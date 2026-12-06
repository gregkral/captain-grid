/**
 * The [[filter bar]]: the box a [[filter]] is typed into, in the tab's bar
 * (ADR-0092), and the one code that draws it whichever tab it is in
 * (CLAUDE.md's parity rule): a [[viewer]]'s, an [[output viewer]]'s and a
 * comparison's.
 *
 * It is the box and what is drawn in and about it: the `[` picklist, the `?`
 * card, the faint ×, the Enter key, the chevrons that step through the
 * [[filter match]]es (ADR-0113), what is wrong with the text under it, and
 * the tab's recent filters on ↑ and ↓. What it reads is run by the tab, which
 * holds the lens and the grid the run moves; what differs between the tabs is
 * given to it (`FilterBarTab`).
 * Built once rather than repainted with the bar, so what is being typed keeps
 * its caret and its focus.
 */

import type { FilterNode } from "../engine/viewer.ts";
import {
  CHECK_GLYPH,
  button,
  element,
  columnName,
  glyphIcon,
  lightLine,
  placeUnder,
  sidedMark,
  showIconCard,
  text,
  typeBadge,
} from "./dom.ts";
import {
  CLEAR_FILTER,
  closing,
  copyTip,
  countSayings,
  exampled,
  placeholderExample,
  placeholderForms,
  fittingForm,
  filterCount,
  filterCountName,
  filterFraction,
  filterSaid,
  fractionSayings,
  type FilterColumn,
  FILTER_HELP,
  FILTER_HELP_FOOT,
  FILTER_HELP_SHORT,
  FILTER_HELP_SHORT_FOOT,
  FILTERING_REST,
  FILTERING_SHORT,
  inserting,
  NO_ROW_MATCHES,
  narrowed,
  parseFilter,
  picklist,
  unbroken,
  unrun,
  written,
  type Picking,
} from "./filtering.ts";
import { NO_HISTORY, afterRun, stepped, typed } from "./history.ts";
import { columnLabel, foundSaid, spellingsOf } from "./finding.ts";
import { NO_MARKS, NOTHING_IN_FORCE } from "./grid.ts";
import { sharedByKey } from "./shared-names.ts";
import type { SidedStatus } from "./summary.ts";
import type { CardDisplay, HoverCard, HoverCards } from "./hover.ts";
import { escStopsWaits, hoverOn, keyboardFocus } from "./hover-dom.ts";
import type { FilterHistory } from "./history.ts";
import type { Direction } from "./messages.ts";
import { onMac } from "./keys.ts";
import type { Chevrons } from "./stops.ts";
import { stepCard, stepWord } from "./switches.ts";

/** What one tab's bar is told: what it offers, what it draws, and how the tab runs what it reads. */
export interface FilterBarTab {
  /**
   * Which words of `FILTER_PLACEHOLDER` the empty box says with the focus: a
   * comparison's (`both`) say that the filter acts on both files. At rest the
   * box says the viewer's words in each tab. An example in the file's first
   * number column follows the words where the box has room for it.
   */
  placeholderKey: "viewer" | "both";
  /**
   * Whether this is a comparison's bar, which is fuller than a viewer's. So
   * its count keeps no room with no filter on (`roomForCount`), as the room
   * would take the controls' words, and with a filter on its count is
   * one of the last things to leave when room runs out: at the `countout`
   * step, after *Go to column*'s label (`room.ts`). The status still speaks.
   */
  fullerBar: boolean;
  /**
   * Copy as Python, where it is drawn: a viewer's only. `copy` puts the code
   * on the clipboard, failing where it could not; `filtered` is whether a
   * filter is on screen to go with it.
   */
  copy?: { copy(): Promise<void>; filtered(): boolean };
  /** A line the `?` card says beyond the grammar, about this tab. */
  card?: string;
  /**
   * Whether the `?` card is the short one, a line to each heading: a
   * notebook's output is a few hundred pixels tall, and the whole grammar is
   * in the tab it opens.
   */
  short: boolean;
  /** When the `?` card and the copy card open (`hover.ts`): the tab's cards, which share one carry-over. */
  hover: HoverCards;
  /** The `?`'s glyph, drawn as the rest of the tab's bar draws its own. */
  help: SVGSVGElement;
  /** The funnel at the box's left, the filter's own glyph, drawn as the bar draws its own. */
  funnel: SVGSVGElement;
  /**
   * The bar's hover card, the one of the controls that drop their words
   * (`openIconCard`): `open` draws `heading` over `says` under `anchor`, and
   * returns whether it opened; `hide` closes it. The short count's card is
   * this card, so it reads as the other cards of the bar.
   */
  barCard: {
    open(anchor: HTMLElement, heading: string, says: readonly string[]): boolean;
    hide(): void;
  };
  /** The `?` card's line that names the key that puts the focus in the box, as this platform writes it. */
  keys: string;
  /** The line of the × card that names the key of *Clear Filter*, as this platform writes it. */
  clearKeys: string;
  /** Run `tree`, read from `text`; `null` is an emptied bar, every row again. */
  run(tree: FilterNode | null, text: string): void;
  /**
   * Make the next or the previous [[filter match]] the active cell (ADR-0113):
   * a chevron's press, and Enter or Shift+Enter in the box while its text is
   * the run text.
   */
  step(direction: Direction): void;
  /** Whether a run is in flight. */
  running(): boolean;
  /** Stop the run in flight. */
  abandon(): void;
  /** The text of the filter running, or else of the one on screen; nothing while there is neither. */
  ran(): string | undefined;
  /**
   * Light the column the `[` list's lit line names in the grid, or nothing
   * (`undefined`) when the list closes. Go to column lights through the same
   * function.
   */
  light(key: string | undefined): void;
}

/**
 * A filter's answer: the bar writes each form of it, drawn, short, named and
 * said, from these two numbers (`filtering.ts`), the same in both tabs.
 */
export interface FilterResult {
  /** The rows the filter shows. */
  shown: number;
  /** All the rows: the source's in a viewer, the aligned ones in a comparison (ADR-0062). */
  rows: number;
}

/** Codicon's close, for the × that empties the filter box. */
const CLEAR_GLYPH =
  "M8 8.707l3.646 3.647.708-.707L8.707 8l3.647-3.646-.707-.708L8 7.293 4.354 3.646l-.707.708L7.293 8l-3.646 3.646.707.708L8 8.707z";
/**
 * Codicon's chevrons, for the steps through the [[filter match]]es: VS Code's
 * find widget's glyphs, and not the difference arrows' shafted ↑ ↓ (ADR-0113).
 */
const CHEVRONS: Record<Direction, string> = {
  previous: "M8.024 5.928l-4.357 4.357-.62-.618L7.716 5h.618L13 9.667l-.619.618-4.357-4.357z",
  next: "M7.976 10.072l4.357-4.357.62.618L8.284 11h-.618L3 6.333l.619-.618 4.357 4.357z",
};
/**
 * The least text room, in pixels, in which the box with the focus wraps its
 * text onto lines: about a word of the box's type. A narrower box (a narrow
 * tab, with the chevrons) keeps its text on one line, cut at its edges and
 * scrolled to the caret, as at rest, so it does not wrap a letter a line.
 */
const WRAP_LEAST = 96;
/** Codicon's copy, and the check after it (`CHECK_GLYPH`), drawn in the button's own colour. */
const COPY_GLYPH =
  "M4 4l1-1h5.414L14 6.586V14l-1 1H5l-1-1V4zm9 3l-3-3H5v10h8V7zM3 1L2 2v10l1 1V2h6.414l-1-1H3z";

/**
 * Set up `card` as one of the bar's tooltip cards: closed, with the tooltip
 * role and `id`, in the page's body so that the grid does not cut it, and
 * named by `anchor`'s `aria-describedby` where it has one. Returns when the
 * card opens and closes (`hover.ts`).
 */
function tooltipCard(
  hover: HoverCards,
  card: HTMLElement,
  id: string,
  anchor: HTMLElement | undefined,
  display: CardDisplay,
): HoverCard {
  card.hidden = true;
  card.setAttribute("role", "tooltip");
  card.id = id;
  document.body.append(card);
  anchor?.setAttribute("aria-describedby", id);
  return hover.card(display);
}

export class FilterBar {
  /**
   * The box and the count after it, for the tab to put in its bar. The tab
   * keeps it in the bar through a repaint, so what is typed keeps its focus.
   */
  readonly element = element("div", "filterbar");
  /**
   * A field that can hold lines, which it gets only by wrapping, and only while
   * it has the focus (`#fit`): Enter runs the filter, and a line break put into
   * it is a space (`unbroken`).
   */
  readonly box = document.createElement("textarea");
  readonly #tab: FilterBarTab;
  /** The columns the picklist offers and the text is read against. */
  #columns: readonly FilterColumn[] = [];
  /**
   * The box and its × together, so the × sits inside the box's right edge.
   */
  readonly #field = element("div", "filterfield");
  /**
   * The box's text, drawn over the box while the box does not have the focus.
   * A field of lines puts no `…` where it cuts its text; this line does. A
   * screen reader does not read this line: it reads the box.
   */
  readonly #cutLine = element("div", "filtercutline");
  /**
   * The key inside the box's right edge, left of the ×, while it holds text that
   * Enter would run and has not (`unrun`), so typing that seems to do nothing
   * says what does. Said to a screen reader by a line that is never drawn, which
   * describes the box while the key is there.
   */
  readonly #enterSaid = text("span", "", "Press Enter to run the filter.");
  /**
   * The chevrons inside the box's right edge, left of the ×, while the run
   * filter lights cells (`paintSteps`, ADR-0113): ⌃ to the previous match and
   * ⌄ to the next. Each is a 24px target, as high as the box. Text that has not
   * run shows the Enter key in their place.
   */
  readonly #steps: Record<Direction, HTMLButtonElement>;
  /** What the chevrons show, as the tab last said (`paintSteps`). */
  #chevrons: Chevrons = { shown: false, previous: true, next: true };
  /** The chevron whose card is open, so a change of its state says it again. */
  #stepCardOpen: Direction | undefined;
  /** When each chevron's card opens and closes (`hover.ts`). */
  readonly #stepHovers: HoverCard[] = [];
  /**
   * How many rows the filter let through, or that it is running: the only live
   * region for a filter's result, said to a screen reader as it changes. In the page
   * in both tabs at all times, empty while there is nothing to say, because a
   * live region must be there before its text comes.
   */
  readonly #said = element("div", "filtercount");
  /**
   * The count as drawn, short from 10,000, which a screen reader skips while
   * `#spoken` says the result. Drawn at the bar's `full` step only, and still
   * said where a run's *Filtering…* is in it (`room.ts`).
   */
  readonly #shown = element("span", "filterwhole");
  /**
   * The count's short form, drawn in place of `#shown` from the bar's
   * `fraction` step on (`1,204/904K`), or a run's *Filtering…*. Never said:
   * the status says the whole count. Its hover card says the exact count.
   */
  readonly #fraction = element("span", "filterfraction");
  /** The exact whole count that the short form's card says (`filterCountName`); nothing while there is no count. */
  #countName: string | undefined;
  /** When the short count's card opens and closes (`hover.ts`). */
  readonly #countHover: HoverCard;
  /** The running text's end: said, and drawn only while the count has room (`.filterrest`). */
  readonly #rest = element("span", "filterrest");
  /** The result as a screen reader hears it, not drawn (`filterSaid`). */
  readonly #spoken = element("span", "filterspoken");
  /**
   * What is wrong with the text, or what it may have meant: under the box, over
   * the grid, so the row and the grid do not move while it shows, and gone while
   * empty. Said to a screen reader as it comes, and tied to the box as its
   * error and its description.
   */
  readonly #note = element("div", "filternote");
  /**
   * The help card: the whole grammar in groups, with one example on each row.
   * The bar draws it here and not in a `title`, because the webview draws a
   * `title` small and as one run of text. The ? beside the box opens it, and
   * the box does not. Thus a user who knows the grammar never sees it unasked.
   * When the pointer stops on the ?, the card opens after the [[hover card]]'s
   * wait. It stays open while the pointer stays. A click opens it at once and
   * holds it. A second click on the ?, a click anywhere else, a key in the box
   * or Esc closes a held card. The card does not open over the [ picklist.
   */
  readonly #help = element("div", "filterhelp");
  readonly #helpButton: HTMLButtonElement;
  /** When the help card opens and closes, and whether a click holds it (`hover.ts`). */
  readonly #helpCard: HoverCard;
  /**
   * Copy as Python: the file, and the filter on screen if there is one, as the
   * code the engine runs, `print(pl.scan_parquet(...).filter(...).collect())`,
   * onto the clipboard. In a viewer only, as a copy icon inside the box, by the
   * ?, with a hover card that says it copies Python. It shows only while the
   * box, the icon or the ? has the focus, as the ? does (the stylesheet). It
   * copies the filter that ran rather than whatever is being typed, and waits
   * while one runs.
   */
  readonly #copy: HTMLButtonElement | undefined;
  /** The copy button's hover card: what the icon does, drawn like the ?'s card. */
  readonly #copyCard = element("div", "filterhelp copytip");
  /** When the copy card opens and closes (`hover.ts`). */
  readonly #copyHover: HoverCard | undefined;
  /**
   * The whole filter, in a card under the box, while the box does not have the
   * focus and cuts the filter with `…`. It opens on hover only: the focus shows
   * all of the text in the box. Drawn like the copy card.
   */
  readonly #cutCard = element("div", "filterhelp copytip filtercut");
  /** When the cut filter's card opens and closes (`hover.ts`). */
  readonly #cutHover: HoverCard;
  /** The × button's hover card: its name and the key of *Clear Filter*, drawn like the copy card. */
  readonly #clearCard = element("div", "filterhelp copytip");
  /** When the × card opens and closes (`hover.ts`). */
  readonly #clearHover: HoverCard;
  /** Which Copy as Python is the latest, so an earlier one's answer does not say "Copied" over it. */
  #copied = 0;
  /**
   * The `[` picklist, open under the filter box while the caret is inside a
   * column's name: the columns holding what was typed after the `[`, each with
   * its [[column type]] as Go to column lists it. Tab or Enter inserts the
   * highlighted one; Esc closes it.
   */
  #pick:
    | {
        at: Picking;
        choices: FilterColumn[];
        index: number;
        panel: HTMLElement;
      }
    | undefined;
  /** This tab's recent filters, which ↑ and ↓ in the box step through. */
  #history: FilterHistory = NO_HISTORY;
  /** Whether a pointer is down: a blur it caused gives the bar's words back on its pointer-up. */
  #pressed = false;
  /**
   * Whether the bar stays as it is though the focus left it: blurred by a
   * press that is still down, until its pointer-up; or by a focus that left the
   * tab, until the focus is in the tab again.
   */
  #held = false;

  constructor(tab: FilterBarTab) {
    this.#tab = tab;
    const box = this.box;
    box.className = "filterbox";
    box.rows = 1;
    box.wrap = "off";
    // One text field, whose Enter runs it, and not a field of lines to a screen reader.
    box.setAttribute("aria-multiline", "false");
    box.placeholder = this.#placeholder(false);
    // Tab into the box puts the caret at the end, as a field of lines does not
    // by itself. Any other focus keeps the caret where it was: the user comes
    // back from another panel, or to the error the caret was put on.
    // The box drawn without the focus is painted with the bar (`#paintBox`),
    // so that it does not change while the bar holds (`#held`).
    box.addEventListener("focus", () => {
      this.#paintBox();
      if (keyboardFocus()) {
        this.#caretToEnd();
      }
    });
    box.spellcheck = false;
    box.setAttribute("aria-label", "Filter");

    // The × inside the box, left of the ?, that empties it: an emptied bar shows
    // every row again, as it does when the text is deleted by hand. Shown only
    // while there is text, by the stylesheet, which knows when the placeholder is.
    const clear = button("", "filterclear", () => this.clear());
    clear.append(glyphIcon(CLEAR_GLYPH));
    clear.setAttribute("aria-label", CLEAR_FILTER);
    // Not a stop on the way out of the box: Tab goes to the ?, and Esc leaves it.
    clear.tabIndex = -1;
    // Pressed without taking the focus, so the caret stays in the box to type anew.
    clear.addEventListener("mousedown", (event) => event.preventDefault());
    // The card says the key, as the copy icon's card says what it copies.
    this.#clearHover = tooltipCard(tab.hover, this.#clearCard, "cleartip", clear, {
      show: () => this.#openClearCard(clear),
      hide: () => (this.#clearCard.hidden = true),
    });
    hoverOn(clear, this.#clearHover);
    const enter = text("span", "filterenter", "Enter ↵");
    enter.setAttribute("aria-hidden", "true");
    this.#enterSaid.id = "filterenter";
    this.#enterSaid.hidden = true;
    this.#cutLine.setAttribute("aria-hidden", "true");
    tab.funnel.classList.add("filterfunnel");
    this.#steps = { previous: this.#chevron("previous"), next: this.#chevron("next") };
    const steps = element("div", "filtersteps");
    steps.append(this.#steps.previous, this.#steps.next);
    this.#field.append(tab.funnel, box, this.#cutLine, enter, steps, clear);
    // A press in the room the buttons leave at the box's right is a press after the text.
    this.#field.addEventListener("mousedown", (event) => {
      if (event.target === this.#field && event.clientX >= box.getBoundingClientRect().right) {
        event.preventDefault();
        box.focus();
        this.#caretToEnd();
      }
    });
    this.#said.setAttribute("role", "status");
    this.#said.classList.toggle("leaves", tab.fullerBar);
    this.#fraction.setAttribute("aria-hidden", "true");
    this.#said.append(this.#shown, this.#fraction, this.#rest, this.#spoken);
    // Only while the count draws its short form: the whole form says it all.
    this.#countHover = tab.hover.card({
      show: () =>
        this.#countName !== undefined &&
        this.#fraction.getClientRects().length > 0 &&
        tab.barCard.open(this.#fraction, this.#countName, []),
      hide: () => tab.barCard.hide(),
    });
    hoverOn(this.#said, this.#countHover);

    this.#note.id = "filternote";
    this.#note.setAttribute("aria-live", "assertive");
    this.#note.setAttribute("aria-atomic", "true");
    box.setAttribute("aria-errormessage", this.#note.id);

    this.#help.hidden = true;
    this.#help.setAttribute("role", "tooltip");
    this.#help.id = "filterhelp";
    this.#paintHelp();
    document.body.append(this.#help);
    this.#describe();
    this.#helpCard = tab.hover.card({
      show: () => this.#openHelp(),
      hide: () => this.#hideHelp(),
    });
    this.#helpButton = button("", "lensbutton filterhelpbutton", () => {
      this.#helpCard.click();
      this.#help.classList.toggle("held", this.#helpCard.held);
    });
    this.#helpButton.append(tab.help);
    // No `title`: the card says what a browser tooltip would, and the browser
    // tooltip would show beside the card.
    this.#helpButton.setAttribute("aria-label", "Filter syntax");
    this.#helpButton.setAttribute("aria-controls", this.#help.id);
    this.#helpButton.setAttribute("aria-expanded", "false");
    this.#helpButton.addEventListener("mouseenter", () => this.#helpCard.enter());
    this.#helpButton.addEventListener("mouseleave", () => this.#helpCard.leave());
    // A key typed closes the card. Esc closes it too, and keeps the focus (`#keyed`).
    box.addEventListener("keydown", (event) => event.key === "Escape" || this.closeHelp());

    this.#copyCard.hidden = true;
    if (tab.copy) {
      const copy = button("", "lensbutton filtercopy", () => void this.#copyAsPython());
      copy.append(glyphIcon(COPY_GLYPH));
      this.#copyHover = tooltipCard(tab.hover, this.#copyCard, "copytip", copy, {
        show: () => this.#openCopyCard(),
        hide: () => this.#hideCopyCard(),
      });
      hoverOn(copy, this.#copyHover);
      this.#copy = copy;
      this.#nameCopy();
    }
    // The ? inside the box at its right edge, as VS Code's find widget holds
    // its buttons: a viewer's copy icon to its left, and the × left of them,
    // so the ? does not move. Tab from the box goes to the copy icon, then to
    // the ?.
    this.#field.append(...(this.#copy ? [this.#copy] : []), this.#helpButton, this.#enterSaid);

    // The box, then the count, on one line of the bar, which never
    // wraps. The count is about the result, not the text, so it stands outside
    // the box. The note is drawn under the box, over the grid, out of the
    // line's flow (`.filternote`), and takes none of its room.
    this.element.append(this.#note, this.#field, this.#said);
    box.addEventListener("keydown", (event) => this.#keyed(event));
    box.addEventListener("input", () => {
      this.#unbreak();
      // What was wrong was wrong with the text as it was; it is being fixed.
      this.unsay();
      this.#history = typed(this.#history);
      this.#repaintPick();
      // A bar emptied is every row again, with no Enter: nothing is left to run.
      if (box.value.trim() === "" && tab.ran() !== undefined) {
        tab.run(null, "");
      }
    });
    // The caret moved without the text changing: into a column's name, or out of one.
    box.addEventListener("click", () => this.#repaintPick());
    box.addEventListener("keyup", (event) => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        this.#repaintPick();
      }
    });
    box.addEventListener("blur", () => this.#closePick());
    // Not on the ?, whose own click closes the help card, nor on the card, which
    // a held one is scrolled by.
    document.addEventListener("pointerdown", (event) => {
      const target = event.target as Element;
      if (
        this.#helpCard.held &&
        !this.#help.contains(target) &&
        !target.closest?.(".filterhelpbutton")
      ) {
        this.closeHelp();
      }
    });
    this.#cutHover = tooltipCard(tab.hover, this.#cutCard, "filtercut", undefined, {
      show: () => this.#openCutCard(),
      hide: () => (this.#cutCard.hidden = true),
    });
    // Not `hoverOn`: the focus closes this card, as the box then shows all of its text.
    box.addEventListener("mouseenter", () => this.#cutHover.enter());
    box.addEventListener("mouseleave", () => this.#cutHover.leave());
    box.addEventListener("focus", () => this.#cutHover.cancel());

    window.addEventListener("resize", () => {
      this.closeHelp();
      this.closeCards();
    });
    // The box is wide from the focus in it (`wide`). Tab out of it, or Esc,
    // gives the bar's words back at once; a press elsewhere, on its pointer-up,
    // after the click, so the click lands on the control the user pointed at,
    // and not on one that moved under the pointer. A focus that leaves the
    // tab changes nothing in the bar until the focus is in the tab again.
    this.element.addEventListener("focusin", () => this.#release());
    this.element.addEventListener("focusout", (event) => {
      const to = event.relatedTarget as Node | null;
      if (this.element.contains(to)) {
        return;
      }
      // A focus to no element, with no press: the bar holds until the focus
      // is in the tab again. VS Code takes the focus off the box before the
      // window's blur, so here the document can still have the focus.
      this.#held = this.#pressed || to === null;
      this.#paintWide();
      if (to === null) {
        // Not only a focus that leaves the tab goes to no element: a script's
        // `blur()` in the tab does too (the UI suite blurs the box so), and
        // no later event ends that hold. So the bar reads the focus again on
        // the next frame; in the UI suite, the window's blur comes before it.
        // This is the one read that is not from an event.
        requestAnimationFrame(releaseWhenBack);
      }
    });
    // The focus is in the tab again, but not in the bar, whose own focus-in
    // releases it: the bar repaints at once, or on the pointer-up of the press
    // that moved the focus.
    const releaseWhenBack = (): void => {
      if (
        this.#held &&
        !this.#pressed &&
        document.hasFocus() &&
        !this.element.contains(document.activeElement)
      ) {
        this.#release();
      }
    };
    document.addEventListener("focusin", releaseWhenBack);
    // Only when the tab gives the focus to an element out of the bar: before
    // the tab gives the focus back (`tab-focus.ts`), the focus is on no element.
    window.addEventListener("focus", () => {
      const at = document.activeElement;
      if (at !== null && at !== document.body) {
        releaseWhenBack();
      }
    });
    document.addEventListener("pointerdown", () => (this.#pressed = true), true);
    const up = (): void => {
      this.#pressed = false;
      if (this.#held) {
        // After the click, which the pointer-up comes before.
        setTimeout(() => this.#release());
      }
    };
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    // The box narrows or widens with the bar's step: the text wraps anew.
    new ResizeObserver(() => {
      this.#fit();
      this.fitPlaceholder();
    }).observe(this.#field);
    escStopsWaits(() => [
      this.#helpCard,
      this.#copyHover,
      this.#cutHover,
      this.#clearHover,
      this.#countHover,
      ...this.#stepHovers,
    ]);
  }

  /**
   * A chevron that steps `direction` through the [[filter match]]es, with the
   * difference arrows' card in the word *match* (`stepCard`). Pressed without
   * taking the focus, so the caret stays in the box; not a stop on the way out
   * of the box, as the × is not: F3 and Enter step from the keyboard.
   */
  #chevron(direction: Direction): HTMLButtonElement {
    const press = button("", `filterstep ${direction}`, () => this.#tab.step(direction));
    press.append(glyphIcon(CHEVRONS[direction]));
    press.setAttribute("aria-label", stepWord(direction, "match"));
    press.tabIndex = -1;
    press.addEventListener("mousedown", (event) => event.preventDefault());
    const card = this.#tab.hover.card({
      show: () => this.#openStepCard(direction),
      hide: () => {
        this.#stepCardOpen = undefined;
        this.#tab.barCard.hide();
      },
    });
    // A chevron that goes off under the pointer keeps its card, as an arrow does.
    hoverOn(press, card, () => press.matches(":hover"));
    this.#stepHovers.push(card);
    return press;
  }

  /** A chevron's card, under it: where a press goes, or that there is no match that way, and its keys. */
  #openStepCard(direction: Direction): boolean {
    const press = this.#steps[direction];
    const { heading, says } = stepCard(direction, !press.disabled, onMac(), "match");
    this.#stepCardOpen = direction;
    return this.#tab.barCard.open(press, heading, says);
  }

  /**
   * The chevrons as the tab says (`chevrons` in `stops.ts`): shown or not, and
   * each way on or off. An open chevron card says the new state. Nothing is
   * written where nothing changed: each paint of the grid paints them.
   */
  paintSteps(state: Chevrons): void {
    const was = this.#chevrons;
    if (was.shown === state.shown && was.previous === state.previous && was.next === state.next) {
      return;
    }
    this.#chevrons = state;
    this.#field.classList.toggle("steps", state.shown);
    this.#steps.previous.disabled = !state.previous;
    this.#steps.next.disabled = !state.next;
    if (this.#stepCardOpen) {
      this.#openStepCard(this.#stepCardOpen);
    }
    // The chevrons take room at the box's right: the text wraps anew.
    this.#fit();
  }

  /** The box with its funnel and the buttons inside its edge: the bar measures its width (`fitBar`). */
  get field(): HTMLElement {
    return this.#field;
  }

  /**
   * Whether the box asks the bar for its focus width (`room.ts`): while it, or
   * an icon inside it, has the focus, and while it holds text that is not run,
   * also without the focus, so the bar does not jump and lose what was typed.
   */
  get wide(): boolean {
    return this.element.classList.contains("wide");
  }

  /**
   * Whether the box, or an icon inside it, has the focus, by the same rule as
   * `wide`: a press that blurs it gives the focus up on its pointer-up, and a
   * focus that leaves the tab gives it up when the focus is in the tab again.
   * The ? and the copy icon show while it is true. Out of steps, the bar lets
   * groups go for it (`barOut`), and only for it.
   */
  get focused(): boolean {
    return this.element.classList.contains("focus");
  }

  /**
   * The box wide and focused or not (`wide`, `focused`), and the box drawn
   * with the focus or without it (`#paintBox`), as it is now; not while the
   * bar holds (`#held`).
   */
  #paintWide(): void {
    if (this.#held) {
      return;
    }
    const focused = this.element.contains(document.activeElement);
    this.element.classList.toggle("focus", focused);
    this.element.classList.toggle("wide", focused || unrun(this.box.value, this.#tab.ran() ?? ""));
    this.#paintBox();
  }

  /** The hold ends (`#held`): the bar is painted as it is now. */
  #release(): void {
    this.#held = false;
    this.#paintWide();
  }

  /**
   * The box drawn with the focus in it or without it, as it is now: its
   * placeholder, its lines (`#fit`) and its scroll. The stylesheet draws its
   * edge, its fill and its text by the box's `focus` class, not by `:focus`,
   * so that the box does not change while the bar holds (`#held`).
   */
  #paintBox(): void {
    const box = this.box;
    const focused = document.activeElement === box;
    if (focused === this.#boxDrawnFocused) {
      return;
    }
    box.classList.toggle("focus", focused);
    box.placeholder = this.#placeholder(focused);
    this.#fit();
    if (!focused) {
      // Back to the start of the text, as a one-line field goes, so the end is the part cut with `…`.
      box.scrollLeft = 0;
      box.scrollTop = 0;
      this.#cutLine.textContent = box.value;
    }
  }

  /** Whether the box is drawn with the focus in it (`#paintBox`), which it keeps while the bar holds. */
  get #boxDrawnFocused(): boolean {
    return this.box.classList.contains("focus");
  }

  /**
   * What the empty box says, with the focus or at rest: the longest form of
   * `FILTER_PLACEHOLDER` that fits whole in the box's text room.
   */
  #placeholder(focused: boolean): string {
    const forms = placeholderForms(
      focused ? this.#tab.placeholderKey : "viewer",
      placeholderExample(this.#columns),
    );
    const context = (this.#ruler ??= document.createElement("canvas").getContext("2d"));
    if (!context) {
      return forms[forms.length - 1]!;
    }
    context.font = getComputedStyle(this.box).font;
    return fittingForm(forms, this.box.clientWidth, (text) => context.measureText(text).width);
  }
  #ruler: CanvasRenderingContext2D | null | undefined;

  /** The columns the `[` picklist offers and the text is read against, and the `?` card's examples name. */
  offer(columns: readonly FilterColumn[]): void {
    this.#columns = columns;
    this.box.placeholder = this.#placeholder(this.#boxDrawnFocused);
    this.#paintHelp();
  }

  /**
   * The empty box's words picked again for the box's width now. The bar calls
   * this after it sets its step (`fitBar`): a step can give the box back the
   * width it had at the last frame, after the words were picked at another
   * width in the same task, and then the resize observer does not fire.
   */
  fitPlaceholder(): void {
    if (this.box.value === "") {
      this.box.placeholder = this.#placeholder(this.#boxDrawnFocused);
    }
  }

  /** The box, focused and its text selected, as *Focus Filter* asks (Ctrl+F). */
  focus(): void {
    this.box.focus();
    this.box.select();
  }

  /**
   * Put `text` in the box and run it, as Enter does: a link's filter
   * (ADR-0081). The box without the focus draws its text by its line
   * (`#cutLine`), so the line takes the text too.
   */
  run(text: string): void {
    this.box.value = text;
    this.#cutLine.textContent = text;
    this.#read();
  }

  /**
   * Add `conditions` to the filter in force with `and`, and run it: a link of
   * the [[column details]] (ADR-0109). The box shows the whole filter. What is
   * typed and not run is not in force, so it goes.
   */
  narrow(conditions: readonly FilterNode[]): void {
    this.run(narrowed(this.#tab.ran() ?? "", conditions, this.#columns));
  }

  /** Empty the box without running anything: a filter about other files is not about these. */
  empty(): void {
    this.put("");
  }

  /**
   * Put `text` in the box in place of what the box held, and do not run it.
   * It is the filter of a sheet that comes back. The tab runs it again
   * (ADR-0032).
   */
  put(text: string): void {
    this.#write(text, text.length);
    this.#cutLine.textContent = this.box.value;
    this.unsay();
  }

  /** Say under the bar what is wrong with its text, or what it may have meant. */
  say(said: string, kind: "wrong" | "hint"): void {
    // An error is said at once; a hint, about a run that went ahead, when the reader is free.
    this.#note.setAttribute("aria-live", kind === "wrong" ? "assertive" : "polite");
    this.#note.textContent = said;
    this.#note.classList.toggle("hint", kind === "hint");
    // shortcut: measured once, when said, so a later move of the box leaves the
    // note's room as it was; upgrade to a measure in `fitBar` if a note runs past the tab.
    this.#note.style.setProperty("--left", `${this.element.getBoundingClientRect().left}px`);
    if (kind === "wrong") {
      this.box.setAttribute("aria-invalid", "true");
    } else {
      this.box.removeAttribute("aria-invalid");
    }
    this.#paintUnrun();
  }

  /** Take back what was said under the bar, and the box's mark as invalid with it. */
  unsay(): void {
    this.#note.textContent = "";
    this.box.removeAttribute("aria-invalid");
    this.#paintUnrun();
  }

  /**
   * What depends on whether a run is in flight: the copy button, waiting while
   * one runs and named for what it copies, the Enter key, and the count, which
   * says the `result`, or that the filter is running, or nothing. Text that
   * stays the same is not written again, so a repaint is not heard: each window
   * of rows paints the count.
   */
  paint(result?: FilterResult): void {
    const running = this.#tab.running();
    if (this.#copy) {
      this.#copy.disabled = running;
    }
    this.#nameCopy();
    this.#paintUnrun();
    const counted = running ? undefined : result;
    const said = counted ? filterSaid(counted.shown, counted.rows) : "";
    this.#said.classList.toggle("none", counted?.shown === 0);
    this.#said.classList.toggle("running", running);
    rewrite(
      this.#shown,
      running ? FILTERING_SHORT : counted ? filterCount(counted.shown, counted.rows) : "",
    );
    rewrite(
      this.#fraction,
      running ? FILTERING_SHORT : counted ? filterFraction(counted.shown, counted.rows) : "",
    );
    const countName = counted ? filterCountName(counted.shown, counted.rows) : undefined;
    if (countName !== this.#countName) {
      // The card says the count it opened on: a new count, or a run, closes it.
      this.#countHover.cancel();
      this.#countName = countName;
    }
    rewrite(this.#rest, running ? FILTERING_REST : "");
    rewrite(this.#spoken, said);
    if (said === "") {
      this.#shown.removeAttribute("aria-hidden");
    } else {
      this.#shown.setAttribute("aria-hidden", "true");
    }
  }

  /**
   * Keep the count as wide as the widest it can say of a file of `rows`,
   * measured in the bar's own font, so the tools after it do not move as a
   * count comes or as a run says it is filtering, and a box out of room does
   * not rewrap its text: the whole form (`--count`) and the short form
   * (`--fraction`), so the bar measures, at each step, the room of the form
   * it draws there (`room.ts`). Each is measured in a span of its own, which
   * no step hides. Paint the count after.
   */
  roomForCount(rows: number): void {
    this.#said.style.removeProperty("--count");
    this.#said.style.removeProperty("--fraction");
    for (const part of [this.#shown, this.#fraction, this.#rest]) {
      part.textContent = "";
    }
    const probe = element("span", "");
    this.#said.append(probe);
    const widest = (sayings: string[]): string =>
      `${Math.ceil(
        Math.max(
          ...sayings.map((saying) => {
            probe.textContent = saying;
            return this.#said.scrollWidth;
          }),
        ),
      )}px`;
    // Both measured before either is set: each is a least width of the count.
    const [whole, fraction] = [widest(countSayings(rows)), widest(fractionSayings(rows))];
    probe.remove();
    this.#said.style.setProperty("--count", whole);
    this.#said.style.setProperty("--fraction", fraction);
  }

  get helpOpen(): boolean {
    return !this.#help.hidden;
  }

  /** Close the help card at once, held or not, and stop a wait for it. */
  closeHelp(): void {
    this.#helpCard.cancel();
    this.#hideHelp();
  }

  /** Whether the copy card, the cut filter's card or the × card is open, which Esc closes. */
  get cardOpen(): boolean {
    return !this.#copyCard.hidden || !this.#cutCard.hidden || !this.#clearCard.hidden;
  }

  /** Close the copy card, the cut filter's card and the × card at once, and stop a wait for each. */
  closeCards(): void {
    this.#countHover.cancel();
    this.#copyHover?.cancel();
    this.#hideCopyCard();
    this.#cutHover.cancel();
    this.#clearHover.cancel();
    for (const card of this.#stepHovers) {
      card.cancel();
    }
  }

  /** Whether Enter steps and does not run: the chevrons show, and the box holds the run text. */
  #steppable(): boolean {
    return (
      this.#chevrons.shown && !this.#tab.running() && !unrun(this.box.value, this.#tab.ran() ?? "")
    );
  }

  /** The copy card hidden. */
  #hideCopyCard(): void {
    this.#copyCard.hidden = true;
  }

  /**
   * Enter runs what is typed, or steps to the next [[filter match]] once it ran
   * (Shift+Enter to the previous, `#steppable`), Esc abandons a run and then leaves the box, and
   * ↑ and ↓ step through this tab's recent filters (`history.ts`): ↑ from the
   * box's first wrapped line, ↓ from its last. On the other lines, they move
   * the caret a line, as the field does.
   *
   * The first Esc stops a run in flight and keeps the rows on screen, or
   * closes the `?` card or the copy card; with nothing else to do, Esc gives
   * the keys back to the grid. While the `[`
   * picklist is open the keys are its: the arrows move through it, Tab or Enter
   * inserts, and Esc closes it and nothing more. A `]` straight after a
   * column's name brackets it (`closing`).
   */
  #keyed(event: KeyboardEvent): void {
    if (this.#pick && this.#pickKeyed(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const chord = event.ctrlKey || event.metaKey || event.altKey || event.isComposing;
    if (event.key === "]" && !chord && this.#bracketName()) {
      event.preventDefault();
      return;
    }
    const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
    const arrow = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : undefined;
    if (arrow !== undefined && plain && this.#onEdgeLine(arrow) && this.#recall(arrow)) {
      // Only a step taken: with nowhere to go, the arrow moves the caret as ever.
      event.preventDefault();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      // With the chevrons shown and the run text in the box, Enter steps to the
      // next match and Shift+Enter to the previous, as in VS Code's find widget.
      if (this.#steppable()) {
        return this.#tab.step(event.shiftKey ? "previous" : "next");
      }
      return this.#read();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (this.#tab.running()) {
        return this.#tab.abandon();
      }
      // A card open from the box's own icons closes first, as the tab's Esc
      // closes it, and the box keeps the focus: the icons show only while it has it.
      if (this.helpOpen) {
        return this.closeHelp();
      }
      if (this.cardOpen) {
        return this.closeCards();
      }
      // A focus that goes to no element: the bar holds for it (`#held`), but
      // not for Esc, which gives the words back at once.
      this.box.blur();
      this.#release();
    }
  }

  /**
   * Read the bar and run what it says (ADR-0040).
   *
   * A mistake in the text is said under the bar and the caret put where it is,
   * and nothing is asked.
   */
  #read(): void {
    const text = this.box.value;
    const parsed = parseFilter(text, this.#columns);
    if ("error" in parsed) {
      this.say(parsed.error, "wrong");
      this.box.setSelectionRange(parsed.at, parsed.at);
      return;
    }
    this.#history = afterRun(this.#history, text);
    // A hint does not stop the run: the phrase is searched for as typed.
    if (parsed.hint === undefined) {
      this.unsay();
    } else {
      this.say(parsed.hint, "hint");
    }
    this.#tab.run(parsed.tree, text);
  }

  /** The caret at the end of the box's text, and the end in view. */
  #caretToEnd(): void {
    this.box.setSelectionRange(this.box.value.length, this.box.value.length);
    this.box.scrollLeft = this.box.scrollWidth;
    this.box.scrollTop = this.box.scrollHeight;
  }

  /**
   * Drawn with the focus (`#paintBox`), the box wraps its text. It is as tall
   * as its text, up to the six lines that the stylesheet allows. The field around the box covers
   * the grid by the height of the lines after the first (`--grown`). The field
   * keeps its buttons on the first line (`--one`). Without the focus, or with
   * less text room than `WRAP_LEAST`, the box is one line and does not wrap.
   * The note, the [ picklist and the help card go under the bottom of the box.
   */
  #fit(): void {
    const box = this.box;
    const bar = this.element.style;
    const focused = this.#boxDrawnFocused;
    box.wrap = focused && box.clientWidth >= WRAP_LEAST ? "soft" : "off";
    box.style.height = "";
    if (focused) {
      // At one line for a moment, to measure: kept where it was scrolled to.
      const scrolled = box.scrollTop;
      const one = box.offsetHeight;
      box.style.height = `${box.scrollHeight}px`;
      box.scrollTop = scrolled;
      // On the bar, for the note under the box as well as the field (`.filternote`).
      bar.setProperty("--one", `${one}px`);
      bar.setProperty("--grown", `${box.offsetHeight - one}px`);
    } else {
      bar.removeProperty("--one");
      bar.removeProperty("--grown");
    }
    this.#placeUnder();
  }

  /** The [ picklist and the help card, where open, under the box's bottom as it is now. */
  #placeUnder(): void {
    const box = this.box.getBoundingClientRect();
    if (this.#pick) {
      this.#pick.panel.style.top = `${box.bottom + 2}px`;
      this.#pick.panel.style.left = `${box.left}px`;
    }
    if (!this.#help.hidden) {
      const top = box.bottom + 4;
      this.#help.style.top = `${top}px`;
      this.#help.style.left = `${box.left}px`;
      this.#help.style.maxHeight = `${Math.max(window.innerHeight - top - 4, 0)}px`;
    }
  }

  /**
   * Put `value` into the box, each run of line breaks in it as one space
   * (`unbroken`), and the caret after the same text as `caret` in `value`.
   * Each write of the box's text goes through here.
   */
  #write(value: string, caret: number): void {
    this.box.value = unbroken(value);
    const at = unbroken(value.slice(0, caret)).length;
    this.box.setSelectionRange(at, at);
  }

  /** Each run of line breaks that the browser put into the box (a paste, a drop) as one space. */
  #unbreak(): void {
    const { value, selectionEnd } = this.box;
    if (unbroken(value) !== value) {
      this.#write(value, selectionEnd);
    }
  }

  /** The ×'s press and the [[no-match card]]'s: *Clear Filter*, then the caret in the box, to type anew. */
  clear(): void {
    this.clearFilter();
    this.box.focus();
  }

  /**
   * *Clear Filter*, from the × and from its key (ADR-0093): stop a run, as Esc
   * in the box does, then empty the box, also text that was not run, and show
   * every row again. An empty box with no filter on is left as it is. The
   * focus does not move.
   */
  clearFilter(): void {
    if (this.#tab.running()) {
      this.#tab.abandon();
    }
    if (this.box.value === "" && this.#tab.ran() === undefined) {
      return;
    }
    this.#write("", 0);
    this.box.dispatchEvent(new Event("input"));
  }

  /** The × button's card, under the button: its name and the key. Returns whether it opened. */
  #openClearCard(anchor: HTMLElement): boolean {
    showIconCard(this.#clearCard, anchor, CLEAR_FILTER, [this.#tab.clearKeys]);
    return true;
  }

  /**
   * Whether the caret is on the box's first wrapped line (`step` -1, for ↑) or
   * on its last (`step` 1, for ↓). A field of lines does not say where it
   * wraps: a copy of its text, as wide as its lines and in its font, does.
   */
  #onEdgeLine(step: -1 | 1): boolean {
    const box = this.box;
    const caret = step < 0 ? box.selectionStart : box.selectionEnd;
    const copy = element("div", "filterlines");
    copy.style.width = `${box.clientWidth}px`;
    // From the caret on, in its own span, which starts on the caret's line. The
    // zero-width space gives it a line at the end of the text too.
    const after = text("span", "", `${box.value.slice(caret)}​`);
    copy.append(box.value.slice(0, caret), after);
    this.#field.append(copy);
    const all = copy.getBoundingClientRect();
    const line = after.getClientRects()[0];
    copy.remove();
    return step < 0
      ? line.top - all.top < line.height / 2
      : all.bottom - line.bottom < line.height / 2;
  }

  /** Put an older or a newer filter in the box, the caret at its end, and say whether there was one. */
  #recall(step: -1 | 1): boolean {
    const next = stepped(this.#history, this.box.value, step);
    if (!next) {
      return false;
    }
    this.#history = next.history;
    this.#write(next.text, next.text.length);
    this.unsay();
    this.#closePick();
    this.#caretToEnd();
    return true;
  }

  /**
   * Put the filter on screen on the clipboard as Python code, and say so on the
   * button. The engine writes the code, since it is the engine's expression
   * that is being said; the host puts it on the clipboard.
   */
  async #copyAsPython(): Promise<void> {
    const copy = this.#copy;
    if (!copy || !this.#tab.copy || this.#tab.running()) {
      return;
    }
    this.#copied += 1;
    const mine = this.#copied;
    try {
      await this.#tab.copy.copy();
    } catch {
      // The banner says what went wrong.
      return;
    }
    copy.replaceChildren(glyphIcon(CHECK_GLYPH));
    if (!this.#copyCard.hidden) {
      this.#copyCard.replaceChildren(text("div", "copytipsays", "Copied to the clipboard."));
    }
    setTimeout(() => {
      if (mine === this.#copied) {
        copy.replaceChildren(glyphIcon(COPY_GLYPH));
        if (!this.#copyCard.hidden) {
          this.#openCopyCard();
        }
      }
    }, 1500);
  }

  /** Name the copy button for what a press copies now: the filter, or the file alone (`copyTip`). */
  #nameCopy(): void {
    if (this.#copy && this.#tab.copy) {
      this.#copy.setAttribute("aria-label", copyTip(this.#tab.copy.filtered()).heading);
    }
  }

  /**
   * The copy button's card, under the button, saying what a press copies now.
   * Returns whether the card opened.
   */
  #openCopyCard(): boolean {
    if (!this.#copy || !this.#tab.copy) {
      return false;
    }
    const { heading, body } = copyTip(this.#tab.copy.filtered());
    showIconCard(this.#copyCard, this.#copy, heading, [body]);
    return true;
  }

  /**
   * The cut filter's card, under the box, with the whole filter: only while
   * the box is not drawn with the focus (`#paintBox`) and its line cuts the
   * text with `…`. Returns whether the card opened.
   */
  #openCutCard(): boolean {
    const line = this.#cutLine;
    if (this.#boxDrawnFocused || line.scrollWidth <= line.clientWidth) {
      return false;
    }
    this.#cutCard.replaceChildren(text("code", "filtercutcode", this.box.value));
    placeUnder(this.#cutCard, this.#field);
    return true;
  }

  /**
   * Whether the box says Enter runs it: while it holds text other than the
   * filter on screen or running, and not while it says that text is wrong.
   * And whether a filter is on, which the box at rest shows by its border and
   * its fill.
   */
  #paintUnrun(): void {
    const waiting =
      unrun(this.box.value, this.#tab.ran() ?? "") && !this.box.hasAttribute("aria-invalid");
    this.#field.classList.toggle("unrun", waiting);
    const on = Boolean(this.#tab.ran());
    this.#field.classList.toggle("on", on);
    this.#said.classList.toggle("noroom", !on && this.#tab.fullerBar);
    // A count to draw short: with none, the short form keeps the room the whole one does.
    this.#said.classList.toggle("counted", on);
    this.#paintWide();
    this.#describe();
    // The text changed, or the room the Enter key takes did: the box is fitted
    // to its text after both, since each wraps it anew.
    this.#fit();
  }

  /** What the box is described by: what is wrong with it, that Enter runs it, and the grammar. */
  #describe(): void {
    const by = [
      ...(this.#note.textContent === "" ? [] : [this.#note]),
      ...(this.#field.classList.contains("unrun") ? [this.#enterSaid] : []),
      this.#help,
    ];
    this.box.setAttribute("aria-describedby", by.map((each) => each.id).join(" "));
  }

  /** The help card's examples, in the offered columns where there are suitable ones (`exampled`). */
  #paintHelp(): void {
    const inColumns = (example: string): string => exampled(example, this.#columns);
    const short = this.#tab.short;
    this.#help.replaceChildren(
      ...(short
        ? FILTER_HELP_SHORT.flatMap(({ label, examples }) => [
            text("span", "filterhelplabel", label),
            text("code", "filterhelpcode", examples.map(inColumns).join("  ·  ")),
          ])
        : FILTER_HELP.flatMap(({ heading, rows }) => [
            text("div", "filterhelphead", heading),
            ...rows.flatMap(([example, meaning]) => [
              text("code", "filterhelpcode", inColumns(example)),
              text("span", "filterhelpsays", meaning),
            ]),
          ])),
      ...(this.#tab.card === undefined ? [] : [text("div", "filterhelpfoot", this.#tab.card)]),
      text("div", "filterhelpfoot", short ? FILTER_HELP_SHORT_FOOT : FILTER_HELP_FOOT),
      text("div", "filterhelpfoot", this.#tab.keys),
      text("div", "filterhelpfoot", this.#tab.clearKeys),
    );
  }

  /**
   * The help card open under the filter box, unless the [ picklist is there.
   * Returns whether the card opened.
   *
   * Held to the room below the box, and scrolled once a click holds it open: a
   * notebook's output is a page a few hundred pixels tall, and the card is
   * taller than what is left of it under the bar.
   */
  #openHelp(): boolean {
    if (this.#pick) {
      return false;
    }
    this.#help.hidden = false;
    this.#placeUnder();
    this.#helpButton.setAttribute("aria-expanded", "true");
    return true;
  }

  /** The help card hidden, and no longer held. */
  #hideHelp(): void {
    this.#help.classList.remove("held");
    this.#help.hidden = true;
    this.#helpButton.setAttribute("aria-expanded", "false");
  }

  /** The picklist's keys: whether the key was one, and so is not the box's. */
  #pickKeyed(event: KeyboardEvent): boolean {
    const pick = this.#pick;
    if (!pick) {
      return false;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const step = event.key === "ArrowDown" ? 1 : -1;
      pick.index = (pick.index + step + pick.choices.length) % pick.choices.length;
      this.#paintPick();
      return true;
    }
    if (event.key === "Tab" || event.key === "Enter") {
      this.#pickColumn(pick.choices[pick.index]);
      return true;
    }
    if (event.key === "Escape") {
      this.#closePick();
      return true;
    }
    return false;
  }

  /** Open, narrow or close the picklist for where the caret is now (`picklist`). */
  #repaintPick(): void {
    const caret = this.box.selectionStart ?? this.box.value.length;
    const listed = picklist(this.#columns, this.box.value, caret);
    if (!listed) {
      return this.#closePick();
    }
    const panel = this.#pick?.panel ?? element("div", "gotopanel filterpick");
    if (!this.#pick) {
      panel.setAttribute("role", "listbox");
      panel.setAttribute("aria-label", "Columns");
      panel.append(element("div", "gotolist"));
      document.body.append(panel);
    }
    this.#pick = { ...listed, index: 0, panel };
    this.#placeUnder();
    this.#paintPick();
  }

  /** The picklist's rows, the highlighted one marked and scrolled to. */
  #paintPick(): void {
    if (!this.#pick) {
      return;
    }
    const { choices, index, panel } = this.#pick;
    const list = panel.querySelector<HTMLElement>(".gotolist");
    // `compared` keeps every slot, in the layout's order, so a place here is the
    // place Go to column says.
    const places = new Map(this.#columns.map((column, place) => [column.key, place]));
    // The number of a shared name, as Go to column and the bar write it.
    const shared = sharedByKey(this.#columns);
    list?.replaceChildren(
      ...choices.map((column, at) => {
        const press = button("", "gotohit", () => this.#pickColumn(column));
        // A comparison's column says the right file's spelling and type too, where they differ.
        const spellings = spellingsOf(column.name, column.right_name);
        const place = places.get(column.key) ?? at;
        const number = shared.get(column.key);
        press.append(columnName(spellings, place, number), typeBadge(column.type, "gototype"));
        if (column.right_type) {
          press.append(typeBadge(column.right_type, "gototype"));
        }
        // A column only one file has is marked so, as Go to column marks it.
        const sided = onlySide(column);
        if (sided) {
          const status = element("span", "gotostatus");
          status.append(sidedMark(sided, false));
          press.append(status);
        }
        // Said as Go to column says it: the name and its number, then the type
        // or both types, then which file alone has it.
        const type = column.right_type
          ? { left: column.type, right: column.right_type }
          : column.type;
        const marks = { ...NO_MARKS, sided };
        press.setAttribute(
          "aria-label",
          foundSaid(columnLabel(spellings, place, number).said, {
            type,
            marks,
            inForce: NOTHING_IN_FORCE,
          }),
        );
        press.setAttribute("role", "option");
        // Chosen with the mouse without taking the focus, whose loss closes the list.
        press.addEventListener("mousedown", (event) => event.preventDefault());
        // The pointer moves the lit line, as the arrow keys do.
        press.addEventListener("pointermove", () => this.#lightPick(at));
        return press;
      }),
    );
    this.#lightPick(index);
    list?.children[index]?.scrollIntoView({ block: "nearest" });
  }

  /**
   * Light the picklist's line `at`, which Tab and Enter insert, and its column
   * in the grid (`FilterBarTab.light`).
   */
  #lightPick(at: number): void {
    if (!this.#pick) {
      return;
    }
    this.#pick.index = at;
    lightLine(Array.from(this.#pick.panel.querySelectorAll<HTMLElement>(".gotohit")), at);
    this.#tab.light(this.#pick.choices[at]?.key);
  }

  /** The chosen column written into the box where its name was being typed, a space after it. */
  #pickColumn(column: FilterColumn): void {
    if (!this.#pick) {
      return;
    }
    const caret = this.box.selectionStart ?? this.box.value.length;
    const next = inserting(this.box.value, caret, this.#pick.at, written(column, this.#columns));
    this.#closePick();
    this.#write(next.text, next.caret);
    this.unsay();
  }

  /**
   * Bracket the column's name the caret is straight after, as a `]` typed there
   * asks (`closing`), and say whether there was one.
   */
  #bracketName(): boolean {
    const { selectionStart: start, selectionEnd: end, value } = this.box;
    if (start === null || start !== end) {
      return false;
    }
    const next = closing(value, start, this.#columns);
    if (!next) {
      return false;
    }
    this.#write(next.text, next.caret);
    this.unsay();
    this.#history = typed(this.#history);
    return true;
  }

  #closePick(): void {
    if (!this.#pick) {
      return;
    }
    this.#pick.panel.remove();
    this.#pick = undefined;
    this.#tab.light(undefined);
  }
}

/**
 * The [[no-match card]], in the look of the identical-files card (`paintSame`),
 * the one code that draws it whichever tab it is in. It has no status role: the
 * bar's status says the result, once. The filter is hidden from a screen
 * reader, which would read aloud what the user typed, and is cut by lines in
 * the stylesheet. The box holds all of it.
 */
export function noMatchCard(
  filter: string,
  lines: readonly string[],
  clear: () => void,
): HTMLElement {
  const typed = text("code", "filtercutcode", filter);
  typed.setAttribute("aria-hidden", "true");
  const headline = element("div", "sameheadline nomatchheadline");
  headline.append(`${NO_ROW_MATCHES} `, typed);
  const card = element("div", "samecard nomatchcard");
  card.append(
    headline,
    ...lines.map((line) => text("div", "samecompared", line)),
    button(CLEAR_FILTER, "samebutton", clear),
  );
  return card;
}

/** Write `said` into `node` only where it differs, so a live region stays quiet. */
function rewrite(node: HTMLElement, said: string): void {
  if (node.textContent !== said) {
    node.textContent = said;
  }
}

/** The `+` or `−` a column only one file has, as its header marks it, and `null` for the rest. */
function onlySide(column: FilterColumn): SidedStatus | null {
  return column.only === undefined ? null : column.only === "right" ? "added" : "removed";
}
