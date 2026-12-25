// Mounts the browser runtime in a page's assistant section and asks the visitor, in plain
// words, before an action that cannot be undone. Based on templates/site.js of the
// agentify-website skill (Apache-2.0, Cognizant AI Lab), rewritten for these sites.
import { h } from "./dom.js";

const needsKey = engine => !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");

/**
 * :param base: The folder that holds agent-manifest.json.
 * :param greeting: The assistant's first message once it can answer.
 * :param dialogs: Per irreversible action: title, sentence, confirm, decline and
 *   details(args), which returns {label: value} or {refusal: reason}.
 */
export async function mountAssistant({ base, greeting, dialogs }) {
  const status = document.querySelector("#assistant-status");
  try {
    const { boot } = await import(new URL("runtime/index.js", base).href);
    const { engine } = await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href });
    const runtimeReview = engine.onActionConfirm;
    engine.onActionConfirm = items => review(items, dialogs, runtimeReview);
    const runtimeConsent = engine.onConsent;
    engine.onConsent = async info => {
      const answer = runtimeConsent(info);
      nameConsentCard();
      const decision = await answer;
      focusChat();
      return decision;
    };
    if (needsKey(engine)) {
      status.textContent = "To chat, add a key from an AI provider in AI model settings below.";
    } else {
      status.textContent = "The assistant is ready.";
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = greeting;
    }
    return engine;
  } catch (error) {
    // The page must keep working without the assistant.
    status.textContent = "The assistant could not load. Everything else on this page still works.";
    console.error("Assistant startup failed", error);
    return null;
  }
}

/** Ask before an action runs. This page's own actions get this page's words. */
export async function review(items, dialogs, fallback) {
  const own = item => item.origin === new URL(document.URL).origin && Object.hasOwn(dialogs, item.action);
  if (items.length > 1 && items.some(own)) throw new Error("Nothing ran. Ask for one change at a time.");
  if (!own(items[0])) {
    const answer = await fallback(items);
    focusChat();
    return answer;
  }
  const words = dialogs[items[0].action];
  const details = await words.details(items[0].arguments);
  // The runtime gives the agent this reason. A dialog would offer a button that cannot work.
  if (details.refusal) throw new Error(details.refusal);
  const answer = await openDialog(words, details, items[0]);
  focusChat();
  return answer;
}

function openDialog(words, details, item) {
  return new Promise(resolve => {
    const box = h("dialog", { class: "assistant-review", "aria-labelledby": "review-title" },
      h("h2", { id: "review-title", tabIndex: -1, autofocus: true }, words.title),
      h("p", {}, words.sentence),
      h("dl", {}, Object.entries(details).map(([label, value]) => [h("dt", {}, label), h("dd", {}, String(value))])),
      h("details", {}, h("summary", {}, "Technical details"), h("pre", {}, `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`)),
      h("button", { onclick: () => box.close("yes") }, words.confirm),
      h("button", { class: "assistant-decline", onclick: () => box.close("no") }, words.decline));
    box.addEventListener("close", () => { box.remove(); resolve(box.returnValue === "yes"); });
    document.body.append(box);
    box.showModal();
  });
}

/** Name the newest partner card after its title, and focus it, for screen readers. */
function nameConsentCard() {
  const card = [...document.querySelectorAll("#ns-msgs .ns-consent")].at(-1);
  const title = card?.querySelector(".ns-consent-title");
  if (!title) return;
  card.setAttribute("role", "group");
  card.setAttribute("aria-label", title.textContent);
  const active = document.activeElement;
  if (active && active !== document.body && !active.closest("#agent-app")) return;
  title.tabIndex = -1;
  title.focus();
}

function focusChat() {
  if (!document.activeElement || document.activeElement === document.body) document.querySelector("#ns-input")?.focus();
}
