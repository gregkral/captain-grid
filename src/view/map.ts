/**
 * The [[difference map]]: the whole comparison drawn down its edge.
 *
 * The [[difference cursor]] walks the differences one at a time and is the
 * right tool for that. It never says whether the forty differences are one
 * block at row four hundred thousand or scattered through the file, and that is
 * the first thing a user wants to know (ADR-0025). The map answers it: one band
 * per bucket of the [[row alignment]], the current viewport drawn on it as a
 * box, and a click that takes the user to that part of the file.
 *
 * **The map is over the full alignment, whatever [[lens]] is in force.** A map
 * of the filtered view would report that the differences are everywhere. So
 * everything here is in alignment indices, and a click resolves through the
 * engine's own `locate` into whatever the user is currently looking at — which
 * is also what puts a click inside a [[collapsed run]] at that run's marker.
 *
 * The sums are the ones that are easy to get wrong by one and hard to see wrong
 * on screen, so they are separated from the DOM and tested, as `split.ts` is.
 * Nothing here knows what an element is: it answers in pixels and in rows, and
 * `main.ts` decides what to draw with the answers.
 */
import { numeral } from "./numeral.ts";
import type { DifferenceMap, DifferingStatus } from "./messages.ts";

/** How tall one band is, at least: the rail's resolution in pixels per bucket. */
export const BAND = 3;

/**
 * The least a viewport box may be drawn as, so a screenful is never invisible.
 *
 * Two bands, so the rules above and below it stand clear of each other with
 * room for a band between them: the rules read as one mark, not two lines
 * that happen to be near each other, however small a share of the file the
 * screen is.
 */
export const LEAST_BOX = 2 * BAND;

/**
 * How far the bands are kept from the rail's ends, in pixels.
 *
 * The box's rules are two pixels thick and a pixel clear of its edges, three
 * pixels in all, and a rail whose bands ran to its ends would clip the rule
 * above the box at the top of the file and the one below it at the bottom: the
 * box would lose half of itself exactly where the user checks it. `style.css`
 * insets the bands by as much.
 */
export const MARGIN = 3;

/**
 * How far from a band, in pixels, the pointer may be and still be on it.
 *
 * A band is as thin as the rail's resolution, and a target three pixels tall
 * is a target nobody hits on purpose. So the pointer reaches the nearest band
 * within this distance, and hovering and clicking both answer for that band.
 */
export const REACH = 4;

/** The statuses a band can hold, in the order their lanes are drawn. */
export const STATUSES: DifferingStatus[] = ["changed", "added", "removed"];

/** Where one band sits on the rail. */
export type Band = { top: number; height: number };

/**
 * How many buckets a rail of this height asks the engine for.
 *
 * The bucket count is a question about the alignment and the caller names it,
 * which is why the engine is told a number rather than handed the view's own
 * size (ADR-0025). A taller window is a finer map, because a finer map is
 * exactly what the extra pixels are for.
 *
 * Never fewer than one. A map of no buckets is not a question the engine
 * answers, and a rail with no height is one the view has not measured yet.
 */
export function bucketsFor(height: number): number {
  return Math.max(Math.floor(height / BAND), 1);
}

/**
 * Which pixels of a rail `height` tall the rows of the `bucket`th of `buckets`
 * bands take: the band's own share, before `drawnBand` makes it tall enough to
 * see.
 *
 * Each band starts exactly where the one before it ended, because a rail with
 * hairline gaps in it reads as a file with unchanged rows between every block —
 * which is the one thing a map must never say by accident. A band is never
 * shorter than a pixel, so a rail asked for more buckets than it has pixels
 * still draws every one that has something in it.
 */
export function band(bucket: number, buckets: number, height: number): Band {
  const top = Math.floor((bucket * height) / buckets);
  const bottom = Math.floor(((bucket + 1) * height) / buckets);
  return { top, height: Math.max(bottom - top, 1) };
}

/**
 * Which statuses one band holds, in the order their lanes are drawn.
 *
 * The three are told apart by where they sit as well as by their colour: a band
 * saying only *something happened here* would not distinguish a block of edits
 * from a block of inserts, which is most of what the shape of a comparison is.
 *
 * A bucket the map does not have holds nothing. The rail is measured from the
 * window and the map from a number asked for earlier, so the two disagree for
 * exactly as long as it takes a resize to be answered.
 */
