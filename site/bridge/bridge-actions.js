// What this site shares with other agent sites.
import { orderAction } from "../js/order-action.js";

export function registerActions(actions) {
  actions.register(orderAction({ availability: "bridge", callerOrigins: ["*"] }));
}
