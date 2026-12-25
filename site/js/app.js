// Starts the page: the store, the view, and everything that talks to someone else.
import { again } from "./again.js";
import { calendarFile } from "./calendar.js";
import { askInWindow, findDesk, parseNetworkUrl, readFrom } from "./all-or-none/desk-client.js";
import { addDays, isDate, longDate, shortDate } from "./dates.js";
import { DEMO_DESKS } from "./desks.js";
import { h } from "./dom.js";
import { EventStore } from "./event-store.js";
import { exampleForecast, findPlaces, liveForecast } from "./forecast.js";
import { candidateDays } from "./planner.js";
import { QuickAnswers } from "./quick-answers.js";
import { View } from "./view.js";

const hostOf = url => {
  const { host, pathname } = new URL(url);
  return host + pathname.slice(0, pathname.lastIndexOf("/") + 1);
};

export class App {
  constructor(store) {
    this.store = store;
    // Vendor bridges found in this tab, by network URL.
    this.found = new Map();
    this.view = new View(store, {
      ask: () => this.confirmAndAsk(),
      move: id => this.move(id),
      takeBack: id => this.takeBack(id),
      phoned: (id, yes) => this.phoned(id, yes),
      phone: id => this.phoneDialog(id),
      pickPlace: () => this.placeDialog(),
      startAgain: () => this.startAgain(),
    });
    this.quick = new QuickAnswers(store, document.querySelector("#quick-answers"));
    document.querySelector("#own-event").addEventListener("click", () => this.eventDialog());
    document.querySelector("#add-vendor").addEventListener("click", () => this.vendorDialog());
    document.querySelector("#start-again").addEventListener("click", () => this.startAgain());
    document.querySelector("#notice-text").addEventListener("change", event => store.setNotice(event.target.value));
    document.querySelector("#save-day").addEventListener("click", () => this.saveDay());
    document.querySelector("#copy-notice").addEventListener("click", event => this.copy(document.querySelector("#notice-text").value, event.target));
  }

  // ---- Asking the vendors' sites ----

  /** What asking would send, and to whom. The page and the assistant both show this. */
  askDetails() {
    const waiting = this.store.unanswered("desk");
    const days = candidateDays(this.store.state.event);
    return {
      vendors: waiting.map(booking => ({ name: booking.name, host: hostOf(booking.url), ref: booking.ref })),
      days: days.map(shortDate),
    };
  }

  async confirmAndAsk() {
    const { vendors, days } = this.askDetails();
    if (!vendors.length) return;
    const yes = await this.dialog(`Ask ${vendors.length === 1 ? vendors[0].name : `these ${vendors.length} vendors`}?`, [
      h("p", {}, "This page will contact each vendor's own site. Each one gets its own booking number and the days below, and nothing else. Nothing is moved."),
      h("ul", { class: "hosts" }, vendors.map(vendor => h("li", {}, h("b", {}, vendor.name), h("span", {}, `${vendor.host} gets ${vendor.ref}`)))),
      h("p", { class: "fine" }, `Days: ${days.join(", ")}`),
    ], "Ask them", "Not now");
    if (yes) await this.askAll();
  }

  /** Ask every vendor site that has not answered, at the same time. The visitor agreed. */
  async askAll() {
    const waiting = this.store.unanswered("desk");
    const days = candidateDays(this.store.state.event);
    this.store.set({ asking: true });
    const failed = [];
    await Promise.all(waiting.map(async booking => {
      try {
        const answer = await again(async () => readFrom(await this.desk(booking), "quote_move", { bookingRef: booking.ref, days }));
        if (answer.ok) this.store.recordAnswer(booking.id, answer);
        else failed.push(`${booking.name}: ${answer.reason}`);
      } catch (error) {
        failed.push(`${booking.name}: ${error.message}`);
      }
    }));
    this.store.set({ asking: false });
    this.view.say(failed.length ? `No answer from ${failed.join(" ")}` : "");
    return { ok: failed.length < waiting.length || !waiting.length, answered: waiting.length - failed.length, failed };
  }

