/**
 * Go to column: reaching column 180 of 200 by name rather than by scrolling.
 *
 * A wide file is the case the grid is worst at. Sideways scrolling is the only
 * way across it, the header that says where you are goes past at the same
 * speed, and a [[hidden column]] is not on the way at all. So the bar takes a
 * name: typing narrows the columns to those holding what was typed, and
 * choosing one scrolls it into view, flashes its header and selects it.
 *
 * It belongs to the grid and not to either tab, so a [[viewer]] and a
 * comparison get it from the same place. In a comparison it moves both
 * [[pane]]s, which share one [[sideways offset]] (ADR-0021), and that falls out
 * of answering in that one offset rather than per pane.
 *
 * Nothing here reaches the [[engine]]: what the user is looking for is a
 * [[lens]] on the columns already in hand, and no window changes. No DOM, as
 * `order.ts` and `geometry.ts` have none: `main.ts` draws the list and applies
 * the offset.
 */
import { numeral } from "./numeral.ts";
import { revealLeft } from "./cursor.ts";
import type { Geometry } from "./geometry.ts";
import { PLAIN, clickHeader, type GridSelection } from "./selecting.ts";
import type { FoundLine } from "./grid.ts";
import type { Role } from "./profile.ts";
import { sortSaid } from "./sort.ts";
import { markLabel, sidedLabel } from "./summary.ts";
import { typeLabel } from "./viewer.ts";
import {
  numberMark,
  rightSpelling,
  saidWithNumber,
  sharedByKey,
  type Shared,
} from "./shared-names.ts";

/**
 * What the search needs of a column: the key it is chosen by, and every name it
 * could be found by.
 *
 * Three, because a comparison's column has three: the layout's name, and each
 * file's own spelling of it, which is what that pane's header draws (ADR-0030).
 * A user typing what they can see in the right pane is typing `right_name`, so
 * searching the layout's name alone would answer a column they are looking
 * straight at with *no column of that name*.
 */
export type Findable = {
  key: string;
  name: string;
  left_name?: string | null;
  right_name?: string | null;
  /** The one file that has the column, where the filter's own column says so (`FilterColumn`). */
  only?: "left" | "right";
};

/** Every spelling a column answers to, the layout's and each file's own. */
function names(column: Findable): string[] {
  return [column.name, column.left_name, column.right_name].filter(
    (name): name is string => typeof name === "string",
  );
}

/**
 * The columns whose names hold what was typed, nearest match first.
 *
 * Case-insensitive substring, because the user is remembering a name rather
 * than spelling it: `MERid` finds `CustomerID`. Over every spelling the column
 * has, so either pane's header is what the user may type. A name that *starts*
 * with the query comes before one that merely holds it — searching `id` in a
 * file of `customer_id`, `id` and `paid_id` means `id` — and a column is placed
 * by its nearest spelling, since it is one column however the two files write
 * it. Columns matching equally well keep the layout's own order, so the list
 * reads left to right across the grid. Nothing typed offers every column, which
 * is what makes the search usable as a list of the file's columns in its own
 * right.
 *
 * A query that ends in `#` and digits is also read as a name and a number, as
 * the lists show a shared name (`sharedNames`): `cat#2` keeps the second column
 * of each name that holds `cat`, and `cat#`, whose number is not typed yet,
 * keeps every column that holds `cat`. A name that holds the query's own text,
 * `#` and all, is still found by it. `columns` are the whole layout, so the
 * numbers are the ones the lists show.
 */
export function matching<T extends Findable>(columns: readonly T[], query: string): T[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") {
    return [...columns];
  }
  const numbered = /^(.*?)\s*#(\d*)$/.exec(wanted);
  const byNumber = numbered ? numberedAt(columns, numbered[1], numbered[2]) : undefined;
  const at = (column: T): number => {
    const literal = nearest(column, wanted);
    const counted = byNumber?.(column) ?? -1;
    return literal < 0 ? counted : counted < 0 ? literal : Math.min(literal, counted);
  };
  return columns
    .map((column, place) => ({ column, place, at: at(column) }))
    .filter((found) => found.at >= 0)
    .sort((one, other) => one.at - other.at || one.place - other.place)
    .map((found) => found.column);
}

/**
 * How near the front of any of the column's spellings the query falls, and -1
 * where it falls in none of them.
 */
function nearest(column: Findable, wanted: string): number {
  const found = names(column)
    .map((name) => name.toLowerCase().indexOf(wanted))
    .filter((at) => at >= 0);
  return found.length === 0 ? -1 : Math.min(...found);
}

