/**
 * The drawn glyph of a [[column type]]: 12px, before the type word, in the
 * word's ink (`currentColor`) and with no hue of its own. The Rows page's header
 * and the Columns page's type column both call `typeGlyph`. The shapes are the
 * ones of `.scratch/grid-focus-colour/glyphs.html`.
 */
import type { ColumnType } from "../engine/viewer.ts";

const NUMBER = '<path d="M4.5 1.5 3.5 10.5M8.5 1.5l-1 9M1.8 4.2h8.6M1.4 7.8h8.6"/>';

/** The shapes, by type. Integer and float share `#`; duration and other have none. */
const SHAPES: Partial<Record<ColumnType, string>> = {
  text: '<path d="M2 3h8M6 3v7"/>',
  integer: NUMBER,
  float: NUMBER,
  date: '<rect x="1.5" y="2.5" width="9" height="8" rx="1"/><path d="M1.5 5h9M4 1.3v2.4M8 1.3v2.4"/>',
  datetime:
    '<path d="M10.5 5V3.5a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1H5M1.5 5h9M4 1.3v2.4M8 1.3v2.4"/><circle cx="8.6" cy="8.6" r="2.4"/><path d="M8.6 7.5v1.2l.8.6"/>',
  time: '<circle cx="6" cy="6" r="4.5"/><path d="M6 3.5V6l1.8 1.3"/>',
  boolean:
    '<rect x="1.5" y="1.5" width="9" height="9" rx="1.5"/><path d="M3.7 6.1 5.3 7.7 8.4 4.3"/>',
  nested:
    '<path d="M4.2 1.8c-1.3 0-1.6.6-1.6 1.6v1.2c0 .8-.4 1.4-1.1 1.4.7 0 1.1.6 1.1 1.4v1.2c0 1 .3 1.6 1.6 1.6M7.8 1.8c1.3 0 1.6.6 1.6 1.6v1.2c0 .8.4 1.4 1.1 1.4-.7 0-1.1.6-1.1 1.4v1.2c0 1-.3 1.6-1.6 1.6"/>',
};

/** The inner markup of a type's glyph, or undefined for a type with none. */
export function glyphShape(type: ColumnType): string | undefined {
  return SHAPES[type];
}

/** The glyph of a type as an SVG for the eye only (`aria-hidden`), or none for a type with no glyph. */
export function typeGlyph(type: ColumnType): SVGSVGElement | undefined {
  const shape = glyphShape(type);
  if (shape === undefined) {
    return undefined;
  }
  const drawn = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  drawn.setAttribute("class", "typeglyph");
  drawn.setAttribute("viewBox", "0 0 12 12");
  drawn.setAttribute("aria-hidden", "true");
  drawn.innerHTML = shape;
  return drawn;
}
