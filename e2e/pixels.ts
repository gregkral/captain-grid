import { inflateSync } from "node:zlib";
import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

/** A decoded screenshot: `width` × `height` pixels, four bytes (RGBA) each. */
type Pixels = { width: number; height: number; rgba: Uint8Array };

/**
 * A PNG as Chromium writes a screenshot: 8 bits a channel, RGB or RGBA, not
 * interlaced. Read here because the suite has no image library, and a test of
 * what the user sees has to count the pixels drawn.
 */
function decodePng(png: Buffer): Pixels {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const depth = png[24];
  const colour = png[25];
  if (depth !== 8 || (colour !== 2 && colour !== 6) || png[28] !== 0) {
    throw new Error(`a PNG of depth ${depth} and colour type ${colour} is not read here`);
  }
  const chunks: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString("ascii", at + 4, at + 8);
    if (type === "IDAT") {
      chunks.push(png.subarray(at + 8, at + 8 + length));
    }
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const step = colour === 6 ? 4 : 3;
  const stride = width * step;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const from = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= step ? rows[y * stride + x - step]! : 0;
      const up = y > 0 ? rows[(y - 1) * stride + x]! : 0;
      const corner = y > 0 && x >= step ? rows[(y - 1) * stride + x - step]! : 0;
      rows[y * stride + x] = (raw[from + x]! + unfilter(filter!, left, up, corner)) & 0xff;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    rgba.set(rows.subarray(index * step, index * step + 3), index * 4);
    rgba[index * 4 + 3] = step === 4 ? rows[index * step + 3]! : 255;
  }
  return { width, height, rgba };
}

/** What a PNG row filter adds back to a byte, from the bytes to its left, above, and above-left. */
function unfilter(filter: number, left: number, up: number, corner: number): number {
  switch (filter) {
    case 0:
      return 0;
    case 1:
      return left;
    case 2:
      return up;
    case 3:
      return (left + up) >> 1;
    case 4: {
      const guess = left + up - corner;
      const [toLeft, toUp, toCorner] = [guess - left, guess - up, guess - corner].map(Math.abs);
      return toLeft! <= toUp! && toLeft! <= toCorner! ? left : toUp! <= toCorner! ? up : corner;
    }
    default:
      throw new Error(`no PNG filter ${filter}`);
  }
}

/** An RGB colour. */
export type Rgb = [number, number, number];

/** The colour in the `rgb(…)` that a computed style gives. */
export function rgbOf(computed: string): Rgb {
  const [r, g, b] = computed.match(/\d+(\.\d+)?/g)!.map(Number);
  return [r!, g!, b!];
}

/**
 * The colour `css` as the screen draws it, read from a screenshot of a probe
 * filled with it, laid over `at`. The screenshot is in the
 * screen's colour space, which moves a saturated ink far from its CSS value:
 * the high-contrast theme's removed ink, #ff008f, comes back as #ea338d.
 */
export async function inkOnScreen(page: Page, at: Locator, css: string): Promise<Rgb> {
  const probe = await at.evaluateHandle((element, css) => {
    const { left, top } = element.getBoundingClientRect();
    const probe = document.createElement("div");
    probe.style.cssText = `position: fixed; left: ${left}px; top: ${top}px; width: 8px; height: 8px; z-index: 9999; background: ${css}`;
    element.ownerDocument.body.append(probe);
    return probe;
  }, css);
  try {
    const box = (await probe.asElement()!.boundingBox())!;
    const shot = decodePng(await page.screenshot({ clip: { x: box.x + 2, y: box.y + 2, width: 1, height: 1 } }));
    return [shot.rgba[0]!, shot.rgba[1]!, shot.rgba[2]!];
  } finally {
    await probe.evaluate((element) => (element as HTMLElement).remove());
  }
}

/** The sides of a cell's box, each crossed by a strip to count the lines on it. */
export type Side = "top" | "right" | "bottom" | "left";

/** How far each strip reaches on both sides of the edge, in CSS pixels. */
const REACH = 3;

/** How far from the cell's left a strip across its top or bottom is, in CSS pixels: inside its 8px padding. */
const IN_PADDING = 4;

/** How far each channel can be from the ink and still count as the ink. */
const TOLERANCE = 24;

/**
 * Where `cell` is, whether `side` is one of its upright sides, and the CSS
 * pixel of that side's edge.
 */
