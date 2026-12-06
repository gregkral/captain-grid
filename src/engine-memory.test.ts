/**
 * The [[engine memory]] item in VS Code's status bar (ADR-0098): what it says,
 * for which tab, when it hides, and which engine samples. Against stand-in
 * engines, so what is asserted is what the host tells them and what the item
 * shows.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { EngineMemoryItem, engineMemory } from "./engine-memory.ts";
import type { Shown, Titled } from "./engine-memory.ts";
import type { EngineMemory } from "./engine/questions.ts";
import type { MemoryReport } from "./engine/client.ts";

/**
 * A stand-in engine: what it was told, how many single samples it was asked
 * for, and a way to make it report. The peak is the value now unless given.
 */
function engine() {
  const told: boolean[] = [];
  const asked = { samples: 0 };
  const listeners: Array<(report: MemoryReport) => void> = [];
  const handle: EngineMemory = {
    sampling: (on) => told.push(on),
    sample: () => asked.samples++,
    onMemory: (listener) => listeners.push(listener),
  };
  const report = (bytes: number, peak = bytes) =>
    listeners.forEach((each) => each({ bytes, peak }));
  return { handle, told, asked, report };
}

/**
 * A tab as the host names it to the item: a viewer of `data.csv` unless
 * given. A test changes its title as the host's tab changes its own.
 */
function titled(named: Partial<Titled> = {}): Titled {
  return { kind: "viewer", title: "data.csv", ...named };
}

/** An item and what it last showed. Each tab names itself. */
function item() {
  const drawn: Shown[] = [];
  const memory = new EngineMemoryItem<object>(
    (shown) => drawn.push(shown),
    (held) => ({ ...titled(), ...held }),
  );
  return { memory, shown: () => drawn.at(-1) };
}

describe("the engine memory's number", () => {
  test("is in whole MB below 1,000 MB", () => {
    assert.equal(engineMemory(412_400_000), "412 MB");
    assert.equal(engineMemory(999_000_000), "999 MB");
  });

  test("is in GB with one decimal from 1,000 MB", () => {
    assert.equal(engineMemory(1_000_000_000), "1.0 GB");
    assert.equal(engineMemory(1_049_000_000), "1.0 GB");
    assert.equal(engineMemory(12_400_000_000), "12.4 GB");
  });

  test("is rounded, not cut", () => {
    assert.equal(engineMemory(412_500_000), "413 MB");
    assert.equal(engineMemory(999_600_000), "1.0 GB");
    assert.equal(engineMemory(1_050_000_000), "1.1 GB");
  });
});

describe("the engine memory item", () => {
  test("shows the active tab's engine memory as it is reported", () => {
    const { memory, shown } = item();
    const tab = {};
    const one = engine();
    memory.held(tab, one.handle);
    memory.inFront(tab);
    one.report(412_000_000);
    assert.deepEqual(shown(), {
      text: "$(pulse) 412 MB",
      tooltip: [
        "**Engine memory** · 1 tab · 412 MB",
        "",
        "---",
        "",
        "| | | |",
        "|:-|:-|-:|",
        "| $(table) | **data\\.csv** | **412 MB** |",
        "",
        "---",
        "",
        "*This tab's peak: 412 MB. Updated every 2 s.*",
      ].join("\n"),
      label: "Captain Grid engine memory 412 MB",
    });
    one.report(1_600_000_000);
    assert.equal(shown()?.text, "$(pulse) 1.6 GB");
  });

  test("changes to the tab the user moves to", () => {
    const { memory, shown } = item();
    const [first, second] = [{}, {}];
    const [one, two] = [engine(), engine()];
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.inFront(first);
    one.report(412_000_000);
    two.report(2_300_000_000);
    assert.equal(shown()?.text, "$(pulse) 412 MB");
    memory.inFront(second);
    assert.equal(shown()?.text, "$(pulse) 2.3 GB");
  });

  test("hides when the active editor is not a Captain Grid tab", () => {
    const { memory, shown } = item();
    const tab = {};
    const one = engine();
    memory.held(tab, one.handle);
    memory.inFront(tab);
    one.report(412_000_000);
    memory.inFront(undefined);
    assert.equal(shown(), undefined);
  });

  test("hides for a tab with no engine yet: setup runs, or no file is chosen", () => {
    const { memory, shown } = item();
    memory.inFront({});
    assert.equal(shown(), undefined);
  });

  test("hides for an engine that has not reported: an unknown system", () => {
    const { memory, shown } = item();
    const tab = {};
    memory.held(tab, engine().handle);
    memory.inFront(tab);
    assert.equal(shown(), undefined);
  });

  test("hides after the tab's engine ends or crashes", () => {
    const { memory, shown } = item();
    const tab = {};
    const one = engine();
    memory.held(tab, one.handle);
    memory.inFront(tab);
    one.report(412_000_000);
    memory.ended(tab);
    assert.equal(shown(), undefined);
    one.report(500_000_000);
    assert.equal(shown(), undefined, "a report of an ended engine is not shown");
  });

  test("shows a retried engine's reports, not the crashed one's", () => {
    const { memory, shown } = item();
    const tab = {};
    const [crashed, retried] = [engine(), engine()];
    memory.held(tab, crashed.handle);
    memory.inFront(tab);
    crashed.report(412_000_000);
    memory.held(tab, retried.handle);
    assert.equal(shown(), undefined, "the new engine has not reported yet");
    crashed.report(500_000_000);
    retried.report(300_000_000);
    assert.equal(shown()?.text, "$(pulse) 300 MB");
  });
});

