/**
 * The few ways the tab builds an element, shared by the grid and the parts of
 * its bar drawn in modules of their own (`filter-bar.ts`).
 */

import type { ColumnType } from "../engine/viewer.ts";
import type { Stretch } from "./characters.ts";
import { statusSign } from "./entries.ts";
import { columnLabel } from "./finding.ts";
import type { PaneSide, Toward } from "./grid.ts";
import {
  EDGES,
  blockEdges,
  pickedCell,
  pickedColumn,
  ringedCell,
  type Edge,
  type GridSelection,
  type RowAt,
} from "./selecting.ts";
import type { Shared } from "./shared-names.ts";
import { sidedLabel, type SidedStatus } from "./summary.ts";
import { typeLabel } from "./viewer.ts";

/**
 * A cell's sides `edges` as the classes `prefix-top`, `prefix-bottom` and so
 * on. Each side is a class of its own, so the CSS draws each side alone.
 */
export function sideClasses(cell: HTMLElement, prefix: string, edges: readonly Edge[]): void {
  for (const edge of EDGES) {
    cell.classList.toggle(`${prefix}-${edge}`, edges.includes(edge));
  }
}

/**
 * One cell, marked with what the [[grid selection]] `selected` holds of it: its
 * column selected, the cell in the block, the ringed cell, and the block's
 * outside edges. `at` is where its row stands in `order`, and `side` is the pane
 * or the table it is in. The grid's cells and the Columns page's are marked by
 * this one rule, so one set of CSS rules draws both.
 */
export function markCell(
  cell: HTMLElement,
  selected: GridSelection,
  at: RowAt,
  column: string,
  side: PaneSide,
  order: string,
): void {
  cell.classList.toggle("picked", pickedColumn(selected, column));
  cell.classList.toggle("inblock", pickedCell(selected, at, column, side, order));
  cell.classList.toggle("ringed", ringedCell(selected, at.alignment, column, side));
  sideClasses(cell, "edge", blockEdges(selected, at, column, side, order));
}

/** The cell each grid points at now, so the next point takes its id back. */
const pointedCells = new WeakMap<HTMLElement, HTMLElement>();

/**
 * Point `grid` at its active cell `cell` (`aria-activedescendant`), which a
 * screen reader then reads as the focus, as the grid does on both pages. The
 * cell takes the id `id`, which holds its row and column, so it changes as the
 * cell does and the reader says the new one. Only the active cell has an id:
 * the cell pointed at before gives its id back. With no `cell` drawn, the grid
 * points at nothing and takes the focus ring itself (`unpointed`).
 */
export function pointToActive(grid: HTMLElement, cell: HTMLElement | undefined, id: string): void {
  const before = pointedCells.get(grid);
  if (before !== undefined && before !== cell) {
    before.removeAttribute("id");
  }
  grid.classList.toggle("unpointed", cell === undefined);
  if (cell === undefined) {
    pointedCells.delete(grid);
    grid.removeAttribute("aria-activedescendant");
    return;
  }
  pointedCells.set(grid, cell);
  cell.id = id;
  if (grid.getAttribute("aria-activedescendant") !== id) {
    grid.setAttribute("aria-activedescendant", id);
  }
}

export function element(tag: string, className: string): HTMLElement {
  const held = document.createElement(tag);
  held.className = className;
  return held;
}

export function text(tag: string, className: string, content: string): HTMLElement {
  const held = element(tag, className);
  held.textContent = content;
  return held;
}

/**
 * One stretch of a changed text, as a changed grid cell and a changed stat of
 * the Columns page draw it: a changed stretch in the side's ink and bold (`edit`),
 * the rest as it stands. A changed stretch with no text (where the other side has
 * characters) draws nothing: only the value peek marks that gap (ADR-0110).
 */
export function stretchPiece(each: Stretch): HTMLElement | string {
  return each.changed && each.text ? text("span", "edit", each.text) : each.text;
}

/**
 * `holder` with `words` appended: with the characters that changed marked as
 * a changed grid cell draws them, where `stretches` gives them. A text that
 * `changed` with no `stretches` (the character diff left it whole) is marked
 * all through (`wholechange`). Copy reads the words, not these (`copyWords`).
 */
export function withChanges(
  holder: HTMLElement,
  words: string,
  stretches: readonly Stretch[] | undefined,
  changed: boolean,
): HTMLElement {
  holder.append(...(stretches ? stretches.map(stretchPiece) : [words]));
  holder.classList.toggle("wholechange", changed && !stretches);
  return holder;
}

