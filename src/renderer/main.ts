/**
 * The notebook renderer that draws an [[output viewer]] (ADR-0052): the
 * output type Captain Grid's display hook answers, drawn as the [[viewer]] tab's
 * own grid.
 *
 * **The grid is the viewer's bundle, not a copy of it.** `webview.js` is one
 * page's application: it builds into `document.body`, keeps its state at
 * module level and talks through `acquireVsCodeApi`. So each output gets a page
 * of its own — an iframe written from the bundle's text — and a stand-in for
 * `acquireVsCodeApi` that posts to this renderer, which relays to the host
 * through the renderer's messaging. Everything the grid does in a tab it
 * does here, by the same code.
 *
 * **Nothing is built until the output is on screen.** A notebook run top to
 * bottom may display dozens of frames; each output's page, and with it the
 * host's snapshot and engine, waits until the output first scrolls into view.
 *
 * **The page is dressed as the notebook is.** A webview's theme is the
 * `--vscode-*` variables on its root and a class on its body, which an iframe
 * does not inherit, so they are copied in and kept in step.
 *
 * **A wheel the grid cannot use is the notebook's.** VS Code scrolls the
 * notebook from wheels the output's page sees, and it never sees one inside an
 * iframe; so the page hands back any wheel that no scroller in it could move,
 * and the renderer raises it where VS Code is listening.
 *
 * **A comparison output is a line and a button, not a grid** (`compared.ts`):
 * the button asks the host to open the comparison again.
 *
 * Runs in the notebook's output webview: no Node, no `vscode`.
 */
import type { FromView, ToView } from "../view/messages.ts";
import { comparedCard } from "./compared.ts";
import { COMPARE_MIME } from "../output-types.ts";
import { frameHeight } from "./height.ts";

/** One output item, as VS Code hands it to a renderer. */
type OutputItem = { id: string; mime: string; json(): unknown };

/** What VS Code gives a renderer that declares messaging. */
type RendererContext = {
  postMessage?(message: unknown): void;
  onDidReceiveMessage?(listener: (message: unknown) => void): { dispose(): void };
};

/** What a renderer answers VS Code with. */
type RendererApi = {
  renderOutputItem(item: OutputItem, element: HTMLElement, signal: AbortSignal): void;
  disposeOutputItem?(id?: string): void;
};

/**
 * What goes from here to the host: which drawing of which output, and what
 * its grid said. Or: the **Open comparison** button of a compare output was
 * pressed.
 */
export type ToHost =
  | { view: string; output: unknown; message: FromView }
  | { view: string; output: unknown; gone: true }
  | { view: string; output: unknown; open: true };

/**
 * What the host says back: to which drawing, and what to tell its grid. Or, to
 * a compare output: the line to show in place of its button, because the
 * kernel no longer holds its frames.
 */
export type FromHost = { view: string; message: ToView } | { view: string; unheld: string };

/** A comparison output's button, in VS Code's colours for a button. */
const BUTTON = [
  "margin-top: 6px",
  "padding: 4px 12px",
  "border: 1px solid var(--vscode-button-border, transparent)",
  "border-radius: 2px",
  "color: var(--vscode-button-foreground)",
  "background: var(--vscode-button-background)",
  "font: inherit",
  "cursor: pointer",
].join("; ");

/** One output drawn: its page, once built, and what it is of. */
type Drawn = {
  view: string;
  output: unknown;
  element: HTMLElement;
  frame?: HTMLIFrameElement;
  watching?: IntersectionObserver;
  /** Disposed, perhaps while its page was still being fetched. */
  gone?: boolean;
};

/** The bundle's text, fetched once for every output this renderer draws. */
let bundle: Promise<{ script: string; style: string }> | undefined;

/** The bundle's text, from beside the renderer at `here`. */
function fetched(here: string): Promise<{ script: string; style: string }> {
  bundle ??= Promise.all(
    ["webview.js", "webview.css"].map(async (file) => {
      const answer = await fetch(new URL(file, here));
      if (!answer.ok) {
        throw new Error(`${file}: ${answer.status}`);
      }
      return answer.text();
    }),
  ).then(([script, style]) => ({ script, style }));
  return bundle;
}

/**
 * The renderer, whose module is at `here`: its URL, which the bundle it draws
 * with is beside (`index.mts` hands it in, being the one module that can ask).
 */
