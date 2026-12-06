/**
 * Every ink the tab draws text in, against what that text sits on, at WCAG AA.
 *
 * Read from the stylesheet itself, so a palette change that drops a pair below
 * 4.5:1 fails here rather than at the next review. Each test's name carries the
 * ratio it measured; `make contrast` lists them.
 *
 * The page and the text's own ink are VS Code's, not the stylesheet's, so they
 * are taken from the default themes: Light Modern, Dark Modern and the two
 * high-contrast ones. The muted inks are mixed from that ink, and are measured
 * in each. A high-contrast ink is VS Code's own colour with the default theme's
 * value as its fallback, and the fallback is what is measured; a fill there is
 * `transparent`, which is the page.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { linear, markColour, srgb } from "./mark.ts";

const AA = 4.5;

const css = readFileSync("src/view/style.css", "utf8");

/**
 * The body of the first rule whose selector is `selector`, in `within` (the
 * whole sheet, or the body of an `@container` rule): to the brace that closes
 * it at its selector's indent.
 */
function rule(selector: string, within = css): string {
  const start = within.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `no rule for ${selector}`);
  const indent = /[ \t]*$/.exec(within.slice(0, start))![0];
  return within.slice(start, within.indexOf(`\n${indent}}`, start));
}

/**
 * The body of the first rule whose selector holds each of `parts`, read with
 * its whitespace folded to one space, so a rule's line breaks do not matter.
 * Comments are taken out first, so a comment that names a selector is not read.
 */
function ruleHolding(...parts: string[]): string {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, selector, body] of uncommented.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const folded = selector!.replace(/\s+/g, " ");
    if (parts.every((part) => folded.includes(part))) {
      return body!;
    }
  }
  assert.fail(`no rule holds ${parts.join(", ")}`);
}

/** The custom properties set in the first rule whose selector is `selector`. */
function tokens(selector: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, name, value] of rule(selector).matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    found.set(name, value.trim());
  }
  return found;
}

/**
 * The custom properties of the first rule whose selector is `selector` and
 * which sets `name`: for a block of tokens of their own, such as the staged
 * colours, under a selector the palette's block has too.
 */
