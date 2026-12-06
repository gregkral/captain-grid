/**
 * The [[column details]] of the Columns page: the panel under its tables that
 * shows the [[column stats]] of the selected column, in groups. One panel for
 * the viewer and the comparison (parity): a comparison has a value column for
 * each file, and marks a stat that differs as the table does (`≠`, its
 * side's fill and border, and its changed characters in its side's ink and bold).
 *
 * The panel is one frame of one height (ADR-0111): a head, then the groups in
 * one line, each at its fixed width (`style.css`), which scrolls sideways in a
 * narrow tab and does not wrap. A comparison's panel has one more line, for
 * the names of the two files. Each group is there in each state: while the
 * column counts, or where its stats failed, the groups are empty, and the
 * first group is empty at its width. A value longer than its group is cut
 * with `…`; its hover text says all of it.
 *
 * The panel is a region named for its column. Its text can be selected, so a
 * user can copy one value, all of it where it is cut. `columns-view.ts` decides when it shows and what
 * it shows; this draws it.
 *
 * A bar of a histogram, a common value and the far values are links to the
 * rows (ADR-0109): each hands its conditions (`RowsLink`) to the page, which
 * adds them to the filter and opens the Rows page. The panel has no Tab stop
 * (ADR-0089): its controls are for the pointer, and a press on one leaves the
 * focus on the stats table.
 */
import type { Side } from "../stale.ts";
import {
  WARNING_GLYPH,
  button,
  closeButton,
  element,
  glyphIcon,
  text,
  withChanges,
} from "./dom.ts";
import { numeral } from "./numeral.ts";
import { typeLabel } from "./viewer.ts";
import { shareBar } from "./stats-table.ts";
import {
  NONE,
  barLink,
  detailsPlan,
  edge,
  firstRow,
  hangs,
  mirroredFarLinks,
  mirroredHistogram,
  notesCount,
  notesGroup,
  statLabel,
  statWords,
  valueLink,
} from "./columns-stats.ts";
import type {
  DetailGroup,
  DetailsPicture,
  FarWay,
  HistogramHalf,
  MarkedStat,
  NoteSaid,
  RowsLink,
  SlotDifference,
  StatMark,
  StatsRow,
  ValueLine,
  ValuesGroup,
  ValuesSaid,
} from "./columns-stats.ts";

/** What the panel shows: the selected column on each side the tab has. */
export type DetailsOf = {
  /** The sides the tab has, left first: a viewer's one (`left`), or a comparison's two. */
  sides: readonly Side[];
  /** The column's row on each side, `undefined` on a side whose file does not have it. */
  rows: Partial<Record<Side, StatsRow>>;
  /** A comparison's slot: what it is, and its stats that differ. A viewer gives none. */
  slot?: SlotDifference;
  /** The name of the file of each side, which a comparison's value columns say. */
  files: Record<Side, string>;
};

/** A histogram's bars, in the SVG's own units. */
const BARS_WIDTH = 280;
const BARS_HEIGHT = 48;
const SVG = "http://www.w3.org/2000/svg";

/**
 * The panel. `close` is its ✕: the page closes it. `show` gets the
 * conditions of a link to the rows.
 */
export class ColumnDetails {
  readonly element: HTMLElement = element("section", "columnsdetails");
  readonly #head: HTMLElement = element("div", "detailshead");
  readonly #groups: HTMLElement = element("div", "detailsgroups");
  readonly #close: HTMLButtonElement;
  readonly #show: (link: RowsLink) => void;
  /**
   * What the last draw drew. The same again is not drawn again, so a link under
   * the pointer keeps its hover while the other columns are counted.
   */
  #drawn = "";

