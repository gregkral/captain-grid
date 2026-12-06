/**
 * Finding the managed environment, or building it, once however many ask.
 *
 * What this layer can be wrong about is how many builds happen and who waits
 * for whom: a comparison that finds the environment builds nothing, two that
 * start together build one, and a second window waits for the first window's
 * build rather than racing it through the same staging directory. The build
 * itself is `managed.ts`'s and is a stub here.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CANCELLED, EngineError } from "./errors.ts";
import type { Built, Inspected } from "./managed.ts";
import { Provisioner, holdLock, located, provision } from "./provision.ts";
import type { Provided, ProvisionSources } from "./provision.ts";
import type { SetupEvent } from "./setup.ts";
import type { Cancellation } from "./supervise.ts";

const INTERPRETER = "/storage/environment/bin/python";
const BUILT: Built = {
  state: "built",
  interpreter: INTERPRETER,
  version: { major: 3, minor: 14, micro: 7 },
};

/** A switch the test flips, shaped like the host's token. */
function switchable(): Cancellation & { cancel(): void } {
  const listeners = new Set<() => void>();
  let cancelled = false;
  return {
    get cancelled() {
      return cancelled;
    },
    onCancel(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    cancel() {
      cancelled = true;
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

/** A promise the test settles when it chooses to. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** What provisioning asks of the world, written down as it is asked. */
function recording(
  over: { found?: Inspected; built?: Built; lock?: ProvisionSources["lock"] } = {},
) {
  const events: string[] = [];
  let found: Inspected = over.found ?? { state: "absent" };
  const sources: ProvisionSources = {
    inspect: async () => found,
    lock:
      over.lock ??
      (async () => {
        events.push("lock");
        return async () => void events.push("unlock");
      }),
    build: async () => {
      events.push("build");
      const built = over.built ?? BUILT;
      found = built.state === "built" ? { state: "current" } : found;
      return built;
    },
  };
  return { events, sources };
}

function provide(sources: ProvisionSources, options: Parameters<typeof provision>[2] = {}) {
  return provision(INTERPRETER, sources, options);
}

describe("provision", () => {
  test("builds the environment when there is none, holding the lock while it does", async () => {
    const { events, sources } = recording();
    assert.deepEqual(await provide(sources), BUILT);
    assert.deepEqual(events, ["lock", "build", "unlock"]);
  });

  test("builds nothing when the environment is already there", async () => {
    const { events, sources } = recording({ found: { state: "current" } });
    assert.deepEqual(await provide(sources), { state: "present", interpreter: INTERPRETER });
    assert.deepEqual(events, ["lock", "unlock"]);
  });

  test("builds again when asked to, even over an environment already there", async () => {
    const { events, sources } = recording({ found: { state: "current" } });
    assert.deepEqual(await provide(sources, { rebuild: true }), BUILT);
    assert.deepEqual(events, ["lock", "build", "unlock"]);
  });

  test("builds again over an environment the pins have moved on from, and says why", async () => {
    const why = "Captain Grid's Python environment was built with polars 1.43.0, …";
    const { events, sources } = recording({ found: { state: "stale", why } });
    const logged: string[] = [];
    assert.deepEqual(await provide(sources, { log: (text) => logged.push(text) }), BUILT);
    assert.deepEqual(events, ["lock", "build", "unlock"]);
    assert.deepEqual(logged, [why]);
  });

  test("uses what another window built while this one waited for the lock", async () => {
    const { events, sources } = recording();
    let found: Inspected = { state: "absent" };
    sources.inspect = async () => found;
    sources.lock = async (waiting) => {
      waiting("another VS Code window");
      found = { state: "current" };
      events.push("lock");
      return async () => void events.push("unlock");
    };
    assert.deepEqual(await provide(sources), { state: "present", interpreter: INTERPRETER });
    assert.deepEqual(events, ["lock", "unlock"]);
  });

  test("says it is waiting for another window, rather than looking stuck", async () => {
    const reported: SetupEvent[] = [];
    const logged: string[] = [];
    const { sources } = recording({
      lock: async (waiting) => {
        waiting("process 4242");
        return async () => {};
      },
    });
    await provide(sources, {
      report: (event) => reported.push(event),
      log: (text) => logged.push(text),
    });
    assert.deepEqual(reported.slice(0, 3), [
      { kind: "fresh" },
      { step: "waiting", state: "now" },
      { step: "waiting", state: "done" },
    ]);
    assert.match(logged[0], /process 4242/);
  });

  test("a setup for an environment that is absent is a fresh install", async () => {
    const reported: SetupEvent[] = [];
    await provide(recording().sources, { report: (event) => reported.push(event) });
    assert.deepEqual(reported[0], { kind: "fresh" });
  });

  test("a setup for an environment the pins have moved on from is an update", async () => {
    const reported: SetupEvent[] = [];
    const { sources } = recording({ found: { state: "stale", why: "polars moved" } });
    await provide(sources, { report: (event) => reported.push(event) });
    assert.deepEqual(reported[0], { kind: "update" });
  });

  test("reports no wait when the lock was free", async () => {
    const reported: SetupEvent[] = [];
    await provide(recording().sources, { report: (event) => reported.push(event) });
    assert.ok(!reported.some((event) => "step" in event && event.step === "waiting"));
  });

  test("a build that ends well ends setup ready", async () => {
    const reported: SetupEvent[] = [];
    await provide(recording().sources, { report: (event) => reported.push(event) });
    assert.deepEqual(reported.at(-1), { end: { state: "ready" } });
  });

  test("an environment another window built ends setup ready", async () => {
    const reported: SetupEvent[] = [];
    const { sources } = recording({ found: { state: "current" } });
    await provide(sources, { report: (event) => reported.push(event) });
    assert.deepEqual(reported.at(-1), { end: { state: "ready" } });
  });

  test("a failed build ends setup failed, with the reason the build gives", async () => {
    const reported: SetupEvent[] = [];
    const { sources } = recording({ built: { state: "failed", reason: "no network" } });
    await provide(sources, { report: (event) => reported.push(event) });
    assert.deepEqual(reported.at(-1), { end: { state: "failed", reason: "no network" } });
  });

  test("a build that could not reach the internet ends setup failed and offline", async () => {
    const reported: SetupEvent[] = [];
    const { sources } = recording({
      built: { state: "failed", reason: "it needs to download Python", offline: true },
    });
    await provide(sources, { report: (event) => reported.push(event) });
    assert.deepEqual(reported.at(-1), {
      end: { state: "failed", reason: "it needs to download Python", offline: true },
    });
  });

  test("a cancelled build ends setup stopped", async () => {
    const reported: SetupEvent[] = [];
    const { sources } = recording({ built: { state: "cancelled" } });
    await provide(sources, { report: (event) => reported.push(event) });
    assert.deepEqual(reported.at(-1), { end: { state: "stopped" } });
  });

  test("a wait for another window cancelled before the lock came ends setup stopped", async () => {
    const reported: SetupEvent[] = [];
    const { sources } = recording({
      lock: async (waiting) => {
        waiting("process 4242");
        return undefined;
      },
    });
    await provide(sources, { report: (event) => reported.push(event) });
    assert.deepEqual(reported, [
      { kind: "fresh" },
      { step: "waiting", state: "now" },
      { end: { state: "stopped" } },
    ]);
  });

  test("a wait cancelled before the lock came builds nothing", async () => {
    const { events, sources } = recording({ lock: async () => undefined });
    assert.deepEqual(await provide(sources), { state: "cancelled" });
    assert.deepEqual(events, []);
  });

  test("lets go of the lock when the build fails", async () => {
    const failed: Built = { state: "failed", reason: "no network" };
    const { events, sources } = recording({ built: failed });
    assert.deepEqual(await provide(sources), failed);
    assert.deepEqual(events, ["lock", "build", "unlock"]);
  });

  test("lets go of the lock when the build throws", async () => {
    const { events, sources } = recording();
    sources.build = async () => {
      throw new Error("disk gone");
    };
    await assert.rejects(provide(sources), /disk gone/);
    assert.deepEqual(events, ["lock", "unlock"]);
  });
});

describe("Provisioner", () => {
  test("answers with the environment on disk without building", async () => {
    let runs = 0;
    const provisioner = new Provisioner(
      INTERPRETER,
      async () => true,
      async () => {
        runs += 1;
        return BUILT;
      },
    );
    assert.deepEqual(await provisioner.interpreter(), {
      state: "present",
      interpreter: INTERPRETER,
    });
    assert.equal(runs, 0);
  });

  test("builds when there is nothing on disk", async () => {
    const asked: boolean[] = [];
    const provisioner = new Provisioner(
      INTERPRETER,
      async () => false,
      async (rebuild) => {
        asked.push(rebuild);
        return BUILT;
      },
    );
    assert.deepEqual(await provisioner.interpreter(), BUILT);
    assert.deepEqual(asked, [false]);
  });

  test("two comparisons started together build one environment, and both get it", async () => {
    const finish = deferred<Provided>();
    let runs = 0;
    const provisioner = new Provisioner(
      INTERPRETER,
      async () => false,
      () => {
        runs += 1;
        return finish.promise;
      },
    );
    const first = provisioner.interpreter();
    const second = provisioner.interpreter();
    finish.resolve(BUILT);
    assert.deepEqual(await Promise.all([first, second]), [BUILT, BUILT]);
    assert.equal(runs, 1);
  });

  test("a comparison started during a build waits on it, even with an environment on disk", async () => {
    const finish = deferred<Provided>();
    let runs = 0;
    const provisioner = new Provisioner(
      INTERPRETER,
      async () => true,
      () => {
        runs += 1;
        return finish.promise;
      },
    );
    const rebuilding = provisioner.build();
    const waiting = provisioner.interpreter();
    finish.resolve(BUILT);
    assert.deepEqual(await Promise.all([rebuilding, waiting]), [BUILT, BUILT]);
    assert.equal(runs, 1);
  });

  test("asking to build during a build joins it rather than starting another", async () => {
    const finish = deferred<Provided>();
    const asked: boolean[] = [];
    const provisioner = new Provisioner(
      INTERPRETER,
      async () => false,
      (rebuild) => {
        asked.push(rebuild);
        return finish.promise;
      },
    );
    const first = provisioner.interpreter();
    // Past the look at the disk, which is where the build starts.
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(provisioner.building, true);
    const second = provisioner.build();
    finish.resolve(BUILT);
    await Promise.all([first, second]);
    assert.deepEqual(asked, [false]);
    assert.equal(provisioner.building, false);
  });

  test("a build that has finished is not the one the next request waits on", async () => {
    const results: Provided[] = [{ state: "failed", reason: "no network" }, BUILT];
    const provisioner = new Provisioner(
      INTERPRETER,
      async () => false,
      async () => results.shift()!,
    );
    assert.equal((await provisioner.interpreter()).state, "failed");
    assert.deepEqual(await provisioner.interpreter(), BUILT);
  });

  test("a build that throws is not left as the build in progress", async () => {
    let throws = true;
    const provisioner = new Provisioner(
      INTERPRETER,
      async () => false,
      async () => {
        if (throws) {
          throws = false;
          throw new Error("disk gone");
        }
        return BUILT;
      },
    );
    await assert.rejects(provisioner.interpreter(), /disk gone/);
    assert.deepEqual(await provisioner.interpreter(), BUILT);
  });
});

describe("located", () => {
  test("is the interpreter, whether it was found or built", () => {
    assert.equal(located({ state: "present", interpreter: INTERPRETER }), INTERPRETER);
    assert.equal(located(BUILT), INTERPRETER);
  });

  test("is the reason, when the environment could not be built", () => {
    assert.deepEqual(located({ state: "failed", reason: "no network" }), { reason: "no network" });
  });

  test("is the cancel the user made, which a comparison ends on without a word", () => {
    assert.throws(
      () => located({ state: "cancelled" }),
      (failure: unknown) => failure instanceof EngineError && failure.code === CANCELLED,
    );
  });
});

describe("holdLock", () => {
  const directory = () => mkdtempSync(join(tmpdir(), "captain-grid-lock-"));

  test("takes a lock nobody holds, naming this process in it, and gives it back", async () => {
    const path = join(directory(), "environment.lock");
    const release = await holdLock(path, () => assert.fail("nobody held it"));
    assert.ok(release);
    assert.equal(readFileSync(path, "utf8"), String(process.pid));
    await release();
    assert.equal(existsSync(path), false);
  });

  test("makes the storage directory it locks in, which a fresh install has not got", async () => {
    const path = join(directory(), "not", "yet", "environment.lock");
    const release = await holdLock(path, () => {});
    assert.ok(release);
    await release();
  });

  test("waits for a live holder to let go, and says who it is waiting for", async () => {
    const path = join(directory(), "environment.lock");
    const first = await holdLock(path, () => {});
    const waited: string[] = [];
    let taken = false;
    const second = holdLock(path, (holder) => waited.push(holder), undefined, 5).then((release) => {
      taken = true;
      return release;
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(taken, false);
    assert.equal(waited.length, 1);
    assert.match(waited[0], new RegExp(`${process.pid}`));
    await first!();
    const release = await second;
    assert.ok(release);
    await release();
  });

  test("takes over a lock whose holder has died, which a killed window leaves behind", async () => {
    const path = join(directory(), "environment.lock");
    // No process has pid 2^22 on any platform VS Code runs on.
    writeFileSync(path, String(2 ** 22));
    const release = await holdLock(path, () => assert.fail("the holder is dead"));
    assert.ok(release);
    assert.equal(readFileSync(path, "utf8"), String(process.pid));
    await release();
  });

  test("stops waiting when cancelled, and leaves the holder's lock alone", async () => {
    const path = join(directory(), "environment.lock");
    const first = await holdLock(path, () => {});
    const cancellation = switchable();
    const second = holdLock(path, () => cancellation.cancel(), cancellation, 5);
    assert.equal(await second, undefined);
    assert.equal(readFileSync(path, "utf8"), String(process.pid));
    await first!();
  });
});
