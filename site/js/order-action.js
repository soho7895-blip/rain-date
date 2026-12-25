// The safest_order action, for this page's own agents and for other agent sites. It is
// arithmetic on what the caller sends, so every site may ask.
import { safestOrder } from "./all-or-none/order.js";

/** :param sharing: Empty on this page, or the bridge's availability and callers. */
export const orderAction = (sharing = {}) => ({
  name: "safest_order",
  description: "Given bookings that must all change or none, and what each vendor charges to go back, return the order that costs least if one refuses at the worst moment, and that worst cost. Changes nothing and stores nothing.",
  effect: "read",
  ...sharing,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["steps"],
    properties: {
      steps: {
        type: "array",
        minItems: 1,
        maxItems: 20,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id"],
          properties: {
            id: { type: "string", minLength: 1, maxLength: 60, description: "A short name for the booking, with nothing personal in it." },
            undoFeeCents: { type: "integer", minimum: 0, maximum: 100000000, description: "Cost to go back, in cents. Leave out when it cannot go back." },
            undoMinutes: { type: "integer", minimum: 0, maximum: 1000000, description: "How long going back stays possible." },
          },
        },
      },
    },
  },
  execute: ({ steps }) => {
    const { order, worst } = safestOrder(steps.map(step => ({ id: step.id, undoFeeCents: step.undoFeeCents ?? null, undoMinutes: step.undoMinutes ?? 0 })));
    return { order, worstCaseCents: worst.cents, cannotGoBack: worst.stuck };
  },
});
