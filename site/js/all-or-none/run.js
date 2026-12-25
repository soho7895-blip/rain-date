// The state of one all-or-none move: who has moved, who refused, and what to do next.
// Plain data in, plain data out, so a page can store it and carry on after a reload.
//
// A step is one of:
//   todo      not asked yet, or the visitor closed the window without deciding
//   moved     the vendor confirmed, with a receipt
//   refused   the vendor said no; nothing changed there
//   unknown   the answer never came back, so it may or may not have moved
//   undone    moved, then taken back
//   dropped   the organiser chose to go ahead without this vendor

/** Start a run. The id goes to every vendor, so asking twice never moves twice. */
export function startRun({ id, toDate, order }) {
  return { id, toDate, order: [...order], steps: Object.fromEntries(order.map(step => [step, { status: "todo" }])) };
}

const withStep = (run, id, step) => ({ ...run, steps: { ...run.steps, [id]: step } });
const inOrder = (run, status) => run.order.filter(id => run.steps[id].status === status);

/**
 * Where the run stands: "running", "unknown" (check before going on), "stopped" (someone
 * refused, or the organiser is taking bookings back), "done", or "undone" (all back).
 */
export function runStatus(run) {
  const has = status => inOrder(run, status).length > 0;
  if (has("unknown")) return "unknown";
  if (has("undone")) return has("moved") ? "stopped" : "undone";
  if (has("refused")) return "stopped";
  if (has("todo")) return "running";
  return has("moved") ? "done" : "undone";
}

/** The one vendor to ask next, or null. Never skips ahead of a refusal or an unknown. */
export function nextStep(run) {
  return runStatus(run) === "running" ? inOrder(run, "todo")[0] : null;
}

/** Who still has to be taken back, last moved first. */
export function toTakeBack(run) {
  return inOrder(run, "moved").reverse();
}

/**
 * Record what a vendor's window answered to a move.
 *
 * :param answer: {ok: true, receipt}, {ok: false, code, reason}, or null when the window
 *   went away without an answer.
 */
export function recordMove(run, id, answer) {
  if (answer === null) return withStep(run, id, { status: "unknown" });
  if (answer.ok) return withStep(run, id, { status: "moved", receipt: answer.receipt });
  // The visitor closing the window is not the vendor saying no.
  if (answer.code === "visitor_closed") return withStep(run, id, { status: "todo", note: answer.reason });
  return withStep(run, id, { status: "refused", reason: answer.reason });
}

/** Record what a vendor's window answered to an undo. */
export function recordUndo(run, id, answer) {
  const step = run.steps[id];
  if (answer?.ok) return withStep(run, id, { status: "undone", receipt: step.receipt, undoFeeCents: answer.feeCents });
  return withStep(run, id, { ...step, note: answer ? answer.reason : "No answer came back. Open the window again to check." });
}

/** Ask a vendor that refused once more. */
export const retry = (run, id) => withStep(run, id, { status: "todo" });
/** Go ahead without a vendor. */
export const drop = (run, id) => withStep(run, id, { status: "dropped" });
