// Talks to a vendor's own site ("desk") from the organiser's page.
//
// It speaks the action bridge of the Open Agentic Web reference runtime
// (nsdeploy-actions-v1): reads run in a hidden frame on the vendor's origin, and anything
// that changes a booking runs in a window on the vendor's own site, where the visitor
// confirms it. A desk is any agent site whose bridge shares quote_move, desk_move and
// desk_undo. See docs/move-desk.md for the contract.

const PROTOCOL = "nsdeploy-actions-v1";
const READ_TIMEOUT = 15000;
const WINDOW_TIMEOUT = 180000;

/** Split a network URL into its site folder and network name (spec section 3.2). */
export function parseNetworkUrl(text) {
  const url = new URL(text);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("A vendor's address must start with https://");
  if (url.username || url.password) throw new Error("A vendor's address cannot hold a sign-in.");
  const at = url.pathname.lastIndexOf("/");
  const name = decodeURIComponent(url.pathname.slice(at + 1));
  if (!name) throw new Error("A vendor's address must end with its network name.");
  return { folder: `${url.origin}${url.pathname.slice(0, at)}`, name, origin: url.origin };
}

/**
 * Find a vendor's bridge from its published manifest. Contact it only after the visitor
 * agreed: this is the first request the vendor sees.
 */
export async function findDesk(networkUrl, fetcher = fetch) {
  const { folder, name, origin } = parseNetworkUrl(networkUrl);
  const response = await fetcher(`${folder}/agent-manifest.json`, { credentials: "omit" });
  if (!response.ok) throw new Error(`The vendor's site answered ${response.status}.`);
  const manifest = await response.json();
  if (!manifest.networks?.some(network => network.name === name)) throw new Error(`The vendor's site lists no "${name}".`);
  if (!manifest.actions?.bridge) throw new Error("The vendor's site shares nothing with other sites.");
  const bridge = new URL(manifest.actions.bridge, `${folder}/`);
  if (bridge.origin !== origin) throw new Error("The vendor's bridge is on another site.");
  return { brand: manifest.brand || name, bridge: bridge.href, origin };
}

/** One open connection to a bridge page, in a hidden frame or a window. */
class Connection {
  constructor(desk) {
    this.desk = desk;
    this.waiting = new Map();
    this.nextId = 1;
  }

  /** Wait for the bridge to say it is ready, then hand it one end of a private channel. */
  open(peer, timeout) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error("The vendor's site did not answer. Nothing was sent.")), timeout);
      const finish = error => {
        clearTimeout(timer);
        window.removeEventListener("message", receive);
        this.abort = null;
        error ? reject(error) : resolve();
      };
      this.abort = finish;
      const receive = event => {
        if (event.source !== peer() || event.origin !== this.desk.origin) return;
        if (event.data?.protocol !== PROTOCOL || event.data?.type !== "ready") return;
        const channel = new MessageChannel();
        this.port = channel.port1;
        this.port.onmessage = ({ data }) => {
          const call = this.waiting.get(data?.id);
          if (!call) return;
          this.waiting.delete(data.id);
          clearTimeout(call.timer);
          data.ok ? call.resolve(data.value) : call.reject(Object.assign(new Error(data.error), { fromDesk: true }));
        };
        peer().postMessage({ protocol: PROTOCOL, type: "connect" }, this.desk.origin, [channel.port2]);
        finish();
      };
      window.addEventListener("message", receive);
    });
  }

  call(name, args, requestId, timeout) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error("The vendor's site took too long."));
      }, timeout);
      this.waiting.set(id, { resolve, reject, timer });
      this.port.postMessage({ id, type: "execute", name, args, requestId, slyData: {} });
    });
  }

  close(reason) {
    this.abort?.(new Error(reason));
    this.port?.close();
    for (const call of this.waiting.values()) {
      clearTimeout(call.timer);
      call.reject(new Error(reason));
    }
    this.waiting.clear();
  }
}

/** Ask a desk a question that changes nothing, in a hidden frame on its own origin. */
export async function readFrom(desk, name, args) {
  const connection = new Connection(desk);
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.title = `${desk.brand} connection`;
  frame.sandbox = "allow-scripts allow-same-origin";
  try {
    const ready = connection.open(() => frame.contentWindow, READ_TIMEOUT);
    frame.src = desk.bridge;
    document.body.append(frame);
    await ready;
    return await connection.call(name, args, crypto.randomUUID(), READ_TIMEOUT);
  } finally {
    connection.close("Closed.");
    frame.remove();
  }
}

/**
 * Ask a desk to change a booking, in a window on its own site. Call it straight from a
 * click, or the browser blocks the window.
 *
 * :return: The desk's answer, or null when the window went away without one: the change
 *   may or may not have happened, and only asking again with the same moveId can tell.
 * :raises Error: When nothing was sent, such as a blocked popup.
 */
export async function askInWindow(desk, name, args) {
  const popup = window.open(desk.bridge, "_blank", "popup,width=520,height=760");
  if (!popup) throw new Error("Your browser blocked the vendor's window. Allow pop-ups for this page, then try again.");
  const connection = new Connection(desk);
  let sent = false;
  const watch = setInterval(() => {
    if (!popup.closed) return;
    clearInterval(watch);
    // An answer sent while the window closed may still be on its way.
    setTimeout(() => connection.close("The window was closed."), 600);
  }, 400);
  try {
    await connection.open(() => popup, 60000);
    sent = true;
    const answer = await connection.call(name, args, crypto.randomUUID(), WINDOW_TIMEOUT);
    // Leave the vendor's own confirmation on screen for a moment.
    setTimeout(() => popup.close(), 1600);
    return answer;
  } catch (error) {
    popup.close();
    if (!sent) return { ok: false, code: "visitor_closed", reason: "The window closed before anything was sent." };
    // The bridge says this before it runs anything, so the booking is where it was.
    if (error.fromDesk && /not exposed/.test(error.message)) {
      return { ok: false, code: "not_trusted", reason: `${desk.brand}'s site does not take moves from this page. Ring them, or move the booking on their site.` };
    }
    return null;
  } finally {
    clearInterval(watch);
    connection.close("Closed.");
  }
}
