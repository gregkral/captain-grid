import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";

const SLOWEST = 10;
/**
 * The wall time a full run must stay under (`.scratch/ui-suite-budget/`): the
 * line shows it, and no run fails on it, as a slow machine must not fail a
 * correct change.
 */
const BUDGET_MS = 7 * 60_000;

/**
 * Ends a run of the UI suite with its wall time against the budget and its
 * slowest tests, so that the developer sees the suite grow before it is too
 * slow. The wall time is
 * Playwright's, from before the global setup to the last test; the packaging
 * and the container's start are not in it.
 *
 * It must never fail a run, and Playwright fails a run when a reporter throws.
 * So each hook warns in place of the throw.
 */
export default class TimingReporter implements Reporter {
  /** Each test's tries and their total time: a retry costs the run too. */
  private times = new Map<TestCase, { ms: number; tries: number }>();

  onTestEnd(test: TestCase, result: TestResult): void {
    quietly(() => {
      const { ms, tries } = this.times.get(test) ?? { ms: 0, tries: 0 };
      this.times.set(test, { ms: ms + result.duration, tries: tries + 1 });
    });
  }

  onEnd(result: FullResult): void {
    quietly(() => this.print(result));
  }

  private print(result: FullResult): void {
    const slowest = [...this.times].sort(([, a], [, b]) => b.ms - a.ms).slice(0, SLOWEST);
    console.log(
      [
        "",
        `Wall time of the run: ${wallTime(result.duration)} of ${wallTime(BUDGET_MS)}`,
        "Slowest tests:",
        ...slowest.map(([test, { ms, tries }]) => {
          // The path starts with the root's title and the project's.
          const name = test.titlePath().slice(2).join(" › ");
          const note = tries > 1 ? ` (${tries} tries)` : "";
          return `${(ms / 1000).toFixed(1).padStart(8)} s  ${name}${note}`;
        }),
      ].join("\n"),
    );
  }
}

function quietly(report: () => void): void {
  try {
    report();
  } catch (error) {
    console.warn(`The run's timing is not complete: ${String(error)}`);
  }
}

function wallTime(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds} s`;
  }
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)} min${rest === 0 ? "" : ` ${rest} s`}`;
}
