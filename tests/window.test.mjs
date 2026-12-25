// The planner's desk client against the vendors' real bridge pages, over the real protocol:
// a manifest, a handshake, a private channel, and a person pressing buttons in the window.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { JSDOM } from "jsdom";

const DIST = new URL("../dist/", import.meta.url).href;
const PLANNER = "http://127.0.0.1:8080";
const stored = {};
let caller = PLANNER;
let popups = [];
let allowPopups = true;

const { window } = new JSDOM("<!doctype html><body></body>", { url: `${PLANNER}/` });
globalThis.window = window;
globalThis.document = window.document;

/** Open a bridge page and return what the planner holds of it: a window it can only post to. */
function openBridge(url, top) {
  const worker = new Worker(new URL("desk-window.mjs", import.meta.url), { workerData: { url, dist: DIST, top, caller, stored } });
  const peer = {
    closed: false,
    postMessage: (data, origin, [port]) => { assert.equal(origin, new URL(url).origin); worker.postMessage({ data, port }, [port]); },
    close: () => { peer.closed = true; worker.terminate(); },
    /** Press the button whose words match, once it is there. */
    async press(words) {
      for (let i = 0; i < 100; i++) {
        const answer = new Promise(resolve => { peer.pressed = resolve; });
        worker.postMessage({ press: words });
        const { pressed, text } = await answer;
        if (pressed) return text;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error(`No button "${words}".`);
    },
    /** Wait for the vendor's question without answering it. */
    async see(words) {
      while (!(await new Promise(resolve => { peer.pressed = resolve; worker.postMessage({ press: "^$" }); })).text.includes(words)) await new Promise(resolve => setTimeout(resolve, 30));
    },
    /** What a browser does when the visitor shuts the window. */
    shut() { worker.postMessage({ close: true }); setTimeout(() => peer.close(), 30); },
  };
  worker.on("message", message => {
    if (message.failed) throw new Error(message.failed);
    if (message.stored) Object.assign(stored, message.stored);
    else if ("pressed" in message) peer.pressed(message);
    else if (!peer.closed) window.dispatchEvent(Object.assign(new window.Event("message"), { source: peer, origin: new URL(url).origin, data: message }));
  });
  return peer;
}

window.open = url => {
  if (!allowPopups) return null;
  popups.push(openBridge(url, true));
  return popups.at(-1);
};
const createElement = window.document.createElement.bind(window.document);
window.document.createElement = name => {
  if (name !== "iframe") return createElement(name);
  const frame = createElement("div");
  let peer = null;
  Object.defineProperty(frame, "src", { set: url => { peer = openBridge(url, false); } });
  Object.defineProperty(frame, "contentWindow", { get: () => peer });
  const remove = frame.remove.bind(frame);
  frame.remove = () => { peer?.close(); remove(); };
  return frame;
};
const fetcher = async url => new Response(await readFile(new URL(new URL(url).pathname.slice(1), DIST)));

const { askInWindow, findDesk, readFrom } = await import("../dist/js/all-or-none/desk-client.js");
const { demoEventDate, addDays, localDate } = await import("../dist/js/dates.js");
const day = step => addDays(demoEventDate(localDate(new Date())), step);
const band = await findDesk("http://localhost:8081/desks/band/low_tide_five", fetcher);
const move = { moveId: "mv-1", bookingRef: "LT-77", toDate: day(8), expectedFeeCents: 0 };
const popup = async () => { while (!popups.length) await new Promise(resolve => setTimeout(resolve, 10)); return popups.shift(); };

test("a quote comes back from the vendor's own page", async () => {
  const quote = await readFrom(band, "quote_move", { bookingRef: "LT-77", days: [day(7), day(8)] });
  assert.equal(quote.ok, true);
  assert.deepEqual(quote.days.map(entry => entry.free), [false, true]);
  assert.equal(document.body.children.length, 0, "the hidden frame is gone");
});

test("a move waits for the person in the vendor's window, and happens once", async () => {
  const asked = askInWindow(band, "desk_move", move);
  const text = await (await popup()).press("^Move to");
  assert.match(text, /127\.0\.0\.1:8080 asked us/);
  const first = await asked;
  assert.equal(first.receipt.to, day(8));
  const again = askInWindow(band, "desk_move", move);
  await (await popup()).press("^Show my receipt");
  assert.equal((await again).receipt.code, first.receipt.code);
  const back = askInWindow(band, "desk_undo", { moveId: "mv-1", bookingRef: "LT-77" });
  await (await popup()).press("^Go back");
  assert.deepEqual(await back, { ok: true, backTo: day(0), feeCents: 15000 });
});

test("saying no, closing the window and a blocked window are three different things", async () => {
  const no = askInWindow(band, "desk_move", { ...move, moveId: "mv-2" });
  await (await popup()).press("^say no");
  assert.equal((await no).code, "day_taken");
  const shut = askInWindow(band, "desk_move", { ...move, moveId: "mv-3" });
  const win = await popup();
  await win.see("Move this booking?");
  win.shut();
  assert.equal((await shut).code, "visitor_closed");
  allowPopups = false;
  await assert.rejects(askInWindow(band, "desk_move", move), /blocked the vendor's window/);
  allowPopups = true;
});

test("a site the vendor does not know gets quotes and nothing else", async () => {
  caller = "https://stranger.example";
  assert.equal((await readFrom(band, "quote_move", { bookingRef: "LT-77", days: [day(8)] })).ok, true);
  await assert.rejects(readFrom(band, "desk_move", move), /not exposed/);
  const asked = askInWindow(band, "desk_move", { ...move, moveId: "mv-4" });
  await popup();
  assert.equal((await asked).code, "not_trusted");
  caller = PLANNER;
  await assert.rejects(readFrom(band, "desk_move", move), /its own confirmation window/, "a hidden frame can never move a booking");
});
