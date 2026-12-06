/**
 * How a tab's bar makes room when it has too little (ADR-0062). The steps act
 * on the whole bar, with the filter box in it (ADR-0092): at its rest width,
 * or at its focus width (`focusWidth`) while it has the focus or holds text
 * that is not run. So the box grows with the focus, and the other controls
 * drop their words to give it the room, rather than go under it. At the last
 * step, the box narrows to the room that is left, rather than cover the tools.
 *
 * The bar never wraps. When it is out of room, from a narrow window, a long
 * path or long counts, it drops its words one group at a time, the least
 * needed first. Each step keeps what the steps before it dropped:
 *
 * 1. `full`: every control with its glyph and its label, and a comparison's
 *    columns not compared with their words.
 * 2. `fraction`: the filter's count gets short, in a viewer and a comparison:
 *    its two numbers with `/` and no word (`1,204/904K`), and a hover card
 *    says the exact whole count. A run draws *Filtering…* alone, and the
 *    status still says all of its sentence. The count is the answer to a
 *    filter, so it gives up its words first, for little room. With no filter
 *    on or running, the count takes no room, so this step saves none and is
 *    never the answer.
 * 3. `pages`: the page switch (*Rows · Columns*) drops its words and keeps its
 *    two glyphs. The tools keep their words longer than the switch.
 * 4. `arrows`: nothing. The difference arrows are their glyphs alone at every
 *    step, side by side, and their cards say the words and the keys
 *    (ADR-0094). So this step saves no room and is never the answer, as
 *    `readas` is. It keeps its place, so the steps keep their names.
 * 5. `terse`: a comparison's counts drop their words for their short forms, so
 *    *2 columns not compared* is `⊘ 2`, and the [[status switch]] says *Diffs*
 *    for *Differences* and *No diffs* for *No differences* (`switchForm`). The
 *    short word loses no information, so it goes early (ADR-0108).
 * 6. `readas`: nothing. *Read as* is its glyph alone at every step, as
 *    *Refresh* and *Save as* are, so this step saves no room and is never the
 *    answer. It keeps its place, so the steps keep their names.
 * 7. `goto`: *Go to column* keeps only its glyph.
 * 8. `countout`: a comparison's filter count leaves the bar, as a comparison's
 *    bar is fuller than a viewer's (ADR-0062). The count is the answer to a
 *    filter, so it goes late: after *Go to column*'s label, whose card says it
 *    too, and before the columns button's label. The status still speaks it,
 *    and a run still draws *Filtering…* after the box, off the bar's line. With
 *    no filter on or running, the count takes no room, so this step saves none
 *    and is never the answer. A viewer keeps its count, so this step is never
 *    the answer there either.
 * 9. `columns`: the columns button keeps its glyph, its count and the kind
 *    of column it counts: `3 quiet` or `1 hidden`.
 * 10. `icons`: the columns button keeps its glyph and its count, and every
 *    other control keeps only its glyph. The [[status switch]] drops the *of
 *    M* part of *Diffs N of M*, and the dot on its ▾ stays. Nothing more goes:
 *    *All*, the two counts and the ▾ stay at every step (ADR-0108).
 *
 * Each label stays its control's tooltip or hover card and its accessible
 * name. A viewer has no counts, so its `terse` step saves no room and is
 * never the answer either.
 *
 * The step comes from the room the bar measures at each step, not from a fixed
 * width, so a group's words go exactly when they must, and come back as soon
 * as they fit. A wider bar never shows fewer words than a narrower one with
 * the box in the same state; the focus is another state, and can show fewer.
 *
 * With the focus, when the steps run out, whole groups leave the bar one at a
 * time (`barOut`, ADR-0092) until the box has at least `FOCUS_LEAST`. The
 * status switch and a viewer's filter count never leave, so the user sees
 * the filter work. A group that is out keeps its keys.
 */

/** The bar's steps, from the widest to the narrowest. */
export const BAR_STEPS = [
  "full",
  "fraction",
  "pages",
  "arrows",
  "terse",
  "readas",
  "goto",
  "countout",
  "columns",
  "icons",
] as const;