describe("which engine samples", () => {
  test("only the active tab's: the old one stops and the new one starts", () => {
    const { memory } = item();
    const [first, second] = [{}, {}];
    const [one, two] = [engine(), engine()];
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    assert.deepEqual([one.told, two.told], [[], []], "no tab is in front yet");
    memory.inFront(first);
    assert.deepEqual([one.told, two.told], [[true], []]);
    memory.inFront(second);
    assert.deepEqual([one.told, two.told], [[true, false], [true]]);
  });

  test("none when the active editor is not a Captain Grid tab, and again when the tab comes back", () => {
    const { memory } = item();
    const tab = {};
    const one = engine();
    memory.held(tab, one.handle);
    memory.inFront(tab);
    memory.inFront(undefined);
    memory.inFront(tab);
    assert.deepEqual(one.told, [true, false, true]);
  });

  test("is told once, though the tab in front is said again", () => {
    const { memory } = item();
    const tab = {};
    const one = engine();
    memory.held(tab, one.handle);
    memory.inFront(tab);
    memory.inFront(tab);
    assert.deepEqual(one.told, [true]);
  });

  test("an engine that comes to a tab already in front starts at once", () => {
    const { memory } = item();
    const tab = {};
    const [crashed, retried] = [engine(), engine()];
    memory.inFront(tab);
    memory.held(tab, crashed.handle);
    assert.deepEqual(crashed.told, [true]);
    memory.held(tab, retried.handle);
    assert.deepEqual(retried.told, [true]);
  });

  test("an engine whose tab closes is told nothing more", () => {
    const { memory } = item();
    const [first, second] = [{}, {}];
    const [one, two] = [engine(), engine()];
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.inFront(first);
    memory.ended(first);
    memory.inFront(second);
    assert.deepEqual([one.told, two.told], [[true], [true]]);
  });
});

/** The hover card's lines from its rule to its second rule: the table, header and all. */
function table(tooltip: string | undefined): string[] {
  const lines = (tooltip ?? "").split("\n");
  return lines.slice(lines.indexOf("---") + 2, lines.lastIndexOf("---") - 1);
}

/** The hover card's lines for each tab, after the table's header. */
function rows(tooltip: string | undefined): string[] {
  return table(tooltip).slice(2);
}

