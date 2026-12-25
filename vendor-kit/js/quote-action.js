import { comingDate } from "./dates.js";

// The two reads every planner and agent may use. The page and the bridge register the same
// definitions, each with its own Desk.
export const factsAction = (desk, sharing = {}) => ({
  name: "get_desk_facts",
  description: "Read what this vendor brings and needs, its contact details, closed days, today's date, and its terms for moving, going back and cancelling. Changes nothing. Call it before answering about any of these.",
  effect: "read",
  ...sharing,
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  execute: () => desk.facts(),
});

export const quoteAction = (desk, sharing = {}) => ({
  name: "quote_move",
  description: "Check which days a booking could move to and what each would cost, with the terms for going back and cancelling. Changes nothing. Needs the booking number.",
  effect: "read",
  ...sharing,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["bookingRef"],
    properties: {
      bookingRef: { type: "string", minLength: 1, maxLength: 40, description: "The booking number." },
      days: { type: "array", minItems: 1, maxItems: 31, items: { type: "string", format: "date" }, description: "Days to check, YYYY-MM-DD. Leave out to check the next eight weekend days." },
    },
  },
  execute: ({ bookingRef, days }) => desk.quote({ bookingRef, days: days?.map(date => comingDate(date, desk.today())) }),
});
