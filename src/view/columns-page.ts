/**
 * A tab's two pages, *Rows* and *Columns* (CONTEXT.md, Columns page): the
 * switch between them, and the Columns page's element. One module for the viewer, the
 * comparison and the output viewer (parity): `main.ts` decides when a page
 * shows, and this draws the switch and the page.
 *
 * - The page switch stands at the left end of the bar. It is an ARIA tab list:
 *   a screen reader hears its two pages and which one is on. The arrow keys
 *   move the focus along it, and Enter or Space shows the page that has the
 *   focus. Out of room, the bar drops its words first (`room.ts`, `pages`).
 * - The Columns page holds only the stats tables: one in a viewer, two side
 *   by side in a comparison.
 */
import { element, outline, text } from "./dom.ts";
import { tabKey } from "./strip.ts";

/** A tab's page: the grid's rows, or the [[column stats]] of the file or of each file. */
export type TabPage = "rows" | "columns";

/** The pages in the order the switch shows them. */
const PAGES: readonly TabPage[] = ["rows", "columns"];

/** Each page's name: its tab's words, its accessible name and its card's heading. */
export const PAGE_NAMES: Record<TabPage, string> = { rows: "Rows", columns: "Columns" };

/**
 * The page a tab is asked to show: a page by name (*Show Rows*, *Show Columns*),
 * or `"other"`, the page that is not shown now (*Switch Page*, ADR-0093).
 */
export type PageAsked = TabPage | "other";

/**
 * How the user chose a page: a click on its tab (`pointer`), Enter or Space on
 * a tab with [[keyboard focus]] (`tab-key`), or a page command (`command`).
 * The page commands are *Switch Page* and its key, *Show Rows* and *Show
 * Columns*: each comes as the `"page"` message, and shows a page as a click on
 * its tab does. `main.ts` gives the focus by it (`choosePage`).
 */
export type PageChoice = "pointer" | "tab-key" | "command";

/** The page that `shown` is not: what *Switch Page* shows. */
export function otherPage(shown: TabPage): TabPage {
  return PAGES[(PAGES.indexOf(shown) + 1) % PAGES.length]!;
}

/**
 * What each page's card says under its name: one sentence of what the page
 * shows, in a viewer (`viewer`) or in a comparison.
 */
export function pageSays(page: TabPage, viewer: boolean): string {
  if (page === "rows") {
    return viewer ? "Shows the rows of the file." : "Shows the rows of both files, side by side.";
  }
  return viewer
    ? "Shows the stats of each column of the file."
    : "Shows the stats of each column of each file.";
}

/** Each page's glyph, as a 16-unit outline path, drawn as the bar's glyphs are. */
const PAGE_ICONS: Record<TabPage, string> = {
  rows: '<rect x="2" y="2.5" width="12" height="11" rx="1"/><path d="M2 6h12M2 9.5h12M5.5 2.5v11"/>',
  columns: '<rect x="2" y="2.5" width="12" height="11" rx="1"/><path d="M6 2.5v11M10 2.5v11"/>',
};

/**
 * A tab in a framed switch of the bar: a page tab (*Rows* · *Columns*) and a
 * tab of the [[status switch]] (*All* · *Differences*) alike, so the two
 * switches look the same (ADR-0097, ADR-0108). `kind` is its own classes,
 * `glyph` its 16-unit outline path, where it has one, and `words` its label.
 * Lit with the class `on`: an ink border and fill, or an outline in a
 * high-contrast theme (ADR-0101). No colour.
 */
export function barTab(kind: string, words: string, glyph?: string): HTMLButtonElement {
  const tab = document.createElement("button");
  tab.type = "button";
  tab.className = `pagetab ${kind}`;
  if (glyph !== undefined) {
    tab.append(outline(glyph, "baricon"));
  }
  tab.append(text("span", "barlabel", words));
  return tab;
}

/** The id of the Columns page, which the switch's Columns tab controls. */
const COLUMNS_ID = "columnspage";

/**
 * The Rows · Columns switch. It is built once and kept, so a repaint of the
 * bar puts the same element back, and the page shown does not change the bar.
 * `pick` shows a page, and says how the user chose it: a click, or Enter or
 * Space on a tab (`PageChoice`). `card` gives each
 * tab its [[hover card]], which `main.ts` draws by the one card rule.
 */
export class PageSwitch {
  readonly element: HTMLElement = element("div", "pageswitch");
  readonly #tabs: HTMLButtonElement[];

  constructor(
    pick: (page: TabPage, by: PageChoice) => void,
    card: (tab: HTMLButtonElement, page: TabPage) => void,
  ) {
    this.element.setAttribute("role", "tablist");
    this.element.setAttribute("aria-label", "Page");
    this.#tabs = PAGES.map((page, at) => {
      const tab = barTab(page, PAGE_NAMES[page], PAGE_ICONS[page]);
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-label", PAGE_NAMES[page]);
      if (page === "columns") {
        tab.setAttribute("aria-controls", COLUMNS_ID);
      }
      // Enter or Space on a button is a click with no pointer press (`detail` 0).
      // A synthetic click (a screen reader, `element.click()`) also counts as a key on the tab.
      tab.addEventListener("click", (event) =>
        pick(page, event.detail === 0 ? "tab-key" : "pointer"),
      );
      card(tab, page);
      tab.addEventListener("keydown", (event) => {
        const to = tabKey(event.key, at, PAGES.length);
        if (to !== undefined) {
          event.preventDefault();
          this.#tabs[to]!.focus();
        }
      });
      return tab;
    });
    this.element.append(...this.#tabs);
    this.show("rows");
  }

  /** Light `page`'s tab, and make it the switch's one Tab stop. */
  show(page: TabPage): void {
    PAGES.forEach((each, at) => {
      const tab = this.#tabs[at]!;
      const on = each === page;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      tab.classList.toggle("on", on);
    });
  }
}

/**
 * The Columns page: the [[column stats]] tables only, which `columns-view.ts`
 * puts in it. Hidden until the tab shows it.
 */
export function columnsPage(): HTMLElement {
  const page = element("section", "columnspage");
  page.id = COLUMNS_ID;
  page.setAttribute("role", "tabpanel");
  page.setAttribute("aria-label", PAGE_NAMES.columns);
  page.hidden = true;
  return page;
}
