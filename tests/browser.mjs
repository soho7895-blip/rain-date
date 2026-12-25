// The whole flow in a real Chrome, with the vendors on another origin than the planner.
//   node tests/browser.mjs            (needs Google Chrome; CI has it)
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const OUT = "test-results";
const PLANNER = "http://127.0.0.1:8080/";
const DESKS = "http://localhost:8081/desks/";
await mkdir(OUT, { recursive: true });
await writeFile(`${OUT}/desks.json`, JSON.stringify(Object.fromEntries(["permit", "marquee", "kitchen", "band", "bounce"].map(id => [id, `${DESKS}${id}/`]))));
execFileSync("node", ["tools/build.mjs", "--base", PLANNER, "--desks", `${OUT}/desks.json`], { stdio: "inherit" });
const servers = [8080, 8081].map(port => spawn("node", ["tools/serve.mjs", "dist", "--port", String(port)]));
await new Promise(resolve => setTimeout(resolve, 800));

const browser = await chromium.launch({ channel: "chrome" });
const axe = await readFile("node_modules/axe-core/axe.min.js", "utf8");
const problems = [];

async function open(viewport = { width: 1360, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on("pageerror", error => problems.push(`page error: ${error.message}`));
  page.on("console", message => { if (message.type() === "error" && !/agent-manifest\.json|favicon/.test(message.text() + message.location().url)) problems.push(`console: ${message.text()} (${message.location().url})`); });
  await page.goto(PLANNER);
  await page.waitForFunction(() => /assistant|add a key/i.test(document.querySelector("#assistant-status").textContent) && !/Connecting/.test(document.querySelector("#assistant-status").textContent));
  return page;
}

async function checkAccess(page, name) {
  await page.evaluate(axe);
  // The runtime's chat is a vendored component: check what these sites draw.
  const { violations } = await page.evaluate(() => axe.run({ exclude: [["#agent-app"]] }, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] }));
  for (const violation of violations) problems.push(`accessibility, ${name}: ${violation.id} on ${violation.nodes.map(node => node.target.join(" ")).slice(0, 4).join("; ")}`);
}

const shot = (page, name, options = {}) => page.screenshot({ path: `${OUT}/${name}.png`, ...options });

async function ask(page) {
  await page.getByRole("button", { name: /^Ask all 5 vendors/ }).click();
  const dialog = page.getByRole("dialog");
  assert.match(await dialog.innerText(), /localhost:8081\/desks\/band\/ gets LT-77/);
  await shot(page, "ask");
  await dialog.getByRole("button", { name: "Ask them" }).click();
  await page.locator("#headline").getByText("92% chance of rain.").waitFor();
  await page.getByRole("button", { name: /^Plan the move to/ }).waitFor({ timeout: 20000 });
}

/** Open the next vendor's window and press a button there. */
async function inWindow(page, opener, action) {
  const [popup] = await Promise.all([page.waitForEvent("popup"), opener.click()]);
  await popup.locator("#panel-title").waitFor();
  await action(popup);
  return popup;
}

const step = (page, name) => page.locator(".step", { hasText: name });

