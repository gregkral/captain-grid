/**
 * When a [[hover card]] opens and closes, away from the DOM.
 *
 * Each test drives the controls as a user does and reads what the module
 * answers. The clock is `mock.timers`, so no test waits in real time.
 */
import { test, describe, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { HOVER_WAIT, HOVER_CARRY_OVER, HoverCards, type HoverCard } from "./hover.ts";

/** What the module answered, in order: "open" and "close", with the card's name. */
let said: string[];
let cards: HoverCards;

/**
 * A card that writes what it is told to `said`. With `empty`, it has nothing
 * to show, so it says it did not open.
 */
function card(name: string, empty = false): HoverCard {
  return cards.card({
    show: () => {
      said.push(`open ${name}`);
      return !empty;
    },
    hide: () => said.push(`close ${name}`),
  });
}

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  said = [];
  cards = new HoverCards({
    now: () => Date.now(),
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  });
});

afterEach(() => mock.timers.reset());

describe("a hover", () => {
  test("opens no card before the wait ends", () => {
    const copy = card("copy");
    copy.enter();
    mock.timers.tick(HOVER_WAIT - 1);
    assert.deepEqual(said, []);
  });

  test("opens the card when the wait ends", () => {
    const copy = card("copy");
    copy.enter();
    mock.timers.tick(HOVER_WAIT);
    assert.deepEqual(said, ["open copy"]);
  });

  test("that leaves before the wait ends opens no card", () => {
    const copy = card("copy");
    copy.enter();
    mock.timers.tick(HOVER_WAIT - 100);
    copy.leave();
    mock.timers.tick(HOVER_WAIT * 4);
    assert.deepEqual(said, []);
  });

  test("that leaves an open card closes it at once", () => {
    const copy = card("copy");
    copy.enter();
    mock.timers.tick(HOVER_WAIT);
    copy.leave();
    assert.deepEqual(said, ["open copy", "close copy"]);
  });

  test("that stays 500 ms opens no card, and the card opens at 1000 ms", () => {
    const copy = card("copy");
    copy.enter();
    mock.timers.tick(500);
    assert.deepEqual(said, []);
    mock.timers.tick(500);
    assert.deepEqual(said, ["open copy"]);
  });

  test("is 1000 ms, and the carry-over about 300 ms", () => {
    assert.equal(HOVER_WAIT, 1000);
    assert.equal(HOVER_CARRY_OVER, 300);
  });
});

describe("the focus", () => {
  test("that a key moved opens the card at once", () => {
    card("copy").focus(true);
    assert.deepEqual(said, ["open copy"]);
  });

  test("that the tab gives back opens no card", () => {
    const save = card("save");
    save.focus(false);
    mock.timers.tick(HOVER_WAIT * 4);
    assert.deepEqual(said, []);
  });

  test("that the tab gives back leaves a hover to open the card after the wait", () => {
    const save = card("save");
    save.focus(false);
    save.enter();
    mock.timers.tick(HOVER_WAIT - 1);
    assert.deepEqual(said, []);
    mock.timers.tick(1);
    assert.deepEqual(said, ["open save"]);
  });

  test("that the tab gives back inside a wait leaves the wait to open the card", () => {
    const save = card("save");
    save.enter();
    mock.timers.tick(100);
    save.focus(false);
    mock.timers.tick(HOVER_WAIT - 101);
    assert.deepEqual(said, []);
    mock.timers.tick(1);
    assert.deepEqual(said, ["open save"]);
  });

  test("opens the card at once inside a wait, and the wait opens it no second time", () => {
    const copy = card("copy");
    copy.enter();
    mock.timers.tick(100);
    copy.focus(true);
    mock.timers.tick(HOVER_WAIT);
    assert.deepEqual(said, ["open copy"]);
  });

  test("that goes closes the card", () => {
    const copy = card("copy");
    copy.focus(true);
    copy.blur();
    assert.deepEqual(said, ["open copy", "close copy"]);
  });

  test("that goes starts no carry-over, so the next hover waits", () => {
    const copy = card("copy");
    const help = card("help");
    copy.focus(true);
    copy.blur();
    help.enter();
    mock.timers.tick(HOVER_WAIT - 1);
    assert.deepEqual(said, ["open copy", "close copy"]);
  });
});