  constructor(close: () => void, show: (link: RowsLink) => void) {
    this.element.setAttribute("role", "region");
    this.#close = closeButton("detailsclose", "Close the details", close);
    this.#close.title = "Close (Esc)";
    this.#close.tabIndex = -1;
    this.#show = show;
    this.element.append(this.#head, this.#groups);
    this.element.hidden = true;
    // A press on a control does its work on the click, and the focus stays on the stats table.
    this.element.addEventListener("mousedown", (event) => {
      if ((event.target as Element).closest("button, .detailschart")) {
        event.preventDefault();
      }
    });
  }

  /** Draw the details of `of`, or hide the panel for nothing. */
  draw(of: DetailsOf | undefined): void {
    const shown = of && firstRow(of);
    this.element.hidden = of === undefined || shown === undefined;
    if (of === undefined || shown === undefined) {
      this.#drawn = "";
      return;
    }
    const drawn = JSON.stringify(of);
    if (drawn === this.#drawn) {
      return;
    }
    this.#drawn = drawn;
    this.element.setAttribute("aria-label", `Details of the column ${shown.name}`);
    // A comparison's frame is one line higher, for the names of the two files.
    this.element.classList.toggle("twofiles", of.sides.length > 1);
    const notes = notesGroup(of);
    this.#head.replaceChildren(...head(of, shown), ...this.#notesCount(notes.length), this.#close);
    // The groups in one order (`detailsPlan`): the picture, the counts, the range, a number's values, the notes.
    const plan = detailsPlan(of);
    const picture = this.#picture(of, plan.picture, this.#show);
    picture.classList.add("detailspicture");
    const values = plan.values === undefined ? [] : [valuesDrawn(of, plan.values, this.#show)];
    values.forEach((drawn) => drawn.classList.add("detailsvaluesgroup"));
    this.#groups.replaceChildren(
      picture,
      ...statGroups(of, plan.groups),
      ...values,
      ...notesDrawn(of, notes, this.#show),
    );
  }

  /**
   * The head's count of the notes (`notesCount`), with the warning sign, or
   * nothing where there are none. A click scrolls the groups to their end, so
   * the Notes group, the last, is in view in a narrow tab. It is for the
   * pointer, with no Tab stop (ADR-0089).
   */
  #notesCount(count: number): HTMLElement[] {
    const said = notesCount(count);
    if (said === undefined) {
      return [];
    }
    const press = button("", "detailscount", () => {
      this.#groups.scrollLeft = this.#groups.scrollWidth - this.#groups.clientWidth;
    });
    press.append(glyphIcon(WARNING_GLYPH), said);
    press.title = "Show the notes";
    press.tabIndex = -1;
    return [text("span", "detailsmuted", "·"), press];
  }

  /**
   * The first group, the picture of the column: the histogram, or the most
   * common values; then the words of a side that has neither. Empty, at its
   * width, while the column counts or where its stats failed.
   */
  #picture(
    of: DetailsOf,
    picture: DetailsPicture | undefined,
    show: (link: RowsLink) => void,
  ): HTMLElement {
    if (picture === undefined) {
      return element("div", "detailsgroup");
    }
    const said = picture.said.map((one) => saidDrawn(of, one));
    return "values" in picture
      ? valuesDrawn(of, picture.values, show, said)
      : (this.#distribution(of, show, said) ?? group("Distribution", ...said));
  }

  /**
   * The histogram (`mirroredHistogram`): a viewer's one, or a comparison's two
   * mirrored, the left file's bars up and the right file's down. Where the two
   * have the same edges, one axis is under both; else each half has its own.
   * The title says which file is up and which is down, with each file's square.
   * `after` goes under the histogram.
   */
  #distribution(
    of: DetailsOf,
    show: (link: RowsLink) => void,
    after: HTMLElement[],
  ): HTMLElement | undefined {
    const mirrored = mirroredHistogram(of, BARS_WIDTH, BARS_HEIGHT);
    if (mirrored === undefined) {
      return undefined;
    }
    const { shared, halves } = mirrored;
    const drawn = element("div", "detailsdistribution");
    // A viewer's histogram is 5 lines less its axis; each half of a comparison's is 3 lines.
    drawn.classList.toggle("mirrored", of.sides.length > 1);
    drawn.classList.toggle("shared", shared);
    for (const half of halves) {
      const beside = shared ? halves.find((other) => other !== half)?.row : undefined;
      drawn.append(this.#chart(of, half, beside, show));
      if (!shared) {
        drawn.append(axis({ ...of, rows: { [half.side]: half.row } }, half.row, show));
      }
    }
    if (shared) {
      drawn.append(axis(of, halves[0]!.row, show));
    }
    const title = text("h3", "", "Distribution");
    if (of.sides.length > 1) {
      const ways = halves.map(({ side }) => {
        const way = element("span", "");
        way.append(fileSquare(side), `${of.files[side]} ${side === of.sides[0] ? "up" : "down"}`);
        return way;
      });
      const aside = element("span", "detailsaside");
      aside.append(...ways.flatMap((way) => [" · ", way]));
      title.append(aside);
    }
    return group(title, drawn, ...after);
  }

  /**
   * One half of the histogram: its bars, which stand on the axis, or hang from
   * it for the right file of a comparison. A click on a bar shows its rows;
   * `beside` is the other file's row where the two share their edges.
   */
  #chart(
    of: DetailsOf,
    { side, row, bars }: HistogramHalf,
    beside: StatsRow | undefined,
    show: (link: RowsLink) => void,
  ): HTMLElement {
    const chart = element("div", "detailschart");
    chart.setAttribute("role", "group");
    const where = of.sides.length > 1 ? ` in ${of.files[side]}` : "";
    chart.setAttribute("aria-label", `Histogram of ${row.name}${where}`);
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", hangs(of.sides, side) ? "detailsbars hanging" : "detailsbars");
    svg.setAttribute("viewBox", `0 0 ${BARS_WIDTH} ${BARS_HEIGHT}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    bars.forEach((bar, at) => {
      const rect = document.createElementNS(SVG, "rect");
      const title = document.createElementNS(SVG, "title");
      title.textContent = bar.title;
      rect.setAttribute("x", String(bar.x));
      rect.setAttribute("y", String(bar.y));
      rect.setAttribute("width", String(Math.max(bar.width - 1, 1)));
      rect.setAttribute("height", String(bar.height));
      rect.append(title);
      rect.addEventListener("click", () => {
        const link = barLink(row, at, beside);
        if (link !== undefined) {
          show(link);
        }
      });
      svg.append(rect);
    });
    chart.append(svg as unknown as HTMLElement);
    return chart;
  }
}

/**
 * A histogram's axis: the two ends of `row`'s binned range, and each link to
 * the far values at the end where they are (`mirroredFarLinks` of `of`):
 * `‹ 1 far below` before the low end, `3 far above ›` after the high end. A
 * comparison's link of one file has that file's square.
 */
function axis(of: DetailsOf, row: StatsRow, show: (link: RowsLink) => void): HTMLElement {
  const fars = mirroredFarLinks(of);
  const end = (way: FarWay, said: string): HTMLElement => {
    const drawn = element("span", "detailsend");
    const links = fars
      .filter((far) => far.way === way)
      .flatMap((far) => {
        const link = linkButton(far.label, far.title, far.conditions, show, "detailslink warn");
        return far.side === undefined ? [link] : [fileSquare(far.side), link];
      });
    const value = text("span", "", said);
    drawn.append(...(way === "below" ? [...links, value] : [value, ...links]));
    return drawn;
  };
  const edges = row.histogram?.edges ?? [];
  const ends = element("div", "detailsends");
  ends.append(end("below", edge(edges[0])), end("above", edge(edges.at(-1))));
  return ends;
}

/** The square of a comparison's file on `side`: the colour its changes are marked in. */
function fileSquare(side: Side): HTMLElement {
  const square = element("span", `detailssquare ${side}`);
  square.setAttribute("aria-hidden", "true");
  return square;
}

/** A link to the rows: a button that hands `link` on, and takes no Tab stop. */
function linkButton(
  label: string,
  title: string,
  link: RowsLink,
  show: (link: RowsLink) => void,
  className = "detailslink",
): HTMLButtonElement {
  const press = button(label, className, () => show(link));
  press.title = title;
  press.tabIndex = -1;
  return press;
}

/**
 * The Notes group (`notesGroup`), the last: what stands out in the column,
 * each note once, or after its file's square and name where the two files do
 * not have the same. Each note is a line with the warning sign, with no fill
 * and no stripe (ADR-0111). The count that starts a note of far values is a
 * link to their rows. Notes that need more lines than the group has scroll
 * down in it (`group`).
 */
function notesDrawn(
  of: DetailsOf,
  notes: readonly NoteSaid[],
  show: (link: RowsLink) => void,
): HTMLElement[] {
  if (notes.length === 0) {
    return [];
  }
  const drawn = group(
    "Notes",
    ...notes.map(({ side, words, link }) => {
      const note = element("p", "detailsnote");
      const said = element("span", "");
      if (side !== undefined) {
        const file = element("b", "");
        file.append(fileSquare(side), `${of.files[side]}:`);
        said.append(file, " ");
      }
      if (link === undefined) {
        said.append(words);
      } else {
        // The note's words start with its count, the link.
        said.append(linkButton(link.said, link.title, link.conditions, show), link.rest);
      }
      note.append(glyphIcon(WARNING_GLYPH), said);
      return note;
    }),
  );
  drawn.classList.add("detailsnotes");
  return [drawn];
}

/** The head: the column's name, its type, and the rows counted in each file. */
function head(of: DetailsOf, shown: StatsRow): HTMLElement[] {
  const said = [text("b", "detailsname", shown.name)];
  // A comparison's two names, where the two files call the column differently.
  const named = new Set(of.sides.flatMap((side) => of.rows[side]?.name ?? []));
  for (const other of [...named].slice(1)) {
    said.push(text("span", "detailsmuted", "·"), text("b", "detailsname", other));
  }
  // What a text reads as: the first file's that has a type to say.
  const reads = of.sides.map((side) => of.rows[side]?.readsAs).find(Boolean);
  const type = typeLabel(shown.type).label;
  said.push(text("span", "detailsmuted", `· ${type}${reads ? ` · reads as ${reads}` : ""}`));
  for (const side of of.sides) {
    const row = of.rows[side];
    const file = of.sides.length > 1 ? `${of.files[side]} ` : "";
    if (row?.failed !== undefined) {
      said.push(text("span", "detailsfailed", `· ${file}${row.failed}`));
    } else if (row?.counting) {
      said.push(text("span", "detailsmuted", `· ${file}counting…`));
    } else if (row?.rows !== undefined) {
      const rows = `${numeral(row.rows)} ${row.rows === 1 ? "row" : "rows"}`;
      said.push(text("span", "detailsmuted", `· ${file}${rows}`));
    }
  }
  return said;
}

/**
 * A group: its title (a heading, or its words) over what it holds, in a body
 * of the group's lines that scrolls down where it holds more.
 */
function group(title: string | HTMLElement, ...held: HTMLElement[]): HTMLElement {
  const drawn = element("div", "detailsgroup");
  const body = element("div", "detailsgroupbody");
  body.append(...held);
  drawn.append(typeof title === "string" ? text("h3", "", title) : title, body);
  return drawn;
}

/** The classes of each kind of group of stats, which give it its width (`style.css`). */
const GROUP_CLASSES: Record<DetailGroup["kind"], string[]> = {
  counts: ["detailscounts"],
  range: ["detailsrange"],
  // A text's order is wider, for its long values.
  order: ["detailsrange", "textorder"],
};

/**
 * The groups of stats for the column's type (`detailGroups`), one value
 * column for each side: the counts, then the range, each at the width of its kind.
 */
function statGroups(of: DetailsOf, groups: readonly DetailGroup[]): HTMLElement[] {
  return groups.map(({ title, stats, kind }) => {
    const drawn = group(
      title,
      groupTable(
        of,
        stats.map((stat) => statLine(of, stat)),
      ),
    );
    drawn.classList.add(...GROUP_CLASSES[kind]);
    return drawn;
  });
}

/**
 * A group's table of `lines`, under the two files' names in a comparison:
 * each with its file's square, cut from its left where it is long, so that
 * the end of the name shows. A list of values has the class `valuelist`:
 * its value names take the room its shares leave.
 */
function groupTable(of: DetailsOf, lines: HTMLElement[], className = "detailstats"): HTMLElement {
  const table = element("table", className);
  if (of.sides.length > 1) {
    const line = document.createElement("tr");
    line.append(
      element("th", ""),
      element("th", ""),
      ...of.sides.map((side) => {
        const name = element("th", "detailsfile");
        const cut = element("span", "detailsfilename");
        cut.append(text("bdi", "", of.files[side]));
        name.append(fileSquare(side), cut);
        name.title = of.files[side];
        return name;
      }),
    );
    const thead = document.createElement("thead");
    thead.append(line);
    table.append(thead);
  }
  const body = document.createElement("tbody");
  body.append(...lines);
  table.append(body);
  return table;
}

/** The `≠` cell of a comparison's line: the mark where the two files differ. */
function differsCell(differs: boolean): HTMLElement {
  const cell = text("td", "detailsneq", differs ? "≠" : "");
  if (differs) {
    cell.title = "Not the same in the other file";
  }
  return cell;
}

/** Words of a group where it has no list: once, or after the name of the file they are of. */
function saidDrawn(of: DetailsOf, { side, words }: ValuesSaid): HTMLElement {
  return text("div", "detailsmuted", side ? `${of.files[side]}: ${words}` : words);
}

/**
 * The Values group (`valuesGroup`): the most common values, each with its
 * share of all rows and a bar on each side, or the words that say why there
 * is no list. `after` goes under them.
 */
function valuesDrawn(
  of: DetailsOf,
  values: ValuesGroup,
  show: (link: RowsLink) => void,
  after: HTMLElement[] = [],
): HTMLElement {
  if ("said" in values) {
    return group(values.title, ...values.said.map((said) => saidDrawn(of, said)), ...after);
  }
  const title = text("h3", "", values.title);
  title.append(text("span", "detailsaside", " · part of all rows"));
  // A comparison's lines that are more than the group has scroll down in it, under the files' names.
  return group(
    title,
    groupTable(
      of,
      values.lines.map((line) => valueRow(of, line, show)),
      "detailstats valuelist",
    ),
    ...after,
  );
}

/**
 * One common value's table row (`ValueLine` drawn): the value, a link to its
 * rows where the filter can say it, `≠` in a comparison, and each side's share.
 */
function valueRow(
  of: DetailsOf,
  { value, differs, cells }: ValueLine,
  show: (link: RowsLink) => void,
): HTMLElement {
  const line = document.createElement("tr");
  const label = element("th", value === "" ? "detailsvaluename detailsempty" : "detailsvaluename");
  // The row of a file that lists the value: its type is the one the value is read at.
  const lists = of.sides.find((side) => {
    const cell = cells[side];
    return cell !== undefined && "share" in cell;
  });
  const row = lists === undefined ? undefined : of.rows[lists];
  const link = row === undefined ? undefined : valueLink(row, value);
  const said = value || "(empty)";
  label.append(link === undefined ? said : linkButton(said, `${said}: show its rows`, link, show));
  label.title = value;
  label.setAttribute("scope", "row");
  line.append(label);
  if (of.sides.length > 1) {
    line.append(differsCell(differs));
  }
  for (const side of of.sides) {
    const cell = element("td", `detailsvalue ${side}`);
    const said = cells[side];
    if (said !== undefined && "absent" in said) {
      cell.append(text("span", "detailsmuted", said.absent));
    } else if (said !== undefined) {
      const share = element("span", "detailsshare");
      const words = said.tag ? `${said.share} ${said.tag}` : said.share;
      share.append(shareBar(said.part), text("span", "detailssharewords", words));
      // An ignored column's values that differ are drawn minor, as its stats are.
      const weight = differs ? (of.slot?.values ?? "changed") : undefined;
      cell.classList.toggle("differs", weight === "changed");
      cell.classList.toggle("minorstat", weight === "minor");
      // A line's share has no characters marked: it changed whole.
      share.classList.toggle("wholechange", weight === "changed");
      cell.append(share);
      cell.title = share.textContent ?? "";
    }
    line.append(cell);
  }
  return line;
}

/** One stat's line: its name, `≠` in a comparison where it differs, and its value on each side. */
function statLine(of: DetailsOf, stat: MarkedStat): HTMLElement {
  const line = document.createElement("tr");
  const label = text("th", "", statLabel(stat));
  label.setAttribute("scope", "row");
  line.append(label);
  const mark = of.slot?.marks[stat];
  if (of.sides.length > 1) {
    line.append(differsCell(mark !== undefined));
  }
  for (const side of of.sides) {
    const row = of.rows[side];
    const cell = element("td", `detailsvalue ${side}`);
    // A row whose stats failed has no values: the head says why.
    if (row !== undefined && row.failed === undefined) {
      const value = element("span", "");
      value.append(...valueDrawn(row, stat, mark, side));
      cell.classList.toggle("differs", mark?.weight === "changed");
      cell.classList.toggle("minorstat", mark?.weight === "minor");
      cell.append(value);
      // A value cut with `…` says all of it in its hover text.
      cell.title = value.textContent ?? "";
    }
    line.append(cell);
  }
  return line;
}

/**
 * A stat's value as the table writes it (`statWords`): Missing as its count
 * and its share. Each text that changed is marked as the table marks it.
 */
function valueDrawn(
  row: StatsRow,
  stat: MarkedStat,
  mark: StatMark | undefined,
  side: Side,
): (HTMLElement | string)[] {
  if (row.counting && stat !== "type") {
    return ["…"];
  }
  const { words, share } = statWords(row, stat);
  if (words === NONE) {
    return [text("span", "detailsmuted", NONE)];
  }
  const changed = mark?.weight === "changed";
  const drawn = withChanges(element("span", ""), words, mark?.stretches?.[side], changed);
  return share === undefined
    ? [drawn]
    : [
        drawn,
        " · ",
        withChanges(
          element("span", ""),
          share,
          mark?.shareStretches?.[side],
          changed && mark.shareChanged === true,
        ),
      ];
}