/** A button with a label, a class and what it does. */
export function button(label: string, className: string, pressed: () => void): HTMLButtonElement {
  const press = document.createElement("button");
  press.type = "button";
  press.className = className;
  press.textContent = label;
  press.addEventListener("click", pressed);
  return press;
}

/** The gap, in px, between an icon and its card, and between a card and the tab's edge. */
const CARD_GAP = 4;

/**
 * Where a hover card's left edge goes: at the icon's left edge, or at the
 * icon's right edge (the card ends there) when the card does not fit in the
 * tab. It never goes left of the tab's edge.
 */
export function cardLeft(
  icon: { left: number; right: number },
  cardWidth: number,
  tabWidth: number,
): number {
  if (icon.left + cardWidth + CARD_GAP <= tabWidth) {
    return icon.left;
  }
  return Math.max(CARD_GAP, icon.right - cardWidth);
}

/**
 * A card shown under `anchor`, by `cardLeft`: every icon's hover card. The
 * card is measured at the tab's left edge, where it has the tab's full width,
 * so a card at the bar's right end is as wide as its text needs, up to its
 * limit, and then moves in to fit. A card with no room under its anchor, as
 * at the foot of a pane, opens over it.
 */
export function placeUnder(card: HTMLElement, anchor: HTMLElement): void {
  const at = anchor.getBoundingClientRect();
  card.style.top = `${at.bottom + CARD_GAP}px`;
  card.style.left = "0px";
  card.hidden = false;
  const box = card.getBoundingClientRect();
  if (at.bottom + CARD_GAP + box.height > window.innerHeight) {
    card.style.top = `${Math.max(CARD_GAP, at.top - CARD_GAP - box.height)}px`;
  }
  card.style.left = `${cardLeft(at, box.width, window.innerWidth)}px`;
}

/**
 * Where the left edge goes of a card that opens to one side of its anchor:
 * toward the left, it ends at the anchor's left edge; toward the right, it
 * starts at the anchor's right edge. It never goes past the tab's edges.
 */
export function cardToward(
  anchor: { left: number; right: number },
  cardWidth: number,
  tabWidth: number,
  toward: Toward,
): number {
  const left =
    toward === "left"
      ? anchor.left - cardWidth
      : Math.min(anchor.right, tabWidth - CARD_GAP - cardWidth);
  return Math.max(CARD_GAP, left);
}

/**
 * A card shown under `anchor` and to its `toward` side, by `cardToward`: a
 * [[column pointer]]'s card, over the pane its arrow points to. The card is
 * measured at the tab's left edge, as `placeUnder` measures it.
 */
export function placeToward(card: HTMLElement, anchor: HTMLElement, toward: Toward): void {
  const at = anchor.getBoundingClientRect();
  card.style.top = `${at.bottom + CARD_GAP}px`;
  card.style.left = "0px";
  card.hidden = false;
  const width = card.getBoundingClientRect().width;
  card.style.left = `${cardToward(at, width, window.innerWidth, toward)}px`;
}

/**
 * Draw an icon's hover card: a heading and one sentence or more, under the
 * icon. The heading is also the icon's name for a screen reader.
 */
export function showIconCard(
  card: HTMLElement,
  anchor: HTMLElement,
  heading: string,
  says: readonly string[],
): void {
  card.replaceChildren(
    text("div", "filterhelphead", heading),
    ...says.map((said) => text("div", "copytipsays", said)),
  );
  anchor.setAttribute("aria-label", heading);
  placeUnder(card, anchor);
}

/** Codicon's `close`, as `closeButton` draws it. */
const CLOSE = '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>';

/**
 * The × at the top right of a panel: the help panel's and the value peek's.
 * `name` is what a screen reader says, so two open panels can be told apart.
 */
export function closeButton(
  className: string,
  name: string,
  pressed: () => void,
): HTMLButtonElement {
  const shut = button("", `closebutton ${className}`, pressed);
  shut.title = "Close";
  shut.setAttribute("aria-label", name);
  shut.append(outline(CLOSE, "baricon"));
  return shut;
}

/** A 16-unit outline glyph from its paths, drawn as `className` says, for the eye only. */
export function outline(paths: string, className: string): SVGSVGElement {
  const drawn = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  drawn.setAttribute("class", className);
  drawn.setAttribute("viewBox", "0 0 16 16");
  drawn.setAttribute("aria-hidden", "true");
  drawn.innerHTML = paths;
  return drawn;
}

