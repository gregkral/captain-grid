/**
 * The writer of a `vscode://` link to Captain Grid, which `links.ts` reads.
 *
 * Apart from the reader, because the reader runs only in the extension host
 * (it reads paths with `node:path`), and a tab's page writes a link too: an
 * [[orphaned tab]] has no host to ask, so it writes its own Reopen link, and
 * VS Code gives it to the host that runs now (ADR-0081).
 */
import type { Asked, Call } from "./links.ts";
import type { Kept } from "./restore.ts";
import type { Profile, Source } from "./engine/comparison.ts";
import type { Side } from "./stale.ts";

/**
 * The link that makes the call to `asked`, under `base`
 * (`vscode://<publisher>.captain-grid`, or a fork's own scheme), with the
 * `reply` id if one is given, and `tab=false` for a [[check]] (`check`). Each
 * value is encoded twice, because VS Code's `Uri` decodes the query once
 * before `readLink` sees it (ADR-0046).
 */
export function linkTo(base: string, { asked, check }: Call, reply?: string): string {
  return written(base, asked, [
    ...(check ? [["tab", "false"] as [string, string]] : []),
    ...(reply === undefined ? [] : [["reply", reply] as [string, string]]),
  ]);
}

/** What an [[orphaned tab]] carries into the tab that replaces it (ADR-0081). */
export type Carried = { profile?: Profile; source?: Source; filter?: string };

/**
 * The Reopen link of an [[orphaned tab]] that `kept` its files (ADR-0081): the
 * same pair, each side at its git version if it had one, with the
 * comparison's profile; or the same file with the viewer's source and filter
 * text; or a new empty tab where it had none yet. The `reopen` parameter tells
 * the host to close the orphaned tab.
 */
export function reopenLink(base: string, kept: Kept, carried: Carried): string {
  const reopen: [string, string][] = [["reopen", "1"]];
  switch (kept.kind) {
    case "comparison": {
      const { left, right, refs } = kept;
      const asked = { compare: { left, right }, refs, profile: carried.profile };
      return written(base, asked, reopen);
    }
    case "viewer":
      return written(
        base,
        { view: kept.path, source: carried.source, filter: carried.filter },
        reopen,
      );
    case "newComparison":
      return `${base}/compare?${query(reopen)}`;
    case "newViewer":
      return `${base}/view?${query(reopen)}`;
  }
}

/** The link to `asked`, with `extra` parameters after its own. */
function written(base: string, asked: Asked, extra: [string, string][]): string {
  const [route, params] = paramsOf(asked);
  return `${base}/${route}?${query([...params, ...extra])}`;
}

/** The route of `asked`, and its parameters in the order a link writes them. */
function paramsOf(asked: Asked): [string, [string, string][]] {
  const refParam = (side: Side): [string, string][] => {
    const ref = "compare" in asked ? asked.refs?.[side] : undefined;
    return ref === undefined ? [] : [[`${side}Ref`, ref]];
  };
  const json = (name: string, value: unknown): [string, string][] =>
    value === undefined ? [] : [[name, JSON.stringify(value)]];
  const sheet: [string, string][] = asked.sheet === undefined ? [] : [["sheet", asked.sheet]];
  if ("view" in asked) {
    return [
      "view",
      [
        ["file", asked.view],
        ...json("source", asked.source),
        ...(asked.filter === undefined ? [] : [["filter", asked.filter] as [string, string]]),
        ...sheet,
      ],
    ];
  }
  return [
    "compare",
    [
      ["left", asked.compare.left],
      ...refParam("left"),
      ["right", asked.compare.right],
      ...refParam("right"),
      ...(asked.key ?? []).map((column): [string, string] => ["key", column]),
      ...json("profile", asked.profile),
      ...sheet,
    ],
  ];
}

/** A link's query of `params`, each value encoded twice. */
function query(params: [string, string][]): string {
  return params
    .map(([name, value]) => `${name}=${encodeURIComponent(encodeURIComponent(value))}`)
    .join("&");
}