/**
 * For a query read as `name` and `#digits`: how near the front of a column's
 * numbered spelling `name` falls, and -1 where it does not.
 *
 * A column is counted twice, as the filter's `#n` counts it: by its layout
 * name (`sharedNames`) and by the right file's spelling (`rightSpelling`), so
 * `category#2` reaches the second slot whose right file says `category`. With
 * no digits typed yet, every spelling that holds `name` counts.
 */
function numberedAt<T extends Findable>(
  columns: readonly T[],
  name: string,
  digits: string,
): (column: T) => number {
  if (digits === "") {
    return (column) => nearest(column, name);
  }
  const n = Number(digits);
  const byName = sharedByKey(columns);
  const right = columns.flatMap((column) => {
    const spelled = rightSpelling(column);
    return spelled === undefined ? [] : [{ key: column.key, name: spelled }];
  });
  const byRight = sharedByKey(right);
  const hit = (spelled: string | undefined, shared: Shared | undefined): number =>
    spelled !== undefined && shared?.n === n ? spelled.toLowerCase().indexOf(name) : -1;
  return (column) => {
    const found = [
      hit(column.name, byName.get(column.key)),
      hit(rightSpelling(column), byRight.get(column.key)),
    ].filter((at) => at >= 0);
    return found.length === 0 ? -1 : Math.min(...found);
  };
}

/** Which columns stay hidden once one of them has been chosen, and whether the quiet ones come back. */
export type Unhiding = {
  /** The columns hidden by hand, less the one chosen. */
  hidden: string[];
  /** Whether the chosen column is a [[quiet column]], so those have to be shown. */
  quiet: boolean;
};

/**
 * A chosen column brought back, whichever way it was hidden (34).
 *
 * The two ways are separate state — the user hid these by hand, the layout hid
 * those because they had nothing to say (ADR-0023) — and a column can be both,
 * so both are answered at once. A column that is already drawn asks for
 * neither, which is why this is a function of the chosen key rather than a
 * branch at the call site.
 */
export function unhiding(
  hidden: readonly string[],
  quiet: readonly string[],
  key: string,
): Unhiding {
  return {
    hidden: hidden.filter((hiddenKey) => hiddenKey !== key),
    quiet: quiet.includes(key),
  };
}

/**
 * The [[sideways offset]] that puts the chosen column on screen, for both panes.
 *
 * `place` is where the column sits in paint order, pinned run first, which is
 * what the grid draws by. A column inside the pinned run is held at the edge
 * already and the panes do not move for it (ADR-0008); anything after it is
 * measured in the scrolling run's own geometry, past the pinned columns, which
 * is the offset the rails take.
 *
 * The rest is the reveal the [[difference cursor]] uses, for the same reasons:
 * a column already whole on screen does not move the panes, one off the right
 * edge lands flush with that edge, and one wider than the pane is shown at its
 * start.
 */
export function goSideways(
  place: number,
  pinned: number,
  offset: number,
  viewport: number,
  scrolling: Geometry,
): number {
  if (place < pinned) {
    return offset;
  }
  return revealLeft(place - pinned, offset, viewport, scrolling);
}

/**
 * The edge of a pane that the column at drawn place `place` is past, or `null`
 * when some of it shows. The filter's `[` list marks that edge for its lit
 * column, because it does not move the grid while the user writes.
 *
 * `scrollLeft` is the pane's own offset and `viewport` its clipping box, as
 * `goSideways` reads them. A [[pinned column]] never scrolls away, and a
 * column that is not drawn (`place` -1, as a [[hidden column]]) has no edge.
 */
export function offEdge(
  place: number,
  pinned: number,
  scrollLeft: number,
  viewport: number,
  scrolling: Geometry,
): "left" | "right" | null {
  const column = place - pinned;
  if (place < 0 || column < 0) {
    return null;
  }
  const left = scrolling.lefts[column] ?? 0;
  const right = left + (scrolling.widths[column] ?? 0);
  if (right <= scrollLeft) {
    return "left";
  }
  if (left >= scrollLeft + viewport) {
    return "right";
  }
  return null;
}

/**
 * The [[grid selection]] once the user has gone to a column: that column
 * selected, exactly as a plain click on its header selects it (ADR-0039).
 *
 * The flash says where the jump landed and is gone in a second; the selection
 * keeps the column marked while the user reads down it. Being a header click
 * and nothing of its own, it starts over as one does, goes when a cell is
 * clicked as a selected column does, and is where a Shift-click on another
 * header draws its range from. `layout` is the columns' keys in the order they
 * are drawn, which is what that range is taken over.
 */