export function renderer(here: string, context: RendererContext): RendererApi {
  /** Each output drawn, by VS Code's id for it. */
  const drawn = new Map<string, Drawn>();
  /** The same, by the view id its page posts under. */
  const views = new Map<string, Drawn>();

  /** Each comparison output drawn, by the id that VS Code gives it: the view id that it asks the host under. */
  const compared = new Map<string, string>();
  /** The same outputs, by that view id: what draws one again with the line from the host. */
  const asking = new Map<string, (gone: string) => void>();
  /**
   * The line from the host for each comparison output whose frames are gone,
   * by the id of the output. A redraw of the output shows the line again, not
   * the button. The frames do not come back, so the line is never removed.
   */
  const goneLines = new Map<string, string>();

  context.onDidReceiveMessage?.((said) => {
    const told = said as FromHost;
    if ("unheld" in told) {
      asking.get(told.view)?.(told.unheld);
      return;
    }
    views.get(told.view)?.frame?.contentWindow?.postMessage(told.message, "*");
  });

  window.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as { captainGridView?: string; message?: FromView; wheel?: Wheel };
    const at =
      typeof data?.captainGridView === "string" ? views.get(data.captainGridView) : undefined;
    if (!at || event.source !== at.frame?.contentWindow) {
      return;
    }
    if (data.wheel) {
      at.element.dispatchEvent(raised(data.wheel));
      return;
    }
    if (data.message) {
      const sent: ToHost = { view: at.view, output: at.output, message: data.message };
      context.postMessage?.(sent);
    }
  });

  keepDressed(() => views.values());

  /** Draw `item`, a comparison output, into `element`: its line, and its button or the line in its place. */
  function drawCompared(item: OutputItem, element: HTMLElement): void {
    const output = item.json();
    const view = crypto.randomUUID();
    const post = context.postMessage?.bind(context);
    const id = (output as { id?: unknown } | null)?.id;
    const draw = (gone?: string) => {
      if (gone !== undefined && typeof id === "string") {
        goneLines.set(id, gone);
      }
      const card = comparedCard(output, { asks: Boolean(post), gone });
      const line = document.createElement("div");
      line.textContent = card.line;
      element.replaceChildren(line);
      if (card.gone !== undefined) {
        const said = document.createElement("div");
        said.textContent = card.gone;
        element.append(said);
      } else if (card.button && post) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = card.button;
        button.style.cssText = BUTTON;
        button.addEventListener("click", () => {
          const sent: ToHost = { view, output, open: true };
          post(sent);
        });
        element.append(button);
      }
    };
    draw(typeof id === "string" ? goneLines.get(id) : undefined);
    compared.set(item.id, view);
    asking.set(view, draw);
  }

  function dispose(id: string): void {
    const asks = compared.get(id);
    if (asks !== undefined) {
      compared.delete(id);
      asking.delete(asks);
    }
    const one = drawn.get(id);
    if (!one) {
      return;
    }
    drawn.delete(id);
    views.delete(one.view);
    one.gone = true;
    one.watching?.disconnect();
    one.frame?.remove();
    if (one.frame) {
      const sent: ToHost = { view: one.view, output: one.output, gone: true };
      context.postMessage?.(sent);
    }
  }

  return {
    renderOutputItem(item, element) {
      dispose(item.id);
      element.replaceChildren();
      if (item.mime === COMPARE_MIME) {
        drawCompared(item, element);
        return;
      }
      if (!context.postMessage) {
        element.textContent =
          "Captain Grid draws this output only inside VS Code, with Captain Grid installed.";
        return;
      }
      const output = item.json();
      const one: Drawn = { view: crypto.randomUUID(), output, element };
      drawn.set(item.id, one);
      views.set(one.view, one);
      const rows = (output as { rows?: unknown })?.rows;
      element.style.height = `${frameHeight(typeof rows === "number" ? rows : 0)}px`;
      element.style.minHeight = "160px";
      element.style.resize = "vertical";
      element.style.overflow = "hidden";
      element.style.display = "flex";
      // Built the first time any of it is on screen, and never taken down for
      // scrolling away: its rows stay drawn, and its engine is the pool's.
      one.watching = new IntersectionObserver((seen) => {
        if (!seen.some((entry) => entry.isIntersecting) || one.frame) {
          return;
        }
        one.watching?.disconnect();
        void build(one, here);
      });
      one.watching.observe(element);
    },
    disposeOutputItem(id) {
      for (const key of id === undefined ? [...drawn.keys()] : [id]) {
        dispose(key);
      }
    },
  };
}

/** Build the page for `one`, from the bundle and the notebook's dress. */
async function build(one: Drawn, here: string): Promise<void> {
  let page: { script: string; style: string };
  try {
    page = await fetched(here);
  } catch (failure) {
    if (!one.gone) {
      one.element.textContent = `Captain Grid could not load its viewer: ${String(failure)}`;
    }
    return;
  }
  // Its element may hold another render's page by now.
  if (one.gone) {
    return;
  }
  const frame = document.createElement("iframe");
  frame.style.border = "0";
  frame.style.flex = "1";
  frame.style.width = "100%";
  frame.title = "Captain Grid";
  frame.srcdoc = pageFor(one.view, page);
  one.frame = frame;
  one.element.append(frame);
}