try {
  let requests = [];
  let page = await open();
  page.on("request", request => requests.push(request.url()));
  await shot(page, "start", { fullPage: true });
  await checkAccess(page, "start");
  assert.equal(requests.filter(url => url.startsWith(DESKS)).length, 0, "no vendor is contacted before the visitor agrees");
  await ask(page);
  await shot(page, "answers", { fullPage: true });
  await page.getByRole("button", { name: "Who do we ask first?" }).click();
  await page.getByText("going back costs $25 at worst").waitFor();
  await page.locator("#quick-answers select").selectOption("band");
  await page.getByRole("button", { name: "What if they can't come:" }).click();
  await page.getByText("Without The Low Tide Five, you could move to Saturday").waitFor();
  await shot(page, "quick", { fullPage: true });
  await page.getByRole("button", { name: /^Plan the move to/ }).click();
  await checkAccess(page, "plan");
  await shot(page, "plan");

  // Closing the first window without deciding changes nothing.
  let popup = await inWindow(page, page.getByRole("button", { name: "Open Bellwether Marquees" }), async win => { await shot(win, "window"); await checkAccess(win, "window"); await win.close(); });
  await page.getByText("so nothing changed").waitFor();
  assert.equal(await step(page, "Bellwether").getAttribute("class"), "step todo next");

  // Four say yes, and the last one says no.
  for (const name of ["Bellwether Marquees", "Bounceworks", "Copper Kettle Kitchen", "Tannery Ward Street Desk"]) {
    popup = await inWindow(page, page.getByRole("button", { name: `Open ${name}` }), win => win.getByRole("button", { name: /^Move to/ }).click());
    await step(page, name).getByText(/Confirmed, receipt/).waitFor();
  }
  await page.reload();
  await step(page, "Bounceworks").getByText(/Confirmed, receipt/).waitFor();
  // After a reload the first click finds the vendor again, the second opens its window.
  await page.getByRole("button", { name: "Open The Low Tide Five" }).click();
  await page.getByText("once more to open its window").waitFor();
  await inWindow(page, page.getByRole("button", { name: "Open The Low Tide Five" }), win => win.getByRole("button", { name: /^say no/ }).click());
  await page.locator("#headline").getByText("Someone said no.").waitFor();
  await shot(page, "refused");
  await checkAccess(page, "refused");
  for (const name of ["Tannery Ward Street Desk", "Copper Kettle Kitchen", "Bounceworks", "Bellwether Marquees"]) {
    const button = page.getByRole("button", { name: `Take ${name} back` });
    await button.click();
    await page.getByText("once more to open its window").waitFor();
    await inWindow(page, button, win => win.getByRole("button", { name: "Go back" }).click());
    await step(page, name).getByText(/^Back on|Back on/).first().waitFor();
  }
  await page.locator("#headline").getByText("Everyone is back on the old day.").waitFor();
  assert.match(await page.locator("#lede").innerText(), /Going back cost \$25/);

  // Plan the same event again, and this time everyone says yes.
  await page.locator("#main-action").getByRole("button", { name: "Pick another day" }).click();
  await ask(page);
  await page.getByRole("button", { name: /^Plan the move to/ }).click();
  for (const name of ["Bellwether Marquees", "Bounceworks", "Copper Kettle Kitchen", "Tannery Ward Street Desk", "The Low Tide Five"]) {
    await inWindow(page, page.getByRole("button", { name: `Open ${name}` }), win => win.getByRole("button", { name: /^Move to/ }).click());
    await step(page, name).getByText(/Confirmed, receipt/).waitFor();
  }
  await page.locator("#headline").getByText(/^Moved to Sunday/).waitFor();
  await shot(page, "done", { fullPage: true });
  await checkAccess(page, "done");
  const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the new day" }).click()]);
  assert.match(await readFile(await saved.path(), "utf8"), /SUMMARY:Tannery Row street party/);

  // The confirmation the assistant's tool opens.
  await page.locator("#start-again").click();

  // A vendor on the phone.
  await page.locator("#add-vendor").click();
  await page.getByLabel("Name", { exact: true }).fill("Priya Sound");
  await page.getByRole("dialog").getByRole("button", { name: "Add" }).click();
  await page.getByRole("button", { name: "Write to them" }).click();
  assert.match(await page.getByLabel("Send them this").inputValue(), /Rain looks likely/);
  await shot(page, "phone");
  await checkAccess(page, "phone");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

  // A business makes its own site. The workflow unzips it and runs the challenge's check on it.
  const maker = await open();
  await maker.getByRole("link", { name: "Make your own desk" }).click();
  await maker.getByRole("button", { name: "Download my site" }).click();
  await maker.getByRole("alert").getByText("Give your business name.").waitFor();
  await maker.getByRole("button", { name: "Fill in an example" }).click();
  await maker.getByText("Could JS-101 move from").waitFor();
  await checkAccess(maker, "make");
  await shot(maker, "make", { fullPage: true });
  const [made] = await Promise.all([maker.waitForEvent("download"), maker.getByRole("button", { name: "Download my site" }).click()]);
  assert.equal(made.suggestedFilename(), "juniper-sound.zip");
  await made.saveAs(`${OUT}/made/juniper-sound.zip`);
  await maker.getByText("Your site is in your downloads").waitFor();
  // The business puts its site online. Its customer goes from there to the planner, which
  // asks the new site for its days and moves the booking in that site's own window.
  execFileSync("unzip", ["-qo", `${OUT}/made/juniper-sound.zip`, "-d", `${OUT}/made/site`]);
  servers.push(spawn("node", ["tools/serve.mjs", `${OUT}/made/site`, "--port", "8082"]));
  await new Promise(resolve => setTimeout(resolve, 800));
  const customer = await open();
  await customer.goto("http://localhost:8082/");
  await customer.getByLabel("Booking number").fill("JS-101");
  await customer.getByRole("button", { name: "Find it" }).click();
  await shot(customer, "made-site", { fullPage: true });
  await checkAccess(customer, "made site");
  await customer.getByRole("link", { name: "Find a new day that works for everyone" }).click();
  await customer.getByRole("heading", { name: "Plan a new day with Juniper Sound?" }).waitFor();
  assert.equal(new URL(customer.url()).hash, "", "a reload does not ask again");
  await checkAccess(customer, "arrive");
  await shot(customer, "arrive");
  await customer.getByLabel("What is your event called?").fill("Mill Lane fete");
  await customer.getByRole("dialog").getByRole("button", { name: "Start" }).click();
  await customer.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await customer.getByRole("button", { name: /^Ask Juniper Sound/ }).click();
  await customer.getByRole("dialog").getByRole("button", { name: "Ask them" }).click();
  await customer.getByRole("button", { name: /^Plan the move to/ }).click({ timeout: 20000 });
  await inWindow(customer, customer.getByRole("button", { name: "Open Juniper Sound" }), win => win.getByRole("button", { name: /^Move to/ }).click());
  await step(customer, "Juniper Sound").getByText(/Confirmed, receipt JS-/).waitFor();
  await customer.getByText("Only Juniper Sound has to move.").waitFor();
  assert.equal(await customer.getByText("Too wet").count(), 0, "no forecast is not a wet forecast");
  await shot(customer, "made-moved", { fullPage: true });
  await maker.setViewportSize({ width: 390, height: 844 });
  await shot(maker, "make-phone", { fullPage: true });

  // Phones.
  const phone = await open({ width: 390, height: 844 });
  await ask(phone);
  const best = await phone.locator("#board .day.best").boundingBox();
  assert.ok(best.x > 0 && best.x + best.width < 390, "the best day is in view");
  await shot(phone, "phone-size", { fullPage: true });
  await checkAccess(phone, "phone size");
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390, "the page itself never scrolls sideways");

  // A vendor's own site.
  const desk = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await desk.goto(`${DESKS}band/`);
  await desk.getByRole("button", { name: "Find it" }).click();
  await desk.locator(".days button").first().waitFor();
  await shot(desk, "desk", { fullPage: true });
  await checkAccess(desk, "desk");

  assert.deepEqual(problems, []);
  console.log("The whole flow works in Chrome.");
} catch (error) {
  console.error(error);
  console.error(problems.join("\n"));
  for (const context of browser.contexts()) for (const [i, page] of context.pages().entries()) await page.screenshot({ path: `${OUT}/failed-${i}.png`, fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  servers.forEach(server => server.kill());
}
