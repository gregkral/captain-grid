/**
 * The ways Captain Grid's environment can be unusable, and the sentence for each.
 *
 * There is one action behind all of them — build it (ADR-0034) — so what these
 * tests assert is that each lands in the state that offers it, under the one
 * code, and says which of them it is; never how it was reached.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ENVIRONMENT } from "./errors.ts";
import { describeEnvironment, environmentError, resolveEnvironment } from "./environment.ts";
import type { Probe } from "./environment.ts";

/** A probe result for an interpreter that is fine, unless told otherwise. */
function probed(over: Partial<Probe> = {}): Probe {
  return {
    version: { major: 3, minor: 14, micro: 1 },
    missing: [],
    packages: { polars: "1.44.2", fastexcel: "0.21.0" },
    ...over,
  };
}

/**
 * `resolveEnvironment` over facts rather than over a real interpreter, with a
 * repair that builds nothing better: what it hands back is probed the same.
 */
function resolve(interpreter: string | { reason: string } | undefined, probe: Probe | undefined) {
  return resolveEnvironment({
    activeInterpreter: async () => interpreter,
    repair: async () => interpreter,
    probe: async () => probe,
  });
}

describe("resolveEnvironment", () => {
  test("is ready when the environment runs and has the packages", async () => {
    const environment = await resolve("/env/bin/python", probed());
    assert.equal(environment.state, "ready");
    assert.equal(environment.interpreter, "/env/bin/python");
  });

  test("asks nothing of the version: the environment has one, not a floor", async () => {
    const version = { major: 3, minor: 9, micro: 6 };
    const environment = await resolve("/env/bin/python", probed({ version }));
    assert.deepEqual(environment, {
      state: "ready",
      interpreter: "/env/bin/python",
      version,
      packages: { polars: "1.44.2", fastexcel: "0.21.0" },
    });
  });

  test("rebuilds an environment that is there and broken, rather than reporting it", async () => {
    const repaired: string[] = [];
    const probes = [undefined, probed()];
    const environment = await resolveEnvironment({
      activeInterpreter: async () => "/env/bin/python",
      repair: async (broken) => {
        repaired.push(describeEnvironment(broken));
        return "/env/bin/python";
      },
      probe: async () => probes.shift(),
    });
    assert.equal(environment.state, "ready");
    assert.equal(repaired.length, 1);
    assert.match(repaired[0], /does not run/);
  });

  test("rebuilds an environment missing a package, and reports only if the rebuild is too", async () => {
    let repairs = 0;
    const environment = await resolveEnvironment({
      activeInterpreter: async () => "/env/bin/python",
      repair: async () => {
        repairs += 1;
        return "/env/bin/python";
      },
      probe: async () => probed({ missing: ["polars"] }),
    });
    assert.equal(repairs, 1);
    assert.deepEqual(environment, {
      state: "unusable",
      interpreter: "/env/bin/python",
      missing: ["polars"],
    });
  });

  test("a repair that could not build says why, as a first build would", async () => {
    const environment = await resolveEnvironment({
      activeInterpreter: async () => "/env/bin/python",
      repair: async () => ({ reason: "no network" }),
      probe: async () => undefined,
    });
    assert.deepEqual(environment, { state: "unusable", reason: "no network" });
  });

  test("repairs nothing that is not there to repair", async () => {
    let repairs = 0;
    const environment = await resolveEnvironment({
      activeInterpreter: async () => ({ reason: "no network" }),
      repair: async () => {
        repairs += 1;
        return undefined;
      },
      probe: async () => undefined,
    });
    assert.equal(environment.state, "unusable");
    assert.equal(repairs, 0);
  });

  test("is unusable when Captain Grid has not built its environment", async () => {
    const environment = await resolve(undefined, probed());
    assert.equal(environment.state, "unusable");
  });

  test("keeps why the environment could not be built, and probes nothing", async () => {
    let probed = false;
    const environment = await resolveEnvironment({
      activeInterpreter: async () => ({ reason: "uv exited with code 2" }),
      repair: async () => undefined,
      probe: async () => {
        probed = true;
        return undefined;
      },
    });
    assert.deepEqual(environment, { state: "unusable", reason: "uv exited with code 2" });
    assert.equal(probed, false);
  });

  test("is unusable when the environment it names cannot be run", async () => {
    const environment = await resolve("/gone/python", undefined);
    assert.equal(environment.state, "unusable");
    assert.equal(environment.interpreter, "/gone/python");
  });

  test("calls an environment missing a package damaged, and names which", async () => {
    const environment = await resolve("/env/bin/python", probed({ missing: ["fastexcel"] }));
    assert.deepEqual(environment, {
      state: "unusable",
      interpreter: "/env/bin/python",
      missing: ["fastexcel"],
    });
  });
});

describe("environmentError", () => {
  test("sends a damaged environment under the same code, with what it lacks", () => {
    const failure = environmentError({
      state: "unusable",
      interpreter: "/env/bin/python",
      missing: ["polars"],
    });
    assert.equal(failure.code, ENVIRONMENT);
    assert.equal(failure.data.interpreter, "/env/bin/python");
    assert.deepEqual(failure.data.packages, ["polars"]);
  });

  test("sends an environment that is not there, or does not run, under its own code", () => {
    assert.equal(environmentError({ state: "unusable" }).code, ENVIRONMENT);
    assert.equal(environmentError({ state: "unusable", reason: "no network" }).code, ENVIRONMENT);
    const broken = environmentError({ state: "unusable", interpreter: "/env/bin/python" });
    assert.equal(broken.code, ENVIRONMENT);
    assert.equal(broken.data.interpreter, "/env/bin/python");
  });
});

describe("describeEnvironment", () => {
  test("says which Python and which polars are in use, for the log to answer with", () => {
    const sentence = describeEnvironment({
      state: "ready",
      interpreter: "/storage/environment/bin/python",
      version: { major: 3, minor: 14, micro: 7 },
      packages: { polars: "1.44.2", fastexcel: "0.21.0" },
    });
    assert.equal(
      sentence,
      "Captain Grid is using Python 3.14.7 with polars 1.44.2 and fastexcel 0.21.0, at /storage/environment/bin/python.",
    );
  });

  test("says Captain Grid has not built its environment, not that the user has chosen none", () => {
    const sentence = describeEnvironment({ state: "unusable" });
    assert.match(sentence, /Captain Grid's Python environment/);
    assert.doesNotMatch(sentence, /Select/);
  });

  test("says why the environment could not be built", () => {
    const sentence = describeEnvironment({
      state: "unusable",
      reason: "uv exited with code 2 while installing polars.",
    });
    assert.match(sentence, /Could not build Captain Grid's Python environment/);
    assert.match(sentence, /uv exited with code 2 while installing polars\./);
  });

  test("names the environment that does not run, and offers no interpreter to pick", () => {
    const sentence = describeEnvironment({
      state: "unusable",
      interpreter: "/storage/environment/bin/python",
    });
    assert.match(sentence, /\/storage\/environment\/bin\/python/);
    assert.doesNotMatch(sentence, /Select/);
  });

  test("names the packages Captain Grid's environment is missing", () => {
    const sentence = describeEnvironment({
      state: "unusable",
      interpreter: "/env/bin/python",
      missing: ["polars", "fastexcel"],
    });
    assert.match(sentence, /polars/);
    assert.match(sentence, /fastexcel/);
    assert.match(sentence, /Captain Grid's Python environment/);
  });
});
