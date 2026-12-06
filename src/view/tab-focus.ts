/**
 * Where the keyboard focus goes when the tab takes it. The viewer and the
 * comparison both use it, so the focus comes back the same way in both
 * (CLAUDE.md's parity rule).
 *
 * The browser does not give the focus back to the element that had it: when
 * the user leaves the tab, VS Code takes the focus off that element. So this
 * module remembers the element itself.
 */
export class TabFocus {
  /** The grid boxes of the tab, left first. */
  readonly #grids: () => readonly HTMLElement[];
  /** Whether Tab or Shift+Tab moves the focus now (`hover-dom.ts`'s `keyboardFocus`). */
  readonly #byKey: () => boolean;
  /**
   * The element that had the focus last. Nothing when the user gave the focus
   * up inside the tab, as with a click on no control. An element that went
   * away with the focus stays here (`#lost`).
   */
  #last: HTMLElement | undefined;
  /** The grid that had the focus last. */
  #lastGrid: HTMLElement | undefined;
  /** The grid that the tab focuses now (`#gives`). */
  #giving: HTMLElement | undefined;
  /** Whether nothing in the tab had the focus before the tab gives it now (`fresh`). */
  #fresh = false;
  /**
   * The grid that took the focus on open while it had no cell to select
   * (`awaitRows`). Any click or key in the tab gives up the wait.
   */
  #awaitingRows: HTMLElement | undefined;
  /** Whether the tab was to take the focus while its grid could not. */
  #owed = false;
  /**
   * Whether a click or a key while nothing had the focus gave up the focus
   * that an element took with it as it went away (`#lost`), until an element
   * in the tab takes the focus again.
   */
  #waived = false;

  /** Follow the focus in the tab, and act when the tab's window takes the focus. */
  constructor(grids: () => readonly HTMLElement[], byKey: () => boolean) {
    this.#grids = grids;
    this.#byKey = byKey;
    window.addEventListener("focus", () => this.taken());
    document.addEventListener("focusin", (event) => this.#focusedIn(event.target));
    document.addEventListener("keydown", () => this.#acted(), true);
    document.addEventListener("pointerdown", () => this.#acted(), true);
    document.addEventListener("focusout", (event) => {
      const left = event.target;
      // shortcut: one task is the time for the focus to arrive at its new
      // element, so a focus that leaves the window later than that counts as
      // given up on purpose; upgrade when a route out of the tab loses the
      // place (a UI test of that route fails).
      setTimeout(() => {
        // An element that went away took the focus with it: the user did not
        // give it up (`#lost`).
        const gone = left instanceof HTMLElement && !shows(left);
        if (document.hasFocus() && document.activeElement === document.body && !gone) {
          this.#last = undefined;
        }
      });
    });
  }

  /**
   * The tab has the keyboard focus now (Ctrl+1), or is the active tab with no
   * focus (on open). The element that had the focus last gets it back, if it is
   * still in the tab and visible. Else a grid gets it: the grid that had it
   * last, else the left grid. Nothing changes while an element in the tab has
   * the focus.
   */
  taken(): void {
    const held = document.activeElement;
    if (document.hasFocus() && held !== null && held !== document.body) {
      return;
    }
    const kept = this.#last && shows(this.#last) ? this.#last : this.#lastGrid;
    // A comparison does not show its grids until it has opened (`waiting`).
    // A grid that does not show cannot take the focus. `drawn` gives it later.
    this.#owed = !this.#give(kept ?? this.#grids()[0], kept === undefined);
  }

  /**
   * The user chose the Rows page: a click on its tab, or a page command
   * (*Switch Page*, *Show Rows*). The grid that had the focus last, else the
   * left grid, takes the focus as the tab gives it: no focus ring. It keeps
   * its active cell. With none, its first cell seen becomes the active cell,
   * as on open (`fresh`).
   */
  toGrid(): void {
    this.#give(this.#lastGrid ?? this.#grids()[0], true);
  }

  /**
   * Give the focus to `grid` (`#gives`), as on open where `fresh`. Whether it
   * took the focus, or there was no grid to give it to.
   */
  #give(grid: HTMLElement | undefined, fresh: boolean): boolean {
    this.#giving = grid;
    this.#fresh = fresh;
    grid?.focus({ preventScroll: true });
    this.#giving = undefined;
    this.#fresh = false;
    return grid === undefined || document.activeElement === grid;
  }

  /**
   * The grids show now. Give the focus that they could not take before, and
   * the focus that an element took with it as it went away, as a new
   * comparison's path field does when its files are chosen (`#lost`). That
   * grid gets the focus as on open (`fresh`), also where it had the focus
   * before, as the empty grid of a new comparison can.
   */
  drawn(): void {
    if (this.#owed) {
      this.taken();
    } else if (!this.#waived && this.#lost()) {
      this.#owed = !this.#give(this.#lastGrid ?? this.#grids()[0], true);
    }
  }

  /**
   * Whether nothing in the tab has the focus because the element that had it
   * last went away, as a hidden or removed element loses it. The user did not
   * give it up. This applies on open and also after a refresh that removes
   * the element: the grid then takes the focus (`drawn`).
   */
  #lost(): boolean {
    return (
      document.activeElement === document.body && this.#last !== undefined && !shows(this.#last)
    );
  }

  /**
   * A click or a key in the tab. The first cell seen no longer waits for rows
   * (`awaitRows`). A click or a key while nothing has the focus also cancels
   * the focus that the tab still owes (`#owed`, `#lost`, `drawn`). The element
   * that had the focus last stays known (`taken`).
   */
  #acted(): void {
    this.#awaitingRows = undefined;
    if (document.activeElement === document.body) {
      this.#owed = false;
      this.#waived = true;
    }
  }

