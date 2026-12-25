// The planner page, its store and its agents, with the real vendor desks behind it.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { openPage, ScriptedModel } from "./helpers.mjs";

await openPage("");
const { App, givenVendor } = await import("../dist/js/app.js");
const { registerActions } = await import("../dist/site-actions.js");
const { DIALOGS } = await import("../dist/site.js");
const { review } = await import("../dist/js/assistant.js");
const { ActionRegistry } = await import("../dist/runtime/actions.js");
const { AgentNetwork, validateNetwork } = await import("../dist/runtime/kernel.js");
const { buildToolTable, runAgent } = await import("../dist/runtime/runner.js");
const { TraceBus } = await import("../dist/runtime/trace.js");
const { Desk, ReceiptStore } = await import("../dist/desks/band/js/desk.js");
const { candidateDays } = await import("../dist/js/planner.js");
const { calendarFile } = await import("../dist/js/calendar.js");
const { addDays, longDate } = await import("../dist/js/dates.js");
const { withoutAnswer } = await import("../dist/js/quick-answers.js");

const store = App.page.store;
const $ = selector => document.querySelector(selector);
const text = selector => $(selector).textContent.replace(/\s+/g, " ").trim();
const desks = {};
for (const id of ["permit", "marquee", "kitchen", "band", "bounce"]) {
  const config = JSON.parse(await readFile(new URL(`../vendors/${id}.json`, import.meta.url), "utf8"));
  desks[id] = new Desk(config, new ReceiptStore(id, null));
}
// In place of the network: each vendor's own rules answer.
const askAll = async () => {
  const days = candidateDays(store.state.event);
  for (const booking of store.unanswered("desk")) store.recordAnswer(booking.id, desks[booking.id].quote({ bookingRef: booking.ref, days }));
  return { ok: true };
};
App.page.askAll = askAll;
const event = () => store.state.event;
const day = step => addDays(event().date, step);
const answerFrom = id => {
  const booking = store.booking(id);
  const fee = booking.answer.days.find(entry => entry.date === store.state.chosen).feeCents;
  return desks[id].move({ moveId: store.state.run.id, bookingRef: booking.ref, toDate: store.state.chosen, expectedFeeCents: fee });
};

test("the page opens on the rain, with one thing to do", () => {
  assert.equal(text("#headline"), "92% chance of rain.");
  assert.match(text("#main-action"), /Ask all 5 vendors/);
  assert.equal(document.querySelectorAll("#board thead .day").length, 8);
  assert.equal(document.querySelectorAll("#board tbody .cell.waiting").length, 7 * 5);
  assert.match(text("#forecast-source"), /Example forecast, made up/);
});

test("the assistant reads the page's own answer to a vendor who can't come", async () => {
  await askAll();
  const { bookings, bestDay } = store.summary();
  assert.deepEqual(bestDay, { date: day(8), day: longDate(day(8)) });
  for (const booking of bookings) assert.equal(booking.ifTheyCannotCome, withoutAnswer(store.state, booking.id));
  assert.match(bookings.find(booking => booking.id === "bounce").ifTheyCannotCome, /^Without Bounceworks, you could move to /);
});

test("once everyone answers, the board names the best day and why others fail", async () => {
  await askAll();
  const { days, best } = store.comparison();
  assert.equal(best, day(8));
  const by = step => days.find(entry => entry.date === day(step));
  assert.equal(by(8).verdict, "all");
  assert.equal(by(8).costCents, 8000);
  assert.equal(by(1).sky, "wet");
  assert.deepEqual(by(6).blockers.map(b => b.id), ["kitchen"]);
  assert.deepEqual(by(7).blockers.map(b => b.id), ["band"]);
  assert.match(by(7).cells.bounce.reason, /Gusts of 29 mph, limit 24/);
  assert.equal(by(14).verdict, "all");
  assert.equal(by(14).sky, "unknown");
  assert.match(text("#main-action"), /Plan the move/);
});