describe("a card with nothing to show", () => {
  test("stays closed, so the next hover waits again", () => {
    const quiet = card("quiet", true);
    quiet.focus(true);
    quiet.leave();
    quiet.enter();
    mock.timers.tick(HOVER_WAIT - 1);
    assert.deepEqual(said, ["open quiet"]);
    mock.timers.tick(1);
    assert.deepEqual(said, ["open quiet", "open quiet"]);
  });

  test("is not held by a click", () => {
    const help = card("help", true);
    help.click();
    assert.equal(help.held, false);
  });
});

describe("after a card closes", () => {
  test("a hover on the next control inside the carry-over opens its card at once", () => {
    const help = card("help");
    const copy = card("copy");
    help.enter();
    mock.timers.tick(HOVER_WAIT);
    help.leave();
    mock.timers.tick(HOVER_CARRY_OVER - 50);
    copy.enter();
    assert.deepEqual(said, ["open help", "close help", "open copy"]);
  });

  test("a hover after the carry-over waits again", () => {
    const help = card("help");
    const copy = card("copy");
    help.enter();
    mock.timers.tick(HOVER_WAIT);
    help.leave();
    mock.timers.tick(HOVER_CARRY_OVER + 1);
    copy.enter();
    mock.timers.tick(HOVER_WAIT - 1);
    assert.deepEqual(said, ["open help", "close help"]);
    mock.timers.tick(1);
    assert.deepEqual(said, ["open help", "close help", "open copy"]);
  });

  test("a pass that opened no card starts no carry-over", () => {
    const help = card("help");
    const copy = card("copy");
    help.enter();
    mock.timers.tick(100);
    help.leave();
    copy.enter();
    assert.deepEqual(said, []);
  });
});

describe("a cancel, as Esc or a repaint gives", () => {
  test("stops a running wait", () => {
    const copy = card("copy");
    copy.enter();
    mock.timers.tick(100);
    copy.cancel();
    mock.timers.tick(HOVER_WAIT * 4);
    assert.deepEqual(said, []);
  });

  test("closes a held card at once, and the next hover waits", () => {
    const help = card("help");
    const copy = card("copy");
    help.click();
    help.cancel();
    assert.deepEqual(said, ["open help", "close help"]);
    assert.equal(help.held, false);
    copy.enter();
    mock.timers.tick(HOVER_WAIT - 1);
    assert.deepEqual(said, ["open help", "close help"]);
  });

  test("of an open card ends the carry-over that an earlier card started", () => {
    const changed = card("changed");
    const added = card("added");
    const next = card("next");
    changed.focus(true);
    changed.leave();
    added.enter();
    added.cancel();
    next.enter();
    mock.timers.tick(HOVER_WAIT - 1);
    assert.deepEqual(said, ["open changed", "close changed", "open added", "close added"]);
  });

  test("of a closed card keeps the carry-over", () => {
    const changed = card("changed");
    const added = card("added");
    changed.focus(true);
    changed.leave();
    added.cancel();
    added.enter();
    assert.deepEqual(said, ["open changed", "close changed", "open added"]);
  });
});

describe("a click", () => {
  test("opens the card at once inside a wait, and holds it when the pointer leaves", () => {
    const help = card("help");
    help.enter();
    mock.timers.tick(100);
    help.click();
    assert.deepEqual(said, ["open help"]);
    help.leave();
    mock.timers.tick(HOVER_WAIT);
    assert.deepEqual(said, ["open help"]);
  });

  test("on a held card closes it", () => {
    const help = card("help");
    help.click();
    help.click();
    assert.deepEqual(said, ["open help", "close help"]);
  });

  test("on a held card starts no carry-over, so the next hover waits", () => {
    const help = card("help");
    const copy = card("copy");
    help.click();
    help.click();
    copy.enter();
    mock.timers.tick(HOVER_WAIT - 1);
    assert.deepEqual(said, ["open help", "close help"]);
  });

  test("on a card that the hover opened holds it", () => {
    const help = card("help");
    help.enter();
    mock.timers.tick(HOVER_WAIT);
    help.click();
    help.leave();
    assert.deepEqual(said, ["open help"]);
  });
});

describe("a stop of the wait, as Esc gives to every card", () => {
  test("opens no card after it", () => {
    const copy = card("copy");
    copy.enter();
    mock.timers.tick(100);
    copy.stopWait();
    mock.timers.tick(HOVER_WAIT * 4);
    assert.deepEqual(said, []);
  });

  test("leaves an open card open", () => {
    const copy = card("copy");
    copy.focus(true);
    copy.stopWait();
    copy.leave();
    assert.deepEqual(said, ["open copy", "close copy"]);
  });
});
