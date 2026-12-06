/**
 * The Columns page's stats table: one row for each column, with Column, Type,
 * Sum, Distinct, Length, Min, Max, Mean, Missing (count, bar, share), Median and
 * Std dev (`TABLE_STATS`), drawn from the rows `columns-stats.ts` makes. One table in a viewer; one for each
 * side of a comparison, placed by column slot, where a slot the side does not
 * have is an empty row and a stat that differs from the other side is marked.
 *
 * A row is drawn again only when what it says changes, so a wide file's table
 * does not redraw every row as each column's stats land.
 */
import type { ColumnType } from "../engine/viewer.ts";
import { element, text, withChanges } from "./dom.ts";
import type { Side } from "../stale.ts";
import type { Stretch } from "./characters.ts";
import {
  NONE,
  TABLE_STATS,
  nameSign,
  statLabel,
  statWords,
  widestMissingCount,
} from "./columns-stats.ts";
import type { MarkedStat, SlotDifference, StatsRow } from "./columns-stats.ts";
import { typeGlyph } from "./type-glyph.ts";
import { spellingLabel } from "./spelling.ts";
import type { Spelling } from "./spelling.ts";

/** A slot with nothing to mark: each of a viewer's rows. */
const SAME: SlotDifference = { kind: "same", marks: {} };

/** The key of the column of names, whose cell is a row's header. */
export const NAME_KEY = "column";

/**
 * The key of each of the table's columns, the column of names first, then
 * `TABLE_STATS`: the layout the page selects by (`selecting.ts`), in order.
 */
export const STAT_KEYS: readonly string[] = [NAME_KEY, ...TABLE_STATS];

/** The table's columns, as its header row says them, in the order of `STAT_KEYS`. */
const HEADINGS = ["Column", ...TABLE_STATS.map(statLabel)];

/** The key of the first stat after the type: its cell says why a row's stats failed, or that they count. */
const FIRST_COUNTED = TABLE_STATS[1]!;

/** The heading of the stat column `key` (`STAT_KEYS`), as the header row says it. */
export function statHeading(key: string): string {
  return HEADINGS[STAT_KEYS.indexOf(key)] ?? "";
}

/**
 * A small bar of a share, `part` from 0 to 1: Missing's in the table, and a
 * common value's in the column details. A share above none shows at least a sliver.
 */
export function shareBar(part: number): HTMLElement {
  const bar = element("i", "statsmissbar");
  bar.style.setProperty("--part", String(part));
  bar.classList.toggle("some", part > 0);
  return bar;
}

/**
 * The cell of the stat `key` (`STAT_KEYS`) in `row`, as Cmd+C copies it: the
 * words the row draws there, from the same functions. A stat with no value
 * (`–`), a stat still counting and a slot the side does not
 * have (`undefined`) give an empty cell. Missing gives its count and its share
 * in one cell (`39,599 (38%)`). A row whose stats failed gives why in its
 * first stat cell after the type, where it is drawn.
 */
export function copyWords(row: StatsRow | undefined, key: string): string {
  if (row === undefined) {
    return "";
  }
  if (key === NAME_KEY) {
    return row.name;
  }
  if (!WRITTEN_STATS.has(key)) {
    return "";
  }
  // The type is known before the stats are counted, and when they fail.
  if (key !== "type" && (row.counting || row.failed !== undefined)) {
    return key === FIRST_COUNTED ? (row.failed ?? "") : "";
  }
  const { words, share } = statWords(row, key as MarkedStat);
  return words === NONE ? "" : share === undefined ? words : `${words} (${share})`;
}

/**
 * What assistive technology says when the active cell moves to the stat `key`
 * of `row`: the file column, the stat's heading and the value, and in a
 * comparison (`side`) which file's table it is in, as `matchSaid` says a side.
 * A cell with no value says `empty`.
 */
export function cellSays(row: StatsRow, key: string, side: Side | undefined): string {
  const named = side === undefined ? row.name : `${row.name} ${side}`;
  return [named, statHeading(key), copyWords(row, key) || "empty"].join(", ");
}

/**
 * What assistive technology says when the active cell moves to the stat `key`
 * in the empty row of `side`, whose file does not have the column: the column
 * as the other file's `row` names it, the side, the stat's heading, and the
 * one file that has the column (`file`).
 */
export function absentSays(row: StatsRow, key: string, side: Side, file: string): string {
  return [`${row.name} ${side}`, statHeading(key), `Only in ${file}`].join(", ");
}

/** The stat columns whose cell writes a stat (`statWords`): all but the name. */
const WRITTEN_STATS: ReadonlySet<string> = new Set(TABLE_STATS);

/** The headings set at the left, as a text is: the name and the type. The rest are set at the right, over their numbers. */
const TEXT_HEADINGS: ReadonlySet<string> = new Set(["Column", "Type"]);

/**
 * A stats table. `name` is the table's accessible name, and `side` the file it
 * is of (a viewer's is `left`). `nameCard` gives a
 * column's name its [[hover card]], which says the whole name where the cell
 * cuts it, and `caseCard` gives the mark *Aa* its card, which says both names.
 *
 * Each header cell holds its stat's key (`STAT_KEYS`) in `data-key`, and so
 * does each cell of a row. Each body row holds its place in the table in
 * `data-at`, and the key of its file column in `data-column`. The page that
 * holds the table reads these to select a cell.
 */
