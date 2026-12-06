/**
 * The grid's questions object (`questions.ts`): each answer settles the
 * question asked under its id, in whatever order the host answers.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { WHOLE_FILE, type FromView, type ToView } from "./messages.ts";
import { Questions } from "./questions.ts";

/** A host that holds each question until the test answers it. */
function host() {
  const posted: FromView[] = [];
  const questions = new Questions((message) => posted.push(message));
  /** The id the `n`th message was asked under. */
  const idOf = (n: number) => (posted[n] as { id: number }).id;
  return { posted, questions, idOf };
}

describe("questions", () => {
  test("each answer settles its own question, answered out of order", async () => {
    const { posted, questions, idOf } = host();
    const comparison = questions.comparison;
    const window = comparison.window(0, 10, WHOLE_FILE);
    const position = comparison.locate(7, WHOLE_FILE);
    const found = comparison.seek(3, "next", WHOLE_FILE);
    const tally = comparison.tally(3, WHOLE_FILE);
    const map = comparison.map(40);
    const filter = comparison.filter(WHOLE_FILE);
    assert.deepEqual(
      posted.map((message) => message.type),
      ["window", "locate", "seek", "tally", "map", "filter"],
    );
    const drawn = { buckets: 40, rows: 9, counts: [], first: [] };
    const answers: ToView[] = [
      {
        type: "filtered",
        id: idOf(5),
        rows: null,
        left_out: { left: [], right: [] },
        holding: ["a"],
      },
      { type: "map", id: idOf(4), map: drawn as never },
      { type: "tallied", id: idOf(3), tally: { before: 1, of: 4 } },
      { type: "found", id: idOf(2), position: null },
      { type: "position", id: idOf(1), position: 12 },
      { type: "window", id: idOf(0), json: '{"rows":[]}' },
    ];
    for (const answer of answers) {
      assert.equal(questions.answer(answer), true);
    }
    assert.equal(await window, '{"rows":[]}');
    assert.equal(await position, 12);
    assert.equal(await found, null);
    assert.deepEqual(await tally, { before: 1, of: 4 });
    assert.equal(await map, drawn);
    assert.deepEqual(await filter, { left_out: { left: [], right: [] }, holding: ["a"] });
  });

  test("a viewer's stats, copy and Copy as Python settle under their ids", async () => {
    const { posted, questions, idOf } = host();
    const viewer = questions.viewer;
    const stats = viewer.stats("price", "left", WHOLE_FILE);
    const copy = viewer.copy({
      lens: WHOLE_FILE,
      rows: null,
      opened: [],
      columns: ["price"],
      sides: ["left"],
      header: true,
    });
    const polars = viewer.polars(WHOLE_FILE);
    assert.deepEqual(
      posted.map((message) => message.type),
      ["stats", "copy", "polars"],
    );
    questions.answer({ type: "copied", id: idOf(2) });
    questions.answer({ type: "copied", id: idOf(1) });
    questions.answer({ type: "stats", id: idOf(0), stats: { column: "price" } as never });
    assert.equal(await polars, undefined);
    assert.equal(await copy, undefined);
    assert.deepEqual(await stats, { column: "price" });
  });

  test("the selection figures are asked as a copy is, less the header, and settle under their id", async () => {
    const { posted, questions, idOf } = host();
    const asking = questions.comparison.figures({
      lens: WHOLE_FILE,
      rows: [{ sorted: false, first: 1, last: 2 }],
      opened: [[3, 4]],
      columns: ["price"],
      sides: ["left"],
    });
    assert.deepEqual(posted, [
      {
        type: "figures",
        id: idOf(0),
        lens: WHOLE_FILE,
        rows: [{ sorted: false, first: 1, last: 2 }],
        opened: [[3, 4]],
        columns: ["price"],
        sides: ["left"],
      },
    ]);
    const left = { count: 2, numbers: 2, sum: 3.5, mean: 1.75, decimals: 2 };
    questions.answer({ type: "figures", id: idOf(0), figures: { left } });
    assert.deepEqual(await asking, { left });
  });

  test("a step to a filter match is asked in either tab, and settles with its stop (ADR-0113)", async () => {
    for (const asks of [host().questions.comparison, host().questions.viewer]) {
      const { posted, questions, idOf } = host();
      const tab = asks.kind === "comparison" ? questions.comparison : questions.viewer;
      const from = { position: 2, side: null, slot: null };
      const asking = tab.match(from, "next", ["a", "c"], WHOLE_FILE);
      assert.deepEqual(posted, [
        {
          type: "match",
          id: idOf(0),
          from,
          direction: "next",
          shown: ["a", "c"],
          lens: WHOLE_FILE,
        },
      ]);
      const answer = { stop: { position: 5, side: null, slot: "c" }, more: false };
      questions.answer({ type: "matched", id: idOf(0), answer });
      assert.deepEqual(await asking, answer);
    }
  });

  test("a comparison's stats name the side they are of, and settle under their id", async () => {
    const { posted, questions, idOf } = host();
    const stats = questions.comparison.stats("price", "right", WHOLE_FILE);
    assert.deepEqual(posted, [
      { type: "stats", id: idOf(0), column: "price", side: "right", lens: WHOLE_FILE },
    ]);
    questions.answer({ type: "stats", id: idOf(0), stats: { column: "price" } as never });
    assert.deepEqual(await stats, { column: "price" });
  });

  test("failed with an id rejects that question with its words", async () => {
    const { questions, idOf } = host();
    const first = questions.comparison.locate(1, WHOLE_FILE);
    const second = questions.comparison.locate(2, WHOLE_FILE);
    // Still the tab's, whose banner says it.
    assert.equal(
      questions.answer({ type: "failed", id: idOf(1), message: "The engine stopped." }),
      false,
    );
    await assert.rejects(second, { message: "The engine stopped." });
    questions.answer({ type: "position", id: idOf(0), position: 4 });
    assert.equal(await first, 4);
  });

  test("an answer whose id is not waiting is dropped", async () => {
    const { questions, idOf } = host();
    const asked = questions.comparison.locate(1, WHOLE_FILE);
    // An answer to a question from before a reload, and one already settled.
    assert.equal(questions.answer({ type: "position", id: 999, position: 1 }), true);
    questions.answer({ type: "position", id: idOf(0), position: 5 });
    assert.equal(questions.answer({ type: "position", id: idOf(0), position: 6 }), true);
    assert.equal(await asked, 5);
  });

  test("every other message is the tab's", () => {
    const { questions } = host();
    assert.equal(questions.answer({ type: "failed", message: "The file is gone." }), false);
    assert.equal(questions.answer({ type: "help" } as ToView), false);
  });

  test("a cancel says which run, and is not a question", () => {
    const { posted, questions } = host();
    questions.comparison.cancel("filter");
    questions.viewer.cancel("stats");
    questions.comparison.cancel("figures");
    assert.deepEqual(posted, [
      { type: "cancelFilter" },
      { type: "cancelStats" },
      { type: "cancelFigures" },
    ]);
  });
});
