// What the assistant may do on this page. Each action calls the same store method as the
// page's own button. None of them moves a booking: only the visitor does that, in the
// vendor's own window.
import { App } from "./js/app.js";
import { comingDate } from "./js/dates.js";
import { orderAction } from "./js/order-action.js";

const NONE = { type: "object", properties: {}, additionalProperties: false };
const store = () => App.page.store;
const dollars = description => ({ type: "number", minimum: 0, maximum: 100000, description });
const inCents = amount => amount === undefined ? undefined : Math.round(amount * 100);

export function registerActions(actions) {
  actions.register({
    name: "get_event",
    description: "Read the event, its vendors, their answers and terms, every compared day with its rain, cost and verdict, the best day, which days open up if a vendor cannot come, the chosen day, the safest order to move in, what calling it off costs, and how a move in progress stands. Changes nothing. Call it before any answer about the event, and again after a change.",
    effect: "read",
    inputSchema: NONE,
    execute: () => store().summary(),
  });
  actions.register({
    name: "ask_vendors",
    description: "Ask every vendor that has its own site and has not answered yet which days it can do and what moving would cost. Contacts those sites, so the browser asks the visitor first. Moves nothing. Call it when get_event shows vendors that are asked by their own site and not answered.",
    effect: "irreversible",
    inputSchema: NONE,
    execute: () => App.page.askAll(),
  });
  actions.register({
    name: "get_reply_form",
    description: "Read the vendors who answer by phone or message, with their ids, and the days being compared. Changes nothing. Call it before record_reply.",
    effect: "read",
    inputSchema: NONE,
    execute: () => store().replyForm(),
  });
  actions.register({
    name: "record_reply",
    description: "Write down what a vendor without a site said, when the visitor pastes or tells you the reply. Call get_reply_form first for the vendor id and the compared days. Record only what the reply says: a day it does not mention is not free. Never guess a fee.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["vendorId", "freeDays"],
      properties: {
        vendorId: { type: "string", maxLength: 40, description: "Vendor id from get_reply_form." },
        freeDays: { type: "array", maxItems: 25, items: { type: "string", format: "date" }, description: "The compared days they said they can do, YYYY-MM-DD." },
        moveFee: dollars("What they charge to come on the new day, in dollars. Leave out if they named no money."),
        undoFee: dollars("Only if they said it: their fee to go back to the old day, in dollars."),
        cancelFee: dollars("Only if they said it: their fee to cancel, in dollars."),
      },
    },
    execute: ({ vendorId, freeDays, moveFee, undoFee, cancelFee }) => store().recordReply({ vendorId, freeDays, moveFeeCents: inCents(moveFee), undoFeeCents: inCents(undoFee), cancelFeeCents: inCents(cancelFee) }),
  });
  actions.register({
    name: "set_needed",
    description: "Mark one vendor as needed (true) or nice to have (false), only when the visitor asks or asks what if. The board then shows days that work without a nice-to-have vendor. The visitor can switch it back.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["vendorId", "needed"],
      properties: {
        vendorId: { type: "string", maxLength: 40, description: "Vendor id from get_event." },
        needed: { type: "boolean", description: "True when the event cannot happen without them." },
      },
    },
    execute: ({ vendorId, needed }) => store().setNeeded(vendorId, needed),
  });
  actions.register({
    name: "set_limits",
    description: "Change which weekdays suit, how much rain is acceptable, or add one day to compare, only when the visitor asks. Vendors may need asking again for new days: the result says who.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        weekdays: { type: "array", minItems: 1, maxItems: 7, items: { type: "integer", minimum: 0, maximum: 6 }, description: "Every weekday that suits, 0 for Sunday to 6 for Saturday." },
        rainLimit: { type: "integer", minimum: 0, maximum: 100, description: "Highest acceptable chance of rain, in percent." },
        addDay: { type: "string", format: "date", description: "One more day to compare, YYYY-MM-DD." },
      },
    },
    execute: ({ addDay, ...args }) => store().setLimits({ ...args, addDay: addDay && comingDate(addDay, store().today()) }),
  });
  actions.register({
    name: "choose_day",
    description: "Pick the day to move to and show the plan with its safest order, only when the visitor asks. Moves nobody: the visitor then opens each vendor's window on the page.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["date"],
      properties: { date: { type: "string", format: "date", description: "A day from get_event whose verdict is that it works, YYYY-MM-DD." } },
    },
    execute: ({ date }) => store().chooseDay(comingDate(date, store().today())),
  });
  actions.register({
    name: "get_notice_facts",
    description: "Read the only facts a notice may state: the event, the old and new day, who is still coming and who is not. Returns ok false until every vendor has moved.",
    effect: "read",
    inputSchema: NONE,
    execute: () => store().noticeFacts(),
  });
  actions.register({
    name: "set_notice",
    description: "Put a finished notice in the page's notice box, where the visitor can edit and copy it. It is not sent to anyone.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["text"],
      properties: { text: { type: "string", minLength: 1, maxLength: 1200, description: "The whole notice as plain text, in every language asked for, one after the other." } },
    },
    execute: ({ text }) => {
      const facts = store().noticeFacts();
      return facts.ok ? store().setNotice(text) : facts;
    },
  });
  actions.register(orderAction());
}
