import { resolve } from "node:path";
import { hasEnvironment, LOOK, prepare, ROOT } from "./vscode.ts";

/**
 * Before any test: the workspace emptied, the profile made anew unless
 * `REUSE=1`, and the .vsix that `make test-e2e` just packaged installed into it.
 * A look (`LOOK`) keeps the last profile when it has the
 * environment, and otherwise makes it anew for the setup test to build.
 */
export default function globalSetup(): void {
  // Any value, as the Makefile reads it: `--no-deps` goes with it.
  const reuse = Boolean(process.env.REUSE) || (LOOK && hasEnvironment());
  prepareFromPackage(reuse);
}

/**
 * `prepare` with the .vsix that `make test-e2e` packaged (`VSIX`). The run's
 * global setup and the setup test's retry both start here.
 */
export function prepareFromPackage(reuse: boolean): void {
  const vsix = process.env.VSIX;
  if (!vsix) {
    throw new Error("VSIX is not set; run the suite with make test-e2e, which packages one.");
  }
  prepare(resolve(ROOT, vsix), reuse);
}
