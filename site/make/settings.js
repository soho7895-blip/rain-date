// Turns what a business owner typed into a settings file, the same kind as vendors/*.json.
// The sentences about fees and closed days are written here from the numbers, so the two
// never disagree.
import { isDate, money, weekdayName, addDays } from "../js/dates.js";

const refuse = (field, reason) => ({ ok: false, field, reason });
/** One line of text. Quotes and braces would end a string in the agent's own file. */
const line = (text, max) => String(text ?? "").replace(/\s+/g, " ").replace(/["\\{}$]/g, char => (char === '"' ? "'" : "")).trim().slice(0, max);
const dayWord = days => (days === 1 ? "1 day" : `${days} days`);
const list = words => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]);
// 2027-01-03 is a Sunday.
const plural = weekday => `${weekdayName(addDays("2027-01-03", weekday))}s`;

/** How well white text shows on a colour, from 1 to 21. 4.5 is enough to read. */
export function contrastWithWhite(color) {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

const networkName = name => {
  const plain = name.normalize("NFKD").toLowerCase().replace(/['’]/g, "").replace(/^the /, "").replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 40);
  return plain || "my_desk";
};

/** Rules for moving or cancelling: free with enough notice, then a fee. */
function tiers(act, { fee, freeDays }) {
  const cents = Math.round(fee * 100);
  if (!cents) return [{ noticeDays: 0, cents: 0, text: `${act} is free.` }];
  if (!freeDays) return [{ noticeDays: 0, cents, text: `${act} costs ${money(cents)}.` }];
  return [
    { noticeDays: freeDays, cents: 0, text: `${act} is free up to ${dayWord(freeDays)} before.` },
    { noticeDays: 0, cents, text: `${act} costs ${money(cents)} with less than ${dayWord(freeDays)} to go.` },
  ];
}

/**
 * :param form: name, trade, about, phone, email, color, facts (lines), bookings
 *   [{ref, what, date, price}], minNoticeDays, closedWeekdays, taken [{day, why}],
 *   move and cancel {fee, freeDays}, undo {kind: "free", "fee" or "never", fee, hours},
 *   maxGustMph (0 for none).
 * :return: {ok: true, config}, or {ok: false, field, reason}.
 */
export function settingsFrom(form) {
  const name = line(form.name, 60);
  const trade = line(form.trade, 60);
  const about = line(form.about, 200);
  if (!name) return refuse("name", "Give your business name.");
  if (!trade) return refuse("trade", "Say what you do, such as \"Marquee hire\".");
  if (!about) return refuse("about", "Write one sentence about your business.");
  const phone = line(form.phone, 40);
  const email = line(form.email, 80);
  if (!phone && !email) return refuse("phone", "Give a phone number or an email, so customers can reach you.");
  if (!/^#[0-9a-f]{6}$/i.test(form.color)) return refuse("color", "Pick a colour.");
  if (contrastWithWhite(form.color) < 4.5) return refuse("color", "White text is hard to read on that colour. Pick a darker one.");
  for (const [field, value] of [["moveFee", form.move.fee], ["moveFree", form.move.freeDays], ["cancelFee", form.cancel.fee], ["cancelFree", form.cancel.freeDays], ["undoFee", form.undo.fee], ["undoHours", form.undo.hours], ["minNotice", form.minNoticeDays], ["maxGust", form.maxGustMph]]) {
    if (!Number.isFinite(value) || value < 0 || value > 100000) return refuse(field, "Use a number, 0 or more.");
  }

  const bookings = form.bookings.filter(booking => booking.ref || booking.what || booking.date).map(booking => ({
    ref: line(booking.ref, 40).toUpperCase(), what: line(booking.what, 80), date: booking.date, priceCents: Math.round((booking.price || 0) * 100), paidCents: 0,
  }));
  if (!bookings.length) return refuse("bookings", "Add one booking, so there is something to move. A made-up one is fine for now.");
  if (bookings.some(booking => !booking.ref || !booking.what || !isDate(booking.date))) return refuse("bookings", "Every booking needs a number, what it is for and a day.");
  if (new Set(bookings.map(booking => booking.ref)).size < bookings.length) return refuse("bookings", "Two bookings have the same number.");
  const taken = form.taken.filter(entry => entry.day).map(entry => ({ day: entry.day, why: line(entry.why, 60) || "Fully booked" }));
  if (taken.some(entry => !isDate(entry.day))) return refuse("taken", "Pick a day for every line.");
  const closed = [...new Set(form.closedWeekdays)].sort();
  if (closed.length > 6) return refuse("closed", "Leave at least one day open.");

  const network = networkName(name);
  const undoCents = form.undo.kind === "never" ? null : form.undo.kind === "free" ? 0 : Math.round(form.undo.fee * 100);
  const within = form.undo.hours ? ` within ${form.undo.hours === 1 ? "1 hour" : `${form.undo.hours} hours`}` : "";
  const gust = Math.round(form.maxGustMph);
  return {
    ok: true,
    config: {
      id: network.replaceAll("_", "-"),
      network, name, trade, about, phone, email,
      color: form.color.toLowerCase(),
      codePrefix: name.replace(/^The /, "").split(" ").map(word => word[0]).join("").normalize("NFKD").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3) || "RD",
      facts: form.facts.map(fact => line(fact, 200)).filter(Boolean),
      bookings,
      calendar: {
        minNoticeDays: Math.round(form.minNoticeDays),
        minNoticeText: `We need ${dayWord(Math.round(form.minNoticeDays))}' notice`.replace("1 day'", "1 day's"),
        closedWeekdays: closed,
        closedText: closed.length ? `Closed on ${list(closed.map(plural))}` : "",
        taken,
      },
      fees: {
        move: tiers("Moving", form.move),
        cancel: tiers("Cancelling", form.cancel),
        undo: {
          cents: undoCents,
          minutes: undoCents === null ? 0 : Math.round(form.undo.hours * 60),
          text: undoCents === null ? "Once a booking has moved, we can't move it back." : undoCents ? `Going back costs ${money(undoCents)}${within}.` : `Going back is free${within}.`,
        },
      },
      ...(gust ? { limits: { maxGustMph: gust, text: `We can't work in gusts over ${gust} mph.` } } : {}),
    },
  };
}
