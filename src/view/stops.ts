/**
 * The step through a [[filter]]'s [[filter match]]es (ADR-0113), in the rows
 * the webview holds.
 *
 * A *stop* is a drawn cell, in a row the filter shows, with at least one
 * match. The order is the order the user reads: across the row (in a
 * comparison, the left [[pane]]'s shown cells, then the right's), then down. A
 * step starts from the active cell, and goes to the next stop past it. This
 * finds that stop in the rows the webview holds, by the rule `matches.ts`
 * lights them with; past those rows, the tab asks the engine's `match` or
 * `viewer/match`, which applies the same rule to the whole file.
 *
 * No DOM, as `cursor.ts` is not.
 */
import type { FilterNode } from "../engine/viewer.ts";
import type { PaneSide } from "./grid.ts";
import { lookingFor, matched, type LookingFor } from "./matches.ts";
import type { Direction, Ways } from "./messages.ts";
import type { MatchAnswer, MatchFrom } from "../engine/questions.ts";

/** A cell of a row: the pane it is in, and its column's key. */
export type Spot = { side: PaneSide; key: string };

/** A cell to step from: a row by its position in the lens, and a cell in it, or none for the row's edge. */
export type StepFrom = { position: number; spot: Spot | null };

/** A stop: a row by its position in the lens, and the cell in it. */
export type Stop = { position: number; spot: Spot };

/**
 * The order a row is read in: the panes, left first, and the keys of the
 * columns drawn, in screen order. A column the user hid is not among them.
 */
export type StepOrder = { sides: readonly PaneSide[]; keys: readonly string[] };

/** One cell as the grid draws it: its text, whether its value is missing, and whether it is a number. */
export type HeldCell = { text: string; missing: boolean; number: boolean };

/** A row the webview holds, as the step reads it: each pane's drawn cells, in reading order. */
export type HeldRow = { cells: Array<{ spot: Spot; cell: HeldCell }> };

/**
 * How many held rows a step walks before it asks the engine. A held row costs
 * a pattern per cell, and the webview can hold thousands of rows.
 */
export const HELD_REACH = 400;

/** Whether `tree` lights any cell: a search term or a `~` condition not under `not`. */
export function lightsCells(tree: FilterNode | null): boolean {
  const looking = lookingFor(tree);
  return looking.everywhere.length > 0 || looking.within.size > 0;
}

/**
 * A row as the step reads it: the cells of each pane in `reading`, from
 * `cells`, each pane's cells in the order of `reading.keys`. A pane whose row
 * the filter did not let through (`lit` false) has no stop, as `matches.ts`
 * lights none of its cells.
 */
export function stepRow(
  reading: StepOrder,
  cells: Partial<Record<PaneSide, readonly HeldCell[]>>,
  lit: Partial<Record<PaneSide, boolean>> = {},
): HeldRow {
  return {
    cells: reading.sides.flatMap((side) =>
      lit[side] === false
        ? []
        : (cells[side] ?? []).map((cell, at) => ({ spot: { side, key: reading.keys[at] }, cell })),
    ),
  };
}

/** The stops of `row` under what the filter looks for, in reading order. A cell with two matches is one stop. */
export function rowStops(looking: LookingFor, row: HeldRow): Spot[] {
  return row.cells
    .filter(({ spot, cell }) =>
      matched(cell.number ? looking.numbers : looking, spot.key, cell).some((part) => part.hit),
    )
    .map(({ spot }) => spot);
}

/** Which way a step reads: 1 down the rows and across to the right, -1 back. */
function wayOf(direction: Direction): 1 | -1 {
  return direction === "next" ? 1 : -1;
}

/** Where `spot` is read in its row: the left pane's cells first. */
function readAt(spot: Spot, reading: StepOrder): number {
  return reading.sides.indexOf(spot.side) * reading.keys.length + reading.keys.indexOf(spot.key);
}

/** What a step through the held rows finds: a stop, the end, or the place to ask the engine from. */
export type HeldAnswer = { found: Stop } | { end: true } | { ask: StepFrom };

/**
 * The next stop from `from` in `direction`, in the rows `stopsAt` holds, of
 * the `total` rows the lens shows. `stopsAt` gives a held row's stops in
 * reading order, or nothing for a row not held. The cell `from` names, a
 * shown one, is not a stop of this step; with no cell, the step starts at the
 * row's edge, so its own stops count. Past `reach` rows, or at a row not held,
 * the engine is to be asked from that row's edge. A step does not wrap at
 * either end.
 */
export function seekHeld(
  from: StepFrom,
  direction: Direction,
  total: number,
  stopsAt: (position: number) => readonly Spot[] | undefined,
  reading: StepOrder,
  reach = HELD_REACH,
): HeldAnswer {
  const way = wayOf(direction);
  for (let walked = 0, position = from.position; ; walked += 1, position += way) {
    if (position < 0 || position >= total) {
      return { end: true };
    }
    const stops = stopsAt(position);
    const first = position === from.position;
    if (stops === undefined || walked >= reach) {
      return { ask: { position, spot: first ? from.spot : null } };
    }
    const spot = first ? from.spot : null;
    const past =
      spot === null
        ? stops
        : stops.filter((each) => way * (readAt(each, reading) - readAt(spot, reading)) > 0);
    const found = way > 0 ? past[0] : past.at(-1);
    if (found) {
      return { found: { position, spot: found } };
    }
  }
}

/** A stop found, or none at the end, and whether one more follows it: unknown where nobody has said. */
export type Sought = { stop: Stop | null; more: boolean | undefined };

