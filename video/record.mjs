// Records the demo in a real Chrome window, with a real pointer, on a virtual screen.
//
//   node video/record.mjs <site address> <voice folder> <output folder>
//
// Needs an X display with a window manager, Google Chrome, ffmpeg and xdotool, and an
// OpenAI-compatible model server for the assistant (MODEL_URL, MODEL). CI sets these up.
// Nothing is staged: the page, the vendors' windows and the model's answers are live. Waits
// are played faster and labelled so. Writes raw.mkv and cuts.json for video/edit.mjs.
import { execFile, execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { slowClock } from "../tests/slow-clock.mjs";

const [SITE, VOICE, OUT] = process.argv.slice(2);
const MODEL_URL = process.env.MODEL_URL || "http://localhost:11434/v1";
const MODEL = process.env.MODEL || "";
// The page allows 90 seconds a message. STRETCH slows its clock for a model without a graphics card.
const STRETCH = Number(process.env.STRETCH || 1);
const SCREEN = { width: 1920, height: 1080, page: 980 };
const SCALE = 1.25;
const GAP = 0.35;
const lengths = JSON.parse(await readFile(path.join(VOICE, "lengths.json"), "utf8"));
await mkdir(OUT, { recursive: true });

const sleep = seconds => new Promise(resolve => setTimeout(resolve, Math.max(0, seconds * 1000)));
const clock = () => performance.now() / 1000;

// ---- Chrome, as a person would see it ----

const context = await chromium.launchPersistentContext(await mkdtemp(path.join(tmpdir(), "rain-date-")), {
  channel: "chrome",
  headless: false,
  viewport: null,
  ignoreDefaultArgs: ["--enable-automation"],
  args: [`--force-device-scale-factor=${SCALE}`, "--no-first-run", "--test-type"],
});
// Chrome asks before a public page may reach a model on this computer.
await context.grantPermissions(["local-network-access"], { origin: new URL(SITE).origin }).catch(() => {});
await context.addInitScript(slowClock, STRETCH);
await context.addInitScript(([router, model]) => {
  if (!model) return;
  sessionStorage.setItem("nsweb-byok-tab-key", "local");
  sessionStorage.setItem("nsweb-byok-model", model);
  sessionStorage.setItem("nsweb-byok-router", router);
}, [MODEL_URL, MODEL]);
const page = context.pages()[0] || await context.newPage();

/** Put a window somewhere on the screen, in the page's own pixels. */
async function place(target, bounds) {
  const session = await context.newCDPSession(target);
  const { windowId } = await session.send("Browser.getWindowForTarget");
  await session.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
  await session.send("Browser.setWindowBounds", { windowId, bounds });
  await session.detach();
}
await place(page, { left: 0, top: 0, width: SCREEN.width / SCALE, height: SCREEN.page / SCALE });
page.on("dialog", dialog => dialog.dismiss());
await page.goto(SITE);
await page.waitForFunction(() => !/Connecting/.test(document.querySelector("#assistant-status").textContent));

// ---- The pointer ----

let at = { x: 900, y: 500 };
/** Move the real pointer to a spot on the screen along a smooth line. */
async function glide(x, y, seconds = 0.55) {
  const steps = Math.max(2, Math.round(seconds * 50));
  const args = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = t * t * (3 - 2 * t);
    args.push("mousemove", String(Math.round(at.x + (x - at.x) * ease)), String(Math.round(at.y + (y - at.y) * ease)), "sleep", (seconds / steps).toFixed(3));
  }
  at = { x, y };
  await new Promise(resolve => execFile("xdotool", args, resolve));
}

/** Move the pointer to an element, at a share of its width. */
async function point(target, { share = 0.5, seconds } = {}) {
  const box = await target.boundingBox();
  const win = await target.page().evaluate(() => ({ x: screenX, y: screenY, sideways: (outerWidth - innerWidth) / 2, above: outerHeight - innerHeight }));
  const side = Math.max(0, win.sideways);
  await glide((win.x + side + box.x + box.width * share) * SCALE, (win.y + win.above - side + box.y + box.height / 2) * SCALE, seconds);
}