describe("the engine memory item's hover card", () => {
  test("is a heading, a rule, a table, a rule and the peak line", () => {
    const { memory, shown } = item();
    const front = titled({ title: "sales_2025.parquet" });
    const one = engine();
    memory.held(front, one.handle);
    memory.inFront(front);
    one.report(412_000_000, 1_600_000_000);
    assert.equal(
      shown()?.tooltip,
      [
        "**Engine memory** · 1 tab · 412 MB",
        "",
        "---",
        "",
        "| | | |",
        "|:-|:-|-:|",
        "| $(table) | **sales\\_2025\\.parquet** | **412 MB** |",
        "",
        "---",
        "",
        "*This tab's peak: 1.6 GB. Updated every 2 s.*",
      ].join("\n"),
    );
  });

  test("heads the count and the total of the tabs whose engine has reported", () => {
    const { memory, shown } = item();
    const [first, second, third, fourth] = [titled(), titled(), titled(), titled()];
    const [one, two, three] = [engine(), engine(), engine()];
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.held(third, three.handle);
    memory.held(fourth, engine().handle);
    memory.inFront(first);
    one.report(412_000_000);
    two.report(300_000_000);
    three.report(400_000_000);
    assert.equal(shown()?.tooltip.split("\n")[0], "**Engine memory** · 3 tabs · 1.1 GB");
  });

  test("gives the tab in front first and bold, then the others from the largest", () => {
    const { memory, shown } = item();
    const [first, second, third, silent] = [
      titled({ title: "small.csv" }),
      titled({ title: "big.csv" }),
      titled({ title: "front.csv" }),
      titled({ title: "silent.csv" }),
    ];
    const [one, two, three] = [engine(), engine(), engine()];
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.held(third, three.handle);
    memory.held(silent, engine().handle);
    memory.inFront(third);
    one.report(212_000_000);
    two.report(2_600_000_000);
    three.report(412_000_000);
    assert.deepEqual(rows(shown()?.tooltip), [
      "| $(table) | **front\\.csv** | **412 MB** |",
      "| $(table) | big\\.csv | 2.6 GB |",
      "| $(table) | small\\.csv | 212 MB |",
    ]);
  });

  test("leaves out a tab whose engine has ended", () => {
    const { memory, shown } = item();
    const [first, second] = [titled(), titled()];
    const [one, two] = [engine(), engine()];
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.inFront(first);
    one.report(412_000_000);
    two.report(300_000_000);
    memory.ended(second);
    assert.equal(shown()?.tooltip.split("\n")[0], "**Engine memory** · 1 tab · 412 MB");
    assert.equal(rows(shown()?.tooltip).length, 1);
  });

  test("gives 5 lines, then one muted line for the other tabs and their total", () => {
    const { memory, shown } = item();
    const all = Array.from({ length: 7 }, (_, at) => titled({ title: `${at}.csv` }));
    const engines = all.map(() => engine());
    all.forEach((each, at) => memory.held(each, engines[at].handle));
    memory.inFront(all[0]);
    engines.forEach((each, at) => each.report((at + 1) * 100_000_000));
    assert.deepEqual(rows(shown()?.tooltip), [
      "| $(table) | **0\\.csv** | **100 MB** |",
      "| $(table) | 6\\.csv | 700 MB |",
      "| $(table) | 5\\.csv | 600 MB |",
      "| $(table) | 4\\.csv | 500 MB |",
      "| $(table) | 3\\.csv | 400 MB |",
      "| | *2 more tabs* | *500 MB* |",
    ]);
  });

  test("gives each kind of tab its icon", () => {
    const { memory, shown } = item();
    const all = [
      titled({ kind: "viewer", title: "v" }),
      titled({ kind: "comparison", title: "c" }),
      titled({ kind: "snapshot", title: "s" }),
    ];
    const engines = all.map(() => engine());
    all.forEach((each, at) => memory.held(each, engines[at].handle));
    memory.inFront(all[0]);
    engines.forEach((each, at) => each.report((3 - at) * 100_000_000));
    assert.deepEqual(rows(shown()?.tooltip), [
      "| $(table) | **v** | **300 MB** |",
      "| $(diff) | c | 200 MB |",
      "| $(debug) | s | 100 MB |",
    ]);
  });

  test("cuts a title longer than 32 characters in the middle, so its end stays", () => {
    const { memory, shown } = item();
    const [first, second] = [
      titled({ title: "events_2024_q1_full_export_v2.pq" }),
      titled({ title: "events_2024_q1_full_export_v22.pq" }),
    ];
    const [one, two] = [engine(), engine()];
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.inFront(first);
    one.report(200_000_000);
    two.report(100_000_000);
    assert.deepEqual(rows(shown()?.tooltip), [
      "| $(table) | **events\\_2024\\_q1\\_full\\_export\\_v2\\.pq** | **200 MB** |",
      "| $(table) | events\\_2024\\_q1\\_…ll\\_export\\_v22\\.pq | 100 MB |",
    ]);
  });

  test("shows a title as it is, with no Markdown read in it", () => {
    const { memory, shown } = item();
    const front = titled({ title: "*a*_b_|c|[d](e)<f>$(g)" });
    const one = engine();
    memory.held(front, one.handle);
    memory.inFront(front);
    one.report(100_000_000);
    assert.deepEqual(rows(shown()?.tooltip), [
      "| $(table) | **\\*a\\*\\_b\\_\\|c\\|\\[d\\](e\\)\\<f\\>\\$(g\\)** | **100 MB** |",
    ]);
  });

  test("shows a tab's new title at the next draw", () => {
    const { memory, shown } = item();
    const front = titled({ kind: "comparison", title: "a.csv ↔ b.csv" });
    const one = engine();
    memory.held(front, one.handle);
    memory.inFront(front);
    one.report(100_000_000);
    front.title = "a.csv ↔ c.csv";
    one.report(100_000_000);
    assert.deepEqual(rows(shown()?.tooltip), ["| $(diff) | **a\\.csv ↔ c\\.csv** | **100 MB** |"]);
  });

  test("gives the peak of the tab in front, not of another", () => {
    const { memory, shown } = item();
    const [first, second] = [titled(), titled()];
    const [one, two] = [engine(), engine()];
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.inFront(first);
    one.report(412_000_000, 4_900_000_000);
    two.report(300_000_000, 8_000_000_000);
    assert.equal(
      shown()?.tooltip.split("\n").at(-1),
      "*This tab's peak: 4.9 GB. Updated every 2 s.*",
    );
  });
});

