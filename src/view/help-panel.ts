/**
 * The help panel, which the *Help* `?` in the editor title bar opens and closes
 * (ADR-0072). It docks at the tab's right edge, the full height of the tab
 * (ADR-0102, help docks at the tab's right edge): the body gives it its width as
 * padding, so the bar, the panes and the foot get narrower, and nothing is under
 * it. Its header stays and its body scrolls under it. Each entry is a term line
 * over its sentence (`help.ts`), so a sentence has the panel's full width. A row
 * status's term has its sign, drawn as strokes (ADR-0099);
 * each other mark's term has a sample of it, drawn in the grid's own colours and
 * signs. The [[column pointer]]'s sample is a piece of the [[pane divider]] with
 * its two lanes' arrows.
 *
 * The user works in the grid while it is open: opening it does not take the
 * focus, and a click in the grid does not close it. Esc closes it only when the
 * focus is in the panel, and then gives the focus to the grid. In a tab too
 * narrow for a dock (`helpDock`), it floats from the tab's top-right corner as
 * ADR-0072 drew it, and there a click outside closes it, because it covers the
 * grid. It does not open on hover: only the title bar's button, the palette's
 * *Captain Grid: Help* and its × open and close it.
 *
 * A docked panel's left edge drags its width, and the host remembers the width
 * where the user lets go, beside the pane divider's split, and tells it to each
 * tab that opens (`wanted`). Whether the panel is open is not remembered.
 *
 * The one class draws the panel of a viewer and of a comparison, so the two
 * cannot drift apart (parity); only the sections they are given differ.
 * Built on the first open, because a tab that never asks for help needs none of it.
 */

import { closeButton, element, outline, text } from "./dom.ts";
import { HELP_TITLE, type HelpEntry, type HelpSection, type Sample } from "./help.ts";
import { POINTER_ARROWS } from "./grid.ts";
import { signPaths } from "./switches.ts";

/** The glyphs a sample draws that the grid draws too: the key's, and *Read as*'s. */
export interface HelpGlyphs {
  key: () => SVGSVGElement;
  readAs: () => SVGSVGElement;
}

/** The panel's width at the start, before the user wants another. */
export const HELP_WIDTH = 360;

/**
 * Where the help panel goes in a tab `tab` pixels wide, when the user wants it
 * `wanted` pixels wide: docked at the right edge at the width it returns, or
 * floating over the grid (ADR-0102). The one place these numbers are:
 *
 * - 360px (`HELP_WIDTH`) at the start.
 * - The wanted width is held to 280px at least, so that a sentence still reads
 *   in a few lines, and to 560px at most, the floating panel's width
 *   (ADR-0072), so that the panel cannot take the tab.
 * - A docked panel takes at most two fifths of the tab.
 * - Below a tab 760px wide it floats. The pane divider keeps each pane at least
 *   one column (148px) and its row numbers (about 50px) wide, so two panes, the
 *   28px divider and the difference map need about 450px. Three fifths of 760px
 *   is 456px, so a dock leaves both panes open; and at 760px two fifths is
 *   304px, so a docked panel is never under 280px. The spec's "about 600px"
 *   would leave the panes 360px, which shuts one.
 */
export function helpDock(tab: number, wanted = HELP_WIDTH): number | "floating" {
  if (tab < 760) {
    return "floating";
  }
  const held = Number.isFinite(wanted) ? Math.min(Math.max(wanted, 280), 560) : HELP_WIDTH;
  return Math.min(held, Math.floor((tab * 2) / 5));
}

/**
 * How the panel's left edge is dragged and what is done with the width
 * (ADR-0102). `follow` is the tab's sideways drag, the pane divider's
 * (`follow` in `main.ts`): `moved` with the pointer's x on each frame, `done`
 * on release with whether it moved. `kept` sends the width the user let go
 * at to the host, which remembers it.
 */
export interface HelpEdge {
  follow: (
    held: HTMLElement,
    event: PointerEvent,
    moved: (x: number) => void,
    done: (dragged: boolean) => void,
  ) => void;
  kept: (width: number) => void;
}

export class HelpPanel {
  readonly #sections: () => HelpSection[];
  readonly #glyphs: HelpGlyphs;
  /** Gives the focus to the grid: the one that had it before the panel, where that is a grid. */
  readonly #toGrid: (from: Element | null) => void;
  readonly #edge: HelpEdge;
  #panel: HTMLElement | undefined;
  /** What had the focus before the panel took it. */
  #from: Element | null = null;
  /** The width the user wants the panel, which `helpDock` holds to the tab. */
  #wanted = HELP_WIDTH;
  /** Where the panel is now: docked at a width, floating, or nowhere while it is shut. */
  #placed: number | "floating" | undefined;

  constructor(
    sections: () => HelpSection[],
    glyphs: HelpGlyphs,
    toGrid: (from: Element | null) => void,
    edge: HelpEdge,
  ) {
    this.#sections = sections;
    this.#glyphs = glyphs;
    this.#toGrid = toGrid;
    this.#edge = edge;
  }

  /**
   * The width the host remembers the user last left the panel at, told when
   * the tab opens. An open panel takes it at once.
   */
  set wanted(width: number) {
    this.#wanted = width;
    if (this.open) {
      this.#place();
    }
  }

  get open(): boolean {
    return this.#panel !== undefined && !this.#panel.hidden;
  }

