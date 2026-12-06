/**
 * The variable a notebook cell ends in, which its status bar offers to open
 * (ADR-0051).
 *
 * Only a bare name: an expression on the last line would be run a second
 * time to write it, which could have side effects or give a different frame
 * than the one displayed. The rule is Data Wrangler's, and nothing wider.
 */

/** A Python identifier, ASCII only: a name a notebook would bind a DataFrame to. */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The keywords that read as a bare name and are values, not variables. */
const KEYWORDS = new Set(["None", "True", "False"]);

/**
 * The name the cell's last non-blank line is, alone or after `;`-separated
 * statements on that line (`x = 1; df`), or nothing. The line starts at the
 * margin — an indented one is inside a block, which Jupyter does not display.
 */
export function cellVariable(text: string): string | undefined {
  const last = text.trimEnd().split(/\r?\n/).pop()!;
  if (last === "" || /^\s/.test(last)) {
    return undefined;
  }
  const name = last.split(";").pop()!.trim();
  return IDENTIFIER.test(name) && !KEYWORDS.has(name) ? name : undefined;
}