  async desk(booking) {
    if (!this.found.has(booking.url)) this.found.set(booking.url, await findDesk(booking.url));
    return this.found.get(booking.url);
  }

  // ---- Moving and going back, one vendor window at a time ----

  move(id) {
    const { run, chosen } = this.store.state;
    const booking = this.store.booking(id);
    const day = booking.answer.days.find(entry => entry.date === chosen);
    return this.inWindow(booking, "desk_move", { moveId: run.id, bookingRef: booking.ref, toDate: chosen, expectedFeeCents: day.feeCents }, answer => this.store.moved(id, answer));
  }

  takeBack(id) {
    const booking = this.store.booking(id);
    if (booking.kind === "phone") return this.phonedBack(id);
    return this.inWindow(booking, "desk_undo", { moveId: this.store.state.run.id, bookingRef: booking.ref }, answer => this.store.tookBack(id, answer));
  }

  /** The window must open in the click itself, so the bridge has to be known already. */
  async inWindow(booking, name, args, record) {
    const desk = this.found.get(booking.url);
    if (!desk) {
      // After a reload: find the bridge now, and ask for one more click to open it.
      try {
        await this.desk(booking);
        this.view.say(`Ready. Press the button for ${booking.name} once more to open its window.`);
      } catch (error) {
        this.view.say(`${booking.name}: ${error.message}`);
      }
      return;
    }
    this.view.say(`Waiting for you in ${booking.name}'s window.`);
    try {
      const answer = await askInWindow(desk, name, args);
      this.view.say("");
      record(answer);
    } catch (error) {
      this.view.say(error.message);
    }
  }

  phoned(id, yes) {
    const { chosen, event } = this.store.state;
    const { answer } = this.store.booking(id);
    const feeCents = answer.days.find(day => day.date === chosen).feeCents;
    this.store.moved(id, yes
      ? { ok: true, receipt: { code: "", from: event.date, to: chosen, feeCents, undoFeeCents: answer.undo.feeCents, undoUntil: null } }
      : { ok: false, code: "day_taken", reason: "They can't do that day after all." });
  }

  async phonedBack(id) {
    const booking = this.store.booking(id);
    const yes = await this.dialog(`Has ${booking.name} gone back?`, [h("p", {}, `Ring or message them first. ${booking.answer.undo.text}`)], "Yes, they are back", "Not yet");
    if (yes) this.store.tookBack(id, { ok: true, feeCents: booking.answer.undo.feeCents ?? 0 });
  }

  // ---- Setting up ----

  startAgain() {
    this.store.reset();
    this.view.say("");
    document.querySelector("#headline").scrollIntoView({ block: "center" });
  }

  async eventDialog() {
    const name = h("input", { name: "name", required: true, maxLength: 80, autocomplete: "off" });
    const date = h("input", { name: "date", type: "date", required: true, min: addDays(this.store.today(), 1) });
    const yes = await this.dialog("Your event", [
      h("p", {}, "This replaces the example. It stays in this browser."),
      h("label", {}, "What is it called?", name),
      h("label", {}, "Which day is it on now?", date),
    ], "Start", "Keep the example", () => this.store.startOwnEvent({ name: name.value, date: date.value }));
    if (yes) await this.placeDialog();
  }

  /** :param given: What a vendor's own page already filled in. The visitor can change it. */
  async vendorDialog(given = {}) {
    const name = h("input", { required: true, maxLength: 60, autocomplete: "off", value: given.vendor });
    const what = h("input", { maxLength: 80, autocomplete: "off", placeholder: "PA system and a sound engineer", value: given.what });
    const url = h("input", { type: "url", placeholder: "https://", autocomplete: "off", value: given.url });
    const ref = h("input", { maxLength: 40, autocomplete: "off", value: given.ref });
    await this.dialog("Add a vendor", [
      h("label", {}, "Name", name),
      h("label", {}, "What did you book?", what),
      h("label", {}, "Booking number, if you have one", ref),
      h("label", {}, "Address of their agent site, if they have one", url),
      h("p", { class: "fine" }, "With an address, this page can ask them itself. Without one, it writes the message for you to send."),
    ], "Add", "Cancel", () => this.store.addVendor({ name: name.value, what: what.value, ref: ref.value, url: url.value.trim() }));
  }