async function edgeOf(
  cell: Locator,
  side: Side,
): Promise<{ at: { x: number; y: number; width: number; height: number }; across: boolean; edge: number }> {
  const at = await cell.boundingBox();
  if (!at) {
    throw new Error(`${cell} is not on screen`);
  }
  const across = side === "left" || side === "right";
  const edge =
    side === "top"
      ? at.y
      : side === "bottom"
        ? at.y + at.height - 1
        : side === "left"
          ? at.x
          : at.x + at.width - 1;
  return { at, across, edge };
}

/** Whether the pixel at `index` in `shot` is `ink`, within `TOLERANCE`. */
function isInk(shot: Pixels, index: number, ink: Rgb): boolean {
  const pixel = shot.rgba.subarray(index * 4, index * 4 + 3);
  return pixel.every((channel, at) => Math.abs(channel - ink[at]!) <= TOLERANCE);
}

/**
 * How many CSS pixels of `ink` a strip across one side of `cell` crosses. This
 * is the width of the line that the user sees on that edge, within `REACH` of
 * the edge. A strip across the top or the bottom is inside the cell's left
 * padding, so no text is in it.
 */
export async function inkAcross(page: Page, cell: Locator, side: Side, ink: Rgb): Promise<number> {
  const { at, across, edge } = await edgeOf(cell, side);
  const clip = across
    ? { x: Math.round(edge) - REACH, y: Math.round(at.y + at.height / 2), width: 2 * REACH + 1, height: 1 }
    : { x: Math.round(at.x) + IN_PADDING, y: Math.round(edge) - REACH, width: 1, height: 2 * REACH + 1 };
  const shot = decodePng(await page.screenshot({ clip }));
  // A Retina screen draws each CSS pixel as two: the strip is as many device
  // pixels wide as its scale, and its length counts each CSS pixel that often.
  const scale = across ? shot.height : shot.width;
  let inked = 0;
  for (let index = 0; index < shot.width * shot.height; index += 1) {
    if (isInk(shot, index, ink)) {
      inked += 1;
    }
  }
  return inked / (scale * scale);
}

/**
 * Expects a closed 1px ring in `ink` round `cell`: a strip across each of its
 * four sides crosses one CSS pixel of the ink. `what` names the cell in each
 * failure.
 */
export async function expectRing(page: Page, cell: Locator, ink: Rgb, what: string): Promise<void> {
  for (const side of ["top", "right", "bottom", "left"] as const) {
    expect(await inkAcross(page, cell, side, ink), `${what}, ${side} edge`).toBe(1);
  }
}

/** The lines along an edge in one ink, in CSS pixels: those all in it, and those with any of it. */
export type InkLines = { solid: number; touched: number };

/**
 * The lines in `ink` along one side of `cell`, within `REACH` of the edge. A
 * solid line is all in the ink; a dashed line only touches it. The strip stops
 * `IN_PADDING` short of each end of the side, so the lines across its corners
 * are not in it. Each line of device pixels is counted, and the counts are
 * given in CSS pixels. Thus a line is counted once when the pane starts at a
 * fraction of a CSS pixel and the line falls across two CSS pixels.
 */
export async function inkAlong(page: Page, cell: Locator, side: Side, ink: Rgb): Promise<InkLines> {
  const { at, across, edge } = await edgeOf(cell, side);
  const clip = across
    ? {
        x: Math.round(edge) - REACH,
        y: Math.round(at.y) + IN_PADDING,
        width: 2 * REACH + 1,
        height: Math.round(at.height) - 2 * IN_PADDING,
      }
    : {
        x: Math.round(at.x) + IN_PADDING,
        y: Math.round(edge) - REACH,
        width: Math.round(at.width) - 2 * IN_PADDING,
        height: 2 * REACH + 1,
      };
  const shot = decodePng(await page.screenshot({ clip }));
  const [lines, length] = across ? [shot.width, shot.height] : [shot.height, shot.width];
  const scale = lines / (2 * REACH + 1);
  const inked = Array.from({ length: lines }, () => 0);
  for (let y = 0; y < shot.height; y += 1) {
    for (let x = 0; x < shot.width; x += 1) {
      const index = y * shot.width + x;
      if (isInk(shot, index, ink)) {
        inked[across ? x : y]! += 1;
      }
    }
  }
  return {
    solid: inked.filter((count) => count > 0.9 * length).length / scale,
    touched: inked.filter((count) => count > 0).length / scale,
  };
}

