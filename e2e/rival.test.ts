import assert from "node:assert/strict";
import { test } from "node:test";
import { descendants, shownAs } from "./rival.ts";

// `ps -A -o pid=,ppid=,command=` as macOS prints it: pids right-aligned, then the command.
const LISTING = [
  "    1     0 /sbin/launchd",
  "  500     1 /Applications/Visual Studio Code.app/Contents/MacOS/Code --new-window",
  "  510   500 Code Helper (Plugin) --type=utility extensionHost",
  "  520   510 /env/bin/python -P -u -m captain_grid_engine",
  "  521   520 /env/bin/python -m captain_grid_engine.workbook_process",
  "  530   510 /env/bin/python -P -u -m captain_grid_engine",
  "  600     1 /other/bin/python -P -u -m captain_grid_engine",
  "  700   500 Code Helper (Renderer) --type=renderer",
].join("\n");

const ENGINE = /-m captain_grid_engine$/;

test("the engines under a window are each process under it whose command matches", () => {
  assert.deepEqual(descendants(LISTING, 500, ENGINE), [520, 530]);
});

test("an engine of another window is not under this one", () => {
  assert.deepEqual(descendants(LISTING, 700, ENGINE), []);
});

test("a match under a match is left to the runner, which watches each one's whole tree", () => {
  assert.deepEqual(descendants(LISTING, 500, /captain_grid_engine/), [520, 530]);
});

test("a listing with blank lines and a pid that is not a number is read", () => {
  assert.deepEqual(descendants(`\n${LISTING}\n  junk line\n`, 510, ENGINE), [520, 530]);
});

test("an id is found as the grid shows it, with or without a group separator", () => {
  const id = shownAs(10_000_123);
  for (const shown of ["10000123", "10,000,123", "10 000 123", "10 000 123", "10.000.123"]) {
    assert.match(shown, id, shown);
  }
});

test("an id is not found inside a longer number, nor as another number", () => {
  const id = shownAs(10_000_123);
  for (const shown of ["100001234", "110000123", "10000124", "10,000,12"]) {
    assert.doesNotMatch(shown, id, shown);
  }
});
