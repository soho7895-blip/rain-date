// The form that moves a booking or takes it back. The vendor's own page shows it in place,
// and the bridge shows it in a window when a planner's page asked for it.
import { longDate, money } from "./dates.js";
import { h } from "./dom.js";

/**
 * Show the change and wait for the visitor.
 *
 * :param desk: The Desk.
 * :param kind: "move" or "undo".
 * :param request: {moveId, bookingRef, toDate, expectedFeeCents}.
 * :param box: Where to draw.
 * :param from: The host that asked, or "" on the vendor's own page.
 * :return: A promise of the desk's answer. Closing without deciding answers
 *   {ok: false, code: "visitor_closed"}.
 */
export function showPanel({ desk, kind, request, box, from = "" }) {
  const undo = kind === "undo";
  const check = undo ? desk.checkUndo(request) : desk.checkMove(request);
  if (!check.ok) {
    box.replaceChildren(h("h1", {}, "We can't do that"), h("p", {}, check.reason));
    return Promise.resolve(check);
  }
  const { booking, feeCents } = check;
  const to = undo ? check.receipt.from : request.toDate;
  return new Promise(resolve => {
    let settled = false;
    const finish = (answer, title, text) => {
      if (settled) return;
      settled = true;
      box.replaceChildren(h("h1", { tabIndex: -1 }, title), h("p", {}, text), from ? h("p", { class: "fine" }, "This window closes by itself.") : null);
      box.querySelector("h1").focus();
      resolve(answer);
    };
    const confirm = () => {
      const answer = undo ? desk.undo(request) : desk.move(request);
      if (!answer.ok) finish(answer, "We can't do that", answer.reason);
      else if (undo) finish(answer, `Back on ${longDate(answer.backTo)}`, answer.feeCents ? `Going back costs ${money(answer.feeCents)}. The fee for moving is dropped.` : "Going back is free, and the fee for moving is dropped.");
      else finish(answer, `See you on ${longDate(answer.receipt.to)}`, `Your receipt is ${answer.receipt.code}.`);
    };
    const close = () => finish({ ok: false, code: "visitor_closed", reason: "You closed the window, so nothing changed." }, "Nothing changed", "The booking is as it was.");
    const sayNo = () => finish({ ok: false, code: "day_taken", reason: `Someone booked ${longDate(to)} a minute ago.` }, "Sorry, just taken", `Someone booked ${longDate(to)} a minute ago. Your booking stays on ${longDate(booking.date)}.`);
    box.replaceChildren(...[
      h("p", { class: "fine" }, from ? `${from} asked us to do this for you.` : "On this site."),
      h("h1", { tabIndex: -1, id: "panel-title" }, undo ? "Go back to the old day?" : "Move this booking?"),
      h("dl", {},
        h("dt", {}, "Booking"), h("dd", {}, `${booking.ref}: ${booking.what}`),
        h("dt", {}, "Now on"), h("dd", {}, longDate(booking.date)),
        h("dt", {}, undo ? "Back to" : "Move to"), h("dd", { class: "strong" }, longDate(to)),
        h("dt", {}, "Fee"), h("dd", { class: "strong" }, feeCents ? money(feeCents) : "Free")),
      undo ? h("p", {}, "The fee for moving is dropped when you go back.") : h("p", {}, desk.undoTerms().text),
      h("div", { class: "row" },
        h("button", { class: "primary", onclick: confirm }, undo ? "Go back" : check.already ? "Show my receipt" : `Move to ${longDate(to)}`),
        h("button", { onclick: close }, "Leave it")),
      desk.config.example && !undo && !check.already ? h("p", { class: "rehearse" }, "Rehearsal, because this vendor is made up: ", h("button", { class: "link", onclick: sayNo }, "say no, as if the day was just taken")) : null,
    ].filter(Boolean));
    box.querySelector("h1").focus();
    // Closing the window is an answer too, so the planner never has to guess.
    window.addEventListener("pagehide", close, { once: true });
  });
}
