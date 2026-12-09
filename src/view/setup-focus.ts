/**
 * Where the focus goes on the [[setup tab]]'s card (ADR-0080).
 *
 * The focus goes to the card's first button only when the host asks: the
 * user opened or showed the tab. A tab that opened by itself does not take
 * the focus. The card can change its buttons, as at Ready. Then a button
 * that had the focus gives it to the new first button, so the focus does
 * not fall to the page.
 */

/** The card's buttons, as `SetupFocus` sees them. */
export interface SetupFocusView {
  /** The card's first button, or nothing before the card comes. */
  first(): { focus(): void } | undefined;
  /** Whether one of the card's buttons has the focus. */
  holdsFocus(): boolean;
}

export class SetupFocus {
  readonly #view: SetupFocusView;
  /** The first button must take the focus as soon as there is one. */
  #wanted = false;

  constructor(view: SetupFocusView) {
    this.#view = view;
  }

  /** The host asks for the focus. */
  want(): void {
    this.#wanted = true;
    this.#place();
  }

  /** Draw the card again with `draw`, and keep the focus on its buttons if they had it. */
  redraw(draw: () => void): void {
    const held = this.#view.holdsFocus();
    draw();
    if (held && !this.#view.holdsFocus()) {
      this.#wanted = true;
    }
    this.#place();
  }

  #place(): void {
    const first = this.#view.first();
    if (this.#wanted && first) {
      this.#wanted = false;
      first.focus();
    }
  }
}
