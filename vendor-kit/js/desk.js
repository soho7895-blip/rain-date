// One vendor's booking rules. The page, the assistant and the bridge all use this class,
// so a visitor gets the same answer wherever they ask.
import { addDays, daysBetween, demoEventDate, isDate, localDate, longDate, money, weekday, weekdayName } from "./dates.js";

const MAX_DAYS = 31;

/** Keeps receipts in this site's own browser storage. A real desk would use its server. */
export class ReceiptStore {
  constructor(key, storage) {
    this.key = key;
    this.storage = storage;
    this.memory = {};
  }

  all() {
    try {
      return JSON.parse(this.storage?.getItem(this.key) || "null") || this.memory;
    } catch {
      return this.memory;
    }
  }

  save(id, receipt) {
    this.memory = { ...this.all(), [id]: receipt };
    try { this.storage?.setItem(this.key, JSON.stringify(this.memory)); } catch { /* private window: memory only */ }
  }
}

export class Desk {
  /**
   * :param config: The vendor's file from vendors/, unchanged.
   * :param store: Where receipts are kept.
   * :param clock: Returns the current Date. Tests pass a fixed one.
   */
  constructor(config, store = new ReceiptStore(config.id, null), clock = () => new Date()) {
    this.config = config;
    this.store = store;
    this.clock = clock;
  }

  today() {
    return localDate(this.clock());
  }

  /** The booking for a number, with the day it is on now within one move. */
  booking(ref, moveId) {
    const wanted = String(ref || "").trim().toUpperCase();
    const found = this.config.bookings.find(booking => booking.ref === wanted);
    if (!found) return null;
    const original = found.date === "demo" ? demoEventDate(this.today()) : found.date;
    const receipt = this.receipt(moveId, wanted);
    const moved = receipt && !receipt.undoneAt;
    return { ref: wanted, what: found.what, original, date: moved ? receipt.to : original, priceCents: found.priceCents, paidCents: found.paidCents };
  }

  receipt(moveId, ref) {
    return moveId ? this.store.all()[`${moveId}/${ref}`] || null : null;
  }

  /** The first rule whose notice still holds. Rules run from most notice to least. */
  tier(rules, date) {
    const notice = daysBetween(this.today(), date);
    return rules.find(rule => notice >= rule.noticeDays) || rules.at(-1);
  }

  /** Why a day cannot be had, or "" when it can. */
  problemWith(date, booking) {
    const { calendar } = this.config;
    if (date === booking.date) return "";
    if (date < this.today()) return "In the past";
    if (daysBetween(this.today(), date) < calendar.minNoticeDays) return calendar.minNoticeText;
    if (calendar.closedWeekdays.includes(weekday(date))) return calendar.closedText;
    const taken = calendar.taken.find(entry => (typeof entry.day === "number" ? addDays(booking.original, entry.day) : entry.day) === date);
    return taken ? taken.why : "";
  }

  /** What going back costs, and until when. */
  undoTerms() {
    const { undo } = this.config.fees;
    return { feeCents: undo.cents, minutes: undo.minutes, text: undo.text };
  }

  /** The next weekend days this booking is not on, for someone who names no day. */
  weekendDays(booking, count = 8) {
    const days = [];
    for (let date = addDays(this.today(), 1); days.length < count; date = addDays(date, 1)) {
      if ([0, 6].includes(weekday(date)) && date !== booking.date) days.push(date);
    }
    return days;
  }

  /** Answer quote_move: which days are free, and what each would cost. Changes nothing. */
  quote({ bookingRef, days: asked }) {
    const booking = this.booking(bookingRef);
    if (!booking) return this.unknownBooking();
    const days = asked ?? this.weekendDays(booking);
    const bad = days.find(day => !isDate(day));
    if (bad !== undefined || !days.length || days.length > MAX_DAYS) return { ok: false, code: "bad_request", reason: `Give 1 to ${MAX_DAYS} days as YYYY-MM-DD.` };
    const move = this.tier(this.config.fees.move, booking.date);
    const cancel = this.tier(this.config.fees.cancel, booking.date);
    return {
      ok: true,
      vendor: this.config.name,
      phone: this.config.phone,
      booking: { ref: booking.ref, what: booking.what, date: booking.date, day: longDate(booking.date), price: money(booking.priceCents) },
      days: days.map(date => {
        const problem = this.problemWith(date, booking);
        const day = longDate(date);
        return problem ? { date, day, free: false, reason: problem } : { date, day, free: true, feeCents: date === booking.date ? 0 : move.cents };
      }),
      moveTerms: move.text,
      undo: this.undoTerms(),
      cancel: { feeCents: cancel.cents, text: cancel.text },
      limits: this.config.limits || {},
    };
  }

