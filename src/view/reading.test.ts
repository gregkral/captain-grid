/**
 * The one control, and the sentence it carries when a file has moved.
 *
 * ADR-0024: "the control is not merely available, it *lights*, and it names
 * which side changed".
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { control } from "./reading.ts";

describe("the refresh control", () => {
  test("a comparison of what is on disk carries it unlit, with nothing to say", () => {
    assert.deepEqual(control({ changed: [], ended: false }), {
      label: "Refresh",
      says: "Reads both files again.",
      tag: "",
      note: "",
      lit: false,
      off: false,
    });
  });

  test("a changed side lights it and is named", () => {
    const drawn = control({ changed: ["left"], ended: false });
    assert.equal(drawn.lit, true);
    assert.equal(drawn.note, "The left file has changed on disk.");
  });

  test("the other side is named as itself", () => {
    assert.equal(
      control({ changed: ["right"], ended: false }).note,
      "The right file has changed on disk.",
    );
  });

  test("both sides changed is one sentence, not two", () => {
    assert.equal(
      control({ changed: ["left", "right"], ended: false }).note,
      "Both files have changed on disk.",
    );
  });

  test("the side is named in a tag short enough to sit on the control", () => {
    assert.equal(control({ changed: ["left"], ended: false }).tag, "Left changed");
    assert.equal(control({ changed: ["right"], ended: false }).tag, "Right changed");
    assert.equal(control({ changed: ["left", "right"], ended: false }).tag, "Both changed");
  });

  test("the word on it never changes: it is one job", () => {
    assert.equal(control({ changed: [], ended: false }).label, "Refresh");
    assert.equal(control({ changed: ["left"], ended: false }).label, "Refresh");
  });

  test("snapshots whose session has ended, a debug session or a kernel, turn it off and say why", () => {
    const drawn = control({ changed: [], ended: "session" });
    assert.equal(drawn.off, true);
    assert.equal(drawn.lit, false);
    assert.equal(drawn.label, "Refresh");
    assert.equal(drawn.tag, "Session ended");
    assert.match(drawn.note, /session .* has ended/);
    assert.match(drawn.note, /debug session/);
    assert.match(drawn.note, /kernel/);
  });

  test("frames a cell compared turn it off from the start, and say to run the cell again", () => {
    const drawn = control({ changed: [], ended: "cell" });
    assert.equal(drawn.off, true);
    assert.equal(drawn.lit, false);
    assert.equal(drawn.label, "Refresh");
    assert.equal(drawn.tag, "Run the cell again");
    assert.match(drawn.note, /Run the cell again to compare/);
  });

  test("a frame compared with a file reads the file again, and says the frame needs the cell run again", () => {
    const drawn = control({ changed: [], ended: false, frame: "left" });
    assert.equal(drawn.off, false);
    assert.equal(drawn.lit, false);
    assert.equal(drawn.tag, "");
    assert.equal(drawn.says, "Reads the right file again.");
    assert.equal(
      drawn.note,
      "Refresh reads the right file again. The left side is the frame as the cell compared it: run the cell again to take it again.",
    );
  });

  test("a frame compared with a file that changed lights it, and still says what it reads", () => {
    const drawn = control({ changed: ["right"], ended: false, frame: "left" });
    assert.equal(drawn.lit, true);
    assert.equal(drawn.tag, "Right changed");
    assert.match(
      drawn.note,
      /^The right file has changed on disk\. Refresh reads the right file again\./,
    );
  });
});