/**
 * The stop from `from` in `direction`, and whether one more follows it: in
 * the rows `stopsAt` holds first, with no engine call, and else from
 * `askEngine`, from where the held rows end. `more` is unknown where a stop
 * held is the last of the held rows.
 */
export async function seekStop(
  from: StepFrom,
  direction: Direction,
  total: number,
  stopsAt: (position: number) => readonly Spot[] | undefined,
  reading: StepOrder,
  askEngine: (from: StepFrom) => Promise<Sought>,
): Promise<Sought> {
  const held = seekHeld(from, direction, total, stopsAt, reading);
  if ("end" in held) {
    return { stop: null, more: false };
  }
  if ("found" in held) {
    const after = seekHeld(held.found, direction, total, stopsAt, reading);
    return { stop: held.found, more: "ask" in after ? undefined : "found" in after };
  }
  return askEngine(held.ask);
}

/** `from` as the engine's `match` takes it: a viewer has one side, and names none. */
export function engineFrom(from: StepFrom, viewer: boolean): MatchFrom {
  return {
    position: from.position,
    side: viewer ? null : (from.spot?.side ?? null),
    slot: from.spot?.key ?? null,
  };
}

/** The engine's answer as a step reads it: a viewer's stop, which names no side, is in `onlySide`. */
export function engineSought(answer: MatchAnswer, onlySide: PaneSide): Sought {
  const stop = answer.stop && {
    position: answer.stop.position,
    spot: { side: answer.stop.side ?? onlySide, key: answer.stop.slot },
  };
  return { stop, more: answer.more };
}

/**
 * The cell a step from `spot` starts at, for `direction`. A shown cell is
 * itself. A cell of a column the user hid is not drawn, so the step starts
 * from the shown cell beside the place it would have: the one before it for
 * ⌄, so the stops after the hidden cell count, and the one after it for ⌃.
 * Where no cell is on that side of it, the row's edge. `everyKey` is each
 * column's key in screen order, hidden or shown.
 */
function besideHidden(
  spot: Spot,
  direction: Direction,
  reading: StepOrder,
  everyKey: readonly string[],
): Spot | null {
  if (reading.keys.includes(spot.key)) {
    return spot;
  }
  const place = everyKey.indexOf(spot.key);
  const way = wayOf(direction);
  const sides = way > 0 ? reading.sides : [...reading.sides].reverse();
  // The shown keys the step reads before the hidden one, nearest first.
  const before = everyKey.slice(0, Math.max(place, 0)).reverse();
  const after = everyKey.slice(place + 1);
  const near = (way > 0 ? before : after).filter((key) => reading.keys.includes(key));
  if (place >= 0 && near.length > 0) {
    return { side: spot.side, key: near[0] };
  }
  // None in its own pane: the far end of the pane read before it, if any.
  const pane = sides.indexOf(spot.side);
  const earlier = pane > 0 ? sides[pane - 1] : undefined;
  if (place < 0 || earlier === undefined || reading.keys.length === 0) {
    return null;
  }
  return { side: earlier, key: way > 0 ? reading.keys.at(-1)! : reading.keys[0] };
}

/**
 * Where a step starts: from `active`, the active cell in a row the filter
 * shows (beside it, where the user hid its column: `besideHidden`); else from
 * the top for ⌄ and from the bottom for ⌃. Nothing where the lens shows no
 * row.
 */
export function startOf(
  active: StepFrom | undefined,
  direction: Direction,
  total: number,
  reading: StepOrder,
  everyKey: readonly string[],
): StepFrom | undefined {
  if (active) {
    const spot = active.spot && besideHidden(active.spot, direction, reading, everyKey);
    return { position: active.position, spot };
  }
  if (total === 0) {
    return undefined;
  }
  return { position: wayOf(direction) > 0 ? 0 : total - 1, spot: null };
}

/**
 * The ways known after a step `direction` found `sought`: that way is off
 * where no stop was found, or where the answer says none follows it. Unknown
 * ways stay as they were, on until an answer says.
 */
export function waysAfter(ways: Ways | undefined, direction: Direction, sought: Sought): Ways {
  const known = ways ?? { previous: true, next: true };
  if (sought.stop === null) {
    return { ...known, [direction]: false };
  }
  return sought.more === undefined ? known : { ...known, [direction]: sought.more };
}

/**
 * Which ways a step finds a stop from `active`, both asked by `seek`, one
 * after the other. Nothing where `stale` says the question went out of date
 * between them, or a seek failed.
 */
export async function bothWays(
  active: StepFrom | undefined,
  startFor: (active: StepFrom | undefined, direction: Direction) => StepFrom | undefined,
  seek: (from: StepFrom, direction: Direction) => Promise<Sought>,
  stale: () => boolean,
): Promise<Ways | undefined> {
  const ways: Ways = { previous: false, next: false };
  for (const direction of ["previous", "next"] as const) {
    const start = startFor(active, direction);
    if (start === undefined) {
      continue;
    }
    try {
      ways[direction] = (await seek(start, direction)).stop !== null;
    } catch {
      return undefined;
    }
    if (stale()) {
      return undefined;
    }
  }
  return ways;
}

/** The chevrons as drawn: whether they show, and whether each way is on. */
export type Chevrons = { shown: boolean } & Ways;

/**
 * The chevrons: shown only while the filter on screen `lights` cells and its
 * run has ended with its text in the box (`settled`). Each way is off where
 * the last answer found no stop that way; until the first answer, both are on.
 */
export function chevrons(lights: boolean, settled: boolean, ways: Ways | undefined): Chevrons {
  return {
    shown: lights && settled,
    previous: ways?.previous ?? true,
    next: ways?.next ?? true,
  };
}