  /** Whether the focus is in the panel, where Esc is the panel's. */
  get focused(): boolean {
    return this.open && this.#panel!.contains(document.activeElement);
  }

  /**
   * The title bar's button and the palette: open the panel, or close it when it
   * is open. Opening does not move the focus, so the next key is the grid's.
   */
  toggle(): void {
    if (this.open) {
      return this.close();
    }
    const panel = (this.#panel ??= this.#build());
    panel.hidden = false;
    this.#place();
  }

  /** Shut the panel. Where the focus was in it, the grid gets the focus. */
  close(): void {
    const panel = this.#panel;
    if (!panel || panel.hidden) {
      return;
    }
    const held = panel.contains(document.activeElement);
    panel.hidden = true;
    this.#place();
    if (held) {
      this.#toGrid(this.#from);
    }
  }

  /**
   * Dock the panel or float it, as `helpDock` says for the tab's width now. A
   * dock is the body's padding, so the tab's content gets narrower. A change
   * tells the tab's parts as a resized window does, because their room changed.
   */
  #place(): void {
    const panel = this.#panel!;
    const placed = panel.hidden ? undefined : helpDock(window.innerWidth, this.#wanted);
    if (placed === this.#placed) {
      return;
    }
    this.#placed = placed;
    const docked = typeof placed === "number";
    panel.classList.toggle("docked", docked);
    document.body.classList.toggle("helpdocked", docked);
    document.body.style.setProperty("--help-width", docked ? `${placed}px` : null);
    window.dispatchEvent(new Event("resize"));
  }

  /**
   * The docked panel's left edge, a drag handle as the pane divider is. A drag
   * changes the width live, as `helpDock` holds it to the tab, and the release
   * sends the width the user sees to the host. A double-click returns the panel
   * to 360px, as a double-click on the pane divider returns an even split.
   */
  #edgeOf(): HTMLElement {
    const edge = element("div", "helpedge");
    edge.dataset.testid = "help-edge";
    edge.addEventListener("pointerdown", (event) =>
      this.#edge.follow(
        edge,
        event,
        (x) => {
          const placed = helpDock(window.innerWidth, window.innerWidth - x);
          if (typeof placed === "number") {
            this.#wanted = placed;
            this.#place();
          }
        },
        (dragged) => {
          if (dragged) {
            this.#edge.kept(this.#wanted);
          }
        },
      ),
    );
    edge.addEventListener("dblclick", () => {
      this.wanted = HELP_WIDTH;
      this.#edge.kept(HELP_WIDTH);
    });
    return edge;
  }

  #build(): HTMLElement {
    const panel = element("div", "helppanel");
    panel.id = "helppanel";
    panel.hidden = true;
    panel.tabIndex = -1;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", HELP_TITLE);

    const shut = closeButton("helpclose", "Close help", () => this.close());

    const head = element("div", "helphead");
    head.append(text("div", "helptitle", HELP_TITLE), shut);
    const body = element("div", "helpbody");
    for (const { heading, entries } of this.#sections()) {
      const list = element("dl", "helplist");
      list.append(...entries.flatMap((entry) => this.#entry(entry)));
      body.append(text("h2", "helpheading", heading), list);
    }
    panel.append(this.#edgeOf(), head, body);
    document.body.append(panel);

    panel.addEventListener("focusin", (event) => {
      if (!panel.contains(event.relatedTarget as Node | null)) {
        this.#from = event.relatedTarget as Element | null;
      }
    });
    // Only a floating panel covers the grid, so only it closes on a click outside.
    document.addEventListener("pointerdown", (event) => {
      if (this.#placed === "floating" && !panel.contains(event.target as Node)) {
        this.close();
      }
    });
    window.addEventListener("resize", () => {
      if (this.open) {
        this.#place();
      }
    });
    return panel;
  }

  /**
   * One entry: its term line, with the row's sign or the mark's sample where it
   * has one, over its sentence, and under that what the grid shows.
   */
  #entry({ term, sign, mark, sample, says, shows }: HelpEntry): HTMLElement[] {
    const line = element("dt", "helpterm");
    if (sign) {
      line.append(outline(signPaths(sign), "baricon helprowsign"));
    } else if (sample) {
      line.append(this.#sample(sample, mark));
    }
    line.append(text("span", "helpword", term));
    const said = [line, text("dd", "helpsays", says)];
    return shows === undefined ? said : [...said, text("dd", "helpsays", shows)];
  }

  /**
   * A mark as the grid draws it: its underline, edge and wash, sign or glyph,
   * on a sample value; or a piece of the divider with the pointers' arrows.
   */
  #sample(sample: Sample, mark: string | undefined): HTMLElement {
    const drawn = element("span", `helpsample ${sample}`);
    drawn.setAttribute("aria-hidden", "true");
    if (mark) {
      drawn.append(text("span", "helpsign", mark));
    }
    if (sample === "key") {
      drawn.append(this.#glyphs.key(), text("span", "", "id"));
    } else if (sample === "readAs") {
      drawn.append(this.#glyphs.readAs());
    } else if (sample === "staged") {
      drawn.append(text("span", "", "price"));
    } else if (sample === "unimportant") {
      drawn.append(text("span", "", "12"));
    } else if (sample === "pointer") {
      const piece = element("span", "helpdivider");
      piece.append(text("span", "", POINTER_ARROWS.left), text("span", "", POINTER_ARROWS.right));
      drawn.append(piece);
    }
    return drawn;
  }
}
