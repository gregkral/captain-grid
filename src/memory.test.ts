/**
 * What a comparison remembers per pair of paths and of sheets: its profile,
 * its widths, and which sheets the pair was last on.
 *
 * Against a store that stands in for VS Code's memento, so what is held is
 * what a pair opened next time would be told.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Described, Files, Profile, Source } from "./engine/comparison.ts";
import { askedOpening, PairMemory, sheetsAsked, sheetsRead } from "./memory.ts";
import { NO_HEADER_ROW, rememberedProfile } from "./view/profile.ts";

function store() {
  const held = new Map<string, unknown>();
  return {
    held,
    get: (key: string) => held.get(key),
    update: (key: string, value: unknown) => {
      if (value === undefined) {
        held.delete(key);
      } else {
        held.set(key, value);
      }
    },
  };
}

const PATHS = { left: "/a/old.xlsx", right: "/a/new.xlsx" };

function workbook(sheet: string, missing: string | null = null): Described {
  return {
    format: "xlsx",
    sheets: ["Orders", "Customers"],
    sheet,
    missing_sheet: missing,
    delimiter: null,
    detected_delimiter: null,
    encoding: null,
    detected_encoding: null,
    header_row: 0,
    headed: true,
    unsplit: false,
  };
}

const CSV: Described = {
  format: "csv",
  sheets: [],
  sheet: null,
  missing_sheet: null,
  delimiter: null,
  detected_delimiter: ",",
  encoding: null,
  detected_encoding: "utf-8",
  header_row: 0,
  headed: true,
  unsplit: false,
};

const on = (sheet: string): Files => ({ left: workbook(sheet), right: workbook(sheet) });

const source = (sheet: string | null): Source => ({
  sheet,
  delimiter: null,
  encoding: null,
  header_row: 0,
});

/** A profile as version 2 of the store wrote it: from before header rows, so with none. */
function older(key: string, sheet: string | null): unknown {
  const { header_row: _left, ...left } = source(sheet);
  const { header_row: _right, ...right } = source(sheet);
  return { ...profile(key, sheet), left, right };
}

function profile(key: string, sheet: string | null): Profile {
  return {
    key: [key],
    ignored: [],
    rules: {},
    epsilon: 0,
    spine: "left",
    origin: "chosen",
    left: source(sheet),
    right: source(sheet),
  };
}

describe("a remembered header row of none", () => {
  test("is kept per side with the pair, and not read back as row 0", () => {
    const memory = new PairMemory(store());
    const files = { left: { ...CSV, header_row: NO_HEADER_ROW }, right: CSV };
    memory.remember(PATHS, sheetsRead(files), files, {
      ...profile("column 1", null),
      left: { ...source(null), header_row: NO_HEADER_ROW },
    });
    const opened = memory.opening(PATHS);
    assert.deepEqual(opened?.left, { ...source(null), header_row: "none" });
    assert.deepEqual(opened?.right, source(null));
  });
});

describe("a remembered header row past the end of a file", () => {
  test("is forgotten for that side only, and the rest of the pair is kept", () => {
    const memory = new PairMemory(store());
    const files = { left: CSV, right: CSV };
    memory.remember(PATHS, sheetsRead(files), files, {
      ...profile("id", null),
      left: { ...source(null), delimiter: ";", header_row: 50 },
      right: { ...source(null), header_row: 3 },
    });
    memory.forgetHeaderRow(PATHS, "left");
    const opened = memory.opening(PATHS);
    assert.deepEqual(opened?.left, { ...source(null), delimiter: ";" });
    assert.deepEqual(opened?.right, { ...source(null), header_row: 3 });
    assert.deepEqual(opened?.key, ["id"]);
  });

  test("leaves a pair nothing was remembered for with nothing", () => {
    const held = store();
    new PairMemory(held).forgetHeaderRow(PATHS, "right");
    assert.equal(held.held.size, 0);
  });
});

describe("the sheets a comparison is of", () => {
  test("are the sheets read, or none for a file that is not a workbook", () => {
    assert.deepEqual(sheetsRead({ left: workbook("Customers"), right: CSV }), {
      left: "Customers",
      right: null,
    });
  });

  test("are the sheet a source named where the workbook has none of it", () => {
    // The pick stays remembered until another tab is pressed, so what it was
    // remembered under is what the pair is of.
    assert.deepEqual(sheetsRead({ left: workbook("Orders", "Gone"), right: workbook("Orders") }), {
      left: "Gone",
      right: "Orders",
    });
  });

  test("asked by a source that names none are the first", () => {
    assert.deepEqual(
      sheetsAsked({ left: source(null), right: source("Customers") }, on("Orders")),
      {
        left: "Orders",
        right: "Customers",
      },
    );
  });
});