async function press(target, options) {
  await point(target, options);
  await sleep(0.12);
  await target.click();
}

/** Scroll the way a wheel does, until the element's top is at a share of the window. */
async function scrollTo(target, share = 0.12, seconds = 0.8) {
  await target.evaluate((element, [part, ms]) => new Promise(resolve => {
    const from = scrollY;
    const to = Math.max(0, from + element.getBoundingClientRect().top - innerHeight * part);
    const start = performance.now();
    const frame = now => {
      const t = Math.min(1, (now - start) / ms);
      window.scrollTo({ top: from + (to - from) * t * t * (3 - 2 * t), behavior: "instant" });
      t < 1 ? requestAnimationFrame(frame) : resolve();
    };
    requestAnimationFrame(frame);
  }), [share, seconds * 1000]);
}

// ---- The recording and its cut list ----

const recorder = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-stats_period", "0.1", "-y",
  "-f", "x11grab", "-framerate", "30", "-draw_mouse", "1", "-video_size", `${SCREEN.width}x${SCREEN.height}`, "-i", process.env.DISPLAY,
  "-c:v", "libx264", "-preset", "ultrafast", "-crf", "14", "-g", "30", path.join(OUT, "raw.mkv")], { stdio: ["pipe", "pipe", "inherit"] });
let zero = Infinity;
recorder.stdout.on("data", data => {
  for (const match of String(data).matchAll(/out_time_us=(\d+)/g)) if (Number(match[1]) > 0) zero = Math.min(zero, clock() - Number(match[1]) / 1e6);
});
await sleep(2.5);

const cuts = [];
let current = null;
const now = () => clock() - zero;

/** Record one line of the script. The part lasts at least as long as its narration. */
async function part(id, action) {
  current = { id, pieces: [], from: now(), used: 0 };
  await action();
  await sleep(lengths[id] + GAP - current.used - (now() - current.from));
  current.pieces.push({ from: current.from, to: now(), speed: 1 });
  cuts.push({ id, pieces: current.pieces });
}

/** Play what happens in here faster, so that it takes about this many seconds. */
async function faster(seconds, action) {
  const start = now();
  current.pieces.push({ from: current.from, to: start, speed: 1 });
  current.used += start - current.from;
  await action();
  const end = now();
  const speed = Math.max(1, Math.ceil((end - start) / seconds));
  current.pieces.push({ from: start, to: end, speed });
  current.used += (end - start) / speed;
  current.from = end;
}

const button = name => page.getByRole("button", { name });
const step = name => page.locator(".step", { hasText: name });
const row = name => page.locator("#board tbody tr", { hasText: name });

/** Open a vendor's window from the plan and answer in it. */
async function answer(name, action, seconds = 0.45) {
  const opener = button(`Open ${name}`);
  await point(opener, { seconds });
  const [popup] = await Promise.all([page.waitForEvent("popup"), opener.click()]);
  await popup.locator("#panel-title").waitFor();
  await place(popup, { left: 860, top: 60, width: 580, height: 660 });
  await sleep(0.25);
  await press(popup.getByRole("button", { name: action }), { seconds });
  return popup;
}
const confirmed = async name => { await step(name).getByText(/Confirmed, receipt/).waitFor(); await sleep(0.3); };