export function statusesAt(map: DifferenceMap, bucket: number): DifferingStatus[] {
  return STATUSES.filter((status) => (map[status][bucket] ?? 0) > 0);
}

/**
 * The band with something in it that the pointer `y` pixels down the rail is on.
 *
 * The one drawn under the pointer (`drawnBand`), and otherwise the one drawn
 * nearest within {@link REACH}, so a thin band is a comfortable
 * thing to point at. Where two marks overlap, the one whose own rows are
 * nearer, so each pixel of the rail still belongs to its own band. Nothing on
 * a stretch with no differences near it: that part of the rail is a place in
 * the file and not a band, and a click there goes to that row.
 */
export function bandAt(map: DifferenceMap, y: number, height: number): number | undefined {
  if (height <= 0 || y < -REACH || y > height + REACH) {
    return undefined;
  }
  const far = REACH + LEAST_BOX;
  const from = Math.max(Math.floor(((y - far) * map.buckets) / height) - 1, 0);
  const to = Math.min(Math.floor(((y + far) * map.buckets) / height) + 1, map.buckets - 1);
  let nearest: number | undefined;
  let best = { fromDrawn: REACH + 1, fromRows: 0 };
  for (let bucket = from; bucket <= to; bucket += 1) {
    if (!statusesAt(map, bucket).length) {
      continue;
    }
    const away = {
      fromDrawn: awayFrom(drawnBand(bucket, map.buckets, height), y),
      fromRows: awayFrom(band(bucket, map.buckets, height), y),
    };
    const nearer =
      away.fromDrawn < best.fromDrawn ||
      (away.fromDrawn === best.fromDrawn && away.fromRows < best.fromRows);
    if (nearer) {
      nearest = bucket;
      best = away;
    }
  }
  return nearest;
}

/** How many pixels `y` is outside `place`, and nought inside it. */
function awayFrom(place: Band, y: number): number {
  return Math.max(place.top - y, y - (place.top + place.height - 1), 0);
}

/**
 * What one band says when it is pointed at: the rows its differences are on and what differs there.
 *
 * The first and last *differing* rows the engine found in the band, not the
 * rows the band covers: on a large file a band is thousands of rows, and a
 * tooltip naming all of them sends the user looking in the wrong place for the
 * handful that differ. Numbered from one, as a user counts rows, and with the
 * count of each kind rather than only the kinds: the lanes already say which
 * kinds are there, and the tooltip is where a band of one changed row is told
 * apart from a band of four hundred. Only for a band with something in it,
 * which is the only kind `bandAt` names.
 */
export function bandLabel(map: DifferenceMap, bucket: number): string {
  const first = map.first[bucket]!;
  const last = map.last[bucket]!;
  const where =
    first === last
      ? `Row ${numeral(first + 1)}`
      : `Rows ${numeral(first + 1)}–${numeral(last + 1)}`;
  const what = statusesAt(map, bucket).map(
    (status) => `${numeral(map[status][bucket]!)} ${status}`,
  );
  return `${where}: ${what.join(", ")}`;
}

/**
 * Whether the map has anything to tell a user looking at rows `shown` pixels tall.
 *
 * When every row the grid shows is already on screen there is nowhere the map
 * could take them that they are not looking at, and a rail beside a grid with
 * no scroll to it reads as a scrollbar for nothing. It is the rows *shown*
 * that are measured, not the alignment the map is over: the differences lens over a
 * million rows can show three, and three fit. In pixels, because a row that
 * wraps a long value is taller than the rest (ADR-0059).
 */
export function worthDrawing(shown: number, room: number): boolean {
  return shown > room;
}

/**
 * Which share of the rail's width one status's lane takes, as percentages.
 *
 * A fixed lane per status rather than a width that varies with the count: the
 * lane says *this happened in this stretch of the file*, and a lane whose width
 * meant a number as well would be two facts drawn on top of each other in
 * a rail two dozen pixels wide.
 */
export function laneFor(status: DifferingStatus): {
  left: number;
  width: number;
} {
  const width = 100 / STATUSES.length;
  return { left: STATUSES.indexOf(status) * width, width };
}

