/**
 * The [[status switch]]: which row statuses the grid shows, and how a
 * [[collapsed run]] says what it holds (ADR-0108).
 *
 * One switch with two tabs, *All* and *Differences*. A comparison opens on
 * *All*, which is the whole file (ADR-0074); *Differences* shows only the rows
 * of the ticked [[kind]]s, the view of the differences (ADR-0012). The engine
 * keeps the rows of the statuses that it is asked for and collapses the rest
 * into runs, each counted by status. So what lives here is the switch's state
 * (a view, the ticked kinds and what a solo goes back to), the statuses that
 * the state asks for, and the words.
 *
 * While a [[filter]] is in force or a [[column filter]] count is pressed, the
 * switch *stands aside*: its tabs take no press and keep their state. While a
 * count is pressed, the statuses asked include changed, since the engine shows
 * a count's rows only where changed is asked.
 *
 * No DOM: `main.ts` draws the switch from what this says.
 */
import { DIFFERENCE_KEYS, MATCH_KEYS, SOLO_SPACE, VIEW_KEYS, keysLine, keysSaid } from "./keys.ts";
import { numeral, shortCount } from "./numeral.ts";
import { WHOLE_FILE } from "./messages.ts";
import type { Direction, DifferingStatus, RowStatus, Summary } from "./messages.ts";

/**
 * Every row status, in the row order: a run's label, and the order of the
 * statuses asked. The three kinds come first, then unchanged.
 */
export const STATUS_ORDER: readonly RowStatus[] = WHOLE_FILE.statuses;

/** A [[kind]]: a row status that is a difference. */
export type Kind = DifferingStatus;

/** The kinds, in the row order. */
export const KINDS: readonly Kind[] = ["changed", "added", "removed"];

/** A tab of the switch: *All* or *Differences*. */
export type View = "all" | "differences";

/** What a solo goes back to: the kind it showed alone, and the kinds ticked before it. */
export interface Solo {
  kind: Kind;
  before: readonly Kind[];
}

/**
 * The switch's state: the view, the ticked kinds, and what a solo goes back
 * to. The list of statuses alone cannot say "*All*, with only *Removed*
 * ticked", so the page keeps this and derives the statuses from it
 * (`statusesAsked`).
 */
export interface Switched {
  view: View;
  ticked: readonly Kind[];
  solo: Solo | null;
}

/** The state a comparison opens with: *All*, with the three kinds ticked (ADR-0074). */
export const OPENING: Switched = { view: "all", ticked: KINDS, solo: null };

/**
 * Why the switch stands aside, or null: the [[Columns page]], whose stats the
 * switch does not change, a [[filter]] in force (ADR-0062), or a pressed
 * [[column filter]] count. The page wins over the filter, and the filter over
 * the count.
 */
export type Aside = "page" | "filter" | "count" | null;

/**
 * Why the switch stands aside, from the Columns page showing (`columns`), a
 * filter in force (`filtering`) and a pressed count (`counting`).
 */
export function aside(on: { columns: boolean; filtering: boolean; counting: boolean }): Aside {
  return on.columns ? "page" : on.filtering ? "filter" : on.counting ? "count" : null;
}

/** The changed, added and removed rows: all the rows that are a difference. */
function differences(summary: Summary): number {
  return KINDS.reduce((sum, kind) => sum + summary[kind], 0);
}

/** All the aligned rows: the differences and the unchanged rows. */
function aligned(summary: Summary): number {
  return differences(summary) + summary.unchanged;
}

/** The view the grid shows: the kept view, or *All* where no row is a difference. */
export function viewShown(shown: Switched, summary: Summary): View {
  return differences(summary) === 0 ? "all" : shown.view;
}

/**
 * The state after a press on the tab `view`: that view, with the kinds kept.
 * The press forgets what a solo goes back to. A switch that stands aside takes
 * no press, and nor does *Differences* where no row is a difference.
 */
export function tabPressed(
  shown: Switched,
  view: View,
  summary: Summary,
  standing: Aside,
): Switched {
  if (standing !== null || differences(summary) === 0) {
    return shown;
  }
  return { ...shown, view, solo: null };
}

