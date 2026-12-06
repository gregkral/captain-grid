/**
 * The kept arrangements, away from the DOM (ADR-0032, amendment of 2026-11-11).
 *
 * The questions only this file can get wrong: *which sheet* an arrangement
 * comes back on, by sheet in a viewer and by pair of sheets in a comparison,
 * and *what is forgotten* when a side is pointed at another file.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Arrangements } from "./arrangements.ts";

describe("kept arrangements", () => {
  test("a sheet not seen yet has nothing kept", () => {
    const kept = new Arrangements<string>();
    assert.equal(kept.take({ left: "Orders", right: "" }), undefined);
  });

  test("a viewer's sheet gives back what was kept on it", () => {
    const kept = new Arrangements<string>();
    kept.keep({ left: "Orders", right: "" }, "pinned id");
    kept.keep({ left: "Customers", right: "" }, "sorted by name");
    assert.equal(kept.take({ left: "Orders", right: "" }), "pinned id");
    assert.equal(kept.take({ left: "Customers", right: "" }), "sorted by name");
  });

  test("a comparison keeps one arrangement per pair of sheets", () => {
    const kept = new Arrangements<string>();
    kept.keep({ left: "Orders", right: "Orders" }, "same sheets");
    kept.keep({ left: "Customers", right: "Orders" }, "crossed sheets");
    assert.equal(kept.take({ left: "Orders", right: "Customers" }), undefined);
    assert.equal(kept.take({ left: "Customers", right: "Orders" }), "crossed sheets");
    assert.equal(kept.take({ left: "Orders", right: "Orders" }), "same sheets");
  });

  test("a sheet name that holds the separator is not mixed with another pair", () => {
    const kept = new Arrangements<string>();
    kept.keep({ left: "a\u0000b", right: "" }, "one");
    assert.equal(kept.take({ left: "a", right: "b" }), undefined);
  });

  test("an arrangement taken back is the sheet's on screen, and kept no more", () => {
    const kept = new Arrangements<string>();
    kept.keep({ left: "Orders", right: "" }, "pinned id");
    kept.take({ left: "Orders", right: "" });
    assert.equal(kept.take({ left: "Orders", right: "" }), undefined);
  });

  test("leaving a sheet again keeps what it has now", () => {
    const kept = new Arrangements<string>();
    kept.keep({ left: "Orders", right: "" }, "pinned id");
    kept.keep({ left: "Orders", right: "" }, "pinned id and name");
    assert.equal(kept.take({ left: "Orders", right: "" }), "pinned id and name");
  });

  test("another file forgets every kept arrangement", () => {
    const kept = new Arrangements<string>();
    kept.keep({ left: "Orders", right: "Orders" }, "same sheets");
    kept.keep({ left: "Customers", right: "Orders" }, "crossed sheets");
    kept.forget();
    assert.equal(kept.take({ left: "Orders", right: "Orders" }), undefined);
    assert.equal(kept.take({ left: "Customers", right: "Orders" }), undefined);
  });

  test("an exchange mirrors every kept pair and changes what it holds", () => {
    const kept = new Arrangements<string>();
    kept.keep({ left: "Orders", right: "Customers" }, "one");
    kept.keep({ left: "Items", right: "Items" }, "two");
    kept.exchange((arrangement) => `${arrangement} mirrored`);
    assert.equal(kept.take({ left: "Orders", right: "Customers" }), undefined);
    assert.equal(kept.take({ left: "Customers", right: "Orders" }), "one mirrored");
    assert.equal(kept.take({ left: "Items", right: "Items" }), "two mirrored");
  });
});
