const esbuild = require("esbuild");

const watch = process.argv.includes("--watch");

/** The extension host: Node, and `vscode` is provided by the host itself. */
const host = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  outfile: "dist/extension.js",
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node18",
  sourcemap: true,
  minify: !watch,
};

/**
 * The `captain-grid` command for agents (ADR-0066): Node, run by the shim
 * that `shim.ts` writes, with the host's own executable.
 */
const command = {
  ...host,
  entryPoints: ["src/captain-grid.ts"],
  outfile: "dist/captain-grid.js",
  external: [],
};

/**
 * The comparison tab: a browser bundle, loaded by `panel.ts` from `dist`.
 *
 * The two files land beside each other because the panel's content policy
 * admits exactly `dist` and nothing else, and the stylesheet is built here
 * rather than inlined so that the CSS stays a stylesheet to edit.
 */
const view = {
  entryPoints: ["src/view/main.ts", "src/view/style.css"],
  bundle: true,
  outdir: "dist",
  entryNames: "webview",
  format: "iife",
  platform: "browser",
  target: "es2022",
  sourcemap: true,
  minify: !watch,
};

/**
 * The setup tab's page (ADR-0080): only the ghost and the setup card, beside
 * the comparison tab's bundle, whose stylesheet it uses.
 */
const setup = {
  ...view,
  entryPoints: { setup: "src/view/setup-page.ts" },
  entryNames: "[name]",
};

/**
 * The notebook renderer that draws an output viewer: an ES module, as VS Code
 * loads a renderer, beside the comparison tab's bundle in `dist`, which it
 * fetches to draw each output with (ADR-0052).
 */
const renderer = {
  entryPoints: { renderer: "src/renderer/index.mts" },
  bundle: true,
  outdir: "dist",
  format: "esm",
  platform: "browser",
  target: "es2022",
  sourcemap: true,
  minify: !watch,
};

async function run() {
  if (watch) {
    for (const options of [host, command, view, setup, renderer]) {
      const ctx = await esbuild.context(options);
      await ctx.watch();
    }
    console.log("watching...");
  } else {
    await Promise.all([
      esbuild.build(host),
      esbuild.build(command),
      esbuild.build(view),
      esbuild.build(setup),
      esbuild.build(renderer),
    ]);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