  /**
   * Someone followed "Find a new day that works for everyone" on a vendor's own page. Start
   * their event with that vendor, or add the vendor to the event they already have.
   * Nothing is saved, and the vendor's site is not contacted, until they agree.
   */
  async arrive(given) {
    const { event } = this.store.state;
    if (!event.example) {
      if (!event.bookings.some(booking => booking.url === given.url && booking.ref === given.ref)) await this.vendorDialog(given);
      return;
    }
    const name = h("input", { required: true, maxLength: 80, autocomplete: "off" });
    const date = h("input", { type: "date", required: true, min: addDays(this.store.today(), 1), value: given.day });
    const yes = await this.dialog(`Plan a new day with ${given.vendor}?`, [
      h("p", {}, `This starts your own event with ${given.vendor}, booking ${given.ref}, from ${hostOf(given.url).replace(/\/$/, "")}. Add everyone else you booked next. It stays in this browser.`),
      h("label", {}, "What is your event called?", name),
      h("label", {}, "Which day is it on now?", date),
    ], "Start", "Not now", () => {
      const started = this.store.startOwnEvent({ name: name.value, date: date.value });
      return started.ok ? this.store.addVendor({ name: given.vendor, what: given.what, ref: given.ref, url: given.url }) : started;
    });
    if (yes) await this.placeDialog();
  }

  /** The message to send a vendor, and a form for what they said. */
  async phoneDialog(id) {
    const booking = this.store.booking(id);
    const days = candidateDays(this.store.state.event).slice(1);
    const message = this.store.messageFor(id);
    const free = new Set((booking.answer?.days || []).filter(day => day.free).map(day => day.date));
    const boxes = days.map(day => h("label", { class: "chip" }, h("input", { type: "checkbox", value: day, checked: free.has(day) }), shortDate(day)));
    const fee = h("input", { type: "number", min: "0", step: "1", value: String((booking.answer?.days.find(day => day.feeCents)?.feeCents ?? 0) / 100) });
    const undo = h("input", { type: "number", min: "0", step: "1", value: booking.answer?.undo.feeCents != null ? String(booking.answer.undo.feeCents / 100) : "", placeholder: "They didn't say" });
    const dollars = input => (input.value === "" ? null : Math.round(Number(input.value) * 100));
    await this.dialog(booking.name, [
      h("label", {}, "Send them this", h("textarea", { rows: 6, readOnly: true }, message)),
      h("button", { type: "button", class: "plain", onclick: event => this.copy(message, event.target) }, "Copy the message"),
      h("fieldset", {}, h("legend", {}, "Days they can do"), boxes),
      h("label", {}, "Their fee to move, in dollars", fee),
      h("label", {}, "Their fee to go back to the old day, in dollars", undo),
      h("p", { class: "fine" }, "Got a long reply? Paste it to the assistant below, and it fills this in."),
    ], "Save their answer", "Close", () => this.store.recordReply({
      vendorId: id,
      freeDays: boxes.map(box => box.querySelector("input")).filter(input => input.checked).map(input => input.value),
      moveFeeCents: dollars(fee) ?? 0,
      undoFeeCents: dollars(undo),
    }));
  }