test("the questions that need no AI are answered from the board", () => {
  const [best, order, without] = document.querySelectorAll("#quick-answers button");
  const answer = () => text(".quick-answer");
  best.click();
  assert.match(answer(), /Everyone can do it, for \$80, with a \d+% chance of rain\. Calling the event off would cost \$890/);
  order.click();
  assert.match(answer(), /Bellwether Marquees, then Bounceworks, .*then The Low Tide Five\. .*going back costs \$25 at worst\. The other way round it could cost \$\d+/);
  const pick = $("#quick-answers select");
  assert.equal(pick.options.length, 5);
  pick.value = "kitchen";
  without.click();
  assert.match(answer(), /^Without Copper Kettle Kitchen, you could move to .* New: /);
  assert.equal(store.state.chosen, null, "a question changes nothing");
});

test("the plan asks the dearest to undo last", () => {
  const result = store.chooseDay(day(8));
  assert.equal(result.ok, true);
  assert.deepEqual(store.state.run.order, ["marquee", "bounce", "kitchen", "permit", "band"]);
  assert.match(text("#plan"), /\$80 to move/);
  assert.match(text("#plan"), /\$890 to call it off/);
  assert.match(text("#plan"), /\$25 at worst/);
  assert.equal(document.querySelectorAll("#plan .step .primary").length, 1);
});

test("a no at the end strands nobody", () => {
  for (const id of ["marquee", "bounce", "kitchen", "permit"]) store.moved(id, answerFrom(id));
  store.moved("band", { ok: false, code: "day_taken", reason: "Just taken" });
  assert.equal(text("#headline"), "Someone said no.");
  assert.equal(store.setNeeded("band", false).ok, false, "settings are locked during a move");
  for (const id of ["permit", "kitchen", "bounce", "marquee"]) {
    assert.equal(store.takeBackOrder()[0], id);
    store.tookBack(id, desks[id].undo({ moveId: store.state.run.id, bookingRef: store.booking(id).ref }));
  }
  assert.equal(store.status(), "undone");
  assert.equal(store.spentCents(), 2500);
  assert.match(text("#lede"), /Nothing is split across two days. Going back cost \$25/);
});

test("after a day falls through, the same event is planned again", async () => {
  const event = store.state.event.name;
  document.querySelector("#main-action button").click();
  assert.equal(store.status(), null);
  assert.equal(store.state.event.name, event);
  assert.equal(store.unanswered("desk").length, 5, "calendars moved on, so the sites are asked anew");
  await askAll();
  const { id } = store.addVendor({ name: "Priya Sound" });
  store.recordReply({ vendorId: id, freeDays: [day(8), day(14)] });
  store.chooseDay(day(8));
  const [first] = store.state.run.order;
  store.moved(first, answerFrom(first));
  assert.equal(store.planAgain().ok, false, "someone is still on the new day");
  store.tookBack(first, desks[first].undo({ moveId: store.state.run.id, bookingRef: store.booking(first).ref }));
  store.chooseDay(day(8));
  assert.equal(store.status(), "undone", "a new day waits until the old plan is put away");
  store.planAgain();
  await askAll();
  store.chooseDay(day(8));
  // Nobody has moved yet, and the vendor on the phone says no.
  store.moved(id, { ok: false, code: "day_taken", reason: "Can't after all" });
  assert.match(text("#lede"), /nothing changed/);
  assert.equal(store.planAgain().ok, true);
  await askAll();
  assert.equal(store.comparison().best, day(14), "the refused day is off the board");
});

test("a full move ends with a notice that states only the facts", async () => {
  store.reset();
  await askAll();
  store.chooseDay(day(8));
  for (const id of [...store.state.run.order]) store.moved(id, answerFrom(id));
  assert.equal(store.status(), "done");
  assert.match(text("#headline"), /^Moved to Sunday/);
  assert.equal($("#notice").hidden, false);
  assert.match($("#notice-text").value, /we have moved from Saturday .* to Sunday/);
  assert.equal(store.startOwnEvent({ name: "Fete", date: day(20) }).ok, true, "a finished move does not block the next event");
});

