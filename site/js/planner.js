// Compares days for an event whose vendors have all answered. Pure functions: no page, no
// network, no model. The assistant reads these results; it never works them out itself.
import { addDays, weekday } from "./dates.js";
import { safestOrder } from "./all-or-none/order.js";

/** Days ahead of the event that are worth asking about. */
export const SPAN_AFTER = 15;

/**
 * The days to compare: the event's own day, then every later day on a weekday that suits
 * the organiser, up to 15 days on, plus any single days they added.
 */
export function candidateDays(event) {
  const days = [];
  for (let step = 1; step <= SPAN_AFTER; step++) {
    const date = addDays(event.date, step);
    if (event.weekdays.includes(weekday(date))) days.push(date);
  }
  for (const date of event.extraDays) if (date !== event.date && !days.includes(date)) days.push(date);
  return [event.date, ...days.sort()];
}

/** dry, chancy, wet, or unknown when the forecast does not reach that far. */
export function sky(weather, limit) {
  if (!weather) return "unknown";
  if (weather.chance > limit) return weather.chance >= 60 || weather.mm >= 5 ? "wet" : "chancy";
  return "dry";
}

/** One vendor's answer for one day, with the vendor's own weather limit applied. */
export function cellFor(booking, date, weather) {
  const { answer } = booking;
  if (!answer) return { state: "waiting" };
  if (!answer.ok) return { state: "no", reason: answer.reason };
  const day = answer.days.find(entry => entry.date === date);
  if (!day) return { state: "waiting" };
  if (!day.free) return { state: "no", reason: day.reason };
  const gust = answer.limits?.maxGustMph;
  if (gust && weather && weather.gustMph > gust) return { state: "no", reason: `Gusts of ${weather.gustMph} mph, limit ${gust}` };
  return { state: "yes", feeCents: day.feeCents };
}

/**
 * Judge one day.
 *
 * :return: verdict "all" (everyone can), "without" (only nice-to-haves cannot),
 *   "no" (someone needed cannot, or it is too wet), or "waiting" (answers are missing),
 *   with the cells, the fees, who would be missing and the reasons.
 */
export function judgeDay(event, date, forecast) {
  const weather = forecast?.days[date] || null;
  const cells = {};
  const blockers = [];
  const without = [];
  let costCents = 0;
  let waiting = false;
  for (const booking of event.bookings) {
    const cell = cellFor(booking, date, weather);
    cells[booking.id] = cell;
    if (cell.state === "waiting") waiting = true;
    else if (cell.state === "yes") costCents += cell.feeCents;
    else if (booking.must) blockers.push({ id: booking.id, name: booking.name, reason: cell.reason });
    else {
      without.push(booking.id);
      costCents += booking.answer?.cancel?.feeCents ?? 0;
    }
  }
  const skyState = sky(weather, event.rainLimit);
  const tooWet = skyState === "wet" || skyState === "chancy";
  const verdict = blockers.length || tooWet ? "no" : waiting ? "waiting" : without.length ? "without" : "all";
  return { date, weather, sky: skyState, cells, verdict, blockers, without, costCents, isNow: date === event.date };
}

const RANK = { all: 0, without: 1, waiting: 2, no: 3 };
const SKY_RANK = { dry: 0, unknown: 1, chancy: 2, wet: 3 };

/** Judge every day and name the best one, if any day works. */
export function compareDays(event, forecast) {
  const days = candidateDays(event).map(date => judgeDay(event, date, forecast));
  const open = days
    .filter(day => !day.isNow && (day.verdict === "all" || day.verdict === "without"))
    .sort((a, b) => RANK[a.verdict] - RANK[b.verdict]
      || SKY_RANK[a.sky] - SKY_RANK[b.sky]
      || a.costCents - b.costCents
      || (a.weather?.chance ?? 100) - (b.weather?.chance ?? 100)
      || (a.date < b.date ? -1 : 1));
  return { days, best: open[0]?.date || null };
}

/** What calling the whole thing off would cost now, from the vendors' own terms. */
export function cancelCost(event) {
  return event.bookings.reduce((sum, booking) => sum + (booking.answer?.cancel?.feeCents ?? 0), 0);
}

/**
 * The plan for one day: who moves, in what order, and what a late "no" would cost.
 *
 * :return: null when the day does not work.
 */
export function planFor(event, date, forecast) {
  const day = judgeDay(event, date, forecast);
  if (day.verdict !== "all" && day.verdict !== "without") return null;
  const moving = event.bookings.filter(booking => !day.without.includes(booking.id));
  const steps = moving.map(booking => ({
    id: booking.id,
    undoFeeCents: booking.answer.undo?.feeCents ?? null,
    undoMinutes: booking.answer.undo?.minutes ?? 0,
  }));
  const { order, worst } = safestOrder(steps);
  return { date, day, order, worst, costCents: day.costCents, without: day.without };
}
