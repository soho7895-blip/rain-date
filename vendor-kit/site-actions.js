// What this vendor's own assistant may do on this page.
import { App } from "./js/app.js";
import { comingDate } from "./js/dates.js";
import { factsAction, quoteAction } from "./js/quote-action.js";

export function registerActions(actions) {
  const { desk } = App.page;
  actions.register(factsAction(desk));
  actions.register(quoteAction(desk));
  actions.register({
    name: "move_booking",
    description: "Move a booking to a day that quote_move showed as free. The browser asks the visitor to confirm, so do not ask in the chat. Call quote_move in the same turn first and pass its fee.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["bookingRef", "toDate", "expectedFeeCents"],
      properties: {
        bookingRef: { type: "string", minLength: 1, maxLength: 40, description: "The booking number the visitor gave." },
        toDate: { type: "string", format: "date", description: "The new day, YYYY-MM-DD." },
        expectedFeeCents: { type: "integer", minimum: 0, description: "feeCents of that day from quote_move." },
      },
    },
    execute: args => {
      const answer = desk.move({ moveId: "own-page", ...args, toDate: comingDate(args.toDate, desk.today()) });
      if (answer.ok) App.page.look(args.bookingRef);
      return answer;
    },
  });
}
