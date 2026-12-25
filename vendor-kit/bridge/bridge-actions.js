// What this vendor shares with other sites: two reads for anyone, and two changes for the
// planners it trusts. A change opens this vendor's own window, where the visitor decides.
import { CONFIG, PLANNERS } from "../js/config.js";
import { Desk, ReceiptStore } from "../js/desk.js";
import { h } from "../js/dom.js";
import { showPanel } from "../js/move-panel.js";
import { factsAction, quoteAction } from "../js/quote-action.js";

const EVERYONE = { availability: "bridge", callerOrigins: ["*"] };
let storage = null;
try { storage = window.localStorage; } catch { /* blocked in this frame */ }
const desk = new Desk(CONFIG, new ReceiptStore(`desk/${CONFIG.id}`, storage));

const host = origin => {
  try { return new URL(origin).host; } catch { return "Another site"; }
};

/** Dress this bare window as the vendor's own site, then ask. */
async function inWindow(kind, request, context) {
  document.title = CONFIG.name;
  document.documentElement.style.setProperty("--brand", CONFIG.color);
  // Wait for the styles, though not for long, so the question never flashes undressed.
  const styles = h("link", { rel: "stylesheet", href: new URL("../styles.css", import.meta.url).href });
  await new Promise(resolve => {
    styles.onload = styles.onerror = resolve;
    setTimeout(resolve, 800);
    document.head.append(styles);
  });
  const box = h("main", { class: "panel" });
  document.body.className = "window";
  document.body.replaceChildren(h("header", { class: "window-head" }, CONFIG.name), box);
  return showPanel({ desk, kind, request, box, from: host(context?.callerOrigin) });
}

const id = description => ({ type: "string", minLength: 1, maxLength: 80, description });

export function registerActions(actions) {
  actions.register(factsAction(desk, EVERYONE));
  actions.register(quoteAction(desk, EVERYONE));
  actions.register({
    name: "desk_move",
    description: "Move a booking to a new day. Opens this vendor's window, where the visitor confirms. The same moveId never moves a booking twice.",
    effect: "irreversible",
    availability: "bridge",
    callerOrigins: PLANNERS,
    confirmsInWindow: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["moveId", "bookingRef", "toDate", "expectedFeeCents"],
      properties: {
        moveId: id("The planner's id for this whole move, the same for every vendor."),
        bookingRef: id("The booking number."),
        toDate: { type: "string", format: "date", description: "The new day, YYYY-MM-DD." },
        expectedFeeCents: { type: "integer", minimum: 0, description: "The fee the visitor was quoted, in cents." },
      },
    },
    execute: (request, context) => inWindow("move", request, context),
  });
  actions.register({
    name: "desk_undo",
    description: "Take a moved booking back to its old day. Opens this vendor's window, where the visitor confirms.",
    effect: "irreversible",
    availability: "bridge",
    callerOrigins: PLANNERS,
    confirmsInWindow: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["moveId", "bookingRef"],
      properties: { moveId: id("The id the booking was moved with."), bookingRef: id("The booking number.") },
    },
    execute: (request, context) => inWindow("undo", request, context),
  });
}