try {
  // Take the focus from the address bar.
  await page.mouse.click(8, 300);
  await glide(1200, 620, 0.2);
  await sleep(6); // A busy machine shows this late.
  await part("rain", async () => {
    await sleep(1);
    await point(page.locator("#headline"), { share: 0.35, seconds: 1 });
    await sleep(2.6);
    await scrollTo(page.locator("#board"), 0.08, 1.2);
    for (const name of ["Street Desk", "Marquees", "Kettle", "Low Tide", "Bounceworks"]) { await point(row(name).locator("th"), { seconds: 0.5 }); await sleep(0.45); }
  });
  await part("problem", async () => {
    for (const name of ["Low Tide", "Kettle", "Marquees", "Street Desk"]) { await point(row(name).locator("td").nth(2), { seconds: 0.6 }); await sleep(0.9); }
    await point(row("Bounceworks").locator("td").nth(1), { seconds: 0.8 });
  });
  await part("ask", async () => {
    await scrollTo(page.locator("header.top"), 0, 0.9);
    await press(button(/^Ask all 5 vendors/));
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await point(dialog.locator("li, p").first(), { share: 0.3, seconds: 0.7 });
    await sleep(2.2);
    await point(dialog.locator("li, p").nth(3), { share: 0.45, seconds: 0.9 });
    await sleep(lengths.ask - 9.2);
    await press(dialog.getByRole("button", { name: "Ask them" }));
    await button(/^Plan the move to/).waitFor();
  });
  await part("board", async () => {
    await scrollTo(page.locator("#board"), 0.03, 0.9);
    const saturday = 1 + await page.locator("#board thead th.day").evaluateAll(heads => heads.findIndex((head, i) => i > 0 && /^sat/i.test(head.querySelector(".weekday").textContent)));
    const best = 1 + await page.locator("#board thead th.day").evaluateAll(heads => heads.findIndex(head => head.classList.contains("best")));
    const cell = (name, column) => page.locator("#board tr", { hasText: name }).locator(":scope > *").nth(column);
    await point(cell("Low Tide", saturday), { seconds: 0.8 });
    await sleep(2.4);
    await scrollTo(page.locator("#board"), -0.13, 0.5);
    await point(cell("Bounceworks", saturday), { seconds: 0.5 });
    await sleep(1.6);
    await point(cell("Kettle", best), { seconds: 0.8 });
    await sleep(0.8);
    await scrollTo(page.locator("#board tfoot"), 0.7, 0.6);
    await point(cell("All together", best), { seconds: 0.6 });
  });
  await part("plan", async () => {
    await scrollTo(page.locator("header.top"), 0, 0.5);
    await press(button(/^Plan the move to/), { seconds: 0.5 });
    await sleep(0.9);
    await scrollTo(page.locator("#plan"), 0.03, 0.4);
    await point(step("Bellwether"), { share: 0.3, seconds: 0.8 });
    await sleep(0.8);
    await point(step("Low Tide"), { share: 0.3, seconds: 1.6 });
  });
  await part("windows", async () => {
    await answer("Bellwether Marquees", /^Move to/);
    await sleep(0.4);
    await faster(3, async () => {
      await confirmed("Bellwether Marquees");
      for (const name of ["Bounceworks", "Copper Kettle Kitchen", "Tannery Ward Street Desk"]) { await answer(name, /^Move to/, 0.3); await confirmed(name); }
    });
  });
  await part("no", async () => {
    await answer("The Low Tide Five", /^say no/, 0.6);
    await page.locator("#headline").getByText("Someone said no.").waitFor({ state: "attached" });
    await sleep(1.7);
    await point(step("Low Tide"), { share: 0.3, seconds: 0.6 });
    await sleep(1.4);
    await point(page.locator("#plan .sums p").last(), { seconds: 0.9 });
  });
  await part("done", async () => {
    await faster(1.8, async () => {
      await press(button("Ask again"));
      const popup = await answer("The Low Tide Five", /^Move to/, 0.3);
      await confirmed("The Low Tide Five");
      if (!popup.isClosed()) await popup.waitForEvent("close");
    });
    await scrollTo(page.locator("header.top"), 0, 0.5);
    await point(page.locator("#headline"), { share: 0.4, seconds: 0.4 });
    await sleep(0.7);
    await scrollTo(page.locator("#notice"), 0.1, 0.8);
  });

  // Between two parts, unseen: a new board with a vendor who only answers by text.
  await page.locator("#start-again").click();
  await page.locator("#add-vendor").click();
  await page.getByLabel("Name", { exact: true }).fill("Priya Sound");
  await page.getByLabel("What did you book?").fill("Sound system");
  await page.getByRole("dialog").getByRole("button", { name: "Add" }).click();
  await button(/^Ask all 5 vendors/).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ask them" }).click();
  await page.locator("#board td.yes").first().waitFor();
  await sleep(2);
  const days = await page.locator("#board thead th.day").evaluateAll(heads => heads.map(head => ({ name: `${head.querySelector(".weekday").textContent} ${head.querySelector(".date").textContent}`.toLowerCase(), chance: parseInt(head.querySelector(".chance").textContent, 10) })));
  const dry = days.filter(day => day.chance < 40);
  const sunday = dry.find(day => day.name.startsWith("sun"));
  const saturday = dry.find(day => day.name.startsWith("sat"));
  const message = `Priya Sound texted: "hiya! ${saturday.name} no can do sorry, ${sunday.name} is fine, id need 40 dollars for the van". Please note that.`;
  await scrollTo(page.locator("#assistant"), 0.04, 0.1);
  const input = page.locator("#ns-input");
  await point(input, { seconds: 0.2 });
  await part("assistant", async () => {
    await press(input, { seconds: 0.2 });
    await faster(3, () => page.keyboard.type(message, { delay: 45 }));
    if (!MODEL) return;
    await press(page.locator("#ns-send"), { seconds: 0.4 });
    await faster(3.5, async () => {
      await sleep(2);
      await page.locator('.ns-inputbar[data-turn-active="false"]').waitFor({ timeout: 1500000 });
      if (!await row("Priya Sound").locator("td.yes").count()) throw new Error("The model did not record the reply. Film again.");
      await sleep(1);
    });
    await sleep(1.6);
    await scrollTo(row("Priya Sound"), 0.55, 0.9);
    await point(row("Priya Sound").locator("td.yes").first(), { seconds: 0.6 });
  });
  if (MODEL) {
    await page.screenshot({ path: path.join(OUT, "assistant-board.png") });
    await scrollTo(page.locator("#assistant"), 0.04, 0.1);
    await page.screenshot({ path: path.join(OUT, "assistant-chat.png") });
  }

  const desks = [];
  for (const id of ["marquee", "kitchen"]) {
    const tab = await context.newPage();
    await tab.goto(new URL(`desks/${id}/`, SITE).href);
    desks.push(tab);
  }
  await page.locator("#start-again").click();
  await page.bringToFront();
  await scrollTo(page.locator("#vendors"), 0.08, 0.1);
  await sleep(4);
  await part("end", async () => {
    await point(page.locator("#vendors li").first(), { seconds: 0.5 });
    await sleep(3.4);
    for (const tab of desks) {
      await tab.bringToFront();
      await sleep(0.5);
      await point(tab.getByRole("button", { name: "Find it" }), { seconds: 0.5 });
      await tab.getByRole("button", { name: "Find it" }).click();
      await sleep(1.3);
    }
    await page.bringToFront();
    await scrollTo(page.locator("header.top"), 0, 0.7);
  });
} catch (error) {
  await page.screenshot({ path: path.join(OUT, "record-failed.png") }).catch(() => {});
  console.error(error);
  console.error(await page.locator("#ns-msgs").innerText().catch(() => ""));
  process.exitCode = 1;
} finally {
  recorder.stdin.write("q");
  await new Promise(resolve => recorder.once("close", resolve));
  await writeFile(path.join(OUT, "cuts.json"), JSON.stringify(cuts, null, 1));
  await context.close();
  console.log(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(OUT, "raw.mkv")], { encoding: "utf8" }).trim(), "seconds recorded");
}
