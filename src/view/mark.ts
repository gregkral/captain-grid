/**
 * The *mark colour* (ADR-0112): the one colour of the [[grid selection]], the
 * active cell's ring, the [[difference cursor]], the sheet tab's line and the
 * [[difference map]]'s pointed band. It is the theme's focus colour, as VS
 * Code's lists use it. A user's theme can make that colour green, red or
 * orange, and then a mark would say "changed". So where the focus colour's
 * OKLCH hue is within `NEAR` of a changed ink's, and both have a hue, the mark
 * colour is the neutral ink.
 *
 * Pure: the page reads the colours and sets the token (`main.ts`).
 */

/** How near in hue, in degrees, a focus colour can be to a changed ink and still mark. */
const NEAR = 40;
/** The OKLCH chroma under which a colour is a grey, whose hue says nothing. */
const GREY = 0.05;

type Hue = { chroma: number; hue: number };

/**
 * The mark colour: `focus`, or `neutral` when `focus` is near the hue of one of
 * `changedInks`. A colour that cannot be read is taken as having no hue, so an
 * unread focus colour stays the mark colour.
 *
 * shortcut: it does not read `hsl()`, a named colour or `color()`, and takes
 * them as having no hue, so such a focus colour stays the mark colour even
 * when it is near a changed ink; read them when a theme that VS Code ships, or
 * that a user reports, writes its focus colour or a changed ink in one of them.
 */
export function markColour(focus: string, changedInks: string[], neutral: string): string {
  const mark = hueOf(focus);
  if (!mark) return focus;
  const near = changedInks.some((ink) => {
    const changed = hueOf(ink);
    if (!changed) return false;
    const apart = Math.abs(mark.hue - changed.hue) % 360;
    return Math.min(apart, 360 - apart) < NEAR;
  });
  return near ? neutral : focus;
}

/** The OKLCH chroma and hue of a CSS colour, or undefined for a grey or a colour not read. */
function hueOf(colour: string): Hue | undefined {
  const found = oklch(colour.trim());
  return found && found.chroma > GREY ? found : undefined;
}

/** A colour as `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()` or `oklch()`, in OKLCH. */
function oklch(colour: string): Hue | undefined {
  const written = /^oklch\(\s*[\d.]+%?\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/[^)]*)?\)$/i.exec(
    colour,
  );
  if (written) return { chroma: Number(written[1]), hue: Number(written[2]) % 360 };
  const channels = srgb(colour);
  return channels && fromSrgb(channels);
}

/** The red, green and blue of a hex or `rgb()` colour, each 0 to 255. */
export function srgb(colour: string): [number, number, number] | undefined {
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(colour)?.[1];
  if (hex) {
    const pairs = hex.length <= 4 ? [...hex].map((c) => c + c) : hex.match(/../g)!;
    const [r, g, b] = pairs.map((pair) => parseInt(pair, 16));
    return [r!, g!, b!];
  }
  const call = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(colour);
  return call ? [Number(call[1]), Number(call[2]), Number(call[3])] : undefined;
}

/** An sRGB channel, 0 to 255, as linear light, 0 to 1. */
export function linear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Björn Ottosson's sRGB to OKLab, as chroma and hue. */
function fromSrgb(channels: [number, number, number]): Hue {
  const [r, g, b] = channels.map(linear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { chroma: Math.hypot(a, bb), hue: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}