export class StatsTable {
  readonly element: HTMLTableElement = document.createElement("table");
  readonly #body: HTMLTableSectionElement = document.createElement("tbody");
  readonly #nameCard: (named: HTMLElement) => void;
  readonly #caseCard: (mark: HTMLElement, spelled: Spelling) => void;
  /**
   * The file that the table shows. In a stat that changed, the table marks the
   * changed characters of this file's text.
   */
  readonly #side: Side;
  /** Each column's row as drawn, and what it said when it was drawn. */
  readonly #drawn = new Map<string, { row: HTMLTableRowElement; said: string }>();
  /** The header row's cells, one for each stat column, in the order of `STAT_KEYS`. */
  readonly headings: readonly HTMLElement[];

  constructor(
    name: string,
    side: Side,
    nameCard: (named: HTMLElement) => void,
    caseCard: (mark: HTMLElement, spelled: Spelling) => void,
  ) {
    this.#nameCard = nameCard;
    this.#caseCard = caseCard;
    this.#side = side;
    this.element.className = "statstable";
    this.element.setAttribute("aria-label", name);
    // A grid, as a pane's is: the page selects its cells, and the table points a
    // screen reader at the active one (`aria-activedescendant`).
    this.element.setAttribute("role", "grid");
    const head = document.createElement("thead");
    const line = document.createElement("tr");
    this.headings = HEADINGS.map((heading, at) => {
      const cell = text("th", "", heading);
      cell.dataset.key = STAT_KEYS[at];
      cell.setAttribute("scope", "col");
      // A number's header is right-aligned, over its numbers.
      cell.classList.toggle("statsnumber", !TEXT_HEADINGS.has(heading));
      return cell;
    });
    line.append(...this.headings);
    head.append(line);
    this.element.append(head, this.#body);
  }

  /** Remove the widths that `widen` set, so each stat column is as wide as its own text needs. */
  unwiden(): void {
    for (const heading of this.headings) {
      heading.style.minWidth = "";
    }
  }

  /** The body rows as drawn, in the table's order: a row's place is its index here. */
  rows(): HTMLTableRowElement[] {
    return Array.from(this.#body.children) as HTMLTableRowElement[];
  }

  /**
   * Each stat column's width in pixels, in the order of the header row. After
   * `unwiden`, this is the width that the column's own text needs.
   */
  widths(): number[] {
    return this.headings.map((heading) => heading.getBoundingClientRect().width);
  }

  /**
   * Make each stat column at least as wide as `widths` says, in the order of
   * the header row. A comparison gives its two tables the wider of each
   * column's two natural widths, so a stat is at the same x on both sides.
   */
  widen(widths: readonly number[]): void {
    this.headings.forEach((heading, at) => {
      heading.style.minWidth = `${Math.ceil(widths[at] ?? 0)}px`;
    });
  }

  /**
   * Draw `rows` in order: `undefined` is a slot this side does not have, an
   * empty row. `slots` says, at the same place, what each slot of a
   * comparison is and which of its stats to mark; a viewer gives none.
   */
  draw(rows: readonly (StatsRow | undefined)[], slots: readonly SlotDifference[] = []): void {
    // One slot for the table's counts, as wide as its widest count drawn under each (style.css),
    // set once here, not measured for each row.
    this.element.style.setProperty("--miss-widest", JSON.stringify(widestMissingCount(rows)));
    const kept = new Map<string, { row: HTMLTableRowElement; said: string }>();
    const drawn = rows.map((row, at) => {
      if (row === undefined) {
        // A slot this side does not have: its cells can still take the selection.
        const empty = document.createElement("tr");
        empty.className = "statsabsent";
        empty.dataset.at = String(at);
        for (const _ of HEADINGS) {
          empty.append(document.createElement("td"));
        }
        return empty;
      }
      const slot = slots[at] ?? SAME;
      // All the slot says is in the key, so a kept row is one drawn from the same.
      const said = JSON.stringify([row, slot]);
      const held = this.#drawn.get(row.key);
      const one = held?.said === said ? held.row : this.#row(row, slot);
      // Set on a kept row too: a pin on the Rows page moves the rows.
      one.dataset.at = String(at);
      kept.set(row.key, { row: one, said });
      return one;
    });
    this.#drawn.clear();
    for (const [key, held] of kept) {
      this.#drawn.set(key, held);
    }
    this.#body.replaceChildren(...drawn);
  }

  #row(row: StatsRow, slot: SlotDifference): HTMLTableRowElement {
    const line = document.createElement("tr");
    line.classList.toggle("hidden", row.hidden);
    line.setAttribute("aria-busy", String(row.counting));
    line.dataset.column = row.key;
    // A column only one file has reads as an orphan row (ADR-0105).
    line.classList.toggle("statsorphan", slot.kind === "added" || slot.kind === "removed");
    const mark = (cell: HTMLElement, stat: MarkedStat): HTMLElement => {
      const weight = slot.marks[stat]?.weight;
      if (weight === "changed") {
        cell.classList.add("differs");
        cell.title = "Not the same in the other file";
      } else if (weight === "minor") {
        // An ignored column's stat: the one shared wave, no box (style.css,
        // `minorstat`), and no hover text, as the Rows page's unimportant cell.
        cell.classList.add("minorstat");
      }
      return cell;
    };
    /**
     * The characters of `stat`'s text that changed on this side, where its
     * mark has them: of its text, or of Missing's share (`shareStretches`).
     */
    const changed = (
      stat: MarkedStat,
      text: "stretches" | "shareStretches" = "stretches",
    ): Stretch[] | undefined => slot.marks[stat]?.[text]?.[this.#side];
    /** Whether `stat` is not the same in the other file, and not only minor. */
    const isChanged = (stat: MarkedStat): boolean => slot.marks[stat]?.weight === "changed";
    /** What `stat`'s cell writes (`statWords`). */
    const written = (stat: MarkedStat): string => statWords(row, stat).words;
    /** The row's cells, each with the key of its stat column, in order from `from`. */
    const cells = (from: number, ...each: HTMLElement[]): HTMLElement[] => {
      each.forEach((cell, at) => (cell.dataset.key = STAT_KEYS[from + at]));
      return each;
    };

    // The name is cut with `…` at 240px; its hover card says it in full.
    const name = element("td", "statscolumn");
    // The row mark: a slot with a stat that differs (ADR-0096).
    name.classList.toggle("rowmark", slot.kind === "changed");
    const shown = element("div", "statsname");
    // `+` or `−` before the name of a column only one file has, so it reads without colour.
    const sign = nameSign(slot.kind);
    if (sign) {
      shown.append(text("span", "statssign", `${sign} `));
    }
    const named = text("span", "statsnamed", row.name);
    this.#nameCard(named);
    shown.append(named);
    if (row.hidden) {
      shown.append(text("span", "statshidden", " · hidden"));
    }
    if (slot.spelled) {
      // The two files spell the name differently, only in case. Read as an image, with both names.
      const mark = text("span", "statscase", "Aa");
      mark.setAttribute("role", "img");
      mark.setAttribute("aria-label", spellingLabel(slot.spelled));
      this.#caseCard(mark, slot.spelled);
      shown.append(mark);
    }
    name.append(shown);
    line.append(
      ...cells(
        0,
        name,
        mark(typeCell(row.type, written("type"), changed("type"), isChanged("type")), "type"),
      ),
    );

    if (row.counting) {
      line.append(
        ...cells(
          2,
          text("td", "statscounting", "counting…"),
          ...HEADINGS.slice(3).map(() => {
            const cell = document.createElement("td");
            cell.append(element("span", "statspend"));
            return cell;
          }),
        ),
      );
      return line;
    }
    if (row.failed !== undefined) {
      // One cell across the stats, from the Missing cell.
      const failed = text("td", "statsrowfailed", row.failed);
      failed.setAttribute("colspan", String(HEADINGS.length - 2));
      line.append(...cells(2, failed));
      return line;
    }

    const missing = document.createElement("td");
    const missingSaid = statWords(row, "missing");
    // Missing is its count, a small bar and its share: three slots in one cell.
    if (row.missing && missingSaid.share !== undefined) {
      const said = element("span", "statsmissing");
      said.append(
        withChanges(
          element("span", "statsmisscount"),
          missingSaid.words,
          changed("missing"),
          isChanged("missing"),
        ),
        shareBar(row.missing.part),
        withChanges(
          element("span", "statstableshare statsmissshare"),
          missingSaid.share,
          changed("missing", "shareStretches"),
          isChanged("missing") && slot.marks.missing?.shareChanged === true,
        ),
      );
      missing.append(said);
    }
    line.append(
      ...cells(
        2,
        ...TABLE_STATS.slice(1).map((stat) =>
          mark(
            stat === "missing"
              ? missing
              : said("statsnumber", written(stat), isChanged(stat), changed(stat)),
            stat,
          ),
        ),
      ),
    );
    return line;
  }
}

/**
 * A cell that says `words`, muted where the stat has none (`NONE`), with its
 * changed characters marked, or all of it where it `changed` whole. `NONE` is
 * not a value's text, so it is never marked.
 */
function said(
  className: string,
  words: string,
  changed: boolean,
  stretches: readonly Stretch[] | undefined,
): HTMLElement {
  const none = words === NONE;
  const cell = withChanges(element("td", className), words, stretches, changed && !none);
  cell.classList.toggle("none", none);
  return cell;
}

/** The type column's cell: the type's glyph, then its word with its changes marked. */
function typeCell(
  type: ColumnType,
  words: string,
  stretches: readonly Stretch[] | undefined,
  changed: boolean,
): HTMLElement {
  const cell = element("td", "statstypeword");
  const glyph = typeGlyph(type);
  if (glyph) {
    cell.append(glyph);
  }
  return withChanges(cell, words, stretches, changed);
}