export function arriving(
  selected: GridSelection,
  key: string,
  layout: readonly string[],
): GridSelection {
  return clickHeader(selected, key, PLAIN, layout);
}

/**
 * Where Down (`step` 1) or Up (-1) takes the keyboard in the list: `at` is the
 * name it is on, -1 the box above the list. Down stops at the last name; Up
 * from the first name goes back to the box, so typing can go on.
 */
export function stepped(at: number, count: number, step: 1 | -1): number {
  return Math.max(-1, Math.min(count - 1, at + step));
}

/**
 * Where Down (`step` 1) or Up (-1) takes the keyboard in a column's ⋮ menu:
 * `at` is the item it is on, -1 none. The menu has no box to go back to, so
 * it wraps, as VS Code's own menus do: Down from the last item goes to the
 * first, and Up from the first to the last.
 */
export function cycled(at: number, count: number, step: 1 | -1): number {
  return at < 0 ? (step === 1 ? 0 : count - 1) : (at + step + count) % count;
}

/**
 * How a list of columns says a column: its spellings, both where the two files
 * spell it differently. Where every spelling is blank (ADR-0030), the column is
 * said by its place: its slot in the layout, counted from 1, hidden and pinned
 * columns included, so the number does not change when the user hides or pins
 * a column. Shared by Go to column and the filter's `[` list, so both say an
 * unnamed column the same way.
 *
 * `shared` is the column's number among the columns that share its name
 * (`sharedNames`). The line draws it faint after the name (`number`), and a
 * screen reader hears it with the name (`said`). A column with no name gets
 * no number: its place already tells it apart.
 */
export function columnLabel(
  spellings: readonly string[],
  place: number,
  shared?: Shared,
): { text: string; unnamed: boolean; number: string | null; said: string } {
  if (spellings.every((name) => name.trim() === "")) {
    const text = `Column ${numeral(place + 1)} (no name)`;
    return { text, unnamed: true, number: null, said: text };
  }
  const text = spellings.join(" / ");
  const number = shared ? numberMark(shared) : null;
  return { text, unnamed: false, number, said: saidWithNumber(text, shared) };
}

/**
 * The spellings a list says a column by (`columnLabel`): the left file's and
 * the right file's where they differ, else the one name.
 */
export function spellingsOf(left: string, right: string | null | undefined): string[] {
  return right !== null && right !== undefined && right !== left ? [left, right] : [left];
}

/**
 * How each column role other than standard is shown and said, on its header's
 * toggle and on its Go to column line: the glyph, and the word that starts the
 * lit toggle's tooltip ("Key: …", "Ignored: …") and the line's words.
 */
export const ROLE_FACE: Record<
  Exclude<Role, "standard">,
  { glyph: "key" | "skip"; word: string }
> = {
  key: { glyph: "key", word: "Key" },
  ignored: { glyph: "skip", word: "Ignored" },
};

/**
 * What one Go to column line says in words, to a screen reader. It says the name (`columnLabel`), then the type or both types.
 * Then it says each change mark as the header's tooltip says it, in the
 * header's order: the counts, why it was not compared, and which file alone
 * has it. Last it says what is in force, in the header's order: the role
 * (`ROLE_FACE`, a key the engine proposed said as proposed, as its faded
 * glyph shows it), pinned, then the sort in the header's words (`sortSaid`).
 */
export function foundSaid(name: string, line: FoundLine): string {
  const { type } = line;
  const head =
    type === null
      ? name
      : typeof type === "string"
        ? `${name}, ${typeLabel(type).title}`
        : `${name}, ${type.left} on the left, ${type.right} on the right`;
  const { counts, notCompared, sided } = line.marks;
  const marks = [
    ...counts.map(markLabel),
    ...(notCompared ? [notCompared] : []),
    ...(sided ? [sidedLabel(sided)] : []),
  ];
  const { role, proposed, pinned, sort } = line.inForce;
  const word = role && ROLE_FACE[role].word;
  const inForce = [
    ...(word ? [proposed ? `Proposed ${word.toLowerCase()}` : word] : []),
    ...(pinned ? ["Pinned"] : []),
    ...(sort ? [`Sorted ${sortSaid(sort)}`] : []),
  ];
  return [head, ...marks, ...inForce].join(". ");
}
