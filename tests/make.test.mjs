// The "Make your own desk" page. The zip it makes must hold the same site as tools/build.mjs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { openPage } from "./helpers.mjs";

await openPage("make/", "http://127.0.0.1:8080/make/");
const { readForm, siteFiles } = await import("../dist/make/make.js");
const { settingsFrom } = await import("../dist/make/settings.js");
const { zip } = await import("../dist/make/zip.js");
const { Desk } = await import("../dist/desks/band/js/desk.js");
const $ = selector => document.querySelector(selector);
const text = selector => $(selector).textContent.replace(/\s+/g, " ").trim();
const getFile = async url => new Uint8Array(await readFile(fileURLToPath(url)));

test("an empty form says what to fill in, and an example fills it", () => {
  assert.match(text("#preview"), /Give your business name/);
  $("#fill-example").click();
  assert.match(text("#preview"), /Juniper Sound/);
  assert.match(text("#preview"), /Playing a wedding/);
  assert.match(text("#preview"), /Closed on Mondays/);
  assert.match(text("#preview"), /Going back costs \$30 within 24 hours\./);
});

test("the sentences follow the numbers", () => {
  const form = readForm();
  const { config } = settingsFrom(form);
  assert.equal(config.network, "juniper_sound");
  assert.equal(config.codePrefix, "JS");
  assert.deepEqual(config.fees.move.map(rule => rule.text), ["Moving is free up to 5 days before.", "Moving costs $40 with less than 5 days to go."]);
  assert.equal(config.calendar.minNoticeText, "We need 2 days' notice");
  assert.equal(settingsFrom({ ...form, minNoticeDays: 1 }).config.calendar.minNoticeText, "We need 1 day's notice");
  const never = settingsFrom({ ...form, undo: { kind: "never", fee: 0, hours: 0 }, maxGustMph: 0 }).config;
  assert.equal(never.fees.undo.cents, null);
  assert.equal(never.limits, undefined);
  const desk = new Desk(never);
  assert.equal(desk.quote({ bookingRef: "js-101", days: [never.calendar.taken[0].day] }).days[0].reason, "Playing a wedding");
});

test("what cannot work is refused with a reason", () => {
  const form = readForm();
  const why = change => settingsFrom({ ...form, ...change });
  assert.equal(why({ name: "  " }).field, "name");
  assert.equal(why({ phone: "", email: "" }).field, "phone");
  assert.match(why({ color: "#ffff00" }).reason, /hard to read/);
  assert.match(why({ closedWeekdays: [0, 1, 2, 3, 4, 5, 6] }).reason, /at least one day/);
  assert.match(why({ bookings: [...form.bookings, ...form.bookings] }).reason, /same number/);
  assert.match(why({ bookings: [] }).reason, /Add one booking/);
  assert.equal(why({ move: { fee: -1, freeDays: 0 } }).field, "moveFee");
});

test("the zip holds the site that the build makes from the same settings", async () => {
  // Names in any language, and characters that could break a file format.
  const form = { ...readForm(), name: "Tom & Zoë's \"Big\" {Stage}", trade: "PA <hire>" };
  const { config } = settingsFrom(form);
  const work = await mkdtemp(path.join(tmpdir(), "made-"));
  await writeFile(path.join(work, "site.zip"), zip(await siteFiles(config, getFile, new URL("../dist/make/make.js", import.meta.url).href)));
  execFileSync("python3", ["-m", "zipfile", "-t", path.join(work, "site.zip")]);
  execFileSync("python3", ["-m", "zipfile", "-e", path.join(work, "site.zip"), path.join(work, "zip")]);
  await writeFile(path.join(work, "settings.json"), JSON.stringify(config));
  execFileSync(process.execPath, [fileURLToPath(new URL("../tools/build.mjs", import.meta.url)), "--only", path.join(work, "settings.json"), "--base", "http://127.0.0.1:8080/", "--out", path.join(work, "built")]);
  const list = async folder => (await readdir(folder, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => path.relative(folder, path.join(entry.parentPath, entry.name))).sort();
  const made = await list(path.join(work, "zip"));
  const built = await list(path.join(work, "built"));
  assert.deepEqual(made.filter(name => !["settings.json", "README.txt"].includes(name)), built);
  for (const name of built) {
    const [a, b] = await Promise.all(["zip", "built"].map(folder => readFile(path.join(work, folder, name), "utf8")));
    assert.equal(a, b, name);
  }
  assert.doesNotMatch(await readFile(path.join(work, "zip/index.html"), "utf8"), /PA <hire>/);
});

test("a name with no Latin letters still gets a network address", () => {
  const { config } = settingsFrom({ ...readForm(), name: "천막 대여소" });
  assert.equal(config.network, "my_desk");
  assert.equal(config.codePrefix, "RD");
  assert.equal(config.name, "천막 대여소");
});
