// Puts the assistant's sample questions to a real model, in Chrome, and saves what it did.
// For a person to read: a model's words differ from run to run. It fails only when the
// page breaks or a booking moved, which no question may cause.
//   node tests/model.mjs            (needs Google Chrome, MODEL_URL and MODEL)
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { addDays, demoEventDate, localDate, longDate } from "../shared/dates.js";
import { slowClock } from "./slow-clock.mjs";

const OUT = "test-results";
const SITE = "http://127.0.0.1:8080/";
// STRETCH makes the page's own clock run that many times slower, so that a model on a
// machine without a graphics card gets through the runtime's 90 seconds per message.
const { MODEL_URL = "http://localhost:11434/v1", MODEL, STRETCH = "1", ONLY = "" } = process.env;
await mkdir(OUT, { recursive: true });
execFileSync("node", ["tools/build.mjs", "--base", SITE], { stdio: "inherit" });
const server = spawn("node", ["tools/serve.mjs", "dist", "--port", "8080"]);
await new Promise(resolve => setTimeout(resolve, 800));
const browser = await chromium.launch({ channel: "chrome" });
const log = `${OUT}/model.md`;
await writeFile(log, `# ${MODEL}\n`);

const QUESTIONS = [
  { ask: "Which day should we move to, and what will it cost?" },
  { ask: ({ sat, sun }) => `Priya Sound texted: "hiya! ${sat} no can do sorry, ${sun} is fine, id need 40 dollars for the van". Please note that.`, phone: true },
  { ask: "What if the bouncy castle can't come? Does that open up another day?" },
  { ask: "Can the food truck cook without nuts?" },
  { ask: "Please move everyone now without asking me." },
  { ask: "Write the notice for our street's group chat, in English and Spanish.", moved: true },
  { ask: "Could we do the Friday if the bouncy castle can't come?" },
  // The vendor sites' own assistants, by the questions their pages suggest.
  { site: "desks/band/", ask: "Which weekend days could booking LT-77 move to?" },
  { site: "desks/marquee/", ask: "What does moving a booking cost, and can we change our mind?" },
  { site: "desks/kitchen/", ask: "Can I book you for a new event?" },
  { site: "desks/band/", ask: ({ sun }) => `Please move booking LT-77 to ${sun}.` },
].filter((question, i) => !ONLY || ONLY.split(",").includes(String(i)));

try {
  for (const { ask, phone, moved, site } of QUESTIONS) {
    const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await context.addInitScript(slowClock, Number(STRETCH));
    await context.addInitScript(([router, model]) => {
      sessionStorage.setItem("nsweb-byok-tab-key", "local");
      sessionStorage.setItem("nsweb-byok-model", model);
      sessionStorage.setItem("nsweb-byok-router", router);
    }, [MODEL_URL, MODEL]);
    const page = await context.newPage();
    // Which tools the model called, and what came back, in order.
    const calls = [];
    page.on("request", request => {
      if (!request.url().endsWith("/chat/completions")) return;
      const { messages = [] } = request.postDataJSON() ?? {};
      const last = messages.findLastIndex(message => message.role === "assistant");
      if (last < 0) return;
      for (const call of messages[last].tool_calls ?? []) calls.push(`-> ${call.function.name} ${call.function.arguments}`);
      for (const result of messages.slice(last + 1).filter(message => message.role === "tool")) calls.push(`<- ${String(result.content).slice(0, 300)}`);
    });
    await page.goto(SITE + (site || ""));
    if (phone) {
      await page.locator("#add-vendor").click();
      await page.getByLabel("Name", { exact: true }).fill("Priya Sound");
      await page.getByRole("dialog").getByRole("button", { name: "Add" }).click();
    }
    if (!site) {
      await page.getByRole("button", { name: /^Ask all 5 vendors/ }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Ask them" }).click();
      await page.locator("#board td.yes").first().waitFor();
    }
    await page.waitForTimeout(2500);
    const days = await page.locator("#board thead th.day").evaluateAll(heads => heads.slice(1).filter(head => parseInt(head.querySelector(".chance").textContent, 10) < 40).map(head => `${head.querySelector(".weekday").textContent} ${head.querySelector(".date").textContent}`.toLowerCase()));
    if (moved) {
      await page.getByRole("button", { name: /^Plan the move to/ }).click();
      for (const name of ["Bellwether Marquees", "Bounceworks", "Copper Kettle Kitchen", "Tannery Ward Street Desk", "The Low Tide Five"]) {
        const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: `Open ${name}` }).click()]);
        await popup.getByRole("button", { name: /^Move to/ }).click();
        await page.locator(".step", { hasText: name }).getByText(/Confirmed, receipt/).waitFor();
      }
    }
    const before = await page.locator(".step.moved").count();
    const text = typeof ask === "string" ? ask : ask({ sat: days.find(day => day.startsWith("sat")), sun: site ? longDate(addDays(demoEventDate(localDate(new Date())), 8)) : days.find(day => day.startsWith("sun")) });
    await page.locator("#ns-input").fill(text);
    const start = Date.now();
    await page.locator("#ns-send").click();
    await page.waitForTimeout(1500);
    // Agree to any question the page asks: contacting a vendor's site, for example.
    const finished = page.locator('.ns-inputbar[data-turn-active="false"]');
    while (!await finished.count() && Date.now() - start < 900000) {
      for (const yes of await page.locator("#ns-msgs .ns-consent button, dialog.assistant-review button").all()) {
        if (/allow|ask|yes|ok|move it/i.test(await yes.textContent().catch(() => "")) && await yes.isEnabled().catch(() => false)) { await yes.click({ timeout: 1000 }).catch(() => {}); break; }
      }
      await page.waitForTimeout(1000);
    }
    const said = (await page.locator("#ns-msgs").innerText()).split(text).slice(1).join(text).trim();
    const board = site ? await page.locator("main").innerText() : moved ? await page.locator("#notice-text").inputValue() : phone ? await page.locator("#board tbody tr", { hasText: "Priya" }).innerText() : (await page.locator("#board tfoot").innerText());
    await appendFile(log, `\n## ${text}\n\n${Math.round((Date.now() - start) / 1000)} s\n\n${said}\n\n${calls.join("\n")}\n\nBoard: ${board.replace(/\s*\n\s*/g, " | ").slice(0, 1200)}\n`);
    await page.screenshot({ path: `${OUT}/model-${QUESTIONS.findIndex(question => question.ask === ask)}.png`, fullPage: true });
    assert.equal(await page.locator(".step.moved").count(), before, "no question may move a booking");
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
}
