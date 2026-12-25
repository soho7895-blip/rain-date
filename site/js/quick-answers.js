// Three questions this page can answer without an AI key. The sums come from planner.js, the
// same ones the assistant reads, so both give the same answer.
import { longDate, money } from "./dates.js";
import { h } from "./dom.js";
import { cancelCost, compareDays, planFor } from "./planner.js";
import { worstCase } from "./all-or-none/order.js";

const list = words => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] || "");
const nameOf = (event, id) => event.bookings.find(booking => booking.id === id).name;
const rainOn = day => (day.weather ? `a ${day.weather.chance}% chance of rain` : "no forecast that far ahead yet");

/** Why the page cannot answer yet, or "" when it can. */
function notYet({ event }) {
  if (!event.bookings.length) return "Add your vendors first.";
  const silent = event.bookings.filter(booking => !booking.answer);
  return silent.length ? `${list(silent.map(booking => booking.name))} ${silent.length === 1 ? "has" : "have"} not answered yet. Ask them at the top of the page first.` : "";
}

export function bestDayAnswer({ event, forecast }) {
  const wait = notYet({ event });
  if (wait) return wait;
  const { days, best } = compareDays(event, forecast);
  const off = `Calling the event off would cost ${money(cancelCost(event))}.`;
  if (!best) return `No day on the board works for everyone who is needed. Try another weekday, or mark a vendor as nice to have. ${off}`;
  const day = days.find(entry => entry.date === best);
  const who = day.without.length ? `It works without ${list(day.without.map(id => nameOf(event, id)))}` : "Everyone can do it";
  return `${longDate(best)}. ${who}, for ${money(day.costCents)}, with ${rainOn(day)}. ${off}`;
}

/** :param id: The vendor to leave out. */
export function withoutAnswer({ event, forecast }, id) {
  const name = nameOf(event, id);
  const rest = { ...event, bookings: event.bookings.filter(booking => booking.id !== id) };
  if (!rest.bookings.length) return `${name} is the only vendor.`;
  const wait = notYet({ event: rest });
  if (wait) return wait;
  const works = state => compareDays(state, forecast).days.filter(day => !day.isNow && (day.verdict === "all" || day.verdict === "without"));
  const open = works(rest);
  if (!open.length) return `Without ${name}, still no day works.`;
  const before = event.bookings.every(booking => booking.answer) ? works(event).map(day => day.date) : null;
  const gained = before && open.filter(day => !before.includes(day.date));
  const sayDay = day => `${longDate(day.date)} for ${money(day.costCents)}`;
  const news = gained && (gained.length ? ` New: ${list(gained.map(day => longDate(day.date)))}.` : " That opens no new day.");
  return `Without ${name}, you could move to ${open.length > 1 ? `${open.slice(0, -1).map(sayDay).join(", ")} or ${sayDay(open.at(-1))}` : sayDay(open[0])}.${news ?? ""}`;
}

export function orderAnswer({ event, forecast, chosen }) {
  const wait = notYet({ event });
  if (wait) return wait;
  const date = chosen || compareDays(event, forecast).best;
  const plan = date && planFor(event, date, forecast);
  if (!plan) return "There is no day to move to yet, so there is no order.";
  const order = plan.order.map(id => nameOf(event, id));
  if (order.length < 2) return `Only ${order[0]} has to move.`;
  const fees = plan.order.map(id => ({ id, undoFeeCents: event.bookings.find(booking => booking.id === id).answer.undo?.feeCents ?? null }));
  const wrongWay = worstCase([...fees].reverse());
  const stuck = plan.worst.stuck.length ? ` ${list(plan.worst.stuck.map(id => nameOf(event, id)))} did not say if they can go back, so ring them first.` : "";
  const compare = wrongWay.cents > plan.worst.cents ? ` The other way round it could cost ${money(wrongWay.cents)}.` : "";
  return `For ${longDate(date)}: ${order.join(", then ")}. Whoever charges most to go back is asked last. If the last one says no, going back costs ${money(plan.worst.cents)} at worst.${compare}${stuck}`;
}

/** Draws the questions, and answers again whenever the board changes. */
export class QuickAnswers {
  constructor(store, box) {
    this.store = store;
    this.box = box;
    this.asked = null;
    this.out = h("p", { class: "quick-answer", role: "status" });
    this.pick = h("select", { "aria-label": "Vendor who can't come", onchange: () => { if (this.asked === "without") this.answer("without"); } });
    box.append(
      h("h3", {}, "Quick answers, no AI needed"),
      h("button", { type: "button", onclick: () => this.answer("best") }, "Which day should we move to?"),
      h("button", { type: "button", onclick: () => this.answer("order") }, "Who do we ask first?"),
      h("div", { class: "quick-without" }, h("button", { type: "button", onclick: () => this.answer("without") }, "What if they can't come:"), this.pick),
      this.out,
    );
    this.refresh();
    store.addEventListener("change", () => this.refresh());
  }

  answer(question) {
    this.asked = question;
    const { state } = this.store;
    const vendor = state.event.bookings.some(booking => booking.id === this.pick.value) ? this.pick.value : null;
    const text = question === "best" ? bestDayAnswer(state)
      : question === "order" ? orderAnswer(state)
        : vendor ? withoutAnswer(state, vendor) : "Add your vendors first.";
    // Unchanged text is left alone, so a screen reader does not say it twice.
    if (this.out.textContent !== text) this.out.textContent = text;
  }

  refresh() {
    const { bookings } = this.store.state.event;
    const shown = [...this.pick.options].map(option => `${option.value} ${option.textContent}`).join();
    if (shown !== bookings.map(booking => `${booking.id} ${booking.name}`).join()) {
      const keep = this.pick.value;
      this.pick.replaceChildren(...bookings.map(booking => h("option", { value: booking.id }, booking.name)));
      if (bookings.some(booking => booking.id === keep)) this.pick.value = keep;
    }
    if (this.asked) this.answer(this.asked);
  }
}
