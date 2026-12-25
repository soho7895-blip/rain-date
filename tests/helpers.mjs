import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

/** Load a built page into a stand-in browser, so its modules can run under Node. */
export async function openPage(folder, address = "http://127.0.0.1:8080/") {
  const html = await readFile(new URL(`../dist/${folder}index.html`, import.meta.url), "utf8");
  const dom = new JSDOM(html, { url: address, pretendToBeVisual: true });
  const { window } = dom;
  window.CSS = { escape: text => text.replace(/[^\w-]/g, char => `\\${char}`) };
  window.matchMedia = () => ({ matches: true });
  window.Element.prototype.scrollIntoView = () => {};
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  window.HTMLDialogElement.prototype.close = function close(value) {
    this.open = false;
    this.returnValue = value ?? "";
    this.dispatchEvent(new window.Event("close"));
  };
  for (const name of ["window", "document", "CSS", "matchMedia"]) {
    Object.defineProperty(globalThis, name, { value: name === "window" ? window : window[name], configurable: true, writable: true });
  }
  return dom;
}

/** Replays a fixed script of tool calls in place of a model. */
export class ScriptedModel {
  constructor(steps) {
    this.steps = steps;
    this.calls = [];
  }

  async chat(request) {
    this.calls.push({ tools: [...(request.tools || [])], messages: [...(request.messages || [])] });
    const step = this.steps[this.calls.length - 1];
    if (!step) throw new Error("The script ran out of steps.");
    if (!step.tool) return { content: step.text, toolCalls: [] };
    return { content: "", toolCalls: [{ id: `call-${this.calls.length}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.arguments || {}) } }] };
  }

  /** The tool results the model had received by a given call. */
  results(index) {
    return this.calls[index].messages.filter(message => message.role === "tool").map(message => {
      try { return JSON.parse(message.content); } catch { return message.content; }
    });
  }
}