/** The kinds that have rows, in the row order. */
function kindsWithRows(summary: Summary): Kind[] {
  return KINDS.filter((kind) => summary[kind] > 0);
}

/**
 * The kinds that *Differences* asks of the engine: the ticked kinds, also the
 * ones with no row, so that a refresh that gives them rows shows them. Where
 * no ticked kind has rows (a refresh took them away), all the kinds, so
 * *Differences* never shows nothing.
 */
function kindsAsked(shown: Switched, summary: Summary): readonly Kind[] {
  return kindsWithRows(summary).some((kind) => shown.ticked.includes(kind)) ? shown.ticked : KINDS;
}

/** The kinds whose rows *Differences* shows: the kinds asked (`kindsAsked`) that have rows. */
function kindsShown(shown: Switched, summary: Summary): Kind[] {
  const asked = kindsAsked(shown, summary);
  return kindsWithRows(summary).filter((kind) => asked.includes(kind));
}

/** Whether `kind` is the last kind that shows, which keeps its tick: one kind must show. */
function lastShown(shown: Switched, kind: Kind, summary: Summary): boolean {
  const showing = kindsShown(shown, summary);
  return showing.length === 1 && showing[0] === kind;
}

/**
 * The state after a tick on the kind `kind` in the kinds menu: the kind ticked
 * or unticked, the view moved to *Differences*, so that the tick has an effect
 * that the user sees, and what a solo goes back to forgotten. A kind with no
 * row, the last kind that shows, and a switch that stands aside take no press.
 */
export function kindTicked(
  shown: Switched,
  kind: Kind,
  summary: Summary,
  standing: Aside,
): Switched {
  if (standing !== null || summary[kind] === 0 || lastShown(shown, kind, summary)) {
    return shown;
  }
  const ticked = shown.ticked.includes(kind)
    ? shown.ticked.filter((one) => one !== kind)
    : KINDS.filter((one) => one === kind || shown.ticked.includes(one));
  return { view: "differences", ticked, solo: null };
}

/**
 * The state after a solo on the kind `kind`, from Alt+click or Alt+Enter or
 * Alt+Space on its line: that kind ticked alone, and the view moved to
 * *Differences*. The same solo again goes back to the kinds from before. A solo
 * on another kind keeps the set from before. Any other press forgets it
 * (`tabPressed`, `kindTicked`), so a solo after it goes back to what that
 * press left. A solo on the one ticked kind works: the rule of the last tick
 * does not stop it. A kind with no row, and a switch that stands aside, take no
 * solo.
 */
export function kindSoloed(
  shown: Switched,
  kind: Kind,
  summary: Summary,
  standing: Aside,
): Switched {
  if (standing !== null || summary[kind] === 0) {
    return shown;
  }
  if (shown.solo?.kind === kind) {
    return { view: "differences", ticked: shown.solo.before, solo: null };
  }
  return {
    view: "differences",
    ticked: [kind],
    solo: { kind, before: shown.solo?.before ?? shown.ticked },
  };
}

/**
 * The statuses that the state asks of the engine, in the row order: the four
 * on *All*, the ticked kinds on *Differences*, or the three kinds where no
 * ticked kind has rows. While a column count is pressed (`counting`), changed
 * is in them whatever the state, since the engine shows a count's rows only
 * where changed is asked.
 */
export function statusesAsked(shown: Switched, summary: Summary, counting: boolean): RowStatus[] {
  const all = viewShown(shown, summary) === "all";
  const asked: readonly RowStatus[] = kindsAsked(shown, summary);
  return STATUS_ORDER.filter(
    (status) =>
      all ||
      (counting && status === "changed") ||
      (status !== "unchanged" && asked.includes(status)),
  );
}

/**
 * The kinds that the [[difference cursor]] stops at, in the row order: the
 * kinds asked (`kindsAsked`), on *All* and on *Differences* alike (ADR-0108).
 * The kinds menu says what a difference is; the tabs say only whether the
 * other rows show. The engine puts these aside under a filter or a pressed
 * count, as it does the statuses.
 */
export function stopsAsked(shown: Switched, summary: Summary): Kind[] {
  const asked = kindsAsked(shown, summary);
  return KINDS.filter((kind) => asked.includes(kind));
}

