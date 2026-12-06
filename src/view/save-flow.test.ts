/**
 * A tab's save flow (`save-flow.ts`) against a host of fakes: what the user is
 * told while a save runs and when it ends, and what the workspace remembers.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { CANCELLED, EngineError } from "../engine/errors.ts";
import type { GridQuestions, SaveWritten } from "../engine/questions.ts";
import type { SaveChoice } from "../save-memory.ts";
import { SaveFlow, type SaveHost } from "./save-flow.ts";

const ASKED = { lens: {}, opened: [], columns: ["0"] } as never;

/** A host whose dialog answers `chosen`, recording what it says and keeps. */
function host(chosen: string | undefined) {
  const said: string[] = [];
  const progress: { said: string; fraction: number | undefined }[] = [];
  const kept: SaveChoice[] = [];
  const fake: SaveHost = {
    where: async () => chosen,
    progress: (title, work) => {
      said.push(title);
      return work(
        { cancelled: false, onCancel: () => () => {} },
        (shown, fraction) => void progress.push({ said: shown, fraction }),
      );
    },
    saved: (shown) => void said.push(shown),
    failed: (shown) => void said.push(shown),
    remembered: () => kept.at(-1),
    remember: (_kind, choice) => void kept.push(choice),
  };
  return { fake, said, progress, kept };
}

const TAB = {
  kind: "viewer" as const,
  own: () => ["/data/people.csv"],
  folder: () => "/data",
  stems: () => ({ shown: "people.shown" }),
};

/** A handle whose save tells `rows` written, then answers, or fails with `failure`. */
function handle(told: [number, number][], failure?: unknown): GridQuestions<unknown> {
  return {
    save: async (_asked: unknown, _cancellation: unknown, written?: SaveWritten) => {
      for (const [rows, fraction] of told) {
        written?.(rows, fraction);
      }
      if (failure !== undefined) {
        throw failure;
      }
      return told.at(-1)?.[0] ?? 0;
    },
  } as unknown as GridQuestions<unknown>;
}

describe("a save's progress", () => {
  test("says the rows written so far under the notice's title", async () => {
    const { fake, said, progress } = host("/out/people.shown.csv");
    const flow = new SaveFlow(fake, TAB);
    const end = await flow.save(
      handle([
        [100_000, 0.5],
        [200_000, 1],
      ]),
      ASKED,
      "shown",
      "csv",
    );
    assert.deepEqual(end, { kind: "saved", rows: 200_000, path: "/out/people.shown.csv" });
    assert.deepEqual(progress, [
      { said: "100,000 rows written", fraction: 0.5 },
      { said: "200,000 rows written", fraction: 1 },
    ]);
    assert.deepEqual(said, [
      "Captain Grid: saving people.shown.csv",
      "Saved 200,000 rows to people.shown.csv.",
    ]);
  });
});

describe("the remembered choice", () => {
  test("is kept once a save is written", async () => {
    const { fake, kept } = host("/out/people.shown.parquet");
    await new SaveFlow(fake, TAB).save(handle([[3, 1]]), ASKED, "shown", "parquet");
    assert.deepEqual(kept, [{ format: "parquet", what: "shown" }]);
  });

  test("is not changed by a dialog the user closed", async () => {
    const { fake, kept } = host(undefined);
    const end = await new SaveFlow(fake, TAB).save(handle([[3, 1]]), ASKED, "shown", "xlsx");
    assert.deepEqual(end, { kind: "cancelled" });
    assert.deepEqual(kept, []);
  });

  test("is not changed by a refused, a cancelled or a failed save", async () => {
    const refused = host("/data/people.csv");
    await new SaveFlow(refused.fake, TAB).save(handle([[3, 1]]), ASKED, "shown", "csv");
    const cancelled = host("/out/a.csv");
    const stop = new EngineError(CANCELLED, "The save to a.csv was cancelled.");
    await new SaveFlow(cancelled.fake, TAB).save(handle([], stop), ASKED, "shown", "csv");
    const failed = host("/out/a.csv");
    await new SaveFlow(failed.fake, TAB).save(handle([], new Error("disk")), ASKED, "shown", "csv");
    assert.deepEqual([refused.kept, cancelled.kept, failed.kept], [[], [], []]);
  });
});
