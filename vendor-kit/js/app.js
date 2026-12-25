// The vendor's own page: its terms, and a form to look up a booking and move it.
import { CONFIG } from "./config.js";
import { addDays, longDate, money, shortDate } from "./dates.js";
import { Desk, ReceiptStore } from "./desk.js";
import { h } from "./dom.js";
import { showPanel } from "./move-panel.js";

/** Moves made on this page share one id, so a booking moved here can be taken back here. */
const PAGE_MOVE = "own-page";

export class App {
  constructor(desk) {
    this.desk = desk;
    document.documentElement.style.setProperty("--brand", CONFIG.color);
    const facts = desk.facts();
    document.querySelector("#facts").replaceChildren(...facts.facts.map(fact => h("li", {}, fact)));
    document.querySelector("#terms").replaceChildren(...[...facts.moving, facts.takingBack, ...facts.cancelling, ...(CONFIG.calendar.closedText ? [`${CONFIG.calendar.closedText}.`] : []), ...(CONFIG.limits?.text ? [CONFIG.limits.text] : [])].map(term => h("li", {}, term)));
    const form = document.querySelector("#lookup");
    form.addEventListener("submit", event => {
      event.preventDefault();
      this.look(form.elements.ref.value);
    });
  }

  /** Show a booking and the next three weeks. */
  look(ref) {
    const box = document.querySelector("#booking");
    const booking = this.desk.booking(ref, PAGE_MOVE);
    if (!booking) {
      box.replaceChildren(h("p", { role: "alert" }, this.desk.unknownBooking().reason));
      return;
    }
    const start = this.desk.today();
    const days = Array.from({ length: 21 }, (_, i) => addDays(start, i + 1));
    const quote = this.desk.quote({ bookingRef: ref, days });
    const receipt = this.desk.receipt(PAGE_MOVE, booking.ref);
    box.replaceChildren(...[
      h("h3", {}, booking.what),
      h("p", {}, `Booked for ${longDate(booking.date)}, ${quote.booking.price}.`),
      receipt && !receipt.undoneAt ? h("button", { onclick: () => this.panel("undo", { moveId: PAGE_MOVE, bookingRef: booking.ref }) }, `Go back to ${shortDate(receipt.from)}`) : null,
      h("div", { class: "days" }, quote.days.filter(day => day.date !== booking.date).map(day => (day.free
        ? h("button", { onclick: () => this.panel("move", { moveId: PAGE_MOVE, bookingRef: booking.ref, toDate: day.date, expectedFeeCents: day.feeCents }) }, h("b", {}, shortDate(day.date)), day.feeCents ? money(day.feeCents) : "Free")
        : h("span", { class: "taken" }, h("b", {}, shortDate(day.date)), day.reason)))),
    ].filter(Boolean));
  }

  async panel(kind, request) {
    const box = document.querySelector("#booking");
    await showPanel({ desk: this.desk, kind, request, box });
    box.append(h("button", { onclick: () => this.look(request.bookingRef) }, "Back to the booking"));
  }
}

let storage = null;
try { storage = window.localStorage; } catch { /* blocked: this tab only */ }
App.page = new App(new Desk(CONFIG, new ReceiptStore(`desk/${CONFIG.id}`, storage)));
