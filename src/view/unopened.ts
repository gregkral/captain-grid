/**
 * A file, or one of a pair, that could not be opened: said in the tab, in
 * place of the grid (`explain.ts` says what).
 *
 * A card in VS Code's error colours and never a [[diff]] colour, since
 * nothing here is a difference. The error icon stands before the headline.
 * Under it are what to try, the buttons that act on it, and the reader's own
 * words folded under *Details* for anyone reporting it. No grid is drawn under it: there is nothing to draw.
 *
 * A comparison splits it into its two [[pane]]s where the divider was left,
 * and stands the card in the pane of the side that failed, so which file it
 * was is where the eye goes to look for it; a failure of neither side stands
 * across both.
 */
import { ERROR_GLYPH, glyphIcon } from "./dom.ts";
import type { Explained, RemedyAction } from "./messages.ts";

/**
 * The failure as the tab shows it. `split` is a comparison's: where the
 * divider was left. `press` carries out a button.
 */
export function unopened(
  explained: Explained,
  press: (action: RemedyAction) => void,
  split?: number,
): HTMLElement {
  const root = div("unopenedpanel");
  const card = div("unopenedcard");
  card.setAttribute("role", "alert");
  if (explained.side) {
    card.append(text("unopenedside", explained.side === "left" ? "Left file" : "Right file"));
  }
  const headline = div("unopenedheadline");
  const icon = glyphIcon(ERROR_GLYPH);
  icon.classList.add("unopenedicon");
  headline.append(icon, text("unopenedwords", explained.headline));
  card.append(headline);
  if (explained.advice) {
    card.append(text("unopenedadvice", explained.advice));
  }
  const buttons = div("unopenedactions");
  explained.remedies.forEach((remedy, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = index === 0 ? "unopenedbutton primary" : "unopenedbutton";
    button.textContent = remedy.label;
    button.addEventListener("click", () => press(remedy.action));
    buttons.append(button);
  });
  card.append(buttons);
  if (explained.details) {
    const details = document.createElement("details");
    details.className = "unopeneddetails";
    const summary = document.createElement("summary");
    summary.textContent = "Details";
    const said = document.createElement("pre");
    said.textContent = explained.details;
    details.append(summary, said);
    card.append(details);
  }

  if (split === undefined || explained.side === undefined) {
    root.append(card);
    return root;
  }
  const left = div("unopenedpane");
  const right = div("unopenedpane");
  left.style.flexGrow = String(split);
  right.style.flexGrow = String(1 - split);
  (explained.side === "left" ? left : right).append(card);
  root.classList.add("unopenedpair");
  root.append(left, right);
  return root;
}

/** An empty `div` of `className`. */
function div(className: string): HTMLElement {
  const made = document.createElement("div");
  made.className = className;
  return made;
}

/** A `div` of `className` saying `said`. */
function text(className: string, said: string): HTMLElement {
  const made = div(className);
  made.textContent = said;
  return made;
}
