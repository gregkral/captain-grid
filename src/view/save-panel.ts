/**
 * The [[save as]] panel, anchored to the icon at the bar's right end: one
 * class for the viewer, the [[output viewer]] and the comparison (parity).
 *
 * It offers the *What* choices the tab has (a comparison's), the formats
 * (`SAVE_FORMATS`), and lists what goes in with the engine's counts
 * (`goesIn`). *Save…* hands the choice to the host, which asks where and
 * says how it ended; the panel closes at once, and the tab stays usable.
 *
 * Escape, a click outside, *Cancel* and the × close it, and the focus goes
 * back to the icon. Each group is a set of native radio buttons, so Tab moves
 * between the groups and the arrow keys move inside one. A key pressed in the
 * panel goes no further, so the grid's own keys do not act under it.
 *
 * The panel stops at the tab's bottom, and *What goes in* stops at about six
 * lines: past them, the list scrolls inside, with a fade while more is below.
 * The other parts keep their size, so *Save…* is always in view.
 *
 * To add a format: an entry in `SAVE_FORMATS`. To add a *What* choice: a key
 * in the tab's `whats` (`main.ts`), its label in `choiceLabel` and its lines
 * in `goesIn`. A choice the format cannot hold is for the panel to strike
 * through (`#formats`), with a note that says why.
 */
import type { SaveAsked, SaveFormat, SaveWhat } from "../engine/questions.ts";
import { button, closeButton, element, text } from "./dom.ts";
import {
  EXCEL,
  EXCEL_FALLBACK,
  SAVE_FORMATS,
  SAVE_RUNNING,
  choiceLabel,
  excelHolds,
  excelRefusedSaid,
  goesIn,
  openingChoice,
  savedName,
  type SaveEnd,
  type SaveOffer,
  type Shown,
} from "./save-as.ts";
import { focusAgain } from "./hover-dom.ts";
import { counted } from "./viewer.ts";

/** What the tab gives its panel. */
export type SavePanelHost = {
  /** The *What* choices, in the order the panel lists them. One choice is not listed. */
  whats: readonly SaveWhat[];
  /** The grid as a save asks it: the lens, the runs opened and the columns drawn. */
  asked(): SaveAsked;
  /** What the grid shows that the panel names. */
  shown(): Shown;
  /** What a save would hold, by choice, counted by the engine. */
  contents(asked: SaveAsked): Promise<SaveOffer>;
  /** Save `what` as `format`. The host says how it ended. */
  save(asked: SaveAsked, what: SaveWhat, format: SaveFormat): Promise<SaveEnd>;
};

/** Each panel's own name for its radio groups. */
let made = 0;

export class SavePanel {
  readonly #host: SavePanelHost;
  readonly #name = `save${(made += 1)}`;
  #box: HTMLElement | undefined;
  #anchor: HTMLElement | undefined;
  #what: SaveWhat;
  #format: SaveFormat = SAVE_FORMATS[0].format;
  /** The save asked of the host and not ended yet: a second is refused while it runs. */
  #saving: Promise<SaveEnd> | undefined;
  /** What the engine counted for the panel open now, or why it could not. */
  #offer: SaveOffer | string | undefined;
  /** Whether the user chose a format or a *What* since the panel opened: then the remembered choice does not replace theirs. */
  #chosen = false;
  /** Fits the list again when its size changes: the tab or the panel resized. */
  readonly #resized = new ResizeObserver(() => this.#fit());

  constructor(host: SavePanelHost) {
    this.#host = host;
    this.#what = host.whats[0];
    document.addEventListener(
      "pointerdown",
      (event) => {
        const target = event.target as Node;
        if (this.#box && !this.#box.contains(target) && !this.#anchor?.contains(target)) {
          this.close(false);
        }
      },
      true,
    );
  }

  /** Whether the panel is open. */
  get open(): boolean {
    return this.#box !== undefined;
  }

  /** Open the panel under `anchor`, or close it where it is open. */
  toggle(anchor: HTMLElement): void {
    if (this.#box) {
      return this.close();
    }
    this.#anchor = anchor;
    const box = element("div", "savepanel");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Save as");
    box.addEventListener("keydown", (event) => this.#keyed(event));
    this.#box = box;
    this.#offer = undefined;
    this.#chosen = false;
    document.body.append(box);
    this.#draw();
    this.#place();
    anchor.setAttribute("aria-expanded", "true");
    box.querySelector<HTMLElement>("input:checked")?.focus({ preventScroll: true });
    const asked = this.#host.asked();
    this.#host.contents(asked).then(
      (offer) => this.#counted(box, offer),
      (failure: unknown) =>
        this.#counted(box, failure instanceof Error ? failure.message : String(failure)),
    );
  }

