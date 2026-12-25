// The event, its bookings, the vendors' answers and the move in progress. The page's
// buttons and the assistant's tools call the same methods here, so both follow one set of
// rules. Methods refuse with {ok: false, reason} before changing anything.
import { addDays, demoEventDate, isDate, localDate, longDate, money, shortDate, weekdayName } from "./dates.js";
import { exampleForecast } from "./forecast.js";
import { withoutAnswer } from "./quick-answers.js";
import { cancelCost, candidateDays, compareDays, planFor } from "./planner.js";
import { drop, nextStep, recordMove, recordUndo, retry, runStatus, startRun, toTakeBack } from "./all-or-none/run.js";

const KEY = "rain-date/v1";
const refuse = reason => ({ ok: false, reason });
const clean = (text, max) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** The example event: a street party with five vendors, each with its own site. */
export function exampleEvent(today, desks) {
  return {
    example: true,
    name: "Tannery Row street party",
    date: demoEventDate(today),
    place: null,
    weekdays: [5, 6, 0],
    extraDays: [],
    rainLimit: 40,
    bookings: desks.map(desk => ({
      id: desk.id, kind: "desk", name: desk.name, what: desk.what, ref: desk.ref, url: desk.url,
      must: desk.must, answer: null,
    })),
  };
}

export class EventStore extends EventTarget {
  /**
   * :param desks: The demo vendors, from desks.js.
   * :param storage: localStorage or a stand-in.
   * :param clock: Returns the current Date.
   */
  constructor({ desks, storage = null, clock = () => new Date() }) {
    super();
    this.desks = desks;
    this.storage = storage;
    this.clock = clock;
    this.state = this.load() || this.fresh();
  }

  today() {
    return localDate(this.clock());
  }

