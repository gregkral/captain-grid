/**
 * When a [[hover card]] opens and closes: one rule for every card, in the
 * viewer and the comparison alike (CLAUDE.md's parity rule).
 *
 * Nothing here touches the DOM. Each card's control tells its card what the
 * user did, and the card answers with `open` or `close`. The caller gives the
 * clock and the timers (`Clock`), so a test drives them with `mock.timers`.
 */
import type { Clock } from "./loading.ts";

/**
 * How long the pointer stays on a control before its card opens. A card opens
 * for a pointer that stays, not for a pointer that crosses the bar on the way
 * to the grid.
 */
export const HOVER_WAIT = 1000;
/**
 * The carry-over: how long after the pointer leaves an open card the next
 * hover opens its card at once, with no new wait.
 */
export const HOVER_CARRY_OVER = 300;

/** How a card shows and hides itself in the DOM, which the caller does. */
export interface CardDisplay {
  /** Draw the card. Return false when there is nothing to show: the card stays closed. */
  show(): boolean;
  /** Hide the card. */
  hide(): void;
}

/** One card's control, as it tells the card what the user did. */
export interface HoverCard {
  /** The pointer came onto the control. */
  enter(): void;
  /** The pointer left the control: close an open card and start the carry-over. */
  leave(): void;
  /**
   * The control took the focus. A focus that a key moved (`byKey`) opens the
   * card at once. A focus that the tab gives back, as when a panel or a menu
   * closes, opens no card: a hover still opens it after the wait.
   */
  focus(byKey: boolean): void;
  /** The control lost the keyboard focus: close the card, with no carry-over. */
  blur(): void;
  /**
   * The control was clicked: open the card at once and hold it, so the
   * pointer leaving and the focus going do not close it. On a held card,
   * close it, with no carry-over.
   */
  click(): void;
  /**
   * Stop a running wait and close the card at once, held or not: Esc, or a
   * repaint that takes the control away. A card that was open also ends a
   * carry-over that an earlier card started.
   */
  cancel(): void;
  /** Stop a running wait. An open card stays open. */
  stopWait(): void;
  /** Whether a click holds the card open. */
  readonly held: boolean;
}

/** What a closed card does to the carry-over: start one, leave it as it is, or end it. */
type CarryOver = "start" | "keep" | "end";

/** The cards of one tab, which share the carry-over after a card closes. */
export class HoverCards {
  readonly #clock: Clock;
  /** When the pointer last left an open card, which starts the carry-over. */
  #closedAt = -Infinity;

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  /** A card that tells `display` to show and to hide. */
  card(display: CardDisplay): HoverCard {
    const clock = this.#clock;
    let open = false;
    let held = false;
    let wait: unknown;
    const stopWait = (): void => {
      if (wait !== undefined) {
        clock.clearTimeout(wait);
        wait = undefined;
      }
    };
    const show = (): void => {
      stopWait();
      if (!open) {
        open = display.show();
      }
    };
    const hide = (carryOver: CarryOver): void => {
      stopWait();
      held = false;
      if (open) {
        open = false;
        if (carryOver === "start") {
          this.#closedAt = clock.now();
        } else if (carryOver === "end") {
          this.#closedAt = -Infinity;
        }
        display.hide();
      }
    };
    return {
      enter: () => {
        if (clock.now() - this.#closedAt <= HOVER_CARRY_OVER) {
          show();
        } else if (!open && wait === undefined) {
          wait = clock.setTimeout(show, HOVER_WAIT);
        }
      },
      leave: () => {
        if (!held) {
          hide("start");
        }
      },
      focus: (byKey) => byKey && show(),
      blur: () => {
        if (!held) {
          hide("keep");
        }
      },
      click: () => {
        if (held) {
          return hide("keep");
        }
        show();
        held = open;
      },
      cancel: () => hide("end"),
      stopWait,
      get held() {
        return held;
      },
    };
  }
}