  /** Open the panel under `anchor`, and leave it open where it is. */
  show(anchor: HTMLElement): void {
    if (!this.#box) {
      this.toggle(anchor);
    }
  }

  /** Close the panel. With `focusBack`, the focus goes back to the icon. */
  close(focusBack = true): void {
    if (!this.#box) {
      return;
    }
    this.#resized.disconnect();
    this.#box.remove();
    this.#box = undefined;
    this.#anchor?.setAttribute("aria-expanded", "false");
    if (focusBack) {
      this.#anchor?.focus({ preventScroll: true });
    }
  }

  /** The engine's counts arrived for the panel `box`, if it is still the one open. */
  #counted(box: HTMLElement, offer: SaveOffer | string): void {
    if (this.#box !== box) {
      return;
    }
    this.#offer = offer;
    if (typeof offer === "object" && !this.#chosen) {
      const opening = openingChoice(offer.remembered, this.#host.whats, {
        format: this.#format,
        what: this.#what,
      });
      this.#format = opening.format;
      this.#what = opening.what;
    }
    this.#draw();
  }

  /** Draw the panel's parts from the choices, the counts and whether a save runs. */
  #draw(): void {
    const box = this.#box;
    if (!box) {
      return;
    }
    const shown = this.#host.shown();
    const offer = typeof this.#offer === "object" ? this.#offer : undefined;
    const head = element("div", "savehead");
    head.append(
      text("span", "savetitle", "Save as"),
      closeButton("saveclose", "Close Save as", () => this.close()),
    );
    const parts: HTMLElement[] = [head];
    if (this.#host.whats.length > 1) {
      parts.push(
        this.#group(
          "What",
          this.#host.whats.map((what) => ({
            value: what,
            label: choiceLabel(what, shown),
            count: offer?.choices[what] ? counted(offer.choices[what].rows, "row") : undefined,
          })),
          this.#what,
          (value) => {
            this.#what = value as SaveWhat;
            this.#chosen = true;
            this.#draw();
          },
        ),
      );
    }
    // Excel cannot hold the rows: it is struck through, and the choice falls to Parquet.
    const rows = offer?.choices[this.#what]?.rows;
    const excelOut = rows !== undefined && offer !== undefined && !excelHolds(rows, offer);
    if (excelOut && this.#format === EXCEL) {
      this.#format = EXCEL_FALLBACK;
    }
    const noteId = `${this.#name}-excel`;
    parts.push(
      this.#group(
        "Format",
        SAVE_FORMATS.map(({ format, label }) => ({
          value: format,
          label,
          off: excelOut && format === EXCEL ? noteId : undefined,
        })),
        this.#format,
        (value) => {
          this.#format = value as SaveFormat;
          this.#chosen = true;
          this.#draw();
        },
        "saveformats",
      ),
    );
    if (excelOut && offer && rows !== undefined) {
      const why = text("div", "savenote", excelRefusedSaid(rows, offer, this.#what));
      why.id = noteId;
      why.setAttribute("role", "status");
      parts.push(why);
    }
    parts.push(this.#contents(shown));
    const running = this.#saving !== undefined || offer?.running === true;
    if (running) {
      const note = text("div", "savenote", SAVE_RUNNING);
      note.setAttribute("role", "status");
      parts.push(note);
    }
    parts.push(this.#foot(offer, running));
    // Drawn again under the user, the panel keeps the focus on the same part.
    const was = box.contains(document.activeElement) ? document.activeElement : null;
    const focused = (was as HTMLElement | null)?.dataset.part;
    box.replaceChildren(...parts);
    this.#resized.disconnect();
    const list = box.querySelector(".savelines");
    if (list) {
      this.#resized.observe(list);
    }
    this.#fit();
    if (focused !== undefined) {
      focusAgain(box.querySelector<HTMLElement>(`[data-part="${focused}"]`), was);
      // A list that fits now is no Tab stop: the focus goes to the checked choice, in the panel.
      if (!box.contains(document.activeElement)) {
        focusAgain(box.querySelector<HTMLElement>("input:checked"), was);
      }
    }
  }

  /** A group of radio buttons named `label`, with `chosen` checked. */
  #group(
    label: string,
    options: readonly { value: string; label: string; count?: string; off?: string }[],
    chosen: string,
    choose: (value: string) => void,
    className = "savechoices",
  ): HTMLElement {
    const section = element("div", "savesection");
    const heading = text("div", "savelabel", label);
    heading.id = `${this.#name}-${label.toLowerCase()}`;
    const group = element("div", className);
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-labelledby", heading.id);
    for (const option of options) {
      const line = element("label", "saveoption");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = `${this.#name}-${label}`;
      radio.value = option.value;
      radio.checked = option.value === chosen;
      if (option.off !== undefined) {
        // Struck through and not to choose; the note it names says why.
        radio.disabled = true;
        radio.setAttribute("aria-describedby", option.off);
        line.classList.add("off");
      }
      radio.dataset.part = `${label}:${option.value}`;
      radio.addEventListener("change", () => choose(option.value));
      line.classList.toggle("on", radio.checked);
      line.append(radio, text("span", "saveoptionlabel", option.label));
      if (option.count !== undefined) {
        line.append(text("span", "savecount", option.count));
      }
      group.append(line);
    }
    section.append(heading, group);
    return section;
  }

  /** *What goes in*: the engine's counts as lines, or that they are being counted, or why not. */
  #contents(shown: Shown): HTMLElement {
    const section = element("div", "savesection savegoes");
    const heading = text("div", "savelabel", "What goes in");
    heading.id = `${this.#name}-goes`;
    section.append(heading);
    const list = element("ul", "savelines");
    list.setAttribute("aria-live", "polite");
    list.setAttribute("aria-labelledby", heading.id);
    list.dataset.part = "lines";
    list.addEventListener("scroll", () => this.#fit());
    if (this.#offer === undefined) {
      list.append(text("li", "saveline counting", "Counting…"));
    } else if (typeof this.#offer === "string") {
      list.append(text("li", "saveline wrong", this.#offer));
    } else {
      for (const line of goesIn(shown, this.#offer, this.#what)) {
        const item = element("li", `saveline ${line.kept ? "kept" : "out"}`);
        const mark = text("span", "savemark", line.kept ? "✓" : "−");
        mark.setAttribute("aria-hidden", "true");
        const says = text("span", "savesays", line.text);
        if (line.aside) {
          says.append(" ", text("span", "saveaside", line.aside));
        }
        item.append(mark, says);
        list.append(item);
      }
    }
    const fade = element("div", "savefade");
    fade.hidden = true;
    section.append(list, fade);
    return section;
  }

  /**
   * While the list is cut, it is a Tab stop, so the keys scroll it, and its
   * fade shows while more is below. A list that fits is no Tab stop.
   */
  #fit(): void {
    const list = this.#box?.querySelector<HTMLElement>(".savelines");
    const fade = this.#box?.querySelector<HTMLElement>(".savefade");
    if (!list || !fade) {
      return;
    }
    const cut = list.scrollHeight > list.clientHeight;
    if (cut) {
      list.tabIndex = 0;
    } else {
      list.removeAttribute("tabindex");
    }
    // A pixel short of the end is the end: the scroll can stop at a fraction.
    fade.hidden = !cut || list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
  }

  /** The foot: the name and folder suggested, *Cancel* and *Save…*. */
  #foot(offer: SaveOffer | undefined, running: boolean): HTMLElement {
    const foot = element("div", "savefoot");
    const stem = offer?.stems[this.#what];
    const name = text(
      "span",
      "savename",
      stem && offer ? `${savedName(stem, this.#format)} · in ${offer.folder}` : "",
    );
    const cancel = button("Cancel", "savebutton", () => this.close());
    cancel.dataset.part = "cancel";
    const save = button("Save…", "savebutton primary", () => this.#save());
    save.dataset.part = "save";
    save.disabled = running || offer === undefined || !offer.choices[this.#what];
    foot.append(name, cancel, save);
    return foot;
  }

  /** Hand the choice to the host and close; the host asks where and says how it ended. */
  #save(): void {
    if (this.#saving) {
      return;
    }
    const saving = this.#host.save(this.#host.asked(), this.#what, this.#format);
    this.#saving = saving;
    const ended = () => {
      if (this.#saving === saving) {
        this.#saving = undefined;
        this.#draw();
      }
    };
    // The host says a failure in its own notice.
    saving.then(ended, ended);
    this.close();
  }

  /** Escape closes; Tab stays in the panel; no key goes on to the grid. */
  #keyed(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      return this.close();
    }
    if (event.key !== "Tab" || !this.#box) {
      return;
    }
    const stops = Array.from(
      this.#box.querySelectorAll<HTMLElement>(
        "input:checked, .savelines[tabindex], button:not(:disabled)",
      ),
    );
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const to = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
    event.preventDefault();
    stops[to]?.focus({ preventScroll: true });
  }

  /** Under the icon, its right edge at the icon's, kept on the tab, its bottom too. */
  #place(): void {
    if (!this.#box || !this.#anchor) {
      return;
    }
    const at = this.#anchor.getBoundingClientRect();
    const top = at.bottom + 4;
    this.#box.style.top = `${top}px`;
    // In units of the tab's height, so a tab made shorter shortens the panel too.
    this.#box.style.maxHeight = `calc(100vh - ${top + 4}px)`;
    const width = this.#box.getBoundingClientRect().width;
    this.#box.style.left = `${Math.max(4, Math.min(at.right - width, window.innerWidth - width - 4))}px`;
  }
}