  async placeDialog() {
    const results = h("div", { class: "places", role: "radiogroup", "aria-label": "Places" });
    const text = h("input", { type: "search", autocomplete: "off", placeholder: "Town or city" });
    let picked = null;
    const search = async () => {
      if (text.value.trim().length < 2) return;
      results.replaceChildren("Looking…");
      try {
        const places = await findPlaces(text.value.trim());
        results.replaceChildren(...(places.length ? places.map(place => h("label", {}, h("input", { type: "radio", name: "place", onchange: () => { picked = place; } }), place.name)) : ["No place by that name."]));
      } catch {
        results.replaceChildren("The place search did not answer. Try again in a moment.");
      }
    };
    text.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); search(); } });
    const own = this.store.state.event.example;
    const yes = await this.dialog("Where is it?", [
      h("p", {}, "The place name, and then its rounded position, go to Open-Meteo, a free weather service."),
      h("div", { class: "row" }, h("label", {}, "Town or city", text), h("button", { type: "button", onclick: search }, "Search")),
      results,
      own ? h("button", { type: "button", class: "link", onclick: event => { this.store.setForecast(exampleForecast(this.store.today())); event.target.closest("dialog").close("cancel"); } }, "Go back to the example forecast") : null,
    ], "Use this place", "Cancel", () => (picked ? { ok: true } : { ok: false, reason: "Search, then pick a place." }));
    if (!yes) return;
    this.view.say("Getting the forecast…");
    try {
      this.store.setForecast(await liveForecast(picked), picked);
      this.view.say("");
    } catch (error) {
      this.view.say(`${error.message} The board keeps the forecast it had.`);
    }
  }

  // ---- Small things ----

  /** Hand over a calendar file. Nothing leaves the browser. */
  saveDay() {
    const { event, chosen } = this.store.state;
    const file = calendarFile({ name: event.name, oldDate: event.date, newDate: chosen, notice: document.querySelector("#notice-text").value, now: this.store.clock() });
    const url = URL.createObjectURL(new Blob([file], { type: "text/calendar" }));
    h("a", { href: url, download: "new-day.ics" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async copy(text, button) {
    try {
      await navigator.clipboard.writeText(text);
      const before = button.textContent;
      button.textContent = "Copied";
      setTimeout(() => { button.textContent = before; }, 1500);
    } catch {
      this.view.say("Your browser did not allow copying. Select the text instead.");
    }
  }

  /**
   * Show a dialog.
   *
   * :param check: Runs when the visitor confirms. {ok: false, reason} keeps it open.
   * :return: True when the visitor confirmed.
   */
  dialog(title, content, confirm, decline, check = () => ({ ok: true })) {
    return new Promise(resolve => {
      const problem = h("p", { class: "problem", role: "alert" });
      const form = h("form", { method: "dialog" },
        h("h2", { id: "dialog-title", tabIndex: -1, autofocus: true }, title), content, problem,
        h("div", { class: "row end" }, h("button", { type: "button", class: "plain", onclick: () => box.close("no") }, decline), h("button", { class: "primary", value: "yes" }, confirm)));
      const box = h("dialog", { "aria-labelledby": "dialog-title" }, form);
      form.addEventListener("submit", event => {
        const result = check();
        if (result.ok) return;
        event.preventDefault();
        problem.textContent = result.reason;
      });
      box.addEventListener("close", () => { box.remove(); resolve(box.returnValue === "yes"); });
      document.body.append(box);
      box.showModal();
    });
  }
}

/**
 * What a vendor's page put after the #, or null when there is none or it does not add up.
 * Anyone can write such a link, so it only ever fills in a form.
 */
export function givenVendor(hash) {
  if (!hash.startsWith("#add?")) return null;
  const read = new URLSearchParams(hash.slice(5));
  const get = (key, max) => (read.get(key) || "").replace(/\s+/g, " ").trim().slice(0, max);
  const given = { vendor: get("vendor", 60), what: get("what", 80), ref: get("ref", 40), day: get("day", 10), url: get("url", 300) };
  if (!given.vendor || !given.ref) return null;
  try { parseNetworkUrl(given.url); } catch { return null; }
  if (!isDate(given.day)) given.day = "";
  return given;
}

let storage = null;
try { storage = window.localStorage; } catch { /* blocked: keep everything in this tab */ }
App.page = new App(new EventStore({ desks: DEMO_DESKS, storage }));

const arriving = givenVendor(window.location.hash);
if (arriving) {
  // Once: a reload must not ask again.
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  App.page.arrive(arriving);
}
