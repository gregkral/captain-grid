/**
 * What the explorer's selection resolves to, which is the whole of the
 * one-step entry point that can be wrong.
 *
 * Everything else about `captainGrid.compareSelected` is VS Code's: the `when`
 * clause decides when the item is offered and the host decides what a refusal
 * looks like on screen. What is decided here is which file becomes which side
 * and what happens when the selection is not a pair — and the refusals are
 * asserted as sentences because a count the user is not told is the same as no
 * refusal at all.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { pairSelection } from "./selection.ts";

describe("pairSelection", () => {
  test("pairs two files in the order the explorer handed them", () => {
    assert.deepEqual(pairSelection(["/data/before.csv", "/data/after.csv"]), {
      paired: { left: "/data/before.csv", right: "/data/after.csv" },
    });
  });

  test("keeps that order when the explorer hands them the other way round", () => {
    assert.deepEqual(pairSelection(["/data/after.csv", "/data/before.csv"]), {
      paired: { left: "/data/after.csv", right: "/data/before.csv" },
    });
  });

  test("refuses one file, and says what to do with it", () => {
    const pairing = pairSelection(["/data/before.csv"]);
    assert.match("refused" in pairing ? pairing.refused : "", /two files.*Select for Compare/s);
  });

  test("refuses an empty selection rather than opening nothing", () => {
    assert.ok("refused" in pairSelection([]));
  });

  test("refuses more than two, and says how many there were", () => {
    const pairing = pairSelection(["/a.csv", "/b.csv", "/c.csv", "/d.csv"]);
    assert.match("refused" in pairing ? pairing.refused : "", /4/);
  });

  test("names the files when there are too many, so one the user cannot see is shown", () => {
    const pairing = pairSelection(["/data/old.csv", "/data/b.xlsx", "/data/bb.csv"]);
    assert.match(
      "refused" in pairing ? pairing.refused : "",
      /3 are selected: old\.csv, b\.xlsx, bb\.csv\./,
    );
  });

  test("refuses the same file twice, which is a pair of one", () => {
    assert.ok("refused" in pairSelection(["/data/before.csv", "/data/before.csv"]));
  });

  test("pairs a workbook with a parquet, whatever the pair is made of", () => {
    assert.deepEqual(pairSelection(["/data/q1.xlsx", "/data/q1.parquet"]), {
      paired: { left: "/data/q1.xlsx", right: "/data/q1.parquet" },
    });
  });

  test("pairs whatever the case the extension is written in", () => {
    assert.ok("paired" in pairSelection(["/data/BEFORE.CSV", "/data/after.Xlsx"]));
  });

  test("refuses a file it cannot read, rather than handing it to the engine", () => {
    const pairing = pairSelection(["/data/before.csv", "/data/notes.txt"]);
    assert.match(
      "refused" in pairing ? pairing.refused : "",
      /Parquet.*1 of the 2 selected is not one/s,
    );
  });

  test("says how many of the selection it cannot read", () => {
    const pairing = pairSelection(["/data/before.csv", "/data", "/data/notes.txt"]);
    assert.match("refused" in pairing ? pairing.refused : "", /2 of the 3 selected are not one/);
  });

  // Three items, one of them not tabular: what the explorer hands over when it
  // already held a file the user could not see before they Cmd-clicked two more
  // (ADR-0037).
  test("takes the two it can read out of a selection that also holds their folder", () => {
    assert.deepEqual(pairSelection(["/data", "/data/before.csv", "/data/after.csv"]), {
      paired: { left: "/data/before.csv", right: "/data/after.csv" },
    });
  });
});