  fresh() {
    const today = this.today();
    return { event: exampleEvent(today, this.desks), forecast: exampleForecast(today), chosen: null, run: null, notice: "", asking: false };
  }

  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(KEY) || "null");
      // A past event, or an example from another week, starts again.
      if (!saved || saved.event.date < this.today()) return null;
      if (saved.event.example && saved.event.date !== demoEventDate(this.today())) return null;
      return { ...saved, asking: false };
    } catch {
      return null;
    }
  }

  /** Save and tell the page. */
  set(change) {
    this.state = { ...this.state, ...change };
    try { this.storage?.setItem(KEY, JSON.stringify(this.state)); } catch { /* private window: this tab only */ }
    this.dispatchEvent(new Event("change"));
  }

  /** Change the event. A plan made for the old settings goes, unless vendors have moved. */
  setEvent(change) {
    const keep = this.busy() ? {} : { chosen: null, run: null };
    this.set({ event: { ...this.state.event, ...change }, ...keep });
  }

  reset() {
    this.set(this.fresh());
    return { ok: true };
  }

  // ---- Reading ----

  booking(id) {
    return this.state.event.bookings.find(booking => booking.id === id) || null;
  }

  /** A vendor by id, or by a name that fits only one: agents mix the two up. */
  vendor(idOrName) {
    const exact = this.booking(idOrName);
    if (exact) return exact;
    const wanted = clean(idOrName, 80).toLowerCase();
    const fits = wanted ? this.state.event.bookings.filter(booking => booking.name.toLowerCase().includes(wanted)) : [];
    return fits.length === 1 ? fits[0] : null;
  }

  noVendor(bookings = this.state.event.bookings) {
    return refuse(`There is no such vendor on this event. Use one of these ids: ${bookings.map(booking => `${booking.id} (${booking.name})`).join(", ") || "none yet"}.`);
  }

  comparison() {
    return compareDays(this.state.event, this.state.forecast);
  }

  plan() {
    const { event, chosen, forecast } = this.state;
    return chosen ? planFor(event, chosen, forecast) : null;
  }

  /** True once a vendor has moved and nobody has settled the rest: settings stay put. */
  busy() {
    const { run } = this.state;
    if (!run) return false;
    return Object.values(run.steps).some(step => step.status !== "todo" && step.status !== "refused");
  }

  /** Bookings whose vendors still have to answer, by how they are asked. */
  unanswered(kind) {
    return this.state.event.bookings.filter(booking => booking.kind === kind && !booking.answer);
  }

  /** Everything the assistant needs, in words and numbers it can repeat as they are. */
  summary() {
    const { event, forecast, chosen, run, notice } = this.state;
    const { days, best } = this.comparison();
    const plan = this.plan();
    const names = ids => ids.map(id => this.booking(id).name);
    return {
      today: `${this.today()} (${weekdayName(this.today())})`,
      event: { name: event.name, date: event.date, day: longDate(event.date), example: event.example, rainLimitPercent: event.rainLimit },
      forecastSource: forecast.source === "example" ? "a made-up example forecast" : `Open-Meteo, live, for ${forecast.place}`,
      bookings: event.bookings.map(booking => ({
        id: booking.id,
        name: booking.name,
        what: booking.what,
        needed: booking.must,
        link: booking.url ? booking.url.slice(0, booking.url.lastIndexOf("/") + 1) : undefined,
        askedBy: booking.kind === "desk" ? "its own site" : "phone or message",
        answered: Boolean(booking.answer),
        moveTerms: booking.answer?.moveTerms,
        goingBack: booking.answer?.undo?.text,
        cancelling: booking.answer?.cancel?.text,
        ifTheyCannotCome: withoutAnswer(this.state, booking.id),
      })),
      days: days.map(day => ({
        date: day.date,
        day: longDate(day.date),
        originalDay: day.isNow || undefined,
        rain: day.weather ? `${day.weather.chance}% chance, ${day.weather.mm} mm, gusts ${day.weather.gustMph} mph` : "no forecast this far ahead",
        verdict: { all: "everyone can", without: "works without some", waiting: "waiting for answers", no: "does not work" }[day.verdict],
        cost: day.verdict === "all" || day.verdict === "without" ? money(day.costCents) : undefined,
        cannot: day.blockers.map(blocker => `${blocker.name}: ${blocker.reason}`),
        without: names(day.without),
        tooWet: day.sky === "wet" || day.sky === "chancy" || undefined,
      })),
      bestDay: best && { date: best, day: longDate(best) },
      chosenDay: chosen,
      plan: plan && { day: longDate(plan.date), order: names(plan.order), fees: money(plan.costCents), worstCaseToGoBack: money(plan.worst.cents) },
      callingItOff: event.bookings.every(booking => booking.answer) ? money(cancelCost(event)) : "unknown until every vendor has answered",
      move: run && {
        status: { running: "in progress", unknown: "one answer is missing", stopped: "stopped: a vendor said no", done: "everyone has moved", undone: "everyone is back on the old day" }[runStatus(run)],
        steps: run.order.map(id => ({ name: this.booking(id).name, status: run.steps[id].status, reason: run.steps[id].reason })),
      },
      notice,
    };
  }

  /** True when a move has come to an end: everyone moved, or everyone went back. */
  settled() {
    return ["done", "undone"].includes(this.status());
  }

  /** What someone reading a vendor's reply has to choose from, and nothing more. */
  replyForm() {
    const { event } = this.state;
    return {
      vendors: event.bookings.filter(booking => booking.kind === "phone").map(({ id, name }) => ({ id, name })),
      days: candidateDays(event).slice(1).map(date => ({ date, day: longDate(date) })),
    };
  }

  // ---- Settings ----

  locked() {
    return this.busy() ? refuse("A move is under way. Finish it or take it back first.") : null;
  }

  /** Mark a vendor as needed, or as nice to have. */
  setNeeded(idOrName, must) {
    const id = this.vendor(idOrName)?.id;
    if (!id) return this.noVendor();
    const locked = this.locked();
    if (locked) return locked;
    this.setEvent({ bookings: this.state.event.bookings.map(booking => (booking.id === id ? { ...booking, must } : booking)) });
    return { ok: true, needed: must };
  }

  /** Change which weekdays suit, the rain limit, or add a single day. */
  setLimits({ weekdays, rainLimit, addDay }) {
    const locked = this.locked();
    if (locked) return locked;
    const { event } = this.state;
    const change = {};
    if (weekdays) {
      if (!weekdays.length || weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) return refuse("Pick at least one weekday, 0 for Sunday to 6 for Saturday.");
      change.weekdays = [...new Set(weekdays)];
    }
    if (rainLimit !== undefined) {
      if (rainLimit < 0 || rainLimit > 100) return refuse("The rain limit is a percentage from 0 to 100.");
      change.rainLimit = rainLimit;
    }
    if (addDay) {
      if (!isDate(addDay) || addDay <= this.today()) return refuse("Pick a day after today.");
      if (addDay > addDays(this.today(), 60)) return refuse("Pick a day in the next 60 days.");
      change.extraDays = [...new Set([...event.extraDays, addDay])].slice(-6);
    }
    this.setEvent(change);
    // New days need new answers from the vendors' sites. Phoned answers only gain a gap.
    this.markGaps();
    return { ok: true, days: candidateDays(this.state.event), needToAskAgain: this.unanswered("desk").map(booking => booking.name) };
  }

  /** Forget a desk's answer when it no longer covers every day on the board. */
  markGaps() {
    const days = candidateDays(this.state.event);
    this.setEvent({
      bookings: this.state.event.bookings.map(booking => {
        if (booking.kind !== "desk" || !booking.answer?.ok) return booking;
        const covered = days.every(day => booking.answer.days.some(entry => entry.date === day));
        return covered ? booking : { ...booking, answer: null };
      }),
    });
  }

  /** Replace the example with the visitor's own event. */
  startOwnEvent({ name, date }) {
    const locked = this.settled() ? null : this.locked();
    if (locked) return locked;
    if (!clean(name, 80)) return refuse("Give the event a name.");
    if (!isDate(date) || date <= this.today()) return refuse("Pick a day after today.");
    this.set({
      event: { ...this.state.event, example: false, name: clean(name, 80), date, place: null, extraDays: [], bookings: [] },
      forecast: { source: "none", place: "", days: {} },
      chosen: null, run: null, notice: "",
    });
    return { ok: true };
  }

  setForecast(forecast, place = null) {
    this.setEvent({ place });
    this.set({ forecast });
  }

  /** Add a vendor: one with its own site (url), or one you ring or message. */
  addVendor({ name, what, ref, url }) {
    const locked = this.locked();
    if (locked) return locked;
    const { event } = this.state;
    if (event.bookings.length >= 10) return refuse("This page plans up to 10 vendors.");
    if (!clean(name, 60)) return refuse("Give the vendor a name.");
    if (url && !clean(ref, 40)) return refuse("Give the booking number, so the vendor's site can find it.");
    const id = `v${Date.now().toString(36)}${event.bookings.length}`;
    this.setEvent({
      bookings: [...event.bookings, {
        id, kind: url ? "desk" : "phone", name: clean(name, 60), what: clean(what, 80), ref: clean(ref, 40), url: url || "", must: true, answer: null,
      }],
    });
    return { ok: true, id };
  }

  removeVendor(id) {
    const locked = this.locked();
    if (locked) return locked;
    if (!this.booking(id)) return refuse("There is no such vendor on this event.");
    this.setEvent({ bookings: this.state.event.bookings.filter(booking => booking.id !== id) });
    return { ok: true };
  }

  // ---- Answers ----

  recordAnswer(id, answer) {
    this.setEvent({ bookings: this.state.event.bookings.map(booking => (booking.id === id ? { ...booking, answer } : booking)) });
  }

  /**
   * Write down what a vendor said on the phone or in a message.
   *
   * :param freeDays: The compared days they can do. Every other compared day is a no.
   * :param undoFeeCents: What going back would cost, or null when they did not say.
   */
  recordReply({ vendorId, freeDays, moveFeeCents = 0, undoFeeCents = null, cancelFeeCents = 0 }) {
    const booking = this.vendor(vendorId);
    if (!booking) return this.noVendor(this.state.event.bookings.filter(({ kind }) => kind === "phone"));
    if (booking.kind !== "phone") return refuse(`${booking.name} answers on its own site. Ask it there.`);
    const locked = this.locked();
    if (locked) return locked;
    const days = candidateDays(this.state.event);
    const stray = freeDays.find(day => !days.includes(day));
    if (stray) return refuse(`${isDate(stray) ? longDate(stray) : stray} is not one of the days being compared. They are ${days.slice(1).map(day => `${day} (${longDate(day)})`).join(", ")}.`);
    if ([moveFeeCents, undoFeeCents ?? 0, cancelFeeCents].some(cents => !Number.isInteger(cents) || cents < 0)) return refuse("Fees are whole cents, 0 or more.");
    this.recordAnswer(booking.id, {
      ok: true,
      days: days.map(date => (freeDays.includes(date) || date === this.state.event.date
        ? { date, free: true, feeCents: date === this.state.event.date ? 0 : moveFeeCents }
        : { date, free: false, reason: "Not offered" })),
      moveTerms: moveFeeCents ? `They charge ${money(moveFeeCents)} to move.` : "They move for free.",
      undo: { feeCents: undoFeeCents, minutes: 0, text: undoFeeCents === null ? "They did not say if they could go back." : `Going back costs ${money(undoFeeCents)}.` },
      cancel: { feeCents: cancelFeeCents, text: cancelFeeCents ? `Cancelling costs ${money(cancelFeeCents)}.` : "No fee for cancelling." },
      limits: {},
    });
    const { moveTerms, undo } = this.booking(booking.id).answer;
    return { ok: true, vendor: booking.name, freeDays: freeDays.map(longDate), moving: moveTerms, goingBack: undo.text };
  }

  /** The message to send a vendor who has no site to ask. */
  messageFor(id) {
    const booking = this.booking(id);
    const { event } = this.state;
    const days = candidateDays(event).filter(day => day !== event.date).map(shortDate);
    const list = days.length > 1 ? `${days.slice(0, -1).join(", ")} or ${days.at(-1)}` : days[0] || "another day";
    return `Hi, it's about ${event.name} on ${longDate(event.date)}. Rain looks likely, so we may move it. Could you do ${list} instead? What would moving cost, and what would it cost to go back to the old day if someone else can't make it? Nothing is decided yet.${booking.ref ? ` Our booking is ${booking.ref}.` : ""}`;
  }

  // ---- Moving ----

  chooseDay(date) {
    const locked = this.locked();
    if (locked) return locked;
    const plan = planFor(this.state.event, date, this.state.forecast);
    if (!plan) {
      const day = this.comparison().days.find(entry => entry.date === date);
      if (!day) return refuse("That day is not on the board.");
      if (day.isNow) return refuse("That is the day the event is on now.");
      const why = day.blockers.map(blocker => `${blocker.name}: ${blocker.reason}`).join("; ") || (day.verdict === "waiting" ? "some vendors have not answered" : "too much rain");
      return refuse(`${longDate(date)} does not work: ${why}.`);
    }
    const id = `mv-${crypto.randomUUID().slice(0, 8)}`;
    this.set({ chosen: date, run: startRun({ id, toDate: date, order: plan.order }) });
    return { ok: true, day: longDate(date), fees: money(plan.costCents), order: plan.order.map(step => this.booking(step).name), next: "Nothing has moved. The visitor confirms each vendor with the buttons on the page." };
  }

  unchoose() {
    const locked = this.locked();
    if (locked) return locked;
    this.set({ chosen: null, run: null });
    return { ok: true };
  }

  /** True when a day fell through and no booking is left on it. */
  fellThrough() {
    const status = this.status();
    return status === "undone" || (status === "stopped" && !this.takeBackOrder().length);
  }

  /**
   * After everyone went back, plan again for the same event. Vendors' sites are asked anew,
   * because their calendars moved on. A vendor on the phone keeps the answer they gave, but
   * loses the day they refused.
   */
  planAgain() {
    const { run, chosen, event } = this.state;
    if (!this.fellThrough()) return refuse("Take everyone back to the old day first.");
    this.set({
      chosen: null, run: null, notice: "",
      event: {
        ...event,
        bookings: event.bookings.map(booking => {
          if (booking.kind === "desk") return { ...booking, answer: null };
          if (run.steps[booking.id]?.status !== "refused") return booking;
          const days = booking.answer.days.map(day => (day.date === chosen ? { date: day.date, free: false, reason: "Said no" } : day));
          return { ...booking, answer: { ...booking.answer, days } };
        }),
      },
    });
    return { ok: true };
  }

  next() {
    return this.state.run ? nextStep(this.state.run) : null;
  }

  status() {
    return this.state.run ? runStatus(this.state.run) : null;
  }

  takeBackOrder() {
    return this.state.run ? toTakeBack(this.state.run) : [];
  }

  moved(id, answer) {
    this.set({ run: recordMove(this.state.run, id, answer) });
  }

  tookBack(id, answer) {
    this.set({ run: recordUndo(this.state.run, id, answer) });
  }

  tryAgain(id) {
    this.set({ run: retry(this.state.run, id) });
  }

  goWithout(id) {
    this.set({ run: drop(this.state.run, id) });
  }

  /** What the move has cost so far, going back included. */
  spentCents() {
    if (!this.state.run) return 0;
    return Object.values(this.state.run.steps).reduce((sum, step) => {
      if (step.status === "moved") return sum + step.receipt.feeCents;
      if (step.status === "undone") return sum + (step.undoFeeCents ?? 0);
      return sum;
    }, 0);
  }

  setNotice(text) {
    this.set({ notice: String(text).slice(0, 1200) });
    return { ok: true };
  }

  /** The facts a notice about the move may state. */
  noticeFacts() {
    const { event, chosen, run } = this.state;
    if (!run || runStatus(run) !== "done") return refuse("Nothing to announce yet: not everyone has moved.");
    const missing = event.bookings.filter(booking => run.steps[booking.id]?.status !== "moved");
    const say = ({ name, what }) => (what ? `${name} (${what})` : name);
    return {
      ok: true,
      event: event.name,
      oldDay: longDate(event.date),
      newDay: longDate(chosen),
      stillComing: event.bookings.filter(booking => run.steps[booking.id]?.status === "moved").map(say),
      notComing: missing.map(say),
    };
  }

  /** A plain notice, for visitors with no AI key. */
  plainNotice() {
    const facts = this.noticeFacts();
    if (!facts.ok) return "";
    const missing = facts.notComing.length ? ` This time without: ${facts.notComing.join("; ")}.` : "";
    return `${facts.event}: new day!\n\nBecause of the rain forecast, we have moved from ${facts.oldDay} to ${facts.newDay}. Everything else stays the same.${missing}\n\nPlease tell your neighbours. See you on ${facts.newDay}.`;
  }
}
