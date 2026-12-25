// A vendor's bridge page in its own thread, standing in for its own window or hidden frame:
// separate globals, separate modules, and only messages between it and the planner.
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import { JSDOM } from "jsdom";

const { url, dist, top, caller, stored } = workerData;
const toFile = address => `${dist}${new URL(address).pathname.slice(1)}`;
registerHooks({
  resolve: (name, context, next) => (name.startsWith(new URL(url).origin) ? { url: toFile(name), shortCircuit: true, format: "module" } : next(name, context)),
});

const { window } = new JSDOM("<!doctype html><body></body>", { url, pretendToBeVisual: true });
const opener = { postMessage: data => parentPort.postMessage(data) };
const shell = new Proxy(window, {
  get: (target, name) => {
    if (name === "opener") return top ? opener : null;
    if (name === "parent") return top ? shell : opener;
    if (name === "top") return top ? shell : opener;
    if (name === "localStorage") return { getItem: key => stored[key] ?? null, setItem: (key, value) => { stored[key] = value; parentPort.postMessage({ stored }); } };
    const value = target[name];
    return typeof value === "function" && !value.prototype ? value.bind(target) : value;
  },
});
Object.assign(globalThis, { window: shell, document: window.document, location: window.location });
globalThis.fetch = async address => new Response(await readFile(new URL(toFile(address))));

parentPort.on("message", ({ data, port, press, close }) => {
  if (data) window.dispatchEvent(Object.assign(new window.Event("message"), { source: opener, origin: caller, data, ports: [port] }));
  if (press) {
    const button = [...window.document.querySelectorAll("button")].find(entry => new RegExp(press).test(entry.textContent));
    parentPort.postMessage({ pressed: Boolean(button), text: window.document.body.textContent });
    button?.click();
  }
  if (close) window.dispatchEvent(new window.Event("pagehide"));
});
await import(new URL("../runtime/action-bridge.js", url).href).catch(error => parentPort.postMessage({ failed: error.stack }));