/**
 * The row a click `y` pixels down the rail is pointing at, in the full alignment.
 *
 * The bottom edge names the last row rather than the one past the end, because
 * a click at the very bottom of the rail means *the end of the file* and a row
 * that does not exist is nowhere to go.
 */
export function alignmentAt(y: number, height: number, rows: number): number {
  if (rows <= 0 || height <= 0) {
    return 0;
  }
  return Math.min(Math.max(Math.floor((y / height) * rows), 0), rows - 1);
}

/**
 * Half the height of the mark for the last click, in pixels: how far it reaches
 * above and below its point. `style.css` draws it this size.
 */
export const MARK = 5;

/**
 * How far down a rail `height` tall the mark for the last click is drawn: level
 * with the middle of `index`, the row the click went to.
 *
 * Kept as the row rather than the pixel clicked, so it stays over the same part
 * of the file when the window changes height, and the user can scroll anywhere
 * and still see where they went. Held far enough from the rail's ends, past the
 * {@link MARGIN} the bands keep, that the whole mark is drawn at the first and
 * the last row rather than half of it.
 *
 * Nothing when there is no rail or no alignment to place it on.
 */
export function markFor(index: number, rows: number, height: number): number | undefined {
  if (rows <= 0 || height <= 0) {
    return undefined;
  }
  const y = ((index + 0.5) / rows) * height;
  return Math.min(Math.max(y, MARK - MARGIN), height + MARGIN - MARK);
}

/**
 * One row on screen as the map sees it: the alignment index it shows, a
 * [[collapsed run]]'s marker, or `undefined` for a placeholder whose row has
 * not arrived yet.
 */
export type ScreenRow = number | "marker" | undefined;

/**
 * The one box drawn on the rail for the rows on screen, top to bottom.
 *
 * `clip` is how much of the first row is scrolled off above the screen and of
 * the last row off below it, as shares of a row. The box is placed from them
 * and not from whole rows, so it moves with the scroll pixel by pixel and is
 * the same height at every scroll position: a box snapped to rows or to bands
 * jumps a band at a time and is one band tall here and two there, which reads
 * as the screen changing size.
 *
 * Over one stretch of rows that follow one another in the alignment, and not
 * from the first row on screen to the last. A [[collapsed run]]'s marker is one
 * line on screen and can stand for seven hundred thousand rows, and a box drawn
 * across it says the user is looking at the whole file when they are looking
 * at sixteen rows of it.
 *
 * One box and not one per stretch: two boxes on the rail read as two places
 * the user is at once, which is what nobody is. The box is over the stretch
 * holding `focus`, the row the user last went to on purpose, while it is on
 * screen — a click on a band at the end of the file scrolls only as far as the
 * file goes, which can leave another stretch at the top of the screen, and the
 * box belongs where the user asked to go. Otherwise it is over the stretch
 * `through` of the way down the screen, `through` being how far down its whole
 * scroll the grid is: the top stretch at the top of the file and the bottom one
 * at the end, as a scrollbar's thumb runs from one end of its track to the
 * other. Held to the top stretch, the box stayed at the start of the file when
 * the user had scrolled to its end, because the stretch above a collapsed run
 * was still on screen. A line that falls on a marker takes the nearer stretch, and the upper one
 * when it is halfway between them.
 * Stretches that meet on the rail, or come within a pixel of it, count as one,
 * since at a rail's resolution a few hidden rows are a fraction of a pixel.
 *
 * A placeholder is counted as the row it will be, one on from the row above it
 * in its stretch or one back from the row below. A fast scroll puts screens of
 * placeholders up before their rows arrive, and leaving them out drew a box
 * that shrank and grew with the rows as they came in.
 *
 * Held to {@link LEAST_BOX} and centred on the rows, because a screenful of a
 * half-million-row comparison is a fifth of a pixel. That minimum is also why
 * the box is pushed back inside the rail rather than allowed to hang off the
 * end of it at either end of the file.
 *
 * Nothing when no row on screen is known, or when there is no alignment to draw
 * it over, which is a comparison of two empty files.
 */
