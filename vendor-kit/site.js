// Mounts this vendor's assistant.
import { App } from "./js/app.js";
import { mountAssistant } from "./js/assistant.js";
import { CONFIG } from "./js/config.js";
import { longDate, money } from "./js/dates.js";

export const DIALOGS = {
  move_booking: {
    title: "Move this booking?",
    sentence: "We will move the booking below to the new day.",
    confirm: "Move it",
    decline: "Leave it",
    details: args => {
      const check = App.page.desk.checkMove({ moveId: "own-page", ...args });
      if (!check.ok) return { refusal: check.reason };
      return {
        Booking: `${check.booking.ref}: ${check.booking.what}`,
        "Now on": longDate(check.booking.date),
        "Move to": longDate(args.toDate),
        Fee: check.feeCents ? money(check.feeCents) : "Free",
        "Going back": App.page.desk.undoTerms().text,
      };
    },
  },
};

if (typeof window !== "undefined" && window.document?.querySelector("#agent-app")) {
  await mountAssistant({
    base: new URL("./", import.meta.url).href,
    greeting: `Hello from ${CONFIG.name}. Ask what we need from you, what moving costs, or which days a booking could move to.`,
    dialogs: DIALOGS,
  });
}