describe("which engines are asked for one sample", () => {
  test("every other open tab's, when the tab in front changes", () => {
    const { memory } = item();
    const [first, second, third] = [{}, {}, {}];
    const [one, two, three] = [engine(), engine(), engine()];
    memory.inFront(first);
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.held(third, three.handle);
    const before = [one, two, three].map((each) => each.asked.samples);
    memory.inFront(second);
    assert.deepEqual(
      [one, two, three].map((each, at) => each.asked.samples - before[at]),
      [1, 0, 1],
    );
  });

  test("none when the tab in front is said again, or no Captain Grid tab is in front", () => {
    const { memory } = item();
    const [first, second] = [{}, {}];
    const [one, two] = [engine(), engine()];
    memory.inFront(first);
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    const before = [one, two].map((each) => each.asked.samples);
    memory.inFront(first);
    memory.inFront(undefined);
    assert.deepEqual(
      [one, two].map((each) => each.asked.samples),
      before,
    );
  });

  test("an engine that comes to a tab not in front, so that the total counts it", () => {
    const { memory } = item();
    const [first, second] = [{}, {}];
    const [one, two] = [engine(), engine()];
    memory.inFront(first);
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    assert.deepEqual([one.asked.samples, two.asked.samples], [0, 1]);
  });
});

describe("the captainGrid.showEngineMemory setting", () => {
  test("off: the item hides, and the engine in front is told to stop", () => {
    const { memory, shown } = item();
    const tab = {};
    const one = engine();
    memory.held(tab, one.handle);
    memory.inFront(tab);
    one.report(412_000_000);
    memory.settingChanged(false);
    assert.equal(shown(), undefined);
    assert.deepEqual(one.told, [true, false]);
    assert.equal(memory.on, false);
  });

  test("off: no engine samples, and none is asked for one sample", () => {
    const { memory, shown } = item();
    const [first, second, third] = [{}, {}, {}];
    const [one, two, three] = [engine(), engine(), engine()];
    memory.settingChanged(false);
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.inFront(first);
    memory.inFront(second);
    memory.held(third, three.handle);
    for (const each of [one, two, three]) {
      assert.deepEqual([each.told, each.asked.samples], [[], 0]);
    }
    two.report(300_000_000);
    assert.equal(shown(), undefined, "a report sent before the change shows nothing");
  });

  test("off from the start: the item never shows", () => {
    const drawn: Shown[] = [];
    const memory = new EngineMemoryItem(
      (shown) => drawn.push(shown),
      () => titled(),
      false,
    );
    const tab = {};
    const one = engine();
    memory.held(tab, one.handle);
    memory.inFront(tab);
    one.report(412_000_000);
    assert.deepEqual([drawn.at(-1), one.told, memory.on], [undefined, [], false]);
  });

  test("on again: the engine in front starts, the others are asked for one sample, and the item shows the first report", () => {
    const { memory, shown } = item();
    const [first, second] = [{}, {}];
    const [one, two] = [engine(), engine()];
    memory.held(first, one.handle);
    memory.held(second, two.handle);
    memory.inFront(first);
    one.report(412_000_000);
    two.report(300_000_000);
    memory.settingChanged(false);
    const before = [one, two].map((each) => each.asked.samples);
    memory.settingChanged(true);
    assert.deepEqual(one.told, [true, false, true]);
    assert.deepEqual(
      [one, two].map((each, at) => each.asked.samples - before[at]),
      [0, 1],
    );
    assert.equal(shown(), undefined, "no number from before the change");
    one.report(500_000_000);
    assert.equal(shown()?.text, "$(pulse) 500 MB");
    assert.equal(
      shown()?.tooltip.split("\n")[0],
      "**Engine memory** · 1 tab · 500 MB",
      "the total counts only reports made since",
    );
  });

  test("said again, changes nothing", () => {
    const { memory } = item();
    const tab = {};
    const one = engine();
    memory.held(tab, one.handle);
    memory.inFront(tab);
    memory.settingChanged(true);
    assert.deepEqual([one.told, one.asked.samples], [[true], 0]);
  });
});
