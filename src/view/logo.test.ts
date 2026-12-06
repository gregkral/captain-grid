import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { logoFile } from "./logo.ts";

// `make logo` writes this from logo.ts; a change to the mark that is not
// written out again fails here.
test("the editor tab's icon is the mark as logo.ts draws it", () => {
  assert.equal(readFileSync("media/tab.svg", "utf8"), logoFile());
});

test("the extension icon is a 256px PNG", () => {
  const png = readFileSync("media/icon.png");
  assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
  assert.equal(png.readUInt32BE(16), 256);
  assert.equal(png.readUInt32BE(20), 256);
});
