import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { addDays, comingDate, demoEventDate, weekday } from "../shared/dates.js";

// The kit's modules import ./dates.js, which the build puts next to them.
const { Desk, ReceiptStore } = await import("../dist/desks/band/js/desk.js");
const load = async id => JSON.parse(await readFile(new URL(`../vendors/${id}.json`, import.meta.url), "utf8"));
const at = text => () => new Date(`${text}T10:00:00`);
const desk = async (id, day = "2027-01-04") => {
  let now = at(day)();
  const made = new Desk(await load(id), new ReceiptStore(id, null), () => now);
  return { desk: made, later: minutes => { now = new Date(now.getTime() + minutes * 60000); } };
};

test("the example day is a Saturday 5 to 11 days away, from any day of the year", () => {
  for (let i = 0; i < 400; i++) {
    const today = addDays("2026-12-01", i);
    const event = demoEventDate(today);
    assert.equal(weekday(event), 6);
    assert.ok(event >= addDays(today, 5) && event <= addDays(today, 11));
  }
});

test("on any day of the year the example has exactly the days its story needs", async () => {
  for (let i = 0; i < 60; i++) {
    const today = addDays("2026-12-25", i);
    const event = demoEventDate(today);
    for (const step of [8, 14]) {
      for (const id of ["marquee", "kitchen", "band", "bounce", "permit"]) {
        const { desk: d } = await desk(id, today);
        const quote = d.quote({ bookingRef: d.config.bookings[0].ref, days: [addDays(event, step)] });
        assert.equal(quote.days[0].free, true, `${id} on +${step} from ${today}: ${quote.days[0].reason}`);
      }
    }
  }
});

test("asked about no day in particular, a desk answers for the next weekends, weekdays named", async () => {
  const { desk: d } = await desk("band", "2027-01-04");
  const { days, booking } = d.quote({ bookingRef: "LT-77" });
  assert.deepEqual(days.map(day => day.day), ["Sunday 10 January", "Saturday 16 January", "Sunday 17 January", "Saturday 23 January", "Sunday 24 January", "Saturday 30 January", "Sunday 31 January", "Saturday 6 February"]);
  assert.equal(booking.day, "Saturday 9 January");
});

test("a January day asked for in December with an old year means the coming one", () => {
  for (const date of ["2026-01-10", "2024-01-10"]) assert.equal(comingDate(date, "2026-12-25"), "2027-01-10");
  assert.equal(comingDate("2024-01-10", "2027-01-05"), "2027-01-10");
  for (const date of ["2027-01-10", "2026-12-24", "2024-02-29", "soon"]) assert.equal(comingDate(date, "2026-12-25"), date);
});

test("a move gives a receipt, happens once per moveId, and can be taken back in time", async () => {
  const { desk: d, later } = await desk("kitchen");
  const to = addDays(demoEventDate("2027-01-04"), 8);
  const request = { moveId: "m1", bookingRef: "ck-318", toDate: to, expectedFeeCents: 3500 };
  const first = d.move(request);
  assert.equal(first.ok, true);
  assert.equal(first.receipt.to, to);
  const again = d.move(request);
  assert.equal(again.already, true);
  assert.equal(again.receipt.code, first.receipt.code);
  assert.equal(d.booking("CK-318", "m1").date, to);
  assert.equal(d.booking("CK-318").date, demoEventDate("2027-01-04"), "another move does not see it");
  later(119);
  assert.deepEqual(d.undo({ moveId: "m1", bookingRef: "CK-318" }), { ok: true, backTo: demoEventDate("2027-01-04"), feeCents: 0 });
  assert.equal(d.undo({ moveId: "m1", bookingRef: "CK-318" }).ok, true, "taking back twice is harmless");
});

test("a late undo, a changed fee, a taken day and an unknown booking are refused", async () => {
  const { desk: d, later } = await desk("kitchen");
  const event = demoEventDate("2027-01-04");
  const base = { moveId: "m1", bookingRef: "CK-318", toDate: addDays(event, 8), expectedFeeCents: 3500 };
  assert.equal(d.move({ ...base, expectedFeeCents: 0 }).code, "fee_changed");
  assert.equal(d.move({ ...base, toDate: addDays(event, 6) }).code, "day_taken");
  assert.equal(d.move({ ...base, bookingRef: "nope" }).code, "unknown_booking");
  assert.equal(d.undo(base).code, "not_moved");
  d.move(base);
  later(121);
  assert.equal(d.undo(base).code, "undo_expired");
});

test("every vendor file has what the kit needs", async () => {
  for (const file of await readdir(new URL("../vendors/", import.meta.url))) {
    const config = await load(file.replace(".json", ""));
    for (const key of ["id", "network", "name", "trade", "about", "phone", "email", "color", "codePrefix"]) assert.ok(config[key], `${file} ${key}`);
    assert.match(config.network, /^[a-z][a-z0-9_]*$/);
    for (const rules of [config.fees.move, config.fees.cancel]) {
      assert.equal(rules.at(-1).noticeDays, 0, `${file}: the last rule must cover any notice`);
      assert.deepEqual(rules.map(r => r.noticeDays), rules.map(r => r.noticeDays).sort((a, b) => b - a));
    }
  }
});

test("the action two sites share reads the old year as the coming day", async () => {
  const { quoteAction } = await import("../dist/desks/band/js/quote-action.js");
  const { desk: d } = await desk("band", "2026-12-25");
  assert.deepEqual(quoteAction(d).execute({ bookingRef: "LT-77", days: ["2026-01-10"] }).days, [{ date: "2027-01-10", day: "Sunday 10 January", free: true, feeCents: 0 }]);
});
