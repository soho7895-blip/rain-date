import assert from "node:assert/strict";
import test from "node:test";
import { safestOrder, worstCase } from "../site/js/all-or-none/order.js";
import * as R from "../site/js/all-or-none/run.js";

const permutations = list => (list.length < 2 ? [list] : list.flatMap((item, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map(rest => [item, ...rest])));

test("no other order has a cheaper worst case (checked against every order)", () => {
  let seed = 5;
  const random = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let round = 0; round < 60; round++) {
    const steps = Array.from({ length: 1 + random(6) }, (_, i) => ({ id: `v${i}`, undoFeeCents: random(4) ? random(9) * 500 : null, undoMinutes: random(3) * 60 }));
    const { order, worst } = safestOrder(steps);
    const score = w => w.stuck.length * 1e9 + w.cents;
    const best = Math.min(...permutations(steps).map(p => score(worstCase(p))));
    assert.equal(score(worst), best);
    assert.deepEqual([...order].sort(), steps.map(s => s.id).sort());
  }
});

test("equal fees: the longer window goes first, then the given order", () => {
  const { order } = safestOrder([
    { id: "short", undoFeeCents: 0, undoMinutes: 120 },
    { id: "never", undoFeeCents: null, undoMinutes: 0 },
    { id: "long", undoFeeCents: 0, undoMinutes: 1440 },
    { id: "dear", undoFeeCents: 15000, undoMinutes: 1440 },
  ]);
  assert.deepEqual(order, ["long", "short", "dear", "never"]);
});

test("a run goes one vendor at a time and stops at a refusal", () => {
  let run = R.startRun({ id: "m1", toDate: "2027-01-10", order: ["a", "b", "c"] });
  assert.equal(R.nextStep(run), "a");
  run = R.recordMove(run, "a", { ok: true, receipt: { feeCents: 0 } });
  run = R.recordMove(run, "b", { ok: true, receipt: { feeCents: 500 } });
  run = R.recordMove(run, "c", { ok: false, code: "day_taken", reason: "Taken" });
  assert.equal(R.runStatus(run), "stopped");
  assert.equal(R.nextStep(run), null);
  assert.deepEqual(R.toTakeBack(run), ["b", "a"]);
  run = R.recordUndo(run, "b", { ok: true, feeCents: 0 });
  assert.equal(R.runStatus(run), "stopped");
  run = R.recordUndo(run, "a", { ok: true, feeCents: 0 });
  assert.equal(R.runStatus(run), "undone");
});

test("closing the window is not a refusal, and a lost answer blocks the rest", () => {
  let run = R.startRun({ id: "m1", toDate: "2027-01-10", order: ["a", "b"] });
  run = R.recordMove(run, "a", { ok: false, code: "visitor_closed", reason: "Closed" });
  assert.equal(R.runStatus(run), "running");
  assert.equal(R.nextStep(run), "a");
  run = R.recordMove(run, "a", null);
  assert.equal(R.runStatus(run), "unknown");
  assert.equal(R.nextStep(run), null);
  run = R.recordMove(run, "a", { ok: true, receipt: { feeCents: 0 } });
  run = R.recordMove(run, "b", { ok: false, code: "day_taken", reason: "No" });
  run = R.drop(run, "b");
  assert.equal(R.runStatus(run), "done");
});