function tokensWith(selector: string, name: string): Map<string, string> {
  for (
    let at = css.indexOf(`${selector} {`);
    at !== -1;
    at = css.indexOf(`${selector} {`, at + 1)
  ) {
    const body = css.slice(at, css.indexOf("\n}", at));
    if (body.includes(`${name}:`)) {
      const found = new Map<string, string>();
      for (const [, token, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
        found.set(token, value.trim());
      }
      return found;
    }
  }
  assert.fail(`no rule for ${selector} sets ${name}`);
}

/** The staged ink and its hatch (ADR-0095's amendment), which every staged surface is drawn in. */
const staged = tokensWith(":root", "--staged-ink");
/** The mark colour and the selection made from it (ADR-0112), set on the body. */
const marks = tokensWith("body", "--mark");
/** The high-contrast themes' changed tokens, both sides' set to the one colour. */
const changedContrast = tokensWith(
  "body.vscode-high-contrast,\nbody.vscode-high-contrast-light",
  "--changed-left",
);

type Rgb = [number, number, number];

/** The token a value is, if it is `var(--token)` alone. */
function tokenOf(value: string): string | undefined {
  return /^var\((--[\w-]+)\)$/.exec(value)?.[1];
}

function rgb(token: string): Rgb {
  const hex = /^var\(--vscode-[\w-]+, (#[0-9a-f]{6})\)$/i.exec(token)?.[1] ?? token;
  assert.match(hex, /^#[0-9a-f]{6}$/i, `${hex} is not a six-digit colour`);
  return srgb(hex)!;
}

/**
 * WCAG 2's relative luminance. Its sRGB step is at 0.04045, as WCAG 2.2 notes
 * it, not the 0.03928 of WCAG 2.0: no 8-bit channel is between the two.
 */
function luminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function ratio(ink: Rgb, ground: Rgb): number {
  const [a, b] = [luminance(ink), luminance(ground)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

/** HSL's saturation, `[0, 1]`: 0 a grey however light or dark, 1 a pure hue. */
function saturation(colour: Rgb): number {
  const [high, low] = [Math.max(...colour) / 255, Math.min(...colour) / 255];
  const lightness = (high + low) / 2;
  return high === low ? 0 : (high - low) / (1 - Math.abs(2 * lightness - 1));
}

/**
 * `color-mix(in srgb, <ink> N%, transparent)`, laid over `ground`, where the
 * ink is the text's own (`currentColor`) or the editor's
 * (`var(--vscode-foreground, CanvasText)`) and `ink` is its colour.
 */
function muted(token: string, ink: Rgb, ground: Rgb): Rgb {
  const mix =
    /^color-mix\(in srgb, (?:currentColor|var\(--vscode-foreground, CanvasText\)) (\d+(?:\.\d+)?)%, transparent\)$/.exec(
      token,
    );
  assert.ok(mix, `${token} is not a mix of the ink with transparent`);
  const share = Number(mix[1]) / 100;
  return ink.map((c, i) => c * share + ground[i] * (1 - share)) as Rgb;
}

/** `token`'s value in `palette`, followed through each `var(--token)` it is set to. */
function resolved(palette: Map<string, string>, token: string): string {
  const value = palette.get(token);
  assert.ok(value !== undefined, `the palette sets no ${token}`);
  const named = tokenOf(value);
  return named ? resolved(palette, named) : value;
}

/**
 * The colour `value` paints over `ground`, in a theme whose editor ink is
 * `foreground` and whose page is `page`: a six-digit colour, VS Code's colour
 * with one as its fallback, `transparent` (the ground), the editor's ink, a mix
 * of that ink with transparent, or a mix of it with the page. A value that is
 * `var(--token)` is that token's in `palette`. A value written on more than one
 * line is read as if on one.
 */
function paint(
  written: string,
  palette: Map<string, string>,
  foreground: string,
  page: string,
  ground: Rgb = rgb(page),
): Rgb {
  const value = written.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/\s+/g, " ");
  const named = tokenOf(value);
  if (named) return paint(resolved(palette, named), palette, foreground, page, ground);
  if (value === "transparent") return ground;
  if (value === "var(--vscode-foreground, CanvasText)") return rgb(foreground);
  if (value === "var(--vscode-editor-background, Canvas)") return rgb(page);
  const onPage =
    /^color-mix\(in srgb, var\(--vscode-foreground, CanvasText\) (\d+)%, var\(--vscode-editor-background, Canvas\)\)$/.exec(
      value,
    );
  if (onPage)
    return muted(
      `color-mix(in srgb, currentColor ${onPage[1]}%, transparent)`,
      rgb(foreground),
      rgb(page),
    );
  if (value.startsWith("color-mix")) return muted(value, rgb(foreground), ground);
  assert.match(
    value,
    /^(?:var\(--vscode-[\w-]+, )?#[0-9a-f]{6}\)?$/i,
    `paint() cannot measure "${value}": add its spelling to paint()`,
  );
  return rgb(value);
}

/** The two [[pane]]s, each of which draws a changed cell in its own side's colours. */
const sides = ["left", "right"] as const;

/**
 * The palette as a cell in the `side` pane reads it: the changed tokens that
 * the pane's own rule sets, from its side's, over the tokens it inherits.
 */
function onSide(palette: Map<string, string>, side: (typeof sides)[number]): Map<string, string> {
  const pane = tokens(`.pane.${side},\n.peekside.${side}`);
  const sided = new Map(palette);
  for (const [token, value] of pane) {
    const from = tokenOf(value);
    assert.ok(from, `.pane.${side} sets ${token} to ${value}, not to a token`);
    sided.set(token, resolved(palette, from));
  }
  return sided;
}

/**
 * `token`'s colour in `palette` on VS Code's widget colour (the help panel's
 * ground), or the widget colour itself for `"widget"`.
 */
function onWidget(
  token: string,
  palette: Map<string, string>,
  { foreground, page, widget }: { foreground: string; page: string; widget: string },
): Rgb {
  return token === "widget"
    ? rgb(widget)
    : paint(palette.get(token)!, palette, foreground, page, rgb(widget));
}

/** Each orphan fill: the orphans a pane's changed cell is measured against in Light Modern. */
const eitherOrphan = ["--added", "--removed"];

/**
 * Each theme. `weights` are the orphan fills' limits in a theme that draws fills.
 * `sideBar` is the ground of the [[column details]]: VS Code's side bar colour
 * in Light Modern and Dark Modern, and the page in a high-contrast theme.
 *
 * `orphanCap`: an orphan row's fill at most, on the page (ADR-0025's ring
 * amendment). A run of whole rows is large enough to see at a faint fill; at
 * 1.14:1 and 1.17:1, twenty-two removed rows took the eye from the one changed
 * cell. In Dark Modern the cap is 1.22:1 (ADR-0105): at 1.07:1 the rows were
 * hard to see, and the bar and the ring keep the cell first.
 *
 * `cellOverOrphan`: a changed cell's fill over an orphan row's, at least, both
 * on the page. A changed cell's fill is pale (ADR-0110), so it is held only to
 * be not weaker than an orphan's: the ring, the [[row mark]] and the orphan's
 * bar keep the cell first. Measured as each fill's contrast with the page,
 * against `orphans`, by pane: either orphan in Light Modern, and in Dark
 * Modern the orphan of the pane's own side (ADR-0105).
 */
const themes = [
  {
    name: "light",
    contrast: false,
    weights: {
      orphanCap: 1.09,
      cellOverOrphan: 1,
      orphans: { left: eitherOrphan, right: eitherOrphan },
    },
    theme: "Light Modern",
    foreground: "#3b3b3b",
    focus: "#005fb8",
    page: "#ffffff",
    widget: "#f8f8f8",
    sideBar: "#f8f8f8",
    palette: new Map([...tokens(":root"), ...marks, ...staged]),
  },
  {
    name: "dark",
    contrast: false,
    weights: {
      orphanCap: 1.22,
      cellOverOrphan: 1,
      orphans: { left: ["--removed"], right: ["--added"] },
    },
    theme: "Dark Modern",
    foreground: "#cccccc",
    focus: "#0078d4",
    page: "#1f1f1f",
    widget: "#202020",
    sideBar: "#181818",
    palette: new Map([...tokens(":root"), ...marks, ...tokens("body.vscode-dark"), ...staged]),
  },
  {
    name: "high-contrast dark",
    contrast: true,
    weights: null,
    theme: "Dark High Contrast",
    foreground: "#ffffff",
    page: "#000000",
    focus: "#f38518",
    widget: "#0c141f",
    sideBar: "#000000",
    palette: new Map([
      ...tokens(":root"),
      ...marks,
      ...tokens("body.vscode-high-contrast"),
      ...staged,
      ...changedContrast,
    ]),
  },
  {
    name: "high-contrast light",
    contrast: true,
    weights: null,
    theme: "Light High Contrast",
    foreground: "#292929",
    focus: "#006bbd",
    page: "#ffffff",
    widget: "#ffffff",
    sideBar: "#ffffff",
    palette: new Map([
      ...tokens(":root"),
      ...marks,
      ...tokens("body.vscode-high-contrast-light"),
      ...staged,
      ...changedContrast,
    ]),
  },
];

/**
 * Each text ink the palette sets, and the fill it is drawn on; `page` and
 * `foreground` are the editor's.
 */
const pairs: [string, string, string][] = [
  ["an added row's cell", "foreground", "--added"],
  ["a removed row's cell", "foreground", "--removed"],
  ["the banner", "--diff-ink", "--cell-diff"],
  // The changed count and the unimportant count are one pill (ADR-0095).
  ["a column's count", "foreground", "--count-fill"],
  ["an unimportant cell's wavy underline", "--minor", "page"],
  ["a filter match's text", "--find-match-ink", "--find-match"],
  ["the current match's text", "--find-match-ink", "--find-current"],
];

/**
 * Each changed ink and fill inside a pane, which takes its side's (ADR-0086):
 * a changed cell's text, the [[row mark]]'s bold number and the [[column
 * pointer]]'s name on the cell's fill (ADR-0096), the changed ink on the page
 * (the gap mark), and the changed characters. These are the changed ink on the
 * cell's fill (ADR-0110), and in a high-contrast theme, where they stay turned
 * over, the page's colour on the ink.
 */
function changedPairs(contrast: boolean): [string, string, string][] {
  const shared: [string, string, string][] = [
    ["a changed cell's text", "foreground", "--changed"],
    ["a row mark's number", "--changed-ink", "--changed"],
    ["a column pointer's name", "--changed-ink", "--changed"],
    ["the changed ink on the page", "--changed-ink", "page"],
  ];
  return contrast
    ? [...shared, ["a changed cell's changed characters", "page", "--changed-ink"]]
    : [
        ...shared,
        ["a changed cell's changed characters", "--changed-ink", "--changed"],
        // Inside a [[filter match]], the side's ink on the match's yellow
        // (ADR-0110). A high-contrast theme draws no yellow there.
        ["a changed character in a filter match", "--changed-ink", "--find-match"],
        ["a changed character in the current match", "--changed-ink", "--find-current"],
      ];
}

/**
 * The help panel's text (ADR-0072), on VS Code's widget colour, and its mark
 * samples' words on their fills. A fill that is clear, in a
 * high-contrast theme, is the widget under it.
 */
const helpPairs: [string, string, string][] = [
  ["the help panel's text, and a row's sign", "foreground", "widget"],
  ["the help panel's staged sample", "--staged-ink", "widget"],
];

/**
 * Each tab of the [[status switch]], its word and its count (ADR-0097,
 * ADR-0101, ADR-0108), in the tab's ink, as a page tab is. Lit, the editor's
 * foreground on the lit fill, which is the foreground at 16% over the page and
 * which a high-contrast theme does not draw. Not lit, the off ink on the bar,
 * which is the page: faint, and muted in a high-contrast theme. The tabs share
 * the one ink.
 */
const statusTabs = ["All", "Differences"];

/** The rule that takes the fill off a lit or pointed tab in a high-contrast theme. */
const contrastNoFill =
  "body.vscode-high-contrast .pagetab:is(.on, :hover),\nbody.vscode-high-contrast-light .pagetab:is(.on, :hover)";

/**
 * A lit tab's fill over `page`: the editor's
 * foreground at a share (ADR-0101), laid over the page. A high-contrast theme
 * draws no fill, so there it is the page.
 */
function litFill(contrast: boolean, page: Rgb, foreground: Rgb): Rgb {
  if (contrast) {
    assert.match(rule(contrastNoFill), /\n\s*background: none;/);
    return page;
  }
  const fill =
    /\n\s*background: (color-mix\(in srgb, var\(--vscode-foreground, CanvasText\) (\d+)%, transparent\));/.exec(
      rule("\n.pagetab.on"),
    );
  assert.ok(fill, "the lit rule's background is not the foreground at a share");
  assert.equal(fill[2], "16", "the lit fill is the foreground at 16%");
  return muted(fill[1]!, foreground, page);
}

/**
 * Each mark that stands for both sides, drawn in both sides' inks (ADR-0086),
 * so measured with each side's: its ink, what that ink sits on, and the floor
 * it is held to (AA for text, WCAG's 3:1 for a graphic). The map's rail is the
 * page's colour. Go to column's counts are measured with the header's counts, above.
 */
const bothSidesMarks: { what: string; ink: string; ground: string; floor: number }[] = [
  { what: "the map's changed lane", ink: "--changed-ink", ground: "page", floor: 3 },
];

/** Each muted ink, and the quiet text it is the faintest of. */
const muteds: [string, string][] = [
  ["a tab that is not lit in a high-contrast theme, and the bar's count labels", "--ink-muted"],
  ["a column's type label, and a row number", "--ink-faint"],
];

/**
 * The ink of a [[column pointer]]'s arrow, as its rule sets it, which the help
 * panel's sample shares: the editor's own in every theme, with no colour token
 * (ADR-0100).
 */
function arrowInk(foreground: Rgb): Rgb {
  const arrow = rule(".colpointer .pointerlane,\n.helpdivider span");
  const color = /\n\s*color:\s*([^;]+);/.exec(arrow)?.[1];
  assert.equal(color, "var(--vscode-foreground, CanvasText)");
  return foreground;
}

/** The least ratio the missing bar's fill keeps against its track (a quiet graphic, read by its length). */
const MISSING_BAR_FLOOR = 1.5;

/**
 * The token the staged hatch's stripes are drawn in: the hatch is a repeating
 * gradient of that ink and `transparent`, so it has no fill between its stripes.
 */
function hatchInk(palette: Map<string, string>): string {
  const hatch =
    /^repeating-linear-gradient\(-?\d+deg, var\((--[\w-]+)\) 0 \d+px, transparent \d+px \d+px\)$/.exec(
      palette.get("--staged-hatch") ?? "",
    );
  assert.ok(hatch, "--staged-hatch is not a repeating gradient of one ink and transparent");
  return hatch[1]!;
}

/** The divider's fill, which a [[column pointer]]'s arrow stands on. */
const dividerFill = tokens(":root").get("--divider-fill")!;

for (const { name, theme, contrast, foreground, page, widget, palette } of themes) {
  const editor = new Map([...palette, ["page", page], ["foreground", foreground]]);
  const colour = (token: string, tokens = editor) =>
    paint(tokens.get(token)!, tokens, foreground, page);

  for (const side of sides) {
    const sided = new Map([...onSide(palette, side), ["page", page], ["foreground", foreground]]);
    describe(`${name} (${theme}), the ${side} pane`, () => {
      for (const [what, ink, ground] of changedPairs(contrast)) {
        const measured = ratio(colour(ink, sided), colour(ground, sided));
        test(`${what}: ${ink} on ${ground} is ${measured.toFixed(2)}:1`, () => {
          assert.ok(measured >= AA, `${measured.toFixed(2)}:1 is under ${AA}:1`);
        });
      }
      for (const { what, ink, ground, floor } of bothSidesMarks) {
        const measured = ratio(colour(ink, sided), colour(ground, sided));
        test(`${what}: ${ink} on ${ground} is ${measured.toFixed(2)}:1`, () => {
          assert.ok(measured >= floor, `${measured.toFixed(2)}:1 is under ${floor}:1`);
        });
      }
      // A changed cell's ring, a graphic, at WCAG's 3:1 for one: see its test below.
      for (const ground of ["--changed", "page"]) {
        const measured = ratio(colour("--changed-ink", sided), colour(ground, sided));
        test(`a changed cell's ring on ${ground} is ${measured.toFixed(2)}:1`, () => {
          assert.ok(measured >= 3, `${measured.toFixed(2)}:1 is under 3:1`);
        });
      }
    });
  }

  describe(`${name} (${theme})`, () => {
    for (const [what, ink, ground] of pairs) {
      const measured = ratio(colour(ink), colour(ground));
      test(`${what}: ${ink} on ${ground} is ${measured.toFixed(2)}:1`, () => {
        assert.ok(measured >= AA, `${measured.toFixed(2)}:1 is under ${AA}:1`);
      });
    }

    // The Columns page's missing bar (ADR-0095): the foreground at 45% on a 14% track.
    const fillToken = /\n\s*background: (color-mix\([^;]+\));/.exec(
      rule(".statsmissbar::after"),
    )?.[1];
    const trackToken = /\n\s*background: (color-mix\([^;]+\));/.exec(rule(".statsmissbar"))?.[1];
    const missFill = muted(fillToken ?? "", rgb(foreground), rgb(page));
    const missTrack = muted(trackToken ?? "", rgb(foreground), rgb(page));
    const missRatio = ratio(missFill, missTrack);
    test(`the missing bar's fill on its track is ${missRatio.toFixed(2)}:1`, () => {
      assert.match(fillToken ?? "", /currentColor 45%/);
      assert.match(trackToken ?? "", /currentColor 14%/);
      assert.ok(
        missRatio >= MISSING_BAR_FLOOR,
        `${missRatio.toFixed(2)}:1 is under ${MISSING_BAR_FLOOR}:1`,
      );
    });

    const lit = litFill(contrast, rgb(page), rgb(foreground));
    const offInk = muted(resolved(palette, "--ink-off"), rgb(foreground), rgb(page));
    for (const tab of statusTabs) {
      const on = ratio(rgb(foreground), lit);
      test(`the ${tab} tab, lit: foreground on the lit fill is ${on.toFixed(2)}:1`, () => {
        assert.ok(on >= AA, `${on.toFixed(2)}:1 is under ${AA}:1`);
      });
      const off = ratio(offInk, rgb(page));
      test(`the ${tab} tab, not lit: --ink-off on page is ${off.toFixed(2)}:1`, () => {
        assert.ok(off >= AA, `${off.toFixed(2)}:1 is under ${AA}:1`);
      });
    }

    for (const [what, token] of muteds) {
      const ink = muted(palette.get(token)!, rgb(foreground), rgb(page));
      const measured = ratio(ink, rgb(page));
      test(`${what}: ${token} on page is ${measured.toFixed(2)}:1`, () => {
        assert.ok(measured >= AA, `${measured.toFixed(2)}:1 is under ${AA}:1`);
      });
    }

    // The header and the row numbers are on the frame's fill (ADR-0112), and the
    // quiet words on it are in the frame's ink: the type words and their ⋮, the
    // row numbers and the header row's number.
    const frame = paint(resolved(palette, "--frame-fill"), editor, foreground, page);
    const frameInk = muted(resolved(palette, "--frame-ink"), rgb(foreground), frame);
    const onFrame = ratio(frameInk, frame);
    test(`the type words and the row numbers: --frame-ink on --frame-fill is ${onFrame.toFixed(2)}:1`, () => {
      assert.ok(onFrame >= AA, `${onFrame.toFixed(2)}:1 is under ${AA}:1`);
    });

    // The Columns page's stats header is on the frame's fill, in the muted ink.
    const headInk = muted(palette.get("--ink-muted")!, rgb(foreground), frame);
    const onHead = ratio(headInk, frame);
    test(`the stats table's header words: --ink-muted on --frame-fill is ${onHead.toFixed(2)}:1`, () => {
      assert.ok(onHead >= AA, `${onHead.toFixed(2)}:1 is under ${AA}:1`);
    });

    // A mark and not text, so at WCAG's 3:1 for a graphic. It stands on the divider's fill.
    const arrow = ratio(arrowInk(rgb(foreground)), paint(dividerFill, editor, foreground, page));
    test(`a column pointer's arrow on the divider is ${arrow.toFixed(2)}:1`, () => {
      assert.ok(arrow >= 3, `${arrow.toFixed(2)}:1 is under 3:1`);
    });

    // A mark and not text, so at WCAG's 3:1 for a graphic: the hatch's stripes on the page.
    const hatch = ratio(colour(hatchInk(palette)), rgb(page));
    test(`the staged hatch: its ink on page is ${hatch.toFixed(2)}:1`, () => {
      assert.ok(hatch >= 3, `${hatch.toFixed(2)}:1 is under 3:1`);
    });

    const grounds = { foreground, page, widget };
    for (const [what, ink, ground] of helpPairs) {
      const measured = ratio(onWidget(ink, editor, grounds), onWidget(ground, editor, grounds));
      test(`${what}: ${ink} on ${ground} is ${measured.toFixed(2)}:1`, () => {
        assert.ok(measured >= AA, `${measured.toFixed(2)}:1 is under ${AA}:1`);
      });
    }
  });
}

/**
 * The setup card (ADR-0080), on VS Code's widget colour, as the help panel is.
 * Its muted text is text, at AA. Its bar and its error icon are graphics, at
 * WCAG's 3:1 for one. Each theme's setup inks are a block of their own.
 */
const setupBlocks = new Map([
  ["light", ":root"],
  ["dark", "body.vscode-dark"],
  ["high-contrast dark", "body.vscode-high-contrast"],
  ["high-contrast light", "body.vscode-high-contrast-light"],
]);

for (const { name, theme, contrast, foreground, widget, palette } of themes) {
  const inks = tokensWith(setupBlocks.get(name)!, "--setup-bar");
  describe(`the setup card in ${name} (${theme})`, () => {
    const text = muted(palette.get("--ink-muted")!, rgb(foreground), rgb(widget));
    const read = ratio(text, rgb(widget));
    test(`its muted text: --ink-muted on widget is ${read.toFixed(2)}:1`, () => {
      assert.ok(read >= AA, `${read.toFixed(2)}:1 is under ${AA}:1`);
    });
    for (const [what, token] of [
      ["its bar", "--setup-bar"],
      ["its error icon", "--setup-error"],
    ]) {
      const measured = ratio(rgb(inks.get(token)!), rgb(widget));
      test(`${what}: ${token} on widget is ${measured.toFixed(2)}:1`, () => {
        assert.ok(measured >= 3, `${measured.toFixed(2)}:1 is under 3:1`);
      });
    }
    // The track shows the part not done. In a high-contrast theme it is an
    // outline on the widget; in the others it is the fill under the bar, and
    // the bar must stand out from it.
    const [track, under, on] = contrast
      ? ["its track's outline: --setup-track on widget", inks.get("--setup-track")!, widget]
      : [
          "its bar on its track: --setup-bar on --setup-track",
          inks.get("--setup-bar")!,
          inks.get("--setup-track")!,
        ];
    const parted = ratio(rgb(under), rgb(on));
    test(`${track} is ${parted.toFixed(2)}:1`, () => {
      assert.ok(parted >= 3, `${parted.toFixed(2)}:1 is under 3:1`);
    });
  });
}

/**
 * The lit line of Go to column, on VS Code's menu selection: its fill and its
 * text colour, as each default theme sets them (`menu.selectionBackground`,
 * `menu.selectionForeground`). A high-contrast theme lights the line as its
 * own menus do: with an outline and no fill, so the line is on the widget's
 * colour, in the editor's ink.
 *
 * On that fill the `+`/`−` glyph, the type word and an unnamed column's name
 * take the selection's ink: their own inks fail there. The changed count and
 * the unimportant count keep their neutral pill and the editor's ink
 * (ADR-0095), measured with the counts above.
 */
const selections = new Map([
  ["light", { fill: "#005fb8", ink: "#ffffff" }],
  ["dark", { fill: "#0078d4", ink: "#ffffff" }],
  ["high-contrast dark", { fill: "#0c141f", ink: "#ffffff" }],
  ["high-contrast light", { fill: "#ffffff", ink: "#292929" }],
]);

for (const { name } of themes) {
  const { fill, ink } = selections.get(name)!;
  const lit = rgb(fill);
  describe(`${name} Go to column's lit line`, () => {
    const said = ratio(rgb(ink), lit);
    test(`its text and glyph: selection ink on selection fill is ${said.toFixed(2)}:1`, () => {
      assert.ok(said >= AA, `${said.toFixed(2)}:1 is under ${AA}:1`);
    });
  });
}

test("Go to column's lit line gives its glyph and faint words the selection's ink", () => {
  const lit = rule(
    ".gotolist .gotohit.picked .sidedmark,\n.gotolist .gotohit.picked .gototype,\n.gotolist .gotohit.picked .gototype.differ .slash,\n.gotolist .gotohit.picked .gotoname.unnamed,\n.gotolist .gotohit.picked .gotoname .nth",
  );
  assert.match(lit, /\bcolor: inherit;/);
});

test("Go to column draws a column's two differing types in the line's full ink", () => {
  assert.match(rule(".gotolist .gototype.differ"), /\bcolor: inherit;/);
});

test("a high-contrast theme lights Go to column's line with an outline and no fill", () => {
  const lit = rule(
    "body.vscode-high-contrast .gotolist .gotohit.picked,\nbody.vscode-high-contrast-light .gotolist .gotohit.picked",
  );
  assert.match(lit, /\bbackground: none;/);
  assert.match(lit, /\boutline: 1px solid var\(--vscode-contrastActiveBorder/);
});

/**
 * A high-contrast theme says what changed with outlines in its own contrast
 * colours, as VS Code's diff editor does, and not with fills: every fill is
 * clear, and the row marks are drawn as lines. A changed cell is ringed in
 * every theme, below.
 */
const fills = [
  "--added",
  "--removed",
  "--changed",
  ...sides.map((side) => `--changed-${side}`),
  "--cell-diff",
];
const outlines = ["--outline-changed-row", "--outline-orphan"];

for (const { name, contrast, palette } of themes) {
  describe(`${name} marks`, () => {
    for (const token of fills) {
      test(`${token} is ${contrast ? "clear" : "a fill"}`, () => {
        assert.equal(resolved(palette, token) === "transparent", contrast);
      });
    }
    for (const token of outlines) {
      test(`${token} is ${contrast ? "drawn" : "not drawn"}`, () => {
        assert.equal(palette.get(token) !== "none", contrast);
      });
    }
  });
}

/**
 * A [[filter match]]'s edge on the page: well over the 1.5:1 of the editor's
 * wash on its other find matches. The edge says where the match is; its fill is
 * pale, so the text on it reads, and only says its colour.
 */
const findMatch = 2;
/**
 * A [[filter match]]'s fill, as an HSL saturation, so far from a grey. A grey
 * reads as a dull cell rather than a lit one whatever its contrast; Light
 * Modern's find match, #a8ac94, is 0.13, and Dark Modern's, #515c6a, is 0.13.
 */
const vivid = 0.4;

/** The [[orphan row]] on each pane: the right pane's added row, the left pane's removed row. */
const orphanNumbers = [
  ["right", "added"],
  ["left", "removed"],
] as const;

/**
 * The ink of an orphan row's number on a pane where a theme draws fills: the
 * pane's orphan ink, on no fill, so on the page (ADR-0105).
 */
function orphanNumberInk(side: string, status: string): string {
  const number = rule(
    ".pane.right .numbers .row.s-added .cell.rownumber,\n  .pane.left .numbers .row.s-removed .cell.rownumber",
    rule("@container style(--outline-orphan: none)"),
  );
  assert.match(number, /\n\s*background: transparent;/);
  assert.match(number, /\n\s*color: var\(--orphan-ink\);/);
  const ink = tokenOf(tokensWith(`.pane.${side}`, "--orphan-ink").get("--orphan-ink")!);
  assert.equal(ink, `--${status}-ink`, `the ${status} row's number is in ${ink}`);
  return ink!;
}

for (const { name, page, palette, weights } of themes) {
  if (!weights) continue;
  const { orphanCap, cellOverOrphan, orphans } = weights;
  const against = (token: string, tokens = palette) => ratio(rgb(tokens.get(token)!), rgb(page));

  describe(`${name} weights`, () => {
    const edge = against("--find-match-edge");
    test(`a filter match's edge is ${edge.toFixed(2)}:1 on the page`, () => {
      assert.ok(edge >= findMatch, `${edge.toFixed(2)}:1 is under ${findMatch}:1`);
    });
    const current = against("--find-current-edge");
    test(`the current match's edge is ${current.toFixed(2)}:1 on the page`, () => {
      assert.ok(current >= findMatch, `${current.toFixed(2)}:1 is under ${findMatch}:1`);
    });
    const fill = saturation(rgb(palette.get("--find-match")!));
    test(`a filter match's fill is a colour, not a grey: ${fill.toFixed(2)}`, () => {
      assert.ok(fill >= vivid, `${fill.toFixed(2)} is under ${vivid}`);
    });
    for (const orphan of ["--added", "--removed"]) {
      const fill = against(orphan);
      test(`${orphan}, ${fill.toFixed(2)}:1, is under the orphan cap`, () => {
        assert.ok(fill <= orphanCap, `${fill.toFixed(2)}:1 is over ${orphanCap}:1`);
      });
    }
    for (const [side, status] of orphanNumbers) {
      const ink = orphanNumberInk(side, status);
      const measured = ratio(rgb(resolved(palette, ink)), rgb(page));
      test(`an orphan row's number: ${ink} on page is ${measured.toFixed(2)}:1`, () => {
        assert.ok(measured >= AA, `${measured.toFixed(2)}:1 is under ${AA}:1`);
      });
    }
  });

  for (const side of sides) {
    const sided = onSide(palette, side);
    const cell = against("--changed", sided);
    describe(`${name} weights, the ${side} pane`, () => {
      for (const orphan of orphans[side]) {
        const fill = against(orphan);
        test(`a changed cell is ${(cell / fill).toFixed(2)}× ${orphan}`, () => {
          assert.ok(
            cell >= fill * cellOverOrphan,
            `${cell.toFixed(2)}:1 is under ${cellOverOrphan}× ${fill.toFixed(2)}:1`,
          );
        });
      }
    });
  }
}

/**
 * A changed cell is ringed in the changed ink in every theme: a shape only it
 * has, because one cell's fill lost to the area of many orphan rows. The ring
 * is a graphic, so each theme above holds it to WCAG's 3:1 for one (1.4.11) on
 * the cell's own fill and on the page.
 *
 * It is on the grid lines (ADR-0025, "one line on each edge"). Its right and
 * bottom edges are the cell's own 1px solid lines in the changed ink. Its left
 * and top edges are 1px shadows in that ink. They are drawn over the
 * selection's 2px edges, which are inside the cell.
 */
test("a changed cell is ringed in the changed ink", () => {
  assert.match(rule("\n.cell,\n.statstable :is(th, td)"), /\bborder-bottom: 1px solid /);
  assert.match(
    rule(".row .cell,\n.headers .cell,\n.statstable :is(th, td)"),
    /\bborder-right: 1px solid /,
  );
  assert.match(rule(".row .cell.diffcell"), /--boxed-ink: var\(--changed-ink\);/);
  // A stat that differs on the Columns page has the same ring (ADR-0110's amendment).
  assert.equal(
    tokensWith(".statstable td.differs", "--boxed-ink").get("--boxed-ink"),
    "var(--changed-ink)",
  );
  const ring = rule(".row .cell:is(.diffcell, .addedcol, .removedcol),\n.statstable td.differs");
  assert.match(ring, /\bborder-right-color: var\(--boxed-ink, /);
  assert.match(ring, /\bborder-bottom-color: var\(--boxed-ink, /);
  assert.match(ring, /--mark-boxed-left: -1px 0 0 var\(--boxed-ink, transparent\);/);
  assert.match(
    ring,
    /--mark-boxed-top: 0 -1px 0 var\(--boxed-ink, transparent\), -1px -1px 0 var\(--boxed-ink, transparent\);/,
  );
  const layers = css.slice(css.indexOf("var(--mark-boxed-left, 0 0 transparent)"));
  assert.ok(layers.indexOf("--mark-boxed-right") < layers.indexOf("--mark-top"));
});

/** Each place that marks changed characters: a grid cell, a stat, a details value, the value peek. */
const editSelectors = [
  ".statstable td.differs .edit",
  ".detailsvalue.differs .edit",
  ".cell.diffcell .edit",
  ".peekedit",
];

/**
 * A changed character is in the side's ink and bold, with no fill (ADR-0110).
 * A side's ink against the editor's is 1.49:1 (red) and 1.53:1 (green) in
 * Light Modern, and 1.26:1 and 1.04:1 in Dark Modern, too close for a changed
 * character to be told by its colour alone: bold is the cue that is not colour.
 */
test("a changed character is in the changed ink and bold, with no fill", () => {
  const edit = ruleHolding(...editSelectors);
  assert.match(edit, /\n\s*color: var\(--changed-ink\);/);
  assert.match(edit, /\n\s*-webkit-text-stroke-width: var\(--bold-stroke\);/);
  assert.doesNotMatch(edit, /\bbackground\b/);
});

/** A high-contrast theme keeps its changed characters turned over in its contrast border (ADR-0110). */
test("a high-contrast theme turns a changed character over", () => {
  const turned = ruleHolding(
    "body:is(.vscode-high-contrast, .vscode-high-contrast-light)",
    ...editSelectors,
  );
  assert.match(turned, /\n\s*background: var\(--changed-ink\);/);
  assert.match(turned, /\n\s*color: var\(--vscode-editor-background, Canvas\);/);
  assert.match(turned, /\n\s*-webkit-text-stroke-width: 0;/);
});

/**
 * A changed cell says itself with its fill and its ring; its text is the
 * editor's, so a value reads the same in every cell and only the characters
 * that changed are drawn differently.
 */
test("a changed cell's text is in the editor's ink", () => {
  assert.doesNotMatch(rule(".row .cell.diffcell"), /^\s*color:/m);
});

/**
 * An orphan row says itself with its fill and its glyph, and so does a column
 * only one file has; the text of either is the editor's.
 */
test("an orphan row's cells are in the editor's ink", () => {
  for (const selector of [".pane.right .row.s-added .cell", ".pane.left .row.s-removed .cell"]) {
    assert.match(rule(selector), /\bcolor: inherit;/, selector);
  }
});

/**
 * The side without a column is hatched in an orphan row too: the orphan's fill
 * is ruled by the row, so the void is ruled by it as well, and after it.
 */
test("a column this side lacks stays hatched across its orphan rows", () => {
  const at = css.indexOf("\n.cell.void,");
  const hatching = css.slice(at, css.indexOf("\n}", at));
  assert.match(hatching, /repeating-linear-gradient/);
  for (const orphan of [".pane.right .row.s-added .cell", ".pane.left .row.s-removed .cell"]) {
    assert.ok(hatching.includes(`${orphan}.void`), orphan);
    assert.ok(at > css.indexOf(`${orphan} {`), `${orphan}.void is not after the fill`);
  }
});

test("a one-sided column's cells are in the editor's ink, on the orphan's fill", () => {
  assert.doesNotMatch(rule(".cell.addedcol"), /\bcolor:/);
  assert.doesNotMatch(rule(".cell.removedcol"), /\bcolor:/);
  assert.match(rule(".cell.addedcol"), /\bbackground: var\(--added\);/);
  assert.match(rule(".cell.removedcol"), /\bbackground: var\(--removed\);/);
});

/**
 * The *mark colour* (ADR-0112) in `theme`: the page sets `--mark-theme` to what
 * `markColour` gives for the theme's focus colour and its changed inks, which
 * a dark theme lightens with white. A high-contrast theme sets `--mark`
 * itself, to the theme's ink.
 */
function markIn({ palette, focus, foreground }: (typeof themes)[number]): Rgb {
  const mark = palette.get("--mark")!;
  if (mark === "var(--vscode-foreground, CanvasText)") return rgb(foreground);
  assert.equal(
    palette.get("--mark-focus"),
    "var(--mark-theme, var(--vscode-focusBorder, Highlight))",
  );
  const inks = sides.map((side) => resolved(palette, `--changed-${side}-ink`));
  const chosen = rgb(markColour(focus, inks, foreground));
  if (mark === "var(--mark-focus)") return chosen;
  const lightened = /^color-mix\(in srgb, var\(--mark-focus\) (\d+)%, white\)$/.exec(mark);
  assert.ok(lightened, `markIn() cannot measure "${mark}"`);
  const share = Number(lightened[1]) / 100;
  return chosen.map((c) => c * share + 255 * (1 - share)) as Rgb;
}

/**
 * `color-mix(in srgb, <mark> N%, transparent)` over `ground`, where the mix is
 * of the mark colour (`var(--mark)`) or of the editor's ink; `transparent`
 * leaves the ground.
 */
function tinted(token: string, mark: Rgb, ink: Rgb, ground: Rgb): Rgb {
  if (token === "transparent") return ground;
  const mix = /^color-mix\(in srgb, var\(--mark\) (\d+)%, transparent\)$/.exec(token);
  if (!mix) return muted(token, ink, ground);
  const share = Number(mix[1]) / 100;
  return mark.map((c, i) => c * share + ground[i]! * (1 - share)) as Rgb;
}

/**
 * The [[grid selection]] is said by its edges, a rule down each side of a
 * selected column and along each side of a selected row, because a tint laid
 * over the cell darkened an orphan row's pink into brown and was lost in the
 * missing side's hatching. The edge is in the mark colour, a graphic that must
 * be seen, so it is held to WCAG's 3:1 for one (1.4.11) against every fill a
 * selected cell can carry, with the selection's tint laid over the fill and
 * without it, since the tint is left off an orphan row, the missing side and a
 * changed cell. A high-contrast theme's fills are clear, so there the fill is
 * the page, or the hatching's stripe.
 */
const nonText = 3;
const grounds = [
  "page",
  "--added",
  "--removed",
  ...sides.map((side) => `--changed-${side}`),
  "--void-a",
  "--void-b",
];

for (const theme of themes) {
  const { name, foreground, page, palette } = theme;
  const ink = rgb(foreground);
  const mark = markIn(theme);
  const fill = (token: string): Rgb =>
    token === "page" ? rgb(page) : paint(palette.get(token)!, palette, foreground, page);

  describe(`${name} selection`, () => {
    test("the selection's edge is the mark colour", () => {
      assert.equal(palette.get("--picked-edge"), "var(--mark)");
    });
    for (const ground of grounds) {
      for (const washed of [false, true]) {
        const under = washed
          ? tinted(palette.get("--picked")!, mark, ink, fill(ground))
          : fill(ground);
        const measured = ratio(mark, under);
        const on = washed ? `${ground} under the tint` : ground;
        test(`the selection's edge on ${on} is ${measured.toFixed(2)}:1`, () => {
          assert.ok(measured >= nonText, `${measured.toFixed(2)}:1 is under ${nonText}:1`);
        });
      }
    }
  });

  /*
   * The marks at the grid's edges (ADR-0112). The gutter's fill is the page or
   * the divider's fill, as the frame draws it. The active row's number is in
   * the editor's ink on the gutter's tint, as text (4.5:1). The bar is a
   * graphic (3:1) on the gutter's tint, and on a changed row's number, which
   * keeps its changed fill. The active cell's ring is a graphic on its row's
   * band, under the selection's tint.
   */
  describe(`${name} marks at the grid's edges`, () => {
    for (const gutter of ["page", "--divider-fill"]) {
      const lit = tinted(palette.get("--gutter-lit")!, mark, ink, fill(gutter));
      const read = ratio(ink, lit);
      test(`the active row's number on the gutter's tint over ${gutter} is ${read.toFixed(2)}:1`, () => {
        assert.ok(read >= 4.5, `${read.toFixed(2)}:1 is under 4.5:1`);
      });
      const bar = ratio(mark, lit);
      test(`the bar on the gutter's tint over ${gutter} is ${bar.toFixed(2)}:1`, () => {
        assert.ok(bar >= nonText, `${bar.toFixed(2)}:1 is under ${nonText}:1`);
      });
    }
    for (const changed of sides.map((side) => `--changed-${side}`)) {
      const bar = ratio(mark, fill(changed));
      test(`the bar on ${changed} is ${bar.toFixed(2)}:1`, () => {
        assert.ok(bar >= nonText, `${bar.toFixed(2)}:1 is under ${nonText}:1`);
      });
    }
    const band = tinted(palette.get("--row-band")!, mark, ink, fill("page"));
    const ring = ratio(mark, tinted(palette.get("--picked")!, mark, ink, band));
    test(`the ring on the row's band under the tint is ${ring.toFixed(2)}:1`, () => {
      assert.ok(ring >= nonText, `${ring.toFixed(2)}:1 is under ${nonText}:1`);
    });
    // The paired header in a comparison's other pane has no tint: its 1px line
    // is on the header's own fill, the frame's.
    const paired = ratio(mark, fill("--frame-fill"));
    test(`the paired header's line on --frame-fill is ${paired.toFixed(2)}:1`, () => {
      assert.ok(paired >= nonText, `${paired.toFixed(2)}:1 is under ${nonText}:1`);
    });
  });

  /*
   * A mark never says "changed" (ADR-0112): the mark colour is not near a
   * changed ink's hue, so `markColour` keeps it, and it is neither ink.
   */
  test(`${name} mark colour is not a changed ink`, () => {
    const inks = sides.map((side) => resolved(palette, `--changed-${side}-ink`));
    const hex = `#${mark.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
    assert.equal(markColour(hex, inks, "neutral"), hex);
    for (const changed of inks) assert.notDeepEqual(mark, rgb(changed), changed);
  });
}

/**
 * The hatching's two stripes are told apart by 1.25:1 or more, so "this side has
 * no row" stays visible. The high-contrast themes are left out: their hatching
 * is ink on a clear page, and the stripe is the page.
 */
const hatchFloor = 1.25;
for (const { name, contrast, palette } of themes) {
  if (contrast) continue;
  test(`${name} hatching stripes are ${hatchFloor}:1 or more apart`, () => {
    const measured = ratio(rgb(palette.get("--void-a")!), rgb(palette.get("--void-b")!));
    assert.ok(measured >= hatchFloor, `${measured.toFixed(2)}:1 is under ${hatchFloor}:1`);
  });
}

/**
 * The outline round the hatching is 2:1 or more on the page, and as strong in
 * light as in dark (within 0.2), so "no row here" reads the same in either. It
 * is held under 3:1 on purpose. A stronger line competes with the selection's
 * edge. The high-contrast themes are left out: their hatching is ink on a
 * clear page and they draw no outline (`--void-edge` is transparent there).
 */
const outlineFloor = 2;
const outlineCeiling = 3;
const outlineSpread = 0.2;
const hatchOutlines = themes
  .filter(({ contrast }) => !contrast)
  .map(({ name, foreground, page, palette }) => {
    const edge = muted(palette.get("--void-edge")!, rgb(foreground), rgb(page));
    return { name, measured: ratio(edge, rgb(page)) };
  });
for (const { name, measured } of hatchOutlines) {
  test(`${name} outline round the hatching is ${measured.toFixed(2)}:1 on the page`, () => {
    assert.ok(measured >= outlineFloor, `${measured.toFixed(2)}:1 is under ${outlineFloor}:1`);
  });
}

for (const { name, measured } of hatchOutlines) {
  test(`${name} outline round the hatching is under ${outlineCeiling}:1 on the page`, () => {
    assert.ok(measured < outlineCeiling, `${measured.toFixed(2)}:1 is over ${outlineCeiling}:1`);
  });
}

test("the outline round the hatching is as strong in light as in dark", () => {
  const ratios = hatchOutlines.map(({ measured }) => measured);
  const spread = Math.max(...ratios) - Math.min(...ratios);
  assert.ok(spread <= outlineSpread, `${spread.toFixed(2)} apart is over ${outlineSpread}`);
});

test("a high-contrast theme draws no outline round the hatching", () => {
  for (const { name, palette } of themes.filter(({ contrast }) => contrast)) {
    assert.equal(palette.get("--void-edge"), "transparent", name);
  }
});

/**
 * The outline round the hatching is a 1px line in --void-edge on each side
 * alone, and the bottom layers of the cell's shadow stack: the selection's
 * ring and edges, and every other mark, draw over it.
 */
test("the outline round the hatching is drawn under the selection's ring and edges", () => {
  for (const [side, shadow] of [
    ["top", "inset 0 1px 0"],
    ["bottom", "inset 0 -1px 0"],
    ["left", "inset 1px 0 0"],
    ["right", "inset -1px 0 0"],
  ]) {
    assert.ok(
      rule(`.cell.void-${side}`).includes(`--mark-void-${side}: ${shadow} var(--void-edge);`),
      side,
    );
  }
  const layers = css.slice(css.indexOf("var(--mark-boxed-left, 0 0 transparent)"));
  const stack = layers.slice(0, layers.indexOf(";"));
  const under = Math.min(
    ...["top", "bottom", "left", "right"].map((side) => stack.indexOf(`--mark-void-${side}`)),
  );
  for (const over of [
    "--mark-ring",
    "--mark-top",
    "--mark-bottom",
    "--mark-left",
    "--mark-right",
  ]) {
    assert.ok(stack.indexOf(over) !== -1 && stack.indexOf(over) < under, `${over} is not over it`);
  }
  assert.match(stack, /var\(--mark-void-right, 0 0 transparent\)$/, "it is not the bottom layer");
});

test("an orphan row, a missing side and a changed cell take no tint and no row band under a selection", () => {
  for (const selector of [
    ".pane.right .row.s-added .cell",
    ".pane.left .row.s-removed .cell",
    ".cell.void",
    ".row .cell.diffcell",
  ]) {
    assert.match(rule(selector), /--picked-wash: transparent;/, selector);
    assert.match(rule(selector), /--band-wash: transparent;/, selector);
  }
  assert.match(
    rule(".row.banded .cell:not(.rownumber)"),
    /--mark-band: inset 0 0 0 100vmax var\(--band-wash\);/,
  );
});

/**
 * The cell a block of cells was started from is ringed in the selection's own
 * edge at its weight, as a spreadsheet draws the active cell in the colour of
 * the range it is in, and every cell in the block takes the selection's grey,
 * as a selected row's do — left off an orphan row and the missing side by the
 * same `--picked-wash`. The block is edged round its outside in that edge,
 * on each of a cell's sides that is outside it. The edge is held at 3:1 on every fill, with the grey and
 * without, above, so the ring needs no measure of its own. A stats table cell on
 * the Columns page takes the same rules (ADR-0114).
 */
test("a selected cell, in the grid or a stats table, is greyed as a row is, its block edged and its first cell ringed in the selection's edge", () => {
  assert.match(
    ruleHolding(".row .cell.inblock,", ".statstable td.inblock"),
    /--mark-wash: inset 0 0 0 100vmax var\(--picked-wash\);/,
  );
  const ring = ruleHolding(".row .cell.ringed,", ".statstable td.ringed");
  assert.match(ring, /--mark-ring: inset 0 0 0 2px var\(--picked-edge\);/);
  assert.doesNotMatch(ring, /--mark-wash/);
  assert.doesNotMatch(ring, /\boutline:/);
  assert.match(
    css,
    /var\(--mark-boxed-right, 0 0 transparent\),\s+var\(--mark-ring, 0 0 transparent\),\s+var\(--mark-top,/,
    "the ring is not over the selection's edges",
  );
  // The block's edge round its outside: the selection's edge, on each side alone.
  for (const [side, shadow] of [
    ["top", "inset 0 2px 0"],
    ["bottom", "inset 0 -2px 0"],
    ["left", "inset 2px 0 0"],
    ["right", "inset -2px 0 0"],
  ]) {
    const edge = ruleHolding(`.row .cell.edge-${side},`, `.statstable td.edge-${side}`);
    assert.ok(edge.includes(`--mark-${side}: ${shadow} var(--picked-edge);`), side);
    assert.doesNotMatch(edge, /--mark-wash/);
  }
});

/**
 * The card for a file that could not be opened (`unopened.ts`) says it is an
 * error by its 1px edge and fill in VS Code's error colours, and by the error
 * icon before its headline. The edge is the same on all four sides.
 */
test("the card for a file that could not be opened has an even edge and an icon in its ink", () => {
  const card = rule(".unopenedcard");
  assert.match(card, /\bborder: 1px solid\s+var\(--vscode-inputValidation-errorBorder,/);
  assert.doesNotMatch(card, /border-(left|right|top|bottom)/);
  assert.match(
    card,
    /\bcolor: var\(--vscode-inputValidation-errorForeground, var\(--vscode-foreground, CanvasText\)\);/,
  );
  assert.match(rule(".unopenedicon"), /\bfill: currentColor;/);
});

/**
 * The card's text and its icon, both in the card's ink, on the card's fill.
 * VS Code's defaults, from its colour registry: the fill is
 * `inputValidation.errorBackground`, and the ink is the editor's, since
 * `inputValidation.errorForeground` is not set in these themes. VS Code's
 * error red (`errorForeground`) is measured too, to say why the icon is not
 * drawn in it: #f85149 on #f2dede is 2.6:1 in Light Modern.
 */
const cards = [
  { theme: "Light Modern", foreground: "#3b3b3b", fill: "#f2dede" },
  { theme: "Dark Modern", foreground: "#cccccc", fill: "#5a1d1d" },
  { theme: "Dark High Contrast", foreground: "#ffffff", fill: "#000000" },
  { theme: "Light High Contrast", foreground: "#292929", fill: "#ffffff" },
];

for (const { theme, foreground, fill } of cards) {
  const measured = ratio(rgb(foreground), rgb(fill));
  test(`${theme}: the card's text and icon are ${measured.toFixed(2)}:1 on its fill`, () => {
    assert.ok(measured >= AA, `${measured.toFixed(2)}:1 is under ${AA}:1`);
  });
}

test("VS Code's error red is under 3:1 on the card's fill in Light Modern", () => {
  assert.ok(ratio(rgb("#f85149"), rgb(cards[0].fill)) < 3);
});

/**
 * The [[recent path]]s under a path field (ADR-0083), on VS Code's widget
 * colour: each entry's name in the widget's ink and its folder in the faint
 * ink, at rest, under the mouse (`list.hoverBackground`) and highlighted
 * (`list.activeSelectionBackground` and `list.activeSelectionForeground`),
 * where the folder is in the muted ink. The values are VS Code's own: the
 * theme's where it sets them, else its colour registry's default. A
 * high-contrast theme highlights an entry with an outline and no fill, as its
 * own lists do, so there the highlight is the widget in the editor's ink; its
 * hover is a clear wash, given here as its share of white or blue over the
 * widget.
 */
const recentLists = new Map([
  ["light", { hover: "#f2f2f2", fill: "#e8e8e8", ink: "#000000" }],
  ["dark", { hover: "#2a2d2e", fill: "#04395e", ink: "#ffffff" }],
  ["high-contrast dark", { hover: ["#ffffff", 0.1], fill: "widget", ink: "foreground" }],
  ["high-contrast light", { hover: ["#0f4a85", 0.1], fill: "widget", ink: "foreground" }],
] as [string, { hover: string | [string, number]; fill: string; ink: string }][]);

for (const { name, theme, foreground, widget, palette } of themes) {
  const list = recentLists.get(name)!;
  const pick = (token: string) =>
    rgb(token === "widget" ? widget : token === "foreground" ? foreground : token);
  const ground = rgb(widget);
  const [wash, share] = typeof list.hover === "string" ? [list.hover, 1] : list.hover;
  const hover = rgb(wash).map((c, i) => c * share + ground[i] * (1 - share)) as Rgb;
  const states: [string, Rgb, Rgb, string][] = [
    ["at rest", rgb(foreground), ground, "--ink-faint"],
    ["under the mouse", rgb(foreground), hover, "--ink-faint"],
    ["highlighted", pick(list.ink), pick(list.fill), "--ink-muted"],
  ];
  describe(`${name} (${theme}) recent paths`, () => {
    for (const [state, ink, under, faint] of states) {
      const said = ratio(ink, under);
      test(`an entry's name ${state} is ${said.toFixed(2)}:1`, () => {
        assert.ok(said >= AA, `${said.toFixed(2)}:1 is under ${AA}:1`);
      });
      const folder = ratio(muted(palette.get(faint)!, ink, under), under);
      test(`an entry's folder ${state}: ${faint} is ${folder.toFixed(2)}:1`, () => {
        assert.ok(folder >= AA, `${folder.toFixed(2)}:1 is under ${AA}:1`);
      });
    }
  });
}

test("a recent path's colours are the widget's and the list's", () => {
  const box = rule(".recentpaths");
  assert.match(box, /\bbackground: var\(--vscode-editorWidget-background,/);
  assert.match(box, /\bcolor: var\(--vscode-editorWidget-foreground,/);
  assert.match(rule(".recentpath:hover"), /\bbackground: var\(--vscode-list-hoverBackground,/);
  const lit = rule('.recentpath[aria-selected="true"]');
  assert.match(lit, /\bbackground: var\(--vscode-list-activeSelectionBackground,/);
  assert.match(lit, /\bcolor: var\(--vscode-list-activeSelectionForeground,/);
  assert.match(rule(".recentfolder"), /\bcolor: var\(--ink-faint\);/);
  assert.match(
    rule('.recentpath[aria-selected="true"] .recentfolder'),
    /\bcolor: var\(--ink-muted\);/,
  );
});

test("a high-contrast theme highlights a recent path with an outline and no fill", () => {
  const lit = rule(
    'body.vscode-high-contrast .recentpath[aria-selected="true"],\nbody.vscode-high-contrast-light .recentpath[aria-selected="true"]',
  );
  assert.match(lit, /\bbackground: none;/);
  assert.match(lit, /\bcolor: inherit;/);
  assert.match(lit, /\boutline: 1px solid var\(--vscode-contrastActiveBorder/);
});

test("a column's counts and one-sided marks are in the editor's ink (ADR-0095)", () => {
  const foreground = /color: var\(--vscode-foreground, CanvasText\);/;
  assert.match(rule(".changemark.differing"), foreground);
  assert.match(rule(".changemark.sidedmark"), foreground);
});

/** Every staged surface (ADR-0013), which one rule draws in the viewer and in the comparison. */
const STAGED_SURFACES =
  ".headers .cell.staged,\n.stage,\n.helpsample.staged,\n.profile label.staged :is(select, .rowbox)";

/**
 * A [[staged change]] has no colour (ADR-0095's amendment), so it cannot be
 * taken for an [[unimportant difference]], whose wavy underline stays amber: each
 * staged surface draws the hatch on its left edge in the staged ink, and none
 * has a fill or a hue of its own.
 */
test("every staged surface draws the hatch in ink, with no fill and no hue", () => {
  assert.doesNotMatch(css, /--pending/);
  assert.equal(staged.get("--staged-ink"), "var(--vscode-foreground, CanvasText)");
  const shared = rule(STAGED_SURFACES);
  assert.match(shared, /\n\s*background-image: var\(--staged-hatch\);/);
  assert.match(shared, /\n\s*background-size: var\(--staged-rule, 3px\) 100%;/);
  assert.match(shared, /\n\s*color: var\(--staged-ink\);/);
  assert.match(rule(".stage"), /\n\s*--staged-rule: 4px;/);
  const surfaces = [...css.matchAll(/\n([^{}/]*\.stage[^{}/]*)\{([^}]*)\}/g)].filter(
    ([, selector]) => /\.staged?(?![\w-])/.test(selector!) && !selector!.includes("button"),
  );
  assert.ok(surfaces.length >= 4, "the staged rules are not found");
  for (const [, selector, body] of surfaces) {
    assert.doesNotMatch(body!, /\n\s*background(?:-color)?:/, `${selector} has a fill`);
    assert.doesNotMatch(body!, /#[0-9a-f]{6}\b/i, `${selector} has a hue`);
  }
  // A staged field had a border: it has a dashed outline in ink.
  assert.match(
    rule(".profile label.staged :is(select, .rowbox):not(:focus)"),
    /\n\s*outline: 1px dashed var\(--staged-ink\);/,
  );
  assert.match(
    rule(".profile label.staged .nonebox:not(:focus-visible)"),
    /\n\s*outline: 1px dashed var\(--staged-ink\);/,
  );
  // Apply keeps VS Code's button colour, and its fallback is not amber.
  assert.match(
    rule(".stage button.apply"),
    /\n\s*background: var\(--vscode-button-background, var\(--vscode-focusBorder, Highlight\)\);/,
  );
});

/** The wavy underline of an [[unimportant difference]] on a cell keeps its amber (ADR-0095). */
test("an unimportant cell's wavy underline is still amber", () => {
  const minor = rgb(tokens(":root").get("--minor")!);
  const [r, g, b] = minor;
  assert.ok(r > g && g > b && saturation(minor) > 0.5, `--minor ${minor.join(",")} is not amber`);
});

/**
 * The [[column details]] panel is drawn on VS Code's side bar colour in Light
 * Modern and Dark Modern, and on the page in a high-contrast theme. Its text and
 * marks are measured on that ground (each theme's `sideBar`).
 */
test("the column details are drawn on the side bar colour, and a high-contrast theme keeps the page", () => {
  assert.match(rule(".columnsdetails"), /\n\s*background: var\(--details-ground\);/);
  assert.match(tokens(":root").get("--details-ground")!, /^var\(--vscode-sideBar-background, /);
  const contrastGround = tokensWith(
    "body.vscode-high-contrast,\nbody.vscode-high-contrast-light",
    "--details-ground",
  );
  assert.match(contrastGround.get("--details-ground")!, /^var\(--vscode-editor-background, /);
});

for (const { name, theme, foreground, palette, sideBar } of themes) {
  const ground = rgb(sideBar);
  describe(`${name} (${theme}), the column details`, () => {
    const inks: [string, Rgb][] = [
      ["the text", rgb(foreground)],
      ["--ink-muted", muted(palette.get("--ink-muted")!, rgb(foreground), ground)],
      ["--ink-faint", muted(palette.get("--ink-faint")!, rgb(foreground), ground)],
    ];
    for (const [what, ink] of inks) {
      const measured = ratio(ink, ground);
      test(`${what} on the side bar is ${measured.toFixed(2)}:1`, () => {
        assert.ok(measured >= AA, `${measured.toFixed(2)}:1 is under ${AA}:1`);
      });
    }
    // The changed ink is the panel's ring and gap mark, graphics, at 3:1.
    for (const side of sides) {
      const sided = new Map(onSide(palette, side));
      const ink = paint(sided.get("--changed-ink")!, sided, foreground, sideBar);
      const measured = ratio(ink, ground);
      test(`the ${side} changed ink on the side bar is ${measured.toFixed(2)}:1`, () => {
        assert.ok(measured >= 3, `${measured.toFixed(2)}:1 is under 3:1`);
      });
    }
  });
}
