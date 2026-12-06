/**
 * When the [[selection figures]] are asked of the engine, and what each
 * pane's foot shows meanwhile (ADR-0107).
 *
 * The view asks once the selection has held still for `FIGURES_SETTLE`, so
 * Shift and an arrow held asks once, at the end. A selection that a click
 * makes is asked at once. Each side is asked apart, so each foot fills when
 * its own side is done. A foot keeps the figures it shows until its side's
 * new ones come, and mutes them once the count is late (`QUIET`). A new
 * selection cancels the counts still in flight, and an answer for a
 * selection the user has left is dropped.
 *
 * No DOM: `main.ts` reads the selection, asks the engine and paints the feet.
 */
import type { Figures, SidedFigures } from "../engine/questions.ts";
import type { PaneSide } from "./grid.ts";
import type { Copying } from "./selecting.ts";
import { QUIET } from "./late.ts";

/**
 * How long a selection must hold still before its figures are asked: Shift
 * and an arrow held changes it every key repeat, and only the selection it
 * stops on is counted.
 */
export const FIGURES_SETTLE = 150;

/**
 * When a new selection's figures are asked. `"at once"`: the selection is
 * final, as a click, a Shift+click, a right-click and a double-click make it,
 * and no more change is to come. `"settled"`: any other change (a key that
 * repeats, a change under the selection) waits for `FIGURES_SETTLE`.
 */
export type FiguresAsked = "at once" | "settled";

/**
 * One side's figures in its pane's foot: still counted since a time, or
 * counted; or `muted`, the figures of the selection before while the count of
 * the new one is late, since a time.
 */
export type Figured =
  | { kind: "counting"; since: number }
  | { kind: "counted"; figures: Figures }
  | { kind: "muted"; figures: Figures; since: number };

/** The figures each pane's foot shows, by its side. A side with none shows none. */
export type FootFigured = Partial<Record<PaneSide, Figured>>;

/** What a `FigureCount` reads, asks and paints through. */
export type FigureCountDeps = {
  /** The cells the figures are of, as `figuring` gives them; none for no figures. */
  wanted: () => Copying | undefined;
  /** The sides of the tab's panes. */
  sides: () => readonly PaneSide[];
  /** Ask the engine for one side's figures of `wanted`. */
  count: (wanted: Copying, side: PaneSide) => Promise<SidedFigures>;
  /** Cancel the counts still in flight. */
  cancel: () => void;
  /** Show `figured` in the feet. */
  show: (figured: FootFigured) => void;
};

/** The figures of the grid selection: asked once it settles, and shown as they come. */
export class FigureCount {
  readonly #deps: FigureCountDeps;
  #figured: FootFigured = {};
  /** How many times the figures were asked: an answer for an earlier ask is dropped. */
  #asked = 0;
  /** The ask that waits for the selection to settle. */
  #settling: ReturnType<typeof setTimeout> | undefined;
  /** The sides whose count of the last ask may still run, which a new selection cancels. */
  readonly #pending = new Set<PaneSide>();
  /** The wait after which the old figures of a side still counted go muted. */
  #muting: ReturnType<typeof setTimeout> | undefined;

  constructor(deps: FigureCountDeps) {
    this.#deps = deps;
  }

  /** What each foot shows now. */
  get figured(): FootFigured {
    return this.#figured;
  }

  /**
   * Whether the figures of the selection are still to come: the ask waits for
   * the selection to settle, or a side's count runs. What the feet show is not
   * all of the selection's yet.
   */
  get counting(): boolean {
    return this.#settling !== undefined || this.#pending.size > 0;
  }

  /**
   * The selection, or what it is of, changed. A count that still runs is
   * cancelled. The figures are asked again once the selection settles. What
   * they are of is read when the ask goes, so a change under the selection is
   * asked once. The figures that show stay until the new ones come, so the
   * foot does not flash (ADR-0107). Muted figures show in full colour again,
   * as the new count is not late yet. The figures go at once for a selection
   * with no figures (one cell, none, Escape). They also go in a pane that the
   * selection is no longer in.
   *
   * The figures are asked `when` the selection is final, or once it settles
   * (`FiguresAsked`).
   */
  refigure(when: FiguresAsked = "settled"): void {
    const final = when === "at once";
    this.#asked += 1;
    clearTimeout(this.#settling);
    this.#settling = undefined;
    clearTimeout(this.#muting);
    if (this.#pending.size > 0) {
      this.#pending.clear();
      this.#deps.cancel();
    }
    const wanted = this.#deps.wanted();
    const mine = this.#asked;
    if (wanted && !final) {
      this.#settling = setTimeout(() => this.#ask(mine), FIGURES_SETTLE);
    }
    const sides = wanted ? this.#sidesOf(wanted) : [];
    const kept: FootFigured = {};
    let changed = false;
    for (const [side, figured] of Object.entries(this.#figured) as [PaneSide, Figured][]) {
      if (sides.includes(side)) {
        kept[side] =
          figured.kind === "muted" ? { kind: "counted", figures: figured.figures } : figured;
      }
      changed ||= kept[side] !== figured;
    }
    if (changed) {
      this.#show(kept);
    }
    if (wanted && final) {
      this.#ask(mine);
    }
  }

  /** The sides whose figures `wanted` has: a block's one pane, or both panes for rows and columns. */
  #sidesOf(wanted: Copying): readonly PaneSide[] {
    return wanted.side ? [wanted.side] : this.#deps.sides();
  }

  /**
   * Ask each side's figures apart. A side that shows figures keeps them until
   * its new ones come. A side with none shows that it counts from now.
   */
  #ask(mine: number): void {
    this.#settling = undefined;
    const wanted = this.#deps.wanted();
    if (!wanted) {
      this.#show({});
      return;
    }
    const sides = this.#sidesOf(wanted);
    const since = Date.now();
    const counting: Figured = { kind: "counting", since };
    for (const side of sides) {
      this.#pending.add(side);
    }
    this.#show(
      Object.fromEntries(
        sides.map((side) => {
          const old = this.#figured[side];
          return [side, old?.kind === "counted" ? old : counting];
        }),
      ),
    );
    for (const side of sides) {
      void this.#deps
        .count(wanted, side)
        .then((answer) => {
          const figures = answer[side];
          if (mine === this.#asked && figures) {
            this.#pending.delete(side);
            this.#show({ ...this.#figured, [side]: { kind: "counted", figures } });
          }
        })
        // The banner says what went wrong, and the foot no longer waits.
        .catch(() => {
          if (mine === this.#asked) {
            this.#pending.delete(side);
            const { [side]: _failed, ...rest } = this.#figured;
            this.#show(rest);
          }
        });
    }
    this.#muting = setTimeout(() => this.#mute(since), QUIET);
  }

  /**
   * The count is late (`QUIET`): the old figures of each
   * side still counted go muted, so they do not pass for the new selection's.
   */
  #mute(since: number): void {
    const figured = { ...this.#figured };
    let changed = false;
    for (const side of this.#pending) {
      const old = figured[side];
      if (old?.kind === "counted") {
        figured[side] = { kind: "muted", figures: old.figures, since };
        changed = true;
      }
    }
    if (changed) {
      this.#show(figured);
    }
  }

  #show(figured: FootFigured): void {
    this.#figured = figured;
    this.#deps.show(figured);
  }
}
