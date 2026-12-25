// Calendar dates as "YYYY-MM-DD" strings, with no time zones to trip over.

const DAY = 86400000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];

const toUtc = date => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

/** The visitor's local calendar date for a clock time. */
export const localDate = now => [
  now.getFullYear(),
  String(now.getMonth() + 1).padStart(2, "0"),
  String(now.getDate()).padStart(2, "0"),
].join("-");

export const addDays = (date, days) => new Date(toUtc(date) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY);
export const weekday = date => new Date(toUtc(date)).getUTCDay();
export const weekdayName = date => WEEKDAYS[weekday(date)];

export const isDate = text => typeof text === "string"
  && /^\d{4}-\d{2}-\d{2}$/.test(text)
  && new Date(toUtc(text)).toISOString().slice(0, 10) === text;

/**
 * A day in the past, read as the next one of that date when it is less than half a year
 * off. An assistant asked about "10 January" may write any old year. Other dates come back
 * as they are.
 */
export const comingDate = (date, today) => {
  if (!isDate(date) || date >= today) return date;
  const year = Number(today.slice(0, 4));
  const next = [year, year + 1].map(y => `${y}${date.slice(4)}`).find(day => isDate(day) && day >= today);
  return next && daysBetween(today, next) <= 180 ? next : date;
};

/** "Saturday 2 January" */
export const longDate = date => `${weekdayName(date)} ${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
/** "Sat 2 Jan" */
export const shortDate = date => `${weekdayName(date).slice(0, 3)} ${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1].slice(0, 3)}`;

/** "$1,240" or "$12.50" */
export const money = cents => {
  const whole = cents % 100 === 0;
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
};

/**
 * The day of the example street party: the first Saturday at least five days away.
 * The planner and the demo desks work it out the same way, so the example never goes stale.
 */
export const demoEventDate = today => {
  let date = addDays(today, 5);
  while (weekday(date) !== 6) date = addDays(date, 1);
  return date;
};