export function viewportBoxFor(
  onScreen: ScreenRow[],
  clip: { top: number; bottom: number },
  focus: number | undefined,
  rows: number,
  height: number,
  through: number,
): Band | undefined {
  if (rows <= 0 || height <= 0) {
    return undefined;
  }
  const known = guessed(onScreen);
  const stretches: Stretch[] = [];
  let start = 0;
  for (let at = 1; at <= known.length; at += 1) {
    const before = known[at - 1];
    const here = known[at];
    if (at < known.length && typeof before === "number" && here === before + 1) {
      continue;
    }
    const first = known[start];
    const clipped = start === 0 ? clip.top : 0;
    const from = start;
    start = at;
    if (typeof first !== "number" || typeof before !== "number") {
      continue;
    }
    const top = ((first + clipped) / rows) * height;
    const bottom = ((before + 1 - (at === known.length ? clip.bottom : 0)) / rows) * height;
    const focused = focus !== undefined && focus >= first && focus <= before;
    const last = stretches.at(-1);
    if (last && top <= last.bottom + 1) {
      last.bottom = Math.max(last.bottom, bottom);
      last.focused ||= focused;
      last.to = at - 1;
    } else {
      stretches.push({ top, bottom, focused, from, to: at - 1 });
    }
  }
  const line = Math.min(Math.max(through, 0), 1) * (known.length - 1);
  const away = (each: Stretch): number => Math.max(each.from - line, line - each.to, 0);
  const stretch =
    stretches.find((each) => each.focused) ??
    stretches.reduce<Stretch | undefined>(
      (nearest, each) => (nearest && away(nearest) <= away(each) ? nearest : each),
      undefined,
    );
  return stretch && ruled(stretch.top, stretch.bottom, height);
}

/**
 * A stretch of rows on screen that follow one another in the alignment: where
 * it is drawn on the rail, whether it holds the row the user went to, and the
 * first and last of the screen's lines it is on.
 */
type Stretch = {
  top: number;
  bottom: number;
  focused: boolean;
  from: number;
  to: number;
};

/**
 * Where the band at `bucket` is drawn, when it has something in it: at least
 * {@link LEAST_BOX} tall, centred on its rows, and held inside the rail.
 *
 * A band is as tall as its share of the rail, which on a large file is three
 * pixels: one changed row in 900,000 was a mark nobody saw in a screenshot and
 * nobody hit on purpose. So a band with something in it is drawn as tall as the
 * least viewport box, whatever share of the file it holds. Two such marks next
 * to each other overlap rather than leave a gap, and that is the side to err
 * on: the rail says the rows between them are unchanged only where they are.
 *
 * It is also the box the band is ruled by when the pointer is on it, by the
 * same sum as the viewport box over the same rows, so the two are one mark
 * where they meet, and the rules stand a pixel clear of the mark they rule.
 */
export function drawnBand(bucket: number, buckets: number, height: number): Band {
  return ruled((bucket / buckets) * height, ((bucket + 1) / buckets) * height, height);
}

/**
 * The box drawn for the pixels from `top` to `bottom` of a rail `height` tall:
 * at least {@link LEAST_BOX}, centred on them, and held inside the rail.
 *
 * Rounded before it is held inside the rail, so a box half a pixel from the end
 * is not rounded back out past it.
 */
function ruled(top: number, bottom: number, height: number): Band {
  const drawn = Math.min(Math.max(bottom - top, LEAST_BOX), height);
  const size = Math.round(drawn);
  const from = Math.round((top + bottom) / 2 - drawn / 2);
  return { top: Math.max(Math.min(from, height - size), 0), height: size };
}

/** `onScreen` with each placeholder counted as the row it will be (`viewportBoxFor`). */
function guessed(onScreen: ScreenRow[]): ScreenRow[] {
  const known = [...onScreen];
  for (let at = 1; at < known.length; at += 1) {
    const before = known[at - 1];
    if (known[at] === undefined && typeof before === "number") {
      known[at] = before + 1;
    }
  }
  for (let at = known.length - 2; at >= 0; at -= 1) {
    const after = known[at + 1];
    if (known[at] === undefined && typeof after === "number") {
      known[at] = after - 1;
    }
  }
  return known;
}

/**
 * Whether the map has nothing on it, which is what two identical files give.
 *
 * A rail with no bands on it is one nobody can interpret — it looks like a map
 * that has not arrived rather than a comparison with nothing in it — so the
 * view says so in words instead of drawing one (ADR-0025).
 */
export function empty(map: DifferenceMap): boolean {
  return STATUSES.every((status) => map[status].every((count) => count === 0));
}