/** How a line in one ink runs along a cell's bottom: see `inkUnder`. */
export type InkUnder = { covered: number; longestRowShare: number; inkRowCount: number };

/** How far up from a cell's bottom edge `inkUnder` looks, in CSS pixels. */
const UNDER = 10;

/**
 * How a line in `ink` runs along the bottom of `cell`, inside its grid lines,
 * within `UNDER` of its bottom edge. A box no higher than `UNDER`, such as the
 * unimportant count's sign, which the wave fills, is measured whole, bottom
 * row included. `covered` is the part of the cell's width that has the ink in
 * some pixel. `longestRowShare` is the part of the width that the longest row
 * of device pixels in the ink covers, so a solid line gives 1 and a wave much
 * less. `inkRowCount` is how many rows of device pixels have the ink.
 */
export async function inkUnder(page: Page, cell: Locator, ink: Rgb): Promise<InkUnder> {
  const { at, edge } = await edgeOf(cell, "bottom");
  const whole = at.height <= UNDER;
  const top = whole ? Math.floor(at.y) : Math.round(edge) - UNDER;
  const clip = {
    x: Math.round(at.x),
    y: top,
    width: Math.round(at.width) - 1,
    height: whole ? Math.ceil(at.y + at.height) - top : UNDER,
  };
  const shot = decodePng(await page.screenshot({ clip }));
  const columns = Array.from({ length: shot.width }, () => false);
  const rows = Array.from({ length: shot.height }, () => 0);
  for (let y = 0; y < shot.height; y += 1) {
    for (let x = 0; x < shot.width; x += 1) {
      if (isInk(shot, y * shot.width + x, ink)) {
        columns[x] = true;
        rows[y]! += 1;
      }
    }
  }
  return {
    covered: columns.filter(Boolean).length / shot.width,
    longestRowShare: Math.max(...rows) / shot.width,
    inkRowCount: rows.filter((count) => count > 0).length,
  };
}

/**
 * Expects the wavy underline of an [[unimportant difference]] in `ink` along
 * the bottom of `cell`: over at least `covered` of its width, not one straight
 * row, and up and down over more than two rows of pixels. `what` names the
 * cell in each failure.
 */
export async function expectWave(
  page: Page,
  cell: Locator,
  ink: Rgb,
  what: string,
  covered: number,
): Promise<void> {
  const under = await inkUnder(page, cell, ink);
  expect(under.covered, `${what}: the wave runs the full width`).toBeGreaterThan(covered);
  expect(under.longestRowShare, `${what}: no straight line`).toBeLessThan(0.75);
  expect(under.inkRowCount, `${what}: the line goes up and down`).toBeGreaterThan(2);
}

/**
 * The first and last rows of device pixels of `box` that have `ink`, in the
 * order from the top, so a test can say that one mark is under another. Each is
 * -1 when `ink` is not there.
 */
export async function inkRows(page: Page, box: Locator, ink: Rgb): Promise<{ first: number; last: number }> {
  const at = (await box.boundingBox())!;
  const x = Math.floor(at.x);
  const y = Math.floor(at.y);
  const clip = { x, y, width: Math.ceil(at.x + at.width) - x, height: Math.ceil(at.y + at.height) - y };
  const shot = decodePng(await page.screenshot({ clip }));
  const inked = Array.from({ length: shot.height }, (_, y) =>
    Array.from({ length: shot.width }, (_, x) => isInk(shot, y * shot.width + x, ink)).some(Boolean),
  );
  return { first: inked.indexOf(true), last: inked.lastIndexOf(true) };
}

/** The size of a PNG, in pixels. */
export function pngSize(png: Buffer): { width: number; height: number } {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** How many pixels of `ink` the PNG `png` has inside `box`, in its own pixels. */
export function inkIn(
  png: Buffer,
  box: { x: number; y: number; width: number; height: number },
  ink: Rgb,
): number {
  const shot = decodePng(png);
  let inked = 0;
  for (let y = Math.round(box.y); y < Math.round(box.y + box.height); y += 1) {
    for (let x = Math.round(box.x); x < Math.round(box.x + box.width); x += 1) {
      if (isInk(shot, y * shot.width + x, ink)) {
        inked += 1;
      }
    }
  }
  return inked;
}
