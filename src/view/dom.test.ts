/** Where an icon's hover card goes, away from the DOM. */
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cardLeft, cardToward, placeUnder } from "./dom.ts";

const icon = { left: 100, right: 120 };

test("a card that fits opens at the icon's left edge", () => {
  assert.equal(cardLeft(icon, 200, 400), 100);
});

test("a card that does not fit ends at the icon's right edge", () => {
  assert.equal(cardLeft({ left: 300, right: 320 }, 200, 400), 120);
});

test("a card wider than the tab stays inside its left edge", () => {
  assert.equal(cardLeft({ left: 10, right: 30 }, 500, 400), 4);
});

test("a card toward the left ends at the anchor's left edge", () => {
  assert.equal(cardToward(icon, 60, 400, "left"), 40);
});

test("a card toward the left stays inside the tab's left edge", () => {
  assert.equal(cardToward(icon, 200, 400, "left"), 4);
});

test("a card toward the right starts at the anchor's right edge", () => {
  assert.equal(cardToward(icon, 200, 400, "right"), 120);
});

test("a card toward the right stays inside the tab's right edge", () => {
  assert.equal(cardToward(icon, 300, 400, "right"), 96);
});

afterEach(() => Reflect.deleteProperty(globalThis, "window"));

/**
 * Place a card whose text needs `needs` px, in a tab `tab` px wide, under an
 * icon at `icon`, and give its left edge and width. As a fixed card does in
 * the browser, it is as wide as its text needs, but no wider than the room
 * right of its left edge.
 */
function placed(needs: number, tab: number, icon: { left: number; right: number }) {
  Object.assign(globalThis, { window: { innerWidth: tab } });
  const style: Record<string, string> = {};
  const width = (): number => Math.min(needs, tab - Number.parseFloat(style.left!));
  const card = { style, hidden: true, getBoundingClientRect: () => ({ width: width() }) };
  const anchor = { getBoundingClientRect: () => ({ ...icon, bottom: 30 }) };
  placeUnder(card as unknown as HTMLElement, anchor as unknown as HTMLElement);
  return { left: Number.parseFloat(style.left!), width: width() };
}

test("a card at the tab's right edge keeps its full width and moves in", () => {
  const card = placed(320, 800, { left: 770, right: 792 });
  assert.deepEqual(card, { left: 792 - 320, width: 320 });
});

test("a card in a tab narrower than its limit fits the tab", () => {
  // The card's CSS limit in a narrow tab: the tab's width less a 32 px gutter (`.copytip`).
  const card = placed(300 - 32, 300, { left: 270, right: 292 });
  assert.equal(card.width, 268);
  assert.ok(card.left >= 4 && card.left + card.width <= 300 - 4);
});
