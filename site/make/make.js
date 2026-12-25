// The "Make your own desk" page: a form, a preview worked out by the same Desk class the
// finished site uses, and a zip put together in the browser. Nothing is sent anywhere.
import { again } from "../js/again.js";
import { addDays, demoEventDate, localDate, money, shortDate, weekdayName } from "../js/dates.js";
import { h } from "../js/dom.js";
import { Desk } from "../desks/band/js/desk.js";
import { configModule, deskValues, fillFile } from "./desk-site.js";
import { settingsFrom } from "./settings.js";
import { zip } from "./zip.js";

const KEY = "rain-date/make-desk/v1";
const form = document.querySelector("#desk-form");
const $ = selector => document.querySelector(selector);
const field = name => form.elements.namedItem(name);
const today = () => localDate(new Date());

// Booked for a Saturday and busy on the Sunday, whatever day it is today.
const EXAMPLE = () => ({
  name: "Juniper Sound", trade: "PA and stage hire", about: "Two vans, one stage and speakers that a whole street can hear.",
  phone: "555 0148", email: "hello@junipersound.example", color: "#1f5c4d",
  facts: ["We need one 13 amp socket within 30 metres.", "Our stage packs down in 40 minutes."],
  closedWeekdays: [1], minNoticeDays: 2, taken: [{ day: addDays(demoEventDate(today()), 1), why: "Playing a wedding" }],
  move: { fee: 40, freeDays: 5 }, cancel: { fee: 120, freeDays: 14 }, undo: { kind: "fee", fee: 30, hours: 24 },
  maxGustMph: 30, bookings: [{ ref: "JS-101", what: "Small stage and PA, noon to 6", date: demoEventDate(today()), price: 380 }],
});
const BLANK = () => ({
  name: "", trade: "", about: "", phone: "", email: "", color: "#1f5c4d", facts: [], closedWeekdays: [], minNoticeDays: 1, taken: [],
  move: { fee: 0, freeDays: 0 }, cancel: { fee: 0, freeDays: 0 }, undo: { kind: "free", fee: 0, hours: 24 }, maxGustMph: 0,
  bookings: [{ ref: "", what: "", date: "", price: 0 }],
});

// ---- The form ----

const remove = (entry, label) => h("button", { type: "button", class: "link", "aria-label": label, onclick: () => { entry().remove(); changed(); } }, "Remove");

function takenEntry({ day = "", why = "" } = {}) {
  const entry = h("div", { class: "entry taken-entry" },
    h("label", {}, "Day", h("input", { type: "date", "data-part": "day", value: day })),
    h("label", {}, "Why", h("input", { "data-part": "why", maxLength: 60, value: why, placeholder: "Fully booked", autocomplete: "off" })),
    remove(() => entry, "Remove this taken day"));
  return entry;
}

function bookingEntry({ ref = "", what = "", date = "", price = 0 } = {}) {
  const entry = h("div", { class: "entry booking-entry" },
    h("label", {}, "Number", h("input", { "data-part": "ref", maxLength: 40, value: ref, placeholder: "A-101", autocomplete: "off" })),
    h("label", {}, "What is booked", h("input", { "data-part": "what", maxLength: 80, value: what, autocomplete: "off" })),
    remove(() => entry, "Remove this booking"),
    h("div", { class: "pair" },
      h("label", {}, "Day", h("input", { type: "date", "data-part": "date", value: date })),
      h("label", {}, "Price, in dollars", h("input", { type: "number", min: "0", step: "any", "data-part": "price", value: String(price) }))));
  return entry;
}

const partsOf = selector => [...document.querySelectorAll(`${selector} .entry`)].map(entry => Object.fromEntries([...entry.querySelectorAll("[data-part]")].map(input => [input.dataset.part, input.type === "number" ? Number(input.value) : input.value])));
const number = name => (field(name).value === "" ? 0 : Number(field(name).value));

/** What the visitor typed, as settingsFrom() takes it. */
export function readForm() {
  return {
    name: field("name").value, trade: field("trade").value, about: field("about").value, phone: field("phone").value, email: field("email").value, color: field("color").value,
    facts: field("facts").value.split("\n"),
    closedWeekdays: [...document.querySelectorAll("#closed input:checked")].map(input => Number(input.value)),
    minNoticeDays: number("minNotice"),
    taken: partsOf("#taken"),
    move: { fee: number("moveFee"), freeDays: number("moveFree") },
    cancel: { fee: number("cancelFee"), freeDays: number("cancelFree") },
    undo: { kind: field("undo").value, fee: number("undoFee"), hours: number("undoHours") },
    maxGustMph: number("maxGust"),
    bookings: partsOf("#bookings"),
  };
}

function writeForm(data) {
  for (const name of ["name", "trade", "about", "phone", "email", "color"]) field(name).value = data[name];
  field("facts").value = data.facts.join("\n");
  for (const input of document.querySelectorAll("#closed input")) input.checked = data.closedWeekdays.includes(Number(input.value));
  const numbers = { minNotice: data.minNoticeDays, moveFee: data.move.fee, moveFree: data.move.freeDays, cancelFee: data.cancel.fee, cancelFree: data.cancel.freeDays, undoFee: data.undo.fee, undoHours: data.undo.hours, maxGust: data.maxGustMph };
  for (const [name, value] of Object.entries(numbers)) field(name).value = String(value);
  field("undo").value = data.undo.kind;
  $("#taken").replaceChildren(...data.taken.map(takenEntry));
  $("#bookings").replaceChildren(...data.bookings.map(bookingEntry));
}