/**
 * What the difference arrows underline while the pointer or the keyboard focus
 * is on them (ADR-0069): the first number of the *Differences* tab, which is
 * what the arrows go through. Not where the switch stands aside
 * (`standing`: the Columns page, a filter, a pressed count: the arrows then go
 * through other rows) and where no row is a difference.
 */
export function arrowsUnderlineDifferences(summary: Summary, standing: Aside): boolean {
  return standing === null && differences(summary) > 0;
}

/**
 * The state for a list of statuses from before the status switch: *All* where
 * unchanged is in it, else *Differences*. The ticked kinds are the kinds in
 * the list, or all three where it has none.
 */
export function fromStatuses(statuses: readonly RowStatus[]): Switched {
  const ticked = KINDS.filter((kind) => statuses.includes(kind));
  return {
    view: statuses.includes("unchanged") ? "all" : "differences",
    ticked: ticked.length > 0 ? ticked : KINDS,
    solo: null,
  };
}

/**
 * What a tab says in the bar: its word, its short word for a narrow bar where
 * it has one (`room.ts`), and its short count where it has one.
 */
export interface TabSays {
  word: string;
  short?: string;
  count?: string;
}

/** What the *All* tab says: its word and the short count of all the aligned rows. */
export function allSays(summary: Summary): TabSays {
  return { word: "All", count: shortCount(aligned(summary)) };
}

/** The rows that *Differences* shows: the rows of the kinds that show. */
function shownDifferences(shown: Switched, summary: Summary): number {
  return kindsShown(shown, summary).reduce((sum, kind) => sum + summary[kind], 0);
}

/**
 * Whether *Differences* shows only a part of the kinds: a kind that has rows
 * is unticked. A kind with no row does not make a part.
 */
function aPart(shown: Switched, summary: Summary): boolean {
  return kindsShown(shown, summary).length < kindsWithRows(summary).length;
}

/**
 * What the *Differences* tab says: `TabSays`, its short word (*Diffs*, *No
 * diffs*), and, where only a part of the kinds shows (`part`), the short count
 * of all the differences (`of`). The *of M* part goes at a narrow bar's last
 * step, and the short word comes before it (`switchForm`, ADR-0108).
 */
export interface DifferencesSays extends TabSays {
  short: string;
  of?: string;
  part: boolean;
}

/**
 * What the *Differences* tab says, the same while *All* is lit: its word and
 * the short count of the rows that it shows, with *of M* where only a part of
 * the kinds shows, or *No differences*, with no count, where no row is a
 * difference.
 */
export function differencesSays(shown: Switched, summary: Summary): DifferencesSays {
  if (differences(summary) === 0) {
    return { word: NO_DIFFERENCES, short: NO_DIFFS, part: false };
  }
  const part = aPart(shown, summary);
  return {
    word: "Differences",
    short: "Diffs",
    count: shortCount(shownDifferences(shown, summary)),
    ...(part ? { of: shortCount(differences(summary)) } : {}),
    part,
  };
}

/** What the switch says in place of the *Differences* tab where no row is a difference. */
const NO_DIFFERENCES = "No differences";

/** *No differences* in a narrow bar. */
const NO_DIFFS = "No diffs";

/** The *All* tab in full, `All 711,156 rows`: its accessible name and its card's heading. */
export function allLabel(summary: Summary): string {
  const count = aligned(summary);
  return `All ${numeral(count)} ${count === 1 ? "row" : "rows"}`;
}

/**
 * The *Differences* tab in full, `1,207 differences`, or `10,935,643 of
 * 12,480,311 differences` where only a part of the kinds shows: its accessible
 * name and its card's heading. *No differences* where no row is a difference.
 */
export function differencesLabel(shown: Switched, summary: Summary): string {
  if (differences(summary) === 0) {
    return NO_DIFFERENCES;
  }
  const part = aPart(shown, summary);
  const count = part ? differences(summary) : shownDifferences(shown, summary);
  const of = part ? `${numeral(shownDifferences(shown, summary))} of ` : "";
  return `${of}${numeral(count)} ${count === 1 ? "difference" : "differences"}`;
}