describe("a pair's memory", () => {
  test("keeps two pairs of sheets apart", () => {
    const memory = new PairMemory(store());
    memory.remember(PATHS, sheetsRead(on("Orders")), on("Orders"), profile("order_id", "Orders"));
    memory.resize(PATHS, sheetsRead(on("Orders")), on("Orders"), { order_id: 90 });
    memory.remember(
      PATHS,
      sheetsRead(on("Customers")),
      on("Customers"),
      profile("customer_id", "Customers"),
    );
    memory.resize(PATHS, sheetsRead(on("Customers")), on("Customers"), { name: 200 });

    const orders = sheetsRead(on("Orders"));
    const customers = sheetsRead(on("Customers"));
    assert.deepEqual(rememberedProfile(memory.profile(PATHS, orders, on("Orders")))?.key, [
      "order_id",
    ]);
    assert.deepEqual(rememberedProfile(memory.profile(PATHS, customers, on("Customers")))?.key, [
      "customer_id",
    ]);
    assert.deepEqual(memory.widths(PATHS, orders, on("Orders")), { order_id: 90 });
    assert.deepEqual(memory.widths(PATHS, customers, on("Customers")), { name: 200 });
  });

  test("has nothing for a pair of sheets nobody configured", () => {
    const memory = new PairMemory(store());
    memory.remember(PATHS, sheetsRead(on("Orders")), on("Orders"), profile("order_id", "Orders"));

    const customers = sheetsRead(on("Customers"));
    assert.equal(memory.profile(PATHS, customers, on("Customers")), undefined);
    assert.equal(memory.widths(PATHS, customers, on("Customers")), undefined);
  });

  test("opens on the pair of sheets it was last on", () => {
    const memory = new PairMemory(store());
    memory.remember(PATHS, sheetsRead(on("Orders")), on("Orders"), profile("order_id", "Orders"));
    memory.remember(
      PATHS,
      sheetsRead(on("Customers")),
      on("Customers"),
      profile("customer_id", "Customers"),
    );
    assert.deepEqual(memory.opening(PATHS)?.key, ["customer_id"]);

    memory.resize(PATHS, sheetsRead(on("Orders")), on("Orders"), { order_id: 90 });
    assert.deepEqual(memory.opening(PATHS)?.key, ["order_id"]);
  });

  test("opens on nothing for a pair never remembered", () => {
    assert.equal(new PairMemory(store()).opening(PATHS), undefined);
  });

  test("opens on the sheets a read last landed on, with nothing kept for them", () => {
    const memory = new PairMemory(store());
    memory.remember(PATHS, sheetsRead(on("Orders")), on("Orders"), profile("order_id", "Orders"));
    memory.visit(PATHS, sheetsRead(on("Customers")), on("Customers"));

    // No roles and no word on whose the key is, so the engine proposes one.
    assert.deepEqual(memory.opening(PATHS), {
      key: [],
      ignored: [],
      rules: {},
      spine: "left",
      left: source("Customers"),
      right: source("Customers"),
    });
  });

  test("keeps what each pair of sheets had through a visit to another", () => {
    const memory = new PairMemory(store());
    memory.remember(PATHS, sheetsRead(on("Orders")), on("Orders"), profile("order_id", "Orders"));
    memory.resize(PATHS, sheetsRead(on("Orders")), on("Orders"), { order_id: 90 });
    memory.visit(PATHS, sheetsRead(on("Customers")), on("Customers"));
    memory.visit(PATHS, sheetsRead(on("Orders")), on("Orders"));

    assert.deepEqual(memory.opening(PATHS)?.key, ["order_id"]);
    assert.deepEqual(memory.widths(PATHS, sheetsRead(on("Orders")), on("Orders")), {
      order_id: 90,
    });
  });

  test("opens on nothing where what was kept is not a profile", () => {
    const held = store();
    held.update(`captainGrid.profile:${JSON.stringify([PATHS.left, PATHS.right])}`, { key: "id" });
    assert.equal(new PairMemory(held).opening(PATHS), undefined);
  });

  test("keeps a record from before the bump through a visit to another pair of sheets", () => {
    const held = store();
    held.update(`captainGrid.profile:${JSON.stringify([PATHS.left, PATHS.right])}`, {
      version: 2,
      profile: older("order_id", null),
    });
    held.update(`captainGrid.widths:${JSON.stringify([PATHS.left, PATHS.right])}`, {
      order_id: 90,
    });
    const memory = new PairMemory(held);

    memory.visit(PATHS, sheetsRead(on("Customers")), on("Customers"));
    assert.equal(memory.opening(PATHS)?.key.length, 0);
    memory.visit(PATHS, sheetsRead(on("Orders")), on("Orders"));

    assert.deepEqual(memory.opening(PATHS)?.key, ["order_id"]);
    assert.deepEqual(memory.widths(PATHS, sheetsRead(on("Orders")), on("Orders")), {
      order_id: 90,
    });
  });

  test("reads a record from before the bump as the profile of the sheets it names", () => {
    const held = store();
    held.update(`captainGrid.profile:${JSON.stringify([PATHS.left, PATHS.right])}`, {
      version: 2,
      profile: older("customer_id", "Customers"),
    });
    held.update(`captainGrid.widths:${JSON.stringify([PATHS.left, PATHS.right])}`, { name: 200 });
    const memory = new PairMemory(held);

    assert.deepEqual(memory.opening(PATHS)?.key, ["customer_id"]);
    const customers = sheetsRead(on("Customers"));
    assert.deepEqual(rememberedProfile(memory.profile(PATHS, customers, on("Customers")))?.key, [
      "customer_id",
    ]);
    assert.deepEqual(memory.widths(PATHS, customers, on("Customers")), { name: 200 });
    const orders = sheetsRead(on("Orders"));
    assert.equal(memory.profile(PATHS, orders, on("Orders")), undefined);
    assert.equal(memory.widths(PATHS, orders, on("Orders")), undefined);
  });

  test("reads a record from before the bump that names no sheet as the first sheets'", () => {
    const held = store();
    held.update(`captainGrid.profile:${JSON.stringify([PATHS.left, PATHS.right])}`, {
      version: 2,
      profile: older("order_id", null),
    });
    const memory = new PairMemory(held);

    const orders = sheetsRead(on("Orders"));
    assert.deepEqual(rememberedProfile(memory.profile(PATHS, orders, on("Orders")))?.key, [
      "order_id",
    ]);
    const customers = sheetsRead(on("Customers"));
    assert.equal(memory.profile(PATHS, customers, on("Customers")), undefined);
  });

  test("keeps what came from before the bump when one half of it is written again", () => {
    const held = store();
    held.update(`captainGrid.profile:${JSON.stringify([PATHS.left, PATHS.right])}`, {
      version: 2,
      profile: older("order_id", null),
    });
    const memory = new PairMemory(held);
    const orders = sheetsRead(on("Orders"));

    memory.resize(PATHS, orders, on("Orders"), { order_id: 90 });
    memory.remember(PATHS, sheetsRead(on("Customers")), on("Customers"), profile("x", "Customers"));

    assert.deepEqual(rememberedProfile(memory.profile(PATHS, orders, on("Orders")))?.key, [
      "order_id",
    ]);
    assert.deepEqual(memory.widths(PATHS, orders, on("Orders")), { order_id: 90 });
  });

  test("forgets widths returned to the default, without the old ones coming back", () => {
    const held = store();
    held.update(`captainGrid.widths:${JSON.stringify([PATHS.left, PATHS.right])}`, { name: 200 });
    const memory = new PairMemory(held);
    const orders = sheetsRead(on("Orders"));

    memory.resize(PATHS, orders, on("Orders"), {});

    assert.equal(memory.widths(PATHS, orders, on("Orders")), undefined);
  });

  test("remembers a pair of csv files as one pair, with no sheets", () => {
    const files = { left: CSV, right: CSV };
    const paths = { left: "/a/old.csv", right: "/a/new.csv" };
    const memory = new PairMemory(store());

    memory.remember(paths, sheetsRead(files), files, profile("id", null));
    memory.resize(paths, sheetsRead(files), files, { id: 80 });

    assert.deepEqual(memory.opening(paths)?.key, ["id"]);
    assert.deepEqual(rememberedProfile(memory.profile(paths, sheetsRead(files), files))?.key, [
      "id",
    ]);
    assert.deepEqual(memory.widths(paths, sheetsRead(files), files), { id: 80 });
  });

  test("reads a pair of csv files remembered before the bump", () => {
    const files = { left: CSV, right: CSV };
    const paths = { left: "/a/old.csv", right: "/a/new.csv" };
    const held = store();
    held.update(`captainGrid.profile:${JSON.stringify([paths.left, paths.right])}`, {
      version: 2,
      profile: older("id", null),
    });
    held.update(`captainGrid.widths:${JSON.stringify([paths.left, paths.right])}`, { id: 80 });
    const memory = new PairMemory(held);

    assert.deepEqual(memory.opening(paths)?.key, ["id"]);
    assert.deepEqual(memory.widths(paths, sheetsRead(files), files), { id: 80 });
  });

  test("an exchange replaces what the new order had with the profile in force", () => {
    // ADR-0067: B,A was compared before under another key and other widths.
    const exchanged = { left: PATHS.right, right: PATHS.left };
    const orders = sheetsRead(on("Orders"));
    const memory = new PairMemory(store());
    memory.remember(exchanged, orders, on("Orders"), profile("stale_id", "Orders"));
    memory.resize(exchanged, orders, on("Orders"), { stale_id: 300 });

    const applied = { ...profile("order_id", "Orders"), origin: "proposed" as const };
    memory.exchanged(exchanged, orders, on("Orders"), applied, { order_id: 90 });

    assert.deepEqual(memory.opening(exchanged), { ...applied, epsilon: 0 });
    assert.deepEqual(memory.widths(exchanged, orders, on("Orders")), { order_id: 90 });
    assert.equal(memory.opening(PATHS), undefined, "the first order is not written");
  });

  test("an exchange with no widths set leaves none of the new order's behind", () => {
    const exchanged = { left: PATHS.right, right: PATHS.left };
    const orders = sheetsRead(on("Orders"));
    const memory = new PairMemory(store());
    memory.resize(exchanged, orders, on("Orders"), { stale_id: 300 });

    memory.exchanged(exchanged, orders, on("Orders"), profile("order_id", "Orders"), {});

    assert.equal(memory.widths(exchanged, orders, on("Orders")), undefined);
  });
});