  /**
   * Whether `grid` takes the focus from the tab now (`#gives`), and nothing in
   * the tab had the focus before, as on open. Then the grid selects its first
   * cell seen.
   */
  fresh(grid: HTMLElement): boolean {
    return this.#fresh && this.#gives(grid);
  }

  /**
   * Whether `grid` takes [[keyboard focus]] now: Tab or Shift+Tab moved it.
   * The focus that the tab gives (`#gives`) never is, even while a Tab is down.
   */
  keyboardFocus(grid: HTMLElement): boolean {
    return !this.#gives(grid) && this.#byKey();
  }

  /**
   * `grid` took the focus on open (`fresh`), but no cell was drawn in it to
   * select. It selects its first cell seen when the first rows land
   * (`rowsLanded`).
   */
  awaitRows(grid: HTMLElement): void {
    this.#awaitingRows = grid;
  }

  /**
   * Rows have landed. The grid that waits for them (`awaitRows`), if it still
   * has the focus and the user did not click or press a key since the open.
   * The wait ends here.
   */
  rowsLanded(): HTMLElement | undefined {
    const grid = this.#awaitingRows;
    this.#awaitingRows = undefined;
    return grid !== undefined && document.activeElement === grid ? grid : undefined;
  }

  /**
   * Whether `grid` takes the focus from the tab now (`taken`, `toGrid`), not
   * from the user. That focus selects no cell. The exception is the first
   * focus, as on open, and the return to the Rows page (`fresh`).
   */
  #gives(grid: HTMLElement): boolean {
    return this.#giving === grid;
  }

  #focusedIn(target: EventTarget | null): void {
    if (!(target instanceof HTMLElement)) {
      return;
    }
    this.#waived = false;
    this.#last = target;
    if (this.#grids().includes(target)) {
      this.#lastGrid = target;
    }
  }
}

/**
 * Whether `element` is in the tab and shows, so it can take the focus. A box
 * that is hidden, or in a pane that is closed, cannot.
 */
export function shows(element: HTMLElement): boolean {
  return element.isConnected && element.checkVisibility({ visibilityProperty: true });
}
