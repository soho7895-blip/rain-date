// The new day as an iCalendar file (RFC 5545), which every phone and computer calendar opens.
import { addDays } from "./dates.js";

const escape = text => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
const compact = date => date.replaceAll("-", "");

/** Fold a line at 75 bytes, never inside a character. */
function fold(line) {
  const bytes = new TextEncoder();
  const parts = [];
  let part = "";
  for (const char of line) {
    if (bytes.encode(part + char).length > 74) {
      parts.push(part);
      part = "";
    }
    part += char;
  }
  return [...parts, part].join("\r\n ");
}

/**
 * An all-day event on the new day.
 *
 * :param name: The event's name.
 * :param oldDate: The day it was on. It is part of the entry's id, so opening a second file
 *   for the same event updates the entry in calendars that follow the standard.
 * :param now: The current Date.
 */
export function calendarFile({ name, oldDate, newDate, notice, now }) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const id = [...`${name}/${oldDate}`].reduce((hash, char) => Math.imul(hash ^ char.codePointAt(0), 16777619) >>> 0, 2166136261);
  return `${[
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Rain Date//EN",
    "BEGIN:VEVENT",
    `UID:${id.toString(36)}-${compact(oldDate)}@rain-date.example`,
    `DTSTAMP:${stamp}`,
    `SEQUENCE:${Math.floor(now.getTime() / 60000) - 29000000}`,
    `DTSTART;VALUE=DATE:${compact(newDate)}`,
    `DTEND;VALUE=DATE:${compact(addDays(newDate, 1))}`,
    `SUMMARY:${escape(name)}`,
    `DESCRIPTION:${escape(notice)}`,
    "TRANSP:TRANSPARENT",
    "END:VEVENT", "END:VCALENDAR",
  ].map(fold).join("\r\n")}\r\n`;
}