/** Codicon's check: a copy made, or a setup step done. */
export const CHECK_GLYPH =
  "M14.431 3.323l-8.47 10-.79-.036-3.35-4.77.818-.574 2.978 4.24 8.051-9.506.764.646z";

/** Codicon's error: before a failure's headline, or on the setup step that failed. */
export const ERROR_GLYPH =
  "M8.6 1c1.6.1 3.1.9 4.2 2 1.3 1.4 2 3.1 2 5.1 0 1.6-.6 3.1-1.6 4.4-1 1.2-2.4 2.1-4 2.4-1.6.3-3.2.1-4.6-.7-1.4-.8-2.5-2-3.1-3.5C.9 9.2.8 7.5 1.3 6c.5-1.6 1.4-2.9 2.8-3.8C5.4 1.3 7 .9 8.6 1zm.5 12.9c1.3-.3 2.5-1 3.4-2.1.8-1.1 1.3-2.4 1.2-3.8 0-1.6-.6-3.2-1.7-4.3-1-1-2.2-1.6-3.6-1.7-1.3-.1-2.7.2-3.8 1-1.1.8-1.9 1.9-2.3 3.3-.4 1.3-.4 2.7.2 4 .6 1.3 1.5 2.3 2.7 3 1.2.7 2.6.9 3.9.6zM7.9 7.5L10.3 5l.7.7-2.4 2.5 2.4 2.5-.7.7-2.4-2.5-2.4 2.5-.7-.7 2.4-2.5-2.4-2.5.7-.7 2.4 2.5z";

/**
 * Codicon's warning: on a lit sheet tab whose remembered sheet has gone, and
 * before a note of the [[column details]] and their count in its head.
 */
export const WARNING_GLYPH =
  "M7.56 1h.88l6.54 12.26-.44.74H1.44L1 13.26 7.56 1zM8 2.28L2.28 13H13.7L8 2.28zM8.625 12v-1h-1.25v1h1.25zm-1.25-2V6h1.25v4h-1.25z";

/**
 * A codicon's path as a 14px icon, for the eye only: a button that is only its
 * glyph, or a mark beside words. In the text's ink, because SVG's default black does
 * not show on a dark theme; a rule of the stylesheet can give it another.
 */
export function glyphIcon(glyph: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "currentColor");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("fill-rule", "evenodd");
  path.setAttribute("clip-rule", "evenodd");
  path.setAttribute("d", glyph);
  svg.append(path);
  return svg;
}

/**
 * A column's name in a list of columns — Go to column's, or the filter's `[`
 * list — as `columnLabel` says it: a column with no name by its place, faint
 * and in italics, so it does not read as a column called that. A name that
 * other columns share has its number after it, faint (`shared`, from
 * `sharedNames`): `category #2`. A long name gives way; the number does not.
 */
export function columnName(
  spellings: readonly string[],
  place: number,
  shared?: Shared,
): HTMLElement {
  const label = columnLabel(spellings, place, shared);
  const name = element("span", label.unnamed ? "gotoname unnamed" : "gotoname");
  name.append(text("span", "spelled", label.text));
  if (label.number !== null) {
    name.append(text("span", "nth", label.number));
  }
  return name;
}

/**
 * The `+` or `−` of a column only one file has: on its header, on its Go to
 * column line and on its line in the filter's `[` list, so all three say it
 * the same way. With `titled`, it has its own tooltip. A list's line has one
 * tooltip for all its parts, so its mark has none.
 */
export function sidedMark(side: SidedStatus, titled: boolean): HTMLElement {
  const glyph = text("span", `changemark sidedmark s-${side}`, statusSign(side));
  if (titled) {
    glyph.title = sidedLabel(side);
  }
  return glyph;
}

/**
 * Light line `at` of a list of columns, which Enter picks, and no other: Go to
 * column's and the filter's `[` list's, so both show the lit line the same way.
 */
export function lightLine(lines: readonly HTMLElement[], at: number): void {
  lines.forEach((line, place) => {
    line.classList.toggle("picked", place === at);
    line.setAttribute("aria-selected", String(place === at));
  });
}

/** A [[column type]] in a word, with its full name on hover: a header's, or Go to column's. */
export function typeBadge(type: ColumnType, kind: string): HTMLElement {
  const said = typeLabel(type);
  const badge = text("span", `${kind} t-${type}`, said.label);
  badge.title = said.title;
  return badge;
}
