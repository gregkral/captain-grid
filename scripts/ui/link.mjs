// Prints the vscode:// link that opens a Captain Grid tab (src/links.ts reads it):
// node link.mjs compare left=/abs/a.xlsx right=/abs/b.xlsx
// Each value is encoded twice: VS Code's Uri decodes the query once before the
// handler sees it, and a path holding & or + would otherwise split or change.
import { readFileSync } from "node:fs";

const { publisher, name } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);
const [route, ...pairs] = process.argv.slice(2);
const query = pairs
  .map((pair) => {
    const at = pair.indexOf("=");
    if (at < 1) {
      throw new Error(`link.mjs takes name=value, not ${pair}`);
    }
    return `${pair.slice(0, at)}=${encodeURIComponent(encodeURIComponent(pair.slice(at + 1)))}`;
  })
  .join("&");
console.log(`vscode://${`${publisher}.${name}`.toLowerCase()}/${route}?${query}`);
