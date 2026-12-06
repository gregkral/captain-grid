/**
 * Writes the Captain Grid mark's files into `media/` from `src/view/logo.ts`:
 *
 * - `icon.png`, the extension's icon: the mark at 256px, as it is in the
 *   editor tab.
 * - `tab.svg`, the editor tab's icon, the same in every theme.
 *
 * The PNG is drawn here, 4 × 4 samples a pixel, rather than by a browser, so
 * the script needs nothing but node. Run it with `make logo`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import {
  CAP_GAP,
  LOGO_ACCENT,
  LOGO_BODY,
  LOGO_CROWN,
  LOGO_PEAK,
  LOGO_TABLE,
  logoFile,
  onGridLine,
  type Point,
} from "../src/view/logo.ts";

type Rgb = [number, number, number];

const SIZE = 256;
const SAMPLES = 4;

const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const BODY = rgb(LOGO_BODY);
const ACCENT = rgb(LOGO_ACCENT);

/** The mark's 16 units take 240px, centred on the shapes' own bounds. */
const SCALE = 15;
const all = [...LOGO_CROWN, ...LOGO_TABLE];
const centre = (axis: 0 | 1): number =>
  (Math.min(...all.map((p) => p[axis])) + Math.max(...all.map((p) => p[axis]))) / 2;
const OFFSET_X = SIZE / 2 - centre(0) * SCALE;
const OFFSET_Y = SIZE / 2 - centre(1) * SCALE;

function inside(x: number, y: number, polygon: readonly Point[]): boolean {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      within = !within;
    }
  }
  return within;
}

/** How far a point is from a polygon's edge, outside or in. */
function fromEdge(x: number, y: number, polygon: readonly Point[]): number {
  let nearest = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[j]!;
    const [bx, by] = polygon[i]!;
    const along = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    nearest = Math.min(nearest, Math.hypot(x - (ax + along * (bx - ax)), y - (ay + along * (by - ay))));
  }
  return nearest;
}

/** The colour at a point of the icon, or none where the page shows through. */
function colourAt(x: number, y: number): Rgb | undefined {
  const u = (x - OFFSET_X) / SCALE;
  const v = (y - OFFSET_Y) / SCALE;
  if (inside(u, v, LOGO_CROWN) || inside(u, v, LOGO_PEAK)) {
    return ACCENT;
  }
  const clear = Math.min(fromEdge(u, v, LOGO_CROWN), fromEdge(u, v, LOGO_PEAK)) > CAP_GAP;
  return inside(u, v, LOGO_TABLE) && !onGridLine(u, v) && clear ? BODY : undefined;
}

/** The icon as RGBA rows, each led by PNG's filter byte. */
function pixels(): Buffer {
  const rows = Buffer.alloc(SIZE * (SIZE * 4 + 1));
  for (let y = 0; y < SIZE; y++) {
    const row = y * (SIZE * 4 + 1);
    for (let x = 0; x < SIZE; x++) {
      const sum = [0, 0, 0, 0];
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const colour = colourAt(x + (sx + 0.5) / SAMPLES, y + (sy + 0.5) / SAMPLES);
          if (colour) {
            sum[0]! += colour[0];
            sum[1]! += colour[1];
            sum[2]! += colour[2];
            sum[3]! += 1;
          }
        }
      }
      const at = row + 1 + x * 4;
      const covered = sum[3]!;
      if (covered > 0) {
        rows[at] = Math.round(sum[0]! / covered);
        rows[at + 1] = Math.round(sum[1]! / covered);
        rows[at + 2] = Math.round(sum[2]! / covered);
        rows[at + 3] = Math.round((covered / (SAMPLES * SAMPLES)) * 255);
      }
    }
  }
  return rows;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8; // bits a channel
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels(), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync("media", { recursive: true });
writeFileSync("media/icon.png", png());
writeFileSync("media/tab.svg", logoFile());
console.log("Wrote media/icon.png and media/tab.svg.");