/** The kinds that show, in words: `removed`, `changed and added`. */
function kindsSaid(shown: Switched, summary: Summary): string {
  const showing = kindsShown(shown, summary);
  return showing.length === 1
    ? showing.join()
    : `${showing.slice(0, -1).join(", ")} and ${showing.at(-1)}`;
}

/** What a hover card says: a heading over its sentences. */
export interface SwitchCard {
  heading: string;
  says: string[];
}

/** The name of the kinds button (▾), and its card's heading. */
export const KINDS_LABEL = "Kinds of difference";

/** The heading of the kinds menu. */
export const KINDS_HEADING = "Differences to show";

/** The foot of the kinds menu: the solo, and that the same again goes back, with the keys as `mac` says the platform writes them. */
export function kindsFoot(mac: boolean): string {
  const keys = [VIEW_KEYS.solo, VIEW_KEYS.soloKey, SOLO_SPACE].map((chord) => keysSaid(chord, mac));
  return `${keys[0]}, ${keys[1]} or ${keys[2]} shows one kind alone, and the same again goes back.`;
}

/** Each status's word on its line of the kinds menu. */
const STATUS_WORD: Record<RowStatus, string> = {
  changed: "Changed",
  added: "Added",
  removed: "Removed",
  unchanged: "Unchanged",
};

/** What each status is, on its line of the kinds menu. */
const STATUS_IS: Record<RowStatus, string> = {
  changed: "a cell is different",
  added: "only in the right file",
  removed: "only in the left file",
  unchanged: "the same in the two files; under All",
};

/**
 * One line of the kinds menu: a status's word, its exact count and what it
 * is or why it takes no press. `ticked` is null for the unchanged line, which
 * has no tick box. `dim` is a kind with no row. `last` is the last kind that
 * shows, which keeps its tick.
 */
export interface KindLine {
  status: RowStatus;
  word: string;
  count: string;
  ticked: boolean | null;
  says: string;
  presses: boolean;
  dim: boolean;
  last: boolean;
}

/**
 * The lines of the kinds menu: one for each kind, then the unchanged rows, so
 * that the menu accounts for each row. The last kind that shows keeps its tick
 * and says why; a kind with no row is dim and says so. Neither takes a press,
 * and nor does the unchanged line. While the switch stands aside (`standing`)
 * no line takes a press, and the ticks and the counts stay as they are kept.
 */
export function kindLines(shown: Switched, summary: Summary, standing: Aside): KindLine[] {
  const kinds = KINDS.map((kind): KindLine => {
    const none = summary[kind] === 0;
    const last = !none && lastShown(shown, kind, summary);
    return {
      status: kind,
      word: STATUS_WORD[kind],
      count: numeral(summary[kind]),
      ticked: shown.ticked.includes(kind),
      says: none ? "no row" : last ? "stays on: one kind must show" : STATUS_IS[kind],
      presses: standing === null && !none && !last,
      dim: none,
      last,
    };
  });
  const unchanged: KindLine = {
    status: "unchanged",
    word: STATUS_WORD.unchanged,
    count: numeral(summary.unchanged),
    ticked: null,
    says: STATUS_IS.unchanged,
    presses: false,
    dim: false,
    last: false,
  };
  return [...kinds, unchanged];
}

/** What the foot of the kinds menu says, in place of the solo line (`kindsFoot`), while the switch stands aside, or null where it does not. */
export function kindsOff(standing: Aside): string | null {
  return standing === null ? null : REASONS[standing].off;
}

/**
 * Where a control works that does nothing on the Columns page: Go to column
 * (`rowsOnlyCard`) and the status switch.
 */
const ON_ROWS = "On the Rows page";

/** That a count of the switch is not a count of the rows on screen, while the switch stands aside. */
const OVER_THE_WHOLE = "over the whole comparison, not over the rows that the grid shows.";

/**
 * The hover card of the kinds button (▾): what it does, and which kinds show
 * now. While the switch stands aside for a filter or a count (`standing`), it
 * also says that the counts are over the whole comparison.
 */