  unknownBooking() {
    return { ok: false, code: "unknown_booking", reason: `${this.config.name} has no booking with that number.` };
  }

  /** Every check a move must pass. Changes nothing, so a form can call it first. */
  checkMove({ bookingRef, toDate, expectedFeeCents, moveId }) {
    const booking = this.booking(bookingRef, moveId);
    if (!booking) return this.unknownBooking();
    if (!isDate(toDate)) return { ok: false, code: "bad_request", reason: "Give the new day as YYYY-MM-DD." };
    const earlier = this.receipt(moveId, booking.ref);
    if (earlier && !earlier.undoneAt && earlier.to === toDate) return { ok: true, already: earlier, booking, feeCents: earlier.feeCents };
    if (toDate === booking.date) return { ok: false, code: "same_day", reason: `The booking is already on ${longDate(toDate)}.` };
    const problem = this.problemWith(toDate, booking);
    if (problem) return { ok: false, code: "day_taken", reason: `${longDate(toDate)}: ${problem}.` };
    const feeCents = this.tier(this.config.fees.move, booking.date).cents;
    if (expectedFeeCents !== undefined && expectedFeeCents !== feeCents) {
      return { ok: false, code: "fee_changed", reason: `The fee is now ${money(feeCents)}, not ${money(expectedFeeCents)}.` };
    }
    return { ok: true, booking, feeCents };
  }

  /** Move the booking. The same moveId never moves it twice. */
  move(request) {
    const check = this.checkMove(request);
    if (!check.ok) return check;
    if (check.already) return { ok: true, receipt: check.already, already: true };
    const { booking, feeCents } = check;
    const undo = this.config.fees.undo;
    const receipt = {
      code: this.code(`${request.moveId}/${booking.ref}/${request.toDate}`),
      ref: booking.ref,
      from: booking.date,
      to: request.toDate,
      feeCents,
      undoFeeCents: undo.cents,
      undoUntil: undo.minutes ? new Date(this.clock().getTime() + undo.minutes * 60000).toISOString() : null,
    };
    this.store.save(`${request.moveId}/${booking.ref}`, receipt);
    return { ok: true, receipt };
  }

  /** Every check an undo must pass. Changes nothing. */
  checkUndo({ bookingRef, moveId }) {
    const booking = this.booking(bookingRef, moveId);
    if (!booking) return this.unknownBooking();
    const receipt = this.receipt(moveId, booking.ref);
    if (!receipt) return { ok: false, code: "not_moved", reason: "This booking was not moved, so there is nothing to take back." };
    if (receipt.undoneAt) return { ok: true, already: receipt, booking, receipt, feeCents: receipt.undoFeeCents };
    if (receipt.undoFeeCents === null) return { ok: false, code: "no_undo", reason: this.config.fees.undo.text };
    if (receipt.undoUntil && this.clock().toISOString() > receipt.undoUntil) {
      return { ok: false, code: "undo_expired", reason: "The time to take this back has passed. Please call us." };
    }
    return { ok: true, booking, receipt, feeCents: receipt.undoFeeCents };
  }

  undo(request) {
    const check = this.checkUndo(request);
    if (!check.ok) return check;
    const { receipt } = check;
    if (!check.already) this.store.save(`${request.moveId}/${receipt.ref}`, { ...receipt, undoneAt: this.clock().toISOString() });
    return { ok: true, backTo: receipt.from, feeCents: receipt.undoFeeCents };
  }

  /** A short code that is the same for the same change. */
  code(text) {
    let hash = 2166136261;
    for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    return `${this.config.codePrefix}-${hash.toString(36).toUpperCase().padStart(7, "0").slice(-5)}`;
  }

  /** What the vendor tells anyone who asks. */
  facts() {
    const { name, trade, about, phone, email, facts, fees, calendar } = this.config;
    return {
      name, trade, about, phone, email, facts,
      today: `${this.today()} (${weekdayName(this.today())})`,
      closed: calendar.closedText || "Open every day",
      moving: fees.move.map(rule => rule.text),
      takingBack: fees.undo.text,
      cancelling: fees.cancel.map(rule => rule.text),
      weather: this.config.limits?.text || "No weather limit",
    };
  }
}
