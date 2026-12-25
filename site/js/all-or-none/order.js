// The safest order in which to move several bookings that must all move, or none.
//
// Vendors share no platform, so nothing can move them in one step. If the fourth says no,
// the first three have already moved and have to be moved back. Each vendor publishes what
// going back costs. This works out the order that makes a late "no" cost least.

/**
 * What it would cost to go back if a vendor said no at the worst moment.
 *
 * When step k refuses, steps 1 to k-1 are undone. Undo fees are never negative, so the
 * worst moment is always the last step: every fee but the last one's.
 *
 * :param steps: Steps in order, each with undoFeeCents (null when it cannot be undone).
 * :return: {cents, stuck}: the fees, and the ids that could not be taken back at all.
 */
export function worstCase(steps) {
  const before = steps.slice(0, -1);
  return {
    cents: before.reduce((sum, step) => sum + (step.undoFeeCents ?? 0), 0),
    stuck: before.filter(step => step.undoFeeCents === null).map(step => step.id),
  };
}

/**
 * Order the steps so that a refusal strands as little as possible.
 *
 * Whoever cannot go back goes last, then whoever charges most to go back. Between vendors
 * that cost the same, a longer undo window goes first, so a short one is not left ticking.
 *
 * :param steps: Steps with id, undoFeeCents (null for never) and undoMinutes.
 * :return: {order, worst}: the ids in order, and worstCase() for that order.
 */
export function safestOrder(steps) {
  const cost = step => (step.undoFeeCents === null ? Infinity : step.undoFeeCents);
  const sorted = steps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => {
      const [x, y] = [cost(a.step), cost(b.step)];
      if (x !== y) return x < y ? -1 : 1;
      return (b.step.undoMinutes ?? 0) - (a.step.undoMinutes ?? 0) || a.index - b.index;
    })
    .map(entry => entry.step);
  return { order: sorted.map(step => step.id), worst: worstCase(sorted) };
}
