/**
 * The [[output viewer]]s' engines as a pool: at most so many running, the one
 * used longest ago closed to make room, an idle one closed by itself, and a
 * busy one never closed from under what it is answering. Over a clock the
 * test moves by hand.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { OutputPool } from "./output-pool.ts";
import type { Clock } from "./output-pool.ts";

/** A clock whose time moves only when `pass` says. */
function handClock() {
  let now = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  let next = 1;
  const clock: Clock = {
    setTimeout(run, ms) {
      const id = next++;
      timers.set(id, { at: now + ms, run });
      return id;
    },
    clearTimeout(timer) {
      timers.delete(timer as number);
    },
  };
  const pass = (ms: number) => {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= now) {
        timers.delete(id);
        timer.run();
      }
    }
  };
  return { clock, pass };
}

/** A member that records whether it was closed. */
function member(name: string) {
  return {
    name,
    closed: false,
    close() {
      this.closed = true;
    },
  };
}

describe("the output pool", () => {
  test("closes the one used longest ago to make room", () => {
    const { clock } = handClock();
    const pool = new OutputPool(2, 1000, clock);
    const [a, b, c] = [member("a"), member("b"), member("c")];
    pool.add(a);
    pool.add(b);
    pool.use(a)();
    pool.add(c);
    assert.deepEqual([a.closed, b.closed, c.closed], [false, true, false]);
    assert.equal(pool.size, 2);
  });

  test("closes one left alone for the idle time, and not one asked something since", () => {
    const { clock, pass } = handClock();
    const pool = new OutputPool(3, 1000, clock);
    const [a, b] = [member("a"), member("b")];
    pool.add(a);
    pool.add(b);
    pass(600);
    pool.use(b)();
    pass(600);
    assert.deepEqual([a.closed, b.closed], [true, false]);
    pass(600);
    assert.equal(b.closed, true);
    assert.equal(pool.size, 0);
  });

  test("never closes a member while it is answering, and starts its clock when it has", () => {
    const { clock, pass } = handClock();
    const pool = new OutputPool(1, 1000, clock);
    const [a, b] = [member("a"), member("b")];
    pool.add(a);
    const done = pool.use(a);
    pass(5000);
    pool.add(b);
    assert.equal(a.closed, false, "a busy member is not closed by the idle clock or the cap");
    assert.equal(pool.size, 2, "the newcomer is let in over the cap");
    done();
    assert.equal(b.closed, false, "the newcomer is not closed as the busy one finishes");
    pass(999);
    assert.equal(a.closed, false);
    pass(1);
    assert.equal(a.closed, true);
  });

  test("counts overlapping asks, so the first answered does not start the clock", () => {
    const { clock, pass } = handClock();
    const pool = new OutputPool(3, 1000, clock);
    const a = member("a");
    pool.add(a);
    const first = pool.use(a);
    const second = pool.use(a);
    first();
    first();
    pass(2000);
    assert.equal(a.closed, false);
    second();
    pass(1000);
    assert.equal(a.closed, true);
  });

  test("forgets a removed member without closing it", () => {
    const { clock, pass } = handClock();
    const pool = new OutputPool(1, 1000, clock);
    const [a, b] = [member("a"), member("b")];
    pool.add(a);
    pool.remove(a);
    pool.add(b);
    pass(5000);
    assert.equal(a.closed, false);
    assert.equal(pool.has(a), false);
    assert.equal(
      pool.use(a).call(undefined),
      undefined,
      "asking of a member not running does nothing",
    );
  });

  test("closes everything on dispose", () => {
    const pool = new OutputPool(3, 1000, handClock().clock);
    const [a, b] = [member("a"), member("b")];
    pool.add(a);
    pool.add(b);
    pool.dispose();
    assert.deepEqual([a.closed, b.closed, pool.size], [true, true, 0]);
  });
});