describe("the opening an agent's key or sheet makes", () => {
  const kept = {
    ...profile("code", "Orders"),
    ignored: ["id", "note"],
    origin: "proposed" as const,
  };

  test("is what was kept, where the agent asks for neither", () => {
    assert.equal(askedOpening(kept, {}), kept);
    assert.equal(askedOpening(undefined, {}), undefined);
  });

  test("is the kept profile with the agent's key, chosen, and the key no longer ignored", () => {
    assert.deepEqual(askedOpening(kept, { key: ["id", "region"] }), {
      ...kept,
      key: ["id", "region"],
      ignored: ["note"],
      origin: "chosen",
    });
  });

  test("is the agent's key alone, chosen, for a pair nothing was kept for", () => {
    assert.deepEqual(askedOpening(undefined, { key: ["id"] }), {
      key: ["id"],
      ignored: [],
      rules: {},
      spine: "left",
      origin: "chosen",
    });
  });

  test("is each side on the agent's sheet, with nothing kept for another sheet, so the engine proposes", () => {
    assert.deepEqual(askedOpening(kept, { sheet: "Customers" }), {
      key: [],
      ignored: [],
      rules: {},
      spine: "left",
      left: source("Customers"),
      right: source("Customers"),
    });
  });

  test("is each side on the agent's sheet, with the agent's key chosen", () => {
    assert.deepEqual(askedOpening(kept, { sheet: "Customers", key: ["id"] }), {
      key: ["id"],
      ignored: [],
      rules: {},
      spine: "left",
      origin: "chosen",
      left: source("Customers"),
      right: source("Customers"),
    });
  });

  test("is the link's whole profile, over what was kept, as a person's choice", () => {
    const carried = {
      ...profile("", "Customers"),
      key: [],
      ignored: ["a", "b"],
      origin: "chosen" as const,
    };
    assert.deepEqual(askedOpening(kept, { profile: carried }), carried);
  });
});