export function kindsCard(shown: Switched, summary: Summary, standing: Aside): SwitchCard {
  return {
    heading: KINDS_LABEL,
    says: [
      "Choose which differences the grid shows: changed, added, removed.",
      aPart(shown, summary)
        ? `Now: only the ${kindsSaid(shown, summary)} rows.`
        : "Now: all the kinds.",
      ...(overRows(standing) ? [`The counts are ${OVER_THE_WHOLE}`] : []),
    ],
  };
}

/**
 * The facts of each reason why the switch stands aside: `off`, the foot of the
 * kinds menu; `says`, the lines of a tab's card about why it takes no press;
 * and `overRows`, whether the switch stands aside over rows on screen, so that
 * a card says that its counts are not over them (true for a filter and a
 * count, false on the Columns page, which shows no grid rows).
 */
const REASONS: Record<NonNullable<Aside>, { off: string; says: string[]; overRows: boolean }> = {
  page: { off: ON_ROWS, says: [`${ON_ROWS}.`], overRows: false },
  filter: {
    off: "Off while a filter is in force",
    says: ["Off while a filter is in force. The filter shows all the rows that it lets through."],
    overRows: true,
  },
  count: {
    off: "Off while a column count is pressed",
    says: [
      "Off while a column count is pressed. The count shows only the rows that it counts.",
      "Press the count again to release it.",
    ],
    overRows: true,
  },
};

/** Whether a card of the switch says that its counts are over the whole comparison. */
function overRows(standing: Aside): boolean {
  return standing !== null && REASONS[standing].overRows;
}

/**
 * A tab's card: its heading, what it shows, and, while the switch stands
 * aside, why it takes no press. For a filter or a count it also says that its
 * count is not a count of the rows on screen.
 */
function tabCard(heading: string, shows: string[], standing: Aside): SwitchCard {
  const why = standing === null ? [] : REASONS[standing].says;
  const whole = overRows(standing) ? [`Its count is ${OVER_THE_WHOLE}`] : [];
  return { heading, says: [...shows, ...why, ...whole] };
}

/** The hover card of the *All* tab. */
export function allCard(summary: Summary, standing: Aside): SwitchCard {
  return tabCard(
    allLabel(summary),
    ["Shows each row of the two files: the differences and the unchanged rows."],
    standing,
  );
}

/**
 * The hover card of the *Differences* tab, or of the words *No differences*
 * where no row is a difference.
 */
export function differencesCard(shown: Switched, summary: Summary, standing: Aside): SwitchCard {
  if (differences(summary) === 0) {
    return {
      heading: NO_DIFFERENCES,
      says: [
        "No row is changed, added or removed.",
        `The two files have the same ${numeral(summary.unchanged)} rows in the compared columns.`,
      ],
    };
  }
  const shows = aPart(shown, summary)
    ? [
        `Shows only the ${kindsSaid(shown, summary)} rows. The other rows collapse into runs.`,
        "Choose the kinds from the ▾.",
      ]
    : [
        "Rows that are changed, added or removed.",
        "Shows only these rows. The unchanged rows collapse into runs.",
      ];
  return tabCard(differencesLabel(shown, summary), shows, standing);
}

/**
 * Each status's sign drawn as strokes on a 16-unit square, for the help
 * panel's marks (ADR-0097, ADR-0099): `=` for the unchanged rows. A font's
 * glyphs for the four signs sit at four heights in their line, so drawn they
 * all sit at the centre of the mark.
 */
export const SIGN_STROKES: Record<RowStatus, string> = {
  changed: "M2 5H14M2 11H14M11 1.5L5 14.5",
  added: "M8 2V14M2 8H14",
  removed: "M2 8H14",
  unchanged: "M2 5H14M2 11H14",
};

/** A status's sign as SVG paths, drawn by the bar's glyph class `.baricon`, in `currentColor`. */
export function signPaths(status: RowStatus): string {
  return `<path d="${SIGN_STROKES[status]}"/>`;
}

/**
 * Each arrow to a difference, on the same 16-unit square as a sign, in
 * absolute `M` and `L` commands only. The arrow's box, from its tip to its
 * tail and from wing to wing, has its centre at the square's centre, so the
 * glyph is centred in its 24×24 button and not only its shaft (ADR-0094).
 */
