/**
 * A viewer tab's recent filters, stepped through with ↑ and ↓ in the [[filter bar]].
 *
 * As a shell's history is: ↑ goes back to older runs, ↓ forward again, and
 * past the newest is what was being typed before stepping began.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { HELD, NO_HISTORY, afterRun, stepped, typed, type FilterHistory } from "./history.ts";

/** A history of `runs`, oldest first. */
function ran(...runs: string[]): FilterHistory {
  return runs.reduce(afterRun, NO_HISTORY);
}

/** The texts ↑ or ↓ would show, pressed `times` times from `box`, and where that leaves it. */
function pressed(history: FilterHistory, box: string, keys: Array<-1 | 1>): string[] {
  const shown: string[] = [];
  let now = history;
  let text = box;
  for (const step of keys) {
    const next = stepped(now, text, step);
    if (next) {
      now = next.history;
      text = next.text;
    }
    shown.push(text);
  }
  return shown;
}

describe("a tab's filter history", () => {
  test("↑ steps back through the runs, newest first, and stops at the oldest", () => {
    assert.deepEqual(pressed(ran("a", "b", "c"), "", [-1, -1, -1, -1]), ["c", "b", "a", "a"]);
  });

  test("↓ steps forward again, and past the newest is what was being typed", () => {
    assert.deepEqual(pressed(ran("a", "b"), "draft", [-1, -1, 1, 1, 1]), [
      "b",
      "a",
      "b",
      "draft",
      "draft",
    ]);
  });

  test("↓ with nothing stepped to does nothing", () => {
    assert.equal(stepped(ran("a"), "draft", 1), undefined);
  });

  test("↑ with no runs does nothing", () => {
    assert.equal(stepped(NO_HISTORY, "draft", -1), undefined);
  });

  test("↑ passes over a run that is already in the box, as it is after running it", () => {
    assert.deepEqual(pressed(ran("a", "b"), "b", [-1, 1]), ["a", "b"]);
    assert.equal(stepped(ran("a"), "a", -1), undefined);
  });

  test("a run again moves to the newest rather than being held twice", () => {
    assert.deepEqual(ran("a", "b", "a").runs, ["b", "a"]);
  });

  test("a run is held without the spaces around it, and an empty one not at all", () => {
    assert.deepEqual(ran(" a ", "  ", "").runs, ["a"]);
  });

  test("only the most recent runs are held", () => {
    const many = Array.from({ length: HELD + 5 }, (_, at) => `run ${at}`);
    const history = ran(...many);
    assert.equal(history.runs.length, HELD);
    assert.equal(history.runs[0], "run 5");
  });

  test("typing ends the stepping: ↑ starts again from the newest, and ↓ comes back to it", () => {
    const history = ran("a", "b", "c");
    const back = stepped(stepped(history, "", -1)!.history, "c", -1)!;
    assert.equal(back.text, "b");
    const edited = typed(back.history);
    assert.deepEqual(pressed(edited, "b and x", [-1, 1]), ["c", "b and x"]);
  });

  test("a run ends the stepping too", () => {
    const history = stepped(ran("a", "b"), "", -1)!.history;
    assert.deepEqual(pressed(afterRun(history, "b"), "b", [-1]), ["a"]);
  });
});
