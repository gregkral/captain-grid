import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { FullResult, TestCase, TestResult } from "@playwright/test/reporter";
import TimingReporter from "./timing-reporter.ts";

// A test as Playwright gives it: its title path starts with the root's empty
// title and the project's name.
const fake = (file: string, ...titles: string[]) =>
  ({ titlePath: () => ["", "ui", file, ...titles] }) as unknown as TestCase;

const took = (reporter: TimingReporter, testCase: TestCase, ms: number) =>
  reporter.onTestEnd(testCase, { duration: ms } as TestResult);

/** The lines the reporter prints when a run of `ms` ends. */
function printed(t: TestContext, reporter: TimingReporter, ms: number): string[] {
  const log = t.mock.method(console, "log", () => {});
  reporter.onEnd({ duration: ms } as FullResult);
  return log.mock.calls.flatMap((call) => String(call.arguments[0]).split("\n"));
}

test("a run ends with its wall time against the budget and its tests, the slowest first", (t) => {
  const reporter = new TimingReporter();
  took(reporter, fake("viewer-columns.spec.ts", "sorts a column"), 4_240);
  took(reporter, fake("setup.ts", "the first use"), 83_000);
  took(reporter, fake("notebook.spec.ts", "a frame", "opens"), 12_000);

  assert.deepEqual(printed(t, reporter, 312_400), [
    "",
    "Wall time of the run: 5 min 12 s of 7 min",
    "Slowest tests:",
    "    83.0 s  setup.ts › the first use",
    "    12.0 s  notebook.spec.ts › a frame › opens",
    "     4.2 s  viewer-columns.spec.ts › sorts a column",
  ]);
});

test("only the 10 slowest tests are listed", (t) => {
  const reporter = new TimingReporter();
  for (let seconds = 1; seconds <= 12; seconds++) {
    took(reporter, fake("viewer-columns.spec.ts", `test ${seconds}`), seconds * 1000);
  }

  const names = printed(t, reporter, 60_000)
    .slice(3)
    .map((line) => line.split(" › ")[1]);

  assert.deepEqual(
    names,
    [12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((n) => `test ${n}`),
  );
});

test("a retried test is listed once, with the time of all its tries", (t) => {
  const reporter = new TimingReporter();
  const flaky = fake("viewer-columns.spec.ts", "flaky");
  took(reporter, flaky, 9_000);
  took(reporter, fake("viewer-columns.spec.ts", "steady"), 10_000);
  took(reporter, flaky, 3_000);

  assert.deepEqual(printed(t, reporter, 22_000).slice(3), [
    "    12.0 s  viewer-columns.spec.ts › flaky (2 tries)",
    "    10.0 s  viewer-columns.spec.ts › steady",
  ]);
});

test("a run over the budget prints its wall time against the budget", (t) => {
  const reporter = new TimingReporter();
  took(reporter, fake("viewer-columns.spec.ts", "sorts a column"), 4_000);

  assert.equal(printed(t, reporter, 1_317_000)[1], "Wall time of the run: 21 min 57 s of 7 min");
});

test("a run under a minute gives its seconds against the budget", (t) => {
  assert.equal(printed(t, new TimingReporter(), 2_400)[1], "Wall time of the run: 2 s of 7 min");
});

// Playwright fails a run when a reporter throws, so this one must not.
test("an error in the reporter does not reach Playwright", (t) => {
  const reporter = new TimingReporter();
  const warn = t.mock.method(console, "warn", () => {});
  t.mock.method(console, "log", () => {});
  const broken = {
    titlePath: () => {
      throw new Error("no title");
    },
  } as unknown as TestCase;

  reporter.onTestEnd(broken, undefined as unknown as TestResult);
  took(reporter, broken, 1_000);
  reporter.onEnd({ duration: 1_000 } as FullResult);

  assert.deepEqual(
    warn.mock.calls.map((call) => String(call.arguments[0])),
    [
      "The run's timing is not complete: TypeError: Cannot read properties of undefined (reading 'duration')",
      "The run's timing is not complete: Error: no title",
    ],
  );
});
