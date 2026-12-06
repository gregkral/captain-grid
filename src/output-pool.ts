/**
 * How many [[output viewer]]s have an engine running, and for how long
 * (ADR-0052).
 *
 * A notebook can hold dozens of outputs and each engine is a Python process
 * of its own — 68 MB before it holds any data — so the engines are a pool
 * rather than one per output: at most `CAP` run at once, the one used longest
 * ago closing to make room, and one left alone for `IDLE_MS` closing by
 * itself. Closing an output's engine costs the user nothing they can see: the
 * rows it drew stay drawn, and the next thing it asks reopens the snapshot it
 * already has.
 *
 * A member that is answering something is never closed from under it, by
 * either rule: its idle clock starts when it goes quiet, and a newcomer that
 * finds every member busy is let in over the cap rather than kept waiting on
 * a pass the user asked for. The pool is over the cap only for as long as
 * that lasts plus the idle time: closing the busy one as it answers would take
 * the answer's engine away, and closing the newcomer the one being looked at.
 *
 * Pure over the clock, which a test hands in.
 */
import type { Clock as LoadingClock } from "./view/loading.ts";

/** How many output engines run at once. */
export const CAP = 3;
/** How long an output engine runs with nothing asked of it. */
export const IDLE_MS = 5 * 60 * 1000;

/** What the pool keeps: something it can close. */
export interface Member {
  close(): void;
}

/** The two things the pool asks of a clock: its timers, and not the time. */
export type Clock = Pick<LoadingClock, "setTimeout" | "clearTimeout">;

export class OutputPool<M extends Member> {
  #cap: number;
  #idle: number;
  #clock: Clock;
  /** Every running member, the one used longest ago first. */
  #order: M[] = [];
  #busy = new Map<M, number>();
  #timers = new Map<M, unknown>();

  constructor(cap = CAP, idle = IDLE_MS, clock: Clock = globalThis) {
    this.#cap = cap;
    this.#idle = idle;
    this.#clock = clock;
  }

  /** How many are running. */
  get size(): number {
    return this.#order.length;
  }

  /** Whether `member` is running, as far as the pool knows. */
  has(member: M): boolean {
    return this.#order.includes(member);
  }

  /** A member has started: make room for it, and start its clock. */
  add(member: M): void {
    this.#forget(member);
    this.#order.push(member);
    this.#trim(member);
    this.#wait(member);
  }

  /** Close the least recently used until the cap holds, never `spared` nor a busy one. */
  #trim(spared?: M): void {
    while (this.#order.length > this.#cap) {
      const oldest = this.#order.find((one) => one !== spared && !this.#busy.get(one));
      if (!oldest) {
        break;
      }
      this.#close(oldest);
    }
  }

  /**
   * `member` is asked something: it is the most recently used, and its clock
   * stops until `done` is called. Nothing, and `done` does nothing, for a
   * member the pool is not running.
   */
  use(member: M): () => void {
    if (!this.has(member)) {
      return () => {};
    }
    this.#order.splice(this.#order.indexOf(member), 1);
    this.#order.push(member);
    this.#busy.set(member, (this.#busy.get(member) ?? 0) + 1);
    this.#stopClock(member);
    let finished = false;
    return () => {
      if (finished || !this.has(member)) {
        return;
      }
      finished = true;
      const left = (this.#busy.get(member) ?? 1) - 1;
      if (left > 0) {
        return void this.#busy.set(member, left);
      }
      this.#busy.delete(member);
      this.#wait(member);
    };
  }

  /** `member` has stopped by itself, or its output is gone: the pool forgets it without closing it. */
  remove(member: M): void {
    this.#forget(member);
  }

  /** Close every member. */
  dispose(): void {
    for (const member of [...this.#order]) {
      this.#close(member);
    }
  }

  #close(member: M): void {
    this.#forget(member);
    member.close();
  }

  #forget(member: M): void {
    const at = this.#order.indexOf(member);
    if (at >= 0) {
      this.#order.splice(at, 1);
    }
    this.#busy.delete(member);
    this.#stopClock(member);
  }

  #wait(member: M): void {
    this.#stopClock(member);
    this.#timers.set(
      member,
      this.#clock.setTimeout(() => {
        this.#timers.delete(member);
        if (this.has(member) && !this.#busy.get(member)) {
          this.#close(member);
        }
      }, this.#idle),
    );
  }

  #stopClock(member: M): void {
    if (this.#timers.has(member)) {
      this.#clock.clearTimeout(this.#timers.get(member));
      this.#timers.delete(member);
    }
  }
}