test("the calendar file is one all-day entry any calendar can read", () => {
  const notice = `Neue Zeit; schön, \\ wirklich\n${"Jülich ".repeat(30)}`;
  const file = calendarFile({ name: "Fête, part 2", oldDate: "2027-02-27", newDate: "2027-02-28", notice, now: new Date("2027-02-20T10:00:00Z") });
  assert.ok(file.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
  const lines = file.replace(/\r\n /g, "").split("\r\n");
  assert.ok(lines.includes("DTSTART;VALUE=DATE:20270228") && lines.includes("DTEND;VALUE=DATE:20270301"));
  assert.ok(lines.includes("SUMMARY:Fête\\, part 2") && lines.includes("DTSTAMP:20270220T100000Z"));
  const text_ = lines.find(line => line.startsWith("DESCRIPTION:")).slice(12);
  assert.equal(text_.replace(/\\(.)/g, (all, char) => (char === "n" ? "\n" : char)), notice);
});

test("a vendor on the phone works like any other", async () => {
  store.reset();
  await askAll();
  const { id } = store.addVendor({ name: "Priya Sound", what: "PA and a sound engineer" });
  assert.equal(store.comparison().best, null, "nobody plans around a missing answer");
  assert.match(store.messageFor(id), /Could you do .* instead\?/);
  assert.equal(store.recordReply({ vendorId: id, freeDays: ["2020-01-01"] }).ok, false);
  assert.equal(store.recordReply({ vendorId: "band", freeDays: [] }).ok, false, "a desk's answer is not typed in by hand");
  assert.match(store.recordReply({ vendorId: "Pria", freeDays: [] }).reason, new RegExp(`${id} \\(Priya Sound\\)`), "a refusal says how to get it right");
  assert.equal(store.recordReply({ vendorId: "priya sound", freeDays: [day(6)] }).vendor, "Priya Sound", "a name works as well as an id");
  assert.equal(store.recordReply({ vendorId: id, freeDays: [day(14)], moveFeeCents: 4000 }).ok, true);
  assert.equal(store.comparison().best, day(14));
  store.chooseDay(day(14));
  assert.equal(store.state.run.order.at(-1), id, "not knowing the way back puts them last");
  assert.equal(store.removeVendor(id).ok, true);
});

test("nice-to-have vendors stop blocking, and their cancel fee counts", async () => {
  store.reset();
  await askAll();
  store.setNeeded("kitchen", false);
  const friday = store.comparison().days.find(entry => entry.date === day(6));
  assert.equal(friday.verdict, "without");
  assert.equal(friday.costCents, 0 + 0 + 2000 + 2500 + 20000);
});

test("new days need new answers", async () => {
  const result = store.setLimits({ weekdays: [4, 5, 6, 0] });
  assert.equal(result.needToAskAgain.length, 5);
  await askAll();
  assert.equal(store.unanswered("desk").length, 0);
});

test("a link from a vendor's own page fills in a form and nothing more", async () => {
  const link = change => `#add?${new URLSearchParams({ vendor: "Juniper Sound", what: "Stage", ref: "JS-101", day: "2027-05-08", url: "https://juniper.example/juniper_sound", ...change })}`;
  assert.deepEqual(givenVendor(link()), { vendor: "Juniper Sound", what: "Stage", ref: "JS-101", day: "2027-05-08", url: "https://juniper.example/juniper_sound" });
  assert.equal(givenVendor("#board"), null);
  for (const url of ["http://juniper.example/x", "javascript:alert(1)", "https://user:pass@juniper.example/x", "https://juniper.example/", ""]) assert.equal(givenVendor(link({ url })), null, url);
  assert.equal(givenVendor(link({ ref: " " })), null);
  assert.equal(givenVendor(link({ day: "soon" })).day, "");
  store.reset();
  const before = JSON.stringify(store.state.event);
  const arrived = App.page.arrive({ ...givenVendor(link()), vendor: "<b>Juniper</b>", day: addDays(store.today(), 9) });
  const box = $("dialog");
  assert.match(box.textContent, /Plan a new day with <b>Juniper<\/b>\?/);
  assert.match(box.textContent, /from juniper\.example\. Add everyone/);
  box.querySelector(".plain").click();
  await arrived;
  assert.equal(JSON.stringify(store.state.event), before, "Not now changes nothing");
});

test("your own event starts empty and explains itself", () => {
  assert.equal(store.startOwnEvent({ name: " ", date: day(1) }).ok, false);
  assert.equal(store.startOwnEvent({ name: "School fair", date: day(1) }).ok, true);
  assert.equal(text("#headline"), "Who is coming?");
  assert.equal($("#board").hidden, true);
  store.reset();
});

// ---- The agents ----

const config = JSON.parse(await readFile(new URL("../dist/rain_date.network.json", import.meta.url), "utf8"));
const manifest = JSON.parse(await readFile(new URL("../dist/agent-manifest.json", import.meta.url), "utf8"));
const network = new AgentNetwork(config, "rain_date");
const BASE = "http://127.0.0.1:8080";
const registry = new ActionRegistry();
registerActions({ register: registry.register.bind(registry, { base: BASE, network: "rain_date" }) });
const context = (llm, confirm) => ({
  network, manifest, actions: registry, baseOrigin: BASE, displayOrigin: "127.0.0.1:8080", trace: new TraceBus(), isTop: true,
  frontMan: network.findFrontMan(), history: [], llm, confirmWebsiteActions: confirm,
});

test("the network is valid and small enough to run cheaply", async () => {
  const problems = validateNetwork(network, "rain_date");
  assert.deepEqual(problems?.errors || problems || [], []);
  const model = new ScriptedModel([{ text: "Hi" }]);
  await runAgent(context(model, async () => true), network.findFrontMan(), "Hello", null, 0);
  const [call] = model.calls;
  const size = JSON.stringify(call.tools).length + call.messages.filter(m => m.role === "system").reduce((n, m) => n + m.content.length, 0);
  console.log(`front agent: ${size} characters per call, ${call.tools.length} tools`);
  assert.ok(size < 20000);
});

test("asking the vendors waits for the visitor", async () => {
  store.reset();
  const run = async yes => {
    const model = new ScriptedModel([{ tool: "website_ask_vendors" }, { text: "Done" }]);
    await runAgent(context(model, async () => yes), network.findFrontMan(), "Ask them", null, 0);
    return model.results(1)[0];
  };
  assert.equal((await run(false)).status, "cancelled");
  assert.equal(store.unanswered("desk").length, 5);
  assert.equal((await run(true)).status, "succeeded");
  assert.equal(store.unanswered("desk").length, 0);
});

test("the confirmation names every vendor and what it gets", async () => {
  store.reset();
  const pending = review([{ action: "ask_vendors", origin: "http://127.0.0.1:8080", effect: "irreversible", arguments: {} }], DIALOGS, () => assert.fail());
  await new Promise(resolve => setTimeout(resolve));
  const box = $("dialog.assistant-review");
  assert.match(box.textContent, /Low Tide Five127\.0\.0\.1:8080\/desks\/band\/ gets LT-77/);
  box.close("no");
  assert.equal(await pending, false);
});

test("a pasted reply reaches the board through its own agent", async () => {
  store.reset();
  await askAll();
  const { id } = store.addVendor({ name: "Priya Sound", what: "PA" });
  const model = new ScriptedModel([
    { tool: "reply_reader", arguments: { request: "Priya Sound: sunday 2nd wk fine, 40 for van" } },
    { tool: "website_get_reply_form" },
    { tool: "website_record_reply", arguments: { vendorId: id, freeDays: [day(8)], moveFee: 40 } },
    { text: "Recorded one Sunday, $40." },
    { text: "Noted." },
  ]);
  await runAgent(context(model, async () => true), network.findFrontMan(), "Priya said...", null, 0);
  assert.equal(store.booking(id).answer.ok, true);
  assert.equal(store.booking(id).answer.days.find(entry => entry.date === day(8)).feeCents, 4000);
  assert.equal(store.comparison().best, day(8));
  const offered = model.calls[1].tools.map(tool => tool.function.name);
  assert.deepEqual(offered.sort(), ["render_cruse", "website_get_reply_form", "website_record_reply"], "the reader of strangers' text can only record");
  assert.deepEqual(model.results(2)[0].result.vendors, [{ id, name: "Priya Sound" }]);
});

test("no agent is ever offered a way to move a booking", async () => {
  for (const name of ["rain_date_planner", "reply_reader", "notice_writer"]) {
    const { toolByName } = await buildToolTable(context(null, async () => true), network.getAgentSpec(name), [], null);
    for (const tool of toolByName.keys()) assert.doesNotMatch(tool, /desk_|move_booking|undo/);
  }
});
