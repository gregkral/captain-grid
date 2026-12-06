import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Stop } from "./supervise.ts";

describe("a stop the tab trips", () => {
  test("is not stopped until it is tripped", () => {
    assert.equal(new Stop().cancelled, false);
  });

  test("tripped, it is stopped and says so to whoever is listening", () => {
    const stop = new Stop();
    let heard = 0;
    stop.onCancel(() => (heard += 1));
    stop.stop();
    assert.equal(stop.cancelled, true);
    assert.equal(heard, 1);
  });

  test("says so once, however many times it is tripped", () => {
    const stop = new Stop();
    let heard = 0;
    stop.onCancel(() => (heard += 1));
    stop.stop();
    stop.stop();
    assert.equal(heard, 1);
  });

  test("a listener that stopped listening is not told", () => {
    const stop = new Stop();
    let heard = 0;
    const leave = stop.onCancel(() => (heard += 1));
    leave();
    stop.stop();
    assert.equal(heard, 0);
  });
});
