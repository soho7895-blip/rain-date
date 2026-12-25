// A visit to the published site, the way a judge would make it: the real vendors' pages,
// the real forecast service, a phone. Changes nothing for anyone else.
// The workflow runs it on each build before publishing too.
//   node tests/live.mjs [https://soho7895-blip.github.io/rain-date/]      (needs Google Chrome)
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium, devices, firefox, webkit } from "playwright";

const SITE = process.argv[2] || "https://soho7895-blip.github.io/rain-date/";
const OUT = "test-results";
await mkdir(OUT, { recursive: true });
// BROWSERS=webkit,firefox tries the engines of Safari and Firefox, which Playwright installs.
const ENGINES = {
  chrome: { launch: () => chromium.launch({ channel: "chrome" }), phone: "Pixel 7" },
  webkit: { launch: () => webkit.launch(), phone: "iPhone 14" },
  firefox: { launch: () => firefox.launch() },
};
let browser;

async function visit(name, options, timezoneId) {
  const context = await browser.newContext({ ...options, timezoneId });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  try {
    await tour(name, page, timezoneId);
  } catch (error) {
    await page.screenshot({ path: `${OUT}/live-${name}-failed.png` });
    console.log(await page.evaluate(() => {
      const box = element => { const { x, y, width, height } = element.getBoundingClientRect(); return [x, y, width, height].map(Math.round).join(" "); };
      return JSON.stringify({ inner: [innerWidth, innerHeight], view: [visualViewport.width, visualViewport.height, visualViewport.scale, visualViewport.offsetLeft, visualViewport.offsetTop], page: [document.documentElement.clientWidth, document.documentElement.scrollWidth, document.body.scrollWidth], dialogs: [...document.querySelectorAll("dialog[open]")].map(dialog => [box(dialog), dialog.scrollTop, dialog.scrollHeight, ...[...dialog.querySelectorAll("button")].map(box)]) });
    }));
    throw error;
  }
  await context.close();
}

async function tour(name, page, timezoneId) {
  const problems = [];
  page.on("pageerror", error => problems.push(error.message));
  page.on("requestfailed", request => request.url().startsWith(SITE) || console.log(`${name}: ${new URL(request.url()).host} did not answer: ${request.failure()?.errorText}`));
  const fits = () => page.evaluate(() => {
    const { clientWidth, scrollWidth } = document.documentElement;
    if (scrollWidth > clientWidth) throw new Error(`${location.pathname} is ${scrollWidth} wide on a screen of ${clientWidth}`);
  });
  for (const path of ["make/", "desks/permit/", "desks/marquee/", "desks/kitchen/", "desks/band/", "desks/bounce/", ""]) {
    await page.goto(SITE + path);
    await fits();
    if (path !== "make/") continue;
    // A business makes its own site and gets it as one file.
    await page.getByRole("button", { name: "Fill in an example" }).click();
    await page.getByText("Could JS-101 move from").waitFor();
    await fits();
    const [made] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download my site" }).click()]);
    const zip = await readFile(await made.path());
    assert.equal(zip.readUInt32LE(0), 0x04034b50, "a zip file");
    assert.ok(zip.length > 100000, `a whole site, not ${zip.length} bytes`);
  }
  // The assistant has loaded, and asks for a key.
  await page.waitForFunction(() => { const { textContent } = document.querySelector("#assistant-status"); return /key/i.test(textContent) && !/Connecting/.test(textContent); });
  await page.getByRole("button", { name: /^Ask all 5 vendors/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ask them" }).click();
  await page.getByRole("button", { name: /^Plan the move to/ }).click();
  await fits();
  for (const vendor of ["Bellwether Marquees", "Bounceworks", "Copper Kettle Kitchen", "Tannery Ward Street Desk", "The Low Tide Five"]) {
    const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: `Open ${vendor}` }).click()]);
    await popup.getByRole("button", { name: /^Move to/ }).click();
    await page.locator(".step", { hasText: vendor }).getByText(/Confirmed, receipt/).waitFor();
  }
  await page.locator("#headline").getByText(/^Moved to /).waitFor();
  const [calendar] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the new day" }).click()]);
  assert.match(await readFile(await calendar.path(), "utf8"), /^BEGIN:VCALENDAR/);
  await fits();
  await page.screenshot({ path: `${OUT}/live-${name}-moved.png`, fullPage: true });

  // The real forecast, from Open-Meteo. A build on this computer is checked without it.
  if (SITE.startsWith("http:")) {
    assert.deepEqual(problems, []);
    return console.log(`${name}: made a site, moved all five`);
  }
  await page.reload();
  await page.locator("#start-again").click();
  await page.locator('[data-key="live"]').click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Town or city").fill("Leeds");
  await dialog.getByRole("button", { name: "Search" }).click();
  // The weather service leaves some calls from GitHub's machines unanswered. Then the page
  // must say so, and stay usable.
  const answered = async (wanted, excuse) => {
    await wanted.or(excuse).first().waitFor({ timeout: 25000 });
    if (await wanted.isVisible()) return true;
    assert.deepEqual(problems, []);
    console.log(`${name}, ${timezoneId}: made a site, moved all five, and said that the weather service did not answer`);
    return false;
  };
  const place = dialog.getByRole("radio").first();
  if (!await answered(place, dialog.getByText("The place search did not answer. Try again in a moment."))) return;
  await place.check();
  await dialog.getByRole("button", { name: "Use this place" }).click();
  if (!await answered(page.locator("#forecast-source").getByText(/^Forecast for Leeds/), page.getByText("The weather service did not answer. The board keeps the forecast it had."))) return;
  await fits();
  const chances = await page.locator("#board thead .chance").allInnerTexts();
  assert.ok(chances.some(text => /\d+%/.test(text)), `real chances of rain on the board, not ${chances}`);
  await page.screenshot({ path: `${OUT}/live-${name}-forecast.png`, fullPage: true });
  assert.deepEqual(problems, []);
  console.log(`${name}, ${timezoneId}: made a site, moved all five, then read the real forecast: ${chances.join(" ").replace(/\s+/g, " ")}`);
}

for (const engine of (process.env.BROWSERS || "chrome").split(",")) {
  const { launch, phone } = ENGINES[engine];
  browser = await launch();
  try {
    await visit(`${engine}-laptop`, { viewport: { width: 1360, height: 900 } }, "America/Los_Angeles");
    if (phone) await visit(`${engine}-phone`, devices[phone], "Asia/Seoul");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}
