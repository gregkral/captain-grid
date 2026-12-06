/**
 * Which way a wheel moves the grid: down or sideways, never both at once.
 *
 * A trackpad swipe is never exactly straight, and a grid that follows both
 * halves of it drifts sideways while the user reads down a column, or down
 * while they read along a row. So each event moves along the axis it mostly
 * points at and the other half is dropped.
 *
 * **Each event decides for itself.** Holding one axis for a whole gesture was
 * tried and reverted: macOS keeps sending a swipe's momentum after the fingers
 * lift, so the hold never lapsed and a sideways swipe straight after a
 * downwards one did not move at all.
 *
 * A shifted wheel with no sideways delta of its own is sideways, as a mouse
 * with one wheel has no other way to say it.
 *
 * No DOM: `main.ts` listens for the wheel and applies the answer.
 */

/** The part of a `WheelEvent` the choice reads. */
export type Wheel = Pick<WheelEvent, "deltaX" | "deltaY" | "shiftKey">;

/**
 * How far this wheel moves the panes sideways, or `undefined` when it moves
 * the grid down instead and its sideways half is dropped.
 */
export function sideways(wheel: Wheel): number | undefined {
  if (wheel.shiftKey && wheel.deltaX === 0) {
    return wheel.deltaY;
  }
  return Math.abs(wheel.deltaX) > Math.abs(wheel.deltaY) ? wheel.deltaX : undefined;
}