// ---- The preview ----

function preview() {
  const result = settingsFrom(readForm());
  const box = $("#preview");
  if (!result.ok) {
    box.replaceChildren(h("p", {}, `Your free days and terms show up here. Next: ${result.reason}`));
    return;
  }
  const { config } = result;
  const desk = new Desk(config);
  const booking = config.bookings[0];
  const first = booking.date > today() ? booking.date : today();
  const quote = desk.quote({ bookingRef: booking.ref, days: Array.from({ length: 12 }, (_, i) => addDays(first, i + 1)) });
  box.replaceChildren(
    h("div", { class: "sign-small", style: { "--brand": config.color } }, config.trade, h("b", {}, config.name)),
    h("p", {}, `Could ${booking.ref} move from ${shortDate(booking.date)}?`),
    h("ul", { class: "preview-days" }, quote.days.map(day => h("li", { class: day.free ? "" : "taken" }, h("b", {}, shortDate(day.date)), day.free ? (day.feeCents ? money(day.feeCents) : "Free to move") : day.reason))),
    h("ul", { class: "preview-terms" }, [quote.moveTerms, quote.undo.text, quote.cancel.text, config.limits?.text].filter(Boolean).map(term => h("li", {}, term))));
}

function changed() {
  const kind = field("undo").value;
  $("#undo-terms").hidden = kind === "never";
  $("#undo-fee").hidden = kind !== "fee";
  $("#problem").textContent = "";
  for (const input of form.querySelectorAll("[aria-invalid]")) input.removeAttribute("aria-invalid");
  try { localStorage.setItem(KEY, JSON.stringify(readForm())); } catch { /* private window: this tab only */ }
  preview();
}

// ---- The site ----

const readme = (config, planner) => `${config.name}: your own desk

Put everything in this folder on a web host with https, for example GitHub Pages, Netlify or
Cloudflare Pages. Opening index.html straight from your computer will not work.

The address for planners is your site's address with "${config.network}" at the end:
  https://your-site.example/${config.network}
In Rain Date (${planner}) paste it into "Add a vendor", with a booking number.

To change your terms or taken days, make a new download, or edit js/config.js.
Receipts are kept in each visitor's browser. Connect your booking system before you rely on them.

The code is open source under the Apache License 2.0.
`;

/**
 * Every file of the finished site.
 *
 * :param get: Reads one address and returns its bytes.
 * :return: [{path, bytes}]
 */
export async function siteFiles(config, get, here = import.meta.url) {
  const text = value => new TextEncoder().encode(value);
  const template = JSON.parse(new TextDecoder().decode(await get(new URL("template.json", here).href)));
  const { planner } = template;
  const values = deskValues(config, { base: planner, repo: "" });
  const own = template.files.map(file => fillFile(file, values)).map(file => ({ path: file.path, bytes: text(file.text) }));
  const shared = await Promise.all(template.shared.map(async path => ({ path, bytes: await get(new URL(template.from + path, here).href) })));
  return [
    ...own, ...shared,
    { path: "js/config.js", bytes: text(configModule(config, template.planners, template.planner)) },
    { path: "settings.json", bytes: text(`${JSON.stringify(config, null, 2)}\n`) },
    { path: "README.txt", bytes: text(readme(config, planner)) },
  ].sort((a, b) => (a.path < b.path ? -1 : 1));
}

async function getBytes(url) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${new URL(url).pathname} answered ${answer.status}`);
  return new Uint8Array(await answer.arrayBuffer());
}

/** Say what is wrong and go there. */
function show({ field: name, reason }) {
  $("#problem").textContent = reason;
  const target = field(name) || $(`#${name} input`);
  if (target?.setAttribute) target.setAttribute("aria-invalid", "true");
  target?.focus();
}

async function download() {
  const result = settingsFrom(readForm());
  if (!result.ok) return show(result);
  const button = $("#download");
  button.disabled = true;
  button.textContent = "Putting it together…";
  try {
    const { config } = result;
    const bytes = zip(await siteFiles(config, url => again(() => getBytes(url))));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
    h("a", { href: url, download: `${config.id}.zip` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    $("#zip-name").textContent = `${config.id}.zip`;
    $("#network-name").textContent = config.network;
    $("#address").textContent = `https://your-site.example/${config.network}`;
    $("#done").hidden = false;
    $("#done-title").focus();
  } catch (error) {
    $("#problem").textContent = `The site could not be put together: ${error.message}. Try again in a moment.`;
  }
  button.disabled = false;
  button.textContent = "Download my site";
}

$("#closed").replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map(day => h("label", { class: "chip" }, h("input", { type: "checkbox", value: String(day) }), ` ${weekdayName(addDays("2027-01-03", day))}`)));
let saved = null;
try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* start blank */ }
try { writeForm(saved || BLANK()); } catch { writeForm(BLANK()); }
form.addEventListener("input", changed);
form.addEventListener("submit", event => { event.preventDefault(); download(); });
$("#add-taken").addEventListener("click", () => { const entry = takenEntry(); $("#taken").append(entry); entry.querySelector("input").focus(); });
$("#add-booking").addEventListener("click", () => { const entry = bookingEntry(); $("#bookings").append(entry); entry.querySelector("input").focus(); });
$("#fill-example").addEventListener("click", () => { writeForm(EXAMPLE()); changed(); });
$("#clear").addEventListener("click", () => { writeForm(BLANK()); changed(); $("#done").hidden = true; field("name").focus(); });
changed();