export const STEP_ARROWS: Record<Direction, string> = {
  previous: "M8 13L8 3M3.5 7.5L8 3L12.5 7.5",
  next: "M8 3L8 13M3.5 8.5L8 13L12.5 8.5",
};

/** The kinds button's ▾ as SVG paths, on the same 16-unit square, in `currentColor`. */
export const KINDS_CARET = '<path d="M4.5 6.5L8 10L11.5 6.5"/>';

/** An arrow to a difference as SVG paths, in `currentColor`, for the bar's 1.3 stroke. */
export function stepArrowPaths(direction: Direction): string {
  return `<path d="${STEP_ARROWS[direction]}"/>`;
}

/**
 * What an arrow goes to, in words: its accessible name and its card's
 * heading. The bar draws the arrow alone (ADR-0094). *Previous* alone does
 * not say what comes before.
 */
export function stepWord(direction: Direction, to: StepTo = "difference"): string {
  return `${direction === "next" ? "Next" : "Previous"} ${to}`;
}

/**
 * What a step goes to: a difference, by the difference arrows, or a [[filter
 * match]], by the filter bar's chevrons (ADR-0113). The two share one card.
 */
export type StepTo = "difference" | "match";

/** A run's rows counted by status, as a window's marker carries them: null for a status it does not hold. */
export type RunCounts = Partial<Record<RowStatus, number | null>>;

/** The rows of one status in words, with the exact count: `10,268 unchanged rows`. */
function statusRows(status: RowStatus, count: number): string {
  return `${numeral(count)} ${status} ${count === 1 ? "row" : "rows"}`;
}

/**
 * The hover card of a difference arrow on the Columns page of a comparison:
 * its name, what a press does there, or that no column differs, and its keys
 * as `mac` says the platform writes them. A press goes round at the ends, so
 * it goes wherever one column differs (ADR-0109).
 */
export function columnStepCard(direction: Direction, goes: boolean, mac: boolean): SwitchCard {
  return {
    heading: stepWord(direction),
    says: [
      goes ? `Go to the ${direction} column that differs.` : "No column differs.",
      keysLine(DIFFERENCE_KEYS[direction], mac),
    ],
  };
}

/**
 * The hover card of a bar control that does nothing on the Columns page —
 * Go to column — while the Columns page shows: its name,
 * and where it works. It stays dim in its place, so the bar does not move when
 * the page changes.
 */
export function rowsOnlyCard(heading: string): SwitchCard {
  return { heading, says: [`${ON_ROWS}.`] };
}

/**
 * The hover card of an arrow beside the status switch, drawn as a tab's card is:
 * its name, what a press does or why it takes none, and its keys as `mac` says
 * the platform writes them. The filter bar's match chevrons draw the same card
 * with the word *match* (`to`, ADR-0113).
 */
export function stepCard(
  direction: Direction,
  goes: boolean,
  mac: boolean,
  to: StepTo = "difference",
): SwitchCard {
  const way = direction === "next" ? "after" : "before";
  const keys = to === "match" ? MATCH_KEYS : DIFFERENCE_KEYS;
  return {
    heading: stepWord(direction, to),
    says: [
      goes ? `Go to the ${direction} ${to}.` : `There is no ${to} ${way} the cursor.`,
      keysLine(keys[direction], mac),
    ],
  };
}

/**
 * How a collapsed run says what it holds.
 *
 * Hidden rows are counted, never merely absent: a view that drops rows without
 * saying how many is one nobody can check (ADR-0012). A run of one status says
 * it, *3 removed rows*; a mix says each, in the bar's order, *12 rows: 3
 * removed, 9 unchanged*. Where the counts are not known, the run says its
 * rows alone.
 */
export function runLabel(rows: number, counts: RunCounts | null | undefined): string {
  const held = STATUS_ORDER.flatMap((status) => {
    const count = counts?.[status] ?? 0;
    return count > 0 ? [[status, count] as const] : [];
  });
  if (held.length === 1) {
    const [[status, count]] = held;
    return statusRows(status, count);
  }
  const total = `${numeral(rows)} ${rows === 1 ? "row" : "rows"}`;
  if (held.length === 0) {
    return total;
  }
  return `${total}: ${held.map(([status, count]) => `${numeral(count)} ${status}`).join(", ")}`;
}