/** A step of the bar. */
export type BarStep = (typeof BAR_STEPS)[number];

/** Whether a bar at `step` has reached `from`: it is at that step or a narrower one. */
export function barReached(step: BarStep, from: BarStep): boolean {
  return BAR_STEPS.indexOf(step) >= BAR_STEPS.indexOf(from);
}

/**
 * Each step a bar at `step` has reached, from `full` to `step`, as the bar's
 * `data-reached` attribute: the style sheet writes "from this step on" as
 * `[data-reached~="countout"]`, so a new step does not change its rules.
 */
export function stepsReached(step: BarStep): string {
  return BAR_STEPS.filter((from) => barReached(step, from)).join(" ");
}

/**
 * How the [[status switch]] says *Differences* at a step: `full`, *Differences
 * N of M*; `short`, *Diffs N of M*; `least`, *Diffs N* (ADR-0108).
 */
export type SwitchForm = "full" | "short" | "least";

/**
 * The status switch's form at `step`: the short word from `terse`, where the
 * counts drop their words, and no *of M* part at `icons`, the last step. The
 * bar's `data-switch` attribute, which the style sheet reads, so `fitBar`
 * measures each step with the switch's form at it.
 */
export function switchForm(step: BarStep): SwitchForm {
  return step === "icons" ? "least" : barReached(step, "terse") ? "short" : "full";
}

/**
 * What the bar needs at each step, in pixels, less the filter box: all of its
 * line, its gaps and its padding. A wider step never needs less.
 */
export type BarNeeds = Record<BarStep, number>;

/**
 * The filter box's width while it has the focus or holds text that is not
 * run, in a bar `bar` pixels wide: 36% of it, from 288 to 468px, so a usual
 * filter fits on one line, and the count and the controls' words keep their
 * room longer while the user types (ADR-0062). The same in both tabs.
 *
 * shortcut: a first number, not tried with a real long filter; tune it in the
 * real tab (`make ui-look`) when users find it too narrow or too wide.
 */
export function focusWidth(bar: number): number {
  return Math.min(468, Math.max(288, Math.round(bar * 0.36)));
}

/**
 * The first step the bar fits at, given `room`, its inner width with its
 * padding, and `box`, the filter box's width in it. A step that needs what the
 * step before it needs is never the answer, because that step fits first. A bar that does not fit even at its
 * last step stays at that step. A bar with no room is not yet laid out (a
 * hidden tab), and is drawn full.
 */
export function barStage(room: number, needs: BarNeeds, box: number): BarStep {
  if (room <= 0) {
    return "full";
  }
  return BAR_STEPS.find((step) => needs[step] + box <= room) ?? "icons";
}

/**
 * The groups that leave the bar, in their order, when the box has the focus
 * and the steps run out: the difference arrows, the tools (with their rule),
 * Save as, the page switch.
 */
export const BAR_GROUPS = ["arrows", "tools", "save", "pages"] as const;

/** A group that can leave the bar. */
export type BarGroup = (typeof BAR_GROUPS)[number];

/** The least the box has with the focus: groups leave the bar to give it this. */
export const FOCUS_LEAST = 280;

/**
 * The groups out of the bar, given `room`, its inner width with its padding,
 * and `needs`, what it needs at its last step less the box: with no group
 * out, then with each group of `BAR_GROUPS` out in turn as well. The first
 * groups go until the box has `FOCUS_LEAST`, or all of them go. A group that
 * saves no room when it is out, as a viewer's arrows, is not named. A bar with no room
 * is not yet laid out, and keeps its groups.
 */
export function barOut(room: number, needs: readonly number[]): BarGroup[] {
  if (room <= 0) {
    return [];
  }
  const fits = needs.findIndex((need) => room - need >= FOCUS_LEAST);
  const out = fits < 0 ? BAR_GROUPS.length : fits;
  return BAR_GROUPS.filter((_, at) => at < out && needs[at + 1]! < needs[at]!);
}