/** The page an output's grid runs in: the notebook's dress, the stand-in, and the bundle. */
function pageFor(view: string, page: { script: string; style: string }): string {
  const root = document.documentElement;
  const defaults = document.getElementById("_defaultStyles")?.textContent ?? "";
  return `<!DOCTYPE html>
<html lang="en" style="${attribute(root.style.cssText)}">
<head>
<meta charset="utf-8" />
<style>${inert(defaults, "style")}</style>
<style>${inert(page.style, "style")}html, body { height: 100%; }</style>
</head>
<body class="${attribute(document.body.className)}" data-grid="viewer" data-host="output">
<script>(${standIn.toString()})(${JSON.stringify(view)});</script>
<script>${inert(page.script, "script")}</script>
</body>
</html>`;
}

/**
 * What runs in an output's page before the bundle: `acquireVsCodeApi` as the
 * bundle expects it, posting to the renderer, and the wheel handed back.
 * Self-contained, since it is written into the page as its own text.
 */
function standIn(view: string): void {
  const post = (said: object) => window.parent.postMessage({ captainGridView: view, ...said }, "*");
  (window as unknown as { acquireVsCodeApi(): unknown }).acquireVsCodeApi = () => ({
    postMessage: (message: unknown) => post({ message }),
    getState: () => undefined,
    setState: () => {},
  });
  /** Whether `at` could scroll along the wheel's way on an axis, `delta` pixels. */
  const room = (at: Element, delta: number, vertical: boolean) => {
    const style = getComputedStyle(at);
    if (!/(auto|scroll)/.test(vertical ? style.overflowY : style.overflowX)) {
      return false;
    }
    const offset = vertical ? at.scrollTop : at.scrollLeft;
    const travel = vertical ? at.scrollHeight - at.clientHeight : at.scrollWidth - at.clientWidth;
    return delta < 0 ? offset > 0 : offset < travel - 1;
  };
  window.addEventListener(
    "wheel",
    (event) => {
      // The grid took a sideways wheel as its own.
      if (event.defaultPrevented) {
        return;
      }
      for (let at = event.target as Element | null; at; at = at.parentElement) {
        if (
          (event.deltaY !== 0 && room(at, event.deltaY, true)) ||
          (event.deltaX !== 0 && room(at, event.deltaX, false))
        ) {
          return;
        }
      }
      // The legacy deltas too, which VS Code reads before the standard ones.
      const legacy = event as WheelEvent & Record<string, number | undefined>;
      post({
        wheel: {
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          deltaMode: event.deltaMode,
          wheelDelta: legacy.wheelDelta,
          wheelDeltaX: legacy.wheelDeltaX,
          wheelDeltaY: legacy.wheelDeltaY,
        },
      });
    },
    { passive: true },
  );
}

/** A wheel as an output's page hands it back: the standard deltas, and the legacy ones where it had them. */
type Wheel = {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  wheelDelta?: number;
  wheelDeltaX?: number;
  wheelDeltaY?: number;
};

/**
 * The wheel raised where VS Code listens for one to scroll the notebook by.
 * VS Code reads `wheelDeltaX` and `wheelDeltaY` before the standard deltas, and
 * a wheel made in script has them at nought, which would scroll by nothing: so
 * they are set to the ones the page saw.
 */
function raised(wheel: Wheel): WheelEvent {
  const { wheelDelta, wheelDeltaX, wheelDeltaY, ...standard } = wheel;
  const event = new WheelEvent("wheel", { ...standard, bubbles: true });
  for (const [name, value] of Object.entries({ wheelDelta, wheelDeltaX, wheelDeltaY })) {
    if (typeof value === "number") {
      Object.defineProperty(event, name, { value });
    }
  }
  return event;
}

/** Keep every page's theme the notebook's as the user changes it. */
function keepDressed(pages: () => Iterable<Drawn>): void {
  const dress = () => {
    for (const one of pages()) {
      const inner = one.frame?.contentDocument;
      if (!inner?.body) {
        continue;
      }
      inner.documentElement.style.cssText = document.documentElement.style.cssText;
      inner.body.className = document.body.className;
    }
  };
  const watching = new MutationObserver(dress);
  watching.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
  watching.observe(document.body, { attributes: true, attributeFilter: ["class"] });
}

/** Text as an attribute's value inside double quotes. */
function attribute(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** A script's or a stylesheet's text, unable to close the element it is written into. */
function inert(text: string, element: "script" | "style"): string {
  return text.replace(new RegExp(`</(${element})`, "gi"), "<\\/$1");
}
