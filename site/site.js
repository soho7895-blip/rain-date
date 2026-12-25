// Mounts the planner's assistant.
import { App } from "./js/app.js";
import { mountAssistant } from "./js/assistant.js";

export const DIALOGS = {
  ask_vendors: {
    title: "Ask the vendors?",
    sentence: "This page will contact each vendor's own site. Each one gets its own booking number and the days below, and nothing else. Nothing is moved.",
    confirm: "Ask them",
    decline: "Don't ask",
    details: () => {
      const { vendors, days } = App.page.askDetails();
      if (!vendors.length) return { refusal: "Every vendor with its own site has already answered." };
      return { ...Object.fromEntries(vendors.map(vendor => [vendor.name, `${vendor.host} gets ${vendor.ref}`])), Days: days.join(", ") };
    },
  },
};

if (typeof window !== "undefined" && window.document?.querySelector("#agent-app")) {
  await mountAssistant({
    base: new URL("./", import.meta.url).href,
    greeting: "I can read the board, ask the vendors, note down their replies and write the notice. Which day are you hoping for?",
    dialogs: DIALOGS,
  });
}
